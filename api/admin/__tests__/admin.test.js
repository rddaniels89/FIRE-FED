/* eslint-env node */
import { describe, expect, it, vi } from 'vitest';
import { planOf, requireAdmin } from '../_admin.js';
import { runAction } from '../action.js';
import { buildOverview } from '../overview.js';
import { listPayments } from '../payments.js';

const ADMIN = { id: '00000000-0000-4000-8000-000000000001', email: 'owner@example.com', app_metadata: { is_admin: true } };
const USER_ID = '00000000-0000-4000-8000-000000000002';
const target = (extra = {}) => ({
  id: USER_ID,
  email: 'Fed@example.gov',
  email_confirmed_at: '2026-09-10T12:00:00Z',
  app_metadata: {},
  user_metadata: {},
  ...extra,
});

/** Enough of supabase-js for these endpoints, over plain arrays. */
function fakeSupabase({ users = [], tables = {}, errors = {}, pageCap = 1000 } = {}) {
  const calls = [];
  const db = { subscriptions: [], scenarios: [], admin_actions: [], ...tables };
  const auth = (name) => (...args) => {
    calls.push([name, ...args]);
    return Promise.resolve({ data: {}, error: errors[name] ?? null });
  };
  return {
    calls,
    db,
    auth: {
      resend: auth('resend'),
      resetPasswordForEmail: auth('resetPasswordForEmail'),
      admin: {
        listUsers: async ({ page }) => ({
          data: { users: users.slice((page - 1) * pageCap, page * pageCap), total: 0 },
          error: null,
        }),
        getUserById: async (id) => {
          const user = users.find((u) => u.id === id);
          return user ? { data: { user }, error: null } : { data: { user: null }, error: { status: 404 } };
        },
        updateUserById: auth('updateUserById'),
        deleteUser: auth('deleteUser'),
      },
    },
    from(table) {
      let rows = db[table];
      let write = null;
      const settle = () => {
        if (errors[table]) return { data: null, error: errors[table] };
        if (write?.insert) {
          const row = { id: `log-${rows.length + 1}`, outcome: 'started', ...write.insert };
          db[table].push(row);
          return { data: [row], error: null };
        }
        if (write?.update) for (const row of rows) Object.assign(row, write.update);
        return { data: rows, error: null };
      };
      const query = {
        select: () => query,
        order: () => query,
        limit: () => query,
        insert: (row) => ((write = { insert: row }), query),
        update: (row) => ((write = { update: row }), query),
        eq: (key, value) => ((rows = rows.filter((r) => r[key] === value)), query),
        range: (from, to) => ((rows = rows.slice(from, Math.min(to + 1, from + pageCap))), query),
        maybeSingle: async () => {
          const { data, error } = settle();
          return { data: data?.[0] ?? null, error };
        },
        single: async () => {
          const { data, error } = settle();
          return { data: data?.[0] ?? null, error };
        },
        then: (resolve, reject) => Promise.resolve(settle()).then(resolve, reject),
      };
      return query;
    },
  };
}

const run = (supabaseAdmin, body, stripe) =>
  runAction({
    admin: ADMIN,
    supabaseAdmin,
    body: { userId: USER_ID, ...body },
    getStripeClient: () => {
      if (!stripe) throw new Error('Stripe should not be needed');
      return stripe;
    },
    baseUrl: 'https://app.example',
    log: () => {},
  });

describe('who is let in', () => {
  const as = (user) => requireAdmin({}, { authenticate: async () => ({ user }) });

  it('accepts only the server-written flag', async () => {
    await expect(as(ADMIN)).resolves.toBe(ADMIN);
    await expect(as(target())).rejects.toMatchObject({ statusCode: 403 });
    // user_metadata can be written by the user themselves.
    await expect(as(target({ user_metadata: { is_admin: true } }))).rejects.toMatchObject({ statusCode: 403 });
    await expect(as(target({ app_metadata: { is_admin: 'true' } }))).rejects.toMatchObject({ statusCode: 403 });
  });

  it.each(['overview', 'payments', 'action'])('%s refuses a request with no token', async (name) => {
    const { default: handler } = await import(`../${name}.js`);
    const headers = {};
    const res = { setHeader: (k, v) => (headers[k] = v), end: vi.fn() };
    await handler({ method: name === 'action' ? 'POST' : 'GET', headers: {}, query: {}, body: {} }, res);
    expect(res.statusCode).toBe(401);
    expect(headers['Cache-Control']).toBe('no-store');
  });
});

describe('planOf', () => {
  it.each([
    ['paid', { subscription: { status: 'active', stripe_subscription_id: 'sub_1' } }],
    ['trial', { subscription: { status: 'trialing', stripe_subscription_id: 'sub_1' } }],
    ['complimentary', { subscription: { status: 'active', stripe_subscription_id: null } }],
    ['complimentary', { user: { app_metadata: { subscription_plan: 'pro' } } }],
    ['free', { subscription: { status: 'past_due', stripe_subscription_id: 'sub_1' } }],
    ['free', {}],
  ])('%s', (expected, input) => expect(planOf(input)).toBe(expected));
});

describe('overview', () => {
  it('reads past the page cap and never returns what a scenario holds', async () => {
    const users = Array.from({ length: 5 }, (_, i) => target({ id: `u${i}`, created_at: `2026-01-0${i + 1}T00:00:00Z` }));
    const supabase = fakeSupabase({
      users,
      pageCap: 2,
      tables: {
        scenarios: [1, 2, 3].map((n) => ({ id: n, user_id: 'u0', updated_at: `2026-02-0${n}T00:00:00Z`, tsp_data: { salary: 98765 } })),
      },
    });
    const result = await buildOverview(supabase);
    expect(result.users.map((u) => u.id)).toEqual(['u4', 'u3', 'u2', 'u1', 'u0']);
    expect(result.users.at(-1).scenarioCount).toBe(3);
    expect(result.lastScenarioSavedAt).toBe('2026-02-03T00:00:00Z');
    expect(result.truncated).toBe(false);
    expect(JSON.stringify(result)).not.toContain('98765');
  });

  it('still loads before the actions table exists', async () => {
    const supabase = fakeSupabase({ errors: { admin_actions: { code: 'PGRST205' } } });
    await expect(buildOverview(supabase)).resolves.toMatchObject({ actionsReady: false, actions: [] });
  });
});

describe('actions', () => {
  it('gives Pro and records it', async () => {
    const supabase = fakeSupabase({ users: [target()] });
    await expect(run(supabase, { action: 'grant_pro' })).resolves.toMatchObject({ httpStatus: 200 });
    expect(supabase.calls).toEqual([['updateUserById', USER_ID, { app_metadata: { subscription_plan: 'pro' } }]]);
    expect(supabase.db.admin_actions).toEqual([
      expect.objectContaining({ admin_user_id: ADMIN.id, target_user_id: USER_ID, action: 'grant_pro', outcome: 'done' }),
    ]);
  });

  it('does nothing when the action cannot be recorded', async () => {
    const supabase = fakeSupabase({ users: [target()], errors: { admin_actions: { code: 'PGRST205', message: 'x' } } });
    await expect(run(supabase, { action: 'grant_pro' })).rejects.toMatchObject({ statusCode: 409 });
    expect(supabase.calls).toEqual([]);
  });

  it('records a failure and shows the reason', async () => {
    const supabase = fakeSupabase({
      users: [target()],
      errors: { resetPasswordForEmail: { message: 'email rate limit exceeded' } },
    });
    const result = await run(supabase, { action: 'send_password_reset' });
    expect(result.httpStatus).toBe(502);
    expect(result.body.error).toContain('email rate limit exceeded');
    expect(supabase.db.admin_actions[0]).toMatchObject({ outcome: 'failed', detail: 'email rate limit exceeded' });
  });

  it('removes Pro that was set by hand in the subscriptions table', async () => {
    const subscriptions = [{ user_id: USER_ID, status: 'active', stripe_subscription_id: null }];
    const supabase = fakeSupabase({ users: [target()], tables: { subscriptions } });
    await run(supabase, { action: 'remove_pro' });
    expect(subscriptions[0].status).toBe('canceled');
  });

  it('will not remove Pro that someone pays for', async () => {
    const subscriptions = [{ user_id: USER_ID, status: 'active', stripe_subscription_id: 'sub_1' }];
    const supabase = fakeSupabase({ users: [target()], tables: { subscriptions } });
    await expect(run(supabase, { action: 'remove_pro' })).rejects.toMatchObject({ statusCode: 409 });
    expect(subscriptions[0].status).toBe('active');
  });

  it.each(['constructor', 'nope', undefined])('refuses the unknown action %s', async (action) => {
    await expect(run(fakeSupabase({ users: [target()] }), { action })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('refund', () => {
  const charge = {
    id: 'ch_1', customer: 'cus_1', status: 'succeeded', amount: 900, amount_refunded: 200, currency: 'usd', created: 1,
  };
  const setup = (over = {}) => {
    const stripe = {
      charges: { retrieve: vi.fn(async () => ({ ...charge, ...over })) },
      refunds: { create: vi.fn(async () => ({ id: 're_1' })) },
    };
    const supabase = fakeSupabase({
      users: [target()],
      tables: { subscriptions: [{ user_id: USER_ID, status: 'active', stripe_customer_id: 'cus_1' }] },
    });
    return { stripe, supabase };
  };
  const body = { action: 'refund', chargeId: 'ch_1', amount: 700, confirmEmail: 'fed@example.gov' };

  it('refunds what is left, once', async () => {
    const { stripe, supabase } = setup();
    await expect(run(supabase, body, stripe)).resolves.toMatchObject({ httpStatus: 200 });
    expect(stripe.refunds.create).toHaveBeenCalledWith(
      { charge: 'ch_1', amount: 700 },
      { idempotencyKey: 'admin-refund-ch_1-200' }
    );
  });

  it.each([
    ['the email is not typed', {}, { confirmEmail: '' }],
    ['the email is wrong', {}, { confirmEmail: 'someone@else.gov' }],
    ['the payment is another customer’s', { customer: 'cus_2' }, {}],
    ['the amount has changed', { amount_refunded: 500 }, {}],
    ['it is already refunded', { amount_refunded: 900 }, { amount: 0 }],
    ['it is disputed', { disputed: true }, {}],
  ])('refuses when %s', async (_name, over, bodyOver) => {
    const { stripe, supabase } = setup(over);
    await expect(run(supabase, { ...body, ...bodyOver }, stripe)).rejects.toThrow();
    expect(stripe.refunds.create).not.toHaveBeenCalled();
    expect(supabase.db.admin_actions).toEqual([]);
  });

  it('lists only successful payments', async () => {
    const { supabase } = setup();
    const stripe = {
      customers: { retrieve: async () => ({ id: 'cus_1' }) },
      charges: { list: async () => ({ data: [charge, { ...charge, id: 'ch_2', status: 'failed' }] }) },
    };
    const payments = await listPayments({ supabaseAdmin: supabase, stripe, userId: USER_ID });
    expect(payments.map((p) => p.id)).toEqual(['ch_1']);
  });
});

describe('delete', () => {
  const body = { action: 'delete_user', confirmEmail: 'fed@example.gov' };

  const noCheckouts = { sessions: { list: async () => ({ data: [] }) } };

  it('closes open checkouts, then ends live subscriptions, then deletes the account', async () => {
    const supabase = fakeSupabase({
      users: [target()],
      tables: { subscriptions: [{ user_id: USER_ID, stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1' }] },
    });
    const stripe = {
      checkout: {
        sessions: {
          list: async () => ({ data: [{ id: 'cs_1' }] }),
          expire: async (id) => supabase.calls.push(['expire', id]),
        },
      },
      subscriptions: {
        list: async () => ({ data: [{ id: 'sub_1', status: 'past_due' }, { id: 'sub_0', status: 'canceled' }] }),
        cancel: vi.fn(async (id) => supabase.calls.push(['cancel', id])),
      },
    };
    await run(supabase, body, stripe);
    expect(supabase.calls).toEqual([['expire', 'cs_1'], ['cancel', 'sub_1'], ['deleteUser', USER_ID]]);
  });

  it('keeps the account when the subscription cannot be ended', async () => {
    const supabase = fakeSupabase({
      users: [target()],
      tables: { subscriptions: [{ user_id: USER_ID, stripe_customer_id: 'cus_1' }] },
    });
    const stripe = {
      checkout: noCheckouts,
      subscriptions: {
        list: async () => ({ data: [{ id: 'sub_1', status: 'active' }] }),
        cancel: async () => {
          throw new Error('Stripe is down');
        },
      },
    };
    await expect(run(supabase, body, stripe)).resolves.toMatchObject({ httpStatus: 502 });
    expect(supabase.calls).toEqual([]);
  });

  it('needs the typed email, and never deletes an admin', async () => {
    const supabase = fakeSupabase({ users: [target()] });
    await expect(run(supabase, { action: 'delete_user' })).rejects.toMatchObject({ statusCode: 400 });
    const admins = fakeSupabase({ users: [target({ app_metadata: { is_admin: true } })] });
    await expect(run(admins, body)).rejects.toMatchObject({ statusCode: 409 });
    expect([...supabase.calls, ...admins.calls]).toEqual([]);
  });
});
