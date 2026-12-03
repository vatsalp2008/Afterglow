// The site's response headers (brief 3.12: CSP headers; ADR 0019). The build writes them to
// dist/_headers, which Cloudflare applies, and `vite preview` sends the same ones, so the e2e
// tests run under the policy the live site has. Used by vite.config.ts, not by the app.

export interface SiteEnv {
  /** `VITE_REALTIME_URL`: the rooms server. Unset means the dev default, this host on port 1234 (room.ts). */
  realtimeUrl: string | undefined;
  /** `VITE_API_URL`: Refine's API. Unset means /api on this origin, empty means none (refineApi.ts). */
  apiUrl: string | undefined;
}

/** Where MediaPipe's hand model comes from (packages/tracking/src/landmarker.ts). */
const MODEL_HOST = 'https://storage.googleapis.com';

/** Everything the site may connect to, besides itself. */
function connectSources(env: SiteEnv): string[] {
  const rooms = env.realtimeUrl ? [new URL(env.realtimeUrl).origin] : ['ws://*:1234', 'wss://*:1234'];
  const api = env.apiUrl?.trim() ? [new URL(env.apiUrl).origin] : [];
  return [MODEL_HOST, ...rooms, ...api];
}

export function contentSecurityPolicy(env: SiteEnv): string {
  return [
    "default-src 'self'",
    // MediaPipe and onnxruntime compile WebAssembly; nothing evaluates JavaScript from strings.
    "script-src 'self' 'wasm-unsafe-eval'",
    `connect-src 'self' ${connectSources(env).join(' ')}`,
    // data: for the inline favicon, blob: for exported images.
    "img-src 'self' data: blob:",
    "style-src 'self'",
    "font-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function securityHeaders(env: SiteEnv): Record<string, string> {
  return {
    'Content-Security-Policy': contentSecurityPolicy(env),
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Content-Type-Options': 'nosniff',
  };
}

/**
 * Cloudflare's `_headers` file: the security headers on every response, and a year of caching
 * for Vite's content-hashed files (a changed file gets a new name). Other files keep Cloudflare's
 * default, which asks the browser to check for a newer copy each time.
 */
export function headersFile(env: SiteEnv): string {
  const all = Object.entries(securityHeaders(env)).map(([name, value]) => `  ${name}: ${value}`);
  return ['/*', ...all, '', '/assets/*', '  Cache-Control: public, max-age=31536000, immutable', ''].join('\n');
}
