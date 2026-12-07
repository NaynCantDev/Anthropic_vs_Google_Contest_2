import {
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import type { PlaybackSpeed, TimelineStep } from '../domain/types';
import styles from './ReplayControls.module.css';

interface ReplayControlsProps {
  readonly cursor: number;
  readonly totalSteps: number;
  readonly isPlaying: boolean;
  readonly speed: PlaybackSpeed;
  readonly activeStep: TimelineStep | null;
  readonly onResetCursor: () => void;
  readonly onStepBackward: () => void;
  readonly onTogglePlaying: () => void;
  readonly onStepForward: () => void;
  readonly onSetCursor: (cursor: number) => void;
  readonly onSetSpeed: (speed: PlaybackSpeed) => void;
}

const SPEEDS: readonly PlaybackSpeed[] = [0.5, 1, 2, 4];

export function ReplayControls({
  cursor,
  totalSteps,
  isPlaying,
  speed,
  activeStep,
  onResetCursor,
  onStepBackward,
  onTogglePlaying,
  onStepForward,
  onSetCursor,
  onSetSpeed,
}: ReplayControlsProps) {
  const hasTimeline = totalSteps > 0;

  return (
    <footer className={styles.bar} aria-label="Timeline replay controls">
      <div className={styles.controls}>
        <button
          type="button"
          className={styles.ctrlBtn}
          disabled={!hasTimeline || cursor <= -1}
          onClick={onResetCursor}
          aria-label="Reset replay to start"
          title="Reset replay to initial state"
        >
          <RotateCcw size={14} aria-hidden="true" />
        </button>

        <button
          type="button"
          className={styles.ctrlBtn}
          disabled={!hasTimeline || cursor <= -1}
          onClick={onStepBackward}
          aria-label="Step backward"
          title="Step backward (ArrowLeft)"
        >
          <SkipBack size={14} aria-hidden="true" />
        </button>

        <button
          type="button"
          className={`${styles.ctrlBtn} ${styles.playBtn}`}
          disabled={!hasTimeline}
          onClick={onTogglePlaying}
          aria-label={isPlaying ? 'Pause replay' : 'Play replay'}
          title="Play / Pause (Space)"
        >
          {isPlaying ? (
            <>
              <Pause size={14} aria-hidden="true" />
              <span>Pause</span>
            </>
          ) : (
            <>
              <Play size={14} aria-hidden="true" />
              <span>Play</span>
            </>
          )}
        </button>

        <button
          type="button"
          className={styles.ctrlBtn}
          disabled={!hasTimeline || cursor >= totalSteps - 1}
          onClick={onStepForward}
          aria-label="Step forward"
          title="Step forward (ArrowRight)"
        >
          <SkipForward size={14} aria-hidden="true" />
        </button>
      </div>

      <div className={styles.scrubberWrap}>
        <input
          type="range"
          aria-label="Timeline scrubber"
          className={styles.scrubber}
          min={-1}
          max={Math.max(-1, totalSteps - 1)}
          value={cursor}
          disabled={!hasTimeline}
          onChange={(e) => onSetCursor(Number(e.target.value))}
        />
        <span className={`${styles.readout} mono tabular`} data-testid="replay-cursor-readout">
          {cursor >= 0 ? cursor + 1 : 0} / {totalSteps}
        </span>
      </div>

      <div className={`${styles.timestampPill} mono tabular`}>
        {activeStep ? activeStep.event.timestamp : 'Initial state (not_created)'}
      </div>

      <div className={styles.speedGroup} role="group" aria-label="Playback speed">
        {SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            className={`${styles.speedBtn} ${
              speed === s ? styles.speedActive : ''
            }`}
            aria-pressed={speed === s}
            onClick={() => onSetSpeed(s)}
          >
            {s}x
          </button>
        ))}
      </div>
    </footer>
  );
}
