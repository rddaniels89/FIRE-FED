/* eslint-env node */
import { getStripe, resolveUsableCustomerId, sendError, sendJson } from '../stripe/_shared.js';
import { getSupabaseAdmin, loadSubscription, noStore, requireAdmin, requireUserId } from './_admin.js';

/**
 * GET /api/admin/payments?userId=...
 *
 * The user's most recent successful Stripe payments, newest first.
 */
export async function listPayments({ supabaseAdmin, stripe, userId }) {
  const subscription = await loadSubscription(supabaseAdmin, userId);
  const customer = await resolveUsableCustomerId({ stripe, storedCustomerId: subscription?.stripe_customer_id });
  if (!customer) return [];

  const { data } = await stripe.charges.list({ customer, limit: 20 });
  return data
    .filter((charge) => charge.status === 'succeeded')
    .map((charge) => ({
      id: charge.id,
      createdAt: new Date(charge.created * 1000).toISOString(),
      amount: charge.amount,
      refunded: charge.amount_refunded,
      currency: charge.currency,
      disputed: Boolean(charge.disputed),
    }));
}

export default async function handler(req, res) {
  noStore(res);
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  try {
    await requireAdmin(req);
    const userId = requireUserId(req.query?.userId);
    const payments = await listPayments({ supabaseAdmin: getSupabaseAdmin(), stripe: getStripe(), userId });
    return sendJson(res, 200, { payments });
  } catch (error) {
    return sendError(res, error);
  }
}
