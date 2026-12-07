import { useApp, useActions } from './store/context';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { usePersistence, usePlayback, useThemeAttribute } from './hooks/useSessionEffects';
import { useCommands } from './hooks/useCommands';
import { Header } from './components/Header';
import { DiagnosticsPanel, FiltersPanel } from './components/Sidebar';
import { Timeline } from './components/Timeline';
import { Inspector } from './components/Inspector';
import { ReplayBar } from './components/ReplayBar';
import { EmptyState, ImportErrorBanner, Toasts } from './components/Feedback';
import styles from './App.module.css';

export function App() {
  const actions = useActions();
  const hasContent = useApp((s) => s.result.events.length > 0 || s.result.diagnostics.length > 0);
  const { openImport, generate, fileInput } = useCommands();

  useKeyboardShortcuts(actions);
  usePlayback();
  usePersistence();
  useThemeAttribute();

  return (
    <div className={styles.app}>
      <a href="#timeline-title" className={styles.skip}>
        Skip to timeline
      </a>
      <Header onImport={openImport} onGenerate={generate} />
      {fileInput}
      <ImportErrorBanner />
      <main className={styles.workbench}>
        {hasContent ? (
          <>
            <div className={styles.sidebar}>
              <FiltersPanel />
              <DiagnosticsPanel />
            </div>
            <div className={styles.center}>
              <Timeline />
            </div>
            <Inspector />
          </>
        ) : (
          <EmptyState onImport={openImport} onGenerate={generate} />
        )}
      </main>
      <ReplayBar />
      <Toasts />
    </div>
  );
}
