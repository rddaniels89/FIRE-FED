import { describe, expect, it } from 'vitest';
import { traditionalPenaltyFreeAge } from '../../calculations/tspAccess';
import { RETIREMENT_PATHS, evaluateRetirementPath } from '../../calculations/retirementPaths';
import { calculateFederalIncomeTax, calculateSeniorBonusDeduction } from '../../taxes/federalIncomeTax';
import { applyScenarioUpdates, createDefaultScenario, normalizeScenario } from '../../scenarios/schema';
import { calculatePensionFromSeparation } from '../pensionFromSeparation';
import { oneYearDeltas } from '../deltas';
import { resolveRetirementPlan } from '../plan';
import { buildTimeline } from '../timeline';

const scenario = (updates) => applyScenarioUpdates(normalizeScenario(createDefaultScenario('t')), updates);

describe('deferred start age', () => {
  const start = (yearsOfService, annuityStartAge) =>
    evaluateRetirementPath({ path: RETIREMENT_PATHS.DEFERRED, separationAge: 45, yearsOfService, annuityStartAge, mra: 57 }).annuityStartAge;

  it('waits for 62 with under 10 years and opens at MRA with 10', () => {
    expect(start(7, 57)).toBe(62);
    expect(start(10, 57)).toBe(57);
  });
});

describe('public safety TSP access', () => {
  it('is penalty-free with 25 years at any age, for covered employees only', () => {
    expect(traditionalPenaltyFreeAge({ separationAge: 47, isSpecialProvision: true, yearsOfService: 25 })).toBe(47);
    expect(traditionalPenaltyFreeAge({ separationAge: 47, isSpecialProvision: true, yearsOfService: 24 })).toBe(59.5);
    expect(traditionalPenaltyFreeAge({ separationAge: 47, yearsOfService: 25 })).toBe(59.5);
  });
});

describe('tax indexing', () => {
  it('taxes income that only kept up with inflation at the same rate', () => {
    const now = calculateFederalIncomeTax({ ordinaryIncome: 90000, longTermCapitalGains: 20000, ages: [66], year: 2030 });
    const later = calculateFederalIncomeTax({ ordinaryIncome: 180000, longTermCapitalGains: 40000, ages: [66], year: 2030, indexFactor: 2 });
    expect(later.totalTax).toBeCloseTo(now.totalTax * 2, 6);
    expect(later.marginalOrdinaryRate).toBe(now.marginalOrdinaryRate);
  });

  it('does not index the statutory Social Security thresholds', () => {
    const ss = (indexFactor) => calculateFederalIncomeTax({ ordinaryIncome: 30000, socialSecurityBenefits: 20000, ages: [66], indexFactor }).taxableSocialSecurity;
    expect(ss(2)).toBe(ss(1));
  });

  it('ends the senior bonus after 2028', () => {
    expect(calculateSeniorBonusDeduction({ year: 2028, ages: [66] })).toBeGreaterThan(0);
    expect(calculateSeniorBonusDeduction({ year: 2029, ages: [66] })).toBe(0);
  });
});

describe('the supplement on the timeline', () => {
  it('grows to separation with inflation, then stays level', () => {
    const s = scenario({
      profile: { currentAge: 47, separationAge: 57, annuityStartAge: null },
      fers: { yearsOfService: 20 },
      tsp: { inflationRate: 3 },
      summary: { socialSecurity: { mode: 'manual', monthlyBenefit: 2500 } },
    });
    const plan = resolveRetirementPlan(s, { asOfYear: 2027 });
    expect(plan.srs.monthly).toBeCloseTo((plan.socialSecurity.monthlyAt62 * 1.03 ** 10 * 30) / 40, 6);
    const rows = buildTimeline(s, { asOfYear: 2027 }).rows;
    expect(rows.find((r) => r.age === 61).srs).toBeCloseTo(rows.find((r) => r.age === 57).srs, 6);
  });
});

describe('leaving before the pension starts', () => {
  const inputs = { currentAge: 45, yearsOfService: 20, monthsOfService: 0, high3Salary: 100000, retirementAge: 60, socialSecurityAt62Monthly: 2000, unusedSickLeaveHours: 2087 };

  it('counts service only to the day you leave and pays no supplement or sick leave', () => {
    const r = calculatePensionFromSeparation({ ...inputs, separationAge: 45 });
    expect(r.path).toBe(RETIREMENT_PATHS.DEFERRED);
    expect(r.fers.service.computationYears).toBe(20);
    expect(r.fers.stayFed.annualPension).toBeCloseTo(20000, 6);
    expect(r.fers.stayFed.eligibilityMessage).toMatch(/Deferred retirement: you leave at 45 and the pension starts at 60/);
    expect(r.srs).toMatchObject({ isEligible: false, reason: 'deferred_or_postponed' });
  });

  it('does not earn 1.1% by waiting until 62', () => {
    const r = calculatePensionFromSeparation({ ...inputs, separationAge: 45, retirementAge: 62 });
    expect(r.fers.stayFed.multiplier).toBe(0.01);
  });

  it('starts an immediate pension on the day you leave', () => {
    const r = calculatePensionFromSeparation({ ...inputs, yearsOfService: 18, separationAge: 57, retirementAge: 60 });
    expect(r).toMatchObject({ pensionStartAge: 57, isDeferredOrPostponed: false });
    expect(r.srs.isEligible).toBe(true);
  });

  it('matches working until the pension starts when no earlier age is given', () => {
    const r = calculatePensionFromSeparation(inputs);
    expect(r.fers.service.eligibilityYears).toBe(35);
    expect(r.srs.isEligible).toBe(true);
  });
});

describe('one-year cards', () => {
  const change = (profile, yearsOfService, card) =>
    oneYearDeltas(scenario({ profile, fers: { yearsOfService } }), { asOfYear: 2027 })[card].thresholdChanges.find((c) => c.key === 'age_reduction');

  it('calls the end of the MRA+10 reduction a gain, named for what is gained', () => {
    // 57 with 29 years is MRA+10 and reduced; 58 with 30 is not.
    expect(change({ currentAge: 57, separationAge: 57 }, 29, 'later')).toMatchObject({ direction: 'gained', label: 'pension without an age reduction' });
    expect(change({ currentAge: 57, separationAge: 58 }, 29, 'earlier')).toMatchObject({ direction: 'lost' });
  });

  it('does not report losing an unreduced pension to someone who had none', () => {
    // 4 years at 56 earns nothing; no pension is not an unreduced pension.
    expect(change({ currentAge: 56, separationAge: 56 }, 4, 'later')).toBeUndefined();
  });
});
