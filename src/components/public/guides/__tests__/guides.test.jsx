import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import GuidePage from '../GuidePage';
import GuidesIndex from '../GuidesIndex';
import { GUIDES } from '../content';
import { PUBLIC_PAGES } from '../../../../lib/seo/pages';
import { calculateFersResults } from '../../../../lib/calculations/fers';
import { calculateSrs, getSrsEarningsTestExemptAmount } from '../../../../lib/calculations/srs';

const usd = (n) => `$${Math.round(n).toLocaleString('en-US')}`;

/** The public FERS calculator's own call, with a $100,000 high-3. */
const pension = (currentAge, retirementAge, yearsOfService, unusedSickLeaveHours = 0) =>
  calculateFersResults({
    yearsOfService,
    monthsOfService: 0,
    high3Salary: 100000,
    currentAge,
    retirementAge,
    showComparison: false,
    includeFutureService: true,
    unusedSickLeaveHours,
  }).stayFed;

const supplement = (retirementAge, years, annualEarnedIncome = 0) =>
  calculateSrs({ retirementAge, creditableYearsOfService: years, socialSecurityAt62Monthly: 2000, annualEarnedIncome, year: 2027 });

function renderGuide(slug) {
  const { container } = render(
    <MemoryRouter initialEntries={[`/guides/${slug}`]}>
      <Routes>
        <Route path="/guides/:slug" element={<GuidePage />} />
        <Route path="/guides" element={<GuidesIndex />} />
      </Routes>
    </MemoryRouter>
  );
  return container.textContent;
}

describe('guides', () => {
  it('has a search listing for every guide, and a guide for every listing', () => {
    const listed = PUBLIC_PAGES.map((p) => p.path).filter((p) => p.startsWith('/guides/'));
    expect(listed.sort()).toEqual(Object.keys(GUIDES).map((s) => `/guides/${s}`).sort());
  });

  it.each(Object.entries(GUIDES))('%s leads to a public calculator and renders no stray markup', (slug, guide) => {
    const text = renderGuide(slug);
    expect(PUBLIC_PAGES.map((p) => p.path)).toContain(guide.calculator.path);
    expect(screen.getByRole('link', { name: guide.calculator.label })).toHaveAttribute('href', guide.calculator.path);
    expect(text).not.toMatch(/\*\*|\]\(/);
    // Product voice: FireFed projects, it does not advise.
    expect(text).not.toMatch(/\bshould\b|\brecommend|\bbest\b|!/i);
  });

  it('sends an unknown guide to the list', () => {
    expect(renderGuide('constructor')).toContain('Federal retirement guides');
  });

  it('29 or 30 years: the figures are the calculator’s', () => {
    const text = renderGuide('retire-at-57-with-29-years');
    const at29 = pension(57, 57, 29).annualPension;
    const at30 = pension(57, 57, 30).annualPension;
    const postponed = pension(60, 60, 29).annualPension;
    expect(pension(57, 58, 29).annualPension).toBe(at30);
    expect(pension(57, 57, 29, 2087).eligibilityMessage).toContain('MRA+10');
    expect(supplement(57, 29).isEligible).toBe(false);
    expect(supplement(58, 30).isEligible).toBe(true);
    for (const n of [at29, at30, at30 - at29, postponed, postponed - at29, at29 * 3]) expect(text).toContain(usd(n));
    expect((at29 * 3) / (postponed - at29)).toBe(9);
  });

  it('earnings limit: the figures are the calculator’s', () => {
    const text = renderGuide('fers-supplement-earnings-limit-2027');
    const limit = getSrsEarningsTestExemptAmount(2027);
    const working = supplement(57, 30, 40000);
    expect(text).toContain(`${usd(limit)} from work in 2027`);
    expect(text).toContain(`${usd(getSrsEarningsTestExemptAmount(2026))} in 2026`);
    for (const n of [working.monthlyBeforeEarningsTest, working.annualBeforeEarningsTest, working.earningsTest.excessEarnings, working.earningsTest.withheld, working.annualAfterEarningsTest]) {
      expect(text).toContain(usd(n));
    }
    const zeroAt = limit + 2 * working.annualBeforeEarningsTest;
    expect(text).toContain(`${usd(zeroAt)} or more`);
    expect(supplement(57, 30, zeroAt).annualAfterEarningsTest).toBe(0);
    expect(supplement(57, 30, zeroAt - 2).annualAfterEarningsTest).toBeGreaterThan(0);
  });

  it('61 or 62: the figures are the calculator’s', () => {
    const text = renderGuide('fers-retire-at-61-or-62');
    const at61 = pension(61, 61, 25).annualPension;
    const at62 = pension(61, 62, 25).annualPension;
    const srs = supplement(61, 25);
    expect(pension(62, 62, 19, 2087).annualPension).toBeCloseTo(pension(62, 62, 20).annualPension, 6);
    for (const n of [at61, at62, at62 - at61, pension(62, 62, 19).annualPension, pension(62, 62, 20).annualPension, srs.monthlyBeforeEarningsTest, srs.annualBeforeEarningsTest, at61 + srs.annualBeforeEarningsTest]) {
      expect(text).toContain(usd(n));
    }
  });
});
