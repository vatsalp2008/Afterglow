// Builds the landing page's hero drawing (public/hero/afterglow-hero.json) from real
// air-drawn doodles: p1's labeled set in fixtures/doodles, recorded with ?record=doodles.
// Each doodle keeps its strokes and their recorded timing; this only places them into one
// night scene, gives them light-painting colors and brushes, and draws them one after
// another. The studio replays the result as a timelapse with the real renderer.
//
//   node apps/web/scripts/make-hero.mjs

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const dir = join(root, 'fixtures', 'doodles');
const file = readdirSync(dir).find((f) => f.includes('-p1-'));
if (!file) throw new Error('No p1 doodle set in fixtures/doodles');
const set = JSON.parse(readFileSync(join(dir, file), 'utf8'));

const PALETTE = {
  sodium: '#FFB547',
  tungsten: '#FFE3B0',
  ledCyan: '#5CE1E6',
  gelMagenta: '#FF4FA3',
  gelViolet: '#9D7BFF',
};

/** The scene, in a 1300 x 1000 box: sky first, then the ground, whose base is y = 900. */
const SCENE = { width: 1300, height: 1000 };
const PIECES = [
  { item: 25, label: 'moon', at: [200, 230], height: 260, brush: 'neon', color: PALETTE.tungsten, size: 10 },
  { item: 30, label: 'star', at: [560, 140], height: 140, brush: 'sparks', color: PALETTE.sodium, size: 9 },
  { item: 23, label: 'star', at: [1000, 220], height: 110, brush: 'sparks', color: PALETTE.tungsten, size: 9 },
  { item: 28, label: 'cloud', at: [760, 330], height: 115, brush: 'neon', color: PALETTE.gelViolet, size: 10 },
  { item: 15, label: 'tree', at: [1110, 720], height: 360, brush: 'ribbon', color: PALETTE.ledCyan, size: 13 },
  { item: 31, label: 'house', at: [700, 690], height: 420, brush: 'neon', color: PALETTE.sodium, size: 10 },
  { item: 27, label: 'flower', at: [150, 795], height: 210, brush: 'neon', color: PALETTE.gelMagenta, size: 10 },
  { item: 19, label: 'cat', at: [360, 815], height: 170, brush: 'neon', color: PALETTE.tungsten, size: 10 },
];
/** Pause between one doodle ending and the next beginning, in recorded ms. */
const GAP_MS = 600;

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
const strokes = [];
let clock = 0;
for (const [n, piece] of PIECES.entries()) {
  const item = set.items[piece.item];
  if (!item || item.label !== piece.label) throw new Error(`Item ${String(piece.item)} isn't a ${piece.label}`);
  const points = item.strokes.flatMap((s) => s.points);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const ts = points.map((p) => p.t);
  const box = {
    x: Math.min(...xs),
    y: Math.min(...ys),
    w: Math.max(...xs) - Math.min(...xs),
    h: Math.max(...ys) - Math.min(...ys),
  };
  const scale = piece.height / box.h;
  const t0 = Math.min(...ts);
  const centre = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  for (const [k, s] of item.strokes.entries()) {
    const mapped = s.points.map((p) => {
      const out = {
        x: round(piece.at[0] + (p.x - centre.x) * scale, 2),
        y: round(piece.at[1] + (p.y - centre.y) * scale, 2),
        depth: round(p.depth, 3),
        t: round(clock + p.t - t0, 1),
      };
      if (p.angle !== undefined) out.angle = round(p.angle, 4);
      return out;
    });
    strokes.push({
      id: `hero-${String(n)}-${String(k)}`,
      brush: piece.brush,
      color: piece.color,
      size: piece.size,
      createdAt: mapped[0].t,
      points: mapped,
    });
  }
  clock += Math.max(...ts) - t0 + GAP_MS;
}

const drawing = {
  format: 'afterglow.drawing',
  version: 1,
  frame: SCENE,
  strokes,
  title: 'a night drawn in the air',
};
const out = join(root, 'apps', 'web', 'public', 'hero', 'afterglow-hero.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(drawing));
console.log(
  `wrote ${out.slice(root.length + 1)}: ${String(strokes.length)} strokes, ${String(strokes.reduce((n, s) => n + s.points.length, 0))} points, ${(clock / 1000).toFixed(1)} s as drawn`,
);
