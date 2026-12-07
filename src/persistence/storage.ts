import {
  EVENT_TYPES,
  type EventOverride,
  type FilterSeverityOption,
  type FilterState,
  type ParseErrorRecord,
  type PlaybackSpeed,
  type RawEventRecord,
  type ThemeMode,
  type WorkspaceEdits,
} from '../domain/types';
import { isPlainObject, validateRawEventRecord } from '../engine/parser';
import { createEmptyEdits } from '../engine/processor';

export const STORAGE_KEY = 'eventtrace-studio:workspace:v1';
export const STORAGE_SCHEMA_VERSION = 1;

export interface PersistedWorkspaceV1 {
  readonly schemaVersion: typeof STORAGE_SCHEMA_VERSION;
  readonly datasetName: string;
  readonly rawEvents: readonly RawEventRecord[];
  readonly parseErrors: readonly ParseErrorRecord[];
  readonly edits: WorkspaceEdits;
  readonly cursor: number;
  readonly selectedEventId: string | null;
  readonly selectedEntityId: string | null;
  readonly filters: FilterState;
  readonly theme: ThemeMode;
  readonly speed: PlaybackSpeed;
}

export interface LoadWorkspaceResult {
  readonly state: PersistedWorkspaceV1;
  readonly recoveredFromCorruption: boolean;
  readonly recoveryReason?: string;
}

export function createDefaultFilters(): FilterState {
  return {
    entityId: 'all',
    eventType: 'all',
    severity: 'all',
    keyword: '',
  };
}

export function createDefaultPersistedWorkspace(): PersistedWorkspaceV1 {
  return {
    schemaVersion: STORAGE_SCHEMA_VERSION,
    datasetName: 'empty-workspace',
    rawEvents: [],
    parseErrors: [],
    edits: createEmptyEdits(),
    cursor: -1,
    selectedEventId: null,
    selectedEntityId: null,
    filters: createDefaultFilters(),
    theme: 'dark',
    speed: 1,
  };
}

const VALID_SEVERITIES = new Set<FilterSeverityOption>([
  'all',
  'error',
  'warning',
  'info',
  'applied',
]);
const VALID_SPEEDS = new Set<PlaybackSpeed>([0.5, 1, 2, 4]);
const VALID_EVENT_TYPES = new Set<string>(EVENT_TYPES);

function sanitizeEdits(rawEdits: unknown): WorkspaceEdits | null {
  if (!isPlainObject(rawEdits)) {
    return null;
  }
  const overrides: Record<string, EventOverride> = {};
  if (rawEdits.overrides !== undefined) {
    if (!isPlainObject(rawEdits.overrides)) {
      return null;
    }
    for (const [id, value] of Object.entries(rawEdits.overrides)) {
      if (!isPlainObject(value)) {
        continue;
      }
      const next: { disabled?: boolean; timestamp?: string; dependsOn?: string[] } = {};
      if (typeof value.disabled === 'boolean') {
        next.disabled = value.disabled;
      }
      if (typeof value.timestamp === 'string' && Number.isFinite(Date.parse(value.timestamp))) {
        next.timestamp = value.timestamp;
      }
      if (Array.isArray(value.dependsOn)) {
        next.dependsOn = value.dependsOn.filter(
          (item): item is string => typeof item === 'string' && item.trim().length > 0
        );
      }
      if (
        next.disabled !== undefined ||
        next.timestamp !== undefined ||
        next.dependsOn !== undefined
      ) {
        overrides[id] = next;
      }
    }
  }

  let customOrder: string[] = [];
  if (rawEdits.customOrder !== undefined) {
    if (!Array.isArray(rawEdits.customOrder)) {
      return null;
    }
    customOrder = rawEdits.customOrder.filter(
      (id): id is string => typeof id === 'string' && id.trim().length > 0
    );
  }

  return { overrides, customOrder };
}

function sanitizeFilters(rawFilters: unknown): FilterState {
  const fallback = createDefaultFilters();
  if (!isPlainObject(rawFilters)) {
    return fallback;
  }

  const entityId =
    typeof rawFilters.entityId === 'string' && rawFilters.entityId.length > 0
      ? rawFilters.entityId
      : fallback.entityId;

  const eventType =
    rawFilters.eventType === 'all' ||
    (typeof rawFilters.eventType === 'string' && VALID_EVENT_TYPES.has(rawFilters.eventType))
      ? (rawFilters.eventType as FilterState['eventType'])
      : fallback.eventType;

  const severity =
    typeof rawFilters.severity === 'string' &&
    VALID_SEVERITIES.has(rawFilters.severity as FilterSeverityOption)
      ? (rawFilters.severity as FilterSeverityOption)
      : fallback.severity;

  const keyword = typeof rawFilters.keyword === 'string' ? rawFilters.keyword : '';

  return {
    entityId,
    eventType,
    severity,
    keyword,
  };
}

function sanitizeParseErrors(rawErrors: unknown): ParseErrorRecord[] {
  if (!Array.isArray(rawErrors)) {
    return [];
  }
  const result: ParseErrorRecord[] = [];
  for (const item of rawErrors) {
    if (
      isPlainObject(item) &&
      typeof item.line === 'number' &&
      Number.isFinite(item.line) &&
      typeof item.reason === 'string'
    ) {
      result.push({
        line: item.line,
        reason: item.reason,
        ...(typeof item.rawSnippet === 'string' ? { rawSnippet: item.rawSnippet } : {}),
      });
    }
  }
  return result;
}

export function loadPersistedWorkspace(
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined
): LoadWorkspaceResult {
  const fallback = createDefaultPersistedWorkspace();
  if (!storage) {
    return { state: fallback, recoveredFromCorruption: false };
  }

  let rawText: string | null = null;
  try {
    rawText = storage.getItem(STORAGE_KEY);
  } catch {
    return {
      state: fallback,
      recoveredFromCorruption: true,
      recoveryReason: 'localStorage could not be accessed.',
    };
  }

  if (rawText === null || rawText.trim().length === 0) {
    return { state: fallback, recoveredFromCorruption: false };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      state: fallback,
      recoveredFromCorruption: true,
      recoveryReason: 'Saved workspace JSON was corrupted and reset to defaults.',
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      state: fallback,
      recoveredFromCorruption: true,
      recoveryReason: 'Saved workspace payload had an unexpected root shape.',
    };
  }

  if (parsed.schemaVersion !== STORAGE_SCHEMA_VERSION) {
    return {
      state: fallback,
      recoveredFromCorruption: true,
      recoveryReason: `Unsupported saved schema version (${String(parsed.schemaVersion)}).`,
    };
  }

  if (!Array.isArray(parsed.rawEvents)) {
    return {
      state: fallback,
      recoveredFromCorruption: true,
      recoveryReason: 'Saved workspace was missing a valid "rawEvents" array.',
    };
  }

  const validEvents: RawEventRecord[] = [];
  for (let i = 0; i < parsed.rawEvents.length; i += 1) {
    const check = validateRawEventRecord(parsed.rawEvents[i], i + 1);
    if (!check.ok) {
      return {
        state: fallback,
        recoveredFromCorruption: true,
        recoveryReason: `Saved workspace contained an invalid event at index ${i}.`,
      };
    }
    validEvents.push(check.event);
  }

  const edits = parsed.edits === undefined ? createEmptyEdits() : sanitizeEdits(parsed.edits);
  if (!edits) {
    return {
      state: fallback,
      recoveredFromCorruption: true,
      recoveryReason: 'Saved workspace edits had an invalid structure.',
    };
  }

  const datasetName =
    typeof parsed.datasetName === 'string' && parsed.datasetName.trim().length > 0
      ? parsed.datasetName
      : 'restored-workspace';

  const cursor =
    typeof parsed.cursor === 'number' && Number.isInteger(parsed.cursor)
      ? Math.max(-1, Math.min(parsed.cursor, validEvents.length - 1))
      : validEvents.length > 0
        ? validEvents.length - 1
        : -1;

  const selectedEventId =
    typeof parsed.selectedEventId === 'string' ? parsed.selectedEventId : null;
  const selectedEntityId =
    typeof parsed.selectedEntityId === 'string' ? parsed.selectedEntityId : null;
  const theme: ThemeMode = parsed.theme === 'light' ? 'light' : 'dark';
  const speed: PlaybackSpeed =
    typeof parsed.speed === 'number' && VALID_SPEEDS.has(parsed.speed as PlaybackSpeed)
      ? (parsed.speed as PlaybackSpeed)
      : 1;

  return {
    state: {
      schemaVersion: STORAGE_SCHEMA_VERSION,
      datasetName,
      rawEvents: validEvents,
      parseErrors: sanitizeParseErrors(parsed.parseErrors),
      edits,
      cursor,
      selectedEventId,
      selectedEntityId,
      filters: sanitizeFilters(parsed.filters),
      theme,
      speed,
    },
    recoveredFromCorruption: false,
  };
}

export function savePersistedWorkspace(
  payload: PersistedWorkspaceV1,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined
): { readonly ok: boolean; readonly error?: string } {
  if (!storage) {
    return { ok: false, error: 'localStorage is unavailable.' };
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to save workspace to localStorage.';
    return { ok: false, error: message };
  }
}
