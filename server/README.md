# Embervale live multiplayer server

A small Node.js program that lets players see each other, chat, party up and fight each other in the
Warfront (live PvP). It never stores heroes: logins stay Supabase, saves stay the Supabase cloud save + the device. If the
server is down the game simply plays solo as before.

Design, protocol, trust model and costs: [`docs/multiplayer.md`](../docs/multiplayer.md).

## What you (the owner) do — Fly.io, path 1: "Launch from GitHub" (recommended)

You already have a Fly.io account linked to GitHub. Everything Fly needs is in the repo: `fly.toml` (repo root) and
`server/Dockerfile`.

1. **Open Fly.io → Launch** (dashboard: <https://fly.io/dashboard> → *Launch an app* → *Launch from GitHub*) and pick
   the `embervale-online` repository, branch `main`.
2. On the settings screen check (they come from `fly.toml`, change only if they differ):
   - **App name:** `embervale-mp` (if it is taken, pick another, e.g. `embervale-mp-yourname`, and use that name below)
   - **Region:** `sjc` (San Jose)
   - **Machine:** `shared-cpu-1x`, **512 MB**
   - **Working directory / config:** repository root (the `fly.toml` there points at `server/Dockerfile`)
   - Leave databases (Postgres, Redis, Tigris) **off**: the server needs none.
3. Press **Deploy**. The first build takes 2–4 minutes.
4. **Make sure exactly one machine runs** (the world lives in the memory of one machine; two machines = two worlds):
   dashboard → your app → *Machines*: if there are 2, destroy one (or in a terminal: `fly scale count 1 -a embervale-mp`).
   Auto-stop is already **off** in `fly.toml`, so the world stays up.
5. **Secrets** (dashboard → app → *Secrets* → *New secret*, or `fly secrets set NAME=value -a embervale-mp`).
   Type them only into Fly — never into chat, code, or GitHub issues:
   - `MP_ADMIN_TOKEN` — make up a long random password (e.g. 32+ letters/digits; a password manager's generator is fine).
     It unlocks the admin API (online list, kick, mute, broadcast). Keep a copy in your password manager.
   - `SUPABASE_URL` is already set in `fly.toml` (it is public). Nothing else is required for Phase 1:
     the server checks sign-ins against Supabase's public keys.
   - *Optional:* `SUPABASE_JWT_SECRET` — only if your Supabase project still uses the legacy "JWT secret"
     (Supabase → Project Settings → JWT Keys). With the newer asymmetric keys it is not needed.
   - Live PvP needs **no extra secret**: the server reads a fighter's save read-only with that player's own sign-in
     and sends honor through the existing honor function. (No service-role key anywhere.)
6. **Check it is up:** open `https://embervale-mp.fly.dev/health` in a browser. You should see something like
   `{"ok":true,"online":0,...}`.

## Test it on your own phone first (nobody else is affected)

The game only connects when told to. To try the live server on just your device:

- Open the game once with `?mp=wss://embervale-mp.fly.dev` added to the address, e.g.
  `https://<your-pages-site>/index.html?mp=wss://embervale-mp.fly.dev`, **or**
- In the admin portal → *Multiplayer* card → *Server address for this device* → `wss://embervale-mp.fly.dev` → Save.
  (Stored on that device only; *Off* removes it.)

GitHub Pages is HTTPS, so the address must start with **`wss://`** (not `ws://`). Fly gives the app HTTPS/WSS
automatically. Note: the multiplayer code has to be part of the live game (shipped behind the switch) before any
player — including you — can connect; deploying the server first is fine, it just waits.

## Turn it on for everyone

1. In `js/net.js` set `export const MP_URL = 'wss://embervale-mp.fly.dev';` and release the game as usual.
2. Admin portal → *Tuning* → knob **`mpOn` = 1**. Players connect within ~3 minutes (or on their next start).
   **`mpOn` = 0** turns it off again for everyone, no update needed.

Live PvP knobs: `warfrontRivals` (rivals when you are alone), `warfrontRivalsPerHuman` (rivals removed per other
live player, default 1), `pvpHonorGap` (0 = off: no level-gap honor rule, today's behaviour), `pvpAfkSecs` (180),
plus the existing `pvpDmgMult`, `pvpArmorK`, `pvpPotCd`, `pvpRegenMult`.

Shared world (Phase 3): **`mpMobs` = 1** (or Fly env `MP_MOBS=1`) moves field monsters, dungeon instances, the
Vyrnax raid and the Sunken Colosseum onto the server (the `colo*` knobs tune it exactly like the solo game); `mpRaidBots` / `mpRaidSize` (bot fill-ins, default on / 4), `mpRaidSleepLocked` (1 = the wyrm sleeps while every hero
in the instance is locked out, like solo), `mpMobIdleSecs`,
`mpDungeonIdleSecs`. Off by default: turn on after testing on your own phone.

Other knobs: `mpMaxHeroes` (other players fully drawn per screen, default 20), `mpPartyXp` (shared party XP,
default 0.5 = half the kill's XP), `baneHire` (0 = take Bane off the hire list once enough real players are online).

## Path 2 (backup): GitHub Actions

`.github/workflows/deploy-server.yml` tests the server on every push to `main` that touches `server/` and deploys it
with `flyctl` **only if** the repository secret `FLY_API_TOKEN` exists. Use it instead of path 1, not both:

1. Terminal: `fly tokens create deploy -a embervale-mp` (or dashboard → app → *Tokens*), copy the token.
2. GitHub → repository → *Settings* → *Secrets and variables* → *Actions* → *New repository secret*:
   name `FLY_API_TOKEN`, value = the token.
3. Push a change under `server/` (or run the workflow by hand: *Actions* → *Multiplayer server* → *Run workflow*).

## Cost (Fly.io, December 2026 list prices — check fly.io/pricing)

| Item | Estimate |
|---|---|
| 1 × shared-cpu-1x, 512 MB, always on | about $3.30 / month |
| Outbound traffic (North America ~$0.02/GB) | measured 6 KB/s per player when 50 players stand in one zone; typical play far less → $0.10–$3 / month for < 50 players |
| Total | **about $4–7 / month**; under Fly's usual small-bill waiver you may pay nothing |

## Admin API

All admin calls need `Authorization: Bearer <MP_ADMIN_TOKEN>`. The admin portal's *Multiplayer* card uses them.

| Call | What |
|---|---|
| `GET /health` (no token) | `{ok, online, rooms, parties, version}` |
| `GET /admin/online` | who is online: name, class, level, zone, party (no emails, no user ids) |
| `GET /admin/stats` | traffic, CPU, memory, kicks |
| `GET /admin/flags` | live PvP anti-cheat log (rejected speed/cooldown/range/forged… actions) + honor submissions |
| `POST /admin/broadcast {"msg":"..."}` | system message to everyone |
| `POST /admin/kick {"name":"Hero"}` | disconnect a player (they can come back) |
| `POST /admin/mute {"name":"Hero","minutes":60}` / `POST /admin/unmute {"name":"Hero"}` | chat mute (in memory: a restart clears it) |

## Run it locally

```bash
cd server && npm ci
npm test                          # unit tests (auth modes, validation, rooms, chat, parties, reconnect)
MP_DEV_AUTH=1 PORT=8787 npm start # accepts unsigned "dev:<id>" tokens: NEVER in production (refused with NODE_ENV=production)
# game: http://localhost:8000/index.html?mp=ws://localhost:8787&mpdev=1
node test/load.mjs 50 60          # 50 bots, 60 s: server CPU + bandwidth
node test/pvp_matrix.mjs 30       # full live-PvP fights for every class pair (real server code)
```

Environment: `PORT`, `SUPABASE_URL`, `SUPABASE_JWT_SECRET` (optional), `SUPABASE_PUBLISHABLE_KEY` (defaults to the
game's public key), `MP_ADMIN_TOKEN`, `MP_CORS_ORIGIN` (admin API origin, default `*`), `MP_MOTD` (message of the day),
`MP_FILTER_WORDS` (comma list for the chat filter), `MP_DEV_AUTH=1` (local tests only).
