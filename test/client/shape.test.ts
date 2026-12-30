import { describe, expect, it } from 'vitest';
import { creatureShape, outline } from '../../src/client/scene/shape.ts';
import { inPolygon } from '../../src/shared/links.ts';
import { starAt, starId, starsIn } from '../../src/shared/map.ts';
import { apply, createWorld } from '../../src/shared/sim.ts';

type P = { x: number; y: number };
const poly = (...xy: [number, number][]): P[] => xy.map(([x, y]) => ({ x, y }));

/** Points of the drawn body, and of the lines between them, that fall outside the loop. */
function spilled(loop: P[]): number {
  const body = outline(creatureShape(loop), 1);
  return body.flatMap((p, i) => {
    const n = body[(i + 1) % body.length]!;
    return [0, 0.25, 0.5, 0.75].map((t) => ({ x: p.x + (n.x - p.x) * t, y: p.y + (n.y - p.y) * t }));
  }).filter((p) => !inPolygon(p, loop)).length;
}

describe('creature shape', () => {
  it.each([
    ['a square', poly([0, 0], [120, 0], [120, 120], [0, 120])],
    ['a sliver', poly([0, 0], [240, 10], [120, 30])],
    ['an L, whose mean point is outside', poly([0, 0], [480, 0], [480, 100], [100, 100], [100, 480], [0, 480])],
    ['a U', poly([0, 0], [360, 0], [360, 360], [240, 360], [240, 120], [120, 120], [120, 360], [0, 360])],
    ['a notch', poly([0, 0], [400, 0], [400, 400], [215, 400], [200, 120], [185, 400], [0, 400])],
  ])('stays inside %s', (_, loop) => {
    const shape = creatureShape(loop);
    expect(inPolygon(shape.pole, loop)).toBe(true);
    expect(shape.clearance).toBeGreaterThan(0);
    expect(spilled(loop)).toBe(0);
  });

  it('stays inside every structure a random game weaves', () => {
    let faces = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const w = createWorld(seed, 0, 't');
      w.starlight = 1e12;
      for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) w.stars[starId(i, j)] = { p: 1, f: 0, u: 1 };
      let r = seed * 7919;
      const random = (n: number) => (r = (r * 48271) % 2147483647) % n;
      const ids = Object.keys(w.stars).map(Number);
      for (let n = 0; n < 250; n++) {
        const a = ids[random(ids.length)]!;
        const at = starAt(seed, a)!;
        const near = starsIn(seed, at.x - 260, at.y - 260, at.x + 260, at.y + 260).filter((s) => w.stars[s.id]?.u === 1);
        apply(w, { t: 'link', a, b: near[random(near.length)]!.id }, { playerId: 'p', now: 0 });
      }
      for (const s of Object.values(w.structures)) {
        faces++;
        expect(spilled(s.stars.map((id) => starAt(seed, id)!))).toBe(0);
      }
    }
    expect(faces).toBeGreaterThan(100);
  });
});
