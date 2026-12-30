import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connect, type NetEnv } from '../../src/client/lib/net.ts';
import type { ServerMsg } from '../../src/shared/protocol.ts';

class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: any[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  url: string;
  constructor(url: string) {
    this.url = url;
    FakeSocket.all.push(this);
  }
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.drop(); }
  open() { this.readyState = 1; this.onopen?.(); }
  drop() { if (this.readyState === 3) return; this.readyState = 3; this.onclose?.(); }
  receive(msg: ServerMsg) { this.onmessage?.({ data: JSON.stringify(msg) }); }
  actions() { return this.sent.filter((m) => m.t === 'action'); }
}

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
};

const welcome = (lastSeq: number): ServerMsg =>
  ({ t: 'welcome', playerId: 'p', token: 'tok', code: 'ABC', serverNow: 0, lastSeq, rev: 0, world: {} as never, away: null });

const delta = (rev: number, ack = 0): ServerMsg => ({
  t: 'delta', serverNow: 0, rev, ack, delta: { stars: {}, links: {}, structures: {}, players: {}, meta: null },
});

let visible: () => void;
let reloads: number;
let env: NetEnv;

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.all = [];
  reloads = 0;
  env = {
    WebSocket: FakeSocket as never,
    local: memory(),
    session: memory(),
    reload: () => void reloads++,
    onVisible: (cb) => ((visible = cb), () => {}),
    now: () => 0,
  };
});
afterEach(() => vi.useRealTimers());

function start() {
  const pending: number[][] = [];
  const seen: string[] = [];
  const net = connect({
    url: 'ws://x/ws', code: 'ABC', name: 'Ada', env,
    onMsg: (m) => void seen.push(m.t === 'delta' ? `delta ${m.rev}` : m.t), onStatus: () => {}, onPending: (p) => void pending.push([...p.keys()]),
  });
  const socket = () => FakeSocket.all.at(-1)!;
  return { net, socket, pending, seen };
}

describe('connect', () => {
  it('says hello with the stored token and remembers the one it is given', () => {
    env.local.setItem('loom.token.ABC', 'old');
    const { socket } = start();
    socket().open();
    expect(socket().sent[0]).toEqual({ t: 'hello', v: 2, code: 'ABC', token: 'old', name: 'Ada' });
    socket().receive(welcome(0));
    expect(env.local.getItem('loom.token.ABC')).toBe('tok');
  });

  it('resends only unacknowledged actions after a reconnect and keeps numbering', () => {
    const { net, socket, pending } = start();
    socket().open();
    socket().receive(welcome(0));
    for (const link of [0, 1, 2]) net.act({ t: 'unravel', link }, 4);
    socket().receive(delta(1, 1));
    expect(pending.at(-1)).toEqual([2, 3]);
    socket().drop();
    vi.advanceTimersByTime(500);
    socket().open();
    socket().receive(welcome(2));
    expect(socket().actions()).toEqual([{ t: 'action', seq: 3, run: 4, action: { t: 'unravel', link: 2 } }]);
    expect(net.act({ t: 'click', star: 0 }, 4)).toBe(4);
  });

  it('does not queue clicks made while disconnected', () => {
    const { net, socket } = start();
    socket().open();
    socket().receive(welcome(0));
    socket().drop();
    net.act({ t: 'click', star: 1 }, 0);
    vi.advanceTimersByTime(500);
    socket().open();
    socket().receive(welcome(0));
    expect(socket().actions()).toEqual([]);
  });

  it('asks once for the whole world after missing a revision', () => {
    const { socket, seen } = start();
    socket().open();
    socket().receive(welcome(0));
    for (const rev of [1, 3, 4, 5]) socket().receive(delta(rev));
    expect(socket().sent.filter((m) => m.t === 'resync')).toHaveLength(1);
    socket().receive({ t: 'world', serverNow: 0, rev: 5, ack: 0, world: {} as never });
    socket().receive(delta(6));
    expect(seen).toEqual(['welcome', 'delta 1', 'world', 'delta 6']);
  });

  it('asks again when the whole world never comes', () => {
    let time = 0;
    env.now = () => time;
    const { socket } = start();
    socket().open();
    socket().receive(welcome(0));
    socket().receive(delta(3));
    time = 1500;
    socket().receive(delta(4));
    time = 2500;
    socket().receive(delta(5));
    expect(socket().sent.filter((m) => m.t === 'resync')).toHaveLength(2);
  });

  it('numbers above what the server already processed', () => {
    const { net, socket } = start();
    socket().open();
    socket().receive(welcome(40));
    expect(net.act({ t: 'prestige' }, 0)).toBe(41);
  });

  it('forgets a rejected action', () => {
    const { net, socket, pending } = start();
    socket().open();
    socket().receive(welcome(0));
    net.act({ t: 'click', star: 3 }, 0);
    socket().receive({ t: 'reject', seq: 1, error: 'too_far' });
    expect(pending.at(-1)).toEqual([]);
  });

  it('backs off 0.5, 1, 2, 4, 8 and then 8 seconds', () => {
    const { socket } = start();
    for (const delay of [500, 1000, 2000, 4000, 8000, 8000]) {
      const count = FakeSocket.all.length;
      socket().drop();
      vi.advanceTimersByTime(delay - 1);
      expect(FakeSocket.all).toHaveLength(count);
      vi.advanceTimersByTime(1);
      expect(FakeSocket.all).toHaveLength(count + 1);
    }
  });

  it('reconnects at once when the page becomes visible', () => {
    const { socket } = start();
    socket().drop();
    visible();
    expect(FakeSocket.all).toHaveLength(2);
    vi.advanceTimersByTime(10_000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('reloads for a new protocol version only once', () => {
    for (let i = 0; i < 2; i++) {
      const { socket } = start();
      socket().open();
      socket().receive({ t: 'error', code: 'version' });
    }
    expect(reloads).toBe(1);
  });

  it('stops retrying when the room is gone or full', () => {
    const { socket } = start();
    socket().open();
    socket().receive({ t: 'error', code: 'not_found' });
    socket().drop();
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
  });
});
