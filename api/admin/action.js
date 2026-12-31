/* eslint-env node */
import { getBaseUrl, getStripe, sendError, sendJson } from '../stripe/_shared.js';
import {
  complimentarySources,
  getSupabaseAdmin,
  httpError,
  isAdminUser,
  loadSubscription,
  noStore,
  planOf,
  requireAdmin,
  requireUserId,
} from './_admin.js';

/**
 * POST /api/admin/action  { action, userId, confirmEmail?, chargeId?, amount? }
 *
 * Runs one admin action on one account. Each action checks that it applies,
 * is recorded in `admin_actions`, runs, and has its outcome recorded. If the
 * record cannot be written the action does not run.
 *
 * Refunds and deletions cannot be undone, so for those the caller must also
 * send the account's email address, typed by the admin.
 */

const ENDED = ['canceled', 'incomplete_expired'];

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

function ignoreMissing(error) {
  if (error?.code !== 'resource_missing') throw error;
}

async function expireOpenCheckouts({ stripe, customer }) {
  if (!customer) return;
  try {
    const { data } = await stripe.checkout.sessions.list({ customer, status: 'open', limit: 100 });
    // Fails if the person pays at this very moment. The deletion then stops, and
    // trying again finds the new subscription.
    for (const session of data) await stripe.checkout.sessions.expire(session.id);
  } catch (error) {
    ignoreMissing(error);
  }
}

/**
 * Subscriptions that could still bill this person. Deleting the account
 * removes our only link to them, so they have to be ended first.
 */
async function billableSubscriptions({ stripe, subscription }) {
  const found = new Map();

  if (subscription?.stripe_customer_id) {
    try {
      const { data } = await stripe.subscriptions.list({
        customer: subscription.stripe_customer_id,
        status: 'all',
        limit: 100,
      });
      for (const sub of data) found.set(sub.id, sub);
    } catch (error) {
      ignoreMissing(error);
    }
  }
  if (subscription?.stripe_subscription_id && !found.has(subscription.stripe_subscription_id)) {
    try {
      const sub = await stripe.subscriptions.retrieve(subscription.stripe_subscription_id);
      found.set(sub.id, sub);
    } catch (error) {
      ignoreMissing(error);
    }
  }
  return [...found.values()].filter((sub) => !ENDED.includes(sub.status));
}

/**
 * Each entry validates in `prepare`, which must change nothing, and returns the
 * function that does the work. That function returns the detail to record.
 */
export const ACTIONS = {
  grant_pro: {
    async prepare({ user, subscription, supabaseAdmin }) {
      if (planOf({ user, subscription }) !== 'free') throw httpError(409, 'This account already has Pro.');
      return async () => {
        unwrap(await supabaseAdmin.auth.admin.updateUserById(user.id, { app_metadata: { subscription_plan: 'pro' } }));
      };
    },
  },

  remove_pro: {
    async prepare({ user, subscription, supabaseAdmin }) {
      const comp = complimentarySources({ user, subscription });
      if (!comp.metadata && !comp.manualRow) {
        throw httpError(409, 'This account has no complimentary Pro to remove. Paid plans are canceled in Stripe.');
      }
      return async () => {
        if (comp.metadata) {
          // Supabase merges app_metadata and drops keys set to null.
          const cleared = { subscription_plan: null };
          if (user.app_metadata?.role === 'pro') cleared.role = null;
          unwrap(await supabaseAdmin.auth.admin.updateUserById(user.id, { app_metadata: cleared }));
        }
        if (comp.manualRow) {
          unwrap(await supabaseAdmin.from('subscriptions').update({ status: 'canceled' }).eq('user_id', user.id));
        }
      };
    },
  },

  resend_confirmation: {
    async prepare({ user, supabaseAdmin }) {
      if (user.email_confirmed_at) throw httpError(409, 'This email address is already confirmed.');
      return async () => {
        unwrap(await supabaseAdmin.auth.resend({ type: 'signup', email: user.email }));
      };
    },
  },

  send_password_reset: {
    async prepare({ user, supabaseAdmin, baseUrl }) {
      return async () => {
        unwrap(await supabaseAdmin.auth.resetPasswordForEmail(user.email, { redirectTo: `${baseUrl}/auth/reset` }));
      };
    },
  },

  refund: {
    confirmEmail: true,
    async prepare({ subscription, getStripeClient, body }) {
      const chargeId = String(body.chargeId ?? '');
      if (!/^(ch|py)_\w+$/.test(chargeId)) throw httpError(400, 'Missing or invalid payment id');

      const stripe = getStripeClient();
      const charge = await stripe.charges.retrieve(chargeId);
      if (!subscription?.stripe_customer_id || charge.customer !== subscription.stripe_customer_id) {
        throw httpError(409, 'That payment does not belong to this account.');
      }
      if (charge.disputed) throw httpError(409, 'That payment is disputed. Handle it in Stripe.');
      const remaining = charge.amount - charge.amount_refunded;
      if (charge.status !== 'succeeded' || remaining <= 0) {
        throw httpError(409, 'There is nothing left to refund on that payment.');
      }
      if (body.amount !== remaining) {
        throw httpError(409, 'The refundable amount has changed. Reload and check it again.');
      }
      return async () => {
        await stripe.refunds.create(
          { charge: chargeId, amount: remaining },
          // A double click or a second tab gets the first refund back.
          { idempotencyKey: `admin-refund-${chargeId}-${charge.amount_refunded}` }
        );
        return `${chargeId}: ${remaining} ${charge.currency} (smallest unit)`;
      };
    },
  },

  delete_user: {
    confirmEmail: true,
    async prepare({ admin, user, subscription, supabaseAdmin, getStripeClient }) {
      if (user.id === admin.id || isAdminUser(user)) throw httpError(409, 'An admin account cannot be deleted here.');

      const inStripe = subscription?.stripe_customer_id || subscription?.stripe_subscription_id;
      const stripe = inStripe ? getStripeClient() : null;

      return async () => {
        // An open checkout could still be paid after the account is gone, so it
        // is closed first, and subscriptions are looked up only after that.
        if (stripe) await expireOpenCheckouts({ stripe, customer: subscription.stripe_customer_id });
        const live = stripe ? await billableSubscriptions({ stripe, subscription }) : [];
        for (const sub of live) await stripe.subscriptions.cancel(sub.id);
        // Scenarios, plan history and the subscription row go with it (ON DELETE CASCADE).
        unwrap(await supabaseAdmin.auth.admin.deleteUser(user.id));
        return live.length ? `canceled ${live.map((sub) => sub.id).join(', ')}` : null;
      };
    },
  },
};

export async function runAction({ admin, body, supabaseAdmin, getStripeClient, baseUrl, log = console.error }) {
  const spec = Object.hasOwn(ACTIONS, body.action) ? ACTIONS[body.action] : null;
  if (!spec) throw httpError(400, 'Unknown action');
  const userId = requireUserId(body.userId);

  const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
  if (error && error.status !== 404) throw error;
  const user = data?.user;
  if (!user) throw httpError(404, 'That account no longer exists.');

  if (spec.confirmEmail) {
    const typed = String(body.confirmEmail ?? '').trim().toLowerCase();
    if (!typed || typed !== (user.email ?? '').toLowerCase()) {
      throw httpError(400, 'The email address you typed does not match this account.');
    }
  }

  const subscription = await loadSubscription(supabaseAdmin, userId);
  const perform = await spec.prepare({ admin, user, subscription, supabaseAdmin, getStripeClient, baseUrl, body });

  const { data: entry, error: logError } = await supabaseAdmin
    .from('admin_actions')
    .insert({ admin_user_id: admin.id, action: body.action, target_user_id: userId })
    .select('id')
    .single();
  if (logError) {
    log('[admin] could not record the action, so it was not run', logError.message);
    throw httpError(409, 'Nothing was changed: the action could not be recorded. Run supabase-admin-schema.sql first.');
  }

  const finish = async (outcome, detail) => {
    const { error: finishError } = await supabaseAdmin
      .from('admin_actions')
      .update({ outcome, detail: detail ?? null })
      .eq('id', entry.id);
    if (finishError) log('[admin] could not record the outcome', entry.id, outcome, finishError.message);
  };

  try {
    await finish('done', await perform());
  } catch (cause) {
    const message = cause?.message || 'Unknown error';
    await finish('failed', message.slice(0, 500));
    // The caller is the owner, so the provider's own reason is shown.
    return { httpStatus: 502, body: { error: `The action did not complete: ${message}` } };
  }
  return { httpStatus: 200, body: { ok: true } };
}

export default async function handler(req, res) {
  noStore(res);
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  try {
    const admin = await requireAdmin(req);
    const { httpStatus, body } = await runAction({
      admin,
      body: typeof req.body === 'object' && req.body ? req.body : {},
      supabaseAdmin: getSupabaseAdmin(),
      getStripeClient: getStripe,
      baseUrl: getBaseUrl(req),
    });
    return sendJson(res, httpStatus, body);
  } catch (error) {
    return sendError(res, error);
  }
}
