import { LINK_DIVISOR, REACH } from '../../src/shared/balance.ts';
import { levelCost, slotsOf } from '../../src/shared/buildings.ts';
import { harvestValue } from '../../src/shared/economy.ts';
import { dist } from '../../src/shared/geometry.ts';
import { linkedStars, linkProblem } from '../../src/shared/links.ts';
import { clicksNeeded, distFromCentre, starAt, starsIn } from '../../src/shared/map.ts';
import { apply, createWorld, join } from '../../src/shared/sim.ts';
import { lockedInside, newFaces } from '../../src/shared/structures.ts';
import type { Action, StarId, World } from '../../src/shared/types.ts';

export interface BotRun {
  firstStructureMs: number;
  unlocked450Ms: number;
  unlocked: number;
  linked: number;
  structures: number;
}

const SHOP_EVERY_MS = 3000;

/** A click generator wherever there is room, else the cheapest upgrade of one. */
function bestBuild(world: World): Action | null {
  const structures = Object.values(world.structures);
  const free = structures.find((s) => s.buildings.length < slotsOf(s.stars.length));
  if (free) return levelCost('pulsar', 1) <= world.starlight ? { t: 'build', structure: free.id, kind: 'pulsar' } : null;
  let best: { cost: number; structure: number; slot: number } | null = null;
  for (const s of structures) {
    s.buildings.forEach((b, slot) => {
      const cost = levelCost(b.kind, b.level + 1);
      if (b.level < 20 && cost <= world.starlight && (!best || cost < best.cost)) best = { cost, structure: s.id, slot };
    });
  }
  const chosen = best as { structure: number; slot: number } | null;
  return chosen && { t: 'improve', structure: chosen.structure, slot: chosen.slot };
}

/** Locked stars that take clicks, kept up to date as stars open. */
function frontier(world: World): Set<StarId> {
  const found = new Set<StarId>();
  for (const key of Object.keys(world.stars)) {
    if (world.stars[key]!.u !== 1) continue;
    const from = starAt(world.seed, Number(key))!;
    for (const star of starsIn(world.seed, from.x - REACH, from.y - REACH, from.x + REACH, from.y + REACH)) {
      if (world.stars[star.id]?.u !== 1 && dist(from, star) <= REACH) found.add(star.id);
    }
  }
  return found;
}

/**
 * The best affordable link: the one closing the most stars per Starlight,
 * or else the one that draws a new star in, as near the centre as possible.
 */
function bestLink(world: World, hopeless: Set<string>): Action | null {
  const linked = linkedStars(world);
  let closing: { score: number; a: StarId; b: StarId } | null = null;
  let growing: { score: number; a: StarId; b: StarId } | null = null;
  const unlocked = Object.keys(world.stars).filter((key) => world.stars[key]!.u === 1).map(Number);
  for (const a of unlocked) {
    if (linked.size > 0 && !linked.has(a)) continue;
    const from = starAt(world.seed, a)!;
    for (const star of starsIn(world.seed, from.x - 260, from.y - 260, from.x + 260, from.y + 260)) {
      const b = star.id;
      if (b === a || world.stars[b]?.u !== 1 || hopeless.has(`${a}:${b}`)) continue;
      if (linked.has(b) && b < a) continue;
      // linkCost recounts the linked stars every call, which is too slow across thousands of candidates.
      const cost = linked.size === 0 ? 0 : Math.ceil((dist(from, star) / 10) * (1 + linked.size / LINK_DIVISOR) ** 2);
      if (cost > world.starlight) continue;
      const problem = linkProblem(world, a, b);
      if (problem) {
        // The bot never unravels, so these stay refused.
        if (problem !== 'too_long') hopeless.add(`${a}:${b}`);
        continue;
      }
      if (lockedInside(world, a, b) > 0) continue;
      if (linked.has(b)) {
        const id = -1;
        world.links[id] = { id, a: Math.min(a, b), b: Math.max(a, b), by: 'bot', paid: 0 };
        const size = newFaces(world, id).reduce((sum, face) => sum + face.stars.length, 0);
        delete world.links[id];
        const score = size / (cost + 1);
        if (size > 0 && (!closing || score > closing.score)) closing = { score, a, b };
      } else {
        const score = -(distFromCentre(star) + cost);
        if (!growing || score > growing.score) growing = { score, a, b };
      }
    }
  }
  const choice = closing ?? growing;
  return choice && { t: 'link', a: choice.a, b: choice.b };
}

export function runBot(opts: {
  seed: number; players: number; clicksPerSec: number; untilMs: number;
}): BotRun {
  const world = createWorld(opts.seed, 0, 'bot');
  const players = Array.from({ length: opts.players }, (_, i) => `p${i}`);
  for (const id of players) join(world, { id, name: id }, 0);
  const run: BotRun = {
    firstStructureMs: Infinity, unlocked450Ms: Infinity, unlocked: 0, linked: 0, structures: 0,
  };
  const hopeless = new Set<string>();
  let open = frontier(world);
  let openFor = -1;
  let target: StarId | null = null;
  const gap = 1000 / (opts.clicksPerSec * opts.players);
  let turn = 0;
  let shopAt = 0;

  for (let now = 0; now <= opts.untilMs; now += gap, turn++) {
    const at = Math.round(now);
    const playerId = players[turn % players.length]!;
    const act = (action: Action) => apply(world, action, { playerId, now: at });
    if (now >= shopAt) {
      shopAt += SHOP_EVERY_MS;
      for (let bought = 0; bought < 4; bought++) {
        const build = bestBuild(world);
        if (!build || !act(build).ok) break;
      }
      for (let bought = 0; bought < 4; bought++) {
        const link = bestLink(world, hopeless);
        if (!link || !act(link).ok) break;
      }
    }

    const linked = linkedStars(world);
    // Each player alternates: one click to open, one to earn.
    if (Math.floor(turn / players.length) % 2 === 1 && linked.size > 0) {
      let richest: StarId | null = null;
      let value = 0;
      for (const id of linked) {
        const worth = harvestValue(world, starAt(world.seed, id)!);
        if (worth > value) [richest, value] = [id, worth];
      }
      act({ t: 'click', star: richest! });
    } else {
      if (target === null || world.stars[target]?.u === 1) {
        if (openFor !== world.runUnlocked) {
          open = frontier(world);
          openFor = world.runUnlocked;
        }
        let least = Infinity;
        for (const id of open) {
          if (world.stars[id]?.u === 1) continue;
          const star = starAt(world.seed, id)!;
          const rest = clicksNeeded(star) - (world.stars[id]?.p ?? 0) + distFromCentre(star) / 1e7;
          if (rest < least) [target, least] = [id, rest];
        }
      }
      act({ t: 'click', star: target! });
    }

    if (run.firstStructureMs === Infinity && Object.keys(world.structures).length > 0) run.firstStructureMs = at;
    if (world.runUnlocked >= 450) {
      run.unlocked450Ms = at;
      break;
    }
  }
  run.unlocked = world.runUnlocked;
  run.linked = linkedStars(world).size;
  run.structures = Object.keys(world.structures).length;
  return run;
}
