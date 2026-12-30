import { afterEach, describe, expect, it } from 'vitest';
import { boardRow } from '../../src/shared/board.ts';
import { world } from '../shared/fixture.ts';
import { client, startTestServer, type TestClient, type TestServer } from './helpers.ts';

let server: TestServer;
const clients: TestClient[] = [];

const sky = (unlocked: number, name: string) => world({
  teamName: name, runUnlocked: unlocked, best: { unlocked, largest: 3, players: 2 }, connected: [], players: {},
});

const board = async (query = '') => {
  const res = await fetch(`http://127.0.0.1:${server.port}/api/board${query}`);
  return { body: await res.text(), status: res.status };
};

describe('scoreboard', () => {
  afterEach(async () => {
    for (const c of clients.splice(0)) await c.close();
    await server.close();
  });

  it('lists teams by their best run, without room codes', async () => {
    const skies = [sky(20, '<script>x</script>'), sky(9, 'Too small'), sky(80, 'Big')];
    server = await startTestServer({ newRoom: () => skies.shift()! });
    const codes = [await server.createRoom(), await server.createRoom(), await server.createRoom()];

    const { body, status } = await board(`?code=${codes[0]}`);
    expect(status).toBe(200);
    for (const code of codes) expect(body).not.toContain(code);
    const rows = JSON.parse(body) as { team: string; you: boolean; best: { unlocked: number } }[];
    expect(rows.map((r) => [r.team, r.best.unlocked, r.you])).toEqual([['Big', 80, false], ['<script>x</script>', 20, true]]);
  });

  it('shows a new name as soon as it is given', async () => {
    server = await startTestServer({ newRoom: () => sky(30, 'Before') });
    const code = await server.createRoom();
    const ada = await client(server, code, 'Ada');
    clients.push(ada);
    ada.act({ t: 'name', name: 'After' });
    await ada.barrier();
    expect((await board()).body).toContain('"team":"After"');
  });
});

describe('a scoreboard row', () => {
  it('leaves out a sky nobody has worked on', () => {
    expect(boardRow(world())).toBeNull();
  });
});
