import {
  EVENT_TYPES,
  type EventType,
  type ParseErrorRecord,
  type RawEventRecord,
} from '../domain/types';

export interface ParseResult {
  readonly ok: boolean;
  readonly events: RawEventRecord[];
  readonly errors: ParseErrorRecord[];
  readonly format: 'json' | 'ndjson';
}

const EVENT_TYPE_SET = new Set<string>(EVENT_TYPES);

export function isValidEventType(value: unknown): value is EventType {
  return typeof value === 'string' && EVENT_TYPE_SET.has(value);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateRawEventRecord(
  value: unknown,
  line: number
): { ok: true; event: RawEventRecord } | { ok: false; error: ParseErrorRecord } {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      error: {
        line,
        reason: 'Event record must be a JSON object.',
      },
    };
  }

  const rawId = value.id;
  if (typeof rawId !== 'string' || rawId.trim().length === 0) {
    return {
      ok: false,
      error: {
        line,
        reason: 'Missing or invalid "id" (expected non-empty string).',
      },
    };
  }

  const rawEntityId = value.entityId;
  if (typeof rawEntityId !== 'string' || rawEntityId.trim().length === 0) {
    return {
      ok: false,
      error: {
        line,
        reason: `Event "${rawId}" has missing or invalid "entityId" (expected non-empty string).`,
      },
    };
  }

  if (!isValidEventType(value.type)) {
    return {
      ok: false,
      error: {
        line,
        reason: `Event "${rawId}" has unsupported "type": ${String(value.type)}.`,
      },
    };
  }

  const rawTimestamp = value.timestamp;
  if (typeof rawTimestamp !== 'string' || rawTimestamp.trim().length === 0) {
    return {
      ok: false,
      error: {
        line,
        reason: `Event "${rawId}" is missing a valid ISO "timestamp" string.`,
      },
    };
  }

  const parsedTime = Date.parse(rawTimestamp);
  if (!Number.isFinite(parsedTime)) {
    return {
      ok: false,
      error: {
        line,
        reason: `Event "${rawId}" has unparseable timestamp "${rawTimestamp}".`,
      },
    };
  }

  let dependsOn: string[] = [];
  if (value.dependsOn !== undefined) {
    if (!Array.isArray(value.dependsOn)) {
      return {
        ok: false,
        error: {
          line,
          reason: `Event "${rawId}" has invalid "dependsOn" (expected string array).`,
        },
      };
    }
    for (const dep of value.dependsOn) {
      if (typeof dep !== 'string' || dep.trim().length === 0) {
        return {
          ok: false,
          error: {
            line,
            reason: `Event "${rawId}" contains a non-string or empty entry in "dependsOn".`,
          },
        };
      }
      dependsOn.push(dep.trim());
    }
    // Deduplicate identical dependency entries on the same event cleanly.
    dependsOn = Array.from(new Set(dependsOn));
  }

  let payload: Record<string, unknown> = {};
  if (value.payload !== undefined) {
    if (!isPlainObject(value.payload)) {
      return {
        ok: false,
        error: {
          line,
          reason: `Event "${rawId}" has invalid "payload" (expected JSON object).`,
        },
      };
    }
    payload = { ...value.payload };
  }

  return {
    ok: true,
    event: {
      id: rawId.trim(),
      entityId: rawEntityId.trim(),
      type: value.type,
      timestamp: rawTimestamp.trim(),
      dependsOn,
      payload,
    },
  };
}

function lineNumberFromOffset(text: string, offset: number): number {
  const clamped = Math.max(0, Math.min(offset, text.length));
  let line = 1;
  for (let i = 0; i < clamped; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

function extractLineFromJsonError(text: string, err: unknown): { line: number; reason: string } {
  const message = err instanceof Error ? err.message : 'Invalid JSON syntax';
  const posMatch = /position\s+(\d+)/i.exec(message);
  if (posMatch && posMatch[1] !== undefined) {
    const offset = Number(posMatch[1]);
    return {
      line: lineNumberFromOffset(text, offset),
      reason: message,
    };
  }
  const lineMatch = /line\s+(\d+)/i.exec(message);
  if (lineMatch && lineMatch[1] !== undefined) {
    return {
      line: Math.max(1, Number(lineMatch[1])),
      reason: message,
    };
  }
  return {
    line: 1,
    reason: message,
  };
}

/**
 * Estimates 1-based starting line numbers for top-level objects inside a JSON array
 * so schema validation errors on JSON files report accurate line positions.
 */
function findJsonArrayItemLines(text: string): number[] {
  const lines: number[] = [];
  let inString = false;
  let escaped = false;
  let depth = 0;
  let currentLine = 1;
  let seenArrayStart = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (ch === '\n') {
      currentLine += 1;
      continue;
    }
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '[' && !seenArrayStart) {
      seenArrayStart = true;
      depth = 1;
      continue;
    }
    if (!seenArrayStart) {
      continue;
    }
    if (ch === '[' || ch === '{') {
      if (depth === 1) {
        lines.push(currentLine);
      }
      depth += 1;
    } else if (ch === ']' || ch === '}') {
      depth -= 1;
    }
  }

  return lines;
}

function parseNdjson(text: string): ParseResult {
  const events: RawEventRecord[] = [];
  const errors: ParseErrorRecord[] = [];
  const rawLines = text.split(/\r?\n/);

  for (let i = 0; i < rawLines.length; i += 1) {
    const lineNum = i + 1;
    const trimmed = rawLines[i]!.trim();
    if (trimmed.length === 0) {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Invalid JSON on line';
      errors.push({
        line: lineNum,
        reason: `JSON syntax error: ${reason}`,
        rawSnippet: trimmed.slice(0, 120),
      });
      continue;
    }

    const validation = validateRawEventRecord(parsed, lineNum);
    if (validation.ok) {
      events.push(validation.event);
    } else {
      errors.push({
        ...validation.error,
        rawSnippet: trimmed.slice(0, 120),
      });
    }
  }

  if (events.length === 0 && errors.length === 0) {
    errors.push({
      line: 1,
      reason: 'Input is empty; expected JSON event array or NDJSON lines.',
    });
  }

  return {
    ok: errors.length === 0,
    events,
    errors,
    format: 'ndjson',
  };
}

function parseJsonDocument(text: string): ParseResult {
  const events: RawEventRecord[] = [];
  const errors: ParseErrorRecord[] = [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const info = extractLineFromJsonError(text, err);
    return {
      ok: false,
      events: [],
      errors: [{ line: info.line, reason: `JSON syntax error: ${info.reason}` }],
      format: 'json',
    };
  }

  let items: unknown[] | null = null;
  if (Array.isArray(parsed)) {
    items = parsed;
  } else if (isPlainObject(parsed)) {
    if (Array.isArray(parsed.events)) {
      items = parsed.events;
    } else if (Array.isArray(parsed.originalEvents)) {
      items = parsed.originalEvents;
    } else if (typeof parsed.id === 'string' || typeof parsed.type === 'string') {
      items = [parsed];
    }
  }

  if (items === null) {
    return {
      ok: false,
      events: [],
      errors: [
        {
          line: 1,
          reason:
            'JSON root must be an array of events, an object with an "events" array, or a single event object.',
        },
      ],
      format: 'json',
    };
  }

  const itemLines = Array.isArray(parsed) ? findJsonArrayItemLines(text) : [];

  for (let i = 0; i < items.length; i += 1) {
    const lineNum = itemLines[i] ?? i + 1;
    const validation = validateRawEventRecord(items[i], lineNum);
    if (validation.ok) {
      events.push(validation.event);
    } else {
      errors.push(validation.error);
    }
  }

  if (events.length === 0 && errors.length === 0) {
    errors.push({
      line: 1,
      reason: 'JSON array contains zero events.',
    });
  }

  return {
    ok: errors.length === 0,
    events,
    errors,
    format: 'json',
  };
}

export function parseEventText(
  text: string,
  formatHint: 'json' | 'ndjson' | 'auto' = 'auto'
): ParseResult {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      events: [],
      errors: [{ line: 1, reason: 'Input is empty.' }],
      format: formatHint === 'ndjson' ? 'ndjson' : 'json',
    };
  }

  if (formatHint === 'ndjson') {
    return parseNdjson(text);
  }
  if (formatHint === 'json') {
    return parseJsonDocument(text);
  }

  // Auto-detect: arrays always parse as JSON; multi-line `{...}` objects try JSON first,
  // and fall back to NDJSON if multiple non-empty lines exist and JSON fails.
  if (trimmed.startsWith('[')) {
    return parseJsonDocument(text);
  }

  const nonEmptyLines = trimmed.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (nonEmptyLines.length > 1 && nonEmptyLines[0]!.trim().startsWith('{')) {
    const asJson = parseJsonDocument(text);
    if (asJson.ok) {
      return asJson;
    }
    return parseNdjson(text);
  }

  return parseJsonDocument(text);
}
