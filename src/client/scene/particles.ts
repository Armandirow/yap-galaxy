import { Container, Sprite, type Texture } from 'pixi.js';
import type { Point } from './camera.ts';

interface Particle {
  sprite: Sprite;
  age: number;
  life: number;
  vx: number;
  vy: number;
  target: Point | null;
}

/** Screen-space sparks from a fixed pool; when it is full, new ones are simply not spawned. */
export class Particles {
  container = new Container();
  #free: Particle[] = [];
  #live: Particle[] = [];
  #total = 0;
  #cap: number;
  #glow: Texture;

  constructor(glow: Texture, cap: number) {
    this.#glow = glow;
    this.#cap = cap;
  }

  burst(at: Point, color: number, count: number, speed: number, life = 700): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const v = speed * (0.35 + Math.random() * 0.65);
      this.#spawn(at, color, 6 + Math.random() * 10, life * (0.6 + Math.random() * 0.4), Math.cos(angle) * v,
        Math.sin(angle) * v, null);
    }
  }

  /** Motes that scatter and then fly to the target. */
  motes(at: Point, target: Point, color: number, count: number): void {
    for (let i = 0; i < count; i++) {
      this.#spawn(at, color, 11, 650 + i * 60, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3, target);
    }
  }

  update(dt: number): void {
    for (let i = this.#live.length - 1; i >= 0; i--) {
      const p = this.#live[i]!;
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        p.sprite.visible = false;
        this.#live.splice(i, 1);
        this.#free.push(p);
        continue;
      }
      if (p.target) {
        const pull = Math.min(1, (t * t * dt) / 60);
        p.sprite.x += p.vx * dt * (1 - t) + (p.target.x - p.sprite.x) * pull;
        p.sprite.y += p.vy * dt * (1 - t) + (p.target.y - p.sprite.y) * pull;
        p.sprite.alpha = t < 0.85 ? 1 : (1 - t) / 0.15;
      } else {
        p.sprite.x += p.vx * dt * (1 - t);
        p.sprite.y += p.vy * dt * (1 - t);
        p.sprite.alpha = 1 - t;
      }
    }
  }

  #spawn(at: Point, color: number, size: number, life: number, vx: number, vy: number, target: Point | null): void {
    let p = this.#free.pop();
    if (!p) {
      if (this.#total >= this.#cap) return;
      this.#total++;
      const sprite = new Sprite({ texture: this.#glow, anchor: 0.5, blendMode: 'add' });
      this.container.addChild(sprite);
      p = { sprite, age: 0, life, vx, vy, target };
    }
    Object.assign(p, { age: 0, life, vx, vy, target });
    p.sprite.visible = true;
    p.sprite.tint = color;
    p.sprite.alpha = 1;
    p.sprite.width = p.sprite.height = size;
    p.sprite.position.set(at.x, at.y);
    this.#live.push(p);
  }
}
