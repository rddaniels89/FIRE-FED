/**
 * What Pro costs and how the trial works. The pages and the checkout endpoint
 * both read this file, so the price someone is shown is the price they are sent
 * to pay. Free of `import.meta` because the server functions import it too.
 *
 * `launch` is the original price. `standard` replaces it for new customers when
 * VITE_PRO_PRICING is set to "standard". An existing subscription stays on the
 * Stripe price it was created with, so nobody's price changes with the switch.
 */
export const PRICE_BOOKS = Object.freeze({
  launch: Object.freeze({ id: 'launch', monthly: 9.99, annual: 99 }),
  standard: Object.freeze({ id: 'standard', monthly: 14.99, annual: 129 }),
});

/** The trial comes with the annual plan only, once per customer. */
export const TRIAL_DAYS = 14;

export function getPriceBook(name) {
  return String(name ?? '').trim().toLowerCase() === 'standard' ? PRICE_BOOKS.standard : PRICE_BOOKS.launch;
}

/** "$9.99", "$99". */
export function formatPrice(amount) {
  return `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
}

/** Whole percent saved by paying yearly instead of twelve monthly payments. */
export function annualSavingsPercent(book) {
  return Math.floor((1 - book.annual / (book.monthly * 12)) * 100);
}

/** The day a trial started at `now` is first charged. */
export function trialChargeDate(now = new Date()) {
  return new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
}

/** Subscriptions that never got past the first payment do not use up the trial. */
export const NEVER_STARTED = Object.freeze(['incomplete', 'incomplete_expired']);

export function hasSubscribedBefore(row) {
  return Boolean(row?.stripe_subscription_id) && !NEVER_STARTED.includes(row.status);
}
