# EventTrace Studio — Local Event-Stream Forensics Workbench

EventTrace Studio is a 100% client-side, local-first forensics workbench for inspecting, normalizing, repairing, and deterministically replaying out-of-order distributed event streams.

No backend, database, cloud service, API key, or login is required.

---

## Architecture & Directory Structure

The application strictly separates pure domain/engine logic from React UI, history management, and persistence:

```text
src/
├── domain/
│   ├── types.ts              # Canonical event, diagnostic, state, filter, and export types
│   └── stateMachine.ts       # Pure entity lifecycle state transitions & field-level diffing
├── engine/
│   ├── minHeap.ts            # Binary MinHeap for deterministic priority scheduling
│   ├── parser.ts             # JSON & NDJSON parser with line-accurate syntax/schema errors
│   ├── dependencyGraph.ts    # Iterative Tarjan SCC cycle detection & reorder constraint checks
│   ├── processor.ts          # Deduplication, Kahn topo-sort, replay engine, index/timestamp queries
│   └── exporter.ts           # Full investigation JSON report builder
├── data/
│   ├── demoDataset.ts        # Curated 40-event / 6-entity forensics stream with deliberate anomalies
│   └── benchmarkGenerator.ts # Deterministic 5,000-event PRNG generator for stress testing
├── state/
│   ├── history.ts            # Immutable undo/redo stack (50-step depth, branch truncation)
│   ├── workspaceReducer.ts   # Pure workspace state transitions & filter predicate
│   └── useWorkspace.ts       # React hook wiring engine, playback timer, toasts, and persistence
├── persistence/
│   └── storage.ts            # Schema-versioned localStorage save/load with corruption recovery
├── hooks/
│   └── useKeyboardShortcuts.ts # Undo/Redo/Play/Step shortcuts guarded against input focus
├── components/               # Modular UI panels (Header, FilterBar, Diagnostics, Virtualized Timeline,
│                             # Investigation Editor, Entity State Inspector, Replay Controls, Import Modal)
└── styles/                   # Dark/light CSS design tokens and reduced-motion-safe global styles
tests/
├── unit/                     # Vitest unit suites for engine, state machine, parser, history, storage, 5k benchmark
└── integration/              # React Testing Library end-to-end forensics workflow tests
e2e/
└── eventtrace.spec.ts        # Playwright browser E2E suite (workflow, reload persistence, 5k, 768px layout)
```

---

## Replay & Dependency Algorithm

`processEvents(rawEvents, edits, parseErrors)` runs deterministically without mutating inputs:

1. **Deduplication**: Scans raw events in arrival order, keeping the first occurrence of each `id` and emitting a `duplicate_id` (`warning`) diagnostic for subsequent duplicates.
2. **Override Projection**: Applies investigator overrides (`disabled`, `timestamp`, `dependsOn`) cleanly on cloned `EffectiveEvent` records.
3. **Dependency Classification**: Marks missing dependencies (`error`), dependencies pointing to disabled events (`warning`), and propagates transitive upstream blocking via BFS so downstream dependents are never mistakenly applied.
4. **Deterministic Kahn Topological Sort + MinHeap**:
   - Schedulable events enter a `MinHeap` once their active `inDegree` reaches `0`.
   - When multiple events are ready simultaneously (including identical timestamps), priority order is strictly deterministic:
     1. Manual drag-and-drop rank (when present in `customOrder`)
     2. Parsed `timestampMs` ascending
     3. `originalIndex` ascending
     4. ASCII `id` ascending
5. **Sequential State Replay**: Walks the ordered timeline, invoking `applyEventToEntityState` for schedulable events and recording `entityStateBefore`, `entityStateAfter`, `changedFields`, and `outcome` at every step.

Entity state lookup at any timeline cursor index uses binary search over `entityStepIndices` ($O(\log k)$ per entity).

---

## Cycle Detection & Handling

Dependency cycles are detected using an **iterative Tarjan's Strongly Connected Components (SCC)** algorithm (`src/engine/dependencyGraph.ts`) with an explicit frame stack instead of call-stack recursion:

- Prevents stack overflow even on 5,000+ node linear dependency chains.
- Detects both multi-node SCCs (`a -> b -> c -> a`) and self-loops (`v -> v`).
- Traces a readable cycle path for diagnostics, marks all participating nodes and their downstream dependents as blocked (`blocked_cycle` / `blocked_missing_dependency`), and excludes them from state mutation until the investigator breaks the cycle by editing `dependsOn` or disabling an edge.

---

## State, History, & Persistence

- **Undo / Redo (`src/state/history.ts`)**: Maintains `past`, `present`, and `future` snapshots (`MAX_HISTORY_DEPTH = 50`, exceeding the 20-step requirement). Every snapshot deep-clones `WorkspaceEdits` so snapshots never share mutable references. Performing any new edit after undoing truncates `future` immediately.
- **Included in History**: `TOGGLE_DISABLE_EVENT`, `EDIT_TIMESTAMP`, `EDIT_DEPENDS_ON`, `REORDER_EVENT`, `RESET_EVENT_OVERRIDES`, `RESET_WORKSPACE`, and `LOAD_DATASET`.
- **Persistence (`src/persistence/storage.ts`)**: Saves workspace events, edits, cursor, filters, theme, and playback speed under `eventtrace-studio:workspace:v1` (`schemaVersion: 1`). On malformed JSON, unknown schema versions, or invalid event schemas, `loadPersistedWorkspace` falls back safely to a clean default workspace and surfaces a recovery notice rather than crashing.

---

## Design Trade-offs

- **Full recomputation on edit vs. incremental graph patching**: Re-running `processEvents` on every investigation edit keeps state, diagnostics, and downstream consequences 100% consistent with zero stale cache bugs, while still executing in milliseconds for 5,000 events thanks to $O((V + E)\log V)$ heap scheduling and iterative Tarjan SCC.
- **Filter-only visibility**: Filters run strictly as a view projection (`filteredTimeline`) over the canonical `timeline`, ensuring cursor index, entity states, and replay order remain unaffected when events are hidden.
- **Virtualized timeline (`@tanstack/react-virtual`)**: Keeps DOM node count constant regardless of dataset size (40 vs. 5,000 events).

---

## Running Locally

Requires **Node.js 20+**. No API keys, backend services, or accounts are needed.

```bash
npm install
npm run dev
```

---

## Verification & Testing

Run TypeScript strict check, unit + integration tests, and production build:

```bash
npm run typecheck
npm test
npm run build
```

Run Playwright E2E tests (install Chromium on first run if needed):

```bash
npx playwright install chromium
npm run test:e2e
```
