import { describe, expect, it } from 'vitest';
import type { SessionRecording } from '../session.ts';
import type { TrackedHand } from '../types.ts';
import { BENCH_FAST, BENCH_STILL, runBench } from './bench.ts';
import type { FixtureLabels } from './labels.ts';

/** A one-hand recording: an open hand held at `x`, with the fingertips a little apart. */
function recording(frames: number, x: (i: number) => number): SessionRecording {
  const hand = (i: number): TrackedHand => ({
    key: 'Right',
    handedness: 'Right',
    score: 0.95,
    landmarks: Array.from({ length: 21 }, (_, j) => ({
      x: x(i) + (j % 5) * 0.01,
      y: 0.5 + Math.floor(j / 5) * 0.02,
      z: 0,
    })),
  });
  return {
    version: 1,
    meta: {
      userAgent: 'test',
      recordedAt: '2026-12-03T00:00:00.000Z',
      videoWidth: 640,
      videoHeight: 480,
      tracker: 'worker',
      delegate: 'GPU',
      fps: 30,
    },
    frames: Array.from({ length: frames }, (_, i) => ({ frameId: i, captureTime: i * 33, hands: [hand(i)] })),
  };
}

describe('runBench', () => {
  const fixtures = new Map([
    [BENCH_STILL, recording(60, () => 0.4)],
    [BENCH_FAST, recording(60, (i) => 0.3 + 0.3 * Math.abs(Math.sin(i / 4)))],
  ]);
  const labels: FixtureLabels = {
    [BENCH_STILL]: { strokes: 0, pinched: [], still: [0, 2000], source: 'test', gestures: [] },
    [BENCH_FAST]: { strokes: 0, pinched: [], source: 'test', gestures: [] },
  };

  it('times every frame with the clock it is given, and scores every recording', () => {
    let t = 0;
    const result = runBench(fixtures, labels, () => (t += 0.5));
    expect(result.frames).toBe(120);
    expect(result.frameMs).toEqual({ p50: 0.5, p95: 0.5, max: 0.5 });
    // Each replay also reads the clock once before and once after: 121 steps of 0.5 for 60 frames.
    expect(result.fixtures[0]!.totalMs).toBe(60.5);
    expect(result.meanFrameMs).toBeCloseTo(121 / 120, 9);
    expect(result.fixtures.map((f) => f.name)).toEqual([BENCH_STILL, BENCH_FAST]);
    expect(result.fixtures.every((f) => f.score.strokes === 0)).toBe(true);
    expect(result.jitter.raw).toBeCloseTo(0, 9);
    expect(result.gestures.falseTriggers).toBe(0);
  });

  it('needs a label for every recording, and the still and fast ones', () => {
    expect(() => runBench(fixtures, {}, () => 0)).toThrow(/has no label/);
    expect(() => runBench(new Map([[BENCH_STILL, recording(5, () => 0.4)]]), labels, () => 0)).toThrow(/needs/);
  });
});
