# Afterglow build plan

The full project is roughly 25 to 30 working days across eight phases. A prototype came first, to confirm the look, the interaction, and the scope before investing in the full architecture.

## Status

| Phase                  | Goal                                                                                                                                                 | Status                                                                                                                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P Prototype            | Prove the look and the pinch interaction with the real stack                                                                                         | Done                                                                                                                                                                                    |
| 0 Foundation           | pnpm + Turborepo monorepo, strict TS, lint, Vitest, Playwright, CI, ADRs; prototype code moves into its packages                                     | Done                                                                                                                                                                                    |
| 1 Tracking + recorder  | Worker-hosted `HandLandmarker` behind a `HandTracker` interface, session recorder, 8 fixtures, ADR on worker vs main thread                          | Done                                                                                                                                                                                    |
| 2 Signal + interaction | Filters (EMA, Kalman, One Euro), gesture state machine with tool gestures, golden replay tests, calibration (later removed, ADR 0007), Filter Lab v1 | Built; at the gate for review. Recording `16` confirms the menu re-arms; `17` shows a wind-up before a swipe fires the opposite action, a decision for the owner (ADR 0006)             |
| 3 Light rendering      | Ribbon and sparks brushes, merged geometry for 500 strokes at 60 FPS, latency measurement                                                            | Built; gate met (ADR 0010): 500 strokes at 60 FPS, capture to ink ~60 ms                                                                                                                |
| 4 Studio UX            | Radial menu, command history, exports, pointer and touch fallback, e2e tests with a fixture tracker                                                  | Built; at the gate for review: hands, mouse, touch, and keyboard (ADRs 0009, 0012, 0013). Dwell mode dropped                                                                            |
| 5 Intelligence         | Shape snapping, Quick, Draw! model and report, Refine API                                                                                            | Built; gate met, at review: snapping 80% on air-drawn shapes with no false snaps, doodles 94% on Quick, Draw! and 34 of 36 air-drawn, refine 1.4 s p50 (ADRs 0014–0016, `ml/REPORT.md`) |
| 6 Rooms                | Yjs and realtime server, remote cursors, per-user undo                                                                                               |                                                                                                                                                                                         |
| 7 Launch               | Landing hero, bench page, budgets, deploys, README                                                                                                   |                                                                                                                                                                                         |

**Scope recommendation:** phases 0 to 4 plus Filter Lab are already a strong, complete portfolio piece. Treat phase 5 (ML and Refine) and phase 6 (rooms) as independent add-ons that can be reordered or dropped after phase 4.

## What the prototype established

- Darkroom video, additive neon ribbons, strokes-only bloom, and the long-exposure fade deliver the intended look.
- MediaPipe Tasks `HandLandmarker` with One Euro filtering and pinch hysteresis makes a usable pen.
- The quiet edge dock, palette, and type work as the design direction.
- Timelapse replay, PNG still, and WebM export are cheap once strokes carry timestamps.

## Where current libraries or facts differ from the original assumptions

1. **TypeScript is pinned to 6.0.3, not 7.** TypeScript 7's native compiler doesn't yet expose the API that typescript-eslint needs for type-aware linting. See ADR 0002.
2. **Other versions are newer than assumed.** `@mediapipe/tasks-vision` is at 1.0.1 (the `HandLandmarker` API is unchanged from 0.10.x), with Vite 8, Vitest 5, React 19.3 and three r186. All are pinned exactly.
3. **MediaPipe's `z` does not measure distance to the camera.** It's depth relative to the wrist, so it tells you whether a finger points toward the lens, not whether the hand moved closer. Apparent hand size is used as the "closer is brighter and thicker" signal instead, relative to the hand's usual size, so it needs no calibration (ADR 0011).
4. **Handedness labels assume a mirrored image.** The tracker feeds the unmirrored camera frame, so labels are swapped in the adapter. Two hands can also receive the same label, and keying tolerates that.
5. **`requestVideoFrameCallback` `captureTime` is not available everywhere.** Where it's missing, the tracker falls back to the callback time and the HUD says so, instead of reporting a misleading latency.
6. **The two-hand "frame" gesture for Refine is verified.** Framing with index fingers up and thumb tips together was detected 3 times out of 3 in `13-frame`, with no false triggers on any other recording, so it stays (ADR 0006).
7. **There is no dwell mode.** The brief asked for dwell-to-select for people who can't pinch. The owner decided against it: menu items are chosen by pointing and pinching, and the mouse, touch, and keyboard reach every control (ADR 0013).
8. **Refine uses Google's Gemini, not Anthropic's API.** The owner chose Gemini and supplies its key. The model sits behind a small interface, so the provider can change (ADR 0016).
