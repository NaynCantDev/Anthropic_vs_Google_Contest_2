/**
 * Generic, immutable undo/redo history. Snapshots are stored by reference, so
 * the values put in here must never be mutated (the workspace operations
 * always return new objects).
 */
export interface HistoryEntry<T> {
  state: T;
  label: string;
}

export interface History<T> {
  past: HistoryEntry<T>[];
  present: HistoryEntry<T>;
  future: HistoryEntry<T>[];
  limit: number;
}

export const DEFAULT_HISTORY_LIMIT = 100;

export function createHistory<T>(state: T, label = 'Initial state', limit = DEFAULT_HISTORY_LIMIT): History<T> {
  return { past: [], present: { state, label }, future: [], limit: Math.max(1, limit) };
}

/** Records a new state. Any redo branch is discarded. */
export function pushHistory<T>(history: History<T>, state: T, label: string): History<T> {
  if (state === history.present.state) return history;
  const past = [...history.past, history.present];
  if (past.length > history.limit) past.splice(0, past.length - history.limit);
  return { ...history, past, present: { state, label }, future: [] };
}

export function canUndo<T>(history: History<T>): boolean {
  return history.past.length > 0;
}

export function canRedo<T>(history: History<T>): boolean {
  return history.future.length > 0;
}

export function undo<T>(history: History<T>): History<T> {
  const previous = history.past[history.past.length - 1];
  if (!previous) return history;
  return {
    ...history,
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redo<T>(history: History<T>): History<T> {
  const [next, ...rest] = history.future;
  if (!next) return history;
  return {
    ...history,
    past: [...history.past, history.present],
    present: next,
    future: rest,
  };
}
