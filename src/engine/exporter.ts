import type {
  EngineResult,
  EntityState,
  ForensicsExportReport,
  RawEventRecord,
  WorkspaceEdits,
} from '../domain/types';

export const EXPORT_SCHEMA_VERSION = 1;

export function buildExportReport(
  datasetName: string,
  originalEvents: readonly RawEventRecord[],
  edits: WorkspaceEdits,
  result: EngineResult
): ForensicsExportReport {
  const finalStatesRecord: Record<string, EntityState> = {};
  for (const [entityId, state] of result.finalStates.entries()) {
    finalStatesRecord[entityId] = state;
  }

  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    datasetName,
    summary: result.summary,
    originalEvents: originalEvents.map((ev) => ({
      ...ev,
      dependsOn: [...ev.dependsOn],
      payload: { ...ev.payload },
    })),
    userEdits: {
      overrides: structuredCloneSafe(edits.overrides),
      customOrder: [...edits.customOrder],
    },
    replayOrder: [...result.replayOrder],
    timelineOrder: result.timeline.map((step) => step.event.id),
    finalStates: finalStatesRecord,
    diagnostics: result.diagnostics.map((d) => ({
      ...d,
      relatedEventIds: [...d.relatedEventIds],
    })),
  };
}

function structuredCloneSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
