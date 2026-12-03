import type { Stroke } from '@afterglow/core';
import { describe, expect, it } from 'vitest';
import { decodeStroke, encodeStroke } from './codec.ts';
import { ROOM_FRAME, roomSpace, toLocalPoint, toSharedPoint } from './space.ts';

const stroke = (patch: Partial<Stroke> = {}): Stroke => ({
  id: 's1',
  brush: 'neon',
  color: '#FFB547',
  size: 11,
  createdAt: 1000,
  points: [
    { x: 100, y: 200, depth: 1, t: 1000, angle: 0.5 },
    { x: 140.25, y: 230.5, depth: 1.2, t: 1033 },
  ],
  ...patch,
});

describe('roomSpace', () => {
  it('is the identity on a 4:3 frame, apart from the clock', () => {
    const s = roomSpace(ROOM_FRAME, 5000);
    expect(s).toEqual({ scale: 1, dx: 0, dy: 0, clock: 5000 });
  });

  it('fits the room into a wider frame, centered', () => {
    const s = roomSpace({ width: (1000 * 16) / 9, height: 1000 }, 0);
    expect(s.scale).toBe(1);
    expect(s.dx).toBeCloseTo(((1000 * 16) / 9 - ROOM_FRAME.width) / 2, 6);
    expect(s.dy).toBe(0);
  });

  it('maps points there and back', () => {
    const s = roomSpace({ width: 800, height: 1000 }, -250);
    const p = { x: 30, y: 40, depth: 1.1, t: 900, angle: 1 };
    const back = toLocalPoint(toSharedPoint(p, s), s);
    expect(back.x).toBeCloseTo(30, 9);
    expect(back.y).toBeCloseTo(40, 9);
    expect(back).toMatchObject({ depth: 1.1, t: 900, angle: 1 });
  });
});

describe('encodeStroke and decodeStroke', () => {
  const space = roomSpace(ROOM_FRAME, 1_000_000);

  it('round-trip a stroke, its author, shape, and points', () => {
    const s = stroke({ shape: 'line' });
    const stored = encodeStroke(s, 'me', space);
    expect(stored.createdAt).toBe(1_001_000);
    expect(stored.points.byteLength).toBe(2 * 20);
    const read = decodeStroke('s1', stored, space)!;
    expect(read.author).toBe('me');
    expect(read.stroke).toMatchObject({
      id: 's1',
      brush: 'neon',
      color: '#FFB547',
      size: 11,
      createdAt: 1000,
      shape: 'line',
    });
    expect(read.stroke.points).toHaveLength(2);
    expect(read.stroke.points[0]!.angle).toBeCloseTo(0.5, 6);
    expect(read.stroke.points[1]!.angle).toBeUndefined();
    expect(read.stroke.points[1]!.x).toBeCloseTo(140.25, 3);
    expect(read.stroke.points[1]!.t).toBe(1033);
  });

  it('places a stroke from another frame and clock in this one', () => {
    const theirs = roomSpace({ width: (1000 * 16) / 9, height: 1000 }, 50_000);
    const mine = roomSpace(ROOM_FRAME, 20_000);
    const read = decodeStroke('s1', encodeStroke(stroke(), 'them', theirs), mine)!;
    expect(read.stroke.points[0]!.x).toBeCloseTo(100 - theirs.dx, 3);
    // Their t 1000 is shared 51_000, which is local 31_000 here.
    expect(read.stroke.points[0]!.t).toBe(31_000);
    expect(read.stroke.createdAt).toBe(31_000);
  });

  it('reads points from bytes that do not start on a 4-byte boundary', () => {
    const stored = encodeStroke(stroke(), 'me', space);
    const shifted = new Uint8Array(stored.points.length + 1);
    shifted.set(stored.points, 1);
    const read = decodeStroke('s1', { ...stored, points: shifted.subarray(1) }, space);
    expect(read?.stroke.points[0]!.x).toBeCloseTo(100, 3);
  });

  it.each([
    ['not an object', null],
    ['no author', { author: '' }],
    ['a long author', { author: 'x'.repeat(65) }],
    ['an unknown brush', { brush: 'laser' }],
    ['a bad color', { color: 'red' }],
    ['a huge size', { size: 1000 }],
    ['an unknown shape', { shape: 'hexagon' }],
    ['ragged points', { points: new Uint8Array(21) }],
    ['points that are not bytes', { points: [1, 2, 3] }],
    ['no start time', { createdAt: Number.NaN }],
  ])('rejects %s', (_, patch) => {
    const stored = encodeStroke(stroke(), 'me', space);
    expect(decodeStroke('s1', patch === null ? null : { ...stored, ...patch }, space)).toBeNull();
  });

  it('rejects points out of range', () => {
    expect(
      decodeStroke('s1', encodeStroke(stroke({ points: [{ x: 1e9, y: 0, depth: 1, t: 0 }] }), 'me', space), space),
    ).toBeNull();
    expect(
      decodeStroke('s1', encodeStroke(stroke({ points: [{ x: 0, y: 0, depth: 0, t: 0 }] }), 'me', space), space),
    ).toBeNull();
  });
});
