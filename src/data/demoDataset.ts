import type { RawEventRecord } from '../domain/types';

export const DEMO_DATASET_NAME = 'forensics-demo-40-events';

/**
 * Curated 40-event (39 unique + 1 duplicate), 6-entity forensics stream containing:
 * - Out-of-order arrivals (evt-006 before evt-005, evt-012 before evt-011, evt-034 before evt-033)
 * - Duplicate event ID (evt-009 appears twice with differing payloads)
 * - Missing dependency (evt-016 -> evt-missing-404, downstream evt-017 blocked)
 * - 3-node dependency cycle (evt-020 -> evt-021 -> evt-022 -> evt-020)
 * - Invalid transitions (evt-026, evt-027, evt-035, evt-039)
 * - Multiple identical-timestamp clusters (both dependency-linked and independent)
 */
export const DEMO_EVENTS: readonly RawEventRecord[] = [
  // order-101: Clean fulfillment with out-of-order arrival and shared timestamps
  {
    id: 'evt-001',
    entityId: 'order-101',
    type: 'ORDER_CREATED',
    timestamp: '2026-01-15T10:00:00.000Z',
    dependsOn: [],
    payload: { amount: 240.0, currency: 'USD', customerTier: 'pro' },
  },
  {
    id: 'evt-002',
    entityId: 'order-101',
    type: 'NOTE_ADDED',
    timestamp: '2026-01-15T10:00:00.000Z',
    dependsOn: ['evt-001'],
    payload: { note: 'Priority warehouse queue assigned', operator: 'sys-bot' },
  },
  {
    id: 'evt-003',
    entityId: 'order-101',
    type: 'PAYMENT_AUTHORIZED',
    timestamp: '2026-01-15T10:01:15.000Z',
    dependsOn: ['evt-001'],
    payload: { gateway: 'stripe', authCode: 'AUTH-9910' },
  },
  {
    id: 'evt-004',
    entityId: 'order-101',
    type: 'NOTE_ADDED',
    timestamp: '2026-01-15T10:01:15.000Z',
    dependsOn: [],
    payload: { note: 'Fraud score check passed (0.04)' },
  },
  // Deliberately out of order: evt-006 arrives before evt-005
  {
    id: 'evt-006',
    entityId: 'order-101',
    type: 'ORDER_SHIPPED',
    timestamp: '2026-01-15T10:06:00.000Z',
    dependsOn: ['evt-005'],
    payload: { trackingNumber: 'TRK-101-8821', carrier: 'DHL' },
  },
  {
    id: 'evt-005',
    entityId: 'order-101',
    type: 'ORDER_PACKED',
    timestamp: '2026-01-15T10:04:00.000Z',
    dependsOn: ['evt-003'],
    payload: { packageWeightKg: 1.8, warehouse: 'SGN-01' },
  },
  {
    id: 'evt-007',
    entityId: 'order-101',
    type: 'NOTE_ADDED',
    timestamp: '2026-01-15T10:07:30.000Z',
    dependsOn: ['evt-006'],
    payload: { note: 'Customer notified with tracking link' },
  },

  // order-102: Payment retry, cancellation, and duplicate ID anomaly
  {
    id: 'evt-008',
    entityId: 'order-102',
    type: 'ORDER_CREATED',
    timestamp: '2026-01-15T10:10:00.000Z',
    dependsOn: [],
    payload: { amount: 89.5, currency: 'USD', channel: 'web' },
  },
  {
    id: 'evt-009',
    entityId: 'order-102',
    type: 'PAYMENT_FAILED',
    timestamp: '2026-01-15T10:11:00.000Z',
    dependsOn: ['evt-008'],
    payload: { failureCode: 'INSUFFICIENT_FUNDS', attempt: 1 },
  },
  // Duplicate ID of evt-009 (engine keeps first occurrence and logs warning)
  {
    id: 'evt-009',
    entityId: 'order-102',
    type: 'PAYMENT_FAILED',
    timestamp: '2026-01-15T10:11:00.000Z',
    dependsOn: ['evt-008'],
    payload: { failureCode: 'DUPLICATE_WEBHOOK_RETRY', attempt: 99 },
  },
  {
    id: 'evt-010',
    entityId: 'order-102',
    type: 'NOTE_ADDED',
    timestamp: '2026-01-15T10:11:30.000Z',
    dependsOn: ['evt-009'],
    payload: { note: 'Retry link sent to buyer' },
  },
  // Out of order: evt-012 arrives before evt-011
  {
    id: 'evt-012',
    entityId: 'order-102',
    type: 'ORDER_CANCELLED',
    timestamp: '2026-01-15T10:15:00.000Z',
    dependsOn: ['evt-011'],
    payload: { cancelReason: 'buyer_requested_cancel' },
  },
  {
    id: 'evt-011',
    entityId: 'order-102',
    type: 'NOTE_ADDED',
    timestamp: '2026-01-15T10:13:00.000Z',
    dependsOn: ['evt-010'],
    payload: { note: 'Buyer requested cancellation in support chat' },
  },
  {
    id: 'evt-013',
    entityId: 'order-102',
    type: 'NOTE_ADDED',
    timestamp: '2026-01-15T10:15:00.000Z',
    dependsOn: ['evt-012'],
    payload: { note: 'Cancellation confirmation archived' },
  },

  // order-103: Missing dependency blocking downstream events
  {
    id: 'evt-014',
    entityId: 'order-103',
    type: 'ORDER_CREATED',
    timestamp: '2026-01-15T10:20:00.000Z',
    dependsOn: [],
    payload: { amount: 520.0, currency: 'USD', itemCount: 4 },
  },
  {
    id: 'evt-015',
    entityId: 'order-103',
    type: 'PAYMENT_AUTHORIZED',
    timestamp: '2026-01-15T10:21:00.000Z',
    dependsOn: ['evt-014'],
    payload: { gateway: 'adyen', authCode: 'ADY-441' },
  },
  {
    id: 'evt-016',
    entityId: 'order-103',
    type: 'ORDER_PACKED',
    timestamp: '2026-01-15T10:22:00.000Z',
    dependsOn: ['evt-015', 'evt-missing-404'],
    payload: { warehouse: 'HAN-02', boxCount: 2 },
  },
  {
    id: 'evt-017',
    entityId: 'order-103',
    type: 'ORDER_SHIPPED',
    timestamp: '2026-01-15T10:24:00.000Z',
    dependsOn: ['evt-016'],
    payload: { trackingNumber: 'TRK-103-PENDING' },
  },
  {
    id: 'evt-018',
    entityId: 'order-103',
    type: 'NOTE_ADDED',
    timestamp: '2026-01-15T10:25:00.000Z',
    dependsOn: ['evt-015'],
    payload: { note: 'Inventory lock verified for high-value parcel' },
  },

  // order-104: 3-node dependency cycle + recovery note
  {
    id: 'evt-019',
    entityId: 'order-104',
    type: 'ORDER_CREATED',
    timestamp: '2026-01-15T10:30:00.000Z',
    dependsOn: [],
    payload: { amount: 159.0, currency: 'EUR', region: 'EU-WEST' },
  },
  {
    id: 'evt-020',
    entityId: 'order-104',
    type: 'PAYMENT_AUTHORIZED',
    timestamp: '2026-01-15T10:31:00.000Z',
    dependsOn: ['evt-019', 'evt-022'],
    payload: { gateway: 'sepa', authCode: 'SEPA-771' },
  },
  {
    id: 'evt-021',
    entityId: 'order-104',
    type: 'ORDER_PACKED',
    timestamp: '2026-01-15T10:32:00.000Z',
    dependsOn: ['evt-020'],
    payload: { warehouse: 'FRA-01' },
  },
  {
    id: 'evt-022',
    entityId: 'order-104',
    type: 'NOTE_ADDED',
    timestamp: '2026-01-15T10:33:00.000Z',
    dependsOn: ['evt-021'],
    payload: { note: 'Misconfigured cyclic compliance hook' },
  },
  {
    id: 'evt-023',
    entityId: 'order-104',
    type: 'NOTE_ADDED',
    timestamp: '2026-01-15T10:34:00.000Z',
    dependsOn: ['evt-019'],
    payload: { note: 'Manual review ticket #INC-408 opened' },
  },

  // order-105: Multiple invalid state transitions + successful refund flow
  {
    id: 'evt-024',
    entityId: 'order-105',
    type: 'ORDER_CREATED',
    timestamp: '2026-01-15T10:40:00.000Z',
    dependsOn: [],
    payload: { amount: 310.25, currency: 'USD', promoCode: 'WINTER10' },
  },
  {
    id: 'evt-025',
    entityId: 'order-105',
    type: 'PAYMENT_AUTHORIZED',
    timestamp: '2026-01-15T10:41:00.000Z',
    dependsOn: ['evt-024'],
    payload: { gateway: 'stripe', authCode: 'STR-5592' },
  },
  // Invalid: PAYMENT_FAILED after PAYMENT_AUTHORIZED
  {
    id: 'evt-026',
    entityId: 'order-105',
    type: 'PAYMENT_FAILED',
    timestamp: '2026-01-15T10:42:00.000Z',
    dependsOn: ['evt-025'],
    payload: { failureCode: 'LATE_ACQUIRER_TIMEOUT' },
  },
  // Invalid: ORDER_SHIPPED before ORDER_PACKED
  {
    id: 'evt-027',
    entityId: 'order-105',
    type: 'ORDER_SHIPPED',
    timestamp: '2026-01-15T10:43:00.000Z',
    dependsOn: ['evt-025'],
    payload: { trackingNumber: 'TRK-ERR-105' },
  },
  {
    id: 'evt-028',
    entityId: 'order-105',
    type: 'ORDER_PACKED',
    timestamp: '2026-01-15T10:44:00.000Z',
    dependsOn: ['evt-025'],
    payload: { warehouse: 'LAX-04' },
  },
  {
    id: 'evt-029',
    entityId: 'order-105',
    type: 'ORDER_SHIPPED',
    timestamp: '2026-01-15T10:45:00.000Z',
    dependsOn: ['evt-028'],
    payload: { trackingNumber: 'TRK-105-9901', carrier: 'FedEx' },
  },
  {
    id: 'evt-030',
    entityId: 'order-105',
    type: 'REFUND_ISSUED',
    timestamp: '2026-01-15T10:48:00.000Z',
    dependsOn: ['evt-029'],
    payload: { refundAmount: 310.25, reason: 'damaged_in_transit' },
  },

  // order-106: Identical timestamps, out-of-order arrival, invalid post-ship cancel & duplicate create
  {
    id: 'evt-031',
    entityId: 'order-106',
    type: 'ORDER_CREATED',
    timestamp: '2026-01-15T11:00:00.000Z',
    dependsOn: [],
    payload: { amount: 75.0, currency: 'USD', express: true },
  },
  {
    id: 'evt-032',
    entityId: 'order-106',
    type: 'PAYMENT_AUTHORIZED',
    timestamp: '2026-01-15T11:00:00.000Z',
    dependsOn: ['evt-031'],
    payload: { gateway: 'paypal', authCode: 'PP-3321' },
  },
  // Out of order + same timestamp as evt-033
  {
    id: 'evt-034',
    entityId: 'order-106',
    type: 'ORDER_SHIPPED',
    timestamp: '2026-01-15T11:01:00.000Z',
    dependsOn: ['evt-033'],
    payload: { trackingNumber: 'TRK-106-3004', carrier: 'UPS' },
  },
  {
    id: 'evt-033',
    entityId: 'order-106',
    type: 'ORDER_PACKED',
    timestamp: '2026-01-15T11:01:00.000Z',
    dependsOn: ['evt-032'],
    payload: { warehouse: 'NYC-02' },
  },
  // Invalid: ORDER_CANCELLED after ORDER_SHIPPED
  {
    id: 'evt-035',
    entityId: 'order-106',
    type: 'ORDER_CANCELLED',
    timestamp: '2026-01-15T11:02:00.000Z',
    dependsOn: ['evt-034'],
    payload: { cancelReason: 'late_cancel_attempt' },
  },
  {
    id: 'evt-036',
    entityId: 'order-106',
    type: 'NOTE_ADDED',
    timestamp: '2026-01-15T11:02:00.000Z',
    dependsOn: [],
    payload: { note: 'Cancel rejected automatically because parcel already shipped' },
  },
  {
    id: 'evt-037',
    entityId: 'order-106',
    type: 'NOTE_ADDED',
    timestamp: '2026-01-15T11:02:00.000Z',
    dependsOn: [],
    payload: { note: 'Audit trail entry #2 at identical timestamp' },
  },
  {
    id: 'evt-038',
    entityId: 'order-106',
    type: 'REFUND_ISSUED',
    timestamp: '2026-01-15T11:05:00.000Z',
    dependsOn: ['evt-034'],
    payload: { refundAmount: 15.0, reason: 'shipping_delay_credit' },
  },
  // Invalid: ORDER_CREATED after entity already created
  {
    id: 'evt-039',
    entityId: 'order-106',
    type: 'ORDER_CREATED',
    timestamp: '2026-01-15T11:06:00.000Z',
    dependsOn: [],
    payload: { amount: 75.0, currency: 'USD', duplicateTrigger: true },
  },
];
