import { describe, expect, it } from 'vitest';
import type { RawEventRecord } from '../../src/domain/types';
import { processEvents } from '../../src/engine/processor';

describe('Engine deduplication and deterministic ordering', () => {
  it('deduplicates by id keeping the first occurrence and emitting a warning', () => {
    const raw: RawEventRecord[] = [
      {
        id: 'evt-1',
        entityId: 'order-1',
        type: 'ORDER_CREATED',
        timestamp: '2026-01-15T10:00:00.000Z',
        dependsOn: [],
        payload: { amount: 100 },
      },
      {
        id: 'evt-1',
        entityId: 'order-1',
        type: 'ORDER_CREATED',
        timestamp: '2026-01-15T10:05:00.000Z',
        dependsOn: [],
        payload: { amount: 999 },
      },
    ];

    const result = processEvents(raw);
    expect(result.summary.totalRawEvents).toBe(2);
    expect(result.summary.uniqueEvents).toBe(1);
    expect(result.timeline).toHaveLength(1);
    expect(result.timeline[0]?.event.payload.amount).toBe(100);

    const dupDiags = result.diagnostics.filter(
      (d) => d.category === 'duplicate_id'
    );
    expect(dupDiags).toHaveLength(1);
    expect(dupDiags[0]?.severity).toBe('warning');
    expect(dupDiags[0]?.eventId).toBe('evt-1');
  });

  it('orders identical timestamps deterministically: dependency first, then original index, then id', () => {
    const ts = '2026-01-15T10:00:00.000Z';
    const raw: RawEventRecord[] = [
      // Dependent appears before its dependency in input, both sharing identical timestamp
      {
        id: 'evt-b',
        entityId: 'order-1',
        type: 'PAYMENT_AUTHORIZED',
        timestamp: ts,
        dependsOn: ['evt-c'],
        payload: {},
      },
      {
        id: 'evt-z',
        entityId: 'order-2',
        type: 'ORDER_CREATED',
        timestamp: ts,
        dependsOn: [],
        payload: { amount: 10 },
      },
      {
        id: 'evt-c',
        entityId: 'order-1',
        type: 'ORDER_CREATED',
        timestamp: ts,
        dependsOn: [],
        payload: { amount: 20 },
      },
      {
        id: 'evt-a',
        entityId: 'order-3',
        type: 'ORDER_CREATED',
        timestamp: ts,
        dependsOn: [],
        payload: { amount: 30 },
      },
    ];

    const run1 = processEvents(raw);
    const run2 = processEvents(raw);
    const ids1 = run1.timeline.map((s) => s.event.id);
    const ids2 = run2.timeline.map((s) => s.event.id);

    expect(ids1).toEqual(ids2);
    // evt-z (originalIndex 1) -> evt-c (originalIndex 2, unblocks evt-b) -> evt-b (originalIndex 0) -> evt-a (originalIndex 3)
    expect(ids1).toEqual(['evt-z', 'evt-c', 'evt-b', 'evt-a']);
  });
});
