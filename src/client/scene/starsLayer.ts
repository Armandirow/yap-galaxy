import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { REACH } from '../../shared/balance.ts';
import { formatNumber } from '../../shared/format.ts';
import { dist } from '../../shared/geometry.ts';
import { clicksNeeded, starsIn } from '../../shared/map.ts';
import type { Star, StarId, World } from '../../shared/types.ts';
import { visibleStars } from './view.ts';
import type { Rect } from './camera.ts';

export const CORE_RADIUS = { 1: 7, 2: 10, 4: 14 } as const;
const TINT = { 1: 0x9be8ff, 2: 0x7b5cff, 4: 0xffb443 } as const;
/** Below this zoom the progress numbers are too small to read. */
const LABEL_ZOOM = 0.55;
/** Rings are noise when the whole sky is in view. */
const DETAIL_ZOOM = 0.5;

type Kind = 'far' | 'reach' | 'lit' | 'linked';

interface View {
  star: Star;
  kind: Kind;
  done: number;
  root: Container;
  glow: Sprite;
  body: Graphics;
  progress: Graphics;
  orbit: Graphics;
  moon: Graphics;
  ripple: Graphics;
  ring: Graphics;
  label: Text | null;
  flare: number;
  pop: number;
  wave: number;
  phase: number;
}

/** Draws only the stars near the screen, reusing their objects as the camera moves. */
export class StarsLayer {
  container = new Container();
  #views = new Map<StarId, View>();
  #free: View[] = [];
  /** Stars once in reach stay so until the sky changes. */
  #inReach = new Set<StarId>();
  #glow: Texture;

  constructor(glow: Texture) {
    this.#glow = glow;
  }

  clear(): void {
    for (const view of this.#views.values()) this.#release(view);
    this.#views.clear();
    this.#inReach.clear();
  }

  sync(world: World, rect: Rect, linked: Set<StarId>, targets: Set<StarId>): void {
    const seen = new Set<StarId>();
    for (const { star, state } of visibleStars(world, rect)) {
      seen.add(star.id);
      const unlocked = state?.u === 1;
      const kind: Kind = unlocked ? (linked.has(star.id) ? 'linked' : 'lit') : this.reaches(world, star) ? 'reach' : 'far';
      const done = kind === 'reach' ? (state?.p ?? 0) : 0;
      let view = this.#views.get(star.id);
      const fresh = !view;
      if (!view) this.#views.set(star.id, (view = this.#acquire(star)));
      view.ring.visible = targets.has(star.id);
      if (fresh || view.kind !== kind || view.done !== done) {
        view.kind = kind;
        view.done = done;
        this.#paint(view);
      }
    }
    for (const [id, view] of this.#views) {
      if (seen.has(id)) continue;
      this.#release(view);
      this.#views.delete(id);
    }
  }

  /** Whether a locked star is close enough to an unlocked one to take clicks. */
  reaches(world: World, star: Star): boolean {
    if (this.#inReach.has(star.id)) return true;
    const reach = REACH + 20 * world.upgrades.reach;
    const near = starsIn(world.seed, star.x - reach, star.y - reach, star.x + reach, star.y + reach)
      .some((s) => world.stars[s.id]?.u === 1 && dist(s, star) <= reach);
    if (near) this.#inReach.add(star.id);
    return near;
  }

  flare(id: StarId): void {
    const view = this.#views.get(id);
    if (view) view.flare = 1;
  }

  pop(id: StarId): void {
    const view = this.#views.get(id);
    if (view) view.pop = 1;
  }

  /** A teammate's click. */
  ripple(id: StarId, color: number): void {
    const view = this.#views.get(id);
    if (!view) return;
    view.wave = 1;
    view.ripple.tint = color;
  }

  update(time: number, dt: number, zoom: number, calm: boolean): void {
    for (const view of this.#views.values()) {
      view.flare = Math.max(0, view.flare - dt / 700);
      view.pop = Math.max(0, view.pop - dt / 250);
      view.wave = Math.max(0, view.wave - dt / 600);
      const lit = view.kind === 'lit' || view.kind === 'linked';
      const twinkle = calm ? 0 : Math.sin(time / 900 + view.phase) * 0.12;
      const core = CORE_RADIUS[view.star.mag];
      view.glow.visible = lit || view.flare > 0 || view.pop > 0;
      view.glow.width = view.glow.height = core * (7 + twinkle * 4 + view.flare * 9 + view.pop * 3);
      view.glow.alpha = lit ? 0.75 + twinkle : 0.35;
      view.body.scale.set(1 + (calm ? 0 : view.pop * 0.35 + view.flare * 0.25));
      view.ripple.visible = view.wave > 0;
      if (view.wave > 0) {
        view.ripple.scale.set(calm ? 1 : 1 + (1 - view.wave) * 1.6);
        view.ripple.alpha = view.wave;
      }
      if (view.kind === 'linked') {
        const angle = calm ? view.phase : time / 1400 + view.phase;
        view.moon.position.set(Math.cos(angle) * (core + 9), Math.sin(angle) * (core + 9));
      }
      view.progress.visible = zoom >= DETAIL_ZOOM;
      view.orbit.visible = zoom >= DETAIL_ZOOM;
      if (view.label) {
        view.label.visible = view.kind === 'reach' && zoom >= LABEL_ZOOM;
        view.label.scale.set(1 / Math.max(zoom, 0.8));
      }
    }
  }

  #acquire(star: Star): View {
    let view = this.#free.pop();
    if (!view) {
      const root = new Container();
      const glow = new Sprite({ texture: this.#glow, anchor: 0.5, blendMode: 'add' });
      const body = new Graphics();
      const progress = new Graphics();
      const orbit = new Graphics();
      const moon = new Graphics().circle(0, 0, 2.4).fill({ color: 0xf4f1ff });
      const ripple = new Graphics().circle(0, 0, 16).stroke({ width: 2, color: 0xffffff });
      const ring = new Graphics();
      root.addChild(glow, body, progress, orbit, moon, ripple, ring);
      this.container.addChild(root);
      view = {
        star, kind: 'far', done: 0, root, glow, body, progress, orbit, moon, ripple, ring, label: null,
        flare: 0, pop: 0, wave: 0, phase: 0,
      };
    }
    Object.assign(view, { star, flare: 0, pop: 0, wave: 0, phase: (star.id % 997) * 2.4 });
    view.root.position.set(star.x, star.y);
    view.root.visible = true;
    view.glow.tint = TINT[star.mag];
    view.ring.clear().circle(0, 0, CORE_RADIUS[star.mag] + 14).stroke({ width: 3, color: 0x9be8ff });
    return view;
  }

  #release(view: View): void {
    view.root.visible = false;
    this.#free.push(view);
  }

  #paint(view: View): void {
    const { star, kind } = view;
    const r = CORE_RADIUS[star.mag];
    view.body.clear();
    view.progress.clear();
    view.orbit.clear();
    view.moon.visible = kind === 'linked';
    if (view.label) view.label.visible = false;

    if (kind === 'far') {
      view.body.circle(0, 0, 1.4 + star.mag * 0.5).fill({ color: 0x9be8ff, alpha: 0.28 });
      return;
    }
    if (kind === 'lit' || kind === 'linked') {
      view.body.circle(0, 0, r).fill({ color: TINT[star.mag] });
      view.body.circle(0, 0, r * 0.6).fill({ color: 0xffffff });
      if (kind === 'linked') view.orbit.circle(0, 0, r + 9).stroke({ width: 1.2, color: 0xf4f1ff, alpha: 0.45 });
      return;
    }
    view.body.poly(shapeHexagon(r + 2)).stroke({ width: 2, color: 0x9be8ff, alpha: 0.6 });
    for (let i = 0; i < Math.min(star.mag, 3); i++) {
      view.body.circle((i - (Math.min(star.mag, 3) - 1) / 2) * 5, 0, 1.6).fill({ color: 0x9be8ff, alpha: 0.7 });
    }
    const needed = clicksNeeded(star);
    view.progress.circle(0, 0, r + 7).stroke({ width: 3, color: 0x9be8ff, alpha: 0.18 });
    if (view.done > 0) {
      view.progress.beginPath()
        .arc(0, 0, r + 7, -Math.PI / 2, -Math.PI / 2 + (view.done / needed) * Math.PI * 2)
        .stroke({ width: 3, color: 0xffb443, cap: 'round' });
    }
    if (!view.label) {
      view.label = new Text({
        text: '',
        style: { fontFamily: 'Space Mono, monospace', fontSize: 12, fill: 0x9be8ff },
        anchor: { x: 0.5, y: 0 },
      });
      view.root.addChild(view.label);
    }
    view.label.text = `${formatNumber(view.done)}/${formatNumber(needed)}`;
    view.label.y = r + 11;
  }
}

function shapeHexagon(radius: number): number[] {
  return Array.from({ length: 6 }, (_, i) => {
    const angle = Math.PI / 6 + (i / 6) * Math.PI * 2;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  }).flat();
}
