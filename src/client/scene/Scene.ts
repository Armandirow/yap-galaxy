import { Application, Container, Graphics, Sprite, type Texture, type Ticker } from 'pixi.js';
import { CELL, LINK_MAX } from '../../shared/balance.ts';
import { formatNumber } from '../../shared/format.ts';
import { dist } from '../../shared/geometry.ts';
import { inPolygon, linkCost, linkProblem, linkedStars, structurePoints } from '../../shared/links.ts';
import { starAt, starsIn } from '../../shared/map.ts';
import { lockedInside } from '../../shared/structures.ts';
import { canUnravel } from '../../shared/sim.ts';
import { rng } from '../../shared/rng.ts';
import type { Action, GameEvent, PlayerId, StarId, World } from '../../shared/types.ts';
import { ERROR_TEXT } from '../lib/messages.ts';
import { PLAYER_COLORS, shapePoints } from '../lib/players.ts';
import { edgeArrow, frame, pan, toSegment, toScreen, toWorld, visibleRect, zoomAt, type Camera, type Point } from './camera.ts';
import { neighbour, type Arrow } from './keyboard.ts';
import { idle, step, type Gesture, type GestureOut, type PointerIn } from './gesture.ts';
import { LinksLayer } from './linksLayer.ts';
import { Particles } from './particles.ts';
import { PresenceLayer } from './presence.ts';
import { CORE_RADIUS, StarsLayer } from './starsLayer.ts';
import { StructuresLayer } from './structuresLayer.ts';
import { radialTexture } from './textures.ts';

export interface SceneOptions {
  reducedMotion: boolean;
  lowPower: boolean;
  onAction(a: Action): void;
  onPresence(x: number, y: number, drag: StarId | null): void;
  /** A click of mine took effect on screen, so it can be heard at once. */
  onClick(star: StarId, earns: boolean): void;
  /** Starlight right now, for showing what is affordable. */
  starlight(): number;
  /** The server's clock, so generator pulses are shown when they happen. */
  now(): number;
  /** A star was chosen to point out to the team. */
  onPing(star: StarId): void;
  /** A tap inside a structure, or on nothing. */
  onPick(structure: number | null): void;
  /** Length of the line being drawn, or null when there is none. */
  onStretch?(length: number | null): void;
}

const HIT_PX = 22;
const PRESENCE_EVERY_MS = 1000 / 12;
const HANDLE_MS = 4000;
const LINK_HIT_PX = 14;
const PING_MS = 4000;
/** How far past the screen edge stars are kept ready. */
const MARGIN = CELL;

export class Scene {
  #app: Application;
  #host: HTMLElement;
  #opts: SceneOptions;
  #data: World | null = null;
  #me: PlayerId = '';
  #seed: number | null = null;
  #camera: Camera;
  #world = new Container();
  #nebula = new Container();
  #stars: StarsLayer;
  #links: LinksLayer;
  #structures: StructuresLayer;
  #overlay = new Container();
  #orbits: { root: Container; moon: Graphics; age: number; leaving: boolean }[] = [];
  #stretching = false;
  #ghost = new Graphics();
  #presence: PresenceLayer;
  #particles: Particles;
  #arrows = new Graphics();
  #pings: { star: StarId; color: number; age: number; ring: Graphics }[] = [];
  #pinging = false;
  /** The star the keyboard is on. */
  #focus: StarId | null = null;
  #focusRing = new Graphics();
  #holding: ReturnType<typeof setTimeout> | null = null;
  #gesture: Gesture = idle;
  #pointers = new Map<number, Point>();
  #drawing: { from: StarId; at: Point } | null = null;
  #linkFrom: StarId | null = null;
  #proposal: StarId | null = null;
  #handle: HTMLButtonElement;
  #handleFor: { star: StarId; until: number } | null = null;
  /** A tapped link, offered for unravelling. */
  #cut: { link: number; until: number } | null = null;
  #hint: HTMLDivElement;
  #hintUntil = 0;
  #pendingLinks: [StarId, StarId][] = [];
  #linked = new Set<StarId>();
  #time = 0;
  #lastPresence = 0;
  #starsDue = 0;
  #starsSeen = '';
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
    this.#camera = frame(this.#viewSize());

    const glow = radialTexture(128, [[0, 1], [0.15, 0.7], [0.45, 0.18], [1, 0]]);
    this.#stars = new StarsLayer(glow);
    this.#links = new LinksLayer(glow);
    this.#structures = new StructuresLayer(glow);
    this.#presence = new PresenceLayer(glow);
    this.#particles = new Particles(glow, opts.lowPower ? 200 : 600);
    this.#paintNebula();
    this.#world.addChild(this.#structures.container, this.#links.container, this.#structures.labels, this.#ghost, this.#stars.container, this.#presence.container, this.#focusRing);
    app.stage.addChild(this.#nebula, this.#world, this.#particles.container, this.#overlay, this.#arrows);
    host.appendChild(app.canvas);

    this.#handle = document.createElement('button');
    this.#handle.className = 'link-handle';
    this.#handle.type = 'button';
    this.#handle.hidden = true;
    this.#hint = document.createElement('div');
    this.#hint.className = 'sky-hint';
    this.#hint.setAttribute('role', 'status');
    app.canvas.tabIndex = 0;
    app.canvas.setAttribute('aria-label',
      'The sky. Arrow keys move between stars, Space clicks, Enter links, Escape cancels, C centres.');
    this.#hint.hidden = true;
    host.append(this.#handle, this.#hint);

    this.#listen();
    this.#resize = new ResizeObserver(() => this.#resized());
    this.#resize.observe(host);
    app.ticker.add(this.#tick);
  }

  /** Call after every change to the world, which may be the same object changed in place. */
  setWorld(world: World, me: PlayerId): void {
    const fresh = world.seed !== this.#seed;
    this.#data = world;
    this.#me = me;
    if (fresh) {
      this.#seed = world.seed;
      this.#stars.clear();
      this.#links.clear();
      this.#structures.clear();
      this.#presence.clear();
      for (const ping of this.#pings.splice(0)) ping.ring.destroy();
      this.#cancelLink();
      this.#handleFor = null;
      this.#cut = null;
      this.#focus = null;
      this.centre();
    }
    this.#linked = linkedStars(world);
    this.#links.set(world, !fresh);
    const born = this.#structures.set(world, !fresh);
    if (born > 0 && !this.#opts.reducedMotion) this.#nudge = 1;
    this.#starsSeen = '';
    this.#showPending();
  }

  setPending(pending: ReadonlyMap<number, Action>): void {
    this.#pendingLinks = [...pending.values()].flatMap((a) => (a.t === 'link' ? [[a.a, a.b] as [StarId, StarId]] : []));
    this.#showPending();
  }

  centre(): void {
    this.#camera = frame(this.#viewSize());
  }

  /** The next star tapped is pointed out to the team instead of clicked. */
  setPinging(on: boolean): void {
    this.#pinging = on;
  }

  /** Heights of the stars in structures on screen, for the music. */
  visibleStructureHeights(): number[] {
    const world = this.#data;
    if (!world) return [];
    const rect = visibleRect(this.#camera, 0);
    return Object.values(world.structures)
      .flatMap((s) => structurePoints(world, s))
      .filter((p) => p.x >= rect.x0 && p.x <= rect.x1 && p.y >= rect.y0 && p.y <= rect.y1)
      .map((p) => p.y);
  }

  /** Keys reach the sky unless a control has them. */
  #key(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    if (!this.#data || (target !== document.body && target !== this.#app.canvas)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'c' || e.key === 'C') {
      this.#focus = null;
      this.centre();
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      this.#moveFocus(e.key as Arrow);
    } else if (e.key === ' ') {
      e.preventDefault();
      if (e.repeat || this.#focus === null) return;
      this.#release();
      this.#tap(this.#focus);
      const again = () => {
        if (this.#focus !== null && this.#linkFrom === null) this.#click(this.#focus);
        this.#holding = setTimeout(again, 200);
      };
      this.#holding = setTimeout(again, 250);
    } else if (e.key === 'Enter' && this.#focus !== null) {
      e.preventDefault();
      if (this.#linkFrom !== null) this.#tap(this.#focus);
      else if (this.#data.stars[this.#focus]?.u === 1) {
        this.#linkFrom = this.#focus;
        this.#starsSeen = '';
        this.#say('Move to a second star and press Enter', toScreen(this.#camera, this.#starPos(this.#focus)!));
      } else {
        this.#say(ERROR_TEXT.locked, toScreen(this.#camera, this.#starPos(this.#focus)!));
      }
    }
  }

  #release(): void {
    if (this.#holding !== null) clearTimeout(this.#holding);
    this.#holding = null;
  }

  #moveFocus(arrow: Arrow): void {
    const world = this.#data!;
    const centre = { x: this.#camera.x, y: this.#camera.y };
    const from = this.#focus === null ? centre : this.#starPos(this.#focus)!;
    const around = starsIn(world.seed, from.x - 400, from.y - 400, from.x + 400, from.y + 400);
    // The first press lands on the star in the middle of the view.
    const next = this.#focus === null
      ? [...around].sort((a, b) => dist(a, centre) - dist(b, centre))[0]
      : neighbour(from, around, arrow);
    if (!next) return;
    this.#focus = next.id;
    const at = toScreen(this.#camera, next);
    const { view } = this.#camera;
    if (at.x < 60 || at.y < 60 || at.x > view.w - 60 || at.y > view.h - 60) {
      this.#camera = { ...this.#camera, x: next.x, y: next.y };
    }
    if (this.#linkFrom !== null && this.#proposal === null) {
      this.#drawing = { from: this.#linkFrom, at: toScreen(this.#camera, next) };
    }
  }

  #drawFocus(): void {
    this.#focusRing.clear();
    const at = this.#focus === null ? null : this.#starPos(this.#focus);
    if (!at) return;
    this.#focusRing.circle(at.x, at.y, 24).stroke({ width: 2 / this.#camera.zoom, color: 0xf4f1ff });
  }

  /** Rings a star in a weaver's colour for a few seconds. */
  ping(star: StarId, playerId: PlayerId): void {
    const at = this.#starPos(star);
    if (!at) return;
    const ring = new Graphics();
    ring.position.set(at.x, at.y);
    this.#world.addChild(ring);
    this.#pings.push({ star, color: this.#data?.players[playerId]?.color ?? 0, age: 0, ring });
  }

  #updatePings(dt: number): void {
    const calm = this.#opts.reducedMotion;
    for (let i = this.#pings.length - 1; i >= 0; i--) {
      const ping = this.#pings[i]!;
      ping.age += dt;
      if (ping.age > PING_MS) {
        ping.ring.destroy();
        this.#pings.splice(i, 1);
        continue;
      }
      const beat = calm ? 0.5 : (ping.age % 900) / 900;
      ping.ring.clear().circle(0, 0, (16 + 30 * beat) / this.#camera.zoom)
        .stroke({ width: 3 / this.#camera.zoom, color: PLAYER_COLORS[ping.color]!, alpha: 1 - beat * 0.8 });
    }
  }

  /** Points from the screen edge to pings and teammates that are out of view. */
  #drawArrows(): void {
    this.#arrows.clear();
    const marks = [
      ...this.#pings.map((p) => ({ ...this.#starPos(p.star)!, color: p.color, size: 14 })),
      ...this.#presence.positions().map((p) => ({ ...p, size: 9 })),
    ];
    for (const mark of marks) {
      const arrow = edgeArrow(toScreen(this.#camera, mark), this.#camera.view, 22);
      if (!arrow) continue;
      const corner = (turn: number, r: number) => [
        arrow.x + Math.cos(arrow.angle + turn) * r, arrow.y + Math.sin(arrow.angle + turn) * r,
      ];
      this.#arrows.poly([...corner(0, mark.size), ...corner(2.5, mark.size), ...corner(-2.5, mark.size)])
        .fill({ color: PLAYER_COLORS[mark.color]! });
    }
  }

  /** Brings a structure into view, above the panel on a narrow screen. */
  focus(structure: number): void {
    const world = this.#data;
    const s = world?.structures[structure];
    if (!world || !s) return;
    const points = structurePoints(world, s);
    const view = this.#camera.view;
    const zoom = Math.max(0.6, Math.min(1, this.#camera.zoom));
    const centre = {
      x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
      y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
    };
    this.#camera = { ...this.#camera, zoom, x: centre.x, y: centre.y + (view.w <= 560 ? view.h * 0.22 / zoom : 0) };
  }

  /** The link drawn under a point of the screen. */
  #linkAt(screen: Point): number | null {
    const world = this.#data!;
    let best: number | null = null;
    let closest = LINK_HIT_PX;
    for (const link of Object.values(world.links)) {
      const d = toSegment(screen, toScreen(this.#camera, this.#starPos(link.a)!),
        toScreen(this.#camera, this.#starPos(link.b)!));
      if (d <= closest) [best, closest] = [link.id, d];
    }
    return best;
  }

  #offerCut(id: number, screen: Point): void {
    const world = this.#data!;
    const link = world.links[id]!;
    if (!canUnravel(world, link, this.#me, this.#opts.now())) {
      this.#say(ERROR_TEXT.not_yours, screen);
      return;
    }
    this.#cut = { link: id, until: this.#time + HANDLE_MS };
  }

  /** The smallest structure around a point of the screen. */
  #structureAt(screen: Point): number | null {
    const world = this.#data!;
    const at = toWorld(this.#camera, screen);
    const around = Object.values(world.structures)
      .filter((s) => inPolygon(at, structurePoints(world, s)))
      .sort((a, b) => a.stars.length - b.stars.length);
    return around[0]?.id ?? null;
  }

  /** Stereo position of something in the sky, from where it is on screen. */
  panAt(star: StarId): number {
    const at = this.#starPos(star);
    if (!at) return 0;
    const x = toScreen(this.#camera, at).x / this.#camera.view.w;
    return Math.max(-1, Math.min(1, x * 2 - 1)) * 0.8;
  }

  event(e: GameEvent): void {
    const world = this.#data;
    if (!world) return;
    const colorOf = (id: PlayerId) => PLAYER_COLORS[world.players[id]?.color ?? 0]!;
    const at = (star: StarId) => toScreen(this.#camera, this.#starPos(star)!);
    const calm = this.#opts.reducedMotion;
    const burst = (star: StarId, color: number, count: number, speed: number, life?: number) => {
      if (!calm) this.#particles.burst(at(star), color, count, speed, life);
    };
    switch (e.t) {
      case 'clicked':
        if (e.by !== this.#me) this.#stars.ripple(e.star, colorOf(e.by));
        return;
      case 'earned':
        if (e.by !== this.#me) this.#earnEffect(e.star, colorOf(e.by), false);
        return;
      case 'unlocked':
        this.#stars.flare(e.star);
        burst(e.star, e.by ? colorOf(e.by) : 0x9be8ff, e.by ? 26 : 10, 0.2, 900);
        return;
      case 'woven': {
        const link = world.links[e.link];
        if (link) for (const s of [link.a, link.b]) burst(s, colorOf(e.by), 10, 0.14);
        return;
      }
      case 'unravelled':
        for (const s of [e.a, e.b]) burst(s, 0x9be8ff, 12, 0.1);
        return;
      case 'structure': {
        const stars = world.structures[e.id]?.stars ?? [];
        for (const s of stars.slice(0, 16)) burst(s, 0xf4f1ff, 18, 0.25, 1100);
        return;
      }
      case 'join':
      case 'leave':
        if (e.by !== this.#me) this.#orbit(world.players[e.by]?.color ?? 0, e.t === 'leave');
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

  presence(m: { playerId: PlayerId; x: number; y: number; drag: StarId | null }): void {
    const player = this.#data?.players[m.playerId];
    if (player) this.#presence.receive(m, player.color);
  }

  /** Viewport coordinates of a star. */
  screenPos(starId: number): { x: number; y: number } {
    const rect = this.#host.getBoundingClientRect();
    const p = toScreen(this.#camera, this.#starPos(starId)!);
    return { x: rect.left + p.x, y: rect.top + p.y };
  }

  destroy(): void {
    if (this.#stretching) this.#opts.onStretch?.(null);
    this.#abort.abort();
    this.#release();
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
    this.#camera = { ...this.#camera, view };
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
        const lit = star !== null && this.#data!.stars[star]?.u === 1;
        this.#run({ t, id, x: p.x, y: p.y, star, lit, at: performance.now() });
      } else if (t !== 'tick') {
        this.#run({ t, id, x: p.x, y: p.y, star });
      }
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.#data || (e.pointerType === 'mouse' && e.button !== 0)) return;
      canvas.setPointerCapture(e.pointerId);
      this.#focus = null;
      const p = point(e);
      this.#pointers.set(e.pointerId, p);
      feed('down', e.pointerId, p);
    }, { signal });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.#data) return;
      const p = point(e);
      if (this.#pointers.has(e.pointerId)) {
        this.#pointers.set(e.pointerId, p);
        feed('move', e.pointerId, p);
      }
      if (this.#linkFrom !== null && this.#proposal === null) this.#drawing = { from: this.#linkFrom, at: p };
      this.#sendPresence(p, false);
    }, { signal });
    const end = (t: 'up' | 'cancel') => (e: PointerEvent) => {
      if (!this.#pointers.delete(e.pointerId)) return;
      feed(t, e.pointerId, point(e));
    };
    canvas.addEventListener('pointerup', end('up'), { signal });
    canvas.addEventListener('pointercancel', end('cancel'), { signal });
    canvas.addEventListener('lostpointercapture', end('cancel'), { signal });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.#camera = zoomAt(this.#camera, point(e), Math.exp(-e.deltaY * 0.0015));
    }, { signal, passive: false });
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      // Right click points a star out; a long press on a touch screen is for repeating clicks.
      if ((e as PointerEvent).pointerType === 'touch' || !this.#data) return;
      const star = this.#starAt(point(e));
      if (star !== null) this.#opts.onPing(star);
    }, { signal });

    const interrupt = () => {
      for (const [id, p] of [...this.#pointers]) {
        this.#pointers.delete(id);
        feed('cancel', id, p);
      }
      this.#cancelLink();
      this.#release();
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
    addEventListener('keydown', (e) => (e.key === 'Escape' ? this.#cancelLink() : this.#key(e)), { signal });
    addEventListener('keyup', (e) => e.key === ' ' && this.#release(), { signal });

    this.#handle.addEventListener('click', () => {
      if (this.#linkFrom !== null && this.#proposal !== null) {
        this.#confirmLink();
        return;
      }
      if (this.#cut) {
        this.#opts.onAction({ t: 'unravel', link: this.#cut.link });
        this.#cut = null;
        return;
      }
      if (!this.#handleFor) return;
      this.#linkFrom = this.#handleFor.star;
      this.#handleFor = null;
      const from = this.#starPos(this.#linkFrom)!;
      this.#drawing = { from: this.#linkFrom, at: toScreen(this.#camera, { x: from.x, y: from.y - 60 }) };
      this.#say('Now tap a second star', this.#drawing.at);
      this.#starsSeen = '';
    }, { signal });
  }

  #run(ev: PointerIn): void {
    const { g, out } = step(this.#gesture, ev);
    this.#gesture = g;
    for (const o of out) this.#act(o, ev);
  }

  #act(o: GestureOut, ev: PointerIn): void {
    switch (o.t) {
      case 'tapStar':
        this.#tap(o.star);
        return;
      case 'click':
        this.#click(o.star);
        return;
      case 'tapEmpty':
        // While a link is being made, a tap elsewhere only drops it.
        this.#cut = null;
        if (this.#linkFrom === null && this.#data && ev.t !== 'tick') {
          const link = this.#linkAt(ev);
          if (link === null) this.#opts.onPick(this.#structureAt(ev));
          else this.#offerCut(link, ev);
        }
        this.#handleFor = null;
        this.#cancelLink();
        return;
      case 'ghost':
        this.#handleFor = null;
        this.#linkFrom = null;
        this.#proposal = null;
        this.#drawing = { from: o.from, at: { x: o.x, y: o.y } };
        this.#starsSeen = '';
        this.#sendPresence({ x: o.x, y: o.y }, false);
        return;
      case 'ghostEnd':
        this.#drawing = null;
        this.#hint.hidden = true;
        this.#starsSeen = '';
        if (ev.t !== 'tick') this.#sendPresence({ x: ev.x, y: ev.y }, true);
        return;
      case 'link':
        this.#requestLink(o.a, o.b);
        return;
      case 'pan':
        this.#camera = pan(this.#camera, o.dx, o.dy);
        return;
      case 'pinch':
        this.#camera = zoomAt(this.#camera, { x: o.cx, y: o.cy }, o.factor);
    }
  }

  #tap(star: StarId): void {
    this.#cut = null;
    if (this.#pinging) {
      this.#pinging = false;
      this.#opts.onPing(star);
      return;
    }
    if (this.#linkFrom !== null) {
      // The first tap shows the price; a second one on the same star, or the button, weaves.
      if (star === this.#linkFrom) this.#cancelLink();
      else if (star === this.#proposal) this.#confirmLink();
      else this.#propose(star);
      return;
    }
    // An open star shut inside a structure has nothing to do but show its owner.
    const world = this.#data!;
    if (world.stars[star]?.u === 1 && !this.#linked.has(star)) {
      const inside = this.#structureAt(toScreen(this.#camera, this.#starPos(star)!));
      if (inside !== null) {
        this.#opts.onPick(inside);
        return;
      }
    }
    this.#click(star);
    this.#handleFor = this.#data!.stars[star]?.u === 1 ? { star, until: this.#time + HANDLE_MS } : null;
  }

  #click(id: StarId): void {
    const world = this.#data!;
    const star = starAt(world.seed, id)!;
    const at = toScreen(this.#camera, star);
    const unlocked = world.stars[id]?.u === 1;
    if (unlocked && !this.#linked.has(id)) {
      this.#say(ERROR_TEXT.unlinked, at);
      return;
    }
    if (!unlocked && !this.#stars.reaches(world, star)) {
      this.#say(ERROR_TEXT.too_far, at);
      return;
    }
    const color = PLAYER_COLORS[world.players[this.#me]?.color ?? 0]!;
    if (unlocked) {
      this.#earnEffect(id, color, true);
    } else {
      this.#stars.pop(id);
      this.#stars.ripple(id, color);
    }
    this.#opts.onClick(id, unlocked);
    this.#opts.onAction({ t: 'click', star: id });
  }

  #price(a: StarId, b: StarId): { problem: string | null; price: string } {
    const world = this.#data!;
    const code = linkProblem(world, a, b);
    if (code) return { problem: ERROR_TEXT[code], price: '' };
    const locked = lockedInside(world, a, b);
    if (locked > 0) {
      return { problem: `${locked} ${locked === 1 ? 'star inside is' : 'stars inside are'} still locked`, price: '' };
    }
    const cost = linkCost(world, a, b);
    const price = cost === 0 ? 'free' : formatNumber(Math.ceil(cost));
    return { problem: this.#opts.starlight() < cost ? `${ERROR_TEXT.poor} · ${price}` : null, price };
  }

  #propose(star: StarId): void {
    const to = toScreen(this.#camera, this.#starPos(star)!);
    const { problem } = this.#price(this.#linkFrom!, star);
    this.#drawing = { from: this.#linkFrom!, at: to };
    this.#proposal = problem ? null : star;
    if (problem) this.#say(problem, to);
    else this.#hint.hidden = true;
  }

  #confirmLink(): void {
    const [from, to] = [this.#linkFrom!, this.#proposal!];
    this.#cancelLink();
    this.#requestLink(from, to);
  }

  #requestLink(a: StarId, b: StarId): void {
    const { problem } = this.#price(a, b);
    if (problem) {
      this.#say(problem, toScreen(this.#camera, this.#starPos(b)!));
      return;
    }
    this.#opts.onAction({ t: 'link', a, b });
  }

  #cancelLink(): void {
    this.#proposal = null;
    if (this.#linkFrom === null) return;
    this.#linkFrom = null;
    this.#drawing = null;
    this.#hint.hidden = true;
    this.#starsSeen = '';
    this.#opts.onPresence(0, 0, null);
  }

  #earnEffect(star: StarId, color: number, mine: boolean): void {
    this.#stars.pop(star);
    const target = this.#starPos(star);
    if (this.#opts.reducedMotion || !target) return;
    const at = toScreen(this.#camera, target);
    this.#particles.burst(at, color, mine ? 7 : 4, 0.12, 450);
    const counter = document.querySelector('[data-counter]')?.getBoundingClientRect();
    if (mine && counter) {
      const host = this.#host.getBoundingClientRect();
      const to = { x: counter.left + 40 - host.left, y: counter.top + counter.height / 2 - host.top };
      this.#particles.motes(at, to, 0xffb443, 3);
    }
  }

  #starPos(id: StarId) {
    return this.#data ? starAt(this.#data.seed, id) : null;
  }

  #starAt(screen: Point): StarId | null {
    const world = this.#data;
    if (!world) return null;
    const zoom = this.#camera.zoom;
    const at = toWorld(this.#camera, screen);
    const reach = Math.max(HIT_PX / zoom, CORE_RADIUS[4]);
    let best: StarId | null = null;
    let bestDistance = Infinity;
    for (const star of starsIn(world.seed, at.x - reach, at.y - reach, at.x + reach, at.y + reach)) {
      const d = dist(toScreen(this.#camera, star), screen);
      if (d <= Math.max(HIT_PX, CORE_RADIUS[star.mag] * zoom) && d < bestDistance) {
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

  /** Stars the line being drawn could end on. */
  #targets(): Set<StarId> {
    const world = this.#data!;
    const from = this.#drawing?.from ?? this.#linkFrom;
    if (from === null) return new Set();
    const at = starAt(world.seed, from)!;
    const reach = LINK_MAX + 20 * world.upgrades.reach + 180;
    const funds = this.#opts.starlight();
    return new Set(
      starsIn(world.seed, at.x - reach, at.y - reach, at.x + reach, at.y + reach)
        .filter((s) => linkProblem(world, from, s.id) === null && linkCost(world, from, s.id) <= funds &&
          lockedInside(world, from, s.id) === 0)
        .map((s) => s.id),
    );
  }

  /** Stars are rebuilt when the world changes or the camera crosses into new cells. */
  #syncStars(): void {
    const world = this.#data!;
    const rect = visibleRect(this.#camera, MARGIN);
    const cells = [rect.x0, rect.y0, rect.x1, rect.y1].map((v) => Math.floor(v / CELL)).join();
    // Funds grow between messages, so target rings are refreshed while a line is out.
    const drawing = (this.#drawing !== null || this.#linkFrom !== null) && this.#time > this.#starsDue;
    if (cells === this.#starsSeen && !drawing) return;
    this.#starsSeen = cells;
    this.#starsDue = this.#time + 200;
    this.#stars.sync(world, rect, this.#linked, this.#targets());
  }

  #showPending(): void {
    const world = this.#data;
    if (!world) return;
    const pairs = this.#pendingLinks
      .filter(([a, b]) => !Object.values(world.links).some((l) => l.a === Math.min(a, b) && l.b === Math.max(a, b)))
      .map(([a, b]) => [starAt(world.seed, a)!, starAt(world.seed, b)!] as [Point, Point]);
    this.#links.setPending(pairs, world.players[this.#me]?.color ?? 0);
  }

  #drawOwnGhost(): void {
    this.#ghost.clear();
    const world = this.#data;
    const drawing = this.#drawing;
    if (!world || !drawing) {
      if (this.#stretching) this.#opts.onStretch?.(null);
      this.#stretching = false;
      return;
    }
    const from = starAt(world.seed, drawing.from)!;
    const over = this.#proposal ?? this.#starAt(drawing.at);
    let end = toWorld(this.#camera, drawing.at);
    let problem = null;
    if (over !== null && over !== drawing.from) {
      end = starAt(world.seed, over)!;
      const priced = this.#price(drawing.from, over);
      problem = priced.problem;
      if (this.#proposal === null) {
        const to = toScreen(this.#camera, end);
        this.#hint.textContent = problem ?? `Link · ${priced.price}`;
        this.#hint.hidden = false;
        this.#hintUntil = this.#time + 300;
        this.#place(this.#hint, to.x, to.y - 56);
      }
    }
    const length = dist(from, end);
    this.#stretching = this.#proposal === null;
    this.#opts.onStretch?.(this.#stretching ? length : null);
    const wobble = this.#opts.reducedMotion ? 0 : Math.sin(this.#time / 70) * Math.min(14, length * 0.05);
    const mid = {
      x: (from.x + end.x) / 2 - ((end.y - from.y) / (length || 1)) * wobble,
      y: (from.y + end.y) / 2 + ((end.x - from.x) / (length || 1)) * wobble,
    };
    const color = problem ? 0xffb443 : PLAYER_COLORS[world.players[this.#me]?.color ?? 0]!;
    this.#ghost.moveTo(from.x, from.y).quadraticCurveTo(mid.x, mid.y, end.x, end.y)
      .stroke({ width: 3 / this.#camera.zoom, color, alpha: problem ? 0.6 : 0.9 });
  }

  /** The button over a tapped link: what comes back, and whether a loop goes with it. */
  #placeCut(): boolean {
    const world = this.#data;
    if (this.#cut && (this.#time > this.#cut.until || !world?.links[this.#cut.link])) this.#cut = null;
    if (!this.#cut || !world) return false;
    const link = world.links[this.#cut.link]!;
    const loop = Object.values(world.structures).some((s) => s.links.includes(link.id));
    const text = `Unravel · +${formatNumber(link.paid / 2)}${loop ? ' · breaks a loop' : ''}`;
    if (this.#handle.textContent !== text) this.#handle.textContent = text;
    this.#handle.hidden = false;
    const a = toScreen(this.#camera, this.#starPos(link.a)!);
    const b = toScreen(this.#camera, this.#starPos(link.b)!);
    this.#place(this.#handle, (a.x + b.x) / 2, (a.y + b.y) / 2 - 34);
    return true;
  }

  #placeHandle(): void {
    if (this.#proposal === null && this.#placeCut()) return;
    if (this.#handleFor && this.#time > this.#handleFor.until) this.#handleFor = null;
    const star = this.#proposal ?? this.#handleFor?.star ?? null;
    this.#handle.hidden = star === null;
    if (star === null) return;
    const text = this.#proposal === null ? 'Link' : `Link · ${this.#price(this.#linkFrom!, star).price}`;
    if (this.#handle.textContent !== text) this.#handle.textContent = text;
    const at = toScreen(this.#camera, this.#starPos(star)!);
    const aside = this.#handle.offsetWidth / 2 + 26;
    const x = at.x + aside + this.#handle.offsetWidth / 2 > this.#camera.view.w ? at.x - aside : at.x + aside;
    this.#place(this.#handle, x, at.y - 30);
  }

  #tick = (ticker: Ticker): void => {
    const dt = Math.min(100, ticker.deltaMS);
    this.#time += dt;
    const calm = this.#opts.reducedMotion;
    // While a link waits for its second star a long press is still a tap, so nothing repeats.
    if (this.#gesture.kind === 'press' && this.#linkFrom === null && !this.#pinging) this.#run({ t: 'tick', now: performance.now() });

    this.#nudge = Math.max(0, this.#nudge - dt / 600);
    const zoom = this.#camera.zoom * (1 + Math.sin(this.#nudge * Math.PI) * 0.03);
    const centre = { x: this.#camera.view.w / 2, y: this.#camera.view.h / 2 };
    this.#world.scale.set(zoom);
    this.#world.position.set(centre.x - this.#camera.x * zoom, centre.y - this.#camera.y * zoom);
    if (!calm) {
      this.#nebula.position.set(Math.sin(this.#time / 9000) * 14, Math.cos(this.#time / 11000) * 10);
    }

    const rect = visibleRect(this.#camera, MARGIN);
    if (this.#data) this.#syncStars();
    this.#stars.update(this.#time, dt, this.#camera.zoom, calm);
    this.#structures.update(this.#time, this.#opts.now(), dt, this.#camera.zoom, rect, calm);
    this.#updateOrbits(dt);
    this.#links.update(this.#time, dt, rect, calm, !this.#opts.lowPower);
    this.#presence.update(dt, this.#camera.zoom, (id) => this.#starPos(id));
    this.#particles.update(dt);
    this.#updatePings(dt);
    this.#drawArrows();
    this.#drawFocus();
    this.#drawOwnGhost();
    this.#placeHandle();
    if (this.#time > this.#hintUntil) this.#hint.hidden = true;
  };
}
