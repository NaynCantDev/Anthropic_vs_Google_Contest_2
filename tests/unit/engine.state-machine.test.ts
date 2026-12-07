import { describe, expect, it } from 'vitest';
import type { RawEventRecord } from '../../src/domain/types';
import {
  getEntityStatesAtIndex,
  getEntityStatesAtTimestamp,
  processEvents,
} from '../../src/engine/processor';

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object') {
    Object.freeze(obj);
    for (const val of Object.values(obj as Record<string, unknown>)) {
      deepFreeze(val);
    }
  }
  return obj;
}

describe('Entity state machine, mid-timeline replay, and immutability', () => {
  it('enforces transition rules, keeps invalid events unapplied, and preserves business status on NOTE_ADDED', () => {
    const raw: RawEventRecord[] = deepFreeze([
      {
        id: 'e1',
        entityId: 'order-1',
        type: 'ORDER_CREATED',
        timestamp: '2026-01-15T10:00:00.000Z',
        dependsOn: [],
        payload: { amount: 120, currency: 'USD' },
      },
      {
        id: 'e2-invalid-ship',
        entityId: 'order-1',
        type: 'ORDER_SHIPPED',
        timestamp: '2026-01-15T10:01:00.000Z',
        dependsOn: ['e1'],
        payload: { trackingNumber: 'BAD' },
      },
      {
        id: 'e3-note',
        entityId: 'order-1',
        type: 'NOTE_ADDED',
        timestamp: '2026-01-15T10:02:00.000Z',
        dependsOn: ['e1'],
        payload: { note: 'Checked warehouse' },
      },
      {
        id: 'e4-auth',
        entityId: 'order-1',
        type: 'PAYMENT_AUTHORIZED',
        timestamp: '2026-01-15T10:03:00.000Z',
        dependsOn: ['e1'],
        payload: {},
      },
      {
        id: 'e5-fail-invalid',
        entityId: 'order-1',
        type: 'PAYMENT_FAILED',
        timestamp: '2026-01-15T10:04:00.000Z',
        dependsOn: ['e4-auth'],
        payload: {},
      },
      {
        id: 'e6-pack',
        entityId: 'order-1',
        type: 'ORDER_PACKED',
        timestamp: '2026-01-15T10:05:00.000Z',
        dependsOn: ['e4-auth'],
        payload: {},
      },
      {
        id: 'e7-ship',
        entityId: 'order-1',
        type: 'ORDER_SHIPPED',
        timestamp: '2026-01-15T10:06:00.000Z',
        dependsOn: ['e6-pack'],
        payload: { trackingNumber: 'TRK-GOOD' },
      },
      {
        id: 'e8-cancel-invalid',
        entityId: 'order-1',
        type: 'ORDER_CANCELLED',
        timestamp: '2026-01-15T10:07:00.000Z',
        dependsOn: ['e7-ship'],
        payload: {},
      },
      {
        id: 'e9-refund',
        entityId: 'order-1',
        type: 'REFUND_ISSUED',
        timestamp: '2026-01-15T10:08:00.000Z',
        dependsOn: ['e7-ship'],
        payload: { refundAmount: 120 },
      },
    ]);

    const result = processEvents(raw);
    expect(result.timeline[1]?.applied).toBe(false);
    expect(result.timeline[1]?.outcome).toBe('invalid_transition');
    expect(result.timeline[2]?.entityStateAfter.status).toBe('created');
    expect(result.timeline[2]?.entityStateAfter.notes).toEqual([
      'Checked warehouse',
    ]);
    expect(result.timeline[4]?.outcome).toBe('invalid_transition');
    expect(result.timeline[7]?.outcome).toBe('invalid_transition');

    const finalState = result.finalStates.get('order-1');
    expect(finalState?.status).toBe('refunded');
    expect(finalState?.trackingNumber).toBe('TRK-GOOD');
    expect(finalState?.refundAmount).toBe(120);
  });

  it('replays accurately up to a midpoint index or timestamp and recomputes when past events change', () => {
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
        timestamp: '2026-01-15T10:05:00.000Z',
        dependsOn: ['e1'],
        payload: {},
      },
      {
        id: 'e3',
        entityId: 'order-1',
        type: 'ORDER_PACKED',
        timestamp: '2026-01-15T10:10:00.000Z',
        dependsOn: ['e2'],
        payload: {},
      },
    ];

    const result = processEvents(raw);
    expect(getEntityStatesAtIndex(result, -1).get('order-1')?.status).toBe(
      'not_created'
    );
    expect(getEntityStatesAtIndex(result, 1).get('order-1')?.status).toBe(
      'payment_authorized'
    );
    expect(
      getEntityStatesAtTimestamp(result, '2026-01-15T10:05:00.000Z').get('order-1')
        ?.status
    ).toBe('payment_authorized');

    // Disabling past event e2 invalidates downstream e3
    const edited = processEvents(raw, {
      overrides: { e2: { disabled: true } },
      customOrder: [],
    });
    expect(edited.timeline.find((s) => s.event.id === 'e3')?.applied).toBe(false);
    expect(edited.finalStates.get('order-1')?.status).toBe('created');
  });
});
