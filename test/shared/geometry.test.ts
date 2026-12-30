import { describe, expect, it } from 'vitest';
import { linkProblem } from '../../src/shared/constellations.ts';
import { distToSegment, segmentsCross } from '../../src/shared/geometry.ts';
import { fixture, link, star } from './fixture.ts';

describe('geometry', () => {
  it('measures distance to a segment, not to its line', () => {
    expect(distToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    expect(distToSegment({ x: 13, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
  });

  it('detects proper crossings only', () => {
    const p = (x: number, y: number) => ({ x, y });
    expect(segmentsCross(p(0, 0), p(10, 10), p(0, 10), p(10, 0))).toBe(true);
    expect(segmentsCross(p(0, 0), p(10, 0), p(10, 0), p(20, 5))).toBe(false);
    expect(segmentsCross(p(0, 0), p(10, 0), p(0, 5), p(10, 5))).toBe(false);
  });
});

describe('linkProblem', () => {
  const stars = [
    star(0, 0, 0), star(1, 200, 0), star(2, 100, 100), star(3, 100, -100),
    star(4, 0, 150), star(5, 0, -150, false), star(6, 600, 0), star(7, 0, 300), star(8, 200, 300),
    star(9, 100, 305, false),
  ];

  it('allows a clear link', () => {
    expect(linkProblem(fixture(stars), 0, 2)).toBeNull();
  });

  it.each([
    ['no_star', 0, 99],
    ['same_star', 0, 0],
    ['unlit', 0, 5],
    ['too_long', 1, 6],
    ['blocked', 7, 8],
  ] as const)('reports %s', (error, a, b) => {
    expect(linkProblem(fixture(stars), a, b)).toBe(error);
  });

  it('reports exists in either direction', () => {
    const s = fixture(stars, { links: [link(1, 0, 2)] });
    expect(linkProblem(s, 2, 0)).toBe('exists');
  });

  it('reports crosses', () => {
    const s = fixture(stars, { links: [link(1, 2, 3)] });
    expect(linkProblem(s, 0, 1)).toBe('crosses');
  });

  it('does not count links sharing an endpoint as crossing', () => {
    const s = fixture(stars, { links: [link(1, 0, 2)] });
    expect(linkProblem(s, 2, 1)).toBeNull();
  });

  it('lets the longer upgrade reach further', () => {
    const s = fixture([star(0, 0, 0), star(1, 290, 0)]);
    expect(linkProblem(s, 0, 1)).toBe('too_long');
    expect(linkProblem({ ...s, upgrades: { ...s.upgrades, longer: 1 } }, 0, 1)).toBeNull();
  });
});
