/* eslint-env node */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stripe = {
  customers: { retrieve: vi.fn(), create: vi.fn() },
  subscriptions: { list: vi.fn() },
  checkout: { sessions: { create: vi.fn(), list: vi.fn(), expire: vi.fn() } },
};
let row = null;

vi.mock('../_shared.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getStripe: () => stripe,
  requireAuthedUser: async () => ({ user: { id: 'user-1', email: 'a@example.com' } }),
  getSupabaseAdmin: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) }),
      upsert: async () => ({ error: null }),
    }),
  }),
}));

const { default: handler } = await import('../create-checkout-session.js');
const { resolveCheckoutPrice } = await import('../_checkout.js');

async function checkout(body) {
  const res = { setHeader: vi.fn(), end: vi.fn() };
  await handler({ method: 'POST', headers: { host: 'localhost' }, body }, res);
  return { status: res.statusCode, body: JSON.parse(res.end.mock.calls[0][0]) };
}
const created = () => stripe.checkout.sessions.create.mock.calls[0][0];

const annualTrial = { plan: 'annual', trial: true, pricing: 'launch' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('VITE_PRO_PRICING', '');
  vi.stubEnv('VITE_STRIPE_PRICE_PRO_MONTHLY', '');
  vi.stubEnv('VITE_STRIPE_PRICE_PRO_ANNUAL', '');
  vi.stubEnv('STRIPE_PRICE_PRO_MONTHLY', 'price_m');
  vi.stubEnv('STRIPE_PRICE_PRO_ANNUAL', 'price_a');
  row = null;
  stripe.customers.retrieve.mockImplementation(async (id) => ({ id }));
  stripe.customers.create.mockResolvedValue({ id: 'cus_new' });
  stripe.subscriptions.list.mockResolvedValue({ data: [] });
  stripe.checkout.sessions.list.mockResolvedValue({ data: [] });
  stripe.checkout.sessions.expire.mockResolvedValue({});
  stripe.checkout.sessions.create.mockResolvedValue({ url: 'https://checkout.example/x' });
});

describe('annual trial', () => {
  it('gives a first-time customer 14 days, with a card', async () => {
    expect((await checkout(annualTrial)).status).toBe(200);
    expect(created().subscription_data.trial_period_days).toBe(14);
    expect(created().payment_method_collection).toBe('always');
    expect(created().line_items).toEqual([{ price: 'price_a', quantity: 1 }]);
  });

  it('never applies to the monthly plan, whatever the browser sends', async () => {
    await checkout({ ...annualTrial, plan: 'monthly' });
    expect(created().subscription_data).not.toHaveProperty('trial_period_days');
    expect(created().line_items[0].price).toBe('price_m');
  });

  it.each([
    ['our record', { stripe_subscription_id: 'sub_1', status: 'canceled' }, []],
    ['Stripe', { stripe_customer_id: 'cus_1', status: 'incomplete' }, [{ status: 'canceled' }]],
  ])('refuses a second trial found in %s instead of charging today', async (_, existing, subscriptions) => {
    row = existing;
    stripe.subscriptions.list.mockResolvedValue({ data: subscriptions });
    const result = await checkout(annualTrial);
    expect(result).toMatchObject({ status: 409, body: { code: 'trial_used' } });
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it('lets a returning customer pay for the annual plan without a trial', async () => {
    row = { stripe_subscription_id: 'sub_1', status: 'canceled' };
    expect((await checkout({ ...annualTrial, trial: false })).status).toBe(200);
    expect(created().subscription_data).not.toHaveProperty('trial_period_days');
  });

  it('keeps the trial for someone whose first payment never went through', async () => {
    row = { stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', status: 'incomplete_expired' };
    stripe.subscriptions.list.mockResolvedValue({ data: [{ status: 'incomplete_expired' }] });
    await checkout(annualTrial);
    expect(created().subscription_data.trial_period_days).toBe(14);
  });
});

it.each(['active', 'trialing', 'past_due', 'unpaid', 'paused'])(
  'does not sell a second subscription on top of one that is %s',
  async (status) => {
    row = { stripe_customer_id: 'cus_1', status: 'incomplete' };
    stripe.subscriptions.list.mockResolvedValue({ data: [{ status }] });
    expect(await checkout(annualTrial)).toMatchObject({ status: 409, body: { code: 'already_subscribed' } });
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
  }
);

it('closes a checkout left open in another tab before reading subscriptions', async () => {
  row = { stripe_customer_id: 'cus_1', status: 'incomplete' };
  stripe.checkout.sessions.list.mockResolvedValue({ data: [{ id: 'cs_old' }] });
  expect((await checkout(annualTrial)).status).toBe(200);
  expect(stripe.checkout.sessions.list).toHaveBeenCalledWith(expect.objectContaining({ customer: 'cus_1', status: 'open' }));
  expect(stripe.checkout.sessions.expire).toHaveBeenCalledWith('cs_old');
  expect(stripe.checkout.sessions.expire.mock.invocationCallOrder[0]).toBeLessThan(
    stripe.subscriptions.list.mock.invocationCallOrder[0]
  );
});

describe('prices', () => {
  it('ignores a price id sent by the browser', async () => {
    await checkout({ ...annualTrial, priceId: 'price_old' });
    expect(created().line_items[0].price).toBe('price_a');
  });

  it('refuses a page that showed the old price after the switch', async () => {
    vi.stubEnv('VITE_PRO_PRICING', 'standard');
    vi.stubEnv('STRIPE_PRICE_PRO_ANNUAL_STANDARD', 'price_a2');
    expect(await checkout(annualTrial)).toMatchObject({ status: 409, body: { code: 'price_changed' } });
    expect((await checkout({ ...annualTrial, pricing: 'standard' })).status).toBe(200);
    expect(created().line_items[0].price).toBe('price_a2');
  });

  it('fails rather than fall back to the launch price when a new id is missing', () => {
    const env = { VITE_PRO_PRICING: 'standard', STRIPE_PRICE_PRO_ANNUAL: 'price_a' };
    expect(() => resolveCheckoutPrice({ plan: 'annual', env })).toThrow(/not available/);
  });

  it('rejects an unknown plan', () => {
    expect(() => resolveCheckoutPrice({ plan: 'weekly', env: {} })).toThrow(/monthly or annual/);
  });
});
