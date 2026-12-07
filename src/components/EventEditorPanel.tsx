import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import type { TimelineStep } from '../domain/types';
import styles from './EventEditorPanel.module.css';

interface EventEditorPanelProps {
  readonly step: TimelineStep | null;
  readonly totalSteps: number;
  readonly knownEventIds: readonly string[];
  readonly onToggleDisable: (eventId: string) => void;
  readonly onEditTimestamp: (eventId: string, timestamp: string) => boolean;
  readonly onEditDependsOn: (eventId: string, dependsOn: readonly string[]) => void;
  readonly onReorderEvent: (sourceId: string, targetIndex: number) => boolean;
  readonly onResetEventOverrides: (eventId: string) => void;
}

export function EventEditorPanel({
  step,
  totalSteps,
  knownEventIds,
  onToggleDisable,
  onEditTimestamp,
  onEditDependsOn,
  onReorderEvent,
  onResetEventOverrides,
}: EventEditorPanelProps) {
  const [timestampInput, setTimestampInput] = useState('');
  const [timestampError, setTimestampError] = useState<string | null>(null);
  const [depInput, setDepInput] = useState('');

  useEffect(() => {
    if (step) {
      setTimestampInput(step.event.timestamp);
      setTimestampError(null);
      setDepInput('');
    }
  }, [step?.event.id, step?.event.timestamp]);

  if (!step) {
    return (
      <section className={styles.panel} aria-label="Event investigation editor">
        <h2 className={styles.heading}>Investigation Editor</h2>
        <span className={styles.hint}>
          Select an event in the timeline or diagnostics to inspect and edit.
        </span>
      </section>
    );
  }

  const { event } = step;

  const handleApplyTimestamp = () => {
    const trimmed = timestampInput.trim();
    if (!Number.isFinite(Date.parse(trimmed))) {
      setTimestampError('Enter a valid ISO-8601 timestamp (e.g. 2026-01-15T10:05:00.000Z).');
      return;
    }
    setTimestampError(null);
    onEditTimestamp(event.id, trimmed);
  };

  const handleAddDep = () => {
    const candidate = depInput.trim();
    if (!candidate) {
      return;
    }
    if (!event.dependsOn.includes(candidate)) {
      onEditDependsOn(event.id, [...event.dependsOn, candidate]);
    }
    setDepInput('');
  };

  const handleRemoveDep = (depId: string) => {
    onEditDependsOn(
      event.id,
      event.dependsOn.filter((d) => d !== depId)
    );
  };

  return (
    <section className={styles.panel} aria-label="Event investigation editor">
      <div className={styles.headerRow}>
        <h2 className={styles.heading}>
          Investigation · <span className="mono">{event.id}</span>
        </h2>
        {event.hasOverrides && (
          <button
            type="button"
            className={styles.btn}
            onClick={() => onResetEventOverrides(event.id)}
            title="Restore original event fields"
          >
            <RotateCcw size={12} aria-hidden="true" />
            <span>Restore</span>
          </button>
        )}
      </div>

      <div className={styles.actionRow}>
        <button
          type="button"
          className={styles.btn}
          onClick={() => onToggleDisable(event.id)}
          data-testid="editor-toggle-disable"
        >
          {event.disabled ? (
            <>
              <Eye size={13} aria-hidden="true" />
              <span>Enable event</span>
            </>
          ) : (
            <>
              <EyeOff size={13} aria-hidden="true" />
              <span>Disable event</span>
            </>
          )}
        </button>

        <button
          type="button"
          className={styles.btn}
          disabled={step.index <= 0}
          onClick={() => onReorderEvent(event.id, step.index - 1)}
          aria-label="Move event earlier in timeline"
          title="Move earlier in timeline"
        >
          <ArrowUp size={13} aria-hidden="true" />
          <span>Up</span>
        </button>

        <button
          type="button"
          className={styles.btn}
          disabled={step.index >= totalSteps - 1}
          onClick={() => onReorderEvent(event.id, step.index + 1)}
          aria-label="Move event later in timeline"
          title="Move later in timeline"
        >
          <ArrowDown size={13} aria-hidden="true" />
          <span>Down</span>
        </button>
      </div>

      <div className={styles.fieldGroup}>
        <label htmlFor="editor-timestamp" className={styles.label}>
          Timestamp (ISO-8601)
          {event.timestamp !== event.originalTimestamp && (
            <span> · original: {event.originalTimestamp}</span>
          )}
        </label>
        <div className={styles.inlineForm}>
          <input
            id="editor-timestamp"
            type="text"
            className={`${styles.input} mono`}
            value={timestampInput}
            onChange={(e) => setTimestampInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleApplyTimestamp();
              }
            }}
          />
          <button
            type="button"
            className={styles.btn}
            onClick={handleApplyTimestamp}
          >
            Apply
          </button>
        </div>
        {timestampError && <span className={styles.errorHint}>{timestampError}</span>}
      </div>

      <div className={styles.fieldGroup}>
        <label htmlFor="editor-add-dep" className={styles.label}>
          dependsOn ({event.dependsOn.length})
        </label>
        <div className={styles.chips}>
          {event.dependsOn.length === 0 ? (
            <span className={styles.hint}>No explicit dependencies</span>
          ) : (
            event.dependsOn.map((depId) => (
              <span key={depId} className={`${styles.chip} mono`}>
                <span>{depId}</span>
                <button
                  type="button"
                  className={styles.chipRemove}
                  onClick={() => handleRemoveDep(depId)}
                  aria-label={`Remove dependency ${depId}`}
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </span>
            ))
          )}
        </div>
        <div className={styles.inlineForm}>
          <input
            id="editor-add-dep"
            type="text"
            list="known-event-ids"
            className={`${styles.input} mono`}
            placeholder="Add dependency event ID..."
            value={depInput}
            onChange={(e) => setDepInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddDep();
              }
            }}
          />
          <datalist id="known-event-ids">
            {knownEventIds.slice(0, 150).map((id) => (
              <option key={id} value={id} />
            ))}
          </datalist>
          <button
            type="button"
            className={styles.btn}
            onClick={handleAddDep}
            disabled={depInput.trim().length === 0}
          >
            <Plus size={12} aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>
      </div>
    </section>
  );
}
