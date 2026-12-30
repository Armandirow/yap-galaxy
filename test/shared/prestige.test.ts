import { describe, expect, it } from 'vitest';
import { clickPower, structureRate } from '../../src/shared/economy.ts';
import { startStars } from '../../src/shared/map.ts';
import { stellarGain } from '../../src/shared/prestige.ts';
import { advance, apply } from '../../src/shared/sim.ts';
import type { Action, UpgradeId, World } from '../../src/shared/types.ts';
import { addStructure, id, unlock, world } from './fixture.ts';

const act = (w: World, action: Action, playerId = 'p1') => apply(w, action, { playerId, now: w.simAt });

function played(unlockedStars: number) {
  const w = world({ starlight: 500, runUnlocked: unlockedStars, runPlayers: ['p1', 'p2'] });
  const s = addStructure(w, [id(0, 0), id(1, 0), id(0, 1)]);
  unlock(w, ...s.stars, id(5, 5));
  return w;
}

describe('rebirth', () => {
  it('gives the square root of each fifty stars', () => {
    expect([49, 50, 200, 450].map((n) => stellarGain(played(n)))).toEqual([0, 1, 2, 3]);
  });

  it('refuses before fifty stars', () => {
    const w = played(49);
    const before = structuredClone(w);
    expect(act(w, { t: 'prestige' })).toMatchObject({ error: 'not_ready' });
    expect(w).toEqual(before);
  });

  it('gives a new empty sky and keeps what the team earned', () => {
    const w = played(200);
    w.upgrades.click = 2;
    w.stellar = 1;
    const result = act(w, { t: 'prestige' });
    expect(result.ok && result.events).toContainEqual({ t: 'prestiged', by: 'p1', gain: 2 });
    expect(w).toMatchObject({ stellar: 3, prestiges: 1, starlight: 0, runUnlocked: 0, links: {}, structures: {} });
    expect(w.seed).not.toBe(1);
    expect(Object.keys(w.stars).map(Number).sort()).toEqual(startStars(0).sort());
    expect(w.upgrades.click).toBe(2);
    expect(Object.keys(w.players)).toHaveLength(2);
    expect(w.best).toMatchObject({ unlocked: 200, largest: 3, players: 2 });
  });

  it('keeps the record when the next run is smaller', () => {
    const w = played(200);
    act(w, { t: 'prestige' });
    w.runUnlocked = 60;
    act(w, { t: 'prestige' });
    expect(w.best.unlocked).toBe(200);
  });

  it('counts stars a generator opened towards the record', () => {
    const w = played(10);
    Object.values(w.structures)[0]!.buildings.push({ kind: 'pulsar', level: 1, spent: 100 });
    advance(w, 60_000);
    expect(w.best.unlocked).toBe(w.runUnlocked);
    expect(w.runUnlocked).toBeGreaterThan(10);
  });
});

describe('who played a run', () => {
  it('does not count whoever only ended the last one', () => {
    const w = played(200);
    act(w, { t: 'prestige' });
    expect(w.runPlayers).toEqual([]);
  });

  it('stops counting at a hundred', () => {
    const w = played(10);
    w.runPlayers = Array.from({ length: 100 }, (_, i) => `x${i}`);
    act(w, { t: 'name', name: 'Still us' });
    expect(w.runPlayers).toHaveLength(100);
  });
});

describe('upgrades', () => {
  it('cost one more stellar each level and stop at the top', () => {
    const w = played(0);
    w.stellar = 100;
    for (let i = 0; i < 5; i++) expect(act(w, { t: 'buy', upgrade: 'start' }).ok).toBe(true);
    expect(w.stellar).toBe(100 - (1 + 2 + 3 + 4 + 5));
    expect(act(w, { t: 'buy', upgrade: 'start' })).toMatchObject({ error: 'maxed' });
  });

  it('need the stellar', () => {
    expect(act(played(0), { t: 'buy', upgrade: 'click' })).toMatchObject({ error: 'no_stellar' });
  });

  it('do what they say', () => {
    const w = played(100);
    w.stellar = 100;
    for (const upgrade of ['click', 'yield', 'start'] as UpgradeId[]) act(w, { t: 'buy', upgrade });
    expect(clickPower(w)).toBe(2);
    expect(structureRate(w, Object.values(w.structures)[0]!)).toBeCloseTo(0.25);
    act(w, { t: 'prestige' });
    expect(Object.keys(w.stars)).toHaveLength(startStars(1).length);
  });
});
