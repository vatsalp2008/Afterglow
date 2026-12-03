import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RoomStrokes, ROOM_FRAME, roomSpace } from '@afterglow/collab';
import type { Stroke } from '@afterglow/core';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createRealtimeServer, type RealtimeOptions, type RealtimeServer } from './server.ts';

const ROOM = 'abcdefghijklmnopqrstu';
const OTHER_ROOM = 'ABCDEFGHIJKLMNOPQRSTU';
const SPACE = roomSpace(ROOM_FRAME, 0);
const quiet = { log: () => undefined, debounceMs: 20, maxDebounceMs: 100 };

const open: Array<{ destroy(): void }> = [];
const servers: RealtimeServer[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const p of open.splice(0)) p.destroy();
  for (const s of servers.splice(0)) await s.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function start(
  options: Partial<RealtimeOptions> = {},
): Promise<{ realtime: RealtimeServer; url: string; http: string }> {
  const realtime = createRealtimeServer({ ...quiet, ...options });
  servers.push(realtime);
  const port = await realtime.listen(0, '127.0.0.1');
  return { realtime, url: `ws://127.0.0.1:${String(port)}`, http: `http://127.0.0.1:${String(port)}` };
}

async function until(check: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

interface Client {
  provider: HocuspocusProvider;
  doc: Y.Doc;
  synced: () => boolean;
  refused: () => string | null;
  stateless: string[];
}

function connect(url: string, name = ROOM): Client {
  const doc = new Y.Doc();
  let synced = false;
  let refused: string | null = null;
  const stateless: string[] = [];
  const provider = new HocuspocusProvider({
    url,
    name,
    document: doc,
    onSynced: () => (synced = true),
    onAuthenticationFailed: ({ reason }) => (refused = reason),
    onStateless: ({ payload }) => stateless.push(payload),
  });
  open.push(provider);
  return { provider, doc, synced: () => synced, refused: () => refused, stateless };
}

const stroke = (id: string, createdAt: number): Stroke => ({
  id,
  brush: 'neon',
  color: '#FFB547',
  size: 11,
  createdAt,
  points: [
    { x: 100, y: 100, depth: 1, t: createdAt },
    { x: 200, y: 160, depth: 1, t: createdAt + 16 },
  ],
});

describe('realtime server', () => {
  it('reports health, and 404 for anything else', async () => {
    const { http } = await start();
    const res = await fetch(`${http}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, rooms: 0, people: 0 });
    expect((await fetch(`${http}/nope`)).status).toBe(404);
  });

  it('syncs strokes between two people in a room', async () => {
    const { url } = await start();
    const a = connect(url);
    const b = connect(url);
    await until(() => a.synced() && b.synced());
    const alice = new RoomStrokes(a.doc, 'alice', SPACE);
    const bob = new RoomStrokes(b.doc, 'bob', SPACE);
    alice.add(stroke('a1', 1));
    await until(() => bob.strokes.length === 1);
    expect(bob.authorOf('a1')).toBe('alice');
    expect(bob.owns(bob.strokes[0]!)).toBe(false);
  });

  it('turns away a room that is full, and a room id that is not one', async () => {
    const { url } = await start({ maxPeople: 2 });
    const a = connect(url);
    const b = connect(url);
    await until(() => a.synced() && b.synced());
    const c = connect(url);
    await until(() => c.refused() !== null);
    expect(c.refused()).toBe('room-full');
    // Another room still has space.
    const d = connect(url, OTHER_ROOM);
    await until(() => d.synced());
    const bad = connect(url, 'not-a-room');
    await until(() => bad.refused() !== null);
    expect(bad.refused()).toBe('bad-room');
  });

  it('relays live strokes to everyone else, without storing them', async () => {
    const { url } = await start();
    const a = connect(url);
    const b = connect(url);
    const c = connect(url);
    await until(() => a.synced() && b.synced() && c.synced());
    a.provider.sendStateless('{"type":"live"}');
    await until(() => b.stateless.length === 1 && c.stateless.length === 1);
    expect(b.stateless).toEqual(['{"type":"live"}']);
    expect(a.stateless).toEqual([]);
    expect(Y.encodeStateAsUpdate(b.doc).byteLength).toBeLessThan(10);
  });

  it('drops live messages over the size limit', async () => {
    const { url } = await start({ maxLiveMessage: 10 });
    const a = connect(url);
    const b = connect(url);
    await until(() => a.synced() && b.synced());
    a.provider.sendStateless('x'.repeat(11));
    a.provider.sendStateless('small');
    await until(() => b.stateless.length === 1);
    expect(b.stateless).toEqual(['small']);
  });

  it('keeps a room after everyone leaves and the server restarts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'afterglow-rooms-'));
    dirs.push(dir);
    const database = join(dir, 'rooms.sqlite');
    const first = await start({ database });
    const a = connect(first.url);
    await until(() => a.synced());
    new RoomStrokes(a.doc, 'alice', SPACE).add(stroke('kept', 1));
    await until(() => first.realtime.rooms.count() === 1);
    a.provider.destroy();
    await first.realtime.close();
    servers.splice(servers.indexOf(first.realtime), 1);

    const second = await start({ database });
    const b = connect(second.url);
    await until(() => b.synced());
    const bob = new RoomStrokes(b.doc, 'bob', SPACE);
    expect(bob.strokes.map((s) => s.id)).toEqual(['kept']);
  });

  it('deletes rooms nobody has changed for the time to live, but not open ones', async () => {
    let now = 0;
    const { realtime, url } = await start({ now: () => now, roomTtlMs: 1000 });
    realtime.rooms.save(OTHER_ROOM, Y.encodeStateAsUpdate(new Y.Doc()), 0);
    const a = connect(url);
    await until(() => a.synced());
    realtime.rooms.save(ROOM, Y.encodeStateAsUpdate(a.doc), 0);
    now = 5000;
    expect(realtime.sweep()).toBe(1);
    expect(realtime.rooms.load(OTHER_ROOM)).toBeNull();
    expect(realtime.rooms.load(ROOM)).not.toBeNull();
  });

  it('refuses browsers from other sites when origins are set, but not other clients', async () => {
    const { http } = await start({ allowedOrigins: ['https://afterglow.example'] });
    const status = (origin?: string) =>
      new Promise<number | string>((resolve) => {
        const req = request(`${http}/`, {
          headers: {
            connection: 'Upgrade',
            upgrade: 'websocket',
            ...(origin === undefined ? {} : { origin }),
            'sec-websocket-version': '13',
            'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
          },
        });
        req.on('upgrade', () => resolve('upgraded'));
        req.on('response', (res) => resolve(res.statusCode ?? 0));
        req.end();
      });
    expect(await status('https://evil.example')).toBe(403);
    expect(await status('https://afterglow.example')).toBe('upgraded');
    // Not a browser (a script, a test): no Origin to check.
    expect(await status()).toBe('upgraded');
  });

  it('merges edits made while disconnected when the connection comes back', async () => {
    const { url } = await start();
    const a = connect(url);
    const b = connect(url);
    await until(() => a.synced() && b.synced());
    const alice = new RoomStrokes(a.doc, 'alice', SPACE);
    const bob = new RoomStrokes(b.doc, 'bob', SPACE);
    alice.add(stroke('before', 1));
    await until(() => bob.strokes.length === 1);

    a.provider.disconnect();
    alice.add(stroke('alice-offline', 2));
    bob.add(stroke('bob-meanwhile', 3));
    await new Promise((r) => setTimeout(r, 100));
    expect(bob.strokes.map((s) => s.id)).toEqual(['before', 'bob-meanwhile']);

    await a.provider.connect();
    const ids = ['before', 'alice-offline', 'bob-meanwhile'];
    await until(() => alice.strokes.length === 3 && bob.strokes.length === 3);
    expect(alice.strokes.map((s) => s.id)).toEqual(ids);
    expect(bob.strokes.map((s) => s.id)).toEqual(ids);
  });
});
