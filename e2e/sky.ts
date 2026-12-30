import { join } from 'node:path';
import { openDb } from '../src/server/db.ts';
import { newRoomCode } from '../src/server/identity.ts';
import { createWorld } from '../src/shared/sim.ts';
import type { World } from '../src/shared/types.ts';

/** Writes a sky straight into the running server's database, so a test can start late in a game. */
export function seedSky(change: (world: World) => void, dbDir = process.env.E2E_DB_DIR!): string {
  const code = newRoomCode();
  const world = createWorld(1, Date.now(), 'Team E2E');
  change(world);
  const db = openDb(join(dbDir, 'loom.db'), Date.now);
  db.save(code, world, 'null');
  db.close();
  return code;
}

export const veteran = (world: World): void => {
  world.runUnlocked = 60;
  world.best = { unlocked: 60, largest: 3, players: 2 };
};
