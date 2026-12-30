# Astrolink v2: design (formerly Constellation Loom)

Supersedes `2026-12-30-constellation-loom-design.md` where they differ. Everything not mentioned here (look, palette, sound style, identity, limits, accessibility, performance budget, technical constraints) stays as in v1.

**[Owner]** marks the owner's decisions. **[Builder]** marks calls made to fill gaps; the owner may overturn them.

## Intent
The first playable half felt too small. v2 is an almost endless sky that a team conquers by clicking stars open, weaves into structures that work on their own, builds inside, resets for stellar resource, and compares with other teams.

**Non-goals:** accounts, chat, matchmaking, shop, energy timers, data migration from v1 rooms.
**Anti-goals:** structures that draw links by themselves; a state with no way to earn or progress.

v1 non-goals now reversed **[Owner]:** scoreboard and prestige with permanent upgrades.

## Approaches
| Map | Trade-off | Decision |
|---|---|---|
| Seeded cells, store only touched stars | New ids, deltas, culling; effectively endless | **Picked** |
| Large finite map | Smaller change; has an edge, still needs deltas | Rejected |
| Expanding rings | Natural pacing; visible walls, state grows with unvisited stars | Rejected |

| Automation | Trade-off | Decision |
|---|---|---|
| Structures add clicks to nearby locked stars | Keeps linking a player act | **Picked [Owner]** |
| Structures also link | Removes the co-op planning | Rejected |

## Map
- Square grid, cell 120 world units, one star per cell, cell indices −4096..4095. Cell (0,0) is the centre.
- Position = cell × 120 + integer jitter −20..20 on each axis, from a hash of seed and cell. Integer arithmetic only.
- Magnitude 1, 2 or 4 (weights 70/22/8) from the same hash.
- Stars (0,0), (1,0), (0,1) start unlocked.
- Only touched stars are stored.

## Unlocking and earning
- **[Owner]** A star needs a number of clicks to unlock; the whole team fills the same star.
- **[Owner]** Clicks needed grow exponentially ("3, 10, 50, …"), and steeply (after stage 1). **[Builder]** Stepped by distance band, `band = floor(d / 240)`, `d` = distance from the centre: 3, 10, 50, 300, 2 000, 12 000, then ×6 per further band, capped at 10¹². The table and the factor are in `balance.ts`. Progress is shown on the star.
- **[Builder]** A locked star accepts clicks only if it is within base link range (260 + link upgrade) of an unlocked star.
- Holding the pointer repeats at 5/s. Server limit 12/s, burst 15, per player. No energy budget.
- **[Owner]** Clicking a **linked** star earns Starlight: `magnitude × (1 + floor(d/600)) × clickPower`.
- **[Builder]** Clicking an unlocked, unlinked star earns nothing; it says "link it to earn" and offers the Link handle.
- Unlocked stars produce nothing by themselves; only structures produce **[Builder]**.

## Links
- Between two unlocked stars, max length 260 plus bonuses, no crossing, not within 14 units of a third star, not inside a finished structure.
- **[Owner]** Cost grows with length and with the number of stars already linked. **[Builder]** formula: `ceil(length/10 × (1 + n/12)²)` (divisor raised from 8 by the pacing bot), `n` = stars that have at least one link.
- **[Builder]** While the sky has no link at all, the next link is free. This is how a team starts, and it removes every dead end: any link gives two stars that earn.
- Unravel: by its creator, or by anyone once the creator has been gone 24 h; refunds half of what was paid.

## Structures
- A structure is a closed loop of links with no other link inside it at the moment it closes. No size limit. `N` = stars on its perimeter.
- **[Owner]** No link remains inside a finished structure: when one forms, links within it (dead ends pointing inward, loose pieces) are removed and refunded in full. Saved rooms are cleaned the same way on load.
- **[Owner]** Zones never look superposed: the flood is the loop itself and the creature is drawn strictly inside it.
- **[Owner]** A loop cannot close while a star inside it is locked; the closing link is refused and says how many. (Saved structures from before the rule keep their shape, and the stars inside are opened.)
- Structures never overlap: a link whose middle is inside a structure is refused. A loop that would surround an existing structure is allowed as links but does not become a structure **[Builder]**.
- Detection: when a link is added, walk the planar face on each side of it (at each star take the next link clockwise), drop dead-end spurs, keep faces with positive area.
- **[Owner]** Bigger pays much more. Production: `0.2 × (N − 2)²` Starlight/s for a loop of N stars; ×1.5 if 2 or more players wove it **[Builder, kept from v1]**. **[Builder]** `(N − 2)²` rather than `N²`, so that cutting a loop with a link, or meshing the same stars into small shapes, always pays less than one big loop.
- **[Owner]** A structure never clicks by itself and never links. Only the click generator building clicks automatically (after stage 1).
- Removing a perimeter link dissolves the structure and refunds its buildings in full **[Builder]**. Remaining loops are not re-formed until a new link closes one.

**[Builder]** Loops that share stars count them twice in `(N − 2)²`, so a connected group of loops is scaled down to what one loop around all its stars would make whenever it would exceed that.

## Buildings (stage 2)
Slots: `min(5, floor(N/3))`. Anyone builds. Level L costs `base × 3^(L−1)`. Demolish refunds half; dissolving refunds all. Repeats allowed. **[Builder]** A Build button shows how many slots are free; a tap inside a structure opens its panel, and each slot is drawn inside the creature.
| Building | base | levels | effect |
|---|---|---|---|
| Click generator | 100 | 20 | **[Owner]** every 5 s, sends clicks to the locked star nearest the structure that is within reach: 5 at level 1, doubling per level (and per `auto` upgrade). Clicks beyond what the star needs are lost. Half as often with nobody connected. |
| Booster | 200 | 3 | **[Owner]** +25% per level to the Starlight of every other structure sharing at least one star |
| Prism | 150 | 3 | +50% per level to its own structure |
| Spindle (long links) | 250 | 3 | +60 link length per level for links touching this perimeter (best only) |

## Prestige (stage 2)
- **[Owner]** One player is enough (with a confirm dialog). It resets the game for the whole room.
- Gain: `floor(sqrt(unlockedThisRun / 50))` stellar, available from 1 (50 stars). Starting stars do not count.
- Resets sky (new seed), links, structures, buildings, Starlight. Keeps stellar, upgrades, records, players, team name.
- Upgrades, shared by the team, level L→L+1 costs L+1 stellar:
| id | per level | max |
|---|---|---|
| click | click power ×2 (unlock progress and earnings), so 2^level **[Builder]** | 10 |
| auto | click generators ×2, so 2^level **[Builder]** | 10 |
| yield | structure production +25% | 10 |
| reach | link length +20 | 10 |
| start | +4 starting stars around the centre (from next reset) | 5 |

## Offline
- **[Owner]** With nobody connected, structures keep producing into the shared pool for at most 8 h.
- **[Builder]** At 50% rate (as v1), for Starlight and click generators. "While you were away" shows Starlight and stars unlocked, if away ≥ 60 s.

## Scoreboard (stage 2)
- **[Owner]** Shows each team's best-ever run next to its current run.
- Columns: team name, players who acted, stars unlocked, largest structure, prestige count. Sorted by best-ever stars. Listed from 10 unlocked. Never room codes.
- Team name (1-24 characters) is editable by any player; default "Team" plus 4 random characters. Without accounts it is a friendly board.

## Removed from v1 **[Builder]**
Comet, collapse and vote, Nova, `brighter`/`longer`/`keen` upgrades, per-star passive production, remnants. Player colours and the two-weaver bonus stay.

## Sync
The server owns the state. `welcome` carries the whole sparse state; after that, deltas of changed entries at up to 10 Hz with a revision number, and a heartbeat every 2 s. A revision gap, or a socket that fell behind, gets a full state again. Actions carry the run number so clicks sent before a reset are dropped.

## Pacing targets (two players, 5 clicks/s each, greedy bot)
First structure ≤ 2 min; 450 stars unlocked between 60 and 180 min, with click generators (`pnpm test:pacing`). Measured: 100 to 104 min.

Measured at stage 1, before the steeper curve: first structure 3-24 s; 450 stars unlocked at 96-109 min.

## Look first
Stop for the owner after stage 1: endless sky, click-to-unlock, structures producing, saved.
