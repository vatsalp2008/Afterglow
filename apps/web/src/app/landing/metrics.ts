// The measured numbers on the landing page and in the README: every one comes from
// docs/benchmarks.md or ml/REPORT.md, where its method, hardware, and caveats are.
// A test checks the README quotes the same results.

export const REPO_URL = 'https://github.com/vatsalp2008/Afterglow';
const BENCHMARKS = `${REPO_URL}/blob/main/docs/benchmarks.md`;

export interface Metric {
  name: string;
  /** The measured result, as shown. */
  result: string;
  /** How it was measured, in a few words. */
  method: string;
  /** Where the method and the full numbers are. */
  href: string;
}

export const METRICS: readonly Metric[] = [
  {
    name: 'Hand tracking',
    result: '30 frames a second, 29–35 ms from camera to hand points',
    method: 'Median, MediaPipe in a background thread',
    href: `${BENCHMARKS}#hand-tracking-main-thread-vs-worker`,
  },
  {
    name: 'Camera to light on screen',
    result: 'About 60 ms (80 ms at worst, p95)',
    method: 'From the frame’s capture time to the frame that shows its ink',
    href: `${BENCHMARKS}#capture-to-ink-on-screen`,
  },
  {
    name: 'Rendering',
    result: '500 strokes at 60 frames a second',
    method: '12.1 ms per frame at p95, CPU and GPU together',
    href: `${BENCHMARKS}#rendering-phase-3`,
  },
  {
    name: 'Steadiness',
    result: 'Jitter 0.44 → 0.24 px, with 20 ms of lag',
    method: 'A still hand and fast zigzags, One Euro filter',
    href: `${BENCHMARKS}#smoothing-filters`,
  },
  {
    name: 'Unbroken strokes',
    result: '10.6 → 1.9 breaks per minute of pinching',
    method: 'Recorded hands, against labeled pinches',
    href: `${BENCHMARKS}#stroke-detection-before-and-after`,
  },
  {
    name: 'Shape snapping',
    result: '80% of air-drawn shapes, with no false snaps',
    method: '47 strokes drawn in the air, by one person',
    href: `${BENCHMARKS}#shape-snapping-on-air-drawn-shapes-phase-5`,
  },
  {
    name: 'Doodle guesses',
    result: '94.6% of 80,000 doodles; 34 of 36 drawn in the air',
    method: 'Quick, Draw! test drawings, then air drawings',
    href: `${REPO_URL}/blob/main/ml/REPORT.md`,
  },
  {
    name: 'Refine',
    result: '1.4 s round trip',
    method: 'Median of 20 requests through the API',
    href: `${BENCHMARKS}#refine-phase-5`,
  },
  {
    name: 'Painting together',
    result: '76 ms for a stroke to reach a friend',
    method: 'Median, through the rooms server in California',
    href: `${BENCHMARKS}#room-sync-phase-6`,
  },
  {
    name: 'First download',
    result: '90 KB of JavaScript',
    method: 'Gzipped, before the renderer loads; checked in CI',
    href: `${BENCHMARKS}#initial-download-phase-7`,
  },
];
