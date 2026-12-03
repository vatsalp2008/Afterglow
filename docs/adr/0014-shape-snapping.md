# 0014: Shape snapping: $1 proposes, geometry confirms

- Status: accepted
- Date: 2026-10-01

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
   2. **Lines from geometry alone.** A stroke is a line when its chord is at least 95% of its path length, and a total-least-squares line fits it within 2.5% of its length (RMS). The ends are projected onto the fitted line.
   3. **Closed or open.** A stroke is closed when, in its last third, it comes back within 20% of its bounding box's diagonal of where it started. It's cut at the point nearest the start, which trims an overshoot.
   4. **$1 proposes** ([Wobbrock, Wilson and Li, 2007](https://depts.washington.edu/acelab/proj/dollar/index.html)). The stroke is compared with templates for circle, rectangle, triangle, and arrow.
      - **The templates are generated, not recorded.** That way, snapping recognizes exactly the shapes it draws, and no one person's drawing style is built in.
      - **Every likely way of drawing them is covered:** each start point and both directions for the closed shapes, and arrowheads drawn out and back or across, with barbs at 12%, 25%, and 40% of the shaft.
   5. **Geometry confirms.**
      - **Closed strokes** need a $1 score of at least 0.80. Fits are then tried, $1's best match first and then the others, because $1 scores the closed shapes close to each other:
        - **Ellipse:** fits within 12% normalized radial error. If the minor axis is at least 85% of the major axis, it's a circle, and a circle is fitted instead.
        - **Triangle and rectangle:** corners are points where the path turns at least 35°, ignoring wobbles under 6% of the diagonal. The stroke needs exactly 3 or 4 corners. The vertices are where the fitted sides intersect.
        - **Rectangles** also need every corner within 25° of a right angle. They're then squared up along the average direction of their sides.
      - **Open strokes** can only be arrows. They need a $1 score of at least 0.72, plus a strict check of the arrow itself:
        - a straight shaft at least 35% of the stroke's length, with an RMS error under 5% of the shaft;
        - a turn of at least 110° at the tip;
        - a barb on each side of the shaft, 10° to 80° from it, within 60% of the shaft's length of the tip.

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
   - **Tuning:** `--tune` sweeps the thresholds that trade snaps for false snaps (the $1 score, the ellipse error, the closing gap, and straightness). It keeps settings with at most 5% false snaps and ranks them by accuracy.

## Evidence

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

- **The thresholds were set on synthetic strokes.** Their accuracy on air-drawn shapes is measured only once labeled sets are recorded, and the results go in `docs/benchmarks.md`.
- **One-stroke arrows only.** An arrow drawn as a shaft and then a separate head stays as drawn.
- **Squares and regular triangles aren't idealized:** rectangles keep their proportions, and triangles keep their fitted vertices.
