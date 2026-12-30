import { PULSE_MS, REACH } from './balance.ts';
import { generatorPower, hasGenerator } from './buildings.ts';
import { dist } from './geometry.ts';
import { clicksNeeded, starAt, starsIn } from './map.ts';
import type { Star, StarId, Structure, World } from './types.ts';

/** How far a generator looks for something to open. */
const SEARCH = [400, 800, 1600, 3200, 6400];

/** A locked star takes clicks only within reach of an open one. */
export function reachable(world: World, star: Star): boolean {
  const reach = REACH + 20 * world.upgrades.reach;
  return starsIn(world.seed, star.x - reach, star.y - reach, star.x + reach, star.y + reach)
    .some((s) => world.stars[s.id]?.u === 1 && dist(s, star) <= reach);
}

function nearestLocked(world: World, s: Structure): StarId | null {
  const points = s.stars.map((id) => starAt(world.seed, id)!);
  const x = Math.round(points.reduce((sum, p) => sum + p.x, 0) / points.length);
  const y = Math.round(points.reduce((sum, p) => sum + p.y, 0) / points.length);
  let seen = -1;
  for (const radius of SEARCH) {
    const ring = starsIn(world.seed, x - radius, y - radius, x + radius, y + radius)
      .filter((star) => world.stars[star.id]?.u !== 1)
      .map((star) => ({ star, d: dist(star, { x, y }) }))
      .filter(({ d }) => d > seen && d <= radius)
      .sort((a, b) => a.d - b.d || a.star.id - b.star.id);
    const found = ring.find(({ star }) => reachable(world, star));
    if (found) return found.star.id;
    seen = radius;
  }
  return null;
}

/** Points a structure's generators at a star that still needs them; true when that changed it. */
export function aim(world: World, s: Structure): boolean {
  const before = s.target;
  if (!hasGenerator(s)) s.target = null;
  else if (s.target === null || world.stars[s.target]?.u === 1) s.target = nearestLocked(world, s);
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
  const retarget = () => {
    for (const s of generators) if (aim(world, s)) retargeted(s.id);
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
    for (const [star, per] of power) if (addClicks(star, per * pulses)) opened.push(star);
    due -= pulses;
  }
  retarget();
  return opened;
}
