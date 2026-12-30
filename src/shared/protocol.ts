import { z } from 'zod';
import type { Action, ErrorCode, GameEvent, PlayerId, RoomState } from './types.ts';

export const PROTOCOL_VERSION = 1;

export type ClientMsg =
  | { t: 'hello'; v: number; code: string; token: string | null; name: string } // name trimmed, 1-16
  | { t: 'action'; seq: number; action: Action }
  | { t: 'presence'; x: number; y: number; drag: number | null } // drag = star the ghost line starts at
  | { t: 'ping'; star: number }
  | { t: 'emote'; emote: number }; // 0..5

export type ServerMsg =
  | {
      t: 'welcome'; playerId: PlayerId; token: string; code: string; serverNow: number; lastSeq: number;
      state: RoomState; away: { amount: number; ms: number } | null;
    }
  | { t: 'snapshot'; serverNow: number; ack: number; state: RoomState } // ack = receiver's last processed seq
  | { t: 'events'; events: GameEvent[] }
  | { t: 'reject'; seq: number; error: ErrorCode | 'rate_limited' }
  | { t: 'presence'; playerId: PlayerId; x: number; y: number; drag: number | null }
  | { t: 'ping'; playerId: PlayerId; star: number }
  | { t: 'emote'; playerId: PlayerId; emote: number }
  | { t: 'error'; code: 'version' | 'not_found' | 'full' | 'bad_message' };

const index = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

const action: z.ZodType<Action> = z.discriminatedUnion('t', [
  z.object({ t: z.literal('harvest'), star: index }),
  z.object({ t: z.literal('light'), star: index }),
  z.object({ t: z.literal('link'), a: index, b: index }),
  z.object({ t: z.literal('unravel'), link: index }),
  z.object({ t: z.literal('upgrade'), id: z.enum(['brighter', 'longer', 'keen']) }),
  z.object({ t: z.literal('comet'), id: index }),
  z.object({ t: z.literal('collapse') }),
  z.object({ t: z.literal('vote') }),
]);

export const clientMsg: z.ZodType<ClientMsg> = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('hello'),
    v: z.number(),
    code: z.string().max(32),
    token: z.string().max(128).nullable(),
    name: z.string().trim().min(1).max(16),
  }),
  z.object({ t: z.literal('action'), seq: index, action }),
  z.object({ t: z.literal('presence'), x: z.number(), y: z.number(), drag: index.nullable() }),
  z.object({ t: z.literal('ping'), star: index }),
  z.object({ t: z.literal('emote'), emote: z.number().int().min(0).max(5) }),
]);
