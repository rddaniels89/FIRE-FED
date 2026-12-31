import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANNUAL_PARAMETERS, CURRENT_PARAMETER_YEAR } from '../annualParameters';
import { buildTimeline } from '../../projection/timeline';
import { resolveRetirementPlan } from '../../projection/plan';
import { createDefaultScenario, normalizeScenario } from '../../scenarios/schema';

describe('2027 parameters', () => {
  const p = ANNUAL_PARAMETERS[2027];

  it('is the current year', () => expect(CURRENT_PARAMETER_YEAR).toBe(2027));

  it('matches Rev. Proc. 2026-35', () => {
    const tops = (status) => p.federalTax.brackets[status].map((b) => b.upTo);
    expect(p.federalTax.standardDeduction).toEqual({ single: 16600, married_joint: 33200, head_of_household: 24925, married_separate: 16600 });
    expect(tops('single')).toEqual([12800, 52025, 109125, 208325, 264550, 661375, null]);
    expect(tops('married_joint')).toEqual([25600, 104050, 218250, 416650, 529100, 793650, null]);
    expect(tops('head_of_household')).toEqual([18250, 69650, 109100, 208300, 264550, 661350, null]);
    expect(tops('married_separate')).toEqual([12800, 52025, 109125, 208325, 264550, 396825, null]);
    expect(p.capitalGains.head_of_household).toEqual({ zeroRateUpTo: 68350, fifteenRateUpTo: 598400 });
  });

  it('matches the TSP, SSA, CMS and OPM announcements', () => {
    expect(p.tsp).toEqual({ electiveDeferralLimit: 25500, catchUpLimit: 8500, superCatchUpLimit: 11750, rothCatchUpWageThreshold: 155000, annualAdditionsLimit: 75000 });
    expect(p.ssaEarningsTest).toEqual({ underFraExemptAmount: 25560, fraYearExemptAmount: 67920 });
    expect(p.federalTax.fica.socialSecurityWageBase).toBe(192300);
    expect(p.medicare.partBStandardMonthlyPremium).toBe(209.4);
    expect(p.medicare.irmaa.map((t) => t.partBMonthly)).toEqual([293.1, 418.8, 544.4, 670, 711.8]);
    expect(p.fers.refundInterestRate).toBe(0.045);
  });

  it('leaves 2026 as it was', () => {
    expect(ANNUAL_PARAMETERS[2026].tsp.electiveDeferralLimit).toBe(24500);
    expect(ANNUAL_PARAMETERS[2026].federalTax.standardDeduction.single).toBe(16100);
  });
});

describe('saved TSP limits', () => {
  const limitsAfterLoad = (tsp) => {
    const s = createDefaultScenario('s');
    const { annualEmployeeDeferralLimit, annualCatchUpLimit } = normalizeScenario({ ...s, tsp: { ...s.tsp, ...tsp } }).tsp;
    return [annualEmployeeDeferralLimit, annualCatchUpLimit];
  };

  it('moves last year\'s figures to this year\'s', () => {
    expect(limitsAfterLoad({ annualEmployeeDeferralLimit: 24500, annualCatchUpLimit: 8000 })).toEqual([25500, 8500]);
  });

  it('leaves the user\'s own figures alone', () => {
    expect(limitsAfterLoad({ annualEmployeeDeferralLimit: 20000, annualCatchUpLimit: 0 })).toEqual([20000, 0]);
  });
});

describe('the timeline and the plan use the same calendar year', () => {
  afterEach(() => vi.useRealTimers());

  it.each(['2026-12-31T12:00:00', '2027-01-15T12:00:00', '2028-06-01T12:00:00'])('on %s', (now) => {
    vi.useFakeTimers({ now: new Date(now), toFake: ['Date'] });
    const scenario = normalizeScenario(createDefaultScenario('s'));
    const timeline = buildTimeline(scenario);
    expect(timeline.inputs.asOfYear).toBe(new Date(now).getFullYear());
    expect(timeline.plan.socialSecurity.birthYear).toBe(resolveRetirementPlan(scenario).socialSecurity.birthYear);
    expect(timeline.plan.socialSecurity.birthYear).toBeGreaterThan(1900);
  });
});
