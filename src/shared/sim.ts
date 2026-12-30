import { ABSENT_MS, BUILDINGS, MICRO, OFFLINE, REACH } from './balance.ts';
import { levelCost, slotsOf } from './buildings.ts';
import { clickPower, harvestValue, production } from './economy.ts';
import { aim, pulse, reachable } from './generator.ts';
import { linkCost, linkProblem, structurePoints } from './links.ts';
import { clicksNeeded, starAt, starsIn } from './map.ts';
import { startingSky, stellarGain, upgradeCost } from './prestige.ts';
import { rng } from './rng.ts';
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
/** Where the count of who played a run stops, so the list stays small on the wire. */
const ROSTER_RUN = 100;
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
  return {
    schemaVersion: 2, seed, teamName, starlight: 0, simAt: now, nextId: 1,
    stars: startingSky(seed, 0), links: {}, structures: {}, players: {}, connected: [], away: null,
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

/** Runs the click generators over a stretch of time; returns the stars they opened. */
function generate(world: World, from: number, to: number, rate: number, changes: Changes): StarId[] {
  return pulse(world, from, to, rate,
    (star, clicks) => addClicks(world, star, clicks, 0, changes),
    (structure) => changes.structures.add(structure));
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
    const opened = generate(world, from, to, 1, changes);
    for (const star of opened) events.push({ t: 'unlocked', star, by: null });
    if (opened.length > 0) recordBest(world);
  } else if (world.away) {
    const ms = Math.max(0, Math.min(to, world.away.since + OFFLINE.capMs) - from);
    if (ms === 0) return { events, changes };
    const earned = (production(world) * ms * OFFLINE.rate) / 1000;
    world.starlight += earned;
    world.away.earned += earned;
    // Nobody is there to watch, so the unlocks are only counted.
    world.away.unlocked += generate(world, from, from + ms, OFFLINE.rate, changes).length;
    recordBest(world);
    changes.meta = true;
  }
  return { events, changes };
}

/** Its weaver can take a link back; so can anyone once the weaver has been away for long. */
export function canUnravel(world: World, link: Link, by: PlayerId, now: number): boolean {
  if (link.by === by) return true;
  if (world.connected.includes(link.by)) return false;
  const weaver = world.players[link.by];
  return !weaver || now - weaver.lastSeenAt >= ABSENT_MS;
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
      if (!reachable(world, star)) return 'too_far';
      events.push({ t: 'clicked', star: star.id, by });
      if (addClicks(world, star.id, clickPower(world), 0, changes)) {
        events.push({ t: 'unlocked', star: star.id, by });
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
      return null;
    }
    case 'unravel': {
      const link = world.links[action.link];
      if (!link) return 'no_link';
      if (!canUnravel(world, link, by, ctx.now)) return 'not_yours';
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
    case 'build':
    case 'improve':
    case 'demolish': {
      const s = world.structures[action.structure];
      if (!s) return 'no_structure';
      if (action.t === 'demolish') {
        const gone = s.buildings[action.slot];
        if (!gone) return 'no_slot';
        s.buildings.splice(action.slot, 1);
        world.starlight += 0.5 * gone.spent;
      } else {
        const old = action.t === 'improve' ? s.buildings[action.slot] : undefined;
        if (action.t === 'improve' ? !old : s.buildings.length >= slotsOf(s.stars.length)) return 'no_slot';
        const kind = action.t === 'improve' ? old!.kind : action.kind;
        const level = (old?.level ?? 0) + 1;
        if (level > BUILDINGS[kind].levels) return 'maxed';
        const cost = levelCost(kind, level);
        if (cost > world.starlight) return 'poor';
        world.starlight -= cost;
        if (old) Object.assign(old, { level, spent: old.spent + cost });
        else s.buildings.push({ kind, level, spent: cost });
        events.push({ t: 'built', structure: s.id, kind, by });
      }
      aim(world, s);
      changes.structures.add(s.id);
      changes.meta = true;
      return null;
    }
    case 'prestige': {
      const gain = stellarGain(world);
      if (gain < 1) return 'not_ready';
      recordBest(world);
      world.stellar += gain;
      world.prestiges++;
      world.seed = Math.floor(rng(world.seed, world.prestiges)() * 0x1_0000_0000);
      world.stars = startingSky(world.seed, world.upgrades.start);
      world.links = {};
      world.structures = {};
      world.starlight = 0;
      world.runUnlocked = 0;
      world.runPlayers = [];
      // Nothing of the old sky is left to patch: whoever holds a copy needs the whole world again.
      changes.meta = true;
      events.push({ t: 'prestiged', by, gain });
      return null;
    }
    case 'buy': {
      const cost = upgradeCost(world, action.upgrade);
      if (cost === null) return 'maxed';
      if (cost > world.stellar) return 'no_stellar';
      world.stellar -= cost;
      world.upgrades[action.upgrade]++;
      changes.meta = true;
      events.push({ t: 'bought', upgrade: action.upgrade, by });
      return null;
    }
    case 'name': {
      const name = action.name.trim();
      if (!name || name.length > 24) return 'not_ready';
      world.teamName = name;
      changes.meta = true;
      return null;
    }
  }
}

export function apply(world: World, action: Action, ctx: ActionContext): ApplyResult {
  const step = advance(world, ctx.now);
  const error = act(world, action, ctx, step);
  if (error) return { ok: false, error };
  // Ending a run is not playing the new one.
  if (action.t !== 'prestige' && world.runPlayers.length < ROSTER_RUN && !world.runPlayers.includes(ctx.playerId)) {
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
