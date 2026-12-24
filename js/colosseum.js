// Embervale Online — raid 2 "The Sunken Colosseum" (Lv60 gauntlet raid). Owner: raid engineer.
// A half-flooded ancient arena reached from Solspire: 4 champion waves (20 s breather between them), then Lanista Varok.
// Every ISO week rolls 4 modifiers (one per wave, same for every player); Varok copies the one that hurt the party most.
// Weekly lockout on the final chest; wave kills always pay a little. Currency: Arena Marks. Vendor: the Arena Steward.
// game.js hooks (all marked `// COLO HOOK`): import, COLO.init(internals) after RAID.init, COLO.ai(e) before RAID.ai in updateEnemy,
// COLO.tick(dt) after RAID.tick, COLO.openNpc(id) before RAID.openNpc, COLO.onKill(e) in killEnemy, COLO.onHit(e, dmg, o) in hurtEnemy.
// Shared with raid.js: companions.js (hazards, threat, hiring incl. the legend Bane), the hero bot pattern, decal style.
import * as THREE from 'three';
import * as D from './data.js';
import { state as G, genItem, genAccessory, rand, pick, clamp, mobAim, mobEva } from './items.js';
import * as C from './companions.js';

import * as CD from './colo_data.js';
export * from './colo_data.js';
const { ZONE, BOSS_LVL, MOB_LVL, MODS, MOD_KEYS, STAGES, SIG, SIG_ALT, SHIELDS, MOUNT, TITLE, VENDOR, isoWeek, BASE_HP, AUTO } = CD;
const REGALIA = CD.REGALIA;
let forcedMods = null;
export function weeklyMods(t = Date.now()) { return forcedMods ? forcedMods.slice() : CD.weeklyMods(t, C.knob); }

// =====================================================================================================
// RUNTIME
// =====================================================================================================
let I = null;
const now = () => performance.now() / 1000;
const GT = () => C.gameTime();
const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const knob = (k, def) => C.knob(k, def);
export const K = { // live-tunable (game_knobs), defaults = shipped tuning; admin.html lists them (colo* prefix)
  hpMult: () => knob('coloHpMult', 1), bossHp: () => knob('coloBossHp', 950000), perMember: () => knob('coloHpPerMember', 0.25),
  baseRaw: () => knob('coloBaseRaw', 7000), dmgMult: () => knob('coloDmgMult', 1), defMult: () => knob('coloDefMult', 1),
  breather: () => knob('coloBreatherSec', 20), enrageMin: () => knob('coloEnrageMin', 7), volleyPct: () => knob('coloVolleyPct', 0.5),
  share: () => knob('coloMirrorShare', 0.5), modPower: () => knob('coloModPower', 1), tideDps: () => knob('coloTideDps', 0.06), tideMin: () => knob('coloTideMin', 13),
  lootMult: () => knob('coloLootMult', 1), saluteShield: () => knob('coloSaluteShield', 0.012), mountPct: () => knob('coloMountPct', 0.01), favorMax: () => knob('coloFavorMax', 10),
};

const S = { active: false, stage: -1, phase: 'idle', t: 0, stageT: 0, breatherT: 0, mobs: [], mods: [], mod: null, copied: null, dmgByMod: {}, part: new Map(), deaths: [], n: 1, cast: null, pending: [], decals: new Set(), cd: {}, favor: 0, tide: null, soak: null, volley: null, startT: 0, wipeT: 0, ringArmed: true, lastDeathT: -99, stageDmg: [] };
const part = (u) => { let P = S.part.get(u); if (!P) { P = { name: u === G.p ? G.s?.name : u.name, role: u.role || 'hero', dmg: 0, heal: 0, tank: 0 }; S.part.set(u, P); } return P; };
const arena = () => I?.world()?.colo || { center: { x: 0, z: -10 }, radius: 28, sandR: 21, gate: { x: 0, z: 18 }, gates: [{ x: 0, z: -35 }, { x: 25, z: -10 }, { x: -25, z: -10 }], startRing: { x: 0, z: 12, r: 2.6 } };
const aliveUnits = () => C.units().filter((u) => C.alive(u));
const inArena = (u, pad = 0) => { const A = arena(); return d2(u.pos, A.center) < A.radius + pad; };
const foes = () => S.mobs.filter((e) => e && !e.dead && G.ents.includes(e));
const modOn = (k) => S.mod === k;
const inZone = () => G.s?.zone === ZONE;

export function init(int) {
  I = int;
  const load0 = G.loadZone;
  G.loadZone = (key, at) => { const prev = G.s?.zone; if (prev === ZONE && key !== ZONE && S.srv) srvReset(); else if (prev === ZONE && key !== ZONE && S.active) endRun('fled'); const r = load0(key, at); try { onZone(key, prev); } catch (e) { console.error('colo onZone', e); } return r; };
  const resp0 = G.respawn;
  G.respawn = () => {
    if (inZone()) { // back to the antechamber; the run goes on while a companion still stands
      document.getElementById('death')?.classList.add('hidden');
      const p = G.p; p.dead = false; G.buffs = []; p.hp = Math.round(p.maxHp * 0.6); p.mp = Math.round(p.maxMp * 0.6); p.stun = 0;
      const [x, z] = D.ZONES[ZONE].spawn; p.pos.set(x, I.groundY(x, z), z); G.mpRespawn?.(); return; // MP HOOK: the live gauntlet revives the hero on the server too
    }
    return resp0();
  };
  const mount0 = G.bestMount;
  G.bestMount = () => (G.s?.colo?.mounts?.includes(MOUNT.key) && G.s.colo.useMount !== false ? { lvl: 1, kind: MOUNT.kind, name: MOUNT.name, spd: MOUNT.spd, colo: true } : mount0());
  const pd = C.extra.onDamage, ph = C.extra.onHeal, pdie = C.extra.onDeath;
  C.extra.onDamage = (c, e, done) => { pd?.(c, e, done); if (e.colo) part(c).dmg += done; };
  C.extra.onHeal = (from, h) => { ph?.(from, h); if (S.active) { part(from).heal += h; for (const e of foes()) C.addThreat(e, from, h * 0.3); } };
  C.extra.onDeath = (c, src) => { pdie?.(c, src); if (S.active) { S.deaths.push({ name: c.name, role: c.role, stage: S.stage, t: Math.round(S.t), by: c._by || '?' }); S.lastDeathT = GT(); } };
  G.colo = API;
}

function onZone(key) {
  if (key !== ZONE) { if (S.srv) srvReset(); else if (S.active) endRun('fled'); return; }
  C.extra.inRaid = true;
  C.extra.safeAt = (x, z) => !(I.world()?.tideAt?.(x, z));
  C.extra.priority = coloPriority; C.extra.posHint = coloPosHint;
  S.decals.clear(); S.pending = []; S.mobs = []; C.hazards.length = 0;
  I.world()?.setStartRing?.(true); I.world()?.setCrowd?.(0.2);
  G.after?.(2.2, () => { if (inZone() && !S.active) G.toast(`🏛️ <b>The Sunken Colosseum</b><br><span style="font-size:13px">This week: ${weeklyMods().map((k) => MODS[k].icon + ' ' + MODS[k].name).join(' · ')}</span>`, true); });
}

// ---------- telegraphs (same readable style as raid.js: bright edge + filling core, ≥ 1.2 s) ----------
let decalN = 0;
function decal(kind, o) {
  const g = new THREE.Group(), col = o.color || 0xff2a1a, r = o.r;
  const mk = (geo, op) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.renderOrder = 3; return m; };
  let edge, fill, base; const extra = [];
  if (kind === 'cone') {
    const a0 = -Math.PI / 2 - o.arc / 2;
    base = mk(new THREE.CircleGeometry(r, 32, a0, o.arc), 0.16); fill = mk(new THREE.CircleGeometry(r, 32, a0, o.arc), 0.38);
    edge = mk(new THREE.RingGeometry(r - 0.35, r, 32, 1, a0, o.arc), 0.95);
    g.rotation.y = o.yaw;
  } else {
    base = mk(new THREE.CircleGeometry(r, 48), 0.16); fill = mk(new THREE.CircleGeometry(r, 48), 0.38); edge = mk(new THREE.RingGeometry(Math.max(0.1, r - 0.3), r, 64), 0.95);
  }
  g.add(base, fill, edge); fill.scale.setScalar(0.01);
  for (const s of o.safe || []) { // safe spots (spear volley): golden discs drawn on top
    const sm = new THREE.Mesh(new THREE.CircleGeometry(s.r, 32), new THREE.MeshBasicMaterial({ color: 0xffd84a, transparent: true, opacity: 0.55, depthWrite: false })); sm.rotation.x = -Math.PI / 2; sm.position.set(s.x - o.x, 0.03, s.z - o.z); sm.renderOrder = 4;
    const se = new THREE.Mesh(new THREE.RingGeometry(s.r - 0.25, s.r, 40), new THREE.MeshBasicMaterial({ color: 0xfff2a0, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide })); se.rotation.x = -Math.PI / 2; se.position.copy(sm.position); se.renderOrder = 5;
    g.add(sm, se); extra.push(sm, se);
  }
  g.position.set(o.x, (o.y ?? I.groundY(o.x, o.z)) + 0.14, o.z);
  const D0 = { g, t: 0, dur: o.dur, dead: false, follow: o.follow, yawFn: o.yawFn, kill() { this.dead = true; } };
  I.addFx(g, (f, dt) => {
    D0.t += dt; if (D0.follow && C.alive(D0.follow)) { g.position.x = D0.follow.pos.x; g.position.z = D0.follow.pos.z; }
    if (D0.yawFn) g.rotation.y = D0.yawFn();
    const k = Math.min(1, D0.t / D0.dur); fill.scale.setScalar(0.05 + 0.95 * k);
    edge.material.opacity = 0.65 + 0.35 * Math.sin(D0.t * (k > 0.7 ? 22 : 10)) ** 2;
    if (D0.dead || D0.t >= D0.dur + 0.05) { S.decals.delete(D0); [base, fill, edge, ...extra].forEach((m) => { m.geometry.dispose(); m.material.dispose(); }); return false; }
    return true;
  });
  S.decals.add(D0); return D0;
}
const angD = (a, b) => Math.abs(((a - b + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
const shapeInside = (s) => (x, z) => {
  const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
  if (s.kind === 'circle') { if (d >= s.r + 0.4) return false; return !(s.safe || []).some((q) => Math.hypot(x - q.x, z - q.z) < q.r - 0.3); }
  const yaw = s.yawFn ? s.yawFn() : s.yaw;
  return d < s.r + 0.4 && (d < 1.6 || angD(Math.atan2(dx, dz), yaw) < s.arc / 2 + 0.08);
};
// telegraphed hit: decal + hazard (companions/bot dodge it) -> after dur, fn(unitsInside). src must still be alive for it to land.
function telegraph(shape, dur, name, fn, o = {}) {
  dur = Math.max(1.2, dur);
  const id = 'ch' + ++decalN, inside = shapeInside(shape);
  const h = { id, kind: shape.kind, inside: (x, z) => inside(x, z), until: GT() + dur, tank: !!o.tank, target: o.target || null, shape, colo: true };
  if (o.follow) h.inside = (x, z) => { shape.x = o.follow.pos.x; shape.z = o.follow.pos.z; return inside(x, z); };
  C.hazards.push(h);
  const dc = decal(shape.kind, { ...shape, dur, color: o.color, follow: o.follow });
  S.pending.push({ at: GT() + dur, run: () => { dc.kill(); if (!S.active || (o.src && o.src.dead && !o.always)) return; if (o.follow) { shape.x = o.follow.pos.x; shape.z = o.follow.pos.z; } const hit = aliveUnits().filter((u) => inside(u.pos.x, u.pos.z)); fn(hit); } });
  if (o.cast !== false && name) S.cast = { name, t: 0, dur, icon: o.icon || '⚔️', by: o.src?.name || '' };
  return h;
}
function runPending() {
  if (!S.pending.length) return; const t = GT();
  for (let i = S.pending.length - 1; i >= 0; i--) if (S.pending[i].at <= t) { const p = S.pending.splice(i, 1)[0]; try { p.run(); } catch (err) { console.error('colo pending', err); } }
}

// ---------- damage to the party ----------
const credit = (mod, amt) => { if (mod && amt > 0) S.dmgByMod[mod] = (S.dmgByMod[mod] || 0) + amt; };
function hitUnit(u, mult, src, o = {}) { // armored/resisted hit from an arena enemy (o: sure, magic, by, knock, from, stun, auto)
  if (!C.alive(u) || !S.active) return 0;
  u._by = o.by || src?.name || 'arena';
  const glass = modOn('glass') ? 1 + 0.4 * K.modPower() : 1, favor = src?.favorMul || 1, enr = src?.enraged ? 1.5 : 1, hard = src?.colo === 'boss' && S.hard ? 1.5 : 1;
  const raw = K.baseRaw() * mult * K.dmgMult() * glass * favor * enr * hard * (1 - G.debuffVal(src, 'weaken'));
  let done = 0;
  if (u === G.p) { const hp0 = G.p.hp; I.hurtPlayer(raw, src, { sure: !!o.sure, magic: !!o.magic }); done = Math.max(0, hp0 - Math.max(0, G.p.hp)); }
  else done = C.hurtComp(u, raw, src, { sure: !!o.sure });
  part(u).tank += done;
  if (glass > 1) credit('glass', done * (glass - 1) / glass);
  if (o.auto && modOn('frenzy')) credit('frenzy', done * 0.35 / 1.35);
  if (modOn('blood') && src && !src.dead && done > 0) { const h = Math.min(src.maxHp - src.hp, done * 0.2 * K.modPower()); if (h > 0) { src.hp += h; credit('blood', h); } }
  if (o.stun && C.alive(u)) { if (u === G.p) G.p.stun = Math.max(G.p.stun, o.stun); else u.stun = Math.max(u.stun || 0, o.stun); if (o.stunLabel) I.floater(u.pos, o.stunLabel, 'miss', 3.0); }
  if (o.knock && C.alive(u)) knock(u, o.from || src.pos, o.knock);
  return done;
}
function pctHit(u, pct, label, by, mod) { // %-max-HP true damage (hazards: tide, spears, explosions, the volley)
  if (!C.alive(u) || !S.active) return 0;
  const glass = modOn('glass') ? 1 + 0.4 * K.modPower() : 1;
  u._by = by || label || 'arena'; const d = C.trueDamage(u, u.maxHp * pct * glass, S.boss || { name: 'the arena', lvl: BOSS_LVL }, label); part(u).tank += d;
  if (mod) credit(mod, d / glass); if (glass > 1) credit('glass', d * (glass - 1) / glass);
  return d;
}
function knock(u, from, dist) {
  const dx = u.pos.x - from.x, dz = u.pos.z - from.z, L = Math.hypot(dx, dz) || 1, W = I.world();
  for (let k = dist; k > 0.5; k -= 0.5) { const nx = u.pos.x + dx / L * k, nz = u.pos.z + dz / L * k; if (W.walkable(nx, nz)) { u.pos.x = nx; u.pos.z = nz; break; } }
  if (u === G.p) G.p.stun = Math.max(G.p.stun, 0.4); else u.stun = 0.4;
}

// ---------- run flow ----------
const ensure = () => (G.s.colo ||= { marks: 0, clears: 0, runs: 0, best: null, chestWeek: null, titles: [], mounts: [], first: null, waves: 0 });
export function chestReady(t = Date.now()) { return ensure().chestWeek !== isoWeek(t).key; }
function startRun(why = 'steward') {
  if (S.active) return { ok: false, reason: 'The gauntlet is already running' };
  if (srvMode()) { if (!inZone()) return { ok: false, reason: 'Enter the Sunken Colosseum first' }; if (G.p.dead) return { ok: false, reason: 'You are dead' }; G.mpColoStart?.(); return { ok: true, srv: true }; } // MP HOOK: the party's live gauntlet
  if (!inZone()) return { ok: false, reason: 'Enter the Sunken Colosseum first' };
  if (G.p.dead) return { ok: false, reason: 'You are dead' };
  clearRun();
  const X = ensure(); X.runs++;
  S.active = true; S.stage = -1; S.phase = 'breather'; S.breatherT = Math.min(6, K.breather()); S.t = 0; S.startT = Date.now();
  S.mods = weeklyMods(); S.dmgByMod = {}; S.copied = null; S.deaths = []; S.part = new Map(); S.lastDeathT = -99; S.stageDmg = [];
  S.n = aliveUnits().length; aliveUnits().forEach((u) => part(u));
  I.world()?.setStartRing?.(false); I.world()?.setCrowd?.(0.6);
  const A = arena(); if (!inArena(G.p, 2)) { const s = A.startRing; G.p.pos.set(s.x, I.groundY(s.x, s.z), s.z); }
  I.track?.('colo_start', { lvl: G.s.level, gs: G.gearScore?.(), party: S.n, cls: G.s.cls, mods: S.mods.join(','), week: isoWeek().key, how: why });
  G.toast(`🏛️ <b>The gauntlet begins!</b><br><span style="font-size:14px">Four champions, then the Lanista. The gates open…</span>`, true);
  return { ok: true };
}
function clearRun() {
  S.mobs.forEach(removeEnt); S.mobs = []; S.boss = null;
  C.hazards.length = 0; S.decals.forEach((d) => d.kill()); S.decals.clear(); S.pending = [];
  S.cast = null; S.volley = null; S.favor = 0; S.hard = false; S.mod = null; S.tide = null; S.wrathT = 0; S.wipeT = 0;
  I.world()?.setTide?.(null); I.world()?.setCrowd?.(0.2);
}
function removeEnt(e) { if (!e) return; I.scene.remove(e.mesh); G.ents = G.ents.filter((x) => x !== e); G.pick = G.pick.filter((p) => p.userData.ent !== e); }
function hpFor(key) { const base = key === 'colo_varok' ? K.bossHp() : BASE_HP[key] || 100000; return Math.round(base * K.hpMult() * (1 + K.perMember() * Math.max(0, S.n - 1))); }
function spawnStage(i) {
  const st = STAGES[i], A = arena(), boss = st.key === 'boss';
  S.stage = i; S.phase = 'fight'; S.stageT = 0; S.cast = null; S.cd = {}; S.wipeT = 0;
  S.mod = boss ? strongestMod() : S.mods[i]; if (boss) S.copied = S.mod;
  S.mobs.forEach(removeEnt); S.mobs = [];
  for (const [key, gi] of st.spawn) {
    const g0 = A.gates[gi] || A.gates[0], jx = (S.mobs.length % 3 - 1) * 2.2;
    const lvl = boss ? BOSS_LVL : MOB_LVL, e = I.spawnMob(key, lvl, { x: g0.x + jx, z: g0.z, r: 0.5 }, { respawn: 1e9 });
    e.colo = boss ? 'boss' : st.key; e.summoned = true; e.leash = 999; e.target = 'player'; e.raidEngaged = true; e.returning = false; e.aggroPt = null;
    const [, cd, range, spd] = AUTO[key];
    e.st.def = Math.round((boss ? 420 : 300) * K.defMult() * (modOn('iron') ? 1 + 0.6 * K.modPower() : 1));
    e.st.eva = Math.round(mobEva(lvl) * (boss ? 1.1 : 1)); e.st.aim = Math.round(mobAim(lvl) * (boss ? 1.15 : 1.05));
    e.st.range = range; e.st.speed = spd; e.st.atkCd = cd; e.atkT = cd * rand(0.6, 1.2);
    e.maxHp = e.hp = e.st.maxHp = Math.round(hpFor(key) * (modOn('iron') ? 1 - 0.15 * K.modPower() : 1));
    e.yaw = Math.atan2(A.center.x - e.pos.x, A.center.z - e.pos.z); e.mesh.rotation.y = e.yaw;
    I.burst(e.pos, boss ? 0xffd84a : 0x7ae8ff, 24, 6); S.mobs.push(e); if (boss) S.boss = e;
  }
  const pl = aliveUnits(); for (const e of S.mobs) { pl.forEach((u) => C.addThreat(e, u, 1)); C.comps().filter((c) => c.role === 'guardian' && !c.dead).forEach((c) => C.addThreat(e, c, 3000)); }
  S.cd = { net: GT() + 5, sweep: GT() + 4, whip: GT() + 7, stomp: GT() + 8, cannon: GT() + 10, swap: GT() + 12, chain: GT() + 10, volley: GT() + 18, salute: GT() + 20, cleave: GT() + 6, wrath: GT() + 4, tide: GT() + 2 };
  if (modOn('tide')) { S.tide = { r: A.radius + 2 }; I.world()?.setTide?.(S.tide.r, true); } else I.world()?.setTide?.(null);
  I.world()?.setCrowd?.(boss ? 0.9 : 0.6);
  const m = MODS[S.mod];
  G.toast(`${st.icon} <b>${boss ? 'Final' : `Wave ${i + 1}/4`}: ${st.name}</b><br><span style="font-size:14px">${m ? `${m.icon} ${m.name} — ${m.desc}${boss ? ' (copied: it hurt you most)' : ''}` : ''}</span>`, true);
}
function strongestMod() { // the week's modifier that dealt/caused the most damage to the party in waves 1-4; falls back to the first
  let best = null, bv = 0; for (const k of S.mods) { const v = S.dmgByMod[k] || 0; if (v > bv) { bv = v; best = k; } }
  return best || S.mods[0];
}
function stageCleared() {
  const st = STAGES[S.stage], secs = Math.round(S.stageT);
  I.track?.('colo_wave', { stage: S.stage + 1, key: st.key, secs, mod: S.mod, party: S.n, deaths: S.deaths.filter((d) => d.stage === S.stage).length, lvl: G.s.level });
  S.stageDmg.push({ stage: S.stage + 1, secs, mod: S.mod, modDmg: Math.round(S.dmgByMod[S.mod] || 0) });
  C.hazards.length = 0; S.decals.forEach((d) => d.kill()); S.pending = []; S.cast = null; S.volley = null;
  I.world()?.setTide?.(null); S.tide = null;
  if (S.stage >= 3) { S.phase = 'breather'; S.breatherT = K.breather(); waveLoot(); G.toast(`🏆 <b>Wave ${S.stage + 1} cleared!</b><br><span style="font-size:14px">The Lanista descends in ${Math.round(K.breather())} s — he copies <b>${MODS[strongestMod()].icon} ${MODS[strongestMod()].name}</b></span>`, true); return; }
  S.phase = 'breather'; S.breatherT = K.breather(); waveLoot();
  G.toast(`🏆 <b>Wave ${S.stage + 1} cleared!</b><br><span style="font-size:14px">Next: ${STAGES[S.stage + 1].name} in ${Math.round(K.breather())} s</span>`, true);
}
function endRun(why) {
  if (!S.active) return;
  const secs = Math.round(S.t), stage = S.stage;
  if (why !== 'kill') I.track?.('colo_wipe', { why, stage: stage + 1, secs, lvl: G.s?.level, party: S.n, deaths: S.deaths.length, mods: S.mods.join(','), copied: S.copied });
  S.last = { why, secs, stage: stage + 1, deaths: [...S.deaths], party: [...S.part.values()].map((p) => ({ ...p })), mods: [...S.mods], copied: S.copied, dmgByMod: { ...S.dmgByMod }, stages: [...S.stageDmg], bossMax: S.boss?.maxHp || 0 };
  S.active = false; S.phase = 'idle'; S.stage = -1;
  clearRun(); S.ringArmed = false;
  if (inZone()) I.world()?.setStartRing?.(true);
  if (why === 'wipe') G.toast('🌊 <b>The crowd jeers…</b> The gauntlet is lost. Regroup in the antechamber and try again.', true);
  if (why === 'fled') G.toast('You fled the arena. The gauntlet is over.');
  if (C.comps().length && why !== 'reset') G.after(why === 'kill' ? 8 : 3, () => !S.active && C.dismissAll(why === 'kill' ? 'what a show! My contract is fulfilled.' : 'contract done — hire us again for another run.'));
}

// ---------- enemy AI ----------
function act(e, dur) { e.anim.atk = 0.001; e.anim.rate = 1 / Math.max(0.4, dur); }
const facing = (e, u) => Math.atan2(u.pos.x - e.pos.x, u.pos.z - e.pos.z);
function targetOf(e) { let u = C.topThreat(e); if (!u || !C.alive(u)) u = aliveUnits().sort((a, b) => d2(a.pos, e.pos) - d2(b.pos, e.pos))[0] || null; return u; }
function moveTo(e, x, z, spd, dt, stop) {
  const dx = x - e.pos.x, dz = z - e.pos.z, L = Math.hypot(dx, dz); if (L <= stop) return false;
  const st = Math.min(L - stop, spd * dt); let nx = e.pos.x + dx / L * st, nz = e.pos.z + dz / L * st;
  if (!I.world().walkable(nx, nz)) return false;
  e.pos.x = nx; e.pos.z = nz; e.yaw = Math.atan2(dx, dz); e.pos.y = I.groundY(e.pos.x, e.pos.z); return true;
}
const spdMul = () => (modOn('frenzy') ? 1 + 0.35 * K.modPower() : 1);
const cdMul = () => (modOn('frenzy') ? 0.85 : 1) * (S.hard ? 0.7 : 1);
function mobAI(e, dt, t) {
  const MON = I.MON, anim = (o) => MON.animateMonster?.(e.mesh, { t: t + e.anim.t, moving: false, atk: e.anim.atk, hit: e.hitT ? Math.max(0, 1 - (now() - e.hitT) / 0.3) : 0, dead: e.dead, deadT: e.deadT, ...o });
  if (e.dead) { e.deadT += dt; anim({}); if (e.deadT > 2.5 && e !== S.boss) e.mesh.visible = false; return; }
  if (e.anim.atk > 0) { e.anim.atk += dt * (e.anim.rate || 2.5); if (e.anim.atk >= 1) { e.anim.atk = 0; e.anim.rate = 0; } }
  e.returning = false; e.target = 'player'; e.raidEngaged = true;
  I.tickDebuffs(e); if (e.dead) return;
  if (!S.active || S.phase !== 'fight') { anim({}); return; }
  if (e.stun > 0) { e.stun -= dt; if (e.casting) e.casting = 0; anim({}); return; }
  if (e.root > 0) e.root -= dt;
  if (e.casting > 0) { e.casting -= dt; anim({}); face(e, dt); return; }
  const u = targetOf(e); if (!u) { anim({}); return; }
  if (abilities(e, u)) { anim({}); face(e, dt); return; }
  const d = d2(u.pos, e.pos), slow = G.debuffVal(e, 'slow');
  let moving = false;
  const spd = e.st.speed * spdMul() * (e.enraged ? 1.3 : 1) * (1 - slow) * (S.hard && e === S.boss ? 1.25 : 1);
  if (d > e.st.range) { if (!(e.root > 0)) moving = moveTo(e, u.pos.x, u.pos.z, spd, dt, e.st.range * 0.85); }
  else {
    e.yawT = facing(e, u);
    e.atkT -= dt * spdMul() * (e.enraged ? 1.3 : 1) * (1 - slow * 0.5);
    if (e.atkT <= 0) {
      e.atkT = e.st.atkCd; act(e, 0.6); const mult = AUTO[e.key][0];
      I.after(0.25, () => { if (!e.dead && S.active && C.alive(u) && d2(u.pos, e.pos) < e.st.range + 2) { hitUnit(u, mult, e, { auto: true, by: e.name }); if (e.key === 'colo_varok') I.slash(e.pos, e.yaw, 0xffd84a, 3); } });
    }
  }
  face(e, dt);
  if (e.key === 'colo_colossus' && S.barrage) { const P = e.mesh.userData.parts; if (P?.cannonL) { P.cannonL.rotation.y = Math.PI / 2; P.cannonR.rotation.y = -Math.PI / 2; } }
  e.mesh.visible = true;
  anim({ moving, speed: moving ? spd : 0 });
}
function face(e, dt) {
  if (e.yawT != null && !S.barrage) { let dy = e.yawT - e.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2; e.yaw += clamp(dy, -3 * dt, 3 * dt); }
  e.mesh.rotation.y = e.yaw; e.pos.y = I.groundY(e.pos.x, e.pos.z);
}
const others = (e) => aliveUnits().filter((u) => u !== C.topThreat(e));
const pickU = (list) => (list.length ? pick(list) : null);
// per-champion abilities; return true when a cast started this frame
function abilities(e, u) {
  const T = GT(), A = arena();
  switch (e.key) {
    case 'colo_netcaster': if (T >= S.cd.net) { // Weighted Net: roots whoever it lands on
      S.cd.net = T + 9 * cdMul(); const v = pickU(others(e).filter((x) => d2(x.pos, e.pos) < 22)) || u; e.yawT = facing(e, v); act(e, 1.4); e.casting = 1.0;
      const s = { kind: 'circle', x: v.pos.x, z: v.pos.z, r: 3.2 };
      telegraph(s, 1.5, 'Weighted Net', (hit) => { hit.forEach((x) => hitUnit(x, 0.8, e, { sure: true, by: 'net', stun: 2.2, stunLabel: 'Netted!' })); I.ring({ x: s.x, y: 0, z: s.z }, 3.2, 0xd8c8a0, 0.6, 1); }, { src: e, icon: '🕸️' });
      return true; } break;
    case 'colo_tridentier': if (T >= S.cd.sweep && d2(u.pos, e.pos) < 9) { // Trident Sweep: wide frontal cone, knocks back
      S.cd.sweep = T + 7 * cdMul(); e.yaw = e.yawT = facing(e, u); act(e, 1.6); e.casting = 1.3;
      const s = { kind: 'cone', x: e.pos.x, z: e.pos.z, r: 8.5, arc: 1.8, yaw: e.yaw };
      telegraph(s, 1.3, 'Trident Sweep', (hit) => { hit.forEach((x) => hitUnit(x, 1.35, e, { sure: true, knock: 4, from: e.pos, by: 'trident' })); for (let i = 1; i <= 4; i++) I.burst({ x: s.x + Math.sin(s.yaw) * i * 2, y: 0, z: s.z + Math.cos(s.yaw) * i * 2 }, 0x7ae8ff, 6, 4, 0.8); }, { src: e, icon: '🔱' });
      return true; } break;
    case 'colo_orrun': if (T >= S.cd.whip) { // Whipcrack: every living beast pounces on a marked target
      const beasts = S.mobs.filter((b) => b.key === 'colo_beast' && !b.dead); S.cd.whip = T + 10 * cdMul(); if (!beasts.length) break;
      act(e, 1.2); e.casting = 0.8; G.toast('🐆 <b>Whipcrack!</b> The sabrecats pounce — dodge the marks');
      beasts.forEach((b, i) => { const v = pickU(aliveUnits()) || u, s = { kind: 'circle', x: v.pos.x + rand(-1, 1), z: v.pos.z + rand(-1, 1), r: 3 };
        telegraph(s, 1.5, i ? null : 'Whipcrack', (hit) => { if (b.dead) return; b.pos.x = s.x; b.pos.z = s.z; I.burst({ x: s.x, y: 0, z: s.z }, 0xffa040, 14, 6, 0.5); hit.forEach((x) => hitUnit(x, 1.0, b, { sure: true, by: 'pounce' })); }, { src: b, cast: i === 0, icon: '🐆' }); });
      return true; } break;
    case 'colo_colossus': {
      if (S.barrage) return true; // rotating cannon arcs (barrageTick turns the hull)
      if (T >= S.cd.stomp && d2(u.pos, e.pos) < 8) { S.cd.stomp = T + 12 * cdMul(); act(e, 1.9); e.casting = 1.8;
        const s = { kind: 'circle', x: e.pos.x, z: e.pos.z, r: 7.5 };
        telegraph(s, 1.8, 'Seismic Stomp', (hit) => { hit.forEach((x) => hitUnit(x, 1.4, e, { sure: true, knock: 6, from: e.pos, by: 'stomp' })); I.ring({ x: s.x, y: 0, z: s.z }, 7.5, 0xffa040, 0.6, 1); I.burst(e.pos, 0xc8a070, 30, 8, 0.4); }, { src: e, icon: '🦶' });
        return true; }
      if (T >= S.cd.cannon) { startBarrage(e); return true; }
      break; }
    case 'colo_duelist_a': case 'colo_duelist_b': if (e.key === 'colo_duelist_a' && T >= S.cd.swap) { mirrorSwap(); return true; } break;
    case 'colo_varok': return varokAbilities(e, u);
  }
  return false;
}
function startBarrage(e) {
  S.cd.cannon = GT() + 22 * cdMul(); e.casting = 2.0; act(e, 2);
  const dir = Math.random() < 0.5 ? 1 : -1, speed = 0.55 * (modOn('frenzy') ? 1.2 : 1), dur = 7, arc = 0.62, r = 26;
  const yaw0 = e.yaw; S.barrage = null;
  G.toast('🗿 <b>Cannon Arcs!</b> Two beams of fire sweep around the Colossus — keep moving with them');
  // charge: show both arcs where they will start
  for (const off of [Math.PI / 2, -Math.PI / 2]) telegraph({ kind: 'cone', x: e.pos.x, z: e.pos.z, r, arc, yaw: yaw0 + off }, 2.0, off > 0 ? 'Cannon Arcs' : null, (hit) => hit.forEach((x) => hitUnit(x, 0.6, e, { sure: true, magic: true, by: 'cannon' })), { src: e, cast: off > 0, icon: '💥' });
  S.pending.push({ at: GT() + 2.0, run: () => {
    if (e.dead || !S.active) return;
    const B = S.barrage = { dir, speed, until: GT() + dur, tickT: GT() + 0.5, dtk: 1, e };
    for (const off of [Math.PI / 2, -Math.PI / 2]) {
      const shape = { kind: 'cone', x: e.pos.x, z: e.pos.z, r, arc: arc + 0.5, yawFn: () => e.yaw + off + B.dir * 0.25 }; // hazard leads the beam a little (dodgers step ahead)
      C.hazards.push({ id: 'cb' + ++decalN, kind: 'cone', inside: (x, z) => { shape.x = e.pos.x; shape.z = e.pos.z; return shapeInside(shape)(x, z); }, until: B.until, shape, colo: true });
      decal('cone', { x: e.pos.x, z: e.pos.z, r, arc, yaw: e.yaw + off, dur, color: 0xff7a1a, yawFn: () => e.yaw + off, follow: e });
    }
    S.cast = { name: 'Cannon Arcs', t: 0, dur, icon: '💥', by: e.name };
  } });
}
function barrageTick(dt) {
  const B = S.barrage; if (!B) return; const e = B.e;
  if (e.dead || !S.active || GT() >= B.until) { S.barrage = null; return; }
  e.yaw += B.dir * B.speed * dt; e.mesh.rotation.y = e.yaw;
  if (GT() >= B.tickT) { B.tickT += 0.5;
    for (const off of [Math.PI / 2, -Math.PI / 2]) { const ins = shapeInside({ kind: 'cone', x: e.pos.x, z: e.pos.z, r: 26, arc: 0.62, yaw: e.yaw + off }); aliveUnits().filter((u) => ins(u.pos.x, u.pos.z)).forEach((u) => hitUnit(u, 0.42, e, { sure: true, magic: true, by: 'cannon' })); }
    for (const off of [Math.PI / 2, -Math.PI / 2]) for (let i = 2; i <= 6; i += 2) I.burst({ x: e.pos.x + Math.sin(e.yaw + off) * i * 3.5, y: 0.5, z: e.pos.z + Math.cos(e.yaw + off) * i * 3.5 }, 0xff8a2a, 3, 3, 0.4);
  }
}
function mirrorSwap() { // the duelists trade places in a flash, then both slash around themselves
  const a = S.mobs.find((m) => m.key === 'colo_duelist_a' && !m.dead), b = S.mobs.find((m) => m.key === 'colo_duelist_b' && !m.dead);
  S.cd.swap = GT() + 13 * cdMul(); if (!a || !b) return;
  const ax = a.pos.x, az = a.pos.z; a.pos.x = b.pos.x; a.pos.z = b.pos.z; b.pos.x = ax; b.pos.z = az;
  I.burst(a.pos, 0x7af0ff, 20, 6, 0.4); I.burst(b.pos, 0xff6a8a, 20, 6, 0.4);
  for (const m of [a, b]) { m.casting = 1.3; act(m, 1.4);
    const s = { kind: 'circle', x: m.pos.x, z: m.pos.z, r: 4.8 };
    telegraph(s, 1.4, m === a ? 'Mirror Swap' : null, (hit) => { hit.forEach((x) => hitUnit(x, 1.15, m, { sure: true, by: 'mirror' })); I.ring({ x: s.x, y: 0, z: s.z }, 4.8, m === a ? 0x7af0ff : 0xff6a8a, 0.5, 1); }, { src: m, cast: m === a, icon: '🪞', color: m === a ? 0x3ad8ff : 0xff2a4a }); }
}
// ---------- Lanista Varok ----------
// Crowd's Favor: +1 for every Varok attack that lands on someone, −1 for every one the whole party dodges
function gainFavor(n) { const e = S.boss; if (!e || e.dead) return; S.favor = clamp(S.favor + (n > 0 ? 1 : -1), 0, K.favorMax()); e.favorMul = 1 + 0.06 * S.favor; I.world()?.setCrowd?.(0.5 + S.favor * 0.05); }
function varokAbilities(e, u) {
  const T = GT(), A = arena();
  // Salute to the Crowd: at 5+ Favor he basks — break his shield in time or he heals per stack
  if (S.favor >= 5 && T >= S.cd.salute) {
    S.cd.salute = T + 26; const sh = Math.round(e.maxHp * K.saluteShield() * (S.favor / 5));
    S.soak = { shield: sh, left: sh, until: T + 4.5, e }; e.casting = 4.5; act(e, 4.5); I.world()?.setCrowd?.(1);
    S.cast = { name: `Salute to the Crowd (break ${Math.round(sh / 1000)}k shield!)`, t: 0, dur: 4.5, icon: '📣', by: e.name };
    G.toast(`📣 <b>Varok salutes the crowd!</b><br><span style="font-size:14px">Burst his ${S.favor}-stack shield before he finishes — or he heals</span>`, true);
    return true;
  }
  if (T >= S.cd.volley) { spearVolley(e); return true; }
  if (T >= S.cd.chain) { // Chain Pull: hooks the farthest champion along a line and drags them to his feet
    const far = aliveUnits().filter((x) => inArena(x, 2)).sort((a, b) => d2(b.pos, e.pos) - d2(a.pos, e.pos))[0];
    S.cd.chain = T + 15 * cdMul(); if (!far || d2(far.pos, e.pos) < 6) return false;
    e.yaw = e.yawT = facing(e, far); e.casting = 1.6; act(e, 1.6);
    const s = { kind: 'cone', x: e.pos.x, z: e.pos.z, r: d2(far.pos, e.pos) + 4, arc: 0.32, yaw: e.yaw };
    telegraph(s, 1.6, 'Chain Pull', (hit) => { let n = 0; hit.forEach((x) => { const a = e.yaw, px = e.pos.x + Math.sin(a) * 3, pz = e.pos.z + Math.cos(a) * 3; if (I.world().walkable(px, pz)) { x.pos.x = px; x.pos.z = pz; } if (hitUnit(x, 1.0, e, { sure: true, by: 'chain', stun: 0.9, stunLabel: 'Chained!' }) > 0) n++; I.burst(x.pos, 0xc8ccd0, 10, 5, 0.5); }); gainFavor(n); }, { src: e, icon: '⛓️' });
    return true;
  }
  if (T >= S.cd.cleave && d2(u.pos, e.pos) < 7) { // Lanista's Verdict: heavy frontal cleave (tank hit)
    S.cd.cleave = T + 9 * cdMul(); e.yaw = e.yawT = facing(e, u); e.casting = 1.4; act(e, 1.5);
    const s = { kind: 'cone', x: e.pos.x, z: e.pos.z, r: 7, arc: 1.4, yaw: e.yaw };
    telegraph(s, 1.4, "Lanista's Verdict", (hit) => { let n = 0; hit.forEach((x) => { if (hitUnit(x, 1.5, e, { sure: true, by: 'verdict' }) > 0) n++; }); gainFavor(n); I.slash(e.pos, e.yaw, 0xffd84a, 5); }, { src: e, icon: '⚖️', tank: true, target: u });
    return true;
  }
  return false;
}
function spearVolley(e) { // arena-wide: everything outside the golden circles is skewered
  const A = arena(); S.cd.volley = GT() + (S.hard ? 14 : 28) * (modOn('frenzy') ? 0.85 : 1);
  const n = 3, a0 = rand(0, Math.PI * 2), safe = [];
  for (let i = 0; i < n; i++) { const a = a0 + i * Math.PI * 2 / n + rand(-0.3, 0.3), r = rand(6, 13); safe.push({ x: A.center.x + Math.cos(a) * r, z: A.center.z + Math.sin(a) * r, r: 3.4 }); }
  const s = { kind: 'circle', x: A.center.x, z: A.center.z, r: A.radius + 2, safe };
  S.volley = { safe, until: GT() + 3.4 }; e.casting = 1.5; act(e, 1.5);
  G.toast('🏹 <b>Spear Volley!</b> Get into a golden circle', true);
  telegraph(s, 3.4, 'Spear Volley', (hit) => { S.volley = null; let n2 = 0; hit.forEach((x) => { if (pctHit(x, K.volleyPct(), null, 'volley') > 0) n2++; }); gainFavor(n2); for (let i = 0; i < 26; i++) { const a = rand(0, 6.28), r = rand(0, A.radius); I.burst({ x: A.center.x + Math.cos(a) * r, y: 0, z: A.center.z + Math.sin(a) * r }, 0xc8ccd0, 4, 3, 0.5); } }, { src: e, icon: '🏹', color: 0xff3a1a });
}
function saluteTick() {
  const Sk = S.soak; if (!Sk) return; const e = Sk.e;
  if (e.dead) { S.soak = null; return; }
  if (Sk.left <= 0) { // broken: booed off his pedestal
    S.soak = null; S.favor = 0; e.favorMul = 1; e.stun = 4; e.casting = 0; S.cast = null; (e.debuffs ||= []).push({ type: 'brk', pct: 0.25, until: now() + 8 });
    I.world()?.setCrowd?.(0.3); I.burst(e.pos, 0xffd84a, 40, 10, 0.5); G.toast('😤 <b>The crowd boos Varok!</b> Favor lost — he takes +25% damage', true); return;
  }
  if (GT() >= Sk.until) { // finished: heals per stack, keeps the favor
    S.soak = null; const h = Math.round(e.maxHp * 0.015 * S.favor); e.hp = Math.min(e.maxHp, e.hp + h); I.floater(e.pos, '+' + h, 'heal', 5); I.pillar(e.pos, 0xffd84a, 8);
    G.toast(`📣 The crowd roars for Varok — he heals ${(1.5 * S.favor).toFixed(1)}%`, true);
  }
}

// ---------- modifiers (environment side) ----------
function modTick(dt) {
  const A = arena(), W = I.world();
  if (S.tide) { // Rising Tide: the water creeps inward every 8 s; standing in it hurts (6% max HP/s)
    if (GT() >= S.cd.tide) { S.cd.tide = GT() + 8; S.tide.r = Math.max(K.tideMin(), S.tide.r - 1.6); W?.setTide?.(S.tide.r); if (S.tide.r <= A.radius - 2 && !S.tide.warned) { S.tide.warned = 1; G.toast('🌊 The tide is rising — stay on the sand!'); } }
    S.tideTick = (S.tideTick || 0) - dt; if (S.tideTick <= 0) { S.tideTick = 0.5; for (const u of aliveUnits()) if (W?.tideAt?.(u.pos.x, u.pos.z)) { pctHit(u, K.tideDps() * 0.5 * K.modPower(), 'tide', 'tide', 'tide'); if (u === G.p && !G.p._tideWarn) { G.p._tideWarn = 1; G.toast('🌊 You are standing in the rising tide!'); } } }
  }
  if (modOn('wrath') && GT() >= S.cd.wrath) { // Crowd's Wrath: spears thrown from the stands
    S.cd.wrath = GT() + 5 * (modOn('frenzy') ? 0.85 : 1); const pts = aliveUnits().filter((u) => inArena(u)).slice(0, 3).map((u) => ({ x: u.pos.x, z: u.pos.z }));
    const a = rand(0, 6.28), r = rand(0, A.radius * 0.8); pts.push({ x: A.center.x + Math.cos(a) * r, z: A.center.z + Math.sin(a) * r });
    pts.forEach((p, i) => telegraph({ kind: 'circle', x: p.x, z: p.z, r: 2.6 }, 1.5, i === 0 ? "Crowd's Wrath" : null, (hit) => { hit.forEach((u) => pctHit(u, 0.16 * K.modPower(), null, 'spear', 'wrath')); I.burst({ x: p.x, y: 0, z: p.z }, 0xc8ccd0, 10, 4, 0.4); }, { cast: false, always: true, icon: '🗡️', color: 0xffa020 }));
  }
}
function volatileBlast(e) { // Volatile: enemies burst 1.8 s after death
  const s = { kind: 'circle', x: e.pos.x, z: e.pos.z, r: e.colo === 'boss' ? 0 : 5.5 }; if (!s.r) return;
  telegraph(s, 1.8, 'Volatile', (hit) => { hit.forEach((u) => pctHit(u, 0.3 * K.modPower(), null, 'explosion', 'volatile')); I.burst({ x: s.x, y: 0.5, z: s.z }, 0xff5a1a, 36, 9, 0.4); I.ring({ x: s.x, y: 0, z: s.z }, 5.5, 0xff5a1a, 0.6, 1); }, { cast: false, always: true, color: 0xff6a00 });
}
let healSeen = new Map();
function noMercyTick() { // No Mercy: 60% of every HP gain (heals, potions, regen) is taken back, frame by frame
  const k = 0.6 * K.modPower();
  for (const u of C.units()) {
    const prev = healSeen.get(u), hp = u === G.p ? G.p.hp : u.hp, dead = u === G.p ? G.p.dead : u.dead;
    if (modOn('nomercy') && S.phase === 'fight' && prev && !prev.dead && !dead && hp > prev.hp) { const cut = (hp - prev.hp) * k; if (u === G.p) G.p.hp -= cut; else u.hp -= cut; credit('nomercy', cut * 0.35); } // denied healing counts at 35% (it is not direct damage)
    healSeen.set(u, { hp: u === G.p ? G.p.hp : u.hp, dead });
  }
  if (healSeen.size > 12) healSeen = new Map([...healSeen].filter(([u]) => C.units().includes(u)));
}

// ---------- hooks ----------
export function ai(e, dt, t) { // COLO HOOK at the top of updateEnemy (before RAID.ai): true = handled here
  if (!I || !e.colo) return false;
  mobAI(e, dt, t); return true;
}
export function onHit(e, dmg, o) { // COLO HOOK from hurtEnemy
  if (!e.colo || o.src === 'colo') return;
  if (o.src === G.p || !o.src) { if (!o.proc) part(G.p).dmg += dmg; }
  if (modOn('glass') && !o.dot && dmg > 0) e.hp -= dmg * 0.4 * K.modPower(); // party deals +40%
  if (S.soak && S.soak.e === e) S.soak.left -= dmg;
  if ((e.key === 'colo_duelist_a' || e.key === 'colo_duelist_b') && dmg > 0) { // the mirror shares its wounds
    const tw = S.mobs.find((m) => m !== e && (m.key === 'colo_duelist_a' || m.key === 'colo_duelist_b') && !m.dead);
    if (tw) { const sh = dmg * K.share(); e.hp += sh; tw.hp -= sh; tw.hitT = now(); if (tw.hp <= 0) I.hurtEnemy(tw, 1e9, { src: 'colo' }); }
  }
  if (o.crit && !o.dot && !o.proc && (o.src === G.p || !o.src) && G.s.equip.weapon?.proc === 'riptide' && (G._riptideT || 0) <= now()) { // Colosseum weapons
    G._riptideT = now() + 3; I.ring(e.pos, 2.5, 0x7ae8ff, 0.4, 1); I.hurtEnemy(e, G.st.atk * 0.8 * (1 + (G.st.dmgPct || 0) / 100), { proc: true });
  }
}
export function onKill(e) { // COLO HOOK from killEnemy (instead of the normal kill path)
  e.dead = true; e.deadT = 0;
  if (modOn('volatile')) volatileBlast(e);
  if (e.key === 'colo_orrun' && S.mobs.some((b) => b.key === 'colo_beast' && !b.dead)) { S.mobs.filter((b) => b.key === 'colo_beast' && !b.dead).forEach((b) => { b.enraged = true; I.burst(b.pos, 0xff3a1a, 16, 5); }); G.toast('😡 <b>Orrun falls — his beasts go berserk!</b> (+50% damage, +30% speed)', true); }
  if (e.key === 'colo_beast' && S.mobs.filter((b) => b.key === 'colo_beast' && !b.dead).length === 0) { const o = S.mobs.find((m) => m.key === 'colo_orrun' && !m.dead); if (o) { (o.debuffs ||= []).push({ type: 'brk', pct: 0.15, until: now() + 600 }); G.toast('Orrun is alone — he fights recklessly (+15% damage taken)'); } }
  if (e === S.boss) { bossKilled(e); return; }
  if (S.active && S.phase === 'fight' && foes().length === 0) stageCleared();
}
export function openNpc(id) { // COLO HOOK in openNpc
  if (id === 'colo_steward') { openPanel('steward'); return true; }
  return false;
}
let heroWasDead = false, uiT = 0;
export function tick(dt, t) { // COLO HOOK in the main loop (after RAID.tick)
  if (!I || !G.s || !G.p) return;
  if (!inZone()) { if (S.srv) srvReset(); else if (S.active) endRun('fled'); hideUi(); return; }
  if (S.srv || srvMode()) { srvTick(dt); return; } // MP HOOK: the server runs the gauntlet; this client mirrors it
  runPending();
  noMercyTick();
  const p = G.p;
  if (S.active) {
    S.t += dt;
    if (S.phase === 'breather') {
      S.breatherT -= dt;
      if (S.breatherT <= 0) { spawnStage(S.stage + 1); }
    } else if (S.phase === 'fight') {
      S.stageT += dt; modTick(dt); barrageTick(dt); saluteTick();
      if (S.cast) { S.cast.t += dt; if (S.cast.t >= S.cast.dur) S.cast = null; }
      if (S.boss && !S.boss.dead) { const pct = S.boss.hp / S.boss.maxHp; if (!S.hard && (S.stageT > K.enrageMin() * 60 || pct < 0.25)) { S.hard = true; G.toast(S.stageT > K.enrageMin() * 60 ? '☠️ <b>The Lanista tires of games</b> — he will end this now!' : '😡 <b>Varok refuses to fall!</b> +50% damage, faster volleys', true); I.world()?.setCrowd?.(1); } }
      // wipe: nobody of the party standing in the arena for 5 s
      const inA = aliveUnits().filter((u) => inArena(u, 3));
      if (!inA.length) { S.wipeT += dt; if (S.wipeT > 6) { endRun('wipe'); } } else S.wipeT = 0;
      if (S.active && S.phase === 'fight' && foes().length === 0 && S.mobs.length && S.mobs.every((m) => m.dead)) stageCleared();
    }
    if (p.dead && !heroWasDead) { S.deaths.push({ name: G.s.name, role: 'hero', stage: S.stage, t: Math.round(S.t), by: p._by || '?' }); S.lastDeathT = GT(); }
  } else {
    // stepping into the start ring (idle) begins a run; step out first after a run ends
    const sr = arena().startRing, inRing = sr && d2(p.pos, sr) < sr.r;
    if (!inRing) S.ringArmed = true; else if (S.ringArmed && !p.dead && !BOT.on) { S.ringArmed = false; startRun('ring'); }
  }
  heroWasDead = p.dead;
  bot(dt);
  uiT -= dt; if (uiT <= 0) { uiT = 0.15; renderUi(); }
}

// ---------- companions: kill order + positions ----------
function coloPriority(c) {
  if (!S.active) return null;
  const F = foes(); if (!F.length) return null;
  if (S.stage === 1) { const b = F.filter((x) => x.key === 'colo_beast').sort((a, b2) => a.hp - b2.hp)[0]; if (b) return b; } // beasts before Orrun
  if (c.role === 'guardian') { const loose = F.find((x) => C.topThreat(x) !== c); if (loose) return loose; }
  if (G.target && !G.target.dead && F.includes(G.target)) return G.target;
  return F.sort((a, b) => a.hp - b.hp)[0];
}
function coloPosHint(c) {
  if (S.volley && C.alive(c)) { const s = S.volley.safe.slice().sort((a, b) => d2(a, c.pos) - d2(b, c.pos))[0]; if (s && d2(s, c.pos) > s.r * 0.6) return { x: s.x, z: s.z }; return null; }
  return null;
}

// ---------- boss kill + loot ----------
export function eligibility(u = G.p) {
  const P = S.part.get(u) || S.last?.party?.find((p) => p.role === 'hero') || { dmg: 0, heal: 0, tank: 0 };
  const ref = S.boss?.maxHp || S.last?.bossMax || 1, score = P.dmg + P.heal + P.tank;
  return { ok: score >= ref * 0.03, pct: +(100 * score / ref).toFixed(1), dmg: Math.round(P.dmg), heal: Math.round(P.heal), tank: Math.round(P.tank) };
}
function bossKilled(e) {
  const X = ensure(), secs = Math.round(S.t), el = eligibility(), wk = isoWeek();
  const ready = X.chestWeek !== wk.key;
  X.clears++; X.best = Math.min(X.best || 1e9, secs); if (!X.first) X.first = Date.now();
  I.burst(e.pos, 0xffd84a, 60, 12, 2); I.world()?.setCrowd?.(1);
  G.toast(`👑 <b>Lanista Varok has fallen!</b><br><span style="font-size:14px">${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} · ${S.deaths.length} fallen · the crowd chants your name</span>`, true);
  let loot = [];
  if (!el.ok) G.toast('You did not contribute enough to claim the chest (3% needed).');
  else if (ready) { loot = rollChest(); X.chestWeek = wk.key; }
  else { loot = lockedReward(); G.toast(`🔒 The Champion's Chest is claimed for this week — it reopens ${new Date(wk.resetsAt).toUTCString().slice(0, 16)}.`); }
  S.lastLoot = { at: Date.now(), secs, eligible: el, loot, chest: ready && el.ok, copied: S.copied };
  I.track?.('colo_kill', { secs, lvl: G.s.level, cls: G.s.cls, gs: G.gearScore?.(), party: S.n, deaths: S.deaths.length, eligible: el.ok, chest: ready && el.ok, mods: S.mods.join(','), copied: S.copied, loot: loot.filter((l) => l.item).map((l) => l.item.name) });
  S.mobs = S.mobs.filter((m) => m !== e); endRun('kill');
  G.saveNow?.();
  if (!BOT.on) openPanel('loot');
  G.after(25, () => removeEnt(e));
}
function grant(it, src = 'colo') { // telemetry: 'drop' with src + where it went (bag / storage / held)
  const ev = (bag) => I.track?.('drop', { rarity: it.rarity, slot: it.slot, ...(it.slot === 'weapon' ? { wtype: it.wtype } : {}), name: it.name, set: it.jset || it.set, jewel: !!it.unique, lvl: it.lvl, zone: G.s?.zone, src, ...(bag ? { bag } : {}) });
  if (!it) return false;
  if (G.addItem(it)) { G.log(`Looted <b style="color:${it.rarity === 'orange' ? '#ff9a3a' : '#7ad86a'}">${it.name}</b>`); I.pillar(G.p.pos, 0x7ae8ff); ev(); return true; }
  if ((G.s.storage || []).some((x, i) => { if (!x) { G.s.storage[i] = it; G.log(`<b>${it.name}</b> was sent to your storage (bag full)`); return true; } return false; })) { ev('storage'); return false; }
  ev('held'); G.holdLoot?.(it); // bag and storage both full: held until a slot frees (was lost)
  return false;
}
function waveLoot() { // every wave pays a little, every run
  const X = ensure(), s = G.s, gold = Math.round((1500 + 60 * s.level) * (I.knob?.('goldMult') ?? 1));
  s.gold += gold; X.marks += 1; X.waves++;
  if (s.level < D.LEVEL_CAP && !s.xpLocked) G.gainXp(Math.round(D.xpToNext(s.level) * 0.03), true);
  let item = null; if (Math.random() < 0.15 * K.lootMult()) { item = genItem({ slot: pick(['helmet', 'top', 'pants', 'boots', 'weapon']), rarity: 'green', lvl: Math.min(D.LEVEL_CAP, 59), cls: s.cls }); grant(item, 'colo_wave'); }
  G.log(`🏛️ Wave reward: 🪙 ${gold} · 🎖️ 1 Arena Mark${item ? ` · <b>${item.name}</b>` : ''}`);
  S.lastWaveLoot = { gold, marks: 1, item: item?.name || null };
}
export function genColoWeapon(cls, wtype) {
  const types = D.CLASS_WTYPES[cls] || [];
  wtype = types.includes(wtype) ? wtype : pick(types); // vendor: the hero's current type; chest: a random type of the class
  const name = cls === 'fighter' ? SIG.fighter[wtype] : SIG_ALT[wtype] || SIG[cls];
  const it = genItem({ slot: 'weapon', rarity: 'orange', lvl: 60, cls, wtype, name, nkey: 'colo_' + cls });
  return Object.assign(it, { raid: 'colosseum', unique: true, proc: 'riptide', desc: 'Critical hits call a riptide on the target (+80% attack as bonus damage, every 3 s).' });
}
export function genColoShield(cls) {
  const sc = SHIELDS[cls] ? cls : pick(Object.keys(SHIELDS));
  const it = genItem({ slot: 'offhand', rarity: 'orange', lvl: 60, name: SHIELDS[sc], nkey: 'colo_shield' });
  return Object.assign(it, { raid: 'colosseum', unique: true });
}
export function genRegalia(cls, slot) {
  slot = slot || pick(['necklace', 'earring', 'ring', 'ring']);
  return Object.assign(genAccessory(slot, 'orange', 60, cls, { name: REGALIA[slot] }), { jset: 'regalia', raid: 'regalia' });
}
export const CHEST_TABLE = { weapon: 30, shield: 8, regalia: 62 };
export function rollChestPiece(cls) {
  const W = { ...CHEST_TABLE }; if (!SHIELDS[cls]) delete W.shield;
  const keys = Object.keys(W), tot = keys.reduce((n, k) => n + W[k], 0); let x = Math.random() * tot, kind = keys[keys.length - 1];
  for (const k of keys) { if ((x -= W[k]) < 0) { kind = k; break; } }
  return kind === 'weapon' ? genColoWeapon(cls) : kind === 'shield' ? genColoShield(cls) : genRegalia(cls);
}
export function rollChest() {
  const s = G.s, X = ensure(), lm = K.lootMult(), out = [];
  X.marks += 4; out.push({ kind: 'marks', n: 4, name: 'Arena Marks' });
  const gold = Math.round((12000 + 400 * s.level) * (I.knob?.('goldMult') ?? 1)); s.gold += gold; out.push({ kind: 'gold', n: gold });
  if (s.level < D.LEVEL_CAP && !s.xpLocked) { const xp = Math.round(D.xpToNext(s.level) * 0.15); G.gainXp(xp, true); out.push({ kind: 'xp', n: xp }); }
  const n = 2 + (Math.random() < 0.4 * lm ? 1 : 0);
  for (let i = 0; i < n; i++) { const it = rollChestPiece(s.cls); grant(it); out.push({ kind: 'item', item: it, rare: it.raid === 'colosseum' }); if (it.raid === 'colosseum') G.toast(`🌟 <b>${it.name}</b>!`, true); }
  if (!X.titles.includes(TITLE)) { X.titles.push(TITLE); const R0 = (s.raid ||= { embers: 0, kills: 0, mounts: [], killedAt: null, first: null }); (R0.titles ||= []).includes(TITLE) || R0.titles.push(TITLE); if (!s.title) s.title = TITLE; out.push({ kind: 'title', name: TITLE }); G.toast(`🏆 Title unlocked: <b>${TITLE}</b>`, true); }
  if (Math.random() < K.mountPct() * lm && !X.mounts.includes(MOUNT.key)) { X.mounts.push(MOUNT.key); out.push({ kind: 'mount', name: MOUNT.name }); G.toast(`🐎 <b>${MOUNT.name}</b> mount unlocked!`, true); }
  return out;
}
function lockedReward() { const s = G.s, X = ensure(), gold = Math.round((4000 + 150 * s.level) * (I.knob?.('goldMult') ?? 1)); s.gold += gold; X.marks += 1; return [{ kind: 'marks', n: 1, name: 'Arena Mark' }, { kind: 'gold', n: gold }]; }

// ---------- vendor (Arena Marks) ----------
function vendorItem(v, cls) { return v.kind === 'regalia' ? genRegalia(cls, v.slot) : v.kind === 'weapon' ? genColoWeapon(cls, v.wtype || G.s.equip?.weapon?.wtype || D.CLASS_WTYPES[cls]?.[0]) : genColoShield(cls); }
// weapon types: the weapon row is offered once per weapon type of the hero's class (ids cw:weapon:<wtype>; plain cw:weapon = current type)
const vendorRows = (cls) => VENDOR.flatMap((v) => (v.kind === 'weapon' ? (D.CLASS_WTYPES[cls] || [null]).map((wt) => (wt ? { ...v, id: `${v.id}:${wt}`, wtype: wt } : v)) : [v]));
const vendorRow = (id, cls) => vendorRows(cls).find((x) => x.id === id) || VENDOR.find((x) => x.id === id);
export function shop() {
  const X = ensure(), cls = G.s.cls;
  return vendorRows(cls).filter((v) => !v.classes || v.classes.includes(cls)).map((v) => { const item = vendorItem(v, cls); return { ...v, name: item.name, item, setName: v.kind === 'regalia' ? D.JEWEL_SETS.regalia.name : 'Colosseum', ok: X.marks >= v.cost, reason: X.marks >= v.cost ? '' : `Needs ${v.cost} Arena Marks` }; });
}
export function buy(id) {
  const X = ensure(), v = vendorRow(id, G.s.cls); if (!v) return { ok: false, reason: 'Unknown item' };
  if (v.classes && !v.classes.includes(G.s.cls)) return { ok: false, reason: 'Your class cannot use this' };
  if (!G._coloShopAnywhere && !G.ents.some((e) => e.kind === 'npc' && e.id === 'colo_steward' && d2(e.pos, G.p.pos) < 8)) return { ok: false, reason: 'Visit the Arena Steward in the Sunken Colosseum' };
  if (X.marks < v.cost) return { ok: false, reason: `Needs ${v.cost} Arena Marks` };
  const it = vendorItem(v, G.s.cls);
  if (!G.addItem(it)) return { ok: false, reason: 'Your bag is full' };
  X.marks -= v.cost; G.log(`Bought <b style="color:#ff9a3a">${it.name}</b> for ${v.cost} Arena Marks`);
  I.track?.('colo_buy', { id, cost: v.cost, lvl: G.s.level, ...(it.slot === 'weapon' ? { wtype: it.wtype } : {}) }); G.saveNow?.();
  return { ok: true, item: it };
}

// =====================================================================================================
// TEST / DEBUG: hero autopilot ("bot") — dodges telegraphs and the tide, takes the volley's safe circles, follows the kill order
// =====================================================================================================
export const BOT = { on: false, dodge: 1, react: 0.12, potPct: 0.5, autoRespawn: true };
let botDodge = null, botT = 0, botDeadT = 0, botSeen = new Map();
function joy(dx, dz) { const L = Math.hypot(dx, dz); if (L < 0.01) { G.input.jx = G.input.jy = 0; return; } dx /= L; dz /= L; const y = G.cam.yaw, fx = -Math.sin(y), fz = -Math.cos(y), rx = Math.cos(y), rz = -Math.sin(y); G.input.jx = dx * rx + dz * rz; G.input.jy = -(dx * fx + dz * fz); }
function bot(dt) {
  if (!BOT.on || !G.p) return;
  const p = G.p, A = arena();
  if (p.dead) { G.input.jx = G.input.jy = 0; botDeadT += dt; if (BOT.autoRespawn && botDeadT > 4) { botDeadT = 0; G.respawn(); } return; }
  botDeadT = 0;
  if (!S.active) { G.input.jx = G.input.jy = 0; return; }
  // back from the antechamber: walk the corridor into the arena
  if (!inArena(p, -1)) { const tgt = p.pos.z > A.gate.z + 1 && Math.abs(p.pos.x) > 2 ? { x: 0, z: p.pos.z } : { x: A.center.x, z: A.center.z + 8 }; joy(tgt.x - p.pos.x, tgt.z - p.pos.z); usePots(); return; }
  // 1) dodge (telegraphs, cannon arcs, the tide)
  if (botDodge && (botDodge.until < GT() || Math.hypot(p.pos.x - botDodge.x, p.pos.z - botDodge.z) < 0.5)) botDodge = null;
  if (!botDodge) {
    let h = C.inHazard(p.pos.x, p.pos.z, p);
    if (h && h.kind === 'lava' && G.target && !G.target.dead && p.hp > p.maxHp * 0.6 && !S.volley) h = null;
    if (h) { const key = h.id || 'tide'; botSeen.has(key) || botSeen.set(key, Math.random() < BOT.dodge ? GT() + BOT.react : 1e9); if (botSeen.get(key) <= GT()) { const ep = S.volley ? null : C.escapePoint(p, false, S.boss && !S.boss.dead ? S.boss.pos : A.center); if (ep) botDodge = { ...ep, until: GT() + 2 }; } }
    if (botSeen.size > 80) botSeen = new Map([...botSeen].slice(-40));
  }
  let mv = botDodge;
  // 2) Spear Volley: run to the nearest golden circle (bot dodge skill decides if it notices in time)
  if (S.volley) { const key = 'vol' + Math.round(S.volley.until * 10); botSeen.has(key) || botSeen.set(key, Math.random() < BOT.dodge ? GT() + BOT.react : 1e9); if (botSeen.get(key) <= GT()) { const s = S.volley.safe.slice().sort((a, b) => d2(a, p.pos) - d2(b, p.pos))[0]; if (d2(s, p.pos) > s.r * 0.5) mv = { x: s.x, z: s.z }; else mv = null; } }
  // 3) target: kill order (beasts before Orrun), the salute shield, else lowest HP near us
  const F = foes();
  let tgt = null;
  if (S.soak && !S.soak.e.dead) tgt = S.soak.e;
  else if (S.stage === 1) tgt = F.filter((x) => x.key === 'colo_beast').sort((a, b) => d2(a.pos, p.pos) - d2(b.pos, p.pos))[0] || F[0];
  else tgt = F.slice().sort((a, b) => (a.hp / a.maxHp + d2(a.pos, p.pos) / 60) - (b.hp / b.maxHp + d2(b.pos, p.pos) / 60))[0];
  if (tgt && G.target !== tgt) G.target = tgt;
  if (tgt) p.auto = !S.volley || d2(p.pos, tgt.pos) <= (G.st.range || 3) + 0.3;
  // 4) ranged: kite when the target is on us
  if (!mv && tgt && !S.cast) { const ranged = (G.st.range || 3) > 5, onMe = C.topThreat(tgt) === p, d = d2(p.pos, tgt.pos);
    if (ranged && onMe && d < 8) { const cx = p.pos.x - A.center.x, cz = p.pos.z - A.center.z, L = Math.hypot(cx, cz) || 1, rr = Math.min(A.sandR || 20, (S.tide?.r || 99) - 2) * 0.7, tx = -cz / L, tz = cx / L, sgn = (tx * (p.pos.x - tgt.pos.x) + tz * (p.pos.z - tgt.pos.z)) >= 0 ? 1 : -1; mv = { x: A.center.x + cx / L * rr + tx * sgn * 6, z: A.center.z + cz / L * rr + tz * sgn * 6 }; }
    if (mv && C.inHazard(mv.x, mv.z, p)) mv = null; }
  if (mv) joy(mv.x - p.pos.x, mv.z - p.pos.z); else { G.input.jx = G.input.jy = 0; }
  usePots();
  // 5) skills (one per 0.3 s)
  botT -= dt; if (botT > 0 || !tgt) return; botT = 0.3;
  const T = now(), inRange = (sk) => d2(p.pos, tgt.pos) <= (sk.range || (sk.radius ? sk.radius + 1 : G.st.range + 1));
  for (let i = 0; i < (G.skills?.length || 0); i++) {
    const sk = G.skills[i]; if (!sk || sk.empty || sk.locked || sk.passive || !sk.id) continue;
    if ((G.cds[sk.id] || 0) > T || p.mp < sk.mp) continue;
    if (['heal', 'shield'].includes(sk.kind) && p.hp > p.maxHp * 0.7) continue;
    if (sk.kind === 'buff' && G.buffs.some((x) => x.id === sk.id)) continue;
    if (sk.kind === 'taunt' || sk.kind === 'mana' && p.mp > p.maxMp * 0.5) continue;
    if (sk.kind === 'dash') continue;
    if (!['buff', 'heal', 'shield', 'mana'].includes(sk.kind) && !inRange(sk)) continue;
    G.castSkill(i); break;
  }
}
function usePots() { const p = G.p; if (p.hp < p.maxHp * (S.volley ? 0.75 : BOT.potPct)) G.usePot('h'); if (p.mp < p.maxMp * 0.25) G.usePot('m'); }

// =====================================================================================================
// UI: HUD (week's modifiers, wave, enemies, cast bar, breather) + steward panel (gauntlet, chest, vendor, title) + loot
// =====================================================================================================
function css() {
  if (document.getElementById('coloCss')) return;
  const s = document.createElement('style'); s.id = 'coloCss';
  s.textContent = `#coloHud{position:fixed;left:50%;top:calc(max(6px,env(safe-area-inset-top)) + 60px);transform:translateX(-50%);width:min(460px,64vw);z-index:30;pointer-events:none;font:600 12px system-ui;color:#e8fbff;text-shadow:0 1px 2px #000}
@media (orientation:portrait) and (max-width:600px){#coloHud{left:calc(8px + env(safe-area-inset-left));right:calc(8px + env(safe-area-inset-right));width:auto;transform:none;top:calc(max(6px,env(safe-area-inset-top)) + 236px)}} /* phones: below the menu buttons and party frames */
@media (max-height:430px) and (orientation:landscape){#coloHud{left:calc(150px + env(safe-area-inset-left));transform:none;width:min(360px,calc(100vw - 500px));top:calc(max(6px,env(safe-area-inset-top)) + 58px)}} /* landscape phones: between the party frames and the menu row */
#coloHud .ln{display:flex;justify-content:space-between;gap:6px}#coloHud .bar{height:9px;background:#06202acc;border:1px solid #7ae8ff88;border-radius:5px;overflow:hidden;margin:2px 0}#coloHud .hp{height:100%;background:linear-gradient(90deg,#1aa8b8,#9af4ff)}
#coloHud .bb .hp{background:linear-gradient(90deg,#c88a1a,#ffe08a)}#coloHud .cb{height:7px;background:#0008;border:1px solid #ffd84a88;border-radius:4px;overflow:hidden}#coloHud .cf{height:100%;background:#ffd84a}
#coloHud .mods{display:flex;gap:4px;justify-content:center;margin:2px 0 3px;flex-wrap:wrap}#coloHud .md{padding:1px 6px;border-radius:9px;background:#0a2a34aa;border:1px solid #ffffff22;font-size:11px;opacity:.6}#coloHud .md.on{opacity:1;border-color:#ffd84a;background:#3a2a08cc}#coloHud .md.cp{border-color:#ff7a4a}
#coloPanel{position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:#0008}#coloPanel .box{background:#0e1e24;border:2px solid #3ab8b8;border-radius:12px;padding:12px;max-width:min(540px,92vw);max-height:86vh;overflow:auto;color:#e6f4f2;font:14px system-ui}
#coloPanel .row{display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #ffffff14}#coloPanel .row div{flex:1}#coloPanel small{color:#9ab8b8}#coloPanel button{background:#1e8a8a;color:#fff;border:0;border-radius:8px;padding:8px 12px;font-weight:700}#coloPanel button[disabled]{opacity:.4}#coloPanel .tabs button{background:#1a3a40;margin-right:4px}#coloPanel .tabs button.sel{background:#2ab8b8}`;
  document.head.appendChild(s);
}
function ensureEl(id) { let el = document.getElementById(id); if (!el) { css(); el = document.createElement('div'); el.id = id; document.body.appendChild(el); } return el; }
function hideUi() { const h = document.getElementById('coloHud'); if (h) h.style.display = 'none'; }
const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function modChips(mods, active, copied) { return `<div class="mods">${mods.map((k, i) => `<span class="md ${k === active ? 'on' : ''}" title="${MODS[k].desc}">${i + 1}·${MODS[k].icon} ${MODS[k].name}</span>`).join('')}${copied ? `<span class="md on cp">👑 copies ${MODS[copied].icon} ${MODS[copied].name}</span>` : ''}</div>`; }
function renderUi() {
  if (!G.running && !BOT.on) return hideUi();
  const h = ensureEl('coloHud'); h.style.display = '';
  const mods = S.active ? S.mods : weeklyMods();
  if (!S.active) { h.innerHTML = `<div class="ln"><span>🏛️ The Sunken Colosseum · week ${isoWeek().week}</span><span>${chestReady() ? '🎁 chest ready' : '🔒 chest claimed'} · 🎖️ ${ensure().marks}</span></div>${modChips(mods, null, null)}<div class="ln"><span style="opacity:.8">Talk to the Arena Steward or step into the glowing ring to begin</span></div>`; return; }
  const st = STAGES[S.stage + (S.phase === 'breather' ? 1 : 0)] || STAGES[0];
  let html = `<div class="ln"><span>${st.icon} ${S.stage + (S.phase === 'breather' ? 1 : 0) >= 4 ? 'Final' : `Wave ${S.stage + (S.phase === 'breather' ? 2 : 1)}/4`} · ${st.name}</span><span>⏱ ${fmtT(S.t)}${S.favor ? ` · 📣 Favor ${S.favor}` : ''}</span></div>${modChips(mods, S.mod, S.copied || (S.phase === 'breather' && S.stage >= 3 ? (S.srv ? S.nextCopy : strongestMod()) : null))}`;
  if (S.phase === 'breather') html += `<div class="ln"><span>⏳ Next ${S.stage >= 3 ? 'the Lanista' : 'wave'} in ${Math.ceil(S.breatherT)} s</span><span>${S.stage >= 0 ? `Wave ${S.stage + 1} cleared` : 'The gates open'}</span></div>`;
  else for (const e of S.mobs) { if (e.dead) continue; html += `<div class="ln"><span>${e.name}${e.enraged ? ' 😡' : ''}</span><span>${(100 * e.hp / e.maxHp).toFixed(1)}%${S.soak && S.soak.e === e ? ` · 🛡️ ${Math.max(0, Math.round(S.soak.left / 1000))}k` : ''}</span></div><div class="bar ${e === S.boss ? 'bb' : ''}"><div class="hp" style="width:${(100 * e.hp / e.maxHp).toFixed(1)}%"></div></div>`; }
  const c = S.cast; if (c && S.phase === 'fight') html += `<div class="ln"><span>${c.icon} ${c.name}</span><span>${Math.max(0, c.dur - c.t).toFixed(1)}s</span></div><div class="cb"><div class="cf" style="width:${(100 * c.t / c.dur).toFixed(0)}%"></div></div>`;
  h.innerHTML = html;
}
let panelTab = 'gauntlet';
export function openPanel(kind) {
  const el = ensureEl('coloPanel'); el.style.display = 'flex';
  if (kind === 'steward') kind = panelTab;
  const draw = () => {
    const X = ensure(), wk = isoWeek(), mods = weeklyMods(); let h = '';
    if (kind !== 'loot') h += `<div class="tabs" style="margin-bottom:6px"><button data-a="tab" data-r="gauntlet" class="${kind === 'gauntlet' ? 'sel' : ''}">🏛️ Gauntlet</button><button data-a="tab" data-r="vendor" class="${kind === 'vendor' ? 'sel' : ''}">🎖️ Arena Marks</button></div>`;
    if (kind === 'gauntlet') {
      h += `<b style="font-size:17px">🏛️ Steward Maelo · The Sunken Colosseum</b><br><small>Week ${wk.week} (${wk.key}) · resets ${new Date(wk.resetsAt).toUTCString().slice(0, 22)} UTC</small>`;
      h += mods.map((k, i) => `<div class="row"><span style="font-size:20px">${MODS[k].icon}</span><div><b>Wave ${i + 1}: ${STAGES[i].name}</b><br><small>${MODS[k].name} — ${MODS[k].desc}</small></div></div>`).join('');
      h += `<div class="row"><span style="font-size:20px">👑</span><div><b>Final: ${STAGES[4].name}</b><br><small>Chain Pull · Crowd's Favor (break his Salute) · Spear Volley — and he copies the week's modifier that hurt you most</small></div></div>`;
      h += `<div class="row"><div>${X.chestWeek === wk.key ? '🔒 Champion\'s Chest claimed this week' : '🎁 Champion\'s Chest available this week'}<br><small>Arena Marks ${X.marks} · clears ${X.clears}${X.best ? ` · best ${fmtT(X.best)}` : ''} · runs ${X.runs}</small></div>${S.active ? '<button disabled>In progress</button>' : '<button data-a="start">Enter the Gauntlet</button>'}</div>`;
      if (X.titles.length) h += `<div class="row"><div>Title</div>${X.titles.map((t) => `<button data-a="title" data-r="${t}">${G.s.title === t ? '✓ ' : ''}${t}</button>`).join('')}</div>`;
      if (X.mounts.length) h += `<div class="row"><div>🐎 ${MOUNT.name}</div><button data-a="mount">${X.useMount === false ? 'Ride it' : 'Riding ✓'}</button></div>`;
    } else if (kind === 'vendor') {
      h += `<b style="font-size:17px">🎖️ Arena Marks: ${X.marks}</b><br><small>Champion's Regalia (2/3/4-piece set) and Colosseum arms for your class</small>`;
      h += shop().map((v) => `<div class="row"><div><b style="color:#ff9a3a">${v.name}</b> <small>${v.setName} · ${D.SLOT_NAMES?.[v.slot] || v.slot}</small></div><button data-a="buy" data-r="${v.id}" ${v.ok ? '' : 'disabled'}>${v.cost} 🎖️</button></div>`).join('');
    } else if (kind === 'loot') {
      const LL = S.lastLoot; h += `<b style="font-size:17px">👑 ${LL?.chest ? "The Champion's Chest" : 'Victory'}</b><br><small>${LL ? `Run time ${fmtT(LL.secs)} · your share ${LL.eligible.pct}%${LL.copied ? ` · Varok copied ${MODS[LL.copied].name}` : ''}` : ''}</small>`;
      h += (LL?.loot || []).map((l) => `<div class="row"><div>${l.kind === 'item' ? `<b style="color:#ff9a3a">${l.item.name}</b>` : l.kind === 'gold' ? `🪙 ${l.n} gold` : l.kind === 'xp' ? `✨ ${l.n} XP` : l.kind === 'marks' ? `🎖️ ${l.n} ${l.name}` : l.kind === 'mount' ? `🐎 ${l.name}` : `🏆 Title: ${l.name}`}</div></div>`).join('') || '<p>Nothing this time.</p>';
    }
    el.innerHTML = `<div class="box">${h}<div style="text-align:right;margin-top:8px"><button data-a="close">Close</button></div></div>`;
  };
  el.onclick = (ev) => {
    const a = ev.target.dataset?.a; if (ev.target === el || a === 'close') { el.style.display = 'none'; return; }
    if (!a) return; let r = null;
    if (a === 'tab') { kind = panelTab = ev.target.dataset.r; }
    if (a === 'start') { r = startRun('steward'); if (r.ok) { el.style.display = 'none'; return; } }
    if (a === 'buy') r = buy(ev.target.dataset.r);
    if (a === 'title') { G.s.title = G.s.title === ev.target.dataset.r ? null : ev.target.dataset.r; G.saveNow?.(); }
    if (a === 'mount') { const X = ensure(); X.useMount = X.useMount === false; }
    if (r && !r.ok) G.toast(r.reason);
    draw();
  };
  draw();
}

// =====================================================================================================
// LIVE MULTIPLAYER (MP HOOK): the party's gauntlet runs on the server (server/src/raid_colosseum.js, same rules from
// colo_data.js). This client mirrors its state for the HUD / autopilot, draws its telegraphs in the same decal style,
// and pays the rewards from the hero's own save exactly like solo: wave rewards, and the chest (weekly lockout = the
// saved colo.chestWeek, also checked by the server) or the locked reward. Offline / no server: everything above, unchanged.
let srvGet = () => null;
const srvMode = () => !!G.mpServerColo?.() && !(S.active && !S.srv); // a local run in progress finishes locally
function srvReset() {
  S.decals.forEach((d) => d.kill()); S.decals.clear(); C.hazards.length = 0;
  Object.assign(S, { active: false, phase: 'idle', stage: -1, mobs: [], boss: null, cast: null, volley: null, soak: null, tide: null, srv: false, srvIds: [], srvBoss: 0, hard: false, favor: 0 });
  I.world()?.setTide?.(null, true); if (inZone()) { I.world()?.setStartRing?.(true); I.world()?.setCrowd?.(0.2); }
}
function srvMobs() { S.mobs = (S.srvIds || []).map((id) => srvGet(id)).filter(Boolean); S.boss = S.srvBoss ? srvGet(S.srvBoss) || null : null; if (S.soak) S.soak.e = S.boss; }
function applySrv(s) {
  const was = S.active;
  Object.assign(S, { active: !!s.a, stage: s.st, phase: s.ph, t: s.t, breatherT: s.bt, mods: s.mods || [], mod: s.mod, copied: s.cp, nextCopy: s.nx, favor: s.fv || 0, hard: !!s.hd, n: s.n || 1, srvIds: s.ids || [], srvBoss: s.b || 0 });
  S.cast = s.c ? { name: s.c.n, t: Math.max(0, s.c.d - s.c.l), dur: s.c.d, icon: s.c.i || '⚔️' } : null;
  S.volley = s.v ? { safe: s.v.s.map(([x, z, r]) => ({ x, z, r })), until: GT() + s.v.l } : null;
  srvMobs();
  S.soak = s.sk ? { left: s.sk.l, shield: s.sk.s, e: S.boss } : null;
  const td = s.td ?? null; if (td !== (S.tide?.r ?? null)) { S.tide = td != null ? { r: td } : null; I.world()?.setTide?.(td, td == null); }
  if (was !== S.active) { I.world()?.setStartRing?.(!S.active); if (!S.active) { C.hazards.length = 0; S.decals.forEach((d) => d.kill()); } }
  I.world()?.setCrowd?.(!S.active ? 0.2 : S.stage >= 4 ? Math.min(1, 0.5 + S.favor * 0.05 + (S.hard ? 0.5 : 0)) : 0.6);
}
export function serverMsg(m, get) {
  if (!inZone() || !G.mpServerColo?.()) return;
  if (get) srvGet = get; S.srv = true;
  if (m.s) return applySrv(m.s);
  const X = ensure();
  switch (m.ev) {
    case 'start': X.runs++; S.part = new Map(); S.deaths = []; S.startT = Date.now(); S.ringArmed = false;
      I.track?.('colo_start', { lvl: G.s.level, gs: G.gearScore?.(), party: m.n, cls: G.s.cls, mods: (m.mods || []).join(','), week: isoWeek().key, how: 'server', by: m.by === G.s.name ? 'me' : 'party' });
      G.toast(`🏛️ <b>The gauntlet begins!</b><br><span style="font-size:14px">Four champions, then the Lanista. ${m.n > 1 ? `Your party of ${m.n} — ` : ''}the gates open…</span>`, true); return;
    case 'stage': { const st = STAGES[m.stage], md = MODS[m.mod]; S.srvIds = m.ids || []; srvMobs();
      G.toast(`${st.icon} <b>${m.boss ? 'Final' : `Wave ${m.stage + 1}/4`}: ${st.name}</b><br><span style="font-size:14px">${md ? `${md.icon} ${md.name} — ${md.desc}${m.boss ? ' (copied: it hurt you most)' : ''}` : ''}</span>`, true); return; }
    case 'wave': waveLoot(); I.track?.('colo_wave', { stage: m.stage + 1, key: STAGES[m.stage]?.key, secs: m.secs, lvl: G.s.level, srv: 1 });
      G.toast(m.stage >= 3 ? `🏆 <b>Wave ${m.stage + 1} cleared!</b><br><span style="font-size:14px">The Lanista descends in ${Math.round(K.breather())} s — he copies <b>${MODS[m.next]?.icon || ''} ${MODS[m.next]?.name || ''}</b></span>` : `🏆 <b>Wave ${m.stage + 1} cleared!</b><br><span style="font-size:14px">Next: ${STAGES[m.stage + 1].name} in ${Math.round(K.breather())} s</span>`, true); return;
    case 'kill': return srvKill(m);
    case 'end': S.last = { why: m.why, secs: m.secs, stage: m.stage };
      if (m.why === 'wipe') G.toast('🌊 <b>The crowd jeers…</b> The gauntlet is lost. Regroup in the antechamber and try again.', true);
      else if (m.why === 'fled') G.toast('The gauntlet is over.');
      return;
    case 'nope': G.toast(m.why || 'The gauntlet cannot start'); return;
  }
}
function srvKill(m) {
  const X = ensure(), secs = m.secs | 0, wk = isoWeek(), e = S.boss;
  X.clears++; X.best = Math.min(X.best || 1e9, secs); if (!X.first) X.first = Date.now();
  if (e) I.burst(e.pos, 0xffd84a, 60, 12, 2); I.world()?.setCrowd?.(1);
  G.toast(`👑 <b>Lanista Varok has fallen!</b><br><span style="font-size:14px">${fmtT(secs)} · ${m.deaths | 0} fallen · the crowd chants your name</span>`, true);
  const el = { ok: !!m.ok, pct: m.pct || 0, dmg: m.dmg | 0, heal: m.heal | 0, tank: m.tank | 0 };
  let loot = [], chest = false;
  if (!el.ok) G.toast('You did not contribute enough to claim the chest (3% needed).');
  else if (m.chest && X.chestWeek !== wk.key) { loot = rollChest(); X.chestWeek = wk.key; chest = true; } // both the server and this save agree: not claimed this week
  else { loot = lockedReward(); G.toast(`🔒 The Champion's Chest is claimed for this week — it reopens ${new Date(wk.resetsAt).toUTCString().slice(0, 16)}.`); }
  S.lastLoot = { at: Date.now(), secs, eligible: el, loot, chest, copied: m.copied, srv: true };
  I.track?.('colo_kill', { secs, lvl: G.s.level, cls: G.s.cls, gs: G.gearScore?.(), party: S.n, deaths: m.deaths | 0, eligible: el.ok, chest, copied: m.copied, srv: 1, loot: loot.filter((l) => l.item).map((l) => l.item.name) });
  G.saveNow?.();
  if (!BOT.on) openPanel('loot');
}
// a server telegraph: the same decal (incl. golden safe circles, rotating cannon arcs) + a hazard the autopilot dodges
export function serverTel(m, src) {
  if (!inZone()) return;
  const sh = { ...m.shape }, dur = Math.max(0.3, m.dur || 1.2), t0 = GT(), follow = m.follow && src ? src : null;
  const yawFn = m.spin ? () => sh.yaw + m.spin * (GT() - t0) : null;
  const shape = { ...sh, yawFn: m.spin ? () => yawFn() + Math.sign(m.spin) * 0.25 : null }, inside = shapeInside(shape); // the hazard leads a rotating beam a little
  C.hazards.push({ id: 'cs' + ++decalN, kind: sh.kind, inside: follow ? (x, z) => { shape.x = follow.pos.x; shape.z = follow.pos.z; return inside(x, z); } : inside, until: t0 + dur, tank: !!m.tank, shape, colo: true });
  decal(sh.kind, { ...sh, dur, color: m.color, follow, yawFn });
  if (m.n) S.cast = { name: m.n, t: 0, dur, icon: m.icon || '⚔️', by: src?.name || '' };
  if (m.ab === 'volley' && sh.safe) S.volley = { safe: sh.safe, until: t0 + dur };
}
function srvTick(dt) {
  const p = G.p;
  if (!G.mpServerColo?.()) { const was = S.active; srvReset(); if (was) G.toast('📡 Lost the live gauntlet — reconnecting… (your party fights on)'); return; }
  if (S.active) {
    S.t += dt; if (S.phase === 'breather') S.breatherT = Math.max(0, S.breatherT - dt);
    if (S.cast) { S.cast.t += dt; if (S.cast.t >= S.cast.dur) S.cast = null; }
  }
  if (S.volley && S.volley.until < GT()) S.volley = null;
  for (let i = C.hazards.length - 1; i >= 0; i--) if (C.hazards[i].colo && C.hazards[i].until < GT() - 0.5) C.hazards.splice(i, 1);
  srvMobs();
  heroWasDead = p.dead;
  bot(dt);
  uiT -= dt; if (uiT <= 0) { uiT = 0.15; renderUi(); }
}

// =====================================================================================================
// PUBLIC API (G.colo)
// =====================================================================================================
const API = {
  ZONE, STAGES, MODS, K, BOT, serverMsg, serverTel, srv: () => !!S.srv, isoWeek, weeklyMods, chestReady, shop, buy, eligibility, rollChest, rollChestPiece, genColoWeapon, genColoShield, genRegalia, openPanel,
  start: (why) => startRun(why || 'api'),
  reset() { if (S.active) endRun('reset'); clearRun(); },
  forceMods(list) { forcedMods = list && list.length ? list.slice(0, 4) : null; return weeklyMods(); },
  skipBreather() { if (S.active && S.phase === 'breather') S.breatherT = 0; },
  mobs: () => S.mobs.slice(), boss: () => S.boss,
  marks: () => ensure().marks,
  strongest: () => strongestMod(),
  state() {
    return { zone: inZone(), active: S.active, stage: S.stage, stageName: STAGES[S.stage]?.name || null, phase: S.phase, t: Math.round(S.t * 10) / 10, stageT: Math.round(S.stageT * 10) / 10, breatherT: +S.breatherT.toFixed(1),
      mods: S.active ? [...S.mods] : weeklyMods(), mod: S.mod, copied: S.copied, dmgByMod: Object.fromEntries(Object.entries(S.dmgByMod).map(([k, v]) => [k, Math.round(v)])), favor: S.favor, hard: !!S.hard,
      cast: S.cast ? { ...S.cast } : null, volley: S.volley ? { safe: S.volley.safe.map((s) => ({ ...s })) } : null, salute: S.soak ? { left: Math.round(S.soak.left), shield: S.soak.shield } : null, tide: S.tide ? +S.tide.r.toFixed(1) : null,
      enemies: S.mobs.map((e) => ({ key: e.key, name: e.name, hp: Math.round(e.hp), maxHp: e.maxHp, dead: !!e.dead, enraged: !!e.enraged })),
      hazards: C.hazards.filter((h) => h.colo && h.until > GT()).map((h) => ({ id: h.id, kind: h.kind, left: +(h.until - GT()).toFixed(2) })), party: S.n,
      participants: [...S.part.values()].map((p) => ({ ...p, dmg: Math.round(p.dmg), heal: Math.round(p.heal), tank: Math.round(p.tank) })), deaths: [...S.deaths], last: S.last || null, lastLoot: S.lastLoot || null, lastWaveLoot: S.lastWaveLoot || null,
      chestReady: chestReady(), week: isoWeek().key, save: { ...ensure() }, srv: !!S.srv };
  },
  telemetry: () => ({ hazardsSeen: decalN }),
};
