import { describe, expect, it } from 'vitest';
import { filterUsers, formatMoney, newsletterCsv } from '../view';

const user = (over) => ({
  id: over.email, createdAt: '2026-01-01T00:00:00Z', confirmed: true, plan: 'free', newsletter: false,
  subscriptionStatus: null, cancelAtPeriodEnd: false, ...over,
});

describe('filterUsers', () => {
  const users = [
    user({ email: 'New@example.gov', createdAt: '2026-12-20T00:00:00Z' }),
    user({ email: 'due@example.gov', subscriptionStatus: 'past_due' }),
  ];
  const now = Date.parse('2026-12-31T00:00:00Z');

  it('combines the tile with the search', () => {
    expect(filterUsers(users, { segment: 'new', now }).map((u) => u.email)).toEqual(['New@example.gov']);
    expect(filterUsers(users, { segment: 'payment' }).map((u) => u.email)).toEqual(['due@example.gov']);
    expect(filterUsers(users, { query: ' new@ ' })).toHaveLength(1);
    expect(filterUsers(users, { segment: 'payment', query: 'new@' })).toHaveLength(0);
  });
});

describe('newsletterCsv', () => {
  it('has only confirmed opt-ins, and disarms spreadsheet formulas', () => {
    const csv = newsletterCsv([
      user({ email: 'yes@example.gov', newsletter: true, newsletterAt: '2026-02-02T00:00:00.000Z' }),
      user({ email: '=cmd@example.gov', newsletter: true }),
      user({ email: 'no@example.gov' }),
      user({ email: 'unconfirmed@example.gov', newsletter: true, confirmed: false }),
    ]);
    expect(csv.split('\r\n')).toEqual([
      '"email","opted_in_at"',
      '"yes@example.gov","2026-02-02T00:00:00.000Z"',
      '"\'=cmd@example.gov",""',
    ]);
  });
});

it('formats currencies with and without cents', () => {
  expect(formatMoney(900, 'usd')).toContain('9.00');
  expect(formatMoney(900, 'jpy')).toContain('900');
});
