# EventTrace Studio — Local Event-Stream Forensics Workbench

EventTrace Studio is a fully client-side tool for investigating order-pipeline event logs. You can load or generate JSON/NDJSON event streams, see how they are normalised and replayed, find what is broken (duplicates, missing or cyclic dependencies, invalid state transitions) and try "what if" edits (disable, retime, re-link or reorder events). Every edit can be undone, and you can export a JSON investigation report.

There is no backend, no cloud service and no API key. Everything runs in the browser and is persisted to `localStorage`.

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173
```

Requires **Node.js 20.19+** (Vite 8 / Vitest 4 minimum; tested on Node 26).

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run typecheck` | `tsc --noEmit` (strict mode) |
| `npm test` | Vitest: engine/workspace unit tests + Testing Library integration test |
| `npm run build` | Typecheck + production bundle in `dist/` |
| `npm run preview` | Serve the production bundle |
| `npm run test:e2e` | Playwright end-to-end tests (builds + serves the production bundle itself) |

The first E2E run needs a browser. Install it once with:

```bash
npx playwright install chromium
```

## Features

- **Workspace**: *Load demo dataset* (37 unique events and 5 orders, with every anomaly planted on purpose), import of `.json` / `.ndjson` / `.jsonl`, and *Generate* 5,000 / 10,000 / 20,000 deterministic events.
  - When an import is broken, it reports the line number and the reason, and the current workspace stays untouched.
  - Invalid lines in an otherwise valid file are imported as *Parse error* diagnostics.
- **Processing engine** (pure TypeScript, no React): validation, dedupe (first occurrence wins), dependency graph, iterative cycle detection, deterministic replay order, state-machine replay, and diagnostics with `error` / `warning` / `info` severity.
- **Timeline explorer**:
  - Replay controls: play, pause, step back/forward, reset, a scrubber, and 0.5x / 1x / 2x / 4x speed.
  - The current event is highlighted and scrolled into view.
  - Filters (entity, type, severity, keyword) only change what is shown.
  - The list is virtualised, so it stays fast with 5,000+ rows.
- **Entity state inspector**: shows the state at the cursor and highlights the fields changed by that entity's last applied event. For the selected event it shows a before/after diff, with a *changed only* toggle and a formatted JSON view.
- **Diagnostics panel**: groups problems as Parse error, Duplicate ID, Missing dependency, Dependency cycle, Invalid transition, Unsatisfied dependency and Out-of-order arrival, and shows totals per severity. Clicking a diagnostic selects the event and scrolls it into view (filters are cleared if they hid it).
  - Severity always has an icon and a text label, so it never relies on colour alone.
- **Investigation editing**: enable/disable an event, edit its timestamp, edit `dependsOn`, and *Move earlier / later* (a keyboard-accessible reorder; see trade-offs). Every edit re-runs the engine immediately.
- **Undo/redo**:
  - Keeps 100 snapshots. The redo branch is discarded after a new edit.
  - Edits, reorders, resets and dataset loads are all undoable.
- **Keyboard shortcuts**:
  - `Ctrl/Cmd+Z` undoes, and `Ctrl+Y` or `Cmd+Shift+Z` redoes.
  - `Space` plays/pauses, and `←` / `→` step through the timeline.
  - They are ignored while focus is in an `input`, `textarea`, `select` or `contenteditable` element.
- **Persistence**:
  - Saves the workspace, edits, cursor, filters, theme, speed and selection to `localStorage`.
  - Corrupt JSON, an unknown schema version or tampered data fall back to defaults with a warning toast. The page never goes blank.
- **Export**: a JSON report containing:
  - schema version and export time
  - the original events
  - user changes (edits plus custom order)
  - the final replay order with each outcome
  - the final state per entity
  - all diagnostics
- **UI**:
  - Dark and light themes.
  - Desktop-first layout; at 768 px the inspector moves below the timeline.
  - Toasts, plus empty, busy, error and "not yet replayed" states.
  - Visible focus rings and 120–250 ms transitions that respect `prefers-reduced-motion`.
  - An error boundary with a "reset saved session" escape hatch.

## Architecture

```
src/
  domain/          Types and the order state machine (pure)
    types.ts         TraceEvent, EffectiveEvent, Diagnostic, EntityState, ReplayStep …
    transitions.ts   transition rules + applyTransition (never mutates)
  engine/          Processing engine — framework-free, fully unit tested
    parse.ts         JSON / NDJSON parsing, validation, line numbers
    graph.ts         dedupe, applyEdits, dependency graph, iterative Tarjan SCC
    order.ts         deterministic replay order
    process.ts       pipeline + replay, entityStateAt / replayTo / cursorAtTime
    diff.ts          before/after field diff
  workspace/       Document model around the engine (pure)
    workspace.ts     immutable edit operations, reorder rules
    history.ts       generic undo/redo
    filters.ts       view-only filtering
    persistence.ts   localStorage schema, validation and fallback
    export.ts        investigation report
  data/            demo dataset + seeded generator
  store/           zustand store (actions call the pure modules) + React context
  hooks/           keyboard shortcuts, playback timer, persistence, commands
  components/      React UI (CSS Modules)
  test/            Testing Library integration test, test setup
e2e/               Playwright end-to-end tests
```

Data flows one way. The **workspace** (source events + edits + custom order) is the only thing that is edited or saved in history. The **ProcessResult** is always derived from it by `processEvents()`. The UI reads the result, plus the cursor, filters and selection, which are view state and never part of history.

### Replay order

Events are sorted by these keys, each one breaking ties in the previous:

1. **Timestamp** as epoch milliseconds, so `…00Z` and `…00.000Z` count as equal.
2. **Dependencies inside a group of equal timestamps.** Kahn's algorithm runs on the edges inside the group. Its ready queue is ordered by key 3, then key 4.
3. **Original appearance order** (the *rank*). This is the source position, or the user's custom order after reordering.
4. **Event id**, ascending.

Every comparison is total, so the result never depends on sort stability, and it is identical across reloads. The demo shows this: `evt-013` arrives before `evt-012` but depends on it at the same timestamp, and it is replayed after it.

Dependencies across *different* timestamps do not reorder events, because time stays authoritative. If an event depends on something scheduled later, it is **blocked** during replay and reported as *Unsatisfied dependency: X is scheduled later*.

### Replay and state

Replay walks the order once and records, per step:

- the outcome: `applied`, `rejected` (invalid transition), `blocked` (cycle, missing or unsatisfied dependency) or `disabled`
- the entity state before and after the step

The state machine is expressed on flags (`created`, `paymentAuthorized`, `packed`, `shipped`, `cancelled`, `refunded`), so rules such as "refund after authorization *or* shipment" stay simple. `NOTE_ADDED` never changes the business status. A payload `status` field is informational and never overrides the derived status.

Each entity keeps a sorted list of the steps applied to it, so `entityStateAt(result, entity, cursor)` is a binary search. Moving the cursor is O(log n) and needs no recomputation.

The engine runs from scratch on every workspace change (about 10–30 ms for 5,000 events). This is a deliberate choice: **editing an event in the past can never leave a stale cache behind**, because there is no cache to invalidate.

### Cycle handling

`findCycles` is an **iterative** Tarjan SCC (an explicit work stack, no recursion). It is tested on a 20,000-node cycle.

- Every member of an SCC larger than one node, and every self-loop, gets a `dependency-cycle` error that lists the whole cycle.
- Cycle members are never applied; they are blocked.
- Their dependents become *unsatisfied*.
- Edges that touch cycle members are ignored for ordering, so Kahn's algorithm always terminates.

### State and history

- The store is **zustand** with fine-grained selectors, so stepping the cursor only re-renders the components that read the cursor. Timeline rows are memoised, and only the rows in the viewport are mounted.
- The workspace is immutable. Edit operations return new objects and share unchanged parts, and history stores references to these snapshots. Tests deep-freeze snapshots to prove nothing is mutated.
- `pushHistory` clears `future`, which is the branching rule. The history is capped at 100 entries.
- The cursor, filters and selection are not undoable, because they are navigation, not edits. After an undo, the cursor is clamped and a selection that no longer exists is dropped.

### Persistence

The key is `eventtrace-studio:session` and the schema is `schemaVersion: 1`.

- Demo and generated datasets are stored as a *recipe* (`{kind: 'generated', seed, count}`) and rebuilt deterministically. 5,000 events take under 2 KB in `localStorage`.
- Imported events are stored as they are and re-validated when loaded.
- If a write fails (quota or private mode), one warning toast is shown and the app keeps working.

## Trade-offs

- **Reordering is "move earlier / later" (a swap with the neighbour in replay order), not free drag-and-drop.**
  - A move is allowed only when both events share a timestamp and neither depends on the other, even indirectly.
  - Moving across timestamps would contradict the ordering rules. Use a timestamp edit for that; the disabled button's tooltip says why.
  - The new rank is the current replay order with the two events swapped, so re-sorting reproduces exactly that order.
- **Only the first occurrence of a duplicate id is editable.** Dropped duplicates are visible only as diagnostics, with their source line.
- **Missing and cyclic dependencies block the event**, rather than applying it with a warning. A forensics tool should never show state that the stream itself does not justify.
- **Full recomputation instead of incremental replay**: simpler and impossible to get stale, at the cost of about 20 ms per edit on 5,000 events.
- **Snapshot history instead of command/inverse history**: trivially correct, and cheap thanks to structural sharing. The 5,000 source events are shared by every snapshot.

## Testing

- `src/engine/engine.test.ts` covers:
  - dedupe (first occurrence wins)
  - stable ordering with equal timestamps (dependency → appearance → id), plus custom rank
  - missing dependencies
  - cycles (including a 20,000-node chain)
  - unsatisfied dependencies, and invalid transitions with the full lifecycle matrix
  - replay to a mid-timeline index or time, and recomputation after a past edit
  - no input mutation
  - parsing with line numbers
  - the demo dataset's planted anomalies, and 5,000-event performance
- `src/workspace/workspace.test.ts` covers:
  - immutable edits and reorder rules
  - undo/redo, discarding the redo branch, and the history cap
  - persistence round-trips, the generated-dataset recipe, and fallback for corrupt or old-schema data, tampered data and throwing storage
  - view-only filtering
  - the export report
- `src/hooks/useKeyboardShortcuts.test.ts` covers the shortcut mapping and suppression inside `input`, `textarea`, `select` and `contenteditable`.
- `src/test/App.integration.test.tsx` (Testing Library) covers:
  - **load demo → click diagnostic → disable faulty event → undo → redo → move the timeline → check the state inspector**
  - filters that don't affect replay
  - failed imports that keep the workspace
  - reload and restore
  - corrupt storage
- `e2e/investigation.spec.ts` (Playwright, production build) covers:
  - the same main flow in a real browser, plus persistence after reload
  - playback combined with filters
  - responsiveness with 5,000 events
  - import errors and corrupt storage
  - the 768 px layout (no horizontal overflow)
  - asserting that no console errors occur
