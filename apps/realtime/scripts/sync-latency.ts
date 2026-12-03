// Room sync latency (ADR 0018): two clients in one room, in this process so they share a
// clock, time how long each change takes to reach the other through the server:
// - a finished stroke, written to the document by one and decoded by the other;
// - a live-stroke message, relayed by the server and never stored.
//
//   pnpm --filter @afterglow/realtime bench:sync                       against a server started here
//   pnpm --filter @afterglow/realtime bench:sync -- --url wss://host    against a running server
//   add --runs N (default 100)
//
// Against a remote server, both clients connect from this machine, so each change makes
// the round trip to the server once: what two people near each other would see.

import { LiveSender, RemoteLive, RoomStrokes, ROOM_FRAME, roomSpace } from '@afterglow/collab';
import type { Stroke } from '@afterglow/core';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { createRealtimeServer } from '../src/server.ts';

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const runs = Number(arg('--runs') ?? 100);
let url = arg('--url');
const local = url ? null : createRealtimeServer({ log: () => undefined });
if (local) url = `ws://127.0.0.1:${String(await local.listen(0, '127.0.0.1'))}`;

const SPACE = roomSpace(ROOM_FRAME, 0);
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const room = Array.from(crypto.getRandomValues(new Uint8Array(21)), (b) => ALPHABET[b & 63]).join('');

function client(onStateless?: (payload: string) => void) {
  const doc = new Y.Doc();
  let synced = false;
  const provider = new HocuspocusProvider({
    url: url!,
    name: room,
    document: doc,
    onSynced: () => (synced = true),
    ...(onStateless ? { onStateless: ({ payload }: { payload: string }) => onStateless(payload) } : {}),
  });
  return { doc, provider, synced: () => synced };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(check: () => boolean, ms = 10_000): Promise<void> {
  const end = performance.now() + ms;
  while (!check()) {
    if (performance.now() > end) throw new Error('timed out waiting for the room');
    await sleep(2);
  }
}

const received = new Map<string, number>();
const remote = new RemoteLive();
const a = client();
const b = client((payload) => {
  const message: unknown = JSON.parse(payload);
  remote.apply(message, performance.now());
  const id = (message as { id?: string }).id;
  if (id && !received.has(id)) received.set(id, performance.now());
});
await until(() => a.synced() && b.synced());

const alice = new RoomStrokes(a.doc, 'alice', SPACE);
const seen = new Map<string, number>();
b.doc.getMap('strokes').observe((event) => {
  for (const key of event.keysChanged as Set<string>) if (!seen.has(key)) seen.set(key, performance.now());
});

const stroke = (id: string, n: number): Stroke => ({
  id,
  brush: 'neon',
  color: '#FFB547',
  size: 11,
  createdAt: n,
  points: Array.from({ length: 60 }, (_, i) => ({
    x: 100 + i * 5,
    y: 300 + Math.sin(i / 5) * 40,
    depth: 1,
    t: n + i * 16,
  })),
});

const strokeMs: number[] = [];
const liveMs: number[] = [];
const sender = new LiveSender();
for (let i = 0; i < runs; i++) {
  const id = `s${String(i)}`;
  const t0 = performance.now();
  alice.add(stroke(id, i));
  await until(() => seen.has(id));
  strokeMs.push(seen.get(id)! - t0);

  const liveId = `live${String(i)}`;
  const t1 = performance.now();
  for (const m of sender.update([{ ...stroke(liveId, i), points: stroke(liveId, i).points.slice(0, 3) }], SPACE)) {
    a.provider.sendStateless(JSON.stringify(m));
  }
  await until(() => received.has(liveId));
  liveMs.push(received.get(liveId)! - t1);
  sender.update([], SPACE);
  await sleep(20);
}

const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};
const line = (name: string, xs: number[]) =>
  `${name.padEnd(16)} p50 ${pct(xs, 0.5).toFixed(1).padStart(7)} ms   p95 ${pct(xs, 0.95).toFixed(1).padStart(7)} ms   max ${Math.max(
    ...xs,
  )
    .toFixed(1)
    .padStart(7)} ms`;
console.log(`room sync over ${String(runs)} runs, ${local ? 'local server' : url!}`);
console.log(line('finished stroke', strokeMs));
console.log(line('live message', liveMs));

a.provider.destroy();
b.provider.destroy();
await local?.close();
process.exit(0);
