// Embervale Online — engine: rendering, input, entities, combat, quests, saving.
import * as THREE from 'three';
import * as D from './data.js';
import * as RAID from './raid.js'; // RAID HOOK: raid + companions (registers the caldera zone / raid data into data.js tables)
import * as COLO from './colosseum.js';
import * as MECH from './mechai.js'; // auto-play: PvE telegraph registry + dodge planner + per-monster mechanic memory // COLO HOOK: raid 2, The Sunken Colosseum (registers its zone / data into data.js tables)
import { state as G, HOTBAR_N, BLESSINGS, uid, rand, randi, pick, clamp, genItem, genShield, genUniqueWeapon, genUltraWeapon, genUltraShield, rerollStats, pruneRoll, addBaseResist, rollEnhGain, migrateEnh, migrateGear, withCarry, isTwoHanded, classOk, canEquip, eqSlotFor, buildScore, genSetPiece, genBossJewel, genBossUnique, genPvpPiece, genDropJewel, genEliteArmor, bonusSetInfo, mkCons, mkQuest, computeStats, skillsFor, mobStats, itemName, itemIcon, isAcc, skillAt, skillDef, skillDescText, hitChance, mobAim, itemValue, classItemScore, statFit, baseOf, enhGainsFor, wtypeOf, validWtype, classWtypes, migrateWtype } from './items.js';
import * as MODELS from './models.js';
import { buildHumanoid, animate as animateProc, nameplate, marker, mat, glowSprite } from './models.js';
import * as HERO from './assets.js';
import * as MON from './monsters.js';
import { buildMonster } from './monsters.js';
import { buildZone } from './world.js';
import * as W from './world.js';
import * as UI from './ui.js';
import { Net } from './net.js';
import * as AUTH from './auth.js';
import * as MP from './mp.js';
import * as CB from './combat.js'; // combat formulas shared with the multiplayer server (live PvP) // live multiplayer (off unless a server is configured: docs/multiplayer.md)
import { itemIconHtml } from './icons.js';

const $ = (id) => document.getElementById(id);
const STORE = 'embervale_v1';
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const NPC_ZONE = {};
window.__G = G; // handy for debugging in the browser console
Object.entries(D.ZONES).forEach(([zk, z]) => [...(z.npcs || []), ...(z.mercs || [])].forEach((n) => { NPC_ZONE[n.id] = zk; }));
G.NPC_ZONE = NPC_ZONE;

// ================= STORAGE =================
function loadStore() { try { return JSON.parse(localStorage.getItem(STORE)) || { chars: [], settings: {} }; } catch { return { chars: [], settings: {} }; } }
G.store = loadStore();
// Any hero that enters the game (local list, cloud copy, transfer import) is normalised: bag padded to D.BAG_SIZE, storage to 48.
G.normalizeChar = (s) => {
  if (!s || typeof s !== 'object') return s;
  // very old / hand-edited / partially synced saves: make sure every container the game reads exists
  if (!D.CLASSES[s.cls]) s.cls = 'fighter';
  s.level = Math.max(1, Math.floor(+s.level || 1)); s.xp = Math.max(0, +s.xp || 0); s.gold = Math.max(0, Math.floor(+s.gold || 0));
  if (!s.quests || typeof s.quests !== 'object') s.quests = { active: {}, done: {} };
  s.quests.active ||= {}; s.quests.done ||= {};
  if (!Array.isArray(s.discovered)) s.discovered = ['town'];
  if (!s.discovered.includes('town')) s.discovered.unshift('town');
  if (!s.equip || typeof s.equip !== 'object') s.equip = {};
  for (const k of ['weapon', 'offhand', 'helmet', 'top', 'pants', 'boots', 'necklace', 'earring', 'ring1', 'ring2']) if (!(k in s.equip)) s.equip[k] = null;
  if (!s.bossTimers || typeof s.bossTimers !== 'object') s.bossTimers = {};
  s.kills ||= 0; s.deaths ||= 0; s.name = String(s.name || 'Hero'); s.id ||= uid();
  if (!Array.isArray(s.bag)) s.bag = [];
  while (s.bag.length < D.BAG_SIZE) s.bag.push(null);
  if (!Array.isArray(s.storage)) s.storage = [];
  while (s.storage.length < 48) s.storage.push(null);
  if (!s.focus) s.focus = 'balanced';
  sweepPouch(s);
  return s;
};
// pouch (owner 12-18): potions, shards and re-roll stones move out of the bag and storage into hero.pouch {key: qty}
function sweepPouch(s) {
  if (!s || !Array.isArray(s.bag)) return 0;
  const P = (s.pouch && typeof s.pouch === 'object' && !Array.isArray(s.pouch)) ? s.pouch : (s.pouch = {});
  let moved = 0;
  for (const arr of [s.bag, s.storage || []]) arr.forEach((it, i) => { if (it && it.type === 'cons' && D.inPouch(it.key)) { P[it.key] = (+P[it.key] || 0) + (+it.qty || 0); arr[i] = null; moved++; } });
  for (const k of Object.keys(P)) if (!(+P[k] > 0)) delete P[k];
  return moved;
}
G.sweepPouch = (s = G.s) => sweepPouch(s);
// owner (12-19): loot that finds the bag AND storage full is held (hero.overflow) and handed over as soon as a bag slot frees up
G.holdLoot = (it) => { const s = G.s; (s.overflow ||= []).push(it); track('held', { name: itemName(it), rarity: it.rarity, n: s.overflow.length }); G.toast(`Bag and storage are full: <b>${itemName(it)}</b> is held for you. Free a bag slot to receive it.`, true); };
function deliverOverflow() {
  const s = G.s; if (!s?.overflow?.length) return;
  while (s.overflow.length && s.bag.some((x) => !x)) { const it = s.overflow.shift(); if (!G.addItem(it)) { s.overflow.unshift(it); break; } G.toast(`Received held loot: <b>${itemName(it)}</b>`); UI.bagChanged?.(); }
}
G.pouch = () => (G.s.pouch ||= {});
(G.store.chars || []).forEach((c) => G.normalizeChar(c));
G.store.settings ||= {};
G.settings = Object.assign({ newModels: false, quality: 'high', shadows: true, camDist: 13, autoAttack: true, autoRadius: 30, autoSkills: true, autoHpPct: 40, autoSpendPoints: false, autoRestock: true, autoRevive: true, autoMode: 'quest', autoAcceptQuests: true }, G.store.settings);
// owner (12-12): auto-play accepts quests by itself. Turn it on once for players who had the old default (off); they can still switch it off.
if (!G.settings.aqMig) { G.settings.autoAcceptQuests = true; G.settings.aqMig = 1; }
// Anime character models (modelled glTF heroes). GLB_DEFAULT_ON flips them on for new players and for saves that never touched the toggle
// (glbMig marks the one-time migration; newModelsSet = the player chose in Settings, and an explicit Off is kept). Low quality stays procedural.
// Held at false until the owner approves the hero models (character art, 12-18).
const GLB_DEFAULT_ON = false;
if (GLB_DEFAULT_ON && !G.settings.glbMig) { if (!G.settings.newModelsSet) G.settings.newModels = true; G.settings.glbMig = 1; }
if (!G.store.settings.gfx2) { G.settings.quality = 'high'; G.settings.shadows = true; G.settings.gfx2 = 1; } // graphics upgrade: start everyone on High
G.writeStore = () => { try { G.store.settings = G.settings; localStorage.setItem(STORE, JSON.stringify(G.store)); } catch (e) { console.warn(e); } };
G.saveNow = () => {
  const s = G.s; if (!s || !G.p) return;
  s.hp = Math.round(G.p.hp); s.mp = Math.round(G.p.mp);
  if (D.ZONES[s.zone]?.kind !== 'dungeon') s.pos = [+G.p.pos.x.toFixed(1), +G.p.pos.z.toFixed(1)];
  s.savedAt = Date.now();
  try { const gs = G.gearScore?.(s); if (gs > 0) s.gs = Math.round(gs); } catch {} // admin gear-score leaderboard
  const i = G.store.chars.findIndex((c) => c.id === s.id);
  if (i >= 0) G.store.chars[i] = s; else G.store.chars.push(s);
  G.writeStore();
  Net.saveChar(s);
};

function newChar(name, cls) {
  const s = {
    id: uid(), v: 1, name, cls, level: 1, xp: 0, gold: 40, zone: 'town', pos: null, honor: 0,
    bag: Array(D.BAG_SIZE).fill(null), storage: Array(48).fill(null),
    equip: { weapon: null, offhand: null, helmet: null, top: null, pants: null, boots: null, necklace: null, earring: null, ring1: null, ring2: null },
    quests: { active: {}, done: {} }, discovered: ['town'], bossTimers: {}, kills: 0, deaths: 0, created: Date.now(),
    statPoints: 0, alloc: { str: 0, end: 0, dex: 0, spr: 0, int: 0 }, skillPoints: 0, skills: {}, hotbar: Array(HOTBAR_N).fill(null),
  };
  const first = D.SKILL_TREES[cls][0].id; s.skills[first] = 1; s.hotbar[0] = first; s.v = 2;
  s.equip.weapon = genItem({ slot: 'weapon', rarity: 'white', lvl: 1, cls }); s.equip.weapon.stats = {}; pruneRoll(s.equip.weapon);
  s.equip.top = genItem({ slot: 'top', rarity: 'white', lvl: 1, cls }); s.equip.top.stats = {}; pruneRoll(s.equip.top);
  if (D.OFFHAND_CLASSES.includes(cls)) s.equip.offhand = genShield({ lvl: 1, rarity: 'white' }); // fighter one-hander + cleric mace: starter shield
  s.loot2 = 1;
  s.pouch = { hp1: 8, mp1: 8, recall: 2 };
  return s;
}
G.newChar = newChar;

// ================= BAG =================
G.addItem = (it, silent) => {
  const s = G.s;
  if (it.type === 'cons' && D.inPouch(it.key)) {
    const P = (s.pouch ||= {}), have = +P[it.key] || 0, q = +it.qty || 1;
    const room = D.isPotion(it.key) ? Math.max(0, D.POTION_CAP - have) : Infinity, take = Math.min(q, room);
    if (take > 0) P[it.key] = have + take;
    if (take < q) { it.qty = q - take; if (!silent) G.toast(`Pouch is full: ${D.POTION_CAP} ${D.CONSUMABLES[it.key]?.name || 'potions'} max`); return false; }
    return true;
  }
  if (it.type !== 'gear') {
    const ex = s.bag.find((b) => b && b.type === it.type && b.key === it.key && b.qty < 999);
    if (ex) { ex.qty += it.qty; return true; }
  }
  const i = s.bag.findIndex((b) => !b);
  if (i < 0) { if (!silent) G.toast('Your bag is full!'); return false; }
  s.bag[i] = it;
  if (it.type === 'gear' && G.settings.autoEquip !== false && G.p && !G._noAutoEquip) queueMicrotask(() => { try { G.autoEquip?.(it); } catch (e) { console.warn('autoEquip', e); } });
  return true;
};
G.count = (type, key) => (type === 'cons' && D.inPouch(key) ? +(G.s.pouch?.[key]) || 0 : 0) + G.s.bag.reduce((n, b) => n + (b && b.type === type && b.key === key ? b.qty : 0), 0);
G.removeItems = (type, key, n) => {
  const P = G.s.pouch;
  if (type === 'cons' && P && +P[key] > 0) { const t = Math.min(n, +P[key]); P[key] -= t; n -= t; if (P[key] <= 0) delete P[key]; }
  for (let i = 0; i < G.s.bag.length && n > 0; i++) {
    const b = G.s.bag[i];
    if (b && b.type === type && b.key === key) { const t = Math.min(n, b.qty); b.qty -= t; n -= t; if (b.qty <= 0) G.s.bag[i] = null; }
  }
};
G.freeSlots = () => G.s.bag.filter((b) => !b).length;

// ================= RENDERER =================
const view = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: G.settings.quality !== 'low', powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
view.appendChild(renderer.domElement);
G.renderer = renderer;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.3, 400);
// glTF heroes (js/assets.js) behind Settings > "New character models (beta)"; procedural models.js otherwise and on Low quality
const useGLB = () => !!G.settings.newModels && G.settings.quality !== 'low';
const buildHero = (look) => { if (!useGLB()) return buildHumanoid(look); try { return HERO.buildHeroGLB(look); } catch (e) { console.warn('[glb] fallback', e); return buildHumanoid(look); } };
const animate = (m, st) => (m.userData.glb ? HERO.animate(m, st) : animateProc(m, st));
const heroPlateY = (mesh) => (mesh.userData.glb ? HERO.heroHeight(mesh.userData.look || {}) + 0.4 : 3.1); // glTF: crown + 0.4 (follows the proportion variant)
HERO.setLodCamera(camera);
G.useGLB = useGLB;
const hemi = new THREE.HemisphereLight(0xfff4e0, 0x4a3a2a, 1.6); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d0, 2.2); sun.position.set(30, 60, 20); scene.add(sun); scene.add(sun.target);
sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 140 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
const fill = new THREE.DirectionalLight(0xa8c8ff, 0.6); fill.position.set(-30, 25, -20); scene.add(fill); scene.add(fill.target);
// bloom (High quality only): glowing embers, spells, torches
let composer = null, bloomPass = null;
async function setupBloom(on) {
  if (!on) { composer = null; return; }
  if (composer) return;
  try {
    const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([import('three/addons/postprocessing/EffectComposer.js'), import('three/addons/postprocessing/RenderPass.js'), import('three/addons/postprocessing/UnrealBloomPass.js'), import('three/addons/postprocessing/OutputPass.js')]);
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.5, 0.82); composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
    onResize();
  } catch (e) { console.warn('bloom off', e); composer = null; }
}
function applyQuality() {
  const q = G.settings.quality;
  renderer.setPixelRatio(Math.min(devicePixelRatio, q === 'high' ? 2 : q === 'medium' ? 1.5 : 1));
  setupBloom(q === 'high');
  renderer.shadowMap.enabled = !!G.settings.shadows; sun.castShadow = !!G.settings.shadows;
  scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  onResize();
}
G.applyQuality = applyQuality;
function onResize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.fov = w < h ? 68 : 55; camera.updateProjectionMatrix(); if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); } }
addEventListener('resize', onResize);

// ================= STATE =================
G.ents = []; G.pick = []; G.fx = []; G.timers = []; G.floaters = [];
G.cds = {}; G.buffs = []; G.gcd = 0; G.potCd = 0;
G.renderBuffs = () => UI.renderBuffs?.();
G.cam = { yaw: 0.6, pitch: 0.5, dist: G.settings.camDist };
G.input = { jx: 0, jy: 0, keys: {} };
let world = null;
const now = () => performance.now() / 1000;
G.after = (t, fn) => G.timers.push({ t, fn });

// ================= TOASTS / FLOATERS / LOG =================
G.toast = (msg, big) => {
  const el = document.createElement('div'); el.className = 'toast' + (big ? ' big' : ''); el.innerHTML = msg;
  $('toasts').appendChild(el);
  while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
  setTimeout(() => el.remove(), big ? 3200 : 2400);
};
G.log = (msg) => { const l = $('log'); const d = document.createElement('div'); d.innerHTML = msg; l.appendChild(d); while (l.children.length > 6) l.firstChild.remove(); setTimeout(() => d.remove(), 9000); };
const _v = new THREE.Vector3();
function floater(pos, text, cls = '', h = 2.6) {
  if (G.floaters.length > 40) { G.floaters[0].el.remove(); G.floaters.shift(); }
  const el = document.createElement('div'); el.className = 'fl ' + cls; el.textContent = text;
  $('floaters').appendChild(el);
  G.floaters.push({ el, pos: pos.clone().add(new THREE.Vector3(rand(-0.5, 0.5), h, rand(-0.5, 0.5))), t: 0 });
}

// ================= EFFECTS =================
function addFx(obj, update) { if (obj) scene.add(obj); G.fx.push({ obj, update, t: 0 }); }
function ring(pos, r, color, dur = 0.5, opacity = 0.6) {
  const m = new THREE.Mesh(new THREE.RingGeometry(r * 0.7, r, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.rotation.x = -Math.PI / 2; m.position.copy(pos).setY(groundY(pos.x, pos.z) + 0.15);
  addFx(m, (f, dt) => { f.t += dt; const k = f.t / dur; m.scale.setScalar(0.3 + k * 0.7); m.material.opacity = opacity * (1 - k); return k < 1; });
}
function telegraph(pos, r, dur, color = 0xff2a2a, meta) { // filling danger circle; meta {src, ab, inv, follow}: registered for auto-play (MECH)
  MECH.reg(pos, r, dur, meta || {});
  const g = new THREE.Group();
  const edge = new THREE.Mesh(new THREE.RingGeometry(r - 0.25, r, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  const fill = new THREE.Mesh(new THREE.CircleGeometry(r, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
  edge.rotation.x = fill.rotation.x = -Math.PI / 2; g.add(edge, fill);
  g.position.copy(pos).setY(groundY(pos.x, pos.z) + 0.12);
  addFx(g, (f, dt) => { f.t += dt; const k = Math.min(1, f.t / dur); fill.scale.setScalar(k); return f.t < dur; });
}
const burstGeo = new THREE.IcosahedronGeometry(0.12, 0);
// Glowing particle burst: one additive Points object per burst (1 draw call)
function burst(pos, color, n = 10, spd = 5, y = 1.2) {
  if (G.fx.length > 120) n = Math.min(n, 4);
  const geo = new THREE.BufferGeometry(), arr = new Float32Array(n * 3), vel = [];
  for (let i = 0; i < n; i++) { arr.set([pos.x, pos.y + y, pos.z], i * 3); vel.push(new THREE.Vector3(rand(-1, 1), rand(0.2, 1.4), rand(-1, 1)).normalize().multiplyScalar(spd * rand(0.45, 1))); }
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const m = new THREE.PointsMaterial({ color, map: glowSprite(), size: 0.55, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const pts = new THREE.Points(geo, m); pts.frustumCulled = false;
  addFx(pts, (f, dt) => {
    f.t += dt; const a = geo.attributes.position;
    for (let i = 0; i < n; i++) { const v = vel[i]; v.y -= 9 * dt; a.setXYZ(i, a.getX(i) + v.x * dt, a.getY(i) + v.y * dt, a.getZ(i) + v.z * dt); }
    a.needsUpdate = true; m.opacity = Math.max(0, 1 - f.t / 0.7); m.size = 0.55 * (1 - f.t * 0.6);
    if (f.t >= 0.7) { m.dispose(); return false; } return true;
  });
}
// Bright flash where a hit lands
const flashMats = {};
function hitFlash(pos, color = 0xffffff, size = 1.6, y = 1.3) {
  const m = flashMats[color] ||= new THREE.SpriteMaterial({ map: glowSprite(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const sp = new THREE.Sprite(m.clone()); sp.position.copy(pos).add(new THREE.Vector3(0, y, 0)); sp.scale.setScalar(0.2);
  addFx(sp, (f, dt) => { f.t += dt; const k = f.t / 0.18; sp.scale.setScalar(size * Math.min(1, k * 1.5)); sp.material.opacity = Math.max(0, 1 - k); if (k >= 1) { sp.material.dispose(); return false; } return true; });
}
// Weapon slash arc (crescent that sweeps and fades)
let slashTex = null;
function slash(pos, yaw, color = 0xffffff, radius = 1.8, wide = 2.4) {
  if (!slashTex) { const c = document.createElement('canvas'); c.width = 128; c.height = 16; const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 128, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.7, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,1)'); x.fillStyle = g; x.fillRect(0, 0, 128, 16); slashTex = new THREE.CanvasTexture(c); }
  const geo = new THREE.RingGeometry(radius * 0.55, radius, 24, 1, 0, wide);
  // map u along the arc so the leading edge is brightest
  const uv = geo.attributes.uv, p = geo.attributes.position; for (let i = 0; i < uv.count; i++) { const ang = Math.atan2(p.getY(i), p.getX(i)); uv.setXY(i, ((ang + Math.PI * 2) % (Math.PI * 2)) / wide, 0.5); }
  const m = new THREE.MeshBasicMaterial({ map: slashTex, color, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const mesh = new THREE.Mesh(geo, m); mesh.rotation.x = -Math.PI / 2 + 0.25;
  const g = new THREE.Group(); g.add(mesh); g.position.copy(pos).add(new THREE.Vector3(0, 1.2, 0)); g.rotation.y = yaw + Math.PI / 2 - wide / 2 + 0.6;
  addFx(g, (f, dt) => { f.t += dt; const k = f.t / 0.22; g.rotation.y -= dt * 7; m.opacity = Math.max(0, 1 - k); if (k >= 1) { geo.dispose(); m.dispose(); return false; } return true; });
}
function beam(a, b, color) {
  const pts = []; const n = 8;
  for (let i = 0; i <= n; i++) { const p = a.clone().lerp(b, i / n); if (i > 0 && i < n) p.add(new THREE.Vector3(rand(-0.4, 0.4), rand(-0.4, 0.4), rand(-0.4, 0.4))); pts.push(p); }
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true }));
  addFx(l, (f, dt) => { f.t += dt; l.material.opacity = 1 - f.t / 0.3; return f.t < 0.3; });
}
function pillar(pos, color, h = 6) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, h, 24, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.position.copy(pos).add(new THREE.Vector3(0, h / 2, 0));
  addFx(m, (f, dt) => { f.t += dt; m.material.opacity = 0.5 * (1 - f.t / 1.2); m.scale.x = m.scale.z = 1 + f.t; return f.t < 1.2; });
}
const projGeo = new THREE.IcosahedronGeometry(0.22, 0), arrowGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.9, 4);
function projectile(from, target, color, onHit, opts = {}) {
  const m = new THREE.Mesh(opts.arrow ? arrowGeo : projGeo, mat(color, { emissive: color, ei: 1.2 }));
  m.position.copy(from).add(new THREE.Vector3(0, 1.5, 0));
  { const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); gl.scale.setScalar(opts.arrow ? 0.6 : 1.3); m.add(gl);
    const tn = 8, tg = new THREE.BufferGeometry(), ta = new Float32Array(tn * 3); for (let i = 0; i < tn; i++) ta.set([m.position.x, m.position.y, m.position.z], i * 3); tg.setAttribute('position', new THREE.BufferAttribute(ta, 3));
    const tm = new THREE.PointsMaterial({ color, map: glowSprite(), size: opts.arrow ? 0.25 : 0.5, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }); const trail = new THREE.Points(tg, tm); trail.frustumCulled = false; scene.add(trail);
    let ti = 0; addFx(null, () => { if (!m.parent) { scene.remove(trail); tg.dispose(); tm.dispose(); gl.material.dispose(); return false; } const a = tg.attributes.position; a.setXYZ(ti++ % tn, m.position.x, m.position.y, m.position.z); a.needsUpdate = true; return true; }); }
  const spd = opts.speed || 26;
  const tp = target.pos ? null : target.clone();
  addFx(m, (f, dt) => {
    f.t += dt;
    const dest = (tp || target.pos).clone().add(new THREE.Vector3(0, tp ? 0.5 : (target.mesh?.userData.height || 2) * 0.55, 0));
    const d = dest.clone().sub(m.position); const L = d.length();
    if (L < spd * dt + 0.3 || f.t > 3) { onHit?.(); return false; }
    m.position.addScaledVector(d.normalize(), spd * dt);
    if (opts.arrow) { m.lookAt(dest); m.rotateX(Math.PI / 2); }
    return true;
  });
}

// ================= WORLD HELPERS =================
const HAIR = [0xd8322a, 0xf0c850, 0x1a1420, 0x8a4ad8, 0xff8ab8, 0xd8dce8, 0x5a3a20, 0x3a7ad8];
const hashName = (n) => [...n].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const darken3 = (c) => new THREE.Color(c).multiplyScalar(0.6).getHex();
// LOD: hide small details/outlines on far models (models expose root.userData.lod.detail)
function applyLod(mesh) {
  const lod = mesh.userData.lod; if (!lod?.detail) return;
  const near = camera.position.distanceToSquared(mesh.position) < 28 * 28;
  if (lod.near === near) return;
  lod.near = near; for (const o of lod.detail) o.visible = near;
}
const groundY = (x, z) => (world ? world.heightAt(x, z) : 0);
function difficultyColor(lv) {
  const d = lv - (G.s?.level || 1);
  return d >= 5 ? '#ff4a4a' : d >= 3 ? '#ff9a3a' : d >= -2 ? '#ffe36a' : d >= -5 ? '#7ae36a' : '#9a9a9a';
}
function addPickProxy(ent, r, h) {
  r *= isTouch ? 1.45 : 1.2; h *= 1.15; // generous invisible pick volume (phones especially)
  const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 6), new THREE.MeshBasicMaterial({ visible: false }));
  p.position.y = h / 2; p.userData.ent = ent; ent.mesh.add(p); G.pick.push(p);
}

// ================= ENTITIES =================
function spawnNpc(n) {
  const N = D.NPCS[n.id];
  const look = { top: N.look.robe, pants: 0x3a2a1a, hair: N.look.hair, beard: N.look.beard, hat: N.look.hat, hood: N.look.hood, apron: N.look.apron, robe: !N.look.armor && !N.look.short, trim: N.look.trim, shoulders: N.look.armor, armor: N.look.armor ? 'heavy' : null, cape: N.look.armor ? darken3(N.look.robe) : null, outline: G.settings.quality !== 'low', seed: n.id.length, hairStyle: n.id.length % 2 ? 'long' : 'spiky', role: N.look.role };
  const mesh = buildHumanoid(look);
  const ent = { kind: 'npc', id: n.id, name: N.name, mesh, pos: mesh.position, yaw: 0, hp: 1, maxHp: 1, anim: { t: rand(0, 9), atk: 0 } };
  mesh.position.set(n.x, groundY(n.x, n.z), n.z);
  mesh.rotation.y = Math.atan2(-n.x, -n.z + 8);
  const plate = nameplate(N.name, '#ffe9a8', N.title); plate.position.y = 3.2; mesh.add(plate); ent.plate = plate;
  ent.mark = marker(); ent.mark.position.y = 4.1; ent.mark.visible = false; mesh.add(ent.mark);
  scene.add(mesh); addPickProxy(ent, 1, 2.6); G.ents.push(ent);
  return ent;
}
function mobPlate(ent) {
  if (ent.plate) { ent.mesh.remove(ent.plate); ent.plate.material.map.dispose(); }
  const tag = ent.def.boss ? 'BOSS' : ent.def.champion ? 'Champion' : ent.def.elite ? 'Elite' : null;
  ent.plate = nameplate(`${ent.name}`, difficultyColor(ent.lvl), `Lv ${ent.lvl}${tag ? ' · ' + tag : ''}`);
  ent.plate.position.y = ent.mesh.userData.height + 0.7; ent.mesh.add(ent.plate);
}
// ---------- world champions (Lv60 expansion): one per zone, 45-60 min timer kept per hero, announced when they walk ----------
function champWait(e) { // hidden until its timer is up; timer persists in s.bossTimers like dungeon bosses
  const t = (G.s.bossTimers ||= {})['ch_' + e.key] || 0;
  if (t > Date.now()) { e.dead = true; e.hp = 0; e.mesh.visible = false; e.respawnAt = now() + (t - Date.now()) / 1000; } else champAnnounce(e);
}
function champAnnounce(e) { // once per spawn cycle: re-entering the zone doesn't repeat it until the champion has been killed again
  const seen = (G.s.champSeen ||= {}), cyc = (G.s.bossTimers || {})['ch_' + e.key] || 0;
  if (seen[e.key] === cyc) return; seen[e.key] = cyc;
  G.toast(`⚔️ ${e.name} walks ${D.ZONES[G.s.zone].name}! Gather your allies.`); G.log(`<b style="color:#ffb84a">[World] ${e.name}, Champion of ${D.ZONES[G.s.zone].name}, has appeared.</b>`); }
function spawnMob(key, lvl, home, opts = {}) {
  const def = D.MONSTERS[key];
  const mesh = buildMonster({ ...def, outline: G.settings.quality !== 'low' });
  const st = mobStats(def, lvl, D.ZONES[G.s.zone].kind, !!D.ZONES[G.s.zone].exp);
  const ent = { kind: 'mob', key, def, name: def.name, lvl, st, mesh, pos: mesh.position, yaw: rand(0, 6), hp: st.maxHp, maxHp: st.maxHp, home, atkT: rand(0.5, 1.5), wanderT: rand(1, 5), anim: { t: rand(0, 9), atk: 0 }, stun: 0, root: 0, boss: def.boss, abilT: 5, phase: 0, respawn: opts.respawn };
  placeInHome(ent);
  mobPlate(ent);
  scene.add(mesh); addPickProxy(ent, 0.9 * (def.scale || 1) + 0.4, mesh.userData.height); G.ents.push(ent);
  return ent;
}
function placeInHome(ent) {
  // random spot in the home circle, preferring open ground (>= 1.6m from walls/props) so monsters don't stand in corners
  const h = ent.home; let bx = h.x, bz = h.z, bc = -1;
  for (let k = 0; k < 24; k++) {
    const a = rand(0, 6.28), d = Math.sqrt(Math.random()) * h.r, x = h.x + Math.cos(a) * d, z = h.z + Math.sin(a) * d;
    if (world && !world.walkable(x, z)) continue;
    const c = world && G.s ? Math.min(3, G.clearanceAt(x, z)) : 3;
    if (c > bc) { bc = c; bx = x; bz = z; } if (c >= 1.6) break;
  }
  ent.pos.set(bx, groundY(bx, bz), bz);
}
function rivalLook(cls, lvl) {
  const C = D.CLASSES[cls], t = D.tierOf(lvl);
  const setCol = lvl >= 12 && Math.random() < 0.5 ? D.SETS[cls][Math.min(2, Math.floor((lvl - 12) / 10))].color : null;
  return { top: setCol || C.color, pants: setCol || 0x4a3a2a, boots: 0x3a2a1a, trim: C.trim, head: C.head, headColor: setCol || C.trim, weapon: C.weapon, weaponColor: [0x9a9a9a, 0xb0b8c0, 0xd0d8e0, 0x6a6a8a, 0xff8a4a, 0x5f9ec8, 0x4fb88a, 0x9a7ae0, 0xffd86a].at(Math.min(t, 8)), weaponGlow: t >= 3 ? C.trim : null, skin: pick([0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac]), shoulders: cls === 'fighter', armor: C.armor, hair: pick(HAIR), hairStyle: pick(['spiky', 'long', 'pony']), seed: randi(0, 9), outline: G.settings.quality !== 'low', cape: cls !== 'archer' ? pick([0x6a1a1a, 0x1a1a2a, 0x2a4a2a]) : null };
}
function spawnRival() {
  const cls = pick(Object.keys(D.CLASSES));
  const lvl = rivalLevel(), wtype = pick(classWtypes(cls)) || null; // rivals carry one of their class's weapon types
  const mesh = buildHero({ ...rivalLook(cls, lvl), wtype, gender: Math.random() < 0.5 ? 'f' : 'm' });
  const st = rivalStats(cls, lvl, wtype);
  const name = pick(D.RIVAL_NAMES) + (Math.random() < 0.4 ? randi(1, 99) : '');
  const ent = { kind: 'rival', cls, wtype, name, lvl, st, mesh, pos: mesh.position, yaw: 0, hp: st.maxHp, maxHp: st.maxHp, home: { x: 0, z: -15, r: 60 }, atkT: 1, wanderT: 0, skillT: rand(4, 8), anim: { t: 0, atk: 0 }, stun: 0, root: 0, def: { name } };
  placeInHome(ent);
  ent.rank = rivalRank(); rivalPlate(ent);
  scene.add(mesh); addPickProxy(ent, 1, 2.6); G.ents.push(ent);
}

// AI rivals: same bracket as the hero (match making), level hero ±2 inside the bracket, a rank title on the nameplate
// v0.15: rivals are "geared" to the hero's own power (knob pvpRivalPct, default 0.85 ± 0.1 per rival), with class shape
// (a rival mage has less HP/defense than a rival fighter). The floor is the old ungeared rival. Warfront NPCs are a stand-in
// for real players: knob warfrontRivals sets how many spawn (0 = none, for when live players arrive).
const RIVAL_SHAPE = { fighter: { hp: 1, def: 1, atk: 1 }, cleric: { hp: 0.8, def: 0.83, atk: 0.85 }, archer: { hp: 0.55, def: 0.6, atk: 1 }, mage: { hp: 0.55, def: 0.55, atk: 1.1 } };
function rivalStats(cls, lvl, wtype) {
  const wv = (f) => D.wtypeVal(wtype, f); // weapon type: speed, range, pierce (damage stays geared to the hero)
  const alloc = {}; for (const [k, v] of Object.entries(D.CLASSES[cls].suggest)) alloc[k] = v * (lvl - 1);
  const fake = computeStats({ cls, level: lvl, equip: {}, alloc, promo: D.promoForLevel(lvl) });
  const h = G.st, me = RIVAL_SHAPE[G.s.cls] || RIVAL_SHAPE.fighter, R = RIVAL_SHAPE[cls], pct = Math.max(0.1, knobOr('pvpRivalPct', 0.85) + rand(-0.1, 0.1));
  const lvF = 1 + 0.03 * (lvl - G.s.level); // a level above you is a little stronger
  const crit = 1 + Math.min(60, h.crit) / 100 * (h.critDmg / 100 - 1), amp = (1 + h.dmgPct / 100) * crit; // rivals carry your gear buffs too
  return { maxHp: Math.round(Math.max(fake.maxHp * 1.6, h.maxHp * pct * R.hp / me.hp * lvF)), dmg: Math.round(Math.max(fake.atk * 1.15 + lvl * 3, h.atk * pct * R.atk / me.atk * amp * lvF)),
    def: Math.round(Math.max(lvl * 6, h.def * pct * R.def / me.def)), speed: 6, atkCd: D.CLASSES[cls].speed * wv('spd'), range: D.CLASSES[cls].range > 5 ? Math.round(12 * wv('range') * 10) / 10 : 2.8, aggro: 17, pierce: wv('pierce'), wtype: wtype || null,
    aim: Math.round(Math.max(fake.aim, h.aim * pct)), eva: Math.round(Math.max(fake.eva, h.eva * pct)), res: Math.round((h.res || 0) * pct) };
}
G.rivalStats = rivalStats;
function anyCls() { return pick(Object.keys(D.CLASSES)); }
function rivalLevel() { const b = bracketDef(bracketOf(G.s.level)); return clamp(G.s.level + randi(-2, 2), b.min, b.max); }
function rivalRank() { const R = honorRanks(), w = [30, 28, 20, 12, 7, 3]; let x = Math.random() * 100; for (let i = 0; i < R.length; i++) { x -= w[i] || 1; if (x <= 0) return R[i][1]; } return R[0][1]; }
function rivalPlate(e) {
  if (e.plate) { e.mesh.remove(e.plate); e.plate.material?.map?.dispose(); }
  e.plate = nameplate(e.name, '#ff7a6a', `Lv ${e.lvl} ${D.CLASSES[e.cls].name}${e.rank ? ' · ' + e.rank : ''}`); e.plate.position.y = heroPlateY(e.mesh); e.mesh.add(e.plate);
}
function buildPlayerMesh() {
  const s = G.s, C = D.CLASSES[s.cls], e = s.equip;
  const col = (it, fallback) => it ? (it.set && D.SETS[s.cls][it.setTier] ? D.SETS[s.cls][it.setTier].color : it.rarity === 'green' ? new THREE.Color(fallback).lerp(new THREE.Color(0x4a9a4a), 0.25).getHex() : fallback) : null;
  const t = e.weapon ? D.tierOf(e.weapon.lvl) : 0;
  const setTier = ['top', 'pants', 'boots'].reduce((m, k) => (e[k]?.set && typeof e[k].setTier === 'number' ? Math.max(m, e[k].setTier) : m), -1); // highest blue set tier worn
  const look = { ...UI.heroLook(s), promo: s.promo || 0, promoPath2: s.promoPath2 || null, wtype: s.equip.weapon?.wtype || null, outline: G.settings.quality !== 'low', mainHero: true }; // shared with the title preview & paperdoll
  const old = G.p?.mesh;
  const mesh = buildHero(look);
  if (old) { mesh.position.copy(old.position); mesh.rotation.y = old.rotation.y; scene.remove(old); disposeTree(old); }
  scene.add(mesh);
  const plate = nameplate(s.name, '#9fe0ff'); plate.position.y = heroPlateY(mesh); plate.visible = false; mesh.add(plate); // own name hidden (HUD shows it)
  if (G.p) { G.p.mesh = mesh; if (!G.p.pos) G.p.pos = mesh.position.clone(); mesh.position.copy(G.p.pos); }
  return mesh;
}
// default camera distance: modelled heroes are smaller on screen (4.6 heads, ~2.2 u tall) -> 10.5 instead of 13; a pinch/wheel zoom by the player wins
const GLB_CAM_DIST = 10.5;
function defaultCamDist() { if (!G.cam.userZoom) G.cam.dist = useGLB() && G.settings.camDist === 13 ? GLB_CAM_DIST : G.settings.camDist; }
G.rebuildPlayer = () => { buildPlayerMesh(); defaultCamDist(); G.recalc(); UI.refreshPortrait?.(); MP.onLook(); };

// two-hander + shield: whichever was equipped last stays, the other goes to the bag (storage if the bag is full).
// Archer/mage can't use an offhand. Call G.equipItem() from the UI; G.recalc() also enforces it after any equip change.
function enforceOffhand() {
  const s = G.s, e = s?.equip; if (!e) return;
  if (!('offhand' in e)) e.offhand = null;
  const w = e.weapon, o = e.offhand, last = G._eqLast || {};
  const stash = (it) => { const i = s.bag.findIndex((x) => !x); if (i >= 0) { s.bag[i] = it; return true; } const j = (s.storage || []).findIndex((x) => !x); if (j >= 0) { s.storage[j] = it; G.log(`Bag full: <b>${itemName(it)}</b> sent to storage.`); return true; } return false; };
  if (o && (!D.OFFHAND_CLASSES.includes(s.cls) || !classOk(o, s.cls))) { if (stash(o)) e.offhand = null; }
  else if (o && isTwoHanded(w)) {
    const shieldNew = o.uid !== last.o && w.uid === last.w;
    if (shieldNew) { if (stash(w)) { e.weapon = null; G.toast('Two-handed weapon unequipped (shield equipped).'); } }
    else if (stash(o)) { e.offhand = null; G.toast('Shield unequipped: two-handed weapon.'); }
  }
  G._eqLast = { w: e.weapon?.uid, o: e.offhand?.uid };
}
// Equip an item from the bag (handles rings, offhand and two-hand rules). Returns {ok, reason, slot}.
G.buildScore = (s = G.s) => buildScore(s);
// ---- build focus (PvE / PvP / Balanced): item scores, upgrade arrows, keepers, ring choice and auto-equip use D.BUILD_WEIGHTS[cls][focus] ----
G.focus = () => (G.s?.focus && D.FOCUSES[G.s.focus] ? G.s.focus : 'balanced');
G.setFocus = (f) => { if (!G.s || !D.FOCUSES[f]) return G.focus(); G.s.focus = f; statsChanged(); UI.bagChanged?.(); track('focus', { focus: f, cls: G.s.cls, lvl: G.s.level }); return f; };
G.buildPoints = (cls = G.s?.cls, focus = G.focus()) => ({ ...(D.BUILD_POINTS[cls]?.[focus] || {}) });
G.buildPointsText = (cls = G.s?.cls, focus = G.focus()) => Object.entries(G.buildPoints(cls, focus)).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k.toUpperCase()} ${Math.round(v)}%`).join(' · ');
// spend all free stat points toward the focus split (of all allocated points)
G.allocFocus = () => {
  const s = G.s; if (!s || !(s.statPoints > 0)) return false;
  const P = G.buildPoints(), keys = Object.keys(P), tot = keys.reduce((a, k) => a + P[k], 0) || 1;
  if (!keys.length) return G.allocRecommended();
  while (s.statPoints > 0) {
    const spent = keys.reduce((a, k) => a + (s.alloc[k] || 0), 0) + 1;
    const k = keys.map((k) => [k, P[k] / tot - (s.alloc[k] || 0) / spent]).sort((a, b) => b[1] - a[1])[0][0];
    s.alloc[k] = (s.alloc[k] || 0) + 1; s.statPoints--;
  }
  statsChanged(); return true;
};
// ---- auto-equip: better gear (for the focus) that enters the bag is equipped; G.equipBest() does the whole bag ----
function setTiers(eq) { // number of active set-bonus tiers (blue sets 2/3, bonus sets per threshold)
  const st = computeStats({ ...G.s, equip: eq }); let t = 0;
  st.sets.active.forEach(({ n }) => { t += (n >= 2 ? 1 : 0) + (n >= 3 ? 1 : 0); });
  st.bonusSets.active.forEach(({ S, n }) => { for (const need of Object.keys(S.bonus || {})) if (n >= +need) t++; });
  return t;
}
function tryEquipBetter(it) {
  const s = G.s; if (!s || !it || it.type !== 'gear' || !G.p || G.p.dead) return null;
  const i = s.bag.indexOf(it); if (i < 0) return null;
  const u = G.upgradeScore(it); if (!u || !u.better || !u.relevant) return null;
  const slot = u.slot, cur = s.equip[slot];
  if (cur?.locked) return null; // never replace a locked item
  if (slot === 'offhand' && isTwoHanded(s.equip.weapon)) return null; // don't drop a two-hander for a shield automatically
  if (slot === 'weapon' && isTwoHanded(it) && s.equip.offhand?.locked) return null;
  const eq2 = { ...s.equip, [slot]: it }; if (slot === 'weapon' && isTwoHanded(it)) eq2.offhand = null;
  if (setTiers(eq2) < setTiers(s.equip) && !(u.score > u.vsScore * 1.1)) return null; // keep set bonuses unless clearly better (>10%)
  const from = slot === 'weapon' ? wtypeOf(cur, s.cls) : null;
  const r = G.equipItem(i); if (!r.ok) return null;
  return { item: it, slot: r.slot, delta: u.delta, from };
}
G.autoEquip = (it) => {
  if (G.settings.autoEquip === false) return null;
  const r = tryEquipBetter(it);
  if (r) { G.toast(`Auto-equipped <b>${itemName(it)}</b> (+${Math.round(r.delta)} score)`); track('autoequip', { slot: r.slot, rarity: it.rarity, lvl: it.lvl, ...(it.slot === 'weapon' ? { wtype: wtypeOf(it, G.s.cls), from: r.from || null } : {}) }); }
  return r;
};
G.equipBest = () => {
  const done = [];
  for (let k = 0; k < 16; k++) {
    const cands = G.s.bag.filter((x) => x && x.type === 'gear').map((x) => [x, G.upgradeScore(x)]).filter(([, u]) => u && u.better && u.relevant).sort((a, b) => b[1].delta - a[1].delta);
    let r = null; for (const [x] of cands) { r = tryEquipBetter(x); if (r) break; }
    if (!r) break; done.push(r);
  }
  if (done.length) G.toast(`Equipped ${done.length} better item${done.length > 1 ? 's' : ''}`); else G.toast('Already wearing your best gear');
  return done.map((d) => ({ name: itemName(d.item), slot: d.slot, delta: d.delta }));
}; // {gear, sets, statFit, skills, total} for the character panel
// opts.slot: 'ring1' | 'ring2' to pick which ring to replace (compare view)
G.equipItem = (bagIndex, opts = {}) => {
  const s = G.s, it = s.bag[bagIndex]; if (!it || it.type !== 'gear') return { ok: false, reason: 'Not equippable' };
  if (!canEquip(it, s)) return { ok: false, reason: it.lvl > s.level ? `Requires Lv ${it.lvl}` : 'Your class can\'t use this' };
  const slot = it.slot === 'ring' && (opts.slot === 'ring1' || opts.slot === 'ring2') ? opts.slot : eqSlotFor(it, s.equip, s.cls, s.focus), old = s.equip[slot];
  // owner (12-18): enhancement no longer transfers: each item keeps its own +level
  s.equip[slot] = it; s.bag[bagIndex] = old || null;
  if (slot === 'weapon' && wtypeOf(it, s.cls) !== wtypeOf(old, s.cls)) track('wtype_equip', { wtype: wtypeOf(it, s.cls), from: old ? wtypeOf(old, s.cls) : null, cls: s.cls, rarity: it.rarity, lvl: it.lvl }); // weapon type switches
  if (slot === 'offhand' && isTwoHanded(s.equip.weapon)) G._eqLast = { w: s.equip.weapon.uid, o: null };
  if (slot === 'weapon' && isTwoHanded(it)) G._eqLast = { w: null, o: s.equip.offhand?.uid };
  G.rebuildPlayer(); G.saveNow(); UI.bagChanged?.();
  return { ok: true, slot };
};
G.recalc = () => {
  const s = G.s;
  enforceOffhand();
  G.st = computeStats(s);
  G.skills = skillsFor(s, G.st);
  if (G.p) { G.p.maxHp = G.st.maxHp; G.p.maxMp = G.st.maxMp; G.p.hp = Math.min(G.p.hp, G.p.maxHp); G.p.mp = Math.min(G.p.mp, G.p.maxMp); }
  UI.renderSkillBar();
};


// ================= PROGRESSION: stat points, skill points, hotbar =================
const STAT_KEYS = ['str', 'end', 'dex', 'spr', 'int'];
const statsChanged = () => { G.recalc(); G.saveNow(); try { G.onStatsChanged?.(); } catch (e) { console.warn(e); } };
G.allocStat = (key, n = 1) => {
  const s = G.s; n = Math.floor(n);
  if (!s || !STAT_KEYS.includes(key) || n <= 0) return false;
  n = Math.min(n, s.statPoints || 0); if (n <= 0) return false;
  s.alloc[key] = (s.alloc[key] || 0) + n; s.statPoints -= n;
  statsChanged(); return true;
};
G.allocRecommended = () => {
  const s = G.s; if (!s || !(s.statPoints > 0)) return false;
  const sug = D.CLASSES[s.cls].suggest, keys = Object.keys(sug), tot = keys.reduce((a, k) => a + sug[k], 0);
  let left = s.statPoints;
  // spend toward the suggested ratio of all points (base allocation + new)
  while (left > 0) {
    const spent = keys.reduce((a, k) => a + (s.alloc[k] || 0), 0) + 1;
    const k = keys.map((k) => [k, sug[k] / tot - (s.alloc[k] || 0) / spent]).sort((a, b) => b[1] - a[1])[0][0];
    s.alloc[k] = (s.alloc[k] || 0) + 1; left--;
  }
  s.statPoints = 0; statsChanged(); return true;
};
// v0.17.3 (owner: respecs should cost a hefty fee): free up to Lv 5, then knob × level² gold (default 800 → Lv35 980,000g)
const respecCost = (k) => { const lv = G.s?.level || 1; return lv <= 5 ? 0 : Math.round(knobOr(k, 800) * lv * lv); };
G.resetStatsCost = () => respecCost('statResetMult');
G.resetSkillsCost = () => respecCost('skillResetMult');
G.skillPointsSpent = () => { const s = G.s; if (!s) return 0; return Math.max(0, Object.values(s.skills || {}).reduce((a, b) => a + (b || 0), 0) - 1); };
G.resetSkills = () => { // refunds every rank except the free starting skill; clears the hotbar of unlearned skills
  const s = G.s; if (!s) return false;
  const cost = G.resetSkillsCost(), spent = G.skillPointsSpent();
  if (!spent) { G.toast('No skill points spent.'); return false; }
  if (s.gold < cost) { G.toast(`Resetting skills costs ${cost.toLocaleString()} gold.`); return false; }
  s.gold -= cost;
  const first = treeOf(s.cls)[0].id;
  s.skills = { [first]: 1 }; s.skillPoints = (s.skillPoints || 0) + spent;
  s.hotbar = (s.hotbar || []).map((id) => (id && s.skills[id] ? id : null)); if (!s.hotbar.includes(first)) { const i = s.hotbar.indexOf(null); if (i >= 0) s.hotbar[i] = first; }
  track('respec', { kind: 'skills', lvl: s.level, cost, spent });
  G.toast(`Skills reset${cost ? ` (-${cost.toLocaleString()} gold)` : ''}. ${s.skillPoints} skill points to spend.`);
  statsChanged(); return true;
};
G.resetStats = () => {
  const s = G.s; if (!s) return false;
  const cost = G.resetStatsCost();
  if (s.gold < cost) { G.toast(`Resetting stats costs ${cost.toLocaleString()} gold.`); return false; }
  s.gold -= cost;
  const spent = STAT_KEYS.reduce((a, k) => a + (s.alloc[k] || 0), 0);
  s.alloc = { str: 0, end: 0, dex: 0, spr: 0, int: 0 }; s.statPoints = (s.statPoints || 0) + spent; track('respec', { kind: 'stats', lvl: s.level, cost, spent });
  G.toast(`Stats reset${cost ? ` (-${cost.toLocaleString()} gold)` : ''}. ${s.statPoints} points to spend.`);
  statsChanged(); return true;
};
// skills
const treeOf = (cls) => D.SKILL_TREES[cls] || [];
G.skillInfo = (id, rank) => {
  const d = skillDef(id); if (!d) return null;
  const learned = G.s?.skills?.[id] || 0;
  const r = rank || learned || 1;
  const o = skillAt(id, r);
  o.desc = skillDescText(o); o.learned = learned;
  o.next = r < (d.maxRank || 1) ? skillDescText(skillAt(id, r + 1)) : null;
  o.reqNames = (d.req || []).map((q) => skillDef(q)?.name || q);
  return o;
};
G.canLearn = (id) => {
  const s = G.s, d = skillDef(id);
  if (!s || !d || d.setSkill || !treeOf(s.cls).some((k) => k.id === id)) return { ok: false, reason: 'Not a skill of your class' };
  const rank = s.skills[id] || 0;
  if (rank >= d.maxRank) return { ok: false, reason: 'Max rank' };
  // each extra rank needs 2 more levels (rank 2 at reqLvl+2, ...)
  if (d.promo && (s.promo || 0) < d.promo) return { ok: false, reason: `Requires promotion: ${d.path ? D.promo2Path(s.cls, d.path)?.name || d.path : D.PROMOTIONS[s.cls][d.promo - 1].name}` };
  if (d.path && s.promoPath2 !== d.path) return { ok: false, reason: `Requires ${D.promo2Path(s.cls, d.path)?.name || d.path}` }; // the other second-promotion path
  const need = d.reqLvl + rank * 2;
  if (s.level < need) return { ok: false, reason: `Requires level ${need}` };
  for (const q of d.req || []) if (!s.skills[q]) return { ok: false, reason: `Requires ${skillDef(q)?.name || q}` };
  if (!(s.skillPoints > 0)) return { ok: false, reason: 'No skill points' };
  return { ok: true, reason: '' };
};
G.learnSkill = (id) => {
  const c = G.canLearn(id); if (!c.ok) { G.toast(c.reason); return false; }
  const s = G.s, d = skillDef(id);
  s.skills[id] = (s.skills[id] || 0) + 1; s.skillPoints--;
  if (s.skills[id] === 1 && d.kind !== 'passive' && !s.hotbar.includes(id)) { const i = s.hotbar.indexOf(null); if (i >= 0) s.hotbar[i] = id; }
  G.toast(`${d.icon} ${d.name} ${s.skills[id] > 1 ? `rank ${s.skills[id]}` : 'learned'}!`);
  statsChanged(); return true;
};
G.setHotbar = (slot, id) => {
  const s = G.s; if (!s || slot < 0 || slot >= HOTBAR_N) return false;
  if (id) {
    const d = skillDef(id);
    if (!d || d.setSkill || d.kind === 'passive' || !s.skills[id]) return false;
    const j = s.hotbar.indexOf(id);
    if (j >= 0 && j !== slot) s.hotbar[j] = s.hotbar[slot]; // swap
  }
  s.hotbar[slot] = id || null;
  statsChanged(); return true;
};
// Old saves (v1): grant points for the current level; skills the hero already had stay learned at rank 1.
function migrateChar(s) {
  s.alloc ||= { str: 0, end: 0, dex: 0, spr: 0, int: 0 };
  STAT_KEYS.forEach((k) => { s.alloc[k] ||= 0; });
  if (s.statPoints == null) s.statPoints = Math.max(0, D.statPointsFor(s.level) - STAT_KEYS.reduce((a, k) => a + s.alloc[k], 0));
  if (!s.skills) {
    s.skills = {};
    const legacy = D.LEGACY_SKILLS[s.cls].filter((id) => D.LEGACY_SKILL_LVL[id] <= s.level);
    legacy.forEach((id) => { s.skills[id] = 1; });
    s.skillPoints = Math.max(0, D.skillPointsFor(s.level) - Math.max(0, legacy.length - 1));
    s.hotbar = Array(HOTBAR_N).fill(null); legacy.forEach((id, i) => { s.hotbar[i] = id; });
    if (s.v !== 2 && s.level > 1) G.after(2.5, () => G.toast(`New: stat & skill points! You have <b>${s.statPoints}</b> stat and <b>${s.skillPoints}</b> skill points to spend.`, true));
  }
  if (s.skillPoints == null) s.skillPoints = 0;
  if (s.promo == null) { s.promo = s.level > D.PROMO_CAP_LVL ? 1 : 0; if (s.promo) s.promoPath = D.PROMOTIONS[s.cls][0].key; } // heroes past the cap before promotions existed keep going
  if (s.promo === 1 && s.level > D.PROMO_CAP_LVLS[1]) { s.promo = 2; s.promoPath2 = D.PROMO2[s.cls].paths[0].key; } // (dev) heroes past Lv 50 before the second promotion existed: first path
  if (s.promo >= 2 && !D.promo2Path(s.cls, s.promoPath2)) s.promoPath2 = D.PROMO2[s.cls].paths[0].key;
  for (const id of Object.keys(s.skills || {})) { const d = skillDef(id); if (!d || (d.path && d.path !== s.promoPath2)) { s.skillPoints = (s.skillPoints || 0) + s.skills[id]; delete s.skills[id]; } } // never keep the other path's skills, nor skills that no longer exist (points refunded)
  if (!Array.isArray(s.hotbar)) s.hotbar = Array(HOTBAR_N).fill(null);
  while (s.hotbar.length < HOTBAR_N) s.hotbar.push(null); // v0.19.5: 8-slot hotbars pad to 10, assignments kept
  s.hotbar = s.hotbar.slice(0, HOTBAR_N).map((id) => (id && s.skills[id] && skillDef(id) ? id : null));
  if (!Object.keys(s.skills).length) { const first = treeOf(s.cls)[0].id; s.skills[first] = 1; s.hotbar[0] = first; }
  // Story quests inserted into the main chain after a save was made (e.g. the dungeon-gate quests m3a/m3b, m5c, m7b):
  // anything that comes before a main quest the hero already has active or done counts as done, so old saves aren't gated.
  if (s.quests) {
    s.quests.done ||= {}; s.quests.active ||= {};
    for (const id of Object.keys(s.quests.active)) if (!D.QUESTS[id]) delete s.quests.active[id]; // removed/renamed quests (BUG-26)
    for (const id of Object.keys(s.quests.done)) if (!D.QUESTS[id]) delete s.quests.done[id];
    for (const [id, a] of Object.entries(s.quests.active)) { const n = D.QUESTS[id].obj.length; if (!a || !Array.isArray(a.p) || a.p.length !== n) s.quests.active[id] = { ...(a || {}), p: Array.from({ length: n }, (_, i) => +(a?.p?.[i]) || 0) }; } // objective added since the save: undefined progress never counted up (kill: undefined < n)
    const reached = Object.keys(s.quests.done).concat(Object.keys(s.quests.active)).filter((id) => D.QUESTS[id]?.main);
    for (const id of reached) {
      let pre = D.QUESTS[id].pre, guard = 0;
      while (pre && D.QUESTS[pre] && guard++ < 50) { if (!s.quests.done[pre]) { s.quests.done[pre] = 1; delete s.quests.active[pre]; } pre = D.QUESTS[pre].pre; }
    }
  }
  // loot v2: separate shields. sword_shield weapons become longswords + a white shield of the same item level; clerics get a starter shield.
  if (!s.loot2) {
    s.loot2 = 1; s.equip ||= {}; if (!('offhand' in s.equip)) s.equip.offhand = null;
    const put = (it) => { const i = s.bag.findIndex((x) => !x); if (i >= 0) { s.bag[i] = it; return true; } const j = (s.storage || []).findIndex((x) => !x); if (j >= 0) { s.storage[j] = it; return true; } return false; };
    let pending = false;
    const all = [['equip', s.equip.weapon], ...s.bag.map((x) => ['bag', x]), ...(s.storage || []).map((x) => ['st', x])];
    for (const [where, it] of all) {
      if (!it || it.type !== 'gear' || it.slot !== 'weapon' || it.wtype !== 'sword_shield' || it.split) continue;
      const sh = genShield({ lvl: it.lvl || 1, rarity: 'white' });
      if (where === 'equip' && !s.equip.offhand) s.equip.offhand = sh;
      else if (!put(sh)) { if (D.OFFHAND_CLASSES.includes(s.cls) && !s.equip.offhand && !isTwoHanded(s.equip.weapon)) s.equip.offhand = sh; else { pending = true; continue; } } // no room: retry next load (BUG-30)
      it.split = true; it.name = String(it.name).replace('Blade & Shield', 'Longsword');
    }
    if (pending) s.loot2 = 0;
    if (s.cls === 'cleric' && !s.equip.offhand) s.equip.offhand = genShield({ lvl: Math.max(1, (s.level || 1) - 2), rarity: 'white' });
  }
  // accessories v2: jewelry made before Resist existed gets its base Resist floor (once)
  // every load: make sure each item's enhancement gains match the item (fixes gains carried over from another item before v0.13.7)
  [...Object.values(s.equip || {}), ...(s.bag || []), ...(s.storage || [])].forEach((it) => migrateEnh(it)); s.enh2 = 1;
  if (!s.res1) { s.res1 = 1; [...Object.values(s.equip || {}), ...(s.bag || []), ...(s.storage || [])].forEach((it) => addBaseResist(it)); }
  // weapon types (2026-12-18): cleric / archer / mage weapons without a wtype become mace / bow / staff (same look, same numbers);
  // every load (cheap) so mailed / traded / old storage items are covered too. A hammer + shield is fixed by enforceOffhand on recalc.
  [...Object.values(s.equip || {}), ...(s.bag || []), ...(s.storage || [])].forEach((it) => migrateWtype(it)); s.wt1 = 1;
  // gear rebalance v0.20 (items.js migrateGear): items made before the gear curve are rescaled once (item.gv flag; roll % kept). Every load, so mailed / traded items are covered.
  [...Object.values(s.equip || {}), ...(s.bag || []), ...(s.storage || []), ...(s.overflow || [])].forEach((it) => migrateGear(it));
  s.v = 2;
  return s;
}
G.migrateChar = migrateChar;
// ---- class promotion ----
G.classTitle = () => D.classTitle(G.s);
// the Lv cap the hero's XP is held at until the next promotion (null = none)
const promoCap = (s) => { const c = D.PROMO_CAP_LVLS[s?.promo || 0]; return c != null && D.PROMOTIONS[s.cls]?.[s.promo || 0] && !D.PROMOTIONS[s.cls][s.promo || 0].locked ? c : null; };
G.promoCap = () => promoCap(G.s);
G.promoRequired = () => { const s = G.s; const c = promoCap(s); return !!s && c != null && s.level >= c; };
G.xpCapped = () => G.promoRequired() && G.s.xp >= D.xpToNext(G.s.level) - 1;
G.promote = (opts = {}) => {
  const s = G.s, next = (s.promo || 0) + 1, P0 = D.PROMOTIONS[s.cls]?.[next - 1];
  if (!P0 || P0.locked) { G.toast('That promotion is coming soon.'); return false; }
  if (P0.paths) { // second promotion: a permanent choice between two paths
    const path = P0.paths.find((x) => x.key === opts.path);
    if (!path) { G.toast('Choose a path first.'); return false; }
    s.promo = next; s.promoPath2 = path.key;
    const wtype = validWtype(s.cls, s.cls === 'fighter' ? s.wstyle || s.equip.weapon?.wtype : s.equip.weapon?.wtype) || wtypeOf(s.equip.weapon, s.cls) || classWtypes(s.cls)[0]; // the hero's current weapon type
    const w = genItem({ slot: 'weapon', rarity: 'green', lvl: Math.max(s.level, P0.lvl), cls: s.cls, wtype }); w.lvl = Math.min(w.lvl, s.level);
    G.addItem(w); G.log(`Received <b style="color:#5fd068">${itemName(w)}</b>`);
    if (wtype === 'sword_shield') { const sh = genShield({ lvl: s.level, rarity: 'green' }); G.addItem(sh); G.log(`Received <b style="color:#5fd068">${itemName(sh)}</b>`); }
    G.toast(`⭐ You are now ${/^[aeiou]/i.test(path.name) ? 'an' : 'a'} <b>${path.name}</b>! ⭐<br><span style="font-size:14px">${path.desc}</span>`, true);
    track('promote', { cls: s.cls, promo: next, path: path.key, lvl: s.level });
    pillar(G.p.pos, path.color || 0xffd84a, 12); burst(G.p.pos, path.color || 0xffd84a, 60, 10, 1);
    levelCheck();
    buildPlayerMesh(); statsChanged(); UI.refreshPortrait?.(); UI.bagChanged?.();
    return true;
  }
  const P = P0;
  s.promo = next; s.promoPath = P.key;
  if (s.cls === 'fighter') { // Gladiator chooses a weapon style: reward weapon of that style
    const wtype = validWtype('fighter', opts.wtype) || validWtype('fighter', s.equip.weapon?.wtype) || 'sword_shield';
    s.wstyle = wtype;
    const w = genItem({ slot: 'weapon', rarity: 'green', lvl: Math.max(s.level, P.lvl), cls: s.cls, wtype }); w.lvl = Math.min(w.lvl, s.level);
    G.addItem(w); G.log(`Received <b style="color:#5fd068">${itemName(w)}</b>`);
    if (wtype === 'sword_shield') { const sh = genShield({ lvl: Math.min(s.level, Math.max(s.level, P.lvl)), rarity: 'green' }); G.addItem(sh); G.log(`Received <b style="color:#5fd068">${itemName(sh)}</b>`); }
  }
  G.toast(`⭐ You are now ${/^[aeiou]/i.test(P.name) ? 'an' : 'a'} <b>${P.name}</b>! ⭐<br><span style="font-size:14px">${P.desc}</span>`, true);
  track('promote', { cls: s.cls, promo: next, path: P.key, lvl: s.level });
  pillar(G.p.pos, 0xffd84a, 10); burst(G.p.pos, 0xffd84a, 40, 9, 1);
  levelCheck();
  buildPlayerMesh(); statsChanged(); UI.refreshPortrait?.(); UI.bagChanged?.();
  return true;
};

// ---- Trial of the Mirror (second promotion, objective {t:'mirror', zone, x, z, r, label}) ----
// A hostile copy of the hero (same class, look, level, learned skills and stat build), tougher by knobs promo2CloneHp /
// promo2CloneDmg. Manual only: auto-play is stopped and refused while it lasts; companions wait outside. Losing ends the
// trial (retry after knob promo2MirrorCd seconds); fleeing the shrine ends it too (no cooldown). Winning completes the objective.
G.mirror = null;
const mirrorObj = () => { const s = G.s; if (!s?.quests) return null; for (const id of Object.keys(s.quests.active)) { const q = Q[id]; if (!q) continue; const i = q.obj.findIndex((o) => o.t === 'mirror'); if (i >= 0 && !(s.quests.active[id].p[i] >= 1)) return { id, i, o: q.obj[i] }; } return null; };
function mirrorStats() {
  const h = G.st, hpM = knobOr('promo2CloneHp', 1.2), dmgM = knobOr('promo2CloneDmg', 1.15);
  const crit = 1 + Math.min(60, h.crit || 0) / 100 * ((h.critDmg || 150) / 100 - 1), amp = (1 + (h.dmgPct || 0) / 100) * crit;
  const C = D.CLASSES[G.s.cls];
  return { maxHp: Math.round(h.maxHp * hpM), dmg: Math.round(h.atk * amp * dmgM), spell: Math.round(Math.max(h.atk, h.spell || 0) * amp * dmgM), def: Math.round(h.def || 0), speed: 6.2, atkCd: h.atkSpd || C.speed,
    range: C.range > 5 ? Math.round(12 * (h.wrange || 1) * 10) / 10 : 2.8, aggro: 40, pierce: h.pierce || 0, aim: Math.round(h.aim || 0), eva: Math.round(h.eva || 0), res: Math.round(h.res || 0) };
}
G.mirrorStats = mirrorStats;
function mirrorSkills() { // the hero's own learned active skills (damage, heals, shields)
  const s = G.s;
  return Object.entries(s.skills || {}).map(([id, r]) => r > 0 && skillAt(id, r)).filter((k) => k && !k.passive && !k.setSkill && (k.mult > 0 || k.kind === 'heal' || k.kind === 'shield'));
}
function mirrorStart(m) {
  const s = G.s, p = G.p, o = m.o;
  if (AP) stopAutoPlay('mirror', 'The Mirror must be faced by your own hand');
  G.cancelAutoWalk?.(); p.auto = false;
  // companions wait outside the shrine (their contracts keep running; they come back after the trial)
  const comps = G.ents.filter((e) => e.kind === 'companion'); comps.forEach((e) => { scene.remove(e.mesh); disposeTree(e.mesh); });
  if (comps.length) { G.ents = G.ents.filter((e) => e.kind !== 'companion'); G.log('Your companions wait outside the shrine.'); }
  const st = mirrorStats();
  const mesh = buildHero({ ...UI.heroLook(s), promo: s.promo || 0, promoPath2: s.promoPath2 || null, wtype: s.equip.weapon?.wtype || null, outline: G.settings.quality !== 'low' });
  const a = p.yaw, x = clamp(p.pos.x + Math.sin(a) * 7, o.x - o.r - 6, o.x + o.r + 6), z = clamp(p.pos.z + Math.cos(a) * 7, o.z - o.r - 6, o.z + o.r + 6);
  const name = `Reflection of ${s.name}`;
  const ent = { kind: 'rival', mirror: true, cls: s.cls, name, lvl: s.level, st, mesh, pos: mesh.position, yaw: 0, hp: st.maxHp, maxHp: st.maxHp, home: { x: o.x, z: o.z, r: o.r + 25 }, leash: 70,
    atkT: 1.5, wanderT: 99, skillT: 3, potT: 0, skills: mirrorSkills(), skI: 0, anim: { t: 0, atk: 0 }, stun: 0, root: 0, debuffs: [], def: { name, glow: 0xb8e8ff }, quest: m.id };
  mesh.position.set(x, groundY(x, z), z);
  ent.plate = nameplate(name, '#b8e8ff', `Lv ${s.level} ${D.classTitle(s)} · Trial of the Mirror`); ent.plate.position.y = heroPlateY(mesh); mesh.add(ent.plate);
  scene.add(mesh); addPickProxy(ent, 1, 2.6); G.ents.push(ent);
  G.mirror = { ent, id: m.id, o, t0: now() };
  burst(ent.pos, 0xb8e8ff, 40, 8, 1); pillar(ent.pos, 0xb8e8ff, 8);
  G.after(1.2, () => { if (G.mirror?.ent === ent && !ent.dead && !p.dead) { aggroOn(ent, false); G.target = G.target || ent; } });
  G.toast('🪞 <b>Trial of the Mirror</b><br><span style="font-size:14px">Your reflection steps out of the glass. Defeat it with your own hands.</span>', true);
  track('mirror', { phase: 'start', cls: s.cls, lvl: s.level });
  G.onAutoPlay?.();
}
function mirrorEnd(result) {
  const M = G.mirror; if (!M) return; G.mirror = null;
  const e = M.ent, s = G.s;
  if (result !== 'win') { // the reflection steps back into the glass
    burst(e.pos, 0xb8e8ff, 20, 6, 1);
    scene.remove(e.mesh); disposeTree(e.mesh); G.ents = G.ents.filter((x) => x !== e); G.pick = G.pick.filter((p) => p.userData.ent !== e); if (G.target === e) G.target = null;
  } else G.after(3, () => { scene.remove(e.mesh); disposeTree(e.mesh); G.ents = G.ents.filter((x) => x !== e); G.pick = G.pick.filter((p) => p.userData.ent !== e); });
  if (result === 'loss') { s.mirrorCd = Date.now() + knobOr('promo2MirrorCd', 60) * 1000; G.log(`🪞 Your reflection won. The shrine will answer again in ${Math.round(knobOr('promo2MirrorCd', 60))} s.`); }
  if (result === 'fled') G.toast('🪞 You left the shrine. The reflection fades back into the glass.');
  G.companions?.onZone?.(); // companions rejoin (after a loss they meet the hero wherever it respawns)
  track('mirror', { phase: result, cls: s.cls, lvl: s.level, secs: Math.round(now() - M.t0) });
  G.onAutoPlay?.();
}
function mirrorWin(e) {
  const M = G.mirror, s = G.s, a = M && s.quests.active[M.id];
  if (a) { const i = Q[M.id].obj.findIndex((o) => o.t === 'mirror'); a.p[i] = 1; }
  burst(e.pos, 0xffffff, 50, 10, 1); pillar(e.pos, 0xb8e8ff, 10);
  mirrorEnd('win');
  G.toast(`🪞 <b>The reflection shatters!</b><br><span style="font-size:14px">Return to ${D.NPCS[Q[M.id].giver].name} in Solspire to choose your path.</span>`, true);
  questChanged();
}
function mirrorCheck() {
  const M = G.mirror, p = G.p, s = G.s; if (!p || !s) return;
  if (M) {
    if (!G.ents.includes(M.ent)) { G.mirror = null; return; } // zone changed
    if (!M.ent.dead && (s.zone !== M.o.zone || Math.hypot(p.pos.x - M.o.x, p.pos.z - M.o.z) > M.o.r + 30)) mirrorEnd('fled');
    return;
  }
  if (p.dead) return;
  const m = mirrorObj(); if (!m || s.zone !== m.o.zone) return;
  if (Math.hypot(p.pos.x - m.o.x, p.pos.z - m.o.z) > (m.o.r || 8)) return;
  if ((s.mirrorCd || 0) > Date.now()) { if (!s._mirrorCdWarn || s._mirrorCdWarn < Date.now() - 8000) { s._mirrorCdWarn = Date.now(); G.toast(`🪞 The glass is still dark. Try again in ${Math.ceil((s.mirrorCd - Date.now()) / 1000)} s.`); } return; }
  mirrorStart(m);
}
G.mirrorCheck = mirrorCheck;
// the reflection's own moves: the hero's skills on a timer, a potion on a cooldown when hurt
function mirrorTick(e, dt, dP) {
  const p = G.p;
  if (e.hp < e.maxHp * 0.45 && now() >= e.potT) { e.potT = now() + knobOr('promo2ClonePotCd', 14); const h = Math.round(e.maxHp * 0.25); e.hp = Math.min(e.maxHp, e.hp + h); floater(e.pos, '+' + h, 'heal', entH(e) * 0.8); burst(e.pos, 0x6fd86a, 10, 3); G.log('🪞 Your reflection drinks a potion.'); }
  if (e.silence > 0 || !e.skills.length) return;
  e.skillT -= dt; if (e.skillT > 0) return;
  const sk = e.skills[e.skI++ % e.skills.length];
  if (sk.kind === 'heal' || sk.kind === 'shield') { const h = Math.round(e.maxHp * (sk.pct || 0.15) * 0.6); e.hp = Math.min(e.maxHp, e.hp + h); floater(e.pos, '+' + h, 'heal', entH(e) * 0.8); pillar(e.pos, 0xb8e8ff, 4); e.skillT = rand(4, 6); return; }
  const reach = Math.max(e.st.range, sk.range || sk.radius || 3) + 1;
  if (dP > reach) { e.skI--; e.skillT = 0.5; return; }
  e.skillT = rand(3.5, 6); e.anim.atk = 0.001;
  const dmg = e.st.spell * Math.min(2.5, (sk.mult || 1) * Math.min(3, sk.ticks || 1) * 0.6) * knobOr('promo2CloneSkill', 1), magic = e.cls === 'mage' || e.cls === 'cleric';
  floater(e.pos, `${sk.icon || ''} ${sk.name}`, 'miss', entH(e) + 0.6);
  const hit = () => { if (!e.dead && !p.dead) { hurtPlayer(dmg, e, { magic }); if (sk.stun) p.stun = Math.max(p.stun || 0, Math.min(1.2, sk.stun * 0.6)); } };
  if (e.st.range > 5 || (sk.range || 0) > 5) projectile(e.pos, p, sk.bolt || 0xb8e8ff, hit, { speed: 26, arrow: e.cls === 'archer' }); else { slash(e.pos, e.yaw, 0xb8e8ff, 2.6); G.after(0.2, hit); }
}
// Enhancement at the blacksmith (UI may call this; returns {ok, success, from, to})
G.enhanceProtectGold = (it) => D.ENHANCE.protectGold(it, Net.knobs?.enhProtectMult ?? D.ENHANCE.protectMult);
G.enhanceItem = (uidv, opts = {}) => {
  const s = G.s, all = [...Object.values(s.equip), ...s.bag].filter(Boolean), it = all.find((x) => x.uid === uidv);
  if (!it || it.type !== 'gear') return { ok: false };
  const E = D.ENHANCE, risky = it.plus + 1 >= E.dropOnFailFrom, protect = !!opts.protect && risky;
  const gold = E.gold(it) + (protect ? G.enhanceProtectGold(it) : 0), sh = E.shards(it);
  if (s.gold < gold || G.count('cons', 'shard') < sh || it.plus >= E.max) return { ok: false };
  s.gold -= gold; G.removeItems('cons', 'shard', sh);
  const from = it.plus; let success = false;
  migrateEnh(it); it.enhGains ||= [];
  if (Math.random() < E.chance[it.plus]) { it.plus++; const g = rollEnhGain(it); it.enhGains.push(g); success = true; G.toast(`✨ Success! ${itemName(it)}${Object.keys(g).length ? ` <span style="font-size:13px">(${Object.entries(g).map(([k, v]) => `+${v} ${k.toUpperCase()}`).join(' ')})</span>` : ''}`, true); }
  else if (risky && protect) G.toast(`💥 Failed, but your protection held: still +${it.plus}.`, true);
  else if (risky) { it.plus--; it.enhGains.pop(); G.toast(`💥 Failed… the item dropped to +${it.plus}`, true); }
  else G.toast('💥 Failed. The materials are lost.');
  track('enhance', { from, to: it.plus, success, protect, slot: it.slot, lvl: it.lvl, rarity: it.rarity, ...(it.slot === 'weapon' ? { wtype: wtypeOf(it) } : {}) });
  if (Object.values(s.equip).includes(it)) G.rebuildPlayer();
  G.saveNow();
  return { ok: true, success, from, to: it.plus };
};

// ================= MOUNTS =================
const MOUNTS = [{ lvl: 5, kind: 'emberhorse', name: 'Emberhorse' }, { lvl: 15, kind: 'fluffbird', name: 'Fluffbird' }, { lvl: 25, kind: 'frostwolf', name: 'Frostwolf' },
  { lvl: 40, kind: 'stormstrider', name: 'Stormstrider', spd: 1.8, q: 'sc9' }, { lvl: 50, kind: 'sunmane', name: 'Sunmane', spd: 1.9 }, { lvl: 60, kind: 'ashwing', name: 'Ashwing', spd: 2.0 }];
G.mount = null;
G.bestMount = () => MOUNTS.filter((m) => G.s.level >= m.lvl && (!m.q || G.s.quests?.done?.[m.q])).pop() || null;
G.dismount = () => {
  if (!G.mount) return;
  const r = G.mount.root; scene.remove(r); disposeTree(r); G.mount = null; // free the mount's GPU memory (was leaked on every dismount)
  document.getElementById('btnMount')?.classList.remove('on');
};
G.toggleMount = () => {
  if (G.mount) { G.dismount(); return; }
  if (!MODELS.buildMount) { G.toast('Mounts are coming soon!'); return; }
  if (G.p.dead || G.Z.kind === 'dungeon') { G.toast('You cannot ride here.'); return; }
  const m = G.bestMount(); if (!m) { G.toast('You can ride a mount from level 5.'); return; }
  const root = MODELS.buildMount(m.kind, Math.min(2, Math.floor(G.s.level / 12)));
  root.position.copy(G.p.pos); root.rotation.y = G.p.mesh.rotation.y; scene.add(root);
  G.mount = { root, kind: m.kind, spd: m.spd || 1.65 };
  G.p.auto = false; burst(G.p.pos, 0xffd27a, 14, 4, 0.6);
  document.getElementById('btnMount')?.classList.add('on');
};
const _seat = new THREE.Vector3();
function syncPlayerMesh(moving, t) {
  const p = G.p;
  if (G.mount) {
    const r = G.mount.root; r.position.copy(p.pos); r.rotation.y = p.mesh.rotation.y;
    MODELS.animateMount?.(r, { t, moving, speed01: moving ? 1 : 0 });
    const seat = r.userData.parts?.seat;
    if (seat) { r.updateMatrixWorld(true); seat.getWorldPosition(_seat); p.mesh.position.copy(_seat); }
    else p.mesh.position.copy(p.pos).add(new THREE.Vector3(0, 1.2, 0));
  } else p.mesh.position.copy(p.pos);
}
// ================= WARFRONT BRACKETS, HONOR, RANKS (v0.10) =================
// Brackets / rank thresholds come from net.js (Net.BRACKETS, Net.HONOR_RANKS, Net.rankTitle, Net.bracketOf); local fallbacks.
const FALLBACK_RANKS = [[0, 'Recruit'], [100, 'Skirmisher'], [400, 'Vanguard'], [1200, 'Warden'], [3000, 'Champion'], [7500, 'Warlord']];
const honorRanks = () => Net.HONOR_RANKS || FALLBACK_RANKS;
const bracketOf = (lv) => (Net.bracketOf ? Net.bracketOf(lv) : (D.PVP_BRACKETS.find((b) => (+lv || 1) <= b.max) || D.PVP_BRACKETS[D.PVP_BRACKETS.length - 1]).id);
const bracketDef = (b) => (Net.BRACKETS || D.PVP_BRACKETS).find((x) => x.id === b) || D.PVP_BRACKETS[b - 1];
const rankIdx = (h) => { let k = 0; honorRanks().forEach(([n], i) => { if ((h || 0) >= n) k = i; }); return k; };
G.bracketOf = bracketOf;
G.brackets = () => (Net.BRACKETS || D.PVP_BRACKETS).map((b) => ({ ...b, honor: G.honor(b.id), title: G.rankTitle(G.s, b.id), current: G.s ? bracketOf(G.s.level) === b.id : false }));
G.honor = (b) => { const s = G.s; if (!s) return 0; b = b || bracketOf(s.level); return s.honorB?.[b] || 0; }; // all-time honor earned in a bracket (local)
G.rankTitle = (s = G.s, b) => { if (!s) return ''; b = b || bracketOf(s.level || 1); const h = s.honorB?.[b] || 0; return Net.rankTitle ? Net.rankTitle(h) : honorRanks()[rankIdx(h)][1]; };
G.rankIndex = (b, s = G.s) => rankIdx(s?.honorB?.[b || bracketOf(s?.level || 1)] || 0);
G.honorRanks = honorRanks;
function syncRank() { const s = G.s; if (!s) return; s.honorB ||= {}; const b = bracketOf(s.level); s.honorTotal = s.honorB[b] || 0; s.honorRank = G.rankTitle(s, b); s.rankTitle = s.honorRank; s.honorBracket = b; }
G.syncRank = syncRank;
// every honor gain: spendable s.honor + all-time honor in the current bracket (+ the running Warfront match)
function addHonor(n, src, live) { // live: a live-PvP kill (the server submits it to the leaderboard, not this match)
  const s = G.s; n = Math.round(n); if (!s || n <= 0) return;
  s.honorB ||= {}; const b = bracketOf(s.level), before = G.rankTitle(s, b);
  s.honor = (s.honor || 0) + n; s.honorB[b] = (s.honorB[b] || 0) + n;
  if (PVPM) { if (PVPM.b !== b) { endMatch('bracket'); startMatch(); } if (!live) PVPM.honor += n; }
  syncRank();
  if (s.honorRank !== before) { G.toast(`⚔️ New Warfront rank: <b>${s.honorRank}</b> (Lv ${bracketDef(b).min}–${bracketDef(b).max})`, true); track('pvp_rank', { bracket: b, title: s.honorRank }); }
  if (PVPM && (PVPM.honor >= D.HONOR_MATCH.maxHonor || now() - PVPM.t0 >= D.HONOR_MATCH.maxSecs)) { endMatch('full'); startMatch(); }
}
G.addHonor = addHonor;
// a Warfront "match": entering the Warfront until leaving / dying / 10 min / 150 honor. Submitted to the leaderboard (Net.submitHonor).
let PVPM = null;
function startMatch() { PVPM = { b: bracketOf(G.s.level), honor: 0, kills: 0, deaths: 0, t0: now(), rivals: G.Z?.rivals || 0 }; }
function endMatch(why) {
  const M = PVPM; PVPM = null; if (!M) return;
  const secs = Math.round(now() - M.t0), amount = Math.min(D.HONOR_MATCH.maxHonor, M.honor);
  track('pvp_match', { bracket: M.b, honor: M.honor, kills: M.kills, deaths: M.deaths, secs, why });
  if (amount > 0) { try { Net.submitHonor?.(M.b, amount, { kills: M.kills, deaths: M.deaths, won: M.kills > M.deaths, secs, rivals: M.rivals })?.catch?.(() => {}); } catch (e) { console.warn(e); } }
  G.lastMatch = { ...M, secs, amount, why };
}
G.pvpMatch = () => (PVPM ? { ...PVPM, secs: Math.round(now() - PVPM.t0) } : null);
G.endPvpMatch = (why = 'manual') => endMatch(why);

// ---- Honor Quartermaster shop: PvP armor (pvp1..4) + jewelry (pvpj1..4) per bracket, rank-gated, paid in honor ----
const HS_CACHE = {};
function honorShopList() {
  const s = G.s, out = [];
  for (const P of D.PVP_GEAR) for (const [slot, [cf, rk]] of Object.entries(D.PVP_PIECES)) {
    const jew = isAcc(slot), id = `${jew ? 'pvpj' : 'pvp'}${P.n}:${slot}`;
    const item = (HS_CACHE[s.cls + id] ||= genPvpPiece(s.cls, P.n, slot));
    const cost = Math.round(P.cost * cf / 5) * 5, need = honorRanks()[rk], have = G.rankIndex(P.n);
    let reason = '';
    if (have < rk) reason = `Requires ${need[1]} rank (Lv ${bracketDef(P.n).min}–${bracketDef(P.n).max} Warfront)`;
    else if ((s.honor || 0) < cost) reason = `Need ${cost} Honor`;
    out.push({ id, bracket: P.n, set: jew ? 'pvpj' + P.n : 'pvp' + P.n, setName: jew ? P.jname : P.name, slot, name: item.name, lvl: item.lvl, cost, rank: need[1], rankIdx: rk, ok: !reason, reason, item });
  }
  return out;
}
G.honorShop = () => (G.s ? honorShopList() : []);
G.buyHonorItem = (id) => {
  const s = G.s, e = honorShopList().find((x) => x.id === id);
  if (!e) return { ok: false, reason: 'Unknown item' };
  if (!e.ok) return { ok: false, reason: e.reason };
  if (G.freeSlots() < 1) return { ok: false, reason: 'Your bag is full' };
  const it = genPvpPiece(s.cls, e.bracket, e.slot);
  if (!G.addItem(it)) return { ok: false, reason: 'Your bag is full' };
  s.honor -= e.cost; G.log(`Bought <b style="color:#4fa3ff">${itemName(it)}</b> for ${e.cost} Honor`);
  track('honor_buy', { id, cost: e.cost, bracket: e.bracket, lvl: s.level });
  UI.bagChanged?.(); G.saveNow();
  return { ok: true, item: it };
};

// ---- dungeon gates (v0.10): Z.minLevel + optional story quest (Z.reqQuest turned in); over-levelled heroes get grey XP, no blue drops ----
G.zoneReq = (zoneId) => {
  const Z = D.ZONES[zoneId], s = G.s;
  if (!Z) return { minLevel: 0, quest: null, ok: false, reason: 'Unknown place' };
  const minLevel = Z.minLevel || 0, q = Z.reqQuest && Q[Z.reqQuest] ? { id: Z.reqQuest, name: Q[Z.reqQuest].name, giver: Q[Z.reqQuest].giver, done: !!s?.quests.done[Z.reqQuest] } : null;
  const over = !!(Z.maxLevel && s && s.level >= Z.maxLevel + D.DUNGEON_OVERLVL);
  let ok = true, reason = '';
  const need = [];
  if (s && s.level < minLevel) need.push(`Lv ${minLevel}`);
  if (q && !q.done) need.push(`the quest "${q.name}"`);
  if (need.length) { ok = false; reason = `Requires ${need.join(' and ')}`; }
  return { minLevel, maxLevel: Z.maxLevel || null, quest: q, ok, reason, over, overNote: over ? 'Too high level: no XP or set drops here' : '' };
};
G.zoneGate = G.zoneReq; // alias used by the UI
const overLevelled = () => G.Z?.kind === 'dungeon' && !!G.Z.maxLevel && G.s.level >= G.Z.maxLevel + D.DUNGEON_OVERLVL;
G.overLevelled = overLevelled;
// ---- XP lock (Chronicler): no XP from any source while locked; quests still give gold/items ----
G.xpLockCost = () => D.xpLockFee(G.s?.level || 1);
G.xpLocked = () => !!G.s?.xpLocked;
G.toggleXpLock = () => {
  const s = G.s; if (!s) return { ok: false, reason: 'No hero' };
  const near = G.ents.some((e) => e.kind === 'npc' && (e.id === D.XPLOCK_NPC || D.NPCS[e.id]?.services?.includes('xplock')) && dist2(e.pos, G.p.pos) < 8); // any Chronicler (Thornwick, Tamsin in Solspire)
  if (!near && !G._xpLockAnywhere) return { ok: false, reason: 'Visit a Chronicler (Thornwick or Solspire).' };
  if (s.xpLocked) { s.xpLocked = false; G.toast('🔓 Experience unlocked'); track('xplock', { on: false, lvl: s.level }); }
  else {
    const fee = G.xpLockCost(); if (s.gold < fee) return { ok: false, reason: `Not enough gold (${fee}g)` };
    s.gold -= fee; s.xpLocked = true; G.toast(`🔒 Experience locked at Lv ${s.level}`); track('xplock', { on: true, lvl: s.level, fee });
  }
  statsChanged(); UI.updateHud?.();
  return { ok: true, locked: !!s.xpLocked };
};
// Zone change with the loading screen (used by portals, fast travel, recall, respawn)
G.travel = (key, at) => {
  const gate = G.zoneReq(key);
  if (!gate.ok) { G.toast(`🔒 ${D.ZONES[key].name}: ${gate.reason}`); return false; }
  G.dismount();
  if (UI.withLoading) { UI.withLoading(`Travelling to ${D.ZONES[key].name}…`, () => G.loadZone(key, at)); return; }
  G.loadZone(key, at);
};

// ================= ZONES =================
// Free GPU memory of meshes we drop for good. Cached/shared geometries, materials and textures are safe to dispose
// too: three.js simply re-uploads them the next time something still using them renders.
function disposeTree(root) {
  if (!root) return;
  const seen = new Set();
  root.traverse((o) => {
    if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); if (!o.geometry.userData?.shared) o.geometry.dispose(); }
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) {
      if (seen.has(m)) continue; seen.add(m); if (m.userData?.shared) continue; // cached/shared (e.g. character atlases): keep
      for (const k in m) { const v = m[k]; if (v && v.isTexture && !seen.has(v)) { seen.add(v); v.dispose(); } }
      m.dispose();
    }
    if (o.skeleton?.boneTexture) o.skeleton.boneTexture.dispose();
  });
}
G.disposeTree = disposeTree;
function clearZone() {
  G.ents.forEach((e) => { if (e.kind === 'rplayer') return; scene.remove(e.mesh); if (e.mesh && e.mesh !== G.p?.mesh) disposeTree(e.mesh); }); // rplayer: live players' models belong to mp.js
  G.ents = []; G.pick = [];
  G.fx.forEach((f) => f.obj && scene.remove(f.obj)); G.fx = [];
  G.timers = []; G.target = null; MECH.reset();
  if (world) world.dispose();
  if (G.bossSign) G.bossSign = null;
}
G.loadZone = (key, at) => {
  const prev = G.s.zone;
  if (ENC && prev !== key) encEnd(false, 'You left the area');
  if (AP && AP.mode !== 'quest' && !AP.sellTrip && prev !== key) stopAutoPlay('zone', 'Auto-play off (left the area)');
  G.dismount?.();
  clearZone();
  const Z = D.ZONES[key];
  G.s.zone = key; G.Z = Z; G.zoneT0 = performance.now();
  if (prev !== key) track('zone', { zone: key, from: prev, lvl: G.s.level });
  if (PVPM && !Z.pvp) endMatch('leave');
  if (Z.pvp && !PVPM) startMatch();
  world = buildZone(key, Z, scene, { low: G.settings.quality === 'low' });
  G.world = world;
  NAV = null; navReset();
  if (!G.s.discovered.includes(key)) { G.s.discovered.push(key); if (Z.kind !== 'dungeon') G.toast(`Discovered: ${Z.name}`); }
  // lighting mood
  const dark = Z.kind === 'dungeon' || Z.dark;
  hemi.intensity = Z.kind === 'dungeon' ? 1.5 : Z.dark ? 1.1 : Z.snow ? 0.9 : 1.35; sun.intensity = Z.kind === 'dungeon' ? 0.9 : Z.dark ? 1.4 : Z.snow ? 1.9 : 3.0; fill.intensity = Z.kind === 'dungeon' ? 0.3 : 0.6;
  hemi.color.set(Z.lava ? 0xffd0a8 : Z.snow ? 0xe8f4ff : 0xfff4e0); hemi.groundColor.set(Z.lava ? 0x5a2a1a : Z.snow ? 0x8aa0b4 : Z.dark ? 0x2a3a2a : 0x5a4a32);
  sun.color.set(Z.lava ? 0xffb07a : Z.snow ? 0xeaf4ff : dark ? 0xa0b8ff : 0xfff0d0);
  // player position
  let pos = at;
  if (!pos) {
    if (Z.kind === 'dungeon') pos = [Z.rooms[0][0], Z.rooms[0][1]];
    else { const back = Z.portals.find((p) => p.to === prev); if (back) { const len = Math.hypot(back.x, back.z) || 1; pos = [back.x - back.x / len * 10, back.z - back.z / len * 10]; } else pos = Z.spawn; }
  }
  if (!G.p) G.p = { kind: 'player', hp: 1, mp: 1, maxHp: 1, maxMp: 1, anim: { t: 0, atk: 0 }, yaw: 0, atkT: 0, lastCombat: 0, stun: 0, dead: false };
  if (!G.p.mesh) buildPlayerMesh(); else scene.add(G.p.mesh);
  G.p.pos.set(pos[0], groundY(pos[0], pos[1]), pos[1]);
  G.p.mesh.position.copy(G.p.pos); HERO.resetSway(G.p.mesh);
  G.cam.yaw = (pos === Z.spawn ? world.spawnView?.yaw : null) ?? (Z.kind === 'dungeon' ? Math.atan2(Z.rooms[0][0] - Z.rooms[1][0], Z.rooms[0][1] - Z.rooms[1][1]) : Math.atan2(G.p.pos.x, G.p.pos.z) + 0.8); // BUG-22: world may suggest a spawn view
  if (G.p.dead) { G.p.dead = false; G.p.hp = Math.round(G.p.maxHp * 0.6); G.p.mp = Math.round(G.p.maxMp * 0.6); }
  $('death').classList.add('hidden'); G.p.auto = false; G.walkTo = null; G.queued = null; G.selNpc = null; G.hover = null; G.softTarget = null;
  // npcs
  (Z.npcs || []).forEach(spawnNpc);
  (Z.mercs || []).forEach(spawnNpc); // field-camp mercenary captains
  // mobs
  if (!MP.serverMobsZone(key)) spawnFieldMobs(Z); // MP HOOK: with live multiplayer the server owns field monsters
  if (Z.kind === 'dungeon') {
    G.bossKey = Z.boss.key;
    if (!MP.serverMobsZone(key)) { spawnDungeonMobs(Z); trySpawnBoss(); } // MP HOOK: with live multiplayer the party's instance runs on the server
  } else G.bossKey = null;
  const nRiv = Z.rivals ? Math.round(knobOr('warfrontRivals', Z.rivals)) : 0;
  for (let i = 0; i < nRiv; i++) spawnRival();
  G.sunDir = null; dayT = 0;
  UI.onZone();
  G.toast(`${Z.name}<br><span style="font-size:13px;color:#cdb">Level ${Z.lvl}${Z.safe ? ' · Safe zone' : Z.pvp ? ' · PvP: rivals attack on sight' : ''}</span>`, true);
  updateMarkers();
  MP.onZone(); // MP HOOK
  G.saveNow();
};
function spawnDungeonMobs(Z) {
    // per mob entry: one pack of 2-4 + one of 2-3 (avg 5.5 vs the old 3 = ~1.8x density), pack centres >= 5m from doorways
    // and walls; normal mobs respawn in 45-60s (bosses/elites unchanged)
    const doors = []; Z.rooms.forEach(([x, z, r], i) => { for (const j of [i - 1, i + 1]) { const o = Z.rooms[j]; if (!o) continue; const L = Math.hypot(o[0] - x, o[1] - z); doors.push([x + (o[0] - x) / L * r, z + (o[1] - z) / L * r]); } });
    const offDoor = (x, z) => doors.every(([dx, dz]) => Math.hypot(x - dx, z - dz) > 6);
    Z.mobs.forEach(([k, a, b, room]) => {
      const [x, z, r] = Z.rooms[room];
      for (const n of [randi(2, 4), randi(2, 3)]) {
        let px = x, pz = z;
        for (let t = 0; t < 16; t++) { const ang = rand(0, 6.28), d = rand(0, Math.max(1, r - 5)); px = x + Math.cos(ang) * d; pz = z + Math.sin(ang) * d; if (offDoor(px, pz) && G.clearanceAt(px, pz) >= 2.5) break; }
        for (let i = 0; i < n; i++) { const m = spawnMob(k, randi(a, b), { x: px, z: pz, r: 2.5 }, { respawn: 45 }); m.respawnMax = 60; }
      }
    });
}
function spawnFieldMobs(Z) {
  if (Z.spawns) Z.spawns.forEach(([k, a, b, n, x, z, r]) => { for (let i = 0; i < n; i++) spawnMob(k, randi(a, b), { x, z, r }); });
  if (Z.elites) Z.elites.forEach(([k, lv, x, z, rs, rs2]) => { const e = spawnMob(k, lv, { x, z, r: 10 }, { respawn: rs }); e.respawnMax = rs2 || rs; if (e.def.champion) champWait(e); });
}
// MP HOOK: the server's monsters are not available (offline, no cloud save...): the zone's own monsters, as always
G.mpServerRaid = () => G.s?.zone === 'caldera' && MP.serverMobsZone('caldera'); // MP HOOK: the Vyrnax raid runs on the server
G.mpServerColo = () => G.s?.zone === 'colosseum' && MP.serverMobsZone('colosseum'); // MP HOOK: the Sunken Colosseum runs on the server (party instance)
G.mpZoneRefused = (m) => { if (D.ZONES[m.back]) G.loadZone(m.back, Array.isArray(m.at) ? m.at : undefined); }; // MP HOOK: server entry gate refused -> back out
G.mpColoStart = () => MP.coloStart(); G.mpRespawn = () => MP.onRespawn(); // MP HOOK
G.mpSpawnLocalMobs = () => { if (!G.Z || G.ents.some((e) => e.kind === 'mob' && !e.srv)) return; if (G.Z.kind === 'dungeon') { spawnDungeonMobs(G.Z); trySpawnBoss(); } else spawnFieldMobs(G.Z); };
// admin portal "Respawn dungeon bosses": game_knobs dungeonResetGen (any new number) clears every dungeon boss timer once
function checkDungeonReset() {
  const s = G.s, g = Net.knobs?.dungeonResetGen; if (!s || !(typeof g === 'number' && g > 0)) return;
  if ((s.dungeonResetGen ?? 0) === g) return;
  s.dungeonResetGen = g; const had = Object.values(s.bossTimers || {}).some((t) => t > Date.now()); s.bossTimers = {};
  if (G.bossSign) updateBossSign();
  if (had) G.toast('⚔️ Dungeon bosses have respawned!', true);
  G.saveNow();
}
G.checkDungeonReset = checkDungeonReset;
function trySpawnBoss() {
  if (MP.serverMobsZone(G.s.zone)) return; // MP HOOK: the server spawns the instance's boss
  const Z = G.Z, B = Z.boss, until = G.s.bossTimers[B.key] || 0;
  const [x, z, r] = Z.rooms[B.room];
  if (Date.now() >= until) {
    if (G.bossSign) { G.bossSign.parent?.remove(G.bossSign); G.bossSign = null; }
    if (!G.ents.some((e) => e.boss && !e.dead)) {
      const b = spawnMob(B.key, B.lvl, { x, z, r: 2 });
      b.home.r = r; b.leash = r + 6; b.pos.set(x, 0, z);
    }
  } else if (!G.bossSign) {
    G.bossSign = new THREE.Group(); G.bossSign.position.set(x, 3, z); scene.add(G.bossSign); G.bossSign.userData.last = '';
  }
}
function updateBossSign() {
  if (!G.bossSign) return;
  const left = Math.max(0, Math.ceil(((G.s.bossTimers[G.bossKey] || 0) - Date.now()) / 1000));
  if (left <= 0) { scene.remove(G.bossSign); G.bossSign = null; trySpawnBoss(); G.toast(`${D.MONSTERS[G.bossKey].name} has returned!`, true); return; }
  const txt = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  if (txt !== G.bossSign.userData.last) {
    G.bossSign.clear();
    const p = nameplate(`${D.MONSTERS[G.bossKey].name}`, '#d08aff', `returns in ${txt}`); p.scale.set(6, 1.5, 1); G.bossSign.add(p);
    G.bossSign.userData.last = txt;
  }
}

// ================= QUESTS =================
const Q = D.QUESTS;
G.questAvailable = (id) => {
  const q = Q[id], s = G.s;
  if (s.quests.active[id]) return false;
  if (q.cls && q.cls !== s.cls) return false; // class-only (promotion) quests
  if (q.locked) return false;
  if (q.promo) { const n = q.promo === true ? 1 : q.promo; if ((s.promo || 0) !== n - 1) return false; } // promotion questlines: only for heroes one step below
  if (!q.repeat && s.quests.done[id]) return false;
  if (q.pre && !s.quests.done[q.pre]) return false;
  return s.level >= q.lvl;
};
G.questTurnInNpc = (id) => { const q = Q[id]; const t = q.obj.find((o) => o.t === 'talk'); return t ? t.npc : q.giver; };
G.questReady = (id) => { const a = G.s.quests.active[id]; if (!a) return false; return Q[id].obj.every((o, i) => questObjProgress(id, i) >= (o.n || 1)); };
function questObjProgress(id, i) {
  const o = Q[id].obj[i], a = G.s.quests.active[id];
  if (o.t === 'collect') return Math.min(o.n, G.count('quest', o.i));
  return a.p[i] || 0;
}
G.questObjProgress = questObjProgress;
G.objText = (id, i) => {
  const o = Q[id].obj[i], p = questObjProgress(id, i);
  const n = o.n || 1;
  const done = p >= n;
  let t;
  if (o.t === 'kill') t = `${o.m === '*' ? 'Any creature in ' + D.ZONES[NPC_ZONE[Q[id].giver]].name : D.MONSTERS[o.m].name} slain`;
  else if (o.t === 'collect') t = D.QUEST_ITEMS[o.i].name;
  else if (o.t === 'talk') t = `Speak with ${D.NPCS[o.npc].name}`;
  else if (o.t === 'boss') t = `Defeat ${D.MONSTERS[o.m].name}`;
  else if (o.t === 'rival') t = 'Rivals defeated on the Warfront';
  else if (o.t === 'goto') t = `Explore ${o.label || 'the marked spot'} (${D.ZONES[o.zone].name})`;
  else if (o.t === 'escort') { const E = ENC && ENC.id === id && ENC.i === i ? ENC : null; t = `Escort ${o.who || 'the traveller'} to ${o.label || 'safety'}${E ? ` · ${Math.round(E.prog * 100)}% · HP ${Math.max(0, Math.round(E.hp / E.maxHp * 100))}%` : ''}`; }
  else if (o.t === 'defend' || o.t === 'survive') { const E = ENC && ENC.id === id && ENC.i === i ? ENC : null; t = `${o.t === 'defend' ? 'Defend' : 'Survive at'} ${o.label || 'the marked spot'}${E ? ` · wave ${E.wave}/${E.waves.length}${o.t === 'defend' ? ` · ward ${Math.max(0, Math.round(E.hp / E.maxHp * 100))}%` : ''}` : ` (${o.waves.length} waves)`}`; }
  else if (o.t === 'mirror') t = `Defeat your reflection at ${o.label || 'the shrine'} (${D.ZONES[o.zone].name}) · by hand`;
  return { t, p: Math.min(p, n), n, done, simple: o.t === 'talk' || o.t === 'boss' || o.t === 'goto' || ENC_T.has(o.t) || o.t === 'mirror' };
};
G.npcQuestState = (npc) => {
  const s = G.s;
  if (Object.keys(s.quests.active).some((id) => G.questTurnInNpc(id) === npc && G.questReady(id))) return 'ready';
  if (Object.keys(Q).some((id) => Q[id].giver === npc && G.questAvailable(id) && !Q[id].repeat)) return 'avail';
  if (Object.keys(Q).some((id) => Q[id].giver === npc && G.questAvailable(id))) return 'repeat';
  return null;
};
G.acceptQuest = (id) => {
  const q = Q[id];
  G.s.quests.active[id] = { p: q.obj.map(() => 0), at: Date.now() };
  // talk objectives whose target is the giver are instant (not used), others wait
  G.toast(`Quest accepted: <b>${q.name}</b>`);
  questChanged();
};
G.abandonQuest = (id) => { delete G.s.quests.active[id]; questChanged(); };
// quests this hero can ever see (hides other classes' promotion questlines)
G.questForMe = (id) => { const q = Q[id]; return !!q && (!q.cls || q.cls === G.s.cls) && !q.locked; };
G.turnInQuest = (id, opts = {}) => {
  const q = Q[id], r = q.reward;
  if (r.promote) { const P = D.PROMOTIONS[G.s.cls]?.[(G.s.promo || 0)]; if (P?.paths && !P.paths.some((x) => x.key === opts.path)) { G.toast('Choose your path first.'); return false; } }
  const items = [];
  if (r.item) items.push(r.item.slot === 'ring' || isAcc(r.item.slot) ? genItem({ slot: r.item.slot, rarity: r.item.rarity, lvl: q.lvl, cls: G.s.cls }) : genItem({ slot: r.item.slot, rarity: r.item.rarity, lvl: q.lvl, cls: G.s.cls, wtype: r.item.slot === 'weapon' ? wtypeOf(G.s.equip.weapon, G.s.cls) : undefined })); // weapons: the hero's current weapon type
  if (r.pots) for (const [k, n] of Object.entries(r.pots)) items.push(mkCons(k, n));
  // slots: gear + reward potions that can't stack (quest items handed in free their slots); potions that don't fit go to storage
  const freed = q.obj.reduce((n, o) => n + (o.t === 'collect' && G.count('quest', o.i) <= o.n ? G.s.bag.filter((x) => x && x.type === 'quest' && x.key === o.i).length : 0), 0);
  const stacks = (arr, it) => arr.some((x) => x && x.type === it.type && x.key === it.key && x.qty < 999);
  const gearCount = items.filter((i) => i.type === 'gear').length, newCons = items.filter((i) => i.type !== 'gear' && !(i.type === 'cons' && D.inPouch(i.key)) && !stacks(G.s.bag, i));
  const free = G.freeSlots() + freed;
  if (free < gearCount) { G.toast('Make room in your bag first.'); return false; }
  const overflow = newCons.slice(Math.max(0, free - gearCount));
  const stFree = (G.s.storage || []).filter((x) => !x).length, stNeed = overflow.filter((i) => !stacks(G.s.storage || [], i)).length;
  if (overflow.length && stFree < stNeed) { G.toast('Make room in your bag first.'); return false; }
  q.obj.forEach((o) => { if (o.t === 'collect') G.removeItems('quest', o.i, o.n); });
  delete G.s.quests.active[id];
  G.s.quests.done[id] = (G.s.quests.done[id] || 0) + 1;
  track('quest', { id, lvl: G.s.level });
  items.forEach((it) => {
    if (overflow.includes(it)) { // bag full: into storage (stack if possible)
      const st = G.s.storage, ex = st.find((x) => x && x.type === it.type && x.key === it.key && x.qty < 999);
      if (ex) ex.qty += it.qty; else st[st.findIndex((x) => !x)] = it;
      G.log(`Bag full: <b>${itemName(it)}</b> ×${it.qty} sent to your storage (visit any Storage Keeper).`); return;
    }
    G.addItem(it);
  });
  G.s.gold += r.gold || 0;
  if (r.honor) addHonor(r.honor, 'quest');
  G.toast(`Quest complete: <b>${q.name}</b>`, true);
  G.log(`<span style="color:#ffd84a">+${r.gold || 0} gold</span>${items.length ? ' · ' + items.map((i) => itemName(i)).join(', ') : ''}`);
  gainXp(r.xp || 0, true);
  if (r.promote) G.promote(opts);
  questChanged();
  return true;
};
function questChanged() { for (const id of Object.keys(G.s.quests.active)) if (!Q[id]) delete G.s.quests.active[id]; updateMarkers(); UI.renderTracker(); G.saveNow(); }
G.questChanged = questChanged;
function questEvent(type, key, extra) {
  let changed = false;
  for (const id of Object.keys(G.s.quests.active)) if (!Q[id]) delete G.s.quests.active[id]; // unknown quest id (old/stale save): drop it (BUG-26)
  for (const [id, a] of Object.entries(G.s.quests.active)) {
    Q[id].obj.forEach((o, i) => {
      if (o.t === 'kill' && type === 'kill' && (o.m === key || (o.m === '*' && extra?.zone === NPC_ZONE[Q[id].giver])) && a.p[i] < o.n) { a.p[i]++; changed = true; if (a.p[i] === o.n) G.toast(`${G.objText(id, i).t}: done!`); }
      if (o.t === 'boss' && type === 'kill' && o.m === key) { a.p[i] = 1; changed = true; }
      if (o.t === 'rival' && type === 'rival' && a.p[i] < o.n) { a.p[i]++; changed = true; }
      if (o.t === 'talk' && type === 'talk' && o.npc === key) { a.p[i] = 1; changed = true; }
      if (o.t === 'goto' && type === 'goto' && !a.p[i] && o.zone === G.s.zone && Math.hypot(G.p.pos.x - o.x, G.p.pos.z - o.z) < (o.r || 8)) { a.p[i] = 1; changed = true; G.toast(`Explored: ${o.label || D.ZONES[o.zone].name}`); }
      if (o.t === 'collect' && type === 'kill' && o.from.includes(key) && G.count('quest', o.i) < o.n && Math.random() < o.chance) {
        G.addItem(mkQuest(o.i, 1)); changed = true;
        const c = G.count('quest', o.i);
        { const qi = mkQuest(o.i, 1); G.log(`${itemIconHtml(qi, D.QUEST_ITEMS[o.i].icon, 'gi')} ${D.QUEST_ITEMS[o.i].name} ${c}/${o.n}`); }
        if (c === o.n) G.toast(`${D.QUEST_ITEMS[o.i].name}: done!`);
      }
    });
    if (changed && G.questReady(id)) G.log(`<span style="color:#6fd86a">✔ ${Q[id].name} ready to turn in</span>`);
  }
  if (changed) questChanged();
}
G.questEvent = questEvent;
function updateMarkers() {
  G.ents.forEach((e) => {
    if (e.kind !== 'npc') return;
    const st = G.npcQuestState(e.id);
    e.mark.visible = !!st;
    if (st) e.mark.children.forEach((c) => { c.material = mat(st === 'ready' ? 0x6fd86a : st === 'avail' ? 0xffd54f : 0x6ab0ff, { emissive: st === 'ready' ? 0x3fa83a : st === 'avail' ? 0xffb02a : 0x3a7aff, ei: 0.9 }); });
  });
  $('qdot').classList.toggle('hidden', !Object.keys(G.s.quests.active).some(G.questReady));
}
G.updateMarkers = updateMarkers;

// ================= COMBAT =================
const hostile = (e) => (e.kind === 'mob' || e.kind === 'rival' || e.kind === 'rplayer') && !e.dead; // rplayer: a live player in the Warfront (MP)
function buffSum(k) { return G.buffs.reduce((n, b) => n + (b[k] || 0), 0); }
G.buffSum = buffSum;
function inCombat() { return now() - G.p.lastCombat < 5; }
const knob = (k) => { const v = Net.knobs?.[k]; return typeof v === 'number' && isFinite(v) && v >= 0 ? v : 1; };
const knobOr = (k, def) => { const v = Net.knobs?.[k]; return typeof v === 'number' && isFinite(v) && v >= 0 ? v : def; };
G.knobOr = knobOr; // items.js mobStats reads the difficulty knobs through this
const track = (type, data) => { try { Net.track?.(type, data); } catch (e) { /* telemetry must never break play */ } };
G.hitChance = hitChance;
G.track = track;
const rollHit = (aim, eva) => Math.random() < hitChance(aim, eva);
const entH = (e) => e.mesh?.userData.height || 2;

// ---- aggro ----
// Aggressive monsters pull when you are close AND within their level range (mob lvl >= yours - 6).
const isAggressive = (e) => e.kind === 'rival' || (!e.def.passive && e.st.aggro > 0 && e.lvl >= (G.s?.level || 1) - 6);
G.isAggressive = isAggressive;
function aggroOn(e, social = true) {
  // QA 12-19: defend-wave monsters march at the ward flagged `returning`; being hit now turns them on the hero (before, they ignored
  // the hits and healed 50%/s while marching, so they could not be stopped before reaching the ward)
  if (!e || e.dead || (e.returning && !e.enc) || e.target === 'player') return;
  e.returning = false; e.target = 'player'; e.aggroPt = { x: e.pos.x, z: e.pos.z }; e.wander = null;
  if (social && e.kind === 'mob' && !e.boss) G.ents.forEach((o) => { if (o !== e && o.kind === 'mob' && o.key === e.key && !o.dead && !o.target && !o.returning && dist2(o.pos, e.pos) < 5) aggroOn(o, false); });
}
G.aggroOn = aggroOn;
function dropAggro(e) { e.target = null; e.returning = true; e.aggroPt = null; e.debuffs = []; e.silence = 0; e.root = 0; }

// ---- enemy debuffs: slow / weaken / brk (armor break) / dot; stun, root, silence are timers ----
const DOT_LABEL = { poison: 'Poisoned', bleed: 'Bleeding', burn: 'Burning' };
function addDebuff(e, d) {
  e.debuffs ||= [];
  const ex = e.debuffs.find((x) => x.type === d.type && x.dotType === d.dotType);
  if (ex) { Object.assign(ex, d, { pct: Math.max(ex.pct || 0, d.pct || 0), dps: Math.max(ex.dps || 0, d.dps || 0) }); if (d.nextT) ex.nextT = Math.min(ex.nextT || d.nextT, d.nextT); } else e.debuffs.push(d);
}
function debuffVal(e, type) { let v = 0; if (e.debuffs) for (const d of e.debuffs) if (d.type === type) v = Math.max(v, d.pct || 0); return v; }
G.debuffVal = debuffVal;
function tickDebuffs(e) {
  if (!e.debuffs?.length) return;
  const T = now();
  for (const d of e.debuffs) if (d.type === 'dot' && T >= d.nextT && !e.dead) { d.nextT += 1; hurtEnemy(e, d.dps, { dot: d.dotType }); }
  e.debuffs = e.debuffs.filter((d) => d.until > T);
}
function applyEffects(e, sk, pow) {
  if (!e || e.dead) return;
  const T = now(), lbl = [];
  const boss = e.boss; // bosses resist hard control (half duration)
  const cc = (t) => (boss ? t * 0.5 : t);
  if (sk.stun) { e.stun = Math.max(e.stun, cc(sk.stun)); lbl.push('Stunned'); }
  if (sk.root) { e.root = Math.max(e.root, cc(sk.root)); lbl.push('Rooted'); }
  if (sk.slow) { addDebuff(e, { type: 'slow', pct: sk.slow, until: T + (sk.slowDur || 4) }); lbl.push('Slowed'); }
  if (sk.weaken) { addDebuff(e, { type: 'weaken', pct: sk.weaken, until: T + (sk.weakDur || 8) }); lbl.push('Weakened'); }
  if (sk.brk) { addDebuff(e, { type: 'brk', pct: sk.brk, until: T + (sk.brkDur || 8) }); lbl.push('Armor Break'); }
  if (sk.silence) { e.silence = Math.max(e.silence || 0, cc(sk.silence)); lbl.push('Silenced'); }
  if (sk.dot) {
    const dps = pow * sk.dot * (1 + (G.st.dotPct || 0) / 100) * (1 + G.st.dmgPct / 100 + buffSum('dmg'));
    addDebuff(e, { type: 'dot', dotType: sk.dotType || 'burn', dps, until: T + (sk.dotDur || 5) + 0.05, nextT: T + 1 });
    lbl.push(DOT_LABEL[sk.dotType] || 'Burning');
  }
  if (sk.knock && !boss) {
    const dx = e.pos.x - G.p.pos.x, dz = e.pos.z - G.p.pos.z, L = Math.hypot(dx, dz) || 1;
    for (let k = sk.knock; k > 0.4; k -= 0.5) { const nx = e.pos.x + dx / L * k, nz = e.pos.z + dz / L * k; if (world.walkable(nx, nz)) { e.pos.x = nx; e.pos.z = nz; break; } }
  }
  if (lbl.length) floater(e.pos, lbl[0], 'miss', entH(e) + 0.4);
  if (sk.root || sk.slow) burst(e.pos, 0x9fe0ff, 4, 2);
}

// owner-only test tool: every hit kills. Only for the signed-in owner account; honor isn't submitted while it is on.
G.oneHitOn = () => !!G.settings?.oneHit && Net.role === 'owner';
function hurtEnemy(e, amount, o = {}) {
  if (!e || e.dead || e.kind === 'rplayer' || e.srv) return; // MP HOOK: hits on live players / server monsters are decided by the server
  const pvp = e.kind === 'rival';
  // armor pierce (crossbow): the attacker ignores pierce% of the target's defense (hero, or a companion via o.src; dots / procs don't pierce)
  const pierce = o.dot ? 0 : o.src && typeof o.src === 'object' ? o.src.st?.pierce || 0 : typeof o.src === 'string' ? 0 : G.st.pierce || 0;
  let dmg = CB.enemyDamage(amount, e.st.def, pierce, G.s.level, debuffVal(e, 'brk'), pvp, knobOr); // js/combat.js (shared with the multiplayer server)
  if (G.oneHitOn()) dmg = Math.max(dmg, Math.ceil(e.hp)); // owner test tool (admin portal owner only)
  e.hp -= dmg; e.hitT = now();
  RAID.onHit(e, dmg, o); // RAID HOOK: threat, participation, raid gear procs
  COLO.onHit(e, dmg, o); // COLO HOOK: participation, mirror-duelist damage share, Glass Arena, Colosseum weapon proc
  G.p.lastCombat = now();
  floater(e.pos, (o.crit ? '✦' : '') + dmg, o.dot ? 'dot ' + o.dot : o.crit ? 'crit' : '', entH(e) * 0.8);
  if (!o.dot) hitFlash(e.pos, o.crit ? 0xffd84a : 0xffffff, o.crit ? 2.4 : 1.4, entH(e) * 0.5);
  if (o.stun) e.stun = Math.max(e.stun, o.stun);
  if (o.root) e.root = Math.max(e.root, o.root);
  aggroOn(e); // being hit always pulls aggro (any level)
  if (o.lifesteal) { const h = Math.round(dmg * o.lifesteal); G.p.hp = Math.min(G.p.maxHp, G.p.hp + h); }
  if (e.hp <= 0) killEnemy(e);
  else if (e.boss && !o.dot) burst(e.pos, e.def.glow || 0xffffff, 3, 3, 2);
}
function rollDmg(base, mult = 1, forceCrit) {
  const nextCrit = buffSum('nextCrit');
  const r = CB.rollDamage(G.st, base, mult, { dmg: buffSum('dmg'), crit: buffSum('crit'), critDmg: buffSum('critDmg'), nextCrit }, Math.random, forceCrit);
  if (nextCrit > 0) G.buffs.forEach((b) => { if (b.nextCrit) b.nextCrit = 0; });
  return r;
}
// Skill hit on one enemy: hit roll (skills get +10% aim), damage, then effects. Returns true if it landed.
function skillHit(e, sk, pow, mult = sk.mult) {
  if (!e || e.dead) return false;
  if (e.kind === 'rplayer' || e.srv) return true; // MP HOOK: visuals only; the server applies this skill to live players / server monsters
  if (!sk.sure && !rollHit(G.st.aim * 1.1 + buffSum('aim'), e.st.eva || 0)) { floater(e.pos, 'Miss', 'miss', entH(e) * 0.8); aggroOn(e); return false; }
  let m = mult || 0;
  if (sk.execute && e.hp < e.maxHp * 0.3) m *= 1 + sk.execute;
  if (m > 0) { const { d, crit } = rollDmg(pow, m); hurtEnemy(e, d, { crit }); } else aggroOn(e);
  if (!e.dead) applyEffects(e, sk, pow);
  return true;
}
G.hurtEnemy = (e, amount, o) => hurtEnemy(e, amount, o); // tests/debug
// Resist curve: res / (res + resK x attacker level), capped at resCap (admin Gear tab gt_resK / gt_resCap)
const resistRed = CB.resistRed;
G.resistRed = resistRed;
function hurtPlayer(raw, src, o = {}) {
  const p = G.p; if (p.dead || G.Z.safe) return;
  p.lastCombat = now();
  // hit/dodge/block, armor or magic+resist, damage reduction: js/combat.js (the multiplayer server uses the same code)
  // physical: armor. magic (caster monsters, monster/boss skills & telegraphs, rival skills): part of armor + Resist (accessories)
  // PvP (rivals): armor counts less (the Mirror uses the normal PvE armor curve), damage multiplier (v0.15); crossbow rivals / the Mirror pierce armor
  const r = CB.heroMitigate(raw, { st: G.st, eva: buffSum('eva'), dodge: buffSum('dodge'), dr: buffSum('dr') },
    { aim: src?.st?.aim ?? mobAim(src?.lvl || G.s.level), lvl: src?.lvl || G.s.level, pierce: src?.st?.pierce || 0, weaken: src && src.debuffs ? debuffVal(src, 'weaken') : 0, pvp: src?.kind === 'rival' && !src.mirror }, o, knobOr);
  if (r.dodge) { floater(p.pos, 'Dodge', 'miss'); return; }
  if (r.block) floater(p.pos, 'Block', 'miss');
  // absorb shields (Divine Aegis, Blessed Barrier, Frost Armor, Unbreakable), then mana shield
  const ab = CB.absorb(r.dmg, G.buffs, buffSum('manaShield'), p);
  if (ab.absorbed) floater(p.pos, `(${ab.absorbed})`, 'mp');
  let dmg = ab.dmg;
  if (dmg <= 0) return;
  if (MP.pvpHpAuthority()) { MP.pveHurt(dmg); p.hitT = now(); floater(p.pos, '-' + dmg, 'hurt'); return; } // MP HOOK: live Warfront: the server owns this hero's HP
  p.hp -= dmg; p.hitT = now(); if (G.mount && dmg > p.maxHp * 0.08) G.dismount();
  MECH.onHurt(dmg, src, o);
  floater(p.pos, '-' + dmg, 'hurt');
  if (p.hp <= 0) playerDie(src);
}
G.hurtPlayer = hurtPlayer;

function killEnemy(e) {
  e.dead = true; e.hp = 0; e.deadT = 0; e.target = null; e.debuffs = []; e.aggroPt = null;
  const s = G.s, Z = G.Z;
  if (G.target === e) {
    G.target = null;
    // auto-attack ON: keep fighting whoever is still attacking you
    if (G.settings.autoAttack && G.p.auto) { const next = G.ents.filter((x) => hostile(x) && x.target === 'player' && x.mesh.visible).sort((a, b) => dist2(a.pos, G.p.pos) - dist2(b.pos, G.p.pos))[0]; if (next && dist2(next.pos, G.p.pos) < 25) G.target = next; }
  }
  if (G.softTarget === e) G.softTarget = null;
  burst(e.pos, e.def.glow || 0xffe0a0, 12, 5, 1);
  if (e.raid && e.raidBoss) giveLoot(mkCons('reroll', 1 + (Math.random() < knobOr('rerollRaid', D.REROLL.raid2) ? 1 : 0))); // Re-roll Stones: Vyrnax 1 + 50% a 2nd
  if (e.raid) { RAID.onKill(e); return; } // RAID HOOK: world boss kill (own loot / respawn rules)
  if (e.mirror) { mirrorWin(e); return; } // Trial of the Mirror: no honor/loot
  if (e.colo) { COLO.onKill(e); return; } // COLO HOOK: gauntlet waves / Lanista Varok (own loot / lockout)
  if (e.kind === 'rival') {
    e.respawnAt = now() + 25;
    const honor = randi(6, 10);
    if (PVPM) PVPM.kills++; addHonor(honor, 'kill');
    G.log(`⚔️ Defeated <b>${e.name}</b> · <span style="color:#ff9a8a">+${honor} Honor</span>`);
    gainXp(Math.round(D.mobXp(e.lvl) * 2 * (G.softCap().capped ? D.SOFTCAP_KILL_XP : 1)));
    s.gold += Math.round(randi(e.lvl, e.lvl * 3) * knob('goldMult'));
    if (Math.random() < 0.05 * knob('dropMult')) dropGear(e.lvl, 'green');
    track('pvp', { won: true, rival: e.name, lvl: s.level, rivalLvl: e.lvl });
    questEvent('rival');
    return;
  }
  // respawn
  if (e.boss) {
    const [a, b] = D.BOSS_RESPAWN;
    s.bossTimers[e.key] = Date.now() + randi(a, b) * 1000 * knob('bossRespawnMult');
    track('boss', { boss: e.key, secs: Math.round((performance.now() - (G.zoneT0 || performance.now())) / 1000), fightSecs: e.engagedAt ? Math.round((Date.now() - e.engagedAt) / 1000) : null, lvl: s.level, cls: s.cls });
    G.after(4, () => { scene.remove(e.mesh); G.ents = G.ents.filter((x) => x !== e); G.pick = G.pick.filter((p) => p.userData.ent !== e); trySpawnBoss(); });
  } else e.respawnAt = now() + (e.respawnMax ? randi(e.respawn, e.respawnMax) : (e.respawn || 24)) * (e.def.champion ? knob('bossRespawnMult') : 1);
  if (e.def.champion) { s.bossTimers['ch_' + e.key] = Date.now() + (e.respawnAt - now()) * 1000; track('boss', { boss: e.key, champion: true, lvl: s.level, cls: s.cls }); }
  e.enraged = false; e.eliteT = undefined;
  s.kills++;
  track('kill', { mob: e.key, lvl: e.lvl, elite: !!e.def?.elite, boss: !!e.boss, zone: s.zone });
  // xp
  const kindMult = e.boss ? 30 : e.def.champion ? 25 : e.def.elite ? 5 : Z.kind === 'dungeon' ? 1.35 : 1; // dungeon trash 1.7 -> 1.35 (denser packs, faster respawn)
  gainXp(Math.round(D.mobXp(e.lvl) * (overLevelled() ? Math.min(0.1, killXpMult(e.lvl)) : killXpMult(e.lvl)) * kindMult));
  // gold
  const gold = Math.round(randi(e.lvl, e.lvl * 3 + 2) * (e.boss ? 25 : e.def.elite ? 6 : 1) * (1 + G.st.goldPct / 100) * knob('goldMult'));
  s.gold += gold;
  floater(e.pos, `+${gold}g`, 'xp', 1.5);
  // loot
  rollLoot(e);
  questEvent('kill', e.key, { zone: s.zone });
  MP.onKill(e); // MP HOOK: party members nearby get shared XP + quest credit
}
// MP HOOK (live PvP): killed by a player (server decision) / killed a player: the same rewards as a rival kill today
// (honor 6-10 decided by the server, XP 2x the victim's level, gold, 5% green drop, rival quest credit).
G.mpDie = (name) => { if (G.p && !G.p.dead) { G.p.hp = 0; playerDie({ kind: 'rplayer', name: name || 'a rival' }); } };
G.mpPvpKill = (m) => {
  const s = G.s; if (!s) return;
  if (PVPM) PVPM.kills++;
  if (m.honor > 0) addHonor(m.honor, 'live', true);
  G.log(`⚔️ Defeated <b>${String(m.n).replace(/[<>&"]/g, '')}</b> (player)${m.honor ? ` · <span style="color:#ff9a8a">+${m.honor} Honor</span>` : m.afk ? ' · away: no honor' : ''}`);
  gainXp(Math.round(D.mobXp(clamp(m.l | 0, 1, 99)) * 2 * (G.softCap().capped ? D.SOFTCAP_KILL_XP : 1)));
  s.gold += Math.round(randi(m.l, m.l * 3) * knob('goldMult'));
  if (Math.random() < 0.05 * knob('dropMult')) dropGear(clamp(m.l | 0, 1, 99), 'green');
  track('pvp', { won: true, live: true, lvl: s.level, rivalLvl: m.l });
  questEvent('rival');
};
// Simulated rivals fill the Warfront only while few live players are there: knob warfrontRivals (or the zone's count)
// minus warfrontRivalsPerHuman (default 1) per other live player present.
G.mpWarfrontHumans = (n) => {
  const Z = G.Z; if (!Z?.pvp || !Z.rivals) return;
  const want = Math.max(0, Math.round(knobOr('warfrontRivals', Z.rivals) - Math.max(0, n - 1) * knobOr('warfrontRivalsPerHuman', 1)));
  const riv = G.ents.filter((e) => e.kind === 'rival' && !e.mirror);
  for (let i = riv.length; i < want; i++) spawnRival();
  const extra = riv.filter((e) => e.target !== 'player' || e.dead).slice(0, Math.max(0, riv.length - want));
  for (const e of extra) { scene.remove(e.mesh); disposeTree(e.mesh); G.ents = G.ents.filter((x) => x !== e); G.pick = G.pick.filter((p) => p.userData.ent !== e); if (G.target === e) G.target = null; }
};
// MP HOOK (server monsters): the server credited this hero with a kill (damagers: full kill; party members who did not
// hit it: the party share). Rewards are the game's own: XP, gold, loot rolled here, quest credit.
G.mpMobKill = (m, ent) => {
  const s = G.s; if (!s || !(m.share > 0) || !D.MONSTERS[m.k]) return;
  if (m.b === 'r') { RAID.serverKill(m); if (m.ok) giveLoot(mkCons('reroll', 1 + (Math.random() < knobOr('rerollRaid', D.REROLL.raid2) ? 1 : 0))); return; } // live Vyrnax instance
  const e = ent || { key: m.k, lvl: m.l, def: D.MONSTERS[m.k], pos: new THREE.Vector3(m.x, groundY(m.x, m.z), m.z), boss: false };
  const full = m.share >= 1, lvl = clamp(m.l | 0, 1, 99);
  if (m.b === 'b') e.boss = true;
  const kindMult = m.b === 'b' ? 30 : m.b === 'c' ? 25 : m.b === 'e' ? 5 : m.b === 'd' ? 1.35 : 1; // same as killEnemy
  gainXp(Math.round(D.mobXp(lvl) * (overLevelled() ? Math.min(0.1, killXpMult(lvl)) : killXpMult(lvl)) * kindMult * (full ? 1 : m.share)));
  if (m.b === 'b' && m.bt) { s.bossTimers[m.k] = m.bt; track('boss', { boss: m.k, lvl: s.level, cls: s.cls, srv: 1 }); } // the server started this hero's boss timer
  if (full) {
    s.kills++;
    track('kill', { mob: m.k, lvl, elite: m.b === 'e' || undefined, zone: s.zone, srv: 1 });
    const gold = Math.round(randi(lvl, lvl * 3 + 2) * (m.b === 'b' ? 25 : m.b === 'e' ? 6 : 1) * (1 + G.st.goldPct / 100) * knob('goldMult'));
    s.gold += gold; floater(e.pos, `+${gold}g`, 'xp', 1.5);
    rollLoot(e);
  }
  questEvent('kill', m.k, { zone: s.zone });
};
// MP HOOK: a party member's kill relayed by the server (members within 50 m in the same zone). Shared XP = the kill's XP
// for this hero's level x knob mpPartyXp (default 0.5) + quest kill credit; no gold, no loot (each player keeps own drops).
G.mpKillCredit = (m) => {
  const s = G.s, p = G.p; if (!s || !p || p.dead || m.zn !== s.zone || !D.MONSTERS[m.k]) return;
  if (Math.hypot(p.pos.x - m.x, p.pos.z - m.z) > 55) return;
  const kindMult = m.b === 'b' ? 30 : m.b === 'c' ? 25 : m.b === 'e' ? 5 : m.b === 'd' ? 1.35 : 1, lvl = clamp(m.l | 0, 1, 99);
  const xp = Math.round(D.mobXp(lvl) * (overLevelled() ? Math.min(0.1, killXpMult(lvl)) : killXpMult(lvl)) * kindMult * knobOr('mpPartyXp', 0.5));
  if (xp > 0) { gainXp(xp); floater(p.pos, `+${xp} XP`, 'xp', 2.8); }
  questEvent('kill', m.k, { zone: s.zone });
};
function dropGear(lvl, rarity, slot) {
  const cls = anyCls(); // v0.16.1: drops are class-neutral (every class equally likely)
  slot = slot || pick(['weapon', 'helmet', 'top', 'pants', 'boots', ...(D.OFFHAND_CLASSES.includes(cls) ? ['offhand'] : [])]);
  const it = genItem({ slot, rarity, lvl: clamp(lvl + randi(-1, 0), 1, D.LEVEL_CAP), cls });
  giveLoot(it);
}
// telemetry: where a drop came from (admin Drops tab: by source)
const lootSrcTag = (src) => (!src ? undefined : src.raid ? 'raid' : src.boss ? 'boss' : src.def?.champion ? 'champion' : src.def?.elite ? 'elite' : 'mob');
const TRACK_CONS = new Set(['reroll', 'recall', 'recall2']); // rare consumable drops worth tracking (not potions / shards)
function giveLoot(it, src = lootSrc) {
  const ok = G.addItem(it);
  if (ok) {
    const c = it.type === 'gear' ? (it.unique && it.rarity === 'green' ? '#ffd86a' : D.RARITY[it.rarity].color) : '#e6e1d6'; // green uniques: gold name
    G.log(`Looted <b style="color:${c}">${itemIconHtml(it, itemIcon(it), 'gi')} ${itemName(it)}</b>${it.qty > 1 ? ' ×' + it.qty : ''}`);
    if (it.rarity === 'blue' || it.rarity === 'orange' || (it.unique && it.rarity === 'green')) { const col = it.unique && it.rarity === 'green' ? '#ffd86a' : D.RARITY[it.rarity].color; G.toast(`<span style="color:${col}">★ ${itemName(it)} ★</span>`, true); pillar(G.p.pos, parseInt(col.slice(1), 16)); }
  }
  if (it.type === 'gear') track('drop', { rarity: it.rarity, slot: it.slot, ...(it.slot === 'weapon' ? { wtype: wtypeOf(it) } : {}), name: itemName(it), set: it.set || it.jset, jewel: !!it.unique, boss: src?.boss ? src.key : undefined, src: lootSrcTag(src), dung: G.Z?.kind === 'dungeon' || undefined, lvl: it.lvl, zone: G.s.zone, bag: ok ? undefined : 'lost' });
  else if (it.type === 'cons' && TRACK_CONS.has(it.key)) track('loot_cons', { key: it.key, qty: it.qty || 1, src: lootSrcTag(src), lvl: src?.lvl, bag: ok ? undefined : 'lost' });
  if (ok) UI.bagChanged();
}
let lootSrc = null; // the monster whose loot is being rolled (telemetry)
// bracket (1-4) whose dungeon/elite jewelry drops in this zone (D.DROP_SETS src), null if none
function dropBracket(Z, lv) { const S = D.DROP_SETS.find((x) => x.src.includes(G.s.zone)); return S ? S.n : null; }
function rollLoot(e) { lootSrc = e; try { rollLootInner(e); } finally { lootSrc = null; } }
G.rollLoot = rollLoot; // test hook
function rollLootInner(e) {
  const lv = e.lvl, Z = G.Z, dung = Z.kind === 'dungeon', s = G.s;
  const dm = knob('dropMult');
  const r = () => Math.random() / dm; // r() < chance  ==  Math.random() < chance * dropMult
  const potTier = lv >= 28 ? 4 : lv >= 20 ? 3 : lv >= 10 ? 2 : 1;
  const noBlue = overLevelled(); // >= dungeon max + 6: no blue drops
  const brk = dropBracket(Z, lv);
  const ARMOR = ['helmet', 'top', 'pants', 'boots'], heroOr = () => anyCls(); // v0.16.1: no bias toward the hero's class
  // loot v2: ultra-rare blue weapon (item level 25) from any Lv18+ monster, x5 elites (knob ultraMult)
  if (!e.boss && lv >= 18 && !noBlue && r() < D.GEAR_TUNE.ultraChance * (e.def.elite ? 5 : 1) * knob('ultraMult')) giveLoot(genUltraWeapon(heroOr(0.8)));
  if (e.boss) {
    const tier = Z.setTier;
    if (!noBlue) {
      giveLoot(genSetPiece(anyCls(), tier));
      if (r() < 0.35) giveLoot(genSetPiece(anyCls(), tier));
      if (r() < 0.4 && D.BOSS_JEWELS[e.key]) giveLoot(genBossJewel(e.key));
      if (r() < 0.3 && brk) giveLoot(genDropJewel(brk, null, anyCls()));
      if (r() < 0.04 && D.BOSS_UNIQUES[e.key]) giveLoot(genBossUnique(e.key)); // rare unique
      // loot v2: named green weapons / shields (dungeon bosses only), rare blue shield
      if (D.UNIQUE_WEAPONS[e.key]) {
        if (r() < 0.3) giveLoot(genUniqueWeapon(e.key, heroOr(0.8), lv - 1));
        if (r() < 0.12) giveLoot(genUniqueWeapon(e.key, pick(D.OFFHAND_CLASSES), lv - 1, 'offhand'));
        if (r() < 0.02) giveLoot(Object.assign(genUltraShield(), { boss: e.key })); // Moonward Aegis / Bastion of Dawn
      }
    }
    for (let i = 0; i < 3; i++) dropGear(lv - 1, 'green', pick(ARMOR)); // green weapons come from normal monsters only
    if (dung && Math.random() < knobOr('rerollBoss', D.REROLL.boss) * knob('dropMult')) giveLoot(mkCons('reroll', 1));
    giveLoot(mkCons('shard', randi(4, 7)));
    return;
  }
  if (r() < 0.05) giveLoot(mkCons((Math.random() < 0.6 ? 'hp' : 'mp') + potTier, 1));
  if (G.Z?.exp && Math.random() < knobOr('recall2Drop', 0.02) * (e.def.elite ? 5 : 1)) giveLoot(mkCons('recall2', 1)); // owner (12-19): Solspire Return Scrolls drop in the expansion (2%, elites 10%)
  if (e.def.elite || r() < (dung ? 0.14 : 0.06)) giveLoot(mkCons('shard', e.def.elite ? 3 : 1));
  if (e.def.champion) { // world champion: elite loot x2 + a good chance at the newest dungeon set + reroll stones
    giveLoot(mkCons('shard', randi(5, 8))); if (Math.random() < 0.5 * knob('dropMult')) giveLoot(mkCons('reroll', 1));
    for (let i = 0; i < 3; i++) dropGear(lv, 'green', pick(ARMOR)); dropGear(lv, 'green', pick(['necklace', 'earring', 'ring']));
    if (!noBlue && r() < 0.35) giveLoot(genSetPiece(anyCls(), lv >= 56 ? 5 : lv >= 50 ? 4 : lv >= 41 ? 3 : 2));
    if (brk && r() < 0.5) giveLoot(genDropJewel(brk, null, anyCls()));
    return;
  }
  if (e.def.elite) { // guaranteed greens; blue set piece ~3x a normal mob's chance
    if (Math.random() < knobOr('rerollElite', D.REROLL.elite) * knob('dropMult')) giveLoot(mkCons('reroll', 1));
    dropGear(lv, 'green', pick(ARMOR)); dropGear(lv, 'green', pick(['necklace', 'earring', 'ring'])); if (r() < 0.35) dropGear(lv, 'green', pick(ARMOR));
    if (lv >= 11 && r() < 0.0036) giveLoot(genSetPiece(anyCls(), lv >= 56 ? 5 : lv >= 50 ? 4 : lv >= 41 ? 3 : lv >= 31 ? 2 : lv >= 21 ? 1 : 0));
    if (brk && r() < 0.2) giveLoot(genDropJewel(brk, null, anyCls())); // bracket jewelry set piece
    if (brk === 1 && r() < 0.12) giveLoot(genEliteArmor(anyCls())); // Greenmoor elite armor
    return;
  }
  const g = r();
  if (g < (dung ? 0.07 : 0.035)) dropGear(lv, 'green');
  else if (g < (dung ? 0.16 : 0.12)) dropGear(lv, 'white');
  const a = r();
  if (a < 0.012) dropGear(lv, 'green', pick(['necklace', 'earring', 'ring']));
  else if (a < 0.027) dropGear(lv, 'white', pick(['necklace', 'earring', 'ring']));
  if (dung && noBlue) return;
  if (dung && brk && r() < 0.005) giveLoot(genDropJewel(brk, null, anyCls()));
  if (dung && r() < 0.018) giveLoot(genSetPiece(anyCls(), Z.setTier));
  else if (!dung && lv >= 11 && r() < 0.0012) giveLoot(genSetPiece(anyCls(), lv >= 31 ? 2 : lv >= 21 ? 1 : 0));
}

// ---- XP scaling: level difference + story soft caps ----
// grey (6+ below) 10% · green (3-5 below) 60% · ±2 100% · higher +10%/lvl beyond 2 (max +40%) · x20% while story-capped
function killXpMult(mobLvl) {
  const diff = mobLvl - G.s.level;
  const lv = diff <= -6 ? 0.1 : diff <= -3 ? 0.6 : diff <= 2 ? 1 : 1 + Math.min(0.4, (diff - 2) * 0.1);
  return lv * (G.softCap().capped ? D.SOFTCAP_KILL_XP : 1);
}
G.killXpMult = killXpMult;
G.softCap = () => {
  const s = G.s; if (!s) return { cap: D.LEVEL_CAP, chapter: null, quest: null, capped: false };
  const ch = D.CHAPTERS.find((c) => !s.quests.done[c.finale]) || null;
  if (!ch) return { cap: D.LEVEL_CAP, chapter: null, quest: null, capped: false };
  const q = Q[ch.finale];
  // next step of the main story toward the finale (active main quest first, else the next one to accept)
  const mains = Object.keys(Q).filter((id) => Q[id].main && !s.quests.done[id]).sort((a, b) => Q[a].lvl - Q[b].lvl);
  const nid = mains.find((id) => s.quests.active[id]) || mains.find((id) => G.questAvailable(id)) || null;
  const next = nid ? { id: nid, name: Q[nid].name, giver: Q[nid].giver, giverName: D.NPCS[Q[nid].giver].name, active: !!s.quests.active[nid], ready: !!(s.quests.active[nid] && G.questReady?.(nid)) } : null;
  return { cap: ch.cap, chapter: { n: ch.n, name: ch.name }, quest: { id: ch.finale, name: q.name, giver: q.giver, giverName: D.NPCS[q.giver].name }, next, capped: s.level >= ch.cap, killXp: s.level >= ch.cap ? D.SOFTCAP_KILL_XP : 1 };
};
// con colour of a monster level vs the hero (matches the XP table): grey 10% · green 60% · white/yellow 100% · orange/red bonus
G.xpCon = (mobLvl) => { const d = mobLvl - (G.s?.level || 1); return d <= -6 ? 'grey' : d <= -3 ? 'green' : d <= 0 ? 'white' : d <= 2 ? 'yellow' : d <= 5 ? 'orange' : 'red'; };
// level-ups from current XP (respects the promotion cap at Lv 25). Returns true if leveled.
function levelCheck() {
  const s = G.s; let leveled = false;
  while (s.level < D.LEVEL_CAP && s.xp >= D.xpToNext(s.level)) {
    { const c = promoCap(s); if (c != null && s.level >= c) { s.xp = D.xpToNext(s.level); break; } } // full bar, waiting for promotion
    s.xp -= D.xpToNext(s.level); s.level++; leveled = true; s._capWarned = 0;
    s.statPoints = (s.statPoints || 0) + D.STAT_POINTS_PER_LEVEL;
    s.skillPoints = (s.skillPoints || 0) + 1 + (D.SKILL_BONUS_LEVELS.includes(s.level) ? 1 : 0);
    track('levelup', { level: s.level, cls: s.cls });
  }
  if (s.level >= D.LEVEL_CAP) s.xp = 0;
  if (leveled) { syncRank(); try { G.companions?.relevel?.(); } catch (e) { console.warn('relevel', e); } if (PVPM && PVPM.b !== bracketOf(s.level)) { endMatch('bracket'); startMatch(); } }
  if (leveled && G.p) {
    G.recalc(); G.p.hp = G.p.maxHp; G.p.mp = G.p.maxMp;
    pillar(G.p.pos, 0xffd84a, 8); burst(G.p.pos, 0xffd84a, 24, 7, 1);
    const newSk = D.SKILL_TREES[s.cls].filter((k) => k.reqLvl === s.level && (!k.promo || (s.promo || 0) >= k.promo) && (!k.path || k.path === s.promoPath2));
    G.toast(`Level ${s.level}!<br><span style="font-size:14px">+${D.STAT_POINTS_PER_LEVEL} stat points · +${D.SKILL_BONUS_LEVELS.includes(s.level) ? 2 : 1} skill point${D.SKILL_BONUS_LEVELS.includes(s.level) ? 's' : ''}</span>${newSk.length ? `<br><span style="font-size:14px">New skill${newSk.length > 1 ? 's' : ''} available: ${newSk.map((k) => `${k.icon} ${k.name}`).join(', ')}</span>` : ''}${s.level === D.LEVEL_CAP ? '<br><span style="font-size:14px">Level cap reached!</span>' : ''}`, true);
    G.ents.forEach((e) => { if (e.kind === 'mob') mobPlate(e); });
    updateMarkers(); UI.renderTracker(); G.saveNow();
    G.onStatsChanged?.();
  }
  return leveled;
}
function gainXp(n, quest) {
  const s = G.s;
  if (s.level >= D.LEVEL_CAP || s.xpLocked) return;
  n = Math.round(n * (1 + (G.st.xpPct || 0) / 100) * knob('xpMult'));
  if (n <= 0) return;
  s.xp += n;
  if (!quest) floater(G.p.pos, `+${n} XP`, 'xp', 3);
  else G.log(`<span style="color:#c79bff">+${n.toLocaleString()} XP</span>`);
  levelCheck();
  if (G.xpCapped() && !s._capWarned) { s._capWarned = 1; G.toast(`<b>Promotion required</b><br><span style="font-size:14px">Your XP is capped at level ${promoCap(s)}. Complete your class trainer's promotion quests.</span>`, true); }
}
G.gainXp = gainXp;

function playerDie(src) {
  const p = G.p, s = G.s;
  p.dead = true; p.hp = 0; G.target = null; G.p.auto = false; G.cancelAutoWalk?.(); if (AP) { if (AP.mode === 'quest' && G.settings.autoRevive) { const A0 = AP; setTimeout(() => { if (AP === A0 && G.p?.dead) G.respawn(); }, 3500); } else stopAutoPlay('death', 'Auto-play off (you died)'); }
  s.deaths++;
  const trial = !!G.mirror; if (trial) mirrorEnd('loss'); // the Trial of the Mirror costs no XP
  let msg = `Slain by ${src?.name || 'something nasty'}.`;
  if (!G.Z.pvp && !trial && s.level < D.LEVEL_CAP && !s.xpLocked) {
    const lost = Math.min(s.xp, Math.round(D.xpToNext(s.level) * 0.03));
    s.xp -= lost;
    if (lost) msg += ` You lost ${lost.toLocaleString()} XP.`;
  }
  track('death', { by: src?.name, mob: src?.key, mlvl: src?.lvl, elite: src?.def?.elite ? 1 : undefined, champ: src?.def?.champion ? 1 : undefined, boss: src?.boss ? 1 : undefined, pvp: !!G.Z.pvp, zone: s.zone, lvl: s.level, kind: G.Z.kind, exp: G.Z.exp ? 1 : undefined, auto: AP?.mode || undefined, enc: ENC?.o?.t || undefined, trial: trial || undefined }); // admin Combat: deaths by zone / monster / auto-play
  if (src?.kind === 'rival') track('pvp', { won: false, rival: src.name, lvl: s.level });
  if (G.Z.pvp && PVPM) { PVPM.deaths++; endMatch('death'); }
  $('deathMsg').textContent = msg;
  $('btnRespawn').textContent = G.Z.pvp || G.Z.kind === 'raid' ? 'Respawn at camp' : respawnSpot().label; // raids (Caldera camp, Colosseum antechamber) wrap G.respawn
  setTimeout(() => $('death').classList.remove('hidden'), 1200);
  G.ents.forEach((e) => { if (e.target === 'player') dropAggro(e); });
}
G.respawn = () => {
  MP.onRespawn(); // MP HOOK: live Warfront respawn (server HP)
  $('death').classList.add('hidden');
  const p = G.p; p.dead = false; G.buffs = [];
  p.hp = Math.round(p.maxHp * 0.6); p.mp = Math.round(p.maxMp * 0.6);
  if (G.Z.pvp) { p.pos.set(G.Z.spawn[0], groundY(...G.Z.spawn), G.Z.spawn[1]); }
  else { const r = respawnSpot(); G.travel(r.zone, r.pos); }
};
// owner (12-19): respawn at the nearest camp instead of Thornwick: field zones -> the zone's camp (nearest friendly NPC, else the
// zone entrance); dungeons -> the entrance; towns -> the town. The zone reloads, so nothing is still chasing you.
function respawnSpot() {
  const Z = G.Z, k = G.s.zone;
  if (Z && (Z.kind === 'field' || Z.kind === 'dungeon') && Z.spawn) {
    let pos = Z.spawn, label = Z.kind === 'dungeon' ? 'Respawn at the entrance' : 'Respawn at camp';
    if (Z.kind === 'field' && Z.npcs?.length) { const p = G.p.pos; let best = null, bd = 1e18;
      for (const n of Z.npcs) { const d = (n.x - p.x) ** 2 + (n.z - p.z) ** 2; if (d < bd) { bd = d; best = n; } }
      if (best) pos = [best.x + 3, best.z + 3]; }
    return { zone: k, pos, label };
  }
  if (Z && Z.kind === 'town') return { zone: k, pos: Z.spawn, label: `Return to ${Z.name}` };
  const t = Z?.exp && D.ZONES.solspire && (G.s.discovered || []).includes('solspire') ? 'solspire' : 'town';
  return { zone: t, pos: D.ZONES[t].spawn, label: `Return to ${D.ZONES[t].name}` };
}

// ---- player attacks / skills ----
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function nearestHostile(range, from = G.p.pos) {
  let best = null, bd = range;
  G.ents.forEach((e) => { if (hostile(e) && e.mesh.visible) { const d = dist2(from, e.pos) - (e.target === 'player' ? 4 : 0); if (d < bd) { bd = d; best = e; } } });
  return best;
}
G.nearestHostile = nearestHostile;
function facePos(pos) { const p = G.p; p.yaw = Math.atan2(pos.x - p.pos.x, pos.z - p.pos.z); p.mesh.rotation.y = p.yaw; }
function enemiesNear(center, r) { return G.ents.filter((e) => hostile(e) && dist2(center, e.pos) < r + (e.def.scale || 1) * 0.5); }

G.attackPressed = () => {
  if (G.p.dead || G.Z.safe) return;
  G.dismount(); G.cancelAutoWalk();
  if (!G.target || !hostile(G.target)) G.target = nearestHostile(25);
  if (!G.target) { G.toast('No enemies nearby'); return; }
  G.selNpc = null;
  // auto-attack ON: keep swinging. OFF: one basic attack per tap (still walks into range for it).
  G.p.auto = G.settings.autoAttack ? true : 'once';
};
function doBasicAttack(t) {
  const p = G.p, st = G.st, C = D.CLASSES[G.s.cls];
  p.atkT = st.atkSpd; p.anim.atk = 0.001; p.anim.bow = C.weapon === 'bow'; p.anim.cast = C.weapon === 'staff'; // wand / crossbow reuse the class animation
  const bolt = st.wtype === 'crossbow';
  facePos(t.pos);
  if (t.kind === 'rplayer' || t.srv) MP.pvpCast(null, t); // MP HOOK: the server rolls and applies this attack
  const hit = rollHit(st.aim + buffSum('aim'), t.st.eva || 0);
  const { d, crit } = hit ? rollDmg(st.atk) : { d: 0, crit: false };
  const land = () => { if (hit) hurtEnemy(t, d, { crit }); else { floater(t.pos, 'Miss', 'miss', entH(t) * 0.8); aggroOn(t); } };
  if (C.range > 5) projectile(p.pos, t, C.weapon === 'bow' ? (bolt ? 0xd8dce8 : 0xf2e6c2) : st.wtype === 'wand' ? 0xd89aff : 0xb48aff, land, { arrow: C.weapon === 'bow', speed: bolt ? 38 : 30 });
  else { const hitAt = p.mesh?.userData.glb ? HERO.hitTime({ wtype: G.s.equip?.weapon?.wtype, weapon: C.weapon }, (p.atkN = (p.atkN || 0) + 1) - 1) : 0.18; // glTF: land on the clip's impact frame
    G.after(Math.max(0.02, hitAt - 0.1), () => slash(p.pos, p.yaw, crit ? 0xffd84a : C.weapon === 'mace' ? 0xffe8a0 : 0xdfefff, st.twoHand ? 2.5 : 2.1)); G.after(hitAt, () => { if (dist2(p.pos, t.pos) < st.range + 2) { land(); if (hit) burst(t.pos, 0xffffff, 5, 3, 1.2); } }); }
}
G.doBasicAttack = doBasicAttack;
const TARGET_KINDS = ['single', 'aoeTarget', 'chain'];
G.castSkill = (i) => {
  const p = G.p, s = G.s, sk = G.skills?.[i];
  if (!sk || sk.empty || !sk.id || !p || p.dead || (G.Z.safe && sk.kind !== 'bless')) return; // blessings can be cast in town
  if (sk.locked) { G.toast(`${sk.name}: learn it in the Skills panel first`); return; }
  if (sk.passive) { G.toast(`${sk.name} is passive (always on)`); return; }
  if (sk.wreq && (G.st.wtype !== sk.wreq || (sk.wreq === 'sword_shield' && !G.st.shield))) { G.toast(`${sk.name} needs ${sk.wreq === 'sword_shield' ? 'a one-handed sword and a shield' : `a ${D.WEAPON_TYPES[sk.wreq].name} weapon`}`); return; }
  G.dismount();
  if ((G.cds[sk.id] || 0) > now()) return;
  if (G.gcd > now()) { G.queued = i; return; }
  if (p.mp < sk.mp) { G.toast('Not enough MP'); return; }
  if (p.stun > 0) return;
  if ((p.silT || 0) > now()) { G.toast('Silenced!'); return; } // live PvP silence (MP)
  const needsTarget = TARGET_KINDS.includes(sk.kind) || (sk.kind === 'dash' && sk.toTarget);
  if (needsTarget || ['cone', 'line'].includes(sk.kind)) {
    if (!G.target || !hostile(G.target)) G.target = nearestHostile((sk.range || 8) + 8);
    if (needsTarget && !G.target) { G.toast('No target'); return; }
    if (needsTarget && dist2(p.pos, G.target.pos) > (sk.range || 3)) { G.queued = i; if (G.settings.autoAttack) p.auto = true; G.cancelAutoWalk(); return; }
    if (G.target) facePos(G.target.pos);
  }
  G.queued = null;
  p.mp -= sk.mp; G.cds[sk.id] = now() + sk.cd; G.gcd = now() + 0.55 * (G.st.castMul || 1); // wand: faster casts
  p.anim.atk = 0.001; p.anim.cast = true; p.anim.bow = s.cls === 'archer';
  try { execSkill(sk); } catch (e) { console.error('skill', sk.id, e); }
  MP.pvpCast(sk, G.target); // MP HOOK: live Warfront: the server validates + applies it to players
};
// Blessings (v0.17.6): party-wide 15-minute buffs saved on the hero; the strongest copy wins and refreshes the timer
G.bless = (key, pct, durSec = 900, by = 'you') => {
  const s = G.s; if (!s) return; s.blessings ||= {};
  const t = Date.now(), until = t + durSec * 1000, cur = s.blessings[key];
  const keep = cur && cur.until > t && cur.pct > pct;
  if (!keep) { const hp0 = G.st?.maxHp || 0; s.blessings[key] = { pct, until, by }; G.recalc(); if (key === 'vigor' && G.p && G.st.maxHp > hp0) G.p.hp = Math.min(G.p.maxHp, G.p.hp + (G.st.maxHp - hp0)); }
  else s.blessings[key].until = Math.max(cur.until, until);
  G.companions?.blessAll?.(key, keep ? cur.pct : pct, until);
  const B = BLESSINGS[key]; if (G.p) floater(G.p.pos, `${B.icon} ${B.name}`, 'heal', 3.1);
  UI.renderBuffs?.();
};
let blessCheckT = 0;
function blessTick() { // expire blessings (hero)
  const s = G.s; if (!s?.blessings || (blessCheckT += 1) % 30) return;
  const t = Date.now(); let gone = false; for (const [k, b] of Object.entries(s.blessings)) if (!b || b.until <= t) { delete s.blessings[k]; gone = true; }
  if (gone) { G.recalc(); UI.renderBuffs?.(); } else if (blessCheckT % 600 === 0 && Object.keys(s.blessings).length) UI.renderBuffs?.(); // minute counters
}
function addBuff(sk, vals, dur) {
  G.buffs = G.buffs.filter((b) => b.id !== sk.id);
  G.buffs.push({ id: sk.id, name: sk.name, icon: sk.icon, until: now() + (dur || sk.dur || 8), ...vals });
  UI.renderBuffs?.();
}
function execSkill(sk) {
  const p = G.p, s = G.s, st = G.st, t = G.target;
  const pow = st.spell;
  const fwd = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
  const col = { fighter: 0xffb04a, cleric: 0xffe28a, archer: 0x9aff8a, mage: 0x9a7aff }[s.cls];
  const fxCol = sk.bolt || (sk.dotType === 'burn' ? 0xff7a2a : sk.dotType === 'poison' ? 0x7aff5a : sk.slow || sk.root ? 0x9fe0ff : col);
  const ticks = sk.ticks || 1;
  switch (sk.kind) {
    case 'single': {
      for (let k = 0; k < ticks; k++) G.after(k * 0.18, () => {
        if (!t || t.dead) return;
        const land = () => { if (skillHit(t, sk, pow)) burst(t.pos, fxCol, 8); };
        if (sk.bolt || s.cls === 'archer' || s.cls === 'mage') projectile(p.pos, t, sk.bolt || fxCol, land, { arrow: s.cls === 'archer', speed: 34 });
        else { G.after(0.15, land); slash(p.pos, p.yaw, fxCol, 2.4); }
      });
      if (s.cls === 'cleric' && sk.mult > 1.5) G.after(0.3, () => t && pillar(t.pos, 0xffe28a, 5));
      break;
    }
    case 'cone': {
      for (let k = 0; k < ticks; k++) G.after(k * 0.3, () => {
        const targets = G.ents.filter((e) => { if (!hostile(e)) return false; const d = dist2(p.pos, e.pos); if (d > sk.range + 1) return false; const v = new THREE.Vector3(e.pos.x - p.pos.x, 0, e.pos.z - p.pos.z).normalize(); return v.dot(fwd) > 0.45 || d < 1.5; }).slice(0, sk.maxTargets || 99);
        targets.forEach((e) => { if (s.cls === 'archer') projectile(p.pos, e, sk.root ? 0xc08aff : 0xf2e6c2, () => skillHit(e, sk, pow), { arrow: true, speed: 30 }); else G.after(0.15, () => skillHit(e, sk, pow)); });
        if (s.cls === 'mage') { for (let j = 0; j < 8; j++) { const a = p.pos.clone().addScaledVector(fwd, 1 + j); burst(a, fxCol, 3, 3, 0.6); } }
        else if (s.cls !== 'archer') { slash(p.pos, p.yaw, col, sk.range, 3.2); G.after(0.1, () => slash(p.pos, p.yaw, 0xffffff, sk.range * 0.8, 2.6)); }
      });
      break;
    }
    case 'aoeSelf': {
      for (let k = 0; k < ticks; k++) G.after(k * 0.35, () => {
        ring(p.pos, sk.radius, sk.root || sk.slow ? 0x9fe0ff : fxCol, 0.4, 0.8); if (sk.spin) slash(p.pos, k * 2.1, col, sk.radius, 5.5);
        if (s.cls === 'archer') for (let j = 0; j < 5; j++) { const a = p.pos.clone().add(new THREE.Vector3(rand(-sk.radius, sk.radius), 0, rand(-sk.radius, sk.radius))); projectile(a.clone().add(new THREE.Vector3(0, 12, 0)), a, 0xf2e6c2, null, { arrow: true, speed: 40 }); }
        enemiesNear(p.pos, sk.radius).forEach((e) => skillHit(e, sk, pow));
      });
      if (sk.spin) { let a = 0; addFx(null, (f, dt) => { f.t += dt; a += dt * 25; p.mesh.userData.body.rotation.y = a; if (f.t > 1.05) { p.mesh.userData.body.rotation.y = 0; return false; } return true; }); }
      if (sk.stun) burst(p.pos, fxCol, 20, 7, 0.3);
      break;
    }
    case 'aoeTarget': {
      const c = t.pos.clone(); const delay = sk.delay || 0.2;
      ring(c, sk.radius, fxCol, 0.6 + delay, 0.7);
      if (sk.delay) { // meteor
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1, 0), mat(0xff5a1a, { emissive: 0xff3a00, ei: 1.5 }));
        m.position.copy(c).add(new THREE.Vector3(-6, 22, -6));
        const start = m.position.clone();
        addFx(m, (f, dt) => { f.t += dt; m.position.lerpVectors(start, c, Math.min(1, f.t / delay)); m.rotation.x += dt * 5; return f.t < delay; });
      }
      for (let k = 0; k < ticks; k++) G.after(delay + k * 0.4, () => {
        const hit = enemiesNear(c, sk.radius);
        if (sk.pull) hit.forEach((e) => { if (e.boss) return; const nx = e.pos.x + (c.x - e.pos.x) * 0.7, nz = e.pos.z + (c.z - e.pos.z) * 0.7; if (world.walkable(nx, nz)) { e.pos.x = nx; e.pos.z = nz; } });
        hit.forEach((e) => skillHit(e, sk, pow));
        burst(c, sk.delay ? 0xff7a2a : fxCol, sk.delay ? 30 : 8, sk.delay ? 9 : 5, 0.3);
        if (s.cls === 'archer') for (let j = 0; j < 6; j++) { const a = c.clone().add(new THREE.Vector3(rand(-sk.radius, sk.radius), 0, rand(-sk.radius, sk.radius))); projectile(a.clone().add(new THREE.Vector3(0, 12, 0)), a, 0xf2e6c2, null, { arrow: true, speed: 40 }); }
        if (s.cls === 'cleric') pillar(c, 0xffe28a, 7);
        if (sk.pull) ring(c, sk.radius, 0xc08aff, 0.5, 1);
      });
      break;
    }
    case 'line': {
      const L = sk.length, W = sk.width;
      const end = p.pos.clone().addScaledVector(fwd, L);
      const hit = G.ents.filter((e) => hostile(e) && distToSeg(e.pos, p.pos, end) < W / 2 + 0.6 && new THREE.Vector3(e.pos.x - p.pos.x, 0, e.pos.z - p.pos.z).dot(fwd) > -0.5);
      for (let k = 0; k <= 6; k++) G.after(k * 0.05, () => { const c = p.pos.clone().addScaledVector(fwd, (L * k) / 6); burst(c, s.cls === 'archer' ? 0xbfffd8 : s.cls === 'cleric' ? 0xffe28a : 0xc89a5a, 5, 4, 0.3); });
      if (s.cls === 'archer' || s.cls === 'cleric') projectile(p.pos, end, s.cls === 'cleric' ? 0xffe28a : 0xbfffd8, null, { speed: 50 });
      hit.forEach((e) => G.after(dist2(p.pos, e.pos) / 40, () => skillHit(e, sk, pow)));
      break;
    }
    case 'chain': {
      let cur = t, from = p.pos.clone().add(new THREE.Vector3(0, 1.6, 0)); const hitSet = new Set(); let m = sk.mult;
      const color = s.cls === 'archer' ? 0xf2e6c2 : 0xbfe0ff;
      for (let j = 0; j <= sk.jumps && cur; j++) {
        const to = cur.pos.clone().add(new THREE.Vector3(0, 1.2, 0)); const e = cur, mm = m;
        G.after(j * 0.1, () => { beam(from.clone(), to, color); skillHit(e, sk, pow, mm); burst(e.pos, color, 5, 3); });
        hitSet.add(cur); from = to; m *= 0.85;
        cur = G.ents.filter((e) => hostile(e) && !hitSet.has(e) && dist2(e.pos, cur.pos) < 9).sort((a, b) => dist2(a.pos, cur.pos) - dist2(b.pos, cur.pos))[0];
      }
      break;
    }
    case 'bless': { G.bless(sk.bless, sk.pct, sk.dur || 900, 'you'); ring(p.pos, 7, col, 0.7); pillar(p.pos, col, 5); break; }
    case 'buff': {
      addBuff(sk, sk.buff);
      ring(p.pos, 3, col, 0.6); pillar(p.pos, col, 4);
      break;
    }
    case 'heal': {
      const healMul = 1 + (st.pas?.healPct || 0) / 100;
      const h = Math.round((p.maxHp * (sk.pct || 0) + (sk.pct ? st.heal : 0)) * healMul);
      if (h > 0) { p.hp = Math.min(p.maxHp, p.hp + h); floater(p.pos, '+' + h, 'heal'); }
      if (sk.hot) addBuff({ ...sk, id: sk.id }, { regen: sk.hot * healMul }, sk.hotDur || 8);
      if (sk.buff) addBuff({ ...sk, id: sk.id + '_b' }, sk.buff, sk.dur || 6);
      pillar(p.pos, 0x6fd86a, 4); burst(p.pos, 0x9fff8a, 12, 3);
      break;
    }
    case 'shield': {
      const amt = Math.round(p.maxHp * sk.pct + (s.cls === 'cleric' ? st.heal * 0.5 : 0));
      addBuff(sk, { shield: amt });
      const h = Math.round(p.maxHp * (sk.heal || 0)); if (h > 0) { p.hp = Math.min(p.maxHp, p.hp + h); floater(p.pos, '+' + h, 'heal'); }
      pillar(p.pos, s.cls === 'mage' ? 0x9fe0ff : 0xffe8a0, 6); ring(p.pos, 2.5, s.cls === 'mage' ? 0x9fe0ff : 0xffe8a0, 0.8);
      break;
    }
    case 'mana': {
      const m = Math.round(p.maxMp * (sk.mpPct || 0)); p.mp = Math.min(p.maxMp, p.mp + m); floater(p.pos, '+' + m, 'mp');
      if (sk.buff) addBuff(sk, sk.buff);
      pillar(p.pos, 0x6a9aff, 5); burst(p.pos, 0x6a9aff, 12, 3);
      break;
    }
    case 'taunt': {
      const foes = enemiesNear(p.pos, sk.radius || 8);
      foes.forEach((e) => { if (e.returning) e.returning = false; e.target = null; aggroOn(e, false); applyEffects(e, { weaken: sk.weaken, weakDur: sk.weakDur }, 0); });
      ring(p.pos, sk.radius || 8, 0xff4a4a, 0.6, 0.9); burst(p.pos, 0xff6a4a, 14, 5);
      if (!foes.length) floater(p.pos, 'No foes', 'miss');
      break;
    }
    case 'dash': {
      const steps = 14;
      let dir = fwd.clone().multiplyScalar(sk.dist / steps);
      if (sk.toTarget && t) { const d = Math.max(0, dist2(p.pos, t.pos) - 1.6); facePos(t.pos); dir = new THREE.Vector3(t.pos.x - p.pos.x, 0, t.pos.z - p.pos.z).normalize().multiplyScalar(Math.min(sk.dist, d) / steps); }
      for (let k = 0; k < steps; k++) G.after(k * 0.015, () => tryMove(dir.x, dir.z));
      if (sk.buff) addBuff(sk, sk.buff);
      if (sk.mult) G.after(steps * 0.015 + 0.05, () => { ring(p.pos, sk.radius || 3, col, 0.4, 0.8); enemiesNear(p.pos, sk.radius || 3).forEach((e) => skillHit(e, sk, pow)); });
      burst(p.pos, 0xdddddd, 8, 3, 0.3);
      break;
    }
  }
}
function distToSeg(p, a, b) { const dx = b.x - a.x, dz = b.z - a.z, l = dx * dx + dz * dz; let t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / l; t = clamp(t, 0, 1); return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz)); }

G.usePot = (kind) => {
  if (G.p.dead || G.potCd > now()) return;
  const pre = kind === 'h' ? 'hp' : 'mp';
  let key = null;
  for (let t = 4; t >= 1; t--) { const k = pre + t; if (G.count('cons', k) && D.CONSUMABLES[k].lvl <= G.s.level) { key = k; break; } }
  if (!key) { G.toast(`No ${kind === 'h' ? 'healing' : 'mana'} potions! Visit a healer.`); return; }
  G.useItem(key);
};
G.useItem = (key) => {
  const c = D.CONSUMABLES[key], p = G.p;
  if (c.mat || !p || p.dead) return; // nothing works on a corpse (the bag can still be open for the 1.2 s before the death screen)
  if (c.lvl > G.s.level) { G.toast(`Requires level ${c.lvl}`); return; }
  if (c.recall) {
    const to = c.recall === true ? 'town' : c.recall, Z = D.ZONES[to];
    if (!Z) return;
    if (to !== 'town' && !(G.s.discovered || []).includes(to)) { G.toast(`You have to reach ${Z.name} on foot once before this scroll can take you there.`); return; }
    if (G.s.zone === to) { G.toast(`You are already in ${Z.name}.`); return; }
    G.removeItems('cons', key, 1); G.toast('The scroll crumbles to ash…'); G.after(0.8, () => G.travel(to, Z.spawn)); UI.bagChanged(); return;
  }
  if (G.potCd > now()) return;
  G.potCd = now() + (G.Z?.pvp ? knobOr('pvpPotCd', 8) : 1); // v0.15: PvP potion cooldown
  G.removeItems('cons', key, 1);
  MP.pvpPot(key); // MP HOOK: live Warfront: server-side potion (cooldown + stock)
  if (c.hp) { const h = Math.min(c.hp, p.maxHp - p.hp); p.hp += h; floater(p.pos, '+' + Math.round(h), 'heal'); burst(p.pos, 0xff6a6a, 6, 2); }
  if (c.mp) { const m = Math.min(c.mp, p.maxMp - p.mp); p.mp += m; floater(p.pos, '+' + Math.round(m), 'mp'); burst(p.pos, 0x6a9aff, 6, 2); }
  UI.bagChanged();
};

// ================= MOVEMENT =================
function tryMove(dx, dz) {
  if ((G.p.rootT || 0) > now()) return false; // live PvP root (MP)
  const p = G.p.pos;
  let nx = p.x + dx, nz = p.z + dz;
  if (!world.walkable(nx, nz)) { if (world.walkable(nx, p.z)) nz = p.z; else if (world.walkable(p.x, nz)) nx = p.x; else return false; }
  for (const o of world.obstacles) {
    const ddx = nx - o.x, ddz = nz - o.z, d = Math.hypot(ddx, ddz), r = o.r + 0.45;
    if (d < r && d > 0.001) { nx = o.x + ddx / d * r; nz = o.z + ddz / d * r; }
  }
  if (!world.walkable(nx, nz)) return false;
  p.x = nx; p.z = nz; p.y = groundY(nx, nz);
  return true;
}

// ================= AI =================
function updateEnemy(e, dt, t) {
  if (COLO.ai(e, dt, t)) return; // COLO HOOK: colosseum champions
  if (RAID.ai(e, dt, t)) return; // RAID HOOK: companions, raid boss/adds, monsters fighting a companion
  const p = G.p;
  if (e.dead) {
    e.deadT += dt;
    if (e.kind === 'mob' && MON.animateMonster) MON.animateMonster(e.mesh, { t, dead: true, deadT: e.deadT, moving: false, atk: 0, hit: 0 }); else animate(e.mesh, { t, dead: true });
    if (e.deadT > 2.5) e.mesh.visible = false;
    if (e.respawnAt && now() >= e.respawnAt) {
      e.dead = false; e.hp = e.maxHp; e.respawnAt = 0; e.target = null; e.returning = false; e.stun = e.root = 0; e.silence = 0; e.debuffs = []; e.aggroPt = null;
      if (e.kind === 'rival') { e.lvl = rivalLevel(); e.st = rivalStats(e.cls, e.lvl, e.st?.wtype); e.maxHp = e.hp = e.st.maxHp; e.rank = rivalRank(); rivalPlate(e); }
      placeInHome(e); e.mesh.visible = true; e.mesh.userData.body.rotation.z = 0; e.mesh.userData.body.position.y = 0;
      if (e.def.champion) champAnnounce(e);
    }
    return;
  }
  const dP = dist2(e.pos, p.pos);
  e.mesh.visible = dP < 95;
  const leash = e.leash || (e.kind === 'rival' ? 45 : 36);
  let moving = false;
  tickDebuffs(e); if (e.dead) return;
  if (e.silence > 0) e.silence -= dt;
  if (e.stun > 0) { e.stun -= dt; (e.kind === 'mob' && MON.animateMonster ? MON.animateMonster : animate)(e.mesh, { t, moving: false, atk: 0, hit: 0, dead: false, deadT: 0 }); return; }
  if (e.root > 0) e.root -= dt;
  const slow = debuffVal(e, 'slow');
  // aggro: aggressive (level range) + within aggro distance
  if (!e.target && !e.returning && !p.dead && dP < (e.st.aggro || 0) && !G.Z.safe && isAggressive(e)) aggroOn(e);
  const homeD = Math.hypot(e.pos.x - e.home.x, e.pos.z - e.home.z);
  if (e.target === 'player') {
    if (e.boss) { if (!e.engagedAt) e.engagedAt = Date.now(); if (p.dead || dist2(p.pos, e.home) > e.home.r + 4) dropAggro(e); } // bosses never leash inside their room
    else if (p.dead || G.Z.safe || homeD > leash + e.home.r || (e.aggroPt && Math.hypot(p.pos.x - e.aggroPt.x, p.pos.z - e.aggroPt.z) > 30)) dropAggro(e);
  }
  let dest = null, spd = e.st.speed * (1 - slow);
  if (e.target === 'player') {
    e.yaw = Math.atan2(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
    if (dP > e.st.range) dest = p.pos;
    else {
      e.atkT -= dt * (e.boss && e.hp < e.maxHp * 0.25 ? 1.4 : e.enraged ? 1.35 : 1) * (1 - slow * 0.5);
      if (e.atkT <= 0) {
        e.atkT = e.st.atkCd; e.anim.atk = 0.001;
        const ranged = e.st.range > 5;
        let dmg = e.st.dmg * (e.enraged ? 1.3 : 1);
        let magic = !!e.def?.magic || (e.kind === 'rival' && e.cls === 'mage'); // caster monsters / rival mages
        if (e.kind === 'rival' && !e.mirror && !(e.silence > 0)) { e.skillT -= e.st.atkCd; if (e.skillT <= 0) { dmg *= 2.2; magic = true; e.skillT = rand(5, 9); burst(e.pos, D.CLASSES[e.cls].trim, 8, 4); } } // rival skills = magic (Warfront PvP)
        if (ranged) projectile(e.pos, p, e.def.glow || e.def.accent || 0xff8a5a, () => hurtPlayer(dmg, e, { magic }), { speed: 22, arrow: e.cls === 'archer' });
        else G.after(0.2, () => { if (dist2(e.pos, p.pos) < e.st.range + 1.5) hurtPlayer(dmg, e, { magic }); });
      }
    }
    if (e.mirror) mirrorTick(e, dt, dP);
    if (e.boss && !(e.silence > 0)) bossAbilities(e, dt);
    else if (e.def.elite && !(e.silence > 0)) eliteAbilities(e, dt);
  } else if (e.returning) {
    dest = new THREE.Vector3(e.home.x, 0, e.home.z); spd = e.st.speed * 1.6;
    e.hp = Math.min(e.maxHp, e.hp + e.maxHp * dt * 0.5);
    if (homeD < 3) { e.returning = false; e.hp = e.maxHp; e.engagedAt = 0; }
  } else {
    e.wanderT -= dt;
    if (e.wanderT <= 0) { e.wanderT = rand(3, 8); if (Math.random() < 0.6) { const a = rand(0, 6.28), d = rand(0, e.home.r); e.wander = new THREE.Vector3(e.home.x + Math.cos(a) * d, 0, e.home.z + Math.sin(a) * d); } else e.wander = null; }
    if (e.wander) { dest = e.wander; spd *= 0.4; if (dist2(e.pos, dest) < 1) e.wander = null; }
  }
  if (dest && e.root <= 0) {
    const dx = dest.x - e.pos.x, dz = dest.z - e.pos.z, L = Math.hypot(dx, dz);
    if (L > 0.3) {
      const nx = e.pos.x + dx / L * spd * dt, nz = e.pos.z + dz / L * spd * dt;
      if (world.walkable(nx, nz)) { e.pos.x = nx; e.pos.z = nz; }
      e.yaw = Math.atan2(dx, dz); moving = true;
    }
  }
  e.pos.y = groundY(e.pos.x, e.pos.z);
  // smooth rotation
  let dy = e.yaw - e.mesh.rotation.y; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
  e.mesh.rotation.y += dy * Math.min(1, dt * 10);
  if (e.anim.atk > 0) { e.anim.atk += dt * 2.5; if (e.anim.atk >= 1) e.anim.atk = 0; }
  if (e.mesh.visible) applyLod(e.mesh);
  if (e.mesh.visible) (e.kind === 'mob' && MON.animateMonster ? MON.animateMonster : animate)(e.mesh, { t: t + e.anim.t, moving, speed: moving ? spd : 0, atk: e.anim.atk, dead: false, deadT: 0, bow: e.cls === 'archer', hit: e.hitT ? Math.max(0, 1 - (now() - e.hitT) / 0.3) : 0 });
}
function bossAbilities(e, dt) {
  e.abilT -= dt * (e.hp < e.maxHp * 0.25 ? 1.4 : 1);
  const p = G.p;
  // summon adds at 66% and 33%
  const ph = e.hp < e.maxHp * 0.33 ? 2 : e.hp < e.maxHp * 0.66 ? 1 : 0;
  if (ph > e.phase) {
    e.phase = ph;
    const adds = G.Z.mobs.filter((m) => m[3] >= 3).map((m) => m[0]);
    G.toast(`${e.name} calls for aid!`);
    for (let i = 0; i < 3; i++) { const a = spawnMob(pick(adds), e.lvl - 3, { x: e.pos.x, z: e.pos.z, r: 5 }, { respawn: 99999 }); a.summoned = true; aggroOn(a, false); burst(a.pos, e.def.glow, 10, 4); }
  }
  if (e.abilT > 0) return;
  e.abilT = rand(5, 7);
  if (e.key === 'corvane') return corvaneAbility(e);
  if (e.key === 'malzor') return malzorAbility(e);
  if (e.key === 'veylith') return veylithAbility(e);
  const ab = Math.random() < 0.5 ? 'slam' : 'target';
  if (ab === 'slam') {
    const c = e.pos.clone(), r = 7.5;
    telegraph(c, r, 1.6, undefined, { src: e, ab: 'slam' }); G.log(`<span style="color:#ff8a7a">${e.name} raises its arms…</span>`);
    G.after(1.6, () => { if (e.dead) return; ring(c, r, e.def.glow, 0.5, 1); burst(c, e.def.glow, 30, 10, 0.3); if (dist2(p.pos, c) < r) hurtPlayer(e.st.dmg * 2.6, e, { sure: true, magic: true }); });
  } else {
    for (let k = 0; k < (e.hp < e.maxHp * 0.5 ? 3 : 1); k++) {
      G.after(k * 0.5, () => {
        const c = p.pos.clone(), r = 3.8;
        telegraph(c, r, 1.4, undefined, { src: e, ab: 'target' });
        G.after(1.4, () => { if (e.dead) return; burst(c, e.def.glow, 22, 8, 0.3); pillar(c, e.def.glow, 6); if (dist2(p.pos, c) < r) hurtPlayer(e.st.dmg * 2.2, e, { sure: true, magic: true }); });
      });
    }
  }
}

// Admiral Corvane (Drowned Bastion, Lv47): Tidal Surge (line), Anchor Drop (soaks: -15% DR), Undertow (<50%: drags you in, then crashes down)
function corvaneAbility(e) {
  const p = G.p, glow = e.def.glow || 0x6affe0;
  const roll = Math.random(), low = e.hp < e.maxHp * 0.5;
  if (low && roll < 0.34) { // Undertow: pull toward the admiral, then a big slam around him: run out
    G.log(`<span style="color:#7affea">${e.name} drags the tide back to him!</span>`);
    const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1, pull = Math.max(0, d - 3) * 0.8;
    const nx = p.pos.x + dx / d * pull, nz = p.pos.z + dz / d * pull; if (world.walkable(nx, nz)) { p.pos.x = nx; p.pos.z = nz; }
    const c = e.pos.clone(), r = 8.5; telegraph(c, r, 2.0, undefined, { src: e, ab: 'undertow' });
    G.after(2.0, () => { if (e.dead) return; ring(c, r, glow, 0.6, 1); burst(c, glow, 34, 10, 0.3); if (dist2(p.pos, c) < r) hurtPlayer(e.st.dmg * 3.0, e, { sure: true, magic: true }); });
  } else if (roll < 0.6) { // Tidal Surge: a wave rolls out in a line toward you
    G.log(`<span style="color:#7affea">${e.name} raises a wall of water…</span>`);
    const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z, d = Math.hypot(dx, dz) || 1;
    const pts = [3, 7, 11, 15, 19].map((k) => e.pos.clone().set(e.pos.x + dx / d * k, e.pos.y, e.pos.z + dz / d * k));
    const m = { src: e, ab: 'surge' }; pts.forEach((c) => telegraph(c, 2.6, 1.6, undefined, m));
    G.after(1.6, () => { if (e.dead) return; pts.forEach((c, i) => G.after(i * 0.08, () => burst(c, glow, 14, 6, 0.3))); if (pts.some((c) => dist2(p.pos, c) < 2.6)) hurtPlayer(e.st.dmg * 2.4, e, { sure: true, magic: true }); });
  } else { // Anchor Drop on your position: heavy hit + Soaked
    const c = p.pos.clone(), r = 4.2; telegraph(c, r, 1.7, undefined, { src: e, ab: 'anchor' });
    G.after(1.7, () => { if (e.dead) return; burst(c, 0x8a9aa8, 26, 8, 0.3); pillar(c, glow, 5);
      if (dist2(p.pos, c) < r) { hurtPlayer(e.st.dmg * 2.6, e, { sure: true }); G.buffs = G.buffs.filter((b) => b.id !== 'soaked'); G.buffs.push({ id: 'soaked', name: 'Soaked', icon: '💧', until: now() + 8, dr: -0.15, debuff: true }); G.toast('Soaked! You take more damage for 8s'); } });
  }
}

// Astrarch Veylith (Sunken Observatory, Lv55): Starfall (delayed circles around you), Orbit (rotating rings of telegraphs
// around her: stand in the gaps), Gravity Well (<60%: pulls you into a well that implodes; Star-Bound: +12% damage taken, -10% damage dealt)
function veylithAbility(e) {
  const p = G.p, glow = e.def.glow || 0xb8c8ff, star = 0xfff0b0;
  const roll = Math.random(), low = e.hp < e.maxHp * 0.6;
  if (low && roll < 0.33) { // Gravity Well: a well opens between you and her, drags you toward its center, then collapses
    G.log(`<span style="color:#b8c8ff">${e.name} bends the stars into a well!</span>`);
    const wx = (p.pos.x + e.pos.x) / 2, wz = (p.pos.z + e.pos.z) / 2, c = p.pos.clone().set(wx, p.pos.y, wz), r = 6.5;
    const dx = wx - p.pos.x, dz = wz - p.pos.z, d = Math.hypot(dx, dz) || 1, pull = Math.min(d, d * 0.6 + 1);
    const nx = p.pos.x + dx / d * pull, nz = p.pos.z + dz / d * pull; if (world.walkable(nx, nz)) { p.pos.x = nx; p.pos.z = nz; }
    telegraph(c, r, 2.2, undefined, { src: e, ab: 'well' }); ring(c, r, glow, 0.4, 0.6);
    G.after(2.2, () => { if (e.dead) return; ring(c, r, glow, 0.6, 1); burst(c, glow, 36, 10, 0.3); pillar(c, glow, 7);
      if (dist2(p.pos, c) < r) { hurtPlayer(e.st.dmg * 2.8, e, { sure: true, magic: true }); G.buffs = G.buffs.filter((b) => b.id !== 'starbound'); G.buffs.push({ id: 'starbound', name: 'Star-Bound', icon: '🌌', until: now() + 8, dr: -0.12, dmg: -0.1, debuff: true }); G.renderBuffs?.(); G.toast('Star-Bound! You take more and deal less damage for 8s'); } });
  } else if (roll < 0.62) { // Orbit: three waves of six circles circling her, each wave turned a little further
    G.log(`<span style="color:#b8c8ff">${e.name} sets the orrery spinning…</span>`);
    const a0 = Math.random() * Math.PI * 2, R0 = 7, cr = 2.8;
    for (let w = 0; w < 3; w++) G.after(w * 0.7, () => {
      if (e.dead) return;
      const pts = []; for (let k = 0; k < 6; k++) { const a = a0 + w * Math.PI / 9 + k * Math.PI / 3; pts.push(e.pos.clone().set(e.pos.x + Math.cos(a) * R0, e.pos.y, e.pos.z + Math.sin(a) * R0)); }
      const m = { src: e, ab: 'orbit' }; pts.forEach((c) => telegraph(c, cr, 1.3, undefined, m));
      G.after(1.3, () => { if (e.dead) return; pts.forEach((c) => burst(c, glow, 12, 6, 0.3)); if (pts.some((c) => dist2(p.pos, c) < cr)) hurtPlayer(e.st.dmg * 1.6, e, { sure: true, magic: true }); });
    });
  } else { // Starfall: stars rain down around you, one after another
    const n = low ? 6 : 4;
    G.log(`<span style="color:#fff0b0">${e.name} calls the stars down!</span>`);
    for (let k = 0; k < n; k++) G.after(k * 0.3, () => {
      if (e.dead) return;
      const c = p.pos.clone(); if (k > 0) { c.x += rand(-4, 4); c.z += rand(-4, 4); }
      const r = 3.2; telegraph(c, r, 1.5, undefined, { src: e, ab: 'starfall' });
      G.after(1.5, () => { if (e.dead) return; burst(c, star, 22, 8, 0.3); pillar(c, star, 8); if (dist2(p.pos, c) < r) hurtPlayer(e.st.dmg * 1.9, e, { sure: true, magic: true }); });
    });
  }
}

// Emberking Malzor (Throne of Ash, Chapter 7 finale): Ashfall meteors, Stolen Sun (get close or burn), Throne Cross (stand between the arms),
// Emberbrand (Scorched debuff + burn ticks). Under 30% HP: Ashen Crown enrage once (nova, +25% damage, abilities every 3-4.5s, extra meteors).
function malzorAbility(e) {
  const p = G.p, glow = e.def.glow || 0xff6a1a, gold = 0xffd86a;
  const scorch = () => { G.buffs = G.buffs.filter((b) => b.id !== 'scorched'); G.buffs.push({ id: 'scorched', name: 'Scorched', icon: '🔥', until: now() + 8, dr: -0.2, debuff: true }); G.toast('Scorched! You take more damage for 8s'); };
  const meteor = (c, r = 3.4, t = 1.8, mult = 2.2) => { telegraph(c, r, t, 0xff7a1a, { src: e, ab: 'ashfall' }); G.after(t, () => { if (e.dead) return; burst(c, glow, 22, 8, 0.3); pillar(c, glow, 7); if (dist2(p.pos, c) < r) hurtPlayer(e.st.dmg * mult, e, { sure: true, magic: true }); }); };
  if (!e.ashen && e.hp < e.maxHp * 0.3) { // phase change: Ashen Crown
    e.ashen = true; e.st.dmg *= 1.25;
    G.log(`<span style="color:#ffb84a">${e.name} crowns himself in ash! The stolen sun burns through him.</span>`); G.toast(`${e.name}: Ashen Crown!`);
    const c = e.pos.clone(), r = 9; telegraph(c, r, 2.2, 0xffa83a, { src: e, ab: 'crown' }); pillar(c, gold, 10);
    G.after(2.2, () => { if (e.dead) return; ring(c, r, glow, 0.7, 1); burst(c, gold, 40, 11, 0.3); if (dist2(p.pos, c) < r) hurtPlayer(e.st.dmg * 3.2, e, { sure: true, magic: true }); });
    e.abilT = rand(3, 4.5); return;
  }
  const roll = Math.random();
  if (roll < 0.3) { // Ashfall: meteors on you and around you
    G.log(`<span style="color:#ffb84a">${e.name} calls down Ashfall!</span>`);
    meteor(p.pos.clone());
    for (let i = 0; i < (e.ashen ? 5 : 3); i++) { const a = rand(0, Math.PI * 2), d = rand(3, 8), c = p.pos.clone(); c.x += Math.cos(a) * d; c.z += Math.sin(a) * d; meteor(c, 3, rand(1.8, 2.6)); }
  } else if (roll < 0.55) { // Stolen Sun: a sun swells above the throne; only the shade at his feet is safe
    G.log(`<span style="color:#ffd86a">${e.name} raises the Stolen Sun! Get close to him!</span>`);
    const c = e.pos.clone(), safe = 7; telegraph(c, safe, 2.4, gold, { src: e, ab: 'sun', inv: true, follow: e }); // safe INSIDE (follows him) pillar(c, gold, 12);
    G.after(2.4, () => { if (e.dead) return; ring(c, 22, gold, 0.8, 0.8); burst(c, gold, 40, 14, 2); if (dist2(p.pos, e.pos) > safe) { hurtPlayer(e.st.dmg * 2.8, e, { sure: true, magic: true }); scorch(); } });
  } else if (roll < 0.8) { // Throne Cross: four lines of fire radiate from him; stand between the arms
    G.log(`<span style="color:#ffb84a">${e.name} brands the floor with the Throne Cross…</span>`);
    const a0 = rand(0, Math.PI / 2), pts = [];
    for (let k = 0; k < 4; k++) { const a = a0 + k * Math.PI / 2; for (const d of [3, 6.5, 10, 13.5, 17]) pts.push(e.pos.clone().set(e.pos.x + Math.cos(a) * d, e.pos.y, e.pos.z + Math.sin(a) * d)); }
    const m = { src: e, ab: 'cross' }; pts.forEach((c) => telegraph(c, 2.2, 1.8, 0xff5a1a, m));
    G.after(1.8, () => { if (e.dead) return; pts.forEach((c, i) => G.after((i % 5) * 0.07, () => burst(c, glow, 10, 6, 0.3))); if (pts.some((c) => dist2(p.pos, c) < 2.2)) hurtPlayer(e.st.dmg * 2.6, e, { sure: true, magic: true }); });
  } else { // Emberbrand: a brand on your position; caught = Scorched and burning for 3s
    const c = p.pos.clone(), r = 4.4; telegraph(c, r, 1.6, 0xff3a1a, { src: e, ab: 'brand' });
    G.after(1.6, () => { if (e.dead) return; burst(c, glow, 26, 8, 0.3); ring(c, r, glow, 0.5, 1);
      if (dist2(p.pos, c) < r) { hurtPlayer(e.st.dmg * 2.0, e, { sure: true, magic: true }); scorch(); for (let i = 1; i <= 3; i++) G.after(i, () => { if (!e.dead && !p.dead) hurtPlayer(e.st.dmg * 0.35, e, { sure: true, magic: true }); }); } });
  }
  if (e.ashen) { e.abilT = rand(3, 4.5); if (roll >= 0.3) meteor(p.pos.clone(), 3, 1.9); }
}

// ================= QUEST ENCOUNTERS (Lv60 expansion): escort · defend · survive =================
// objective formats (zone + spot; waves = [[mobKey, lvl, count], ...] groups per wave):
//   {t:'escort', zone, from:[x,z], to:[x,z], path?:[[x,z],...], who:'Name', label, ambush:[{at:0.35, g:[[k,lv,n]]}, ...], look?}
//   {t:'defend', zone, x, z, r, label, waves:[[[k,lv,n]], ...]}   (an object with HP at the spot; waves march on it)
//   {t:'survive', zone, x, z, r, label, waves:[[[k,lv,n]], ...], every?:22}  (stay inside the ring until every wave is beaten)
let ENC = null, encCd = 0;
const ENC_T = new Set(['escort', 'defend', 'survive']);
G.encounter = () => ENC && { type: ENC.o.t, id: ENC.id, wave: ENC.wave, waves: ENC.waves?.length || 0, hp: ENC.hp, maxHp: ENC.maxHp, prog: ENC.prog || 0 };
const encSpot = (o) => (o.t === 'escort' ? { x: o.from[0], z: o.from[1] } : { x: o.x, z: o.z });
function encSpawn(groups, cx, cz, ringR, mode) {
  const out = [];
  for (const [k, lv, n] of groups) for (let j = 0; j < n; j++) {
    const a = Math.random() * Math.PI * 2; let x = cx + Math.cos(a) * ringR, z = cz + Math.sin(a) * ringR;
    if (!world.walkable(x, z)) { x = cx + Math.cos(a) * ringR * 0.6; z = cz + Math.sin(a) * ringR * 0.6; }
    const e = spawnMob(k, lv, { x, z, r: 1.2 }, { respawn: 1e9 }); e.summoned = true; e.enc = true; e.leash = 80; e.pos.set(x, groundY(x, z), z);
    if (mode === 'march') { e.home = { x: cx, z: cz, r: 2.5 }; e.returning = true; } else aggroOn(e, false);
    burst(e.pos, 0x8a6aff, 10, 4, 0.2); out.push(e);
  }
  return out;
}
function encProp(o, color) { // the escorted traveller / defended object
  let mesh;
  if (o.t === 'escort') mesh = buildHumanoid({ top: o.look?.robe ?? 0x6a5a3a, pants: 0x3a2a1a, hair: o.look?.hair ?? 0x3a2a1a, hood: o.look?.hood, robe: true, trim: o.look?.trim ?? 0xc8a040 });
  else { mesh = new THREE.Group(); const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.9, 0), mat(color, { emissive: color, ei: 1.1 })); c.scale.set(0.8, 1.8, 0.8); c.position.y = 2.4; mesh.add(c);
    const b = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 1.2, 8), mat(0x6a6a72)); b.position.y = 0.6; mesh.add(b); mesh.userData.crystal = c; }
  const sp = encSpot(o); mesh.position.set(sp.x, groundY(sp.x, sp.z), sp.z);
  const plate = nameplate(o.t === 'escort' ? o.who || 'Traveller' : o.label || 'Ward', '#8fe8ff', o.t === 'escort' ? 'Escort' : 'Defend'); plate.position.y = o.t === 'escort' ? 3.2 : 4.6; mesh.add(plate);
  scene.add(mesh); return mesh;
}
function encStart(id, i, o) {
  const sp = encSpot(o);
  ENC = { id, i, o, t: 0, wave: 0, mobs: [], hitT: 0, nextT: 0, sp, prog: 0 };
  if (o.t === 'escort') {
    ENC.path = [o.from, ...(o.path || []), o.to]; ENC.seg = 0; ENC.maxHp = ENC.hp = Math.round(G.st.maxHp * (o.hpMul || 1.6)); ENC.mesh = encProp(o); ENC.amb = (o.ambush || []).map((a) => ({ ...a, done: false }));
    ENC.len = ENC.path.slice(1).reduce((n, q, k) => n + Math.hypot(q[0] - ENC.path[k][0], q[1] - ENC.path[k][1]), 0); ENC.walked = 0;
    G.toast(`🛡️ Escort <b>${o.who || 'the traveller'}</b> to ${o.label || 'safety'}. Stay close!`);
  } else {
    ENC.waves = o.waves; ENC.maxHp = ENC.hp = o.t === 'defend' ? Math.round(G.st.maxHp * (o.hpMul || 2.2)) : 0;
    if (o.t === 'defend') ENC.mesh = encProp(o, 0x6ad8ff);
    { const R0 = o.r || 12, rm = new THREE.Mesh(new THREE.RingGeometry(R0 - 0.35, R0, 64), new THREE.MeshBasicMaterial({ color: o.t === 'defend' ? 0x6ad8ff : 0xff8a4a, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
      rm.rotation.x = -Math.PI / 2; rm.position.set(sp.x, groundY(sp.x, sp.z) + 0.15, sp.z); scene.add(rm); ENC.ring = rm; }
    G.toast(o.t === 'defend' ? `🛡️ Defend <b>${o.label || 'the ward'}</b>: ${o.waves.length} waves are coming!` : `⚔️ Survive ${o.waves.length} waves. Don't leave the ring!`);
    ENC.nextT = 3;
  }
  if (AP && AP.mode === 'hunt') stopAutoPlay('enc', null);
  track('enc_start', { q: id, type: o.t, lvl: G.s.level });
}
function encEnd(win, why) {
  const E = ENC; if (!E) return; ENC = null; encCd = now() + 8;
  for (const m of E.mobs) if (!m.dead) { m.dead = true; m.deadT = 99; m.hp = 0; m.mesh.visible = false; }
  if (E.mesh) { scene.remove(E.mesh); } if (E.ring) { scene.remove(E.ring); E.ring.geometry.dispose(); }
  if (win) { const a = G.s.quests.active[E.id]; if (a) { a.p[E.i] = 1; G.toast(`${E.o.t === 'escort' ? 'Escort' : E.o.t === 'defend' ? 'Defense' : 'Survival'} complete!`); if (G.questReady(E.id)) G.log(`<span style="color:#6fd86a">✔ ${Q[E.id].name} ready to turn in</span>`); questChanged(); } pillar(G.p.pos, 0x8fe8ff, 6); }
  else G.toast(`❌ ${why || 'Failed'}: return to ${E.o.label || 'the spot'} to try again.`);
  track('enc_end', { q: E.id, type: E.o.t, win: !!win, why: why || null, t: Math.round(E.t) });
}
function encWaveSpawn(E) { const g = E.waves[E.wave]; E.mobs.push(...encSpawn(g, E.sp.x, E.sp.z, (E.o.r || 12) + (E.o.t === 'defend' ? 14 : 8), E.o.t === 'defend' ? 'march' : 'aggro')); E.wave++; G.toast(`Wave ${E.wave} / ${E.waves.length}`); }
function encTick(dt) {
  const s = G.s; if (!s) return;
  if (!ENC) {
    if (now() < encCd) return;
    for (const [id] of Object.entries(s.quests.active)) {
      const q = Q[id]; if (!q) continue; const i = q.obj.findIndex((o, k) => questObjProgress(id, k) < (o.n || 1)); if (i < 0) continue;
      const o = q.obj[i]; if (!ENC_T.has(o.t) || o.zone !== s.zone || G.p.dead) continue;
      const sp = encSpot(o); if (Math.hypot(G.p.pos.x - sp.x, G.p.pos.z - sp.z) < (o.t === 'escort' ? 6 : o.r || 12)) { encStart(id, i, o); break; }
    }
    return;
  }
  const E = ENC, o = E.o, p = G.p; E.t += dt; E.mobs = E.mobs.filter((m) => !m.dead || m.deadT < 3);
  const alive = E.mobs.filter((m) => !m.dead);
  if (p.dead) return encEnd(false, 'You fell');
  if (!G.s.quests.active[E.id]) return encEnd(false, 'Quest abandoned');
  // QA 12-19: survival / ambush monsters keep hunting the hero. They used to drop aggro once the hero was 30 m from where they
  // spawned (e.g. fighting on the far side of the ring), walk back to their spawn outside aggro range and idle there: the
  // wave never ended and the survival could not be finished. (Defend waves march at the ward and return to it, that's fine.)
  if (o.t !== 'defend') for (const m of alive) if (m.target !== 'player') { m.returning = false; aggroOn(m, false); m.aggroPt = null; }
  if (o.t === 'escort') {
    const m = E.mesh, tgt = E.path[E.seg + 1], dx = tgt[0] - m.position.x, dz = tgt[1] - m.position.z, L = Math.hypot(dx, dz);
    const near = Math.hypot(p.pos.x - m.position.x, p.pos.z - m.position.z) < 14, fight = alive.some((x) => Math.hypot(x.pos.x - m.position.x, x.pos.z - m.position.z) < 9);
    if (near && !fight && L > 0.3) { const st = Math.min(L, 3.0 * dt); m.position.x += dx / L * st; m.position.z += dz / L * st; m.position.y = groundY(m.position.x, m.position.z); m.rotation.y = Math.atan2(dx, dz); E.walked += st; animateProc(m, 'walk', E.t); }
    else animateProc(m, 'idle', E.t);
    if (L <= 0.3) { E.seg++; if (E.seg >= E.path.length - 1) return encEnd(true); }
    E.prog = Math.min(1, E.walked / Math.max(1, E.len));
    for (const a of E.amb) if (!a.done && E.prog >= a.at) { a.done = true; const ang = m.rotation.y; E.mobs.push(...encSpawn(a.g, m.position.x + Math.sin(ang) * 10, m.position.z + Math.cos(ang) * 10, 4, 'aggro')); G.toast('⚠️ Ambush!'); }
    if (Math.hypot(p.pos.x - m.position.x, p.pos.z - m.position.z) > 60) return encEnd(false, `${o.who || 'The traveller'} was left behind`);
  } else {
    if (o.t === 'survive' && Math.hypot(p.pos.x - E.sp.x, p.pos.z - E.sp.z) > (o.r || 12) + 10) return encEnd(false, 'You fled the ring');
    if (o.t === 'defend' && E.mesh) { const c = E.mesh.userData.crystal; c.rotation.y += dt; c.material.emissiveIntensity = 0.6 + 0.6 * (E.hp / E.maxHp); }
    E.nextT -= dt;
    const due = E.wave < E.waves.length && (E.nextT <= 0 && (!alive.length || (o.t === 'survive' && E.nextT <= -(o.every || 22))));
    if (due) { encWaveSpawn(E); E.nextT = 4; }
    if (E.wave >= E.waves.length && !alive.length && E.nextT <= 0) return encEnd(true);
  }
  // escort / ward take hits from encounter monsters standing next to them
  if (E.mesh && (E.hitT -= dt) <= 0) {
    E.hitT = 1.2; const mp = E.mesh.position;
    for (const m of alive) if (Math.hypot(m.pos.x - mp.x, m.pos.z - mp.z) < 3.8 && (m.target !== 'player' || Math.hypot(m.pos.x - p.pos.x, m.pos.z - p.pos.z) > 4)) {
      const d = Math.round(m.st.dmg * 0.55); E.hp -= d; floater(new THREE.Vector3(mp.x, mp.y + 2.4, mp.z), String(d), 'hurt'); }
    if (E.hp <= 0) return encEnd(false, o.t === 'escort' ? `${o.who || 'The traveller'} has fallen` : `${o.label || 'The ward'} was destroyed`);
  }
}
G.encFail = () => encEnd(false, 'Stopped');
G._enc = () => ENC; // tests

// ================= TARGETING =================
// Tab / mobile button: hostile targets within 30u, enemies attacking you first, then in front of the camera, then by distance.
let cycleCache = { ids: [], t: 0 };
G.cycleTarget = (dir = 1) => {
  const p = G.p; if (!p || p.dead || !G.s) return null;
  const fx = -Math.sin(G.cam.yaw), fz = -Math.cos(G.cam.yaw);
  const list = G.ents.filter((e) => hostile(e) && e.mesh.visible && dist2(e.pos, p.pos) < 30);
  if (!list.length) { G.target = null; return null; }
  const score = (e) => { const d = dist2(e.pos, p.pos), dot = ((e.pos.x - p.pos.x) * fx + (e.pos.z - p.pos.z) * fz) / (d || 1); return (e.target === 'player' ? -1000 : 0) + d * (dot > 0.3 ? 1 : 1.8); };
  let order;
  // keep a stable order while the player is tabbing quickly (so every enemy gets visited)
  if (G.target && cycleCache.ids.includes(G.target) && now() - cycleCache.t < 2.5 && list.every((e) => (e.target === 'player') === !!cycleCache.att?.has(e)) && list.every((e) => cycleCache.ids.includes(e)) && cycleCache.ids.length === list.length) order = cycleCache.ids;
  else order = list.sort((a, b) => score(a) - score(b));
  cycleCache = { ids: order, t: now(), att: new Set(list.filter((e) => e.target === 'player')) };
  const i = order.indexOf(G.target);
  G.target = order[i < 0 ? (dir > 0 ? 0 : order.length - 1) : (i + (dir > 0 ? 1 : -1) + order.length) % order.length];
  G.selNpc = null;
  return G.target;
};
// glowing selection decals
function ringTex(ticks) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 34, 64, 64, 63);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.62, 'rgba(255,255,255,0.12)'); g.addColorStop(0.84, 'rgba(255,255,255,1)'); g.addColorStop(0.92, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  if (ticks) { x.fillStyle = '#fff'; for (let i = 0; i < 4; i++) { x.save(); x.translate(64, 64); x.rotate(i * Math.PI / 2); x.beginPath(); x.moveTo(0, -36); x.lineTo(-7, -48); x.lineTo(7, -48); x.closePath(); x.fill(); x.restore(); } }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function mkRing(ticks) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: ringTex(ticks), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 3; m.visible = false; m.frustumCulled = false; scene.add(m); return m;
}
const selRing = mkRing(true), hoverRing = mkRing(false);
const entSize = (e) => (e.kind === 'mob' ? (e.def.scale || 1) * 1.9 + 0.7 : 2.2);
function updateRings(t) {
  const tg = G.target && !G.target.dead && G.target.mesh.visible ? G.target : (G.selNpc && G.ents.includes(G.selNpc) ? G.selNpc : null);
  if (tg) {
    selRing.visible = true; const sz = entSize(tg) * (1 + Math.sin(t * 4) * 0.04);
    selRing.position.set(tg.pos.x, groundY(tg.pos.x, tg.pos.z) + 0.14, tg.pos.z); selRing.scale.set(sz, sz, 1); selRing.rotation.z = t * 0.8;
    selRing.material.color.set(tg.kind === 'npc' ? 0xffc84a : 0xff3a2a); selRing.material.opacity = 0.95;
  } else selRing.visible = false;
  let soft = G.hover && !G.hover.dead && G.ents.includes(G.hover) ? G.hover : null;
  if (!soft && !G.target && G.p && !G.p.dead && !G.Z.safe) soft = nearestHostile(25);
  G.softTarget = soft && soft !== tg ? soft : null;
  if (G.softTarget) {
    const e = G.softTarget, sz = entSize(e) * 0.8;
    hoverRing.visible = true; hoverRing.position.set(e.pos.x, groundY(e.pos.x, e.pos.z) + 0.12, e.pos.z); hoverRing.scale.set(sz, sz, 1);
    hoverRing.material.color.set(e.kind === 'npc' ? 0xffe08a : 0xffa07a); hoverRing.material.opacity = 0.45 + Math.sin(t * 5) * 0.1;
  } else hoverRing.visible = false;
}

// ================= AUTO-WALK (quest destinations, cross-zone) =================
let AW = null;
const zoneLinks = (zk) => { const Z = D.ZONES[zk]; if (!Z) return []; return Z.kind === 'dungeon' ? [Z.exitTo] : (Z.portals || []).map((p) => p.to); };
function zoneRoute(a, b) {
  if (a === b) return [a];
  const prev = { [a]: null }, q = [a];
  while (q.length) { const z = q.shift(); for (const n of zoneLinks(z)) if (!(n in prev)) { prev[n] = z; if (n === b) { const r = [b]; let c = z; while (c) { r.unshift(c); c = prev[c]; } return r; } q.push(n); } }
  return null;
}
G.zoneRoute = zoneRoute;
const hops = (a, b) => { const r = zoneRoute(a, b); return r ? r.length - 1 : 99; };
function npcDest(id) {
  const zone = NPC_ZONE[id]; const n = [...D.ZONES[zone].npcs, ...(D.ZONES[zone].mercs || [])].find((x) => x.id === id);
  return { zone, x: n.x, z: n.z, npc: id, label: D.NPCS[id].name };
}
// nearest spawn area of any of `keys` (or any spawn in `onlyZone` for '*' bounties)
function mobDest(keys, onlyZone) {
  const cur = G.s.zone, plv = G.s.level, cands = [];
  for (const [zk, Z] of Object.entries(D.ZONES)) {
    if (onlyZone && zk !== onlyZone) continue;
    (Z.spawns || []).forEach(([k, a, b, n, x, z, r]) => { if (!keys || keys.includes(k)) cands.push({ zone: zk, x, z, r, k, lv: (a + b) / 2 }); });
    // elite / champion spawns only when the quest names them: "any monster" bounties picked the champion's empty spawn as their
    // hunting ground (closest level) and auto-quest idled there for good (QA 12-19, Thornwild Bounty at the Colossus spot)
    (Z.elites || []).forEach(([k, lv, x, z]) => { if (keys && keys.includes(k)) cands.push({ zone: zk, x, z, r: 6, k, lv }); });
    if (Z.kind === 'dungeon') Z.mobs.forEach(([k, a, b, room]) => { if (!keys || keys.includes(k)) { const [x, z, r] = Z.rooms[room]; cands.push({ zone: zk, x, z, r: r - 2.5, k, lv: (a + b) / 2, dung: true }); } });
  }
  if (!cands.length) return null;
  const px = G.p.pos.x, pz = G.p.pos.z;
  const sc = (c) => hops(cur, c.zone) * 10000 + (c.zone === cur ? Math.hypot(c.x - px, c.z - pz) : 0) + (onlyZone ? Math.abs(c.lv - plv) * 60 : 0) + (c.dung && !keys ? 5e4 : 0);
  const c = cands.sort((a, b) => sc(a) - sc(b))[0];
  return { zone: c.zone, x: c.x, z: c.z, stopR: Math.max(3, Math.min(8, c.r * 0.45)), label: `${onlyZone && !keys ? 'Hunting grounds' : D.MONSTERS[c.k].name} · ${D.ZONES[c.zone].name}` };
}
function bossDest(key) {
  for (const [zk, Z] of Object.entries(D.ZONES)) if (Z.boss?.key === key) { const [x, z, r] = Z.rooms[Z.boss.room]; return { zone: zk, x, z, stopR: r * 0.5, lvl: Z.boss.lvl, label: `${D.MONSTERS[key].name} · ${Z.name}` }; }
  // QA 12-19: expansion story/side bosses are field elites and world champions (Z.elites), not dungeon bosses: without this the
  // quest tracker had no destination for them and auto-quest skipped the main story (The Storm-Caller, The Colossus Wakes, ...)
  for (const [zk, Z] of Object.entries(D.ZONES)) { const el = Z.kind !== 'dungeon' && (Z.elites || []).find((x) => x[0] === key); if (el) return { zone: zk, x: el[2], z: el[3], stopR: 5, lvl: el[1], field: true, label: `${D.MONSTERS[key].name} · ${Z.name}` }; }
  return null;
}
// seconds until a field elite / world champion of `key` is up again (0 = up, or unknown: elites respawn with the zone)
function fieldBossWait(key, zone) {
  if (G.s.zone === zone) { const e = G.ents.find((x) => x.kind === 'mob' && x.key === key); return e && e.dead ? Math.max(0, (e.respawnAt || 0) - now()) : 0; }
  return D.MONSTERS[key]?.champion ? Math.max(0, (((G.s.bossTimers || {})['ch_' + key] || 0) - Date.now()) / 1000) : 0;
}
G.questDest = (id) => {
  const q = D.QUESTS[id]; if (!q || !G.s) return null;
  const a = G.s.quests.active[id];
  if (!a) return npcDest(q.giver);
  if (G.questReady(id)) { const d = npcDest(G.questTurnInNpc(id)); d.label = `Turn in: ${d.label}`; return d; }
  const i = q.obj.findIndex((o, k) => questObjProgress(id, k) < (o.n || 1));
  const o = q.obj[i < 0 ? 0 : i];
  if (o.t === 'talk') return npcDest(o.npc);
  if (o.t === 'goto' || o.t === 'mirror') return { zone: o.zone, x: o.x, z: o.z, stopR: Math.max(2, (o.r || 8) * 0.5), label: o.label || D.ZONES[o.zone].name };
  if (o.t === 'kill') return o.m === '*' ? mobDest(null, NPC_ZONE[q.giver]) : mobDest([o.m]);
  if (o.t === 'collect') return mobDest(o.from);
  if (o.t === 'boss') return bossDest(o.m);
  if (ENC_T.has(o.t)) { const sp = ENC?.mesh && ENC.id === id ? { x: ENC.mesh.position.x, z: ENC.mesh.position.z } : encSpot(o); return { zone: o.zone, x: sp.x, z: sp.z, stopR: 3, label: o.label || D.ZONES[o.zone].name }; }
  if (o.t === 'rival') return { zone: 'warfront', x: 0, z: -15, stopR: 10, label: 'Rivals · The Warfront' };
  return null;
};
// target level of the quest's current objective when it is >= hero + 3 (boss / monsters), else null
G.questDanger = (id) => {
  const q = D.QUESTS[id], a = G.s?.quests.active[id]; if (!q || !a || G.questReady(id)) return null;
  const i = q.obj.findIndex((o, k) => questObjProgress(id, k) < (o.n || 1)), o = q.obj[i]; if (!o) return null;
  let lvl = 0, name = '';
  if (o.t === 'boss') { const d = bossDest(o.m); if (d) { lvl = d.lvl; name = D.MONSTERS[o.m].name; } }
  else if (o.t === 'kill' || o.t === 'collect') { const k = o.t === 'kill' ? (o.m === '*' ? null : [o.m]) : o.from; const h = huntArea(k, o.m === '*' ? NPC_ZONE[q.giver] : null); if (h) { lvl = Math.round(h.lv); name = k ? D.MONSTERS[k[0]].name : 'monsters'; } }
  return lvl && lvl >= G.s.level + 3 ? { lvl, name, hero: G.s.level } : null;
};
// opts.force skips the danger warning; otherwise the first tap warns and a second tap within 8s goes anyway
G.autoWalkQuest = (id, opts = {}) => {
  const d = G.questDest(id);
  if (!d) { G.toast('No destination for this quest.'); return false; }
  const dg = G.questDanger(id);
  if (dg && !opts.force && !(G._goWarn?.id === id && now() - G._goWarn.t < 8)) {
    G._goWarn = { id, t: now() };
    G.toast(`⚠️ ${dg.name} is Lv ${dg.lvl} (you are Lv ${dg.hero}). Tap Go again to go anyway.`); return false;
  }
  G._goWarn = null;
  return G.autoWalkTo({ ...d, quest: id });
};
G.autoWalkTo = (dest) => {
  if (!G.p || G.p.dead || !dest) return false;
  const zone = dest.zone || G.s.zone;
  if (!D.ZONES[zone] || !zoneRoute(G.s.zone, zone)) { G.toast('No path there.'); return false; }
  const blocked = zoneRoute(G.s.zone, zone).slice(1).find((z) => !G.zoneReq(z).ok);
  if (blocked) { G.toast(`🔒 ${D.ZONES[blocked].name}: ${G.zoneReq(blocked).reason}`); return false; }
  AW = { dest: { ...dest, zone }, label: dest.label || D.ZONES[zone].name, gt: 0, chk: 0, cx: G.p.pos.x, cz: G.p.pos.z, detour: null, side: 1, waitZone: null };
  G.walkTo = null; G.queued = null; if (G.p.auto) G.p.auto = false;
  if (!dest.quiet) G.toast(`🧭 Auto-walking to <b>${AW.label}</b>`);
  G.onAutoWalk?.();
  return true;
};
G.cancelAutoWalk = () => { if (!AW) return; AW = null; G.onAutoWalk?.(); };
G.autoWalkState = () => ({ active: !!AW, label: AW ? AW.label : '', zone: AW?.dest.zone || null });
function finishAutoWalk(msg) { AW = null; if (msg) G.toast(msg); G.onAutoWalk?.(); }
function enterPortal(pt) {
  const Z = D.ZONES[pt.to];
  if (G.Z.kind === 'dungeon') G.travel(pt.to, G.Z.exitAt);
  else G.travel(pt.to, Z.kind === 'dungeon' ? null : undefined);
}
// dungeons: follow room/corridor centre line (rooms are chained 0-1-2-...)
function dungeonWaypoint(gx, gz) {
  const R = G.Z.rooms, p = G.p.pos;
  const roomAt = (x, z) => { let best = 0, bd = 1e9; R.forEach(([rx, rz, rr], i) => { const d = Math.hypot(x - rx, z - rz) - rr; if (d < bd) { bd = d; best = i; } }); return best; };
  const a = roomAt(p.x, p.z), b = roomAt(gx, gz);
  const inRoom = Math.hypot(p.x - R[a][0], p.z - R[a][1]) < R[a][2] - 1;
  if (!inRoom) { // in a corridor: follow it toward the goal's side
    let ci = 0, cd = 1e9;
    for (let i = 0; i + 1 < R.length; i++) { const d = distToSeg(p, { x: R[i][0], z: R[i][1] }, { x: R[i + 1][0], z: R[i + 1][1] }); if (d < cd) { cd = d; ci = i; } }
    const k = b > ci ? ci + 1 : ci;
    if (k === b) return { x: gx, z: gz };
    return { x: R[k][0], z: R[k][1] };
  }
  if (a === b) return { x: gx, z: gz };
  const n = a < b ? a + 1 : a - 1;
  const A = { x: R[a][0], z: R[a][1] }, B = { x: R[n][0], z: R[n][1] };
  const off = distToSeg(p, A, B);
  if (off > 1.6 && Math.hypot(p.x - A.x, p.z - A.z) > R[a][2] * 0.35) { // get onto the centre line first
    const dx = B.x - A.x, dz = B.z - A.z, l = dx * dx + dz * dz; let t = ((p.x - A.x) * dx + (p.z - A.z) * dz) / l; t = clamp(t + 0.15, 0, 1);
    return { x: A.x + dx * t, z: A.z + dz * t };
  }
  return B;
}
// steer around obstacle circles toward (gx,gz); returns direction unit vector
// quest auto-play: sidestep idle aggressive monsters near the path (lateral push away from their aggro circles)
function avoidAggro(dx, dz, gx, gz) {
  if (!AP || AP.mode !== 'quest' || !AW || G.Z.safe) return [dx, dz];
  const p = G.p.pos; let ax = 0, az = 0;
  for (const e of G.ents) {
    if (e.kind !== 'mob' || e.dead || e.target || e.returning || !isAggressive(e)) continue;
    const ox = e.pos.x - p.x, oz = e.pos.z - p.z, d = Math.hypot(ox, oz), R = Math.min(12, (e.st.aggro || 0) + 2.5);
    if (d > R + 4 || Math.hypot(e.pos.x - gx, e.pos.z - gz) < R) continue; // goal inside its circle: can't avoid
    const ahead = ox * dx + oz * dz; if (ahead < -2) continue;
    const lat = ox * dz - oz * dx; const sgn = lat > 0 ? -1 : 1; // push to the side away from it
    const w = Math.max(0, (R + 4 - d) / (R + 4)) * 1.6;
    ax += dz * sgn * w; az += -dx * sgn * w;
  }
  if (!ax && !az) return [dx, dz];
  const nx = dx + ax, nz = dz + az, L = Math.hypot(nx, nz) || 1; return [nx / L, nz / L];
}
function steerDir(gx, gz) {
  const [a, b] = steerDir0(gx, gz); return avoidAggro(a, b, gx, gz);
}
function steerDir0(gx, gz) {
  const p = G.p.pos; let dx = gx - p.x, dz = gz - p.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
  if (!world?.obstacles?.length) return [dx, dz];
  const rx = dz, rz = -dx; let block = null, bAlong = 1e9;
  for (const o of world.obstacles) {
    const ox = o.x - p.x, oz = o.z - p.z, along = ox * dx + oz * dz;
    if (along < -0.5 || along > Math.min(d, 8) + o.r) continue;
    const lat = ox * rx + oz * rz;
    if (Math.abs(lat) < o.r + 0.9 && along < bAlong) { bAlong = along; block = { o, lat }; }
  }
  if (!block) return [dx, dz];
  const { o, lat } = block; const side = Math.abs(lat) < 0.2 ? AW?.side || 1 : (lat > 0 ? -1 : 1);
  const tx = o.x + rx * side * (o.r + 1.6) - p.x, tz = o.z + rz * side * (o.r + 1.6) - p.z; const L = Math.hypot(tx, tz) || 1;
  return [tx / L, tz / L];
}
function updateAutoWalk(dt) {
  if (!AW || !G.p || G.p.dead || !world) return false;
  const p = G.p, dest = AW.dest;
  AW.gt = (AW.gt || 0) + dt; // game time (frames can be slow; stuck checks use game time)
  if (AW.waitZone) { if (G.s.zone === AW.waitZone) { AW.waitZone = null; AW.chk = AW.gt; AW.cx = p.pos.x; AW.cz = p.pos.z; } else { if (now() - AW.waitT > 15) finishAutoWalk(); return false; } }
  let gx, gz, arriveR, onArrive;
  if (dest.enterOnly && G.s.zone === dest.zone) { finishAutoWalk(dest.quiet ? null : `Arrived: ${AW.label}`); return false; }
  if (G.s.zone !== dest.zone) {
    const route = zoneRoute(G.s.zone, dest.zone); if (!route) { finishAutoWalk('No path there.'); return false; }
    const pt = world.portals.find((x) => x.to === route[1]); if (!pt) { finishAutoWalk('No portal found.'); return false; }
    gx = pt.pos.x; gz = pt.pos.z; arriveR = 2.2;
    onArrive = () => { AW.waitZone = route[1]; AW.waitT = now(); enterPortal(pt); };
  } else if (dest.npc) {
    const ent = G.ents.find((e) => e.kind === 'npc' && e.id === dest.npc);
    gx = ent ? ent.pos.x : dest.x; gz = ent ? ent.pos.z : dest.z; arriveR = 3;
    onArrive = () => { finishAutoWalk(); if (ent && !dest.noOpen) { G.selNpc = ent; openNpc(ent); } };
  } else {
    gx = dest.x; gz = dest.z; arriveR = dest.stopR || 2.5;
    onArrive = () => finishAutoWalk(dest.quiet ? null : `Arrived: ${AW.label}`);
  }
  const d = Math.hypot(gx - p.pos.x, gz - p.pos.z);
  if (d <= arriveR) { onArrive(); return false; }
  // clearance-aware path (whole zone grid; dungeons follow the corridor centre)
  const r = navMoveTo({ x: gx, z: gz }, dt, Math.max(0.3, arriveR - 0.2), { moving: !!dest.npc, key: AW });
  if (r === 'arrived') { if (d < arriveR + 3.5) onArrive(); else finishAutoWalk(dest.quiet ? null : `Arrived as close as possible: ${AW.label}`); return false; }
  if (r === 'fail') { AW.stuck = (AW.stuck || 0) + 1; if (AW.stuck >= 3) { finishAutoWalk('Auto-walk got stuck. Try walking a bit.'); return false; } } else if (r === 'moved') AW.stuck = 0;
  return r === 'moved';
}


// ================= NAVIGATION: clearance-aware grid A* + stuck recovery + learned heat =================
// One grid per loaded zone (cells 1m in the open, 0.5m in dungeons). blocked = not walkable or inside a collider (+hero radius).
// dist = distance to the nearest blocked cell (m). A* cost strongly penalises cells near walls/props, learned stuck spots,
// and (quest auto-play) idle aggressive monsters' aggro circles; learned good corridors are cheaper. Paths are string-pulled
// while keeping >= HERO_R + 0.5m clearance where the corridor allows it.
const HERO_R = 0.45, CLEAR_WANT = HERO_R + 0.5;
let NAV = null;
const NAVSTAT = {}; // per zone (this session): {events, recovered, unresolved, paths}
const navStat = (z) => (NAVSTAT[z] ||= { events: 0, recovered: 0, unresolved: 0, paths: 0, fails: 0 });
const navMem = (z) => { const m = ((G.store.nav ||= {})[z] ||= { h: {}, c: {}, at: Date.now() }); return m; };
const memKey = (x, z) => `${Math.round(x / 2)},${Math.round(z / 2)}`; // 2m learning cells
function decayNavMem(z) {
  const m = navMem(z), hrs = (Date.now() - (m.at || Date.now())) / 3.6e6; m.at = Date.now();
  if (hrs <= 0) return;
  const fh = Math.pow(0.5, hrs / 12), fc = Math.pow(0.5, hrs / 48);
  for (const k of Object.keys(m.h)) { m.h[k] *= fh; if (m.h[k] < 0.05) delete m.h[k]; }
  for (const k of Object.keys(m.c)) { m.c[k] *= fc; if (m.c[k] < 0.05) delete m.c[k]; }
}
function capMem(o, n) { const ks = Object.keys(o); if (ks.length <= n) return; ks.sort((a, b) => o[a] - o[b]).slice(0, ks.length - n).forEach((k) => delete o[k]); }
function buildNav() {
  const zk = G.s.zone, Z = G.Z, md = G.mapData(zk), b = md.bounds;
  const cs = Z.kind === 'dungeon' ? 0.5 : 1;
  const w = Math.ceil((b.maxX - b.minX) / cs) + 1, h = Math.ceil((b.maxZ - b.minZ) / cs) + 1;
  const blocked = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = b.minX + i * cs, z = b.minZ + j * cs; if (!world.walkable(x, z)) blocked[j * w + i] = 1; }
  // rasterise a shape inflated by the hero radius: circle {x,z,r} | box {x,z,w,d,rot} | poly {pts:[[x,z]|{x,z}...]}
  const mark = (minx, maxx, minz, maxz, inside) => {
    const i0 = Math.max(0, Math.floor((minx - b.minX) / cs)), i1 = Math.min(w - 1, Math.ceil((maxx - b.minX) / cs));
    const j0 = Math.max(0, Math.floor((minz - b.minZ) / cs)), j1 = Math.min(h - 1, Math.ceil((maxz - b.minZ) / cs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!blocked[j * w + i] && inside(b.minX + i * cs, b.minZ + j * cs)) blocked[j * w + i] = 1;
  };
  const shape = (o) => {
    if (!o) return;
    const t = o.type || (o.pts || o.points || o.poly ? 'poly' : o.w != null || o.hw != null ? 'box' : 'circle'); // (o.kind is a category like 'prop', not a shape)
    if (t === 'circle' || t === 'c') { const R = (o.r || 0) + HERO_R; mark(o.x - R, o.x + R, o.z - R, o.z + R, (x, z) => Math.hypot(x - o.x, z - o.z) < R); }
    else if (t === 'box' || t === 'rect') {
      const hw = (o.hw ?? o.w / 2) + HERO_R, hd = (o.hd ?? (o.d ?? o.h ?? o.w) / 2) + HERO_R, c = Math.cos(-(o.rot || 0)), sn = Math.sin(-(o.rot || 0)), R = Math.hypot(hw, hd);
      mark(o.x - R, o.x + R, o.z - R, o.z + R, (x, z) => { const dx = x - o.x, dz = z - o.z, lx = dx * c - dz * sn, lz = dx * sn + dz * c; return Math.abs(lx) < hw && Math.abs(lz) < hd; });
    } else {
      const P = (o.pts || o.points || o.poly || []).map((q) => (Array.isArray(q) ? q : [q.x, q.z])); if (P.length < 3) return;
      let a = 1e9, bb = -1e9, c = 1e9, d = -1e9; for (const [x, z] of P) { a = Math.min(a, x); bb = Math.max(bb, x); c = Math.min(c, z); d = Math.max(d, z); }
      mark(a - HERO_R, bb + HERO_R, c - HERO_R, d + HERO_R, (x, z) => {
        let inside = false, md = 1e9;
        for (let k = 0, l = P.length - 1; k < P.length; l = k++) {
          const [xi, zi] = P[k], [xj, zj] = P[l];
          if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
          md = Math.min(md, distToSeg({ x, z }, { x: xi, z: zi }, { x: xj, z: zj }));
        }
        return inside || md < HERO_R;
      });
    }
  };
  for (const o of world.obstacles) shape({ x: o.x, z: o.z, r: o.r, type: 'circle' });
  // environment artist's full collider list (props that aren't hard colliders, walls, water...) when available
  let extra = null; try { extra = typeof W.navObstacles === 'function' ? W.navObstacles(zk, world) : typeof world.navObstacles === 'function' ? world.navObstacles(zk) : null; } catch (e) { extra = null; }
  // world.js v0.9.4: navObstacles().circles are exactly world.obstacles (tryMove collision) and boxes/polylines are covered by them,
  // so only rasterise extra shapes when they are NOT the same list (another format / extra nav-only blockers)
  if (extra && !(extra.circles && extra.circles.length === world.obstacles.length)) {
    const list = Array.isArray(extra) ? extra : [...(extra.circles || []).map((o) => ({ ...o, type: 'circle' })), ...(extra.polys || extra.polygons || []).map((o) => (Array.isArray(o) ? { pts: o } : o)), ...(extra.shapes || [])];
    list.forEach(shape);
  }
  // chamfer distance transform (meters)
  const dist = new Float32Array(w * h), INF = 1e6, d1 = cs, d2 = cs * Math.SQRT2;
  for (let k = 0; k < w * h; k++) dist[k] = blocked[k] ? 0 : INF;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = j * w + i; if (!dist[k]) continue; let v = dist[k];
    if (i > 0) v = Math.min(v, dist[k - 1] + d1); if (j > 0) { v = Math.min(v, dist[k - w] + d1); if (i > 0) v = Math.min(v, dist[k - w - 1] + d2); if (i < w - 1) v = Math.min(v, dist[k - w + 1] + d2); } dist[k] = v; }
  for (let j = h - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--) { const k = j * w + i; if (!dist[k]) continue; let v = dist[k];
    if (i < w - 1) v = Math.min(v, dist[k + 1] + d1); if (j < h - 1) { v = Math.min(v, dist[k + w] + d1); if (i < w - 1) v = Math.min(v, dist[k + w + 1] + d2); if (i > 0) v = Math.min(v, dist[k + w - 1] + d2); } dist[k] = v; }
  NAV = { zone: zk, cs, w, h, minX: b.minX, minZ: b.minZ, blocked, dist, temp: new Map() };
  decayNavMem(zk);
}
G.buildNav = buildNav;
const cellOf = (x, z) => { const N = NAV; const i = Math.round((x - N.minX) / N.cs), j = Math.round((z - N.minZ) / N.cs); return i < 0 || j < 0 || i >= N.w || j >= N.h ? -1 : j * N.w + i; };
const cellXZ = (k) => [NAV.minX + (k % NAV.w) * NAV.cs, NAV.minZ + Math.floor(k / NAV.w) * NAV.cs];
G.clearanceAt = (x, z) => { if (!NAV || NAV.zone !== G.s?.zone) { if (!world || !G.s) return 9; buildNav(); } const k = cellOf(x, z); return k < 0 ? 0 : NAV.dist[k]; };
function nearestFree(k, maxR = 12) {
  const N = NAV; if (k >= 0 && !N.blocked[k] && N.dist[k] > HERO_R * 0.5) return k;
  if (k < 0) return -1;
  const ci = k % N.w, cj = Math.floor(k / N.w); let best = -1, bd = 1e9;
  for (let r = 1; r <= maxR / N.cs; r++) { for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue; const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= N.w || j >= N.h) continue; const kk = j * N.w + i; if (!N.blocked[kk]) { const d = Math.hypot(di, dj) - N.dist[kk] * 0.2; if (d < bd) { bd = d; best = kk; } } } if (best >= 0) return best; }
  return -1;
}
// binary heap
function heapPush(H, k, f) { H.push([f, k]); let i = H.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (H[p][0] <= H[i][0]) break; [H[p], H[i]] = [H[i], H[p]]; i = p; } }
function heapPop(H) { const top = H[0], last = H.pop(); if (H.length) { H[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < H.length && H[l][0] < H[m][0]) m = l; if (r < H.length && H[r][0] < H[m][0]) m = r; if (m === i) break; [H[m], H[i]] = [H[i], H[m]]; i = m; } } return top; }
function cellCost(k, aggro) {
  const N = NAV, d = N.dist[k];
  let c = 1 + (d < 2.5 ? (2.5 - d) * (2.5 - d) * 2.2 : 0); // hug the corridor centre
  const [x, z] = cellXZ(k), mk = memKey(x, z), m = navMem(N.zone);
  if (m.h[mk]) c += Math.min(12, m.h[mk] * 3); // learned stuck spot
  if (m.c[mk]) c *= 1 - Math.min(0.3, m.c[mk] * 0.08); // learned good corridor
  const t = N.temp.get(k); if (t) c += t;
  if (aggro) for (const a of aggro) if (Math.hypot(x - a.x, z - a.z) < a.r) c += 6;
  return c;
}
function findPath(sx, sz, gx, gz, aggro) {
  const N = NAV; if (!N) return null;
  const s = nearestFree(cellOf(sx, sz)), g = nearestFree(cellOf(gx, gz)); if (s < 0 || g < 0) return null;
  const w = N.w, gi = g % w, gj = Math.floor(g / w), cs = N.cs;
  const gs = new Map([[s, 0]]), from = new Map(), H = [], closed = new Set();
  heapPush(H, s, 0); let n = 0, found = false;
  const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
  while (H.length && n++ < 60000) {
    const [, k] = heapPop(H); if (k === g) { found = true; break; } if (closed.has(k)) continue; closed.add(k);
    const i = k % w, j = Math.floor(k / w), gk = gs.get(k);
    for (const [di, dj, dl] of DIRS) {
      const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= w || jj >= N.h) continue;
      const kk = jj * w + ii; if (N.blocked[kk] || closed.has(kk)) continue;
      if (di && dj && (N.blocked[j * w + ii] || N.blocked[jj * w + i])) continue; // no corner cutting
      const ng = gk + dl * cs * cellCost(kk, aggro);
      if (ng < (gs.get(kk) ?? Infinity)) { gs.set(kk, ng); from.set(kk, k); heapPush(H, kk, ng + Math.hypot(ii - gi, jj - gj) * cs); }
    }
  }
  if (!found) return null;
  const cells = [g]; let c = g; while (c !== s) { c = from.get(c); cells.push(c); } cells.reverse();
  const pts = cells.map(cellXZ);
  // string-pull keeping clearance
  const out = [pts[0]]; let a = 0;
  while (a < pts.length - 1) {
    let bIdx = a + 1;
    for (let t = pts.length - 1; t > a + 1; t--) if (lineClear(pts[a], pts[t])) { bIdx = t; break; }
    out.push(pts[bIdx]); a = bIdx;
  }
  const gc = cellOf(gx, gz), snapped = gc !== g; // goal inside a wall/prop: stop at the nearest free cell
  if (!snapped) out[out.length - 1] = [gx, gz];
  navStat(N.zone).paths++;
  const res = out.map(([x, z]) => ({ x, z })); res.snapped = snapped; return res;
}
function lineClear(p, q) {
  const N = NAV, L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.ceil(L / (N.cs * 0.5));
  const need = Math.min(CLEAR_WANT, N.dist[cellOf(p[0], p[1])] || 0, N.dist[cellOf(q[0], q[1])] || 0) - 0.01;
  for (let s = 1; s < n; s++) { const k = cellOf(p[0] + (q[0] - p[0]) * s / n, p[1] + (q[1] - p[1]) * s / n); if (k < 0 || N.blocked[k] || N.dist[k] < need) return false; }
  return true;
}
G.findPath = (x, z) => { if (!NAV || NAV.zone !== G.s.zone) buildNav(); return findPath(G.p.pos.x, G.p.pos.z, x, z); };
// Mover state for the hero's auto movement (one at a time).
const NM = { path: null, i: 0, goal: null, t: 0, gt: 0, chk: 0, cx: 0, cz: 0, fails: 0, rec: null, lastStuck: 0 };
function navReset() { NM.path = null; NM.goal = null; NM.fails = 0; NM.rec = null; if (NAV) NAV.temp.clear(); }
G.navReset = navReset;
function recordStuck(x, z, unresolved) {
  const zk = G.s.zone, m = navMem(zk), k = memKey(x, z);
  m.h[k] = (m.h[k] || 0) + (unresolved ? 2 : 1); capMem(m.h, 400);
  const st = navStat(zk); st.events++; if (unresolved) st.unresolved++;
  (G._navSent ||= new Set()); const tk = zk + ':' + k; if (!G._navSent.has(tk)) { G._navSent.add(tk); track('nav_stuck', { zone: zk, x: Math.round(x), z: Math.round(z), unresolved: !!unresolved }); }
}
function learnCorridor(path) { if (!path || !NAV) return; const m = navMem(NAV.zone); for (let i = 0; i + 1 < path.length; i++) { const a = path[i], b = path[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z); for (let s = 0; s <= L; s += 2) { const k = memKey(a.x + (b.x - a.x) * s / (L || 1), a.z + (b.z - a.z) * s / (L || 1)); m.c[k] = Math.min(3, (m.c[k] || 0) + 0.2); } } capMem(m.c, 1500); }
function aggroCircles() {
  if (!AP || AP.mode !== 'quest' || G.Z.safe) return null;
  const out = []; for (const e of G.ents) if (e.kind === 'mob' && !e.dead && !e.target && !e.returning && isAggressive(e) && dist2(e.pos, G.p.pos) < 60) out.push({ x: e.pos.x, z: e.pos.z, r: Math.min(12, (e.st.aggro || 0) + 2) });
  return out;
}
// Move the hero toward g along a clearance-aware path. Returns 'moved' | 'arrived' | 'blocked' | 'fail'.
function navMoveTo(g, dt, stopR = 0.6, opts = {}) {
  const p = G.p, P = p.pos;
  if (!NAV || NAV.zone !== G.s.zone) buildNav();
  NM.gt += dt;
  const dg = Math.hypot(g.x - P.x, g.z - P.z);
  if (dg <= stopR) { if (NM.path && NM.goal && NM.fails === 0) learnCorridor(NM.path); NM.path = null; NM.fails = 0; return 'arrived'; }
  const goalMoved = !NM.goal || Math.hypot(g.x - NM.goal.x, g.z - NM.goal.z) > Math.max(1.5, dg * 0.25);
  // failures count per goal identity (a moving monster keeps its count); without a key a new goal position resets it
  if (opts.key !== undefined ? opts.key !== NM.key : goalMoved) { NM.key = opts.key; NM.fails = 0; NM.rec = null; NM.chk = NM.gt; NM.cx = P.x; NM.cz = P.z; }
  if (!NM.path || goalMoved || (opts.moving && NM.gt - NM.t > 1.5)) {
    if (NM.path && NM.path.length > 1 && NM.fails === 0 && NM.i >= 1) learnCorridor(NM.path.slice(0, NM.i + 1)); // walked fine: remember it
    const path = findPath(P.x, P.z, g.x, g.z, aggroCircles());
    NM.path = path || [{ x: g.x, z: g.z }]; NM.i = NM.path.length > 1 ? 1 : 0; NM.goal = { x: g.x, z: g.z }; NM.t = NM.gt;
  }
  // unreachable goal (inside a collider): arriving at the closest free spot counts as arriving
  if (NM.path.snapped) { const e = NM.path[NM.path.length - 1]; if (Math.hypot(e.x - P.x, e.z - P.z) <= Math.max(0.6, NAV.cs)) { NM.path = null; return 'arrived'; } }
  // waypoint advance
  while (NM.i < NM.path.length - 1 && Math.hypot(NM.path[NM.i].x - P.x, NM.path[NM.i].z - P.z) < Math.max(0.6, NAV.cs)) NM.i++;
  let wp = NM.path[NM.i];
  let ux = wp.x - P.x, uz = wp.z - P.z; let L = Math.hypot(ux, uz) || 1; ux /= L; uz /= L;
  if (NM.rec && NM.gt < NM.rec.until) { ux = NM.rec.x; uz = NM.rec.z; } else if (NM.rec) { NM.rec = null; NM.path = null; } // recovery move done: re-path
  const spd = G.st.move * (G.mount ? G.mount.spd || 1.65 : 1), step = Math.min(spd * dt, L + 0.01, dg);
  let moved = tryMove(ux * step, uz * step);
  if (moved) p.yaw = Math.atan2(ux, uz); // never spin in place: only face where we actually move
  // stuck detection: < 0.3m progress over 1.5s while trying to move
  if (NM.gt - NM.chk >= 1.5) {
    const prog = Math.hypot(P.x - NM.cx, P.z - NM.cz);
    if (prog < 0.3 && step > 0.01) {
      NM.fails++;
      recordStuck(P.x, P.z, NM.fails >= 3);
      // mark cells just ahead as costly for this zone session and try a recovery move: left, right, back
      for (let s = 0.5; s <= 2.5; s += 0.5) { const k = cellOf(P.x + ux * s, P.z + uz * s); if (k >= 0) NAV.temp.set(k, (NAV.temp.get(k) || 0) + 25); }
      const side = [[uz, -ux], [-uz, ux], [-ux, -uz]][(NM.fails - 1) % 3];
      NM.rec = { x: side[0], z: side[1], until: NM.gt + 0.6 }; NM.path = null;
      if (NM.fails >= 3) { navStat(G.s.zone).fails++; NM.fails = 0; NM.rec = null; NM.chk = NM.gt; NM.cx = P.x; NM.cz = P.z; return 'fail'; }
    } else if (NM.fails > 0 && prog >= 0.3) { navStat(G.s.zone).recovered++; NM.fails = 0; }
    NM.chk = NM.gt; NM.cx = P.x; NM.cz = P.z;
  }
  return moved ? 'moved' : 'blocked';
}
G.navMoveTo = navMoveTo;
MECH.init({ walkable: (x, z) => world.walkable(x, z), clearance: (x, z) => G.clearanceAt(x, z), nav: (g, dt) => navMoveTo(g, dt, 0.3, { key: 'mech' }), knob: (k, d) => knobOr(k, d), potCount: (k) => potCount(k) });
G.mech = MECH; // tests / debug
// approach a monster from its open side (not from behind a wall/prop)
function approachPoint(t, range) {
  if (!NAV) return t.pos;
  const P = G.p.pos; if (G.clearanceAt(t.pos.x, t.pos.z) > 2.2) return t.pos;
  let best = null, bs = -1e9;
  for (let a = 0; a < 12; a++) { const ang = a / 12 * Math.PI * 2, x = t.pos.x + Math.cos(ang) * range * 0.8, z = t.pos.z + Math.sin(ang) * range * 0.8; const c = G.clearanceAt(x, z); if (c < HERO_R) continue; const sc = Math.min(c, 3) * 3 - Math.hypot(x - P.x, z - P.z) * 0.15; if (sc > bs) { bs = sc; best = { x, z }; } }
  return best || t.pos;
}
G.navDebug = (zone = G.s?.zone) => {
  const N = NAV && NAV.zone === zone ? NAV : null, m = G.store.nav?.[zone] || { h: {}, c: {} };
  let blocked = 0; if (N) for (let k = 0; k < N.blocked.length; k++) blocked += N.blocked[k];
  return { zone, built: !!N, cell: N?.cs, w: N?.w, h: N?.h, blockedPct: N ? Math.round(blocked / N.blocked.length * 1000) / 10 : null,
    stats: { ...navStat(zone) }, heat: Object.keys(m.h).length, corridors: Object.keys(m.c).length, path: NM.path ? NM.path.map((q) => [+q.x.toFixed(1), +q.z.toFixed(1)]) : null };
};

// ================= CAMERA occlusion: owned by world.js (environment artist) =================
// world.updateOccluders(camPos, heroPos) fades props between the camera and the hero; called once per frame if it exists.
function updateOccluders() {
  const f = world?.updateOccluders || W.updateOccluders;
  if (typeof f === 'function' && G.p) { try { f.call(world, camera.position, G.p.pos); } catch (e) { if (!G._ocErr) { G._ocErr = 1; console.warn('updateOccluders', e); } } }
}

// ================= AUTO-PLAY (auto-hunt around an anchor) =================
let AP = null;
Object.defineProperty(G, 'autoPlay', { get: () => !!AP, configurable: true });
G._apState = () => AP; // tests
G.autoPlayState = () => ({ active: !!AP, mode: AP?.mode || null, step: AP ? (AP.mode === 'quest' ? AP.step || 'Thinking…' : G.target ? `Fighting ${G.target.name}` : AP.hstep || 'Hunting') : '', elite: AP?.elite && !AP.elite.dead ? AP.elite.name : null, quest: AP?.quest || '', anchor: AP ? { ...AP.anchor } : null, radius: AP?.radius || G.settings.autoRadius, retreating: !!AP?.retreat });
Object.defineProperty(G, 'autoPlayMode', { get: () => AP?.mode || null, configurable: true });
const potCount = (pre) => [1, 2, 3, 4].reduce((n, t) => n + (D.CONSUMABLES[pre + t].lvl <= G.s.level ? G.count('cons', pre + t) : 0), 0);
function stopAutoPlay(reason, msg) {
  if (G.raid?.BOT?.apOwned) { G.raid.BOT.on = false; G.raid.BOT.apOwned = false; G.input.jx = G.input.jy = 0; }
  if (G.colo?.BOT?.apOwned) { G.colo.BOT.on = false; G.colo.BOT.apOwned = false; G.input.jx = G.input.jy = 0; } // COLO HOOK
  if (!AP) return;
  const AP0 = AP; AP = null; G.p && (G.p.auto = false); if (AP0.mode === 'quest') G.cancelAutoWalk();
  G.toast(msg || 'Auto-play off');
  track('autoplay', { on: false, mode: AP0?.mode, reason: reason || 'manual', zone: G.s?.zone, lvl: G.s?.level });
  G.onAutoPlay?.();
}
G.stopAutoPlay = stopAutoPlay;
G._apDebug = () => AP; // tests/debug
G.toggleAutoPlay = (on, mode = G.settings.autoMode || 'quest') => {
  if (on == null) on = !AP;
  if (!on) { stopAutoPlay('toggle'); return false; }
  if (G.mirror) { G.toast('The Mirror must be faced by your own hand'); return false; }
  if (AP && AP.mode === mode) return true;
  if (AP) stopAutoPlay('switch', ' ');
  const p = G.p; if (!p || p.dead || !G.s) return false;
  // inside a dungeon, AUTO hunts the dungeon unless a quest objective is right here (boss / dungeon monsters);
  // asking for quest mode again within 10 s means "really follow the quest log" (may leave the dungeon)
  if (mode === 'quest' && G.Z.kind === 'dungeon') {
    const local = Object.keys(G.s.quests.active).some((id) => { if (!Q[id] || G.questReady(id)) return false; const t = objTask(id); return t && !t.skip && t.zone === G.s.zone; });
    const again = G._dqAsk && now() - G._dqAsk < 10;
    if (!local && !again) { G._dqAsk = now(); mode = 'hunt'; G._dqToast = `Hunting in ${G.Z.name} <span style="font-size:13px;color:#cdb">(choose Do quests again to follow your quest log)</span>`; }
    else G._dqAsk = 0;
  }
  if (mode === 'quest') {
    if (G.Z.pvp) { G.toast('Auto-play is not allowed in PvP zones.'); return false; }
    G.cancelAutoWalk(); G.walkTo = null; G.queued = null;
    AP = { mode: 'quest', anchor: { x: p.pos.x, z: p.pos.z }, zone: G.s.zone, think: 0, gt: 0, qt: 0, retreat: false, home: false, fightOnly: true, step: 'Planning…' };
    G.toast('Auto-quest on: following the questline');
    track('autoplay', { on: true, mode: 'quest', zone: G.s.zone, lvl: G.s.level });
    G.onAutoPlay?.();
    return true;
  }
  if (G.Z.safe) { G.toast('Auto-play works in hunting grounds, not in town.'); return false; }
  if (G.Z.pvp) { G.toast('Auto-play is not allowed in PvP zones.'); return false; }
  G.cancelAutoWalk(); G.walkTo = null; G.queued = null;
  const dung = G.Z.kind === 'dungeon';
  AP = { mode: 'hunt', anchor: { x: p.pos.x, z: p.pos.z }, zone: G.s.zone, think: 0, gt: 0, retreat: false, home: false, dungeon: dung, radius: dung ? 1e9 : undefined };
  G.toast(G._dqToast || (dung ? `Auto-play on <span style="font-size:13px;color:#cdb">(hunting all of ${G.Z.name})</span>` : `Auto-play on <span style="font-size:13px;color:#cdb">(hunting within ${G.settings.autoRadius}m)</span>`)); G._dqToast = null;
  track('autoplay', { on: true, mode: 'hunt', zone: G.s.zone, lvl: G.s.level });
  G.onAutoPlay?.();
  return true;
};
function questMobKeys() {
  const keys = new Set();
  for (const [id, a] of Object.entries(G.s.quests.active)) Q[id]?.obj.forEach((o, i) => {
    if (questObjProgress(id, i) >= (o.n || 1)) return;
    if (o.t === 'kill') keys.add(o.m === '*' ? (NPC_ZONE[Q[id].giver] === G.s.zone ? '*' : null) : o.m);
    if (o.t === 'collect') o.from.forEach((k) => keys.add(k));
  });
  return keys;
}
// dungeon room index (rooms are chained 0-1-2-...), used to rank targets by path order rather than straight-line distance
function roomOf(x, z) { const R = G.Z.rooms; if (!R) return 0; let b = 0, bd = 1e9; R.forEach(([rx, rz, rr], i) => { const d = Math.hypot(x - rx, z - rz) - rr; if (d < bd) { bd = d; b = i; } }); return b; }
function apPickTarget(filler) { // filler (owner 12-19): quest hunt area has no objective monster up: take the area's normal monsters meanwhile
  const p = G.p, A = AP.anchor, R = AP.radius || G.settings.autoRadius, lv = G.s.level, qk = questMobKeys(), F = AP.focus;
  const eb = G.ents.find((x) => x.boss && !x.dead && x.target === 'player' && x.kind === 'mob'), addsF = !!eb && eb.hp > eb.maxHp * 0.15 && MECH.addsFirst(eb); // learned: this boss's adds hurt, kill them first
  let best = null, bs = 1e9;
  for (const e of G.ents) {
    const encM = AP.enc && e.enc; // quest encounter monster (marching ones are flagged returning)
    if (e.kind !== 'mob' || e.dead || (!e.mesh.visible && !AP.dungeon) || (e.returning && !encM)) continue;
    if (AP.leash && Math.hypot(e.pos.x - A.x, e.pos.z - A.z) > AP.leash) continue; // survival ring: don't chase out of it
    if (AP.black?.get(e) > AP.gt) continue; // unreachable recently
    const attacking = e.target === 'player';
    if (AP.mode === 'quest') { // quest-first: objective monsters, or attackers that won't let go
      const obj = !F || F.has(e.key) || encM;
      if (attacking ? !(AP.fightBack || (!AP.fightOnly && dist2(e.pos, p.pos) < 4) || (!AP.fightOnly && obj)) : (AP.fightOnly || (!obj && !filler))) continue;
    }
    if (!attacking) {
      if (AP.fightOnly) continue;
      if ((e.boss || e.def.elite || e.def.champion) && MECH.restBeforePull()) { AP.hstep = 'Resting before the pull'; continue; } // don't pull a boss at low HP/MP
      const focus = (F && F.has(e.key)) || encM;
      // owner (12-12): dungeon hunting also takes on the dungeon boss (still last: after the trash, see the score below) unless it's > 5 levels above
      // only when the hero is close in level (≤ 2 above) and carries some HP potions, so auto-play doesn't feed itself to the boss
      const dBoss = AP.dungeon && e.boss && AP.mode === 'hunt' && e.lvl <= lv + 2 && potCount('hp') >= 3;
      if (!focus && !dBoss && (e.boss || e.def.elite || e.lvl > lv + 3)) continue;
      if (focus && e.lvl > lv + 5 && !e.boss) continue;
      if (Math.hypot(e.pos.x - A.x, e.pos.z - A.z) > R) continue;
    } else if (dist2(e.pos, p.pos) > Math.max(R, 15) ** 2) continue; // attackers: fight back within the radius (min 15 m) — was squared distance vs R, i.e. ~5 m
    const sc = dist2(e.pos, p.pos) + Math.max(0, 2 - G.clearanceAt(e.pos.x, e.pos.z)) * 8 /* monsters hugging walls/props last */
      + (AP.dungeon ? Math.abs(roomOf(e.pos.x, e.pos.z) - roomOf(p.pos.x, p.pos.z)) * 25 : 0) /* dungeons: same room first, then the next rooms */
      + (AP.dungeon && e.boss && !attacking && !F?.has(e.key) ? 1e6 : 0) - (attacking ? 1000 : 0) - (F?.has(e.key) || encM ? 500 : 0) - (qk.has(e.key) || qk.has('*') ? 12 : 0) - (addsF && attacking && e.summoned ? 800 : 0);
    if (sc < bs) { bs = sc; best = e; }
  }
  return best;
}
function apUseSkills(t) {
  if (!G.settings.autoSkills || G.gcd > now()) return;
  const p = G.p, hpF = p.hp / p.maxHp, mpF = p.mp / p.maxMp;
  const attackers = G.ents.filter((e) => hostile(e) && e.target === 'player').length;
  for (let i = 0; i < (G.skills?.length || 0); i++) { // all 10 hotbar slots + the set skill
    const sk = G.skills?.[i];
    if (!sk || sk.empty || sk.locked || sk.passive || !sk.id) continue;
    if ((G.cds[sk.id] || 0) > now() || p.mp < sk.mp) continue;
    if (sk.wreq && (G.st.wtype !== sk.wreq || (sk.wreq === 'sword_shield' && !G.st.shield))) continue;
    if (MECH.holdAoe(sk, t)) continue; // multi-tick ground skills: not while dodging / while the target is still walking in
    let use = false;
    switch (sk.kind) {
      case 'buff': use = !!t && !G.buffs.some((b) => b.id === sk.id); break;
      case 'bless': use = !!(G.companions?.blessMissing ? G.companions.blessMissing(sk.bless) : !(G.s.blessings?.[sk.bless]?.until > Date.now() + 60000)); break;
      case 'heal': use = hpF < 0.6; break;
      case 'shield': use = hpF < 0.7 && !G.buffs.some((b) => b.shield > 0); break;
      case 'mana': use = mpF < 0.3; break;
      case 'taunt': use = attackers >= 2; break;
      case 'dash': use = false; break;
      case 'aoeSelf': use = !!t && dist2(p.pos, t.pos) <= (sk.radius || 4); break;
      default: use = !!t && dist2(p.pos, t.pos) <= (sk.range || 3); // single, cone, aoeTarget, line, chain
    }
    if (use) { G.castSkill(i); if (G.cds[sk.id] > now()) return; }
  }
}
// Called every frame while auto-play is on (no manual input, no auto-walk). Returns true if it moved the hero itself.
function updateAutoPlay(dt) {
  const p = G.p, st = G.st;
  const quest = AP.mode === 'quest';
  if (p.dead) { if (G.raid?.BOT?.apOwned) G.raid.BOT.on = false; if (G.colo?.BOT?.apOwned) G.colo.BOT.on = false; if (!quest) stopAutoPlay('death'); return false; }
  // COLO HOOK: during a Sunken Colosseum run the gauntlet autopilot takes over (dodges, golden circles, kill order)
  const CS = G.s.zone === 'colosseum' && G.colo?.state?.();
  if (CS && CS.active) { const B = G.colo.BOT; if (!B.on) { B.on = true; B.apOwned = true; B.autoRespawn = false; B.dodge = 1; B.react = 0.15; B.potPct = Math.max(0.35, (G.settings.autoHpPct || 40) / 100); G.toast('Auto-play: arena tactics on (dodge, golden circles, kill order)'); } return false; }
  else if (G.colo?.BOT?.apOwned) { G.colo.BOT.on = false; G.colo.BOT.apOwned = false; G.input.jx = G.input.jy = 0; }
  // RAID: in the caldera with Vyrnax awake, auto-play hands control to the raid autopilot, which knows the fight:
  // dodges telegraphs and lava, soaks the Heart of Embers, breaks the pylons while he's in the sky, kills adds, back on him when he lands.
  const RS = G.s.zone === 'caldera' && G.raid?.state?.();
  if (RS && RS.up) {
    const B = G.raid.BOT; if (!B.on) { B.on = true; B.apOwned = true; B.autoRespawn = false; B.dodge = 1; B.react = 0.15; B.potPct = Math.max(0.35, (G.settings.autoHpPct || 40) / 100); G.toast('Auto-play: raid tactics on (pylons in the sky phase, dodge, soak)'); }
    return false; // the autopilot steers (joystick) and picks targets; the normal chase/attack code below closes the distance
  } else if (G.raid?.BOT?.apOwned) { G.raid.BOT.on = false; G.raid.BOT.apOwned = false; G.input.jx = G.input.jy = 0; }
  if (quest) { if (G.Z.pvp) { stopAutoPlay('pvp'); return false; } if (G.Z.safe) return false; }
  else if (AP.sellTrip) return huntSellTrip();
  else if (G.s.zone !== AP.zone || G.Z.safe || G.Z.pvp) { stopAutoPlay('zone'); return false; }
  if (!quest && AP.dungeon) { // dungeons: never walk out to sell; with a full bag keep hunting (XP) and say so once
    if (G.freeSlots() === 0 && !AP.fullWarned) { AP.fullWarned = true; G.toast('Bag full: still hunting, but loot is left behind.'); }
  } else if (!quest && needSell()) { // bag (nearly) full: walk to the nearest merchant, sell, come back
    const npc = nearestVendorNpc(); AP.sellTrip = { npc, phase: 'go' }; G.target = null; p.auto = false;
    G.toast('Bag nearly full: going to sell'); G.autoWalkTo({ ...npcPos(npc), npc, noOpen: true, quiet: true }); return false;
  }
  if (G.freeSlots() === 0 && !(quest && needSell()) && !(!quest && AP.dungeon)) { stopAutoPlay('bagfull', 'Auto-play stopped: your bag is full.'); return false; }
  AP.gt += dt;
  // potions
  const hpPct = p.hp / p.maxHp * 100;
  if (hpPct < G.settings.autoHpPct + MECH.potBump(G.target) && G.potCd <= now() && potCount('hp') > 0) G.usePot('h');
  if (p.mp / p.maxMp < 0.25 && G.potCd <= now() && potCount('mp') > 0) G.usePot('m');
  if (quest && hpPct < 30 && potCount('hp') === 0 && canRestock()) AP.needRestock = true;
  if (!AP.retreat && hpPct < 30 && potCount('hp') === 0 && !(quest && canRestock())) { AP.retreat = true; G.target = null; p.auto = false; G.toast('Out of healing potions! Retreating…'); }
  if (AP.retreat) { // back to where auto-play was started (not toward an elite)
    const R0 = AP.start || AP.anchor;
    if (Math.hypot(p.pos.x - R0.x, p.pos.z - R0.z) < 2.5) { stopAutoPlay('nopots', 'Auto-play stopped: out of healing potions.'); return false; }
    const dm = MECH.tick(dt, null, { walkOnly: true }); if (dm) return dm === 'moved' ? true : 'hold';
    return apMoveTo(R0, dt);
  }
  if (!quest && !AP.dungeon && G.settings.autoElite !== false && !(G.settings.autoRadius <= 1)) eliteRoam(dt); // owner (12-20): 1 m radius = stay put
  const A = AP.anchor, dA = Math.hypot(p.pos.x - A.x, p.pos.z - A.z);
  // target
  AP.think -= dt;
  let t = G.target && hostile(G.target) && G.target.kind === 'mob' ? G.target : null;
  if (quest && t && t !== AP.pick) t = null; // quest-first: only targets the picker chose
  if (t && !AP.dungeon && t.target !== 'player' && Math.hypot(t.pos.x - A.x, t.pos.z - A.z) > G.settings.autoRadius + 8) t = null; // don't chase out of the area
  if (t && AP.leash && Math.hypot(t.pos.x - A.x, t.pos.z - A.z) > AP.leash) t = null; // survival ring
  if (!t || AP.think <= 0) {
    AP.think = 0.4; let n = apPickTarget(), fill = false;
    // owner (12-19): waiting in a quest area for objective monsters to respawn: keep hunting the area's other monsters instead of standing idle
    if (!n && quest && !AP.fightOnly && !AP.enc && AP.huntKey && G.settings.autoQuestFill !== false) { n = apPickTarget(true); fill = !!n; }
    const addsSwap = n && t && n.summoned && t.boss && n.target === 'player' && MECH.addsFirst(t);
    if (quest) { if (!n || !t || (n.target === 'player' && t.target !== 'player') || (AP.pickFill && !fill) || addsSwap) { t = n; AP.pickFill = fill; } }
    else if (!t || (n && n.target === 'player' && t.target !== 'player') || addsSwap) t = n;
    AP.pick = t;
  }
  if (t) { G.target = t; G.selNpc = null; p.auto = true; AP.home = false; apUseSkills(t); const dm = MECH.tick(dt, t); return dm === 'moved' ? true : dm === 'hold' ? 'hold' : false; }
  G.target = null; p.auto = false;
  apUseSkills(null); // buffs/heals while idle
  { const dm = MECH.tick(dt, null); if (dm) return dm === 'moved' ? true : 'hold'; }
  if (AP.fightOnly || AP.dungeon) return false; // dungeons: wait where we are for the next pack / respawn
  if (dA > 4 || AP.home) { AP.home = dA > 1.5; return AP.home ? apMoveTo(A, dt) : false; }
  return false;
}
// Field auto-hunt, elite-first (G.settings.autoElite, default on): go to the nearest live elite the hero can take (<= Lv+3),
// kill it and its pack (anything within 12 m of it / attacking), then the next elite elsewhere in the zone. With no elite alive,
// hunt normal monsters while moving between the zone's camps (new camp after 6 kills or 90 s) until an elite respawns.
function eliteRoam(dt) {
  const lv = G.s.level, p = G.p;
  AP.start ||= { ...AP.anchor };
  const E = AP.elite;
  if (E && E.dead) { // elite down: finish its pack, then move on
    AP.packT ||= AP.gt;
    const left = G.ents.some((e) => e.kind === 'mob' && !e.dead && !e.returning && e.lvl <= lv + 3 && (e.target === 'player' || Math.hypot(e.pos.x - AP.anchor.x, e.pos.z - AP.anchor.z) < 12));
    if (left && AP.gt - AP.packT < 25) return;
    AP.lastArea = { ...AP.anchor }; AP.elite = null; AP.packT = 0; AP.ert = 0; AP.eliteKills = (AP.eliteKills || 0) + 1;
  }
  AP.ert = (AP.ert || 0) - dt; // re-evaluated every 2 s
  if (AP.ert > 0 && (!E || !E.dead)) return; AP.ert = 2;
  if (G.target && G.target.target === 'player' && !G.target.def?.elite && !G.target.def?.champion) return; // finish the current fight first
  // owner (12-19): priority Champions -> Elites -> normal monsters. Champions (meant for groups) only when the hero is at or above
  // their level (+ knob autoChampLv) with HP potions; given up for 10 min when the potions run out and HP drops under 25%.
  const champLv = lv + Math.round(knobOr('autoChampLv', 1)), pots = potCount('hp');
  if (E && E.def?.champion && !E.dead && p.hp < p.maxHp * 0.25 && potCount('hp') === 0) { (AP.black ||= new Map()).set(E, AP.gt + 600); AP.elite = null; G.target = null; G.toast(`Backing off <b>${E.name}</b>: out of potions`); }
  const tier = (e) => (e.def.champion ? 0 : 1);
  const cands = G.ents.filter((e) => e.kind === 'mob' && !e.dead && !e.boss && !(AP.black?.get(e) > AP.gt)
    && (e.def?.champion ? G.settings.autoChamp !== false && e.lvl <= champLv && pots >= 3 : e.def?.elite && e.lvl <= lv + 3));
  const best = cands.sort((a, b) => tier(a) - tier(b) || dist2(a.pos, p.pos) - dist2(b.pos, p.pos))[0];
  if (best) {
    if (AP.elite !== best) { AP.elite = best; AP.anchor = { x: best.pos.x, z: best.pos.z }; G.toast(`⚔️ Hunting ${best.def.champion ? 'champion' : 'elite'}: <b>${best.name}</b>`); }
    else if (!best.returning && best.target !== 'player') AP.anchor = { x: best.pos.x, z: best.pos.z };
    AP.radius = best.def.champion ? 16 : 12; AP.focus = new Set([best.key]); AP.roam = null; AP.hstep = `Hunting ${best.name}`; return;
  }
  // no elite alive: roam between camps that suit the hero's level
  AP.focus = null; AP.radius = G.settings.autoRadius;
  const R = AP.roam;
  if (!R || AP.gt - R.t > 90 || G.s.kills - R.k0 >= 6) {
    const all = (G.Z.spawns || []).filter((sp) => sp[1] <= lv + 2), fit = all.filter((sp) => sp[2] >= lv - 6);
    const camps = (fit.length ? fit : all).map((sp) => ({ x: sp[4], z: sp[5] })).filter((c) => !R || Math.hypot(c.x - R.x, c.z - R.z) > 20); // over-levelled: any camp
    const c = camps.sort((a, b) => Math.hypot(a.x - p.pos.x, a.z - p.pos.z) - Math.hypot(b.x - p.pos.x, b.z - p.pos.z))[0] || (R ? { x: R.x, z: R.z } : { ...AP.start });
    AP.roam = { x: c.x, z: c.z, t: AP.gt, k0: G.s.kills }; AP.anchor = { x: c.x, z: c.z }; AP.home = true;
  }
  AP.hstep = 'Roaming (no champion or elite up)';
}
function huntSellTrip() {
  const T = AP.sellTrip, p = G.p;
  if (AW) return false; // walking (tick runs the auto-walk)
  if (T.phase === 'go') {
    const ent = G.ents.find((e) => e.kind === 'npc' && e.id === T.npc);
    if (!ent || dist2(ent.pos, p.pos) > 5) { G.autoWalkTo({ ...npcPos(T.npc), npc: T.npc, noOpen: true, quiet: true }); return false; }
    sellJunk(); T.phase = 'back';
    G.autoWalkTo({ zone: AP.zone, x: AP.anchor.x, z: AP.anchor.z, stopR: 2, quiet: true }); return false;
  }
  if (G.s.zone === AP.zone && Math.hypot(p.pos.x - AP.anchor.x, p.pos.z - AP.anchor.z) < 4) { AP.sellTrip = null; return false; }
  G.autoWalkTo({ zone: AP.zone, x: AP.anchor.x, z: AP.anchor.z, stopR: 2, quiet: true }); return false;
}
function apMoveTo(g, dt) {
  const r = navMoveTo(g, dt, 0.5, { key: g });
  return r === 'moved';
}
// hunt: a target we could not reach is skipped for 30s
function blacklist(e) { if (!AP) return; (AP.black ||= new Map()).set(e, AP.gt + 30); if (G.target === e) { G.target = null; G.p.auto = false; } AP.pick = null; }



// ================= INVENTORY: locks, upgrade check, bulk sell =================
const findItem = (uidv) => [...G.s.bag, ...Object.values(G.s.equip), ...(G.s.storage || [])].find((x) => x && x.uid === uidv) || null;
G.findItem = findItem;
G.toggleLock = (uidv) => { const it = findItem(uidv); if (!it) return null; it.locked = !it.locked; G.saveNow(); UI.bagChanged?.(); return it.locked; };
// {slot, delta, better, vs, score, vsScore, usable, levelOk, upgradeAt, relevant}
G.upgradeScore = (it) => {
  const s = G.s; if (!s || !it || it.type !== 'gear') return null;
  const usable = classOk(it, s.cls);
  let slot = it.slot;
  if (slot === 'ring') { const a = s.equip.ring1, b = s.equip.ring2; slot = !a ? 'ring1' : !b ? 'ring2' : classItemScore(a, s.cls, s.focus) <= classItemScore(b, s.cls, s.focus) ? 'ring1' : 'ring2'; }
  const vs = s.equip[slot] || null;
  // two-handers replace weapon + shield; a shield can't be used next to the current two-hander
  // owner (12-18): enhancement no longer transfers, so compare the items as they are (with their own +level and gains)
  const vsc = classItemScore(vs, s.cls, s.focus) + (slot === 'weapon' && isTwoHanded(it) && s.equip.offhand ? classItemScore(s.equip.offhand, s.cls, s.focus) : 0);
  const blocked2h = slot === 'offhand' && isTwoHanded(s.equip.weapon);
  const carry = 0;
  const sc = classItemScore(it, s.cls, s.focus) - (blocked2h ? classItemScore(s.equip.weapon, s.cls, s.focus) : 0), delta = Math.round((sc - vsc) * 10) / 10;
  const levelOk = it.lvl <= s.level;
  const relevant = usable && (!isAcc(it.slot) || statFit(it, s.cls) >= 0.5);
  // weapon types: switching type (mace <-> hammer, bow <-> crossbow, ...) needs a clear win (gt_wtSwitch, 10%) so auto-equip doesn't flip-flop
  const typeSwitch = slot === 'weapon' && !!vs && usable && wtypeOf(it, s.cls) !== wtypeOf(vs, s.cls), need = typeSwitch ? Math.abs(vsc) * (D.GEAR_TUNE.wtSwitch ?? 0.1) : 0;
  return { slot, delta, carry, better: usable && levelOk && delta > need, typeSwitch, wtype: it.slot === 'weapon' ? wtypeOf(it, s.cls) : null, vs, score: sc, vsScore: vsc, usable, levelOk, upgradeAt: usable && !levelOk && delta > 0 ? it.lvl : null, relevant };
};
// Compare view data: the item next to what it would replace (both rings for a ring; the shield a two-hander removes; the
// two-hander a shield removes). deltas: item vs item, each with its own +level (no carry-over since 12-18).
G.compareInfo = (it) => {
  const s = G.s; if (!s || !it || it.type !== 'gear') return null;
  const sc = (x) => (x ? classItemScore(x, s.cls, s.focus) : 0), e = s.equip;
  const targets = it.slot === 'ring' ? ['ring1', 'ring2'] : [it.slot];
  const cols = [{ role: 'new', label: 'Selected', item: it }], deltas = [];
  for (const slot of targets) {
    const cur = e[slot] || null; let lost = 0; const notes = [];
    cols.push({ role: 'equipped', slot, label: it.slot === 'ring' ? (slot === 'ring1' ? 'Ring 1' : 'Ring 2') : 'Equipped', item: cur });
    if (slot === 'weapon' && isTwoHanded(it) && e.offhand) { lost = sc(e.offhand); notes.push(`also unequips ${itemName(e.offhand)} (two-handed)`); }
    if (slot === 'offhand' && isTwoHanded(e.weapon)) { lost = sc(e.weapon); notes.push(`unequips ${itemName(e.weapon)} (two-handed)`); }
    const carry = 0;
    deltas.push({ slot, label: cols[cols.length - 1].label, vs: cur, delta: Math.round((sc(it) - sc(cur) - lost) * 10) / 10, carry, notes });
  }
  if (it.slot === 'weapon' && isTwoHanded(it) && e.offhand) cols.push({ role: 'removed', slot: 'offhand', label: 'Shield (removed)', item: e.offhand });
  if (it.slot === 'offhand' && isTwoHanded(e.weapon)) cols.push({ role: 'removed', slot: 'weapon', label: 'Two-hander (removed)', item: e.weapon });
  return { slot: it.slot, rings: it.slot === 'ring', cols, deltas, canEquip: canEquip(it, s) };
};
// keep items that are (or soon will be, within 5 levels) an upgrade for this class
const isKeeper = (it) => { const u = G.upgradeScore(it); return !!u && u.relevant && (u.better || (u.upgradeAt && u.upgradeAt <= G.s.level + 5)); };
G.isKeeper = isKeeper;
// ---- re-roll: Re-roll Stones re-roll an item's primary stats (same count, fresh values in floor→cap); bag or equipped ----
const REROLL_KNOB = { white: 'rerollCostWhite', green: 'rerollCostGreen', unique: 'rerollCostUnique', blue: 'rerollCostBlue', orange: 'rerollCostOrange' };
G.rerollCost = (it) => { const t = it?.rarity === 'green' && it.unique ? 'unique' : it?.rarity || 'white'; return Math.max(1, Math.round(knobOr(REROLL_KNOB[t], D.REROLL.cost[t] ?? 1))); };
G.rerollInfo = (uidv) => {
  const s = G.s, inBag = s.bag.find((x) => x && x.uid === uidv), inEq = Object.values(s.equip).find((x) => x && x.uid === uidv), it = inBag || inEq;
  const have = G.count('cons', 'reroll');
  if (!it) return { ok: false, have, reason: (s.storage || []).some((x) => x && x.uid === uidv) ? 'Move it to your bag first' : 'Item not found' };
  if (it.type !== 'gear') return { ok: false, have, reason: 'Only gear can be re-rolled' };
  const stats = Object.fromEntries(Object.entries(it.stats || {}).filter(([k]) => D.STATS.includes(k)));
  const cost = G.rerollCost(it);
  const max = Math.max(1, Math.round(knobOr('rerollMax', D.REROLL.max ?? 10))), used = Math.min(max, it.rerolls || 0), left = max - used;
  if (it.locked) return { ok: false, have, cost, stats, max, left, reason: 'Unlock it first' };
  if (left <= 0) return { ok: false, have, cost, stats, max, left, reason: `No re-rolls left: this item has used all ${max}` };
  if (!Object.keys(stats).length) return { ok: false, have, cost, stats, reason: 'This item has no primary stats to re-roll' };
  if (have < cost) return { ok: false, have, cost, stats, max, left, reason: `Needs ${cost} Re-roll Stone${cost > 1 ? 's' : ''}` };
  return { ok: true, have, cost, stats, max, left, equipped: !!inEq };
};
G.rerollItem = (uidv) => {
  const inf = G.rerollInfo(uidv); if (!inf.ok) return inf;
  const s = G.s, it = s.bag.find((x) => x && x.uid === uidv) || Object.values(s.equip).find((x) => x && x.uid === uidv);
  G.removeItems('cons', 'reroll', inf.cost);
  const before = { ...inf.stats }, after = rerollStats(it, s.cls);
  const txt = Object.entries(after).map(([k, v]) => `+${v} ${k.toUpperCase()}`).join(' · ');
  G.toast(`🔷 Re-rolled <b>${itemName(it)}</b>: ${txt} <span style="opacity:.75">(${Math.max(0, inf.left - 1)} re-roll${inf.left - 1 === 1 ? '' : 's'} left)</span>`, true);
  track('reroll', { rarity: it.rarity, lvl: it.lvl, slot: it.slot, ...(it.slot === 'weapon' ? { wtype: wtypeOf(it) } : {}), cost: inf.cost, n: it.rerolls, from: Object.keys(before), to: Object.keys(after) });
  if (inf.equipped) G.rebuildPlayer(); else G.recalc();
  UI.bagChanged?.(); G.saveNow();
  return { ok: true, before, after, cost: inf.cost };
};
// ---- salvage: gear -> Forge Shards (anywhere, from the bag). Locked / equipped never; precious items need {confirm:true}. ----
const preciousItem = (it) => it.rarity === 'blue' || it.rarity === 'orange' || !!(it.unique || it.set || it.raid || it.pvp);
G.salvageValue = (it) => {
  if (!it || it.type !== 'gear') return 0;
  const S = D.SALVAGE, r = S.rar[it.unique && it.rarity === 'green' ? 'unique' : it.rarity] ?? S.rar.white;
  const spent = (it.plus || 0) * ((it.plus || 0) + 1) / 2; // shards spent on +1..+plus (ENHANCE.shards = plus+1)
  return Math.max(0, Math.round((1 + it.lvl * S.perLvl) * r * knob('salvageMult')) + Math.floor(spent * S.plusRefund));
};
G.salvageInfo = (uidv) => {
  const s = G.s, it = s.bag.find((x) => x && x.uid === uidv);
  if (!it) return { ok: false, reason: Object.values(s.equip).some((x) => x && x.uid === uidv) ? 'Unequip it first' : 'Not in your bag' };
  if (it.type !== 'gear') return { ok: false, reason: 'Only gear can be salvaged' };
  if (it.locked) return { ok: false, reason: 'Unlock it first' };
  const shards = G.salvageValue(it);
  if (shards <= 0) return { ok: false, shards: 0, reason: 'Too worn to salvage' };
  return { ok: true, shards, confirm: preciousItem(it) };
};
// -> {ok, shards} | {ok:false, needConfirm:true, shards} | {ok:false, reason}
G.salvageItem = (uidv, opts = {}) => {
  const inf = G.salvageInfo(uidv); if (!inf.ok) return inf;
  if (inf.confirm && !opts.confirm) return { ok: false, needConfirm: true, shards: inf.shards, reason: 'Confirm to salvage this item' };
  const s = G.s, i = s.bag.findIndex((x) => x && x.uid === uidv), it = s.bag[i];
  s.bag[i] = null; G.addItem(mkCons('shard', inf.shards), true);
  G.log(`Salvaged <b>${itemName(it)}</b> → ${inf.shards} Forge Shard${inf.shards > 1 ? 's' : ''}`); track('salvage', { n: 1, shards: inf.shards, rarity: it.rarity, lvl: it.lvl, ...(it.slot === 'weapon' ? { wtype: wtypeOf(it) } : {}) });
  UI.bagChanged?.(); G.saveNow();
  return { ok: true, shards: inf.shards };
};
// bulk: same filters as bulk sell (rarities, excludeUpgrades, otherClass); precious rarities only when picked (UI asks to confirm)
G.bulkSalvagePreview = (opts = {}) => {
  const pv = G.bulkSellPreview(opts), items = pv.items.filter((u) => G.salvageInfo(u).ok);
  return { items, shards: items.reduce((n, u) => n + G.salvageInfo(u).shards, 0) };
};
G.bulkSalvage = (opts = {}) => {
  const pv = G.bulkSalvagePreview(opts); if (!pv.items.length) return { ok: false, reason: 'Nothing to salvage', salvaged: 0, shards: 0 };
  const s = G.s; let n = 0, sh = 0;
  for (const u of pv.items) { const i = s.bag.findIndex((x) => x && x.uid === u); if (i < 0) continue; sh += G.salvageValue(s.bag[i]); s.bag[i] = null; n++; }
  if (sh > 0) G.addItem(mkCons('shard', sh), true);
  G.log(`Salvaged ${n} item${n > 1 ? 's' : ''} → ${sh} Forge Shards`); track('salvage', { n, shards: sh });
  UI.bagChanged?.(); G.saveNow();
  return { ok: true, salvaged: n, shards: sh };
};
// rarity category of an item for bulk filters: white | green | unique (named green) | blue | orange
const itemCat = (it) => (it.rarity === 'green' && it.unique ? 'unique' : it.rarity);
G.itemCat = itemCat;
G.isPreciousCat = (c) => c === 'unique' || c === 'blue' || c === 'orange';
// opts: {rarities:['white','green','unique','blue','orange'], includeEquippable=true, excludeUpgrades=true, otherClass=true}
// precious rarities (unique/blue/orange, incl. set, PvP and raid pieces) are only included when their rarity is picked
G.bulkSellPreview = (opts = {}) => {
  const s = G.s, rar = opts.rarities || ['white'], inclEq = opts.includeEquippable !== false, keepUp = opts.excludeUpgrades !== false, other = opts.otherClass !== false;
  const items = []; let gold = 0;
  for (const it of s.bag) {
    if (!it || it.type !== 'gear' || it.locked) continue;
    if (!rar.includes(itemCat(it))) continue; // auto-sell only ever passes white/green, so precious items are safe there
    const otherCls = !classOk(it, s.cls);
    if (otherCls && !other) continue;
    if (!otherCls && !inclEq) continue;
    if (keepUp && !otherCls && isKeeper(it)) continue;
    items.push(it.uid); gold += itemValue(it);
  }
  return { items, gold };
};
const VENDOR_SV = ['sell', 'potions', 'gear', 'jewels'];
G.nearVendor = (r = 6) => G.ents.find((e) => e.kind === 'npc' && D.NPCS[e.id].services.some((x) => VENDOR_SV.includes(x)) && dist2(e.pos, G.p.pos) < r) || null;
G.bulkSell = (opts = {}) => {
  if (!G.nearVendor()) return { ok: false, sold: 0, gold: 0, reason: 'Visit a merchant to sell.' };
  const { items, gold } = G.bulkSellPreview(opts);
  if (!items.length) return { ok: false, sold: 0, gold: 0, reason: 'Nothing to sell.' };
  const set = new Set(items); G.s.bag = G.s.bag.map((it) => (it && set.has(it.uid) ? null : it));
  G.s.gold += gold; track('sell', { n: items.length, gold });
  G.log(`Sold ${items.length} item${items.length > 1 ? 's' : ''} for <span style="color:#ffd84a">${gold} gold</span>`);
  UI.bagChanged?.(); G.saveNow();
  return { ok: true, sold: items.length, gold, reason: '' };
};
const AUTO_SELL = { rarities: ['white', 'green'], excludeUpgrades: true, otherClass: true };
const bagFill = () => G.s.bag.filter(Boolean).length / G.s.bag.length;
const needSell = () => bagFill() >= 0.85 && G.bulkSellPreview(AUTO_SELL).items.length > 0;
G._needSell = () => [bagFill(), G.bulkSellPreview(AUTO_SELL).items.length]; // debug
function nearestVendorNpc() { // in this zone if possible, else Thornwick's blacksmith
  const here = (G.Z.npcs || []).filter((n) => D.NPCS[n.id].services.some((x) => VENDOR_SV.includes(x)));
  if (here.length) return here.sort((a, b) => Math.hypot(a.x - G.p.pos.x, a.z - G.p.pos.z) - Math.hypot(b.x - G.p.pos.x, b.z - G.p.pos.z))[0].id;
  // QA 12-19: else the merchant fewest zones away (auto-quest in the Drowned Bastion walked 7 zones back to Thornwick to sell)
  let best = 'torvald', bh = hops(G.s.zone, 'town');
  for (const [id, zk] of Object.entries(NPC_ZONE)) { if (D.ZONES[zk]?.pvp || !D.NPCS[id]?.services?.some((x) => VENDOR_SV.includes(x))) continue; const h = hops(G.s.zone, zk); if (h < bh) { bh = h; best = id; } }
  return best;
}
function sellJunk() { G.bulkSell(AUTO_SELL); }

// ================= ELITES: slam + enrage at 40% HP =================
function eliteAbilities(e, dt) {
  if (!e.enraged && e.hp < e.maxHp * 0.4) { e.enraged = true; floater(e.pos, 'Enraged!', 'crit', entH(e) + 0.6); burst(e.pos, 0xff3a2a, 20, 6, 1); G.log(`<span style="color:#ff8a7a">${e.name} becomes enraged!</span>`); }
  e.eliteT = (e.eliteT ?? rand(5, 8)) - dt * (e.enraged ? 1.5 : 1);
  if (e.eliteT > 0 || dist2(e.pos, G.p.pos) > 8) return;
  e.eliteT = rand(8, 11);
  const c = e.pos.clone(), r = 4.5;
  telegraph(c, r, 1.3, 0xff8a2a, { src: e, ab: 'eslam' });
  G.after(1.3, () => { if (e.dead) return; ring(c, r, 0xff8a2a, 0.5, 1); burst(c, e.def.glow || 0xffa060, 20, 8, 0.3); if (dist2(G.p.pos, c) < r) hurtPlayer(e.st.dmg * 1.8, e, { sure: true, magic: true }); });
}


// ================= WORLD MAP API (tap-to-travel) =================
G.walkToPoint = (zoneId, x, z) => G.autoWalkTo({ zone: zoneId, x, z, stopR: 2, label: `${D.ZONES[zoneId]?.name || zoneId}` });
G.walkToZone = (zoneId) => {
  if (zoneId === G.s.zone) { G.toast(`You are already in ${D.ZONES[zoneId].name}.`); return false; }
  return G.autoWalkTo({ zone: zoneId, x: 0, z: 0, enterOnly: true, label: D.ZONES[zoneId]?.name });
};
const parseLvl = (v) => { const m = String(v || '').match(/(\d+)\D*(\d+)?/); return m ? [+m[1], m[2] ? +m[2] : (/\+/.test(v) ? D.LEVEL_CAP : +m[1])] : [1, D.LEVEL_CAP]; };
const entryLvl = (zk) => { let l = 0; for (const Z of Object.values(D.ZONES)) for (const pt of Z.portals || []) if (pt.to === zk && pt.lvl) l = Math.max(l, pt.lvl); return l; };
G.zoneGraph = () => Object.entries(D.ZONES).map(([id, Z]) => {
  const lvl = parseLvl(Z.lvl), need = entryLvl(id);
  return { id, name: Z.name, type: Z.kind, lvl, links: zoneLinks(id), locked: (G.s?.level || 1) < need, needLvl: need, discovered: !!G.s?.discovered.includes(id), pos: D.ZONE_MAP_POS[id] || [0.5, 0.5], here: G.s?.zone === id };
});
function dungeonExit(Z) { const [x0, z0, r0] = Z.rooms[0], [x1, z1] = Z.rooms[1], L = Math.hypot(x1 - x0, z1 - z0); return { x: x0 + (z1 - z0) / L * (r0 - 3), z: z0 - (x1 - x0) / L * (r0 - 3) }; }
G.mapData = (zoneId = G.s.zone) => {
  const Z = D.ZONES[zoneId]; if (!Z) return null;
  let bounds;
  if (Z.kind === 'dungeon') { const xs = Z.rooms.flatMap(([x, , r]) => [x - r, x + r]), zs = Z.rooms.flatMap(([, z, r]) => [z - r, z + r]); bounds = { minX: Math.min(...xs) - 4, maxX: Math.max(...xs) + 4, minZ: Math.min(...zs) - 4, maxZ: Math.max(...zs) + 4 }; }
  else { const h = (Z.size || 200) / 2; bounds = { minX: -h, maxX: h, minZ: -h, maxZ: h }; }
  const npcs = [...(Z.npcs || []), ...(Z.mercs || [])].map((n) => ({ id: n.id, name: D.NPCS[n.id].name, role: D.NPCS[n.id].title, services: D.NPCS[n.id].services, x: n.x, z: n.z }));
  const portals = Z.kind === 'dungeon' ? [{ to: Z.exitTo, label: D.ZONES[Z.exitTo].name, ...dungeonExit(Z) }] : (Z.portals || []).map((p) => ({ to: p.to, label: p.label, x: p.x, z: p.z, lvl: p.lvl || 0 }));
  const camps = [];
  (Z.spawns || []).forEach(([k, a, b, n, x, z, r]) => camps.push({ name: D.MONSTERS[k].name, kind: k, lvl: [a, b], x, z, r }));
  (Z.elites || []).forEach(([k, lv, x, z]) => camps.push({ name: D.MONSTERS[k].name, kind: k, lvl: [lv, lv], x, z, r: 10, elite: true }));
  if (Z.kind === 'dungeon') { Z.mobs.forEach(([k, a, b, room]) => { const [x, z, r] = Z.rooms[room]; camps.push({ name: D.MONSTERS[k].name, kind: k, lvl: [a, b], x, z, r }); }); const [x, z, r] = Z.rooms[Z.boss.room]; camps.push({ name: D.MONSTERS[Z.boss.key].name, kind: Z.boss.key, lvl: [Z.boss.lvl, Z.boss.lvl], x, z, r, boss: true }); }
  const questMarks = [];
  if (G.s) {
    for (const id of Object.keys(G.s.quests.active)) {
      if (!Q[id]) continue;
      if (G.questReady(id)) { const npc = G.questTurnInNpc(id); if (NPC_ZONE[npc] === zoneId) { const n = Z.npcs.find((x) => x.id === npc); questMarks.push({ questId: id, type: 'turnin', x: n.x, z: n.z, r: 3 }); } continue; }
      const d = G.questDest(id); if (d && d.zone === zoneId) questMarks.push({ questId: id, type: 'obj', x: d.x, z: d.z, r: d.npc ? 3 : Math.max(4, (d.stopR || 4) * 2) });
    }
    for (const id of Object.keys(Q)) if (G.questForMe(id) && G.questAvailable(id) && NPC_ZONE[Q[id].giver] === zoneId) { const n = Z.npcs.find((x) => x.id === Q[id].giver); questMarks.push({ questId: id, type: 'avail', x: n.x, z: n.z, r: 3 }); }
  }
  return { id: zoneId, name: Z.name, type: Z.kind, bounds, npcs, portals, camps, questMarks };
};

// ================= QUEST AUTO-PLAY (runs the questline by itself) =================
// AP.mode === 'quest': a planner picks one task every 0.5s game time (turn in > accept here > progress active > accept elsewhere > bounty > grind),
// walks there with auto-walk, then talks / hunts. Combat, skills and potions reuse the hunt brain above.
G.toggleAutoQuest = (on) => G.toggleAutoPlay(on == null ? !(AP && AP.mode === 'quest') : on, 'quest');
const qOrder = (a, b) => (Q[b].main ? 1 : 0) - (Q[a].main ? 1 : 0) || Q[a].lvl - Q[b].lvl;
const npcPos = (id) => { const zone = NPC_ZONE[id], n = [...D.ZONES[zone].npcs, ...(D.ZONES[zone].mercs || [])].find((x) => x.id === id); return { zone, x: n.x, z: n.z }; };
function npcTask(npc, step, act, quest) { return { key: `npc:${npc}:${step}`, npc, ...npcPos(npc), step, act, quest }; }
// grey quests (>= 6 levels below the hero, not main story) are not worth auto-play's walking time
const greyQuest = (id) => !Q[id].main && !Q[id].promo && Q[id].lvl <= (G.s?.level || 1) - 6;
const offeredBy = (npc, repeat) => Object.keys(Q).filter((id) => Q[id].giver === npc && G.questForMe(id) && G.questAvailable(id) && !!Q[id].repeat === !!repeat && !AP?.declined?.has(id) && !greyQuest(id)).sort(qOrder);
function acceptAllFrom(npc) { offeredBy(npc).forEach((id) => G.acceptQuest(id)); }
// Before ACCEPTING, auto-quest asks the player (unless settings.autoAcceptQuests). It waits (no timeout) for an answer.
function offerQuests(npc, ids) {
  ids = ids.filter((id) => !AP.declined?.has(id) && G.questAvailable(id));
  if (!ids.length) return;
  if (G.settings.autoAcceptQuests) { ids.forEach((id) => G.acceptQuest(id)); return; }
  AP.waiting = { npc, ids, t: -1 };
}
function fireQuestPrompt() {
  const W = AP.waiting, A0 = AP, id = W.ids[0], q = Q[id];
  const done = () => { if (AP === A0 && AP.waiting === W) { AP.waiting = null; AP.qt = 0; } };
  const payload = {
    quest: { id, name: q.name, lvl: q.lvl, text: q.text, main: !!q.main, repeat: !!q.repeat, reward: q.reward, obj: q.obj.map((o, i) => o) },
    npc: { id: W.npc, name: D.NPCS[W.npc].name }, more: W.ids.length - 1,
    accept: () => { G.acceptQuest(id); W.ids = W.ids.filter((x) => x !== id); if (!W.ids.length) done(); else W.t = -1; },
    decline: () => { (AP.declined ||= new Set()).add(id); W.ids = W.ids.filter((x) => x !== id); if (!W.ids.length) done(); else W.t = -1; },
    acceptAll: () => { W.ids.forEach((x) => G.questAvailable(x) && G.acceptQuest(x)); done(); },
  };
  W.t = AP.gt; W.payload = payload;
  try { G.onAutoQuestPrompt?.(payload); } catch (e) { console.warn(e); }
}
G.autoQuestPrompt = () => AP?.waiting?.payload || null; // current pending prompt (for UIs that poll)
const bestPot = (pre) => { for (let t = 4; t >= 1; t--) if (D.CONSUMABLES[pre + t].lvl <= G.s.level) return pre + t; return pre + 1; };
function buyPotions() {
  const s = G.s; let budget = Math.floor(s.gold * 0.6);
  const buy = (k, want) => { const c = D.CONSUMABLES[k], n = Math.max(0, Math.min(want, Math.floor(budget / c.price))); if (n > 0 && G.addItem(mkCons(k, n), true)) { s.gold -= n * c.price; budget -= n * c.price; G.log(`Bought ${n}× ${c.name}`); } };
  buy(bestPot('hp'), 20 - potCount('hp')); buy(bestPot('mp'), 10 - potCount('mp'));
  AP && (AP.needRestock = false); UI.bagChanged?.();
}
const canRestock = () => G.settings.autoRestock && G.s.gold >= D.CONSUMABLES[bestPot('hp')].price * 5;
const needRestock = () => canRestock() && (potCount('hp') < 3 || AP?.needRestock);
function autoSpend() {
  const s = G.s;
  if (s.statPoints > 0) G.allocRecommended();
  let guard = 10;
  while (s.skillPoints > 0 && guard-- > 0) {
    const dmg = ['single', 'cone', 'aoeSelf', 'aoeTarget', 'line', 'chain'];
    const opts = D.SKILL_TREES[s.cls].filter((k) => dmg.includes(k.kind) && G.canLearn(k.id).ok);
    const pickSk = opts.filter((k) => !s.skills[k.id]).sort((a, b) => a.reqLvl - b.reqLvl)[0] || opts.filter((k) => s.hotbar.includes(k.id)).sort((a, b) => (s.skills[a.id] || 0) - (s.skills[b.id] || 0))[0];
    if (!pickSk) break; G.learnSkill(pickSk.id);
  }
}
// spawn areas of `keys` (or any spawn of a zone) with level info
function huntArea(keys, onlyZone) {
  const d = mobDest(keys, onlyZone); if (!d) return null;
  const Z = D.ZONES[d.zone]; let lv = 0;
  if (Z.kind === 'dungeon') { const m = Z.mobs.find((m) => !keys || keys.includes(m[0])); lv = m ? (m[1] + m[2]) / 2 : 0; }
  else { const sp = (Z.spawns || []).find((x) => (!keys || keys.includes(x[0])) && Math.hypot(x[4] - d.x, x[5] - d.z) < 1) || (Z.elites || []).find((x) => keys?.includes(x[0])); lv = sp ? (sp.length > 5 ? (sp[1] + sp[2]) / 2 : sp[1]) : 0; }
  return { ...d, lv, dung: Z.kind === 'dungeon', r: Math.max(12, (d.stopR || 6) * 2.2) };
}
const dungeonLvl = (zone) => { for (const Z of Object.values(D.ZONES)) for (const pt of Z.portals || []) if (pt.to === zone && pt.lvl) return pt.lvl; return 0; };
// task for the next unfinished objective of an active quest, or {skip} when the hero is under-levelled / it is not doable
// dungeon gate on the way to an objective: level gate -> train; quest gate -> skip (the main story opens it)
function gateSkip(zone) { const g = G.zoneReq(zone); if (g.ok) return null; return G.s.level < g.minLevel ? { skip: 'level', need: g.minLevel, zone } : { skip: 'gate', zone }; }
function objTask(id) {
  const q = Q[id], lv = G.s.level;
  const i = q.obj.findIndex((o, k) => questObjProgress(id, k) < (o.n || 1)); if (i < 0) return null;
  const o = q.obj[i], key = `q:${id}:${i}`;
  if (o.t === 'talk') return npcTask(o.npc, `Talking to ${D.NPCS[o.npc].name}`, () => questEvent('talk', o.npc), id);
  if (o.t === 'goto' && gateSkip(o.zone)) return gateSkip(o.zone);
  if (o.t === 'goto') return { key, zone: o.zone, x: o.x, z: o.z, r: Math.max(2, (o.r || 8) * 0.5), step: `Exploring ${o.label || D.ZONES[o.zone].name}`, quest: id };
  if (ENC_T.has(o.t)) {
    if (gateSkip(o.zone)) return gateSkip(o.zone);
    // QA 12-19: once the encounter runs, auto-quest fights it (questThink: T.enc) instead of standing on the spot with fightOnly
    // (the defend waves march at the ward, never at the hero, so it watched the ward die and retried forever)
    const live = !!ENC && ENC.id === id && ENC.i === i, sp = live && ENC.mesh ? { x: ENC.mesh.position.x, z: ENC.mesh.position.z } : live ? ENC.sp : encSpot(o);
    const step = `${o.t === 'escort' ? 'Escorting' : o.t === 'defend' ? 'Defending' : 'Surviving'} · ${o.label || D.ZONES[o.zone].name}`;
    if (live) return { key: key + ':enc', zone: o.zone, x: sp.x, z: sp.z, r: o.t === 'escort' ? 14 : o.t === 'defend' ? (o.r || 12) + 16 : (o.r || 12) + 4, enc: o, step, quest: id };
    return { key, zone: o.zone, x: sp.x, z: sp.z, r: 3, step, quest: id };
  }
  if (o.t === 'rival') return { skip: 'pvp' };
  if (o.t === 'mirror') return { skip: 'manual' }; // the Trial of the Mirror is never auto-played
  if (o.t === 'boss') {
    const d = bossDest(o.m); if (!d) return { skip: 'none' };
    if (lv < d.lvl - 1) return { skip: 'level', need: d.lvl - 1, zone: d.zone };
    const gs = gateSkip(d.zone); if (gs) return gs;
    if (d.field) { // field elite / world champion: hunt at its spawn; while it is down, other quests first (planQuest), else wait there
      const wait = fieldBossWait(o.m, d.zone), nm = D.MONSTERS[o.m].name;
      return { key, zone: d.zone, x: d.x, z: d.z, r: 16, hunt: true, keys: new Set([o.m]), wait, step: wait > 5 ? `Waiting for ${nm} (back in ~${Math.max(1, Math.round(wait / 60))} min)` : `Fighting ${nm}`, quest: id };
    }
    return { key, ...d, r: D.ZONES[d.zone].rooms[D.ZONES[d.zone].boss.room][2], hunt: true, keys: new Set([o.m]), step: `Fighting ${D.MONSTERS[o.m].name}`, quest: id };
  }
  const keys = o.t === 'kill' ? (o.m === '*' ? null : [o.m]) : o.from;
  const a = huntArea(keys, o.t === 'kill' && o.m === '*' ? NPC_ZONE[q.giver] : null); if (!a) return { skip: 'none' };
  if (a.lv > lv + 2 || (a.dung && lv < dungeonLvl(a.zone))) return { skip: 'level', need: Math.max(Math.ceil(a.lv - 2), a.dung ? dungeonLvl(a.zone) : 0), zone: a.zone };
  const gs = gateSkip(a.zone); if (gs) return gs;
  const what = keys ? D.MONSTERS[keys[0]].name : 'monsters';
  return { key, zone: a.zone, x: a.x, z: a.z, r: a.r, hunt: true, keys: keys ? new Set(keys) : null, step: `Hunting ${what}${o.t === 'collect' ? ` for ${D.QUEST_ITEMS[o.i].name}` : ''}`, quest: id };
}
// QA 12-19: restock at the closest potion seller (fewest zone hops, then distance), not always Healer Lissa in Thornwick:
// a Lv45 hero questing in Stormbreak walked 6 zones back to Thornwick (and 6 back) every time the potions ran low
function nearestPotionNpc() {
  let best = 'lissa', bs = 1e9;
  for (const [id, zk] of Object.entries(NPC_ZONE)) {
    const Z = D.ZONES[zk]; if (!Z || Z.pvp || !D.NPCS[id]?.services?.includes('potions') || !G.zoneReq(zk).ok) continue;
    const n = npcPos(id), sc = hops(G.s.zone, zk) * 1000 + (zk === G.s.zone ? Math.hypot(n.x - G.p.pos.x, n.z - G.p.pos.z) : 0);
    if (sc < bs) { bs = sc; best = id; }
  }
  return best;
}
G._nearestPotionNpc = nearestPotionNpc; // tests
function planQuest() {
  const s = G.s, lv = s.level, capped = G.xpCapped();
  // a quest encounter is running (often started just by walking past its spot): finish it before anything else, or it fails
  if (ENC && s.quests.active[ENC.id] && s.zone === ENC.o.zone) { const t = objTask(ENC.id); if (t?.enc) return t; }
  if (needSell()) return npcTask(nearestVendorNpc(), 'Selling junk', sellJunk);
  if (needRestock()) return npcTask(nearestPotionNpc(), 'Buying potions', buyPotions);
  const active = Object.keys(s.quests.active).filter((id) => Q[id]);
  // 1. turn in (local turn-ins first; a turn-in in another zone waits while this zone still has doable objectives)
  const here = (zk) => zk === s.zone;
  const ready = active.filter((id) => G.questReady(id)).sort((a, b) => (here(NPC_ZONE[G.questTurnInNpc(b)]) ? 1 : 0) - (here(NPC_ZONE[G.questTurnInNpc(a)]) ? 1 : 0) || qOrder(a, b));
  const localWork = () => !G.Z.safe && active.some((id) => { if (G.questReady(id)) return false; const t = objTask(id); return t && !t.skip && here(t.zone); });
  for (const id of ready) {
    const npc = G.questTurnInNpc(id);
    if (!here(NPC_ZONE[npc]) && !Q[id].reward.promote && localWork()) break;
    if (Q[id].reward.promote) return { ...npcTask(npc, 'Promotion ready', (ent) => { openNpc(ent); stopAutoPlay('promotion', '⭐ Promotion ready: choose your path!'); }, id) };
    return npcTask(npc, `Turning in ${Q[id].name}`, () => { G.turnInQuest(id); offerQuests(npc, offeredBy(npc)); }, id);
  }
  // 2. accept quests from givers in this zone
  const avail = Object.keys(Q).filter((id) => G.questForMe(id) && G.questAvailable(id) && !Q[id].repeat && !AP.declined?.has(id) && !greyQuest(id)).sort(qOrder);
  // story soft cap: kills give 20% XP, so push the chapter finale (accept the next main quest first, then only main quests)
  const sc = G.softCap();
  if (sc.capped) { const mq = avail.find((id) => Q[id].main); if (mq) return npcTask(Q[mq].giver, `Accepting ${Q[mq].name}`, () => offerQuests(Q[mq].giver, [mq, ...offeredBy(Q[mq].giver).filter((x) => x !== mq)]), mq); }
  const hereQ = avail.find((id) => NPC_ZONE[Q[id].giver] === s.zone);
  // don't break off a hunt to walk back to a giver for newly offered quests: finish the current objective first (BUG-23)
  const midHunt = !!AP.huntKey && String(AP.huntKey).startsWith('q:') && active.some((id) => { const t = objTask(id); return t && !t.skip && t.key === AP.huntKey; });
  if (hereQ && !midHunt && !(sc.capped && active.some((x) => Q[x].main))) return npcTask(Q[hereQ].giver, `Accepting ${Q[hereQ].name}`, () => offerQuests(Q[hereQ].giver, offeredBy(Q[hereQ].giver)), hereQ);
  // 3. progress active quests (main first, then lowest level); remember level gates
  const skipped = []; let bossWait = null;
  // main story first; then objectives in this zone; then lowest level. Grey side quests last.
  const tzone = (id) => { const t = objTask(id); return t && !t.skip ? t.zone : null; };
  const ord = active.map((id) => [id, here(tzone(id)) ? 0 : 1]).sort((a, b) => (Q[b[0]].main ? 1 : 0) - (Q[a[0]].main ? 1 : 0) || (greyQuest(a[0]) ? 1 : 0) - (greyQuest(b[0]) ? 1 : 0) || a[1] - b[1] || Q[a[0]].lvl - Q[b[0]].lvl).map((x) => x[0]);
  for (const id of ord) {
    if (greyQuest(id)) continue; // grinding at-level monsters beats grey objectives (turn-ins of finished ones still happen)
    if (sc.capped && !Q[id].main && active.some((x) => Q[x].main)) continue;
    if (capped && !Q[id].promo) continue;
    const t = objTask(id); if (!t) continue;
    if (t.skip) {
      if (t.skip === 'level') skipped.push(t);
      else if (t.skip === 'manual' && !AP.toldManual?.has(id)) { // owner (12-19): say so once instead of silently farming around it
        (AP.toldManual ||= new Set()).add(id); G.toast(`⚔️ <b>${Q[id].name}</b>: the Trial of the Mirror must be fought by hand. Auto-quest will keep doing other work meanwhile.`, true);
      }
      continue;
    }
    if (t.wait > 90) { bossWait ||= t; continue; } // field boss down for a while: other work first
    return t;
  }
  if (capped) return bossWait || { stop: 'cap' };
  // 4. accept elsewhere
  if (avail.length) { const id = avail[0]; return npcTask(Q[id].giver, `Accepting ${Q[id].name}`, () => offerQuests(Q[id].giver, offeredBy(Q[id].giver)), id); }
  if (bossWait) return bossWait; // nothing else to do: wait at its spawn (the hunt filler keeps killing the area's monsters)
  // 5. repeatable bounty for this level band
  const bounty = Object.keys(Q).filter((id) => Q[id].repeat && G.questForMe(id) && Q[id].obj.every((o) => o.t === 'kill') && Q[id].lvl <= lv).sort((a, b) => Q[b].lvl - Q[a].lvl)[0];
  if (bounty && G.questAvailable(bounty) && !s.quests.active[bounty] && !AP.declined?.has(bounty)) return npcTask(Q[bounty].giver, `Accepting ${Q[bounty].name}`, () => offerQuests(Q[bounty].giver, [bounty]), bounty);
  // 6. grind where the skipped objective is (or the best field spawn for this level)
  const zone = skipped[0]?.zone && D.ZONES[skipped[0].zone].kind !== 'dungeon' ? skipped[0].zone : null;
  let best = null, bd = 1e9;
  for (const [zk, Z] of Object.entries(D.ZONES)) { if (Z.kind !== 'field' || (zone && zk !== zone)) continue; for (const sp of Z.spawns) { const d = Math.abs((sp[1] + sp[2]) / 2 - lv) + (sp[2] > lv + 2 ? 5 : 0) + hops(s.zone, zk) * 0.5; if (d < bd) { bd = d; best = { zone: zk, x: sp[4], z: sp[5], r: sp[6] * 1.2, k: sp[0] }; } } }
  if (best) return { key: `grind:${best.zone}:${best.x}`, ...best, hunt: true, keys: null, step: `Training in ${D.ZONES[best.zone].name}${skipped.length ? ` (until Lv ${skipped[0].need})` : ''}` };
  return null;
}
function questThink(dt) {
  if (!AP || AP.mode !== 'quest') return;
  const p = G.p, s = G.s;
  if (p.dead) return;
  // potions while travelling too (updateAutoPlay doesn't run during auto-walk) — same rule as hunt mode (BUG-28)
  if (!G.Z.safe) { if (p.hp / p.maxHp * 100 < G.settings.autoHpPct && G.potCd <= now() && potCount('hp') > 0) G.usePot('h'); if (p.mp / p.maxMp < 0.25 && G.potCd <= now() && potCount('mp') > 0) G.usePot('m'); }
  if (G.Z.pvp) { stopAutoPlay('pvp', 'Auto-play is not allowed in PvP zones.'); return; }
  // fight back when attacked while walking
  // quest-first: keep walking when attacked (leash drops the aggro); fight back only if it keeps up for 6s or blocks the way
  const chaser = !G.Z.safe && G.ents.some((e) => hostile(e) && e.target === 'player' && dist2(e.pos, p.pos) < 4);
  AP.chasedT = chaser ? (AP.chasedT || 0) + dt : 0;
  AP.fightBack = AP.chasedT > 6 || (chaser && (AW?.stuck || 0) >= 2);
  if (AW && AP.fightBack) { G.cancelAutoWalk(); AP.fightOnly = true; }
  if (AP.waiting) { // paused: waiting for the player to accept/decline a quest
    const W = AP.waiting; G.cancelAutoWalk();
    if (W.t < 0 || AP.gt - W.t > 60) fireQuestPrompt(); // (re)ask; never auto-accepts
    AP.gt += dt; AP.step = `Waiting for you: accept "${Q[W.ids[0]].name}"?`; AP.quest = Q[W.ids[0]].name;
    return;
  }
  AP.qt = (AP.qt || 0) - dt; if (AP.qt > 0) return; AP.qt = 0.5;
  if (G.settings.autoSpendPoints) autoSpend();
  if (AP.fightBack && G.target && hostile(G.target) && G.target.target === 'player' && !AP.huntKey) return; // finish the fight first
  // already walking there (unless a quest encounter just started on the way: walking on would fail it, so re-plan)
  const encKey = ENC && s.quests.active[ENC.id] && s.zone === ENC.o.zone ? `q:${ENC.id}:${ENC.i}:enc` : null;
  if (AW?.dest?.aq && AW.dest.aq === AP.taskKey && !(encKey && AP.taskKey !== encKey)) return;
  const T = planQuest();
  if (!T) { stopAutoPlay('nothing', 'Auto-quest: nothing left to do right now.'); return; }
  if (T.stop === 'cap') { stopAutoPlay('cap', 'Auto-quest stopped: XP capped. Promotion required.'); return; }
  AP.step = T.step; AP.quest = T.quest ? Q[T.quest].name : ''; AP.taskKey = T.key;
  if (!T.enc) { AP.enc = false; AP.leash = 0; }
  const ent = T.npc ? G.ents.find((e) => e.kind === 'npc' && e.id === T.npc) : null;
  const near = s.zone === T.zone && (T.npc ? ent && dist2(ent.pos, p.pos) < 4.2 : Math.hypot(p.pos.x - T.x, p.pos.z - T.z) <= (AP.huntKey === T.key ? T.r + 12 : T.r));
  if (!near) {
    AP.fightOnly = true; AP.huntKey = null;
    if (AP.fightBack && G.target && hostile(G.target) && G.target.target === 'player') return;
    // long trips back to town: use a Hearthstone Scroll if we have one
    if (T.zone === 'town' && s.zone !== 'town' && hops(s.zone, 'town') >= 2 && G.count('cons', 'recall') > 0) { G.useItem('recall'); AP.qt = 3; return; }
    if (T.zone === 'solspire' && s.zone !== 'solspire' && (s.discovered || []).includes('solspire') && hops(s.zone, 'solspire') >= 2 && G.count('cons', 'recall2') > 0) { G.useItem('recall2'); AP.qt = 3; return; }
    G.autoWalkTo({ zone: T.zone, x: T.x, z: T.z, npc: T.npc, stopR: T.npc ? undefined : Math.max(2, T.r * 0.5), label: T.step, quiet: true, noOpen: true, aq: T.key });
    AP.step = T.step.startsWith('Training') ? `Walking to ${D.ZONES[T.zone].name}` : T.step.startsWith('Hunting') || T.hunt ? `Walking to ${T.step.replace(/^\w+ /, '')}` : T.npc ? `Walking to ${D.NPCS[T.npc].name}` : T.step;
    return;
  }
  if (T.npc) { G.cancelAutoWalk(); AP.fightOnly = true; AP.huntKey = null; G.selNpc = ent; T.act(ent); updateMarkers(); return; }
  if (T.hunt) { AP.anchor = { x: T.x, z: T.z }; AP.radius = T.r; AP.focus = T.keys; AP.fightOnly = false; AP.huntKey = T.key; return; }
  if (T.enc) { // running encounter: kill its monsters (defend: they march at the ward; survive: stay inside the ring; escort: stay with the traveller)
    const R0 = T.enc.r || 12; AP.anchor = { x: T.x, z: T.z }; AP.radius = T.enc.t === 'defend' ? R0 + 16 : T.enc.t === 'survive' ? R0 : 14;
    AP.leash = T.enc.t === 'survive' ? R0 + 9 : 0; /* the ring fails at R0 + 10 */ AP.focus = new Set(); AP.enc = true; AP.fightOnly = false; AP.huntKey = T.key; return;
  }
  AP.fightOnly = true; AP.huntKey = null; // explore: standing there completes it
}

// ================= INPUT =================
const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pickAt(cx, cy) {
  ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(MP.active() ? G.pick.concat(MP.pickList()) : G.pick, false); // MP HOOK: other players are tappable
  for (const h of hits) { const e = h.object.userData.ent; if (e && !e.dead && e.mesh.visible) return e; }
  // forgiving fallback: the entity closest to the tap on screen (within ~40px, more on phones)
  const R = isTouch ? 48 : 36; let best = null, bd = R;
  for (const e of G.ents) {
    if (e.dead || !e.mesh.visible || dist2(e.pos, G.p.pos) > 60) continue;
    _v.set(e.pos.x, e.pos.y + entH(e) * 0.5, e.pos.z).project(camera); if (_v.z > 1) continue;
    const sx = (_v.x * 0.5 + 0.5) * innerWidth, sy = (-_v.y * 0.5 + 0.5) * innerHeight, d = Math.hypot(sx - cx, sy - cy);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
G.pickAt = pickAt;
function selectEnt(e) {
  if (!e) return;
  G.cancelAutoWalk();
  if (e.kind === 'npc') { G.target = null; G.selNpc = e; G.walkTo = e; return; }
  if (e.kind === 'remote') { MP.select(e); return; } // MP HOOK: player menu
  G.target = e; G.selNpc = null;
}
(function setupInput() {
  const cv = renderer.domElement, joyz = $('joyzone'), knob = $('knob'), joy = $('joy');
  const ptrs = new Map(); let pinch = 0, joyId = null, joyO = null;
  const cap = (el, id) => { try { el.setPointerCapture(id); } catch {} };
  cv.addEventListener('pointerdown', (ev) => { cap(cv, ev.pointerId); ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, sx: ev.clientX, sy: ev.clientY, t: performance.now() }); if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); } });
  let hoverT = 0;
  cv.addEventListener('pointermove', (ev) => {
    const pt = ptrs.get(ev.pointerId);
    if (!pt) { if (ev.pointerType === 'mouse' && G.running && performance.now() - hoverT > 80) { hoverT = performance.now(); G.hover = pickAt(ev.clientX, ev.clientY); } return; }
    const dx = ev.clientX - pt.x, dy = ev.clientY - pt.y; pt.x = ev.clientX; pt.y = ev.clientY;
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); G.cam.dist = clamp(G.cam.dist * (pinch / d), 5, 26); G.cam.userZoom = 1; pinch = d; return; }
    G.cam.yaw -= dx * 0.006; G.cam.pitch = clamp(G.cam.pitch + dy * 0.004, 0.12, 1.25);
  });
  const up = (ev) => {
    const pt = ptrs.get(ev.pointerId); ptrs.delete(ev.pointerId);
    if (pt && Math.hypot(ev.clientX - pt.sx, ev.clientY - pt.sy) < 12 && performance.now() - pt.t < 400) { const e = pickAt(ev.clientX, ev.clientY); if (e) selectEnt(e); }
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (ev) => { G.cam.dist = clamp(G.cam.dist + ev.deltaY * 0.01, 5, 26); G.cam.userZoom = 1; }, { passive: true });
  // joystick
  const R = 50;
  const joyMove = (x, y) => { let dx = x - joyO.x, dy = y - joyO.y; const L = Math.hypot(dx, dy); if (L > R) { dx = dx / L * R; dy = dy / L * R; } knob.style.transform = `translate(${dx}px,${dy}px)`; G.input.jx = dx / R; G.input.jy = dy / R; };
  joyz.addEventListener('pointerdown', (ev) => { if (joyId !== null) return; joyId = ev.pointerId; cap(joyz, ev.pointerId); const r = joy.getBoundingClientRect(); joyO = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; if (Math.hypot(ev.clientX - joyO.x, ev.clientY - joyO.y) > 90) { joy.style.left = (ev.clientX - r.width / 2) + 'px'; joy.style.bottom = (innerHeight - ev.clientY - r.height / 2) + 'px'; joyO = { x: ev.clientX, y: ev.clientY }; } joyMove(ev.clientX, ev.clientY); });
  joyz.addEventListener('pointermove', (ev) => { if (ev.pointerId === joyId && joyO) joyMove(ev.clientX, ev.clientY); });
  const jend = (ev) => { if (ev.pointerId !== joyId) return; joyId = null; knob.style.transform = ''; G.input.jx = G.input.jy = 0; joy.style.left = ''; joy.style.bottom = ''; };
  joyz.addEventListener('pointerup', jend); joyz.addEventListener('pointercancel', jend);
  // buttons
  const hold = (el, fn) => { el.addEventListener('pointerdown', (ev) => { ev.preventDefault(); ev.stopPropagation(); el.classList.add('press'); fn(); }); const off = () => el.classList.remove('press'); el.addEventListener('pointerup', off); el.addEventListener('pointerleave', off); el.addEventListener('pointercancel', off); };
  hold($('btnAtk'), G.attackPressed);
  G.bindSkillButtons = () => { for (let i = 0; i <= HOTBAR_N; i++) { const b = $('sk' + i); if (b && !b._bound) { b._bound = 1; hold(b, () => G.castSkill(i)); } } };
  G.bindSkillButtons();
  hold($('potH'), () => G.usePot('h')); hold($('potM'), () => G.usePot('m'));
  hold($('btnCtx'), () => G.interact());
  $('btnRespawn').onclick = () => G.respawn();
  const bm = $('btnMount'); if (bm) { bm._bound = 1; hold(bm, () => G.toggleMount()); }
  G.bindMountButton = () => { const b = $('btnMount'); if (b && !b._bound) { b._bound = 1; hold(b, () => G.toggleMount()); } };
  // keyboard
  addEventListener('keydown', (ev) => {
    if (ev.target.tagName === 'INPUT') return;
    const k = ev.key.toLowerCase(); G.input.keys[k] = true;
    if (!G.s || $('title').classList.contains('hidden') === false) return;
    if (k === 'escape') { if (!$('panel').classList.contains('hidden')) UI.closePanel(); else G.target = null; }
    if (!$('panel').classList.contains('hidden')) return;
    if (k === ' ') { ev.preventDefault(); G.attackPressed(); }
    if (k >= '1' && k <= '9') G.castSkill(+k - 1); // hotbar slots 1-9
    if (k === '0') G.castSkill(9); // slot 10
    if (k === '-' || k === 'g') G.castSkill(HOTBAR_N); // set skill
    if (k === 'q') G.usePot('h'); if (k === 'e') G.usePot('m');
    if (k === 'f') G.interact();
    if (k === 'r') G.toggleMount();
    if (k === 'z') G.toggleAutoPlay();
    if (k === 'x') G.toggleAutoPlay(G.autoPlayMode === 'hunt' ? false : true, 'hunt');
    if (k === 'tab') { ev.preventDefault(); G.cycleTarget(ev.shiftKey ? -1 : 1); }
    const map = { c: 'char', b: 'bag', i: 'bag', k: 'skills', l: 'quests', j: 'quests', m: 'map' };
    if (map[k]) UI.openPanel(map[k]);
  });
  addEventListener('keyup', (ev) => { G.input.keys[ev.key.toLowerCase()] = false; });
  addEventListener('blur', () => { G.input.keys = {}; });
})();

// ---- interaction (talk / portals) ----
function nearestInteract() {
  const p = G.p.pos; let best = null, bd = 99;
  G.ents.forEach((e) => { if (e.kind === 'npc') { const d = dist2(p, e.pos); if (d < 4.5 && d < bd) { bd = d; best = { type: 'npc', e }; } } });
  world.portals.forEach((pt) => { const d = dist2(p, pt.pos); if (d < 4.2 && d < bd) { bd = d; best = { type: 'portal', pt }; } });
  return best;
}
G.interact = () => {
  const it = nearestInteract(); if (!it || G.p.dead) return;
  if (it.type === 'npc') openNpc(it.e);
  else {
    const pt = it.pt;
    const gate = G.zoneReq(pt.to); if (!gate.ok) { G.toast(`🔒 ${D.ZONES[pt.to].name}: ${gate.reason}`); return; } // hard gate: no "enter anyway"
    if (pt.lvl && G.s.level < pt.lvl && !G._warned?.[pt.to]) { G._warned = { ...(G._warned || {}), [pt.to]: 1 }; G.toast(`⚠️ Recommended level ${pt.lvl}+. Tap again to enter anyway.`); return; }
    enterPortal(pt);
  }
};
function openNpc(e) {
  G.walkTo = null;
  e.mesh.rotation.y = Math.atan2(G.p.pos.x - e.pos.x, G.p.pos.z - e.pos.z);
  questEvent('talk', e.id);
  if (COLO.openNpc(e.id)) return; // COLO HOOK: Arena Steward (gauntlet, weekly modifiers, Arena Marks vendor)
  if (RAID.openNpc(e.id)) return; // RAID HOOK: mercenary captain / raid vendor panels
  UI.openNpc(e.id);
}


// ================= NAMEPLATES: range, constant screen size, de-overlap, keep on screen =================
// Monster plates: only within 25m, or when targeted / attacking you / soft-targeted.
// Every plate is scaled so its name text stays ~12-18px tall at any distance (clamped both ways).
// Overlapping plates: the lower-priority one is lifted (up to 2 steps), else faded. Plates are nudged back inside the screen.
const _pw = new THREE.Vector3(), _pc = new THREE.Vector3(), _camR = new THREE.Vector3(), _camU = new THREE.Vector3();
const PLATE_TEXT_MIN = 11, PLATE_TEXT_MAX = 15, PLATE_TEXT_FRAC = 0.42; // name text ≈ 42% of the sprite height
// width of a plate's text as a fraction of the 512px plate canvas (same fonts as models.nameplate)
const _plateW = new Map(); let _mctx = null;
function plateFrac(e) {
  const key = e.plate.uuid; let f = _plateW.get(key); if (f) return f;
  _mctx ||= document.createElement('canvas').getContext('2d');
  _mctx.font = 'bold 52px system-ui, sans-serif'; let w = _mctx.measureText(e.name || '').width + 12;
  const sub = e.kind === 'npc' ? D.NPCS[e.id]?.title : e.kind === 'mob' ? `Lv ${e.lvl}${e.def.boss ? ' · BOSS' : e.def.elite ? ' · Elite' : ''}` : `Lv ${e.lvl} ${D.CLASSES[e.cls]?.name || ''}`;
  if (sub) { _mctx.font = '600 36px system-ui, sans-serif'; w = Math.max(w, _mctx.measureText(sub).width + 10); }
  f = Math.min(1, w / 512); if (_plateW.size > 400) _plateW.clear(); _plateW.set(key, f); return f;
}
function declutterPlates() {
  const list = [], P = G.p.pos, H = innerHeight, W = innerWidth;
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  camera.matrixWorld.extractBasis(_camR, _camU, _pc);
  for (const e of (MP.active() ? G.ents.concat(MP.ents()) : G.ents)) { // MP HOOK: other players' nameplates declutter too
    const pl = e.plate; if (!pl) continue;
    const u = pl.userData;
    if (u.baseY == null) { u.baseY = pl.position.y; u.baseS = pl.scale.x; }
    const important = e === G.target || e === G.softTarget || e === G.selNpc || e.target === 'player' || e.boss;
    const d = dist2(e.pos, P);
    const show = !e.dead && e.mesh.visible && (e.kind === 'npc' ? d < 45 : important || d < 25);
    pl.visible = show; if (!show) continue;
    pl.position.set(0, u.baseY, 0);
    const ps = e.mesh.scale.y || 1;
    // hide the plate when the creature itself is off screen
    _pc.set(e.pos.x, e.pos.y + 0.5, e.pos.z).project(camera);
    if (_pc.z > 1 || Math.abs(_pc.x) > 1.02 || Math.abs(_pc.y) > 1.02) { pl.visible = false; continue; }
    e.mesh.updateMatrixWorld(); pl.getWorldPosition(_pw); _pc.copy(_pw).project(camera); if (_pc.z > 1) { pl.visible = false; continue; }
    const camD = Math.max(0.5, camera.position.distanceTo(_pw));
    const pxPerWorld = H / (2 * camD * tanH);
    const worldH0 = (u.baseS / 4) * ps; // sprite height in world units at scale 1 (incl. parent scale)
    const textPx = worldH0 * pxPerWorld * PLATE_TEXT_FRAC;
    const k = clamp(textPx, PLATE_TEXT_MIN, PLATE_TEXT_MAX) / textPx;
    pl.scale.set(u.baseS * k, (u.baseS / 4) * k, 1);
    const hPx = worldH0 * k * pxPerWorld;
    const sx = (_pc.x * 0.5 + 0.5) * W, sy = (-_pc.y * 0.5 + 0.5) * H;
    list.push({ e, pl, sx, sy, w: hPx * 4 * plateFrac(e), h: hPx * 0.8, pri: (e === G.target ? 0 : important ? 1 : e.kind === 'npc' ? 2 : 3) * 1000 + d, pxPerWorld, hPx });
  }
  list.sort((a, b) => a.pri - b.pri);
  const placed = [];
  const hit = (r) => placed.some((q) => Math.abs(q.sx - r.sx) < (q.w + r.w) / 2 && Math.abs(q.sy - r.sy) < (q.h + r.h) / 2);
  const pad = 4;
  for (const r of list) {
    // keep inside the screen
    const dxPx = clamp(r.sx, r.w / 2 + pad, W - r.w / 2 - pad) - r.sx, dyPx0 = clamp(r.sy, r.h / 2 + pad, H - r.h / 2 - pad) - r.sy;
    r.sx += dxPx; r.sy += dyPx0;
    let step = 0;
    while (hit(r) && step < 2) { step++; r.sy -= r.h; }
    const dyPx = dyPx0 - step * r.h;
    if (dxPx || dyPx) {
      _pw.set(0, 0, 0); r.pl.position.set(0, r.pl.userData.baseY, 0); r.pl.getWorldPosition(_pw);
      _pw.addScaledVector(_camR, dxPx / r.pxPerWorld).addScaledVector(_camU, -dyPx / r.pxPerWorld);
      r.pl.position.copy(r.pl.parent.worldToLocal(_pw));
    }
    r.pl.material.opacity = hit(r) ? 0.25 : 1;
    placed.push(r);
  }
}
G.declutterPlates = declutterPlates;

// RAID HOOK: internals raid.js / companions.js need (read-only use)
const RAID_INT = { scene, camera, world: () => world, knobs: () => Net.knobs || {}, knob, track, now, groundY, MON, MODELS, buildHero, animate, heroPlateY, nameplate, heroLook: UI.heroLook, legend: (k) => Net.legend(k),
  hurtEnemy, hurtPlayer, spawnMob, aggroOn, dropAggro, tickDebuffs, applyEffects, addDebuff, mobPlate, tryMove,
  floater, addFx, ring, telegraph, burst, hitFlash, slash, beam, pillar, projectile, after: (t, fn) => G.after(t, fn) };
RAID.init(RAID_INT);
COLO.init(RAID_INT); // COLO HOOK: same internals (after RAID.init: wraps loadZone/respawn/companion callbacks on top of raid.js)
MP.init({ scene, camera, buildHero, buildHumanoid, animate, nameplate, heroPlateY, disposeTree, groundY, MODELS, applyLod, isTouch, heroLook: UI.heroLook, snapshot: UI.snapshot, floater, burst, now, spawnMob, telegraph, MON, entH: (e) => entH(e), mechHurt: (d, src, o) => MECH.onHurt(d, src, o) }); // MP HOOK

// ================= MAIN LOOP =================
const clock = new THREE.Clock();
let miniT = 0, hudT = 0, saveT = 0, bossT = 0, dayT = 0;
// Day/night: one in-game day = 24 real minutes. world.setTime returns a lighting suggestion.
G.timeOfDay = () => (G.forceTime ?? ((Date.now() / 1000 / 1440) % 1));
function applyDayNight() {
  if (!world?.setTime || G.Z.kind === 'dungeon') return;
  const L = world.setTime(G.timeOfDay()); if (!L) return;
  if (L.hemiColor != null) hemi.color.set(L.hemiColor); if (L.hemiGround != null) hemi.groundColor.set(L.hemiGround);
  if (L.hemiIntensity != null) hemi.intensity = L.hemiIntensity; if (L.sunColor != null) sun.color.set(L.sunColor); if (L.sunIntensity != null) sun.intensity = L.sunIntensity;
  if (L.sunDir) G.sunDir = L.sunDir.clone().normalize(); if (L.fogColor != null && scene.fog) scene.fog.color.set(L.fogColor);
}
function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, clock.getDelta()) * (G.timeScale || 1); // G.timeScale: test/debug knob
  if (!G.running) { renderer.render(scene, camera); return; }
  const draw = () => (composer ? composer.render() : renderer.render(scene, camera));
  const t = clock.elapsedTime;
  const p = G.p, st = G.st;
  // timers
  for (let i = G.timers.length - 1; i >= 0; i--) { const tm = G.timers[i]; tm.t -= dt; if (tm.t <= 0) { G.timers.splice(i, 1); tm.fn(); } }
  // buffs
  const tn = now();
  blessTick(); encTick(dt);
  if (G.buffs.length) { const before = G.buffs.length; G.buffs = G.buffs.filter((b) => b.until > tn); if (before !== G.buffs.length) UI.renderBuffs(); }
  // regen
  if (!p.dead) {
    const oc = inCombat() ? (G.Z?.pvp ? knobOr('pvpRegenMult', 0.25) : 1) : 3; // v0.15: regen cut in PvP combat
    p.hp = Math.min(p.maxHp, p.hp + (st.hpRegen * oc + p.maxHp * buffSum('regen')) * dt);
    p.mp = Math.min(p.maxMp, p.mp + st.mpRegen * (inCombat() ? 1 : 2.5) * dt);
    if (G.Z.safe) { p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.05 * dt); p.mp = Math.min(p.maxMp, p.mp + p.maxMp * 0.05 * dt); }
    const aura = buffSum('aura');
    if (aura) { G._auraT = (G._auraT || 0) - dt; if (G._auraT <= 0) { G._auraT = 1; ring(p.pos, 5, 0xffe28a, 0.6, 0.5); enemiesNear(p.pos, 5).forEach((e) => hurtEnemy(e, rollDmg(st.spell, aura).d)); } }
  }
  if (AP && AP.mode === 'quest') { try { questThink(dt); } catch (e) { console.error('auto-quest', e); stopAutoPlay('error', 'Auto-quest stopped (error).'); } }
  // movement
  let moving = false, apMv = false;
  if (!p.dead && p.stun <= 0) {
    let ix = G.input.jx, iy = G.input.jy; const K = G.input.keys;
    if (K.w || K.arrowup) iy -= 1; if (K.s || K.arrowdown) iy += 1; if (K.a || K.arrowleft) ix -= 1; if (K.d || K.arrowright) ix += 1;
    const L = Math.hypot(ix, iy);
    const yaw = G.cam.yaw;
    if (L > 0.12) {
      const m = Math.min(1, L); ix /= L; iy /= L;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const spd = st.move * (G.mount ? G.mount.spd || 1.65 : 1) * (1 - (p.slowPct || 0)); const mx = (fx * -iy + rx * ix) * spd * m * dt, mz = (fz * -iy + rz * ix) * spd * m * dt; // slowPct: live PvP slow (MP)
      tryMove(mx, mz); p.yaw = Math.atan2(mx, mz); moving = true; G.walkTo = null; G.selNpc = null;
      if (G.queued != null) G.queued = null;
      G.cancelAutoWalk(); // any manual input cancels auto-walk
      // ...and auto-play (manual override). In the raid the autopilot steers with the joystick itself: only keys stop it there.
      if (AP && (!(G.raid?.BOT?.apOwned || G.colo?.BOT?.apOwned) || K.w || K.s || K.a || K.d || K.arrowup || K.arrowdown || K.arrowleft || K.arrowright)) stopAutoPlay('manual');
    } else if (AW) {
      const dm = AP && MECH.tick(dt, null, { walkOnly: true }); // auto-quest travel: step out of telegraphs on the way
      moving = dm ? dm === 'moved' : updateAutoWalk(dt);
    } else if (AP && (apMv = updateAutoPlay(dt))) {
      moving = apMv !== 'hold'; // 'hold': waiting for a telegraph to land before walking back in (still attacks if in range)
    } else {
      // auto chase target or walk to npc
      const goal = ((p.auto || G.queued != null) && G.target && hostile(G.target)) ? G.target : G.walkTo;
      if (goal) {
        const range = goal.kind === 'npc' ? 3.5 : (G.queued != null ? G.skills[G.queued]?.range || st.range : st.range) - 0.3;
        const d = dist2(p.pos, goal.pos);
        if (d > range) {
          const ap = goal.kind === 'npc' ? goal.pos : approachPoint(goal, Math.max(1.5, range));
          let r = navMoveTo(ap, dt, goal.kind === 'npc' ? range : 0.4, { moving: true, key: goal });
          moving = r === 'moved';
          // standing still out of range (goal unreachable / approach spot inside a collider) for 3s counts as a failure
          NM.idle = r === 'moved' ? 0 : (NM.idleKey === goal ? NM.idle || 0 : 0) + dt; NM.idleKey = goal;
          if (r !== 'moved' && r !== 'fail' && NM.idle > 3) { NM.idle = 0; if (goal.kind === 'npc' && d < range + 3) { openNpc(goal); G.walkTo = null; } else r = 'fail'; }
          if (r === 'fail' && goal.kind !== 'npc') { if (AP) blacklist(goal); else { p.auto = false; G.queued = null; G.toast('Can\'t reach that target.'); } }
          if (r === 'fail' && goal.kind === 'npc') { G.walkTo = null; G.toast('Can\'t find a way there.'); }
        }
        else if (goal.kind === 'npc') openNpc(goal);
      }
    }
    // auto attack / queued skill
    if (G.target && !hostile(G.target)) { G.target = null; p.auto = false; }
    if (G.queued != null && G.target && dist2(p.pos, G.target.pos) <= (G.skills[G.queued]?.range || 3)) G.castSkill(G.queued);
    p.atkT -= dt;
    if (p.auto && G.target && p.atkT <= 0 && dist2(p.pos, G.target.pos) <= st.range + 0.4 && G.gcd <= tn) { doBasicAttack(G.target); if (p.auto === 'once') p.auto = false; }
  }
  if (p.stun > 0) p.stun -= dt;
  updateRings(t);
  let dy = p.yaw - p.mesh.rotation.y; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
  p.mesh.rotation.y += dy * Math.min(1, dt * 14);
  if (p.anim.atk > 0) { p.anim.atk += dt * 3; if (p.anim.atk >= 1) { p.anim.atk = 0; p.anim.cast = false; } }
  syncPlayerMesh(moving, t);
  { const dx = p.pos.x - (p._lx ?? p.pos.x), dz = p.pos.z - (p._lz ?? p.pos.z); const v = dt > 0 ? Math.hypot(dx, dz) / dt : 0; p._lx = p.pos.x; p._lz = p.pos.z; p.speed = (p.speed || 0) + (Math.min(v, 15) - (p.speed || 0)) * Math.min(1, dt * 10); p.turn = dy; }
  animate(p.mesh, { t, speed: G.mount ? 0 : p.speed, turn: p.turn, moving: moving && !G.mount, mounted: !!G.mount, atk: p.anim.atk, bow: p.anim.bow, cast: p.anim.cast, dead: p.dead, hit: p.hitT ? Math.max(0, 1 - (now() - p.hitT) / 0.3) : 0 });
  // entities
  for (const e of G.ents) {
    if (e.kind === 'rplayer' || e.srv) continue; // MP HOOK: live players / server monsters (driven + animated by mp.js)
    if (e.kind === 'npc') { applyLod(e.mesh); e.anim.t += dt; animate(e.mesh, { t: e.anim.t, moving: false, atk: 0 }); if (e.mark.visible) { e.mark.rotation.y = t * 2; e.mark.position.y = 4.1 + Math.sin(t * 3) * 0.15; } continue; }
    updateEnemy(e, dt, t);
  }
  RAID.tick(dt, t); // RAID HOOK: spawn schedule, telegraphs, companions bookkeeping
  COLO.tick(dt, t); // COLO HOOK: gauntlet flow, modifiers, telegraphs, HUD
  MP.tick(dt, t); // MP HOOK: send own state, draw other players
  if ((G._dgT = (G._dgT || 0) + dt) > 5) { G._dgT = 0; checkDungeonReset(); }
  // remove dead summoned adds
  G.ents = G.ents.filter((e) => { if (e.summoned && e.dead && e.deadT > 3) { scene.remove(e.mesh); G.pick = G.pick.filter((x) => x.userData.ent !== e); return false; } return true; });
  // world anim
  world.animated.forEach((a) => a.update(t, dt, p.pos));
  // fx
  for (let i = G.fx.length - 1; i >= 0; i--) { const f = G.fx[i]; if (!f.update(f, dt)) { if (f.obj) { scene.remove(f.obj); if (f.obj.geometry && f.obj.geometry !== burstGeo && f.obj.geometry !== projGeo && f.obj.geometry !== arrowGeo) f.obj.geometry.dispose(); } G.fx.splice(i, 1); } }
  // camera
  const c = G.cam, tgt = p.pos.clone().add(new THREE.Vector3(0, p.mesh?.userData.glb ? 1.45 * HERO.heroHeight(p.mesh.userData.look || {}) / 2.36 : 1.6, 0));
  const bossNear = G.target?.boss && !G.target.dead && dist2(p.pos, G.target.pos) < 25;
  c.eff = (c.eff ?? c.dist) + ((bossNear ? Math.max(c.dist, 17) : c.dist) - (c.eff ?? c.dist)) * Math.min(1, dt * 2);
  if (bossNear) tgt.y += 1.2;
  const want = new THREE.Vector3(tgt.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.eff, tgt.y + Math.sin(c.pitch) * c.eff, tgt.z + Math.cos(c.yaw) * Math.cos(c.pitch) * c.eff);
  if (G.Z.kind === 'dungeon') { // keep the camera inside the corridors/rooms
    let k = 1; for (let i = 1; i <= 14; i++) { const f = i / 14; if (!world.walkable(tgt.x + (want.x - tgt.x) * f, tgt.z + (want.z - tgt.z) * f)) { k = Math.max(0.15, (i - 1.5) / 14); break; } }
    want.x = tgt.x + (want.x - tgt.x) * k; want.z = tgt.z + (want.z - tgt.z) * k;
  }
  const gy = groundY(want.x, want.z) + 1; if (want.y < gy) want.y = gy;
  camera.position.lerp(want, Math.min(1, dt * 10)); camera.lookAt(tgt);
  updateOccluders();
  if (G.sunDir) sun.position.copy(p.pos).addScaledVector(G.sunDir, 60); else sun.position.set(p.pos.x + 30, p.pos.y + 40, p.pos.z + 20); sun.target.position.copy(p.pos); fill.position.set(p.pos.x - 30, p.pos.y + 25, p.pos.z - 20); fill.target.position.copy(p.pos);
  declutterPlates();
  // floaters
  for (let i = G.floaters.length - 1; i >= 0; i--) {
    const f = G.floaters[i]; f.t += dt; f.pos.y += dt * 1.6;
    _v.copy(f.pos).project(camera);
    if (f.t > 1.1 || _v.z > 1) { f.el.remove(); G.floaters.splice(i, 1); continue; }
    f.el.style.transform = `translate(${(_v.x * 0.5 + 0.5) * innerWidth}px,${(-_v.y * 0.5 + 0.5) * innerHeight}px) translate(-50%,-50%) scale(${f.t < 0.12 ? 1.3 : 1})`;
    f.el.style.opacity = f.t > 0.7 ? (1.1 - f.t) / 0.4 : 1;
  }
  // context button
  const ni = nearestInteract();
  const cb = $('btnCtx');
  if (ni && !p.dead) { cb.classList.remove('hidden'); const l = ni.type === 'npc' ? `💬 ${D.NPCS[ni.e.id].name.split(' ')[0]}` : `🌀 Enter`; if (cb.textContent !== l) cb.textContent = l; } else cb.classList.add('hidden');
  // hud
  hudT -= dt; if (hudT <= 0) { hudT = 0.1; UI.updateHud(); }
  miniT -= dt; if (miniT <= 0) { miniT = 0.2; UI.drawMini(); }
  bossT -= dt; if (bossT <= 0) { bossT = 1; updateBossSign(); }
  dayT -= dt; if (dayT <= 0) { dayT = 0.5; applyDayNight(); deliverOverflow(); if (Object.keys(G.s.quests.active).some((id) => Q[id]?.obj.some((o) => o.t === 'goto' && o.zone === G.s.zone))) questEvent('goto'); mirrorCheck(); }
  saveT += dt; if (saveT > 20) { saveT = 0; G.saveNow(); }
  draw();
}

// ================= BOOT =================
G.startGame = (s) => {
  G.s = s;
  // migrations / safety
  G.normalizeChar(s); s.bossTimers ||= {}; s.honor ||= 0; s.honorB ||= {};
  if (!s.honorMig) { if (s.honor > 0 && !Object.values(s.honorB).some((v) => v > 0)) s.honorB[bracketOf(s.level)] = s.honor; s.honorMig = 1; } // pre-bracket honor counts toward the current bracket's rank
  G.syncRank?.(); // second bag page etc.
  migrateChar(s);
  G.p = null; G.buffs = []; G.cds = {};
  G.recalc();
  G.p = { kind: 'player', hp: 1, mp: 1, maxHp: G.st.maxHp, maxMp: G.st.maxMp, anim: { t: 0, atk: 0 }, yaw: 0, atkT: 0, lastCombat: 0, stun: 0, dead: false };
  buildPlayerMesh(); defaultCamDist();
  G.p.hp = s.hp ? Math.min(s.hp, G.st.maxHp) : G.st.maxHp; G.p.mp = s.mp ? Math.min(s.mp, G.st.maxMp) : G.st.maxMp;
  if (G.p.hp <= 0) G.p.hp = G.st.maxHp * 0.5;
  $('title').classList.add('hidden'); $('hud').classList.remove('hidden');
  // reload / other device inside a dungeon: back INSIDE it at the entrance (first room), if the hero still meets its gate; else outside
  const inDung = D.ZONES[s.zone]?.kind === 'dungeon', dungOk = inDung && G.zoneReq(s.zone).ok;
  const zone = inDung ? (dungOk ? s.zone : D.ZONES[s.zone].exitTo) : (D.ZONES[s.zone] ? s.zone : 'town');
  if (dungOk) G.loadZone(zone); // loadZone without a position = the dungeon entrance (rooms[0])
  else G.loadZone(zone, s.pos && !inDung ? s.pos : D.ZONES[zone].spawn);
  UI.initHud();
  G.bindMountButton?.(); G.bindSkillButtons?.();
  G.running = true;
  // telemetry: one 'play' per session (admin Progress tab: hotbar, promotions, weapon types, settings; every event also carries VERSION)
  try { track('play', { hb: HOTBAR_N, hbUsed: (s.hotbar || []).filter(Boolean).length, promo: s.promo || 0, path: s.promoPath2 || s.promoPath || undefined, wtype: s.equip?.weapon ? wtypeOf(s.equip.weapon, s.cls) : undefined, gs: Math.round(G.gearScore?.() || 0), cap: D.LEVEL_CAP, held: s.overflow?.length || undefined, q: G.settings.quality, ae: G.settings.autoEquip !== false, touch: !!matchMedia?.('(pointer:coarse)').matches, scr: `${innerWidth}x${innerHeight}` }); } catch {}
  MP.start(); // MP HOOK: connect if live multiplayer is on
  if (!s.quests.done.m1 && !s.quests.active.m1) G.after(1.5, () => G.toast('Elder Maren has a task for you. Look for the <b style="color:#ffd54f">!</b>'));
};
G.quitToTitle = () => { MP.stop(); G.cancelAutoWalk(); AP = null; G.saveNow(); G.running = false; clearZone(); if (G.p?.mesh) scene.remove(G.p.mesh); G.p = null; G.s = null; $('hud').classList.add('hidden'); UI.closePanel(); UI.showTitle(); };
addEventListener('visibilitychange', () => { if (document.hidden) G.saveNow(); });
addEventListener('pagehide', () => G.saveNow());

applyQuality();
(async () => { try { await Net.init(); } catch (e) { console.warn(e); } $('loading').classList.add('hidden'); try { await AUTH.gate?.(); } catch (e) { console.warn(e); } UI.showTitle(); })();
tick();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
