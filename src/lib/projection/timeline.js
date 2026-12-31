/**
 * The lifetime timeline: one row per age from today to the end of the plan.
 *
 * Every other number FireFed shows is a reading from this table. The bridge is
 * the rows between separation and the first guaranteed income; the FIRE date is
 * the earliest separation age for which no row runs dry; the Monte Carlo is this
 * table run a thousand times with different returns; the report is this table
 * with headings. Building each of those separately is how a planner ends up
 * with four calculators that disagree.
 *
 * Each row is nominal. `real` carries the same figures deflated to today's
 * dollars at the scenario's inflation assumption.
 *
 * Funding order when income falls short of outflows:
 *   cash → taxable brokerage → Roth contributions → seasoned Roth conversions →
 *   Traditional TSP → Roth earnings
 * Traditional withdrawals before the penalty-free age carry the 10% penalty
 * unless a 72(t) schedule is running. Roth earnings before qualification are
 * taxed and penalised. See tspAccess.js for the rules.
 */

import { resolveRetirementPlan } from './plan';
import { calculateFersTspEmployerPercent, calculateWeightedReturn } from '../calculations/tsp';
import { getCatchUpLimitForAge } from '../calculations/contributionLimits';
import { calculateFersColaRate, isFersColaPayableAtAge } from '../calculations/cola';
import { applySrsEarningsTest, getSrsEarningsTestExemptAmount } from '../calculations/srs';
import {
  applyTrustFundHaircut,
  birthYearFromAge,
  calculateSocialSecurityBenefit,
  fullRetirementAge,
} from '../calculations/socialSecurity';
import { projectHealthcareCostForYear } from '../calculations/healthcareCosts';
import { birthYearFromAgeAndMonths, minimumRetirementAge } from '../calculations/mra';
import { TSP_SYSTEMS, createTspBalances, isAutomaticVested, projectTspAccountYear, serviceContributionPercents, splitTraditionalWithdrawal, tspAccountTotal } from '../military/tspCoordination';
import { projectCoverageCostForYear } from '../military/coverage';
import {
  EARLY_WITHDRAWAL_PENALTY_RATE,
  PENALTY_FREE_AGE,
  calculateSeppAnnualPayment,
  isConversionSeasoned,
  isRothQualified,
  seppEndAge,
} from '../calculations/tspAccess';
import { calculateHouseholdTaxes, estimateFicaTax, roomInBracket } from '../taxes';
import { calculateFersResults, getFersContributionRate } from '../calculations/fers';
import { CURRENT_PARAMETER_YEAR } from '../calculations/annualParameters';
import { projectMilitaryIncomeForYear } from '../military/incomeStreams';

const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const nonNeg = (v) => Math.max(0, num(v));

export const DEFAULT_END_AGE = 95;

/** Share of a taxable brokerage withdrawal treated as long-term gain. */
export const DEFAULT_TAXABLE_GAINS_FRACTION = 0.5;

export const PHASES = Object.freeze({ WORKING: 'working', BRIDGE: 'bridge', RETIRED: 'retired' });

/** The expected nominal return implied by the TSP allocation, as a decimal. */
export function resolveExpectedReturn(scenario) {
  const override = scenario?.summary?.assumptions?.expectedReturnPercent;
  if (override !== null && override !== undefined && override !== '') return num(override) / 100;
  const fr = scenario?.tsp?.fundReturns ?? {};
  const fundReturns = {
    G: num(fr.G, 2) / 100,
    F: num(fr.F, 3) / 100,
    C: num(fr.C, 7) / 100,
    S: num(fr.S, 8) / 100,
    I: num(fr.I, 6) / 100,
  };
  return calculateWeightedReturn({ allocation: scenario?.tsp?.allocation, fundReturns });
}

/** Employee TSP deferral for a year, respecting the elective and catch-up limits. */
function employeeDeferral({ salary, percent, age, tsp }) {
  const raw = salary * (nonNeg(percent) / 100);
  const limit = nonNeg(tsp.annualEmployeeDeferralLimit) || Infinity;
  const catchUp = getCatchUpLimitForAge({
    age,
    catchUpAge: num(tsp.catchUpAge, 50),
    catchUpLimit: nonNeg(tsp.annualCatchUpLimit),
  });
  return Math.min(raw, limit + catchUp);
}

function spousePensionForAge({ spouse, spouseAge, inflation, yearsFromNow }) {
  if (!spouse?.enabled) return 0;
  if (spouse.isFederal && num(spouse.fers?.yearsOfService) > 0) {
    const f = spouse.fers;
    const start = f.annuityStartAge ?? f.separationAge;
    if (spouseAge < num(start)) return 0;
    const years = num(f.yearsOfService) + num(f.monthsOfService) / 12 + Math.max(0, num(f.separationAge) - num(spouse.currentAge));
    const res = calculateFersResults({
      yearsOfService: years,
      high3Salary: num(f.high3Salary),
      currentAge: spouse.currentAge,
      retirementAge: start,
      includeFutureService: false,
      mra:
        f.mra === null || f.mra === undefined || f.mra === ''
          ? minimumRetirementAge(
              birthYearFromAgeAndMonths({
                currentAge: num(spouse.currentAge),
                currentAgeMonths: num(spouse.currentAgeMonths, 0),
              })
            )
          : num(f.mra),
      unusedSickLeaveHours: num(f.unusedSickLeaveHours),
      cpiIncrease: inflation,
    });
    const yearsPaying = spouseAge - num(start);
    const colaYears = Math.max(0, Math.min(yearsPaying, spouseAge - 62));
    return res.stayFed.annualPension * Math.pow(1 + calculateFersColaRate(inflation), colaYears);
  }
  if (spouseAge < num(spouse.pensionStartAge, Infinity)) return 0;
  return nonNeg(spouse.pensionAnnual) * Math.pow(1 + inflation, yearsFromNow);
}

/**
 * Builds the timeline.
 *
 * `options.returnsByYear` lets a Monte Carlo or stress test supply the return
 * for each year index; `options.overrides` lets a stress test bend one
 * assumption without editing the scenario.
 */
export function buildTimeline(scenario, options = {}) {
  // The calendar year, as in resolveRetirementPlan, so that ages and birth
  // years agree everywhere. The tax and limit figures have their own year.
  const asOfYear = num(options.asOfYear, new Date().getFullYear());
  const overrides = options.overrides ?? {};
  const plan = options.plan ?? resolveRetirementPlan(scenario, { asOfYear });

  const profile = scenario.profile;
  const tsp = scenario.tsp ?? {};
  const fire = scenario.fire ?? {};
  const summary = scenario.summary ?? {};
  const assumptions = summary.assumptions ?? {};
  const taxes = scenario.taxes ?? {};
  const healthcare = scenario.healthcare ?? {};
  const spouse = scenario.household?.spouse ?? null;
  const strategies = { ...(scenario.strategies ?? {}), ...(options.strategies ?? {}) };

  const currentAge = num(profile.currentAge);
  const separationAge = plan.separationAge;
  const endAge = Math.max(separationAge + 1, num(options.endAge ?? assumptions.endAge, DEFAULT_END_AGE));
  const inflation = num(overrides.inflationPercent ?? tsp.inflationRate, 2.5) / 100;
  const spendingInflation =
    assumptions.spendingInflationPercent === null || assumptions.spendingInflationPercent === undefined
      ? inflation
      : num(assumptions.spendingInflationPercent) / 100;
  const salaryGrowth = num(tsp.annualSalaryGrowthRate, 3) / 100;
  const expectedReturn = num(overrides.expectedReturn, resolveExpectedReturn(scenario));
  const cashReturn = num(tsp.fundReturns?.G, 2) / 100;
  const returnsByYear = Array.isArray(options.returnsByYear) ? options.returnsByYear : null;
  // One-off cash outflows keyed by age, such as a military service deposit paid
  // in a given year. Funded like any other outflow: cash first, then the
  // portfolio in the usual order.
  const oneTimeOutflowsByAge = options.oneTimeOutflowsByAge ?? {};
  // Military and VA income streams, validated by the plan. Deaths are modelled
  // only when the household says so; the streams are the only lines that
  // honour them today.
  const militaryStreams = { streams: plan.military?.incomeStreams ?? [] };
  const deathAges = scenario.household?.deathAges ?? null;
  const streamProfile = { currentAge: num(profile.currentAge), currentAgeMonths: num(profile.currentAgeMonths, 0) };
  const streamAsOfDate = new Date(asOfYear, options.asOfMonth ?? new Date().getMonth(), 1);

  const filingStatus = taxes.filingStatus ?? 'single';
  const state = taxes.includeStateTax === false ? null : taxes.state ?? null;
  const spendingMultiplier = num(overrides.spendingMultiplier, 1);
  const saveWorkingSurplus = assumptions.saveWorkingSurplus !== false;
  const healthcareOverride = overrides.healthcarePremiumGrowthPercent;
  const healthcareConfig =
    healthcareOverride === undefined ? healthcare : { ...healthcare, premiumGrowthPercent: healthcareOverride };
  const trustFundHaircut = overrides.trustFundHaircut !== undefined ? overrides.trustFundHaircut : plan.socialSecurity.trustFundHaircut;

  // Balances
  let traditional = nonNeg(tsp.currentBalance) - nonNeg(tsp.rothBalance);
  if (traditional < 0) traditional = 0;
  let roth = nonNeg(tsp.rothBalance);
  let rothBasis = Math.min(roth, nonNeg(tsp.rothContributionBasis));
  let taxable = nonNeg(fire.taxableBrokerageBalance);
  let taxableBasis = taxable * (1 - DEFAULT_TAXABLE_GAINS_FRACTION);
  let cash = nonNeg(fire.cashBalance);
  const conversions = []; // { age, amount, remaining }
  let firstRothContributionAge = roth > 0 ? Math.min(currentAge, 40) : null;

  // Uniformed-services TSP: a second account with its own buckets, service
  // contributions, and vesting. It is held apart while it is being funded and
  // joins the withdrawal pool once contributions have ended and the primary
  // has separated. Tax-exempt combat-zone basis is tracked through the pool so
  // withdrawals return it tax-free, pro rata.
  const uni = scenario.military?.tsp?.uniformedServices ?? {};
  let uniBalances = uni.enabled
    ? createTspBalances({
        traditionalTaxable: nonNeg(uni.traditionalTaxableBalance),
        traditionalTaxExemptBasis: nonNeg(uni.traditionalTaxExemptBasis),
        roth: nonNeg(uni.rothBalance),
        rothBasis: Math.min(nonNeg(uni.rothBalance), nonNeg(uni.rothContributionBasis)),
        unvestedAutomatic: nonNeg(uni.unvestedAutomaticBalance),
      })
    : null;
  const uniSystem = uni.coverageSystem === 'brs' ? TSP_SYSTEMS.BRS : TSP_SYSTEMS.NEITHER;
  // Contributions run to the recorded age, else to federal separation; a
  // member already separated who says they are contributing gets this year.
  const uniContributionEndAge = uni.contributing
    ? uni.contributionEndAge === null || uni.contributionEndAge === undefined || uni.contributionEndAge === ''
      ? Math.max(separationAge, currentAge + 1)
      : num(uni.contributionEndAge)
    : currentAge;
  let uniMonths = nonNeg(uni.monthsOfService);
  let uniMerged = false;
  let taxExemptBasis = 0;
  if (uniBalances && uniBalances.roth > 0 && firstRothContributionAge === null) firstRothContributionAge = Math.min(currentAge, 40);
  const coveragePeriods = plan.military?.coverage ?? [];
  const coverageGrowth = 1 + num(healthcareConfig.premiumGrowthPercent, 5) / 100;

  const fersRate = getFersContributionRate(profile.hireCohort);
  const salary0 = nonNeg(tsp.annualSalary);
  const salaryPath = plan.high3.salaryPath;

  // Annuity
  const annuityStartAge = plan.annuityStartAge;
  const annuityAtStart = plan.annuity.annualAtStart;
  const colaRate = calculateFersColaRate(inflation);

  // Social Security
  const ss = plan.socialSecurity;
  const ssBenefit =
    ss.piaMonthlyAtFra > 0
      ? calculateSocialSecurityBenefit({ piaMonthlyAtFra: ss.piaMonthlyAtFra, claimAge: ss.claimAge, birthYear: ss.birthYear })
      : null;
  const ssFra = ss.fra?.decimal ?? 67;

  const spouseBirthYear = spouse?.enabled ? birthYearFromAge({ currentAge: num(spouse.currentAge), asOfYear }) : null;
  const spouseSs =
    spouse?.enabled && nonNeg(spouse.socialSecurity?.piaMonthlyAtFra) > 0
      ? calculateSocialSecurityBenefit({
          piaMonthlyAtFra: nonNeg(spouse.socialSecurity.piaMonthlyAtFra),
          claimAge: num(spouse.socialSecurity.claimAge, 67),
          birthYear: spouseBirthYear,
        })
      : null;
  const spouseFra = spouse?.enabled ? fullRetirementAge({ birthYear: spouseBirthYear }).decimal : null;

  // 72(t)
  const seppEnabled = Boolean(strategies.sepp?.enabled);
  let seppAnnual = 0;
  let seppStopAge = null;

  const rothConversionEnabled = Boolean(strategies.rothConversion?.enabled);
  const rothTargetRate = num(strategies.rothConversion?.targetBracketRate, 0.12);

  const rows = [];
  const magiByAge = {};
  let firstShortfallAge = null;
  let cumulativePenalties = 0;
  let cumulativeTaxes = 0;
  let cumulativeSalary = 0;
  let cumulativeShortfall = 0;
  let workingSurplusSaved = 0;

  for (let age = currentAge; age <= endAge; age++) {
    const i = age - currentAge;
    const year = asOfYear + i;
    const isWorking = age < separationAge;
    const deflator = Math.pow(1 + inflation, i);
    // The IRS indexes brackets every year, so years past the last published
    // figures raise them with the scenario's inflation.
    const taxIndex = Math.pow(1 + inflation, Math.max(0, year - CURRENT_PARAMETER_YEAR));
    const spouseAge = spouse?.enabled ? num(spouse.currentAge) + i : null;

    // ---------- Income ----------
    let salary = 0;
    if (isWorking) {
      const fromPath = salaryPath?.find((r) => r.age === age)?.salary;
      salary = fromPath !== undefined ? fromPath : salary0 * Math.pow(1 + salaryGrowth, i);
    }
    cumulativeSalary += salary;

    const fersContribution = salary * fersRate;
    const employeeContribution = isWorking
      ? employeeDeferral({ salary, percent: tsp.monthlyContributionPercent, age, tsp })
      : 0;
    const employerPercent = isWorking
      ? (tsp.includeAutomatic1Percent === false ? 0 : 1) +
        (tsp.includeEmployerMatch === false ? 0 : calculateFersTspEmployerPercent(tsp.monthlyContributionPercent) - 1)
      : 0;
    const employerContribution = salary * (employerPercent / 100);
    const employeeIsRoth = tsp.contributionType === 'roth';
    if (employeeIsRoth && employeeContribution > 0 && firstRothContributionAge === null) firstRothContributionAge = age;

    let pension = 0;
    if (annuityStartAge != null && age >= annuityStartAge && annuityAtStart > 0) {
      const colaStart = Math.max(annuityStartAge, plan.annuity.colaStartAge);
      const colaYears = isFersColaPayableAtAge({ age, isSpecialProvision: plan.isSpecialProvision })
        ? Math.max(0, age - colaStart)
        : 0;
      pension = annuityAtStart * Math.pow(1 + colaRate, colaYears);
    }

    const sideHustle =
      !isWorking && (fire.sideHustleEndAge == null || age < num(fire.sideHustleEndAge))
        ? nonNeg(fire.sideHustleIncome) * 12 * deflator
        : 0;

    let srs = 0;
    if (plan.srs.isEligible && age >= plan.srs.startAge && age < plan.srs.endAge) {
      const exempt = getSrsEarningsTestExemptAmount(CURRENT_PARAMETER_YEAR) * deflator;
      // Special provision retirees are exempt from the earnings test until MRA.
      const exemptFromTest = plan.isSpecialProvision && age < plan.mra;
      srs = exemptFromTest
        ? plan.srs.annual
        : applySrsEarningsTest({ srsAnnual: plan.srs.annual, annualEarnedIncome: sideHustle, exemptAmount: exempt }).srsAnnualAfterTest;
    }

    let socialSecurity = 0;
    if (ssBenefit && age >= ss.claimAge) {
      const monthly = applyTrustFundHaircut({ monthly: ssBenefit.monthlyAtClaim * deflator, year, trustFundHaircut });
      socialSecurity = monthly * 12;
    }

    let spouseIncome = 0;
    let spouseSocialSecurity = 0;
    let spousePension = 0;
    if (spouse?.enabled) {
      const incomeEnds = spouse.incomeEndAge == null ? Infinity : num(spouse.incomeEndAge);
      if (spouseAge < incomeEnds) spouseIncome = nonNeg(spouse.annualIncome) * Math.pow(1 + salaryGrowth, i);
      if (spouseSs && spouseAge >= num(spouse.socialSecurity.claimAge, 67)) {
        spouseSocialSecurity =
          applyTrustFundHaircut({ monthly: spouseSs.monthlyAtClaim * deflator, year, trustFundHaircut }) * 12;
      }
      spousePension = spousePensionForAge({ spouse, spouseAge, inflation, yearsFromNow: i });
    }

    const lumpSums = age === separationAge ? nonNeg(plan.annualLeave.grossPayment) + nonNeg(plan.refund?.refundAmount) : 0;

    // Military and VA streams: typed lines with their own tax character.
    const militaryIncome = projectMilitaryIncomeForYear({
      resolved: militaryStreams,
      yearsFromNow: i,
      asOfYear,
      year,
      ages: { primary: age, spouse: spouseAge },
      inflation,
      deathAges,
      profile: streamProfile,
      spouseProfile: spouse?.enabled ? { currentAge: num(spouse.currentAge), currentAgeMonths: 0 } : null,
      asOfDate: streamAsOfDate,
    });
    // Active and drill pay are FICA wages for the person who earns them.
    const militaryFicaWages = (owner) =>
      (militaryIncome.byStream ?? [])
        .filter((s) => (s.type === 'active_pay' || s.type === 'drill_pay') && (s.ownerId ?? 'primary') === owner)
        .reduce((t, s) => t + s.amount, 0);
    const primaryFicaWages = salary + militaryFicaWages('primary');
    const spouseFicaWages = spouseIncome + militaryFicaWages('spouse');
    // SBP and RCSBP premiums come out of retired pay while it is paid, until
    // the plan is paid up (age 70 and 360 payments) or the member dies.
    let sbpPremiumOutflow = 0;
    if (militaryIncome.militaryRetiredPay + militaryIncome.taxablePension > 0) {
      const sbpPlan = plan.military?.sbp;
      const paidUpAge = sbpPlan?.paidUp?.paidUpAge ?? null;
      const stillPaying = paidUpAge === null || age < paidUpAge;
      if (sbpPlan?.applies && stillPaying) sbpPremiumOutflow += nonNeg(sbpPlan.premiumMonthly) * 12 * Math.pow(1 + inflation, i);
      const rc = plan.military?.rcsbp;
      if (rc?.applies && !rc.blocked) sbpPremiumOutflow += nonNeg(rc.premiumMonthly) * 12 * Math.pow(1 + inflation, i);
    }

    // Uniformed-services TSP contributions for the year (applied to the account below).
    let uniContrib = { employeeTraditional: 0, employeeTaxExempt: 0, employeeRoth: 0, automatic: 0, matching: 0 };
    let uniContributing = false;
    if (uniBalances && !uniMerged) {
      uniContributing = Boolean(uni.contributing) && age < uniContributionEndAge;
      if (uniContributing) {
        const basicPayAnnual = nonNeg(uni.monthlyBasicPay) * 12 * Math.pow(1 + salaryGrowth, i);
        const pcts = serviceContributionPercents({ system: uniSystem, employeePercent: uni.employeePercent, monthsOfService: uniMonths, optedIn: Boolean(uni.brsOptedIn) });
        const employeeTotal = basicPayAnnual * (nonNeg(uni.employeePercent) / 100);
        const isRoth = uni.contributionType === 'roth';
        const taxExempt = isRoth ? 0 : Math.min(employeeTotal, nonNeg(uni.combatZoneTaxExemptAnnual));
        uniContrib = {
          employeeTraditional: isRoth ? 0 : employeeTotal - taxExempt,
          employeeTaxExempt: taxExempt,
          employeeRoth: isRoth ? employeeTotal : 0,
          automatic: basicPayAnnual * (pcts.automatic / 100),
          matching: basicPayAnnual * (pcts.matching / 100),
        };
        if (isRoth && employeeTotal > 0 && firstRothContributionAge === null) firstRothContributionAge = age;
      } else if (age >= separationAge) {
        // Contributions are over and the primary has separated: the account
        // joins the pool. Unvested automatic money is forfeited.
        const vestedNow = isAutomaticVested({ system: uniSystem, yearsOfServiceInSystem: uniMonths / 12 });
        traditional += uniBalances.traditionalTaxable + uniBalances.traditionalTaxExemptBasis + (vestedNow ? uniBalances.unvestedAutomatic : 0);
        taxExemptBasis += uniBalances.traditionalTaxExemptBasis;
        roth += uniBalances.roth;
        rothBasis += uniBalances.rothBasis;
        uniBalances = createTspBalances();
        uniMerged = true;
      }
    }
    const uniEmployeeOutflow = uniContrib.employeeTraditional + uniContrib.employeeTaxExempt + uniContrib.employeeRoth;

    // ---------- Outflows ----------
    const oneTimeOutflow = nonNeg(oneTimeOutflowsByAge[age]);
    const spendingBase = isWorking ? nonNeg(summary.monthlyExpenses) : nonNeg(fire.monthlyFireIncomeGoal);
    const spending = spendingBase * 12 * Math.pow(1 + spendingInflation, i) * spendingMultiplier;

    const fehbOutcome = isWorking ? 'continues' : plan.fehb.outcome;
    // Confirmed coverage periods replace the default coverage for the years
    // they touch, per person. Each person is costed separately.
    const coverageFactor = Math.pow(coverageGrowth, i);
    const primaryCoverage = coveragePeriods.length > 0 ? projectCoverageCostForYear({ periods: coveragePeriods, ownerId: 'primary', year, growthFactor: coverageFactor }) : null;
    const spouseCoverage = coveragePeriods.length > 0 && spouse?.enabled ? projectCoverageCostForYear({ periods: coveragePeriods, ownerId: 'spouse', year, growthFactor: coverageFactor }) : null;
    const healthPrimary = projectHealthcareCostForYear({
      age,
      yearsFromNow: i,
      healthcare: healthcareConfig,
      fehbOutcome,
      isAnnuityPaying: annuityStartAge != null && age >= annuityStartAge,
      isEmployed: isWorking,
      // IRMAA tiers are indexed too, so MAGI is read against them in the money of the published tiers.
      magiTwoYearsPrior: (magiByAge[age - 2] ?? 0) / taxIndex,
      filingStatus,
      includeIrmaa: Boolean(healthcare.includeIrmaa),
      coverageCost: primaryCoverage,
    });
    const health = {
      ...healthPrimary,
      primaryTotal: healthPrimary.total,
      spouse: spouseCoverage,
      total: healthPrimary.total + (spouseCoverage?.total ?? 0),
    };
    const healthcareCost = health.total;

    const taxableSavings = isWorking ? nonNeg(fire.annualTaxableSavings) : 0;

    // ---------- 72(t) schedule ----------
    if (seppEnabled && !isWorking && seppAnnual === 0 && seppStopAge === null && age < PENALTY_FREE_AGE) {
      const startAge = Math.max(separationAge, num(strategies.sepp?.startAge, separationAge));
      if (age >= startAge && traditional > 0) {
        seppAnnual = calculateSeppAnnualPayment({ balance: traditional, startAge: age, interestRate: num(strategies.sepp?.interestRate, 0.05) });
        seppStopAge = seppEndAge({ startAge: age });
      }
    }
    const seppActive = seppAnnual > 0 && age < seppStopAge;
    const seppDraw = seppActive ? Math.min(seppAnnual, traditional) : 0;

    // ---------- Fund the gap ----------
    // Income that does not depend on the portfolio. Spouse wages belong here
    // for the bridge test; they are NOT also in `salary`, so nothing is counted
    // twice below.
    const guaranteedIncome = pension + srs + socialSecurity + spouseIncome + spouseSocialSecurity + spousePension + sideHustle + militaryIncome.total;
    const wages = salary + spouseIncome;

    const w = { cash: 0, taxable: 0, taxableGains: 0, rothBasis: 0, conversions: 0, traditional: seppDraw, rothEarnings: 0 };
    let penalties = 0;
    let conversionThisYear = 0;
    let taxResult = null;
    let fica = 0;
    let shortfall = 0;

    // Fixed-point iteration: withdrawals change taxes, taxes change the gap.
    let exemptDraw = 0;
    for (let iter = 0; iter < 4; iter++) {
      const nonQualifiedRoth = isRothQualified({ age, firstRothContributionAge }) ? 0 : w.rothEarnings;
      // Tax-exempt combat-zone basis comes back pro rata with every traditional withdrawal.
      exemptDraw = taxExemptBasis > 0 ? splitTraditionalWithdrawal({ amount: w.traditional, traditionalTaxable: Math.max(0, traditional - taxExemptBasis), traditionalTaxExemptBasis: taxExemptBasis }).taxExempt : 0;
      fica = (primaryFicaWages > 0 ? estimateFicaTax({ wages: primaryFicaWages, indexFactor: taxIndex }).totalTax : 0) + (spouseFicaWages > 0 ? estimateFicaTax({ wages: spouseFicaWages, indexFactor: taxIndex }).totalTax : 0);
      taxResult = calculateHouseholdTaxes({
        year: Math.max(year, CURRENT_PARAMETER_YEAR),
        indexFactor: taxIndex,
        filingStatus,
        ages: spouse?.enabled ? [age, spouseAge] : [age],
        income: {
          wages: Math.max(0, wages - (employeeIsRoth ? 0 : employeeContribution) - fersContribution),
          federalPension: pension + spousePension,
          srs,
          traditionalWithdrawals: Math.max(0, w.traditional - exemptDraw) + conversionThisYear,
          rothWithdrawals: w.rothBasis + w.conversions + (w.rothEarnings - nonQualifiedRoth),
          longTermCapitalGains: w.taxableGains,
          socialSecurity: socialSecurity + spouseSocialSecurity,
          otherTaxable:
            sideHustle + nonQualifiedRoth + Math.max(0, militaryIncome.taxableWages - uniContrib.employeeTraditional) + (age === separationAge ? nonNeg(plan.annualLeave.grossPayment) + nonNeg(plan.refund?.refundAmount) : 0),
          otherPension: militaryIncome.taxablePension,
          militaryRetiredPay: militaryIncome.militaryRetiredPay,
          taxExemptIncome: militaryIncome.taxExempt + exemptDraw,
        },
        state,
      });

      const incomeTax = taxResult.totalTax + fica + penalties;
      const outflows = spending + healthcareCost + incomeTax + oneTimeOutflow + uniEmployeeOutflow + sbpPremiumOutflow + (isWorking ? fersContribution + employeeContribution + taxableSavings : 0);
      const inflows = salary + guaranteedIncome + lumpSums + seppDraw;
      let need = outflows - inflows;

      // Reset discretionary withdrawals and re-fund.
      w.cash = 0; w.taxable = 0; w.taxableGains = 0; w.rothBasis = 0; w.conversions = 0; w.rothEarnings = 0;
      w.traditional = seppDraw;
      penalties = 0;
      shortfall = 0;

      if (need > 0) {
        const takeCash = Math.min(need, cash);
        w.cash = takeCash; need -= takeCash;

        if (need > 0 && taxable > 0) {
          const take = Math.min(need, taxable);
          w.taxable = take;
          w.taxableGains = take * (taxable > 0 ? Math.max(0, 1 - taxableBasis / taxable) : 0);
          need -= take;
        }
        if (need > 0 && rothBasis > 0) {
          const take = Math.min(need, rothBasis);
          w.rothBasis = take; need -= take;
        }
        if (need > 0) {
          const seasoned = conversions.filter((c) => isConversionSeasoned({ age, conversionAge: c.age })).reduce((s, c) => s + c.remaining, 0);
          const take = Math.min(need, seasoned);
          w.conversions = take; need -= take;
        }
        if (need > 0 && traditional - seppDraw > 0) {
          const take = Math.min(need, traditional - seppDraw);
          w.traditional += take; need -= take;
          // Only the scheduled 72(t) payment is exempt; anything on top of it is not.
          if (age < plan.tspAccess.traditionalPenaltyFreeAge) {
            penalties += take * EARLY_WITHDRAWAL_PENALTY_RATE;
          }
        }
        if (need > 0) {
          const rothEarningsAvailable = Math.max(0, roth - rothBasis - conversions.reduce((s, c) => s + c.remaining, 0));
          const take = Math.min(need, rothEarningsAvailable);
          w.rothEarnings = take; need -= take;
          if (!isRothQualified({ age, firstRothContributionAge })) penalties += take * EARLY_WITHDRAWAL_PENALTY_RATE;
        }
        shortfall = Math.max(0, need);
      }

      // Roth conversion ladder: fill the target bracket in low-income years.
      conversionThisYear = 0;
      if (rothConversionEnabled && !isWorking && traditional - w.traditional > 0 && age < 73) {
        const taxable0 = taxResult.federal?.taxableIncome ?? 0;
        let room = 0;
        try { room = roomInBracket({ filingStatus, taxableIncome: taxable0, targetRate: rothTargetRate, indexFactor: taxIndex }); } catch { room = 0; }
        if (Number.isFinite(room) && room > 0) conversionThisYear = Math.min(room, traditional - w.traditional);
      }
    }

    // Excess when income exceeds outflows in retirement is kept as cash.
    const totalTax = (taxResult?.totalTax ?? 0) + fica + penalties;
    const totalOutflow = spending + healthcareCost + totalTax + oneTimeOutflow + uniEmployeeOutflow + sbpPremiumOutflow + (isWorking ? fersContribution + employeeContribution + taxableSavings : 0);
    const totalInflow = salary + guaranteedIncome + lumpSums;
    const totalWithdrawals = w.cash + w.taxable + w.rothBasis + w.conversions + w.traditional + w.rothEarnings;
    const surplus = totalInflow + totalWithdrawals - totalOutflow - shortfall;

    // ---------- Apply to balances ----------
    cash -= w.cash;
    if (taxable > 0) taxableBasis -= w.taxable * (taxableBasis / taxable);
    taxable -= w.taxable;
    rothBasis -= w.rothBasis;
    roth -= w.rothBasis + w.conversions + w.rothEarnings;
    let toTake = w.conversions;
    for (const c of conversions) {
      if (toTake <= 0) break;
      const t = Math.min(c.remaining, toTake);
      c.remaining -= t; toTake -= t;
    }
    traditional -= w.traditional;
    taxExemptBasis = Math.max(0, taxExemptBasis - exemptDraw);

    if (conversionThisYear > 0) {
      traditional -= conversionThisYear;
      roth += conversionThisYear;
      conversions.push({ age, amount: conversionThisYear, remaining: conversionThisYear });
      if (firstRothContributionAge === null) firstRothContributionAge = age;
    }

    if (isWorking) {
      if (employeeIsRoth) { roth += employeeContribution; rothBasis += employeeContribution; } else traditional += employeeContribution;
      traditional += employerContribution;
      taxable += taxableSavings; taxableBasis += taxableSavings;
    }
    if (age === separationAge) cash += lumpSums;
    // Retirement-year surplus (guaranteed income above spending) is always kept;
    // working-year surplus only when the assumption says so.
    if (surplus > 0 && (!isWorking || saveWorkingSurplus)) {
      cash += surplus;
      if (isWorking) workingSurplusSaved += surplus;
    }

    const r = returnsByYear ? num(returnsByYear[i], expectedReturn) : expectedReturn;
    const growth = 1 + r;
    traditional = Math.max(0, traditional * growth);
    roth = Math.max(0, roth * growth);
    taxable = Math.max(0, taxable * growth);
    cash = Math.max(0, cash * (1 + cashReturn));

    let uniForfeited = 0;
    if (uniBalances && !uniMerged) {
      const stepResult = projectTspAccountYear({
        balances: uniBalances,
        contributions: uniContrib,
        returnRate: r,
        vested: isAutomaticVested({ system: uniSystem, yearsOfServiceInSystem: (uniMonths + (uniContributing ? 12 : 0)) / 12 }),
        forfeitUnvested: uniContributing && age + 1 >= uniContributionEndAge && !isAutomaticVested({ system: uniSystem, yearsOfServiceInSystem: (uniMonths + 12) / 12 }),
      });
      uniBalances = stepResult.balances;
      uniForfeited = stepResult.forfeited;
      if (uniContributing) uniMonths += 12;
    }
    const uniTotal = uniBalances ? tspAccountTotal(uniBalances) : 0;

    const totalBalance = traditional + roth + taxable + cash + uniTotal;
    cumulativePenalties += penalties;
    cumulativeTaxes += totalTax;
    cumulativeShortfall += shortfall;
    if (shortfall > 0 && firstShortfallAge === null) firstShortfallAge = age;

    const magi = (taxResult?.federal?.agi ?? 0);
    magiByAge[age] = magi;

    const phase = isWorking ? PHASES.WORKING : annuityStartAge != null && age < annuityStartAge ? PHASES.BRIDGE : PHASES.RETIRED;

    rows.push({
      age,
      year,
      yearsFromNow: i,
      phase,
      spouseAge,
      salary,
      fersContribution,
      tspEmployeeContribution: employeeContribution,
      tspEmployerContribution: employerContribution,
      pension,
      srs,
      socialSecurity,
      spouseIncome,
      spouseSocialSecurity,
      spousePension,
      sideHustle,
      militaryIncome,
      sbpPremium: sbpPremiumOutflow,
      lumpSums,
      oneTimeOutflow,
      withdrawals: { ...w, total: totalWithdrawals, sepp: seppDraw },
      rothConversion: conversionThisYear,
      penalties,
      taxes: { federal: taxResult?.federalTax ?? 0, state: taxResult?.stateTax ?? 0, fica, penalties, total: totalTax, effectiveRate: taxResult?.effectiveRate ?? 0 },
      healthcare: { ...health },
      spending,
      totalIncome: totalInflow,
      guaranteedIncome,
      totalOutflow,
      shortfall,
      surplus: Math.max(0, surplus),
      returnRate: r,
      uniformedTsp: uniBalances || uniMerged ? { contributions: { ...uniContrib, employee: uniEmployeeOutflow }, forfeited: uniForfeited, merged: uniMerged, taxExemptWithdrawn: exemptDraw } : null,
      balances: {
        traditional,
        roth,
        rothBasis,
        taxable,
        cash,
        taxExemptBasis,
        uniformedTsp: uniBalances ? { ...uniBalances, total: uniTotal } : null,
        total: totalBalance,
      },
      real: {
        deflator,
        spending: spending / deflator,
        totalIncome: totalInflow / deflator,
        pension: pension / deflator,
        militaryIncome: militaryIncome.total / deflator,
        socialSecurity: socialSecurity / deflator,
        totalBalance: totalBalance / deflator,
      },
    });
  }

  return {
    plan,
    rows,
    inputs: { asOfYear, endAge, inflation, expectedReturn, salaryGrowth, filingStatus, seppEnabled, rothConversionEnabled, saveWorkingSurplus },
    summary: {
      ...summarizeTimeline({ rows, plan, currentAge, separationAge, annuityStartAge, ssClaimAge: ss.claimAge, ssFra, spouseFra, cumulativePenalties, cumulativeTaxes, cumulativeSalary, cumulativeShortfall, firstShortfallAge, spouse }),
      workingSurplusSaved,
    },
  };
}

function summarizeTimeline({ rows, plan, currentAge, separationAge, annuityStartAge, ssClaimAge, ssFra, spouseFra, cumulativePenalties, cumulativeTaxes, cumulativeSalary, cumulativeShortfall, firstShortfallAge, spouse }) {
  const atSeparation = rows.find((r) => r.age === separationAge) ?? rows[0];
  const before = rows.find((r) => r.age === separationAge - 1);
  const balanceAtSeparation = before ? before.balances.total : atSeparation?.balances.total ?? 0;
  const last = rows[rows.length - 1];

  let minRow = rows[0];
  for (const r of rows) if (r.balances.total < minRow.balances.total) minRow = r;

  // The bridge: from separation until the first year guaranteed income covers spending and healthcare.
  const bridgeRows = rows.filter((r) => r.age >= separationAge && r.guaranteedIncome < r.spending + r.healthcare.total);
  const bridgeEndAge = bridgeRows.length > 0 ? bridgeRows[bridgeRows.length - 1].age + 1 : separationAge;
  const bridgeWithdrawals = bridgeRows.reduce((s, r) => s + r.withdrawals.total, 0);
  const bridgeShortfall = bridgeRows.reduce((s, r) => s + r.shortfall, 0);
  const bridgePenalties = bridgeRows.reduce((s, r) => s + r.penalties, 0);
  const bridgeRequired = bridgeWithdrawals + bridgeShortfall;
  const fundedPercent = bridgeRequired > 0 ? Math.min(100, (bridgeWithdrawals / bridgeRequired) * 100) : 100;

  const incomeStarts = [];
  const firstAge = (key) => rows.find((r) => r[key] > 0)?.age ?? null;
  if (plan.annuity.annualAtStart > 0) incomeStarts.push({ source: 'FERS annuity', age: annuityStartAge });
  if (plan.srs.isEligible) incomeStarts.push({ source: 'Special Retirement Supplement', age: plan.srs.startAge, endAge: 62 });
  if (firstAge('socialSecurity')) incomeStarts.push({ source: 'Social Security', age: firstAge('socialSecurity') });
  if (firstAge('spouseSocialSecurity')) incomeStarts.push({ source: 'Spouse Social Security', age: firstAge('spouseSocialSecurity') });
  if (firstAge('spousePension')) incomeStarts.push({ source: 'Spouse pension', age: firstAge('spousePension') });
  // One entry per military or VA stream, at the first age it pays.
  const streamStarts = new Map();
  for (const r of rows) {
    for (const s of r.militaryIncome?.byStream ?? []) {
      if (!streamStarts.has(s.id)) streamStarts.set(s.id, { source: s.label, age: r.age, streamId: s.id, streamType: s.type, federalTaxClass: s.federalTaxClass });
    }
  }
  incomeStarts.push(...streamStarts.values());

  const milestones = buildMilestones({ plan, currentAge, separationAge, annuityStartAge, ssClaimAge, ssFra, spouseFra, spouse });

  return {
    isSustainable: firstShortfallAge === null && last.balances.total >= 0,
    firstShortfallAge,
    cumulativeShortfall,
    balanceAtSeparation,
    balanceAtEnd: last.balances.total,
    balanceAtEndReal: last.real.totalBalance,
    minBalance: minRow.balances.total,
    minBalanceAge: minRow.age,
    cumulativePenalties,
    cumulativeTaxes,
    cumulativeSalary,
    bridge: {
      startAge: separationAge,
      endAge: bridgeEndAge,
      years: Math.max(0, bridgeEndAge - separationAge),
      withdrawalsNeeded: bridgeRequired,
      withdrawalsFunded: bridgeWithdrawals,
      shortfall: bridgeShortfall,
      penalties: bridgePenalties,
      assetsAtSeparation: balanceAtSeparation,
      fundedPercent,
      incomeStarts,
    },
    milestones,
  };
}

/** What changes at each age, for the timeline's markers. */
export function buildMilestones({ plan, currentAge, separationAge, annuityStartAge, ssClaimAge, ssFra, spouseFra, spouse }) {
  const list = [
    { age: separationAge, key: 'separation', label: 'Separation', detail: `Federal employment ends via ${plan.pathLabel.toLowerCase()}.` },
    {
      age: plan.tspAccess.traditionalPenaltyFreeAge,
      key: 'tsp_access',
      label: 'TSP penalty-free',
      detail: plan.tspAccess.usesSeparationYearRule
        ? 'Traditional TSP withdrawals are penalty-free from separation.'
        : 'Traditional TSP withdrawals are penalty-free from 59½.',
    },
    { age: plan.mra, key: 'mra', label: 'MRA', detail: 'Minimum retirement age: MRA+30 unreduced, MRA+10 reduced.' },
    { age: 62, key: 'age_62', label: '62', detail: 'Supplement ends; FERS COLA begins; earliest Social Security; 1.1% multiplier with 20 years.' },
    { age: 65, key: 'medicare', label: '65', detail: 'Medicare eligibility.' },
    { age: ssFra, key: 'fra', label: 'FRA', detail: 'Social Security full retirement age.' },
    { age: 70, key: 'age_70', label: '70', detail: 'Delayed Social Security credits stop accruing.' },
  ];
  if (annuityStartAge != null && annuityStartAge !== separationAge) {
    list.push({ age: annuityStartAge, key: 'annuity_start', label: 'Annuity starts', detail: `FERS annuity begins at ${annuityStartAge}.` });
  }
  if (ssClaimAge) list.push({ age: ssClaimAge, key: 'ss_claim', label: 'SS claim', detail: `Social Security claimed at ${ssClaimAge}.` });
  if (plan.srs.isEligible) list.push({ age: plan.srs.startAge, key: 'srs_start', label: 'SRS starts', detail: 'Special Retirement Supplement begins.' });
  if (spouse?.enabled && spouseFra) {
    list.push({ age: currentAge + (spouseFra - num(spouse.currentAge)), key: 'spouse_fra', label: 'Spouse FRA', detail: 'Spouse full retirement age.' });
  }
  return list
    .filter((m) => Number.isFinite(m.age) && m.age >= currentAge)
    .sort((a, b) => a.age - b.age);
}
