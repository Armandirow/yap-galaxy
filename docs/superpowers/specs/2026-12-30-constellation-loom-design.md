# Constellation Loom: design

## Intent
A co-op incremental browser game: friends light stars and weave links between them; closed shapes become constellations that multiply Starlight and wake creatures made of light. Calmer than a clicker, good alone, better together, beautiful to watch.

**Goals:** modern design, animation and sound on phone and desktop; co-op through planning and two-colour shapes; incremental progression over minutes, hours and days.

**Non-goals (v1):** accounts, text or voice chat, public matchmaking, leaderboards, shop, a second prestige layer, native apps.

**Anti-goals:** reflex mini-games; any mechanic that blocks progress when friends are absent; a puzzle with a fail state or dead end.

## Approaches considered
| Approach | Trade-off | Decision |
|---|---|---|
| Authoritative Node server, `ws`, SQLite | Own rooms and reconnect code; portable to home server or cloud | **Picked** |
| Cloudflare Durable Objects + PartyServer | No ops, but not self-hostable | Rejected: hosting undecided |
| Colyseus | Built for real-time movement games; offline progress still ours | Rejected |

Sync approach (builder's call): the server sends a full state snapshot whenever state changed (at most 10 per second) and at least every 2 s. The state is a few KB and there are at most 6 players, so this replaces patches or action replay and removes a class of desync bugs. Clients extrapolate Starlight between snapshots with the shared rate function; their own actions show as pending until a snapshot acknowledges them.

## Play
**Room:** created from the home page, joined by link `/r/<code>`. Code: 10 random base32 characters. Max 6 players, tuned for 2-4. Anyone with the link can play; the UI says so. Nickname (1-16 characters) plus a colour and shape assigned by the server.

**Starlight** is one shared pool. Anyone can spend it.

**The sky:** 1600 × 1000 world units. Sky number `k` (from 0) holds `min(24 + 8k, 64)` stars, placed from a seed with minimum distance 90. Each star has a magnitude 1, 2 or 4 (weights 70/22/8). Three stars near the centre start lit, pairwise within 200 units.

**Stars:** a lit star produces `0.2 × magnitude` Starlight/s. Lighting the n-th lit star costs `10 × 1.25^(n−3)`.

**Harvest:** tap a lit star for `magnitude × harvestMultiplier` Starlight. Server cap: token bucket per player, 8/s, burst 12.

**Links:** drag between two lit stars, or tap a star, press its "Link" handle and tap a second one (a plain tap harvests). A link is refused if it is longer than the maximum (260), crosses another link, passes within 14 units of a third star, or already exists. Cost: `ceil(length / 10) × 1.12^linkCount`.

**Unravel:** only the link's creator, any time, 50% refund. Constellations that used it dissolve.

**Constellations:** when a new link joins two stars that were already connected, take the shortest path between them before the link (breadth-first, neighbours in ascending star id). Path plus link is a cycle; if it has 3 to 8 stars and that star set is not already a constellation, it becomes one.
| stars | bonus |
|---|---|
| 3 | 0.5 |
| 4 | 0.8 |
| 5 | 1.2 |
| 6 | 1.6 |
| 7 | 2.0 |
| 8 | 2.5 |

A constellation woven by 2 or more players (link colours) has its bonus × 1.5. Star multiplier = `min(5, 1 + sum of bonuses of its constellations)`.

**Upgrades:**
| id | effect | cost | max |
|---|---|---|---|
| brighter | all production ×2 | 500 × 8^n | 10 |
| longer | max link length +40 | 300 × 6^n | 5 |
| keen | harvest ×3 | 100 × 5^n | 6 |

**Comet:** every 90-150 s (seeded) a comet crosses for 12 s. Each distinct player who taps it joins. On departure, if anyone joined: pool gains `max(50, 30 × productionPerSecond) × (1 + 0.5 × (participants − 1))`. Only while at least one player is connected.

**Presence:** teammates' cursors, their **ghost line** while dragging (the core planning tool), ping "link here" on a star, six emotes. Presence is lossy and never saved.

**Collapse (prestige):** available when at least 60% of the sky's stars belong to a constellation. Needs a majority of connected players within 30 s (solo: immediate). The sky folds into a point and a larger sky opens. Resets Starlight, stars, links and upgrades; grants one Nova: all production +50%, stacking. Past constellations remain as faint background art.

**No dead ends:** because creators can leave, any player may unravel a link whose creator has not been connected for 24 h (refund 50%). If 60% becomes unreachable because of link placement, players unravel and relink; the UI shows how many stars are still unwoven.

**Offline:** when no player is connected, the sky earns 50% of production, for at most 8 h. The next person to join sees a "while you were away" screen with the amount and time, if they were away at least 60 s.

**Sky placement:** each star is placed within link range of an earlier one, so the 60% goal is always reachable.

**Pacing targets** (two players, greedy bot): first constellation ≤ 90 s; first Collapse available between 20 and 30 minutes. Balance numbers may be tuned to hit these; the headless bot test is the judge.

## Look and sound
**Palette:** void `#0B0A1A`, violet `#7B5CFF`, magenta `#FF4FD8`, ice `#9BE8FF`, amber `#FFB443`, text `#F4F1FF`. **Type:** Space Grotesk headings, Space Mono counters, self-hosted (OFL). **Shapes:** thin glowing lines, hexagons, orbits. All art is drawn by code; no image assets.

The sky is alive when idle: stars twinkle, nebula drifts, light pulses travel along links, each constellation fills with a faint shape and a creature whose outline follows its stars and slowly breathes.

**Sound:** synthesized with raw Web Audio, no sample files. Glassy FM bells, soft analog-style bass, ambient pad. Each star has a note from a pentatonic scale (by height in the sky), so a link plays two notes and a finished constellation plays its stars as an arpeggio, then joins the ambient sequence (at most 8 voices in it, newest win). Audio starts on the first gesture.

| Event | Animation | Sound |
|---|---|---|
| Light a star | ignition flare, ring expands | rising bell |
| Harvest | star pops, motes fly to the counter | tick bell, random pitch |
| Drag a link | elastic line, valid targets glow, invalid reason shown | string tension tone |
| Link woven | line draws itself, pulse travels it | the two notes |
| Constellation | shape floods with light, creature wakes, camera nudge | arpeggio, bass swell |
| Two-colour constellation | both colours spiral together | added harmony |
| Comet | trail, brighter per participant, shower | shimmer, chime |
| Collapse | sky folds to a point, bursts into the new sky | silence, then deep bloom |
| Join / leave | small orbit appears / fades | hello / goodbye notes |
| Return | counter rolls up, stars relight in a wave | soft wash |

**Layout:** desktop: sky fills the screen; 320 px right dock with tabs Upgrades, Constellations, Team; top bar with Starlight, rate, weave progress, room link, sound button. Phone portrait: compact top bar, sky with pinch-zoom and pan, bottom sheet with the same tabs. A drag starting on a star draws a link; elsewhere it pans. Touch targets ≥ 44 px (stars have an enlarged hit area), safe areas respected.

**Accessibility:** reduced motion follows the OS with an in-game override (no camera moves, crossfades instead); mute plus master, music, effects and teammate volume sliders, remembered; contrast ≥ 4.5:1 text, 3:1 controls; colour never the only cue (players also have shapes and link dash styles); keyboard playable (arrow keys move between stars, Enter starts and ends a link); nothing flashes more than 3 times a second.

**Performance:** 60 fps on desktop and a mid-range phone; particles capped at 600 desktop / 200 phone, pooled; device pixel ratio capped at 2; glow from pre-rendered sprites, no live blur; ≤ 24 audio voices; rendering pauses in hidden tabs; initial JS < 300 KB gzipped.

## Technical constraints
- Node ≥ 24, pnpm, TypeScript `~5.9` (not 7: svelte-check needs the JS compiler API).
- Svelte 5, Vite 8, PixiJS 8, `ws` 8, zod 4, built-in `node:sqlite`, Vitest, Playwright. No other runtime dependency without a stated reason.
- One package. `src/shared` (pure: no I/O, no `Date.now()`, no `Math.random()`), `src/server`, `src/client`.
- Plain JS numbers; one `formatNumber` function (the economy stays far below 1e15 per design).
- The server is the only writer of state. Clients send intentions, never amounts.
- Identity: server-issued random player token in `localStorage`; only its SHA-256 hash stored. Reconnect with backoff and on `visibilitychange`, then fresh snapshot.
- Every message validated; size limit 4 KB; Origin checked; room creation limited per IP.
- Save format has `schemaVersion`; save dirty rooms every 5 s, on last disconnect and on SIGTERM; unload empty rooms.
- Protocol carries a version; a client on an old version reloads.
- Ship one Dockerfile; data in a mounted volume. Ports: server 8788, Vite dev 5174.

## Look first
Before meta systems (upgrades, comet, collapse), build lighting stars, linking, one constellation with its creature, its animation and audio, synced between two devices, and **stop for the owner to try it**.

## Left to the builder
Exact curves, star placement algorithm, creature drawing technique, component breakdown, synth patch details, copy.
