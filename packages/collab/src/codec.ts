// A finished stroke as stored in a room's document (ADR 0018): plain fields plus its
// points packed as little-endian float32s, in room units on the shared clock. Strokes
// never change once finished (snapping and the eraser replace them), so each is one
// value in the strokes map rather than a nested Y.Map. Anything read back came from
// another person's browser, so decoding checks every field, as opening a file does.

import {
  BRUSH_IDS,
  DRAWING_LIMITS,
  SHAPE_KINDS,
  type BrushId,
  type ShapeKind,
  type Stroke,
  type StrokePoint,
} from '@afterglow/core';
import { toLocalPoint, toSharedPoint, type RoomSpace } from './space.ts';

/** Floats per point: x, y, depth, time since the stroke began, nib angle (NaN when none). */
const FIELDS = 5;
const BYTES = FIELDS * 4;

export interface StoredStroke {
  /** Who drew it: a stable, anonymous id per browser. */
  author: string;
  brush: BrushId;
  color: string;
  /** Base width in room units. */
  size: number;
  /** When it began, on the shared clock (ms). */
  createdAt: number;
  shape?: ShapeKind;
  points: Uint8Array;
}

export function encodeStroke(stroke: Stroke, author: string, space: RoomSpace): StoredStroke {
  const createdAt = stroke.createdAt + space.clock;
  const view = new DataView(new ArrayBuffer(stroke.points.length * BYTES));
  stroke.points.forEach((p, i) => {
    const shared = toSharedPoint(p, space);
    const at = i * BYTES;
    view.setFloat32(at, shared.x, true);
    view.setFloat32(at + 4, shared.y, true);
    view.setFloat32(at + 8, shared.depth, true);
    view.setFloat32(at + 12, shared.t - createdAt, true);
    view.setFloat32(at + 16, shared.angle ?? Number.NaN, true);
  });
  const stored: StoredStroke = {
    author,
    brush: stroke.brush,
    color: stroke.color,
    size: stroke.size / space.scale,
    createdAt,
    points: new Uint8Array(view.buffer),
  };
  if (stroke.shape) stored.shape = stroke.shape;
  return stored;
}

export const MAX_AUTHOR = 64;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The stroke and its author, in local units and time, or null if `value` isn't a valid stored stroke. */
export function decodeStroke(id: string, value: unknown, space: RoomSpace): { stroke: Stroke; author: string } | null {
  if (!isObject(value) || id.length > 200) return null;
  const { author, brush, color, size, createdAt, shape, points } = value;
  if (typeof author !== 'string' || author.length === 0 || author.length > MAX_AUTHOR) return null;
  if (!BRUSH_IDS.includes(brush as BrushId)) return null;
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return null;
  if (!finite(size) || size < DRAWING_LIMITS.size.min || size > DRAWING_LIMITS.size.max) return null;
  if (!finite(createdAt)) return null;
  if (shape !== undefined && !SHAPE_KINDS.includes(shape as ShapeKind)) return null;
  if (!(points instanceof Uint8Array) || points.length % BYTES !== 0) return null;
  const count = points.length / BYTES;
  if (count > DRAWING_LIMITS.pointsPerStroke) return null;
  const view = new DataView(points.buffer, points.byteOffset, points.byteLength);
  const out: StrokePoint[] = [];
  const { extent } = DRAWING_LIMITS;
  for (let i = 0; i < count; i++) {
    const at = i * BYTES;
    const x = view.getFloat32(at, true);
    const y = view.getFloat32(at + 4, true);
    const depth = view.getFloat32(at + 8, true);
    const dt = view.getFloat32(at + 12, true);
    const angle = view.getFloat32(at + 16, true);
    if (![x, y, depth, dt].every(Number.isFinite) || Math.abs(x) > extent || Math.abs(y) > extent) return null;
    if (depth <= 0 || depth > 100) return null;
    const shared: StrokePoint = { x, y, depth, t: createdAt + dt };
    if (Number.isFinite(angle)) shared.angle = angle;
    out.push(toLocalPoint(shared, space));
  }
  const stroke: Stroke = {
    id,
    brush: brush as BrushId,
    color,
    size: size * space.scale,
    createdAt: createdAt - space.clock,
    points: out,
  };
  if (shape !== undefined) stroke.shape = shape as ShapeKind;
  return { stroke, author };
}
