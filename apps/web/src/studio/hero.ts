// The landing page's hero (Phase 7): a light painting drawn in the air with Afterglow,
// replayed live by the real renderer rather than shown as a video. scripts/make-hero.mjs
// builds the drawing from real air-drawn doodles (fixtures/doodles); this places it on the
// visible part of the canvas, beside the intro's text, and times its loop: the picture
// builds up at three times the pace it was drawn, holds, fades out together, and starts over.

import {
  buildTimeline,
  parseDrawing,
  type Drawing,
  type Rect,
  type Stroke,
  type Timeline,
  type TimelineOptions,
} from '@afterglow/core';

export const HERO_URL = `${import.meta.env.BASE_URL}hero/afterglow-hero.json`;

const PLAYBACK: TimelineOptions = { speed: 3, maxGapMs: 300, leadInMs: 600, tailMs: 0 };
/** After the last stroke, the whole picture holds this long, then fades out over HERO_FADE_MS. */
export const HERO_HOLD_MS = 2500;
export const HERO_FADE_MS = 1800;
/** Strokes never get thinner than this when the picture is scaled down (canvas units). */
const MIN_SIZE = 6;

/** The hero drawing, or null if it couldn't be loaded (the intro works without it). */
export async function loadHero(): Promise<Drawing | null> {
  try {
    const res = await fetch(HERO_URL);
    if (!res.ok) return null;
    const parsed = parseDrawing(await res.text());
    return parsed.ok ? parsed.drawing : null;
  } catch {
    return null;
  }
}

/**
 * The drawing placed on the visible canvas: on a wide screen in the right part, clear of
 * the landing page's text and the gradient behind it (Intro.module.css); on a tall one
 * along the bottom, below the text.
 */
export function placeHero(drawing: Drawing, visible: Rect): Stroke[] {
  const { width, height } = drawing.frame;
  const vw = visible.right - visible.left;
  const vh = visible.bottom - visible.top;
  const wide = vw >= vh;
  const scale = wide
    ? Math.min((vw * 0.52) / width, (vh * 0.8) / height)
    : Math.min((vw * 0.94) / width, (vh * 0.38) / height);
  const x = wide ? visible.right - width * scale - vw * 0.04 : visible.left + (vw - width * scale) / 2;
  const y = wide ? visible.top + (vh - height * scale) / 2 : visible.bottom - height * scale - vh * 0.04;
  return drawing.strokes.map((s) => ({
    ...s,
    size: Math.max(MIN_SIZE, s.size * scale),
    points: s.points.map((p) => ({ ...p, x: x + p.x * scale, y: y + p.y * scale })),
  }));
}

export function heroTimeline(strokes: readonly Stroke[]): Timeline {
  return buildTimeline(strokes, PLAYBACK, 'hero:');
}

/**
 * The finished picture as one exposure taken at `t`: every point at the same time, under
 * new ids, so the renderer's fade (by each point's age) dims it all together.
 */
export function heroExposure(strokes: readonly Stroke[], t: number): Stroke[] {
  return strokes.map((s) => ({ ...s, id: `${s.id}:out`, points: s.points.map((p) => ({ ...p, t })) }));
}
