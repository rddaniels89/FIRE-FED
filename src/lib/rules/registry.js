/**
 * Rule provenance registry: every rule FireFed applies, with its formula, the
 * primary source, the year the figures apply to, and when it was last verified
 * against that source. ROADMAP.md items 45 and 46.
 *
 * Formulas and source URLs are copied from the JSDoc of the module that
 * implements each rule, so this file never disagrees with the code. If a
 * module's rule changes, change the entry here in the same commit; the annual
 * update checklist (docs/ANNUAL-UPDATE.md) re-verifies every entry each year.
 *
 * Shape of a rule:
 *   id              dotted, category-first ('fers.annuity')
 *   category        one of RULE_CATEGORIES
 *   title           short name shown in the UI
 *   formula         plain text, as a person would write it on paper
 *   plainEnglish    one or two sentences
 *   source          { name, url } — the primary source
 *   statute         optional citation ('5 U.S.C. 8415')
 *   ruleYear        the year the figures / rules apply to
 *   lastVerified    ISO date the entry was last checked against the source
 *   verifiedAgainst short note on what was checked
 *   inputs          names of the inputs the rule reads
 *   caveats         known simplifications
 */

export const RULE_CATEGORIES = Object.freeze({
  fers: 'FERS annuity',
  srs: 'Special Retirement Supplement',
  tsp: 'Thrift Savings Plan',
  ss: 'Social Security',
  tax: 'Taxes',
  healthcare: 'Healthcare',
  cola: 'Cost-of-living adjustments',
  fehb: 'FEHB',
  timeline: 'Timeline and projection',
  career: 'Career and pay',
  military: 'Military service',
});

const RULE_YEAR = 2026;
const LAST_VERIFIED = '2026-09-07';
/** For rules whose figures have been moved to 2027 and checked against the source. */
const VERIFIED_2027 = Object.freeze({ ruleYear: 2027, lastVerified: '2026-12-31' });

const OPM_FERS = 'https://www.opm.gov/retirement-center/fers-information/';
const OPM_FERS_COMPUTATION = 'https://www.opm.gov/retirement-center/fers-information/computation/';
const OPM_FERS_TYPES = 'https://www.opm.gov/retirement-center/fers-information/types-of-retirement/';
const OPM_FEHB_PLAN_INFO = 'https://www.opm.gov/healthcare-insurance/healthcare/plan-information/';
const TSP_TAX_RULES = 'https://www.tsp.gov/publications/tspbk26.pdf';
const IRS_REV_PROC = 'https://www.irs.gov/pub/irs-drop/rp-26-35.pdf';
const OPM_CREDITABLE_SERVICE = 'https://www.opm.gov/retirement-center/fers-information/creditable-service/';
const OPM_HANDBOOK_CH22 = 'https://www.opm.gov/retirement-center/publications-forms/csrsfers-handbook/c022.pdf';
const OPM_HANDBOOK_CH50 = 'https://www.opm.gov/retirement-center/publications-forms/csrsfers-handbook/c050.pdf';

function rule(def) {
  const { source, inputs, caveats, ...rest } = def;
  return Object.freeze({
    statute: null,
    ruleYear: RULE_YEAR,
    lastVerified: LAST_VERIFIED,
    ...rest,
    source: Object.freeze({ ...source }),
    inputs: Object.freeze([...(inputs ?? [])]),
    caveats: Object.freeze([...(caveats ?? [])]),
  });
}

const RULE_LIST = [
  // ------------------------------------------------------------------ FERS
  rule({
    id: 'fers.annuity',
    category: 'fers',
    title: 'FERS basic annuity',
    formula: 'Annual annuity = High-3 average salary × creditable service (years, with unused sick leave) × multiplier',
    plainEnglish:
      'Your pension is your highest three consecutive years of basic pay, multiplied by your years of service and by 1.0% (or 1.1% if you retire at 62 or later with 20 or more years).',
    source: { name: 'OPM — FERS computation', url: OPM_FERS_COMPUTATION },
    statute: '5 U.S.C. 8415',
    verifiedAgainst: 'OPM computation page and the conformance tests in src/lib/calculations/__tests__/opmConformance.test.js',
    inputs: ['high3Salary', 'yearsOfService', 'monthsOfService', 'unusedSickLeaveHours', 'retirementAge'],
    caveats: [
      'Service is carried in years and months; OPM drops days that do not make a full month.',
      'The MRA+10 age reduction and any survivor election are applied after this figure.',
    ],
  }),
  rule({
    id: 'fers.multiplier',
    category: 'fers',
    title: 'FERS multiplier',
    formula: 'Multiplier = 1.1% if age at annuity start ≥ 62 and service ≥ 20 years, otherwise 1.0%',
    plainEnglish:
      'Most FERS retirements use 1% of high-3 per year of service. Retiring at 62 or later with at least 20 years raises it to 1.1% for every year, not just the years after 62.',
    source: { name: 'OPM — FERS computation', url: OPM_FERS_COMPUTATION },
    statute: '5 U.S.C. 8415(a), (h)',
    verifiedAgainst: 'OPM computation page',
    inputs: ['retirementAge', 'yearsOfService'],
    caveats: [
      'Unused sick leave counts toward the 20 years for this rate (OPM Benefits Administration Letter 18-103), although it cannot make anyone eligible to retire.',
      'Special provision (LEO, firefighter, ATC) service uses 1.7% for the first 20 years and 1.0% after, which is a different formula rather than a different multiplier.',
    ],
  }),
  rule({
    id: 'fers.mra10_reduction',
    category: 'fers',
    title: 'MRA+10 age reduction',
    formula: 'Reduction = 5/12 of 1% × full months under age 62 at annuity start (5% per year)',
    plainEnglish:
      'Retiring at your minimum retirement age with between 10 and 29 years of service permanently reduces the annuity by 5% for every year you are under 62 when it starts. Postponing the start date shrinks or removes the reduction.',
    source: { name: 'OPM — FERS types of retirement (MRA+10)', url: OPM_FERS_TYPES },
    statute: '5 U.S.C. 8415(h)',
    verifiedAgainst: 'OPM wording: "reduced by 5/12 of 1 percent for each full month (5 percent per year) that you were under age 62"',
    inputs: ['annuityStartAge', 'mra'],
    caveats: ['Counted in whole months. FireFed stores ages in whole and fractional years, so a start age of 57.5 is read as 57 years 6 months.'],
  }),
  rule({
    id: 'fers.deferred_freeze',
    category: 'fers',
    title: 'Deferred and postponed annuity freeze',
    formula:
      'Annuity at start = High-3 on the separation date × service at separation × multiplier; no COLA between separation and the start date. Purchasing power lost = 1 − 1 / (1 + inflation)^(years of freeze)',
    plainEnglish:
      'A deferred or postponed annuity is computed on the salary you had when you left and receives no cost-of-living increases until it begins, so every year of waiting erodes it by inflation.',
    source: { name: 'OPM — FERS types of retirement (deferred, MRA+10 postponed)', url: OPM_FERS_TYPES },
    statute: '5 U.S.C. 8413',
    verifiedAgainst: 'OPM deferred retirement page; src/lib/projection/plan.js nominalFreezeYears',
    inputs: ['separationAge', 'annuityStartAge', 'inflationRate'],
    caveats: [
      'Deferred retirement forfeits unused sick leave credit and ends FEHB permanently; postponed MRA+10 keeps both.',
      'The earliest unreduced deferred start is 62 with 5 years, 60 with 20, or MRA with 30; with 10 to 29 years it can start at MRA with the MRA+10 reduction.',
    ],
  }),
  rule({
    id: 'fers.sick_leave',
    category: 'fers',
    title: 'Unused sick leave credit',
    formula: 'Sick leave service (years) = unused sick leave hours ÷ 2,087',
    plainEnglish:
      'Unused sick leave is converted to service time and added to the annuity computation only. It cannot make you eligible to retire, raise your high-3, or count toward the supplement.',
    source: { name: 'OPM — FERS computation (credit for unused sick leave)', url: OPM_FERS_COMPUTATION },
    statute: '5 U.S.C. 8415(l)',
    verifiedAgainst: 'OPM 2,087-hour work year; full credit for FERS retirements on or after 1 January 2014',
    inputs: ['unusedSickLeaveHours'],
    caveats: ['Credited only on an immediate annuity (including postponed MRA+10). A deferred annuitant loses it.'],
  }),
  rule({
    id: 'fers.survivor',
    category: 'fers',
    title: 'Survivor annuity election',
    formula:
      'Full: retiree annuity − 10%, survivor receives 50% of the unreduced annuity. Partial: retiree annuity − 5%, survivor receives 25%. None: no reduction, no survivor benefit',
    plainEnglish:
      'Electing a survivor annuity reduces your own pension for life and pays your survivor a share of the pension as it was before that reduction. It is also what lets a spouse keep FEHB after your death.',
    source: { name: 'OPM — FERS survivor benefits', url: 'https://www.opm.gov/retirement-center/fers-information/survivors/' },
    statute: '5 U.S.C. 8442',
    verifiedAgainst: 'OPM survivor election page: 10% reduction for the 50% benefit, 5% for the 25% benefit',
    inputs: ['survivorElection', 'annualPensionBeforeSurvivorReduction'],
    caveats: ['OPM applies the age reduction first and the survivor reduction to what remains; FireFed does the same.', 'Electing none while married requires notarised spousal consent.'],
  }),
  rule({
    id: 'fers.contribution_rate',
    category: 'fers',
    title: 'FERS employee contribution rate',
    formula: 'Contribution = basic pay × 0.8% (hired before 2013), 3.1% (FERS-RAE, hired 2013), or 4.4% (FERS-FRAE, hired 2014 or later)',
    plainEnglish:
      'What you pay toward the FERS basic benefit depends on when you were first hired. The three tiers buy the same annuity.',
    source: { name: 'OPM — FERS information', url: OPM_FERS },
    statute: '5 U.S.C. 8422(a)',
    verifiedAgainst: 'Middle Class Tax Relief and Job Creation Act of 2012; Bipartisan Budget Act of 2013',
    inputs: ['hireCohort', 'annualSalary'],
    caveats: ['Special provision employees pay 0.5 percentage points more in each tier; FireFed does not model that difference in the contribution.'],
  }),
  rule({
    id: 'fers.refund',
    ...VERIFIED_2027,
    category: 'fers',
    title: 'Refund of FERS contributions',
    formula: 'Refund = sum over each year of (salary × contribution rate), compounded at the Treasury market rate; no interest for service under one year',
    plainEnglish:
      'Leaving before retirement lets you take back what you paid into the basic benefit, with interest, but doing so forfeits the deferred annuity for that service unless you later redeposit it.',
    source: { name: 'OPM — service credit and refund interest', url: 'https://www.opm.gov/retirement-center/csrs-information/service-credit/' },
    statute: '5 U.S.C. 8422(i)',
    verifiedAgainst: 'OPM SF 3106 instructions; 2026 rate 4.25% (BAL 26-301), 2027 rate 4.5% (BAL 27-301)',
    inputs: ['hireCohort', 'currentSalary', 'yearsOfService', 'annualSalaryGrowthRate'],
    caveats: ['The salary history is reconstructed by walking today\'s salary back at the growth rate; a real refund uses actual pay records.'],
  }),
  rule({
    id: 'fers.eligibility',
    category: 'fers',
    title: 'FERS retirement eligibility',
    formula:
      'Immediate unreduced: MRA with 30 years, or 60 with 20, or 62 with 5. MRA+10: MRA with 10 to 29 years (reduced). VERA: 50 with 20 or any age with 25. Deferred: 5 years, annuity later',
    plainEnglish:
      'Which door you leave through is set by your age and service on the day you separate, and it decides the age reduction, sick leave credit, FEHB, and the supplement.',
    source: { name: 'OPM — FERS types of retirement', url: OPM_FERS_TYPES },
    statute: '5 U.S.C. 8412, 8413, 8414',
    verifiedAgainst: 'OPM eligibility table; MRA of 57 for those born 1970 or later',
    inputs: ['separationAge', 'yearsOfService', 'monthsOfService', 'mra', 'isVeraOffered', 'retirementPath'],
    caveats: [
      'Months of service are carried, so 29 years 6 months at 57 is not MRA+30.',
      'Special provision employees (LEO, firefighter, ATC) qualify at 50 with 20 covered years or any age with 25, and face mandatory separation.',
      'Military service credited by a paid deposit counts toward these age-and-service tests but cannot supply the five years of civilian service every FERS annuity requires (5 U.S.C. 8410).',
    ],
  }),
  rule({
    id: 'leave.lump_sum',
    category: 'fers',
    title: 'Lump-sum annual leave payment',
    formula: 'Payment = (annual salary ÷ 2,087) × unused annual leave hours',
    plainEnglish:
      'Unused annual leave is paid out at your hourly rate shortly after separation, giving you cash on day one of retirement. Most employees may carry over 240 hours.',
    source: { name: 'OPM — lump-sum payments for annual leave', url: 'https://www.opm.gov/policy-data-oversight/pay-leave/leave-administration/fact-sheets/lump-sum-payments-for-annual-leave/' },
    statute: '5 U.S.C. 5551',
    verifiedAgainst: 'OPM fact sheet; 240-hour carryover cap (SES 720, overseas 360)',
    inputs: ['annualLeaveHoursAtSeparation', 'salaryAtSeparation'],
    caveats: ['The payment is taxable wages in the year paid; FireFed taxes it as ordinary income in the separation year.'],
  }),

  // ------------------------------------------------------------------- SRS
  rule({
    id: 'srs.amount',
    category: 'srs',
    title: 'Special Retirement Supplement amount',
    formula: 'Monthly supplement = estimated Social Security benefit at 62 × (whole years of civilian FERS service ÷ 40). The plan grows the age-62 estimate with inflation to the day you leave; the supplement is level after that',
    plainEnglish:
      'The supplement approximates the Social Security you earned during federal service and is paid from retirement until the month you turn 62. It is payable only on an immediate, unreduced annuity taken before 62 (MRA+30 or 60+20), or on a VERA once you reach MRA.',
    source: { name: 'OPM — FERS types of retirement (annuity supplement)', url: OPM_FERS_TYPES },
    statute: '5 U.S.C. 8421',
    verifiedAgainst: 'CSRS/FERS Handbook chapter 51: divide by 40, civilian service rounded to whole years',
    inputs: ['socialSecurityAt62Monthly', 'creditableYearsOfService', 'retirementAge', 'mra', 'retirementPath'],
    caveats: ['Not payable on MRA+10, deferred, or postponed retirement.', 'Military service and unused sick leave never count.', 'OPM\'s own estimate uses a full earnings history; this is the planning approximation OPM publishes.'],
  }),
  rule({
    id: 'srs.earnings_test',
    ...VERIFIED_2027,
    category: 'srs',
    title: 'Supplement earnings test',
    formula: 'Withheld = (earned income − exempt amount) ÷ 2, capped at the annual supplement; 2027 exempt amount $25,560',
    plainEnglish:
      'Wages and self-employment income above the Social Security annual limit reduce the supplement by $1 for every $2 over. Pensions, TSP withdrawals and investment income do not count.',
    source: { name: 'SSA — retirement earnings test exempt amounts', url: 'https://www.ssa.gov/oact/cola/rtea.html' },
    statute: '5 U.S.C. 8421a; 42 U.S.C. 403(b)',
    verifiedAgainst: 'SSA 2027 under-FRA exempt amount; OPM applies the same test to the supplement',
    inputs: ['annualEarnedIncome', 'srsAnnual', 'exemptAmount'],
    caveats: ['OPM surveys earnings annually and applies the reduction the following year; FireFed applies it in the same year.', 'The test does not apply before MRA, which matters only to VERA and special provision retirees.'],
  }),

  // -------------------------------------------------------------------- SS
  rule({
    id: 'ss.claiming_factor',
    category: 'ss',
    title: 'Social Security claiming adjustment',
    formula:
      'Early: −5/9 of 1% per month for the first 36 months before FRA, −5/12 of 1% per month beyond. Late: +2/3 of 1% per month past FRA, up to 70. Benefit = PIA × factor',
    plainEnglish:
      'Claiming before your full retirement age permanently reduces the benefit and claiming after permanently increases it. With FRA 67, 62 pays 70% of the statement amount and 70 pays 124%.',
    source: { name: 'SSA — early or late retirement', url: 'https://www.ssa.gov/oact/quickcalc/early_late.html' },
    statute: '42 U.S.C. 402(q), 402(w)',
    verifiedAgainst: 'SSA agereduction and delayret planner pages',
    inputs: ['piaMonthlyAtFra', 'socialSecurityClaimAge', 'birthYear'],
    caveats: ['SSA rounds each step down to the dime; FireFed does not.', 'Delayed credits earned in a year are paid from the following January; ignored for planning.'],
  }),
  rule({
    id: 'ss.fra',
    category: 'ss',
    title: 'Social Security full retirement age',
    formula: 'Born 1937 or earlier: 65. 1938–1942: 65 + 2 months per year. 1943–1954: 66. 1955–1959: 66 + 2 months per year. 1960 or later: 67',
    plainEnglish:
      'Your full retirement age depends on your year of birth. Everyone born in 1960 or later has an FRA of 67.',
    source: { name: 'SSA — retirement age reduction table', url: 'https://www.ssa.gov/benefits/retirement/planner/agereduction.html' },
    statute: '42 U.S.C. 416(l)',
    verifiedAgainst: 'SSA published FRA table',
    inputs: ['currentAge'],
    caveats: ['FireFed stores an age, not a birth date, so the birth year is recovered to within a year; this only matters in the 1955–1959 band.'],
  }),
  rule({
    id: 'ss.taxation',
    category: 'tax',
    title: 'Taxation of Social Security benefits',
    formula:
      'Provisional income = other income + tax-exempt interest + ½ benefits. Up to $25,000 single / $32,000 joint: none taxable. Up to $34,000 / $44,000: lesser of 50% of the excess or 50% of benefits. Above: lesser of 85% of benefits, or 85% of the excess over the upper threshold plus the smaller of the 50%-tier maximum or 50% of benefits',
    plainEnglish:
      'Up to 85% of Social Security can be taxable, depending on your other income. The thresholds were set in 1984 and 1994 and are not indexed.',
    source: { name: 'IRS Publication 915', url: 'https://www.irs.gov/publications/p915' },
    statute: '26 U.S.C. 86',
    verifiedAgainst: 'Pub 915 worksheet 1',
    inputs: ['socialSecurity', 'otherIncome', 'filingStatus'],
    caveats: ['Married filing separately while living with the spouse: both thresholds are zero.'],
  }),

  // ------------------------------------------------------------------- TSP
  rule({
    id: 'tsp.access',
    category: 'tsp',
    title: 'Penalty-free TSP access',
    formula:
      'Traditional TSP penalty-free from separation if separated in or after the year you turn 55 (for special provision: 50, or 25 years of service at any age); otherwise from 59½. A 72(t) schedule exempts its own payments only. Early withdrawals: +10% penalty',
    plainEnglish:
      'Leaving at 55 or later opens the Traditional TSP immediately; leaving earlier means a 10% penalty on top of tax until 59½ unless you use a 72(t) schedule or Roth basis.',
    source: { name: 'TSP — Tax rules about TSP payments (TSPBK26)', url: TSP_TAX_RULES },
    statute: '26 U.S.C. 72(t)(2)(A)(v), 72(t)(10); SECURE 2.0 Act sec. 329',
    verifiedAgainst: 'TSPBK26 and IRS retirement topics on early distributions',
    inputs: ['separationAge', 'employeeType'],
    caveats: ['The rule keys on the calendar year of separation; FireFed stores ages, so separating at 55 or later is used as the test.'],
  }),
  rule({
    id: 'tsp.sepp',
    category: 'tsp',
    title: '72(t) substantially equal periodic payments',
    formula:
      'Annual payment (amortization) = balance × r ÷ (1 − (1 + r)^−n), where n is single life expectancy and r ≤ the greater of 5% or 120% of the federal mid-term rate. Schedule runs the longer of 5 years or until 59½',
    plainEnglish:
      'A fixed annual withdrawal computed from your balance and life expectancy avoids the 10% penalty at any age, but the schedule cannot be changed once started without a retroactive penalty.',
    source: { name: 'IRS — retirement topics, tax on early distributions', url: 'https://www.irs.gov/retirement-plans/plan-participant-employee/retirement-topics-tax-on-early-distributions' },
    statute: '26 U.S.C. 72(t)(2)(A)(iv); IRS Notice 2022-6',
    verifiedAgainst: 'Notice 2022-6 interest cap; Publication 590-B single life table (2022 revision)',
    inputs: ['traditionalBalance', 'separationAge', 'strategies.sepp.interestRate'],
    caveats: ['Only the amortization method is modelled; the RMD and annuitization methods produce different amounts.', 'TSP installments must be set up to match the IRS-computed amount; the TSP does not compute 72(t) payments for you.'],
  }),
  rule({
    id: 'tsp.roth_ladder',
    category: 'tsp',
    title: 'Roth conversion ladder',
    formula:
      'Each year: convert min(room left in the target bracket, Traditional balance) to Roth; each conversion is penalty-free 5 tax years later or at 59½. Roth contributions: penalty-free any time once rolled to a Roth IRA. Roth earnings: qualified at 59½ with 5 years since the first Roth contribution',
    plainEnglish:
      'Converting Traditional money to Roth in low-income years pays tax now at a low rate and makes that money available penalty-free five years later, which is how an early retiree bridges to 59½.',
    source: { name: 'TSP — Tax rules about TSP payments (TSPBK26)', url: TSP_TAX_RULES },
    statute: '26 U.S.C. 408A(d)(3)',
    verifiedAgainst: 'TSPBK26 on Roth withdrawals; IRS Publication 590-B on the five-year rules',
    inputs: ['strategies.rothConversion.targetBracketRate', 'taxableIncome', 'traditionalBalance', 'rothContributionBasis'],
    caveats: ['The TSP itself pays Roth withdrawals pro rata between contributions and earnings; withdrawing basis first requires a rollover to a Roth IRA.', 'Conversions are stopped at 73 in the model.'],
  }),
  rule({
    id: 'tsp.employer_match',
    category: 'tsp',
    title: 'FERS agency TSP contributions',
    formula: 'Agency contribution = 1% automatic + 100% match on the first 3% of pay you contribute + 50% match on the next 2%; maximum 5% of pay',
    plainEnglish:
      'Contributing at least 5% of pay captures the full 5% from your agency. Agency contributions are always Traditional.',
    source: { name: 'TSP — contribution types', url: 'https://www.tsp.gov/making-contributions/contribution-types/' },
    statute: '5 U.S.C. 8432(c)',
    verifiedAgainst: 'tsp.gov matching schedule',
    inputs: ['monthlyContributionPercent', 'annualSalary', 'includeEmployerMatch', 'includeAutomatic1Percent'],
    caveats: ['Matching is computed per pay period; hitting the elective deferral limit early in the year forfeits match for the remaining periods. FireFed models this monthly.'],
  }),
  rule({
    id: 'tsp.limits',
    ...VERIFIED_2027,
    category: 'tsp',
    title: 'TSP contribution limits',
    formula:
      '2027: elective deferral $25,500; catch-up $8,500 from age 50; super catch-up $11,750 at ages 60–63 (replaces the regular catch-up); catch-up must be Roth if prior-year FICA wages exceeded $155,000',
    plainEnglish:
      'Your own contributions are capped each year, with a higher cap from 50 and a higher one still at 60 to 63. Higher earners must make catch-up contributions as Roth.',
    source: { name: 'IRS IR-2026-136 (2027 limits, Notice 2026-66)', url: 'https://content.govdelivery.com/accounts/USIRS/bulletins/4328e49' },
    statute: '26 U.S.C. 402(g), 414(v); SECURE 2.0 ss.109, 603',
    verifiedAgainst: 'IRS IR-2026-136, summarising Notice 2026-66',
    inputs: ['annualEmployeeDeferralLimit', 'annualCatchUpLimit', 'catchUpAge', 'priorYearWages'],
    caveats: ['Agency contributions do not count toward the elective deferral limit.'],
  }),

  // ------------------------------------------------------------------ FEHB
  rule({
    id: 'fehb.five_year',
    category: 'fehb',
    title: 'FEHB five-year rule',
    formula:
      'Continues if (years enrolled + TRICARE years ≥ 5, or enrolled since first opportunity) and the annuity is immediate. Postponed MRA+10: suspended, reinstated when the annuity starts. Deferred: lost permanently',
    plainEnglish:
      'To keep federal health insurance in retirement you must have been enrolled for the five years before you retire and retire on an immediate annuity. Deferring the annuity ends coverage for good; postponing it does not.',
    source: { name: 'OPM — FEHB plan information (retirement)', url: OPM_FEHB_PLAN_INFO },
    statute: '5 U.S.C. 8905(b)',
    verifiedAgainst: 'OPM FEHB Handbook, continuation of coverage in retirement',
    inputs: ['fehbYearsEnrolled', 'enrolledSinceFirstOpportunity', 'tricareYears', 'retirementPath', 'separationAge'],
    caveats: ['TRICARE counts toward the five years only if FEHB is in force on the retirement date.'],
  }),
  rule({
    id: 'healthcare.fehb_premium',
    ...VERIFIED_2027,
    category: 'healthcare',
    title: 'FEHB premium in retirement',
    formula:
      'Retiree pays the same enrollee share as an employee; government pays the lesser of 72% of the programme-wide average or 75% of the plan premium. Premium in year n = 2027 share × (1 + growth)^n. 2027 planning defaults: self $3,770, self plus one $8,430, family $9,200 a year',
    plainEnglish:
      'Retirees are not charged more for FEHB than employees. Premiums are grown from the 2027 figure at your healthcare growth assumption.',
    source: { name: 'OPM — FEHB premiums', url: 'https://www.opm.gov/healthcare-insurance/healthcare/plan-information/premiums/' },
    statute: '5 U.S.C. 8906',
    verifiedAgainst: 'OPM 2027 premium announcement (enrollee share up about 10.9% on average, applied to the 2026 planning defaults)',
    inputs: ['fehbEnrollmentType', 'fehbAnnualEnrolleeShare', 'premiumGrowthPercent'],
    caveats: ['The default shares are approximations of typical nationwide plans, not any specific plan\'s rate; enter your own.', 'Retirees lose the pre-tax premium conversion, which is not modelled.'],
  }),
  rule({
    id: 'healthcare.medicare',
    ...VERIFIED_2027,
    category: 'healthcare',
    title: 'Medicare Part B',
    formula: 'From 65: Part B premium $209.40/month (2027) × 12 × (1 + growth)^n, if enrolled; FEHB can be kept alongside',
    plainEnglish:
      'At 65 most federal retirees enrol in Medicare Part B and keep FEHB as secondary cover. The Part B premium is grown at the same rate as FEHB premiums.',
    source: { name: 'CMS — 2027 Medicare Part B premiums and deductible (Federal Register)', url: 'https://public-inspection.federalregister.gov/2026-23601.pdf' },
    statute: '42 U.S.C. 1395r',
    verifiedAgainst: 'CMS 2027 notice: standard premium $209.40, deductible $292',
    inputs: ['enrollInPartB', 'keepFehbWithMedicare', 'premiumGrowthPercent'],
    caveats: ['Part D and Medigap are not modelled; FEHB usually replaces both.'],
  }),
  rule({
    id: 'healthcare.irmaa',
    ...VERIFIED_2027,
    category: 'healthcare',
    title: 'Medicare IRMAA surcharge',
    formula:
      'Part B premium is set by MAGI from two years earlier. 2027 tiers (single / joint MAGI above): $112,000 / $224,000 → $293.10; $141,000 / $282,000 → $418.80; $177,000 / $354,000 → $544.40; $212,000 / $424,000 → $670.00; $500,000 / $750,000 → $711.80 per month',
    plainEnglish:
      'Higher-income retirees pay more for Part B, based on the tax return from two years earlier. A large Roth conversion or TSP withdrawal at 63 raises your premium at 65.',
    source: { name: 'CMS — 2027 Medicare Part B premiums and deductible (Federal Register)', url: 'https://public-inspection.federalregister.gov/2026-23601.pdf' },
    statute: '42 U.S.C. 1395r(i)',
    verifiedAgainst: 'CMS 2027 IRMAA table',
    inputs: ['includeIrmaa', 'magiTwoYearsPrior', 'filingStatus'],
    caveats: ['Later years raise the 2027 tiers with the scenario\'s inflation assumption.', 'Married filing separately has its own schedule and is treated as single here.'],
  }),

  // ------------------------------------------------------------------ COLA
  rule({
    id: 'cola.diet',
    category: 'cola',
    title: 'FERS diet COLA',
    formula: 'CPI up to 2%: full CPI. CPI over 2% to 3%: 2%. CPI above 3%: CPI − 1 point. No COLA before 62 except special provision and disability retirees',
    plainEnglish:
      'FERS annuities get a reduced cost-of-living adjustment, and most retirees get none at all until 62. A 57-year-old retiree watches a fixed annuity for five years before the first increase.',
    source: { name: 'OPM — FERS information (cost-of-living adjustments)', url: OPM_FERS },
    statute: '5 U.S.C. 8462',
    verifiedAgainst: 'OPM COLA page; the 2026 FERS COLA of 2.0% against a 2.8% CSRS COLA',
    inputs: ['inflationRate', 'annuityStartAge', 'employeeType'],
    caveats: ['The COLA is applied to the scenario\'s inflation assumption every year, not to actual CPI.'],
  }),

  // ------------------------------------------------------------------- TAX
  rule({
    id: 'tax.federal',
    ...VERIFIED_2027,
    category: 'tax',
    title: 'Federal income tax',
    formula:
      'Taxable income = ordinary income + capital gains + taxable Social Security − max(standard deduction + age-65 additions, itemised) − senior bonus. 2027 brackets (single): 10% to $12,800, 12% to $52,025, 22% to $109,125, 24% to $208,325, 32% to $264,550, 35% to $661,375, 37% above. Standard deduction $16,600 single / $33,200 joint; $6,000 senior bonus per person 65+, phased out at 6% of MAGI over $75,000 / $150,000',
    plainEnglish:
      'A narrow Form 1040: ordinary income taxed through the brackets, long-term gains stacked on top at 0/15/20%, the standard deduction with its age-65 additions, and the 2025–2028 senior deduction.',
    source: { name: 'IRS Rev. Proc. 2026-35 (2027 inflation adjustments)', url: IRS_REV_PROC },
    statute: '26 U.S.C. 1(j), 63, 151(d)(5); Pub. L. 119-21 (OBBBA)',
    verifiedAgainst: 'Rev. Proc. 2026-35; OBBBA ss.70102, 70103',
    inputs: ['filingStatus', 'ages', 'wages', 'federalPension', 'traditionalWithdrawals', 'socialSecurity', 'longTermCapitalGains'],
    caveats: ['No credits, AMT, NIIT or QBI.', 'Years after 2027 raise the 2027 brackets and standard deduction with the scenario\'s inflation assumption; the real figures will differ.'],
  }),
  rule({
    id: 'tax.capital_gains',
    ...VERIFIED_2027,
    category: 'tax',
    title: 'Long-term capital gains',
    formula:
      'Gains are the top slice of taxable income: 0% up to $51,050 single / $102,100 joint, 15% up to $563,200 / $633,600, 20% above (2027). Taxable brokerage withdrawals are treated as 50% gain by default',
    plainEnglish:
      'Gains sit on top of ordinary income, so a retiree with low ordinary income can realise gains at 0%. Half of each brokerage withdrawal is assumed to be gain unless the basis says otherwise.',
    source: { name: 'IRS Rev. Proc. 2026-35 (2027 inflation adjustments)', url: IRS_REV_PROC },
    statute: '26 U.S.C. 1(h)',
    verifiedAgainst: 'Rev. Proc. 2026-35',
    inputs: ['taxableBrokerageBalance', 'longTermCapitalGains', 'filingStatus'],
    caveats: ['The 3.8% net investment income tax is not modelled.'],
  }),
  rule({
    id: 'tax.state',
    ...VERIFIED_2027,
    category: 'tax',
    title: 'State income tax',
    formula:
      'State tax = max(0, ordinary income + capital gains − exempt federal pension portion + Social Security if the state taxes it) × a single effective rate',
    plainEnglish:
      'Each state is reduced to one effective rate plus whether it exempts a FERS annuity, exempts Social Security, or allows a pension exclusion. This is a planning approximation, not a bracket walk.',
    source: { name: 'Tax Foundation — state individual income tax rates', url: 'https://taxfoundation.org/data/all/state/state-income-tax-rates/' },
    verifiedAgainst: 'Tax year 2027 rate changes per citetax.com and mappr.co, checked 2026-12-31; Tax Foundation 2026 rates; NARFE state tax roundup for federal annuity treatment',
    inputs: ['taxes.state.code', 'taxes.state.rate', 'taxes.state.exemptsFederalPension', 'taxes.state.exemptsSocialSecurity', 'taxes.state.pensionExclusion'],
    caveats: ['Presets must be verified against each state\'s current-year instructions; several states are mid-way through multi-year rate cuts.', 'Local income taxes are not modelled.'],
  }),
  rule({
    id: 'tax.fica',
    ...VERIFIED_2027,
    category: 'tax',
    title: 'FICA on wages',
    formula: 'FICA = 6.2% × min(wages, $192,300) + 1.45% × wages (2027). Stops at separation',
    plainEnglish:
      'FERS employees pay full Social Security and Medicare tax on wages. It ends the day you retire, which is part of why a retiree needs less than their salary.',
    source: { name: 'SSA — contribution and benefit base', url: 'https://www.ssa.gov/oact/cola/cbb.html' },
    statute: '26 U.S.C. 3101',
    verifiedAgainst: 'SSA 2027 wage base $192,300',
    inputs: ['wages'],
    caveats: ['The 0.9% Additional Medicare Tax above $200,000 / $250,000 is not modelled.'],
  }),

  // -------------------------------------------------------------- TIMELINE
  rule({
    id: 'timeline.sustainable',
    category: 'timeline',
    title: 'Sustainable plan test',
    formula:
      'For each age from today to the plan end age: inflows (salary, annuity, supplement, Social Security, side income, spouse) − outflows (spending, healthcare, taxes, penalties, contributions) = need; fund the need from savings in withdrawal order. Sustainable if no year records a shortfall and the ending balance is ≥ 0',
    plainEnglish:
      'A plan is sustainable when every year through the end age can be paid for from income and savings without running out. It is a projection under stated assumptions, not a guarantee.',
    source: { name: 'FireFed timeline model (src/lib/projection/timeline.js)', url: 'https://github.com/rddaniels89/FIRE-FED' },
    verifiedAgainst: 'src/lib/projection/__tests__/timeline.test.js',
    inputs: ['every scenario field', 'assumptions.endAge', 'expectedReturn', 'inflationRate'],
    caveats: ['Deterministic: one expected return every year, so a plan can pass here and still fail in many market histories. The Monte Carlo view shows the spread.', 'Taxes are solved by fixed-point iteration each year, because withdrawals change taxes and taxes change the withdrawal.'],
  }),
  rule({
    id: 'timeline.bridge',
    category: 'timeline',
    title: 'The bridge',
    formula:
      'Bridge years = years from separation until guaranteed income ≥ spending + healthcare. Bridge need = withdrawals in those years + any shortfall. Funded % = withdrawals ÷ need',
    plainEnglish:
      'The bridge is the stretch between leaving federal service and the first year that pension, supplement and Social Security cover your spending. It is what savings have to carry.',
    source: { name: 'FireFed timeline model (src/lib/projection/timeline.js)', url: 'https://github.com/rddaniels89/FIRE-FED' },
    verifiedAgainst: 'src/lib/projection/__tests__/timeline.test.js',
    inputs: ['separationAge', 'annuityStartAge', 'socialSecurityClaimAge', 'monthlyFireIncomeGoal', 'healthcare'],
    caveats: ['The supplement is bridge income by construction: it exists only between retirement and 62.'],
  }),
  rule({
    id: 'timeline.withdrawal_order',
    category: 'timeline',
    title: 'Withdrawal order',
    formula: 'Cash → taxable brokerage → Roth contributions → seasoned Roth conversions → Traditional TSP (+10% penalty before the penalty-free age, except on the scheduled 72(t) payment) → Roth earnings',
    plainEnglish:
      'When income falls short, the model spends the cheapest money first: cash, then brokerage, then Roth basis, and only then Traditional TSP, which is taxed and possibly penalised.',
    source: { name: 'TSP — Tax rules about TSP payments (TSPBK26)', url: TSP_TAX_RULES },
    statute: '26 U.S.C. 72(t)',
    verifiedAgainst: 'TSPBK26; src/lib/calculations/tspAccess.js',
    inputs: ['cashBalance', 'taxableBrokerageBalance', 'rothBalance', 'rothContributionBasis', 'currentBalance', 'strategies'],
    caveats: ['A real withdrawal plan may prefer Traditional first to fill low brackets; the order here minimises penalties, not lifetime tax.'],
  }),
  rule({
    id: 'fire.date',
    category: 'timeline',
    title: 'Projected sustainable separation age',
    formula: 'The earliest whole-year separation age from today to 75 for which the timeline is sustainable, with the annuity start reset to the path default',
    plainEnglish:
      'FireFed tries each separation age in turn and reports the first one at which the plan never runs dry. It is a projection under your assumptions, not a recommendation.',
    source: { name: 'FireFed FIRE date search (src/lib/projection/fireDate.js)', url: 'https://github.com/rddaniels89/FIRE-FED' },
    verifiedAgainst: 'src/lib/projection/__tests__/fireDateAndDeltas.test.js',
    inputs: ['every scenario field'],
    caveats: ['Whole years only.', 'A chosen annuity start age later than the candidate separation is kept; otherwise the path default applies.'],
  }),
  rule({
    id: 'mc.method',
    category: 'timeline',
    title: 'Monte Carlo method',
    formula:
      'Each simulation runs the full timeline with a yearly return drawn from Normal(expected return, portfolio σ), clamped to ±65%. Portfolio σ = √Σ(weight × fund σ)², fund σ: G 1%, F 5%, C 16%, S 18%, I 17%. Success = share of simulations with no shortfall through the end age',
    plainEnglish:
      'The same year-by-year model is run hundreds of times with different return sequences. The pension, supplement, taxes and penalties behave exactly as in the deterministic view; only the returns vary.',
    source: { name: 'FireFed Monte Carlo (src/lib/analytics/monteCarlo.js)', url: 'https://github.com/rddaniels89/FIRE-FED' },
    verifiedAgainst: 'src/lib/analytics tests; seeded for reproducibility',
    inputs: ['allocation', 'expectedReturnPercent', 'simulations', 'seed'],
    caveats: ['Fund volatilities are coarse and correlations are ignored, which understates portfolio risk somewhat.', 'Returns are drawn independently each year; no mean reversion or sequence modelling.'],
  }),

  // ---------------------------------------------------------------- CAREER
  rule({
    id: 'career.wgi',
    category: 'career',
    title: 'Within-grade increases',
    formula: 'Advance one step after 52 weeks at steps 1–3, 104 weeks at steps 4–6, 156 weeks at steps 7–9; step 10 is the top',
    plainEnglish:
      'A GS employee moves up a step after a fixed waiting period at acceptable performance, which is what carries a salary up the grade over a career.',
    source: { name: 'OPM — within-grade increases fact sheet', url: 'https://www.opm.gov/policy-data-oversight/pay-leave/pay-administration/fact-sheets/within-grade-increases/' },
    statute: '5 U.S.C. 5335; 5 CFR 531.405',
    verifiedAgainst: 'OPM fact sheet waiting periods',
    inputs: ['career.grade', 'career.step', 'currentAge', 'separationAge'],
    caveats: ['Modelled on an annual grid; quality step increases and denied WGIs are not modelled.'],
  }),
  rule({
    id: 'career.promotion',
    category: 'career',
    title: 'Promotion two-step rule',
    formula: 'On promotion, take the rate two steps above the current step in the old grade; place at the lowest step of the new grade whose rate meets or exceeds it. Salary = min(round(base × (1 + locality %)), Executive Schedule Level IV)',
    plainEnglish:
      'A promotion places you at the first step of the new grade that pays at least two steps more than you make now. Locality pay is then applied and capped at EX-IV.',
    source: { name: '5 CFR 531.214 — setting pay on promotion', url: 'https://www.ecfr.gov/current/title-5/chapter-I/subchapter-B/part-531/subpart-B/section-531.214' },
    statute: '5 U.S.C. 5334(b); 5 CFR 531.214',
    verifiedAgainst: 'eCFR 531.214; OPM 2026 salary tables (all 8,700 locality cells reproduced)',
    inputs: ['career.promotions', 'career.localityCode', 'career.annualRaisePercent'],
    caveats: ['The steps 9–10 refinement (adding two within-grade amounts beyond step 10) is not modelled.', 'Locality percentages are held fixed; the January raise applies to base pay only.'],
  }),

  // -------------------------------------------------------------- Military
  rule({
    id: 'military.creditability',
    category: 'military',
    title: 'Which military service FERS can credit',
    formula:
      'Creditable: active duty, active duty for training, and academy cadet or midshipman time, under honorable conditions. Not creditable: inactive-duty training (drill), state active duty. Full-time National Guard duty under 32 U.S.C. 316, 502, 503, 504 or 505 is creditable only when it interrupted federal civilian service followed by USERRA reemployment. Service after 1956 needs a deposit; service before 1957 does not.',
    plainEnglish:
      'Active-duty time served under honorable conditions can count toward your FERS retirement once the deposit is paid. Weekend drills and state duty never count. Full-time Guard duty counts only in the narrow case where you left a federal job for it and came back under reemployment rights. FireFed classifies each period from the facts you enter; your agency and OPM make the determination.',
    source: { name: 'OPM — creditable service (FERS)', url: OPM_CREDITABLE_SERVICE },
    statute: '5 U.S.C. 8411(c); CSRS/FERS Handbook ch. 22',
    verifiedAgainst: 'OPM creditable service page and Handbook chapter 22 sections 22A1.1-2 and 22A4; src/lib/military/servicePeriods.js classifyServicePeriodForFers',
    inputs: ['military.servicePeriods[].dutyStatus', 'military.servicePeriods[].characterStatus', 'military.servicePeriods[].authoritySection', 'military.servicePeriods[].interruptedFederalService'],
    caveats: [
      'Character of service, order authority, and the USERRA interruption are taken from the user; none is inferred from dates or branch.',
      'ROTC field-training periods after 1964 can be creditable in narrow cases; that rule is not implemented and the period is held for an official determination.',
      'Whether military retired pay must be waived to credit the service is a separate rule handled with the retired-pay streams.',
    ],
  }),
  rule({
    id: 'military.service_duration',
    category: 'military',
    title: 'How military service is totalled',
    formula:
      'Each period = (end date + 1 day) − start date in years, months and days with 30-day months; periods are summed and 30 days carry into a month, 12 months into a year. Periods are split at 1 January for year-specific deposit rates and earnings.',
    plainEnglish:
      'OPM adds up service the way it appears on your SF 50: whole years, months and days, treating every month as 30 days. FireFed does the same so the total matches what your agency shows, and separately keeps the exact calendar days in each year for the deposit.',
    source: { name: 'OPM — CSRS/FERS Handbook ch. 50, computation of service', url: OPM_HANDBOOK_CH50 },
    statute: 'CSRS/FERS Handbook ch. 50 section 50A2.1-1',
    verifiedAgainst: 'Handbook chapter 50 30-day-month convention; src/lib/military/servicePeriods.js opmDuration and sumOpmDurations',
    inputs: ['military.servicePeriods[].startDate', 'military.servicePeriods[].endDate'],
    caveats: [
      'Two periods that overlap are excluded from every total until the overlap is resolved or one is marked a sub-period of the other.',
      'A legacy year count entered before dates were collected is displayed but not credited.',
    ],
  }),
  rule({
    id: 'military.fers_credit',
    category: 'military',
    title: 'What credited military service does inside FERS',
    formula:
      'Eligibility service = civilian service + credited military service. Computation service = eligibility service + unused sick leave. Five-year minimum: civilian service only. High-3: unchanged. Supplement numerator: civilian service only. Special-provision covered minimum: civilian covered service only. 1.1% at 62: 20 years of computation service.',
    plainEnglish:
      'Once the deposit is paid, your military years count toward when you can retire and toward the size of the annuity, and they can help you reach the 20 years that earn 1.1% at 62. They never count toward the five civilian years you need to retire at all, never raise your high-3, and are left out of the Special Retirement Supplement, which is prorated on civilian service alone.',
    source: { name: 'OPM — FERS types of retirement and the annuity supplement', url: OPM_FERS_TYPES },
    statute: '5 U.S.C. 8410, 8411(c), 8415(h), 8421(a)',
    verifiedAgainst: 'OPM types-of-retirement page; CSRS/FERS Handbook ch. 51 (supplement: civilian service only); src/lib/military/fersCredit.js and the service buckets in src/lib/calculations/fers.js',
    inputs: ['military.servicePeriods', 'military.deposit.status', 'fers.yearsOfService', 'fers.monthsOfService'],
    caveats: [
      'Credit is modeled only for periods the classifier accepts and only once the deposit is recorded as paid in full; a partly paid deposit earns no credit for that period.',
      'Whether retired pay must be waived to take the credit is handled with the retired-pay streams, not here.',
      'Military service recorded for a spouse is not yet applied to a dual-fed spouse\'s figures.',
    ],
  }),
  rule({
    id: 'military.deposit_rate',
    lastVerified: '2026-09-20',
    category: 'military',
    title: 'Military service deposit: the principal',
    formula: 'Principal = Σ over calendar years of (military basic pay earned that year × rate for that year), where the rate is 3% except 3.25% for 1999 and 3.40% for 2000. USERRA interruption: the lesser of that figure and the FERS deductions that would have been withheld from the civilian pay for the same months.',
    plainEnglish:
      'The deposit is a small percentage of the basic pay you earned while serving, in the dollars of the time, not today\'s money. Allowances, bonuses and special pays are not included. If you left a federal job to serve and came back under reemployment rights, you owe the smaller of that figure and what FERS would have taken from your civilian pay.',
    source: { name: 'OPM — CSRS/FERS Handbook ch. 23, service credit payments', url: 'https://www.opm.gov/retirement-center/publications-forms/csrsfers-handbook/c023.pdf' },
    statute: '5 U.S.C. 8422(e)(1), (5)',
    verifiedAgainst: 'Handbook chapter 23 section 23A2.1-1 rate table; OPM creditable service page; src/lib/military/depositRates.js',
    inputs: ['military.servicePeriods[].earningsByYear', 'military.servicePeriods[].civilianBasicPayByYear', 'profile.hireCohort'],
    caveats: [
      'Basic pay by year comes from a DFAS estimated-earnings statement; FireFed never derives it from a rank or pay table.',
      'A year with no basic pay recorded leaves the principal incomplete and blocks the estimate for that period.',
    ],
  }),
  rule({
    id: 'military.deposit_interest',
    lastVerified: '2026-09-20',
    category: 'military',
    title: 'Military service deposit: interest',
    formula: 'Interest-accrual date (IAD) = 2 years after the first FERS-covered appointment (or USERRA reemployment). On each IAD anniversary the unpaid balance is charged a year\'s interest at OPM\'s composite rate (the prior calendar year\'s rate for the months before 1 January and the new year\'s rate after, on a 30-day-month count), compounded. Payments received before the anniversary reduce the balance charged. A deposit paid in full before its first anniversary carries no interest.',
    plainEnglish:
      'You get two interest-free years from when you first became covered by FERS. After that the unpaid balance is charged interest once a year, on the anniversary, at a blend of the two calendar-year rates Treasury set for that year. Pay it off before the first anniversary and you pay no interest at all. Each period of service counts only once its own share is fully paid.',
    source: { name: 'OPM — Benefits Administration Letters, calendar-year interest rate (e.g. BAL 24-301)', url: 'https://www.opm.gov/retirement-center/publications-forms/benefits-administration-letters/' },
    statute: '5 U.S.C. 8422(e)(3), 8334(e)',
    verifiedAgainst: '2027 rate checked 2026-12-31 (BAL 27-301); every rate 1985–2026 checked 2026-09-20: OPM reference-materials table (1985–2017), BALs 17-306, 18-306, 19-308, 20-307, 23-301, 24-301, 25-301, 26-301, and the 2020, 2022 and 2024 composite-rate attachments, which the engine reproduces (src/lib/military/__tests__/deposit.test.js)',
    inputs: ['military.deposit.firstFersCoverageDate', 'military.deposit.interestAccrualDate', 'military.deposit.payments', 'military.deposit.plannedPaymentDate'],
    caveats: [
      'When several periods are owed, payments are applied to the oldest first; an agency may record a different allocation, and its record controls.',
      'An official balance entered with its through-date replaces the computed balance from that date forward.',
      'A remittance counts on the day the agency receives it, not the postmark (BAL 24-301).',
    ],
  }),
  rule({
    id: 'military.deposit_comparison',
    category: 'military',
    title: 'Deposit comparison: the whole plan, twice',
    formula: 'Baseline = plan with nothing paid and nothing credited. Credit = plan with every creditable period credited and the deposit balance paid as a one-off outflow on the payment date. Delta = credit − baseline on every timeline row: pension, supplement, taxes, balances. Break-even = first age where cumulative after-tax delta ≥ deposit; discounted at a disclosed rate. NPV = Σ discounted after-tax delta − discounted deposit.',
    plainEnglish:
      'FireFed does not value a deposit with a one-line formula, because paying it can change the door you retire through, remove a reduction, start the supplement, or change your multiplier and your taxes. It runs your whole plan with and without the deposit and shows the difference, year by year, with the break-even and present value at a discount rate you can see.',
    source: { name: 'OPM — FERS types of retirement', url: OPM_FERS_TYPES },
    statute: '5 U.S.C. 8410–8415, 8421',
    verifiedAgainst: 'src/lib/military/depositComparison.js against resolveRetirementPlan and buildTimeline; the invariants in src/lib/military/__tests__/depositComparison.test.js',
    inputs: ['military.deposit', 'military.servicePeriods', 'profile.separationAge', 'tsp.inflationRate'],
    caveats: [
      'The comparison shows consequences. It never states whether to pay.',
      'If the deposit changes the retirement path, start age, supplement, or multiplier, the result is labelled a whole-plan comparison; an annuity-only break-even would understate it.',
    ],
  }),
  rule({
    id: 'military.income_tax_character',
    lastVerified: '2026-09-20',
    category: 'military',
    title: 'Tax character of military and VA income',
    formula:
      'Taxable wages: basic pay, drill pay, reservist differential. Taxable pension: longevity and Reserve retired pay, CRDP, SBP/RCSBP annuities. Not taxable: VA disability compensation, DIC, CRSC, BAH/BAS. Disability retired pay: as the official 1099-R classifies it, projected taxable until recorded. Each stream is its own line; none is folded into another.',
    plainEnglish:
      'Retired pay is taxed like any pension. VA compensation, CRSC and DIC are never taxed and never counted toward the tax on your Social Security. Disability retired pay can go either way, so FireFed treats it as taxable until you tell it what your 1099-R says. CRDP and CRSC are taken only from an official statement; FireFed does not work out who qualifies or which is better.',
    source: { name: 'IRS Publication 525 — taxable and nontaxable income (military and VA)', url: 'https://www.irs.gov/publications/p525' },
    statute: 'IRC 104(a)(4), 122; 38 U.S.C. 5301; 10 U.S.C. 1413a, 1414',
    verifiedAgainst: 'IRS Publication 525 and Publication 3; DFAS concurrent-receipt pages; src/lib/military/incomeStreams.js STREAM_TYPE_RULES',
    inputs: ['military.incomeStreams[].type', 'military.incomeStreams[].grossAmount', 'military.incomeStreams[].amountStatus', 'military.incomeStreams[].colaPolicy'],
    caveats: [
      'Retired-pay and VA cost-of-living adjustments both follow the scenario\'s inflation assumption for future years; both are CPI-W adjustments in law.',
      'Wage-class streams (drill pay) are added to taxable income without FICA modelling.',
      'An official amount older than eighteen months is flagged; it has almost certainly been adjusted since.',
    ],
  }),
  rule({
    id: 'military.va_estimate',
    lastVerified: '2026-12-30',
    category: 'military',
    title: 'VA compensation from the rate table',
    formula: 'Monthly = base rate for the rating and dependent set (veteran alone; with spouse; with one or two parents; with one child) + per-child add-ons for further children under 18 and children over 18 in school + the spouse aid-and-attendance add-on. Rates effective 1 December 2026.',
    plainEnglish:
      'If you know your rating and dependents but not your monthly amount, FireFed reads the current VA table so you have a planning figure. It is labelled an estimate until you enter the amount from your award letter. FireFed never estimates a rating.',
    source: { name: 'VA — veteran disability compensation rates', url: 'https://www.va.gov/disability/compensation-rates/veteran-rates/' },
    statute: '38 U.S.C. 1114, 1115',
    verifiedAgainst: 'va.gov rate tables retrieved 2026-12-30 (effective 2026-12-01); src/lib/military/vaCompensationRates.js',
    inputs: ['military.incomeStreams[].vaEstimate.rating', 'military.incomeStreams[].vaEstimate.spouse', 'military.incomeStreams[].vaEstimate.childrenUnder18', 'military.incomeStreams[].vaEstimate.parents'],
    caveats: [
      'Special monthly compensation, individual unemployability, and the veteran\'s own aid-and-attendance or housebound amounts are not modelled; enter the official amount.',
      'Ratings of 10% and 20% carry no dependent additions.',
    ],
  }),
  rule({
    id: 'tax.state_military_retired_pay',
    category: 'military',
    title: 'State tax on military retired pay',
    formula: 'State taxable military retired pay = pay − the state\'s exclusion (full, a dollar cap, or none), applied only when the state\'s rule has been verified against its revenue department for the tax year and any age condition is met. Unverified: taxed in full at the state rate and flagged.',
    plainEnglish:
      'Most states exempt military retired pay in full and a dozen exclude part of it, but the rules change often. FireFed applies a state\'s exclusion only once it has been checked against that state\'s instructions; until then the plan taxes the pay and tells you it may be overstating state tax.',
    source: { name: 'Tax Foundation — states that tax military retirement pay', url: 'https://taxfoundation.org/data/all/state/states-that-tax-military-retirement-pay/' },
    statute: 'Each state\'s revenue code',
    verifiedAgainst: 'No state verified yet; the transcribed table and its status are in src/lib/taxes/stateMilitaryRetiredPay.js and docs/MILITARY-VERIFICATION.md',
    inputs: ['taxes.state.code', 'military.incomeStreams'],
    caveats: [
      'Nine states have no income tax; those apply without verification.',
      'Income-limited exclusions (California, Vermont) are applied at the cap once verified; the income test itself is not modelled.',
      'Survivor annuities (SBP/RCSBP) are taxed as ordinary pensions at state level; whether a state extends its military exclusion to them is not yet modelled.',
    ],
  }),
  rule({
    id: 'military.retired_pay_credit',
    lastVerified: '2026-09-20',
    category: 'military',
    title: 'Military retired pay and FERS credit: the three paths',
    formula:
      'No retired pay: credit as usual once the deposit is paid. Retired pay of a type that must be waived (regular longevity, TERA, other): no credit until the waiver is elected, effective when the FERS annuity begins, and the agency determination is recorded; a hypothetical waiver comparison is offered. Chapter 1223 Reserve retired pay, or chapter 61 retired pay with an official combat or instrumentality-of-war finding: credit without a waiver once the user confirms the exception. Unknown type: no credit.',
    plainEnglish:
      'If you draw a regular military pension, the law lets you count that service toward FERS only if you give the pension up when your FERS annuity starts, and you still pay the deposit. Reserve retirees who started drawing at 60, and some disability retirees, may keep the pension and count the service. FireFed cannot tell which case you are in from the amount; you confirm the type and your agency and OPM decide. FireFed never prepares a waiver.',
    source: { name: 'OPM — military retired pay and FERS', url: 'https://www.opm.gov/retirement-center/fers-information/military-retired-pay/' },
    statute: '5 U.S.C. 8411(c)(2); 5 CFR 842.306',
    verifiedAgainst: 'OPM military retired pay page; CSRS/FERS Handbook ch. 22 §22A3; src/lib/military/retiredPayWaiver.js evaluateRetiredPayGate',
    inputs: ['military.retiredPay.receives', 'military.retiredPay.type', 'military.retiredPay.officialDeterminationStatus', 'military.retiredPay.chapter61Exception', 'military.retiredPay.waiver'],
    caveats: [
      'The waiver comparison stops retired pay and CRDP when the FERS annuity begins and credits the service; it leaves CRSC, VA compensation, SBP premiums, and healthcare as entered and says they need separate confirmation.',
      'A chapter 61 award never enters the automated waiver path; FireFed does not model waiving disability retired pay.',
      'The waiver comparison is always shown under the spec §6.7 warning and never states which scenario to choose.',
    ],
  }),
  rule({
    id: 'military.retirement_system',
    category: 'military',
    title: 'Which military retirement system applies',
    lastVerified: '2026-09-20',
    formula: 'Final Pay: entered before 8 Sep 1980. High-36: entered 8 Sep 1980 to 31 Dec 2017 with no REDUX or BRS election. REDUX/CSB: entered 1 Aug 1986 to 31 Dec 2002 and elected the Career Status Bonus. BRS: first entered on or after 1 Jan 2018, or opted in during 2018. The DIEMS suggests; the user confirms; an election is never inferred.',
    plainEnglish:
      'Your entry date narrows the system down, but two elections change it and only your record shows them. FireFed suggests a system from your entry date and asks you to confirm it before a result is labelled anything better than an estimate.',
    source: { name: 'DoD — Military Compensation, retirement', url: 'https://militarypay.defense.gov/Pay/Retirement/' },
    statute: '10 U.S.C. 1401a, 1407, 1409; Pub. L. 114-92 §631 (BRS)',
    verifiedAgainst: 'DoD retirement pages; src/lib/military/retirement/system.js',
    inputs: ['diems', 'cbsElected', 'brsOptIn', 'system', 'systemConfirmation'],
    caveats: ['A conflict between the chosen system and the dates or elections blocks the result; FireFed never switches the system itself.'],
  }),
  rule({
    id: 'military.retired_pay_formula',
    category: 'military',
    title: 'Gross military retired pay (regular longevity)',
    lastVerified: '2026-09-20',
    formula: 'Gross monthly = retired-pay base × multiplier, rounded down to the next lower dollar. Multiplier = 2.5% (Final Pay, High-36, REDUX) or 2.0% (BRS) × years of creditable service, where years = whole years + full months ÷ 12 and days are disregarded. Retirements before 1 Jan 2007 capped at 75%; later, uncapped to 100%.',
    plainEnglish:
      'Twenty years under High-36 is 50% of your highest three years of basic pay; under BRS it is 40%. Each extra month adds a twelfth of a year. The result is rounded down to the dollar, as DFAS does.',
    source: { name: 'DoD — active duty retirement', url: 'https://militarypay.defense.gov/Pay/Retirement/ActiveDuty/' },
    statute: '10 U.S.C. 1405(b), 1409(b), 1412',
    verifiedAgainst: 'Statute text; DoD active-duty retirement page; src/lib/military/retirement/multiplier.js and calculate.js',
    inputs: ['creditableService', 'system', 'retirementDate', 'gradePeriods'],
    caveats: [
      'Creditable service is the official 10 U.S.C. 1405 figure the user enters; it is never derived from enlistment and retirement dates.',
      'Under 20 years of active service is shown only as a hypothetical comparison, never as an available retirement.',
    ],
  }),
  rule({
    id: 'military.high36',
    category: 'military',
    title: 'The High-36 pay base',
    lastVerified: '2026-09-20',
    formula: 'High-36 = total basic pay for the 36 months, whether or not consecutive, in which monthly basic pay was highest, ÷ 36. Each month is priced from the pay table in force for the grade and years-of-service band that month; a grade change inside a month is split by days. Final Pay uses the rate on the day before retirement.',
    plainEnglish:
      'Your pay base is the average of your best 36 months of basic pay, built month by month from the actual tables, not your last paycheck times 36. Months FireFed cannot price from a published table make the result an estimate.',
    source: { name: 'DFAS — basic pay tables', url: 'https://www.dfas.mil/militarymembers/payentitlements/Pay-Tables/' },
    statute: '10 U.S.C. 1406, 1407; DoD FMR Vol. 7B ch. 3',
    verifiedAgainst: '2026 table read from DFAS on 2026-09-20; 2025 and 2024 derived and flagged; src/lib/military/retirement/payBase.js and payTables.js',
    inputs: ['gradePeriods', 'payEntryBaseDate', 'retirementDate', 'assumptions.basicPayGrowth'],
    caveats: [
      'Published tables held: 2026. 2025 and 2024 are derived by removing the across-the-board raise and exclude E-1 to E-4 (the April 2025 junior-enlisted raise is not a flat factor); months priced from them are estimates.',
      'Months after the latest table are projected at the basic-pay growth assumption and never labelled official.',
    ],
  }),
  rule({
    id: 'military.redux',
    category: 'military',
    title: 'REDUX / Career Status Bonus',
    lastVerified: '2026-09-20',
    formula: 'Multiplier = 2.5% × years − 1% × (30 − years) under 30 years; 2.5% × years at 30 or more. COLA = CPI less one point. At 62, retired pay is recomputed once to the full-multiplier, full-COLA amount; the minus-one COLA then resumes.',
    plainEnglish:
      'REDUX trades a $30,000 bonus at 15 years for a smaller pension and smaller raises until 62, when the pension is reset to what High-36 would have paid and the smaller raises resume. It runs only when you state that you took the bonus.',
    source: { name: 'DoD — active duty retirement (REDUX)', url: 'https://militarypay.defense.gov/Pay/Retirement/ActiveDuty/' },
    statute: '10 U.S.C. 1409(b)(2), 1410; 37 U.S.C. 354',
    verifiedAgainst: 'DoD REDUX description; src/lib/military/retirement/multiplier.js and cola.js',
    inputs: ['cbsElected', 'creditableService', 'ageAtRetirement'],
    caveats: ['The age-62 recomputation is applied in the calendar year the member turns 62 on the annual projection.'],
  }),
  rule({
    id: 'military.retired_pay_cola',
    category: 'military',
    title: 'Retired-pay cost-of-living adjustments',
    lastVerified: '2026-09-20',
    formula: 'Each 1 December retired pay rises by the CPI-W increase from third quarter to third quarter (REDUX: less one point). The first adjustment is prorated by the quarter of retirement: Q1 half, Q2 a quarter, Q3 none that year then full, Q4 three quarters of the next December. Future adjustments use the inflation assumption; published adjustments are used where supplied.',
    plainEnglish:
      'Military retired pay keeps pace with inflation through a raise every December. The first raise is partial because it counts only the months after you retired. FireFed uses your inflation assumption for the future and marks which years are assumed rather than published.',
    source: { name: 'DoD FMR Volume 7B, chapter 8 (COLA)', url: 'https://comptroller.defense.gov/Portals/45/documents/fmr/Volume_07b.pdf' },
    statute: '10 U.S.C. 1401a',
    verifiedAgainst: 'Statute for the annual adjustment; the first-year proration table is pending verification against FMR 7B ch. 8 (see docs/MILITARY-VERIFICATION.md)',
    inputs: ['retirementDate', 'assumptions.inflation', 'assumptions.publishedColas'],
    caveats: ['The first-year proration shares are marked unverified in src/lib/military/retirement/cola.js and every result carries the note.'],
  }),
  rule({
    id: 'military.reserve_points',
    category: 'military',
    title: 'Guard and Reserve retirement points, qualifying years, and equivalent service',
    lastVerified: '2026-09-20',
    formula: 'A qualifying year has at least 50 creditable points. Twenty qualifying years are required. Equivalent years of service for the multiplier = total creditable points / 360, at full precision. Per retirement year, membership points are capped at 15 and inactive-duty points (including membership) are capped at 60 (years ending before 23 Sep 1996), 75 (through 29 Oct 2000), 90 (through 29 Oct 2007), or 130 (since). Active-duty points are never capped that way. A year cannot exceed its days.',
    plainEnglish:
      'Reserve retirement counts points, not years. You need 20 "good years" of 50 or more points to retire at all, and your pension is based on all your points divided by 360. Drill and membership points have a yearly ceiling that has risen over time; active-duty days always count. Your official points statement controls, and FireFed blocks the result when your year-by-year entries do not add up to it.',
    source: { name: 'Military Compensation: Reserve retirement', url: 'https://militarypay.defense.gov/Pay/Retirement/Reserve/' },
    statute: '10 U.S.C. 12732, 12733',
    verifiedAgainst: 'Statute text for the 50-point year, the 360 divisor, and the inactive-duty ceilings by date',
    inputs: ['reserve.retirementYears[]', 'reserve.officialTotalPoints', 'reserve.officialQualifyingYears'],
    caveats: ['Point totals entered as estimates produce an estimate-only result.', 'The qualifying-year test and the equivalent-service computation are separate and are never combined.'],
  }),
  rule({
    id: 'military.reserve_retired_pay_age',
    category: 'military',
    title: 'The age Reserve retired pay begins',
    lastVerified: '2026-09-20',
    formula: 'Age 60, unless an official eligibility date is entered. Qualifying active duty on or after 28 January 2008 under the listed authorities reduces the age by three months for each aggregate of 90 days, within one fiscal year before 1 October 2014 and across fiscal years since; never below age 50. Retiree health coverage still begins at 60. Pay is computed from the pay table in force when pay begins; a Retired Reserve member keeps accruing years of service for the pay band until then, a discharged former member does not.',
    plainEnglish:
      'Reserve retired pay normally starts at 60. Certain deployments since 2008 can move it earlier in three-month steps, but never before 50, and only your service can confirm which days count. Health coverage for retirees still waits until 60. If you stay in the Retired Reserve while you wait, your pay is figured as though your years of service kept growing; if you were discharged instead, they stop.',
    source: { name: 'Military Compensation: Reserve retirement', url: 'https://militarypay.defense.gov/Pay/Retirement/Reserve/' },
    statute: '10 U.S.C. 12731(f), 1407(f)',
    verifiedAgainst: 'Statute text for the age reduction, its floor, and the aggregation dates; the former-member pay-band treatment is pending verification against DoD FMR Volume 7B',
    inputs: ['reserve.officialEligibilityDate', 'reserve.reducedAgePeriods[]', 'reserve.retiredReserveStatus', 'reserve.separationDate'],
    caveats: ['Reduced-age results built on unverified duty are estimates; the age-60 comparison is kept.', 'Whether a period qualifies depends on the order authority, which only the service can confirm.'],
  }),
  rule({
    id: 'military.tsp_coordination',
    category: 'military',
    title: 'Civilian and uniformed-services TSP: one elective-deferral limit, separate matches',
    lastVerified: '2026-09-20',
    formula: 'Shared elective deferrals = civilian employee deferrals + uniformed-services employee deferrals + other shared-plan deferrals; must not exceed the year’s 402(g) limit plus the age-based catch-up. Traditional contributions from tax-exempt combat-zone pay are outside that limit but inside the per-plan 415(c) annual-additions limit, which also counts automatic and matching contributions. FERS and BRS matching (100% of the first 3%, 50% of the next 2%, plus 1% automatic) are computed independently, per pay period.',
    plainEnglish:
      'Your own contributions to both TSP accounts share one yearly cap. Agency and service money sits on top of that under a separate, larger cap. Matching is paid pay period by pay period, so reaching the cap early in one account means later pay periods get no match. FireFed shows the usage and what the entered plan would leave unmatched; it does not tell you what to contribute.',
    source: { name: 'TSP: Annual limit on elective deferrals (fact sheet)', url: 'https://www.tsp.gov/publications/tspfs07.pdf' },
    statute: '26 U.S.C. 402(g), 414(v), 415(c); 5 U.S.C. 8432; 37 U.S.C. 211',
    verifiedAgainst: 'TSP fact sheet 07; IRS Notice 2025-67 for the 2026 amounts',
    inputs: ['military.tsp.civilian.ytdEmployeeDeferrals', 'military.tsp.uniformedServices.*', 'military.tsp.otherSharedPlanDeferrals', 'tsp.monthlyContributionPercent'],
    caveats: ['The pay-period simulation assumes level deferrals for the rest of the year.', 'Loans are not modeled.'],
  }),
  rule({
    id: 'military.brs_tsp',
    category: 'military',
    title: 'BRS service automatic and matching contributions, and vesting',
    lastVerified: '2026-09-20',
    formula: 'Service automatic 1% of basic pay begins after 60 days of service (immediately for 2018 opt-ins) and matching (100% of the first 3%, 50% of the next 2%) at the start of the 25th month; both stop after 26 years of service. Automatic contributions vest after two years of uniformed service; matching is vested at once. Civilian service does not vest a uniformed-services automatic contribution, and the reverse.',
    plainEnglish:
      'Under BRS the service adds 1% of your basic pay from about two months in and matches up to 4% more from your third year, until 26 years. The 1% is yours after two years of military service; civilian time does not count toward that. FireFed explains that contributing 5% captures the full match; it does not tell you to.',
    source: { name: 'Military Compensation: Blended Retirement System', url: 'https://militarypay.defense.gov/BlendedRetirement/' },
    statute: '37 U.S.C. 8440e; 5 U.S.C. 8432b',
    verifiedAgainst: 'DoD BRS resource page; TSP contribution-types page',
    inputs: ['military.tsp.uniformedServices.coverageSystem', 'military.tsp.uniformedServices.monthsOfService', 'military.tsp.uniformedServices.brsOptedIn', 'military.tsp.uniformedServices.employeePercent'],
    caveats: ['Legacy (High-36, REDUX) members receive no service contributions.'],
  }),
  rule({
    id: 'military.brs_continuation_pay',
    category: 'military',
    title: 'BRS continuation pay, from an official offer only',
    lastVerified: '2026-09-20',
    formula: 'Continuation pay = the service’s published multiple × monthly basic pay, paid between 8 and 12 years of service, in exchange for an additional service obligation (generally four years). The multiple varies by service, component, and year; FireFed uses only the figure on the member’s official offer.',
    plainEnglish:
      'Continuation pay is a one-time bonus your service may offer mid-career under BRS, with more years of service owed in return. There is no standard amount, so FireFed models it only from the offer you were given, and shows the obligation end date and the repayment risk.',
    source: { name: 'Military Compensation: Blended Retirement System', url: 'https://militarypay.defense.gov/BlendedRetirement/' },
    statute: '37 U.S.C. 356',
    verifiedAgainst: 'Statute text; DoD BRS resource page',
    inputs: ['military.brs.continuationPay.multiple', 'military.brs.continuationPay.monthlyBasicPay', 'military.brs.continuationPay.paymentDate', 'military.brs.continuationPay.obligationYears'],
    caveats: ['Taxable as income in the year paid; installments are shown when the offer provides them.'],
  }),
  rule({
    id: 'military.brs_lump_sum',
    category: 'military',
    title: 'BRS lump-sum election (25% or 50%)',
    lastVerified: '2026-09-20',
    formula: 'Lump sum = discounted present value, at the annual DoD lump-sum discount rate, of 25% or 50% of retired pay from the retired-pay start through the month before Social Security full retirement age. Monthly retired pay is reduced by the elected share for that period and restored in full at full retirement age. Blocked when the official rate for the year is missing or stale.',
    plainEnglish:
      'BRS lets a retiring member take part of their pension up front, with smaller monthly checks until Social Security full retirement age and the full pension after. The up-front amount depends on a discount rate DoD sets each year. FireFed shows the cash flows with and without the election; it does not call either one better.',
    source: { name: '10 U.S.C. 1415', url: 'https://www.law.cornell.edu/uscode/text/10/1415' },
    statute: '10 U.S.C. 1415',
    verifiedAgainst: 'Statute text; the COLA, timing, and rounding conventions of the DoD computation are pending verification against the DoD technical reference (see docs/MILITARY-VERIFICATION.md)',
    inputs: ['military.brs.lumpSum.electionPercent', 'military.brs.lumpSum.officialDiscountRate', 'military.brs.lumpSum.discountRateYear', 'Social Security full retirement age'],
    caveats: ['No discount rate ships with FireFed; the annual rate is entered from the DoD memorandum.', 'VA waiver and offset interactions are not modeled; the scenario is gross.'],
  }),
  rule({
    id: 'military.chapter61',
    category: 'military',
    title: 'Chapter 61 disability retirement and medical separation, from the official disposition',
    lastVerified: '2026-09-20',
    formula: 'Disability method = pay base × the official DoD disability percentage, capped at 75%; a TDRL placement before 1 January 2017 has a 50% floor. Longevity method = pay base × the system multiplier × creditable service. The member is paid the greater. Under 30% and under 20 years is a separation with severance = 2 × monthly basic pay × years of service (at least 3, or 6 if combat-related; at most 19), not retired pay.',
    plainEnglish:
      'A medical retirement is figured two ways, by the DoD percentage on your orders and by your years of service, and you get the larger. Below 30% with under 20 years the service separates you with a one-time payment instead. FireFed works only from the disposition and percentage your service issued; it does not evaluate fitness, and it does not decide whether the pay is taxable.',
    source: { name: '10 U.S.C. 1401 (computation of retired pay)', url: 'https://www.law.cornell.edu/uscode/text/10/1401' },
    statute: '10 U.S.C. 1201, 1202, 1212, 1401; Pub. L. 114-328 §521',
    verifiedAgainst: 'Statute text for the two methods, the 75% cap, the severance bounds, and the 2017 floor change',
    inputs: ['medical.disposition', 'medical.dodDisabilityPercent', 'medical.tdrlPlacementDate', 'medical.combatRelated'],
    caveats: ['The VA rating is recorded separately and never used here.', 'CRDP, CRSC, the VA waiver, and severance recoupment are official amounts, not computed.'],
  }),
  rule({
    id: 'military.tera',
    category: 'military',
    title: 'Temporary Early Retirement Authority (TERA), official approval only',
    lastVerified: '2026-09-20',
    formula: 'Retired pay = pay base × the system multiplier × years of service × (1 − 1% × years short of 20, prorated by month at 1/12 of 1%), for 15 or more and fewer than 20 years of service, only under an official TERA authority and approval.',
    plainEnglish:
      'TERA lets the service retire some members early, with the normal formula reduced by one percent for each year short of twenty. It exists only when Congress and the service open it, so FireFed calculates it only when you record the approval, and never shows it as a future option.',
    source: { name: '10 U.S.C. 1293', url: 'https://www.law.cornell.edu/uscode/text/10/1293' },
    statute: '10 U.S.C. 1293, 8323; Pub. L. 112-81 §504 and later extensions',
    verifiedAgainst: 'Statute text for the reduction; the authority windows are the service’s',
    inputs: ['tera.authorityName', 'tera.approvalDate', 'creditableService'],
    caveats: ['A TERA retiree may later add service through public or community service credit; that is not modeled.'],
  }),
  rule({
    id: 'military.sbp',
    category: 'military',
    title: 'Survivor Benefit Plan: premium, annuity, paid-up status',
    lastVerified: '2026-09-20',
    formula: 'Spouse (and spouse-and-child) coverage on an elected base of at least $300 up to full gross retired pay: premium 6.5% of the base for elections under the 1990 formula; annuity 55% of the base. Premiums end when the member is 70 and 360 monthly premiums have been paid. Other categories and RCSBP use the official premium and annuity. The SBP-DIC offset was two-thirds in 2021, one-third in 2022, and none from 1 January 2023.',
    plainEnglish:
      'SBP takes a monthly premium from retired pay and pays a surviving spouse a share of the covered amount for life. After thirty years of premiums and age 70 it is paid up. Since 2023 a survivor can receive both SBP and VA DIC in full. FireFed models the election you record and never suggests one.',
    source: { name: 'DFAS: Survivor Benefit Plan', url: 'https://www.dfas.mil/retiredmilitary/provide/sbp/' },
    statute: '10 U.S.C. 1447–1455; Pub. L. 116-92 §622',
    verifiedAgainst: 'Statute text for the 55% annuity, the paid-up rule, and the offset phase-out; the 6.5% premium and the $300 minimum are pending verification against DFAS (see docs/MILITARY-VERIFICATION.md)',
    inputs: ['military.sbp.category', 'military.sbp.electedBase', 'military.sbp.electionDate', 'military.sbp.premiumsPaidToDate', 'military.sbp.rcsbp.*'],
    caveats: ['Former-spouse, child-only, insurable-interest, and court-ordered cases are official-amount only.', 'The pre-1990 threshold formula and the child add-on are not computed.'],
  }),
  rule({
    id: 'military.gross_to_net',
    category: 'military',
    title: 'Retired pay from gross to estimated net deposit',
    lastVerified: '2026-09-20',
    formula: 'Gross retired pay − SBP/RCSBP premium − official VA waiver + official CRDP (+ CRSC paid separately) − withholding assumptions − official deductions = estimated net deposit. Never labelled DFAS net pay unless reconciled to a Retiree Account Statement.',
    plainEnglish:
      'The ledger walks from the pension formula to what would land in the bank, one labelled line at a time. The VA waiver, CRDP, CRSC, and any debts are amounts you read off your statement; withholding is an assumption you set. It is an estimate until you say it matches your statement.',
    source: { name: 'DFAS: Retiree Account Statement', url: 'https://www.dfas.mil/retiredmilitary/manage/ras/' },
    statute: '38 U.S.C. 5304, 5305; 10 U.S.C. 1414 (CRDP), 1413a (CRSC)',
    verifiedAgainst: 'The line order in spec §20.11; each adjustment is an official input',
    inputs: ['military.netPay.*', 'military.sbp'],
    caveats: ['Allotments, garnishments, and insurance are not modeled unless entered as other deductions.'],
  }),
  rule({
    id: 'healthcare.coverage_periods',
    category: 'healthcare',
    title: 'Health coverage by person and period: TRICARE, FEHB, CHAMPVA, Medicare',
    lastVerified: '2026-09-20',
    formula: 'Expected health cost per person per year = premiums for the months each coverage period is in force + expected out-of-pocket + Medicare Part B and D premiums, grown at the healthcare growth assumption. Rules: a Selected Reserve member eligible for FEHB cannot buy TRICARE Reserve Select until 1 January 2030; the same restriction applies to TRICARE Retired Reserve; TRICARE For Life requires Medicare Parts A and B; a person eligible for TRICARE cannot receive CHAMPVA; TAMP lasts 180 days; CHCBP lasts 18 months (members) or 36 months (others).',
    plainEnglish:
      'Each person in the household can have different coverage in the same month, and it can change over time. FireFed adds up the cost of the coverage you confirm for each person. When a combination breaks a current rule, it stops and says so rather than picking a plan for you. It never declares anyone eligible.',
    source: { name: 'TRICARE: Eligibility', url: 'https://tricare.mil/Plans/Eligibility' },
    statute: '10 U.S.C. 1076d, 1076e, 1086(d), 1145; 38 U.S.C. 1781; Pub. L. 116-92 §701',
    verifiedAgainst: 'Statute text for each rule; TRICARE plan pages. The premium table holds the 2027 published amounts',
    inputs: ['military.coverage[]', 'healthcare.premiumGrowthPercent', 'household.spouse.isFederal'],
    caveats: ['Costs are compared, not ranked; geographic and network limits are not modeled.', 'VA health care is an out-of-pocket entry, not a plan FireFed declares adequate.'],
  }),
  rule({
    id: 'military.deposit_required',
    category: 'military',
    title: 'Post-1956 military service needs a deposit',
    formula: 'Service on or after 1 January 1957 is credited only when the military service deposit for that period is paid in full before separation from federal civilian service. Service before 1957 is credited without a deposit.',
    plainEnglish:
      'Almost all military service today is after 1956, so it counts toward FERS only if you pay the deposit for it, and you have to finish paying before you leave federal service. Each period is all or nothing: a partly paid period earns no credit.',
    source: { name: 'OPM — CSRS/FERS Handbook ch. 22, military service', url: OPM_HANDBOOK_CH22 },
    statute: '5 U.S.C. 8411(c)(1)(B), 8422(e)',
    verifiedAgainst: 'Handbook chapter 22 section 22A4.1-1; OPM creditable service page',
    inputs: ['military.servicePeriods[].startDate', 'military.deposit.status'],
    caveats: [
      'The deposit rate by service year and the interest computation are the deposit rule, added with the deposit engine.',
      'Whether a specific period is fully paid is the agency\'s record; FireFed models what the user enters.',
    ],
  }),
];

export const RULES = Object.freeze(Object.fromEntries(RULE_LIST.map((r) => [r.id, r])));

export function getRule(id) {
  return RULES[id] ?? null;
}

export function listRules() {
  return RULE_LIST.slice();
}

/** Rules grouped by category, in RULE_CATEGORIES order. */
export function listRulesByCategory() {
  return Object.keys(RULE_CATEGORIES).map((category) => ({
    category,
    label: RULE_CATEGORIES[category],
    rules: RULE_LIST.filter((r) => r.category === category),
  }));
}
