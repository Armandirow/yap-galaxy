import { distToSegment, type Pt } from '../../shared/geometry.ts';
import { inPolygon } from '../../shared/links.ts';

/** Where a creature can sit inside a loop: nothing drawn from this ever leaves it. */
export interface CreatureShape {
  /** The roomiest point found inside the loop. */
  pole: Pt;
  /** Distance from the pole to the nearest edge. */
  clearance: number;
  /** How far the body reaches from the pole, evenly round the circle. */
  radii: number[];
}

const SAMPLES = 48;
const GRID = 14;
/** The share of the way to the edge the body fills, leaving the loop's own glow clear. */
const FILL = 0.8;

function roomiest(loop: Pt[]): { pole: Pt; clearance: number } {
  const xs = loop.map((p) => p.x);
  const ys = loop.map((p) => p.y);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
  const clear = (p: Pt) => Math.min(...loop.map((a, i) => distToSegment(p, a, loop[(i + 1) % loop.length]!)));
  let pole = loop[0]!;
  let clearance = 0;
  const search = (cx: number, cy: number, sw: number, sh: number) => {
    for (let i = 0; i <= GRID; i++) {
      for (let j = 0; j <= GRID; j++) {
        const p = { x: cx - sw / 2 + (sw * i) / GRID, y: cy - sh / 2 + (sh * j) / GRID };
        if (!inPolygon(p, loop)) continue;
        const d = clear(p);
        if (d > clearance) [pole, clearance] = [p, d];
      }
    }
  };
  search(x0 + w / 2, y0 + h / 2, w, h);
  search(pole.x, pole.y, (2 * w) / GRID, (2 * h) / GRID);
  return { pole, clearance };
}

/** Distance from `from` along (dx, dy), a unit vector, to the first edge. */
function reach(loop: Pt[], from: Pt, dx: number, dy: number): number {
  let best = Infinity;
  loop.forEach((a, i) => {
    const b = loop[(i + 1) % loop.length]!;
    const [ex, ey] = [b.x - a.x, b.y - a.y];
    const det = ex * dy - ey * dx;
    if (det === 0) return;
    const t = (ex * (a.y - from.y) - ey * (a.x - from.x)) / det;
    const s = (dx * (a.y - from.y) - dy * (a.x - from.x)) / det;
    if (t > 0 && s >= 0 && s <= 1) best = Math.min(best, t);
  });
  return best;
}

export function creatureShape(loop: Pt[]): CreatureShape {
  const { pole, clearance } = roomiest(loop);
  const step = (Math.PI * 2) / SAMPLES;
  const radii = Array.from({ length: SAMPLES }, (_, i) =>
    Math.min(reach(loop, pole, Math.cos(i * step), Math.sin(i * step)) * FILL, clearance * 2.6));
  // A corner between two rays could poke through the line joining their ends, so both stop short of it.
  for (const p of loop) {
    const angle = (Math.atan2(p.y - pole.y, p.x - pole.x) + Math.PI * 2) % (Math.PI * 2);
    const limit = Math.hypot(p.x - pole.x, p.y - pole.y) * FILL;
    const i = Math.floor(angle / step) % SAMPLES;
    for (const k of [i, (i + 1) % SAMPLES]) radii[k] = Math.min(radii[k]!, limit);
  }
  return { pole, clearance, radii };
}

/** The body's edge, drawn at `scale` (at most 1) of its full reach, with an optional wobble below that. */
export function outline(shape: CreatureShape, scale: number, wobble: (i: number) => number = () => 1): Pt[] {
  const step = (Math.PI * 2) / shape.radii.length;
  return shape.radii.map((r, i) => {
    const length = r * scale * Math.min(1, wobble(i));
    return { x: shape.pole.x + Math.cos(i * step) * length, y: shape.pole.y + Math.sin(i * step) * length };
  });
}
