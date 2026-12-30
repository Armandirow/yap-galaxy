import type { WebSocket } from 'ws';
import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';
import { advance, apply, join, leave } from '../shared/sim.ts';
import type { GameEvent, PlayerId, RoomState } from '../shared/types.ts';
import { hashToken, newPlayerId, newToken } from './identity.ts';
import { TokenBucket } from './limits.ts';

const MAX_CONNECTED = 6;
const SNAPSHOT_EVERY_MS = 2000;

export interface Connection {
  ws: WebSocket;
  playerId: PlayerId;
  x: number;
  y: number;
  drag: number | null;
}

interface Buckets { harvest: TokenBucket; action: TokenBucket; presence: TokenBucket; social: TokenBucket }

export function send(ws: WebSocket, msg: ServerMsg): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

export class Room {
  code: string;
  state: RoomState;
  #now: () => number;
  #tokens = new Map<string, PlayerId>();
  #connections = new Set<Connection>();
  #buckets = new Map<PlayerId, Buckets>();
  #changed = false;
  #lastSnapshotAt: number;

  constructor(code: string, state: RoomState, now: () => number) {
    this.code = code;
    this.state = state;
    this.#now = now;
    this.#lastSnapshotAt = now();
  }

  enter(ws: WebSocket, hello: Extract<ClientMsg, { t: 'hello' }>): Connection | null {
    const now = this.#now();
    const known = hello.token ? this.#tokens.get(hashToken(hello.token)) : undefined;
    const token = known ? hello.token! : newToken();
    const playerId = known ?? newPlayerId();
    const present = this.state.connected.includes(playerId);
    if (!present && this.state.connected.length >= MAX_CONNECTED) {
      send(ws, { t: 'error', code: 'full' });
      return null;
    }
    if (!known) this.#tokens.set(hashToken(token), playerId);

    const joined = join(this.state, { id: playerId, name: hello.name }, now);
    const player = joined.state.players[playerId]!;
    this.state = { ...joined.state, players: { ...joined.state.players, [playerId]: { ...player, name: hello.name } } };
    this.#changed = true;

    const connection: Connection = { ws, playerId, x: 0, y: 0, drag: null };
    this.#connections.add(connection);
    send(ws, {
      t: 'welcome', playerId, token, code: this.code, serverNow: now,
      lastSeq: player.lastSeq, state: this.state, away: joined.away,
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
      case 'presence':
        if (!buckets.presence.take()) return;
        from.x = msg.x;
        from.y = msg.y;
        from.drag = msg.drag;
        this.#relay(from.playerId, { t: 'presence', playerId: from.playerId, x: msg.x, y: msg.y, drag: msg.drag });
        return;
      case 'ping':
        if (!this.state.stars[msg.star] || !buckets.social.take()) return;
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
    const left = leave(this.state, playerId, this.#now());
    this.state = left.state;
    this.#changed = true;
    this.#emit(left.events);
  }

  tick(): void {
    const now = this.#now();
    const step = advance(this.state, now);
    this.state = step.state;
    if (step.events.length > 0) {
      this.#changed = true;
      this.#emit(step.events);
    }
    if (!this.#changed && now - this.#lastSnapshotAt < SNAPSHOT_EVERY_MS) return;
    this.#changed = false;
    this.#lastSnapshotAt = now;
    for (const c of this.#connections) {
      const ack = this.state.players[c.playerId]?.lastSeq ?? 0;
      send(c.ws, { t: 'snapshot', serverNow: now, ack, state: this.state });
    }
  }

  #act(from: Connection, msg: Extract<ClientMsg, { t: 'action' }>, buckets: Buckets): void {
    const player = this.state.players[from.playerId];
    if (!player || msg.seq <= player.lastSeq) return;
    // Counted as processed whatever happens next, so a resend never applies twice.
    this.state = {
      ...this.state,
      players: { ...this.state.players, [player.id]: { ...player, lastSeq: msg.seq } },
    };
    this.#changed = true;

    const harvest = msg.action.t === 'harvest';
    if (!(harvest ? buckets.harvest : buckets.action).take()) {
      if (!harvest) send(from.ws, { t: 'reject', seq: msg.seq, error: 'rate_limited' });
      return;
    }
    const result = apply(this.state, msg.action, { playerId: from.playerId, now: this.#now() });
    if (!result.ok) {
      send(from.ws, { t: 'reject', seq: msg.seq, error: result.error });
      return;
    }
    this.state = result.state;
    this.#emit(result.events);
  }

  #bucketsFor(playerId: PlayerId): Buckets {
    let buckets = this.#buckets.get(playerId);
    if (!buckets) {
      buckets = {
        harvest: new TokenBucket(8, 12, this.#now),
        action: new TokenBucket(20, 40, this.#now),
        presence: new TokenBucket(15, 20, this.#now),
        social: new TokenBucket(2, 4, this.#now),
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
