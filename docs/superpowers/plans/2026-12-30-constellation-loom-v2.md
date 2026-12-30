# Constellation Loom v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:executing-plans and implement every task yourself in this session. Do not dispatch implementation subagents. After the last task, run exactly one final review of the whole branch with a single subagent on model `opus`, then fix its findings. Never use a Fable model. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Turn the built first half into an endless, click-to-unlock sky with working structures, buildings, prestige and a team scoreboard.

**Architecture:** The sky is generated from a seed by cell; only touched stars are stored. The one Node process mutates the room's world in place through the pure simulation, which records what changed; those entries go out as deltas. SQLite stores one JSON blob per room.

**Tech Stack:** unchanged: Node ≥ 24, pnpm, TypeScript `~5.9`, Svelte 5, Vite 8, PixiJS 8, ws 8, zod 4, `node:sqlite`, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-30-constellation-loom-v2-design.md`, which supersedes `…-constellation-loom-design.md` where they differ. Read both. Paths are relative to the project root.

**Starting point:** tasks 1-8 of `2026-12-30-constellation-loom.md` are built and committed (`258ad52`). Its tasks 9-13 are **replaced** by this plan. Read `.superpowers/sdd/2026-12-30-constellation-loom/progress.md` for earlier rulings (time-based action `seq`, events held until the next state message, strictPort with `VITE_PORT` because another project may hold 5174).

## Global Constraints

- TypeScript `~5.9`, never 7. No new runtime dependencies.
- The server runs `.ts` with Node type stripping: relative imports end in `.ts`; no enums, namespaces or parameter properties.
- `src/shared` is pure: no I/O, no `Date.now()`, no `Math.random()`. Time and seed are arguments.
- Star positions and click progress use integer arithmetic only.
- Owner amendment 2: no link stays inside a structure (removed, full refund, `repair` on load); a link closing a loop around locked stars is refused (`locked_inside`); creatures are drawn inside their loop (`scene/shape.ts`).
- Buildings as built: `buildings.ts`, `generator.ts`; kinds `pulsar` (click generator, 20 levels, pulses every 5 s), `booster`, `prism`, `spindle`. See the spec; no Pulsar reach bonus.
- Owner feedback after the stage 1 try (overrides Tasks 3, 8 and 9 below): bands of 240 units with 3, 10, 50, 300, 2000, 12000 then ×6; no auto-charge (no `chargeRate`, `chargeReach`, `CHARGE_*`, structure target); production `0.2 × (N − 2)²`; only the click generator clicks by itself; pacing test run with `pnpm test:pacing` at milestones, e2e too; deploy only when a whole task is done.
- Owner amendment (stage 1): unlock clicks are a stepped exponential by distance band (3, 10, 50, then ×4, capped at 1e12). Progress is whole clicks `p` plus millionths `f`, because 1e12 clicks in millionths would not stay an exact integer.
- The server is the only writer of state. Clients send intentions, never amounts.
- Plain numbers; all number display through `src/shared/format.ts`. Costs stay polynomial or bounded.
- Ports: server 8788, Vite dev 5174. Max 6 connected players. Inbound messages ≤ 4 KB, zod-validated.
- All art drawn by code, all sound synthesized. Touch targets ≥ 44 px. Particles ≤ 600 desktop / 200 phone. DPR ≤ 2. ≤ 24 voices. Initial JS < 300 KB gzipped.
- Layout and drawing tasks: no TDD; verify with `pnpm check`, tests and a browser.
- Commit at the end of every task. No migration of v1 rooms.

## Review Focus

1. A click or link sent just before another player prestiges arrives after: it is dropped, nothing lands in the new sky. (Task 4, Task 10)
2. A room left 8 h with many structures loads quickly and gives the same result as if it had ticked all along. (Task 3, Task 7)
3. Odd loops (dead-end spurs, figure-eight touching at one star, a loop around an existing structure): no overlapping structures, no hang. (Task 2)
4. A phone hold-to-repeat interrupted by a second finger, `pointercancel` or app switch stops clicking. (Task 5)
5. A very explored sky (5 000 touched stars, 2 000 links): a click still processes in a few ms and deltas stay small. (Task 4)

## File Map

```
src/shared/  types.ts balance.ts rng.ts format.ts protocol.ts
             map.ts links.ts structures.ts economy.ts sim.ts board.ts
             (delete sky.ts, constellations.ts, geometry.ts once nothing imports them;
              geometry helpers may move into links.ts or stay)
src/server/  index.ts server.ts room.ts identity.ts limits.ts static.ts db.ts
src/client/  lib/{net,game.svelte,settings.svelte,players,messages}.ts
             scene/{Scene,camera,gesture,view,starsLayer,linksLayer,structuresLayer,particles,presence}.ts
             audio/  ui/{…,Dock,StructurePanel,PrestigeDialog,UpgradesTab,TeamTab,Board,Away}.svelte
```

## Shared contract

Every task uses these names exactly. Written into `types.ts` in Task 1.

```ts
export type StarId = number;            // (i + 4096) * 8192 + (j + 4096)
export type PlayerId = string;
export type Magnitude = 1 | 2 | 4;
export type BuildingKind = 'pulsar' | 'prism' | 'spindle';
export type UpgradeId = 'click' | 'auto' | 'yield' | 'reach' | 'start';
export interface Star { id: StarId; x: number; y: number; mag: Magnitude }   // generated, never stored
export interface StarState { p: number; f: number; u: 0 | 1 } // whole clicks, millionths of the next
export interface Link { id: number; a: StarId; b: StarId; by: PlayerId; paid: number }  // a < b
export interface Building { kind: BuildingKind; level: 1 | 2 | 3; spent: number }
export interface Structure { id: number; stars: StarId[]; links: number[]; weavers: number;
  target: StarId | null; buildings: Building[] }       // stars in cycle order
export interface PlayerInfo { id: PlayerId; name: string; color: number; lastSeenAt: number; lastSeq: number }
export interface RunRecord { unlocked: number; largest: number; players: number }
export interface World {
  schemaVersion: 2; seed: number; teamName: string; starlight: number; simAt: number; nextId: number;
  stars: Record<string, StarState>; links: Record<string, Link>; structures: Record<string, Structure>;
  players: Record<PlayerId, PlayerInfo>; connected: PlayerId[];
  away: { since: number; earned: number; unlocked: number } | null;
  stellar: number; upgrades: Record<UpgradeId, number>; prestiges: number;   // prestiges is the run number
  runUnlocked: number; runPlayers: PlayerId[]; best: RunRecord;
}
export interface Changes { stars: Set<StarId>; links: Set<number>; structures: Set<number>;
  players: Set<PlayerId>; meta: boolean }              // meta = every World field not listed above
export type Action =
  | { t: 'click'; star: StarId } | { t: 'link'; a: StarId; b: StarId } | { t: 'unravel'; link: number }
  | { t: 'build'; structure: number; kind: BuildingKind } | { t: 'improve'; structure: number; slot: number }
  | { t: 'demolish'; structure: number; slot: number }
  | { t: 'prestige' } | { t: 'buy'; upgrade: UpgradeId } | { t: 'name'; name: string };
export type ErrorCode = 'no_star' | 'no_link' | 'same_star' | 'locked' | 'too_far' | 'unlinked' | 'exists'
  | 'too_long' | 'blocked' | 'crosses' | 'inside' | 'poor' | 'not_yours' | 'no_structure' | 'no_slot'
  | 'maxed' | 'not_ready' | 'stale';
export type GameEvent =
  | { t: 'clicked'; star: StarId; by: PlayerId } | { t: 'earned'; star: StarId; by: PlayerId; amount: number }
  | { t: 'unlocked'; star: StarId; by: PlayerId | null }          // null = a structure
  | { t: 'woven'; link: number; by: PlayerId } | { t: 'structure'; id: number; weavers: number }
  | { t: 'unravelled'; a: StarId; b: StarId; by: PlayerId } | { t: 'dissolved'; id: number; refund: number }
  | { t: 'built'; structure: number; kind: BuildingKind; by: PlayerId }
  | { t: 'bought'; upgrade: UpgradeId; by: PlayerId } | { t: 'prestiged'; by: PlayerId; gain: number }
  | { t: 'join'; by: PlayerId } | { t: 'leave'; by: PlayerId };
```

---

## Stage 1: the endless sky

### Task 1: Map and link rules

**Files:** Create `src/shared/{map,links}.ts`, `test/shared/{map,links}.test.ts`; modify `types.ts`, `balance.ts` (add, keep old exports until Task 3; in `types.ts` add only the new names here and replace `Action`, `ErrorCode`, `GameEvent` and `RoomState` in Task 3).
**Produces:**
- `balance.ts`: `CELL=120`, `JITTER=20`, `GRID=4096`, `LINK_MAX=260`, `CLEARANCE=14`, `REACH=260`, `UNLOCK_BAND=360`, `UNLOCK_TABLE=[3,10,50]`, `UNLOCK_GROWTH=4`, `UNLOCK_CAP=1e12`, `HARVEST_RING=600`, `LINK_DIVISOR=12`, `CHARGE_REACH=480`, `CHARGE_PER_STAR=80`, `OFFLINE={rate:0.5,capMs:28_800_000}`, `MICRO=1_000_000`
- `map.ts`: `starId(i, j)`, `cellOf(id): {i,j}`, `starAt(seed, id): Star | null` (null outside the grid), `starsIn(seed, x0, y0, x1, y1): Star[]`, `distFromCentre(star): number`, `clicksNeeded(star): number`, `startStars(startLevel: number): StarId[]` ((0,0), (1,0), (0,1), then `4 × level` more in ring order)
- `links.ts`: `linkProblem(world, a, b): ErrorCode | null` (all but funds), `linkedStars(world): Set<StarId>`, `linkLength(world, a, b)`, `maxLength(world, a, b): number`, `linkCost(world, a, b): number`, `inPolygon(p, poly): boolean` (boundary is outside), `signedArea(poly): number`

Check order: `no_star`, `same_star`, `locked`, `exists`, `too_long`, `blocked` (query `starsIn` the segment's bounding box), `crosses`, `inside` (midpoint inside any structure polygon; points on the boundary do not count). `maxLength` = `LINK_MAX + 20 × upgrades.reach + 60 × best Spindle level` of any structure containing `a` or `b`. `linkCost` = 0 when there are no links, else `ceil(len/10 × (1 + linkedStars.size / LINK_DIVISOR)²)`.

- [ ] Failing tests: `starAt` is deterministic, within `JITTER` of its cell, integer; neighbours (including diagonals) are ≤ 260 and ≥ 80 apart over 20×20 cells and 5 seeds; magnitude shares near 70/22/8 over 10 000 cells; `clicksNeeded` follows the band table (3, 10, 50, 200, …) and caps at 1e12; `startStars(0)` has 3, `startStars(2)` has 11 distinct; one test per `ErrorCode` above; first link costs 0, the second is `ceil(len/10 × (1+2/8)²)`; Spindle extends range.
- [ ] Implement, `pnpm test`, commit `feat: endless sky and link rules`.

### Task 2: Structures

**Files:** Create `src/shared/structures.ts`, `test/shared/structures.test.ts`.
**Consumes:** Task 1.
**Produces:**
- `newFaces(world, linkId): { stars: StarId[]; links: number[] }[]` (call after the link is in `world.links`)

Algorithm, for each direction of the new link: start on edge u→v; at `v` take the neighbour that comes next clockwise after `u` (order neighbours by exact integer half-plane plus cross-product comparison, no `atan2`); continue until the first directed edge repeats. In the walk, repeatedly remove spurs (`…x, y, x…` → `…x…`). Split at repeated stars and keep the simple cycle that contains the new link. Keep it if it has ≥ 3 stars and positive area (orientation chosen so bounded faces are positive), is not the same star set as an existing structure, and contains no star of another structure strictly inside it.

- [ ] Failing tests on a fixture that places stars by cell: triangle gives exactly one face of 3; a tree (no cycle) gives none; a square with a spur inside gives 4 stars; two squares sharing an edge give two faces, one per closing link; figure-eight sharing one star gives two triangles; a 40-star ring gives one face of 40; a ring around an existing triangle (not connected to it) gives no face; a chord across a region that is not yet a structure gives both sides.
- [ ] Implement, `pnpm test`, commit `feat: structure detection`.

### Task 3: Simulation

**Files:** Rewrite `src/shared/{sim,economy}.ts`, `test/shared/{sim,fixture}.ts`; delete `sky.ts`, `constellations.ts` and their tests.
**Produces:**
- `economy.ts`: `clickPower(world)`, `harvestValue(world, star: Star)`, `structureRate(world, s): number` (Starlight/s), `production(world)`, `chargeRate(world, s): number` (integer millionths of a click per ms: `N × CHARGE_PER_STAR × 2^upgrades.auto × (2 + sum of pulsar levels) / 2`); `clickPower = 2^upgrades.click`, `chargeReach(s)` (`CHARGE_REACH + 120 × best pulsar level`), `displayStarlight(world, atMs)`
- `sim.ts`: `createWorld(seed, now, teamName): World`; `advance(world, now): {events; changes}`; `apply(world, action, {playerId, now}): {ok: true; events; changes} | {ok: false; error: ErrorCode}`; `join(world, {id,name}, now): {events; changes; away: {amount: number; unlocked: number; ms: number} | null}`; `leave(world, id, now): {events; changes}`. **All mutate `world` in place** and record what they touched; `apply` checks everything before mutating and leaves the world untouched on failure (apart from `advance`).

Rules:
- `click`: star locked and no unlocked star within `REACH + 20×reach` → `too_far`; locked → add `clickPower` to `p`, unlock at `clicksNeeded` (`u=1`, `runUnlocked++`); unlocked and linked → earn `harvestValue`; else `unlinked`.
- `link`: check `linkProblem`, then funds; push link; add `newFaces` as structures with `weavers` = distinct `by`; set each new structure's `target`; update `best.largest`.
- `unravel`: as v1 ownership; delete structures listing the link, refunding their buildings' `spent` in full.
- Target: the locked star with smallest distance to the structure's centroid (mean of star positions, rounded) among locked stars within `chargeReach` of any perimeter star; ties by id; null if none.
- `advance`: `dt = max(0, now − simAt)`, `simAt` never goes back. Loop: retarget structures whose target is unlocked or null; sum `chargeRate` per target; step = min(remaining time, smallest `ceil((needed×MICRO − p) / rate)`); apply; unlock; repeat until no time or no targets. Starlight += `production × dt`. When nobody is connected: rates halved (`floor` for charge), only until `away.since + capMs`, adding to `away.earned` and `away.unlocked`.
- Any action adds the player to `runPlayers`. `best` = the current run whenever `runUnlocked >= best.unlocked`.
- `build`, `improve`, `demolish`, `prestige`, `buy` return `not_ready` until stage 2. `name`: trim, 1-24.

- [ ] Failing tests: `clicksNeeded` clicks unlock a neighbour; two players fill the same star; `too_far`; `unlinked`; linked click earns `mag × (1+floor(d/600))`; free first link, `poor` leaves world unchanged (deep equal); triangle creates a structure producing `0.1×3^1.5`, ×1.5 with two weavers; auto-charge unlocks the nearest star and never adds a link; unravel refunds half and dissolves; `one advance of 3600 s equals 36 000 advances of 100 ms` (identical `stars`, Starlight within 1e-6 relative); offline halves and caps at 8 h; earlier `now` changes nothing; `changes` lists exactly the touched entries; 200 structures, 8 h advance under 2 s.
- [ ] Implement, `pnpm test` (shared). `pnpm check` will fail in server and client until Tasks 4-6; that is expected. Commit `feat: click-to-unlock simulation`.

### Task 4: Deltas and server

**Files:** Modify `src/shared/protocol.ts`, `src/server/{room,server,index}.ts`, `test/server/{helpers.ts,room.test.ts}`.
**Produces:**

```ts
export const PROTOCOL_VERSION = 2;
export interface Delta { stars: Record<string, StarState | null>; links: Record<string, Link | null>;
  structures: Record<string, Structure | null>; players: Record<string, PlayerInfo>;
  meta: Partial<World> | null }
export type ClientMsg = /* hello, presence, ping{star}, emote as v1 (presence.drag: StarId|null) */
  | { t: 'action'; seq: number; run: number; action: Action } | { t: 'resync' };
export type ServerMsg = /* events, reject, presence, ping, emote, error as v1 */
  | { t: 'welcome'; playerId; token; code; serverNow; lastSeq; rev: number; world: World; away }
  | { t: 'delta'; serverNow: number; rev: number; ack: number; delta: Delta }
  | { t: 'world'; serverNow: number; rev: number; ack: number; world: World };
export function applyDelta(world: World, delta: Delta): void;
```

Room: merge `Changes` between ticks; a tick sends one `delta` with `rev + 1` when anything changed or 2 s passed (heartbeat carries `meta` with `starlight`, `simAt`). A connection whose `ws.bufferedAmount > 1_000_000` is marked stale and gets `world` once drained. `resync` → `world`, at most 1/s. `action.run !== world.prestiges` → `reject stale`. Buckets: click 12/s burst 15 (dropped silently), others as v1. `ping` needs a valid star id.

- [ ] Failing tests with real sockets: two clients converge (`applyDelta` result deep-equals the server world) after clicks, a link and an unlock; a one-click change produces a delta under 500 bytes even with 5 000 touched stars and 2 000 links preloaded, and applying a click there takes < 5 ms (Focus 5); stale `run` is rejected (Focus 1); resent `seq` applies once; `resync` returns the whole world; 30 clicks in one instant count 15; v1 client gets `error version`.
- [ ] Implement, `pnpm test`, commit `feat: delta protocol`.

### Task 5: Client store, camera and gestures

**Files:** Modify `lib/{net,game.svelte,messages}.ts`, `scene/{camera,gesture}.ts`, their tests.
**Produces:**
- `game.world: World | null` updated by `applyDelta`, with `game.version: number` bumped per message; a `rev` gap sends `resync`; `net.act(action, run)`.
- `camera.ts`: no sky bounds; `Camera {x,y,zoom,view}`; `zoom` clamped to [0.25, 2]; `frame(view)` centres on (0,0) at zoom 1 (0.8 on narrow screens); `visibleRect(cam, margin)`.
- `gesture.ts`: adds `GestureOut {t:'click'; star}`; a press held still 250 ms on a star emits `click` then one every 200 ms until release (`PointerIn` gains `{t:'tick'; now}` and `at` on `down`). A held press never also emits a tap on release. Drag from an unlocked star draws; from elsewhere pans.

- [ ] Failing tests: delta applied and removed entries deleted; gap triggers one `resync`; tap → one `click`; hold 1 s → 4-5 clicks and no extra on release; second pointer, `cancel`, blur stop the repeat (Focus 4); drag beyond 8 px cancels the repeat; `toWorld(toScreen(p))` round-trips far from the origin.
- [ ] Implement, pass, commit `feat: client deltas, open camera, hold to click`.

### Task 6: Scene, UI and sound for the endless sky

**Files:** Modify `scene/{Scene,starsLayer,linksLayer,particles,presence}.ts`, `ui/{Room,TopBar}.svelte`, `audio/{scale,sfx}.ts`, `e2e/*`; create `scene/{view,structuresLayer}.ts`; delete `scene/creatures.ts` after moving its creature drawing into `structuresLayer.ts`.
**Produces:** `view.ts`: `visibleStars(world, rect): {star: Star; state: StarState | null}[]`; `window.__loom = {screenPos(starId), world()}` with `?e2e=1`.

- [ ] Draw only what is on screen (pooled star views; rebuild on camera cell change). Locked stars in reach: ring that fills, with `done/needed`; out of reach: faint dot. Unlocked: lit. Linked: orbit mark, so "this one earns" is obvious. Click: pop, motes to the counter when earning, teammates' clicks as small ripples.
- [ ] Structures: flood plus breathing creature as before, size and brightness with `N`, label `+x/s`; a pulse of light travels from each structure to its target about once a second (not per tick).
- [ ] Top bar: Starlight, rate, stars unlocked, "centre" button, link button, sound. Link handle shows the cost before confirming; refusals in words (`inside`: "That space is already a structure").
- [ ] `noteFor(y)` wraps every 1200 units; pan follows the screen x. Unlock, structure and click sounds; auto-unlocks quieter and throttled.
- [ ] e2e: desktop and `devices['iPhone 14']`: click a locked neighbour until unlocked on one, see it on the other; link three stars and both show one structure.
- [ ] `pnpm check && pnpm test && pnpm e2e && pnpm build` (JS < 300 KB gzipped). Commit `feat: endless sky scene`.

### Task 7: Persistence, identity and offline

**Files:** Create `src/server/db.ts`, `ui/Away.svelte`, `test/server/persistence.test.ts`; modify `server.ts`, `room.ts`, `index.ts`.
**Produces:** `openDb(path): {load(code): World | 'broken' | null; save(code, world, board: string): void; findPlayer(tokenHash, code); addPlayer(tokenHash, code, id); boards(): string[]; close()}`. Tables `rooms(code TEXT PRIMARY KEY, schema_version INTEGER, state_json TEXT, board_json TEXT, updated_at INTEGER)`, `players(token_hash TEXT, room_code TEXT, player_id TEXT, PRIMARY KEY(token_hash, room_code))`, WAL. Path `data/loom.db`, env `DB_PATH`.

Save dirty rooms every 5 s, on last leave (then unload) and on SIGTERM/SIGINT; `board_json` is `'null'` until Task 11. Loading a world with non-empty `connected` empties it and sets `away` from `simAt`. Unknown `schema_version` or bad JSON: `not_found`, logged, row untouched. Roster cap 24.

- [ ] Failing tests: world and token identity survive a restart; only the token hash is stored; 2 h away gives half production and the auto-unlocked stars, 20 h caps at 8 h (Focus 2); crash restart earns once; broken row not overwritten.
- [ ] Implement, pass. Away card: Starlight, stars unlocked, time. `pnpm check && pnpm test && pnpm e2e`. Commit `feat: persistence and offline`.

### Task 8: Pacing, then stop

**Files:** Create `test/shared/{bot.ts,pacing.test.ts}`; modify `balance.ts`.
**Produces:** `runBot({seed, players: 2, clicksPerSec: 5, untilMs, prestige?: boolean}): {firstStructureMs; autoFiveMs; unlocked450Ms}` — buys the best link it can afford (one that closes the largest face per cost, else one that grows the linked set toward the centre), clicks the cheapest reachable locked star with half its clicks and the richest linked star with the rest.

- [ ] Test on seeds 1-3: `firstStructureMs <= 120_000`; `15 min <= autoFiveMs <= 45 min`. Also print `unlocked450Ms` (asserted in Task 10).
- [ ] Tune if needed, in this order: `LINK_DIVISOR`, `UNLOCK_BAND`, `UNLOCK_GROWTH`, charge factor `N/10`. Write final values into the spec. Commit `test: pacing`.
- [ ] **STOP: the owner tries it.** `pnpm build && pnpm start`, give the LAN URL (it must stay running: say how to restart it). Ask: is clicking to unlock enjoyable or tiring; do structures feel like they work for you; are link costs right; can you find your way on the big sky? End your turn and wait. Apply the answers before stage 2.

## Stage 2: build, reset, compare

### Task 9: Buildings

**Files:** Modify `sim.ts`, `economy.ts`, `balance.ts`, `structuresLayer.ts`; create `ui/StructurePanel.svelte`, `test/shared/buildings.test.ts`.
**Produces:** `balance.ts`: `BUILDINGS={pulsar:100, prism:150, spindle:250}`, `slotsOf(n) = min(5, floor(n/3))`, level cost `base × 3^(level−1)`; `apply` handles `build`, `improve`, `demolish`.
Effects: production × `(1 + 0.5 × sum of prism levels)`; charge rate via `chargeRate` (Task 3); reach `REACH + 120 × best pulsar level`; Spindle via `maxLength` (Task 1).

- [ ] Failing tests: slots for N=3, 6, 12, 30 are 1, 2, 4, 5; `no_slot`, `maxed`, `poor`; each effect with exact values; demolish refunds half of `spent`; dissolving refunds all; a Pulsar change retargets.
- [ ] Implement, pass. Panel opened by tapping inside a structure (bottom sheet on phone): size, output, slots, build/improve/demolish with costs; buildings drawn inside the polygon. e2e: one player builds, the other sees it. Commit `feat: buildings`.

### Task 10: Prestige

**Files:** Modify `sim.ts`, `economy.ts`, `balance.ts`, `pacing.test.ts`; create `ui/{PrestigeDialog,UpgradesTab}.svelte`, `test/shared/prestige.test.ts`, `test/server/prestige.test.ts`.
**Produces:** `stellarGain(world) = floor(sqrt(runUnlocked / 50))`; `UPGRADES={click:10, auto:10, yield:10, reach:10, start:5}` (max levels); cost of next level = `level + 1`.
`prestige`: `not_ready` if gain < 1; else `stellar += gain`, `prestiges++`, new `seed` = `hash(seed, prestiges)`, clear links, structures, stars (then unlock `startStars(upgrades.start)`), `starlight=0`, `runUnlocked=0`, `runPlayers=[]`; `best` already holds the record. The room sends `world` to everyone, not a delta.

- [ ] Failing tests: gain at 49, 50, 200, 450 is 0, 1, 2, 3; one player's prestige resets for all, others receive `world` and their stale click is rejected (Focus 1); each upgrade's effect and cost; `best` survives a smaller second run.
- [ ] Pacing: bot reaches 450 unlocked between 90 and 180 min (seeds 1-3); tune `UNLOCK_BAND` and `UNLOCK_GROWTH` only, keep Task 8 assertions green.
- [ ] UI: button showing the gain, confirm dialog naming what is lost and kept, collapse-and-rebirth animation (crossfade with reduced motion), upgrade list with stellar balance. Commit `feat: stellar prestige`.

### Task 11: Scoreboard

**Files:** Create `src/shared/board.ts`, `ui/Board.svelte`, `test/server/board.test.ts`; modify `server.ts`, `room.ts`, `Home.svelte`, `Dock.svelte` or `TopBar.svelte`.
**Produces:** `boardRow(world): {team: string; prestiges: number; current: RunRecord; best: RunRecord} | null` (null while `best.unlocked < 10`); `GET /api/board` → rows sorted by `best.unlocked` desc, top 50, from `db.boards()` merged with live rooms. Default team name `Team XXXX` from random characters unrelated to the code.

- [ ] Failing tests: rows carry no room code or token (assert the code string is absent from the body); sorting; unlisted under 10; rename appears; `<script>` in a name is returned as text and rendered as text.
- [ ] Implement, pass. Board view (home page and in game): best and current side by side, own team highlighted, team name editable. Commit `feat: team scoreboard`.

### Task 12: Dock and social

**Files:** `ui/{Dock,TeamTab,Room}.svelte`, `scene/presence.ts`, `audio/sfx.ts`.

- [ ] Desktop 320 px dock, phone bottom sheet: tabs Upgrades, Team, Scores. Team: colour, shape, name, connected, invite link.
- [ ] Ping "click here" (holding a star already repeats clicks, so: right click on desktop, a ping button then a tap on phone), edge arrow toward off-screen pings and teammates; six emotes; ghost line already exists.
- [ ] `pnpm check && pnpm test && pnpm e2e`. Commit `feat: dock and social`.

### Task 13: Music, accessibility, performance

**Files:** `audio/music.ts`, `ui/Settings.svelte`, `scene/*`.

- [ ] Ambient pad plus notes from the visible structures (≤ 8 voices, silent when hidden).
- [ ] Reduced motion (no camera moves or travelling pulses), keyboard (arrows move between stars, Space clicks with repeat, Enter links, Escape cancels, C centres), `aria-live` for refusals and new structures, contrast ≥ 4.5:1.
- [ ] Below zoom 0.5 drop labels and rings. 60 fps on desktop with 5 000 touched stars seeded by a dev script; JS < 300 KB gzipped.
- [ ] `pnpm check && pnpm test`. Commit `feat: music, accessibility, performance`.

### Task 14: End to end, packaging, review

**Files:** `e2e/{meta,mobile}.spec.ts`, `Dockerfile`, `.dockerignore`, `README.md`.

- [ ] e2e (Chromium and WebKit, desktop and iPhone 14): build, rename, board shows it, prestige resets both, reload keeps identity, server restart reconnects, no horizontal scroll, controls ≥ 44 px.
- [ ] Dockerfile on `node:24-slim`, multi-stage, production dependencies only, `DB_PATH=/data/loom.db`, `VOLUME /data` owned by `node`, port 8788. Build, run, create a room, restart, confirm it loads, remove the container.
- [ ] README: run, test, deploy, env vars (`PORT`, `DB_PATH`, `ALLOWED_ORIGINS`), back up `/data`.
- [ ] `pnpm check && pnpm test && pnpm e2e` green. Commit `chore: e2e, docker, readme`.
- [ ] Final review: one subagent, model `opus`, over the whole branch against both specs, this plan's Global Constraints and Review Focus. Fix findings (test first for behaviour), re-run everything, commit, report.
