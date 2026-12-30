import { once } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { RoomState } from '../../src/shared/types.ts';
import { fixture, star } from '../shared/fixture.ts';
import { client, sleep, startTestServer, type TestServer } from './helpers.ts';

const newRoom = (now: number): RoomState =>
  fixture(
    [star(0, 500, 500), star(1, 700, 500), star(2, 600, 600), star(3, 600, 400), star(4, 600, 800, false)],
    { players: {}, connected: [], simAt: now },
  );

let server: TestServer;
afterEach(async () => server?.close());

async function room(opts: Parameters<typeof startTestServer>[0] = { newRoom }) {
  server = await startTestServer(opts);
  return server.createRoom();
}
async function enter(code: string, name: string, token: string | null = null) {
  const c = await client(server, code, name, token);
  return { c, welcome: await c.next('welcome') };
}

describe('rooms', () => {
  it('hands out ten-character base32 codes', async () => {
    expect(await room()).toMatch(/^[A-Z2-7]{10}$/);
  });

  it('shows both players the same sky and each other', async () => {
    const code = await room({});
    const a = await enter(code, 'Ada');
    const b = await enter(code, '  Bo  ');
    server.tick();
    const [sa, sb] = [await a.c.next('snapshot'), await b.c.next('snapshot')];
    expect(sa.state.starlight).toBe(sb.state.starlight);
    expect(sa.state.connected).toEqual([a.welcome.playerId, b.welcome.playerId]);
    expect(Object.values(sa.state.players).map((p) => p.name)).toEqual(['Ada', 'Bo']);
    expect(sa.state.stars).toHaveLength(24);
  });

  it('shows one player what another lit', async () => {
    const code = await room();
    const a = await enter(code, 'Ada');
    const b = await enter(code, 'Bo');
    a.c.send({ t: 'action', seq: 1, action: { t: 'light', star: 4 } });
    expect((await b.c.next('events')).events).toBeDefined();
    await a.c.barrier();
    server.tick();
    const snap = await b.c.next('snapshot');
    expect(snap.state.stars[4]!.lit).toBe(true);
    expect((await a.c.next('snapshot')).ack).toBe(1);
  });

  it('refuses the second of two simultaneous crossing links', async () => {
    const code = await room();
    const a = await enter(code, 'Ada');
    const b = await enter(code, 'Bo');
    a.c.send({ t: 'action', seq: 1, action: { t: 'link', a: 0, b: 1 } });
    b.c.send({ t: 'action', seq: 1, action: { t: 'link', a: 2, b: 3 } });
    await a.c.barrier();
    await b.c.barrier();
    server.tick();
    const snap = await a.c.next('snapshot');
    expect(snap.state.links).toHaveLength(1);
    const rejects = [...a.c.queued('reject'), ...b.c.queued('reject')];
    expect(rejects).toMatchObject([{ error: 'crosses', seq: 1 }]);
  });

  it('applies a resent action once', async () => {
    const code = await room();
    const first = await enter(code, 'Ada');
    first.c.send({ t: 'action', seq: 7, action: { t: 'harvest', star: 0 } });
    await first.c.barrier();
    await first.c.close();
    const again = await enter(code, 'Ada', first.welcome.token);
    expect(again.welcome.playerId).toBe(first.welcome.playerId);
    expect(again.welcome.lastSeq).toBe(7);
    again.c.send({ t: 'action', seq: 7, action: { t: 'harvest', star: 0 } });
    await again.c.barrier();
    server.tick();
    expect((await again.c.next('snapshot')).state.starlight).toBe(1001);
  });

  it('counts two tabs as one player until both close', async () => {
    const code = await room();
    const first = await enter(code, 'Ada');
    const second = await enter(code, 'Ada', first.welcome.token);
    expect(second.welcome.playerId).toBe(first.welcome.playerId);
    await first.c.close();
    server.clock.step(2000);
    server.tick();
    expect((await second.c.next('snapshot')).state.connected).toEqual([first.welcome.playerId]);
  });

  it('turns away a seventh player', async () => {
    const code = await room();
    for (let i = 0; i < 6; i++) await enter(code, `p${i}`);
    const seventh = await client(server, code, 'late');
    expect((await seventh.next('error')).code).toBe('full');
  });

  it('reports an unknown code and an old protocol', async () => {
    await room();
    const lost = await client(server, 'AAAAAAAAAA', 'Ada');
    expect((await lost.next('error')).code).toBe('not_found');
    const old = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    await once(old, 'open');
    old.send(JSON.stringify({ t: 'hello', v: 0, code: 'AAAAAAAAAA', token: null, name: 'x' }));
    const [data] = await once(old, 'message');
    expect(JSON.parse(String(data))).toEqual({ t: 'error', code: 'version' });
    old.close();
  });

  it('survives junk and oversized messages', async () => {
    const code = await room();
    const a = await enter(code, 'Ada');
    for (const junk of ['not json', '{"t":"nope"}', 'null', '{"t":"action","seq":1,"action":{"t":"light","star":-1}}']) {
      a.c.ws.send(junk);
      expect((await a.c.next('error')).code).toBe('bad_message');
    }
    a.c.ws.send('x'.repeat(5000));
    await once(a.c.ws, 'close');
    expect((await enter(code, 'Bo')).welcome.code).toBe(code);
  });

  it('refuses a foreign origin and accepts its own or a listed one', async () => {
    await room({ newRoom, allowedOrigins: ['http://listed.example'] });
    const attempt = (origin: string) =>
      new Promise<string>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, { origin });
        ws.on('open', () => (ws.close(), resolve('open')));
        ws.on('error', () => resolve('refused'));
      });
    expect(await attempt('http://evil.example')).toBe('refused');
    expect(await attempt(`http://127.0.0.1:${server.port}`)).toBe('open');
    expect(await attempt('http://listed.example')).toBe('open');
  });

  it('credits only a burst of twelve harvests at once', async () => {
    const code = await room();
    const a = await enter(code, 'Ada');
    for (let seq = 1; seq <= 20; seq++) a.c.send({ t: 'action', seq, action: { t: 'harvest', star: 0 } });
    await a.c.barrier();
    server.tick();
    const snap = await a.c.next('snapshot');
    expect(snap.state.starlight).toBe(1012);
    expect(snap.ack).toBe(20);
    expect(a.c.queued('reject')).toHaveLength(0);
  });

  it('relays presence to others only and clears a ghost line on close', async () => {
    const code = await room();
    const a = await enter(code, 'Ada');
    const b = await enter(code, 'Bo');
    a.c.send({ t: 'presence', x: 10, y: 20, drag: 0 });
    a.c.send({ t: 'emote', emote: 2 });
    a.c.send({ t: 'ping', star: 1 });
    expect(await b.c.next('presence')).toMatchObject({ playerId: a.welcome.playerId, x: 10, y: 20, drag: 0 });
    expect((await b.c.next('emote')).emote).toBe(2);
    expect((await b.c.next('ping')).star).toBe(1);
    await a.c.barrier();
    await sleep(20);
    expect(a.c.queued('presence')).toHaveLength(0);
    await a.c.close();
    expect(await b.c.next('presence')).toMatchObject({ drag: null });
  });

  it('sends a snapshot at most once per tick and at least every two seconds', async () => {
    const code = await room();
    const a = await enter(code, 'Ada');
    server.tick();
    await a.c.next('snapshot');
    server.tick();
    server.clock.step(1999);
    server.tick();
    await a.c.barrier();
    expect(a.c.queued('snapshot')).toHaveLength(0);
    server.clock.step(1);
    server.tick();
    expect((await a.c.next('snapshot')).serverNow).toBe(2000);
  });
});
