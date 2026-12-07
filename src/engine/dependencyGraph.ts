import type { EffectiveEvent, EngineResult } from '../domain/types';

export interface CycleGroup {
  readonly nodes: readonly string[];
  readonly path: readonly string[];
}

export interface DependencyAnalysis {
  readonly activeIds: ReadonlySet<string>;
  readonly disabledIds: ReadonlySet<string>;
  readonly missingDepsByEventId: ReadonlyMap<string, readonly string[]>;
  readonly disabledDepsByEventId: ReadonlyMap<string, readonly string[]>;
  readonly cycleGroups: readonly CycleGroup[];
  readonly cycleEventIds: ReadonlySet<string>;
  readonly blockedUpstreamByEventId: ReadonlyMap<string, readonly string[]>;
  readonly blockedEventIds: ReadonlySet<string>;
  readonly schedulableIds: ReadonlySet<string>;
  readonly activeDependencies: ReadonlyMap<string, readonly string[]>;
  readonly activeDependents: ReadonlyMap<string, readonly string[]>;
}

interface TarjanFrame {
  node: string;
  edgeIndex: number;
  neighbors: readonly string[];
}

/**
 * Iterative Tarjan's Strongly Connected Components algorithm.
 * Avoids call-stack recursion so deep chains (e.g., 5,000 events) never overflow.
 */
export function findDependencyCycles(
  nodeIds: readonly string[],
  adjacency: ReadonlyMap<string, readonly string[]>
): CycleGroup[] {
  let indexCounter = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const tarjanStack: string[] = [];
  const callStack: TarjanFrame[] = [];
  const sccs: string[][] = [];

  for (const startNode of nodeIds) {
    if (indices.has(startNode)) {
      continue;
    }

    indices.set(startNode, indexCounter);
    lowlink.set(startNode, indexCounter);
    indexCounter += 1;
    tarjanStack.push(startNode);
    onStack.add(startNode);
    callStack.push({
      node: startNode,
      edgeIndex: 0,
      neighbors: adjacency.get(startNode) ?? [],
    });

    while (callStack.length > 0) {
      const frame = callStack[callStack.length - 1]!;
      const u = frame.node;

      if (frame.edgeIndex < frame.neighbors.length) {
        const v = frame.neighbors[frame.edgeIndex]!;
        frame.edgeIndex += 1;

        if (!indices.has(v)) {
          indices.set(v, indexCounter);
          lowlink.set(v, indexCounter);
          indexCounter += 1;
          tarjanStack.push(v);
          onStack.add(v);
          callStack.push({
            node: v,
            edgeIndex: 0,
            neighbors: adjacency.get(v) ?? [],
          });
        } else if (onStack.has(v)) {
          const lowU = lowlink.get(u)!;
          const idxV = indices.get(v)!;
          if (idxV < lowU) {
            lowlink.set(u, idxV);
          }
        }
      } else {
        callStack.pop();
        if (callStack.length > 0) {
          const parent = callStack[callStack.length - 1]!.node;
          const lowParent = lowlink.get(parent)!;
          const lowU = lowlink.get(u)!;
          if (lowU < lowParent) {
            lowlink.set(parent, lowU);
          }
        }

        if (lowlink.get(u) === indices.get(u)) {
          const component: string[] = [];
          while (tarjanStack.length > 0) {
            const w = tarjanStack.pop()!;
            onStack.delete(w);
            component.push(w);
            if (w === u) {
              break;
            }
          }
          sccs.push(component);
        }
      }
    }
  }

  const cycles: CycleGroup[] = [];
  for (const scc of sccs) {
    if (scc.length > 1) {
      const sortedNodes = [...scc].sort();
      const sccSet = new Set(sortedNodes);
      const path = traceCyclePath(sortedNodes[0]!, sccSet, adjacency);
      cycles.push({ nodes: sortedNodes, path });
    } else if (scc.length === 1) {
      const sole = scc[0]!;
      const deps = adjacency.get(sole) ?? [];
      if (deps.includes(sole)) {
        cycles.push({ nodes: [sole], path: [sole, sole] });
      }
    }
  }

  cycles.sort((a, b) => a.nodes[0]!.localeCompare(b.nodes[0]!));
  return cycles;
}

function traceCyclePath(
  start: string,
  sccSet: ReadonlySet<string>,
  adjacency: ReadonlyMap<string, readonly string[]>
): string[] {
  const visited = new Map<string, number>();
  const path: string[] = [];
  let current: string | undefined = start;

  while (current !== undefined) {
    if (visited.has(current)) {
      const loopStart = visited.get(current)!;
      return [...path.slice(loopStart), current];
    }
    visited.set(current, path.length);
    path.push(current);
    const nextCandidates: readonly string[] = (
      adjacency.get(current) ?? []
    ).filter((n) => sccSet.has(n));
    current = nextCandidates[0];
  }

  return [...path, start];
}

export function analyzeDependencies(events: readonly EffectiveEvent[]): DependencyAnalysis {
  const byId = new Map<string, EffectiveEvent>();
  const activeIds = new Set<string>();
  const disabledIds = new Set<string>();

  for (const ev of events) {
    byId.set(ev.id, ev);
    if (ev.disabled) {
      disabledIds.add(ev.id);
    } else {
      activeIds.add(ev.id);
    }
  }

  const missingDepsByEventId = new Map<string, string[]>();
  const disabledDepsByEventId = new Map<string, string[]>();
  const activeDependencies = new Map<string, string[]>();
  const activeDependents = new Map<string, string[]>();

  for (const ev of events) {
    if (ev.disabled) {
      continue;
    }
    const validActiveDeps: string[] = [];
    const missingDeps: string[] = [];
    const disabledDeps: string[] = [];

    for (const depId of ev.dependsOn) {
      const depEvent = byId.get(depId);
      if (!depEvent) {
        missingDeps.push(depId);
      } else if (depEvent.disabled) {
        disabledDeps.push(depId);
      } else {
        validActiveDeps.push(depId);
        const list = activeDependents.get(depId) ?? [];
        list.push(ev.id);
        activeDependents.set(depId, list);
      }
    }

    if (missingDeps.length > 0) {
      missingDepsByEventId.set(ev.id, missingDeps);
    }
    if (disabledDeps.length > 0) {
      disabledDepsByEventId.set(ev.id, disabledDeps);
    }
    activeDependencies.set(ev.id, validActiveDeps);
    if (!activeDependents.has(ev.id)) {
      activeDependents.set(ev.id, []);
    }
  }

  const activeNodeList = Array.from(activeIds);
  const cycleGroups = findDependencyCycles(activeNodeList, activeDependencies);
  const cycleEventIds = new Set<string>();
  for (const group of cycleGroups) {
    for (const id of group.nodes) {
      cycleEventIds.add(id);
    }
  }

  // BFS downstream from any missing-dep, disabled-dep, or cyclic event so
  // dependents of unschedulable events are also cleanly marked blocked.
  const blockedEventIds = new Set<string>();
  const blockedUpstreamByEventId = new Map<string, string[]>();
  const queue: string[] = [];

  for (const id of activeNodeList) {
    if (
      missingDepsByEventId.has(id) ||
      disabledDepsByEventId.has(id) ||
      cycleEventIds.has(id)
    ) {
      blockedEventIds.add(id);
      queue.push(id);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const current = queue[head]!;
    head += 1;
    const dependents = activeDependents.get(current) ?? [];
    for (const childId of dependents) {
      if (!blockedEventIds.has(childId)) {
        blockedEventIds.add(childId);
        queue.push(childId);
      }
      if (
        !missingDepsByEventId.has(childId) &&
        !disabledDepsByEventId.has(childId) &&
        !cycleEventIds.has(childId)
      ) {
        const reasons = blockedUpstreamByEventId.get(childId) ?? [];
        if (!reasons.includes(current)) {
          reasons.push(current);
          blockedUpstreamByEventId.set(childId, reasons);
        }
      }
    }
  }

  const schedulableIds = new Set<string>();
  for (const id of activeNodeList) {
    if (!blockedEventIds.has(id)) {
      schedulableIds.add(id);
    }
  }

  return {
    activeIds,
    disabledIds,
    missingDepsByEventId,
    disabledDepsByEventId,
    cycleGroups,
    cycleEventIds,
    blockedUpstreamByEventId,
    blockedEventIds,
    schedulableIds,
    activeDependencies,
    activeDependents,
  };
}

function collectReachable(
  startId: string,
  adjacency: ReadonlyMap<string, readonly string[]>
): Set<string> {
  const visited = new Set<string>();
  const stack = [...(adjacency.get(startId) ?? [])];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (visited.has(node)) {
      continue;
    }
    visited.add(node);
    const next = adjacency.get(node);
    if (next) {
      for (const item of next) {
        if (!visited.has(item)) {
          stack.push(item);
        }
      }
    }
  }
  return visited;
}

export function canMoveEvent(
  result: EngineResult,
  sourceId: string,
  targetIndex: number
): { readonly allowed: boolean; readonly reason?: string } {
  const currentIndex = result.stepIndexByEventId.get(sourceId);
  if (currentIndex === undefined) {
    return { allowed: false, reason: `Event "${sourceId}" was not found in the timeline.` };
  }
  if (targetIndex < 0 || targetIndex >= result.timeline.length) {
    return { allowed: false, reason: 'Target timeline position is out of bounds.' };
  }
  if (currentIndex === targetIndex) {
    return { allowed: true };
  }
  if (result.cycleEventIds.has(sourceId)) {
    return {
      allowed: false,
      reason: `Event "${sourceId}" is part of a dependency cycle and cannot be reordered until the cycle is broken.`,
    };
  }

  const simulatedOrder = result.timeline.map((step) => step.event.id);
  const [moved] = simulatedOrder.splice(currentIndex, 1);
  if (moved === undefined) {
    return { allowed: false, reason: 'Could not resolve moved event.' };
  }
  simulatedOrder.splice(targetIndex, 0, moved);

  const newPos = new Map<string, number>();
  for (let i = 0; i < simulatedOrder.length; i += 1) {
    newPos.set(simulatedOrder[i]!, i);
  }
  const sourcePos = newPos.get(sourceId)!;

  const ancestors = collectReachable(sourceId, result.activeGraph.dependencies);
  for (const ancestorId of ancestors) {
    const ancestorPos = newPos.get(ancestorId);
    if (ancestorPos !== undefined && ancestorPos > sourcePos) {
      return {
        allowed: false,
        reason: `Cannot move "${sourceId}" before its dependency "${ancestorId}".`,
      };
    }
  }

  const descendants = collectReachable(sourceId, result.activeGraph.dependents);
  for (const descendantId of descendants) {
    const descendantPos = newPos.get(descendantId);
    if (descendantPos !== undefined && descendantPos < sourcePos) {
      return {
        allowed: false,
        reason: `Cannot move "${sourceId}" after its dependent "${descendantId}".`,
      };
    }
  }

  return { allowed: true };
}
