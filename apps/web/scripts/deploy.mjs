// Deploys the built site (dist/) to Cloudflare (ADR 0019, docs/deployment.md). CI runs it on
// main once every other job has passed, with CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID set.
//
// 1. Upload the build as a new version. It isn't live yet, but it has its own version URL.
// 2. Check that version where it's served: its pages, room links, 404s, and headers, then
//    Lighthouse against the budgets in lighthouserc.cjs.
// 3. Only then make it the live version, and wait until the live site serves it.
//
// Cloudflare takes a Worker's very first upload only through `wrangler deploy`, so the first
// run goes live directly and is checked after.
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// workers.dev turns away some clients' default user agents (Browser Integrity Check).
const USER_AGENT = 'afterglow-deploy-check';
const dist = new URL('../dist/', import.meta.url);
const builtIndex = readFileSync(new URL('index.html', dist), 'utf8');
const builtScript = /<script type="module" crossorigin src="([^"]+)"/.exec(builtIndex)?.[1];
const builtPolicy = /Content-Security-Policy: (.+)/.exec(readFileSync(new URL('_headers', dist), 'utf8'))?.[1];
if (!builtScript || !builtPolicy) throw new Error('dist/ has no index.html script or _headers policy: build first');
const message = process.env.GITHUB_SHA?.slice(0, 7) ?? 'local';

/** Runs wrangler, echoing its output; returns its exit status, output, and structured records. */
function wrangler(...args) {
  const file = join(mkdtempSync(join(tmpdir(), 'wrangler-')), 'output.ndjson');
  const run = spawnSync('pnpm', ['exec', 'wrangler', ...args], {
    encoding: 'utf8',
    env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: file },
  });
  process.stdout.write(run.stdout);
  process.stderr.write(run.stderr);
  let records = [];
  try {
    records = readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    // No records: the command failed before writing any.
  }
  return { status: run.status, output: run.stdout + run.stderr, records };
}

function must(result, what) {
  if (result.status !== 0) throw new Error(`${what} failed`);
  return result;
}

/** True once the Worker exists; Cloudflare answers 10007 for one that was never deployed. */
function workerExists() {
  const list = wrangler('deployments', 'list');
  if (list.status === 0) return true;
  if (list.output.includes('10007')) return false;
  throw new Error('could not tell whether the Worker exists');
}

/**
 * Checks that `origin` serves this build as the live site should. Returns a problem, or null.
 * A version's own address is marked noindex by Cloudflare; the live site must not be.
 */
async function problem(origin, live) {
  const get = (path) => fetch(new URL(path, origin), { headers: { 'user-agent': USER_AGENT }, redirect: 'manual' });
  const home = await get('/');
  if (home.status !== 200) return `/ answered ${String(home.status)}`;
  if (live && /noindex/i.test(home.headers.get('x-robots-tag') ?? '')) return '/ is marked noindex';
  if (!(await home.text()).includes(builtScript)) return '/ is not this build yet';
  if (home.headers.get('content-security-policy') !== builtPolicy)
    return '/ lacks the Content-Security-Policy in _headers';
  const room = await get('/r/deploy-check');
  if (room.status !== 200 || !(await room.text()).includes(builtScript)) return 'a room link does not open the studio';
  const lab = await get('/lab/');
  if (lab.status !== 200) return `/lab/ answered ${String(lab.status)}`;
  const missing = await get('/assets/deploy-check-missing.js');
  if (missing.status !== 404) return `a missing file answered ${String(missing.status)}, not 404`;
  return null;
}

/** Waits up to two minutes for `origin` to serve this build correctly (a change takes moments to spread). */
async function waitUntilServed(origin, { live }) {
  let last = '';
  for (const end = Date.now() + 120_000; Date.now() < end;) {
    last = (await problem(origin, live).catch((err) => String(err))) ?? '';
    if (!last) {
      console.log(`${origin} serves this build.`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  throw new Error(`${origin}: ${last}`);
}

function lighthouse(origin, { live }) {
  const run = spawnSync('pnpm', ['exec', 'lhci', 'autorun'], {
    stdio: 'inherit',
    // A version's own address is noindex on purpose (lighthouserc.cjs).
    env: { ...process.env, LIGHTHOUSE_URL: origin, LIGHTHOUSE_NOINDEX: live ? '0' : '1' },
  });
  if (run.status !== 0) throw new Error(`Lighthouse failed its budgets on ${origin}`);
}

let live;
if (workerExists()) {
  const upload = must(wrangler('versions', 'upload', '--message', message), 'Uploading the version');
  const version = upload.records.find((r) => r.type === 'version-upload');
  if (!version?.version_id || !version.preview_url) throw new Error('the upload gave no version URL (preview_urls)');
  await waitUntilServed(version.preview_url, { live: false });
  lighthouse(version.preview_url, { live: false });
  must(wrangler('versions', 'deploy', `${version.version_id}@100%`, '--yes', '--message', message), 'Going live');
  // A version URL is <version prefix>-<worker>.<subdomain>.workers.dev; the live site drops the prefix.
  live = `https://${new URL(version.preview_url).host.replace(/^[^-]+-/, '')}/`;
  await waitUntilServed(live, { live: true });
} else {
  console.log('The Worker has never been deployed: deploying it directly.');
  const deploy = must(wrangler('deploy', '--message', message), 'Deploying');
  live = deploy.records.find((r) => r.type === 'deploy')?.targets?.[0];
  if (!live) throw new Error('the deploy gave no workers.dev address');
  await waitUntilServed(live, { live: true });
  lighthouse(live, { live: true });
}

console.log(`Live: ${live}`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `url=${live}\n`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Live at ${live} (${message})\n`);
