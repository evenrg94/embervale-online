// Embervale Online — hired AI companions (owner: raid engineer). Used by raid.js; works in every PvE zone (not in PvP).
// Roles: Guardian (tank: taunt/threat, high HP/def), Lightbinder (healer: heals lowest, cleanses burns), Ranger + Spellblade (DPS).
// Companions are G.ents entries with kind 'companion'. game.js calls RAID.ai(e) at the top of updateEnemy (RAID HOOK), which
// routes companions here and lets monsters whose top threat is a companion attack it (threat tables: e.threat = Map(unit -> value)).
import * as THREE from 'three';
import * as D from './data.js';
import { state as G, computeStats, genItem, genPvpPiece, genShield, hitChance, rand, pick, clamp, migrateEnh, blessStats, skillAt, BLESSINGS } from './items.js';
import { LEGENDS } from './legends.js';

let I = null; // game.js internals (RAID.init)
export function init(int) { I = int; }
const now = () => performance.now() / 1000;
const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const knob = (k, def) => { const v = I?.knobs?.()[k]; return typeof v === 'number' && isFinite(v) && v >= 0 ? v : def; };

// ---------- tuning (overridable live via Net.knobs / game_knobs) ----------
export const CFG = {
  skill: () => knob('compSkill', 0.7), // 0..1: chance to react to a telegraph in time, reaction speed, Shield Wall timing
  dmg: () => knob('compDmgMult', 1), // companion damage multiplier
  hp: () => knob('compHpMult', 1),
  gearPlus: () => Math.round(knob('compGearPlus', 3)), // assumed enhancement of their set-quality kit
  cost: () => knob('compCostMult', 1),
  contractMin: () => knob('compContractMin', 30),
};
export const ROLES = {
  guardian: { name: 'Guardian', icon: '🛡️', cls: 'fighter', wtype: 'sword_shield', melee: true, range: 3.2, hpMul: 1.5, defMul: 1.3, dmgMul: 0.8, threatMul: 5, alloc: { end: 3, str: 2 },
    color: 0x3a5ab0, pants: 0x2a3a5a, trim: 0xd8dce8, cape: 0x1a2a6a, glow: 0x6ab0ff, names: ['Brannoc', 'Hildra', 'Torvane', 'Osk'], desc: 'Tank. Taunts, holds the boss, Shield Wall on big hits.' },
  lightbinder: { name: 'Lightbinder', icon: '✨', cls: 'cleric', wtype: 'mace', range: 12, hpMul: 1.05, defMul: 1, dmgMul: 0.45, threatMul: 1, alloc: { spr: 3, end: 2 },
    color: 0xf2ecd8, pants: 0x8a7a5a, trim: 0xffc84a, cape: 0xe8c860, glow: 0xffe28a, names: ['Ilse', 'Maelis', 'Corin', 'Sefa'], desc: 'Healer. Heals the lowest ally, cleanses burns.' },
  ranger: { name: 'Ranger', icon: '🏹', cls: 'archer', wtype: 'bow', range: 14, hpMul: 1, defMul: 1, dmgMul: 1.5, threatMul: 0.7, alloc: { str: 2, dex: 2, end: 1 },
    color: 0x3a7a3a, pants: 0x4a3a2a, trim: 0xb07a3a, cape: null, glow: 0x9aff8a, names: ['Wren', 'Kestrel', 'Fen', 'Ashe'], desc: 'Ranged damage. Shoots your target, breaks pylons.' },
  spellblade: { name: 'Spellblade', icon: '🔮', cls: 'fighter', wtype: 'greatsword', melee: true, range: 3.2, hpMul: 1, defMul: 0.9, dmgMul: 1.5, threatMul: 0.7, alloc: { str: 3, end: 1, dex: 1 },
    color: 0x5a2a9a, pants: 0x2a1a3a, trim: 0xff6ad8, cape: 0x3a1a5a, glow: 0xc86aff, names: ['Vael', 'Isolde', 'Ryn', 'Morrow'], desc: 'Melee damage. Arcane blade strikes from the flank.' },
  // Legendary hire (owner 2026-12-14): the real hero Bane with his exact stats, gear and skills. Raid only, hired at the caldera camp, 10x cost.
  bane: { name: 'Legend', icon: '⚔️', cls: 'fighter', wtype: 'greataxe', melee: true, range: 3.2, hpMul: 1, defMul: 1, dmgMul: 1, threatMul: 1.2, alloc: { str: 2, end: 2, dex: 1 },
    legend: 'bane', raidOnly: true, costMul: () => knob('baneCostMult', 10),
    color: 0x7a1a14, pants: 0x2a1a14, trim: 0xffa040, cape: 0x5a0a08, glow: 0xff7a3a, names: ['Bane'], desc: 'Bane the Gladiator — a real hero with his own +10 raid gear, fighting at your level. Raid only.' },
};
// live legend snapshots (fetched from the cloud by I.legend); falls back to the baked copy in legends.js
const LEG_CACHE = {};
const legendSnap = (key) => LEG_CACHE[key] || LEGENDS[key]?.snapshot;
// blessings on companions: c.baseSt is the unblessed sheet; c.st = baseSt + active blessings
function applyBless(c) { const f = c.maxHp ? c.hp / c.maxHp : 1, st = blessStats({ ...c.baseSt }, c.blessings); const gain = Math.max(0, st.maxHp - (c.maxHp || st.maxHp)); c.st = st; c.maxHp = st.maxHp; c.hp = Math.min(c.maxHp, Math.max(c.hp + gain, Math.round(c.maxHp * f) - 0)); }
export function blessAll(key, pct, until) {
  for (const c of comps()) { if (c.dead) continue; c.blessings ||= {}; const cur = c.blessings[key];
    if (!cur || cur.until < Date.now() || cur.pct <= pct) { c.blessings[key] = { pct: Math.max(pct, cur && cur.until > Date.now() ? cur.pct : 0), until }; applyBless(c); } }
}
export function blessMissing(key, within = 60000) { // any living party member without this blessing (or about to lose it)?
  const t = Date.now() + within;
  if (!(G.s?.blessings?.[key]?.until > t)) return true;
  return comps().some((c) => !c.dead && !(c.blessings?.[key]?.until > t));
}
export function refreshLegend(key) {
  if (!I?.legend) return;
  Promise.resolve(I.legend(key)).then((sn) => { if (!sn || !sn.equip) return; LEG_CACHE[key] = sn;
    for (const c of comps()) if (ROLES[c.role]?.legend === key && !c.dead) { c.baseSt = compStats(c.role, c.lvl); applyBless(c); } }).catch(() => {});
}
export const ROLE_KEYS = Object.keys(ROLES);
export const MAX_HIRES = 3;
export const MERC_NPCS = ['mercenary', 'raidmerc', 'colo_merc']; // Thornwick + caldera camp + colosseum antechamber
export const hireCost = (role, lvl = G.s?.level || 1) => Math.round((20 + lvl * lvl * 0.6) * CFG.cost() * (ROLES[role]?.costMul?.() || 1));
export const legendZone = (z = G.s?.zone) => z === 'caldera' || !!D.ZONES[z]?.legends; // raid zones where legends fight (caldera + the Sunken Colosseum)
// knob baneHire (default 1): 0 takes Bane off the hire list, e.g. once enough live players are online (multiplayer, docs/multiplayer.md)
const legendOff = (k) => !!ROLES[k]?.legend && knob('baneHire', 1) === 0;
const offered = (k) => (!ROLES[k].raidOnly || legendZone()) && !legendOff(k); // legends: only at raid camps

// ---------- hazards (telegraphs registered by raid.js) ----------
// {id, kind, inside(x,z)->bool, until (game secs), tank?:bool (tank-buster: Guardian stays), target?:unit}
export const hazards = [];
let GT = 0; // game time (sum of dt), used for hazards/companion timers so G.timeScale works
export const gameTime = () => GT;
export const extra = { safeAt: null, arena: null, onCleanse: null, boss: null, inRaid: false, posHint: null }; // set by raid.js

// ---------- units: the hero (G.p) and companions ----------
export const comps = () => G.ents.filter((e) => e.kind === 'companion');
export const alive = (u) => !!u && !u.dead && (u !== G.p || G.p.hp > 0);
export const units = () => [G.p, ...comps()].filter(Boolean);
export const unitName = (u) => (u === G.p ? G.s.name : u.name);
const st0 = (u) => (u === G.p ? G.st : u.st);

// Bane mirrors the hiring hero's level (owner 12-17: until multiplayer is live; knob baneMirrorLevel=0 restores his real level).
// His gear keeps its rarity, rolls and enhancement; item stats/armor/damage scale with the item-power curve (lvl*6+10), points with level.
export const legendLevel = (sn) => (knob('baneMirrorLevel', 1) && G.s?.level ? G.s.level : sn?.level || 35);
function mirrorLevel(sn, lvl) {
  const from = sn.level || 35, f = (lvl * 6 + 10) / (from * 6 + 10), fp = (lvl - 1) / Math.max(1, from - 1);
  for (const it of Object.values(sn.equip || {})) {
    if (!it) continue; it.lvl = Math.max(1, Math.round((it.lvl || from) + lvl - from));
    for (const k of Object.keys(it.stats || {})) it.stats[k] = Math.round(it.stats[k] * f);
    for (const k of ['armor', 'dmg', 'block']) if (typeof it[k] === 'number' && k !== 'block') it[k] = Math.round(it[k] * f);
    if (it.roll) for (const k of Object.keys(it.roll)) it.roll[k] = it.roll[k].map((v) => Math.round(v * f));
  }
  for (const k of Object.keys(sn.alloc || {})) sn.alloc[k] = Math.round(sn.alloc[k] * fp);
  sn.level = lvl;
}
// ---------- stats: hero formula with set-quality gear (PvP bracket kit + green weapon, +gearPlus) ----------
export function compStats(role, lvl) {
  if (ROLES[role]?.legend) { // exact hero: his own gear, points and skills (formulas/knobs of this build apply)
    const sn = JSON.parse(JSON.stringify(legendSnap(ROLES[role].legend))); for (const it of Object.values(sn.equip || {})) if (it) migrateEnh(it);
    if (lvl && lvl !== sn.level) mirrorLevel(sn, lvl);
    const s = computeStats(sn);
    // owner (12-18): Bane was blowing through content; his own maxed gear is scaled down (knobs baneDmgMult / baneHpMult)
    const dm = knob('baneDmgMult', 0.65), hm = knob('baneHpMult', 0.8);
    return { maxHp: Math.round(s.maxHp * hm), def: s.def, atk: Math.round(s.atk * dm), spell: Math.round(s.spell * dm), heal: s.heal, crit: s.crit, critDmg: s.critDmg, atkSpd: s.atkSpd, aim: s.aim, eva: s.eva, dr: s.dr, dmgPct: s.dmgPct, block: s.block || 0, move: 7.2, range: ROLES[role].range * (s.wrange || 1), res: s.res, pierce: s.pierce || 0, wtype: s.wtype };
  }
  const R = ROLES[role], cls = R.cls, b = lvl <= 9 ? 1 : lvl <= 17 ? 2 : lvl <= 25 ? 3 : 4, plus = CFG.gearPlus();
  const equip = { weapon: genItem({ slot: 'weapon', rarity: 'green', lvl, cls, wtype: R.wtype }) };
  for (const sl of ['helmet', 'top', 'pants', 'boots', 'necklace', 'earring']) equip[sl] = genPvpPiece(cls, b, sl);
  equip.ring1 = genPvpPiece(cls, b, 'ring'); equip.ring2 = genPvpPiece(cls, b, 'ring');
  if (R.wtype === 'sword_shield' && genShield) equip.offhand = genShield({ lvl, rarity: 'green' }); // loot v2: separate shield
  Object.values(equip).forEach((it) => { if (it) it.plus = plus; });
  const alloc = {}; for (const [k, v] of Object.entries(R.alloc)) alloc[k] = v * (lvl - 1);
  const s = computeStats({ cls, level: lvl, equip, alloc, promo: D.promoForLevel(lvl), skills: {} });
  return { maxHp: Math.round(s.maxHp * R.hpMul * CFG.hp()), def: Math.round(s.def * R.defMul), atk: s.atk, spell: s.spell, heal: s.heal, crit: s.crit, critDmg: s.critDmg, atkSpd: s.atkSpd,
    aim: s.aim, eva: s.eva, dr: s.dr, dmgPct: s.dmgPct, block: s.block || 0, move: 7.2, range: R.range * (s.wrange || 1), pierce: s.pierce || 0, wtype: s.wtype };
}

// ---------- hire / contracts (persisted in G.s.mercs = [{role, name, until}]) ----------
const mercs = () => (G.s.mercs ||= []);
export const nearMerc = (r = 8) => G._mercAnywhere || G.ents.some((e) => e.kind === 'npc' && (MERC_NPCS.includes(e.id) || D.NPCS[e.id]?.services?.includes('mercs')) && d2(e.pos, G.p.pos) < r); // + field-camp captains (gameplay)
export function list() {
  return mercs().map((m) => { const e = comps().find((c) => c.role === m.role); return { role: m.role, name: m.name, icon: ROLES[m.role].icon, roleName: ROLES[m.role].name, until: m.until, minsLeft: Math.max(0, Math.ceil((m.until - Date.now()) / 60000)), raid: !!m.raid, hp: e ? Math.round(e.hp) : 0, maxHp: e ? e.maxHp : 0, dead: !!e?.dead, here: !!e }; });
}
export function roster() { // for the hire panel
  const lvl = G.s.level, hired = new Set(mercs().map((m) => m.role));
  return ROLE_KEYS.filter(offered).map((k) => ({ role: k, name: ROLES[k].name, icon: ROLES[k].icon, desc: ROLES[k].desc, cost: hireCost(k, lvl), hired: hired.has(k), ok: !hired.has(k) && mercs().length < MAX_HIRES && G.s.gold >= hireCost(k, lvl) }));
}
export function hire(role) {
  const s = G.s, R = ROLES[role];
  if (!R) return { ok: false, reason: 'Unknown role' };
  if (G.Z?.pvp) return { ok: false, reason: 'Companions do not fight in the Warfront' };
  if (!nearMerc()) return { ok: false, reason: 'Talk to a Mercenary Captain (Thornwick or the Cinder Caldera camp)' };
  if (R.raidOnly && !legendZone(s.zone)) return { ok: false, reason: `${R.names[0]} can only be hired at a raid camp (Cinder Caldera, Sunken Colosseum)` };
  if (legendOff(role)) return { ok: false, reason: `${R.names[0]} is not for hire right now` };
  if (G.mpServerRaid?.() || G.mpServerColo?.()) return { ok: false, reason: 'In the live raid the server\'s champions fill your party — no hire needed' }; // MP HOOK: server bot fill-ins
  if (mercs().some((m) => m.role === role)) return { ok: false, reason: `${R.name} already hired` };
  if (mercs().length >= MAX_HIRES) return { ok: false, reason: `Up to ${MAX_HIRES} companions` };
  const cost = hireCost(role);
  if (s.gold < cost) return { ok: false, reason: `Not enough gold (${cost}g)` };
  s.gold -= cost;
  const m = { role, name: pick(R.names), until: Date.now() + CFG.contractMin() * 60000, raid: legendZone(s.zone) };
  mercs().push(m); spawn(m);
  I.track?.('merc_hire', { role, cost, lvl: s.level, zone: s.zone });
  G.toast(`${R.icon} ${m.name} the ${R.name} joins you`); G.saveNow?.(); G.onCompanions?.();
  return { ok: true, cost, name: m.name };
}
export function dismiss(role, why) {
  const i = mercs().findIndex((m) => m.role === role); if (i < 0) return false;
  const [m] = mercs().splice(i, 1);
  const e = comps().find((c) => c.role === role); if (e) despawnEnt(e);
  if (why) G.log(`${ROLES[role].icon} ${m.name}: ${why}`);
  G.saveNow?.(); G.onCompanions?.(); return true;
}
export function dismissAll(why) { [...mercs()].forEach((m) => dismiss(m.role, why)); }
export function revive(force) {
  let n = 0; if (!force && inCombat()) return 0;
  for (const c of comps()) if (c.dead) { c.dead = false; c.deadT = 0; c.hp = c.maxHp * 0.5; c.burn = null; c.mesh.visible = true; n++; I.burst(c.pos, 0xffe28a, 12, 3); }
  if (n) { G.toast(`Companions revived (${n})`); G.onCompanions?.(); }
  return n;
}

// ---------- spawn / despawn ----------
const HAIR = [0xd8322a, 0xf0c850, 0x1a1420, 0x8a4ad8, 0xd8dce8, 0x5a3a20];
function compLook(role, seed) {
  const R = ROLES[role], C = D.CLASSES[R.cls];
  return { style: R.cls, top: R.color, pants: R.pants, boots: 0x3a2a1a, trim: R.trim, head: C.head, headColor: R.trim, weapon: C.weapon, weaponColor: 0xd0d8e0, weaponGlow: R.glow,
    skin: [0xf1c27d, 0xe0ac69, 0xc68642, 0xffdbac][seed % 4], shoulders: R.cls === 'fighter', armor: C.armor, hair: HAIR[seed % HAIR.length], hairStyle: ['spiky', 'long', 'pony'][seed % 3], seed,
    outline: G.settings?.quality !== 'low', cape: R.cape, gender: seed % 2 ? 'f' : 'm', wtype: R.wtype || null, promo: 1, tier: 3 };
}
export function spawn(m) {
  if (!I || !G.p || G.Z?.pvp) return null;
  if (comps().some((c) => c.role === m.role)) return null;
  const R = ROLES[m.role], seed = [...m.name].reduce((h, c) => h * 31 + c.charCodeAt(0), 7) >>> 0;
  if (R.raidOnly && !legendZone()) return null; // legends only fight in the raids; they wait at the raid camp
  const sn = R.legend ? legendSnap(R.legend) : null, lvl = sn ? legendLevel(sn) : G.s.level;
  if (R.legend) refreshLegend(R.legend);
  const st = compStats(m.role, lvl);
  const mesh = I.buildHero(sn && I.heroLook ? { ...I.heroLook(sn), promo: sn.promo || 0, wtype: sn.equip?.weapon?.wtype || R.wtype, outline: G.settings?.quality !== 'low' } : compLook(m.role, seed));
  const k = ROLE_KEYS.indexOf(m.role), a = G.p.yaw + Math.PI + (k - 1.5) * 0.7;
  const x = G.p.pos.x + Math.sin(a) * 2.5, z = G.p.pos.z + Math.cos(a) * 2.5;
  mesh.position.set(x, I.groundY(x, z), z);
  const e = { kind: 'companion', role: m.role, cls: R.cls, name: m.name, lvl, st, baseSt: st, blessings: {}, mesh, pos: mesh.position, yaw: G.p.yaw, hp: st.maxHp, maxHp: st.maxHp, dead: false, deadT: 0,
    def: { name: m.name, scale: 1, passive: true, companion: true }, anim: { t: rand(0, 9), atk: 0 }, atkT: 1, cds: {}, dmgDone: 0, healDone: 0, tanked: 0, stun: 0, root: 0, debuffs: [] };
  e.plate = I.nameplate(m.name, R.legend ? '#ffb04a' : '#8fe08a', `Lv ${lvl} ${R.legend ? 'Legendary Gladiator' : R.name}`); e.plate.position.y = I.heroPlateY(mesh); mesh.add(e.plate);
  I.scene.add(mesh); G.ents.push(e);
  return e;
}
// hero levelled up (or down) while companions are out: they follow the hero's level (stats + nameplate), keeping their HP share
export function relevel() {
  if (!I || !G.s) return 0; let n = 0;
  for (const c of comps()) {
    const R = ROLES[c.role]; if (!R) continue;
    const sn = R.legend ? legendSnap(R.legend) : null, lvl = sn ? legendLevel(sn) : G.s.level;
    if (lvl === c.lvl) continue;
    const f = c.maxHp ? c.hp / c.maxHp : 1;
    c.lvl = lvl; c.baseSt = compStats(c.role, lvl); c.maxHp = 0; applyBless(c); c.hp = c.dead ? 0 : Math.max(1, Math.round(c.maxHp * f));
    if (c.plate) { c.mesh.remove(c.plate); G.disposeTree?.(c.plate); c.plate = I.nameplate(c.name, R.legend ? '#ffb04a' : '#8fe08a', `Lv ${lvl} ${R.legend ? 'Legendary Gladiator' : R.name}`); c.plate.position.y = I.heroPlateY(c.mesh); c.mesh.add(c.plate); }
    n++;
  }
  return n;
}
function despawnEnt(e) { I.scene.remove(e.mesh); G.ents = G.ents.filter((x) => x !== e); G.disposeTree?.(e.mesh); }
export function onZone() { // after G.loadZone: (re)spawn hired companions near the hero, end expired contracts
  if (!G.s) return;
  const t = Date.now();
  for (const m of [...mercs()]) if (m.until <= t) dismiss(m.role, 'contract ended');
  if (G.Z?.pvp) { if (mercs().length) G.toast('Your companions wait outside the Warfront.'); return; }
  if (G.mpServerRaid?.() || G.mpServerColo?.()) { if (mercs().length) G.toast('Your companions wait at the camp: the party fights with the live raid.'); return; } // MP HOOK: server raid instance (server bots fill empty slots)
  mercs().forEach((m) => spawn(m));
  G.onCompanions?.();
}

// ---------- threat ----------
export function addThreat(e, u, amt) {
  if (!e || e.dead || !u) return;
  const T = (e.threat ||= new Map());
  T.set(u, (T.get(u) || 0) + amt);
}
export function topThreat(e) {
  const T = e.threat; if (!T || !T.size) return G.p;
  let best = null, bv = -1;
  for (const [u, v] of T) { if (!alive(u) || (u !== G.p && !G.ents.includes(u))) { T.delete(u); continue; } if (d2(u.pos, e.pos) > 45) continue; if (v > bv) { bv = v; best = u; } }
  return best || (alive(G.p) ? G.p : null);
}
export function clearThreat(u) { for (const e of G.ents) if (e.threat) e.threat.delete(u); }

// ---------- damage / healing on units ----------
export function trueDamage(u, amt, src, label) { // %-of-max-HP style damage (lava, soak): ignores armor, shields still absorb on the hero
  if (!alive(u) || amt <= 0) return 0;
  amt = Math.round(amt);
  if (u === G.p) {
    if (G.Z?.safe) return 0;
    for (const sh of G.buffs) { if (!(sh.shield > 0) || amt <= 0) continue; const a = Math.min(sh.shield, amt); sh.shield -= a; amt -= a; if (sh.shield <= 0) sh.until = 0; }
    if (amt <= 0) return 0;
    if (G.p.hp - amt <= 0) { I.hurtPlayer(1e9, src, { sure: true }); return amt; }
    G.p.hp -= amt; G.p.hitT = now(); G.p.lastCombat = now(); I.floater(G.p.pos, '-' + amt, 'hurt' + (label ? ' dot burn' : ''));
    return amt;
  }
  return hurtComp(u, amt, src, { sure: true, raw: true, label });
}
export function hurtComp(c, raw, src, o = {}) {
  if (!alive(c)) return 0;
  if (!o.sure && Math.random() > hitChance(src?.st?.aim ?? 100, c.st.eva)) { I.floater(c.pos, 'Dodge', 'miss'); return 0; }
  let dmg = raw;
  if (!o.raw) {
    if (!o.sure && c.st.block && Math.random() * 100 < c.st.block) dmg *= 0.5;
    const lv = src?.lvl || c.lvl;
    dmg = dmg * (1 - c.st.def / (c.st.def + 40 + 14 * lv)) * (1 - (c.st.dr || 0) / 100);
  }
  if (c.wallT > GT) dmg *= 0.4; // Shield Wall
  dmg = Math.max(1, Math.round(dmg * (o.raw ? 1 : rand(0.9, 1.1))));
  c.hp -= dmg; c.tanked += dmg; c.hitT = now();
  if (d2(c.pos, G.p.pos) < 30) I.floater(c.pos, '-' + dmg, o.label ? 'dot burn' : '', 2.4);
  if (c.hp <= 0) dieComp(c, src);
  return dmg;
}
function dieComp(c, src) {
  c.dead = true; c.hp = 0; c.deadT = 0; c.burn = null; clearThreat(c);
  G.log(`<span style="color:#ff9a8a">${ROLES[c.role].icon} ${c.name} has fallen${src?.name ? ' to ' + src.name : ''}.</span>`);
  I.track?.('merc_death', { role: c.role, by: src?.name, zone: G.s.zone, lvl: G.s.level });
  extra.onDeath?.(c, src); G.onCompanions?.();
}
export function heal(u, amt, from) {
  if (!alive(u) || amt <= 0) return 0;
  const tgt = u === G.p ? G.p : u, h = Math.round(Math.min(amt, tgt.maxHp - tgt.hp));
  tgt.hp += h; tgt.healTaken = (tgt.healTaken || 0) + h; // per-unit healing received (raid summary / QA)
  if (h > 0) { I.floater(tgt.pos, '+' + h, 'heal', u === G.p ? 2.6 : 2.4); if (from) { from.healDone += h; extra.onHeal?.(from, h); } }
  return h;
}

// ---------- combat state ----------
export function engagedFoes(r = 32) { // hostile monsters fighting the party near the hero
  const P = G.p.pos, out = [];
  for (const e of G.ents) if ((e.kind === 'mob' || e.kind === 'rival') && !e.dead && !e.returning && (e.target === 'player' || e.raidEngaged) && d2(e.pos, P) < r) out.push(e);
  return out;
}
let combatT = -99;
export function inCombat() { return GT - combatT < 6; }

// ---------- movement ----------
function moveUnit(u, tx, tz, spd, dt, stopR = 0.3) {
  const dx = tx - u.pos.x, dz = tz - u.pos.z, L = Math.hypot(dx, dz);
  if (L <= stopR) return false;
  const step = Math.min(L, spd * dt), W = I.world();
  let nx = u.pos.x + dx / L * step, nz = u.pos.z + dz / L * step;
  if (!W.walkable(nx, nz)) { if (W.walkable(nx, u.pos.z)) nz = u.pos.z; else if (W.walkable(u.pos.x, nz)) nx = u.pos.x; else return false; }
  for (const o of W.obstacles) { const ox = nx - o.x, oz = nz - o.z, d = Math.hypot(ox, oz), r = o.r + 0.45; if (d < r && d > 0.001) { nx = o.x + ox / d * r; nz = o.z + oz / d * r; } }
  if (!W.walkable(nx, nz)) return false;
  // stuck detection: slide around obstacles by trying a sidestep
  const moved = Math.hypot(nx - u.pos.x, nz - u.pos.z);
  if (moved < step * 0.2) { const sx = -dz / L, sz = dx / L, sgn = (u._side ||= Math.random() < 0.5 ? 1 : -1); nx = u.pos.x + sx * step * sgn; nz = u.pos.z + sz * step * sgn; if (!W.walkable(nx, nz)) return false; }
  u.pos.x = nx; u.pos.z = nz; u.yaw = Math.atan2(dx, dz);
  return true;
}
export function inHazard(x, z, u, ignoreTank) {
  for (const h of hazards) if (h.until > GT && (!ignoreTank || !h.tank) && h.inside(x, z)) return h;
  if (extra.safeAt && !extra.safeAt(x, z)) return { kind: 'lava' };
  return null;
}
// nearest point that is not inside any active hazard (and walkable, inside the safe arena); null if none found
export function escapePoint(u, ignoreTank, prefer) {
  const W = I.world(); let best = null, bs = 1e9;
  for (let ring = 1; ring <= 8; ring++) {
    const r = ring * 1.6;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2 + ring * 0.2, x = u.pos.x + Math.sin(a) * r, z = u.pos.z + Math.cos(a) * r;
      if (!W.walkable(x, z) || inHazard(x, z, u, ignoreTank)) continue;
      const sc = r + (prefer ? 0.35 * Math.hypot(x - prefer.x, z - prefer.z) : 0);
      if (sc < bs) { bs = sc; best = { x, z }; }
    }
    if (best && ring >= 2) break;
  }
  return best;
}

// ---------- attacks ----------
function rollHitDmg(c, e, mult) {
  if (!e || e.dead) return;
  if (Math.random() > hitChance(c.st.aim * 1.05, e.st.eva || 0)) { I.floater(e.pos, 'Miss', 'miss', (e.mesh?.userData.height || 2) * 0.8); return; }
  const crit = Math.random() * 100 < c.st.crit;
  let d = c.st.atk * ROLES[c.role].dmgMul * mult * CFG.dmg() * rand(0.9, 1.1) * (1 + (c.st.dmgPct || 0) / 100);
  if (crit) d *= c.st.critDmg / 100;
  const hp0 = e.hp;
  I.hurtEnemy(e, d, { crit, src: c });
  const done = Math.max(0, hp0 - Math.max(0, e.hp)); c.dmgDone += done;
  addThreat(e, c, done * ROLES[c.role].threatMul);
  extra.onDamage?.(c, e, done);
}
function attack(c, e, mult = 1, fx) {
  const R = ROLES[c.role];
  c.anim.atk = 0.001; c.anim.bow = R.cls === 'archer'; c.anim.cast = R.cls === 'cleric' && !R.melee && d2(c.pos, e.pos) > 4;
  c.yaw = Math.atan2(e.pos.x - c.pos.x, e.pos.z - c.pos.z);
  if (!R.melee && d2(c.pos, e.pos) > 4) I.projectile(c.pos, e, fx || (R.cls === 'archer' ? 0xf2e6c2 : R.glow), () => rollHitDmg(c, e, mult), { arrow: R.cls === 'archer', speed: 32 });
  else { I.after(0.18, () => { if (!c.dead && d2(c.pos, e.pos) < R.range + 3) { rollHitDmg(c, e, mult); I.slash(c.pos, c.yaw, fx || R.glow, 2.2); } }); }
}

// ---------- AI ----------
const cdReady = (c, k) => (c.cds[k] || 0) <= GT;
const setCd = (c, k, s) => { c.cds[k] = GT + s; };
function pickTarget(c, foes) {
  const R = ROLES[c.role];
  const pri = extra.priority?.(c, foes); if (pri) return pri; // raid: pylons / adds
  const ht = G.target && !G.target.dead && foes.includes(G.target) ? G.target : null;
  if (c.role === 'guardian') { // peel: anything hitting a squishy ally first, else the hero's target / nearest
    const loose = foes.filter((e) => !e.raidPylon && topThreat(e) !== c).sort((a, b) => d2(a.pos, c.pos) - d2(b.pos, c.pos))[0];
    return loose || ht || foes.sort((a, b) => d2(a.pos, c.pos) - d2(b.pos, c.pos))[0];
  }
  if (ht) return ht;
  return [...foes].filter((e) => !e.raidPylon || R.cls === 'archer').sort((a, b) => d2(a.pos, c.pos) - d2(b.pos, c.pos))[0] || null;
}
function standPoint(c, e) { // where to stand vs target e
  const R = ROLES[c.role];
  const hint = extra.posHint?.(c, e); if (hint) return hint;
  const want = R.melee ? R.range * 0.75 + (e.mesh?.userData.height || 2) * 0.15 : R.range * 0.8;
  const dx = c.pos.x - e.pos.x, dz = c.pos.z - e.pos.z, L = Math.hypot(dx, dz) || 1;
  if (L <= want + 0.3 && (R.melee || L > want * 0.5)) return null;
  return { x: e.pos.x + dx / L * want, z: e.pos.z + dz / L * want };
}
const healRange = 22;
const healReach = () => (extra.inRaid ? 30 : healRange); // the caldera is big and melee spread around the boss (v0.17.5)
function healerThink(c) { // returns true if it acted
  // v0.17.5: walk toward a hurt (or fallen) ally who is out of reach — melee on the far flank used to get no heals at all
  c.healGo = null;
  const far = units().filter((u) => u !== c && ((alive(u) && u.hp / u.maxHp < 0.7) || (u.dead && u !== G.p && cdReady(c, 'rez'))) && d2(u.pos, c.pos) >= healReach() - 2)
    .sort((a, b) => (a.dead ? 0 : a.hp / a.maxHp) - (b.dead ? 0 : b.hp / b.maxHp))[0];
  if (far && !inHazard(far.pos.x, far.pos.z, c)) c.healGo = far;
  if (cdReady(c, 'rez')) { // battle resurrection: one fallen companion every 45 s
    const dead = comps().find((u) => u.dead && u !== c && d2(u.pos, c.pos) < healReach() && !inHazard(u.pos.x, u.pos.z, u));
    if (dead) { setCd(c, 'rez', 45); c.anim.atk = 0.001; c.anim.cast = true; I.pillar(dead.pos, 0xffe28a, 6); dead.dead = false; dead.deadT = 0; dead.hp = dead.maxHp * 0.35; dead.burn = null; dead.flee = null; I.floater(dead.pos, 'Resurrected', 'heal', 2.9); G.log(`✨ ${c.name} raises ${dead.name}!`); G.onCompanions?.(); return true; }
  }
  const team = units().filter((u) => alive(u) && d2(u.pos, c.pos) < healReach());
  if (!team.length) return false;
  if (cdReady(c, 'cleanse')) { const b = team.find((u) => u.burn && u.burn.until > GT); if (b && Math.random() < 0.5 + CFG.skill() * 0.5) { setCd(c, 'cleanse', 5); b.burn = null; extra.onCleanse?.(b); I.floater(b.pos, 'Cleansed', 'heal', 2.9); I.burst(b.pos, 0xffffff, 8, 3); c.anim.atk = 0.001; c.anim.cast = true; return true; } }
  const pct = (u) => u.hp / u.maxHp;
  const low = team.filter((u) => pct(u) < 0.62);
  if (low.length >= 2 && cdReady(c, 'group')) {
    setCd(c, 'group', 14); c.anim.atk = 0.001; c.anim.cast = true; I.ring(c.pos, 8, 0xffe28a, 0.7, 0.9);
    team.forEach((u) => heal(u, c.st.heal * 1.6 + u.maxHp * 0.12, c)); return true;
  }
  const w = team.sort((a, b) => pct(a) - pct(b))[0];
  if (pct(w) < 0.82 && cdReady(c, 'heal')) {
    setCd(c, 'heal', 2.2); c.anim.atk = 0.001; c.anim.cast = true;
    I.pillar(w.pos, 0xffe28a, 4); heal(w, c.st.heal * 1.4 + w.maxHp * 0.07, c); return true;
  }
  return false;
}
// Lightbinder blessings: rank grows with her level (Lv 1-7: rank 1 ... Lv 32+: rank 5); one blessing per cast
function blessThink(c) {
  if (!cdReady(c, 'bless') || !G.bless) return false;
  const key = Object.keys(BLESSINGS).find((k) => blessMissing(k, 90000)); if (!key) return false;
  if (units().some((u) => alive(u) && u !== c && d2(u.pos, c.pos) > healReach())) return false; // wait until the party is together
  const rank = clamp(1 + Math.floor(c.lvl / 8), 1, 5), sk = skillAt('c_bl_' + key, rank);
  setCd(c, 'bless', 2.5); c.anim.atk = 0.001; c.anim.cast = true; I.ring(c.pos, 6, 0xffe28a, 0.7, 0.9);
  G.bless(key, sk.pct, 900, c.name); return true;
}
let lastThinkLog = 0;
export function update(c, dt, t) {
  const R = ROLES[c.role], p = G.p;
  const animSt = { t: t + c.anim.t, moving: false, speed: 0, atk: c.anim.atk, bow: c.anim.bow, cast: c.anim.cast, dead: c.dead, hit: c.hitT ? Math.max(0, 1 - (now() - c.hitT) / 0.3) : 0 };
  if (c.dead) { c.deadT += dt; I.animate(c.mesh, animSt); return; }
  if (c.anim.atk > 0) { c.anim.atk += dt * 2.8; if (c.anim.atk >= 1) { c.anim.atk = 0; c.anim.cast = false; } }
  if (c.stun > 0) { c.stun = Math.max(0, c.stun - dt); if (c.stun > 0) { I.animate(c.mesh, animSt); return; } } // knock-backs / nets / chains: stunned companions recover (they used to stay rooted forever)
  // keep up with the hero: teleport when far behind (zone in, mount, portals)
  const dh = d2(c.pos, p.pos);
  if (dh > (extra.inRaid ? 60 : 38) || (dh > 22 && G.mount)) { const a = p.yaw + Math.PI + (ROLE_KEYS.indexOf(c.role) - 1.5) * 0.7; c.pos.set(p.pos.x + Math.sin(a) * 2.5, 0, p.pos.z + Math.cos(a) * 2.5); I.burst(c.pos, R.glow, 6, 2); }
  const foes = engagedFoes(extra.inRaid ? 60 : 30).filter((e) => d2(e.pos, c.pos) < 45 && !(e.raidBoss && !e.raidEngaged));
  // regen
  c.hp = Math.min(c.maxHp, c.hp + (inCombat() ? c.maxHp * 0.004 : c.maxHp * 0.05) * dt);
  let mv = null, spd = c.st.move;
  // 1) dodge: react to telegraphs (skill-based chance + reaction time). The Guardian eats tank-busters (Shield Wall instead).
  const ignoreTank = c.role === 'guardian';
  if (c.flee && c.flee.until > GT) mv = c.flee;
  else {
    c.flee = null;
    c.hzT = (c.hzT || 0) - dt;
    if (c.hzT <= 0) {
      c.hzT = 0.15;
      let h = inHazard(c.pos.x, c.pos.z, c, ignoreTank);
      if (h && h.kind === 'lava' && c.target && !c.target.dead && c.hp > c.maxHp * (c.target.raidPylon ? 0.35 : 0.55)) h = null; // accept lava to reach a pylon/add/boss while healthy
      if (h) {
        const key = h.id || h.kind;
        if (!c.seen?.has(key)) {
          (c.seen ||= new Map()).set(key, GT + (Math.random() < CFG.skill() ? rand(0.15, 0.5) : rand(0.9, 1.6))); // imperfect: sometimes reacts late
          if (c.seen.size > 60) c.seen = new Map([...c.seen].slice(-30));
        }
        if (c.seen.get(key) <= GT) { const ep = escapePoint(c, ignoreTank); if (ep) c.flee = { ...ep, until: GT + 2.5 }; }
      }
    }
    if (c.flee) mv = c.flee;
  }
  // Shield Wall: on low HP or when a tank-buster targets the Guardian
  if (c.role === 'guardian' && cdReady(c, 'wall')) {
    const tb = hazards.find((h) => h.tank && h.until > GT && h.target === c && h.inside(c.pos.x, c.pos.z));
    if ((tb && Math.random() < 0.35 + CFG.skill() * 0.65) || c.hp < c.maxHp * 0.35) { setCd(c, 'wall', 20); c.wallT = GT + 6; I.floater(c.pos, 'Shield Wall', 'miss', 2.9); I.ring(c.pos, 2.5, 0x6ab0ff, 0.8, 0.9); }
  }
  let target = null;
  if (foes.length) {
    target = pickTarget(c, foes); c.target = target; // remembered for next frame's lava check
    if (c.role === 'guardian' && cdReady(c, 'taunt')) { // taunt anything not on the Guardian
      const loose = foes.filter((e) => !e.raidPylon && d2(e.pos, c.pos) < 12 && topThreat(e) !== c);
      if (loose.length) { setCd(c, 'taunt', 9); loose.forEach((e) => { const T = e.threat || new Map(); let mx = 0; for (const v of T.values()) mx = Math.max(mx, v); addThreat(e, c, mx * 1.3 + 200 - (T.get(c) || 0)); if (e.target !== 'player') { e.target = 'player'; e.returning = false; } }); I.ring(c.pos, 10, 0xff4a4a, 0.6, 0.9); I.floater(c.pos, 'Taunt', 'miss', 2.9); }
    }
  }
  if (c.role === 'lightbinder' && (c.castT || 0) <= GT && !mv) { if (healerThink(c) || blessThink(c)) c.castT = GT + 0.9; } // short cast lock
  if (c.blessings && (c._blT = (c._blT || 0) + dt) > 2) { c._blT = 0; const t = Date.now(); if (Object.values(c.blessings).some((b) => b && b.until <= t && !b.gone)) { for (const b of Object.values(c.blessings)) if (b && b.until <= t) b.gone = true; applyBless(c); } }
  if (c.role === 'lightbinder' && !mv && c.healGo && d2(c.healGo.pos, c.pos) > healReach() - 6) { // close the gap to a hurt ally (stop ~6 m inside reach)
    const g = c.healGo.pos, L = d2(g, c.pos) || 1, k = (L - (healReach() - 8)) / L; mv = { x: c.pos.x + (g.x - c.pos.x) * k, z: c.pos.z + (g.z - c.pos.z) * k };
    if (inHazard(mv.x, mv.z, c)) mv = null;
  }
  if (!mv && (c.castT || 0) > GT) { /* casting: stand still */ }
  else if (!mv && target) {
    const sp = standPoint(c, target);
    if (sp && !inHazard(sp.x, sp.z, c, ignoreTank)) mv = sp;
    const inR = d2(c.pos, target.pos) <= R.range + (target.raidBoss ? 3.5 : target.mesh?.userData.height ? target.mesh.userData.height * 0.25 : 0.5);
    c.atkT -= dt;
    if (inR && c.atkT <= 0 && (c.castT || 0) <= GT) {
      c.atkT = c.st.atkSpd * (c.role === 'lightbinder' ? 1.3 : 1);
      const special = { guardian: ['strike', 6, 1.9], spellblade: ['arcane', 6, 2.4], ranger: ['power', 7, 2.4], lightbinder: ['smite', 8, 1.8], bane: ['sunder', 6, 2.6] }[c.role];
      if (cdReady(c, special[0])) { setCd(c, special[0], special[1]); attack(c, target, special[2], R.glow); }
      else attack(c, target, 1);
    }
  } else if (!mv) { // follow the hero in formation
    const k = ROLE_KEYS.indexOf(c.role), a = p.yaw + Math.PI + (k - 1.5) * 0.65, fx = p.pos.x + Math.sin(a) * 3, fz = p.pos.z + Math.cos(a) * 3;
    if (Math.hypot(fx - c.pos.x, fz - c.pos.z) > 1.2) { mv = { x: fx, z: fz }; spd = Math.max(c.st.move, (G.st?.move || 7) * (G.mount ? 1.65 : 1)) * (dh > 8 ? 1.25 : 1); }
  }
  let moving = false;
  if (mv && !(c.stun > 0)) moving = moveUnit(c, mv.x, mv.z, spd, dt, mv === c.flee ? 0.2 : 0.4);
  if (c.flee && Math.hypot(c.pos.x - c.flee.x, c.pos.z - c.flee.z) < 0.4) c.flee = null;
  if (!moving && target) c.yaw = Math.atan2(target.pos.x - c.pos.x, target.pos.z - c.pos.z);
  c.pos.y = I.groundY(c.pos.x, c.pos.z);
  let dy = c.yaw - c.mesh.rotation.y; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
  c.mesh.rotation.y += dy * Math.min(1, dt * 10);
  c.mesh.visible = d2(c.pos, p.pos) < 95;
  animSt.moving = moving; animSt.speed = moving ? spd : 0; animSt.atk = c.anim.atk; animSt.bow = c.anim.bow; animSt.cast = c.anim.cast;
  if (c.mesh.visible) I.animate(c.mesh, animSt);
}

// ---------- monsters vs companions (called from RAID.ai for mobs whose top threat is a companion, and for raid adds) ----------
export function mobChase(e, u, dt, t) {
  I.tickDebuffs(e); if (e.dead) return;
  if (e.silence > 0) e.silence -= dt;
  const MON = I.MON, an = (st) => (MON.animateMonster ? MON.animateMonster(e.mesh, st) : I.animate(e.mesh, st));
  if (e.stun > 0) { e.stun -= dt; an({ t: t + e.anim.t, moving: false, atk: 0, hit: 0, dead: false, deadT: 0 }); return; }
  if (e.root > 0) e.root -= dt;
  const slow = G.debuffVal(e, 'slow'), spd = e.st.speed * (1 - slow) * (e.enraged ? 1.2 : 1);
  let moving = false;
  const d = d2(e.pos, u.pos);
  e.yaw = Math.atan2(u.pos.x - e.pos.x, u.pos.z - e.pos.z);
  const range = e.st.range + (u === G.p ? 0 : 0.3);
  if (d > range) {
    if (!(e.root > 0) && spd > 0) { const L = d || 1, nx = e.pos.x + (u.pos.x - e.pos.x) / L * spd * dt, nz = e.pos.z + (u.pos.z - e.pos.z) / L * spd * dt; if (I.world().walkable(nx, nz)) { e.pos.x = nx; e.pos.z = nz; moving = true; } }
  } else {
    e.atkT -= dt * (e.enraged ? 1.35 : 1) * (1 - slow * 0.5);
    if (e.atkT <= 0) {
      e.atkT = e.st.atkCd; e.anim.atk = 0.001;
      const dmg = e.st.dmg * (e.enraged ? 1.3 : 1) * (e.dmgMul || 1) * (1 - G.debuffVal(e, 'weaken'));
      const hitU = () => { if (!alive(u) || e.dead) return; if (u === G.p) I.hurtPlayer(dmg, e); else hurtComp(u, dmg, e); };
      if (e.st.range > 5) I.projectile(e.pos, u === G.p ? G.p : u, e.def.glow || e.def.accent || 0xff8a5a, hitU, { speed: 22 });
      else I.after(0.2, () => { if (d2(e.pos, u.pos) < range + 1.5) hitU(); });
    }
  }
  e.pos.y = I.groundY(e.pos.x, e.pos.z);
  let dy = e.yaw - e.mesh.rotation.y; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
  e.mesh.rotation.y += dy * Math.min(1, dt * 10);
  if (e.anim.atk > 0) { e.anim.atk += dt * 2.5; if (e.anim.atk >= 1) e.anim.atk = 0; }
  e.mesh.visible = d2(e.pos, G.p.pos) < 95;
  if (e.mesh.visible) an({ t: t + e.anim.t, moving, speed: moving ? spd : 0, atk: e.anim.atk, dead: false, deadT: 0, hit: e.hitT ? Math.max(0, 1 - (now() - e.hitT) / 0.3) : 0 });
}

// per-frame bookkeeping (called by RAID.tick)
export function tick(dt) {
  GT += dt;
  for (let i = hazards.length - 1; i >= 0; i--) if (hazards[i].until <= GT) hazards.splice(i, 1);
  cT -= dt; if (cT <= 0) { cT = 0.5; if (G.p && engagedFoes(extra.inRaid ? 70 : 32).some((e) => !(e.raidBoss && !e.raidEngaged))) combatT = GT; }
  // burns on companions (hero burns are handled by raid.js)
  for (const c of comps()) if (c.burn && !c.dead) { if (c.burn.until <= GT) c.burn = null; else if (GT >= c.burn.next) { c.burn.next += 1; hurtComp(c, c.burn.dps, c.burn.src, { sure: true, raw: true, label: 'burn' }); } }
  // out of combat: dead companions get back up after 8 s (or via G.companions.revive())
  if (comps().some((c) => c.dead) && !inCombat() && alive(G.p)) { reviveT += dt; if (reviveT > 8) { reviveT = 0; revive(true); } } else reviveT = 0;
  // contracts
  expT -= dt; if (expT <= 0) { expT = 5; const t = Date.now(); for (const m of [...mercs()]) if (m.until <= t && !inCombat()) dismiss(m.role, 'my contract is up. Farewell!'); }
}
let reviveT = 0, expT = 5, cT = 0;
