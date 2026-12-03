// The initial JavaScript budget (brief: under 250 KB gzipped). For each page of the
// built app, the JS a browser must fetch before it can run: the entry module and every
// module it preloads, gzipped at level 9. Everything else (MediaPipe, ONNX, the room
// code, recordings) is loaded on demand and doesn't count.
//
//   pnpm --filter @afterglow/web build && pnpm --filter @afterglow/web check:bundle

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const BUDGET_BYTES = 250_000;
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const pages = ['index.html', 'lab/index.html', 'bench/index.html'];

const kb = (bytes) => `${(bytes / 1000).toFixed(1)} KB`;
let over = false;
for (const page of pages) {
  const html = readFileSync(join(dist, page), 'utf8');
  const entries = [...html.matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/g)].map((m) => m[1]);
  const preloads = [...html.matchAll(/<link[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  const files = [...new Set([...entries, ...preloads])];
  if (entries.length === 0) throw new Error(`${page}: no module entry found`);
  let total = 0;
  const rows = files.map((src) => {
    // Built paths are absolute from the base ("/assets/…"); read them from dist.
    const path = join(dist, src.replace(/^\/+/, '').replace(/^.*?assets\//, 'assets/'));
    const gz = gzipSync(readFileSync(path), { level: 9 }).length;
    total += gz;
    return `  ${src.padEnd(60)} ${kb(gz).padStart(10)}`;
  });
  const ok = total <= BUDGET_BYTES;
  over ||= !ok;
  console.log(`${ok ? 'ok  ' : 'OVER'}  ${page}: ${kb(total)} gzipped, budget ${kb(BUDGET_BYTES)}`);
  for (const row of rows) console.log(row);
}
if (over) process.exit(1);
