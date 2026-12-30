// A large sky for checking performance: DB_PATH=/tmp/big.db node scripts/seed-big-sky.ts
// then start the server on that database and open /r/PERFSKYAAA.
import { openDb } from '../src/server/db.ts';
import { starId } from '../src/shared/map.ts';
import { createWorld } from '../src/shared/sim.ts';

const path = process.env.DB_PATH;
if (!path) throw new Error('set DB_PATH to a scratch database');

const world = createWorld(1, Date.now(), 'Team PERF');
const open = (i: number, j: number) => {
  world.stars[starId(i, j)] = { p: 1, f: 0, u: 1 };
  return starId(i, j);
};
for (let i = -40; i < 40; i++) {
  for (let j = -40; j < 40; j++) if (i * i + j * j < 1600) open(i, j);
}
// Triangles every third cell, each with a click generator.
for (let i = -36; i < 36; i += 3) {
  for (let j = -36; j < 36; j += 3) {
    const stars = [open(i, j), open(i + 1, j), open(i, j + 1)];
    const links = stars.map((a, k) => {
      const b = stars[(k + 1) % 3]!;
      const link = { id: world.nextId++, a: Math.min(a, b), b: Math.max(a, b), by: 'seed', paid: 0 };
      world.links[link.id] = link;
      return link.id;
    });
    const id = world.nextId++;
    world.structures[id] = {
      id, stars, links, weavers: 1, target: null, buildings: [{ kind: 'pulsar', level: 3, spent: 0 }],
    };
  }
}
world.runUnlocked = Object.keys(world.stars).length;

const db = openDb(path, Date.now);
db.save('PERFSKYAAA', world, 'null');
db.close();
console.log(`${world.runUnlocked} stars, ${Object.keys(world.structures).length} structures`);
