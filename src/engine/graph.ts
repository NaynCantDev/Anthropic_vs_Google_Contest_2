import type { EffectiveEvent, EventEdit, SourceEvent } from '../domain/types';
import { parseTimestamp } from './parse';

export interface DuplicateRecord {
  id: string;
  kept: SourceEvent;
  dropped: SourceEvent;
}

/** Keeps the first occurrence of every id; later occurrences are reported. */
export function dedupe(source: readonly SourceEvent[]): { unique: SourceEvent[]; duplicates: DuplicateRecord[] } {
  const firstById = new Map<string, SourceEvent>();
  const unique: SourceEvent[] = [];
  const duplicates: DuplicateRecord[] = [];
  for (const item of source) {
    const kept = firstById.get(item.event.id);
    if (kept) {
      duplicates.push({ id: item.event.id, kept, dropped: item });
    } else {
      firstById.set(item.event.id, item);
      unique.push(item);
    }
  }
  return { unique, duplicates };
}

/** Produces new event objects with the user's edits applied; inputs are untouched. */
export function applyEdits(
  unique: readonly SourceEvent[],
  edits: Readonly<Record<string, EventEdit>>,
): EffectiveEvent[] {
  return unique.map(({ event, line, sourceIndex }) => {
    const edit = edits[event.id];
    const timestamp = edit?.timestamp ?? event.timestamp;
    // Edits are validated before they are stored, but persisted data may be
    // tampered with: fall back to the original timestamp if it is unusable.
    const editedTime = parseTimestamp(timestamp);
    const effectiveTimestamp = editedTime === null ? event.timestamp : timestamp;
    return {
      id: event.id,
      entityId: event.entityId,
      type: event.type,
      timestamp: effectiveTimestamp,
      dependsOn: [...(edit?.dependsOn ?? event.dependsOn)],
      payload: event.payload,
      disabled: edit?.disabled ?? false,
      time: editedTime ?? (parseTimestamp(event.timestamp) as number),
      sourceIndex,
      line,
      edited: edit !== undefined && Object.keys(edit).length > 0,
    };
  });
}

export interface DependencyGraph {
  /** Dependencies that exist in the dataset, per event id. */
  deps: Map<string, string[]>;
  /** Reverse edges: who depends on an event. */
  dependents: Map<string, string[]>;
  /** Dependencies that reference ids that do not exist. */
  missing: Map<string, string[]>;
}

export function buildGraph(events: readonly EffectiveEvent[]): DependencyGraph {
  const ids = new Set(events.map((e) => e.id));
  const deps = new Map<string, string[]>();
  const dependents = new Map<string, string[]>();
  const missing = new Map<string, string[]>();
  for (const e of events) dependents.set(e.id, []);
  for (const e of events) {
    const present: string[] = [];
    const absent: string[] = [];
    for (const d of e.dependsOn) (ids.has(d) ? present : absent).push(d);
    deps.set(e.id, present);
    if (absent.length) missing.set(e.id, absent);
    for (const d of present) dependents.get(d)?.push(e.id);
  }
  return { deps, dependents, missing };
}

/**
 * Finds all dependency cycles using an iterative Tarjan SCC algorithm (no
 * recursion, so a 5,000-event chain cannot overflow the call stack).
 * Returns each cycle as a list of event ids (strongly connected components of
 * size > 1, plus self-loops), with ids sorted for deterministic output.
 */
export function findCycles(nodeIds: readonly string[], deps: ReadonlyMap<string, readonly string[]>): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  let counter = 0;

  for (const root of nodeIds) {
    if (index.has(root)) continue;
    // Each frame remembers which neighbour to visit next.
    const work: { node: string; next: number }[] = [{ node: root, next: 0 }];
    index.set(root, counter);
    low.set(root, counter);
    counter++;
    stack.push(root);
    onStack.add(root);

    while (work.length) {
      const frame = work[work.length - 1]!;
      const neighbours = deps.get(frame.node) ?? [];
      if (frame.next < neighbours.length) {
        const next = neighbours[frame.next++]!;
        if (!index.has(next)) {
          index.set(next, counter);
          low.set(next, counter);
          counter++;
          stack.push(next);
          onStack.add(next);
          work.push({ node: next, next: 0 });
        } else if (onStack.has(next)) {
          low.set(frame.node, Math.min(low.get(frame.node)!, index.get(next)!));
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) low.set(parent.node, Math.min(low.get(parent.node)!, low.get(frame.node)!));
      if (low.get(frame.node) === index.get(frame.node)) {
        const component: string[] = [];
        let member: string;
        do {
          member = stack.pop()!;
          onStack.delete(member);
          component.push(member);
        } while (member !== frame.node);
        const selfLoop = component.length === 1 && (deps.get(frame.node) ?? []).includes(frame.node);
        if (component.length > 1 || selfLoop) cycles.push(component.sort());
      }
    }
  }
  return cycles.sort((a, b) => (a[0]! < b[0]! ? -1 : a[0]! > b[0]! ? 1 : 0));
}

/** True when `from` (transitively) depends on `to`. Iterative BFS. */
export function dependsTransitively(
  from: string,
  to: string,
  deps: ReadonlyMap<string, readonly string[]>,
): boolean {
  const seen = new Set<string>([from]);
  const queue = [from];
  while (queue.length) {
    const current = queue.shift()!;
    for (const d of deps.get(current) ?? []) {
      if (d === to) return true;
      if (!seen.has(d)) {
        seen.add(d);
        queue.push(d);
      }
    }
  }
  return false;
}
