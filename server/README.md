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
| `GET /admin/instances` | every room and server-monster instance: heroes (HP), bots, monsters alive, boss, Vyrnax phase / gauntlet stage |
| `GET /admin/player?id=N` | one player's session: traffic, speed flags, fighter HP and the anomaly log (anti-cheat flags, rate-limit drops, gate refusals, kicks) |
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
node --expose-gc test/soak.mjs 50 30  # soak: 50 bots, 30 virtual minutes (~70 s real), memory growth check
```

Environment: `PORT`, `SUPABASE_URL`, `SUPABASE_JWT_SECRET` (optional), `SUPABASE_PUBLISHABLE_KEY` (defaults to the
game's public key), `MP_ADMIN_TOKEN`, `MP_CORS_ORIGIN` (admin API origin, default `*`), `MP_MOTD` (message of the day),
`MP_FILTER_WORDS` (comma list for the chat filter), `MP_DEV_AUTH=1` (local tests only).

## Reconnects, restarts and limits (M7)

- **Phones**: the game reconnects by itself when the link dies silently (no message for 8 s; it pings every 5 s),
  when the player comes back to the page (more than 25 s in the background → a fresh connection at once, iOS drops
  sockets of backgrounded Safari), when the network changes (`online` / connection change) and after a back-forward
  cache restore. Within the **60 s grace** the player gets the same session back: same id, party and dungeon / raid
  instance. A live raid or gauntlet with nobody left **freezes for 20 s** (`mpRunGraceSecs`) instead of resetting.
  While offline the zone falls back to its own monsters (solo rules), exactly like a server outage.
- **Server restart / deploy**: Fly sends SIGTERM → the server tells everyone "Server restarting, reconnecting shortly…",
  closes with code 1012, and clients retry every 1–2 s (jittered) for 45 s, then back off. Measured in the browser test: back
  online ~3 s after the new server is up. A restart loses only session state (positions, parties, running instances, mutes); the
  game shows "your party was reset". Saves are never involved.
- **Rate limits** (messages per second / burst, per connection): state 15/25, cast 8/14, potion 2/4, client-side PvE
  damage 12/20, chat 1/5, party 3/8, zone 1/4, ping 2/5, all together 40/80; 60 dropped messages in 10 s = kick. New
  connections per IP: 2/s, burst 30 (`Fly-Client-IP`). Measured peaks in tests and the soak: state 10/s (the client's
  cap), cast ≤ 4/s, everything else ≤ 3/s, no drops — at least 1.5–2× headroom everywhere. `/admin/stats` shows `peak`
  (msgs/s per type) and `dropWhy` so they can be re-checked with real players.
- **Soak** (`test/soak.mjs`, 50 bots for 30 virtual minutes: fields, dungeons, Vyrnax, the Colosseum, chat, parties,
  zone hops, 72 drop + resume): heap flat (19.0 → 18.2 MB after warm-up), ~2 ms CPU per 100 ms tick, no kicks, no
  drops, maps bounded (players, rooms, instances, monsters, timers).

## Launch checklist

Before switching anything on for players:

1. **Deploy** the server (path 1 or 2 above). `https://embervale-mp.fly.dev/health` answers `{"ok":true,…}`.
2. **Secrets on Fly only** (dashboard → app → *Secrets*): `MP_ADMIN_TOKEN` (long random string). Never `MP_DEV_AUTH`.
   No Supabase service-role key is needed — the server reads saves with each player's own token.
3. `fly.toml`: `SUPABASE_URL` set; `auto_stop_machines = "off"`, one machine (in-memory state lives on it).
4. **Admin portal → Multiplayer**: enter the server address + admin token → health, online list, instances load.
5. **Your phone first**: "Use the server above here" (this device only) → play: see yourself in the online list, chat,
   a party with a second device, a Warfront kill, a dungeon. Switch Wi-Fi ↔ mobile data mid-fight: back within ~10 s.
6. **Release the game** with `MP_URL` set (`js/net.js`), switches still off (`mpOn` 0, `mpMobs` 0) — nobody connects.
7. **Turn on presence**: `mpOn` = 1. Watch *Multiplayer → Online / Instances* and `/admin/stats` (`dropWhy`, kicks) for
   a day.
8. **Turn on the shared world**: `mpMobs` = 1 (field monsters, dungeons, Vyrnax, the Colosseum). Raid bots:
   `mpRaidBots` / `mpRaidSize`. Watch the instances list and the anomaly logs.
9. **Restart drill** once while few players are on: `fly apps restart embervale-mp` (or redeploy) — everyone should
   be back within seconds; post a broadcast first ("restart in 1 minute").
10. **Rollback** at any time: `mpMobs` = 0 → the zones' own monsters again; `mpOn` = 0 → multiplayer off. No game
    update needed; saves were never touched.

Known limits: one server machine (estimated well above 50 players: the 50-bot soak used ~2 % of a core); state is in memory (a restart resets
parties / running raid instances, not saves); bots wear blue +6 kits (see docs, balance note); the gate check fails
open if Supabase is unreachable (the game's own gate still applies).

