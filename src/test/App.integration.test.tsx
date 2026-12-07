// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { StoreProvider } from '../store/context';
import { createAppStore, type AppStore } from '../store/store';
import { DEFAULT_SESSION, loadSession, STORAGE_KEY } from '../workspace/persistence';

function renderApp(store: AppStore = createAppStore(DEFAULT_SESSION)) {
  const user = userEvent.setup();
  render(
    <StoreProvider store={store}>
      <App />
    </StoreProvider>,
  );
  return { user, store };
}

const statusText = () => within(screen.getByTestId('entity-state')).getByTestId('entity-status').textContent;
const eventDetails = () => screen.getByTestId('event-details');
const outcomeOf = (root: HTMLElement) => root.querySelector('[data-outcome]')?.getAttribute('data-outcome');

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('EventTrace Studio investigation flow', () => {
  it('load demo → diagnostic → disable → undo → redo → timeline → inspector', async () => {
    const { user, store } = renderApp();
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();

    // 1. Load the demo dataset.
    await user.click(screen.getAllByRole('button', { name: /load demo dataset/i })[0]!);
    expect(screen.getByTestId('timeline-count')).toHaveTextContent('37 events');
    const counts = screen.getByTestId('diagnostic-counts');
    const errorsBefore = Number(within(counts).getByTitle('Error').textContent!.replace(/\D/g, ''));
    expect(errorsBefore).toBeGreaterThan(0);

    // 2. Select the invalid-transition diagnostic for evt-020.
    const group = screen.getByTestId('diag-group-invalid-transition');
    const diagnostic = within(group)
      .getAllByTestId('diagnostic-item')
      .find((el) => el.textContent?.includes('evt-020'));
    expect(diagnostic).toBeDefined();
    await user.click(diagnostic!);
    expect(screen.getByTestId('event-id')).toHaveTextContent('evt-020');
    expect(outcomeOf(eventDetails())).toBe('rejected');
    expect(screen.getByTestId('event-reason')).toHaveTextContent('Order shipped before ORDER_PACKED');
    // The row is scrolled into the rendered window and marked as selected.
    const row = () => document.querySelector('[data-event-id="evt-020"]') as HTMLElement;
    expect(row()).toHaveAttribute('aria-selected', 'true');

    // 3. Disable the faulty event: diagnostics update immediately.
    await user.click(screen.getByTestId('toggle-disabled'));
    expect(outcomeOf(eventDetails())).toBe('disabled');
    expect(row()).toHaveAttribute('data-outcome', 'disabled');
    const errorsAfter = Number(within(counts).getByTitle('Error').textContent!.replace(/\D/g, ''));
    expect(errorsAfter).toBe(errorsBefore - 1);

    // 4. Undo (Ctrl+Z) restores the rejected event; 5. redo (Ctrl+Y) disables it again.
    await user.keyboard('{Control>}z{/Control}');
    expect(outcomeOf(eventDetails())).toBe('rejected');
    expect(row()).toHaveAttribute('data-outcome', 'rejected');
    await user.keyboard('{Control>}y{/Control}');
    expect(outcomeOf(eventDetails())).toBe('disabled');

    // 6. Move the timeline: replay to just after evt-021 (order-42 packed).
    const scrubber = screen.getByLabelText('Replay position') as HTMLInputElement;
    const packedIndex = store.getState().result.indexById.get('evt-021')!;
    fireEvent.change(scrubber, { target: { value: String(packedIndex + 1) } });
    expect(screen.getByTestId('cursor-position')).toHaveTextContent(`${packedIndex + 1} / 37`);

    // 7. The inspector shows order-42 at that point in time.
    expect(screen.getByLabelText('Entity', { selector: '#inspect-entity' })).toHaveValue('order-42');
    expect(statusText()).toBe('packed');
    expect(screen.getByTestId('event-id')).toHaveTextContent('evt-021');
    const changedRows = within(screen.getByTestId('state-diff'))
      .getAllByRole('row')
      .filter((r) => r.hasAttribute('data-changed'));
    expect(changedRows.map((r) => r.querySelector('th')!.textContent)).toContain('changed: status');

    // Stepping with the keyboard keeps the inspector consistent.
    await user.keyboard('{ArrowLeft}');
    expect(statusText()).toBe('payment_authorized');
    await user.keyboard('{ArrowRight}');
    expect(statusText()).toBe('packed');

    // Jumping to the end shows the final state (the disabled shipment is not applied,
    // the later valid shipment evt-023 is).
    fireEvent.change(scrubber, { target: { value: '37' } });
    await user.selectOptions(screen.getByLabelText('Entity', { selector: '#inspect-entity' }), 'order-42');
    expect(statusText()).toBe('shipped');
  });

  it('filters never move the cursor or change state', async () => {
    const { user, store } = renderApp();
    await user.click(screen.getAllByRole('button', { name: /load demo dataset/i })[0]!);
    fireEvent.change(screen.getByLabelText('Replay position'), { target: { value: '20' } });
    const before = store.getState();
    await user.selectOptions(screen.getByLabelText('Entity', { selector: '#filter-entity' }), 'order-58');
    await user.type(screen.getByLabelText('Search events'), 'NOTE');
    const after = store.getState();
    expect(after.cursor).toBe(20);
    expect(after.result).toBe(before.result);
    expect(screen.getByTestId('timeline-count')).toHaveTextContent(/of 37 events/);
    const rows = screen.getAllByTestId('timeline-row');
    expect(rows.every((r) => r.textContent!.includes('order-58'))).toBe(true);
  });

  it('keeps the workspace when an import fails and reports the line', async () => {
    const { user, store } = renderApp();
    await user.click(screen.getAllByRole('button', { name: /load demo dataset/i })[0]!);
    const before = store.getState().history.present.state;
    const file = new File(['[\n  {"id": "x1",\n  oops\n]'], 'broken.json', { type: 'application/json' });
    await user.upload(screen.getByTestId('file-input'), file);
    expect(await screen.findByTestId('import-error')).toHaveTextContent(/line 3/);
    expect(store.getState().history.present.state).toBe(before);
    expect(screen.getByTestId('timeline-count')).toHaveTextContent('37 events');
  });

  it('persists the session and restores it after a reload', async () => {
    const { user, store } = renderApp();
    await user.click(screen.getAllByRole('button', { name: /load demo dataset/i })[0]!);
    store.getState().toggleDisabled('evt-020');
    store.getState().setCursor(12);
    store.getState().setTheme('light');
    // Persistence is debounced; wait for the write.
    await new Promise((r) => setTimeout(r, 400));
    expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull();
    cleanup();

    const { session, warning } = loadSession(localStorage);
    expect(warning).toBeNull();
    const restored = renderApp(createAppStore(session)).store;
    expect(screen.getByTestId('cursor-position')).toHaveTextContent('12 / 37');
    expect(restored.getState().result.eventById.get('evt-020')!.disabled).toBe(true);
    expect(screen.getByTestId('workspace-name')).toHaveTextContent('1 edit');
    expect(document.documentElement.dataset['theme']).toBe('light');
  });

  it('recovers from corrupted localStorage without a blank screen', () => {
    localStorage.setItem(STORAGE_KEY, '{"schemaVersion":1,"workspace":{"source":{"kind":"imp');
    const { session, warning } = loadSession(localStorage);
    expect(warning).toMatch(/corrupted/);
    renderApp(createAppStore(session));
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();
  });
});
