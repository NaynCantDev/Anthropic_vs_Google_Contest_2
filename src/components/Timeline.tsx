import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { EyeOff, GitCommitVertical, ListTree, Pencil } from 'lucide-react';
import type { Diagnostic, EffectiveEvent, ReplayStep, Severity } from '../domain/types';
import { useActions, useApp } from '../store/context';
import { filterIndices, isFilterActive } from '../workspace/filters';
import { cx, formatTime, OutcomeBadge, SeverityIcon } from './common';
import { VirtualList, type VirtualListHandle } from './VirtualList';
import ui from './ui.module.css';
import styles from './Timeline.module.css';

export const ROW_HEIGHT = 34;

const SEVERITY_ORDER: Severity[] = ['error', 'warning', 'info'];

function severitiesOf(diags: Diagnostic[] | undefined): Severity[] {
  if (!diags) return [];
  return SEVERITY_ORDER.filter((s) => diags.some((d) => d.severity === s));
}

export function Timeline() {
  const result = useApp((s) => s.result);
  const filters = useApp((s) => s.filters);
  const cursor = useApp((s) => s.cursor);
  const selectedEventId = useApp((s) => s.selectedEventId);
  const revealToken = useApp((s) => s.revealToken);
  const actions = useActions();
  const list = useRef<VirtualListHandle>(null);

  // Typing in the search box stays responsive; the list catches up.
  const deferredFilters = useDeferredValue(filters);
  const visible = useMemo(() => filterIndices(result, deferredFilters), [result, deferredFilters]);
  const positionOf = useMemo(() => {
    const map = new Int32Array(result.events.length).fill(-1);
    visible.forEach((index, position) => (map[index] = position));
    return map;
  }, [visible, result.events.length]);

  const currentIndex = cursor - 1;
  const currentPosition = currentIndex >= 0 ? (positionOf[currentIndex] ?? -1) : -1;
  const selectedIndex = selectedEventId ? (result.indexById.get(selectedEventId) ?? -1) : -1;
  const selectedPosition = selectedIndex >= 0 ? (positionOf[selectedIndex] ?? -1) : -1;

  // Follow the replay cursor.
  useEffect(() => {
    if (currentPosition >= 0) list.current?.scrollToPosition(currentPosition, 'nearest');
  }, [currentPosition]);

  // Explicit reveal requests (e.g. from the diagnostics panel).
  useEffect(() => {
    if (revealToken > 0 && selectedPosition >= 0) list.current?.scrollToPosition(selectedPosition, 'center');
    // Deliberately keyed on reveal requests (and list changes), not on every
    // selection change: clicking a row must not re-centre the list.
  }, [revealToken, visible]);

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (visible.length === 0) return;
      let next = -1;
      if (e.key === 'ArrowDown') next = selectedPosition < 0 ? 0 : Math.min(visible.length - 1, selectedPosition + 1);
      else if (e.key === 'ArrowUp') next = selectedPosition < 0 ? 0 : Math.max(0, selectedPosition - 1);
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = visible.length - 1;
      else if (e.key === 'Enter' && selectedIndex >= 0) {
        e.preventDefault();
        actions.setCursor(selectedIndex + 1);
        return;
      }
      if (next >= 0) {
        e.preventDefault();
        actions.selectEvent(result.events[visible[next]!]!.id);
        list.current?.scrollToPosition(next, 'nearest');
      }
    },
    [visible, selectedPosition, selectedIndex, result, actions],
  );

  const renderRow = useCallback(
    (position: number) => {
      const index = visible[position]!;
      const event = result.events[index]!;
      return (
        <TimelineRow
          key={event.id}
          event={event}
          step={result.steps[index]!}
          severities={severitiesOf(result.diagnosticsByEvent.get(event.id))}
          isCurrent={index === currentIndex}
          isSelected={event.id === selectedEventId}
          isPast={index < cursor}
          onSelect={actions.selectEvent}
        />
      );
    },
    [visible, result, currentIndex, selectedEventId, cursor, actions.selectEvent],
  );

  const filtered = isFilterActive(filters);
  const currentHidden = currentIndex >= 0 && currentPosition < 0;

  return (
    <section className={cx(ui.panel, styles.timeline)} aria-labelledby="timeline-title">
      <div className={ui.panelHeader}>
        <h2 id="timeline-title">
          <ListTree size={13} aria-hidden="true" /> Timeline
        </h2>
        <span className={styles.meta} data-testid="timeline-count">
          {filtered ? `${visible.length.toLocaleString('en-US')} of ${result.events.length.toLocaleString('en-US')} events` : `${result.events.length.toLocaleString('en-US')} events`}
        </span>
        {currentHidden && (
          <span className={styles.hiddenNote} role="note">
            <EyeOff size={12} aria-hidden="true" /> Current event #{cursor} is hidden by filters
          </span>
        )}
      </div>
      <div className={styles.columns} aria-hidden="true">
        <span>#</span>
        <span>Time</span>
        <span>Event</span>
        <span>Entity</span>
        <span>Type</span>
        <span>Outcome</span>
      </div>
      {visible.length === 0 ? (
        <div className={styles.noMatch}>
          <p>No events match the current filters.</p>
          <button type="button" className={cx(ui.btn)} onClick={actions.clearFilters}>
            Clear filters
          </button>
        </div>
      ) : (
        <VirtualList
          ref={list}
          className={styles.list}
          count={visible.length}
          rowHeight={ROW_HEIGHT}
          renderRow={renderRow}
          role="listbox"
          aria-label="Events in replay order"
          aria-activedescendant={selectedPosition >= 0 ? `row-${selectedEventId}` : undefined}
          tabIndex={0}
          onKeyDown={onKeyDown}
          data-testid="timeline-list"
        />
      )}
    </section>
  );
}

interface RowProps {
  event: EffectiveEvent;
  step: ReplayStep;
  severities: Severity[];
  isCurrent: boolean;
  isSelected: boolean;
  isPast: boolean;
  onSelect: (id: string) => void;
}

const TimelineRow = memo(
  function TimelineRow({ event, step, severities, isCurrent, isSelected, isPast, onSelect }: RowProps) {
    // Events ahead of the cursor have not been replayed yet; never show them as applied.
    const outcome = isPast ? step.outcome : 'pending';
    return (
      <div
        id={`row-${event.id}`}
        role="option"
        aria-selected={isSelected}
        aria-current={isCurrent ? 'step' : undefined}
        data-testid="timeline-row"
        data-event-id={event.id}
        data-outcome={step.outcome}
        className={cx(
          styles.row,
          isCurrent && styles.current,
          isSelected && styles.selected,
          !isPast && styles.future,
          event.disabled && styles.disabled,
        )}
        style={{ height: ROW_HEIGHT }}
        onClick={() => onSelect(event.id)}
        title={step.reason ?? undefined}
      >
        <span className={styles.index}>
          {isCurrent && <GitCommitVertical size={12} aria-hidden="true" className={styles.cursorIcon} />}
          {step.index + 1}
        </span>
        <span className={styles.time} title={event.timestamp}>
          {formatTime(event.timestamp)}
        </span>
        <span className={styles.id}>
          {event.id}
          {event.edited && <Pencil size={11} aria-label="edited" className={styles.edited} />}
        </span>
        <span className={styles.entity}>{event.entityId}</span>
        <span className={styles.type} data-type={event.type}>
          {event.type}
        </span>
        <span className={styles.outcome}>
          <OutcomeBadge outcome={outcome} compact={false} />
          {severities.map((s) => (
            <span key={s} className={styles.sev} title={`Has ${s} diagnostics`}>
              <SeverityIcon severity={s} size={13} />
              <span className="visually-hidden">{s}</span>
            </span>
          ))}
        </span>
      </div>
    );
  },
);
