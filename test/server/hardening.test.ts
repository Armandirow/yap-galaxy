import { once } from 'node:events';
import { connect } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { dashedLine } from '../../src/client/scene/linksLayer.ts';
import { id } from '../shared/fixture.ts';
import { client, sleep, startTestServer, type TestClient, type TestServer } from './helpers.ts';

let server: TestServer;
const clients: TestClient[] = [];

describe('a hostile neighbour on the network', () => {
  afterEach(async () => {
    for (const c of clients.splice(0)) await c.close();
    await server.close();
  });

  it.each(['//', '/\\', 'http://[', '/%'])('survives a request for %s', async (path) => {
    server = await startTestServer();
    const socket = connect(server.port, '127.0.0.1');
    socket.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
    socket.resume();
    await once(socket, 'close');
    expect((await fetch(`http://127.0.0.1:${server.port}/api/board`)).status).toBe(200);
  });

  it('cannot send teammates a cursor outside the sky, or a line from a locked star', async () => {
    server = await startTestServer();
    const code = await server.createRoom();
    const [ada, bo] = [await client(server, code, 'Ada'), await client(server, code, 'Bo')];
    clients.push(ada, bo);

    ada.send({ t: 'presence', x: 1e300, y: 0, drag: id(0, 0) });
    expect((await ada.next('error')).code).toBe('bad_message');
    ada.send({ t: 'presence', x: 10, y: 10, drag: id(9, 9) });
    expect((await bo.next('presence')).drag).toBeNull();
    ada.send({ t: 'presence', x: 10, y: 10, drag: id(0, 0) });
    expect((await bo.next('presence')).drag).toBe(id(0, 0));
  });

  it('is dropped when it connects and never says hello', async () => {
    server = await startTestServer({ helloMs: 50 });
    const silent = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    await once(silent, 'open');
    await once(silent, 'close');
  });

  it('cannot hold more than a few sockets open from one address', async () => {
    server = await startTestServer();
    const sockets: WebSocket[] = [];
    let refused = 0;
    for (let i = 0; i < 40; i++) {
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
      ws.on('error', () => {});
      ws.on('close', () => refused++);
      await once(ws, 'open');
      sockets.push(ws);
    }
    await sleep(100);
    expect(refused).toBe(40 - 24);
    for (const ws of sockets) ws.terminate();
  });
});

describe('a line to a far point', () => {
  it('is drawn without a dash for every step of the way', () => {
    let calls = 0;
    const g = { moveTo: () => (calls++, g), lineTo: () => g, stroke: () => g };
    dashedLine(g as never, { x: 0, y: 0 }, { x: 1e300, y: 0 }, [3, 8], 1, { width: 1, color: 0 });
    expect(calls).toBeLessThan(1000);
  });
});
