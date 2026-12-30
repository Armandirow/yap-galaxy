import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { PULSE_MS } from '../../shared/balance.ts';
import { hasGenerator, slotsOf } from '../../shared/buildings.ts';
import { shares, structureRate } from '../../shared/economy.ts';
import { formatNumber } from '../../shared/format.ts';
import { starAt } from '../../shared/map.ts';
import type { BuildingKind, StarId, Structure, World } from '../../shared/types.ts';
import { PLAYER_COLORS } from '../lib/players.ts';
import { creatureShape, outline, type CreatureShape } from './shape.ts';
import type { Point, Rect } from './camera.ts';

interface Creature {
  id: number;
  root: Graphics;
  label: Text;
  pulse: Sprite;
  stars: Point[];
  shape: CreatureShape;
  bounds: Rect;
  target: Point | null;
  /** One entry per slot; null is free. */
  slots: (BuildingKind | null)[];
  colors: number[];
  eyes: number;
  bright: number;
  age: number;
  /** Drawn as a still picture that need not be repeated. */
  still: boolean;
}

const WAKE_MS = 1400;
const TRAVEL_MS = 900;
const KIND_COLORS: Record<BuildingKind, number> = { pulsar: 0x9be8ff, booster: 0xff4fd8, prism: 0xffb443, spindle: 0x7b5cff };
const LABEL_ZOOM = 0.5;
const ease = (t: number) => 1 - (1 - t) ** 3;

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
    const kept = shares(world);
    for (const s of Object.values(world.structures)) {
      let creature = this.#creatures.get(s.id);
      if (!creature) {
        this.#creatures.set(s.id, (creature = this.#born(world, s, animate)));
        if (animate) added++;
      }
      creature.target = s.target === null || !hasGenerator(s) ? null : starAt(world.seed, s.target);
      creature.slots = Array.from({ length: slotsOf(s.stars.length) }, (_, i) => s.buildings[i]?.kind ?? null);
      creature.still = false;
      const label = `+${formatNumber(structureRate(world, s, kept), 1)}/s`;
      if (creature.label.text !== label) creature.label.text = label;
    }
    return added;
  }

  clear(): void {
    for (const creature of this.#creatures.values()) this.#destroy(creature);
    this.#creatures.clear();
  }

  update(time: number, now: number, dt: number, zoom: number, rect: Rect, calm: boolean): void {
    for (const c of this.#creatures.values()) {
      c.age = Math.min(WAKE_MS, c.age + dt);
      const seen = c.bounds.x0 <= rect.x1 && c.bounds.x1 >= rect.x0 && c.bounds.y0 <= rect.y1 && c.bounds.y1 >= rect.y0;
      c.root.visible = seen;
      c.label.visible = seen && zoom >= LABEL_ZOOM;
      c.label.scale.set(1 / Math.max(zoom, 0.8));
      // Far out, hundreds are in view and too small to animate: one drawing each is enough.
      const rest = (calm || zoom < LABEL_ZOOM) && c.age === WAKE_MS;
      if (seen && !(rest && c.still)) {
        this.#draw(c, rest ? 0 : time, c.age / WAKE_MS, calm);
        c.still = rest;
      }

      // Light leaves for the target as each pulse lands on the server.
      const t = (now % PULSE_MS) / TRAVEL_MS;
      c.pulse.visible = !calm && c.target !== null && t < 1;
      if (!c.target || t >= 1) continue;
      const { pole } = c.shape;
      c.pulse.x = pole.x + (c.target.x - pole.x) * t;
      c.pulse.y = pole.y + (c.target.y - pole.y) * t;
      c.pulse.alpha = Math.sin(t * Math.PI);
    }
  }

  #born(world: World, s: Structure, animate: boolean): Creature {
    const points = s.stars.map((id: StarId) => starAt(world.seed, id)!);
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const colors = [...new Set(s.links.map((id) => world.players[world.links[id]?.by ?? '']?.color ?? 0))];
    const shape = creatureShape(points);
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
    label.position.set(shape.pole.x, shape.pole.y + Math.min(shape.clearance * 0.6, 60));
    return {
      id: s.id, root, label, pulse, stars: points, shape, target: null, slots: [],
      bounds: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) },
      colors: colors.map((c) => PLAYER_COLORS[c]!),
      eyes: points.length >= 6 ? 3 : 1 + (s.id % 2),
      bright: Math.min(1.6, 0.8 + points.length / 30),
      age: animate ? 0 : WAKE_MS,
      still: false,
    };
  }

  #destroy(c: Creature): void {
    c.root.destroy();
    c.label.destroy();
    c.pulse.destroy();
  }

  /** Everything here stays inside the loop, so neighbours never appear to overlap. */
  #draw(c: Creature, time: number, woken: number, calm: boolean): void {
    const g = c.root;
    const { stars, shape, id } = c;
    const { pole, clearance } = shape;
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
    const body = outline(shape, grown, (i) => 0.93 + 0.05 * breath + 0.05 * Math.sin(time / 900 + id + i * 0.8));
    g.poly(body.flatMap((p) => [p.x, p.y])).fill({ color: main, alpha: 0.2 * fade })
      .stroke({ width: 2.5, color: second, alpha: 0.85 * fade });
    g.poly(outline(shape, grown * (0.55 - 0.05 * breath)).flatMap((p) => [p.x, p.y]))
      .fill({ color: second, alpha: 0.16 * fade });

    // Two weavers: both colours spiral together.
    if (c.colors.length > 1) {
      for (let strand = 0; strand < 2; strand++) {
        for (let i = 0; i < 9; i++) {
          const t = i / 9;
          const angle = time / 1600 + t * 4 + strand * Math.PI;
          const r = clearance * 0.7 * t * grown;
          g.circle(pole.x + Math.cos(angle) * r, pole.y + Math.sin(angle) * r, 1.5 + t * 2)
            .fill({ color: strand ? second : main, alpha: (1 - t * 0.5) * fade });
        }
      }
    }

    // Slots, under the output: a filled dot per building, a plus where one can go.
    const below = pole.y + Math.min(clearance * 0.6, 60) + 17;
    c.slots.forEach((kind, i) => {
      const x = pole.x + (i - (c.slots.length - 1) / 2) * 17;
      if (kind) {
        g.circle(x, below, 6).fill({ color: KIND_COLORS[kind], alpha: fade }).stroke({ width: 1.5, color: 0x0b0a1a });
        return;
      }
      g.circle(x, below, 6).fill({ color: 0x0b0a1a, alpha: 0.6 }).stroke({ width: 1, color: 0xf4f1ff, alpha: 0.7 });
      g.moveTo(x - 3, below).lineTo(x + 3, below).moveTo(x, below - 3).lineTo(x, below + 3)
        .stroke({ width: 1.5, color: 0xf4f1ff, alpha: 0.9 });
    });

    // Eyes open as it wakes, blink now and then and look around.
    const blink = (time + id * 977) % 4300 < 140 ? 0.15 : 1;
    const eye = Math.min(26, clearance * 0.2) * grown;
    const look = { x: Math.sin(time / 2100 + id) * eye * 0.35, y: Math.cos(time / 1700 + id) * eye * 0.25 };
    for (let i = 0; i < c.eyes; i++) {
      const x = pole.x + (i - (c.eyes - 1) / 2) * eye * 2.6;
      const y = pole.y - (c.eyes === 3 && i === 1 ? eye * 1.4 : 0);
      g.ellipse(x, y, eye, eye * blink).fill({ color: 0xf4f1ff, alpha: 0.9 * fade });
      g.ellipse(x + look.x, y + look.y, eye * 0.45, eye * 0.45 * blink).fill({ color: 0x0b0a1a, alpha: fade });
    }
  }
}
