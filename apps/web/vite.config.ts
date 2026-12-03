import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { headersFile, securityHeaders, type SiteEnv } from './src/site/headers';

// Recorded sessions live outside the app root, where Vite doesn't watch for new
// files; watching them lets `?fixture=` pick up a new recording without a restart.
function watchFixtures(): Plugin {
  return {
    name: 'afterglow:watch-fixtures',
    configureServer(server) {
      server.watcher.add(fileURLToPath(new URL('../../fixtures/sessions', import.meta.url)));
    },
  };
}

// Development and preview send /api to the local API (apps/api on port 8787), so the
// studio and the API share an origin and no key or CORS setup reaches the browser.
const apiProxy = {
  '/api': { target: 'http://127.0.0.1:8787', rewrite: (path: string) => path.replace(/^\/api/, '') },
};

// Cloudflare's _headers file, written into the build (src/site/headers.ts).
function siteHeaders(env: SiteEnv): Plugin {
  return {
    name: 'afterglow:site-headers',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile(env) });
    },
  };
}

export default defineConfig(({ mode }) => {
  const vars = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_');
  const site: SiteEnv = { realtimeUrl: vars['VITE_REALTIME_URL'], apiUrl: vars['VITE_API_URL'] };
  return {
    plugins: [react(), watchFixtures(), siteHeaders(site)],
    server: { proxy: apiProxy },
    // Preview serves the build with the live site's headers, so the e2e tests run under its policy.
    preview: { proxy: apiProxy, headers: securityHeaders(site) },
    // MediaPipe's loader code-splits with import(), which classic (iife) workers can't do.
    worker: { format: 'es' },
    build: {
      // Three pages: the studio, the Filter Lab at /lab/, and the pipeline bench at /bench/.
      // Neither of the last two loads Three.js or MediaPipe.
      rolldownOptions: {
        input: {
          main: fileURLToPath(new URL('index.html', import.meta.url)),
          lab: fileURLToPath(new URL('lab/index.html', import.meta.url)),
          bench: fileURLToPath(new URL('bench/index.html', import.meta.url)),
        },
      },
    },
  };
});
