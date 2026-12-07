import type {
  Diagnostic,
  EngineResult,
  EventOverride,
  FilterState,
  ParseErrorRecord,
  PlaybackSpeed,
  RawEventRecord,
  ThemeMode,
  TimelineStep,
  WorkspaceEdits,
} from '../domain/types';
import { canMoveEvent } from '../engine/dependencyGraph';
import { createEmptyEdits, processEvents } from '../engine/processor';
import {
  createDefaultFilters,
  type PersistedWorkspaceV1,
} from '../persistence/storage';
import {
  cloneEdits,
  createHistory,
  pushHistory,
  redoHistory,
  undoHistory,
  type HistoryState,
  type WorkspaceHistorySnapshot,
} from './history';

export interface WorkspaceState {
  readonly history: HistoryState;
  readonly parseErrors: readonly ParseErrorRecord[];
  readonly engineResult: EngineResult;
  readonly cursor: number;
  readonly isPlaying: boolean;
  readonly speed: PlaybackSpeed;
  readonly selectedEventId: string | null;
  readonly selectedEntityId: string | null;
  readonly filters: FilterState;
  readonly theme: ThemeMode;
  readonly scrollRequestToken: number;
}

export type WorkspaceAction =
  | {
      type: 'LOAD_DATASET';
      datasetName: string;
      events: readonly RawEventRecord[];
      parseErrors?: readonly ParseErrorRecord[];
    }
  | { type: 'TOGGLE_DISABLE_EVENT'; eventId: string }
  | { type: 'EDIT_TIMESTAMP'; eventId: string; timestamp: string }
  | { type: 'EDIT_DEPENDS_ON'; eventId: string; dependsOn: readonly string[] }
  | { type: 'REORDER_EVENT'; sourceId: string; targetIndex: number }
  | { type: 'RESET_EVENT_OVERRIDES'; eventId: string }
  | { type: 'RESET_WORKSPACE' }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'SET_CURSOR'; cursor: number }
  | { type: 'STEP_FORWARD' }
  | { type: 'STEP_BACKWARD' }
  | { type: 'RESET_CURSOR' }
  | { type: 'SET_PLAYING'; isPlaying: boolean }
  | { type: 'TOGGLE_PLAYING' }
  | { type: 'SET_SPEED'; speed: PlaybackSpeed }
  | { type: 'SELECT_EVENT'; eventId: string | null }
  | { type: 'SELECT_ENTITY'; entityId: string | null }
  | { type: 'SET_FILTERS'; patch: Partial<FilterState> }
  | { type: 'CLEAR_FILTERS' }
  | { type: 'SET_THEME'; theme: ThemeMode }
  | { type: 'TOGGLE_THEME' }
  | { type: 'JUMP_TO_DIAGNOSTIC'; diagnostic: Diagnostic };

function clampCursor(cursor: number, timelineLength: number): number {
  if (timelineLength <= 0) {
    return -1;
  }
  return Math.max(-1, Math.min(cursor, timelineLength - 1));
}

function buildRecomputedState(
  state: WorkspaceState,
  nextHistory: HistoryState,
  nextParseErrors: readonly ParseErrorRecord[],
  options?: {
    cursorOverride?: number;
    stopPlaying?: boolean;
    selectedEventIdOverride?: string | null;
  }
): WorkspaceState {
  const { rawEvents, edits } = nextHistory.present;
  const engineResult = processEvents(rawEvents, edits, nextParseErrors);
  const len = engineResult.timeline.length;

  let nextCursor =
    options?.cursorOverride !== undefined
      ? clampCursor(options.cursorOverride, len)
      : clampCursor(state.cursor, len);

  if (len > 0 && state.cursor === -1 && options?.cursorOverride === undefined) {
    // Keep -1 if user deliberately reset cursor to initial state
    nextCursor = -1;
  }

  let nextSelectedEventId =
    options?.selectedEventIdOverride !== undefined
      ? options.selectedEventIdOverride
      : state.selectedEventId;

  if (
    nextSelectedEventId !== null &&
    !engineResult.stepIndexByEventId.has(nextSelectedEventId)
  ) {
    nextSelectedEventId = engineResult.timeline[0]?.event.id ?? null;
  }

  const selectedStep =
    nextSelectedEventId !== null
      ? engineResult.timeline[engineResult.stepIndexByEventId.get(nextSelectedEventId) ?? -1]
      : undefined;

  let nextSelectedEntityId = state.selectedEntityId;
  if (selectedStep) {
    nextSelectedEntityId = selectedStep.event.entityId;
  } else if (
    nextSelectedEntityId === null ||
    !engineResult.entityIds.includes(nextSelectedEntityId)
  ) {
    nextSelectedEntityId = engineResult.entityIds[0] ?? null;
  }

  return {
    ...state,
    history: nextHistory,
    parseErrors: nextParseErrors,
    engineResult,
    cursor: nextCursor,
    isPlaying: options?.stopPlaying ? false : state.isPlaying,
    selectedEventId: nextSelectedEventId,
    selectedEntityId: nextSelectedEntityId,
  };
}

export function stepMatchesFilters(
  step: TimelineStep,
  filters: FilterState,
  diagnosticsByEventId: EngineResult['diagnosticsByEventId']
): boolean {
  if (filters.entityId !== 'all' && step.event.entityId !== filters.entityId) {
    return false;
  }
  if (filters.eventType !== 'all' && step.event.type !== filters.eventType) {
    return false;
  }
  if (filters.severity !== 'all') {
    if (filters.severity === 'applied') {
      if (!step.applied) {
        return false;
      }
    } else {
      const diags = diagnosticsByEventId.get(step.event.id) ?? [];
      if (!diags.some((d) => d.severity === filters.severity)) {
        return false;
      }
    }
  }
  const kw = filters.keyword.trim().toLowerCase();
  if (kw.length > 0 && !step.searchText.includes(kw)) {
    return false;
  }
  return true;
}

export function createInitialWorkspaceState(
  persisted: PersistedWorkspaceV1
): WorkspaceState {
  const initialSnapshot: WorkspaceHistorySnapshot = {
    datasetName: persisted.datasetName,
    rawEvents: persisted.rawEvents,
    edits: cloneEdits(persisted.edits),
  };
  const history = createHistory(initialSnapshot);
  const engineResult = processEvents(
    persisted.rawEvents,
    persisted.edits,
    persisted.parseErrors
  );
  const len = engineResult.timeline.length;
  const cursor = clampCursor(persisted.cursor, len);

  const selectedEventId =
    persisted.selectedEventId &&
    engineResult.stepIndexByEventId.has(persisted.selectedEventId)
      ? persisted.selectedEventId
      : (engineResult.timeline[Math.max(0, cursor)]?.event.id ?? null);

  const selectedEntityId =
    persisted.selectedEntityId &&
    engineResult.entityIds.includes(persisted.selectedEntityId)
      ? persisted.selectedEntityId
      : (engineResult.entityIds[0] ?? null);

  return {
    history,
    parseErrors: persisted.parseErrors,
    engineResult,
    cursor,
    isPlaying: false,
    speed: persisted.speed,
    selectedEventId,
    selectedEntityId,
    filters: persisted.filters,
    theme: persisted.theme,
    scrollRequestToken: 0,
  };
}

function updateOverride(
  edits: WorkspaceEdits,
  eventId: string,
  updater: (prev: EventOverride | undefined) => EventOverride | undefined
): WorkspaceEdits {
  const cloned = cloneEdits(edits);
  const nextOverrides: Record<string, EventOverride> = { ...cloned.overrides };
  const updated = updater(nextOverrides[eventId]);
  if (
    !updated ||
    (updated.disabled === undefined &&
      updated.timestamp === undefined &&
      updated.dependsOn === undefined)
  ) {
    delete nextOverrides[eventId];
  } else {
    nextOverrides[eventId] = updated;
  }
  return {
    overrides: nextOverrides,
    customOrder: cloned.customOrder,
  };
}

export function workspaceReducer(
  state: WorkspaceState,
  action: WorkspaceAction
): WorkspaceState {
  const { present } = state.history;

  switch (action.type) {
    case 'LOAD_DATASET': {
      const nextSnapshot: WorkspaceHistorySnapshot = {
        datasetName: action.datasetName,
        rawEvents: action.events,
        edits: createEmptyEdits(),
      };
      const nextHistory = pushHistory(state.history, nextSnapshot);
      const nextParseErrors = action.parseErrors ?? [];
      const nextEngine = processEvents(action.events, nextSnapshot.edits, nextParseErrors);
      const firstId = nextEngine.timeline[0]?.event.id ?? null;
      const firstEntity = nextEngine.entityIds[0] ?? null;

      return {
        ...state,
        history: nextHistory,
        parseErrors: nextParseErrors,
        engineResult: nextEngine,
        cursor: nextEngine.timeline.length > 0 ? nextEngine.timeline.length - 1 : -1,
        isPlaying: false,
        selectedEventId: firstId,
        selectedEntityId: firstEntity,
        filters: createDefaultFilters(),
        scrollRequestToken: state.scrollRequestToken + 1,
      };
    }

    case 'TOGGLE_DISABLE_EVENT': {
      const stepIdx = state.engineResult.stepIndexByEventId.get(action.eventId);
      const currentDisabled =
        stepIdx !== undefined
          ? state.engineResult.timeline[stepIdx]!.event.disabled
          : Boolean(present.edits.overrides[action.eventId]?.disabled);

      const nextDisabled = !currentDisabled;
      const nextEdits = updateOverride(present.edits, action.eventId, (prev) => {
        if (!nextDisabled) {
          if (!prev) return undefined;
          return {
            ...(prev.timestamp !== undefined ? { timestamp: prev.timestamp } : {}),
            ...(prev.dependsOn !== undefined ? { dependsOn: prev.dependsOn } : {}),
          };
        }
        return {
          ...prev,
          disabled: true,
        };
      });

      const nextHistory = pushHistory(state.history, {
        ...present,
        edits: nextEdits,
      });
      return buildRecomputedState(state, nextHistory, state.parseErrors);
    }

    case 'EDIT_TIMESTAMP': {
      const parsedMs = Date.parse(action.timestamp);
      if (!Number.isFinite(parsedMs)) {
        return state;
      }
      const nextEdits = updateOverride(present.edits, action.eventId, (prev) => ({
        ...prev,
        timestamp: action.timestamp,
      }));

      // If a manual customOrder exists, reposition the edited event by timestamp so
      // timestamp edits always reflect visibly in the timeline order.
      let adjustedCustomOrder = [...nextEdits.customOrder];
      if (adjustedCustomOrder.length > 0) {
        adjustedCustomOrder = adjustedCustomOrder.filter((id) => id !== action.eventId);
        let insertAt = adjustedCustomOrder.length;
        for (let i = 0; i < adjustedCustomOrder.length; i += 1) {
          const otherId = adjustedCustomOrder[i]!;
          const otherIdx = state.engineResult.stepIndexByEventId.get(otherId);
          const otherMs =
            otherIdx !== undefined
              ? state.engineResult.timeline[otherIdx]!.event.timestampMs
              : Number.POSITIVE_INFINITY;
          if (parsedMs < otherMs) {
            insertAt = i;
            break;
          }
        }
        adjustedCustomOrder.splice(insertAt, 0, action.eventId);
      }

      const nextHistory = pushHistory(state.history, {
        ...present,
        edits: {
          overrides: nextEdits.overrides,
          customOrder: adjustedCustomOrder,
        },
      });
      return buildRecomputedState(state, nextHistory, state.parseErrors);
    }

    case 'EDIT_DEPENDS_ON': {
      const cleanedDeps = Array.from(
        new Set(action.dependsOn.map((d) => d.trim()).filter(Boolean))
      );
      const nextEdits = updateOverride(present.edits, action.eventId, (prev) => ({
        ...prev,
        dependsOn: cleanedDeps,
      }));

      const nextHistory = pushHistory(state.history, {
        ...present,
        edits: nextEdits,
      });
      return buildRecomputedState(state, nextHistory, state.parseErrors);
    }

    case 'REORDER_EVENT': {
      const check = canMoveEvent(
        state.engineResult,
        action.sourceId,
        action.targetIndex
      );
      if (!check.allowed) {
        return state;
      }

      const currentIds = state.engineResult.timeline.map((step) => step.event.id);
      const currentIndex = currentIds.indexOf(action.sourceId);
      if (currentIndex === -1 || currentIndex === action.targetIndex) {
        return state;
      }

      const reordered = [...currentIds];
      const [moved] = reordered.splice(currentIndex, 1);
      if (moved === undefined) {
        return state;
      }
      reordered.splice(action.targetIndex, 0, moved);

      const nextEdits: WorkspaceEdits = {
        overrides: cloneEdits(present.edits).overrides,
        customOrder: reordered,
      };
      const nextHistory = pushHistory(state.history, {
        ...present,
        edits: nextEdits,
      });
      return buildRecomputedState(state, nextHistory, state.parseErrors);
    }

    case 'RESET_EVENT_OVERRIDES': {
      const nextEdits = updateOverride(present.edits, action.eventId, () => undefined);
      const nextHistory = pushHistory(state.history, {
        ...present,
        edits: nextEdits,
      });
      return buildRecomputedState(state, nextHistory, state.parseErrors);
    }

    case 'RESET_WORKSPACE': {
      const nextHistory = pushHistory(state.history, {
        ...present,
        edits: createEmptyEdits(),
      });
      const recomputed = buildRecomputedState(state, nextHistory, state.parseErrors, {
        stopPlaying: true,
        cursorOverride:
          present.rawEvents.length > 0 ? present.rawEvents.length - 1 : -1,
      });
      return {
        ...recomputed,
        filters: createDefaultFilters(),
      };
    }

    case 'UNDO': {
      const nextHistory = undoHistory(state.history);
      if (nextHistory === state.history) {
        return state;
      }
      return buildRecomputedState(state, nextHistory, state.parseErrors, {
        stopPlaying: true,
      });
    }

    case 'REDO': {
      const nextHistory = redoHistory(state.history);
      if (nextHistory === state.history) {
        return state;
      }
      return buildRecomputedState(state, nextHistory, state.parseErrors, {
        stopPlaying: true,
      });
    }

    case 'SET_CURSOR': {
      const nextCursor = clampCursor(
        action.cursor,
        state.engineResult.timeline.length
      );
      const step =
        nextCursor >= 0 ? state.engineResult.timeline[nextCursor] : undefined;
      return {
        ...state,
        cursor: nextCursor,
        selectedEventId: step ? step.event.id : state.selectedEventId,
        selectedEntityId: step ? step.event.entityId : state.selectedEntityId,
      };
    }

    case 'STEP_FORWARD': {
      const maxIndex = state.engineResult.timeline.length - 1;
      if (maxIndex < 0) {
        return state;
      }
      const nextCursor = Math.min(maxIndex, state.cursor + 1);
      const step = state.engineResult.timeline[nextCursor];
      const reachedEnd = nextCursor >= maxIndex;
      return {
        ...state,
        cursor: nextCursor,
        isPlaying: reachedEnd ? false : state.isPlaying,
        selectedEventId: step ? step.event.id : state.selectedEventId,
        selectedEntityId: step ? step.event.entityId : state.selectedEntityId,
      };
    }

    case 'STEP_BACKWARD': {
      if (state.engineResult.timeline.length === 0) {
        return state;
      }
      const nextCursor = Math.max(-1, state.cursor - 1);
      const step =
        nextCursor >= 0 ? state.engineResult.timeline[nextCursor] : undefined;
      return {
        ...state,
        cursor: nextCursor,
        isPlaying: false,
        selectedEventId: step ? step.event.id : state.selectedEventId,
        selectedEntityId: step ? step.event.entityId : state.selectedEntityId,
      };
    }

    case 'RESET_CURSOR': {
      return {
        ...state,
        cursor: -1,
        isPlaying: false,
      };
    }

    case 'SET_PLAYING': {
      if (state.engineResult.timeline.length === 0) {
        return { ...state, isPlaying: false };
      }
      if (action.isPlaying && state.cursor >= state.engineResult.timeline.length - 1) {
        const firstStep = state.engineResult.timeline[0];
        return {
          ...state,
          isPlaying: true,
          cursor: 0,
          selectedEventId: firstStep ? firstStep.event.id : state.selectedEventId,
          selectedEntityId: firstStep
            ? firstStep.event.entityId
            : state.selectedEntityId,
        };
      }
      return {
        ...state,
        isPlaying: action.isPlaying,
      };
    }

    case 'TOGGLE_PLAYING': {
      return workspaceReducer(state, {
        type: 'SET_PLAYING',
        isPlaying: !state.isPlaying,
      });
    }

    case 'SET_SPEED': {
      return {
        ...state,
        speed: action.speed,
      };
    }

    case 'SELECT_EVENT': {
      if (action.eventId === null) {
        return { ...state, selectedEventId: null };
      }
      const stepIdx = state.engineResult.stepIndexByEventId.get(action.eventId);
      const step =
        stepIdx !== undefined ? state.engineResult.timeline[stepIdx] : undefined;
      return {
        ...state,
        selectedEventId: action.eventId,
        selectedEntityId: step ? step.event.entityId : state.selectedEntityId,
      };
    }

    case 'SELECT_ENTITY': {
      return {
        ...state,
        selectedEntityId: action.entityId,
      };
    }

    case 'SET_FILTERS': {
      return {
        ...state,
        filters: {
          ...state.filters,
          ...action.patch,
        },
      };
    }

    case 'CLEAR_FILTERS': {
      return {
        ...state,
        filters: createDefaultFilters(),
      };
    }

    case 'SET_THEME': {
      return {
        ...state,
        theme: action.theme,
      };
    }

    case 'TOGGLE_THEME': {
      return {
        ...state,
        theme: state.theme === 'dark' ? 'light' : 'dark',
      };
    }

    case 'JUMP_TO_DIAGNOSTIC': {
      const targetId =
        action.diagnostic.eventId ?? action.diagnostic.relatedEventIds[0] ?? null;
      if (!targetId) {
        return state;
      }
      const stepIdx = state.engineResult.stepIndexByEventId.get(targetId);
      if (stepIdx === undefined) {
        return state;
      }
      const step = state.engineResult.timeline[stepIdx]!;
      const visibleUnderCurrentFilters = stepMatchesFilters(
        step,
        state.filters,
        state.engineResult.diagnosticsByEventId
      );

      return {
        ...state,
        isPlaying: false,
        cursor: stepIdx,
        selectedEventId: targetId,
        selectedEntityId: step.event.entityId,
        filters: visibleUnderCurrentFilters
          ? state.filters
          : createDefaultFilters(),
        scrollRequestToken: state.scrollRequestToken + 1,
      };
    }
  }
}
