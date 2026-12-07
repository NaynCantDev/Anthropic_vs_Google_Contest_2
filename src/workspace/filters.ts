import { EVENT_TYPES, type EventType, type Severity } from '../domain/types';
import type { ProcessResult } from '../engine/process';

export interface Filters {
  entityId: string;
  type: EventType | '';
  severity: Severity | '';
  query: string;
}

export const EMPTY_FILTERS: Filters = { entityId: '', type: '', severity: '', query: '' };

export function isFilterActive(filters: Filters): boolean {
  return filters.entityId !== '' || filters.type !== '' || filters.severity !== '' || filters.query.trim() !== '';
}

export function sanitizeFilters(value: unknown): Filters {
  if (typeof value !== 'object' || value === null) return EMPTY_FILTERS;
  const v = value as Record<string, unknown>;
  const type = typeof v['type'] === 'string' && (EVENT_TYPES as readonly string[]).includes(v['type']) ? (v['type'] as EventType) : '';
  const severity = v['severity'] === 'error' || v['severity'] === 'warning' || v['severity'] === 'info' ? v['severity'] : '';
  return {
    entityId: typeof v['entityId'] === 'string' ? v['entityId'] : '',
    type,
    severity,
    query: typeof v['query'] === 'string' ? v['query'].slice(0, 200) : '',
  };
}

/**
 * Returns the replay indices that pass the filters. This is a pure *view*
 * computation: it never touches the replay order, the cursor or any state.
 */
export function filterIndices(result: ProcessResult, filters: Filters): number[] {
  const query = filters.query.trim().toLowerCase();
  const out: number[] = [];
  result.events.forEach((event, index) => {
    if (filters.entityId && event.entityId !== filters.entityId) return;
    if (filters.type && event.type !== filters.type) return;
    if (filters.severity) {
      const diags = result.diagnosticsByEvent.get(event.id);
      if (!diags?.some((d) => d.severity === filters.severity)) return;
    }
    if (query) {
      const haystack = `${event.id} ${event.entityId} ${event.type} ${event.timestamp} ${JSON.stringify(event.payload)}`.toLowerCase();
      if (!haystack.includes(query)) return;
    }
    out.push(index);
  });
  return out;
}
