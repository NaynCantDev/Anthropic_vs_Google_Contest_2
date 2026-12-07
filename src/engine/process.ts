import { applyTransition, initialEntityState } from '../domain/transitions';
import type {
  Diagnostic,
  EffectiveEvent,
  EntityState,
  EventEdit,
  ParseIssue,
  ReplayStep,
  Severity,
  SourceEvent,
} from '../domain/types';
import { applyEdits, buildGraph, dedupe, findCycles, type DependencyGraph } from './graph';
import { buildRank, computeReplayOrder } from './order';

export interface EngineInput {
  sourceEvents: readonly SourceEvent[];
  parseIssues?: readonly ParseIssue[];
  edits?: Readonly<Record<string, EventEdit>>;
  /** User-defined appearance order (from reordering), or null. */
  rank?: readonly string[] | null;
}

export interface ProcessResult {
  /** Unique events (after dedupe + edits), in replay order. */
  events: EffectiveEvent[];
  eventById: Map<string, EffectiveEvent>;
  indexById: Map<string, number>;
  steps: ReplayStep[];
  graph: DependencyGraph;
  cycles: string[][];
  cycleMembers: Set<string>;
  diagnostics: Diagnostic[];
  diagnosticsByEvent: Map<string, Diagnostic[]>;
  counts: Record<Severity, number>;
  entityIds: string[];
  /** For each entity, the step indices at which an event was applied. */
  appliedStepsByEntity: Map<string, number[]>;
  /** For each entity, every step index touching it (any outcome). */
  stepsByEntity: Map<string, number[]>;
}

function describeIds(ids: readonly string[]): string {
  return ids.join(', ');
}

/**
 * Runs the full pipeline: dedupe → edits → graph → cycles → order → replay.
 * Pure: inputs are never mutated and every call recomputes from scratch, so no
 * stale cache can survive an edit to an event in the past.
 */
export function processEvents(input: EngineInput): ProcessResult {
  const diagnostics: Diagnostic[] = [];
  const push = (d: Omit<Diagnostic, 'key'>) => diagnostics.push({ ...d, key: `${d.code}:${diagnostics.length}` });

  for (const issue of input.parseIssues ?? []) {
    push({ code: 'parse-error', severity: 'error', message: `Line ${issue.line}: ${issue.message}`, line: issue.line });
  }

  const { unique, duplicates } = dedupe(input.sourceEvents);
  for (const dup of duplicates) {
    push({
      code: 'duplicate-id',
      severity: 'warning',
      eventId: dup.id,
      line: dup.dropped.line,
      message: `Duplicate id ${dup.id} at line ${dup.dropped.line} (${dup.dropped.event.type}) was dropped; first occurrence at line ${dup.kept.line} is kept`,
    });
  }

  const effective = applyEdits(unique, input.edits ?? {});
  const graph = buildGraph(effective);
  const cycles = findCycles(
    effective.map((e) => e.id),
    graph.deps,
  );
  const cycleMembers = new Set(cycles.flat());
  for (const cycle of cycles) {
    for (const id of cycle) {
      push({
        code: 'dependency-cycle',
        severity: 'error',
        eventId: id,
        relatedEventIds: cycle,
        message:
          cycle.length === 1
            ? `${id} depends on itself`
            : `${id} is part of a dependency cycle: ${describeIds(cycle)}`,
      });
    }
  }
  for (const [id, missing] of graph.missing) {
    push({
      code: 'missing-dependency',
      severity: 'error',
      eventId: id,
      relatedEventIds: missing,
      message: `${id} depends on unknown event${missing.length > 1 ? 's' : ''} ${describeIds(missing)}`,
    });
  }

  // Events that arrived after a later-timestamped event (source order vs time).
  let maxSeen = Number.NEGATIVE_INFINITY;
  let maxSeenId = '';
  for (const e of [...effective].sort((a, b) => a.sourceIndex - b.sourceIndex)) {
    if (e.time < maxSeen) {
      push({
        code: 'out-of-order',
        severity: 'info',
        eventId: e.id,
        relatedEventIds: [maxSeenId],
        message: `${e.id} arrived after ${maxSeenId} but has an earlier timestamp; it was re-sequenced`,
      });
    } else {
      maxSeen = e.time;
      maxSeenId = e.id;
    }
  }

  const rank = buildRank(effective, input.rank ?? null);
  const ordered = computeReplayOrder(effective, graph.deps, rank, cycleMembers);

  // ---- Replay -------------------------------------------------------------
  const states = new Map<string, EntityState>();
  const applied = new Set<string>();
  const steps: ReplayStep[] = [];
  const appliedStepsByEntity = new Map<string, number[]>();
  const stepsByEntity = new Map<string, number[]>();
  const eventById = new Map<string, EffectiveEvent>();
  const indexById = new Map<string, number>();
  ordered.forEach((e, i) => {
    eventById.set(e.id, e);
    indexById.set(e.id, i);
  });

  ordered.forEach((event, index) => {
    const before = states.get(event.entityId) ?? initialEntityState(event.entityId);
    let outcome: ReplayStep['outcome'];
    let reason: string | null = null;
    let after = before;

    const missing = graph.missing.get(event.id);
    if (event.disabled) {
      outcome = 'disabled';
      reason = 'Disabled by the investigator';
    } else if (cycleMembers.has(event.id)) {
      outcome = 'blocked';
      reason = 'Part of a dependency cycle';
    } else if (missing) {
      outcome = 'blocked';
      reason = `Missing dependency ${describeIds(missing)}`;
    } else {
      const unmet = (graph.deps.get(event.id) ?? []).filter((d) => !applied.has(d));
      if (unmet.length) {
        outcome = 'blocked';
        const details = unmet.map((d) => {
          const dep = eventById.get(d)!;
          const depIndex = indexById.get(d)!;
          if (dep.disabled) return `${d} is disabled`;
          if (depIndex > index) return `${d} is scheduled later`;
          return `${d} was not applied`;
        });
        reason = `Unsatisfied dependency: ${details.join('; ')}`;
        push({
          code: 'unsatisfied-dependency',
          severity: 'warning',
          eventId: event.id,
          relatedEventIds: unmet,
          message: `${event.id} skipped — ${details.join('; ')}`,
        });
      } else {
        const result = applyTransition(before, event);
        if (result.ok) {
          outcome = 'applied';
          after = result.state;
          states.set(event.entityId, after);
          applied.add(event.id);
        } else {
          outcome = 'rejected';
          reason = result.reason;
          push({
            code: 'invalid-transition',
            severity: 'error',
            eventId: event.id,
            message: `${event.id} (${event.type}) on ${event.entityId} rejected: ${result.reason} (state: ${before.status})`,
          });
        }
      }
    }

    steps.push({ index, eventId: event.id, entityId: event.entityId, outcome, reason, before, after });
    if (!stepsByEntity.has(event.entityId)) stepsByEntity.set(event.entityId, []);
    stepsByEntity.get(event.entityId)!.push(index);
    if (outcome === 'applied') {
      if (!appliedStepsByEntity.has(event.entityId)) appliedStepsByEntity.set(event.entityId, []);
      appliedStepsByEntity.get(event.entityId)!.push(index);
    }
  });

  const diagnosticsByEvent = new Map<string, Diagnostic[]>();
  const counts: Record<Severity, number> = { error: 0, warning: 0, info: 0 };
  for (const d of diagnostics) {
    counts[d.severity]++;
    if (d.eventId && eventById.has(d.eventId)) {
      if (!diagnosticsByEvent.has(d.eventId)) diagnosticsByEvent.set(d.eventId, []);
      diagnosticsByEvent.get(d.eventId)!.push(d);
    }
  }

  return {
    events: ordered,
    eventById,
    indexById,
    steps,
    graph,
    cycles,
    cycleMembers,
    diagnostics,
    diagnosticsByEvent,
    counts,
    entityIds: [...stepsByEntity.keys()].sort(),
    appliedStepsByEntity,
    stepsByEntity,
  };
}

/** Largest element of the sorted array strictly below `limit`, or -1. */
function lastBelow(sorted: readonly number[], limit: number): number {
  let lo = 0;
  let hi = sorted.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! < limit) {
      found = sorted[mid]!;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/**
 * State of an entity after the first `cursor` steps have been replayed
 * (cursor 0 = nothing replayed, cursor = steps.length = everything).
 * O(log n) thanks to the per-entity index of applied steps.
 */
export function entityStateAt(result: ProcessResult, entityId: string, cursor: number): EntityState {
  const step = lastAppliedStep(result, entityId, cursor);
  return step ? step.after : initialEntityState(entityId);
}

/** The most recent step applied to `entityId` among the first `cursor` steps. */
export function lastAppliedStep(result: ProcessResult, entityId: string, cursor: number): ReplayStep | null {
  const at = lastBelow(result.appliedStepsByEntity.get(entityId) ?? [], cursor);
  return at === -1 ? null : result.steps[at]!;
}

/** States of every entity after `cursor` steps. */
export function replayTo(result: ProcessResult, cursor: number): Map<string, EntityState> {
  const out = new Map<string, EntityState>();
  for (const id of result.entityIds) out.set(id, entityStateAt(result, id, cursor));
  return out;
}

/** Cursor that includes every event with timestamp <= `time` (epoch ms or ISO). */
export function cursorAtTime(result: ProcessResult, time: number | string): number {
  const ms = typeof time === 'string' ? Date.parse(time) : time;
  if (Number.isNaN(ms)) return 0;
  // Replay order is sorted by time, so binary search the first event > ms.
  let lo = 0;
  let hi = result.events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (result.events[mid]!.time <= ms) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function clampCursor(cursor: number, result: ProcessResult): number {
  if (!Number.isFinite(cursor)) return 0;
  return Math.max(0, Math.min(Math.trunc(cursor), result.steps.length));
}
