// Strokes still being drawn, streamed to the rest of the room as they grow (ADR 0018).
// Finished strokes go into the document; while a stroke is drawn, only its new points
// are sent, as small messages relayed by the server and never stored. Sending the whole
// stroke on every change (as Awareness would) grows with its length.
//
// Each message carries the stroke's style and start time, so someone who joins mid-stroke
// sees it from that point on. Receivers keep a stroke until the document has it, its end
// arrives and a moment passes (so a stroke doesn't flicker out before its finished copy
// arrives), or nothing new arrives for a while (its sender left).

import { BRUSH_IDS, DRAWING_LIMITS, type BrushId, type Stroke, type StrokePoint } from '@afterglow/core';
import { toLocalPoint, toSharedPoint, type RoomSpace } from './space.ts';

/** Values per point: x, y, depth, ms since the stroke began, nib angle (null when none). */
const PER_POINT = 5;

export type LiveMessage =
  | {
      type: 'live';
      id: string;
      brush: BrushId;
      color: string;
      /** Room units. */
      size: number;
      /** When the stroke began, on the shared clock. */
      t0: number;
      /** Index of the first point in `p`. */
      from: number;
      p: Array<number | null>;
    }
  | { type: 'end'; id: string };

const round = (v: number, step: number) => Math.round(v / step) * step;

/** Turns this person's strokes in progress into messages: each one's new points, and an end for each that stopped. */
export class LiveSender {
  private sent = new Map<string, number>();

  update(active: readonly Stroke[], space: RoomSpace): LiveMessage[] {
    const out: LiveMessage[] = [];
    const now = new Set<string>();
    for (const s of active) {
      now.add(s.id);
      const from = this.sent.get(s.id) ?? 0;
      if (s.points.length <= from) continue;
      const t0 = s.createdAt + space.clock;
      const p: Array<number | null> = [];
      for (const point of s.points.slice(from)) {
        const shared = toSharedPoint(point, space);
        p.push(
          round(shared.x, 0.1),
          round(shared.y, 0.1),
          round(shared.depth, 0.001),
          Math.round(shared.t - t0),
          shared.angle === undefined ? null : round(shared.angle, 0.001),
        );
      }
      out.push({ type: 'live', id: s.id, brush: s.brush, color: s.color, size: s.size / space.scale, t0, from, p });
      this.sent.set(s.id, s.points.length);
    }
    for (const id of this.sent.keys()) {
      if (now.has(id)) continue;
      this.sent.delete(id);
      out.push({ type: 'end', id });
    }
    return out;
  }
}

export interface LiveLimits {
  /** Strokes in progress kept at once, across the room. */
  strokes: number;
  /** After its end, a stroke stays this long (ms) for its finished copy to arrive. */
  endGraceMs: number;
  /** A stroke with nothing new for this long (ms) is dropped: its sender has gone. */
  idleMs: number;
}

export const DEFAULT_LIVE_LIMITS: LiveLimits = { strokes: 64, endGraceMs: 1500, idleMs: 4000 };

interface Remote {
  brush: BrushId;
  color: string;
  size: number;
  t0: number;
  points: StrokePoint[];
  seen: number;
  ended: number | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Other people's strokes in progress, built from their messages. */
export class RemoteLive {
  private items = new Map<string, Remote>();
  private readonly limits: LiveLimits;

  constructor(limits: LiveLimits = DEFAULT_LIVE_LIMITS) {
    this.limits = limits;
  }

  get size(): number {
    return this.items.size;
  }

  /** Applies a message from someone else; false if it was invalid or changed nothing. */
  apply(message: unknown, now: number): boolean {
    if (!isObject(message) || typeof message['id'] !== 'string' || message['id'].length > 200) return false;
    const id = message['id'];
    if (message['type'] === 'end') {
      const item = this.items.get(id);
      if (!item || item.ended !== null) return false;
      item.ended = now;
      return false;
    }
    if (message['type'] !== 'live') return false;
    const { brush, color, size, t0, from, p } = message;
    if (!BRUSH_IDS.includes(brush as BrushId)) return false;
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return false;
    if (!finite(size) || size < DRAWING_LIMITS.size.min || size > DRAWING_LIMITS.size.max) return false;
    if (!finite(t0) || !finite(from) || from < 0 || !Array.isArray(p) || p.length % PER_POINT !== 0) return false;
    const points: StrokePoint[] = [];
    for (let i = 0; i < p.length; i += PER_POINT) {
      const [x, y, depth, dt, angle] = p.slice(i, i + PER_POINT) as unknown[];
      if (!finite(x) || !finite(y) || !finite(depth) || !finite(dt) || depth <= 0) return false;
      if (Math.abs(x) > DRAWING_LIMITS.extent || Math.abs(y) > DRAWING_LIMITS.extent) return false;
      const point: StrokePoint = { x, y, depth, t: t0 + dt };
      if (finite(angle)) point.angle = angle;
      else if (angle !== null) return false;
      points.push(point);
    }
    let item = this.items.get(id);
    if (!item) {
      if (this.items.size >= this.limits.strokes) return false;
      item = { brush: brush as BrushId, color, size, t0, points: [], seen: now, ended: null };
      this.items.set(id, item);
    }
    if (item.points.length + points.length > DRAWING_LIMITS.pointsPerStroke) return false;
    // A gap means messages were missed (say, joining mid-stroke): draw on from what arrived.
    if (from < item.points.length) item.points.length = from;
    item.points.push(...points);
    item.seen = now;
    return points.length > 0;
  }

  /**
   * Drops strokes that are finished: the document has them (`committed`), their end
   * arrived a moment ago, or their sender went quiet. True if any were dropped.
   */
  prune(now: number, committed: (id: string) => boolean): boolean {
    let changed = false;
    for (const [id, item] of this.items) {
      const ended = item.ended !== null && now - item.ended > this.limits.endGraceMs;
      if (committed(id) || ended || now - item.seen > this.limits.idleMs) {
        this.items.delete(id);
        changed = true;
      }
    }
    return changed;
  }

  /** The strokes in progress, in local units and time. */
  strokes(space: RoomSpace): Stroke[] {
    return [...this.items].map(([id, item]) => ({
      id,
      brush: item.brush,
      color: item.color,
      size: item.size * space.scale,
      createdAt: item.t0 - space.clock,
      points: item.points.map((p) => toLocalPoint(p, space)),
    }));
  }

  clear(): void {
    this.items.clear();
  }
}
