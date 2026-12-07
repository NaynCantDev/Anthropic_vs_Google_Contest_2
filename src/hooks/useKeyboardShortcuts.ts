import { useEffect } from 'react';

interface ShortcutHandlers {
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onTogglePlay: () => void;
  readonly onStepBackward: () => void;
  readonly onStepForward: () => void;
  readonly disabled?: boolean;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  return target.closest('[contenteditable="true"], [contenteditable=""]') !== null;
}

function isInteractiveButtonOrLink(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName.toLowerCase();
  return tag === 'button' || tag === 'a';
}

export function useKeyboardShortcuts(handlers: ShortcutHandlers): void {
  useEffect(() => {
    if (handlers.disabled) {
      return undefined;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableElement(event.target) || isEditableElement(document.activeElement)) {
        return;
      }

      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (mod && !event.altKey) {
        if (key === 'z' && !event.shiftKey) {
          event.preventDefault();
          handlers.onUndo();
          return;
        }
        if (key === 'y' || (key === 'z' && event.shiftKey)) {
          event.preventDefault();
          handlers.onRedo();
          return;
        }
      }

      if (mod || event.altKey) {
        return;
      }

      if (event.code === 'Space' || event.key === ' ') {
        // Keep native Space activation working when user intentionally focused a button/link.
        if (isInteractiveButtonOrLink(event.target)) {
          return;
        }
        event.preventDefault();
        handlers.onTogglePlay();
        return;
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handlers.onStepBackward();
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        handlers.onStepForward();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handlers]);
}
