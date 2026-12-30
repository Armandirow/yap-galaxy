import { ABSENT_MS, COMET, OFFLINE } from './balance.ts';
import { findCycle, linkProblem, weavers } from './constellations.ts';
import { harvestValue, lightCost, linkCost, production } from './economy.ts';
import { generateSky } from './sky.ts';
import type { Action, Constellation, ErrorCode, GameEvent, Link, PlayerId, RoomState } from './types.ts';

export type Step = { state: RoomState; events: GameEvent[] };
export type ApplyResult = ({ ok: true } & Step) | { ok: false; error: ErrorCode };
export type ActionContext = { playerId: PlayerId; now: number };
export type Away = { amount: number; ms: number };

const COLORS = [0, 1, 2, 3, 4, 5];
const AWAY_REPORT_MS = 60_000;

export function createRoom(seed: number, now: number): RoomState {
  return {
    schemaVersion: 1, seed, skyIndex: 0, starlight: 0,
    stars: generateSky(seed, 0), links: [], constellations: [],
    upgrades: { brighter: 0, longer: 0, keen: 0 }, novas: 0, nextId: 1,
    players: {}, connected: [],
    simAt: now, away: null,
    comet: null, nextCometAt: now + COMET.maxMs, cometCount: 0,
    vote: null, remnants: [],
  };
}

export function advance(state: RoomState, now: number): Step {
  const simAt = Math.max(state.simAt, now);
  let { starlight, away } = state;
  if (state.connected.length > 0) {
    starlight += (production(state) * (simAt - state.simAt)) / 1000;
  } else if (away) {
    const ms = Math.max(0, Math.min(simAt, away.since + OFFLINE.capMs) - state.simAt);
    const gain = (production(state) * ms * OFFLINE.rate) / 1000;
    starlight += gain;
    away = { since: away.since, earned: away.earned + gain };
  }
  return { state: { ...state, starlight, away, simAt }, events: [] };
}

function act(state: RoomState, action: Action, ctx: ActionContext): ApplyResult {
  const by = ctx.playerId;
  const fail = (error: ErrorCode): ApplyResult => ({ ok: false, error });
  const ok = (next: Partial<RoomState>, events: GameEvent[]): ApplyResult =>
    ({ ok: true, state: { ...state, ...next }, events });

  switch (action.t) {
    case 'harvest': {
      const star = state.stars[action.star];
      if (!star) return fail('no_star');
      if (!star.lit) return fail('unlit');
      const amount = harvestValue(state, star.id);
      return ok({ starlight: state.starlight + amount }, [{ t: 'harvested', star: star.id, by, amount }]);
    }
    case 'light': {
      const star = state.stars[action.star];
      if (!star) return fail('no_star');
      if (star.lit) return fail('already_lit');
      const cost = lightCost(state);
      if (cost > state.starlight) return fail('poor');
      const stars = state.stars.map((s) => (s.id === star.id ? { ...s, lit: true } : s));
      return ok({ stars, starlight: state.starlight - cost }, [{ t: 'lit', star: star.id, by }]);
    }
    case 'link': {
      const problem = linkProblem(state, action.a, action.b);
      if (problem) return fail(problem);
      const cost = linkCost(state, action.a, action.b);
      if (cost > state.starlight) return fail('poor');
      const cycle = findCycle(state.links, action.a, action.b);
      const link: Link = {
        id: state.nextId, a: Math.min(action.a, action.b), b: Math.max(action.a, action.b), by, paid: cost,
      };
      const next: Partial<RoomState> = {
        links: [...state.links, link], starlight: state.starlight - cost, nextId: state.nextId + 1,
      };
      const events: GameEvent[] = [{ t: 'woven', link: link.id, by }];
      if (cycle && !hasStarSet(state.constellations, cycle.stars)) {
        const shape: Constellation = { id: state.nextId + 1, stars: cycle.stars, links: [...cycle.links, link.id] };
        next.constellations = [...state.constellations, shape];
        next.nextId = state.nextId + 2;
        const count = weavers({ ...state, links: next.links! }, shape);
        events.push({ t: 'constellation', id: shape.id, weavers: count });
      }
      return ok(next, events);
    }
    case 'unravel': {
      const link = state.links.find((l) => l.id === action.link);
      if (!link) return fail('no_link');
      if (link.by !== by && !isLongGone(state, link.by, ctx.now)) return fail('not_yours');
      return ok(
        {
          links: state.links.filter((l) => l.id !== link.id),
          constellations: state.constellations.filter((c) => !c.links.includes(link.id)),
          starlight: state.starlight + 0.5 * link.paid,
        },
        [{ t: 'unravelled', a: link.a, b: link.b, by }],
      );
    }
    default:
      return fail('not_ready');
  }
}

function hasStarSet(shapes: Constellation[], stars: number[]): boolean {
  const key = (ids: number[]) => [...ids].sort((a, b) => a - b).join();
  const wanted = key(stars);
  return shapes.some((c) => key(c.stars) === wanted);
}

function isLongGone(state: RoomState, id: PlayerId, now: number): boolean {
  if (state.connected.includes(id)) return false;
  const player = state.players[id];
  return !player || now - player.lastSeenAt >= ABSENT_MS;
}

export function apply(state: RoomState, action: Action, ctx: ActionContext): ApplyResult {
  const advanced = advance(state, ctx.now);
  const result = act(advanced.state, action, ctx);
  return result.ok ? { ...result, events: [...advanced.events, ...result.events] } : result;
}

export function join(state: RoomState, p: { id: PlayerId; name: string }, now: number): Step & { away: Away | null } {
  const { state: current, events } = advance(state, now);
  if (current.connected.includes(p.id)) return { state: current, events, away: null };

  const existing = current.players[p.id];
  const held = new Set(current.connected.map((id) => current.players[id]?.color));
  const rostered = new Set(Object.values(current.players).filter((x) => x.id !== p.id).map((x) => x.color));
  const color =
    existing && !held.has(existing.color)
      ? existing.color
      : (COLORS.find((c) => !held.has(c) && !rostered.has(c)) ?? COLORS.find((c) => !held.has(c)) ?? 0);

  let away: Away | null = null;
  const gone = current.away;
  if (current.connected.length === 0 && gone && gone.earned > 0 && now - gone.since >= AWAY_REPORT_MS) {
    away = { amount: gone.earned, ms: now - gone.since };
  }
  const player = { id: p.id, name: p.name, color, lastSeenAt: now, lastSeq: existing?.lastSeq ?? 0 };
  return {
    state: {
      ...current,
      players: { ...current.players, [p.id]: player },
      connected: [...current.connected, p.id],
      away: null,
    },
    events: [...events, { t: 'join', by: p.id }],
    away,
  };
}

export function leave(state: RoomState, playerId: PlayerId, now: number): Step {
  const { state: current, events } = advance(state, now);
  const player = current.players[playerId];
  if (!player || !current.connected.includes(playerId)) return { state: current, events };
  const connected = current.connected.filter((id) => id !== playerId);
  return {
    state: {
      ...current,
      connected,
      players: { ...current.players, [playerId]: { ...player, lastSeenAt: now } },
      away: connected.length === 0 ? { since: current.simAt, earned: 0 } : current.away,
    },
    events: [...events, { t: 'leave', by: playerId }],
  };
}
