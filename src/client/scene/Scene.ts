import { Application, Container, Graphics, Sprite, type Texture, type Ticker } from 'pixi.js';
import { SKY } from '../../shared/balance.ts';
import { linkProblem, maxLinkLength } from '../../shared/constellations.ts';
import { lightCost, linkCost } from '../../shared/economy.ts';
import { formatNumber } from '../../shared/format.ts';
import { dist } from '../../shared/geometry.ts';
import { rng } from '../../shared/rng.ts';
import type { Action, Constellation, GameEvent, PlayerId, RoomState } from '../../shared/types.ts';
import { ERROR_TEXT } from '../lib/messages.ts';
import { PLAYER_COLORS, shapePoints } from '../lib/players.ts';
import { frame, pan, toScreen, toWorld, zoomAt, type Camera, type Point } from './camera.ts';
import { CreaturesLayer } from './creatures.ts';
import { idle, step, type Gesture, type GestureOut, type PointerIn } from './gesture.ts';
import { LinksLayer } from './linksLayer.ts';
import { Particles } from './particles.ts';
import { PresenceLayer } from './presence.ts';
import { CORE_RADIUS, StarsLayer } from './starsLayer.ts';
import { radialTexture } from './textures.ts';

export interface SceneOptions {
  reducedMotion: boolean;
  lowPower: boolean;
  onAction(a: Action): void;
  onPresence(x: number, y: number, drag: number | null): void;
  /** Starlight right now, for showing what is affordable. */
  starlight(): number;
  /** Length of the line being drawn, or null when there is none. */
  onStretch?(length: number | null): void;
}

const HIT_PX = 22;
const PRESENCE_EVERY_MS = 1000 / 12;
const HANDLE_MS = 4000;

export class Scene {
  #app: Application;
  #host: HTMLElement;
  #opts: SceneOptions;
  #state: RoomState | null = null;
  #me: PlayerId = '';
  #sky = '';
  #camera: Camera;
  #world = new Container();
  #nebula = new Container();
  #stars: StarsLayer;
  #links: LinksLayer;
  #creatures = new CreaturesLayer();
  #overlay = new Container();
  #orbits: { root: Container; moon: Graphics; age: number; leaving: boolean }[] = [];
  #stretching = false;
  #ghost = new Graphics();
  #presence: PresenceLayer;
  #particles: Particles;
  #gesture: Gesture = idle;
  #pointers = new Map<number, Point>();
  #drawing: { from: number; at: Point } | null = null;
  #linkFrom: number | null = null;
  #handle: HTMLButtonElement;
  #handleFor: { star: number; until: number } | null = null;
  #hint: HTMLDivElement;
  #hintUntil = 0;
  #pendingLinks: [number, number][] = [];
  #time = 0;
  #lastPresence = 0;
  #marksDue = 0;
  #nudge = 0;
  #abort = new AbortController();
  #resize: ResizeObserver;

  static async create(host: HTMLElement, opts: SceneOptions): Promise<Scene> {
    const app = new Application();
    await app.init({
      width: host.clientWidth || 1,
      height: host.clientHeight || 1,
      background: 0x0b0a1a,
      antialias: true,
      resolution: Math.min(devicePixelRatio, 2),
      autoDensity: true,
      preference: 'webgl',
    });
    return new Scene(app, host, opts);
  }

  private constructor(app: Application, host: HTMLElement, opts: SceneOptions) {
    this.#app = app;
    this.#host = host;
    this.#opts = opts;
    this.#camera = frame(this.#viewSize(), SKY);

    const glow = radialTexture(128, [[0, 1], [0.15, 0.7], [0.45, 0.18], [1, 0]]);
    this.#stars = new StarsLayer(glow);
    this.#links = new LinksLayer(glow);
    this.#presence = new PresenceLayer(glow);
    this.#particles = new Particles(glow, opts.lowPower ? 200 : 600);
    this.#paintNebula();
    this.#world.addChild(this.#creatures.container, this.#links.container, this.#ghost, this.#stars.container, this.#presence.container);
    app.stage.addChild(this.#nebula, this.#world, this.#particles.container, this.#overlay);
    host.appendChild(app.canvas);

    this.#handle = document.createElement('button');
    this.#handle.className = 'link-handle';
    this.#handle.type = 'button';
    this.#handle.textContent = 'Link';
    this.#handle.hidden = true;
    this.#hint = document.createElement('div');
    this.#hint.className = 'sky-hint';
    this.#hint.hidden = true;
    host.append(this.#handle, this.#hint);

    this.#listen();
    this.#resize = new ResizeObserver(() => this.#resized());
    this.#resize.observe(host);
    app.ticker.add(this.#tick);
  }

  setState(state: RoomState, me: PlayerId): void {
    const sky = `${state.seed}:${state.skyIndex}`;
    const fresh = sky !== this.#sky;
    this.#state = state;
    this.#me = me;
    if (fresh) {
      this.#sky = sky;
      this.#stars.rebuild(state.stars);
      this.#links.clear();
      this.#creatures.clear();
      this.#presence.clear();
      this.#linkFrom = null;
      this.#handleFor = null;
      this.#camera = frame(this.#viewSize(), SKY);
    }
    this.#links.set(state.links, state.stars, (id) => state.players[id]?.color ?? 0, !fresh);
    const colorsOf = (c: Constellation) => [
      ...new Set(state.links.filter((l) => c.links.includes(l.id)).map((l) => state.players[l.by]?.color ?? 0)),
    ];
    const born = this.#creatures.set(state.constellations, state.stars, colorsOf, !fresh);
    if (born > 0 && !this.#opts.reducedMotion) this.#nudge = 1;
    this.#marks();
    this.#showPending();
  }

  setPending(pending: ReadonlyMap<number, Action>): void {
    this.#pendingLinks = [...pending.values()].flatMap((a) => (a.t === 'link' ? [[a.a, a.b] as [number, number]] : []));
    this.#showPending();
  }

  event(e: GameEvent): void {
    const state = this.#state;
    if (!state) return;
    const colorOf = (id: PlayerId) => PLAYER_COLORS[state.players[id]?.color ?? 0]!;
    const at = (star: number) => toScreen(this.#camera, state.stars[star]!);
    const calm = this.#opts.reducedMotion;
    if (e.t === 'lit') {
      this.#stars.flare(e.star);
      if (!calm) this.#particles.burst(at(e.star), colorOf(e.by), 26, 0.22, 900);
    } else if (e.t === 'harvested' && e.by !== this.#me) {
      this.#harvestEffect(e.star, colorOf(e.by), false);
    } else if (e.t === 'woven') {
      const link = state.links.find((l) => l.id === e.link);
      if (link && !calm) for (const s of [link.a, link.b]) this.#particles.burst(at(s), colorOf(e.by), 10, 0.14);
    } else if (e.t === 'unravelled') {
      if (!calm) for (const s of [e.a, e.b]) this.#particles.burst(at(s), 0x9be8ff, 12, 0.1);
    } else if (e.t === 'constellation') {
      const shape = state.constellations.find((c) => c.id === e.id);
      if (shape && !calm) for (const s of shape.stars) this.#particles.burst(at(s), 0xf4f1ff, 18, 0.25, 1100);
    } else if ((e.t === 'join' || e.t === 'leave') && e.by !== this.#me) {
      this.#orbit(state.players[e.by]?.color ?? 0, e.t === 'leave');
    }
  }

  /** A small orbit that appears when a weaver arrives and fades when one goes. */
  #orbit(color: number, leaving: boolean): void {
    const root = new Container({ x: this.#camera.view.w / 2, y: 40 });
    const ring = new Graphics().ellipse(0, 0, 26, 12).stroke({ width: 1.5, color: PLAYER_COLORS[color]!, alpha: 0.6 });
    const moon = new Graphics().poly(shapePoints(color, 7)).fill({ color: PLAYER_COLORS[color]! });
    root.addChild(ring, moon);
    this.#overlay.addChild(root);
    this.#orbits.push({ root, moon, age: 0, leaving });
  }

  #updateOrbits(dt: number): void {
    const life = 2600;
    for (let i = this.#orbits.length - 1; i >= 0; i--) {
      const o = this.#orbits[i]!;
      o.age += dt;
      const t = o.age / life;
      if (t >= 1) {
        o.root.destroy({ children: true });
        this.#orbits.splice(i, 1);
        continue;
      }
      const angle = this.#opts.reducedMotion ? 0 : t * Math.PI * 4;
      o.moon.position.set(Math.cos(angle) * 26, Math.sin(angle) * 12);
      o.root.alpha = o.leaving ? 1 - t : Math.min(1, t * 6, (1 - t) * 3);
      o.root.scale.set(o.leaving && !this.#opts.reducedMotion ? 1 - t * 0.6 : 1);
    }
  }

  setReducedMotion(reduced: boolean): void {
    this.#opts.reducedMotion = reduced;
  }

  presence(m: { playerId: PlayerId; x: number; y: number; drag: number | null }): void {
    const player = this.#state?.players[m.playerId];
    if (player) this.#presence.receive(m, player.color);
  }

  /** Viewport coordinates of a star. */
  screenPos(starId: number): { x: number; y: number } {
    const rect = this.#host.getBoundingClientRect();
    const p = toScreen(this.#camera, this.#state!.stars[starId]!);
    return { x: rect.left + p.x, y: rect.top + p.y };
  }

  destroy(): void {
    if (this.#stretching) this.#opts.onStretch?.(null);
    this.#abort.abort();
    this.#resize.disconnect();
    this.#handle.remove();
    this.#hint.remove();
    this.#app.destroy({ removeView: true }, { children: true });
  }

  #viewSize() {
    return { w: this.#host.clientWidth || 1, h: this.#host.clientHeight || 1 };
  }

  #resized(): void {
    const view = this.#viewSize();
    this.#app.renderer.resize(view.w, view.h);
    this.#camera = pan({ ...this.#camera, view }, 0, 0);
    this.#paintNebula();
  }

  /** A few soft clouds, painted once per size; they only drift afterwards. */
  #paintNebula(): void {
    this.#nebula.removeChildren().forEach((c) => c.destroy());
    const view = this.#viewSize();
    const cloud = this.#cloud ?? (this.#cloud = radialTexture(256, [[0, 0.5], [0.5, 0.18], [1, 0]]));
    const random = rng(1, 7);
    const size = Math.max(view.w, view.h);
    for (const tint of [0x7b5cff, 0xff4fd8, 0x7b5cff, 0x9be8ff, 0x7b5cff]) {
      const sprite = new Sprite({ texture: cloud, anchor: 0.5 });
      sprite.tint = tint;
      sprite.alpha = 0.14 + random() * 0.08;
      sprite.width = size * (0.6 + random() * 0.6);
      sprite.height = sprite.width * (0.5 + random() * 0.4);
      sprite.position.set(random() * view.w, random() * view.h);
      this.#nebula.addChild(sprite);
    }
    for (let i = 0; i < 90; i++) {
      const speck = new Graphics().circle(0, 0, 0.6 + random()).fill({ color: 0xf4f1ff, alpha: 0.2 + random() * 0.4 });
      speck.position.set(random() * view.w, random() * view.h);
      this.#nebula.addChild(speck);
    }
  }

  #cloud: Texture | null = null;

  #listen(): void {
    const canvas = this.#app.canvas;
    const signal = this.#abort.signal;
    const point = (e: PointerEvent | WheelEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const feed = (t: PointerIn['t'], id: number, p: Point) => {
      const star = this.#starAt(p);
      if (t === 'down') {
        const lit = star !== null && this.#state!.stars[star]!.lit;
        this.#run({ t, id, x: p.x, y: p.y, star, lit });
      } else {
        this.#run({ t, id, x: p.x, y: p.y, star });
      }
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.#state || (e.pointerType === 'mouse' && e.button !== 0)) return;
      canvas.setPointerCapture(e.pointerId);
      const p = point(e);
      this.#pointers.set(e.pointerId, p);
      feed('down', e.pointerId, p);
    }, { signal });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.#state) return;
      const p = point(e);
      if (this.#pointers.has(e.pointerId)) {
        this.#pointers.set(e.pointerId, p);
        feed('move', e.pointerId, p);
      }
      if (this.#linkFrom !== null) this.#drawing = { from: this.#linkFrom, at: p };
      this.#sendPresence(p, false);
    }, { signal });
    const end = (t: 'up' | 'cancel') => (e: PointerEvent) => {
      if (!this.#pointers.delete(e.pointerId)) return;
      feed(t, e.pointerId, point(e));
    };
    canvas.addEventListener('pointerup', end('up'), { signal });
    canvas.addEventListener('pointercancel', end('cancel'), { signal });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.#camera = zoomAt(this.#camera, point(e), Math.exp(-e.deltaY * 0.0015));
    }, { signal, passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });

    const interrupt = () => {
      for (const [id, p] of [...this.#pointers]) {
        this.#pointers.delete(id);
        feed('cancel', id, p);
      }
      this.#cancelLink();
    };
    addEventListener('blur', interrupt, { signal });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        interrupt();
        this.#drawOwnGhost();
        this.#app.ticker.stop();
      } else {
        this.#app.ticker.start();
      }
    }, { signal });
    addEventListener('keydown', (e) => e.key === 'Escape' && this.#cancelLink(), { signal });

    this.#handle.addEventListener('click', () => {
      if (!this.#handleFor) return;
      this.#linkFrom = this.#handleFor.star;
      this.#handleFor = null;
      const from = this.#state!.stars[this.#linkFrom]!;
      this.#drawing = { from: this.#linkFrom, at: toScreen(this.#camera, { x: from.x, y: from.y - 60 }) };
      this.#say('Now tap a second star', this.#drawing.at);
      this.#marks();
    }, { signal });
  }

  #run(ev: PointerIn): void {
    const { g, out } = step(this.#gesture, ev);
    this.#gesture = g;
    for (const o of out) this.#act(o, ev);
  }

  #act(o: GestureOut, ev: PointerIn): void {
    const state = this.#state!;
    switch (o.t) {
      case 'tapStar':
        this.#tap(o.star);
        return;
      case 'tapEmpty':
        this.#handleFor = null;
        this.#cancelLink();
        return;
      case 'ghost':
        this.#handleFor = null;
        this.#linkFrom = null;
        this.#drawing = { from: o.from, at: { x: o.x, y: o.y } };
        this.#marks();
        this.#sendPresence({ x: o.x, y: o.y }, false);
        return;
      case 'ghostEnd':
        this.#drawing = null;
        this.#hint.hidden = true;
        this.#marks();
        this.#sendPresence({ x: ev.x, y: ev.y }, true);
        return;
      case 'link':
        this.#requestLink(o.a, o.b);
        return;
      case 'pan':
        if (state) this.#camera = pan(this.#camera, o.dx, o.dy);
        return;
      case 'pinch':
        this.#camera = zoomAt(this.#camera, { x: o.cx, y: o.cy }, o.factor);
    }
  }

  #tap(star: number): void {
    const state = this.#state!;
    const target = state.stars[star]!;
    if (this.#linkFrom !== null) {
      const from = this.#linkFrom;
      this.#cancelLink();
      if (star !== from) this.#requestLink(from, star);
      return;
    }
    if (!target.lit) {
      this.#handleFor = null;
      const cost = lightCost(state);
      if (this.#opts.starlight() < cost) {
        this.#say(`${ERROR_TEXT.poor} · ${formatNumber(Math.ceil(cost))}`, toScreen(this.#camera, target));
      }
      this.#opts.onAction({ t: 'light', star });
      return;
    }
    this.#harvestEffect(star, PLAYER_COLORS[state.players[this.#me]?.color ?? 0]!, true);
    this.#handleFor = { star, until: this.#time + HANDLE_MS };
    this.#opts.onAction({ t: 'harvest', star });
  }

  #requestLink(a: number, b: number): void {
    const state = this.#state!;
    const problem = linkProblem(state, a, b);
    const to = toScreen(this.#camera, state.stars[b]!);
    if (problem) {
      this.#say(ERROR_TEXT[problem], to);
      return;
    }
    const cost = linkCost(state, a, b);
    if (this.#opts.starlight() < cost) this.#say(`${ERROR_TEXT.poor} · ${formatNumber(Math.ceil(cost))}`, to);
    this.#opts.onAction({ t: 'link', a, b });
  }

  #cancelLink(): void {
    if (this.#linkFrom === null) return;
    this.#linkFrom = null;
    this.#drawing = null;
    this.#hint.hidden = true;
    this.#marks();
    this.#opts.onPresence(0, 0, null);
  }

  #harvestEffect(star: number, color: number, mine: boolean): void {
    const target = this.#state!.stars[star]!;
    this.#stars.pop(star);
    if (this.#opts.reducedMotion) return;
    const at = toScreen(this.#camera, target);
    this.#particles.burst(at, color, mine ? 7 : 4, 0.12, 450);
    const counter = document.querySelector('[data-counter]')?.getBoundingClientRect();
    if (mine && counter) {
      const host = this.#host.getBoundingClientRect();
      const to = { x: counter.left + 40 - host.left, y: counter.top + counter.height / 2 - host.top };
      this.#particles.motes(at, to, 0xffb443, 2 + target.mag);
    }
  }

  #starAt(screen: Point): number | null {
    let best: number | null = null;
    let bestDistance = Infinity;
    for (const star of this.#state?.stars ?? []) {
      const d = dist(toScreen(this.#camera, star), screen);
      if (d <= Math.max(HIT_PX, CORE_RADIUS[star.mag] * this.#camera.zoom) && d < bestDistance) {
        best = star.id;
        bestDistance = d;
      }
    }
    return best;
  }

  #sendPresence(screen: Point, now: boolean): void {
    const time = performance.now();
    if (!now && time - this.#lastPresence < PRESENCE_EVERY_MS) return;
    this.#lastPresence = time;
    const world = toWorld(this.#camera, screen);
    this.#opts.onPresence(Math.round(world.x), Math.round(world.y), this.#drawing?.from ?? this.#linkFrom);
  }

  #say(text: string, at: Point): void {
    this.#hint.textContent = text;
    this.#hint.hidden = false;
    this.#hintUntil = this.#time + 1800;
    this.#place(this.#hint, at.x, at.y - 44);
  }

  #place(el: HTMLElement, x: number, y: number): void {
    const view = this.#viewSize();
    const half = el.offsetWidth / 2;
    el.style.left = `${Math.max(half + 4, Math.min(view.w - half - 4, x))}px`;
    el.style.top = `${Math.max(24, Math.min(view.h - 24, y))}px`;
  }

  /** Prices and target rings depend on funds, which change between snapshots. */
  #marks(): void {
    const state = this.#state;
    if (!state) return;
    const funds = this.#opts.starlight();
    const cost = lightCost(state);
    const reach = maxLinkLength(state);
    const lit = state.stars.filter((s) => s.lit);
    const priced = new Set(state.stars.filter((s) => !s.lit && lit.some((l) => dist(l, s) <= reach)).map((s) => s.id));
    const from = this.#drawing?.from ?? this.#linkFrom;
    const targets = new Set(
      from === null
        ? []
        : state.stars
            .filter((s) => linkProblem(state, from, s.id) === null && linkCost(state, from, s.id) <= funds)
            .map((s) => s.id),
    );
    this.#stars.set(state.stars, { priced, price: formatNumber(Math.ceil(cost)), affordable: funds >= cost, targets });
  }

  #showPending(): void {
    const state = this.#state;
    if (!state) return;
    const pairs = this.#pendingLinks
      .filter(([a, b]) => !state.links.some((l) => l.a === Math.min(a, b) && l.b === Math.max(a, b)))
      .flatMap(([a, b]) => (state.stars[a] && state.stars[b] ? [[state.stars[a], state.stars[b]] as const] : []));
    this.#links.setPending(pairs.map((p) => [p[0]!, p[1]!]), state.players[this.#me]?.color ?? 0);
  }

  #drawOwnGhost(): void {
    this.#ghost.clear();
    const state = this.#state;
    const drawing = this.#drawing;
    if (!state || !drawing) {
      if (this.#stretching) this.#opts.onStretch?.(null);
      this.#stretching = false;
      return;
    }
    const from = state.stars[drawing.from]!;
    const over = this.#starAt(drawing.at);
    let end = toWorld(this.#camera, drawing.at);
    let problem = null;
    if (over !== null && over !== drawing.from) {
      end = state.stars[over]!;
      problem = linkProblem(state, drawing.from, over);
      const cost = linkCost(state, drawing.from, over);
      const poor = !problem && cost > this.#opts.starlight();
      const price = formatNumber(Math.ceil(cost));
      this.#hint.textContent = problem ? ERROR_TEXT[problem] : poor ? `${ERROR_TEXT.poor} · ${price}` : `Link · ${price}`;
      this.#hint.hidden = false;
      this.#hintUntil = this.#time + 300;
      this.#place(this.#hint, drawing.at.x, drawing.at.y - 56);
      if (poor) problem = 'poor';
    }
    const length = dist(from, end);
    this.#stretching = true;
    this.#opts.onStretch?.(length);
    const wobble = this.#opts.reducedMotion ? 0 : Math.sin(this.#time / 70) * Math.min(14, length * 0.05);
    const mid = {
      x: (from.x + end.x) / 2 - ((end.y - from.y) / (length || 1)) * wobble,
      y: (from.y + end.y) / 2 + ((end.x - from.x) / (length || 1)) * wobble,
    };
    const color = problem ? 0xffb443 : PLAYER_COLORS[state.players[this.#me]?.color ?? 0]!;
    this.#ghost.moveTo(from.x, from.y).quadraticCurveTo(mid.x, mid.y, end.x, end.y)
      .stroke({ width: 3 / this.#camera.zoom, color, alpha: problem ? 0.6 : 0.9 });
  }

  #tick = (ticker: Ticker): void => {
    const dt = Math.min(100, ticker.deltaMS);
    this.#time += dt;
    const calm = this.#opts.reducedMotion;
    const state = this.#state;

    this.#nudge = Math.max(0, this.#nudge - dt / 600);
    const zoom = this.#camera.zoom * (1 + Math.sin(this.#nudge * Math.PI) * 0.03);
    const centre = { x: this.#camera.view.w / 2, y: this.#camera.view.h / 2 };
    this.#world.scale.set(zoom);
    this.#world.position.set(centre.x - this.#camera.x * zoom, centre.y - this.#camera.y * zoom);
    if (!calm) {
      this.#nebula.position.set(Math.sin(this.#time / 9000) * 14, Math.cos(this.#time / 11000) * 10);
    }

    if (this.#time > this.#marksDue) {
      this.#marksDue = this.#time + 200;
      this.#marks();
    }
    this.#stars.update(this.#time, dt, this.#camera.zoom, calm);
    this.#creatures.update(this.#time, dt, calm);
    this.#updateOrbits(dt);
    this.#links.update(this.#time, dt, calm, !this.#opts.lowPower);
    this.#presence.update(dt, this.#camera.zoom, state?.stars ?? []);
    this.#particles.update(dt);
    this.#drawOwnGhost();

    if (this.#handleFor && this.#time > this.#handleFor.until) this.#handleFor = null;
    this.#handle.hidden = !this.#handleFor;
    if (this.#handleFor && state) {
      const at = toScreen(this.#camera, state.stars[this.#handleFor.star]!);
      this.#place(this.#handle, at.x + 50 > this.#camera.view.w - 30 ? at.x - 50 : at.x + 50, at.y - 30);
    }
    if (this.#time > this.#hintUntil) this.#hint.hidden = true;
  };
}
