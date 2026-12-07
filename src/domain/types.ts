/**
 * Domain types shared by the processing engine, the workspace model and the UI.
 * Nothing in this file depends on React.
 */

export const EVENT_TYPES = [
  'ORDER_CREATED',
  'PAYMENT_AUTHORIZED',
  'PAYMENT_FAILED',
  'ORDER_PACKED',
  'ORDER_SHIPPED',
  'ORDER_CANCELLED',
  'REFUND_ISSUED',
  'NOTE_ADDED',
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type Payload = { [key: string]: JsonValue };

/** A validated event exactly as it was supplied by the user (after parsing). */
export interface TraceEvent {
  id: string;
  entityId: string;
  type: EventType;
  timestamp: string;
  dependsOn: string[];
  payload: Payload;
}

/** A parsed event together with where it came from in the source file. */
export interface SourceEvent {
  event: TraceEvent;
  /** 1-based line in the source file (best effort for JSON arrays). */
  line: number;
  /** Position in the source sequence; this is the "original appearance order". */
  sourceIndex: number;
}

/** User modifications made during an investigation, keyed by event id. */
export interface EventEdit {
  disabled?: boolean;
  timestamp?: string;
  dependsOn?: string[];
}

/** An event after user edits have been applied. */
export interface EffectiveEvent extends TraceEvent {
  disabled: boolean;
  /** Epoch milliseconds of `timestamp`, cached for sorting. */
  time: number;
  sourceIndex: number;
  line: number;
  edited: boolean;
}

export type Severity = 'error' | 'warning' | 'info';

export type DiagnosticCode =
  | 'parse-error'
  | 'duplicate-id'
  | 'missing-dependency'
  | 'dependency-cycle'
  | 'unsatisfied-dependency'
  | 'invalid-transition'
  | 'out-of-order';

export interface Diagnostic {
  /** Stable key, unique within one processing result. */
  key: string;
  code: DiagnosticCode;
  severity: Severity;
  message: string;
  /** The event the diagnostic is attached to (if any). */
  eventId?: string;
  /** Other events involved (cycle members, dependencies, …). */
  relatedEventIds?: string[];
  /** Source line, mainly for parse errors and duplicates. */
  line?: number;
}

export interface ParseIssue {
  line: number;
  message: string;
}

export type OrderStatus =
  | 'not_created'
  | 'created'
  | 'payment_failed'
  | 'payment_authorized'
  | 'packed'
  | 'shipped'
  | 'cancelled'
  | 'refunded';

export interface EntityFlags {
  created: boolean;
  paymentAuthorized: boolean;
  packed: boolean;
  shipped: boolean;
  cancelled: boolean;
  refunded: boolean;
}

export interface EntityState {
  entityId: string;
  status: OrderStatus;
  flags: EntityFlags;
  paymentAttempts: number;
  /** Shallow merge of every applied payload (except `note`, see notes). */
  attributes: Payload;
  notes: string[];
  appliedEvents: number;
  lastEventId: string | null;
  updatedAt: string | null;
}

export type StepOutcome = 'applied' | 'rejected' | 'blocked' | 'disabled';

export interface ReplayStep {
  index: number;
  eventId: string;
  entityId: string;
  outcome: StepOutcome;
  /** Human readable explanation when the event was not applied. */
  reason: string | null;
  /** Entity state immediately before this step. */
  before: EntityState;
  /** Entity state after this step (=== before unless applied). */
  after: EntityState;
}
