import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { structureRate } from '../../shared/economy.ts';
import { formatNumber } from '../../shared/format.ts';
import { starAt } from '../../shared/map.ts';
import { rng } from '../../shared/rng.ts';
import type { StarId, Structure, World } from '../../shared/types.ts';
import { PLAYER_COLORS } from '../lib/players.ts';
import type { Point, Rect } from './camera.ts';

interface Creature {
  id: number;
  root: Graphics;
  label: Text;
  pulse: Sprite;
  stars: Point[];
  centre: Point;
  bounds: Rect;
  target: Point | null;
  colors: number[];
  bulges: number[];
  eyes: number;
  bright: number;
  age: number;
}

const WAKE_MS = 1400;
const PULSE_MS = 1100;
const LABEL_ZOOM = 0.45;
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

/** The living shape inside each structure, and the light it sends to the star it is opening. */
export class StructuresLayer {
  container = new Container();
  /** Drawn above the links, so the figures stay readable. */
  labels = new Container();
  #creatures = new Map<number, Creature>();
  #glow: Texture;

  constructor(glow: Texture) {
    this.#glow = glow;
  }

  /** Returns how many structures appeared that should be celebrated. */
  set(world: World, animate: boolean): number {
    for (const [id, creature] of this.#creatures) {
      if (world.structures[id]) continue;
      this.#destroy(creature);
      this.#creatures.delete(id);
    }
    let added = 0;
    for (const s of Object.values(world.structures)) {
      let creature = this.#creatures.get(s.id);
      if (!creature) {
        this.#creatures.set(s.id, (creature = this.#born(world, s, animate)));
        if (animate) added++;
      }
      creature.target = s.target === null ? null : starAt(world.seed, s.target);
      const label = `+${formatNumber(structureRate(world, s), 1)}/s`;
      if (creature.label.text !== label) creature.label.text = label;
    }
    return added;
  }

  clear(): void {
    for (const creature of this.#creatures.values()) this.#destroy(creature);
    this.#creatures.clear();
  }

  update(time: number, dt: number, zoom: number, rect: Rect, calm: boolean): void {
    for (const c of this.#creatures.values()) {
      c.age = Math.min(WAKE_MS, c.age + dt);
      const seen = c.bounds.x0 <= rect.x1 && c.bounds.x1 >= rect.x0 && c.bounds.y0 <= rect.y1 && c.bounds.y1 >= rect.y0;
      c.root.visible = seen;
      c.label.visible = seen && zoom >= LABEL_ZOOM;
      c.label.scale.set(1 / Math.max(zoom, 0.8));
      if (seen) this.#draw(c, calm ? 0 : time, c.age / WAKE_MS, calm);

      const t = (time / PULSE_MS + c.id * 0.37) % 1;
      c.pulse.visible = !calm && c.target !== null;
      if (!c.target) continue;
      c.pulse.x = c.centre.x + (c.target.x - c.centre.x) * t;
      c.pulse.y = c.centre.y + (c.target.y - c.centre.y) * t;
      c.pulse.alpha = Math.sin(t * Math.PI);
    }
  }

  #born(world: World, s: Structure, animate: boolean): Creature {
    const points = s.stars.map((id: StarId) => starAt(world.seed, id)!);
    const centre = {
      x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
      y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
    };
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const colors = [...new Set(s.links.map((id) => world.players[world.links[id]?.by ?? '']?.color ?? 0))];
    const random = rng(s.id, points.length);
    const root = new Graphics();
    const label = new Text({
      text: '',
      style: {
        fontFamily: 'Space Mono, monospace', fontSize: 14, fill: 0xffb443, stroke: { color: 0x0b0a1a, width: 4 },
      },
      anchor: 0.5,
    });
    const pulse = new Sprite({ texture: this.#glow, anchor: 0.5, blendMode: 'add', width: 34, height: 34 });
    const main = PLAYER_COLORS[colors[0] ?? 0]!;
    pulse.tint = main;
    this.container.addChild(root, pulse);
    this.labels.addChild(label);
    const height = Math.max(...ys) - Math.min(...ys);
    label.position.set(centre.x, centre.y + Math.min(height * 0.3, 60));
    return {
      id: s.id, root, label, pulse, stars: points, centre, target: null,
      bounds: { x0: Math.min(...xs) - 90, y0: Math.min(...ys) - 90, x1: Math.max(...xs) + 90, y1: Math.max(...ys) + 90 },
      colors: colors.map((c) => PLAYER_COLORS[c]!),
      bulges: points.map(() => -0.12 + random() * (points.length > 8 ? 0.2 : 0.4)),
      eyes: points.length >= 6 ? 3 : 1 + (s.id % 2),
      bright: Math.min(1.6, 0.8 + points.length / 30),
      age: animate ? 0 : WAKE_MS,
    };
  }

  #destroy(c: Creature): void {
    c.root.destroy();
    c.label.destroy();
    c.pulse.destroy();
  }

  #draw(c: Creature, time: number, woken: number, calm: boolean): void {
    const g = c.root;
    const { centre, stars } = c;
    const id = c.id;
    const main = c.colors[0] ?? 0x7b5cff;
    const second = c.colors[1] ?? 0x9be8ff;
    const breath = Math.sin(time / 1300 + id);
    g.clear();

    // Light floods the shape, then settles.
    const flood = ease(Math.min(1, woken * 2));
    const fade = (calm ? woken : 1) * c.bright;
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
      const length = Math.min(90, size * (0.18 + 0.03 * stars.length)) * grown;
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
    const eye = Math.max(5, Math.min(26, size * 0.14)) * grown;
    const look = { x: Math.sin(time / 2100 + id) * eye * 0.35, y: Math.cos(time / 1700 + id) * eye * 0.25 };
    for (let i = 0; i < c.eyes; i++) {
      const x = centre.x + (i - (c.eyes - 1) / 2) * eye * 2.8;
      const y = centre.y - (c.eyes === 3 && i === 1 ? eye * 1.4 : 0);
      g.ellipse(x, y, eye, eye * blink).fill({ color: 0xf4f1ff, alpha: 0.9 * fade });
      g.ellipse(x + look.x, y + look.y, eye * 0.45, eye * 0.45 * blink).fill({ color: 0x0b0a1a, alpha: fade });
    }
  }
}
