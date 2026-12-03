import type { Stroke } from '@afterglow/core';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { encodeStroke } from './codec.ts';
import { RoomStrokes, STROKES } from './roomStrokes.ts';
import { ROOM_FRAME, roomSpace } from './space.ts';

const SPACE = roomSpace(ROOM_FRAME, 0);

let next = 0;
const stroke = (id = `s${String(next++)}`, createdAt = next): Stroke => ({
  id,
  brush: 'neon',
  color: '#FFB547',
  size: 11,
  createdAt,
  points: [
    { x: 100, y: 100, depth: 1, t: createdAt },
    { x: 200, y: 150, depth: 1, t: createdAt + 16 },
  ],
});

const ids = (store: RoomStrokes) => store.strokes.map((s) => s.id);

/** Two or more documents kept in sync by passing every update straight to the others. */
function linked(count: number): Y.Doc[] {
  const docs = Array.from({ length: count }, () => new Y.Doc());
  for (const doc of docs) {
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === 'remote') return;
      for (const other of docs) if (other !== doc) Y.applyUpdate(other, update, 'remote');
    });
  }
  return docs;
}

describe('RoomStrokes alone', () => {
  it('adds, clears, replaces, undoes, and redoes like the local history', () => {
    const store = new RoomStrokes(new Y.Doc(), 'me', SPACE);
    const a = stroke('a', 1);
    const b = stroke('b', 2);
    store.add(a);
    store.add(b);
    expect(ids(store)).toEqual(['a', 'b']);
    const c = stroke('c', 3);
    store.replace([a], [c]);
    expect(ids(store)).toEqual(['b', 'c']);
    store.clear();
    expect(ids(store)).toEqual([]);
    expect(store.undo()).toBe(true);
    expect(ids(store)).toEqual(['b', 'c']);
    expect(store.undo()).toBe(true);
    expect(ids(store)).toEqual(['a', 'b']);
    expect(store.redo()).toBe(true);
    expect(ids(store)).toEqual(['b', 'c']);
    expect(store.canUndo && store.canRedo).toBe(true);
  });

  it('keeps strokes in drawing order, and bumps its version on every change', () => {
    const store = new RoomStrokes(new Y.Doc(), 'me', SPACE);
    const v = store.version;
    store.add(stroke('late', 50));
    store.add(stroke('early', 10));
    expect(ids(store)).toEqual(['early', 'late']);
    expect(store.version).toBe(v + 2);
  });

  it('merges replacements in one group into one undo step', () => {
    const store = new RoomStrokes(new Y.Doc(), 'me', SPACE);
    const [a, b, c] = [stroke('a', 1), stroke('b', 2), stroke('c', 3)];
    store.add(a);
    store.add(b);
    store.replace([a], [c], 'erase-1');
    store.replace([b], [], 'erase-1');
    expect(ids(store)).toEqual(['c']);
    store.undo();
    expect(ids(store)).toEqual(['a', 'b']);
    store.replace([a], [], 'erase-2');
    store.replace([b], [], 'erase-3');
    store.undo();
    expect(ids(store)).toEqual(['b']);
  });

  it('decodes again for a new frame', () => {
    const store = new RoomStrokes(new Y.Doc(), 'me', SPACE);
    store.add(stroke('a', 1));
    const wide = roomSpace({ width: (1000 * 16) / 9, height: 1000 }, 0);
    store.setSpace(wide);
    expect(store.strokes[0]!.points[0]!.x).toBeCloseTo(100 + wide.dx, 3);
  });

  it('skips stored values that are not valid strokes', () => {
    const doc = new Y.Doc();
    const store = new RoomStrokes(doc, 'me', SPACE);
    doc.getMap(STROKES).set('junk', { author: 'x' });
    doc.getMap(STROKES).set('ok', encodeStroke(stroke('ok'), 'them', SPACE));
    expect(ids(store)).toEqual(['ok']);
  });
});

describe('RoomStrokes shared', () => {
  it("shows everyone's strokes, but changes only your own", () => {
    const [docA, docB] = linked(2);
    const alice = new RoomStrokes(docA!, 'alice', SPACE);
    const bob = new RoomStrokes(docB!, 'bob', SPACE);
    const a = stroke('a', 1);
    alice.add(a);
    bob.add(stroke('b', 2));
    expect(ids(alice)).toEqual(['a', 'b']);
    expect(ids(bob)).toEqual(['a', 'b']);
    const theirs = bob.strokes.find((s) => s.id === 'a')!;
    expect(bob.owns(theirs)).toBe(false);
    expect(alice.owns(a)).toBe(true);
    // Bob can't erase or replace Alice's stroke, and Clear takes only his own.
    bob.replace([theirs], [stroke('piece', 3)]);
    expect(ids(alice)).toEqual(['a', 'b']);
    bob.clear();
    expect(ids(alice)).toEqual(['a']);
    expect(bob.authorOf('a')).toBe('alice');
  });

  it('undoes only your own changes, whatever others did since', () => {
    const [docA, docB] = linked(2);
    const alice = new RoomStrokes(docA!, 'alice', SPACE);
    const bob = new RoomStrokes(docB!, 'bob', SPACE);
    alice.add(stroke('a1', 1));
    bob.add(stroke('b1', 2));
    alice.add(stroke('a2', 3));
    bob.add(stroke('b2', 4));
    expect(alice.undo()).toBe(true);
    expect(ids(bob)).toEqual(['a1', 'b1', 'b2']);
    expect(alice.undo()).toBe(true);
    expect(ids(bob)).toEqual(['b1', 'b2']);
    expect(alice.undo()).toBe(false);
    expect(bob.undo()).toBe(true);
    expect(ids(alice)).toEqual(['b1']);
    expect(alice.redo()).toBe(true);
    expect(ids(bob)).toEqual(['a1', 'b1']);
  });
});

/** A small seeded generator, so the random runs are the same every time. */
function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('convergence', () => {
  it('ends with the same strokes everywhere, whatever order updates arrive in', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const rand = prng(seed);
      const docs = [new Y.Doc(), new Y.Doc(), new Y.Doc()];
      const stores = docs.map((d, i) => new RoomStrokes(d, `p${String(i)}`, SPACE));
      // Every update is queued for every other document and delivered later, out of order.
      const queues: Uint8Array[][] = docs.map(() => []);
      docs.forEach((doc, i) =>
        doc.on('update', (update: Uint8Array, origin: unknown) => {
          if (origin === 'remote') return;
          queues.forEach((q, j) => j !== i && q.push(update));
        }),
      );
      for (let step = 0; step < 60; step++) {
        const i = Math.floor(rand() * stores.length);
        const store = stores[i]!;
        const r = rand();
        const mine = store.strokes.filter((s) => store.owns(s));
        if (r < 0.45) store.add(stroke(`p${String(i)}-${String(step)}`, step));
        else if (r < 0.6 && mine.length) store.replace([mine[0]!], [stroke(`p${String(i)}-${String(step)}r`, step)]);
        else if (r < 0.7) store.clear();
        else if (r < 0.85) store.undo();
        else store.redo();
        // Deliver a random handful of queued updates, in random order.
        queues.forEach((q, j) => {
          while (q.length && rand() < 0.4)
            Y.applyUpdate(docs[j]!, q.splice(Math.floor(rand() * q.length), 1)[0]!, 'remote');
        });
      }
      queues.forEach((q, j) => q.forEach((u) => Y.applyUpdate(docs[j]!, u, 'remote')));
      const [first, ...rest] = stores.map(ids);
      for (const other of rest) expect(other).toEqual(first);
    }
  });

  it('merges edits made offline when the connection comes back', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const alice = new RoomStrokes(docA, 'alice', SPACE);
    const bob = new RoomStrokes(docB, 'bob', SPACE);
    alice.add(stroke('shared', 1));
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    // Both edit while apart.
    alice.add(stroke('a-offline', 2));
    bob.add(stroke('b-offline', 3));
    bob.undo();
    bob.add(stroke('b-offline-2', 4));
    // Reconnecting exchanges what each is missing, as the sync protocol does.
    Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB, Y.encodeStateVector(docA)));
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA, Y.encodeStateVector(docB)));
    expect(ids(alice)).toEqual(['shared', 'a-offline', 'b-offline-2']);
    expect(ids(bob)).toEqual(ids(alice));
  });
});
