# Constellation Loom

A cooperative incremental game in the browser. Open stars by clicking, link them into loops that wake and produce
Starlight, build in them, and rebirth the sky for lasting upgrades. Up to six players share a room by its link.

Rules and numbers: [docs/superpowers/specs](docs/superpowers/specs), tuned in `src/shared/balance.ts`.

## Run

Needs Node 24 or later and pnpm.

```sh
pnpm install
pnpm dev                  # development, with reload
pnpm build && pnpm start  # production, http://localhost:8788
```

With Docker:

```sh
docker build -t constellation-loom .
docker run -p 8788:8788 -v loom-data:/data constellation-loom
```

| Variable | Default | |
|---|---|---|
| `PORT` | `8788` | HTTP and WebSocket port |
| `DB_PATH` | `data/loom.db` (`/data/loom.db` in Docker) | SQLite database |
| `ALLOWED_ORIGINS` | none | Extra page origins allowed to connect, comma separated (for a proxy that changes the host) |

## Test

```sh
pnpm check         # types
pnpm test          # unit and server tests
pnpm test:pacing   # bot playthroughs, about a minute
pnpm e2e           # Chromium and WebKit; set PORT if 8788 is taken
```

## Deploy

`deploy/deploy-v2.sh` builds the current commit on the home server and swaps the running container to it.

## Back up

Everything is in the database directory (`/data` in Docker). Copy it with the server stopped, or use SQLite's
backup command; with the server running, `loom.db` alone misses what is still in `loom.db-wal`.

## Playing

Tap a locked star to open it (hold to repeat). Drag between open stars, or tap one and press Link, to weave. Tap inside
a loop, or press Build, for buildings. Tap a link to unravel it
(half its cost comes back, and buildings in a broken loop are refunded). Right click or Ping points a star out to the team. Keyboard: arrows move between
stars, Space clicks, Enter links, Escape cancels, C centres.

No accounts: anyone with a room's link can play in it, and the scoreboard is a friendly one.
