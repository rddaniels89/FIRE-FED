/**
 * The text of each guide, by slug. Titles and descriptions for search live in
 * src/lib/seo/pages.js; the two lists are checked against each other in tests.
 *
 * Every figure is also computed by the calculators in
 * __tests__/guides.test.jsx, so a rule or yearly change that moves a number
 * fails there until the text is updated.
 *
 * Blocks: a string is a paragraph; { h } a heading; { list }, { steps } and
 * { table } what they say. Text may contain [label](/path or https://...).
 */

const OPM_TYPES = 'https://www.opm.gov/retirement-center/fers-information/types-of-retirement/';
const OPM_COMPUTATION = 'https://www.opm.gov/retirement-center/fers-information/computation/';
const OPM_ELIGIBILITY = 'https://www.opm.gov/retirement-center/fers-information/eligibility/';
const OPM_SUPPLEMENT = 'https://www.opm.gov/retirement-center/fers-information/types-of-retirement/tabs/annuity-supplement/';

const FERS_CALCULATOR = { path: '/calculators/fers-pension', id: 'fers_calculator', label: 'Open the free FERS calculator' };
const SRS_CALCULATOR = { path: '/calculators/special-retirement-supplement', id: 'srs_calculator', label: 'Open the free supplement calculator' };

export const GUIDES = {
  'retire-at-57-with-29-years': {
    heading: 'Retiring at 57 with 29 years of federal service instead of 30',
    checked: 'December 31, 2026',
    calculator: FERS_CALCULATOR,
    blocks: [
      'With a $100,000 high-3, a FERS employee who retires at 57 with 30 years of service has a pension of $30,000 a year. With 29 years, it is $21,750. One year of service separates them, and the gap is $8,250 a year for life.',
      { h: 'Why one year changes so much' },
      'The two dates fall under different rules. For anyone born in 1970 or later, 57 is the minimum retirement age, or MRA. For people born from 1953 to 1969 it is between 56 and 56 years 10 months.',
      { list: [
        '**MRA with 30 years** is an immediate pension with no age reduction: 1% of the high-3 for each year, or 30%.',
        '**MRA with 10 to 29 years** is called MRA+10. The pension is also 1% a year, but it is cut by 5% for each year the retiree is under 62. At 57 that is 25%, and the cut does not end at 62.',
      ] },
      { table: {
        head: ['Retiring at 57', '29 years', '30 years'],
        rows: [
          ['Pension before any reduction', '$29,000', '$30,000'],
          ['Age reduction', '25%', 'None'],
          ['Pension each year', '$21,750', '$30,000'],
          ['Special Retirement Supplement until 62', 'Not payable', 'Payable'],
        ],
      } },
      'Of the $8,250 gap, the missing year of service accounts for $1,000. The age reduction accounts for the other $7,250.',
      { h: 'The three choices at 29 years' },
      { steps: [
        '**Retire now under MRA+10.** $21,750 a year from 57, with no supplement.',
        '**Work one more year.** At 58 with 30 years, the pension is $30,000 with no reduction, and the supplement is payable until 62.',
        '**Leave now and postpone the pension to 60.** With at least 20 years of service, the reduction disappears for a pension that starts at 60, so it pays the full $29,000. That gives up three years of payments, or $65,250. The larger pension makes that up in nine years, at about 69. There is no supplement on this path.',
      ] },
      { h: 'Health insurance on the third path' },
      'FEHB coverage stops when someone leaves and postpones the pension. Temporary coverage is available for up to 18 months at the full premium plus 2%. FEHB can resume when the pension starts for a retiree who meets the usual requirement: enrolled for the five years of service before leaving, or since the first chance to enroll.',
      { h: 'What does not count as the 30th year' },
      'Unused sick leave adds to the size of a pension, but it cannot make someone eligible for one. An employee with 29 years of service and a year of sick leave still retires under MRA+10. An agency HR office can confirm the service date used for retirement, which can differ from the leave date on a pay statement.',
      { h: 'Run both dates' },
      'In the calculator, enter 57 for both ages and 29 years of service. Then change the planned retirement age to 58. It adds the extra year for you.',
    ],
    notes: 'The examples are before taxes, insurance premiums and any survivor election, and they leave out cost-of-living adjustments and pay raises. Law enforcement officers, firefighters and air traffic controllers retire under different rules.',
    sources: [
      ['OPM: eligibility and minimum retirement age', OPM_ELIGIBILITY],
      ['OPM: how the pension is computed', OPM_COMPUTATION],
      ['OPM: types of retirement, including MRA+10', OPM_TYPES],
      ['OPM: postponing an MRA+10 pension', 'https://opm.gov/faq/retire/What-happens-if-I-postpone-the-Minimum-Retirement-Age-MRA.ashx'],
      ['OPM: keeping FEHB as a retiree', 'https://www.opm.gov/healthcare-insurance/healthcare/reference-materials/reference/annuitants/'],
    ],
  },

  'fers-supplement-earnings-limit-2027': {
    heading: 'Working after federal retirement: the FERS supplement earnings limit for 2027',
    checked: 'December 31, 2026',
    calculator: SRS_CALCULATOR,
    blocks: [
      'A federal retiree can earn $25,560 from work in 2027 without losing any of the FERS Special Retirement Supplement. Above that, the supplement is cut by $1 for every $2 earned. The pension itself is not touched.',
      { h: 'What the supplement pays' },
      'The supplement stands in for Social Security until 62. OPM’s shorthand is the Social Security benefit estimated for age 62, times years of FERS service, divided by 40. Someone with a $2,000 estimate and 30 years has a supplement of about $1,500 a month, or $18,000 a year.',
      'It goes to people who retire before 62 on an immediate, unreduced pension: at the minimum retirement age with 30 years, or at 60 with 20. Someone who takes an early-out or is separated involuntarily can receive it once they reach their minimum retirement age. It is not paid on MRA+10, deferred or disability retirements.',
      { h: 'How much a job takes away' },
      'These figures use that same $18,000 supplement and the 2027 limit.',
      { table: {
        head: ['Earned in 2027', 'Supplement lost', 'Supplement left for the year'],
        rows: [
          ['$25,560 or less', '$0', '$18,000'],
          ['$40,000', '$7,220', '$10,780'],
          ['$61,560 or more', '$18,000', '$0'],
        ],
      } },
      'At $40,000, earnings are $14,440 over the limit, and half of that is $7,220.',
      { h: 'The cut arrives the following year' },
      'OPM asks supplement recipients about their earnings after the year ends. The reduction then takes effect on July 1, so 2027 earnings change the payments from July 2028.',
      { h: 'What counts as earnings' },
      { list: [
        '**Counts:** wages from any job, and net income from self-employment.',
        '**Does not count:** the FERS pension, TSP withdrawals, interest, dividends and capital gains.',
        '**Does not count:** pay earned before the supplement began, and the payment for unused annual leave at retirement.',
      ] },
      { h: 'Who the limit does not reach yet' },
      'Law enforcement officers, firefighters and air traffic controllers who retire under their special rules are exempt until they reach their minimum retirement age, which is 57 for anyone born in 1970 or later.',
      { h: 'When it ends' },
      'The supplement usually stops at the end of the month a retiree turns 62, whether or not they claim Social Security. For a birthday on the 1st or 2nd of a month, it can stop one month sooner. Congress considered ending it for many future retirees in 2025, and that change did not become law.',
      { h: 'Run your own numbers' },
      'The calculator needs a year of birth, retirement age, years of service, a Social Security estimate at 62, and the pay expected from work. The estimate is on a my Social Security statement at ssa.gov.',
    ],
    notes: 'OPM works out the actual supplement from a full earnings record, so its figure can differ from the shorthand. The limit is set by the Social Security Administration and changes each year. It was $24,480 in 2026.',
    sources: [
      ['SSA: earnings test exempt amounts', 'https://www.ssa.gov/oact/cola/rtea.html'],
      ['OPM: the annuity supplement', OPM_SUPPLEMENT],
      ['OPM: supplement earnings survey', 'https://www.opm.gov/support/retirement/faq/fers-annuity-supplement-survey/'],
      ['OPM: earnings report form RI 92-22 (2021 edition)', 'https://www.opm.gov/forms/pdf_fill/ri92-022_2021.pdf'],
      ['OPM: CSRS/FERS Handbook, chapter 51', 'https://www.opm.gov/retirement-center/publications-forms/csrsfers-handbook/c051.pdf'],
      ['Government Executive: 2025 proposals that were not enacted', 'https://www.govexec.com/pay-benefits/2026/09/your-federal-benefits-changed-year-heres-what-know/416199/'],
    ],
  },

  'fers-retire-at-61-or-62': {
    heading: 'Retiring from federal service at 61 or 62: how the 1.1% rule changes a FERS pension',
    checked: 'December 31, 2026',
    calculator: FERS_CALCULATOR,
    blocks: [
      'With a $100,000 high-3, a FERS employee who retires at 61 with 25 years of service has a pension of $25,000 a year. Working one more year, to 62 with 26 years, makes it $28,600. That is $3,600 more each year, for life.',
      { h: 'Where the $3,600 comes from' },
      'A FERS pension is normally 1% of the high-3 for each year of service. It becomes 1.1% for someone who is at least 62 when they leave and has at least 20 years. The higher rate applies to every year of service, not only the last one.',
      { table: {
        head: ['', 'Leave at 61', 'Leave at 62'],
        rows: [
          ['Years of service', '25', '26'],
          ['Rate for each year', '1%', '1.1%'],
          ['Pension each year', '$25,000', '$28,600'],
        ],
      } },
      'The extra year of service accounts for $1,000 of the difference. The higher rate accounts for the other $2,600.',
      { h: 'Both conditions have to be met on the day of leaving' },
      { list: [
        '**Age 62.** Someone who leaves at 61 keeps the 1% rate, even after turning 62.',
        '**20 years of service.** At 62 with 19 years, a $100,000 high-3 pays $19,000. With 20 years it pays $22,000.',
        '**Sick leave can help reach 20.** Unused sick leave cannot make someone eligible to retire, but it counts toward the 20 years for the higher rate. At 62 with 19 years and 2,087 hours of sick leave, which OPM counts as one year, the pension is also $22,000.',
      ] },
      { h: 'What leaving at 61 has in its favor' },
      'The pension starts a year sooner. At 60 or 61 with at least 20 years, there is no age reduction, and the Special Retirement Supplement is payable until 62. With a $2,000 Social Security estimate at 62 and 25 years, the supplement is about $1,250 a month. Leaving at 61 therefore brings in about $40,000 during that year: $25,000 of pension and $15,000 of supplement. Staying brings in a year’s salary instead, and then the larger pension.',
      { h: 'Run both dates' },
      'In the calculator, enter a current age of 61 and 25 years of service. Set the planned retirement age to 61, then to 62, and compare the two pensions. The multiplier line shows which rate applies.',
    ],
    notes: 'The examples are before taxes, insurance premiums and any survivor election. They keep the high-3 at $100,000 for both dates, although a raise in the final year would lift it. Earnings from work after retiring can reduce the supplement.',
    sources: [
      ['OPM: how the pension is computed', OPM_COMPUTATION],
      ['OPM: Benefits Administration Letter 18-103 (sick leave and the 1.1% rate)', 'https://www.opm.gov/retirement-center/publications-forms/benefits-administration-letters/2018/18-103.pdf'],
      ['OPM: eligibility', OPM_ELIGIBILITY],
      ['OPM: the annuity supplement', OPM_SUPPLEMENT],
    ],
  },
};
