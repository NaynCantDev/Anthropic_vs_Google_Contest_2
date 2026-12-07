import type { EventType, Payload, SourceEvent, ParseIssue } from '../domain/types';
import { parseEventText } from '../engine/parse';

type Row = [id: string, entityId: string, type: EventType, time: string, dependsOn: string[], payload: Payload];

const DAY = '2026-01-15T';
const t = (hhmmss: string) => `${DAY}${hhmmss}.000Z`;

/**
 * Hand-written demo stream. It is listed in *arrival* order, which is
 * deliberately not timestamp order. Planted problems:
 *  - out-of-order arrival: evt-004 before evt-003, evt-008 before evt-007, …
 *  - duplicate id: evt-025 arrives twice (retried webhook)
 *  - missing dependency: evt-027 depends on evt-099, which never arrives
 *  - dependency cycle: evt-029 → evt-031 → evt-030 → evt-029
 *  - invalid transitions: evt-020 ships before packing, evt-032 cancels a shipped order
 *  - shared timestamps: evt-012/013/014 at 10:15:00 (evt-013 arrives first but
 *    depends on evt-012), evt-024/035 at 10:30:00, evt-023/034 at 11:00:00
 *  - one malformed NDJSON line (parse error)
 */
const ROWS: Row[] = [
  ['evt-001', 'order-17', 'ORDER_CREATED', t('10:00:00'), [], { amount: 120, currency: 'EUR', status: 'created', customer: 'c-881' }],
  ['evt-002', 'order-17', 'PAYMENT_AUTHORIZED', t('10:02:00'), ['evt-001'], { provider: 'stripe', authCode: 'A-1182' }],
  ['evt-006', 'order-23', 'ORDER_CREATED', t('10:05:00'), [], { amount: 89.5, currency: 'EUR', customer: 'c-112' }],
  ['evt-008', 'order-23', 'PAYMENT_AUTHORIZED', t('10:08:00'), ['evt-006'], { provider: 'adyen', authCode: 'B-5521' }],
  ['evt-007', 'order-23', 'PAYMENT_FAILED', t('10:06:00'), ['evt-006'], { reason: 'card_declined' }],
  ['evt-004', 'order-17', 'ORDER_SHIPPED', t('10:30:00'), ['evt-003'], { carrier: 'DHL', tracking: 'JD0142' }],
  ['evt-003', 'order-17', 'ORDER_PACKED', t('10:10:00'), ['evt-002'], { warehouse: 'AMS-2', items: 3 }],
  ['evt-013', 'order-31', 'PAYMENT_AUTHORIZED', t('10:15:00'), ['evt-012'], { provider: 'stripe', authCode: 'C-0098' }],
  ['evt-014', 'order-31', 'NOTE_ADDED', t('10:15:00'), [], { note: 'Priority customer', author: 'support' }],
  ['evt-012', 'order-31', 'ORDER_CREATED', t('10:15:00'), [], { amount: 240, currency: 'EUR', customer: 'c-044' }],
  ['evt-009', 'order-23', 'ORDER_PACKED', t('10:20:00'), ['evt-008'], { warehouse: 'AMS-1', items: 1 }],
  ['evt-018', 'order-42', 'ORDER_CREATED', t('10:20:00'), [], { amount: 56, currency: 'EUR', customer: 'c-301' }],
  ['evt-019', 'order-42', 'PAYMENT_AUTHORIZED', t('10:22:00'), ['evt-018'], { provider: 'paypal', authCode: 'D-7710' }],
  ['evt-010', 'order-23', 'ORDER_CANCELLED', t('10:25:00'), ['evt-009'], { reason: 'customer_request' }],
  ['evt-033', 'order-23', 'NOTE_ADDED', t('10:26:00'), [], { note: 'Refund approved by support', author: 'support' }],
  ['evt-011', 'order-23', 'REFUND_ISSUED', t('10:26:00'), ['evt-010'], { refundAmount: 89.5 }],
  ['evt-035', 'order-58', 'NOTE_ADDED', t('10:30:00'), ['evt-024'], { note: 'Large order — manual review', author: 'risk' }],
  ['evt-024', 'order-58', 'ORDER_CREATED', t('10:30:00'), [], { amount: 300, currency: 'EUR', customer: 'c-777' }],
  ['evt-036', 'order-58', 'PAYMENT_FAILED', t('10:31:00'), ['evt-024'], { reason: 'insufficient_funds' }],
  ['evt-005', 'order-17', 'NOTE_ADDED', t('10:31:00'), ['evt-004'], { note: 'Customer requested gift wrap', author: 'support' }],
  ['evt-025', 'order-58', 'PAYMENT_AUTHORIZED', t('10:33:00'), ['evt-024'], { provider: 'stripe', authCode: 'E-3301' }],
  ['evt-020', 'order-42', 'ORDER_SHIPPED', t('10:35:00'), ['evt-019'], { carrier: 'UPS', tracking: '1Z-77A' }],
  ['evt-025', 'order-58', 'PAYMENT_AUTHORIZED', t('10:34:00'), ['evt-024'], { provider: 'stripe', authCode: 'E-3301', retry: true }],
  ['evt-015', 'order-31', 'ORDER_PACKED', t('10:40:00'), ['evt-013'], { warehouse: 'AMS-2', items: 4 }],
  ['evt-021', 'order-42', 'ORDER_PACKED', t('10:45:00'), ['evt-019'], { warehouse: 'AMS-1', items: 2 }],
  ['evt-022', 'order-42', 'NOTE_ADDED', t('10:46:00'), [], { note: 'Carrier pickup rescheduled', author: 'ops' }],
  ['evt-026', 'order-58', 'ORDER_PACKED', t('10:50:00'), ['evt-025'], { warehouse: 'AMS-2', items: 7 }],
  ['evt-016', 'order-31', 'ORDER_SHIPPED', t('10:55:00'), ['evt-015'], { carrier: 'DHL', tracking: 'JD0177' }],
  ['evt-034', 'order-42', 'NOTE_ADDED', t('11:00:00'), ['evt-023'], { note: 'Shipping label printed twice', author: 'ops' }],
  ['evt-023', 'order-42', 'ORDER_SHIPPED', t('11:00:00'), ['evt-021'], { carrier: 'UPS', tracking: '1Z-77B' }],
  ['evt-027', 'order-58', 'ORDER_SHIPPED', t('11:05:00'), ['evt-026', 'evt-099'], { carrier: 'DPD', tracking: 'DPD-5512' }],
  ['evt-028', 'order-58', 'NOTE_ADDED', t('11:06:00'), [], { note: 'Warehouse scan missing', author: 'ops' }],
  ['evt-017', 'order-31', 'REFUND_ISSUED', t('11:10:00'), ['evt-016'], { refundAmount: 20, reason: 'damaged_item' }],
  ['evt-032', 'order-31', 'ORDER_CANCELLED', t('11:15:00'), [], { reason: 'duplicate_ticket' }],
  ['evt-029', 'order-17', 'NOTE_ADDED', t('11:20:00'), ['evt-031'], { note: 'Escalated to finance', author: 'support' }],
  ['evt-030', 'order-17', 'REFUND_ISSUED', t('11:20:00'), ['evt-029'], { refundAmount: 120 }],
  ['evt-031', 'order-17', 'NOTE_ADDED', t('11:21:00'), ['evt-030'], { note: 'Finance confirmed refund', author: 'finance' }],
  ['evt-037', 'order-23', 'NOTE_ADDED', t('11:30:00'), [], { note: 'Case closed', author: 'support' }],
];

/** Inserted after this many rows to demonstrate a parse error with a line number. */
const MALFORMED_AFTER = 30;
const MALFORMED_LINE = '{"id": "evt-038", "entityId": "order-17", "type": "NOTE_ADDED", "timestamp": ';

export function demoNdjson(): string {
  const lines = ROWS.map(([id, entityId, type, timestamp, dependsOn, payload]) =>
    JSON.stringify({ id, entityId, type, timestamp, dependsOn, payload }),
  );
  lines.splice(MALFORMED_AFTER, 0, MALFORMED_LINE);
  return `${lines.join('\n')}\n`;
}

export function loadDemoDataset(): { sourceEvents: SourceEvent[]; parseIssues: ParseIssue[] } {
  const parsed = parseEventText(demoNdjson(), 'demo.ndjson');
  return { sourceEvents: parsed.events, parseIssues: parsed.issues };
}

export const DEMO_ENTITY_COUNT = new Set(ROWS.map((r) => r[1])).size;
export const DEMO_RECORD_COUNT = ROWS.length;
