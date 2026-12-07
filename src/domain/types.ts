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

export type OrderStatus =
  | 'not_created'
  | 'created'
  | 'payment_authorized'
  | 'payment_failed'
  | 'packed'
  | 'shipped'
  | 'cancelled'
  | 'refunded';

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export type DiagnosticCategory =
  | 'duplicate_id'
  | 'missing_dependency'
  | 'dependency_cycle'
  | 'invalid_transition'
  | 'parse_error'
  | 'info';

export type TimelineStepOutcome =
  | 'applied'
  | 'skipped_disabled'
  | 'blocked_missing_dependency'
  | 'blocked_cycle'
  | 'invalid_transition';

export interface RawEventRecord {
  readonly id: string;
  readonly entityId: string;
  readonly type: EventType;
  readonly timestamp: string;
  readonly dependsOn: readonly string[];
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface NormalizedEvent extends RawEventRecord {
  readonly timestampMs: number;
  readonly originalIndex: number;
  readonly sourceLine?: number;
}

export interface EffectiveEvent extends NormalizedEvent {
  readonly disabled: boolean;
  readonly hasOverrides: boolean;
  readonly originalTimestamp: string;
  readonly originalDependsOn: readonly string[];
}

export interface EventOverride {
  readonly disabled?: boolean;
  readonly timestamp?: string;
  readonly dependsOn?: readonly string[];
}

export interface WorkspaceEdits {
  readonly overrides: Readonly<Record<string, EventOverride>>;
  readonly customOrder: readonly string[];
}

export interface ParseErrorRecord {
  readonly line: number;
  readonly reason: string;
  readonly rawSnippet?: string;
}

export interface EntityState {
  readonly entityId: string;
  readonly status: OrderStatus;
  readonly created: boolean;
  readonly paymentAuthorized: boolean;
  readonly packed: boolean;
  readonly shipped: boolean;
  readonly cancelled: boolean;
  readonly refunded: boolean;
  readonly amount?: number;
  readonly currency?: string;
  readonly trackingNumber?: string;
  readonly cancelReason?: string;
  readonly refundAmount?: number;
  readonly notes: readonly string[];
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly appliedEventCount: number;
  readonly lastEventId: string | null;
  readonly lastEventType: EventType | null;
  readonly lastTimestamp: string | null;
}

export interface FieldDiff {
  readonly field: string;
  readonly before: unknown;
  readonly after: unknown;
  readonly kind: 'added' | 'changed' | 'removed';
}

export interface Diagnostic {
  readonly id: string;
  readonly category: DiagnosticCategory;
  readonly severity: DiagnosticSeverity;
  readonly eventId: string | null;
  readonly relatedEventIds: readonly string[];
  readonly entityId?: string;
  readonly line?: number;
  readonly message: string;
  readonly details?: string;
}

export interface TimelineStep {
  readonly index: number;
  readonly event: EffectiveEvent;
  readonly outcome: TimelineStepOutcome;
  readonly applied: boolean;
  readonly entityStateBefore: EntityState;
  readonly entityStateAfter: EntityState;
  readonly changedFields: readonly FieldDiff[];
  readonly diagnosticIds: readonly string[];
  readonly failureReason?: string;
  readonly searchText: string;
}

export interface EngineSummary {
  readonly totalRawEvents: number;
  readonly uniqueEvents: number;
  readonly appliedEvents: number;
  readonly disabledEvents: number;
  readonly invalidEvents: number;
  readonly blockedEvents: number;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly infoCount: number;
}

export interface EngineResult {
  readonly timeline: readonly TimelineStep[];
  readonly replayOrder: readonly string[];
  readonly appliedEventIds: readonly string[];
  readonly diagnostics: readonly Diagnostic[];
  readonly diagnosticsByEventId: ReadonlyMap<string, readonly Diagnostic[]>;
  readonly entityIds: readonly string[];
  readonly finalStates: ReadonlyMap<string, EntityState>;
  readonly entityStepIndices: ReadonlyMap<string, readonly number[]>;
  readonly stepIndexByEventId: ReadonlyMap<string, number>;
  readonly cycleEventIds: ReadonlySet<string>;
  readonly blockedEventIds: ReadonlySet<string>;
  readonly activeGraph: {
    readonly dependencies: ReadonlyMap<string, readonly string[]>;
    readonly dependents: ReadonlyMap<string, readonly string[]>;
  };
  readonly summary: EngineSummary;
}

export type FilterSeverityOption = 'all' | DiagnosticSeverity | 'applied';

export interface FilterState {
  readonly entityId: string;
  readonly eventType: 'all' | EventType;
  readonly severity: FilterSeverityOption;
  readonly keyword: string;
}

export type ThemeMode = 'dark' | 'light';

export type PlaybackSpeed = 0.5 | 1 | 2 | 4;

export interface ForensicsExportReport {
  readonly schemaVersion: number;
  readonly exportedAt: string;
  readonly datasetName: string;
  readonly summary: EngineSummary;
  readonly originalEvents: readonly RawEventRecord[];
  readonly userEdits: WorkspaceEdits;
  readonly replayOrder: readonly string[];
  readonly timelineOrder: readonly string[];
  readonly finalStates: Readonly<Record<string, EntityState>>;
  readonly diagnostics: readonly Diagnostic[];
}
