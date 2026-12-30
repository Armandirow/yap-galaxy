import { once } from 'node:events';
import WebSocket from 'ws';
import { createServer } from '../../src/server/server.ts';
import { PROTOCOL_VERSION, type ClientMsg, type ServerMsg } from '../../src/shared/protocol.ts';
import type { Action } from '../../src/shared/types.ts';
import type { World } from '../../src/shared/types.ts';

export type Msg<T extends ServerMsg['t']> = Extract<ServerMsg, { t: T }>;
export type TestServer = Awaited<ReturnType<typeof startTestServer>>;
export type TestClient = ReturnType<typeof wrap>;

export async function startTestServer(opts: {
  newRoom?: (now: number) => World; dbPath?: string; allowedOrigins?: string[]; staticDir?: string; start?: number; helloMs?: number;
} = {}) {
  let time = opts.start ?? 0;
  const clock = { now: () => time, step: (ms: number) => void (time += ms) };
  const server = await createServer({ ...opts, port: 0, now: clock.now, tickMs: 0 });
  const createRoom = async (): Promise<string> => {
    const res = await fetch(`http://127.0.0.1:${server.port}/api/rooms`, { method: 'POST' });
    return ((await res.json()) as { code: string }).code;
  };
  return { ...server, clock, createRoom };
}

function wrap(ws: WebSocket) {
  const queue: ServerMsg[] = [];
  let wake: () => void = () => {};
  ws.on('message', (data) => {
    queue.push(JSON.parse(String(data)) as ServerMsg);
    wake();
  });
  ws.on('error', () => {});

  async function next<T extends ServerMsg['t']>(type: T): Promise<Msg<T>> {
    const deadline = Date.now() + 2000;
    for (;;) {
      const index = queue.findIndex((m) => m.t === type);
      if (index >= 0) return queue.splice(index, 1)[0] as Msg<T>;
      if (Date.now() > deadline) throw new Error(`no ${type} message; queued: ${queue.map((m) => m.t).join()}`);
      await new Promise<void>((resolve) => {
        wake = resolve;
        setTimeout(resolve, 100);
      });
    }
  }
  const send = (msg: ClientMsg) => ws.send(JSON.stringify(msg));
  let seq = 0;
  const act = (action: Action, run = 0, as = ++seq) => send({ t: 'action', seq: as, run, action });

  return {
    ws,
    next,
    send,
    act,
    queued: (type: ServerMsg['t']) => queue.filter((m) => m.t === type),
    /** Resolves once the server has handled everything sent before it. */
    async barrier() {
      ws.send('barrier');
      await next('error');
    },
    async close() {
      if (ws.readyState === WebSocket.CLOSED) return;
      const closed = once(ws, 'close');
      ws.close();
      await closed;
      await sleep(30);
    },
  };
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function client(server: { port: number }, code: string, name: string, token: string | null = null) {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
  const wrapped = wrap(ws);
  await once(ws, 'open');
  wrapped.send({ t: 'hello', v: PROTOCOL_VERSION, code, token, name });
  return wrapped;
}
