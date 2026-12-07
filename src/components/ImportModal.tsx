import { useState, type ChangeEvent } from 'react';
import { AlertCircle, Upload, X } from 'lucide-react';
import type { ParseErrorRecord, RawEventRecord } from '../domain/types';
import { parseEventText } from '../engine/parser';
import styles from './ImportModal.module.css';

interface ImportModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onImport: (
    datasetName: string,
    events: readonly RawEventRecord[],
    parseErrors?: readonly ParseErrorRecord[]
  ) => void;
}

export function ImportModal({ isOpen, onClose, onImport }: ImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('custom-import');
  const [formatHint, setFormatHint] = useState<'auto' | 'json' | 'ndjson'>('auto');
  const [errors, setErrors] = useState<readonly ParseErrorRecord[]>([]);
  const [partialEvents, setPartialEvents] = useState<readonly RawEventRecord[]>([]);

  if (!isOpen) {
    return null;
  }

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }
    const content = await file.text();
    setRawText(content);
    const cleanName = file.name.replace(/\.(json|ndjson)$/i, '') || 'imported-log';
    setFileName(cleanName);
    if (file.name.toLowerCase().endsWith('.ndjson')) {
      setFormatHint('ndjson');
    } else if (file.name.toLowerCase().endsWith('.json')) {
      setFormatHint('json');
    } else {
      setFormatHint('auto');
    }
    setErrors([]);
    setPartialEvents([]);
  };

  const handleValidateAndImport = () => {
    const result = parseEventText(rawText, formatHint);
    if (result.ok) {
      onImport(fileName, result.events, []);
      onClose();
      return;
    }
    setErrors(result.errors);
    setPartialEvents(result.events);
  };

  const handleImportPartial = () => {
    if (partialEvents.length === 0) {
      return;
    }
    onImport(fileName, partialEvents, errors);
    onClose();
  };

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className={styles.modal}>
        <div className={styles.header}>
          <h2 id="import-modal-title" className={styles.title}>
            Import JSON / NDJSON Event Stream
          </h2>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Close import modal"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.body}>
          <div className={styles.fileRow}>
            <label className={styles.fileLabel}>
              <Upload size={14} aria-hidden="true" />
              <span>Choose .json or .ndjson file</span>
              <input
                type="file"
                accept=".json,.ndjson,application/json"
                onChange={handleFileChange}
                style={{ display: 'none' }}
              />
            </label>

            <label style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
              Format:{' '}
              <select
                aria-label="Import format"
                className={styles.formatSelect}
                value={formatHint}
                onChange={(e) =>
                  setFormatHint(e.target.value as 'auto' | 'json' | 'ndjson')
                }
              >
                <option value="auto">Auto-detect</option>
                <option value="json">JSON Array</option>
                <option value="ndjson">NDJSON (1 event / line)</option>
              </select>
            </label>
          </div>

          <textarea
            aria-label="Event log payload"
            className={`${styles.textarea} mono`}
            placeholder={
              'Paste JSON array or NDJSON lines, e.g.\n{"id":"evt-1","entityId":"order-1","type":"ORDER_CREATED","timestamp":"2026-01-15T10:00:00.000Z","dependsOn":[],"payload":{"amount":100}}'
            }
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              if (errors.length > 0) {
                setErrors([]);
                setPartialEvents([]);
              }
            }}
          />

          {errors.length > 0 && (
            <div className={styles.errorBox} role="alert" data-testid="import-errors">
              <div className={styles.errorTitle}>
                <AlertCircle size={15} aria-hidden="true" />
                <span>
                  Import rejected ({errors.length} error
                  {errors.length === 1 ? '' : 's'}) — current workspace preserved
                </span>
              </div>
              <ul className={styles.errorList}>
                {errors.map((err, idx) => (
                  <li key={idx}>
                    <strong>Line {err.line}:</strong> {err.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className={styles.footer}>
          <button type="button" className={styles.btn} onClick={onClose}>
            Cancel (Keep current workspace)
          </button>

          {errors.length > 0 && partialEvents.length > 0 && (
            <button
              type="button"
              className={`${styles.btn} ${styles.warningBtn}`}
              onClick={handleImportPartial}
            >
              Import {partialEvents.length} valid event(s) &amp; log errors
            </button>
          )}

          <button
            type="button"
            className={`${styles.btn} ${styles.primaryBtn}`}
            onClick={handleValidateAndImport}
            disabled={rawText.trim().length === 0}
          >
            Validate &amp; Import
          </button>
        </div>
      </div>
    </div>
  );
}
