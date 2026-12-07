import { expect, test } from '@playwright/test';

test('EventTrace Studio end-to-end forensics workflow, persistence, 5k benchmark, and 768px layout', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  await page.goto('/');

  // 1. Load demo dataset
  await page
    .getByRole('toolbar')
    .getByRole('button', { name: /Load demo dataset/i })
    .click();
  await expect(page.getByTestId('replay-cursor-readout')).toContainText(
    '39 / 39'
  );

  // 2. Click invalid_transition diagnostic for evt-026
  const diagnosticsPanel = page.getByLabel('Diagnostics panel');
  await diagnosticsPanel.getByRole('button', { name: /evt-026/i }).first().click();
  await expect(page.getByTestId('selected-event-transition')).toContainText(
    'evt-026'
  );

  // 3. Disable faulty event
  await page.getByTestId('editor-toggle-disable').click();
  await expect(page.getByTestId('selected-event-transition')).toContainText(
    'skipped_disabled'
  );

  // 4. Undo & Redo
  await page.getByRole('button', { name: /^Undo$/i }).click();
  await expect(page.getByTestId('selected-event-transition')).toContainText(
    'invalid_transition'
  );

  await page.getByRole('button', { name: /^Redo$/i }).click();
  await expect(page.getByTestId('selected-event-transition')).toContainText(
    'skipped_disabled'
  );

  // 5. Scrub timeline and verify State Inspector updates
  const scrubber = page.getByLabel('Timeline scrubber');
  await scrubber.fill('0');
  await scrubber.dispatchEvent('change');
  await expect(page.getByTestId('replay-cursor-readout')).toContainText(
    '1 / 39'
  );
  await expect(page.getByTestId('cursor-entity-status')).toContainText(
    'created'
  );

  // 6. Reload page and verify localStorage persistence restores dataset, edits, and cursor
  await page.waitForTimeout(250);
  await page.reload();
  await expect(page.getByTestId('replay-cursor-readout')).toContainText(
    '1 / 39'
  );
  await expect(page.getByTestId('cursor-entity-status')).toContainText(
    'created'
  );

  // 7. Generate 5,000 events and verify virtualized list renders and filters smoothly
  await page.getByRole('button', { name: /Generate 5,000/i }).click();
  await expect(page.getByTestId('replay-cursor-readout')).toContainText(
    /\/ (49\d\d|5000)/,
    { timeout: 10_000 }
  );
  await page.getByLabel('Keyword').fill('order-0001');
  await expect(page.getByTestId('timeline-scroll-container')).toContainText(
    'order-0001'
  );

  // 8. Verify responsive layout at 768px width has no horizontal overflow
  await page.setViewportSize({ width: 768, height: 900 });
  const scrollWidth = await page.evaluate(
    () => document.documentElement.scrollWidth
  );
  expect(scrollWidth).toBeLessThanOrEqual(768);

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
