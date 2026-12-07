import { describe, expect, it } from 'vitest';
import { DEMO_EVENTS } from '../../src/data/demoDataset';
import { buildExportReport, EXPORT_SCHEMA_VERSION } from '../../src/engine/exporter';
import { parseEventText } from '../../src/engine/parser';
import { createEmptyEdits, processEvents } from '../../src/engine/processor';

describe('Parser and JSON report exporter', () => {
  it('parses valid JSON arrays and NDJSON streams', () => {
    const jsonText = JSON.stringify(DEMO_EVENTS.slice(0, 3));
    const jsonParsed = parseEventText(jsonText, 'json');
    expect(jsonParsed.ok).toBe(true);
    expect(jsonParsed.events).toHaveLength(3);

    const ndjsonText = DEMO_EVENTS.slice(0, 3)
      .map((e) => JSON.stringify(e))
      .join('\n');
    const ndjsonParsed = parseEventText(ndjsonText, 'ndjson');
    expect(ndjsonParsed.ok).toBe(true);
    expect(ndjsonParsed.events).toHaveLength(3);
  });

  it('reports line numbers and reasons for invalid NDJSON and JSON errors', () => {
    const badNdjson = [
      JSON.stringify(DEMO_EVENTS[0]),
      '{not-valid-json',
      JSON.stringify({ id: 'x', entityId: 'o1', type: 'UNKNOWN_EVENT', timestamp: 'bad' }),
    ].join('\n');

    const res = parseEventText(badNdjson, 'ndjson');
    expect(res.ok).toBe(false);
    expect(res.events).toHaveLength(1);
    expect(res.errors).toHaveLength(2);
    expect(res.errors[0]?.line).toBe(2);
    expect(res.errors[1]?.line).toBe(3);
    expect(res.errors[1]?.reason).toContain('unsupported "type"');

    const badJson = '[\n  {"id":"ok"}\n  {"broken":\n]';
    const jsonRes = parseEventText(badJson, 'json');
    expect(jsonRes.ok).toBe(false);
    expect(jsonRes.errors[0]?.line).toBeGreaterThanOrEqual(2);
  });

  it('exports complete forensics JSON report with required fields', () => {
    const edits = {
      overrides: { 'evt-026': { disabled: true } },
      customOrder: [],
    };
    const result = processEvents(DEMO_EVENTS, edits);
    const report = buildExportReport('demo', DEMO_EVENTS, edits, result);

    expect(report.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    expect(Date.parse(report.exportedAt)).toBeGreaterThan(0);
    expect(report.originalEvents).toHaveLength(DEMO_EVENTS.length);
    expect(report.userEdits.overrides['evt-026']?.disabled).toBe(true);
    expect(report.replayOrder.length).toBeGreaterThan(0);
    expect(Object.keys(report.finalStates).length).toBe(6);
    expect(report.diagnostics.length).toBeGreaterThan(0);
    expect(createEmptyEdits().customOrder).toEqual([]);
  });
});
