import type { Diagnostic, EntityState, StepOutcome, TraceEvent } from '../domain/types';
import { entityStateAt, type ProcessResult } from '../engine/process';
import { listChanges, type UserChange, type Workspace } from './workspace';

export const REPORT_SCHEMA_VERSION = 1;

export interface InvestigationReport {
  schemaVersion: number;
  tool: 'EventTrace Studio';
  exportedAt: string;
  workspace: { name: string; source: Workspace['source'] };
  originalEvents: TraceEvent[];
  userChanges: { edits: UserChange[]; reordered: boolean; rank: string[] | null };
  replayOrder: { index: number; eventId: string; entityId: string; type: string; timestamp: string; outcome: StepOutcome; reason: string | null }[];
  cursor: number;
  finalStates: Record<string, EntityState>;
  diagnostics: Diagnostic[];
  summary: { events: number; entities: number; errors: number; warnings: number; info: number };
}

export function buildReport(ws: Workspace, result: ProcessResult, cursor: number, now: Date = new Date()): InvestigationReport {
  const finalStates: Record<string, EntityState> = {};
  for (const id of result.entityIds) finalStates[id] = entityStateAt(result, id, result.steps.length);
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    tool: 'EventTrace Studio',
    exportedAt: now.toISOString(),
    workspace: { name: ws.name, source: ws.source },
    originalEvents: ws.sourceEvents.map((s) => s.event),
    userChanges: { edits: listChanges(ws), reordered: ws.rank !== null, rank: ws.rank ? [...ws.rank] : null },
    replayOrder: result.steps.map((s) => {
      const e = result.events[s.index]!;
      return { index: s.index, eventId: s.eventId, entityId: s.entityId, type: e.type, timestamp: e.timestamp, outcome: s.outcome, reason: s.reason };
    }),
    cursor,
    finalStates,
    diagnostics: result.diagnostics,
    summary: {
      events: result.events.length,
      entities: result.entityIds.length,
      errors: result.counts.error,
      warnings: result.counts.warning,
      info: result.counts.info,
    },
  };
}

/** Triggers a browser download of the report. */
export function downloadReport(report: InvestigationReport): string {
  const stamp = report.exportedAt.replace(/[:.]/g, '-');
  const fileName = `eventtrace-report-${stamp}.json`;
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke on the next tick so the download has started.
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return fileName;
}
