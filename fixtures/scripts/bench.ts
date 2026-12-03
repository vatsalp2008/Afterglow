// The core pipeline benchmark (docs/benchmarks.md): every recorded session through the
// input pipeline, timed per frame and scored against its labels, then checked against the
// budgets in ../bench-budget.json. A regression past a budget fails, so CI catches it.
//
//   pnpm bench               the table, and a failing exit code if anything is over budget
//   pnpm bench -- --json     the full result as JSON
//
// The /bench page in the studio runs the same `runBench` in a browser.

import { readFileSync } from 'node:fs';
import { runBench, type BenchResult } from '@afterglow/core';
import { fixtureNames, loadFixture, loadLabels } from '../src/load.ts';

interface Budget {
  /** Pipeline time per frame, p95, in ms. Machine-dependent: generous, to catch real slowdowns, not noise. */
  frameMsP95: number;
  /** Still-hand jitter with the default filter, RMS px. */
  jitterPx: number;
  /** Default filter lag on fast motion, ms. */
  lagMs: number;
  /** Mean pen-state F1, at least. */
  meanF1: number;
  /** Broken strokes per minute of pinching, at most. */
  brokenPerMinute: number;
  /** Tool gestures fired where none was made, at most. */
  falseTriggers: number;
}

const budget = JSON.parse(readFileSync(new URL('../bench-budget.json', import.meta.url), 'utf8')) as Budget;
const fixtures = new Map(fixtureNames().map((name) => [name, loadFixture(name)]));
const labels = loadLabels();
const clock = () => performance.now();

// The first pass compiles the pipeline; time the second.
runBench(fixtures, labels, clock);
const result: BenchResult = runBench(fixtures, labels, clock);

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ budget, result }, null, 2));
}

const checks: Array<{ name: string; value: number; limit: number; ok: boolean; unit: string }> = [
  {
    name: 'pipeline per frame, p95',
    value: result.frameMs.p95,
    limit: budget.frameMsP95,
    ok: result.frameMs.p95 <= budget.frameMsP95,
    unit: 'ms',
  },
  {
    name: 'still-hand jitter, filtered',
    value: result.jitter.filtered,
    limit: budget.jitterPx,
    ok: result.jitter.filtered <= budget.jitterPx,
    unit: 'px',
  },
  {
    name: 'filter lag, fast motion',
    value: result.lagMs,
    limit: budget.lagMs,
    ok: result.lagMs <= budget.lagMs,
    unit: 'ms',
  },
  {
    name: 'pen-state F1, mean (at least)',
    value: result.meanF1,
    limit: budget.meanF1,
    ok: result.meanF1 >= budget.meanF1,
    unit: '',
  },
  {
    name: 'broken strokes per minute',
    value: result.brokenPerMinute,
    limit: budget.brokenPerMinute,
    ok: result.brokenPerMinute <= budget.brokenPerMinute,
    unit: '',
  },
  {
    name: 'false gesture triggers',
    value: result.gestures.falseTriggers,
    limit: budget.falseTriggers,
    ok: result.gestures.falseTriggers <= budget.falseTriggers,
    unit: '',
  },
];

if (!process.argv.includes('--json')) {
  const f = (v: number, d = 3) => (Number.isFinite(v) ? v.toFixed(d) : '-');
  console.log(
    `Core pipeline over ${String(result.fixtures.length)} recordings, ${String(result.frames)} frames (Node ${process.version})\n`,
  );
  console.log('recording                 frames   p50 ms   p95 ms   max ms   strokes   F1     broken/min');
  for (const r of result.fixtures) {
    const s = r.score;
    const strokes = `${String(s.strokes)}/${s.expectedStrokes === null ? '-' : String(s.expectedStrokes)}`;
    console.log(
      `${r.name.padEnd(24)}${String(r.frames).padStart(7)}${f(r.frameMs.p50).padStart(9)}${f(r.frameMs.p95).padStart(9)}${f(r.frameMs.max).padStart(9)}${strokes.padStart(10)}  ${s.penState ? f(s.penState.f1, 2) : ' -  '}  ${s.brokenPerMinute === null ? '-' : f(s.brokenPerMinute, 1)}`,
    );
  }
  console.log(
    `\nall frames: p50 ${f(result.frameMs.p50)} ms, p95 ${f(result.frameMs.p95)} ms, max ${f(result.frameMs.max)} ms`,
  );
  console.log(`jitter: raw ${f(result.jitter.raw, 2)} px, filtered ${f(result.jitter.filtered, 2)} px`);
  console.log(
    `gestures: ${String(result.gestures.matched)} of ${String(result.gestures.expected)} detected, ${String(result.gestures.falseTriggers)} false\n`,
  );
  for (const c of checks) {
    const shown = c.unit === 'ms' || c.unit === 'px' ? `${f(c.value, 2)} ${c.unit}` : f(c.value, 2);
    const limit = c.unit === 'ms' || c.unit === 'px' ? `${String(c.limit)} ${c.unit}` : String(c.limit);
    console.log(`${c.ok ? 'ok  ' : 'OVER'}  ${c.name.padEnd(32)}${shown.padStart(10)}   budget ${limit}`);
  }
}

const over = checks.filter((c) => !c.ok);
if (over.length) {
  console.error(`\n${String(over.length)} over budget: ${over.map((c) => c.name).join(', ')}`);
  process.exit(1);
}
