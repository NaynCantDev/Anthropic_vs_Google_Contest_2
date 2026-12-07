import { useEffect } from 'react';
import { useAppStore } from '../store/context';
import { sessionOf } from '../store/store';
import { getBrowserStorage, saveSession } from '../workspace/persistence';

/** Base interval between replay steps at 1x speed. */
export const BASE_STEP_MS = 600;

/** Drives the replay while `playing` is true. */
export function usePlayback(): void {
  const store = useAppStore();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      const { playing, speed } = store.getState();
      if (!playing) return;
      timer = setTimeout(() => {
        timer = null;
        if (!store.getState().playing) return;
        store.getState().step(1);
        schedule();
      }, BASE_STEP_MS / speed);
    };
    const unsubscribe = store.subscribe((state, prev) => {
      if (state.playing !== prev.playing || state.speed !== prev.speed) {
        if (timer) clearTimeout(timer);
        timer = null;
        schedule();
      }
    });
    schedule();
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [store]);
}

/** Saves the session to localStorage (debounced) whenever it changes. */
export function usePersistence(delay = 300): void {
  const store = useAppStore();
  useEffect(() => {
    const storage = getBrowserStorage();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let warned = false;
    const save = () => {
      timer = null;
      const ok = saveSession(storage, sessionOf(store.getState()));
      if (!ok && !warned) {
        warned = true;
        store.getState().toast('Could not save the session to local storage (quota or privacy mode)', 'warning');
      }
      if (ok) warned = false;
    };
    const unsubscribe = store.subscribe((state, prev) => {
      if (
        state.history !== prev.history ||
        state.cursor !== prev.cursor ||
        state.filters !== prev.filters ||
        state.theme !== prev.theme ||
        state.speed !== prev.speed ||
        state.selectedEventId !== prev.selectedEventId ||
        state.selectedEntityId !== prev.selectedEntityId
      ) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(save, delay);
      }
    });
    const flush = () => {
      if (timer) {
        clearTimeout(timer);
        save();
      }
    };
    window.addEventListener('beforeunload', flush);
    return () => {
      unsubscribe();
      window.removeEventListener('beforeunload', flush);
      flush();
    };
  }, [store, delay]);
}

/** Mirrors the theme onto <html data-theme> so CSS variables switch. */
export function useThemeAttribute(): void {
  const store = useAppStore();
  useEffect(() => {
    const apply = (theme: string) => {
      document.documentElement.dataset['theme'] = theme;
      document.documentElement.style.colorScheme = theme;
    };
    apply(store.getState().theme);
    return store.subscribe((state, prev) => {
      if (state.theme !== prev.theme) apply(state.theme);
    });
  }, [store]);
}
