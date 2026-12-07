import { useEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { AlertTriangle, Database, Upload } from 'lucide-react';
import type { TimelineStep } from '../domain/types';
import { TimelineRow } from './TimelineRow';
import styles from './TimelineExplorer.module.css';

interface TimelineExplorerProps {
  readonly timeline: readonly TimelineStep[];
  readonly totalTimelineCount: number;
  readonly cursor: number;
  readonly activeCursorStep: TimelineStep | null;
  readonly isActiveCursorHiddenByFilter: boolean;
  readonly selectedEventId: string | null;
  readonly scrollRequestToken: number;
  readonly onSelectEvent: (eventId: string) => void;
  readonly onToggleDisable: (eventId: string) => void;
  readonly onReorderEvent: (sourceId: string, targetIndex: number) => boolean;
  readonly onClearFilters: () => void;
  readonly onLoadDemo: () => void;
  readonly onOpenImport: () => void;
}

export function TimelineExplorer({
  timeline,
  totalTimelineCount,
  cursor,
  activeCursorStep,
  isActiveCursorHiddenByFilter,
  selectedEventId,
  scrollRequestToken,
  onSelectEvent,
  onToggleDisable,
  onReorderEvent,
  onClearFilters,
  onLoadDemo,
  onOpenImport,
}: TimelineExplorerProps) {
  const scrollParentRef = useRef<HTMLDivElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);

  const rowVirtualizer = useVirtualizer({
    count: timeline.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => 74,
    overscan: 12,
    initialRect: { width: 700, height: 600 },
    useFlushSync: false,
  });

  // Automatically scroll active cursor event into view when cursor changes or diagnostic jumped.
  useEffect(() => {
    if (cursor < 0 || !activeCursorStep) {
      return;
    }
    const visibleIndex = timeline.findIndex(
      (step) => step.event.id === activeCursorStep.event.id
    );
    if (visibleIndex < 0) {
      return;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        rowVirtualizer.scrollToIndex(visibleIndex, { align: 'auto' });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [cursor, scrollRequestToken, activeCursorStep, timeline, rowVirtualizer]);

  if (totalTimelineCount === 0) {
    return (
      <section className={styles.wrapper} aria-label="Timeline explorer">
        <div className={styles.toolbar}>
          <h2 className={styles.heading}>Timeline Explorer</h2>
        </div>
        <div className={styles.emptyState}>
          <div className={styles.emptyCard}>
            <Database size={28} color="var(--accent-primary)" aria-hidden="true" />
            <h3 className={styles.emptyTitle}>No event stream loaded</h3>
            <p className={styles.emptyText}>
              Load the curated 40-event forensics demo or import your own JSON /
              NDJSON event log to begin deterministic replay.
            </p>
            <div className={styles.emptyActions}>
              <button
                type="button"
                className={styles.primaryAction}
                onClick={onLoadDemo}
              >
                Load demo dataset
              </button>
              <button
                type="button"
                className={styles.secondaryAction}
                onClick={onOpenImport}
              >
                <Upload
                  size={13}
                  style={{ verticalAlign: '-2px', marginRight: '5px' }}
                  aria-hidden="true"
                />
                Import JSON / NDJSON
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.wrapper} aria-label="Timeline explorer">
      <div className={styles.toolbar}>
        <h2 className={styles.heading}>Timeline Explorer</h2>
        <div className={`${styles.meta} tabular`}>
          <span>
            Showing {timeline.length.toLocaleString()} of{' '}
            {totalTimelineCount.toLocaleString()} events
          </span>
          <span>Cursor: {cursor >= 0 ? `#${cursor + 1}` : 'Initial'}</span>
        </div>
      </div>

      {isActiveCursorHiddenByFilter && activeCursorStep && (
        <div className={styles.filterBanner} role="status">
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <AlertTriangle size={14} aria-hidden="true" />
            <span>
              Active replay step <strong>#{activeCursorStep.index + 1}</strong> (
              <code className="mono">{activeCursorStep.event.id}</code>) is hidden
              by active filters. Replay state remains exact.
            </span>
          </span>
          <button
            type="button"
            className={styles.clearFilterBtn}
            onClick={onClearFilters}
          >
            Clear filters
          </button>
        </div>
      )}

      {timeline.length === 0 ? (
        <div className={styles.emptyState}>
          <div className={styles.emptyCard}>
            <h3 className={styles.emptyTitle}>No events match current filters</h3>
            <p className={styles.emptyText}>
              Filters only adjust visibility — replay order and entity states
              are unaffected.
            </p>
            <button
              type="button"
              className={styles.primaryAction}
              onClick={onClearFilters}
            >
              Clear filters
            </button>
          </div>
        </div>
      ) : (
        <div
          ref={scrollParentRef}
          className={styles.scrollContainer}
          data-testid="timeline-scroll-container"
        >
          <div
            className={styles.virtualTrack}
            style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualItem) => {
              const step = timeline[virtualItem.index];
              if (!step) {
                return null;
              }
              return (
                <div
                  key={step.event.id}
                  data-index={virtualItem.index}
                  ref={rowVirtualizer.measureElement}
                  className={styles.virtualRow}
                  style={{
                    transform: `translateY(${virtualItem.start}px)`,
                  }}
                >
                  <TimelineRow
                    step={step}
                    isActiveCursor={step.index === cursor}
                    isSelected={step.event.id === selectedEventId}
                    isDropTarget={
                      dropTargetId === step.event.id && draggingId !== step.event.id
                    }
                    onSelect={onSelectEvent}
                    onToggleDisable={onToggleDisable}
                    onDragStart={(id) => setDraggingId(id)}
                    onDragOver={(id) => {
                      if (draggingId && draggingId !== id) {
                        setDropTargetId(id);
                      }
                    }}
                    onDrop={(targetIndex) => {
                      if (draggingId) {
                        onReorderEvent(draggingId, targetIndex);
                      }
                      setDraggingId(null);
                      setDropTargetId(null);
                    }}
                    onDragEnd={() => {
                      setDraggingId(null);
                      setDropTargetId(null);
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
