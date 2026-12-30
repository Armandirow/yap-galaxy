import { describe, expect, it } from 'vitest';
import { newFaces } from '../../src/shared/structures.ts';
import type { World } from '../../src/shared/types.ts';
import { addLink, addStructure, id, world } from './fixture.ts';

/** Adds the links one at a time; returns the faces each of them closed. */
function weave(w: World, pairs: [number, number][]) {
  return pairs.map(([a, b]) => newFaces(w, addLink(w, a, b).id));
}
const loop = (ids: number[]): [number, number][] => ids.map((s, i) => [s, ids[(i + 1) % ids.length]!]);
const sorted = (ids: number[]) => [...ids].sort((a, b) => a - b);

/** Perimeter cells of the square from (lo, lo) to (hi, hi), in order. */
function ring(lo: number, hi: number): number[] {
  const cells: number[] = [];
  for (let i = lo; i < hi; i++) cells.push(id(i, lo));
  for (let j = lo; j < hi; j++) cells.push(id(hi, j));
  for (let i = hi; i > lo; i--) cells.push(id(i, hi));
  for (let j = hi; j > lo; j--) cells.push(id(lo, j));
  return cells;
}

const [A, B, C, D] = [id(0, 0), id(1, 0), id(1, 1), id(0, 1)];

describe('newFaces', () => {
  it('finds one triangle, on the closing link', () => {
    const w = world();
    const [first, second, third] = weave(w, loop([A, B, C]));
    expect(first).toEqual([]);
    expect(second).toEqual([]);
    expect(third).toHaveLength(1);
    expect(sorted(third![0]!.stars)).toEqual(sorted([A, B, C]));
    expect(sorted(third![0]!.links)).toEqual(Object.values(w.links).map((l) => l.id));
  });

  it('lists stars in cycle order with the link between each pair', () => {
    const w = world();
    const face = weave(w, loop([A, B, C, D]))[3]![0]!;
    face.stars.forEach((s, i) => {
      const link = w.links[face.links[i]!]!;
      expect(sorted([link.a, link.b])).toEqual(sorted([s, face.stars[(i + 1) % 4]!]));
    });
  });

  it('finds nothing in a tree', () => {
    const closed = weave(world(), [[A, B], [B, C], [B, id(2, 0)], [A, D]]);
    expect(closed.flat()).toEqual([]);
  });

  it('leaves a spur inside a square off its perimeter', () => {
    const w = world();
    const corners = [id(0, 0), id(2, 0), id(2, 2), id(0, 2)];
    weave(w, [[corners[0]!, id(1, 1)]]);
    const faces = weave(w, loop(corners))[3]!;
    expect(faces).toHaveLength(1);
    expect(sorted(faces[0]!.stars)).toEqual(sorted(corners));
  });

  it('gives each of two squares sharing an edge on its own closing link', () => {
    const w = world();
    const first = weave(w, loop([A, B, C, D]))[3]!;
    addStructure(w, first[0]!.stars);
    const second = weave(w, [[B, id(2, 0)], [id(2, 0), id(2, 1)], [id(2, 1), C]]);
    expect(second[0]).toEqual([]);
    expect(second[1]).toEqual([]);
    expect(second[2]).toHaveLength(1);
    expect(sorted(second[2]![0]!.stars)).toEqual(sorted([B, id(2, 0), id(2, 1), C]));
  });

  it('gives two triangles for a figure eight sharing one star', () => {
    const w = world();
    const first = weave(w, loop([A, id(-1, 0), id(-1, -1)]))[2]!;
    addStructure(w, first[0]!.stars);
    const second = weave(w, loop([A, B, C]))[2]!;
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(sorted(second[0]!.stars)).toEqual(sorted([A, B, C]));
  });

  it('gives one face for a ring of forty stars', () => {
    const faces = weave(world(), loop(ring(0, 10))).flat();
    expect(faces).toHaveLength(1);
    expect(faces[0]!.stars).toHaveLength(40);
  });

  it('forms nothing around an existing structure', () => {
    const w = world();
    addStructure(w, [A, B, C]);
    expect(weave(w, loop(ring(-2, 3))).flat()).toEqual([]);
  });

  it('gives both sides of a chord across a region that is not yet a structure', () => {
    const w = world();
    weave(w, loop([id(0, 0), id(1, 0), id(2, 0), id(2, 1), id(1, 1), id(0, 1)]));
    const faces = weave(w, [[id(1, 0), id(1, 1)]])[0]!;
    expect(faces.map((f) => f.stars.length)).toEqual([4, 4]);
  });

  it('does not hang on a bridge between two loops', () => {
    const w = world();
    weave(w, loop([A, B, D]));
    weave(w, loop([id(3, 0), id(4, 0), id(3, 1)]));
    expect(weave(w, [[B, id(3, 0)]])[0]).toEqual([]);
  });
});
