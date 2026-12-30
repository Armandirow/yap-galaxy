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
  ({ t: 'welcome', playerId: 'p', token: 'tok', code: 'ABC', serverNow: 0, lastSeq, state: {} as never, away: null });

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
  const net = connect({
    url: 'ws://x/ws', code: 'ABC', name: 'Ada', env,
    onMsg: () => {}, onStatus: () => {}, onPending: (p) => void pending.push([...p.keys()]),
  });
  const socket = () => FakeSocket.all.at(-1)!;
  return { net, socket, pending };
}

describe('connect', () => {
  it('says hello with the stored token and remembers the one it is given', () => {
    env.local.setItem('loom.token.ABC', 'old');
    const { socket } = start();
    socket().open();
    expect(socket().sent[0]).toEqual({ t: 'hello', v: 1, code: 'ABC', token: 'old', name: 'Ada' });
    socket().receive(welcome(0));
    expect(env.local.getItem('loom.token.ABC')).toBe('tok');
  });

  it('resends only unacknowledged actions after a reconnect and keeps numbering', () => {
    const { net, socket, pending } = start();
    socket().open();
    socket().receive(welcome(0));
    for (const star of [0, 1, 2]) net.act({ t: 'harvest', star });
    socket().receive({ t: 'snapshot', serverNow: 0, ack: 1, state: {} as never });
    expect(pending.at(-1)).toEqual([2, 3]);
    socket().drop();
    vi.advanceTimersByTime(500);
    socket().open();
    socket().receive(welcome(2));
    expect(socket().actions()).toEqual([{ t: 'action', seq: 3, action: { t: 'harvest', star: 2 } }]);
    expect(net.act({ t: 'harvest', star: 0 })).toBe(4);
  });

  it('numbers above what the server already processed', () => {
    const { net, socket } = start();
    socket().open();
    socket().receive(welcome(40));
    expect(net.act({ t: 'collapse' })).toBe(41);
  });

  it('forgets a rejected action', () => {
    const { net, socket, pending } = start();
    socket().open();
    socket().receive(welcome(0));
    net.act({ t: 'light', star: 3 });
    socket().receive({ t: 'reject', seq: 1, error: 'poor' });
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
