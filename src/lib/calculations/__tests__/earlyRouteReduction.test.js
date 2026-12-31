import { describe, expect, it } from 'vitest';
import { calculateFersResults } from '../fers';
import { earlyRetirementFlags, resolveRetirementPlan } from '../../projection/plan';
import { createDefaultScenario, normalizeScenario } from '../../scenarios/schema';

/**
 * The 5%-a-year reduction applies to MRA+10 retirements only. Special provision
 * and early-out (VERA) retirees often meet the MRA+10 test as well, and are not
 * reduced. 5 U.S.C. 8412(d), 8414(b), 8415(h).
 */
const at57 = (over) =>
  calculateFersResults({ yearsOfService: 25, monthsOfService: 0, high3Salary: 100000, currentAge: 57, retirementAge: 57, mra: 57, ...over });

describe('age reduction on early routes', () => {
  it('is not applied to a special provision retiree', () => {
    const r = at57({ isSpecialProvision: true });
    expect(r.stayFed.annualPension).toBeCloseTo(39000, 6);
    expect(r.ageReduction).toEqual({ percent: 0, annual: 0, isMra10: false });
    expect(r.stayFed.eligibilityMessage).toMatch(/special provision.*unreduced/);
  });

  it('is not applied to an early out', () => {
    const r = at57({ isVoluntaryEarlyRetirement: true });
    expect(r.stayFed.annualPension).toBeCloseTo(25000, 6);
    expect(r.stayFed.eligibilityMessage).toMatch(/VERA.*unreduced/);
  });

  it('still applies to an ordinary MRA+10 retirement', () => {
    const r = at57();
    expect(r.stayFed.annualPension).toBeCloseTo(18750, 6);
    expect(r.ageReduction).toMatchObject({ percent: 25, isMra10: true });
  });

  it('still applies when the service falls short of the early-route thresholds', () => {
    for (const flag of ['isSpecialProvision', 'isVoluntaryEarlyRetirement']) {
      expect(at57({ yearsOfService: 15, [flag]: true }).ageReduction.percent).toBe(25);
    }
  });
});

describe('early-route flags when the annuity starts after separation', () => {
  // Leaves at 50 with 15 years; the ten years until the annuity starts at 60
  // are not service, so neither early route is open.
  const leaver = {
    profile: { separationAge: 50, employeeType: 'law_enforcement', isVeraOffered: true },
    fers: { yearsOfService: 10, monthsOfService: 0, currentAge: 45 },
  };

  it('tests service at separation, not at the annuity start', () => {
    expect(earlyRetirementFlags(leaver, { retirementAge: 60 })).toEqual({
      isSpecialProvision: false,
      isVoluntaryEarlyRetirement: false,
    });
  });

  it('opens both when the thresholds are met at separation', () => {
    const met = { ...leaver, fers: { ...leaver.fers, yearsOfService: 15 } };
    expect(earlyRetirementFlags(met, { retirementAge: 60 })).toEqual({
      isSpecialProvision: true,
      isVoluntaryEarlyRetirement: true,
    });
  });
});

describe('the plan and the summary agree', () => {
  const scenario = (profile) =>
    normalizeScenario({
      ...createDefaultScenario('s'),
      profile: { currentAge: 57, separationAge: 57, mra: 57, ...profile },
      fers: { yearsOfService: 25, monthsOfService: 0, high3Salary: 100000 },
      tsp: { annualSalary: 100000 },
    });

  it.each([
    ['law enforcement', { employeeType: 'law_enforcement' }, 39000],
    ['early out', { isVeraOffered: true }, 25000],
    ['ordinary', {}, 18750],
  ])('%s', (_name, profile, expected) => {
    const s = scenario(profile);
    expect(resolveRetirementPlan(s, { asOfYear: 2026 }).annuity.annualAtStart).toBeCloseTo(expected, 0);
    expect(at57(earlyRetirementFlags(s, { retirementAge: 57 })).stayFed.annualPension).toBeCloseTo(expected, 0);
  });
});
