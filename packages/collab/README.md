# @afterglow/collab

Shared rooms ([ADR 0018](../../docs/adr/0018-rooms.md)): what a room's Yjs document holds, and how the studio reads and edits it.

- **`RoomStrokes`** is the studio's stroke store in a room. It implements core's `StrokeStore`, as `History` does when painting alone.
  - Every finished stroke is one value in the document's `strokes` map, with its author.
  - Each person changes only their own strokes, and undo takes back only their own changes.
- **`LiveSender` and `RemoteLive`** stream strokes still being drawn. Only new points are sent, as small messages the server relays without storing.
- **`presenceState` and `readPeer`** describe who is in the room and where their hands are, through Yjs Awareness.
- **`roomSpace`** maps the room's shared 4:3 canvas and clock onto each person's own frame and session clock.

Anything read from the document or from a message came from someone else's browser, so it's checked before use.

Like core, this package is pure: no DOM, network, clock, or randomness. The web app connects it to the server and passes time and ids in.
