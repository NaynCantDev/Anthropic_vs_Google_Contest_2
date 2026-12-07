import type { EventType, Payload, SourceEvent, TraceEvent } from '../domain/types';

/** Small, fast deterministic PRNG so a dataset can be rebuilt from its seed. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BASE = Date.parse('2026-02-01T08:00:00.000Z');

/**
 * Generates a large, deterministic stream for performance testing. It mixes
 * healthy lifecycles with the same anomalies as the demo (duplicates, missing
 * dependencies, invalid transitions, cycles, shared timestamps and
 * out-of-order arrival) at low rates.
 */
export function generateDataset(count = 5000, seed = 42): SourceEvent[] {
  const rand = mulberry32(seed);
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
  const events: TraceEvent[] = [];
  let seq = 0;
  const nextId = () => `gen-${String(++seq).padStart(6, '0')}`;
  let entityNo = 0;

  const add = (entityId: string, type: EventType, time: number, dependsOn: string[], payload: Payload): string => {
    const id = nextId();
    // Second-level granularity on purpose: it creates many shared timestamps.
    events.push({ id, entityId, type, timestamp: new Date(Math.floor(time / 1000) * 1000).toISOString(), dependsOn, payload });
    return id;
  };

  while (events.length < count) {
    entityNo++;
    const entityId = `order-${String(entityNo).padStart(5, '0')}`;
    let time = BASE + entityNo * 23_000 + Math.floor(rand() * 60_000);
    const step = () => (time += 1000 * Math.floor(1 + rand() * 300));
    const roll = rand();
    const amount = Math.round(10 + rand() * 490);

    const created = add(entityId, 'ORDER_CREATED', time, [], { amount, currency: 'EUR' });
    let last = created;
    if (rand() < 0.15) last = add(entityId, 'PAYMENT_FAILED', step(), [created], { reason: pick(['card_declined', 'timeout', 'fraud_check']) });
    if (roll < 0.08) {
      add(entityId, 'ORDER_CANCELLED', step(), [last], { reason: 'customer_request' });
      continue;
    }
    const paid = add(entityId, 'PAYMENT_AUTHORIZED', step(), [created], { provider: pick(['stripe', 'adyen', 'paypal']) });
    if (roll < 0.1) {
      // Invalid transition: shipped without packing.
      add(entityId, 'ORDER_SHIPPED', step(), [paid], { carrier: 'UPS' });
      continue;
    }
    const packed = add(entityId, 'ORDER_PACKED', step(), [paid], { warehouse: pick(['AMS-1', 'AMS-2', 'BER-1']) });
    if (rand() < 0.3) add(entityId, 'NOTE_ADDED', time, [], { note: pick(['Gift wrap', 'Fragile', 'Call before delivery']) });
    if (roll < 0.16) {
      add(entityId, 'ORDER_CANCELLED', step(), [packed], { reason: 'out_of_stock' });
      add(entityId, 'REFUND_ISSUED', step(), [], { refundAmount: amount });
      continue;
    }
    const missing = roll < 0.18 ? [`gen-missing-${entityNo}`] : [];
    const shipped = add(entityId, 'ORDER_SHIPPED', step(), [packed, ...missing], { carrier: pick(['DHL', 'DPD', 'UPS']) });
    if (roll > 0.9) add(entityId, 'REFUND_ISSUED', step(), [shipped], { refundAmount: Math.round(amount / 2) });
    if (roll > 0.985) {
      // Two notes that depend on each other: a dependency cycle.
      const a = nextId();
      const b = nextId();
      const at = new Date(Math.floor(step() / 1000) * 1000).toISOString();
      events.push({ id: a, entityId, type: 'NOTE_ADDED', timestamp: at, dependsOn: [b], payload: { note: 'cycle A' } });
      events.push({ id: b, entityId, type: 'NOTE_ADDED', timestamp: at, dependsOn: [a], payload: { note: 'cycle B' } });
    }
  }
  // Duplicates: re-send ~1% of events (same id, arriving a bit later).
  const duplicates = Math.floor(count * 0.01);
  events.length = Math.min(events.length, count - duplicates);
  for (let i = 0; i < duplicates && events.length > 0; i++) {
    const at = Math.floor(rand() * events.length);
    const original = events[at]!;
    const insertAt = Math.min(events.length, at + 1 + Math.floor(rand() * 20));
    events.splice(insertAt, 0, { ...original, payload: { ...original.payload, retry: true } });
  }

  // Out-of-order arrival: swap ~5% of neighbours.
  for (let i = 0; i < events.length - 3; i++) {
    if (rand() < 0.05) {
      const j = i + 1 + Math.floor(rand() * 3);
      [events[i], events[j]] = [events[j]!, events[i]!];
    }
  }

  return events.map((event, i) => ({ event, line: i + 1, sourceIndex: i }));
}
