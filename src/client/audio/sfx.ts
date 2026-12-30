import { starAt } from '../../shared/map.ts';
import type { GameEvent, StarId, World } from '../../shared/types.ts';
import { noteFor } from './scale.ts';
import { bass, bell, type Note } from './synth.ts';

const TEAMMATE_GAP_MS = 80;
/** Structures open stars all the time, so their chimes are spaced well apart. */
const AUTO_GAP_MS = 900;
const last = new Map<string, number>();

function spaced(key: string, gap: number): boolean {
  const now = performance.now();
  if (now - (last.get(key) ?? -Infinity) < gap) return false;
  last.set(key, now);
  return true;
}

export interface PlayContext {
  mine: boolean;
  world: World;
  /** Stereo position of a star on screen, -1 to 1. */
  panAt(star: StarId): number;
}

export function play(e: GameEvent, ctx: PlayContext): void {
  const { world, mine } = ctx;
  const auto = e.t === 'unlocked' && e.by === null;
  if (auto ? !spaced('auto', AUTO_GAP_MS) : !mine && !spaced(e.t, TEAMMATE_GAP_MS)) return;
  const freq = (id: StarId) => noteFor(starAt(world.seed, id)!.y);
  const place = (id: StarId): Pick<Note, 'pan' | 'to'> =>
    mine ? { to: 'effects', pan: ctx.panAt(id) } : { to: 'teammate', pan: ctx.panAt(id) };

  switch (e.t) {
    case 'clicked':
      bell({ freq: freq(e.star), gain: 0.05, length: 0.22, ...place(e.star) });
      return;
    case 'earned': {
      const wobble = [1, 9 / 8, 5 / 4, 3 / 2][Math.floor(Math.random() * 4)]!;
      bell({ freq: freq(e.star) * 2 * wobble, gain: 0.07, length: 0.28, ...place(e.star) });
      return;
    }
    case 'unlocked': {
      const soft = auto ? 0.4 : 1;
      const where = auto ? { to: 'effects' as const, pan: ctx.panAt(e.star) } : place(e.star);
      bell({ freq: freq(e.star), gain: 0.16 * soft, ...where });
      bell({ freq: freq(e.star) * 1.5, delay: 0.11, gain: 0.12 * soft, ...where });
      return;
    }
    case 'woven': {
      const link = world.links[e.link];
      if (!link) return;
      [link.a, link.b].forEach((id, i) => bell({ freq: freq(id), delay: i * 0.14, ...place(id) }));
      return;
    }
    case 'structure': {
      const stars = world.structures[e.id]?.stars;
      if (!stars) return;
      const notes = stars.map(freq).sort((a, b) => a - b).slice(0, 8);
      notes.forEach((note, i) => {
        const delay = 0.3 + i * 0.11;
        bell({ freq: note, delay, length: 2.4, gain: 0.14 });
        if (e.weavers >= 2) bell({ freq: note * 1.5, delay: delay + 0.055, length: 2, gain: 0.08 });
      });
      bass({ freq: notes[0]! / 4, delay: 0.3 });
      return;
    }
    case 'unravelled':
      [e.a, e.b].forEach((id, i) =>
        bell({ freq: freq(id) / 2, delay: i * 0.1, gain: 0.07, length: 0.6, ...place(id) }));
      return;
    case 'built': {
      [523.25, 659.25, 987.77].forEach((note, i) => bell({ freq: note, delay: i * 0.08, gain: 0.1, to: mine ? 'effects' : 'teammate' }));
      return;
    }
    case 'bought': {
      [659.25, 830.61].forEach((note, i) => bell({ freq: note, delay: i * 0.1, gain: 0.1, to: mine ? 'effects' : 'teammate' }));
      return;
    }
    case 'prestiged': {
      [261.63, 392, 523.25, 783.99, 1046.5].forEach((note, i) => bell({ freq: note, delay: i * 0.18, length: 3, gain: 0.12 }));
      bass({ freq: 65.41, delay: 0.1 });
      return;
    }
    case 'join':
    case 'leave': {
      if (mine) return;
      const notes = e.t === 'join' ? [523.25, 783.99] : [587.33, 392];
      notes.forEach((note, i) => bell({ freq: note, delay: i * 0.16, gain: 0.09, to: 'teammate' }));
    }
  }
}

/** A short call for attention from a teammate. */
export function chirp(pan: number): void {
  [880, 1318.5].forEach((freq, i) => bell({ freq, delay: i * 0.09, gain: 0.09, length: 0.4, pan, to: 'teammate' }));
}
