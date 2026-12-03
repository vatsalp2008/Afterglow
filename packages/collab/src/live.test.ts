import type { Stroke } from '@afterglow/core';
import { describe, expect, it } from 'vitest';
import { LiveSender, RemoteLive, type LiveMessage } from './live.ts';
import { presenceState, readPeer } from './presence.ts';
import { ROOM_FRAME, roomSpace } from './space.ts';

const SPACE = roomSpace(ROOM_FRAME, 10_000);
const OTHER = roomSpace({ width: (1000 * 16) / 9, height: 1000 }, 4_000);

const growing = (n: number): Stroke => ({
  id: 'live-1',
  brush: 'ribbon',
  color: '#4FE0FF',
  size: 9,
  createdAt: 500,
  points: Array.from({ length: n }, (_, i) => ({
    x: 100 + i * 10,
    y: 200,
    depth: 1,
    t: 500 + i * 16,
    ...(i % 2 ? { angle: 0.3 } : {}),
  })),
});

/** Messages as they cross the network. */
const wire = (messages: LiveMessage[]): unknown[] => messages.map((m) => JSON.parse(JSON.stringify(m)) as unknown);

describe('LiveSender', () => {
  it('sends only new points, then an end when the stroke stops', () => {
    const sender = new LiveSender();
    const first = sender.update([growing(3)], SPACE);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ type: 'live', id: 'live-1', from: 0, t0: 10_500 });
    expect((first[0] as Extract<LiveMessage, { type: 'live' }>).p).toHaveLength(15);
    const second = sender.update([growing(5)], SPACE)[0] as Extract<LiveMessage, { type: 'live' }>;
    expect(second.from).toBe(3);
    expect(second.p).toHaveLength(10);
    expect(sender.update([growing(5)], SPACE)).toEqual([]);
    expect(sender.update([], SPACE)).toEqual([{ type: 'end', id: 'live-1' }]);
  });
});

describe('RemoteLive', () => {
  it("rebuilds the stroke in the receiver's frame and clock", () => {
    const sender = new LiveSender();
    const live = new RemoteLive();
    for (const m of wire(sender.update([growing(3)], SPACE))) live.apply(m, 0);
    for (const m of wire(sender.update([growing(6)], SPACE))) live.apply(m, 30);
    const [s] = live.strokes(OTHER);
    expect(s!.points).toHaveLength(6);
    expect(s!.points[0]!.x).toBeCloseTo(100 + OTHER.dx, 3);
    // Sent at local 500 with clock 10_000: shared 10_500, which is 6_500 here.
    expect(s!.createdAt).toBe(6_500);
    expect(s!.points[1]!.angle).toBeCloseTo(0.3, 6);
    expect(s!.points[0]!.angle).toBeUndefined();
  });

  it('keeps an ended stroke a moment for its finished copy, then drops it', () => {
    const sender = new LiveSender();
    const live = new RemoteLive({ strokes: 8, endGraceMs: 1000, idleMs: 60_000 });
    for (const m of wire(sender.update([growing(3)], SPACE))) live.apply(m, 0);
    for (const m of wire(sender.update([], SPACE))) live.apply(m, 100);
    expect(live.prune(500, () => false)).toBe(false);
    expect(live.size).toBe(1);
    expect(live.prune(1200, () => false)).toBe(true);
    expect(live.size).toBe(0);
  });

  it('drops a stroke once the document has it, or once its sender goes quiet', () => {
    const live = new RemoteLive({ strokes: 8, endGraceMs: 1000, idleMs: 3000 });
    for (const m of wire(new LiveSender().update([growing(3)], SPACE))) live.apply(m, 0);
    expect(live.prune(10, (id) => id === 'live-1')).toBe(true);
    for (const m of wire(new LiveSender().update([growing(3)], SPACE))) live.apply(m, 0);
    expect(live.prune(2000, () => false)).toBe(false);
    expect(live.prune(3500, () => false)).toBe(true);
  });

  it('draws on from what arrives when earlier messages were missed', () => {
    const sender = new LiveSender();
    sender.update([growing(4)], SPACE);
    const live = new RemoteLive();
    for (const m of wire(sender.update([growing(6)], SPACE))) live.apply(m, 0);
    expect(live.strokes(SPACE)[0]!.points).toHaveLength(2);
  });

  it.each([
    ['not an object', 'hello'],
    ['an unknown type', { type: 'shout', id: 'x' }],
    ['an unknown brush', { type: 'live', id: 'x', brush: 'laser', color: '#ffffff', size: 5, t0: 0, from: 0, p: [] }],
    [
      'ragged points',
      { type: 'live', id: 'x', brush: 'neon', color: '#ffffff', size: 5, t0: 0, from: 0, p: [1, 2, 3] },
    ],
    [
      'a zero depth',
      { type: 'live', id: 'x', brush: 'neon', color: '#ffffff', size: 5, t0: 0, from: 0, p: [1, 2, 0, 0, null] },
    ],
    [
      'a text angle',
      { type: 'live', id: 'x', brush: 'neon', color: '#ffffff', size: 5, t0: 0, from: 0, p: [1, 2, 1, 0, 'a'] },
    ],
  ])('ignores %s', (_, message) => {
    const live = new RemoteLive();
    expect(live.apply(message, 0)).toBe(false);
    expect(live.size).toBe(0);
  });

  it('holds at most its limit of strokes', () => {
    const live = new RemoteLive({ strokes: 2, endGraceMs: 1000, idleMs: 3000 });
    for (const id of ['a', 'b', 'c']) {
      live.apply(
        { type: 'live', id, brush: 'neon', color: '#ffffff', size: 5, t0: 0, from: 0, p: [1, 2, 1, 0, null] },
        0,
      );
    }
    expect(live.size).toBe(2);
    live.clear();
    expect(live.size).toBe(0);
  });
});

describe('presence', () => {
  it('round-trips a person and their cursors between frames', () => {
    const state = presenceState(
      { id: 'u1', name: 'Sodium Fox', color: '#FFB547' },
      [{ x: 400, y: 300, drawing: true }],
      SPACE,
    );
    const peer = readPeer(7, JSON.parse(JSON.stringify(state)), OTHER)!;
    expect(peer).toMatchObject({ clientId: 7, id: 'u1', name: 'Sodium Fox', color: '#FFB547' });
    expect(peer.cursors[0]!.x).toBeCloseTo(400 + OTHER.dx, 3);
    expect(peer.cursors[0]!.drawing).toBe(true);
  });

  it('rejects states that are not a person, and skips bad cursors', () => {
    expect(readPeer(1, null, SPACE)).toBeNull();
    expect(readPeer(1, { user: { id: 'u', name: ' ', color: '#ffffff' } }, SPACE)).toBeNull();
    expect(readPeer(1, { user: { id: 'u', name: 'A', color: 'blue' } }, SPACE)).toBeNull();
    const peer = readPeer(
      1,
      { user: { id: 'u', name: 'A', color: '#ffffff' }, cursors: [{ x: 'a' }, { x: 1, y: 2 }] },
      SPACE,
    );
    expect(peer?.cursors).toHaveLength(1);
  });
});
