# Benchmarks

Measured results only. Each section says how to reproduce it, the hardware it ran on, and what the numbers don't cover.

## Hand tracking: main thread vs worker

This benchmark decided [ADR 0003](adr/0003-hand-tracking-in-a-worker.md).

**Reproduce:** `pnpm --filter @afterglow/web bench:tracker`, or add `-- --stress` for 500 strokes on screen. The script builds and serves the app and opens it in headless Chrome, with a fake webcam showing a real hand ([`e2e/assets`](../apps/web/e2e/assets)). It runs `?bench=tracker` and saves the raw results to [`benchmarks/data`](benchmarks/data). You can also run the benchmark by hand: start the studio with `?bench=tracker`, start the camera, and press **Run benchmark**.

**Method:**

- Four 10-second blocks on the same camera stream, alternating main thread, worker, main thread, worker. Each block starts with a 2-second warm-up.
- Each block creates a fresh tracker and closes it afterwards, so only one MediaPipe instance exists at a time.
- The studio keeps rendering throughout, including bloom.
- Latency runs from the frame's camera capture time until its landmarks reach the main thread.
- "Main" is the main-thread time spent per camera frame.
- "Slow" is the share of rendered frames that took longer than 25 ms, which shows as visible jank at 60 Hz.

**Setup:**

|          |                                                                     |
| -------- | ------------------------------------------------------------------- |
| Machine  | MacBook Pro (Mac15,7), Apple M3 Pro, macOS 26.6.2                   |
| Browser  | Chrome 155.0.8059.12, headless, WebGL via ANGLE Metal (real GPU)    |
| Model    | MediaPipe Tasks `HandLandmarker` 1.0.1, float16 model, GPU delegate |
| Input    | Chrome fake webcam, 640x480 at 30 fps, one static hand              |
| Viewport | 1440x900 at 1x                                                      |

### Results

Empty scene, from [`tracker-2026-09-27-23-27-27.json`](benchmarks/data/tracker-2026-09-27-23-27-27.json):

| Block | Tracker | fps  | Latency p50 / p95 (ms) | Inference p50 (ms) | Main p50 / p95 (ms) | Render p95 (ms) | Slow |
| ----- | ------- | ---- | ---------------------- | ------------------ | ------------------- | --------------- | ---- |
| 1     | main    | 30.0 | 25.7 / 32.8            | 14.9               | 14.9 / 20.9         | 16.8            | 0.0% |
| 2     | worker  | 30.0 | 34.8 / 48.3            | 21.4               | 0.3 / 0.4           | 16.8            | 0.0% |
| 3     | main    | 30.0 | 26.6 / 33.0            | 15.1               | 15.1 / 20.9         | 16.8            | 0.0% |
| 4     | worker  | 30.0 | 29.3 / 35.1            | 17.6               | 0.3 / 0.5           | 16.7            | 0.0% |

500 strokes on screen, from [`tracker-stress-2026-09-27-23-28-27.json`](benchmarks/data/tracker-stress-2026-09-27-23-28-27.json):

| Block | Tracker | fps  | Latency p50 / p95 (ms) | Inference p50 (ms) | Main p50 / p95 (ms) | Render p95 (ms) | Slow  |
| ----- | ------- | ---- | ---------------------- | ------------------ | ------------------- | --------------- | ----- |
| 1     | main    | 30.0 | 26.5 / 31.1            | 14.0               | 14.0 / 17.0         | 16.8            | 0.0%  |
| 2     | worker  | 30.0 | 36.1 / 41.4            | 23.5               | 0.2 / 0.4           | 16.7            | 0.0%  |
| 3     | main    | 30.0 | 28.4 / 46.6            | 15.7               | 15.7 / 31.5         | 33.3            | 13.4% |
| 4     | worker  | 30.0 | 34.6 / 41.9            | 22.9               | 0.2 / 0.4           | 16.8            | 0.0%  |

Three earlier runs of the same benchmark, before the script was committed, gave consistent results. Main-thread cost was 13–20 ms per frame. One main-thread block in six janked, with 24% slow frames. The worker's median latency was within about 5 ms of the main thread's in the empty scene and about 10 ms higher with 500 strokes, with 0% slow frames in every block.

### Reading the results

- **Main-thread inference takes 14–16 ms per camera frame** in these runs (13–20 ms across all runs), nearly a whole 60 Hz frame budget. Rendering usually absorbs it, but 2 of 10 main-thread blocks across all runs produced visible jank.
- **The worker removes that cost.** The main thread spends about 0.3 ms per frame (capturing an `ImageBitmap` and posting it), and no worker block janked.
- **The price is latency.** Inference in the worker takes longer (18–24 ms against 14–16 ms), because it shares the GPU with rendering and receives frames as bitmaps rather than reading the video texture directly. The median cost is up to about 10 ms more capture-to-landmark latency, most with a heavy scene.
- **Frame capture is cheap.** `createImageBitmap` of a 640x480 video frame measured under 0.1 ms.

### What these numbers don't cover

- A real webcam adds its own exposure and transfer delay before the capture timestamp is available. Real hands also trigger palm re-detection when tracking is lost, which a static image never does.
- Headless Chrome paces frames differently from a visible window. The benchmark panel runs the same measurement in a normal browser.
- These results come from one machine. Integrated or older GPUs will be slower.

### Earlier findings that changed the design

The first version of the benchmark kept both MediaPipe instances alive at once. In that setup inference slowed to 31–38 ms, and the main-thread tracker janked 85% of frames. The first worker version also accepted a new frame only after the previous result had returned, so it sat idle until the next camera frame: it ran at 15.6 fps and skipped 143 frames in one block. Two changes fixed this:

- the benchmark now keeps one instance at a time;
- the worker tracker has a one-slot mailbox, where the newest waiting frame starts as soon as the worker is free.

After both changes, the worker tracked every frame at 30 fps.

## Rendering (Phase 3)

These results decided [ADR 0010](adr/0010-light-rendering.md).

**Reproduce:** `pnpm --filter @afterglow/web build && pnpm --filter @afterglow/web bench:render [-- --label NAME]`. It serves the production build and runs `?bench=render` in headless Chrome. The raw results are in [`benchmarks/data/render-*.json`](benchmarks/data).

|          |                                                                              |
| -------- | ---------------------------------------------------------------------------- |
| Machine  | MacBook Pro (Mac15,7), Apple M3 Pro                                          |
| Browser  | Chrome, headless, WebGL via ANGLE Metal (real GPU)                           |
| Viewport | 1440x900 at pixel ratio 2 (the studio's cap), fade off                       |
| Strokes  | `?stress=N`: 20 to 200 points each, sampled every 16 to 33 ms, mixed brushes |

**Method:**

- **Frame interval** is the time between animation frames. Headless Chrome caps it at 60 Hz, so it shows missed frames, not headroom.
- **CPU** is the time spent in each frame: syncing strokes, rendering, cursors.
- **CPU + GPU** renders each frame and then reads back one pixel, which waits for the GPU to finish. That is the real cost, and the headroom under 16.7 ms.
- **Draw calls** count every pass in the frame.

### Frame cost as the canvas fills

"Before" is the code at the start of Phase 3, and "after" its end. Neither batches strokes. The difference is within run-to-run noise.

| Strokes | Draw calls | Before: CPU p95 | Before: CPU + GPU p95 | After: CPU p95 | After: CPU + GPU p95 | Slow frames |
| ------- | ---------- | --------------- | --------------------- | -------------- | -------------------- | ----------- |
| 0       | 16         | 1.0 ms          | 8.8 ms                | 1.0 ms         | 8.7 ms               | 0%          |
| 100     | 116        | 1.6 ms          | 9.5 ms                | 1.4 ms         | 9.8 ms               | 0%          |
| 250     | 266        | 1.7 ms          | 9.2 ms                | 1.9 ms         | 11.3 ms              | 0%          |
| 500     | 516        | 2.4 ms          | 11.6 ms               | 2.9 ms         | 12.1 ms              | 0%          |
| 1000    | 1016       | 1.8 ms          | 12.6 ms               | 1.8 ms         | 12.4 ms              | 0%          |

- **The gate is met: 500 strokes at 60 FPS with no slow frames,** and even 1000 strokes use 12.4 ms of the 16.7 ms frame.
- **Most of the cost is fixed:** bloom and the darkroom composite at full Retina resolution take 8.7 ms on an empty canvas.
- **A thousand draw calls cost under 2 ms of CPU,** so batching strokes isn't worth its complexity yet.

### Other costs (after)

| Measure                                         | Result                               |
| ----------------------------------------------- | ------------------------------------ |
| Eraser dragged across 500 strokes, per step     | 0.4 ms p50, 7.2 ms p95 (20 steps)    |
| Frames right after each erase step (rebuilding) | 4.2 ms p95                           |
| Rebuilding a live stroke, once per input frame  | 0.1 ms at 500 points, 0.5 ms at 2000 |
| Moving and uploading all 4000 spark particles   | 0.1 ms a frame                       |

### Capture to ink on screen

Measured from the capture of the camera frame that changed the ink to the next animation frame after the render that drew it, which is when the ink is on screen. Only frames that change ink count.

The fake webcam's hand never pinches, so the full path can't be measured headlessly. It's measured in two halves:

| Part                                                                   | p50        | p95         |
| ---------------------------------------------------------------------- | ---------- | ----------- |
| Camera capture to landmarks on the main thread (worker tracker, above) | 29–35 ms   | 35–48 ms    |
| Landmarks to ink on screen (recording `03-fast-zigzag` played back)    | 28 ms      | 31 ms       |
| **Capture to ink**                                                     | **~60 ms** | **≤ 80 ms** |

- **The rendering half is about 1.5 display frames.** Input lands partway through a frame, the next frame draws it, and the one after shows it.
- **The total is a sum of the two halves.** The p95 total adds the two p95s, so it's an upper bound.
- **The live number with a real camera** is in the stats panel (H) as "Capture to ink on screen".

## Input pipeline on the recorded fixtures (Phase 2)

These results decided [ADR 0004](adr/0004-hand-identity-by-position.md) and [ADR 0005](adr/0005-pinch-detection.md).

**Reproduce:**

- `pnpm --filter @afterglow/fixtures eval`: the scoreboard for the current defaults.
- `eval --tune`: the pinch parameter sweep.
- `eval --filters`: the filter comparison.
- The Filter Lab (`/lab/` in the web app) shows the same jitter and lag for any recording and filter settings, with the signals plotted. An e2e test checks that it reproduces the numbers below.

Everything is computed offline from the recordings in [`fixtures/sessions`](../fixtures/sessions), scored against [`fixtures/labels.json`](../fixtures/labels.json). The golden snapshots in [`fixtures/golden`](../fixtures/golden) lock the results in CI.

**Data:** 15 sessions by one person, recorded in Safari 26.6 on the M3 Pro's built-in camera at 640x480, with 19–30 fps tracking. Three more (`16`–`18`), recorded on 2026-12-03, complete the gesture checks below. The stroke-detection tables cover the first 15.

- They include hard cases: low light (`07`, `14`) and wrist rotation (`08`, `15`).
- Six never pinch: a still hand, a relaxed hand, an open palm, a fist, two-finger swipes, and a two-hand frame (`01`, `09`–`13`).

That's a small dataset, so treat the numbers as a regression baseline, not a population estimate.

**Metrics:**

- **Recall** is the share of labeled pinched time during which the pen was down.
- **Precision** is the share of pen-down time that was really pinched.
- Both are time-weighted per frame.
- **Broken strokes** are strokes beyond the labeled count, per minute of labeled pinching.

### Stroke detection, before and after

"Phase 1" is the pipeline as it was: hands keyed by MediaPipe's label, tip-to-tip pinch at 0.25/0.35, One Euro (1.2, 8). "Current" is the default now:

- identity by position;
- the fingertip-pad pinch measure and the fist gate;
- the same thresholds for everyone, with no calibration: start below 0.30 for 3 frames, release above 0.40 for 100 ms, and a 250 ms rejoin window ([ADR 0007](adr/0007-no-calibration.md));
- One Euro (0.3, 16).

Recordings that pinch:

| Fixture                | Correct | Phase 1 strokes | Phase 1 recall | Current strokes | Current recall | Current precision |
| ---------------------- | ------- | --------------- | -------------- | --------------- | -------------- | ----------------- |
| `02-slow-circles`      | 1       | 1               | 0.99           | 1               | 0.99           | 1.00              |
| `03-fast-zigzag`       | 1       | 7               | 0.79           | **1**           | **0.97**       | 1.00              |
| `04-pinch-on-off`      | 7       | 7               | 0.89           | 7               | 0.88           | 0.82              |
| `05-hand-leaves-frame` | 2       | 3               | –              | **2**           | –              | –                 |
| `06-two-hands`         | 2 hands | 5 (2 hands)     | –              | 4 (2 hands)     | –              | –                 |
| `07-low-light`         | 1       | 0               | 0.00           | 0               | 0.00           | –                 |
| `08-rotated-hand`      | 1       | 4               | 0.38           | 3               | 0.47           | 1.00              |
| `14-low-light-2`       | 1       | 3               | 0.57           | **1**           | **0.95**       | 1.00              |
| `15-rotated-hand-2`    | 1       | 1               | 0.25           | 1               | 0.26           | 1.00              |

Recordings that never pinch. The pen should never go down. "Milestone A" is the first Phase 2 pipeline, which measured the thumb against two finger segments.

| Fixture           | Phase 1          | Milestone A      | Current |
| ----------------- | ---------------- | ---------------- | ------- |
| `01-still-hand`   | 0                | 0                | 0       |
| `09-relaxed-hand` | 0                | 1 stroke, 7.7 s  | 0       |
| `10-open-palm`    | 0                | 0                | 0       |
| `11-fist`         | 5 strokes, 3.7 s | 4 strokes, 9.2 s | 0       |
| `12-swipes`       | 0                | 0                | 0       |
| `13-frame`        | 0                | 0                | 0       |

| Summary                                                     | Phase 1 | Current   |
| ----------------------------------------------------------- | ------- | --------- |
| Mean pen-state F1 (13 labeled fixtures)                     | 0.727   | **0.835** |
| Broken strokes per minute of pinching, all held pinches     | 10.6    | **1.9**   |
| Broken strokes per minute, clean fixtures (`02`–`04`, `14`) | 15.3    | **0.0**   |
| Pen-down time on the fixtures that never pinch              | 3.7 s   | **0 s**   |

What changed, and what didn't:

- **Fast motion is fixed.** `03` draws as one stroke covering 97% of the pinch.
- **Nothing that isn't a pinch draws**, including a fist, where the thumb genuinely presses on the index finger.
- **The second low-light take works**: `14` draws as one stroke covering 95% of the pinch. The first take, `07`, draws nothing: its thumb pressed the side of the finger, which looks like a relaxed hand (ADR 0005).
- **Rotation is the largest gap** (26–47% coverage). MediaPipe's world landmarks don't help; ADR 0005 has the numbers.

These gaps are tracked as expected failures in the golden tests.

### Pinch parameters

The sweep covers 2,496 configurations: start thresholds from 0.18 to 0.36, with 2 or 3 frames to start, and release thresholds from 0.35 to 0.45. It ranks them by stroke-count errors, then by mean F1. A correct count whose strokes cover less than half the pinch still counts as an error: one short stroke isn't the stroke the user drew. Without that rule, the sweep preferred thresholds that avoid breaks only by drawing less, for example `08` as one stroke covering 11%.

Fewer errors and more coverage still pull against each other, so the sweep also prints the tradeoff front, the best mean F1 at each error count:

| Start | Frames to start | Release | Release timing | Rejoin | Errors | Mean F1         |
| ----- | --------------- | ------- | -------------- | ------ | ------ | --------------- |
| 0.18  | 3               | 0.42    | 4 frames       | none   | 3      | 0.797           |
| 0.27  | 2               | 0.45    | 100 ms         | 400 ms | 4      | 0.838           |
| 0.30  | 3               | 0.40    | 100 ms         | 250 ms | 4      | 0.835 (current) |

- **The defaults are chosen for other people's hands, not for the highest score** ([ADR 0007](adr/0007-no-calibration.md)). The start threshold is as loose as the recordings allow: at 0.30 a relaxed or open hand never draws, and neither does a hand closing into a fist, as long as the pen waits for 3 frames.
- **The 3-error row starts at 0.18**, well inside the recording author's own pinch range. That's the kind of fit that left other people unable to draw.
- **Release above 0.40 merges two of `04`'s pinches.** That's why the 0.45 row isn't used even though it scores higher: a user's separate strokes would join.
- **A 100 ms release** gets `03` right where a 3-frame release doesn't, and it doesn't depend on frame rate.

### Tool gestures

These results decided [ADR 0006](adr/0006-tool-gestures.md). Gestures are scored against labeled windows: each labeled gesture must be detected inside its window, and anything else detected is a false trigger.

| Recording                          | Labeled      | Detected | False triggers |
| ---------------------------------- | ------------ | -------- | -------------- |
| `11-fist`                          | 4 pauses     | 4        | 0              |
| `13-frame`                         | 3 refines    | 3        | 0              |
| `10-open-palm`                     | 3 menu opens | 1        | 1              |
| `12-swipes`                        | none         | none     | 0              |
| `16-open-palm-2`                   | 3 menu opens | 3        | 0              |
| `17-swipes-2`                      | none         | none     | 0              |
| `18-menu-select`                   | 1 menu open  | 1        | 0              |
| The 11 recordings without gestures | none         | none     | **0**          |

- **`10` falls short by design.** The palm never closes between raises, and a held pose fires once until it ends. **`16` shows re-arming works:** with the hand lowered or out of view between holds, each hold opens the menu.
- **`12` and `17` can't be scored**, because it isn't known which of their moves were swipes and which were returns. `17` was recorded to fix that, but the hand also winds up the other way before some swipes, and the return rule counts a wind-up as a swipe ([ADR 0006](adr/0006-tool-gestures.md)). **Swipes were then dropped** ([ADR 0017](adr/0017-no-swipe-gestures.md)): with them, `12` fired 3 redos and `17` 2 undos and 3 redos; now both check that two fingers moving sideways fires nothing.
- **`18` covers choosing from the menu with a real hand:** the menu opens, Size is highlighted, and the pinch opens its submenu. Neither of its pinches draws.
- **Nothing fires on any drawing recording**, including two hands drawing at once (`06`) and a hand leaving the frame (`05`).

### Smoothing filters

Jitter is measured on `01-still-hand` while it's held still (2.5–9.9 s): RMS of the pen point around its 1 s moving average, in px at 640x480. Lag is the delay that best aligns each filtered track with the raw track on `03-fast-zigzag`.

| Filter                          | Jitter (px) | Lag (ms) |
| ------------------------------- | ----------- | -------- |
| None (raw MediaPipe)            | 0.44        | 0        |
| EMA, τ 60 ms                    | 0.38        | 39       |
| EMA, τ 100 ms                   | 0.34        | 59       |
| Kalman, q 0.0005, r 1e-4        | 0.31        | 145      |
| Kalman, q 0.002, r 1e-4         | 0.39        | 115      |
| One Euro 1.2 / 8 (Phase 1)      | 0.30        | 26       |
| **One Euro 0.3 / 16 (default)** | **0.24**    | **20**   |
| One Euro 0.3 / 32               | 0.28        | 13       |

- **MediaPipe's own output is already steady**, at under half a pixel on a still hand.
- **One Euro gives the best trade-off by a wide margin**: 45% less jitter for 20 ms of lag.
- **A constant-velocity Kalman fits hand motion poorly.** Smoothing comparably costs 115–145 ms, and it overshoots a sudden stop by 27%. This is shown in its unit tests.
- **The first version of this metric was misleading.** It included the hand entering the frame, which showed smoothing as _adding_ jitter. Restricting it to the labeled still stretch fixed that.

## Shape snapping on air-drawn shapes (Phase 5)

These results set the thresholds in [ADR 0014](adr/0014-shape-snapping.md), which has the full table and the reasons for each change.

**Reproduce:** `pnpm --filter @afterglow/fixtures eval:shapes` prints the scoreboard. `--tune` sweeps the thresholds. `fixtures/src/shapes.test.ts` locks the result in CI.

**Data:** [`fixtures/shapes`](../fixtures/shapes), recorded with `?record=shapes` by one person (`p1`) in Safari 26.6 on the M3 Pro's built-in camera. It holds 35 shapes (six each of line, circle, ellipse, triangle, and one-stroke arrow, and five rectangles) and 12 loose strokes that must not snap.

| Thresholds                       | Shapes snapped right | Snapped as the wrong shape | Loose strokes snapped |
| -------------------------------- | -------------------- | -------------------------- | --------------------- |
| First, set on synthetic strokes  | 51% (18 of 35)       | 5 of 35                    | 0 of 12               |
| Current, set on these recordings | **80%** (28 of 35)   | **1 of 35**                | **0 of 12**           |

- **Recall by shape:** rectangles 5 of 5; lines, circles, ellipses, and triangles 5 of 6 each; arrows 3 of 6.
- **The current numbers are scored on the same strokes the thresholds were chosen on,** so they're optimistic. A second person's set is the real test.

## Doodle model (Phase 5)

The full report is [`ml/REPORT.md`](../ml/REPORT.md), and the decisions are in [ADR 0015](adr/0015-doodle-model.md).

**Reproduce:** `uv run afterglow-ml evaluate` in `ml/`, which writes [`ml/report/results.json`](../ml/report/results.json).

| Drawings                        | Model               | Top-1      | Top-3 | Guess shown and right | Guess shown and wrong |
| ------------------------------- | ------------------- | ---------- | ----- | --------------------- | --------------------- |
| Quick, Draw! test split, 80,000 | Augmented (shipped) | 94.6%      | 98.7% | 90.8%                 | 2.2%                  |
| Air-drawn, 36, by `p1`          | Augmented (shipped) | 94.4% (34) | 100%  | 94.4% (34)            | 0% (0)                |
| Quick, Draw! test split, 80,000 | Plain               | 95.7%      | 99.0% | 92.2%                 | 1.8%                  |
| Air-drawn, 36, by `p1`          | Plain               | 94.4% (34) | 100%  | 83.3% (30)            | 5.6% (2)              |

- **"Shown"** means the model's probability was at least 0.55, the point where the studio shows its guess.
- **Inference** takes about 0.04 ms per drawing on the M3 Pro's CPU.
- **Small sample:** 36 doodles from one person give a 95% confidence interval of about 82% to 98% around 94.4%.

## Refine (Phase 5)

These results back [ADR 0016](adr/0016-refine.md).

**Reproduce:** `pnpm --filter @afterglow/api smoke:refine -- --runs 20 [--svg out.svg]`. It needs `GEMINI_API_KEY` in `apps/api/.env`, and each run is one request on that key's quota. The script:

- sends a sketched house through the API's own `/refine` code to the real model;
- sends a 512x512 grayscale PNG of 3 strokes, the same one every run;
- paces the runs to fit the API's rate limit of 6 a minute.

**Method:** the time from the request entering `/refine` to the checked answer. That covers the upload to Gemini, the model's time, and the Zod and path checks. The API runs in the same process as the script, so the hop from a browser to the API isn't included.

|         |                                                   |
| ------- | ------------------------------------------------- |
| Machine | MacBook Pro (Mac15,7), Apple M3 Pro, home network |
| Model   | `gemini-3.5-flash-lite`, temperature 0.4          |
| Date    | 2026-12-02, 20 runs over 4 minutes                |

### Results

| Runs | Succeeded | p50    | p95 (the slowest run) |
| ---- | --------- | ------ | --------------------- |
| 20   | 20        | 1.41 s | 2.42 s                |

- **Every run returned valid line art.** The script stops at the first failure. Each of the last 12 runs, whose output was kept, answered "a house" in 3 paths at the first attempt.
- **The answer lands on the sketch.** It straightened the walls and roof and squared the door, and it extended the eave line to meet the walls:

  ![The sketch in grey under the refined answer in orange](benchmarks/refine-house.svg)

- **In the studio,** the refined strokes then draw themselves in, which takes up to 4 s more. The stats panel (H) shows the browser's own number as "Refine round trip", from sending the picture to having the art.

### What these numbers don't cover

- **One small sketch.** Bigger drawings get longer answers with more paths, which take longer to generate.
- **One network, at one time of day.** The provider's load varies, and the flagship models were overloaded when Refine's model was chosen (ADR 0016). The deployed API is measured again in Phase 7.
- **The browser's own work:** encoding the 1024x1024 PNG and uploading it to the API.

## Room sync (Phase 6)

These results back [ADR 0018](adr/0018-rooms.md).

**Reproduce:** `pnpm --filter @afterglow/realtime bench:sync [-- --url wss://host] [--runs N]`. Without `--url`, it starts a server in its own process.

**Method:**

- Two clients join one new room from the same process, so they share a clock.
- For each run, one client:
  - writes a finished stroke of 60 points to the document;
  - sends a live-stroke message of 3 points, which the server relays without storing.
- The script times each until the other client receives it.

**Setup:** MacBook Pro (Mac15,7), Apple M3 Pro, Node 22.20, 2026-12-03.

| Server                                                   | Runs | Finished stroke p50 / p95 | Live message p50 / p95 |
| -------------------------------------------------------- | ---- | ------------------------- | ---------------------- |
| In the same process (loopback)                           | 100  | 1.5 / 2.9 ms              | 0.5 / 1.0 ms           |
| The Docker image (`apps/realtime/Dockerfile`), localhost | 50   | 4.0 / 5.1 ms              | 1.5 / 2.1 ms           |
| Railway, Virginia (`iad`)                                | 100  | 94 / 179 ms               | 91 / 122 ms            |
| Railway, California (`sfo`)                              | 100  | 76 / 157 ms               | 73 / 116 ms            |
| Railway, California (`sfo`), again                       | 100  | 76 / 159 ms               | 71 / 157 ms            |

### What these numbers don't cover

- **Other places.** The local rows are the software's own cost: encoding, the server's relay, and decoding. In the Railway rows, both clients ran on one machine in the western US, so each change made one round trip from there to Railway and back. People elsewhere see their own round trip; a plain ping to Railway's edge took 41–93 ms from there.
- **Moving the server to California** (the owner's side of the country) took about 19 ms off the median. The rest is mostly the network between the clients and Railway.
- **The studio's own pacing.** It sends live strokes at most 30 times a second, so a point can wait up to 33 ms before it's sent, plus up to one display frame to draw.

## Core pipeline bench (Phase 7)

The whole input pipeline, timed per frame and scored against the labels, with budgets that fail CI on a regression.

**Reproduce:** `pnpm bench`, which runs in Node and times single frames. `pnpm bench -- --json` prints the full result, and the budgets are in [`fixtures/bench-budget.json`](../fixtures/bench-budget.json).

The same code runs in a browser at `/bench/`. Browsers round their clocks to about 0.1 ms, far coarser than one frame, so the page times each recording's whole replay and reports the average per frame.

**Method:**

- Every recording in [`fixtures/sessions`](../fixtures/sessions) goes through the pipeline: hand identity, smoothing, pinch detection, tool gestures, and the menu.
- A first pass warms up the JavaScript engine, and the second is timed.
- The jitter, lag, F1, and broken-stroke metrics are the ones described above.

**Setup:** MacBook Pro (Mac15,7), Apple M3 Pro, Node 22.20, 18 recordings (4,911 frames), 2026-12-03.

| Measure                                                        | Result                             | Budget                   |
| -------------------------------------------------------------- | ---------------------------------- | ------------------------ |
| Pipeline time per frame, p50 / p95 / max                       | 0.005 / 0.009 / 0.28 ms            | p95 at most 0.25 ms      |
| Still-hand jitter, raw and filtered                            | 0.44 and 0.24 px                   | filtered at most 0.25 px |
| Filter lag on fast motion                                      | 20 ms                              | at most 25 ms            |
| Pen-state F1, mean of the labeled recordings                   | 0.853                              | at least 0.84            |
| Broken strokes per minute, mean of the recordings with pinches | 1.30                               | at most 1.5              |
| Tool gestures                                                  | 12 of 14 detected, 1 false trigger | at most 1 false trigger  |

How the budgets are set:

- **The timing budget is generous** (about 25 times the result), because CI machines differ from this laptop. It catches a real slowdown, not noise. At 0.009 ms, the pipeline uses well under 0.1% of a 33 ms camera frame.
- **The other budgets sit just past today's results.** Those measures don't depend on the machine, so any change to the pipeline that makes them worse fails.
- **The one false trigger** is `10-open-palm`'s known gap ([ADR 0006](adr/0006-tool-gestures.md)).

These means differ slightly from the summary table in "Input pipeline on the recorded fixtures" above. That table covers the first 15 recordings, and its broken-stroke rate counts all held pinches together. This bench averages per recording over all 18.

## Initial download (Phase 7)

The JavaScript a browser must fetch before a page can run: the entry module and everything it preloads, gzipped at level 9. Everything else loads on demand, after the page is up: the studio and its Three.js renderer, MediaPipe, the doodle model, the room code, and the recordings.

**Reproduce:** `pnpm --filter @afterglow/web build && pnpm --filter @afterglow/web check:bundle`. CI runs the check after every build and fails above the brief's 250 KB budget.

| Page                          | Initial JS, gzipped |
| ----------------------------- | ------------------- |
| Studio and landing page (`/`) | 91.9 KB             |
| Filter Lab (`/lab/`)          | 89.9 KB             |
| Pipeline bench (`/bench/`)    | 87.6 KB             |

- **What's shared:** about 75 KB of each is shared: React and the parts of core every page uses.
- **The studio chunk** (the pipeline and the Three.js renderer) is 164 KB gzipped. It starts loading as soon as the page does, but the landing page's text and buttons don't wait for it.
- **Before that split** (Phase 7), the studio's first download was 261 KB, over budget.

## Soak (Phase 7)

The brief's bar: no console errors and no GPU leaks after 10 minutes of painting.

**Reproduce:** `pnpm --filter @afterglow/web build && pnpm --filter @afterglow/web test:soak`. It takes about 11 minutes, so it isn't part of `test:e2e`. `SOAK_MINUTES` changes the length.

**Method** ([`apps/web/e2e/soak.spec.ts`](../apps/web/e2e/soak.spec.ts)):

- The production build replays a recorded hand drawing circles (`02-slow-circles`, on a loop) in place of the camera, through the studio's whole pipeline, from the hand points to the renderer.
- Every 150 s, the hand is paused, which ends any stroke in progress, and the canvas is cleared. The geometries Three.js holds on the GPU (`renderer.info.memory.geometries`, shown in the stats panel) must come back to their count on a clear canvas.
- Any console error fails the test.

**Setup:** MacBook Pro (Mac15,7), Apple M3 Pro, Chrome 158, 2026-12-03.

**Result:** passed.

- **Geometries:** over 4 clears, 11 or 12 strokes were on the canvas before each, held in 13 to 15 geometries. After each clear, the count was back to 2, the same as on the clear canvas at the start.
- **Console errors:** none.

**What it doesn't cover:**

- **Other GPU resources:** it counts geometries. Textures and the JavaScript heap aren't checked.
- **Live tracking:** the recording stands in for the camera and MediaPipe, so the tracking worker isn't soaked.

## Lighthouse (Phase 7)

**Reproduce:** `pnpm --filter @afterglow/web build && pnpm --filter @afterglow/web test:lighthouse`. CI's Lighthouse job runs it on every push and keeps the reports as an artifact. The budgets are in [`apps/web/lighthouserc.cjs`](../apps/web/lighthouserc.cjs).

**Method:**

- Lighthouse 13.6, through Lighthouse CI 0.16.1, with the desktop preset: Afterglow is made for laptops and desktops.
- The production build, served locally, with 3 runs per page. The median run is reported. Every deploy runs the same audit on the site at Cloudflare (below).
- Chrome renders WebGL in software (SwiftShader), because CI machines have no GPU.

**Results** (CI: GitHub's Ubuntu 24.04 runner, Chrome 158, 2026-12-03, the median run):

| Page                 | Performance | Accessibility | Best practices | SEO | First paint | Largest paint | Layout shift | Blocking time |
| -------------------- | ----------- | ------------- | -------------- | --- | ----------- | ------------- | ------------ | ------------- |
| Landing page (`/`)   | 73          | 100           | 100            | 100 | 0.4 s       | 0.4 s         | 0            | 730 ms        |
| Filter Lab (`/lab/`) | 100         | 100           | 100            | 100 | 0.4 s       | 0.4 s         | 0.026        | 0 ms          |

- **The landing page's blocking time is its renderer starting in software.** The page draws its hero with WebGL from the start, and compiling the shaders in SwiftShader holds the main thread for most of a second.
- **With a GPU,** on the M3 Pro laptop (the same build, without the SwiftShader flags), the landing page scored 100 in 3 runs of 3, with no blocking time. First paint came at 0.24–0.37 s.
- **The hero's start is marked** (`hero-start`). In CI's median run, it started 0.45 s after navigation; on the laptop's GPU, after 0.10–0.13 s. A missing mark means the renderer or the hero didn't run, and that fails the job. Without it, a browser that fell back to the "can't run the light renderer" message would score better, not worse.

**On the live site** (Cloudflare, audited from CI's runner, 2026-12-03, the median run). Each deploy audits its version at that version's own address, with the same budgets, before it goes live ([ADR 0019](adr/0019-hosting.md)). The first deploy, which Cloudflare requires to go live directly, was audited once live:

| Page                 | Performance | Accessibility | Best practices | SEO | First paint | Largest paint | Layout shift | Blocking time |
| -------------------- | ----------- | ------------- | -------------- | --- | ----------- | ------------- | ------------ | ------------- |
| Landing page (`/`)   | 75          | 100           | 100            | 100 | 0.26 s      | 0.26 s        | 0            | 649 ms        |
| Filter Lab (`/lab/`) | 100         | 100           | 100            | 100 | 0.27 s      | 0.27 s        | 0.047        | 2 ms          |

- **Best practices stays at 100 with the live site's headers,** its Content-Security-Policy included.
- **The hero started 0.76 s after navigation.**

**Budgets** (each fails CI):

- **Every page:** accessibility, best practices, and SEO at 100. First paint within 1.8 s, the largest paint within 2.5 s, and layout shift under 0.1: Google's "good" thresholds.
- **At a deploy's version address,** which Cloudflare marks noindex, SEO's crawlability audit is left out, and every other SEO audit must pass.
- **The landing page:** performance at least 60, and the hero starting within 2 s.
- **The Filter Lab:** performance at least 90.

**Before** (earlier in Phase 7): the pages loaded their fonts from Google Fonts, whose stylesheet blocked the first paint (an estimated 330 ms), and they had no description for search results (SEO 90). The fonts now ship with the app ([`packages/ui/src/fonts`](../packages/ui/src/fonts/README.md)).

**What these numbers don't cover:**

- **Phones:** the mobile preset, with a slowed phone CPU and network, isn't run.
- **The camera:** Lighthouse loads the landing page and the Filter Lab. Starting the camera downloads the 8 MB hand model, which these runs don't measure.
