/* eslint-env node */
/**
 * What a checkout should charge, decided on the server. Kept free of the Stripe
 * SDK and of Supabase client construction so it can be tested directly.
 */
import { NEVER_STARTED, TRIAL_DAYS, getPriceBook, hasSubscribedBefore } from '../../src/lib/pricing.js';

const ENDED = ['canceled', ...NEVER_STARTED];

function checkoutError(statusCode, code, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

/**
 * The Stripe price for a plan. The browser never chooses the price id: it could
 * otherwise keep buying at a price that is no longer offered.
 */
export function resolveCheckoutPrice({ plan, env = process.env }) {
  const book = getPriceBook(env.VITE_PRO_PRICING);
  const ids =
    book.id === 'standard'
      ? { monthly: env.STRIPE_PRICE_PRO_MONTHLY_STANDARD, annual: env.STRIPE_PRICE_PRO_ANNUAL_STANDARD }
      : {
          // The browser used to send the VITE_ id and it won, so it still does.
          monthly: env.VITE_STRIPE_PRICE_PRO_MONTHLY || env.STRIPE_PRICE_PRO_MONTHLY,
          annual: env.VITE_STRIPE_PRICE_PRO_ANNUAL || env.STRIPE_PRICE_PRO_ANNUAL,
        };

  if (plan !== 'monthly' && plan !== 'annual') {
    throw checkoutError(400, 'unknown_plan', 'Choose a monthly or annual plan.');
  }
  // Never falls back to the other plan or price: that would charge an amount
  // the page did not show.
  if (!ids[plan]) throw checkoutError(400, 'price_missing', 'This plan is not available right now.');
  return { priceId: ids[plan], pricing: book.id };
}

/**
 * Closes checkouts this customer left open, for example in another tab. Each
 * would otherwise stay payable for a day and add a second subscription. Runs
 * before the subscriptions are read, so one completed just now is seen there.
 */
export async function expireOpenCheckouts({ stripe, customerId }) {
  if (!customerId) return;
  const { data } = await stripe.checkout.sessions.list({ customer: customerId, status: 'open', limit: 100 });
  await Promise.all((data ?? []).map((session) => stripe.checkout.sessions.expire(session.id)));
}

/** Everything Stripe knows this customer ever subscribed to. */
export async function listSubscriptions({ stripe, customerId }) {
  if (!customerId) return [];
  const { data } = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100 });
  return data ?? [];
}

/**
 * The trial length for this checkout, 0 for none. Throws when going ahead would
 * charge something the customer was not shown, or charge them twice.
 */
export function resolveTrial({ plan, trialShown, pricingShown, pricing, row, subscriptions }) {
  // The webhook can lag behind the return from checkout, so Stripe is asked
  // rather than our own table.
  if (subscriptions.some((sub) => !ENDED.includes(sub.status))) {
    throw checkoutError(409, 'already_subscribed', 'You already have a Pro subscription. Use Manage subscription to change it.');
  }
  // A tab opened before the switch sends the old name, or none at all.
  if (pricingShown !== pricing) {
    throw checkoutError(409, 'price_changed', 'This page is out of date. Reload it to see the current price.');
  }

  if (plan !== 'annual' || !trialShown) return 0;

  const usedBefore = hasSubscribedBefore(row) || subscriptions.some((sub) => !NEVER_STARTED.includes(sub.status));
  if (usedBefore) {
    throw checkoutError(409, 'trial_used', 'The free trial has already been used on this account. You can still subscribe today.');
  }
  return TRIAL_DAYS;
}
