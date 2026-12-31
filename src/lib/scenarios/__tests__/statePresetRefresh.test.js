import { describe, expect, it } from 'vitest';
import { createDefaultScenario, normalizeScenario } from '../schema';

const withState = (state) => {
  const s = createDefaultScenario('Saved');
  return normalizeScenario({ ...s, taxes: { ...s.taxes, state: { ...s.taxes.state, ...state } } }).taxes.state;
};

describe('saved state tax figures', () => {
  it('moves a saved plan off last year’s preset', () => {
    expect(withState({ code: 'NC', rate: 0.0399 }).rate).toBe(0.0349);
    expect(withState({ code: 'GA', rate: 0.0519, pensionExclusion: 65000 })).toMatchObject({ rate: 0.0499, pensionExclusion: 70000 });
  });

  it('leaves any other rate, an unchanged state and no state alone', () => {
    expect(withState({ code: 'NC', rate: 0.02 }).rate).toBe(0.02);
    expect(withState({ code: 'PA', rate: 0.0307 }).rate).toBe(0.0307);
    expect(withState({ code: 'NONE', rate: 0 })).toMatchObject({ code: 'NONE', rate: 0 });
  });
});
