import { z } from 'zod';
import { CELL, GRID } from './balance.ts';
import type {
  Action, ErrorCode, GameEvent, Link, PlayerId, PlayerInfo, StarId, StarState, Structure, World,
} from './types.ts';

export const PROTOCOL_VERSION = 2;

/** The entries that changed; null marks a removed one. `meta` holds the other World fields. */
export interface Delta {
  stars: Record<string, StarState | null>;
  links: Record<string, Link | null>;
  structures: Record<string, Structure | null>;
  players: Record<string, PlayerInfo | null>;
  meta: Partial<World> | null;
}

export type ClientMsg =
  | { t: 'hello'; v: number; code: string; token: string | null; name: string } // name trimmed, 1-16
  | { t: 'action'; seq: number; run: number; action: Action }
  | { t: 'resync' }
  | { t: 'presence'; x: number; y: number; drag: StarId | null } // drag = star the ghost line starts at
  | { t: 'ping'; star: StarId }
  | { t: 'emote'; emote: number }; // 0..5

export type ServerMsg =
  | {
      t: 'welcome'; playerId: PlayerId; token: string; code: string; serverNow: number; lastSeq: number;
      rev: number; world: World; away: { amount: number; unlocked: number; ms: number } | null;
    }
  // ack = receiver's last processed seq
  | { t: 'delta'; serverNow: number; rev: number; ack: number; delta: Delta }
  | { t: 'world'; serverNow: number; rev: number; ack: number; world: World }
  | { t: 'events'; events: GameEvent[] }
  | { t: 'reject'; seq: number; error: ErrorCode | 'rate_limited' }
  | { t: 'presence'; playerId: PlayerId; x: number; y: number; drag: StarId | null }
  | { t: 'ping'; playerId: PlayerId; star: StarId }
  | { t: 'emote'; playerId: PlayerId; emote: number }
  | { t: 'error'; code: 'version' | 'not_found' | 'full' | 'bad_message' };

/** Brings a copy of the world up to date in place. */
export function applyDelta(world: World, delta: Delta): void {
  const merge = <T>(into: Record<string, T>, from: Record<string, T | null>) => {
    for (const [key, value] of Object.entries(from)) {
      if (value === null) delete into[key];
      else into[key] = value;
    }
  };
  merge(world.stars, delta.stars);
  merge(world.links, delta.links);
  merge(world.structures, delta.structures);
  merge(world.players, delta.players);
  if (delta.meta) Object.assign(world, delta.meta);
}

const index = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const coordinate = z.number().min(-GRID * CELL).max(GRID * CELL);
const building = z.enum(['pulsar', 'prism', 'spindle', 'booster']);
const upgrade = z.enum(['click', 'auto', 'yield', 'reach', 'start']);

const action: z.ZodType<Action> = z.discriminatedUnion('t', [
  z.object({ t: z.literal('click'), star: index }),
  z.object({ t: z.literal('link'), a: index, b: index }),
  z.object({ t: z.literal('unravel'), link: index }),
  z.object({ t: z.literal('build'), structure: index, kind: building }),
  z.object({ t: z.literal('improve'), structure: index, slot: index }),
  z.object({ t: z.literal('demolish'), structure: index, slot: index }),
  z.object({ t: z.literal('prestige') }),
  z.object({ t: z.literal('buy'), upgrade }),
  z.object({ t: z.literal('name'), name: z.string().trim().min(1).max(24) }),
]);

export const clientMsg: z.ZodType<ClientMsg> = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('hello'),
    v: z.number(),
    code: z.string().max(32),
    token: z.string().max(128).nullable(),
    name: z.string().trim().min(1).max(16),
  }),
  z.object({ t: z.literal('action'), seq: index, run: index, action }),
  z.object({ t: z.literal('resync') }),
  z.object({ t: z.literal('presence'), x: coordinate, y: coordinate, drag: index.nullable() }),
  z.object({ t: z.literal('ping'), star: index }),
  z.object({ t: z.literal('emote'), emote: z.number().int().min(0).max(5) }),
]);
