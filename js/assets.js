// Embervale glTF heroes: loader + assembler + animation driver (pipeline engineer, 2026-12).
//
//   import { buildHeroGLB, animate, preloadHeroes, setLodCamera } from './assets.js';
//   const mesh = buildHeroGLB(look);   // same contract as models.js buildHumanoid: root.userData.{parts, body, height, lod.detail}
//   animate(mesh, st);                  // same st as models.js animate ({t, speed, moving, turn, atk, cast, bow, hit, dead, mounted})
//
// The root is returned synchronously: it is the procedural models.js hero until the .glb parts are loaded, then the glTF hero
// is swapped in under the same root (position, nameplates and game references stay valid). Files and naming: assetpipe/README.md.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as S from './style.js';
import { buildHumanoid, animate as animateProc } from './models.js';
import * as MODELS from './models.js'; // glbWeaponParts: tier/rarity weapons + shields for the sockets (weapon artist)
import { faceMaterial, setExpression } from './face_shader.js';
import { attachSway } from './sway.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const HERO_DIR = 'assets/heroes/';
export const LOD_DIST = [16, 36];
/** base body version: '' = M2 (6.75 heads), 'v3' = art direction v3 (6.0 heads, assets/heroes/v3/). look.baseVersion overrides. */
export let BASE_VERSION = 'v3'; // v3 is the shipped hero set (modeller's parts live in heroes/v3/{face,hair,gear,weapons})
export function setBaseVersion(v) { BASE_VERSION = v || ''; }
const verDir = (look = {}) => { const v = look.baseVersion ?? BASE_VERSION; return v ? v + '/' : ''; }; // parts + base share the version folder
const basePath = (look, g) => HERO_DIR + verDir(look) + `base_${g}.glb`; // LOD0 < 16 u < LOD1 < 36 u < LOD2

// ---------------------------------------------------------------------------------------------------------------
// loader + cache
// ---------------------------------------------------------------------------------------------------------------
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const draco = new DRACOLoader(); draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
loader.setDRACOLoader(draco);
const gltfCache = new Map();
export const loadStats = []; // [{url, ms, bytes}] for the lab / budgets
/** cached GLTF load (one network fetch + parse per url); resolves null for a missing optional file */
export function loadGLB(url, optional = false) {
  if (!gltfCache.has(url)) {
    const t0 = performance.now();
    gltfCache.set(url, loader.loadAsync(url).then((g) => { loadStats.push({ url, ms: Math.round(performance.now() - t0) }); return g; },
      (e) => { if (!optional) console.warn('[assets] failed', url, e?.message || e); return null; }));
  }
  return gltfCache.get(url);
}
export function preloadHeroes(gs = ['m', 'f']) { return Promise.all([...gs.map((g) => loadGLB(basePath({}, g))), ...gs.map((g) => animLib(g))]); }

// ---------------------------------------------------------------------------------------------------------------
// look -> part files
// ---------------------------------------------------------------------------------------------------------------
const CLASS_HAIR = { fighter: 'swept', archer: 'pony', cleric: 'braid', mage: 'long' };
const parseEv = (o) => { const e = o?.userData?.ev; if (!e) return null; try { return typeof e === 'string' ? JSON.parse(e) : e; } catch (_) { return null; } };
export const HAIR_STYLES = ['swept', 'spiky', 'messy', 'undercut', 'bob', 'pony', 'long', 'braid', 'twin']; // modeller's hair/hair_<style>_{m,f}.glb
/** Resolve the part list for a look. look.parts (explicit list of urls relative to HERO_DIR) wins. */
const CLS_OF_ARMOR = { heavy: 'fighter', mail: 'cleric', leather: 'archer', cloth: 'mage' };
/** game weapon type (data.js CLASSES weapon / item.wtype) -> rigid weapon glbs (modeller's weapons/<type>_t<tier>.glb) */
export const WEAPON_GLB = { sword: ['sword', 'shield'], sword_shield: ['sword', 'shield'], greatsword: ['greatsword'], greataxe: ['greataxe'], mace: ['mace'], bow: ['bow'], staff: ['staff'] };
/**
 * Resolve the part list for a look. Entries are urls relative to HERO_DIR; an array entry lists alternatives (first that loads wins).
 *  look.parts (explicit list) wins. Otherwise: head (modeller's sculpted head, hides the base head) + hair + gear set + weapons.
 *  Gear set name = `${class}-${tier}` (modeller's files: fighter-hide, fighter-set2, ...); look.gearSet overrides; missing sets fall back
 *  to the pipeline placeholder outfit.
 */
/** outfit tier for a look: worn PvP pieces (highest bracket) > blue set pieces (set2) > promotion outfit > hide.
 *  promo 1 = `promo1`, promo 2 = `p2<path>` (data_promo2.js path key), each falling back to the tier below in heroParts. */
export let PROMO_OUTFITS = false; // promotion outfits (gear/outfit_<class>-promo1 / -p2<path>): on once the owner approves them
export function setPromoOutfits(on) { PROMO_OUTFITS = !!on; }
export function outfitTier(look = {}) {
  const pv = ['top', 'pants', 'boots'].map((k) => look.gear?.[k]?.set).filter((x) => typeof x === 'string' && /^pvp[1-4]$/.test(x)).sort().pop();
  if (pv) return pv;
  if (look.tier >= 1) return 'set2';
  if (PROMO_OUTFITS && (look.promo | 0) >= 2 && look.promoPath2) return 'p2' + look.promoPath2;
  if (PROMO_OUTFITS && (look.promo | 0) >= 1) return 'promo1';
  return 'hide';
}
export function heroParts(look) {
  const g = look.gender === 'f' || look.fem ? 'f' : 'm';
  if (look.parts) return { g, parts: look.parts };
  const cls = look.style || CLS_OF_ARMOR[look.armor] || 'fighter';
  const parts = [];
  if (look.sculptedHead !== false) parts.push(`face/head_${g}.glb`);
  const hs = HAIR_STYLES.includes(look.hairStyle) ? look.hairStyle : CLASS_HAIR[cls] || 'swept';
  // headgear worn: the modeller's flattened `_helm` hair variant (fits under caps/hats/helms), else the normal style
  parts.push(look.hairGLB || ((look.helmGLB || look.head) ? [`hair/hair_${hs}_${g}_helm.glb`, `hair/hair_${hs}_${g}.glb`] : `hair/hair_${hs}_${g}.glb`));
  const tierName = look.gearTier || outfitTier(look);
  const set = look.gearSet || `${cls}-${tierName}`;
  // promotion outfits fall back to the set-2 outfit (and its headgear) until the class has one
  const fb = /^(promo1|p2)/.test(tierName) ? (tierName.startsWith('p2') ? [`${cls}-promo1`, `${cls}-set2`] : [`${cls}-set2`]) : [];
  const ph = `gear/ph_outfit_${tierName === 'hide' ? 'hide' : 'set1'}_${g}.glb`;
  const slots = look.gearSlots || ['outfit'];
  for (const slot of slots) parts.push(slot === 'outfit' ? [`gear/outfit_${set}_${g}.glb`, ...fb.map((x) => `gear/outfit_${x}_${g}.glb`), ph] : `gear/${slot}_${set}_${g}.glb`);
  if (look.helmGLB || look.head) { const h = look.helmGLB || (tierName !== 'hide' && look.circlet ? 'helm-circlet' : 'helm'); const hs = cls === 'fighter' || look.gearSet ? set : /^pvp1$/.test(tierName) ? `${cls}-hide` : /^(pvp|promo1|p2)/.test(tierName) ? `${cls}-set2` : set;
    parts.push(hs === set && fb.length ? [`gear/${h}_${set}_${g}.glb`, ...fb.map((x) => `gear/${h}_${x}_${g}.glb`)] : `gear/${h}_${hs}_${g}.glb`); } // class PvP / promo outfits reuse the hide / set-2 headgear (fighter has its own) // models.js look.head = helmet worn
  const wt = look.wtype || look.weapon;
  // weapons + shields come from models.js glbWeaponParts (every tier/rarity); the modeller's weapon glTFs only when asked (look.weaponGLB / look.glbWeapons)
  for (const w of look.weaponGLB ? [look.weaponGLB].flat() : MODELS.glbWeaponParts && !look.glbWeapons ? [] : (WEAPON_GLB[wt] || []).map((x) => `weapons/${x}_t${look.weaponTier || 1}.glb`)) parts.push(w);
  return { g, parts };
}

// ---------------------------------------------------------------------------------------------------------------
// animation library: animator clips (anim/hero_anim.glb) with pipeline placeholders (rig/anim_stub.glb) filling gaps
// ---------------------------------------------------------------------------------------------------------------
const _anim = {};
// Clip metadata (animator's anim/CLIPS.md, clips_meta.json): durations + hit times (s) so gameplay can delay damage to the impact frame.
// Fetched from anim/clips_meta.json when the animator ships it; this table is the fallback.
export const CLIP_META = {
  atk_sword_1: { dur: 0.75, hit: [0.3] }, atk_sword_2: { dur: 0.72, hit: [0.28] }, atk_sword_3: { dur: 1.1, hit: [0.27, 0.6] },
  atk_greatsword_1: { dur: 1.2, hit: [0.58] }, atk_greatsword_2: { dur: 1.1, hit: [0.52] }, atk_greataxe_1: { dur: 1.3, hit: [0.62] }, atk_greataxe_2: { dur: 1.2, hit: [0.55] },
  atk_mace_1: { dur: 0.95, hit: [0.42] }, atk_mace_2: { dur: 0.85, hit: [0.36] }, atk_bow_1: { dur: 1.05, hit: [0.64] }, atk_bow_2: { dur: 0.8, hit: [0.4] },
  atk_staff_1: { dur: 0.75, hit: [0.24] }, atk_staff_2: { dur: 0.8, hit: [0.28] }, cast: { dur: 1.15, hit: [0.6] }, buff: { dur: 1.25, hit: [0.6] }, heal: { dur: 1.2, hit: [0.6] },
};
fetch(HERO_DIR_META()).then((r) => (r.ok ? r.json() : null)).then((m) => { if (m) for (const [k, v] of Object.entries(m)) CLIP_META[k] = { ...CLIP_META[k], ...v }; }).catch(() => {});
function HERO_DIR_META() { return 'assets/heroes/anim/clips_meta.json'; }
/** weapon type (models.js look.weapon / look.wtype) -> attack clip family */
export const WEAPON_CLIPS = { sword: 'sword', blade: 'sword', dagger: 'sword', greatsword: 'greatsword', '2h': 'greatsword', axe: 'greataxe', greataxe: 'greataxe', mace: 'mace', hammer: 'mace', bow: 'bow', staff: 'staff', wand: 'staff' };
/** attack clip names for a look (alternated by the driver) and their hit times: gameplay can call this to time damage */
export function attackClips(look = {}) { const f = WEAPON_CLIPS[look.wtype] || WEAPON_CLIPS[look.weapon] || 'sword'; return [1, 2].map((i) => `atk_${f}_${i}`).filter((n) => CLIP_META[n]).map((n) => ({ name: n, ...CLIP_META[n] })); }
/** seconds from attack start to the first impact frame for a look (default 0.3) */
export const hitTime = (look, i = 0) => attackClips(look)[i % 2]?.hit?.[0] ?? 0.3;
const UPPER = /^(spine|chest|neck|head|shoulder|upperArm|forearm|hand|fingers|thumb|sock_hand)/;
export const GAIT = { walk: 1.6, jog: 4.0, run: 7.2, sprint: 10.0 }; // natural speeds (units/s) of the locomotion clips (anim/CLIPS.md)
/** clip library per body: animator clips baked on rig_f for female (anim/hero_anim_f.glb), else the male set (retargeted), with the
 *  pipeline placeholders (rig/anim_stub.glb) only filling clip names nobody else ships */
function animLib(g = 'm') {
  return (_anim[g] ||= (g === 'f' ? loadGLB(HERO_DIR + 'anim/hero_anim_f.glb', true) : Promise.resolve(null)).then(async (f) => {
    const a = f ? null : await loadGLB(HERO_DIR + 'anim/hero_anim.glb', true); // female: rig_f bake only; male (or missing _f): male set
    const b = a ? null : await loadGLB(HERO_DIR + 'rig/anim_stub.glb', true); // pipeline placeholders only if the animator's set is missing
    const lib = new Map();
    for (const src of [b, a, f]) if (src) for (const c of src.animations) lib.set(c.name, { clip: c, rig: src.scene });
    return lib;
  }));
}

// Retarget: per bone, keep the clip's *world* rotation relative to its rig's rest, after aligning the target bone's rest direction
// to the source bone's rest direction:  W't = D * A * Wt,  D = W's * Ws^-1.  Clips authored on this rig pass through unchanged.
const _rt = new WeakMap();
function restInfo(rootObj) {
  if (_rt.has(rootObj)) return _rt.get(rootObj);
  rootObj.updateMatrixWorld(true);
  const m = new Map();
  rootObj.traverse((o) => {
    if (!o.name || o === rootObj || o.isMesh || o.userData.isOutline) return;
    const wq = o.getWorldQuaternion(new THREE.Quaternion()), wp = o.getWorldPosition(new THREE.Vector3());
    const kid = o.children.find((c) => !c.isMesh && c.name && !/^sock_/.test(c.name) && /^(spine|chest|neck|head|upperArm|forearm|hand|fingers|thigh|shin|foot|toe)/.test(c.name));
    const dir = kid ? kid.getWorldPosition(new THREE.Vector3()).sub(wp).normalize() : null;
    // secondary axis for twist: the thumb for hands, world up for feet/toes, world forward for everything else
    const th = /^hand/.test(o.name) ? o.children.find((c) => /^thumb/.test(c.name)) : null;
    const sec = th ? th.getWorldPosition(new THREE.Vector3()).sub(wp).normalize() : /^(foot|toe)/.test(o.name) ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    m.set(o.name, { o, wq, wp, dir, sec, lq: o.quaternion.clone(), lp: o.position.clone(), parent: o.parent?.name });
  });
  _rt.set(rootObj, m); return m;
}
const _clipCache = new Map();
function retarget(name, entry, target, key) {
  const ck = name + '|' + key;
  if (_clipCache.has(ck)) return _clipCache.get(ck);
  const src = restInfo(entry.rig), dst = restInfo(target), clip = entry.clip;
  // identical rest (same rig): use as is, only rescale the hips translation
  const hipS = src.get('hips'), hipD = dst.get('hips');
  const hs = hipS && hipD ? hipD.wp.y / hipS.wp.y : 1;
  let same = true;
  for (const [n, d] of dst) { const s = src.get(n); if (s && (s.lq.angleTo(d.lq) > 1e-3)) { same = false; break; } }
  let out;
  if (same) {
    out = clip.clone();
    for (const tr of out.tracks) if (/\.position$/.test(tr.name)) { const v = tr.values, b = tr.name.startsWith('hips') ? hipS.lp : null; if (b) for (let i = 0; i < v.length; i += 3) { v[i] = hipD.lp.x + (v[i] - b.x) * hs; v[i + 1] = hipD.lp.y + (v[i + 1] - b.y) * hs; v[i + 2] = hipD.lp.z + (v[i + 2] - b.z) * hs; } }
    out.tracks = out.tracks.filter((tr) => !/\.scale$/.test(tr.name) && (!/\.position$/.test(tr.name) || tr.name.startsWith('hips')));
  } else {
    // sample every rotation track at the union of key times, do FK on the source rest hierarchy, solve target locals
    const times = [...new Set(clip.tracks.flatMap((t) => [...t.times]))].sort((a, b) => a - b);
    const rotT = new Map(clip.tracks.filter((t) => /\.quaternion$/.test(t.name)).map((t) => [t.name.split('.')[0], t]));
    const posT = clip.tracks.find((t) => t.name === 'hips.position');
    const order = [...dst.keys()].filter((n) => src.has(n));
    const A = new Map();
    const basis = (d, s) => { const e1 = d.clone(), e2 = s.clone().addScaledVector(e1, -s.dot(e1)); if (e2.lengthSq() < 1e-4) return null; e2.normalize(); const e3 = e1.clone().cross(e2); return new THREE.Matrix4().makeBasis(e1, e2, e3); };
    for (const n of order) {
      const s = src.get(n), d = dst.get(n);
      if (!s.dir || !d.dir) { A.set(n, new THREE.Quaternion()); continue; }
      const Bs = basis(s.dir, s.sec), Bt = basis(d.dir, d.sec);
      A.set(n, Bs && Bt ? new THREE.Quaternion().setFromRotationMatrix(Bs.multiply(Bt.transpose())) : new THREE.Quaternion().setFromUnitVectors(d.dir, s.dir));
    }
    const vals = new Map(order.map((n) => [n, new Float32Array(times.length * 4)])), hv = new Float32Array(times.length * 3);
    const q = new THREE.Quaternion(), tmp = new Float32Array(4), Ws = new Map(), Wt = new Map();
    const srcRootQ = src.get('hips')?.o.parent?.getWorldQuaternion(new THREE.Quaternion()) || new THREE.Quaternion();
    const dstRootQ = dst.get('hips')?.o.parent?.getWorldQuaternion(new THREE.Quaternion()) || new THREE.Quaternion();
    times.forEach((tm, k) => {
      Ws.clear(); Wt.clear();
      for (const n of order) {
        const s = src.get(n), d = dst.get(n), tr = rotT.get(n);
        if (tr) { const it = tr.createInterpolant(); it.evaluate(tm); tmp.set(it.resultBuffer); q.fromArray(tmp); } else q.copy(s.lq);
        const ps = Ws.get(s.parent) || (s.parent === 'hips' ? null : null);
        const wsp = Ws.get(s.parent) || (src.get(s.parent) ? src.get(s.parent).wq : srcRootQ);
        const ws = wsp.clone().multiply(q); Ws.set(n, ws);
        const D = ws.clone().multiply(s.wq.clone().invert());
        const wt = D.multiply(A.get(n)).multiply(d.wq);
        Wt.set(n, wt);
        const wtp = Wt.get(d.parent) || (dst.get(d.parent) ? dst.get(d.parent).wq : dstRootQ);
        const lt = wtp.clone().invert().multiply(wt);
        lt.toArray(vals.get(n), k * 4);
      }
      if (posT && hipS && hipD) { const it = posT.createInterpolant(); it.evaluate(tm); const r = it.resultBuffer; hv[k * 3] = hipD.lp.x + (r[0] - hipS.lp.x) * hs; hv[k * 3 + 1] = hipD.lp.y + (r[1] - hipS.lp.y) * hs; hv[k * 3 + 2] = hipD.lp.z + (r[2] - hipS.lp.z) * hs; }
    });
    const tracks = order.filter((n) => rotT.has(n) || A.get(n).w < 0.9999).map((n) => new THREE.QuaternionKeyframeTrack(n + '.quaternion', times, vals.get(n)));
    if (posT) tracks.push(new THREE.VectorKeyframeTrack('hips.position', times, hv));
    out = new THREE.AnimationClip(clip.name, clip.duration, tracks);
  }
  _clipCache.set(ck, out); return out;
}

// ---------------------------------------------------------------------------------------------------------------
// assembly
// ---------------------------------------------------------------------------------------------------------------
const REGIONS = ['head', 'neck', 'chest', 'belly', 'pelvis', 'upperarm', 'forearm', 'hand', 'thigh', 'shin', 'foot'];
const _maskGeo = new Map();
function maskedGeometry(geo, hidden, key) {
  if (!hidden.size) return geo;
  const ck = geo.uuid + key;
  if (_maskGeo.has(ck)) return _maskGeo.get(ck);
  const reg = geo.attributes._region, idx = geo.index;
  if (!reg || !idx) return geo;
  const hid = new Uint8Array(REGIONS.length); for (const r of hidden) { const i = REGIONS.indexOf(r); if (i >= 0) hid[i] = 1; }
  const out = [];
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
    if (hid[Math.round(reg.getX(a))] && hid[Math.round(reg.getX(b))] && hid[Math.round(reg.getX(c))]) continue;
    out.push(a, b, c);
  }
  const g = geo.clone(); g.setIndex(out); _maskGeo.set(ck, g); return g;
}
const lodOf = (name) => { const m = /_LOD(\d)/.exec(name || ''); return m ? +m[1] : -1; };
const lodOfMesh = (o) => { const kp = o.parent && !o.parent.isBone ? lodOf(o.parent.name) : -1; return kp >= 0 ? kp : lodOf(o.name); }; // multi-primitive: the node (group) name is authoritative
const partName = (m) => (m.parent && !m.parent.isBone && lodOf(m.parent.name) >= 0 ? m.parent.name + '__' + m.name : m.name);
/** NaN-safe normals (a degenerate triangle must never become an infinite outline spike) */
function sanitize(geo) { const n = geo.attributes.normal; if (!n || geo.userData.san) return; geo.userData.san = true; for (let i = 0; i < n.count; i++) if (!Number.isFinite(n.getX(i) + n.getY(i) + n.getZ(i))) n.setXYZ(i, 0, 1, 0); }

// one GPU texture per shared image uri (ship.mjs moves atlases to ../tex/<sha1>.*; several parts reference the same file)
const _texShare = new Map();
function shareTex(gltf, tex) {
  if (!tex) return tex;
  const a = gltf.parser.associations.get(tex), J = gltf.parser.json;
  const uri = a && a.textures != null ? J.images?.[J.textures[a.textures].source]?.uri : null;
  if (!uri) return tex;
  const key = uri + '|' + tex.wrapS + tex.wrapT + tex.flipY;
  if (!_texShare.has(key)) _texShare.set(key, tex);
  return _texShare.get(key);
}
function shareMaps(gltf, mat) { for (const k of ['map', 'emissiveMap', 'normalMap', 'aoMap', 'alphaMap']) if (mat[k]) mat[k] = shareTex(gltf, mat[k]); return mat; }

/** Clone a loaded part, rebind its skinned meshes to the hero skeleton (grafting unknown bones), attach rigid parts to sockets. */
function attachPart(gltf, hero) {
  const scene = gltf.scene.clone(true);
  scene.updateMatrixWorld(true);
  const meshes = [], rigid = [];
  const byName = hero.bones;
  scene.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); else if (o.isMesh) rigid.push(o); });
  // graft extra bones (hair chains, cape) under their named parent, keeping the part's local rest transform
  const grafted = [];
  for (const m of meshes) for (const b of m.skeleton.bones) {
    if (byName.has(b.name)) continue;
    const par = byName.get(b.parent?.name) || hero.armature;
    const nb = new THREE.Bone(); nb.name = b.name; nb.position.copy(b.position); nb.quaternion.copy(b.quaternion); nb.scale.copy(b.scale);
    par.add(nb); byName.set(b.name, nb); grafted.push(nb);
  }
  hero.armature.updateMatrixWorld(true);
  const ev = [];
  scene.traverse((o) => { const e = parseEv(o); if (e) ev.push(e); });
  for (const m of meshes) {
    const src = m.skeleton;
    const bones = src.bones.map((b) => byName.get(b.name));
    // bind against the HERO rest pose: inv' = heroRest^-1 * partRest * partInv (robust to rig/proportion updates and to
    // quantization transforms baked into the part's inverse bind matrices)
    const inv = src.bones.map((b, i) => new THREE.Matrix4().copy(bones[i].matrixWorld).invert().multiply(b.matrixWorld).multiply(src.boneInverses[i]));
    const mats = (Array.isArray(m.material) ? m.material : [m.material]).map((x) => shareMaps(gltf, x.clone()));
    const mesh = new THREE.SkinnedMesh(m.geometry, Array.isArray(m.material) ? mats : mats[0]);
    mesh.name = partName(m); mesh.userData = { ...m.userData }; sanitize(m.geometry);
    hero.armature.parent.add(mesh); mesh.bind(new THREE.Skeleton(bones, inv), m.bindMatrix.clone());
    if (m.morphTargetInfluences) { mesh.morphTargetInfluences = [...m.morphTargetInfluences]; mesh.morphTargetDictionary = m.morphTargetDictionary; }
    hero.meshes.push(mesh);
    if (mesh.morphTargetDictionary && 'blinkL' in mesh.morphTargetDictionary) hero.morph.push(mesh);
  }
  // rigid parts: modeller's convention = node extras ev {socket, sockRest?}; socket-local (identity) unless sockRest is given
  for (const o of rigid) {
    let e = null; for (let p = o; p && !e; p = p.parent) e = parseEv(p);
    const sockName = e?.socket || o.userData.socket || 'sock_handR';
    const sock = byName.get(sockName) || byName.get('handR');
    const mesh = o.clone(); mesh.name = partName(o); mesh.matrixAutoUpdate = true;
    mesh.material = Array.isArray(o.material) ? o.material.map((x) => shareMaps(gltf, x.clone())) : shareMaps(gltf, o.material.clone());
    if (e?.sockRest) new THREE.Matrix4().fromArray(e.sockRest).invert().multiply(o.matrixWorld).decompose(mesh.position, mesh.quaternion, mesh.scale);
    else if (e?.socket) { // socket-local authoring: the node's own transform (grip offset + quantization scale) IS the placement
      new THREE.Matrix4().copy(scene.matrixWorld).invert().multiply(o.matrixWorld).decompose(mesh.position, mesh.quaternion, mesh.scale);
    } else sock.matrixWorld.clone().invert().multiply(o.matrixWorld).decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.userData.outlineW = S.OUTLINE.weapon;
    sock.add(mesh); hero.meshes.push(mesh); hero.rigid.push(mesh);
  }
  if (ev.some((e) => e.castShadow === false)) for (const m of hero.meshes.slice(hero.meshes.length - meshes.length - rigid.length)) { m.userData.noShadow = true; m.userData.noMerge = true; }
  if (ev.some((e) => e.kind === 'head')) { hero.headPart = true; for (const m of hero.meshes.slice(hero.meshes.length - meshes.length - rigid.length)) if (m.isSkinnedMesh) m.userData.lod0Only = true; }
  for (const e of ev) for (const n of e.hideMeshes || []) hero.hideMeshes.add(n);
  const hides = [gltf.scene.userData?.hides, gltf.parser?.json?.scenes?.[0]?.extras?.hides, ...meshes.map((m) => m.userData.hides), ...ev.map((e) => e.hides)].flat().filter(Boolean);
  for (const h of hides) hero.hidden.add(h);
  return { ev };
}


// ---------------------------------------------------------------------------------------------------------------
// draw-call merging: every LOD's body + gear + hair + weapons become ONE SkinnedMesh with one group per material role
// (skin, hair, soft = cloth/leather/wood, metal = steel/gold/bronze, gem). Vertices are baked into the hero's rest model
// space (identity bind), material colours are baked into vertex colours, and an untextured part that shares a bucket
// with a texture samples a white band appended to that texture (atlas). One outline hull per merged mesh.
// The sculpted head (morph targets) and the face decals stay separate.
// ---------------------------------------------------------------------------------------------------------------
const _whiteBand = new Map();
function bandTexture(tex) { // the map + 8 white rows at the bottom (flipY=false: v grows downward)
  if (_whiteBand.has(tex.uuid)) return _whiteBand.get(tex.uuid);
  const img = tex.image, w = img.width, h = img.height, cv = document.createElement('canvas');
  cv.width = w; cv.height = h + 8; const x = cv.getContext('2d'); x.drawImage(img, 0, 0); x.fillStyle = '#fff'; x.fillRect(0, h, w, 8);
  const t = new THREE.CanvasTexture(cv); t.flipY = tex.flipY; t.colorSpace = tex.colorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  const r = { tex: t, k: h / (h + 8), white: (h + 4) / (h + 8) }; _whiteBand.set(tex.uuid, r); return r;
}
const _packs = new Map();
/** pack several maps side by side (+ a white band) into one canvas texture; returns { tex, rect: Map(map -> [u0, uScale, vScale]), white } */
function packTextures(maps) {
  const key = maps.map((m) => m.uuid).join('|');
  if (_packs.has(key)) return _packs.get(key);
  const H = Math.max(...maps.map((m) => m.image.height)), W = maps.reduce((s, m) => s + m.image.width, 0);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H + 8; const x = cv.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H + 8);
  const rect = new Map(); let u = 0;
  for (const m of maps) { x.drawImage(m.image, u, 0); rect.set(m, [u / W, m.image.width / W, m.image.height / (H + 8)]); u += m.image.width; }
  const t = new THREE.CanvasTexture(cv); t.flipY = maps[0].flipY; t.colorSpace = maps[0].colorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter;
  const r = { tex: t, rect, white: (H + 4) / (H + 8) }; _packs.set(key, r); return r;
}
function roleBucket(mat) {
  const r = S.gltfRole(mat);
  return r === 'skin' ? 'skin' : r === 'hair' ? 'hair' : r === 'face' ? null : r === 'gem' || r === 'glow' ? 'gem' : r === 'metal' || r === 'gold' ? 'metal' : 'soft';
}
const _m4 = new THREE.Matrix4(), _m4b = new THREE.Matrix4(), _n3 = new THREE.Matrix3(), _mv = new THREE.Vector3(), _vn = new THREE.Vector3(), _c = new THREE.Color();
function mergeLod(srcs, boneList, name) {
  const bIdx = new Map(boneList.map((b, i) => [b, i]));
  const P = [], N = [], UV = [], C = [], SI = [], SW = [];
  const buckets = new Map(); // key -> { role, map, tris: [[a,b,c,uvFix]], mats: [] }
  let base = 0;
  for (const m of srcs) {
    const g = m.geometry, pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, col = g.attributes.color, n = pos.count;
    const skinned = m.isSkinnedMesh, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const mats = [m.material].flat();
    let rigidM = null, rigidB = 0;
    if (!skinned) { rigidM = m.matrixWorld.clone(); let p = m.parent; while (p && !bIdx.has(p)) p = p.parent; rigidB = bIdx.get(p) ?? 0; }
    // material colour per vertex: from the group that uses it
    const vmat = new Int16Array(n).fill(0);
    const groups = g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : n, materialIndex: 0 }];
    for (const gr of groups) for (let i = gr.start; i < gr.start + gr.count; i++) vmat[g.index ? g.index.getX(i) : i] = gr.materialIndex;
    for (let i = 0; i < n; i++) {
      if (skinned) { // rest position in model space: sum_k w_k * boneRest_k * inv_k * bindMatrix
        _m4.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (!w) continue; const b = m.skeleton.bones[si.getComponent(i, k)]; _m4b.multiplyMatrices(b.matrixWorld, m.skeleton.boneInverses[si.getComponent(i, k)]).multiply(m.bindMatrix); for (let e = 0; e < 16; e++) _m4.elements[e] += w * _m4b.elements[e]; }
      } else _m4.copy(rigidM);
      _mv.fromBufferAttribute(pos, i).applyMatrix4(_m4); P.push(_mv.x, _mv.y, _mv.z);
      _n3.getNormalMatrix(_m4); if (nor) _vn.fromBufferAttribute(nor, i).applyMatrix3(_n3).normalize(); else _vn.set(0, 1, 0);
      if (!Number.isFinite(_vn.x)) _vn.set(0, 1, 0); N.push(_vn.x, _vn.y, _vn.z);
      UV.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
      const mt = mats[vmat[i]] || mats[0]; _c.copy(mt.color || _c.setRGB(1, 1, 1)); if (col) { _c.r *= col.getX(i); _c.g *= col.getY(i); _c.b *= col.getZ(i); } C.push(_c.r, _c.g, _c.b);
      if (skinned) { for (let k = 0; k < 4; k++) { SI.push(bIdx.get(m.skeleton.bones[si.getComponent(i, k)]) ?? 0); SW.push(sw.getComponent(i, k)); } }
      else { SI.push(rigidB, 0, 0, 0); SW.push(1, 0, 0, 0); }
    }
    for (const gr of groups) {
      const mt = mats[gr.materialIndex] || mats[0], role = roleBucket(mt); if (!role) continue;
      const map = mt.map || null, key = role + (role === 'hair' || role === 'skin' ? '' : '') ;
      let B = buckets.get(key); if (!B) buckets.set(key, (B = { role, maps: new Set(), tris: [], mats: [] }));
      if (map) B.maps.add(map); B.mats.push(mt);
      for (let i = gr.start; i < gr.start + gr.count; i++) B.tris.push(base + (g.index ? g.index.getX(i) : i), map);
    }
    base += n;
  }
  // buckets with 2+ different maps: split per map (rare: keeps correctness, costs a material)
  const final = [];
  for (const B of buckets.values()) {
    if (B.maps.size <= 1) { final.push(B); continue; }
    let inRange = true; for (let k = 0; k < B.tris.length && inRange; k += 2) if (B.tris[k + 1]) { const u = UV[B.tris[k] * 2], v = UV[B.tris[k] * 2 + 1]; if (u < -0.001 || u > 1.001 || v < -0.001 || v > 1.001) inRange = false; }
    if (inRange && [...B.maps].every((m) => m.image)) { B.pack = packTextures([...B.maps]); final.push(B); continue; }
    let first = true;
    for (const mp of B.maps) { const tris = []; for (let k = 0; k < B.tris.length; k += 2) if (B.tris[k + 1] === mp || (first && !B.tris[k + 1])) tris.push(B.tris[k], B.tris[k + 1]); final.push({ role: B.role, maps: new Set([mp]), tris, mats: B.mats.filter((x) => x.map === mp) }); first = false; }
  }
  const index = [], geo = new THREE.BufferGeometry(), mats = [], fixed = new Uint8Array(base);
  final.forEach((B, gi) => {
    const map = [...B.maps][0] || null;
    let band = null;
    const src = B.tris;
    const hasPlain = src.some((v, k) => k % 2 === 1 && !v);
    if (B.pack) band = B.pack;
    else if (map && hasPlain && map.image) band = bandTexture(map);
    const start = index.length;
    for (let k = 0; k < src.length; k += 2) {
      const vi = src[k], textured = src[k + 1];
      index.push(vi);
      if (band && !fixed[vi]) { fixed[vi] = 1;
        if (B.pack && textured) { const r = band.rect.get(textured); UV[vi * 2] = r[0] + UV[vi * 2] * r[1]; UV[vi * 2 + 1] *= r[2]; }
        else if (textured) UV[vi * 2 + 1] *= band.k; else { UV[vi * 2] = 0.002; UV[vi * 2 + 1] = band.white; } }
      else if (!map && !fixed[vi]) { fixed[vi] = 1; }
    }
    geo.addGroup(start, index.length - start, gi);
    const m0 = B.mats[0];
    const mt = new THREE.MeshStandardMaterial({ name: { skin: 'skin_merged', hair: 'hair_merged', soft: 'cloth_merged', metal: 'metal_merged', gem: 'gem_merged' }[B.role], color: 0xffffff, vertexColors: true,
      map: band ? band.tex : map, metalness: B.role === 'metal' ? 1 : 0, roughness: m0.roughness ?? 0.6, emissive: m0.emissive?.clone?.() ?? new THREE.Color(0), emissiveIntensity: m0.emissiveIntensity ?? 1, emissiveMap: B.role === 'gem' ? m0.emissiveMap || null : null });
    mt.userData = { ...m0.userData };
    if (mt.map && !band) { mt.map.anisotropy = 8; }
    mats.push(mt);
  });
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  geo.setIndex(index);
  const mesh = new THREE.SkinnedMesh(geo, mats); mesh.name = name;
  return mesh;
}
function mergeHero(model, hero, list) {
  model.updateMatrixWorld(true);
  const boneList = [...hero.bones.values()];
  const out = [];
  for (let k = 0; k < 3; k++) {
    const srcs = list.filter((m) => { const l = m.userData.lod0Only ? 0 : lodOfMesh(m); if (m.userData.noMerge || m.morphTargetInfluences) return false; return l === k || (l === -1 && !(k === 2 && hero.rigid.includes(m))); })
      .filter((m) => !(k === 2 && hero.rigid.includes(m)));
    if (!srcs.length) continue;
    const mm = mergeLod(srcs, boneList, `Hero_LOD${k}`); mm.userData.srcs = srcs.map((m) => m.name + ":" + Math.round((m.geometry.index ? m.geometry.index.count : 0) / 3));
    hero.armature.parent.add(mm);
    mm.bind(new THREE.Skeleton(boneList, boneList.map((b) => b.matrixWorld.clone().invert())), new THREE.Matrix4());
    out.push(mm);
  }
  const used = new Set(list.filter((m) => !m.userData.noMerge && !m.morphTargetInfluences));
  for (const m of used) m.parent?.remove(m);
  return out;
}


// ---------------------------------------------------------------------------------------------------------------
// proportion study (character art, owner 12-18: "lanky"): rest-pose re-proportioning of the WHOLE assembled hero
// (base + outfit + hair + headgear) by bone: lengths along each bone, limb girth across it, uniform head / hand / foot
// scale. Only rest positions change (no bone scale -> no shear in animation); every skinned vertex is re-blended with
// its own weights, so all parts follow without remodelling. look.proportion = 'A' | 'B' | 'C' (null = current v3).
// ---------------------------------------------------------------------------------------------------------------
export const PROPORTIONS = {
  //    heads  head  neck  shin/thigh crotch%  hand  foot  girth: upperArm/forearm/thigh/shin (m | f)       f hips
  A: { N: 5.0, H: 1.15, neck: 0.7, sr: 0.9, crotch: 0.45, hand: 1.1, foot: 1.1, gm: [1.2, 1.2, 1.05, 1.15], gf: [1.35, 1.4, 1.05, 1.25], hipF: 1.06 },
  B: { N: 4.6, H: 1.22, neck: 0.6, sr: 0.88, crotch: 0.45, hand: 1.18, foot: 1.15, gm: [1.3, 1.3, 1.1, 1.2], gf: [1.45, 1.5, 1.1, 1.3], hipF: 1.08 },
  C: { N: 4.2, H: 1.3, neck: 0.5, sr: 0.86, crotch: 0.45, hand: 1.25, foot: 1.2, gm: [1.4, 1.35, 1.15, 1.25], gf: [1.55, 1.6, 1.15, 1.35], hipF: 1.1 },
};
export let DEFAULT_PROPORTION = 'B'; // owner's pick from the proportion study (12-18): B = 4.6 heads (null = v3 as modelled)
export function setDefaultProportion(k) { DEFAULT_PROPORTION = k || null; }
/** standing height of a glTF hero (crown) for a look: v3 base 2.36 / 2.27, re-solved by the proportion variant (nameplates, camera target) */
export function heroHeight(look = {}) {
  const g = look.gender === 'f' || look.fem ? 'f' : 'm', k = look.proportion !== undefined ? look.proportion : DEFAULT_PROPORTION, P = PROPORTIONS[k], LM = LANDMARKS[g];
  return P ? P.N * (LM.crown - LM.chin) * P.H : LM.crown;
}
const LANDMARKS = { m: { chin: 1.972, crown: 2.36, crotchDrop: 0.064 }, f: { chin: 1.895, crown: 2.27, crotchDrop: 0.07 } };
function reproportion(hero, meshes, key, g) {
  const P = PROPORTIONS[key]; if (!P) return null;
  const LM = LANDMARKS[g], B = hero.bones, get = (n) => B.get(n);
  const arm = hero.armature; arm.updateMatrixWorld(true);
  const wp = (n) => get(n)?.getWorldPosition(new THREE.Vector3());
  const yFoot = wp('footL').y, yKnee = wp('shinL').y, yThigh = wp('thighL').y, yHips = wp('hips').y, yNeck = wp('neck').y, yHead = wp('head').y;
  // ---- solve the vertical layout for the target head count ----
  const headH = (LM.crown - LM.chin) * P.H, T = P.N * headH, chin = T - headH;
  const neckLen = (yHead - yNeck) * P.neck, yNeck2 = chin - neckLen - (LM.chin - yHead) * P.H;
  const yThigh2 = P.crotch * T + LM.crotchDrop, yFoot2 = yFoot * P.foot;
  const thigh2 = (yThigh2 - yFoot2) / (1 + P.sr), shin2 = thigh2 * P.sr;
  const sTh = thigh2 / (yThigh - yKnee), sSh = shin2 / (yKnee - yFoot);
  const yHips2 = yThigh2 + (yHips - yThigh), sT = (yNeck2 - yHips2) / (yNeck - yHips), sA = sT * 0.97;
  const G = g === 'f' ? P.gf : P.gm;
  const bones = []; arm.traverse((o) => { if (o.isBone) bones.push(o); });
  const M0 = new Map(bones.map((b) => [b, b.matrixWorld.clone()]));
  // ---- per-bone spec: L = length along own axis (scales children's axial offset), U = uniform subtree scale, G = girth ----
  const spec = new Map(); const setS = (n, o) => { const b = get(n); if (b) spec.set(b, o); };
  for (const n of ['hips', 'spine', 'chest']) setS(n, { L: sT, G: 1, Gx: n === 'hips' && g === 'f' ? P.hipF : 1 });
  setS('neck', { L: P.neck, G: 1.1 });
  for (const s of 'LR') {
    setS('upperArm' + s, { L: sA, G: G[0] }); setS('forearm' + s, { L: sA, G: G[1] });
    setS('thigh' + s, { L: sTh, G: G[2] }); setS('shin' + s, { L: sSh, G: G[3] });
  }
  const uniform = new Map(); const uni = (n, u) => { const b = get(n); if (b) b.traverse((o) => { if (o.isBone) uniform.set(o, u); }); };
  uni('head', P.H); for (const s of 'LR') { uni('hand' + s, P.hand); uni('foot' + s, P.foot); }
  // bone axis (local): toward its first chain child
  const NEXT = { hips: 'spine', spine: 'chest', chest: 'neck', neck: 'head', upperArm: 'forearm', forearm: 'hand', thigh: 'shin', shin: 'foot' };
  const axis = (b) => { const base = b.name.replace(/[LR]$/, ''), want = NEXT[base] ? NEXT[base] + (b.name.match(/[LR]$/)?.[0] || '') : null;
    const k = b.children.find((c) => c.isBone && c.name === want) || b.children.find((c) => c.isBone && !/^(sock_|hair|cape)/.test(c.name) && c.position.lengthSq() > 1e-8);
    return k ? k.position.clone().normalize() : new THREE.Vector3(0, 1, 0); };
  // ---- new rest positions ----
  for (const b of bones) {
    const p = b.parent; if (!p || !p.isBone) continue;
    if (uniform.has(p)) { b.position.multiplyScalar(uniform.get(p)); continue; }
    const sp = spec.get(p); if (!sp) continue;
    if (/^thigh/.test(b.name)) { if (sp.Gx && sp.Gx !== 1) b.position.x *= sp.Gx; continue; }   // hip sockets keep their width
    if (/^(cape|sock_)/.test(b.name) && p.name !== 'hips') continue;
    const a = axis(p), d = b.position.dot(a); b.position.addScaledVector(a, d * (sp.L - 1));
  }
  // hips (root): drop to the new pelvis height (world y)
  { const h = get('hips'), w = h.getWorldPosition(new THREE.Vector3()); w.y = yHips2; h.position.copy(h.parent.worldToLocal(w)); }
  arm.updateMatrixWorld(true);
  // ---- per-bone vertex transforms T = M1 * S * M0^-1 ----
  const Tm = new Map();
  for (const b of bones) {
    const S0 = new THREE.Matrix4();
    if (uniform.has(b)) S0.makeScale(uniform.get(b), uniform.get(b), uniform.get(b));
    else if (spec.has(b)) { const sp = spec.get(b), a = axis(b), Gg = sp.G, L = sp.L;
      const e = a.toArray(), m = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m.push((i === j ? Gg : 0) + (L - Gg) * e[i] * e[j]);
      S0.set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1);
      if (sp.Gx && sp.Gx !== 1) S0.premultiply(new THREE.Matrix4().makeScale(sp.Gx, 1, 1)); }
    Tm.set(b, new THREE.Matrix4().copy(b.matrixWorld).multiply(S0).multiply(M0.get(b).clone().invert()));
  }
  // ---- re-blend every skinned mesh (geometry cloned: the source cache is shared between heroes) ----
  const v = new THREE.Vector3(), acc = new THREE.Vector3(), nv = new THREE.Vector3(), nacc = new THREE.Vector3(), tmp = new THREE.Matrix4(), lin = new THREE.Matrix3();
  for (const m of meshes) {
    if (!m.isSkinnedMesh) continue;
    const geo = m.geometry.clone(), pos = geo.attributes.position, nrm = geo.attributes.normal, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
    const sk = m.skeleton, BM = m.bindMatrix, BMi = m.bindMatrixInverse.clone();
    const W0 = sk.bones.map((b, i) => new THREE.Matrix4().copy(M0.get(b) || b.matrixWorld).multiply(sk.boneInverses[i]).multiply(BM)); // rest, mesh-local -> world
    const W1 = sk.bones.map((b, i) => new THREE.Matrix4().copy(Tm.get(b) || new THREE.Matrix4()).multiply(W0[i]));
    const out = new Float32Array(pos.count * 3), outN = nrm ? new Float32Array(nrm.count * 3) : null;
    const morphs = geo.morphAttributes.position || [];
    const outM = morphs.map((a) => new Float32Array(a.count * 3));
    for (let i = 0; i < pos.count; i++) {
      acc.set(0, 0, 0); nacc.set(0, 0, 0);
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (!w) continue; const bi = si.getComponent(i, k);
        v.fromBufferAttribute(pos, i).applyMatrix4(W1[bi]); acc.addScaledVector(v, w);
        if (nrm) { lin.setFromMatrix4(W1[bi]); nv.fromBufferAttribute(nrm, i).applyMatrix3(lin); nacc.addScaledVector(nv, w); } }
      acc.applyMatrix4(BMi); out[i * 3] = acc.x; out[i * 3 + 1] = acc.y; out[i * 3 + 2] = acc.z;
      if (nrm) { lin.setFromMatrix4(BMi); nacc.applyMatrix3(lin).normalize(); outN[i * 3] = nacc.x; outN[i * 3 + 1] = nacc.y; outN[i * 3 + 2] = nacc.z; }
      for (let t = 0; t < morphs.length; t++) { acc.set(0, 0, 0);
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (!w) continue; lin.setFromMatrix4(W1[si.getComponent(i, k)]); v.fromBufferAttribute(morphs[t], i).applyMatrix3(lin); acc.addScaledVector(v, w); }
        lin.setFromMatrix4(BMi); acc.applyMatrix3(lin); outM[t][i * 3] = acc.x; outM[t][i * 3 + 1] = acc.y; outM[t][i * 3 + 2] = acc.z; }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
    if (nrm) geo.setAttribute('normal', new THREE.BufferAttribute(outN, 3));
    if (morphs.length) geo.morphAttributes.position = outM.map((a) => new THREE.BufferAttribute(a, 3));
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    m.geometry = geo;
    m.bind(new THREE.Skeleton(sk.bones, sk.bones.map((b) => new THREE.Matrix4().copy(b.matrixWorld).invert())), BM);
  }
  return { height: T, headH, legK: (thigh2 + shin2) / ((yThigh - yKnee) + (yKnee - yFoot)) };
}


// ---- perf (char art v4): models.js weapons/shields are 8-15 meshes with one material each -> merge the static parts per
// material look (colour/emissive/map/blend), keep animated pivots (userData.spinObjs), sprites, trails and edge FX separate;
// small parts stop casting shadows. Typically 14 -> 3-5 draws per weapon (x2 with shadows).
const _mk = (m) => [m.type, m.color?.getHex(), m.emissive?.getHex(), +(m.emissiveIntensity ?? 0).toFixed(2), m.map?.uuid, m.transparent, +(m.opacity ?? 1).toFixed(2), m.side, m.blending, m.vertexColors, m.flatShading, +(m.metalness ?? 0).toFixed(2), +(m.roughness ?? 0).toFixed(2), JSON.stringify(m.userData?.toon || '')].join('|');
export function mergeWeaponStatic(root) {
  const skip = new Set(); root.traverse((o) => { for (const a of o.userData?.spinObjs || []) a.traverse((x) => skip.add(x)); });
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), groups = new Map(), _s = new THREE.Sphere();
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || skip.has(o) || Array.isArray(o.material) || o.morphTargetInfluences || o.userData.isOutline || !o.visible) return;
    if (o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender || o.material.blending === THREE.AdditiveBlending) return;
    const k = _mk(o.material); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o);
  });
  let saved = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const need = ['position', 'normal', ...(list[0].material.map ? ['uv'] : []), ...(list[0].material.vertexColors ? ['color'] : [])];
    const geos = [];
    for (const o of list) {
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const n of Object.keys(g.attributes)) if (!need.includes(n)) g.deleteAttribute(n);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (need.some((n) => !g.attributes[n])) { geos.length = 0; break; }
      g.morphAttributes = {}; g.clearGroups();
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); geos.push(g);
    }
    if (geos.length !== list.length) continue;
    const merged = mergeGeometries(geos, false); if (!merged) continue;
    const mm = new THREE.Mesh(merged, list[0].material); mm.name = 'wMerged'; mm.castShadow = list.some((o) => o.castShadow); mm.receiveShadow = list.some((o) => o.receiveShadow);
    root.add(mm); for (const o of list) o.parent?.remove(o); saved += list.length - 1;
  }
  root.traverse((o) => { if (o.isMesh && o.geometry) { o.geometry.computeBoundingSphere?.(); _s.copy(o.geometry.boundingSphere || _s); if (_s.radius < 0.06) o.castShadow = false; } });
  return saved;
}

async function assemble(look, root) {
  const { g, parts } = heroParts(look);
  const vd = verDir(look); // versioned parts; weapons may fall back to the shared (M2) folder
  const loadAlt = async (p) => { for (const u of [p].flat()) for (const d of /^weapons\//.test(u) && vd ? [vd, ''] : [vd]) { const r = await loadGLB(HERO_DIR + d + u, true); if (r) return r; } return null; };
  const [base, lib, ...loaded] = await Promise.all([loadGLB(basePath(look, g)), animLib(g), ...parts.map(loadAlt)]);
  if (!base) throw new Error('base missing');
  const model = base.scene.clone(true); // SkinnedMesh clones keep pointing at the shared skeleton: rebind below
  model.name = 'glbHero';
  const bones = new Map(); let armature = null;
  model.traverse((o) => { if (o.isBone) bones.set(o.name, o); });
  armature = bones.get('hips')?.parent || model;
  const hero = { bones, armature, meshes: [], rigid: [], morph: [], hidden: new Set(look.hideRegions || []), hideMeshes: new Set() };
  const baseMeshes = [];
  model.traverse((o) => { if (o.isSkinnedMesh) baseMeshes.push(o); });
  for (const m of baseMeshes) { const sk = new THREE.Skeleton(m.skeleton.bones.map((b) => bones.get(b.name)), m.skeleton.boneInverses); m.bind(sk, m.bindMatrix); m.material = m.material.clone(); }
  model.updateMatrixWorld(true);
  loaded.forEach((gl) => gl && attachPart(gl, hero));
  // a part that ships its own head (modeller's face/head_*.glb) hides the base head + decal
  // parts can switch base meshes off by name (modeller's head: hideMeshes ['Face'])
  for (const m of [...baseMeshes]) if (hero.hideMeshes.has(m.name)) { m.parent?.remove(m); baseMeshes.splice(baseMeshes.indexOf(m), 1); }
  // sculpted head (no LODs: morph targets) is a LOD0-only part; LOD1/2 fall back to the base body's head + decal
  const farHidden = new Set([...hero.hidden].filter((r) => !(hero.headPart && (r === 'head' || r === 'neck'))));
  for (const m of baseMeshes) if (/^Body/.test(m.name)) { const hs = lodOf(m.name) === 0 ? hero.hidden : farHidden; m.geometry = maskedGeometry(m.geometry, hs, [...hs].sort().join()); }
  // ---- proportion study (look.proportion) ----
  const propKey = look.proportion !== undefined ? look.proportion : DEFAULT_PROPORTION;
  const prop = propKey ? reproportion(hero, [...baseMeshes, ...hero.meshes], propKey, g) : null;
  root.userData.prop = prop || { height: g === 'f' ? 2.27 : 2.36, headH: g === 'f' ? 0.375 : 0.388 };
  // ---- tint (before toonify; it reads material.color) ----
  const all = [...baseMeshes, ...hero.meshes];
  for (const m of all) for (const mt of [m.material].flat()) {
    const n = (mt.name || '').toLowerCase();
    if (/^(skin|body)/.test(n)) mt.color.setHex(look.skin ?? 0xf8d2b4);
    if (/^hair/.test(n) && look.hair != null) mt.color.setHex(look.hair);
  }
  // sculpted head (modeller): remember the face decal map before toonify; hair sheen colour
  const faceSrc = [];
  for (const m of hero.meshes) for (const mt of [m.material].flat()) {
    const n = (mt.name || '').toLowerCase();
    if (/^(face|eye)/.test(n) && mt.map) faceSrc.push([m, mt]);
    if (/^hair/.test(n) && look.hair != null) mt.userData.toon = { ...(mt.userData.toon || {}), sheenColor: new THREE.Color(look.hair).lerp(new THREE.Color(0xffffff), 0.6).getHex() };
  }
  // sculpted head skin: bake the skin tint into its vertex colours so it shares the merged body's skin material
  for (const m of hero.meshes) if (m.morphTargetInfluences && !Array.isArray(m.material) && S.gltfRole(m.material) === 'skin') {
    const g = m.geometry.clone(), c = m.material.color, n = g.attributes.position.count, src = g.attributes.color, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = (src ? src.getX(i) : 1) * c.r; arr[i * 3 + 1] = (src ? src.getY(i) : 1) * c.g; arr[i * 3 + 2] = (src ? src.getZ(i) : 1) * c.b; }
    g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3)); m.geometry = g; m.material.color.setRGB(1, 1, 1); m.material.vertexColors = true; m.material.name = 'skin_merged';
  }
  // ---- merge to one mesh per LOD (see mergeHero) ----
  const faceMesh0 = baseMeshes.find((m) => m.name === 'Face');
  if (faceMesh0) faceMesh0.userData.noMerge = true;
  for (const [m] of faceSrc) m.userData.noMerge = true;
  let mergedList = null;
  if (look.merge !== false) {
    const keep = all.filter((m) => m.userData.noMerge || m.morphTargetInfluences);
    const merged = mergeHero(model, hero, all);
    all.length = 0; all.push(...merged, ...keep); mergedList = merged;
    hero.rigid = []; // weapons are inside the merged meshes now (LOD2 merge has none)
  }
  // LOD1/2 meshes get no outline hulls (outlines are a near-only detail anyway)
  for (const m of all) if (lodOf(m.name) > 0) m.userData.noOutline = true;
  model.userData.lod = { detail: [] };
  S.toonifyGLTF(model, { outline: look.outline === false ? false : S.OUTLINE.hero, height: g === 'f' ? 2.27 : 2.36 });
  // procedural weapon/shield on the hand sockets, after the merge + toonify: they keep their own materials, halo and animated parts
  const wObjs = [], wFx = [];
  if (!look.weaponGLB && !look.glbWeapons) try { for (const { obj, socket, fallback, kind } of MODELS.glbWeaponParts?.(look) || []) { const b = bones.get(socket) || bones.get(fallback) || bones.get('handR'); if (b) { b.add(obj); mergeWeaponStatic(obj); obj.userData.kind = kind; wObjs.push(obj); obj.traverse((o) => { if (o.isSprite || o.isPoints || (o.isMesh && o.material?.blending === THREE.AdditiveBlending)) { wFx.push(o); o.castShadow = false; } }); obj.traverse((o) => { if (o.isMesh || o.isSprite) o.frustumCulled = false; if (!look.mainHero || o.userData.isOutline) o.castShadow = false; }); } } } catch (e) { console.warn('[assets] weapon', e); }
  // character art v4 review: turn the shield 0.6 rad edge-out on the arm so the outfit reads from the front (shield mesh: weapon artist)
  // ... and tilt the mage staff 0.4 rad outward: idle_mage holds it upright beside the head, and in 3/4 views its head crossed the face
  if ((look.style || CLS_OF_ARMOR[look.armor]) === 'mage') model.traverse((o) => { if (o.name === 'procWeapon' && !o.userData.angled) { o.rotateOnAxis(new THREE.Vector3(1, 0, 0), 0.4); o.userData.angled = 1; } });
  model.traverse((o) => { if (o.name === 'procShield' && !o.userData.angled) { o.rotateOnAxis(new THREE.Vector3(0, 0, 1), -0.6); o.userData.angled = 1; } });
  // face decal: S.faceTex (anime eyes, 4 expression rows), one texture clone per hero for blinking
  const faceMesh = baseMeshes.find((m) => m.name === 'Face');
  let faceTex = null, faceMat = null;
  const cls0 = look.style || CLS_OF_ARMOR[look.armor] || 'fighter', CP0 = S.CLASS_PAL[cls0] || {};
  const iris = look.eyes ?? CP0.eyes?.[0] ?? 0x3aa8ff, brow = look.brow ?? new THREE.Color(look.hair ?? 0x5a3020).multiplyScalar(0.6).getHex();
  for (const [m, mt] of faceSrc) { // modeller's face decal: tintable iris/brow shader, expression rows + morphs
    const fm = faceMaterial(S, mt.map, { iris, brow }); fm.name = mt.name;
    if (Array.isArray(m.material)) m.material = m.material.map((x) => ((x.name || '').toLowerCase().startsWith('face') || (x.name || '').toLowerCase().startsWith('eye') ? fm : x)); else m.material = fm;
    faceMat = fm; m.userData.noOutline = true;
  }
  if (faceMesh) {
    const cls = look.style || { heavy: 'fighter', mail: 'cleric', leather: 'archer', cloth: 'mage' }[look.armor] || 'fighter';
    const CP = S.CLASS_PAL[cls] || {};
    faceTex = S.faceTex({ iris: look.eyes ?? CP.eyes?.[0] ?? 0x3aa8ff, brow: look.brow ?? new THREE.Color(look.hair ?? 0x5a3020).multiplyScalar(0.6).getHex(), fem: g === 'f', eye: look.eye || (g === 'f' ? 'soft' : 'sharp'), mouth: look.mouth || 'smirk', blush: g === 'f' ? 0.4 : 0.15 }).clone();
    faceTex.needsUpdate = true;
    faceMesh.material = S.faceMat(faceTex); faceMesh.renderOrder = 1;
  }
  // ---- LOD groups ----
  const lods = [[], [], []];
  for (const m of all) { const k = m.userData.lod0Only ? 0 : lodOf(m.name); if (k >= 0) lods[k].push(m); }
  // perf: only the local player's glTF hero casts real shadows (look.mainHero); other heroes use the blob contact shadow
  if (!look.mainHero) for (const m of all) m.userData.noShadow = true;
  model.traverse((o) => { if (o.userData.isOutline) o.castShadow = false; }); // ink hulls never need to cast
  for (const m of all) { m.frustumCulled = false; if (m.userData.noShadow) { m.castShadow = false; m.traverse?.((o) => { if (o.userData.isOutline) o.castShadow = false; }); } }
  // ---- animation ----
  const mixer = new THREE.AnimationMixer(model);
  const key = g + ':' + [...bones.keys()].length + ':' + ((look.proportion !== undefined ? look.proportion : DEFAULT_PROPORTION) || '') + verDir(look);
  const act = {};
  for (const [name, entry] of lib) {
    const clip = retarget(name, entry, model, key);
    const a = mixer.clipAction(clip); a.name = name;
    const once = /^(atk|cast|hit|death|stagger)/.test(name);
    if (once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    act[name] = a;
    if (once && /^(atk|cast|buff|heal)/.test(name)) { // layered: attacks while moving play on the upper body only
      const up = new THREE.AnimationClip(name + '@upper', clip.duration, clip.tracks.filter((t) => UPPER.test(t.name.split('.')[0])));
      const b = mixer.clipAction(up); b.setLoop(THREE.LoopOnce, 1); b.clampWhenFinished = true; act[name + '@upper'] = b;
    }
  }
  const pick = (...names) => names.map((n) => act[g === 'f' && act[n + '_f'] ? n + '_f' : n]).find(Boolean);
  const fingerKeyed = [...lib.values()].some((e) => e.clip.tracks.some((t) => t.name.startsWith('fingersL')));
  const segKeyed = [...lib.values()].some((e) => e.clip.tracks.some((t) => t.name.startsWith('fingers2L')));
  const segRest = new Map(); for (const n of ['fingers', 'fingers2', 'fingers3', 'thumb', 'thumb2', 'thumb3']) for (const s of 'LR') { const b = bones.get(n + s); if (b) segRest.set(n + s, b.quaternion.clone()); }
  const atks = attackClips(look).map((c) => c.name).filter((n) => act[n]);
  const two = /^(greatsword|greataxe)$/.test(WEAPON_CLIPS[look.wtype] || WEAPON_CLIPS[look.weapon] || '');
  const sh = /^(sword_shield|mace)$/.test(look.wtype || look.weapon || '') || (look.weapon === 'sword' && !look.wtype); // shield-arm gaits
  const gait = (n) => (two && act[n + '_2h'] ? act[n + '_2h'] : sh && act[n + '_sh'] ? act[n + '_sh'] : pick(n)); // two-hander / shield-arm gait variants
  const clsKey = look.style || CLS_OF_ARMOR[look.armor] || 'fighter';
  const clsIdle = act[look.idleClip || 'idle_' + clsKey];
  const shIdle = sh ? (g === 'f' && act.idle_f_sh) || act.idle_sh : null;
  const A = { idle: two && act.idle_2h ? act.idle_2h : shIdle || clsIdle || pick('idle'), walk: gait('walk'), jog: gait('jog'), run: gait('run'), sprint: gait('sprint'), atk: act[atks[0]] || pick('atk_sword_1'), cast: pick('cast', 'atk_sword_2'),
    hit: pick('hit_front'), death: pick('death'), dead: pick('dead'), sit: pick('mount', 'sit', 'idle'), atks: (atks.length ? atks : ['atk_sword_1']).map((n) => act[n]).filter(Boolean), all: act, n: 0 };
  for (const k of ['idle', 'walk', 'jog', 'run', 'sprint', 'sit']) if (A[k]) { A[k].play(); A[k].setEffectiveWeight(0); }
  // ---- swap in ----
  const U = root.userData;
  if (U.body) U.body.visible = false;
  root.add(model);
  const seat = bones.get('sock_seat');
  U.parts.seat = seat || U.parts.seat;
  U.parts.sockets = Object.fromEntries([...bones].filter(([n]) => n.startsWith('sock_')));
  U.lod.detail = model.userData.lod.detail; U.lod.near = undefined;
  U.glb = { ready: true, model, mixer, act: A, lods, lodLevel: -1, faceTex, faceMat, morph: hero.morph, rigid: hero.rigid, face: faceMesh, faceLods: hero.headPart ? [false, false, false] : [true, true, false], bones, g, fingerKeyed, segKeyed, segRest, vs: 0, lt: null, oneShot: null, wasAtk: 0, wasHit: 0, deadT: 0, legK: prop?.legK || 1, wObjs, wFx };
  if (look.blobShadow !== false) model.add(blobShadow(g));
  try { U.glb.sway = attachSway(bones); } catch (e) { console.warn('[assets] sway', e); }
  setLod(U.glb, 0);
  return root;
}

/**
 * Build a glTF hero. Returns synchronously the procedural models.js hero (same contract); the glb hero replaces it under the same
 * root as soon as it is loaded (root.userData.glb.ready). look: models.js look + { gender:'m'|'f', parts:[...], hairGLB, gearSet,
 * gearSlots, weaponGLB, hideRegions, eyes, eye, mouth }.
 */
export function buildHeroGLB(look = {}) {
  const root = buildHumanoid(look);
  const U = root.userData;
  if (!U.parts.seat) { const s = new THREE.Object3D(); s.position.y = 1.1; root.add(s); U.parts.seat = s; }
  U.glb = { ready: false }; U.look = { gender: look.gender, fem: look.fem, proportion: look.proportion };
  U.glbPromise = assemble(look, root).catch((e) => { console.warn('[assets] glb hero failed, keeping procedural', e); U.glb.failed = true; return root; });
  return root;
}

// ---------------------------------------------------------------------------------------------------------------
// LOD + animation driver
// ---------------------------------------------------------------------------------------------------------------
let lodCam = null;
const _fr = { f: new THREE.Frustum(), frame: NaN }, _fm = new THREE.Matrix4(), _sph = new THREE.Sphere();
/** give the module the game camera so glb heroes switch LOD meshes by distance (call once) */
export function setLodCamera(cam) { lodCam = cam; }
function setLod(G, k) {
  if (G.lodLevel === k) return; G.lodLevel = k;
  const avail = G.lods.map((l) => l.length > 0);
  G.lods.forEach((l, i) => { const show = i === k || (!avail[k] && i === avail.lastIndexOf(true)); for (const m of l) m.visible = show; });
  if (G.face) G.face.visible = G.faceLods[k];
  for (const r of G.rigid || []) r.visible = k < 2;
  // models.js weapon FX (halo/aura sprites, additive trails/edges) only on the near LOD (< 16 u); far heroes (LOD2) keep just the merged weapon body
  for (const fx of G.wFx || []) fx.visible = k === 0;
  for (const w of G.wObjs || []) w.visible = k < 2 || w.userData.kind === 'weapon'; // weapons: near/mid only (they don't simplify well; the far LOD keeps the body silhouette) // base decal: near/mid detail; with a sculpted head only at LOD1
}
const _v = new THREE.Vector3(), _dq = new THREE.Quaternion();
const fade = (a, w) => { if (!a) return; a.setEffectiveWeight(w); };

/** drop-in replacement for models.js animate(group, st): drives glb heroes, falls back to the procedural animation */
export function animate(group, st) {
  const G = group.userData.glb;
  if (!G?.ready) return animateProc(group, st);
  const t = st.t ?? 0;
  const dt = G.lt == null ? 1 / 60 : Math.min(0.1, Math.max(0, t - G.lt)); G.lt = t;
  // LOD by camera distance
  if (group.userData.lodLock != null) setLod(G, group.userData.lodLock);
  else if (lodCam) { group.getWorldPosition(_v); const d = _v.distanceTo(lodCam.position); setLod(G, d < LOD_DIST[0] ? 0 : d < LOD_DIST[1] ? 1 : 2);
    // perf: the parts are frustumCulled=false (skinned bounds are unreliable), so cull the whole hero here with a generous sphere
    _fr.f.setFromProjectionMatrix(_fm.multiplyMatrices(lodCam.projectionMatrix, lodCam.matrixWorldInverse));
    _sph.center.copy(_v).y += 1.1; _sph.radius = 2.4; G.model.visible = _fr.f.intersectsSphere(_sph); }
  const A = G.act;
  // ---- death ----
  if (st.dead) {
    if (!G.deadT) { for (const a of Object.values(A.all)) a.stop(); if (A.death) { A.death.reset().setEffectiveWeight(1).play(); } }
    G.deadT += dt;
    G.mixer.update(dt);
    return;
  }
  if (G.deadT) { G.deadT = 0; A.death?.stop(); for (const k of ['idle', 'walk', 'jog', 'run', 'sprint', 'sit']) if (A[k]) { A[k].reset().play(); A[k].setEffectiveWeight(0); } }
  // ---- locomotion blend by smoothed speed (clip time scaled so feet don't slide) ----
  const target = st.mounted ? 0 : st.speed ?? (st.moving ? 7.2 : 0);
  G.vs += (target - G.vs) * Math.min(1, dt * 9);
  const v = G.vs;
  const gaits = [['walk', GAIT.walk], ['jog', GAIT.jog], ['run', GAIT.run], ['sprint', GAIT.sprint]].filter(([k]) => A[k]);
  const w = {}; for (const [k] of gaits) w[k] = 0;
  let idleW = 1;
  if (st.mounted) { idleW = 0; }
  else if (v > 0.05 && gaits.length) {
    const mv = Math.min(1, v / 0.6); idleW = 1 - mv;
    let i = gaits.findIndex(([, s]) => v < s);
    if (i === -1) w[gaits[gaits.length - 1][0]] = mv;
    else if (i === 0) w[gaits[0][0]] = mv;
    else { const [k0, s0] = gaits[i - 1], [k1, s1] = gaits[i], f = (v - s0) / (s1 - s0); w[k0] = mv * (1 - f); w[k1] = mv * f; }
    for (const [k, s] of gaits) A[k].timeScale = Math.max(0.4, Math.min(2.2, v / (s * G.legK))); // shorter legs (proportion study) -> faster cadence, no foot sliding
    // keep the gait phases in sync (contact at t=0 in every clip)
    const lead = gaits.reduce((a, b) => (w[b[0]] > w[a[0]] ? b : a))[0], ph = A[lead].time / A[lead].getClip().duration;
    for (const [k] of gaits) if (k !== lead) A[k].time = ph * A[k].getClip().duration;
  }
  fade(A.idle, idleW); for (const [k] of gaits) fade(A[k], w[k]); fade(A.sit, st.mounted && !(st.moving && A.all.mount_move) ? 1 : 0); if (A.all.mount_move) { if (st.mounted && st.moving && !A.all.mount_move.isRunning()) A.all.mount_move.play(); fade(A.all.mount_move, st.mounted && st.moving ? 1 : 0); }
  if (A.sit && A.sit !== A.idle) A.sit.enabled = !!st.mounted;
  // ---- one-shots: attack / cast (st.atk 0..1 ramps), hit (st.hit 1 -> 0) ----
  const atk = st.atk || 0;
  if (atk > 0 && !(G.wasAtk > 0)) {
    let a = st.clip && A.all[st.clip] ? A.all[st.clip] : st.cast ? A.cast : A.atks[A.n++ % A.atks.length] || A.atk;
    if (a && v > 0.6 && A.all[a.getClip().name + '@upper']) a = A.all[a.getClip().name + '@upper']; // moving: upper body only, legs keep walking
    if (a) { G.oneShot?.stop(); a.reset().setEffectiveWeight(1).play(); a.timeScale = st.atkDur ? a.getClip().duration / Math.max(0.3, st.atkDur) : 1; G.oneShot = a; }
  }
  G.wasAtk = atk;
  if (G.oneShot) { const a = G.oneShot, p = a.time / a.getClip().duration; a.setEffectiveWeight(p > 0.85 ? Math.max(0, (1 - p) / 0.15) : Math.min(1, p / 0.06 + 0.2)); if (!a.isRunning() || p >= 1) { a.stop(); G.oneShot = null; } }
  const hit = st.hit || 0;
  if (hit > 0.9 && !(G.wasHit > 0.9) && A.hit) { A.hit.reset().setEffectiveWeight(0.85).play(); }
  G.wasHit = hit;
  if (A.hit?.isRunning()) A.hit.setEffectiveWeight(0.85 * Math.max(0, 1 - A.hit.time / A.hit.getClip().duration));
  G.mixer.update(dt);
  if (G.sway && G.lodLevel < 2) G.sway.update(dt);
  // turn lean: bank the hips into turns (additive, after the mixer)
  const hips = G.bones.get('hips');
  if (hips && st.turn) hips.rotateZ(-Math.max(-0.2, Math.min(0.2, st.turn * 0.3)) * Math.min(1, v / 3));
  // 3-segment fingers: clips keyed on the 1-segment rig drive segments 2/3 with the same curl (fists close properly)
  if (!G.segKeyed && G.segRest.size) for (const s of 'LR') for (const g of ['fingers', 'thumb']) {
    const b1 = G.bones.get(g + s), r1 = G.segRest.get(g + s); if (!b1 || !r1) continue;
    _dq.copy(r1).invert().multiply(b1.quaternion);
    for (const k of ['2', '3']) { const b = G.bones.get(g + k + s), r = G.segRest.get(g + k + s); if (b && r) b.quaternion.copy(r).multiply(_dq); }
  }
  // relaxed finger curl when the clips don't key the fingers (A-pose rest has straight fingers)
  if (!G.fingerKeyed) for (const s of 'LR') { G.bones.get('fingers' + s)?.rotateX(0.35); G.bones.get('thumb' + s)?.rotateX(0.18); }
  // expressions: morph targets on the sculpted head (blinkL/R, angry, hurt, smile), atlas rows as fallback
  const blink = st.noBlink ? 0 : (t * 0.83 + (group.id % 7) * 0.41) % 4.2 < 0.13 ? 1 : 0;
  if (G.morph.length) {
    const angry = atk > 0.12 && atk < 0.85 ? 1 : 0, hurt = st.hit > 0.25 ? 1 : 0;
    for (const m of G.morph) { const d = m.morphTargetDictionary, I = m.morphTargetInfluences; if (!I) continue;
      const set = (k, v) => { if (k in d) I[d[k]] += (v - I[d[k]]) * 0.35; };
      set('blinkL', blink || hurt ? 1 : 0); set('blinkR', blink || hurt ? 1 : 0); set('angry', angry); set('hurt', hurt); set('smile', !angry && !hurt ? 0.25 : 0); }
  } else if (G.faceMat) setExpression(G.faceMat, st.hit > 0.25 ? 'hurt' : atk > 0.12 && atk < 0.85 ? 'angry' : blink ? 'blink' : 'neutral');
  else if (G.faceTex) { const b = (t * 0.83 + (group.id % 7) * 0.41) % 4.2; S.setFaceRow(G.faceTex, st.hit > 0.25 ? 3 : atk > 0.12 && atk < 0.85 ? 3 : b < 0.13 ? 1 : 0); }
}

let _blobMat = null;
/** soft contact shadow under the feet (one draw; reads on phones where the shadow map is off or coarse) */
function blobShadow(g) {
  if (!_blobMat) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 31);
    gr.addColorStop(0, 'rgba(40,24,16,0.55)'); gr.addColorStop(0.55, 'rgba(40,24,16,0.28)'); gr.addColorStop(1, 'rgba(40,24,16,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    _blobMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: true });
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), _blobMat);
  m.rotation.x = -Math.PI / 2; m.position.y = 0.015; m.scale.set(g === 'f' ? 0.78 : 0.9, g === 'f' ? 0.62 : 0.7, 1); m.renderOrder = -1; m.name = 'blobShadow';
  m.userData.noOutline = true; m.raycast = () => {}; return m;
}

/** snap cape/hair springs to the current pose (call after teleports and zone loads) */
export function resetSway(root) { root?.userData?.glb?.sway?.reset?.(); }

/** budgets for the lab: triangles per LOD and materials of a (loaded) glb hero */
export function heroStats(root) {
  const G = root.userData.glb; if (!G?.ready) return null;
  const tri = (m) => (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
  const all = []; G.model.traverse((o) => { if (o.isMesh && !o.userData.isOutline) all.push(o); });
  const lod = [0, 1, 2].map((k) => Math.round(all.filter((m) => { const l = m.userData.lod0Only ? 0 : lodOf(m.name); return (l === k || l === -1) && !(m === G.face && !G.faceLods[k]) && !(k === 2 && G.rigid.includes(m)); }).reduce((s, m) => s + tri(m), 0)));
  const parts = {}; for (const m of all) if (lodOf(m.name) <= 0) parts[m.name] = Math.round(tri(m));
  const mats = new Set(all.filter((m) => lodOf(m.name) <= 0 && !(m === G.face && !G.faceLods[0])).flatMap((m) => [m.material].flat()));
  let draws = 0; G.model.traverse((o) => { if (o.isMesh && (o.visible || o === G.face) && (lodOf(o.name) <= 0 || o.userData.isOutline) && !(o === G.face && !G.faceLods[0])) draws += Array.isArray(o.material) ? o.geometry.groups.length || 1 : 1; });
  return { lod, materials: mats.size, draws, outlines: G.model.userData.lod.detail.length, parts };
}
