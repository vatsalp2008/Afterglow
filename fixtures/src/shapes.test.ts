// Shape snapping on the labeled air-drawn shapes in fixtures/shapes (ADR 0014). The
// confusion table is a snapshot, so a change to snapping shows up as a reviewable diff;
// update with `vitest -u`. Loose strokes must never snap.

import { scoreShapes } from '@afterglow/core';
import { describe, expect, it } from 'vitest';
import { loadLabeledSets } from './load.ts';

const sets = loadLabeledSets('shapes');
const items = sets.flatMap((s) => s.set.items);

describe('shape snapping on air-drawn shapes', () => {
  it('has labeled shapes to score', () => {
    expect(items.length).toBeGreaterThan(0);
  });

  it('never snaps a loose stroke', () => {
    const score = scoreShapes(items);
    expect(score.loose).toBeGreaterThan(0);
    expect(score.falseSnaps).toBe(0);
  });

  it('matches the recorded confusion table', () => {
    const score = scoreShapes(items);
    expect({ accuracy: Math.round(score.accuracy * 1000) / 1000, confusion: score.confusion }).toMatchSnapshot();
  });
});
