import { describe, expect, it } from 'vitest';
import { DEMO_EVENTS } from '../../src/data/demoDataset';
import { createEmptyEdits } from '../../src/engine/processor';
import {
  canRedo,
  canUndo,
  createHistory,
  pushHistory,
  redoHistory,
  undoHistory,
} from '../../src/state/history';
import {
  createDefaultPersistedWorkspace,
  loadPersistedWorkspace,
  savePersistedWorkspace,
  STORAGE_KEY,
} from '../../src/persistence/storage';
import {
  createInitialWorkspaceState,
  workspaceReducer,
} from '../../src/state/workspaceReducer';

describe('History undo/redo and persistence fallback', () => {
  it('supports >= 25 sequential undo/redo operations and drops redo branch on new edit', () => {
    let history = createHistory({
      datasetName: 'demo',
      rawEvents: DEMO_EVENTS.slice(0, 5),
      edits: createEmptyEdits(),
    });

    for (let i = 1; i <= 25; i += 1) {
      history = pushHistory(history, {
        datasetName: 'demo',
        rawEvents: DEMO_EVENTS.slice(0, 5),
        edits: {
          overrides: {
            'evt-001': {
              timestamp: `2026-01-15T10:${String(i).padStart(2, '0')}:00.000Z`,
            },
          },
          customOrder: [],
        },
      });
    }

    expect(canUndo(history)).toBe(true);
    expect(canRedo(history)).toBe(false);

    // Undo 25 times back to initial snapshot
    for (let i = 0; i < 25; i += 1) {
      history = undoHistory(history);
    }
    expect(canUndo(history)).toBe(false);
    expect(history.present.edits.overrides['evt-001']).toBeUndefined();

    // Redo 5 steps
    for (let i = 0; i < 5; i += 1) {
      history = redoHistory(history);
    }
    expect(history.present.edits.overrides['evt-001']?.timestamp).toBe(
      '2026-01-15T10:05:00.000Z'
    );
    expect(canRedo(history)).toBe(true);

    // New edit must discard the remaining redo branch and never mutate older snapshots
    const savedPastTimestamp =
      history.past[history.past.length - 1]?.edits.overrides['evt-001']?.timestamp;
    history = pushHistory(history, {
      datasetName: 'demo',
      rawEvents: DEMO_EVENTS.slice(0, 5),
      edits: {
        overrides: {
          'evt-001': { disabled: true },
        },
        customOrder: [],
      },
    });
    expect(canRedo(history)).toBe(false);
    expect(
      history.past[history.past.length - 2]?.edits.overrides['evt-001']?.timestamp
    ).toBe(savedPastTimestamp);
  });

  it('includes workspace reset in undo/redo history', () => {
    const initial = createInitialWorkspaceState({
      ...createDefaultPersistedWorkspace(),
      datasetName: 'demo',
      rawEvents: DEMO_EVENTS.slice(0, 5),
      cursor: 4,
    });
    const edited = workspaceReducer(initial, {
      type: 'TOGGLE_DISABLE_EVENT',
      eventId: 'evt-002',
    });
    expect(edited.history.present.edits.overrides['evt-002']?.disabled).toBe(true);

    const reset = workspaceReducer(edited, { type: 'RESET_WORKSPACE' });
    expect(reset.history.present.edits.overrides).toEqual({});

    const undone = workspaceReducer(reset, { type: 'UNDO' });
    expect(undone.history.present.edits.overrides['evt-002']?.disabled).toBe(true);
  });

  it('recovers safely from corrupted JSON, wrong schema version, and invalid events in localStorage', () => {
    const mockStorage = new Map<string, string>();
    const fakeStorage: Storage = {
      get length() {
        return mockStorage.size;
      },
      clear: () => mockStorage.clear(),
      getItem: (k) => mockStorage.get(k) ?? null,
      key: (i) => Array.from(mockStorage.keys())[i] ?? null,
      removeItem: (k) => {
        mockStorage.delete(k);
      },
      setItem: (k, v) => {
        mockStorage.set(k, v);
      },
    };

    // 1. Corrupt JSON
    fakeStorage.setItem(STORAGE_KEY, '{corrupt-json');
    const r1 = loadPersistedWorkspace(fakeStorage);
    expect(r1.recoveredFromCorruption).toBe(true);
    expect(r1.state.rawEvents).toEqual([]);

    // 2. Wrong schema version
    fakeStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ schemaVersion: 999, rawEvents: [] })
    );
    const r2 = loadPersistedWorkspace(fakeStorage);
    expect(r2.recoveredFromCorruption).toBe(true);

    // 3. Invalid event shape
    fakeStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        rawEvents: [{ id: 'bad-only-id' }],
      })
    );
    const r3 = loadPersistedWorkspace(fakeStorage);
    expect(r3.recoveredFromCorruption).toBe(true);

    // 4. Valid save/load roundtrip
    const validPayload = {
      ...createDefaultPersistedWorkspace(),
      datasetName: 'saved-demo',
      rawEvents: DEMO_EVENTS.slice(0, 4),
      cursor: 2,
      theme: 'light' as const,
    };
    const saveRes = savePersistedWorkspace(validPayload, fakeStorage);
    expect(saveRes.ok).toBe(true);

    const r4 = loadPersistedWorkspace(fakeStorage);
    expect(r4.recoveredFromCorruption).toBe(false);
    expect(r4.state.datasetName).toBe('saved-demo');
    expect(r4.state.rawEvents).toHaveLength(4);
    expect(r4.state.cursor).toBe(2);
    expect(r4.state.theme).toBe('light');
  });
});
