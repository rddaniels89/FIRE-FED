import { supabase, isSupabaseAvailable } from '../../supabaseClient';

/** Thrown for any refused request, so the page can tell "not an admin" from a fault. */
export class AdminApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
  }
}

async function adminFetch(path, options = {}) {
  // Guests and on-device accounts have no session to check, so they are refused here.
  const { data } = isSupabaseAvailable ? await supabase.auth.getSession() : { data: null };
  const token = data?.session?.access_token;
  if (!token) throw new AdminApiError(401, 'Sign in again to continue.');

  const response = await fetch(path, {
    ...options,
    headers: { ...options.headers, Authorization: `Bearer ${token}` },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    throw new AdminApiError(response.status, body?.error || `The server did not respond as expected (${response.status}).`);
  }
  return body;
}

export const fetchOverview = () => adminFetch('/api/admin/overview');

export const fetchPayments = async (userId) =>
  (await adminFetch(`/api/admin/payments?userId=${encodeURIComponent(userId)}`)).payments;

export const runAdminAction = (payload) =>
  adminFetch('/api/admin/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
