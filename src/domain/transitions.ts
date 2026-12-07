import type { EntityState, EventType, OrderStatus, Payload, TraceEvent } from './types';

export function initialEntityState(entityId: string): EntityState {
  return {
    entityId,
    status: 'not_created',
    flags: {
      created: false,
      paymentAuthorized: false,
      packed: false,
      shipped: false,
      cancelled: false,
      refunded: false,
    },
    paymentAttempts: 0,
    attributes: {},
    notes: [],
    appliedEvents: 0,
    lastEventId: null,
    updatedAt: null,
  };
}

export type TransitionResult =
  | { ok: true; state: EntityState }
  | { ok: false; reason: string };

/**
 * Returns null when `type` may be applied to `state`, otherwise the reason it
 * may not. Rules are expressed on flags rather than on the single status so
 * that e.g. a refund after a cancellation of a paid order stays valid.
 */
export function transitionError(state: EntityState, type: EventType): string | null {
  const f = state.flags;
  switch (type) {
    case 'ORDER_CREATED':
      return f.created ? 'Order was already created' : null;
    case 'PAYMENT_AUTHORIZED':
      if (!f.created) return 'Payment authorized before ORDER_CREATED';
      if (f.cancelled) return 'Payment authorized on a cancelled order';
      if (f.paymentAuthorized) return 'Payment was already authorized';
      return null;
    case 'PAYMENT_FAILED':
      if (!f.created) return 'Payment failed before ORDER_CREATED';
      if (f.cancelled) return 'Payment failed on a cancelled order';
      if (f.paymentAuthorized) return 'Payment failed after a successful authorization';
      return null;
    case 'ORDER_PACKED':
      if (!f.paymentAuthorized) return 'Order packed before PAYMENT_AUTHORIZED';
      if (f.cancelled) return 'Order packed after cancellation';
      if (f.packed) return 'Order was already packed';
      return null;
    case 'ORDER_SHIPPED':
      if (!f.packed) return 'Order shipped before ORDER_PACKED';
      if (f.cancelled) return 'Order shipped after cancellation';
      if (f.shipped) return 'Order was already shipped';
      return null;
    case 'ORDER_CANCELLED':
      if (!f.created) return 'Order cancelled before ORDER_CREATED';
      if (f.shipped) return 'Order cancelled after ORDER_SHIPPED';
      if (f.cancelled) return 'Order was already cancelled';
      return null;
    case 'REFUND_ISSUED':
      if (!f.paymentAuthorized && !f.shipped) {
        return 'Refund issued before PAYMENT_AUTHORIZED or ORDER_SHIPPED';
      }
      if (f.refunded) return 'Refund was already issued';
      return null;
    case 'NOTE_ADDED':
      return null;
  }
}

const STATUS_AFTER: Record<Exclude<EventType, 'NOTE_ADDED'>, OrderStatus> = {
  ORDER_CREATED: 'created',
  PAYMENT_AUTHORIZED: 'payment_authorized',
  PAYMENT_FAILED: 'payment_failed',
  ORDER_PACKED: 'packed',
  ORDER_SHIPPED: 'shipped',
  ORDER_CANCELLED: 'cancelled',
  REFUND_ISSUED: 'refunded',
};

function mergePayload(attributes: Payload, payload: Payload, type: EventType): Payload {
  const next: Payload = { ...attributes };
  for (const [key, value] of Object.entries(payload)) {
    // `status` in a payload is informational; the business status is derived
    // from the state machine, so we never let a payload overwrite it.
    if (key === 'status') continue;
    if (type === 'NOTE_ADDED' && key === 'note') continue;
    next[key] = value;
  }
  return next;
}

/** Pure transition: never mutates `state` or `event`. */
export function applyTransition(state: EntityState, event: TraceEvent): TransitionResult {
  const error = transitionError(state, event.type);
  if (error) return { ok: false, reason: error };

  const flags = { ...state.flags };
  let status = state.status;
  let paymentAttempts = state.paymentAttempts;
  let notes = state.notes;

  switch (event.type) {
    case 'ORDER_CREATED':
      flags.created = true;
      break;
    case 'PAYMENT_AUTHORIZED':
      flags.paymentAuthorized = true;
      paymentAttempts += 1;
      break;
    case 'PAYMENT_FAILED':
      paymentAttempts += 1;
      break;
    case 'ORDER_PACKED':
      flags.packed = true;
      break;
    case 'ORDER_SHIPPED':
      flags.shipped = true;
      break;
    case 'ORDER_CANCELLED':
      flags.cancelled = true;
      break;
    case 'REFUND_ISSUED':
      flags.refunded = true;
      break;
    case 'NOTE_ADDED': {
      const note = event.payload['note'];
      notes = [...notes, typeof note === 'string' ? note : JSON.stringify(event.payload)];
      break;
    }
  }
  if (event.type !== 'NOTE_ADDED') status = STATUS_AFTER[event.type];

  return {
    ok: true,
    state: {
      entityId: state.entityId,
      status,
      flags,
      paymentAttempts,
      attributes: mergePayload(state.attributes, event.payload, event.type),
      notes,
      appliedEvents: state.appliedEvents + 1,
      lastEventId: event.id,
      updatedAt: event.timestamp,
    },
  };
}
