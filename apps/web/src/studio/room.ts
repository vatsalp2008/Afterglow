// A live room (ADR 0018): the connection to the rooms server, and the collab pieces it
// drives. The studio calls `tick` once a frame. It sends this person's strokes in
// progress and cursors, at most 30 and 15 times a second, and gathers everyone else's.
// Finished strokes travel through the shared document (`strokes`), which the studio uses
// as its stroke store.

import {
  LiveSender,
  presenceState,
  readPeer,
  RemoteLive,
  RoomStrokes,
  roomSpace,
  type Cursor,
  type Peer,
  type PresenceUser,
  type RoomSpace,
} from '@afterglow/collab';
import type { FrameSize, Stroke } from '@afterglow/core';
import { HocuspocusProvider, WebSocketStatus } from '@hocuspocus/provider';
import * as Y from 'yjs';

export type RoomStatus = 'connecting' | 'connected' | 'offline' | 'full' | 'refused';

/** The rooms server: set per deployment, otherwise this host on port 1234 (the dev server). */
export const REALTIME_URL =
  (import.meta.env['VITE_REALTIME_URL'] as string | undefined) ??
  `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.hostname}:1234`;

const LIVE_EVERY_MS = 33;
const PRESENCE_EVERY_MS = 66;

export interface RoomCallbacks {
  onStatus: (status: RoomStatus) => void;
  /** The people here changed (joined, left, renamed). */
  onPeople: (peers: readonly Peer[]) => void;
}

export class RoomSession {
  readonly id: string;
  readonly strokes: RoomStrokes;
  private readonly doc = new Y.Doc();
  private readonly provider: HocuspocusProvider;
  private readonly user: PresenceUser;
  private readonly sender = new LiveSender();
  private readonly remote = new RemoteLive();
  private readonly callbacks: RoomCallbacks;
  private space: RoomSpace;
  /** Shared clock minus session clock (ms). */
  private readonly clock: number;
  private peersById = new Map<number, Peer>();
  private lastLive = Number.NEGATIVE_INFINITY;
  private lastPresence = Number.NEGATIVE_INFINITY;
  private presenceKey = '';
  private liveChanged = false;
  private status: RoomStatus = 'connecting';
  /** Resolves once the room's strokes have arrived the first time. */
  readonly synced: Promise<void>;

  constructor(
    id: string,
    user: PresenceUser,
    frame: FrameSize,
    clock: number,
    callbacks: RoomCallbacks,
    now: () => number,
  ) {
    this.id = id;
    this.user = user;
    this.clock = clock;
    const space = roomSpace(frame, clock);
    this.space = space;
    this.callbacks = callbacks;
    this.strokes = new RoomStrokes(this.doc, user.id, space);
    let resolveSynced: () => void = () => undefined;
    this.synced = new Promise((resolve) => (resolveSynced = resolve));
    this.provider = new HocuspocusProvider({
      url: REALTIME_URL,
      name: id,
      document: this.doc,
      onStatus: ({ status }) => {
        if (this.status === 'full' || this.status === 'refused') return;
        this.setStatus(
          status === WebSocketStatus.Connected
            ? 'connected'
            : status === WebSocketStatus.Connecting
              ? 'connecting'
              : 'offline',
        );
      },
      onSynced: () => resolveSynced(),
      onAuthenticationFailed: ({ reason }) => {
        this.setStatus(reason === 'room-full' ? 'full' : 'refused');
        // Retrying wouldn't help: the room is full, or isn't a room.
        this.provider.disconnect();
      },
      onStateless: ({ payload }) => {
        try {
          if (this.remote.apply(JSON.parse(payload), now())) this.liveChanged = true;
        } catch {
          // Not JSON: someone else's problem.
        }
      },
      onAwarenessChange: () => this.readPeers(),
    });
    this.provider.awareness?.setLocalState(presenceState(user, [], space));
  }

  get peers(): readonly Peer[] {
    return [...this.peersById.values()];
  }

  get state(): RoomStatus {
    return this.status;
  }

  /** A new local frame (the camera started or stopped). */
  setFrame(frame: FrameSize): void {
    const space = roomSpace(frame, this.clock);
    this.space = space;
    this.strokes.setSpace(space);
    this.readPeers();
    this.liveChanged = true;
  }

  /**
   * Once a frame: sends this person's strokes in progress and cursors (throttled), and
   * drops other people's strokes in progress that are done. True if those changed.
   */
  tick(now: number, active: readonly Stroke[], cursors: readonly Cursor[]): boolean {
    if (now - this.lastLive >= LIVE_EVERY_MS) {
      this.lastLive = now;
      for (const message of this.sender.update(active, this.space))
        this.provider.sendStateless(JSON.stringify(message));
    }
    if (now - this.lastPresence >= PRESENCE_EVERY_MS) {
      this.lastPresence = now;
      const state = presenceState(this.user, cursors, this.space);
      const key = JSON.stringify(state.cursors);
      if (key !== this.presenceKey) {
        this.presenceKey = key;
        this.provider.awareness?.setLocalState(state);
      }
    }
    if (this.remote.prune(now, (id) => this.strokes.authorOf(id) !== undefined)) this.liveChanged = true;
    const changed = this.liveChanged;
    this.liveChanged = false;
    return changed;
  }

  /** Other people's strokes in progress, in local units. */
  remoteLive(): Stroke[] {
    return this.remote.strokes(this.space);
  }

  destroy(): void {
    this.provider.awareness?.setLocalState(null);
    this.provider.destroy();
    this.strokes.destroy();
    this.doc.destroy();
  }

  private setStatus(status: RoomStatus): void {
    if (status === this.status) return;
    this.status = status;
    this.callbacks.onStatus(status);
  }

  private readPeers(): void {
    const awareness = this.provider.awareness;
    if (!awareness) return;
    const next = new Map<number, Peer>();
    for (const [clientId, state] of awareness.getStates()) {
      if (clientId === this.doc.clientID) continue;
      const peer = readPeer(clientId, state, this.space);
      if (peer) next.set(clientId, peer);
    }
    const before = this.peopleKey(this.peersById);
    this.peersById = next;
    if (this.peopleKey(next) !== before) this.callbacks.onPeople(this.peers);
  }

  private peopleKey(peers: ReadonlyMap<number, Peer>): string {
    return [...peers.values()].map((p) => `${String(p.clientId)}:${p.name}:${p.color}`).join('|');
  }
}
