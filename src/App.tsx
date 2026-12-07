import { useMemo, useState } from 'react';
import { AppHeader } from './components/AppHeader';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { EntityStateInspector } from './components/EntityStateInspector';
import { EventEditorPanel } from './components/EventEditorPanel';
import { FilterBar } from './components/FilterBar';
import { ImportModal } from './components/ImportModal';
import { ReplayControls } from './components/ReplayControls';
import { TimelineExplorer } from './components/TimelineExplorer';
import { ToastContainer } from './components/ToastContainer';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useWorkspace } from './state/useWorkspace';
import styles from './App.module.css';

export function App() {
  const workspace = useWorkspace();
  const [isImportOpen, setIsImportOpen] = useState(false);

  const selectedStep = useMemo(() => {
    if (!workspace.state.selectedEventId) {
      return null;
    }
    const idx = workspace.engineResult.stepIndexByEventId.get(
      workspace.state.selectedEventId
    );
    if (idx === undefined) {
      return null;
    }
    return workspace.engineResult.timeline[idx] ?? null;
  }, [workspace.state.selectedEventId, workspace.engineResult]);

  const knownEventIds = useMemo(
    () => workspace.engineResult.timeline.map((step) => step.event.id),
    [workspace.engineResult.timeline]
  );

  useKeyboardShortcuts({
    onUndo: workspace.undo,
    onRedo: workspace.redo,
    onTogglePlay: workspace.togglePlaying,
    onStepBackward: workspace.stepBackward,
    onStepForward: workspace.stepForward,
    disabled: isImportOpen,
  });

  return (
    <div className={styles.shell}>
      <AppHeader
        datasetName={workspace.datasetName}
        summary={workspace.engineResult.summary}
        theme={workspace.state.theme}
        canUndo={workspace.canUndo}
        canRedo={workspace.canRedo}
        hasAnyEdits={workspace.hasAnyEdits}
        isProcessing={workspace.isProcessing}
        onLoadDemo={workspace.loadDemo}
        onOpenImport={() => setIsImportOpen(true)}
        onGenerate5k={workspace.generate5k}
        onExport={workspace.exportReportJson}
        onUndo={workspace.undo}
        onRedo={workspace.redo}
        onResetWorkspace={workspace.resetWorkspace}
        onToggleTheme={workspace.toggleTheme}
      />

      {workspace.isProcessing && (
        <div className={styles.processingBanner} role="status" aria-live="polite">
          <span className={styles.spinner} aria-hidden="true" />
          <span>Processing event stream and rebuilding dependency graph...</span>
        </div>
      )}

      <main className={styles.workbench}>
        <aside className={styles.leftRail} aria-label="Filters and diagnostics">
          <FilterBar
            filters={workspace.state.filters}
            entityIds={workspace.engineResult.entityIds}
            visibleCount={workspace.filteredTimeline.length}
            totalCount={workspace.engineResult.timeline.length}
            onChange={workspace.setFilters}
            onClear={workspace.clearFilters}
          />
          <DiagnosticsPanel
            diagnostics={workspace.engineResult.diagnostics}
            summary={workspace.engineResult.summary}
            selectedEventId={workspace.state.selectedEventId}
            onSelectDiagnostic={workspace.jumpToDiagnostic}
          />
        </aside>

        <section className={styles.centerStage}>
          <TimelineExplorer
            timeline={workspace.filteredTimeline}
            totalTimelineCount={workspace.engineResult.timeline.length}
            cursor={workspace.state.cursor}
            activeCursorStep={workspace.activeCursorStep}
            isActiveCursorHiddenByFilter={workspace.isActiveCursorHiddenByFilter}
            selectedEventId={workspace.state.selectedEventId}
            scrollRequestToken={workspace.state.scrollRequestToken}
            onSelectEvent={workspace.selectEvent}
            onToggleDisable={workspace.toggleDisableEvent}
            onReorderEvent={workspace.reorderEvent}
            onClearFilters={workspace.clearFilters}
            onLoadDemo={workspace.loadDemo}
            onOpenImport={() => setIsImportOpen(true)}
          />
        </section>

        <aside className={styles.rightRail} aria-label="Inspector and event editor">
          <EventEditorPanel
            step={selectedStep}
            totalSteps={workspace.engineResult.timeline.length}
            knownEventIds={knownEventIds}
            onToggleDisable={workspace.toggleDisableEvent}
            onEditTimestamp={workspace.editTimestamp}
            onEditDependsOn={workspace.editDependsOn}
            onReorderEvent={workspace.reorderEvent}
            onResetEventOverrides={workspace.resetEventOverrides}
          />
          <EntityStateInspector
            engineResult={workspace.engineResult}
            cursor={workspace.state.cursor}
            selectedEntityId={workspace.state.selectedEntityId}
            selectedStep={selectedStep}
            onSelectEntity={workspace.selectEntity}
          />
        </aside>
      </main>

      <ReplayControls
        cursor={workspace.state.cursor}
        totalSteps={workspace.engineResult.timeline.length}
        isPlaying={workspace.state.isPlaying}
        speed={workspace.state.speed}
        activeStep={workspace.activeCursorStep}
        onResetCursor={workspace.resetCursor}
        onStepBackward={workspace.stepBackward}
        onTogglePlaying={workspace.togglePlaying}
        onStepForward={workspace.stepForward}
        onSetCursor={workspace.setCursor}
        onSetSpeed={workspace.setSpeed}
      />

      <ImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onImport={workspace.loadImported}
      />

      <ToastContainer
        toasts={workspace.toasts}
        onDismiss={workspace.dismissToast}
      />
    </div>
  );
}
