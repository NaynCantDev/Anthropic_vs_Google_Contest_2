import { useMemo, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Box, Braces, CornerDownRight, Eye, EyeOff, FileSearch, Table2 } from 'lucide-react';
import type { EffectiveEvent, EntityState, ReplayStep } from '../domain/types';
import { diffStates, flattenState } from '../engine/diff';
import { lastAppliedStep } from '../engine/process';
import { initialEntityState } from '../domain/transitions';
import { useActions, useApp } from '../store/context';
import { canMove } from '../workspace/workspace';
import { Button, cx, formatValue, OutcomeBadge, SeverityIcon } from './common';
import ui from './ui.module.css';
import styles from './Inspector.module.css';

export function Inspector() {
  return (
    <aside className={styles.inspector} aria-label="Inspector">
      <EntityStatePanel />
      <EventPanel />
    </aside>
  );
}

function JsonBlock({ value, label }: { value: unknown; label: string }) {
  return (
    <pre className={styles.json} aria-label={label} tabIndex={0}>
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

function StatusPill({ status }: { status: EntityState['status'] }) {
  return (
    <span className={styles.status} data-status={status} data-testid="entity-status">
      {status}
    </span>
  );
}

function EntityStatePanel() {
  const result = useApp((s) => s.result);
  const cursor = useApp((s) => s.cursor);
  const entityId = useApp((s) => s.selectedEntityId);
  const actions = useActions();
  const [asJson, setAsJson] = useState(false);
  const last = entityId ? lastAppliedStep(result, entityId, cursor) : null;
  const state = entityId ? (last?.after ?? initialEntityState(entityId)) : null;
  // Fields touched by the most recent applied event of this entity.
  const changed = useMemo(
    () => new Set(last ? diffStates(last.before, last.after).filter((c) => c.changed).map((c) => c.path) : []),
    [last],
  );

  return (
    <section className={cx(ui.panel, styles.section)} aria-labelledby="entity-title">
      <div className={ui.panelHeader}>
        <h2 id="entity-title">
          <Box size={13} aria-hidden="true" /> Entity state
        </h2>
        <span className={styles.at}>after step {cursor}</span>
      </div>
      <div className={styles.body}>
        <label className={ui.label} htmlFor="inspect-entity">
          Entity
        </label>
        <select
          id="inspect-entity"
          className={ui.select}
          value={entityId ?? ''}
          onChange={(e) => actions.selectEntity(e.target.value || null)}
          disabled={result.entityIds.length === 0}
        >
          <option value="">Select an entity…</option>
          {result.entityIds.map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>

        {!state ? (
          <p className={styles.placeholder}>Select an entity or an event to inspect its state at the replay cursor.</p>
        ) : (
          <div data-testid="entity-state">
            <div className={styles.stateHead}>
              <StatusPill status={state.status} />
              <span className={styles.subtle}>
                {state.appliedEvents} applied event{state.appliedEvents === 1 ? '' : 's'}
                {last && (
                  <>
                    {' · last '}
                    <code>{last.eventId}</code>
                  </>
                )}
              </span>
              <ViewToggle asJson={asJson} onChange={setAsJson} />
            </div>
            {asJson ? (
              <JsonBlock value={state} label={`State of ${state.entityId} as JSON`} />
            ) : (
              <dl className={styles.fields}>
                {[...flattenState(state)].map(([path, value]) => (
                  <div key={path} className={cx(styles.field, changed.has(path) && styles.changed)} data-changed={changed.has(path) || undefined}>
                    <dt>
                      {changed.has(path) && <span className="visually-hidden">changed: </span>}
                      {path}
                    </dt>
                    <dd>{formatValue(value)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function ViewToggle({ asJson, onChange }: { asJson: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className={styles.toggle} role="group" aria-label="View mode">
      <Button variant="ghost" pressed={!asJson} aria-pressed={!asJson} onClick={() => onChange(false)} title="Field view">
        <Table2 size={13} aria-hidden="true" /> Fields
      </Button>
      <Button variant="ghost" pressed={asJson} aria-pressed={asJson} onClick={() => onChange(true)} title="Formatted JSON">
        <Braces size={13} aria-hidden="true" /> JSON
      </Button>
    </div>
  );
}

function EventPanel() {
  const result = useApp((s) => s.result);
  const cursor = useApp((s) => s.cursor);
  const selectedEventId = useApp((s) => s.selectedEventId);
  const event = selectedEventId ? result.eventById.get(selectedEventId) : undefined;
  const index = event ? result.indexById.get(event.id)! : -1;
  const step = index >= 0 ? result.steps[index] : undefined;

  return (
    <section className={cx(ui.panel, styles.section, styles.eventSection)} aria-labelledby="event-title">
      <div className={ui.panelHeader}>
        <h2 id="event-title">
          <FileSearch size={13} aria-hidden="true" /> Selected event
        </h2>
      </div>
      {!event || !step ? (
        <p className={cx(styles.placeholder, styles.body)}>Click an event in the timeline or a diagnostic to inspect it.</p>
      ) : (
        <EventDetails key={event.id} event={event} step={step} reached={index < cursor} />
      )}
    </section>
  );
}

function EventDetails({ event, step, reached }: { event: EffectiveEvent; step: ReplayStep; reached: boolean }) {
  const result = useApp((s) => s.result);
  const actions = useActions();
  const [asJson, setAsJson] = useState(false);
  const [onlyChanged, setOnlyChanged] = useState(false);
  const diagnostics = result.diagnosticsByEvent.get(event.id) ?? [];
  const changes = useMemo(() => diffStates(step.before, step.after), [step]);
  const shown = onlyChanged ? changes.filter((c) => c.changed) : changes;

  return (
    <div className={styles.body} data-testid="event-details">
      <div className={styles.eventHead}>
        <code className={styles.eventId} data-testid="event-id">{event.id}</code>
        <span className={styles.eventType}>{event.type}</span>
        <OutcomeBadge outcome={step.outcome} />
      </div>
      <dl className={styles.meta}>
        <div>
          <dt>Entity</dt>
          <dd>
            <button type="button" className={styles.link} onClick={() => actions.selectEntity(event.entityId)}>
              {event.entityId}
            </button>
          </dd>
        </div>
        <div>
          <dt>Step</dt>
          <dd>
            #{step.index + 1} {reached ? '' : <span className={styles.subtle}>(not yet replayed)</span>}
          </dd>
        </div>
        <div>
          <dt>Timestamp</dt>
          <dd className="mono">{event.timestamp}</dd>
        </div>
        <div>
          <dt>Source line</dt>
          <dd>{event.line}</dd>
        </div>
      </dl>
      {step.reason && (
        <p className={styles.reason} data-testid="event-reason">
          {step.reason}
        </p>
      )}
      {diagnostics.length > 0 && (
        <ul className={styles.diags}>
          {diagnostics.map((d) => (
            <li key={d.key}>
              <SeverityIcon severity={d.severity} size={13} /> <span>{d.message}</span>
            </li>
          ))}
        </ul>
      )}

      <div className={styles.subHead}>
        <h3>State transition</h3>
        {!asJson && (
          <label className={styles.onlyChanged}>
            <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} /> Changed only
          </label>
        )}
        <ViewToggle asJson={asJson} onChange={setAsJson} />
      </div>
      {asJson ? (
        <div className={styles.jsonPair}>
          <div>
            <span className={ui.label}>Event</span>
            <JsonBlock value={{ id: event.id, entityId: event.entityId, type: event.type, timestamp: event.timestamp, dependsOn: event.dependsOn, payload: event.payload }} label="Event JSON" />
          </div>
          <div>
            <span className={ui.label}>Before</span>
            <JsonBlock value={step.before} label="State before as JSON" />
          </div>
          <div>
            <span className={ui.label}>After</span>
            <JsonBlock value={step.after} label="State after as JSON" />
          </div>
        </div>
      ) : (
        <table className={styles.diff} data-testid="state-diff">
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">Before</th>
              <th scope="col">After</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={3}>No field changed.</td>
              </tr>
            )}
            {shown.map((c) => (
              <tr key={c.path} className={c.changed ? styles.changed : undefined} data-changed={c.changed || undefined}>
                <th scope="row">
                  {c.changed && <span className="visually-hidden">changed: </span>}
                  {c.path}
                </th>
                <td>{formatValue(c.before)}</td>
                <td>{formatValue(c.after)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {step.outcome !== 'applied' && (
        <p className={styles.subtle}>This event was not applied, so the state is unchanged.</p>
      )}

      <EventEditor event={event} />
    </div>
  );
}

function EventEditor({ event }: { event: EffectiveEvent }) {
  const result = useApp((s) => s.result);
  const actions = useActions();
  const [timestamp, setTimestamp] = useState(event.timestamp);
  const [deps, setDeps] = useState(event.dependsOn.join(', '));
  const [tsError, setTsError] = useState<string | null>(null);
  const [depsError, setDepsError] = useState<string | null>(null);
  // Re-sync the inputs when the event changes underneath (undo/redo, etc.).
  const [synced, setSynced] = useState({ timestamp: event.timestamp, deps: event.dependsOn.join(', ') });
  const currentDeps = event.dependsOn.join(', ');
  if (synced.timestamp !== event.timestamp || synced.deps !== currentDeps) {
    setSynced({ timestamp: event.timestamp, deps: currentDeps });
    setTimestamp(event.timestamp);
    setDeps(currentDeps);
    setTsError(null);
    setDepsError(null);
  }

  const earlier = canMove(result, event.id, 'earlier');
  const later = canMove(result, event.id, 'later');
  const index = result.indexById.get(event.id)!;

  const submitTimestamp = (e: FormEvent) => {
    e.preventDefault();
    setTsError(actions.editTimestamp(event.id, timestamp));
  };
  const submitDeps = (e: FormEvent) => {
    e.preventDefault();
    setDepsError(actions.editDependsOn(event.id, deps));
  };

  return (
    <div className={styles.editor}>
      <div className={styles.subHead}>
        <h3>Investigate</h3>
      </div>
      <div className={styles.editorActions}>
        <Button
          onClick={() => actions.toggleDisabled(event.id)}
          aria-pressed={event.disabled}
          pressed={event.disabled}
          data-testid="toggle-disabled"
        >
          {event.disabled ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
          {event.disabled ? 'Enable event' : 'Disable event'}
        </Button>
        <Button onClick={() => actions.setCursor(index + 1)} title="Move the replay cursor to just after this event">
          <CornerDownRight size={14} aria-hidden="true" /> Replay to here
        </Button>
      </div>

      <form className={styles.form} onSubmit={submitTimestamp}>
        <label className={ui.label} htmlFor="edit-timestamp">
          Timestamp (ISO-8601)
        </label>
        <div className={styles.inline}>
          <input
            id="edit-timestamp"
            className={cx(ui.input, 'mono', tsError && ui.inputInvalid)}
            value={timestamp}
            onChange={(e) => setTimestamp(e.target.value)}
            aria-invalid={!!tsError}
            aria-describedby={tsError ? 'edit-timestamp-error' : undefined}
            spellCheck={false}
          />
          <Button type="submit" disabled={timestamp === event.timestamp}>
            Apply
          </Button>
        </div>
        {tsError && (
          <p id="edit-timestamp-error" className={styles.error} role="alert">
            {tsError}
          </p>
        )}
      </form>

      <form className={styles.form} onSubmit={submitDeps}>
        <label className={ui.label} htmlFor="edit-deps">
          Depends on (comma separated ids)
        </label>
        <div className={styles.inline}>
          <input
            id="edit-deps"
            className={cx(ui.input, 'mono', depsError && ui.inputInvalid)}
            value={deps}
            onChange={(e) => setDeps(e.target.value)}
            placeholder="none"
            spellCheck={false}
          />
          <Button type="submit" disabled={deps === currentDeps}>
            Apply
          </Button>
        </div>
        {depsError && (
          <p className={styles.error} role="alert">
            {depsError}
          </p>
        )}
      </form>

      <div className={styles.form}>
        <span className={ui.label}>Reorder (same timestamp, no dependency)</span>
        <div className={styles.inline}>
          <Button
            onClick={() => actions.move(event.id, 'earlier')}
            disabled={!earlier.ok}
            title={earlier.ok ? `Swap with ${earlier.neighbourId}` : earlier.reason}
          >
            <ArrowUp size={14} aria-hidden="true" /> Move earlier
          </Button>
          <Button
            onClick={() => actions.move(event.id, 'later')}
            disabled={!later.ok}
            title={later.ok ? `Swap with ${later.neighbourId}` : later.reason}
          >
            <ArrowDown size={14} aria-hidden="true" /> Move later
          </Button>
        </div>
        <p className={styles.hint}>
          {earlier.ok || later.ok
            ? `Can swap with ${[earlier.ok && earlier.neighbourId, later.ok && later.neighbourId].filter(Boolean).join(' / ')}.`
            : `Locked: ${earlier.reason.toLowerCase()}; ${later.reason.toLowerCase()}.`}
        </p>
      </div>
    </div>
  );
}
