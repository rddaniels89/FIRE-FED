import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import PlanEmptyState from './PlanEmptyState';
import { useScenario } from '../../contexts/ScenarioContext';
import { useAuth } from '../../contexts/AuthContext';
import { FEATURES, hasEntitlement } from '../../lib/entitlements';
import { buildTimeline } from '../../lib/projection/timeline';
import { findFireDate, withSeparationAge } from '../../lib/projection/fireDate';
import { oneYearDeltas, separationSweep } from '../../lib/projection/deltas';
import HowCalculated from '../HowCalculated';
import ProjectionDisclaimer from '../ProjectionDisclaimer';
import SeparationAgeSlider from './SeparationAgeSlider';
import DeltaCards from './DeltaCards';
import BridgeSection from './BridgeSection';
import IncomeSection from './IncomeSection';
import TimelineChart from './TimelineChart';
import YearByYearTable, { YEAR_BY_YEAR_PANEL_ID } from './YearByYearTable';
import DurabilitySection from './DurabilitySection';
import { fmtMoney, fmtYears } from './planFormat';
import { isFederalEmployeeKind } from '../../lib/scenarios/schema';

const MAX_SEPARATION_AGE = 75;

function Section({ id, title, lede, children }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="mb-10">
      <h2 id={`${id}-heading`} className="text-2xl font-bold navy-text mb-1">
        {title}
      </h2>
      {lede && <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">{lede}</p>}
      {children}
    </section>
  );
}


/**
 * The plan dashboard: four questions, one model.
 *
 * Everything shown here is a reading from `buildTimeline`. The slider drives a
 * preview scenario so the page repaints from a preview timeline while
 * dragging; the persisted scenario is only written on commit.
 */
export default function PlanDashboard() {
  const { currentScenario, updateCurrentScenario, isLoadingScenarios } = useScenario();
  const { entitlements } = useAuth();

  const committedAge = Number(currentScenario?.profile?.separationAge);
  const [sliderAge, setSliderAge] = useState(committedAge);
  const [mode, setMode] = useState('nominal');

  useEffect(() => {
    if (Number.isFinite(committedAge)) setSliderAge(committedAge);
  }, [committedAge]);

  const previewAge = Number.isFinite(sliderAge) ? sliderAge : committedAge;

  const viewScenario = useMemo(() => {
    if (!currentScenario) return null;
    if (previewAge === committedAge) return currentScenario;
    return withSeparationAge(currentScenario, previewAge);
  }, [currentScenario, previewAge, committedAge]);

  // A throw here would reach AppErrorBoundary and blank the whole app, so the
  // primary screen degrades to an in-page error instead.
  const { timeline, timelineError } = useMemo(() => {
    if (!viewScenario) return { timeline: null, timelineError: null };
    try {
      return { timeline: buildTimeline(viewScenario), timelineError: null };
    } catch (e) {
      console.error('Timeline failed', e);
      return { timeline: null, timelineError: e?.message || 'Unknown error' };
    }
  }, [viewScenario]);
  const fireDate = useMemo(() => {
    if (!currentScenario) return null;
    try {
      return findFireDate(currentScenario);
    } catch (e) {
      console.error('FIRE date failed', e);
      return null;
    }
  }, [currentScenario]);
  const deltas = useMemo(
    () => (viewScenario && timeline ? oneYearDeltas(viewScenario, { baseTimeline: timeline }) : null),
    [viewScenario, timeline]
  );
  const sweep = useMemo(
    () =>
      currentScenario
        ? separationSweep(currentScenario, {
            fromAge: currentScenario.profile.currentAge,
            toAge: MAX_SEPARATION_AGE,
          })
        : null,
    [currentScenario]
  );

  const deflate = useCallback(
    (value, row) => (mode === 'real' ? Number(value) / (row?.real?.deflator || 1) : Number(value)),
    [mode]
  );

  const setSeparationAge = useCallback(
    (age) => {
      setSliderAge(age);
      updateCurrentScenario({ profile: { separationAge: age } });
    },
    [updateCurrentScenario]
  );

  const toggleStrategy = useCallback(
    (key, enabled) => updateCurrentScenario({ strategies: { [key]: { enabled } } }),
    [updateCurrentScenario]
  );

  if (!currentScenario || !timeline) {
    return (
      <PlanEmptyState title="My Plan" loading={Boolean(isLoadingScenarios)} error={currentScenario ? timelineError : null} />
    );
  }

  const { plan, summary, rows } = timeline;
  const profile = currentScenario.profile;
  const canStrategies = hasEntitlement(entitlements, FEATURES.BRIDGE_STRATEGIES);
  const isPreviewing = previewAge !== committedAge;
  const previewSummary = `Age ${previewAge}: ${plan.pathLabel}, annuity ${fmtMoney(
    plan.annuity.annualAtStart
  )} a year, ${summary.isSustainable ? 'sustainable to end age' : `runs short at ${summary.firstShortfallAge}`}.`;

  return (
    <div className="animate-fade-in">
      <div className="mb-8">
        <h1 className="text-3xl font-bold navy-text mb-2">My Plan</h1>
        <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
          One lifetime timeline, read four ways. Every figure is a projection under the assumptions on the{' '}
          <Link to="/plan/inputs" className="text-navy-600 dark:text-navy-300 hover:underline">
            Inputs
          </Link>{' '}
          page; nothing here is a recommendation.
        </p>
      </div>

      {!isFederalEmployeeKind(profile?.kind) ? (
        <Section id="military-first" title="Your military plan" lede="This plan has no federal job in it, so there is no FERS eligibility to find. The Military + Federal Plan page is the main view; the sections below read the same timeline.">
          <div className="card p-6" data-testid="military-first">
            <p className="text-sm text-slate-700 dark:text-slate-300 mb-4">
              Retired pay, VA income, the uniformed-services TSP, health coverage, and the gross-to-net ledger live there, with every rule and its source.
            </p>
            <Link to="/plan/military" className="btn-primary btn-sm">
              Open the Military + Federal Plan
            </Link>
          </div>
        </Section>
      ) : (
      <Section
        id="when"
        title="When could I leave?"
        lede="The earliest separation age at which the projected timeline never runs short, and what one year either way changes."
      >
        <div className="grid lg:grid-cols-5 gap-6 mb-6">
          <div className="card p-6 lg:col-span-2 flex flex-col justify-center text-center">
            <div className="text-sm uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">
              Projected sustainable separation age
            </div>
            {fireDate?.found ? (
              <>
                <div className="stat-figure mb-2 text-6xl font-semibold text-gold-600 dark:text-gold-400">
                  <HowCalculated ruleId="fire.date">{fireDate.separationAge}</HowCalculated>
                </div>
                <div className="text-sm text-slate-600 dark:text-slate-400">
                  {fireDate.yearsFromNow === 0 ? 'this year' : `${fmtYears(fireDate.yearsFromNow)} from now`} via{' '}
                  {fireDate.timeline.plan.pathLabel}
                </div>
                <p className="mt-3 text-sm text-slate-700 dark:text-slate-300">
                  This assumes the same investment return every year. Real markets vary, so a plan can pass here and
                  still fail in many market histories.{' '}
                  <a href="#durability" className="underline underline-offset-2 font-medium">See how durable it is</a>
                </p>
              </>
            ) : (
              <>
                <div className="text-2xl font-bold text-slate-700 dark:text-slate-300 mb-2">
                  <HowCalculated ruleId="fire.date">Not found before {MAX_SEPARATION_AGE}</HowCalculated>
                </div>
                <div className="text-sm text-slate-600 dark:text-slate-400">
                  No separation age up to {MAX_SEPARATION_AGE} keeps the projection funded to the end age under these
                  assumptions.
                </div>
              </>
            )}
            <ProjectionDisclaimer compact className="mt-3" />
          </div>

          <div className="card p-6 lg:col-span-3">
            <SeparationAgeSlider
              currentAge={profile.currentAge}
              maxAge={MAX_SEPARATION_AGE}
              committedAge={committedAge}
              value={previewAge}
              onPreview={setSliderAge}
              onCommit={setSeparationAge}
              sweep={sweep}
              fireAge={fireDate?.separationAge ?? null}
            />
            <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Path</div>
                <div className="font-medium text-slate-800 dark:text-slate-200">{plan.pathLabel}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Pension at start</div>
                <div className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                  <HowCalculated ruleId="fers.annuity">{fmtMoney(plan.annuity.annualAtStart)}/yr</HowCalculated>
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Sustainable</div>
                <div className={`font-medium ${summary.isSustainable ? 'text-green-700 dark:text-green-300' : 'text-red-700 dark:text-red-300'}`}>
                  <HowCalculated ruleId="timeline.sustainable">
                    {summary.isSustainable ? 'Yes, to end age' : `No, short at ${summary.firstShortfallAge}`}
                  </HowCalculated>
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Lifetime taxes</div>
                <div className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                  <HowCalculated ruleId="tax.federal">{fmtMoney(summary.cumulativeTaxes, { compact: true })}</HowCalculated>
                </div>
              </div>
            </div>
            {/* Dragging the slider recomputes the whole page silently. The
                region is always mounted so the announcement lands, and the
                sentence carries the reading the four tiles above show. */}
            <div role="status" aria-live="polite" className="mt-3 min-h-[1.25rem]">
              {isPreviewing && (
                <>
                  <p className="text-xs text-gold-700 dark:text-gold-300">
                    Previewing age {previewAge}; release the slider to save it to the scenario.
                  </p>
                  <span className="sr-only">{previewSummary}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <DeltaCards deltas={deltas} onUseAge={setSeparationAge} />
      </Section>
      )}

      <Section
        id="bridge"
        title="How do I bridge the gap?"
        lede="Between separation and the first guaranteed income, spending comes from assets. This is what that costs."
      >
        <div className="card p-6">
          <BridgeSection
            timeline={timeline}
            scenario={viewScenario}
            canUseStrategies={canStrategies}
            onToggleStrategy={toggleStrategy}
          />
        </div>
      </Section>

      <Section
        id="income"
        title="What income starts later?"
        lede="The guaranteed sources, when each begins, and the ages at which the rules change."
      >
        <div className="card p-6">
          <IncomeSection timeline={timeline} deflate={deflate} />
        </div>
      </Section>

      {currentScenario.military?.connection && currentScenario.military.connection !== 'none' ? (
        <Section
          id="military"
          title="What does military service change?"
          lede="Service credit, the deposit, retired pay, and VA income on the same timeline."
        >
          <div className="card p-6" data-testid="military-teaser">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm mb-4">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Military service credited</div>
                <div className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                  <HowCalculated ruleId="military.fers_credit">
                    {plan.military.creditYears > 0 ? `${plan.military.creditYears.toFixed(1)} years` : 'None'}
                  </HowCalculated>
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Deposit balance</div>
                <div className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">{fmtMoney(plan.military.deposit.balance)}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Military and VA income this year</div>
                <div className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">{fmtMoney(rows[0]?.militaryIncome?.total ?? 0)}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Items needing an official answer</div>
                <div className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                  {plan.military.issues.filter((i) => i.severity === 'block').length}
                </div>
              </div>
            </div>
            <Link to="/plan/military" className="btn-primary btn-sm">
              Open the Military + Federal Plan
            </Link>
          </div>
        </Section>
      ) : null}

      <div className="card p-6 mb-10">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h3 className="text-xl font-semibold navy-text">Lifetime timeline</h3>
          <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-600 overflow-hidden text-sm" role="group" aria-label="Dollar basis">
            <button
              type="button"
              className={`focus-ring px-4 py-2.5 ${mode === 'nominal' ? 'bg-navy-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}
              onClick={() => setMode('nominal')}
              aria-pressed={mode === 'nominal'}
            >
              Nominal
            </button>
            <button
              type="button"
              className={`focus-ring px-4 py-2.5 ${mode === 'real' ? 'bg-navy-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}
              onClick={() => setMode('real')}
              aria-pressed={mode === 'real'}
            >
              Today's dollars
            </button>
          </div>
        </div>
        <TimelineChart
          rows={rows}
          mode={mode}
          separationAge={plan.separationAge}
          describedById={YEAR_BY_YEAR_PANEL_ID}
        />
      </div>

      <div className="mb-10">
        <YearByYearTable rows={rows} deflate={deflate} mode={mode} />
      </div>

      <Section
        id="durability"
        title="How durable is the projection?"
        lede="The deterministic timeline assumes the expected return every year. These tools ask what happens when it does not."
      >
        <DurabilitySection scenario={viewScenario} timeline={timeline} entitlements={entitlements} />
      </Section>

      <ProjectionDisclaimer className="mt-8" />
    </div>
  );
}
