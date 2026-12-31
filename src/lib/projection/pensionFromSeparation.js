/**
 * The pension calculators' engine, for someone who may leave federal service
 * before the pension starts.
 *
 * `calculateFersResults` takes one age and treats it as both the day you leave
 * and the day the annuity begins. For a deferred or postponed retirement those
 * are years apart, and reading them as one counts service that was never
 * worked and shows a supplement that is never paid. This settles the two ages
 * first, with the same rules as the plan, then hands over the service actually
 * earned.
 */

import { DEFAULT_MRA, calculateFersResults } from '../calculations/fers';
import { RETIREMENT_PATHS, evaluateRetirementPath } from '../calculations/retirementPaths';
import { calculateSrs } from '../calculations/srs';
import { chooseAutomaticPath, serviceAtSeparation } from './plan';

/**
 * Takes the `calculateFersResults` inputs plus `separationAge`; `retirementAge`
 * is when the pension should start. With no earlier separation age the result
 * is exactly `calculateFersResults` with future service counted.
 */
export function calculatePensionFromSeparation({ separationAge, socialSecurityAt62Monthly = 0, ...inputs }) {
  const { currentAge, retirementAge, mra = DEFAULT_MRA } = inputs;
  const sep = Number(separationAge);
  const srsFor = (fers, { age, isDeferredOrPostponed }) =>
    calculateSrs({
      retirementAge: age,
      creditableYearsOfService: fers.service.eligibilityYears,
      socialSecurityAt62Monthly,
      mra,
      isSpecialProvision: Boolean(inputs.isSpecialProvision),
      isVoluntaryEarlyRetirement: Boolean(inputs.isVoluntaryEarlyRetirement),
      isDeferredOrPostponed,
    });

  if (!(sep > 0) || sep >= Number(retirementAge)) {
    const fers = calculateFersResults({ ...inputs, includeFutureService: true });
    return { fers, srs: srsFor(fers, { age: retirementAge, isDeferredOrPostponed: false }), path: null, pensionStartAge: Number(retirementAge), isDeferredOrPostponed: false };
  }

  const years = serviceAtSeparation({
    yearsOfService: inputs.yearsOfService,
    monthsOfService: inputs.monthsOfService,
    currentAge,
    separationAge: sep,
  });
  const path = inputs.isSpecialProvision
    ? RETIREMENT_PATHS.IMMEDIATE_UNREDUCED
    : chooseAutomaticPath({
        separationAge: sep,
        yearsOfService: years,
        annuityStartAge: retirementAge,
        mra,
        isVeraOffered: Boolean(inputs.isVoluntaryEarlyRetirement),
      });
  const evaluated = path && !inputs.isSpecialProvision
    ? evaluateRetirementPath({
        path,
        separationAge: sep,
        yearsOfService: years,
        annuityStartAge: retirementAge,
        mra,
        isVeraOffered: Boolean(inputs.isVoluntaryEarlyRetirement),
      })
    : null;

  // An immediate annuity begins when you leave; it cannot be put off.
  const pensionStartAge = inputs.isSpecialProvision ? sep : Number(evaluated?.annuityStartAge ?? retirementAge);
  const isDeferredOrPostponed = path === null || path === RETIREMENT_PATHS.DEFERRED || path === RETIREMENT_PATHS.MRA10_POSTPONED;

  const fers = calculateFersResults({
    ...inputs,
    yearsOfService: years,
    monthsOfService: 0,
    retirementAge: pensionStartAge,
    includeFutureService: false,
    // The 1.1% factor is earned at 62 with 20 years on the day you leave.
    multiplierAge: sep,
    unusedSickLeaveHours: path === RETIREMENT_PATHS.DEFERRED ? 0 : inputs.unusedSickLeaveHours,
  });

  if (path !== null && isDeferredOrPostponed) {
    const reduction = fers.ageReduction.percent > 0 ? `, reduced ${fers.ageReduction.percent.toFixed(1)}% for starting before 62` : '';
    fers.stayFed = {
      ...fers.stayFed,
      isEligible: true,
      eligibilityMessage: `${path === RETIREMENT_PATHS.DEFERRED ? 'Deferred' : 'Postponed'} retirement: you leave at ${sep} and the pension starts at ${pensionStartAge}${reduction}`,
    };
  }

  return {
    fers,
    srs: srsFor(fers, { age: sep, isDeferredOrPostponed }),
    path,
    pensionStartAge,
    isDeferredOrPostponed,
  };
}
