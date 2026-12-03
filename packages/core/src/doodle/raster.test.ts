import { describe, expect, it } from 'vitest';
import { DOODLE_SIZE, doodleImage, prepareDoodle, rasterizeDoodle } from './raster.ts';

// The pixel-exact match with the training pipeline is checked in fixtures/src/doodleRaster.test.ts;
// these check the rasterizer's own behavior.

const at = (image: Float32Array, col: number, row: number) => image[row * DOODLE_SIZE + col]!;
const ink = (image: Float32Array) => image.reduce((s, v) => s + v, 0);

describe('prepareDoodle', () => {
  it("puts a drawing in Quick, Draw!'s form: top-left aligned, longer side 0-255", () => {
    const [stroke] = prepareDoodle([
      [
        { x: 100, y: 300 },
        { x: 600, y: 300 },
        { x: 600, y: 550 },
      ],
    ]);
    expect(stroke).toEqual([
      { x: 0, y: 0 },
      { x: 255, y: 0 },
      { x: 255, y: 127.5 },
    ]);
  });

  it('simplifies away points that barely bend the line', () => {
    const wobble = Array.from({ length: 50 }, (_, i) => ({ x: i * 10, y: i % 2 === 0 ? 0 : 0.5 }));
    expect(prepareDoodle([wobble])[0]).toHaveLength(2);
  });

  it('drops empty strokes, and has nothing for an empty drawing', () => {
    expect(prepareDoodle([])).toEqual([]);
    expect(prepareDoodle([[]])).toEqual([]);
    expect(prepareDoodle([[], [{ x: 5, y: 5 }]])).toEqual([[{ x: 0, y: 0 }]]);
  });
});

describe('rasterizeDoodle', () => {
  it('is a 28x28 image in [0, 1], black without strokes', () => {
    const empty = rasterizeDoodle([]);
    expect(empty).toHaveLength(DOODLE_SIZE * DOODLE_SIZE);
    expect(ink(empty)).toBe(0);
  });

  it('draws a dot in the middle of the image', () => {
    const image = rasterizeDoodle([[{ x: 40, y: 40 }]]);
    expect(at(image, 14, 14)).toBeGreaterThan(0.5);
    expect(at(image, 2, 2)).toBe(0);
    expect(Math.max(...image)).toBeLessThanOrEqual(1);
  });

  it('fits the longer side inside the margin and centers the shorter one', () => {
    // A horizontal line: it spans the width inside the 2-pixel margin, on the middle rows.
    const image = rasterizeDoodle([
      [
        { x: 0, y: 0 },
        { x: 255, y: 0 },
      ],
    ]);
    expect(at(image, 2, 14)).toBeGreaterThan(0.5);
    expect(at(image, 25, 14)).toBeGreaterThan(0.5);
    expect(at(image, 0, 14)).toBe(0);
    for (let col = 0; col < DOODLE_SIZE; col++) expect(at(image, col, 4)).toBe(0);
  });

  it('draws the same picture at any position and scale', () => {
    const square = (x: number, y: number, size: number) => [
      [
        { x, y },
        { x: x + size, y },
        { x: x + size, y: y + size },
        { x, y: y + size },
        { x, y },
      ],
    ];
    expect(doodleImage(square(500, 200, 300))).toEqual(doodleImage(square(10, 10, 40)));
  });
});
