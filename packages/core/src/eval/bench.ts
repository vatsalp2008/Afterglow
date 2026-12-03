// The core pipeline benchmark: every recorded session replayed through the input pipeline,
// timed per frame, and scored against its labels. `pnpm bench` runs it in Node, with
// budgets that fail CI on a regression; the /bench page runs the same code in a browser.
// Core reads no clock, so the caller passes one in (performance.now).

import { DEFAULT_FILTER_SPECS } from '../filters/spec.ts';
import type { SessionRecording } from '../session.ts';
import type { FixtureLabels } from './labels.ts';
import { estimateLag, jitterRms, scoreFixture, type FixtureScore } from './metrics.ts';
import { DEFAULT_PIPELINE, penTrack, replaySession, type PipelineConfig } from './pipeline.ts';

export interface Spread {
  p50: number;
  p95: number;
  max: number;
}

export interface BenchFixture {
  name: string;
  frames: number;
  /** Pipeline time per frame (ms). Needs a fine clock: browsers round theirs to about 0.1 ms. */
  frameMs: Spread;
  /** The whole replay (ms): measurable with a coarse clock too. */
  totalMs: number;
  score: FixtureScore;
}

export interface BenchResult {
  fixtures: BenchFixture[];
  /** Pipeline time per frame across every recording (ms). */
  frameMs: Spread;
  /** Total replay time over total frames (ms): the per-frame cost a coarse clock can still measure. */
  meanFrameMs: number;
  frames: number;
  /** Pen-point jitter on the still hand while held still, RMS px at the recording's size: raw, and with the default filter. */
  jitter: { raw: number; filtered: number };
  /** Delay of the default filter against the raw pen point on the fast recording (ms). */
  lagMs: number;
  /** Mean pen-state F1 over the recordings labeled per frame. */
  meanF1: number;
  /** Extra strokes per minute of pinching, over the recordings with a stroke count and pinches. */
  brokenPerMinute: number;
  /** Labeled tool gestures detected, of those expected, and anything else detected. */
  gestures: { matched: number; expected: number; falseTriggers: number };
}

/** The recordings the filter metrics use: a hand held still, and fast motion. */
export const BENCH_STILL = '01-still-hand';
export const BENCH_FAST = '03-fast-zigzag';

function quantile(xs: readonly number[], q: number): number {
  if (xs.length === 0) return Number.NaN;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

const spread = (xs: readonly number[]): Spread => ({
  p50: quantile(xs, 0.5),
  p95: quantile(xs, 0.95),
  max: xs.length ? Math.max(...xs) : Number.NaN,
});

/**
 * Replays every recording in `fixtures` (each needs a label) with `config`, timing frames
 * with `clock`. Throws if the still or fast recording is missing.
 */
export function runBench(
  fixtures: ReadonlyMap<string, SessionRecording>,
  labels: FixtureLabels,
  clock: () => number,
  config: PipelineConfig = DEFAULT_PIPELINE,
): BenchResult {
  const all: number[] = [];
  const results: BenchFixture[] = [];
  for (const [name, rec] of [...fixtures].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const label = labels[name];
    if (!label) throw new Error(`${name} has no label`);
    const started = clock();
    const replay = replaySession(rec, config, clock);
    const totalMs = clock() - started;
    const frameMs = replay.frameMs ?? [];
    all.push(...frameMs);
    results.push({
      name,
      frames: rec.frames.length,
      frameMs: spread(frameMs),
      totalMs,
      score: scoreFixture(name, replay, label),
    });
  }

  const still = fixtures.get(BENCH_STILL);
  const fast = fixtures.get(BENCH_FAST);
  if (!still || !fast) throw new Error(`The bench needs ${BENCH_STILL} and ${BENCH_FAST}`);
  const [from, to] = labels[BENCH_STILL]?.still ?? [0, Number.POSITIVE_INFINITY];
  const track = (rec: SessionRecording, raw: boolean) =>
    penTrack(
      replaySession(rec, raw ? { ...config, filter: DEFAULT_FILTER_SPECS.none } : config),
      rec.meta.videoWidth,
      rec.meta.videoHeight,
    );
  const held = (raw: boolean) => track(still, raw).filter((p) => p.t >= from && p.t <= to);

  const labeled = results.filter((r) => r.score.penState);
  const broken = results.flatMap((r) => (r.score.brokenPerMinute === null ? [] : [r.score.brokenPerMinute]));
  const gestures = results.flatMap((r) => (r.score.gestures ? [r.score.gestures] : []));
  return {
    fixtures: results,
    frameMs: spread(all),
    meanFrameMs: results.reduce((sum, r) => sum + r.totalMs, 0) / Math.max(1, all.length),
    frames: all.length,
    jitter: { raw: jitterRms(held(true)), filtered: jitterRms(held(false)) },
    lagMs: estimateLag(track(fast, true), track(fast, false)),
    meanF1: labeled.reduce((sum, r) => sum + r.score.penState!.f1, 0) / Math.max(1, labeled.length),
    brokenPerMinute: broken.reduce((a, b) => a + b, 0) / Math.max(1, broken.length),
    gestures: {
      matched: gestures.reduce((sum, g) => sum + g.matched, 0),
      expected: gestures.reduce((sum, g) => sum + g.expected, 0),
      falseTriggers: gestures.reduce((sum, g) => sum + g.falseTriggers.length, 0),
    },
  };
}
