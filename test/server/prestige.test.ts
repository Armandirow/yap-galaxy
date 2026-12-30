import { afterEach, describe, expect, it } from 'vitest';
import { id, world } from '../shared/fixture.ts';
import { client, startTestServer, type TestClient, type TestServer } from './helpers.ts';

let server: TestServer;
const clients: TestClient[] = [];

afterEach(async () => {
  for (const c of clients.splice(0)) await c.close();
  await server.close();
});

describe('rebirth over the wire', () => {
  it('sends everyone the new sky and drops clicks meant for the old one', async () => {
    server = await startTestServer({
      newRoom: () => world({ starlight: 0, runUnlocked: 60, connected: [], players: {} }),
    });
    const code = await server.createRoom();
    const [ada, bo] = [await client(server, code, 'Ada'), await client(server, code, 'Bo')];
    clients.push(ada, bo);

    ada.act({ t: 'prestige' });
    for (const c of [ada, bo]) {
      const { world: reborn } = await c.next('world');
      expect(reborn).toMatchObject({ prestiges: 1, stellar: 1, runUnlocked: 0 });
    }
    bo.act({ t: 'click', star: id(-1, 0) }, 0);
    expect((await bo.next('reject')).error).toBe('stale');
  });
});
