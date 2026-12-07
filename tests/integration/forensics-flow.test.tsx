import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../src/App';

describe('EventTrace Studio integration forensics flow', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('completes Load demo -> diagnostic -> disable -> undo -> redo -> scrub timeline -> inspect state', async () => {
    const user = userEvent.setup();
    render(<App />);

    // 1. Load demo dataset
    await user.click(
      screen.getAllByRole('button', { name: /Load demo dataset/i })[0]!
    );
    expect(screen.getByTestId('replay-cursor-readout')).toHaveTextContent(
      '39 / 39'
    );

    // 2. Click an invalid_transition diagnostic for evt-026
    const diagSection = screen.getByLabelText('Diagnostics panel');
    const evt26Diag = within(diagSection)
      .getAllByRole('button')
      .find((btn) => btn.textContent?.includes('evt-026'));
    expect(evt26Diag).toBeDefined();
    await user.click(evt26Diag!);

    expect(screen.getByTestId('selected-event-transition')).toHaveTextContent(
      'evt-026'
    );
    expect(screen.getByTestId('selected-event-transition')).toHaveTextContent(
      'Event NOT applied'
    );

    // 3. Disable faulty event via editor panel
    await user.click(screen.getByTestId('editor-toggle-disable'));
    expect(screen.getByTestId('selected-event-transition')).toHaveTextContent(
      'skipped_disabled'
    );
    // Error count dropped because invalid_transition diagnostic on evt-026 resolved
    const afterDisableErrors = within(diagSection)
      .getAllByRole('button')
      .filter(
        (btn) =>
          btn.textContent?.includes('evt-026') &&
          btn.textContent?.includes('Invalid state transition')
      );
    expect(afterDisableErrors).toHaveLength(0);

    // 4. Undo restores the invalid transition error
    await user.click(screen.getByRole('button', { name: /^Undo$/i }));
    const afterUndoErrors = within(diagSection)
      .getAllByRole('button')
      .filter(
        (btn) =>
          btn.textContent?.includes('evt-026') &&
          btn.textContent?.includes('Invalid state transition')
      );
    expect(afterUndoErrors.length).toBeGreaterThan(0);

    // 5. Redo disables evt-026 again
    await user.click(screen.getByRole('button', { name: /^Redo$/i }));
    expect(screen.getByTestId('selected-event-transition')).toHaveTextContent(
      'skipped_disabled'
    );

    // 6. Change timeline cursor via scrubber to step 0 (evt-001) and verify Entity State Inspector
    const scrubber = screen.getByLabelText('Timeline scrubber');
    fireEvent.change(scrubber, { target: { value: '0' } });

    expect(
      await screen.findByTestId('timeline-row-evt-001')
    ).toBeInTheDocument();
    expect(screen.getByTestId('replay-cursor-readout')).toHaveTextContent(
      '1 / 39'
    );
    expect(screen.getByTestId('cursor-entity-status')).toHaveTextContent(
      'created'
    );

    // Step forward twice (evt-002 NOTE_ADDED, evt-003 PAYMENT_AUTHORIZED)
    await user.click(screen.getByRole('button', { name: /Step forward/i }));
    await user.click(screen.getByRole('button', { name: /Step forward/i }));
    expect(screen.getByTestId('replay-cursor-readout')).toHaveTextContent(
      '3 / 39'
    );
    expect(screen.getByTestId('cursor-entity-status')).toHaveTextContent(
      'payment_authorized'
    );
  });

  it('keeps cursor & entity state exact when active step is hidden by filters, and guards shortcuts in inputs', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getAllByRole('button', { name: /Load demo dataset/i })[0]!);

    // Set cursor to index 0 (order-101)
    const scrubber = screen.getByLabelText('Timeline scrubber');
    fireEvent.change(scrubber, { target: { value: '0' } });

    // Filter to order-106 -> hides step #1 (order-101)
    await user.selectOptions(screen.getByLabelText('Entity'), 'order-106');
    expect(screen.getByRole('status')).toHaveTextContent(
      'is hidden by active filters'
    );

    // Step forward while filtered -> cursor must advance to #2
    await user.click(screen.getByRole('button', { name: /Step forward/i }));
    expect(screen.getByTestId('replay-cursor-readout')).toHaveTextContent(
      '2 / 39'
    );

    // Focus search input and press Space / ArrowLeft / ArrowRight -> cursor must NOT change
    const searchInput = screen.getByLabelText('Keyword');
    await user.click(searchInput);
    await user.keyboard(' {ArrowLeft}{ArrowRight}');
    expect(screen.getByTestId('replay-cursor-readout')).toHaveTextContent(
      '2 / 39'
    );
  });

  it('preserves existing workspace when import fails and reports line numbers', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getAllByRole('button', { name: /Load demo dataset/i })[0]!);
    await user.click(screen.getByRole('button', { name: /^Import$/i }));

    const textarea = screen.getByLabelText('Event log payload');
    await user.click(textarea);
    fireEvent.change(textarea, {
      target: {
        value:
          '{"id":"ok-1","entityId":"o1","type":"ORDER_CREATED","timestamp":"2026-01-15T10:00:00.000Z"}\n{bad-json-line',
      },
    });
    await user.click(screen.getByRole('button', { name: /Validate & Import/i }));

    const errorBox = screen.getByTestId('import-errors');
    expect(errorBox).toHaveTextContent('Line 2:');

    await user.click(
      screen.getByRole('button', { name: /Cancel \(Keep current workspace\)/i })
    );
    expect(screen.getByTestId('replay-cursor-readout')).toHaveTextContent(
      '39 / 39'
    );
  });
});
