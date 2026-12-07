import {
  Activity,
  Database,
  Download,
  Moon,
  Redo2,
  RotateCcw,
  Sun,
  Upload,
  Zap,
} from 'lucide-react';
import type { EngineSummary, ThemeMode } from '../domain/types';
import styles from './AppHeader.module.css';

interface AppHeaderProps {
  readonly datasetName: string;
  readonly summary: EngineSummary;
  readonly theme: ThemeMode;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly hasAnyEdits: boolean;
  readonly isProcessing: boolean;
  readonly onLoadDemo: () => void;
  readonly onOpenImport: () => void;
  readonly onGenerate5k: () => void;
  readonly onExport: () => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onResetWorkspace: () => void;
  readonly onToggleTheme: () => void;
}

export function AppHeader({
  datasetName,
  summary,
  theme,
  canUndo,
  canRedo,
  hasAnyEdits,
  isProcessing,
  onLoadDemo,
  onOpenImport,
  onGenerate5k,
  onExport,
  onUndo,
  onRedo,
  onResetWorkspace,
  onToggleTheme,
}: AppHeaderProps) {
  return (
    <header className={styles.header}>
      <div className={styles.brandGroup}>
        <div className={styles.logoBox} aria-hidden="true">
          <Activity size={18} />
        </div>
        <div className={styles.titleWrap}>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>EventTrace Studio</h1>
            <span className={`${styles.datasetBadge} mono tabular`}>
              {datasetName} · {summary.uniqueEvents.toLocaleString()} events
            </span>
          </div>
          <span className={styles.subtitle}>
            Local Event-Stream Forensics Workbench
          </span>
        </div>
      </div>

      <div className={styles.actions} role="toolbar" aria-label="Workspace actions">
        <button
          type="button"
          className={`${styles.btn} ${styles.primaryBtn}`}
          onClick={onLoadDemo}
          disabled={isProcessing}
          title="Load curated 40-event demo dataset"
        >
          <Database size={14} aria-hidden="true" />
          <span>Load demo dataset</span>
        </button>

        <button
          type="button"
          className={styles.btn}
          onClick={onOpenImport}
          disabled={isProcessing}
          title="Import JSON or NDJSON event log"
        >
          <Upload size={14} aria-hidden="true" />
          <span>Import</span>
        </button>

        <button
          type="button"
          className={styles.btn}
          onClick={onGenerate5k}
          disabled={isProcessing}
          title="Generate 5,000 events for performance benchmarking"
        >
          <Zap size={14} aria-hidden="true" />
          <span>Generate 5,000</span>
        </button>

        <button
          type="button"
          className={styles.btn}
          onClick={onExport}
          disabled={summary.uniqueEvents === 0 || isProcessing}
          title="Export investigation report as JSON"
        >
          <Download size={14} aria-hidden="true" />
          <span>Export JSON</span>
        </button>

        <span className={styles.divider} aria-hidden="true" />

        <button
          type="button"
          className={`${styles.btn} ${styles.iconBtn}`}
          onClick={onUndo}
          disabled={!canUndo}
          aria-label="Undo"
          title="Undo (Ctrl/Cmd+Z)"
        >
          <RotateCcw size={14} aria-hidden="true" />
          <span>Undo</span>
        </button>

        <button
          type="button"
          className={`${styles.btn} ${styles.iconBtn}`}
          onClick={onRedo}
          disabled={!canRedo}
          aria-label="Redo"
          title="Redo (Ctrl+Y or Cmd+Shift+Z)"
        >
          <Redo2 size={14} aria-hidden="true" />
          <span>Redo</span>
        </button>

        <button
          type="button"
          className={styles.btn}
          onClick={onResetWorkspace}
          disabled={!hasAnyEdits}
          title="Reset all investigation edits (participates in Undo/Redo)"
        >
          <span>Reset edits</span>
        </button>

        <span className={styles.divider} aria-hidden="true" />

        <button
          type="button"
          className={`${styles.btn} ${styles.iconBtn}`}
          onClick={onToggleTheme}
          aria-label={
            theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
          }
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? (
            <Sun size={15} aria-hidden="true" />
          ) : (
            <Moon size={15} aria-hidden="true" />
          )}
        </button>
      </div>
    </header>
  );
}
