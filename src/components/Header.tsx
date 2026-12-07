import { useState } from 'react';
import { Database, Download, FileUp, FlaskConical, Moon, Redo2, RotateCcw, Sun, Undo2, Waypoints } from 'lucide-react';
import { useActions, useApp, useAppStore } from '../store/context';
import { canRedo, canUndo } from '../workspace/history';
import { buildReport, downloadReport } from '../workspace/export';
import { Button, IconButton, Spinner } from './common';
import ui from './ui.module.css';
import styles from './Header.module.css';

const GENERATE_SIZES = [5000, 10000, 20000];

export function Header({ onImport, onGenerate }: { onImport: () => void; onGenerate: (count: number) => void }) {
  const actions = useActions();
  const store = useAppStore();
  const history = useApp((s) => s.history);
  const theme = useApp((s) => s.theme);
  const busy = useApp((s) => s.busy);
  const hasEvents = useApp((s) => s.result.events.length > 0);
  const editCount = useApp((s) => Object.keys(s.history.present.state.edits).length + (s.history.present.state.rank ? 1 : 0));
  const [size, setSize] = useState(GENERATE_SIZES[0]!);
  const workspace = history.present.state;
  const undoLabel = canUndo(history) ? `Undo: ${history.present.label} (Ctrl+Z)` : 'Nothing to undo';
  const redoLabel = canRedo(history) ? `Redo: ${history.future[0]!.label} (Ctrl+Y)` : 'Nothing to redo';

  const onExport = () => {
    // Read the latest state at click time instead of subscribing to it.
    const s = store.getState();
    const name = downloadReport(buildReport(s.history.present.state, s.result, s.cursor));
    actions.toast(`Exported ${name}`, 'success');
  };

  return (
    <header className={styles.header}>
      <div className={styles.brand}>
        <span className={styles.logo} aria-hidden="true">
          <Waypoints size={18} />
        </span>
        <div className={styles.titles}>
          <h1 className={styles.title}>EventTrace Studio</h1>
          <span className={styles.workspace} title={workspace.name} data-testid="workspace-name">
            {workspace.name}
            {editCount > 0 && <span className={styles.edits}>{editCount} edit{editCount > 1 ? 's' : ''}</span>}
          </span>
        </div>
      </div>

      <div className={styles.actions}>
        {busy && (
          <span className={styles.busy} aria-live="polite">
            <Spinner label={busy} /> {busy}
          </span>
        )}
        <Button onClick={actions.loadDemo} disabled={!!busy}>
          <FlaskConical size={15} aria-hidden="true" /> Load demo dataset
        </Button>
        <Button onClick={onImport} disabled={!!busy}>
          <FileUp size={15} aria-hidden="true" /> Import
        </Button>
        <div className={styles.group}>
          <label className="visually-hidden" htmlFor="generate-size">
            Dataset size
          </label>
          <select id="generate-size" className={ui.select} value={size} onChange={(e) => setSize(Number(e.target.value))}>
            {GENERATE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n.toLocaleString('en-US')}
              </option>
            ))}
          </select>
          <Button onClick={() => onGenerate(size)} disabled={!!busy}>
            <Database size={15} aria-hidden="true" /> Generate
          </Button>
        </div>
        <Button onClick={onExport} disabled={!hasEvents}>
          <Download size={15} aria-hidden="true" /> Export
        </Button>
        <span className={styles.divider} aria-hidden="true" />
        <IconButton label={undoLabel} onClick={actions.undo} disabled={!canUndo(history)} variant="ghost">
          <Undo2 size={16} />
        </IconButton>
        <IconButton label={redoLabel} onClick={actions.redo} disabled={!canRedo(history)} variant="ghost">
          <Redo2 size={16} />
        </IconButton>
        <IconButton label="Reset workspace edits" onClick={actions.resetWorkspace} disabled={editCount === 0} variant="ghost">
          <RotateCcw size={16} />
        </IconButton>
        <IconButton
          label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          onClick={() => actions.setTheme(theme === 'dark' ? 'light' : 'dark')}
          variant="ghost"
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </IconButton>
      </div>
    </header>
  );
}
