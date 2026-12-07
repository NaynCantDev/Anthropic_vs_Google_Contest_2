import type { EventEdit, ParseIssue, SourceEvent } from '../domain/types';
import { loadDemoDataset } from '../data/demo';
import { generateDataset } from '../data/generate';
import { parseTimestamp, validateEvent } from '../engine/parse';
import { EMPTY_FILTERS, sanitizeFilters, type Filters } from './filters';
import { EMPTY_WORKSPACE, type Workspace, type WorkspaceSource } from './workspace';

export const STORAGE_KEY = 'eventtrace-studio:session';
export const SCHEMA_VERSION = 1;
export const MAX_GENERATED_EVENTS = 50_000;

export type Theme = 'dark' | 'light';
export const SPEEDS = [0.5, 1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];

export interface Session {
  workspace: Workspace;
  cursor: number;
  filters: Filters;
  theme: Theme;
  speed: Speed;
  selectedEventId: string | null;
  selectedEntityId: string | null;
}

export const DEFAULT_SESSION: Session = {
  workspace: EMPTY_WORKSPACE,
  cursor: 0,
  filters: EMPTY_FILTERS,
  theme: 'dark',
  speed: 1,
  selectedEventId: null,
  selectedEntityId: null,
};

/** Serialised workspace: large reproducible datasets are stored as a recipe. */
interface StoredWorkspace {
  name: string;
  source: WorkspaceSource;
  events?: { event: unknown; line: number }[];
  parseIssues?: ParseIssue[];
  edits: Record<string, EventEdit>;
  rank: string[] | null;
}

interface StoredSession {
  schemaVersion: number;
  savedAt: string;
  workspace: StoredWorkspace;
  cursor: number;
  filters: Filters;
  theme: Theme;
  speed: Speed;
  selectedEventId: string | null;
  selectedEntityId: string | null;
}

export function serializeSession(session: Session): string {
  const ws = session.workspace;
  const stored: StoredSession = {
    schemaVersion: SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    workspace: {
      name: ws.name,
      source: ws.source,
      ...(ws.source.kind === 'imported'
        ? { events: ws.sourceEvents.map((s) => ({ event: s.event, line: s.line })), parseIssues: [...ws.parseIssues] }
        : {}),
      edits: { ...ws.edits },
      rank: ws.rank ? [...ws.rank] : null,
    },
    cursor: session.cursor,
    filters: session.filters,
    theme: session.theme,
    speed: session.speed,
    selectedEventId: session.selectedEventId,
    selectedEntityId: session.selectedEntityId,
  };
  return JSON.stringify(stored);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeEdits(value: unknown): Record<string, EventEdit> {
  if (!isRecord(value)) return {};
  const edits: Record<string, EventEdit> = {};
  for (const [id, raw] of Object.entries(value)) {
    if (!isRecord(raw)) continue;
    const edit: EventEdit = {};
    if (typeof raw['disabled'] === 'boolean') edit.disabled = raw['disabled'];
    if (typeof raw['timestamp'] === 'string' && parseTimestamp(raw['timestamp']) !== null) edit.timestamp = raw['timestamp'];
    if (Array.isArray(raw['dependsOn']) && raw['dependsOn'].every((d) => typeof d === 'string')) {
      edit.dependsOn = [...(raw['dependsOn'] as string[])];
    }
    if (Object.keys(edit).length) edits[id] = edit;
  }
  return edits;
}

function sanitizeSource(value: unknown): WorkspaceSource | null {
  if (!isRecord(value)) return null;
  switch (value['kind']) {
    case 'empty':
      return { kind: 'empty' };
    case 'demo':
      return { kind: 'demo' };
    case 'generated': {
      const { seed, count } = value;
      if (typeof seed !== 'number' || !Number.isInteger(seed)) return null;
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > MAX_GENERATED_EVENTS) return null;
      return { kind: 'generated', seed, count };
    }
    case 'imported':
      return { kind: 'imported', fileName: typeof value['fileName'] === 'string' ? value['fileName'] : 'import' };
    default:
      return null;
  }
}

/** Rebuilds a workspace; throws on anything that cannot be trusted. */
function restoreWorkspace(value: unknown): Workspace {
  if (!isRecord(value)) throw new Error('workspace is not an object');
  const source = sanitizeSource(value['source']);
  if (!source) throw new Error('unknown workspace source');

  let sourceEvents: SourceEvent[] = [];
  let parseIssues: ParseIssue[] = [];
  if (source.kind === 'demo') {
    ({ sourceEvents, parseIssues } = loadDemoDataset());
  } else if (source.kind === 'generated') {
    sourceEvents = generateDataset(source.count, source.seed);
  } else if (source.kind === 'imported') {
    const events = value['events'];
    if (!Array.isArray(events)) throw new Error('imported events missing');
    sourceEvents = events.map((item, i) => {
      // Re-validate: stored data may have been edited by hand or truncated.
      const result = validateEvent(isRecord(item) ? item['event'] : undefined);
      if (!result.ok) throw new Error(`stored event #${i + 1}: ${result.message}`);
      const line = isRecord(item) && typeof item['line'] === 'number' ? item['line'] : i + 1;
      return { event: result.event, line, sourceIndex: i };
    });
    const issues = value['parseIssues'];
    if (Array.isArray(issues)) {
      parseIssues = issues
        .filter((x): x is Record<string, unknown> => isRecord(x) && typeof x['line'] === 'number' && typeof x['message'] === 'string')
        .map((x) => ({ line: x['line'] as number, message: x['message'] as string }));
    }
  }

  const rank = value['rank'];
  return {
    name: typeof value['name'] === 'string' && value['name'].trim() ? value['name'].slice(0, 120) : EMPTY_WORKSPACE.name,
    source,
    sourceEvents,
    parseIssues,
    edits: sanitizeEdits(value['edits']),
    rank: Array.isArray(rank) && rank.every((r) => typeof r === 'string') ? (rank as string[]) : null,
  };
}

export interface LoadResult {
  session: Session;
  /** Set when stored data had to be discarded; shown to the user. */
  warning: string | null;
}

/**
 * Reads the last session. Never throws: corrupt JSON, an unknown schema
 * version or invalid fields fall back to safe defaults with a warning.
 */
export function loadSession(storage: Pick<Storage, 'getItem'> | null): LoadResult {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return { session: DEFAULT_SESSION, warning: 'Local storage is not accessible; starting a fresh session.' };
  }
  if (raw === null) return { session: DEFAULT_SESSION, warning: null };

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { session: DEFAULT_SESSION, warning: 'Saved session was corrupted (invalid JSON) and has been reset.' };
  }
  if (!isRecord(data)) {
    return { session: DEFAULT_SESSION, warning: 'Saved session had an unexpected shape and has been reset.' };
  }
  if (data['schemaVersion'] !== SCHEMA_VERSION) {
    return {
      session: DEFAULT_SESSION,
      warning: `Saved session uses schema version ${String(data['schemaVersion'])} (expected ${SCHEMA_VERSION}) and has been reset.`,
    };
  }

  const theme: Theme = data['theme'] === 'light' ? 'light' : 'dark';
  const speed: Speed = (SPEEDS as readonly unknown[]).includes(data['speed']) ? (data['speed'] as Speed) : 1;
  const filters = sanitizeFilters(data['filters']);
  let workspace: Workspace;
  try {
    workspace = restoreWorkspace(data['workspace']);
  } catch (error) {
    return {
      session: { ...DEFAULT_SESSION, theme, speed },
      warning: `Saved workspace could not be restored (${error instanceof Error ? error.message : 'invalid data'}); preferences were kept.`,
    };
  }
  const cursor = typeof data['cursor'] === 'number' && Number.isFinite(data['cursor']) ? Math.max(0, Math.trunc(data['cursor'])) : 0;
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    session: {
      workspace,
      cursor,
      filters,
      theme,
      speed,
      selectedEventId: str(data['selectedEventId']),
      selectedEntityId: str(data['selectedEntityId']),
    },
    warning: null,
  };
}

/** Returns false when the session could not be stored (quota, privacy mode…). */
export function saveSession(storage: Pick<Storage, 'setItem'> | null, session: Session): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, serializeSession(session));
    return true;
  } catch {
    return false;
  }
}

export function getBrowserStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}
