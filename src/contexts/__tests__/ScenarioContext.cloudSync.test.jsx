import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Cloud persistence, against a stand-in for the `scenarios` table that behaves
 * like the real one where it matters: it issues its own UUIDs, and it rejects
 * any id that is not a UUID.
 */

const state = vi.hoisted(() => ({ rows: [], updates: [], selects: 0, failInserts: 0, insertGate: null, user: null }));

vi.mock('../../lib/telemetry', () => ({ trackEvent: vi.fn(), reportError: vi.fn() }));
vi.mock('../AuthContext', () => ({
  useAuth: () => ({ user: state.user, isAuthenticated: Boolean(state.user), entitlements: { scenarioLimit: Infinity } }),
}));
vi.mock('../../supabaseClient', () => {
  const uuid = () => `00000000-0000-4000-8000-${String(state.rows.length + 1).padStart(12, '0')}`;
  const isUuid = (id) => /^[0-9a-f]{8}-/.test(id);
  const badId = { data: null, error: { code: '22P02' } };
  const scenarios = {
    select: () => ({
      eq: (_c, userId) => ({
        order: async () => {
          state.selects += 1;
          return { data: state.rows.filter((r) => r.user_id === userId).reverse(), error: null };
        },
      }),
    }),
    insert: ([row]) => ({
      select: () => ({
        single: async () => {
          await state.insertGate;
          if (state.failInserts > 0) {
            state.failInserts -= 1;
            return { data: null, error: { code: 'offline' } };
          }
          const saved = { ...structuredClone(row), id: uuid(), created_at: '2026-01-01T00:00:00Z' };
          state.rows.push(saved);
          return { data: saved, error: null };
        },
      }),
    }),
    update: (patch) => ({
      eq: (_c, id) => ({
        eq: () => ({
          select: () => ({
            single: async () => {
              state.updates.push(id);
              const row = state.rows.find((r) => r.id === id);
              if (!isUuid(id) || !row) return badId;
              Object.assign(row, structuredClone(patch));
              return { data: row, error: null };
            },
          }),
        }),
      }),
    }),
    delete: () => ({
      eq: (_c, id) => ({
        eq: async () => {
          if (!isUuid(id)) return badId;
          state.rows = state.rows.filter((r) => r.id !== id);
          return { error: null };
        },
      }),
    }),
  };
  const snapshots = { upsert: async () => ({ error: null }) };
  return {
    isSupabaseAvailable: true,
    supabase: { from: (table) => (table === 'scenarios' ? scenarios : snapshots) },
  };
});

const { ScenarioProvider, useScenario } = await import('../ScenarioContext');

let ctx;
const Probe = () => {
  ctx = useScenario();
  return null;
};
const tree = () => (
  <ScenarioProvider>
    <Probe />
  </ScenarioProvider>
);
const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const setSalary = (annualSalary) => act(() => ctx.updateCurrentScenario({ tsp: { annualSalary } }));
const savedSalaries = () => state.rows.map((r) => JSON.stringify(r).match(/"annualSalary":(\d+)/)?.[1]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Object.assign(state, { rows: [], updates: [], selects: 0, failInserts: 0, insertGate: null, user: { id: 'user-1' } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a new account', () => {
  it('keeps the edits made in its first session', async () => {
    render(tree());
    await settle();
    await setSalary(123456);
    await settle(1000);

    expect(state.rows).toHaveLength(1);
    expect(savedSalaries()).toEqual(['123456']);
    expect(state.updates).toEqual([state.rows[0].id]);
    expect(ctx.cloudSyncError).toBeNull();
  });

  it('keeps an edit made while the first save is still running', async () => {
    let open;
    state.insertGate = new Promise((resolve) => (open = resolve));
    render(tree());
    await settle();
    await setSalary(111111);
    await settle(1500);
    open();
    await settle();

    expect(state.rows).toHaveLength(1);
    expect(savedSalaries()).toEqual(['111111']);
    expect(ctx.currentScenario).toMatchObject({ tsp: { annualSalary: 111111 } });
  });

  it('does not change the id under a page that is already open', async () => {
    let open;
    state.insertGate = new Promise((resolve) => (open = resolve));
    render(tree());
    await settle();
    const { id } = ctx.currentScenario;
    open();
    await settle();
    expect(ctx.currentScenario.id).toBe(id);
  });

  it('retries a failed first save on the next edit', async () => {
    state.failInserts = 1;
    render(tree());
    await settle();
    expect(ctx.cloudSyncError).not.toBeNull();
    await setSalary(99999);
    await settle(1000);

    expect(savedSalaries()).toEqual(['99999']);
    expect(ctx.cloudSyncError).toBeNull();
  });
});

describe('a slow first save that fails', () => {
  it('is retried once, however many edits were waiting on it', async () => {
    let open;
    state.insertGate = new Promise((resolve) => (open = resolve));
    state.failInserts = 1;
    render(tree());
    await settle();
    await setSalary(100001);
    await settle(1500);
    await setSalary(100002);
    await settle(1500);
    open();
    await settle();

    expect(state.rows).toHaveLength(1);
    expect(savedSalaries()).toEqual(['100002']);
  });
});

describe('editing', () => {
  it('writes a burst of edits once', async () => {
    render(tree());
    await settle();
    for (const salary of [90001, 90002, 90003]) await setSalary(salary);
    await settle(1000);
    expect(state.updates).toHaveLength(1);
    expect(savedSalaries()).toEqual(['90003']);
  });

  it('still saves a scenario after switching away from it', async () => {
    render(tree());
    await settle();
    const first = ctx.currentScenario;
    await act(() => ctx.saveScenario('Second', first));
    const second = ctx.currentScenario;
    await setSalary(70002);
    act(() => ctx.loadScenario(first.id));
    await setSalary(70001);
    await settle(1000);
    expect(savedSalaries()).toEqual(['70001', '70002']);
    expect(second.id).not.toBe(first.id);
  });

  it('writes what is owed when the tab is hidden', async () => {
    render(tree());
    await settle();
    await setSalary(88888);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    await settle();
    expect(savedSalaries()).toEqual(['88888']);
  });

  it('does not undo a rename with an edit that was waiting', async () => {
    render(tree());
    await settle();
    await setSalary(77777);
    await act(() => ctx.renameScenario(ctx.currentScenario.id, 'Renamed'));
    await settle(1000);
    expect(ctx.currentScenario.name).toBe('Renamed');
    expect(JSON.stringify(state.rows[0])).toContain('Renamed');
    expect(savedSalaries()).toEqual(['77777']);
  });

  it('gives the scenario that replaces the last deleted one a row of its own', async () => {
    render(tree());
    await settle();
    await act(() => ctx.deleteScenario(ctx.currentScenario.id));
    await setSalary(66666);
    await settle(1000);
    expect(ctx.scenarios).toHaveLength(1);
    expect(savedSalaries()).toEqual(['66666']);
  });
});

describe('returning to the tab', () => {
  it('keeps the open scenario and unsaved edits when the same user is reported again', async () => {
    const { rerender } = render(tree());
    await settle();
    await act(() => ctx.saveScenario('Second', ctx.currentScenario));
    await act(() => ctx.saveScenario('Third', ctx.currentScenario));
    act(() => ctx.loadScenario(ctx.scenarios[1].id));
    await setSalary(55555);

    state.user = { id: 'user-1' };
    rerender(tree());
    await settle();

    expect(state.selects).toBe(1);
    expect(ctx.currentScenario).toMatchObject({ name: 'Second', tsp: { annualSalary: 55555 } });
    await settle(1000);
    expect(savedSalaries()[1]).toBe('55555');
  });

  it('loads afresh, and drops the old saves, when a different user signs in', async () => {
    const { rerender } = render(tree());
    await settle();
    await setSalary(44444);
    state.user = { id: 'user-2' };
    rerender(tree());
    await settle(2000);
    expect(state.selects).toBe(2);
    expect(state.updates).toEqual([]);
    expect(state.rows.map((r) => r.user_id)).toEqual(['user-1', 'user-2']);
  });
});
