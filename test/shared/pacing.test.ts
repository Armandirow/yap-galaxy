import { describe, expect, it } from 'vitest';
import { runBot } from './bot.ts';

const MIN = 60_000;

describe('pacing with two players at five clicks a second', () => {
  it.each([1, 2, 3])('seed %i', (seed) => {
    const run = runBot({ seed, players: 2, clicksPerSec: 5, untilMs: 180 * MIN });
    const minutes = (ms: number) => Number((ms / MIN).toFixed(1));
    console.log(
      `seed ${seed}: structure ${minutes(run.firstStructureMs)} min, ` +
      `450 unlocked ${minutes(run.unlocked450Ms)} min (${run.unlocked} unlocked, ${run.linked} linked, ` +
      `${run.structures} structures)`,
    );
    expect(run.firstStructureMs).toBeLessThanOrEqual(2 * MIN);
    expect(run.unlocked450Ms).toBeGreaterThanOrEqual(60 * MIN);
    expect(run.unlocked450Ms).toBeLessThanOrEqual(180 * MIN);
  }, 300_000);
});
