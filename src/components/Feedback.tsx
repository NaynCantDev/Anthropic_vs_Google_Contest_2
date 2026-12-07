import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { AlertOctagon, CheckCircle2, Database, FileUp, FlaskConical, Info, TriangleAlert, X } from 'lucide-react';
import { useActions, useApp } from '../store/context';
import type { Toast } from '../store/store';
import { Button, cx, IconButton } from './common';
import styles from './Feedback.module.css';

const TOAST_ICON = { success: CheckCircle2, error: AlertOctagon, warning: TriangleAlert, info: Info } as const;
const TOAST_MS = 4500;

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return (
    <div className={styles.toasts} aria-live="polite" aria-relevant="additions" role="status">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} />
      ))}
    </div>
  );
}

function ToastItem({ toast }: { toast: Toast }) {
  const { dismissToast } = useActions();
  useEffect(() => {
    const timer = setTimeout(() => dismissToast(toast.id), toast.kind === 'error' ? TOAST_MS * 2 : TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast, dismissToast]);
  const Icon = TOAST_ICON[toast.kind];
  return (
    <div className={cx(styles.toast, styles[toast.kind])} data-testid="toast">
      <Icon size={16} aria-hidden="true" className={styles.toastIcon} />
      <span className={styles.toastText}>{toast.message}</span>
      <IconButton label="Dismiss notification" variant="ghost" onClick={() => dismissToast(toast.id)} className={styles.close}>
        <X size={14} />
      </IconButton>
    </div>
  );
}

export function ImportErrorBanner() {
  const error = useApp((s) => s.importError);
  const { dismissImportError } = useActions();
  if (!error) return null;
  return (
    <div className={styles.banner} role="alert" data-testid="import-error">
      <AlertOctagon size={16} aria-hidden="true" />
      <div>
        <strong>
          Import of {error.fileName} failed at line {error.line}.
        </strong>{' '}
        {error.message} Your current workspace was kept unchanged.
      </div>
      <IconButton label="Dismiss import error" variant="ghost" onClick={dismissImportError}>
        <X size={14} />
      </IconButton>
    </div>
  );
}

export function EmptyState({ onImport, onGenerate }: { onImport: () => void; onGenerate: (count: number) => void }) {
  const actions = useActions();
  return (
    <div className={styles.empty} data-testid="empty-state">
      <div className={styles.emptyCard}>
        <h2>Start an investigation</h2>
        <p>
          Load an event log (JSON or NDJSON), the demo incident, or a large generated stream. Everything runs locally in
          your browser — nothing is uploaded.
        </p>
        <div className={styles.emptyActions}>
          <Button variant="primary" onClick={actions.loadDemo}>
            <FlaskConical size={15} aria-hidden="true" /> Load demo dataset
          </Button>
          <Button onClick={onImport}>
            <FileUp size={15} aria-hidden="true" /> Import file
          </Button>
          <Button onClick={() => onGenerate(5000)}>
            <Database size={15} aria-hidden="true" /> Generate 5,000 events
          </Button>
        </div>
        <ul className={styles.tips}>
          <li>
            <kbd>Space</kbd> play / pause · <kbd>←</kbd> <kbd>→</kbd> step
          </li>
          <li>
            <kbd>Ctrl</kbd>+<kbd>Z</kbd> undo · <kbd>Ctrl</kbd>+<kbd>Y</kbd> redo
          </li>
        </ul>
      </div>
    </div>
  );
}

interface BoundaryProps {
  children: ReactNode;
  onReset: () => void;
}

/** Last line of defence: a render error shows a recoverable screen, never a blank page. */
export class ErrorBoundary extends Component<BoundaryProps, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    // Surfaced for developers; the UI below explains the situation to users.
    console.error('EventTrace Studio crashed', error, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className={styles.crash} role="alert">
        <AlertOctagon size={28} aria-hidden="true" />
        <h1>Something went wrong</h1>
        <p>The workbench hit an unexpected error: {this.state.error.message}</p>
        <div className={styles.emptyActions}>
          <Button onClick={() => this.setState({ error: null })}>Try again</Button>
          <Button
            variant="primary"
            onClick={() => {
              this.props.onReset();
              this.setState({ error: null });
            }}
          >
            Reset saved session
          </Button>
        </div>
      </div>
    );
  }
}
