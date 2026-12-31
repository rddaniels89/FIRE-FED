import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FERSPensionCalc from '../FERSPensionCalc';
import { applyScenarioUpdates, createDefaultScenario, normalizeScenario } from '../../lib/scenarios/schema';

const mocks = vi.hoisted(() => ({ scenario: null, update: null }));
vi.mock('../../contexts/ScenarioContext', () => ({
  useScenario: () => ({ currentScenario: mocks.scenario, updateCurrentScenario: mocks.update }),
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ entitlements: { features: {} }, isAuthenticated: true }) }));
vi.mock('react-chartjs-2', () => ({ Line: () => null, Bar: () => null, Doughnut: () => null }));

describe('FERS page autosave', () => {
  beforeEach(() => {
    mocks.scenario = applyScenarioUpdates(normalizeScenario(createDefaultScenario('Deferred')), {
      profile: { currentAge: 40, separationAge: 45, annuityStartAge: 62 },
    });
    mocks.update = vi.fn();
  });

  it('opening the page does not move the separation age or a chosen pension start', () => {
    vi.useFakeTimers();
    try {
      render(<MemoryRouter><FERSPensionCalc /></MemoryRouter>);
      act(() => { vi.advanceTimersByTime(1500); });
      expect(mocks.update).toHaveBeenCalled();
      const after = applyScenarioUpdates(mocks.scenario, mocks.update.mock.calls.at(-1)[0]);
      expect(after.profile).toMatchObject({ separationAge: 45, annuityStartAge: 62 });
    } finally {
      vi.useRealTimers();
    }
  });
});
