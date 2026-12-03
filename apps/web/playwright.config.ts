import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const PORT = 4391;
const isCI = Boolean(process.env['CI']);
const handVideo = fileURLToPath(new URL('./e2e/assets/hand-640x480.mjpeg', import.meta.url));
// Software WebGL, so rendering works on GPU-less CI machines.
const softwareGl = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
// Locally, use the installed Chrome instead of downloading a browser; CI installs Playwright's Chromium.
const chrome = { ...devices['Desktop Chrome'], ...(isCI ? {} : { channel: 'chrome' }) };
/** What other browsers run: painting with the mouse and keyboard, the landing page, the styles. */
const BROWSER_SMOKE = /(smoke|keyboard|landing|styles)\.spec\.ts/;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  // CI renders WebGL in software and stalls for seconds at a time; tests in parallel starve each other.
  workers: isCI ? 1 : undefined,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${String(PORT)}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /(camera|soak)\.spec\.ts/,
      use: { ...chrome, launchOptions: { args: softwareGl } },
    },
    // Other browsers (brief: current Chrome, Edge, and Firefox): the pointer smoke set, run by
    // CI's browsers job (`pnpm --filter @afterglow/web test:browsers`), which installs them.
    {
      name: 'firefox',
      testMatch: BROWSER_SMOKE,
      use: {
        ...devices['Desktop Firefox'],
        launchOptions: {
          firefoxUserPrefs: {
            // Headless Firefox on Linux has WebGL only when it's forced on and there's an X display
            // (Mozilla bug 1375585): CI runs this under Xvfb, where it renders with Mesa's llvmpipe.
            'webgl.force-enabled': true,
            // Block the camera, as headless Chrome does: Firefox would ask, and no one answers.
            'permissions.default.camera': 2,
          },
        },
      },
    },
    {
      name: 'edge',
      testMatch: BROWSER_SMOKE,
      use: { ...devices['Desktop Edge'], channel: 'msedge', launchOptions: { args: softwareGl } },
    },
    {
      // Minutes long, so not part of the default run: `pnpm --filter @afterglow/web test:soak`.
      name: 'soak',
      testMatch: /soak\.spec\.ts/,
      use: { ...chrome, launchOptions: { args: isCI ? softwareGl : [] } },
    },
    {
      name: 'camera',
      testMatch: /camera\.spec\.ts/,
      // Each test runs MediaPipe on the GPU; side by side they starve each other of frames.
      fullyParallel: false,
      use: {
        ...chrome,
        permissions: ['camera'],
        launchOptions: {
          args: [
            ...(isCI ? softwareGl : []),
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            `--use-file-for-fake-video-capture=${handVideo}`,
          ],
        },
      },
    },
  ],
  webServer: [
    {
      // Serves the production build; turbo runs `build` before `test:e2e`.
      command: `pnpm exec vite preview --host 127.0.0.1 --port ${String(PORT)} --strictPort`,
      url: `http://127.0.0.1:${String(PORT)}`,
      reuseExistingServer: !isCI,
    },
    {
      // The rooms server, where the studio looks for it by default (this host, port 1234).
      command: 'node ../realtime/src/main.ts',
      url: 'http://127.0.0.1:1234/health',
      reuseExistingServer: !isCI,
      env: { PORT: '1234', DATABASE_PATH: ':memory:' },
    },
  ],
});
