import { describe, expect, it } from 'vitest';
import { generatorPower, levelCost, slotsOf } from '../../src/shared/buildings.ts';
import { production, structureRate } from '../../src/shared/economy.ts';
import { starAt } from '../../src/shared/map.ts';
import { advance, apply, leave } from '../../src/shared/sim.ts';
import type { Action, World } from '../../src/shared/types.ts';
import { addStructure, id, unlock, world } from './fixture.ts';

const HOUR = 3_600_000;

function triangle(funds = 1e6) {
  const w = world({ starlight: funds });
  const s = addStructure(w, [id(0, 0), id(1, 0), id(0, 1)]);
  unlock(w, ...s.stars);
  return { w, s };
}

const act = (w: World, action: Action, now = w.simAt) => apply(w, action, { playerId: 'p1', now });
const opened = (w: World) => Object.values(w.stars).filter((s) => s.u === 1).length;

describe('slots and costs', () => {
  it('gives one slot for three stars, five at most', () => {
    expect([3, 6, 12, 15, 30].map(slotsOf)).toEqual([1, 2, 4, 5, 5]);
    expect([1, 2, 3].map((l) => levelCost('pulsar', l))).toEqual([100, 300, 900]);
    expect(levelCost('booster', 2)).toBe(600);
  });

  it('charges for building and improving, refunds half when demolished', () => {
    const { w, s } = triangle(1000);
    expect(act(w, { t: 'build', structure: s.id, kind: 'prism' }).ok).toBe(true);
    expect(act(w, { t: 'build', structure: s.id, kind: 'prism' })).toMatchObject({ error: 'no_slot' });
    expect(act(w, { t: 'improve', structure: s.id, slot: 0 }).ok).toBe(true);
    expect(w.starlight).toBeCloseTo(1000 - 150 - 450);
    expect(act(w, { t: 'demolish', structure: s.id, slot: 0 }).ok).toBe(true);
    expect(w.starlight).toBeCloseTo(400 + 300);
    expect(w.structures[s.id]!.buildings).toEqual([]);
  });

  it('refuses what it cannot do and changes nothing', () => {
    const { w, s } = triangle(50);
    const before = structuredClone(w);
    expect(act(w, { t: 'build', structure: s.id, kind: 'pulsar' })).toMatchObject({ error: 'poor' });
    expect(act(w, { t: 'build', structure: 9999, kind: 'pulsar' })).toMatchObject({ error: 'no_structure' });
    expect(act(w, { t: 'improve', structure: s.id, slot: 0 })).toMatchObject({ error: 'no_slot' });
    expect(w).toEqual(before);
  });

  it('refunds everything spent when the structure is cut', () => {
    const { w, s } = triangle(1000);
    act(w, { t: 'build', structure: s.id, kind: 'pulsar' });
    const funds = w.starlight;
    act(w, { t: 'unravel', link: s.links[0]! });
    expect(w.starlight).toBeCloseTo(funds + 100 + 5);
  });
});

describe('click generator', () => {
  it('clicks the nearest locked star every five seconds', () => {
    const { w, s } = triangle();
    act(w, { t: 'build', structure: s.id, kind: 'pulsar' });
    const target = w.structures[s.id]!.target!;
    expect(starAt(w.seed, target)).not.toBeNull();
    expect(w.stars[target]?.u).not.toBe(1);
    const before = opened(w);
    advance(w, 4999);
    expect(w.stars[target]).toBeUndefined();
    const step = advance(w, 5000);
    // Five clicks a pulse open a first-band star (3 clicks) at once.
    expect(w.stars[target]!.u).toBe(1);
    expect(opened(w)).toBe(before + 1);
    expect(step.events).toContainEqual({ t: 'unlocked', star: target, by: null });
    expect(w.structures[s.id]!.target).not.toBe(target);
  });

  it('doubles per level and per auto upgrade', () => {
    const { w, s } = triangle();
    act(w, { t: 'build', structure: s.id, kind: 'pulsar' });
    expect(generatorPower(w, w.structures[s.id]!)).toBe(5);
    act(w, { t: 'improve', structure: s.id, slot: 0 });
    act(w, { t: 'improve', structure: s.id, slot: 0 });
    expect(generatorPower(w, w.structures[s.id]!)).toBe(20);
    w.upgrades.auto = 2;
    expect(generatorPower(w, w.structures[s.id]!)).toBe(80);
  });

  it('gives the same sky in one step as in many', () => {
    const a = triangle();
    act(a.w, { t: 'build', structure: a.s.id, kind: 'pulsar' });
    act(a.w, { t: 'improve', structure: a.s.id, slot: 0 });
    const b = structuredClone(a.w);
    advance(a.w, HOUR);
    for (let now = 700; now < HOUR; now += 700) advance(b, now);
    advance(b, HOUR);
    expect(a.w.stars).toEqual(b.stars);
    expect(a.w.runUnlocked).toBe(b.runUnlocked);
  });

  it('pulses half as often with nobody there, and counts what it opened', () => {
    const { w, s } = triangle();
    act(w, { t: 'build', structure: s.id, kind: 'pulsar' });
    leave(w, 'p1', 0);
    leave(w, 'p2', 0);
    advance(w, 9999);
    expect(w.away!.unlocked).toBe(0);
    advance(w, 10_000);
    expect(w.away!.unlocked).toBe(1);
  });

  it('gets through eight hours of a busy sky quickly', () => {
    const w = world({ starlight: 1e15 });
    for (let k = 0; k < 40; k++) {
      const s = addStructure(w, [id(k * 3, 0), id(k * 3 + 1, 0), id(k * 3, 1)]);
      s.buildings.push({ kind: 'pulsar', level: 10, spent: 0 });
    }
    leave(w, 'p1', 0);
    leave(w, 'p2', 0);
    const started = performance.now();
    advance(w, 8 * HOUR);
    expect(performance.now() - started).toBeLessThan(4000);
  });
});

describe('a huge sky left overnight', () => {
  it('does not stall the server', () => {
    const w = world({ starlight: 0 });
    w.upgrades.auto = 10;
    for (let i = -36; i < 36; i += 3) {
      for (let j = -36; j < 36; j += 3) {
        const s = addStructure(w, [id(i, j), id(i + 1, j), id(i, j + 1)]);
        s.buildings.push({ kind: 'pulsar', level: 20, spent: 0 });
      }
    }
    leave(w, 'p1', 0);
    leave(w, 'p2', 0);
    const started = performance.now();
    advance(w, 8 * HOUR);
    expect(performance.now() - started).toBeLessThan(5000);
  }, 60_000);
});

describe('booster and prism', () => {
  it('raises the output of neighbours that share a star, not its own', () => {
    const w = world({ starlight: 1e6 });
    const a = addStructure(w, [id(0, 0), id(1, 0), id(0, 1)]);
    const b = addStructure(w, [id(1, 0), id(1, 1), id(0, 1)]);
    const far = addStructure(w, [id(8, 8), id(9, 8), id(8, 9)]);
    unlock(w, ...a.stars, ...b.stars, ...far.stars);
    act(w, { t: 'build', structure: a.id, kind: 'booster' });
    act(w, { t: 'improve', structure: a.id, slot: 0 });
    expect(structureRate(w, w.structures[a.id]!)).toBeCloseTo(0.2);
    expect(structureRate(w, w.structures[b.id]!)).toBeCloseTo(0.2 * 1.5);
    expect(structureRate(w, w.structures[far.id]!)).toBeCloseTo(0.2);
    expect(production(w)).toBeCloseTo(0.7);
  });

  it('a prism adds half per level to its own structure', () => {
    const { w, s } = triangle();
    act(w, { t: 'build', structure: s.id, kind: 'prism' });
    expect(production(w)).toBeCloseTo(0.3);
  });
});
