import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { production } from '../../src/shared/economy.ts';
import type { World } from '../../src/shared/types.ts';
import { addStructure, id, world } from '../shared/fixture.ts';
import { client, startTestServer, type TestServer } from './helpers.ts';

const HOUR = 3_600_000;
const newRoom = (now: number): World => {
  const w = world({ players: {}, connected: [], simAt: now });
  addStructure(w, [id(0, 0), id(1, 0), id(0, 1)]);
  return w;
};

let dir: string;
let dbPath: string;
let servers: TestServer[] = [];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'loom-db-'));
  dbPath = join(dir, 'loom.db');
});
afterEach(async () => {
  for (const server of servers.reverse()) await server.close().catch(() => {});
  servers = [];
  rmSync(dir, { recursive: true, force: true });
});

async function start(at = 0) {
  const server = await startTestServer({ newRoom, dbPath, start: at });
  servers.push(server);
  return server;
}
async function enter(server: TestServer, code: string, name: string, token: string | null = null) {
  const c = await client(server, code, name, token);
  return { c, welcome: await c.next('welcome') };
}
const query = (sql: string) => {
  const db = new DatabaseSync(dbPath);
  try {
    return db.prepare(sql).all() as Record<string, unknown>[];
  } finally {
    db.close();
  }
};
const unlocked = (w: World) => Object.values(w.stars).filter((s) => s.u === 1).length;

describe('persistence', () => {
  it('keeps the world and who a player is across a restart', async () => {
    const first = await start();
    const code = await first.createRoom();
    const a = await enter(first, code, 'Ada');
    a.c.act({ t: 'name', name: 'Weavers' });
    await a.c.barrier();
    await first.close();

    const second = await start();
    const back = await enter(second, code, 'Ada', a.welcome.token);
    expect(back.welcome.playerId).toBe(a.welcome.playerId);
    expect(back.welcome.world.teamName).toBe('Weavers');
    expect(back.welcome.lastSeq).toBe(1);
    expect(back.welcome.world.connected).toEqual([a.welcome.playerId]);
    expect(Object.keys(back.welcome.world.structures)).toHaveLength(1);
  });

  it('stores only the hash of a token', async () => {
    const server = await start();
    const code = await server.createRoom();
    const { welcome } = await enter(server, code, 'Ada');
    const rows = query('SELECT * FROM players');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.token_hash).toMatch(/^[0-9a-f]{64}$/);
    await server.close();
    const dump = JSON.stringify([query('SELECT * FROM players'), query('SELECT * FROM rooms')]);
    expect(dump).not.toContain(welcome.token);
  });

  it.each([[2, 2], [20, 8]])('pays half for %i hours away, for at most %i of them', async (gone, paid) => {
    const first = await start();
    const code = await first.createRoom();
    const a = await enter(first, code, 'Ada');
    await a.c.close();
    await first.close();

    const second = await start(gone * HOUR);
    const back = await enter(second, code, 'Ada', a.welcome.token);
    const rate = production(back.welcome.world);
    expect(back.welcome.away!.amount).toBeCloseTo((rate * paid * HOUR) / 2000);
    expect(back.welcome.away!.ms).toBe(gone * HOUR);
    expect(back.welcome.away!.unlocked).toBe(unlocked(back.welcome.world) - 3);
    expect(back.welcome.away!.unlocked).toBeGreaterThan(0);
  });

  it('earns the gap once after a crash', async () => {
    const first = await start();
    const code = await first.createRoom();
    const a = await enter(first, code, 'Ada');
    first.clock.step(5000);
    first.tick();
    await a.c.barrier();

    // A second server on the same file stands in for a restart after a crash.
    const second = await start(HOUR + 5000);
    const back = await enter(second, code, 'Ada', a.welcome.token);
    const rate = production(back.welcome.world);
    expect(back.welcome.away!.amount).toBeCloseTo((rate * HOUR) / 2000);
    expect(back.welcome.world.starlight).toBeCloseTo(1000 + rate * 5 + (rate * HOUR) / 2000);
    await back.c.close();
    const again = await enter(second, code, 'Ada', a.welcome.token);
    expect(again.welcome.away).toBeNull();
    expect(again.welcome.world.starlight).toBeCloseTo(back.welcome.world.starlight);
  });

  it.each([
    ['unreadable', "UPDATE rooms SET state_json = '{oops'"],
    ['from another version', 'UPDATE rooms SET schema_version = 9'],
  ])('leaves a row that is %s untouched', async (_, damage) => {
    const first = await start();
    const code = await first.createRoom();
    await first.close();
    const db = new DatabaseSync(dbPath);
    db.exec(damage);
    db.close();
    const before = query('SELECT * FROM rooms');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    const second = await start();
    const c = await client(second, code, 'Ada');
    expect((await c.next('error')).code).toBe('not_found');
    expect(log).toHaveBeenCalled();
    await second.close();
    expect(query('SELECT * FROM rooms')).toEqual(before);
    log.mockRestore();
  });
});
