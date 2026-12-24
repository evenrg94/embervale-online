// Phase 3a: shared open-world monsters on the server for FIELD zones. The server owns spawns, respawn timers,
// positions, aggro/threat, leashing, HP, monster attacks and the elite slam telegraph; every player in the zone sees
// the same monsters. Stats come from the game's own mobStats (js/items.js); AI mirrors the game's updateEnemy /
// eliteAbilities (js/game.js). Player hits on monsters are validated and computed in pvp.js (combat engine).
import * as D from '../../js/data.js';
import { mobStats } from '../../js/items.js';
import { zoneNav } from './nav.js';
import { bossAbility } from './bosses.js';
import { createVyrnax, ARENA as VY_ARENA } from './raid_vyrnax.js';
import { createBots } from './bots.js';
import { createColosseum, ARENA as CO_ARENA } from './raid_colosseum.js';

export const MOB_BASE = 100000; // net ids of monsters (players are 1..)
const rand = (rnd, a, b) => a + rnd() * (b - a);
const randi = (rnd, a, b) => Math.floor(rand(rnd, a, b + 1));

export function createMobs(ctx) {
  const { log, send, rooms, players, rnd = Math.random } = ctx;
  const knobOr = (k, d) => ctx.knobOr(k, d);
  const nowS = () => ctx.now() / 1000;
  const sims = new Map();     // room key -> sim (field zone = shared room; dungeon = one instance per party / solo hero)
  const byId = new Map();     // mob id -> mob
  let nextId = MOB_BASE;

  function simFor(room, zone = room) {
    let S = sims.get(room);
    if (S) { S.emptySince = 0; return S; }
    const Z = D.ZONES[zone]; if (!Z || !(Z.kind === 'field' || Z.kind === 'dungeon' || (Z.kind === 'raid' && (zone === 'caldera' || Z.colosseum)))) return null;
    const N = zoneNav(zone);
    S = { room, zone, Z, N, mobs: [], emptySince: 0, t0: nowS(), bossDone: false, bossAt: 0 };
    const add = S.add = (key, lvl, home, o = {}) => {
      const def = D.MONSTERS[key]; if (!def) return null;
      const st = mobStats(def, lvl, Z.kind, !!Z.exp);
      const M = { contrib: new Map(), id: nextId++, isMob: true, zone: room, navZone: zone, key, def, lvl, st, home, boss: !!def.boss, summoned: !!o.summoned, leash: o.leash, phase: 0, abilT: 5, hp: st.maxHp, maxHp: st.maxHp, x: home.x, z: home.z, yaw: rand(rnd, 0, 6.28),
        atkT: rand(rnd, 0.5, 1.5), wanderT: rand(rnd, 1, 5), wander: null, target: 0, threat: new Map(), tags: new Set(), returning: false, dead: false, deadAt: 0, respawnAt: 0,
        respawn: o.respawn, respawnMax: o.respawnMax, stun: 0, root: 0, silence: 0, deb: {}, dots: [], ac: 0, moving: false, enraged: false, eliteT: undefined, seq: 1, pv: 1 };
      if (o.at) { M.x = o.at.x; M.z = o.at.z; } else place(S, M);
      S.mobs.push(M); byId.set(M.id, M); return M;
    };
    if (Z.colosseum) { S.colo = true; S.ctl = coloCtl; sims.set(room, S); co.setup(S); log('colo_open', { room }); return S; } // Sunken Colosseum party instance
    if (Z.kind === 'raid') { S.raid = true; S.ctl = vyCtl; sims.set(room, S); vy.setup(S); log('raid_open', { room }); return S; } // Vyrnax party instance
    if (Z.kind === 'dungeon') {
      // the game's dungeon population: per mob entry one pack of 2-4 + one of 2-3 in its room, away from doorways; respawn 45-60 s
      const doors = []; Z.rooms.forEach(([x, z, r], i) => { for (const j of [i - 1, i + 1]) { const o = Z.rooms[j]; if (!o) continue; const L = Math.hypot(o[0] - x, o[1] - z); doors.push([x + (o[0] - x) / L * r, z + (o[1] - z) / L * r]); } });
      const offDoor = (x, z) => doors.every(([dx, dz]) => Math.hypot(x - dx, z - dz) > 6);
      Z.mobs.forEach(([k, a, b, room]) => {
        const [x, z, r] = Z.rooms[room];
        for (const n of [randi(rnd, 2, 4), randi(rnd, 2, 3)]) {
          let px = x, pz = z;
          for (let t = 0; t < 16; t++) { const ang = rand(rnd, 0, 6.28), d = rand(rnd, 0, Math.max(1, r - 5)); px = x + Math.cos(ang) * d; pz = z + Math.sin(ang) * d; if (offDoor(px, pz) && (!N || N.free(px, pz))) break; }
          for (let i = 0; i < n; i++) add(k, randi(rnd, a, b), { x: px, z: pz, r: 2.5 }, { respawn: 45, respawnMax: 60 });
        }
      });
    } else {
      (Z.spawns || []).forEach(([k, a, b, n, x, z, r]) => { for (let i = 0; i < n; i++) add(k, randi(rnd, a, b), { x, z, r }); });
      (Z.elites || []).forEach(([k, lv, x, z, rs, rs2]) => add(k, lv, { x, z, r: 10 }, { respawn: rs, respawnMax: rs2 || rs }));
    }
    sims.set(room, S);
    log('mobs_spawn', { room, n: S.mobs.length });
    return S;
  }
  // Dungeon boss: spawns in its room while at least one hero in the instance may still kill it (their own saved boss
  // timer has run out — the same per-hero timer the game keeps in the save). One boss per instance run.
  function bossCheck(S, ps, t) {
    const B = S.Z.boss; if (!B || S.bossDone || t < S.bossAt) return;
    S.bossAt = t + 3;
    if (S.mobs.some((M) => M.boss && !M.dead)) return;
    if (!ps.some((P) => eligible(P, B.key))) return;
    const [x, z, r] = S.Z.rooms[B.room];
    const M = S.add(B.key, B.lvl, { x, z, r }, { at: { x, z }, leash: r + 6 });
    if (M) { M.respawn = 0; log('boss_spawn', { room: S.room, k: B.key }); }
  }
  const eligible = (P, key) => !((P.f?.bossTimers?.[key] || 0) > ctx.now());
  // the hero's own raid lockout (saved raid.killedAt + raidRespawnH); the admin's raidResetGen knob clears it, as in raid.js
  const raidKilled = (P) => { const g = knobOr('raidResetGen', 0); return g && (P.f?.raidResetGen ?? 0) !== g ? 0 : P.f?.raidKilledAt || 0; };
  const raidEligibleAt = (P) => { const k = raidKilled(P); return k ? k + knobOr('raidRespawnH', 24) * 3600e3 : 0; };
  const raidEligible = (P) => !P.isBot && !(raidEligibleAt(P) > ctx.now());
  function place(S, M) { // random open spot in the home circle (the game's placeInHome)
    const h = M.home; let bx = h.x, bz = h.z;
    for (let k = 0; k < 24; k++) { const a = rand(rnd, 0, 6.28), d = Math.sqrt(rnd()) * h.r, x = h.x + Math.cos(a) * d, z = h.z + Math.sin(a) * d; if (!S.N || S.N.free(x, z)) { bx = x; bz = z; break; } }
    M.x = bx; M.z = bz;
  }
  const roomPlayers = (room) => [...(rooms.get(room) || [])].filter((P) => P.online && P.f?.ready && P.f.mode === 'pve');
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const deb = (M, k) => (M.deb[k] && M.deb[k].until > nowS() ? M.deb[k].pct : 0);
  const aggressive = (M, P) => !M.def.passive && M.st.aggro > 0 && M.lvl >= (P.f.lvl || 1) - 6;

  // ---------------------------------------------------------------- AI (server 10 Hz)
  function tick(dt) {
    const t = nowS();
    for (const [room, S] of sims) {
      const ps = roomPlayers(room);
      const busy = !!S.ctl?.busy(S); // a raid fight / gauntlet run keeps ticking without heroes for a short grace (reconnects)
      if (!ps.length && !busy) { if (!S.emptySince) S.emptySince = t; else if (t - S.emptySince > knobOr(S.Z.kind === 'dungeon' ? 'mpDungeonIdleSecs' : 'mpMobIdleSecs', S.Z.kind === 'dungeon' ? 120 : 300)) { for (const M of S.mobs) byId.delete(M.id); sims.delete(room); log('mobs_sleep', { room }); } continue; }
      if (S.Z.kind === 'dungeon') bossCheck(S, ps, t);
      if (S.raid) { bots.fill(S, ps); vy.tick(S, dt); bots.tick(S, dt); }
      if (S.colo) { bots.fill(S, ps); co.tick(S, dt); bots.tick(S, dt); }
      for (const M of S.mobs) step(S, M, ps, dt, t);
      // summoned adds disappear 3 s after dying
      if (S.mobs.some((M) => M.summoned && M.dead && t - M.deadAt > 3)) { for (const M of S.mobs.filter((x) => x.summoned && x.dead && t - x.deadAt > 3)) { byId.delete(M.id); for (const P of rooms.get(room) || []) if (P.knownM?.delete(M.id)) send(P, { t: 'ml', id: M.id }); } S.mobs = S.mobs.filter((M) => !(M.summoned && M.dead && t - M.deadAt > 3)); }
    }
  }
  function step(S, M, ps, dt, t) {
    if (M.raidBoss || M.static || M.colo) { if (M.dead) return; for (const d of M.dots) if (t >= d.next && d.until > t) { d.next += 1; ctx.dotMob(M, d); } M.dots = M.dots.filter((d) => d.until > t); return; } // the raid controller drives the wyrm; pylons stand still
    if (M.dead) {
      if (M.respawnAt && t >= M.respawnAt) { Object.assign(M, { dead: false, hp: M.maxHp, respawnAt: 0, target: 0, returning: false, stun: 0, root: 0, silence: 0, deb: {}, dots: [], enraged: false, eliteT: undefined }); M.threat.clear(); M.tags.clear(); place(S, M); M.seq++; M.pv++; }
      return;
    }
    for (const d of M.dots) if (t >= d.next && d.until > t) { d.next += 1; ctx.dotMob(M, d); if (M.dead) return; }
    M.dots = M.dots.filter((d) => d.until > t);
    if (M.stun > t) { if (M.moving) { M.moving = false; M.seq++; } return; }
    const slow = deb(M, 'slow');
    let T = M.target ? players.get(M.target) : null;
    if (T && (!T.online || T.room !== S.room || !T.f?.ready || T.f.dead)) { dropTarget(M, T); T = null; }
    // aggro: aggressive monsters notice the closest player inside their aggro radius
    if (!T && !M.returning) {
      let best = null, bd = 1e9;
      for (const P of ps) { if (P.f.dead) continue; const d = dist(M, P); if (d < (M.st.aggro || 0) && d < bd && aggressive(M, P) && (!S.N || S.N.los(M.x, M.z, P.x, P.z))) { bd = d; best = P; } }
      if (best) { aggro(M, best, 0); T = best; }
    }
    const homeD = Math.hypot(M.x - M.home.x, M.z - M.home.z), leash = M.leash || 36;
    if (T && M.boss) { if (Math.hypot(T.x - M.home.x, T.z - M.home.z) > M.home.r + 4) { dropTarget(M, T); T = null; } } // bosses never leash inside their room
    else if (T && (homeD > leash + M.home.r || (M.aggroPt && Math.hypot(T.x - M.aggroPt.x, T.z - M.aggroPt.z) > 30))) { dropTarget(M, T); T = null; M.returning = true; }
    let dest = null, spd = M.st.speed * (1 - slow);
    if (T) {
      const d = dist(M, T); M.yaw = Math.atan2(T.x - M.x, T.z - M.z);
      if (d > M.st.range) dest = T;
      else {
        M.atkT -= dt * (M.boss && M.hp < M.maxHp * 0.25 ? 1.4 : M.enraged ? 1.35 : 1) * (1 - slow * 0.5);
        if (M.atkT <= 0) {
          M.atkT = M.st.atkCd; M.ac = (M.ac + 1) & 255; M.seq++;
          const dmg = M.st.dmg * (M.enraged ? 1.3 : 1), magic = !!M.def.magic, ranged = M.st.range > 5;
          const land = () => { if (!M.dead && T.f?.ready && !T.f.dead && T.room === S.room && (ranged || dist(M, T) < M.st.range + 1.5)) ctx.mobHitsPlayer(M, T, dmg, { magic }); };
          ctx.after(ranged ? d / 22 : 0.2, land);
        }
      }
      if (M.boss && !(M.silence > t)) bossAbility(bctx, S, M, T, dt, t);
      else if (M.def.elite && !(M.silence > t)) eliteAbility(S, M, T, dt, t);
    } else if (M.returning) {
      dest = M.home; spd = M.st.speed * 1.6;
      M.hp = Math.min(M.maxHp, M.hp + M.maxHp * dt * 0.5);
      if (homeD < 3) { M.returning = false; M.hp = M.maxHp; M.threat.clear(); M.tags.clear(); }
      M.seq++;
    } else {
      M.wanderT -= dt;
      if (M.wanderT <= 0) { M.wanderT = rand(rnd, 3, 8); if (rnd() < 0.6) { const a = rand(rnd, 0, 6.28), d = rand(rnd, 0, M.home.r); M.wander = { x: M.home.x + Math.cos(a) * d, z: M.home.z + Math.sin(a) * d }; } else M.wander = null; }
      if (M.wander) { dest = M.wander; spd *= 0.4; if (dist(M, dest) < 1) M.wander = null; }
    }
    let moving = false;
    if (dest && !(M.root > t)) {
      const dx = dest.x - M.x, dz = dest.z - M.z, L = Math.hypot(dx, dz);
      if (L > 0.3) { const nx = M.x + dx / L * spd * dt, nz = M.z + dz / L * spd * dt; if (!S.N || S.N.walkable(nx, nz)) { M.x = nx; M.z = nz; } M.yaw = Math.atan2(dx, dz); moving = true; M.seq++; }
    }
    if (moving !== M.moving) { M.moving = moving; M.seq++; }
  }
  // the game's eliteAbilities: enrage at 40 %, a 4.5 m slam with a 1.3 s telegraph every 8-11 s when a player is close
  function eliteAbility(S, M, T, dt, t) {
    if (!M.enraged && M.hp < M.maxHp * 0.4) { M.enraged = true; M.seq++; for (const P of roomPlayers(S.room)) if (dist(P, M) < 60) send(P, { t: 'c', ch: 's', m: `${M.def.name} becomes enraged!`, ts: ctx.now() }); }
    M.eliteT = (M.eliteT ?? rand(rnd, 5, 8)) - dt * (M.enraged ? 1.5 : 1);
    if (M.eliteT > 0 || dist(M, T) > 8) return;
    M.eliteT = rand(rnd, 8, 11);
    const c = { x: M.x, z: M.z }, r = 4.5, dur = 1.3;
    for (const P of roomPlayers(S.room)) if (dist(P, c) < 70) send(P, { t: 'tel', m: M.id, x: +c.x.toFixed(2), z: +c.z.toFixed(2), r, dur, ab: 'eslam' });
    ctx.after(dur, () => { if (M.dead) return; for (const P of roomPlayers(S.room)) if (!P.f.dead && dist(P, c) < r) ctx.mobHitsPlayer(M, P, M.st.dmg * 1.8, { sure: true, magic: true }); });
  }
  function aggro(M, P, threat) {
    if (!M.target) { M.aggroPt = { x: P.x, z: P.z }; M.returning = false; }
    M.threat.set(P.id, (M.threat.get(P.id) || 0) + threat + 1);
    // highest threat wins (10 % stickiness so the target does not flicker)
    let best = M.target, bt = (M.threat.get(M.target) || 0) * 1.1;
    for (const [id, v] of M.threat) if (v > bt) { const Q = players.get(id); if (Q?.online && Q.room === M.zone && Q.f?.ready && !Q.f.dead) { best = id; bt = v; } }
    if (best !== M.target) { M.target = best; M.seq++; }
  }
  function dropTarget(M, P) {
    if (P) M.threat.delete(P.id);
    M.target = 0; M.seq++;
    for (const [id] of M.threat) { const Q = players.get(id); if (Q?.online && Q.room === M.zone && Q.f?.ready && !Q.f.dead) { M.target = id; return; } }
    if (!M.dead) M.returning = true;
  }
  // a player's hit (already computed by the combat engine): threat, tagging, death -> credit
  function damage(M, A, dmg) {
    if (M.dead) return;
    if (M.immune || M.hidden) return; // Vyrnax while the Ember Pylons shield it / while it sleeps
    if (M.colo) { const S = sims.get(M.zone); if (S?.colo) dmg = co.onDamage(S, M, A, dmg); }
    M.hp -= dmg; M.seq++; M.tags.add(A.id); aggro(M, A, dmg);
    if (M.raidBoss || M.raidAdd || M.raidPylon) { const S = sims.get(M.zone); if (S?.raid) vy.onDamage(S, A, dmg); } // the raid's contribution / damage meter
    if (M.hp <= 0) die(M, A);
  }
  // Credit (MMO tagging rule): every player who damaged the monster, plus their party members within 50 m in the zone.
  // Damagers get full kill credit; party members who did not hit it get the party share (knob mpPartyXp, like Phase 1).
  function die(M, killer) {
    M.dead = true; M.hp = 0; M.deadAt = nowS(); M.target = 0; M.dots = []; M.seq++;
    const T = M.def.champion ? knobOr('bossRespawnMult', 1) : 1;
    M.respawnAt = M.boss || M.summoned ? 0 : M.deadAt + (M.respawnMax ? randi(rnd, M.respawn, M.respawnMax) : (M.respawn || 24)) * T;
    const S = sims.get(M.zone);
    if (M.colo) { M.tags.clear(); M.threat.clear(); if (S?.colo) co.onDeath(S, M); return; } // the gauntlet pays per wave / the chest (raid_colosseum.js)
    if (M.boss && S) S.bossDone = true;
    const credit = new Map();
    for (const id of M.tags) { const P = players.get(id); if (P?.online && P.room === M.zone) credit.set(P.id, 1); }
    const elig = new Set([...(rooms.get(M.zone) || [])].filter((P) => !M.boss || (M.raidBoss ? raidEligible(P) : eligible(P, M.key))).map((P) => P.id));
    if (M.raidBoss) { // raid: heroes not locked out (their own raid.killedAt) who were in the fight; loot needs 3 % contribution
      const party = S?.raid ? vy.meter(S) : [];
      for (const P of rooms.get(M.zone) || []) if (P.ws && P.f?.ready && elig.has(P.id) && dist(P, M) < 60) { const sh = vy.share(S, P.id); send(P, { t: 'mk', id: M.id, k: M.key, l: M.lvl, b: 'r', x: +M.x.toFixed(2), z: +M.z.toFixed(2), share: 1, ok: sh.ok ? 1 : 0, pct: sh.pct, secs: Math.round(S?.R?.t || 0), party, mh: M.maxHp }); P.f.raidKilledAt = ctx.now(); P.f.raidResetGen = knobOr('raidResetGen', 0); }
      M.tags.clear(); M.threat.clear(); log('raid_kill', { room: M.zone }); return;
    }
    if (M.boss) { // the boss rewards only heroes whose own boss timer allowed it; their timer starts now (server copy + their save via the client)
      for (const id of [...credit.keys()]) if (!elig.has(id)) credit.delete(id);
      const [a, b] = D.BOSS_RESPAWN;
      for (const P of rooms.get(M.zone) || []) if (P.f?.ready && eligible(P, M.key) && (credit.has(P.id) || dist(P, M) < 50)) { P.f.bossTimers ||= {}; P.f.bossTimers[M.key] = ctx.now() + randi(rnd, a, b) * 1000 * knobOr('bossRespawnMult', 1); }
    }
    for (const id of [...credit.keys()]) { const P = players.get(id); if (!P.party) continue; for (const Q of rooms.get(M.zone) || []) if (Q.party === P.party && Q.online && !credit.has(Q.id) && dist(Q, M) < 50 && elig.has(Q.id)) credit.set(Q.id, knobOr('mpPartyXp', 0.5)); }
    const b = M.boss ? 'b' : M.def.champion ? 'c' : M.def.elite ? 'e' : S?.Z.kind === 'dungeon' ? 'd' : 'n';
    for (const [id, share] of credit) { const P = players.get(id); send(P, { t: 'mk', id: M.id, k: M.key, l: M.lvl, b, x: +M.x.toFixed(2), z: +M.z.toFixed(2), share, by: killer?.hero?.name || null, bt: M.boss ? P.f?.bossTimers?.[M.key] : undefined }); }
    M.tags.clear(); M.threat.clear();
    log('mob_kill', { zone: M.zone, k: M.key, n: credit.size });
  }
  // snapshot entries for a viewer: [id, x*10, z*10, yaw*100, hp%, flags(1 moving, 2 dead, 4 enraged), atkCounter, target]
  const entry = (M) => { const e = [M.id, Math.round(M.x * 10), Math.round(M.z * 10), Math.round(M.yaw * 100), Math.max(0, Math.round(M.hp / M.maxHp * 1000) / 10), (M.moving ? 1 : 0) | (M.dead ? 2 : 0) | (M.enraged ? 4 : 0) | (M.flying ? 8 : 0) | (M.immune ? 16 : 0), M.ac, M.target || 0]; return e; };
  const profile = (M) => ({ id: M.id, k: M.key, l: M.lvl, hx: M.home.x, hz: M.home.z, hr: M.home.r, b: M.boss ? 1 : undefined, s: M.summoned ? 1 : undefined, mh: M.raidBoss || M.raidAdd || M.raidPylon || M.colo ? M.maxHp : undefined, r: M.raidBoss ? 1 : undefined, c: M.colo ? 1 : undefined });
  // what boss mechanics (bosses.js) need from here
  const vy = createVyrnax({ rnd, nowS, log, knobOr, send, lava: () => zoneNav('caldera')?.lava, eligible: (P) => raidEligible(P), eligibleAt: (P) => raidEligibleAt(P), after: (s, fn) => ctx.after(s, fn), units: (S) => [...(rooms.get(S.room) || [])].filter((P) => P.online && P.f?.ready && P.f.mode === 'pve'),
    hitUnit: (M, u, raw, o) => ctx.mobHitsPlayer(M, u, raw, o) || 0, pctHit: (u, pct, M, by) => ctx.trueHit(u, u.f.maxHp * pct, M, by), knock: (u, from, d) => { ctx.shovePlayer(u, u.x + (u.x - from.x) / (Math.hypot(u.x - from.x, u.z - from.z) || 1) * d, u.z + (u.z - from.z) / (Math.hypot(u.x - from.x, u.z - from.z) || 1) * d); u.f.stun = Math.max(u.f.stun, nowS() + 0.4); },
    debuff: (u, d) => ctx.debuffPlayer(u, d), spawn: (S, k, lvl, home, o) => S.add(k, lvl, home, o), aggro: (M, u, v) => aggro(M, u, v), killMob: (M) => { M.tags.clear(); die(M, null); } });
  function removeMob(S, M) { byId.delete(M.id); S.mobs = S.mobs.filter((x) => x !== M); for (const P of rooms.get(S.room) || []) if (P.knownM?.delete(M.id)) send(P, { t: 'ml', id: M.id }); }
  const co = createColosseum({ rnd, nowS, now: () => ctx.now(), log, knobOr, send, after: (s, fn) => ctx.after(s, fn), units: (S) => [...(rooms.get(S.room) || [])].filter((P) => P.online && P.f?.ready && P.f.mode === 'pve'),
    hitUnit: (M, u, raw, o) => ctx.mobHitsPlayer(M, u, raw, o) || 0, pctHit: (u, pct, M, by) => ctx.trueHit(u, u.f.maxHp * pct, M, by),
    knock: (u, from, d) => { const L = Math.hypot(u.x - from.x, u.z - from.z) || 1; ctx.shovePlayer(u, u.x + (u.x - from.x) / L * d, u.z + (u.z - from.z) / L * d); u.f.stun = Math.max(u.f.stun, nowS() + 0.4); ctx.push(u); },
    shove: (u, x, z) => (u.isBot ? (u.x = x, u.z = z, u.seq++) : ctx.shovePlayer(u, x, z)), stun: (u, s) => { u.f.stun = Math.max(u.f.stun, nowS() + s); ctx.push(u); }, push: (u) => ctx.push(u),
    spawn: (S, k, lvl, home, o) => S.add(k, lvl, home, o), aggro: (M, u, v) => aggro(M, u, v), killMob: (M) => { M.tags.clear(); M.hp = 0; die(M, null); }, removeMob, walkable: (S, x, z) => !S.N || S.N.walkable(x, z), deb }); // champions: the arena shape only (the game's moveTo)
  // what the bot fill-ins need from each raid controller (arena, telegraphs to dodge, who to hit, where to stand)
  const vyCtl = { arena: VY_ARENA, busy: (S) => !!S.R?.engaged, hz: (S) => S.R?.hz || [], lavaAt: (S, x, z) => vy.lavaAt(S, x, z),
    foes: (S) => S.mobs.filter((M) => !M.dead && !(M.raidBoss && M.immune) && (M.raidBoss || M.raidAdd || M.raidPylon)),
    pick: (S, B, F) => (B.botRole === 'guardian' && F.find((M) => M.raidBoss)) || F.find((M) => M.raidPylon) || F.find((M) => M.raidAdd && M.target === B.id) || F.find((M) => M.raidBoss) || F[0] };
  const coloCtl = { arena: { ...CO_ARENA, botSpawn: { x: 0, z: CO_ARENA.startRing.z + 5 }, botRespawn: CO_ARENA.spawn }, busy: (S) => !!S.C?.active, hz: (S) => S.C?.hz || [], walkable: (S, x, z) => !S.N || S.N.free(x, z),
    foes: (S) => (S.C?.active ? S.C.mobs.filter((M) => !M.dead) : []),
    route: (S, B) => (B.z > CO_ARENA.gate.z + 1 ? (Math.abs(B.x) > 2 ? { x: 0, z: B.z } : { x: 0, z: CO_ARENA.center.z + CO_ARENA.radius - 8 }) : null), // the game's autopilot path in from the antechamber
    safe: (S, B) => { const v = S.C?.volley; if (!v) return null; return v.safe.slice().sort((a, b) => dist(a, B) - dist(b, B))[0]; }, // Spear Volley: the nearest golden circle
    pick: (S, B, F) => { const C = S.C; if (C.soak && !C.soak.e.dead) return C.soak.e; // break the Salute shield
      if (C.stage === 1) { const b = F.filter((x) => x.key === 'colo_beast').sort((a, b2) => a.hp - b2.hp)[0]; if (b) return b; } // beasts before Orrun
      if (B.botRole === 'guardian') { const loose = F.find((x) => x.target && x.target !== B.id); if (loose) return loose; }
      return F.slice().sort((a, b) => a.hp - b.hp)[0]; } };
  const bots = createBots({ ...ctx, nowS, rnd, knobOr, vy, players, rooms, dist });
  const bctx = { rnd, nowS, send, after: (s, fn) => ctx.after(s, fn), players: (S) => roomPlayers(S.room), hit: (M, P, raw, o) => ctx.mobHitsPlayer(M, P, raw, o), shove: (P, x, z) => ctx.shovePlayer(P, x, z), debuff: (P, d) => ctx.debuffPlayer(P, d), add: (S, k, lvl, home) => { const A = S.add(k, lvl, home, { summoned: true, respawn: 0 }); return A; }, aggro: (M, P) => aggro(M, P, 0), dist };
  const playerDied = (P, by) => { const S = sims.get(P.room); if (S?.colo) co.onPlayerDeath(S, P, by); };
  return { vy, co, bots, playerDied, tick, simFor, sims, byId, get: (id) => byId.get(id), damage, aggro, entry, profile, inZone: (zone) => sims.get(zone)?.mobs || [], MOB_BASE, deb };
}
