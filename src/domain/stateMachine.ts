import type { EffectiveEvent, EntityState, FieldDiff } from './types';

export function createInitialEntityState(entityId: string): EntityState {
  return {
    entityId,
    status: 'not_created',
    created: false,
    paymentAuthorized: false,
    packed: false,
    shipped: false,
    cancelled: false,
    refunded: false,
    notes: [],
    attributes: {},
    appliedEventCount: 0,
    lastEventId: null,
    lastEventType: null,
    lastTimestamp: null,
  };
}

export type TransitionResult =
  | {
      readonly applied: true;
      readonly nextState: EntityState;
      readonly changedFields: readonly FieldDiff[];
    }
  | {
      readonly applied: false;
      readonly reason: string;
    };

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) {
        return false;
      }
    }
    return true;
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) {
    return false;
  }
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(objB, key)) {
      return false;
    }
    if (!deepEqual(objA[key], objB[key])) {
      return false;
    }
  }
  return true;
}

const TRACKED_TOP_FIELDS: readonly (keyof EntityState)[] = [
  'status',
  'created',
  'paymentAuthorized',
  'packed',
  'shipped',
  'cancelled',
  'refunded',
  'amount',
  'currency',
  'trackingNumber',
  'cancelReason',
  'refundAmount',
  'notes',
  'appliedEventCount',
  'lastEventId',
  'lastEventType',
  'lastTimestamp',
];

export function computeEntityStateDiff(
  before: EntityState,
  after: EntityState
): FieldDiff[] {
  const diffs: FieldDiff[] = [];

  for (const field of TRACKED_TOP_FIELDS) {
    const prevVal = before[field];
    const nextVal = after[field];
    if (!deepEqual(prevVal, nextVal)) {
      const kind: FieldDiff['kind'] =
        prevVal === undefined && nextVal !== undefined
          ? 'added'
          : prevVal !== undefined && nextVal === undefined
            ? 'removed'
            : 'changed';
      diffs.push({
        field,
        before: prevVal,
        after: nextVal,
        kind,
      });
    }
  }

  const allAttrKeys = new Set<string>([
    ...Object.keys(before.attributes),
    ...Object.keys(after.attributes),
  ]);

  for (const key of Array.from(allAttrKeys).sort()) {
    const hasBefore = Object.prototype.hasOwnProperty.call(before.attributes, key);
    const hasAfter = Object.prototype.hasOwnProperty.call(after.attributes, key);
    const prevVal = before.attributes[key];
    const nextVal = after.attributes[key];

    if (!hasBefore && hasAfter) {
      diffs.push({
        field: `attributes.${key}`,
        before: undefined,
        after: nextVal,
        kind: 'added',
      });
    } else if (hasBefore && !hasAfter) {
      diffs.push({
        field: `attributes.${key}`,
        before: prevVal,
        after: undefined,
        kind: 'removed',
      });
    } else if (!deepEqual(prevVal, nextVal)) {
      diffs.push({
        field: `attributes.${key}`,
        before: prevVal,
        after: nextVal,
        kind: 'changed',
      });
    }
  }

  return diffs;
}

const KNOWN_PROJECTED_KEYS = new Set<string>([
  'status',
  'amount',
  'currency',
  'trackingNumber',
  'cancelReason',
  'refundAmount',
  'note',
  'message',
  'text',
]);

function extractNoteText(payload: Readonly<Record<string, unknown>>): string {
  const candidate = payload.note ?? payload.message ?? payload.text;
  if (typeof candidate === 'string' && candidate.trim().length > 0) {
    return candidate.trim();
  }
  const serialized = JSON.stringify(payload);
  return serialized === '{}' ? 'Note recorded' : serialized;
}

export function applyEventToEntityState(
  prevState: EntityState,
  event: EffectiveEvent
): TransitionResult {
  const { type, payload } = event;

  let nextStatus = prevState.status;
  let created = prevState.created;
  let paymentAuthorized = prevState.paymentAuthorized;
  let packed = prevState.packed;
  let shipped = prevState.shipped;
  let cancelled = prevState.cancelled;
  let refunded = prevState.refunded;
  let nextNotes = prevState.notes;

  switch (type) {
    case 'ORDER_CREATED': {
      if (prevState.status !== 'not_created' || prevState.created) {
        return {
          applied: false,
          reason: `ORDER_CREATED is only valid when status is not_created (current: ${prevState.status}).`,
        };
      }
      nextStatus = 'created';
      created = true;
      break;
    }

    case 'PAYMENT_AUTHORIZED': {
      if (!prevState.created) {
        return {
          applied: false,
          reason: 'PAYMENT_AUTHORIZED requires ORDER_CREATED first.',
        };
      }
      if (prevState.paymentAuthorized) {
        return {
          applied: false,
          reason: 'PAYMENT_AUTHORIZED is invalid because payment is already authorized.',
        };
      }
      if (prevState.cancelled || prevState.shipped || prevState.refunded) {
        return {
          applied: false,
          reason: `PAYMENT_AUTHORIZED is not allowed when order status is ${prevState.status}.`,
        };
      }
      nextStatus = 'payment_authorized';
      paymentAuthorized = true;
      break;
    }

    case 'PAYMENT_FAILED': {
      if (!prevState.created) {
        return {
          applied: false,
          reason: 'PAYMENT_FAILED requires ORDER_CREATED first.',
        };
      }
      if (prevState.paymentAuthorized) {
        return {
          applied: false,
          reason: 'PAYMENT_FAILED is invalid after PAYMENT_AUTHORIZED.',
        };
      }
      if (prevState.cancelled || prevState.shipped || prevState.refunded) {
        return {
          applied: false,
          reason: `PAYMENT_FAILED is not allowed when order status is ${prevState.status}.`,
        };
      }
      nextStatus = 'payment_failed';
      break;
    }

    case 'ORDER_PACKED': {
      if (!prevState.paymentAuthorized) {
        return {
          applied: false,
          reason: `ORDER_PACKED requires PAYMENT_AUTHORIZED first (current status: ${prevState.status}).`,
        };
      }
      if (prevState.packed) {
        return {
          applied: false,
          reason: 'ORDER_PACKED is invalid because the order is already packed.',
        };
      }
      if (prevState.shipped || prevState.cancelled || prevState.refunded) {
        return {
          applied: false,
          reason: `ORDER_PACKED is not allowed when order status is ${prevState.status}.`,
        };
      }
      nextStatus = 'packed';
      packed = true;
      break;
    }

    case 'ORDER_SHIPPED': {
      if (!prevState.packed) {
        return {
          applied: false,
          reason: `ORDER_SHIPPED requires ORDER_PACKED first (current status: ${prevState.status}).`,
        };
      }
      if (prevState.shipped) {
        return {
          applied: false,
          reason: 'ORDER_SHIPPED is invalid because the order is already shipped.',
        };
      }
      if (prevState.cancelled || prevState.refunded) {
        return {
          applied: false,
          reason: `ORDER_SHIPPED is not allowed when order status is ${prevState.status}.`,
        };
      }
      nextStatus = 'shipped';
      shipped = true;
      break;
    }

    case 'ORDER_CANCELLED': {
      if (!prevState.created) {
        return {
          applied: false,
          reason: 'ORDER_CANCELLED requires ORDER_CREATED first.',
        };
      }
      if (prevState.shipped) {
        return {
          applied: false,
          reason: 'ORDER_CANCELLED is only valid before ORDER_SHIPPED.',
        };
      }
      if (prevState.cancelled || prevState.refunded) {
        return {
          applied: false,
          reason: `ORDER_CANCELLED is not allowed when order status is ${prevState.status}.`,
        };
      }
      nextStatus = 'cancelled';
      cancelled = true;
      break;
    }

    case 'REFUND_ISSUED': {
      if (!prevState.paymentAuthorized && !prevState.shipped) {
        return {
          applied: false,
          reason: 'REFUND_ISSUED requires PAYMENT_AUTHORIZED or ORDER_SHIPPED first.',
        };
      }
      if (prevState.refunded) {
        return {
          applied: false,
          reason: 'REFUND_ISSUED is invalid because a refund was already issued.',
        };
      }
      nextStatus = 'refunded';
      refunded = true;
      break;
    }

    case 'NOTE_ADDED': {
      // NOTE_ADDED never alters business status or lifecycle flags.
      nextNotes = [...prevState.notes, extractNoteText(payload)];
      break;
    }
  }

  let amount = prevState.amount;
  if (typeof payload.amount === 'number' && Number.isFinite(payload.amount)) {
    amount = payload.amount;
  }

  let currency = prevState.currency;
  if (typeof payload.currency === 'string' && payload.currency.length > 0) {
    currency = payload.currency;
  }

  let trackingNumber = prevState.trackingNumber;
  if (typeof payload.trackingNumber === 'string' && payload.trackingNumber.length > 0) {
    trackingNumber = payload.trackingNumber;
  }

  let cancelReason = prevState.cancelReason;
  if (typeof payload.cancelReason === 'string' && payload.cancelReason.length > 0) {
    cancelReason = payload.cancelReason;
  }

  let refundAmount = prevState.refundAmount;
  if (typeof payload.refundAmount === 'number' && Number.isFinite(payload.refundAmount)) {
    refundAmount = payload.refundAmount;
  }

  // Merge non-canonical payload attributes without letting payload.status override state machine status.
  const nextAttributes: Record<string, unknown> = { ...prevState.attributes };
  for (const [key, value] of Object.entries(payload)) {
    if (!KNOWN_PROJECTED_KEYS.has(key)) {
      nextAttributes[key] = value;
    }
  }

  const nextState: EntityState = {
    entityId: prevState.entityId,
    status: nextStatus,
    created,
    paymentAuthorized,
    packed,
    shipped,
    cancelled,
    refunded,
    amount,
    currency,
    trackingNumber,
    cancelReason,
    refundAmount,
    notes: nextNotes,
    attributes: nextAttributes,
    appliedEventCount: prevState.appliedEventCount + 1,
    lastEventId: event.id,
    lastEventType: event.type,
    lastTimestamp: event.timestamp,
  };

  return {
    applied: true,
    nextState,
    changedFields: computeEntityStateDiff(prevState, nextState),
  };
}
