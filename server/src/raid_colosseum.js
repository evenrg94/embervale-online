// M5: the Sunken Colosseum (raid 2) as a party instance on the server. A port of js/colosseum.js (run flow, champions,
// Lanista Varok, weekly modifiers) from "the hero + her hired companions" to "the party + server bot fill-ins".
// Same data and rules (js/colo_data.js, shared with the game: stages, modifiers, ISO-week roll, base HP, autos), same
// knobs (coloHpMult, coloBossHp, coloHpPerMember, coloBaseRaw, coloDmgMult, coloDefMult, coloBreatherSec, coloEnrageMin,
// coloVolleyPct, coloMirrorShare, coloModPower, coloTideDps, coloTideMin, coloSaluteShield, coloFavorMax, coloForceMods,
// coloWeekOffset), same flow: start ring / steward → 6 s → 4 waves with a breather (20 s) → Varok, who copies the
// week's modifier that hurt the party most; wipe = nobody standing in the arena for 6 s.
// Rewards stay with each hero's own game (the cloud save is the truth): the server tells each hero "wave cleared" /
// "Varok killed (eligible: 3 % share, chest: weekly lockout from the hero's own saved colo.chestWeek)" and the client
// pays exactly what the solo game pays (gold, Arena Marks, XP, the chest roll). The server keeps a copy of the
// lockout for the session so a reconnect cannot claim twice.
import { STAGES, MODS, BASE_HP, AUTO, BOSS_LVL, MOB_LVL, weeklyMods, isoWeek } from '../../js/colo_data.js';
import { mobAim, mobEva } from '../../js/items.js';

// world.js coloSpec / buildColosseum (deterministic): arena circle, beast gates, start ring, antechamber spawn
export const ARENA = { center: { x: 0, z: -10 }, radius: 28, sandR: 21, gate: { x: 0, z: 18 }, gates: [{ x: 0, z: -35 }, { x: -25, z: -10 }, { x: 25, z: -10 }], startRing: { x: 0, z: 12, r: 2.6 }, spawn: { x: 0, z: 54 } };
const angD = (a, b) => Math.abs(((a - b + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
// the game's shapeInside, incl. the Spear Volley's golden safe circles
export const shapeInside = (s) => (x, z) => {
  const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
  if (s.kind === 'circle') { if (d >= s.r + 0.4) return false; return !(s.safe || []).some((q) => Math.hypot(x - q.x, z - q.z) < q.r - 0.3); }
  const yaw = s.yawFn ? s.yawFn() : s.yaw;
  return d < s.r + 0.4 && (d < 1.6 || angD(Math.atan2(dx, dz), yaw) < s.arc / 2 + 0.08);
};

export function createColosseum(X) { // X: {rnd, nowS, now, log, knobOr, send, after, units(S), hitUnit, pctHit, knock, shove, stun, push, spawn, aggro, removeMob, walkable(S,x,z), deb(M,k)}
  const knob = (k, d) => X.knobOr(k, d);
  const K = { hpMult: () => knob('coloHpMult', 1), bossHp: () => knob('coloBossHp', 950000), perMember: () => knob('coloHpPerMember', 0.25),
    baseRaw: () => knob('coloBaseRaw', 7000), dmgMult: () => knob('coloDmgMult', 1), defMult: () => knob('coloDefMult', 1),
    breather: () => knob('coloBreatherSec', 20), enrageMin: () => knob('coloEnrageMin', 7), volleyPct: () => knob('coloVolleyPct', 0.5),
    share: () => knob('coloMirrorShare', 0.5), modPower: () => knob('coloModPower', 1), tideDps: () => knob('coloTideDps', 0.06), tideMin: () => knob('coloTideMin', 13),
    saluteShield: () => knob('coloSaluteShield', 0.012), favorMax: () => knob('coloFavorMax', 10) };
  const A = ARENA;
  const rand = (a, b) => a + X.rnd() * (b - a);
  const pick = (l) => l[Math.floor(X.rnd() * l.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const T = () => X.nowS();
  const alive = (S) => X.units(S).filter((u) => !u.f.dead);
  const humans = (S) => X.units(S).filter((u) => !u.isBot);
  const inArena = (u, pad = 0) => d2(u, A.center) < A.radius + pad;
  const foes = (S) => S.C.mobs.filter((m) => !m.dead);
  const modOn = (S, k) => S.C.mod === k;
  const say = (S, m) => { for (const u of X.units(S)) if (u.ws) X.send(u, { t: 'c', ch: 's', m, ts: X.now(), raid: 1 }); };
  const ev = (S, o) => { for (const u of X.units(S)) if (u.ws) X.send(u, { t: 'colo', ...o }); };
  const name = (u) => u.hero?.name || 'hero';

  function fresh() {
    return { active: false, stage: -1, phase: 'idle', t: 0, stageT: 0, breatherT: 0, mobs: [], mods: [], mod: null, copied: null, dmgByMod: {}, part: new Map(), deaths: [], n: 1, cast: null,
      pending: [], hz: [], cd: {}, favor: 0, tide: null, soak: null, volley: null, barrage: null, hard: false, wipeT: 0, boss: null, unarmed: new Set(), prevHp: new Map(), sendT: 0, sig: '', runs: 0 };
  }
  function setup(S) { S.C = fresh(); S.R = S.C; return S.C; } // S.R: the bots read hazards (hz) from here
  const part = (S, u) => { let P = S.C.part.get(u.id); if (!P) { P = { name: name(u), human: !u.isBot, dmg: 0, heal: 0, tank: 0 }; S.C.part.set(u.id, P); } return P; };
  const credit = (S, mod, amt) => { if (mod && amt > 0) S.C.dmgByMod[mod] = (S.C.dmgByMod[mod] || 0) + amt; };

  // ---------- telegraphs: clients draw them (the game's decal style), bots dodge them, the server resolves them ----------
  function tele(S, shape, dur, nm, fn, o = {}) {
    const C = S.C; dur = Math.max(1.2, dur);
    const inside = shapeInside(shape), until = T() + dur;
    C.hz = C.hz.filter((h) => h.until > T()); C.hz.push({ inside, shape, until, safe: shape.safe || null });
    for (const u of X.units(S)) if (u.ws) X.send(u, { t: 'tel', m: o.src?.id || 0, colo: 1, shape: { kind: shape.kind, x: +shape.x.toFixed(2), z: +shape.z.toFixed(2), r: shape.r, arc: shape.arc, yaw: shape.yaw != null ? +shape.yaw.toFixed(3) : undefined, safe: shape.safe?.map((q) => ({ x: +q.x.toFixed(2), z: +q.z.toFixed(2), r: q.r })) },
      x: +shape.x.toFixed(2), z: +shape.z.toFixed(2), r: shape.r, dur, ab: o.ab || nm || 'colo', n: nm || undefined, color: o.color, icon: o.icon, tank: o.tank ? 1 : undefined });
    C.pending.push({ at: until, run: () => { if (!C.active || (o.src && o.src.dead && !o.always)) return; fn(alive(S).filter((u) => inside(u.x, u.z))); } });
    if (o.cast !== false && nm) castBar(S, nm, dur, o.icon || '⚔️', o.src?.def?.name || '');
  }
  function castBar(S, nm, dur, icon, by) { S.C.cast = { name: nm, t: 0, dur, icon, by }; S.C.sendT = 0; }
  function runPending(S) { const C = S.C, t = T(); for (let i = C.pending.length - 1; i >= 0; i--) if (C.pending[i].at <= t) { const p = C.pending.splice(i, 1)[0]; try { p.run(); } catch (err) { X.log('colo_err', { e: String(err.message || err).slice(0, 80) }); } } }

  // ---------- damage to the party (the game's hitUnit / pctHit) ----------
  function hitUnit(S, u, mult, src, o = {}) {
    const C = S.C; if (u.f.dead || !C.active) return 0;
    const glass = modOn(S, 'glass') ? 1 + 0.4 * K.modPower() : 1, favor = src?.favorMul || 1, enr = src?.enraged ? 1.5 : 1, hard = src?.colo === 'boss' && C.hard ? 1.5 : 1;
    const raw = K.baseRaw() * mult * K.dmgMult() * glass * favor * enr * hard; // the weaken debuff on the attacker is applied by heroMitigate
    const done = X.hitUnit(src, u, raw, { sure: !!o.sure, magic: !!o.magic }) || 0;
    part(S, u).tank += done;
    if (glass > 1) credit(S, 'glass', done * (glass - 1) / glass);
    if (o.auto && modOn(S, 'frenzy')) credit(S, 'frenzy', done * 0.35 / 1.35);
    if (modOn(S, 'blood') && src && !src.dead && done > 0) { const h = Math.min(src.maxHp - src.hp, done * 0.2 * K.modPower()); if (h > 0) { src.hp += h; src.seq++; credit(S, 'blood', h); } }
    if (o.stun && !u.f.dead) X.stun(u, o.stun);
    if (o.knock && !u.f.dead) X.knock(u, o.from || src, o.knock);
    if (!u.f.dead && done > 0 && u.f.hp <= 0) u._by = o.by;
    return done;
  }
  function pctHit(S, u, pct, label, mod) {
    const C = S.C; if (u.f.dead || !C.active) return 0;
    const glass = modOn(S, 'glass') ? 1 + 0.4 * K.modPower() : 1;
    const d = X.pctHit(u, pct * glass, C.boss && !C.boss.dead ? C.boss : null, label) || 0; part(S, u).tank += d;
    if (mod) credit(S, mod, d / glass); if (glass > 1) credit(S, 'glass', d * (glass - 1) / glass);
    return d;
  }

  // ---------- run flow ----------
  function start(S, P, why = 'steward') {
    const C = S.C;
    if (C.active) return { ok: false, reason: 'The gauntlet is already running' };
    if (!P || P.f?.dead) return { ok: false, reason: 'You are dead' };
    clearRun(S);
    Object.assign(C, { active: true, stage: -1, phase: 'breather', breatherT: Math.min(6, K.breather()), t: 0, startAt: X.now(), mods: weeklyMods(X.now(), knob), dmgByMod: {}, copied: null, deaths: [], part: new Map(), wipeT: 0 });
    C.runs++; for (const u of humans(S)) if (d2(u, A.startRing) < A.startRing.r || u === P) C.unarmed.add(u.id);
    C.n = alive(S).length; alive(S).forEach((u) => part(S, u));
    if (!inArena(P, 2)) X.shove(P, A.startRing.x, A.startRing.z);
    X.log('colo_start', { room: S.room, party: C.n, mods: C.mods.join(','), how: why });
    ev(S, { ev: 'start', mods: C.mods, n: C.n, by: name(P), week: isoWeek(X.now()).key });
    C.sendT = 0;
    return { ok: true };
  }
  function clearRun(S) {
    const C = S.C;
    for (const m of C.mobs) X.removeMob(S, m);
    Object.assign(C, { mobs: [], boss: null, hz: [], pending: [], cast: null, volley: null, favor: 0, hard: false, mod: null, tide: null, soak: null, barrage: null, wipeT: 0 });
  }
  function hpFor(S, key) { const base = key === 'colo_varok' ? K.bossHp() : BASE_HP[key] || 100000; return Math.round(base * K.hpMult() * (1 + K.perMember() * Math.max(0, S.C.n - 1))); }
  function spawnStage(S, i) {
    const C = S.C, st = STAGES[i], boss = st.key === 'boss';
    Object.assign(C, { stage: i, phase: 'fight', stageT: 0, cast: null, wipeT: 0 });
    C.mod = boss ? strongestMod(S) : C.mods[i]; if (boss) C.copied = C.mod;
    for (const m of C.mobs) X.removeMob(S, m); C.mobs = [];
    for (const [key, gi] of st.spawn) {
      const g0 = A.gates[gi] || A.gates[0], jx = (C.mobs.length % 3 - 1) * 2.2, lvl = boss ? BOSS_LVL : MOB_LVL;
      const e = X.spawn(S, key, lvl, { x: g0.x + jx, z: g0.z, r: 0.5 }, { summoned: true, at: { x: g0.x + jx, z: g0.z }, leash: 999 });
      if (!e) continue;
      e.colo = boss ? 'boss' : st.key; e.respawn = 0; e.boss = false; // Varok: the controller's lockout, not the dungeon boss timer
      const [, cd, range, spd] = AUTO[key];
      e.st = { ...e.st, def: Math.round((boss ? 420 : 300) * K.defMult() * (modOn(S, 'iron') ? 1 + 0.6 * K.modPower() : 1)), eva: Math.round(mobEva(lvl) * (boss ? 1.1 : 1)), aim: Math.round(mobAim(lvl) * (boss ? 1.15 : 1.05)), range, speed: spd, atkCd: cd, aggro: 999 };
      e.atkT = cd * rand(0.6, 1.2);
      e.maxHp = e.hp = Math.round(hpFor(S, key) * (modOn(S, 'iron') ? 1 - 0.15 * K.modPower() : 1)); e.pv++;
      e.yaw = Math.atan2(A.center.x - e.x, A.center.z - e.z); e.casting = 0;
      C.mobs.push(e); if (boss) C.boss = e;
    }
    for (const e of C.mobs) for (const u of alive(S)) X.aggro(e, u, u.botRole === 'guardian' ? 3000 : 1);
    const t = T();
    C.cd = { net: t + 5, sweep: t + 4, whip: t + 7, stomp: t + 8, cannon: t + 10, swap: t + 12, chain: t + 10, volley: t + 18, salute: t + 20, cleave: t + 6, wrath: t + 4, tide: t + 2 };
    C.tide = modOn(S, 'tide') ? { r: A.radius + 2 } : null;
    ev(S, { ev: 'stage', stage: i, mod: C.mod, boss: boss ? 1 : 0, ids: C.mobs.map((m) => m.id) });
    C.sendT = 0;
  }
  function strongestMod(S) { let best = null, bv = 0; for (const k of S.C.mods) { const v = S.C.dmgByMod[k] || 0; if (v > bv) { bv = v; best = k; } } return best || S.C.mods[0]; }
  function stageCleared(S) {
    const C = S.C, st = STAGES[C.stage], secs = Math.round(C.stageT);
    X.log('colo_wave', { room: S.room, stage: C.stage + 1, key: st.key, secs, mod: C.mod, party: C.n });
    Object.assign(C, { hz: [], pending: [], cast: null, volley: null, tide: null, barrage: null, phase: 'breather', breatherT: K.breather() });
    ev(S, { ev: 'wave', stage: C.stage, secs, next: C.stage >= 3 ? strongestMod(S) : null }); // each hero's client pays the wave reward
    C.sendT = 0;
  }
  function endRun(S, why) {
    const C = S.C; if (!C.active) return;
    const secs = Math.round(C.t), stage = C.stage;
    if (why !== 'kill') X.log('colo_wipe', { room: S.room, why, stage: stage + 1, secs, party: C.n, deaths: C.deaths.length });
    C.last = { why, secs, stage: stage + 1, deaths: [...C.deaths], party: [...C.part.values()].map((p) => ({ ...p, dmg: Math.round(p.dmg), heal: Math.round(p.heal), tank: Math.round(p.tank) })), mods: [...C.mods], copied: C.copied, bossMax: C.boss?.maxHp || 0 };
    C.active = false; C.phase = 'idle'; C.stage = -1;
    clearRun(S);
    for (const u of humans(S)) if (d2(u, A.startRing) < A.startRing.r) C.unarmed.add(u.id); // step out of the ring first
    if (why !== 'kill') ev(S, { ev: 'end', why, stage: stage + 1, secs });
    C.sendT = 0;
  }
  function bossKilled(S, e) {
    const C = S.C, secs = Math.round(C.t), wk = isoWeek(X.now()), ref = e.maxHp || 1;
    X.log('colo_kill', { room: S.room, secs, party: C.n, deaths: C.deaths.length, copied: C.copied });
    for (const u of humans(S)) {
      const P = C.part.get(u.id) || { dmg: 0, heal: 0, tank: 0 }, score = P.dmg + P.heal + P.tank, ok = score >= ref * 0.03;
      const chest = ok && u.f.coloWeek !== wk.key; if (chest) u.f.coloWeek = wk.key; // the session copy of the hero's weekly lockout
      X.send(u, { t: 'colo', ev: 'kill', ok: ok ? 1 : 0, chest: chest ? 1 : 0, pct: +(100 * score / ref).toFixed(1), dmg: Math.round(P.dmg), heal: Math.round(P.heal), tank: Math.round(P.tank), secs, deaths: C.deaths.length, copied: C.copied, week: wk.key });
    }
    endRun(S, 'kill');
  }

  // ---------- enemy AI (the game's mobAI / abilities) ----------
  const cdMul = (S) => (modOn(S, 'frenzy') ? 0.85 : 1) * (S.C.hard ? 0.7 : 1);
  const spdMul = (S) => (modOn(S, 'frenzy') ? 1 + 0.35 * K.modPower() : 1);
  const facing = (e, u) => Math.atan2(u.x - e.x, u.z - e.z);
  const act = (e, dur) => { e.ac = (e.ac + 1) & 255; e.casting = Math.max(e.casting || 0, T() + dur); e.seq++; };
  function targetOf(S, e) {
    const us = alive(S); let u = e.target ? us.find((x) => x.id === e.target) : null;
    if (!u) { let bt = -1; for (const [id, v] of e.threat) { const x = us.find((q) => q.id === id); if (x && v > bt) { bt = v; u = x; } } }
    if (!u) u = us.sort((a, b) => d2(a, e) - d2(b, e))[0] || null;
    if (u && e.target !== u.id) { e.target = u.id; e.seq++; }
    return u;
  }
  function moveTo(S, e, x, z, spd, dt, stop) {
    const dx = x - e.x, dz = z - e.z, L = Math.hypot(dx, dz); if (L <= stop) return false;
    const st = Math.min(L - stop, spd * dt), nx = e.x + dx / L * st, nz = e.z + dz / L * st;
    if (!X.walkable(S, nx, nz)) return false;
    e.x = nx; e.z = nz; e.yaw = Math.atan2(dx, dz); e.seq++; return true;
  }
  function mobAI(S, e, dt) {
    const C = S.C, t = T();
    let moving = false;
    if (e.dead || !C.active || C.phase !== 'fight') return setMoving(e, false);
    if (e.stun > t) { e.casting = 0; return setMoving(e, false); }
    if (e.casting > t) return setMoving(e, false);
    if (C.barrage && C.barrage.e === e) return setMoving(e, false);
    const u = targetOf(S, e); if (!u) return setMoving(e, false);
    if (abilities(S, e, u)) return setMoving(e, false);
    const d = d2(u, e), slow = X.deb(e, 'slow');
    const spd = e.st.speed * spdMul(S) * (e.enraged ? 1.3 : 1) * (1 - slow) * (C.hard && e === C.boss ? 1.25 : 1);
    if (d > e.st.range) { if (!(e.root > t)) moving = moveTo(S, e, u.x, u.z, spd, dt, e.st.range * 0.85); }
    else {
      const y = facing(e, u); if (Math.abs(y - e.yaw) > 0.01) { e.yaw = y; e.seq++; }
      e.atkT -= dt * spdMul(S) * (e.enraged ? 1.3 : 1) * (1 - slow * 0.5);
      if (e.atkT <= 0) {
        e.atkT = e.st.atkCd; e.ac = (e.ac + 1) & 255; e.seq++; const mult = AUTO[e.key][0];
        X.after(0.25, () => { if (!e.dead && C.active && !u.f.dead && d2(u, e) < e.st.range + 2) hitUnit(S, u, mult, e, { auto: true, by: e.def.name }); });
      }
    }
    setMoving(e, moving);
  }
  function setMoving(e, m) { if (e.moving !== m) { e.moving = m; e.seq++; } }
  const others = (S, e) => alive(S).filter((u) => u.id !== e.target);
  const pickU = (l) => (l.length ? pick(l) : null);
  function abilities(S, e, u) {
    const C = S.C, t = T();
    switch (e.key) {
      case 'colo_netcaster': if (t >= C.cd.net) { // Weighted Net: roots whoever it lands on
        C.cd.net = t + 9 * cdMul(S); const v = pickU(others(S, e).filter((x) => d2(x, e) < 22)) || u; e.yaw = facing(e, v); act(e, 1.0);
        tele(S, { kind: 'circle', x: v.x, z: v.z, r: 3.2 }, 1.5, 'Weighted Net', (hit) => hit.forEach((x) => hitUnit(S, x, 0.8, e, { sure: true, by: 'net', stun: 2.2 })), { src: e, icon: '🕸️', ab: 'net' });
        return true; } break;
      case 'colo_tridentier': if (t >= C.cd.sweep && d2(u, e) < 9) { // Trident Sweep: wide frontal cone, knocks back
        C.cd.sweep = t + 7 * cdMul(S); e.yaw = facing(e, u); act(e, 1.3);
        const s = { kind: 'cone', x: e.x, z: e.z, r: 8.5, arc: 1.8, yaw: e.yaw };
        tele(S, s, 1.3, 'Trident Sweep', (hit) => hit.forEach((x) => hitUnit(S, x, 1.35, e, { sure: true, knock: 4, from: { x: s.x, z: s.z }, by: 'trident' })), { src: e, icon: '🔱', ab: 'sweep' });
        return true; } break;
      case 'colo_orrun': if (t >= C.cd.whip) { // Whipcrack: every living beast pounces on a marked target
        const beasts = C.mobs.filter((b) => b.key === 'colo_beast' && !b.dead); C.cd.whip = t + 10 * cdMul(S); if (!beasts.length) break;
        act(e, 0.8); say(S, '🐆 Whipcrack! The sabrecats pounce — dodge the marks');
        beasts.forEach((b, i) => { const v = pickU(alive(S)) || u, s = { kind: 'circle', x: v.x + rand(-1, 1), z: v.z + rand(-1, 1), r: 3 };
          tele(S, s, 1.5, i ? null : 'Whipcrack', (hit) => { if (b.dead) return; if (X.walkable(S, s.x, s.z)) { b.x = s.x; b.z = s.z; b.seq++; } hit.forEach((x) => hitUnit(S, x, 1.0, b, { sure: true, by: 'pounce' })); }, { src: b, cast: i === 0, icon: '🐆', ab: 'pounce' }); });
        return true; } break;
      case 'colo_colossus': {
        if (t >= C.cd.stomp && d2(u, e) < 8) { C.cd.stomp = t + 12 * cdMul(S); act(e, 1.8);
          tele(S, { kind: 'circle', x: e.x, z: e.z, r: 7.5 }, 1.8, 'Seismic Stomp', (hit) => hit.forEach((x) => hitUnit(S, x, 1.4, e, { sure: true, knock: 6, from: { x: e.x, z: e.z }, by: 'stomp' })), { src: e, icon: '🦶', ab: 'stomp' });
          return true; }
        if (t >= C.cd.cannon) { startBarrage(S, e); return true; }
        break; }
      case 'colo_duelist_a': if (t >= C.cd.swap) { mirrorSwap(S); return true; } break;
      case 'colo_varok': return varok(S, e, u);
    }
    return false;
  }
  function startBarrage(S, e) { // Cannon Arcs: two beams of fire sweep around the Colossus
    const C = S.C; C.cd.cannon = T() + 22 * cdMul(S); act(e, 2.0);
    const dir = X.rnd() < 0.5 ? 1 : -1, speed = 0.55 * (modOn(S, 'frenzy') ? 1.2 : 1), dur = 7, arc = 0.62, r = 26, yaw0 = e.yaw;
    say(S, '🗿 Cannon Arcs! Two beams of fire sweep around the Colossus — keep moving with them');
    for (const off of [Math.PI / 2, -Math.PI / 2]) tele(S, { kind: 'cone', x: e.x, z: e.z, r, arc, yaw: yaw0 + off }, 2.0, off > 0 ? 'Cannon Arcs' : null, (hit) => hit.forEach((x) => hitUnit(S, x, 0.6, e, { sure: true, magic: true, by: 'cannon' })), { src: e, cast: off > 0, icon: '💥', ab: 'cannon' });
    C.pending.push({ at: T() + 2.0, run: () => {
      if (e.dead || !C.active) return;
      const B = C.barrage = { dir, speed, until: T() + dur, tickT: T() + 0.5, e };
      for (const off of [Math.PI / 2, -Math.PI / 2]) {
        const shape = { kind: 'cone', x: e.x, z: e.z, r, arc: arc + 0.5, yawFn: () => e.yaw + off + B.dir * 0.25 }; // the hazard leads the beam (dodgers step ahead)
        C.hz.push({ inside: (x, z) => { shape.x = e.x; shape.z = e.z; return shapeInside(shape)(x, z); }, shape, until: B.until });
        for (const u of X.units(S)) if (u.ws) X.send(u, { t: 'tel', m: e.id, colo: 1, shape: { kind: 'cone', x: +e.x.toFixed(2), z: +e.z.toFixed(2), r, arc, yaw: +(e.yaw + off).toFixed(3) }, spin: +(dir * speed).toFixed(3), follow: 1, x: +e.x.toFixed(2), z: +e.z.toFixed(2), r, dur, ab: 'cannon_arc', color: 0xff7a1a, nohit: 1 });
      }
      castBar(S, 'Cannon Arcs', dur, '💥', e.def.name);
    } });
  }
  function barrageTick(S, dt) {
    const C = S.C, B = C.barrage; if (!B) return; const e = B.e;
    if (e.dead || !C.active || T() >= B.until) { C.barrage = null; return; }
    e.yaw += B.dir * B.speed * dt; e.seq++;
    if (T() >= B.tickT) { B.tickT += 0.5;
      for (const off of [Math.PI / 2, -Math.PI / 2]) { const ins = shapeInside({ kind: 'cone', x: e.x, z: e.z, r: 26, arc: 0.62, yaw: e.yaw + off }); alive(S).filter((u) => ins(u.x, u.z)).forEach((u) => hitUnit(S, u, 0.42, e, { sure: true, magic: true, by: 'cannon' })); }
    }
  }
  function mirrorSwap(S) { // the duelists trade places in a flash, then both slash around themselves
    const C = S.C, a = C.mobs.find((m) => m.key === 'colo_duelist_a' && !m.dead), b = C.mobs.find((m) => m.key === 'colo_duelist_b' && !m.dead);
    C.cd.swap = T() + 13 * cdMul(S); if (!a || !b) return;
    const ax = a.x, az = a.z; a.x = b.x; a.z = b.z; b.x = ax; b.z = az; a.seq++; b.seq++;
    for (const m of [a, b]) { act(m, 1.3);
      tele(S, { kind: 'circle', x: m.x, z: m.z, r: 4.8 }, 1.4, m === a ? 'Mirror Swap' : null, (hit) => hit.forEach((x) => hitUnit(S, x, 1.15, m, { sure: true, by: 'mirror' })), { src: m, cast: m === a, icon: '🪞', color: m === a ? 0x3ad8ff : 0xff2a4a, ab: 'mirror' }); }
  }
  // ---------- Lanista Varok ----------
  function gainFavor(S, n) { const C = S.C, e = C.boss; if (!e || e.dead) return; C.favor = clamp(C.favor + (n > 0 ? 1 : -1), 0, K.favorMax()); e.favorMul = 1 + 0.06 * C.favor; C.sendT = 0; }
  function varok(S, e, u) {
    const C = S.C, t = T();
    if (C.favor >= 5 && t >= C.cd.salute) { // Salute to the Crowd: break his shield in time or he heals per stack
      C.cd.salute = t + 26; const sh = Math.round(e.maxHp * K.saluteShield() * (C.favor / 5));
      C.soak = { shield: sh, left: sh, until: t + 4.5, e }; act(e, 4.5);
      castBar(S, `Salute to the Crowd (break ${Math.round(sh / 1000)}k shield!)`, 4.5, '📣', e.def.name);
      say(S, `📣 Varok salutes the crowd! Burst his ${C.favor}-stack shield before he finishes — or he heals`);
      return true;
    }
    if (t >= C.cd.volley) { spearVolley(S, e); return true; }
    if (t >= C.cd.chain) { // Chain Pull: hooks the farthest champion and drags them to his feet
      const far = alive(S).filter((x) => inArena(x, 2)).sort((a, b) => d2(b, e) - d2(a, e))[0];
      C.cd.chain = t + 15 * cdMul(S); if (!far || d2(far, e) < 6) return false;
      e.yaw = facing(e, far); act(e, 1.6);
      tele(S, { kind: 'cone', x: e.x, z: e.z, r: d2(far, e) + 4, arc: 0.32, yaw: e.yaw }, 1.6, 'Chain Pull', (hit) => { let n = 0; hit.forEach((x) => { const px = e.x + Math.sin(e.yaw) * 3, pz = e.z + Math.cos(e.yaw) * 3; if (X.walkable(S, px, pz)) X.shove(x, px, pz); if (hitUnit(S, x, 1.0, e, { sure: true, by: 'chain', stun: 0.9 }) > 0) n++; }); gainFavor(S, n); }, { src: e, icon: '⛓️', ab: 'chain' });
      return true;
    }
    if (t >= C.cd.cleave && d2(u, e) < 7) { // Lanista's Verdict: heavy frontal cleave (tank hit)
      C.cd.cleave = t + 9 * cdMul(S); e.yaw = facing(e, u); act(e, 1.4);
      tele(S, { kind: 'cone', x: e.x, z: e.z, r: 7, arc: 1.4, yaw: e.yaw }, 1.4, "Lanista's Verdict", (hit) => { let n = 0; hit.forEach((x) => { if (hitUnit(S, x, 1.5, e, { sure: true, by: 'verdict' }) > 0) n++; }); gainFavor(S, n); }, { src: e, icon: '⚖️', tank: true, ab: 'verdict' });
      return true;
    }
    return false;
  }
  function spearVolley(S, e) { // arena-wide: everything outside the golden circles is skewered
    const C = S.C; C.cd.volley = T() + (C.hard ? 14 : 28) * (modOn(S, 'frenzy') ? 0.85 : 1);
    const a0 = rand(0, Math.PI * 2), safe = [];
    for (let i = 0; i < 3; i++) { const a = a0 + i * Math.PI * 2 / 3 + rand(-0.3, 0.3), r = rand(6, 13); safe.push({ x: A.center.x + Math.cos(a) * r, z: A.center.z + Math.sin(a) * r, r: 3.4 }); }
    C.volley = { safe, until: T() + 3.4 }; act(e, 1.5);
    say(S, '🏹 Spear Volley! Get into a golden circle');
    tele(S, { kind: 'circle', x: A.center.x, z: A.center.z, r: A.radius + 2, safe }, 3.4, 'Spear Volley', (hit) => { C.volley = null; let n = 0; hit.forEach((x) => { if (pctHit(S, x, K.volleyPct(), 'volley') > 0) n++; }); gainFavor(S, n); }, { src: e, icon: '🏹', color: 0xff3a1a, ab: 'volley' });
  }
  function saluteTick(S) {
    const C = S.C, Sk = C.soak; if (!Sk) return; const e = Sk.e;
    if (e.dead) { C.soak = null; return; }
    if (Sk.left <= 0) { // broken: booed off his pedestal
      C.soak = null; C.favor = 0; e.favorMul = 1; e.stun = T() + 4; e.casting = 0; C.cast = null; e.deb.brk = { pct: 0.25, until: T() + 8 }; e.seq++;
      say(S, '😤 The crowd boos Varok! Favor lost — he takes +25% damage'); C.sendT = 0; return;
    }
    if (T() >= Sk.until) { // finished: heals per stack, keeps the favor
      C.soak = null; const h = Math.round(e.maxHp * 0.015 * C.favor); e.hp = Math.min(e.maxHp, e.hp + h); e.seq++;
      say(S, `📣 The crowd roars for Varok — he heals ${(1.5 * C.favor).toFixed(1)}%`); C.sendT = 0;
    }
  }
  // ---------- modifiers (environment side) ----------
  const tideAt = (S, u) => { const r = S.C.tide?.r; if (r == null) return false; const d = d2(u, A.center); return d > r && d < A.radius + 2; };
  function modTick(S, dt) {
    const C = S.C, t = T();
    if (C.tide) { // Rising Tide: the water creeps inward every 8 s; standing in it hurts (6 % max HP/s)
      if (t >= C.cd.tide) { C.cd.tide = t + 8; C.tide.r = Math.max(K.tideMin(), C.tide.r - 1.6); C.sendT = 0; if (C.tide.r <= A.radius - 2 && !C.tide.warned) { C.tide.warned = 1; say(S, '🌊 The tide is rising — stay on the sand!'); } }
      C.tideTick = (C.tideTick || 0) - dt; if (C.tideTick <= 0) { C.tideTick = 0.5; for (const u of alive(S)) if (tideAt(S, u)) pctHit(S, u, K.tideDps() * 0.5 * K.modPower(), 'tide', 'tide'); }
    }
    if (modOn(S, 'wrath') && t >= C.cd.wrath) { // Crowd's Wrath: spears thrown from the stands
      C.cd.wrath = t + 5 * (modOn(S, 'frenzy') ? 0.85 : 1); const pts = alive(S).filter((u) => inArena(u)).slice(0, 3).map((u) => ({ x: u.x, z: u.z }));
      const a = rand(0, 6.28), r = rand(0, A.radius * 0.8); pts.push({ x: A.center.x + Math.cos(a) * r, z: A.center.z + Math.sin(a) * r });
      pts.forEach((p, i) => tele(S, { kind: 'circle', x: p.x, z: p.z, r: 2.6 }, 1.5, i === 0 ? "Crowd's Wrath" : null, (hit) => hit.forEach((u) => pctHit(S, u, 0.16 * K.modPower(), 'spear', 'wrath')), { cast: false, always: true, icon: '🗡️', color: 0xffa020, ab: 'wrath' }));
    }
  }
  function noMercyTick(S) { // No Mercy: 60 % of every HP gain is taken back; HP gains also count as healing for the 3 % share
    const C = S.C, k = 0.6 * K.modPower();
    for (const u of X.units(S)) {
      const F = u.f, prev = C.prevHp.get(u.id);
      if (C.active && C.phase === 'fight' && prev && !prev.dead && !F.dead && F.hp > prev.hp) {
        part(S, u).heal += F.hp - prev.hp;
        if (modOn(S, 'nomercy')) { const cut = (F.hp - prev.hp) * k; F.hp -= cut; credit(S, 'nomercy', cut * 0.35); X.push(u); }
      }
      C.prevHp.set(u.id, { hp: F.hp, dead: F.dead });
    }
    if (C.prevHp.size > 16) { const ids = new Set(X.units(S).map((u) => u.id)); for (const id of C.prevHp.keys()) if (!ids.has(id)) C.prevHp.delete(id); }
  }

  // ---------- hooks from mobs.js ----------
  function onDamage(S, M, A0, dmg) { // a hero's hit on a champion (before it lands): share, Glass Arena, salute shield, mirror wounds
    const C = S.C; if (!C?.active) return dmg;
    if (A0?.id) part(S, A0).dmg += dmg;
    if (modOn(S, 'glass')) dmg += dmg * 0.4 * K.modPower();
    if (C.soak && C.soak.e === M) C.soak.left -= dmg;
    if ((M.key === 'colo_duelist_a' || M.key === 'colo_duelist_b') && dmg > 0) {
      const tw = C.mobs.find((m) => m !== M && (m.key === 'colo_duelist_a' || m.key === 'colo_duelist_b') && !m.dead);
      if (tw) { const sh = dmg * K.share(); dmg -= sh; tw.hp -= sh; tw.seq++; if (tw.hp <= 0) X.killMob(tw); }
    }
    return dmg;
  }
  function onDeath(S, M) { // a champion fell (no normal kill credit: the gauntlet pays per wave / the chest)
    const C = S.C; if (!C) return;
    if (modOn(S, 'volatile') && M.colo !== 'boss') tele(S, { kind: 'circle', x: M.x, z: M.z, r: 5.5 }, 1.8, 'Volatile', (hit) => hit.forEach((u) => pctHit(S, u, 0.3 * K.modPower(), 'explosion', 'volatile')), { cast: false, always: true, color: 0xff6a00, ab: 'volatile' });
    if (M.key === 'colo_orrun') { const bs = C.mobs.filter((b) => b.key === 'colo_beast' && !b.dead); if (bs.length) { bs.forEach((b) => { b.enraged = true; b.seq++; }); say(S, '😡 Orrun falls — his beasts go berserk! (+50% damage, +30% speed)'); } }
    if (M.key === 'colo_beast' && !C.mobs.some((b) => b.key === 'colo_beast' && !b.dead)) { const o = C.mobs.find((m) => m.key === 'colo_orrun' && !m.dead); if (o) { o.deb.brk = { pct: 0.15, until: T() + 600 }; say(S, 'Orrun is alone — he fights recklessly (+15% damage taken)'); } }
    if (M === C.boss) { bossKilled(S, M); return; }
    if (C.active && C.phase === 'fight' && !foes(S).length) stageCleared(S);
  }
  function onPlayerDeath(S, u, by) { const C = S.C; if (C?.active) { C.deaths.push({ name: name(u), bot: u.isBot ? 1 : undefined, stage: C.stage, t: Math.round(C.t), by: u._by || by || '?' }); C.sendT = 0; } }

  // ---------- the instance tick ----------
  function tick(S, dt) {
    const C = S.C; if (!C) return;
    const t = T(), hs = humans(S);
    if (C.active && !hs.length) { // every hero gone: a reconnect grace (mpRunGraceSecs, 20 s) with the arena frozen, then the run is over
      C.orphanT = (C.orphanT || 0) + dt; if (C.orphanT > knob('mpRunGraceSecs', 20)) endRun(S, 'fled'); return;
    }
    C.orphanT = 0;
    runPending(S); noMercyTick(S);
    C.hz = C.hz.filter((h) => h.until > t);
    if (C.active) {
      C.t += dt;
      if (C.phase === 'breather') { C.breatherT -= dt; if (C.breatherT <= 0) spawnStage(S, C.stage + 1); }
      else if (C.phase === 'fight') {
        C.stageT += dt; modTick(S, dt); barrageTick(S, dt); saluteTick(S);
        if (C.cast) { C.cast.t += dt; if (C.cast.t >= C.cast.dur) C.cast = null; }
        for (const e of C.mobs) mobAI(S, e, dt);
        if (C.boss && !C.boss.dead && !C.hard) { const pct = C.boss.hp / C.boss.maxHp; if (C.stageT > K.enrageMin() * 60 || pct < 0.25) { C.hard = true; say(S, C.stageT > K.enrageMin() * 60 ? '☠️ The Lanista tires of games — he will end this now!' : '😡 Varok refuses to fall! +50% damage, faster volleys'); C.sendT = 0; } }
        const inA = alive(S).filter((u) => inArena(u, 3));
        if (!inA.length) { C.wipeT += dt; if (C.wipeT > 6) endRun(S, 'wipe'); } else C.wipeT = 0;
        if (C.active && C.phase === 'fight' && C.mobs.length && C.mobs.every((m) => m.dead)) stageCleared(S);
      }
    }
    // stepping into the start ring (idle) begins a run; step out first after a run ends
    for (const u of hs) { const inRing = d2(u, A.startRing) < A.startRing.r; if (!inRing) C.unarmed.delete(u.id); else if (!C.active && !C.unarmed.has(u.id) && !u.f.dead) { C.unarmed.add(u.id); start(S, u, 'ring'); break; } }
    C.sendT -= dt; if (C.sendT <= 0) { C.sendT = 0.5; broadcast(S); }
  }
  function state(S) {
    const C = S.C, t = T();
    return { a: C.active ? 1 : 0, st: C.stage, ph: C.phase, t: Math.round(C.t * 10) / 10, bt: +Math.max(0, C.breatherT).toFixed(1), mods: C.active ? C.mods : weeklyMods(X.now(), knob), mod: C.mod, cp: C.copied, nx: C.active && C.phase === 'breather' && C.stage >= 3 ? strongestMod(S) : null,
      fv: C.favor, hd: C.hard ? 1 : 0, n: C.n, dn: C.deaths.length, td: C.tide ? +C.tide.r.toFixed(1) : null, wk: isoWeek(X.now()).key,
      c: C.cast ? { n: C.cast.name, d: C.cast.dur, l: +Math.max(0, C.cast.dur - C.cast.t).toFixed(1), i: C.cast.icon } : null,
      v: C.volley ? { s: C.volley.safe.map((q) => [+q.x.toFixed(2), +q.z.toFixed(2), q.r]), l: +Math.max(0, C.volley.until - t).toFixed(1) } : null,
      sk: C.soak ? { l: Math.max(0, Math.round(C.soak.left)), s: C.soak.shield } : null,
      ids: C.mobs.map((m) => m.id), b: C.boss?.id || 0 };
  }
  function broadcast(S) { const s = state(S), sig = JSON.stringify(s); if (sig === S.C.sig && S.C.quiet > 0) { S.C.quiet--; return; } S.C.sig = sig; S.C.quiet = 4; ev(S, { s }); }
  // admin / tests
  const summary = (S) => S.C && { active: S.C.active, stage: S.C.stage, phase: S.C.phase, mod: S.C.mod, copied: S.C.copied, favor: S.C.favor, hard: S.C.hard, n: S.C.n, t: Math.round(S.C.t), mods: S.C.active ? S.C.mods : weeklyMods(X.now(), knob), dmgByMod: Object.fromEntries(Object.entries(S.C.dmgByMod).map(([k, v]) => [k, Math.round(v)])), enemies: S.C.mobs.map((m) => ({ id: m.id, key: m.key, hp: Math.round(m.hp), maxHp: m.maxHp, dead: !!m.dead })), deaths: S.C.deaths.length, runs: S.C.runs, last: S.C.last || null, tide: S.C.tide?.r ?? null };
  const skip = (S) => { if (S.C?.active && S.C.phase === 'breather') S.C.breatherT = 0; };
  return { setup, tick, start, endRun, onDamage, onDeath, onPlayerDeath, state, summary, skip, tideAt, K, ARENA: A };
}
