import {
  applyEventToEntityState,
  createInitialEntityState,
} from '../domain/stateMachine';
import type {
  Diagnostic,
  EffectiveEvent,
  EngineResult,
  EntityState,
  ParseErrorRecord,
  RawEventRecord,
  TimelineStep,
  WorkspaceEdits,
} from '../domain/types';
import { analyzeDependencies } from './dependencyGraph';
import { MinHeap } from './minHeap';

export function createEmptyEdits(): WorkspaceEdits {
  return {
    overrides: {},
    customOrder: [],
  };
}

function compareStringAscii(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function compareNaturalOrder(a: EffectiveEvent, b: EffectiveEvent): number {
  if (a.timestampMs !== b.timestampMs) {
    return a.timestampMs - b.timestampMs;
  }
  if (a.originalIndex !== b.originalIndex) {
    return a.originalIndex - b.originalIndex;
  }
  return compareStringAscii(a.id, b.id);
}

function makeComparator(
  customRank: ReadonlyMap<string, number>
): (a: EffectiveEvent, b: EffectiveEvent) => number {
  if (customRank.size === 0) {
    return compareNaturalOrder;
  }
  return (a: EffectiveEvent, b: EffectiveEvent): number => {
    const rankA = customRank.get(a.id);
    const rankB = customRank.get(b.id);
    if (rankA !== undefined && rankB !== undefined && rankA !== rankB) {
      return rankA - rankB;
    }
    if (rankA !== undefined && rankB === undefined) {
      return -1;
    }
    if (rankA === undefined && rankB !== undefined) {
      return 1;
    }
    return compareNaturalOrder(a, b);
  };
}

export function processEvents(
  rawEvents: readonly RawEventRecord[],
  edits: WorkspaceEdits = createEmptyEdits(),
  parseErrors: readonly ParseErrorRecord[] = []
): EngineResult {
  const diagnostics: Diagnostic[] = [];
  let diagCounter = 0;

  const pushDiagnostic = (diag: Omit<Diagnostic, 'id'>): string => {
    diagCounter += 1;
    const id = `diag-${diagCounter}`;
    diagnostics.push({ id, ...diag });
    return id;
  };

  for (const err of parseErrors) {
    pushDiagnostic({
      category: 'parse_error',
      severity: 'error',
      eventId: null,
      relatedEventIds: [],
      line: err.line,
      message: `Parse error at line ${err.line}: ${err.reason}`,
      details: err.rawSnippet,
    });
  }

  // 1. Deduplicate deterministically by ID, preserving first occurrence.
  const seenIds = new Set<string>();
  const uniqueEvents: EffectiveEvent[] = [];
  const entityIdSet = new Set<string>();

  for (let i = 0; i < rawEvents.length; i += 1) {
    const raw = rawEvents[i]!;
    entityIdSet.add(raw.entityId);

    if (seenIds.has(raw.id)) {
      pushDiagnostic({
        category: 'duplicate_id',
        severity: 'warning',
        eventId: raw.id,
        relatedEventIds: [raw.id],
        entityId: raw.entityId,
        message: `Duplicate event ID "${raw.id}" at input #${i + 1} was ignored (kept first occurrence).`,
        details: `Entity: ${raw.entityId}, Type: ${raw.type}, Timestamp: ${raw.timestamp}`,
      });
      continue;
    }

    seenIds.add(raw.id);

    const override = edits.overrides[raw.id];
    const effectiveTimestamp =
      override?.timestamp !== undefined && override.timestamp.trim().length > 0
        ? override.timestamp.trim()
        : raw.timestamp;
    const parsedEffectiveMs = Date.parse(effectiveTimestamp);
    const rawMs = Date.parse(raw.timestamp);
    const resolvedTimestamp = Number.isFinite(parsedEffectiveMs)
      ? effectiveTimestamp
      : raw.timestamp;
    const resolvedMs = Number.isFinite(parsedEffectiveMs)
      ? parsedEffectiveMs
      : Number.isFinite(rawMs)
        ? rawMs
        : 0;

    const effectiveDependsOn =
      override?.dependsOn !== undefined
        ? Array.from(new Set(override.dependsOn.map((d) => d.trim()).filter(Boolean)))
        : [...raw.dependsOn];

    const disabled = Boolean(override?.disabled);
    const hasOverrides = Boolean(
      override &&
        (override.disabled !== undefined ||
          override.timestamp !== undefined ||
          override.dependsOn !== undefined)
    );

    uniqueEvents.push({
      id: raw.id,
      entityId: raw.entityId,
      type: raw.type,
      timestamp: resolvedTimestamp,
      dependsOn: effectiveDependsOn,
      payload: { ...raw.payload },
      timestampMs: resolvedMs,
      originalIndex: i,
      disabled,
      hasOverrides,
      originalTimestamp: raw.timestamp,
      originalDependsOn: [...raw.dependsOn],
    });
  }

  const eventById = new Map<string, EffectiveEvent>();
  for (const ev of uniqueEvents) {
    eventById.set(ev.id, ev);
  }

  // 2. Analyze dependency graph (missing, disabled, cycles, transitive blocking).
  const depAnalysis = analyzeDependencies(uniqueEvents);

  for (const ev of uniqueEvents) {
    if (ev.disabled) {
      pushDiagnostic({
        category: 'info',
        severity: 'info',
        eventId: ev.id,
        relatedEventIds: [ev.id],
        entityId: ev.entityId,
        message: `Event "${ev.id}" is disabled and excluded from state replay.`,
      });
      continue;
    }

    const missingDeps = depAnalysis.missingDepsByEventId.get(ev.id);
    if (missingDeps && missingDeps.length > 0) {
      pushDiagnostic({
        category: 'missing_dependency',
        severity: 'error',
        eventId: ev.id,
        relatedEventIds: [ev.id, ...missingDeps],
        entityId: ev.entityId,
        message: `Event "${ev.id}" references missing dependency: ${missingDeps.join(', ')}.`,
        details: 'Event is blocked and will not modify entity state.',
      });
    }

    const disabledDeps = depAnalysis.disabledDepsByEventId.get(ev.id);
    if (disabledDeps && disabledDeps.length > 0) {
      pushDiagnostic({
        category: 'missing_dependency',
        severity: 'warning',
        eventId: ev.id,
        relatedEventIds: [ev.id, ...disabledDeps],
        entityId: ev.entityId,
        message: `Event "${ev.id}" depends on disabled event(s): ${disabledDeps.join(', ')}.`,
        details: 'Enable upstream dependencies or update dependsOn to replay this event.',
      });
    }

    const upstreamBlocked = depAnalysis.blockedUpstreamByEventId.get(ev.id);
    if (upstreamBlocked && upstreamBlocked.length > 0) {
      pushDiagnostic({
        category: 'missing_dependency',
        severity: 'warning',
        eventId: ev.id,
        relatedEventIds: [ev.id, ...upstreamBlocked],
        entityId: ev.entityId,
        message: `Event "${ev.id}" is blocked by unresolved upstream dependency (${upstreamBlocked.join(', ')}).`,
      });
    }
  }

  for (const cycle of depAnalysis.cycleGroups) {
    const primaryId = cycle.nodes[0] ?? null;
    const primaryEntity = primaryId ? eventById.get(primaryId)?.entityId : undefined;
    pushDiagnostic({
      category: 'dependency_cycle',
      severity: 'error',
      eventId: primaryId,
      relatedEventIds: [...cycle.nodes],
      entityId: primaryEntity,
      message: `Dependency cycle detected: ${cycle.path.join(' -> ')}.`,
      details: `Affected events (${cycle.nodes.length}): ${cycle.nodes.join(', ')}. None of these events were applied.`,
    });
  }

  // 3. Deterministic topological sort (Kahn + MinHeap) on schedulable events.
  const customRank = new Map<string, number>();
  for (let i = 0; i < edits.customOrder.length; i += 1) {
    customRank.set(edits.customOrder[i]!, i);
  }
  const comparator = makeComparator(customRank);

  const inDegree = new Map<string, number>();
  const schedulableDependents = new Map<string, string[]>();
  const heap = new MinHeap<EffectiveEvent>(comparator);

  for (const id of depAnalysis.schedulableIds) {
    const deps = (depAnalysis.activeDependencies.get(id) ?? []).filter((depId) =>
      depAnalysis.schedulableIds.has(depId)
    );
    inDegree.set(id, deps.length);
    for (const depId of deps) {
      const list = schedulableDependents.get(depId) ?? [];
      list.push(id);
      schedulableDependents.set(depId, list);
    }
    if (deps.length === 0) {
      heap.push(eventById.get(id)!);
    }
  }

  const scheduledEvents: EffectiveEvent[] = [];
  while (heap.size > 0) {
    const next = heap.pop()!;
    scheduledEvents.push(next);
    const children = schedulableDependents.get(next.id) ?? [];
    for (const childId of children) {
      const deg = (inDegree.get(childId) ?? 0) - 1;
      inDegree.set(childId, deg);
      if (deg === 0) {
        heap.push(eventById.get(childId)!);
      }
    }
  }

  // Keep out-of-order info concise on huge benchmark streams so diagnostics stay fast.
  if (uniqueEvents.length <= 500) {
    let maxOriginalSeen = -1;
    for (const ev of scheduledEvents) {
      if (ev.originalIndex < maxOriginalSeen) {
        pushDiagnostic({
          category: 'info',
          severity: 'info',
          eventId: ev.id,
          relatedEventIds: [ev.id],
          entityId: ev.entityId,
          message: `Event "${ev.id}" arrived out of order (input #${ev.originalIndex + 1}) and was normalized into deterministic replay order.`,
        });
      } else {
        maxOriginalSeen = ev.originalIndex;
      }
    }
  }

  // 4. Merge scheduledEvents (preserving topological order) with unschedulable events.
  const unscheduledEvents = uniqueEvents
    .filter((ev) => !depAnalysis.schedulableIds.has(ev.id))
    .sort(comparator);

  const orderedTimelineEvents: EffectiveEvent[] = [];
  let sIdx = 0;
  let uIdx = 0;
  while (sIdx < scheduledEvents.length && uIdx < unscheduledEvents.length) {
    const sEv = scheduledEvents[sIdx]!;
    const uEv = unscheduledEvents[uIdx]!;
    if (comparator(sEv, uEv) <= 0) {
      orderedTimelineEvents.push(sEv);
      sIdx += 1;
    } else {
      orderedTimelineEvents.push(uEv);
      uIdx += 1;
    }
  }
  while (sIdx < scheduledEvents.length) {
    orderedTimelineEvents.push(scheduledEvents[sIdx]!);
    sIdx += 1;
  }
  while (uIdx < unscheduledEvents.length) {
    orderedTimelineEvents.push(unscheduledEvents[uIdx]!);
    uIdx += 1;
  }

  // 5. Replay timeline sequentially and build entity state snapshots + indices.
  const entityStates = new Map<string, EntityState>();
  const entityIds = Array.from(entityIdSet).sort(compareStringAscii);
  for (const entityId of entityIds) {
    entityStates.set(entityId, createInitialEntityState(entityId));
  }

  const timeline: TimelineStep[] = [];
  const replayOrder: string[] = [];
  const appliedEventIds: string[] = [];
  const entityStepIndices = new Map<string, number[]>();
  const stepIndexByEventId = new Map<string, number>();

  let appliedEvents = 0;
  let disabledEvents = 0;
  let invalidEvents = 0;
  let blockedEvents = 0;

  for (let index = 0; index < orderedTimelineEvents.length; index += 1) {
    const ev = orderedTimelineEvents[index]!;
    stepIndexByEventId.set(ev.id, index);

    const indicesForEntity = entityStepIndices.get(ev.entityId) ?? [];
    indicesForEntity.push(index);
    entityStepIndices.set(ev.entityId, indicesForEntity);

    const stateBefore =
      entityStates.get(ev.entityId) ?? createInitialEntityState(ev.entityId);

    let outcome: TimelineStep['outcome'];
    let applied = false;
    let stateAfter = stateBefore;
    let changedFields: TimelineStep['changedFields'] = [];
    let failureReason: string | undefined;

    if (ev.disabled) {
      outcome = 'skipped_disabled';
      disabledEvents += 1;
      failureReason = 'Event is disabled by investigator.';
    } else if (depAnalysis.cycleEventIds.has(ev.id)) {
      outcome = 'blocked_cycle';
      blockedEvents += 1;
      failureReason = 'Event participates in a dependency cycle.';
    } else if (depAnalysis.blockedEventIds.has(ev.id)) {
      outcome = 'blocked_missing_dependency';
      blockedEvents += 1;
      const missing = depAnalysis.missingDepsByEventId.get(ev.id);
      const disabledDeps = depAnalysis.disabledDepsByEventId.get(ev.id);
      const upstream = depAnalysis.blockedUpstreamByEventId.get(ev.id);
      if (missing && missing.length > 0) {
        failureReason = `Missing dependency: ${missing.join(', ')}`;
      } else if (disabledDeps && disabledDeps.length > 0) {
        failureReason = `Depends on disabled event: ${disabledDeps.join(', ')}`;
      } else if (upstream && upstream.length > 0) {
        failureReason = `Blocked by unresolved upstream event: ${upstream.join(', ')}`;
      } else {
        failureReason = 'Blocked by unresolved dependency.';
      }
    } else {
      replayOrder.push(ev.id);
      const transition = applyEventToEntityState(stateBefore, ev);
      if (transition.applied) {
        outcome = 'applied';
        applied = true;
        appliedEvents += 1;
        appliedEventIds.push(ev.id);
        stateAfter = transition.nextState;
        changedFields = transition.changedFields;
        entityStates.set(ev.entityId, stateAfter);
      } else {
        outcome = 'invalid_transition';
        invalidEvents += 1;
        failureReason = transition.reason;
        pushDiagnostic({
          category: 'invalid_transition',
          severity: 'error',
          eventId: ev.id,
          relatedEventIds: [ev.id],
          entityId: ev.entityId,
          message: `Invalid state transition on "${ev.id}" (${ev.type}): ${transition.reason}`,
        });
      }
    }

    const searchText = [
      ev.id,
      ev.entityId,
      ev.type,
      ev.timestamp,
      outcome,
      ev.dependsOn.join(' '),
      JSON.stringify(ev.payload),
      failureReason ?? '',
    ]
      .join(' ')
      .toLowerCase();

    timeline.push({
      index,
      event: ev,
      outcome,
      applied,
      entityStateBefore: stateBefore,
      entityStateAfter: stateAfter,
      changedFields,
      diagnosticIds: [],
      failureReason,
      searchText,
    });
  }

  // Link diagnostics back to events and timeline steps.
  const diagnosticsByEventId = new Map<string, Diagnostic[]>();
  const diagnosticIdsByEventId = new Map<string, string[]>();

  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;

  for (const diag of diagnostics) {
    if (diag.severity === 'error') errorCount += 1;
    else if (diag.severity === 'warning') warningCount += 1;
    else infoCount += 1;

    const targets = new Set<string>();
    if (diag.eventId !== null) {
      targets.add(diag.eventId);
    }
    for (const relId of diag.relatedEventIds) {
      if (eventById.has(relId)) {
        targets.add(relId);
      }
    }
    for (const targetId of targets) {
      const list = diagnosticsByEventId.get(targetId) ?? [];
      list.push(diag);
      diagnosticsByEventId.set(targetId, list);

      const idList = diagnosticIdsByEventId.get(targetId) ?? [];
      idList.push(diag.id);
      diagnosticIdsByEventId.set(targetId, idList);
    }
  }

  for (let i = 0; i < timeline.length; i += 1) {
    const step = timeline[i]!;
    const ids = diagnosticIdsByEventId.get(step.event.id);
    if (ids && ids.length > 0) {
      timeline[i] = {
        ...step,
        diagnosticIds: ids,
      };
    }
  }

  return {
    timeline,
    replayOrder,
    appliedEventIds,
    diagnostics,
    diagnosticsByEventId,
    entityIds,
    finalStates: entityStates,
    entityStepIndices,
    stepIndexByEventId,
    cycleEventIds: depAnalysis.cycleEventIds,
    blockedEventIds: depAnalysis.blockedEventIds,
    activeGraph: {
      dependencies: depAnalysis.activeDependencies,
      dependents: depAnalysis.activeDependents,
    },
    summary: {
      totalRawEvents: rawEvents.length,
      uniqueEvents: uniqueEvents.length,
      appliedEvents,
      disabledEvents,
      invalidEvents,
      blockedEvents,
      errorCount,
      warningCount,
      infoCount,
    },
  };
}

/**
 * Binary-searches entityStepIndices to return the entity's state at an arbitrary timeline cursor.
 */
export function getEntityStateAtIndex(
  result: EngineResult,
  entityId: string,
  cursorIndex: number
): EntityState {
  if (cursorIndex < 0 || result.timeline.length === 0) {
    return createInitialEntityState(entityId);
  }

  const indices = result.entityStepIndices.get(entityId);
  if (!indices || indices.length === 0) {
    return createInitialEntityState(entityId);
  }

  let lo = 0;
  let hi = indices.length - 1;
  let bestPos = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const stepIdx = indices[mid]!;
    if (stepIdx <= cursorIndex) {
      bestPos = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (bestPos === -1) {
    return createInitialEntityState(entityId);
  }

  const step = result.timeline[indices[bestPos]!];
  return step ? step.entityStateAfter : createInitialEntityState(entityId);
}

export function getEntityStatesAtIndex(
  result: EngineResult,
  cursorIndex: number
): ReadonlyMap<string, EntityState> {
  const states = new Map<string, EntityState>();
  for (const entityId of result.entityIds) {
    states.set(entityId, getEntityStateAtIndex(result, entityId, cursorIndex));
  }
  return states;
}

/**
 * Reconstructs entity states up to a specific wall-clock timestamp.
 * Only events with timestampMs <= targetMs (and whose ancestors were applied) execute.
 */
export function getEntityStatesAtTimestamp(
  result: EngineResult,
  timestamp: string | number
): ReadonlyMap<string, EntityState> {
  const targetMs =
    typeof timestamp === 'number' ? timestamp : Date.parse(timestamp);
  const states = new Map<string, EntityState>();
  for (const entityId of result.entityIds) {
    states.set(entityId, createInitialEntityState(entityId));
  }
  if (!Number.isFinite(targetMs)) {
    return states;
  }

  const replayedIds = new Set<string>();
  for (const step of result.timeline) {
    if (step.event.timestampMs > targetMs) {
      continue;
    }
    if (
      step.outcome === 'skipped_disabled' ||
      step.outcome === 'blocked_cycle' ||
      step.outcome === 'blocked_missing_dependency'
    ) {
      continue;
    }
    const allDepsMet = step.event.dependsOn.every((depId) => replayedIds.has(depId));
    if (!allDepsMet) {
      continue;
    }
    replayedIds.add(step.event.id);
    const prev = states.get(step.event.entityId) ?? createInitialEntityState(step.event.entityId);
    const transition = applyEventToEntityState(prev, step.event);
    if (transition.applied) {
      states.set(step.event.entityId, transition.nextState);
    }
  }

  return states;
}
