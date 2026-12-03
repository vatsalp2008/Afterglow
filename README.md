# Afterglow

Paint with light, using nothing but your hands. Afterglow is a real-time light-painting studio in the browser: pinch your thumb and index finger in front of your webcam, and you draw glowing trails, like a long-exposure photograph.

<img src="docs/media/afterglow-hero.webp" width="720" alt="A night scene of a moon, stars, a cloud, a flower, a cat, a house and a tree, drawing itself in glowing neon lines">

_The landing page's hero: a scene drawn in the air with Afterglow, replayed live by its own renderer._

Video from your camera is processed on your device and never uploaded.

**Try it:** [afterglow.vatsalp2008.workers.dev](https://afterglow.vatsalp2008.workers.dev), in Chrome or Edge with a webcam, or with a mouse or a touch screen. Refine is off on the live site for now.

## What it does

- **Paint with your hands.** Pinch to draw and open your fingers to lift the pen. Both hands can draw at once. Bringing your hand closer makes the line brighter and thicker.
- **Light brushes.** Neon, a ribbon nib that twists as you turn your hand, sparks that throw off particles, and matte ink. Everything renders with bloom on the light alone, over a darkroom view of your camera.
- **Hands-only control.**
  - Hold up an open palm for the gesture menu, then point and pinch to choose.
  - A fist pauses drawing.
  - Framing with both hands asks Refine to redraw the drawing.
- **Shape snapping.** Rough lines, circles, ellipses, rectangles, triangles, and one-stroke arrows snap to clean ones as you finish them. Undo keeps what you drew.
- **Doodle guesses.** A small model trained on Google's Quick, Draw! guesses what you drew ("Looks like a house?"), on your device.
- **Refine.** It redraws your sketch as clean line art, from a picture of your strokes only (Google Gemini).
- **Paint together.** Share a room's link, and up to 8 people draw on one canvas, each with their own glowing cursor. Each person changes and undoes only their own strokes.
- **Keep it.** Replay the drawing as a timelapse, record that as a video, save a long-exposure PNG or an SVG, or save a drawing file to open later.
- **No camera needed.** The mouse, touch, a stylus, and the keyboard reach every tool.

## How it works

Everything runs in the browser, on every camera frame:

1. **Camera:** `requestVideoFrameCallback` hands over each frame with its capture time. Latency is always measured from that time.
2. **Hand tracking:** MediaPipe's `HandLandmarker` finds 21 points on each hand, in a Web Worker, so the page stays smooth ([ADR 0003](docs/adr/0003-hand-tracking-in-a-worker.md)).
3. **Smoothing:** a One Euro filter on every landmark removes jitter without adding much lag ([benchmarks](docs/benchmarks.md#smoothing-filters)).
4. **Gestures:** state machines decide when the pen is down (pinch hysteresis, a fist gate) and spot the tool gestures ([ADR 0005](docs/adr/0005-pinch-detection.md), [ADR 0006](docs/adr/0006-tool-gestures.md)).
5. **Strokes:** points become Catmull-Rom curves. When a stroke ends, the $1 recognizer and geometric fits may snap it to a clean shape ([ADR 0014](docs/adr/0014-shape-snapping.md)).
6. **Light:** Three.js draws each stroke with additive blending, blooms the light layer alone, and composites it over the darkroom-treated camera ([ADR 0010](docs/adr/0010-light-rendering.md)).

The pure logic (coordinate spaces, filters, gesture state machines, strokes, history, snapping) lives in `packages/core`, which never reads a clock or touches the DOM. That's what lets recorded hand sessions replay deterministically in tests and benchmarks.

```mermaid
flowchart LR
  CAM[Camera] -->|frames, capture time| TRK[Hand tracking<br/>MediaPipe, Web Worker]
  TRK --> FLT[One Euro filter]
  FLT --> GST[Pen and gesture<br/>state machines]
  GST --> STK[Strokes<br/>curves, snapping]
  STK --> STORE[(Stroke store<br/>undo, redo)]
  STORE --> REN[Light renderer<br/>Three.js, bloom]
  STORE <-->|rooms| SYNC[Yjs document<br/>Hocuspocus server]
  STORE -->|28x28 raster| ML[Doodle model<br/>onnxruntime-web]
  STORE -->|strokes-only PNG| API[Refine API<br/>Gemini]
```

More in [docs/architecture.md](docs/architecture.md), and every non-trivial decision is an ADR in [docs/adr](docs/adr).

## Measured numbers

Measured on an Apple M3 Pro laptop with recorded hands. Each row links to its method, hardware, and caveats.

| What                      | Result                                                  | How                                                                                                          |
| ------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Hand tracking             | 30 frames a second, 29–35 ms from camera to hand points | [Median, MediaPipe in a background thread](docs/benchmarks.md#hand-tracking-main-thread-vs-worker)           |
| Camera to light on screen | About 60 ms (80 ms at worst, p95)                       | [From the frame's capture time to the frame that shows its ink](docs/benchmarks.md#capture-to-ink-on-screen) |
| Rendering                 | 500 strokes at 60 frames a second                       | [12.1 ms per frame at p95, CPU and GPU together](docs/benchmarks.md#rendering-phase-3)                       |
| Steadiness                | Jitter 0.44 → 0.24 px, with 20 ms of lag                | [A still hand and fast zigzags, One Euro filter](docs/benchmarks.md#smoothing-filters)                       |
| Unbroken strokes          | 10.6 → 1.9 breaks per minute of pinching                | [Recorded hands, against labeled pinches](docs/benchmarks.md#stroke-detection-before-and-after)              |
| Shape snapping            | 80% of air-drawn shapes, with no false snaps            | [47 strokes drawn in the air, by one person](docs/benchmarks.md#shape-snapping-on-air-drawn-shapes-phase-5)  |
| Doodle guesses            | 94.6% of 80,000 doodles; 34 of 36 drawn in the air      | [Quick, Draw! test drawings, then air drawings](ml/REPORT.md)                                                |
| Refine                    | 1.4 s round trip                                        | [Median of 20 requests through the API](docs/benchmarks.md#refine-phase-5)                                   |
| Painting together         | 76 ms for a stroke to reach a friend                    | [Median, through the rooms server in California](docs/benchmarks.md#room-sync-phase-6)                       |
| First download            | 92 KB of JavaScript                                     | [Gzipped, before the renderer loads; checked in CI](docs/benchmarks.md#initial-download-phase-7)             |

Two more pages show the work behind these:

- **The Filter Lab** (`/lab/`) plots the smoothing filters on recorded hands.
- **The pipeline bench** (`/bench/`) replays every recording through the pipeline in your browser. `pnpm bench` runs the same bench in CI, with budgets.

## Run it

You need Node 22.18 or later and pnpm 11.

```sh
pnpm install
pnpm dev
```

`pnpm dev` starts three things:

- **The studio:** open the URL Vite prints, in Chrome or Edge.
- **The Refine API:** to use Refine, copy `apps/api/.env.example` to `apps/api/.env` and add a Gemini API key. Without one, the studio says Refine isn't set up.
- **The rooms server,** on port 1234.

The first camera start downloads the hand-tracking model, about 8 MB.

Developer URLs:

- `?fixture=<name>` replays a recorded hand session instead of the camera.
- `?record=fixtures`, `?record=shapes`, and `?record=doodles` record labeled data.
- `?bench=tracker` and `?bench=render` run the tracking and rendering benchmarks.
- `?stress=500` loads 500 synthetic strokes.

## Testing

```sh
pnpm lint && pnpm typecheck && pnpm test   # unit tests, with coverage for core and collab
pnpm bench                                 # the pipeline bench, against its budgets
pnpm build && pnpm test:e2e                # Playwright against the production build
cd ml && uv sync && uv run ruff check . && uv run mypy && uv run pytest
```

CI runs all of it on every push and pull request. It also:

- checks the initial download budget;
- runs the mouse, keyboard, and landing-page tests in Firefox and Edge;
- runs Lighthouse on the landing page and the Filter Lab, against budgets ([results](docs/benchmarks.md#lighthouse-phase-7));
- checks that the gesture state diagram matches the code;
- deploys main to Cloudflare once everything else passes. Each build goes up as a version with its own address, is checked there (pages, headers, Lighthouse), and only then goes live ([deployment](docs/deployment.md)).

The tests include:

- **Golden replays** of 18 recorded hand sessions;
- **A convergence test** where three people edit a room at once and always end with the same drawing;
- **End-to-end tests:** two browsers painting together through the real rooms server, and the real MediaPipe model on a fake camera;
- **A soak test:** a recorded hand paints for ten minutes, with no console errors, and the GPU's geometries come back to their starting count after every clear (`pnpm --filter @afterglow/web test:soak`, [results](docs/benchmarks.md#soak-phase-7)).

## Tech stack

- **Languages:** TypeScript 6, in a pnpm and Turborepo monorepo.
- **Studio:** React 19 and Vite 8, with zustand for UI state only. The real-time pipeline never goes through React.
- **Tracking:** MediaPipe Tasks (`@mediapipe/tasks-vision` 1.0.1), in a Web Worker.
- **Rendering:** Three.js r186.
- **Machine learning:** PyTorch for training, and ONNX with onnxruntime-web 1.30 in the browser, int8.
- **Rooms:** Yjs 13.6 with Hocuspocus 4.9, and Node's built-in SQLite, deployed on Railway.
- **Refine API:** Hono 4 and Zod 4, with Google Gemini.
- **Hosting:** the site on Cloudflare Workers, as static files with a Content-Security-Policy; the rooms server on Railway ([deployment](docs/deployment.md)).
- **Tests:** Vitest 5, Playwright 1.63, and pytest.

## Limitations

- **All the hand data comes from one person.** The fixtures, the pinch thresholds, and the air-drawn test sets are all one person's hands. Other hands and cameras may behave differently.
- **Some poses are hard.** A hand rotated sideways registers only 26–47% of a held pinch, and dim light weakens tracking ([benchmarks](docs/benchmarks.md#stroke-detection-before-and-after)).
- **Shape snapping and doodle accuracy are measured on small sets:**
  - **Snapping's thresholds** were chosen on the same 47 strokes they're scored on.
  - **The air-drawn doodle accuracy** rests on 36 doodles.
- **Refine needs the network and a Gemini key,** and the same sketch can come back a little different each time. It's off on the live site for now.
- **Rooms:**
  - **Access:** anyone with a room's link can join; links are unguessable, but they're the only access control.
  - **Expiry:** rooms are kept for 30 days after their last change.
  - **Wake-up:** the free-plan server sleeps when nobody is connected, so the first person back waits a few seconds.
- **Browsers:** it's built in Chrome on a laptop. Firefox and Edge pass the mouse, keyboard, and landing-page tests in CI, but hand tracking has been measured only in Chrome. Safari and phones aren't verified.

## Repository

| Path                                     | What it is                                                                                        |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------- |
| [`apps/web`](apps/web)                   | The studio, landing page, Filter Lab, and pipeline bench (Vite + React)                           |
| [`apps/api`](apps/api)                   | The Refine API (Hono)                                                                             |
| [`apps/realtime`](apps/realtime)         | The rooms server (Hocuspocus), with its deployment notes                                          |
| [`packages/core`](packages/core)         | Pure pipeline logic: filters, gestures, strokes, history, snapping                                |
| [`packages/tracking`](packages/tracking) | Camera and MediaPipe hand tracking                                                                |
| [`packages/render`](packages/render)     | The Three.js light renderer                                                                       |
| [`packages/collab`](packages/collab)     | Rooms: shared strokes, live strokes, and presence (Yjs)                                           |
| [`packages/ui`](packages/ui)             | Design tokens and UI primitives                                                                   |
| [`ml`](ml)                               | Doodle model training and its [report](ml/REPORT.md) (Python)                                     |
| [`fixtures`](fixtures)                   | Recorded hand sessions and labeled air-drawn sets                                                 |
| [`docs`](docs)                           | [Architecture](docs/architecture.md), [decisions](docs/adr), and [benchmarks](docs/benchmarks.md) |

The roadmap and its status are in [`PLAN.md`](PLAN.md).
