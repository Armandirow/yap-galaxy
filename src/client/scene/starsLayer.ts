import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import type { Star } from '../../shared/types.ts';

export const CORE_RADIUS = { 1: 7, 2: 10, 4: 14 } as const;
const TINT = { 1: 0x9be8ff, 2: 0x7b5cff, 4: 0xffb443 } as const;

interface View {
  root: Container;
  glow: Sprite;
  body: Graphics;
  ring: Graphics;
  price: Text;
  lit: boolean;
  flare: number;
  pop: number;
  phase: number;
}

export interface StarMarks {
  /** Unlit stars near enough to be worth pricing. */
  priced: Set<number>;
  price: string;
  affordable: boolean;
  /** Stars a link being drawn could end on. */
  targets: Set<number>;
}

export class StarsLayer {
  container = new Container();
  #views: View[] = [];
  #glow: Texture;

  constructor(glow: Texture) {
    this.#glow = glow;
  }

  rebuild(stars: Star[]): void {
    for (const view of this.#views) view.root.destroy({ children: true });
    this.#views = stars.map((star) => {
      const root = new Container({ x: star.x, y: star.y });
      const glow = new Sprite({ texture: this.#glow, anchor: 0.5, blendMode: 'add' });
      glow.tint = TINT[star.mag];
      const body = new Graphics();
      const ring = new Graphics().circle(0, 0, CORE_RADIUS[star.mag] + 12).stroke({ width: 3, color: 0x9be8ff });
      ring.visible = false;
      const price = new Text({
        text: '',
        style: { fontFamily: 'Space Mono, monospace', fontSize: 12, fill: 0x9be8ff },
        anchor: { x: 0.5, y: 0 },
      });
      price.y = CORE_RADIUS[star.mag] + 6;
      root.addChild(glow, body, ring, price);
      this.container.addChild(root);
      const view = { root, glow, body, ring, price, lit: star.lit, flare: 0, pop: 0, phase: star.id * 2.4 };
      this.#paint(view, star);
      return view;
    });
  }

  set(stars: Star[], marks: StarMarks): void {
    for (const star of stars) {
      const view = this.#views[star.id];
      if (!view) continue;
      if (view.lit !== star.lit) {
        view.lit = star.lit;
        this.#paint(view, star);
      }
      view.ring.visible = marks.targets.has(star.id);
      const priced = !star.lit && marks.priced.has(star.id);
      view.price.visible = priced;
      if (priced) {
        view.price.text = marks.price;
        view.price.alpha = marks.affordable ? 1 : 0.75;
      }
    }
  }

  flare(id: number): void {
    const view = this.#views[id];
    if (view) view.flare = 1;
  }

  pop(id: number): void {
    const view = this.#views[id];
    if (view) view.pop = 1;
  }

  update(time: number, dt: number, zoom: number, calm: boolean): void {
    for (const view of this.#views) {
      view.flare = Math.max(0, view.flare - dt / 700);
      view.pop = Math.max(0, view.pop - dt / 250);
      const twinkle = calm ? 0 : Math.sin(time / 900 + view.phase) * 0.12;
      const core = view.body.getLocalBounds().width / 2 || 7;
      view.glow.width = view.glow.height = core * (7 + twinkle * 4 + view.flare * 9 + view.pop * 3);
      view.glow.alpha = view.lit ? 0.75 + twinkle : 0.08;
      view.body.scale.set(1 + (calm ? 0 : view.pop * 0.35 + view.flare * 0.25));
      view.price.scale.set(1 / zoom);
    }
  }

  #paint(view: View, star: Star): void {
    const r = CORE_RADIUS[star.mag];
    view.body.clear();
    if (star.lit) {
      view.body.circle(0, 0, r).fill({ color: TINT[star.mag] });
      view.body.circle(0, 0, r * 0.6).fill({ color: 0xffffff });
    } else {
      view.body.poly(shapeHexagon(r + 2)).stroke({ width: 2, color: 0x9be8ff, alpha: 0.6 });
      for (let i = 0; i < (star.mag === 4 ? 3 : star.mag); i++) {
        view.body.circle((i - (Math.min(star.mag, 3) - 1) / 2) * 5, 0, 1.6).fill({ color: 0x9be8ff, alpha: 0.7 });
      }
    }
  }
}

function shapeHexagon(radius: number): number[] {
  return Array.from({ length: 6 }, (_, i) => {
    const angle = Math.PI / 6 + (i / 6) * Math.PI * 2;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  }).flat();
}
