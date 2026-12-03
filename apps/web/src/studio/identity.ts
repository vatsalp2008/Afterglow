// Who you are in rooms (ADR 0018): an anonymous id, a friendly name, and a cursor color,
// made once and kept in this browser, so your strokes stay yours across reloads. Never
// a real name: rooms are shared by link.

import type { PresenceUser } from '@afterglow/collab';

const KEY = 'afterglow:me';

const GLOWS = [
  'Neon',
  'Argon',
  'Sodium',
  'Xenon',
  'Ember',
  'Comet',
  'Aurora',
  'Halogen',
  'Krypton',
  'Phosphor',
  'Spark',
  'Glow',
];
const CREATURES = ['Fox', 'Moth', 'Heron', 'Otter', 'Lynx', 'Finch', 'Hare', 'Wren', 'Owl', 'Koi', 'Seal', 'Swift'];
/** Bright enough to read as light on the darkroom, and distinct from each other. */
export const CURSOR_COLORS = ['#FFB547', '#4FE0FF', '#FF5FA2', '#A98BFF', '#7DFFB2', '#FF7A45', '#5EA8FF', '#F4F06B'];

/** URL-safe characters for ids, 64 of them, so each is 6 random bits. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function randomId(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => ALPHABET[b & 63]).join('');
}

/** A new room id: 21 characters, about 126 random bits, so rooms can't be guessed. */
export const newRoomId = (): string => randomId(21);

export const ROOM_ID = /^[A-Za-z0-9_-]{21}$/;

const pick = <T>(items: readonly T[]): T => items[crypto.getRandomValues(new Uint32Array(1))[0]! % items.length]!;

function isUser(v: unknown): v is PresenceUser {
  if (typeof v !== 'object' || v === null) return false;
  const u = v as Record<string, unknown>;
  return typeof u['id'] === 'string' && typeof u['name'] === 'string' && typeof u['color'] === 'string';
}

/** This browser's identity, made the first time. */
export function me(): PresenceUser {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (isUser(saved)) return saved;
  } catch {
    // Unreadable: make a new one.
  }
  const made = { id: randomId(16), name: `${pick(GLOWS)} ${pick(CREATURES)}`, color: pick(CURSOR_COLORS) };
  try {
    localStorage.setItem(KEY, JSON.stringify(made));
  } catch {
    // No storage (private mode): a new identity each visit.
  }
  return made;
}

/** The room in the address (/r/<id>), if any. */
export function roomFromPath(path: string, base: string): string | null {
  const rest = path.startsWith(base) ? path.slice(base.length) : path;
  const match = /^\/?r\/([^/]+)\/?$/.exec(rest);
  return match && ROOM_ID.test(match[1]!) ? match[1]! : null;
}
