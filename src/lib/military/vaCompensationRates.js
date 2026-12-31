/**
 * VA disability compensation and DIC rate tables, for the table-assisted
 * estimate a user may ask for when they do not have an award letter to hand.
 *
 * The official award always controls. This table exists so a veteran who
 * knows their rating and dependents can see a planning figure, labelled an
 * estimate, until they enter the amount from their letter. It says nothing
 * about what rating anyone should have; FireFed does not estimate ratings,
 * conditions, effective dates, or claims.
 *
 * Rates effective 1 December 2026 (the 2027 COLA), transcribed from va.gov on
 * 2026-12-30:
 *   https://www.va.gov/disability/compensation-rates/veteran-rates/
 *   https://www.va.gov/family-and-caregiver-benefits/survivor-compensation/dependency-indemnity-compensation/survivor-rates/
 *
 * Special monthly compensation, individual unemployability, and the
 * housebound and aid-and-attendance amounts for the veteran are not modelled;
 * a user with those enters the official amount.
 */

export const VA_RATES_EFFECTIVE_DATE = '2026-12-01';
export const VA_RATES_SOURCE = 'https://www.va.gov/disability/compensation-rates/veteran-rates/';

/** 10% and 20%: no dependent additions. */
const LOW_RATINGS = Object.freeze({ 10: 186.92, 20: 369.5 });

/**
 * Monthly base by rating for each dependent configuration. Keys are
 * `${spouse ? 's' : ''}${parents}p${child ? 'c' : ''}`: for example 's1pc' is
 * spouse, one parent, and one child. The table carries at most one child; more
 * children and children in school are add-ons.
 */
const BASE = Object.freeze({
  30: Object.freeze({ '0p': 572.36, s0p: 640.36, s1p: 694.36, s2p: 748.36, '1p': 626.36, '2p': 680.36, '0pc': 617.36, s0pc: 690.36, s1pc: 744.36, s2pc: 798.36, '1pc': 671.36, '2pc': 725.36 }),
  40: Object.freeze({ '0p': 824.49, s0p: 915.49, s1p: 988.49, s2p: 1061.49, '1p': 897.49, '2p': 970.49, '0pc': 884.49, s0pc: 981.49, s1pc: 1054.49, s2pc: 1127.49, '1pc': 957.49, '2pc': 1030.49 }),
  50: Object.freeze({ '0p': 1173.68, s0p: 1286.68, s1p: 1377.68, s2p: 1468.68, '1p': 1264.68, '2p': 1355.68, '0pc': 1249.68, s0pc: 1370.68, s1pc: 1461.68, s2pc: 1552.68, '1pc': 1340.68, '2pc': 1431.68 }),
  60: Object.freeze({ '0p': 1486.68, s0p: 1622.68, s1p: 1731.68, s2p: 1840.68, '1p': 1595.68, '2p': 1704.68, '0pc': 1577.68, s0pc: 1722.68, s1pc: 1831.68, s2pc: 1940.68, '1pc': 1686.68, '2pc': 1795.68 }),
  70: Object.freeze({ '0p': 1873.55, s0p: 2032.55, s1p: 2159.55, s2p: 2286.55, '1p': 2000.55, '2p': 2127.55, '0pc': 1979.55, s0pc: 2148.55, s1pc: 2275.55, s2pc: 2402.55, '1pc': 2106.55, '2pc': 2233.55 }),
  80: Object.freeze({ '0p': 2177.83, s0p: 2359.83, s1p: 2505.83, s2p: 2651.83, '1p': 2323.83, '2p': 2469.83, '0pc': 2298.83, s0pc: 2492.83, s1pc: 2638.83, s2pc: 2784.83, '1pc': 2444.83, '2pc': 2590.83 }),
  90: Object.freeze({ '0p': 2447.34, s0p: 2651.34, s1p: 2815.34, s2p: 2979.34, '1p': 2611.34, '2p': 2775.34, '0pc': 2583.34, s0pc: 2801.34, s1pc: 2965.34, s2pc: 3129.34, '1pc': 2747.34, '2pc': 2911.34 }),
  100: Object.freeze({ '0p': 4080.37, s0p: 4307.87, s1p: 4490.45, s2p: 4673.03, '1p': 4262.95, '2p': 4445.53, '0pc': 4232.51, s0pc: 4474.47, s1pc: 4657.05, s2pc: 4839.63, '1pc': 4415.09, '2pc': 4597.67 }),
});

/** Monthly add-ons by rating: each additional child under 18, each child over 18 in school, spouse aid and attendance. */
const ADD_ONS = Object.freeze({
  30: Object.freeze({ childUnder18: 33, childInSchool: 109, spouseAidAttendance: 62 }),
  40: Object.freeze({ childUnder18: 45, childInSchool: 146, spouseAidAttendance: 83 }),
  50: Object.freeze({ childUnder18: 56, childInSchool: 182, spouseAidAttendance: 105 }),
  60: Object.freeze({ childUnder18: 67, childInSchool: 219, spouseAidAttendance: 125 }),
  70: Object.freeze({ childUnder18: 79, childInSchool: 255, spouseAidAttendance: 146 }),
  80: Object.freeze({ childUnder18: 90, childInSchool: 292, spouseAidAttendance: 166 }),
  90: Object.freeze({ childUnder18: 101, childInSchool: 328, spouseAidAttendance: 188 }),
  100: Object.freeze({ childUnder18: 113.04, childInSchool: 365.14, spouseAidAttendance: 208.66 }),
});

export const VA_RATINGS = Object.freeze([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);

const int = (v) => Math.max(0, Math.floor(Number(v) || 0));

/**
 * Monthly compensation for a rating and dependent set. Returns null for a
 * rating that is not a multiple of ten between 10 and 100.
 *
 *   rating               10..100 in tens
 *   spouse               boolean
 *   childrenUnder18      count
 *   childrenInSchool     count of children over 18 in a qualifying program
 *   parents              0, 1 or 2 dependent parents
 *   spouseAidAttendance  boolean
 */
export function estimateVaCompensation({
  rating,
  spouse = false,
  childrenUnder18 = 0,
  childrenInSchool = 0,
  parents = 0,
  spouseAidAttendance = false,
} = {}) {
  const r = Number(rating);
  if (!VA_RATINGS.includes(r)) return null;

  const under18 = int(childrenUnder18);
  const inSchool = int(childrenInSchool);
  const p = Math.min(2, int(parents));
  const components = [];

  if (r <= 20) {
    const base = LOW_RATINGS[r];
    components.push({ label: `${r}% rate`, monthly: base });
    return finish(r, base, components, { dependentsIgnored: spouse || under18 > 0 || inSchool > 0 || p > 0 });
  }

  // The table's "with 1 child" column counts one child of either kind; the
  // rest are add-ons at the per-child rate for their kind.
  const totalChildren = under18 + inSchool;
  const hasChild = totalChildren > 0;
  const key = `${spouse ? 's' : ''}${p}p${hasChild ? 'c' : ''}`;
  const base = BASE[r][key];
  components.push({ label: describe({ spouse, parents: p, hasChild }), monthly: base });

  let monthly = base;
  const addOn = ADD_ONS[r];
  // One child is in the base. Extra children under 18 and every child in
  // school beyond the one counted are add-ons; a school child counted in the
  // base is priced at the base, so we take the under-18 child in the base
  // first when both kinds exist.
  let extraUnder18 = under18;
  let extraInSchool = inSchool;
  if (hasChild) {
    if (extraUnder18 > 0) extraUnder18 -= 1;
    else extraInSchool -= 1;
  }
  if (extraUnder18 > 0) {
    const amt = extraUnder18 * addOn.childUnder18;
    components.push({ label: `${extraUnder18} additional child${extraUnder18 === 1 ? '' : 'ren'} under 18`, monthly: amt });
    monthly += amt;
  }
  if (extraInSchool > 0) {
    const amt = extraInSchool * addOn.childInSchool;
    components.push({ label: `${extraInSchool} child${extraInSchool === 1 ? '' : 'ren'} over 18 in school`, monthly: amt });
    monthly += amt;
  }
  if (spouse && spouseAidAttendance) {
    components.push({ label: 'Spouse aid and attendance', monthly: addOn.spouseAidAttendance });
    monthly += addOn.spouseAidAttendance;
  }
  return finish(r, monthly, components, { dependentsIgnored: false });
}

function describe({ spouse, parents, hasChild }) {
  const parts = ['Veteran'];
  if (spouse) parts.push('spouse');
  if (parents === 1) parts.push('1 parent');
  if (parents === 2) parts.push('2 parents');
  if (hasChild) parts.push('1 child');
  return parts.length === 1 ? 'Veteran alone' : parts.join(' + ');
}

function finish(rating, monthly, components, extra) {
  const rounded = Math.round(monthly * 100) / 100;
  return {
    rating,
    monthly: rounded,
    annual: Math.round(rounded * 12 * 100) / 100,
    effectiveDate: VA_RATES_EFFECTIVE_DATE,
    source: VA_RATES_SOURCE,
    components,
    ...extra,
  };
}

// ------------------------------------------------------------------- DIC

export const DIC_RATES = Object.freeze({
  effectiveDate: VA_RATES_EFFECTIVE_DATE,
  source: 'https://www.va.gov/family-and-caregiver-benefits/survivor-compensation/dependency-indemnity-compensation/survivor-rates/',
  survivingSpouseBasic: 1760.53,
  eightYearProvision: 373.84,
  aidAndAttendance: 436.15,
  housebound: 204.31,
  eachChildUnder18: 436.15,
  /** Paid for the first two years after the veteran's death when there is a child under 18. */
  transitionalBenefit: 371,
});

/** Monthly DIC for a surviving spouse from the current table. Eligibility is VA's determination. */
export function estimateDic({ eightYearProvision = false, aidAndAttendance = false, housebound = false, childrenUnder18 = 0, transitional = false } = {}) {
  const components = [{ label: 'Surviving spouse basic rate', monthly: DIC_RATES.survivingSpouseBasic }];
  let monthly = DIC_RATES.survivingSpouseBasic;
  if (eightYearProvision) { components.push({ label: '8-year provision', monthly: DIC_RATES.eightYearProvision }); monthly += DIC_RATES.eightYearProvision; }
  if (aidAndAttendance) { components.push({ label: 'Aid and attendance', monthly: DIC_RATES.aidAndAttendance }); monthly += DIC_RATES.aidAndAttendance; }
  else if (housebound) { components.push({ label: 'Housebound', monthly: DIC_RATES.housebound }); monthly += DIC_RATES.housebound; }
  const kids = int(childrenUnder18);
  if (kids > 0) { const amt = kids * DIC_RATES.eachChildUnder18; components.push({ label: `${kids} child${kids === 1 ? '' : 'ren'} under 18`, monthly: amt }); monthly += amt; }
  if (transitional && kids > 0) { components.push({ label: 'Transitional benefit (first 2 years)', monthly: DIC_RATES.transitionalBenefit }); monthly += DIC_RATES.transitionalBenefit; }
  const rounded = Math.round(monthly * 100) / 100;
  return { monthly: rounded, annual: Math.round(rounded * 12 * 100) / 100, effectiveDate: DIC_RATES.effectiveDate, source: DIC_RATES.source, components };
}
