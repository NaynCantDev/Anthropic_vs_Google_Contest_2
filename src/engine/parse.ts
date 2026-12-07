import { EVENT_TYPES, type EventType, type JsonValue, type ParseIssue, type Payload, type SourceEvent, type TraceEvent } from '../domain/types';

export type ValidationResult = { ok: true; event: TraceEvent } | { ok: false; message: string };

const EVENT_TYPE_SET: ReadonlySet<string> = new Set(EVENT_TYPES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isJsonValue(value: unknown, depth = 0): value is JsonValue {
  if (depth > 32) return false;
  if (value === null) return true;
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return true;
    case 'number':
      return Number.isFinite(value);
    case 'object':
      if (Array.isArray(value)) return value.every((v) => isJsonValue(v, depth + 1));
      return Object.values(value as Record<string, unknown>).every((v) => isJsonValue(v, depth + 1));
    default:
      return false;
  }
}

export function isEventType(value: unknown): value is EventType {
  return typeof value === 'string' && EVENT_TYPE_SET.has(value);
}

/** Parses an ISO-8601 timestamp, returning epoch ms or null. */
export function parseTimestamp(value: unknown): number | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  // Require at least a full date so that "1" or "2026" are not accepted.
  if (!/^\d{4}-\d{2}-\d{2}/.test(value.trim())) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/** Validates one raw record and returns a fresh, normalised event object. */
export function validateEvent(raw: unknown): ValidationResult {
  if (!isRecord(raw)) return { ok: false, message: 'Event must be a JSON object' };
  const { id, entityId, type, timestamp, dependsOn, payload } = raw;

  if (typeof id !== 'string' || id.trim() === '') {
    return { ok: false, message: 'Field "id" must be a non-empty string' };
  }
  if (typeof entityId !== 'string' || entityId.trim() === '') {
    return { ok: false, message: `Event ${id}: field "entityId" must be a non-empty string` };
  }
  if (!isEventType(type)) {
    return { ok: false, message: `Event ${id}: unknown event type ${JSON.stringify(type)}` };
  }
  if (parseTimestamp(timestamp) === null) {
    return { ok: false, message: `Event ${id}: invalid timestamp ${JSON.stringify(timestamp)}` };
  }
  let deps: string[] = [];
  if (dependsOn !== undefined && dependsOn !== null) {
    if (!Array.isArray(dependsOn) || !dependsOn.every((d) => typeof d === 'string' && d.trim() !== '')) {
      return { ok: false, message: `Event ${id}: "dependsOn" must be an array of event ids` };
    }
    // Remove duplicates while keeping the declared order.
    deps = [...new Set(dependsOn as string[])];
  }
  let body: Payload = {};
  if (payload !== undefined && payload !== null) {
    if (!isRecord(payload) || !isJsonValue(payload)) {
      return { ok: false, message: `Event ${id}: "payload" must be a JSON object` };
    }
    body = structuredClone(payload) as Payload;
  }

  return {
    ok: true,
    event: {
      id,
      entityId,
      type,
      timestamp: timestamp as string,
      dependsOn: deps,
      payload: body,
    },
  };
}

export interface ParseResult {
  events: SourceEvent[];
  issues: ParseIssue[];
  /** Set when nothing usable could be read; the caller must not replace its workspace. */
  fatal: ParseIssue | null;
  format: 'json' | 'ndjson';
}

function lineOfOffset(text: string, offset: number): number {
  let line = 1;
  const end = Math.min(offset, text.length);
  for (let i = 0; i < end; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

/**
 * Locates the offset of the first JSON syntax error. JSON.parse messages differ
 * between engines (and some omit the position), so we run a tiny validating
 * scanner instead of parsing the error text.
 */
export function findJsonErrorOffset(text: string): number {
  let i = 0;
  const ws = () => {
    while (i < text.length && ' \t\r\n'.includes(text[i]!)) i++;
  };
  const fail = (): never => {
    throw i;
  };
  const literal = (word: string) => {
    if (text.startsWith(word, i)) i += word.length;
    else fail();
  };
  const string = () => {
    i++; // opening quote
    while (i < text.length) {
      const ch = text[i]!;
      if (ch === '"') {
        i++;
        return;
      }
      if (ch === '\n') fail();
      i += ch === '\\' ? 2 : 1;
    }
    fail();
  };
  const number = () => {
    const match = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i, i + 64));
    if (!match) fail();
    i += match![0].length;
  };
  const value = (depth: number): void => {
    if (depth > 512) fail();
    ws();
    const ch = text[i];
    if (ch === '{') {
      i++;
      ws();
      if (text[i] === '}') {
        i++;
        return;
      }
      for (;;) {
        ws();
        if (text[i] !== '"') fail();
        string();
        ws();
        if (text[i] !== ':') fail();
        i++;
        value(depth + 1);
        ws();
        if (text[i] === ',') i++;
        else if (text[i] === '}') {
          i++;
          return;
        } else fail();
      }
    } else if (ch === '[') {
      i++;
      ws();
      if (text[i] === ']') {
        i++;
        return;
      }
      for (;;) {
        value(depth + 1);
        ws();
        if (text[i] === ',') i++;
        else if (text[i] === ']') {
          i++;
          return;
        } else fail();
      }
    } else if (ch === '"') string();
    else if (ch === 't') literal('true');
    else if (ch === 'f') literal('false');
    else if (ch === 'n') literal('null');
    else number();
  };
  try {
    value(0);
    ws();
    if (i < text.length) fail();
    return -1;
  } catch (offset) {
    return typeof offset === 'number' ? Math.min(offset, text.length) : 0;
  }
}

function lineFromJsonError(text: string): number {
  const offset = findJsonErrorOffset(text);
  return offset < 0 ? 1 : lineOfOffset(text, offset);
}

function cleanJsonError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  // Engines quote a fragment of the input; keep the message short and readable.
  const short = message.replace(/\s*\(line \d+ column \d+\)/i, '').replace(/\s+/g, ' ');
  return `Invalid JSON: ${short.length > 140 ? `${short.slice(0, 140)}…` : short}`;
}

/**
 * Finds the starting line of every element of the top-level JSON array that
 * begins at `arrayStart`. JSON.parse does not expose positions, so we scan the
 * text once, tracking string/escape state and nesting depth.
 */
function arrayElementLines(text: string, arrayStart: number): number[] {
  const lines: number[] = [];
  let line = lineOfOffset(text, arrayStart);
  let depth = 0;
  let inString = false;
  let escaped = false;
  let expectValue = true;
  for (let i = arrayStart; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') line++;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') continue;
    if (depth === 1 && expectValue && ch !== ']') {
      lines.push(line);
      expectValue = false;
    }
    if (ch === '"') inString = true;
    else if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) break;
    } else if (ch === ',' && depth === 1) expectValue = true;
  }
  return lines;
}

function collect(records: { raw: unknown; line: number }[], issues: ParseIssue[]): SourceEvent[] {
  const events: SourceEvent[] = [];
  for (const { raw, line } of records) {
    const result = validateEvent(raw);
    if (result.ok) events.push({ event: result.event, line, sourceIndex: events.length });
    else issues.push({ line, message: result.message });
  }
  return events;
}

function parseJsonDocument(text: string): ParseResult {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch (error) {
    return {
      events: [],
      issues: [],
      fatal: { line: lineFromJsonError(text), message: cleanJsonError(error) },
      format: 'json',
    };
  }

  let list: unknown[] | null = null;
  let listStart = text.indexOf('[');
  if (Array.isArray(doc)) {
    list = doc;
  } else if (isRecord(doc)) {
    // Accept `{ "events": [...] }` and re-importing an exported report.
    const key = Array.isArray(doc['events']) ? 'events' : Array.isArray(doc['originalEvents']) ? 'originalEvents' : null;
    if (key) {
      list = doc[key] as unknown[];
      const keyAt = text.indexOf(`"${key}"`);
      listStart = keyAt >= 0 ? text.indexOf('[', keyAt) : listStart;
    } else if ('id' in doc) {
      list = [doc];
      listStart = -1;
    }
  }
  if (!list) {
    return {
      events: [],
      issues: [],
      fatal: { line: 1, message: 'Expected an array of events, an object with an "events" array, or NDJSON' },
      format: 'json',
    };
  }

  const lines = listStart >= 0 ? arrayElementLines(text, listStart) : [];
  const issues: ParseIssue[] = [];
  const events = collect(
    list.map((raw, i) => ({ raw, line: lines[i] ?? 1 })),
    issues,
  );
  return { events, issues, fatal: null, format: 'json' };
}

function parseNdjson(text: string): ParseResult {
  const issues: ParseIssue[] = [];
  const records: { raw: unknown; line: number }[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((content, i) => {
    const trimmed = content.trim();
    if (trimmed === '' || trimmed.startsWith('//')) return;
    try {
      records.push({ raw: JSON.parse(trimmed), line: i + 1 });
    } catch (error) {
      issues.push({ line: i + 1, message: cleanJsonError(error) });
    }
  });
  const events = collect(records, issues);
  return { events, issues, fatal: null, format: 'ndjson' };
}

/**
 * Parses JSON (array / wrapper object) or NDJSON text into validated events.
 * Records that fail validation are reported as issues with their line number.
 * If no event at all can be read, `fatal` is set.
 */
export function parseEventText(text: string, fileName = ''): ParseResult {
  if (text.trim() === '') {
    return { events: [], issues: [], fatal: { line: 1, message: 'File is empty' }, format: 'ndjson' };
  }
  const lower = fileName.toLowerCase();
  let result: ParseResult;
  if (lower.endsWith('.ndjson') || lower.endsWith('.jsonl')) {
    result = parseNdjson(text);
  } else if (lower.endsWith('.json')) {
    const json = parseJsonDocument(text);
    // A ".json" file that is really NDJSON (one object per line) is common.
    const ndjson = json.fatal && text.trim().startsWith('{') ? parseNdjson(text) : null;
    result = ndjson && ndjson.events.length > 0 ? ndjson : json;
  } else {
    const trimmed = text.trimStart();
    result = trimmed.startsWith('[') ? parseJsonDocument(text) : parseNdjson(text);
    if (!trimmed.startsWith('[') && result.events.length === 0) {
      const json = parseJsonDocument(text);
      if (!json.fatal) result = json;
    }
  }

  if (!result.fatal && result.events.length === 0) {
    const first = result.issues[0];
    return {
      ...result,
      fatal: first
        ? { line: first.line, message: `No valid events found. First problem: ${first.message}` }
        : { line: 1, message: 'No events found' },
    };
  }
  return result;
}
