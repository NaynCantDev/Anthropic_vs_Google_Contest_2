import { expect, test, type Page } from '@playwright/test';

const errors: string[] = [];

test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test.afterEach(() => {
  expect(errors, 'no console errors during the normal flow').toEqual([]);
});

const outcome = (page: Page) => page.getByTestId('event-details').locator('[data-outcome]').first();
const status = (page: Page) => page.getByTestId('entity-state').getByTestId('entity-status');
const errorCount = async (page: Page) =>
  Number((await page.getByTestId('diagnostic-counts').getByTitle('Error').textContent())!.replace(/\D/g, ''));

test('load demo → diagnostic → disable → undo → redo → timeline → inspector', async ({ page }) => {
  await page.getByTestId('empty-state').getByRole('button', { name: 'Load demo dataset' }).click();
  await expect(page.getByTestId('timeline-count')).toHaveText('37 events');
  const errorsBefore = await errorCount(page);

  // Click the invalid-transition diagnostic of evt-020.
  await page.getByTestId('diag-group-invalid-transition').getByTestId('diagnostic-item').filter({ hasText: 'evt-020' }).click();
  await expect(page.getByTestId('event-id')).toHaveText('evt-020');
  await expect(outcome(page)).toHaveAttribute('data-outcome', 'rejected');
  const row = page.locator('[data-event-id="evt-020"]');
  await expect(row).toBeInViewport();
  await expect(row).toHaveAttribute('aria-selected', 'true');

  // Disable it.
  await page.getByTestId('toggle-disabled').click();
  await expect(outcome(page)).toHaveAttribute('data-outcome', 'disabled');
  await expect.poll(() => errorCount(page)).toBe(errorsBefore - 1);

  // Undo / redo with keyboard shortcuts (focus moved off the button first).
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+z');
  await expect(outcome(page)).toHaveAttribute('data-outcome', 'rejected');
  await expect.poll(() => errorCount(page)).toBe(errorsBefore);
  await page.keyboard.press('Control+y');
  await expect(outcome(page)).toHaveAttribute('data-outcome', 'disabled');

  // Change the timeline: select evt-021 and replay to it.
  await page.locator('[data-event-id="evt-021"]').click();
  await page.getByRole('button', { name: 'Replay to here' }).click();
  await expect(status(page)).toHaveText('packed');
  await expect(page.locator('#inspect-entity')).toHaveValue('order-42');
  await expect(page.locator('[data-event-id="evt-021"]')).toHaveAttribute('aria-current', 'step');

  // Keyboard stepping updates the inspector consistently.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ArrowLeft');
  await expect(status(page)).toHaveText('payment_authorized');
  await page.keyboard.press('ArrowRight');
  await expect(status(page)).toHaveText('packed');

  // Typing in a field must not drive the timeline.
  const position = await page.getByTestId('cursor-position').textContent();
  await page.getByLabel('Search events').fill('');
  await page.getByLabel('Search events').press('ArrowLeft');
  await page.getByLabel('Search events').press('Space');
  await expect(page.getByTestId('cursor-position')).toHaveText(position!);
  await page.getByLabel('Search events').fill('');

  // Reload: the session (edit, cursor) is restored from localStorage.
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByTestId('cursor-position')).toHaveText(position!);
  await expect(page.locator('[data-event-id="evt-020"]')).toHaveAttribute('data-outcome', 'disabled');
});

test('playback runs and filters do not affect the replay', async ({ page }) => {
  await page.getByTestId('empty-state').getByRole('button', { name: 'Load demo dataset' }).click();
  await page.locator('#replay-speed').selectOption('4');
  await page.getByTestId('play-toggle').click();
  await expect.poll(async () => Number((await page.getByTestId('cursor-position').textContent())!.split('/')[0])).toBeGreaterThan(3);
  await page.getByTestId('play-toggle').click();
  const position = await page.getByTestId('cursor-position').textContent();

  await page.locator('#filter-entity').selectOption('order-23');
  await expect(page.getByTestId('timeline-count')).toContainText('of 37 events');
  await expect(page.getByTestId('cursor-position')).toHaveText(position!);
});

test('generates and navigates 5,000 events responsively', async ({ page }) => {
  await page.getByTestId('empty-state').getByRole('button', { name: 'Generate 5,000 events' }).click();
  // Duplicate ids are dropped, so the unique count is slightly below 5,000.
  await expect(page.getByTestId('timeline-count')).toHaveText(/^4,9\d\d events$/, { timeout: 15_000 });
  // Only a window of rows is mounted.
  expect(await page.getByTestId('timeline-row').count()).toBeLessThan(120);

  const started = Date.now();
  await page.locator('#replay-scrubber').fill('2500');
  await expect(page.getByTestId('cursor-position')).toContainText('2,500 /');
  await page.getByLabel('Search events').fill('ORDER_SHIPPED');
  await expect(page.getByTestId('timeline-count')).toContainText(' of ');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('cursor-position')).toContainText('2,510 /');
  expect(Date.now() - started).toBeLessThan(10_000);
});

test('import errors keep the workspace and report the line', async ({ page }) => {
  await page.getByTestId('empty-state').getByRole('button', { name: 'Load demo dataset' }).click();
  await page.getByTestId('file-input').setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('[\n {"id": "a"},\n {"id": \n]'),
  });
  await expect(page.getByTestId('import-error')).toContainText('line 4');
  await expect(page.getByTestId('timeline-count')).toHaveText('37 events');
});

test('corrupted localStorage falls back safely', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('eventtrace-studio:session', '{"schemaVersion":1,"workspace":'));
  await page.reload();
  await expect(page.getByTestId('empty-state')).toBeVisible();
  await expect(page.getByTestId('toast').first()).toContainText('corrupted');
});

test('layout fits a 768px wide viewport', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1000 });
  await page.getByTestId('empty-state').getByRole('button', { name: 'Load demo dataset' }).click();
  await page.locator('[data-event-id="evt-020"]').click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.getByRole('button', { name: 'Export' })).toBeVisible();
  await expect(page.getByTestId('toggle-disabled')).toBeVisible();
  await page.screenshot({ path: 'test-results/layout-768.png', fullPage: true });
});
