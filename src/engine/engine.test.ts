import { describe, expect, it } from 'vitest';
import type { EventType, SourceEvent, TraceEvent } from '../domain/types';
import { loadDemoDataset, DEMO_ENTITY_COUNT } from '../data/demo';
import { generateDataset } from '../data/generate';
import { findCycles } from './graph';
import { parseEventText } from './parse';
import { cursorAtTime, entityStateAt, processEvents, replayTo } from './process';

function ev(
  id: string,
  type: EventType,
  timestamp: string,
  opts: { entityId?: string; dependsOn?: string[]; payload?: TraceEvent['payload'] } = {},
): TraceEvent {
  return {
    id,
    entityId: opts.entityId ?? 'order-1',
    type,
    timestamp,
    dependsOn: opts.dependsOn ?? [],
    payload: opts.payload ?? {},
  };
}

function src(events: TraceEvent[]): SourceEvent[] {
  return events.map((event, i) => ({ event, line: i + 1, sourceIndex: i }));
}

/** Recursively freezes a value so accidental mutation throws in strict mode. */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value as object).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const T0 = '2026-01-15T10:00:00.000Z';
const T1 = '2026-01-15T10:01:00.000Z';
const T2 = '2026-01-15T10:02:00.000Z';
const T3 = '2026-01-15T10:03:00.000Z';

describe('deduplication', () => {
  it('keeps the first occurrence and reports later ones', () => {
    const result = processEvents({
      sourceEvents: src([
        ev('a', 'ORDER_CREATED', T0, { payload: { amount: 1 } }),
        ev('a', 'ORDER_CREATED', T1, { payload: { amount: 2 } }),
        ev('b', 'NOTE_ADDED', T2),
      ]),
    });
    expect(result.events.map((e) => e.id)).toEqual(['a', 'b']);
    expect(result.eventById.get('a')!.payload).toEqual({ amount: 1 });
    expect(result.eventById.get('a')!.timestamp).toBe(T0);
    const dups = result.diagnostics.filter((d) => d.code === 'duplicate-id');
    expect(dups).toHaveLength(1);
    expect(dups[0]).toMatchObject({ eventId: 'a', line: 2, severity: 'warning' });
  });
});

describe('stable ordering', () => {
  it('sorts by timestamp, then dependency, then appearance order, then id', () => {
    const input = src([
      ev('c', 'NOTE_ADDED', T1),
      ev('b2', 'PAYMENT_AUTHORIZED', T0, { dependsOn: ['b1'] }),
      ev('x', 'NOTE_ADDED', T0),
      ev('b1', 'ORDER_CREATED', T0),
      ev('first', 'NOTE_ADDED', '2026-01-15T09:00:00.000Z'),
    ]);
    const result = processEvents({ sourceEvents: input });
    // At T0: b2 must wait for b1; x appeared before b1 so it comes first.
    expect(result.events.map((e) => e.id)).toEqual(['first', 'x', 'b1', 'b2', 'c']);
  });

  it('is deterministic regardless of repeated runs and equivalent ISO spellings', () => {
    const input = src([
      ev('n2', 'NOTE_ADDED', '2026-01-15T10:00:00Z', { entityId: 'e2' }),
      ev('n1', 'NOTE_ADDED', '2026-01-15T10:00:00.000Z', { entityId: 'e1' }),
      ev('n3', 'NOTE_ADDED', '2026-01-15T11:00:00.000+01:00', { entityId: 'e3' }),
    ]);
    const orders = Array.from({ length: 5 }, () => processEvents({ sourceEvents: input }).events.map((e) => e.id));
    for (const order of orders) expect(order).toEqual(['n2', 'n1', 'n3']);
  });

  it('falls back to id order when no appearance information distinguishes events', () => {
    const events = [ev('zeta', 'NOTE_ADDED', T0), ev('alpha', 'NOTE_ADDED', T0)];
    const result = processEvents({
      sourceEvents: events.map((event) => ({ event, line: 1, sourceIndex: 0 })),
    });
    expect(result.events.map((e) => e.id)).toEqual(['alpha', 'zeta']);
  });

  it('respects a user-provided rank for unconstrained same-timestamp events', () => {
    const input = src([ev('a', 'NOTE_ADDED', T0), ev('b', 'NOTE_ADDED', T0)]);
    const result = processEvents({ sourceEvents: input, rank: ['b', 'a'] });
    expect(result.events.map((e) => e.id)).toEqual(['b', 'a']);
  });
});

describe('dependencies', () => {
  it('reports missing dependencies and blocks the event', () => {
    const result = processEvents({
      sourceEvents: src([ev('a', 'ORDER_CREATED', T0), ev('b', 'PAYMENT_AUTHORIZED', T1, { dependsOn: ['a', 'ghost'] })]),
    });
    const missing = result.diagnostics.filter((d) => d.code === 'missing-dependency');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({ eventId: 'b', severity: 'error', relatedEventIds: ['ghost'] });
    expect(result.steps[1]).toMatchObject({ outcome: 'blocked' });
    expect(entityStateAt(result, 'order-1', 2).status).toBe('created');
  });

  it('detects cycles without hanging, lists members and never applies them', () => {
    const result = processEvents({
      sourceEvents: src([
        ev('root', 'ORDER_CREATED', T0),
        ev('c1', 'NOTE_ADDED', T1, { dependsOn: ['c3'] }),
        ev('c2', 'NOTE_ADDED', T1, { dependsOn: ['c1'] }),
        ev('c3', 'NOTE_ADDED', T2, { dependsOn: ['c2'] }),
        ev('self', 'NOTE_ADDED', T2, { dependsOn: ['self'] }),
        ev('after', 'PAYMENT_AUTHORIZED', T3, { dependsOn: ['c3'] }),
      ]),
    });
    expect(result.cycles).toEqual([['c1', 'c2', 'c3'], ['self']]);
    for (const id of ['c1', 'c2', 'c3', 'self']) {
      expect(result.steps[result.indexById.get(id)!]!.outcome).toBe('blocked');
    }
    // A dependent of a cycle is blocked as unsatisfied.
    expect(result.steps[result.indexById.get('after')!]!.outcome).toBe('blocked');
    expect(result.diagnostics.filter((d) => d.code === 'dependency-cycle')).toHaveLength(4);
    expect(entityStateAt(result, 'order-1', result.steps.length).notes).toEqual([]);
  });

  it('handles a 20,000 node dependency chain with a cycle iteratively', () => {
    const deps = new Map<string, string[]>();
    const ids: string[] = [];
    for (let i = 0; i < 20_000; i++) {
      ids.push(`n${i}`);
      deps.set(`n${i}`, i === 0 ? [`n${19_999}`] : [`n${i - 1}`]);
    }
    const cycles = findCycles(ids, deps);
    expect(cycles).toHaveLength(1);
    expect(cycles[0]).toHaveLength(20_000);
  });

  it('blocks a dependent whose dependency is disabled or scheduled later', () => {
    const result = processEvents({
      sourceEvents: src([
        ev('a', 'ORDER_CREATED', T0),
        ev('late', 'NOTE_ADDED', T2),
        ev('b', 'NOTE_ADDED', T1, { dependsOn: ['late'] }),
        ev('c', 'PAYMENT_AUTHORIZED', T3, { dependsOn: ['a'] }),
      ]),
      edits: { a: { disabled: true } },
    });
    const byId = (id: string) => result.steps[result.indexById.get(id)!]!;
    expect(byId('a').outcome).toBe('disabled');
    expect(byId('b').reason).toContain('late is scheduled later');
    expect(byId('c').reason).toContain('a is disabled');
  });
});

describe('state transitions', () => {
  it('rejects invalid transitions and does not apply them', () => {
    const result = processEvents({
      sourceEvents: src([
        ev('a', 'ORDER_CREATED', T0),
        ev('b', 'ORDER_SHIPPED', T1),
        ev('c', 'PAYMENT_AUTHORIZED', T2),
        ev('d', 'ORDER_CREATED', T3),
      ]),
    });
    expect(result.steps.map((s) => s.outcome)).toEqual(['applied', 'rejected', 'applied', 'rejected']);
    expect(result.steps[1]!.reason).toBe('Order shipped before ORDER_PACKED');
    expect(result.steps[1]!.after).toBe(result.steps[1]!.before);
    const invalid = result.diagnostics.filter((d) => d.code === 'invalid-transition');
    expect(invalid.map((d) => d.eventId)).toEqual(['b', 'd']);
    expect(entityStateAt(result, 'order-1', 4).status).toBe('payment_authorized');
  });

  it('enforces the full lifecycle rules', () => {
    const run = (types: EventType[]) =>
      processEvents({
        sourceEvents: src(types.map((t, i) => ev(`e${i}`, t, new Date(Date.parse(T0) + i * 1000).toISOString()))),
      }).steps.map((s) => s.outcome);

    expect(run(['ORDER_CREATED', 'PAYMENT_FAILED', 'PAYMENT_AUTHORIZED', 'PAYMENT_FAILED'])).toEqual([
      'applied',
      'applied',
      'applied',
      'rejected',
    ]);
    expect(run(['ORDER_CREATED', 'PAYMENT_AUTHORIZED', 'ORDER_PACKED', 'ORDER_SHIPPED', 'ORDER_CANCELLED', 'REFUND_ISSUED'])).toEqual([
      'applied',
      'applied',
      'applied',
      'applied',
      'rejected',
      'applied',
    ]);
    expect(run(['NOTE_ADDED', 'ORDER_CREATED', 'REFUND_ISSUED', 'ORDER_CANCELLED', 'PAYMENT_AUTHORIZED'])).toEqual([
      'applied',
      'applied',
      'rejected',
      'applied',
      'rejected',
    ]);
  });

  it('NOTE_ADDED keeps the business status', () => {
    const result = processEvents({
      sourceEvents: src([ev('a', 'ORDER_CREATED', T0), ev('n', 'NOTE_ADDED', T1, { payload: { note: 'hello' } })]),
    });
    const state = entityStateAt(result, 'order-1', 2);
    expect(state.status).toBe('created');
    expect(state.notes).toEqual(['hello']);
  });
});

describe('replay', () => {
  const input = src([
    ev('a', 'ORDER_CREATED', T0, { payload: { amount: 10 } }),
    ev('b', 'PAYMENT_AUTHORIZED', T1, { dependsOn: ['a'] }),
    ev('x', 'ORDER_CREATED', T1, { entityId: 'order-2' }),
    ev('c', 'ORDER_PACKED', T2, { dependsOn: ['b'] }),
    ev('d', 'ORDER_SHIPPED', T3, { dependsOn: ['c'] }),
  ]);

  it('replays to a cursor in the middle of the timeline', () => {
    const result = processEvents({ sourceEvents: input });
    expect(entityStateAt(result, 'order-1', 0).status).toBe('not_created');
    expect(entityStateAt(result, 'order-1', 2).status).toBe('payment_authorized');
    expect(entityStateAt(result, 'order-1', 4).status).toBe('packed');
    expect(entityStateAt(result, 'order-1', 5).status).toBe('shipped');
    const mid = replayTo(result, 3);
    expect(mid.get('order-1')!.status).toBe('payment_authorized');
    expect(mid.get('order-2')!.status).toBe('created');
  });

  it('replays to a point in time', () => {
    const result = processEvents({ sourceEvents: input });
    expect(cursorAtTime(result, T1)).toBe(3);
    expect(cursorAtTime(result, '2026-01-15T10:02:30.000Z')).toBe(4);
    expect(cursorAtTime(result, '2020-01-01T00:00:00.000Z')).toBe(0);
  });

  it('recomputes downstream state after editing a past event', () => {
    const before = processEvents({ sourceEvents: input });
    expect(entityStateAt(before, 'order-1', 5).status).toBe('shipped');
    // Move the payment after packing: packing becomes blocked (scheduled later),
    // and shipping is blocked too — nothing stale from the first run survives.
    const after = processEvents({ sourceEvents: input, edits: { b: { timestamp: '2026-01-15T10:05:00.000Z' } } });
    expect(after.events.map((e) => e.id)).toEqual(['a', 'x', 'c', 'd', 'b']);
    expect(entityStateAt(after, 'order-1', 5).status).toBe('payment_authorized');
    expect(after.steps[after.indexById.get('c')!]!.outcome).toBe('blocked');
  });

  it('does not mutate its input', () => {
    const frozen = deepFreeze(src(input.map((s) => s.event)));
    const edits = deepFreeze({ a: { dependsOn: ['x'] } });
    expect(() => processEvents({ sourceEvents: frozen, edits, rank: deepFreeze(['x', 'a']) })).not.toThrow();
  });
});

describe('parsing', () => {
  it('reports NDJSON errors with line numbers and keeps valid lines', () => {
    const text = [
      JSON.stringify(ev('a', 'ORDER_CREATED', T0)),
      '{not json',
      '',
      JSON.stringify({ id: 'b', entityId: 'o', type: 'BOGUS', timestamp: T0 }),
      JSON.stringify({ id: 'c', entityId: 'o', type: 'NOTE_ADDED', timestamp: 'yesterday' }),
    ].join('\n');
    const result = parseEventText(text, 'x.ndjson');
    expect(result.fatal).toBeNull();
    expect(result.events.map((e) => e.event.id)).toEqual(['a']);
    expect(result.issues.map((i) => i.line)).toEqual([2, 4, 5]);
    expect(result.issues[1]!.message).toContain('unknown event type');
  });

  it('reports line numbers of invalid elements in a JSON array', () => {
    const text = `[\n  ${JSON.stringify(ev('a', 'ORDER_CREATED', T0))},\n  {"id": "b",\n   "entityId": "o", "type": "NOPE", "timestamp": "${T0}"}\n]`;
    const result = parseEventText(text, 'x.json');
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.line).toBe(2);
    expect(result.issues).toEqual([{ line: 3, message: expect.stringContaining('unknown event type') }]);
  });

  it('returns a fatal error with a line for broken JSON documents', () => {
    const result = parseEventText('[\n {"id": "a"},\n {"id": \n]', 'broken.json');
    expect(result.fatal).not.toBeNull();
    expect(result.fatal!.line).toBeGreaterThanOrEqual(3);
    expect(result.events).toEqual([]);
  });

  it('treats a file without valid events as fatal', () => {
    expect(parseEventText('', 'a.json').fatal?.message).toBe('File is empty');
    expect(parseEventText('{"foo": 1}\n', 'a.ndjson').fatal?.message).toContain('No valid events');
  });
});

describe('datasets', () => {
  it('demo dataset contains every planted problem', () => {
    const { sourceEvents, parseIssues } = loadDemoDataset();
    const result = processEvents({ sourceEvents, parseIssues });
    expect(result.events.length).toBeGreaterThanOrEqual(35);
    expect(DEMO_ENTITY_COUNT).toBeGreaterThanOrEqual(5);
    const codes = new Set(result.diagnostics.map((d) => d.code));
    for (const code of ['parse-error', 'duplicate-id', 'missing-dependency', 'dependency-cycle', 'invalid-transition', 'out-of-order'] as const) {
      expect(codes.has(code)).toBe(true);
    }
    const times = result.events.map((e) => e.time);
    expect(new Set(times).size).toBeLessThan(times.length);
    // evt-013 arrives before evt-012 but depends on it at the same timestamp.
    expect(result.indexById.get('evt-012')!).toBeLessThan(result.indexById.get('evt-013')!);
  });

  it('generates a deterministic 5,000 event dataset that processes quickly', () => {
    const a = generateDataset(5000, 7);
    const b = generateDataset(5000, 7);
    expect(a).toHaveLength(5000);
    expect(a).toEqual(b);
    const started = performance.now();
    const result = processEvents({ sourceEvents: a });
    expect(performance.now() - started).toBeLessThan(2000);
    expect(result.steps.length).toBe(result.events.length);
    expect(result.counts.error).toBeGreaterThan(0);
  });
});
