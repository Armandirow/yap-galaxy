import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { starAt } from '../../shared/map.ts';
import type { Link, Star, World } from '../../shared/types.ts';
import { PLAYER_COLORS, PLAYER_DASHES } from '../lib/players.ts';
import type { Rect } from './camera.ts';

const MAX_DASHED = 4000;

export interface Segment { x: number; y: number }

/** Strokes the part of a-b up to `progress`, following a dash pattern. */
export function dashedLine(
  g: Graphics, a: Segment, b: Segment, pattern: number[], progress: number,
  style: { width: number; color: number; alpha?: number },
): void {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length === 0) return;
  const end = length * progress;
  const at = (d: number) => [a.x + ((b.x - a.x) * d) / length, a.y + ((b.y - a.y) * d) / length] as const;
  // Dashing costs a step per piece, so a line far longer than any link is drawn solid.
  if (pattern.length === 0 || length > MAX_DASHED) {
    g.moveTo(a.x, a.y).lineTo(...at(end));
  } else {
    for (let d = 0, i = 0; d < end; i++) {
      const piece = pattern[i % pattern.length]!;
      if (i % 2 === 0) g.moveTo(...at(d)).lineTo(...at(Math.min(end, d + piece)));
      d += piece;
    }
  }
  g.stroke({ ...style, cap: 'round' });
}

interface View { link: Link; from: Star; to: Star; color: number; line: Graphics; pulse: Sprite; progress: number }

export class LinksLayer {
  container = new Container();
  #views = new Map<number, View>();
  #pending = new Graphics();
  #glow: Texture;

  constructor(glow: Texture) {
    this.#glow = glow;
    this.container.addChild(this.#pending);
  }

  set(world: World, animate: boolean): void {
    for (const [id, view] of this.#views) {
      if (world.links[id]) continue;
      view.line.destroy();
      view.pulse.destroy();
      this.#views.delete(id);
    }
    for (const link of Object.values(world.links)) {
      if (this.#views.has(link.id)) continue;
      const line = new Graphics();
      const color = world.players[link.by]?.color ?? 0;
      const pulse = new Sprite({ texture: this.#glow, anchor: 0.5, blendMode: 'add', width: 26, height: 26 });
      pulse.tint = PLAYER_COLORS[color]!;
      this.container.addChild(line, pulse);
      const view = {
        link, color, line, pulse, from: starAt(world.seed, link.a)!, to: starAt(world.seed, link.b)!,
        progress: animate ? 0 : 1,
      };
      this.#views.set(link.id, view);
      this.#draw(view);
    }
  }

  setPending(pairs: [Segment, Segment][], color: number): void {
    this.#pending.clear();
    for (const [a, b] of pairs) {
      dashedLine(this.#pending, a, b, [6, 10], 1, { width: 2, color: PLAYER_COLORS[color]!, alpha: 0.5 });
    }
  }

  clear(): void {
    for (const view of this.#views.values()) {
      view.line.destroy();
      view.pulse.destroy();
    }
    this.#views.clear();
    this.#pending.clear();
  }

  update(time: number, dt: number, rect: Rect, calm: boolean, pulses: boolean): void {
    for (const view of this.#views.values()) {
      const { from, to } = view;
      const seen = Math.min(from.x, to.x) <= rect.x1 && Math.max(from.x, to.x) >= rect.x0 &&
        Math.min(from.y, to.y) <= rect.y1 && Math.max(from.y, to.y) >= rect.y0;
      view.line.visible = seen;
      if (view.progress < 1) {
        view.progress = calm ? 1 : Math.min(1, view.progress + dt / 500);
        this.#draw(view);
      }
      // New links send one bright pulse; settled ones carry a slow one.
      const drawing = view.progress < 1;
      const t = drawing ? view.progress : (time / 3500 + view.link.id * 0.37) % 1;
      view.pulse.visible = seen && !calm && (drawing || pulses);
      view.pulse.x = from.x + (to.x - from.x) * t;
      view.pulse.y = from.y + (to.y - from.y) * t;
      view.pulse.alpha = drawing ? 1 : 0.5 * Math.sin(t * Math.PI);
    }
  }

  #draw(view: View): void {
    const color = PLAYER_COLORS[view.color]!;
    const dashes = PLAYER_DASHES[view.color]!;
    view.line.clear();
    dashedLine(view.line, view.from, view.to, [], view.progress, { width: 9, color, alpha: 0.14 });
    dashedLine(view.line, view.from, view.to, dashes, view.progress, { width: 2.5, color, alpha: 0.95 });
  }
}
