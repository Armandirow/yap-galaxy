import type { ServerMsg } from '../../shared/protocol.ts';
import { displayStarlight } from '../../shared/economy.ts';
import type { Action, ErrorCode, PlayerId, RoomState } from '../../shared/types.ts';
import { connect, type Net, type Status } from './net.ts';

class Game {
  state = $state.raw<RoomState | null>(null);
  me = $state<PlayerId | null>(null);
  offsetMs = $state(0);
  status = $state<Status>('closed');
  pending = $state.raw<ReadonlyMap<number, Action>>(new Map());
  lastError = $state<ErrorCode | 'rate_limited' | null>(null);
  errorCount = $state(0);
  fatal = $state<'not_found' | 'full' | 'version' | null>(null);
  away = $state.raw<{ amount: number; ms: number } | null>(null);
}

export const game = new Game();
export const serverNow = (): number => Date.now() + game.offsetMs;
export const starlightNow = (): number => (game.state ? displayStarlight(game.state, serverNow()) : 0);

type Listener = (msg: ServerMsg) => void;
const listeners = new Set<Listener>();

/** Server messages after the store has taken them in. */
export function onServerMsg(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function receive(msg: ServerMsg): void {
  if (msg.t === 'welcome' || msg.t === 'snapshot') {
    game.offsetMs = msg.serverNow - Date.now();
    game.state = msg.state;
    if (msg.t === 'welcome') {
      game.me = msg.playerId;
      game.fatal = null;
      if (msg.away) game.away = msg.away;
    }
  } else if (msg.t === 'reject') {
    game.lastError = msg.error;
    game.errorCount++;
  } else if (msg.t === 'error' && msg.code !== 'bad_message') {
    game.fatal = msg.code;
  }
  for (const listener of listeners) listener(msg);
}

export function openRoom(code: string, name: string): Net {
  Object.assign(game, { state: null, me: null, lastError: null, fatal: null, away: null, pending: new Map() });
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  return connect({
    url: `${scheme}://${location.host}/ws`,
    code,
    name,
    onMsg: receive,
    onStatus: (status) => (game.status = status),
    onPending: (pending) => (game.pending = new Map(pending)),
  });
}
