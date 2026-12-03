import { expect, test, type Browser, type Page } from '@playwright/test';
import { collectErrors } from './errors';

// Two people in one room, against the real rooms server (ADR 0018): what one draws shows
// up for the other, each changes and undoes only their own strokes, and leaving keeps
// the picture.

const strokeCount = (page: Page) =>
  page
    .getByRole('complementary', { name: 'Stats' })
    .locator('dt', { hasText: 'Strokes' })
    .locator('xpath=following-sibling::dd');

/** A wavy line with the mouse, which snapping leaves as drawn. */
async function draw(page: Page, y: number): Promise<void> {
  await page.mouse.move(400, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(400 + i * 50, y + (i % 2 ? 30 : -30), { steps: 2 });
  await page.mouse.up();
}

async function person(browser: Browser, url: string): Promise<{ page: Page; errors: string[] }> {
  // A context each, so each has their own identity in local storage.
  const page = await (await browser.newContext()).newPage();
  const errors = collectErrors(page);
  await page.goto(url);
  await page.getByRole('button', { name: 'Paint without the camera' }).click();
  await page.keyboard.press('h');
  return { page, errors };
}

test('two people paint together, each changing only their own strokes', async ({ browser }) => {
  test.setTimeout(120_000);
  const alice = await person(browser, '/');
  await alice.page.getByRole('button', { name: 'Paint together' }).click();
  await expect(alice.page).toHaveURL(/\/r\/[A-Za-z0-9_-]{21}$/);
  await expect(alice.page.getByText('Just you so far')).toBeVisible();

  const bob = await person(browser, alice.page.url());
  await expect(bob.page.getByText('2 painting here')).toBeVisible();
  await expect(alice.page.getByText('2 painting here')).toBeVisible();

  // Alice's cursor shows on Bob's screen, labeled with her name.
  await alice.page.mouse.move(600, 300);
  await expect(bob.page.locator('.remote-cursor:not([data-name=""])')).toHaveCount(1);

  await draw(alice.page, 300);
  await expect(strokeCount(bob.page)).toHaveText('1');
  // Bob's undo can't take back Alice's stroke.
  await bob.page.keyboard.press('z');
  await expect(strokeCount(alice.page)).toHaveText('1');

  await draw(bob.page, 450);
  await expect(strokeCount(alice.page)).toHaveText('2');
  // Clearing takes only your own strokes, and undo brings them back.
  await alice.page.keyboard.press('Delete');
  await alice.page.keyboard.press('Delete');
  await expect(strokeCount(bob.page)).toHaveText('1');
  await alice.page.keyboard.press('z');
  await expect(strokeCount(bob.page)).toHaveText('2');

  // Leaving keeps the picture, as a drawing of your own.
  await alice.page.getByRole('button', { name: 'Leave room' }).click();
  await expect(alice.page).toHaveURL(/\/$/);
  await expect(strokeCount(alice.page)).toHaveText('2');
  await expect(bob.page.getByText('Just you so far')).toBeVisible();

  expect(alice.errors).toEqual([]);
  expect(bob.errors).toEqual([]);
});

test('a link that is not a room paints alone', async ({ browser }) => {
  const { page, errors } = await person(browser, '/r/not-a-room-id');
  // Not a room id: the studio paints alone, with no room chip.
  await expect(page.getByRole('region', { name: 'Room' })).toHaveCount(0);
  expect(errors).toEqual([]);
});
