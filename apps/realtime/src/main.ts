import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRealtimeServer, DEFAULT_REALTIME } from './server.ts';

// Configuration from the environment (see README.md).
const env = process.env;
const port = Number(env['PORT'] ?? 1234);
const database = env['DATABASE_PATH'] ?? 'data/rooms.sqlite';
const days = Number(env['ROOM_TTL_DAYS'] ?? 30);
const maxPeople = Number(env['MAX_PEOPLE'] ?? DEFAULT_REALTIME.maxPeople);
const allowedOrigins = (env['ALLOWED_ORIGINS'] ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

if (database !== ':memory:') mkdirSync(dirname(database), { recursive: true });

const realtime = createRealtimeServer({
  database,
  maxPeople,
  roomTtlMs: days * 24 * 60 * 60 * 1000,
  allowedOrigins,
});
const listening = await realtime.listen(port);
console.log(
  JSON.stringify({
    event: 'listening',
    port: listening,
    database,
    maxPeople,
    roomTtlDays: days,
    origins: allowedOrigins,
  }),
);

// Save open rooms before the host stops the process.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void realtime.close().then(() => process.exit(0));
  });
}
