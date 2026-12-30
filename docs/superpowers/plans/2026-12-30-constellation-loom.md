# Constellation Loom Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:executing-plans and implement every task yourself in this session. Do not dispatch implementation subagents. After the last task, run exactly one final review of the whole branch with a single subagent on model `opus`, then fix its findings. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A co-op incremental browser game where friends light stars and weave links into constellations, with animation and synthesized sound, on phone and desktop.

**Architecture:** One Node process owns all room state, runs the pure simulation in `src/shared`, and sends full snapshots over WebSocket; SQLite stores one JSON blob per room. The client is a Svelte 5 interface over one PixiJS canvas and extrapolates Starlight with the same shared rate function.

**Tech Stack:** Node ≥ 24, pnpm, TypeScript `~5.9`, Svelte 5, Vite 8, PixiJS 8, ws 8, zod 4, `node:sqlite`, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-30-constellation-loom-design.md`. Read it first. All paths are relative to the project root (the folder holding `docs/`).

## Global Constraints

- TypeScript `~5.9`, never 7 (svelte-check needs the JS compiler API).
- No runtime dependencies beyond: svelte, pixi.js, ws, zod, `@fontsource/space-grotesk`, `@fontsource/space-mono` (self-hosted OFL fonts).
- The server runs `.ts` directly with Node type stripping: relative imports carry the `.ts` extension; no enums, namespaces or parameter properties.
- `src/shared` is pure: no I/O, no `Date.now()`, no `Math.random()`. Time and seed are arguments.
- The server is the only writer of state. Clients send intentions, never amounts.
- Plain numbers; `formatNumber` in `src/shared/format.ts` is the only number formatter.
- Ports: server 8788, Vite dev 5174.
- Max 6 connected players per room. Messages ≤ 4 KB, validated with zod.
- Palette: void `#0B0A1A`, violet `#7B5CFF`, magenta `#FF4FD8`, ice `#9BE8FF`, amber `#FFB443`, text `#F4F1FF`. Fonts: Space Grotesk headings, Space Mono counters.
- All art is drawn by code; all sound is synthesized. No image or audio files.
- Touch targets ≥ 44 px; text contrast ≥ 4.5:1, controls ≥ 3:1; colour is never the only cue; nothing flashes more than 3 times a second.
- Particles ≤ 600 desktop / 200 phone; device pixel ratio ≤ 2; no live blur filters; ≤ 24 audio voices; initial JS < 300 KB gzipped.
- Layout and styling tasks have no TDD: verify with `pnpm check` and existing tests.
- Commit at the end of every task.

## Review Focus

1. Two players act on the same money or space at once (crossing links, same star, shared pool): the second is refused, Starlight never goes negative. (Task 4, Task 5)
2. A client resends actions after a reconnect: each applies exactly once. (Task 5)
3. The server is killed or restarted, or its clock steps backwards: no lost room, no ghost "connected" players, no double or negative earnings. (Task 9)
4. One player opens two tabs, then closes one: still one player, still connected. (Task 5)
5. A phone drag is interrupted (second finger, `pointercancel`, app switch): no link is made and teammates' ghost line disappears. (Task 7)

## File Map

```
src/shared/  types.ts rng.ts balance.ts sky.ts geometry.ts constellations.ts
             economy.ts sim.ts protocol.ts format.ts
src/server/  index.ts server.ts room.ts identity.ts limits.ts db.ts
src/client/  main.ts App.svelte styles.css
             lib/    net.ts game.svelte.ts settings.svelte.ts
             scene/  Scene.ts camera.ts gesture.ts starsLayer.ts linksLayer.ts
                     creatures.ts particles.ts presence.ts
             audio/  engine.ts synth.ts sfx.ts music.ts scale.ts
             ui/     Home.svelte Room.svelte TopBar.svelte Dock.svelte
                     UpgradesTab.svelte ConstellationsTab.svelte TeamTab.svelte
                     CollapseVote.svelte Away.svelte Settings.svelte
test/        shared/ server/ client/
e2e/
```

## Shared contract

Every task uses these names exactly. Task 2 writes them into `src/shared/types.ts`; `protocol.ts` messages are written in Task 5.

```ts
export type PlayerId = string;
export type Magnitude = 1 | 2 | 4;
export type UpgradeId = 'brighter' | 'longer' | 'keen';
export interface Star { id: number; x: number; y: number; mag: Magnitude; lit: boolean }
export interface Link { id: number; a: number; b: number; by: PlayerId; paid: number } // a < b
export interface Constellation { id: number; stars: number[]; links: number[] }       // stars in cycle order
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
```

---

### Task 1: Scaffold

**Files:** `package.json`, `tsconfig.json`, `vite.config.ts`, `svelte.config.js`, `vitest.config.ts`, `index.html`, `.gitignore`, `src/client/{main.ts,App.svelte,styles.css}`, `src/server/index.ts`, `src/shared/format.ts`, `test/shared/format.test.ts`
**Produces:** scripts `dev` (server with `node --watch` plus Vite, both), `build` (Vite to `dist/`), `start` (`node src/server/index.ts`), `test` (`vitest run`), `check` (`svelte-check && tsc --noEmit`), `e2e` (`playwright test`); `formatNumber(n: number): string`.

- [ ] `git init` if the folder is not a repository. `.gitignore`: `node_modules dist data test-results playwright-report`.
- [ ] Versions: svelte ^5.64, vite ^8.4, @sveltejs/vite-plugin-svelte ^7.4, pixi.js ^8.24, ws ^8.23, zod ^4.6, vitest ^5.1, @playwright/test ^1.66, typescript ~5.9, svelte-check ^4.8, @types/node, @types/ws. tsconfig: `strict`, `allowImportingTsExtensions`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noEmit`.
- [ ] Vite: port 5174, proxy `/api` and `/ws` (ws) to `http://localhost:8788` with `changeOrigin: false`.
- [ ] Failing test: `formatNumber(0)==='0'`, `(999.4)==='999'`, `(1500)==='1.50K'`, `(2_340_000)==='2.34M'`, `(7e9)==='7.00B'`, `(1.2e12)==='1.20T'`. Implement, pass.
- [ ] `pnpm check && pnpm test && pnpm build` all succeed. Commit `chore: scaffold`.

### Task 2: Types, randomness and sky generation

**Files:** `src/shared/{types,rng,balance,sky}.ts`, `test/shared/sky.test.ts`
**Produces:**
- `rng(seed: number, ...salt: number[]): () => number` (mulberry32 over a hash of seed and salts)
- `balance.ts`: `SKY={w:1600,h:1000}`, `MIN_STAR_DIST=90`, `LINK_MAX=260`, `LINK_MAX_STEP=40`, `CLEARANCE=14`, `STAR_RATE=0.2`, `STAR_COST_BASE=10`, `STAR_COST_GROWTH=1.25`, `LINK_COST_GROWTH=1.12`, `BONUS={3:0.5,4:0.8,5:1.2,6:1.6,7:2,8:2.5}`, `TWO_WEAVERS=1.5`, `MULT_CAP=5`, `UPGRADES={brighter:{base:500,growth:8,max:10},longer:{base:300,growth:6,max:5},keen:{base:100,growth:5,max:6}}`, `COMET={minMs:90_000,maxMs:150_000,durationMs:12_000}`, `OFFLINE={rate:0.5,capMs:28_800_000}`, `COLLAPSE_SHARE=0.6`, `VOTE_MS=30_000`, `ABSENT_MS=86_400_000`
- `generateSky(seed: number, skyIndex: number): Star[]`

Placement: ids 0-2 are lit, near the centre, pairwise ≤ 200 and ≥ 90 apart, each more than 14 from the segment of the other two. Every further star is sampled 90-200 units from a random earlier star (Bridson growth), rejected if outside a 40-unit margin or within 90 of any star. This keeps every sky connected under the base link length, which the no-dead-ends rule needs.

- [ ] Failing test:

```ts
it('builds valid skies', () => {
  for (let seed = 1; seed <= 50; seed++) for (const k of [0, 1, 3, 5, 9]) {
    const s = generateSky(seed, k);
    expect(s).toHaveLength(Math.min(24 + 8 * k, 64));
    expect(s.map(x => x.id)).toEqual(s.map((_, i) => i));
    expect(s.filter(x => x.lit).map(x => x.id)).toEqual([0, 1, 2]);
    for (const a of s) for (const b of s) if (a.id < b.id) expect(dist(a, b)).toBeGreaterThanOrEqual(90);
    for (const [a, b] of [[0, 1], [1, 2], [0, 2]]) expect(dist(s[a], s[b])).toBeLessThanOrEqual(200);
    expect(generateSky(seed, k)).toEqual(s);
  }
});
it('weights magnitudes roughly 70/22/8', () => { /* over 200 skies: share of mag 1 in [0.65,0.75], mag 4 in [0.05,0.11] */ });
```

- [ ] Implement, pass, commit `feat: sky generation`.

### Task 3: Geometry and constellations

**Files:** `src/shared/{geometry,constellations}.ts`, `test/shared/{geometry,constellations}.test.ts`
**Produces:**
- `dist(a: Pt, b: Pt)`, `distToSegment(p: Pt, a: Pt, b: Pt)`, `segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean` where `Pt={x:number;y:number}`
- `linkProblem(state: RoomState, a: number, b: number): ErrorCode | null` (everything except funds)
- `findCycle(links: Link[], a: number, b: number): { stars: number[]; links: number[] } | null` (called **before** the new link is added; `links` result holds the existing link ids)
- `weavers(state, c: Constellation): number` (distinct `by`), `bonus(state, c): number`, `starMultiplier(state, starId): number`

Rules. `linkProblem` check order: `no_star`, `same_star`, `unlit`, `exists` (either direction), `too_long` (> `LINK_MAX + LINK_MAX_STEP * upgrades.longer`), `blocked` (any third star, lit or not, within `CLEARANCE` of the segment), `crosses` (proper intersection with a link that shares no endpoint).
`findCycle`: BFS from `a` to `b`, neighbours visited in ascending star id, first parent wins; reject if the path has fewer than 3 or more than 8 stars. The caller drops it if a constellation with the same sorted star set exists.

- [ ] Failing tests, on hand-placed stars: each `ErrorCode` above from `linkProblem`, one case each; links sharing an endpoint do not count as crossing; `findCycle` closes a triangle and returns `stars` `[a, c, b]` with both existing link ids; with two routes of equal length it picks the lower ids; a 9-star ring returns `null`; a triangle woven by one player gives `starMultiplier` 1.5, by two players 1.75; many shapes on one star cap at 5.
- [ ] Implement, pass, commit `feat: linking geometry and constellations`.

### Task 4: Simulation core

**Files:** `src/shared/{economy,sim}.ts`, `test/shared/sim.test.ts`
**Consumes:** Tasks 2-3.
**Produces:**
- `economy.ts`: `production(state): number` (per second; `Σ lit 0.2·mag·starMultiplier × 2^brighter × (1 + 0.5·novas)`), `harvestValue(state, starId): number` (`mag × 3^keen`), `lightCost(state): number` (`10 × 1.25^(litCount + 1 − 3)`), `linkCost(state, a, b): number` (`ceil(len/10) × 1.12^links.length`), `upgradeCost(state, id): number`, `weaveProgress(state): {woven: number; total: number; needed: number}`, `displayStarlight(state, atMs): number` (`starlight + production × max(0, atMs − simAt)/1000`, factor 0.5 when nobody is connected)
- `sim.ts`: `createRoom(seed: number, now: number): RoomState`; `advance(state, now): {state; events}`; `apply(state, action: Action, ctx: {playerId: PlayerId; now: number}): {ok: true; state; events} | {ok: false; error: ErrorCode}`; `join(state, p: {id; name}, now): {state; events; away: {amount: number; ms: number} | null}`; `leave(state, playerId, now): {state; events}`. All return new objects and never mutate input. `apply` calls `advance` first.

This task implements `harvest`, `light`, `link`, `unravel`; the other actions return `not_ready` until Task 10. A new room has `connected: []`, `away: null`, `starlight: 0`. `join` gives the lowest colour unused by connected players and roster, falling back to unused by connected; a returning id keeps its colour unless a connected player holds it. `leave` sets `lastSeenAt` and, when the room empties, `away = {since: now, earned: 0}`. `advance` uses `dt = max(0, now − simAt)` and never moves `simAt` back. While `away`, only time before `away.since + capMs` earns, at 0.5, and is added to `away.earned`. `join` into an empty room returns `away` when `earned > 0` and `ms ≥ 60_000`, then clears it.

`unravel` is allowed for the creator, or for anyone when the creator is not connected and `now − lastSeenAt ≥ ABSENT_MS`. It refunds `0.5 × paid` to the pool and drops every constellation that lists the link. It does not search for replacement cycles.

- [ ] Failing tests (use a `fixture(stars, overrides)` helper building a `RoomState` with two joined players `p1`, `p2`):
  - `lights a star and charges lightCost` (4th star costs 12.5) and `already_lit`
  - `harvest pays mag × harvestValue`, `unlit` refused
  - `link charges and records paid; third link of a triangle emits constellation with weavers 2`
  - `second spender is refused with poor and starlight stays >= 0` (Review Focus 1)
  - `second of two crossing links is refused with crosses` (Review Focus 1)
  - `unravel refunds half and dissolves the constellation`; `not_yours` for another player; allowed after 24 h absent
  - `one advance of an hour equals 3600 advances of a second` (`toBeCloseTo`, relative 1e-9)
  - `offline earns half, capped at 8 h` and `advance with an earlier time changes nothing`
- [ ] Implement, pass, commit `feat: simulation core`.

### Task 5: Protocol and room server (in memory)

**Files:** `src/shared/protocol.ts`, `src/server/{server,room,identity,limits,index}.ts`, `test/server/{helpers.ts,room.test.ts}`
**Produces:**

```ts
export const PROTOCOL_VERSION = 1;
export type ClientMsg =
  | { t: 'hello'; v: number; code: string; token: string | null; name: string } // name trimmed, 1-16
  | { t: 'action'; seq: number; action: Action }
  | { t: 'presence'; x: number; y: number; drag: number | null } // drag = star the ghost line starts at
  | { t: 'ping'; star: number }
  | { t: 'emote'; emote: number }; // 0..5
export type ServerMsg =
  | { t: 'welcome'; playerId: PlayerId; token: string; code: string; serverNow: number; lastSeq: number; state: RoomState; away: { amount: number; ms: number } | null }
  | { t: 'snapshot'; serverNow: number; ack: number; state: RoomState } // ack = receiver's last processed seq
  | { t: 'events'; events: GameEvent[] }
  | { t: 'reject'; seq: number; error: ErrorCode | 'rate_limited' }
  | { t: 'presence'; playerId: PlayerId; x: number; y: number; drag: number | null }
  | { t: 'ping'; playerId: PlayerId; star: number }
  | { t: 'emote'; playerId: PlayerId; emote: number }
  | { t: 'error'; code: 'version' | 'not_found' | 'full' | 'bad_message' };
export const clientMsg: z.ZodType<ClientMsg>;
```

- `createServer(opts: {port: number; now: () => number; tickMs: number; dbPath?: string; staticDir?: string; allowedOrigins?: string[]}): Promise<{port: number; tick(): void; close(): Promise<void>}>`; `tickMs: 0` means no timer (tests call `tick`).
- HTTP `POST /api/rooms` → `201 {code}`: 10 chars of RFC 4648 base32 from `crypto.randomBytes`. WebSocket path `/ws`, `maxPayload` 4096.
- `identity.ts`: `newToken()` (32 random bytes, base64url), `hashToken(t)` (SHA-256 hex).
- `limits.ts`: `class TokenBucket { constructor(ratePerSec: number, burst: number, now: () => number); take(): boolean }`. Per player: harvest 8/12, other actions 20/40, presence 15/20, ping and emote 2/4 combined. Per IP: room creation 10 per hour, hello 30 per minute. Over-limit harvest, presence, ping, emote are dropped silently; other actions get `reject`, and the seq still counts as processed.

Behaviour: `tick` advances each live room, sends a snapshot if state changed or 2000 ms passed since the last one, so at most one per tick (`tickMs` 100 in production). Events go out immediately. An action with `seq <= players[id].lastSeq` is ignored. A player with several sockets is one player: `leave` only when the last closes; `full` counts distinct connected players. Presence, ping and emote are relayed to others only, never stored; when a socket with an active drag closes, relay one presence with `drag: null`. Origin, when present, must match the Host header or `allowedOrigins` (env `ALLOWED_ORIGINS`, comma separated), else the upgrade is refused. A wrong `v` gets `error version`.

- [ ] Write `helpers.ts`: `startTestServer()` with a manual clock `{now(): number; step(ms)}` and `tickMs: 0`; `client(server, code, name, token?)` wrapping a real `ws` with `next(type)` and `send(msg)`.
- [ ] Failing tests with real sockets: two clients see each other and the same `starlight`; `p1` lights a star and `p2`'s next snapshot shows it; two simultaneous links that cross produce one `reject crosses` (Focus 1); resending the same `seq` after reconnecting with the token applies once and `welcome.lastSeq` reports it (Focus 2); two sockets on one token then one closing leaves `connected.length === 1` (Focus 4); seventh player gets `full`; unknown code `not_found`; non-JSON, unknown `t`, and a 5 KB message do not crash the server; foreign Origin refused; 20 harvests in one instant credit only 12; ghost cleared on close.
- [ ] Implement, pass, commit `feat: room server`.

### Task 6: Client connection and app shell

**Files:** `src/client/{App.svelte,styles.css}`, `lib/{net,game.svelte,settings.svelte}.ts`, `ui/{Home,Room,TopBar}.svelte`, `test/client/net.test.ts`
**Produces:**
- `connect(opts: {url: string; code: string; name: string; onMsg(m: ServerMsg): void; onStatus(s: 'connecting'|'open'|'closed'): void}): {act(a: Action): number; presence(x, y, drag); ping(star); emote(n); close()}`
- `game`: `$state` holding `{state: RoomState | null; me: PlayerId | null; offsetMs: number; status; pending: Map<number, Action>; lastError: ErrorCode | null}`; `serverNow(): number`; `starlightNow(): number` (uses `displayStarlight`)
- `settings`: `{reducedMotion: 'auto'|'on'|'off'; muted: boolean; master; music; effects; teammate: number}` persisted in `localStorage`; `isReducedMotion(): boolean`

Token is stored as `loom.token.<code>`, name as `loom.name`. Reconnect delays 0.5, 1, 2, 4, 8 s, then 8 s; `visibilitychange` to visible reconnects at once if not open. On `welcome`, resend pending actions with `seq > lastSeq` and continue numbering above `lastSeq`. Pending entries clear when `ack` passes them or on `reject`. `error version` reloads the page once (guard with `sessionStorage`).

- [ ] Failing tests with a fake WebSocket: resends only unacked actions after reconnect, numbering continues; backoff sequence; reload guard fires once.
- [ ] Implement net and stores, pass.
- [ ] Home: create a room or enter a code, choose a nickname, note "Anyone with the link can play". Route `/r/<code>`. TopBar: Starlight and rate (tabular), woven `x / needed`, copy-link button (falls back to a selectable text field when `navigator.clipboard` is missing, as on plain http over the LAN), sound button. Server `staticDir` falls back to `index.html` for `/r/*`.
- [ ] `pnpm check && pnpm test`; open two browser windows and confirm both show the same number rising. Commit `feat: client shell`.

### Task 7: The sky: stars, links, gestures, ghost lines

**Files:** `scene/{Scene,camera,gesture,starsLayer,linksLayer,particles,presence}.ts`, `ui/Room.svelte`, `test/client/{gesture,camera}.test.ts`
**Produces:**
- `class Scene { static create(host: HTMLElement, opts: {reducedMotion: boolean; lowPower: boolean; onAction(a: Action): void; onPresence(x, y, drag): void}): Promise<Scene>; setState(s: RoomState, me: PlayerId): void; event(e: GameEvent): void; presence(m): void; screenPos(starId): {x: number; y: number}; destroy(): void }`
- `camera.ts`: `fit(view, sky)`, `toWorld(cam, p)`, `toScreen(cam, p)`, `zoomAt(cam, screenPt, factor)` with zoom clamped to [fit, 3×fit] and pan clamped to the sky
- `gesture.ts`: pure `step(g: Gesture, ev: PointerIn): {g: Gesture; out: GestureOut[]}` with `PointerIn = {t:'down'|'move'|'up'|'cancel'; id: number; x: number; y: number; star: number | null}` and `GestureOut = {t:'tapStar'; star} | {t:'link'; a; b} | {t:'ghost'; from; x; y} | {t:'ghostEnd'} | {t:'pan'; dx; dy} | {t:'pinch'; cx; cy; factor}`

A press moving < 8 px is a tap. Drag from a lit star draws; from anywhere else pans. A second pointer or `cancel` during a draw emits `ghostEnd` and never `link`; window blur and hidden tab feed `cancel`. Hit radius is `max(22 px, star radius)`.

Tap on an unlit star lights it (cost shown beside it). Tap on a lit star harvests and shows a 44 px "Link" handle next to it; pressing the handle then tapping a second lit star links them (the tap-then-tap path, which plain taps cannot provide because a tap already harvests). While drawing, targets where `linkProblem` is null and funds suffice glow; otherwise the reason is printed at the pointer with the cost.

- [ ] Failing tests: tap, drag-to-link, drag from empty sky pans, second finger cancels with `ghostEnd` and no `link`, `cancel` likewise (Focus 5); `toWorld(toScreen(p))` round-trips; zoom clamps.
- [ ] Implement gesture and camera, pass.
- [ ] Draw: pre-rendered glow sprites per magnitude; unlit stars as faint hexagons; links as thin lines in the creator's colour with a per-colour dash style; players have colour plus shape; ghost lines and cursors (desktop) or touch blooms (phone) interpolated, sent at 12 Hz, removed after 3 s of silence. Pooled particles with the caps. Pause the ticker when hidden. DPR `min(devicePixelRatio, 2)`.
- [ ] `pnpm check && pnpm test`; in two windows light, link, and watch the ghost line. Commit `feat: interactive sky`.

### Task 8: Constellation, creature, juice and sound, then stop

**Files:** `scene/creatures.ts`, `audio/{engine,synth,sfx,scale}.ts`, `ui/Settings.svelte`, `playwright.config.ts`, `e2e/sync.spec.ts`, `test/client/scale.test.ts`
**Produces:**
- `scale.ts`: `noteFor(y: number): number` (Hz; pentatonic over 3 octaves, higher in the sky = higher pitch)
- `engine.ts`: `unlock(): void` (first gesture; also resumes iOS `interrupted`), `bus(name: 'music'|'effects'|'teammate'): GainNode`, `claimVoice(): boolean` (≤ 24), volumes follow `settings`
- `sfx.ts`: `play(e: GameEvent, ctx: {mine: boolean; state: RoomState}): void`
- `window.__loom = {screenPos(starId), state()}` only when the URL has `?e2e=1`

- [ ] Failing test: `noteFor` is monotonic in height and only returns pentatonic frequencies. Implement, pass.
- [ ] Creature: when a constellation appears, fill its polygon with a soft flood, then draw a creature whose outline is a closed curve through its stars, breathing slowly; two weavers get both colours spiralling. Creature variety comes from star count and id. Camera nudge unless reduced motion.
- [ ] Spec event table rows for light, harvest, drag, woven, constellation, join/leave: animation and sound each. FM bells, soft bass, noise-free pad. Teammate sounds are quieter, panned by x, and at most one per 80 ms per kind.
- [ ] e2e (Playwright `webServer` runs build + start on 8788 with a temp database): desktop context creates a room, a second context using `devices['iPhone 14']` joins; drag three links between stars 0, 1, 2 (harvest until affordable) and assert both contexts report one constellation.
- [ ] `pnpm check && pnpm test && pnpm e2e`. Commit `feat: constellation creature and sound`.
- [ ] **STOP: look first.** Run `pnpm dev` with Vite `--host`, give the owner the LAN URL (add it to `ALLOWED_ORIGINS` if the upgrade is refused) and ask them to try it on a phone and a computer: does lighting, linking, the creature and the sound feel delightful? Do not continue until they answer. Apply their changes first.

### Task 9: Persistence, identity and offline

**Files:** `src/server/{db,server,room}.ts`, `ui/Away.svelte`, `test/server/persistence.test.ts`
**Produces:** `openDb(path): {loadRoom(code): RoomState | null; saveRoom(code, s): void; createRoom(code, s): void; findPlayer(tokenHash, code): PlayerId | null; addPlayer(tokenHash, code, id): void; close(): void}`

Tables: `rooms(code TEXT PRIMARY KEY, state_json TEXT, schema_version INTEGER, updated_at INTEGER)`, `players(token_hash TEXT, room_code TEXT, player_id TEXT, PRIMARY KEY(token_hash, room_code))`; WAL mode. Default path `data/loom.db` (env `DB_PATH`). Save dirty rooms every 5000 ms of the injected clock, when the last player leaves (then unload), after a collapse, and on `SIGTERM`/`SIGINT`. On load, if `connected` is non-empty (crash), empty it and set `away = {since: simAt, earned: 0}`. A row whose `schema_version` is unknown is left untouched and reported as `not_found` with a log line. Roster is capped at 24; evict the longest-absent player with no links.

- [ ] Failing tests: state and token identity survive `close()` and a new server on the same file; only the hash is in the database; offline 2 h yields `away.amount` equal to half of production × 7200 and 20 h caps at 8 h; restarting without a clean close leaves no connected ghosts and earns once (Focus 3); clock stepped back leaves `starlight` unchanged (Focus 3); unknown schema version is not overwritten.
- [ ] Implement, pass. Away screen: amount, time away, counter rolls up, stars relight in a wave, soft wash sound. Commit `feat: persistence and offline progress`.

### Task 10: Upgrades, comet, collapse and pacing

**Files:** `src/shared/{sim,balance,economy}.ts`, `test/shared/{meta,pacing}.test.ts`, `test/shared/bot.ts`
**Produces:** `apply` handles `upgrade`, `comet`, `collapse`, `vote`; `advance` runs comets and vote expiry; `runBot(opts: {seed: number; players: 2; harvestsPerSec: 4; untilMs: number}): {firstConstellationMs: number | null; collapseReadyMs: number | null}`

Comet: only while someone is connected. `join` into an empty room sets `comet = null`, `nextCometAt = now + interval`; `interval = 90-150 s` from `rng(seed, cometCount)`. A tap adds the player once. At `endsAt` with participants: `max(50, 30 × production) × (1 + 0.5 × (n − 1))`.
Collapse: needs `woven ≥ needed = ceil(0.6 × total)`, else `not_ready`. Majority is `floor(connected/2) + 1`; `collapse` counts as the proposer's yes; solo passes at once; the vote fails at `expiresAt`. On pass: push each constellation's star points to `remnants` (keep last 40), `skyIndex + 1`, new `generateSky`, `starlight 0`, links and constellations empty, upgrades zero, `novas + 1`.

- [ ] Failing tests: each upgrade's cost, effect and `maxed`; `longer` allows a 290-unit link; comet joined by two pays ×1.5, unjoined pays nothing, none while empty; collapse refused below 60%, 2 players need both, expiry emits `voteFailed`, result fields as above; across seeds 1-20 and sky indices 0-5, linking all short non-crossing pairs greedily reaches `needed` woven stars with no `longer` upgrades (no dead ends).
- [ ] Implement, pass.
- [ ] Bot: each simulated second, both players harvest their 4 best lit stars, then buy greedily the best option among: an affordable link that closes a new constellation (highest production gain per cost), lighting a star that can then link, a link toward a future shape (shortest first), an upgrade with payback under 120 s. Pacing test over seeds 1-5:

```ts
expect(r.firstConstellationMs!).toBeLessThanOrEqual(90_000);
expect(r.collapseReadyMs!).toBeGreaterThanOrEqual(20 * 60_000);
expect(r.collapseReadyMs!).toBeLessThanOrEqual(30 * 60_000);
```

- [ ] Tune until it passes. The starting numbers are expected to collapse far too early; the spec allows tuning. Change in this order, re-running each time: `LINK_COST_GROWTH` (try 1.25-1.35), then `STAR_COST_GROWTH`, then `STAR_COST_BASE`. Also print the sky-2 time and check it is under 60 minutes. Write final values back into the spec tables. Commit `feat: upgrades, comet and collapse`.

### Task 11: Meta interface and social play

**Files:** `ui/{Dock,UpgradesTab,ConstellationsTab,TeamTab,CollapseVote,Room,TopBar}.svelte`, `scene/{presence,creatures,Scene}.ts`, `audio/sfx.ts`

- [ ] Desktop: full-screen sky, 320 px right dock with tabs Upgrades, Constellations, Team. Phone portrait: compact top bar, sky, draggable bottom sheet with the same tabs; safe-area insets.
- [ ] Upgrades show level, effect, cost, disabled and pending states, who bought (toast). Constellations list shows size, bonus, weavers; selecting one highlights it; an Unravel action on a selected link shows refund and why it is refused. Team shows colour, shape, name, connected state, invite link.
- [ ] Ping "link here" (long press or right click on a star) as a labelled beacon; six code-drawn emotes, buttons in thumb reach.
- [ ] Comet with trail, brighter per participant, shower; collapse button when ready, 30 s vote banner; collapse animation (fold to a point, silence, bloom into new sky; crossfade when reduced motion); remnants as faint background art.
- [ ] `pnpm check && pnpm test && pnpm e2e`. Commit `feat: meta interface and social play`.

### Task 12: Music, accessibility and performance

**Files:** `audio/music.ts`, `ui/Settings.svelte`, `scene/{Scene,starsLayer}.ts`

- [ ] `createMusic(): {sync(state: RoomState): void; stop(): void}`: ambient pad plus a look-ahead scheduler playing constellations' `noteFor` notes, at most 8 voices, newest win. Silent when hidden.
- [ ] Settings: mute, master, music, effects, teammate sliders, reduced motion auto/on/off; all persisted. Reduced motion: no camera moves or drift, crossfades instead.
- [ ] Keyboard: arrows move focus to the nearest star in that direction, Space lights or harvests, Enter starts and ends a link, Escape cancels; visible focus ring; `aria-live` text for link refusals and new constellations.
- [ ] Ambient life: twinkling, drifting nebula (pre-rendered), pulses along links. `lowPower` (coarse pointer or average frame > 22 ms for 3 s) drops to 200 particles and no pulses.
- [ ] Verify: contrast of dock text on its panel ≥ 4.5:1; `pnpm build` output JS < 300 KB gzipped (lazy-load pixi with dynamic `import()` if over); a 64-star sky with 80 links holds 60 fps on desktop. `pnpm check && pnpm test`. Commit `feat: music, accessibility, performance`.

### Task 13: End to end, packaging and final review

**Files:** `e2e/{meta,mobile}.spec.ts`, `Dockerfile`, `.dockerignore`, `README.md`

- [ ] e2e, desktop plus `iPhone 14` contexts: upgrade bought by one appears for the other; reload keeps identity and colour; server restart reconnects both; no horizontal scroll and all dock and sheet controls ≥ 44 px on the mobile viewport; interrupted drag leaves no link. Run WebKit and Chromium.
- [ ] Dockerfile: multi-stage on `node:24-slim`, `pnpm build`, production dependencies only, `VOLUME /data`, `DB_PATH=/data/loom.db`, port 8788, non-root user. `docker build -t constellation-loom . && docker run` then create a room through it.
- [ ] README: run, test, deploy, env vars (`PORT`, `DB_PATH`, `ALLOWED_ORIGINS`), note that hosting needs HTTPS, and backup of the database file.
- [ ] `pnpm check && pnpm test && pnpm e2e` all green. Commit `chore: e2e, docker, readme`.
- [ ] Final review: one subagent, model `opus`, over the whole branch against the spec, this plan's Global Constraints and Review Focus. Fix findings, re-run all checks, commit.
