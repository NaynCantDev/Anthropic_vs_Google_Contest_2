import { Filter, Search, X } from 'lucide-react';
import {
  EVENT_TYPES,
  type EventType,
  type FilterSeverityOption,
  type FilterState,
} from '../domain/types';
import styles from './FilterBar.module.css';

interface FilterBarProps {
  readonly filters: FilterState;
  readonly entityIds: readonly string[];
  readonly visibleCount: number;
  readonly totalCount: number;
  readonly onChange: (patch: Partial<FilterState>) => void;
  readonly onClear: () => void;
}

export function FilterBar({
  filters,
  entityIds,
  visibleCount,
  totalCount,
  onChange,
  onClear,
}: FilterBarProps) {
  const hasActiveFilter =
    filters.entityId !== 'all' ||
    filters.eventType !== 'all' ||
    filters.severity !== 'all' ||
    filters.keyword.trim() !== '';

  return (
    <section className={styles.panel} aria-label="Timeline filters">
      <div className={styles.headerRow}>
        <h2 className={styles.heading}>
          <Filter size={13} aria-hidden="true" />
          <span>Filters</span>
        </h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span className={`${styles.countBadge} tabular`}>
            {visibleCount.toLocaleString()} / {totalCount.toLocaleString()}
          </span>
          {hasActiveFilter && (
            <button
              type="button"
              className={styles.clearBtn}
              onClick={onClear}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <div className={styles.fieldGrid}>
        <div className={`${styles.field} ${styles.fullWidth}`}>
          <label htmlFor="filter-keyword" className={styles.label}>
            Keyword
          </label>
          <div className={styles.inputWrap}>
            <Search size={13} className={styles.searchIcon} aria-hidden="true" />
            <input
              id="filter-keyword"
              type="text"
              className={`${styles.input} ${styles.searchInput}`}
              placeholder="Search id, entity, payload, reason..."
              value={filters.keyword}
              onChange={(e) => onChange({ keyword: e.target.value })}
            />
            {filters.keyword.length > 0 && (
              <button
                type="button"
                className={styles.clearSearch}
                onClick={() => onChange({ keyword: '' })}
                aria-label="Clear search keyword"
              >
                <X size={12} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className={styles.field}>
          <label htmlFor="filter-entity" className={styles.label}>
            Entity
          </label>
          <select
            id="filter-entity"
            className={styles.select}
            value={filters.entityId}
            onChange={(e) => onChange({ entityId: e.target.value })}
          >
            <option value="all">All entities ({entityIds.length})</option>
            {entityIds.map((entityId) => (
              <option key={entityId} value={entityId}>
                {entityId}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.field}>
          <label htmlFor="filter-type" className={styles.label}>
            Event type
          </label>
          <select
            id="filter-type"
            className={styles.select}
            value={filters.eventType}
            onChange={(e) =>
              onChange({ eventType: e.target.value as 'all' | EventType })
            }
          >
            <option value="all">All types</option>
            {EVENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>

        <div className={`${styles.field} ${styles.fullWidth}`}>
          <label htmlFor="filter-severity" className={styles.label}>
            Severity / outcome
          </label>
          <select
            id="filter-severity"
            className={styles.select}
            value={filters.severity}
            onChange={(e) =>
              onChange({ severity: e.target.value as FilterSeverityOption })
            }
          >
            <option value="all">All severities</option>
            <option value="error">Errors only</option>
            <option value="warning">Warnings only</option>
            <option value="info">Info notices</option>
            <option value="applied">Applied events only</option>
          </select>
        </div>
      </div>
    </section>
  );
}
