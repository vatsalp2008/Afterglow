import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, headersFile } from './headers';

const directive = (csp: string, name: string) =>
  csp
    .split('; ')
    .find((d) => d.startsWith(`${name} `))
    ?.split(' ')
    .slice(1);

describe('contentSecurityPolicy', () => {
  it('lets the site reach its rooms server, its API, and the hand model, and nothing else', () => {
    const csp = contentSecurityPolicy({
      realtimeUrl: 'wss://rooms.example.com',
      apiUrl: 'https://api.example.com/v1',
    });
    expect(directive(csp, 'connect-src')).toEqual([
      "'self'",
      'https://storage.googleapis.com',
      'wss://rooms.example.com',
      'https://api.example.com',
    ]);
  });

  it('allows the dev rooms server when none is set, and adds no API when Refine is same-origin or off', () => {
    for (const apiUrl of [undefined, '']) {
      const csp = contentSecurityPolicy({ realtimeUrl: undefined, apiUrl });
      expect(directive(csp, 'connect-src')).toEqual([
        "'self'",
        'https://storage.googleapis.com',
        'ws://*:1234',
        'wss://*:1234',
      ]);
    }
  });

  it('runs only the site’s own scripts, with WebAssembly but no eval', () => {
    const csp = contentSecurityPolicy({ realtimeUrl: undefined, apiUrl: undefined });
    expect(directive(csp, 'script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(directive(csp, 'object-src')).toEqual(["'none'"]);
    expect(directive(csp, 'frame-ancestors')).toEqual(["'none'"]);
  });
});

describe('headersFile', () => {
  it('puts the security headers on every path and caches hashed assets for a year', () => {
    const file = headersFile({ realtimeUrl: 'wss://rooms.example.com', apiUrl: '' });
    const [all, assets] = file.trim().split('\n\n');
    expect(all?.split('\n')[0]).toBe('/*');
    expect(all).toContain('  Content-Security-Policy: default-src');
    expect(all).toContain('  X-Content-Type-Options: nosniff');
    expect(assets).toBe('/assets/*\n  Cache-Control: public, max-age=31536000, immutable');
  });

  it('keeps every line within Cloudflare’s 2,000-character limit', () => {
    const file = headersFile({ realtimeUrl: 'wss://rooms.example.com', apiUrl: 'https://api.example.com' });
    for (const line of file.split('\n')) expect(line.length).toBeLessThanOrEqual(2000);
  });
});
