import { SKY } from '../../shared/balance.ts';
import type { GameEvent, RoomState } from '../../shared/types.ts';
import { noteFor } from './scale.ts';
import { bass, bell, type Note } from './synth.ts';

const TEAMMATE_GAP_MS = 80;
const lastTeammate = new Map<GameEvent['t'], number>();

export function play(e: GameEvent, ctx: { mine: boolean; state: RoomState }): void {
  const { state, mine } = ctx;
  if (!mine) {
    const now = performance.now();
    if (now - (lastTeammate.get(e.t) ?? -Infinity) < TEAMMATE_GAP_MS) return;
    lastTeammate.set(e.t, now);
  }
  const star = (id: number) => state.stars[id];
  const place = (x: number): Pick<Note, 'pan' | 'to'> =>
    mine ? { to: 'effects' } : { to: 'teammate', pan: ((x / SKY.w) * 2 - 1) * 0.8 };

  switch (e.t) {
    case 'lit': {
      const s = star(e.star);
      if (!s) return;
      bell({ freq: noteFor(s.y), ...place(s.x) });
      bell({ freq: noteFor(s.y) * 1.5, delay: 0.11, gain: 0.12, ...place(s.x) });
      return;
    }
    case 'harvested': {
      const s = star(e.star);
      if (!s) return;
      const wobble = [1, 9 / 8, 5 / 4, 3 / 2][Math.floor(Math.random() * 4)]!;
      bell({ freq: noteFor(s.y) * 2 * wobble, gain: 0.07, length: 0.28, ...place(s.x) });
      return;
    }
    case 'woven': {
      const link = state.links.find((l) => l.id === e.link);
      if (!link) return;
      [star(link.a)!, star(link.b)!].forEach((s, i) => bell({ freq: noteFor(s.y), delay: i * 0.14, ...place(s.x) }));
      return;
    }
    case 'constellation': {
      const shape = state.constellations.find((c) => c.id === e.id);
      if (!shape) return;
      const stars = shape.stars.map((id) => star(id)!).sort((a, b) => b.y - a.y);
      stars.forEach((s, i) => {
        const delay = 0.3 + i * 0.11;
        bell({ freq: noteFor(s.y), delay, length: 2.4, gain: 0.14 });
        if (e.weavers >= 2) bell({ freq: noteFor(s.y) * 1.5, delay: delay + 0.055, length: 2, gain: 0.08 });
      });
      bass({ freq: noteFor(stars[0]!.y) / 4, delay: 0.3 });
      return;
    }
    case 'unravelled': {
      [star(e.a), star(e.b)].forEach((s, i) => {
        if (s) bell({ freq: noteFor(s.y) / 2, delay: i * 0.1, gain: 0.07, length: 0.6, ...place(s.x) });
      });
      return;
    }
    case 'join':
    case 'leave': {
      if (mine) return;
      const notes = e.t === 'join' ? [523.25, 783.99] : [587.33, 392];
      notes.forEach((freq, i) => bell({ freq, delay: i * 0.16, gain: 0.09, to: 'teammate' }));
    }
  }
}
