import { createContext, useContext, useState, useEffect, useRef } from 'react';
import { supabase, isSupabaseAvailable } from '../supabaseClient';
import { useAuth } from './AuthContext';
import { DEFAULT_FREE_SCENARIO_LIMIT } from '../lib/entitlements';
import { reportError, trackEvent } from '../lib/telemetry';
import { isLocalOnlyUser } from '../lib/auth/session';
import { SNAPSHOT_CONFLICT_TARGET, buildScenarioSnapshot } from '../lib/scenarios/snapshots';
import {
  SCENARIO_SCHEMA_VERSION,
  SCENARIO_TEMPLATES,
  applyScenarioUpdates,
  buildScenarioFromTemplate as buildFromTemplate,
  createDefaultScenario as createDefault,
  getScenarioDiff as diffScenarios,
  normalizeScenario as normalize,
} from '../lib/scenarios/schema';
import { fromScenarioRow, toScenarioRow } from '../lib/scenarios/storage';

const CLOUD_SAVE_DELAY_MS = 1000;

const ScenarioContext = createContext();

export const useScenario = () => {
  const context = useContext(ScenarioContext);
  if (!context) {
    throw new Error('useScenario must be used within a ScenarioProvider');
  }
  return context;
};

export const ScenarioProvider = ({ children }) => {
  const { user, isAuthenticated, entitlements } = useAuth();
  const [scenarios, setScenarios] = useState([]);
  const [currentScenario, setCurrentScenario] = useState(null);
  const [isLoadingScenarios, setIsLoadingScenarios] = useState(true);
  const [lastScenarioError, setLastScenarioError] = useState(null);
  // A rejected cloud write still leaves the scenario in local state, so without
  // this the user sees a normal, working UI while nothing persists.
  const [cloudSyncError, setCloudSyncError] = useState(null);

  const scenarioLimit = entitlements?.scenarioLimit ?? DEFAULT_FREE_SCENARIO_LIMIT;
  const isScenarioLimitReached = Number.isFinite(scenarioLimit) ? scenarios.length >= scenarioLimit : false;
  const userId = user?.id ?? null;
  const canUseCloudScenarios = Boolean(isSupabaseAvailable && user && !isLocalOnlyUser(user));

  // A scenario is created with a temporary id, and the database issues the real
  // one. These map one to the other for writes. The scenario in memory keeps its
  // temporary id until the next load, because pages treat a changed id as a
  // different scenario and would reset a form the user is part-way through.
  const unsavedIds = useRef(new Set()); // temporary ids still waiting for a row
  const pendingInserts = useRef(new Map()); // temporary id -> insert in progress
  const cloudIds = useRef(new Map()); // temporary id -> database id
  // Edits waiting to be written, one entry per scenario, so that switching
  // scenarios does not discard the save the previous one was owed.
  const pendingSaves = useRef(new Map()); // id -> { scenario, timeoutId }

  // The schema lives in lib/scenarios/schema.js so it can be tested without React.
  const createDefaultScenario = (name = 'New Scenario') => normalize(createDefault(name));
  const normalizeScenario = (scenario) => normalize(scenario);
  const getScenarioTemplates = () => SCENARIO_TEMPLATES.slice();
  const buildScenarioFromTemplate = (templateId, nameOverride) => buildFromTemplate(templateId, nameOverride);
  const getScenarioDiff = (fromScenario, toScenario) => diffScenarios(fromScenario, toScenario);

  // Load scenarios when the signed-in account changes. Keyed on the user id, not
  // the user object: Supabase hands over a new object each time the tab regains
  // focus, and reloading then would discard whatever the user was doing.
  useEffect(() => {
    let isStale = false;

    const loadScenarios = async () => {
      setIsLoadingScenarios(true);
      
      if (!isAuthenticated) {
        // Clear scenarios when not authenticated
        setScenarios([]);
        setCurrentScenario(null);
        setIsLoadingScenarios(false);
        return;
      }

      try {
        if (canUseCloudScenarios) {
          // Load scenarios from Supabase
          const { data, error } = await supabase
            .from('scenarios')
            .select('*')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false });

          if (isStale) return;

          if (error) {
            console.error('Error loading scenarios from Supabase:', error);
            // Fallback to localStorage
            loadFromLocalStorage();
          } else {
            if (data && data.length > 0) {
              // Convert Supabase format to app format
              const normalizedScenarios = data.map((row) => normalizeScenario(fromScenarioRow(row)));
              setScenarios(normalizedScenarios);
              setCurrentScenario(normalizedScenarios[0]);
            } else {
              // Create default scenario for new users
              const defaultScenario = createDefaultScenario('My First Scenario');
              setScenarios([defaultScenario]);
              setCurrentScenario(defaultScenario);
              // Save it to Supabase
              await insertScenario(defaultScenario);
            }
          }
        } else {
          // Fallback to localStorage
          loadFromLocalStorage();
        }
      } catch (error) {
        if (isStale) return;
        console.error('Error in loadScenarios:', error);
        loadFromLocalStorage();
      } finally {
        if (!isStale) setIsLoadingScenarios(false);
      }
    };

    const loadFromLocalStorage = () => {
      const savedScenarios = localStorage.getItem('retirement-scenarios');
      if (savedScenarios) {
        try {
          const parsed = JSON.parse(savedScenarios);
          if (parsed && parsed.length > 0) {
            const normalizedScenarios = parsed.map((scenario) => normalizeScenario(scenario));
            setScenarios(normalizedScenarios);
            setCurrentScenario(normalizedScenarios[0]);
          } else {
            const defaultScenario = createDefaultScenario('Default Scenario');
            setScenarios([defaultScenario]);
            setCurrentScenario(defaultScenario);
          }
        } catch (error) {
          console.error('Error loading scenarios from localStorage:', error);
          const defaultScenario = createDefaultScenario('Default Scenario');
          setScenarios([defaultScenario]);
          setCurrentScenario(defaultScenario);
        }
      } else {
        const defaultScenario = createDefaultScenario('Default Scenario');
        setScenarios([defaultScenario]);
        setCurrentScenario(defaultScenario);
      }
    };

    loadScenarios();

    const saves = pendingSaves.current;
    return () => {
      isStale = true;
      // Saves owed to the previous account must not run under the next one.
      saves.forEach(({ timeoutId }) => clearTimeout(timeoutId));
      saves.clear();
    };
    // The helpers used here are recreated on every render and read nothing that
    // these three values do not already determine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, userId, canUseCloudScenarios]);

  // Save scenarios to localStorage whenever they change (fallback)
  useEffect(() => {
    const persistLocally =
      !isLoadingScenarios &&
      scenarios.length > 0 &&
      (!isSupabaseAvailable || isLocalOnlyUser(user));
    if (persistLocally) {
      localStorage.setItem('retirement-scenarios', JSON.stringify(scenarios));
    }
  }, [scenarios, isLoadingScenarios, user]);

  // Records the scenario's state for today so a later plan-over-time view has
  // history to read. Best-effort by design: a failed snapshot must never fail
  // the save the user actually asked for.
  const recordScenarioSnapshot = async (scenario) => {
    if (!isSupabaseAvailable || !user || isLocalOnlyUser(user)) return null;

    const snapshot = buildScenarioSnapshot({ scenario, userId: user.id });
    if (!snapshot) return null;

    try {
      const { error } = await supabase
        .from('scenario_snapshots')
        .upsert(snapshot, { onConflict: SNAPSHOT_CONFLICT_TARGET });

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Error recording scenario snapshot:', error);
      return null;
    }
  };

  // Helper function to save scenario to Supabase
  const saveScenarioToSupabase = async (scenario) => {
    if (!isSupabaseAvailable || !user || isLocalOnlyUser(user)) return null;

    try {
      const { data, error } = await supabase
        .from('scenarios')
        .insert([{ user_id: user.id, ...toScenarioRow(scenario) }])
        .select()
        .single();

      if (error) throw error;
      // Snapshot from the returned row: it carries the database-generated id
      // the snapshot's foreign key needs, and confirms the write landed.
      await recordScenarioSnapshot({ ...scenario, id: data.id });
      setCloudSyncError(null);
      return data;
    } catch (error) {
      console.error('Error saving scenario to Supabase:', error);
      setCloudSyncError({ operation: 'save', error });
      trackEvent('scenario_cloud_sync_failed', { operation: 'save', code: error?.code ?? null });
      reportError(error, { tags: { operation: 'scenario_save', code: error?.code ?? 'none' } });
      return null;
    }
  };

  // Helper function to update scenario in Supabase
  const updateScenarioInSupabase = async (scenario) => {
    if (!isSupabaseAvailable || !user || isLocalOnlyUser(user)) return null;

    try {
      const { data, error } = await supabase
        .from('scenarios')
        .update(toScenarioRow(scenario))
        .eq('id', scenario.id)
        .eq('user_id', user.id)
        .select()
        .single();

      if (error) throw error;
      await recordScenarioSnapshot({ ...scenario, id: data.id });
      setCloudSyncError(null);
      return data;
    } catch (error) {
      console.error('Error updating scenario in Supabase:', error);
      setCloudSyncError({ operation: 'update', error });
      trackEvent('scenario_cloud_sync_failed', { operation: 'update', code: error?.code ?? null });
      reportError(error, { tags: { operation: 'scenario_update', code: error?.code ?? 'none' } });
      return null;
    }
  };

  // Creates the scenario's row and remembers the id the database gave it.
  const insertScenario = (scenario) => {
    const temporaryId = scenario.id;
    unsavedIds.current.add(temporaryId);

    const insert = saveScenarioToSupabase(scenario).then((row) => {
      pendingInserts.current.delete(temporaryId);
      if (!row) return null;

      unsavedIds.current.delete(temporaryId);
      cloudIds.current.set(temporaryId, row.id);
      return row;
    });
    pendingInserts.current.set(temporaryId, insert);
    return insert;
  };

  // The id the database knows a scenario by, waiting for an insert if one is
  // running. Null when the scenario has no row yet.
  const resolveCloudId = async (id) => {
    while (pendingInserts.current.has(id)) await pendingInserts.current.get(id);
    if (unsavedIds.current.has(id)) return null;
    return cloudIds.current.get(id) ?? id;
  };

  // Writes a scenario whether or not its row exists. A failed first save is
  // therefore retried by the next edit.
  const persistScenario = async (scenario) => {
    // Checked again after each wait: several saves can be waiting on one
    // insert, and if it fails only the first of them may start the retry.
    while (pendingInserts.current.has(scenario.id)) await pendingInserts.current.get(scenario.id);
    if (unsavedIds.current.has(scenario.id)) return insertScenario(scenario);
    const id = cloudIds.current.get(scenario.id) ?? scenario.id;
    return updateScenarioInSupabase({ ...scenario, id });
  };

  const cancelPendingSave = (id) => {
    clearTimeout(pendingSaves.current.get(id)?.timeoutId);
    pendingSaves.current.delete(id);
  };

  const scheduleSave = (scenario) => {
    cancelPendingSave(scenario.id);
    const timeoutId = setTimeout(() => {
      pendingSaves.current.delete(scenario.id);
      persistScenario(scenario);
    }, CLOUD_SAVE_DELAY_MS);
    pendingSaves.current.set(scenario.id, { scenario, timeoutId });
  };

  // Leaving the tab is often the last thing a user does, so write what is owed
  // now rather than after the delay.
  const flushPendingSaves = useRef(() => {});
  useEffect(() => {
    flushPendingSaves.current = () => {
      const owed = [...pendingSaves.current.values()];
      owed.forEach(({ scenario }) => {
        cancelPendingSave(scenario.id);
        persistScenario(scenario);
      });
    };
  });
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushPendingSaves.current();
    };
    const onPageHide = () => flushPendingSaves.current();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  // Helper function to delete scenario from Supabase
  const deleteScenarioFromSupabase = async (scenarioId) => {
    if (!isSupabaseAvailable || !user || isLocalOnlyUser(user)) return null;

    try {
      const { error } = await supabase
        .from('scenarios')
        .delete()
        .eq('id', scenarioId)
        .eq('user_id', user.id);

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Error deleting scenario from Supabase:', error);
      return null;
    }
  };

  const saveScenario = async (name, data) => {
    setLastScenarioError(null);

    if (isScenarioLimitReached) {
      const error = { code: 'SCENARIO_LIMIT', scenarioLimit };
      setLastScenarioError(error);
      trackEvent('scenario_limit_hit', { limit: scenarioLimit });
      return { success: false, error };
    }

    const scenario = normalizeScenario({
      ...data,
      id: Date.now().toString(),
      name,
      createdAt: new Date().toISOString(),
      meta: { ...(data?.meta ?? {}), updatedAt: new Date().toISOString() },
    });
    
    // Save to Supabase first
    if (canUseCloudScenarios) {
      const supabaseResult = await saveScenarioToSupabase(scenario);
      if (supabaseResult) {
        scenario.id = supabaseResult.id; // Use Supabase-generated ID
        scenario.createdAt = supabaseResult.created_at;
      } else {
        unsavedIds.current.add(scenario.id);
      }
    }
    
    setScenarios(prev => [...prev, scenario]);
    setCurrentScenario(scenario);
    trackEvent('scenario_created', { count: scenarios.length + 1 });
    
    if (!canUseCloudScenarios) {
      localStorage.setItem('retirement-scenarios', JSON.stringify([...scenarios, scenario]));
    }

    return scenario;
  };

  const updateCurrentScenario = async (updates) => {
    if (!currentScenario) return;
    
    // Legacy field writes are translated onto the profile and every block is
    // deep-merged, so a partial `summary.assumptions` patch cannot wipe the rest.
    const updatedScenario = applyScenarioUpdates(currentScenario, updates);
    
    setCurrentScenario(updatedScenario);
    
    setScenarios(prev => 
      prev.map(s => s.id === currentScenario.id ? updatedScenario : s)
    );

    // Sync with Supabase if available
    if (canUseCloudScenarios) {
      scheduleSave(updatedScenario);
    } else {
      const updatedScenarios = scenarios.map(s => s.id === currentScenario.id ? updatedScenario : s);
      localStorage.setItem('retirement-scenarios', JSON.stringify(updatedScenarios));
    }
  };

  const deleteScenario = async (id) => {
    cancelPendingSave(id);

    // Delete from Supabase first
    if (canUseCloudScenarios) {
      const cloudId = await resolveCloudId(id);
      if (cloudId !== null) await deleteScenarioFromSupabase(cloudId);
    }

    const isTarget = (s) => s.id === id;
    const remaining = scenarios.filter((s) => !isTarget(s));
    unsavedIds.current.delete(id);

    // Deleting the last scenario leaves a fresh one, which needs a row of its
    // own or nothing the user does in it is kept.
    const replacement = remaining.length === 0 ? createDefaultScenario('Default Scenario') : null;
    const next = replacement ? [replacement] : remaining;

    setScenarios((prev) => {
      const kept = prev.filter((s) => !isTarget(s));
      return kept.length > 0 ? kept : next;
    });
    if (currentScenario && isTarget(currentScenario)) setCurrentScenario(next[0]);

    if (!canUseCloudScenarios) {
      localStorage.setItem('retirement-scenarios', JSON.stringify(next));
    } else if (replacement) {
      await insertScenario(replacement);
    }
  };

  const renameScenario = async (id, newName) => {
    const updatedScenarios = scenarios.map(s => s.id === id ? { ...s, name: newName } : s);
    const targetScenario = updatedScenarios.find(s => s.id === id);
    
    // Update Supabase
    if (canUseCloudScenarios && targetScenario) {
      // This write carries any edit still waiting, under the new name.
      cancelPendingSave(id);
      await persistScenario(targetScenario);
    }

    setScenarios(prev => prev.map(s => s.id === id ? { ...s, name: newName } : s));

    setCurrentScenario(prev => prev?.id === id ? { ...prev, name: newName } : prev);

    if (!canUseCloudScenarios) {
      localStorage.setItem('retirement-scenarios', JSON.stringify(updatedScenarios));
    }
  };

  const loadScenario = (id) => {
    const scenario = scenarios.find(s => s.id === id);
    if (scenario) {
      setCurrentScenario(scenario);
    }
  };

  const duplicateScenario = async (id) => {
    setLastScenarioError(null);

    if (isScenarioLimitReached) {
      const error = { code: 'SCENARIO_LIMIT', scenarioLimit };
      setLastScenarioError(error);
      trackEvent('scenario_limit_hit', { limit: scenarioLimit });
      return { success: false, error };
    }

    const scenario = scenarios.find(s => s.id === id);
    if (scenario) {
      const duplicated = {
        ...scenario,
        id: Date.now().toString(),
        name: `${scenario.name} (Copy)`,
        createdAt: new Date().toISOString(),
        meta: { ...(scenario.meta ?? {}), duplicatedFromId: scenario.id, updatedAt: new Date().toISOString() },
      };
      
      // Save to Supabase
      if (canUseCloudScenarios) {
        const supabaseResult = await saveScenarioToSupabase(duplicated);
        if (supabaseResult) {
          duplicated.id = supabaseResult.id;
          duplicated.createdAt = supabaseResult.created_at;
        } else {
          unsavedIds.current.add(duplicated.id);
        }
      }

      setScenarios(prev => [...prev, duplicated]);

      if (!canUseCloudScenarios) {
        localStorage.setItem('retirement-scenarios', JSON.stringify([...scenarios, duplicated]));
      }
      
      return duplicated;
    }
  };

  const exportScenariosBundle = () => {
    return {
      app: 'FireFed',
      type: 'scenarios_export',
      schemaVersion: SCENARIO_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      scenarios: scenarios.map(s => normalizeScenario(s)),
    };
  };

  const importScenariosFromJsonText = async (jsonText, { mode = 'merge' } = {}) => {
    setLastScenarioError(null);

    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      const error = { code: 'IMPORT_PARSE_ERROR', message: 'Invalid JSON' };
      setLastScenarioError(error);
      return { success: false, error };
    }

    const incomingScenarios = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.scenarios)
        ? parsed.scenarios
        : null;

    if (!incomingScenarios) {
      const error = { code: 'IMPORT_FORMAT_ERROR', message: 'Expected an array of scenarios or { scenarios: [...] }' };
      setLastScenarioError(error);
      return { success: false, error };
    }

    const normalizedIncoming = incomingScenarios
      .filter(Boolean)
      .map((s) => normalizeScenario(s));

    // Enforce scenario limits on import as well.
    const existing = mode === 'replace' ? [] : scenarios.slice();
    const existingIds = new Set(existing.map(s => s.id));

    const canAdd = Number.isFinite(scenarioLimit) ? Math.max(0, scenarioLimit - existing.length) : normalizedIncoming.length;
    const toImport = normalizedIncoming.slice(0, canAdd);
    const skippedCount = Math.max(0, normalizedIncoming.length - toImport.length);

    const imported = toImport.map((s) => {
      let id = s.id;
      if (!id || existingIds.has(id)) {
        id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      }
      existingIds.add(id);
      return {
        ...s,
        id,
        name: s.name || 'Imported Scenario',
        createdAt: s.createdAt || new Date().toISOString(),
        meta: { ...(s.meta ?? {}), importedAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      };
    });

    const nextScenarios = [...existing, ...imported];
    setScenarios(nextScenarios);
    if (!currentScenario && nextScenarios.length > 0) {
      setCurrentScenario(nextScenarios[0]);
    }

    // Persist to localStorage fallback when Supabase isn't available
    if (!isSupabaseAvailable) {
      localStorage.setItem('retirement-scenarios', JSON.stringify(nextScenarios));
    }

    trackEvent('scenario_imported', { importedCount: imported.length, skippedCount, mode });

    if (skippedCount > 0) {
      const error = { code: 'SCENARIO_LIMIT', scenarioLimit };
      setLastScenarioError(error);
    }

    return { success: true, importedCount: imported.length, skippedCount };
  };

  const value = {
    scenarios,
    currentScenario,
    isLoadingScenarios,
    scenarioLimit,
    isScenarioLimitReached,
    lastScenarioError,
    cloudSyncError,
    dismissCloudSyncError: () => setCloudSyncError(null),
    saveScenario,
    updateCurrentScenario,
    deleteScenario,
    renameScenario,
    loadScenario,
    duplicateScenario,
    createDefaultScenario,
    getScenarioTemplates,
    buildScenarioFromTemplate,
    getScenarioDiff,
    exportScenariosBundle,
    importScenariosFromJsonText,
  };

  return (
    <ScenarioContext.Provider value={value}>
      {children}
    </ScenarioContext.Provider>
  );
}; 