# Recorded hand sessions

Each file is one recorded session: the raw (unfiltered) hand landmarks MediaPipe produced for every camera frame, with capture timestamps. **Only the 21 landmark points per hand are stored, never images or video.**

Fixtures make the input pipeline testable without a camera. They drive the filter and gesture tests, the Filter Lab, the benchmarks, and end-to-end tests. Replay one in the studio with `?fixture=<name>`, for example `?fixture=04-pinch-on-off`.

## Format

`SessionRecording` from `packages/core/src/session.ts`, validated by `parseSessionRecording`:

- `version`: always `1`.
- `meta`: browser user agent, video size, measured tracking rate, tracker (`worker` or `main`) and delegate, recording time, and the scenario id and instructions.
- `frames`: `{ frameId, captureTime, hands }`, where `captureTime` is in milliseconds from the first frame. Each hand has a `key`, a `handedness` (already corrected for the mirrored view), a `score`, and 21 `landmarks` in MediaPipe's normalized image coordinates (unmirrored), rounded to 5 decimals.
- Recordings from `09` on also store `world`: MediaPipe's 21 world landmarks per hand, metric 3D coordinates in meters centered on the hand, rounded to 4 decimals.

## The recordings

Recorded with the guided capture panel: `01`–`08` and `09`–`15` in two sessions on 2026-09-28, and `16`–`18` on 2026-12-03 to complete the gesture checks. Setup: Safari 26.6.2 on an Apple M3 Pro MacBook Pro, the built-in camera at 640x480, and the worker tracker on the GPU. Tracking ran at 22–30 fps in the first session, 19–24 fps in the second, and about 22 fps in the third. Safari reports timestamps at 1 ms resolution.

"Correct result" is what the pipeline should produce, confirmed against the recording and with the person who performed it. Machine-readable labels, including labeled pinch intervals, are in [`../labels.json`](../labels.json). "Phase 1 pipeline" is what the Phase 1 filter and pinch detector produced. Current results, as of Phase 2, are in [`docs/benchmarks.md`](../../docs/benchmarks.md) and locked by the golden snapshots in [`../golden`](../golden).

| File                        | Performed                                                                                                        | Correct result                                                          | Phase 1 pipeline                                     |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------- |
| `01-still-hand.json`        | One open hand held still, no pinch                                                                               | 0 strokes                                                               | 0 strokes                                            |
| `02-slow-circles.json`      | Pinch, 3 slow circles, pinch held to the end                                                                     | 1 stroke                                                                | 1 stroke                                             |
| `03-fast-zigzag.json`       | Pinch held through fast zigzags                                                                                  | 1 stroke                                                                | **7 strokes**: speed spikes the ratio past exit      |
| `04-pinch-on-off.json`      | 7 pinch-and-release cycles (the instruction said 5; the data shows 7 clearly)                                    | 7 strokes                                                               | 7 strokes                                            |
| `05-hand-leaves-frame.json` | Draw, leave the frame while pinched, return, draw again                                                          | 2 strokes: before leaving and after return                              | 3 strokes, 1 ending with `handLost`                  |
| `06-two-hands.json`         | Both hands drawing, partly at the same time                                                                      | Strokes from 2 hands                                                    | 5 strokes from 2 hand keys; 6 handedness label swaps |
| `07-low-light.json`         | One slow line in a dim room, pinched firmly                                                                      | 1 stroke                                                                | **0 strokes**: ratio never below 0.4, hand drops out |
| `08-rotated-hand.json`      | Pinch held while rotating the wrist sideways and down                                                            | 1 stroke                                                                | **4 strokes**: ratio reads 0.5–0.7 as the palm turns |
| `09-relaxed-hand.json`      | A relaxed, loosely curled hand moving around, no pinch                                                           | 0 strokes                                                               | 0 strokes                                            |
| `10-open-palm.json`         | An open palm held up for 2 s, 3 times                                                                            | 0 strokes                                                               | 0 strokes                                            |
| `11-fist.json`              | A fist held for 2 s, 3 times                                                                                     | 0 strokes                                                               | **5 strokes**: a fist reads as a pinch               |
| `12-swipes.json`            | Two fingers up, swiping left 3 times, then right 3 times                                                         | 0 strokes                                                               | 0 strokes                                            |
| `13-frame.json`             | Both hands framing with thumbs and index fingers, 3 times                                                        | 0 strokes                                                               | 0 strokes                                            |
| `14-low-light-2.json`       | A second low-light take: one slow line, pinched firmly                                                           | 1 stroke                                                                | **3 strokes**, covering 57% of the pinch             |
| `15-rotated-hand-2.json`    | A second rotation take: pinch held while the palm turns sideways and down                                        | 1 stroke                                                                | 1 stroke covering 25% of the pinch                   |
| `16-open-palm-2.json`       | An open palm held 3 times, the hand lowered or out of view in between, and one firm pinch while the menu is open | The menu opens 3 times; nothing draws                                   | Recorded after Phase 1                               |
| `17-swipes-2.json`          | Two-finger swipes, asked for as 3 left then 3 right, each brought back                                           | Not exactly defined: the hand winds up before some swipes (labels.json) | Recorded after Phase 1                               |
| `18-menu-select.json`       | Open the gesture menu, choose Size, then pinch again                                                             | The menu opens once and Size opens its submenu; nothing draws           | Recorded after Phase 1                               |

## What the recordings revealed

- **Fast motion breaks strokes.** While the pinch is held, the ratio spikes from about 0.15 to 0.3–0.4 during quick moves, which crosses the exit threshold (0.35) for two frames (`03`).
- **Rotation inflates the pinch ratio.** With the palm turned away, MediaPipe's fingertip estimates separate even though the fingers touch (`08`).
- **Low light degrades both detection and landmarks.** The hand is found in 71% of frames, and the ratio never reads below 0.4 during a firm pinch (`07`).
- **A relaxed hand rests its thumb on the index finger.** It touches the middle segment rather than the fingertip pad, so a measure that counts the middle segment draws on a relaxed hand (`09`).
- **A fist reads as a pinch on every distance measure.** The thumb genuinely presses on the index finger. Only the curl of the other three fingers tells a fist apart (`11`).
- **World landmarks don't fix rotation.** In metric 3D, a rotated pinch (`15`) reads as far apart as a relaxed hand (`09`). MediaPipe mispredicts the hidden fingertips in 3D too.
- **Handedness labels aren't stable identities.** A single hand can switch between `Left` and `Right` when it's re-detected, and two hands can briefly share a label (`01`, `05`, `06`, `07`). The pipeline keys per-hand state by label, so a swap mid-stroke would end the stroke. Phase 2 should track hands by position instead.

## Recording new fixtures

Open the studio with `?record=fixtures`, start the camera, and use the panel: each scenario has a 3-second countdown and a fixed length, and it downloads with the right file name. For ad-hoc recordings, press **R** in the studio to start and stop. Replay a recording with `?fixture=<name>` to check it before committing.
