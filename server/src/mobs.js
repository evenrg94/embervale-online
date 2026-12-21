// Phase 3a: shared open-world monsters on the server for FIELD zones. The server owns spawns, respawn timers,
// positions, aggro/threat, leashing, HP, monster attacks and the elite slam telegraph; every player in the zone sees
// the same monsters. Stats come from the game's own mobStats (js/items.js); AI mirrors the game's updateEnemy /
// eliteAbilities (js/game.js). Player hits on monsters are validated and computed in pvp.js (combat engine).
import * as D from '../../js/data.js';
import { mobStats } from '../../js/items.js';
import { zoneNav } from './nav.js';

export const MOB_BASE = 100000; // net ids of monsters (players are 1..)
const rand = (rnd, a, b) => a + rnd() * (b - a);
const randi = (rnd, a, b) => Math.floor(rand(rnd, a, b + 1));

export function createMobs(ctx) {
  const { log, send, rooms, players, rnd = Math.random } = ctx;
  const knobOr = (k, d) => ctx.knobOr(k, d);
  const nowS = () => ctx.now() / 1000;
  const sims = new Map();     // zone -> sim
  const byId = new Map();     // mob id -> mob
  let nextId = MOB_BASE;

  function simFor(zone) {
    let S = sims.get(zone);
    if (S) { S.emptySince = 0; return S; }
    const Z = D.ZONES[zone]; if (!Z || Z.kind !== 'field') return null;
    const N = zoneNav(zone);
    S = { zone, Z, N, mobs: [], emptySince: 0, t0: nowS() };
    const add = (key, lvl, home, o = {}) => {
      const def = D.MONSTERS[key]; if (!def) return;
      const st = mobStats(def, lvl, Z.kind, !!Z.exp);
      const M = { id: nextId++, isMob: true, zone, key, def, lvl, st, home, hp: st.maxHp, maxHp: st.maxHp, x: home.x, z: home.z, yaw: rand(rnd, 0, 6.28),
        atkT: rand(rnd, 0.5, 1.5), wanderT: rand(rnd, 1, 5), wander: null, target: 0, threat: new Map(), tags: new Set(), returning: false, dead: false, deadAt: 0, respawnAt: 0,
        respawn: o.respawn, respawnMax: o.respawnMax, stun: 0, root: 0, silence: 0, deb: {}, dots: [], ac: 0, moving: false, enraged: false, eliteT: undefined, seq: 1, pv: 1 };
      place(S, M); S.mobs.push(M); byId.set(M.id, M);
    };
    (Z.spawns || []).forEach(([k, a, b, n, x, z, r]) => { for (let i = 0; i < n; i++) add(k, randi(rnd, a, b), { x, z, r }); });
    (Z.elites || []).forEach(([k, lv, x, z, rs, rs2]) => add(k, lv, { x, z, r: 10 }, { respawn: rs, respawnMax: rs2 || rs }));
    sims.set(zone, S);
    log('mobs_spawn', { zone, n: S.mobs.length });
    return S;
  }
  function place(S, M) { // random open spot in the home circle (the game's placeInHome)
    const h = M.home; let bx = h.x, bz = h.z;
    for (let k = 0; k < 24; k++) { const a = rand(rnd, 0, 6.28), d = Math.sqrt(rnd()) * h.r, x = h.x + Math.cos(a) * d, z = h.z + Math.sin(a) * d; if (!S.N || S.N.free(x, z)) { bx = x; bz = z; break; } }
    M.x = bx; M.z = bz;
  }
  const roomPlayers = (zone) => [...(rooms.get(zone) || [])].filter((P) => P.online && P.f?.ready && P.f.mode === 'pve');
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const deb = (M, k) => (M.deb[k] && M.deb[k].until > nowS() ? M.deb[k].pct : 0);
  const aggressive = (M, P) => !M.def.passive && M.st.aggro > 0 && M.lvl >= (P.f.lvl || 1) - 6;

  // ---------------------------------------------------------------- AI (server 10 Hz)
  function tick(dt) {
    const t = nowS();
    for (const [zone, S] of sims) {
      const ps = roomPlayers(zone);
      if (!ps.length) { if (!S.emptySince) S.emptySince = t; else if (t - S.emptySince > knobOr('mpMobIdleSecs', 300)) { for (const M of S.mobs) byId.delete(M.id); sims.delete(zone); log('mobs_sleep', { zone }); } continue; }
      for (const M of S.mobs) step(S, M, ps, dt, t);
    }
  }
  function step(S, M, ps, dt, t) {
    if (M.dead) {
      if (M.respawnAt && t >= M.respawnAt) { Object.assign(M, { dead: false, hp: M.maxHp, respawnAt: 0, target: 0, returning: false, stun: 0, root: 0, silence: 0, deb: {}, dots: [], enraged: false, eliteT: undefined }); M.threat.clear(); M.tags.clear(); place(S, M); M.seq++; M.pv++; }
      return;
    }
    for (const d of M.dots) if (t >= d.next && d.until > t) { d.next += 1; ctx.dotMob(M, d); if (M.dead) return; }
    M.dots = M.dots.filter((d) => d.until > t);
    if (M.stun > t) { if (M.moving) { M.moving = false; M.seq++; } return; }
    const slow = deb(M, 'slow');
    let T = M.target ? players.get(M.target) : null;
    if (T && (!T.online || T.room !== S.zone || !T.f?.ready || T.f.dead)) { dropTarget(M, T); T = null; }
    // aggro: aggressive monsters notice the closest player inside their aggro radius
    if (!T && !M.returning) {
      let best = null, bd = 1e9;
      for (const P of ps) { if (P.f.dead) continue; const d = dist(M, P); if (d < (M.st.aggro || 0) && d < bd && aggressive(M, P) && (!S.N || S.N.los(M.x, M.z, P.x, P.z))) { bd = d; best = P; } }
      if (best) { aggro(M, best, 0); T = best; }
    }
    const homeD = Math.hypot(M.x - M.home.x, M.z - M.home.z), leash = 36;
    if (T && (homeD > leash + M.home.r || (M.aggroPt && Math.hypot(T.x - M.aggroPt.x, T.z - M.aggroPt.z) > 30))) { dropTarget(M, T); T = null; M.returning = true; }
    let dest = null, spd = M.st.speed * (1 - slow);
    if (T) {
      const d = dist(M, T); M.yaw = Math.atan2(T.x - M.x, T.z - M.z);
      if (d > M.st.range) dest = T;
      else {
        M.atkT -= dt * (M.enraged ? 1.35 : 1) * (1 - slow * 0.5);
        if (M.atkT <= 0) {
          M.atkT = M.st.atkCd; M.ac = (M.ac + 1) & 255; M.seq++;
          const dmg = M.st.dmg * (M.enraged ? 1.3 : 1), magic = !!M.def.magic, ranged = M.st.range > 5;
          const land = () => { if (!M.dead && T.f?.ready && !T.f.dead && T.room === S.zone && (ranged || dist(M, T) < M.st.range + 1.5)) ctx.mobHitsPlayer(M, T, dmg, { magic }); };
          ctx.after(ranged ? d / 22 : 0.2, land);
        }
      }
      if (M.def.elite && !(M.silence > t)) eliteAbility(S, M, T, dt, t);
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
    if (!M.enraged && M.hp < M.maxHp * 0.4) { M.enraged = true; M.seq++; for (const P of roomPlayers(S.zone)) if (dist(P, M) < 60) send(P, { t: 'c', ch: 's', m: `${M.def.name} becomes enraged!`, ts: ctx.now() }); }
    M.eliteT = (M.eliteT ?? rand(rnd, 5, 8)) - dt * (M.enraged ? 1.5 : 1);
    if (M.eliteT > 0 || dist(M, T) > 8) return;
    M.eliteT = rand(rnd, 8, 11);
    const c = { x: M.x, z: M.z }, r = 4.5, dur = 1.3;
    for (const P of roomPlayers(S.zone)) if (dist(P, c) < 70) send(P, { t: 'tel', m: M.id, x: +c.x.toFixed(2), z: +c.z.toFixed(2), r, dur, ab: 'eslam' });
    ctx.after(dur, () => { if (M.dead) return; for (const P of roomPlayers(S.zone)) if (!P.f.dead && dist(P, c) < r) ctx.mobHitsPlayer(M, P, M.st.dmg * 1.8, { sure: true, magic: true }); });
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
    M.hp -= dmg; M.seq++; M.tags.add(A.id); aggro(M, A, dmg);
    if (M.hp <= 0) die(M, A);
  }
  // Credit (MMO tagging rule): every player who damaged the monster, plus their party members within 50 m in the zone.
  // Damagers get full kill credit; party members who did not hit it get the party share (knob mpPartyXp, like Phase 1).
  function die(M, killer) {
    M.dead = true; M.hp = 0; M.deadAt = nowS(); M.target = 0; M.dots = []; M.seq++;
    const T = M.def.champion ? knobOr('bossRespawnMult', 1) : 1;
    M.respawnAt = M.deadAt + (M.respawnMax ? randi(rnd, M.respawn, M.respawnMax) : (M.respawn || 24)) * T;
    const credit = new Map();
    for (const id of M.tags) { const P = players.get(id); if (P?.online && P.room === M.zone) credit.set(P.id, 1); }
    for (const id of [...credit.keys()]) { const P = players.get(id); if (!P.party) continue; for (const Q of rooms.get(M.zone) || []) if (Q.party === P.party && Q.online && !credit.has(Q.id) && dist(Q, M) < 50) credit.set(Q.id, knobOr('mpPartyXp', 0.5)); }
    const b = M.def.champion ? 'c' : M.def.elite ? 'e' : 'n';
    for (const [id, share] of credit) { const P = players.get(id); send(P, { t: 'mk', id: M.id, k: M.key, l: M.lvl, b, x: +M.x.toFixed(2), z: +M.z.toFixed(2), share, by: killer?.hero?.name || null }); }
    M.tags.clear(); M.threat.clear();
    log('mob_kill', { zone: M.zone, k: M.key, n: credit.size });
  }
  // snapshot entries for a viewer: [id, x*10, z*10, yaw*100, hp%, flags(1 moving, 2 dead, 4 enraged), atkCounter, target]
  const entry = (M) => [M.id, Math.round(M.x * 10), Math.round(M.z * 10), Math.round(M.yaw * 100), Math.max(0, Math.round(M.hp / M.maxHp * 100)), (M.moving ? 1 : 0) | (M.dead ? 2 : 0) | (M.enraged ? 4 : 0), M.ac, M.target || 0];
  const profile = (M) => ({ id: M.id, k: M.key, l: M.lvl, hx: M.home.x, hz: M.home.z, hr: M.home.r });
  return { tick, simFor, sims, byId, get: (id) => byId.get(id), damage, aggro, entry, profile, inZone: (zone) => sims.get(zone)?.mobs || [], MOB_BASE, deb };
}
