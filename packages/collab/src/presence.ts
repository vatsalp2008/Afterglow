// Who is in a room and where their hands are, shared through Yjs Awareness (ADR 0018).
// Each person's state is small (a name, a color, and up to a few cursors), so Awareness
// sending it whole on every change is fine. Cursors are in room units; a state read
// from someone else is checked before use.

import { DRAWING_LIMITS, type Vec2 } from '@afterglow/core';
import { toLocalXY, toSharedXY, type RoomSpace } from './space.ts';
import { MAX_AUTHOR } from './codec.ts';

export const MAX_NAME = 32;
/** Cursors per person: two hands, or a few fingers on a touch screen. */
export const MAX_CURSORS = 4;

export interface PresenceUser {
  /** The same anonymous id as on their strokes. */
  id: string;
  name: string;
  /** Hex color for their cursor and name. */
  color: string;
}

export interface Cursor extends Vec2 {
  /** Pen down. */
  drawing: boolean;
}

/** One person's Awareness state, in room units. */
export interface PresenceState {
  user: PresenceUser;
  cursors: Cursor[];
}

export interface Peer extends PresenceUser {
  /** Awareness client id: unique per open studio. */
  clientId: number;
  /** In local canvas units. */
  cursors: Cursor[];
}

export function presenceState(user: PresenceUser, cursors: readonly Cursor[], space: RoomSpace): PresenceState {
  return {
    user,
    cursors: cursors.slice(0, MAX_CURSORS).map((c) => {
      const p = toSharedXY(c, space);
      return { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, drawing: c.drawing };
    }),
  };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Someone else's state as a peer in local units, or null if it isn't a valid presence. */
export function readPeer(clientId: number, state: unknown, space: RoomSpace): Peer | null {
  if (!isObject(state) || !isObject(state['user'])) return null;
  const { id, name, color } = state['user'];
  if (typeof id !== 'string' || id.length === 0 || id.length > MAX_AUTHOR) return null;
  if (typeof name !== 'string' || name.trim().length === 0) return null;
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return null;
  const raw = Array.isArray(state['cursors']) ? state['cursors'].slice(0, MAX_CURSORS) : [];
  const cursors: Cursor[] = [];
  for (const c of raw) {
    if (!isObject(c) || !finite(c['x']) || !finite(c['y'])) continue;
    if (Math.abs(c['x']) > DRAWING_LIMITS.extent || Math.abs(c['y']) > DRAWING_LIMITS.extent) continue;
    cursors.push({ ...toLocalXY({ x: c['x'], y: c['y'] }, space), drawing: c['drawing'] === true });
  }
  return { clientId, id, name: name.trim().slice(0, MAX_NAME), color, cursors };
}
