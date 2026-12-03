# 0014: Shape snapping: $1 proposes, geometry confirms

- Status: accepted
- Date: 2026-10-01
- Revised: 2026-12-03, thresholds set on air-drawn shapes (Evidence)

## Context

The brief's Phase 5 asks for shape snapping with "the $1 recognizer and geometric fits", with accuracy measured on air-drawn shapes.

Shapes drawn in the air are rough in particular ways:

- lines wobble;
- corners come out rounded;
- the hand overshoots where a closed shape should end.

Snapping is on by default, so the two kinds of mistake cost different amounts. A rough circle left as drawn is no worse than drawing with snapping off. A heart that turns into a circle is a surprise, and the person has to undo it.

## Decision

1. **Six shapes, one stroke at a time:** line, circle, ellipse, rectangle, triangle, and an arrow drawn in one stroke. Shapes drawn in several strokes aren't joined.

2. **When a stroke ends** (`packages/core/src/stroke/snap/snap.ts`):
   1. **Too small to snap:** strokes shorter than 60 canvas units (the frame is 1000 tall), or with fewer than 3 points, stay as drawn.
   2. **Lines from geometry alone.** A stroke is a line when a total-least-squares line fits it within 2.5% of its length (RMS), and its chord is at least 80% of its path length. The fit is what keeps curves out. The chord only keeps out strokes that fold back on themselves, so it allows the small hooks where a pinch starts and stops. The ends are projected onto the fitted line.
   3. **Closed or open.** A stroke is closed when, in its last third, it comes back within 20% of its bounding box's diagonal of where it started. It's cut at the point nearest the start, which trims an overshoot.
   4. **$1 proposes** ([Wobbrock, Wilson and Li, 2007](https://depts.washington.edu/acelab/proj/dollar/index.html)). The stroke is compared with templates for circle, rectangle, triangle, and arrow.
      - **The templates are generated, not recorded.** That way, snapping recognizes exactly the shapes it draws, and no one person's drawing style is built in.
      - **Every likely way of drawing them is covered:** each start point and both directions for the closed shapes, and arrowheads drawn out and back or across, with barbs at 12%, 25%, and 40% of the shaft.
   5. **Geometry confirms.**
      - **Closed strokes** need a $1 score of at least 0.80. Fits are then tried, $1's best match first and then the others, because $1 scores the closed shapes close to each other:
        - **Ellipse:** fits within 10% normalized radial error. If the minor axis is at least 75% of the major axis, it's a circle, and a circle is fitted instead. Circles drawn in the air come out squashed.
        - **Triangle and rectangle:** corners are points where the path turns at least 35°, ignoring wobbles under 6% of the diagonal. A turn of 155° or more is the hand doubling back, as at the start of a stroke, not a corner. The stroke needs exactly 3 or 4 corners. The vertices are where the fitted sides intersect.
        - **Rectangles** also need every corner within 25° of a right angle. They're then squared up along the average direction of their sides.
      - **Open strokes** can only be arrows. They need a $1 score of at least 0.72, plus a strict check of the arrow itself:
        - a straight shaft at least 28% of the stroke's length, with an RMS error under 5% of the shaft;
        - a turn of at least 110° at the tip;
        - a barb on each side of the shaft, 10° to 80° from it, within 80% of the shaft's length of the tip. Arrowheads drawn in the air are big, so the shaft is a smaller share of the stroke.

   **$1 on its own isn't enough.** It always returns some best match, and a heart or a blob is closer to a circle than to anything else. The fits reject such strokes, because no circle, ellipse, or polygon fits them.

3. **The clean shape replaces the stroke**, with the same brush, color, and size, and evenly spaced points (every 2.5 units).
   - It starts where the hand started and goes the same way round.
   - Its points are timed across the original stroke's duration by distance, so a replay draws it at the hand's pace. Each point takes the depth averaged over the whole stroke, and the nib angle the hand had at the same share of the way along.
   - An arrow becomes two strokes: the shaft with its first barb, then the second barb.

4. **In the studio:**
   - Snapping is on by default, and toggles with G or from the dock.
   - Each snap is its own undo step, so undo brings back the stroke as drawn.
   - The first snap of a session explains this in a toast.
   - It applies to every input (hands, mouse, touch, stylus).
   - Labeled recordings are never snapped.

5. **Measuring it on real strokes.**
   - **Recording:** `?record=shapes` asks for each of the six shapes six times (5 s each), interleaved with 12 strokes that must not snap (7 s each): a wavy line, a spiral, the letter S, a scribble, a zigzag, a heart, a loop-de-loop, a five-pointed star, the letter M, a cloud, the number 8, and a lightning bolt. That's 48 prompts per person.
   - **Privacy:** a set is saved under an anonymous id like `p1`, because fixtures are public. The sets go in `fixtures/shapes`.
   - **Scoring:** `pnpm --filter @afterglow/fixtures eval:shapes` prints a confusion table, recall and precision for each shape, overall accuracy, and the false-snap rate.
   - **Tuning:** `--tune` sweeps the thresholds that trade snaps for false snaps (the $1 score, the ellipse error, roundness, the closing gap, and straightness). It keeps settings with at most 5% false snaps and ranks them by accuracy.
   - **Locked in CI:** `fixtures/src/shapes.test.ts` checks that no loose stroke snaps, and snapshots the confusion table.

## Evidence

### Air-drawn shapes

One person (`p1`) recorded the 48 prompts: 35 shapes and 12 loose strokes. One prompt got no stroke. "Before" is the first thresholds, set on synthetic strokes. "After" is the thresholds above.

| Drawn     | Before: snapped right | After: snapped right | After: snapped wrong |
| --------- | --------------------- | -------------------- | -------------------- |
| Line      | 1 of 6                | 5 of 6               | 0                    |
| Circle    | 2 of 6                | 5 of 6               | 1, as an ellipse     |
| Ellipse   | 5 of 6                | 5 of 6               | 0                    |
| Rectangle | 3 of 5                | 5 of 5               | 0                    |
| Triangle  | 5 of 6                | 5 of 6               | 0                    |
| Arrow     | 2 of 6                | 3 of 6               | 0                    |
| **All**   | **51%**               | **80%**              | 1 of 35              |
| Loose     | 0 of 12 snapped       | 0 of 12 snapped      |                      |

What the recordings showed, and what changed:

- **Lines hook at their ends,** where the pinch starts and stops. The five that missed had a chord only 81–94% of their length, though four of them fit a line within 1–2%. The fifth fits within 4.1%, and still doesn't snap. The one loose stroke as straight as that, a short wavy line, fits a line only within 4.9%, so the fit separates them and the chord rule could relax from 95% to 80%.
- **Air-drawn circles are squashed:** minor over major axis from 0.62 to 0.90. The ellipses drawn ("an oval, wider than it is tall") were 0.46 to 0.72, so the circle threshold moved from 0.85 to 0.75.
- **A rounded rectangle passed as an ellipse** at the 12% ellipse error. Rectangles fit an ellipse no better than 10.8%, and circles and ellipses within 9.1%, so the limit is now 10%.
- **Two rectangles had a fifth "corner"** turning 162° and 179°, where the hand doubled back at the start. Such turns are no longer corners.
- **Arrowheads drawn in the air are big:** the head reaches 58–69% of the shaft's length from the tip. One arrow failed only because its head reached 61%, over the 60% limit. The limit is now 80%. The shaft's minimum share of the stroke moved with it, from 35% to 28%: a shaft with two barbs of 80%, drawn out and back, is about 29% of the stroke.
- **The arrows still missed:**
  - one was drawn in two strokes;
  - one doubled back along its own shaft;
  - one scored 0.72 against the arrow template, just under the cutoff. The cutoff stays, because loose strokes score up to 0.68.

**The sweep agrees:** with `--tune`, no combination of the swept thresholds does better than 80% at 0% false snaps. Many settings, including these, tie there, so the result doesn't hang on one finely tuned value.

### Unit tests and end to end

- **Unit tests on synthetic strokes:**
  - **How the strokes are made:** each template shape is placed at a random angle and size. It's then resampled unevenly, 3 to 9 units apart, and given a slow wobble and some jitter, as a hand drawing in the air would. Closed polygons also overshoot their start.
  - **Shapes snap:** lines, circles (either direction, with or without an overshoot), ellipses told apart from circles, rectangles from any starting corner, triangles, and one-stroke arrows.
  - **Loose strokes don't:** a wave, a spiral, a zigzag, an S, a U, a figure 8, a heart, a star, and a lumpy blob each stay as drawn in all 20 noisy placements.
- **Arrows with short barbs.** The first templates had a single barb length, so arrows drawn with short barbs weren't recognized. Templates with three barb lengths fixed that.
- **End to end:** a rough circle drawn with the mouse snaps and shows the toast. Undo brings back the stroke as drawn, and a second undo removes it. With snapping off (G), the same circle stays as drawn.

## Alternatives considered

- **$1 alone, with a score threshold.** Closed shapes score too close together, and loose closed strokes score high against the circle template. The fits are what keep a heart from becoming a circle.
- **Geometry alone,** classifying by corner count and ellipse fit. That works for closed shapes, but $1 is a cheap first sort, and it recognizes one-stroke arrows, which corner counting can't separate from a zigzag.
- **Recorded templates.** They'd carry one person's drawing style, and the shapes they recognize wouldn't be the ones snapping draws.
- **Snapping while drawing.** A stroke's shape isn't known until it ends, and redrawing a stroke while it's still being drawn would fight the hand.
- **Joining strokes into one shape**, such as a rectangle drawn as four lines. It's left out: it would have to guess when one shape ends and the next begins, and the doodle model ([ADR 0015](0015-doodle-model.md)) already handles groups of strokes.

## Consequences

- **The "after" numbers are optimistic.** The thresholds were chosen on the same 47 strokes they're scored on, all drawn by one person. A set from someone else, recorded with `?record=shapes` under another id, is the real test.
- **Twelve loose strokes is a small sample.** Zero false snaps out of 12 doesn't rule out a false-snap rate of a few percent.
- **One-stroke arrows only.** An arrow drawn as a shaft and then a separate head stays as drawn.
- **Squares and regular triangles aren't idealized:** rectangles keep their proportions, and triangles keep their fitted vertices.
