import { describe, expect, it } from 'vitest';
import { PRICE_BOOKS, annualSavingsPercent, formatPrice, getPriceBook } from '../pricing';

describe('pricing', () => {
  it('shows the launch price unless the switch says standard', () => {
    for (const value of [undefined, '', 'true', 'launch']) expect(getPriceBook(value)).toBe(PRICE_BOOKS.launch);
    expect(getPriceBook(' Standard ')).toBe(PRICE_BOOKS.standard);
  });

  it('formats both price books and never overstates the saving', () => {
    expect(Object.values(PRICE_BOOKS).map((b) => [formatPrice(b.monthly), formatPrice(b.annual), annualSavingsPercent(b)])).toEqual([
      ['$9.99', '$99', 17],
      ['$14.99', '$129', 28],
    ]);
  });
});
