import '@testing-library/jest-dom/vitest';

/**
 * Node >= 25 ships its own experimental `localStorage` global, which is
 * undefined unless `--localstorage-file` is passed and shadows jsdom's
 * implementation. In jsdom test files, point the globals back at jsdom's
 * Web Storage so the app sees a real browser-like localStorage.
 */
const jsdomWindow = (globalThis as { jsdom?: { window: Window } }).jsdom?.window;
if (jsdomWindow) {
  for (const key of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(globalThis, key, { configurable: true, get: () => jsdomWindow[key] });
  }
}
