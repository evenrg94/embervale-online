# Embervale Online — live multiplayer

Status: **Phase 1** (see players, chat, parties), **Phase 2** (live PvP in the Warfront, incl. line of sight,
knock-back, live gear reload) and **Phase 3a–c** (shared field monsters, dungeon instances, the Vyrnax raid with bot
fill-ins, the Sunken Colosseum) built and tested locally, behind switches that are **off** for live players (`mpOn`,
`mpMobs`). Offline / switches off, both raids are exactly today's solo versions. Server code: `server/`, client: `js/mp.js`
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
- **No SQL changes.** Phase 2 also needs none: it reads saves read-only with the player's own sign-in and sends honor
  through the existing `submit_honor` RPC (no schema_v11 was needed). Any future SQL goes into a new additive, idempotent `supabase/schema_v11.sql`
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

## 8. Phase 2 — live PvP in the Warfront (built, behind the same switch)

Owner decision: **no matchmaking — the Warfront is one shared battle zone for all levels.** Everyone in the Warfront
is in the same room and can attack and be attacked by any other player there (party members excepted); outside the
Warfront players cannot hurt each other (the server ignores PvP intents in every other room).

**Server-authoritative combat** (`server/src/pvp.js`):
- On entering the Warfront the server loads the hero's **cloud save read-only, with the player's own sign-in token**
  (Supabase RLS: own rows only; the row's `user_id` must match the token) and computes stats and the skill bar with the
  game's own `js/items.js` (`computeStats`, `skillsFor`). No service-role key is needed (least privilege); the token
  is refreshed by the client every 30 s if Supabase rotated it, kept in memory only, never logged.
- Clients send **intents** only: `cast {sk: skillId|null(basic), tg: playerId, r: facing}`, `pot {k}`, `pve {d}`
  (damage from the local simulated rivals — it can only hurt the sender), `rsp` (respawn). Anything like `d`/`dmg`/`hp`
  in a cast is ignored and logged as **forged**.
- Checks: skill must be on the hero's bar (from the save), not passive/locked; cooldown and global cooldown
  (±150 ms jitter), mana (server MP with the game's regen), stun/silence, basic-attack speed (`atkSpd`), target alive in
  the same room and not a party member, **range** (+3 m latency tolerance). Line of sight is **not** checked yet: the
  server has no zone geometry (the Warfront is mostly open) — Phase 3 brings the zone map server-side.
- Victims are chosen by the server from its own positions: single / cone (facing, 0.45 dot) / aoeSelf / aoeTarget (at
  the target's position, with the skill's delay) / line / chain (jumps ≤ 9 m, ×0.85) / dash; heal, shield, mana and
  buff skills apply to the caster's server copy.
- Damage: `js/combat.js` — the **same module the game now uses** for its own hurtPlayer/rollDmg (a unit test proves the
  refactor is identical on 300 seeded cases): damage roll (atk or spell × skill mult × ±10 % × dmg buffs, crit chance
  and crit damage, next-crit buffs), hit/evasion (+10 % aim for skills, dodge buffs), **block** (×0.5), **PvP armor
  curve** with **crossbow pierce**, magic (mage/cleric skills, mage basics) = part armor + **resist**, damage
  reduction, armor break, weaken, absorb shields, mana shield, execute; **CC**: stun, root, slow, silence, weaken,
  armor break, damage over time (ticks every second). Knock-back/pull are not applied to players yet.
- Movement: rooted/stunned players' moves are refused by the server (logged as `cc-move`), slowed ones get a slower
  speed budget; the client applies the same root/slow/silence locally.
- **Potions**: server cooldown (knob `pvpPotCd`, 8 s), stock counted from the save at entry, level requirement.
- **HP ownership**: in the live Warfront the server owns the hero's HP/MP and pushes changes (`me`); the client shows
  them. Simulated rivals are still client-side PvE: their hits are mitigated locally and reported as `pve`.
- **Death / respawn**: the server decides deaths (kill feed line in zone chat); respawn at the Warfront camp with
  60 % HP/MP (same as today).
- **Leaver rule**: leaving the Warfront or disconnecting within 10 s of being hit by a player counts as a death to that
  player ("fled"). **AFK**: a player who has not moved or acted for `pvpAfkSecs` (180 s) gives no honor when killed.
- **Honor** (current rules kept, see "flags" below): 6–10 honor per player kill, decided by the server and shown to
  the killer's client, which adds it to the hero (spendable honor + rank) exactly like a rival kill, plus the rival-kill
  XP/gold/5 % green drop and "defeat rivals" quest credit. For the **leaderboard** the server keeps a per-player
  "match" (same rules as the game: ends on leaving, death, 10 min or 150 honor) and submits it through the existing
  **`submit_honor` RPC as the player** (their token + the account-claim session id the game already uses) into the
  bracket of the hero's own level (`honor_bracket_of`, schema_v9). The client's own match only carries rival honor,
  so nothing is counted twice. The RPC's caps (150/match, 4/min, 2500/h) still apply.
- **Simulated rivals as filler**: alone in the Warfront you meet `warfrontRivals` rivals as today; each other live
  player present removes `warfrontRivalsPerHuman` (default 1) of them, and they come back when players leave.
- **Anti-cheat log**: speed, teleport, cc-move, forged, skill, cooldown, attack-speed, mana, range, potion
  (cooldown/stock/level), hero-ownership and token mismatches are rejected and logged (`GET /admin/flags`, admin portal
  → Multiplayer → "suspicious actions"), together with every honor submission and its result.

**Flags for the owner (current rules kept, nothing invented):**
1. *Level differences:* today's honor rule has no level-difference factor (rivals were always your bracket ±2). In the
   all-levels Warfront a Lv60 can farm Lv10s for the same 6–10 honor. A knob `pvpHonorGap` exists, **default 0 = off**
   (today's behaviour); e.g. 10 = no honor for victims more than 10 levels below the killer. Your call.
2. *Repeat kills / spawn camping:* no rule today. Possible later: diminishing honor for the same victim, a few seconds
   of spawn protection.
3. *Time to kill is short* (class-pair matrix below: 3–6 s at Lv30 with blue +5 gear, ~1 s for Lv44 vs Lv20) — the
   existing PvP formulas and knobs (`pvpDmgMult`, `pvpArmorK`) apply unchanged; tune them in the Tuning tab.
4. *Rewards per player kill* are the rival-kill rewards (XP 2× the victim's level, gold, 5 % green drop) granted by the
   killer's client after the server's kill message — same trust as today's rivals.

**Tested**: `server/test/pvp.test.mjs` (formula equivalence, stats from the save, hits, range, cooldown/skill/attack
speed spam, forged damage, speed hack, root, kill → honor → `submit_honor` in the right bracket, party = friendly,
outside the Warfront = no PvP, potions, leaver rule, no-save fallback, cone geometry); `server/test/pvp_matrix.mjs`
(full fights for all 10 class pairs + a Lv44-vs-Lv20 fight on the real server code); `tools/t_mp_pvp.py` (two browser
heroes, one in iPhone portrait: rivals filler, targeting a player, server damage to death, kill credit + honor, respawn
at 60 %, cheats from a modified client rejected and logged, honor submitted to bracket 5 as the player).

## 9. Phase 2 completeness (M1, done)

- **Line of sight**: the server loads every zone's collision map — the exact colliders the game uses
  (`world.navObstacles`), exported to `server/data/nav/<zone>.json` by `tools/t_mp_navexport.py` (seeded: identical on
  Low/High quality and between loads; ~450 KB for 20 zones; re-run the export when world.js changes a zone). Ranged and
  caster shots (basic attacks with range > 5 m, targeted skills) through buildings, walls, ruins, pillars, rocks or
  trees are refused ("No line of sight"); area hits need a clear line from their centre. Tolerance: only the inner
  70 % of a collider blocks, colliders hugging the shooter/target are ignored; water, lava, low fences and small
  bushes never block. Not logged as cheating (the game itself has no line-of-sight rule). Terrain hills don't block.
- **Knock-back / pull / root / stun on players**: applied by the server along the game's collision rules; the victim's
  client is moved to where it landed (`kb`), stale positions from before the shove are ignored for 0.5 s.
- **Gear / points / skills changed in the Warfront**: the client asks for a re-read (`rs`) once the cloud save has the
  change; the server reloads the save (never trusts client stats) and swaps in the new stats keeping HP/MP %,
  cooldowns, buffs, potions drunk and the running match. At most once per 4 s.

## 10. Phase 3a — shared open-world monsters (M2, done; switch: server `MP_MOBS=1` or game knob `mpMobs` = 1)

- **What players see**: in field zones everyone sees the same monsters in the same places (measured ≤ 2 m apart on two
  screens), fights them together, and sees each other's kills. Offline / no cloud save / switch off: the zone's own
  monsters exactly as today; if the server drops mid-play the local monsters come back, and the shared ones replace
  them again on reconnect.
- **Server owns** (`server/src/mobs.js`): the zone's full population (same spawn tables, levels, elites with their
  respawn windows, champions × `bossRespawnMult`), respawn timers, positions, wandering, aggro (radius, level rule,
  line of sight), threat (damage = threat, 10 % stickiness, taunt = top threat), leash (36 m + home radius, 30 m from
  the aggro point; heal when returning), attacks (melee 0.2 s / ranged projectile delay), elite enrage at 40 % and the
  elite slam (4.5 m, 1.3 s telegraph → 1.8× magic damage), CC on monsters (stun/root/slow/weaken/armor break/silence,
  half-length on bosses, damage over time, knock-back). Stats: the game's `mobStats` (with the live difficulty knobs).
  Zones without players sleep after `mpMobIdleSecs` (300 s) and respawn fresh on the next visit.
- **Player hits on monsters**: the same intent/validation path as PvP (skill on the bar, cooldown, mana, range, line of
  sight, attack speed, forged numbers ignored and logged); damage with the game's own formulas (`js/combat.js`
  `rollDamage` + `enemyDamage` — the game's `hurtEnemy` now calls the same function). Monster hits on players use the
  game's `hurtPlayer` math (`heroMitigate`) and the server owns the hero's HP/MP in those zones, like in the Warfront.
- **Kill credit (tagging rule)**: everyone who damaged the monster gets a full kill (XP for their own level, gold,
  their own loot roll, quest kill credit); party members within 50 m who did not hit it get the party share
  (`mpPartyXp`, 0.5 of the XP + quest credit, no loot). No first-tag stealing; strangers who did not hit it get nothing.
- **Loot trust**: the server decides *that* you killed it; the loot itself is rolled by the hero's own game (the
  existing drop tables, quest items, set rules) after the server's confirmation (`mk`). A modified client could still
  roll extra loot for a real kill — the same trust as today's solo game; moving the drop tables to the server is a
  later step (needs the bag/storage write path on the server, i.e. server-written saves).
- **Client**: server monsters are the game's own monster entities (built with `spawnMob`, flagged `e.srv`), so
  targeting, nameplates, the minimap, auto-play hunting/quests and the dodge planner (server telegraphs go through the
  game's `telegraph()` registry) work unchanged; the engine skips their local AI and `mp.js` drives them from
  interpolated snapshots (`mj` profile, `ms` entries `[id, x, z, yaw, hp%, flags, atk#, target]`, `ml` gone, `mh`
  monster hits you, `tel` telegraph, `mk` kill credit).
- **Cost**: `server/test/load_mobs.mjs` — 50 bot players in 5 field zones (344 monsters simulated), all walking and
  fighting: **server CPU 4.5 %** of one core, 124 MB RAM, **4.3 KB/s down per player**. Still one shared-cpu-1x 512 MB.
- **Tests**: `server/test/mobs.test.mjs` (population, interest, server damage, threat, tagging + party share +
  bystander, respawn, monster attacks + HP push, refused out-of-range/forged hits, elite telegraph + damage only inside,
  sleeping zones); `tools/t_mp_mobs.py` (3 browser heroes, one in iPhone portrait: same monsters on both screens, kill
  shown everywhere, A full XP / party member share / stranger nothing, auto-play hunts server monsters, server down →
  local monsters, server up → shared again).

## 11. Phase 3b — dungeons as per-party server instances (M3, done; same switch as M2)

- **Instances**: a party shares one server instance of a dungeon (`zone#p<party>`); a solo hero gets her own
  (`zone#u<id>`). Joining a party while inside moves you to the party's instance. Empty instances are dropped after
  `mpDungeonIdleSecs` (120 s) — a fresh run next time.
- **Population**: the game's own dungeon rules on the server (two packs per mob entry in its room, away from doorways,
  trash respawn 45–60 s). The **boss** spawns in its room while at least one hero in the instance may still kill it —
  decided by each hero's *own saved boss timer* (`bossTimers` in the cloud save, read-only). One boss per instance run.
- **Boss credit**: only heroes whose timer allowed it get the kill (damagers full, party members within 50 m the
  party share); the kill starts their timer — the server sends it with the credit and the client writes it into the
  save exactly where the game always kept it (`s.bossTimers`). Heroes still on cooldown can help but get nothing.
- **Mechanics on the server** (`server/src/bosses.js`): adds at 66 % / 33 %, generic Slam / target circles, Admiral
  Corvane (Undertow pull + slam, Tidal Surge line, Anchor Drop → Soaked), Astrarch Veylith (Gravity Well pull →
  Star-Bound, Orbit rings, Starfall), Emberking Malzor (Ashen Crown once < 30 %, Ashfall, Stolen Sun = safe only near
  him, Throne Cross, Emberbrand burn → Scorched). A port of the game's single-player code to "everyone in the
  instance": aimed abilities aim at the boss's current target, area checks hit everyone standing in them; same radii,
  delays, damage multipliers and debuffs (applied server-side; shown in the client's buff bar). The client code stays
  the solo version (flag off = identical); the server copy is a separate port because the client version is entangled
  with rendering and the single hero — keep both in step when a boss changes.
- **Auto-play**: server telegraphs are drawn with the game's `telegraph()` (incl. Malzor's inverted, boss-following
  sun), so the dodge planner registers them as today; server hits feed its damage learning (`MECH.onHurt`).
- **Fallback**: offline / no cloud save → the local dungeon exactly as today (packs + boss from the hero's timer).
- **Tests**: `server/test/dungeons.test.mjs` (separate vs shared instances, boss in its room, credit only with an
  expired timer, timer started, one boss per run, adds at 66 %, telegraph on the target with damage only inside,
  Corvane's Undertow pull); `tools/t_mp_dungeon.py` (3 browsers: party instance shared, solo instance separate, adds,
  both party heroes credited with their timers saved, boss telegraphs registered by the dodge planner).
- **Note**: zone entry gates (level / story quest) are still checked only by the client.

## 12. Phase 3c — raids (M4: Vyrnax; M5: the Sunken Colosseum)

- **Emberwyrm Vyrnax** (Cinder Caldera) is a party instance on the server (`caldera#p<party>` / solo `#u<id>`),
  `server/src/raid_vyrnax.js`, a port of `js/raid.js` from "hero + hired companions" to "party + server bots":
  same knobs (`raidHpMult`, `raidDmgMult`, `raidBaseHp`, `raidBaseRaw`, `raidHpPerMember`, `raidMagicMult`,
  `raidDefMult`, `raidEnrageMin`), HP scaled by the units at the pull (1.6 M × (1 + 0.25 per extra unit)), the
  level-difference rules (on the party's average level), P1 ground (Rending Claw → Scorched Armor stacks, Fire Breath
  cone → burn + Ash-Blind, Tail Sweep rear cone → knock-back + Cinder Weakness, Ember Spawn adds, bite), P2 at 70 %
  (flight, 4 Ember Pylons shield it — immune — meteors and dive bombs, pylon pulses, crash + armor break when they fall,
  a second flight at 55 %), P3 at 40 % (enrage +30 %, the safe radius shrinks 4 m every 35 s with lava damage outside,
  Heart of Embers soak shared by whoever stands in it), hard enrage after 18 min, wipe/leash reset.
- **Bot fill-ins** (`server/src/bots.js`, knobs `mpRaidBots` = 1, `mpRaidSize` = 4): with fewer than 4 heroes the
  server adds bots for the missing roles (Guardian fighter, Lightbinder cleric, Ranger archer, Spellblade mage) at the
  party's level with a real kit built by the game's item code. They are drawn as heroes, take boss hits, fight through
  the same validated cast path as players, dodge telegraphs, stack in the Heart of Embers; the Lightbinder heals the
  lowest ally. They never get loot. (The heroes' own hired companions wait at the camp in a server raid.)
- **Credit**: every hero in the fight whose own raid lockout (`raid.killedAt` in their save, `raidRespawnH` = 24 h)
  allows it; the game's own raid rewards follow on the client (`RAID.serverKill`: kill count + lockout in the save,
  Re-roll Stones, the raid loot table and loot window) when the hero did ≥ 3 % of the boss's HP — the game's
  contribution rule (damage dealt on the server).
- **Client**: the wyrm, adds and pylons are server monsters (party-scaled HP, flying and immune flags); circle
  telegraphs use the game's `telegraph()`, cones get a ground decal; all of them go into the game's raid hazard list
  (`companions.js` hazards), which the raid autopilot dodges; phase and arena events drive the caldera visuals
  (`setRaidPhase`, `setArenaRadius`).
- **M6 additions**: see section 14 (lava rivers, Ember haze, damage meter, per-hero sleep).
- **Sunken Colosseum** (M5): see section 13.
- **Cost**: 10 solo Vyrnax instances with 30 bots fighting at once: ~3 % of one core (in-process measure).
- **Tests**: `server/test/raid.test.mjs` (bots fill missing roles, HP scaling, P2 flight + pylons + immunity, crash,
  P3 enrage + rising lava event, telegraphed abilities resolved server-side, kill credit with the 3 % rule, lockout);
  `tools/t_mp_raid.py` (2 browsers incl. iPhone portrait: 2 bots join, no local boss/companions, party-scaled HP,
  telegraphs reach the raid hazard list, P2 flight with 4 pylons + immunity, crash, P3, kill credits both heroes).

## 13. The Sunken Colosseum on the server (M5, done; same switch as M2–M4)

- **Party instance** `colosseum#p<party>` / solo `#u<id>`, `server/src/raid_colosseum.js`, a port of `js/colosseum.js`.
  The pure data and rules moved to **`js/colo_data.js`**, which the game (`colosseum.js` re-exports it, nothing else
  changes) and the server both import: stages, champions, modifiers, the ISO-week modifier roll, base HP, autos. Same
  knobs as the game (`coloHpMult`, `coloBossHp`, `coloHpPerMember`, `coloBaseRaw`, `coloDmgMult`, `coloDefMult`,
  `coloBreatherSec`, `coloEnrageMin`, `coloVolleyPct`, `coloMirrorShare`, `coloModPower`, `coloTideDps`, `coloTideMin`,
  `coloSaluteShield`, `coloFavorMax`, `coloForceMods`, `coloWeekOffset`).
- **Run flow as today**: step into the start ring (or the Steward's "Enter the Gauntlet", which moves you to the ring)
  → 6 s → wave 1–4 with a 20 s breather → Lanista Varok, who copies the week's modifier that hurt the party most.
  HP scales with the units at the start (base × (1 + 0.25 per extra unit)). Wipe = nobody standing in the arena for
  6 s; after a run, step out of the ring before it can start again; the run ends when the last hero leaves.
- **Champions** (server AI): melee autos, Weighted Net (root), Trident Sweep (cone + knock-back), Whipcrack pounces,
  Orrun's death enrages the beasts / last beast exposes Orrun, Seismic Stomp, Cannon Arcs (two rotating beams),
  Mirror Swap + shared wounds (50 %), Varok's Chain Pull, Lanista's Verdict, Spear Volley with 3 golden safe circles,
  Crowd's Favor (+6 % damage per stack) and Salute to the Crowd (break the shield or he heals), hard enrage at 25 % or
  after 7 min. **Modifiers**: No Mercy (60 % of every HP gain taken back), Frenzy, Glass Arena (±40 %), Rising Tide
  (shrinking water ring, 6 %/s), Bloodbound, Ironhide, Volatile (death blasts), Crowd's Wrath (spears).
- **Bots**: the same fill-ins as Vyrnax (missing roles first, `mpRaidBots` / `mpRaidSize`), now driven by a per-raid
  controller: they dodge telegraphs, run into the golden circles, burst Varok's Salute shield, kill the beasts before
  Orrun, respawn in the antechamber and walk back in. Hiring companions is refused in a live raid (no gold taken).
- **Rewards stay with the hero's own save** (carry-over rule): the server sends "wave cleared" and "Varok killed" with
  the hero's share (damage dealt + damage taken + healing received ≥ 3 % of Varok's HP) and the chest flag from the
  hero's saved `colo.chestWeek` (read-only; the server keeps a session copy so a reconnect cannot claim twice). The
  client pays exactly the solo rewards: wave gold / Arena Mark / XP / 15 % green; the Champion's Chest (2–3 orange
  pieces, 4 Marks, title, 1 % mount) when both the server and the save agree it is unclaimed this ISO week, else the
  locked reward (1 Mark + gold).
- **Client** (`js/colosseum.js`, MP HOOK block): mirrors the server state for the HUD (week's modifiers, wave, bars,
  cast bar, favor, breather timer), draws the server telegraphs with the game's own decals (incl. golden circles and
  the rotating cannon arcs) and puts them in the hazard list, so the arena autopilot works unchanged; tide and crowd
  visuals follow the server. A run that was already going locally finishes locally; connection lost → the mirror
  resets and the party fights on.
- **Server map**: `server/data/nav/colosseum.json` walkable area is the arena circle + corridor + antechamber
  (`world.js coloSpec().inside`), pillars from the game's colliders.
- **Tests**: `server/test/colosseum.test.mjs` (7: bots + idle state, ring start → waves → rewards, Glass Arena, Tide,
  Orrun/beasts, champion telegraphs + autos land, Mirror share, Varok copies, Spear Volley safe circles, Salute break,
  3 % share + weekly lockout incl. a hero who already claimed, wipe + ring re-arm, steward start, No Mercy, leaving
  ends the run); `tools/t_mp_colo.py` (one iPhone-portrait hero + 3 bots, 17 checks, video).
- **Balance note (flag)**: the bots wear blue +6 kits. At full tuning a Lv60 hero + 3 bots wiped to an enraged Varok
  in testing; the solo game's companions (incl. Bane) are stronger. Options, not changed: better bot kits for the
  Colosseum (e.g. orange Lv60), or a bot damage knob.

## 14. M6 — server-side entry gates + the Vyrnax leftovers (done)

- **Zone entry gates** (`server/src/gates.js`): the game gates a zone with `G.zoneReq` = `Z.minLevel` + `Z.reqQuest`
  (a story quest turned in). The server repeats exactly that rule from the hero's **cloud save** (read-only, the
  player's own token; cached 60 s, re-read once 1.5 s after a refusal because the save can lag a level-up). Applied on
  every zone change and on joining/resuming inside a gated zone (the 3 story dungeons, Bastion, Observatory, Ash Throne,
  the Cinder Caldera Lv30, the Sunken Colosseum Lv58). A refusal sends `zrej {z, why, back, at}`: the client shows a
  friendly toast ("The Sunken Colosseum is sealed to you for now — reach Lv 58 (you are Lv 15).") and walks the hero
  back (dungeon exit, else the zone with the portal). Each refusal is in the admin anti-cheat log (`gate`).
  **Fail-open**: no Supabase, no token or a REST error → allowed + logged (`gate_unverified`), so an outage never
  strands honest players; the client's own gate still applies.
  **Not added** (they don't gate entry in the game, adding them would change the design): dungeon boss timers and
  the raid lockout only decide credit/loot (the server already applies them there); no zone has a promotion
  requirement today.
- **Caldera lava rivers on the server**: the exact river polylines (`world.js buildCaldera`, exported to
  `server/data/nav/caldera.json`), half width by phase (0.9 / 2.2 / 2.6 m, eased like the game), 5 % max HP/s (8 % in
  P3), the rising ring in P3; "You are standing in lava!" once. The client's own lava is off in a server raid (it
  could not change the server's HP anyway). Bots step out of lava. **Ember haze**: potions in the caldera use the
  game's `raidPotCd` (6 s) on the server too.
- **Damage meter fed by the server**: per unit damage on the wyrm / adds / pylons + damage taken + healing received
  (the game's `part()`), sent every 2 s as `raid {meter}`; the raid HUD (boss frame, phase, enrage timer, cast bar —
  now also shown in the live raid, which mirrors the server) gets a live meter row (top 4), and the loot window's party
  meter uses the server's numbers. The 3 % loot rule now uses the same score (was: damage on the boss only).
- **The global wake-up schedule → per hero (proposal implemented behind a knob, flagged)**: the solo game already
  has no global clock: after a kill the wyrm sleeps 24 h *for that hero*. On the server: while **every** hero in the
  instance is still locked out, the wyrm sleeps (not drawn, cannot be pulled; each hero is told when it wakes for
  them); if at least one hero is eligible it is awake, and locked-out heroes may help without loot. The admin
  "Respawn raid boss" (`raidResetGen`) clears lockouts on the server too. Knob `mpRaidSleepLocked` (default 1; 0 =
  always awake, locked heroes fight for no loot).
- **Fix found by the tests**: moving from a field zone straight into a dungeon could drop the dungeon back to
  local monsters (the server's "you left the previous fighter zone" message was read as "no server monsters here").
- **Tests**: `server/test/gates.test.mjs` (4), `raid.test.mjs` +2 (lava + Ember haze + meter; sleep + raidResetGen);
  `tools/t_mp_gates.py` (5, iPhone portrait), `tools/t_mp_raid.py` +3 (lava, HUD meter, loot-window meter).

## 15. M7 — hardening for launch (done)

- **Mobile reconnects** (`js/mp.js`): silent-link watchdog (no message for 8 s, pings every 5 s), page resume
  (> 25 s in the background → reconnect at once; shorter → ping probe, 4 s), `online` / network-change / bfcache probes,
  1–2 s jittered retries for 45 s after a server restart (close code 1012), "party reset" notice from a fresh server.
- **Server**: resume within the 60 s grace keeps id / party / instance; live raids and the gauntlet freeze for
  `mpRunGraceSecs` (20 s) when every hero dropped (bots kept, champions wait) instead of ending; per-IP connection
  limiter (2/s, burst 30); no grace timers left behind at shutdown; zone chat of finished instances is cleaned up.
- **Admin → Multiplayer**: *Instances* (every room / server-monster instance: heroes with HP, bots, monsters alive,
  boss, Vyrnax phase / gauntlet stage) and a per-player **anomaly log** (anti-cheat flags, rate-limit drops, gate
  refusals, kicks; bursts folded). Bots are no longer counted as online players.
- **Rate limits**: unchanged numbers, now measured (`/admin/stats` `peak` + `dropWhy`): ≥ 1.5–2× headroom.
- **Soak**: `server/test/soak.mjs` — 50 bots, 30 virtual minutes, heap flat, ~2 ms CPU per tick.
- **Launch checklist**: `server/README.md`.
- **Tests**: `server/test/hardening.test.mjs` (blip mid-gauntlet → frozen + resumed; Vyrnax grace then reset; admin
  instances + anomaly log; restart 1012 + fresh server); `tools/t_mp_resilience.py` (half-open link through a TCP
  black-hole proxy, iOS background 30 s, server restart — one iPhone-portrait context); `tools/t_mp_admin.py`.

