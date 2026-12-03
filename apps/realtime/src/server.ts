// The rooms server (ADR 0018): Hocuspocus, the Yjs WebSocket server, with:
// - rooms named by unguessable 21-character ids, at most `maxPeople` connections each;
// - every room saved to SQLite (debounced) and loaded again when someone returns;
// - rooms nobody has changed for `roomTtlMs` deleted by an hourly sweep;
// - live strokes (small stateless messages) relayed to everyone else in the room, never stored;
// - browsers from other sites refused, when `allowedOrigins` is set (browsers always send an
//   Origin; clients that aren't browsers send none, and could claim any, so they pass);
// - GET /health for the host's health checks.

import { Server, type Hocuspocus } from '@hocuspocus/server';
import * as Y from 'yjs';
import { RoomStore } from './rooms.ts';

/** Room ids: 21 URL-safe characters, as the studio makes them (about 126 random bits). */
export const ROOM_ID = /^[A-Za-z0-9_-]{21}$/;

export interface RealtimeOptions {
  /** Where rooms are saved: a file path, or ':memory:'. */
  database: string;
  /** Connections allowed in one room at once. */
  maxPeople: number;
  /** A room unchanged for this long is deleted (ms). */
  roomTtlMs: number;
  /** How often to look for expired rooms (ms). */
  sweepEveryMs: number;
  /** Browser origins allowed to connect. Empty allows any (development). */
  allowedOrigins: readonly string[];
  /** The largest live-stroke message relayed, in characters. */
  maxLiveMessage: number;
  /** The largest WebSocket message accepted, in bytes. */
  maxMessageBytes: number;
  /** Saving waits this long after a change, and at most `maxDebounceMs` (ms). */
  debounceMs: number;
  maxDebounceMs: number;
  now: () => number;
  log: (entry: Record<string, unknown>) => void;
}

const DAY = 24 * 60 * 60 * 1000;

export const DEFAULT_REALTIME: RealtimeOptions = {
  database: ':memory:',
  maxPeople: 8,
  roomTtlMs: 30 * DAY,
  sweepEveryMs: 60 * 60 * 1000,
  allowedOrigins: [],
  maxLiveMessage: 64 * 1024,
  maxMessageBytes: 4 * 1024 * 1024,
  debounceMs: 2000,
  maxDebounceMs: 10_000,
  now: () => Date.now(),
  log: (entry) => console.log(JSON.stringify(entry)),
};

/** Why a connection was refused; Hocuspocus sends `reason` to the client. */
export class Refused extends Error {
  readonly reason: string;

  constructor(reason: 'bad-room' | 'room-full') {
    super(reason);
    this.reason = reason;
  }
}

export interface RealtimeServer {
  server: Server;
  rooms: RoomStore;
  /** Starts listening; port 0 picks a free one. Resolves with the port. */
  listen(port: number, address?: string): Promise<number>;
  /** Deletes expired rooms now. */
  sweep(): number;
  /** Saves open rooms, closes connections, and stops. */
  close(): Promise<void>;
}

export function createRealtimeServer(overrides: Partial<RealtimeOptions> = {}): RealtimeServer {
  const options = { ...DEFAULT_REALTIME, ...overrides };
  const rooms = new RoomStore(options.database);
  const allowed = new Set(options.allowedOrigins);
  let instance: Hocuspocus | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const sweep = () => {
    const removed = rooms.sweep(options.now(), options.roomTtlMs, new Set(instance?.documents.keys() ?? []));
    if (removed) options.log({ event: 'sweep', removed });
    return removed;
  };

  const server = new Server({
    quiet: true,
    stopOnSignals: false,
    debounce: options.debounceMs,
    maxDebounce: options.maxDebounceMs,
    websocketOptions: { maxPayload: options.maxMessageBytes },

    // Hooks return promises; rejecting with nothing is Hocuspocus's way to say "handled, stop here".
    onRequest({ request, response, instance: hocuspocus }) {
      const path = (request.url ?? '').split('?')[0];
      if (request.method === 'GET' && path === '/health') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({ ok: true, rooms: hocuspocus.getDocumentsCount(), people: hocuspocus.getConnectionsCount() }),
        );
      } else {
        response.writeHead(404);
        response.end();
      }
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- see above
      return Promise.reject(null);
    },

    onUpgrade({ request, socket }) {
      const origin = request.headers.origin;
      if (allowed.size === 0 || origin === undefined || allowed.has(origin)) return Promise.resolve();
      (socket as { end: (data: string) => void }).end('HTTP/1.1 403 Forbidden\r\n\r\n');
      options.log({ event: 'refused', reason: 'origin', origin });
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- as in onRequest
      return Promise.reject(null);
    },

    onConnect({ documentName, instance: hocuspocus }) {
      if (!ROOM_ID.test(documentName)) return Promise.reject(new Refused('bad-room'));
      const here = hocuspocus.documents.get(documentName)?.getConnectionsCount() ?? 0;
      if (here >= options.maxPeople) {
        options.log({ event: 'refused', reason: 'room-full' });
        return Promise.reject(new Refused('room-full'));
      }
      return Promise.resolve();
    },

    onLoadDocument({ document, documentName }) {
      const row = rooms.load(documentName);
      if (row) Y.applyUpdate(document, row.state);
      return Promise.resolve();
    },

    onStoreDocument({ document, documentName }) {
      rooms.save(documentName, Y.encodeStateAsUpdate(document), options.now());
      return Promise.resolve();
    },

    onStateless({ payload, document, connection }) {
      if (payload.length <= options.maxLiveMessage) {
        document.broadcastStateless(payload, (other) => other !== connection);
      }
      return Promise.resolve();
    },

    onListen({ instance: hocuspocus }) {
      instance = hocuspocus;
      timer = setInterval(sweep, options.sweepEveryMs);
      timer.unref();
      return Promise.resolve();
    },
  });

  return {
    server,
    rooms,
    async listen(port, address = '0.0.0.0') {
      server.configuration.port = port;
      server.configuration.address = address;
      await server.listen();
      return server.address.port;
    },
    sweep,
    async close() {
      if (timer) clearInterval(timer);
      await server.destroy();
      rooms.close();
    },
  };
}
