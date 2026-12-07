import type { EntityState, JsonValue } from '../domain/types';

export interface FieldChange {
  path: string;
  before: JsonValue | undefined;
  after: JsonValue | undefined;
  changed: boolean;
}

/** Flattens an entity state into display paths (e.g. `flags.packed`). */
export function flattenState(state: EntityState): Map<string, JsonValue> {
  const out = new Map<string, JsonValue>();
  out.set('status', state.status);
  for (const [k, v] of Object.entries(state.flags)) out.set(`flags.${k}`, v);
  out.set('paymentAttempts', state.paymentAttempts);
  for (const [k, v] of Object.entries(state.attributes)) out.set(`attributes.${k}`, v);
  out.set('notes', state.notes);
  out.set('appliedEvents', state.appliedEvents);
  out.set('lastEventId', state.lastEventId);
  out.set('updatedAt', state.updatedAt);
  return out;
}

/** Field-level comparison of two entity states, in a stable display order. */
export function diffStates(before: EntityState, after: EntityState): FieldChange[] {
  const a = flattenState(before);
  const b = flattenState(after);
  const keys = [...new Set([...a.keys(), ...b.keys()])];
  return keys.map((path) => {
    const x = a.get(path);
    const y = b.get(path);
    return { path, before: x, after: y, changed: JSON.stringify(x) !== JSON.stringify(y) };
  });
}
