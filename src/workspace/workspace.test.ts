import { describe, expect, it } from 'vitest';
import type { SourceEvent, TraceEvent } from '../domain/types';
import { processEvents } from '../engine/process';
import { generateDataset } from '../data/generate';
import { buildReport } from './export';
import { EMPTY_FILTERS, filterIndices } from './filters';
import { canRedo, canUndo, createHistory, pushHistory, redo, undo } from './history';
import { DEFAULT_SESSION, loadSession, saveSession, SCHEMA_VERSION, serializeSession, STORAGE_KEY, type Session } from './persistence';
import { canMove, createWorkspace, moveEvent, resetEdits, setDependsOn, setDisabled, setTimestamp, type Workspace } from './workspace';

const T0 = '2026-01-15T10:00:00.000Z';

function src(events: TraceEvent[]): SourceEvent[] {
  return events.map((event, i) => ({ event, line: i + 1, sourceIndex: i }));
}

function makeWorkspace(): Workspace {
  return createWorkspace(
    'test',
    { kind: 'imported', fileName: 'test.ndjson' },
    src([
      { id: 'a', entityId: 'o1', type: 'ORDER_CREATED', timestamp: T0, dependsOn: [], payload: {} },
      { id: 'n1', entityId: 'o1', type: 'NOTE_ADDED', timestamp: '2026-01-15T10:01:00.000Z', dependsOn: [], payload: {} },
      { id: 'n2', entityId: 'o2', type: 'NOTE_ADDED', timestamp: '2026-01-15T10:01:00.000Z', dependsOn: [], payload: {} },
      { id: 'p', entityId: 'o1', type: 'PAYMENT_AUTHORIZED', timestamp: '2026-01-15T10:01:00.000Z', dependsOn: ['a'], payload: {} },
    ]),
  );
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value as object).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}

describe('workspace edits', () => {
  it('never mutates the previous workspace (safe for shared history snapshots)', () => {
    const ws = deepFreeze(makeWorkspace());
    const r1 = setDisabled(ws, 'a', true);
    const r2 = setTimestamp(ws, 'a', '2026-01-15T09:00:00Z');
    const r3 = setDependsOn(ws, 'p', ['a', 'n1']);
    expect(r1.ok && r2.ok && r3.ok).toBe(true);
    expect(ws.edits).toEqual({});
    if (r2.ok) expect(r2.workspace.edits['a']).toEqual({ timestamp: '2026-01-15T09:00:00.000Z' });
  });

  it('drops an edit when the value returns to the original', () => {
    const ws = makeWorkspace();
    const disabled = setDisabled(ws, 'a', true);
    expect(disabled.ok).toBe(true);
    if (!disabled.ok) return;
    const enabled = setDisabled(disabled.workspace, 'a', false);
    expect(enabled.ok && enabled.workspace.edits).toEqual({});
  });

  it('rejects invalid timestamps and unknown events', () => {
    const ws = makeWorkspace();
    expect(setTimestamp(ws, 'a', 'not a date')).toMatchObject({ ok: false });
    expect(setDisabled(ws, 'ghost', true)).toMatchObject({ ok: false });
  });

  it('allows reordering only unconstrained events with the same timestamp', () => {
    const ws = makeWorkspace();
    const result = processEvents({ sourceEvents: ws.sourceEvents });
    expect(result.events.map((e) => e.id)).toEqual(['a', 'n1', 'n2', 'p']);
    expect(canMove(result, 'n1', 'earlier')).toMatchObject({ ok: false, reason: expect.stringContaining('different timestamp') });
    expect(canMove(result, 'n2', 'earlier')).toEqual({ ok: true, neighbourId: 'n1' });

    const moved = moveEvent(ws, result, 'n2', 'earlier');
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    const after = processEvents({ sourceEvents: moved.workspace.sourceEvents, rank: moved.workspace.rank });
    expect(after.events.map((e) => e.id)).toEqual(['a', 'n2', 'n1', 'p']);
  });

  it('refuses to reorder events linked by a dependency', () => {
    const ws = makeWorkspace();
    const withDep = setDependsOn(ws, 'p', ['a', 'n2']);
    if (!withDep.ok) throw new Error('setup failed');
    const result = processEvents({ sourceEvents: withDep.workspace.sourceEvents, edits: withDep.workspace.edits });
    expect(result.events.map((e) => e.id)).toEqual(['a', 'n1', 'n2', 'p']);
    expect(canMove(result, 'p', 'earlier')).toMatchObject({ ok: false, reason: expect.stringContaining('dependency') });
  });

  it('reset clears edits and order', () => {
    const ws = { ...makeWorkspace(), edits: { a: { disabled: true } }, rank: ['n2', 'n1'] };
    expect(resetEdits(ws)).toMatchObject({ edits: {}, rank: null });
  });
});

describe('history', () => {
  it('undoes and redoes snapshots', () => {
    let h = createHistory(0);
    h = pushHistory(h, 1, 'one');
    h = pushHistory(h, 2, 'two');
    h = undo(h);
    expect(h.present.state).toBe(1);
    h = undo(h);
    expect(h.present.state).toBe(0);
    expect(canUndo(h)).toBe(false);
    h = redo(h);
    expect(h.present.state).toBe(1);
    expect(canRedo(h)).toBe(true);
  });

  it('drops the redo branch after a new edit', () => {
    let h = createHistory('s0');
    for (let i = 1; i <= 5; i++) h = pushHistory(h, `s${i}`, `edit ${i}`);
    h = undo(undo(undo(h)));
    expect(h.present.state).toBe('s2');
    expect(h.future).toHaveLength(3);
    h = pushHistory(h, 'branch', 'new edit');
    expect(h.future).toHaveLength(0);
    expect(canRedo(h)).toBe(false);
    expect(redo(h)).toBe(h);
    expect(undo(h).present.state).toBe('s2');
  });

  it('keeps at least 20 undo steps and caps memory', () => {
    let h = createHistory(0, 'init', 25);
    for (let i = 1; i <= 40; i++) h = pushHistory(h, i, `edit ${i}`);
    let steps = 0;
    while (canUndo(h)) {
      h = undo(h);
      steps++;
    }
    expect(steps).toBe(25);
    expect(h.present.state).toBe(15);
  });

  it('works with real workspace snapshots without sharing mutable state', () => {
    const ws0 = deepFreeze(makeWorkspace());
    let h = createHistory(ws0);
    const e1 = setDisabled(ws0, 'a', true);
    if (!e1.ok) throw new Error();
    h = pushHistory(h, deepFreeze(e1.workspace), 'disable a');
    const e2 = setTimestamp(h.present.state, 'n1', '2026-01-15T12:00:00.000Z');
    if (!e2.ok) throw new Error();
    h = pushHistory(h, deepFreeze(e2.workspace), 'move n1');
    h = undo(h);
    expect(h.present.state.edits).toEqual({ a: { disabled: true } });
    h = undo(h);
    expect(h.present.state).toBe(ws0);
    h = redo(redo(h));
    expect(h.present.state.edits).toEqual({ a: { disabled: true }, n1: { timestamp: '2026-01-15T12:00:00.000Z' } });
  });
});

describe('persistence', () => {
  const session: Session = {
    ...DEFAULT_SESSION,
    workspace: { ...makeWorkspace(), edits: { a: { disabled: true } }, rank: ['n2', 'n1'] },
    cursor: 3,
    theme: 'light',
    speed: 2,
    filters: { ...EMPTY_FILTERS, query: 'note' },
    selectedEventId: 'n1',
  };

  it('round-trips a session', () => {
    const storage = memoryStorage();
    expect(saveSession(storage, session)).toBe(true);
    const { session: loaded, warning } = loadSession(storage);
    expect(warning).toBeNull();
    expect(loaded.cursor).toBe(3);
    expect(loaded.theme).toBe('light');
    expect(loaded.speed).toBe(2);
    expect(loaded.filters.query).toBe('note');
    expect(loaded.workspace.edits).toEqual({ a: { disabled: true } });
    expect(loaded.workspace.rank).toEqual(['n2', 'n1']);
    expect(loaded.workspace.sourceEvents.map((s) => s.event)).toEqual(session.workspace.sourceEvents.map((s) => s.event));
  });

  it('stores generated datasets as a recipe instead of 5,000 events', () => {
    const ws = createWorkspace('gen', { kind: 'generated', seed: 9, count: 5000 }, generateDataset(5000, 9));
    const json = serializeSession({ ...DEFAULT_SESSION, workspace: ws });
    expect(json.length).toBeLessThan(2000);
    const { session: loaded } = loadSession(memoryStorage({ [STORAGE_KEY]: json }));
    expect(loaded.workspace.sourceEvents).toEqual(ws.sourceEvents);
  });

  it.each([
    ['invalid JSON', '{"schemaVersion": 1, "workspace": '],
    ['a JSON primitive', '42'],
    ['an old schema version', JSON.stringify({ schemaVersion: 0, workspace: {} })],
    ['a future schema version', JSON.stringify({ schemaVersion: SCHEMA_VERSION + 1 })],
  ])('falls back safely on %s', (_label, raw) => {
    const { session: loaded, warning } = loadSession(memoryStorage({ [STORAGE_KEY]: raw }));
    expect(loaded).toEqual(DEFAULT_SESSION);
    expect(warning).toEqual(expect.any(String));
  });

  it('discards a tampered workspace but keeps valid preferences', () => {
    const raw = JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      theme: 'light',
      speed: 4,
      workspace: { name: 'x', source: { kind: 'imported' }, events: [{ event: { id: 1 } }], edits: {} },
    });
    const { session: loaded, warning } = loadSession(memoryStorage({ [STORAGE_KEY]: raw }));
    expect(warning).toContain('could not be restored');
    expect(loaded.workspace.sourceEvents).toEqual([]);
    expect(loaded.theme).toBe('light');
    expect(loaded.speed).toBe(4);
  });

  it('sanitises odd field values instead of crashing', () => {
    const raw = JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      theme: 'neon',
      speed: 99,
      cursor: 'x',
      filters: { type: 'NOPE', severity: 'fatal', query: 5 },
      workspace: { source: { kind: 'demo' }, edits: { 'evt-001': { disabled: 'yes', timestamp: 'never' } }, rank: 'nope' },
    });
    const { session: loaded, warning } = loadSession(memoryStorage({ [STORAGE_KEY]: raw }));
    expect(warning).toBeNull();
    expect(loaded.theme).toBe('dark');
    expect(loaded.speed).toBe(1);
    expect(loaded.cursor).toBe(0);
    expect(loaded.filters).toEqual(EMPTY_FILTERS);
    expect(loaded.workspace.edits).toEqual({});
    expect(loaded.workspace.rank).toBeNull();
    expect(loaded.workspace.sourceEvents.length).toBeGreaterThanOrEqual(35);
  });

  it('survives storage that throws', () => {
    const throwing = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(loadSession(throwing).session).toEqual(DEFAULT_SESSION);
    expect(saveSession(throwing, session)).toBe(false);
  });
});

describe('filters and export', () => {
  it('filters only the view: replay order and state are untouched', () => {
    const ws = makeWorkspace();
    const result = processEvents({ sourceEvents: ws.sourceEvents });
    const snapshot = JSON.stringify(result.steps);
    expect(filterIndices(result, { ...EMPTY_FILTERS, entityId: 'o2' })).toEqual([2]);
    expect(filterIndices(result, { ...EMPTY_FILTERS, type: 'NOTE_ADDED', query: 'n1' })).toEqual([1]);
    expect(JSON.stringify(result.steps)).toBe(snapshot);
  });

  it('builds a complete investigation report', () => {
    const ws = { ...makeWorkspace(), edits: { n1: { disabled: true } } };
    const result = processEvents({ sourceEvents: ws.sourceEvents, edits: ws.edits });
    const report = buildReport(ws, result, 2, new Date('2026-03-01T00:00:00.000Z'));
    expect(report.schemaVersion).toBe(1);
    expect(report.exportedAt).toBe('2026-03-01T00:00:00.000Z');
    expect(report.originalEvents).toHaveLength(4);
    expect(report.userChanges.edits).toEqual([{ eventId: 'n1', field: 'disabled', from: false, to: true }]);
    expect(report.replayOrder.map((r) => r.eventId)).toEqual(['a', 'n1', 'n2', 'p']);
    expect(report.replayOrder[1]!.outcome).toBe('disabled');
    expect(report.finalStates['o1']!.status).toBe('payment_authorized');
    expect(Array.isArray(report.diagnostics)).toBe(true);
  });
});
