# 0018: Rooms: one shared drawing, live strokes alongside, your own strokes to change

- Status: accepted
- Date: 2026-12-03

## Context

The brief's Phase 6 asks for:

- **Painting together:** "share a link; friends join and paint in the same canvas in real time, each with their own glowing hand cursor";
- **The document:** a Yjs schema in `packages/collab`;
- **The server:** persistence, a limit per room, and expiry of idle rooms;
- **While drawing:** live strokes through Awareness, finished strokes in the document, and per-user undo;
- **Tests:** a convergence test and a reconnect test;
- **Deployment:** a Dockerfile and deploy config.

The owner decided two things:

- **Each person changes only their own strokes,** not everything.
- **Hosting is chosen later,** from free options compared first. Everything is built and tested locally until then.

## Decision

1. **Hocuspocus 4.9, server and provider.** The brief allowed it "if it is a better fit after you check current docs", and it is:
   - **The y-websocket server is a poor fit.** Its package, `@y/websocket-server`, is at 0.1.5 and depends on a Yjs 14 pre-release, while the clients use Yjs 13.6.
   - **Hocuspocus is current.** It was updated in November 2026 and runs on Yjs 13.6.
   - **It has the hooks Phase 6 needs:** refusing a connection with a reason, loading and storing documents, and relaying stateless messages.

2. **The document holds finished strokes.** It has one map, `strokes`, keyed by stroke id.
   - **Each value is a plain object, not a nested `Y.Map`.** A stroke never changes once finished: snapping and the eraser replace it with new ids. So the brief's map-per-stroke would only add overhead.
   - **The value holds:** the author, brush, color, size, start time, and shape. Its points are packed as little-endian float32s, five per point: x, y, depth, time since the start, and the nib angle (NaN when there is none). That's about 20 bytes a point.
   - **Every value is checked when read,** as opening a drawing file is. It came from someone else's browser. An invalid value is skipped.

3. **One shared space.** Everyone in a room draws on one 4:3 canvas, the camera's usual shape, on one clock: wall-clock milliseconds.
   - **Each person maps it onto their own frame** the way an opened drawing is placed: scaled uniformly and centered. So a 16:9 window and a 4:3 camera line up.
   - **Times convert by a fixed offset** from the session clock. Fading and replay then work for strokes drawn on another device.
   - **The mapping lives in `roomSpace`,** in collab. It's applied again whenever the local frame changes, for example when the camera starts.

4. **Your own strokes only.**
   - **Authorship:** each stroke carries its author, a stable, anonymous id kept in the browser. Your strokes stay yours across reloads.
   - **What's limited:** the eraser, Clear, snapping, Refine, opening a drawing file, and doodle guesses all work only on your own strokes.
   - **A safety net in the store:** `RoomStrokes` refuses any replacement that would remove someone else's stroke. Otherwise its replacement pieces would become yours.

5. **Per-person undo.** `RoomStrokes` implements core's new `StrokeStore` interface, as `History` does.
   - **Only your changes are undoable:** local changes run in transactions with one origin, and a `Y.UndoManager` tracks only that origin.
   - **Undo steps:** each change is its own step. Calls to replace in one group (one erase gesture) merge into one, as they do alone.

6. **Live strokes as relayed messages, not Awareness.**
   - **Why not Awareness:** it sends a person's whole state on every change, so sending a growing stroke that way costs more the longer the stroke gets. Instead, only the new points go out, at most 30 times a second, as stateless messages. The server relays them to everyone else in the room and never stores them.
   - **Joining mid-stroke:** each message carries the stroke's style and start time, so someone who joins partway through sees the stroke from that point on.
   - **When receivers drop a stroke:**
     - once the document has its finished copy;
     - 1.5 s after its end arrives, so it doesn't flicker out before the finished copy does;
     - after 4 s with nothing new, because its sender has gone.
   - **Limits:** at most 64 strokes in progress across the room, and every message is checked.

7. **Presence through Awareness:** a name, a cursor color, and up to 4 cursors per person, in room units.
   - It's sent at most 15 times a second, and only when it changes.
   - **Remote cursors** are the same glowing markers as your own pen, in their color, with their name by their first cursor.
   - **Names** are made from two short word lists ("Neon Heron"), never a real name.

8. **The server** (`apps/realtime`):
   - **Room ids** are 21 URL-safe characters, about 126 random bits. A malformed id is refused with `bad-room`.
   - **Room size:** at most 8 connections per room. The ninth is refused with `room-full`.
   - **Saving:** each room is stored as one Yjs update in SQLite, 2 s after a change and at most 10 s after the first unsaved one. It's loaded when someone returns.
   - **Built-in SQLite instead of `better-sqlite3`.** The server uses Node's built-in `node:sqlite`, where the brief named `better-sqlite3`. There's no native module to build. The cost is one "experimental" warning at startup, and the image pins Node 22.20.
   - **Expiry:** an hourly sweep deletes rooms nobody has changed for 30 days, but never a room someone has open.
   - **Size limits:** WebSocket messages up to 4 MB; live-stroke messages over 64 KB are dropped.
   - **Origins:** browsers from other origins are refused when `ALLOWED_ORIGINS` is set.
   - **Health:** `GET /health` answers with the number of rooms and people.

9. **In the studio:**
   - **Starting a room:** "Paint together" in the dock starts a room from the drawing on screen, as one undo step, and copies its link (`/r/<id>`). It's in the dock and not the gesture menu: copying to the clipboard needs a click.
   - **Joining:** opening a link joins that room.
   - **Leaving:** the picture stays on screen as a drawing of your own.
   - **The room chip** shows who's here, the connection state ("Offline. Reconnecting…"), and when a room is full or a link isn't a room.
   - **Loading:** the room code (Yjs and the provider) loads only when you join a room: 35 KB compressed. The first load grew by 2.4 KB.

10. **Deployment:**
    - **The Dockerfile** (`apps/realtime/Dockerfile`, built from the repository root) works on any host that runs Docker images. Rooms are saved to a disk mounted at `/data`.
    - **Image contents:** it holds only the server and its three runtime dependencies. A `.dockerignore` keeps `.env` files and local-only files out of the build.
    - **The host is Railway's free plan.** The owner compared free options first and chose it. It needs no card, has a monthly allowance of $5 (this server should use about $1.30 of it), and runs this image unchanged. If the allowance runs out, the service stops until the next month; it's never billed.
    - **The settings** were made with the Railway CLI and its public API, because Railway's config files are deprecated. They're recorded in `apps/realtime/README.md`:
      - built from this Dockerfile;
      - a 500 MB volume at `/data`;
      - a `/health` check before each deploy goes live;
      - restarts on failure;
      - sleeps while nobody is connected;
      - redeploys only when the server's files change, and only after CI passes.
    - **Region: California** (`sfo`), near the owner. Railway first placed it in Virginia; moving the service and its volume was free and kept the saved rooms. California measured 19 ms faster at the median (Evidence).

## Evidence

- **Collab unit tests (40):**
  - encoding round trips, and rejecting invalid strokes and messages;
  - your own strokes only;
  - per-person undo while someone else keeps drawing;
  - grouped erasing;
  - live strokes rebuilt across different frames and clocks;
  - presence.
- **Convergence:** three documents make 60 random adds, replacements, clears, undos, and redos, with updates delivered late and out of order. All end identical, for each of 5 seeds. Edits made offline merge when two documents reconnect.
- **Server tests (9),** against real servers and real clients:
  - syncing;
  - the room limit and bad ids;
  - live strokes relayed to everyone but the sender, and never stored;
  - the size limit on live messages;
  - a room surviving a restart;
  - expiry that skips open rooms;
  - refusing other origins;
  - edits made while disconnected merging on reconnect.
- **End to end,** two browsers against the real server:
  - one starts a room;
  - the other joins by its link;
  - the first person's cursor shows on the second screen, with their name;
  - strokes appear on both screens;
  - one person's undo can't take back the other's stroke;
  - Clear removes only your own strokes, and undo brings them back;
  - leaving keeps the picture.
- **Sync latency** (`pnpm --filter @afterglow/realtime bench:sync`), two clients on the M3 Pro:

  | Server                         | Finished stroke p50 / p95 | Live message p50 / p95 |
  | ------------------------------ | ------------------------- | ---------------------- |
  | In the same process (loopback) | 1.5 / 2.9 ms              | 0.5 / 1.0 ms           |
  | The Docker image, local        | 4.0 / 5.1 ms              | 1.5 / 2.1 ms           |
  | Railway, Virginia (`iad`)      | 94 / 179 ms               | 91 / 122 ms            |
  | Railway, California (`sfo`)    | 76 / 157 ms               | 73 / 116 ms            |
  - **Local rows:** the software's own cost.
  - **Railway rows:** the clients ran on the owner's machine in the western US, so each change made the round trip from there to Railway and back. A plain ping to Railway's edge took 41–93 ms from there.
  - **California,** run again, measured 76 / 159 ms and 71 / 157 ms.

- **The Docker image** builds and passes its health check. After a restart, its saved room was still there.
- **The deployed server** passes the same two-person browser test, with the studio built to use it. A room written before two restarts and the move to California was still there after them.

## Alternatives considered

- **The y-websocket server.** See decision 1.
- **Live strokes through Awareness,** as the brief suggested. See decision 6.
- **Strokes stored in each person's own frame.** Then a 16:9 window and a 4:3 camera wouldn't line up.
- **Everyone can change everything.** The owner chose your own strokes only, so nobody can wipe a friend's work by accident or as a joke.
- **A hosted Yjs service,** such as Liveblocks. It caps connections per room and adds an outside account, and the brief asks for our own server.
- **Cloudflare Durable Objects,** on the free plan. Checked against Cloudflare's docs and the `y-partyserver` source:
  - **A rewrite:** the server and the client's connection code would be rewritten with `y-partyserver`. Its sleep-while-idle mode is opt-in, and it reloads a room from storage on waking. It also doesn't save when a room empties, despite its README.
  - **A CPU limit:** 10 ms of CPU per message on Workers Free, which loading a large room on waking may not fit.
  - **A daily request cap** (100,000), which may not count WebSocket messages at the 20:1 rate on the free plan, since the docs list that rate under paid. Without it, one person drawing would use the day's allowance in about 40 minutes, and a full room of 8 in under 5.
- **Other free hosts:**
  - **Fly.io:** a card is needed, and going over its $5 bills you.
  - **Render:** no disk on the free tier.
  - **Oracle's always-free servers:** a card, a phone number, and a server to look after.

## Consequences

- **Anyone with the link can join.** Links are unguessable, but they're the only access control, and rooms are kept for 30 days after their last change.
- **It sleeps when nobody is connected.** The first person after a sleep waits for it to wake, and the studio shows "Joining the room…" meanwhile.
- **One server instance.** Rooms and connection counts live in its memory, so more instances would need Hocuspocus's Redis extension.
- **A room's document isn't capped,** apart from each message's size.
- **Clocks differ between devices.** Fading and replay order for someone else's strokes are off by the difference between the two devices' clocks, usually well under a second.
- **Someone else's Sparks strokes don't throw sparks** while they're being drawn on your screen.
- **Names are generated and can't be changed yet.**
