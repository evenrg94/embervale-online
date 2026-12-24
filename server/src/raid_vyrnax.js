// Phase 3c: the Emberwyrm Vyrnax raid as a party instance on the server. A port of js/raid.js (bossAI, abilities,
// phases) from "the hero + her hired companions" to "the party + server bot fill-ins": same knobs (raidHpMult,
// raidDmgMult, raidBaseHp, raidBaseRaw, raidHpPerMember, raidMagicMult, raidDefMult, raidEnrageMin), same phases
// (P1 ground → P2 at 70 %: takes off, 4 Ember Pylons shield it, meteors + dive bombs, crash when the pylons fall, a second
// flight at 55 % → P3 at 40 %: enrage, the lava rises every 35 s, Heart of Embers soaks; hard enrage after 18 min),
// same abilities (Rending Claw → Scorched Armor, Fire Breath cone → burn + Ash-Blind, Tail Sweep rear cone → knock-back
// + Cinder Weakness, Ember Spawn adds, Meteor Rain, Dive Bomb) and level-difference rules.
// M6: the caldera's lava rivers (width per phase, the game's 5 % / 8 % max HP per second) and the rising ring, the
// "Ember haze" potion cooldown (pvp.js), the party damage meter (damage on the wyrm / adds / pylons + damage taken +
// healing received, the game's 3 % contribution rule) and the lockout: the wyrm sleeps while every hero in the instance
// is locked out (each hero's own saved raid.killedAt + raidRespawnH, cleared by the admin raidResetGen knob) — the
// solo game's per-hero schedule. Raid loot tables stay with the hero's client (rolled after the server's credit).
import * as D from '../../js/data.js';
import { mobStats, mobAim, mobEva } from '../../js/items.js';

export const BOSS_LVL = 50;
export const ARENA = { center: { x: 0, z: -5 }, radius: 30, bossSpawn: { x: 0, z: -14 }, pylons: [{ x: -13.15, z: 8.15 }, { x: -13.15, z: -18.15 }, { x: 13.15, z: -18.15 }, { x: 13.15, z: 8.15 }] }; // world.js buildCaldera (deterministic)
const DEBUFFS = { scorch: { name: 'Scorched Armor', icon: '🔥', secs: 12, max: 3, dr: (n) => -0.10 * n }, weak: { name: 'Cinder Weakness', icon: '🥀', secs: 8, max: 1, dmg: () => -0.20 }, blind: { name: 'Ash-Blind', icon: '🌫️', secs: 6, max: 1, aim: () => -15, eva: () => -15 } };
const MAGIC = ['breath', 'meteor', 'pylon'];
const angD = (a, b) => { let d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };
export const shapeInside = (s) => (x, z) => { const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz); if (s.kind === 'circle') return d < s.r + 0.4; return d < s.r + 0.4 && (d < 1.6 || angD(Math.atan2(dx, dz), s.yaw) < s.arc / 2 + 0.08); };

export function createVyrnax(X) { // X: {rnd, knobOr, nowS, send, units(S), hitUnit(M,u,raw,o), pctHit(u,pct,M,by), knock(u,from,d), debuff(u,d), spawn(S,key,lvl,home,o), aggro(M,u,v), log}
  const K = { hpMult: () => X.knobOr('raidHpMult', 1), dmgMult: () => X.knobOr('raidDmgMult', 1), magicMult: () => X.knobOr('raidMagicMult', 1.15), perMember: () => X.knobOr('raidHpPerMember', 0.25), defMult: () => X.knobOr('raidDefMult', 1.5), baseHp: () => X.knobOr('raidBaseHp', 1600000), baseRaw: () => X.knobOr('raidBaseRaw', 2000), enrageMin: () => X.knobOr('raidEnrageMin', 18) };
  const rand = (a, b) => a + X.rnd() * (b - a);
  const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const lvlOf = (S) => { const us = X.units(S); return us.length ? us.reduce((n, u) => n + u.f.lvl, 0) / us.length : 50; }; // party level (the game uses the hero's)
  const levelDiff = (S) => Math.max(0, BOSS_LVL - lvlOf(S) - 5), under35 = (S) => Math.max(0, 35 - lvlOf(S));
  const ldHeroDmg = (S) => Math.max(0.3, (1 - 0.03 * Math.min(5, levelDiff(S))) * (1 - 0.09 * under35(S)));
  const ldBossDmg = (S) => (1 + 0.04 * Math.min(5, levelDiff(S))) * (1 + 0.12 * under35(S));
  const alive = (S) => X.units(S).filter((u) => !u.f.dead);
  const inArena = (u, pad = 8) => d2(u, ARENA.center) < ARENA.radius + pad;
  const say = (S, m, toast) => { for (const u of X.units(S)) if (u.ws) X.send(u, { t: 'c', ch: 's', m, ts: Date.now(), raid: toast ? 1 : undefined }); };
  const ev = (S, o) => { for (const u of X.units(S)) if (u.ws) X.send(u, { t: 'raid', ...o }); }; // phase / cast / arena events for the HUD

  function bossStats(S, e) {
    const lv = lvlOf(S), base = mobStats(D.MONSTERS.vyrnax, BOSS_LVL, 'field');
    const red0 = base.def / (base.def + 50 + 10 * lv), red = 1 - (1 - red0) * ldHeroDmg(S);
    e.st = { ...e.st, def: Math.round(red * (50 + 10 * lv) / (1 - red) * K.defMult()), eva: Math.round(mobEva(BOSS_LVL) * 1.1 * (1 + 0.04 * Math.min(5, levelDiff(S)))), aim: Math.round(mobAim(BOSS_LVL) * 1.15), dmg: K.baseRaw(), speed: 4.4, range: 5.5, atkCd: 2.4 };
  }
  function setBossHp(e, n) { const pct = e.maxHp ? e.hp / e.maxHp : 1; e.maxHp = Math.round(K.baseHp() * K.hpMult() * (1 + K.perMember() * Math.max(0, n - 1))); e.hp = Math.max(1, Math.round(e.maxHp * pct)); e.seq++; e.pv++; } // pv: clients get the new max HP
  function setup(S) {
    const sp = ARENA.bossSpawn;
    const e = X.spawn(S, 'vyrnax', BOSS_LVL, { x: sp.x, z: sp.z, r: ARENA.radius }, { at: { x: sp.x, z: sp.z }, leash: 999 });
    e.raidBoss = true; e.boss = true; e.respawn = 0; bossStats(S, e); setBossHp(e, 1); e.hidden = !!X.knobOr('mpRaidSleepLocked', 1); // shown once an eligible hero is here (tick)
    S.R = { boss: e, engaged: false, phase: 0, t: 0, pylons: [], adds: [], cast: null, cd: {}, pending: [], radius: ARENA.radius, deaths: 0, part: new Map(), prevHp: new Map(), halfW: null, lavaT: 0, meterT: 0 };
    return e;
  }
  // a telegraphed hit: clients draw it (circle / cone), the server resolves it after dur on whoever stands inside
  function tele(S, shape, dur, name, fn, o = {}) {
    dur = Math.max(1.2, dur); const R = S.R, inside = shapeInside(shape);
    R.hz = (R.hz || []).filter((h) => h.until > X.nowS()); R.hz.push({ inside, shape, until: X.nowS() + dur, soak: !!o.soak }); // the bots dodge these (and stack in the soak)
    for (const u of X.units(S)) if (u.ws) X.send(u, { t: 'tel', m: R.boss.id, shape: { ...shape }, x: +shape.x.toFixed(2), z: +shape.z.toFixed(2), r: shape.r, dur, ab: o.ab || name || 'raid', color: o.color, soak: o.soak ? 1 : undefined, follow: o.follow ? 1 : undefined });
    R.pending.push({ at: X.nowS() + dur, run: () => { if (!R.boss || R.boss.dead) return; if (o.follow) { shape.x = R.boss.x; shape.z = R.boss.z; } fn(alive(S).filter((u) => inside(u.x, u.z))); } });
    if (o.cast !== false && name) { R.cast = { name, t: 0, dur }; ev(S, { cast: name, dur }); }
  }
  // ---- contribution (the game's part(): damage on raid units + damage taken + healing received) + the damage meter
  const part = (S, u) => { let P = S.R.part.get(u.id); if (!P) { P = { name: u.hero?.name || 'hero', bot: u.isBot ? 1 : 0, dmg: 0, heal: 0, tank: 0 }; S.R.part.set(u.id, P); } return P; };
  const pct = (S, u, p, M, by) => { const d = X.pctHit(u, p, M, by) || 0; part(S, u).tank += d; return d; };
  function onDamage(S, A, dmg) { if (S.R && A?.id && dmg > 0) part(S, A).dmg += dmg; }
  function share(S, id) { const P = S.R?.part.get(id), ref = S.R?.boss?.maxHp || 1; const score = P ? P.dmg + P.heal + P.tank : 0; return { ok: score >= ref * 0.03, pct: +(100 * score / ref).toFixed(1) }; }
  const meter = (S) => [...S.R.part.values()].filter((p) => p.dmg + p.heal + p.tank > 0).sort((a, b) => b.dmg - a.dmg).slice(0, 8).map((p) => ({ n: p.name, d: Math.round(p.dmg), h: Math.round(p.heal), t: Math.round(p.tank), b: p.bot || undefined }));
  function healTick(S) { const R = S.R; for (const u of X.units(S)) { const F = u.f, pv = R.prevHp.get(u.id); if (R.engaged && pv && !pv.dead && !F.dead && F.hp > pv.hp) part(S, u).heal += F.hp - pv.hp; R.prevHp.set(u.id, { hp: F.hp, dead: F.dead }); } }
  // ---- the caldera's lava: rivers (half width by phase, eased like world.js) + the rising ring in P3
  function lavaAt(S, x, z) {
    const R = S.R, L = X.lava?.(); const dc = d2({ x, z }, ARENA.center);
    if (R.phase >= 3 && R.radius < ARENA.radius && dc <= ARENA.radius + 4 && dc > R.radius) return true;
    if (!L) return false; const w = R.halfW ?? 0.9;
    for (const pts of L.rivers) for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i], dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / l; t = Math.max(0, Math.min(1, t)); if (Math.hypot(x - (ax + t * dx), z - (az + t * dz)) < w) return true; }
    return false;
  }
  function lavaTick(S, dt) {
    const R = S.R, L = X.lava?.(); if (L) { const tw = L.halfW[R.phase] ?? L.halfW[1]; R.halfW = R.halfW == null ? tw : R.halfW + (tw - R.halfW) * Math.min(1, dt * 0.8); }
    R.lavaT -= dt; if (R.lavaT > 0) return; R.lavaT = 0.5;
    for (const u of alive(S)) if (lavaAt(S, u.x, u.z)) { pct(S, u, (R.phase >= 3 ? 0.08 : 0.05) * 0.5, R.boss, 'lava'); if (u.ws && !u.lavaWarn) { u.lavaWarn = 1; X.send(u, { t: 'c', ch: 's', m: '🔥 You are standing in lava!', ts: Date.now(), raid: 1 }); } }
  }
  function bossHit(S, u, mult, o = {}) {
    const R = S.R, e = R.boss; if (u.f.dead) return 0;
    const raw = K.baseRaw() * mult * K.dmgMult() * ldBossDmg(S) * (R.phase >= 3 ? 1.3 : 1);
    const magic = MAGIC.includes(o.by);
    const done = X.hitUnit(e, u, raw * (magic ? K.magicMult() : 1), { sure: !!o.sure, magic }); part(S, u).tank += done || 0;
    if (o.debuff && done > 0) debuff(u, o.debuff);
    if (o.burn && !u.f.dead) { u.f.dots.push({ a: 0, dps: u.f.maxHp * 0.022, until: X.nowS() + 6, next: X.nowS() + 1, raw: true }); }
    if (o.knock && !u.f.dead) X.knock(u, o.from || e, o.knock);
    return done;
  }
  function debuff(u, id) {
    const D0 = DEBUFFS[id], F = u.f, cur = F.buffs.find((b) => b.id === 'raid_' + id && b.until > X.nowS()), n = Math.min(D0.max, (cur?.stacks || 0) + 1);
    X.debuff(u, { id: 'raid_' + id, name: D0.name + (n > 1 ? ` ×${n}` : ''), icon: D0.icon, secs: D0.secs, stacks: n, dr: D0.dr?.(n) || 0, dmg: D0.dmg?.(n) || 0, aim: D0.aim?.(n) || 0, eva: D0.eva?.(n) || 0 });
  }
  const facing = (e, u) => Math.atan2(u.x - e.x, u.z - e.z);
  const cdMul = (R) => (R.phase >= 3 ? 0.8 : 1);
  function claw(S, e, tgt) { const R = S.R; R.cd.claw = X.nowS() + 18 * cdMul(R); e.yaw = facing(e, tgt); const s = { kind: 'circle', x: tgt.x, z: tgt.z, r: 3 }; tele(S, s, 1.5, 'Rending Claw', (hit) => hit.forEach((u) => bossHit(S, u, 2.8, { sure: true, by: 'claw', debuff: 'scorch' })), { ab: 'claw' }); }
  function breath(S, e, tgt) { const R = S.R; R.cd.breath = X.nowS() + 16 * cdMul(R); e.yaw = facing(e, tgt); const s = { kind: 'cone', x: e.x, z: e.z, r: 21, arc: 1.15, yaw: e.yaw }; tele(S, s, 1.9, 'Fire Breath', (hit) => hit.forEach((u) => bossHit(S, u, 2.2, { sure: true, burn: true, by: 'breath', debuff: 'blind' })), { ab: 'breath' }); }
  function tail(S, e) { const R = S.R; R.cd.tail = X.nowS() + 8 * cdMul(R); const s = { kind: 'cone', x: e.x, z: e.z, r: 11, arc: 2.3, yaw: e.yaw + Math.PI }; tele(S, s, 1.3, 'Tail Sweep', (hit) => hit.forEach((u) => bossHit(S, u, 1.6, { sure: true, knock: 6, from: { x: e.x, z: e.z }, by: 'tail', debuff: 'weak' })), { ab: 'tail' }); }
  function adds(S) {
    const R = S.R; R.cd.adds = X.nowS() + 45;
    const n = alive(S).length, cnt = 1 + Math.floor((Math.max(1, n) - 1) * 0.67);
    say(S, '🔥 Ember Spawn erupt from the lava!', true);
    for (let i = 0; i < cnt; i++) {
      const a = rand(0, Math.PI * 2), x = ARENA.center.x + Math.cos(a) * ARENA.radius * 0.8, z = ARENA.center.z + Math.sin(a) * ARENA.radius * 0.8;
      const m = X.spawn(S, 'ember_spawn', BOSS_LVL - 3, { x, z, r: 1 }, { summoned: true, at: { x, z }, leash: 999 });
      m.maxHp = m.hp = Math.round(m.maxHp * 1.4); m.st = { ...m.st, dmg: m.st.dmg * K.dmgMult() * ldBossDmg(S) * 1.3 }; m.raidAdd = true;
      const us = alive(S), heal = us.find((u) => u.botRole === 'lightbinder'); const pickU = heal && X.rnd() < 0.6 ? heal : us[Math.floor(X.rnd() * us.length)];
      if (pickU) X.aggro(m, pickU, 50);
      R.adds.push(m);
    }
  }
  function meteors(S, extra = 2) {
    const R = S.R; R.cd.meteor = X.nowS() + (R.sky?.up ? 6 : 9) * cdMul(R);
    const pts = alive(S).filter((u) => inArena(u)).map((u) => ({ x: u.x, z: u.z }));
    for (let i = 0; i < extra; i++) { const a = rand(0, 6.28), r = rand(0, ARENA.radius * 0.85); pts.push({ x: ARENA.center.x + Math.cos(a) * r, z: ARENA.center.z + Math.sin(a) * r }); }
    pts.forEach((p, i) => tele(S, { kind: 'circle', x: p.x, z: p.z, r: 3.6 }, 1.6, i === 0 ? 'Meteor Rain' : null, (hit) => hit.forEach((u) => bossHit(S, u, 1.1, { sure: true, by: 'meteor' })), { cast: i === 0, ab: 'meteor' }));
  }
  function dive(S, e) {
    const R = S.R; R.cd.dive = X.nowS() + 14 * cdMul(R);
    const us = alive(S).filter((u) => inArena(u, 4)); if (!us.length) return;
    const far = us.sort((a, b) => d2(b, e) - d2(a, e))[0], s = { kind: 'circle', x: far.x, z: far.z, r: 5 };
    tele(S, s, 1.8, 'Dive Bomb', (hit) => { e.x = s.x; e.z = s.z; e.seq++; R.sky.returnT = X.nowS() + 2.2; hit.forEach((u) => bossHit(S, u, 2.8, { sure: true, knock: 5, from: { x: s.x, z: s.z }, by: 'dive' })); }, { ab: 'dive' });
  }
  function heart(S, e) {
    const R = S.R; R.cd.heart = X.nowS() + 32;
    let p = null; for (let k = 0; k < 40 && !p; k++) { const a = rand(0, 6.28), r = rand(4, Math.max(5, Math.min(R.radius - 5, 16))), x = ARENA.center.x + Math.cos(a) * r, z = ARENA.center.z + Math.sin(a) * r; if (d2({ x, z }, e) > 8) p = { x, z }; }
    p ||= { ...ARENA.center };
    say(S, '💛 Heart of Embers — stand in the golden circle together!', true);
    tele(S, { kind: 'circle', x: p.x, z: p.z, r: 4.5 }, 6, 'Heart of Embers', (hit) => {
      const n = hit.length;
      if (!n) { say(S, '💥 Nobody shared the Heart of Embers!', true); alive(S).forEach((u) => pct(S, u, 3, e, 'heart-unsoaked')); }
      else hit.forEach((u) => pct(S, u, 0.6 * Math.pow(n, -0.7), e, 'heart'));
    }, { color: 0xffc23a, soak: true, ab: 'heart' });
  }
  function pylons(S, hpPct = 1) {
    const R = S.R, hp = Math.round(R.boss.maxHp * 0.015 * hpPct);
    R.pylons = ARENA.pylons.map((p) => { const m = X.spawn(S, 'ember_pylon', BOSS_LVL - 1, { x: p.x, z: p.z, r: 0 }, { summoned: true, at: { x: p.x, z: p.z } }); m.maxHp = m.hp = hp; m.st = { ...m.st, speed: 0, eva: Math.round(m.st.eva * 0.5), def: Math.round(m.st.def * 0.6), aggro: 0 }; m.pulseT = X.nowS() + rand(4, 9); m.raidPylon = true; m.static = true; return m; });
  }
  function takeOff(S, e, again) {
    const R = S.R; R.sky = { up: true, returnT: 0, again: !!again }; R.cast = { name: 'Vyrnax takes to the sky!', t: 0, dur: 2 };
    pylons(S, again ? 0.7 : 1); R.cd.meteor = X.nowS() + 3; R.cd.dive = X.nowS() + 8; e.flying = true; e.seq++;
    ev(S, { phase: 2, sky: 1 }); say(S, '🦅 Vyrnax takes flight! Destroy the 4 Ember Pylons to bring it down', true);
  }
  function crash(S, e) {
    const R = S.R; R.sky.up = false; e.x = ARENA.center.x; e.z = ARENA.center.z; e.flying = false; e.seq++;
    e.stun = X.nowS() + 6; e.deb.brk = { pct: 0.3, until: X.nowS() + 9 };
    R.cd.claw = X.nowS() + 10; R.cd.breath = X.nowS() + 9; R.cd.meteor = X.nowS() + 10;
    ev(S, { phase: 2, sky: 0, crash: 1 }); say(S, '💥 Vyrnax crashes down! It takes +30% damage for a few seconds', true);
  }
  function engage(S, e) {
    const R = S.R; Object.assign(R, { engaged: true, phase: 1, t: 0, cast: null, hard: false, radius: ARENA.radius, startN: alive(S).length });
    bossStats(S, e); setBossHp(e, R.startN); R.lockHp = e.hp;
    R.cd = { claw: X.nowS() + 12, breath: X.nowS() + 7, tail: X.nowS() + 4, adds: X.nowS() + 20, meteor: X.nowS() + 99, dive: X.nowS() + 99, heart: 0, shrink: 0 };
    for (const u of alive(S)) if (u.botRole === 'guardian') X.aggro(e, u, 8000);
    R.part = new Map(); for (const u of alive(S)) part(S, u);
    ev(S, { phase: 1, engaged: 1, hp: e.maxHp, party: R.startN }); say(S, '🐉 Emberwyrm Vyrnax awakens!', true);
  }
  function enrage(S, e) {
    const R = S.R; R.phase = 3; R.sky = null; R.pylons.forEach((p) => { if (!p.dead) X.killMob(p); }); e.flying = false; e.seq++;
    R.cd.shrink = X.nowS() + 20; R.cd.heart = X.nowS() + 10; R.cast = { name: 'Enrage', t: 0, dur: 1.5 };
    ev(S, { phase: 3 }); say(S, '😡 Vyrnax is ENRAGED! +30% speed and damage · the lava is rising', true);
  }
  function reset(S, why) {
    const R = S.R, e = R.boss;
    say(S, why === 'wipe' ? '🔥 Vyrnax stands victorious… The wyrm settles back into the magma.' : 'Vyrnax loses interest and returns to its nest.', true);
    for (const m of [...R.adds, ...R.pylons]) if (!m.dead) X.killMob(m, true);
    Object.assign(e, { hp: e.maxHp, stun: 0, deb: {}, dots: [], target: 0, flying: false, x: ARENA.bossSpawn.x, z: ARENA.bossSpawn.z }); e.threat.clear(); e.seq++;
    Object.assign(R, { engaged: false, phase: 0, t: 0, adds: [], pylons: [], cast: null, sky: null, pending: [], wipeT: 0, part: new Map() }); setBossHp(e, 1);
    ev(S, { phase: 0, reset: why });
  }
  // the controller: replaces the generic monster step for the boss (adds/pylons keep the generic AI)
  function tick(S, dt) {
    const R = S.R, e = R?.boss; if (!e) return;
    const t = X.nowS(); if (e.moving) { e.moving = false; e.seq++; }
    for (let i = R.pending.length - 1; i >= 0; i--) if (R.pending[i].at <= t) { const p = R.pending.splice(i, 1)[0]; try { p.run(); } catch (err) { X.log('raid_err', { e: String(err.message || err).slice(0, 80) }); } }
    for (const p of R.pylons) if (R.engaged && !p.dead && t >= p.pulseT) { p.pulseT = t + rand(8, 10); tele(S, { kind: 'circle', x: p.x, z: p.z, r: 5 }, 1.5, null, (hit) => hit.forEach((u) => bossHit(S, u, 1.1, { sure: true, by: 'pylon' })), { cast: false, ab: 'pylon' }); }
    if (R.engaged && !X.units(S).some((u) => !u.isBot)) { R.orphanT = (R.orphanT || 0) + dt; if (R.orphanT > X.knobOr('mpRunGraceSecs', 20)) reset(S, 'leash'); return; } // reconnect grace: the fight is frozen
    R.orphanT = 0;
    lavaTick(S, dt); healTick(S);
    R.meterT -= dt; if (R.meterT <= 0 && R.engaged) { R.meterT = 2; ev(S, { meter: meter(S) }); }
    if (e.dead) return;
    const units = alive(S);
    if (!R.engaged) {
      // the solo game's schedule, per hero: the wyrm sleeps while every hero here is still locked out (knob mpRaidSleepLocked)
      const awake = !X.knobOr('mpRaidSleepLocked', 1) || X.units(S).some((u) => !u.isBot && X.eligible(u));
      if (!!e.hidden === awake) { e.hidden = !awake; e.seq++; e.pv++; }
      if (!awake) { R.told ||= new Set(); for (const u of X.units(S)) if (u.ws && !u.isBot && !R.told.has(u.id)) { R.told.add(u.id); const at = X.eligibleAt(u); X.send(u, { t: 'c', ch: 's', m: `🐉 Vyrnax sleeps in the magma — it wakes for you ${at ? 'at ' + new Date(at).toUTCString().slice(17, 22) + ' UTC' : 'soon'} (your own 24 h lockout).`, ts: Date.now(), raid: 1 }); } }
      if (!awake) return;
      e.hp = Math.max(e.hp, 1); if (units.some((u) => d2(u, e) < 18) || e.hp < e.maxHp) engage(S, e); else return;
    }
    R.t += dt;
    const shielded = R.sky?.up && R.pylons.some((p) => !p.dead);
    e.immune = shielded; if (shielded) e.hp = Math.max(e.hp, R.lockHp || e.hp); else R.lockHp = e.hp;
    const inA = units.filter((u) => inArena(u, 10));
    if (!inA.length) { R.wipeT = (R.wipeT || 0) + dt; if (R.wipeT > 6) return reset(S, X.units(S).some((u) => u.f.dead) ? 'wipe' : 'leash'); } else R.wipeT = 0;
    const pct = e.hp / e.maxHp;
    if (!R.cast) {
      if (R.phase === 1 && pct <= 0.7) { R.phase = 2; takeOff(S, e); }
      else if (R.phase === 2 && pct <= 0.4 && !R.sky?.up) enrage(S, e);
      else if (R.phase === 2 && R.sky?.up && !R.pylons.some((p) => !p.dead)) crash(S, e);
      else if (R.phase === 2 && !R.sky?.up && !R.sky?.again && pct <= 0.55 && pct > 0.45) { takeOff(S, e, true); R.sky.again = true; }
    }
    if (R.t > K.enrageMin() * 60) { if (!R.hard) { R.hard = true; say(S, '☠️ Cataclysm — Vyrnax\'s fury consumes the caldera!', true); } R.hardT = (R.hardT || 0) - dt; if (R.hardT <= 0) { R.hardT = 2; units.forEach((u) => pct(S, u, 0.25, e, 'cataclysm')); } }
    if (R.phase >= 3 && t >= R.cd.shrink) { R.cd.shrink = t + 35; R.radius = Math.max(14, R.radius - 4); ev(S, { arena: R.radius }); say(S, `🌋 The lava rises! (safe radius ${R.radius} m)`); }
    if (e.stun > t) { R.cast = null; return; }
    if (R.cast) { R.cast.t += dt; if (R.cast.t >= R.cast.dur) R.cast = null; return; }
    let tgt = e.target ? units.find((u) => u.id === e.target) : null;
    if (!tgt) { let best = null, bt = -1; for (const [id, v] of e.threat) { const u = units.find((x) => x.id === id); if (u && v > bt) { bt = v; best = u; } } tgt = best || units.sort((a, b) => d2(a, e) - d2(b, e))[0]; if (tgt) { e.target = tgt.id; e.seq++; } }
    if (R.sky?.up) {
      if (R.sky.returnT && t > R.sky.returnT) R.sky.returnT = 0;
      if (!R.sky.returnT) { const a = t * 0.25; move(e, ARENA.center.x + Math.cos(a) * 6, ARENA.center.z + Math.sin(a) * 6, 6, dt, 0.5); }
      if (t >= R.cd.meteor) meteors(S, 2 + Math.floor(units.length / 2)); else if (t >= R.cd.dive) dive(S, e);
      return;
    }
    if (!tgt) return;
    const behind = units.some((u) => u !== tgt && shapeInside({ kind: 'cone', x: e.x, z: e.z, r: 10, arc: 2.3, yaw: e.yaw + Math.PI })(u.x, u.z));
    if (R.phase >= 3 && t >= R.cd.heart) return heart(S, e);
    if (R.phase === 1 && t >= R.cd.adds) adds(S);
    if (behind && t >= R.cd.tail) return tail(S, e);
    if (t >= R.cd.claw && d2(tgt, e) < 9) return claw(S, e, tgt);
    if (t >= R.cd.breath) return breath(S, e, tgt);
    if (R.phase === 2 && t >= R.cd.meteor) meteors(S, 2);
    const d = d2(tgt, e);
    if (d > e.st.range) move(e, tgt.x, tgt.z, e.st.speed * (R.phase >= 3 ? 1.3 : 1), dt, e.st.range * 0.8);
    else {
      e.yaw = facing(e, tgt); e.atkT -= dt * (R.phase >= 3 ? 1.3 : 1);
      if (e.atkT <= 0) { e.atkT = e.st.atkCd; e.ac = (e.ac + 1) & 255; e.seq++; const u = tgt; X.after(0.35, () => { if (!e.dead && !u.f.dead && d2(u, e) < e.st.range + 2.5) bossHit(S, u, 0.8); }); }
    }
  }
  function move(e, x, z, spd, dt, stop) { const dx = x - e.x, dz = z - e.z, L = Math.hypot(dx, dz); if (L <= stop) return false; const st = Math.min(L - stop, spd * dt); e.x += dx / L * st; e.z += dz / L * st; e.yaw = Math.atan2(dx, dz); e.moving = true; e.seq++; return true; }
  return { setup, tick, reset, onDamage, share, meter, lavaAt, state: (S) => S.R && { engaged: S.R.engaged, phase: S.R.phase, sky: !!S.R.sky?.up, pylons: S.R.pylons.filter((p) => !p.dead).length, adds: S.R.adds.filter((a) => !a.dead).length, radius: S.R.radius, pct: S.R.boss.hp / S.R.boss.maxHp, cast: S.R.cast?.name || null, t: Math.round(S.R.t) } };
}
