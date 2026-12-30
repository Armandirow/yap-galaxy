import { PROTOCOL_VERSION, type ClientMsg, type ServerMsg } from '../../shared/protocol.ts';
import type { Action } from '../../shared/types.ts';

export type Status = 'connecting' | 'open' | 'closed';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The parts of the browser the connection touches. */
export interface NetEnv {
  WebSocket: typeof WebSocket;
  local: Store;
  session: Store;
  reload(): void;
  onVisible(cb: () => void): () => void;
  now(): number;
}

export interface ConnectOptions {
  url: string;
  code: string;
  name: string;
  onMsg(m: ServerMsg): void;
  onStatus(s: Status): void;
  onPending?(pending: ReadonlyMap<number, Action>): void;
  env?: NetEnv;
}

const DELAYS = [500, 1000, 2000, 4000, 8000];
const OPEN = 1;

const browserEnv = (): NetEnv => ({
  WebSocket,
  local: localStorage,
  session: sessionStorage,
  reload: () => location.reload(),
  onVisible(cb) {
    const listener = () => {
      if (document.visibilityState === 'visible') cb();
    };
    document.addEventListener('visibilitychange', listener);
    return () => document.removeEventListener('visibilitychange', listener);
  },
  now: Date.now,
});

export function connect(opts: ConnectOptions) {
  const env = opts.env ?? browserEnv();
  const tokenKey = `loom.token.${opts.code}`;
  const pending = new Map<number, { action: Action; run: number }>();
  let socket: WebSocket;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let attempts = 0;
  let welcomed = false;
  let stopped = false;
  let seq = 0;
  let rev = 0;
  /** When the whole world was last asked for; null while the copy is good. */
  let askedAt: number | null = null;

  const send = (msg: ClientMsg) => {
    if (welcomed && socket.readyState === OPEN) socket.send(JSON.stringify(msg));
  };
  const changed = () => opts.onPending?.(new Map([...pending].map(([s, p]) => [s, p.action])));
  const forget = (match: (seq: number) => boolean) => {
    let removed = false;
    for (const key of pending.keys()) if (match(key)) removed = pending.delete(key) || removed;
    if (removed) changed();
  };

  function open(): void {
    if (timer) clearTimeout(timer);
    timer = null;
    welcomed = false;
    opts.onStatus('connecting');
    const ws = new env.WebSocket(opts.url);
    socket = ws;
    ws.onopen = () => {
      const token = env.local.getItem(tokenKey);
      ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, code: opts.code, token, name: opts.name }));
    };
    ws.onmessage = (event) => {
      if (ws === socket) receive(JSON.parse(String(event.data)) as ServerMsg);
    };
    ws.onclose = () => {
      if (ws !== socket) return;
      welcomed = false;
      opts.onStatus('closed');
      if (stopped) return;
      timer = setTimeout(open, DELAYS[Math.min(attempts++, DELAYS.length - 1)]);
    };
  }

  function receive(msg: ServerMsg): void {
    if (msg.t === 'welcome') {
      welcomed = true;
      attempts = 0;
      env.local.setItem(tokenKey, msg.token);
      seq = Math.max(seq, msg.lastSeq);
      rev = msg.rev;
      askedAt = null;
      forget((s) => s <= msg.lastSeq);
      for (const [s, { action, run }] of pending) send({ t: 'action', seq: s, run, action });
      opts.onStatus('open');
    } else if (msg.t === 'world') {
      rev = msg.rev;
      askedAt = null;
      forget((s) => s <= msg.ack);
    } else if (msg.t === 'delta') {
      forget((s) => s <= msg.ack);
      // A missed revision leaves the copy unusable until the whole world arrives again.
      if (askedAt !== null || msg.rev !== rev + 1) {
        if (askedAt === null || env.now() - askedAt >= 2000) {
          askedAt = env.now();
          send({ t: 'resync' });
        }
        return;
      }
      rev = msg.rev;
    } else if (msg.t === 'reject') {
      forget((s) => s === msg.seq);
    } else if (msg.t === 'error') {
      if (msg.code === 'not_found' || msg.code === 'full') stopped = true;
      if (msg.code === 'version') {
        stopped = true;
        if (!env.session.getItem('loom.reloaded')) {
          env.session.setItem('loom.reloaded', '1');
          env.reload();
        }
      }
    }
    opts.onMsg(msg);
  }

  const unwatch = env.onVisible(() => {
    if (!stopped && socket.readyState !== OPEN && socket.readyState !== 0) open();
  });
  open();

  return {
    /** Sends now or after the next welcome; returns the action's sequence number. */
    act(action: Action, run: number): number {
      // Time-based so two tabs sharing one player never reuse a number.
      seq = Math.max(seq + 1, env.now());
      // A click held through an outage would arrive as one useless burst, so it is let go.
      if (action.t !== 'click' || welcomed) {
        pending.set(seq, { action, run });
        changed();
        send({ t: 'action', seq, run, action });
      }
      return seq;
    },
    presence(x: number, y: number, drag: number | null): void {
      send({ t: 'presence', x, y, drag });
    },
    ping(star: number): void {
      send({ t: 'ping', star });
    },
    emote(emote: number): void {
      send({ t: 'emote', emote });
    },
    close(): void {
      stopped = true;
      if (timer) clearTimeout(timer);
      unwatch();
      socket.close();
    },
  };
}

export type Net = ReturnType<typeof connect>;
