import { Container, Graphics } from 'pixi.js';
import { rng } from '../../shared/rng.ts';
import type { Constellation, Star } from '../../shared/types.ts';
import { PLAYER_COLORS } from '../lib/players.ts';
import type { Point } from './camera.ts';

interface Creature {
  shape: Constellation;
  root: Graphics;
  stars: Point[];
  centre: Point;
  colors: number[];
  bulges: number[];
  eyes: number;
  age: number;
}

const WAKE_MS = 1400;
const ease = (t: number) => 1 - (1 - t) ** 3;

/** Closed Catmull-Rom curve through every point. */
function smoothLoop(g: Graphics, points: Point[]): Graphics {
  const at = (i: number) => points[(i + points.length) % points.length]!;
  g.moveTo(at(0).x, at(0).y);
  for (let i = 0; i < points.length; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    g.bezierCurveTo(
      p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6,
      p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6,
      p2.x, p2.y,
    );
  }
  return g.closePath();
}

/** The living shape inside each constellation: a soft body through its stars, breathing and looking about. */
export class CreaturesLayer {
  container = new Container();
  #creatures = new Map<number, Creature>();

  /** Returns how many constellations appeared that should be celebrated. */
  set(shapes: Constellation[], stars: Star[], colorsOf: (c: Constellation) => number[], animate: boolean): number {
    const ids = new Set(shapes.map((c) => c.id));
    for (const [id, creature] of this.#creatures) {
      if (ids.has(id)) continue;
      creature.root.destroy();
      this.#creatures.delete(id);
    }
    let added = 0;
    for (const shape of shapes) {
      if (this.#creatures.has(shape.id)) continue;
      const points = shape.stars.map((i) => ({ x: stars[i]!.x, y: stars[i]!.y }));
      const centre = {
        x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
        y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
      };
      const random = rng(shape.id, points.length);
      const root = new Graphics();
      this.container.addChild(root);
      this.#creatures.set(shape.id, {
        shape, root, stars: points, centre,
        colors: colorsOf(shape).map((c) => PLAYER_COLORS[c]!),
        bulges: points.map(() => -0.12 + random() * 0.4),
        eyes: points.length >= 6 ? 3 : 1 + (shape.id % 2),
        age: animate ? 0 : WAKE_MS,
      });
      if (animate) added++;
    }
    return added;
  }

  clear(): void {
    this.set([], [], () => [], false);
  }

  update(time: number, dt: number, calm: boolean): void {
    for (const c of this.#creatures.values()) {
      c.age = Math.min(WAKE_MS, c.age + dt);
      this.#draw(c, calm ? 0 : time, c.age / WAKE_MS, calm);
    }
  }

  #draw(c: Creature, time: number, woken: number, calm: boolean): void {
    const g = c.root;
    const { centre, stars } = c;
    const id = c.shape.id;
    const main = c.colors[0] ?? 0x7b5cff;
    const second = c.colors[1] ?? 0x9be8ff;
    const breath = Math.sin(time / 1300 + id);
    g.clear();

    // Light floods the shape, then settles.
    const flood = ease(Math.min(1, woken * 2));
    const fade = calm ? woken : 1;
    g.poly(stars.flatMap((p) => [p.x, p.y])).fill({ color: main, alpha: (0.07 + 0.3 * (1 - woken)) * flood * fade });

    const grown = calm ? 1 : ease(Math.max(0, woken * 1.4 - 0.4));
    if (grown <= 0) return;
    const from = (p: Point, scale: number) => ({
      x: centre.x + (p.x - centre.x) * scale,
      y: centre.y + (p.y - centre.y) * scale,
    });

    const outline: Point[] = [];
    stars.forEach((star, i) => {
      const next = stars[(i + 1) % stars.length]!;
      const mid = { x: (star.x + next.x) / 2, y: (star.y + next.y) / 2 };
      const swell = 1 + c.bulges[i]! + 0.09 * Math.sin(time / 900 + id + i * 1.7);
      outline.push(from(star, 0.94 + 0.04 * breath), from(mid, swell));
    });
    const body = outline.map((p) => from(p, grown));
    smoothLoop(g, body).fill({ color: main, alpha: 0.2 * fade }).stroke({ width: 2.5, color: second, alpha: 0.85 * fade });
    smoothLoop(g, body.map((p) => from(p, 0.55 - 0.05 * breath))).fill({ color: second, alpha: 0.16 * fade });

    const size = stars.reduce((sum, p) => sum + Math.hypot(p.x - centre.x, p.y - centre.y), 0) / stars.length;

    // A filament trails from each star and sways.
    stars.forEach((star, i) => {
      const angle = Math.atan2(star.y - centre.y, star.x - centre.x);
      const sway = Math.sin(time / 700 + i * 2.1 + id) * 0.5;
      const length = size * (0.18 + 0.03 * stars.length) * grown;
      g.moveTo(star.x, star.y)
        .quadraticCurveTo(
          star.x + Math.cos(angle + sway) * length * 0.6, star.y + Math.sin(angle + sway) * length * 0.6,
          star.x + Math.cos(angle - sway * 0.6) * length, star.y + Math.sin(angle - sway * 0.6) * length,
        )
        .stroke({ width: 2, color: second, alpha: 0.6 * fade });
    });

    // Two weavers: both colours spiral together.
    if (c.colors.length > 1) {
      for (let strand = 0; strand < 2; strand++) {
        for (let i = 0; i < 9; i++) {
          const t = i / 9;
          const angle = time / 1600 + t * 4 + strand * Math.PI;
          const r = size * 0.5 * t * grown;
          g.circle(centre.x + Math.cos(angle) * r, centre.y + Math.sin(angle) * r, 1.5 + t * 2)
            .fill({ color: strand ? second : main, alpha: (1 - t * 0.5) * fade });
        }
      }
    }

    // Eyes open as it wakes, blink now and then and look around.
    const blink = (time + id * 977) % 4300 < 140 ? 0.15 : 1;
    const eye = Math.max(5, Math.min(14, size * 0.16)) * grown;
    const look = { x: Math.sin(time / 2100 + id) * eye * 0.35, y: Math.cos(time / 1700 + id) * eye * 0.25 };
    for (let i = 0; i < c.eyes; i++) {
      const x = centre.x + (i - (c.eyes - 1) / 2) * eye * 2.8;
      const y = centre.y - (c.eyes === 3 && i === 1 ? eye * 1.4 : 0);
      g.ellipse(x, y, eye, eye * blink).fill({ color: 0xf4f1ff, alpha: 0.9 * fade });
      g.ellipse(x + look.x, y + look.y, eye * 0.45, eye * 0.45 * blink).fill({ color: 0x0b0a1a, alpha: fade });
    }
  }
}
