import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import type { PlayerId, StarId } from '../../shared/types.ts';
import type { Point } from './camera.ts';
import { PLAYER_COLORS, PLAYER_DASHES, shapePoints } from '../lib/players.ts';
import { dashedLine } from './linksLayer.ts';

interface Remote {
  root: Container;
  marker: Container;
  line: Graphics;
  color: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  drag: number | null;
  silentFor: number;
}

const FADE_AFTER_MS = 3000;

/** Teammates' cursors (a bloom on touch screens) and the ghost line of a link they are drawing. */
export class PresenceLayer {
  container = new Container();
  #remotes = new Map<PlayerId, Remote>();
  #glow: Texture;

  constructor(glow: Texture) {
    this.#glow = glow;
  }

  receive(m: { playerId: PlayerId; x: number; y: number; drag: StarId | null }, color: number): void {
    let remote = this.#remotes.get(m.playerId);
    if (remote && remote.color !== color) {
      this.#remove(m.playerId);
      remote = undefined;
    }
    if (!remote) {
      const root = new Container();
      const line = new Graphics();
      const marker = new Container();
      const bloom = new Sprite({ texture: this.#glow, anchor: 0.5, blendMode: 'add', width: 56, height: 56 });
      bloom.tint = PLAYER_COLORS[color]!;
      bloom.alpha = 0.6;
      const shape = new Graphics().poly(shapePoints(color, 8)).stroke({ width: 2.5, color: PLAYER_COLORS[color]! });
      marker.addChild(bloom, shape);
      root.addChild(line, marker);
      this.container.addChild(root);
      remote = { root, marker, line, color, x: m.x, y: m.y, tx: m.x, ty: m.y, drag: m.drag, silentFor: 0 };
      this.#remotes.set(m.playerId, remote);
    }
    Object.assign(remote, { tx: m.x, ty: m.y, drag: m.drag, silentFor: 0 });
  }

  update(dt: number, zoom: number, starPos: (id: StarId) => Point | null): void {
    for (const [id, r] of this.#remotes) {
      r.silentFor += dt;
      if (r.silentFor > FADE_AFTER_MS) {
        this.#remove(id);
        continue;
      }
      const ease = Math.min(1, dt / 90);
      r.x += (r.tx - r.x) * ease;
      r.y += (r.ty - r.y) * ease;
      r.marker.position.set(r.x, r.y);
      r.marker.scale.set(1 / zoom);
      r.root.alpha = Math.min(1, (FADE_AFTER_MS - r.silentFor) / 600);
      r.line.clear();
      const from = r.drag === null ? null : starPos(r.drag);
      if (from) {
        dashedLine(r.line, from, r, PLAYER_DASHES[r.color]!, 1, {
          width: 2 / zoom, color: PLAYER_COLORS[r.color]!, alpha: 0.7,
        });
      }
    }
  }

  /** Where each teammate currently is, in world units. */
  positions(): { x: number; y: number; color: number }[] {
    return [...this.#remotes.values()].map(({ x, y, color }) => ({ x, y, color }));
  }

  clear(): void {
    for (const id of [...this.#remotes.keys()]) this.#remove(id);
  }

  #remove(id: PlayerId): void {
    this.#remotes.get(id)?.root.destroy({ children: true });
    this.#remotes.delete(id);
  }
}
