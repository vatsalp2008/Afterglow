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

## Deployment (Railway)

The server runs on Railway's free plan, at `https://realtime-production-67bb8097.up.railway.app` (WebSockets at `wss://` on the same host). Railway's config files (`railway.json`) are deprecated, so the settings were made with the Railway CLI and its public API. They're listed here, so the service can be rebuilt from scratch.

| Setting           | Value                                                                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Project / service | `afterglow` / `realtime`, production environment                                                                                               |
| Source            | GitHub `vatsalp2008/Afterglow`, branch `main`, built and deployed on each push that touches a watch path, once CI has passed ("Wait for CI")   |
| Build             | This Dockerfile, built from the repository root: `dockerfilePath` and the `RAILWAY_DOCKERFILE_PATH` variable set to `apps/realtime/Dockerfile` |
| Watch paths       | `/apps/realtime/**`, `/pnpm-lock.yaml`, `/pnpm-workspace.yaml`, `/package.json`, `/.dockerignore`                                              |
| Health check      | `GET /health`, 60 s to pass before a deploy goes live                                                                                          |
| Restarts          | On failure, up to 5 times                                                                                                                      |
| Sleep             | On: the service sleeps when nobody is connected, and the next connection wakes it                                                              |
| Volume            | 500 MB at `/data`, where `DATABASE_PATH` (`/data/rooms.sqlite`) points                                                                         |
| Region            | California (`sfo`)                                                                                                                             |
| Domain            | Generated (`*.up.railway.app`); the port comes from `PORT`, which Railway sets                                                                 |
| Allowed origins   | `ALLOWED_ORIGINS=https://afterglow.vatsalp2008.workers.dev`, the live site: browsers on other sites are refused                                |

Rebuilding it from scratch, from the repository root, with the CLI logged in:

```sh
railway init --name afterglow
railway add --service realtime
railway variable set RAILWAY_DOCKERFILE_PATH=apps/realtime/Dockerfile --service realtime --skip-deploys
railway volume --service <service id> add --mount-path /data
# The rest of the settings through the public API (see `railway api describe ServiceInstanceUpdateInput`):
railway api 'mutation { serviceInstanceUpdate(serviceId: "<service id>", environmentId: "<environment id>", input: {
  dockerfilePath: "apps/realtime/Dockerfile", healthcheckPath: "/health", healthcheckTimeout: 60,
  restartPolicyType: ON_FAILURE, restartPolicyMaxRetries: 5, sleepApplication: true,
  watchPatterns: ["/apps/realtime/**", "/pnpm-lock.yaml", "/pnpm-workspace.yaml", "/package.json", "/.dockerignore"],
  multiRegionConfig: { sfo: { numReplicas: 1 } } }) }'
railway service source connect --repo vatsalp2008/Afterglow --branch main --service realtime
railway domain --service realtime
railway variable set ALLOWED_ORIGINS=https://afterglow.vatsalp2008.workers.dev --service realtime
# "Wait for CI": find the trigger id with the deploymentTriggers query, then
railway api 'mutation { deploymentTriggerUpdate(id: "<trigger id>", input: { checkSuites: true }) { checkSuites } }'
```

Measured latency is in [docs/benchmarks.md](../../docs/benchmarks.md#room-sync-phase-6).
