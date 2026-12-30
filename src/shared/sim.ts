import { ABSENT_MS, MICRO, OFFLINE, REACH } from './balance.ts';
import { chargeRate, chargeReach, clickPower, harvestValue, production } from './economy.ts';
import { dist } from './geometry.ts';
import { linkCost, linkProblem, structurePoints } from './links.ts';
import { clicksNeeded, starAt, starsIn, startStars } from './map.ts';
import { linksInside, lockedInside, lockedStars, newFaces, type Face } from './structures.ts';
import type {
  Action, Changes, ErrorCode, GameEvent, Link, PlayerId, StarId, Structure, World,
} from './types.ts';

export type Step = { events: GameEvent[]; changes: Changes };
export type ApplyResult = ({ ok: true } & Step) | { ok: false; error: ErrorCode };
export type ActionContext = { playerId: PlayerId; now: number };
export type Away = { amount: number; unlocked: number; ms: number };

const COLORS = [0, 1, 2, 3, 4, 5];
/** Everyone who has ever played a sky, up to this many. */
const ROSTER = 24;
const AWAY_REPORT_MS = 60_000;

export const newChanges = (): Changes => ({
  stars: new Set(), links: new Set(), structures: new Set(), players: new Set(), meta: false,
});

export function mergeChanges(into: Changes, from: Changes): void {
  for (const id of from.stars) into.stars.add(id);
  for (const id of from.links) into.links.add(id);
  for (const id of from.structures) into.structures.add(id);
  for (const id of from.players) into.players.add(id);
  into.meta ||= from.meta;
}

export function createWorld(seed: number, now: number, teamName: string): World {
  const stars: World['stars'] = {};
  for (const id of startStars(0)) stars[id] = { p: clicksNeeded(starAt(seed, id)!), f: 0, u: 1 };
  return {
    schemaVersion: 2, seed, teamName, starlight: 0, simAt: now, nextId: 1,
    stars, links: {}, structures: {}, players: {}, connected: [], away: null,
    stellar: 0, upgrades: { click: 0, auto: 0, yield: 0, reach: 0, start: 0 }, prestiges: 0,
    runUnlocked: 0, runPlayers: [], best: { unlocked: 0, largest: 0, players: 0 },
  };
}

const isUnlocked = (world: World, id: StarId): boolean => world.stars[id]?.u === 1;

/** The record follows the run for as long as the run holds it. */
function recordBest(world: World): void {
  if (world.runUnlocked < world.best.unlocked) return;
  const largest = Math.max(0, ...Object.values(world.structures).map((s) => s.stars.length));
  world.best = {
    unlocked: world.runUnlocked,
    largest: Math.max(largest, world.runUnlocked === world.best.unlocked ? world.best.largest : 0),
    players: world.runPlayers.length,
  };
}

/** Locked stars a structure can charge, nearest its centre first. */
function candidates(world: World, s: Structure): StarId[] {
  const points = structurePoints(world, s);
  const reach = chargeReach(s);
  const cx = Math.round(points.reduce((sum, p) => sum + p.x, 0) / points.length);
  const cy = Math.round(points.reduce((sum, p) => sum + p.y, 0) / points.length);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const near = starsIn(
    world.seed, Math.min(...xs) - reach, Math.min(...ys) - reach, Math.max(...xs) + reach, Math.max(...ys) + reach,
  );
  return near
    .filter((star) => !isUnlocked(world, star.id) && points.some((p) => dist(p, star) <= reach))
    .map((star) => ({ id: star.id, d: (star.x - cx) ** 2 + (star.y - cy) ** 2 }))
    .sort((a, b) => a.d - b.d || a.id - b.id)
    .map((c) => c.id);
}

// A structure with nothing left in reach stays that way: stars only lock again with a new sky.
const exhausted = new WeakSet<Structure>();

/** Points every structure without a live target at its next one. */
function retarget(world: World, changes: Changes, cache = new Map<number, StarId[]>()): void {
  for (const s of Object.values(world.structures)) {
    if (s.target === null ? exhausted.has(s) : !isUnlocked(world, s.target)) continue;
    let list = cache.get(s.id);
    if (!list) cache.set(s.id, (list = candidates(world, s)));
    const next = list.find((id) => !isUnlocked(world, id)) ?? null;
    if (next === null) exhausted.add(s);
    if (next === s.target) continue;
    s.target = next;
    changes.structures.add(s.id);
  }
}

/** Adds whole clicks and millionths to a locked star; true when that opens it. */
function addClicks(world: World, id: StarId, clicks: number, micro: number, changes: Changes): boolean {
  const needed = clicksNeeded(starAt(world.seed, id)!);
  const star = world.stars[id];
  const parts = (star?.f ?? 0) + micro;
  const p = (star?.p ?? 0) + clicks + Math.floor(parts / MICRO);
  changes.stars.add(id);
  if (p < needed) {
    world.stars[id] = { p, f: parts % MICRO, u: 0 };
    return false;
  }
  world.stars[id] = { p: needed, f: 0, u: 1 };
  world.runUnlocked++;
  changes.meta = true;
  return true;
}

/** Structures click their targets for `ms` milliseconds, jumping from one unlock to the next. */
function charge(world: World, ms: number, scale: number, events: GameEvent[], changes: Changes): number {
  const cache = new Map<number, StarId[]>();
  let unlocked = 0;
  retarget(world, changes, cache);
  for (let left = ms; left > 0;) {
    const rates = new Map<StarId, number>();
    for (const s of Object.values(world.structures)) {
      if (s.target !== null) rates.set(s.target, (rates.get(s.target) ?? 0) + chargeRate(world, s));
    }
    if (rates.size === 0) break;
    let step = left;
    for (const [id, full] of rates) {
      const rate = Math.floor(full * scale);
      // Only exact when the star is close, which is the only time it limits the step.
      const star = world.stars[id];
      const rest = (clicksNeeded(starAt(world.seed, id)!) - (star?.p ?? 0)) * MICRO - (star?.f ?? 0);
      step = Math.min(step, Math.ceil(rest / rate));
    }
    let any = false;
    for (const [id, full] of rates) {
      const rate = Math.floor(full * scale);
      // Split so that rate times a step of hours never leaves the exact integers.
      if (!addClicks(world, id, rate * Math.floor(step / MICRO), rate * (step % MICRO), changes)) continue;
      any = true;
      unlocked++;
      events.push({ t: 'unlocked', star: id, by: null });
    }
    left -= step;
    if (any) retarget(world, changes, cache);
  }
  if (unlocked > 0) recordBest(world);
  return unlocked;
}

export function advance(world: World, now: number): Step {
  const events: GameEvent[] = [];
  const changes = newChanges();
  const from = world.simAt;
  const to = Math.max(from, now);
  world.simAt = to;
  if (to === from) return { events, changes };
  if (world.connected.length > 0) {
    world.starlight += (production(world) * (to - from)) / 1000;
    charge(world, to - from, 1, events, changes);
  } else if (world.away) {
    const ms = Math.max(0, Math.min(to, world.away.since + OFFLINE.capMs) - from);
    if (ms === 0) return { events, changes };
    const earned = (production(world) * ms * OFFLINE.rate) / 1000;
    world.starlight += earned;
    world.away.earned += earned;
    // Nobody is there to watch, so the unlocks are only counted.
    world.away.unlocked += charge(world, ms, OFFLINE.rate, [], changes);
    changes.meta = true;
  }
  return { events, changes };
}

function isLongGone(world: World, id: PlayerId, now: number): boolean {
  if (world.connected.includes(id)) return false;
  const player = world.players[id];
  return !player || now - player.lastSeenAt >= ABSENT_MS;
}

/** Removes the links left inside a structure and pays back all they cost. */
function clearInside(world: World, face: Face, by: PlayerId, step: Step): number {
  const inside = linksInside(world, face);
  for (const link of inside) {
    delete world.links[link.id];
    world.starlight += link.paid;
    step.changes.links.add(link.id);
    step.changes.meta = true;
    step.events.push({ t: 'unravelled', a: link.a, b: link.b, by });
  }
  return inside.length;
}

/** Brings a world saved under older rules up to date; true when anything changed. */
export function repair(world: World): boolean {
  const step: Step = { events: [], changes: newChanges() };
  let cleared = 0;
  for (const s of Object.values(world.structures)) {
    cleared += clearInside(world, s, '', step);
    // The team keeps the structure, so what it surrounds is opened for them.
    for (const star of lockedStars(world, s.stars)) {
      world.stars[star.id] = { p: clicksNeeded(star), f: 0, u: 1 };
      world.runUnlocked++;
      cleared++;
    }
  }
  if (cleared > 0) recordBest(world);
  return cleared > 0;
}

/** Checks everything before touching the world, so a refusal changes nothing. */
function act(world: World, action: Action, ctx: ActionContext, step: Step): ErrorCode | null {
  const { events, changes } = step;
  const by = ctx.playerId;

  switch (action.t) {
    case 'click': {
      const star = starAt(world.seed, action.star);
      if (!star) return 'no_star';
      if (isUnlocked(world, star.id)) {
        if (!Object.values(world.links).some((l) => l.a === star.id || l.b === star.id)) return 'unlinked';
        const amount = harvestValue(world, star);
        world.starlight += amount;
        changes.meta = true;
        events.push({ t: 'earned', star: star.id, by, amount });
        return null;
      }
      const reach = REACH + 20 * world.upgrades.reach;
      const near = starsIn(world.seed, star.x - reach, star.y - reach, star.x + reach, star.y + reach);
      if (!near.some((s) => isUnlocked(world, s.id) && dist(s, star) <= reach)) return 'too_far';
      events.push({ t: 'clicked', star: star.id, by });
      if (addClicks(world, star.id, clickPower(world), 0, changes)) {
        events.push({ t: 'unlocked', star: star.id, by });
        retarget(world, changes);
      }
      return null;
    }
    case 'link': {
      const problem = linkProblem(world, action.a, action.b);
      if (problem) return problem;
      if (lockedInside(world, action.a, action.b) > 0) return 'locked_inside';
      const cost = linkCost(world, action.a, action.b);
      if (cost > world.starlight) return 'poor';
      const link: Link = {
        id: world.nextId++, a: Math.min(action.a, action.b), b: Math.max(action.a, action.b), by, paid: cost,
      };
      world.links[link.id] = link;
      world.starlight -= cost;
      changes.links.add(link.id);
      changes.meta = true;
      events.push({ t: 'woven', link: link.id, by });
      for (const face of newFaces(world, link.id)) {
        const weavers = new Set(face.links.map((id) => world.links[id]!.by)).size;
        const structure: Structure = { id: world.nextId++, ...face, weavers, target: null, buildings: [] };
        world.structures[structure.id] = structure;
        changes.structures.add(structure.id);
        clearInside(world, face, by, step);
        events.push({ t: 'structure', id: structure.id, weavers });
      }
      retarget(world, changes);
      return null;
    }
    case 'unravel': {
      const link = world.links[action.link];
      if (!link) return 'no_link';
      if (link.by !== by && !isLongGone(world, link.by, ctx.now)) return 'not_yours';
      delete world.links[link.id];
      world.starlight += 0.5 * link.paid;
      changes.links.add(link.id);
      changes.meta = true;
      events.push({ t: 'unravelled', a: link.a, b: link.b, by });
      for (const s of Object.values(world.structures)) {
        if (!s.links.includes(link.id)) continue;
        const refund = s.buildings.reduce((total, b) => total + b.spent, 0);
        world.starlight += refund;
        delete world.structures[s.id];
        changes.structures.add(s.id);
        events.push({ t: 'dissolved', id: s.id, refund });
      }
      return null;
    }
    case 'name': {
      const name = action.name.trim();
      if (!name || name.length > 24) return 'not_ready';
      world.teamName = name;
      changes.meta = true;
      return null;
    }
    default:
      return 'not_ready';
  }
}

export function apply(world: World, action: Action, ctx: ActionContext): ApplyResult {
  const step = advance(world, ctx.now);
  const error = act(world, action, ctx, step);
  if (error) return { ok: false, error };
  if (!world.runPlayers.includes(ctx.playerId)) {
    world.runPlayers.push(ctx.playerId);
    step.changes.meta = true;
  }
  recordBest(world);
  return { ok: true, ...step };
}

export function join(world: World, p: { id: PlayerId; name: string }, now: number): Step & { away: Away | null } {
  const step = advance(world, now);
  if (world.connected.includes(p.id)) return { ...step, away: null };

  const existing = world.players[p.id];
  if (!existing && Object.keys(world.players).length >= ROSTER) {
    const [longest] = Object.values(world.players)
      .filter((x) => !world.connected.includes(x.id))
      .sort((a, b) => a.lastSeenAt - b.lastSeenAt);
    if (longest) {
      delete world.players[longest.id];
      step.changes.players.add(longest.id);
    }
  }
  const held = new Set(world.connected.map((id) => world.players[id]?.color));
  const rostered = new Set(Object.values(world.players).filter((x) => x.id !== p.id).map((x) => x.color));
  const color =
    existing && !held.has(existing.color)
      ? existing.color
      : (COLORS.find((c) => !held.has(c) && !rostered.has(c)) ?? COLORS.find((c) => !held.has(c)) ?? 0);

  let away: Away | null = null;
  const gone = world.away;
  if (world.connected.length === 0 && gone && (gone.earned > 0 || gone.unlocked > 0) && now - gone.since >= AWAY_REPORT_MS) {
    away = { amount: gone.earned, unlocked: gone.unlocked, ms: now - gone.since };
  }
  world.players[p.id] = { id: p.id, name: p.name, color, lastSeenAt: now, lastSeq: existing?.lastSeq ?? 0 };
  world.connected.push(p.id);
  world.away = null;
  step.changes.players.add(p.id);
  step.changes.meta = true;
  step.events.push({ t: 'join', by: p.id });
  return { ...step, away };
}

export function leave(world: World, playerId: PlayerId, now: number): Step {
  const step = advance(world, now);
  const player = world.players[playerId];
  if (!player || !world.connected.includes(playerId)) return step;
  world.connected = world.connected.filter((id) => id !== playerId);
  player.lastSeenAt = now;
  if (world.connected.length === 0) world.away = { since: world.simAt, earned: 0, unlocked: 0 };
  step.changes.players.add(playerId);
  step.changes.meta = true;
  step.events.push({ t: 'leave', by: playerId });
  return step;
}
