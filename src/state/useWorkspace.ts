import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { DEMO_DATASET_NAME, DEMO_EVENTS } from '../data/demoDataset';
import { generateBenchmarkDataset } from '../data/benchmarkGenerator';
import type {
  Diagnostic,
  FilterState,
  ParseErrorRecord,
  PlaybackSpeed,
  RawEventRecord,
} from '../domain/types';
import { canMoveEvent } from '../engine/dependencyGraph';
import { buildExportReport } from '../engine/exporter';
import {
  loadPersistedWorkspace,
  savePersistedWorkspace,
  STORAGE_SCHEMA_VERSION,
  type PersistedWorkspaceV1,
} from '../persistence/storage';
import { canRedo, canUndo } from './history';
import {
  createInitialWorkspaceState,
  stepMatchesFilters,
  workspaceReducer,
} from './workspaceReducer';

export interface ToastMessage {
  readonly id: number;
  readonly kind: 'info' | 'success' | 'warning' | 'error';
  readonly message: string;
}

const SPEED_INTERVAL_MS: Record<PlaybackSpeed, number> = {
  0.5: 1200,
  1: 600,
  2: 300,
  4: 150,
};

export function useWorkspace() {
  const [initialLoad] = useState(() => loadPersistedWorkspace());
  const [state, dispatch] = useReducer(
    workspaceReducer,
    initialLoad.state,
    createInitialWorkspaceState
  );
  const [toasts, setToasts] = useState<ToastMessage[]>(() =>
    initialLoad.recoveredFromCorruption && initialLoad.recoveryReason
      ? [
          {
            id: 1,
            kind: 'warning',
            message: `Recovered workspace: ${initialLoad.recoveryReason}`,
          },
        ]
      : []
  );
  const [isProcessing, setIsProcessing] = useState(false);

  const pushToast = useCallback(
    (kind: ToastMessage['kind'], message: string) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    },
    []
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Sync theme attribute on <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', state.theme);
  }, [state.theme]);

  // Persist workspace snapshot (debounced + immediate flush on page unload)
  const buildPersistedPayload = useCallback((): PersistedWorkspaceV1 => {
    return {
      schemaVersion: STORAGE_SCHEMA_VERSION,
      datasetName: state.history.present.datasetName,
      rawEvents: state.history.present.rawEvents,
      parseErrors: state.parseErrors,
      edits: state.history.present.edits,
      cursor: state.cursor,
      selectedEventId: state.selectedEventId,
      selectedEntityId: state.selectedEntityId,
      filters: state.filters,
      theme: state.theme,
      speed: state.speed,
    };
  }, [
    state.history.present.datasetName,
    state.history.present.rawEvents,
    state.history.present.edits,
    state.parseErrors,
    state.cursor,
    state.selectedEventId,
    state.selectedEntityId,
    state.filters,
    state.theme,
    state.speed,
  ]);

  useEffect(() => {
    const payload = buildPersistedPayload();
    const timer = window.setTimeout(() => {
      savePersistedWorkspace(payload);
    }, 150);

    const flush = () => {
      savePersistedWorkspace(payload);
    };
    window.addEventListener('beforeunload', flush);
    window.addEventListener('pagehide', flush);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('beforeunload', flush);
      window.removeEventListener('pagehide', flush);
    };
  }, [buildPersistedPayload]);

  // Playback timer
  useEffect(() => {
    if (!state.isPlaying) {
      return undefined;
    }
    const intervalMs = SPEED_INTERVAL_MS[state.speed];
    const timer = window.setInterval(() => {
      dispatch({ type: 'STEP_FORWARD' });
    }, intervalMs);
    return () => {
      window.clearInterval(timer);
    };
  }, [state.isPlaying, state.speed]);

  const filteredTimeline = useMemo(() => {
    const { timeline, diagnosticsByEventId } = state.engineResult;
    const f = state.filters;
    if (
      f.entityId === 'all' &&
      f.eventType === 'all' &&
      f.severity === 'all' &&
      f.keyword.trim() === ''
    ) {
      return timeline;
    }
    return timeline.filter((step) =>
      stepMatchesFilters(step, f, diagnosticsByEventId)
    );
  }, [state.engineResult, state.filters]);

  const activeCursorStep = useMemo(() => {
    if (state.cursor < 0 || state.cursor >= state.engineResult.timeline.length) {
      return null;
    }
    return state.engineResult.timeline[state.cursor] ?? null;
  }, [state.cursor, state.engineResult.timeline]);

  const isActiveCursorHiddenByFilter = useMemo(() => {
    if (!activeCursorStep) {
      return false;
    }
    return !stepMatchesFilters(
      activeCursorStep,
      state.filters,
      state.engineResult.diagnosticsByEventId
    );
  }, [activeCursorStep, state.filters, state.engineResult.diagnosticsByEventId]);

  const loadDemo = useCallback(() => {
    dispatch({
      type: 'LOAD_DATASET',
      datasetName: DEMO_DATASET_NAME,
      events: DEMO_EVENTS,
      parseErrors: [],
    });
    pushToast(
      'success',
      `Loaded demo dataset (${DEMO_EVENTS.length} raw events across 6 entities).`
    );
  }, [pushToast]);

  const loadImported = useCallback(
    (
      datasetName: string,
      events: readonly RawEventRecord[],
      parseErrors: readonly ParseErrorRecord[] = []
    ) => {
      dispatch({
        type: 'LOAD_DATASET',
        datasetName,
        events,
        parseErrors,
      });
      if (parseErrors.length > 0) {
        pushToast(
          'warning',
          `Imported ${events.length} valid events with ${parseErrors.length} parse error(s) logged.`
        );
      } else {
        pushToast('success', `Imported ${events.length} events from ${datasetName}.`);
      }
    },
    [pushToast]
  );

  const generate5k = useCallback(() => {
    setIsProcessing(true);
    window.setTimeout(() => {
      const events = generateBenchmarkDataset(5000);
      dispatch({
        type: 'LOAD_DATASET',
        datasetName: 'benchmark-5000-events',
        events,
        parseErrors: [],
      });
      setIsProcessing(false);
      pushToast(
        'success',
        `Generated & processed ${events.length.toLocaleString()} events.`
      );
    }, 16);
  }, [pushToast]);

  const exportReportJson = useCallback(() => {
    const report = buildExportReport(
      state.history.present.datasetName,
      state.history.present.rawEvents,
      state.history.present.edits,
      state.engineResult
    );
    const json = JSON.stringify(report, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${state.history.present.datasetName}-forensics-report.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    pushToast('success', 'Exported forensics report JSON.');
  }, [state.history.present, state.engineResult, pushToast]);

  const toggleDisableEvent = useCallback((eventId: string) => {
    dispatch({ type: 'TOGGLE_DISABLE_EVENT', eventId });
  }, []);

  const editTimestamp = useCallback(
    (eventId: string, timestamp: string): boolean => {
      if (!Number.isFinite(Date.parse(timestamp))) {
        pushToast('error', `Invalid ISO timestamp: "${timestamp}"`);
        return false;
      }
      dispatch({ type: 'EDIT_TIMESTAMP', eventId, timestamp });
      pushToast('info', `Updated timestamp for ${eventId}.`);
      return true;
    },
    [pushToast]
  );

  const editDependsOn = useCallback(
    (eventId: string, dependsOn: readonly string[]) => {
      dispatch({ type: 'EDIT_DEPENDS_ON', eventId, dependsOn });
      pushToast('info', `Updated dependencies for ${eventId}.`);
    },
    [pushToast]
  );

  const reorderEvent = useCallback(
    (sourceId: string, targetIndex: number): boolean => {
      const check = canMoveEvent(state.engineResult, sourceId, targetIndex);
      if (!check.allowed) {
        pushToast('warning', check.reason ?? 'Reorder blocked by dependency order.');
        return false;
      }
      dispatch({ type: 'REORDER_EVENT', sourceId, targetIndex });
      pushToast('info', `Moved ${sourceId} to step #${targetIndex + 1}.`);
      return true;
    },
    [state.engineResult, pushToast]
  );

  const resetEventOverrides = useCallback(
    (eventId: string) => {
      dispatch({ type: 'RESET_EVENT_OVERRIDES', eventId });
      pushToast('info', `Restored original fields for ${eventId}.`);
    },
    [pushToast]
  );

  const resetWorkspace = useCallback(() => {
    dispatch({ type: 'RESET_WORKSPACE' });
    pushToast('info', 'Reset investigation edits and filters.');
  }, [pushToast]);

  const undo = useCallback(() => {
    dispatch({ type: 'UNDO' });
  }, []);

  const redo = useCallback(() => {
    dispatch({ type: 'REDO' });
  }, []);

  const setCursor = useCallback((cursor: number) => {
    dispatch({ type: 'SET_CURSOR', cursor });
  }, []);

  const stepForward = useCallback(() => {
    dispatch({ type: 'STEP_FORWARD' });
  }, []);

  const stepBackward = useCallback(() => {
    dispatch({ type: 'STEP_BACKWARD' });
  }, []);

  const resetCursor = useCallback(() => {
    dispatch({ type: 'RESET_CURSOR' });
  }, []);

  const togglePlaying = useCallback(() => {
    dispatch({ type: 'TOGGLE_PLAYING' });
  }, []);

  const setSpeed = useCallback((speed: PlaybackSpeed) => {
    dispatch({ type: 'SET_SPEED', speed });
  }, []);

  const selectEvent = useCallback((eventId: string | null) => {
    dispatch({ type: 'SELECT_EVENT', eventId });
  }, []);

  const selectEntity = useCallback((entityId: string | null) => {
    dispatch({ type: 'SELECT_ENTITY', entityId });
  }, []);

  const setFilters = useCallback((patch: Partial<FilterState>) => {
    dispatch({ type: 'SET_FILTERS', patch });
  }, []);

  const clearFilters = useCallback(() => {
    dispatch({ type: 'CLEAR_FILTERS' });
  }, []);

  const toggleTheme = useCallback(() => {
    dispatch({ type: 'TOGGLE_THEME' });
  }, []);

  const jumpToDiagnostic = useCallback((diagnostic: Diagnostic) => {
    dispatch({ type: 'JUMP_TO_DIAGNOSTIC', diagnostic });
  }, []);

  const hasAnyEdits =
    Object.keys(state.history.present.edits.overrides).length > 0 ||
    state.history.present.edits.customOrder.length > 0;

  return {
    state,
    datasetName: state.history.present.datasetName,
    rawEvents: state.history.present.rawEvents,
    edits: state.history.present.edits,
    engineResult: state.engineResult,
    filteredTimeline,
    activeCursorStep,
    isActiveCursorHiddenByFilter,
    canUndo: canUndo(state.history),
    canRedo: canRedo(state.history),
    hasAnyEdits,
    isProcessing,
    toasts,
    dismissToast,
    pushToast,
    loadDemo,
    loadImported,
    generate5k,
    exportReportJson,
    toggleDisableEvent,
    editTimestamp,
    editDependsOn,
    reorderEvent,
    resetEventOverrides,
    resetWorkspace,
    undo,
    redo,
    setCursor,
    stepForward,
    stepBackward,
    resetCursor,
    togglePlaying,
    setSpeed,
    selectEvent,
    selectEntity,
    setFilters,
    clearFilters,
    toggleTheme,
    jumpToDiagnostic,
  };
}
