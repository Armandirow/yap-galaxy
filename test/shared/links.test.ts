import { describe, expect, it } from 'vitest';
import { LINK_DIVISOR } from '../../src/shared/balance.ts';
import { distFromCentre } from '../../src/shared/map.ts';
import { inPolygon, linkCost, linkLength, linkProblem, linkedStars, maxLength, signedArea } from '../../src/shared/links.ts';
import { distToSegment } from '../../src/shared/geometry.ts';
import type { World } from '../../src/shared/types.ts';
import { addLink, addStructure, at, id, unlock, world } from './fixture.ts';

/** The first seed whose sky satisfies the predicate. */
function seeded(test: (w: World) => boolean): World {
  for (let seed = 1; seed < 500; seed++) {
    const w = world({ seed });
    if (test(w)) return w;
  }
  throw new Error('no such sky');
}

const problem = (w: World, a: number, b: number) => {
  unlock(w, a, b);
  return linkProblem(w, a, b);
};

describe('link rules', () => {
  it('allows a link between neighbours', () => {
    expect(problem(world(), id(0, 0), id(1, 0))).toBeNull();
  });

  it('refuses a missing star, the same star and a locked star', () => {
    const w = world();
    expect(linkProblem(w, -1, id(0, 0))).toBe('no_star');
    expect(linkProblem(w, id(0, 0), id(0, 0))).toBe('same_star');
    expect(linkProblem(w, id(0, 0), id(1, 0))).toBe('locked');
    w.stars[id(0, 0)] = { p: 0, f: 0, u: 1 };
    w.stars[id(1, 0)] = { p: 5, f: 0, u: 0 };
    expect(linkProblem(w, id(0, 0), id(1, 0))).toBe('locked');
  });

  it('refuses an existing link in either direction', () => {
    const w = world();
    addLink(w, id(0, 0), id(1, 0));
    expect(linkProblem(w, id(1, 0), id(0, 0))).toBe('exists');
  });

  it('refuses a link longer than the maximum, and reach upgrades extend it', () => {
    const w = world();
    expect(problem(w, id(0, 0), id(3, 0))).toBe('too_long');
    w.upgrades.reach = 10;
    expect(maxLength(w, id(0, 0), id(3, 0))).toBe(460);
    expect(problem(w, id(0, 0), id(3, 0))).not.toBe('too_long');
  });

  it('takes the best spindle of a structure at either end', () => {
    const w = world();
    const s = addStructure(w, [id(0, 0), id(1, 0), id(0, 1)]);
    expect(maxLength(w, id(0, 0), id(5, 5))).toBe(260);
    s.buildings = [{ kind: 'spindle', level: 1, spent: 250 }, { kind: 'spindle', level: 3, spent: 3250 }];
    expect(maxLength(w, id(0, 0), id(5, 5))).toBe(440);
    expect(maxLength(w, id(5, 5), id(1, 0))).toBe(440);
    expect(maxLength(w, id(5, 5), id(6, 5))).toBe(260);
  });

  it('refuses a link passing close to a third star', () => {
    const w = seeded((w) => {
      const [a, m, b] = [at(w, 0, 0), at(w, 1, 0), at(w, 2, 0)];
      return distToSegment(m, a, b) < 14 && linkLength(w, a.id, b.id) <= 260;
    });
    expect(problem(w, id(0, 0), id(2, 0))).toBe('blocked');
  });

  it('refuses a crossing link but not one sharing an end', () => {
    const w = world();
    addLink(w, id(0, 0), id(1, 1));
    expect(problem(w, id(1, 0), id(0, 1))).toBe('crosses');
    expect(problem(w, id(1, 1), id(1, 0))).toBeNull();
  });

  it('refuses a link whose middle is inside a structure', () => {
    const w = world();
    addStructure(w, [id(0, 0), id(1, 0), id(1, 1), id(0, 1)]);
    const diagonal = problem(w, id(0, 0), id(1, 1));
    expect(diagonal).toBe('inside');
  });
});

describe('link cost', () => {
  it('is free while the sky has no link', () => {
    expect(linkCost(world(), id(0, 0), id(1, 0))).toBe(0);
  });

  it('grows with length and with the stars already linked', () => {
    const w = world();
    addLink(w, id(0, 0), id(1, 0));
    expect(linkedStars(w).size).toBe(2);
    const length = linkLength(w, id(0, 0), id(0, 1));
    expect(length).toBeGreaterThan(distFromCentre({ id: 0, x: 0, y: 0, mag: 1 }));
    expect(linkCost(w, id(0, 0), id(0, 1))).toBe(Math.ceil((length / 10) * (1 + 2 / LINK_DIVISOR) ** 2));
    addLink(w, id(3, 0), id(4, 0));
    expect(linkCost(w, id(0, 0), id(0, 1))).toBe(Math.ceil((length / 10) * (1 + 4 / LINK_DIVISOR) ** 2));
  });
});

describe('polygons', () => {
  const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

  it('counts only the inside, not the boundary', () => {
    expect(inPolygon({ x: 5, y: 5 }, square)).toBe(true);
    expect(inPolygon({ x: 15, y: 5 }, square)).toBe(false);
    expect(inPolygon({ x: 10, y: 5 }, square)).toBe(false);
    expect(inPolygon({ x: 0, y: 0 }, square)).toBe(false);
    expect(inPolygon({ x: -5, y: 0 }, square)).toBe(false);
  });

  it('signs area by winding', () => {
    expect(signedArea(square)).toBe(100);
    expect(signedArea([...square].reverse())).toBe(-100);
  });
});
