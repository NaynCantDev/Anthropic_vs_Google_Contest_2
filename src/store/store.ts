import { createStore, type StoreApi } from 'zustand/vanilla';
import { loadDemoDataset } from '../data/demo';
import { generateDataset } from '../data/generate';
import { parseEventText } from '../engine/parse';
import { clampCursor, processEvents, type ProcessResult } from '../engine/process';
import { EMPTY_FILTERS, filterIndices, type Filters } from '../workspace/filters';
import { canRedo, canUndo, createHistory, pushHistory, redo, undo, type History } from '../workspace/history';
import { DEFAULT_SESSION, type Session, type Speed, type Theme } from '../workspace/persistence';
import {
  createWorkspace,
  moveEvent,
  parseDependencyInput,
  resetEdits,
  setDependsOn,
  setDisabled,
  setTimestamp,
  type EditResult,
  type MoveDirection,
  type Workspace,
} from '../workspace/workspace';

export type ToastKind = 'success' | 'error' | 'info' | 'warning';

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

export interface ImportError {
  fileName: string;
  line: number;
  message: string;
}

export interface AppState {
  history: History<Workspace>;
  result: ProcessResult;
  cursor: number;
  playing: boolean;
  speed: Speed;
  filters: Filters;
  theme: Theme;
  selectedEventId: string | null;
  selectedEntityId: string | null;
  /** Incremented to ask the timeline to scroll the selected event into view. */
  revealToken: number;
  busy: string | null;
  importError: ImportError | null;
  toasts: Toast[];
}

export interface AppActions {
  loadDemo(): void;
  generate(count: number, seed?: number): void;
  importText(text: string, fileName: string): boolean;
  setBusy(message: string | null): void;
  dismissImportError(): void;
  resetWorkspace(): void;
  toggleDisabled(id: string): void;
  editTimestamp(id: string, value: string): string | null;
  editDependsOn(id: string, value: string): string | null;
  move(id: string, direction: MoveDirection): string | null;
  undo(): void;
  redo(): void;
  setCursor(cursor: number): void;
  step(delta: number): void;
  togglePlay(): void;
  pause(): void;
  setSpeed(speed: Speed): void;
  setFilters(patch: Partial<Filters>): void;
  clearFilters(): void;
  selectEvent(id: string | null): void;
  selectEntity(id: string | null): void;
  revealEvent(id: string): void;
  setTheme(theme: Theme): void;
  toast(message: string, kind?: ToastKind): void;
  dismissToast(id: number): void;
}

export type AppStore = StoreApi<AppState & AppActions>;

function run(ws: Workspace): ProcessResult {
  return processEvents({ sourceEvents: ws.sourceEvents, parseIssues: ws.parseIssues, edits: ws.edits, rank: ws.rank });
}

let toastSeq = 0;

export function createAppStore(initial: Session = DEFAULT_SESSION): AppStore {
  const result = run(initial.workspace);
  const cursor = clampCursor(initial.cursor, result);
  const validEvent = initial.selectedEventId && result.eventById.has(initial.selectedEventId) ? initial.selectedEventId : null;
  const validEntity =
    initial.selectedEntityId && result.stepsByEntity.has(initial.selectedEntityId) ? initial.selectedEntityId : null;

  return createStore<AppState & AppActions>()((set, get) => {
    /** Commits a new workspace snapshot to history and re-runs the engine. */
    const commit = (workspace: Workspace, label: string, extra: Partial<AppState> = {}) => {
      const state = get();
      const history = pushHistory(state.history, workspace, label);
      adopt(history, extra);
    };

    /** Makes `history.present` current, keeping cursor and selection valid. */
    const adopt = (history: History<Workspace>, extra: Partial<AppState> = {}) => {
      const state = get();
      const next = run(history.present.state);
      const selectedEventId =
        extra.selectedEventId !== undefined ? extra.selectedEventId : state.selectedEventId;
      const selectedEntityId =
        extra.selectedEntityId !== undefined ? extra.selectedEntityId : state.selectedEntityId;
      set({
        ...extra,
        history,
        result: next,
        cursor: clampCursor(extra.cursor ?? state.cursor, next),
        selectedEventId: selectedEventId && next.eventById.has(selectedEventId) ? selectedEventId : null,
        selectedEntityId: selectedEntityId && next.stepsByEntity.has(selectedEntityId) ? selectedEntityId : null,
      });
    };

    const applyEdit = (edit: EditResult, label: string): string | null => {
      if (!edit.ok) {
        get().toast(edit.error, 'error');
        return edit.error;
      }
      commit(edit.workspace, label);
      return null;
    };

    const currentWorkspace = () => get().history.present.state;

    const loadNew = (workspace: Workspace, label: string) => {
      commit(workspace, label, {
        cursor: 0,
        playing: false,
        filters: EMPTY_FILTERS,
        selectedEventId: null,
        selectedEntityId: null,
        importError: null,
        busy: null,
      });
    };

    /** Moves the cursor; the selection follows the event just applied. */
    const moveCursor = (target: number, extra: Partial<AppState> = {}) => {
      const { result: r } = get();
      const cursor = clampCursor(target, r);
      const current = cursor > 0 ? r.steps[cursor - 1] : undefined;
      set({
        ...extra,
        cursor,
        selectedEventId: current ? current.eventId : get().selectedEventId,
        selectedEntityId: get().selectedEntityId ?? current?.entityId ?? null,
      });
    };

    return {
      history: createHistory(initial.workspace, 'Restored session'),
      result,
      cursor,
      playing: false,
      speed: initial.speed,
      filters: initial.filters,
      theme: initial.theme,
      selectedEventId: validEvent,
      selectedEntityId: validEntity,
      revealToken: 0,
      busy: null,
      importError: null,
      toasts: [],

      loadDemo() {
        const { sourceEvents, parseIssues } = loadDemoDataset();
        loadNew(createWorkspace('Demo — order pipeline incident', { kind: 'demo' }, sourceEvents, parseIssues), 'Load demo dataset');
        get().toast(`Demo dataset loaded: ${sourceEvents.length} records`, 'success');
      },

      generate(count, seed = 42) {
        const events = generateDataset(count, seed);
        loadNew(
          createWorkspace(`Generated ${count.toLocaleString('en-US')} events (seed ${seed})`, { kind: 'generated', seed, count }, events),
          `Generate ${count} events`,
        );
        get().toast(`Generated ${events.length.toLocaleString('en-US')} events`, 'success');
      },

      importText(text, fileName) {
        const parsed = parseEventText(text, fileName);
        if (parsed.fatal) {
          // The current workspace is deliberately left untouched.
          set({ importError: { fileName, ...parsed.fatal }, busy: null });
          get().toast(`Import failed at line ${parsed.fatal.line}: ${parsed.fatal.message}`, 'error');
          return false;
        }
        loadNew(createWorkspace(fileName, { kind: 'imported', fileName }, parsed.events, parsed.issues), `Import ${fileName}`);
        const rejected = parsed.issues.length;
        get().toast(
          `Imported ${parsed.events.length} events from ${fileName}${rejected ? ` — ${rejected} line${rejected > 1 ? 's' : ''} rejected (see Diagnostics)` : ''}`,
          rejected ? 'warning' : 'success',
        );
        return true;
      },

      setBusy(message) {
        set({ busy: message });
      },

      dismissImportError() {
        set({ importError: null });
      },

      resetWorkspace() {
        const ws = currentWorkspace();
        if (Object.keys(ws.edits).length === 0 && ws.rank === null) {
          get().toast('Workspace has no edits to reset', 'info');
          return;
        }
        commit(resetEdits(ws), 'Reset workspace edits');
        get().toast('All investigation edits were reset (undo with Ctrl+Z)', 'info');
      },

      toggleDisabled(id) {
        const event = get().result.eventById.get(id);
        if (!event) return;
        applyEdit(setDisabled(currentWorkspace(), id, !event.disabled), `${event.disabled ? 'Enable' : 'Disable'} ${id}`);
      },

      editTimestamp(id, value) {
        return applyEdit(setTimestamp(currentWorkspace(), id, value), `Edit timestamp of ${id}`);
      },

      editDependsOn(id, value) {
        return applyEdit(setDependsOn(currentWorkspace(), id, parseDependencyInput(value)), `Edit dependencies of ${id}`);
      },

      move(id, direction) {
        return applyEdit(moveEvent(currentWorkspace(), get().result, id, direction), `Move ${id} ${direction}`);
      },

      undo() {
        const { history } = get();
        if (!canUndo(history)) return;
        const label = history.present.label;
        adopt(undo(history));
        get().toast(`Undo: ${label}`, 'info');
      },

      redo() {
        const { history } = get();
        if (!canRedo(history)) return;
        const next = redo(history);
        adopt(next);
        get().toast(`Redo: ${next.present.label}`, 'info');
      },

      setCursor(target) {
        moveCursor(target);
      },

      step(delta) {
        const { cursor, result: r } = get();
        const target = cursor + delta;
        moveCursor(target, target >= r.steps.length || target <= 0 ? { playing: false } : {});
      },

      togglePlay() {
        const { playing, cursor, result: r } = get();
        if (playing) {
          set({ playing: false });
          return;
        }
        if (r.steps.length === 0) return;
        // Restart from the beginning when the replay already reached the end.
        if (cursor >= r.steps.length) moveCursor(0);
        set({ playing: true });
      },

      pause() {
        set({ playing: false });
      },

      setSpeed(speed) {
        set({ speed });
      },

      setFilters(patch) {
        set({ filters: { ...get().filters, ...patch } });
      },

      clearFilters() {
        set({ filters: EMPTY_FILTERS });
      },

      selectEvent(id) {
        if (id === null) {
          set({ selectedEventId: null });
          return;
        }
        const event = get().result.eventById.get(id);
        if (!event) return;
        set({ selectedEventId: id, selectedEntityId: event.entityId });
      },

      selectEntity(id) {
        set({ selectedEntityId: id && get().result.stepsByEntity.has(id) ? id : null });
      },

      revealEvent(id) {
        const { result: r, filters } = get();
        const event = r.eventById.get(id);
        if (!event) return;
        const index = r.indexById.get(id)!;
        const visible = filterIndices(r, filters).includes(index);
        set({
          selectedEventId: id,
          selectedEntityId: event.entityId,
          revealToken: get().revealToken + 1,
          ...(visible ? {} : { filters: EMPTY_FILTERS }),
        });
        if (!visible) get().toast(`Filters cleared to reveal ${id}`, 'info');
      },

      setTheme(theme) {
        set({ theme });
      },

      toast(message, kind = 'info') {
        const id = ++toastSeq;
        set({ toasts: [...get().toasts.slice(-3), { id, kind, message }] });
      },

      dismissToast(id) {
        set({ toasts: get().toasts.filter((t) => t.id !== id) });
      },
    };
  });
}

export function sessionOf(state: AppState): Session {
  return {
    workspace: state.history.present.state,
    cursor: state.cursor,
    filters: state.filters,
    theme: state.theme,
    speed: state.speed,
    selectedEventId: state.selectedEventId,
    selectedEntityId: state.selectedEntityId,
  };
}
