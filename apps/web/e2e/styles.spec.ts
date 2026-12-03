import { expect, test } from '@playwright/test';

// The production build carries the design tokens (packages/ui's tokens.css): a bundler can
// drop a stylesheet imported only for its side effects, leaving every color and font unset.
test('applies the design tokens in the production build', async ({ page }) => {
  await page.goto('/');
  const tokens = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return {
      paper: root.getPropertyValue('--paper').trim(),
      night: root.getPropertyValue('--night').trim(),
      body: getComputedStyle(document.body).color,
    };
  });
  expect(tokens).toEqual({ paper: '#e9ecf5', night: '#141a33', body: 'rgb(233, 236, 245)' });
});
