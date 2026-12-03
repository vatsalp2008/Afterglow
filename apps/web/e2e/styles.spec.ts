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

// The preview server sends the live site's headers (src/site/headers.ts), so every e2e test runs
// under its Content-Security-Policy. This checks the policy is there, and that painting breaks none of it.
test('paints under the live site’s security policy without breaking it', async ({ page }) => {
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { cspViolations: seen });
    document.addEventListener('securitypolicyviolation', (e) => seen.push(`${e.effectiveDirective} ${e.blockedURI}`));
  });
  const response = await page.goto('/');
  const policy = response?.headers()['content-security-policy'] ?? '';
  expect(policy).toContain("default-src 'self'");
  expect(policy).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(response?.headers()['x-content-type-options']).toBe('nosniff');

  await page.getByRole('button', { name: 'Paint without the camera' }).click();
  await page.mouse.move(400, 400);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(400 + i * 15, 400 + Math.sin(i / 3) * 60);
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Undo (Z)' })).toBeEnabled();
  expect(await page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations)).toEqual([]);
});

// The fonts ship with the app (packages/ui/src/fonts): the landing page asks no other site for anything.
test('loads its fonts from its own origin, and nothing from other sites', async ({ page, baseURL }) => {
  const elsewhere: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== baseURL) elsewhere.push(request.url());
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Start painting' })).toBeEnabled();
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts]
      .filter((face) => face.status === 'loaded')
      .map((face) => face.family.replaceAll('"', ''));
  });
  expect(new Set(loaded)).toEqual(new Set(['Bricolage Grotesque', 'IBM Plex Sans']));
  expect(elsewhere).toEqual([]);
});
