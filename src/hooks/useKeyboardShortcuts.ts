import { useEffect } from 'react';
import type { AppActions } from '../store/store';

/** True when keyboard input is meant for a text field / control, not the app. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return true;
  return target.closest('[contenteditable=""], [contenteditable="true"]') !== null;
}

/** Elements that already react to Space natively (avoid double activation). */
function activatesOnSpace(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.closest('button, a[href], summary, [role="button"], [role="checkbox"], [role="switch"], [role="option"]') !== null;
}

type ShortcutActions = Pick<AppActions, 'undo' | 'redo' | 'togglePlay' | 'step' | 'pause'>;

/**
 * Builds the keydown handler. Exported separately so it can be unit tested
 * without rendering the app.
 */
export function createShortcutHandler(actions: ShortcutActions) {
  return (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (isEditableTarget(event.target)) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if (mod && !event.altKey) {
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        actions.undo();
      } else if ((key === 'y' && event.ctrlKey) || (key === 'z' && event.shiftKey)) {
        event.preventDefault();
        actions.redo();
      }
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;

    if (event.key === ' ' || event.code === 'Space') {
      if (activatesOnSpace(event.target)) return;
      event.preventDefault();
      actions.togglePlay();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      actions.pause();
      actions.step(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      actions.pause();
      actions.step(-1);
    }
  };
}

export function useKeyboardShortcuts(actions: ShortcutActions): void {
  useEffect(() => {
    const handler = createShortcutHandler(actions);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [actions]);
}
