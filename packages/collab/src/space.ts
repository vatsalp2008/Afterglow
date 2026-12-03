// Where shared strokes live (ADR 0018). Everyone in a room draws on one 4:3 canvas, the
// camera's usual shape, on one clock. Each person maps it onto their own frame the way
// an opened drawing is placed (uniformly scaled and centered), and onto their own
// session clock by an offset, so a 16:9 window and a 4:3 camera line up, and fading and
// replay work for strokes drawn on another device.

import { frameForAspect, type FrameSize, type StrokePoint, type Vec2 } from '@afterglow/core';

/** The room's canvas, in the same units as a local one (1000 tall). */
export const ROOM_FRAME: FrameSize = frameForAspect(4 / 3);

/** Maps the room's canvas and clock onto this person's. */
export interface RoomSpace {
  /** Room units to local canvas units. */
  scale: number;
  dx: number;
  dy: number;
  /** Shared time minus local session time, in ms. */
  clock: number;
}

/**
 * The mapping for a local frame and clock offset. `clock` is shared time minus local
 * time, for example wall-clock ms minus session ms, measured by the caller.
 */
export function roomSpace(local: FrameSize, clock: number): RoomSpace {
  const scale = Math.min(local.width / ROOM_FRAME.width, local.height / ROOM_FRAME.height);
  return {
    scale,
    dx: (local.width - ROOM_FRAME.width * scale) / 2,
    dy: (local.height - ROOM_FRAME.height * scale) / 2,
    clock,
  };
}

export const toLocalXY = (p: Vec2, s: RoomSpace): Vec2 => ({ x: p.x * s.scale + s.dx, y: p.y * s.scale + s.dy });
export const toSharedXY = (p: Vec2, s: RoomSpace): Vec2 => ({ x: (p.x - s.dx) / s.scale, y: (p.y - s.dy) / s.scale });

export function toLocalPoint(p: StrokePoint, s: RoomSpace): StrokePoint {
  const out: StrokePoint = { ...toLocalXY(p, s), depth: p.depth, t: p.t - s.clock };
  if (p.angle !== undefined) out.angle = p.angle;
  return out;
}

export function toSharedPoint(p: StrokePoint, s: RoomSpace): StrokePoint {
  const out: StrokePoint = { ...toSharedXY(p, s), depth: p.depth, t: p.t + s.clock };
  if (p.angle !== undefined) out.angle = p.angle;
  return out;
}
