// Art-lab prototype (round 2): Embervale anime-realistic hero base (~6.75 heads), ONE skeleton (21 bones), one skinned
// mesh per material. Anatomy is built from lofted elliptical cross-sections (deltoids, ribcage, waist, hips, calves),
// male / female / orc builds differ in the rig AND the section tables. Reference for the character + monster artists.
// Everything is authored in rest-pose model space (metres, feet at y=0, facing +z) and auto-skinned: each piece lists
// the bones it may follow; weights come from distance to those bone segments, so joints bend smoothly.
import * as THREE from 'three';
import * as S from '../style.js';
import { P, lathe, lock, shape, deform, cached } from './kit.js';

const TAU = Math.PI * 2, V3 = (a) => new THREE.Vector3(...a);
const PR = S.PROPORTION.hero;
const ss = THREE.MathUtils.smoothstep;

// ---------------------------------------------------------------------------------------------------------------
// RIG
// ---------------------------------------------------------------------------------------------------------------
const JOINTS = {
  hips: [0, 1.14, 0], spine: [0, 1.36, 0], chest: [0, 1.58, 0], neck: [0, 1.9, 0], head: [0, 2.0, 0], headTip: [0, 2.37, 0],
  shoulderL: [0.07, 1.84, 0], upperArmL: [0.225, 1.83, 0], forearmL: [0.262, 1.5, -0.01], handL: [0.29, 1.18, 0.0], handTipL: [0.3, 0.97, 0.01],
  thighL: [0.1, 1.1, 0], shinL: [0.105, 0.6, 0.015], footL: [0.11, 0.1, -0.01], toeL: [0.115, 0.02, 0.16],
  capeA: [0, 1.84, -0.16], capeB: [0, 1.3, -0.24], capeTip: [0, 0.72, -0.3],
};
const PARENT = { hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', shoulderL: 'chest', upperArmL: 'shoulderL', forearmL: 'upperArmL', handL: 'forearmL', thighL: 'hips', shinL: 'thighL', footL: 'shinL', capeA: 'chest', capeB: 'capeA' };
const SEG_END = { hips: 'spine', spine: 'chest', chest: 'neck', neck: 'head', head: 'headTip', shoulderL: 'upperArmL', upperArmL: 'forearmL', forearmL: 'handL', handL: 'handTipL', thighL: 'shinL', shinL: 'footL', footL: 'toeL', capeA: 'capeB', capeB: 'capeTip' };
const ORC_YO = -0.17;
const mirror = (n) => n.endsWith('L') ? n.slice(0, -1) + 'R' : n;
/** build: { fem, orc, sc } - female: narrower shoulders, wider stance; orc: 1.4x shoulders, long arms, hunched head */
function rigPoints(build) {
  const J = {};
  for (const [k, p] of Object.entries(JOINTS)) {
    let [x, y, z] = p;
    if (build.fem) { if (/shoulder|Arm|hand/.test(k)) x *= 0.86; if (/thigh|shin|foot|toe/.test(k)) x *= 1.06; }
    if (build.orc) {
      if (/shoulder|Arm|hand/.test(k)) x *= 1.45; if (/thigh|shin|foot|toe/.test(k)) x *= 1.35;
      if (/forearm/.test(k)) y -= 0.03; if (/hand/.test(k)) y -= /Tip/.test(k) ? 0.12 : 0.08;
      if (/neck/.test(k)) { z += 0.06; y -= 0.03; } if (/head/.test(k)) { z += 0.11; y -= 0.08; } if (k === 'chest') z += 0.02;
      if (/upperArm|shoulder/.test(k)) { y -= 0.03; z += 0.03; }
    }
    if (build.orc) { const yo = ORC_YO; if (/thigh|shin|foot|toe/.test(k)) y *= (1.1 + yo) / 1.1; else y += yo; } // stocky: short legs, body lowered
    J[k] = [x * build.sc, y * build.sc, z * build.sc];
    if (k.endsWith('L')) J[mirror(k)] = [-J[k][0], J[k][1], J[k][2]];
  }
  J.spineStart = [0, (1.02 + (build.orc ? ORC_YO : 0)) * build.sc, 0];
  return J;
}
function makeRig(build) {
  const J = rigPoints(build), bones = {}, list = [];
  const names = Object.keys(PARENT).flatMap((n) => n.endsWith('L') ? [n, mirror(n)] : [n]);
  for (const n of names) { const b = new THREE.Bone(); b.name = n; bones[n] = b; list.push(b); }
  for (const n of names) { const pn = PARENT[n] ?? PARENT[n.replace(/R$/, 'L')], par = pn ? (n.endsWith('R') && pn.endsWith('L') ? mirror(pn) : pn) : null; const w = V3(J[n]); if (par) { w.sub(V3(J[par])); bones[par].add(bones[n]); } bones[n].position.copy(w); bones[n].userData.rest = bones[n].position.clone(); }
  const seg = {};
  for (const n of names) { const e = SEG_END[n] ?? mirror(SEG_END[n.replace(/R$/, 'L')]); seg[n] = [V3(n === 'hips' ? J.spineStart : J[n]), V3(J[e])]; }
  return { J, bones, list, seg, root: bones.hips };
}
const _ab = new THREE.Vector3(), _ap = new THREE.Vector3();
function segDist(p, a, b) { _ab.subVectors(b, a); _ap.subVectors(p, a); const t = THREE.MathUtils.clamp(_ap.dot(_ab) / _ab.lengthSq(), 0, 1); return _ap.addScaledVector(_ab, -t).length(); }

/** Kit that bakes every piece of the same material into ONE SkinnedMesh bound to the shared skeleton. */
class SkinKit {
  constructor(rig) { this.rig = rig; this.b = new Map(); this.idx = Object.fromEntries(rig.list.map((b, i) => [b.name, i])); }
  /** flags: { bones: [names] (required), color, anchor: [bone, amount, belowY], noOutline, matrix (pre-transform frame) } */
  add(m, geo, p = [0, 0, 0], r = [0, 0, 0], s = 1, f = {}) {
    const o = new THREE.Object3D(); o.position.set(...p); o.rotation.set(...r); if (typeof s === 'number') o.scale.setScalar(s); else o.scale.set(...s); o.updateMatrix();
    const mx = f.matrix ? f.matrix.clone().multiply(o.matrix) : o.matrix.clone();
    const k = m.uuid + (f.noOutline ? 'n' : ''); let bk = this.b.get(k); if (!bk) this.b.set(k, bk = { m, list: [], noOutline: !!f.noOutline });
    bk.list.push({ geo, mx, f }); return this;
  }
  bake(root) {
    const out = [], v = new THREE.Vector3(), n3 = new THREE.Matrix3(), skel = new THREE.Skeleton(this.rig.list);
    for (const { m, list, noOutline } of this.b.values()) {
      let nv = 0, ni = 0; for (const { geo } of list) { nv += geo.attributes.position.count; ni += geo.index ? geo.index.count : geo.attributes.position.count; }
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = m.vertexColors ? new Float32Array(nv * 3) : null;
      const si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let vo = 0, io = 0;
      for (const { geo, mx, f } of list) {
        const Pa = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, cnt = Pa.count, flip = mx.determinant() < 0; n3.getNormalMatrix(mx);
        const cc = f.color != null ? new THREE.Color(f.color) : null, cand = f.bones.map((b) => [b, this.rig.seg[b]]);
        for (let i = 0; i < cnt; i++) {
          v.fromBufferAttribute(Pa, i).applyMatrix4(mx); pos.set([v.x, v.y, v.z], (vo + i) * 3);
          // weights: inverse 4th power of distance to each candidate bone segment, top 4, optional anchor blend
          let ws = cand.map(([b, sg]) => [b, 1 / Math.pow(segDist(v, sg[0], sg[1]) ** 2 + 0.0004, 2)]);
          let tot = ws.reduce((a, w) => a + w[1], 0); ws = ws.map(([b, w]) => [b, w / tot]);
          if (f.anchor) { const [ab, amt, below = 99] = f.anchor, k2 = amt * THREE.MathUtils.smoothstep(below - v.y, -0.05, 0.1); ws = ws.map(([b, w]) => [b, w * (1 - k2)]); const e = ws.find((w) => w[0] === ab); if (e) e[1] += k2; else ws.push([ab, k2]); }
          ws.sort((a, b) => b[1] - a[1]); ws = ws.slice(0, 4); tot = ws.reduce((a, w) => a + w[1], 0);
          ws.forEach(([b, w], j) => { si[(vo + i) * 4 + j] = this.idx[b]; sw[(vo + i) * 4 + j] = w / tot; });
          if (N) { v.fromBufferAttribute(N, i).applyMatrix3(n3).normalize(); nor.set([v.x, v.y, v.z], (vo + i) * 3); }
          if (U) { uv[(vo + i) * 2] = U.getX(i); uv[(vo + i) * 2 + 1] = U.getY(i); }
          if (col) { if (cc) col.set([cc.r, cc.g, cc.b], (vo + i) * 3); else if (geo.attributes.color) col.set([geo.attributes.color.getX(i), geo.attributes.color.getY(i), geo.attributes.color.getZ(i)], (vo + i) * 3); else col.set([1, 1, 1], (vo + i) * 3); }
        }
        if (geo.index) { const I = geo.index.array; for (let i = 0; i < I.length; i += 3) { idx[io++] = I[i] + vo; idx[io++] = I[flip ? i + 2 : i + 1] + vo; idx[io++] = I[flip ? i + 1 : i + 2] + vo; } }
        else for (let i = 0; i < cnt; i += 3) { idx[io++] = vo + i; idx[io++] = vo + (flip ? i + 2 : i + 1); idx[io++] = vo + (flip ? i + 1 : i + 2); }
        vo += cnt;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4)); g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.computeBoundingSphere(); g.boundingSphere.radius += 0.6; // room for animation
      const me = new THREE.SkinnedMesh(g, m); me.castShadow = !m.transparent; me.receiveShadow = true; if (noOutline || m.transparent) me.userData.noOutline = true;
      root.add(me); me.bind(skel); out.push(me);
    }
    return { meshes: out, skeleton: skel };
  }
}


// ---------------------------------------------------------------------------------------------------------------
// GEOMETRY: lofted anatomy
// ---------------------------------------------------------------------------------------------------------------
/**
 * Loft through elliptical (super-elliptical) cross-sections. secs: [{ y, w (x half-width), d (z half-depth), f (front bulge),
 * b (back bulge), zo / xo (offsets), p (exponent; 2 = ellipse, 2.6 = boxier) }] in ascending y. Seam at the back, normals welded.
 */
function loft(key, secs, N = 16) {
  return cached('loft' + key, () => {
    const pos = [], uv = [], idx = [], cum = [0];
    for (let i = 1; i < secs.length; i++) cum.push(cum[i - 1] + Math.hypot(secs[i].y - secs[i - 1].y, secs[i].w - secs[i - 1].w));
    const tot = cum.at(-1) || 1;
    secs.forEach((S2, i) => {
      const p = S2.p ?? 2;
      for (let j = 0; j <= N; j++) {
        const a = Math.PI + j / N * TAU, ca = Math.sin(a), sa = Math.cos(a);
        const ex = Math.sign(ca) * Math.abs(ca) ** (2 / p), ez = Math.sign(sa) * Math.abs(sa) ** (2 / p);
        pos.push((S2.xo || 0) + S2.w * ex, S2.y, (S2.zo || 0) + ez * S2.d * (1 + (sa > 0 ? S2.f || 0 : S2.b || 0)));
        uv.push(j / N, cum[i] / tot);
      }
    });
    for (let i = 0; i < secs.length - 1; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + N + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const n = g.attributes.normal; for (let i = 0; i < secs.length; i++) { const a = i * (N + 1), b = a + N; const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1; n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l); }
    return g;
  });
}
/** limb loft along local -Y (0 at the joint, -L at the next joint). prof: [[t, w, d, f, b]...], k scales w/d */
function limb(key, prof, L, k = 1, N = 12) { return loft(key + L.toFixed(3) + k, prof.map(([t, w, d, f = 0, b = 0]) => ({ y: -t * L, w: w * k, d: (d ?? w) * k, f, b })).reverse(), N); }
const TORSO = {
  m: [{ y: 1.03, w: 0.05, d: 0.04 }, { y: 1.08, w: 0.15, d: 0.11 }, { y: 1.17, w: 0.172, d: 0.12, b: 0.15 }, { y: 1.28, w: 0.162, d: 0.112 }, { y: 1.38, w: 0.148, d: 0.104 }, { y: 1.48, w: 0.162, d: 0.112, f: 0.05 },
    { y: 1.58, w: 0.19, d: 0.122, f: 0.1, p: 2.2 }, { y: 1.67, w: 0.214, d: 0.126, f: 0.2, p: 2.3 }, { y: 1.75, w: 0.226, d: 0.12, f: 0.14, b: 0.12, p: 2.4 }, { y: 1.81, w: 0.21, d: 0.1, b: 0.1, p: 2.4 }, { y: 1.86, w: 0.13, d: 0.08 }, { y: 1.9, w: 0.065, d: 0.058 }],
  f: [{ y: 1.03, w: 0.05, d: 0.04 }, { y: 1.08, w: 0.17, d: 0.115 }, { y: 1.16, w: 0.19, d: 0.125, b: 0.22 }, { y: 1.27, w: 0.165, d: 0.108 }, { y: 1.38, w: 0.124, d: 0.092 }, { y: 1.48, w: 0.134, d: 0.098 },
    { y: 1.57, w: 0.152, d: 0.106, f: 0.15 }, { y: 1.64, w: 0.162, d: 0.112, f: 0.42 }, { y: 1.71, w: 0.168, d: 0.108, f: 0.22, b: 0.06 }, { y: 1.77, w: 0.17, d: 0.094, b: 0.06, p: 2.3 }, { y: 1.83, w: 0.1, d: 0.07 }, { y: 1.88, w: 0.055, d: 0.05 }],
  o: [{ y: 1.03, w: 0.08, d: 0.07 }, { y: 1.1, w: 0.2, d: 0.15 }, { y: 1.2, w: 0.24, d: 0.18, f: 0.3 }, { y: 1.3, w: 0.255, d: 0.19, f: 0.42 }, { y: 1.42, w: 0.27, d: 0.19, f: 0.32 }, { y: 1.55, w: 0.3, d: 0.18, f: 0.15, zo: 0.01 },
    { y: 1.66, w: 0.33, d: 0.17, f: 0.12, b: 0.25, zo: 0.02, p: 2.3 }, { y: 1.76, w: 0.32, d: 0.15, b: 0.4, zo: 0.035, p: 2.4 }, { y: 1.83, w: 0.24, d: 0.13, b: 0.35, zo: 0.055 }, { y: 1.88, w: 0.13, d: 0.11, zo: 0.08 }, { y: 1.92, w: 0.09, d: 0.085, zo: 0.09 }],
};
const LIMB = {
  upper: { m: [[0, 0.066, 0.07], [0.14, 0.07, 0.07], [0.45, 0.058, 0.062, 0.14], [0.8, 0.049, 0.05], [1, 0.046, 0.046]], f: [[0, 0.055, 0.058], [0.2, 0.052, 0.052], [0.5, 0.045, 0.046], [0.85, 0.039, 0.04], [1, 0.037, 0.037]] },
  fore: { m: [[0, 0.047, 0.047], [0.25, 0.056, 0.048], [0.6, 0.043, 0.036], [0.95, 0.032, 0.025], [1, 0.032, 0.026]], f: [[0, 0.039, 0.039], [0.25, 0.044, 0.04], [0.6, 0.035, 0.03], [1, 0.026, 0.022]] },
  thigh: { m: [[0, 0.1, 0.1], [0.2, 0.098, 0.096, 0.1], [0.6, 0.078, 0.075, 0.05], [0.9, 0.06, 0.058], [1, 0.055, 0.055]], f: [[0, 0.11, 0.1], [0.25, 0.1, 0.094], [0.6, 0.076, 0.07], [0.9, 0.055, 0.053], [1, 0.05, 0.05]] },
  shin: { m: [[0, 0.055, 0.055], [0.25, 0.058, 0.058, 0, 0.32], [0.6, 0.045, 0.043, 0, 0.12], [0.92, 0.033, 0.032], [1, 0.034, 0.034]], f: [[0, 0.05, 0.05], [0.28, 0.052, 0.052, 0, 0.28], [0.62, 0.04, 0.038, 0, 0.1], [0.92, 0.029, 0.028], [1, 0.03, 0.03]] },
};
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
function along(a, b) { const d = V3(b).sub(V3(a)); const len = d.length(); _q.setFromUnitVectors(new THREE.Vector3(0, -1, 0), d.normalize()); _e.setFromQuaternion(_q); return { p: a, r: [_e.x, _e.y, _e.z], len }; }
function frame(origin, dir, roll = 0) { const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), V3(dir).normalize()); q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), roll)); return new THREE.Matrix4().compose(V3(origin), q, new THREE.Vector3(1, 1, 1)); }
const flatTilt = (rx, rz, ry = 0) => { const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'ZYX'))); return [e.x, e.y, e.z]; };
const sp = (r, th, a, c, sy = PR.headSY) => [c[0] + r * Math.sin(th) * Math.sin(a), c[1] + r * Math.cos(th) * sy, c[2] + r * Math.sin(th) * Math.cos(a)];
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
// human head: cheekbones, defined jaw angle, pointed chin pulled forward, fuller skull back
function headDeform(R) {
  return (v) => {
    const yn = v.y / R, t = Math.max(0, -yn), front = v.z > 0 ? 1 : 0;
    v.x *= 1 + 0.06 * Math.exp(-(((yn + 0.12) / 0.22) ** 2)) * (0.4 + 0.6 * front); // cheekbones
    v.x *= 1 - 0.36 * ss(t, 0.25, 1.0) ** 1.1;                                       // jaw taper to a V chin
    if (front) { v.z *= 1 - 0.05 * t; v.z += 0.02 * R * ss(t, 0.55, 1.0) / 0.155; } else v.z *= 1.07 - 0.14 * t;
    if (yn > 0 && !front) v.z *= 1.04;
    v.y *= PR.headSY * (1 + 0.05 * t);
  };
}
function orcHeadDeform(R) {
  return (v) => { const yn = v.y / R, t = Math.max(0, -yn); v.x *= 1 + 0.22 * t; if (v.z > 0) v.z *= 1 + 0.25 * t; if (yn > 0) v.y *= 0.78; v.y *= 1.02; };
}

// ---------------------------------------------------------------------------------------------------------------
// BUILD
// ---------------------------------------------------------------------------------------------------------------
const KINDS = { fighterHide: { fem: false }, fighterSet: { fem: false }, archer: { fem: false }, healer: { fem: true }, mage: { fem: true }, orc: { orc: true } };
/**
 * look: { kind: 'fighterHide' | 'fighterSet' | 'archer' | 'healer' | 'mage' | 'orc', hair, iris, skin, outline }
 * returns root Group; userData: { rig, parts (bones), lod: { detail }, height, face, kind: 'hero2', build }
 */
export function buildHero(look = {}) {
  const kind = look.kind || 'fighterHide', K0 = KINDS[kind], fem = !!K0.fem, orc = !!K0.orc;
  const build = { fem, orc, sc: orc ? 1.2 : fem ? S.PROPORTION.heroF.scale : 1 };
  const root = new THREE.Group(), rig = makeRig(build), J = rig.J, K = new SkinKit(rig);
  root.add(rig.root); root.updateMatrixWorld(true);
  const yo = orc ? ORC_YO : 0, sc = build.sc, s3 = (p) => [p[0] * sc, (p[1] + yo) * sc, p[2] * sc], body = orc ? 'o' : fem ? 'f' : 'm', lk = orc ? 'm' : body, lsc = orc ? 1.8 : fem ? 1.08 : 1.14, legK = orc ? 1.85 : fem ? 1.1 : 1.12;
  const ao = S.AO_HERO, VC = S.vcToon(S.SHADE.warm, ao), VM = S.vcMetal(ao);
  const add = (m, g, p, r, s, f) => K.add(m, g, p, r, s, f);
  const vc = (col, g, p, r, s, bones, f = {}) => K.add(VC, g, p, r, s, { ...f, bones, color: col });
  const vm = (col, g, p, r, s, bones, f = {}) => K.add(VM, g, p, r, s, { ...f, bones, color: col });
  const halos = [];
  const gem = (col, size, p, bones, r = [0, 0, 0], scl = [1, 1.3, 0.6], halo = false, matrix) => { add(S.gemMat(col, 0.9), P.oct(size), p, r, scl, { bones, noOutline: true, matrix }); if (halo) halos.push([bones[0], col, size, p]); };
  const rivets = (col, ring, y, n, bones, a0 = -1.2, a1 = 1.2, zs = 1, xs = 1, f = {}) => { for (let i = 0; i < n; i++) { const a = a0 + (a1 - a0) * i / (n - 1); vm(col, P.oct(0.01), s3([Math.sin(a) * ring * xs, y, Math.cos(a) * ring * zs]), [0, 0, 0], 1, bones, f); } };
  const CP = S.CLASS_PAL;
  const skinC = look.skin ?? (orc ? 0x5e7040 : fem ? 0xffe4d0 : 0xf8d2b4);
  const hairC = look.hair ?? { fighterHide: 0xc8322a, fighterSet: 0xc8322a, archer: 0x5a3420, healer: 0xffd27a, mage: 0xe6dcf4, orc: 0x1a1414 }[kind];
  const iris = look.iris ?? { fighterHide: 0xffa040, fighterSet: 0xffa040, archer: 0x3ab86a, healer: 0x2fb3a6, mage: 0xb04aff }[kind] ?? 0xff4a1a;
  const GOLD = S.PAL.gold, STEEL = 0xc4ccd8, DARK = 0x3a3440, CRIM = 0xb82a26, LEATH = 0x8a5432, LEATH_D = 0x4a2a1a, FUR = 0xeedcc0, BRONZE = S.PAL.bronze, LINEN = 0xeee2c8;

  // ---------- head ----------
  const R = PR.headR * (orc ? 1.3 : 1) * (fem ? 0.985 : 1), HC = orc ? [0, J.head[1] + 0.13 * sc, J.head[2] + 0.02] : [0, 2.165 * sc, 0.0];
  const hd = (orc ? orcHeadDeform : headDeform)(R);
  vc(skinC, deform('head' + body + R, new THREE.SphereGeometry(R, 24, 16), hd), HC, [0, 0, 0], 1, ['head']);
  if (!orc) {
    for (const s of [-1, 1]) vc(skinC, P.sph(0.034, 8, 6), [HC[0] + s * 0.146, HC[1] - 0.01, HC[2] - 0.01], [0, 0, s * 0.2], [0.42, 1, 0.75], ['head']);
    vc(S.mix(skinC, 0xffd0c0, 0.2), P.sph(0.0155, 8, 6), [HC[0], HC[1] - 0.052, HC[2] + R * 0.93], [-0.5, 0, 0], [0.55, 1.5, 0.95], ['head'], { noOutline: true }); // nose bridge + tip
    const faceT = S.faceTex({ iris, brow: S.darken(hairC, 0.45), fem, eye: { fighterHide: 'sharp', fighterSet: 'sharp', archer: 'round', healer: 'soft', mage: 'sleepy' }[kind], mouth: fem ? 'smile' : 'smirk', blush: fem ? 0.45 : 0.12 }).clone(); faceT.needsUpdate = true;
    add(S.faceMat(faceT), deform('face' + body + R, S.faceGeo(R), (v) => { v.multiplyScalar(R / v.length()); hd(v); v.multiplyScalar(1.012); }), HC, [0, 0, 0], 1, { bones: ['head'], noOutline: true });
    root.userData.face = faceT;
  } else { // orc: heavy brow ridge, jutting underbite jaw with tusks, pointed ears, glowing eyes, flat nose
    vc(S.darken(skinC, 0.85), P.sph(0.09, 10, 8), [HC[0], HC[1] + 0.05, HC[2] + R * 0.7], [0.45, 0, 0], [1.75, 0.45, 0.8], ['head']);
    vc(S.darken(skinC, 0.95), P.sph(0.11, 10, 8), [HC[0], HC[1] - 0.1, HC[2] + R * 0.5], [0, 0, 0], [1.25, 0.72, 1.05], ['head']);
    vc(S.darken(skinC, 0.9), P.sph(0.03, 8, 6), [HC[0], HC[1] - 0.01, HC[2] + R * 0.98], [0, 0, 0], [1.4, 0.8, 0.9], ['head']);
    for (const s of [-1, 1]) {
      vc(0xf0e4c0, P.cone(0.022, 0.1, 6), [HC[0] + s * 0.065, HC[1] - 0.075, HC[2] + R * 0.95], [-0.25, 0, -s * 0.25], 1, ['head']);
      vc(skinC, P.cone(0.045, 0.15, 6), [HC[0] + s * (R + 0.04), HC[1] + 0.01, HC[2] - 0.02], [0, 0, -s * 1.35], [1, 1, 0.45], ['head']);
      add(S.lanternMat(0xff4a1a, 1.6), P.sph(0.02, 8, 6), [HC[0] + s * 0.06, HC[1] + 0.005, HC[2] + R * 0.97], [0, 0, s * 0.35], [1.4, 0.65, 0.6], { bones: ['head'], noOutline: true });
      halos.push(['head', 0xff4a1a, 0.022, [HC[0] + s * 0.058, HC[1] + 0.015, HC[2] + R * 0.94]]);
    }
  }
  vc(skinC, lathe(orc ? [[0.11, 0], [0.1, 0.1], [0.095, 0.18]] : [[0.066, 0], [0.058, 0.08], [0.054, 0.18]], 10), orc ? [0, J.neck[1] - 0.05, J.neck[2] - 0.02] : s3([0, 1.87, -0.008]), orc ? [0.35, 0, 0] : [0, 0, 0], fem ? [0.85, 1, 0.85] : 1, ['chest', 'neck', 'head']);
  // ---------- hair ----------
  const hairM = S.hairMat(hairC, HC[1] + R * 0.6, { width: 0.022, strength: 0.75, zig: 3.4 });
  if (!orc) buildHair(K, hairM, HC, R, { fighterHide: 'swept', fighterSet: 'swept', archer: 'tail', healer: 'long', mage: 'long' }[kind], fem);
  else for (let i = 0; i < 5; i++) K.add(hairM, lock([[0, HC[1] + R * 0.6, HC[2] - 0.02 + i * 0.005], [0, HC[1] + R * 0.6 + 0.04, HC[2] - 0.08 - i * 0.04], [0, HC[1] + R * 0.2 - i * 0.04, HC[2] - 0.2 - i * 0.03]], 0.03, 0.008, 0.6, 5, 6), [0, 0, 0], [0, 0, 0], 1, { bones: ['head', 'neck'] }); // topknot mohawk

  // ---------- torso + limbs (bare anatomy, coloured per outfit) ----------
  const C = { shirt: { fighterHide: LINEN, fighterSet: 0x3a2030, archer: 0x3e6a3a, healer: 0xfbf4e4, mage: 0x2a1a4a, orc: skinC }[kind], upper: { fighterHide: skinC, fighterSet: 0x3a2030, archer: 0x3e6a3a, healer: 0xfbf4e4, mage: 0x2a1a4a, orc: skinC }[kind], fore: skinC, pants: { fighterHide: 0x6a4a34, fighterSet: 0x2a1a22, archer: 0x7a5a3a, healer: 0xfbf4e4, mage: 0x2a1a4a, orc: 0x3a2a22 }[kind] };
  vc(C.shirt, loft('torso' + body, TORSO[body], 14), [0, yo * sc, 0], [0, 0, 0], sc, ['hips', 'spine', 'chest']);
  for (const L of ['L', 'R']) {
    const s = L === 'L' ? 1 : -1, U = J['upperArm' + L], E = J['forearm' + L], W = J['hand' + L], T = J['handTip' + L];
    // deltoid cap (wider than the arm: the "defined shoulder"), upper arm with biceps, elbow, forearm tapering to a flat wrist
    vc(C.upper, P.sph(orc ? 0.14 : fem ? 0.07 : 0.09, 12, 8), [U[0] + s * 0.012, U[1] - 0.008, U[2]], [0, 0, s * 0.3], [1.05, 1.1, 1.0], ['chest', 'shoulder' + L, 'upperArm' + L]);
    const ua = along(U, E); vc(C.upper, limb('ua' + body, LIMB.upper[lk], ua.len, lsc), ua.p, ua.r, sc / sc, ['upperArm' + L, 'forearm' + L]);
    vc(C.fore, P.sph((fem ? 0.04 : 0.048) * lsc, 10, 8), E, [0, 0, 0], 1, ['upperArm' + L, 'forearm' + L]);
    const fa = along(E, W); vc(C.fore, limb('fa' + body, LIMB.fore[lk], fa.len, lsc), fa.p, fa.r, 1, ['upperArm' + L, 'forearm' + L, 'hand' + L]);
    // hands: palm + 4 fingers (relaxed curl) + thumb; a holding hand closes into a grip
    const grip = (L === 'R' && kind !== 'archer') || (L === 'L' && kind === 'archer'), hk = orc ? 1.6 : fem ? 0.88 : 1;
    const Hm = new THREE.Matrix4().multiplyMatrices(frame(W, V3(T).sub(V3(W)).negate(), 0), new THREE.Matrix4().makeScale(s * hk, hk, hk));
    vc(skinC, P.sph(0.04, 10, 8), [0, -0.06, 0], [0, 0, 0], [0.62, 1.15, 0.95], ['hand' + L], { matrix: Hm });
    if (grip) vc(skinC, P.cap(0.024, 0.045, 8), [-0.012, -0.115, 0.012], [Math.PI / 2, 0, 0], 1, ['hand' + L], { matrix: Hm });
    else for (let i = 0; i < 4; i++) vc(skinC, P.cap(0.0105, 0.05 - Math.abs(i - 1.5) * 0.006, 6), [-0.008, -0.125 + Math.abs(i - 1.5) * 0.004, -0.027 + i * 0.018], [0, 0, -0.3], 1, ['hand' + L], { matrix: Hm });
    vc(skinC, P.cap(0.012, 0.04, 6), [-0.026, -0.07, 0.035], [0.6, 0, -0.5], 1, ['hand' + L], { matrix: Hm });
    if (orc) for (let i = 0; i < 4; i++) vc(0x2a2420, P.cone(0.008, 0.02, 4), [-0.006, -0.155, -0.027 + i * 0.018], [Math.PI, 0, 0], 1, ['hand' + L], { matrix: Hm }); // claws
    // legs: thigh (quad bulge), knee cap, calf bulge at the back, slim ankle
    const Hp = J['thigh' + L], Kn = J['shin' + L], A = J['foot' + L];
    const th = along(Hp, Kn); vc(C.pants, limb('th' + body, LIMB.thigh[lk], th.len, legK), th.p, th.r, 1, ['hips', 'thigh' + L, 'shin' + L]);
    vc(C.pants, P.sph((fem ? 0.052 : 0.058) * legK, 10, 8), [Kn[0], Kn[1], Kn[2] + 0.008], [0, 0, 0], [1, 1.1, 1], ['thigh' + L, 'shin' + L]);
    const sh = along(Kn, A); vc(C.pants, limb('sh' + body, LIMB.shin[lk], sh.len, legK), sh.p, sh.r, 1, ['thigh' + L, 'shin' + L, 'foot' + L]);
  }

  const ctx = { K, J, HC, R, sc, s3, add, vc, vm, gem, rivets, halos, hairM, hairC, fem, orc, VC, VM, C, skinC };
  ({ fighterHide: outfitHide, fighterSet: outfitSet, healer: outfitHealer, archer: outfitArcher, mage: outfitMage, orc: outfitOrc })[kind](ctx);

  const { meshes, skeleton } = K.bake(root);
  for (const [bn, col, size, p] of halos) { const b = rig.bones[bn], w = new THREE.Vector3(); b.getWorldPosition(w); const h = S.halo(col, size * 9, 0.55); h.position.set(p[0] - w.x, p[1] - w.y, p[2] - w.z); b.add(h); }
  root.userData.lod = { detail: [] };
  if (look.outline !== false) S.addOutline(root, { width: orc ? S.OUTLINE.monster : S.OUTLINE.hero });
  Object.assign(root.userData, { rig, parts: rig.bones, skeleton, height: (orc ? 2.25 : PR.total) * sc, kind: 'hero2', build, look: kind, gentle: kind === 'healer' || kind === 'mage' });
  void meshes; return root;
}

// ---------------------------------------------------------------------------------------------------------------
// HAIR: genuinely layered. A small hidden scalp cap, then locks that each have a root lift (volume at the crown),
// a swept mid-section and a pointed tip, in layers: crown volume -> bangs -> side/ear strands -> nape / back.
// ---------------------------------------------------------------------------------------------------------------
function buildHair(K, m, c, R, style, fem) {
  const HR = R * 1.04, bones = ['head'];
  const add = (pts, r0, r1, flat = 0.45, segs = 7, b = bones) => K.add(m, lock(pts, r0, r1, flat, 4, Math.min(segs, 7)), [0, 0, 0], [0, 0, 0], 1, { bones: b });
  K.add(m, P.sph(HR * 0.99, 20, 8, 0, TAU, 0, Math.PI * 0.5), [c[0], c[1] + 0.004, c[2] - 0.008], [0, 0, 0], [1, PR.headSY, 1.04], { bones });
  K.add(m, P.sph(HR, 16, 6, Math.PI - 0.5, Math.PI + 1.0, Math.PI * 0.45, Math.PI * 0.3), [c[0], c[1], c[2] - 0.008], [0, 0, 0], [1, PR.headSY, 1.04], { bones });
  const vol = style === 'swept' || style === 'tail' ? 1.2 : 1.12;
  // crown volume layer: locks rise off the scalp then fall back/outward (gives the silhouette its height)
  for (let i = 0; i < 8; i++) { const a = Math.PI + (i / 7 - 0.5) * 3.6; add([sp(HR * 0.9, 0.04 * Math.PI, a, c), sp(HR * vol, 0.2 * Math.PI, a, c), sp(HR * (vol + 0.02), 0.4 * Math.PI, a + 0.1, c), sp(HR * 1.06, 0.55 * Math.PI, a + 0.15, c)], 0.05, 0.016, 0.42); }
  if (style === 'swept' || style === 'tail') {
    // bangs: 4 heavy locks swept to one side + 2 thin strands falling between the eyes
    // swept to the side, tips end at the brow line so the eyes stay visible; one thin strand crosses between the eyes
    for (let i = 0; i < 4; i++) { const a = -0.75 + i * 0.38; add([sp(HR * 0.95, 0.1 * Math.PI, a - 0.25, c), sp(HR * 1.16, 0.26 * Math.PI, a, c), sp(HR * 1.12, (0.37 + (i % 2) * 0.04) * Math.PI, a + 0.32, c), sp(HR * 1.05, (0.43 + (i % 2) * 0.03) * Math.PI, a + 0.5, c)], 0.044, 0.01, 0.4, 7); }
    add([sp(HR * 0.98, 0.15 * Math.PI, -0.15, c), sp(HR * 1.12, 0.3 * Math.PI, -0.1, c), sp(HR * 1.08, 0.44 * Math.PI, 0.02, c), sp(HR * 1.04, 0.53 * Math.PI, 0.05, c)], 0.016, 0.004, 0.5);
    // top: spiky locks swept back with an upward kick at the tips, clear gaps between them
    for (let i = 0; i < 6; i++) { const a = Math.PI + (i - 2.5) * 0.36; add([sp(HR * 0.95, 0.12 * Math.PI, a * 0.0 + (i - 2.5) * 0.25, c), sp(HR * 1.2, 0.3 * Math.PI, a, c), sp(HR * 1.32, 0.48 * Math.PI, a, c).map((v, k) => k === 1 ? v + 0.035 : v)], 0.048, 0.01, 0.5, 6); }
    // side strands over the ears + sideburn points
    for (const s of [-1, 1]) { add([sp(HR, 0.3 * Math.PI, s * 1.3, c), sp(HR * 1.12, 0.5 * Math.PI, s * 1.35, c), [c[0] + s * R * 1.08, c[1] - 0.075, c[2] + 0.02]], 0.04, 0.01, 0.45); add([sp(HR, 0.34 * Math.PI, s * 1.05, c), sp(HR * 1.08, 0.52 * Math.PI, s * 1.08, c), [c[0] + s * R * 0.92, c[1] - 0.1, c[2] + 0.07]], 0.03, 0.007, 0.45); }
    // nape: short pointed strands over the neck
    for (let i = 0; i < 5; i++) { const a = Math.PI + (i - 2) * 0.38; add([sp(HR, 0.5 * Math.PI, a, c), sp(HR * 1.1, 0.66 * Math.PI, a, c), [c[0] + Math.sin(a) * R * 0.8, c[1] - R * 1.0 - (i % 2) * 0.02, c[2] + Math.cos(a) * R * 0.9]], 0.042, 0.008, 0.5, 6, ['head', 'neck']); }
    if (style === 'tail') { // small low ponytail with a leather tie
      const t0 = [c[0], c[1] - R * 0.4, c[2] - R * 1.0];
      for (let i = 0; i < 3; i++) add([t0, [t0[0] + (i - 1) * 0.02, t0[1] - 0.08, t0[2] - 0.06], [t0[0] + (i - 1) * 0.03, t0[1] - 0.2, t0[2] - 0.07]], 0.03, 0.008, 0.7, 6, ['head', 'neck', 'chest']);
      K.add(S.vcToon(), P.tor(0.022, 0.008, 3, 10), t0, [0.4, 0, 0], 1, { bones: ['head'], color: 0x3a2418 });
    }
  } else { // long: side-swept bangs, face-framing locks to the chest, layered back to mid-back with alternating lengths
    for (let i = 0; i < 7; i++) { const u = i / 6 * 2 - 1, a = u * 0.9; const len = 0.38 + (i % 3) * 0.035 + Math.abs(u) * 0.09; add([sp(HR * 0.96, 0.1 * Math.PI, a * 0.5 + 0.2, c), sp(HR * 1.1, 0.28 * Math.PI, a * 0.85 + 0.2, c), sp(HR * 1.07, len * Math.PI * 0.88, a - 0.12, c), sp(HR * 1.02, len * Math.PI, a - 0.22, c)], 0.036, 0.009, 0.4, 7); }
    for (const s of [-1, 1]) {
      add([sp(HR, 0.3 * Math.PI, s * 1.1, c), sp(HR * 1.1, 0.55 * Math.PI, s * 1.15, c), [c[0] + s * R * 1.0, c[1] - 0.16, c[2] + 0.06], [c[0] + s * R * 0.95, c[1] - 0.34, c[2] + 0.07]], 0.04, 0.01, 0.45, 9, ['head', 'neck', 'chest']);
      add([sp(HR, 0.35 * Math.PI, s * 1.45, c), sp(HR * 1.14, 0.58 * Math.PI, s * 1.5, c), [c[0] + s * R * 1.15, c[1] - 0.2, c[2] - 0.02], [c[0] + s * R * 1.05, c[1] - 0.4, c[2] - 0.03]], 0.045, 0.012, 0.45, 9, ['head', 'neck', 'chest']);
    }
    for (let i = 0; i < 11; i++) { const u = i / 10 * 2 - 1, a = Math.PI + u * 1.25, base = sp(HR * 0.98, 0.32 * Math.PI, a, c), mid = sp(HR * 1.14, 0.64 * Math.PI, a, c), L = 0.5 + (i % 2) * 0.07 + (i % 3) * 0.03;
      add([base, mid, [c[0] + Math.sin(a) * R * 1.0, c[1] - 0.22, c[2] + Math.cos(a) * R * 0.9 - 0.03], [c[0] + Math.sin(a) * R * 0.85, c[1] - L, c[2] + Math.cos(a) * R * 0.75 - 0.08]], 0.05, 0.012, 0.42, 10, ['head', 'neck', 'chest']); }
  }
  add([sp(HR, 0.03 * Math.PI, 0.3, c), [c[0] + 0.01, c[1] + HR * PR.headSY + 0.06, c[2] + 0.02], [c[0] - 0.02, c[1] + HR * PR.headSY + 0.085, c[2] + 0.06]], 0.012, 0.003, 0.5, 6); // ahoge
  void fem;
}

// ---------------------------------------------------------------------------------------------------------------
// OUTFITS
// ---------------------------------------------------------------------------------------------------------------
const GOLD = S.PAL.gold, DARK = 0x3a3440, CRIM = 0xb82a26, LEATH = 0x8a5432, LEATH_D = 0x4a2a1a, FUR = 0xeedcc0, BRONZE = S.PAL.bronze, STEEL = 0xc4ccd8, LINEN = 0xeee2c8;
/** torso sections scaled outward (for garments over the body): k widen, dz extra depth, yMin..yMax slice */
function garment(body, k, y0, y1, extra = {}) { return TORSO[body].filter((q) => q.y >= y0 - 1e-6 && q.y <= y1 + 1e-6).map((q) => ({ ...q, w: q.w * k + (extra.add || 0), d: q.d * k + (extra.add || 0) })); }
function boots(x, col, o = {}) {
  const { J, vc, sc } = x; const tall = o.tall ?? 0.42;
  for (const L of ['L', 'R']) {
    const A = J['foot' + L], s = L === 'L' ? 1 : -1;
    const sh = along([A[0], A[1] + tall * sc, A[2]], A);
    vc(col, lathe([[0.048, -sh.len - 0.02], [0.054, -sh.len * 0.55], [0.062, -0.05], [0.066, 0.0]], 12), sh.p, sh.r, 1, ['shin' + L, 'foot' + L]);
    vc(col, P.sph(0.06, 12, 8), [A[0], A[1] - 0.045, A[2] + 0.05], [0.05, 0, 0], [0.86, 0.72, 1.85], ['foot' + L]);
    vc(S.darken(col, 0.45), P.cyl(0.06, 0.062, 0.022, 14), [A[0], 0.012, A[2] + 0.05], [0, 0, 0], [0.88, 1, 1.9], ['foot' + L]);
    vc(S.darken(col, 0.45), P.box(0.07, 0.04, 0.06), [A[0], 0.03, A[2] - 0.04], [0, 0, 0], 1, ['foot' + L]); // heel
    if (o.wraps) for (let i = 0; i < 4; i++) vc(o.wraps, P.tor(0.058, 0.009, 3, 12), [A[0], A[1] + 0.08 + i * 0.07 * sc, A[2]], [Math.PI / 2 + (i % 2 ? 0.25 : -0.25), 0, 0], [1, 1, 1], ['shin' + L]);
    if (o.cuff) for (let i = 0; i < 9; i++) { const a = i / 9 * TAU; vc(o.cuff, P.ico(0.026, 0), [A[0] + Math.sin(a) * 0.064, A[1] + tall * sc + 0.01, A[2] + Math.cos(a) * 0.06], [i, i * 2, 0], [1, 0.8, 1], ['shin' + L]); }
    if (o.strap) { vc(o.strap, P.tor(0.062, 0.008, 3, 12), [A[0], A[1] + 0.2, A[2]], [Math.PI / 2, 0, 0], 1, ['shin' + L]); x.vm(BRONZE, P.box(0.02, 0.018, 0.008), [A[0] + s * 0.02, A[1] + 0.2, A[2] + 0.062], [0, 0, 0], 1, ['shin' + L]); }
  }
}
function belt(x, y, col, buckle = BRONZE, r = 0.18) { const { vc, vm, s3 } = x; vc(col, P.tor(r, 0.02, 4, 24), s3([0, y, 0]), [Math.PI / 2, 0, 0], [1.08, 0.78, 1], ['hips', 'spine']); vm(buckle, P.box(0.055, 0.045, 0.016), s3([0, y, r * 0.8]), [0, 0, 0], 1, ['hips']); vm(S.darken(buckle, 0.6), P.box(0.03, 0.025, 0.018), s3([0, y, r * 0.8]), [0, 0, 0], 1, ['hips']); }
function pouch(x, px, y, pz, col) { const { vc, vm, s3 } = x; vc(col, P.sph(0.045, 10, 6), s3([px, y, pz]), [0, Math.atan2(px, pz), 0], [0.95, 1, 0.6], ['hips'], { anchor: ['hips', 0.8] }); vc(S.darken(col, 0.8), P.sph(0.047, 10, 6, 0, TAU, 0, Math.PI * 0.4), s3([px, y + 0.005, pz]), [0, Math.atan2(px, pz), 0], [0.98, 1, 0.65], ['hips']); vm(BRONZE, P.oct(0.009), s3([px * 1.25, y - 0.01, pz * 1.28]), [0, 0, 0], 1, ['hips']); }
function sword(x, o) { // shared sword builder in the right hand frame
  const { J, add, vc, vm, gem } = x, W = J.handR, sm = frame([W[0], W[1] - 0.115, W[2] + 0.02], [-0.08, -1.0, 0.62]);
  const sw = (m, g, p, r = [0, 0, 0], s = 1, e = {}) => add(m, g, p, r, s, { bones: ['handR'], matrix: sm, ...e });
  vc(o.grip ?? LEATH_D, P.cyl(0.017, 0.017, o.big ? 0.15 : 0.12, 8), [0, 0, 0], [0, 0, 0], 1, ['handR'], { matrix: sm });
  if (o.big) { sw(x.VM, shape('guard2', (q) => { q.moveTo(-0.15, 0.06); q.quadraticCurveTo(-0.07, -0.01, 0, 0.02); q.quadraticCurveTo(0.07, -0.01, 0.15, 0.06); q.quadraticCurveTo(0.08, 0.05, 0.045, 0.07); q.lineTo(-0.045, 0.07); q.quadraticCurveTo(-0.08, 0.05, -0.15, 0.06); }, 0.034, 0.008), [0, 0.065, 0], [0, 0, 0], 1, { color: GOLD }); sw(x.VM, P.sph(0.028, 10, 8), [0, -0.095, 0], [0, 0, 0], 1, { color: GOLD }); }
  else { vm(0x8a8a90, P.box(0.17, 0.03, 0.032), [0, 0.07, 0], [0, 0, 0], 1, ['handR'], { matrix: sm }); vm(0x8a8a90, P.sph(0.024, 8, 6), [0, -0.07, 0], [0, 0, 0], 1, ['handR'], { matrix: sm }); }
  const L = o.big ? 0.78 : 0.62, w = o.big ? 0.042 : 0.032;
  sw(x.VM, shape('blade' + L, (q) => { q.moveTo(-w, 0); q.lineTo(w, 0); q.lineTo(w * 0.86, L); q.lineTo(0, L + 0.13); q.lineTo(-w * 0.86, L); q.closePath(); }, 0.012, 0.008), [0, o.big ? 0.13 : 0.085, 0], [0, 0, 0], 1, { color: o.big ? 0xd8dee8 : STEEL });
  sw(x.VM, P.box(0.01, L * 0.8, 0.016), [0, (o.big ? 0.13 : 0.085) + L * 0.45, 0], [0, 0, 0], 1, { color: S.darken(STEEL, 0.6), noOutline: true }); // fuller groove
  if (o.big) { sw(S.lanternMat(S.PAL.ember, 1.5), P.box(0.012, 0.64, 0.03), [0, 0.47, 0], [0, 0, 0], 1, { noOutline: true }); gem(S.PAL.ember, 0.022, [0, 0.095, 0.022], ['handR'], [0, 0, 0], [1, 1.3, 0.6], false, sm); }
}
function capeGeo(w, h) {
  return cached('cape3' + w + h, () => {
    const g = new THREE.PlaneGeometry(w, h, 12, 12), p = g.attributes.position;
    // folds deepen toward the hem: 5 pleats, flare, gentle backward curl
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), t = (h / 2 - p.getY(i)) / h; p.setXYZ(i, x * (1 + t * 0.65), -t * h, -Math.cos((x / w) * Math.PI) * 0.06 - t * t * 0.12 + Math.sin((x / w) * Math.PI * 5) * (0.008 + 0.03 * t)); }
    g.computeVertexNormals(); return g;
  });
}
function outfitHide(x) {
  // layered leather: linen shirt with short sleeves, laced leather doublet, 4-panel split skirt, crossed baldric,
  // two-lame pauldron, bracers with straps, belt + 2 pouches + knife, wrapped boots with fur cuffs
  const { J, add, vc, vm, s3, sc } = x;
  const jT = S.fabricTex({ base: 0x9a6038, accent: 0xb87a4a, pattern: 'leather', collar: 0.08, hem: 0.08, hemTier: 0, trim: 0x5a3420, worn: 1, size: 128, seed: 4 });
  const jM = S.clothMat(0xffffff, jT, { side: THREE.DoubleSide });
  add(jM, loft('doublet', garment('m', 1.07, 1.17, 1.81, { add: 0.006 }), 18), [0, 0, 0], [0, 0, 0], sc, { bones: ['hips', 'spine', 'chest'] });
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; add(jM, lathe([[0.215, 0.9], [0.192, 1.02], [0.18, 1.12], [0.182, 1.18]], 5, a - 0.62, 1.24), [0, 0, 0], [0, 0, 0], [1.05 * sc, sc, 0.78 * sc], { bones: ['hips', 'thighL', 'thighR'], anchor: ['hips', 0.5, 1.08] }); }
  for (const s of [-1, 1]) vc(0x6a4024, P.sph(0.07, 10, 6, 0, TAU, 0, Math.PI * 0.4), s3([s * 0.06, 1.8, 0.09]), [-0.9, s * 0.5, 0], [1, 0.4, 0.8], ['chest']); // collar lapels
  vc(0x2a160c, P.box(0.012, 0.22, 0.01), s3([0, 1.62, 0.14]), [-0.08, 0, 0], 1, ['chest'], { noOutline: true }); // front slit
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) vc(0xe8d8b0, P.box(0.05, 0.007, 0.006), s3([0, 1.53 + i * 0.05, 0.143 + i * 0.003]), [0, 0, s * 0.55], 1, ['chest'], { noOutline: true }); // laces
  for (const L of ['L', 'R']) { const U = J['upperArm' + L], E = J['forearm' + L], ua = along(U, lerp3(U, E, 0.45)); vc(LINEN, limb('sleeve', [[0, 0.074, 0.078], [0.6, 0.068, 0.068], [1, 0.07, 0.07]], ua.len), ua.p, ua.r, 1, ['upperArm' + L]); }
  belt(x, 1.16, LEATH_D); pouch(x, -0.15, 1.1, 0.09, LEATH); pouch(x, 0.17, 1.1, -0.04, 0x6a4024);
  vc(LEATH_D, P.box(0.035, 0.18, 0.02), s3([0.12, 1.05, -0.13]), [0.2, 0, -0.15], 1, ['hips', 'thighL'], { anchor: ['hips', 0.6] }); vc(0x3a2a20, P.cyl(0.01, 0.01, 0.07, 6), s3([0.105, 1.17, -0.12]), [0.2, 0, -0.15], 1, ['hips']);
  vc(LEATH_D, P.tor(0.205, 0.013, 3, 12), s3([0, 1.58, 0]), [Math.PI / 2 - 0.05, 0.62, 0], [1.08, 0.72, 1], ['spine', 'chest']);
  for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; vc(FUR, P.ico(0.042, 0), s3([Math.sin(a) * 0.135, 1.85 + (i % 2) * 0.01, Math.cos(a) * 0.095]), [i, i, 0], [1.1, 0.75, 1], ['chest', 'neck']); }
  const U = J.upperArmL, f = { anchor: ['chest', 0.35] };
  for (let i = 0; i < 2; i++) vc(i ? 0x7a4a2a : LEATH, P.sph(0.106 - i * 0.012, 14, 8, 0, TAU, 0, Math.PI / 2), [U[0] + 0.02 + i * 0.016, U[1] + 0.025 - i * 0.05, U[2]], [0, 0, -(0.45 + i * 0.22)], [1, 0.6, 1.12], ['upperArmL'], f);
  vc(LEATH_D, P.tor(0.1, 0.008, 3, 12), [U[0] + 0.03, U[1] - 0.01, U[2]], flatTilt(Math.PI / 2, -0.55), [1, 1.12, 1], ['upperArmL'], f);
  vm(BRONZE, P.sph(0.014, 6, 5), [U[0] + 0.07, U[1] + 0.06, U[2] + 0.05], [0, 0, 0], 1, ['upperArmL']);
  for (const L of ['L', 'R']) { const E = J['forearm' + L], W = J['hand' + L], fa = along(lerp3(E, W, 0.3), W); vc(LEATH, limb('bracer', [[0, 0.052, 0.048], [1, 0.046, 0.04]], fa.len), fa.p, fa.r, 1, ['forearm' + L, 'hand' + L]); for (const t of [0.35, 0.7]) vc(LEATH_D, P.tor(0.05, 0.007, 3, 12), lerp3(lerp3(E, W, 0.3), W, t), [Math.PI / 2, 0, 0], [1, 1, 0.85], ['forearm' + L]); vc(FUR, P.tor(0.045, 0.01, 3, 12), W, [Math.PI / 2, 0, 0], 1, ['hand' + L]); }
  boots(x, LEATH, { cuff: FUR, wraps: 0xd8c8a0 });
  sword(x, {});
  const E = J.forearmL, Wl = J.handL, c = [E[0] * 0.45 + Wl[0] * 0.55 + 0.06, E[1] * 0.45 + Wl[1] * 0.55, E[2] * 0.45 + Wl[2] * 0.55 + 0.01], bm = frame(c, [1, 0, 0.75]);
  add(S.clothMat(0xffffff, buckler()), P.cyl(0.17, 0.17, 0.03, 22), [0, 0, 0], [0, 0, 0], 1, { bones: ['forearmL'], matrix: bm });
  vm(BRONZE, P.tor(0.17, 0.018, 4, 24), [0, 0, 0], [Math.PI / 2, 0, 0], 1, ['forearmL'], { matrix: bm });
  vm(BRONZE, P.sph(0.04, 10, 6, 0, TAU, 0, Math.PI / 2), [0, 0.014, 0], [0, 0, 0], 1, ['forearmL'], { matrix: bm });
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; vm(BRONZE, P.oct(0.01), [Math.cos(a) * 0.15, 0.018, Math.sin(a) * 0.15], [0, 0, 0], 1, ['forearmL'], { matrix: bm }); }
}
function outfitSet(x) {
  // Cinderguard Warplate: plate with depth (overlapping lames, rims, rivets), visible cloth/mail under-layer, cape folds
  const { J, add, vc, vm, gem, rivets, s3, sc, HC, R } = x;
  const plateM = S.metalMat('tinted', CRIM, { map: S.plateTex({ base: 0xffffff, trim: GOLD, tier: 2, wear: 1 }) });
  const damask = S.fabricTex({ base: 0x7a1a20, accent: 0xa83030, pattern: 'damask', hem: 0.14, hemTier: 3, trim: GOLD, gem: S.PAL.ember, worn: 0.5, size: 256, seed: 2 });
  const tab = S.clothMat(0xffffff, damask, { side: THREE.DoubleSide });
  const mail = S.toonMat(0xffffff, { map: S.fabricTex({ base: 0x8a8a98, pattern: 'scales', folds: false, size: 128 }), shade: S.SHADE.metal, ramp: 'crisp' });
  for (const a of [0, Math.PI]) add(tab, lathe([[0.25, 0.68], [0.215, 0.86], [0.19, 1.02], [0.18, 1.18]], 7, a - 0.62, 1.24), [0, 0, 0], [0, 0, 0], [1.05 * sc, sc, 0.84 * sc], { bones: ['hips', 'thighL', 'thighR'], anchor: ['hips', 0.4, 1.05] });
  add(mail, lathe([[0.205, 0.95], [0.19, 1.06], [0.18, 1.18]], 16), [0, 0, 0], [0, 0, 0], [1.07 * sc, sc, 0.8 * sc], { bones: ['hips', 'thighL', 'thighR'], anchor: ['hips', 0.5, 1.05] });
  // cuirass + raised pectoral plate with rolled gold rims + rivet rows
  add(plateM, loft('cuirass', garment('m', 1.1, 1.38, 1.86, { add: 0.008 }), 14), [0, 0, 0], [0, 0, 0], sc, { bones: ['spine', 'chest'] });
  add(plateM, lathe([[0.2, 1.55], [0.228, 1.64], [0.236, 1.72], [0.22, 1.79], [0.18, 1.84]], 9, -1.15, 2.3), [0, 0, 0], [0, 0, 0], [1.08 * sc, sc, 0.62 * sc], { bones: ['chest'] });
  vm(GOLD, P.tor(0.2, 0.01, 3, 12, 2.3), s3([0, 1.552, 0]), [Math.PI / 2, 0, Math.PI / 2 - (-1.15) - 2.3], [1.08, 0.62, 1], ['chest']);
  vm(GOLD, P.tor(0.18, 0.01, 3, 12, 2.3), s3([0, 1.84, 0]), [Math.PI / 2, 0, Math.PI / 2 - (-1.15) - 2.3], [1.08, 0.62, 1], ['chest']);
  rivets(GOLD, 0.205, 1.57, 7, ['chest'], -1.0, 1.0, 0.64, 1.08);
  // abdominal lames: 3 overlapping bands, each flaring at the lower edge, dark steel with a bright rim
  for (let i = 0; i < 3; i++) { const y = 1.22 + i * 0.075; vm(i % 2 ? 0x7a1e22 : 0x9a2a2a, lathe([[0.19 - i * 0.004, y], [0.183 - i * 0.004, y + 0.05], [0.176 - i * 0.004, y + 0.085]], 18), [0, 0, 0], [0, 0, 0], [1.12 * sc, sc, 0.8 * sc], ['hips', 'spine']); vm(GOLD, P.tor(0.19 - i * 0.004, 0.006, 3, 12), s3([0, y + 0.002, 0]), [Math.PI / 2, 0, 0], [1.12, 0.8, 1], ['hips', 'spine']); }
  // gorget: 2 stacked rings
  vm(0x7a1e22, P.tor(0.115, 0.03, 5, 20), s3([0, 1.875, 0]), [Math.PI / 2, 0, 0], [1.12, 0.86, 1.3], ['chest', 'neck']); vm(GOLD, P.tor(0.1, 0.02, 4, 18), s3([0, 1.92, 0]), [Math.PI / 2, 0, 0], [1.1, 0.88, 1], ['neck']);
  vm(GOLD, shape('chestV2', (q) => { q.moveTo(-0.13, 0.1); q.quadraticCurveTo(0, -0.03, 0.13, 0.1); q.lineTo(0.112, 0.125); q.quadraticCurveTo(0, 0.025, -0.112, 0.125); q.closePath(); }, 0.012, 0.005), s3([0, 1.6, 0.17]), [-0.15, 0, 0], 1, ['chest']);
  vm(GOLD, P.tor(0.036, 0.009, 3, 12), s3([0, 1.69, 0.178]), [-0.2, 0, 0], 1, ['chest']);
  gem(S.PAL.ember, 0.03, s3([0, 1.69, 0.184]), ['chest'], [-0.2, 0, 0], [1, 1.3, 0.6], true);
  belt(x, 1.17, LEATH_D, GOLD, 0.185);
  // tassets: 3 overlapping lames per side with gold edges + rivets, skinned to the thigh
  for (const L of ['L', 'R']) { const s = L === 'L' ? 1 : -1, a0 = s > 0 ? 0.1 : -1.5;
    for (let i = 0; i < 3; i++) { const y = 0.9 + i * 0.075; add(plateM, lathe([[0.118 - i * 0.004, y], [0.106 - i * 0.004, y + 0.09]], 6, a0, 1.4), s3([s * 0.1, 0, 0.0]), [0, 0, 0], [1.08, 1, 1.0], { bones: ['hips', 'thigh' + L], anchor: ['thigh' + L, 0.6] }); vm(GOLD, P.tor(0.118 - i * 0.004, 0.007, 3, 10, 1.4), s3([s * 0.1, y + 0.003, 0]), [Math.PI / 2, 0, Math.PI / 2 - a0 - 1.4], [1.08, 1, 1], ['thigh' + L], { anchor: ['thigh' + L, 0.6] }); }
  }
  for (const L of ['L', 'R']) {
    const s = L === 'L' ? 1 : -1, U = J['upperArm' + L], bones = ['upperArm' + L], f = { anchor: ['chest', 0.4] };
    for (let i = 0; i < 3; i++) add(plateM, P.sph(0.12 - i * 0.012, 16, 8, 0, TAU, 0, Math.PI / 2), [U[0] + s * (0.025 + i * 0.014), U[1] + 0.035 - i * 0.048, U[2]], [0, 0, -s * (0.4 + i * 0.16)], [1, 0.6, 1.14], { bones, ...f });
    for (let i = 0; i < 3; i++) vm(GOLD, P.tor(0.118 - i * 0.012, 0.008, 3, 12), [U[0] + s * (0.025 + i * 0.014 + 0.012), U[1] + 0.035 - i * 0.048 - 0.012, U[2]], flatTilt(Math.PI / 2, -s * (0.4 + i * 0.16)), [1, 1.14, 1], bones, f);
    vm(DARK, shape('ridge', (q) => { q.moveTo(-0.07, 0); q.quadraticCurveTo(0, 0.02, 0.07, 0); q.quadraticCurveTo(0.02, 0.06, -0.03, 0.13); q.quadraticCurveTo(-0.02, 0.05, -0.07, 0); }, 0.012, 0.005), [U[0] + s * 0.035, U[1] + 0.095, U[2]], [0, Math.PI / 2, -s * 0.35], 1, bones, f);
    gem(S.PAL.ember, 0.016, [U[0] + s * 0.075, U[1] + 0.07, U[2] + 0.06], bones);
    const E = J['forearm' + L], W = J['hand' + L], fa = along(lerp3(E, W, 0.25), W);
    add(plateM, limb('vamb', [[0, 0.054, 0.052], [0.5, 0.056, 0.05], [1, 0.05, 0.044]], fa.len), fa.p, fa.r, 1, { bones: ['forearm' + L, 'hand' + L] });
    vm(GOLD, P.tor(0.056, 0.01, 3, 12), W, [Math.PI / 2, 0, 0], 1, ['hand' + L]);
    vm(CRIM, P.sph(0.055, 10, 6, 0, TAU, 0, Math.PI / 2), [E[0], E[1], E[2] - 0.02], [-1.5, 0, 0], [1, 1, 0.8], ['forearm' + L, 'upperArm' + L]); // couter
    vm(DARK, P.sph(0.043, 10, 8), [W[0], W[1] - 0.06, W[2]], [0, 0, 0], [0.7, 1.1, 1.02], ['hand' + L]);
    const Kn = J['shin' + L], A = J['foot' + L];
    add(plateM, lathe([[0.074, 0.66], [0.09, 0.78], [0.1, 0.9]], 8, -0.9, 1.8), s3([Kn[0] / sc, 0, 0]), [0, 0, 0], [1.02, 1, 1.05], { bones: ['thigh' + L] });
    vm(CRIM, P.sph(0.066, 12, 8, 0, TAU, 0, Math.PI / 2), [Kn[0], Kn[1], Kn[2] + 0.03], [1.4, 0, 0], [1, 1, 0.75], ['shin' + L], { anchor: ['thigh' + L, 0.35] });
    vm(GOLD, shape('kfan', (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.07, 0.02, 0.08, 0.08); q.quadraticCurveTo(0.03, 0.06, 0, 0.05); q.closePath(); }, 0.01, 0.004), [Kn[0] + s * 0.055, Kn[1] - 0.03, Kn[2] + 0.02], [0, s * 1.2, 0], [s, 1, 1], ['shin' + L]);
    const gr = along([Kn[0], Kn[1] - 0.06, Kn[2]], [A[0], A[1] + 0.03, A[2]]);
    add(plateM, limb('greave', [[0, 0.064, 0.064], [0.35, 0.066, 0.07, 0, 0.2], [1, 0.054, 0.054]], gr.len), gr.p, gr.r, 1, { bones: ['shin' + L, 'foot' + L] });
    vm(GOLD, P.box(0.012, gr.len * 0.8, 0.02), [(Kn[0] + A[0]) / 2, (Kn[1] + A[1]) / 2 - 0.02, (Kn[2] + A[2]) / 2 + 0.068], [0, 0, 0], 1, ['shin' + L]);
    vm(GOLD, P.tor(0.062, 0.01, 3, 12), [A[0], A[1] + 0.05, A[2]], [Math.PI / 2, 0, 0], 1, ['shin' + L]);
    for (let i = 0; i < 4; i++) { vm(i === 3 ? DARK : CRIM, P.sph(0.066 - i * 0.004, 12, 8, 0, TAU, 0, Math.PI / 2), [A[0], A[1] - 0.03, A[2] + 0.0 + i * 0.04], [0.5 + i * 0.25, 0, 0], [0.92, 0.6, 1.1], ['foot' + L]); if (i < 3) vm(GOLD, P.tor(0.06 - i * 0.004, 0.005, 3, 12, Math.PI), [A[0], A[1] - 0.035 + 0.004, A[2] + 0.02 + i * 0.04], [0.5 + i * 0.25 - Math.PI / 2, 0, 0], [0.92, 1.1, 1], ['foot' + L]); }
    vc(0x241418, P.cyl(0.064, 0.066, 0.022, 14), [A[0], 0.012, A[2] + 0.05], [0, 0, 0], [0.92, 1, 1.9], ['foot' + L]);
  }
  const capeT = S.fabricTex({ base: 0x9a2026, accent: 0xc83a3a, pattern: 'ember', hem: 0.1, hemTier: 2, trim: GOLD, worn: 0.6, size: 256, seed: 6 });
  add(S.clothMat(0xffffff, capeT, { side: THREE.DoubleSide }), capeGeo(0.48, 1.12), s3([0, 1.85, -0.17]), [0, 0, 0], sc, { bones: ['capeA', 'capeB'] });
  for (const s of [-1, 1]) vm(GOLD, P.sph(0.03, 10, 8), s3([s * 0.16, 1.82, -0.135]), [0, 0, 0], 1, ['chest']);
  vm(GOLD, P.tor(R * 1.12, 0.009, 3, 12), [HC[0], HC[1] + 0.075, HC[2] - 0.01], [Math.PI / 2 + 0.3, 0, 0], [1, 1, 1.05], ['head']);
  for (const s of [-1, 1]) vm(GOLD, shape('wing2', (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.03, 0.05, 0.09, 0.09); q.quadraticCurveTo(0.07, 0.055, 0.08, 0.045); q.quadraticCurveTo(0.05, 0.03, 0.06, 0.018); q.quadraticCurveTo(0.03, 0.012, 0.025, -0.01); q.closePath(); }, 0.007, 0.003), [HC[0] + s * 0.16, HC[1] + 0.065, HC[2] - 0.035], [0, s * -1.3, 0], [s, 1, 1], ['head']);
  gem(S.PAL.ember, 0.016, [HC[0], HC[1] + 0.125, HC[2] + 0.155], ['head'], [-0.35, 0, 0]);
  sword(x, { big: true, grip: 0x2a1a20 });
  const E = J.forearmL, Wl = J.handL, c = [E[0] * 0.45 + Wl[0] * 0.55 + 0.065, E[1] * 0.45 + Wl[1] * 0.55, E[2] * 0.45 + Wl[2] * 0.55 + 0.01];
  const bm = new THREE.Matrix4().compose(V3(c), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2 - 0.35, 0)), V3([1, 1, 1]));
  const kite = (q, k = 1) => { q.moveTo(0, -0.27 * k); q.quadraticCurveTo(0.18 * k, -0.07 * k, 0.17 * k, 0.15 * k); q.quadraticCurveTo(0.09 * k, 0.2 * k, 0, 0.19 * k); q.quadraticCurveTo(-0.09 * k, 0.2 * k, -0.17 * k, 0.15 * k); q.quadraticCurveTo(-0.18 * k, -0.07 * k, 0, -0.27 * k); };
  vm(GOLD, shape('kiteRim2', (q) => kite(q, 1.08), 0.026, 0.008), [0, 0, -0.01], [0, 0, 0], 1, ['forearmL'], { matrix: bm });
  add(S.metalMat('tinted', 0xffffff, { map: crest() }), shape('kite2', (q) => kite(q, 1), 0.034, 0.007), [0, 0, 0.004], [0, 0, 0], 1, { bones: ['forearmL'], matrix: bm });
  for (let i = 0; i < 6; i++) { const t = i / 5; vm(GOLD, P.oct(0.01), [(t - 0.5) * 0.28, 0.15, 0.024], [0, 0, 0], 1, ['forearmL'], { matrix: bm }); }
}
function outfitHealer(x) {
  const { J, add, vc, vm, gem, s3, sc, HC, R, hairM, halos } = x;
  const robeT = S.fabricTex({ base: 0xfbf4e4, accent: 0xdcefe2, pattern: 'damask', hem: 0.1, hemTier: 2, trim: 0x2fa880, gem: S.PAL.amber, size: 256, seed: 5 });
  add(S.clothMat(0xffffff, robeT), lathe([[0.3, 0.06], [0.27, 0.3], [0.215, 0.7], [0.18, 1.05], [0.175, 1.18]], 20), [0, 0, 0], [0, 0, 0], [1.05 * sc, sc, 0.8 * sc], { bones: ['hips', 'thighL', 'thighR', 'shinL', 'shinR'], anchor: ['hips', 0.55, 1.1] });
  const capT = S.fabricTex({ base: 0x2fa880, accent: 0x4ac8a0, pattern: 'diamond', hem: 0.22, hemTier: 2, trim: GOLD, size: 128, seed: 3 });
  add(S.clothMat(0xffffff, capT), lathe([[0.3, 1.56], [0.28, 1.64], [0.24, 1.73], [0.16, 1.82], [0.07, 1.87]], 18), [0, 0, 0], [0, 0, 0], [1.0 * sc, sc, 0.86 * sc], { bones: ['chest', 'spine', 'upperArmL', 'upperArmR'], anchor: ['chest', 0.6] });
  vc(0xfbf4e4, lathe([[0.075, 0], [0.068, 0.05], [0.07, 0.08]], 12), s3([0, 1.84, 0]), [0, 0, 0], [1, 1, 0.9], ['chest', 'neck']); // high collar
  vm(GOLD, P.tor(0.14, 0.014, 3, 12), s3([0, 1.39, 0]), [Math.PI / 2, 0, 0], [1, 0.8, 1], ['spine']);
  for (const s of [-1, 1]) { vm(GOLD, P.sph(0.036, 10, 8), s3([s * 0.045, 1.39, -0.12]), [0, 0, s * 0.6], [1.3, 0.75, 0.6], ['spine']); vc(0x2fa880, P.box(0.035, 0.24, 0.01), s3([s * 0.035, 1.25, -0.125]), [0.1, 0, s * 0.12], 1, ['hips', 'spine'], { anchor: ['hips', 0.6] }); } // sash tails
  gem(S.PAL.teal, 0.02, s3([0, 1.8, 0.1]), ['chest'], [-0.4, 0, 0], [1, 1.3, 0.6], true);
  pouch(x, 0.18, 1.12, 0.06, 0x9a6a40);
  for (const L of ['L', 'R']) { const E = J['forearm' + L], W = J['hand' + L], fa = along(lerp3(J['upperArm' + L], E, 0.6), W); add(S.clothMat(0xffffff, S.fabricTex({ base: 0xfbf4e4, accent: 0xdcefe2, pattern: 'damask', trim: 0x2fa880, hem: 0.22, hemTier: 1, size: 128 })), lathe([[0.085, -fa.len + 0.03], [0.064, -fa.len * 0.55], [0.052, -0.05], [0.05, 0.04]], 14), fa.p, fa.r, 1, { bones: ['upperArm' + L, 'forearm' + L] }); }
  for (const L of ['L', 'R']) { const A = J['foot' + L]; vc(0xb07a4a, P.sph(0.05, 10, 8), [A[0], A[1] - 0.05, A[2] + 0.05], [0, 0, 0], [0.85, 0.7, 1.8], ['foot' + L]); }
  for (let i = 0; i < 7; i++) add(hairM, P.sph(0.028 - i * 0.0016, 10, 8), [HC[0] + 0.12 - i * 0.003, HC[1] - 0.14 - i * 0.05, HC[2] + 0.07 + i * 0.008], [0, 0, (i % 2 ? 0.4 : -0.4)], [1, 1.3, 0.9], { bones: ['head', 'neck', 'chest'] });
  for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; vc(0xff9ab8, P.sph(0.016, 8, 6), [HC[0] - 0.13 + Math.cos(a) * 0.02, HC[1] + 0.08 + Math.sin(a) * 0.02, HC[2] + 0.09], [0, 0, a], [1, 0.6, 0.45], ['head']); }
  vc(0xffe07a, P.sph(0.011, 8, 6), [HC[0] - 0.13, HC[1] + 0.08, HC[2] + 0.1], [0, 0, 0], 1, ['head']);
  const W = J.handR, fl = [W[0] + 0.01, W[1] - 0.15, W[2] + 0.04];
  add(S.lanternMat(S.PAL.teal, 1.0), lathe([[0.0, -0.045], [0.034, -0.04], [0.042, -0.01], [0.028, 0.018], [0.012, 0.03]], 12), fl, [0, 0, 0], 1, { bones: ['handR'], noOutline: true });
  add(S.toonMat(0xd8f4ff, { opacity: 0.35, rim: [0xffffff, 0.8, 0.4] }), lathe([[0.0, -0.05], [0.04, -0.045], [0.048, -0.01], [0.032, 0.03], [0.014, 0.045], [0.014, 0.075]], 12), fl, [0, 0, 0], 1, { bones: ['handR'], noOutline: true });
  vc(0x9a6a40, P.cyl(0.014, 0.012, 0.025, 8), [fl[0], fl[1] + 0.085, fl[2]], [0, 0, 0], 1, ['handR']);
  halos.push(['handR', S.PAL.teal, 0.05, fl]); void R;
}
function outfitArcher(x) {
  // forest ranger: green hooded short cape, laced leather jerkin, green tunic skirt, quiver, bow, long bracer, tall strapped boots
  const { J, add, vc, vm, s3, sc, HC } = x, A = S.CLASS_PAL.archer;
  const jT = S.fabricTex({ base: 0x7a4a2a, accent: 0x9a6a3a, pattern: 'leather', collar: 0.07, hem: 0.06, hemTier: 0, trim: 0x3a2414, worn: 0.8, size: 128, seed: 7 });
  add(S.clothMat(0xffffff, jT), loft('jerkin', garment('m', 1.07, 1.28, 1.81, { add: 0.006 }), 18), [0, 0, 0], [0, 0, 0], sc, { bones: ['hips', 'spine', 'chest'] });
  const tun = S.clothMat(0xffffff, S.fabricTex({ base: 0x3e7a44, accent: 0x5a9a50, pattern: 'diamond', hem: 0.12, hemTier: 1, trim: 0xd8a24a, size: 128, seed: 2 }), { side: THREE.DoubleSide });
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; add(tun, lathe([[0.22, 0.86], [0.195, 1.0], [0.18, 1.14], [0.176, 1.3]], 5, a - 0.7, 1.4), [0, 0, 0], [0, 0, 0], [1.05 * sc, sc, 0.8 * sc], { bones: ['hips', 'thighL', 'thighR'], anchor: ['hips', 0.5, 1.08] }); }
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) vc(0xe8d8b0, P.box(0.05, 0.007, 0.006), s3([0, 1.48 + i * 0.06, 0.142]), [0, 0, s * 0.55], 1, ['chest', 'spine'], { noOutline: true });
  // hooded capelet (hood down, gathered behind the neck)
  const hoodT = S.fabricTex({ base: 0x2e6a3a, accent: 0x3e8a4a, pattern: 'plain', hem: 0.12, hemTier: 1, trim: 0xd8a24a, size: 128, seed: 9 });
  add(S.clothMat(0xffffff, hoodT, { side: THREE.DoubleSide }), lathe([[0.32, 1.52], [0.29, 1.62], [0.24, 1.73], [0.16, 1.83], [0.09, 1.88]], 18, 0.4, TAU - 0.8), [0, 0, 0], [0, 0, 0], [1.02 * sc, sc, 0.88 * sc], { bones: ['chest', 'spine', 'upperArmL', 'upperArmR'], anchor: ['chest', 0.6] });
  vc(0x2e6a3a, P.sph(0.12, 12, 8), s3([0, 1.9, -0.13]), [0.4, 0, 0], [1.1, 0.7, 0.8], ['chest', 'neck']);
  vm(A.trim, P.sph(0.022, 8, 6), s3([0, 1.83, 0.11]), [0, 0, 0], [1, 1, 0.5], ['chest']); // cloak clasp
  belt(x, 1.14, 0x3a2414, A.trim); pouch(x, -0.16, 1.08, 0.09, 0x6a4024); pouch(x, 0.05, 1.08, 0.18, 0x7a5030);
  // quiver on the back with arrows (fletching = class colours)
  const qm = frame(s3([-0.06, 1.55, -0.17]), [-0.35, 1, -0.12]);
  vc(0x6a4024, P.cyl(0.045, 0.04, 0.5, 10), [0, 0, 0], [0, 0, 0], 1, ['chest', 'spine'], { matrix: qm });
  vm(A.trim, P.tor(0.046, 0.008, 3, 12), [0, 0.22, 0], [Math.PI / 2, 0, 0], 1, ['chest'], { matrix: qm });
  for (let i = 0; i < 5; i++) { const ox = (i % 3 - 1) * 0.02, oz = (i < 3 ? 0.012 : -0.012); vc(0xc8a878, P.cyl(0.004, 0.004, 0.12, 4), [ox, 0.3, oz], [0, 0, 0], 1, ['chest'], { matrix: qm, noOutline: true }); vc(i % 2 ? 0xd83a2a : 0xf4ecd8, P.cone(0.014, 0.06, 4), [ox, 0.37, oz], [0, 0, 0], [1, 1, 0.3], ['chest'], { matrix: qm, noOutline: true }); }
  vc(0x3a2414, P.tor(0.24, 0.012, 3, 12), s3([0, 1.58, 0]), [Math.PI / 2 - 0.05, -0.62, 0], [1.08, 0.72, 1], ['spine', 'chest']); // quiver strap
  // bracer (bow arm) + gloves, boots
  const E = J.forearmL, W = J.handL, fa = along(lerp3(E, W, 0.1), W);
  vc(0x6a4024, limb('bracerL', [[0, 0.056, 0.05], [1, 0.048, 0.042]], fa.len), fa.p, fa.r, 1, ['forearmL', 'handL']);
  for (const t of [0.3, 0.6, 0.9]) vm(A.trim, P.oct(0.009), lerp3(lerp3(E, W, 0.1), W, t).map((v, k) => k === 2 ? v + 0.05 : v), [0, 0, 0], 1, ['forearmL']);
  boots(x, 0x5a3420, { tall: 0.48, strap: 0x3a2414 });
  // recurve bow in the left hand: two swept limbs + grip wrap + string
  const bf = frame([W[0] + 0.01, W[1] - 0.115, W[2] + 0.02], [0, 1, 0.05], Math.PI / 2);
  const limbG = lock([[0, 0.04, 0], [0, 0.3, -0.09], [0, 0.55, -0.03], [0, 0.64, 0.06]], 0.026, 0.011, 0.55, 5, 8);
  for (const s of [1, -1]) add(x.VC, limbG, [0, 0, 0], [0, 0, 0], [1, s, 1], { bones: ['handL'], matrix: bf, color: 0x6a3a1a });
  vc(0xd8a24a, P.cyl(0.022, 0.022, 0.1, 8), [0, 0, 0], [0, 0, 0], 1, ['handL'], { matrix: bf });
  vc(0xf4ecd8, P.cyl(0.003, 0.003, 1.22, 4), [0, 0, 0.05], [0, 0, 0], 1, ['handL'], { matrix: bf, noOutline: true });
  for (const s of [1, -1]) vm(A.trim, P.oct(0.013), [0, s * 0.62, 0.05], [0, 0, 0], 1, ['handL'], { matrix: bf });
  vc(0x3a2414, P.tor(R0(HC) * 1.08, 0.012, 3, 12), [HC[0], HC[1] + 0.07, HC[2] - 0.01], [Math.PI / 2 + 0.3, 0, 0], 1, ['head']); // headband
}
const R0 = () => PR.headR;
function outfitMage(x) {
  // arcanist: violet star-damask robe, high flared collar, layered midnight capelet with gold, sash, bell sleeves, crystal staff
  const { J, add, vc, vm, gem, s3, sc, HC, R, halos } = x, M = S.CLASS_PAL.mage;
  const robeT = S.fabricTex({ base: 0x5a32b8, accent: 0x7a52d8, pattern: 'diamond', hem: 0.12, hemTier: 3, trim: GOLD, gem: 0xd84aff, size: 256, seed: 11 });
  add(S.clothMat(0xffffff, robeT), lathe([[0.31, 0.04], [0.28, 0.3], [0.22, 0.7], [0.18, 1.05], [0.175, 1.18]], 20), [0, 0, 0], [0, 0, 0], [1.05 * sc, sc, 0.82 * sc], { bones: ['hips', 'thighL', 'thighR', 'shinL', 'shinR'], anchor: ['hips', 0.55, 1.1] });
  add(S.clothMat(0xffffff, S.fabricTex({ base: 0x2a1a4a, accent: 0x3a2a6a, pattern: 'ember', hem: 0.0, size: 128, seed: 4 })), loft('mageBod', garment('f', 1.05, 1.16, 1.83, { add: 0.005 }), 18), [0, 0, 0], [0, 0, 0], sc, { bones: ['hips', 'spine', 'chest'] });
  const capT = S.fabricTex({ base: 0x241a44, accent: 0x34286a, pattern: 'damask', hem: 0.25, hemTier: 3, trim: GOLD, gem: 0xd84aff, size: 128, seed: 6 });
  add(S.clothMat(0xffffff, capT, { side: THREE.DoubleSide }), lathe([[0.33, 1.5], [0.3, 1.6], [0.25, 1.71], [0.16, 1.81], [0.08, 1.85]], 18), [0, 0, 0], [0, 0, 0], [1.0 * sc, sc, 0.88 * sc], { bones: ['chest', 'spine', 'upperArmL', 'upperArmR'], anchor: ['chest', 0.6] });
  add(S.clothMat(0xffffff, capT, { side: THREE.DoubleSide }), lathe([[0.16, 1.83], [0.11, 1.87], [0.085, 1.93], [0.11, 1.98]], 16, Math.PI * 0.6, Math.PI * 0.8), [0, 0, 0], [0, 0, 0], [1, sc, 1], { bones: ['chest', 'neck'] }); // flared collar (back)
  vm(GOLD, P.tor(0.135, 0.014, 3, 12), s3([0, 1.4, 0]), [Math.PI / 2, 0, 0], [1, 0.8, 1], ['spine']);
  gem(0xd84aff, 0.024, s3([0, 1.4, 0.115]), ['spine'], [0, 0, 0], [1, 1.3, 0.6]);
  vc(0x3a2a6a, P.box(0.05, 0.3, 0.01), s3([0.05, 1.22, 0.14]), [-0.05, 0, 0.08], 1, ['hips', 'spine'], { anchor: ['hips', 0.6] }); // sash tail
  for (const L of ['L', 'R']) { const E = J['forearm' + L], W = J['hand' + L], fa = along(lerp3(J['upperArm' + L], E, 0.5), W); add(S.clothMat(0xffffff, S.fabricTex({ base: 0x5a32b8, accent: 0x7a52d8, pattern: 'plain', trim: GOLD, hem: 0.22, hemTier: 2, size: 128 })), lathe([[0.1, -fa.len + 0.04], [0.07, -fa.len * 0.55], [0.055, -0.05], [0.052, 0.04]], 14), fa.p, fa.r, 1, { bones: ['upperArm' + L, 'forearm' + L] }); }
  for (const L of ['L', 'R']) { const A = J['foot' + L]; vc(0x2a1a3a, P.sph(0.05, 10, 8), [A[0], A[1] - 0.05, A[2] + 0.06], [0, 0, 0], [0.8, 0.7, 2.0], ['foot' + L]); }
  // circlet with a drop gem
  vm(GOLD, P.tor(R * 1.1, 0.008, 3, 12), [HC[0], HC[1] + 0.07, HC[2] - 0.005], [Math.PI / 2 + 0.32, 0, 0], 1, ['head']);
  gem(0xd84aff, 0.014, [HC[0], HC[1] + 0.06, HC[2] + 0.165], ['head'], [0, 0, 0], [1, 1.5, 0.6]);
  // staff: dark wood shaft, gold crescent head, floating amethyst crystal (+ halo)
  const W = J.handR, st = frame([W[0], W[1] - 0.115, W[2] + 0.03], [0.02, 1, 0.1]);
  vc(0x3a2418, P.cyl(0.016, 0.02, 1.7, 8), [0, 0.15, 0], [0, 0, 0], 1, ['handR'], { matrix: st });
  for (const y of [-0.55, 0.7]) vm(GOLD, P.tor(0.022, 0.007, 3, 12), [0, y, 0], [Math.PI / 2, 0, 0], 1, ['handR'], { matrix: st });
  vm(GOLD, shape('crescent', (q) => { q.absarc(0, 0, 0.12, -0.3, Math.PI + 0.3, false); q.absarc(0, 0.03, 0.09, Math.PI + 0.5, -0.5, true); }, 0.02, 0.006), [0, 1.0, 0], [0, 0, 0], 1, ['handR'], { matrix: st });
  add(S.gemMat(0xd84aff, 1.1), P.oct(0.05), [0, 1.08, 0], [0, 0.5, 0], [1, 1.6, 1], { bones: ['handR'], matrix: st, noOutline: true });
  const wp = new THREE.Vector3(0, 1.08, 0).applyMatrix4(st); halos.push(['handR', 0xd84aff, 0.09, [wp.x, wp.y, wp.z]]);
  void M;
}
function outfitOrc(x) {
  // Orc Brute (menacing): scrap plate on one shoulder with spikes, chain + skull belt, worn loincloth, wrapped forearms,
  // fur mantle, huge jagged cleaver. Dark accents, glowing eyes, hunched heavy silhouette.
  const { J, add, vc, vm, s3, sc, skinC } = x;
  const rust = S.metalMat('tinted', 0x6a5a5a, { map: S.plateTex({ base: 0xffffff, trim: 0x8a5a3a, tier: 1, wear: 1.5 }) });
  const loinT = S.fabricTex({ base: 0x5a2a1a, accent: 0x7a3a2a, pattern: 'leather', hem: 0.1, hemTier: 0, trim: 0x2a1410, worn: 1.5, size: 128, seed: 13 });
  const loin = S.clothMat(0xffffff, loinT, { side: THREE.DoubleSide });
  for (const a of [0, Math.PI]) add(loin, lathe([[0.27, 0.78], [0.25, 0.95], [0.24, 1.12]], 6, a - 0.55, 1.1), [0, ORC_YO * sc, 0], [0, 0, 0], [1.1 * sc, sc, 0.9 * sc], { bones: ['hips', 'thighL', 'thighR'], anchor: ['hips', 0.45, 1.05] });
  vc(0x3a2418, P.tor(0.24, 0.035, 5, 24), s3([0, 1.14, 0.0]), [Math.PI / 2, 0, 0], [1.12, 0.85, 1], ['hips']);
  vc(0xe8dcc0, P.sph(0.05, 10, 8), s3([0, 1.13, 0.23]), [0, 0, 0], [1, 1.1, 0.8], ['hips']); for (const s of [-1, 1]) vc(0x1a1010, P.sph(0.013, 6, 4), s3([s * 0.018, 1.14, 0.265]), [0, 0, 0], 1, ['hips'], { noOutline: true }); // skull buckle
  for (let i = 0; i < 10; i++) vm(0x5a5a64, P.tor(0.02, 0.006, 3, 8), s3([0.2 - i * 0.03, 1.07 - Math.sin(i / 9 * Math.PI) * 0.06, 0.21 - Math.abs(i - 4.5) * 0.006]), [0, i % 2 ? Math.PI / 2 : 0, 0], 1, ['hips'], { noOutline: true }); // hanging chain
  // asymmetric scrap armour: big spiked pauldron on the left, crude strap across the chest
  const U = J.upperArmL, f = { anchor: ['chest', 0.4] };
  for (let i = 0; i < 2; i++) add(rust, P.sph(0.19 - i * 0.025, 14, 8, 0, TAU, 0, Math.PI / 2), [U[0] + 0.03 + i * 0.02, U[1] + 0.05 - i * 0.07, U[2]], [0, 0, -(0.45 + i * 0.2)], [1, 0.62, 1.1], { bones: ['upperArmL'], ...f });
  for (let i = 0; i < 4; i++) vm(0x2a2428, P.cone(0.03, 0.16, 6), [U[0] + 0.03 + i * 0.03, U[1] + 0.12 - i * 0.025, U[2] - 0.08 + i * 0.05], [0, 0, -0.7 - i * 0.1], 1, ['upperArmL'], f);
  for (let i = 0; i < 6; i++) vm(0x8a7a6a, P.oct(0.013), [U[0] + 0.1 + Math.cos(i) * 0.06, U[1] - 0.02, U[2] + Math.sin(i * 1.1) * 0.12], [0, 0, 0], 1, ['upperArmL'], f);
  vc(0x3a2418, P.tor(0.3, 0.025, 4, 24), s3([0, 1.55, 0.02]), [Math.PI / 2 - 0.05, 0.65, 0], [1.08, 0.72, 1], ['spine', 'chest']);
  for (let i = 0; i < 18; i++) { const a = i / 18 * TAU; vc(i % 2 ? 0x3a2a20 : 0x4a3a2a, P.ico(0.07, 0), s3([Math.sin(a) * 0.22, 1.86 + (i % 3) * 0.015, Math.cos(a) * 0.15 + 0.06]), [i, i, 0], [1.1, 0.8, 1], ['chest', 'neck']); } // fur mantle
  for (const L of ['L', 'R']) { const E = J['forearm' + L], W = J['hand' + L]; for (let i = 0; i < 5; i++) vc(0xb8a888, P.tor(0.078, 0.014, 3, 12), lerp3(E, W, 0.2 + i * 0.16), [Math.PI / 2 + (i % 2 ? 0.25 : -0.25), 0, 0], 1, ['forearm' + L]); }
  for (const L of ['L', 'R']) { const A = J['foot' + L]; vc(S.darken(skinC, 0.8), P.sph(0.09, 10, 8), [A[0], A[1] - 0.05, A[2] + 0.07], [0, 0, 0], [0.95, 0.65, 1.6], ['foot' + L]); for (let i = 0; i < 3; i++) vc(0x2a2420, P.cone(0.014, 0.035, 4), [A[0] + (i - 1) * 0.04, A[1] - 0.06, A[2] + 0.2], [Math.PI / 2, 0, 0], 1, ['foot' + L]); vc(0x5a3a24, P.tor(0.09, 0.02, 4, 12), [A[0], A[1] + 0.12, A[2]], [Math.PI / 2, 0, 0], 1, ['shin' + L]); }
  // jagged cleaver
  const W = J.handR, cm = new THREE.Matrix4().multiplyMatrices(frame([W[0], W[1] - 0.17, W[2] + 0.03], [-0.05, -1.0, 0.55]), new THREE.Matrix4().makeScale(1.35, 1.35, 1.35));
  vc(0x2a1a14, P.cyl(0.026, 0.026, 0.3, 8), [0, -0.02, 0], [0, 0, 0], 1, ['handR'], { matrix: cm });
  add(rust, shape('cleaver', (q) => { q.moveTo(-0.05, 0); q.lineTo(0.06, 0); q.lineTo(0.16, 0.5); q.lineTo(0.12, 0.62); q.lineTo(0.15, 0.7); q.lineTo(0.02, 0.86); q.lineTo(-0.05, 0.8); q.lineTo(-0.02, 0.7); q.lineTo(-0.07, 0.62); q.lineTo(-0.04, 0.5); q.closePath(); }, 0.03, 0.012), [0, 0.13, 0], [0, 0, 0], 1, { bones: ['handR'], matrix: cm });
  vm(0x8a2a1a, P.box(0.012, 0.5, 0.034), [0.1, 0.45, 0], [0, 0, -0.18], 1, ['handR'], { matrix: cm, noOutline: true });
}
function buckler() {
  return cached('bucklerTex3', () => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d'), r = ((s) => () => { s = (s * 16807) % 2147483647; return (s % 1000) / 1000; })(9);
    x.fillStyle = '#8a5a34'; x.fillRect(0, 0, 128, 128); x.strokeStyle = 'rgba(50,28,14,.6)'; x.lineWidth = 2; for (let i = 1; i < 5; i++) { x.beginPath(); x.moveTo(i * 25.6, 0); x.lineTo(i * 25.6, 128); x.stroke(); }
    x.fillStyle = 'rgba(30,16,8,.25)'; for (let i = 0; i < 20; i++) { x.beginPath(); x.arc(r() * 128, r() * 128, 2 + r() * 4, 0, 7); x.fill(); }
    x.fillStyle = '#c83a2a'; x.beginPath(); x.moveTo(64, 26); x.quadraticCurveTo(92, 60, 78, 86); x.quadraticCurveTo(70, 100, 64, 102); x.quadraticCurveTo(58, 100, 50, 86); x.quadraticCurveTo(36, 60, 64, 26); x.fill();
    x.fillStyle = '#ffb547'; x.beginPath(); x.moveTo(64, 52); x.quadraticCurveTo(78, 72, 70, 88); x.quadraticCurveTo(64, 94, 58, 88); x.quadraticCurveTo(50, 72, 64, 52); x.fill();
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  });
}
function crest() {
  return cached('crestTex3', () => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, '#d0403a'); g.addColorStop(1, '#6a141a'); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    x.fillStyle = '#f2c040'; x.beginPath(); x.moveTo(64, 30); x.quadraticCurveTo(96, 64, 80, 92); x.quadraticCurveTo(72, 104, 64, 104); x.quadraticCurveTo(56, 104, 48, 92); x.quadraticCurveTo(32, 64, 64, 30); x.fill();
    x.fillStyle = '#ffe9a8'; x.beginPath(); x.moveTo(64, 56); x.quadraticCurveTo(80, 76, 72, 92); x.quadraticCurveTo(64, 98, 56, 92); x.quadraticCurveTo(48, 76, 64, 56); x.fill();
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// ANIMATION: heroic idle (contrapposto: weight on one leg, hip tilt, counter-tilted chest, arms off the body),
// natural walk/run (knee peak mid-swing, foot roll, pelvis bob/twist, counter-rotation, cape lag), attack, blink.
// Orc: hunched heavy idle, wide stance, slow menacing breathing. st: { t, moving, speed (0..1), atk (0..1) }
// ---------------------------------------------------------------------------------------------------------------
export function animateHero(root, st) {
  const B = root.userData.parts, t = st.t, mv = st.moving ? 1 : 0, sp = st.speed ?? 0.5, run = mv * sp, orc = root.userData.build?.orc;
  const freq = (orc ? 0.75 : 0.9) + sp * 0.5, ph = t * TAU * freq, s = Math.sin(ph), c = Math.cos(ph), br = Math.sin(t * (orc ? 1.3 : 1.9));
  const amp = (0.42 + 0.25 * sp) * (root.userData.gentle ? 0.75 : 1);
  for (const n in B) B[n].rotation.set(0, 0, 0);
  const idle = 1 - mv, ws = Math.sin(t * 0.45) * 0.3; // slow weight-shift drift
  B.hips.position.y = B.hips.userData.rest.y + (mv ? 0.028 * Math.cos(2 * ph) - 0.02 * run : br * 0.003 - 0.012 - (orc ? 0.05 : 0));
  B.hips.position.x = mv ? 0.012 * s : -0.028 + 0.006 * ws;
  B.hips.rotation.y = mv ? 0.12 * s : 0.08; B.hips.rotation.z = mv ? 0.035 * s : 0.055 + 0.01 * ws;
  B.spine.rotation.x = mv ? 0.05 + 0.1 * run : orc ? 0.22 : 0.0; B.spine.rotation.y = mv ? -0.08 * s : -0.05; B.spine.rotation.z = idle * -0.04;
  B.chest.rotation.y = mv ? -0.1 * s : -0.08; B.chest.rotation.x = br * (orc ? 0.035 : 0.018) - (mv ? 0.02 : orc ? -0.08 : 0.04); B.chest.rotation.z = idle * -0.035;
  B.neck.rotation.x = orc ? -0.25 : -0.04;
  B.head.rotation.y = mv ? 0.06 * s : (orc ? 0 : 0.12) + Math.sin(t * 0.37) * 0.06; B.head.rotation.x = mv ? -0.06 * run : (orc ? -0.15 : 0.02) + Math.sin(t * 0.5) * 0.025; B.head.rotation.z = idle * 0.05;
  for (const [L, k] of [['L', 1], ['R', -1]]) {
    const ss2 = s * k, cc = c * k, support = L === 'R'; // idle: weight on the right leg, left leg relaxed & slightly forward/out
    const thigh = mv ? -amp * ss2 : orc ? -0.18 : support ? 0.02 : -0.12;
    const knee = mv ? 0.08 + (0.85 + 0.5 * run) * Math.max(0, cc) ** 1.4 + 0.1 * Math.max(0, ss2) : orc ? 0.3 : support ? 0.0 : 0.16;
    B['thigh' + L].rotation.x = thigh; B['shin' + L].rotation.x = knee;
    B['thigh' + L].rotation.z = k * (mv ? 0.02 : orc ? 0.14 : support ? -0.03 : 0.07) - B.hips.rotation.z * idle;
    B['foot' + L].rotation.x = mv ? -(thigh + knee) * 0.75 + 0.25 * Math.max(0, -ss2) * (1 - Math.max(0, cc)) : -(thigh + knee);
    B['foot' + L].rotation.z = -B['thigh' + L].rotation.z - B.hips.rotation.z;
    const arm = mv ? 0.5 * amp * ss2 : (L === 'L' ? -0.06 : 0.04) + 0.02 * br;
    B['upperArm' + L].rotation.x = arm; B['upperArm' + L].rotation.z = k * (mv ? 0.08 : orc ? 0.32 : 0.17); // arms off the body
    B['forearm' + L].rotation.x = -(mv ? 0.2 + 0.45 * Math.max(0, -ss2) + 0.3 * run : orc ? 0.35 : 0.22);
    B['hand' + L].rotation.z = -k * 0.12;
  }
  if (root.userData.look === 'healer' || root.userData.look === 'mage') B.forearmR.rotation.x -= 0.45; else B.forearmR.rotation.x -= 0.2;
  if (root.userData.look === 'archer') { B.forearmL.rotation.x -= 0.25; B.forearmR.rotation.x += 0.15; }
  if (st.atk > 0) { const a = st.atk, wind = Math.min(1, a / 0.35), hit = Math.max(0, (a - 0.35) / 0.65); B.upperArmR.rotation.x = -2.2 * wind + 2.6 * hit; B.upperArmR.rotation.z = -0.5 * wind; B.forearmR.rotation.x = -0.9 * wind + 0.6 * hit; B.chest.rotation.y = 0.35 * wind - 0.6 * hit; }
  if (B.capeA) { B.capeA.rotation.x = 0.04 + 0.4 * run + 0.04 * Math.sin(t * 1.3) + (mv ? 0.05 * Math.cos(2 * ph) : 0); B.capeB.rotation.x = 0.05 + 0.3 * run + 0.06 * Math.sin(t * 1.3 - 0.8); }
  const f = root.userData.face; if (f) { const p2 = (t + (root.id % 7) * 0.41) % 3.6; S.setFaceRow(f, p2 < 0.12 ? 1 : st.atk > 0 ? 3 : 0); }
}
