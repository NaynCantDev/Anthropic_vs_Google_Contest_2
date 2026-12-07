import { memo } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Eye,
  EyeOff,
  GripVertical,
  RefreshCw,
} from 'lucide-react';
import type { TimelineStep } from '../domain/types';
import styles from './TimelineExplorer.module.css';

interface TimelineRowProps {
  readonly step: TimelineStep;
  readonly isActiveCursor: boolean;
  readonly isSelected: boolean;
  readonly isDropTarget: boolean;
  readonly onSelect: (eventId: string) => void;
  readonly onToggleDisable: (eventId: string) => void;
  readonly onDragStart: (eventId: string) => void;
  readonly onDragOver: (eventId: string) => void;
  readonly onDrop: (targetIndex: number) => void;
  readonly onDragEnd: () => void;
}

function outcomeBadge(step: TimelineStep): {
  label: string;
  className: string;
  Icon: typeof CheckCircle2;
} {
  switch (step.outcome) {
    case 'applied':
      return {
        label: 'Applied',
        className: styles.statusApplied ?? '',
        Icon: CheckCircle2,
      };
    case 'invalid_transition':
      return {
        label: 'Invalid',
        className: styles.statusInvalid ?? '',
        Icon: AlertCircle,
      };
    case 'blocked_cycle':
      return {
        label: 'Cycle',
        className: styles.statusInvalid ?? '',
        Icon: RefreshCw,
      };
    case 'blocked_missing_dependency':
      return {
        label: 'Blocked Dep',
        className: styles.statusBlocked ?? '',
        Icon: AlertTriangle,
      };
    case 'skipped_disabled':
      return {
        label: 'Disabled',
        className: styles.statusDisabled ?? '',
        Icon: Ban,
      };
  }
}

export const TimelineRow = memo(function TimelineRow({
  step,
  isActiveCursor,
  isSelected,
  isDropTarget,
  onSelect,
  onToggleDisable,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: TimelineRowProps) {
  const badge = outcomeBadge(step);
  const { Icon } = badge;

  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      data-testid={`timeline-row-${step.event.id}`}
      data-active-cursor={isActiveCursor ? 'true' : 'false'}
      data-selected={isSelected ? 'true' : 'false'}
      className={`${styles.rowCard} ${isSelected ? styles.rowSelected : ''} ${
        isActiveCursor ? styles.rowActiveCursor : ''
      } ${step.event.disabled ? styles.rowDisabled : ''} ${
        isDropTarget ? styles.rowDropTarget : ''
      }`}
      onClick={() => onSelect(step.event.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onSelect(step.event.id);
        }
      }}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', step.event.id);
        onDragStart(step.event.id);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        onDragOver(step.event.id);
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop(step.index);
      }}
      onDragEnd={onDragEnd}
    >
      <span
        className={styles.dragHandle}
        title="Drag to reorder unconstrained events"
        aria-hidden="true"
      >
        <GripVertical size={14} />
      </span>

      <span className={`${styles.indexBadge} mono tabular`}>
        #{step.index + 1}
      </span>

      <div className={styles.rowMain}>
        <div className={styles.rowTop}>
          <span className={`${styles.eventId} mono`}>{step.event.id}</span>
          <span className={`${styles.entityChip} mono`}>
            {step.event.entityId}
          </span>
          <span className={styles.typeLabel}>{step.event.type}</span>
          {step.event.hasOverrides && (
            <span className={styles.editedBadge}>EDITED</span>
          )}
        </div>
        <div className={styles.rowBottom}>
          <span className="mono tabular">{step.event.timestamp}</span>
          {step.event.dependsOn.length > 0 && (
            <span className="mono">
              deps: {step.event.dependsOn.join(', ')}
            </span>
          )}
          {step.failureReason && (
            <span style={{ color: 'var(--status-error)' }}>
              {step.failureReason}
            </span>
          )}
        </div>
      </div>

      <span className={`${styles.statusBadge} ${badge.className}`}>
        <Icon size={11} aria-hidden="true" />
        <span>{badge.label}</span>
      </span>

      <div className={styles.rowActions}>
        <button
          type="button"
          className={styles.rowBtn}
          aria-label={
            step.event.disabled
              ? `Enable ${step.event.id}`
              : `Disable ${step.event.id}`
          }
          title={step.event.disabled ? 'Enable event' : 'Disable event'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleDisable(step.event.id);
          }}
        >
          {step.event.disabled ? (
            <Eye size={13} aria-hidden="true" />
          ) : (
            <EyeOff size={13} aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );
});
