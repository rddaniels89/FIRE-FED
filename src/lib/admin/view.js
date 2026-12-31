/** Filters, labels and the newsletter export for the admin page. */

const DAY_MS = 24 * 60 * 60 * 1000;
export const NEW_USER_DAYS = 30;

const PAYMENT_PROBLEM = ['past_due', 'unpaid'];

/** Each is a tile showing a count, and a filter for the user list when clicked. */
export const SEGMENTS = [
  { id: 'all', label: 'All users', test: () => true },
  {
    id: 'new',
    label: `Joined in ${NEW_USER_DAYS} days`,
    test: (u, now) => Boolean(u.createdAt) && now - Date.parse(u.createdAt) <= NEW_USER_DAYS * DAY_MS,
  },
  { id: 'paid', label: 'Paying', test: (u) => u.plan === 'paid' },
  { id: 'complimentary', label: 'Complimentary Pro', test: (u) => u.plan === 'complimentary' },
  { id: 'newsletter', label: 'Newsletter opt-ins', test: (u) => u.newsletter },
  { id: 'unconfirmed', label: 'Email not confirmed', test: (u) => !u.confirmed },
  { id: 'payment', label: 'Payment failed', test: (u) => PAYMENT_PROBLEM.includes(u.subscriptionStatus) },
  { id: 'ending', label: 'Canceling', test: (u) => u.cancelAtPeriodEnd && ['paid', 'trial'].includes(u.plan) },
];

export function filterUsers(users, { segment = 'all', query = '', now = Date.now() } = {}) {
  const { test } = SEGMENTS.find((s) => s.id === segment) ?? SEGMENTS[0];
  const needle = query.trim().toLowerCase();
  return users.filter((u) => test(u, now) && (!needle || u.email.toLowerCase().includes(needle)));
}

export function planLabel(user) {
  if (PAYMENT_PROBLEM.includes(user.subscriptionStatus) && user.plan === 'free') return 'Payment failed';
  return { paid: 'Pro', trial: 'Pro trial', complimentary: 'Pro (complimentary)', free: 'Free' }[user.plan];
}

export const ACTION_LABELS = {
  grant_pro: 'Gave Pro',
  remove_pro: 'Removed Pro',
  resend_confirmation: 'Resent confirmation email',
  send_password_reset: 'Sent password reset email',
  refund: 'Refunded a payment',
  delete_user: 'Deleted account',
};

export function formatDate(iso) {
  if (!iso) return 'Never';
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Stripe amounts are in the currency's smallest unit, which is not always a hundredth. */
export function formatMoney(amount, currency) {
  const format = new Intl.NumberFormat(undefined, { style: 'currency', currency: currency.toUpperCase() });
  return format.format(amount / 10 ** format.resolvedOptions().maximumFractionDigits);
}

function csvCell(value) {
  let text = String(value ?? '');
  // An address may legally start with = or +, which a spreadsheet would run as a formula.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

/** People who ticked the newsletter box and confirmed the address is theirs. */
export function newsletterRecipients(users) {
  return users.filter((u) => u.newsletter && u.confirmed && u.email);
}

export function newsletterCsv(users) {
  const rows = newsletterRecipients(users).map((u) => [u.email, u.newsletterAt ?? '']);
  return [['email', 'opted_in_at'], ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}
