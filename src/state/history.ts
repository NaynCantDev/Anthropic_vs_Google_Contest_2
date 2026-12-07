import type { EventOverride, RawEventRecord, WorkspaceEdits } from '../domain/types';

export const MAX_HISTORY_DEPTH = 50;

export interface WorkspaceHistorySnapshot {
  readonly datasetName: string;
  readonly rawEvents: readonly RawEventRecord[];
  readonly edits: WorkspaceEdits;
}

export interface HistoryState {
  readonly past: readonly WorkspaceHistorySnapshot[];
  readonly present: WorkspaceHistorySnapshot;
  readonly future: readonly WorkspaceHistorySnapshot[];
}

export function cloneEdits(edits: WorkspaceEdits): WorkspaceEdits {
  const clonedOverrides: Record<string, EventOverride> = {};
  for (const [id, override] of Object.entries(edits.overrides)) {
    clonedOverrides[id] = {
      ...(override.disabled !== undefined ? { disabled: override.disabled } : {}),
      ...(override.timestamp !== undefined ? { timestamp: override.timestamp } : {}),
      ...(override.dependsOn !== undefined
        ? { dependsOn: [...override.dependsOn] }
        : {}),
    };
  }
  return {
    overrides: clonedOverrides,
    customOrder: [...edits.customOrder],
  };
}

export function cloneSnapshot(
  snapshot: WorkspaceHistorySnapshot
): WorkspaceHistorySnapshot {
  return {
    datasetName: snapshot.datasetName,
    rawEvents: snapshot.rawEvents,
    edits: cloneEdits(snapshot.edits),
  };
}

export function createHistory(
  initialSnapshot: WorkspaceHistorySnapshot
): HistoryState {
  return {
    past: [],
    present: cloneSnapshot(initialSnapshot),
    future: [],
  };
}

export function pushHistory(
  history: HistoryState,
  nextSnapshot: WorkspaceHistorySnapshot,
  maxDepth = MAX_HISTORY_DEPTH
): HistoryState {
  const nextPast = [...history.past, cloneSnapshot(history.present)];
  const trimmedPast =
    nextPast.length > maxDepth ? nextPast.slice(nextPast.length - maxDepth) : nextPast;

  return {
    past: trimmedPast,
    present: cloneSnapshot(nextSnapshot),
    // Starting a new edit branch discards any redoable future history.
    future: [],
  };
}

export function undoHistory(history: HistoryState): HistoryState {
  if (history.past.length === 0) {
    return history;
  }
  const previous = history.past[history.past.length - 1]!;
  const nextPast = history.past.slice(0, history.past.length - 1);
  return {
    past: nextPast,
    present: cloneSnapshot(previous),
    future: [cloneSnapshot(history.present), ...history.future],
  };
}

export function redoHistory(history: HistoryState): HistoryState {
  if (history.future.length === 0) {
    return history;
  }
  const next = history.future[0]!;
  const nextFuture = history.future.slice(1);
  return {
    past: [...history.past, cloneSnapshot(history.present)].slice(-MAX_HISTORY_DEPTH),
    present: cloneSnapshot(next),
    future: nextFuture,
  };
}

export function canUndo(history: HistoryState): boolean {
  return history.past.length > 0;
}

export function canRedo(history: HistoryState): boolean {
  return history.future.length > 0;
}
