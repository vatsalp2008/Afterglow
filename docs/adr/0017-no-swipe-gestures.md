# 0017: No swipe gestures: undo and redo live in the menu and on the keyboard

- Status: accepted
- Date: 2026-12-03
- Supersedes: the swipes in [ADR 0006](0006-tool-gestures.md) (decision 4)

## Context

[ADR 0006](0006-tool-gestures.md) made a two-finger swipe left undo and a swipe right redo.

**The return problem.** After a swipe, the hand comes back the other way, and that move looks just like a swipe in the opposite direction. The rule was to ignore an opposite move that starts within 1 s of a swipe ending. Speed can't separate the two: in `12-swipes`, both directions peak at the same speed.

**Recording `17-swipes-2`** asked for 3 undos and then 3 redos. It showed the rule failing on a natural movement, winding up:

- after the first swipe left and its return, the hand moved further right to get room, then swiped left;
- the wind-up started 1.6 s after the last swipe, so it fired as a redo;
- the real swipe started within 1 s of the wind-up, so it counted as the return and was ignored.

One wind-up turns a swipe into its opposite. The pipeline read 2 undos and 3 redos, all moves at similar speeds.

Undo is also reachable two other ways: Undo and Redo in the gesture menu ([ADR 0009](0009-gesture-menu.md)), which stay open for repeated presses, and Z and Shift Z on the keyboard.

## Decision

The owner chose to drop swipe gestures. The options were:

1. keep swipes in both directions, with occasional opposite actions;
2. swipe left only, for undo, with redo in the menu;
3. no swipes.

As built:

- **No swipe pose.** Two fingers up is no gesture, held still or moved. The tool gestures are now the open palm (menu), the fist (pause), and the two-hand frame (Refine).
- **Undo and redo** are in the gesture menu (Undo at the bottom of the ring, Redo next to it), on the dock, and on Z and Shift Z.
- **The state machine loses its "track" action,** which only fired swipes. A held pose still fires once until it ends.
- **The swipe settings are gone:** the arm time, the travel, the time limit, the speed, and the return window.
- **The recordings stay,** with a new meaning. `12-swipes` and `17-swipes-2` now check that two fingers moving sideways triggers nothing.

## Evidence

- **Recordings:**
  - with swipes, `12` fired 3 redos and `17` fired 2 undos and 3 redos;
  - now neither fires any gesture, and neither draws;
  - every other recording's strokes and gestures are unchanged.
- **Unit tests:** a two-finger hand classifies as no pose, and a fast sideways swipe with it fires nothing.

## Alternatives considered

- **Keep the 1 s return rule.** It fails whenever someone winds up before a swipe, which is a natural thing to do.
- **Swipe left only.** Returns and wind-ups would always be harmless, but undo would remain a gesture that has to be learned and can still fire by accident.
- **Tell swipes from returns by speed.** In `12` and `17`, both directions move at similar speeds.
- **A relaxed hand to end each swipe.** The owner had already decided against this in ADR 0006.

## Consequences

- **Undo with hands takes three steps:** open the menu, point at Undo, and pinch. Undo stays open, so repeated undos are one pinch each.
- **Fewer gestures to learn, and none that fires by accident when the hand moves sideways.**
- **The two-finger pose is free** for a future gesture, if one earns its place.
