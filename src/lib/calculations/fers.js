import { projectAnnuityWithCola } from './cola';
import { calculateSpecialProvisionAnnuity, evaluateSpecialProvisionEligibility } from './specialProvisions';
import { getAnnualParameters } from './annualParameters';

export const DEFAULT_RETIREMENT_END_AGE = 85;
export const DEFAULT_MRA = 57;

/**
 * Employee contribution to the FERS Basic Benefit, by hire date.
 *
 * The same annuity costs three different amounts depending on when a person
 * was hired, and the difference is 3.6% of salary every pay period — enough to
 * change how much can be saved toward an early exit.
 *
 *   FERS        hired before 2013           0.8%
 *   FERS-RAE    hired in 2013               3.1%   (Middle Class Tax Relief and Job Creation Act of 2012)
 *   FERS-FRAE   hired 2014 and later        4.4%   (Bipartisan Budget Act of 2013)
 *
 * https://www.opm.gov/retirement-center/fers-information/
 */
export const FERS_HIRE_COHORTS = Object.freeze({
  FERS: 'fers',
  FERS_RAE: 'fers_rae',
  FERS_FRAE: 'fers_frae',
});

export const FERS_HIRE_COHORT_LABELS = Object.freeze({
  [FERS_HIRE_COHORTS.FERS]: 'Hired before 2013 (FERS, 0.8%)',
  [FERS_HIRE_COHORTS.FERS_RAE]: 'Hired in 2013 (FERS-RAE, 3.1%)',
  [FERS_HIRE_COHORTS.FERS_FRAE]: 'Hired 2014 or later (FERS-FRAE, 4.4%)',
});

export const FERS_CONTRIBUTION_RATES = Object.freeze({
  [FERS_HIRE_COHORTS.FERS]: 0.008,
  [FERS_HIRE_COHORTS.FERS_RAE]: 0.031,
  [FERS_HIRE_COHORTS.FERS_FRAE]: 0.044,
});

export function getFersContributionRate(hireCohort) {
  return FERS_CONTRIBUTION_RATES[hireCohort] ?? FERS_CONTRIBUTION_RATES[FERS_HIRE_COHORTS.FERS_FRAE];
}

/**
 * Refund of FERS contributions on separation.
 *
 * An employee who leaves before retirement may take back everything they paid
 * into the Basic Benefit, with interest. Doing so forfeits the deferred annuity
 * for that service unless the refund is later redeposited with interest. For a
 * 4.4% contributor with a short career the refund is real money; for a 0.8%
 * contributor it almost never beats keeping the annuity.
 *
 * Interest: none for service under one year; the market rate set by Treasury
 * thereafter, compounded annually. 2025: 4.375%; 2026: 4.25%; 2027: 4.5% (OPM BAL 27-301).
 * The rate lives in annualParameters.js. Source: 5 U.S.C. 8422(i); OPM SF 3106.
 */
export const FERS_REFUND_INTEREST_RATE_DEFAULT = getAnnualParameters().fers.refundInterestRate;

export function calculateFersRefund({
  annualSalaries = [],
  hireCohort = FERS_HIRE_COHORTS.FERS_FRAE,
  interestRate = FERS_REFUND_INTEREST_RATE_DEFAULT,
} = {}) {
  const rate = getFersContributionRate(hireCohort);
  const r = Math.max(0, Number(interestRate) || 0);
  let balance = 0;
  let contributions = 0;
  for (const salary of annualSalaries) {
    const c = Math.max(0, Number(salary) || 0) * rate;
    contributions += c;
    balance = balance * (1 + r) + c;
  }
  return {
    contributionRate: rate,
    totalContributions: contributions,
    interest: balance - contributions,
    refundAmount: balance,
  };
}

/**
 * A rough salary history for the refund estimate when only the current salary
 * and years of service are known: walks the current salary back at a growth rate.
 */
export function estimateSalaryHistory({ currentSalary, yearsOfService, annualGrowthRate = 0.03 } = {}) {
  const years = Math.max(0, Math.floor(Number(yearsOfService) || 0));
  const salary = Math.max(0, Number(currentSalary) || 0);
  const g = Number(annualGrowthRate) || 0;
  const out = [];
  for (let i = years - 1; i >= 0; i--) out.push(salary / Math.pow(1 + g, i));
  return out;
}

/**
 * Lump-sum payment for unused annual leave at separation.
 *
 * Paid at the hourly rate in effect on separation, in one payment shortly after
 * the final salary — bridge cash on day one of retirement. Most employees may
 * carry over 240 hours (30 days); SES 720; overseas 360. Source: 5 U.S.C. 5551;
 * https://www.opm.gov/policy-data-oversight/pay-leave/leave-administration/fact-sheets/lump-sum-payments-for-annual-leave/
 */
export const ANNUAL_LEAVE_CARRYOVER_CAP_HOURS = 240;
export const ANNUAL_LEAVE_HOURS_PER_YEAR = 2087;

export function calculateAnnualLeaveLumpSum({ annualSalary, hours = 0 } = {}) {
  const salary = Math.max(0, Number(annualSalary) || 0);
  const h = Math.max(0, Number(hours) || 0);
  const hourlyRate = salary / ANNUAL_LEAVE_HOURS_PER_YEAR;
  return {
    hours: h,
    hourlyRate,
    grossPayment: hourlyRate * h,
    exceedsTypicalCap: h > ANNUAL_LEAVE_CARRYOVER_CAP_HOURS,
  };
}

/**
 * OPM's leave year: 2,087 hours. Unused sick leave converts at this rate and is
 * added to service for the annuity computation only.
 *
 * https://www.opm.gov/retirement-center/fers-information/computation/
 */
export const SICK_LEAVE_HOURS_PER_WORK_YEAR = 2087;

/**
 * Survivor annuity elections. The survivor benefit is a percentage of the
 * retiree's annuity *before* the survivor reduction, and the retiree's own
 * annuity is reduced by the cost for life.
 *
 * Electing none requires notarized spousal consent if married, and it also ends
 * the spouse's ability to keep FEHB after the retiree dies — the reason the
 * election matters beyond the dollar figures.
 */
export const SURVIVOR_ELECTIONS = Object.freeze({
  NONE: 'none',
  PARTIAL: 'partial',
  FULL: 'full',
});

export const SURVIVOR_ELECTION_RULES = Object.freeze({
  [SURVIVOR_ELECTIONS.NONE]: { reductionPercent: 0, survivorPercent: 0 },
  [SURVIVOR_ELECTIONS.PARTIAL]: { reductionPercent: 5, survivorPercent: 25 },
  [SURVIVOR_ELECTIONS.FULL]: { reductionPercent: 10, survivorPercent: 50 },
});

/**
 * Unused sick leave expressed as years of service.
 *
 * Creditable for the annuity computation only. It cannot establish eligibility
 * to retire, cannot raise the high-3, and does not count toward the Special
 * Retirement Supplement.
 */
export function convertSickLeaveHoursToServiceYears(unusedSickLeaveHours) {
  const hours = Number(unusedSickLeaveHours);
  if (!Number.isFinite(hours) || hours <= 0) return 0;
  return hours / SICK_LEAVE_HOURS_PER_WORK_YEAR;
}

export function getSurvivorElectionRule(election) {
  return (
    SURVIVOR_ELECTION_RULES[election] ?? SURVIVOR_ELECTION_RULES[SURVIVOR_ELECTIONS.NONE]
  );
}

/**
 * Applies a survivor election to a gross annuity.
 *
 * The survivor's benefit is computed from the annuity before the reduction, not
 * after — a full election on a $40,000 annuity pays the survivor $20,000 while
 * costing the retiree $4,000 a year.
 */
export function calculateSurvivorBenefit({
  annualPensionBeforeSurvivorReduction,
  election = SURVIVOR_ELECTIONS.NONE,
}) {
  const gross = Math.max(0, Number(annualPensionBeforeSurvivorReduction ?? 0));
  const rule = getSurvivorElectionRule(election);

  const annualReduction = (gross * rule.reductionPercent) / 100;

  return {
    election: SURVIVOR_ELECTION_RULES[election] ? election : SURVIVOR_ELECTIONS.NONE,
    reductionPercent: rule.reductionPercent,
    survivorPercent: rule.survivorPercent,
    annualReduction,
    monthlyReduction: annualReduction / 12,
    annualPensionAfterReduction: gross - annualReduction,
    survivorAnnualBenefit: (gross * rule.survivorPercent) / 100,
    survivorMonthlyBenefit: (gross * rule.survivorPercent) / 100 / 12,
  };
}

export function calculateFersMultiplier({ retirementAge, totalYearsOfService }) {
  const age = Number(retirementAge ?? 0);
  const years = Number(totalYearsOfService ?? 0);
  if (age >= 62 && years >= 20) return 0.011;
  return 0.01;
}

/**
 * The MRA+10 age reduction.
 *
 * OPM: "your benefit will be reduced by 5/12 of 1% for each full month (5% per
 * year) that you were under age 62 on the date your annuity began."
 *
 * Counted in whole months, because that is how OPM counts it — a retirement at
 * 57 years and 7 months is not the same as one at 57.
 */
export const MRA10_REDUCTION_PER_MONTH = 5 / 12;

export function calculateMra10ReductionPercent({ annuityStartAge, mra = DEFAULT_MRA }) {
  const startAge = Number(annuityStartAge ?? 0);
  const mraAge = Number(mra ?? DEFAULT_MRA);
  if (startAge <= 0) return 0;
  if (startAge >= 62) return 0;
  if (startAge < mraAge) return 0;

  const fullMonthsUnder62 = Math.floor((62 - startAge) * 12);
  return Math.max(0, fullMonthsUnder62 * MRA10_REDUCTION_PER_MONTH);
}

/**
 * The earliest age a deferred annuity can begin, unreduced where possible.
 *
 * 62 with 5 years, 60 with 20, or MRA with 30. With 10 to 29 years the annuity
 * can start at MRA but is reduced like MRA+10.
 */
export function earliestUnreducedDeferredAge({ yearsOfService, mra = DEFAULT_MRA }) {
  const y = Number(yearsOfService) || 0;
  const m = Number(mra ?? DEFAULT_MRA);
  if (y >= 30) return m;
  if (y >= 20) return 60;
  if (y >= 5) return 62;
  return null;
}

/**
 * Every FERS annuity, immediate or deferred, requires five years of *civilian*
 * service. Credited military service counts toward the age-and-service doors
 * but cannot supply those five years. 5 U.S.C. 8410.
 */
export const FERS_MINIMUM_CIVILIAN_YEARS = 5;

/**
 * `totalYearsOfService` is creditable service for the age-and-service tests,
 * including any credited military service. `civilianYearsOfService` is the
 * civilian part alone; it defaults to the total for callers with no military
 * credit, and it gates the five-year minimum when supplied.
 */
export function evaluateFersRegularEligibility({
  age,
  totalYearsOfService,
  civilianYearsOfService,
  mra = DEFAULT_MRA,
}) {
  const a = Number(age ?? 0);
  const y = Number(totalYearsOfService ?? 0);
  const civilian = civilianYearsOfService === undefined || civilianYearsOfService === null ? y : Number(civilianYearsOfService);
  const mraAge = Number(mra ?? DEFAULT_MRA);
  const meetsCivilianMinimum = civilian >= FERS_MINIMUM_CIVILIAN_YEARS;

  const immediateFull =
    meetsCivilianMinimum &&
    ((a >= 62 && y >= 5) ||
    (a >= 60 && y >= 20) ||
    (a >= mraAge && y >= 30));

  const immediateMra10 = meetsCivilianMinimum && !immediateFull && a >= mraAge && y >= 10;

  const deferred = meetsCivilianMinimum && y >= 5;

  const messages = [];
  if (!meetsCivilianMinimum && y >= 5) {
    messages.push('Not eligible: FERS requires 5 years of civilian service, which military service cannot supply.');
  } else if (immediateFull) {
    messages.push('Eligible for immediate retirement (unreduced annuity)');
  } else if (immediateMra10) {
    const reduction = calculateMra10ReductionPercent({ annuityStartAge: a, mra: mraAge });
    messages.push(
      `Eligible for immediate retirement under MRA+10 — reduced ${reduction.toFixed(1)}% for retiring before 62`
    );
    messages.push('Postponing the start of the annuity reduces or eliminates that reduction.');
  } else if (deferred) {
    messages.push('Not eligible for immediate retirement; may be eligible for deferred retirement (FEHB rules differ).');
  } else {
    messages.push('Not eligible yet (needs at least 5 years of service for deferred options).');
  }

  return {
    age: a,
    totalYearsOfService: y,
    civilianYearsOfService: civilian,
    meetsCivilianMinimum,
    mra: mraAge,
    isEligibleImmediate: immediateFull || immediateMra10,
    isEligibleImmediateUnreduced: immediateFull,
    isEligibleImmediateMra10: immediateMra10,
    isEligibleDeferred: deferred,
    messages,
  };
}

export function findEarliestFersImmediateRetirementAge({
  currentAge,
  totalYearsOfService,
  militaryCreditYears = 0,
  mra = DEFAULT_MRA,
  maxAgeToCheck = 70,
}) {
  const ageNow = Number(currentAge ?? 0);
  const yearsNow = Number(totalYearsOfService ?? 0);
  const military = Math.max(0, Number(militaryCreditYears) || 0);
  const maxAge = Number(maxAgeToCheck ?? 70);

  if (!Number.isFinite(ageNow) || !Number.isFinite(yearsNow)) return null;
  if (ageNow <= 0 || maxAge < ageNow) return null;

  for (let a = Math.ceil(ageNow); a <= maxAge; a++) {
    // Only civilian service grows with time; the military credit is fixed.
    const civilianYears = yearsNow + Math.max(0, a - ageNow);
    const res = evaluateFersRegularEligibility({
      age: a,
      totalYearsOfService: civilianYears + military,
      civilianYearsOfService: civilianYears,
      mra,
    });
    if (res.isEligibleImmediate) return a;
  }
  return null;
}

export function calculateFersEligibility({ retirementAge, totalYearsOfService }) {
  const age = Number(retirementAge ?? 0);
  const years = Number(totalYearsOfService ?? 0);

  if (age >= 62 && years >= 5) {
    return { isEligible: true, eligibilityMessage: 'Eligible for immediate retirement with full pension' };
  }
  if (age >= 60 && years >= 20) {
    return { isEligible: true, eligibilityMessage: 'Eligible for immediate retirement with full pension' };
  }
  if (age >= 57 && years >= 30) {
    return { isEligible: true, eligibilityMessage: 'Eligible for immediate retirement with full pension' };
  }

  return {
    isEligible: false,
    eligibilityMessage: 'Not eligible for immediate retirement. Consider deferred retirement.',
  };
}

export function calculateFersPensionAnnual({ high3Salary, totalYearsOfService, retirementAge }) {
  const multiplier = calculateFersMultiplier({ retirementAge, totalYearsOfService });
  const annualPension = Number(high3Salary ?? 0) * Number(totalYearsOfService ?? 0) * multiplier;
  return { annualPension, monthlyPension: annualPension / 12, multiplier };
}

export function calculateFersResults({
  yearsOfService,
  monthsOfService,
  high3Salary,
  currentAge,
  retirementAge,
  showComparison,
  privateJobSalary,
  privateJobYears,
  includeFutureService = false,
  retirementEndAge = DEFAULT_RETIREMENT_END_AGE,
  mra = DEFAULT_MRA,
  deferredYearsAssumption = 20,
  unusedSickLeaveHours = 0,
  survivorElection = SURVIVOR_ELECTIONS.NONE,
  // FERS pays a reduced COLA and, for most retirees, none at all before 62.
  // Defaulted rather than opt-in: a level nominal annuity shown beside an
  // inflation-adjusted TSP balance is not a conservative estimate, it is two
  // numbers that cannot be compared.
  cpiIncrease = 0.025,
  isSpecialProvision = false,
  // An early out (VERA) the caller has confirmed is offered. It pays the
  // annuity without the age reduction at 50 with 20 years, or any age with 25.
  isVoluntaryEarlyRetirement = false,
  // The 1.1% factor requires age 62 with 20 years *at separation*. A deferred
  // or postponed annuity that begins at 62 does not earn it, so the age the
  // multiplier keys off can differ from the age the annuity starts.
  multiplierAge = undefined,
  // Military service credited by a paid deposit, in years. It behaves like a
  // third service bucket beside civilian service and sick leave: it counts
  // toward eligibility and the computation (and the 20 years behind the 1.1%
  // factor), but it cannot supply the five civilian years, cannot raise the
  // High-3, and is kept out of the supplement's civilian numerator by callers.
  militaryCreditYears = 0,
}) {
  const totalYears = Number(yearsOfService ?? 0) + Number(monthsOfService ?? 0) / 12;
  const ageNow = Number(currentAge ?? 0);
  const retireAge = Number(retirementAge ?? 0);
  const endAge = Number(retirementEndAge ?? DEFAULT_RETIREMENT_END_AGE);
  const militaryYears = Math.max(0, Number(militaryCreditYears) || 0);

  // Civilian service at the retirement date. `yearsOfService` is civilian by
  // definition; military time arrives through `militaryCreditYears`.
  const projectedYears =
    includeFutureService ? totalYears + Math.max(0, retireAge - ageNow) : totalYears;

  // Service that counts toward eligibility: civilian plus credited military.
  // Sick leave is deliberately excluded: it cannot be used to qualify.
  const eligibilityYears = projectedYears + militaryYears;

  const sickLeaveYears = convertSickLeaveHoursToServiceYears(unusedSickLeaveHours);
  const computationYears = eligibilityYears + sickLeaveYears;

  // The 1.1% factor requires age 62 with 20 years of total service. The factor
  // is part of the computation, not of title to the annuity, so unused sick
  // leave counts toward the 20 even though it cannot make anyone eligible to
  // retire. OPM Benefits Administration Letter 18-103:
  // https://www.opm.gov/retirement-center/publications-forms/benefits-administration-letters/2018/18-103.pdf
  const multiplier = calculateFersMultiplier({
    retirementAge: multiplierAge === undefined ? retireAge : Number(multiplierAge),
    totalYearsOfService: computationYears,
  });

  // Special provision service is computed at 1.7% for the first 20 years and
  // 1.0% beyond, which is a different formula rather than a different rate.
  const specialProvisionAnnuity = isSpecialProvision
    ? calculateSpecialProvisionAnnuity({ high3Salary, totalYearsOfService: computationYears })
    : null;

  const annualPensionBeforeReductions = specialProvisionAnnuity
    ? specialProvisionAnnuity.annualPension
    : Number(high3Salary ?? 0) * computationYears * multiplier;

  // Eligibility has to be evaluated before the annuity is final, because the
  // MRA+10 route carries an age reduction and the unreduced routes do not.
  const eligibility = evaluateFersRegularEligibility({
    age: retireAge,
    totalYearsOfService: eligibilityYears,
    civilianYearsOfService: projectedYears,
    mra,
  });

  // The age reduction belongs to the MRA+10 route alone (5 U.S.C. 8415(h)).
  // Someone with, say, 25 years at 57 also meets the MRA+10 test, but if they
  // qualify under the special provision or early-out rules they retire under
  // those, unreduced. The thresholds are checked here so that a caller passing
  // the flag for someone short of them does not waive a reduction that applies.
  const hasUnreducedEarlyRoute =
    (isSpecialProvision &&
      evaluateSpecialProvisionEligibility({ age: retireAge, coveredYears: projectedYears }).isEligible) ||
    (isVoluntaryEarlyRetirement &&
      eligibility.meetsCivilianMinimum &&
      ((retireAge >= 50 && eligibilityYears >= 20) || eligibilityYears >= 25));
  const isMra10 = eligibility.isEligibleImmediateMra10 && !hasUnreducedEarlyRoute;

  const ageReductionPercent = isMra10
    ? calculateMra10ReductionPercent({ annuityStartAge: retireAge, mra })
    : 0;

  const ageReduction = (annualPensionBeforeReductions * ageReductionPercent) / 100;
  const annualPensionBeforeSurvivorReduction = annualPensionBeforeReductions - ageReduction;

  // Order matters: OPM reduces for age first, and the survivor's share is a
  // percentage of what remains.
  const survivor = calculateSurvivorBenefit({
    annualPensionBeforeSurvivorReduction,
    election: survivorElection,
  });

  const annualPension = survivor.annualPensionAfterReduction;
  const monthlyPension = annualPension / 12;

  const colaProjection = projectAnnuityWithCola({
    annualPension,
    startAge: retireAge,
    endAge,
    cpiIncrease,
    isSpecialProvision,
  });

  const lifetimePension = colaProjection.lifetimeNominal;

  const workingYears = Math.max(0, retireAge - ageNow);
  const totalLifetimeEarnings = workingYears * Number(high3Salary ?? 0) + lifetimePension;

  // Leave early scenario: simplified assumptions. The federal salary is counted
  // for `deferredYears` from today, so the pension cannot start before then. It
  // starts at the age that removes the age reduction (60 with 20 years), the
  // same default the retirement-path comparison uses. Starting at the MRA would
  // cost 5% for each year under 62.
  const deferredYears = Number(deferredYearsAssumption ?? 20);
  const leaveAge = ageNow + deferredYears;
  const deferredPension =
    Number(high3Salary ?? 0) *
    deferredYears *
    calculateFersMultiplier({ retirementAge: leaveAge, totalYearsOfService: deferredYears });
  const pensionStartAge = Math.max(
    leaveAge,
    earliestUnreducedDeferredAge({ yearsOfService: deferredYears, mra }) ?? 62
  );
  const lifetimeDeferred = deferredPension * Math.max(0, endAge - pensionStartAge);

  const privateSectorEarnings = Number(privateJobYears ?? 0) * Number(privateJobSalary ?? 0);
  const leaveEarlyLifetimeEarnings =
    deferredYears * Number(high3Salary ?? 0) + privateSectorEarnings + lifetimeDeferred;

  let breakEvenAge = 0;
  if (showComparison) {
    const annualDifference = annualPension - deferredPension;
    if (annualDifference > 0) {
      const earningsGap = leaveEarlyLifetimeEarnings - totalLifetimeEarnings;
      if (earningsGap > 0) {
        breakEvenAge = retireAge + earningsGap / annualDifference;
      }
    }
  }

  return {
    totalYears,
    projectedYears,
    service: {
      // Three buckets, because each behaves differently: civilian service does
      // everything, military credit does everything except vest, and sick
      // leave only raises the computation.
      civilianYears: projectedYears,
      militaryCreditYears: militaryYears,
      eligibilityYears,
      sickLeaveYears,
      computationYears,
      unusedSickLeaveHours: Math.max(0, Number(unusedSickLeaveHours ?? 0)),
      meetsCivilianMinimum: eligibility.meetsCivilianMinimum,
    },
    survivor,
    specialProvision: specialProvisionAnnuity
      ? {
          ...specialProvisionAnnuity,
          advantageOverStandard:
            specialProvisionAnnuity.annualPension - specialProvisionAnnuity.standardFersEquivalent,
        }
      : null,
    ageReduction: {
      // Zero unless this is an MRA+10 retirement.
      percent: ageReductionPercent,
      annual: ageReduction,
      isMra10,
    },
    cola: {
      rate: colaProjection.colaRate,
      cpiIncrease,
      startAge: isSpecialProvision ? retireAge : 62,
      lifetimeNominal: colaProjection.lifetimeNominal,
      lifetimeReal: colaProjection.lifetimeReal,
      finalYearNominal: colaProjection.finalYearNominal,
      finalYearReal: colaProjection.finalYearReal,
      purchasingPowerRetained: colaProjection.purchasingPowerRetained,
    },
    stayFed: {
      annualPension,
      monthlyPension,
      annualPensionBeforeReductions,
      annualPensionBeforeSurvivorReduction,
      multiplier: specialProvisionAnnuity ? specialProvisionAnnuity.effectiveMultiplier : multiplier,
      lifetimePension,
      lifetimePensionReal: colaProjection.lifetimeReal,
      isEligible: eligibility.isEligibleImmediate || hasUnreducedEarlyRoute,
      eligibilityMessage:
        hasUnreducedEarlyRoute && !eligibility.isEligibleImmediateUnreduced
          ? `Eligible for immediate retirement under ${isSpecialProvision ? 'special provision' : 'early-out (VERA)'} rules (unreduced annuity)`
          : eligibility.messages[0] ?? '',
      totalLifetimeEarnings,
    },
    leaveEarly: {
      deferredPension,
      leaveAge,
      pensionStartAge,
      lifetimeDeferred,
      totalLifetimeEarnings: leaveEarlyLifetimeEarnings,
      breakEvenAge,
    },
  };
}


