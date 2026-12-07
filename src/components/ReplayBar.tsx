import { ChevronFirst, Pause, Play, StepBack, StepForward } from 'lucide-react';
import { useActions, useApp } from '../store/context';
import { SPEEDS, type Speed } from '../workspace/persistence';
import { cx, formatTime, IconButton } from './common';
import ui from './ui.module.css';
import styles from './ReplayBar.module.css';

export function ReplayBar() {
  const cursor = useApp((s) => s.cursor);
  const total = useApp((s) => s.result.steps.length);
  const playing = useApp((s) => s.playing);
  const speed = useApp((s) => s.speed);
  const currentEvent = useApp((s) => (s.cursor > 0 ? s.result.events[s.cursor - 1] : undefined));
  const actions = useActions();
  const empty = total === 0;

  return (
    <div className={styles.bar} role="region" aria-label="Replay controls">
      <div className={styles.buttons}>
        <IconButton
          label="Reset replay to the start"
          onClick={() => {
            actions.pause();
            actions.setCursor(0);
          }}
          disabled={empty || cursor === 0}
        >
          <ChevronFirst size={16} />
        </IconButton>
        <IconButton
          label="Step backward (←)"
          onClick={() => {
            actions.pause();
            actions.step(-1);
          }}
          disabled={empty || cursor === 0}
        >
          <StepBack size={16} />
        </IconButton>
        <IconButton
          label={playing ? 'Pause (Space)' : 'Play (Space)'}
          onClick={actions.togglePlay}
          disabled={empty}
          variant="primary"
          className={styles.play}
          data-testid="play-toggle"
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </IconButton>
        <IconButton
          label="Step forward (→)"
          onClick={() => {
            actions.pause();
            actions.step(1);
          }}
          disabled={empty || cursor >= total}
        >
          <StepForward size={16} />
        </IconButton>
      </div>

      <div className={styles.scrubber}>
        <label htmlFor="replay-scrubber" className="visually-hidden">
          Replay position
        </label>
        <input
          id="replay-scrubber"
          type="range"
          min={0}
          max={total}
          step={1}
          value={cursor}
          disabled={empty}
          onChange={(e) => {
            actions.pause();
            actions.setCursor(Number(e.target.value));
          }}
          className={styles.range}
          style={{ ['--progress' as string]: total ? `${(cursor / total) * 100}%` : '0%' }}
          aria-valuetext={`Step ${cursor} of ${total}`}
        />
      </div>

      <div className={styles.position} aria-live="off">
        <span className={styles.counter} data-testid="cursor-position">
          {cursor.toLocaleString('en-US')} / {total.toLocaleString('en-US')}
        </span>
        <span className={styles.clock} title={currentEvent?.timestamp}>
          {currentEvent ? `${formatTime(currentEvent.timestamp)} · ${currentEvent.id}` : 'start'}
        </span>
      </div>

      <div className={styles.speed}>
        <label htmlFor="replay-speed" className="visually-hidden">
          Playback speed
        </label>
        <select
          id="replay-speed"
          className={cx(ui.select, styles.speedSelect)}
          value={speed}
          onChange={(e) => actions.setSpeed(Number(e.target.value) as Speed)}
        >
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s}x
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
