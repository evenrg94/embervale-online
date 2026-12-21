# Embervale Online — live multiplayer

Status: **Phase 1 built and tested locally** (see players, chat, parties), behind a switch that is **off** for live
players. **Phase 2** (live PvP in the Warfront) — see the Phase 2 section. Server code: `server/`, client: `js/mp.js`
(network + other heroes) and `js/mpui.js` (chat, party frames, menus). Owner steps: `server/README.md`.

## 1. Carry-over guarantee (owner rule: all data and current characters carry over)

- **No new account system.** Players sign in exactly as today (Supabase: guest/anonymous or email account). The game
  hands its existing Supabase access token to the multiplayer server, which only *verifies* it.
- **No new save store.** The Supabase cloud save (`characters` table via `save_character`) plus the device copy
  (localStorage) stay the single source of truth for heroes, gear, gold, honor, quests, mail, storage, pouch, hotbar…
  The multiplayer server keeps only throw-away session state in memory: positions, chat history (last 30 lines per
  channel), parties, mutes. A server restart loses nothing a player owns.
- The client sends the server a **display copy** of the hero (name, class, level, promotion, the look used to draw
  the model). It never writes it back anywhere; `js/mp.js` / `js/mpui.js` do not call any save function.
- **No SQL changes** in Phase 1. Phase 2 also needs none (it uses the existing `submit_honor` RPC and reads saves with
  the player's own sign-in, read-only). Any future SQL goes into a new additive, idempotent `supabase/schema_v11.sql`
  (new tables/functions only — never altering or dropping existing ones).
- **Switch off = today's game.** With `MP_URL` empty (as shipped) or knob `mpOn` ≠ 1, `mp.js` never opens a
  connection, never mounts UI, never touches the scene; the hooks in `game.js` are no-ops.
- **Tested** (`tools/t_mp_carry.py`): a real-looking Lv44 Gladiator (Bane's +10 raid gear, pouch, 10-slot hotbar,
  promotion, honor in two brackets, storage, finished quests) is loaded from the (mock) cloud, played with the switch
  OFF and — from the same starting save — played ONLINE (connected, chatting). The two cloud saves are identical apart
  from bookkeeping (`savedAt`, `playSec`, `saveSeq`, `savedBy`, `pos`, `hp`, `mp`); all gameplay data is byte-identical
  to the original; no multiplayer field is written into the save; after a reload the device copy equals the cloud copy
  and the hero list shows the same Lv44 hero.

## 2. Architecture

```
 phone / PC browser (GitHub Pages, HTTPS)                 Fly.io (1 machine, sjc)            Supabase
 ┌───────────────────────────────┐   wss:// JSON frames   ┌──────────────────────────┐  JWKS / auth   ┌──────────┐
 │ game.js  ── hooks ──> mp.js ──┼───────────────────────>│ server/src/server.js      │<──────────────>│ Auth     │
 │   (solo game as today)  mpui.js│<───────────────────────│  rooms · interest · chat  │                │ cloud    │
 │ net.js: Supabase saves (same) │                        │  parties · admin API      │                │ saves    │
 └───────────────────────────────┘                        └──────────────────────────┘                └──────────┘
```

- **One process, in-memory state**, one Fly machine. < 50 players need ~3% of one shared CPU (measured below).
  Two machines would split the world, so `fly.toml` and the workflow pin it to one.
- **Rooms = zones** (`G.s.zone`). Towns/fields/the Warfront are shared rooms. **Dungeons are instanced per party**
  (`zone#p<party>`; solo players get their own). **Raids stay solo/bot** for now (`zone#u<player>`), exactly as today.
- **Interest management** per viewer: players within **60 m** are sent at the full 10 Hz, **60–150 m** at 2 Hz,
  beyond 150 m (+10 m hysteresis) not at all (the client removes them). Idle players cost nothing: an entry is only
  sent when that player's state changed since the viewer last got it.
- **Client rendering**: other heroes are built with the game's own hero builder (`buildHero` → procedural or glTF
  model, same look data: gear colours/sets, weapon type, rarity tiers, +enhancement glows, shield, mount), drawn
  **130 ms in the past** and interpolated between snapshots (adaptive for 2 Hz far players; ≤ 200 ms extrapolation
  while moving), with walk/run/attack/cast/dead/mounted animations and nameplates (green ◆ for party members).
  At most **20** (knob `mpMaxHeroes`) closest are fully drawn, one new model built per frame (no hitch), models
  further down the list are disposed (`disposeTree`; `renderer.info.memory` verified flat).

## 3. Protocol (v1)

Compact JSON text frames (`ws`, no compression). Why JSON, not binary: < 50 players, ≤ 6 KB/s per phone in the worst
case measured (50 players in one zone); JSON keeps the no-build-step client simple and debuggable, and snapshot entries
are already arrays of quantised integers (`[id, x·10, y·10, z·10, yaw·100, anim, hp%, atkCounter, vx·10, vz·10]`),
within ~1.5× of a hand-packed binary format. `perMessageDeflate` is off (CPU on phones/server for tiny frames).

| client → server | meaning |
|---|---|
| `hello {v, tk, h:{id,name,cls,lv,promo,look,mount}, z, k, p}` | first frame: token, hero display copy, zone + kind, position |
| `st {p:[x,y,z], r, v:[vx,vz], a, h, c, tp?}` | own state, ≤ 10 Hz and only when changed; `tp` = portal/respawn/scroll |
| `zone {z, k, p}` | zone change (server answers `zr` — everything after it belongs to the new room) |
| `look {h}` | gear / level / mount changed (checked every 2 s on the client) |
| `chat {ch:'z'|'w'|'p'|'wh', m, to?}` | zone / world / party / whisper (by hero name) |
| `pinv {n}`, `pacc {fi}`, `pdec {fi}`, `pleave`, `pkick {id}`, `plead {id}` | party |
| `kill {k, l, b, x, z}` | "I killed mob k (level l, kind b) at x,z" — relayed to party members for shared credit |
| `ping {c}` / `bye` | RTT / leaving now (no grace period) |

| server → client | meaning |
|---|---|
| `welcome {id, hz, s, resumed, n, motd}` | your net id, tick rate, server clock, online count |
| `pj {p:{id,n,c,l,pr,lk,mt,g,pa}}` / `pl {id}` | a player enters / leaves your interest (profile incl. look) |
| `s {ts, e:[...]}` | snapshot of changed nearby players, server timestamp for interpolation |
| `c {ch, f, fi, m, ts, to?}` · `hist {ch, l}` | chat line · history on join / zone change (last 30 per channel) |
| `party {p:{id, ld, m:[{id,n,c,l,pr,hp,z,on,ld}]}|null}` · `pinv {fi,f,c,l}` | party frames (pushed on change, ≤ 1 Hz) · invite |
| `kill {...}` | a party member's kill near you: grant shared XP + quest credit |
| `err {c, m}` · `kick {r}` · `on {n}` · `pong` | refusals (rate/mute/…) · disconnect reason · online count |

Ticks: 10 Hz snapshots, party frames 1 Hz, online count every 10 s, ws ping every 10 s (2 missed = dropped).

## 4. Sessions, reconnect, offline

- **Auth**: the token is checked once per connection — (a) Supabase **JWKS** (asymmetric keys) via `jose`,
  (b) **HS256** with `SUPABASE_JWT_SECRET` (legacy projects), (c) fallback **`/auth/v1/user`** with the publishable key
  (cached 60 s). `MP_DEV_AUTH=1` accepts unsigned `dev:<id>` tokens for local tests and is refused with
  `NODE_ENV=production`. Tokens are never logged; logs carry a 10-char hash of the user id, no names/emails/IPs.
- **One connection per account**: a new login kicks the old connection (`kick session`) — the same rule as the
  game's single-session claim in `net.js`; a device that loses the Supabase claim also disconnects from multiplayer.
- **Reconnect/resume**: a dropped player keeps id + party for 60 s (party frame shows "offline"); the client
  reconnects with backoff 1-2-4…30 s and resumes. Server restarts: clients get a system line and reconnect.
- **Offline**: if the server is unreachable the game plays solo exactly as before; the chat button shows a grey dot
  and a small "offline" tag.

## 5. Trust model and limits (Phase 1)

Phase 1 is **presence and social only**: nothing a player can gain is decided by the server, and nothing the server
relays can change another player's save except shared party XP/quest credit (below).

- **Validation**: every frame is size-capped (8 KB, frames above close the socket), JSON-checked and type/range
  checked; zone keys `^[a-z][a-z0-9_]{0,31}$`; names cleaned (no markup/control chars); the look object is reduced to
  plain numbers/short safe strings/booleans, depth ≤ 3, ≤ 3 KB. Name and class are fixed for a session.
- **Movement**: a per-player movement budget refills at 26 m/s (base run 7.2 × best mount 2.0 × move buffs + slack)
  with a 30 m burst (dashes, knockbacks); faster claims are clamped toward the target, so other players never see a
  teleport. Flagged teleports (`tp`: portals, respawn, scrolls) are allowed 6 in a burst, then 1 per 2 s.
- **Rate limits** (token buckets, per connection): all 40/s, state 15/s, chat 1/s (burst 5) + world 1 per 4 s,
  party 3/s, kill 4/s, look 0.5/s, zone 1/s. Dropped/invalid frames count as strikes; 60 strikes in 10 s = kick.
  Slow clients: snapshots are skipped above 512 KB buffered, kicked above 2 MB.
- **Chat**: length 200, filter hook (`server/src/filter.js`: masks a word list, blocks gold-seller links, de-shouts),
  repeat-spam block, admin mute (in memory), client-side block list (chat, whispers, invites; `/block name`).
- **Shared party credit — the trust gap**: the killer's client reports the kill; the server checks the killer is in a
  party and within 25 m of the reported mob position, and relays it to members in the same room within 50 m; the
  receiving client checks zone/distance and grants `mobXp × its own level factor × knob mpPartyXp (0.5)` plus quest
  kill credit (no gold, no loot: each player keeps their own drops). A modified client could fake kills for its party
  members (XP/quests only — the same power a modified client already has over its own save today). **Phase 3 closes
  it**: shared mobs run on the server, so the server itself knows who killed what.

## 6. Costs (< 50 players)

Measured with `server/test/load.mjs` (50 bot players **all in one zone**, 80% walking at any time — the worst case):
server CPU **2.4 %** of one core, 81 MB RAM, **6.2 KB/s down / 0.5 KB/s up per player**, 1.1 GB/hour total outbound.
Realistic play (players spread over 20 zones, many idle) is a fraction of that.

| | per month |
|---|---|
| Fly.io shared-cpu-1x 512 MB, always on | ~$3.30 |
| Outbound traffic at $0.02/GB (NA): realistic 10 avg players ≈ 5–30 GB | $0.10–$0.60 (worst case 50 players non-stop in one town ≈ $16) |
| Supabase | no change (one token check per connection) |

## 7. Client UX

- Chat: 💬 button (bottom-left above the joystick on phones; unread badge, pink for whispers; green/grey dot =
  online/offline). Panel with tabs Zone / World / Party / Whisper; input lifts above the phone keyboard; Enter or `/`
  opens it on desktop. Collapsed, chat lines also scroll by in the game log. Commands: `/w name msg`, `/r`, `/p`,
  `/z`, `/world`, `/invite name`, `/leave`, `/kick name`, `/lead name`, `/follow name`, `/block` `/unblock`, `/who`,
  `/help`. Tap a name in chat to whisper.
- Tap a player → Whisper · Invite · Inspect (portrait + gear list) · Follow · Block (+ Make leader / Remove for the
  party leader).
- Party frames: top-left on desktop (below the quest tracker), compact top-right under the menu on phone portrait:
  class icon, name, level, HP bar, zone if elsewhere, ♛ leader, greyed when offline, Leave button. Invites appear as
  a card with Accept / Decline (auto-decline from blocked players).
- Follow-leader hook: `__MP.follow(remote)` walks after a player with the game's walk-to pathing until the joystick
  is used.
- Bane: unchanged. Knob `baneHire` = 0 removes him from the hire list once enough real players are online.

## 8. Phase 2 — live PvP in the Warfront (owner: no matchmaking)

**The Warfront becomes one shared open-PvP room for all levels.** Everyone who enters the Warfront is in the same
room and can attack and be attacked by any other player there; outside the Warfront players cannot hurt each other.
Simulated rivals stay as filler only when few humans are present (admin knob). Details, implementation and test
results: section 9 (filled in when Phase 2 lands).

Design:
- **Server-authoritative hits.** Clients send *intents* (`skill id + target id`), never damage. The server loads each
  fighter's save **read-only** from Supabase with the player's own sign-in token (RLS: own row only; no service-role
  key needed), computes stats with the **same formulas module the client uses** (shared ES module), validates skill
  id ownership, cooldowns, GCD, mana, range and line of sight (with latency tolerance), rolls hit/crit/block/pierce,
  applies damage, CC, potions (server cooldowns) and death; clients only display results.
- **Honor** through the existing `submit_honor` RPC, called by the server **as the player** (their token + claim
  session id), into the bracket of the player's own level (`honor_bracket_of`, schema_v9), with the game's existing
  level-difference rules. Respawn at the Warfront camp. Leavers/AFK rules, anti-cheat logging (speed, teleport,
  impossible damage/cooldowns) visible in the admin Multiplayer tab.

## 10. Phase 3 — shared world (rough effort)

Shared mobs, dungeons and raid bosses run on the server (spawns, AI, aggro, damage, loot rolls), so party credit and
loot become server-decided and the trust gap in §5 closes. Needs the monster/AI/loot code split into a shared module
like the Phase 2 combat formulas. Effort: **4–8 weeks** (AI + pathing on the server is the bulk), then raids
(Vyrnax/Colosseum mechanics, telegraphs) another 3–4 weeks.
