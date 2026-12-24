// Embervale Online — raid v1 "Emberwyrm Vyrnax" (owner: raid engineer). Design: tools/DESIGN-raid.md, contract: tools/CONTRACT-raid.md.
// World-boss mode (global UTC spawn slots), the Cinder Caldera encounter (3 phases + hard enrage), raid loot + vendor,
// hired companions (companions.js), placeholder UI until ui.js ships the real one, and a hero "bot" used by the tests.
// game.js hooks (all marked `// RAID HOOK`): import, RAID.init(internals), RAID.ai(e) at the top of updateEnemy,
// RAID.tick(dt) in the main loop, RAID.openNpc(id) in openNpc, RAID.onKill(e) in killEnemy, RAID.onHit(e, dmg, o) in hurtEnemy.
import * as THREE from 'three';
import * as D from './data.js';
import { state as G, genItem, genAccessory, genRaidWeapon, gearCurve, genShield, applyRolls, PRIMARY, gearScore as itemGS, rand, randi, pick, clamp, uid, mobStats, mobAim, mobEva, hitChance, genPvpPiece } from './items.js';
import * as C from './companions.js';

// =====================================================================================================
// DATA (registered into data.js tables at import time — game.js imports raid.js right after data.js)
// =====================================================================================================
export const BOSS_LVL = 50; // owner 12-13: Lv 50 (was 45), 3x HP, 1.5x damage, 1.5x defense, more debuffs
export const ZONE = 'caldera';
// (zone 'caldera', monsters vyrnax/ember_spawn/ember_pylon, NPCs mercenary/raidmerc/raidvendor, the Ashen Crags portal and the
// wyrmforged/hoard bonus sets live in data.js under "RAID")
// orange raid weapons (names/model keys per tools/WEAPON-ART.md §4; the fighter's name follows the weapon type)
export const SIG_WEAPONS = { fighter: 'Wyrmfang', cleric: 'Cinderheart Maul', archer: "Vyrnax's Spine", mage: 'Emberwyrm Spire' };
export const RAID_WEAPON_MODELS = { sword_shield: ['Wyrmfang', 'raid_wyrmfang_1h'], greatsword: ['Wyrmfang', 'raid_wyrmfang'], greataxe: ['Wyrmfang Cleaver', 'raid_wyrmfang_cleaver'], cleric: ['Cinderheart Maul', 'raid_cinderheart'], archer: ["Vyrnax's Spine", 'raid_vyrnax_spine'], mage: ['Emberwyrm Spire', 'raid_emberwyrm_spire'],
  // weapon types 2026-12-18: the class entries above are the default types (mace / bow / staff); the second types get their own name + model key
  hammer: ['Cinderheart Greathammer', 'raid_cinderheart_hammer'], crossbow: ["Vyrnax's Jaw", 'raid_vyrnax_jaw'], wand: ['Emberwyrm Wand', 'raid_emberwyrm_wand'] };
const WYRM_PIECE = { fighter: { helmet: 'Crest', top: 'Scaleplate', pants: 'Tassets', boots: 'Talons' }, cleric: { helmet: 'Mitre', top: 'Vestments', pants: 'Greaves', boots: 'Treads' }, archer: { helmet: 'Cowl', top: 'Hidecoat', pants: 'Leggings', boots: 'Striders' }, mage: { helmet: 'Circlet', top: 'Robes', pants: 'Wraps', boots: 'Slippers' } };
const HOARD_PIECE = { necklace: 'Heartstone', earring: 'Cinder Tear', ring: 'Coil' };
export const VENDOR = [
  { id: 'wf:boots', set: 'wyrmforged', slot: 'boots', cost: 3 }, { id: 'wf:helmet', set: 'wyrmforged', slot: 'helmet', cost: 4 }, { id: 'wf:pants', set: 'wyrmforged', slot: 'pants', cost: 4 }, { id: 'wf:top', set: 'wyrmforged', slot: 'top', cost: 5 },
  { id: 'vh:ring', set: 'hoard', slot: 'ring', cost: 3 }, { id: 'vh:earring', set: 'hoard', slot: 'earring', cost: 4 }, { id: 'vh:necklace', set: 'hoard', slot: 'necklace', cost: 4 },
];
export const MOUNT = { key: 'cinderdrake', name: 'Cinderdrake Hatchling', kind: 'cinderdrake', fallbackKind: 'emberhorse' };

// ---------- items ----------
export function genWyrmforged(cls, slot) {
  slot = slot || pick(['helmet', 'top', 'pants', 'boots']);
  const lvl = 35, it = genItem({ slot, rarity: 'white', lvl, cls });
  it.rarity = 'blue'; it.stats = {}; it.buffs = {};
  const m = D.GEAR_TUNE.raidMult ?? 1.2, gc = gearCurve(lvl); // raid premium: knob gt_raidMult (v0.20 gear rebalance)
  PRIMARY[cls].forEach((k, i) => { it.stats[k] = Math.round(lvl * [0.9, 0.55, 0.35][i] * m * gc); });
  it.armor = Math.round((it.roll?.armor?.[0] || it.armor) * 1.25 * m);
  applyRolls(it); // loot v2: floor -> cap rolls
  it.jset = 'wyrmforged'; it.raid = 'wyrmforged'; it.name = `Wyrmforged ${WYRM_PIECE[cls][slot]}`;
  return it;
}
export function genHoard(cls, slot) { // orange-tier accessory (gameplay loot v2: Resist x2, 4 primary stats, 3 slot-theme buffs)
  slot = slot || pick(['necklace', 'earring', 'ring', 'ring']);
  return Object.assign(genAccessory(slot, 'orange', 35, cls, { name: `Hoard ${HOARD_PIECE[slot]}` }), { jset: 'hoard', raid: 'hoard' });
}
export const SIG_SHIELDS = { fighter: 'Scaleguard of Vyrnax', cleric: 'Ember-Warden Aegis' }; // data.js RAID_SHIELDS has the model keys
// orange raid weapon / shield via the loot v2 API (items.js genRaidWeapon: item level 35, 3-4 floor->cap stats). Weapons carry the ignite proc.
export function genSignature(cls, wtype, slot = 'weapon') {
  if (slot === 'offhand') { const sc = SIG_SHIELDS[cls] ? cls : pick(Object.keys(SIG_SHIELDS)); const it = genRaidWeapon(sc, { slot: 'offhand', name: SIG_SHIELDS[sc] }); it.raid = 'signature'; it.unique = true; return it; }
  const types = D.CLASS_WTYPES[cls] || [];
  wtype = types.includes(wtype) ? wtype : pick(types); // every class: the asked type (vendor: the hero's current one) or a random one of its types
  const [name, model] = RAID_WEAPON_MODELS[wtype] || RAID_WEAPON_MODELS[cls];
  const it = genRaidWeapon(cls, { wtype, name });
  Object.assign(it, { raid: 'signature', unique: true, model, proc: 'ignite', desc: 'Critical hits ignite the target (burn for 4 s).' });
  return it;
}

// =====================================================================================================
// RUNTIME
// =====================================================================================================
let I = null; // game.js internals
const now = () => performance.now() / 1000;
const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const knob = (k, def) => C.knob(k, def);
export const K = { // live-tunable (Net.knobs / game_knobs), defaults = shipped tuning
  hpMult: () => knob('raidHpMult', 1), dmgMult: () => knob('raidDmgMult', 1), magicMult: () => knob('raidMagicMult', 1.15), perMember: () => knob('raidHpPerMember', 0.25), defMult: () => knob('raidDefMult', 1.5),
  baseHp: () => knob('raidBaseHp', 1600000), baseRaw: () => knob('raidBaseRaw', 2000), // v0.15 balance: 1.6M HP (stat squish; solo kill ~10 min, ~40% with near-perfect play)
  periodMin: () => knob('raidPeriodMin', 120), respawnH: () => knob('raidRespawnH', 24), despawnMin: () => knob('raidDespawnMin', 20), warnMin: () => knob('raidWarnMin', 15), offsetMin: () => knob('raidOffsetMin', 0),
  enrageMin: () => knob('raidEnrageMin', 18), potCd: () => knob('raidPotCd', 6), recGsPct: () => knob('raidRecGsPct', 1), lootMult: () => knob('raidLootMult', 1),
};

export function init(int) {
  I = int; C.init(int);
  // --- wrap G functions (no game.js edits needed for these) ---
  const load0 = G.loadZone;
  G.loadZone = (key, at) => { const prev = G.s?.zone; if (prev === ZONE && key !== ZONE) leaveArena(); const r = load0(key, at); try { onZone(key, prev); } catch (e) { console.error('raid onZone', e); } return r; };
  const resp0 = G.respawn;
  G.respawn = () => {
    if (G.s?.zone === ZONE) { // respawn at the caldera camp instead of Thornwick
      document.getElementById('death')?.classList.add('hidden');
      const p = G.p; p.dead = false; G.buffs = []; p.burn = null; p.hp = Math.round(p.maxHp * 0.6); p.mp = Math.round(p.maxMp * 0.6);
      const [x, z] = D.ZONES[ZONE].spawn; p.pos.set(x, I.groundY(x, z), z); return;
    }
    return resp0();
  };
  const mount0 = G.bestMount;
  G.bestMount = () => { if (G.s?.raid?.mounts?.includes(MOUNT.key) && G.s.raid.useMount !== false) return { lvl: 1, kind: I.MODELS?.MOUNT_KINDS?.includes?.(MOUNT.kind) ? MOUNT.kind : MOUNT.fallbackKind, name: MOUNT.name, raid: true }; return mount0(); };
  const tm0 = G.toggleMount;
  G.toggleMount = () => { const r = tm0(); if (G.mount && G.bestMount()?.raid && G.mount.kind !== MOUNT.kind) tintMount(G.mount.root); return r; };
  G.gearScore ||= (s = G.s) => Object.values(s?.equip || {}).reduce((n, it) => n + itemGS(it), 0);
  G.raid = API; G.companions = CAPI;
  C.extra.onCleanse = (u) => { u.burn = null; };
  C.extra.onHeal = (from, h) => { const P = part(from); P.heal += h; for (const e of raidFoes()) C.addThreat(e, from, h * 0.4); };
  C.extra.onDamage = (c, e, done) => { if (e.raidBoss || e.raidAdd || e.raidPylon) part(c).dmg += done; };
  C.extra.onDeath = (c) => { if (R.engaged) { R.deaths.push({ name: c.name, role: c.role, t: Math.round(R.t), by: c._by || (c.burn ? 'burn' : '?') }); R.lastDeathT = GT(); } };
}
function tintMount(root) { root.traverse((o) => { if (o.material && !Array.isArray(o.material) && o.material.color) { o.material = o.material.clone(); o.material.color.lerp(new THREE.Color(0x3a1a14), 0.55); if (o.material.emissive) o.material.emissive.set(0xff5a1a), (o.material.emissiveIntensity = 0.35); } }); }

// ---------- spawn schedule (global UTC slots; per-player world boss until real multiplayer) ----------
export function schedule(t = Date.now()) {
  // Owner rule (12-12): Vyrnax stays awake until it is killed; after a kill it sleeps K.respawnH (24 h), then wakes and stays up again.
  // Admin portal "Respawn raid boss" bumps the raidResetGen knob: a new value clears this player's kill lockout.
  checkResetGen();
  if (G.s?.raid?.killedAt > t) G.s.raid.killedAt = t; // BUG-29: a kill time in the future (clock change / bad save) is clamped, lockout never > 24 h
  const killedAt = G.s?.raid?.killedAt || 0, wake = killedAt ? killedAt + K.respawnH() * 3600000 : 0;
  const lock = t < wake, up = !lock || !!R.forced;
  const nextAt = lock ? wake : (wake || 0), warnAt = lock ? wake - K.warnMin() * 60000 : Infinity;
  return { slot: wake, up, killed: lock, killedAt: killedAt || null, wakesAt: nextAt, endsAt: null, nextAt, warnAt, secsLeft: 0, secsToNext: lock ? Math.max(0, Math.round((wake - t) / 1000)) : 0, forced: !!R.forced, engaged: !!R.engaged };
}
// admin respawn: game_knobs raidResetGen (any new number) clears the kill lockout once per change
function checkResetGen() {
  const g = C.knob('raidResetGen', 0), X = G.s?.raid; if (!X || !g) return;
  if ((X.resetGen ?? 0) !== g) { X.resetGen = g; X.killedAt = null; G.toast?.('🐉 <b>Emberwyrm Vyrnax has been awakened</b> in the Cinder Caldera!', true); G.saveNow?.(); }
}
let warnedSlot = null, spawnToastSlot = null;
function scheduleTick() {
  if (G.mpServerRaid?.()) return; // MP HOOK: with live multiplayer the party's Vyrnax instance runs on the server
  const S = schedule(), t = Date.now();
  if (t >= S.warnAt && warnedSlot !== S.nextAt) { warnedSlot = S.nextAt; if (G.s && G.s.level >= 25) G.toast(`🔥 <b>The sky burns…</b><br><span style="font-size:14px">Emberwyrm Vyrnax wakes in the Cinder Caldera in ${Math.ceil((S.nextAt - t) / 60000)} min</span>`, true); }
  if (S.up && S.slot && spawnToastSlot !== S.slot && t - S.slot < 60000) { spawnToastSlot = S.slot; if (G.s?.level >= 25) G.toast('🐉 <b>Emberwyrm Vyrnax has awoken</b> in the Cinder Caldera!', true); }
  if (G.s?.zone !== ZONE) return;
  if (S.up && !R.boss) spawnBoss();
  else if (!S.up && R.boss && !R.engaged && !R.boss.dead) { despawnBoss(); G.toast('Vyrnax sinks back into the magma…'); }
  updateSign(S);
}

// ---------- encounter state ----------
const R = { boss: null, engaged: false, phase: 0, t: 0, pylons: [], adds: [], cast: null, decals: new Set(), part: new Map(), deaths: [], forced: false };
const part = (u) => { let P = R.part.get(u); if (!P) { P = { name: u === G.p ? G.s?.name : u.name, role: u.role || 'hero', dmg: 0, heal: 0, tank: 0 }; R.part.set(u, P); } return P; };
const arena = () => I?.world()?.raid || { center: { x: 0, z: -5 }, radius: 30, bossSpawn: { x: 0, z: -14 }, pylons: [{ x: -13, z: -18 }, { x: 13, z: -18 }, { x: 13, z: 8 }, { x: -13, z: 8 }] };
const levelDiff = () => Math.max(0, BOSS_LVL - (G.s?.level || 1) - 5); // full level-difference penalties beyond 5 levels
// Level-difference penalties (tuned so Lv 35 is the intended floor): -3 %/+4 % per level beyond 5 below the boss, and a steeper
// -9 %/+12 % per level under Lv 35 (an under-levelled party falls off fast: the owner wants Lv 30-32 heroes to fail in phase 1-2).
const under35 = () => Math.max(0, 35 - (G.s?.level || 1));
export const ldHeroDmg = () => Math.max(0.3, (1 - 0.03 * Math.min(5, levelDiff())) * (1 - 0.09 * under35())); // the party's damage vs the boss
export const ldBossDmg = () => (1 + 0.04 * Math.min(5, levelDiff())) * (1 + 0.12 * under35()); // the boss's damage vs the party
const raidFoes = () => [R.boss, ...R.adds, ...R.pylons].filter((e) => e && !e.dead && G.ents.includes(e));
const aliveUnits = () => C.units().filter((u) => C.alive(u));
const inArena = (u, pad = 8) => { const A = arena(); return d2(u.pos, A.center) < A.radius + pad; };
let decalN = 0;
const GT = () => C.gameTime();

function bossStats(e) { // HP scales with participants at the pull; level-difference math via dynamic def/eva
  const lv = G.s.level, base = mobStats(D.MONSTERS.vyrnax, BOSS_LVL, 'field');
  const red0 = base.def / (base.def + 50 + 10 * lv), red = 1 - (1 - red0) * ldHeroDmg();
  e.st.def = Math.round(red * (50 + 10 * lv) / (1 - red) * K.defMult());
  e.st.eva = Math.round(mobEva(BOSS_LVL) * 1.1 * (1 + 0.04 * Math.min(5, levelDiff())));
  e.st.aim = Math.round(mobAim(BOSS_LVL) * 1.15);
  e.st.dmg = K.baseRaw(); e.st.speed = 4.4; e.st.range = 5.5; e.st.atkCd = 2.4;
}
function setBossHp(e, n) {
  const pct = e.maxHp ? e.hp / e.maxHp : 1;
  e.maxHp = Math.round(K.baseHp() * K.hpMult() * (1 + K.perMember() * Math.max(0, n - 1)));
  e.hp = Math.max(1, Math.round(e.maxHp * pct)); e.st.maxHp = e.maxHp;
}
function spawnBoss() {
  const A = arena(), sp = A.bossSpawn;
  const e = I.spawnMob('vyrnax', BOSS_LVL, { x: sp.x, z: sp.z, r: 2 }, { respawn: 1e9 });
  e.raid = true; e.raidBoss = true; e.leash = 999; e.home.r = A.radius;
  e.pos.set(sp.x, I.groundY(sp.x, sp.z), sp.z); e.yaw = Math.atan2(A.center.x - sp.x + 0.01, (D.ZONES[ZONE].spawn[1]) - sp.z);
  bossStats(e); setBossHp(e, 1);
  R.boss = e; R.engaged = false; R.phase = 0;
  I.world()?.setRaidPhase?.(1, true); I.world()?.setArenaRadius?.(null, true);
  return e;
}
function despawnBoss() {
  clearFight();
  if (R.boss) { I.scene.remove(R.boss.mesh); G.ents = G.ents.filter((x) => x !== R.boss); G.pick = G.pick.filter((p) => p.userData.ent !== R.boss); R.boss = null; }
}
function removeEnt(e) { if (!e) return; I.scene.remove(e.mesh); G.ents = G.ents.filter((x) => x !== e); G.pick = G.pick.filter((p) => p.userData.ent !== e); }
function clearFight() {
  R.adds.forEach(removeEnt); R.pylons.forEach(removeEnt); R.adds = []; R.pylons = [];
  C.hazards.length = 0; R.decals.forEach((d) => d.kill()); R.decals.clear();
  R.cast = null; R.engaged = false; R.phase = 0; R.t = 0; R.soak = null; R.sky = null; R.part = new Map(); R.deaths = [];
  for (const u of C.units()) u.burn = null;
  I.world()?.setRaidPhase?.(1); I.world()?.setArenaRadius?.(null);
}
function leaveArena() { if (R.engaged) endFight('fled'); despawnBoss(); }
function onZone(key) {
  C.onZone(); C.extra.inRaid = key === ZONE;
  R.boss = null; R.adds = []; R.pylons = []; R.decals.clear(); C.hazards.length = 0; R.sign = null; R.cast = null; R.engaged = false;
  C.extra.safeAt = key === ZONE ? (x, z) => !(I.world()?.lavaAt?.(x, z)) : null;
  C.extra.priority = key === ZONE ? raidPriority : null; C.extra.posHint = key === ZONE ? raidPosHint : null;
  if (key !== ZONE) return;
  G.p.burn = null;
  const gs = G.gearScore(), rec = recommendedGS();
  if (gs < rec * 0.8) G.after(2.5, () => G.toast(`⚠️ <b>Gear score ${gs}</b> — Vyrnax recommends <b>${rec}+</b>.<br><span style="font-size:13px">You will likely be burned to ash. Hire companions and upgrade first.</span>`, true));
  scheduleTick();
}
function updateSign(S) {
  if (R.boss || S.up) { if (R.sign) { I.scene.remove(R.sign); R.sign = null; } return; }
  const A = arena(), left = S.secsToNext, txt = `${Math.floor(left / 3600)}:${String(Math.floor(left / 60) % 60).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
  if (!R.sign) { R.sign = new THREE.Group(); R.sign.position.set(A.center.x, 7, A.center.z); I.scene.add(R.sign); R.sign.userData.last = ''; }
  if (R.sign.userData.last !== txt) { R.sign.clear(); const p = I.nameplate('Emberwyrm Vyrnax', '#ff8a4a', `wakes in ${txt}`); p.scale.set(7, 1.75, 1); R.sign.add(p); R.sign.userData.last = txt; }
}

// ---------- telegraph decals (readable on phones: bright edge + filling core, ≥ 1.2 s) ----------
function decal(kind, o) {
  const g = new THREE.Group(), col = o.color || 0xff2a1a, r = o.r;
  const mk = (geo, op) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.renderOrder = 3; return m; };
  let edge, fill, base;
  if (kind === 'cone') {
    const a0 = -Math.PI / 2 - o.arc / 2;
    base = mk(new THREE.CircleGeometry(r, 32, a0, o.arc), 0.16); fill = mk(new THREE.CircleGeometry(r, 32, a0, o.arc), 0.38);
    edge = mk(new THREE.RingGeometry(r - 0.35, r, 32, 1, a0, o.arc), 0.95);
    const sideG = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(Math.cos(a0) * r, Math.sin(a0) * r, 0), new THREE.Vector3(0, 0, 0), new THREE.Vector3(Math.cos(a0 + o.arc) * r, Math.sin(a0 + o.arc) * r, 0)]);
    const sides = new THREE.Line(sideG, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.95 })); sides.rotation.x = -Math.PI / 2; g.add(sides);
    g.rotation.y = o.yaw;
  } else {
    base = mk(new THREE.CircleGeometry(r, 40), 0.16); fill = mk(new THREE.CircleGeometry(r, 40), 0.38); edge = mk(new THREE.RingGeometry(Math.max(0.1, r - 0.3), r, 48), 0.95);
  }
  g.add(base, fill, edge); fill.scale.setScalar(0.01);
  const y = (o.y ?? I.groundY(o.x, o.z)) + 0.14; g.position.set(o.x, y, o.z);
  const D0 = { g, t: 0, dur: o.dur, dead: false, follow: o.follow, kill() { this.dead = true; } };
  I.addFx(g, (f, dt) => {
    D0.t += dt; if (D0.follow && C.alive(D0.follow)) { g.position.x = D0.follow.pos.x; g.position.z = D0.follow.pos.z; }
    const k = Math.min(1, D0.t / D0.dur); fill.scale.setScalar(0.05 + 0.95 * k);
    edge.material.opacity = 0.65 + 0.35 * Math.sin(D0.t * (k > 0.7 ? 22 : 10)) ** 2;
    if (D0.dead || D0.t >= D0.dur + 0.05) { R.decals.delete(D0); [base, fill, edge].forEach((m) => { m.geometry.dispose(); m.material.dispose(); }); return false; }
    return true;
  });
  R.decals.add(D0); return D0;
}
const angD = (a, b) => Math.abs(((a - b + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
const shapeInside = (s) => (x, z) => {
  const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
  if (s.kind === 'circle') return d < s.r + 0.4;
  return d < s.r + 0.4 && (d < 1.6 || angD(Math.atan2(dx, dz), s.yaw) < s.arc / 2 + 0.08);
};
// A telegraphed hit: decal + hazard (companions/bot dodge it) → after dur, fn(unitsInside)
function telegraph(shape, dur, name, fn, o = {}) {
  dur = Math.max(1.2, dur);
  const id = 'hz' + ++decalN, inside = shapeInside(shape);
  const h = { id, kind: shape.kind, inside: (x, z) => inside(x, z), until: GT() + dur, tank: !!o.tank, target: o.target || null, shape };
  if (o.follow) h.inside = (x, z) => { shape.x = o.follow.pos.x; shape.z = o.follow.pos.z; return inside(x, z); };
  C.hazards.push(h);
  const dc = decal(shape.kind, { ...shape, dur, color: o.color, follow: o.follow });
  const t0 = GT();
  R.pending ||= []; R.pending.push({ at: t0 + dur, run: () => { dc.kill(); if (!R.boss || R.boss.dead) return; const hit = aliveUnits().filter((u) => (o.follow ? (shape.x = o.follow.pos.x, shape.z = o.follow.pos.z, true) : true) && inside(u.pos.x, u.pos.z)); fn(hit); } });
  if (o.cast !== false && name) R.cast = { name, t: 0, dur, icon: o.icon || '🔥' };
  return h;
}
function runPending() {
  if (!R.pending?.length) return; const t = GT();
  for (let i = R.pending.length - 1; i >= 0; i--) if (R.pending[i].at <= t) { const p = R.pending.splice(i, 1)[0]; try { p.run(); } catch (err) { console.error('raid pending', err); } }
}

// ---------- damage to the party ----------
const MAGIC_HITS = ['breath', 'meteor', 'pylon'];
// ---- raid debuffs (hero: shown in the buff bar via G.buffs; companions: damage-taken multiplier) ----
const DEBUFFS = {
  scorch: { name: 'Scorched Armor', icon: '🔥', secs: 12, max: 3, hero: (n) => ({ dr: -0.10 * n }), take: (n) => 1 + 0.10 * n }, // Rending Claw: +10% damage taken per stack
  weak: { name: 'Cinder Weakness', icon: '🥀', secs: 8, max: 1, hero: () => ({ dmg: -0.20 }), take: () => 1 },                     // Tail Sweep: -20% damage dealt
  blind: { name: 'Ash-Blind', icon: '🌫️', secs: 6, max: 1, hero: () => ({ aim: -15, eva: -15 }), take: () => 1.05 },               // Searing Breath: aim and evasion down
};
function debuff(u, id) {
  const D0 = DEBUFFS[id]; if (!D0 || !C.alive(u)) return;
  if (u === G.p) {
    const cur = G.buffs.find((b) => b.id === 'raid_' + id), n = Math.min(D0.max, (cur?.stacks || 0) + 1);
    G.buffs = G.buffs.filter((b) => b.id !== 'raid_' + id);
    G.buffs.push({ id: 'raid_' + id, name: D0.name + (n > 1 ? ` ×${n}` : ''), icon: D0.icon, until: now() + D0.secs, stacks: n, debuff: true, ...D0.hero(n) });
    G.renderBuffs?.(); I.floater(u.pos, D0.name, 'miss', 3.2);
  } else { (u.raidDeb ||= {})[id] = { n: Math.min(D0.max, (u.raidDeb[id]?.until > GT() ? u.raidDeb[id].n : 0) + 1), until: GT() + D0.secs }; }
}
const compTakeMult = (u) => Object.entries(u.raidDeb || {}).reduce((m, [id, d]) => (d.until > GT() ? m * DEBUFFS[id].take(d.n) : m), 1);
function bossHit(u, mult, o = {}) {
  if (!C.alive(u) || !R.boss) return 0;
  u._by = o.by || 'bite';
  const e = R.boss, raw = K.baseRaw() * mult * K.dmgMult() * ldBossDmg() * (R.phase >= 3 ? 1.3 : 1) * (o.add ? 1 : 1);
  let done = 0;
  const magic = MAGIC_HITS.includes(o.by); // gameplay: magic hits use Resist (+ half armor) on the hero; raidMagicMult keeps the old difficulty
  if (u === G.p) { const hp0 = G.p.hp; I.hurtPlayer(raw * (magic ? K.magicMult() : 1), o.src || e, { sure: !!o.sure, magic }); done = Math.max(0, hp0 - Math.max(0, G.p.hp)); }
  else done = C.hurtComp(u, raw * compTakeMult(u), o.src || e, { sure: !!o.sure });
  if (o.debuff && done > 0) debuff(u, o.debuff);
  part(u).tank += done;
  if (o.burn && C.alive(u)) { u.burn = { dps: u.maxHp * 0.022, until: GT() + 6, next: GT() + 1, src: e }; I.floater(u.pos, 'Burning', 'miss', 2.9); }
  if (o.knock && C.alive(u)) knock(u, o.from || e.pos, o.knock);
  return done;
}
function pctHit(u, pct, label, by) { if (!C.alive(u)) return 0; u._by = by || label || 'fire'; const d = C.trueDamage(u, u.maxHp * pct, R.boss || { name: 'the lava', lvl: BOSS_LVL }, label); part(u).tank += d; return d; }
function knock(u, from, dist) {
  const dx = u.pos.x - from.x, dz = u.pos.z - from.z, L = Math.hypot(dx, dz) || 1, W = I.world();
  for (let k = dist; k > 0.5; k -= 0.5) { const nx = u.pos.x + dx / L * k, nz = u.pos.z + dz / L * k; if (W.walkable(nx, nz)) { u.pos.x = nx; u.pos.z = nz; break; } }
  if (u === G.p) G.p.stun = Math.max(G.p.stun, 0.4); else u.stun = 0.4;
}

// ---------- boss abilities ----------
const facing = (e, u) => Math.atan2(u.pos.x - e.pos.x, u.pos.z - e.pos.z);
const cdMul = () => (R.phase >= 3 ? 0.8 : 1);
function act(e, action, dur) { e.anim.action = action; e.anim.atk = 0.001; e.anim.rate = 1 / Math.max(0.4, dur); }
function abClaw(e, tgt) {
  R.cd.claw = GT() + 18 * cdMul(); e.yaw = facing(e, tgt);
  const s = { kind: 'circle', x: tgt.pos.x, z: tgt.pos.z, r: 3 };
  act(e, 'claw', 1.5 + 0.5);
  telegraph(s, 1.5, 'Rending Claw', (hit) => { hit.forEach((u) => bossHit(u, 2.8, { sure: true, by: 'claw', debuff: 'scorch' })); I.burst({ x: s.x, y: 0, z: s.z }, 0xff5a1a, 18, 6, 0.5); }, { tank: true, target: tgt, icon: '🗡️' });
}
function abBreath(e, tgt) {
  R.cd.breath = GT() + 16 * cdMul(); e.yaw = facing(e, tgt);
  const s = { kind: 'cone', x: e.pos.x, z: e.pos.z, r: 21, arc: 1.15, yaw: e.yaw };
  act(e, 'breath', 1.9 + 0.8);
  telegraph(s, 1.9, 'Fire Breath', (hit) => {
    hit.forEach((u) => bossHit(u, 2.2, { sure: true, burn: true, by: 'breath', debuff: 'blind' }));
    for (let i = 1; i <= 8; i++) { const r = i * 2.4; I.burst({ x: s.x + Math.sin(s.yaw) * r, y: 0, z: s.z + Math.cos(s.yaw) * r }, 0xff7a2a, 6, 4, 1); }
  }, { icon: '🔥' });
}
function abTail(e) {
  R.cd.tail = GT() + 8 * cdMul();
  const s = { kind: 'cone', x: e.pos.x, z: e.pos.z, r: 11, arc: 2.3, yaw: e.yaw + Math.PI };
  act(e, 'tail', 1.3 + 0.4);
  telegraph(s, 1.3, 'Tail Sweep', (hit) => hit.forEach((u) => bossHit(u, 1.6, { sure: true, knock: 6, from: e.pos, by: 'tail', debuff: 'weak' })), { icon: '🌀' });
}
function abAdds(e) {
  R.cd.adds = GT() + 45;
  const n = aliveUnits().length, cnt = 1 + Math.floor((Math.max(1, n) - 1) * 0.67), A = arena();
  G.toast('🔥 Ember Spawn erupt from the lava!');
  for (let i = 0; i < cnt; i++) {
    const a = rand(0, Math.PI * 2), x = A.center.x + Math.cos(a) * A.radius * 0.8, z = A.center.z + Math.sin(a) * A.radius * 0.8;
    const m = I.spawnMob('ember_spawn', BOSS_LVL - 3, { x, z, r: 1 }, { respawn: 1e9 });
    m.summoned = true; m.raidAdd = true; m.maxHp = m.hp = Math.round(m.maxHp * 1.4); m.dmgMul = K.dmgMult() * ldBossDmg() * 1.3; m.leash = 999;
    m.target = 'player'; m.aggroPt = null;
    const heal = C.comps().find((c) => c.role === 'lightbinder' && !c.dead), pickU = heal && Math.random() < 0.6 ? heal : pick(aliveUnits());
    if (pickU) C.addThreat(m, pickU, 50);
    I.burst(m.pos, 0xff6a1a, 16, 6); R.adds.push(m);
  }
}
function meteors(e, extra = 2) {
  R.cd.meteor = GT() + (R.sky?.up ? 6 : 9) * cdMul();
  const A = arena(), pts = aliveUnits().filter((u) => inArena(u)).map((u) => ({ x: u.pos.x, z: u.pos.z }));
  for (let i = 0; i < extra; i++) { const a = rand(0, 6.28), r = rand(0, A.radius * 0.85); pts.push({ x: A.center.x + Math.cos(a) * r, z: A.center.z + Math.sin(a) * r }); }
  pts.forEach((p, i) => telegraph({ kind: 'circle', x: p.x, z: p.z, r: 3.6 }, 1.6, i === 0 ? 'Meteor Rain' : null, (hit) => { hit.forEach((u) => bossHit(u, 1.1, { sure: true, by: 'meteor' })); I.burst({ x: p.x, y: 0, z: p.z }, 0xff7a2a, 24, 8, 0.3); I.ring({ x: p.x, y: 0, z: p.z }, 3.6, 0xff5a1a, 0.5, 1); }, { cast: i === 0, icon: '☄️' }));
}
function abDive(e) {
  R.cd.dive = GT() + 14 * cdMul();
  const us = aliveUnits().filter((u) => inArena(u, 4)); if (!us.length) return;
  const far = us.sort((a, b) => d2(b.pos, e.pos) - d2(a.pos, e.pos))[0];
  const s = { kind: 'circle', x: far.pos.x, z: far.pos.z, r: 5 };
  telegraph(s, 1.8, 'Dive Bomb', (hit) => {
    act(e, 'dive', 0.6); e.pos.x = s.x; e.pos.z = s.z; R.sky.returnT = GT() + 2.2;
    hit.forEach((u) => bossHit(u, 2.8, { sure: true, knock: 5, from: { x: s.x, z: s.z }, by: 'dive' }));
    I.burst({ x: s.x, y: 0, z: s.z }, 0xff5a1a, 30, 9, 0.3); I.ring({ x: s.x, y: 0, z: s.z }, 5, 0xff5a1a, 0.6, 1);
  }, { icon: '🦅' });
}
function abHeart(e) {
  R.cd.heart = GT() + 32;
  const A = arena(), rad = I.world()?.lavaZones?.()?.ring?.targetSafeRadius ?? A.radius;
  let p = null;
  for (let k = 0; k < 40 && !p; k++) { const a = rand(0, 6.28), r = rand(4, Math.max(5, Math.min(rad - 5, 16))), x = A.center.x + Math.cos(a) * r, z = A.center.z + Math.sin(a) * r; if (d2({ x, z }, e.pos) > 8 && !I.world()?.lavaAt?.(x, z)) p = { x, z }; }
  p ||= { x: A.center.x, z: A.center.z };
  const s = { kind: 'circle', x: p.x, z: p.z, r: 4.5 };
  R.soak = { ...s, until: GT() + 6, inside: shapeInside(s), joins: new Map() };
  G.toast('💛 <b>Heart of Embers</b> — stand in the golden circle together!', true);
  act(e, 'roar', 6);
  telegraph(s, 6, 'Heart of Embers', (hit) => {
    R.soak = null;
    const n = hit.length;
    if (!n) { G.toast('💥 Nobody shared the Heart of Embers!', true); aliveUnits().forEach((u) => pctHit(u, 3, null, 'heart-unsoaked')); }
    else hit.forEach((u) => pctHit(u, 0.6 * Math.pow(n, -0.7), null, 'heart'));
    I.burst({ x: s.x, y: 0, z: s.z }, 0xffc84a, 40, 10, 0.3); I.ring({ x: s.x, y: 0, z: s.z }, 4.5, 0xffc84a, 0.8, 1);
  }, { color: 0xffc23a, icon: '💛' });
  // the soak circle is NOT a hazard: remove it from the dodge list
  const h = C.hazards[C.hazards.length - 1]; if (h) h.until = 0;
}
function spawnPylons(hpPct = 1) {
  const A = arena(), e = R.boss;
  const hp = Math.round(e.maxHp * 0.015 * hpPct);
  R.pylons = A.pylons.map((p) => {
    const m = I.spawnMob('ember_pylon', BOSS_LVL - 1, { x: p.x, z: p.z, r: 0 }, { respawn: 1e9 });
    m.pos.set(p.x, I.groundY(p.x, p.z), p.z); m.summoned = true; m.raidPylon = true; m.maxHp = m.hp = hp; m.st.speed = 0; m.st.eva = Math.round(m.st.eva * 0.5); m.st.def = Math.round(m.st.def * 0.6); m.pulseT = GT() + rand(4, 9); m.target = 'player';
    I.burst(m.pos, 0xff6a1a, 20, 6); return m;
  });
}
function takeOff(e, again) {
  R.sky = { up: true, landed: false, returnT: 0, t0: GT(), again: !!again };
  act(e, 'takeoff', 2); R.cast = { name: again ? 'Vyrnax takes flight again!' : 'Vyrnax takes to the sky!', t: 0, dur: 2, icon: '🦅' };
  spawnPylons(again ? 0.7 : 1);
  I.world()?.setRaidPhase?.(2);
  R.cd.meteor = GT() + 3; R.cd.dive = GT() + 8;
  G.toast('🦅 <b>Vyrnax takes flight!</b><br><span style="font-size:14px">Destroy the 4 Ember Pylons to bring it down</span>', true);
}
function crash(e) {
  R.sky.up = false; R.sky.landT = GT();
  const A = arena(); e.pos.x = A.center.x; e.pos.z = A.center.z;
  act(e, 'land', 1.5); e.stun = 6; G.debuffVal; // stunned on the ground
  (e.debuffs ||= []).push({ type: 'brk', pct: 0.3, until: now() + 9 });
  I.burst(e.pos, 0xff6a1a, 40, 10, 0.5); I.ring(e.pos, 8, 0xff6a1a, 0.8, 1);
  G.toast('💥 <b>Vyrnax crashes down!</b> It takes +30% damage for a few seconds', true);
  R.cd.claw = GT() + 10; R.cd.breath = GT() + 9; R.cd.meteor = GT() + 10;
}

// ---------- boss AI (RAID.ai hook) ----------
function bossAI(e, dt, t) {
  const MON = I.MON, A = arena();
  const anim = (o) => MON.animateMonster?.(e.mesh, { t: t + e.anim.t, moving: false, atk: e.anim.atk, action: e.anim.action, flying: !!R.sky?.up, enraged: R.phase >= 3, hit: e.hitT ? Math.max(0, 1 - (now() - e.hitT) / 0.3) : 0, dead: e.dead, deadT: e.deadT, ...o });
  if (e.dead) { e.deadT += dt; anim({}); return; }
  if (e.anim.atk > 0) { e.anim.atk += dt * (e.anim.rate || 2); if (e.anim.atk >= 1) { e.anim.atk = 0; e.anim.action = null; } }
  e.returning = false;
  I.tickDebuffs(e); if (e.dead) return;
  const units = aliveUnits();
  // engage: anyone close, or it was hit
  if (!R.engaged) {
    e.hp = Math.max(e.hp, 1);
    const near = units.some((u) => d2(u.pos, e.pos) < 18) || e.hp < e.maxHp;
    if (near) engage(e); else { e.target = null; anim({ moving: false }); return; }
  }
  R.t += dt; e.target = 'player'; e.raidEngaged = true;
  // immune while the pylons shield it
  const shielded = R.sky?.up && R.pylons.some((p) => !p.dead);
  if (shielded) { e.hp = Math.max(e.hp, R.lockHp || e.hp); e.st.def = 1e9; } else if (e.st.def > 1e8) bossStats(e);
  if (!shielded) R.lockHp = e.hp;
  // wipe / leash
  const inA = units.filter((u) => inArena(u, 10));
  if (!inA.length) { R.wipeT = (R.wipeT || 0) + dt; const died = GT() - (R.lastDeathT ?? -99) < 30; if (R.wipeT > (died ? 4 : 10)) { endFight(died ? 'wipe' : 'leash'); anim({}); return; } } else R.wipeT = 0;
  // phase transitions (between casts)
  const pct = e.hp / e.maxHp;
  if (!R.cast) {
    if (R.phase === 1 && pct <= 0.7) { R.phase = 2; takeOff(e); }
    else if (R.phase === 2 && pct <= 0.4 && !R.sky?.up) enterEnrage(e);
    else if (R.phase === 2 && R.sky?.up && !R.pylons.some((p) => !p.dead)) crash(e);
    else if (R.phase === 2 && !R.sky?.up && !R.sky?.again && pct <= 0.55 && pct > 0.45) { takeOff(e, true); R.sky.again = true; }
  }
  // hard enrage
  if (R.t > K.enrageMin() * 60) {
    if (!R.hard) { R.hard = true; G.toast('☠️ <b>Cataclysm</b> — Vyrnax\'s fury consumes the caldera!', true); }
    R.hardT = (R.hardT || 0) - dt; if (R.hardT <= 0) { R.hardT = 2; units.forEach((u) => pctHit(u, 0.25, null, 'cataclysm')); I.ring(e.pos, A.radius, 0xff3a1a, 0.8, 1); }
  }
  // P3: shrinking arena
  if (R.phase >= 3 && GT() >= R.cd.shrink) { R.cd.shrink = GT() + 35; R.radius = Math.max(14, (R.radius || A.radius) - 4); I.world()?.setArenaRadius?.(R.radius); G.toast(`🌋 The lava rises! (safe radius ${R.radius} m)`); }
  if (e.stun > 0) { e.stun -= dt; R.cast = null; anim({ moving: false, flying: false }); return; }
  // casting: stand still
  if (R.cast) { R.cast.t += dt; if (R.cast.t >= R.cast.dur) R.cast = null; anim({ moving: false }); faceSmooth(e, dt); return; }
  const tgt = C.topThreat(e);
  let moving = false;
  if (R.sky?.up) { // sky phase: hover near the centre, meteors + dive bombs
    if (R.sky.returnT && GT() > R.sky.returnT) { R.sky.returnT = 0; }
    if (!R.sky.returnT) { const a = GT() * 0.25, hx = A.center.x + Math.cos(a) * 6, hz = A.center.z + Math.sin(a) * 6; moving = moveBoss(e, hx, hz, 6, dt, 0.5); }
    if (GT() >= R.cd.meteor) meteors(e, 2 + Math.floor(units.length / 2));
    else if (GT() >= R.cd.dive) abDive(e);
    anim({ moving });
    return;
  }
  if (!tgt) { anim({}); return; }
  // ground abilities (priority order)
  const behind = units.some((u) => u !== tgt && shapeInside({ kind: 'cone', x: e.pos.x, z: e.pos.z, r: 10, arc: 2.3, yaw: e.yaw + Math.PI })(u.pos.x, u.pos.z));
  if (R.phase >= 3 && GT() >= R.cd.heart) { abHeart(e); anim({}); return; }
  if (R.phase === 1 && GT() >= R.cd.adds) abAdds(e);
  if (behind && GT() >= R.cd.tail) { abTail(e); anim({}); return; }
  if (GT() >= R.cd.claw && d2(tgt.pos, e.pos) < 9) { abClaw(e, tgt); anim({}); return; }
  if (GT() >= R.cd.breath) { abBreath(e, tgt); anim({}); return; }
  if (R.phase === 2 && GT() >= R.cd.meteor) meteors(e, 2);
  // chase + melee bite on the top-threat unit
  const d = d2(tgt.pos, e.pos);
  if (d > e.st.range) moving = moveBoss(e, tgt.pos.x, tgt.pos.z, e.st.speed * (R.phase >= 3 ? 1.3 : 1) * (1 - G.debuffVal(e, 'slow')), dt, e.st.range * 0.8);
  else {
    e.yawT = facing(e, tgt);
    e.atkT -= dt * (R.phase >= 3 ? 1.3 : 1);
    if (e.atkT <= 0) { e.atkT = e.st.atkCd; act(e, 'claw', 0.9); const u = tgt; I.after(0.35, () => { if (!e.dead && d2(u.pos, e.pos) < e.st.range + 2.5) bossHit(u, 0.8 * (1 - G.debuffVal(e, 'weaken'))); }); }
  }
  faceSmooth(e, dt);
  anim({ moving });
}
function faceSmooth(e, dt) {
  if (e.yawT == null) return; let dy = e.yawT - e.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
  e.yaw += clamp(dy, -2.2 * dt, 2.2 * dt);
  e.mesh.rotation.y = e.yaw;
}
function moveBoss(e, x, z, spd, dt, stop) {
  const dx = x - e.pos.x, dz = z - e.pos.z, L = Math.hypot(dx, dz); if (L <= stop) return false;
  const st = Math.min(L - stop, spd * dt); e.pos.x += dx / L * st; e.pos.z += dz / L * st; e.yawT = Math.atan2(dx, dz); e.pos.y = I.groundY(e.pos.x, e.pos.z); return true;
}
function engage(e) {
  R.engaged = true; R.phase = 1; R.t = 0; R.cast = null; R.hard = false; R.radius = arena().radius; R.deaths = [];
  const n = aliveUnits().length; setBossHp(e, n); R.lockHp = e.hp; R.startN = n;
  R.cd = { claw: GT() + 12, breath: GT() + 7, tail: GT() + 4, adds: GT() + 20, meteor: GT() + 99, dive: GT() + 99, heart: 0, shrink: 0 };
  aliveUnits().forEach((u) => part(u));
  C.comps().filter((c) => c.role === 'guardian' && !c.dead).forEach((c) => C.addThreat(e, c, 8000));
  e.engagedAt = Date.now(); I.track?.('raid_pull', { lvl: G.s.level, gs: G.gearScore(), party: n, cls: G.s.cls });
  G.toast('🐉 <b>Emberwyrm Vyrnax</b> awakens!', true);
  const gs = G.gearScore(), rec = recommendedGS(); if (gs < rec * 0.8) G.toast(`⚠️ Gear score ${gs} / recommended ${rec}`);
}
function enterEnrage(e) {
  R.phase = 3; R.sky = null; R.pylons.forEach((p) => { if (!p.dead) I.hurtEnemy(p, 1e9, { src: 'raid' }); });
  I.world()?.setRaidPhase?.(3); R.cd.shrink = GT() + 20; R.cd.heart = GT() + 10;
  act(e, 'roar', 1.5); R.cast = { name: 'Enrage', t: 0, dur: 1.5, icon: '😡' };
  G.toast('😡 <b>Vyrnax is ENRAGED!</b><br><span style="font-size:14px">+30% speed and damage · the lava is rising</span>', true);
}
function endFight(why) {
  const e = R.boss, secs = Math.round(R.t);
  I.track?.('raid_end', { why, secs, phase: R.phase, lvl: G.s?.level, party: R.startN, deaths: R.deaths.length });
  R.last = { why, secs, phase: R.phase, deaths: [...R.deaths], party: [...R.part.values()].map((p) => ({ ...p })), maxHp: e?.maxHp || 0 };
  if (why !== 'kill' && e && !e.dead) {
    G.toast(why === 'wipe' ? '🔥 Vyrnax stands victorious… The wyrm settles back into the magma.' : 'Vyrnax loses interest and returns to its nest.', true);
    e.hp = e.maxHp; e.stun = 0; e.debuffs = []; e.threat = null; e.raidEngaged = false; e.target = null;
    const sp = arena().bossSpawn; e.pos.set(sp.x, I.groundY(sp.x, sp.z), sp.z);
  }
  clearFight();
  // contracts end when a Vyrnax fight ends (gold per fight)
  if (C.comps().length) G.after(why === 'kill' ? 8 : 3, () => C.dismissAll(why === 'kill' ? 'a fine hunt! My contract is fulfilled.' : 'that\'s our contract done — hire us again for another try.'));
  if (e && !e.dead) setBossHp(e, 1);
}

// ---------- loot ----------
const ensureRaid = () => (G.s.raid ||= { embers: 0, kills: 0, mounts: [], killedAt: null, first: null });
function grant(it, src = 'raid') { // telemetry: 'drop' with src + where it went (bag / storage / held)
  const ev = (bag) => I.track?.('drop', { rarity: it.rarity, slot: it.slot, ...(it.slot === 'weapon' ? { wtype: it.wtype } : {}), name: it.name, set: it.jset || it.set, jewel: !!it.unique, lvl: it.lvl, zone: G.s?.zone, src, ...(bag ? { bag } : {}) });
  if (!it) return false;
  if (G.addItem(it)) { const c = it.rarity === 'blue' ? '#4fa3ff' : '#e6e1d6'; G.log(`Looted <b style="color:${c}">${it.name}</b>`); I.pillar(G.p.pos, 0xff8a2a); ev(); return true; }
  if ((G.s.storage || []).some((x, i) => { if (!x) { G.s.storage[i] = it; G.log(`<b>${it.name}</b> was sent to your storage (bag full)`); return true; } return false; })) { ev('storage'); return false; }
  ev('held'); G.holdLoot?.(it); // bag and storage both full: held until a slot frees (was lost)
  return false;
}
export function eligibility(u = G.p) {
  const P = R.part.get(u) || R.last?.party?.find((p) => p.role === 'hero') || { dmg: 0, heal: 0, tank: 0 };
  const maxHp = R.boss?.maxHp || R.last?.maxHp || 1, score = P.dmg + P.heal * 1.0 + P.tank * 1.0;
  return { ok: score >= maxHp * 0.03, pct: +(100 * score / maxHp).toFixed(1), dmg: Math.round(P.dmg), heal: Math.round(P.heal), tank: Math.round(P.tank) };
}
// Raid table (owner 2026-12-12): orange Lv35 weapons for every class, orange shields, Wyrmforged armor, Vyrnax's Hoard accessories;
// weighted toward weapons + accessories. Per-item odds are low (≈ 40 distinct items incl. other classes' gear) → a long chase.
export const RAID_TABLE = { weapon: 32, shield: 8, armor: 22, accessory: 38 };
export function rollRaidPiece(cls) {
  // BUG-32: only items the killer's class can use (no shields for archers/mages, no other-class weapons/armor)
  const W = { ...RAID_TABLE, weapon: RAID_TABLE.weapon * knob('raidLootWeapon', 1) }; if (!SIG_SHIELDS[cls]) delete W.shield;
  const keys = Object.keys(W), tot = keys.reduce((n, k) => n + W[k], 0);
  let x = Math.random() * tot, kind = keys[keys.length - 1]; for (const k of keys) { if ((x -= W[k]) < 0) { kind = k; break; } }
  if (kind === 'weapon') return genSignature(cls, null, 'weapon'); // random weapon type of the class (sword / greatsword / greataxe, mace / hammer, bow / crossbow, staff / wand)
  if (kind === 'shield') return genSignature(cls, null, 'offhand'); // fighter + cleric only
  if (kind === 'armor') return genWyrmforged(cls);
  return genHoard(cls);
}
export function rollRaidLoot(opts = {}) {
  const s = G.s, X = ensureRaid(), lm = K.lootMult() * (opts.lootMult || 1), r = () => Math.random() / lm, out = [];
  X.embers += 1; out.push({ kind: 'embers', n: 1, name: 'Raid Ember' });
  const gold = Math.round((6000 + 250 * s.level) * (I.knob?.('goldMult') ?? 1)); s.gold += gold; out.push({ kind: 'gold', n: gold });
  if (s.level < D.LEVEL_CAP && !s.xpLocked) { const xp = Math.round(D.xpToNext(s.level) * 0.12); G.gainXp(xp, true); out.push({ kind: 'xp', n: xp }); }
  // raid table (owner): 2 pieces guaranteed, a 3rd at 40 %, never more than 3. Weapons rarer than armor/jewelry; 20 % of armor is
  // a random class (v0.16.1: all classes equally likely). Raid Embers + the vendor (your class) are the guaranteed path.
  const n = 2 + (r() < 0.4 ? 1 : 0);
  for (let i = 0; i < n; i++) { const it = rollRaidPiece(pick(Object.keys(D.CLASSES))); /* v0.16.1: class-neutral raid loot */ grant(it); out.push({ kind: 'item', item: it, rare: it.raid === 'signature' }); if (it.raid === 'signature') G.toast(`🌟 <b>${it.name}</b>!`, true); }
  if (r() < 0.01 && !X.mounts.includes(MOUNT.key)) { X.mounts.push(MOUNT.key); out.push({ kind: 'mount', name: MOUNT.name }); G.toast(`🐲 <b>${MOUNT.name}</b> mount unlocked!`, true); }
  return out;
}
export function onKill(e) { // RAID HOOK from killEnemy (instead of the dungeon-boss path)
  const s = G.s, X = ensureRaid();
  R.boss = e; const el = eligibility(); const secs = Math.round(R.t);
  X.kills++; X.killedAt = Date.now(); R.forced = false; if (!X.first) X.first = Date.now(); X.best = Math.min(X.best || 1e9, secs);
  R.forced = false;
  G.toast(`🐉 <b>Emberwyrm Vyrnax is slain!</b><br><span style="font-size:14px">${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} · ${R.deaths.length} fallen</span>`, true);
  I.burst(e.pos, 0xffa040, 60, 12, 2);
  let loot = [];
  if (el.ok) loot = rollRaidLoot(); else G.toast('You did not contribute enough to claim the hoard (3% needed).');
  R.lastLoot = { at: Date.now(), secs, eligible: el, loot };
  I.track?.('raid_kill', { secs, lvl: s.level, cls: s.cls, gs: G.gearScore(), party: R.startN, deaths: R.deaths.length, eligible: el.ok, loot: loot.filter((l) => l.item).map((l) => l.item.name) });
  endFight('kill');
  showLoot(R.lastLoot);
  G.saveNow?.();
  G.after(25, () => { if (R.boss === e) { removeEnt(e); R.boss = null; } });
}
// MP HOOK: the server's Vyrnax instance died and credited this hero (its own lockout allowed it); m.ok = 3 % contribution.
// The game's own raid rewards: kill count + lockout in the save, Re-roll Stones, the raid loot table, the loot window.
// ---- MP HOOK: live raid mirror (server/src/raid_vyrnax.js runs the fight; the raid HUD reads this) ----
const SV = { phase: 0, engaged: false, sky: false, cast: null, radius: null, meter: [], t0: 0 };
const srvRaid = () => !!G.mpServerRaid?.();
const srvBoss = () => G.ents.find((e) => e.srv && e.key === 'vyrnax') || null;
export function serverEvent(m) { // 'raid' messages: phase / engage / sky / crash / arena radius / reset / cast / damage meter
  if (m.engaged) { SV.engaged = true; SV.t0 = GT(); SV.meter = []; }
  if (m.phase != null) SV.phase = m.phase;
  if (m.sky != null) SV.sky = !!m.sky;
  if (m.arena) SV.radius = m.arena;
  if (m.reset) Object.assign(SV, { phase: 0, engaged: false, sky: false, cast: null, radius: null, t0: 0 });
  if (m.cast) SV.cast = { name: m.cast, dur: m.dur || 1.5, t0: GT(), icon: '🔥' };
  if (m.meter) SV.meter = m.meter;
}
function srvState() {
  const b = srvBoss(), enr = K.enrageMin() * 60, t = SV.engaged ? GT() - SV.t0 : 0;
  const live = (k) => G.ents.filter((e) => e.srv && e.key === k && !e.dead).length, pyl = live('ember_pylon');
  const c = SV.cast && GT() - SV.cast.t0 < SV.cast.dur ? { name: SV.cast.name, icon: SV.cast.icon, dur: SV.cast.dur, t: GT() - SV.cast.t0 } : null;
  return { zone: G.s?.zone === ZONE, srv: true, up: !!b && !b.dead, engaged: SV.engaged, phase: SV.phase, phaseName: ['Asleep', 'Phase 1 · Ground', SV.sky ? 'Phase 2 · Sky' : 'Phase 2 · Grounded', 'Phase 3 · Enraged'][SV.phase] || '',
    hp: b ? Math.round(b.hp) : 0, maxHp: b?.maxHp || 0, pct: b ? b.hp / b.maxHp : 0, t: Math.round(t * 10) / 10, enrageIn: Math.max(0, enr - t), hardEnrage: SV.engaged && t > enr,
    cast: c, flying: !!b?.flying, shielded: !!b?.immune, pylons: pyl, adds: live('ember_spawn'), soak: null, arenaRadius: SV.radius || arena().radius, hazards: [],
    gearScore: G.gearScore(), recommendedGS: recommendedGS(), participants: SV.meter.map((p) => ({ name: p.n, role: p.b ? 'bot' : 'hero', dmg: p.d, heal: p.h, tank: p.t })), meter: SV.meter, deaths: [], last: R.last || null, lastLoot: R.lastLoot || null };
}
export function serverKill(m) {
  const X = ensureRaid(), secs = m.secs || 0;
  X.kills++; X.killedAt = Date.now(); if (!X.first) X.first = Date.now(); X.best = Math.min(X.best || 1e9, secs || 1e9);
  G.toast(`🐉 <b>Emberwyrm Vyrnax is slain!</b><br><span style="font-size:14px">${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} · your share ${m.pct ?? 0}%</span>`, true);
  let loot = [];
  if (m.ok) loot = rollRaidLoot(); // (Re-roll Stones: game.js G.mpMobKill, like killEnemy)
  else G.toast('You did not contribute enough to claim the hoard (3% needed).');
  R.lastLoot = { at: Date.now(), secs, eligible: { ok: !!m.ok, pct: m.pct }, loot };
  if (m.party) R.last = { why: 'kill', secs, phase: 3, deaths: [], party: m.party.map((p) => ({ name: p.n, role: p.b ? 'bot' : 'hero', dmg: p.d, heal: p.h, tank: p.t })), maxHp: m.mh || 0 }; // the loot window's damage meter (server numbers)
  I.track?.('raid_kill', { secs, lvl: G.s.level, cls: G.s.cls, srv: 1, eligible: !!m.ok });
  showLoot(R.lastLoot); G.saveNow?.();
}
export function onHit(e, dmg, o) { // RAID HOOK from hurtEnemy (every damage tick on a monster)
  if (o.src === 'raid' || o.proc) return;
  if (o.src && o.src !== G.p) return; // companions report their own damage
  if (e.raidBoss || e.raidAdd || e.raidPylon) part(G.p).dmg += dmg;
  if (e.kind === 'mob') C.addThreat(e, G.p, dmg);
  // procs: signature weapon ignite on crit; Wyrmforged 4-piece "Wyrmfire"
  if (o.crit && !o.dot && !e.dead) {
    if (G.s.equip.weapon?.proc === 'ignite') I.applyEffects(e, { dot: 0.3, dotType: 'burn', dotDur: 4 }, G.st.atk);
    const wf = G.st.bonusSets?.active?.find((b) => b.key === 'wyrmforged');
    if (wf && wf.n >= 4 && (G._wyrmfireT || 0) <= now()) {
      G._wyrmfireT = now() + 6; I.ring(e.pos, 4, 0xff7a2a, 0.5, 1); I.burst(e.pos, 0xff7a2a, 16, 6, 0.6);
      for (const x of G.ents) if ((x.kind === 'mob' || x.kind === 'rival') && !x.dead && d2(x.pos, e.pos) < 4.5) I.hurtEnemy(x, G.st.spell * 1.5 * (1 + G.st.dmgPct / 100), { proc: true });
    }
  }
}

// ---------- recommended gear score (per class: full PvP bracket-4 set + jewelry +5, green Lv35 weapon +5) ----------
const REC = {};
export function recommendedGS(cls = G.s?.cls || 'fighter') {
  if (!REC[cls]) {
    let sum = 0; const N = 6;
    for (let k = 0; k < N; k++) {
      const eq = [genItem({ slot: 'weapon', rarity: 'green', lvl: 35, cls, wtype: D.CLASS_WTYPES[cls]?.[0] }), ...['helmet', 'top', 'pants', 'boots', 'necklace', 'earring', 'ring', 'ring'].map((sl) => genPvpPiece(cls, 4, sl))];
      if (cls === 'fighter' || cls === 'cleric') eq.push(genShield({ lvl: 35, rarity: 'green' })); // loot v2: separate shield slot
      eq.forEach((it) => { it.plus = 5; }); sum += eq.reduce((n, it) => n + itemGS(it), 0);
    }
    REC[cls] = Math.round(sum / N / 10) * 10;
  }
  return Math.round(REC[cls] * K.recGsPct());
}

// ---------- vendor (Raid Embers) ----------
export function shop() {
  const X = ensureRaid(), cls = G.s.cls;
  return VENDOR.map((v) => { const item = v.set === 'wyrmforged' ? genWyrmforged(cls, v.slot) : genHoard(cls, v.slot); return { ...v, setName: D.JEWEL_SETS[v.set].name, name: item.name, item, ok: X.embers >= v.cost, reason: X.embers >= v.cost ? '' : `Needs ${v.cost} Raid Embers` }; });
}
export function buy(id) {
  const X = ensureRaid(), v = VENDOR.find((x) => x.id === id); if (!v) return { ok: false, reason: 'Unknown item' };
  if (!G._raidShopAnywhere && !G.ents.some((e) => e.kind === 'npc' && e.id === 'raidvendor' && d2(e.pos, G.p.pos) < 8)) return { ok: false, reason: 'Visit the Ember-Warden at the caldera camp' };
  if (X.embers < v.cost) return { ok: false, reason: `Needs ${v.cost} Raid Embers` };
  const it = v.set === 'wyrmforged' ? genWyrmforged(G.s.cls, v.slot) : genHoard(G.s.cls, v.slot);
  if (!G.addItem(it)) return { ok: false, reason: 'Your bag is full' };
  X.embers -= v.cost; G.log(`Bought <b style="color:#4fa3ff">${it.name}</b> for ${v.cost} Raid Embers`);
  I.track?.('raid_buy', { id, cost: v.cost, lvl: G.s.level }); G.saveNow?.();
  return { ok: true, item: it };
}

// ---------- companions in the raid: priorities + positions ----------
function raidPriority(c, foes) {
  const R0 = C.ROLES[c.role];
  if (R.sky?.up) { // break the pylons (melee: nearest, ranged: lowest)
    const py = R.pylons.filter((p) => !p.dead); if (py.length && c.role !== 'lightbinder') return py.sort((a, b) => d2(a.pos, c.pos) - d2(b.pos, c.pos))[0];
  }
  if (c.role === 'guardian') { const add = R.adds.find((a) => !a.dead && C.topThreat(a) !== c); if (add) return add; return R.boss && !R.boss.dead && R.engaged ? R.boss : null; }
  if (R0.cls === 'archer' || c.role === 'spellblade') { const add = R.adds.filter((a) => !a.dead).sort((a, b) => a.hp - b.hp)[0]; if (add && (c.role === 'ranger' || d2(add.pos, c.pos) < 10)) return add; }
  return R.boss && !R.boss.dead && R.engaged ? R.boss : null;
}
function raidPosHint(c, e) {
  if (R.soak && C.alive(c)) { // Heart of Embers: companions with enough skill run into the soak
    let j = R.soak.joins.get(c); if (j == null) { j = Math.random() < 0.55 + 0.45 * C.CFG.skill(); R.soak.joins.set(c, j); }
    if (j) { const a = (C.ROLE_KEYS.indexOf(c.role) / 4) * Math.PI * 2; return { x: R.soak.x + Math.cos(a) * 1.6, z: R.soak.z + Math.sin(a) * 1.6 }; }
  }
  if (!e?.raidBoss || R.sky?.up) return null;
  const R0 = C.ROLES[c.role], fy = e.yaw;
  let ang, dist;
  if (c.role === 'guardian') { ang = fy; dist = 4.6; }
  else if (R0.melee) { ang = fy + (Math.sin(e.yaw * 3 + c.name.length) > 0 ? 1 : -1) * Math.PI / 2; dist = 5; }
  else { ang = fy + (c.role === 'ranger' ? 1.2 : -1.25); dist = c.role === 'ranger' ? 12 : 11; }
  const x = e.pos.x + Math.sin(ang) * dist, z = e.pos.z + Math.cos(ang) * dist;
  if (Math.hypot(c.pos.x - x, c.pos.z - z) < 1.5) return null;
  return { x, z };
}

// =====================================================================================================
// HOOKS
// =====================================================================================================
export function ai(e, dt, t) { // RAID HOOK at the top of updateEnemy: return true = handled here
  if (!I) return false;
  if (e.kind === 'companion') { C.update(e, dt, t); return true; }
  if (e.raidBoss) { bossAI(e, dt, t); return true; }
  if (e.raidPylon) { pylonAI(e, dt, t); return true; }
  if (e.dead || e.kind !== 'mob') return false;
  if (e.raidAdd) {
    e.returning = false; e.target = 'player';
    const u = C.topThreat(e) || aliveUnits().sort((a, b) => d2(a.pos, e.pos) - d2(b.pos, e.pos))[0];
    if (u) C.mobChase(e, u, dt, t); else I.MON.animateMonster?.(e.mesh, { t, moving: false, atk: 0 });
    return true;
  }
  // field monsters: fight the companion with the highest threat
  if (e.target === 'player' && !e.returning && e.threat?.size && C.comps().length) {
    const u = C.topThreat(e);
    if (u && u !== G.p) {
      if (e.aggroPt && Math.hypot(G.p.pos.x - e.aggroPt.x, G.p.pos.z - e.aggroPt.z) > 34) return false; // leash as usual
      C.mobChase(e, u, dt, t); return true;
    }
  }
  return false;
}
function pylonAI(e, dt, t) {
  const MON = I.MON;
  if (e.dead) { e.deadT += dt; MON.animateMonster?.(e.mesh, { t, dead: true, deadT: e.deadT }); return; }
  e.returning = false; e.target = 'player'; I.tickDebuffs(e);
  const b = R.boss, beamTo = b && !b.dead && R.sky?.up ? new THREE.Vector3(b.pos.x, b.pos.y + 9, b.pos.z) : null;
  if (R.engaged && GT() >= e.pulseT) { e.pulseT = GT() + rand(8, 10); telegraph({ kind: 'circle', x: e.pos.x, z: e.pos.z, r: 5 }, 1.5, null, (hit) => { hit.forEach((u) => bossHit(u, 1.1, { sure: true, by: 'pylon' })); I.ring(e.pos, 5, 0xff6a1a, 0.5, 1); }, { cast: false }); }
  MON.animateMonster?.(e.mesh, { t: t + e.anim.t, beamTo, hit: e.hitT ? Math.max(0, 1 - (now() - e.hitT) / 0.3) : 0 });
}
let heroWasDead = false;
let schedT = 0, lavaT = 0, burnT = 0, uiT = 0, potSeen = 0;
export function tick(dt, t) { // RAID HOOK in the main loop (after entities)
  if (!I || !G.s || !G.p) return;
  C.tick(dt);
  runPending();
  schedT -= dt; if (schedT <= 0) { schedT = 1; scheduleTick(); }
  const inRaid = G.s.zone === ZONE;
  // burn DoT on the hero
  const p = G.p;
  if (p.burn) { if (p.dead || p.burn.until <= GT()) p.burn = null; else if (GT() >= p.burn.next) { p.burn.next += 1; const d = C.trueDamage(p, p.burn.dps, p.burn.src, 'burn'); part(p).tank += d; } }
  if (inRaid) {
    // lava rivers / rising ring: % max HP per second
    lavaT -= dt; if (lavaT <= 0 && !srvRaid()) { lavaT = 0.5; const W = I.world(); if (W?.lavaAt) for (const u of aliveUnits()) if (W.lavaAt(u.pos.x, u.pos.z)) { pctHit(u, (R.phase >= 3 ? 0.08 : 0.05) * 0.5, 'lava', 'lava'); if (u === p && !p._lavaWarn) { p._lavaWarn = 1; G.toast('🔥 You are standing in lava!'); } } }
    // "Ember haze": potion cooldown in the caldera
    if (G.potCd > potSeen + 0.5 && G.potCd - now() < 1.5) G.potCd = now() + K.potCd();
    potSeen = G.potCd;
    if (p.dead) { const b = document.getElementById('btnRespawn'); if (b && b.textContent !== 'Respawn at camp') b.textContent = 'Respawn at camp'; }
  }
  if (p.dead && !heroWasDead && R.engaged) { R.deaths.push({ name: G.s.name, role: 'hero', t: Math.round(R.t), by: p._by || '?' }); R.lastDeathT = GT(); }
  heroWasDead = p.dead;
  bot(dt);
  uiT -= dt; if (uiT <= 0) { uiT = 0.15; renderUi(); }
}
export function openNpc(id) { // RAID HOOK in openNpc: our NPCs open the raid panels (placeholder UI until ui.js has them)
  if (id === 'mercenary' || id === 'raidmerc' || D.NPCS[id]?.services?.includes('mercs')) { /* incl. field-camp captains (gameplay) */ if (G.onRaidPanel?.('mercs', id)) return true; openPanel('mercs'); return true; }
  if (id === 'raidvendor') { if (G.onRaidPanel?.('vendor', id)) return true; openPanel('vendor'); return true; }
  return false;
}

// =====================================================================================================
// TEST / DEBUG: hero autopilot ("bot") — dodges telegraphs, soaks, kills pylons, uses skills + potions
// =====================================================================================================
export const BOT = { on: false, dodge: 1, react: 0.12, potPct: 0.5, autoRespawn: true, flank: true };
let botDodge = null, botT = 0, botDeadT = 0;
function joy(dx, dz) { const L = Math.hypot(dx, dz); if (L < 0.01) { G.input.jx = G.input.jy = 0; return; } dx /= L; dz /= L; const y = G.cam.yaw, fx = -Math.sin(y), fz = -Math.cos(y), rx = Math.cos(y), rz = -Math.sin(y); G.input.jx = dx * rx + dz * rz; G.input.jy = -(dx * fx + dz * fz); }
function bot(dt) {
  if (!BOT.on || !G.p) return;
  const p = G.p;
  if (p.dead) { G.input.jx = G.input.jy = 0; botDeadT += dt; if (BOT.autoRespawn && botDeadT > 4) { botDeadT = 0; G.respawn(); } return; }
  botDeadT = 0;
  // 1) dodge
  if (botDodge && (botDodge.until < GT() || Math.hypot(p.pos.x - botDodge.x, p.pos.z - botDodge.z) < 0.5)) botDodge = null;
  if (!botDodge) {
    let h = C.inHazard(p.pos.x, p.pos.z, p);
    if (h && R.soak && (h.kind === 'lava' || (h.until || 0) > R.soak.until)) h = null; // the soak matters more than a little lava
    // owner (12-13): take some lava damage to get to (and hit) a pylon / add / the boss, as long as HP is healthy
    if (h && h.kind === 'lava' && G.target && !G.target.dead && p.hp > p.maxHp * (G.target.raidPylon ? 0.35 : 0.55)) h = null;
    if (h) { const key = h.id || 'lava'; botSeen.has(key) || botSeen.set(key, Math.random() < BOT.dodge ? GT() + BOT.react : 1e9); if (botSeen.get(key) <= GT()) { const ep = C.escapePoint(p, false, R.soak || (R.boss && !R.sky?.up ? R.boss.pos : null)); if (ep) botDodge = { ...ep, until: GT() + 2 }; } }
    if (botSeen.size > 80) botSeen = new Map([...botSeen].slice(-40));
  }
  let mv = botDodge;
  // 2) soak the Heart of Embers
  const soaking = R.soak && !botDodge;
  if (soaking && Math.hypot(p.pos.x - R.soak.x, p.pos.z - R.soak.z) > R.soak.r * 0.45) mv = { x: R.soak.x, z: R.soak.z };
  // 3) target
  const foes = raidFoes(), tgt = (R.sky?.up && R.pylons.filter((x) => !x.dead).sort((a, b) => d2(a.pos, p.pos) - d2(b.pos, p.pos))[0])
    || R.adds.filter((a) => !a.dead && d2(a.pos, p.pos) < 14).sort((a, b) => d2(a.pos, p.pos) - d2(b.pos, p.pos))[0]
    || (R.boss && !R.boss.dead && (R.boss.raidEngaged || inArena(p, 15)) ? R.boss : null) || foes[0] || null;
  if (tgt && G.target !== tgt) G.target = tgt;
  if (tgt) p.auto = !soaking || d2(p.pos, tgt.pos) <= (G.st.range || 3) + 0.3; // don't chase out of the soak
  // 4) positioning vs the boss: ranged kite when it targets us; melee to its flank when someone else tanks
  const b = R.boss;
  if (!mv && b && tgt === b && !b.dead && !R.sky?.up && !R.cast) {
    const ranged = (G.st.range || 3) > 5, onMe = C.topThreat(b) === p, d = d2(p.pos, b.pos);
    if (ranged && onMe && d < 10) { // kite in a circle around the arena centre, away from the boss
      const A = arena(), cx = p.pos.x - A.center.x, cz = p.pos.z - A.center.z, L = Math.hypot(cx, cz) || 1, rr = Math.min(R.radius || A.radius, A.radius) * 0.6;
      const tx = -cz / L, tz = cx / L, sgn = (tx * (p.pos.x - b.pos.x) + tz * (p.pos.z - b.pos.z)) >= 0 ? 1 : -1;
      mv = { x: A.center.x + cx / L * rr + tx * sgn * 6, z: A.center.z + cz / L * rr + tz * sgn * 6 };
    }
    else if (!ranged && !onMe && BOT.flank) { const rel = angD(Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z), b.yaw); if (rel < 0.8 || rel > 2.0) { const s = Math.sin(b.yaw * 2) > 0 ? 1 : -1, a = b.yaw + s * Math.PI / 2; mv = { x: b.pos.x + Math.sin(a) * 4.5, z: b.pos.z + Math.cos(a) * 4.5 }; } }
    if (mv && C.inHazard(mv.x, mv.z, p)?.kind !== 'lava' && C.inHazard(mv.x, mv.z, p)) mv = null; // telegraphs block a reposition; lava alone doesn't
  }
  if (mv) joy(mv.x - p.pos.x, mv.z - p.pos.z); else { G.input.jx = G.input.jy = 0; }
  // 5) potions
  if (p.hp < p.maxHp * (R.soak ? 0.95 : BOT.potPct)) G.usePot('h');
  if (p.mp < p.maxMp * 0.25) G.usePot('m');
  // 6) skills (one per 0.3 s)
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
let botSeen = new Map();

// =====================================================================================================
// PLACEHOLDER UI (boss frame, party frames, hire panel, raid vendor, loot window). ui.js can replace it:
// set G.raidUiReady = true to hide these and read G.raid.state() / G.companions.list() instead.
// =====================================================================================================
let uiEl = null;
function css() {
  if (document.getElementById('raidCss')) return;
  const s = document.createElement('style'); s.id = 'raidCss';
  s.textContent = `#raidBoss{position:fixed;left:50%;top:max(6px,env(safe-area-inset-top));transform:translateX(-50%);width:min(440px,60vw);z-index:30;pointer-events:none;font:600 12px system-ui;color:#ffe6cc;text-shadow:0 1px 2px #000}
#raidBoss .bn{display:flex;justify-content:space-between}#raidBoss .bar{height:12px;background:#2a0e08cc;border:1px solid #ff8a4a;border-radius:6px;overflow:hidden;margin:2px 0}#raidBoss .hp{height:100%;background:linear-gradient(90deg,#ff3a1a,#ffa040)}
#raidBoss .cb{height:8px;background:#0008;border:1px solid #ffc84a88;border-radius:4px;overflow:hidden}#raidBoss .cf{height:100%;background:#ffc84a}
#raidParty{position:fixed;left:max(8px,env(safe-area-inset-left));top:96px;z-index:30;pointer-events:none;font:600 11px system-ui;color:#e8f8e0;text-shadow:0 1px 2px #000;width:130px}
#raidParty .m{margin-bottom:4px}#raidParty .bar{height:6px;background:#0008;border-radius:3px;overflow:hidden}#raidParty .hp{height:100%;background:#5fd068}#raidParty .dead{opacity:.45}
#raidPanel{position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:#0008}#raidPanel .box{background:#1e1410;border:2px solid #c88a3a;border-radius:12px;padding:12px;max-width:min(520px,92vw);max-height:84vh;overflow:auto;color:#f2e6d0;font:14px system-ui}
#raidPanel .row{display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #ffffff14}#raidPanel .row div{flex:1}#raidPanel small{color:#b8a890}#raidPanel button{background:#c86a2a;color:#fff;border:0;border-radius:8px;padding:8px 12px;font-weight:700}#raidPanel button[disabled]{opacity:.4}`;
  document.head.appendChild(s);
}
function ensureEl(id) { let el = document.getElementById(id); if (!el) { css(); el = document.createElement('div'); el.id = id; document.body.appendChild(el); } return el; }
const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function renderUi() {
  if (G.raidUiReady || !G.running) { document.getElementById('raidBoss')?.remove(); document.getElementById('raidParty')?.remove(); return; }
  const b = R.boss, show = G.s.zone === ZONE && b && !b.dead && (R.engaged || d2(b.pos, G.p.pos) < 40);
  const bf = ensureEl('raidBoss'); bf.style.display = show ? '' : 'none';
  if (show) {
    const st = API.state(), c = st.cast;
    bf.innerHTML = `<div class="bn"><span>🐉 ${b.name} · Lv ${BOSS_LVL}</span><span>${st.phaseName}${R.engaged ? ' · ' + fmtT(st.enrageIn) : ''}</span></div><div class="bar"><div class="hp" style="width:${(100 * b.hp / b.maxHp).toFixed(1)}%"></div></div>
<div class="bn"><span>${(100 * b.hp / b.maxHp).toFixed(1)}%${st.shielded ? ' · 🛡️ shielded by pylons' : ''}</span><span>GS ${st.gearScore} / rec. ${st.recommendedGS}</span></div>${c ? `<div class="bn"><span>${c.icon} ${c.name}</span><span>${Math.max(0, c.dur - c.t).toFixed(1)}s</span></div><div class="cb"><div class="cf" style="width:${(100 * c.t / c.dur).toFixed(0)}%"></div></div>` : ''}`;
  }
  const L = C.list(), pf = ensureEl('raidParty'); pf.style.display = L.length ? '' : 'none';
  if (L.length) pf.innerHTML = L.map((m) => `<div class="m ${m.dead ? 'dead' : ''}">${m.icon} ${m.name}${m.dead ? ' ✝' : ''}<div class="bar"><div class="hp" style="width:${m.maxHp ? (100 * m.hp / m.maxHp).toFixed(0) : 0}%"></div></div></div>`).join('');
}
export function openPanel(kind) {
  const el = ensureEl('raidPanel'); el.style.display = 'flex';
  const draw = () => {
    let h = '';
    if (kind === 'mercs') {
      const L = C.list();
      h += `<b style="font-size:17px">⚔️ Mercenaries</b><br><small>Up to ${C.MAX_HIRES} companions · level = yours · contract ${C.CFG.contractMin()} min or one Vyrnax fight · Gold: ${G.s.gold}</small>`;
      h += C.roster().map((r) => `<div class="row"><span style="font-size:22px">${r.icon}</span><div><b>${r.name}</b> <small>${r.desc}</small></div>${r.hired ? `<button data-a="dismiss" data-r="${r.role}">Dismiss</button>` : `<button data-a="hire" data-r="${r.role}" ${r.ok ? '' : 'disabled'}>${r.cost}g</button>`}</div>`).join('');
      if (L.some((m) => m.dead)) h += `<div class="row"><div>Fallen companions</div><button data-a="revive">Revive</button></div>`;
    } else if (kind === 'vendor') {
      const X = ensureRaid();
      h += `<b style="font-size:17px">🔥 Ember-Warden</b><br><small>Raid Embers: <b>${X.embers}</b> · Vyrnax kills: ${X.kills}</small>`;
      h += shop().map((v) => `<div class="row"><div><b style="color:#4fa3ff">${v.name}</b> <small>${v.setName} · ${D.SLOT_NAMES[v.slot] || 'Ring'}</small></div><button data-a="buy" data-r="${v.id}" ${v.ok ? '' : 'disabled'}>${v.cost} 🔥</button></div>`).join('');
    } else if (kind === 'loot') {
      const LL = R.lastLoot; h += `<b style="font-size:17px">🐉 Vyrnax's Hoard</b><br><small>${LL ? `Kill time ${fmtT(LL.secs)} · your share ${LL.eligible.pct}%` : ''}</small>`;
      h += (LL?.loot || []).map((l) => `<div class="row"><div>${l.kind === 'item' ? `<b style="color:#4fa3ff">${l.item.name}</b>` : l.kind === 'gold' ? `🪙 ${l.n} gold` : l.kind === 'xp' ? `✨ ${l.n} XP` : l.kind === 'embers' ? '🔥 Raid Ember' : l.kind === 'mount' ? `🐲 ${l.name}` : `🏆 Title: ${l.name}`}</div></div>`).join('') || '<p>Nothing this time.</p>';
    }
    el.innerHTML = `<div class="box">${h}<div style="text-align:right;margin-top:8px"><button data-a="close">Close</button></div></div>`;
  };
  el.onclick = (ev) => {
    const a = ev.target.dataset?.a; if (ev.target === el || a === 'close') { el.style.display = 'none'; return; }
    if (!a) return; let r = null;
    if (a === 'hire') r = C.hire(ev.target.dataset.r); if (a === 'dismiss') C.dismiss(ev.target.dataset.r, 'dismissed.'); if (a === 'revive') C.revive();
    if (a === 'buy') r = buy(ev.target.dataset.r);
    if (r && !r.ok) G.toast(r.reason);
    draw();
  };
  draw();
}
function showLoot(L) { if (G.onRaidLoot?.(L)) return; if (!G.raidUiReady && !BOT.on) openPanel('loot'); }

// =====================================================================================================
// PUBLIC API (G.raid, G.companions) — see tools/CONTRACT-raid.md
// =====================================================================================================
const API = {
  schedule, recommendedGS, shop, buy, eligibility, BOT, K, ROLES: C.ROLES, BOSS_LVL,
  forceSpawn() { R.forced = true; if (G.s.zone === ZONE && !R.boss) spawnBoss(); return !!R.boss || G.s.zone !== ZONE; },
  reset() { if (R.engaged) endFight('reset'); despawnBoss(); R.forced = false; },
  boss: () => (srvRaid() ? srvBoss() : R.boss),
  debugPhase(n) { const b = R.boss; if (!b || !R.engaged) return false; if (n === 2) { b.hp = b.maxHp * 0.7; R.lockHp = b.hp; } if (n === 3) { R.phase = 2; R.sky = { up: false, landT: GT() }; R.pylons.forEach(removeEnt); R.pylons = []; b.hp = b.maxHp * 0.4; R.lockHp = b.hp; R.cast = null; } return true; },
  state() {
    if (srvRaid()) return srvState(); // MP HOOK: the party's live raid (server mirror)
    const b = R.boss, enr = K.enrageMin() * 60;
    return { zone: G.s?.zone === ZONE, up: !!b && !b.dead, engaged: R.engaged, phase: R.phase, phaseName: ['Asleep', 'Phase 1 · Ground', R.sky?.up ? 'Phase 2 · Sky' : 'Phase 2 · Grounded', 'Phase 3 · Enrage'][R.phase] + (R.hard ? ' · CATACLYSM' : ''),
      hp: b ? Math.round(b.hp) : 0, maxHp: b?.maxHp || 0, pct: b ? b.hp / b.maxHp : 0, t: Math.round(R.t * 10) / 10, enrageIn: Math.max(0, enr - R.t), hardEnrage: !!R.hard,
      cast: R.cast ? { ...R.cast } : null, flying: !!R.sky?.up, shielded: !!(R.sky?.up && R.pylons.some((p) => !p.dead)), pylons: R.pylons.filter((p) => !p.dead).length, adds: R.adds.filter((a) => !a.dead).length,
      soak: R.soak ? { x: R.soak.x, z: R.soak.z, r: R.soak.r } : null, arenaRadius: R.radius || arena().radius, hazards: C.hazards.filter((h) => h.until > GT()).map((h) => ({ id: h.id, kind: h.kind, tank: h.tank, left: +(h.until - GT()).toFixed(2), shape: { ...h.shape } })),
      gearScore: G.gearScore(), recommendedGS: recommendedGS(), participants: [...R.part.values()].map((p) => ({ ...p, dmg: Math.round(p.dmg), heal: Math.round(p.heal), tank: Math.round(p.tank) })), deaths: [...R.deaths], last: R.last || null, lastLoot: R.lastLoot || null };
  },
  telemetry: () => ({ hazardsSeen: decalN }),
  openPanel, rollRaidLoot, serverEvent, genWyrmforged, genHoard, genSignature,
  embers: () => ensureRaid().embers, RAID_TABLE, rollRaidPiece,
  mounts: () => [...ensureRaid().mounts],
};
const CAPI = {
  ROLES: C.ROLES, blessAll: C.blessAll, blessMissing: C.blessMissing, roster: C.roster, list: C.list, hire: C.hire, dismiss: C.dismiss, dismissAll: C.dismissAll, revive: () => C.revive(), cost: C.hireCost, inCombat: C.inCombat,
  ents: () => C.comps(), onZone: () => C.onZone(), relevel: () => C.relevel(), CFG: C.CFG, open: () => openPanel('mercs'),
};
