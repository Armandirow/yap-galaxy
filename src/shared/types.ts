export type StarId = number; // (i + 4096) * 8192 + (j + 4096)
export type PlayerId = string;
export type Magnitude = 1 | 2 | 4;
export type BuildingKind = 'pulsar' | 'prism' | 'spindle' | 'booster';
export type UpgradeId = 'click' | 'auto' | 'yield' | 'reach' | 'start';
export interface Star { id: StarId; x: number; y: number; mag: Magnitude } // generated, never stored
/** p: whole clicks received; f: millionths of the next one. */
export interface StarState { p: number; f: number; u: 0 | 1 }
export interface Link { id: number; a: StarId; b: StarId; by: PlayerId; paid: number } // a < b
export interface Building { kind: BuildingKind; level: number; spent: number }
export interface Structure {
  id: number; stars: StarId[]; links: number[]; weavers: number;
  target: StarId | null; buildings: Building[];
} // stars in cycle order
export interface PlayerInfo { id: PlayerId; name: string; color: number; lastSeenAt: number; lastSeq: number } // color 0..5
export interface RunRecord { unlocked: number; largest: number; players: number }
export interface World {
  schemaVersion: 2; seed: number; teamName: string; starlight: number; simAt: number; nextId: number;
  stars: Record<string, StarState>; links: Record<string, Link>; structures: Record<string, Structure>;
  players: Record<PlayerId, PlayerInfo>; connected: PlayerId[];
  away: { since: number; earned: number; unlocked: number } | null;
  stellar: number; upgrades: Record<UpgradeId, number>; prestiges: number; // prestiges is the run number
  runUnlocked: number; runPlayers: PlayerId[]; best: RunRecord;
}
/** What a step touched; `meta` stands for every World field not listed here. */
export interface Changes {
  stars: Set<StarId>; links: Set<number>; structures: Set<number>;
  players: Set<PlayerId>; meta: boolean;
}
export type Action =
  | { t: 'click'; star: StarId } | { t: 'link'; a: StarId; b: StarId } | { t: 'unravel'; link: number }
  | { t: 'build'; structure: number; kind: BuildingKind } | { t: 'improve'; structure: number; slot: number }
  | { t: 'demolish'; structure: number; slot: number }
  | { t: 'prestige' } | { t: 'buy'; upgrade: UpgradeId } | { t: 'name'; name: string };
export type ErrorCode = 'no_star' | 'no_link' | 'same_star' | 'locked' | 'too_far' | 'unlinked' | 'exists'
  | 'too_long' | 'blocked' | 'crosses' | 'inside' | 'locked_inside' | 'poor' | 'not_yours' | 'no_structure' | 'no_slot'
  | 'maxed' | 'not_ready' | 'no_stellar' | 'stale';
export type GameEvent =
  | { t: 'clicked'; star: StarId; by: PlayerId } | { t: 'earned'; star: StarId; by: PlayerId; amount: number }
  | { t: 'unlocked'; star: StarId; by: PlayerId | null } // null = a structure
  | { t: 'woven'; link: number; by: PlayerId } | { t: 'structure'; id: number; weavers: number }
  | { t: 'unravelled'; a: StarId; b: StarId; by: PlayerId } | { t: 'dissolved'; id: number; refund: number }
  | { t: 'built'; structure: number; kind: BuildingKind; by: PlayerId }
  | { t: 'bought'; upgrade: UpgradeId; by: PlayerId } | { t: 'prestiged'; by: PlayerId; gain: number }
  | { t: 'join'; by: PlayerId } | { t: 'leave'; by: PlayerId };
