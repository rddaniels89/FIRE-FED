/* eslint-env node */
import { getSupabaseAdmin, requireAuthedUser } from '../stripe/_shared.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * Only `app_metadata` counts. It can be written solely with the service role
 * key or in the SQL editor; `user_metadata` is writable by the user.
 */
export function isAdminUser(user) {
  return user?.app_metadata?.is_admin === true;
}

/**
 * Every admin endpoint starts here. The user is looked up from the token on
 * each request, so taking the flag away works at once.
 */
export async function requireAdmin(req, { authenticate = requireAuthedUser } = {}) {
  const { user } = await authenticate(req);
  if (!isAdminUser(user)) throw httpError(403, 'Forbidden');
  return user;
}

export function requireUserId(value) {
  const id = String(value ?? '').trim();
  if (!UUID.test(id)) throw httpError(400, 'Missing or invalid user id');
  return id;
}

export function noStore(res) {
  res.setHeader('Cache-Control', 'no-store');
}

const PRO_STATUSES = ['active', 'trialing'];

/** Whether the account has Pro without a Stripe subscription, and by which route. */
export function complimentarySources({ user, subscription }) {
  const meta = user?.app_metadata ?? {};
  return {
    metadata: meta.subscription_plan === 'pro' || meta.role === 'pro',
    // A row set to active by hand in the database, with nothing behind it in Stripe.
    manualRow: PRO_STATUSES.includes(subscription?.status) && !subscription?.stripe_subscription_id,
  };
}

/** 'paid', 'trial', 'complimentary' or 'free'. */
export function planOf({ user, subscription }) {
  if (subscription?.stripe_subscription_id) {
    if (subscription.status === 'active') return 'paid';
    if (subscription.status === 'trialing') return 'trial';
  }
  const comp = complimentarySources({ user, subscription });
  return comp.metadata || comp.manualRow ? 'complimentary' : 'free';
}

export async function loadSubscription(supabaseAdmin, userId) {
  const { data, error } = await supabaseAdmin
    .from('subscriptions')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

export { getSupabaseAdmin };
