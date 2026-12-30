import { once } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { clicksNeeded } from '../../src/shared/map.ts';
import { applyDelta } from '../../src/shared/protocol.ts';
import { apply } from '../../src/shared/sim.ts';
import type { World } from '../../src/shared/types.ts';
import { addLink, at, id, unlock, world } from '../shared/fixture.ts';
import { client, sleep, startTestServer, type TestClient, type TestServer } from './helpers.ts';

const [A, B, C] = [id(0, 0), id(1, 0), id(0, 1)];
const LOCKED = id(-1, 0);

const newRoom = (now: number): World => {
  const w = world({ players: {}, connected: [], simAt: now });
  unlock(w, A, B, C);
  return w;
};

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
/** The server's own copy of the world. */
async function truth(c: TestClient): Promise<World> {
  server.clock.step(1000);
  c.send({ t: 'resync' });
  return (await c.next('world')).world;
}

describe('rooms', () => {
  it('hands out ten-character base32 codes and an unrelated team name', async () => {
    const code = await room({});
    expect(code).toMatch(/^[A-Z2-7]{10}$/);
    const { welcome } = await enter(code, 'Ada');
    expect(welcome.world.teamName).toMatch(/^Team [A-Z2-7]{4}$/);
    expect(code).not.toContain(welcome.world.teamName.slice(5));
    expect(welcome.rev).toBe(0);
  });

  it('keeps two players converged through clicks, a link and an unlock', async () => {
    const code = await room();
    const a = await enter(code, 'Ada');
    const b = await enter(code, 'Bo');
    const copies = [a, b].map(({ welcome }) => welcome.world);
    let rev = b.welcome.rev;
    const drain = async () => {
      await a.c.barrier();
      await b.c.barrier();
      server.tick();
      for (const [i, { c }] of [a, b].entries()) applyDelta(copies[i]!, (await c.next('delta')).delta);
      rev++;
    };
    await drain();
    a.c.act({ t: 'link', a: A, b: B });
    await drain();
    const needed = clicksNeeded(at(copies[0]!, -1, 0));
    for (let i = 0; i < needed; i++) b.c.act({ t: 'click', star: LOCKED });
    await drain();
    b.c.send({ t: 'resync' });
    const whole = await b.c.next('world');
    expect(whole.rev).toBe(rev);
    expect(whole.world.stars[LOCKED]!.u).toBe(1);
    expect(Object.values(whole.world.links)).toHaveLength(1);
    expect(copies[0]).toEqual(whole.world);
    expect(copies[1]).toEqual(whole.world);
    expect(a.c.queued('reject')).toHaveLength(0);
  });

  it('removes what is gone through the delta', async () => {
    const code = await room();
    const a = await enter(code, 'Ada');
    a.c.act({ t: 'link', a: A, b: B });
    await a.c.barrier();
    server.tick();
    await a.c.next('delta');
    const copy = await truth(a.c);
    a.c.act({ t: 'unravel', link: Number(Object.keys(copy.links)[0]) });
    await a.c.barrier();
    server.tick();
    applyDelta(copy, (await a.c.next('delta')).delta);
    expect(copy.links).toEqual({});
  });

  it('sends a small delta and applies a click fast in a very explored sky', async () => {
    let big!: World;
    const code = await room({
      newRoom: (now) => {
        big = newRoom(now);
        for (let n = 0; n < 5000; n++) unlock(big, id(10 + (n % 100), 10 + Math.floor(n / 100)));
        for (let n = 0; n < 2000; n++) addLink(big, id(10 + (n % 40) * 2, 10 + Math.floor(n / 40)), id(11 + (n % 40) * 2, 10 + Math.floor(n / 40)));
        return big;
      },
    });
    const a = await enter(code, 'Ada');
    a.c.act({ t: 'click', star: LOCKED });
    await a.c.barrier();
    server.tick();
    await a.c.next('delta');
    a.c.act({ t: 'click', star: LOCKED });
    await a.c.barrier();
    server.tick();
    const msg = await a.c.next('delta');
    expect(msg.delta.stars[LOCKED]).toBeDefined();
    expect(JSON.stringify(msg).length).toBeLessThan(500);
    const started = performance.now();
    const result = apply(big, { t: 'click', star: LOCKED }, { playerId: a.welcome.playerId, now: big.simAt });
    expect(performance.now() - started).toBeLessThan(5);
    expect(result.ok).toBe(true);
  });

  it('drops an action from an earlier run', async () => {
    const code = await room({ newRoom: (now) => ({ ...newRoom(now), prestiges: 1 }) });
    const a = await enter(code, 'Ada');
    a.c.act({ t: 'click', star: LOCKED }, 0);
    expect((await a.c.next('reject')).error).toBe('stale');
    expect((await truth(a.c)).stars[LOCKED]).toBeUndefined();
    a.c.act({ t: 'click', star: LOCKED }, 1);
    await a.c.barrier();
    expect((await truth(a.c)).stars[LOCKED]).toBeDefined();
  });

  it('applies a resent action once', async () => {
    const code = await room();
    const first = await enter(code, 'Ada');
    first.c.act({ t: 'click', star: LOCKED }, 0, 7);
    await first.c.barrier();
    await first.c.close();
    const again = await enter(code, 'Ada', first.welcome.token);
    expect(again.welcome.playerId).toBe(first.welcome.playerId);
    expect(again.welcome.lastSeq).toBe(7);
    again.c.act({ t: 'click', star: LOCKED }, 0, 7);
    await again.c.barrier();
    expect((await truth(again.c)).stars[LOCKED]!.p).toBe(1_000_000);
  });

  it('counts only a burst of fifteen clicks at once, silently', async () => {
    const code = await room({
      newRoom: (now) => {
        const w = newRoom(now);
        addLink(w, A, B);
        return w;
      },
    });
    const a = await enter(code, 'Ada');
    for (let i = 0; i < 30; i++) a.c.act({ t: 'click', star: A });
    await a.c.barrier();
    server.tick();
    const msg = await a.c.next('delta');
    expect(msg.ack).toBe(30);
    expect(a.c.queued('reject')).toHaveLength(0);
    const w = await truth(a.c);
    expect((w.starlight - 1000) / at(w, 0, 0).mag).toBe(15);
  });

  it('counts two tabs as one player until both close', async () => {
    const code = await room();
    const first = await enter(code, 'Ada');
    const second = await enter(code, 'Ada', first.welcome.token);
    expect(second.welcome.playerId).toBe(first.welcome.playerId);
    await first.c.close();
    expect((await truth(second.c)).connected).toEqual([first.welcome.playerId]);
  });

  it('turns away a seventh player', async () => {
    const code = await room();
    for (let i = 0; i < 6; i++) await enter(code, `p${i}`);
    const seventh = await client(server, code, 'late');
    expect((await seventh.next('error')).code).toBe('full');
  });

  it('reports an unknown code and a version one client', async () => {
    await room();
    const lost = await client(server, 'AAAAAAAAAA', 'Ada');
    expect((await lost.next('error')).code).toBe('not_found');
    const old = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    await once(old, 'open');
    old.send(JSON.stringify({ t: 'hello', v: 1, code: 'AAAAAAAAAA', token: null, name: 'x' }));
    const [data] = await once(old, 'message');
    expect(JSON.parse(String(data))).toEqual({ t: 'error', code: 'version' });
    old.close();
  });

  it('survives junk and oversized messages', async () => {
    const code = await room();
    const a = await enter(code, 'Ada');
    for (const junk of ['not json', '{"t":"nope"}', 'null', '{"t":"action","seq":1,"run":0,"action":{"t":"click","star":-1}}']) {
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

  it('relays presence to others only and clears a ghost line on close', async () => {
    const code = await room();
    const a = await enter(code, 'Ada');
    const b = await enter(code, 'Bo');
    a.c.send({ t: 'presence', x: 10, y: 20, drag: A });
    a.c.send({ t: 'emote', emote: 2 });
    a.c.send({ t: 'ping', star: -0 + 3.0e12 });
    a.c.send({ t: 'ping', star: B });
    expect(await b.c.next('presence')).toMatchObject({ playerId: a.welcome.playerId, x: 10, y: 20, drag: A });
    expect((await b.c.next('emote')).emote).toBe(2);
    expect((await b.c.next('ping')).star).toBe(B);
    await a.c.barrier();
    await sleep(20);
    expect(a.c.queued('presence')).toHaveLength(0);
    expect(b.c.queued('ping')).toHaveLength(0);
    await a.c.close();
    expect(await b.c.next('presence')).toMatchObject({ drag: null });
  });

  it('sends a delta only when something changed, and a heartbeat every two seconds', async () => {
    const code = await room();
    const a = await enter(code, 'Ada');
    server.tick();
    const first = await a.c.next('delta');
    expect(first.rev).toBe(1);
    server.clock.step(1999);
    server.tick();
    await a.c.barrier();
    expect(a.c.queued('delta')).toHaveLength(0);
    server.clock.step(1);
    server.tick();
    const beat = await a.c.next('delta');
    expect([beat.rev, beat.serverNow]).toEqual([2, 2000]);
    expect(beat.delta.meta).toEqual({ starlight: 1000, simAt: 2000 });
  });

  it('answers a resync at most once a second', async () => {
    const code = await room();
    const a = await enter(code, 'Ada');
    a.c.send({ t: 'resync' });
    a.c.send({ t: 'resync' });
    await a.c.next('world');
    await a.c.barrier();
    expect(a.c.queued('world')).toHaveLength(0);
  });
});
