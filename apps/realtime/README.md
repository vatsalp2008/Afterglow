# @afterglow/realtime

The rooms server ([ADR 0018](../../docs/adr/0018-rooms.md)). It runs [Hocuspocus](https://hocuspocus.dev), a Yjs WebSocket server.

- **Room ids:** each room is a Yjs document named by an unguessable 21-character id.
- **Room size:** at most 8 people at once. Anyone beyond that is turned away with `room-full`, and a malformed id gets `bad-room`.
- **Saving:** rooms are saved to SQLite (Node's built-in `node:sqlite`), a couple of seconds after each change, and loaded again when someone returns.
- **Expiry:** an hourly sweep deletes rooms nobody has changed for 30 days.
- **Live strokes,** the strokes still being drawn, are small messages relayed to everyone else in the room and never stored.
- **Health checks:** `GET /health` answers `{ ok, rooms, people }`.

Node runs the TypeScript sources directly (type stripping, Node 22.18+), so there's no build step. Node prints one `ExperimentalWarning` for `node:sqlite` at startup; it's expected.

## Run it

```sh
pnpm --filter @afterglow/realtime dev
```

| Variable          | Default             | Meaning                                                                                                                                    |
| ----------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `PORT`            | `1234`              | Port for WebSockets and `/health`                                                                                                          |
| `DATABASE_PATH`   | `data/rooms.sqlite` | The SQLite file; its folder is created. Put it on a persistent disk in production                                                          |
| `ROOM_TTL_DAYS`   | `30`                | Days without changes before a room is deleted                                                                                              |
| `MAX_PEOPLE`      | `8`                 | People allowed in one room at once                                                                                                         |
| `ALLOWED_ORIGINS` | (any)               | Comma-separated browser origins allowed to connect, e.g. the studio's URL. Clients that aren't browsers send no origin and aren't affected |

## Tests

`pnpm --filter @afterglow/realtime test` starts real servers on free ports and connects real clients. The tests cover:

- syncing;
- the room limit and room ids;
- relaying live strokes, and the size limit on them;
- a room surviving a restart;
- expiry;
- refusing other origins;
- edits made while disconnected merging on reconnect.
