import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let auth;
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../supabaseClient', () => ({
  isSupabaseAvailable: true,
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } },
}));

const { default: ProFeatures } = await import('../ProFeatures');

const show = (subscription = null, isProUser = false) => {
  auth = {
    user: { id: 'u1' },
    isAuthenticated: true,
    isProUser,
    subscription,
    subscriptionLoading: false,
    refreshSubscription: vi.fn(),
  };
  return render(<MemoryRouter><ProFeatures /></MemoryRouter>);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-04T17:00:00Z') });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('ProFeatures trial', () => {
  it('states the charge, its date and how to cancel beside the trial button', () => {
    const { container } = show();
    expect(screen.getByRole('button', { name: 'Start 14-day free trial' })).toBeEnabled();
    expect(container.textContent).toContain('$0 today.');
    expect(container.textContent).toContain('charged $99 on January 18, 2027');
    expect(container.textContent).toContain('cancel before that date with Manage subscription');
  });

  it('offers no trial to someone who subscribed before', () => {
    show({ stripe_subscription_id: 'sub_1', status: 'canceled' });
    expect(screen.queryByRole('button', { name: /free trial/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Upgrade annually' })).toBeEnabled();
  });

  it('drops the trial offer when the server says it was used', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, json: async () => ({ code: 'trial_used', error: 'Already used.' }) }));
    vi.stubGlobal('fetch', fetchMock);
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Start 14-day free trial' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Upgrade annually' })).toBeEnabled());
    expect(screen.getByRole('status')).toHaveTextContent('Already used.');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ plan: 'annual', trial: true, pricing: 'launch' });
  });

  it('tells a trial member when the card is charged, and that a canceled trial is free', () => {
    const trial = { stripe_subscription_id: 'sub_1', status: 'trialing', current_period_end: '2027-01-18T17:00:00Z' };
    const { container, unmount } = show(trial, true);
    expect(container.textContent).toContain('Your trial ends on January 18, 2027, and your card is charged');
    unmount();
    const canceled = show({ ...trial, cancel_at_period_end: true }, true);
    expect(canceled.container.textContent).toContain('Your card will not be charged.');
  });

  it('gives someone with a failed payment a way into billing', () => {
    show({ stripe_subscription_id: 'sub_1', status: 'past_due' });
    expect(screen.getByRole('button', { name: 'Manage subscription' })).toBeEnabled();
  });
});
