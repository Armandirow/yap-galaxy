import { describe, expect, it } from 'vitest';
import { applyDelta } from '../../src/shared/protocol.ts';
import { id, world } from '../shared/fixture.ts';
import { addLink, unlock } from '../shared/fixture.ts';

describe('applyDelta', () => {
  it('sets changed entries, deletes removed ones and merges the rest', () => {
    const w = world();
    const link = addLink(w, id(0, 0), id(1, 0));
    unlock(w, id(0, 1));
    applyDelta(w, {
      stars: { [id(0, 1)]: null, [id(2, 2)]: { p: 5, f: 0, u: 0 } },
      links: { [link.id]: null },
      structures: {},
      players: { p1: { ...w.players.p1!, name: 'Ada' } },
      meta: { starlight: 7, simAt: 9 },
    });
    expect(w.stars[id(0, 1)]).toBeUndefined();
    expect(w.stars[id(2, 2)]).toEqual({ p: 5, f: 0, u: 0 });
    expect(w.links).toEqual({});
    expect(w.players.p1!.name).toBe('Ada');
    expect([w.starlight, w.simAt, w.teamName]).toEqual([7, 9, 'Team TEST']);
  });
});
