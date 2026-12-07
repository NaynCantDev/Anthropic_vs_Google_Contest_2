import { useState } from 'react';
import { AlertCircle, Check, Copy } from 'lucide-react';
import type { EngineResult, EntityState, TimelineStep } from '../domain/types';
import { getEntityStateAtIndex } from '../engine/processor';
import styles from './EntityStateInspector.module.css';

interface EntityStateInspectorProps {
  readonly engineResult: EngineResult;
  readonly cursor: number;
  readonly selectedEntityId: string | null;
  readonly selectedStep: TimelineStep | null;
  readonly onSelectEntity: (entityId: string) => void;
}

function formatValue(val: unknown): string {
  if (val === undefined) return 'undefined';
  if (typeof val === 'string') return `"${val}"`;
  return JSON.stringify(val);
}

function MilestoneTags({ state }: { readonly state: EntityState }) {
  const flags: readonly { label: string; active: boolean }[] = [
    { label: 'Created', active: state.created },
    { label: 'Paid', active: state.paymentAuthorized },
    { label: 'Packed', active: state.packed },
    { label: 'Shipped', active: state.shipped },
    { label: 'Cancelled', active: state.cancelled },
    { label: 'Refunded', active: state.refunded },
  ];

  return (
    <div className={styles.milestones}>
      {flags.map((flag) => (
        <span
          key={flag.label}
          className={flag.active ? styles.milestoneOn : styles.milestoneOff}
        >
          {flag.label}
        </span>
      ))}
    </div>
  );
}

export function EntityStateInspector({
  engineResult,
  cursor,
  selectedEntityId,
  selectedStep,
  onSelectEntity,
}: EntityStateInspectorProps) {
  const [viewMode, setViewMode] = useState<'structured' | 'json'>('structured');
  const [copied, setCopied] = useState(false);

  const activeEntityId =
    selectedEntityId ??
    selectedStep?.event.entityId ??
    engineResult.entityIds[0] ??
    null;

  const currentEntityState = activeEntityId
    ? getEntityStateAtIndex(engineResult, activeEntityId, cursor)
    : null;

  const handleCopyJson = async () => {
    if (!currentEntityState) return;
    const payload = selectedStep
      ? {
          cursorEntityState: currentEntityState,
          selectedEvent: {
            id: selectedStep.event.id,
            outcome: selectedStep.outcome,
            applied: selectedStep.applied,
            before: selectedStep.entityStateBefore,
            after: selectedStep.entityStateAfter,
            changedFields: selectedStep.changedFields,
          },
        }
      : { cursorEntityState: currentEntityState };

    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API may be restricted in headless contexts.
    }
  };

  return (
    <section className={styles.panel} aria-label="Entity state inspector">
      <div className={styles.header}>
        <div className={styles.titleRow}>
          <h2 className={styles.heading}>Entity State Inspector</h2>
          <div className={styles.modeTabs} role="tablist" aria-label="Inspector view">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'structured'}
              className={`${styles.tabBtn} ${
                viewMode === 'structured' ? styles.tabActive : ''
              }`}
              onClick={() => setViewMode('structured')}
            >
              Structured
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'json'}
              className={`${styles.tabBtn} ${
                viewMode === 'json' ? styles.tabActive : ''
              }`}
              onClick={() => setViewMode('json')}
            >
              JSON
            </button>
          </div>
        </div>

        <select
          aria-label="Inspect entity"
          className={`${styles.entitySelect} mono`}
          value={activeEntityId ?? ''}
          disabled={engineResult.entityIds.length === 0}
          onChange={(e) => onSelectEntity(e.target.value)}
        >
          {engineResult.entityIds.length === 0 ? (
            <option value="">No entities</option>
          ) : (
            engineResult.entityIds.map((entityId) => (
              <option key={entityId} value={entityId}>
                {entityId}
              </option>
            ))
          )}
        </select>
      </div>

      <div className={styles.scrollArea}>
        {!currentEntityState ? (
          <div className={styles.empty}>
            Load an event stream to inspect reconstructed entity states.
          </div>
        ) : viewMode === 'json' ? (
          <div className={styles.card}>
            <div className={styles.cardTitle}>
              <span>Formatted State JSON</span>
              <button
                type="button"
                className={styles.copyBtn}
                onClick={handleCopyJson}
              >
                {copied ? (
                  <>
                    <Check size={12} aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy size={12} aria-hidden="true" />
                    <span>Copy JSON</span>
                  </>
                )}
              </button>
            </div>
            <pre className={styles.jsonPre} data-testid="inspector-json-pre">
              {JSON.stringify(
                {
                  cursor: cursor >= 0 ? cursor + 1 : 0,
                  entityStateAtCursor: currentEntityState,
                  ...(selectedStep
                    ? {
                        selectedEventDiff: {
                          eventId: selectedStep.event.id,
                          outcome: selectedStep.outcome,
                          applied: selectedStep.applied,
                          before: selectedStep.entityStateBefore,
                          after: selectedStep.entityStateAfter,
                          changedFields: selectedStep.changedFields,
                        },
                      }
                    : {}),
                },
                null,
                2
              )}
            </pre>
          </div>
        ) : (
          <>
            <div className={styles.card} data-testid="cursor-entity-state">
              <div className={styles.cardTitle}>
                <span>
                  State at Cursor ({cursor >= 0 ? `Step #${cursor + 1}` : 'Initial'})
                </span>
                <span className={`${styles.statusPill} mono`} data-testid="cursor-entity-status">
                  {currentEntityState.status}
                </span>
              </div>

              <MilestoneTags state={currentEntityState} />

              <div className={styles.kvGrid}>
                <span className={styles.kvKey}>Entity ID</span>
                <span className={`${styles.kvVal} mono`}>
                  {currentEntityState.entityId}
                </span>

                <span className={styles.kvKey}>Applied Events</span>
                <span className={`${styles.kvVal} mono tabular`}>
                  {currentEntityState.appliedEventCount}
                </span>

                {currentEntityState.amount !== undefined && (
                  <>
                    <span className={styles.kvKey}>Amount</span>
                    <span className={`${styles.kvVal} mono tabular`}>
                      {currentEntityState.amount}{' '}
                      {currentEntityState.currency ?? ''}
                    </span>
                  </>
                )}

                {currentEntityState.trackingNumber && (
                  <>
                    <span className={styles.kvKey}>Tracking #</span>
                    <span className={`${styles.kvVal} mono`}>
                      {currentEntityState.trackingNumber}
                    </span>
                  </>
                )}

                {currentEntityState.refundAmount !== undefined && (
                  <>
                    <span className={styles.kvKey}>Refund</span>
                    <span className={`${styles.kvVal} mono tabular`}>
                      {currentEntityState.refundAmount}
                    </span>
                  </>
                )}

                {currentEntityState.cancelReason && (
                  <>
                    <span className={styles.kvKey}>Cancel Reason</span>
                    <span className={styles.kvVal}>
                      {currentEntityState.cancelReason}
                    </span>
                  </>
                )}

                <span className={styles.kvKey}>Last Applied</span>
                <span className={`${styles.kvVal} mono`}>
                  {currentEntityState.lastEventId
                    ? `${currentEntityState.lastEventId} (${currentEntityState.lastEventType})`
                    : 'none'}
                </span>
              </div>

              {currentEntityState.notes.length > 0 && (
                <div>
                  <div className={styles.kvKey} style={{ marginBottom: '4px' }}>
                    Notes ({currentEntityState.notes.length})
                  </div>
                  <ul style={{ margin: 0, paddingLeft: '16px', fontSize: '11.5px' }}>
                    {currentEntityState.notes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {selectedStep && (
              <div className={styles.card} data-testid="selected-event-transition">
                <div className={styles.cardTitle}>
                  <span>
                    Before → After · <span className="mono">{selectedStep.event.id}</span>
                  </span>
                  <span className="mono">
                    {selectedStep.entityStateBefore.status} →{' '}
                    {selectedStep.entityStateAfter.status}
                  </span>
                </div>

                {!selectedStep.applied && (
                  <div className={styles.notAppliedBanner} role="alert">
                    <AlertCircle
                      size={15}
                      style={{ flexShrink: 0, marginTop: '1px' }}
                      aria-hidden="true"
                    />
                    <div>
                      <strong>Event NOT applied ({selectedStep.outcome})</strong>
                      <div>
                        {selectedStep.failureReason ??
                          'State remains identical to before.'}
                      </div>
                    </div>
                  </div>
                )}

                {selectedStep.changedFields.length === 0 ? (
                  <div className={styles.kvKey}>
                    No entity state fields changed at this step.
                  </div>
                ) : (
                  <div className={styles.diffList}>
                    {selectedStep.changedFields.map((diff) => (
                      <div key={diff.field} className={styles.diffRow}>
                        <div className={styles.diffHeader}>
                          <strong className="mono">{diff.field}</strong>
                          <span className={styles.diffKind}>{diff.kind}</span>
                        </div>
                        <div className={`${styles.diffValues} mono`}>
                          <span className={styles.beforeVal}>
                            - {formatValue(diff.before)}
                          </span>
                          <span className={styles.afterVal}>
                            + {formatValue(diff.after)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
