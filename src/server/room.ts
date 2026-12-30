import type { WebSocket } from 'ws';
import { boardRow } from '../shared/board.ts';
import { starAt } from '../shared/map.ts';
import type { ClientMsg, Delta, ServerMsg } from '../shared/protocol.ts';
import { advance, apply, join, leave, mergeChanges, newChanges, repair } from '../shared/sim.ts';
import type { GameEvent, PlayerId, World } from '../shared/types.ts';
import type { Db } from './db.ts';
import { hashToken, newPlayerId, newToken } from './identity.ts';
import { TokenBucket } from './limits.ts';

const MAX_CONNECTED = 6;
const HEARTBEAT_MS = 2000;
const SAVE_EVERY_MS = 5000;
/** A socket holding more than this gets no more deltas until it has drained, then the whole world. */
const BACKLOG_BYTES = 1_000_000;

export interface Connection {
  ws: WebSocket;
  playerId: PlayerId;
  x: number;
  y: number;
  drag: number | null;
  behind: boolean;
}

interface Buckets {
  click: TokenBucket; action: TokenBucket; presence: TokenBucket; social: TokenBucket; resync: TokenBucket;
}

export function send(ws: WebSocket, msg: ServerMsg): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

export class Room {
  code: string;
  world: World;
  #now: () => number;
  #db: Db;
  #dirty = false;
  #savedAt: number;
  #connections = new Set<Connection>();
  #buckets = new Map<PlayerId, Buckets>();
  #changes = newChanges();
  #rev = 0;
  #sentAt: number;
  #metaAt: number;

  constructor(code: string, world: World, now: () => number, db: Db) {
    this.code = code;
    this.world = world;
    this.#now = now;
    this.#db = db;
    this.#sentAt = this.#metaAt = this.#savedAt = now();
    // A saved world that still lists players was cut off by a crash: they left when it was last saved.
    if (world.connected.length > 0) {
      world.connected = [];
      world.away = { since: world.simAt, earned: 0, unlocked: 0 };
      this.#dirty = true;
    }
    if (repair(world)) this.#dirty = true;
  }

  get empty(): boolean {
    return this.#connections.size === 0;
  }

  save(): void {
    this.#savedAt = this.#now();
    if (!this.#dirty) return;
    try {
      this.#db.save(this.code, this.world, JSON.stringify(boardRow(this.world)));
      this.#dirty = false;
    } catch (error) {
      // A full disk or a long lock must not stop every room; the next round tries again.
      console.error(`room ${this.code} could not be saved:`, (error as Error).message);
    }
  }

  /** Sends everyone away and writes the room down. */
  shutdown(): void {
    for (const c of [...this.#connections]) this.drop(c);
    this.save();
  }

  enter(ws: WebSocket, hello: Extract<ClientMsg, { t: 'hello' }>): Connection | null {
    const now = this.#now();
    const known = hello.token ? this.#db.findPlayer(hashToken(hello.token), this.code) : null;
    const token = known ? hello.token! : newToken();
    const playerId = known ?? newPlayerId();
    const present = this.world.connected.includes(playerId);
    if (!present && this.world.connected.length >= MAX_CONNECTED) {
      send(ws, { t: 'error', code: 'full' });
      return null;
    }
    if (!known) this.#db.addPlayer(hashToken(token), this.code, playerId);
    this.#dirty = true;

    const joined = join(this.world, { id: playerId, name: hello.name }, now);
    mergeChanges(this.#changes, joined.changes);
    const player = this.world.players[playerId]!;
    player.name = hello.name;
    this.#changes.players.add(playerId);

    const connection: Connection = { ws, playerId, x: 0, y: 0, drag: null, behind: false };
    this.#connections.add(connection);
    send(ws, {
      t: 'welcome', playerId, token, code: this.code, serverNow: now,
      lastSeq: player.lastSeq, rev: this.#rev, world: this.world, away: joined.away,
    });
    this.#emit(joined.events);
    return connection;
  }

  handle(from: Connection, msg: Exclude<ClientMsg, { t: 'hello' }>): void {
    const buckets = this.#bucketsFor(from.playerId);
    switch (msg.t) {
      case 'action':
        this.#act(from, msg, buckets);
        return;
      case 'resync':
        if (buckets.resync.take()) this.#sendWorld(from);
        return;
      case 'presence':
        if (!buckets.presence.take()) return;
        from.x = msg.x;
        from.y = msg.y;
        // A line can only start from an open star.
        from.drag = msg.drag !== null && this.world.stars[msg.drag]?.u === 1 ? msg.drag : null;
        this.#relay(from.playerId, { t: 'presence', playerId: from.playerId, x: msg.x, y: msg.y, drag: from.drag });
        return;
      case 'ping':
        if (!starAt(this.world.seed, msg.star) || !buckets.social.take()) return;
        this.#relay(from.playerId, { t: 'ping', playerId: from.playerId, star: msg.star });
        return;
      case 'emote':
        if (!buckets.social.take()) return;
        this.#relay(from.playerId, { t: 'emote', playerId: from.playerId, emote: msg.emote });
    }
  }

  drop(connection: Connection): void {
    if (!this.#connections.delete(connection)) return;
    const { playerId, x, y } = connection;
    if (connection.drag !== null) this.#relay(playerId, { t: 'presence', playerId, x, y, drag: null });
    if ([...this.#connections].some((c) => c.playerId === playerId)) return;
    const left = leave(this.world, playerId, this.#now());
    mergeChanges(this.#changes, left.changes);
    this.#dirty = true;
    this.#emit(left.events);
  }

  tick(): void {
    const now = this.#now();
    this.#advance(now);
    for (const c of this.#connections) {
      if (c.behind && c.ws.bufferedAmount === 0) this.#sendWorld(c);
    }
    const changes = this.#changes;
    if (now - this.#savedAt >= SAVE_EVERY_MS) this.save();
    const changed = changes.meta || changes.stars.size > 0 || changes.links.size > 0 ||
      changes.structures.size > 0 || changes.players.size > 0;
    if (!changed && now - this.#sentAt < HEARTBEAT_MS) return;
    this.#changes = newChanges();
    this.#dirty = true;
    this.#sentAt = now;
    this.#rev++;

    const delta = this.#delta(changes, now);
    // Everyone gets the same entries; only the acknowledgement differs, so serialise them once.
    const body = JSON.stringify(delta);
    for (const c of this.#connections) {
      if (c.behind) continue;
      if (c.ws.bufferedAmount > BACKLOG_BYTES) {
        c.behind = true;
        continue;
      }
      if (c.ws.readyState !== c.ws.OPEN) continue;
      c.ws.send(`{"t":"delta","serverNow":${now},"rev":${this.#rev},"ack":${this.#ack(c)},"delta":${body}}`);
    }
  }

  #delta(changes: ReturnType<typeof newChanges>, now: number): Delta {
    const world = this.world;
    const pick = <T>(ids: Iterable<number>, from: Record<string, T>): Record<string, T | null> =>
      Object.fromEntries(Array.from(ids, (id) => [id, from[id] ?? null]));
    let meta: Delta['meta'] = null;
    if (changes.meta) {
      const { stars, links, structures, players, ...rest } = world;
      meta = rest;
    } else if (now - this.#metaAt >= HEARTBEAT_MS) {
      meta = { starlight: world.starlight, simAt: world.simAt };
    }
    if (meta) this.#metaAt = now;
    return {
      stars: pick(changes.stars, world.stars),
      links: pick(changes.links, world.links),
      structures: pick(changes.structures, world.structures),
      players: Object.fromEntries([...changes.players].map((id) => [id, world.players[id] ?? null])),
      meta,
    };
  }

  #ack(c: Connection): number {
    return this.world.players[c.playerId]?.lastSeq ?? 0;
  }

  #sendWorld(c: Connection): void {
    c.behind = false;
    send(c.ws, { t: 'world', serverNow: this.#now(), rev: this.#rev, ack: this.#ack(c), world: this.world });
  }

  #advance(now: number): void {
    const step = advance(this.world, now);
    mergeChanges(this.#changes, step.changes);
    this.#emit(step.events);
  }

  #act(from: Connection, msg: Extract<ClientMsg, { t: 'action' }>, buckets: Buckets): void {
    const player = this.world.players[from.playerId];
    if (!player || msg.seq <= player.lastSeq) return;
    // Counted as processed whatever happens next, so a resend never applies twice.
    player.lastSeq = msg.seq;
    this.#dirty = true;
    this.#changes.players.add(player.id);

    const click = msg.action.t === 'click';
    if (!(click ? buckets.click : buckets.action).take()) {
      if (!click) send(from.ws, { t: 'reject', seq: msg.seq, error: 'rate_limited' });
      return;
    }
    if (msg.run !== this.world.prestiges) {
      send(from.ws, { t: 'reject', seq: msg.seq, error: 'stale' });
      return;
    }
    const now = this.#now();
    this.#advance(now);
    const result = apply(this.world, msg.action, { playerId: from.playerId, now });
    if (!result.ok) {
      send(from.ws, { t: 'reject', seq: msg.seq, error: result.error });
      return;
    }
    mergeChanges(this.#changes, result.changes);
    this.#dirty = true;
    this.#emit(result.events);
    if (msg.action.t === 'prestige') {
      this.#changes = newChanges();
      for (const c of this.#connections) this.#sendWorld(c);
    }
  }

  #bucketsFor(playerId: PlayerId): Buckets {
    let buckets = this.#buckets.get(playerId);
    if (!buckets) {
      buckets = {
        click: new TokenBucket(12, 15, this.#now),
        action: new TokenBucket(20, 40, this.#now),
        presence: new TokenBucket(15, 20, this.#now),
        social: new TokenBucket(2, 4, this.#now),
        resync: new TokenBucket(1, 1, this.#now),
      };
      this.#buckets.set(playerId, buckets);
    }
    return buckets;
  }

  #emit(events: GameEvent[]): void {
    if (events.length === 0) return;
    for (const c of this.#connections) send(c.ws, { t: 'events', events });
  }

  #relay(sender: PlayerId, msg: ServerMsg): void {
    for (const c of this.#connections) if (c.playerId !== sender) send(c.ws, msg);
  }
}
