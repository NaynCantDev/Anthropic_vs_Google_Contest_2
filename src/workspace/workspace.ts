import type { EventEdit, ParseIssue, SourceEvent, TraceEvent } from '../domain/types';
import { dependsTransitively } from '../engine/graph';
import { parseTimestamp } from '../engine/parse';
import type { ProcessResult } from '../engine/process';

export type WorkspaceSource =
  | { kind: 'empty' }
  | { kind: 'demo' }
  | { kind: 'generated'; seed: number; count: number }
  | { kind: 'imported'; fileName: string };

/**
 * The undoable document. Treated as immutable: every operation returns a new
 * object and shares untouched parts with the previous one (structural sharing),
 * which is what makes cheap history snapshots safe.
 */
export interface Workspace {
  name: string;
  source: WorkspaceSource;
  sourceEvents: readonly SourceEvent[];
  parseIssues: readonly ParseIssue[];
  edits: Readonly<Record<string, EventEdit>>;
  /** Appearance order after manual reordering, or null for the source order. */
  rank: readonly string[] | null;
}

export const EMPTY_WORKSPACE: Workspace = {
  name: 'Untitled workspace',
  source: { kind: 'empty' },
  sourceEvents: [],
  parseIssues: [],
  edits: {},
  rank: null,
};

export function createWorkspace(
  name: string,
  source: WorkspaceSource,
  sourceEvents: readonly SourceEvent[],
  parseIssues: readonly ParseIssue[] = [],
): Workspace {
  return { name, source, sourceEvents, parseIssues, edits: {}, rank: null };
}

export type EditResult = { ok: true; workspace: Workspace } | { ok: false; error: string };

function originalEvent(ws: Workspace, id: string): TraceEvent | undefined {
  // First occurrence wins, mirroring the engine's dedupe rule.
  return ws.sourceEvents.find((s) => s.event.id === id)?.event;
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Writes one field of an edit, dropping it when it equals the original. */
function withEdit<K extends keyof EventEdit>(ws: Workspace, id: string, key: K, value: EventEdit[K], isOriginal: boolean): Workspace {
  const current: EventEdit = { ...(ws.edits[id] ?? {}) };
  if (isOriginal) delete current[key];
  else current[key] = value;
  const edits = { ...ws.edits };
  if (Object.keys(current).length === 0) delete edits[id];
  else edits[id] = current;
  return { ...ws, edits };
}

export function setDisabled(ws: Workspace, id: string, disabled: boolean): EditResult {
  if (!originalEvent(ws, id)) return { ok: false, error: `Unknown event ${id}` };
  return { ok: true, workspace: withEdit(ws, id, 'disabled', disabled, disabled === false) };
}

export function setTimestamp(ws: Workspace, id: string, value: string): EditResult {
  const original = originalEvent(ws, id);
  if (!original) return { ok: false, error: `Unknown event ${id}` };
  const ms = parseTimestamp(value.trim());
  if (ms === null) return { ok: false, error: 'Timestamp must be an ISO-8601 date-time, e.g. 2026-01-15T10:00:00.000Z' };
  const normalised = new Date(ms).toISOString();
  const isOriginal = parseTimestamp(original.timestamp) === ms;
  return { ok: true, workspace: withEdit(ws, id, 'timestamp', normalised, isOriginal) };
}

/** Parses "a, b c" style input into a de-duplicated id list. */
export function parseDependencyInput(value: string): string[] {
  return [...new Set(value.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean))];
}

export function setDependsOn(ws: Workspace, id: string, deps: readonly string[]): EditResult {
  const original = originalEvent(ws, id);
  if (!original) return { ok: false, error: `Unknown event ${id}` };
  const clean = [...new Set(deps.map((d) => d.trim()).filter(Boolean))];
  return { ok: true, workspace: withEdit(ws, id, 'dependsOn', clean, sameList(clean, original.dependsOn)) };
}

export function resetEdits(ws: Workspace): Workspace {
  return { ...ws, edits: {}, rank: null };
}

export type MoveDirection = 'earlier' | 'later';

export type MoveCheck = { ok: true; neighbourId: string } | { ok: false; reason: string };

/**
 * An event may swap with its neighbour in replay order only when both share
 * the same timestamp and neither depends (transitively) on the other.
 * Moving across timestamps would contradict the timestamp ordering rule, so
 * the investigator has to edit the timestamp instead.
 */
export function canMove(result: ProcessResult, id: string, direction: MoveDirection): MoveCheck {
  const index = result.indexById.get(id);
  if (index === undefined) return { ok: false, reason: 'Event is not part of the replay' };
  const neighbour = result.events[direction === 'earlier' ? index - 1 : index + 1];
  if (!neighbour) return { ok: false, reason: direction === 'earlier' ? 'Already the first event' : 'Already the last event' };
  const self = result.events[index]!;
  if (neighbour.time !== self.time) {
    return { ok: false, reason: `Neighbour ${neighbour.id} has a different timestamp — edit the timestamp instead` };
  }
  if (
    dependsTransitively(id, neighbour.id, result.graph.deps) ||
    dependsTransitively(neighbour.id, id, result.graph.deps)
  ) {
    return { ok: false, reason: `Constrained by a dependency with ${neighbour.id}` };
  }
  return { ok: true, neighbourId: neighbour.id };
}

/**
 * Swaps an event with its neighbour. The new rank is the current replay order
 * with the two swapped: because that order already satisfies every ordering
 * rule, re-sorting with it reproduces it exactly except for the swap.
 */
export function moveEvent(ws: Workspace, result: ProcessResult, id: string, direction: MoveDirection): EditResult {
  const check = canMove(result, id, direction);
  if (!check.ok) return { ok: false, error: check.reason };
  const rank = result.events.map((e) => e.id);
  const a = result.indexById.get(id)!;
  const b = result.indexById.get(check.neighbourId)!;
  rank[a] = check.neighbourId;
  rank[b] = id;
  return { ok: true, workspace: { ...ws, rank } };
}

/** Flat list of user changes, used by export and the header summary. */
export interface UserChange {
  eventId: string;
  field: 'disabled' | 'timestamp' | 'dependsOn';
  from: unknown;
  to: unknown;
}

export function listChanges(ws: Workspace): UserChange[] {
  const changes: UserChange[] = [];
  for (const [eventId, edit] of Object.entries(ws.edits)) {
    const original = originalEvent(ws, eventId);
    if (edit.disabled !== undefined) changes.push({ eventId, field: 'disabled', from: false, to: edit.disabled });
    if (edit.timestamp !== undefined) changes.push({ eventId, field: 'timestamp', from: original?.timestamp, to: edit.timestamp });
    if (edit.dependsOn !== undefined) changes.push({ eventId, field: 'dependsOn', from: original?.dependsOn, to: edit.dependsOn });
  }
  return changes;
}
