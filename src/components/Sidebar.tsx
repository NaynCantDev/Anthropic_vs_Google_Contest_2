import { memo, useMemo, useState } from 'react';
import { ChevronRight, Filter, ListChecks, Search, X } from 'lucide-react';
import { EVENT_TYPES, type Diagnostic, type DiagnosticCode, type Severity } from '../domain/types';
import { useActions, useApp } from '../store/context';
import { isFilterActive } from '../workspace/filters';
import { Button, cx, SeverityBadge, SeverityIcon } from './common';
import ui from './ui.module.css';
import styles from './Sidebar.module.css';

export function FiltersPanel() {
  const filters = useApp((s) => s.filters);
  const entityIds = useApp((s) => s.result.entityIds);
  const actions = useActions();
  const active = isFilterActive(filters);

  return (
    <section className={cx(ui.panel, styles.section)} aria-labelledby="filters-title">
      <div className={ui.panelHeader}>
        <h2 id="filters-title">
          <Filter size={13} aria-hidden="true" /> Filters
        </h2>
        {active && (
          <Button variant="ghost" className={styles.clear} onClick={actions.clearFilters}>
            <X size={13} aria-hidden="true" /> Clear
          </Button>
        )}
      </div>
      <div className={styles.filters}>
        <div className={styles.search}>
          <Search size={14} aria-hidden="true" className={styles.searchIcon} />
          <label htmlFor="filter-query" className="visually-hidden">
            Search events
          </label>
          <input
            id="filter-query"
            className={cx(ui.input, styles.searchInput)}
            placeholder="Search id, entity, payload…"
            value={filters.query}
            onChange={(e) => actions.setFilters({ query: e.target.value })}
          />
        </div>
        <div>
          <label className={ui.label} htmlFor="filter-entity">
            Entity
          </label>
          <select
            id="filter-entity"
            className={ui.select}
            value={filters.entityId}
            onChange={(e) => actions.setFilters({ entityId: e.target.value })}
          >
            <option value="">All entities ({entityIds.length})</option>
            {/* Native select stays responsive with thousands of options. */}
            {entityIds.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
            {filters.entityId && !entityIds.includes(filters.entityId) && <option value={filters.entityId}>{filters.entityId} (absent)</option>}
          </select>
        </div>
        <div className={styles.row}>
          <div>
            <label className={ui.label} htmlFor="filter-type">
              Event type
            </label>
            <select
              id="filter-type"
              className={ui.select}
              value={filters.type}
              onChange={(e) => actions.setFilters({ type: e.target.value as (typeof EVENT_TYPES)[number] | '' })}
            >
              <option value="">All types</option>
              {EVENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={ui.label} htmlFor="filter-severity">
              Severity
            </label>
            <select
              id="filter-severity"
              className={ui.select}
              value={filters.severity}
              onChange={(e) => actions.setFilters({ severity: e.target.value as Severity | '' })}
            >
              <option value="">Any</option>
              <option value="error">Error</option>
              <option value="warning">Warning</option>
              <option value="info">Info</option>
            </select>
          </div>
        </div>
      </div>
    </section>
  );
}

const GROUPS: { code: DiagnosticCode; title: string }[] = [
  { code: 'parse-error', title: 'Parse error' },
  { code: 'duplicate-id', title: 'Duplicate ID' },
  { code: 'missing-dependency', title: 'Missing dependency' },
  { code: 'dependency-cycle', title: 'Dependency cycle' },
  { code: 'invalid-transition', title: 'Invalid transition' },
  { code: 'unsatisfied-dependency', title: 'Unsatisfied dependency' },
  { code: 'out-of-order', title: 'Out-of-order arrival' },
];

const PAGE = 60;

export function DiagnosticsPanel() {
  const diagnostics = useApp((s) => s.result.diagnostics);
  const counts = useApp((s) => s.result.counts);
  const selectedEventId = useApp((s) => s.selectedEventId);
  const hasEvents = useApp((s) => s.result.events.length > 0 || s.result.diagnostics.length > 0);

  const grouped = useMemo(() => {
    const map = new Map<DiagnosticCode, Diagnostic[]>();
    for (const d of diagnostics) {
      if (!map.has(d.code)) map.set(d.code, []);
      map.get(d.code)!.push(d);
    }
    return map;
  }, [diagnostics]);

  return (
    <section className={cx(ui.panel, styles.section, styles.diagnostics)} aria-labelledby="diagnostics-title">
      <div className={ui.panelHeader}>
        <h2 id="diagnostics-title">
          <ListChecks size={13} aria-hidden="true" /> Diagnostics
        </h2>
      </div>
      <div className={styles.counts} data-testid="diagnostic-counts" aria-label="Diagnostic totals">
        <SeverityBadge severity="error" count={counts.error} />
        <SeverityBadge severity="warning" count={counts.warning} />
        <SeverityBadge severity="info" count={counts.info} />
      </div>
      <div className={styles.groups}>
        {!hasEvents && <p className={styles.empty}>Load a dataset to see diagnostics.</p>}
        {hasEvents && diagnostics.length === 0 && <p className={styles.empty}>No problems detected. The stream is clean.</p>}
        {GROUPS.map(({ code, title }) => {
          const items = grouped.get(code);
          if (!items?.length) return null;
          return <DiagnosticGroup key={code} code={code} title={title} items={items} selectedEventId={selectedEventId} />;
        })}
      </div>
    </section>
  );
}

const DiagnosticGroup = memo(function DiagnosticGroup({
  code,
  title,
  items,
  selectedEventId,
}: {
  code: DiagnosticCode;
  title: string;
  items: Diagnostic[];
  selectedEventId: string | null;
}) {
  const actions = useActions();
  const [open, setOpen] = useState(code !== 'out-of-order' || items.length <= 12);
  const [limit, setLimit] = useState(PAGE);
  const severity = items[0]!.severity;
  const listId = `diag-group-${code}`;

  return (
    <div className={styles.group} data-testid={`diag-group-${code}`}>
      <button
        type="button"
        className={styles.groupHeader}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
      >
        <ChevronRight size={14} aria-hidden="true" className={cx(styles.chevron, open && styles.chevronOpen)} />
        <SeverityIcon severity={severity} />
        <span className={styles.groupTitle}>{title}</span>
        <span className={styles.groupCount}>{items.length}</span>
      </button>
      {open && (
        <ul id={listId} className={styles.items}>
          {items.slice(0, limit).map((d) => (
            <li key={d.key}>
              {d.eventId ? (
                <button
                  type="button"
                  className={cx(styles.item, d.eventId === selectedEventId && styles.itemSelected)}
                  onClick={() => actions.revealEvent(d.eventId!)}
                  title={`${d.message} — click to select ${d.eventId}`}
                  data-testid="diagnostic-item"
                >
                  <SeverityIcon severity={d.severity} size={13} />
                  <span className={styles.itemText}>{d.message}</span>
                </button>
              ) : (
                <div className={cx(styles.item, styles.itemStatic)} data-testid="diagnostic-item">
                  <SeverityIcon severity={d.severity} size={13} />
                  <span className={styles.itemText}>{d.message}</span>
                </div>
              )}
            </li>
          ))}
          {items.length > limit && (
            <li>
              <Button variant="ghost" className={styles.more} onClick={() => setLimit((l) => l + PAGE * 4)}>
                Show more ({items.length - limit} remaining)
              </Button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
});
