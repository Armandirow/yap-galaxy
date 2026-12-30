export type PlayerId = string;
export type Magnitude = 1 | 2 | 4;
export type UpgradeId = 'brighter' | 'longer' | 'keen';
export interface Star { id: number; x: number; y: number; mag: Magnitude; lit: boolean }
export interface Link { id: number; a: number; b: number; by: PlayerId; paid: number } // a < b
export interface Constellation { id: number; stars: number[]; links: number[] } // stars in cycle order
export interface PlayerInfo { id: PlayerId; name: string; color: number; lastSeenAt: number; lastSeq: number } // color 0..5
export interface Comet { id: number; spawnedAt: number; endsAt: number; y: number; participants: PlayerId[] }
export interface CollapseVote { expiresAt: number; yes: PlayerId[] }
export interface Remnant { sky: number; points: [number, number][] }
export interface RoomState {
  schemaVersion: 1; seed: number; skyIndex: number; starlight: number;
  stars: Star[]; links: Link[]; constellations: Constellation[];
  upgrades: Record<UpgradeId, number>; novas: number; nextId: number;
  players: Record<PlayerId, PlayerInfo>; connected: PlayerId[];
  simAt: number; away: { since: number; earned: number } | null;
  comet: Comet | null; nextCometAt: number; cometCount: number;
  vote: CollapseVote | null; remnants: Remnant[];
}
export type Action =
  | { t: 'harvest'; star: number } | { t: 'light'; star: number }
  | { t: 'link'; a: number; b: number } | { t: 'unravel'; link: number }
  | { t: 'upgrade'; id: UpgradeId } | { t: 'comet'; id: number }
  | { t: 'collapse' } | { t: 'vote' };
export type ErrorCode = 'no_star' | 'no_link' | 'same_star' | 'unlit' | 'already_lit' | 'exists'
  | 'too_long' | 'blocked' | 'crosses' | 'poor' | 'not_yours' | 'maxed' | 'not_ready' | 'no_comet' | 'no_vote';
export type GameEvent =
  | { t: 'harvested'; star: number; by: PlayerId; amount: number }
  | { t: 'lit'; star: number; by: PlayerId }
  | { t: 'woven'; link: number; by: PlayerId }
  | { t: 'constellation'; id: number; weavers: number }
  | { t: 'unravelled'; a: number; b: number; by: PlayerId }
  | { t: 'bought'; id: UpgradeId; by: PlayerId }
  | { t: 'cometSpawn'; id: number } | { t: 'cometJoin'; by: PlayerId }
  | { t: 'cometEnd'; reward: number; participants: number }
  | { t: 'voteStart'; by: PlayerId } | { t: 'voteFailed' } | { t: 'collapsed'; sky: number }
  | { t: 'join'; by: PlayerId } | { t: 'leave'; by: PlayerId };
