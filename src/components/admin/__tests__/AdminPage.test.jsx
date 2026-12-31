import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ fetchOverview: vi.fn(), fetchPayments: vi.fn(), runAdminAction: vi.fn() }));
vi.mock('../../../lib/admin/api', () => api);

import AdminPage from '../AdminPage';

const user = {
  id: 'u1', email: 'fed@example.gov', createdAt: '2026-01-01T00:00:00Z', lastSignInAt: null, confirmed: true,
  isAdmin: false, plan: 'free', subscriptionStatus: null, cancelAtPeriodEnd: false, currentPeriodEnd: null,
  stripeCustomerId: null, newsletter: false, newsletterAt: null, scenarioCount: 2,
};
const overview = { users: [user], truncated: false, lastScenarioSavedAt: null, actionsReady: true, actions: [] };
const page = () => render(<AdminPage notFound={<p>Page not found</p>} />);
const button = (name) => screen.getByRole('button', { name });

describe('AdminPage', () => {
  beforeEach(() => {
    api.fetchOverview.mockResolvedValue(overview);
    api.runAdminAction.mockResolvedValue({ ok: true });
  });

  it('looks like any missing page to someone who is not an admin', async () => {
    api.fetchOverview.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
    page();
    expect(await screen.findByText('Page not found')).toBeInTheDocument();
    expect(screen.queryByText('Admin')).not.toBeInTheDocument();
  });

  it('asks before acting, then reloads', async () => {
    page();
    fireEvent.click(await screen.findByRole('button', { name: 'fed@example.gov' }));
    fireEvent.click(button('Give Pro'));
    expect(api.runAdminAction).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByText(/Give this account Pro/).closest('form')).getByRole('button', { name: 'Give Pro' }));
    await waitFor(() => expect(api.fetchOverview).toHaveBeenCalledTimes(2));
    expect(api.runAdminAction).toHaveBeenCalledWith({ action: 'grant_pro', userId: 'u1' });
    expect(screen.getByRole('status')).toHaveTextContent('Pro given.');
  });

  it('keeps deletion locked until the email is typed', async () => {
    page();
    fireEvent.click(await screen.findByRole('button', { name: 'fed@example.gov' }));
    fireEvent.click(button('Delete account'));
    const form = within(screen.getByText('Delete this account?').closest('form'));
    const confirm = form.getByRole('button', { name: 'Delete account' });
    expect(confirm).toBeDisabled();
    fireEvent.change(form.getByRole('textbox'), { target: { value: 'fed@example.gov' } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(api.runAdminAction).toHaveBeenCalledWith({ action: 'delete_user', userId: 'u1', confirmEmail: 'fed@example.gov' })
    );
  });

  it('turns actions off until they can be recorded', async () => {
    api.fetchOverview.mockResolvedValue({ ...overview, actionsReady: false });
    page();
    fireEvent.click(await screen.findByRole('button', { name: 'fed@example.gov' }));
    expect(button('Give Pro')).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('supabase-admin-schema.sql');
  });
});
