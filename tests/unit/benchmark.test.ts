import { describe, expect, it } from 'vitest';
import { generateBenchmarkDataset } from '../../src/data/benchmarkGenerator';
import { processEvents } from '../../src/engine/processor';

describe('5,000-event benchmark performance', () => {
  it('generates and processes 5,000 events deterministically under 2 seconds', () => {
    const events = generateBenchmarkDataset(5000);
    expect(events).toHaveLength(5000);

    const start = performance.now();
    const result = processEvents(events);
    const elapsedMs = performance.now() - start;

    expect(result.timeline.length).toBeGreaterThanOrEqual(4900);
    expect(result.appliedEventIds.length).toBeGreaterThan(4000);
    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(2000);
  });
});
