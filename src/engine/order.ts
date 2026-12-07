import type { EffectiveEvent } from '../domain/types';

/**
 * Builds the rank lookup used as the "original appearance order" tie-breaker.
 * `rank` is the user's reordered sequence (if any); events that are not in it
 * fall back to their source position, then to their id.
 */
export function buildRank(events: readonly EffectiveEvent[], rank: readonly string[] | null): Map<string, number> {
  const map = new Map<string, number>();
  if (rank) {
    rank.forEach((id, i) => {
      if (!map.has(id)) map.set(id, i);
    });
  }
  const offset = rank ? rank.length : 0;
  for (const e of events) if (!map.has(e.id)) map.set(e.id, offset + e.sourceIndex);
  return map;
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Deterministic replay order:
 *   1. ascending timestamp (epoch ms, so equivalent ISO spellings tie);
 *   2. inside a group of equal timestamps, dependencies before dependents
 *      (Kahn's algorithm restricted to edges inside the group);
 *   3. otherwise original appearance order (rank);
 *   4. otherwise id ascending.
 * Every comparison is total, so the result never depends on sort stability.
 * Edges touching cycle members are ignored for ordering — those events are
 * reported as errors and blocked during replay instead.
 */
export function computeReplayOrder(
  events: readonly EffectiveEvent[],
  deps: ReadonlyMap<string, readonly string[]>,
  rank: ReadonlyMap<string, number>,
  cycleMembers: ReadonlySet<string>,
): EffectiveEvent[] {
  const rankOf = (e: EffectiveEvent) => rank.get(e.id) ?? Number.MAX_SAFE_INTEGER;
  const byPriority = (a: EffectiveEvent, b: EffectiveEvent) => rankOf(a) - rankOf(b) || compareIds(a.id, b.id);
  const sorted = [...events].sort((a, b) => a.time - b.time || byPriority(a, b));

  const result: EffectiveEvent[] = [];
  let start = 0;
  while (start < sorted.length) {
    let end = start + 1;
    while (end < sorted.length && sorted[end]!.time === sorted[start]!.time) end++;
    const group = sorted.slice(start, end);
    if (group.length === 1) result.push(group[0]!);
    else result.push(...orderGroup(group, deps, cycleMembers, byPriority));
    start = end;
  }
  return result;
}

function orderGroup(
  group: EffectiveEvent[],
  deps: ReadonlyMap<string, readonly string[]>,
  cycleMembers: ReadonlySet<string>,
  byPriority: (a: EffectiveEvent, b: EffectiveEvent) => number,
): EffectiveEvent[] {
  const inGroup = new Map(group.map((e) => [e.id, e]));
  const indegree = new Map<string, number>();
  const dependents = new Map<string, EffectiveEvent[]>();
  for (const e of group) {
    indegree.set(e.id, 0);
    dependents.set(e.id, []);
  }
  for (const e of group) {
    if (cycleMembers.has(e.id)) continue;
    for (const d of deps.get(e.id) ?? []) {
      if (!inGroup.has(d) || cycleMembers.has(d)) continue;
      indegree.set(e.id, indegree.get(e.id)! + 1);
      dependents.get(d)!.push(e);
    }
  }
  // Groups are small in practice; a sorted ready list keeps the code simple.
  const ready = group.filter((e) => indegree.get(e.id) === 0).sort(byPriority);
  const out: EffectiveEvent[] = [];
  while (ready.length) {
    const next = ready.shift()!;
    out.push(next);
    for (const dep of dependents.get(next.id)!) {
      const left = indegree.get(dep.id)! - 1;
      indegree.set(dep.id, left);
      if (left === 0) {
        const at = ready.findIndex((r) => byPriority(dep, r) < 0);
        ready.splice(at === -1 ? ready.length : at, 0, dep);
      }
    }
  }
  return out;
}
