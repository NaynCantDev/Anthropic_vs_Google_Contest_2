import { AlertCircle, AlertTriangle, Info } from 'lucide-react';
import type {
  Diagnostic,
  DiagnosticCategory,
  EngineSummary,
} from '../domain/types';
import styles from './DiagnosticsPanel.module.css';

interface DiagnosticsPanelProps {
  readonly diagnostics: readonly Diagnostic[];
  readonly summary: EngineSummary;
  readonly selectedEventId: string | null;
  readonly onSelectDiagnostic: (diagnostic: Diagnostic) => void;
}

const CATEGORY_ORDER: readonly {
  category: DiagnosticCategory;
  label: string;
}[] = [
  { category: 'parse_error', label: 'Parse Error' },
  { category: 'dependency_cycle', label: 'Dependency Cycle' },
  { category: 'missing_dependency', label: 'Missing Dependency' },
  { category: 'invalid_transition', label: 'Invalid Transition' },
  { category: 'duplicate_id', label: 'Duplicate ID' },
  { category: 'info', label: 'Replay Info' },
];

export function DiagnosticsPanel({
  diagnostics,
  summary,
  selectedEventId,
  onSelectDiagnostic,
}: DiagnosticsPanelProps) {
  const grouped = new Map<DiagnosticCategory, Diagnostic[]>();
  for (const diag of diagnostics) {
    const list = grouped.get(diag.category) ?? [];
    list.push(diag);
    grouped.set(diag.category, list);
  }

  return (
    <section className={styles.panel} aria-label="Diagnostics panel">
      <div className={styles.header}>
        <h2 className={styles.heading}>Diagnostics</h2>
        <div className={styles.summaryRow}>
          <div
            className={`${styles.counterChip} ${styles.counterError} tabular`}
            aria-label={`Errors: ${summary.errorCount}`}
          >
            <AlertCircle size={13} aria-hidden="true" />
            <span>{summary.errorCount} Err</span>
          </div>
          <div
            className={`${styles.counterChip} ${styles.counterWarning} tabular`}
            aria-label={`Warnings: ${summary.warningCount}`}
          >
            <AlertTriangle size={13} aria-hidden="true" />
            <span>{summary.warningCount} Warn</span>
          </div>
          <div
            className={`${styles.counterChip} ${styles.counterInfo} tabular`}
            aria-label={`Info: ${summary.infoCount}`}
          >
            <Info size={13} aria-hidden="true" />
            <span>{summary.infoCount} Info</span>
          </div>
        </div>
      </div>

      <div className={styles.scrollArea}>
        {diagnostics.length === 0 ? (
          <div className={styles.empty}>
            No diagnostics reported. Load a stream or inspect events to see anomalies.
          </div>
        ) : (
          CATEGORY_ORDER.map(({ category, label }) => {
            const items = grouped.get(category);
            if (!items || items.length === 0) {
              return null;
            }
            const visibleItems = items.slice(0, 100);
            return (
              <div key={category} className={styles.group}>
                <div className={styles.groupHeader}>
                  <span>{label}</span>
                  <span className={`${styles.groupCount} tabular`}>
                    {items.length}
                  </span>
                </div>
                {visibleItems.map((diag) => {
                  const SevIcon =
                    diag.severity === 'error'
                      ? AlertCircle
                      : diag.severity === 'warning'
                        ? AlertTriangle
                        : Info;
                  const sevClass =
                    diag.severity === 'error'
                      ? styles.sevError
                      : diag.severity === 'warning'
                        ? styles.sevWarning
                        : styles.sevInfo;

                  const targetId =
                    diag.eventId ?? diag.relatedEventIds[0] ?? null;
                  const isSelected =
                    targetId !== null && selectedEventId === targetId;

                  return (
                    <button
                      key={diag.id}
                      type="button"
                      className={`${styles.diagItem} ${
                        isSelected ? styles.diagSelected : ''
                      }`}
                      disabled={targetId === null}
                      onClick={() => onSelectDiagnostic(diag)}
                      data-testid={`diagnostic-item-${diag.id}`}
                    >
                      <div className={styles.diagTop}>
                        <span className={`${styles.sevTag} ${sevClass}`}>
                          <SevIcon size={11} aria-hidden="true" />
                          <span>{diag.severity}</span>
                        </span>
                        {targetId ? (
                          <span className={`${styles.eventRef} mono`}>
                            {targetId}
                          </span>
                        ) : (
                          diag.line !== undefined && (
                            <span className={`${styles.eventRef} mono`}>
                              line {diag.line}
                            </span>
                          )
                        )}
                        {diag.entityId && (
                          <span
                            className="mono"
                            style={{
                              marginLeft: 'auto',
                              color: 'var(--text-muted)',
                            }}
                          >
                            {diag.entityId}
                          </span>
                        )}
                      </div>
                      <span className={styles.diagMsg}>{diag.message}</span>
                    </button>
                  );
                })}
                {items.length > visibleItems.length && (
                  <div className={styles.empty}>
                    Showing first {visibleItems.length} of {items.length} items.
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
