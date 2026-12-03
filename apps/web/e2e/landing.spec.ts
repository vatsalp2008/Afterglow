import { expect, test } from '@playwright/test';
import { METRICS } from '../src/app/landing/metrics';
import { collectErrors } from './errors';

// The landing page (Phase 7): the way in, how it works, the measured numbers, and links.
test('the landing page leads in, explains, and shows the measured numbers', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Afterglow' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start painting' })).toBeEnabled();

  await page.getByRole('link', { name: 'How it works' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'How it works' })).toBeInViewport();
  await expect(page.getByRole('list').first().getByRole('listitem')).toHaveCount(6);

  const table = page.getByRole('table');
  await expect(table.getByRole('row')).toHaveCount(METRICS.length + 1);
  for (const m of METRICS)
    await expect(table.getByRole('row', { name: new RegExp(`^${m.name}`) })).toContainText(m.result);

  const more = page.getByRole('navigation', { name: 'More' });
  await expect(more.getByRole('link', { name: /Filter Lab/ })).toHaveAttribute('href', '/lab/');
  await expect(more.getByRole('link', { name: /Pipeline bench/ })).toHaveAttribute('href', '/bench/');
  expect(errors).toEqual([]);
});

test('the bench page replays every recording against the budgets', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = collectErrors(page);
  await page.goto('/bench/');
  await page.getByRole('button', { name: 'Run the bench' }).click();
  const budgets = page.getByRole('table').first();
  await expect(budgets.getByRole('row')).toHaveCount(6, { timeout: 30_000 });
  await expect(page.getByRole('row', { name: /^01-still-hand/ })).toBeVisible();
  // The results that don't depend on the machine are exact.
  await expect(budgets.getByRole('row', { name: /Still-hand jitter/ })).toContainText('0.24 px');
  await expect(budgets.getByRole('row', { name: /Filter lag/ })).toContainText('20 ms');
  expect(errors).toEqual([]);
});
