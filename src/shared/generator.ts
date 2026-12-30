import { PULSE_MS, REACH } from './balance.ts';
import { generatorPower, hasGenerator } from './buildings.ts';
import { dist } from './geometry.ts';
import { clicksNeeded, starAt, starsIn } from './map.ts';
import type { Star, StarId, Structure, World } from './types.ts';

const reachOf = (world: World): number => REACH + 20 * world.upgrades.reach;

/** A locked star takes clicks only within reach of an open one. */
export function reachable(world: World, star: Star): boolean {
  const reach = reachOf(world);
  return starsIn(world.seed, star.x - reach, star.y - reach, star.x + reach, star.y + reach)
    .some((s) => world.stars[s.id]?.u === 1 && dist(s, star) <= reach);
}

/** Every locked star that could take clicks, kept up to date as stars open. */
class Frontier {
  stars = new Map<StarId, Star>();
  #world: World;

  constructor(world: World) {
    this.#world = world;
    for (const key in world.stars) if (world.stars[key]!.u === 1) this.opened(Number(key));
  }

  opened(id: StarId): void {
    const world = this.#world;
    const from = starAt(world.seed, id)!;
    const reach = reachOf(world);
    this.stars.delete(id);
    for (const star of starsIn(world.seed, from.x - reach, from.y - reach, from.x + reach, from.y + reach)) {
      if (world.stars[star.id]?.u !== 1 && dist(from, star) <= reach) this.stars.set(star.id, star);
    }
  }

  nearest(s: Structure): StarId | null {
    const points = s.stars.map((id) => starAt(this.#world.seed, id)!);
    const x = points.reduce((sum, p) => sum + p.x, 0) / points.length;
    const y = points.reduce((sum, p) => sum + p.y, 0) / points.length;
    let best: StarId | null = null;
    let closest = Infinity;
    for (const [id, star] of this.stars) {
      const d = (star.x - x) ** 2 + (star.y - y) ** 2;
      if (d < closest || (d === closest && id < best!)) [best, closest] = [id, d];
    }
    return best;
  }
}

/** Points a structure's generators at a star that still needs them; true when that changed it. */
export function aim(world: World, s: Structure, frontier = () => new Frontier(world)): boolean {
  const before = s.target;
  if (!hasGenerator(s)) s.target = null;
  else if (s.target === null || world.stars[s.target]?.u === 1) s.target = frontier().nearest(s);
  return s.target !== before;
}

/**
 * Sends every pulse due between two moments. Pulses that open nothing are applied together, so the
 * cost follows the number of stars opened, not the time that passed.
 */
export function pulse(
  world: World, from: number, to: number, rate: number,
  addClicks: (star: StarId, clicks: number) => boolean, retargeted: (structure: number) => void,
): StarId[] {
  const period = PULSE_MS / rate;
  let due = Math.floor(to / period) - Math.floor(from / period);
  const opened: StarId[] = [];
  if (due <= 0) return opened;
  const generators = Object.values(world.structures).filter(hasGenerator).sort((a, b) => a.id - b.id);
  // Built only when a generator needs a new star, then shared by all of them.
  let frontier: Frontier | null = null;
  const edge = () => (frontier ??= new Frontier(world));
  const retarget = () => {
    for (const s of generators) if (aim(world, s, edge)) retargeted(s.id);
  };
  while (due > 0) {
    retarget();
    const power = new Map<StarId, number>();
    for (const s of generators) {
      if (s.target !== null) power.set(s.target, (power.get(s.target) ?? 0) + generatorPower(world, s));
    }
    if (power.size === 0) break;
    let pulses = due;
    for (const [star, per] of power) {
      const rest = clicksNeeded(starAt(world.seed, star)!) - (world.stars[star]?.p ?? 0);
      pulses = Math.min(pulses, Math.max(1, Math.ceil(rest / per)));
    }
    for (const [star, per] of power) {
      if (!addClicks(star, per * pulses)) continue;
      opened.push(star);
      // The cast is for the compiler, which does not see the closure above assign it.
      (frontier as Frontier | null)?.opened(star);
    }
    due -= pulses;
  }
  retarget();
  return opened;
}
