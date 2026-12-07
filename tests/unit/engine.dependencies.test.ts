import { describe, expect, it } from 'vitest';
import type { RawEventRecord } from '../../src/domain/types';
import { canMoveEvent } from '../../src/engine/dependencyGraph';
import { processEvents } from '../../src/engine/processor';

describe('Engine dependency graph, missing deps, and cycle detection', () => {
  it('detects missing dependencies and blocks downstream dependents without applying them', () => {
    const raw: RawEventRecord[] = [
      {
        id: 'e1',
        entityId: 'order-1',
        type: 'ORDER_CREATED',
        timestamp: '2026-01-15T10:00:00.000Z',
        dependsOn: [],
        payload: { amount: 50 },
      },
      {
        id: 'e2',
        entityId: 'order-1',
        type: 'PAYMENT_AUTHORIZED',
        timestamp: '2026-01-15T10:01:00.000Z',
        dependsOn: ['e1', 'missing-999'],
        payload: {},
      },
      {
        id: 'e3',
        entityId: 'order-1',
        type: 'ORDER_PACKED',
        timestamp: '2026-01-15T10:02:00.000Z',
        dependsOn: ['e2'],
        payload: {},
      },
    ];

    const result = processEvents(raw);
    expect(result.appliedEventIds).toEqual(['e1']);
    expect(result.blockedEventIds.has('e2')).toBe(true);
    expect(result.blockedEventIds.has('e3')).toBe(true);
    expect(result.finalStates.get('order-1')?.status).toBe('created');

    const missingDiag = result.diagnostics.find(
      (d) => d.category === 'missing_dependency' && d.eventId === 'e2'
    );
    expect(missingDiag).toBeDefined();
    expect(missingDiag?.severity).toBe('error');
  });

  it('detects 3-node cycles and self-loops safely without hanging or applying cyclic nodes', () => {
    const raw: RawEventRecord[] = [
      {
        id: 'c1',
        entityId: 'order-1',
        type: 'ORDER_CREATED',
        timestamp: '2026-01-15T10:00:00.000Z',
        dependsOn: ['c3'],
        payload: {},
      },
      {
        id: 'c2',
        entityId: 'order-1',
        type: 'PAYMENT_AUTHORIZED',
        timestamp: '2026-01-15T10:01:00.000Z',
        dependsOn: ['c1'],
        payload: {},
      },
      {
        id: 'c3',
        entityId: 'order-1',
        type: 'ORDER_PACKED',
        timestamp: '2026-01-15T10:02:00.000Z',
        dependsOn: ['c2'],
        payload: {},
      },
      {
        id: 'self-loop',
        entityId: 'order-2',
        type: 'ORDER_CREATED',
        timestamp: '2026-01-15T10:03:00.000Z',
        dependsOn: ['self-loop'],
        payload: {},
      },
    ];

    const result = processEvents(raw);
    expect(result.cycleEventIds.has('c1')).toBe(true);
    expect(result.cycleEventIds.has('c2')).toBe(true);
    expect(result.cycleEventIds.has('c3')).toBe(true);
    expect(result.cycleEventIds.has('self-loop')).toBe(true);
    expect(result.appliedEventIds).toEqual([]);

    const cycleDiags = result.diagnostics.filter(
      (d) => d.category === 'dependency_cycle'
    );
    expect(cycleDiags.length).toBeGreaterThanOrEqual(2);
  });

  it('handles a 5,000-node linear dependency chain iteratively without stack overflow', () => {
    const raw: RawEventRecord[] = [];
    const baseMs = Date.parse('2026-01-15T00:00:00.000Z');
    for (let i = 0; i < 5000; i += 1) {
      raw.push({
        id: `chain-${i}`,
        entityId: 'order-chain',
        type: i === 0 ? 'ORDER_CREATED' : 'NOTE_ADDED',
        timestamp: new Date(baseMs + i * 100).toISOString(),
        dependsOn: i === 0 ? [] : [`chain-${i - 1}`],
        payload: { note: `step-${i}` },
      });
    }

    const result = processEvents(raw);
    expect(result.cycleEventIds.size).toBe(0);
    expect(result.appliedEventIds).toHaveLength(5000);
  });

  it('prevents reordering an event ahead of its dependency or behind its dependent', () => {
    const raw: RawEventRecord[] = [
      {
        id: 'e1',
        entityId: 'order-1',
        type: 'ORDER_CREATED',
        timestamp: '2026-01-15T10:00:00.000Z',
        dependsOn: [],
        payload: {},
      },
      {
        id: 'e2',
        entityId: 'order-1',
        type: 'PAYMENT_AUTHORIZED',
        timestamp: '2026-01-15T10:01:00.000Z',
        dependsOn: ['e1'],
        payload: {},
      },
      {
        id: 'e3',
        entityId: 'order-2',
        type: 'ORDER_CREATED',
        timestamp: '2026-01-15T10:02:00.000Z',
        dependsOn: [],
        payload: {},
      },
    ];

    const result = processEvents(raw);
    // Moving e2 before e1 violates dependency
    const illegalMove = canMoveEvent(result, 'e2', 0);
    expect(illegalMove.allowed).toBe(false);

    // Moving independent e3 to index 0 is allowed
    const legalMove = canMoveEvent(result, 'e3', 0);
    expect(legalMove.allowed).toBe(true);
  });
});
