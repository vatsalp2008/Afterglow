// The pipeline bench page (/bench/): every recorded session through the core input
// pipeline in this browser, timed per frame and scored against its labels, with the same
// budgets `pnpm bench` enforces in CI (fixtures/bench-budget.json). See docs/benchmarks.md.

import { parseLabels, runBench, type BenchResult, type SessionRecording } from '@afterglow/core';
import { Button, Panel } from '@afterglow/ui';
import { useState } from 'react';
import { fixtureNames, loadFixture } from '../studio/fixtures';
import styles from './Bench.module.css';

const labelFiles = import.meta.glob<unknown>('../../../../fixtures/labels.json', { eager: true, import: 'default' });
const budgetFiles = import.meta.glob<unknown>('../../../../fixtures/bench-budget.json', {
  eager: true,
  import: 'default',
});
const labels = parseLabels(Object.values(labelFiles)[0] ?? {});
const budget = Object.values(budgetFiles)[0] as Record<string, number>;

type State = { status: 'idle' } | { status: 'running'; step: string } | { status: 'done'; result: BenchResult };

const f = (v: number, digits = 3) => (Number.isFinite(v) ? v.toFixed(digits) : '–');

export function Bench() {
  const [state, setState] = useState<State>({ status: 'idle' });

  const run = async () => {
    setState({ status: 'running', step: 'Loading the recordings' });
    const names = fixtureNames();
    const fixtures = new Map<string, SessionRecording>();
    for (const name of names) fixtures.set(name, await loadFixture(name));
    setState({ status: 'running', step: 'Replaying them' });
    // Let the page paint the status before the replays take the main thread.
    await new Promise((r) => setTimeout(r, 50));
    const clock = () => performance.now();
    // The first pass compiles the pipeline; time the second, as `pnpm bench` does.
    runBench(fixtures, labels, clock);
    setState({ status: 'done', result: runBench(fixtures, labels, clock) });
  };

  const result = state.status === 'done' ? state.result : null;
  const checks = result
    ? [
        {
          name: 'Pipeline per frame, average',
          value: `${f(result.meanFrameMs, 4)} ms`,
          ok: result.meanFrameMs <= (budget['frameMsP95'] ?? 0),
          limit: `≤ ${String(budget['frameMsP95'])} ms`,
        },
        {
          name: 'Still-hand jitter, filtered',
          value: `${f(result.jitter.filtered, 2)} px`,
          ok: result.jitter.filtered <= (budget['jitterPx'] ?? 0),
          limit: `≤ ${String(budget['jitterPx'])} px`,
        },
        {
          name: 'Filter lag, fast motion',
          value: `${f(result.lagMs, 0)} ms`,
          ok: result.lagMs <= (budget['lagMs'] ?? 0),
          limit: `≤ ${String(budget['lagMs'])} ms`,
        },
        {
          name: 'Pen-state F1, mean',
          value: f(result.meanF1, 2),
          ok: result.meanF1 >= (budget['meanF1'] ?? 1),
          limit: `≥ ${String(budget['meanF1'])}`,
        },
        {
          name: 'Broken strokes per minute',
          value: f(result.brokenPerMinute, 2),
          ok: result.brokenPerMinute <= (budget['brokenPerMinute'] ?? 0),
          limit: `≤ ${String(budget['brokenPerMinute'])}`,
        },
        {
          name: 'False gesture triggers',
          value: String(result.gestures.falseTriggers),
          ok: result.gestures.falseTriggers <= (budget['falseTriggers'] ?? 0),
          limit: `≤ ${String(budget['falseTriggers'])}`,
        },
      ]
    : [];

  return (
    <main className={styles.bench}>
      <header className={styles.header}>
        <div>
          <h1>Pipeline bench</h1>
          <p>
            Replays every recorded hand session through Afterglow’s input pipeline, here in this browser: hand identity,
            smoothing, pinch detection, tool gestures, and the menu. It times each frame and scores the result against
            the recordings’ labels. Recordings hold hand points only, never video.
          </p>
        </div>
        <a className={styles.back} href={import.meta.env.BASE_URL}>
          Back to Afterglow
        </a>
      </header>

      <Panel as="section" className={styles.panel} aria-label="Run">
        <Button onClick={() => void run()} disabled={state.status === 'running'}>
          {state.status === 'done' ? 'Run again' : 'Run the bench'}
        </Button>
        <p className={styles.status} role="status">
          {state.status === 'running'
            ? `${state.step}…`
            : result
              ? `${String(result.fixtures.length)} recordings, ${String(result.frames)} frames: ${f(result.meanFrameMs, 4)} ms per frame on average.`
              : `${String(fixtureNames().length)} recordings, about 5,000 frames. It takes a second or two.`}
        </p>
      </Panel>

      {result && (
        <>
          <section aria-labelledby="budgets-title">
            <h2 id="budgets-title">Against the budgets CI enforces</h2>
            <table className={styles.table}>
              <tbody>
                {checks.map((c) => (
                  <tr key={c.name}>
                    <th scope="row">{c.name}</th>
                    <td>{c.value}</td>
                    <td className={styles.limit}>{c.limit}</td>
                    <td className={c.ok ? styles.ok : styles.over}>{c.ok ? 'Within budget' : 'Over budget'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className={styles.note}>
              Jitter is the pen point’s RMS wobble on a hand held still, in pixels of the 640x480 recording (raw:{' '}
              {f(result.jitter.raw, 2)} px). Gestures: {String(result.gestures.matched)} of{' '}
              {String(result.gestures.expected)} labeled ones detected.
            </p>
          </section>

          <section aria-labelledby="recordings-title">
            <h2 id="recordings-title">Per recording</h2>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Recording</th>
                  <th scope="col">Frames</th>
                  <th scope="col">ms per frame</th>
                  <th scope="col">Strokes (labeled)</th>
                  <th scope="col">Pen F1</th>
                  <th scope="col">Breaks / min</th>
                </tr>
              </thead>
              <tbody>
                {result.fixtures.map((r) => (
                  <tr key={r.name}>
                    <th scope="row">{r.name}</th>
                    <td>{r.frames}</td>
                    <td>{f(r.totalMs / Math.max(1, r.frames), 4)}</td>
                    <td>
                      {r.score.strokes} ({r.score.expectedStrokes ?? '–'})
                    </td>
                    <td>{r.score.penState ? f(r.score.penState.f1, 2) : '–'}</td>
                    <td>{r.score.brokenPerMinute === null ? '–' : f(r.score.brokenPerMinute, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      <p className={styles.note}>
        Browsers round their clocks to about 0.1 ms, too coarse for one frame, so this page times each recording’s whole
        replay and divides. The same bench runs in Node with <code>pnpm bench</code>, which times single frames and
        fails CI when a result goes over its budget. This browser: {navigator.hardwareConcurrency} logical cores.
      </p>
    </main>
  );
}
