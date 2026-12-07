import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/Feedback';
import { StoreProvider } from './store/context';
import { createAppStore } from './store/store';
import { getBrowserStorage, loadSession, STORAGE_KEY } from './workspace/persistence';
import './styles/global.css';

const storage = getBrowserStorage();
const { session, warning } = loadSession(storage);
const store = createAppStore(session);
document.documentElement.dataset['theme'] = session.theme;
if (warning) store.getState().toast(warning, 'warning');

function resetSavedSession() {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    // Storage may be unavailable; reloading still gives a clean in-memory session.
  }
  window.location.reload();
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary onReset={resetSavedSession}>
      <StoreProvider store={store}>
        <App />
      </StoreProvider>
    </ErrorBoundary>
  </StrictMode>,
);
