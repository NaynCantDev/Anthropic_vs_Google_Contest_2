// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createShortcutHandler } from './useKeyboardShortcuts';

function setup() {
  const actions = { undo: vi.fn(), redo: vi.fn(), togglePlay: vi.fn(), step: vi.fn(), pause: vi.fn() };
  const handler = createShortcutHandler(actions);
  const fire = (target: Element, init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(event, 'target', { value: target });
    handler(event);
    return event;
  };
  return { actions, fire };
}

describe('keyboard shortcuts', () => {
  it('maps keys to actions on non-editable targets', () => {
    const { actions, fire } = setup();
    const div = document.createElement('div');
    expect(fire(div, { key: ' ', code: 'Space' }).defaultPrevented).toBe(true);
    fire(div, { key: 'ArrowRight' });
    fire(div, { key: 'ArrowLeft' });
    fire(div, { key: 'z', ctrlKey: true });
    fire(div, { key: 'y', ctrlKey: true });
    fire(div, { key: 'z', metaKey: true, shiftKey: true });
    fire(div, { key: 'Z', ctrlKey: true, shiftKey: true });
    expect(actions.togglePlay).toHaveBeenCalledTimes(1);
    expect(actions.step.mock.calls).toEqual([[1], [-1]]);
    expect(actions.undo).toHaveBeenCalledTimes(1);
    expect(actions.redo).toHaveBeenCalledTimes(3);
  });

  it.each(['input', 'textarea', 'select'])('ignores shortcuts while typing in <%s>', (tag) => {
    const { actions, fire } = setup();
    const el = document.createElement(tag);
    for (const init of [{ key: ' ' }, { key: 'ArrowLeft' }, { key: 'ArrowRight' }, { key: 'z', ctrlKey: true }, { key: 'y', ctrlKey: true }]) {
      expect(fire(el, init).defaultPrevented).toBe(false);
    }
    expect(Object.values(actions).every((fn) => fn.mock.calls.length === 0)).toBe(true);
  });

  it('ignores shortcuts inside contenteditable regions', () => {
    const { actions, fire } = setup();
    const host = document.createElement('div');
    host.setAttribute('contenteditable', 'true');
    const child = document.createElement('span');
    host.appendChild(child);
    document.body.appendChild(host);
    fire(child, { key: ' ' });
    fire(host, { key: 'ArrowRight' });
    expect(actions.togglePlay).not.toHaveBeenCalled();
    expect(actions.step).not.toHaveBeenCalled();
    host.remove();
  });

  it('lets buttons handle Space natively (no double toggle)', () => {
    const { actions, fire } = setup();
    const button = document.createElement('button');
    expect(fire(button, { key: ' ' }).defaultPrevented).toBe(false);
    expect(actions.togglePlay).not.toHaveBeenCalled();
    fire(button, { key: 'ArrowRight' });
    expect(actions.step).toHaveBeenCalledWith(1);
  });
});
