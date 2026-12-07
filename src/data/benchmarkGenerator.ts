import type { RawEventRecord } from '../domain/types';

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a deterministic benchmark stream of at least `count` events (default 5,000)
 * across realistic order lifecycles with controlled anomalies for stress testing.
 */
export function generateBenchmarkDataset(
  count = 5000,
  seed = 20260115
): RawEventRecord[] {
  const targetCount = Math.max(100, count);
  const rand = mulberry32(seed);
  const events: RawEventRecord[] = [];
  const baseMs = Date.parse('2026-01-15T00:00:00.000Z');

  let eventCounter = 1;
  let orderCounter = 1;

  const makeId = (num: number): string => `bench-evt-${String(num).padStart(5, '0')}`;

  while (events.length < targetCount) {
    const entityId = `order-${String(orderCounter).padStart(4, '0')}`;
    const orderStartOffsetMs = orderCounter * 4000;
    const amount = Math.round((25 + rand() * 475) * 100) / 100;

    const createdId = makeId(eventCounter++);
    const createdTs = new Date(baseMs + orderStartOffsetMs).toISOString();
    events.push({
      id: createdId,
      entityId,
      type: 'ORDER_CREATED',
      timestamp: createdTs,
      dependsOn: [],
      payload: { amount, currency: 'USD', batch: Math.ceil(orderCounter / 100) },
    });

    if (events.length >= targetCount) break;

    const scenario = orderCounter % 25;

    // Every 25th order injects a missing dependency for realistic diagnostics
    if (scenario === 0) {
      const authId = makeId(eventCounter++);
      events.push({
        id: authId,
        entityId,
        type: 'PAYMENT_AUTHORIZED',
        timestamp: new Date(baseMs + orderStartOffsetMs + 500).toISOString(),
        dependsOn: [createdId, `missing-dep-${orderCounter}`],
        payload: { gateway: 'stripe' },
      });
    } else if (scenario === 13 && events.length + 2 <= targetCount) {
      // Inject an isolated 2-node dependency cycle
      const idA = makeId(eventCounter++);
      const idB = makeId(eventCounter++);
      events.push({
        id: idA,
        entityId,
        type: 'PAYMENT_AUTHORIZED',
        timestamp: new Date(baseMs + orderStartOffsetMs + 500).toISOString(),
        dependsOn: [createdId, idB],
        payload: { gateway: 'stripe' },
      });
      events.push({
        id: idB,
        entityId,
        type: 'ORDER_PACKED',
        timestamp: new Date(baseMs + orderStartOffsetMs + 1000).toISOString(),
        dependsOn: [idA],
        payload: { warehouse: 'BENCH-01' },
      });
    } else if (scenario === 7 && events.length + 2 <= targetCount) {
      // Failed payment then cancel
      const failId = makeId(eventCounter++);
      events.push({
        id: failId,
        entityId,
        type: 'PAYMENT_FAILED',
        timestamp: new Date(baseMs + orderStartOffsetMs + 500).toISOString(),
        dependsOn: [createdId],
        payload: { failureCode: 'CARD_DECLINED' },
      });
      const cancelId = makeId(eventCounter++);
      events.push({
        id: cancelId,
        entityId,
        type: 'ORDER_CANCELLED',
        timestamp: new Date(baseMs + orderStartOffsetMs + 1000).toISOString(),
        dependsOn: [failId],
        payload: { cancelReason: 'payment_timeout' },
      });
    } else {
      // Standard lifecycle: auth -> note -> packed -> shipped (with occasional out-of-order pair)
      const authId = makeId(eventCounter++);
      const packedId = makeId(eventCounter++);
      const shippedId = makeId(eventCounter++);

      const authTs = new Date(baseMs + orderStartOffsetMs + 500).toISOString();
      // Every 5th order shares timestamp between packed and shipped for tie-break coverage
      const packedTs = new Date(baseMs + orderStartOffsetMs + 1000).toISOString();
      const shippedTs = new Date(
        baseMs + orderStartOffsetMs + (orderCounter % 5 === 0 ? 1000 : 1500)
      ).toISOString();

      events.push({
        id: authId,
        entityId,
        type: 'PAYMENT_AUTHORIZED',
        timestamp: authTs,
        dependsOn: [createdId],
        payload: { gateway: orderCounter % 2 === 0 ? 'stripe' : 'adyen' },
      });

      if (events.length >= targetCount) break;

      if (orderCounter % 4 === 0 && events.length + 2 <= targetCount) {
        // Deliberately push shipped before packed in raw stream
        events.push({
          id: shippedId,
          entityId,
          type: 'ORDER_SHIPPED',
          timestamp: shippedTs,
          dependsOn: [packedId],
          payload: { trackingNumber: `TRK-B-${orderCounter}` },
        });
        events.push({
          id: packedId,
          entityId,
          type: 'ORDER_PACKED',
          timestamp: packedTs,
          dependsOn: [authId],
          payload: { warehouse: 'WH-BENCH' },
        });
      } else {
        events.push({
          id: packedId,
          entityId,
          type: 'ORDER_PACKED',
          timestamp: packedTs,
          dependsOn: [authId],
          payload: { warehouse: 'WH-BENCH' },
        });
        if (events.length < targetCount) {
          events.push({
            id: shippedId,
            entityId,
            type: 'ORDER_SHIPPED',
            timestamp: shippedTs,
            dependsOn: [packedId],
            payload: { trackingNumber: `TRK-B-${orderCounter}` },
          });
        }
      }

      // Every 10th order adds an invalid cancel or duplicate ID
      if (orderCounter % 50 === 0 && events.length < targetCount) {
        events.push({
          id: authId,
          entityId,
          type: 'PAYMENT_AUTHORIZED',
          timestamp: authTs,
          dependsOn: [createdId],
          payload: { duplicate: true },
        });
      } else if (orderCounter % 30 === 0 && events.length < targetCount) {
        events.push({
          id: makeId(eventCounter++),
          entityId,
          type: 'ORDER_CANCELLED',
          timestamp: new Date(baseMs + orderStartOffsetMs + 2000).toISOString(),
          dependsOn: [shippedId],
          payload: { cancelReason: 'post_ship_anomaly' },
        });
      } else if (orderCounter % 6 === 0 && events.length < targetCount) {
        events.push({
          id: makeId(eventCounter++),
          entityId,
          type: 'NOTE_ADDED',
          timestamp: new Date(baseMs + orderStartOffsetMs + 1800).toISOString(),
          dependsOn: [authId],
          payload: { note: 'Automated benchmark audit verified' },
        });
      }
    }

    orderCounter += 1;
  }

  return events.slice(0, targetCount);
}
