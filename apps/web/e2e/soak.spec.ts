import { expect, test } from '@playwright/test';
import { collectErrors } from './errors';

// The soak test (brief: no console errors or GPU leaks after 10 minutes of painting). A
// recorded hand draws circles on a loop; every couple of minutes the canvas is cleared, and
// the geometries held on the GPU must come back to where they started. Hand drawing is
// paused around each measurement (P), which ends any stroke in progress: a stroke being
// drawn is on the GPU but not yet in the history, so it would read as one too many. It has
// its own project, as it takes minutes: `pnpm --filter @afterglow/web test:soak`
// (SOAK_MINUTES to change it).
const MINUTES = Number(process.env['SOAK_MINUTES'] ?? 10);
const CLEAR_EVERY_MS = 150_000;

test(`paints for ${String(MINUTES)} minutes with no errors and no GPU leaks`, async ({ page }) => {
  test.setTimeout((MINUTES + 3) * 60_000);
  const errors = collectErrors(page);
  await page.goto('/?fixture=02-slow-circles&loop');
  // The studio loads after the page; its tools show once the recording is playing.
  await expect(page.getByRole('navigation', { name: 'Tools' })).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('h');
  const stats = page.getByRole('complementary', { name: 'Stats' });
  const value = (label: string) => stats.locator('dt', { hasText: label }).locator('xpath=following-sibling::dd');
  const number = async (label: string) => Number(await value(label).textContent());
  /** Pauses the hand (ending its stroke), clears, and returns the settled geometry count; then resumes. */
  const clearAndMeasure = async () => {
    await page.keyboard.press('p');
    await expect(page.getByText('Hand drawing paused').first()).toBeVisible();
    await page.keyboard.press('Delete');
    await page.keyboard.press('Delete');
    await expect(value('Strokes')).toHaveText('0');
    const geometries = await settledGeometries();
    await page.keyboard.press('p');
    return geometries;
  };
  /** The geometry count once it holds still for two seconds (the panel updates 4 times a second). */
  const settledGeometries = async () => {
    let last = await number('GPU geometries');
    for (let tries = 0; tries < 30; tries++) {
      await page.waitForTimeout(2000);
      const now = await number('GPU geometries');
      if (now === last) return now;
      last = now;
    }
    return last;
  };

  // Let the hand draw, then clear for the baseline: the steady state with nothing on the canvas.
  await expect.poll(() => number('Strokes'), { timeout: 60_000 }).toBeGreaterThan(0);
  const baseline = await clearAndMeasure();

  const end = Date.now() + MINUTES * 60_000;
  const samples: string[] = [];
  let clears = 0;
  while (Date.now() < end) {
    await page.waitForTimeout(Math.min(CLEAR_EVERY_MS, end - Date.now()));
    const strokes = await number('Strokes');
    const geometries = await number('GPU geometries');
    samples.push(`${String(strokes)} strokes, ${String(geometries)} geometries`);
    expect(strokes, 'the recorded hand keeps drawing').toBeGreaterThan(0);
    clears++;
    expect(await clearAndMeasure(), `geometries after clear ${String(clears)}`).toBe(baseline);
  }
  test.info().annotations.push({
    type: 'soak',
    description: `${String(baseline)} geometries when clear; ${String(clears)} clears, before each: ${samples.join('; ')}`,
  });
  expect(errors).toEqual([]);
});
