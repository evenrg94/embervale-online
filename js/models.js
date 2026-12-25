// Procedural 3D models built from primitives. No external art files.
// Characters are assembled from many small pieces that get merged per (body part, material) so that a fully
// geared hero stays at a few dozen draw calls. All canvas textures and source geometries are cached by key.
import * as THREE from 'three';
import { SETS } from './data.js';
import { FACE, faceAtlas, faceMaterial, initFace, faceUpdate } from './hero_face.js';

// Cel-shaded (anime) materials. Metal stays glossy PBR. opts: {emissive, ei, opacity, metal, rough, flat, std}
const toonRamp = (() => { const d = new Uint8Array([90, 90, 90, 255, 170, 170, 170, 255, 235, 235, 235, 255, 255, 255, 255, 255]); const t = new THREE.DataTexture(d, 4, 1); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
// Painted studio environment so metal reads as shiny gold/steel instead of black (auto-PMREM'd by three.js)
let envTex = null;
function metalEnv() {
  if (envTex) return envTex;
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, '#fff6e0'); g.addColorStop(0.35, '#b8c8e8'); g.addColorStop(0.5, '#ffffff'); g.addColorStop(0.56, '#6a5a50'); g.addColorStop(1, '#2a221c');
  x.fillStyle = g; x.fillRect(0, 0, 256, 128);
  x.fillStyle = 'rgba(255,255,255,.9)'; x.fillRect(40, 18, 40, 22); x.fillRect(170, 26, 26, 14);
  envTex = new THREE.CanvasTexture(c); envTex.mapping = THREE.EquirectangularReflectionMapping; envTex.colorSpace = THREE.SRGBColorSpace;
  return envTex;
}
const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) {
    let m;
    if (opts.metal || opts.std) m = new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? (opts.metal ? 0.28 : 0.8), metalness: opts.metal ? 0.7 : 0, flatShading: !!opts.flat });
    if (opts.metal) { m.envMap = metalEnv(); m.envMapIntensity = 0.9; }
    else m = new THREE.MeshToonMaterial({ color, gradientMap: toonRamp });
    if (opts.opacity != null) { m.transparent = true; m.opacity = opts.opacity; }
    if (opts.emissive) { m.emissive = new THREE.Color(opts.emissive); m.emissiveIntensity = opts.ei ?? 0.8; }
    if (opts.side) m.side = opts.side;
    m.userData.shared = true; matCache.set(key, m);
  }
  return matCache.get(key);
}
// Ink outline (inverted hull), like the anime MMOs
const outlineMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, uniforms: { thick: { value: 0.03 } },
  vertexShader: 'uniform float thick; void main(){ vec3 p = position + normalize(normal) * thick; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
  fragmentShader: 'void main(){ gl_FragColor = vec4(0.07, 0.04, 0.03, 1.0); }',
});
const outlineThin = outlineMat.clone(); outlineThin.uniforms = { thick: { value: 0.0075 } };
// Hulls of sibling meshes that sit at their parent's origin are merged into one hull per (parent, thickness):
// a merged character needs ~1 outline draw call per body part. Pass an array to collect the hulls (for LOD).
const _id = new THREE.Matrix4();
export function addOutline(root, out) {
  const list = [], groups = new Map();
  root.traverse((o) => { if (o.isMesh && !o.userData.noOutline && o.material !== outlineMat && o.material !== outlineThin && !o.material.transparent && o.geometry.attributes.normal) { o.geometry.computeBoundingSphere(); if (o.geometry.boundingSphere.radius > 0.07) list.push(o); } });
  const hg = (o) => o.userData.hullGeo || o.geometry;
  const hull = (geo, parent, thin) => { const h = new THREE.Mesh(geo, thin ? outlineThin : outlineMat); h.userData.noOutline = true; h.castShadow = false; h.raycast = () => {}; parent.add(h); if (out) out.push(h); return h; };
  list.forEach((o) => {
    o.updateMatrix();
    if (o.parent && o.matrix.equals(_id) && !o.isSkinnedMesh) { const k = o.parent.uuid + !!o.userData.thinOutline; let g = groups.get(k); if (!g) groups.set(k, g = { parent: o.parent, thin: !!o.userData.thinOutline, list: [] }); g.list.push(hg(o)); }
    else hull(hg(o), o, o.userData.thinOutline);
  });
  for (const { parent, thin, list: geos } of groups.values()) {
    if (thin && !parent.userData.keepThin && groups.has(parent.uuid + false)) continue; // fine fur/feathers on an already outlined part: skip the extra hull
    if (geos.length === 1) { hull(geos[0], parent, thin); continue; }
    const cnt = (g) => Math.min(g.index ? g.index.count : g.attributes.position.count, g.drawRange.count);
    let nv = 0, ni = 0; for (const g of geos) { nv += g.attributes.position.count; ni += cnt(g); }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let vo = 0, io = 0;
    for (const g of geos) {
      const P = g.attributes.position, N = g.attributes.normal, n = P.count;
      for (let i = 0; i < n; i++) { pos[(vo + i) * 3] = P.getX(i); pos[(vo + i) * 3 + 1] = P.getY(i); pos[(vo + i) * 3 + 2] = P.getZ(i); nor[(vo + i) * 3] = N.getX(i); nor[(vo + i) * 3 + 1] = N.getY(i); nor[(vo + i) * 3 + 2] = N.getZ(i); }
      if (g.index) { const I = g.index.array, c = cnt(g); for (let i = 0; i < c; i++) idx[io++] = I[i] + vo; } else for (let i = 0; i < n; i++) idx[io++] = vo + i;
      vo += n;
    }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); mg.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); mg.setIndex(new THREE.BufferAttribute(idx, 1));
    hull(mg, parent, thin);
  }
  return root;
}
let glowTex = null;
export function glowSprite() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c); return glowTex;
}
let starTex = null;
function sparkleSprite() { // 4-point twinkle star for enhanced weapons
  if (starTex) return starTex;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 30); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  x.fillStyle = '#fff'; x.beginPath(); x.moveTo(32, 0); x.quadraticCurveTo(35, 29, 64, 32); x.quadraticCurveTo(35, 35, 32, 64); x.quadraticCurveTo(29, 35, 0, 32); x.quadraticCurveTo(29, 29, 32, 0); x.fill();
  starTex = new THREE.CanvasTexture(c); return starTex;
}
const G = {
  box: (w, h, d) => new THREE.BoxGeometry(w, h, d),
  rbox: (w, h, d, r = 0.04) => roundedBox(w, h, d, r),
  cyl: (rt, rb, h, s = 14) => new THREE.CylinderGeometry(rt, rb, h, s),
  sph: (r, w = 18, h = 14, ...rest) => new THREE.SphereGeometry(r, w, h, ...rest),
  cone: (r, h, s = 14) => new THREE.ConeGeometry(r, h, s),
  ico: (r, d = 0) => new THREE.IcosahedronGeometry(r, d),
  cap: (r, l, s = 12) => new THREE.CapsuleGeometry(r, l, 4, s),
  tor: (r, t, rs = 8, ts = 20, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, rs, ts, arc),
};
const rbCache = new Map();
function roundedBox(w, h, d, r) { // box with bevelled edges via smooth sphere-projected corners
  const k = [w, h, d, r].join();
  if (rbCache.has(k)) return rbCache.get(k);
  const g = new THREE.BoxGeometry(w, h, d, 4, 4, 4), p = g.attributes.position, v = new THREE.Vector3();
  const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const c = new THREE.Vector3(Math.max(-hx, Math.min(hx, v.x)), Math.max(-hy, Math.min(hy, v.y)), Math.max(-hz, Math.min(hz, v.z)));
    const n = v.clone().sub(c); if (n.lengthSq() > 0) { n.setLength(r); v.copy(c).add(n); }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); g.userData.shared = true; rbCache.set(k, g); return g;
}
function softBox(w, h, d, r) { // rounded box with welded (smooth) normals: no outline cracks along its face seams
  return cached(`sb${w},${h},${d},${r}`, () => {
    const g = roundedBox(w, h, d, r).clone(), p = g.attributes.position, n = g.attributes.normal, acc = new Map(), key = (i) => `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
    for (let i = 0; i < p.count; i++) { const k = key(i), a = acc.get(k) || [0, 0, 0]; a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i); acc.set(k, a); }
    for (let i = 0; i < p.count; i++) { const a = acc.get(key(i)), l = Math.hypot(a[0], a[1], a[2]) || 1; n.setXYZ(i, a[0] / l, a[1] / l, a[2] / l); }
    return g;
  });
}
function mesh(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function put(parent, m) { parent.add(m); return m; }
function pivot(x, y, z) { const g = new THREE.Group(); g.position.set(x, y, z); return g; }
const darken = (c, f = 0.7) => new THREE.Color(c).multiplyScalar(f).getHex();
const lighten = (c, f = 0.3) => new THREE.Color(c).lerp(new THREE.Color(0xffffff), f).getHex();
const mix = (a, b, f) => new THREE.Color(a).lerp(new THREE.Color(b), f).getHex();
const lum = (c) => { const k = new THREE.Color(c); return k.r * 0.3 + k.g * 0.59 + k.b * 0.11; };

// ---------- cached source geometry (merged into characters, never rendered directly) ----------
const gc = new Map();
const cached = (key, fn) => { let g = gc.get(key); if (!g) { g = fn(); g.userData.shared = true; gc.set(key, g); } return g; };
// LP: low-poly mode for small props (weapons, shields) — fewer segments, same silhouette (WEAPON-ART triangle budgets)
let LP = 0;
const lp = (n, f, mn) => LP ? Math.max(mn, Math.round(n * f)) : n;
const C = {
  box: (w, h, d) => cached(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)),
  rbox: (w, h, d, r = 0.04) => roundedBox(w, h, d, r),
  cyl: (rt, rb, h, s = 14, open = false) => (s = lp(s, 0.6, 6), 0) || cached(`c${rt},${rb},${h},${s},${open}`, () => new THREE.CylinderGeometry(rt, rb, h, s, 1, open)),
  sph: (r, w = 16, h = 12, ps = 0, pl = Math.PI * 2, ts = 0, tl = Math.PI) => (w = lp(w, 0.6, 7), h = lp(h, 0.6, 5), r < 0.045 && (w = Math.min(w, r < 0.025 ? 7 : 10), h = Math.min(h, r < 0.025 ? 5 : 7)), 0) || cached(`s${r},${w},${h},${ps},${pl},${ts},${tl}`, () => new THREE.SphereGeometry(r, w, h, ps, pl, ts, tl)),
  cone: (r, h, s = 12) => (s = lp(s, 0.7, 4), 0) || cached(`k${r},${h},${s}`, () => new THREE.ConeGeometry(r, h, s)),
  ico: (r, d = 0) => cached(`i${r},${d}`, () => new THREE.IcosahedronGeometry(r, d)),
  oct: (r) => cached(`o${r}`, () => new THREE.OctahedronGeometry(r, 0)),
  cap: (r, l, s = 10) => (s = lp(s, 0.6, 6), 0) || cached(`p${r},${l},${s}`, () => new THREE.CapsuleGeometry(r, l, 3, s)),
  tor: (r, t, rs = 6, ts = 18, arc = Math.PI * 2) => (rs = Math.min(rs, LP || t < 0.016 ? 4 : rs), ts = lp(ts, 0.6, 8), 0) || cached(`t${r},${t},${rs},${ts},${arc}`, () => new THREE.TorusGeometry(r, t, rs, ts, arc)),
};
// Lathe with v mapped by arc length (so painted hems land where expected). pts: [[radius, y], ...]
const lathe = (pts, segs = 26, ps = 0, pl = Math.PI * 2) => cached(`L${pts.join(';')}|${segs}|${ps}|${pl}`, () => {
  if (pts[0][1] > pts[pts.length - 1][1]) pts = [...pts].reverse();
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs, ps, pl);
  const cum = [0]; for (let j = 1; j < pts.length; j++) cum.push(cum[j - 1] + Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]));
  const tot = cum[cum.length - 1] || 1, uv = g.attributes.uv, n = pts.length;
  for (let i = 0; i < uv.count; i++) uv.setY(i, cum[i % n] / tot);
  return g;
});
// Tapered, flattened tube swept along a curve: hair locks, scarves, bow limbs, horns.
// pts: control points [[x,y,z]...] (Catmull-Rom). flat <1 squashes along the curve normal (lies flat on the head).
function strandGeo(pts, r0, r1, flat = 0.6, radial = 7, segs = 8, twist = 0, vA = 1, vB = 0.2) { // [vA, vB] = texture v range root -> tip (split hair locks continue the texture)
  radial = lp(radial, 0.75, 4); segs = lp(segs, 0.7, 3);
  return cached(`S${pts.join(';')}|${r0}|${r1}|${flat}|${radial}|${segs}|${twist}${vA !== 1 || vB !== 0.2 ? `|${vA},${vB}` : ''}`, () => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const fr = curve.computeFrenetFrames(segs, false);
    const pos = [], nor = [], uvs = [], idx = [], P = new THREE.Vector3(), N = new THREE.Vector3(), V = new THREE.Vector3();
    for (let i = 0; i <= segs; i++) {
      const t = i / segs; curve.getPointAt(t, P);
      const r = THREE.MathUtils.lerp(r0, r1, Math.pow(t, 0.9)) * (i === segs ? 0.15 : 1);
      for (let j = 0; j <= radial; j++) {
        const a = j / radial * Math.PI * 2 + twist * t, ca = Math.cos(a), sa = Math.sin(a);
        N.copy(fr.normals[i]).multiplyScalar(ca * flat).addScaledVector(fr.binormals[i], sa);
        V.copy(P).addScaledVector(N, r); pos.push(V.x, V.y, V.z);
        N.copy(fr.normals[i]).multiplyScalar(ca / Math.max(flat, 0.2)).addScaledVector(fr.binormals[i], sa).normalize(); nor.push(N.x, N.y, N.z);
        uvs.push(j / radial, vA + (vB - vA) * t);
      }
    }
    for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) { const a = i * (radial + 1) + j, b = a + radial + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
    return g;
  });
}
function shapeGeo(key, build, depth = 0.03, bevel = 0.012, curveSeg = 10) { // extruded 2D shape with planar uvs
  const bs = LP ? 1 : 2; curveSeg = lp(curveSeg, 0.5, 3); if (LP && bevel < 0.01) bevel = 0;
  return cached('X' + key + depth + bevel + '|' + bs + '|' + curveSeg, () => {
    const sh = new THREE.Shape(); build(sh);
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: bs, curveSegments: curveSeg });
    g.translate(0, 0, -depth / 2); g.computeBoundingBox();
    const bb = g.boundingBox, p = g.attributes.position, uv = g.attributes.uv, w = bb.max.x - bb.min.x || 1, h = bb.max.y - bb.min.y || 1;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - bb.min.x) / w, (p.getY(i) - bb.min.y) / h);
    return g;
  });
}

// ---------- merge kit: collects pieces per (parent, material) and bakes them into one mesh each ----------
const _o = new THREE.Object3D(), _m3 = new THREE.Matrix3(), _v = new THREE.Vector3();
class Kit {
  constructor() { this.b = new Map(); this.detail = []; }
  // add(parent, material, geometry, [x,y,z], [rx,ry,rz], scale(number|[sx,sy,sz]), noOutline)
  add(parent, m, geo, p = [0, 0, 0], r = [0, 0, 0], s = 1, no = false) {
    _o.position.set(p[0], p[1], p[2]); _o.rotation.set(r[0], r[1], r[2]);
    if (typeof s === 'number') _o.scale.setScalar(s); else _o.scale.set(s[0], s[1], s[2]);
    _o.updateMatrix();
    let small = false;
    if (no !== true) { if (!geo.boundingSphere) geo.computeBoundingSphere(); small = geo.boundingSphere.radius * Math.max(_o.scale.x, _o.scale.y, _o.scale.z) < 0.055; }
    // small pieces share the draw call of their material's bucket but are left out of its ink-outline hull
    const key = parent.uuid + m.uuid + (no === true ? 'n' : no === 'thin' ? 't' : 'o');
    let bk = this.b.get(key); if (!bk) this.b.set(key, bk = { parent, m, no: no === true ? true : no === 'thin' ? 'thin' : false, list: [], smalls: [] });
    (small ? bk.smalls : bk.list).push([geo, _o.matrix.clone()]);
  }
  bake() {
    for (const bk of this.b.values()) {
      const { parent, m } = bk; let no = bk.no;
      const nBig = bk.list.length, list = bk.list.concat(bk.smalls);
      if (!nBig && no !== true) no = 'small';
      let nv = 0, ni = 0, hullI = 0;
      for (const [g] of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let vo = 0, io = 0, nBigLeft = nBig;
      for (const [g, mx] of list) {
        const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, n = P.count;
        _m3.getNormalMatrix(mx); const flip = mx.determinant() < 0;
        for (let i = 0; i < n; i++) {
          _v.fromBufferAttribute(P, i).applyMatrix4(mx); pos.set([_v.x, _v.y, _v.z], (vo + i) * 3);
          if (N) { _v.fromBufferAttribute(N, i).applyMatrix3(_m3).normalize(); nor.set([_v.x, _v.y, _v.z], (vo + i) * 3); }
          if (U) { uv[(vo + i) * 2] = U.getX(i); uv[(vo + i) * 2 + 1] = U.getY(i); }
        }
        if (g.index) { const I = g.index.array; for (let i = 0; i < I.length; i += 3) { idx[io++] = I[i] + vo; idx[io++] = I[flip ? i + 2 : i + 1] + vo; idx[io++] = I[flip ? i + 1 : i + 2] + vo; } }
        else for (let i = 0; i < n; i += 3) { idx[io++] = vo + i; idx[io++] = vo + (flip ? i + 2 : i + 1); idx[io++] = vo + (flip ? i + 1 : i + 2); }
        vo += n;
        if (--nBigLeft === 0) hullI = io;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
      const me = new THREE.Mesh(g, m);
      if (nBig && bk.smalls.length && no !== true) { const hg = new THREE.BufferGeometry(); hg.setAttribute('position', g.attributes.position); hg.setAttribute('normal', g.attributes.normal); hg.setIndex(g.index); hg.setDrawRange(0, hullI); hg.computeBoundingSphere(); me.userData.hullGeo = hg; } me.castShadow = !no || no === 'thin'; me.receiveShadow = true; if (no === true || no === 'small') me.userData.noOutline = true; if (no === 'thin') me.userData.thinOutline = true; if (no === 'small') this.detail.push(me);
      parent.add(me);
    }
    this.b.clear();
  }
}

// ---------- SKINNED CHARACTER BAKE (perf): one rigid-skinned mesh per shading model ----------
// Every Kit piece is rigidly bound (weight 1) to the pivot it was added to; pivots act as bones with identity inverses,
// so the existing animate() keeps working. All painted textures go into one per-look atlas; solid colours become vertex colours.
// Draw calls per hero: toon + metal (+ transparent bits) + one outline + face (+ weapon fx when enhanced).
const EMAX = 2.0, ATLAS_T = 128;
const outlineSkinMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, uniforms: { thick: { value: 0.03 } },
  vertexShader: `#include <common>
#include <skinning_pars_vertex>
attribute float othick; uniform float thick;
void main(){
#include <beginnormal_vertex>
#include <skinbase_vertex>
#include <skinnormal_vertex>
#include <begin_vertex>
#include <skinning_vertex>
  // ink thickness grows with view distance (clamped) so the line reads the same at portrait and at phone-camera range
  float dk = clamp(-(modelViewMatrix * vec4(transformed, 1.0)).z / 9.0, 0.6, 1.75);
  vec3 p = transformed + normalize(objectNormal) * thick * othick * dk;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`,
  fragmentShader: 'void main(){ gl_FragColor = vec4(0.07, 0.04, 0.03, 1.0); }',
});
outlineSkinMat.userData.shared = true;
const atlasCache = new Map();
let transMat = null;
const _mA = new THREE.Matrix4(), _mB = new THREE.Matrix4(), _vS = new THREE.Vector3(), _id4 = new THREE.Matrix4(), _sw = [null, 0, null, 0, null, 0];
function matInfo(m) {
  const em = m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0.001 ? m.emissive.clone().multiplyScalar(Math.min(EMAX, m.emissiveIntensity ?? 1) / EMAX) : null;
  const metal = !!m.isMeshStandardMaterial;
  const emHex = em ? em.getHexString() : '';
  const mr = metal ? `${(+m.metalness).toFixed(2)},${(+m.roughness).toFixed(2)}` : '';
  const map = m.map || null, emap = m.emissiveMap || null;
  return { m, metal, em, map, emap, mr, key: map ? `T${map.uuid}|${emap ? emap.uuid : ''}|${emHex}|${mr}` : `C${emHex}|${mr}` };
}
// ---- hero toon look: 3-band ramp (shadow / mid / lit), rim light, metal kept bright (no black reflections) ----
const heroRamp = (() => { const d = new Uint8Array([100, 94, 116, 255, 100, 94, 116, 255, 192, 186, 194, 255, 255, 255, 255, 255]); const t = new THREE.DataTexture(d, 4, 1); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
let armorEnvTex = null;
function armorEnv() { // studio env for hero armour: bright sky, warm mid ground (the game env reflects near-black below the horizon)
  if (armorEnvTex) return armorEnvTex;
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, '#fff6e0'); g.addColorStop(0.35, '#b8c8e8'); g.addColorStop(0.5, '#ffffff'); g.addColorStop(0.56, '#7a6a5c'); g.addColorStop(0.8, '#4a3e34'); g.addColorStop(1, '#3a3028');
  x.fillStyle = g; x.fillRect(0, 0, 256, 128);
  x.fillStyle = 'rgba(255,255,255,.9)'; x.fillRect(40, 18, 40, 22); x.fillRect(170, 26, 26, 14);
  armorEnvTex = new THREE.CanvasTexture(c); armorEnvTex.mapping = THREE.EquirectangularReflectionMapping; armorEnvTex.colorSpace = THREE.SRGBColorSpace;
  return armorEnvTex;
}
function heroShade(m, rimK, metal) { // shader patch: view-space rim light (stronger on upward faces) + a floor so metal never goes black
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `{
      vec3 vdir = normalize(vViewPosition); float fr = 1.0 - clamp(dot(normal, vdir), 0.0, 1.0);
      float rim = smoothstep(0.6, 0.78, fr) * ${rimK.toFixed(2)} * (0.45 + 0.55 * clamp(normal.y + 0.35, 0.0, 1.0));
      outgoingLight += rim * (diffuseColor.rgb * 0.9 + 0.08);
      ${metal ? 'outgoingLight = max(outgoingLight, diffuseColor.rgb * 0.2);' : ''}
    }
    #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'heroShade' + metal + rimK;
}
function buildAtlas(infos) { // infos: unique by key
  const tiles = infos.filter((i) => i.map), cells = infos.filter((i) => !i.map);
  const n = tiles.length + 1, T = ATLAS_T, cols = n <= 4 ? n : n <= 8 ? 4 : n <= 16 ? 4 : 8, rows = Math.ceil(n / cols), W = cols * T, H = rows * T;
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const cc = mk(W, H), cx = cc.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H);
  const anyEm = infos.some((i) => i.em || i.emap), anyMetal = infos.some((i) => i.metal);
  const ec = anyEm ? mk(W / 2, H / 2) : null, ex = ec?.getContext('2d'); if (ex) { ex.fillStyle = '#000'; ex.fillRect(0, 0, W / 2, H / 2); }
  const mc = anyMetal ? mk(W / 4, H / 4) : null, mx = mc?.getContext('2d'); if (mx) { mx.fillStyle = 'rgb(0,200,0)'; mx.fillRect(0, 0, W / 4, H / 4); }
  const uv = new Map(), pad = 3;
  const mrFill = (i, x, y, w, h) => { if (!mx || !i.metal) return; const [me, ro] = i.mr.split(',').map(Number); mx.fillStyle = `rgb(0,${Math.round(ro * 255)},${Math.round(me * 255)})`; mx.fillRect(x / 4, y / 4, Math.max(1, w / 4), Math.max(1, h / 4)); };
  tiles.forEach((i, k) => {
    const x0 = (k % cols) * T, y0 = Math.floor(k / cols) * T, img = i.map.image, rx = Math.max(1, Math.round(i.map.repeat.x)), ry = Math.max(1, Math.round(i.map.repeat.y));
    for (let a = 0; a < rx; a++) for (let b = 0; b < ry; b++) cx.drawImage(img, x0 + a * T / rx, y0 + b * T / ry, T / rx, T / ry);
    if (ex) { if (i.emap) { ex.globalAlpha = Math.min(1, (i.m.emissiveIntensity ?? 1) / EMAX); for (let a = 0; a < rx; a++) for (let b = 0; b < ry; b++) ex.drawImage(i.emap.image, (x0 + a * T / rx) / 2, (y0 + b * T / ry) / 2, T / rx / 2, T / ry / 2); ex.globalAlpha = 1; }
      else if (i.em) { ex.fillStyle = '#' + i.em.getHexString(); ex.fillRect(x0 / 2, y0 / 2, T / 2, T / 2); } }
    mrFill(i, x0, y0, T, T);
    uv.set(i.key, [(x0 + pad) / W, 1 - (y0 + T - pad) / H, (x0 + T - pad) / W, 1 - (y0 + pad) / H]);
  });
  const k0 = tiles.length, sx = (k0 % cols) * T, sy = Math.floor(k0 / cols) * T, cs = T / 8; // swatch tile: 8x8 cells
  cells.slice(0, 64).forEach((i, k) => {
    const x = sx + (k % 8) * cs, y = sy + Math.floor(k / 8) * cs;
    if (ex && i.em) { ex.fillStyle = '#' + i.em.getHexString(); ex.fillRect(x / 2, y / 2, cs / 2, cs / 2); }
    mrFill(i, x, y, cs, cs);
    uv.set(i.key, [(x + cs / 2) / W, 1 - (y + cs / 2) / H]);
  });
  const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const map = tex(cc, true), emi = ec ? tex(ec, true) : null, mr = mc ? tex(mc, false) : null;
  const toon = new THREE.MeshToonMaterial({ map, vertexColors: true, gradientMap: heroRamp, side: THREE.DoubleSide });
  const metal = new THREE.MeshStandardMaterial({ map, vertexColors: true, metalness: 1, roughness: 1, envMap: armorEnv(), envMapIntensity: 0.85, side: THREE.DoubleSide });
  heroShade(toon, 0.36, 0); heroShade(metal, 0.26, 1);
  if (mr) { metal.metalnessMap = mr; metal.roughnessMap = mr; }
  toon.shadowSide = metal.shadowSide = THREE.BackSide; // double-sided shading, but cast like closed solids (no shadow acne)
  if (emi) for (const m of [toon, metal]) { m.emissiveMap = emi; m.emissive = new THREE.Color(0xffffff); m.emissiveIntensity = EMAX; }
  toon.userData.shared = metal.userData.shared = true; // cached across characters: game.js disposeTree skips these
  return { uv, toon, metal };
}
function shadowTrim(r, o, c, sc, geo) { geo.drawRange.count = geo.userData.shadowN; }
function shadowRestore(r, o, c, sc, geo) { geo.drawRange.count = Infinity; }
Kit.prototype.bakeSkinned = function (container, outline) {
  const buckets = [...this.b.values()]; this.b.clear(); const soft = this.soft || null;
  container.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(container.matrixWorld).invert();
  const bones = [], boneIdx = new Map(), boneScale = [], boneMat = [], box = new THREE.Box3();
  const bi = (o) => { let i = boneIdx.get(o); if (i === undefined) { i = bones.length; boneIdx.set(o, i); bones.push(o); _mA.multiplyMatrices(inv, o.matrixWorld); boneMat.push(_mA.clone()); _vS.setFromMatrixScale(_mA); boneScale.push((_vS.x + _vS.y + _vS.z) / 3); } return i; };
  // ---- materials -> atlas ----
  const infos = new Map(), binfo = new Map();
  for (const bk of buckets) { if (bk.m.transparent) continue; const i = matInfo(bk.m); if (!infos.has(i.key)) infos.set(i.key, i); binfo.set(bk, infos.get(i.key)); }
  const akey = [...infos.keys()].sort().join(';');
  let atlas = atlasCache.get(akey);
  if (!atlas) { atlas = buildAtlas([...infos.values()]); atlasCache.set(akey, atlas); if (atlasCache.size > 48) atlasCache.delete(atlasCache.keys().next().value); }
  // ---- geometry per group ----
  const groups = { toon: [], metal: [], trans: [] }, hull = [];
  for (const bk of buckets) {
    const grp = bk.m.transparent ? 'trans' : bk.m.isMeshStandardMaterial ? 'metal' : 'toon', b = bi(bk.parent), info = binfo.get(bk);
    const all = bk.list.map((x) => [x, false]).concat(bk.smalls.map((x) => [x, true]));
    for (const [[geo, mx], small] of all) {
      const piece = { geo, mx, b, info, m: bk.m, small: small || bk.no === true || bk.no === 'thin' }; // small = skipped in the shadow pass (trinkets, hair locks, fur)
      groups[grp].push(piece);
      if (outline && grp !== 'trans' && !small && bk.no !== true) hull.push({ ...piece, ot: (bk.no === 'thin' ? 0.25 : 1) * boneScale[b] });
    }
  }
  const build = (pieces, kind) => {
    if (kind !== 'hull') pieces = pieces.filter((p) => !p.small).concat(pieces.filter((p) => p.small)); // shadow casters first
    let nv = 0, ni = 0, shadowN = 0; for (const p of pieces) { nv += p.geo.attributes.position.count; ni += p.geo.index ? p.geo.index.count : p.geo.attributes.position.count; }
    if (!nv) return null;
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), sIdx = new Uint16Array(nv * 4), sW = new Float32Array(nv * 4), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    const uvs = kind === 'hull' ? null : new Float32Array(nv * 2), cn = kind === 'trans' ? 4 : 3, col = kind === 'hull' ? null : new Float32Array(nv * cn), oth = kind === 'hull' ? new Float32Array(nv) : null;
    let vo = 0, io = 0;
    for (const p of pieces) {
      const P = p.geo.attributes.position, N = p.geo.attributes.normal, U = p.geo.attributes.uv, n = P.count, mx = p.mx, bm = boneMat[p.b];
      const flip = mx.determinant() < 0;
      const r = kind !== 'hull' && kind !== 'trans' ? atlas.uv.get(p.info.key) : null, c = p.m.color;
      _mB.multiplyMatrices(bm, mx); _m3.getNormalMatrix(_mB);
      for (let i = 0; i < n; i++) {
        const o = vo + i;
        _v.fromBufferAttribute(P, i).applyMatrix4(_mB); pos[o * 3] = _v.x; pos[o * 3 + 1] = _v.y; pos[o * 3 + 2] = _v.z; if (kind !== 'hull') box.expandByPoint(_v);
        if (N) { _v.fromBufferAttribute(N, i).applyMatrix3(_m3).normalize(); nor[o * 3] = _v.x; nor[o * 3 + 1] = _v.y; nor[o * 3 + 2] = _v.z; }
        sIdx[o * 4] = p.b; sW[o * 4] = 1;
        if (soft) { // smooth joints: blend this vertex toward neighbouring bones (positions are in bind/container space)
          const k = soft(bones[p.b], pos[o * 3], pos[o * 3 + 1], pos[o * 3 + 2], _sw);
          let rest = 1; for (let j = 0; j < k && j < 3; j++) { const w = _sw[j * 2 + 1]; if (w <= 0.001) continue; sIdx[o * 4 + 1 + j] = bi(_sw[j * 2]); sW[o * 4 + 1 + j] = w; rest -= w; } sW[o * 4] = Math.max(0, rest);
        }
        if (oth) oth[o] = p.ot;
        if (uvs) {
          if (r && r.length === 4 && U) { const u = Math.min(1, Math.max(0, U.getX(i))), v = Math.min(1, Math.max(0, U.getY(i))); uvs[o * 2] = r[0] + u * (r[2] - r[0]); uvs[o * 2 + 1] = r[1] + v * (r[3] - r[1]); }
          else if (r) { uvs[o * 2] = r[0]; uvs[o * 2 + 1] = r[1]; }
          // baked shading: faces turned toward the ground and the lowest parts of the body get a little occlusion
          const ny = nor[o * 3 + 1], ao = (1 - 0.24 * Math.max(0, -ny) ** 1.3) * (0.9 + 0.1 * Math.min(1, Math.max(0, pos[o * 3 + 1] / 0.7)));
          col[o * cn] = c.r * ao; col[o * cn + 1] = c.g * ao; col[o * cn + 2] = c.b * ao; if (cn === 4) col[o * cn + 3] = p.m.opacity;
        }
      }
      if (p.geo.index) { const I = p.geo.index.array; for (let i = 0; i < I.length; i += 3) { idx[io++] = I[i] + vo; idx[io++] = I[flip ? i + 2 : i + 1] + vo; idx[io++] = I[flip ? i + 1 : i + 2] + vo; } }
      else for (let i = 0; i < n; i += 3) { idx[io++] = vo + i; idx[io++] = vo + (flip ? i + 2 : i + 1); idx[io++] = vo + (flip ? i + 1 : i + 2); }
      vo += n; if (!p.small) shadowN = io;
    }
    const g = new THREE.BufferGeometry(); g.userData.shadowN = shadowN;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(sIdx, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sW, 4));
    if (uvs) { g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, cn)); }
    if (oth) g.setAttribute('othick', new THREE.BufferAttribute(oth, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return g;
  };
  if (soft && this.softBones) for (const o of this.softBones) bi(o); // soft-weight targets must be bones before the skeleton is made
  const skeleton = new THREE.Skeleton(bones, boneMat.map((m) => m.clone().invert())); // vertices live in bind (container) space
  const sphere = new THREE.Sphere(new THREE.Vector3(0, 1.3, 0), 2.6), out = {};
  const finishSphere = () => { if (box.isEmpty()) return; box.getBoundingSphere(sphere); sphere.radius += 0.45; }; // bind pose + margin for swings/lean
  const add = (geo, m, shadow) => {
    if (!geo) return null;
    const me = new THREE.SkinnedMesh(geo, m); me.bind(skeleton, _id4);
    if (shadow && geo.userData.shadowN < geo.index.count) { me.onBeforeShadow = shadowTrim; me.onAfterShadow = shadowRestore; } // small trinkets don't cast
    me.boundingSphere = sphere; me.castShadow = shadow; me.receiveShadow = true; me.userData.noOutline = true;
    container.add(me); return me;
  };
  const gT = build(groups.toon, 'toon'), gM = build(groups.metal, 'metal'), gTr = groups.trans.length ? build(groups.trans, 'trans') : null; finishSphere();
  out.toon = add(gT, atlas.toon, true);
  out.metal = add(gM, atlas.metal, true);
  if (gTr) out.trans = add(gTr, transMat ||= Object.assign(new THREE.MeshToonMaterial({ vertexColors: true, transparent: true, depthWrite: false, gradientMap: toonRamp }), { userData: { shared: true } }), false);
  if (hull.length) { out.hull = add(build(hull, 'hull'), outlineSkinMat, false); if (out.hull) out.hull.raycast = () => {}; }
  return out;
};


// ---------- PAINTED TEXTURES (canvas, hand-painted look) ----------
const texStore = new Map();
function paint(key, w, h, fn, post) {
  if (texStore.has(key)) return texStore.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); fn(x, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = THREE.RepeatWrapping; if (post) post(t);
  texStore.set(key, t); return t;
}
const css = (hex, f = 1) => '#' + new THREE.Color(hex).multiplyScalar(f).getHexString();
const rgba = (hex, a, f = 1) => { const c = new THREE.Color(hex).multiplyScalar(f); return `rgba(${Math.min(255, c.r * 255) | 0},${Math.min(255, c.g * 255) | 0},${Math.min(255, c.b * 255) | 0},${a})`; };
const rng = (s) => () => { s = (s * 16807 + 11) % 2147483647; return (s % 10000) / 10000; };
// ornament band painter: tier 0 plain stripe .. tier 3 scrollwork with gems
function band(x, w, y, h, trim, base, tier, gem = 0x4ac8ff) {
  const g = x.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, css(trim, 1.25)); g.addColorStop(0.5, css(trim)); g.addColorStop(1, css(trim, 0.65));
  x.fillStyle = g; x.fillRect(0, y, w, h);
  x.fillStyle = css(trim, 0.45); x.fillRect(0, y, w, Math.max(1, h * 0.08)); x.fillRect(0, y + h - Math.max(1, h * 0.08), w, Math.max(1, h * 0.08));
  const cy = y + h / 2, n = Math.max(4, Math.round(w / (h * 1.6)));
  if (tier >= 1) { x.fillStyle = css(base, 0.85); for (let i = 0; i < n; i++) { const cx = (i + 0.5) * w / n, r = h * 0.26; x.beginPath(); x.moveTo(cx, cy - r); x.lineTo(cx + r, cy); x.lineTo(cx, cy + r); x.lineTo(cx - r, cy); x.fill(); } }
  if (tier >= 2) { x.strokeStyle = css(trim, 0.5); x.lineWidth = Math.max(1, h * 0.07); for (let i = 0; i < n; i++) { const cx = i * w / n; x.beginPath(); x.moveTo(cx, cy); x.bezierCurveTo(cx + w / n * 0.2, cy - h * 0.4, cx + w / n * 0.3, cy + h * 0.4, cx + w / n * 0.5, cy); x.stroke(); } }
  if (tier >= 3) for (let i = 0; i < n; i++) { const cx = (i + 0.5) * w / n, r = h * 0.15; const rg = x.createRadialGradient(cx - r * 0.3, cy - r * 0.3, 0, cx, cy, r); rg.addColorStop(0, '#fff'); rg.addColorStop(0.4, css(gem, 1.2)); rg.addColorStop(1, css(gem, 0.5)); x.fillStyle = rg; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); }
}
function folds(x, w, h, n, seed, a = 0.1) { // painted vertical cloth folds: soft shadow/light stroke pairs widening toward the hem
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const cx = (i + r() * 0.6) * w / n, fw = 3 + r() * 5, top = r() * h * 0.3;
    for (const [dx, col] of [[0, `rgba(0,0,0,${a})`], [fw * 1.6, `rgba(255,255,255,${a * 0.9})`]]) {
      x.fillStyle = col; x.beginPath(); x.moveTo(cx + dx, top); x.lineTo(cx + dx + fw * 0.4, top); x.lineTo(cx + dx + fw * 1.4, h); x.lineTo(cx + dx - fw * 0.6, h); x.closePath(); x.fill();
    }
  }
}
// Cloth: soft folds, painted hem band (bottom of canvas = bottom of mesh), optional top band; tiered ornament
function clothTex(base, trim, hem = 0.1, pattern = true, tier = pattern ? 1 : 0, top = 0, edge = tier >= 2) {
  return paint(`cloth${base}${trim}${hem}${pattern}${tier}${top}${edge}`, 256, 256, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(base, 1.1)); g.addColorStop(0.6, css(base, 0.98)); g.addColorStop(1, css(base, 0.78)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    folds(x, w, h, 14, base % 977 + 3);
    x.fillStyle = 'rgba(0,0,0,0.035)'; for (let yy = 0; yy < h; yy += 3) x.fillRect(0, yy, w, 1); x.fillStyle = 'rgba(255,255,255,0.03)'; for (let xx = 0; xx < w; xx += 3) x.fillRect(xx, 0, 1, h); // weave
    if (hem > 0) { x.strokeStyle = rgba(trim, 0.7, 0.8); x.lineWidth = 1.5; x.setLineDash([4, 3]); x.beginPath(); x.moveTo(0, h * (1 - hem) - 5); x.lineTo(w, h * (1 - hem) - 5); x.stroke(); x.setLineDash([]); } // hem stitching
    if (tier >= 2) { x.fillStyle = rgba(trim, 0.16); for (let yy = 30; yy < h * (1 - hem) - 20; yy += 40) for (let xx = (yy / 40 % 2) * 16; xx < w; xx += 32) { x.beginPath(); x.arc(xx, yy, 4, 0, 7); x.fill(); x.fillRect(xx - 1, yy - 9, 2, 18); x.fillRect(xx - 9, yy - 1, 18, 2); } }
    if (hem > 0) band(x, w, h * (1 - hem), h * hem, trim, base, pattern ? tier : 0);
    if (top > 0) band(x, w, 0, h * top, trim, base, Math.min(tier, 2));
    // front seam ornament (lathe u=0 is the front)
    if (edge) { x.fillStyle = css(trim); x.fillRect(0, 0, 6, h * (1 - hem)); x.fillRect(w - 6, 0, 6, h * (1 - hem)); x.fillStyle = css(trim, 0.6); x.fillRect(6, 0, 2, h * (1 - hem)); x.fillRect(w - 8, 0, 2, h * (1 - hem)); }
  });
}
// Metal plate: painted highlight band, gilded rims with engraving, rivets
function plateTex(base, trim, tier = 1) {
  return paint(`plate${base}${trim}${tier}`, 256, 256, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(base, 0.7)); g.addColorStop(0.3, css(base, 1.35)); g.addColorStop(0.42, css(base, 1.05)); g.addColorStop(0.75, css(base, 0.85)); g.addColorStop(1, css(base, 0.62)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    // painted streak highlights
    const r = rng(base % 1000 + 7); for (let i = 0; i < 18; i++) { x.fillStyle = `rgba(255,255,255,${0.04 + r() * 0.07})`; x.fillRect(r() * w, h * 0.22 + r() * h * 0.2, 20 + r() * 50, 2 + r() * 3); }
    const bh = tier >= 2 ? 20 : 14;
    band(x, w, 0, bh, trim, base, tier >= 2 ? Math.min(tier, 2) : 0); band(x, w, h - bh, bh, trim, base, tier >= 2 ? Math.min(tier, 2) : 0);
    x.fillStyle = css(trim, 0.85); x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 1;
    for (let i = 0; i < 12; i++) for (const yy of [bh + 10, h - bh - 10]) { x.beginPath(); x.arc(i * 21.3 + 10, yy, 3.5, 0, 7); x.fill(); x.stroke(); }
    x.strokeStyle = 'rgba(0,0,0,0.28)'; x.lineWidth = 2; for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(i * 64 + 32, bh + 18); x.lineTo(i * 64 + 32, h - bh - 18); x.stroke(); }
    for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${0.025 + r() * 0.035})`; x.beginPath(); x.ellipse(r() * w, bh + r() * (h - 2 * bh), 4 + r() * 9, 2 + r() * 4, 0, 0, 7); x.fill(); } // hammered surface
    x.fillStyle = 'rgba(255,255,255,0.55)'; x.fillRect(0, bh, w, 2); x.fillRect(0, h - bh - 4, w, 1.5); x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(0, bh + 2, w, 2); x.fillRect(0, h - bh - 2, w, 2); // bevelled plate edges
    if (tier >= 3) { x.strokeStyle = rgba(trim, 0.55); x.lineWidth = 2.5; for (let i = 0; i < 4; i++) { const cx = i * 64; x.beginPath(); x.moveTo(cx + 8, h / 2); x.bezierCurveTo(cx + 18, h / 2 - 34, cx + 46, h / 2 - 34, cx + 56, h / 2); x.bezierCurveTo(cx + 46, h / 2 + 34, cx + 18, h / 2 + 34, cx + 8, h / 2); x.stroke(); } }
  });
}
// Leather: grain, stitched seams, tooled pattern for higher tiers, lacing at the front seam
function leatherTex(base, tier = 0, lace = false) {
  return paint(`leather${base}${tier}${lace}`, 256, 256, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(base, 1.12)); g.addColorStop(1, css(base, 0.82)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const r = rng(base % 991 + 5);
    for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * 0.07})`; x.fillRect(r() * w, r() * h, 6 + r() * 20, 2 + r() * 5); }
    if (tier >= 1) { x.strokeStyle = css(base, 0.6); x.lineWidth = 2; for (let i = 0; i < 4; i++) { const cx = i * 64 + 32, cy = h / 2; x.beginPath(); x.moveTo(cx, cy - 34); x.quadraticCurveTo(cx + 26, cy, cx, cy + 34); x.quadraticCurveTo(cx - 26, cy, cx, cy - 34); x.stroke(); if (tier >= 2) { x.beginPath(); x.arc(cx, cy, 8, 0, 7); x.stroke(); } } }
    if (tier >= 3) { x.strokeStyle = 'rgba(232,184,64,0.8)'; x.lineWidth = 1.6; for (let i = 0; i < 4; i++) { const cx = i * 64 + 32, cy = h / 2; x.beginPath(); x.moveTo(cx - 20, cy); x.quadraticCurveTo(cx, cy - 22, cx + 20, cy); x.quadraticCurveTo(cx, cy + 22, cx - 20, cy); x.stroke(); } }
    const eg = x.createLinearGradient(0, 0, 0, 24); eg.addColorStop(0, 'rgba(0,0,0,0.3)'); eg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = eg; x.fillRect(0, 0, w, 24); x.save(); x.translate(0, h); x.scale(1, -1); x.fillRect(0, 0, w, 24); x.restore(); // worn edges
    x.setLineDash([6, 5]); x.lineWidth = 2;
    for (const y of [16, h - 16]) { x.strokeStyle = 'rgba(0,0,0,0.35)'; x.beginPath(); x.moveTo(1, y + 1.5); x.lineTo(w, y + 1.5); x.stroke(); x.strokeStyle = css(base, 1.75); x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke(); } // stitches with a shadow
    x.setLineDash([]); x.fillStyle = css(base, 0.55); x.fillRect(0, 0, w, 6); x.fillRect(0, h - 6, w, 6);
    if (lace) { x.fillStyle = css(base, 0.45); x.fillRect(0, 0, 10, h); x.fillRect(w - 10, 0, 10, h); x.strokeStyle = '#e8d8b0'; x.lineWidth = 3; for (let y = 24; y < h - 20; y += 22) { x.beginPath(); x.moveTo(w - 9, y); x.lineTo(w, y + 5.5); x.moveTo(0, y + 5.5); x.lineTo(9, y + 11); x.moveTo(w - 9, y + 11); x.lineTo(w, y + 5.5); x.moveTo(0, y + 5.5); x.lineTo(9, y); x.stroke(); } }
  });
}
// Chainmail rings
function mailTex(base) {
  return paint(`mail${base}`, 128, 128, (x, w, h) => {
    x.fillStyle = css(base, 0.45); x.fillRect(0, 0, w, h);
    for (let row = 0; row < 16; row++) for (let i = 0; i < 17; i++) {
      const cx = i * 8 + (row % 2) * 4, cy = row * 8 + 4;
      x.strokeStyle = css(base, 1.25); x.lineWidth = 2; x.beginPath(); x.arc(cx, cy, 3.6, Math.PI * 1.05, Math.PI * 1.95); x.stroke();
      x.strokeStyle = css(base, 0.8); x.beginPath(); x.arc(cx, cy, 3.6, 0.1, Math.PI * 0.9); x.stroke();
    }
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,.08)'); g.addColorStop(1, 'rgba(0,0,0,.18)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  }, (t) => { t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 3); });
}
// Tabard / banner front with a class crest
function crestTex(base, trim, crest, tier = 1) {
  return paint(`crest${base}${trim}${crest}${tier}`, 128, 256, (x, w, h) => {
    const g0 = x.createLinearGradient(0, 0, 0, h); g0.addColorStop(0, css(base, 1.1)); g0.addColorStop(1, css(base, 0.8)); x.fillStyle = g0; x.fillRect(0, 0, w, h);
    folds(x, w, h, 5, 11, 0.1);
    x.fillStyle = css(trim); x.fillRect(0, 0, 10, h); x.fillRect(w - 10, 0, 10, h);
    band(x, w, h - 26, 26, trim, base, tier);
    if (tier >= 2) { x.fillStyle = css(trim, 0.7); x.fillRect(12, 0, 3, h - 26); x.fillRect(w - 15, 0, 3, h - 26); }
    x.save(); x.translate(w / 2, h * 0.38); x.fillStyle = css(trim, 1.1); x.strokeStyle = css(trim, 0.5); x.lineWidth = 3;
    if (tier >= 2) { x.beginPath(); x.arc(0, 0, 44, 0, 7); x.strokeStyle = css(trim, 0.9); x.stroke(); x.strokeStyle = css(trim, 0.5); }
    if (crest === 'sword') { x.fillRect(-5, -40, 10, 70); x.fillRect(-22, 14, 44, 8); x.beginPath(); x.arc(0, 32, 7, 0, 7); x.fill(); if (tier >= 2) { x.beginPath(); x.moveTo(-30, -10); x.quadraticCurveTo(-50, -40, -20, -46); x.quadraticCurveTo(-24, -20, -8, -12); x.fill(); x.beginPath(); x.moveTo(30, -10); x.quadraticCurveTo(50, -40, 20, -46); x.quadraticCurveTo(24, -20, 8, -12); x.fill(); } }
    else if (crest === 'sun') { x.beginPath(); x.arc(0, 0, 18, 0, 7); x.fill(); for (let i = 0; i < 12; i++) { x.rotate(Math.PI / 6); x.fillRect(-3, 22, 6, i % 2 ? 10 : 16); } }
    else if (crest === 'star') { x.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 14 : 34, a = i * Math.PI / 5 - Math.PI / 2; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); x.fill(); x.stroke(); }
    else { x.beginPath(); x.moveTo(0, -36); x.quadraticCurveTo(30, 0, 0, 36); x.quadraticCurveTo(-30, 0, 0, -36); x.fill(); x.stroke(); }
    x.restore();
    const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, 'rgba(0,0,0,.25)'); g.addColorStop(0.5, 'rgba(255,255,255,.08)'); g.addColorStop(1, 'rgba(0,0,0,.25)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  });
}
// Hair: root -> tip colour gradient, a crisp toon highlight band (lines up into a broken "angel ring" across the locks), fine strands
function hairTex(base) { // strand locks: u = around the lock, v = root (canvas top) -> tip (0.8 h)
  return paint(`hair3${base}`, 64, 128, (x, w, h) => {
    const dk = lum(base) < 0.08, g = x.createLinearGradient(0, 0, 0, h * 0.8);
    g.addColorStop(0, css(base, dk ? 0.9 : 0.78)); g.addColorStop(0.35, css(base, 1.0)); g.addColorStop(1, css(lighten(base, dk ? 0.1 : 0.16), 1.04)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const r = rng(base % 997 + 1);
    for (let i = 0; i < 18; i++) { x.strokeStyle = r() < 0.55 ? rgba(base, 0.28, 0.55) : rgba(lighten(base, 0.3), 0.22); x.lineWidth = 1 + (i % 3 === 0); const sx = r() * w; x.beginPath(); x.moveTo(sx, r() * h * 0.2); x.lineTo(sx + (r() - 0.5) * 3, h); x.stroke(); }
    // toon highlight band: hard-edged, jagged lower edge (strand tips), around the whole lock
    const hl = rgba(lighten(base, dk ? 0.4 : 0.55), dk ? 0.5 : 0.5), y0 = h * 0.17;
    x.fillStyle = hl; x.beginPath(); x.moveTo(0, y0);
    for (let i = 0; i <= 8; i++) { const xx = i / 8 * w; x.lineTo(xx, y0 + (i % 2 ? 3 : 0)); }
    for (let i = 16; i >= 0; i--) { const xx = i / 16 * w; x.lineTo(xx, y0 + h * (0.05 + (i % 2 ? 0.05 : 0.015) + ((i * 7) % 5) * 0.01)); }
    x.closePath(); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.35)'; for (let i = 0; i < 4; i++) x.fillRect((i * 0.25 + 0.06) * w, y0 + 2, 2, h * 0.06);
  });
}
function hairCapTex(base) { // scalp cap: crown at the top of the canvas (v = 1 - theta / 1.9), meridian strands, a crisp broken angel ring
  return paint(`hcap3${base}`, 128, 128, (x, w, h) => {
    const dk = lum(base) < 0.08, g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(base, 1.02)); g.addColorStop(0.5, css(base, 0.95)); g.addColorStop(1, css(base, dk ? 0.85 : 0.74)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const r = rng(base % 991 + 9);
    for (let i = 0; i < 46; i++) { x.strokeStyle = r() < 0.5 ? rgba(base, 0.3, 0.58) : rgba(lighten(base, 0.3), 0.22); x.lineWidth = 1 + r(); const sx = r() * w; x.beginPath(); x.moveTo(sx, 0); x.lineTo(sx + (r() - 0.5) * 6, h); x.stroke(); }
    const hl = rgba(lighten(base, dk ? 0.42 : 0.6), dk ? 0.55 : 0.62), cy = h * 0.4;
    for (let i = 0; i < 12; i++) { const cx = (i + 0.5) * w / 12, hw = w / 12 * 0.42, y = cy + (i % 2) * 3, hh = 6 + (i % 3) * 2;
      x.fillStyle = hl; x.beginPath(); x.moveTo(cx - hw, y); x.lineTo(cx + hw, y); x.lineTo(cx + hw * 0.6, y + hh); x.lineTo(cx, y + hh + 4); x.lineTo(cx - hw * 0.6, y + hh * 0.8); x.closePath(); x.fill(); }
  });
}
// Priest's stole: two wide faces at u=0 and u=0.5, gold edges, repeating holy motif along v
function stoleTex(base, motif, tier) {
  return paint(`stole${base}${motif}${tier}`, 64, 256, (x, w, h) => {
    x.fillStyle = css(base); x.fillRect(0, 0, w, h);
    x.fillStyle = css(base, 0.7); for (const u of [0.25, 0.75]) x.fillRect(u * w - 5, 0, 10, h);
    x.fillStyle = '#e8c050'; for (const u of [0.25, 0.75]) x.fillRect(u * w - 2, 0, 4, h);
    x.fillStyle = css(motif);
    for (let y = 30; y < h; y += 56) for (const cx of [0, w / 2, w]) { x.fillRect(cx - 3, y - 12, 6, 24); x.fillRect(cx - 9, y - 5, 18, 6); if (tier >= 2) { x.beginPath(); x.arc(cx, y - 1, 9, 0, 7); x.strokeStyle = css(motif); x.lineWidth = 2; x.stroke(); } }
    x.fillStyle = '#e8c050'; x.fillRect(0, h - 18, w, 18); x.fillStyle = css(base, 0.6); x.fillRect(0, h - 18, w, 3);
  });
}
// Kite-shield face
function shieldTex(base, trim, tier) {
  return paint(`shield${base}${trim}${tier}`, 128, 160, (x, w, h) => {
    const g = x.createRadialGradient(w * 0.4, h * 0.35, 4, w / 2, h / 2, w * 0.8); g.addColorStop(0, css(base, 1.35)); g.addColorStop(1, css(base, 0.7)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = css(trim); x.fillRect(w / 2 - 6, 0, 12, h); x.fillRect(0, h * 0.42, w, 12);
    x.fillStyle = css(trim, 0.6); x.fillRect(w / 2 - 6, 0, 2, h); x.fillRect(0, h * 0.42 + 10, w, 2);
    if (tier >= 2) { x.save(); x.translate(w / 2, h * 0.45); x.fillStyle = css(trim, 1.15); x.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 9 : 22, a = i * Math.PI / 5 - Math.PI / 2; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); } x.fill(); x.restore(); }
    if (tier >= 3) { x.strokeStyle = css(trim, 1.2); x.lineWidth = 3; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(w / 2 + s * 14, h * 0.2); x.bezierCurveTo(w / 2 + s * 50, h * 0.1, w / 2 + s * 46, h * 0.4, w / 2 + s * 20, h * 0.36); x.stroke(); x.beginPath(); x.moveTo(w / 2 + s * 14, h * 0.75); x.bezierCurveTo(w / 2 + s * 44, h * 0.82, w / 2 + s * 40, h * 0.55, w / 2 + s * 18, h * 0.6); x.stroke(); } }
  });
}
// Anime face decal: see hero_face.js (8-cell expression atlas shared per face config, parts.setExpr, auto-blink)
const tmatCache = new Map();
function tmat(tex, opts = {}) { // textured material (toon, or glossy metal)
  const key = tex.uuid + JSON.stringify({ ...opts, emap: opts.emap?.uuid });
  if (!tmatCache.has(key)) {
    const m = opts.metal ? new THREE.MeshStandardMaterial({ map: tex, metalness: opts.metalness ?? 0.55, roughness: opts.rough ?? 0.34, envMap: metalEnv(), envMapIntensity: 0.8 }) : new THREE.MeshToonMaterial({ map: tex, gradientMap: toonRamp });
    if (opts.side) m.side = opts.side;
    if (opts.emissive) { m.emissive = new THREE.Color(opts.emissive); m.emissiveIntensity = opts.ei ?? 0.5; }
    if (opts.emap) { m.emissiveMap = opts.emap; m.emissive = new THREE.Color(0xffffff); m.emissiveIntensity = opts.ei ?? 1; }
    m.userData.shared = true; tmatCache.set(key, m);
  }
  return tmatCache.get(key);
}
function capeGeo(w, h, key = '', t0 = 0, t1 = 1) { // curved, flared cloth panel; [t0,t1] = slice of its length (for the hinged lower half)
  return cached(`cape${w},${h}${key}${t0},${t1}`, () => {
    const hs = h * (t1 - t0), g = new THREE.PlaneGeometry(w, hs, 10, Math.max(3, Math.round(10 * (t1 - t0)))), p = g.attributes.position;
    // body curve + pleats that deepen toward the hem (5 soft folds) + a faint wave along the hem
    const zf = (x, t) => -Math.cos((x / w) * Math.PI) * 0.1 - t * t * 0.18 + Math.sin(x * 9 + t * 4) * 0.025 * t + Math.sin((x / w + 0.5) * Math.PI * 5) * 0.03 * (0.25 + t);
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), t = t0 + (hs / 2 - p.getY(i)) / h; p.setXYZ(i, x * (1 + t * 0.45), -(t - t0) * h, zf(x, t) - zf(0, t0)); }
    g.computeVertexNormals(); return g;
  });
}
// two-piece cape: upper panel on `par`, lower panel on a hinge pivot that lags behind for cloth-like follow-through
function addCape(K, par, m, w, h, key = '') {
  const hinge = 0.42;
  K.add(par, m, capeGeo(w, h, key, 0, hinge), [0, 0, 0], [0, 0, 0], 1, true);
  const zf = (x, t) => -Math.cos((x / w) * Math.PI) * 0.1 - t * t * 0.18 + Math.sin(x * 9 + t * 4) * 0.025 * t + Math.sin((x / w + 0.5) * Math.PI * 5) * 0.03 * (0.25 + t);
  const low = pivot(0, -hinge * h, zf(0, hinge) - zf(0, 0)); par.add(low);
  K.add(low, m, capeGeo(w, h, key, hinge, 1), [0, 0, 0], [0, 0, 0], 1, true);
  return low;
}
// anime head: sphere with narrowed chin; R = radius
function headGeo(R, ps = 0, pl = Math.PI * 2, ts = 0, tl = Math.PI, ws = 28, hs = 22, chin = 0.2) {
  return cached(`head${R},${ps},${pl},${ts},${tl},${ws},${hs},${chin}`, () => {
    const g = new THREE.SphereGeometry(R, ws, hs, ps, pl, ts, tl), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const t = Math.max(0, -y / R);
      x *= 1 - chin * t * t; z *= z > 0 ? 1 - 0.05 * t : 1 - 0.12 * t; y *= 1 + 0.07 * t;
      if (y > 0) { z *= 1 - 0.04 * (y / R); }
      p.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals(); return g;
  });
}

// ---------- tier helpers ----------
const WEAPON_COLS = [0x9a9a9a, 0xb0b8c0, 0xd0d8e0, 0x6a6a8a, 0xff8a4a, 0x5f9ec8, 0x4fb88a, 0x9a7ae0, 0xffd86a]; // tier colours (ui.js heroLook), 5-8 = Lv36-57
const CLASS_OF = { fighter: 'fighter', cleric: 'cleric', archer: 'archer', mage: 'mage' };
function armorTier(look, style) { // 0 starter .. 3 top blue set
  if (look.tier != null) return Math.max(0, Math.min(3, look.tier | 0));
  const sets = SETS[CLASS_OF[style]];
  if (sets) { const i = sets.findIndex((s) => s?.color === look.top || s.color === look.headColor); if (i >= 0) return i + 1; }
  return 0;
}
function weaponTier(color, glow) { const i = WEAPON_COLS.indexOf(color); return Math.max(0, i < 0 ? 1 : i); }

// ---------- LOOT v2 WEAPONS & SHIELDS (WEAPON-ART.md) ----------
// look.gear.weapon / look.gear.offhand = { tier, rarity: 'white'|'green'|'blue'|'orange', unique?: true|'<boss>', boss?, model?: 'ultra_*'|'raid_*', plus }
// Rarity ladder: white = tier base; green = base + green accent + tassel; unique = base silhouette + boss recolour + 2-3 trophies (subtle glow);
// blue = own model per item.model (cool glow); orange = Vyrnax ember-wyrm model per weapon type (strong ember glow).
const ULTRA_BY_TYPE = { greatsword: ['ultra_dawnbreaker'], sword: ['ultra_oathkeeper', 'ultra_dawnbreaker'], mace: ['ultra_firstlight', 'ultra_lanternmace'], bow: ['ultra_skysplitter', 'ultra_whisperwind'], staff: ['ultra_starfall', 'ultra_maelstrom'], greataxe: ['ultra_dawnbreaker'] };
const ULTRA_TYPE_OF = { ultra_dawnbreaker: ['greatsword', 'sword', 'greataxe'], ultra_oathkeeper: ['sword', 'greatsword'], ultra_firstlight: ['mace'], ultra_lanternmace: ['mace'], ultra_skysplitter: ['bow'], ultra_whisperwind: ['bow'], ultra_starfall: ['staff'], ultra_maelstrom: ['staff'] };
const bossOf = (spec) => (typeof spec.unique === 'string' ? spec.unique : spec.boss) || null;
function weaponStyle(type, spec) {
  if (!spec) return null;
  if (spec.line === 'bone' || spec.line === 'rime') return spec.line; // style-reference lines (Bonecaller / Rimeward), approval preview
  if (spec.colo || /^colo/.test(spec.nkey || '') || (spec.rarity === 'orange' && !/^raid/.test(spec.model || '') && (spec.lvl || 0) > 40)) return 'colo'; // Sunken Colosseum legendaries (Lv60)
  if (spec.rarity === 'orange' || spec.raid) return 'raid'; // Vyrnax legendaries (Lv35)
  if (spec.model && ULTRA_TYPE_OF[spec.model]?.includes(type)) return spec.model; // named blue ultras keep their own model
  if (spec.rarity === 'blue') return spec.ultra && !spec.model ? ULTRA_BY_TYPE[type]?.[(spec.variant ?? 0) % ULTRA_BY_TYPE[type].length] || 'blue' : 'blue'; // Shardlight family
  const b = spec.unique && bossOf(spec); if (b && UNIQUE_BOSSES.includes(b)) return 'u_' + b;
  if (spec.rarity === 'green') return 'green';
  return null;
}
const UNIQUE_BOSSES = ['grimmoss', 'vulkra', 'hollowfrost', 'corvane', 'veylith', 'malzor'];
const STYLE_GLOW = { rime: 0x8ae8ff, raid: 0xff7a2a, colo: 0xffc84a, blue: 0x8ad8ff, u_corvane: 0x7af0e0, u_veylith: 0xc8a8ff, u_malzor: 0xff6a2a, u_grimmoss: 0x9aff5a, u_vulkra: 0xffa040, u_hollowfrost: 0x8ae8ff };
const styleGlow = (st) => !st || st === 'green' || st === 'bone' ? null : STYLE_GLOW[st] ?? 0x8ad8ff;
// painted obsidian with glowing ember veins (colour + matching emissive map)
function veinPaint(x, w, h, base, glow, onColor) {
  if (onColor) { const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, css(base, 1.3)); g.addColorStop(1, css(base, 0.7)); x.fillStyle = g; x.fillRect(0, 0, w, h); const r0 = rng(5); for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(255,255,255,${r0() * 0.06})`; x.fillRect(r0() * w, r0() * h, 10 + r0() * 20, 2); } }
  else { x.fillStyle = '#000'; x.fillRect(0, 0, w, h); }
  const r = rng(77); x.save(); x.shadowColor = css(glow); x.shadowBlur = onColor ? 3 : 8; x.strokeStyle = onColor ? css(lighten(glow, 0.3)) : css(glow); x.lineCap = 'round';
  for (let i = 0; i < 9; i++) { let px = r() * w, py = 0; x.lineWidth = 1.5 + r() * 2.5; x.beginPath(); x.moveTo(px, py); while (py < h) { px += (r() - 0.5) * 34; py += 10 + r() * 18; x.lineTo(px, py); } x.stroke(); }
  x.restore();
}
function veinMat(base, glow, metal = true, ei = 1.6) {
  const c = paint(`vein${base}${glow}`, 128, 128, (x, w, h) => veinPaint(x, w, h, base, glow, true)), e = paint(`veinE${glow}`, 128, 128, (x, w, h) => veinPaint(x, w, h, base, glow, false));
  return tmat(c, metal ? { metal: true, metalness: 0.35, rough: 0.45, emap: e, ei } : { emap: e, ei });
}
// soot-grey forge iron with only 2-3 thin glowing cracks (Vulkra uniques; dense veins stay orange-only)
function crackPaint(x, w, h, onColor) {
  if (onColor) { const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#463e46'); g.addColorStop(0.4, '#6e6470'); g.addColorStop(0.55, '#4a424c'); g.addColorStop(1, '#3e363e'); x.fillStyle = g; x.fillRect(0, 0, w, h); const r0 = rng(8); for (let i = 0; i < 50; i++) { x.fillStyle = `rgba(0,0,0,${r0() * 0.12})`; x.fillRect(r0() * w, r0() * h, 6 + r0() * 12, 3); } }
  else { x.fillStyle = '#000'; x.fillRect(0, 0, w, h); }
  const r = rng(31); x.strokeStyle = onColor ? '#ffa040' : '#ff7a2a'; x.lineWidth = 1.6; x.lineCap = 'round';
  for (let i = 0; i < 3; i++) { let px = w * (0.2 + i * 0.3), py = h * (0.1 + r() * 0.3); x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 4; k++) { px += (r() - 0.5) * 20; py += 8 + r() * 12; x.lineTo(px, py); } x.stroke(); }
}
function crackMat() { const c = paint('crackC', 128, 128, (x, w, h) => crackPaint(x, w, h, true)), e = paint('crackE', 128, 128, (x, w, h) => crackPaint(x, w, h, false)); return tmat(c, { metal: true, metalness: 0.3, rough: 0.55, emap: e, ei: 0.9 }); }
// painted metal (not chrome): gradient, dark mid band, two short glints
function paintedMetalTex(base) {
  return paint(`pmetal${base}`, 64, 128, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, css(base, 0.72)); g.addColorStop(0.35, css(base, 1.18)); g.addColorStop(0.5, css(base, 0.82)); g.addColorStop(0.62, css(base, 1.05)); g.addColorStop(1, css(base, 0.7)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(255,255,255,0.75)'; x.fillRect(w * 0.3, h * 0.2, 3, h * 0.12); x.fillRect(w * 0.33, h * 0.55, 2, h * 0.07);
  });
}
const pmetal = (c) => tmat(paintedMetalTex(c), { metal: true, metalness: 0.3, rough: 0.5 });
const crescentGeo = (key, R, r, off, sweep) => shapeGeo(key, (q) => {
  const n = 18; for (let i = 0; i <= n; i++) { const a = -sweep / 2 + sweep * i / n, x = Math.cos(a) * R, y = Math.sin(a) * R; i ? q.lineTo(x, y) : q.moveTo(x, y); }
  for (let i = n; i >= 0; i--) { const a = -sweep / 2 * 0.86 + sweep * 0.86 * i / n; q.lineTo(Math.cos(a) * r + off, Math.sin(a) * r); }
  q.closePath(); }, 0.03, 0.012, 4);
const wingGeo = (key, s = 1) => shapeGeo(key, (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.1 * s, 0.28 * s, 0.34 * s, 0.36 * s); q.lineTo(0.3 * s, 0.22 * s); q.quadraticCurveTo(0.36 * s, 0.16 * s, 0.4 * s, 0.06 * s); q.lineTo(0.3 * s, 0.04 * s); q.quadraticCurveTo(0.34 * s, -0.04 * s, 0.34 * s, -0.14 * s); q.lineTo(0.22 * s, -0.06 * s); q.quadraticCurveTo(0.12 * s, -0.1 * s, 0, 0); }, 0.025, 0.008, 8);
const featherGeo = () => shapeGeo('feather', (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.06, 0.1, 0.025, 0.3); q.lineTo(-0.01, 0.27); q.quadraticCurveTo(-0.0, 0.1, -0.035, 0.01); q.closePath(); }, 0.016, 0.006, 6);
const star4Geo = () => shapeGeo('star4', (q) => { for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 2, r = i % 2 ? 0.035 : 0.11; i ? q.lineTo(Math.cos(a) * r, Math.sin(a) * r) : q.moveTo(Math.cos(a) * r, Math.sin(a) * r); } q.closePath(); }, 0.03, 0.01, 2);
function eyeOrbTex() {
  return paint('eyeorb', 128, 64, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0e1a4a'); g.addColorStop(0.5, '#2a5ad8'); g.addColorStop(1, '#0e1a4a'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const cx = w * 0.25, cy = h / 2, rg = x.createRadialGradient(cx, cy, 2, cx, cy, 16); rg.addColorStop(0, '#e8ffff'); rg.addColorStop(0.35, '#2fb3a6'); rg.addColorStop(1, '#0a3a5a'); x.fillStyle = rg; x.beginPath(); x.ellipse(cx, cy, 15, 17, 0, 0, 7); x.fill();
    x.fillStyle = '#04060e'; x.beginPath(); x.ellipse(cx, cy, 4, 10, 0, 0, 7); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(cx - 5, cy - 6, 3, 0, 7); x.fill();
  });
}
// a small dragon head (raid motif): skull, snout, horns, glowing eyes, +z forward
function wyrmHead(A, mSkull, mHorn, mEye, p, s = 1, rot = [0, 0, 0], jaw = false) {
  const E = new THREE.Euler(...rot), V = new THREE.Vector3(), P = (x, y, z) => { V.set(x * s, y * s, z * s).applyEuler(E); return [p[0] + V.x, p[1] + V.y, p[2] + V.z]; }, R = (rx, ry, rz) => [rot[0] + rx, rot[1] + ry, rot[2] + rz];
  A(mSkull, C.sph(0.07, 12, 10), P(0, 0, 0), rot, [s, s * 0.9, s * 1.15]);
  A(mSkull, C.cone(0.055, 0.15, 8), P(0, 0.0, 0.11), R(Math.PI / 2, 0, 0), [s, s, s * 0.75]);
  if (jaw) A(mSkull, C.cone(0.045, 0.13, 8), P(0, -0.05, 0.09), R(Math.PI / 2 + 0.45, 0, 0), [s, s, s * 0.6]);
  for (const k of [-1, 1]) { A(mHorn, strandGeo([[0, 0, 0], [k * 0.03, 0.05, -0.06], [k * 0.05, 0.07, -0.15]], 0.022, 0.005, 1, 5, 5), P(k * 0.04, 0.04, -0.02), rot, s); A(mEye, C.sph(0.016, 6, 5), P(k * 0.042, 0.022, 0.06), [0, 0, 0], s, true); }
}
// straight segment between two points in the x/y plane (zig-zag limbs, spars)
function segXY(A, m, a, b, r, z = 0) { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); A(m, C.cyl(r, r, L, 7), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z], [0, 0, -Math.atan2(dx, dy)]); A(m, C.sph(r * 1.25, 8, 6), [b[0], b[1], z]); }
// ---------- Lv36-57 gear tiers (5 Stormforged, 6 Abyssal, 7 Starsteel, 8 Sunforged) ----------
// Each tier keeps the tier-3/4 ornaments and adds its own motif: 5 storm = lightning zig-zags, 6 abyss = curling hooks + barbs,
// 7 star = four-point stars + crystal, 8 sun = flame tongues + sun disc. Metal colour comes from the tier, not look.weaponColor.
const TIER_PAL = { // neutral metals only (never blue/green: those are rarity colours); the tier speaks through motif + a small rune accent
  5: { metal: 0xb4bcc4, gold: 0xe6e8ec, wood: 0x3a3430, rune: 0xe8f4ff, gem: 0xe8f4ff }, // Stormforged: bright storm steel, white lightning
  6: { metal: 0x7c808c, gold: 0xb08a50, wood: 0x2a2228, rune: 0xff6a9a, gem: 0xff6a9a }, // Abyssal: gunmetal, antique bronze, deep-coral glow
  7: { metal: 0xe2e2ea, gold: 0xffd25a, wood: 0x3a3040, rune: 0xd0b8ff, gem: 0xb08aff }, // Starsteel: pale silver, star-violet spark
  8: { metal: 0xf0dcb0, gold: 0xffb828, wood: 0x5a2a1a, rune: 0xffd27a, gem: 0xff5a3a }, // Sunforged: white-gold, sun-red gem
};
const tierG = (t) => (t <= 4 ? t : 4 + (t - 4) * 0.5); // size growth slows past tier 4 (grander through ornament, not length)
const wflameGeo = () => shapeGeo('wflame', (q) => { q.moveTo(-0.035, 0); q.quadraticCurveTo(-0.06, 0.12, 0.0, 0.24); q.quadraticCurveTo(-0.01, 0.12, 0.035, 0.05); q.quadraticCurveTo(0.03, 0.02, 0.035, 0); q.closePath(); }, 0.025, 0.008, 6);
const wleafGeo = () => shapeGeo('wleaf', (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.05, 0.06, 0, 0.16); q.quadraticCurveTo(-0.05, 0.06, 0, 0); }, 0.014, 0.005, 5);
// blade outline per motif (x = width, y = 0 at the guard). W = half width at the base, L = edge length, tip above L.
function hiBlade(key, L, W, t, tip = 0.17) {
  return shapeGeo(`hb${key}${t}${L.toFixed(3)}${W.toFixed(3)}`, (q) => {
    let R; // right edge, bottom -> top; the left edge mirrors it (abyss adds a barb hook on the left)
    if (t === 5) R = [[W, 0], [W * 1.15, L * 0.28], [W * 0.72, L * 0.36], [W * 1.3, L * 0.48], [W * 0.8, L * 0.56], [W * 1.12, L * 0.72], [W * 0.88, L]];
    else if (t === 6) R = [[W, 0], [W * 0.88, L * 0.3], [W * 1.3, L * 0.62], [W * 1.25, L * 0.8], [W * 0.75, L * 0.97]];
    else if (t === 7) R = [[W * 0.8, 0], [W * 0.9, L * 0.45], [W * 1.55, L * 0.7], [W * 0.75, L * 0.86]];
    else { R = [[W * 1.3, 0]]; for (let i = 1; i <= 8; i++) { const s = i / 8; R.push([W * (1.15 - s * 0.3) + Math.sin(s * Math.PI * 4) * W * 0.22, L * s * 0.98]); } }
    const tipY = L + (t === 7 ? tip * 1.6 : tip);
    q.moveTo(-R[0][0], 0); for (const [x, y] of R) q.lineTo(x, y); q.lineTo(0, tipY);
    for (let i = R.length - 1; i >= 0; i--) {
      const [x, y] = R[i]; q.lineTo(-x, y);
      if (t === 6 && i === 3) { q.lineTo(-W * 1.95, L * 0.6); q.lineTo(-W * 1.15, L * 0.68); } // back barb hook
    }
    q.closePath();
  }, 0.024, 0.014, 4);
}
// guard / hilt motif pieces for swords + greatswords (S = scale, y = guard height, gw = guard half width)
function hiGuard(A, M, t, y, S, gw, L) {
  const g = M.gold;
  if (t === 5) for (const k of [-1, 1]) { const P = [[k * gw * 0.7, y + 0.02], [k * gw * 1.05, y + 0.1 * S], [k * gw * 0.85, y + 0.13 * S], [k * gw * 1.25, y + 0.3 * S]]; for (let i = 0; i < 3; i++) segXY(A, g, P[i], P[i + 1], 0.028 * S); }
  else if (t === 6) {
    for (const k of [-1, 1]) A(g, strandGeo([[0, 0, 0], [k * 0.1, -0.02, 0], [k * 0.17, -0.1, 0], [k * 0.13, -0.18, 0], [k * 0.07, -0.13, 0]], 0.032, 0.008, 1, 6, 10), [k * gw * 0.75, y + 0.02, 0], [0, 0, 0], S);
    for (let i = 0; i < 3; i++) for (const k of [-1, 1]) A(M.metal, C.cone(0.022 * S, 0.1 * S, 4), [k * 0.06 * S, y + 0.25 * S + i * L * 0.2, 0], [0, 0, k * 2.3], [1, 1, 0.5]);
  } else if (t === 7) {
    A(g, star4Geo(), [0, y + 0.02, 0.03], [0, 0, 0], 1.25 * S);
    for (const k of [-1, 1]) A(g, star4Geo(), [k * gw, y + 0.05, 0], [0, 0, 0], 0.6 * S);
    A(M.gem, C.oct(0.045 * S), [0, y + 0.36 * S, 0], [0, 0.6, 0], [0.8, 2.4, 0.8]); // crystal set in the blade
  } else if (t === 8) {
    for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.42; A(g, wflameGeo(), [Math.sin(a) * 0.06 * S, y + 0.02, -0.005], [0, 0, -a * 1.5], [2.4 * S, (1.7 - Math.abs(i - 2) * 0.2) * S, 1.2]); }
    A(g, C.cyl(0.07 * S, 0.07 * S, 0.06, 16), [0, y + 0.03, 0], [Math.PI / 2, 0, 0]); A(M.gem, C.sph(0.04 * S, 10, 8), [0, y + 0.03, 0.03], [0, 0, 0], [1, 1, 0.6]);
  }
}
const wboltGeo = () => shapeGeo('wbolt', (q) => { q.moveTo(0, 0); q.lineTo(0.05, 0.02); q.lineTo(0.08, 0.09); q.lineTo(0.06, 0.1); q.lineTo(0.13, 0.2); q.lineTo(0.05, 0.12); q.lineTo(0.07, 0.11); q.lineTo(0.02, 0.04); q.closePath(); }, 0.02, 0.006, 2);
// motif crown around a round head (mace head, staff orb): c = centre, R = head radius
function hiHead(A, M, t, c, R) {
  const [x, y, z] = c;
  if (t === 5) for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; A(M.gold, wboltGeo(), [x + Math.cos(a) * R * 0.7, y - 0.02, z + Math.sin(a) * R * 0.7], [0, -a, 0], 1.5 * R / 0.14); }
  else if (t === 6) for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; A(M.gold, strandGeo([[0, 0, 0], [0.08, 0.04, 0], [0.12, 0.12, 0], [0.08, 0.17, 0], [0.04, 0.13, 0]], 0.026, 0.006, 1, 5, 8), [x + Math.cos(a) * R * 0.8, y - R * 0.4, z + Math.sin(a) * R * 0.8], [0, -a, 0], R / 0.14); }
  else if (t === 7) { for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; A(M.gold, C.cone(0.022, R * 1.1, 4), [x + Math.cos(a) * R * 1.3, y, z + Math.sin(a) * R * 1.3], [0, -a, -Math.PI / 2]); } A(M.edge, C.tor(R * 1.55, 0.01, 4, 28), [x, y, z], [1.1, 0.4, 0], 1, true); A(M.edge, C.tor(R * 1.55, 0.01, 4, 28), [x, y, z], [-1.1, 0.4, 0], 1, true); }
  else if (t === 8) { A(M.gold, C.cyl(R * 1.5, R * 1.5, 0.03, 20), [x, y, z - R * 0.5], [Math.PI / 2, 0, 0]); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; A(M.gold, C.cone(0.035, R * (i % 2 ? 0.7 : 1.1), 4), [x + Math.cos(a) * R * (i % 2 ? 1.8 : 2.0), y + Math.sin(a) * R * (i % 2 ? 1.8 : 2.0), z - R * 0.5], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); } A(M.gold, wflameGeo(), [x, y + R * 0.9, z], [0, 0, 0], [1.4, 1.2, 1]); }
}
// greataxe bit per motif (right side; mirrored by the caller). x = out from the haft.
function hiAxeBit(bw, t) {
  return shapeGeo(`hax${t}${bw.toFixed(3)}`, (q) => {
    q.moveTo(0, 0.08);
    if (t === 5) { q.lineTo(bw * 0.55, 0.14); q.lineTo(bw * 0.95, 0.36); q.lineTo(bw * 0.88, 0.16); q.lineTo(bw * 1.1, 0.08); q.lineTo(bw * 0.96, -0.04); q.lineTo(bw * 1.12, -0.16); q.lineTo(bw * 0.95, -0.36); q.lineTo(bw * 0.55, -0.14); }
    else if (t === 6) { q.quadraticCurveTo(bw * 0.6, 0.12, bw * 0.9, 0.4); q.quadraticCurveTo(bw * 1.25, 0.05, bw * 1.0, -0.32); q.quadraticCurveTo(bw * 0.8, -0.5, bw * 0.55, -0.42); q.quadraticCurveTo(bw * 0.78, -0.32, bw * 0.7, -0.22); q.quadraticCurveTo(bw * 0.45, -0.1, 0, -0.08); }
    else if (t === 7) { q.lineTo(bw * 0.5, 0.1); q.lineTo(bw * 0.78, 0.42); q.lineTo(bw * 1.08, 0.2); q.lineTo(bw * 1.16, -0.02); q.lineTo(bw * 1.02, -0.26); q.lineTo(bw * 0.66, -0.4); q.lineTo(bw * 0.5, -0.1); }
    else { q.quadraticCurveTo(bw * 0.5, 0.2, bw * 0.8, 0.46); q.quadraticCurveTo(bw * 1.3, 0.1, bw * 1.1, -0.3); q.quadraticCurveTo(bw * 0.95, -0.5, bw * 0.7, -0.48); q.quadraticCurveTo(bw * 0.9, -0.2, bw * 0.5, -0.12); }
    q.lineTo(0, -0.08); q.closePath();
  }, 0.03, 0.012, 8);
}
// bow limb-tip and grip motif pieces (bow lies in x/y, grip at [-0.06, 0.45])
function hiBow(A, M, t, reach, cur) {
  const tipX = -0.06 + cur * 0.6;
  for (const s of [-1, 1]) {
    const tip = [tipX, 0.45 + s * (reach + 0.04), 0];
    if (t === 5) A(M.gold, wboltGeo(), [tip[0] - 0.02, tip[1] - s * 0.02, 0], [0, 0, s > 0 ? 0.6 : Math.PI - 0.6], 1.1);
    else if (t === 6) { A(M.gold, strandGeo([[0, 0, 0], [-0.08, s * 0.03, 0], [-0.13, s * 0.1, 0], [-0.1, s * 0.16, 0], [-0.05, s * 0.13, 0]], 0.022, 0.006, 1, 5, 8), tip); for (let i = 0; i < 3; i++) A(M.metal, C.cone(0.018, 0.08, 4), [-0.2 + i * 0.02, 0.45 + s * (0.22 + i * 0.12), 0], [0, 0, Math.PI / 2], [1, 1, 0.5]); }
    else if (t === 7) A(M.gold, star4Geo(), tip, [0, 0, 0], 0.8);
    else if (t === 8) A(M.gold, wflameGeo(), tip, [0, 0, s > 0 ? -0.5 : Math.PI + 0.5], [1.3, 1.1, 1]);
  }
  if (t === 7) A(M.gold, crescentGeo('bowmoon', 0.16, 0.12, 0.04, 3.2), [-0.16, 0.45, 0], [0, 0, Math.PI]);
  if (t === 8) { A(M.gold, C.cyl(0.11, 0.11, 0.03, 16), [-0.14, 0.45, 0], [Math.PI / 2, 0, 0]); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; A(M.gold, C.cone(0.025, 0.08, 4), [-0.14 + Math.cos(a) * 0.15, 0.45 + Math.sin(a) * 0.15, 0], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); } A(M.gem, C.sph(0.045, 10, 8), [-0.14, 0.45, 0.02]); }
}
// ================= QUALITY BAR (owner 2026-12-18): the 1h SWORD, every tier its own design, painted surfaces =================
// Each tier: its own outline + guard + pommel + colour identity; blades are painted from their own outline (base->tip value
// gradient, bevel shade + bright edge highlight, fuller groove, tier engraving with an emissive map, glints).
const SWQ = [ // [outline (blade-local, y=0 at the guard), base, tip, edge, engraving, fitting, gemColour|null, engrave kind, emissive engraving]
  { o: [[-0.06, 0], [0.06, 0], [0.066, 0.3], [0.045, 0.34], [0.066, 0.38], [0.06, 0.66], [0.0, 0.86], [-0.062, 0.7], [-0.064, 0.5], [-0.042, 0.46], [-0.064, 0.42]], c: ['#5e5048', '#8a7a6a', '#c8b8a0', '#5a3a22'], fit: 0x5a5048, gem: null, eng: 'rust' },
  { o: [[-0.066, 0], [0.066, 0], [0.064, 0.86], [0.0, 1.04], [-0.064, 0.86]], c: ['#6a7078', '#c4c8ce', '#f6f8fa', '#4a4e56'], fit: 0x7a7a82, gem: null, eng: 'fuller' },
  { o: [[-0.072, 0], [0.072, 0], [0.08, 0.18], [0.064, 0.96], [0.0, 1.16], [-0.064, 0.96], [-0.08, 0.18]], c: ['#7a828c', '#e4e8ee', '#ffffff', '#5a6068'], fit: 0xc8a050, gem: 0xffa030, eng: 'fuller2' },
  { o: [[-0.072, 0], [0.08, 0], [0.12, 0.45], [0.15, 0.8], [0.12, 1.0], [0.04, 1.12], [-0.02, 0.98], [-0.075, 0.95], [-0.078, 0.5]], c: ['#33343c', '#6e7080', '#d8d8ec', '#b07aff'], fit: 0x8a8a98, gem: 0xa060ff, eng: 'runes', glow: 0.8 },
  { wave: [0.09, 1.16, 0.024, 5], c: ['#6a2a1a', '#d8905a', '#ffe0b0', '#ff7a2a'], fit: 0xffc83a, gem: 0xff4a1a, eng: 'flame', glow: 1.2 },
  { o: [[-0.085, 0], [0.085, 0], [0.1, 0.28], [0.06, 0.36], [0.11, 0.5], [0.066, 0.58], [0.095, 0.74], [0.075, 1.04], [0, 1.2], [-0.075, 1.04], [-0.095, 0.74], [-0.066, 0.58], [-0.11, 0.5], [-0.06, 0.36], [-0.1, 0.28]], c: ['#6a727c', '#eef2f6', '#ffffff', '#e8f4ff'], fit: 0xe6e8ec, gem: 0xe8f4ff, eng: 'bolt', glow: 0.9 },
  { o: [[-0.07, 0], [0.075, 0], [0.11, 0.4], [0.13, 0.75], [0.08, 1.02], [0.0, 1.2], [-0.04, 1.0], [-0.17, 0.92], [-0.21, 0.78], [-0.1, 0.84], [-0.07, 0.7], [-0.085, 0.4], [-0.14, 0.3], [-0.075, 0.27]], c: ['#3e4048', '#8a8e98', '#dce0e8', '#ff6a9a'], fit: 0xb08a50, gem: 0xff6a9a, eng: 'wave', glow: 1.0 },
  { o: [[-0.05, 0], [0.05, 0], [0.06, 0.4], [0.15, 0.66], [0.06, 0.86], [0.0, 1.34], [-0.06, 0.86], [-0.15, 0.66], [-0.06, 0.4]], c: ['#8c88a8', '#f8f6ff', '#ffffff', '#c8a8ff'], fit: 0xffd25a, gem: 0xb08aff, eng: 'stars', glow: 1.2 },
  { o: [[-0.1, 0], [0.1, 0], [0.135, 0.12], [0.11, 0.3], [0.125, 0.7], [0.085, 1.02], [0, 1.28], [-0.085, 1.02], [-0.125, 0.7], [-0.11, 0.3], [-0.135, 0.12]], hole: [0, 0.17, 0.045], c: ['#a8783a', '#fff2d0', '#ffffff', '#c8902a'], fit: 0xffb828, gem: 0xd8202a, eng: 'filigree', glow: 0.6 },
];
function swqOutline(t) { const D = SWQ[t]; if (D.o) return D.o; const [W, L, a, n] = D.wave, R = []; for (let i = 0; i <= 12; i++) { const s = i / 12; R.push([W * (1 - 0.3 * s) + Math.sin(s * Math.PI * n) * a, L * s * 0.9]); } return [...R.map(([x, y]) => [x, y]), [0, L], ...R.reverse().map(([x, y]) => [-x + Math.sin(y * 9) * 0.004, y])]; }
// paint a blade from its own outline: bbox -> canvas (u = x, v = y, flipY: v=0 at the bottom)
function bladeTex(key, P, c, eng, green, emissiveOnly) {
  return paint(`bq${key}${green ? 'g' : ''}${emissiveOnly ? 'E' : ''}`, 128, 256, (x, w, h) => {
    const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const M = ([px, py]) => [(px - x0) / (x1 - x0) * w, h - (py - y0) / (y1 - y0) * h], cx = M([0, 0])[0];
    const path = () => { x.beginPath(); P.forEach((p, i) => { const [a, b] = M(p); i ? x.lineTo(a, b) : x.moveTo(a, b); }); x.closePath(); };
    x.fillStyle = emissiveOnly ? '#000' : c[0]; x.fillRect(0, 0, w, h);
    const ink = (col) => (emissiveOnly ? col : col);
    if (!emissiveOnly) {
      const g = x.createLinearGradient(0, h, 0, 0); g.addColorStop(0, c[0]); g.addColorStop(0.55, c[1]); g.addColorStop(1, c[2]); x.fillStyle = g; x.fillRect(0, 0, w, h);
      if (green) { x.fillStyle = 'rgba(58,216,122,0.22)'; x.fillRect(0, 0, w, h); }
      const sh = x.createLinearGradient(0, 0, w, 0); sh.addColorStop(0, 'rgba(0,0,0,0.25)'); sh.addColorStop(0.45, 'rgba(255,255,255,0.12)'); sh.addColorStop(0.55, 'rgba(0,0,0,0.1)'); sh.addColorStop(1, 'rgba(0,0,0,0.28)'); x.fillStyle = sh; x.fillRect(0, 0, w, h); // two-plane bevel shading across the width
      x.save(); path(); x.clip();
      x.lineJoin = 'round'; path(); x.strokeStyle = 'rgba(20,18,24,0.45)'; x.lineWidth = 16; x.stroke(); // bevel shade inside the edge
      path(); x.strokeStyle = c[2]; x.lineWidth = 7; x.stroke(); // bright edge
      path(); x.strokeStyle = 'rgba(255,255,255,0.9)'; x.lineWidth = 2.5; x.stroke();
      { const cx0 = w / 2, cy0 = h / 2; x.save(); x.translate(cx0, cy0); x.scale(0.62, 0.9); x.translate(-cx0, -cy0); path(); x.restore(); x.strokeStyle = 'rgba(10,8,12,0.55)'; x.lineWidth = 2.5; x.stroke(); x.save(); x.translate(cx0 + 1.5, cy0 + 1.5); x.scale(0.62, 0.9); x.translate(-cx0, -cy0); path(); x.restore(); x.strokeStyle = 'rgba(255,255,255,0.35)'; x.lineWidth = 1.2; x.stroke(); } // engraved inner groove
      if (eng === 'rust' || eng === 'fuller') { x.fillStyle = 'rgba(20,14,10,0.75)'; P.forEach((p, i) => { if (i % 2) return; const [a, b] = M(p); x.beginPath(); x.moveTo(a, b); x.lineTo(a + (a < cx ? 5 : -5), b + 3); x.lineTo(a + (a < cx ? 3 : -3), b - 4); x.fill(); }); } // edge nicks on low tiers
    } else { x.save(); path(); x.clip(); }
    // fuller groove
    if (!emissiveOnly && eng !== 'rust') { x.fillStyle = 'rgba(20,20,28,0.45)'; x.fillRect(cx - 3, h * 0.25, 6, h * 0.7); x.fillStyle = 'rgba(255,255,255,0.55)'; x.fillRect(cx + 3, h * 0.25, 1.5, h * 0.7); }
    const E = emissiveOnly ? c[3] : c[3]; x.strokeStyle = E; x.fillStyle = E; x.lineWidth = 2;
    if (eng === 'rust' && !emissiveOnly) { const r = rng(3); for (let i = 0; i < 26; i++) { x.fillStyle = `rgba(${120 + r() * 60 | 0},${60 + r() * 30 | 0},30,${0.2 + r() * 0.35})`; x.beginPath(); x.ellipse(r() * w, r() * h, 3 + r() * 9, 2 + r() * 6, r() * 3, 0, 7); x.fill(); } }
    if (eng === 'fuller2' && !emissiveOnly) { x.strokeStyle = 'rgba(40,44,52,0.5)'; for (const k of [-1, 1]) { x.beginPath(); x.moveTo(cx + k * 10, h * 0.9); x.lineTo(cx + k * 10, h * 0.3); x.stroke(); } }
    if (eng === 'runes') for (let i = 0; i < 6; i++) { const y = h * (0.85 - i * 0.11); x.beginPath(); x.moveTo(cx - 6, y); x.lineTo(cx, y - 8); x.lineTo(cx + 6, y); x.moveTo(cx, y - 8); x.lineTo(cx, y + 4); x.stroke(); }
    if (eng === 'flame') for (let i = 0; i < 4; i++) { const y = h * (0.85 - i * 0.18); x.beginPath(); x.moveTo(cx, y); x.bezierCurveTo(cx - 14, y - 10, cx + 10, y - 20, cx - 2, y - 34); x.bezierCurveTo(cx + 14, y - 20, cx - 6, y - 10, cx + 4, y); x.lineWidth = 3; x.stroke(); }
    if (eng === 'bolt') { x.lineWidth = 3; x.beginPath(); x.moveTo(cx, h * 0.92); [[8, 0.8], [-6, 0.66], [9, 0.52], [-7, 0.4], [5, 0.28]].forEach(([dx, v]) => x.lineTo(cx + dx, h * v)); x.stroke(); }
    if (eng === 'wave') for (let i = 0; i < 5; i++) { const y = h * (0.88 - i * 0.14); x.beginPath(); x.arc(cx, y, 7, Math.PI, 0); x.arc(cx + 7, y - 1, 3, 0, Math.PI, true); x.stroke(); }
    if (eng === 'stars') { const S = [[0, 0.86], [-8, 0.72], [6, 0.62], [-4, 0.48], [7, 0.36], [0, 0.26]]; x.beginPath(); S.forEach(([dx, v], i) => (i ? x.lineTo(cx + dx, h * v) : x.moveTo(cx + dx, h * v))); x.lineWidth = 1.2; x.stroke(); S.forEach(([dx, v]) => { x.beginPath(); x.arc(cx + dx, h * v, 3.2, 0, 7); x.fill(); }); }
    if (eng === 'leaf') { x.strokeStyle = 'rgba(30,90,50,0.7)'; x.lineWidth = 2; x.beginPath(); x.moveTo(cx, h * 0.98); x.quadraticCurveTo(cx + 6, h * 0.5, cx + 2, h * 0.04); x.stroke(); for (let i = 0; i < 7; i++) { const y = h * (0.88 - i * 0.12); for (const k of [-1, 1]) { x.beginPath(); x.moveTo(cx + 3, y); x.quadraticCurveTo(cx + k * 14, y - 6, cx + k * 26, y - 16); x.stroke(); } } }
    if (eng === 'filigree') { x.lineWidth = 2.2; for (let i = 0; i < 4; i++) { const y = h * (0.82 - i * 0.16); for (const k of [-1, 1]) { x.beginPath(); x.moveTo(cx, y); x.bezierCurveTo(cx + k * 16, y - 4, cx + k * 14, y - 18, cx + k * 4, y - 16); x.stroke(); } } }
    if (!emissiveOnly) { x.strokeStyle = 'rgba(255,255,255,0.7)'; x.lineWidth = 3; for (const [a, b, l] of [[0.32, 0.3, 0.1], [0.4, 0.62, 0.07]]) { x.beginPath(); x.moveTo(w * a, h * b); x.lineTo(w * a + 8, h * (b - l)); x.stroke(); } } // glints
    x.restore();
  }, (t) => { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; });
}
const bladeMatCache = new Map();
function bladeMat(t, green) {
  const k = t + (green ? 'g' : ''); if (bladeMatCache.has(k)) return bladeMatCache.get(k);
  const D = SWQ[t], P = swqOutline(t), glow = D.glow ? bladeTex(`sw${t}`, P, D.c, D.eng, false, true) : null;
  const m = new THREE.MeshStandardMaterial({ map: bladeTex(`sw${t}`, P, D.c, D.eng, green, false), metalness: 0.5, roughness: 0.3, envMap: metalEnv(), envMapIntensity: 1.0 });
  if (glow) { m.emissiveMap = glow; m.emissive = new THREE.Color(0xffffff); m.emissiveIntensity = D.glow; }
  m.userData.shared = true; bladeMatCache.set(k, m); return m;
}
function orgBladeMat(t, P) { const k = 'org' + t; if (bladeMatCache.has(k)) return bladeMatCache.get(k); const D = SWQ[t], m = new THREE.MeshStandardMaterial({ map: bladeTex(`org${t}`, P, D.c, 'leaf', true, false), metalness: 0.45, roughness: 0.32, envMap: metalEnv(), envMapIntensity: 1.0 }); m.userData.shared = true; bladeMatCache.set(k, m); return m; }
const facetGem = (c, ei = 1.1) => mat(c, { std: true, flat: true, emissive: c, ei, rough: 0.1 });
function orgPts(L, W) { const w = (t) => W * (1 + Math.sin(Math.min(1, t / 0.85) * Math.PI) * 0.75) * (t > 0.85 ? 1 - (t - 0.85) * 4 : 1), c = (t) => Math.sin(t * Math.PI) * W * 0.5, P = [[-W, 0], [W, 0]];
  for (let i = 1; i <= 7; i++) { const t = i / 8, x = c(t) + w(t), y = L * t; P.push([x, y - L * 0.03]); if (i % 2) P.push([x + W * 0.55, y + L * 0.02]); }
  P.push([c(1) + W * 0.55, L + 0.16], [c(1) + W * 0.05, L + 0.04], [c(1) - W * 0.35, L + 0.2]);
  for (let i = 7; i >= 1; i--) { const t = i / 8, x = c(t) - w(t) * 0.85, y = L * t; if (i % 2 === 0) P.push([x - W * 0.5, y + L * 0.02]); P.push([x, y - L * 0.03]); } return P; }
function swordQB(t, A0, M, green, big = false) { // big = greatsword: same tier design, longer/wider blade, guard x1.4, long two-hand grip
  const G = big ? 1.4 : 1, gy0 = 0.2, A = !big ? A0 : (m, geo, p = [0, 0, 0], r, s = 1, no) => A0(m, geo, [p[0] * G, p[1] >= gy0 - 0.03 ? gy0 + (p[1] - gy0) * G : gy0 + (p[1] - gy0) * 2.1, p[2] * G], r, typeof s === 'number' ? s * G : s.map((v) => v * G), no);
  const D = SWQ[t], P = green ? orgPts(Math.max(...swqOutline(t).map((p) => p[1])) * 0.85, 0.066 + t * 0.003) : swqOutline(t), gold = mat(D.fit, { metal: true, metalness: 0.6, rough: 0.28 }), dark = mat(darken(D.fit, 0.55), { metal: true, metalness: 0.5, rough: 0.4 }), gem = D.gem ? facetGem(D.gem) : null, grip = mat(t >= 6 ? 0x2a1a24 : t === 0 ? 0x5a3a22 : 0x4a2a18);
  const S = big ? 1.5 : 1.12, SX = big ? 1.5 * 1.3 : S, by = big ? 0.26 : 0.24; // anime-oversized
  A0(green ? orgBladeMat(t, P) : bladeMat(t, false), shapeGeo(`sq${t}${green ? 'g' : ''}`, (q) => { q.moveTo(P[0][0], P[0][1]); for (const p of P.slice(1)) q.lineTo(p[0], p[1]); q.closePath(); if (D.hole) { const hp = new THREE.Path(); hp.absarc(D.hole[0], D.hole[1], D.hole[2], 0, Math.PI * 2, true); q.holes.push(hp); } }, 0.026, 0.012, 3), [0, by, 0], [0, 0, 0], [SX, S, 1]);
  const gy = 0.2, L = Math.max(...P.map((p) => p[1])) * S;
  // guard (each tier its own construction; green/unique: the shared vine guard)
  if (green) vineGuard(A, M.OM, gy, 1.1, 0.2 + t * 0.012);
  else if (t === 0) A(dark, C.box(0.26, 0.05, 0.07), [0, gy, 0]);
  else if (t === 1) { A(gold, C.box(0.3, 0.045, 0.06), [0, gy, 0]); for (const k of [-1, 1]) A(gold, C.sph(0.035, 10, 8), [k * 0.16, gy, 0]); }
  else if (t === 2) { A(gold, shapeGeo('sqg2', (q) => { q.moveTo(-0.24, 0.06); q.quadraticCurveTo(-0.14, -0.04, 0, -0.03); q.quadraticCurveTo(0.14, -0.04, 0.24, 0.06); q.quadraticCurveTo(0.27, 0.11, 0.22, 0.1); q.quadraticCurveTo(0.12, 0.03, 0, 0.04); q.quadraticCurveTo(-0.12, 0.03, -0.22, 0.1); q.quadraticCurveTo(-0.27, 0.11, -0.24, 0.06); }, 0.07, 0.016, 8), [0, gy - 0.01, 0]); A(gold, C.tor(0.05, 0.012, 5, 14), [0, gy + 0.01, 0]); }
  else if (t === 3) { A(gold, C.cyl(0.11, 0.11, 0.05, 6), [0, gy, 0], [Math.PI / 2, 0, Math.PI / 6]); A(dark, C.cyl(0.08, 0.08, 0.06, 6), [0, gy, 0], [Math.PI / 2, 0, Math.PI / 6]); for (const k of [-1, 1]) A(gold, C.cone(0.03, 0.18, 4), [k * 0.16, gy + 0.05, 0], [0, 0, -k * 0.6], [1, 1, 0.5]); }
  else if (t === 4) { for (const k of [-1, 1]) A(gold, wingGeo('sqw4', 0.62), [k * 0.05, gy - 0.02, 0], [0, k > 0 ? 0 : Math.PI, -0.1]); A(gold, C.rbox(0.14, 0.06, 0.08, 0.02), [0, gy, 0]); }
  else if (t === 5) { A(gold, C.rbox(0.2, 0.05, 0.07, 0.015), [0, gy, 0]); for (const k of [-1, 1]) { const Q = [[k * 0.08, gy], [k * 0.18, gy + 0.08], [k * 0.14, gy + 0.11], [k * 0.27, gy + 0.3]]; for (let i = 0; i < 3; i++) segXY(A, gold, Q[i], Q[i + 1], 0.026); } }
  else if (t === 6) { A(gold, C.rbox(0.18, 0.05, 0.08, 0.02), [0, gy, 0]); for (const k of [-1, 1]) A(gold, strandGeo([[0, 0, 0], [k * 0.12, -0.02, 0], [k * 0.2, -0.11, 0], [k * 0.15, -0.2, 0], [k * 0.08, -0.15, 0]], 0.036, 0.008, 1, 6, 12), [k * 0.08, gy, 0]); }
  else if (t === 7) { A(gold, star4Geo(), [0, gy + 0.01, 0.01], [0, 0, 0], 1.6); A(gold, crescentGeo('sqc7', 0.24, 0.19, 0.06, 2.6), [0, gy + 0.08, -0.01], [0, 0, -Math.PI / 2]); A(facetGem(0xb08aff, 1.4), C.oct(0.05), [0, by + 0.36, 0], [0, 0.5, 0], [0.8, 2.6, 0.8]); }
  else if (t === 8) { A(gold, C.cyl(0.1, 0.1, 0.06, 18), [0, gy + 0.02, 0], [Math.PI / 2, 0, 0]); for (let i = 0; i < 7; i++) { const a = (i - 3) * 0.36; A(i % 2 ? mat(0xd8202a, { metal: true, metalness: 0.4, rough: 0.35 }) : gold, wflameGeo(), [Math.sin(a) * 0.08, gy + 0.02, -0.05 - (i % 2) * 0.012], [0, 0, -a * 1.6], [2.6, 1.9 - Math.abs(i - 3) * 0.25, 1.2]); } }
  if (gem) A(gem, C.ico(t >= 6 ? 0.045 : 0.035, 0), [0, gy + 0.02, 0.05], [0, 0, 0], [1, 1.25, 0.6]);
  // grip + wraps + pommel
  A(grip, C.cyl(0.034, 0.038, 0.24, 8), [0, 0.07, 0]); for (let i = 0; i < 4; i++) A(t >= 2 ? gold : dark, C.tor(0.037, 0.008, 4, 10), [0, -0.03 + i * 0.065, 0], [Math.PI / 2, 0, 0]);
  if (t <= 1) A(dark, C.sph(0.05, 10, 8), [0, -0.08, 0]);
  else if (t === 2) { A(gold, C.sph(0.055, 12, 10), [0, -0.08, 0]); A(gem, C.ico(0.03, 0), [0, -0.08, 0.04]); }
  else if (t === 3) A(gold, C.oct(0.07), [0, -0.1, 0], [0, 0, 0], [1, 1.3, 0.7]);
  else if (t === 4) { A(gold, wflameGeo(), [0, -0.05, 0], [0, 0, Math.PI], [1.6, 0.9, 1]); A(gem, C.ico(0.03, 0), [0, -0.08, 0.03]); }
  else if (t === 5) A(gem, C.ico(0.05, 0), [0, -0.09, 0]);
  else if (t === 6) A(gold, C.cone(0.04, 0.14, 6), [0, -0.12, 0], [Math.PI, 0, 0]);
  else if (t === 7) A(gold, star4Geo(), [0, -0.1, 0], [0, 0, 0], 0.8);
  else if (t === 8) { A(gold, C.cyl(0.06, 0.06, 0.03, 14), [0, -0.09, 0], [Math.PI / 2, 0, 0]); A(gem, C.ico(0.035, 0), [0, -0.09, 0.025]); }
  // detail layer: crossing grip straps, guard studs, prong setting on the guard gem, filigree curls under the guard
  for (let i = 0; i < 3; i++) for (const k2 of [-1, 1]) A(mat(0x1e120c), C.box(0.01, 0.075, 0.008), [0, 0.0 + i * 0.065, 0.036], [0, 0, k2 * 0.6], 1, true);
  if (t >= 2) for (const k2 of [-1, 1]) for (let i = 0; i < 2; i++) A(dark, C.ico(0.012, 0), [k2 * (0.05 + i * 0.045), gy + 0.01, 0.04], [0, 0, 0], 1, true);
  if (gem) for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; A(gold, C.cone(0.009, 0.025, 4), [Math.cos(a) * 0.04, gy + 0.02 + Math.sin(a) * 0.045, 0.06], [0, 0, a - Math.PI / 2], [1, 1, 0.6], true); }
  if (t >= 4) for (const k2 of [-1, 1]) A(gold, strandGeo([[0, 0, 0], [k2 * 0.04, -0.015, 0], [k2 * 0.06, -0.05, 0], [k2 * 0.035, -0.07, 0], [k2 * 0.02, -0.05, 0]], 0.01, 0.004, 1, 4, 8), [0, gy - 0.03, 0.04], [0, 0, 0], 1, 'thin');
  if (big) { A0(M.grip2 || mat(t >= 6 ? 0x2a1a24 : 0x4a2a18), C.cyl(0.04, 0.044, 0.42, 8), [0, -0.1, 0]); for (let i = 0; i < 5; i++) A0(t >= 2 ? gold : dark, C.tor(0.043, 0.008, 4, 10), [0, -0.28 + i * 0.09, 0], [Math.PI / 2, 0, 0]); }
  return { y0: by + 0.06, len: L - 0.06, r: 0.1, outline: P, scale: S, sx: SX, by };
}
// ================= QUALITY BAR · GREATAXE (owner refs 2026-12-18: long slim haft, big layered ornate head, painted panels) =================
// HAFT_LEN: one constant per weapon type (anim-dev's two-handed ready hold reads the same numbers). The grip stays at y = 0.
export const HAFT_LEN = { greataxe: 2.05 };
const AX_BOT = -0.55; // haft bottom (pommel); top = AX_BOT + HAFT_LEN.greataxe; the head sits just below the top
// painted plate: gradient from the haft side (dark) to the cutting edge (bright), bevel shade + bright rim, inset kind painting
function axPanelTex(key, P, pal, kind, emOnly) {
  return paint(`axp${key}${emOnly ? 'E' : ''}`, 128, 128, (x, w, h) => {
    const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const M = ([px, py]) => [(px - x0) / (x1 - x0) * w, h - (py - y0) / (y1 - y0) * h];
    const path = () => { x.beginPath(); P.forEach((p, i) => { const [a, b] = M(p); i ? x.lineTo(a, b) : x.moveTo(a, b); }); x.closePath(); };
    x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
    if (!emOnly) {
      const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, pal[0]); g.addColorStop(0.6, pal[1]); g.addColorStop(1, pal[2]); x.fillStyle = g; x.fillRect(0, 0, w, h);
      const v = x.createLinearGradient(0, 0, 0, h); v.addColorStop(0, 'rgba(255,255,255,0.18)'); v.addColorStop(0.5, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.25)'); x.fillStyle = v; x.fillRect(0, 0, w, h);
    }
    x.save(); path(); x.clip(); const r = rng(key.length * 7 + 3), A = pal[3];
    if (kind === 'rust' && !emOnly) for (let i = 0; i < 30; i++) { x.fillStyle = `rgba(${130 + r() * 50 | 0},${60 + r() * 30 | 0},30,${0.2 + r() * 0.35})`; x.beginPath(); x.ellipse(r() * w, r() * h, 3 + r() * 9, 2 + r() * 6, r() * 3, 0, 7); x.fill(); }
    if (kind === 'engr' && !emOnly) { x.strokeStyle = 'rgba(40,30,20,0.55)'; x.lineWidth = 2; for (let i = 0; i < 3; i++) { x.beginPath(); x.arc(w * 0.1, h / 2, w * (0.35 + i * 0.16), -0.9, 0.9); x.stroke(); } }
    if (kind === 'runes') { x.strokeStyle = A; x.lineWidth = 3; for (let i = 0; i < 4; i++) { const cx = w * (0.35 + i * 0.13), cy = h * (0.3 + (i % 2) * 0.35); x.beginPath(); x.moveTo(cx - 7, cy + 8); x.lineTo(cx, cy - 9); x.lineTo(cx + 7, cy + 8); x.moveTo(cx - 5, cy + 1); x.lineTo(cx + 5, cy + 1); x.stroke(); } }
    if (kind === 'lava') { x.fillStyle = emOnly ? '#000' : '#1c1416'; x.fillRect(0, 0, w, h); x.strokeStyle = A; x.shadowColor = A; x.shadowBlur = emOnly ? 6 : 2; for (let i = 0; i < 26; i++) { const px = r() * w, py = r() * h; x.lineWidth = 1.5 + r() * 2.5; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 3; k++) x.lineTo(px + (r() - 0.5) * 40, py + (r() - 0.5) * 40); x.stroke(); } x.shadowBlur = 0; }
    if (kind === 'glass') { if (!emOnly) { const g = x.createLinearGradient(0, h, w, 0); g.addColorStop(0, pal[0]); g.addColorStop(0.5, pal[1]); g.addColorStop(1, '#ffffff'); x.fillStyle = g; x.fillRect(0, 0, w, h); } x.strokeStyle = emOnly ? A : 'rgba(255,255,255,0.85)'; for (let i = 0; i < 7; i++) { x.lineWidth = 2 + r() * 5; const a = w * (0.1 + r() * 0.8); x.beginPath(); x.moveTo(a, h); x.lineTo(a + w * 0.35, 0); x.stroke(); } x.fillStyle = emOnly ? A : 'rgba(255,255,255,0.5)'; for (let i = 0; i < 10; i++) { x.beginPath(); x.arc(r() * w, r() * h, 1 + r() * 2, 0, 7); x.fill(); } }
    if (kind === 'coral') { x.strokeStyle = A; x.lineWidth = 3; for (let i = 0; i < 4; i++) { const cy = h * (0.2 + i * 0.2); x.beginPath(); x.arc(w * 0.45, cy, 10, Math.PI, 0); x.arc(w * 0.45 + 10, cy - 1, 4, 0, Math.PI, true); x.stroke(); } }
    if (kind === 'filigree') { x.strokeStyle = emOnly ? A : '#8a5a1a'; x.lineWidth = 2.5; for (let i = 0; i < 4; i++) { const cy = h * (0.2 + i * 0.2); for (const k of [-1, 1]) { x.beginPath(); x.moveTo(w * 0.3, cy); x.bezierCurveTo(w * 0.45, cy + k * 12, w * 0.62, cy + k * 2, w * 0.6, cy - k * 10); x.stroke(); } } }
    if (kind === 'leaf') { x.strokeStyle = 'rgba(20,80,40,0.75)'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(0, h / 2); x.quadraticCurveTo(w * 0.5, h * 0.45, w, h * 0.5); x.stroke(); for (let i = 1; i < 6; i++) for (const k of [-1, 1]) { x.beginPath(); x.moveTo(w * i / 6, h / 2); x.quadraticCurveTo(w * (i / 6 + 0.06), h / 2 + k * h * 0.15, w * (i / 6 + 0.14), h / 2 + k * h * 0.4); x.stroke(); } }
    if (!emOnly) {
      { const cx0 = w / 2, cy0 = h / 2; x.save(); x.translate(cx0, cy0); x.scale(0.8, 0.86); x.translate(-cx0, -cy0); path(); x.restore(); x.strokeStyle = 'rgba(10,8,12,0.55)'; x.lineWidth = 2.5; x.stroke(); x.save(); x.translate(cx0 + 1.5, cy0 + 1.5); x.scale(0.8, 0.86); x.translate(-cx0, -cy0); path(); x.restore(); x.strokeStyle = 'rgba(255,255,255,0.35)'; x.lineWidth = 1.2; x.stroke(); } // engraved inner groove
      if (kind === 'rust' || kind === 'plain') { x.fillStyle = 'rgba(20,14,10,0.7)'; const rr = rng(13); P.forEach((p, i) => { if (i % 3 || rr() < 0.4) return; const [a, b] = M(p); x.beginPath(); x.moveTo(a, b); x.lineTo(a - 6, b + 3); x.lineTo(a - 3, b - 4); x.fill(); }); } // edge nicks
      x.lineJoin = 'round'; path(); x.strokeStyle = 'rgba(8,6,10,0.7)'; x.lineWidth = 20; x.stroke(); path(); x.strokeStyle = pal[2]; x.lineWidth = 7; x.stroke(); path(); x.strokeStyle = '#ffffff'; x.lineWidth = 2.5; x.stroke();
      x.strokeStyle = 'rgba(255,255,255,0.9)'; x.lineCap = 'round'; for (const [a, b, l, lw] of [[0.5, 0.3, 0.16, 6], [0.62, 0.62, 0.1, 4], [0.36, 0.5, 0.06, 3]]) { x.lineWidth = lw; x.beginPath(); x.moveTo(w * a, h * b); x.lineTo(w * (a + l), h * (b - l * 0.8)); x.stroke(); }
      const rg = x.createRadialGradient(w * 0.55, h * 0.35, 2, w * 0.55, h * 0.35, w * 0.45); rg.addColorStop(0, 'rgba(255,255,255,0.28)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = rg; x.fillRect(0, 0, w, h); }
    x.restore();
  }, (t) => { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; });
}
const axMatC = new Map();
function axPanelMat(key, P, pal, kind, glow = 0, metal = 0.5) {
  if (axMatC.has(key)) return axMatC.get(key);
  const m = new THREE.MeshStandardMaterial({ map: axPanelTex(key, P, pal, kind, false), metalness: metal, roughness: kind === 'glass' ? 0.12 : 0.3, envMap: metalEnv(), envMapIntensity: 1.0 });
  if (glow) { m.emissiveMap = axPanelTex(key, P, pal, kind, true); m.emissive = new THREE.Color(0xffffff); m.emissiveIntensity = glow; }
  m.userData.shared = true; axMatC.set(key, m); return m;
}
const ptsGeo = (key, P, depth, bev = 0.012) => shapeGeo(key, (q) => { q.moveTo(P[0][0], P[0][1]); for (const p of P.slice(1)) q.lineTo(p[0], p[1]); q.closePath(); }, depth, bev, 3);
const scaleAbout = (P, s, dx = 0, dy = 0) => { const cx = P.reduce((a, p) => a + p[0], 0) / P.length, cy = P.reduce((a, p) => a + p[1], 0) / P.length; return P.map(([x, y]) => [cx + (x - cx) * s + dx, cy + (y - cy) * s + dy]); };
const sunBit = () => { const P = [[0.03, 0.14]]; for (let i = 0; i <= 12; i++) { const a = 1.25 - i * 2.5 / 12, R = i % 2 ? 0.48 : 0.6; P.push([0.06 + Math.cos(a) * R, Math.sin(a) * R]); } P.push([0.03, -0.14], [0.2, -0.16], [0.26, 0], [0.2, 0.16]); return P; };
const leafBitPts = (bw) => [[0, 0.09], [bw * 0.45, 0.32], [bw * 1.0, 0.3], [bw * 1.08, 0.22], [bw * 1.42, 0.02], [bw * 1.1, -0.02], [bw * 1.2, -0.12], [bw * 1.0, -0.2], [bw * 1.02, -0.3], [bw * 0.45, -0.34], [0, -0.09]];
// per tier: bit outline, double bit, back piece, palette [inner, mid, edge, accent], trim, haft, gem, inset kind, inset glow, top
const AXQ = [
  { P: [[0.03, 0.1], [0.2, 0.12], [0.3, 0.2], [0.34, 0.0], [0.3, -0.22], [0.2, -0.14], [0.03, -0.08]], back: 'poll', pal: ['#4e423a', '#7a6a5a', '#b8a890', '#5a3a22'], trim: 0x5a5048, haft: 0x6a4a2a, gem: null, kind: 'rust', top: 'none' },
  { P: [[0.03, 0.08], [0.18, 0.12], [0.3, 0.26], [0.36, 0.0], [0.3, -0.26], [0.18, -0.12], [0.03, -0.08]], dbl: true, back: null, pal: ['#4a5058', '#a8aeb6', '#eef2f6', '#40444c'], trim: 0x6a6a72, haft: 0x5a3a22, gem: null, kind: 'plain', top: 'spike' },
  { P: [[0.03, 0.1], [0.16, 0.16], [0.3, 0.36], [0.42, 0.2], [0.45, 0.0], [0.42, -0.2], [0.3, -0.36], [0.16, -0.16], [0.03, -0.1]], back: 'spike', pal: ['#5a626c', '#d0d6de', '#ffffff', '#3a3028'], trim: 0xc8a050, haft: 0x4a2a1a, gem: 0xffa030, kind: 'engr', top: 'spike', inset: 0.55 },
  { P: [[0.03, 0.12], [0.22, 0.18], [0.34, 0.38], [0.4, 0.26], [0.48, 0.1], [0.42, 0.0], [0.48, -0.12], [0.38, -0.3], [0.26, -0.42], [0.2, -0.2], [0.03, -0.1]], back: 'hook', pal: ['#26272e', '#5a5c6a', '#c8c8dc', '#b07aff'], trim: 0x9a9aa8, haft: 0x2a2a30, gem: 0xa060ff, kind: 'runes', glow: 1.2, top: 'spike', inset: 0.6 },
  { P: [[0.03, 0.1], [0.2, 0.16], [0.3, 0.34], [0.34, 0.22], [0.44, 0.28], [0.42, 0.12], [0.52, 0.06], [0.44, -0.04], [0.5, -0.16], [0.4, -0.18], [0.38, -0.34], [0.28, -0.22], [0.2, -0.16], [0.03, -0.1]], dbl: true, back: null, pal: ['#4a1a10', '#b86a3a', '#ffd8a0', '#ff6a1a'], trim: 0xffc83a, haft: 0x2a1a14, gem: 0xff4a1a, kind: 'lava', glow: 1.6, top: 'flame', inset: 0.6 },
  { P: [[0.03, 0.12], [0.2, 0.22], [0.36, 0.46], [0.44, 0.3], [0.4, 0.22], [0.52, 0.12], [0.46, 0.04], [0.56, -0.08], [0.46, -0.16], [0.5, -0.3], [0.34, -0.34], [0.2, -0.18], [0.03, -0.1]], back: 'prong', pal: ['#5a626c', '#d8dee4', '#ffffff', '#e8f6ff'], trim: 0xe6e8ec, haft: 0x3a3a44, gem: 0xe8f4ff, kind: 'glass', glow: 0.8, top: 'bolt', inset: 0.55, glassPal: ['#8a96a4', '#e8eef4', '#ffffff', '#ffffff'] },
  { P: [[0.03, 0.12], [0.24, 0.2], [0.42, 0.36], [0.54, 0.18], [0.56, -0.06], [0.48, -0.3], [0.34, -0.46], [0.2, -0.4], [0.3, -0.34], [0.36, -0.22], [0.26, -0.14], [0.03, -0.1]], back: 'barb', pal: ['#2e3038', '#70747e', '#dce0e8', '#ff6a9a'], trim: 0xb08a50, haft: 0x2a1a24, gem: 0xff6a9a, kind: 'coral', glow: 1.3, top: 'spike', inset: 0.55, tassel: 0xb08a50 },
  { P: [[0.03, 0.1], [0.2, 0.2], [0.34, 0.44], [0.46, 0.36], [0.5, 0.16], [0.48, -0.06], [0.4, -0.3], [0.28, -0.4], [0.22, -0.2], [0.03, -0.1]], dbl: true, back: null, pal: ['#6a668a', '#dcd8f4', '#ffffff', '#c8a8ff'], trim: 0xffd25a, haft: 0x2a2440, gem: 0xb08aff, kind: 'glass', glow: 1.0, top: 'star', inset: 0.6, glassPal: ['#6a5aa8', '#c8b8ff', '#ffffff', '#c8a8ff'], tassel: 0xffd25a },
  { P: sunBit(), back: 'crescent', pal: ['#8a5a2a', '#f4d8a0', '#fff8e8', '#ffd27a'], trim: 0xffb828, haft: 0x5a1a14, gem: 0xd8202a, kind: 'filigree', glow: 0.7, top: 'flame', inset: 0.5, tassel: 0xd8202a },
];
function axeQB(t, A, M, mode, X) { // mode: 'white' | 'green' | 'unique' | 'blue' | 'raid' | 'colo'
  let D = AXQ[t];
  if (mode === 'green' || mode === 'unique') D = { ...D, P: leafBitPts(0.34 + t * 0.012), dbl: true, back: null, kind: 'leaf', glow: 0, pal: mode === 'green' ? ['#1e4a2a', '#6aa878', '#e8fff0', '#3ad87a'] : D.pal, top: 'leaf', inset: 0, tassel: mode === 'green' ? 0x3ad87a : D.tassel };
  if (mode === 'blue') D = { bs: 0.85 + Math.max(0, t - 3) * 0.05, P: [[0.03, 0.12], [0.18, 0.24], [0.34, 0.5], [0.5, 0.36], [0.6, 0.12], [0.62, -0.08], [0.54, -0.3], [0.38, -0.48], [0.24, -0.28], [0.03, -0.1]], dbl: false, back: 'crescent', pal: ['#8a9ab0', '#e8f0f8', '#ffffff', '#8ad8ff'], trim: 0xe8eef8, haft: 0x1a2a5a, gem: 0x5ab4ff, kind: 'glass', glow: 1.2, top: 'crystal', inset: 0.72, glassPal: ['#1a5ad8', '#5ab4ff', '#dff4ff', '#8ad8ff'], tassel: 0x8ad8ff };
  if (mode === 'raid') D = { P: [[0.03, 0.14], [0.18, 0.3], [0.3, 0.52], [0.36, 0.36], [0.5, 0.46], [0.5, 0.26], [0.66, 0.24], [0.58, 0.06], [0.7, -0.06], [0.56, -0.16], [0.62, -0.34], [0.44, -0.32], [0.4, -0.52], [0.28, -0.34], [0.18, -0.22], [0.03, -0.12]], dbl: false, back: 'fang', pal: ['#140c0e', '#3a2224', '#ff9a4a', '#ff5a1a'], trim: 0xffc83a, haft: 0x1a1012, gem: 0xff7a1a, kind: 'lava', glow: 2.0, top: 'horns', inset: 0.78 };
  if (mode === 'colo') D = { P: [[0.03, 0.14], [0.22, 0.3], [0.4, 0.5], [0.56, 0.42], [0.66, 0.2], [0.68, -0.04], [0.62, -0.28], [0.48, -0.46], [0.3, -0.48], [0.22, -0.26], [0.03, -0.12]], dbl: false, back: 'trident', pal: ['#b8ac98', '#f4efe4', '#ffffff', '#2ad8c8'], trim: 0xffc83a, haft: 0x8a5a2a, gem: 0x9afcec, kind: 'glass', glow: 1.3, top: 'trident', inset: 0.62, glassPal: ['#1a8a9a', '#6ae8e0', '#e8fffc', '#7af0e0'], tassel: 0xffc83a };
  const HL = HAFT_LEN.greataxe, top = AX_BOT + HL, hy = top - 0.24; // head centre
  const trim = mat(D.trim, { metal: true, metalness: 0.65, rough: 0.25 }), trimD = mat(darken(D.trim, 0.6), { metal: true, metalness: 0.55, rough: 0.35 }), haftM = mat(D.haft, { std: true, rough: 0.6 });
  const cab = (p, c, r = 0.04) => { A(mat(c, { std: true, emissive: c, ei: 0.9, rough: 0.1 }), C.sph(r, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [p[0], p[1], p[2]], [Math.PI / 2, 0, 0], [1, 0.6, 1]); A(mat(0xffffff, { emissive: 0xffffff, ei: 1 }), C.sph(r * 0.28, 6, 4), [p[0] - r * 0.35, p[1] + r * 0.35, p[2] + r * 0.45], [0, 0, 0], 1, true); A(trimD, C.tor(r * 1.08, r * 0.22, 4, 14), [p[0], p[1], p[2] - 0.004], [0, 0, 0], 1, true); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; A(trim, C.cone(r * 0.22, r * 0.6, 4), [p[0] + Math.cos(a) * r * 0.95, p[1] + Math.sin(a) * r * 0.95, p[2] + r * 0.25], [0, 0, a - Math.PI / 2], [1, 1, 0.6], true); } }; // prong setting
  // haft: slim, collars, pommel cap + spike, a grip wrap at the origin, a second-hand ring higher up
  A(haftM, strandGeo([[0, AX_BOT, 0], [0.006, AX_BOT + HL * 0.5, 0], [0, top - 0.06, 0]], 0.03, 0.026, 1, 8, 4));
  A(mat(mode === 'green' ? 0x2a6a3a : 0x3a2418), C.cyl(0.036, 0.036, 0.32, 8), [0, 0.06, 0]); for (let i = 0; i < 3; i++) A(trimD, C.tor(0.037, 0.007, 4, 8), [0, -0.06 + i * 0.12, 0], [Math.PI / 2, 0, 0]);
  for (const y of [0.4, hy - 0.3]) { A(trim, C.cyl(0.045, 0.045, 0.05, 8), [0, y, 0]); A(trimD, C.cyl(0.05, 0.05, 0.016, 8), [0, y + 0.03, 0]); A(trimD, C.cyl(0.05, 0.05, 0.016, 8), [0, y - 0.03, 0]); }
  A(trim, C.cyl(0.05, 0.035, 0.08, 10), [0, AX_BOT - 0.02, 0]); A(trim, C.cone(0.035, 0.14, 6), [0, AX_BOT - 0.12, 0], [Math.PI, 0, 0]); if (D.gem) cab([0, 0.4, 0.045], D.gem, 0.022);
  // head: socket collar
  A(trim, C.cyl(0.06, 0.055, 0.42, 8), [0, hy, 0]); for (const y of [hy - 0.2, hy + 0.2]) A(trimD, C.cyl(0.07, 0.07, 0.04, 8), [0, y, 0]);
  // layered bit(s): trim rim plate behind, painted core plate, inset panel, rivets, cabochon
  // tier growth for the green/unique leaf family and the blue family (more plates, extra crescent, finial, colour shift)
  if (mode === 'green' && t >= 7) D = { ...D, pal: ['#123a20', '#4a9a5c', '#fff6c8', '#3ad87a'], trim: 0xffd25a };
  if (mode === 'blue' && t >= 7) D = { ...D, glassPal: t >= 8 ? ['#3a5ad8', '#bfe0ff', '#fffbe8', '#fff0c0'] : ['#4a3ab8', '#a89aff', '#f0ecff', '#c8b8ff'], trim: t >= 8 ? 0xfff0c8 : D.trim };
  // layered bit(s), back to front: dark outer trim, gold trim rim, bright steel edge band, painted core plate, raised inset panel, socket strap, rivets, cabochon
  const P = D.bs ? D.P.map(([x, y]) => [x * D.bs, y * D.bs]) : D.P, rimP = scaleAbout(P, 1.08, 0.012, 0), rim2P = scaleAbout(P, 1.15, 0.02, 0), coreP = scaleAbout(P, 0.86, -0.012, 0);
  const coreMat = axPanelMat(`${mode}${t}${D.bs || ''}c2`, coreP, D.pal, D.kind === 'lava' && mode !== 'raid' ? 'plain' : D.inset ? (D.kind === 'rust' ? 'rust' : 'plain') : D.kind, D.inset ? 0 : D.glow || 0, mode === 'colo' ? 0.2 : 0.55);
  const edgeM = mat(mode === 'raid' ? 0x4a3a3a : lighten(new THREE.Color(D.pal[2]).getHex(), 0.2), { metal: true, metalness: 0.75, rough: 0.12 });
  const sunDisc = t === 8 && mode === 'white', inP = !D.inset ? null : sunDisc ? Array.from({ length: 14 }, (_, i) => [0.3 + Math.cos(i / 14 * Math.PI * 2) * 0.15, Math.sin(i / 14 * Math.PI * 2) * 0.15]) : scaleAbout(coreP, D.inset / 0.86, 0.03, 0);
  const inMat = inP ? axPanelMat(`${mode}${D.bs ? t : ''}${t}i2`, inP, D.glassPal || D.pal, D.kind, D.glow || 0, D.kind === 'glass' ? 0.1 : 0.4) : null;
  const sides = D.dbl ? [1, -1] : [1], key = `${mode}${t}${D.bs || ''}`;
  const extra = []; // additional plates for tier growth: [outline, offset y, rot z, scale]
  if ((mode === 'green' || mode === 'unique') && t >= 5) extra.push([P, 0.3, 0.55, 0.5]);
  if (mode === 'blue' && t >= 5) extra.push([P, 0.0, 0.0, 1.28]);
  for (const s of sides) { const R = [0, s > 0 ? 0 : Math.PI, 0], k = s > 0 ? 1 : 0.86;
    if (s > 0 || !D.dbl) A(trimD, ptsGeo(`axr2${key}`, rim2P, 0.022, 0.004), [0, hy, 0], R, [k, k, 1]); // the back bit of a double axe skips the outer trim (budget) A(trim, ptsGeo(`axr${key}`, rimP, 0.032, 0.01), [0, hy, 0], R, [k, k, 1]);
    if (s > 0) A(edgeM, ptsGeo(`axe${key}`, P, 0.046, 0.005), [0, hy, 0], R, [k, k, 1]); A(coreMat, ptsGeo(`axc2${key}`, coreP, 0.058, 0.012), [0, hy, 0], R, [k, k, 1]);
    if (inP) A(inMat, ptsGeo(`axi2${key}`, inP, 0.09, 0.004), [0, hy, 0], R, [k, k, 1]); // inset panel proud of the plate on both faces
    if (mode !== 'green' && mode !== 'unique') rimP.forEach((p, i) => { if (i % 3 || p[0] < 0.12) return; for (const z of [0.031, -0.031]) A(trimD, C.ico(0.011, 0), [s * p[0] * k * 0.985, hy + p[1] * k * 0.985, z], [0, 0, 0], 1, true); }); // stud rows on the trim
    A(trim, C.box(0.05, 0.34 * k, 0.09), [s * 0.075, hy, 0]); for (const yy of [0.12, 0, -0.12]) A(trimD, C.ico(0.016, 0), [s * 0.075, hy + yy * k, 0.048], [0, 0, 0], 1, true); // socket strap with rivets
    for (const [EP, oy, rz, sc] of extra) { const sk = sc * k, kk = `axx${key}${sc}`; if (mode === 'blue') A(mat(D.glassPal[1], { std: true, emissive: D.glassPal[3], ei: 0.6, opacity: 0.55 }), ptsGeo(kk, scaleAbout(EP, 1, 0.06, 0), 0.02, 0.004), [0, hy + oy, -0.03], [0, R[1], rz], [sk, sk, 1]); else { A(coreMat, ptsGeo(`axc2${key}`, coreP, 0.058, 0.012), [0, hy + oy, -0.02], [0, R[1], s * rz], [sk, sk, 1]); } }
    const cx = P.reduce((a, p) => a + p[0], 0) / P.length; if (D.gem) cab([s * cx * k * 0.75, hy + 0.0, 0.04], D.gem, mode === 'raid' || mode === 'colo' ? 0.05 : 0.038);
    for (const yy of [0.08, -0.08]) A(trimD, C.ico(0.014, 0), [s * 0.08, hy + yy, 0.034], [0, 0, 0], 1, true); }
  // socket filigree curls + small fins, crossing straps on the grip
  for (const sy of (mode === 'green' || mode === 'unique' ? [1] : [1, -1])) for (const sx of [1, -1]) A(trim, strandGeo([[0, 0, 0], [sx * 0.05, sy * 0.02, 0], [sx * 0.07, sy * 0.07, 0], [sx * 0.04, sy * 0.09, 0], [sx * 0.025, sy * 0.06, 0]], 0.011, 0.004, 1, 4, 8), [0, hy + sy * 0.22, 0.05], [0, 0, 0], 1, 'thin');
  if (mode !== 'green' && mode !== 'unique') for (const sx of [1, -1]) A(trim, C.cone(0.02, 0.1, 4), [sx * 0.07, hy - 0.26, 0], [0, 0, -sx * 2.4], [1, 1, 0.5]);
  for (let i = 0; i < (mode === 'unique' ? 2 : 3); i++) for (const k2 of [-1, 1]) A(mat(0x2a1810), C.box(0.012, 0.11, 0.01), [0, -0.04 + i * 0.09, 0.037], [0, 0, k2 * 0.6], 1, true);
  if (D.glow && (D.kind === 'lava' || D.kind === 'glass') && X) { const n = 8, geo = new THREE.BufferGeometry(), arr = new Float32Array(n * 3), cx2 = P.reduce((a, p) => a + p[0], 0) / P.length; for (let i = 0; i < n; i++) arr.set([cx2 + (Math.sin(i * 2.3) * 0.12), hy + Math.cos(i * 1.7) * 0.16, (i % 2 ? 1 : -1) * 0.05], i * 3); geo.setAttribute('position', new THREE.BufferAttribute(arr, 3)); X.pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: new THREE.Color(D.pal[3]), map: sparkleSprite(), size: 0.07, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); } // inner light sparkles
  // back piece
  const bk = D.back;
  if (bk === 'poll') A(trimD, C.box(0.12, 0.12, 0.08), [-0.08, hy, 0]);
  else if (bk === 'spike' || bk === 'prong') { A(trim, C.cone(0.04, bk === 'prong' ? 0.34 : 0.24, 4), [-0.16, hy, 0], [0, 0, Math.PI / 2], [1, 1, 0.5]); if (bk === 'prong') for (const k of [-1, 1]) A(trim, C.cone(0.025, 0.16, 4), [-0.12, hy + k * 0.09, 0], [0, 0, Math.PI / 2 + k * 0.5], [1, 1, 0.5]); }
  else if (bk === 'hook' || bk === 'barb' || bk === 'fang') { A(bk === 'fang' ? mat(0xf4ecd8) : trim, strandGeo([[0, 0, 0], [-0.16, 0.04, 0], [-0.28, -0.06, 0], [-0.26, -0.2, 0]], 0.045, 0.008, 0.6, 5, 8), [-0.05, hy + 0.04, 0]); if (bk === 'barb') for (let i = 0; i < 3; i++) A(trim, C.cone(0.016, 0.07, 4), [-0.14 - i * 0.05, hy + 0.08 - i * 0.04, 0], [0, 0, 0.6], [1, 1, 0.5]); }
  else if (bk === 'crescent') A(trim, crescentGeo(`axbc${mode}`, 0.22, 0.16, 0.06, 2.4), [-0.08, hy, 0], [0, Math.PI, 0]);
  else if (bk === 'trident') { A(trim, C.box(0.16, 0.035, 0.035), [-0.1, hy, 0]); for (const k of [-1, 0, 1]) A(trim, C.cone(0.022, k ? 0.12 : 0.17, 5), [-0.24, hy + k * 0.06, 0], [0, 0, Math.PI / 2 + k * 0.25]); }
  // top piece
  const ty = top + 0.02;
  if (D.top === 'spike') A(trim, C.cone(0.04, 0.24, 6), [0, ty + 0.1, 0]);
  else if (D.top === 'flame') { for (let i = -1; i <= 1; i++) A(i ? trim : mat(D.gem || 0xff5a1a, { metal: true, metalness: 0.4, rough: 0.3 }), wflameGeo(), [i * 0.04, ty - 0.02, 0], [0, 0, -i * 0.5], [1.6, 1.5 - Math.abs(i) * 0.4, 1.4]); }
  else if (D.top === 'bolt') A(trim, wboltGeo(), [-0.04, ty - 0.04, 0], [0, 0, 0.1], [1.3, 1.6, 1.4]);
  else if (D.top === 'star') { A(trim, star4Geo(), [0, ty + 0.1, 0], [0, 0, 0], 1.3); }
  else if (D.top === 'leaf') for (const k of [-1, 0, 1]) A(mode === 'green' ? mat(0x3ad87a) : trim, wleafGeo(), [k * 0.03, ty - 0.02, 0], [0, 0, -k * 0.5], 1.3);
  else if (D.top === 'crystal') A(mat(0xdff4ff, { std: true, flat: true, emissive: 0x5ab4ff, ei: 1.2 }), C.oct(0.07), [0, ty + 0.12, 0], [0, 0.4, 0], [0.8, 2.6, 0.8]);
  else if (D.top === 'horns') { wyrmHead(A, trim, mat(0x3a2a22, { metal: true, rough: 0.5 }), mat(0xffd040, { emissive: 0xffa020, ei: 2 }), [0, ty + 0.02, 0.03], 1.3, [-1.3, 0, 0], true); }
  else if (D.top === 'trident') { for (const k of [-1, 0, 1]) A(trim, C.cone(0.024, k ? 0.16 : 0.22, 5), [k * 0.05, ty + 0.1 + (k ? 0 : 0.03), 0]); A(trim, C.tor(0.05, 0.012, 4, 10, Math.PI), [0, ty + 0.03, 0], [0, 0, Math.PI]); }
  // tassel under the head
  if (D.tassel && mode !== 'green' && mode !== 'unique') { const tm = mat(D.tassel); for (let i = 1; i < 4; i++) A(tm, strandGeo([[0, 0, 0], [(i - 2) * 0.012, -0.08, 0.02], [(i - 2) * 0.02, -0.2, 0.03]], 0.014, 0.006, 1, 4, 5), [0.0, hy - 0.34, 0.05], [0, 0, 0], 1, 'thin'); A(trim, C.sph(0.026, 8, 6), [0, hy - 0.33, 0.05]); }
  // legendary extras
  if (mode === 'raid') { for (const [x, y] of [[0.5, 0.46], [0.66, 0.24], [0.7, -0.06], [0.62, -0.34], [0.4, -0.52]]) segXY(A, trim, [0.12, hy], [x, hy + y], 0.016, 0.035); for (let i = 0; i < 6; i++) A(mat(0x3a2a22, { metal: true }), C.cone(0.03, 0.1, 4), [0, hy - 0.5 - i * 0.12, 0.0], [0, 0, 0], [1, 1, 0.6]); } // gold wing spars + spine ridge
  if (mode === 'colo') { const V = X.pv([0.36, hy, 0.05]); for (let k = 0; k < 2; k++) { const pts = []; for (let i = 0; i <= 10; i++) { const tt = i / 10, a = tt * Math.PI * 2.5 + k * Math.PI; pts.push([Math.cos(a) * (0.02 + tt * 0.1), Math.sin(a) * (0.02 + tt * 0.1), 0]); } V.A(mat(k ? 0x6ad8ff : 0x9afcec, { emissive: k ? 0x1a9ae8 : 0x2ad8c8, ei: 1.4 }), strandGeo(pts, 0.008, 0.016, 0.5, 4, 20), [0, 0, 0], [0, 0, 0], 1, true); } X.spin(V.p, 'z', -3.0); for (let i = 0; i < 5; i++) for (const k of [-1, 1]) A(trim, wleafGeo(), [k * (0.05 + i * 0.012), hy - 0.42 + i * 0.03, 0.03], [0, 0, k * (2.2 - i * 0.2)], 0.9); }
  if ((mode === 'green' || mode === 'unique') && t >= 7) { for (let i = 0; i < 3; i++) A(mode === 'green' ? mat(0x3ad87a) : trim, wleafGeo(), [0, top + 0.06, 0], [0, i * 2.1, 0.9], 1.5); cab([0, top + 0.1, 0.0], D.gem || 0xffd25a, 0.035); }
  if (mode === 'blue' && t >= 7) { const R2 = X.pv([0, hy, 0]); R2.A(mat(0xe8e0ff, { emissive: 0x9a8aff, ei: 1.6 }), C.tor(0.42, 0.01, 4, 36), [0, 0, 0], [Math.PI / 2, 0, 0], 1, true); R2.p.rotation.x = -0.7; X.spin(R2.p, 'y', -0.8); }
  if (mode === 'blue' && t >= 8) for (let i = 0; i < 5; i++) A(mat(0xfff8e0, { std: true, flat: true, emissive: 0xffe0a0, ei: 1.4 }), C.oct(0.03), [Math.sin((i - 2) * 0.45) * 0.1, top + 0.14 + Math.cos((i - 2) * 0.45) * 0.06, 0], [0, 0, -(i - 2) * 0.45], [0.6, 2.6, 0.6]);
  if (mode === 'blue') { const R = X.pv([0.0, hy, 0]); R.A(mat(0xbfe8ff, { emissive: 0x5ab4ff, ei: 1.6 }), C.tor(0.34, 0.012, 4, 36), [0, 0, 0], [Math.PI / 2, 0, 0], 1, true); R.p.rotation.x = 0.5; X.spin(R.p, 'y', 1.1); const O = X.pv([0.3, hy, 0]); for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2; O.A(mat(0xcfeeff, { emissive: 0x5ab4ff, ei: 0.9 }), C.oct(0.035), [Math.cos(a) * 0.42, Math.sin(a) * 0.06, Math.sin(a) * 0.42], [0, a, 0], [0.7, 2.2, 0.7], true); } X.spin(O.p, 'y', 0.8); }
  return { y0: hy - 0.3, len: 0.6, r: 0.4, halo: [0.3, hy, 0, mode === 'raid' || mode === 'colo' ? 1.0 : 0.8] };
}
// ================= QUALITY BAR · SHIELDS (layered rims, painted faces, inset panels, prong-set bosses, stud rows) =================
const circPts = (r, n = 20, ry = r) => Array.from({ length: n }, (_, i) => [Math.cos(i / n * Math.PI * 2) * r, Math.sin(i / n * Math.PI * 2) * ry]);
const SHQ = [ // per tier: outline, face palette [dark, mid, bright, accent], rim, inset kind, boss gem
  { P: circPts(0.34), pal: ['#4a2e18', '#8a6038', '#c89a62', '#3a2414'], rim: 0x5a5048, kind: 'wood', gem: null },
  { P: [[0, 0.46], [0.3, 0.4], [0.34, 0.1], [0.24, -0.22], [0, -0.5], [-0.24, -0.22], [-0.34, 0.1], [-0.3, 0.4]], pal: ['#3a3e46', '#8a9098', '#d8dce2', '#40444c'], rim: 0x6a6a72, kind: 'plain', gem: null },
  { P: [[-0.34, 0.4], [0.34, 0.4], [0.34, 0.0], [0.2, -0.3], [0, -0.48], [-0.2, -0.3], [-0.34, 0]], pal: ['#4a525c', '#b8c0ca', '#ffffff', '#3a3028'], rim: 0xc8a050, kind: 'engr', gem: 0xffa030, inset: 0.55 },
  { P: [[-0.32, 0.52], [0, 0.58], [0.32, 0.52], [0.35, -0.36], [0, -0.56], [-0.35, -0.36]], pal: ['#1e1f26', '#4a4c5a', '#b8b8cc', '#b07aff'], rim: 0x9a9aa8, kind: 'runes', glow: 1.2, gem: 0xa060ff, inset: 0.6 },
  { P: circPts(0.4, 16), pal: ['#4a1a10', '#a85a32', '#ffd0a0', '#ff6a1a'], rim: 0xffc83a, kind: 'lava', glow: 1.6, gem: 0xff4a1a, inset: 0.55, ears: true },
  { P: [[0, 0.48], [0.18, 0.44], [0.3, 0.4], [0.33, 0.18], [0.26, 0.12], [0.34, 0.02], [0.24, -0.2], [0.14, -0.26], [0.16, -0.34], [0, -0.52], [-0.16, -0.34], [-0.14, -0.26], [-0.24, -0.2], [-0.34, 0.02], [-0.26, 0.12], [-0.33, 0.18], [-0.3, 0.4], [-0.18, 0.44]], pal: ['#4a525c', '#c8d0d8', '#ffffff', '#e8f6ff'], rim: 0xe6e8ec, kind: 'glass', glow: 0.8, gem: 0xe8f4ff, inset: 0.55, glassPal: ['#8a96a4', '#e8eef4', '#ffffff', '#ffffff'] },
  { P: [[-0.36, 0.42], [-0.2, 0.36], [0.2, 0.36], [0.36, 0.42], [0.34, 0.0], [0.22, -0.3], [0, -0.5], [-0.22, -0.3], [-0.34, 0.0]], pal: ['#24262e', '#5e626c', '#d0d4dc', '#ff6a9a'], rim: 0xb08a50, kind: 'coral', glow: 1.3, gem: 0xff6a9a, inset: 0.55, horns: true },
  { P: [[0, 0.3], [0.14, 0.38], [0.24, 0.54], [0.34, 0.32], [0.33, 0.0], [0.2, -0.3], [0, -0.52], [-0.2, -0.3], [-0.33, 0.0], [-0.34, 0.32], [-0.24, 0.54], [-0.14, 0.38]], pal: ['#5a567a', '#d0ccec', '#ffffff', '#c8a8ff'], rim: 0xffd25a, kind: 'glass', glow: 1.0, gem: 0xb08aff, inset: 0.58, glassPal: ['#5a4aa8', '#c0b0ff', '#ffffff', '#c8a8ff'], star: true },
  { P: Array.from({ length: 20 }, (_, i) => { const a = i / 20 * Math.PI * 2, r = i % 2 ? 0.4 : 0.47; return [Math.cos(a) * r, Math.sin(a) * r]; }), pal: ['#8a5a2a', '#f0d098', '#fff8e8', '#ffd27a'], rim: 0xffb828, kind: 'filigree', glow: 0.7, gem: 0xd8202a, inset: 0.6, flame: true },
];
// shield face painter: lit from the top-left, an engraved border band with a repeating tier pattern, grime in the recesses,
// battle wear (chips + scratches) on low tiers, bark relief for green, glints
function shFaceTex(key, P, pal, t, mode) {
  return paint(`shf${key}`, 160, 160, (x, w, h) => {
    const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const M = ([px, py]) => [(px - x0) / (x1 - x0) * w, h - (py - y0) / (y1 - y0) * h];
    const path = (s = 1) => { x.beginPath(); P.forEach((p, i) => { const [a, b] = M(p), cx = w / 2, cy = h / 2, q = [cx + (a - cx) * s, cy + (b - cy) * s]; i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); x.closePath(); };
    const g = x.createRadialGradient(w * 0.35, h * 0.3, 4, w * 0.5, h * 0.55, w * 0.75); g.addColorStop(0, pal[2]); g.addColorStop(0.45, pal[1]); g.addColorStop(1, pal[0]); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const r = rng(key.length * 13 + t * 7);
    if (mode === 'green') { x.strokeStyle = 'rgba(20,40,16,0.55)'; for (let i = 0; i < 16; i++) { x.lineWidth = 2 + r() * 3; const xx = r() * w; x.beginPath(); x.moveTo(xx, 0); x.bezierCurveTo(xx + 10, h * 0.3, xx - 10, h * 0.6, xx + (r() - 0.5) * 16, h); x.stroke(); } for (let i = 0; i < 4; i++) { x.beginPath(); x.ellipse(r() * w, r() * h, 6, 10, r(), 0, 7); x.stroke(); } } // bark grain + knots
    if (mode === 'wood') for (let i = 0; i < 6; i++) { x.fillStyle = i % 2 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.06)'; x.fillRect(i * w / 6, 0, w / 6, h); x.fillStyle = 'rgba(30,16,6,0.6)'; x.fillRect(i * w / 6, 0, 2, h); }
    // border band: dark recess + light lip, repeating pattern marks along it
    x.save(); path(); x.clip();
    x.lineJoin = 'round'; path(0.86); x.strokeStyle = 'rgba(10,8,12,0.55)'; x.lineWidth = 16; x.stroke(); path(0.86); x.strokeStyle = 'rgba(255,255,255,0.35)'; x.lineWidth = 2; x.stroke(); path(0.74); x.strokeStyle = 'rgba(10,8,12,0.45)'; x.lineWidth = 2; x.stroke();
    const pts = P.map((p) => { const [a, b] = M(p); return [w / 2 + (a - w / 2) * 0.8, h / 2 + (b - h / 2) * 0.8]; }); x.fillStyle = pal[3]; x.strokeStyle = 'rgba(255,255,255,0.4)';
    for (let i = 0; i < pts.length; i++) { const [a, b] = pts[i], [c, d] = pts[(i + 1) % pts.length]; for (let k = 0; k < 3; k++) { const f = (k + 0.5) / 3, px = a + (c - a) * f, py = b + (d - b) * f; x.beginPath(); if (t % 3 === 0) x.arc(px, py, 2.4, 0, 7); else if (t % 3 === 1) { x.moveTo(px - 3, py + 3); x.lineTo(px, py - 3); x.lineTo(px + 3, py + 3); } else { x.moveTo(px, py - 3.5); x.lineTo(px + 3, py); x.lineTo(px, py + 3.5); x.lineTo(px - 3, py); } x.closePath(); x.fill(); } }
    // grime in the recess, battle wear, glints
    const gr = x.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, w * 0.6); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(20,14,10,0.35)'); x.fillStyle = gr; x.fillRect(0, 0, w, h);
    if (t <= 1 || mode === 'wood') { x.strokeStyle = 'rgba(255,255,255,0.35)'; x.lineWidth = 1; for (let i = 0; i < 9; i++) { const a = r() * w, b = r() * h; x.beginPath(); x.moveTo(a, b); x.lineTo(a + (r() - 0.5) * 30, b + (r() - 0.5) * 12); x.stroke(); } x.fillStyle = 'rgba(15,10,8,0.7)'; for (let i = 0; i < 5; i++) { const a = r() * w, b = r() * h; x.beginPath(); x.moveTo(a, b); x.lineTo(a + 6, b + 2); x.lineTo(a + 2, b + 6); x.fill(); } }
    x.strokeStyle = 'rgba(255,255,255,0.8)'; x.lineCap = 'round'; for (const [a, b, l, lw] of [[0.28, 0.32, 0.12, 6], [0.4, 0.22, 0.06, 4]]) { x.lineWidth = lw; x.beginPath(); x.moveTo(w * a, h * b); x.lineTo(w * (a + l), h * (b - l * 0.6)); x.stroke(); }
    x.restore();
  }, (tt) => { tt.wrapS = tt.wrapT = THREE.ClampToEdgeWrapping; });
}
const shFaceMat = (key, P, pal, t, mode) => refMat('shf' + key, () => new THREE.MeshStandardMaterial({ map: shFaceTex(key, P, pal, t, mode), metalness: mode === 'green' || mode === 'wood' ? 0.05 : 0.5, roughness: 0.35, envMap: metalEnv(), envMapIntensity: 0.9 }));
// sculpted relief emblem per tier (sits on the face, under the boss); cleric = holy cross/sun on every tier
function shieldEmblem(A, t, trim, trimD, style, mode, gemC) {
  const z = 0.08;
  if (mode === 'blue') { const cm = mat(0xdff4ff, { std: true, flat: true, emissive: 0x5ab4ff, ei: 1.1 }); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; A(cm, C.oct(0.04), [Math.cos(a) * 0.1, Math.sin(a) * 0.1, z], [0, 0, a - Math.PI / 2], [0.7, 2.2, 0.6]); } A(cm, C.oct(0.07), [0, 0, z + 0.02], [0, 0.4, 0], [1, 1.4, 0.7]); return; } // faceted crystal star
  if (mode === 'green') { for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; A(mat(0x3a6a2a), wleafGeo(), [Math.cos(a) * 0.05, Math.sin(a) * 0.05, z], [0, 0, a - Math.PI / 2], 1.6); } return; } // leaf rosette
  if (style === 'cleric') { A(trim, C.box(0.06, 0.5, 0.03), [0, 0, z - 0.01]); A(trim, C.box(0.38, 0.06, 0.03), [0, 0.06, z - 0.01]); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + Math.PI / 8; A(trim, C.cone(0.02, i % 2 ? 0.06 : 0.1, 4), [Math.cos(a) * 0.15, Math.sin(a) * 0.15, z - 0.005], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); } return; }
  if (t === 0) return;
  if (t === 1) { A(trim, shapeGeo('shchev', (q) => { q.moveTo(-0.2, 0.1); q.lineTo(0, -0.08); q.lineTo(0.2, 0.1); q.lineTo(0.2, 0.0); q.lineTo(0, -0.18); q.lineTo(-0.2, 0.0); q.closePath(); }, 0.02, 0.006, 2), [0, 0.14, z - 0.01]); }
  else if (t === 2) for (const k of [-1, 1]) { A(trim, C.box(0.03, 0.34, 0.02), [0, 0, z], [0, 0, k * 0.7]); A(trim, C.box(0.1, 0.025, 0.02), [k * 0.09, -0.1, z], [0, 0, k * 0.7]); } // crossed swords
  else if (t === 3) { A(trim, C.tor(0.15, 0.016, 4, 24), [0, 0, z]); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; A(mat(0xb07aff, { emissive: 0xb07aff, ei: 1.3 }), C.box(0.025, 0.05, 0.02), [Math.cos(a) * 0.15, Math.sin(a) * 0.15, z + 0.012], [0, 0, a], 1, true); } } // rune circle
  else if (t === 4) wyrmHead(A, trim, trimD, mat(0xffd040, { emissive: 0xffa020, ei: 2 }), [0, 0.12, z], 1.2, [0, 0, 0], true); // beast head
  else if (t === 5) A(trim, wboltGeo(), [-0.08, -0.14, z], [0, 0, 0], 2.4);
  else if (t === 6) for (const k of [-1, 1]) A(trim, strandGeo([[0, 0, 0], [k * 0.1, 0.04, 0], [k * 0.14, -0.04, 0], [k * 0.09, -0.09, 0], [k * 0.05, -0.05, 0]], 0.022, 0.006, 0.5, 5, 8), [k * 0.04, 0.12, z]); // wave curls
  else if (t === 7) { A(trim, star4Geo(), [0, 0, z], [0, 0, 0.785], 2.4); A(trim, C.tor(0.2, 0.012, 4, 26), [0, 0, z - 0.01]); }
  else if (t === 8) { A(trim, C.cyl(0.16, 0.16, 0.02, 20), [0, 0, z - 0.01], [Math.PI / 2, 0, 0]); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; A(trim, C.cone(0.02, i % 2 ? 0.06 : 0.11, 4), [Math.cos(a) * 0.21, Math.sin(a) * 0.21, z - 0.005], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); } }
}
// rim + edge detail: riveted rim segments, per-tier corner ornaments, side buckles (strap hints), hanging details, sparkles
function shieldEdge(A, parent, P, t, trim, trimD, mode, D) {
  P.forEach((p, i) => { if (P.length > 10 && i % (P.length > 16 ? 3 : 2)) return; const q = P[(i + 1) % P.length], a = Math.atan2(q[1] - p[1], q[0] - p[0]); A(trimD, C.box(0.016, 0.06, 0.07), [p[0] * 1.04, p[1] * 1.04, -0.005], [0, 0, a + Math.PI / 2]); A(trim, C.ico(0.012, 0), [p[0] * 1.04, p[1] * 1.04, 0.033], [0, 0, 0], 1, true); }); // riveted rim joints
  const top = P.reduce((m, p) => (p[1] > m[1] ? p : m)), bot = P.reduce((m, p) => (p[1] < m[1] ? p : m));
  const corners = P.filter((p) => Math.abs(p[0]) > 0.2 && Math.abs(p[1]) > 0.1).slice(0, 4);
  for (const c of corners) { const k = Math.sign(c[0]) || 1, up = c[1] > 0;
    if (t === 1 || mode === 'blue') A(trim, C.box(0.06, 0.06, 0.06), [c[0] * 1.02, c[1] * 1.02, 0.02], [0, 0, 0.785]);
    else if (t === 2) A(trim, wleafGeo(), [c[0], c[1], 0.03], [0, 0, Math.atan2(c[1], c[0]) - Math.PI / 2], 1.2);
    else if (t === 3) A(trim, C.cone(0.025, 0.12, 4), [c[0] * 1.08, c[1] * 1.08, 0], [0, 0, Math.atan2(c[1], c[0]) - Math.PI / 2], [1, 1, 0.5]);
    else if (t === 5) A(trim, C.cone(0.022, 0.14, 4), [c[0] * 1.1, c[1] * 1.05, 0], [0, 0, Math.atan2(c[1], c[0]) - Math.PI / 2 + 0.4 * k], [1, 1, 0.4]);
    else if (t === 6) A(trim, strandGeo([[0, 0, 0], [k * 0.05, up ? 0.05 : -0.05, 0], [k * 0.02, up ? 0.1 : -0.1, 0]], 0.022, 0.005, 1, 4, 6), [c[0] * 1.05, c[1] * 1.05, 0]);
    else if (t === 7) A(trim, star4Geo(), [c[0] * 1.08, c[1] * 1.08, 0.01], [0, 0, 0], 0.55);
    else if (t >= 4 && up) A(trim, wflameGeo(), [c[0] * 1.06, c[1] * 1.06, 0], [0, 0, Math.atan2(c[1], c[0]) - Math.PI / 2], [1.2, 1, 1]); }
  for (const k of [-1, 1]) { const ex = P.reduce((m, p) => (k * p[0] > k * m[0] ? p : m)); A(darkLeatherBuckle(), C.box(0.05, 0.08, 0.04), [ex[0] * 1.08, 0.05, -0.06]); A(trimD, C.tor(0.02, 0.005, 4, 8), [ex[0] * 1.12, 0.05, -0.06], [0, Math.PI / 2, 0]); } // strap buckles at the silhouette
  if (t === 3 || t === 6 || t === 8 || (mode === 'green' && t === 5)) { for (let i = 0; i < 4; i++) A(trimD, C.tor(0.018, 0.005, 4, 8), [bot[0], bot[1] - 0.04 - i * 0.032, 0.02], [i % 2 ? 0 : Math.PI / 2, 0, 0], 1, true); A(mode === 'green' ? mat(0x3ad87a) : trim, C.oct(0.03), [bot[0], bot[1] - 0.19, 0.02], [0, 0, 0], [1, 1.5, 0.6]); } // hanging chain + charm
  if (t === 4 || t === 7 || mode === 'blue') for (const k of [-1, 1]) { const ex = P.reduce((m, p) => (k * p[0] > k * m[0] ? p : m)); for (let i = 0; i < 3; i++) A(mat(mode === 'blue' ? 0x8ad8ff : t === 4 ? 0xd8202a : 0xffd25a), strandGeo([[0, 0, 0], [(i - 1) * 0.01, -0.07, 0.01], [(i - 1) * 0.016, -0.16, 0.015]], 0.01, 0.005, 1, 3, 4), [ex[0] * 1.02, -0.06, 0.03], [0, 0, 0], 1, 'thin'); } // tassels
  if (D.glow && (D.kind === 'lava' || D.kind === 'glass') && parent) { const n = 8, geo = new THREE.BufferGeometry(), arr = new Float32Array(n * 3); for (let i = 0; i < n; i++) arr.set([Math.sin(i * 2.3) * 0.16, Math.cos(i * 1.7) * 0.2, 0.09], i * 3); geo.setAttribute('position', new THREE.BufferAttribute(arr, 3)); const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: new THREE.Color((D.glassPal || D.pal)[3]), map: sparkleSprite(), size: 0.07, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); parent.add(pts); }
  if (t <= 1 && mode === 'white') for (let i = 0; i < 3; i++) A(mat(0x1a1410), C.box(0.03, 0.012, 0.075), [Math.sin(i * 2.1) * 0.2, Math.cos(i * 1.3) * 0.25, 0], [0, 0, i], 1, true); // chips in the edge
  if (mode === 'green') { for (let i = 0; i < 3; i++) A(mat(0x5a3a22), strandGeo([[0, 0, 0], [0.02, 0.12, 0], [-0.01, 0.24, 0]], 0.014, 0.008, 0.5, 4, 6), [-0.15 + i * 0.06, -0.3 + (i % 2) * 0.04, 0.05], [0, 0, (i - 2.5) * 0.08], 1, 'thin'); for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 + 0.6; A(mat(i % 2 ? 0x2a8a4a : 0x4aa85a), wleafGeo(), [Math.cos(a) * 0.3, Math.sin(a) * 0.36, 0.04], [0, 0, a - Math.PI / 2], 0.9); } } // bark ridges + second leaf ring
}
let _buckleM = null; const darkLeatherBuckle = () => (_buckleM ||= mat(0x3a2414));
function shieldQB(A, spec, t, rar, style, darkLeather, parent) {
  let D = SHQ[t]; const green = rar === 'green', blue = rar === 'blue';
  if (green) D = { P: [[0, 0.56], [0.2, 0.42], [0.34, 0.16], [0.34, -0.1], [0.22, -0.34], [0, -0.52], [-0.22, -0.34], [-0.34, -0.1], [-0.34, 0.16], [-0.2, 0.42]], pal: t >= 7 ? ['#123a20', '#4a9a5c', '#fff6c8', '#3ad87a'] : ['#1e4a2a', '#5a9a6a', '#e8fff0', '#3ad87a'], rim: t >= 7 ? 0xffd25a : 0x6a4a2a, kind: 'leaf', gem: SHQ[t].gem || 0x3ad87a, leafy: true };
  if (blue) { const T = Math.max(3, t); D = { P: [[0, 0.52], [0.3, 0.42], [0.36, 0.08], [0.24, -0.26], [0, -0.56], [-0.24, -0.26], [-0.36, 0.08], [-0.3, 0.42]], pal: ['#8a9ab0', '#e8f0f8', '#ffffff', '#8ad8ff'], rim: T >= 8 ? 0xfff0c8 : 0xe8eef8, kind: 'glass', glow: 1.2, gem: 0x5ab4ff, inset: 0.7, glassPal: T >= 8 ? ['#3a5ad8', '#bfe0ff', '#fffbe8', '#fff0c0'] : T >= 7 ? ['#4a3ab8', '#a89aff', '#f0ecff', '#c8b8ff'] : ['#1a5ad8', '#5ab4ff', '#dff4ff', '#8ad8ff'], shards: T >= 5 ? (T >= 8 ? 8 : 5) : 3, T }; }
  const cleric = style === 'cleric' && !green && !blue; if (cleric) D = { ...D, pal: t <= 1 ? D.pal : ['#7a6a4a', '#ece2c4', '#ffffff', D.pal[3]], rim: t <= 1 ? D.rim : t >= 4 ? D.rim : 0xd8b050 };
  const trim = mat(D.rim, { metal: true, metalness: 0.65, rough: 0.25 }), trimD = mat(darken(D.rim, 0.55), { metal: true, metalness: 0.55, rough: 0.35 }), P = D.P;
  const key = `sh${green ? 'g' : blue ? 'b' + D.T : cleric ? 'c' : ''}${t}`;
  const faceKind = D.inset ? (D.kind === 'wood' ? 'wood' : 'plain') : D.kind;
  const mode = green ? 'green' : blue ? 'blue' : D.kind === 'wood' ? 'wood' : 'white', face = shFaceMat(key + 'f2', scaleAbout(P, 0.9), D.pal, t, mode);
  A(trimD, ptsGeo(key + 'r2', scaleAbout(P, 1.1), 0.03, 0.01), [0, 0, -0.02]); A(trim, ptsGeo(key + 'r', scaleAbout(P, 1.04), 0.05, 0.014), [0, 0, -0.005]);
  A(face, ptsGeo(key + 'c', scaleAbout(P, 0.9), 0.07, 0.014), [0, 0, 0.0]);
  if (D.inset) A(axPanelMat(key + 'i', scaleAbout(P, D.inset), D.glassPal || D.pal, D.kind, D.glow || 0, D.kind === 'glass' ? 0.1 : 0.4), ptsGeo(key + 'i', scaleAbout(P, D.inset), 0.1, 0.008), [0, 0, 0]);
  // stud ring along the rim, boss with prong-set gem, engraved cross straps for low tiers
  P.forEach((p, i) => { if (i % (P.length > 16 ? 4 : 2)) return; A(trimD, C.ico(0.016, 0), [p[0] * 0.97, p[1] * 0.97, 0.04], [0, 0, 0], 1, true); });
  const br = t === 0 ? 0.07 : 0.085; A(trim, C.sph(br, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0, 0.05], [Math.PI / 2, 0, 0], [1, 0.75, 1]); A(trimD, C.tor(br, 0.014, 4, 18), [0, 0, 0.05]);
  if (D.gem) { A(mat(D.gem, { std: true, emissive: D.gem, ei: 0.9, rough: 0.1 }), C.sph(0.045, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0, 0.1], [Math.PI / 2, 0, 0], [1, 0.6, 1]); A(mat(0xffffff, { emissive: 0xffffff, ei: 1 }), C.sph(0.012, 6, 4), [-0.016, 0.016, 0.125], [0, 0, 0], 1, true); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; A(trim, C.cone(0.01, 0.03, 4), [Math.cos(a) * 0.045, Math.sin(a) * 0.045, 0.115], [0, 0, a - Math.PI / 2], [1, 1, 0.6], true); } }
  if (t <= 1 && !green && !blue) for (const y of [0.18, -0.18]) A(mat(0x4a4a52, { metal: true }), C.box(0.62, 0.04, 0.02), [0, y, 0.045]); // iron bands
  if (D.ears) for (const k of [-1, 1]) A(trim, wingGeo('shear', 0.55), [k * 0.32, 0.18, -0.01], [0, k > 0 ? 0 : Math.PI, 0.2]);
  if (D.horns) for (const k of [-1, 1]) A(trim, strandGeo([[0, 0, 0], [k * 0.08, 0.06, 0], [k * 0.14, 0.0, 0], [k * 0.1, -0.06, 0]], 0.03, 0.008, 1, 5, 8), [k * 0.36, 0.42, 0.0]);
  if (D.star) A(trim, star4Geo(), [0, 0.42, 0.02], [0, 0, 0], 1.0);
  if (D.flame) for (let i = -1; i <= 1; i++) A(i ? trim : mat(0xd8202a, { metal: true, metalness: 0.4, rough: 0.3 }), wflameGeo(), [i * 0.08, 0.44, 0.0], [0, 0, -i * 0.4], [1.8, 1.5 - Math.abs(i) * 0.3, 1.4]);
  if (t >= 4 && !green && !blue) for (const sy of [1, -1]) for (const sx of [1, -1]) A(trim, strandGeo([[0, 0, 0], [sx * 0.06, sy * 0.02, 0], [sx * 0.08, sy * 0.08, 0], [sx * 0.05, sy * 0.1, 0], [sx * 0.03, sy * 0.07, 0]], 0.012, 0.004, 1, 4, 8), [sx * 0.06, sy * 0.06, 0.06], [0, 0, 0], 1, 'thin'); // filigree round the boss
  if (cleric && t >= 1) { const gm = mat(0xffd25a, { metal: true, metalness: 0.6, rough: 0.25 }); A(gm, C.box(0.05, 0.62, 0.02), [0, 0, 0.075]); A(gm, C.box(0.46, 0.05, 0.02), [0, 0.06, 0.075]); if (t >= 3) for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + Math.PI / 8; A(gm, C.cone(0.022, 0.09, 4), [Math.cos(a) * 0.15, Math.sin(a) * 0.15, 0.075], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); } } // holy cross + sun rays relief
  if (D.leafy && t >= 5) for (const k of [-1, 1]) A(mat(t >= 7 ? 0x3ad87a : 0x2a8a4a), wleafGeo(), [k * 0.32, 0.1, -0.01], [0, 0, -k * 1.1], 2.8); // leaf wings
  if (D.leafy && t >= 7) { for (let i = 0; i < 3; i++) A(mat(0xffd25a, { metal: true, metalness: 0.5, rough: 0.3 }), wleafGeo(), [(i - 1) * 0.07, 0.56, 0.0], [0, 0, -(i - 1) * 0.45], 1.5); qbCab(A, trim, trimD, [0, 0.5, 0.04], 0xffd25a, 0.03); }
  if (D.leafy) { for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; A(mat(t >= 7 ? 0x3ad87a : 0x2a8a4a), wleafGeo(), [Math.cos(a) * 0.36, Math.sin(a) * 0.4, 0.03], [0, 0, a - Math.PI / 2], 1.1); } }
  if (D.shards) for (let i = 0; i < D.shards; i++) { const a = i / D.shards * Math.PI * 2 + 0.3; A(mat(0xdff4ff, { std: true, flat: true, emissive: 0x5ab4ff, ei: 1.0 }), C.oct(0.04), [Math.cos(a) * 0.46, Math.sin(a) * 0.54, -0.02], [0, 0, a - Math.PI / 2], [0.6, 2.4, 0.6]); }
  shieldEmblem(A, t, trim, trimD, style, mode, D.gem); shieldEdge(A, parent, P, t, trim, trimD, mode, D);
  // back: plank + straps
  A(mat(0x5a3a22), ptsGeo(key + 'bk', scaleAbout(P, 0.95), 0.02, 0), [0, 0, -0.06]); for (const y of [0.14, -0.12]) A(darkLeather, C.cyl(0.018, 0.018, 0.4, 6), [0, y, -0.08], [0, 0, Math.PI / 2]); A(darkLeather, C.cap(0.025, 0.1, 6), [0, 0.01, -0.105]);
  return D.glow || blue ? [0, 0, 0.12, blue ? 0.6 : 0.4, blue ? 0x8ad8ff : new THREE.Color(D.pal[3]).getHex()] : null;
}
// ================= QUALITY BAR · CLERIC MACE (1h) + WAR HAMMER (2h) =================
HAFT_LEN.hammer = 1.95; // two-handed war hammer: long haft like the greataxe, grip at y = 0
const HM_BOT = -0.5;
function qbCab(A, trim, trimD, p, c, r = 0.04, back = false) { // round cabochon in a ring + 4 prongs, white highlight (faces +z, or -z if back)
  const z = back ? -1 : 1;
  A(mat(c, { std: true, emissive: c, ei: 0.9, rough: 0.1 }), C.sph(r, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), p, [z * Math.PI / 2, 0, 0], [1, 0.6, 1]);
  A(mat(0xffffff, { emissive: 0xffffff, ei: 1 }), C.sph(r * 0.28, 6, 4), [p[0] - r * 0.35, p[1] + r * 0.35, p[2] + z * r * 0.45], [0, 0, 0], 1, true);
  A(trimD, C.tor(r * 1.08, r * 0.22, 4, 14), [p[0], p[1], p[2] - z * 0.004], [0, 0, 0], 1, true);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; A(trim, C.cone(r * 0.22, r * 0.6, 4), [p[0] + Math.cos(a) * r * 0.95, p[1] + Math.sin(a) * r * 0.95, p[2] + z * r * 0.25], [0, 0, a - Math.PI / 2], [1, 1, 0.6], true); }
}
// per tier: flange outline (x = out from the core, y up), palette, trim, haft, gem, core kind, flange count, extras
const MCQ = [
  { F: null, pal: ['#4a2e18', '#8a6038', '#c89a62', '#3a2414'], trim: 0x5a5048, haft: 0x6a4a2a, gem: null, core: 'club', n: 0 },
  { F: [[0, 0.12], [0.1, 0.1], [0.12, 0.0], [0.1, -0.1], [0, -0.12]], pal: ['#3a3e46', '#8a9098', '#d8dce2', '#40444c'], trim: 0x6a6a72, haft: 0x5a3a22, gem: null, core: 'ball', n: 6 },
  { F: [[0, 0.14], [0.1, 0.13], [0.15, 0.04], [0.13, -0.06], [0.07, -0.14], [0, -0.14]], pal: ['#4a525c', '#b8c0ca', '#ffffff', '#3a3028'], trim: 0xc8a050, haft: 0x4a2a1a, gem: 0xffa030, core: 'ball', n: 6 },
  { F: [[0, 0.16], [0.08, 0.14], [0.2, 0.06], [0.1, 0.0], [0.16, -0.1], [0.06, -0.14], [0, -0.14]], pal: ['#1e1f26', '#4a4c5a', '#b8b8cc', '#b07aff'], trim: 0x9a9aa8, haft: 0x2a2a30, gem: 0xa060ff, core: 'rune', glow: 1.2, n: 6 },
  { F: [[0, 0.16], [0.08, 0.2], [0.12, 0.12], [0.18, 0.14], [0.17, 0.04], [0.22, -0.02], [0.14, -0.08], [0.12, -0.16], [0, -0.14]], pal: ['#4a1a10', '#a85a32', '#ffd0a0', '#ff6a1a'], trim: 0xffc83a, haft: 0x2a1a14, gem: 0xff4a1a, core: 'lava', glow: 1.6, n: 6, top: 'flame' },
  { F: [[0, 0.16], [0.1, 0.2], [0.08, 0.1], [0.18, 0.08], [0.12, 0.0], [0.22, -0.08], [0.1, -0.12], [0, -0.14]], pal: ['#4a525c', '#c8d0d8', '#ffffff', '#e8f6ff'], trim: 0xe6e8ec, haft: 0x3a3a44, gem: 0xe8f4ff, core: 'glass', glow: 0.9, n: 6, top: 'bolt', glassPal: ['#8a96a4', '#e8eef4', '#ffffff', '#ffffff'] },
  { F: [[0, 0.16], [0.12, 0.16], [0.2, 0.06], [0.2, -0.06], [0.14, -0.16], [0.06, -0.2], [0.1, -0.12], [0.06, -0.06], [0, -0.08]], pal: ['#24262e', '#5e626c', '#d0d4dc', '#ff6a9a'], trim: 0xb08a50, haft: 0x2a1a24, gem: 0xff6a9a, core: 'coral', glow: 1.3, n: 6, top: 'spike' },
  { F: [[0, 0.08], [0.24, 0.0], [0, -0.08]], pal: ['#5a567a', '#d0ccec', '#ffffff', '#c8a8ff'], trim: 0xffd25a, haft: 0x2a2440, gem: 0xb08aff, core: 'glass', glow: 1.1, n: 8, top: 'star', ring: true, glassPal: ['#5a4aa8', '#c0b0ff', '#ffffff', '#c8a8ff'] },
  { F: [[0, 0.06], [0.18, 0.03], [0.26, 0.0], [0.18, -0.03], [0, -0.06]], pal: ['#8a5a2a', '#f0d098', '#fff8e8', '#ffd27a'], trim: 0xffb828, haft: 0x5a1a14, gem: 0xd8202a, core: 'sun', glow: 0.8, n: 12, top: 'flame' },
];
function maceQB(t, A, M, mode, X) {
  let D = MCQ[t];
  if (mode === 'green' || mode === 'unique') D = { ...D, F: [[0, 0.02], [0.08, 0.1], [0.16, 0.16], [0.2, 0.06], [0.14, -0.08], [0.04, -0.1]], pal: mode === 'green' ? (t >= 7 ? ['#123a20', '#4a9a5c', '#fff6c8', '#3ad87a'] : ['#1e4a2a', '#6aa878', '#e8fff0', '#3ad87a']) : D.pal, core: 'leaf', glow: 0, n: t >= 5 ? 8 : 6, top: 'leaf', trim: mode === 'green' ? (t >= 7 ? 0xffd25a : 0x6a4a2a) : D.trim };
  if (mode === 'blue') { const T = Math.max(3, t); D = { F: [[0, 0.1], [0.12, 0.14], [0.24, 0.02], [0.12, -0.12], [0, -0.1]], pal: ['#8a9ab0', '#e8f0f8', '#ffffff', '#8ad8ff'], trim: T >= 8 ? 0xfff0c8 : 0xe8eef8, haft: 0x1a2a5a, gem: 0x5ab4ff, core: 'glass', glow: 1.2, n: T >= 7 ? 8 : 6, top: 'crystal', ring: T >= 5, glassPal: T >= 8 ? ['#3a5ad8', '#bfe0ff', '#fffbe8', '#fff0c0'] : T >= 7 ? ['#4a3ab8', '#a89aff', '#f0ecff', '#c8b8ff'] : ['#1a5ad8', '#5ab4ff', '#dff4ff', '#8ad8ff'], T }; }
  const trim = mat(D.trim, { metal: true, metalness: 0.65, rough: 0.25 }), trimD = mat(darken(D.trim, 0.55), { metal: true, metalness: 0.55, rough: 0.35 }), haftM = mat(D.haft, { std: true, rough: 0.6 });
  const hy = 0.9, key = `mc${mode}${t}${D.T || ''}`;
  // haft, grip wrap with crossing straps, collars, pommel
  A(haftM, C.cyl(0.032, 0.04, 0.86, 8), [0, 0.35, 0]); A(mat(mode === 'green' ? 0x2a6a3a : 0x3a2418), C.cyl(0.046, 0.046, 0.22, 8), [0, 0.04, 0]);
  for (let i = 0; i < 3; i++) { A(trimD, C.tor(0.047, 0.007, 4, 10), [0, -0.05 + i * 0.09, 0], [Math.PI / 2, 0, 0]); for (const k of [-1, 1]) A(mat(0x1e120c), C.box(0.01, 0.075, 0.008), [0, -0.01 + i * 0.07, 0.046], [0, 0, k * 0.6], 1, true); }
  A(trim, C.cyl(0.055, 0.04, 0.08, 10), [0, -0.12, 0]); A(trim, C.cone(0.04, 0.1, 6), [0, -0.2, 0], [Math.PI, 0, 0]); if (D.gem) qbCab(A, trim, trimD, [0, -0.12, 0.055], D.gem, 0.02);
  for (const y of [0.5, hy - 0.2]) { A(trim, C.cyl(0.05, 0.05, 0.045, 10), [0, y, 0]); A(trimD, C.cyl(0.056, 0.056, 0.014, 10), [0, y + 0.028, 0]); A(trimD, C.cyl(0.056, 0.056, 0.014, 10), [0, y - 0.028, 0]); }
  A(trim, C.cyl(0.07, 0.05, 0.1, 10), [0, hy - 0.12, 0]); // neck
  // head core
  const gp = D.glassPal || D.pal, coreG = D.core === 'glass' || D.core === 'lava' || D.core === 'rune' || D.core === 'coral' || D.core === 'sun';
  if (D.core === 'club') { A(mat(0x7a5232, { std: true, rough: 0.8 }), C.cyl(0.13, 0.07, 0.42, 9), [0, hy + 0.02, 0]); for (let i = 0; i < 12; i++) { const a = i * 2.4, y = hy - 0.12 + (i % 4) * 0.08; A(trimD, C.cone(0.02, 0.05, 4), [Math.cos(a) * 0.12, y, Math.sin(a) * 0.12], [Math.sin(a) * 1.57, 0, -Math.cos(a) * 1.57]); } A(trimD, C.tor(0.12, 0.016, 4, 14), [0, hy - 0.12, 0], [Math.PI / 2, 0, 0]); }
  else { const cm = coreG ? mat(new THREE.Color(gp[1]).getHex(), { std: true, emissive: new THREE.Color(gp[3]).getHex(), ei: (D.glow || 1) * 0.8, rough: 0.15 }) : trim; A(cm, D.core === 'ball' || D.core === 'leaf' ? C.sph(0.1, 14, 10) : C.ico(0.11, 1), [0, hy, 0]); if (D.core === 'sun') A(trim, C.cyl(0.2, 0.2, 0.03, 20), [0, hy, -0.02], [Math.PI / 2, 0, 0]); }
  // painted layered flanges round the core
  if (D.F) { const F = D.F, fm = axPanelMat(key + 'f', F, D.pal, D.core === 'leaf' ? 'leaf' : D.core === 'rune' ? 'runes' : D.core === 'coral' ? 'coral' : 'plain', D.core === 'rune' || D.core === 'coral' ? D.glow : 0, D.core === 'leaf' ? 0.1 : 0.55), rimF = scaleAbout(F, 1.12, 0.008, 0);
    for (let i = 0; i < D.n; i++) { const a = i / D.n * Math.PI * 2, sun = D.core === 'sun', r0 = sun ? 0.13 : 0.07, p = sun ? [Math.cos(a) * r0, hy + Math.sin(a) * r0, 0] : [Math.cos(a) * r0, hy, Math.sin(a) * r0], R = sun ? [0, 0, a] : [0, -a, 0];
      A(trimD, ptsGeo(key + 'fr', rimF, 0.022, 0.006), p, R); A(fm, ptsGeo(key + 'fc', F, 0.036, 0.008), p, R); } }
  // studs round the collar, cabochons on the head, finial
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; A(trimD, C.ico(0.012, 0), [Math.cos(a) * 0.072, hy - 0.12, Math.sin(a) * 0.072], [0, 0, 0], 1, true); }
  if (D.gem && D.core !== 'club') qbCab(A, trim, trimD, [0, hy, D.core === 'sun' ? 0.11 : 0.105], D.gem, 0.035);
  const ty = hy + (D.core === 'sun' ? 0.32 : 0.14);
  if (D.top === 'flame') for (let i = -1; i <= 1; i++) A(i ? trim : mat(D.gem || 0xff5a1a, { metal: true, metalness: 0.4, rough: 0.3 }), wflameGeo(), [i * 0.03, ty - 0.03, 0], [0, 0, -i * 0.5], [1.3, 1.2 - Math.abs(i) * 0.3, 1.3]);
  else if (D.top === 'bolt') A(trim, wboltGeo(), [-0.04, ty - 0.03, 0], [0, 0, 0.1], [1.1, 1.3, 1.2]);
  else if (D.top === 'star') A(trim, star4Geo(), [0, ty + 0.06, 0], [0, 0, 0], 1.0);
  else if (D.top === 'leaf') for (let i = 0; i < 5; i++) A(mode === 'green' ? mat(0x3ad87a) : trim, wleafGeo(), [0, ty - 0.04, 0], [0, i * 1.26, 0.7], 1.2);
  else if (D.top === 'crystal') A(mat(0xdff4ff, { std: true, flat: true, emissive: 0x5ab4ff, ei: 1.2 }), C.oct(0.05), [0, ty + 0.08, 0], [0, 0.4, 0], [0.8, 2.6, 0.8]);
  else if (D.core !== 'club') A(trim, C.cone(0.035, 0.14, 6), [0, ty + 0.04, 0]);
  if (D.ring) { const R2 = X.pv([0, hy, 0]); R2.A(mat(0xe8f4ff, { emissive: new THREE.Color(gp[3]).getHex(), ei: 1.6 }), C.tor(0.27, 0.01, 4, 30), [0, 0, 0], [Math.PI / 2, 0, 0], 1, true); R2.p.rotation.x = 0.6; X.spin(R2.p, 'y', 1.0); }
  if (mode === 'blue' && D.T >= 8) { const O = X.pv([0, hy, 0]); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; O.A(mat(0xfff8e0, { std: true, flat: true, emissive: 0xffe0a0, ei: 1.2 }), C.oct(0.025), [Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34], [0, a, 0], [0.7, 2.2, 0.7], true); } X.spin(O.p, 'y', -0.7); }
  if ((mode === 'green' || mode === 'unique')) vineWrap(A, mode === 'green' ? mat(0x2a6a3a) : trimD, 0, 0.18, hy - 0.2, 0.045, 3);
  return { y0: hy - 0.16, len: 0.34, r: 0.24, halo: [0, hy, 0, 0.7] };
}
// WAR HAMMER: long haft (HAFT_LEN.hammer), a rectangular/hex head with painted side plates, flat striking faces, back spike or fluke
const HMQ = [ // head kind, palette, trim, haft, gem, panel kind, back, top, face
  { k: 'maul', pal: ['#4a2e18', '#8a6038', '#c89a62', '#3a2414'], trim: 0x5a5048, haft: 0x6a4a2a, gem: null, kind: 'rust', back: 'none', top: 'none' },
  { k: 'box', pal: ['#3a3e46', '#8a9098', '#d8dce2', '#40444c'], trim: 0x6a6a72, haft: 0x5a3a22, gem: null, kind: 'plain', back: 'none', top: 'spike' },
  { k: 'box', pal: ['#4a525c', '#b8c0ca', '#ffffff', '#3a3028'], trim: 0xc8a050, haft: 0x4a2a1a, gem: 0xffa030, kind: 'engr', back: 'spike', top: 'spike', inset: true },
  { k: 'hex', pal: ['#1e1f26', '#4a4c5a', '#b8b8cc', '#b07aff'], trim: 0x9a9aa8, haft: 0x2a2a30, gem: 0xa060ff, kind: 'runes', glow: 1.2, back: 'hook', top: 'spike', inset: true },
  { k: 'box', pal: ['#4a1a10', '#a85a32', '#ffd0a0', '#ff6a1a'], trim: 0xffc83a, haft: 0x2a1a14, gem: 0xff4a1a, kind: 'lava', glow: 1.6, back: 'spike', top: 'flame', inset: true, wings: true },
  { k: 'hex', pal: ['#4a525c', '#c8d0d8', '#ffffff', '#e8f6ff'], trim: 0xe6e8ec, haft: 0x3a3a44, gem: 0xe8f4ff, kind: 'glass', glow: 0.9, back: 'prong', top: 'bolt', inset: true, glassPal: ['#8a96a4', '#e8eef4', '#ffffff', '#ffffff'] },
  { k: 'box', pal: ['#24262e', '#5e626c', '#d0d4dc', '#ff6a9a'], trim: 0xb08a50, haft: 0x2a1a24, gem: 0xff6a9a, kind: 'coral', glow: 1.3, back: 'fluke', top: 'spike', inset: true },
  { k: 'hex', pal: ['#5a567a', '#d0ccec', '#ffffff', '#c8a8ff'], trim: 0xffd25a, haft: 0x2a2440, gem: 0xb08aff, kind: 'glass', glow: 1.1, back: 'crescent', top: 'star', inset: true, glassPal: ['#5a4aa8', '#c0b0ff', '#ffffff', '#c8a8ff'], wings: true },
  { k: 'sun', pal: ['#8a5a2a', '#f0d098', '#fff8e8', '#ffd27a'], trim: 0xffb828, haft: 0x5a1a14, gem: 0xd8202a, kind: 'filigree', glow: 0.8, back: 'spike', top: 'flame', inset: true, wings: true },
];
function hammerQB(t, A, M, mode, X) {
  let D = HMQ[t];
  if (mode === 'green' || mode === 'unique') D = { ...D, k: 'burl', pal: mode === 'green' ? (t >= 7 ? ['#123a20', '#4a9a5c', '#fff6c8', '#3ad87a'] : ['#1e4a2a', '#6aa878', '#e8fff0', '#3ad87a']) : D.pal, kind: 'leaf', glow: 0, back: 'none', top: 'leaf', trim: mode === 'green' ? (t >= 7 ? 0xffd25a : 0x6a4a2a) : D.trim, wings: t >= 5 };
  if (mode === 'blue') { const T = Math.max(3, t); D = { k: 'hex', pal: ['#8a9ab0', '#e8f0f8', '#ffffff', '#8ad8ff'], trim: T >= 8 ? 0xfff0c8 : 0xe8eef8, haft: 0x1a2a5a, gem: 0x5ab4ff, kind: 'glass', glow: 1.2, back: 'crescent', top: 'crystal', inset: true, glassPal: T >= 8 ? ['#3a5ad8', '#bfe0ff', '#fffbe8', '#fff0c0'] : T >= 7 ? ['#4a3ab8', '#a89aff', '#f0ecff', '#c8b8ff'] : ['#1a5ad8', '#5ab4ff', '#dff4ff', '#8ad8ff'], ring: T >= 5, wings: T >= 7, T }; }
  if (mode === 'raid') D = { k: 'box', pal: ['#140c0e', '#3a2224', '#ff9a4a', '#ff5a1a'], trim: 0xffc83a, haft: 0x1a1012, gem: 0xff7a1a, kind: 'lava', glow: 2.0, back: 'fang', top: 'horns', inset: true, wings: true, big: 1.2 };
  if (mode === 'colo') D = { k: 'hex', pal: ['#b8ac98', '#f4efe4', '#ffffff', '#2ad8c8'], trim: 0xffc83a, haft: 0x8a5a2a, gem: 0x9afcec, kind: 'glass', glow: 1.3, back: 'trident', top: 'trident', inset: true, glassPal: ['#1a8a9a', '#6ae8e0', '#e8fffc', '#7af0e0'], wings: true, big: 1.15 };
  const S = (D.big || 1) * (1.3 + Math.min(t, 8) * 0.025), HL = HAFT_LEN.hammer, top = HM_BOT + HL, hy = top - 0.18, key = `hm${mode}${t}${D.T || ''}`;
  const trim = mat(D.trim, { metal: true, metalness: 0.65, rough: 0.25 }), trimD = mat(darken(D.trim, 0.55), { metal: true, metalness: 0.55, rough: 0.35 }), haftM = mat(D.haft, { std: true, rough: 0.6 });
  // haft like the greataxe: slim, collars, grip wrap at the origin with crossing straps, pommel spike
  A(haftM, strandGeo([[0, HM_BOT, 0], [0.005, HM_BOT + HL * 0.5, 0], [0, top - 0.05, 0]], 0.03, 0.026, 1, 8, 4));
  A(mat(mode === 'green' ? 0x2a6a3a : 0x3a2418), C.cyl(0.036, 0.036, 0.32, 8), [0, 0.06, 0]); for (let i = 0; i < 4; i++) A(trimD, C.tor(0.037, 0.007, 4, 10), [0, -0.08 + i * 0.09, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 3; i++) for (const k2 of [-1, 1]) A(mat(0x2a1810), C.box(0.012, 0.11, 0.01), [0, -0.04 + i * 0.09, 0.037], [0, 0, k2 * 0.6], 1, true);
  for (const y of [HM_BOT + 0.06, 0.32, 0.68, hy - 0.26]) { A(trim, C.cyl(0.045, 0.045, 0.05, 10), [0, y, 0]); A(trimD, C.cyl(0.05, 0.05, 0.016, 10), [0, y + 0.03, 0]); A(trimD, C.cyl(0.05, 0.05, 0.016, 10), [0, y - 0.03, 0]); }
  A(trim, C.cyl(0.05, 0.035, 0.08, 10), [0, HM_BOT - 0.02, 0]); A(trim, C.cone(0.035, 0.14, 6), [0, HM_BOT - 0.12, 0], [Math.PI, 0, 0]); if (D.gem) qbCab(A, trim, trimD, [0, 0.68, 0.045], D.gem, 0.022);
  // head: core block along x (striking face at +x), painted side plates front + back with raised insets, face plates with a cabochon
  const hw = 0.2 * S, hh = 0.15 * S, hd = 0.14 * S, x0 = 0.02;
  if (D.k === 'maul') { A(mat(0x7a5232, { std: true, rough: 0.8 }), C.cyl(hh, hh, hw * 2.2, 9), [0, hy, 0], [0, 0, Math.PI / 2]); for (const s of [-1, 1]) A(trimD, C.cyl(hh * 1.04, hh * 1.04, 0.04, 9), [s * hw * 0.9, hy, 0], [0, 0, Math.PI / 2]); }
  else if (D.k === 'burl') { A(mat(0x5a3a22, { std: true, rough: 0.85 }), C.ico(hh * 1.25, 1), [0, hy, 0], [0, 0, 0], [1.5, 1, 1]); for (let i = 0; i < 6; i++) A(mat(0x5a3a22, { std: true, rough: 0.85 }), C.ico(hh * 0.45, 0), [Math.cos(i * 1.1) * hw, hy + Math.sin(i * 2.3) * hh * 0.7, Math.sin(i * 1.1) * hd], [i, i, 0]); vineWrap(A, mode === 'green' ? mat(0x2a6a3a) : trimD, 0, hy - hh, hy + hh, hh * 1.3, 2); for (let i = 0; i < 8; i++) A(mode === 'green' ? mat(0x3ad87a) : trim, wleafGeo(), [Math.cos(i * 0.8) * hw * 1.1, hy + Math.sin(i * 1.7) * hh, Math.sin(i * 0.8) * hd * 1.2], [0, i * 0.8, i * 1.3], 1.1); }
  else {
    const seg = D.k === 'hex' ? 6 : D.k === 'sun' ? 16 : 4;
    A(trim, C.cyl(hh * 1.02, hh * 1.02, hw * 2.05, seg), [0, hy, 0], [0, 0, Math.PI / 2], [1, 1, D.k === 'box' ? 0.95 : 1]);
    const SP = [[-hw, hh * 0.85], [hw, hh * 0.85], [hw, -hh * 0.85], [-hw, -hh * 0.85]], sm = axPanelMat(key + 's', SP, D.pal, D.inset ? (D.kind === 'rust' ? 'rust' : 'plain') : D.kind, 0, 0.55), inP = scaleAbout(SP, 0.62), im = D.inset ? axPanelMat(key + 'i', inP, D.glassPal || D.pal, D.kind, D.glow || 0, D.kind === 'glass' ? 0.1 : 0.4) : null;
    for (const z of [1, -1]) { A(sm, ptsGeo(key + 'sp', SP, 0.02, 0.006), [0, hy, z * hd * 0.92], [0, z > 0 ? 0 : Math.PI, 0]); if (im) A(im, ptsGeo(key + 'ip', inP, 0.03, 0.004), [0, hy, z * hd * 0.98], [0, z > 0 ? 0 : Math.PI, 0]);
      for (const [x, y] of SP) A(trimD, C.ico(0.014, 0), [x * 0.9, hy + y * 0.9, z * hd * 1.02], [0, 0, 0], 1, true); }
    for (const s of [1, -1]) { A(trimD, C.cyl(hh * 1.12, hh * 1.12, 0.035, seg), [s * hw * 0.98, hy, 0], [0, 0, Math.PI / 2]); A(trim, C.cyl(hh * 0.95, hh * 0.95, 0.05, seg), [s * (hw + 0.03), hy, 0], [0, 0, Math.PI / 2]); } // trim bands + striking faces
    if (D.gem) { qbCab(A, trim, trimD, [0, hy, hd * 1.06], D.gem, 0.04); qbCab(A, trim, trimD, [0, hy, -hd * 1.06], D.gem, 0.04, true); }
    if (D.k === 'sun') for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; A(trim, C.cone(0.03, 0.1, 4), [hw + 0.06, hy + Math.cos(a) * hh * 1.1, Math.sin(a) * hh * 1.1], [a, 0, -Math.PI / 2], [1, 1, 0.5]); }
  }
  // back piece (on the -x side), top finial, wings
  const bx = -hw - 0.03;
  if (D.back === 'spike' || D.back === 'prong') { A(trim, C.cone(0.05, 0.26, 6), [bx - 0.12, hy, 0], [0, 0, Math.PI / 2]); if (D.back === 'prong') for (const k of [-1, 1]) A(trim, C.cone(0.025, 0.14, 4), [bx - 0.06, hy + k * 0.08, 0], [0, 0, Math.PI / 2 + k * 0.5], [1, 1, 0.5]); }
  else if (D.back === 'hook' || D.back === 'fluke' || D.back === 'fang') { A(D.back === 'fang' ? mat(0xf4ecd8) : trim, strandGeo([[0, 0, 0], [-0.12, 0.03, 0], [-0.22, -0.06, 0], [-0.2, -0.18, 0]], 0.05, 0.008, 0.6, 5, 8), [bx, hy + 0.04, 0]); if (D.back === 'fluke') for (const k of [-1, 1]) A(trim, C.cone(0.03, 0.12, 4), [bx - 0.08, hy - 0.04, k * 0.06], [k * 0.6, 0, Math.PI / 2], [1, 1, 0.5]); }
  else if (D.back === 'crescent') A(trim, crescentGeo(`hmbc${mode}`, 0.2, 0.15, 0.06, 2.4), [bx + 0.02, hy, 0], [0, Math.PI, 0]);
  else if (D.back === 'trident') { A(trim, C.box(0.12, 0.035, 0.035), [bx - 0.05, hy, 0]); for (const k of [-1, 0, 1]) A(trim, C.cone(0.022, k ? 0.12 : 0.17, 5), [bx - 0.16, hy + k * 0.06, 0], [0, 0, Math.PI / 2 + k * 0.25]); }
  const ty = hy + hh + 0.02;
  if (D.top === 'spike') A(trim, C.cone(0.04, 0.2, 6), [0, ty + 0.08, 0]);
  else if (D.top === 'flame') for (let i = -1; i <= 1; i++) A(i ? trim : mat(D.gem || 0xff5a1a, { metal: true, metalness: 0.4, rough: 0.3 }), wflameGeo(), [i * 0.04, ty - 0.02, 0], [0, 0, -i * 0.5], [1.5, 1.4 - Math.abs(i) * 0.4, 1.4]);
  else if (D.top === 'bolt') A(trim, wboltGeo(), [-0.04, ty - 0.03, 0], [0, 0, 0.1], [1.2, 1.5, 1.3]);
  else if (D.top === 'star') A(trim, star4Geo(), [0, ty + 0.08, 0], [0, 0, 0], 1.2);
  else if (D.top === 'leaf') for (let i = 0; i < 5; i++) A(mode === 'green' ? mat(0x3ad87a) : trim, wleafGeo(), [0, ty - 0.02, 0], [0, i * 1.26, 0.7], 1.3);
  else if (D.top === 'crystal') A(mat(0xdff4ff, { std: true, flat: true, emissive: 0x5ab4ff, ei: 1.2 }), C.oct(0.06), [0, ty + 0.1, 0], [0, 0.4, 0], [0.8, 2.6, 0.8]);
  else if (D.top === 'horns') wyrmHead(A, trim, mat(0x3a2a22, { metal: true, rough: 0.5 }), mat(0xffd040, { emissive: 0xffa020, ei: 2 }), [0, ty + 0.02, 0.03], 1.2, [-1.3, 0, 0], true);
  else if (D.top === 'trident') { for (const k of [-1, 0, 1]) A(trim, C.cone(0.024, k ? 0.16 : 0.22, 5), [k * 0.05, ty + 0.1 + (k ? 0 : 0.03), 0]); }
  if (D.wings) for (const k of [-1, 1]) A(trim, wingGeo('hmw', 0.45), [k * 0.04, hy - hh - 0.02, 0], [0, k > 0 ? 0 : Math.PI, -1.25]); // drooping wing guards under the head
  for (const sy of [1, -1]) for (const sx of [1, -1]) A(trim, strandGeo([[0, 0, 0], [sx * 0.05, sy * 0.02, 0], [sx * 0.07, sy * 0.07, 0], [sx * 0.04, sy * 0.09, 0], [sx * 0.025, sy * 0.06, 0]], 0.011, 0.004, 1, 4, 8), [0, hy - hh - 0.06 + (sy > 0 ? 0 : -0.05), 0.04], [0, 0, 0], 1, 'thin'); // neck filigree
  if (D.ring) { const R2 = X.pv([0, hy, 0]); R2.A(mat(0xe8f4ff, { emissive: 0x5ab4ff, ei: 1.6 }), C.tor(0.34, 0.01, 4, 34), [0, 0, 0], [Math.PI / 2, 0, 0], 1, true); R2.p.rotation.x = 0.5; X.spin(R2.p, 'y', 1.0); }
  if (mode === 'raid') for (let i = 0; i < 5; i++) A(mat(0x3a2a22, { metal: true }), C.cone(0.03, 0.1, 4), [0, hy - 0.4 - i * 0.12, 0], [0, 0, 0], [1, 1, 0.6]);
  if (mode === 'colo') { const V = X.pv([0, hy, hd * 1.1]); for (let k = 0; k < 2; k++) { const pts = []; for (let i = 0; i <= 10; i++) { const tt = i / 10, a = tt * Math.PI * 2.5 + k * Math.PI; pts.push([Math.cos(a) * (0.02 + tt * 0.08), Math.sin(a) * (0.02 + tt * 0.08), 0]); } V.A(mat(k ? 0x6ad8ff : 0x9afcec, { emissive: k ? 0x1a9ae8 : 0x2ad8c8, ei: 1.4 }), strandGeo(pts, 0.008, 0.014, 0.5, 4, 20), [0, 0, 0], [0, 0, 0], 1, true); } X.spin(V.p, 'z', -3.0); }
  return { y0: hy - 0.2, len: 0.4, r: 0.3, halo: [0, hy, 0, mode === 'raid' || mode === 'colo' ? 1.0 : 0.8] };
}
// ================= QUALITY BAR · ARCHER: COMPOSITE BOW + CROSSBOW (new) =================
HAFT_LEN.crossbow = 1.15; // stock length (butt to stirrup); the grip/trigger sits at y = 0
// composite limb texture: laminated horn belly / wood core / sinew back stripes along the limb, painted value gradient + tip darkening
function limbTex(key, c) {
  return paint(`limb${key}`, 32, 128, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, c[0]); g.addColorStop(0.3, c[0]); g.addColorStop(0.36, c[1]); g.addColorStop(0.64, c[1]); g.addColorStop(0.7, c[2]); g.addColorStop(1, c[2]); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const v = x.createLinearGradient(0, 0, 0, h); v.addColorStop(0, 'rgba(0,0,0,0.35)'); v.addColorStop(0.3, 'rgba(255,255,255,0.12)'); v.addColorStop(1, 'rgba(0,0,0,0.2)'); x.fillStyle = v; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(255,255,255,0.55)'; x.fillRect(w * 0.42, h * 0.2, 2, h * 0.3); x.strokeStyle = c[3]; x.lineWidth = 2; for (let y = 12; y < h; y += 22) { x.beginPath(); x.moveTo(w * 0.36, y); x.lineTo(w * 0.64, y + 6); x.stroke(); }
  }, (t) => { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; });
}
const limbMat = (key, c) => refMat('lm' + key, () => new THREE.MeshStandardMaterial({ map: limbTex(key, c), metalness: 0.25, roughness: 0.4, envMap: metalEnv(), envMapIntensity: 0.8 }));
// per tier: limb stripes [belly, core, back, ornament], riser palette, trim, inset kind, tip ornament, recurve depth
const BWQ = [
  { lc: ['#5a3a1e', '#8a6038', '#6a4a2a', '#3a2414'], pal: ['#4a2e18', '#8a6038', '#c89a62', '#3a2414'], trim: 0x5a5048, kind: 'rust', tip: 'none', rc: 0.0, gem: null },
  { lc: ['#d8ccb0', '#8a6038', '#4a3424', '#2a1a10'], pal: ['#3a3e46', '#8a9098', '#d8dce2', '#40444c'], trim: 0x6a6a72, kind: 'plain', tip: 'horn', rc: 0.05, gem: null },
  { lc: ['#e8dcc0', '#7a4a2a', '#3a2a1a', '#c8a050'], pal: ['#4a525c', '#b8c0ca', '#ffffff', '#3a3028'], trim: 0xc8a050, kind: 'engr', tip: 'cap', rc: 0.08, gem: 0xffa030, inset: true },
  { lc: ['#3a3a46', '#24242c', '#5a5a6a', '#b07aff'], pal: ['#1e1f26', '#4a4c5a', '#b8b8cc', '#b07aff'], trim: 0x9a9aa8, kind: 'runes', glow: 1.2, tip: 'blade', rc: 0.1, gem: 0xa060ff, inset: true },
  { lc: ['#6a2a1a', '#3a140c', '#c86a3a', '#ff6a1a'], pal: ['#4a1a10', '#a85a32', '#ffd0a0', '#ff6a1a'], trim: 0xffc83a, kind: 'lava', glow: 1.6, tip: 'flame', rc: 0.12, gem: 0xff4a1a, inset: true },
  { lc: ['#c8d0d8', '#6a727c', '#eef2f6', '#e8f6ff'], pal: ['#4a525c', '#c8d0d8', '#ffffff', '#e8f6ff'], trim: 0xe6e8ec, kind: 'glass', glow: 0.9, tip: 'bolt', rc: 0.12, gem: 0xe8f4ff, inset: true, glassPal: ['#8a96a4', '#e8eef4', '#ffffff', '#ffffff'] },
  { lc: ['#4a4e58', '#24262e', '#7a7e88', '#ff6a9a'], pal: ['#24262e', '#5e626c', '#d0d4dc', '#ff6a9a'], trim: 0xb08a50, kind: 'coral', glow: 1.3, tip: 'curl', rc: 0.14, gem: 0xff6a9a, inset: true, fins: true },
  { lc: ['#d8d4f0', '#6a668a', '#f4f2ff', '#c8a8ff'], pal: ['#5a567a', '#d0ccec', '#ffffff', '#c8a8ff'], trim: 0xffd25a, kind: 'glass', glow: 1.1, tip: 'star', rc: 0.14, gem: 0xb08aff, inset: true, glassPal: ['#5a4aa8', '#c0b0ff', '#ffffff', '#c8a8ff'], wings: true },
  { lc: ['#f4dca0', '#a8783a', '#fff4d8', '#d8202a'], pal: ['#8a5a2a', '#f0d098', '#fff8e8', '#ffd27a'], trim: 0xffb828, kind: 'filigree', glow: 0.8, tip: 'flame', rc: 0.16, gem: 0xd8202a, inset: true, wings: true, sun: true },
];
function bowFamily(t, mode) {
  let D = BWQ[t];
  if (mode === 'green' || mode === 'unique') D = { ...D, lc: mode === 'green' ? ['#3a6a2a', '#6a4a2a', '#2a8a4a', '#3ad87a'] : D.lc, pal: mode === 'green' ? (t >= 7 ? ['#123a20', '#4a9a5c', '#fff6c8', '#3ad87a'] : ['#1e4a2a', '#6aa878', '#e8fff0', '#3ad87a']) : D.pal, kind: 'leaf', glow: 0, tip: 'leaf', trim: mode === 'green' ? (t >= 7 ? 0xffd25a : 0x6a4a2a) : D.trim, inset: false, leafy: true, wings: t >= 5 };
  if (mode === 'blue') { const T = Math.max(3, t); D = { lc: ['#dff0ff', '#5ab4ff', '#ffffff', '#8ad8ff'], pal: ['#8a9ab0', '#e8f0f8', '#ffffff', '#8ad8ff'], trim: T >= 8 ? 0xfff0c8 : 0xe8eef8, kind: 'glass', glow: 1.2, tip: 'crystal', rc: 0.14, gem: 0x5ab4ff, inset: true, glassPal: T >= 8 ? ['#3a5ad8', '#bfe0ff', '#fffbe8', '#fff0c0'] : T >= 7 ? ['#4a3ab8', '#a89aff', '#f0ecff', '#c8b8ff'] : ['#1a5ad8', '#5ab4ff', '#dff4ff', '#8ad8ff'], ring: T >= 5, wings: T >= 7, T }; }
  if (mode === 'raid') D = { lc: ['#3a2224', '#140c0e', '#b8202a', '#ff5a1a'], pal: ['#140c0e', '#3a2224', '#ff9a4a', '#ff5a1a'], trim: 0xffc83a, kind: 'lava', glow: 2.0, tip: 'skull', rc: 0.16, gem: 0xff7a1a, inset: true, wings: true, fins: true };
  if (mode === 'colo') D = { lc: ['#f4efe4', '#b8ac98', '#2ad8c8', '#ffc83a'], pal: ['#b8ac98', '#f4efe4', '#ffffff', '#2ad8c8'], trim: 0xffc83a, kind: 'glass', glow: 1.3, tip: 'wave', rc: 0.16, gem: 0x9afcec, inset: true, glassPal: ['#1a8a9a', '#6ae8e0', '#e8fffc', '#7af0e0'], wings: true };
  return D;
}
function bowTip(A, trim, D, p, s, mode) { // ornament at a limb tip (s = +1 top / -1 bottom)
  const [x, y] = p, R = s > 0 ? 0 : Math.PI;
  if (D.tip === 'horn') A(mat(0xe8dcc0), C.cone(0.022, 0.09, 6), [x + 0.02, y + s * 0.03, 0], [0, 0, R - 0.6 * s]);
  else if (D.tip === 'cap') A(trim, C.cone(0.026, 0.08, 6), [x + 0.02, y + s * 0.03, 0], [0, 0, R - 0.5 * s]);
  else if (D.tip === 'blade') A(trim, C.cone(0.03, 0.16, 4), [x + 0.03, y + s * 0.05, 0], [0, 0, R - 0.7 * s], [1, 1, 0.4]);
  else if (D.tip === 'flame') A(trim, wflameGeo(), [x, y, 0], [0, 0, s > 0 ? -0.5 : Math.PI + 0.5], [1.4, 1.2, 1.2]);
  else if (D.tip === 'bolt') A(trim, wboltGeo(), [x - 0.02, y, 0], [0, 0, s > 0 ? 0.4 : Math.PI - 0.4], 1.0);
  else if (D.tip === 'curl') A(trim, strandGeo([[0, 0, 0], [0.06, s * 0.04, 0], [0.08, s * 0.1, 0], [0.04, s * 0.12, 0], [0.02, s * 0.08, 0]], 0.022, 0.006, 1, 5, 8), [x, y, 0]);
  else if (D.tip === 'star') A(trim, star4Geo(), [x + 0.02, y + s * 0.04, 0], [0, 0, 0], 0.7);
  else if (D.tip === 'leaf') for (const k of [-1, 0, 1]) A(mode === 'green' ? mat(0x3ad87a) : trim, wleafGeo(), [x, y, 0], [0, 0, (s > 0 ? -0.4 : Math.PI + 0.4) + k * 0.5], 1.0);
  else if (D.tip === 'crystal') A(mat(0xdff4ff, { std: true, flat: true, emissive: 0x5ab4ff, ei: 1.2 }), C.oct(0.035), [x + 0.02, y + s * 0.05, 0], [0, 0, -0.5 * s], [0.7, 2.4, 0.7]);
  else if (D.tip === 'skull') wyrmHead(A, trim, mat(0x3a2a22, { metal: true, rough: 0.5 }), mat(0xffd040, { emissive: 0xffa020, ei: 2 }), [x + 0.02, y + s * 0.05, 0], 0.9, [s > 0 ? -Math.PI / 2 : Math.PI / 2, 0, 0]);
  else if (D.tip === 'wave') A(trim, strandGeo([[0, 0, 0], [0.08, s * 0.02, 0], [0.1, s * 0.08, 0], [0.06, s * 0.1, 0], [0.04, s * 0.07, 0]], 0.03, 0.008, 1, 5, 8), [x, y, 0]);
}
function bowQB(t, A, M, mode, X) {
  const D = bowFamily(t, mode), key = `bw${mode}${t}${D.T || ''}`, lm = limbMat(key, D.lc);
  const trim = mat(D.trim, { metal: true, metalness: 0.65, rough: 0.25 }), trimD = mat(darken(D.trim, 0.55), { metal: true, metalness: 0.55, rough: 0.35 });
  const gx = -0.06, gy = 0.45, rc = D.rc, reach = 0.72 + t * 0.012;
  const tips = [];
  for (const s of [-1, 1]) { // recurved composite limb: belly bends back, tip sweeps forward (rc)
    const P = [[gx, gy + s * 0.1], [gx - 0.1, gy + s * reach * 0.42], [gx - 0.1 + rc * 0.2, gy + s * reach * 0.78], [gx + 0.02 + rc * 0.6, gy + s * reach * 0.96], [gx + 0.08 + rc, gy + s * reach * 1.0]];
    A(lm, strandGeo(P.map(([x, y]) => [x, y, 0]), 0.042, 0.018, 0.55, 6, 16)); tips.push(P[4]);
    A(trimD, C.cyl(0.044, 0.044, 0.03, 8), [P[1][0], P[1][1], 0]); A(trimD, C.cyl(0.032, 0.032, 0.025, 8), [P[3][0], P[3][1], 0], [0, 0, -s * 0.8]); // limb bands
    bowTip(A, trim, D, P[4], s, mode);
    if (D.fins) for (let i = 0; i < 3; i++) A(trim, C.cone(0.016, 0.07, 4), [P[1][0] - 0.03 - i * 0.005, P[1][1] + s * (i * 0.08 - 0.05), 0], [0, 0, Math.PI / 2], [1, 1, 0.5]);
    if (D.wings) A(trim, wingGeo('bww', 0.4), [gx - 0.05, gy + s * 0.16, -0.01], [0, Math.PI, s > 0 ? -0.6 : Math.PI + 0.6]);
    if (D.leafy) vineWrap(A, mode === 'green' ? mat(0x2a6a3a) : trimD, gx - 0.08, gy + s * 0.12, gy + s * reach * 0.8, 0.02, 2);
  }
  // riser: painted layered plate on the back of the grip with raised inset + cabochon, grip wrap with crossing straps, arrow shelf
  const RP = [[0.0, 0.2], [0.05, 0.12], [0.05, -0.12], [0.0, -0.2], [-0.07, -0.1], [-0.08, 0.1]], rk = scaleAbout(RP, 1.15);
  A(trimD, ptsGeo(key + 'rr', rk, 0.06, 0.01), [gx - 0.04, gy, 0]); A(axPanelMat(key + 'rp', RP, D.pal, D.inset ? 'plain' : D.kind, 0, 0.5), ptsGeo(key + 'rp', RP, 0.075, 0.01), [gx - 0.04, gy, 0]);
  if (D.inset) A(axPanelMat(key + 'ri', scaleAbout(RP, 0.6), D.glassPal || D.pal, D.kind, D.glow || 0, D.kind === 'glass' ? 0.1 : 0.4), ptsGeo(key + 'ri', scaleAbout(RP, 0.6), 0.095, 0.006), [gx - 0.04, gy, 0]);
  if (D.sun) { A(trim, C.cyl(0.12, 0.12, 0.03, 16), [gx - 0.06, gy, -0.02], [Math.PI / 2, 0, 0]); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; A(trim, C.cone(0.022, 0.08, 4), [gx - 0.06 + Math.cos(a) * 0.15, gy + Math.sin(a) * 0.15, -0.02], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); } }
  A(mat(mode === 'green' ? 0x2a6a3a : 0x3a2418), C.cyl(0.048, 0.048, 0.2, 8), [gx, gy, 0]); for (let i = 0; i < 2; i++) for (const k2 of [-1, 1]) A(mat(0x1e120c), C.box(0.01, 0.08, 0.008), [gx, gy - 0.04 + i * 0.08, 0.047], [0, 0, k2 * 0.6], 1, true);
  for (const y of [gy - 0.11, gy + 0.11]) A(trim, C.cyl(0.052, 0.052, 0.025, 8), [gx, y, 0]);
  if (D.gem) qbCab(A, trim, trimD, [gx - 0.06, gy, 0.05], D.gem, 0.03);
  A(trimD, C.box(0.04, 0.02, 0.03), [gx + 0.035, gy + 0.1, 0]); // arrow shelf
  // string between the tips (glowing on higher tiers)
  const [a, b] = tips, L = Math.hypot(b[0] - a[0], b[1] - a[1]), SP = X.pv([0, 0, 0]); X.str = { p: SP.p, a, b, c: D.glow ? 0xfff8e8 : 0xe8dcc0 }; SP.A(D.glow ? mat(0xfff8e8, { emissive: new THREE.Color(D.pal[3]).getHex(), ei: 0.9 }) : mat(0xe8dcc0), C.cyl(0.005, 0.005, L, 3), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0], [0, 0, -Math.atan2(b[0] - a[0], b[1] - a[1])], 1, true);
  if (D.ring) { const R2 = X.pv([gx - 0.04, gy, 0]); R2.A(mat(0xe8f4ff, { emissive: 0x5ab4ff, ei: 1.6 }), C.tor(0.16, 0.01, 4, 26), [0, 0, 0], [0, 0, 0], 1, true); X.spin(R2.p, 'x', 1.2); }
  return { y0: -0.3, len: 1.5, r: 0.12, halo: [gx - 0.05, gy, 0, 0.6] };
}
// CROSSBOW: stock along +y (butt below the grip, stirrup at the front), prod across x near the front, string to the latch, bolt on the rail
function crossbowQB(t, A, M, mode, X) {
  const D = bowFamily(t, mode), key = `cb${mode}${t}${D.T || ''}`, lm = limbMat(key + 'p', D.lc);
  const trim = mat(D.trim, { metal: true, metalness: 0.65, rough: 0.25 }), trimD = mat(darken(D.trim, 0.55), { metal: true, metalness: 0.55, rough: 0.35 });
  const wood = mat(mode === 'green' ? 0x5a4a2a : t >= 6 ? 0x2a1a24 : 0x6a4a2c, { std: true, rough: 0.6 }), fy = 0.78, span = 0.36 + t * 0.015;
  // stock: painted side plates over a wooden body, butt, grip with crossing straps, trigger
  const SP = [[-0.03, -0.32], [0.03, -0.32], [0.05, -0.12], [0.035, 0.1], [0.03, 0.88], [-0.03, 0.88], [-0.035, 0.1], [-0.06, -0.12]];
  A(wood, ptsGeo(key + 'st', SP, 0.06, 0.012)); A(axPanelMat(key + 'sp', scaleAbout(SP, 0.82), D.pal, D.inset ? 'plain' : D.kind, D.inset ? 0 : D.glow || 0, 0.5), ptsGeo(key + 'sp', scaleAbout(SP, 0.82), 0.094, 0.006));
  if (D.inset) A(axPanelMat(key + 'si', [[-0.016, 0.2], [0.016, 0.2], [0.016, 0.66], [-0.016, 0.66]], D.glassPal || D.pal, D.kind, D.glow || 0, 0.2), ptsGeo(key + 'si', [[-0.016, 0.2], [0.016, 0.2], [0.016, 0.66], [-0.016, 0.66]], 0.11, 0.004));
  A(trimD, C.box(0.08, 0.06, 0.08), [0, -0.34, 0]); A(trim, C.box(0.085, 0.02, 0.085), [0, -0.3, 0]); // butt plate
  A(mat(0x3a2418), C.cyl(0.038, 0.038, 0.16, 8), [0, -0.02, -0.06], [0.3, 0, 0]); for (const k2 of [-1, 1]) A(mat(0x1e120c), C.box(0.01, 0.08, 0.008), [0, -0.02, -0.02], [0, 0, k2 * 0.6], 1, true); // pistol grip
  A(trimD, C.box(0.012, 0.05, 0.03), [0, 0.06, -0.05], [0.4, 0, 0]); A(trimD, C.tor(0.03, 0.006, 4, 10, Math.PI), [0, 0.06, -0.04], [0, Math.PI / 2, 0]); // trigger + guard
  for (const y of [0.12, 0.45, 0.72]) { A(trim, C.box(0.075, 0.025, 0.075), [0, y, 0]); for (const k2 of [-1, 1]) A(trimD, C.ico(0.01, 0), [k2 * 0.03, y, 0.04], [0, 0, 0], 1, true); }
  // prod: two recurved painted limbs across x + a front block, tips with the family ornament
  A(trim, C.box(0.12, 0.08, 0.08), [0, fy, 0]); if (D.gem) qbCab(A, trim, trimD, [0, fy, 0.045], D.gem, 0.03);
  const tips = [];
  for (const s of [-1, 1]) { const P = [[s * 0.05, fy], [s * span * 0.5, fy + 0.04], [s * span * 0.85, fy - 0.02], [s * span, fy - 0.08 - D.rc * 0.5]]; A(lm, strandGeo(P.map(([x, y]) => [x, y, 0]), 0.034, 0.016, 0.5, 6, 12)); tips.push(P[3]); bowTip(A, trim, D, [P[3][0], P[3][1]], s, mode);
    if (D.wings) A(trim, wingGeo('cbw', 0.38), [s * 0.06, fy + 0.02, -0.02], [0, s > 0 ? 0 : Math.PI, 0.3]); if (D.fins) A(trim, C.cone(0.016, 0.07, 4), [s * span * 0.6, fy + 0.07, 0], [0, 0, -s * 0.3], [1, 1, 0.5]); }
  // string (tips -> latch) + bolt on the rail + stirrup
  const latch = [0, 0.3]; for (const tp of tips) { const L = Math.hypot(tp[0] - latch[0], tp[1] - latch[1]); A(D.glow ? mat(0xfff8e8, { emissive: new THREE.Color(D.pal[3]).getHex(), ei: 0.9 }) : mat(0xe8dcc0), C.cyl(0.004, 0.004, L, 3), [(tp[0] + latch[0]) / 2, (tp[1] + latch[1]) / 2, 0.04], [0, 0, -Math.atan2(tp[0] - latch[0], tp[1] - latch[1])], 1, true); }
  A(mat(0x5a3a22), C.cyl(0.008, 0.008, 0.6, 4), [0, 0.6, 0.045]); A(trim, C.cone(0.016, 0.06, 4), [0, 0.93, 0.045]); for (const k2 of [-1, 1]) A(mat(mode === 'green' ? 0x3ad87a : 0xe8e0d0), C.box(0.02, 0.05, 0.003), [k2 * 0.012, 0.32, 0.045], [0, 0, k2 * 0.3], 1, true); // bolt
  A(trimD, C.tor(0.05, 0.01, 4, 12), [0, 0.96, 0], [0, 0, 0], [1, 1.3, 1]); // stirrup
  if (D.leafy) vineWrap(A, mode === 'green' ? mat(0x2a6a3a) : trimD, 0, -0.2, 0.7, 0.045, 3);
  if (D.ring) { const R2 = X.pv([0, fy, 0]); R2.A(mat(0xe8f4ff, { emissive: 0x5ab4ff, ei: 1.6 }), C.tor(0.2, 0.01, 4, 26), [0, 0, 0], [Math.PI / 2, 0, 0], 1, true); X.spin(R2.p, 'y', 1.2); }
  return { y0: 0.3, len: 0.7, r: 0.2, halo: [0, fy, 0, 0.6] };
}
// ================= QUALITY BAR · MAGE: STAFF + WAND (new) =================
HAFT_LEN.staff = 2.0; HAFT_LEN.wand = 0.62; // the grip stays at y = 0 (staff: gripped about a third of the way up)
// per tier: head plate outline (right half, mirrored), palette, trim, shaft, orb colour, inset kind, extras
const STQ = [
  { W: null, pal: ['#4a2e18', '#8a6038', '#c89a62', '#3a2414'], trim: 0x5a5048, shaft: 0x6a4a2a, orb: null, kind: 'rust' },
  { W: [[0.03, -0.06], [0.1, 0.0], [0.12, 0.14], [0.06, 0.24], [0.03, 0.12]], pal: ['#3a3e46', '#8a9098', '#d8dce2', '#40444c'], trim: 0x6a6a72, shaft: 0x5a3a22, orb: 0xdff0ff, kind: 'plain' },
  { W: [[0.03, -0.08], [0.14, -0.02], [0.2, 0.14], [0.16, 0.3], [0.1, 0.36], [0.12, 0.22], [0.06, 0.08]], pal: ['#4a525c', '#b8c0ca', '#ffffff', '#3a3028'], trim: 0xc8a050, shaft: 0x4a2a1a, orb: 0xffb040, kind: 'engr', inset: true },
  { W: [[0.03, -0.08], [0.16, -0.04], [0.24, 0.1], [0.16, 0.16], [0.22, 0.3], [0.1, 0.4], [0.08, 0.2]], pal: ['#1e1f26', '#4a4c5a', '#b8b8cc', '#b07aff'], trim: 0x9a9aa8, shaft: 0x2a2a30, orb: 0xb07aff, kind: 'runes', glow: 1.2, inset: true, crystal: true },
  { W: [[0.03, -0.08], [0.12, -0.04], [0.16, 0.06], [0.24, 0.04], [0.2, 0.16], [0.28, 0.22], [0.18, 0.3], [0.2, 0.42], [0.08, 0.34], [0.06, 0.16]], pal: ['#4a1a10', '#a85a32', '#ffd0a0', '#ff6a1a'], trim: 0xffc83a, shaft: 0x2a1a14, orb: 0xff6a1a, kind: 'lava', glow: 1.6, inset: true, top: 'flame' },
  { W: [[0.03, -0.08], [0.16, 0.0], [0.12, 0.08], [0.24, 0.14], [0.16, 0.2], [0.28, 0.34], [0.12, 0.3], [0.08, 0.16]], pal: ['#4a525c', '#c8d0d8', '#ffffff', '#e8f6ff'], trim: 0xe6e8ec, shaft: 0x3a3a44, orb: 0xe8f8ff, kind: 'glass', glow: 0.9, inset: true, glassPal: ['#8a96a4', '#e8eef4', '#ffffff', '#ffffff'], top: 'bolt', sparks: true },
  { W: [[0.03, -0.08], [0.18, -0.02], [0.26, 0.12], [0.24, 0.3], [0.14, 0.4], [0.18, 0.28], [0.14, 0.16], [0.06, 0.12]], pal: ['#24262e', '#5e626c', '#d0d4dc', '#ff6a9a'], trim: 0xb08a50, shaft: 0x2a1a24, orb: 0xff8ab0, kind: 'coral', glow: 1.3, inset: true, curls: true },
  { W: [[0.03, -0.06], [0.12, 0.0], [0.28, 0.12], [0.3, 0.3], [0.2, 0.46], [0.18, 0.3], [0.1, 0.16]], pal: ['#5a567a', '#d0ccec', '#ffffff', '#c8a8ff'], trim: 0xffd25a, shaft: 0x2a2440, orb: 0xc8b0ff, kind: 'glass', glow: 1.1, inset: true, glassPal: ['#5a4aa8', '#c0b0ff', '#ffffff', '#c8a8ff'], top: 'star', rings: true, crystal: true },
  { W: [[0.03, -0.08], [0.2, -0.02], [0.34, 0.14], [0.34, 0.34], [0.22, 0.5], [0.2, 0.32], [0.1, 0.16]], pal: ['#8a5a2a', '#f0d098', '#fff8e8', '#ffd27a'], trim: 0xffb828, shaft: 0x5a1a14, orb: 0xffd070, kind: 'filigree', glow: 0.8, inset: true, top: 'flame', sun: true },
];
function staffFamily(t, mode) {
  let D = STQ[t];
  if (mode === 'green' || mode === 'unique') D = { ...D, W: [[0.03, -0.06], [0.14, 0.04], [0.2, 0.2], [0.14, 0.36], [0.06, 0.2]], pal: mode === 'green' ? (t >= 7 ? ['#123a20', '#4a9a5c', '#fff6c8', '#3ad87a'] : ['#1e4a2a', '#6aa878', '#e8fff0', '#3ad87a']) : D.pal, kind: 'leaf', glow: 0, inset: false, leafy: true, orb: mode === 'green' ? 0xb8ffc8 : D.orb || 0xffffff, trim: mode === 'green' ? (t >= 7 ? 0xffd25a : 0x6a4a2a) : D.trim, top: t >= 7 ? 'bloom' : null, extra: t >= 5 };
  if (mode === 'blue') { const T = Math.max(3, t); D = { W: [[0.03, -0.08], [0.16, 0.0], [0.26, 0.16], [0.22, 0.36], [0.1, 0.46], [0.12, 0.26], [0.06, 0.12]], pal: ['#8a9ab0', '#e8f0f8', '#ffffff', '#8ad8ff'], trim: T >= 8 ? 0xfff0c8 : 0xe8eef8, shaft: 0x1a2a5a, orb: T >= 8 ? 0xfff4d0 : T >= 7 ? 0xc8b8ff : 0x8ad8ff, kind: 'glass', glow: 1.2, inset: true, glassPal: T >= 8 ? ['#3a5ad8', '#bfe0ff', '#fffbe8', '#fff0c0'] : T >= 7 ? ['#4a3ab8', '#a89aff', '#f0ecff', '#c8b8ff'] : ['#1a5ad8', '#5ab4ff', '#dff4ff', '#8ad8ff'], crystal: true, rings: T >= 5, orbit: T >= 7, T }; }
  if (mode === 'raid') D = { W: [[0.03, -0.08], [0.16, 0.06], [0.3, 0.02], [0.24, 0.16], [0.36, 0.24], [0.22, 0.3], [0.28, 0.46], [0.1, 0.36], [0.06, 0.16]], pal: ['#140c0e', '#3a2224', '#ff9a4a', '#ff5a1a'], trim: 0xffc83a, shaft: 0x1a1012, orb: 0xff7a1a, kind: 'lava', glow: 2.0, inset: true, top: 'horns' };
  if (mode === 'colo') D = { W: [[0.03, -0.08], [0.18, 0.0], [0.28, 0.16], [0.26, 0.36], [0.14, 0.46], [0.14, 0.28], [0.06, 0.14]], pal: ['#b8ac98', '#f4efe4', '#ffffff', '#2ad8c8'], trim: 0xffc83a, shaft: 0x8a5a2a, orb: 0x9afcec, kind: 'glass', glow: 1.3, inset: true, glassPal: ['#1a8a9a', '#6ae8e0', '#e8fffc', '#7af0e0'], top: 'trident', rings: true };
  return D;
}
// the focus head: mirrored layered painted plates cradling an orb or crystal, collar, finial, rings
function focusHead(A, X, D, key, hy, S, mode) {
  const trim = mat(D.trim, { metal: true, metalness: 0.65, rough: 0.25 }), trimD = mat(darken(D.trim, 0.55), { metal: true, metalness: 0.55, rough: 0.35 });
  A(trim, C.cyl(0.06 * S, 0.045 * S, 0.12 * S, 10), [0, hy - 0.06 * S, 0]); A(trimD, C.cyl(0.066 * S, 0.066 * S, 0.02 * S, 10), [0, hy - 0.01 * S, 0]);
  for (const sy of [1, -1]) for (const sx of [1, -1]) A(trim, strandGeo([[0, 0, 0], [sx * 0.05, sy * 0.02, 0], [sx * 0.07, sy * 0.07, 0], [sx * 0.04, sy * 0.09, 0], [sx * 0.025, sy * 0.06, 0]], 0.011, 0.004, 1, 4, 8), [0, hy - 0.08 * S, 0.05 * S], [0, 0, 0], S, 'thin');
  if (!D.W) { A(mat(0x7a5232, { std: true, rough: 0.8 }), C.ico(0.08 * S, 1), [0.02, hy + 0.06 * S, 0], [0.5, 0.3, 0], [1, 1.3, 1]); A(mat(0xe8dcc0), strandGeo([[0, 0, 0], [0.04, -0.08, 0.02], [0.05, -0.18, 0.04]], 0.02, 0.008, 0.3, 4, 6), [0.06, hy + 0.02, 0.03], [0, 0, 0], S); return { oy: hy + 0.06 * S }; }
  const W = D.W.map(([x, y]) => [x * S, y * S]), rim = scaleAbout(W, 1.12, 0.006, 0), pm = axPanelMat(key + 'w', W, D.pal, D.inset ? 'plain' : D.kind, D.inset ? 0 : D.glow || 0, D.leafy ? 0.1 : 0.55);
  const inW = D.inset ? scaleAbout(W, 0.55) : null, im = inW ? axPanelMat(key + 'wi', inW, D.glassPal || D.pal, D.kind, D.glow || 0, D.kind === 'glass' ? 0.1 : 0.4) : null;
  for (const s of [1, -1]) { const R = [0, s > 0 ? 0 : Math.PI, 0];
    A(trimD, ptsGeo(key + 'wr', rim, 0.03, 0.008), [0, hy, 0], R); A(pm, ptsGeo(key + 'wc', W, 0.044, 0.01), [0, hy, 0], R); if (im) A(im, ptsGeo(key + 'wn', inW, 0.082, 0.006), [0, hy, 0], R);
    W.forEach((p, i) => { if (i % 2) return; A(trimD, C.ico(0.01 * S, 0), [s * p[0] * 1.02, hy + p[1] * 1.02, 0.024], [0, 0, 0], 1, true); }); }
  if (D.extra) for (const s of [1, -1]) A(pm, ptsGeo(key + 'wc', W, 0.044, 0.01), [0, hy - 0.1 * S, -0.02], [0, s > 0 ? 0 : Math.PI, -0.5], 0.6); // second smaller plate pair (tier growth)
  if (D.curls) for (const s of [1, -1]) A(trim, strandGeo([[0, 0, 0], [s * 0.08, 0.04, 0], [s * 0.12, -0.04, 0], [s * 0.08, -0.1, 0], [s * 0.04, -0.06, 0]], 0.024, 0.006, 1, 5, 8), [s * 0.14 * S, hy + 0.02, 0], [0, 0, 0], S);
  if (D.sun) { A(trim, C.cyl(0.24 * S, 0.24 * S, 0.02, 24), [0, hy + 0.2 * S, -0.04], [Math.PI / 2, 0, 0]); for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; A(trim, C.cone(0.025 * S, (i % 2 ? 0.07 : 0.12) * S, 4), [Math.cos(a) * 0.3 * S, hy + 0.2 * S + Math.sin(a) * 0.3 * S, -0.04], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); } }
  // focus: orb (emissive, white glint) or crystal, set between the plates; prongs hold it
  const oy = hy + 0.2 * S, oc = D.orb;
  if (D.crystal) A(mat(oc, { std: true, flat: true, emissive: oc, ei: 1.3, rough: 0.1 }), C.oct(0.08 * S), [0, oy, 0], [0, 0.4, 0], [0.8, 1.9, 0.8]);
  else { A(mat(oc, { std: true, emissive: oc, ei: D.leafy ? 0.6 : 1.2, rough: 0.1 }), C.sph(0.085 * S, 16, 12), [0, oy, 0]); A(mat(0xffffff, { emissive: 0xffffff, ei: 1 }), C.sph(0.022 * S, 6, 4), [-0.03 * S, oy + 0.035 * S, 0.06 * S], [0, 0, 0], 1, true); }
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; A(trim, strandGeo([[0, 0, 0], [Math.cos(a) * 0.06, 0.06, Math.sin(a) * 0.06], [Math.cos(a) * 0.05, 0.14, Math.sin(a) * 0.05]], 0.012, 0.004, 1, 4, 6), [0, oy - 0.1 * S, 0], [0, 0, 0], S); }
  const ty = oy + 0.14 * S;
  if (D.top === 'flame') for (let i = -1; i <= 1; i++) A(i ? trim : mat(D.orb, { metal: true, metalness: 0.4, rough: 0.3 }), wflameGeo(), [i * 0.03 * S, ty - 0.03, 0], [0, 0, -i * 0.5], [1.3 * S, (1.2 - Math.abs(i) * 0.3) * S, 1.2]);
  else if (D.top === 'bolt') A(trim, wboltGeo(), [-0.04 * S, ty - 0.03, 0], [0, 0, 0.1], 1.1 * S);
  else if (D.top === 'star') A(trim, star4Geo(), [0, ty + 0.04, 0], [0, 0, 0], 1.0 * S);
  else if (D.top === 'bloom') for (let i = 0; i < 6; i++) A(mode === 'green' ? mat(0x3ad87a) : trim, wleafGeo(), [0, oy, 0], [0, i * 1.05, 1.3], 1.3 * S);
  else if (D.top === 'horns') wyrmHead(A, trim, mat(0x3a2a22, { metal: true, rough: 0.5 }), mat(0xffd040, { emissive: 0xffa020, ei: 2 }), [0, ty, 0.03], 1.1 * S, [-0.6, 0, 0], true);
  else if (D.top === 'trident') for (const k of [-1, 0, 1]) A(trim, C.cone(0.02 * S, (k ? 0.14 : 0.2) * S, 5), [k * 0.05 * S, ty + 0.05, 0]);
  if (D.rings) { const R2 = X.pv([0, oy, 0]); R2.A(mat(0xe8f4ff, { emissive: new THREE.Color((D.glassPal || D.pal)[3]).getHex(), ei: 1.6 }), C.tor(0.15 * S, 0.008, 4, 26), [0, 0, 0], [Math.PI / 2, 0, 0], 1, true); R2.p.rotation.x = 0.7; X.spin(R2.p, 'y', 1.2); }
  if (D.orbit) { const O = X.pv([0, oy, 0]); for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2; O.A(mat(0xdff4ff, { std: true, flat: true, emissive: 0x5ab4ff, ei: 1.0 }), C.oct(0.022 * S), [Math.cos(a) * 0.24 * S, 0, Math.sin(a) * 0.24 * S], [0, a, 0], [0.7, 2.2, 0.7], true); } X.spin(O.p, 'y', -0.8); }
  if (D.sparks && X) { const n = 8, geo = new THREE.BufferGeometry(), arr = new Float32Array(n * 3); for (let i = 0; i < n; i++) arr.set([Math.sin(i * 2.3) * 0.12 * S, oy + Math.cos(i * 1.7) * 0.12 * S, Math.cos(i * 2.9) * 0.06], i * 3); geo.setAttribute('position', new THREE.BufferAttribute(arr, 3)); X.pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: oc, map: sparkleSprite(), size: 0.07, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); }
  return { oy };
}
function staffQB(t, A, M, mode, X) {
  const D = staffFamily(t, mode), key = `stq${mode}${t}${D.T || ''}`, bot = -0.85, top = bot + HAFT_LEN.staff, S = 1.25 + t * 0.03;
  const trim = mat(D.trim, { metal: true, metalness: 0.65, rough: 0.25 }), trimD = mat(darken(D.trim, 0.55), { metal: true, metalness: 0.55, rough: 0.35 });
  A(mat(D.shaft || 0x5a3a22, { std: true, rough: 0.6 }), strandGeo([[0, bot, 0], [0.012, bot + 0.6, 0.01], [-0.01, bot + 1.3, -0.01], [0, top - 0.1, 0]], 0.04, 0.032, 1, 8, 10, t >= 2 ? 10 : 0));
  A(mat(mode === 'green' ? 0x2a6a3a : 0x3a2418), C.cyl(0.046, 0.046, 0.26, 8), [0, 0.0, 0]); for (let i = 0; i < 3; i++) for (const k2 of [-1, 1]) A(mat(0x1e120c), C.box(0.01, 0.08, 0.008), [0, -0.06 + i * 0.07, 0.046], [0, 0, k2 * 0.6], 1, true);
  for (const y of [bot + 0.04, -0.15, 0.15, 0.55]) { A(trim, C.cyl(0.05, 0.05, 0.04, 10), [0, y, 0]); A(trimD, C.cyl(0.055, 0.055, 0.012, 10), [0, y + 0.025, 0]); A(trimD, C.cyl(0.055, 0.055, 0.012, 10), [0, y - 0.025, 0]); }
  A(trim, C.cone(0.04, 0.12, 6), [0, bot - 0.06, 0], [Math.PI, 0, 0]);
  if (D.leafy) vineWrap(A, mode === 'green' ? mat(0x2a6a3a) : trimD, 0, 0.3, top - 0.1, 0.048, 4);
  if (mode === 'green' || mode === 'unique') for (let i = 0; i < 3; i++) A(mode === 'green' ? mat(0x3ad87a) : trim, wleafGeo(), [0.04, 0.5 + i * 0.25, 0.02], [0, i * 2, -0.8], 1.1);
  const { oy } = focusHead(A, X, D, key, top, S, mode);
  return { y0: oy - 0.15, len: 0.3, r: 0.2, halo: [0, oy, 0, 0.7] };
}
function wandQB(t, A, M, mode, X) {
  const D = staffFamily(t, mode), key = `wdq${mode}${t}${D.T || ''}`, top = HAFT_LEN.wand - 0.12, S = 0.62 + t * 0.015;
  const trim = mat(D.trim, { metal: true, metalness: 0.65, rough: 0.25 }), trimD = mat(darken(D.trim, 0.55), { metal: true, metalness: 0.55, rough: 0.35 });
  A(mat(D.shaft || 0x5a3a22, { std: true, rough: 0.5 }), C.cyl(0.022, 0.03, top + 0.1, 8), [0, (top - 0.1) / 2, 0]); // tapered rod
  A(mat(mode === 'green' ? 0x2a6a3a : 0x3a2418), C.cyl(0.034, 0.034, 0.16, 8), [0, 0.0, 0]); for (let i = 0; i < 2; i++) for (const k2 of [-1, 1]) A(mat(0x1e120c), C.box(0.008, 0.06, 0.006), [0, -0.03 + i * 0.06, 0.034], [0, 0, k2 * 0.6], 1, true);
  for (const y of [-0.09, 0.09, top * 0.6]) { A(trim, C.cyl(0.036, 0.036, 0.03, 10), [0, y, 0]); A(trimD, C.cyl(0.04, 0.04, 0.008, 10), [0, y + 0.018, 0]); }
  A(trim, C.sph(0.035, 10, 8), [0, -0.13, 0]); if (D.orb) qbCab(A, trim, trimD, [0, -0.13, 0.03], D.orb, 0.016);
  if (D.leafy) vineWrap(A, mode === 'green' ? mat(0x2a6a3a) : trimD, 0, 0.1, top - 0.04, 0.03, 2);
  const { oy } = focusHead(A, X, D, key, top, S, mode);
  return { y0: oy - 0.1, len: 0.2, r: 0.12, halo: [0, oy, 0, 0.45] };
}

// ---------- detail kit for the older legendaries + named ultras (keeps each design, adds the quality-bar detail layer) ----------
// strapped grip + filigree collars, prong-set cabochon + studs at the head, a socket ring with curls, hanging charm/tassel, inner sparkles
function enrichLegend(style, type, fx, A, X) {
  const P = style === 'raid' ? [0xffc83a, 0x5a1a10, 0xff7a1a] : style === 'colo' ? [0xffc83a, 0x8a5a2a, 0x7af0e0] : [0xe8eef8, 0x2a3a7a, 0x8ad8ff];
  const trim = mat(P[0], { metal: true, metalness: 0.65, rough: 0.25 }), trimD = mat(darken(P[0], 0.55), { metal: true, metalness: 0.55, rough: 0.35 }), strap = mat(0x1e120c);
  const bow = type === 'bow', gx = bow ? -0.06 : 0, gy = bow ? 0.45 : type === 'staff' ? 0.75 : 0.04, h = fx.halo || [gx, fx.y0 + fx.len * 0.5, 0, 0.6];
  // grip: crossing straps + collars with filigree curls
  for (let i = 0; i < 3; i++) for (const k of [-1, 1]) A(strap, C.box(0.01, 0.075, 0.008), [gx, gy - 0.07 + i * 0.07, 0.05], [0, 0, k * 0.6], 1, true);
  for (const dy of [-0.13, 0.13]) { A(trim, C.cyl(0.054, 0.054, 0.03, 10), [gx, gy + dy, 0]); A(trimD, C.cyl(0.06, 0.06, 0.01, 10), [gx, gy + dy + Math.sign(dy) * 0.02, 0]); }
  for (const k of [-1, 1]) A(trim, strandGeo([[0, 0, 0], [k * 0.05, 0.02, 0], [k * 0.07, 0.07, 0], [k * 0.04, 0.09, 0], [k * 0.025, 0.06, 0]], 0.011, 0.004, 1, 4, 8), [gx, gy + 0.14, 0.04], [0, 0, 0], 1, 'thin');
  // head: socket ring with studs, prong-set cabochon, curls under the head
  const hy = bow ? gy : h[1], hx = bow ? gx - 0.06 : h[0], sock = bow ? gy : hy - (fx.r || 0.2) - 0.04;
  if (!bow) { A(trim, C.cyl(0.06, 0.06, 0.04, 10), [0, sock, 0]); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; A(trimD, C.ico(0.012, 0), [Math.cos(a) * 0.062, sock, Math.sin(a) * 0.062], [0, 0, 0], 1, true); } for (const k of [-1, 1]) A(trim, strandGeo([[0, 0, 0], [k * 0.06, -0.02, 0], [k * 0.09, -0.07, 0], [k * 0.05, -0.1, 0], [k * 0.03, -0.07, 0]], 0.013, 0.004, 1, 4, 8), [0, sock - 0.01, 0.04], [0, 0, 0], 1, 'thin'); }
  qbCab(A, trim, trimD, [bow ? gx - 0.075 : 0, bow ? gy - 0.08 : sock, bow ? 0.04 : 0.065], P[2], 0.026);
  // pommel: cap + prong gem; hanging charm with chain + tassel under the head (not on bows)
  if (!bow) { const py = type === 'staff' ? -0.16 : -0.12; A(trim, C.cyl(0.05, 0.035, 0.06, 10), [0, py, 0]); qbCab(A, trim, trimD, [0, py, 0.048], P[2], 0.018);
    for (let i = 0; i < 3; i++) A(trimD, C.tor(0.016, 0.005, 4, 8), [0.07, sock - 0.04 - i * 0.03, 0.02], [i % 2 ? 0 : Math.PI / 2, 0, 0], 1, true);
    for (let i = 0; i < 3; i++) A(mat(P[2]), strandGeo([[0, 0, 0], [(i - 1) * 0.01, -0.07, 0.01], [(i - 1) * 0.016, -0.15, 0.015]], 0.01, 0.005, 1, 3, 4), [0.07, sock - 0.13, 0.02], [0, 0, 0], 1, 'thin'); A(trim, C.oct(0.022), [0.07, sock - 0.12, 0.02]); }
  else for (const s of [-1, 1]) { for (let i = 0; i < 3; i++) A(mat(P[2]), strandGeo([[0, 0, 0], [(i - 1) * 0.01, -0.07, 0.01], [(i - 1) * 0.016, -0.14, 0.015]], 0.01, 0.005, 1, 3, 4), [gx - 0.1, gy + s * 0.2, 0.02], [0, 0, 0], 1, 'thin'); }
  // inner-light sparkles round the focus
  const n = 8, geo = new THREE.BufferGeometry(), arr = new Float32Array(n * 3); for (let i = 0; i < n; i++) arr.set([hx + Math.sin(i * 2.3) * 0.16, hy + Math.cos(i * 1.7) * 0.16, Math.cos(i * 2.9) * 0.08], i * 3); geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  X.pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: P[2], map: sparkleSprite(), size: 0.07, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
}
// ================= ENHANCEMENT FX (+1..+10): every tier / family has its own glow identity; intensity ramps with the + level =================
// +1-3 edge glint + faint sheen · +4-6 stronger sheen, lit gems/core, light particles · +7-8 full aura, more particles, pulsing ·
// +9-10 aura + swing trail (weapons) / ward ripple (shields) + the theme's signature ring; +10 the brightest. Cheap: additive sprites,
// one Points object per item (≤ 40), all buffers preallocated, no per-frame allocation. quality 'low': glow sprites only.
const ENH_THEME = {
  w0: { c: 0xff8a3a, c2: 0xffd080, move: 'rise', tex: 'ember', sig: 'flare' }, // iron: forge-ember sparks
  w1: { c: 0xe8f2ff, c2: 0xffffff, move: 'flicker', tex: 'star', sig: 'flare' }, // steel: cool white sheen
  w2: { c: 0xffb040, c2: 0xfff0b0, move: 'drift', tex: 'star', sig: 'flare' }, // brass / amber motes
  w3: { c: 0xb07aff, c2: 0xe8d8ff, move: 'orbit', tex: 'rune', sig: 'runes' }, // violet rune glyphs
  w4: { c: 0xff5a1a, c2: 0xffc060, move: 'rise', tex: 'ember', sig: 'flame' }, // lava embers + heat
  w5: { c: 0xbfe8ff, c2: 0xffffff, move: 'flicker', tex: 'bolt', sig: 'storm' }, // storm arcs
  w6: { c: 0x3ae0d0, c2: 0xff8ab0, move: 'drift', tex: 'bubble', sig: 'wave' }, // abyssal teal wisps + coral
  w7: { c: 0xc8a8ff, c2: 0xffffff, move: 'orbit', tex: 'star', sig: 'stars' }, // starfield motes + orbiting ring
  w8: { c: 0xffd070, c2: 0xff7a2a, move: 'rise', tex: 'ember', sig: 'sun' }, // radiant rays + flame corona
  green: { c: 0x6aff9a, c2: 0xd8ffb0, move: 'drift', tex: 'leaf', sig: 'leaf' }, // living leaf motes + vine light
  blue: { c: 0x8ad8ff, c2: 0xd0b8ff, move: 'orbit', tex: 'shard', sig: 'prism', prism: true }, // prismatic crystal refractions
  raid: { c: 0xff4a1a, c2: 0xffd040, move: 'rise', tex: 'ember', sig: 'dragon' }, // Vyrnax dragonfire
  colo: { c: 0x7af0e0, c2: 0xffd27a, move: 'drift', tex: 'bubble', sig: 'wave' }, // sea-glass tide spray
  ultra: { c: 0xbfe8ff, c2: 0xfff4d0, move: 'orbit', tex: 'shard', sig: 'prism', prism: true },
};
const ENH_N = [0, 0, 0, 0, 8, 12, 16, 22, 28, 34, 40]; // particles per + level
const enhTheme = (wstyle, tier) => (wstyle === 'raid' || wstyle === 'colo' ? wstyle : wstyle?.startsWith('ultra_') ? 'ultra' : wstyle === 'blue' ? 'blue' : wstyle === 'green' || wstyle?.startsWith('u_') ? 'green' : 'w' + Math.max(0, Math.min(8, tier | 0)));
const enhTexC = new Map();
function enhTex(kind) { // particle + signature textures (64 px canvases, cached)
  if (enhTexC.has(kind)) return enhTexC.get(kind);
  const S = kind.startsWith('sig_') ? 128 : 64, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), m = S / 2;
  x.strokeStyle = x.fillStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round';
  const soft = (r, a = 1) => { const g = x.createRadialGradient(m, m, 0, m, m, r); g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, S, S); x.fillStyle = '#fff'; };
  const ring = (r, w) => { x.lineWidth = w; x.beginPath(); x.arc(m, m, r, 0, 7); x.stroke(); };
  switch (kind) {
    case 'ember': soft(m, 1); x.beginPath(); x.ellipse(m, m, 6, 12, 0, 0, 7); x.fill(); break;
    case 'star': soft(m * 0.6, 0.8); x.beginPath(); x.moveTo(m, 2); x.quadraticCurveTo(m + 3, m - 3, S - 2, m); x.quadraticCurveTo(m + 3, m + 3, m, S - 2); x.quadraticCurveTo(m - 3, m + 3, 2, m); x.quadraticCurveTo(m - 3, m - 3, m, 2); x.fill(); break;
    case 'rune': soft(m * 0.5, 0.6); x.lineWidth = 4; x.beginPath(); x.moveTo(m - 12, m + 14); x.lineTo(m, m - 16); x.lineTo(m + 12, m + 14); x.moveTo(m - 8, m + 2); x.lineTo(m + 8, m + 2); x.stroke(); break;
    case 'bolt': soft(m * 0.4, 0.7); x.lineWidth = 3; x.beginPath(); x.moveTo(m - 4, 4); x.lineTo(m + 6, m - 4); x.lineTo(m - 6, m + 4); x.lineTo(m + 4, S - 4); x.stroke(); break;
    case 'bubble': soft(m * 0.5, 0.35); ring(m * 0.6, 4); x.beginPath(); x.arc(m - 8, m - 8, 4, 0, 7); x.fill(); break;
    case 'leaf': soft(m * 0.5, 0.5); x.beginPath(); x.moveTo(m, 6); x.quadraticCurveTo(m + 18, m, m, S - 6); x.quadraticCurveTo(m - 18, m, m, 6); x.fill(); break;
    case 'shard': soft(m * 0.6, 0.6); x.beginPath(); x.moveTo(m, 4); x.lineTo(m + 10, m); x.lineTo(m, S - 4); x.lineTo(m - 10, m); x.closePath(); x.fill(); break;
    case 'sig_flare': soft(m, 0.5); for (let i = 0; i < 4; i++) { x.save(); x.translate(m, m); x.rotate(i * Math.PI / 4); const g = x.createLinearGradient(-m, 0, m, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(-m, -2, S, 4); x.restore(); } break;
    case 'sig_runes': ring(m * 0.82, 4); ring(m * 0.62, 2); x.lineWidth = 3; for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, r = m * 0.72; x.save(); x.translate(m + Math.cos(a) * r, m + Math.sin(a) * r); x.rotate(a); x.beginPath(); x.moveTo(-5, 5); x.lineTo(0, -6); x.lineTo(5, 5); x.stroke(); x.restore(); } break;
    case 'sig_flame': case 'sig_dragon': { soft(m * 0.7, 0.4); const n = kind === 'sig_dragon' ? 9 : 12; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; x.save(); x.translate(m, m); x.rotate(a); x.beginPath(); x.moveTo(-8, -m * 0.45); x.quadraticCurveTo(-10, -m * 0.75, 0, -m * (kind === 'sig_dragon' ? 0.98 : 0.92)); x.quadraticCurveTo(4, -m * 0.7, 8, -m * 0.45); x.closePath(); x.globalAlpha = 0.85; x.fill(); x.restore(); } x.globalAlpha = 1; break; }
    case 'sig_storm': x.lineWidth = 3; x.beginPath(); for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 2, r = m * (0.72 + (i % 2 ? 0.12 : -0.06)); i ? x.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r) : x.moveTo(m + Math.cos(a) * r, m + Math.sin(a) * r); } x.stroke(); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.3; x.beginPath(); x.moveTo(m + Math.cos(a) * m * 0.8, m + Math.sin(a) * m * 0.8); x.lineTo(m + Math.cos(a + 0.1) * m * 0.92, m + Math.sin(a + 0.1) * m * 0.92); x.lineTo(m + Math.cos(a - 0.05) * m * 0.98, m + Math.sin(a - 0.05) * m * 0.98); x.stroke(); } break;
    case 'sig_wave': x.lineWidth = 4; for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; x.save(); x.translate(m + Math.cos(a) * m * 0.7, m + Math.sin(a) * m * 0.7); x.rotate(a + Math.PI / 2); x.beginPath(); x.arc(0, 0, 10, Math.PI, 0); x.arc(10, -1, 4, 0, Math.PI, true); x.stroke(); x.restore(); } break;
    case 'sig_stars': ring(m * 0.78, 2); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, px = m + Math.cos(a) * m * 0.78, py = m + Math.sin(a) * m * 0.78, r = i % 2 ? 6 : 10; x.beginPath(); x.moveTo(px, py - r); x.lineTo(px + r * 0.3, py); x.lineTo(px, py + r); x.lineTo(px - r * 0.3, py); x.closePath(); x.fill(); x.beginPath(); x.moveTo(px - r, py); x.lineTo(px, py + r * 0.3); x.lineTo(px + r, py); x.lineTo(px, py - r * 0.3); x.closePath(); x.fill(); } break;
    case 'sig_sun': soft(m * 0.55, 0.7); for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, L = i % 2 ? 0.7 : 0.98; x.save(); x.translate(m, m); x.rotate(a); x.beginPath(); x.moveTo(-5, -m * 0.42); x.lineTo(0, -m * L); x.lineTo(5, -m * 0.42); x.closePath(); x.globalAlpha = 0.9; x.fill(); x.restore(); } x.globalAlpha = 1; ring(m * 0.42, 3); break;
    case 'sig_leaf': for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; x.save(); x.translate(m + Math.cos(a) * m * 0.7, m + Math.sin(a) * m * 0.7); x.rotate(a); x.beginPath(); x.moveTo(0, -12); x.quadraticCurveTo(9, 0, 0, 12); x.quadraticCurveTo(-9, 0, 0, -12); x.fill(); x.restore(); } ring(m * 0.7, 2); break;
    case 'sig_prism': x.lineWidth = 3; for (const r of [0.85, 0.6]) { x.beginPath(); for (let i = 0; i <= 6; i++) { const a = i / 6 * Math.PI * 2 + (r < 0.7 ? Math.PI / 6 : 0); i ? x.lineTo(m + Math.cos(a) * m * r, m + Math.sin(a) * m * r) : x.moveTo(m + Math.cos(a) * m * r, m + Math.sin(a) * m * r); } x.stroke(); } for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; x.beginPath(); x.moveTo(m + Math.cos(a) * m * 0.6, m + Math.sin(a) * m * 0.6); x.lineTo(m + Math.cos(a) * m * 0.85, m + Math.sin(a) * m * 0.85); x.stroke(); } break;
    default: soft(m, 1);
  }
  const t = new THREE.CanvasTexture(c); enhTexC.set(kind, t); return t;
}
const enhSpr = (tex, color, op) => new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: op }));
const hrand = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
// ================= ENHANCEMENT SHELL FX v3 (owner 12-20: tight to the weapon, Fiesta-quality; +10 = dark violet flame) =================
// A shell = the weapon's own head/blade pieces merged into one geometry, inflated a little in the vertex shader, drawn with an
// additive fresnel rim + noise that flows along the blade. Particles are few, born on the shell surface, living within ~0.12 of it.
// +1-3 surface sheen only · +4-6 thin shell glow · +7-8 brighter flowing shell + a few motes · +9 strong flowing aura, colour shifting to
// violet · +10 ENH_DARK: dark violet-black core, magenta-violet flowing edges, dark wisps. No sprites/rings/fans away from the weapon.
export const ENH_DARK = { core: 0x14041e, edge: 0xb44aff, hot: 0xe8a8ff, wisp: 0x7a2ad8 }; // the +10 look (single place to tune)
const ENH_U = { uT: { value: 0 } }; let _enhLastT = -1; // one shared time uniform for every shell (updated once per frame)
const enhTick = () => { const t = performance.now() / 1000; if (t !== _enhLastT) { _enhLastT = t; ENH_U.uT.value = t; } };
const SHELL_VS = `uniform float uInfl; varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main(){ vec3 p = position + normal * uInfl; vec4 mv = modelViewMatrix * vec4(p, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix * mv; }`;
const SHELL_FS = `uniform vec3 uC; uniform vec3 uE; uniform vec3 uK; uniform float uT; uniform float uI; uniform float uFlat; uniform float uSpd; uniform float uDark;
varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main(){ float fr = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.7);
  float t = uT * uSpd; float f1 = sin(vP.y * 26.0 - t * 5.0 + sin(vP.x * 37.0 + t * 1.7) * 1.6) * 0.5 + 0.5; float f2 = sin(vP.y * 11.0 - t * 3.1 + vP.z * 23.0 + vP.x * 9.0) * 0.5 + 0.5; float fl = f1 * f2;
  if (uDark > 0.5) { float e = clamp(fr * 1.1 + fl * 0.55, 0.0, 1.0); vec3 col = mix(uK, uE, smoothstep(0.25, 0.85, e)); col = mix(col, uC, smoothstep(0.85, 1.0, e) * 0.6);
    gl_FragColor = vec4(col, clamp(0.5 + fr * 0.45 + fl * 0.3, 0.0, 0.95) * uI); return; }
  float a = (fr * (0.65 + 0.7 * fl) + uFlat * fl * fl) * uI; gl_FragColor = vec4(mix(uC, uE, fr), clamp(a, 0.0, 1.0)); }`;
const shellMatC = new Map();
// level -> [intensity, flat (flowing light across the face), inflate, flow speed]
const ENH_LV = [null, [0.45, 0.08, 0.004, 0.4], [0.6, 0.12, 0.006, 0.5], [0.75, 0.16, 0.008, 0.6], [1.0, 0.24, 0.012, 0.8], [1.15, 0.3, 0.015, 0.9], [1.3, 0.36, 0.018, 1.0], [1.55, 0.44, 0.022, 1.15], [1.75, 0.5, 0.026, 1.3], [2.0, 0.58, 0.032, 1.5], [2.2, 0.6, 0.04, 1.6]];
function shellMat(theme, p, low, dark = false, shield = false) {
  const key = `${theme}|${p}|${low}|${dark}|${shield}`; if (shellMatC.has(key)) return shellMatC.get(key);
  const T = ENH_THEME[theme] || ENH_THEME.w1, L = ENH_LV[p], vi = new THREE.Color(ENH_DARK.edge), shift = p >= 9 ? (p >= 10 ? 1 : 0.45) : 0;
  const c = new THREE.Color(T.c).lerp(vi, shift), e = new THREE.Color(T.c2).lerp(new THREE.Color(ENH_DARK.hot), shift);
  const m = new THREE.ShaderMaterial({ vertexShader: SHELL_VS, fragmentShader: SHELL_FS, transparent: true, depthWrite: false, blending: dark ? THREE.NormalBlending : THREE.AdditiveBlending, side: THREE.FrontSide,
    uniforms: { uC: { value: dark ? new THREE.Color(ENH_DARK.hot) : c }, uE: { value: dark ? new THREE.Color(ENH_DARK.edge) : e }, uK: { value: new THREE.Color(ENH_DARK.core) }, uT: low ? { value: 0.8 } : ENH_U.uT,
      uI: { value: dark ? 1.0 : L[0] * (shield ? 0.85 : 1) }, uFlat: { value: shield ? 0 : L[1] }, uInfl: { value: dark ? 0.008 : L[2] }, uSpd: { value: low ? 0 : L[3] }, uDark: { value: dark ? 1 : 0 } } });
  m.userData.shared = true; shellMatC.set(key, m); return m;
}
// record the pieces a builder adds to `parent` (weapon / shield group) so the shell can reuse them
function kitRecord(K, parent) { const rec = [], orig = K.add; K.add = function (par, m, geo, p, r, s, no) { if (par === parent && !m.transparent) rec.push([geo, p, r, s]); return orig.call(this, par, m, geo, p, r, s, no); }; return { rec, stop: () => { K.add = orig; } }; }
const _sm = new THREE.Matrix4(), _sq = new THREE.Quaternion(), _se = new THREE.Euler(), _sv = new THREE.Vector3(), _ss = new THREE.Vector3(), _sn = new THREE.Matrix3();
function mergeShell(rec, keep, maxV = 9000) {
  const parts = []; let nv = 0, ni = 0;
  for (const [geo, p = [0, 0, 0], r = [0, 0, 0], s = 1] of rec) {
    _se.set(r[0], r[1], r[2]); _sq.setFromEuler(_se); typeof s === 'number' ? _ss.setScalar(s) : _ss.set(s[0], s[1], s[2]); _sm.compose(_sv.set(p[0], p[1], p[2]), _sq, _ss);
    if (!geo.boundingSphere) geo.computeBoundingSphere(); const c = geo.boundingSphere.center.clone().applyMatrix4(_sm);
    if (!keep(c, geo.boundingSphere.radius * Math.max(_ss.x, _ss.y, _ss.z))) continue;
    const n = geo.attributes.position.count; if (nv + n > maxV) continue; parts.push([geo, _sm.clone()]); nv += n; ni += geo.index ? geo.index.count : n;
  }
  if (!nv) return null;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni); let vo = 0, io = 0;
  for (const [geo, mx] of parts) { const P = geo.attributes.position, N = geo.attributes.normal, n = P.count, flip = mx.determinant() < 0; _sn.getNormalMatrix(mx);
    for (let i = 0; i < n; i++) { _sv.fromBufferAttribute(P, i).applyMatrix4(mx); pos.set([_sv.x, _sv.y, _sv.z], (vo + i) * 3); if (N) { _sv.fromBufferAttribute(N, i).applyMatrix3(_sn).normalize(); nor.set([_sv.x, _sv.y, _sv.z], (vo + i) * 3); } }
    if (geo.index) { const I = geo.index.array; for (let i = 0; i < I.length; i += 3) { idx[io++] = I[i] + vo; idx[io++] = I[flip ? i + 2 : i + 1] + vo; idx[io++] = I[flip ? i + 1 : i + 2] + vo; } } else for (let i = 0; i < n; i++) idx[io++] = vo + i;
    vo += n; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); return g;
}
const ENH_NP = [0, 0, 0, 0, 0, 0, 0, 6, 10, 16, 24]; // particles per + level (≤ 25)
// root: weapon/shield group, geo: merged shell geometry (owned by this item, disposed with it)
export function addEnhFX(root, theme, plus, geo, shield = false) {
  const p = Math.max(0, Math.min(10, plus | 0)); if (!p || !geo) return null;
  const low = globalThis.__G?.settings?.quality === 'low', T = ENH_THEME[theme] || ENH_THEME.w1, objs = [];
  const mk = (m, ro) => { const me = new THREE.Mesh(geo, m); me.renderOrder = ro; me.frustumCulled = false; me.raycast = () => {}; me.userData.noOutline = true; me.userData.noMerge = true; me.castShadow = me.receiveShadow = false; me.onBeforeRender = enhTick; root.add(me); objs.push(me); return me; };
  if (p >= 10) { mk(shellMat(theme, 10, low, true, shield), 3); mk(shellMat(theme, 10, low, false, shield), 4); } // dark violet core + violet flowing rim just outside // dark violet core + violet rim
  else mk(shellMat(theme, p, low, false, shield), 3);
  // particles: born on random shell vertices, drifting out along the normal and upward, ≤ 0.12 away, then respawn
  const n = low ? 0 : ENH_NP[p]; let pts = null;
  if (n) {
    const P = geo.attributes.position, N = geo.attributes.normal, src = new Float32Array(n * 6), arr = new Float32Array(n * 3), col = new Float32Array(n * 3);
    const c0 = new THREE.Color(p >= 10 ? ENH_DARK.wisp : T.c).lerp(new THREE.Color(ENH_DARK.edge), p === 9 ? 0.45 : 0);
    for (let i = 0; i < n; i++) { const v = Math.floor(hrand(i, 7) * P.count); src.set([P.getX(v), P.getY(v), P.getZ(v), N.getX(v), N.getY(v), N.getZ(v)], i * 6); }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(arr, 3)); pg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    pts = new THREE.Points(pg, new THREE.PointsMaterial({ vertexColors: true, map: enhTex(p >= 10 ? 'ember' : T.tex === 'leaf' || T.tex === 'rune' ? T.tex : 'ember'), size: shield ? 0.065 : 0.06, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    pts.material.userData.shared = false; pts.frustumCulled = false; pts.renderOrder = 5; pts.raycast = () => {}; root.add(pts); objs.push(pts);
    let last = -1; const r = arr;
    pts.onBeforeRender = () => { enhTick(); const t = ENH_U.uT.value; if (t === last) return; last = t;
      for (let i = 0; i < n; i++) { const ph = (t * (0.5 + hrand(i, 1) * 0.6) + hrand(i, 2)) % 1, o = i * 6, d = ph * 0.1;
        r[i * 3] = src[o] + src[o + 3] * d * 0.6; r[i * 3 + 1] = src[o + 1] + src[o + 4] * d * 0.6 + ph * 0.12; r[i * 3 + 2] = src[o + 2] + src[o + 5] * d * 0.6;
        const f = Math.sin(ph * Math.PI); col[i * 3] = c0.r * f; col[i * 3 + 1] = c0.g * f; col[i * 3 + 2] = c0.b * f; }
      pg.attributes.position.needsUpdate = true; pg.attributes.color.needsUpdate = true; };
  }
  root.userData.enhFx = { theme, plus: p, objs };
  return { color: p >= 10 ? ENH_DARK.edge : T.c };
}
// ---------- ENHANCEMENT GLOW (+level reward; thresholds are a small table, effects are cheap) ----------
// edge = additive fringe behind the blade (1 draw), aura = halo sprite, trail = swing ribbon (tick-updated, 1 draw), spark = sparkle points
const ENH_FX = [{ at: 9, edge: 0.75, aura: 0.85, auraS: 1.25, trail: true }, { at: 7, edge: 0.55, aura: 0.55, auraS: 0.9 }, { at: 5, edge: 0.4 }];
const RARITY_GLOW = { white: 0xdfeaff, green: 0x5aff9a, blue: 0x6ab8ff, orange: 0xffa040 };
// ---------- GREEN + UNIQUE family: organic shape language (leaf blades, vine guards, wrapped grips, leaf flanges) ----------
// Green and boss uniques share these shapes; green uses living leaf-green, uniques re-skin them with their boss trim.
function orgBlade(key, L, W) { // curved leaf blade with thorn-serrated edges and a split-leaf tip (reads as organic from the outline alone)
  return shapeGeo(`ob2${key}${L.toFixed(3)}${W.toFixed(3)}`, (q) => {
    const w = (t) => W * (1 + Math.sin(Math.min(1, t / 0.85) * Math.PI) * 0.75) * (t > 0.85 ? 1 - (t - 0.85) * 4 : 1), c = (t) => Math.sin(t * Math.PI) * W * 0.5; // half width + forward curve
    q.moveTo(-W, 0); q.lineTo(W, 0);
    for (let i = 1; i <= 7; i++) { const t = i / 8, x = c(t) + w(t), y = L * t; q.lineTo(x, y - L * 0.03); if (i % 2) q.lineTo(x + W * 0.55, y + L * 0.02); } // thorns on the edge
    q.lineTo(c(1) + W * 0.55, L + 0.16); q.lineTo(c(1) + W * 0.05, L + 0.04); q.lineTo(c(1) - W * 0.35, L + 0.2); // split-leaf tip
    for (let i = 7; i >= 1; i--) { const t = i / 8, x = c(t) - w(t) * 0.85, y = L * t; if (i % 2 === 0) q.lineTo(x - W * 0.5, y + L * 0.02); q.lineTo(x, y - L * 0.03); }
    q.closePath(); }, 0.024, 0.012, 4);
}
function orgAxeBit(bw) { // pointed leaf bit with a midrib notch and thorn teeth on the cutting edge
  return shapeGeo(`oax2${bw.toFixed(3)}`, (q) => { q.moveTo(0, 0.09); q.quadraticCurveTo(bw * 0.45, 0.36, bw * 1.0, 0.3); q.lineTo(bw * 1.08, 0.22); q.lineTo(bw * 1.42, 0.02); q.lineTo(bw * 1.1, -0.02); q.lineTo(bw * 1.2, -0.12); q.lineTo(bw * 1.0, -0.2); q.lineTo(bw * 1.02, -0.3); q.quadraticCurveTo(bw * 0.45, -0.38, 0, -0.09); q.closePath(); }, 0.03, 0.012, 8);
}
function vineGuard(A, M, y, S, gw) {
  for (const k of [-1, 1]) {
    A(M.vine, strandGeo([[0, 0, 0], [k * gw * 0.5, -0.03, 0], [k * gw * 0.95, 0.03, 0], [k * gw * 1.05, 0.13, 0], [k * gw * 0.85, 0.17, 0], [k * gw * 0.78, 0.11, 0]].map(([x, yy]) => [x * S, yy * S, 0]), 0.034 * S, 0.01 * S, 0.9, 6, 14), [0, y, 0]);
    for (let i = 0; i < 3; i++) A(M.leaf, wleafGeo(), [k * gw * (0.35 + i * 0.25) * S, y + 0.01, 0.02], [0, 0, k * (1.9 - i * 0.5)], (0.9 + i * 0.15) * S);
  }
  A(M.vine, C.sph(0.05 * S, 10, 8), [0, y + 0.01, 0], [0, 0, 0], [1.3, 1, 1]);
}
// a vine/cloth wrap spiralling along a shaft (y0 -> y1) at radius r
function vineWrap(A, m, x, y0, y1, r, turns = 3, z = 0) {
  const pts = []; for (let i = 0; i <= 16; i++) { const t = i / 16, a = t * turns * Math.PI * 2; pts.push([x + Math.cos(a) * r, y0 + (y1 - y0) * t, z + Math.sin(a) * r]); }
  A(m, strandGeo(pts, 0.014, 0.012, 1, 4, 24), [0, 0, 0], [0, 0, 0], 1, 'thin');
}
// pommel motif (all one/two-hand blades and hafts)
function hiPommel(A, M, t, p) {
  if (t === 5) A(M.gem, C.ico(0.04, 0), p);
  else if (t === 6) A(M.gold, C.cone(0.035, 0.12, 6), [p[0], p[1] - 0.05, p[2]], [Math.PI, 0, 0]);
  else if (t === 7) A(M.gold, star4Geo(), p, [0, 0, 0], 0.7);
  else if (t === 8) A(M.gold, wflameGeo(), [p[0], p[1] + 0.02, p[2]], [0, 0, Math.PI], [1.2, 0.8, 1]);
}

// ================= STYLE FAMILIES (owner direction 2026-12-18) =================
// white = plain tier base; green + unique = base silhouette + accent/trophies; BLUE = "Shardlight" family (below);
// ORANGE = legendary: every named legendary is its own hand-designed relic (Vyrnax set in specialWeapon 'raid', Colosseum set 'colo').
// X = { pv([x,y,z]) -> { p, A } : a pivot (separately animated part), spin(p, axis, speed), bob(p, amp, speed) }
const kiteGeo = (key, w, h, mid = 0.45) => shapeGeo(key, (q) => { q.moveTo(0, 0); q.lineTo(w, h * mid); q.lineTo(0, h); q.lineTo(-w, h * mid); q.closePath(); }, 0.03, 0.01, 2);
// BLUE "Shardlight": blades and heads split into floating crystal shards held together by a glowing energy spine,
// a spinning rune ring, orbiting shard satellites. Cool silver / sky / deep blue. Grows with tier (more shards, bigger ring).
function shardlight(type, tier, A, M, X) {
  const T = Math.max(3, tier), k = 1 + (T - 3) * 0.06, more = T >= 5;
  // tier progression: T3-4 sky shards | T5-6 + crystal wings, orbiting satellites, aqua core | T7 violet starlight, twin rune rings | T8 radiant white-gold core, three rings, crown of shards
  const P = T >= 8 ? [0xf4f8ff, 0x8ab8ff, 0x6a8aff, 0x2a5ad8, 0xfff0c0] : T >= 7 ? [0xe0e4ff, 0x8a8aff, 0x7a8aff, 0x4a3ad8, 0xd8c8ff] : T >= 5 ? [0xcff8ff, 0x3ac8ff, 0x5ac8ff, 0x1a7ad8, 0xbffcff] : [0xcfeeff, 0x5ab4ff, 0x6ab8ff, 0x2a6ad8, 0xeefcff];
  const crys = mat(P[0], { emissive: P[1], ei: 0.9 }), crysD = mat(P[2], { emissive: P[3], ei: 1.0 }), energy = mat(0xf8feff, { emissive: P[4], ei: 2.0 }), nRing = T >= 8 ? 3 : T >= 7 ? 2 : 1;
  const silver = pmetal(T >= 8 ? 0xfff0c8 : 0xe8eef8), deep = mat(T >= 7 ? 0x2a2a6a : 0x2a3a7a, { metal: true, metalness: 0.5, rough: 0.3 }), rune = mat(P[0], { emissive: P[1], ei: 1.6 });
  const rings = (c, r, tilt = 0.4, v = 1.1) => { for (let i = 0; i < nRing; i++) ring(c, r * (1 + i * 0.22), tilt + i * 0.9, (i % 2 ? -1 : 1) * v * (1 + i * 0.3)); };
  const ring = (c, r, tilt = 0.35, v = 1.2) => { const R = X.pv(c); R.A(rune, C.tor(r, 0.012, 4, 36), [0, 0, 0], [Math.PI / 2, 0, 0], 1, true); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; R.A(rune, C.box(0.05, 0.025, 0.012), [Math.cos(a) * r, 0, Math.sin(a) * r], [0, -a, 0], 1, true); } R.p.rotation.x = tilt; X.spin(R.p, 'y', v); return R; };
  const orbit = (c, r, n, s, v = 0.9) => { const O = X.pv(c); for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; O.A(i % 2 ? crysD : crys, C.oct(s), [Math.cos(a) * r, Math.sin(i * 1.7) * 0.04, Math.sin(a) * r], [0, a, 0], [0.7, 1.8, 0.7], true); } X.spin(O.p, 'y', v); };
  const grip = (len) => { A(deep, C.cyl(0.036, 0.04, len, 10), [0, 0.08 - (len - 0.22) / 2, 0]); for (let i = 0; i < 3; i++) A(silver, C.tor(0.04, 0.008, 4, 12), [0, 0.12 - i * len / 3, 0], [Math.PI / 2, 0, 0]); A(crys, C.oct(0.05), [0, -0.06 - (len - 0.22), 0], [0, 0, 0], [1, 1.5, 1]); };
  if (type === 'sword' || type === 'greatsword') {
    const S = (type === 'greatsword' ? 1.35 : 1) * k, n = (type === 'greatsword' ? 4 : 3) + (T >= 7 ? 1 : 0), L = 1.05 * S, W = 0.11 * S;
    grip(type === 'greatsword' ? 0.42 : 0.22);
    for (const s of [-1, 1]) { A(crysD, kiteGeo('slfin', 1, 1, 0.3), [s * 0.08 * S, 0.2, 0], [0, 0, -s * 1.0], [0.05 * S, 0.3 * S, 1]); A(crys, kiteGeo('slfin', 1, 1, 0.3), [s * 0.12 * S, 0.17, 0], [0, 0, -s * 1.9], [0.04 * S, 0.22 * S, 1]); } // crystal fin guard
    A(silver, C.rbox(0.2 * S, 0.06, 0.08, 0.02), [0, 0.2, 0]); A(energy, C.oct(0.06 * S), [0, 0.21, 0.03], [0, 0, 0], [1, 1.3, 0.6]);
    let y = 0.3; for (let i = 0; i < n; i++) { const h = (L / n) * (i === n - 1 ? 1.5 : 1.05), w = W * (1 - i * 0.12); A(i % 2 ? crysD : crys, kiteGeo(`slseg${i === n - 1}`, 1, 1, i === n - 1 ? 0.2 : 0.5), [0, y, 0], [0, 0, 0], [w, h, 1]); if (more) for (const s of [-1, 1]) A(crysD, C.oct(0.025 * S), [s * w * 1.25, y + h * 0.5, 0], [0, 0, 0], [0.6, 2.2, 0.6]); y += h + 0.05 * S; }
    A(energy, C.box(0.018, y - 0.32, 0.05), [0, 0.3 + (y - 0.3) / 2, 0], [0, 0, 0], 1, true); // energy spine through the gaps
    rings([0, 0.21, 0], 0.17 * S, 0.5); if (more) orbit([0, 0.3 + L * 0.55, 0], 0.16 * S, T >= 8 ? 5 : 3, 0.03 * S);
    if (more) { const Wg = X.pv([0, 0.36 * S, 0]); for (const s of [-1, 1]) for (let i = 0; i < (T >= 7 ? 3 : 2); i++) Wg.A(i % 2 ? crysD : crys, kiteGeo('slwing', 1, 1, 0.35), [s * (0.13 + i * 0.07) * S, i * 0.06 * S, -0.02], [0, 0, -s * (0.5 + i * 0.35)], [0.045 * S, (0.32 - i * 0.06) * S, 1]); X.bob(Wg.p, 0.025, 2.2); } // detached crystal wings
    if (T >= 8) for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.35; A(energy, C.oct(0.03 * S), [Math.sin(a) * 0.14 * S, 0.3 + L + 0.2 * S + Math.cos(a) * 0.06, 0], [0, 0, -a], [0.6, 2.4, 0.6], true); } // crown of shards over the tip
    return { y0: 0.3, len: y - 0.3, r: 0.12, halo: [0, 0.3 + (y - 0.3) * 0.5, 0, 0.75 * S] };
  }
  if (type === 'greataxe') {
    const H = 1.1 * k;
    A(deep, strandGeo([[0, -0.42, 0], [0.01, 0.4, 0], [0, H + 0.12, 0]], 0.04, 0.034, 1, 8, 4)); grip(0.3); A(silver, C.cyl(0.06, 0.06, 0.22, 10), [0, H, 0]);
    for (const s of [-1, 1]) { A(s > 0 ? crys : crysD, crescentGeo('slaxe2', 0.4 * k, 0.3 * k, 0.16 * k, 2.4), [s * 0.1, H, 0], [0, s > 0 ? 0 : Math.PI, 0]); A(energy, C.tor(0.12, 0.008, 4, 12, Math.PI), [s * 0.05, H, 0], [0, 0, s > 0 ? -Math.PI / 2 : Math.PI / 2], 1, true); }
    A(crys, C.oct(0.06), [0, H + 0.28, 0], [0, 0, 0], [0.8, 3.2, 0.8]); A(energy, C.oct(0.05), [0, H, 0.05], [0, 0, 0], [1, 1.3, 0.6]);
    rings([0, H, 0], 0.22 * k, 0.4); if (more) orbit([0, H + 0.05, 0], 0.5 * k, 4, 0.03);
    return { y0: H - 0.2, len: 0.45, r: 0.3, halo: [0, H, 0, 0.8] };
  }
  if (type === 'mace') {
    const hy = 0.92;
    A(deep, C.cyl(0.036, 0.044, 0.86, 10), [0, 0.35, 0]); A(silver, C.cyl(0.048, 0.048, 0.18, 10), [0, 0.04, 0]); A(crys, C.oct(0.05), [0, -0.08, 0], [0, 0, 0], [1, 1.4, 1]);
    A(silver, C.cone(0.09, 0.12, 6), [0, 0.76, 0], [Math.PI, 0, 0]); A(energy, C.oct(0.11 * k), [0, hy, 0], [0, 0.4, 0], [1, 1.5, 1]);
    const O = X.pv([0, hy, 0]); const nS = T >= 8 ? 10 : more ? 8 : 6; for (let i = 0; i < nS; i++) { const a = i / nS * Math.PI * 2; O.A(i % 2 ? crysD : crys, C.oct(0.05 * k), [Math.cos(a) * 0.17 * k, (i % 2 ? 0.05 : -0.05), Math.sin(a) * 0.17 * k], [0, -a, Math.PI / 2], [0.8, 2.6, 0.8]); } X.spin(O.p, 'y', 1.0);
    rings([0, hy, 0], 0.27 * k, 1.1, -0.8);
    return { y0: hy - 0.15, len: 0.3, r: 0.22, halo: [0, hy, 0, 0.8] };
  }
  if (type === 'bow') {
    for (const s of [-1, 1]) { const P = [[-0.08, 0.45 + s * 0.16], [-0.16, 0.45 + s * 0.34], [-0.13, 0.45 + s * 0.54], [-0.02, 0.45 + s * 0.72]]; P.forEach(([x, y], i) => A(i % 2 ? crysD : crys, C.oct(0.05 * k), [x, y, 0], [0, 0, s * (0.3 - i * 0.35)], [0.7, 2.6 - i * 0.3, 0.7])); A(energy, strandGeo([[-0.06, 0.45, 0], ...P.map(([x, y]) => [x + 0.01, y, 0])], 0.01, 0.006, 1, 4, 10), [0, 0, 0], [0, 0, 0], 1, true); }
    A(deep, C.cyl(0.05, 0.05, 0.22, 10), [-0.06, 0.45, 0]); A(energy, C.oct(0.05), [-0.12, 0.45, 0], [0, 0, 0], [1, 1.6, 1]);
    A(mat(0xeefcff, { emissive: 0x8ad8ff, ei: 1.8 }), C.cyl(0.006, 0.006, 1.5, 4), [0.0, 0.45, 0], [0, 0, 0], 1, true);
    rings([-0.08, 0.45, 0], 0.14, Math.PI / 2, 1.4); if (more) orbit([-0.08, 0.45, 0], 0.3, 3, 0.025, -0.7);
    return { y0: -0.3, len: 1.5, r: 0.12, halo: [-0.12, 0.45, 0, 0.55] };
  }
  if (type === 'staff') {
    const hy = 1.75 * (1 + (k - 1) * 0.5);
    A(deep, strandGeo([[0, -0.12, 0], [0.01, 0.7, 0], [0, 1.45, 0]], 0.042, 0.034, 1, 7, 4)); A(crys, C.cone(0.045, 0.1, 6), [0, -0.16, 0], [Math.PI, 0, 0]);
    for (const s of [-1, 1]) A(silver, strandGeo([[0, 0, 0], [s * 0.1, 0.1, 0], [s * 0.12, 0.26, 0], [s * 0.05, 0.36, 0]], 0.03, 0.008, 1, 5, 8), [0, 1.42, 0]);
    A(energy, C.oct(0.07 * k), [0, hy, 0], [0, 0.3, 0], [1, 2.6, 1]); A(crys, C.oct(0.1 * k), [0, hy, 0], [0, 0, 0], [0.5, 1.2, 0.5]);
    rings([0, hy, 0], 0.2 * k, 0.6, 1.0); orbit([0, hy, 0], 0.32 * k, T >= 8 ? 6 : more ? 4 : 3, 0.03); if (T >= 7) orbit([0, hy + 0.05, 0], 0.45 * k, 3, 0.04, -0.5);
    return { y0: hy - 0.2, len: 0.4, r: 0.25, halo: [0, hy, 0, 0.85] };
  }
  return null;
}
// ---------- STYLE-REFERENCE LINES (owner ref 2026-12-18, style direction only; every design here is original) ----------
// Chunky faceted low-poly (flat shading), crooked gnarled hafts with wraps + crossing straps, bone white with stained ends,
// worn leather, steel grey, frost blue. 'bone' = BONECALLER (tribal bone, tusk, claw, antler) · 'rime' = RIMEWARD (frost runes, ice, crescent steel).
const refMats = new Map();
function refMat(key, mk) { if (!refMats.has(key)) { const m = mk(); m.userData.shared = true; refMats.set(key, m); } return refMats.get(key); }
function boneTexR(dark) { // bone white with warm-grey mottling, darker stained ends (v = 0 / 1) and hairline cracks
  return paint(`refbone${dark}`, 64, 128, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h), b = dark ? ['#8a7a62', '#cfc6b4', '#ddd6c8', '#cfc6b4', '#7a6a52'] : ['#a89878', '#e6e0d4', '#f1ede5', '#e6e0d4', '#9a8a6e'];
    [0, 0.18, 0.5, 0.82, 1].forEach((s, i) => g.addColorStop(s, b[i])); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const r = rng(dark ? 41 : 17); for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(110,96,80,${r() * 0.12})`; x.fillRect(r() * w, r() * h, 4 + r() * 10, 2 + r() * 6); }
    x.strokeStyle = 'rgba(70,58,44,0.55)'; x.lineWidth = 1; for (let i = 0; i < 4; i++) { let px = r() * w, py = r() * h; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 4; k++) { px += (r() - 0.5) * 10; py += 5 + r() * 8; x.lineTo(px, py); } x.stroke(); }
  });
}
function leatherTexR() { return paint('refleather', 64, 64, (x, w, h) => { x.fillStyle = '#6a4a30'; x.fillRect(0, 0, w, h); const r = rng(5); for (let i = 0; i < 50; i++) { x.fillStyle = `rgba(${r() < 0.5 ? '30,18,8' : '160,120,80'},${r() * 0.18})`; x.fillRect(r() * w, r() * h, 3 + r() * 8, 2); } x.strokeStyle = '#d8c8a0'; x.setLineDash([3, 3]); x.beginPath(); x.moveTo(0, 6); x.lineTo(w, 6); x.moveTo(0, h - 6); x.lineTo(w, h - 6); x.stroke(); }); }
function woodTexR() { return paint('refwood', 32, 128, (x, w, h) => { const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#5a4030'); g.addColorStop(0.5, '#86664a'); g.addColorStop(1, '#5a4030'); x.fillStyle = g; x.fillRect(0, 0, w, h); const r = rng(9); x.strokeStyle = 'rgba(40,26,16,0.5)'; for (let i = 0; i < 9; i++) { const px = r() * w; x.beginPath(); x.moveTo(px, 0); x.bezierCurveTo(px + 4, h * 0.3, px - 4, h * 0.6, px + (r() - 0.5) * 6, h); x.stroke(); } }); }
function refLineWeapon(line, type, A, X) {
  const F = (c, o = {}) => mat(c, { std: true, flat: true, rough: 0.85, ...o });
  const SM = (k, tex) => refMat(k, () => new THREE.MeshStandardMaterial({ map: tex, flatShading: true, roughness: 0.82, metalness: 0 }));
  const bone = SM('bone', boneTexR(false)), boneD = SM('boneD', boneTexR(true)), leath = SM('leath', leatherTexR()), wood = SM('wood', woodTexR()), leathD = F(0x3e2a1c);
  const steel = mat(0xc4cad2, { metal: true, flat: true, metalness: 0.35, rough: 0.42 }), steelL = mat(0xe6eaf0, { metal: true, flat: true, metalness: 0.3, rough: 0.3 }), steelD = mat(0x6a707a, { metal: true, flat: true, metalness: 0.4, rough: 0.5 });
  const frost = F(0x5ac8f0, { emissive: 0x1a7ad0, ei: 0.35 }), ice = mat(0xe0faff, { std: true, flat: true, emissive: 0x4ac8ff, ei: 0.9, rough: 0.15 }), gem = mat(0x8ae8ff, { std: true, flat: true, emissive: 0x3ab8ff, ei: 1.6 }), rune = mat(0xbff4ff, { std: true, emissive: 0x4ad8ff, ei: 2.0 });
  const B = line === 'bone', wrapM = B ? leath : frost, strapM = B ? leathD : leath;
  const haft = (y0, y1, r, wob = 0.03, m = wood, kink = 0.45) => { // crooked, gnarled, faceted
    const xs = (t) => Math.sin(t * 7.3 + 1) * wob * (0.4 + t) + (t > kink ? (t - kink) * wob * 1.6 : 0);
    const pts = []; for (let i = 0; i <= 7; i++) { const t = i / 7; pts.push([xs(t), y0 + (y1 - y0) * t, Math.cos(t * 5.1) * wob * 0.4]); }
    A(m, strandGeo(pts, r, r * 0.8, 1, 6, 14)); const xf = (y) => xs((y - y0) / (y1 - y0));
    if (m === wood) for (const t of [0.22, 0.58, 0.77]) A(wood, C.ico(r * 0.75, 0), [xf(y0 + (y1 - y0) * t) + r * 0.6, y0 + (y1 - y0) * t, 0.01], [t * 3, t, 0], [1, 1.6, 1]); // gnarls
    return xf;
  };
  const wraps = (xf, ys, r, m = wrapM, straps = true) => {
    ys.forEach((y, i) => A(m, C.cyl(r * 1.32, r * 1.28, 0.05, 6), [xf(y), y, 0], [0.22 * (i % 2 ? 1 : -1), i * 0.7, 0.18 * (i % 2 ? -1 : 1)]));
    if (straps) for (let i = 0; i + 1 < ys.length; i++) { const a = ys[i], b = ys[i + 1], d = b - a; if (d > 0.3) continue; for (const k of [-1, 1]) A(strapM, C.box(0.018, d * 1.15, 0.014), [(xf(a) + xf(b)) / 2, (a + b) / 2, r * 1.12], [0, 0, k * 0.55]); }
  };
  const pommel = (xf, y, r, spiky = true) => { A(steelD, C.cyl(r * 1.4, r * 1.1, 0.07, 6), [xf(y), y, 0]); if (spiky) for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; A(steel, C.cone(0.016, 0.06, 4), [xf(y) + Math.cos(a) * r * 1.4, y - 0.01, Math.sin(a) * r * 1.4], [Math.sin(a) * 1.9, 0, -Math.cos(a) * 1.9]); } else A(steel, C.cone(r, 0.08, 6), [xf(y), y - 0.07, 0], [Math.PI, 0, 0]); };
  const rivet = (p, r = 0.014, m = steelD) => A(m, C.ico(r, 0), p, [0, 0, 0], 1, true);
  const tooth = (m, p, len, rz, w = 0.03) => A(m, C.cone(w, len, 4), p, [0, 0, rz], [1, 1, 0.55]);
  const crack = (p, len, rz) => A(leathD, C.box(0.006, len, 0.062), p, [0, 0, rz], 1, true);
  const edgeTeeth = (P, off, m, len, w, sgn = 1) => { for (let i = 0; i + 1 < P.length; i++) { const [ax, ay] = P[i], [bx, by] = P[i + 1], mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1, nx = sgn * dy / L, ny = -sgn * dx / L; tooth(m, [off[0] + mx + nx * len * 0.35, off[1] + my + ny * len * 0.35, 0], len, Math.atan2(-nx, ny), w); } };
  const poly = (key, P, depth = 0.06, bev = 0.016) => shapeGeo(key, (q) => { q.moveTo(P[0][0], P[0][1]); for (const p of P.slice(1)) q.lineTo(p[0], p[1]); q.closePath(); }, depth, bev, 2);
  if (B) switch (type) {
    case 'greataxe': { // BONECALLER REAVER: jawbone blade, condyle knuckles, fang row on the bite edge, top ridge, X lashing, vertebra cap, spiked pommel
      const xf = haft(-0.5, 1.42, 0.046, 0.05); wraps(xf, [-0.4, -0.3, -0.2, 0.25, 0.35, 0.95, 1.05], 0.046); pommel(xf, -0.52, 0.046);
      const J = [[0.02, 0.16], [0.2, 0.24], [0.42, 0.2], [0.6, 0.06], [0.7, -0.14], [0.66, -0.36], [0.52, -0.52], [0.44, -0.4], [0.46, -0.22], [0.36, -0.08], [0.18, -0.12], [0.02, -0.08]], o = [0.04, 1.2];
      A(bone, poly('bcjaw2', J, 0.07, 0.02), [o[0], o[1], 0]); A(boneD, poly('bcjawin', [[0.12, 0.08], [0.36, 0.1], [0.5, 0.0], [0.52, -0.16], [0.4, -0.06], [0.16, -0.04]], 0.085, 0.006), [o[0], o[1], 0]);
      edgeTeeth(J.slice(2, 7), o, bone, 0.22, 0.05, -1); edgeTeeth([[0.44, -0.4], [0.46, -0.22], [0.36, -0.08]], o, boneD, 0.08, 0.022, -1);
      A(bone, strandGeo([[0.04, 0.18, 0], [0.24, 0.27, 0], [0.46, 0.22, 0], [0.62, 0.08, 0]], 0.028, 0.016, 0.8, 4, 8), [o[0], o[1], 0]);
      for (const k of [-1, 1]) A(boneD, C.ico(0.06, 0), [xf(1.2) + 0.02, 1.2 + k * 0.1, 0], [k, 0, 0], [1, 0.8, 1.2]);
      for (const k of [-1, 1]) A(leathD, C.box(0.2, 0.035, 0.1), [0.06, 1.2, 0], [0, 0, k * 0.7]); A(leath, C.cyl(0.062, 0.062, 0.07, 6), [xf(1.32), 1.32, 0]);
      crack([o[0] + 0.3, o[1] - 0.02, 0], 0.12, 0.5); crack([o[0] + 0.55, o[1] - 0.25, 0], 0.1, -0.3); rivet([o[0] + 0.12, o[1] + 0.12, 0.04]); rivet([o[0] + 0.12, o[1] - 0.04, 0.04]);
      A(steel, C.cone(0.03, 0.2, 4), [xf(1.42), 1.5, 0]); for (let i = 0; i < 3; i++) A(i % 2 ? boneD : bone, C.cyl(0.055, 0.05, 0.045, 6), [xf(1.36 - i * 0.05), 1.36 - i * 0.05, 0], [0, i, 0]);
      A(leathD, C.cyl(0.005, 0.005, 0.14, 3), [xf(0.95) - 0.06, 0.88, 0]); A(boneD, C.cone(0.02, 0.09, 4), [xf(0.95) - 0.06, 0.77, 0], [Math.PI, 0, 0]);
      return { y0: 0.9, len: 0.55, r: 0.32 };
    }
    case 'axe': { // TUSK HATCHET
      const xf = haft(-0.15, 0.88, 0.036, 0.045); wraps(xf, [-0.08, 0.02, 0.12, 0.58, 0.7], 0.036); pommel(xf, -0.17, 0.036, false);
      A(bone, strandGeo([[-0.06, 0.64, 0], [0.12, 0.77, 0], [0.3, 0.73, 0], [0.42, 0.56, 0], [0.42, 0.36, 0]], 0.075, 0.016, 0.45, 6, 12)); A(boneD, strandGeo([[0.42, 0.56, 0], [0.43, 0.4, 0], [0.4, 0.3, 0]], 0.03, 0.01, 0.5, 4, 6));
      edgeTeeth([[0.14, 0.73], [0.3, 0.69], [0.38, 0.54]], [0, 0], boneD, 0.06, 0.016, -1);
      A(steelD, poly('tkflint', [[0, 0], [-0.12, 0.05], [-0.15, -0.02], [-0.1, -0.08]], 0.05, 0.01), [xf(0.68) - 0.02, 0.68, 0]);
      for (const k of [-1, 1]) A(leathD, C.box(0.13, 0.035, 0.08), [xf(0.68), 0.68, 0], [0, 0, k * 0.7]); rivet([xf(0.68), 0.68, 0.045]);
      return { y0: 0.5, len: 0.3, r: 0.2 };
    }
    case 'mace': { // RIBCAGE MAUL
      const xf = haft(-0.1, 0.78, 0.042, 0.035); wraps(xf, [-0.04, 0.06, 0.16, 0.26, 0.62], 0.042); A(boneD, C.ico(0.055, 0), [xf(-0.13), -0.13, 0], [0, 0, 0], [1.2, 1, 1]);
      A(wood, C.ico(0.17, 1), [0.0, 0.94, 0], [0.3, 0.5, 0], [0.85, 1.2, 0.85]); for (let i = 0; i < 5; i++) A(wood, C.ico(0.05, 0), [Math.cos(i * 1.3) * 0.13, 0.86 + i * 0.05, Math.sin(i * 1.3) * 0.13]);
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, P = [[0, 0, 0], [Math.cos(a) * 0.21, 0.12, Math.sin(a) * 0.21], [Math.cos(a) * 0.19, 0.32, Math.sin(a) * 0.19], [Math.cos(a) * 0.07, 0.44, Math.sin(a) * 0.07]]; A(i % 2 ? boneD : bone, strandGeo(P, 0.026, 0.014, 1, 5, 10), [0, 0.74, 0]); A(bone, C.cone(0.018, 0.08, 4), [Math.cos(a) * 0.23, 0.92, Math.sin(a) * 0.23], [Math.sin(a) * 1.6, 0, -Math.cos(a) * 1.6]); }
      A(leathD, C.cyl(0.13, 0.13, 0.05, 6), [0, 0.8, 0]); A(leath, C.cyl(0.1, 0.1, 0.04, 6), [0, 1.14, 0]); A(boneD, C.cone(0.05, 0.16, 5), [0, 1.22, 0]);
      return { y0: 0.75, len: 0.4, r: 0.22 };
    }
    case 'sword': { // FANG MACHETE
      const P = [[-0.07, 0], [0.09, 0], [0.15, 0.36], [0.21, 0.7], [0.15, 0.94], [0.04, 1.08], [0.0, 0.96], [-0.06, 0.92], [-0.1, 0.74], [-0.06, 0.7], [-0.1, 0.52], [-0.06, 0.48], [-0.1, 0.32]];
      A(bone, poly('bcmach2', P, 0.05, 0.016), [0, 0.22, 0]);
      A(boneD, poly('bcmachE', [[0.09, 0], [0.15, 0.36], [0.21, 0.7], [0.15, 0.94], [0.12, 0.92], [0.17, 0.7], [0.11, 0.36], [0.06, 0]], 0.058, 0.004), [0, 0.22, 0]);
      for (let i = 0; i < 3; i++) tooth(bone, [-0.11, 0.6 + i * 0.2, 0], 0.08, 1.3, 0.022);
      A(boneD, strandGeo([[0.0, 0.3, 0], [0.04, 0.7, 0], [0.04, 1.0, 0]], 0.012, 0.008, 1, 3, 6), [0, 0.2, 0.026], [0, 0, 0], 1, true); crack([0.06, 0.62, 0], 0.14, 0.3); crack([-0.02, 0.9, 0], 0.1, -0.4);
      for (const k of [-1, 1]) A(boneD, C.ico(0.045, 0), [k * 0.07, 0.24, 0], [0, 0, 0], [1, 1.1, 1.3]);
      for (const k of [-1, 1]) A(leathD, C.box(0.2, 0.03, 0.08), [0, 0.2, 0], [0, 0, k * 0.5]);
      const xf = haft(-0.12, 0.2, 0.036, 0.0, leath); wraps(xf, [-0.08, 0.0, 0.08, 0.16], 0.036, leathD); A(boneD, C.cone(0.03, 0.12, 4), [0.02, -0.18, 0], [0, 0, 2.6]); A(boneD, C.cone(0.03, 0.1, 4), [-0.02, -0.18, 0], [0, 0, -2.6]);
      return { y0: 0.3, len: 0.95, r: 0.1 };
    }
    case 'greatsword': { // SPINE CLEAVER
      A(steelD, C.box(0.05, 1.5, 0.03), [0, 0.95, 0]);
      for (let i = 0; i < 8; i++) { const y = 0.3 + i * 0.18, w = 0.13 - i * 0.008; A(i % 2 ? boneD : bone, poly('bcvert2', [[-1, 0], [1, 0], [0.75, 0.6], [0.6, 0.85], [0, 1], [-0.6, 0.85], [-0.75, 0.6]], 0.06, 0.01), [0, y, 0], [0, 0, 0], [w, 0.17, 1]); tooth(boneD, [w + 0.03, y + 0.08, 0], 0.08, -1.5, 0.018); tooth(boneD, [-w - 0.02, y + 0.1, 0], 0.05, 1.5, 0.014); if (i % 3 === 1) A(leathD, C.box(w * 2.1, 0.02, 0.07), [0, y + 0.02, 0]); }
      A(bone, C.cone(0.07, 0.32, 4), [0, 1.84, 0], [0, 0.78, 0], [1, 1, 0.5]);
      A(bone, poly('bcpelvis2', [[-0.3, 0.02], [-0.16, -0.06], [0, 0.0], [0.16, -0.06], [0.3, 0.02], [0.22, 0.13], [0, 0.08], [-0.22, 0.13]], 0.08, 0.014), [0, 0.2, 0]);
      for (const k of [-1, 1]) { A(boneD, strandGeo([[0, 0, 0], [k * 0.09, 0.08, 0], [k * 0.09, 0.22, 0], [k * 0.02, 0.28, 0]], 0.032, 0.008, 1, 5, 8), [k * 0.28, 0.24, 0]); rivet([k * 0.12, 0.22, 0.045]); }
      const xf = haft(-0.36, 0.2, 0.042, 0.02, leath); wraps(xf, [-0.3, -0.2, -0.1, 0.0, 0.1], 0.042, leathD); pommel(xf, -0.38, 0.042);
      return { y0: 0.4, len: 1.4, r: 0.12 };
    }
    case 'bow': { // ANTLER BOW
      for (const s of [-1, 1]) { const P = [[-0.06, 0.45, 0], [-0.16, 0.45 + s * 0.3, 0], [-0.12, 0.45 + s * 0.58, 0], [0.04, 0.45 + s * 0.76, 0]]; A(bone, strandGeo(P, 0.047, 0.02, 0.9, 6, 12)); for (const [t, l] of [[1, 0.17], [2, 0.14]]) { const p = P[t]; tooth(boneD, [p[0] - 0.07, p[1] + s * 0.03, 0], l, s > 0 ? 1.0 : Math.PI - 1.0, 0.022); } A(boneD, C.cyl(0.062, 0.058, 0.04, 6), [-0.07, 0.45 + s * 0.15, 0]); }
      wraps(() => -0.06, [0.37, 0.43, 0.49, 0.55], 0.046, leath); A(F(0xe8dcc0), C.cyl(0.005, 0.005, 1.5, 3), [0.04, 0.45, 0], [0, 0, 0], 1, true);
      for (let i = 0; i < 3; i++) A(i % 2 ? boneD : bone, C.ico(0.024, 0), [-0.1, 0.36 - i * 0.05, 0.04]);
      return { y0: -0.3, len: 1.5, r: 0.12 };
    }
    case 'staff': { // TOTEM CALLER
      const xf = haft(-0.12, 1.5, 0.044, 0.07); wraps(xf, [0.55, 0.65, 0.75, 1.25, 1.35], 0.044); pommel(xf, -0.13, 0.044, false);
      const tx = xf(1.5); A(bone, C.ico(0.17, 0), [tx, 1.68, 0], [0.4, 0.2, 0], [1, 0.85, 1.2]); A(bone, C.cone(0.09, 0.32, 4), [tx, 1.6, 0.22], [1.9, 0, 0], [1, 1, 0.7]); for (const k of [-1, 1]) { A(leathD, C.ico(0.035, 0), [tx + k * 0.07, 1.7, 0.12]); A(boneD, strandGeo([[0, 0, 0], [k * 0.06, -0.08, -0.1], [k * 0.08, -0.24, -0.16]], 0.035, 0.008, 0.5, 4, 6), [tx + k * 0.08, 1.72, -0.06]); }
      for (const y of [1.48, 1.53]) A(boneD, C.tor(0.08, 0.022, 4, 8), [tx, y, 0], [Math.PI / 2, 0, 0]);
      for (let i = 0; i < 3; i++) { const a = i * 2.1; A(leathD, C.cyl(0.006, 0.006, 0.18, 3), [tx + Math.cos(a) * 0.09, 1.38, Math.sin(a) * 0.09]); A(bone, C.oct(0.032), [tx + Math.cos(a) * 0.09, 1.28, Math.sin(a) * 0.09], [0, 0, 0], [0.7, 1.6, 0.7]); }
      return { y0: 1.5, len: 0.25, r: 0.15 };
    }
  } else switch (type) {
    case 'greataxe': { // RIMEWARD GLAIVE-AXE
      const xf = haft(-0.55, 1.5, 0.042, 0.0); wraps(xf, [-0.4, -0.3, -0.2, 0.3, 0.6, 0.9, 1.0], 0.042); pommel(xf, -0.57, 0.042);
      A(steel, crescentGeo('rmcres2', 0.52, 0.38, 0.2, 2.6), [-0.1, 1.15, 0], [0, 0, 0], [1, 1, 1.6]); A(steelL, crescentGeo('rmcresE2', 0.535, 0.5, 0.05, 2.5), [-0.1, 1.15, 0], [0, 0, 0], [1, 1, 1.8]);
      A(ice, crescentGeo('rmcresI', 0.33, 0.25, 0.1, 2.2), [-0.06, 1.15, 0], [0, 0, 0], [1, 1, 1.4]);
      for (let i = 0; i < 5; i++) { const a = -0.95 + i * 0.475; A(rune, C.box(0.03, 0.012, 0.075), [-0.1 + Math.cos(a) * 0.43, 1.15 + Math.sin(a) * 0.43, 0], [0, 0, a], 1, true); }
      for (let i = 0; i < 3; i++) { const a = -0.6 + i * 0.6; tooth(ice, [-0.1 + Math.cos(a) * 0.56, 1.15 + Math.sin(a) * 0.56, 0], 0.09, Math.atan2(-Math.cos(a), Math.sin(a)), 0.022); }
      A(steel, C.box(0.2, 0.08, 0.07), [0.04, 1.15, 0]); A(gem, C.cyl(0.06, 0.06, 0.06, 6), [0, 1.15, 0.02], [Math.PI / 2, 0, 0]); A(steelD, C.tor(0.07, 0.012, 4, 6), [0, 1.15, 0.05]); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; A(steelD, C.box(0.012, 0.1, 0.012), [Math.cos(a) * 0.05, 1.15 + Math.sin(a) * 0.05, 0.06], [0, 0, a]); }
      A(steel, strandGeo([[0, 0, 0], [-0.14, 0.05, 0], [-0.25, -0.04, 0], [-0.22, -0.14, 0]], 0.04, 0.008, 0.6, 4, 8), [-0.03, 1.15, 0]); rivet([0.08, 1.15, 0.04]);
      A(ice, C.oct(0.055), [xf(1.5), 1.64, 0], [0, 0, 0], [0.7, 2.6, 0.7]); for (const k of [-1, 1]) A(ice, C.oct(0.03), [xf(1.5) + k * 0.05, 1.58, 0], [0, 0, k * 0.5], [0.6, 2, 0.6]);
      return { y0: 0.95, len: 0.45, r: 0.3 };
    }
    case 'axe': { // FROSTBITE BEARDED AXE
      const xf = haft(-0.15, 0.9, 0.035, 0.0); wraps(xf, [-0.08, 0.02, 0.12, 0.22, 0.55], 0.035); pommel(xf, -0.17, 0.035, false);
      const P = [[0, 0.09], [0.18, 0.13], [0.3, 0.07], [0.33, -0.12], [0.26, -0.32], [0.14, -0.42], [0.06, -0.36], [0.12, -0.3], [0.15, -0.12], [0, -0.04]];
      A(steel, poly('rmbeard2', P, 0.04, 0.012), [0.02, 0.76, 0]); A(steelL, poly('rmbeardE2', [[0.3, 0.07], [0.35, 0.07], [0.38, -0.12], [0.3, -0.35], [0.16, -0.46], [0.14, -0.42], [0.26, -0.32], [0.33, -0.12]], 0.046, 0.004), [0.02, 0.76, 0]);
      A(rune, strandGeo([[0.22, 0.85, 0], [0.27, 0.78, 0], [0.27, 0.62, 0], [0.2, 0.46, 0]], 0.01, 0.007, 0.6, 3, 10), [0, 0, 0.034], [0, 0, 0], 1, true);
      for (const [x, y] of [[0.08, 0.82], [0.08, 0.72], [0.15, 0.82]]) rivet([x, y, 0.034]); A(steelD, C.box(0.1, 0.11, 0.08), [xf(0.78) - 0.07, 0.78, 0]);
      for (let i = 0; i < 3; i++) A(ice, C.oct(0.034), [xf(0.9) - 0.04 + i * 0.035, 0.93 + (i === 1 ? 0.06 : 0), 0], [0, 0, (i - 1) * 0.5], [0.6, 2.4, 0.6]);
      return { y0: 0.6, len: 0.3, r: 0.2 };
    }
    case 'mace': { // HAILSTONE MORNINGSTAR
      const xf = haft(-0.1, 0.8, 0.04, 0.0); wraps(xf, [-0.04, 0.06, 0.16, 0.5, 0.6, 0.7], 0.04); pommel(xf, -0.12, 0.04);
      A(steel, C.ico(0.12, 0), [0, 0.94, 0]); A(steelD, C.tor(0.12, 0.02, 4, 6), [0, 0.94, 0], [Math.PI / 2, 0, 0]); A(steelD, C.cyl(0.07, 0.06, 0.1, 6), [0, 0.8, 0]);
      const prism = (p, dir, L, r) => { const rz = Math.atan2(-dir[0], dir[1]), rx = Math.atan2(dir[2], Math.hypot(dir[0], dir[1])); A(ice, C.cyl(r, r, L, 6), [p[0] + dir[0] * L / 2, p[1] + dir[1] * L / 2, p[2] + dir[2] * L / 2], [rx, 0, rz]); A(gem, C.cone(r, r * 2.2, 6), [p[0] + dir[0] * (L + r * 1.1), p[1] + dir[1] * (L + r * 1.1), p[2] + dir[2] * (L + r * 1.1)], [rx, 0, rz]); };
      const D = [[1, 0.3, 0], [-1, 0.3, 0], [0, 0.3, 1], [0, 0.3, -1], [0.7, 0.9, 0.5], [-0.7, 0.9, -0.5], [0.6, -0.4, -0.7], [-0.6, -0.4, 0.7], [0, 1, 0]];
      D.forEach((d, i) => { const l = Math.hypot(...d), u = d.map((v) => v / l); prism([u[0] * 0.08, 0.94 + u[1] * 0.08, u[2] * 0.08], u, i === 8 ? 0.16 : 0.12, 0.034); });
      return { y0: 0.8, len: 0.3, r: 0.24 };
    }
    case 'sword': { // RIMEWARD LONGSWORD
      A(steel, poly('rmsw2', [[-0.075, 0], [0.075, 0], [0.08, 0.85], [0, 1.06], [-0.08, 0.85]], 0.032, 0.012), [0, 0.22, 0]); A(steelL, poly('rmswE', [[0.04, 0], [0.075, 0], [0.08, 0.85], [0, 1.06], [0.0, 0.98], [0.05, 0.85]], 0.036, 0.002), [0, 0.22, 0]);
      A(frost, C.box(0.024, 0.72, 0.062), [0, 0.6, 0]); for (let i = 0; i < 5; i++) A(rune, C.box(i % 2 ? 0.034 : 0.02, 0.034, 0.068), [0, 0.34 + i * 0.13, 0], [0, 0, i % 2 ? 0.8 : 0], 1, true);
      A(ice, poly('rmridge', [[0, 0], [-0.04, 0.1], [-0.01, 0.12], [-0.06, 0.26], [-0.02, 0.28], [-0.07, 0.44], [-0.02, 0.46], [-0.05, 0.6], [0, 0.66]], 0.03, 0.006), [-0.075, 0.32, 0]);
      A(steel, poly('rmguard', [[-0.24, -0.02], [-0.12, 0.03], [0, 0.04], [0.12, 0.03], [0.24, -0.02], [0.2, -0.08], [0.1, -0.02], [0, -0.03], [-0.1, -0.02], [-0.2, -0.08]], 0.07, 0.012), [0, 0.2, 0]);
      for (const k of [-1, 1]) { A(ice, C.oct(0.028), [k * 0.25, 0.16, 0], [0, 0, k * 0.6], [0.6, 2, 0.6]); rivet([k * 0.12, 0.21, 0.04]); } A(gem, C.cyl(0.04, 0.04, 0.05, 6), [0, 0.2, 0.02], [Math.PI / 2, 0, 0]);
      const xf = haft(-0.1, 0.17, 0.034, 0.0, leath); wraps(xf, [-0.06, 0.02, 0.1], 0.034); pommel(xf, -0.12, 0.034, false); A(gem, C.oct(0.026), [0, -0.2, 0]);
      return { y0: 0.3, len: 0.95, r: 0.08 };
    }
    case 'greatsword': { // GLACIER EDGE
      A(steel, poly('rmgs2', [[-0.1, 0], [0.11, 0], [0.13, 0.4], [0.11, 1.2], [0.0, 1.55], [-0.1, 1.3]], 0.036, 0.012), [0, 0.22, 0]); A(steelL, poly('rmgsE', [[-0.1, 0], [-0.07, 0], [-0.07, 1.28], [0.0, 1.5], [0.0, 1.55], [-0.1, 1.3]], 0.04, 0.002), [0, 0.22, 0]);
      A(ice, poly('rmglac', [[0, 0], [0.08, 0.06], [0.05, 0.14], [0.12, 0.22], [0.06, 0.32], [0.1, 0.44], [0.04, 0.52], [0.09, 0.66], [0.03, 0.76], [0.06, 0.9], [0, 0.98]], 0.032, 0.006), [0.11, 0.42, 0]);
      A(frost, C.box(0.026, 1.0, 0.066), [0.0, 0.85, 0]); for (let i = 0; i < 6; i++) A(rune, C.box(i % 2 ? 0.04 : 0.022, 0.036, 0.072), [0.0, 0.42 + i * 0.18, 0], [0, 0, i % 2 ? 0.8 : 0], 1, true);
      A(steel, poly('rmgg', [[-0.3, 0.02], [-0.16, 0.06], [0, 0.07], [0.16, 0.06], [0.3, 0.02], [0.34, 0.12], [0.18, 0.1], [0, 0.11], [-0.18, 0.1], [-0.34, 0.12]], 0.08, 0.014), [0, 0.16, 0]);
      for (const k of [-1, 1]) { A(ice, C.oct(0.04), [k * 0.36, 0.3, 0], [0, 0, -k * 0.3], [0.7, 2.4, 0.7]); rivet([k * 0.16, 0.22, 0.05]); } A(gem, C.cyl(0.05, 0.05, 0.06, 6), [0, 0.22, 0.02], [Math.PI / 2, 0, 0]);
      const xf = haft(-0.4, 0.16, 0.042, 0.0, leath); wraps(xf, [-0.32, -0.22, -0.12, -0.02, 0.08], 0.042); pommel(xf, -0.42, 0.042);
      return { y0: 0.4, len: 1.4, r: 0.14 };
    }
    case 'bow': { // ICICLE LONGBOW
      for (const s of [-1, 1]) { const P = [[-0.06, 0.45, 0], [-0.15, 0.45 + s * 0.35, 0], [-0.06, 0.45 + s * 0.66, 0], [0.04, 0.45 + s * 0.74, 0]]; A(steelD, strandGeo(P, 0.037, 0.018, 0.7, 6, 12)); for (let i = 0; i < 4; i++) A(ice, C.cone(0.024, 0.14 - i * 0.025, 5), [-0.17 + i * 0.03, 0.45 + s * (0.22 + i * 0.12), 0], [0, 0, s > 0 ? 0.5 : Math.PI - 0.5]); A(steel, C.box(0.05, 0.12, 0.05), [-0.13, 0.45 + s * 0.22, 0], [0, 0, s * 0.3]); rivet([-0.13, 0.45 + s * 0.22, 0.03]); }
      wraps(() => -0.06, [0.37, 0.43, 0.49, 0.55], 0.042, frost); A(gem, C.cyl(0.045, 0.045, 0.04, 6), [-0.11, 0.45, 0], [0, 0, Math.PI / 2]);
      A(F(0xd8f0ff, { emissive: 0x4ab8ff, ei: 0.8 }), C.cyl(0.005, 0.005, 1.5, 3), [0.04, 0.45, 0], [0, 0, 0], 1, true);
      return { y0: -0.3, len: 1.5, r: 0.12 };
    }
    case 'staff': { // RIMEWARD SPIRE
      const xf = haft(-0.12, 1.55, 0.042, 0.0); wraps(xf, [0.35, 0.45, 0.55, 1.05, 1.15, 1.4], 0.042); pommel(xf, -0.14, 0.042);
      A(steel, C.cyl(0.1, 0.055, 0.1, 6), [0, 1.58, 0]); for (let i = 0; i < 6; i++) rivet([Math.cos(i) * 0.085, 1.6, Math.sin(i) * 0.085]);
      A(gem, C.oct(0.085), [0, 1.76, 0], [0, 0.4, 0], [1, 1.5, 1]); for (let i = 0; i < 3; i++) A(steelD, C.box(0.012, 0.22, 0.012), [Math.cos(i * 2.1) * 0.07, 1.76, Math.sin(i * 2.1) * 0.07]);
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; A(ice, C.oct(0.04), [Math.cos(a) * 0.14, 1.72, Math.sin(a) * 0.14], [Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45], [0.6, 3.0 - (i % 2) * 0.9, 0.6]); }
      return { y0: 1.55, len: 0.3, r: 0.18 };
    }
  }
  return null;
}
// ORANGE legendaries of the Sunken Colosseum (Lv60): sunlit-gold arena relics with sea-glass and living water.
function coloWeapon(type, A, M, X) {
  const gold = mat(0xffc83a, { metal: true, metalness: 0.5, rough: 0.3 }), bronze = mat(0xc8843a, { metal: true, metalness: 0.45, rough: 0.4 }), marble = pmetal(0xf4efe4);
  const glass = mat(0x9afcec, { emissive: 0x2ad8c8, ei: 1.4 }), foam = mat(0xffffff, { emissive: 0xbff8ff, ei: 0.7 }), water = mat(0x6ad8ff, { emissive: 0x1a9ae8, ei: 1.4, opacity: 0.7 }), sun = mat(0xfff0b0, { emissive: 0xffc84a, ei: 1.8 });
  const leaves = (c, r, n, span = Math.PI * 1.1, s = 1) => { for (let i = 0; i < n; i++) { const a = -span / 2 + span * i / (n - 1); for (const k of [-1, 1]) A(gold, wleafGeo(), [c[0] + k * Math.sin(a) * r, c[1] - Math.cos(a) * r * 0.4, c[2]], [0, 0, k * (a + 0.9)], s); } };
  const trident = (p, s = 1, down = false) => { const R = down ? Math.PI : 0; A(gold, C.cyl(0.02 * s, 0.02 * s, 0.1 * s, 6), [p[0], p[1] + (down ? -0.05 : 0.05) * s, p[2]]); for (const k of [-1, 0, 1]) A(gold, C.cone(0.022 * s, (k ? 0.12 : 0.16) * s, 5), [p[0] + k * 0.045 * s, p[1] + (down ? -1 : 1) * (0.14 + (k ? 0 : 0.02)) * s, p[2]], [R, 0, 0]); A(gold, C.tor(0.045 * s, 0.01 * s, 4, 10, Math.PI), [p[0], p[1] + (down ? -0.08 : 0.08) * s, p[2]], [0, 0, down ? 0 : Math.PI]); };
  const grip = (len) => { A(mat(0x5a2a18), C.cyl(0.036, 0.04, len, 10), [0, 0.08 - (len - 0.22) / 2, 0]); for (let i = 0; i < 4; i++) A(gold, C.tor(0.04, 0.008, 4, 12), [0, 0.15 - i * len / 4, 0], [Math.PI / 2, 0, 0]); };
  const drops = (c, r, n = 3, v = 1.6) => { const O = X.pv(c); for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; O.A(water, C.sph(0.035, 8, 6), [Math.cos(a) * r, Math.sin(a * 2) * 0.03, Math.sin(a) * r], [0, 0, 0], [1, 1.3, 1], true); } X.spin(O.p, 'y', v); };
  if (type === 'sword') { // TIDEBREAKER: a breaking wave frozen into a blade; the crest curls back over a hollow where a sea-glass pearl spins
    const L = 1.05, W = 0.075;
    A(marble, shapeGeo('tidebl', (q) => { q.moveTo(W, 0); q.quadraticCurveTo(W * 1.3, L * 0.5, W * 0.4, L * 0.98); q.lineTo(0.02, L + 0.2); q.quadraticCurveTo(-W * 1.0, L * 0.92, -W * 2.2, L * 0.86); q.quadraticCurveTo(-W * 3.6, L * 0.82, -W * 3.4, L * 0.64); q.quadraticCurveTo(-W * 3.1, L * 0.5, -W * 2.2, L * 0.54); q.quadraticCurveTo(-W * 2.6, L * 0.62, -W * 2.0, L * 0.66); q.quadraticCurveTo(-W * 1.2, L * 0.6, -W * 1.4, L * 0.4); q.quadraticCurveTo(-W * 1.5, L * 0.2, -W, 0); q.closePath();
      const h = new THREE.Path(); h.absellipse(-W * 0.35, L * 0.42, W * 0.5, L * 0.1, 0, Math.PI * 2, true); q.holes.push(h); }, 0.035, 0.012, 8), [0, 0.24, 0]);
    A(glass, shapeGeo('tideedge', (q) => { q.moveTo(W, 0); q.quadraticCurveTo(W * 1.3, L * 0.5, W * 0.4, L * 0.98); q.lineTo(0.02, L + 0.2); q.lineTo(W * 0.2, L * 0.98); q.quadraticCurveTo(W * 1.0, L * 0.5, W * 0.7, 0); q.closePath(); }, 0.04, 0.004, 8), [0, 0.24, 0]);
    for (let i = 0; i < 6; i++) { const t = i / 5; A(foam, C.sph(0.02 + (i % 2) * 0.008, 6, 5), [-W * (2.2 + Math.sin(t * Math.PI) * 1.3), 0.24 + L * (0.86 - t * 0.3), 0.02], [0, 0, 0], 1, true); }
    const pearl = X.pv([-W * 0.35, 0.24 + L * 0.42, 0]); pearl.A(glass, C.sph(0.05, 12, 10)); X.spin(pearl.p, 'y', 2.0);
    leaves([0, 0.2, 0], 0.11, 4, Math.PI * 0.9, 0.9); A(gold, C.rbox(0.16, 0.05, 0.08, 0.02), [0, 0.2, 0]); A(sun, C.sph(0.035, 10, 8), [0, 0.21, 0.04], [0, 0, 0], [1, 1, 0.6]);
    grip(0.22); trident([0, -0.06, 0], 0.8, true); drops([-W * 0.35, 0.24 + L * 0.42, 0], 0.14, 3);
    return { y0: 0.3, len: L, r: 0.12, halo: [-0.05, 0.24 + L * 0.5, 0, 0.75] };
  }
  if (type === 'greatsword') { // TIDEBREAKER GREATBLADE: twin parallel blades with a column of living water between; a champion's medallion spins behind the guard
    const L = 1.6, W = 0.07, gap = 0.09;
    for (const s of [-1, 1]) A(marble, shapeGeo('tgbl', (q) => { q.moveTo(0, 0); q.lineTo(W * 2, 0); q.quadraticCurveTo(W * 2.4, L * 0.6, W * 1.2, L); q.lineTo(0, L + 0.25); q.closePath(); }, 0.035, 0.012, 6), [s * gap, 0.26, 0], [0, s > 0 ? 0 : Math.PI, 0]);
    for (const s of [-1, 1]) A(glass, C.box(0.012, L * 0.9, 0.04), [s * (gap + W * 2.1), 0.26 + L * 0.42, 0], [0, 0, -s * 0.04], 1, true);
    A(water, C.box(gap * 1.6, L * 0.95, 0.025), [0, 0.26 + L * 0.47, 0], [0, 0, 0], 1, true);
    const B = X.pv([0, 0.26 + L * 0.5, 0]); for (let i = 0; i < 5; i++) B.A(foam, C.sph(0.022, 6, 5), [0, (i - 2) * L * 0.18, 0], [0, 0, 0], 1, true); X.bob(B.p, L * 0.09, 1.6); // bubbles rising in the water column
    A(gold, shapeGeo('tggd', (q) => { q.moveTo(-0.34, 0.02); q.quadraticCurveTo(-0.2, -0.06, 0, -0.04); q.quadraticCurveTo(0.2, -0.06, 0.34, 0.02); q.quadraticCurveTo(0.42, 0.14, 0.3, 0.12); q.quadraticCurveTo(0.12, 0.06, 0, 0.08); q.quadraticCurveTo(-0.12, 0.06, -0.3, 0.12); q.quadraticCurveTo(-0.42, 0.14, -0.34, 0.02); }, 0.09, 0.016, 6), [0, 0.2, 0]);
    leaves([0, 0.24, 0.0], 0.26, 5, Math.PI * 1.0, 1.1);
    const M_ = X.pv([0, 0.3, -0.06]); M_.A(gold, C.cyl(0.2, 0.2, 0.025, 24), [0, 0, 0], [Math.PI / 2, 0, 0]); M_.A(sun, C.cyl(0.12, 0.12, 0.03, 18), [0, 0, 0], [Math.PI / 2, 0, 0]); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; M_.A(gold, C.cone(0.04, 0.12, 4), [Math.cos(a) * 0.25, Math.sin(a) * 0.25, 0], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); } M_.p.scale.setScalar(1.25); X.spin(M_.p, 'z', 0.8);
    grip(0.44); trident([0, -0.32, 0], 1, true);
    return { y0: 0.4, len: L, r: 0.14, halo: [0, 0.26, -0.07, 0.8] };
  }
  if (type === 'greataxe') { // TIDEBREAKER CLEAVER: a toothed whirlpool ring blade around a spinning vortex; a trident on the back
    const H = 1.12;
    A(bronze, strandGeo([[0, -0.42, 0], [0.01, 0.4, 0], [0, H + 0.2, 0]], 0.042, 0.036, 1, 8, 4)); grip(0.32); A(gold, C.cone(0.05, 0.12, 8), [0, -0.48, 0], [Math.PI, 0, 0]);
    for (let i = 0; i < 6; i++) A(gold, C.tor(0.046, 0.01, 4, 10), [0, 0.2 + i * 0.14, 0], [Math.PI / 2, 0, 0]);
    const cx = 0.34, R = 0.3;
    A(marble, C.tor(R, 0.07, 6, 32), [cx, H - 0.05, 0], [0, 0, 0], [1, 1, 0.35]); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; if (Math.cos(a) < -0.7) continue; A(i % 2 ? glass : marble, C.cone(0.05, 0.14, 4), [cx + Math.cos(a) * (R + 0.08), H - 0.05 + Math.sin(a) * (R + 0.08), 0], [0, 0, a - Math.PI / 2 - 0.35], [1, 1, 0.35]); }
    A(gold, C.box(0.3, 0.06, 0.05), [0.12, H - 0.05, 0]);
    const V = X.pv([cx, H - 0.05, 0]); for (let k = 0; k < 2; k++) { const pts = []; for (let i = 0; i <= 10; i++) { const t = i / 10, a = t * Math.PI * 2.5 + k * Math.PI; pts.push([Math.cos(a) * (0.03 + t * 0.2), Math.sin(a) * (0.03 + t * 0.2), 0]); } V.A(k ? water : glass, strandGeo(pts, 0.012, 0.03, 0.5, 4, 20), [0, 0, 0], [0, 0, 0], 1, true); } V.A(sun, C.sph(0.05, 10, 8)); X.spin(V.p, 'z', -3.0);
    trident([-0.1, H - 0.05, 0], 1.1); A(gold, C.box(0.12, 0.04, 0.04), [-0.05, H - 0.05, 0]); // back spike = trident pointing out
    A(gold, C.cone(0.04, 0.22, 6), [0, H + 0.3, 0]);
    return { y0: H - 0.3, len: 0.5, r: 0.36, halo: [cx, H - 0.05, 0, 0.9] };
  }
  if (type === 'mace') { // STEWARD'S SALTMACE: the head is a champion's crested helm with a glowing visor; salt crystals orbit it
    const hy = 0.95;
    A(bronze, C.cyl(0.036, 0.044, 0.86, 10), [0, 0.35, 0]); for (let i = 0; i < 4; i++) A(gold, C.tor(0.046, 0.01, 4, 10), [0, 0.2 + i * 0.12, 0], [Math.PI / 2, 0, 0]); A(mat(0x5a2a18), C.cyl(0.048, 0.048, 0.18, 10), [0, 0.04, 0]); trident([0, -0.08, 0], 0.7, true);
    A(gold, C.sph(0.16, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), [0, hy, 0]); A(gold, C.cyl(0.16, 0.13, 0.16, 16, true), [0, hy - 0.08, 0]);
    A(mat(0x241818), C.box(0.2, 0.035, 0.05), [0, hy - 0.02, 0.135]); A(sun, C.box(0.17, 0.018, 0.05), [0, hy - 0.02, 0.145], [0, 0, 0], 1, true); A(sun, C.box(0.03, 0.1, 0.05), [0, hy - 0.08, 0.14], [0, 0, 0], 1, true); // T-visor
    for (let i = 0; i < 9; i++) { const a = -1.3 + i * 0.325; A(i % 2 ? glass : mat(0xd83a2a), wflameGeo(), [Math.sin(a) * 0.17, hy + Math.cos(a) * 0.17, 0], [0, Math.PI / 2, -a], [1.2, 1.4, 1]); } // transverse crest
    for (const s of [-1, 1]) A(gold, wingGeo('smw', 0.5), [s * 0.15, hy - 0.08, 0], [0, s > 0 ? 0 : Math.PI, -0.3]);
    const O = X.pv([0, hy, 0]); for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; O.A(i % 2 ? glass : foam, C.oct(0.04), [Math.cos(a) * 0.3, Math.sin(i * 2.1) * 0.06, Math.sin(a) * 0.3], [0.3, a, 0], [0.8, 1.6, 0.8], true); } X.spin(O.p, 'y', 1.1);
    return { y0: hy - 0.15, len: 0.35, r: 0.22, halo: [0, hy, 0.05, 0.85] };
  }
  if (type === 'bow') { // RIPTIDE RECURVE: two rearing waves that curl into spirals at the tips, foam fins on the back, a whirl at the grip
    for (const s of [-1, 1]) {
      const pts = [[-0.06, 0.45, 0], [-0.18, 0.45 + s * 0.3, 0], [-0.14, 0.45 + s * 0.6, 0], [0.0, 0.45 + s * 0.78, 0], [0.1, 0.45 + s * 0.72, 0], [0.06, 0.45 + s * 0.64, 0], [0.0, 0.45 + s * 0.68, 0]];
      A(marble, strandGeo(pts, 0.05, 0.012, 0.7, 6, 18)); A(glass, strandGeo(pts.slice(0, 4).map(([x, y]) => [x + 0.03, y, 0.0]), 0.012, 0.006, 1, 4, 10), [0, 0, 0.02], [0, 0, 0], 1, true);
      for (let i = 0; i < 4; i++) A(foam, wflameGeo(), [-0.2 + i * 0.012, 0.45 + s * (0.2 + i * 0.12), 0], [0, 0, s > 0 ? 1.9 + i * 0.1 : Math.PI - 1.9 - i * 0.1], [0.8, 0.7, 1]);
    }
    A(mat(0x5a2a18), C.cyl(0.05, 0.05, 0.22, 10), [-0.06, 0.45, 0]); trident([-0.02, 0.45, 0], 0.6); A(sun, C.sph(0.045, 10, 8), [-0.12, 0.45, 0]);
    A(sun, C.cyl(0.007, 0.007, 1.42, 4), [0.0, 0.45, 0], [0, 0, 0], 1, true);
    const W_ = X.pv([-0.1, 0.45, 0]); W_.A(water, C.tor(0.13, 0.02, 5, 24, Math.PI * 1.6), [0, 0, 0], [Math.PI / 2, 0, 0], 1, true); W_.A(glass, C.tor(0.17, 0.01, 4, 24, Math.PI * 1.2), [0, 0, 0], [Math.PI / 2, 0, 1], 1, true); X.spin(W_.p, 'y', 2.4);
    return { y0: -0.3, len: 1.5, r: 0.14, halo: [-0.12, 0.45, 0, 0.6] };
  }
  if (type === 'staff') { // DROWNED CROWN STAFF: a sunken king's crown hovers over the staff, chained to it, cradling a glowing pearl
    A(bronze, strandGeo([[0, -0.12, 0], [0.03, 0.6, 0.01], [-0.02, 1.2, 0], [0, 1.5, 0]], 0.044, 0.034, 1, 7, 8)); A(gold, C.cone(0.045, 0.1, 8), [0, -0.16, 0], [Math.PI, 0, 0]);
    for (let i = 0; i < 6; i++) A(mat(0xe8e0d0), C.sph(0.022, 6, 5), [Math.sin(i * 2.3) * 0.04, 0.3 + i * 0.18, Math.cos(i * 2.3) * 0.04], [0, 0, 0], [1, 0.7, 1]); // barnacles
    for (const s of [-1, 1]) A(gold, strandGeo([[0, 0, 0], [s * 0.1, 0.08, 0], [s * 0.14, 0.2, 0]], 0.03, 0.01, 1, 5, 6), [0, 1.48, 0]);
    const cy = 1.95, Cr = X.pv([0, cy, 0]); Cr.p.scale.setScalar(1.4);
    Cr.A(gold, C.cyl(0.17, 0.15, 0.08, 18, true), [0, 0, 0]); Cr.A(gold, C.tor(0.17, 0.018, 4, 22), [0, 0.04, 0], [Math.PI / 2, 0, 0]); Cr.A(gold, C.tor(0.15, 0.015, 4, 22), [0, -0.04, 0], [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; Cr.A(gold, C.cone(0.035, i % 2 ? 0.14 : 0.2, 4), [Math.cos(a) * 0.165, 0.12 + (i % 2 ? 0 : 0.03), Math.sin(a) * 0.165]); Cr.A(i % 2 ? glass : sun, C.oct(0.022), [Math.cos(a) * 0.172, 0.0, Math.sin(a) * 0.172], [0, 0, 0], 1, true); }
    X.spin(Cr.p, 'y', 0.6);
    A(glass, C.sph(0.12, 14, 10), [0, cy, 0]);
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4; for (let i = 0; i < 2; i++) { const t = (i + 0.5) / 2; A(gold, C.tor(0.014, 0.004, 4, 8), [Math.cos(a) * 0.15 * (1 - t * 0.7), 1.86 - t * 0.3, Math.sin(a) * 0.15 * (1 - t * 0.7)], [i % 2 ? Math.PI / 2 : 0, a, 0], 1, true); } }
    drops([0, cy, 0], 0.27, 4, -1.2);
    return { y0: cy - 0.2, len: 0.4, r: 0.24, halo: [0, cy, 0, 0.9] };
  }
  return null;
}

// returns fx (glow anchor) or null if the style does not apply to this weapon type
function specialWeapon(style, type, tier, A, M, X) {
  const { gold, leather } = M, two = type === 'greatsword' || type === 'greataxe';
  const grip = (len = 0.22) => { A(leather, C.cyl(0.035, 0.038, len, 10), [0, 0.08 - (len - 0.22) / 2, 0]); A(gold, C.sph(0.05, 12, 10), [0, -0.04 - (len - 0.22), 0]); };
  const silver = pmetal(0xe8eef8), cool = mat(0x8ad8ff, { emissive: 0x5ab4ff, ei: 1.4 }), gld = mat(0xffc83a, { metal: true, metalness: 0.45, rough: 0.4 });
  switch (style) {
    case 'ultra_dawnbreaker': { // blade widens into a sunrise crescent; sun-disc guard with 7 rays; long grip + gold ricasso
      const S = type === 'sword' ? 0.82 : 1, L = 1.3 * S, W = 0.065 * S;
      A(silver, shapeGeo(`dawnbl${S}`, (q) => { q.moveTo(-W, 0); q.lineTo(W, 0); q.lineTo(W * 1.5, L * 0.6); q.quadraticCurveTo(W * 2.6, L * 0.86, W * 2.9, L * 1.02); q.quadraticCurveTo(W * 1.2, L * 0.86, 0, L * 0.9); q.quadraticCurveTo(-W * 1.2, L * 0.86, -W * 2.9, L * 1.02); q.quadraticCurveTo(-W * 2.6, L * 0.86, -W * 1.5, L * 0.6); q.closePath(); }, 0.035, 0.014, 8), [0, 0.24, 0]);
      A(cool, C.box(0.02, L * 0.62, 0.05), [0, 0.3 + L * 0.31, 0]);
      A(mat(0xfff4c8, { emissive: 0xffe08a, ei: 1.3 }), crescentGeo(`dawncr${S}`, W * 2.6, W * 2.2, 0, 2.2), [0, 0.24 + L * 0.78, 0], [0, 0, Math.PI / 2], [1, 1, 1.2]);
      A(gld, C.cyl(0.14 * S, 0.14 * S, 0.05, 24), [0, 0.2, 0], [Math.PI / 2, 0, 0]); A(mat(0xfff0a8, { emissive: 0xffc83a, ei: 0.9 }), C.cyl(0.08 * S, 0.08 * S, 0.056, 18), [0, 0.2, 0], [Math.PI / 2, 0, 0]);
      for (let i = 0; i < 7; i++) { const a = Math.PI * (i / 6); A(gld, C.cone(0.035 * S, 0.12 * S, 4), [Math.cos(a) * 0.19 * S, 0.2 + Math.sin(a) * 0.19 * S, 0], [0, 0, a - Math.PI / 2], [1, 1, 0.45]); }
      A(gld, C.box(0.11 * S, 0.12, 0.05), [0, 0.3, 0]); grip(type === 'sword' ? 0.22 : 0.44);
      return { y0: 0.3 + L * 0.6, len: L * 0.4, r: 0.18, halo: [0, 0.24 + L * 0.85, 0, 0.7] };
    }
    case 'ultra_oathkeeper': { // slim straight blade, winged crossguard, teal gem pommel + ribbon
      const S = type === 'greatsword' ? 1.3 : 1, L = 1.0 * S, W = 0.07 * S;
      A(silver, shapeGeo(`oathbl${S}`, (q) => { q.moveTo(-W, 0); q.lineTo(W, 0); q.lineTo(W * 0.85, L); q.lineTo(0, L + 0.16); q.lineTo(-W * 0.85, L); q.closePath(); }, 0.03, 0.014, 2), [0, 0.24, 0]);
      A(cool, C.box(0.016, L * 0.8, 0.05), [0, 0.3 + L * 0.42, 0]);
      const wht = mat(0xf8fbff), tl = mat(0x2fb3a6);
      for (const k of [-1, 1]) for (let i = 0; i < 4; i++) A(i === 3 ? tl : wht, featherGeo(), [k * (0.05 + i * 0.045), 0.2 + i * 0.012, 0], [0, k > 0 ? 0 : Math.PI, -0.55 - i * 0.22], [1.2 * S, (1.05 - i * 0.12) * S, 1]);
      A(gld, C.rbox(0.18 * S, 0.05, 0.08, 0.02), [0, 0.2, 0]);
      grip(two ? 0.4 : 0.22); A(mat(0x2fb3a6, { emissive: 0x2fb3a6, ei: 1.2 }), C.oct(0.05), [0, -0.1 - (two ? 0.18 : 0), 0], [0, 0, 0], [1, 1.3, 1]);
      A(mat(0x5ab4ff), strandGeo([[0, 0, 0], [0.04, -0.08, 0.02], [0.02, -0.22, 0.04]], 0.03, 0.02, 0.25, 5, 6), [0, -0.12 - (two ? 0.18 : 0), 0]);
      return { y0: 0.3, len: L, r: 0.1, halo: [0, 0.2, 0.02, 0.45] };
    }
    case 'ultra_firstlight': { // hammer head = lantern cage around a crystal core, halo ring floating round it
      A(mat(0xf4ecd8), C.cyl(0.038, 0.044, 0.9, 10), [0, 0.35, 0]); A(leather, C.cyl(0.046, 0.046, 0.2, 10), [0, 0.04, 0]); A(gld, C.sph(0.05, 10, 8), [0, -0.08, 0]);
      for (const k of [-1, 1]) { A(gld, C.cyl(0.11, 0.11, 0.05, 6), [k * 0.17, 0.92, 0], [0, 0, Math.PI / 2]); A(gld, C.cone(0.06, 0.08, 6), [k * 0.23, 0.92, 0], [0, 0, -k * Math.PI / 2]); }
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; A(gld, C.cyl(0.013, 0.013, 0.32, 5), [0, 0.92 + Math.cos(a) * 0.095, Math.sin(a) * 0.095], [0, 0, Math.PI / 2]); }
      A(mat(0xbfe8ff, { emissive: 0x8ad8ff, ei: 1.6 }), C.oct(0.075), [0, 0.92, 0], [0, 0, Math.PI / 2], [2.0, 1, 1]);
      const hr = X.pv([0, 0.98, 0]); hr.A(mat(0xe8f8ff, { emissive: 0x8ad8ff, ei: 1.4 }), C.tor(0.27, 0.012, 4, 36), [0, 0, 0], [Math.PI / 2, 0, 0], 1, true); hr.p.rotation.x = 1.2 - Math.PI / 2; X.spin(hr.p, 'y', 0.9);
      A(gld, C.cone(0.04, 0.12, 6), [0, 1.08, 0]);
      return { y0: 0.8, len: 0.28, r: 0.26, halo: [0, 0.92, 0, 0.75] };
    }
    case 'ultra_lanternmace': { // gold crook top with a 4-pane lantern on a short chain, cool flame
      A(gld, strandGeo([[0, -0.1, 0], [0, 0.72, 0], [0, 0.98, 0], [0.12, 1.12, 0], [0.24, 1.04, 0]], 0.036, 0.03, 1, 8, 10)); A(leather, C.cyl(0.046, 0.046, 0.2, 10), [0, 0.04, 0]);
      for (let i = 0; i < 3; i++) A(gld, C.tor(0.024, 0.007, 4, 8), [0.24, 1.0 - i * 0.045, 0], [0, i % 2 ? Math.PI / 2 : 0, 0]);
      const LS = 1.8, ly = 0.7, glass = mat(0x7affe8, { opacity: 0.45 });
      A(gld, C.cone(0.08 * LS, 0.08 * LS, 4), [0.24, ly + 0.17 * LS, 0], [0, Math.PI / 4, 0]); A(gld, C.cyl(0.07 * LS, 0.075 * LS, 0.025 * LS, 4), [0.24, ly - 0.05 * LS, 0], [0, Math.PI / 4, 0]);
      for (let i = 0; i < 4; i++) A(gld, C.cyl(0.009 * LS, 0.009 * LS, 0.2 * LS, 4), [0.24 + Math.cos(i * Math.PI / 2) * 0.062 * LS, ly + 0.06 * LS, Math.sin(i * Math.PI / 2) * 0.062 * LS]);
      A(glass, C.cyl(0.06 * LS, 0.06 * LS, 0.18 * LS, 4, true), [0.24, ly + 0.06 * LS, 0], [0, Math.PI / 4, 0], 1, true);
      A(mat(0xe8fff8, { emissive: 0x7affe8, ei: 1.8 }), C.sph(0.045 * LS, 10, 8), [0.24, ly + 0.05 * LS, 0], [0, 0, 0], [1, 1.4, 1]);
      return { y0: ly, len: 0.25, r: 0.15, halo: [0.24, ly + 0.1, 0, 0.6] };
    }
    case 'ultra_skysplitter': { // zig-zag lightning recurve, silver segments, glowing string
      const deep = mat(0x2a5ad8, { metal: true, metalness: 0.4, rough: 0.4 });
      for (const s of [-1, 1]) { const P = [[-0.08, 0.45], [-0.2, 0.45 + s * 0.24], [-0.07, 0.45 + s * 0.42], [-0.16, 0.45 + s * 0.66], [0.04, 0.45 + s * 0.8]]; for (let i = 0; i < 4; i++) segXY(A, i % 2 ? deep : silver, P[i], P[i + 1], 0.03 - i * 0.003); }
      A(silver, C.cyl(0.05, 0.05, 0.24, 10), [-0.08, 0.45, 0]); A(cool, C.oct(0.045), [-0.12, 0.45, 0], [0, 0, 0], [1, 1.6, 1]);
      A(mat(0xbfefff, { emissive: 0x8ad8ff, ei: 1.6 }), C.cyl(0.007, 0.007, 1.6, 4), [0.04, 0.45, 0], [0, 0, 0], 1, true);
      return { y0: -0.3, len: 1.5, r: 0.12, halo: [-0.12, 0.45, 0, 0.45] };
    }
    case 'ultra_whisperwind': { // feather-wing limbs: fans of 4 white-teal feathers, wind crystal at the grip
      const wht = mat(0xf8fbff), tl = mat(0x2fb3a6), wind = mat(0xbffff0, { emissive: 0x2fb3a6, ei: 1.3 });
      for (const s of [-1, 1]) {
        A(gld, strandGeo([[-0.06, 0.45, 0], [-0.15, 0.45 + s * 0.36], [0.04, 0.45 + s * 0.76, 0]].map((p) => [p[0], p[1], p[2] ?? 0]), 0.036, 0.016, 0.8, 6, 10));
        for (let i = 0; i < 4; i++) A(i === 3 ? tl : wht, featherGeo(), [-0.14 + i * 0.03, 0.45 + s * (0.16 + i * 0.14), 0], [0, 0, s > 0 ? 2.0 + i * 0.15 : Math.PI - 2.0 - i * 0.15], [1.6, 1.4 + i * 0.12, 1]);
      }
      A(leather, C.cyl(0.05, 0.05, 0.22, 10), [-0.06, 0.45, 0]); A(wind, C.ico(0.06, 1), [-0.11, 0.45, 0]);
      A(mat(0xdffff8, { emissive: 0x7affe8, ei: 1.2 }), C.cyl(0.006, 0.006, 1.56, 4), [0.04, 0.45, 0], [0, 0, 0], 1, true);
      return { y0: -0.2, len: 1.3, r: 0.14, halo: [-0.11, 0.45, 0, 0.5] };
    }
    case 'ultra_starfall': { // tall navy staff; gold crescent moon cradling a floating 4-point star; tiny orbiting stars
      A(mat(0x1a2458), strandGeo([[0, -0.12, 0], [0, 0.7, 0], [0, 1.55, 0]], 0.042, 0.034, 1, 7, 4)); A(gld, C.cone(0.045, 0.1, 8), [0, -0.16, 0], [Math.PI, 0, 0]);
      for (const y of [0.3, 0.9, 1.45]) A(gld, C.tor(0.045, 0.012, 4, 12), [0, y, 0], [Math.PI / 2, 0, 0]);
      A(gld, crescentGeo('starmoon', 0.3, 0.24, 0.07, 3.6), [0, 1.82, 0], [0, 0, -Math.PI / 2]);
      const st = mat(0xf4fbff, { emissive: 0xbfe8ff, ei: 1.6 }); A(st, star4Geo(), [0, 1.84, 0], [0, 0, 0], 1.3);
      for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.4; A(st, C.oct(0.03), [Math.cos(a) * 0.36, 1.84 + Math.sin(a) * 0.3, 0.05], [0, 0, 0], [1, 1.5, 0.5], true); }
      return { y0: 1.62, len: 0.4, r: 0.3, halo: [0, 1.84, 0, 0.75] };
    }
    case 'ultra_maelstrom': { // two twisted metal ribbons spiralling round a floating eye-orb
      const deep = mat(0x2a5ad8, { metal: true, metalness: 0.45, rough: 0.35 }), tl = mat(0x7affe8, { emissive: 0x2fb3a6, ei: 1.3 });
      A(deep, strandGeo([[0, -0.12, 0], [0.01, 0.7, 0], [0, 1.4, 0]], 0.042, 0.034, 1, 7, 4)); A(tl, C.cone(0.045, 0.1, 8), [0, -0.16, 0], [Math.PI, 0, 0]);
      for (const ph of [0, Math.PI]) { const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8, a = ph + t * Math.PI * 2.2, r = 0.05 + Math.sin(t * Math.PI) * 0.2; pts.push([Math.cos(a) * r, 1.38 + t * 0.62, Math.sin(a) * r]); } A(ph ? tl : deep, strandGeo(pts, 0.035, 0.01, 0.35, 6, 16)); }
      const eye = X.pv([0, 1.7, 0]); eye.A(tmat(eyeOrbTex(), { emap: eyeOrbTex(), ei: 1.1 }), C.sph(0.12, 20, 14)); X.spin(eye.p, 'y', 0.7); // the eye slowly looks around
      return { y0: 1.5, len: 0.45, r: 0.28, halo: [0, 1.7, 0, 0.7] };
    }
    case 'raid': { // Vyrnax the Ember Wyrm
      const vein = veinMat(0x241818, 0xff5a1a), horn = mat(0x3a2a22, { metal: true, rough: 0.5 }), eye = mat(0xffd040, { emissive: 0xffa020, ei: 2 }), molten = mat(0xffb547, { emissive: 0xff5a1a, ei: 1.8 }), red = mat(0xb8202a);
      if (type === 'sword') { // Wyrmfang (1h): its own relic — a wavy, serrated wyrm-tooth kris; a wyrm's neck coils round the hilt and bites the blade
        const L = 0.95, W = 0.1;
        A(vein, shapeGeo('wkris', (q) => { const R = []; for (let i = 0; i <= 10; i++) { const t = i / 10; R.push([W * (1.15 - t * 0.75) + Math.sin(t * Math.PI * 5) * 0.03, L * t]); }
          q.moveTo(-R[0][0], 0); R.forEach(([x, y]) => q.lineTo(x, y)); q.lineTo(0.02, L + 0.18); for (let i = 10; i >= 0; i--) { const [x, y] = R[i]; q.lineTo(-x - (i % 2 && i > 1 && i < 9 ? 0.04 : 0), y); } q.closePath(); }, 0.04, 0.012, 4), [0, 0.24, 0]);
        A(molten, C.box(0.02, L * 0.85, 0.05), [0, 0.24 + L * 0.45, 0], [0, 0, 0], 1, true);
        const coil = []; for (let i = 0; i <= 14; i++) { const t = i / 14, a = t * Math.PI * 4; coil.push([Math.cos(a) * 0.075, -0.06 + t * 0.3, Math.sin(a) * 0.075]); } A(tmat(scaleTex(0xb8202a, 0x3a0a0a)), strandGeo(coil, 0.03, 0.022, 1, 6, 30));
        wyrmHead(A, gld, horn, eye, [0, 0.27, 0.05], 1.3, [-0.5, 0, 0], true); // the neck ends in a head biting the blade base
        for (const k of [-1, 1]) A(horn, strandGeo([[0, 0, 0], [k * 0.12, 0.04, 0], [k * 0.22, 0.14, 0]], 0.035, 0.008, 1, 5, 6), [k * 0.05, 0.22, -0.02]);
        A(leather, C.cyl(0.034, 0.038, 0.22, 8), [0, 0.08, 0]); A(horn, C.cone(0.04, 0.14, 6), [0, -0.1, 0], [Math.PI, 0, 0]);
        return { y0: 0.3, len: L, r: 0.12, halo: [0, 0.5, 0, 0.6] };
      }
      if (type === 'sword' || type === 'greatsword') { // Wyrmfang: one long curved fang; jaw guard with swept horn quillons; tail-spike pommel
        const S = two ? 1.3 : 1, L = 1.08 * S, W = 0.12 * S;
        // S-curved fang: wide base, cutting edge on the right, 5 clear teeth on the back edge
        const fx_ = (t) => Math.sin(t * Math.PI * 1.6) * 0.06 * S; // S-curve offset of the centre line
        A(vein, shapeGeo(`wfang2${two}`, (q) => { q.moveTo(-W, 0); q.lineTo(W, 0);
          for (let i = 1; i <= 8; i++) { const t = i / 8; q.lineTo(fx_(t) + W * (1 - t * 0.9), L * t); }
          q.lineTo(fx_(1) + 0.01, L + 0.16 * S);
          for (let i = 8; i >= 1; i--) { const t = i / 8, x = fx_(t) - W * (1 - t * 0.9); if (i >= 2 && i <= 6) { q.lineTo(x - 0.045 * S, L * t - 0.02); q.lineTo(x, L * (t - 0.06)); } else q.lineTo(x, L * t); }
          q.closePath(); }, 0.04, 0.012, 4), [0, 0.24, 0]);
        A(molten, shapeGeo(`wfedge2${two}`, (q) => { for (let i = 0; i <= 8; i++) { const t = i / 8, x = fx_(t) + W * (1 - t * 0.9); i ? q.lineTo(x, L * t) : q.moveTo(x, 0); } q.lineTo(fx_(1) + 0.01, L + 0.16 * S); for (let i = 8; i >= 0; i--) { const t = i / 8; q.lineTo(fx_(t) + W * (1 - t * 0.9) - 0.022 * S, L * t); } q.closePath(); }, 0.046, 0.004, 4), [0, 0.24, 0]);
        wyrmHead(A, gld, horn, eye, [0, 0.18, 0.0], 1.9 * S, [-Math.PI / 2, 0, 0], true);
        for (const k of [-1, 1]) A(horn, strandGeo([[0, 0, 0], [k * 0.14, -0.02, 0], [k * 0.28, -0.12, 0], [k * 0.34, -0.28, 0]], 0.045, 0.01, 1, 6, 7), [k * 0.06, 0.22, 0]);
        grip(two ? 0.44 : 0.22); A(horn, strandGeo([[0, 0, 0], [0.02, -0.08, 0], [0.06, -0.16, 0]], 0.03, 0.006, 1, 5, 5), [0, -0.08 - (two ? 0.22 : 0), 0]);
        return { y0: 0.3, len: L, r: 0.12, halo: [0, 0.6 * S, 0, 0.6] };
      }
      if (type === 'greataxe') { // Wyrmfang Cleaver: head is a spread dragon wing (3 bone spars + molten membrane), fang spike behind
        const hy = GREATAXE_HAFT, hd = 1.02 + hy; // long haft: the head sits hy further from the grip
        A(horn, strandGeo([[0, -0.42, 0], [0.01, 0.4 + hy * 0.5, 0], [0, 1.3 + hy, 0]], 0.04, 0.034, 1, 8, 4)); for (let i = 0; i < 7 + Math.round(hy / 0.16); i++) A(red, C.tor(0.045, 0.012, 4, 10), [0, -0.3 + i * 0.16, 0], [Math.PI / 2, 0, 0]);
        A(gld, C.cone(0.05, 0.12, 8), [0, -0.48, 0], [Math.PI, 0, 0]);
        for (const k of [-1, 1]) { // spread dragon wings on both sides, wider than the plain double-bit head
          A(vein, shapeGeo('wclmem2', (q) => { q.moveTo(0, 0.12); q.quadraticCurveTo(0.24, 0.4, 0.54, 0.38); q.quadraticCurveTo(0.42, 0.2, 0.58, 0.02); q.quadraticCurveTo(0.42, -0.08, 0.5, -0.28); q.quadraticCurveTo(0.24, -0.18, 0, -0.12); q.closePath(); }, 0.035, 0.01, 6), [k * 0.03, hd, 0], [0, k > 0 ? 0 : Math.PI, 0]);
          for (const [x, y] of [[0.54, 0.38], [0.58, 0.02], [0.5, -0.28]]) segXY(A, horn, [k * 0.03, hd], [k * (0.03 + x), hd + y], 0.024, 0.024);
        } wyrmHead(A, gld, horn, eye, [0, 1.3 + hy, 0.02], 1.2, [-1.3, 0, 0]);
        return { y0: 0.82 + hy, len: 0.5, r: 0.34, halo: [0.22, hd, 0, 0.75] };
      }
      if (type === 'mace') { // Cinderheart Maul: claw cage around a molten heart, scale-plated haft, wing flare
        A(horn, C.cyl(0.036, 0.044, 0.86, 10), [0, 0.35, 0]); for (let i = 0; i < 5; i++) A(red, C.cyl(0.05, 0.046, 0.06, 8), [0, 0.2 + i * 0.12, 0]); A(leather, C.cyl(0.048, 0.048, 0.18, 10), [0, 0.04, 0]); A(gld, C.sph(0.05, 10, 8), [0, -0.08, 0]);
        A(molten, C.ico(0.12, 2), [0, 0.96, 0]);
        for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + Math.PI / 4; A(gld, strandGeo([[0, 0, 0], [Math.cos(a) * 0.12, 0.08, Math.sin(a) * 0.12], [Math.cos(a) * 0.14, 0.22, Math.sin(a) * 0.14], [Math.cos(a) * 0.04, 0.32, Math.sin(a) * 0.04]], 0.03, 0.008, 1, 6, 8), [0, 0.8, 0]); }
        for (const k of [-1, 1]) A(vein, wingGeo('cinwing', 0.7), [k * 0.05, 0.8, 0], [0, k > 0 ? 0 : Math.PI, -0.55]);
        return { y0: 0.8, len: 0.32, r: 0.2, halo: [0, 0.96, 0, 0.7] };
      }
      if (type === 'bow') { // Vyrnax's Spine: vertebra limbs ending in horned skull tips, molten string, red scale grip
        for (const s of [-1, 1]) {
          const pts = []; for (let i = 0; i <= 7; i++) { const t = i / 7; pts.push([-0.08 - Math.sin(t * Math.PI) * 0.12 + t * 0.12, 0.45 + s * (0.12 + t * 0.64)]); }
          A(vein, strandGeo(pts.map(([x, y]) => [x, y, 0]), 0.045, 0.03, 0.8, 6, 10)); for (let i = 1; i <= 6; i++) { A(vein, C.sph(0.058 - i * 0.003, 10, 8), [pts[i][0], pts[i][1], 0], [0, 0, 0], [1.1, 0.6, 1.1]); A(horn, C.cone(0.026, 0.11, 5), [pts[i][0] - 0.07, pts[i][1], 0], [0, 0, Math.PI / 2]); }
          wyrmHead(A, horn, horn, eye, [pts[7][0] + 0.02, pts[7][1] + s * 0.06, 0], 1.1, [s > 0 ? -Math.PI / 2 : Math.PI / 2, 0, 0]);
        }
        A(red, C.cyl(0.054, 0.054, 0.24, 8), [-0.08, 0.45, 0]); A(eye, C.oct(0.045), [-0.13, 0.45, 0], [0, 0, 0], [1, 1.5, 1]);
        A(molten, C.cyl(0.008, 0.008, 1.62, 4), [0.06, 0.45, 0], [0, 0, 0], 1, true);
        return { y0: -0.3, len: 1.5, r: 0.12, halo: [-0.13, 0.45, 0, 0.5] };
      }
      if (type === 'staff') { // Emberwyrm Spire: coiled dragon body up the shaft; skull with open jaw holding a fireball
        A(horn, strandGeo([[0, -0.12, 0], [0, 0.7, 0], [0, 1.4, 0]], 0.032, 0.028, 1, 6, 4));
        const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12, a = t * Math.PI * 5; pts.push([Math.cos(a) * 0.07, -0.05 + t * 1.45, Math.sin(a) * 0.07]); } A(vein, strandGeo(pts, 0.03, 0.05, 1, 7, 36));
        wyrmHead(A, gld, horn, eye, [0, 1.5, 0.04], 2.2, [-0.6, 0, 0], true);
        A(molten, C.ico(0.11, 2), [0, 1.66, 0.3]);
        return { y0: 1.45, len: 0.35, r: 0.2, halo: [0, 1.66, 0.3, 0.8] };
      }
      return null;
    }
  }
  return null;
}
// boss uniques: same silhouette re-skinned (subtle glow, ei <= 1.0) + 2-3 themed accessory pieces
function uniqueMats(style, M) {
  if (style === 'u_grimmoss') return { ...M, metal: pmetal(0xe8dcc0), edge: mat(0xf4ecd8, { emissive: 0x6aff3a, ei: 0.35 }), wood: mat(0x3a4a2a), gold: mat(0x8a7a5a, { metal: true, metalness: 0.3, rough: 0.55 }), gem: mat(0x9aff5a, { emissive: 0x5aff2a, ei: 1.0 }) };
  if (style === 'u_vulkra') return { ...M, metal: crackMat(), edge: mat(0xffa040, { metal: true, emissive: 0xff5a1a, ei: 0.8 }), wood: mat(0x3a3036), gold: mat(0xb87a3a, { metal: true, metalness: 0.45, rough: 0.4 }), gem: mat(0xffb547, { emissive: 0xff8a2a, ei: 1.0 }) };
  if (style === 'u_corvane') return { ...M, metal: pmetal(0x7a94a8), edge: mat(0xf4f8f4, { emissive: 0x7af0e0, ei: 0.6 }), wood: mat(0x3a3028), gold: mat(0xb89a5a, { metal: true, metalness: 0.4, rough: 0.5 }), gem: mat(0x9afcf0, { emissive: 0x3ad8d0, ei: 1.0 }) }; // drowned pewter, pearl edge, ghost-lantern aqua
  if (style === 'u_veylith') return { ...M, metal: pmetal(0xdcd8fa), edge: mat(0xffffff, { emissive: 0xb89aff, ei: 0.8 }), wood: mat(0x2a2450), gold: mat(0xe8d8a0, { metal: true, metalness: 0.5, rough: 0.3 }), gem: mat(0xd8c8ff, { emissive: 0x9a7aff, ei: 1.0 }) }; // star-glass, violet light
  if (style === 'u_malzor') return { ...M, metal: pmetal(0x9a9090), edge: mat(0xffe0b0, { emissive: 0xff4a1a, ei: 0.8 }), wood: mat(0x2a1a1a), gold: mat(0xffc83a, { metal: true, metalness: 0.5, rough: 0.3 }), gem: mat(0xff5a2a, { emissive: 0xff3a1a, ei: 1.0 }) }; // ash-grey iron, king's gold, red-gold ember
  if (style === 'u_hollowfrost') return { ...M, metal: pmetal(0xd8f4ff), edge: mat(0xffffff, { emissive: 0x8ae8ff, ei: 0.7 }), wood: mat(0x8aa8c0), gold: mat(0xe8f4ff, { metal: true, metalness: 0.4, rough: 0.35 }), gem: mat(0x8ae8ff, { emissive: 0x4ac8ff, ei: 1.0 }) };
  return M;
}
function weaponPommel(type) { return type === 'bow' ? [-0.06, 0.32, 0] : type === 'staff' ? [0, -0.16, 0] : type === 'greataxe' ? [0, -0.5, 0] : type === 'greatsword' ? [0, -0.34, 0] : [0, -0.08, 0]; }
function uniqueTrophies(style, type, A, fx) {
  const top = fx.y0 + fx.len * (type === 'bow' ? 0.5 : 0.25), bx = type === 'bow' ? -0.16 : 0, pm = weaponPommel(type);
  if (style === 'u_grimmoss') { // bone spikes / antlers, hanging moss, skull charm at the pommel
    const moss = mat(0x5a8a2a), bone = mat(0xeee4cc);
    for (let i = 0; i < 2; i++) A(moss, strandGeo([[0, 0, 0], [0.02, -0.08, 0.01], [0.0, -0.2, 0.0]], 0.032, 0.01, 0.6, 5, 5), [bx + (i - 0.5) * 0.06, top + i * 0.1, 0.03], [0, 0, 0], 1, 'thin');
    for (const k of [-1, 1]) A(bone, strandGeo([[0, 0, 0], [k * 0.1, 0.06, 0], [k * 0.16, 0.18, 0], [k * 0.12, 0.3, 0]], 0.028, 0.007, 1, 5, 7), [bx + k * 0.04, top, 0]);
    A(bone, C.sph(0.05, 10, 8), [pm[0], pm[1] - 0.1, pm[2] + 0.02], [0, 0, 0], [1, 1.1, 0.9]); A(mat(0x2a2a18), C.tor(0.02, 0.006, 4, 8), [pm[0], pm[1] - 0.03, 0]);
  } else if (style === 'u_vulkra') { // two forge rings + rivets, a floating ember chip above the gem
    const iron = mat(0xb87a3a, { metal: true, metalness: 0.45, rough: 0.4 }); // bronze forge rings
    for (let i = 0; i < 2; i++) { A(iron, C.tor(0.085, 0.03, 5, 14), [bx, top + i * 0.14, 0], [Math.PI / 2, 0, 0]); for (let k = 0; k < 4; k++) A(mat(0xc8a060, { metal: true }), C.oct(0.014), [bx + Math.cos(k * 1.57) * 0.09, top + i * 0.14, Math.sin(k * 1.57) * 0.09], [0, 0, 0], 1, true); }
    A(mat(0xffb547, { emissive: 0xff8a2a, ei: 1.0 }), C.oct(0.045), [bx + 0.13, top + 0.08, 0], [0, 0, 0], [1, 1.5, 1]);
  } else if (style === 'u_corvane') { // barnacle clusters, a small anchor fluke at the pommel, a hanging chain
    const bar = mat(0xe8e0d0), ir = mat(0x5a6470, { metal: true, metalness: 0.4, rough: 0.5 });
    for (let i = 0; i < 5; i++) A(bar, C.sph(0.022 + (i % 2) * 0.008, 6, 5), [bx + (i % 2 ? 0.05 : -0.05), top - 0.05 + i * 0.07, 0.02], [0, 0, 0], [1, 0.7, 1]);
    A(ir, C.tor(0.06, 0.016, 4, 14, Math.PI), [pm[0], pm[1] - 0.09, 0], [0, 0, Math.PI]); for (const k of [-1, 1]) A(ir, C.cone(0.022, 0.06, 4), [pm[0] + k * 0.06, pm[1] - 0.07, 0], [0, 0, -k * 0.6]); A(ir, C.cyl(0.012, 0.012, 0.08, 5), [pm[0], pm[1] - 0.07, 0]);
    for (let i = 0; i < 3; i++) A(ir, C.tor(0.016, 0.005, 4, 8), [bx + 0.08, top - 0.04 - i * 0.04, 0], [0, i % 2 ? Math.PI / 2 : 0, 0], 1, true);
  } else if (style === 'u_veylith') { // a tilted astrolabe ring round the blade/head, two star points, a lens disc
    const gl = mat(0xe8d8a0, { metal: true, metalness: 0.5, rough: 0.3 }), st = mat(0xf4f0ff, { emissive: 0xb89aff, ei: 0.9 });
    A(gl, C.tor(0.13, 0.01, 4, 26), [bx, top, 0], [1.2, 0.3, 0]); A(st, star4Geo(), [bx + 0.12, top + 0.1, 0], [0, 0, 0], 0.5, true); A(st, star4Geo(), [bx - 0.1, top - 0.08, 0], [0, 0, 0.4], 0.35, true);
    A(mat(0xd8e8ff, { emissive: 0x9a7aff, ei: 0.5, opacity: 0.7 }), C.cyl(0.045, 0.045, 0.01, 14), [pm[0], pm[1] - 0.06, 0.02], [Math.PI / 2, 0, 0]);
  } else if (style === 'u_malzor') { // an ash crown (ring of points) round the blade base / head neck, a sun sigil at the pommel
    const gl = mat(0xffc83a, { metal: true, metalness: 0.5, rough: 0.3 });
    A(gl, C.tor(0.075, 0.016, 4, 16), [bx, top - 0.06, 0], [Math.PI / 2, 0, 0]); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; A(gl, C.cone(0.02, 0.09, 4), [bx + Math.cos(a) * 0.075, top - 0.01, Math.sin(a) * 0.075]); }
    A(gl, C.cyl(0.05, 0.05, 0.02, 12), [pm[0], pm[1] - 0.06, 0], [Math.PI / 2, 0, 0]); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; A(gl, C.cone(0.014, 0.04, 4), [pm[0] + Math.cos(a) * 0.065, pm[1] - 0.06 + Math.sin(a) * 0.065, 0], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); }
  } else if (style === 'u_hollowfrost') { // ice shards off the spine/head + a rime band
    const ice = mat(0xd8f8ff, { emissive: 0x6ad8ff, ei: 0.6 });
    for (let i = 0; i < 4; i++) { const y = fx.y0 + fx.len * (0.15 + i * 0.22), k = i % 2 ? 1 : -1, len = 0.16 + (i % 3) * 0.05; A(ice, C.oct(0.035), [bx + k * 0.07, y, 0], [0, 0, -k * 0.9], [0.7, len / 0.07, 0.7]); }
    A(mat(0xf4fbff), C.tor(0.06, 0.018, 5, 14), [bx, top - 0.1, 0], [Math.PI / 2, 0, 0]);
  }
}
// green: same model + one green accent (gem + grip band) + pommel tassel
function greenAccent(type, A) {
  const g = mat(0x3ad87a, { emissive: 0x3ad87a, ei: 0.3 }), cloth = mat(0x3ad87a), pm = weaponPommel(type);
  A(cloth, C.cyl(0.048, 0.048, 0.07, 10), [pm[0], pm[1] + (type === 'bow' ? 0.13 : 0.11), 0]); // tall green grip band
  A(g, C.oct(0.035), [pm[0], pm[1] + 0.02, 0.03], [0, 0, 0], [1, 1.3, 0.7]);
  A(cloth, strandGeo([[0, 0, 0], [0.04, -0.12, 0.02], [0.02, -0.28, 0.03], [0.06, -0.38, 0.03]], 0.035, 0.05, 0.25, 5, 7), [pm[0], pm[1] - 0.03, 0]); // ribbon
  A(mat(0x2a9a5a), strandGeo([[0, 0, 0], [-0.03, -0.1, 0], [-0.04, -0.24, 0.01]], 0.022, 0.012, 1, 5, 5), [pm[0], pm[1] - 0.03, 0]); // tassel cord
}

// ---------- SHIELDS (offhand gear piece, fighter + cleric) ----------
const SHIELD_SHAPES = {
  round: (q) => { q.absarc(0, 0, 0.34, 0, Math.PI * 2, false); },
  kite: (q) => { q.moveTo(0, 0.42); q.quadraticCurveTo(0.34, 0.4, 0.32, 0.05); q.quadraticCurveTo(0.28, -0.28, 0, -0.48); q.quadraticCurveTo(-0.28, -0.28, -0.32, 0.05); q.quadraticCurveTo(-0.34, 0.4, 0, 0.42); },
  heater: (q) => { q.moveTo(-0.32, 0.38); q.lineTo(0.32, 0.38); q.quadraticCurveTo(0.33, -0.05, 0, -0.44); q.quadraticCurveTo(-0.33, -0.05, -0.32, 0.38); },
  tower: (q) => { q.moveTo(-0.3, 0.5); q.quadraticCurveTo(0, 0.6, 0.3, 0.5); q.lineTo(0.34, -0.36); q.quadraticCurveTo(0, -0.56, -0.34, -0.36); q.closePath(); },
  aegis: (q) => { q.absarc(0, 0, 0.4, 0, Math.PI * 2, false); },
  moon: (q) => { q.moveTo(0, -0.5); q.quadraticCurveTo(0.34, -0.2, 0.34, 0.18); q.quadraticCurveTo(0.34, 0.42, 0.18, 0.5); q.quadraticCurveTo(0.12, 0.3, 0, 0.28); q.quadraticCurveTo(-0.12, 0.3, -0.18, 0.5); q.quadraticCurveTo(-0.34, 0.42, -0.34, 0.18); q.quadraticCurveTo(-0.34, -0.2, 0, -0.5); },
};
function bentShield(name, d, b, k) { return cached(`shB${name}${d}${b}${k}`, () => { const g = shapeGeo(`shF${name}${d}${b}`, SHIELD_SHAPES[name], d, b, 18).clone(), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setZ(i, p.getZ(i) - k * (x / 0.34) ** 2); } g.computeVertexNormals(); return g; }); }
// painted shield face: wood planks (white tiers 0-1) or painted steel; green adds a class emblem
function shieldFaceTex(kind, base, emblem, trim) {
  return paint(`shface${kind}${base}${emblem}${trim}`, 128, 160, (x, w, h) => {
    if (kind === 'wood') { for (let i = 0; i < 5; i++) { x.fillStyle = css(base, 0.85 + (i % 2) * 0.2); x.fillRect(i * w / 5, 0, w / 5, h); x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(i * w / 5, 0, 2, h); } const r = rng(3); for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(0,0,0,0.08)'; x.fillRect(r() * w, r() * h, 1, 10 + r() * 20); } }
    else { const g = x.createRadialGradient(w * 0.4, h * 0.32, 4, w / 2, h / 2, w * 0.8); g.addColorStop(0, css(base, 1.3)); g.addColorStop(0.55, css(base, 0.9)); g.addColorStop(1, css(base, 0.65)); x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = 'rgba(255,255,255,0.5)'; x.fillRect(w * 0.3, h * 0.18, 3, 14); }
    if (emblem) { x.save(); x.translate(w / 2, h * 0.46); x.fillStyle = css(trim); x.strokeStyle = css(trim, 0.5); x.lineWidth = 2;
      if (emblem === 'swords') for (const k of [-1, 1]) { x.save(); x.rotate(k * 0.7); x.fillRect(-4, -36, 8, 60); x.fillRect(-14, 14, 28, 6); x.restore(); }
      else { x.beginPath(); x.arc(0, 0, 14, 0, 7); x.fill(); x.fillRect(-4, -36, 8, 72); x.fillRect(-30, -4, 60, 8); for (let i = 0; i < 8; i++) { x.rotate(Math.PI / 4); x.fillRect(-2, 18, 4, 9); } }
      x.restore(); }
  });
}
// buildShield(K, parent, spec, ctx): spec {tier, rarity, unique|boss, model}; ctx {trimC, topC, darkLeather, style}
// standalone shield (icons, previews, drops on the ground): spec = look.gear.offhand, cls 'fighter'|'cleric'
function shieldEnh(g, spec) { // shield + level: rim/face aura, boss + emblem glow, ward ripple at +9/+10, themed like the weapons
  const p = Math.min(10, spec?.plus | 0); if (!p) return;
  const rar = spec.rarity || 'white', th = rar === 'orange' ? (spec.colo || /^colo/.test(spec.nkey || '') || (spec.lvl || 0) > 40 ? 'colo' : 'raid') : rar === 'blue' ? (spec.model ? 'ultra' : 'blue') : rar === 'green' ? 'green' : 'w' + Math.max(0, Math.min(8, spec.tier ?? 1));
  addEnhFX(g, th, p, g.userData.enhGeo, true); g.userData.enhGeo = null; // shell on rim, boss and emblem (fresnel only: no face-covering aura)
}
export function buildShieldModel(spec, cls = 'fighter', trimC = 0xf2c040) {
  const g = new THREE.Group(), K = new Kit(); const h = buildShield(K, g, spec || {}, { trimC, topC: 0x8a2a2a, darkLeather: tmat(leatherTex(0x3a2416, 0)), style: cls }); K.bake();
  if (h) { const hs = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: h[4], transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 })); hs.position.set(h[0], h[1], h[2]); hs.scale.setScalar(h[3]); g.add(hs); }
  shieldEnh(g, spec);
  return g;
}
// ---------- glTF heroes: the same procedural weapons/shields, built standalone and framed for the rig sockets ----------
// Socket frame (assetpipe/gear/weapons.py): +Y grip -> blade, +Z = edge (bow: string side), origin = the grip in the palm.
// Returns [{ obj, socket }]; the caller parents obj to the socket bone with an identity transform (after the body merge, so the
// weapon keeps its own materials, halo and animated parts). Covers every type x tier x rarity, uniques, blue Shardlight and legendaries.
const GLB_WFRAME = { // scale + grip height (procedural units) per type
  sword: [0.62, 0.08, [-0.5, 0, 0]], greatsword: [0.72, -0.1, [-1.3, 0, 0]], greataxe: [0.74, 0.0, [-1.3, 0, 0]], hammer: [0.62, -0.3, [-0.5, 0, 0]], wand: [0.62, 0.06, [-0.5, 0, 0]], crossbow: [0.8, 0.0, [-1.4, 0, 0]], mace: [0.66, 0.05, [-0.5, 0, 0]], staff: [0.95, 0.0], bow: [0.92, 0.45], blade: [0.62, 0.05, [-0.5, 0, 0]] }; // [scale, grip y, idle carry rot]: two-handers angle up toward the shoulder, nothing drags on the floor
export function glbWeaponParts(look = {}) {
  const out = [];
  if (!look.weapon) return out;
  const WT2 = look.wtype || look.gear?.weapon?.wtype, wkind = ['greatsword', 'greataxe', 'hammer', 'crossbow', 'wand'].includes(WT2) ? WT2 : look.weapon;
  const spec = look.gear?.weapon || null, w = buildWeapon(wkind, look.weaponColor, spec ? null : look.weaponGlow, look.weaponTier, undefined, spec);
  const [s, gy, rot] = look.__wframe?.[wkind] || GLB_WFRAME[wkind] || GLB_WFRAME.sword, r = new THREE.Group(); r.name = 'procWeapon'; if (rot) r.rotation.set(rot[0], rot[1], rot[2]); // rot: idle carry angle in the socket frame
  if (wkind === 'bow') { w.rotation.y = -Math.PI / 2; w.position.set(0, -gy * s, -0.06 * s); }
  else { w.rotation.y = Math.PI / 2; w.position.y = -(wkind === 'staff' && !w.userData.qb ? 0.75 : gy) * s; } // legacy (non-QB) staffs are gripped higher up the shaft
  w.scale.setScalar(s); r.add(w); r.userData.weapon = w;
  out.push({ obj: r, socket: wkind === 'bow' ? 'sock_handL' : 'sock_handR', kind: 'weapon' });
  const style = look.style || 'fighter', two = wkind === 'greatsword' || wkind === 'greataxe' || wkind === 'crossbow';
  const off = look.gear ? ((style === 'fighter' || style === 'cleric') && !two ? look.gear.offhand : null) : null;
  if (off) { const sh = buildShieldModel(off, style, look.trim ?? 0xf2c040), q = new THREE.Group(); q.name = 'procShield'; sh.rotation.y = Math.PI / 2; sh.scale.setScalar(0.62); sh.position.set(0.05, 0, 0); q.add(sh); out.push({ obj: q, socket: 'sock_shield', fallback: 'sock_handL', kind: 'shield' }); }
  return out;
}
function buildShield(K, parent, spec, ctx) { LP++; const rc = (spec?.plus | 0) > 0 ? kitRecord(K, parent) : null; try { return buildShield0(K, parent, spec, ctx); } finally { LP--; if (rc) { rc.stop(); parent.userData.enhGeo = mergeShell(rc.rec, (c) => c.z > -0.035); } } }
function buildShield0(K, parent, spec, ctx) {
  const { trimC, darkLeather, style } = ctx, A = (m, geo, p, r, s, no) => K.add(parent, m, geo, p, r, s, no);
  const t = Math.max(0, Math.min(8, spec.tier ?? 1)), rar = spec.rarity || 'white', boss = spec.unique ? bossOf(spec) : null;
  const colo = rar === 'orange' && !/^raid/.test(spec.model || '') && (spec.colo || /^colo/.test(spec.nkey || '') || (spec.lvl || 0) > 40);
  const model = colo ? (style === 'cleric' ? 'colo_tideguard' : 'colo_gate') : spec.model || (rar === 'orange' ? (style === 'cleric' ? 'raid_emberwarden' : 'raid_scaleguard') : rar === 'blue' && spec.ultra ? 'ultra_moonward' : null);
  const iron = mat(0x6a6a74, { metal: true, metalness: 0.35, rough: 0.5 }), brass = mat(0xb08850, { metal: true, metalness: 0.4, rough: 0.45 }), gld = mat(0xffc83a, { metal: true, metalness: 0.45, rough: 0.4 });
  const back = (shape, bow) => { A(mat(0x5a3a22), bentShield(shape, 0.03, 0.0, bow), [0, 0, -0.05], [0, 0, 0], [0.93, 0.93, 1]); for (const y of [0.14, -0.12]) A(darkLeather, C.cyl(0.018, 0.018, 0.4, 6), [0, y, -0.08], [0, 0, Math.PI / 2]); A(darkLeather, C.cap(0.025, 0.1, 6), [0, 0.01, -0.105]); };
  const rimGlow = (shape, bow, m, s = 1.06) => A(m, bentShield(shape, 0.02, 0.0, bow), [0, 0, -0.012], [0, 0, 0], [s, s, 1]); // glowing rim: slightly larger plate behind the face
  const boss_ = (m, r = 0.08) => A(m, C.sph(r, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0, 0.05], [Math.PI / 2, 0, 0], [1, 0.7, 1]);
  let shape, bow = 0.11, halo = null;
  if (model === 'ultra_moonward') { // crescent-moon kite, silver-blue, floating star gem, cool rim glow
    shape = 'moon'; A(shFaceMat('moonward', [[0, -0.5], [0.3, -0.24], [0.34, 0.18], [0.18, 0.5], [0, 0.28], [-0.18, 0.5], [-0.34, 0.18], [-0.3, -0.24]], ['#5a6a8a', '#c8d8f0', '#ffffff', '#8ad8ff'], 7, 'blue'), bentShield(shape, 0.06, 0.03, bow)); rimGlow(shape, bow, mat(0x8ad8ff, { emissive: 0x5ab4ff, ei: 1.4 }));
    A(gld, crescentGeo('mwcr', 0.24, 0.19, 0.06, 3.4), [0, -0.04, 0.06], [0, 0, -Math.PI / 2]);
    A(mat(0xf4fbff, { emissive: 0xbfe8ff, ei: 1.6 }), star4Geo(), [0, -0.02, 0.1], [0, 0, 0], 1.1); halo = [0, -0.02, 0.1, 0.55, 0x8ad8ff];
  } else if (model === 'ultra_bastion') { // round sun shield: ray-segment rim, sky-blue core
    shape = 'round'; bow = 0.16; A(shFaceMat('bastion', circPts(0.34, 16), ['#a8885a', '#f4ecd8', '#ffffff', '#ffc83a'], 8, 'blue'), bentShield(shape, 0.06, 0.03, bow));
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; A(gld, C.cone(0.06, 0.16, 4), [Math.cos(a) * 0.39, Math.sin(a) * 0.39, -0.02], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); }
    A(gld, C.tor(0.33, 0.025, 5, 30)); A(mat(0x8ad8ff, { emissive: 0x5ab4ff, ei: 1.5 }), C.cyl(0.12, 0.12, 0.04, 20), [0, 0, 0.06], [Math.PI / 2, 0, 0]); boss_(gld, 0.06); halo = [0, 0, 0.08, 0.55, 0x8ad8ff];
  } else if (model === 'raid_scaleguard') { // dragon-scale kite, head relief with glowing eyes, wing-edge rim, molten seams
    shape = 'kite'; A(tmat(scaleTex(0x5a1a1a, 0x1a0a0a)), bentShield(shape, 0.06, 0.03, bow)); rimGlow(shape, bow, mat(0xff8a2a, { emissive: 0xff5a1a, ei: 1.8 }), 1.07);
    for (const k of [-1, 1]) A(veinMat(0x241818, 0xff5a1a), wingGeo('sgwing', 0.8), [k * 0.26, 0.3, -0.02], [0, k > 0 ? 0 : Math.PI, 0.3]);
    wyrmHead(A, gld, mat(0x3a2a22, { metal: true }), mat(0xffd040, { emissive: 0xffa020, ei: 2 }), [0, 0.04, 0.09], 1.6, [0, 0, 0], true); halo = [0, 0.04, 0.12, 0.6, 0xff7a2a];
  } else if (model === 'raid_emberwarden') { // round, a wyrm coiled round the rim, ember sunburst core
    shape = 'aegis'; bow = 0.16; A(veinMat(0x241818, 0xff5a1a, true, 1.2), bentShield(shape, 0.06, 0.03, bow));
    const pts = []; for (let i = 0; i <= 16; i++) { const a = i / 16 * Math.PI * 1.9 + Math.PI / 2; pts.push([Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0.03 + Math.sin(i * 1.3) * 0.02]); } A(tmat(scaleTex(0xb8202a, 0x3a0a0a)), strandGeo(pts, 0.04, 0.055, 1, 7, 32)); for (let i = 1; i < 16; i += 2) A(mat(0x3a2a22, { metal: true }), C.cone(0.022, 0.08, 4), [pts[i][0] * 1.12, pts[i][1] * 1.12, pts[i][2]], [0, 0, Math.atan2(pts[i][1], pts[i][0]) - Math.PI / 2]); // wyrm spine ridge
    wyrmHead(A, gld, mat(0x3a2a22, { metal: true }), mat(0xffd040, { emissive: 0xffa020, ei: 2 }), [0, 0.42, 0.05], 1.2, [0, 0, 0], true);
    const em = mat(0xffb547, { emissive: 0xff5a1a, ei: 1.9 }); A(em, C.cyl(0.11, 0.11, 0.04, 18), [0, 0, 0.07], [Math.PI / 2, 0, 0]); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; A(em, C.cone(0.035, 0.14, 4), [Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.07], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); }
    halo = [0, 0, 0.1, 0.6, 0xff7a2a];
  } else if (model === 'colo_gate') { // Bulwark of the Sunken Gate: an arena portcullis in gold over living water, laurel crown, trident finial
    shape = 'tower'; A(mat(0x6ad8ff, { emissive: 0x1a9ae8, ei: 1.1 }), bentShield(shape, 0.05, 0.02, bow)); rimGlow(shape, bow, gld, 1.07);
    for (let i = -3; i <= 3; i++) A(gld, C.cyl(0.018, 0.018, 0.86, 6), [i * 0.085, 0.04, 0.06]); for (const y of [0.3, 0.0, -0.3]) A(gld, C.cyl(0.016, 0.016, 0.64, 6), [0, y, 0.07], [0, 0, Math.PI / 2]);
    for (let i = -3; i <= 3; i++) A(gld, C.cone(0.03, 0.08, 4), [i * 0.085, -0.42 + Math.abs(i) * 0.012, 0.06], [Math.PI, 0, 0]);
    for (let i = 0; i < 6; i++) for (const k of [-1, 1]) A(gld, wleafGeo(), [k * (0.06 + i * 0.05), 0.52 - i * 0.012, 0.04], [0, 0, k * (1.2 + i * 0.12)], 1.1);
    A(gld, C.cone(0.03, 0.16, 5), [0, 0.66, 0.03]); A(mat(0xfff0b0, { emissive: 0xffc84a, ei: 1.8 }), C.sph(0.06, 12, 10), [0, 0.04, 0.1]); halo = [0, 0.04, 0.12, 0.7, 0xffc84a];
  } else if (model === 'colo_tideguard') { // Champion's Tideguard: marble round shield, a gold wave rim that curls round, a sun core
    shape = 'aegis'; bow = 0.16; A(pmetal(0xf4efe4), bentShield(shape, 0.06, 0.03, bow));
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; A(gld, strandGeo([[0, 0, 0], [0.06, 0.02, 0], [0.09, 0.07, 0], [0.06, 0.1, 0], [0.035, 0.075, 0]], 0.025, 0.006, 1, 5, 8), [Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0.02], [0, 0, a]); }
    A(mat(0x9afcec, { emissive: 0x2ad8c8, ei: 1.3 }), C.tor(0.27, 0.02, 4, 30), [0, 0, 0.05]); const sn = mat(0xfff0b0, { emissive: 0xffc84a, ei: 1.8 }); A(sn, C.cyl(0.11, 0.11, 0.04, 18), [0, 0, 0.07], [Math.PI / 2, 0, 0]); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + 0.2; A(sn, C.cone(0.03, 0.12, 4), [Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.07], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); }
    halo = [0, 0, 0.1, 0.65, 0xffc84a];
  } else if (boss === 'corvane') { // Bastion Hull-Plate: ship-hull planks, iron bands, a porthole of ghost-light, barnacles
    shape = 'tower'; A(tmat(shieldFaceTex('wood', 0x5a4a3a, null, 0)), bentShield(shape, 0.06, 0.03, bow)); const ir = mat(0x5a6470, { metal: true, metalness: 0.4, rough: 0.5 }); rimGlow(shape, bow, ir, 1.05);
    for (const y of [0.32, -0.28]) A(ir, C.box(0.66, 0.05, 0.025), [0, y, 0.055]); A(mat(0xb89a5a, { metal: true }), C.tor(0.12, 0.03, 5, 20), [0, 0.02, 0.06]); A(mat(0x9afcf0, { emissive: 0x3ad8d0, ei: 1.0 }), C.cyl(0.1, 0.1, 0.02, 18), [0, 0.02, 0.055], [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 9; i++) A(mat(0xe8e0d0), C.sph(0.025 + (i % 3) * 0.008, 6, 5), [-0.26 + (i % 3) * 0.04, -0.35 + Math.floor(i / 3) * 0.05, 0.06], [0, 0, 0], [1, 0.7, 1]); halo = [0, 0.02, 0.08, 0.45, 0x7af0e0];
  } else if (boss === 'veylith') { // Eclipse-Lens Aegis: a dark eclipse disc with a glowing corona and star points
    shape = 'aegis'; bow = 0.16; A(pmetal(0xdcd8fa), bentShield(shape, 0.06, 0.03, bow)); const gl = mat(0xe8d8a0, { metal: true, metalness: 0.5, rough: 0.3 });
    A(gl, C.tor(0.4, 0.024, 5, 30)); A(mat(0xf4f0ff, { emissive: 0xb89aff, ei: 1.0 }), C.tor(0.2, 0.025, 5, 26), [0, 0, 0.06]); A(mat(0x1a1430), C.cyl(0.17, 0.17, 0.04, 22), [0, 0, 0.065], [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; A(mat(0xf4f0ff, { emissive: 0xb89aff, ei: 0.9 }), star4Geo(), [Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.05], [0, 0, 0], 0.45); } halo = [0, 0, 0.08, 0.5, 0xc8a8ff];
  } else if (boss === 'malzor') { // Bulwark of the Ember Throne: ash-iron heater, a king's crown along the top, a red-gold sun sigil
    shape = 'heater'; A(pmetal(0x8a8282), bentShield(shape, 0.06, 0.03, bow)); rimGlow(shape, bow, gld, 1.05);
    for (let i = 0; i < 7; i++) A(gld, C.cone(0.035, i % 2 ? 0.1 : 0.17, 4), [-0.27 + i * 0.09, 0.44 + (i % 2 ? 0 : 0.03), 0.0]);
    A(gld, C.cyl(0.12, 0.12, 0.03, 18), [0, 0.0, 0.06], [Math.PI / 2, 0, 0]); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; A(gld, C.cone(0.025, 0.08, 4), [Math.cos(a) * 0.16, Math.sin(a) * 0.16, 0.06], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); }
    A(mat(0xff5a2a, { emissive: 0xff3a1a, ei: 1.0 }), C.sph(0.06, 10, 8), [0, 0, 0.09], [0, 0, 0], [1, 1, 0.6]); halo = [0, 0, 0.1, 0.45, 0xff6a2a];
  } else if (boss === 'grimmoss') { // Barrow-Lid Aegis: bone rim, stone-lid face with a skull relief, moss
    shape = 'round'; bow = 0.14; A(tmat(paint('barrowlid', 64, 64, (x, w, h) => { x.fillStyle = '#7a7a70'; x.fillRect(0, 0, w, h); const r = rng(9); for (let i = 0; i < 40; i++) { x.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.1)'; x.fillRect(r() * w, r() * h, 6, 3); } x.strokeStyle = 'rgba(30,30,20,0.5)'; x.beginPath(); x.moveTo(0, h * 0.4); x.lineTo(w * 0.4, h * 0.55); x.lineTo(w, h * 0.45); x.stroke(); })), bentShield(shape, 0.06, 0.03, bow));
    const bone = mat(0xeee4cc); A(bone, C.tor(0.34, 0.03, 5, 28)); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; A(bone, C.cone(0.03, 0.12, 5), [Math.cos(a) * 0.4, Math.sin(a) * 0.4, -0.01], [0, 0, a - Math.PI / 2]); } A(bone, C.sph(0.1, 12, 10), [0, 0.02, 0.06], [0, 0, 0], [1, 1.05, 0.6]); for (const k of [-1, 1]) A(mat(0x1a1a10), C.sph(0.025, 6, 5), [k * 0.04, 0.04, 0.115], [0, 0, 0], 1, true);
    for (let i = 0; i < 3; i++) A(mat(0x5a8a2a), strandGeo([[0, 0, 0], [0.02, -0.06, 0.01], [0.0, -0.16, 0.0]], 0.03, 0.01, 0.6, 5, 5), [-0.25 + i * 0.08, 0.24 - i * 0.04, 0.05], [0, 0, 0], 1, 'thin');
    A(mat(0x9aff5a, { emissive: 0x5aff2a, ei: 1.0 }), C.oct(0.03), [0, -0.1, 0.08], [0, 0, 0], [1, 1.3, 0.6]); halo = [0, -0.1, 0.08, 0.45, 0x9aff5a];
  } else if (boss === 'vulkra') { // Anvilwall Bulwark: anvil-shaped crown on top, forge rings, lava-vein cracks
    shape = 'heater'; A(crackMat(), bentShield(shape, 0.06, 0.03, bow));
    const ir = mat(0x3a3036, { metal: true, metalness: 0.4, rough: 0.5 }); A(ir, shapeGeo('anvil', (q) => { q.moveTo(-0.36, 0.0); q.lineTo(0.3, 0.0); q.quadraticCurveTo(0.46, 0.02, 0.48, 0.1); q.lineTo(-0.36, 0.1); q.closePath(); }, 0.1, 0.012, 4), [0, 0.38, -0.02]); A(ir, C.cone(0.05, 0.2, 6), [0.56, 0.44, -0.02], [0, 0, -Math.PI / 2], [1, 1, 1.6]); // anvil horn
    const bz = mat(0xb87a3a, { metal: true, metalness: 0.45, rough: 0.4 }); for (const y of [0.15, -0.15]) A(bz, C.box(0.6, 0.05, 0.025), [0, y, 0.06]); boss_(ir); A(mat(0xffb547, { emissive: 0xff8a2a, ei: 1.0 }), C.oct(0.035), [0, 0, 0.13], [0, 0, 0], [1, 1.3, 0.7]); halo = [0, 0, 0.12, 0.45, 0xffa040];
  } else if (boss === 'hollowfrost') { // Sepulcher Gate: frost-iron gate grill over an ice face, shards at the corners
    shape = 'kite'; A(tmat(themeTex('ice', 0x9ad0f0)), bentShield(shape, 0.06, 0.03, bow));
    const fi = mat(0x5a6a7a, { metal: true, metalness: 0.4, rough: 0.45 }); for (let i = -2; i <= 2; i++) A(fi, C.cyl(0.012, 0.012, 0.7 - Math.abs(i) * 0.12, 5), [i * 0.1, -0.02, 0.06]); for (const y of [0.18, -0.12]) A(fi, C.cyl(0.012, 0.012, 0.52, 5), [0, y, 0.065], [0, 0, Math.PI / 2]);
    const ice = mat(0xd8f8ff, { emissive: 0x6ad8ff, ei: 0.6 }); for (const [x, y, a] of [[-0.3, 0.38, 0.6], [0.3, 0.38, -0.6], [0, -0.46, Math.PI]]) A(ice, C.oct(0.04), [x, y, 0], [0, 0, a], [0.7, 2.6, 0.7]); halo = [0, 0.05, 0.08, 0.45, 0x8ae8ff];
  } else if (!spec.legacy) { halo = shieldQB(A, spec, t, rar, style, darkLeather, parent); shape = null; // quality-bar shields (white tiers, green leaf, blue Shardlight)
  } else { // legacy white tier shapes: Buckler -> Kite -> Heater -> Tower -> Aegis; green adds an emblem + green enamel
    shape = ['round', 'kite', 'heater', 'tower', 'aegis', 'kite', 'tower', 'round', 'aegis'][t]; bow = shape === 'round' || shape === 'aegis' ? 0.15 : 0.11;
    const green = rar === 'green' || rar === 'blue', emblem = green ? (style === 'cleric' ? 'sun' : 'swords') : null;
    const TP = TIER_PAL[t], kind = t <= 1 ? 'wood' : 'steel', base = TP ? TP.metal : t <= 1 ? 0x8a6038 : t === 2 ? 0x9aa4b0 : t === 3 ? 0x4a4e5a : 0xb84a2a;
    A(tmat(shieldFaceTex(kind, base, emblem, green ? 0xe8e0c8 : trimC), kind === 'wood' ? {} : { metal: true, metalness: 0.3, rough: 0.5 }), bentShield(shape, 0.06, 0.03, bow));
    const rim = TP ? mat(TP.gold, { metal: true, metalness: 0.45, rough: 0.35 }) : t === 4 ? gld : t >= 2 ? iron : t === 1 ? iron : brass;
    if (shape === 'round' || shape === 'aegis') A(rim, C.tor(shape === 'aegis' ? 0.4 : 0.34, 0.024, 5, 30)); else rimGlow(shape, bow, rim, 1.05);
    boss_(green ? mat(0x3ad87a, { metal: true, metalness: 0.3, rough: 0.35 }) : t === 4 ? gld : iron, shape === 'aegis' ? 0.1 : 0.08);
    if (t >= 1 && (shape === 'round' || shape === 'aegis')) for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; A(rim, C.sph(0.018, 6, 5), [Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.05]); }
    if (t === 4) for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + 0.39; A(gld, C.cone(0.03, 0.1, 4), [Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.06], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); }
    if (TP) { const M_ = { gold: rim, edge: mat(TP.rune, { emissive: TP.rune, ei: 0.8 }), gem: mat(TP.gem, { emissive: TP.gem, ei: 1.0 }), metal: rim }; // Lv36+ shield motifs
      if (t === 5) for (const k of [-1, 1]) A(rim, wboltGeo(), [k * 0.05, -0.2, 0.06], [0, 0, 0], [k * 1.6, 1.9, 1.4]);
      else if (t === 6) for (const k of [-1, 1]) for (const y of [0.42, -0.3]) A(rim, strandGeo([[0, 0, 0], [k * 0.08, 0.02, 0], [k * 0.12, -0.05, 0], [k * 0.08, -0.1, 0]], 0.028, 0.008, 1, 5, 8), [k * 0.3, y, 0.02]);
      else if (t === 7) { A(rim, star4Geo(), [0, 0, 0.06], [0, 0, 0], 2.2); A(M_.edge, C.tor(0.24, 0.012, 4, 28), [0, 0, 0.05], [0, 0, 0], 1, true); }
      else if (t === 8) { for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; A(rim, C.cone(0.04, i % 2 ? 0.1 : 0.16, 4), [Math.cos(a) * 0.45, Math.sin(a) * 0.45, -0.01], [0, 0, a - Math.PI / 2], [1, 1, 0.4]); } A(rim, wflameGeo(), [0, 0.42, 0.0], [0, 0, 0], [2.2, 1.6, 1.2]); }
      A(M_.gem, C.oct(0.04), [0, 0, 0.11], [0, 0, 0], [1, 1.3, 0.6]); }
    if (green) { const en = mat(0x3ad87a, { metal: true, metalness: 0.25, rough: 0.35 }); if (shape === 'round' || shape === 'aegis') A(en, C.tor(shape === 'aegis' ? 0.37 : 0.31, 0.02, 5, 30), [0, 0, 0.045]); else rimGlow(shape, bow, en, 1.09); } // green enamel rim
  }
  if (shape && (model || boss)) { // raise the named / legendary / boss-unique shields: riveted rim joints, per-tier ornaments, buckles, hanging charm, sparkles
    const SP = { round: circPts(0.34, 12), aegis: circPts(0.4, 12), kite: SHQ[1].P, heater: SHQ[2].P, tower: SHQ[3].P, moon: SHQ[1].P }[shape] || circPts(0.36, 12);
    const hc = halo ? halo[4] : 0xffc83a, lt = model && /^(raid|colo)/.test(model) ? 8 : model ? 7 : 6, tm = mat(model && /^ultra/.test(model) ? 0xe8eef8 : 0xffc83a, { metal: true, metalness: 0.65, rough: 0.25 });
    shieldEdge(A, parent, SP.map(([x, y]) => [x * 0.97, y * 0.97]), lt, tm, mat(darken(hc, 0.4), { metal: true, metalness: 0.5, rough: 0.4 }), 'legend', { glow: 1, kind: 'glass', pal: ['#000', '#000', '#000', '#' + new THREE.Color(hc).getHexString()] });
    SP.forEach((p, i) => { if (i % 2) return; A(tm, C.ico(0.014, 0), [p[0] * 0.9, p[1] * 0.9, 0.06], [0, 0, 0], 1, true); });
  }
  if (shape) back(shape, bow);
  return halo;
}

// ---------- WEAPONS ----------
// type: sword|mace|bow|staff|blade. tier 0..4 (derived from the weapon colour when omitted). glow = enhancement colour.
// Greataxe haft: extra length (model units) between the grip and the head, so it is held like a polearm-length axe
// in the two-handed ready guard. Scales the haft only; the head design is unchanged.
export const GREATAXE_HAFT = 0.45;
export function buildWeapon(type, color = 0xb0b8c0, glow, tier, KK, spec) { LP++; try { return buildWeapon0(type, color, glow, tier, KK, spec); } finally { LP--; } }
function buildWeapon0(type, color, glow, tier, KK, spec) {
  const g = new THREE.Group(), K = KK || new Kit();
  const wstyle = weaponStyle(type, spec);
  tier = wstyle === 'raid' ? 4 : wstyle === 'colo' ? 8 : wstyle?.startsWith('ultra_') ? Math.max(3, tier ?? 3) : tier ?? (spec?.tier != null ? spec.tier : weaponTier(color, glow));
  if (wstyle === 'blue' && /^ultra_/.test(spec?.model || '')) tier = Math.max(tier ?? 0, 7); // named ultras without their own model (hammer/crossbow/wand): high-tier Shardlight
  tier = Math.max(0, Math.min(8, tier | 0));
  const TP = TIER_PAL[tier];
  if (TP) color = TP.metal; // Lv36+ tiers: the metal colour belongs to the tier
  const tg = tierG(tier);
  let metal = glow ? mat(color, { metal: true, emissive: glow, ei: 0.55 }) : mat(color, { metal: true });
  let edge = mat(lighten(color, 0.45), { metal: true, rough: 0.2, ...(glow ? { emissive: glow, ei: 0.9 } : TP ? { emissive: TP.rune, ei: 0.7 } : {}) });
  let gold = mat(TP ? TP.gold : tier >= 3 ? 0xffd25a : 0xd4a440, { metal: true, rough: 0.25 });
  let wood = mat(TP ? TP.wood : tier >= 2 ? 0x4a2a1a : 0x6d4c2f), leather = mat(tier >= 6 ? 0x2a1a24 : 0x4a2e1c);
  const gemC = glow || TP?.gem || [0x4ac8ff, 0x4ac8ff, 0x3ad87a, 0xb04aff, 0xff5a3a].at(Math.min(tier, 4));
  let gem = mat(gemC, { emissive: gemC, ei: glow ? 1.6 : TP ? 1.0 : 0.7 });
  const recK = (spec?.plus | 0) > 0 ? kitRecord(K, g) : null; // enhancement shell: remember the pieces
  const A = (m, geo, p, r, s, no) => K.add(g, m, geo, p, r, s, no);
  let fx = { y0: 0.25, len: 1.0, r: 0.1 };
  if (wstyle === 'green') { metal = mat(mix(color, 0x3ad87a, 0.1), { metal: true }); edge = mat(lighten(mix(color, 0x3ad87a, 0.1), 0.45), { metal: true, rough: 0.2 }); }
  const org = wstyle === 'green' || !!wstyle?.startsWith('u_'); // green + uniques: organic shape family
  let OM = null; // set after uniqueMats (vine / leaf materials)
  const spins = []; // animated sub-parts (pivots): spinning rings, orbiting shards, bobbing bubbles
  const X = { pv: (p) => { const o = pivot(p[0], p[1], p[2]); g.add(o); return { p: o, A: (m, geo, pp, r, s, no) => K.add(o, m, geo, pp, r, s, no) }; }, spin: (o, ax, v) => spins.push({ o, ax, v, k: 0 }), bob: (o, a, v) => spins.push({ o, a, v, k: 1, y: o.position.y }) };
  const M0 = { metal, edge, gold, wood, leather, gem };
  const qbMace = type === 'mace' && (!wstyle || wstyle === 'green' || wstyle.startsWith('u_') || wstyle === 'blue'), qbHammer = type === 'hammer', qbBow = type === 'bow' && (!wstyle || wstyle === 'green' || wstyle.startsWith('u_') || wstyle === 'blue'), qbXbow = type === 'crossbow', qbStaff = type === 'staff' && (!wstyle || wstyle === 'green' || wstyle.startsWith('u_') || wstyle === 'blue'), qbWand = type === 'wand';
  const qbAxe = type === 'greataxe' && (!wstyle || wstyle === 'green' || wstyle.startsWith('u_') || wstyle === 'blue' || wstyle === 'raid' || wstyle === 'colo');
  const sfx = qbAxe || qbMace || qbHammer || qbBow || qbXbow || qbStaff || qbWand ? null : wstyle === 'bone' || wstyle === 'rime' ? refLineWeapon(wstyle, type, A, X) : wstyle === 'blue' ? shardlight(type, tier, A, M0, X) : wstyle === 'colo' ? coloWeapon(type, A, M0, X) : wstyle && (wstyle === 'raid' || wstyle.startsWith('ultra_')) ? specialWeapon(wstyle, type, tier, A, M0, X) : null;
  if (wstyle?.startsWith('u_')) ({ metal, edge, gold, wood, gem } = uniqueMats(wstyle, { metal, edge, gold, wood, leather, gem }));
  if (org) OM = wstyle === 'green' ? { vine: mat(0x2a6a3a), leaf: mat(0x3ad87a), gold } : { vine: wood, leaf: gold, gold };
  if (sfx) { fx = sfx; if ((wstyle === 'raid' || wstyle === 'colo' || wstyle.startsWith('ultra_')) && ['staff', 'bow', 'mace'].includes(type)) { enrichLegend(wstyle.startsWith('ultra_') ? 'ultra' : wstyle, type, fx, A, X); if (X.pts) { g.add(X.pts); const pm = X.pts.material; spins.push({ k: 2, f: (tt) => { pm.opacity = 0.55 + 0.45 * Math.sin(tt * 3.1); } }); } } }
  else if (qbMace || qbHammer || qbBow || qbXbow || qbStaff || qbWand) { const md = !wstyle ? 'white' : wstyle === 'green' ? 'green' : wstyle.startsWith('u_') ? 'unique' : wstyle === 'blue' ? 'blue' : wstyle === 'raid' || wstyle === 'colo' ? wstyle : 'white'; fx = (qbMace ? maceQB : qbHammer ? hammerQB : qbBow ? bowQB : qbXbow ? crossbowQB : qbStaff ? staffQB : wandQB)(wstyle === 'raid' || wstyle === 'colo' ? 0 : tier, A, { ...M0, gold, gem }, md, X); g.userData.qb = true; if (X.pts) { g.add(X.pts); const pm = X.pts.material; spins.push({ k: 2, f: (tt) => { pm.opacity = 0.55 + 0.45 * Math.sin(tt * 3.1); } }); } }
  else if (qbAxe) { fx = axeQB(wstyle === 'raid' || wstyle === 'colo' ? 0 : tier, A, { ...M0, gold, gem }, !wstyle ? 'white' : wstyle === 'green' ? 'green' : wstyle.startsWith('u_') ? 'unique' : wstyle, X); g.userData.qb = true; if (X.pts) { g.add(X.pts); const pm = X.pts.material; spins.push({ k: 2, f: (t) => { pm.opacity = 0.55 + 0.45 * Math.sin(t * 3.1); } }); } }
  else if (type === 'greatsword' && (!wstyle || wstyle === 'green' || wstyle.startsWith('u_'))) fx = swordQB(tier, A, { ...M0, gold, gem, OM }, org, true); // quality-bar greatsword
  else if (type === 'sword' && (!wstyle || wstyle === 'green' || wstyle.startsWith('u_'))) fx = swordQB(tier, A, { ...M0, gold, gem, OM }, org); // quality-bar sword (own design per tier)
  else if (type === 'sword') {
    const L = 0.95 + tg * 0.06, W = 0.055 + tg * 0.006;
    const bl = org ? orgBlade('sw', L, W) : tier >= 5 ? hiBlade('sw', L, W, tier) : shapeGeo(`sw${tier}`, (s) => { s.moveTo(-W, 0); s.lineTo(W, 0); if (tier >= 3) { s.lineTo(W * 1.25, L * 0.55); s.lineTo(W * 0.85, L * 0.75); } s.lineTo(W * 0.9, L); s.lineTo(0, L + 0.17); s.lineTo(-W * 0.9, L); if (tier >= 3) { s.lineTo(-W * 0.85, L * 0.75); s.lineTo(-W * 1.25, L * 0.55); } s.closePath(); }, 0.02, 0.014);
    A(metal, bl, [0, 0.24, 0]);
    A(edge, C.box(0.016, L * 0.82, 0.05), [0, 0.24 + L * 0.44, 0]); // fuller / rune line
    if (tier >= 2) A(gem, C.oct(0.035), [0, 0.32, 0.025], [0, 0, 0], [1, 1.4, 0.5]);
    // crossguard
    const gw = 0.2 + tg * 0.03;
    const guard = shapeGeo(`gd${tier}`, (s) => { s.moveTo(-gw, 0.02); s.quadraticCurveTo(-gw * 0.6, -0.03, 0, -0.03); s.quadraticCurveTo(gw * 0.6, -0.03, gw, 0.02); s.quadraticCurveTo(gw + 0.03, (tier >= 2 ? 0.12 : 0.06), gw * 0.85, (tier >= 2 ? 0.1 : 0.05)); s.quadraticCurveTo(gw * 0.5, 0.04, 0, 0.05); s.quadraticCurveTo(-gw * 0.5, 0.04, -gw * 0.85, (tier >= 2 ? 0.1 : 0.05)); s.quadraticCurveTo(-gw - 0.03, (tier >= 2 ? 0.12 : 0.06), -gw, 0.02); }, 0.07, 0.015);
    if (org) { vineGuard(A, OM, 0.2, 1, gw); vineWrap(A, OM.vine, 0, -0.02, 0.18, 0.038, 3); } else A(gold, guard, [0, 0.2, 0]);
    A(gem, C.sph(0.035, 10, 8), [0, 0.22, 0.045], [0, 0, 0], [1, 1, 0.6]);
    A(leather, C.cyl(0.032, 0.036, 0.22, 10), [0, 0.08, 0]);
    for (let i = 0; i < 4; i++) A(gold, C.tor(0.036, 0.007, 4, 12), [0, 0.0 + i * 0.055, 0], [Math.PI / 2, 0, 0]);
    A(gold, C.sph(0.05, 12, 10), [0, -0.06, 0]);
    if (tier >= 1) A(gem, C.sph(0.025, 8, 6), [0, -0.06, 0.04]);
    if (tier >= 5) { hiGuard(A, { gold, metal, gem }, tier, 0.2, 1, gw, L); hiPommel(A, { gold, gem }, tier, [0, -0.12, 0]); }
    fx = { y0: 0.3, len: L, r: 0.07 };
  } else if (type === 'mace') {
    A(wood, C.cyl(0.032, 0.042, 0.85, 10), [0, 0.35, 0]);
    A(leather, C.cyl(0.048, 0.048, 0.18, 10), [0, 0.06, 0]);
    for (let i = 0; i < 3; i++) A(gold, C.tor(0.05, 0.008, 4, 12), [0, -0.02 + i * 0.08, 0], [Math.PI / 2, 0, 0]);
    A(gold, C.sph(0.05, 10, 8), [0, -0.06, 0]);
    A(gold, C.cyl(0.06, 0.045, 0.1, 12), [0, 0.74, 0]);
    A(metal, C.sph(0.14, 16, 12), [0, 0.88, 0]);
    const nf = 6 + (tier >= 2 ? 2 : 0);
    if (org) { for (let i = 0; i < nf; i++) { const a = i / nf * Math.PI * 2; A(i % 2 ? OM.leaf : metal, wleafGeo(), [Math.cos(a) * 0.1, 0.76, Math.sin(a) * 0.1], [0, -a + Math.PI / 2, -0.35], [1.9, 2.0, 1.4]); } vineWrap(A, OM.vine, 0, 0.0, 0.7, 0.045, 4); } else for (let i = 0; i < nf; i++) { const a = i / nf * Math.PI * 2; const fl = shapeGeo(`fl${tier}`, (s) => { s.moveTo(0, -0.14); s.quadraticCurveTo(0.1 + tier * 0.012, -0.05, 0.08 + tier * 0.015, 0.06); s.lineTo(0.02, 0.16); s.lineTo(0, 0.16); s.closePath(); }, 0.03, 0.008); A(tier >= 3 ? gold : metal, fl, [Math.cos(a) * 0.08, 0.88, Math.sin(a) * 0.08], [0, -a, 0]); }
    A(gold, C.cone(0.05, 0.16, 8), [0, 1.07, 0]);
    if (tier >= 2) { A(gem, C.oct(0.05), [0, 1.18, 0], [0, 0, 0], [1, 1.5, 1]); A(gold, C.tor(0.2, 0.012, 4, 24), [0, 0.88, 0], [Math.PI / 2, 0, 0]); }
    if (tier >= 5) hiHead(A, { gold, edge, gem }, tier, [0, 0.88, 0], 0.15);
    if (tier >= 3) for (const s of [-1, 1]) { const wg = shapeGeo('mw', (sh) => { sh.moveTo(0, 0); sh.quadraticCurveTo(0.1, 0.12, 0.26, 0.18); sh.quadraticCurveTo(0.18, 0.08, 0.22, 0.04); sh.quadraticCurveTo(0.12, 0.02, 0.18, -0.06); sh.quadraticCurveTo(0.08, -0.04, 0, 0); }, 0.015, 0.006); A(gold, wg, [s * 0.14, 0.92, 0], [0, s < 0 ? Math.PI : 0, 0]); }
    fx = { y0: 0.75, len: 0.4, r: 0.22 };
  } else if (type === 'bow') {
    const reach = 0.62 + tg * 0.03, cur = 0.12 + tg * 0.02;
    const limb = (s) => strandGeo([[0, 0, 0], [-0.1, s * 0.25, 0], [-0.12, s * reach * 0.75, 0], [-0.04 + cur * 0.4, s * reach, 0], [cur * 0.6, s * (reach + 0.04), 0]], 0.04, 0.016, 0.7, 6, 12);
    // bow lies in the x/y plane with grip at origin; x>0 toward the string
    A(wood, limb(1), [-0.06, 0.45, 0]); A(wood, limb(-1), [-0.06, 0.45, 0]);
    A(leather, C.cyl(0.045, 0.045, 0.22, 10), [-0.06, 0.45, 0]);
    for (const s of [-1, 1]) { A(gold, C.tor(0.04, 0.01, 4, 12), [-0.12, 0.45 + s * 0.13, 0], [Math.PI / 2, 0, 0]); A(gold, C.sph(0.03, 8, 6), [-0.06 + cur * 0.6, 0.45 + s * (reach + 0.04), 0]); }
    if (tier >= 2) for (const s of [-1, 1]) { const bl = shapeGeo('bb', (sh) => { sh.moveTo(0, 0); sh.quadraticCurveTo(-0.08, 0.1, -0.05, 0.24); sh.quadraticCurveTo(-0.02, 0.12, 0.03, 0.02); sh.closePath(); }, 0.015, 0.006); A(tier >= 3 ? gold : metal, bl, [-0.17, 0.45 + s * 0.25, 0], [0, 0, s > 0 ? 0 : Math.PI], [1, 1, 1]); }
    if (tier >= 1) A(gem, C.oct(0.04), [-0.1, 0.45, 0], [0, 0, 0], [1, 1.4, 1]);
    const sx = -0.06 + cur * 0.6, sl = (reach + 0.04) * 2;
    A(tier >= 5 ? edge : mat(0xf2ecd8), C.cyl(0.005, 0.005, sl, 4), [sx, 0.45, 0], [0, 0, 0], 1, true);
    if (tier >= 5) hiBow(A, { gold, metal, edge, gem }, tier, reach, cur);
    if (org) for (const sg of [-1, 1]) { const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12, a = t * Math.PI * 6; pts.push([-0.06 + (-0.1 * Math.sin(t * Math.PI) + cur * 0.6 * t * t) + Math.cos(a) * 0.035, 0.45 + sg * (0.1 + t * reach * 0.85), Math.sin(a) * 0.035]); } A(OM.vine, strandGeo(pts, 0.012, 0.01, 1, 4, 30), [0, 0, 0], [0, 0, 0], 1, 'thin'); for (let i = 0; i < 3; i++) A(OM.leaf, wleafGeo(), [-0.15 + i * 0.02, 0.45 + sg * (0.3 + i * 0.16), 0.02], [0, 0, sg > 0 ? 1.0 + i * 0.4 : Math.PI - 1.0 - i * 0.4], 1.1); }
    fx = { y0: -0.1, len: 1.1, r: 0.08 };
  } else if (type === 'staff') {
    const sh = strandGeo([[0, -0.1, 0], [0.012, 0.4, 0.01], [-0.01, 0.9, -0.01], [0, 1.45, 0]], 0.045, 0.03, 1, 7, 10, tier >= 2 ? 10 : 0);
    A(wood, sh, [0, 0, 0]);
    A(gold, C.cone(0.045, 0.1, 8), [0, -0.14, 0], [Math.PI, 0, 0]);
    for (let i = 0; i < 2 + Math.min(tier, 2); i++) A(gold, C.tor(0.045, 0.01, 4, 12), [0, 0.15 + i * 0.32, 0], [Math.PI / 2, 0, 0]);
    // head: curled prongs cradling an orb
    const np = tier >= 2 ? 4 : 3, oy = 1.62 + tg * 0.02;
    if (org) { for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; A(OM.vine, strandGeo([[0, 0, 0], [0.06, 0.08, 0.02], [0.14, 0.2, 0], [0.1, 0.36, -0.02], [0.02, 0.4, 0], [0.0, 0.33, 0.02]], 0.03, 0.008, 1, 5, 12), [0, 1.42, 0], [0, a, 0]); A(OM.leaf, wleafGeo(), [Math.cos(a) * 0.12, 1.5, -Math.sin(a) * 0.12], [0, a, -0.9], 1.3); } vineWrap(A, OM.vine, 0, 1.0, 1.42, 0.045, 3); } else for (let i = 0; i < np; i++) { const a = i / np * Math.PI * 2; const pr = strandGeo([[0, 0, 0], [0.08, 0.1, 0], [0.13, 0.22, 0], [0.08, 0.34, 0], [0.03, 0.36, 0]], 0.028, 0.008, 1, 5, 8); A(tier >= 3 ? gold : wood, pr, [0, 1.42, 0], [0, a, 0]); }
    A(gold, C.cyl(0.05, 0.035, 0.08, 10), [0, 1.42, 0]);
    const orbC = glow || color;
    if (wstyle === 'u_grimmoss') { const bone = mat(0xeee4cc); A(bone, C.sph(0.11, 12, 10), [0, oy, 0], [0, 0, 0], [1, 1.05, 1.1]); A(bone, C.cyl(0.07, 0.06, 0.07, 8), [0, oy - 0.09, 0.03]); for (const k of [-1, 1]) A(mat(0x5aff2a, { emissive: 0x5aff2a, ei: 1.0 }), C.sph(0.03, 6, 5), [k * 0.045, oy + 0.01, 0.09], [0, 0, 0], 1, true); }
    else if (wstyle === 'u_vulkra') { const br = mat(0xb87a3a, { metal: true, metalness: 0.4, rough: 0.45 }); A(mat(0x5a5058, { metal: true, metalness: 0.3, rough: 0.6 }), lathe([[0.04, -0.06], [0.12, -0.02], [0.14, 0.06], [0.12, 0.07]], 12), [0, oy - 0.04, 0]); A(br, C.tor(0.135, 0.018, 4, 14), [0, oy + 0.03, 0], [Math.PI / 2, 0, 0]); A(mat(0xffb547, { emissive: 0xff7a2a, ei: 1.0 }), C.cyl(0.11, 0.11, 0.02, 12), [0, oy + 0.05, 0]); }
    else if (wstyle === 'u_hollowfrost') { A(mat(0xd8f8ff, { emissive: 0x6ad8ff, ei: 0.8 }), C.oct(0.07), [0, oy + 0.06, 0], [0, 0.4, 0], [0.9, 2.8, 0.9]); }
    else if (wstyle === 'u_corvane') { for (const k of [-1, 0, 1]) A(gold, C.cone(0.03, k ? 0.2 : 0.26, 5), [k * 0.09, oy + 0.08 + (k ? 0 : 0.03), 0]); A(gold, C.tor(0.09, 0.016, 4, 12, Math.PI), [0, oy - 0.02, 0], [0, 0, Math.PI]); A(gold, lathe([[0.01, 0.08], [0.05, 0.06], [0.07, -0.02], [0.08, -0.06]], 12), [0, oy - 0.18, 0]); A(mat(0x9afcf0, { emissive: 0x3ad8d0, ei: 1.0 }), C.sph(0.03, 8, 6), [0, oy - 0.25, 0]); } // Trident of the Deep Bell
    else if (wstyle === 'u_veylith') { A(gold, C.tor(0.13, 0.014, 4, 26), [0, oy, 0], [Math.PI / 2 - 0.2, 0, 0]); A(mat(0xd8e8ff, { emissive: 0x9a7aff, ei: 0.6, opacity: 0.75 }), C.cyl(0.12, 0.12, 0.015, 20), [0, oy, 0], [Math.PI / 2 - 0.2, 0, 0]); A(mat(0xf4f0ff, { emissive: 0xb89aff, ei: 1.0 }), star4Geo(), [0, oy, 0.03], [0, 0, 0], 0.8); } // star lens
    else if (wstyle === 'u_malzor') { A(gold, C.cyl(0.11, 0.09, 0.07, 10, true), [0, oy - 0.06, 0]); for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; A(gold, C.cone(0.025, i % 2 ? 0.1 : 0.15, 4), [Math.cos(a) * 0.1, oy + 0.03, Math.sin(a) * 0.1]); } A(mat(0xffd0a0, { emissive: 0xff4a1a, ei: 1.0 }), C.ico(0.08, 1), [0, oy + 0.02, 0]); } // crown cradling a stolen sun
    else { A(mat(TP ? TP.gem : orbC, { emissive: TP ? TP.rune : orbC, ei: 1.6, rough: 0.15 }), C.ico(0.1 + tg * 0.01, 2), [0, oy, 0]); if (tier >= 5) hiHead(A, { gold, edge, gem }, tier, [0, oy, 0], 0.13); }
    if (tier >= 2) { A(gold, C.tor(0.17, 0.01, 4, 24), [0, oy, 0], [Math.PI / 2, 0.4, 0]); }
    if (tier >= 3) for (const s of [-1, 1]) { const wg = shapeGeo('sw2', (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.12, 0.08, 0.3, 0.22); q.quadraticCurveTo(0.2, 0.1, 0.26, 0.06); q.quadraticCurveTo(0.14, 0.04, 0.2, -0.04); q.quadraticCurveTo(0.08, -0.02, 0, 0); }, 0.015, 0.006); A(gold, wg, [s * 0.05, 1.36, 0], [0, s < 0 ? Math.PI : 0, 0]); }
    fx = { y0: oy - 0.15, len: 0.3, r: 0.18 };
  } else if (type === 'greatsword') { // two-handed: long grip, ricasso, wide guard
    const L = 1.4 + tg * 0.08, W = 0.085 + tg * 0.008, y0 = 0.2;
    const bl = org ? orgBlade('gs', L, W) : tier >= 5 ? hiBlade('gs', L, W, tier, 0.22) : shapeGeo(`gs${tier}`, (q) => { q.moveTo(-W * 0.7, 0); q.lineTo(W * 0.7, 0); q.lineTo(W * 0.7, 0.14); q.lineTo(W, 0.2); if (tier >= 2) { q.lineTo(W * 1.15, L * 0.45); q.lineTo(W * 0.9, L * 0.55); } q.lineTo(W * 0.95, L); q.lineTo(0, L + 0.22); q.lineTo(-W * 0.95, L); if (tier >= 2) { q.lineTo(-W * 0.9, L * 0.55); q.lineTo(-W * 1.15, L * 0.45); } q.lineTo(-W, 0.2); q.lineTo(-W * 0.7, 0.14); q.closePath(); }, 0.024, 0.016);
    A(metal, bl, [0, y0, 0]);
    A(edge, C.box(0.02, L * 0.78, 0.055), [0, y0 + 0.2 + L * 0.39, 0]);
    if (tier >= 1) A(gem, C.oct(0.04), [0, y0 + 0.09, 0.024], [0, 0, 0], [1, 1.5, 0.5]);
    const gw = 0.26 + tg * 0.04;
    if (org) { vineGuard(A, OM, y0 - 0.02, 1.3, gw * 0.8); vineWrap(A, OM.vine, 0, -0.26, 0.14, 0.04, 4); } else A(gold, shapeGeo(`gg${tier}`, (q) => { q.moveTo(-gw, 0.0); q.quadraticCurveTo(-gw * 0.5, -0.05, 0, -0.04); q.quadraticCurveTo(gw * 0.5, -0.05, gw, 0.0); q.quadraticCurveTo(gw + 0.05, tier >= 2 ? 0.16 : 0.08, gw * 0.8, tier >= 2 ? 0.12 : 0.06); q.quadraticCurveTo(gw * 0.4, 0.04, 0, 0.06); q.quadraticCurveTo(-gw * 0.4, 0.04, -gw * 0.8, tier >= 2 ? 0.12 : 0.06); q.quadraticCurveTo(-gw - 0.05, tier >= 2 ? 0.16 : 0.08, -gw, 0.0); }, 0.08, 0.016), [0, y0 - 0.02, 0]);
    A(leather, C.cyl(0.034, 0.038, 0.42, 10), [0, -0.06, 0]);
    for (let i = 0; i < 6; i++) A(gold, C.tor(0.037, 0.006, 4, 10), [0, -0.24 + i * 0.07, 0], [Math.PI / 2, 0, 0]);
    A(gold, C.sph(0.06, 12, 10), [0, -0.3, 0], [0, 0, 0], [1, 1.2, 1]); if (tier >= 2) A(gem, C.sph(0.03, 8, 6), [0, -0.3, 0.05]);
    if (tier >= 5) { hiGuard(A, { gold, metal, gem }, tier, y0 - 0.02, 1.3, gw, L); hiPommel(A, { gold, gem }, tier, [0, -0.38, 0]); }
    fx = { y0: y0 + 0.2, len: L, r: 0.09 };
  } else if (type === 'greataxe') { // two-handed double-bit axe
    const H = 1.05 + tg * 0.04 + GREATAXE_HAFT, bw = 0.3 + tg * 0.03;
    A(wood, strandGeo([[0, -0.4, 0], [0.01, 0.2, 0], [0, H + 0.15, 0]], 0.04, 0.034, 1, 8, 4), [0, 0, 0]);
    for (const y of [-0.2, -0.05, 0.3, H - 0.2]) A(gold, C.tor(0.045, 0.01, 4, 12), [0, y, 0], [Math.PI / 2, 0, 0]);
    A(leather, C.cyl(0.046, 0.046, 0.3, 10), [0, -0.12, 0]); A(gold, C.cone(0.05, 0.12, 8), [0, -0.46, 0], [Math.PI, 0, 0]);
    const bit = org ? orgAxeBit(bw) : tier >= 5 ? hiAxeBit(bw, tier) : shapeGeo(`ax${tier}`, (q) => { q.moveTo(0, 0.07); q.quadraticCurveTo(bw * 0.5, 0.1, bw * 0.85, 0.24 + tier * 0.02); q.quadraticCurveTo(bw * 1.05, 0.0, bw * 0.85, -0.24 - tier * 0.02); q.quadraticCurveTo(bw * 0.5, -0.1, 0, -0.07); q.closePath(); }, 0.03, 0.012, 12);
    for (const s of [-1, 1]) { A(metal, bit, [s * 0.03, H, 0], [0, s > 0 ? 0 : Math.PI, 0]); if (tier < 5) A(edge, shapeGeo(`axe${tier}`, (q) => { q.moveTo(bw * 0.8, 0.24 + tier * 0.02); q.quadraticCurveTo(bw * 1.05, 0.0, bw * 0.8, -0.24 - tier * 0.02); q.lineTo(bw * 0.86, -0.2); q.quadraticCurveTo(bw * 0.98, 0, bw * 0.86, 0.2); q.closePath(); }, 0.034, 0.004, 12), [s * 0.03, H, 0], [0, s > 0 ? 0 : Math.PI, 0]); }
    A(gold, C.cyl(0.06, 0.06, 0.2, 10), [0, H, 0]); A(metal, C.cone(0.04, 0.22 + tier * 0.04, 8), [0, H + 0.2, 0]);
    if (tier >= 1) A(gem, C.oct(0.045), [0, H, 0.05], [0, 0, 0], [1, 1.3, 0.6]);
    if (tier >= 3) for (const s of [-1, 1]) A(gold, C.cone(0.025, 0.14, 6), [s * 0.08, H + 0.12, 0], [0, 0, -s * 0.6]);
    if (tier >= 5) { hiHead(A, { gold, edge, gem }, tier, [0, H + 0.02, 0.0], 0.08); hiPommel(A, { gold, gem }, tier, [0, -0.5, 0]); }
    if (org) { vineWrap(A, OM.vine, 0, 0.0, H - 0.12, 0.045, 5); for (const k of [-1, 1]) A(OM.leaf, wleafGeo(), [k * 0.06, H - 0.16, 0.03], [0, 0, k * 2.4], 1.1); }
    fx = { y0: H - 0.25, len: 0.5, r: bw * 0.8 };
  } else if (type === 'blade') {
    A(metal, C.box(0.08, 0.8, 0.025), [0, 0.5, 0]);
    A(metal, C.box(0.22, 0.05, 0.07), [0, 0.1, 0]);
    A(leather, C.cyl(0.03, 0.035, 0.2), [0, 0.0, 0]);
  }
  if (wstyle?.startsWith('u_')) uniqueTrophies(wstyle, type, A, fx);
  if (wstyle === 'green') greenAccent(type, A);
  if (!KK) K.bake();
  g.userData.str = X.str || null;
  g.userData.fx = fx; g.userData.style = sfx || g.userData.qb && wstyle || wstyle?.startsWith('u_') ? wstyle : wstyle === 'green' ? 'green' : null; g.userData.tier = tier; g.userData.detail = KK ? [] : K.detail;
  if (!sfx && !g.userData.qb && (wstyle === 'blue' || wstyle === 'colo')) g.userData.style = null; // type without a family model: plain base
  const sg = styleGlow(g.userData.style);
  if (sg) { // every glow area gets a halo sprite so it reads without bloom (WEAPON-ART: unique 0.6/0.45, blue/orange stronger)
    const h = fx.halo || [type === 'bow' ? -0.1 : 0, fx.y0 + fx.len * 0.5, 0, 0.6], uq = wstyle.startsWith('u_');
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: sg, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: uq ? 0.45 : 0.6 }));
    halo.position.set(h[0], h[1], h[2]); halo.scale.setScalar(uq ? 0.6 : h[3]); g.add(halo); g.userData.halo = halo;
  } else if (glow && (type === 'staff' || type === 'greataxe' || tier >= 2)) { // soft halo on the business end
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }));
    halo.position.set(type === 'bow' ? -0.1 : 0, fx.y0 + fx.len * (type === 'staff' ? 0.5 : 0.55), 0); halo.scale.setScalar(type === 'staff' ? 0.7 : 0.45); g.add(halo); g.userData.halo = halo;
  }
  // enhancement glow (+5 edge fringe, +7 aura, +9 bright aura + swing trail), coloured by rarity
  recK?.stop();
  const plus = Math.min(10, spec?.plus | 0), eth = enhTheme(wstyle, tier), lowQ = globalThis.__G?.settings?.quality === 'low';
  const EF = plus ? { trail: plus >= 9 && !lowQ } : null, ec = plus >= 10 ? ENH_DARK.edge : new THREE.Color((ENH_THEME[eth] || ENH_THEME.w1).c).lerp(new THREE.Color(ENH_DARK.edge), plus >= 9 ? 0.45 : 0).getHex(); let trail = null;
  if (EF) { const y0 = fx.y0 - 0.12; addEnhFX(g, eth, plus, mergeShell(recK.rec, (c) => type === 'bow' || type === 'crossbow' || c.y >= y0));
    if (false) { const s2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: ec, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: EF.aura })); s2.position.set(type === 'bow' ? -0.1 : 0, fx.y0 + fx.len * 0.5, 0); s2.scale.set(EF.auraS * 0.7, EF.auraS * (0.5 + fx.len * 0.9), 1); g.add(s2); if (!g.userData.halo) g.userData.halo = s2; }
    if (EF.trail) { const N = 12, geo = new THREE.BufferGeometry(), pos = new Float32Array(N * 2 * 3), al = new Float32Array(N * 2 * 4); for (let i = 0; i < N; i++) for (let k = 0; k < 2; k++) { const c = new THREE.Color(ec), a = Math.pow(1 - i / N, 1.8) * (k ? 0.55 : 0.0); al.set([c.r * a, c.g * a, c.b * a, 1], (i * 2 + k) * 4); }
      const idx = []; for (let i = 0; i < N - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); geo.setIndex(idx); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(al, 4));
      trail = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); trail.frustumCulled = false; g.add(trail);
      trail.userData = { N, hist: [], tip: new THREE.Vector3(type === 'bow' ? -0.04 : 0, fx.y0 + fx.len, 0), mid: new THREE.Vector3(type === 'bow' ? -0.04 : 0, fx.y0 + fx.len * 0.86, 0) }; } // thin ribbon hugging the tip's arc
  }
  // animation: spinning/orbiting pivots + a breathing halo for legendaries (1.5 s pulse, WEAPON-ART vein pulse). Driven by the halo's
  // onBeforeRender so it runs wherever the weapon is shown (procedural hero, glTF hero socket, gallery, previews); animate() also calls tick.
  const st = g.userData.style, halo = g.userData.halo, pulse = st === 'raid' || st === 'colo', veins = st === 'raid' && !KK ? veinMat(0x241818, 0xff5a1a) : null;
  g.userData.spinObjs = spins.map((x) => x.o); // glTF heroes merge the static weapon parts (assets.js mergeWeaponStatic) and leave these alone
  if (spins.length || pulse || trail) {
    const op = halo?.material.opacity ?? 0, sc = halo?.scale.x ?? 1; let last = -1;
    g.userData.tick = (t) => { if (t === last) return; last = t;
      for (const s of spins) { if (s.k === 2) s.f(t); else if (s.k) s.o.position.y = s.y + Math.sin(t * s.v) * s.a; else s.o.rotation[s.ax] = t * s.v; }
      if (pulse && halo) { const k = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 / 1.5); halo.material.opacity = op * (0.7 + 0.45 * k); halo.scale.setScalar(sc * (0.92 + 0.14 * k)); if (veins) veins.emissiveIntensity = 1.2 + 0.8 * k; } };
    const _w = new THREE.Vector3(), _i = new THREE.Matrix4();
    const trailStep = () => { if (!trail) return; const U = trail.userData, H = U.hist; g.updateWorldMatrix(true, false); H.unshift([_w.copy(U.tip).applyMatrix4(g.matrixWorld).clone(), U.mid.clone().applyMatrix4(g.matrixWorld)]); if (H.length > U.N) H.length = U.N; _i.copy(g.matrixWorld).invert(); const p = trail.geometry.attributes.position; for (let i = 0; i < U.N; i++) { const h = H[Math.min(i, H.length - 1)]; const a = _w.copy(h[1]).applyMatrix4(_i); p.setXYZ(i * 2, a.x, a.y, a.z); const b = _w.copy(h[0]).applyMatrix4(_i); p.setXYZ(i * 2 + 1, b.x, b.y, b.z); } p.needsUpdate = true; };
    const hh = g.userData.halo || trail; if (hh) hh.onBeforeRender = () => { g.userData.tick(Math.round(performance.now() / 16) * 0.016); trailStep(); };
  }
  return g;
}

// ---------- HEADGEAR ----------
// Open-faced so the anime face always shows. tier adds layers of ornament.
function headgear(type, color, trim, tier = 1, K, H, mOverride = null, plain = false) {
  const own = !K; const g = own ? new THREE.Group() : H; K = K || new Kit();
  const isMetal = type === 'helm' || type === 'coif';
  const m = mOverride || (isMetal ? tmat(plateTex(color, trim || darken(color), tier), { metal: true }) : tmat(clothTex(color, trim || darken(color), 0.18, true, tier)));
  const t = mat(trim || darken(color), { metal: true, rough: 0.28 });
  const gemC = [0x4ac8ff, 0x4ac8ff, 0x3ad87a, 0xff4a8a][Math.min(3, tier)], gem = mat(gemC, { emissive: gemC, ei: tier >= 3 ? 1.4 : 0.8 });
  const A = (mm, geo, p, r, s, no) => K.add(g, mm, geo, p, r, s, no);
  if (type === 'helm') { // open-face sallet with cheek guards and crest
    A(m, C.sph(0.345, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), [0, 0.03, -0.01], [-0.18, 0, 0], [1.02, 1.0, 1.04]);
    A(m, lathe([[0.355, 0.0], [0.36, 0.08], [0.35, 0.12]], 22, Math.PI * 0.62, Math.PI * 0.76), [0, -0.1, -0.02], [-0.1, 0, 0]); // back skirt
    A(t, C.tor(0.35, 0.03, 5, 26), [0, 0.1, -0.01], [Math.PI / 2 - 0.2, 0, 0]);
    for (const s of [-1, 1]) { // cheek guards
      if (!plain) { A(m, C.sph(0.35, 10, 8, Math.PI / 2 + s * 1.05 - 0.32, 0.64, Math.PI * 0.5, Math.PI * 0.22), [0, 0.02, 0.0], [0, 0, 0], [1.02, 1, 1.04]); A(t, C.tor(0.06, 0.012, 4, 10), [s * 0.335, -0.04, 0.1], [0, s * 1.2, 0]); }
      if (tier >= 2) { const wg = shapeGeo(`hw${tier}`, (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.05, 0.14, 0.02, 0.3 + tier * 0.04); q.quadraticCurveTo(0.08, 0.16, 0.14, 0.2 + tier * 0.03); q.quadraticCurveTo(0.1, 0.06, 0.16, 0.04); q.quadraticCurveTo(0.06, 0.0, 0, 0); }, 0.02, 0.008); A(t, wg, [s * 0.3, 0.1, -0.06], [0, s * 0.7, 0], [s, 1, 1]); }
    }
    if (plain) { A(t, C.tor(0.05, 0.012, 4, 10), [0, 0.37, 0.0], [Math.PI / 2, 0, 0]); return own ? (K.bake(), g) : g; } // leather/padded cap: no crest
    A(t, strandGeo([[0, 0.26, 0.24], [0, 0.36, 0.08], [0, 0.36, -0.12], [0, 0.26, -0.3]], 0.03, 0.022, 1.6, 6, 10)); // crest ridge
    if (tier >= 1) { A(gem, C.oct(0.045), [0, 0.2, 0.31], [0, 0, 0], [1, 1.3, 0.6]); A(t, C.tor(0.05, 0.012, 4, 12), [0, 0.2, 0.3]); }
    const plumeC = tier >= 3 ? 0xffffff : tier >= 2 ? 0x2a5ad8 : 0xc02a2a;
    const pl = mat(plumeC);
    // crest: a thin fan running front-to-back over the dome (reads as a mohawk crest from the front)
    const ch = 0.16 + tier * 0.04;
    const crest = shapeGeo(`crest${tier}`, (q) => { q.moveTo(-0.2, -0.02); q.quadraticCurveTo(-0.14, ch * 0.9, 0.06, ch); q.quadraticCurveTo(0.3, ch * 0.95, 0.46, ch * 0.2 - 0.12); q.quadraticCurveTo(0.38, -0.02, 0.3, -0.12); q.quadraticCurveTo(0.1, -0.04, -0.2, -0.02); }, 0.035, 0.012, 12);
    A(pl, crest, [0, 0.36, -0.02], [-0.15, Math.PI / 2, 0]);
    if (tier >= 2) A(t, shapeGeo(`crestR${tier}`, (q) => { q.moveTo(-0.2, -0.02); q.quadraticCurveTo(-0.14, ch * 0.9, 0.06, ch); q.quadraticCurveTo(0.3, ch * 0.95, 0.46, ch * 0.2 - 0.12); q.lineTo(0.42, ch * 0.2 - 0.14); q.quadraticCurveTo(0.28, ch * 0.8, 0.06, ch * 0.82); q.quadraticCurveTo(-0.1, ch * 0.75, -0.17, -0.02); }, 0.045, 0.01, 12), [0, 0.36, -0.02], [-0.15, Math.PI / 2, 0]);
  } else if (type === 'coif') { // holy circlet + veil draped behind
    const veil = mOverride || tmat(clothTex(color, trim || darken(color), 0.16, true, tier), { side: THREE.DoubleSide });
    A(veil, lathe([[0.25, 0.32], [0.33, 0.2], [0.35, 0.0], [0.35, -0.2], [0.39, -0.42], [0.46, -0.56]], 22, Math.PI * 0.36, Math.PI * 1.28), [0, 0, -0.03]);
    A(veil, C.sph(0.335, 22, 10, 0, Math.PI * 2, 0, Math.PI * 0.36), [0, 0.04, -0.03]);
    A(t, C.tor(0.315, 0.028, 5, 26), [0, 0.13, -0.01], [Math.PI / 2 - 0.22, 0, 0]);
    A(t, C.tor(0.06, 0.014, 5, 14), [0, 0.205, 0.295], [-0.2, 0, 0]);
    A(gem, C.oct(0.05), [0, 0.205, 0.3], [0, 0, 0], [1, 1.3, 0.6]);
    if (tier >= 2) for (const s of [-1, 1]) { const wg = shapeGeo('cw2', (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.06, 0.14, 0.03, 0.3); q.quadraticCurveTo(0.12, 0.18, 0.18, 0.2); q.quadraticCurveTo(0.12, 0.08, 0.2, 0.04); q.quadraticCurveTo(0.08, 0.0, 0, 0); }, 0.015, 0.006); A(t, wg, [s * 0.28, 0.1, 0.06], [0, s * 0.9, 0], [s, 1, 1]); }
    if (tier >= 3) for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.32; A(t, C.cone(0.025, 0.12 - Math.abs(i - 2) * 0.02, 6), [Math.sin(a) * 0.3, 0.27, Math.cos(a) * 0.26], [0.25 * Math.cos(a), 0, -0.25 * Math.sin(a)]); }
  } else if (type === 'hood') { // hood resting on the head, face open
    A(m, C.sph(0.37, 22, 6, 0, Math.PI * 2, 0, Math.PI * 0.3), [0, 0.04, -0.05], [-0.25, 0, 0]);
    A(m, C.sph(0.37, 22, 10, Math.PI / 2 + 0.75, Math.PI * 2 - 1.5, Math.PI * 0.3, Math.PI * 0.36), [0, 0.04, -0.05], [-0.25, 0, 0]);
    A(m, lathe([[0.42, -0.38], [0.37, -0.26], [0.36, -0.1], [0.34, 0.06]], 20, Math.PI * 0.3, Math.PI * 1.4), [0, 0, -0.06]);
    A(mat(darken(color, 0.72)), C.tor(0.36, 0.06, 6, 22, Math.PI * 1.0), [0, -0.02, 0.0], [0.45, 0, 0], [1, 1.1, 0.7]);
    A(m, strandGeo([[0, 0.25, -0.3], [0, 0.1, -0.5], [0, -0.15, -0.55]], 0.14, 0.03, 0.6, 6, 6), [0, 0, 0]);
    if (tier >= 1) A(t, C.tor(0.035, 0.01, 4, 10), [0.0, -0.3, 0.28], [0, 0, 0]);
    if (tier >= 2) { const fe = strandGeo([[0, 0, 0], [0.04, 0.18, -0.05], [0.02, 0.38, -0.14]], 0.03, 0.008, 0.25, 5, 8); A(mat(tier >= 3 ? 0xffffff : 0xd8402a), fe, [0.27, 0.12, -0.05], [0, 0, -0.4]); A(gem, C.oct(0.035), [0.27, 0.12, 0.0]); }
    if (tier >= 3) A(t, C.tor(0.375, 0.012, 4, 22, Math.PI), [0, 0.0, -0.0], [0.5, 0, 0], [1, 1.1, 1]);
  } else if (type === 'hat') { // witch hat with bent tip
    A(m, C.cyl(0.62 + tier * 0.03, 0.64 + tier * 0.03, 0.035, 30), [0, 0.18, 0], [-0.1, 0, 0]);
    A(m, strandGeo([[0, 0, 0], [0, 0.3, -0.02], [0.02, 0.58, -0.1], [0.12, 0.76, -0.26], [0.26, 0.74, -0.36]], 0.32, 0.03, 1, 14, 10), [0, 0.18, -0.02], [-0.1, 0, 0]);
    A(t, C.cyl(0.322, 0.325, 0.08, 22), [0, 0.23, -0.01], [-0.1, 0, 0]);
    A(gem, C.oct(0.05), [0, 0.24, 0.32], [-0.1, 0, 0], [1, 1.3, 0.6]);
    if (tier >= 1) A(t, C.tor(0.06, 0.012, 4, 12), [0, 0.24, 0.315], [-0.1, 0, 0]);
    if (tier >= 2) for (let i = 0; i < 3; i++) A(mat(0xffe28a, { emissive: 0xffc04a, ei: 1 }), C.oct(0.035), [Math.sin(i * 1.4 - 1.4) * 0.22, 0.42 + i * 0.12, -0.02 + Math.cos(i * 1.4 - 1.4) * 0.18 - i * 0.04], [0, 0, 0], [1, 1.4, 0.4]);
    if (tier >= 3) { A(t, C.tor(0.64 + tier * 0.03, 0.014, 4, 32), [0, 0.18, 0], [Math.PI / 2 - 0.1, 0, 0]); A(gem, C.sph(0.05, 10, 8), [0.26, 0.92, -0.42]); }
  } else if (type === 'straw') { // farmer's straw hat
    const st = mat(0xe8c870), sd = mat(0xb8903a);
    A(st, C.cyl(0.6, 0.66, 0.04, 28), [0, 0.15, 0], [-0.08, 0, 0]);
    A(st, C.sph(0.33, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), [0, 0.15, -0.01], [-0.08, 0, 0], [1, 0.75, 1]);
    A(mat(0xc03a2a), C.cyl(0.335, 0.335, 0.06, 22), [0, 0.2, -0.01], [-0.08, 0, 0]);
    A(sd, C.tor(0.64, 0.012, 4, 30), [0, 0.13, 0], [Math.PI / 2 - 0.08, 0, 0]);
  } else if (type === 'scarf') { // healer's head scarf
    A(m, C.sph(0.335, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), [0, 0.03, -0.03], [0.25, 0, 0]);
    A(t, C.tor(0.315, 0.025, 5, 24), [0, 0.12, -0.01], [Math.PI / 2 - 0.3, 0, 0]);
    A(m, strandGeo([[0, 0, 0], [0.04, -0.15, -0.06], [0.1, -0.35, -0.1]], 0.07, 0.03, 0.4, 5, 6), [0.08, 0.0, -0.32]);
    A(m, strandGeo([[0, 0, 0], [-0.04, -0.12, -0.06], [-0.08, -0.3, -0.06]], 0.06, 0.03, 0.4, 5, 6), [0.0, 0.0, -0.33]);
  }
  if (own) { K.bake(); return g; }
  return g;
}

// ---------- HAIR ----------
const HAIRSTYLES = ['spiky', 'long', 'pony', 'twin', 'messy', 'braid', 'bob'];
// scalp cap whose hairline follows the head: high on the forehead (bangs fall over the skin there), over the ears, low at the nape
function capGeo(R, thF, thS, thB, ws = 28, hs = 11) {
  return cached(`hcap${R},${thF},${thS},${thB},${ws},${hs}`, () => {
    const g = new THREE.SphereGeometry(R, ws, hs, 0, Math.PI * 2, 0, 1), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const phi = uv.getX(i) * Math.PI * 2, v = 1 - uv.getY(i), c = Math.sin(phi); // c = cos(angle from the front)
      const thM = c > 0 ? thS + (thF - thS) * Math.pow(c, 1.6) : thS + (thB - thS) * Math.pow(-c, 1.1), th = v * thM;
      let x = -R * Math.cos(phi) * Math.sin(th), y = R * Math.cos(th), z = R * Math.sin(phi) * Math.sin(th);
      const t = Math.max(0, -y / R); x *= 1 - 0.2 * t * t; z *= z > 0 ? 1 - 0.05 * t : 1 - 0.12 * t; y *= 1 + 0.07 * t; if (y > 0) z *= 1 - 0.04 * (y / R); // headGeo shaping
      p.setXYZ(i, x, y, z); uv.setY(i, 1 - th / 1.9);
    }
    g.computeVertexNormals(); return g;
  });
}
// bang layouts: [root azimuth, tip azimuth offset, tip polar angle (rad from the crown), half width]
const BANGS = {
  boy: [[-0.68, -0.16, 1.27, 0.07], [-0.45, -0.12, 1.39, 0.078], [-0.22, 0.1, 1.32, 0.082], [0.0, -0.07, 1.43, 0.085], [0.22, 0.14, 1.3, 0.08], [0.45, 0.1, 1.38, 0.078], [0.68, 0.18, 1.26, 0.07]],
  girl: [[-0.7, -0.03, 1.42, 0.07], [-0.47, -0.07, 1.35, 0.078], [-0.23, -0.12, 1.42, 0.082], [-0.02, 0.15, 1.31, 0.08], [0.21, 0.1, 1.4, 0.08], [0.45, 0.06, 1.34, 0.078], [0.69, 0.03, 1.43, 0.07]],
  bob: [-0.72, -0.54, -0.36, -0.18, 0, 0.18, 0.36, 0.54, 0.72].map((a, i) => [a, a * 0.04, i % 2 ? 1.36 : 1.4, 0.066]),
};
// parts.hairPivots: {bangs, sideL, sideR, back, tails, tips} — secondary-motion pivots (see hairSway). parts.tails stays the swing pivot list.
function buildHair(K, H, parts, hs, hairM, covered, tieM, capM = hairM, fem = true) {
  const A = (m, geo, p, r, s, no) => K.add(H, m, geo, p, r, s, no);
  const absP = (par) => { let x = 0, y = 0, z = 0; for (let o = par; o && o !== H; o = o.parent) { x += o.position.x; y += o.position.y; z += o.position.z; } return [x, y, z]; }; // pivots are unrotated at build time
  const rel = (pts, par) => { if (par === H) return pts; const [qx, qy, qz] = absP(par); return pts.map(([x, y, z]) => [+(x - qx).toFixed(4), +(y - qy).toFixed(4), +(z - qz).toFixed(4)]); }; // all lock points are given in head space
  const lock = (pts, r0, r1, flat = 0.55, par = H, segs = 7, vA = 1, vB = 0.2) => K.add(par, hairM, strandGeo(rel(pts, par), r0, r1, flat, 6, segs, 0, vA, vB), undefined, undefined, 1, 'thin'); // 6-sided: locks are flat lenses
  const piv = (x, y, z, par = H) => { const p = pivot(x, y, z); par.add(p); return p; };
  const HP = parts.hairPivots = { bangs: null, sideL: null, sideR: null, back: null, tails: [], tips: [] };
  // lock split at curve fraction k: the upper part rides `par`, the lower part rides `tipPar` (placed at the split point) for follow-through
  const split = (pts, r0, r1, flat, k, par, tipPar) => {
    const cv = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const smp = (t0, t1, n) => { const o = []; for (let i = 0; i <= n; i++) { const v = cv.getPointAt(t0 + (t1 - t0) * i / n); o.push([+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)]); } return o; };
    const rr = (t) => r0 + (r1 - r0) * Math.pow(t, 0.9);
    const k1 = Math.min(1, k + 0.1);
    lock(smp(0, k1, 3), r0, rr(k1), flat, par, 6, 1, +(1 - 0.8 * k1).toFixed(3));
    lock(smp(k, 1, 4), rr(k) * 1.06, r1, flat, tipPar, 7, +(1 - 0.8 * k).toFixed(3), 0.2);
  };
  const splitPivot = (pts, k, par) => { const v = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))).getPointAt(k), [qx, qy, qz] = absP(par); return piv(v.x - qx, v.y - qy, v.z - qz, par); };
  const P = (th, a, r) => [r * Math.sin(th) * Math.sin(a), r * Math.cos(th), r * Math.sin(th) * Math.cos(a)];
  const long = hs === 'long' || hs === 'twin' || hs === 'braid' || hs === 'bob', helm = covered === 'helm';
  // scalp cap + under-layer behind the locks (no skin gaps)
  if (!helm) A(capM, capGeo(0.303, 1.0, 1.42, 1.72), [0, 0.004, -0.006]);
  A(capM, headGeo(0.298, Math.PI / 2 + 0.95, Math.PI * 2 - 1.9, covered ? Math.PI * 0.38 : Math.PI * 0.3, covered ? Math.PI * 0.36 : Math.PI * 0.44, 18, 8), [0, 0.0, -0.008]);
  // back of the head: two staggered rows of flat locks following the skull, pointed tips at the nape
  const nape = { spiky: 1.95, messy: 2.0, pony: 1.9, twin: 2.05, long: 2.1, braid: 2.05, bob: 2.15 }[hs] ?? 2.0;
  for (let row = 0; row < 2; row++) {
    const n = row ? 10 : 11, step = row ? 0.3 : 0.28, r0 = 0.305 + row * 0.02;
    for (let i = 0; i < n; i++) {
      const a = Math.PI + (i - (n - 1) / 2) * step, side = Math.abs(i - (n - 1) / 2) / ((n - 1) / 2);
      const t0 = covered ? 1.05 : row ? 0.55 : 0.75, t1 = (row ? nape - 0.3 : nape + 0.2) - side * 0.35 - (i % 2) * 0.08 - ((i * 5) % 3) * 0.03;
      const kink = (row ? -1 : 1) * (i % 2 ? 0.06 : -0.05);
      lock([P(t0, a, r0 - 0.01), P((t0 + t1) / 2, a + kink * 0.5, r0), P(t1 - 0.12, a + kink, r0 + 0.004), P(t1, a + kink * 1.6, r0 + 0.035)], row ? 0.11 : 0.12, 0.014, 0.33, H, 6);
    }
  }
  // bangs: pointed locks over the forehead with skin showing between the tips (shorter, fewer under helmets)
  const bp = HP.bangs = piv(0, 0.27, 0.06);
  const layout = hs === 'bob' ? BANGS.bob : hs === 'spiky' || hs === 'messy' || (hs === 'pony' && !fem) ? BANGS.boy : BANGS.girl;
  layout.forEach(([a0, sw, thT, w], i) => {
    if (helm) { // short fringe tucked inside the helmet rim: close to the skin, no ink hull (it would poke through the band), mid/tip colour of the hair gradient
      if (Math.abs(a0) > 0.72) return;
      K.add(bp, hairM, strandGeo(rel([P(1.08, a0 * 0.95, 0.318), P(1.26, a0 + sw * 0.5, 0.316), P(Math.max(thT + 0.15, 1.47) + (i % 2) * 0.04, a0 + sw, 0.305)], bp), w * 1.05, 0.012, 0.4, 6, 6, 0, 0.62, 0.2), undefined, undefined, 1, true); return; }
    lock([P(0.3, a0 * 0.45, 0.288), P(0.72, a0 + sw * 0.2, 0.332), P(1.04, a0 + sw * 0.55, 0.33), P(thT, a0 + sw, 0.31)], w, 0.01, 0.42, bp, 7);
  });
  if (!helm && hs !== 'bob') // an accent lock crossing over the fringe
    lock([P(0.4, 0.1, 0.3), P(0.8, fem ? -0.2 : 0.3, 0.342), P(1.1, fem ? -0.36 : 0.44, 0.336), P(fem ? 1.3 : 1.24, fem ? -0.46 : 0.56, 0.316)], 0.06, 0.008, 0.42, bp, 8);
  // side locks framing the face (sway pivots), plus a lock over each ear
  for (const s of [-1, 1]) {
    const sp = piv(s * 0.24, 0.17, 0.12); if (s < 0) HP.sideL = sp; else HP.sideR = sp;
    const L = long ? (hs === 'bob' ? -0.27 : -0.4) : hs === 'pony' ? -0.24 : -0.17;
    lock([[s * 0.22, 0.2, 0.12], [s * 0.29, 0.05, 0.165], [s * 0.305, -0.12, 0.155], [s * 0.285, L * 0.8, 0.14], [s * 0.25, L, 0.15]], 0.07, 0.014, 0.5, sp, 9);
    if (long || hs === 'pony') lock([[s * 0.17, 0.24, 0.17], [s * 0.25, 0.08, 0.235], [s * 0.27, -0.06, 0.215], [s * 0.255, L * 0.55, 0.2]], 0.045, 0.01, 0.5, sp, 7); // thin front strand
    if (hs !== 'pony') lock([[s * 0.27, 0.14, -0.02], [s * 0.335, -0.02, 0.0], [s * 0.335, -0.18, -0.02], [s * 0.3, long ? -0.3 : -0.22, -0.03]], 0.08, 0.016, 0.5);
  }
  if (hs === 'spiky' && !covered) { // tufts rooted on the scalp, sweeping up and back; tips stay close to the head outline
    [[0.15, 0.0, 0.5, 0.25], [0.3, 0.9, 0.62, 1.15], [0.3, -0.9, 0.62, -1.15], [0.45, 2.2, 0.95, 2.4], [0.45, -2.2, 0.95, -2.4], [0.5, Math.PI, 1.05, Math.PI], [0.75, 2.75, 1.3, 2.75], [0.75, -2.75, 1.3, -2.75], [0.2, 0.5, 0.35, 0.7], [0.22, -0.55, 0.42, -0.75]]
      .forEach(([ta, a0, tb, a1], i) => { const rT = i >= 8 ? 0.4 : 0.4 + (i % 3) * 0.02; lock([P(ta, a0, 0.27), P((ta + tb) / 2, (a0 + a1) / 2, 0.335), P(tb, a1, rT)], 0.085, 0.01, 0.55); });
  }
  if (hs === 'messy') {
    const tufts = covered ? [] : [[0.05, 0.3, 0.02, -0.4], [-0.14, 0.28, -0.05, 0.6], [0.18, 0.26, -0.06, -0.8], [0, 0.22, -0.22, 0.2], [-0.2, 0.15, -0.18, 1.2], [0.22, 0.12, -0.18, -1.3], [0.1, 0.2, -0.28, -0.5]];
    tufts.forEach(([x, y, z, rz]) => lock([[x * 0.8, y * 0.85, z], [x, y, z], [x - Math.sin(rz) * 0.07, y + 0.045, z - 0.04], [x - Math.sin(rz) * 0.12, y + 0.025, z - 0.09]], 0.075, 0.01, 0.6));
  }
  if (hs === 'long') { // upper half hugs the head, lower half on the back pivot (nape) for follow-through
    const bk = HP.back = piv(0, -0.12, -0.3);
    for (let i = -3; i <= 3; i++) { const a = i * 0.36, f = Math.abs(i) / 3;
      split([[Math.sin(a) * 0.22, 0.2, -Math.cos(a) * 0.22], [Math.sin(a) * 0.32, -0.02, -Math.cos(a) * 0.3], [Math.sin(a) * 0.335, -0.35, -Math.cos(a) * 0.3], [Math.sin(a) * (0.31 + f * 0.03) + 0.02, -0.74 + Math.abs(i) * 0.05 - (i % 2) * 0.04, -Math.cos(a) * 0.26]], 0.12, 0.03, 0.4, 0.42, H, bk); }
  }
  if (hs === 'bob') {
    for (let i = -4; i <= 4; i++) { const a = i * 0.36; lock([[Math.sin(a) * 0.24, 0.18, -Math.cos(a) * 0.24], [Math.sin(a) * 0.345, 0.0, -Math.cos(a) * 0.335], [Math.sin(a) * 0.36, -0.16, -Math.cos(a) * 0.345], [Math.sin(a) * 0.3, -0.26 - (i % 2) * 0.02, -Math.cos(a) * 0.27]], 0.12, 0.03, 0.35); }
  }
  // swinging tails live in their own pivots (parts.tails: swung by the locomotion code); their lower halves ride tip pivots
  const tails = HP.tails;
  const tail = (x, y, z) => { const p = piv(x, y, z); tails.push(p); return p; };
  if (hs === 'pony') {
    const p = tail(0, covered ? 0.02 : 0.12, -0.3), o = p.position, W = (pts) => pts.map(([x, y, z]) => [x + o.x, y + o.y, z + o.z]);
    const main = W([[0, 0, 0], [0, 0.06, -0.12], [0, -0.15, -0.2], [0.02, -0.45, -0.16], [0.04, -0.72, -0.1]]);
    const tp = splitPivot(main, 0.45, p); HP.tips.push(tp);
    split(main, 0.1, 0.025, 0.8, 0.45, p, tp);
    split(W([[0, 0, 0], [0.05, 0.03, -0.1], [0.08, -0.2, -0.15], [0.09, -0.5, -0.07]]), 0.07, 0.018, 0.8, 0.5, p, tp);
    split(W([[0, 0, 0], [-0.05, 0.04, -0.1], [-0.08, -0.22, -0.16], [-0.05, -0.58, -0.11]]), 0.068, 0.018, 0.8, 0.48, p, tp);
    K.add(p, tieM, C.tor(0.055, 0.022, 5, 12), [0, 0, -0.02], [0.3, 0, 0]);
  }
  if (hs === 'twin') { // both tails share one swinging pivot (fewer bones); each lower half has its own tip pivot
    const p = tail(0, covered ? 0.02 : 0.14, -0.1);
    for (const s of [-1, 1]) {
      const o = (pts) => pts.map(([x, y, z]) => [x + s * 0.27 + p.position.x, y + p.position.y, z + p.position.z]);
      const main = o([[0, 0, 0], [s * 0.1, 0.02, -0.04], [s * 0.18, -0.2, -0.06], [s * 0.16, -0.5, -0.02], [s * 0.1, -0.8, 0.0]]);
      const tp = splitPivot(main, 0.42, p); HP.tips.push(tp);
      split(main, 0.1, 0.025, 0.75, 0.42, p, tp);
      split(o([[0, 0, 0], [s * 0.08, -0.02, -0.07], [s * 0.13, -0.3, -0.1], [s * 0.09, -0.62, -0.08]]), 0.07, 0.018, 0.75, 0.45, p, tp);
      split(o([[0, 0, 0], [s * 0.06, 0.0, 0.03], [s * 0.14, -0.26, 0.03], [s * 0.13, -0.56, 0.05]]), 0.06, 0.016, 0.75, 0.45, p, tp);
      K.add(p, tieM, C.sph(0.05, 10, 8), [s * 0.29, 0, 0]);
      for (const r of [-1, 1]) K.add(p, tieM, C.cone(0.06, 0.13, 4), [s * 0.29, 0.02, r * 0.07], [r * Math.PI / 2, 0, 0], [1, 1, 0.4]);
    }
  }
  if (hs === 'braid') {
    for (let i = -2; i <= 2; i++) { const a = i * 0.4; lock([[Math.sin(a) * 0.22, 0.18, -Math.cos(a) * 0.22], [Math.sin(a) * 0.32, -0.02, -Math.cos(a) * 0.3], [Math.sin(a) * 0.3, -0.24, -Math.cos(a) * 0.28]], 0.11, 0.05, 0.4); }
    const p = tail(0, -0.18, -0.28), tp = piv(0.0, -0.32, -0.07, p); HP.tips.push(tp);
    for (let i = 0; i < 7; i++) { const pos = [(i % 2 ? 0.025 : -0.025), -i * 0.085, -0.02 * i], par = i < 4 ? p : tp, q = par === p ? [0, 0, 0] : [0, -0.32, -0.07];
      K.add(par, hairM, C.sph(0.07 - i * 0.004, 10, 8), [pos[0] - q[0], pos[1] - q[1], pos[2] - q[2]], [0, 0, (i % 2 ? 0.5 : -0.5)], [1, 1.25, 0.85]); }
    K.add(tp, tieM, C.tor(0.04, 0.016, 5, 10), [0, -0.3, -0.06], [Math.PI / 2, 0, 0]);
    lock([[0, -0.32, -0.06], [0.015, -0.42, -0.07], [-0.01, -0.52, -0.06]].map(([x, y, z]) => [x, y - 0.5, z - 0.35]), 0.05, 0.012, 0.8, tp, 6);
  }
  // ahoge / crown detail per style
  if (!covered) {
    if (hs === 'long' || hs === 'twin' || hs === 'bob' || hs === 'braid') lock([[0.0, 0.3, 0.02], [0.02, 0.385, 0.0], [0.08, 0.435, 0.04], [0.13, 0.405, 0.095]], 0.025, 0.006, 0.8);
    else if (hs === 'messy') { lock([[0.02, 0.3, -0.02], [0.04, 0.38, -0.04], [0.1, 0.41, -0.02]], 0.03, 0.006, 0.8); lock([[-0.02, 0.3, -0.04], [-0.05, 0.37, -0.07], [-0.11, 0.38, -0.05]], 0.026, 0.006, 0.8); }
  }
  parts.tails = tails;
}
// Hair secondary motion (allocation-free). Springs on the bangs / side locks / back hair / tail tips, excited by speed, acceleration,
// turning and head motion. A movement system can take over by setting parts.hairExternal = true and posing parts.hairPivots itself.
const HAIR_CH = 6; // per channel: angle x, vel x, angle z, vel z, + 2 spare
function hairSway(group, parts, st, t, dt, v) {
  const HP = parts.hairPivots; if (!HP || parts.hairExternal) return;
  const list = HP.list || (HP.list = [[HP.bangs, 0], [HP.sideL, 1], [HP.sideR, 1], [HP.back, 2], ...HP.tips.map((p) => [p, 3])].filter((e) => e[0]));
  const S = HP.S || (HP.S = new Float32Array(list.length * HAIR_CH + 8)), o = list.length * HAIR_CH;
  const hr = parts.head.rotation, yaw = group.rotation.y + (parts.chest ? parts.chest.rotation.y : 0) + hr.y, pit = hr.x + (parts.body ? 0 : 0);
  if (dt <= 0 || dt > 0.2 || !S[o + 3]) { S[o] = yaw; S[o + 1] = pit; S[o + 3] = 1; if (dt <= 0) return; }
  let dy = yaw - S[o]; dy -= Math.round(dy / (Math.PI * 2)) * Math.PI * 2; S[o] = yaw;
  const yawV = Math.max(-12, Math.min(12, dy / dt)), pitV = Math.max(-12, Math.min(12, (pit - S[o + 1]) / dt)); S[o + 1] = pit;
  const cv = Math.min(1, v / 7), acc = Math.max(-14, Math.min(14, parts.acc || 0)), hit = st.hit || 0;
  // tail swing velocity (tips counter-lag their tail)
  let tailV = 0; if (HP.tails[0]) { const tr = HP.tails[0].rotation.x; tailV = Math.max(-10, Math.min(10, (tr - (S[o + 4] || tr)) / dt)); S[o + 4] = tr; }
  const n = Math.min(4, Math.max(1, Math.ceil(dt / 0.017))), h = dt / n;
  for (let i = 0; i < list.length; i++) {
    const [p, kind] = list[i], j = i * HAIR_CH;
    // kind: 0 bangs (stiff, tiny), 1 side locks, 2 back hair, 3 tail tips
    const k = kind === 0 ? 220 : kind === 1 ? 90 : kind === 2 ? 60 : 70, d = kind === 0 ? 18 : kind === 1 ? 9 : kind === 2 ? 7 : 7;
    const amp = kind === 0 ? 0.12 : kind === 1 ? 0.6 : 1;
    const side = kind === 1 ? (p === HP.sideL ? -1 : 1) : 0;
    const tx = amp * (cv * (kind === 3 ? 0.12 : 0.32) + acc * 0.012 + hit * 0.25) + Math.sin(t * 1.3 + i * 1.7) * 0.015 * amp;
    const tz = amp * (yawV * 0.035 + Math.sin(t * 1.1 + i * 2.3) * 0.02) + side * cv * 0.05;
    for (let s = 0; s < n; s++) {
      S[j + 1] += (k * (tx - S[j]) - d * S[j + 1] - amp * pitV * 6 - (kind === 3 ? tailV * 5 : 0)) * h; S[j] += S[j + 1] * h;
      S[j + 3] += (k * (tz - S[j + 2]) - d * S[j + 3]) * h; S[j + 2] += S[j + 3] * h;
    }
    const lx = kind === 2 ? [-0.05, 0.6] : kind === 1 ? [-0.25, 0.4] : kind === 0 ? [-0.06, 0.08] : [-0.35, 0.4];
    S[j] = Math.max(lx[0], Math.min(lx[1], S[j])); S[j + 2] = Math.max(-0.4, Math.min(0.4, S[j + 2]));
    p.rotation.x = S[j]; p.rotation.z = kind === 1 ? Math.max(side < 0 ? -0.08 : -0.3, Math.min(side < 0 ? 0.3 : 0.08, S[j + 2])) : S[j + 2];
  }
}

// ---------- NPC roles (derived from look fields so each townsperson reads differently) ----------
function npcRole(look) {
  if (look.role) return look.role;
  const hue = new THREE.Color(look.top ?? 0x777777).getHSL({ h: 0, s: 0, l: 0 });
  const light = lum(look.hair ?? 0) > 0.7;
  if (look.armor || look.shoulders) return look.beard ? 'quartermaster' : 'guard';
  if (look.apron) return 'smith';
  if (look.beard && light) return 'elder';
  if (look.hat) return hue.h > 0.05 && hue.h < 0.16 && hue.s > 0.3 ? 'farmer' : 'traveler';
  if (look.hood) return hue.l > 0.6 ? 'seer' : 'ranger';
  if (!look.robe) return 'keeper';
  if (hue.l > 0.85) return 'healer';
  if (look.trim != null) return 'jeweler';
  return 'villager';
}

// ---------- GEAR HELPERS (round 5: per-slot material progression) ----------
// Overlapping scale armour (archer tier 2)
function scaleTex(base, trim) {
  return paint(`scale${base}${trim}`, 128, 128, (x, w, h) => {
    x.fillStyle = css(base, 0.5); x.fillRect(0, 0, w, h);
    for (let row = 0; row < 9; row++) for (let i = -1; i < 9; i++) {
      const cx = i * 16 + (row % 2) * 8, cy = row * 14;
      const g = x.createLinearGradient(0, cy, 0, cy + 16); g.addColorStop(0, css(base, 1.25)); g.addColorStop(1, css(base, 0.75));
      x.fillStyle = g; x.beginPath(); x.moveTo(cx - 8, cy); x.quadraticCurveTo(cx - 8, cy + 14, cx, cy + 17); x.quadraticCurveTo(cx + 8, cy + 14, cx + 8, cy); x.closePath(); x.fill();
      x.strokeStyle = css(trim ?? base, 0.55); x.lineWidth = 1; x.stroke();
    }
  }, (t) => { t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); });
}
// Quilted padded cloth (caster tier 1)
function quiltTex(base, trim) {
  return paint(`quilt${base}${trim}`, 128, 128, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(base, 1.08)); g.addColorStop(1, css(base, 0.85)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    for (let yy = 0; yy < 8; yy++) for (let xx = 0; xx < 8; xx++) { const cx = xx * 16 + 8, cy = yy * 16 + 8; const rg = x.createRadialGradient(cx - 2, cy - 2, 1, cx, cy, 10); rg.addColorStop(0, 'rgba(255,255,255,.18)'); rg.addColorStop(1, 'rgba(0,0,0,.12)'); x.fillStyle = rg; x.fillRect(cx - 8, cy - 8, 16, 16); }
    x.strokeStyle = css(trim, 0.8); x.lineWidth = 1.2; x.setLineDash([3, 3]);
    for (let i = -8; i < 16; i++) { x.beginPath(); x.moveTo(i * 16, 0); x.lineTo(i * 16 + h, h); x.stroke(); x.beginPath(); x.moveTo(i * 16 + h, 0); x.lineTo(i * 16, h); x.stroke(); }
    x.setLineDash([]);
  }, (t) => { t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); });
}
// Sculpted torso: lathe flattened front/back with chest (pecs or bust) and shoulder-blade shaping
function torsoGeo(prof, fem, segs = 28) {
  return cached(`T${prof.join(';')}${fem}${segs}`, () => {
    const g = lathe(prof, segs).clone(), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i); let z = p.getZ(i);
      if (z > 0) { z *= 0.9; z += fem ? 0.055 * Math.exp(-(((y - 1.33) / 0.08) ** 2) - (((Math.abs(x) - 0.11) / 0.085) ** 2)) : 0.03 * Math.exp(-(((y - 1.37) / 0.1) ** 2)) * Math.max(0, 1 - Math.abs(x) / 0.3); }
      else { z *= 0.8; z -= 0.016 * Math.exp(-(((y - 1.45) / 0.1) ** 2)) * Math.max(0, 1 - Math.abs(Math.abs(x) - 0.12) / 0.12); }
      p.setZ(i, z);
    }
    g.computeVertexNormals();
    const n = prof.length, N = g.attributes.normal;
    for (let j = 0; j < n; j++) { const a = j, b = segs * n + j; _v.set(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize(); N.setXYZ(a, _v.x, _v.y, _v.z); N.setXYZ(b, _v.x, _v.y, _v.z); }
    return g;
  });
}
// curved panel wrapping around the body axis: a slice of a cone between two radii/heights (tassets, tabards, skirt flaps, aprons)
const panel = (r0, y0, r1, y1, phiC, phiW, segs = 8) => lathe([[r0, y0], [(r0 + r1) / 2 + 0.004, (y0 + y1) / 2], [r1, y1]], segs, phiC - phiW / 2, phiW);
// bevelled rounded-rectangle plate (buckles, badges) instead of a box
const plaque = (w, h, d = 0.02) => shapeGeo(`plq${w},${h}`, (q) => { const r = Math.min(w, h) * 0.3, X = w / 2, Y = h / 2; q.moveTo(-X + r, -Y); q.lineTo(X - r, -Y); q.quadraticCurveTo(X, -Y, X, -Y + r); q.lineTo(X, Y - r); q.quadraticCurveTo(X, Y, X - r, Y); q.lineTo(-X + r, Y); q.quadraticCurveTo(-X, Y, -X, Y - r); q.lineTo(-X, -Y + r); q.quadraticCurveTo(-X, -Y, -X + r, -Y); }, d, d * 0.35, 4);
// per-slot gear grade. m: base|hide|studded|mail|plate|set ; lv richness 0..6
function gearGrade(look, k, legacyTier, npcLike) {
  const g = look.gear;
  if (g) {
    const e = g[k]; if (!e) return { m: 'base', lv: -1, set: -1, green: false, t: -1 };
    if (e.raid === 'wyrmforged') return { m: 'set', raid: 'wyrm', lv: 7, set: 2, green: true, t: Math.max(4, e.tier ?? 5), T: e.tier ?? 5 };
    const pv = e.pvp ?? (typeof e.set === 'string' && /^pvp[1-4]$/.test(e.set) ? +e.set[3] : 0);
    if (pv) return { m: 'set', pvp: pv, lv: 2 + pv, set: pv - 2, green: true, t: e.tier ?? pv };
    if (e.set != null && e.set >= 0) return { m: 'set', lv: 4 + e.set, set: e.set, green: true, t: e.tier ?? 4 };
    const t = Math.max(0, Math.min(4, e.tier | 0));
    return { m: ['hide', 'studded', 'mail', 'plate', 'plate'].at(Math.min(t, 4)), lv: t, set: -1, green: e.rarity === 'green' || e.rarity === 'blue', t, T: Math.max(0, Math.min(8, e.tier | 0)) };
  }
  if (npcLike) return { m: 'base', lv: -1, set: -1, green: false, t: -1, legacy: true };
  return legacyTier >= 1 ? { m: 'set', lv: 3 + legacyTier, set: legacyTier - 1, green: true, t: 4 } : { m: 'studded', lv: 1, set: -1, green: true, t: 1 };
}

// ---------- BLUE SET THEMES (round 6): each set has its own textures, palette and silhouette pieces ----------
// Painted theme textures. Each returns the colour map; themeEmi() returns a matching emissive map (or null).
const THEME_TEX = {
  bark(x, w, h, b) { // Ironbark: grooved bark plates with moss along the upper edge
    x.fillStyle = css(b, 0.9); x.fillRect(0, 0, w, h); const r = rng(11);
    for (let i = 0; i < 46; i++) { const cx = r() * w, wd = 3 + r() * 6; x.strokeStyle = r() < 0.5 ? css(b, 0.5) : css(b, 1.3); x.lineWidth = wd * 0.5; x.beginPath(); x.moveTo(cx, 0); for (let y = 0; y <= h; y += 16) x.lineTo(cx + Math.sin(y * 0.05 + i) * 5, y); x.stroke(); }
    for (let i = 0; i < 6; i++) { const cx = r() * w, cy = 40 + r() * (h - 80); x.fillStyle = css(b, 0.45); x.beginPath(); x.ellipse(cx, cy, 8, 12, 0, 0, 7); x.fill(); x.strokeStyle = css(b, 1.25); x.lineWidth = 2; x.beginPath(); x.ellipse(cx, cy, 12, 17, 0, 0, 7); x.stroke(); }
    for (let i = 0; i < 70; i++) { const cx = r() * w, cy = r() * 34 + (i > 55 ? r() * h : 0); x.fillStyle = `rgba(${90 + r() * 40 | 0},${150 + r() * 50 | 0},${50 + r() * 20 | 0},0.85)`; x.beginPath(); x.arc(cx, cy, 3 + r() * 6, 0, 7); x.fill(); }
    x.fillStyle = '#b08040'; x.fillRect(0, h - 10, w, 10); x.fillStyle = '#6a4a22'; x.fillRect(0, h - 12, w, 2);
  },
  molten(x, w, h, b) { // Cinderguard: blackened forge plate with riveted seams
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(b, 0.75)); g.addColorStop(0.35, css(b, 1.2)); g.addColorStop(1, css(b, 0.5)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(0,0,0,0.35)'; for (let y = 0; y < h; y += 64) x.fillRect(0, y, w, 4);
    x.fillStyle = '#2a2226'; for (let y = 32; y < h; y += 64) for (let i = 0; i < 12; i++) { x.beginPath(); x.arc(i * 21 + 10, y, 3.5, 0, 7); x.fill(); }
    THEME_EMI.molten(x, w, h, true);
  },
  ice(x, w, h, b) { // Frostbound: faceted glacier plate
    x.fillStyle = css(b); x.fillRect(0, 0, w, h); const r = rng(7);
    for (let i = 0; i < 60; i++) { const cx = r() * w, cy = r() * h, s = 14 + r() * 26; x.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(30,70,120,0.18)'; x.beginPath(); x.moveTo(cx, cy - s); x.lineTo(cx + s * 0.6, cy); x.lineTo(cx, cy + s * 0.5); x.lineTo(cx - s * 0.5, cy); x.fill(); }
    x.strokeStyle = 'rgba(255,255,255,0.75)'; x.lineWidth = 1.5; for (let i = 0; i < 18; i++) { const cx = r() * w, cy = r() * h; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + 10 + r() * 20, cy - 20 - r() * 20); x.stroke(); }
    x.fillStyle = '#e8f4ff'; x.fillRect(0, 0, w, 12); x.fillRect(0, h - 12, w, 12); x.fillStyle = '#6aa8d8'; x.fillRect(0, 12, w, 2); x.fillRect(0, h - 14, w, 2);
  },
  dawn(x, w, h, b) { // Vigil of Dawn: white vestments, golden sunrays radiating from the front seam
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#fffdf4'); g.addColorStop(1, css(mix(b, 0xffffff, 0.45))); x.fillStyle = g; x.fillRect(0, 0, w, h);
    folds(x, w, h, 12, 3, 0.07);
    for (const cx of [0, w]) for (let i = 0; i < 9; i++) { const a = -Math.PI / 2 + (i - 4) * 0.2; x.fillStyle = 'rgba(230,180,60,0.35)'; x.beginPath(); x.moveTo(cx, h * 0.2); x.lineTo(cx + Math.cos(a - 0.05) * h, h * 0.2 - Math.sin(a - 0.05) * h * -1); x.lineTo(cx + Math.cos(a + 0.05) * h, h * 0.2 - Math.sin(a + 0.05) * h * -1); x.fill(); }
    band(x, w, h * 0.86, h * 0.14, 0xe8b830, 0xffffff, 3, 0xffd040);
    x.fillStyle = '#e8b830'; x.fillRect(0, 0, 5, h * 0.86); x.fillRect(w - 5, 0, 5, h * 0.86);
  },
  emberlight(x, w, h, b) { // Emberlight: ember-orange robes, lantern motifs, flame hem
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(b, 1.15)); g.addColorStop(1, css(b, 0.75)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    folds(x, w, h, 12, 9, 0.1);
    for (let i = 0; i < 6; i++) { const cx = i * w / 6 + w / 12, cy = h * 0.45; x.fillStyle = '#5a2a10'; x.fillRect(cx - 6, cy - 12, 12, 24); x.fillStyle = '#ffe08a'; x.fillRect(cx - 4, cy - 8, 8, 16); x.fillStyle = '#5a2a10'; x.beginPath(); x.moveTo(cx - 8, cy - 12); x.lineTo(cx, cy - 20); x.lineTo(cx + 8, cy - 12); x.fill(); }
    THEME_EMI.emberlight(x, w, h, true);
  },
  aurora(x, w, h, b) { // Aurora Covenant: northern-light curtains over deep night blue
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#2a2a6a'); g.addColorStop(0.5, css(mix(b, 0x3a8ad8, 0.5))); g.addColorStop(1, '#e8f8ff'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    THEME_EMI.aurora(x, w, h, true);
    const r = rng(5); x.fillStyle = '#fff'; for (let i = 0; i < 40; i++) { x.beginPath(); x.arc(r() * w, r() * h * 0.5, 0.8 + r() * 1.4, 0, 7); x.fill(); }
    x.fillStyle = '#d8e8f8'; x.fillRect(0, h - 16, w, 16); x.fillStyle = '#8ad8ff'; x.fillRect(0, h - 18, w, 3);
  },
  wind(x, w, h, b) { // Windrunner: light leather patterned with feathers and wind swirls
    x.fillStyle = css(b, 1.05); x.fillRect(0, 0, w, h); const r = rng(3);
    for (let i = 0; i < 14; i++) { const cx = r() * w, cy = r() * h, a = -0.6 + r() * 0.4; x.save(); x.translate(cx, cy); x.rotate(a); x.fillStyle = 'rgba(255,255,240,0.45)'; x.beginPath(); x.ellipse(0, 0, 7, 22, 0, 0, 7); x.fill(); x.strokeStyle = 'rgba(90,110,60,0.6)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(0, -22); x.lineTo(0, 26); x.stroke(); x.restore(); }
    x.strokeStyle = 'rgba(255,255,255,0.5)'; x.lineWidth = 2.5; for (let i = 0; i < 5; i++) { const cy = 30 + i * 48; x.beginPath(); x.moveTo(0, cy); x.bezierCurveTo(w * 0.3, cy - 20, w * 0.5, cy + 20, w * 0.7, cy); x.arc(w * 0.7 + 8, cy, 8, Math.PI, Math.PI * 2.6); x.stroke(); }
    x.strokeStyle = css(b, 1.6); x.setLineDash([6, 5]); x.lineWidth = 2; for (const y of [12, h - 12]) { x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke(); } x.setLineDash([]);
  },
  ash(x, w, h, b) { // Ashstalker: soot-blackened leather, bone stitching, smouldering flecks
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(mix(b, 0x4a4040, 0.6), 1.1)); g.addColorStop(1, '#1a1414'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const r = rng(13); for (let i = 0; i < 300; i++) { x.fillStyle = `rgba(0,0,0,${r() * 0.18})`; x.fillRect(r() * w, r() * h, 4 + r() * 16, 2 + r() * 5); }
    x.strokeStyle = '#e8dcc0'; x.lineWidth = 2.5; for (const y of [18, h / 2, h - 18]) for (let xx = 4; xx < w; xx += 14) { x.beginPath(); x.moveTo(xx, y - 4); x.lineTo(xx + 7, y + 4); x.moveTo(xx + 7, y - 4); x.lineTo(xx, y + 4); x.stroke(); }
    THEME_EMI.ash(x, w, h, true);
  },
  frostfang(x, w, h, b) { // Frostfang: white fur with frosted blue tips and a fang-tooth trim
    x.fillStyle = css(mix(b, 0xffffff, 0.5)); x.fillRect(0, 0, w, h); const r = rng(17);
    for (let i = 0; i < 420; i++) { const px = r() * w, py = r() * h; x.strokeStyle = r() < 0.5 ? 'rgba(180,200,220,0.55)' : 'rgba(255,255,255,0.8)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + 3, py + 5, px + (r() - 0.5) * 5, py + 11); x.stroke(); }
    const g = x.createLinearGradient(0, h * 0.7, 0, h); g.addColorStop(0, 'rgba(120,190,255,0)'); g.addColorStop(1, 'rgba(120,190,255,0.55)'); x.fillStyle = g; x.fillRect(0, h * 0.7, w, h * 0.3);
    x.fillStyle = '#3a4a5a'; x.fillRect(0, h - 22, w, 22); x.fillStyle = '#f4efe0'; for (let i = 0; i < 16; i++) { x.beginPath(); x.moveTo(i * 16, h - 22); x.lineTo(i * 16 + 8, h - 6); x.lineTo(i * 16 + 16, h - 22); x.fill(); }
  },
  spark(x, w, h, b) { // Mantle of Sparks: storm-indigo cloth with lightning embroidery
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(b, 0.9)); g.addColorStop(1, css(b, 0.45)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    folds(x, w, h, 12, 21, 0.1);
    band(x, w, h * 0.88, h * 0.12, 0xf2c040, b, 2);
    THEME_EMI.spark(x, w, h, true);
  },
  pyre(x, w, h, b) { // Pyreweaver: crimson regalia, fire runes, flame hem
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(b, 1.05)); g.addColorStop(1, css(b, 0.55)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    folds(x, w, h, 12, 23, 0.1);
    x.strokeStyle = '#e8a83a'; x.lineWidth = 2.5; for (let i = 0; i < 5; i++) { const cx = i * w / 5 + w / 10, cy = h * 0.36; x.beginPath(); x.arc(cx, cy, 13, 0, 7); x.moveTo(cx, cy - 13); x.lineTo(cx - 7, cy + 7); x.lineTo(cx + 9, cy - 2); x.lineTo(cx - 9, cy - 2); x.lineTo(cx + 7, cy + 7); x.closePath(); x.stroke(); }
    THEME_EMI.pyre(x, w, h, true);
  },
  glacial(x, w, h, b) { // Glacial Archon: pale ice-blue cloth with a crystal-shard lattice
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#f4fbff'); g.addColorStop(1, css(b, 0.9)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    folds(x, w, h, 10, 29, 0.07);
    for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) { const cx = i * w / 6 + (row % 2) * w / 12, cy = h * (0.55 + row * 0.12); x.fillStyle = row % 2 ? 'rgba(120,200,255,0.55)' : 'rgba(200,240,255,0.8)'; x.beginPath(); x.moveTo(cx, cy - 16); x.lineTo(cx + 6, cy); x.lineTo(cx, cy + 10); x.lineTo(cx - 6, cy); x.fill(); x.strokeStyle = '#5a9ad8'; x.lineWidth = 1; x.stroke(); }
    band(x, w, h * 0.9, h * 0.1, 0xc8d8e8, 0xffffff, 3, 0x8ae8ff);
  },
};
// Emissive (glow) layers. When `onColor` is true they are also painted into the colour map.
const THEME_EMI = {
  molten(x, w, h, onColor) { const r = rng(31); x.save(); x.shadowColor = '#ff7a1a'; x.shadowBlur = onColor ? 6 : 10; x.strokeStyle = onColor ? '#ffb04a' : '#ff8a2a'; x.lineWidth = 2.5;
    for (let i = 0; i < 16; i++) { let px = r() * w, py = r() * h; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 6; k++) { px += (r() - 0.5) * 30; py += 6 + r() * 16; x.lineTo(px, py); } x.stroke(); } x.restore(); },
  emberlight(x, w, h, onColor) { x.save(); x.shadowColor = '#ff9a2a'; x.shadowBlur = 8; for (let i = 0; i < 16; i++) { const cx = i * w / 16 + w / 32, fh = h * (0.12 + (i % 3) * 0.04); x.fillStyle = onColor ? '#c8301a' : '#ff6a1a'; x.beginPath(); x.moveTo(cx - 9, h); x.quadraticCurveTo(cx - 8, h - fh * 0.6, cx, h - fh); x.quadraticCurveTo(cx + 8, h - fh * 0.6, cx + 9, h); x.fill(); x.fillStyle = '#ffd060'; x.beginPath(); x.moveTo(cx - 4, h); x.quadraticCurveTo(cx - 3, h - fh * 0.35, cx, h - fh * 0.55); x.quadraticCurveTo(cx + 3, h - fh * 0.35, cx + 4, h); x.fill(); }
    if (!onColor) for (let i = 0; i < 6; i++) { x.fillStyle = '#ffc060'; x.fillRect(i * w / 6 + w / 12 - 4, h * 0.45 - 8, 8, 16); } x.restore(); },
  aurora(x, w, h, onColor) { const cols = ['rgba(80,255,180,', 'rgba(120,200,255,', 'rgba(200,120,255,']; for (let i = 0; i < 9; i++) { const cx = i * w / 9; x.fillStyle = cols[i % 3] + (onColor ? 0.35 : 0.5) + ')'; x.beginPath(); x.moveTo(cx, h * 0.1); x.bezierCurveTo(cx + 30, h * 0.3, cx - 20, h * 0.5, cx + 14, h * 0.75); x.lineTo(cx + 30, h * 0.75); x.bezierCurveTo(cx + 4, h * 0.5, cx + 50, h * 0.3, cx + 22, h * 0.1); x.fill(); } },
  ash(x, w, h) { const r = rng(41); x.fillStyle = '#ff6a2a'; for (let i = 0; i < 26; i++) { x.beginPath(); x.arc(r() * w, h * 0.6 + r() * h * 0.4, 1 + r() * 1.6, 0, 7); x.fill(); } },
  spark(x, w, h, onColor) { const r = rng(43); x.save(); x.shadowColor = '#fff07a'; x.shadowBlur = 8; x.strokeStyle = onColor ? '#ffe86a' : '#fff4a0'; x.lineWidth = 3;
    for (let i = 0; i < 7; i++) { let px = i * w / 7 + 10, py = 10 + r() * 40; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 6; k++) { px += (k % 2 ? -1 : 1) * (8 + r() * 10); py += 14 + r() * 14; x.lineTo(px, py); } x.stroke(); } x.restore(); },
  pyre(x, w, h, onColor) { x.save(); x.shadowColor = '#ff7a1a'; x.shadowBlur = 8; for (let i = 0; i < 12; i++) { const cx = i * w / 12 + w / 24, fh = h * (0.16 + (i % 2) * 0.08); x.fillStyle = onColor ? '#e8501a' : '#ff6a1a'; x.beginPath(); x.moveTo(cx - 12, h); x.quadraticCurveTo(cx - 14, h - fh * 0.5, cx + 2, h - fh); x.quadraticCurveTo(cx + 4, h - fh * 0.5, cx + 12, h); x.fill(); x.fillStyle = '#ffd060'; x.beginPath(); x.moveTo(cx - 5, h); x.quadraticCurveTo(cx - 5, h - fh * 0.3, cx + 1, h - fh * 0.5); x.quadraticCurveTo(cx + 3, h - fh * 0.3, cx + 5, h); x.fill(); }
    if (!onColor) { x.strokeStyle = '#ffa040'; x.lineWidth = 2.5; for (let i = 0; i < 5; i++) { x.beginPath(); x.arc(i * w / 5 + w / 10, h * 0.36, 13, 0, 7); x.stroke(); } } x.restore(); },
  ice(x, w, h) { const r = rng(7); x.strokeStyle = '#4a9ad8'; x.lineWidth = 1.5; for (let i = 0; i < 18; i++) { const cx = r() * w, cy = r() * h; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + 10 + r() * 20, cy - 20 - r() * 20); x.stroke(); } },
};
function themeTex(name, base) { return paint(`th_${name}${base}`, 256, 256, (x, w, h) => THEME_TEX[name](x, w, h, base)); }
function themeEmi(name) { return THEME_EMI[name] ? paint(`the_${name}`, 256, 256, (x, w, h) => { x.fillStyle = '#000'; x.fillRect(0, 0, w, h); THEME_EMI[name](x, w, h, false); }) : null; }
// Theme table: kind (plate=glossy metal / cloth / leather), palette (accent, glow, soft), cape colour + texture
const SET_THEMES = {
  fighter: [
    { name: 'bark', kind: 'plate', acc: 0x6a4a22, accMetal: false, glow: 0x7ae04a, soft: 0x5a8a2a, cape: 0x3a5a2a, capeTrim: 0x8ab04a },
    { name: 'molten', kind: 'plate', acc: 0x2a2226, accMetal: true, glow: 0xff6a1a, soft: 0x2a1e1e, cape: 0x2a1614, capeTrim: 0xff6a1a },
    { name: 'ice', kind: 'plate', acc: 0xe0eaf4, accMetal: true, glow: 0x8ae8ff, soft: 0xf2f6fa, cape: 0x24406a, capeTrim: 0xbfe8ff },
  ],
  cleric: [
    { name: 'dawn', kind: 'cloth', acc: 0xffd25a, accMetal: true, glow: 0xfff0a0, soft: 0xffffff, cape: 0xfff6e0, capeTrim: 0xe8b830 },
    { name: 'emberlight', kind: 'cloth', acc: 0xc8903a, accMetal: true, glow: 0xff9a2a, soft: 0x7a2410, cape: 0x7a2410, capeTrim: 0xffa040 },
    { name: 'aurora', kind: 'cloth', acc: 0xe4f2ff, accMetal: true, glow: 0x7affd0, soft: 0x2a2a6a, cape: 0x2a2a6a, capeTrim: 0x8affd8 },
  ],
  archer: [
    { name: 'wind', kind: 'leather', acc: 0xf4ecd0, accMetal: false, glow: 0x8affc0, soft: 0xf8fff0, ribbon: 0x8ae0b0 },
    { name: 'ash', kind: 'leather', acc: 0xe8dcc0, accMetal: false, glow: 0xff5a2a, soft: 0x3a3232, ribbon: 0x3a3232 },
    { name: 'frostfang', kind: 'leather', acc: 0xf4efe0, accMetal: false, glow: 0x8ae8ff, soft: 0xf4f8fc, ribbon: 0x6aa8d8 },
  ],
  mage: [
    { name: 'spark', kind: 'cloth', acc: 0xf2c040, accMetal: true, glow: 0xfff07a, soft: 0x2a2a6a, cape: 0x1a1a4a, capeTrim: 0xf2c040 },
    { name: 'pyre', kind: 'cloth', acc: 0xd08a2a, accMetal: true, glow: 0xff7a1a, soft: 0x3a0a0a, cape: 0x3a0a0a, capeTrim: 0xff7a1a },
    { name: 'glacial', kind: 'cloth', acc: 0xd8e8f4, accMetal: true, glow: 0xa8f0ff, soft: 0xffffff, cape: 0x8ab8e0, capeTrim: 0xffffff },
  ],
};
// ---- expansion sets (set tiers 3..5) and the Vyrnax raid armour (Wyrmforged): painted per family, tinted by the set colour ----
const FAM_PAINT = {
  wyrm(x, w, h, b, o, kind) { // obsidian dragon scales (plate / leather) or crimson scale-embroidered vestments (cloth)
    const cloth = kind === 'cloth', g = x.createLinearGradient(0, 0, 0, h);
    if (cloth) { g.addColorStop(0, '#8a2024'); g.addColorStop(0.6, '#5a1216'); g.addColorStop(1, '#2a080a'); } else { g.addColorStop(0, '#4a2a2c'); g.addColorStop(0.4, '#2e1a1e'); g.addColorStop(1, '#140c10'); }
    x.fillStyle = g; x.fillRect(0, 0, w, h); if (cloth) folds(x, w, h, 12, 31, 0.1);
    for (let row = 0; row < 11; row++) for (let i = -1; i < 12; i++) {
      const cx = i * 24 + (row % 2) * 12, cy = row * 21 + 20; x.beginPath(); x.moveTo(cx - 12, cy - 6); x.quadraticCurveTo(cx - 12, cy + 12, cx, cy + 16); x.quadraticCurveTo(cx + 12, cy + 12, cx + 12, cy - 6); x.closePath();
      if (cloth) { x.strokeStyle = 'rgba(232,176,64,0.45)'; x.lineWidth = 1.2; x.stroke(); }
      else { const sg = x.createLinearGradient(0, cy - 6, 0, cy + 16); sg.addColorStop(0, kind === 'leather' ? '#6a3428' : '#5e3034'); sg.addColorStop(1, '#1e1014'); x.fillStyle = sg; x.fill(); x.strokeStyle = 'rgba(255,150,80,0.28)'; x.lineWidth = 1.3; x.stroke(); }
    }
    band(x, w, 0, 16, 0xd8a040, 0x2a1416, 3, 0xff6a1a); band(x, w, h - 20, 20, 0xd8a040, 0x2a1416, 3, 0xff6a1a);
    FAM_EMI.wyrm(x, w, h, true, o, kind);
  },
  tide(x, w, h, b, o, kind) { // sea-steel / sea-silk: rolling wave crests, barnacle studs, brass bands
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(b, kind === 'plate' ? 1.35 : 1.25)); g.addColorStop(0.45, css(b, 1.0)); g.addColorStop(1, css(b, 0.5)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    if (kind !== 'plate') folds(x, w, h, 12, 37, 0.09);
    for (let row = 0; row < 5; row++) { const y = 40 + row * 44; x.strokeStyle = `rgba(230,255,250,${0.4 - row * 0.05})`; x.lineWidth = 2.5; x.beginPath(); for (let i = 0; i <= 8; i++) { const cx = i * 32; x.moveTo(cx, y); x.bezierCurveTo(cx + 8, y - 14, cx + 22, y - 12, cx + 20, y - 2); x.arc(cx + 16, y - 2, 4, 0, Math.PI, true); } x.stroke(); }
    const r = rng(41); for (let i = 0; i < 30; i++) { const px = r() * w, py = h * 0.55 + r() * h * 0.35; x.fillStyle = 'rgba(240,236,220,0.6)'; x.beginPath(); x.arc(px, py, 1.5 + r() * 2.5, 0, 7); x.fill(); x.fillStyle = 'rgba(0,0,0,0.3)'; x.beginPath(); x.arc(px + 0.6, py + 0.6, 0.9, 0, 7); x.fill(); }
    band(x, w, 0, 14, o.acc, b, 2, o.glow); band(x, w, h - 18, 18, o.acc, b, 3, o.glow);
  },
  glass(x, w, h, b, o, kind) { // glassforged / starwoven: faceted crystal panes with gilt leading, tiny stars
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(mix(b, 0xffffff, 0.35), 1.05)); g.addColorStop(1, css(b, 0.7)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    if (kind !== 'plate') folds(x, w, h, 10, 43, 0.07);
    const r = rng(19); for (let i = 0; i < 34; i++) { const cx = r() * w, cy = 16 + r() * (h - 40), s2 = 14 + r() * 20; x.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.26)' : rgba(b, 0.35, 0.55); x.beginPath(); x.moveTo(cx, cy - s2); x.lineTo(cx + s2 * 0.7, cy); x.lineTo(cx, cy + s2 * 0.6); x.lineTo(cx - s2 * 0.6, cy - s2 * 0.1); x.closePath(); x.fill(); x.strokeStyle = rgba(o.acc, 0.6); x.lineWidth = 1.2; x.stroke(); }
    x.fillStyle = '#fff'; for (let i = 0; i < 26; i++) { const px = r() * w, py = r() * h * 0.85, k = 1.5 + r() * 2.5; x.fillRect(px - k, py - 0.5, k * 2, 1); x.fillRect(px - 0.5, py - k, 1, k * 2); }
    band(x, w, 0, 14, o.acc, b, 3, o.glow); band(x, w, h - 18, 18, o.acc, b, 3, o.glow);
  },
  cinder(x, w, h, b, o, kind) { // ashcrown / last ember / riftstep / voidflame: soot-black over the set colour, glowing fissures
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(b, 0.95)); g.addColorStop(0.5, css(b, 0.5)); g.addColorStop(1, '#100a0c'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    if (kind !== 'plate') folds(x, w, h, 12, 47, 0.12);
    const r = rng(53); for (let i = 0; i < 240; i++) { x.fillStyle = `rgba(0,0,0,${r() * 0.16})`; x.fillRect(r() * w, r() * h, 4 + r() * 14, 2 + r() * 4); }
    FAM_EMI.cinder(x, w, h, true, o, kind);
    band(x, w, 0, 14, o.acc, 0x100a0c, 2, o.glow); band(x, w, h - 18, 18, o.acc, 0x100a0c, 3, o.glow);
  },
};
const FAM_EMI = {
  wyrm(x, w, h, onColor, o, kind) { const r = rng(61); x.save(); x.shadowColor = '#ff7a1a'; x.shadowBlur = onColor ? 4 : 9; x.strokeStyle = onColor ? '#ff9a3a' : '#ff7a2a'; x.lineWidth = kind === 'cloth' ? 2 : 1.6;
    for (let i = 0; i < 22; i++) { const row = (r() * 10) | 0, cx = ((r() * 11) | 0) * 24 + (row % 2) * 12, cy = row * 21 + 20; x.beginPath(); x.moveTo(cx - 11, cy - 4); x.quadraticCurveTo(cx - 11, cy + 11, cx, cy + 15); x.stroke(); }
    if (kind === 'cloth') for (let i = 0; i < 14; i++) { const cx = i * w / 14 + w / 28, fh = h * (0.08 + (i % 3) * 0.03); x.fillStyle = onColor ? '#e8501a' : '#ff6a1a'; x.beginPath(); x.moveTo(cx - 8, h - 20); x.quadraticCurveTo(cx - 7, h - 20 - fh * 0.6, cx, h - 20 - fh); x.quadraticCurveTo(cx + 7, h - 20 - fh * 0.6, cx + 8, h - 20); x.fill(); }
    x.restore(); },
  tide(x, w, h, onColor, o) { if (onColor) return; x.save(); x.shadowColor = css(o.glow); x.shadowBlur = 6; x.strokeStyle = css(o.glow); x.lineWidth = 1.5; for (let row = 0; row < 5; row += 2) { const y = 40 + row * 44; x.beginPath(); for (let i = 0; i <= 8; i++) { const cx = i * 32; x.moveTo(cx, y); x.bezierCurveTo(cx + 8, y - 14, cx + 22, y - 12, cx + 20, y - 2); } x.stroke(); } x.restore(); },
  glass(x, w, h, onColor, o) { if (onColor) return; const r = rng(19 + 99); x.fillStyle = css(o.glow); for (let i = 0; i < 20; i++) { const px = r() * w, py = r() * h * 0.85; x.beginPath(); x.arc(px, py, 1.6, 0, 7); x.fill(); } },
  cinder(x, w, h, onColor, o) { const r = rng(71); x.save(); x.shadowColor = css(o.glow); x.shadowBlur = onColor ? 5 : 10; x.strokeStyle = onColor ? css(mix(o.glow, 0xffffff, 0.25)) : css(o.glow); x.lineWidth = 2.2;
    for (let i = 0; i < 14; i++) { let px = r() * w, py = h * 0.3 + r() * h * 0.5; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 5; k++) { px += (r() - 0.5) * 26; py += 8 + r() * 14; x.lineTo(px, py); } x.stroke(); } x.restore(); },
};
const famTheme = (fam, key, kind, o) => { const name = `${fam}_${key}`; THEME_TEX[name] = (x, w, h, b) => FAM_PAINT[fam](x, w, h, b, o, kind); THEME_EMI[name] = (x, w, h, on) => FAM_EMI[fam](x, w, h, on, o, kind); return { name, fam, kind, ...o }; };
SET_THEMES.fighter.push(
  famTheme('tide', 'f', 'plate', { acc: 0xc8a050, accMetal: true, glow: 0x5af0e0, soft: 0x1a4a5a, cape: 0x123a48, capeTrim: 0x5af0e0 }),
  famTheme('glass', 'f', 'plate', { acc: 0xf0e0a0, accMetal: true, glow: 0xb8f4ff, soft: 0xe8f8ff, cape: 0x2a4a7a, capeTrim: 0xb8f4ff }),
  famTheme('cinder', 'f', 'plate', { acc: 0x3a2e30, accMetal: true, glow: 0xff6a1a, soft: 0x2a1a14, cape: 0x3a140c, capeTrim: 0xff8a3a }));
SET_THEMES.cleric.push(
  famTheme('tide', 'c', 'cloth', { acc: 0xd8b060, accMetal: true, glow: 0x7af0e0, soft: 0xe8fff8, cape: 0x2a6a7a, capeTrim: 0xd8b060 }),
  famTheme('glass', 'c', 'cloth', { acc: 0xffd86a, accMetal: true, glow: 0xfff4b0, soft: 0xfff8e0, cape: 0x3a3a7a, capeTrim: 0xffd86a }),
  famTheme('cinder', 'c', 'cloth', { acc: 0xd89a3a, accMetal: true, glow: 0xffa040, soft: 0x5a1a0a, cape: 0x5a1a0a, capeTrim: 0xffa040 }));
SET_THEMES.archer.push(
  famTheme('tide', 'a', 'leather', { acc: 0xc8a050, accMetal: true, glow: 0x7af0e0, soft: 0x2a6a6a, ribbon: 0xc8302a }),
  famTheme('glass', 'a', 'leather', { acc: 0xf0d890, accMetal: true, glow: 0xffe08a, soft: 0xf4e0b0, ribbon: 0xe8c070 }),
  famTheme('cinder', 'a', 'leather', { acc: 0x4a3a5a, accMetal: true, glow: 0xc070ff, soft: 0x2a1a3a, ribbon: 0x6a3a8a }));
SET_THEMES.mage.push(
  famTheme('tide', 'm', 'cloth', { acc: 0xc8d8e8, accMetal: true, glow: 0x5ac8ff, soft: 0x0a1a3a, cape: 0x0a1a3a, capeTrim: 0x5ac8ff }),
  famTheme('glass', 'm', 'cloth', { acc: 0xf2c040, accMetal: true, glow: 0xc8d0ff, soft: 0x1a1a4a, cape: 0x1a1a4a, capeTrim: 0xf2c040 }),
  famTheme('cinder', 'm', 'cloth', { acc: 0x7a5a9a, accMetal: true, glow: 0xc050ff, soft: 0x1a0a24, cape: 0x1a0a24, capeTrim: 0xc050ff }));
const WYRM_O = { acc: 0xd8a040, accMetal: true, glow: 0xff7a2a, soft: 0x2a1416, cape: 0x2a0a0c, capeTrim: 0xff7a2a, ribbon: 0x7a1a1c, horn: 0x2a2024 };
const WYRM_THEMES = { fighter: famTheme('wyrm', 'f', 'plate', WYRM_O), cleric: famTheme('wyrm', 'c', 'cloth', WYRM_O), archer: famTheme('wyrm', 'a', 'leather', WYRM_O), mage: famTheme('wyrm', 'm', 'cloth', WYRM_O) };
function setTheme(style, G) { if (G?.raid) return WYRM_THEMES[SET_THEMES[style] ? style : 'fighter']; if (G?.pvp) return pvpThemeFor(SET_THEMES[style] ? style : 'fighter', G.pvp); return G && G.m === 'set' && SET_THEMES[style] ? SET_THEMES[style][Math.max(0, Math.min(SET_THEMES[style].length - 1, G.set))] : null; }
function themeMats(TH, base) { // P main surface, Pc double-sided cloth variant, A accent, G glow, F soft (fur/moss/feather/cloth)
  const key = TH.name + base; if (TH._m?.[key]) return TH._m[key];
  const tex = themeTex(TH.name, base), em = themeEmi(TH.name);
  const P = TH.kind === 'plate' ? tmat(tex, { metal: true, metalness: TH.name === 'bark' ? 0.15 : TH.fam === 'glass' ? 0.35 : 0.55, rough: TH.name === 'bark' ? 0.7 : TH.fam === 'glass' ? 0.2 : 0.34, emap: em, ei: 1.4 }) : tmat(tex, { emap: em, ei: 1.1 });
  const Pc = tmat(tex, { side: THREE.DoubleSide, emap: em, ei: 1.1 });
  const A = TH.accMetal ? mat(TH.acc, { metal: true, rough: 0.28 }) : mat(TH.acc);
  const Gm = mat(TH.glow, { emissive: TH.glow, ei: 1.3 });
  const F = TH.name === 'bark' ? tmat(furTex(TH.soft, TH.soft)) : mat(TH.soft);
  return ((TH._m ||= {})[key] = { P, Pc, A, G: Gm, F });
}
const leafGeo = () => shapeGeo('leaf', (q) => { q.moveTo(0, -0.1); q.quadraticCurveTo(0.08, 0, 0, 0.12); q.quadraticCurveTo(-0.08, 0, 0, -0.1); }, 0.02, 0.008);
const flameGeo = () => shapeGeo('flame', (q) => { q.moveTo(0, -0.08); q.quadraticCurveTo(0.08, -0.06, 0.06, 0.02); q.quadraticCurveTo(0.05, 0.06, 0.0, 0.14); q.quadraticCurveTo(-0.02, 0.06, -0.06, 0.03); q.quadraticCurveTo(-0.08, -0.05, 0, -0.08); }, 0.02, 0.008);
const boltGeo = () => shapeGeo('bolt', (q) => { q.moveTo(0.02, 0.18); q.lineTo(-0.05, 0.02); q.lineTo(0.0, 0.02); q.lineTo(-0.03, -0.14); q.lineTo(0.06, 0.04); q.lineTo(0.01, 0.04); q.closePath(); }, 0.02, 0.006);
const shard = (A, par, m, p, len, r = [0, 0, 0], w = 0.05) => A(par, m, C.oct(w), p, r, [0.7, len / w / 2, 0.7]);

// ---------- WARFRONT PvP SETS (v0.10): one escalating heraldic set per bracket, look.gear.<slot>.set = 'pvp1'..'pvp4' ----------
// Bracket palette: 1 Recruit (oiled leather + crimson band), 2 Skirmisher (crimson + steel, riveted), 3 Vanguard (black/crimson chevrons, silver),
// 4 Warlord (black lacquer, gold filigree, glowing ember inlays).
const PVP_PAL = [null,
  { base: 0x7a5434, band: 0xa8242c, trim: 0xb08850, metal: 0x9aa0a8 },
  { base: 0x9a1e26, band: 0x5a6068, trim: 0xc8ccd4, metal: 0xb8c0ca },
  { base: 0x1e1a22, band: 0xa8242c, trim: 0xd8dce4, metal: 0xc8ccd4 },
  { base: 0x18141a, band: 0xb8202a, trim: 0xf2c040, metal: 0xf2c040 },
  { base: 0x1a3a5a, band: 0x3ac0ff, trim: 0x8fe8ff, metal: 0xc8e0f0 }, // 5 Stormguard (Lv36-47)
  { base: 0xf4ecd8, band: 0xd8a83a, trim: 0xffd86a, metal: 0xfff0a8 }]; // 6 Sunspire (Lv48-60)
function wfPaint(n) {
  return (x, w, h) => {
    const P = PVP_PAL[n], g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(P.base, 1.25)); g.addColorStop(0.5, css(P.base, 1.0)); g.addColorStop(1, css(P.base, 0.7)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const r = rng(60 + n);
    if (n === 1) { for (let i = 0; i < 220; i++) { x.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * 0.07})`; x.fillRect(r() * w, r() * h, 6 + r() * 18, 2 + r() * 4); } x.fillStyle = css(P.band); x.fillRect(0, h * 0.34, w, h * 0.12); x.strokeStyle = '#e8d8b0'; x.setLineDash([5, 4]); x.lineWidth = 2; for (const y of [h * 0.34, h * 0.46, 14, h - 14]) { x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke(); } x.setLineDash([]); }
    if (n === 2) { for (let i = 0; i < 4; i++) { x.fillStyle = i % 2 ? css(P.band) : css(P.base, 1.1); x.fillRect(i * w / 4, 0, w / 4, h); } folds(x, w, h, 10, 7, 0.08); x.fillStyle = css(P.trim); for (let y = 18; y < h; y += 52) for (let i = 0; i < 16; i++) { x.beginPath(); x.arc(i * 16 + 8, y, 3, 0, 7); x.fill(); } }
    if (n >= 3) { x.fillStyle = css(P.band, n === 4 ? 0.85 : 1); for (let k = 0; k < 3; k++) { const y = h * (0.12 + k * 0.3); x.beginPath(); x.moveTo(0, y); x.lineTo(w * 0.25, y + 26); x.lineTo(w * 0.5, y); x.lineTo(w * 0.75, y + 26); x.lineTo(w, y); x.lineTo(w, y + 14); x.lineTo(w * 0.75, y + 40); x.lineTo(w * 0.5, y + 14); x.lineTo(w * 0.25, y + 40); x.lineTo(0, y + 14); x.fill(); } }
    if (n === 4) { x.strokeStyle = css(P.trim); x.lineWidth = 2; for (let i = 0; i < 8; i++) { const cx = i * w / 8 + w / 16, cy = h * 0.6; x.beginPath(); x.moveTo(cx, cy - 18); x.bezierCurveTo(cx + 16, cy - 10, cx + 16, cy + 10, cx, cy + 18); x.bezierCurveTo(cx - 16, cy + 10, cx - 16, cy - 10, cx, cy - 18); x.stroke(); } THEME_EMI.wf4(x, w, h, true); }
    band(x, w, 0, n >= 3 ? 16 : 10, P.trim, P.base, Math.max(0, n - 2)); band(x, w, h - (n >= 3 ? 18 : 12), n >= 3 ? 18 : 12, P.trim, P.base, Math.max(0, n - 2), 0xff5a2a);
  };
}
for (let n = 1; n <= 4; n++) THEME_TEX['wf' + n] = wfPaint(n);
THEME_EMI.wf4 = (x, w, h, onColor) => { x.save(); x.shadowColor = '#ff7a2a'; x.shadowBlur = onColor ? 4 : 8; x.strokeStyle = onColor ? '#ffb04a' : '#ff8a2a'; x.lineWidth = 2; for (let k = 0; k < 3; k++) { const y = h * (0.12 + k * 0.3) + 7; x.beginPath(); x.moveTo(0, y); x.lineTo(w * 0.25, y + 26); x.lineTo(w * 0.5, y); x.lineTo(w * 0.75, y + 26); x.lineTo(w, y); x.stroke(); } x.restore(); };
const PVP_THEMES = [1, 2, 3, 4].map((n) => {
  const P = PVP_PAL[n];
  return { pvp: n, name: 'wf' + n, acc: P.metal, accMetal: n >= 2, glow: n === 4 ? 0xff7a2a : n === 3 ? 0xff3a4a : 0xd8a040, soft: n === 4 ? 0xb8202a : n === 3 ? 0x1e1a22 : P.band, cape: n >= 3 ? (n === 4 ? 0x9a1a22 : 0x6a1a22) : null, capeTrim: P.trim };
});
const pvpThemeFor = (style, n) => { const b = PVP_THEMES[n - 1]; const k = style === 'fighter' ? 'plate' : style === 'archer' ? 'leather' : 'cloth'; return (b._c ||= {})[k] ||= { ...b, kind: n === 1 && k === 'plate' ? 'leather' : k, _m: null }; };
function pvpBadge() { // crossed-swords emblem (warfront)
  return shapeGeo('wfbadge', (q) => { q.moveTo(0, 0.09); q.quadraticCurveTo(0.08, 0.08, 0.075, 0.0); q.quadraticCurveTo(0.06, -0.07, 0, -0.1); q.quadraticCurveTo(-0.06, -0.07, -0.075, 0.0); q.quadraticCurveTo(-0.08, 0.08, 0, 0.09); }, 0.02, 0.008, 8);
}
// Jewelry hint: pendant on the chest, earring glint. entry {set:'pvpj1'..'pvpj4'} or {unique:true|key}
const JEWEL_PAL = { pvpj1: [0xb07a3a, 0xc8303a], pvpj2: [0xc8ccd4, 0x3a8aff], pvpj3: [0xd8dce4, 0xe8203a], pvpj4: [0xf2c040, 0xff7a2a], pvpj5: [0xc8e0f0, 0x3ac0ff], pvpj6: [0xfff0a8, 0xffd86a], unique: [0xffd25a, 0xff4a2a] };
const jewelKey = (e) => !e ? null : e.unique ? 'unique' : JEWEL_PAL[e.set] ? e.set : e.rarity === 'blue' || e.rarity === 'green' ? 'pvpj1' : null;
// Hand poses (finger curl, thumb fold, thumb tuck) — parts.setHandPose('L'|'R', pose); the hand bones are parts.fingersL/R, thumbL/R.
export const HAND_POSES = { open: [0.08, -0.35, -0.55], relax: [0.62, 0.15, 0.1], grip: [1.5, 0.55, 0.85], fist: [2.15, 0.75, 1.25], point: [1.9, 0.6, 1.0] };
export function setHandPose(parts, side, pose) {
  const f = parts['fingers' + side], t = parts['thumb' + side], P = HAND_POSES[pose]; if (!f || !P) return;
  const s = side === 'L' ? -1 : 1; f.rotation.set(0, 0, -s * P[0]); t.rotation.set(P[1], 0, -s * P[2]); parts.handPose[side] = pose;
}
// ---------- HUMANOID (players, rivals, NPCs) ----------
// look: {style:'fighter'|'cleric'|'archer'|'mage'|'npc', skin, hair, hairStyle, eyes, seed, top, pants, boots, trim, head, headColor,
//        weapon, weaponColor, weaponGlow, robe, beard, hat, hood, apron, shoulders, cape, armor, outline, scale, tier(0-3 optional)}
export function buildHumanoid(look) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  let style = look.style || { heavy: 'fighter', mail: 'cleric', leather: 'archer', cloth: 'mage' }[look.armor] || 'npc';
  const hero = !look.monster;
  const role = hero && look.role && look.weapon == null ? look.role : hero && (style === 'npc' || look.weapon == null) && !SETS[style]?.some((s) => s.color === look.top) && (look.robe != null || look.hat || look.hood || look.apron || look.beard || look.shoulders) ? npcRole(look) : null;
  const tier = role === 'honor' ? 3 : role === 'guard' || role === 'quartermaster' ? (look.beard ? 1 : 2) : armorTier(look, style);
  const promo = !look.monster && style !== 'npc' ? Math.max(0, Math.min(2, look.promo | 0)) : 0, darkWiz = promo === 2 && style === 'mage';
  let topC = darkWiz ? mix(look.top ?? 0x777777, 0x1a1024, 0.6) : look.top ?? 0x777777; const trimC = darkWiz ? 0x9a4aff : look.trim ?? 0xd4a440, pantsC = look.pants ?? 0x4a3a2a, bootC = look.boots ?? 0x3a2a1a;
  const seed = look.seed ?? 0;
  const K = new Kit();
  const skinC = look.skin ?? 0xf6d2b0, skin = mat(skinC);
  const gold = mat(trimC, { metal: true, rough: 0.28 });
  const goldTrim = mat(0xe0b040, { metal: true, rough: 0.28 });
  const gemC = [0x4ac8ff, 0x4ac8ff, 0x3ad87a, 0xff4a8a].at(Math.min(tier, 3));
  const gem = mat(gemC, { emissive: gemC, ei: tier >= 3 ? 1.5 : 0.7 });
  const plate = tmat(plateTex(topC, trimC, tier), { metal: true });
  const leather = tmat(leatherTex(style === 'archer' ? darken(topC, 0.9) : 0x6a4428, tier));
  const darkLeather = tmat(leatherTex(0x3a2416, 0));
  const parts = {};
  const heavy = style === 'fighter'; let robed = style === 'cleric' || style === 'mage' || (style === 'npc' && look.robe && role !== 'smith' && role !== 'farmer');
  const npc = style === 'npc';
  const fem = look.gender ? look.gender === 'f' : look.beard || role === 'elder' || role === 'smith' || role === 'quartermaster' || role === 'farmer' ? false : role === 'healer' || role === 'jeweler' || role === 'seer' ? true : Math.abs(seed | 0) % 2 === 1;
  const chin = fem ? 0.22 : 0.13, shoulderW = fem ? 0.94 : 1.04;
  const build = role === 'smith' || role === 'quartermaster' ? 1.12 : role === 'keeper' ? 1.08 : role === 'elder' ? 0.97 : 1;
  const A = (par, m, geo, p, r, s, no) => K.add(par, m, geo, p, r, s, no);

  // ---- per-slot gear grades (look.gear) — legacy looks map their old tier onto the same grades ----
  const npcLike = npc || !!look.monster;
  const guardPlate = role === 'guard' || role === 'quartermaster' ? { m: 'plate', lv: 3, set: -1, green: true, t: role === 'guard' ? 4 : 3 } : null;
  const vet = guardPlate || (role === 'honor' ? { m: 'set', pvp: 3, lv: 5, set: 1, green: true, t: 3 } : null); // the honor quartermaster wears the Vanguard set he sells
  const TOP = vet || gearGrade(look, 'top', tier, npcLike), PANTS = vet || gearGrade(look, 'pants', tier, npcLike), BOOTS = vet || gearGrade(look, 'boots', tier, npcLike), HELM = gearGrade(look, 'helmet', tier, npcLike);
  const gm = !!look.gear, caster = style === 'mage' || style === 'cleric', archer = style === 'archer', fighter = style === 'fighter';
  if (gm && !fighter && TOP.m === 'plate' && !darkWiz) { const T = TOP.T ?? 4; topC = T >= 8 ? mix(topC, 0x1a1220, 0.55) : T >= 7 ? mix(topC, 0xfff8ec, 0.38) : T >= 6 ? darken(topC, 0.72) : T >= 5 ? mix(topC, 0x2a3a6a, 0.2) : topC; } // white tiers 5..8 read at a glance
  const STEEL = 0xb8c0ca, HIDE = 0x8a5a36, LEATH = 0x6a4428, LINEN = 0xe9dcc2;
  const tierOfSet = (G) => G.m === 'set' ? Math.min(3, G.set + 1) : G.m === 'plate' ? ((G.T ?? 0) >= 7 ? 3 : G.t >= 4 ? 2 : 1) : G.green && G.lv >= 1 ? 1 : 0; // ornament level 0..3
  // white tiers 4..8 each get their own metal: Emberforged dark, blued steel, gunmetal, polished silver, black-gold
  const steelFor = (G, c) => { const T = G.T ?? G.t; return T >= 8 ? mix(0x2a2630, c, 0.04) : T >= 7 ? mix(0xf0f2f6, c, 0.06) : T >= 6 ? mix(0x9a7444, c, 0.1) : T >= 5 ? mix(0x4a6ab0, c, 0.1) : G.t >= 4 ? mix(0x4a3e44, c, 0.42) : mix(STEEL, c, 0.22); };
  const trimFor = (G) => G.lv >= 3 || G.green ? trimC : G.lv >= 1 ? 0xb08850 : 0x5a3a22;
  const rope = mat(0xc8a878), studM = mat(0xc8ccd4, { metal: true, rough: 0.3 });
  const chest = pivot(0, 0, 0); body.add(chest); parts.chest = chest; // upper body twists against the pelvis while walking
  const ot = tierOfSet(TOP), pt = tierOfSet(PANTS), btT = tierOfSet(BOOTS);
  const TH = setTheme(style, TOP), THp = setTheme(style, PANTS), THb = setTheme(style, BOOTS);
  const TM = TH && themeMats(TH, topC), TMp = THp && themeMats(THp, pantsC), TMb = THb && themeMats(THb, bootC);
  const otGold = TH ? TM.A : mat(TOP.t >= 4 || TOP.m === 'set' ? trimC : trimFor(TOP), { metal: true, rough: 0.28 });
  // colours / materials per slot
  const topBase = gm && TOP.m === 'base' ? LINEN : topC;
  const topLeatherC = mix(TOP.m === 'hide' ? HIDE : LEATH, topC, TOP.m === 'hide' ? 0.15 : TOP.m === 'set' ? 0.85 : TOP.m === 'studded' ? 0.3 : TOP.m === 'mail' ? 0.45 : 0.6);
  const pantsCol = gm && PANTS.m === 'base' ? 0x6a5640 : pantsC;
  const bootCol = gm && BOOTS.m === 'base' ? 0x5a4030 : bootC;

  // ---- legs: hip -> knee (shin) -> ankle (foot) ----
  parts.legL = pivot(-0.16 * build, 0.8, 0); parts.legR = pivot(0.16 * build, 0.8, 0);
  parts.shinL = pivot(0, -0.4, 0); parts.shinR = pivot(0, -0.4, 0);
  parts.footL = pivot(0, -0.34, 0); parts.footR = pivot(0, -0.34, 0);
  const pantsM = (() => {
    if (THp) return TMp.P;
    switch (PANTS.m) {
      case 'base': return tmat(clothTex(pantsCol, darken(pantsCol, 0.7), 0, false, 0));
      case 'hide': return tmat(leatherTex(mix(HIDE, pantsC, 0.15), 0));
      case 'studded': return caster ? tmat(quiltTex(mix(pantsC, 0xc8b898, 0.4), 0x5a4030)) : tmat(leatherTex(mix(LEATH, pantsC, 0.35), 1));
      case 'mail': return fighter || style === 'cleric' ? tmat(mailTex(STEEL)) : archer ? tmat(leatherTex(mix(LEATH, pantsC, 0.4), 1)) : tmat(clothTex(pantsC, trimC, 0, false, 1));
      case 'plate': return fighter ? tmat(plateTex(steelFor(PANTS, pantsC), trimFor(PANTS), (PANTS.T ?? 0) >= 7 ? 3 : PANTS.t >= 4 ? 2 : 1), { metal: true }) : archer ? tmat(leatherTex(mix(LEATH, pantsC, 0.5), 2)) : style === 'cleric' ? tmat(mailTex(STEEL)) : tmat(clothTex(pantsC, trimC, 0, false, (PANTS.T ?? 0) >= 7 ? 3 : 2));
      default: return PANTS.legacy ? tmat(clothTex(pantsC, darken(pantsC, 0.7), 0, false, 0)) : fighter ? tmat(plateTex(pantsC, trimC, pt), { metal: true }) : archer ? tmat(leatherTex(darken(pantsC, 0.72), pt)) : tmat(clothTex(pantsC, darken(pantsC, 0.7), 0, false, 0));
    }
  })();
  const pantsPlate = fighter && (PANTS.m === 'plate' || PANTS.m === 'set');
  const pGold = THp ? TMp.A : mat(PANTS.m === 'set' || PANTS.t >= 4 ? trimC : trimFor(PANTS), { metal: true, rough: 0.28 });
  const bootM = (() => {
    const bc = bootCol;
    if (THb) return TMb.P;
    switch (BOOTS.m) {
      case 'base': return tmat(leatherTex(bc, 0));
      case 'hide': return tmat(leatherTex(mix(HIDE, bc, 0.2), 0));
      case 'studded': return tmat(leatherTex(mix(LEATH, bc, 0.4), 1));
      case 'mail': return tmat(leatherTex(mix(0x4a3020, bc, 0.4), 1));
      case 'plate': return fighter ? tmat(plateTex(steelFor(BOOTS, bc), trimFor(BOOTS), (BOOTS.T ?? 0) >= 7 ? 3 : BOOTS.t >= 4 ? 2 : 1), { metal: true }) : tmat(leatherTex(mix(0x3a2416, bc, 0.4), (BOOTS.T ?? 0) >= 6 ? 3 : 2));
      default: return fighter && !BOOTS.legacy ? tmat(plateTex(bc, trimC, btT), { metal: true }) : tmat(leatherTex(bc, btT));
    }
  })();
  const bPlate = fighter && (BOOTS.m === 'plate' || BOOTS.m === 'set');
  const bGold = THb ? TMb.A : mat(BOOTS.m === 'set' || BOOTS.t >= 4 ? trimC : trimFor(BOOTS), { metal: true, rough: 0.28 });
  const shinPlateM = tmat(plateTex(BOOTS.m === 'set' ? bootC : steelFor(BOOTS, bootC), trimFor(BOOTS), 1), { metal: true });
  const soleM = bootM; // sole shares the boot material (one draw call per foot)
  // shaft top (shin space) by boot grade
  const tall = archer && BOOTS.lv >= 1, cuffY = BOOTS.m === 'base' ? -0.27 : tall ? 0.02 : bPlate ? 0.0 : BOOTS.m === 'hide' ? -0.12 : -0.08;
  for (const [leg, shin, foot, s] of [[parts.legL, parts.shinL, parts.footL, -1], [parts.legR, parts.shinR, parts.footR, 1]]) {
    // tapered thigh, knee cap, calf
    A(leg, pantsM, lathe([[0.085, -0.43], [0.1, -0.34], [0.12, -0.18], [0.126, -0.04], [0.11, 0.04], [0.07, 0.08]], 16));
    A(shin, pantsM, C.sph(0.088, 11, 8), [0, 0, 0.005]);
    A(shin, pantsM, lathe([[0.066, -0.36], [0.078, -0.26], [0.094, -0.1], [0.088, 0.0], [0.07, 0.05]], 14));
    // pants extras
    if (PANTS.m === 'hide') for (const y of [-0.18, -0.27]) A(shin, rope, C.tor(0.088, 0.012, 4, 14), [0, y, 0], [Math.PI / 2 + 0.15 * s, 0, 0]);
    if (PANTS.m === 'studded') { A(shin, tmat(leatherTex(mix(LEATH, pantsC, 0.3), 1)), C.sph(0.08, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.0, 0.05], [Math.PI / 2, 0, 0], [1, 0.75, 1]); A(shin, studM, C.sph(0.014, 6, 5), [0, 0, 0.11]); }
    if (pantsPlate) { // cuisse over the thigh front + poleyn with side fan
      A(leg, pantsM, panel(0.135, -0.38, 0.13, -0.02, 0, 2.2, 10));
      A(leg, pGold, C.tor(0.128, 0.01, 4, 14, Math.PI * 0.7), [0, -0.37, 0.0], [Math.PI / 2, 0, Math.PI * 0.15 + Math.PI * 0.5 - Math.PI * 0.35]);
      A(shin, pantsM, C.sph(0.095, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.0, 0.05], [Math.PI / 2, 0, 0], [1, 0.8, 1]);
      A(shin, pantsM, shapeGeo('fan', (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.09, 0.03, 0.1, 0.1); q.quadraticCurveTo(0.03, 0.08, 0, 0.06); q.closePath(); }, 0.015, 0.006), [s * 0.08, -0.03, 0.04], [0, s * 0.9, 0], [s, 1, 1]);
      A(shin, pGold, C.sph(0.03, 8, 6), [0, 0.0, 0.14]);
      if (pt >= 2) A(shin, pGold, shapeGeo('kf', (q) => { q.moveTo(-0.08, 0); q.quadraticCurveTo(0, 0.14, 0.08, 0); q.quadraticCurveTo(0, 0.05, -0.08, 0); }, 0.02, 0.006), [0, 0.03, 0.13], [-0.2, 0, 0]);
      if (pt >= 3) A(shin, gem, C.oct(0.028), [0, 0.0, 0.16], [0, 0, 0], [1, 1.3, 0.6]);
    } else if (PANTS.m === 'plate' || PANTS.m === 'set' || (PANTS.m === 'mail' && style === 'cleric')) { // knee cops for the lighter classes
      A(shin, PANTS.m === 'set' ? pGold : studM, C.sph(0.082, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.0, 0.05], [Math.PI / 2, 0, 0], [1, 0.72, 1]);
      if (pt >= 2) A(shin, gem, C.sph(0.022, 8, 6), [0, 0, 0.11]);
    }
    if (PANTS.m === 'mail' && archer) A(leg, darkLeather, C.tor(0.122, 0.014, 4, 14), [0, -0.2, 0], [Math.PI / 2, 0, 0]);
    // ---- boot: shaft on the shin, foot (toe, heel, sole) on the ankle pivot so it can roll heel-to-toe ----
    A(shin, bootM, lathe([[0.072, -0.39], [0.08, -0.3], [0.094, -0.14], [0.1, cuffY - 0.03], [0.104, cuffY]], 16));
    if (BOOTS.m !== 'base' && !bPlate) A(shin, bootM, lathe([[0.1, cuffY - 0.04], [0.122, cuffY - 0.01], [0.126, cuffY + 0.045], [0.104, cuffY + 0.055]], 16)); // folded cuff
    if (tall) { A(leg, bootM, lathe([[0.102, -0.44], [0.118, -0.34], [0.13, -0.3], [0.124, -0.28]], 16)); A(leg, bGold, C.tor(0.125, 0.012, 4, 16), [0, -0.29, 0], [Math.PI / 2, 0, 0]); }
    A(foot, bootM, C.sph(0.1, 13, 9), [0, -0.02, 0.07], [0.04, 0, 0], [0.92, 0.55, 1.65]);
    A(foot, bootM, lathe([[0.062, -0.065], [0.07, -0.03], [0.072, 0.0], [0.066, 0.03]], 12), [0, 0, -0.03]);
    A(foot, soleM, C.cyl(0.1, 0.1, 0.022, 18), [0, -0.064, 0.065], [0, 0, 0], [0.96, 1, 1.72]);
    A(foot, soleM, C.cyl(0.068, 0.07, 0.03, 12), [0, -0.058, -0.045]);
    switch (BOOTS.m) {
      case 'base': A(foot, mat(0xd8c8a8), C.tor(0.075, 0.01, 4, 12), [0, 0.01, 0.0], [Math.PI / 2, 0, 0]); break; // sock rim
      case 'hide': // fur cuff + cross wraps
        for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; A(shin, mat(0xd8c4a0), strandGeo([[0, 0, 0], [Math.sin(a) * 0.03, 0.03, Math.cos(a) * 0.03], [Math.sin(a) * 0.05, -0.03, Math.cos(a) * 0.05]], 0.035, 0.01, 0.6, 5, 4), [Math.sin(a) * 0.1, cuffY + 0.02, Math.cos(a) * 0.1], [0, 0, 0], 1, 'thin'); }
        for (const y of [-0.28, -0.2]) A(shin, rope, C.tor(0.088, 0.01, 4, 14), [0, y, 0], [Math.PI / 2 + 0.25 * s, 0, 0]);
        break;
      case 'studded': A(foot, darkLeather, C.tor(0.085, 0.016, 5, 16), [0, 0.015, 0.03], [Math.PI / 2 + 0.35, 0, 0], [1, 1.2, 1]); A(foot, studM, plaque(0.045, 0.035, 0.012), [s * 0.075, 0.015, 0.06], [0, s * 0.9, 0]); break;
      case 'mail': A(foot, shinPlateM, C.sph(0.085, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, -0.02, 0.15], [1.25, 0, 0], [1, 0.55, 1]); if (!archer) A(shin, shinPlateM, panel(0.1, -0.33, 0.106, -0.1, 0, 1.6, 8)); break;
      case 'plate': case 'set':
        if (bPlate) { // greave + layered sabaton
          A(shin, bootM, panel(0.104, -0.36, 0.11, -0.02, 0, 2.6, 10));
          A(shin, bGold, C.tor(0.106, 0.012, 4, 16), [0, cuffY - 0.01, 0], [Math.PI / 2, 0, 0]);
          for (let i = 0; i < 3; i++) A(foot, bootM, C.sph(0.098 - i * 0.004, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.0 - i * 0.008, 0.06 + i * 0.045], [0.75 + i * 0.12, 0, 0], [0.95, 0.5, 0.9]);
          if (btT >= 2) A(shin, bGold, C.sph(0.03, 8, 6), [0, -0.16, 0.115]);
          if (btT >= 3) A(shin, gem, C.oct(0.026), [0, -0.16, 0.13], [0, 0, 0], [1, 1.3, 0.6]);
        } else {
          A(shin, BOOTS.m === 'set' ? bGold : shinPlateM, panel(0.105, -0.3, 0.11, -0.1, 0, 1.4, 8));
          A(foot, bGold, C.tor(0.08, 0.012, 4, 14), [0, 0.012, 0.0], [Math.PI / 2, 0, 0]);
          if (btT >= 2) A(shin, gem, C.sph(0.024, 8, 6), [0, -0.2, 0.115]);
          if (style === 'mage') A(foot, bootM, strandGeo([[0, 0, 0], [0, 0.01, 0.06], [0, 0.06, 0.09]], 0.035, 0.008, 0.8, 6, 5), [0, -0.03, 0.2]);
        }
        break;
    }
    if (THp && !caster) { // set greaves/knees
      const { A: Ac, G: Gl, F } = TMp, n = THp.name;
      if (THp.pvp >= 2) { A(shin, Ac, C.sph(0.085, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.0, 0.05], [Math.PI / 2, 0, 0], [1, 0.75, 1]); if (THp.pvp >= 3) A(shin, Ac, C.cone(0.022, 0.08, 6), [0, 0.0, 0.14], [Math.PI / 2, 0, 0]); }
      if (n === 'bark') { A(shin, F, strandGeo([[0, 0, 0], [s * 0.03, -0.02, 0.03], [s * 0.05, -0.1, 0.04]], 0.05, 0.012, 0.5, 5, 5), [0, 0.06, 0.1], [0, 0, 0], 1, 'thin'); A(shin, Gl, leafGeo(), [0, 0.0, 0.15], [-0.2, 0, 0], [0.6, 0.6, 1]); }
      else if (n === 'molten') A(shin, Gl, C.sph(0.035, 8, 6), [0, 0.0, 0.15]);
      else if (n === 'ice') shard(A, shin, Gl, [s * 0.03, 0.05, 0.13], 0.14, [0.5, 0, -s * 0.3], 0.035);
      else if (n === 'wind') A(leg, F, strandGeo([[0, 0, 0], [s * 0.06, -0.02, -0.02], [s * 0.12, -0.12, -0.02]], 0.04, 0.01, 0.25, 5, 6), [s * 0.11, -0.12, 0.02], [0, 0, 0], 1, 'thin');
      else if (n === 'ash') A(shin, Ac, C.sph(0.07, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0, 0.05], [Math.PI / 2, 0, 0], [1, 0.8, 1]);
      else if (n === 'frostfang') A(leg, F, C.tor(0.12, 0.035, 6, 14), [0, -0.32, 0], [Math.PI / 2, 0, 0]);
      else if (THp.fam === 'wyrm' || THp.fam === 'cinder') A(shin, Ac, C.cone(0.024, 0.09, 6), [0, 0.0, 0.14], [Math.PI / 2, 0, 0]);
      else if (THp.fam) A(shin, Gl, C.sph(0.028, 8, 6), [0, 0.0, 0.145], [0, 0, 0], [1, 1, 0.6]);
    }
    if (THb) { // set boots: themed cuffs, toes and heels
      const { A: Ac, G: Gl, F } = TMb, n = THb.name;
      if (THb.pvp === 1) for (const y of [-0.22, -0.3]) A(shin, mat(0xc8a878), C.tor(0.09, 0.01, 4, 14), [0, y, 0], [Math.PI / 2 + 0.2 * s, 0, 0]);
      if (THb.pvp >= 2) A(foot, Ac, C.sph(0.085, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, -0.02, 0.15], [1.25, 0, 0], [1, 0.55, 1]);
      if (THb.pvp >= 3) A(shin, Ac, C.tor(0.106, 0.014, 4, 16), [0, cuffY - 0.02, 0], [Math.PI / 2, 0, 0]);
      
      if (n === 'bark') for (let i = -1; i <= 1; i++) A(foot, Ac, strandGeo([[0, 0, 0], [i * 0.03, -0.02, 0.06], [i * 0.06, -0.06, 0.1]], 0.025, 0.008, 1, 5, 5), [0, -0.02, 0.18]);
      else if (n === 'molten') { A(foot, Gl, C.sph(0.03, 8, 6), [0, 0.02, 0.2]); A(shin, Gl, C.tor(0.106, 0.008, 4, 16), [0, cuffY - 0.04, 0], [Math.PI / 2, 0, 0], 1, true); }
      else if (n === 'ice') shard(A, foot, Gl, [0, 0.03, -0.1], 0.16, [-0.9, 0, 0], 0.035);
      else if (n === 'wind' || n === 'spark') for (const k of [-1, 1]) A(foot, n === 'wind' ? F : Ac, n === 'wind' ? strandGeo([[0, 0, 0], [k * 0.05, 0.05, -0.05], [k * 0.08, 0.12, -0.12]], 0.035, 0.008, 0.25, 5, 6) : boltGeo(), [k * 0.09, 0.03, -0.02], n === 'wind' ? [0, 0, 0] : [0, k * Math.PI / 2, 0], n === 'wind' ? 1 : [0.6, 0.6, 1], n === 'wind' ? 'thin' : false);
      else if (n === 'ash') A(foot, Ac, C.sph(0.06, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.0, 0.16], [1.2, 0, 0], [1, 0.6, 1]);
      else if (n === 'frostfang') { for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; A(shin, F, strandGeo([[0, 0, 0], [Math.sin(a) * 0.03, 0.02, Math.cos(a) * 0.03], [Math.sin(a) * 0.06, -0.05, Math.cos(a) * 0.06]], 0.045, 0.01, 0.6, 5, 4), [Math.sin(a) * 0.1, cuffY, Math.cos(a) * 0.1], [0, 0, 0], 1, 'thin'); } }
      else if (n === 'pyre' || n === 'emberlight') A(shin, Gl, C.tor(0.1, 0.014, 4, 16), [0, -0.3, 0], [Math.PI / 2, 0, 0], 1, true);
      else if (n === 'glacial' || n === 'aurora') shard(A, shin, Gl, [0, -0.22, 0.11], 0.1, [0.2, 0, 0], 0.03);
      else if (n === 'dawn') A(foot, Ac, C.tor(0.08, 0.014, 4, 14), [0, 0.012, 0.0], [Math.PI / 2, 0, 0]);
      else if (THb.fam === 'wyrm') { for (let i = -1; i <= 1; i++) A(foot, mat(THb.horn, { metal: true, rough: 0.45 }), C.cone(0.016, 0.06, 5), [i * 0.035, -0.035, 0.235], [1.75, 0, 0]); A(shin, Gl, C.tor(0.104, 0.008, 4, 16), [0, cuffY - 0.04, 0], [Math.PI / 2, 0, 0], 1, true); }
      else if (THb.fam === 'tide') A(shin, Ac, C.tor(0.104, 0.013, 4, 16), [0, cuffY - 0.02, 0], [Math.PI / 2, 0, 0]);
      else if (THb.fam === 'glass') shard(A, shin, Gl, [0, -0.2, 0.112], 0.11, [0.2, 0, 0], 0.03);
      else if (THb.fam === 'cinder') A(shin, Gl, C.tor(0.1, 0.012, 4, 16), [0, -0.3, 0], [Math.PI / 2, 0, 0], 1, true);
    }
    shin.add(foot); leg.add(shin); body.add(leg);
  }
  A(body, pantsM, lathe([[0.17 * build, 0.66], [0.25 * build, 0.72], [0.275 * build, 0.84]], 20)); // hips

  // ---- blue set: unique per-set torso pieces ----
  const themeTorso = () => {
    const { P, Pc, A: Ac, G: Gl, F } = TM, n = TH.name, Z = 0.31;
    const ringOf = (cnt, from, to, fn) => { for (let i = 0; i < cnt; i++) fn(from + (to - from) * (cnt === 1 ? 0.5 : i / (cnt - 1)), i); };
    if (TH.pvp) { // Warfront sets: badge -> sash -> tabard + spiked gorget + pennant -> gold laurel + twin war banners
      const L = TH.pvp, PP = PVP_PAL[L], red = mat(PP.band), trimM = L >= 2 ? Ac : mat(PP.trim);
      A(chest, L >= 3 ? Ac : mat(0x8a6a3a), pvpBadge(), [0, 1.4, Z + 0.035], [0, 0, 0], L >= 3 ? 1.35 : 1.1);
      for (const s of [-1, 1]) A(chest, L >= 2 ? trimM : mat(0xd8d8d8), C.cap(0.009, 0.15, 4), [0, 1.4, Z + 0.06], [0, 0, s * 0.75], 1, true); // crossed swords on the badge
      if (L === 1) A(body, mat(0xc8a878), lathe([[0.29, 1.08], [0.3, 1.1], [0.29, 1.12]], 22), [0, 0, 0], [0, 0, 0], [1, 1, 0.9]);
      if (L >= 2) { A(chest, red, strandGeo([[0.26, 1.62, 0.12], [0.12, 1.42, 0.33], [-0.12, 1.16, 0.33], [-0.28, 1.0, 0.12]], 0.05, 0.05, 0.25, 6, 10)); A(chest, trimM, plaque(0.06, 0.06, 0.014), [0.0, 1.3, Z + 0.06], [0, 0, 0.75]); }
      if (L >= 3) {
        const tb = tmat(crestTex(L === 4 ? 0x18141a : 0xa8242c, PP.trim, 'sword', L - 1)); tabard(tb, robed ? 0.75 : 0.55, L === 4);
        ringOf(7, -1.1, 1.1, (a) => A(chest, Ac, C.cone(0.025, 0.08 + L * 0.015, 6), [Math.sin(a) * 0.22, 1.68, Math.cos(a) * 0.19], [-0.3 * Math.cos(a), 0, 0.3 * Math.sin(a)]));
        A(chest, Ac, lathe([[0.19, 1.6], [0.25, 1.62], [0.26, 1.7], [0.18, 1.74]], 20));
      }
      const bn = L >= 3 ? pivot(0, 1.42, -0.33) : null; if (bn) { chest.add(bn); parts.banner = bn; }
      const flagM = L >= 3 && tmat(crestTex(L === 4 ? 0x9a1a22 : 0xa8242c, PP.trim, 'sword', L - 1), { side: THREE.DoubleSide });
      const pole = (x, ht, flagW, flagH, rz) => { const o = (v) => [x + Math.sin(-rz) * v[1] + v[0], v[1] * Math.cos(rz), v[2]]; A(bn, Ac, C.cyl(0.016, 0.016, ht, 6), o([0, ht / 2 - 0.2, 0]), [0, 0, rz]); A(bn, Ac, C.cone(0.03, 0.1, 6), o([0, ht - 0.15, 0]), [0, 0, rz]); A(bn, flagM, capeGeo(flagW, flagH, 'wf' + L), o([0, ht - 0.25, -0.02]), [0, Math.PI, -rz], 1, true); };
      if (L === 3) pole(0.14, 1.25, 0.24, 0.42, -0.08);
      if (L === 4) { pole(0.16, 1.55, 0.28, 0.55, -0.16); pole(-0.16, 1.4, 0.24, 0.46, 0.16);
        for (const s of [-1, 1]) for (let i = 0; i < 4; i++) A(chest, Ac, leafGeo(), [s * (0.06 + i * 0.045), 1.48 - i * 0.05 + (i * i) * 0.008, Z + 0.03 - i * 0.012], [0, s * 0.3, s * (0.9 + i * 0.25)], 0.55);
        A(chest, Gl, C.oct(0.04), [0, 1.4, Z + 0.07], [0, 0, 0], [1, 1.3, 0.6]); }
      return;
    }
    if (TH.fam) { famTorso(); return; }
    if (n === 'bark') {
      A(chest, P, lathe([[0.19, 1.6], [0.28, 1.62], [0.27, 1.7], [0.18, 1.74]], 20));
      ringOf(7, -2.4, 2.4, (a) => A(chest, F, strandGeo([[0, 0, 0], [Math.sin(a) * 0.05, -0.02, Math.cos(a) * 0.05], [Math.sin(a) * 0.08, -0.1, Math.cos(a) * 0.08]], 0.05, 0.015, 0.5, 5, 5), [Math.sin(a) * 0.26, 1.68, Math.cos(a) * 0.24], [0, 0, 0], 1, 'thin'));
      A(chest, Gl, leafGeo(), [0, 1.4, Z + 0.03], [0, 0, 0], [1.4, 1.4, 1]); for (const s of [-1, 1]) A(chest, Gl, leafGeo(), [s * 0.1, 1.34, Z + 0.015], [0, s * 0.3, s * 0.9], [0.8, 0.8, 1]);
    } else if (n === 'molten') {
      A(chest, Ac, lathe([[0.19, 1.6], [0.27, 1.62], [0.3, 1.76], [0.3, 1.8]], 20, Math.PI * 0.55, Math.PI * 0.9));
      A(chest, Gl, C.tor(0.2, 0.014, 4, 22), [0, 1.62, 0], [Math.PI / 2, 0, 0], 1, true);
      A(chest, Ac, C.tor(0.085, 0.022, 6, 18), [0, 1.38, Z + 0.02]); A(chest, Gl, C.sph(0.075, 14, 10), [0, 1.38, Z + 0.0], [0, 0, 0], [1, 1, 0.6]);
      for (let i = -1; i <= 1; i++) A(chest, Ac, C.cyl(0.012, 0.012, 0.17, 6), [0, 1.38 + i * 0.045, Z + 0.05], [0, 0, Math.PI / 2]);
    } else if (n === 'ice') {
      ringOf(12, -2.7, 2.7, (a) => A(chest, F, strandGeo([[0, 0, 0], [Math.sin(a) * 0.07, 0.03, Math.cos(a) * 0.06], [Math.sin(a) * 0.13, -0.05, Math.cos(a) * 0.11]], 0.07, 0.015, 0.6, 5, 5), [Math.sin(a) * 0.2, 1.66, Math.cos(a) * 0.17], [0, 0, 0], 1, 'thin'));
      A(chest, Ac, C.tor(0.07, 0.016, 5, 16), [0, 1.38, Z + 0.02]); shard(A, chest, Gl, [0, 1.38, Z + 0.03], 0.2, [0, 0, 0], 0.05);
    } else if (n === 'dawn') {
      A(chest, Pc, lathe([[0.16, 1.7], [0.29, 1.64], [0.4, 1.53], [0.44, 1.44]], 24));
      const sb = pivot(0, 2.0, -0.42); chest.add(sb); sb.scale.setScalar(1.55); // sunburst behind the shoulders
      A(sb, Ac, C.tor(0.26, 0.022, 5, 30), [0, 0, 0], [0, 0, 0], 1, true); A(sb, Gl, C.cyl(0.12, 0.12, 0.02, 18), [0, 0, -0.01], [Math.PI / 2, 0, 0], 1, true);
      ringOf(12, 0, Math.PI * 2 * 11 / 12, (a, i) => A(sb, Ac, C.cone(0.035, i % 2 ? 0.16 : 0.26, 4), [Math.cos(a) * (0.36 + (i % 2 ? 0 : 0.05)), Math.sin(a) * (0.36 + (i % 2 ? 0 : 0.05)), -0.01], [0, 0, a - Math.PI / 2], [1, 1, 0.4], true));
      A(chest, Ac, C.tor(0.06, 0.014, 5, 16), [0, 1.42, Z + 0.03]); A(chest, Gl, C.sph(0.05, 12, 8), [0, 1.42, Z + 0.03], [0, 0, 0], [1, 1, 0.5]);
      const stole = tmat(stoleTex(0xe8b830, 0xffffff, 3)); for (const s of [-1, 1]) A(chest, stole, strandGeo([[s * 0.1, 1.66, 0.2], [s * 0.12, 1.42, 0.31], [s * 0.12, 1.1, 0.29], [s * 0.13, 0.72, 0.37], [s * 0.14, 0.3, 0.45]], 0.055, 0.05, 0.15, 8, 12));
    } else if (n === 'emberlight') {
      A(chest, Ac, lathe([[0.17, 1.62], [0.24, 1.64], [0.27, 1.76], [0.28, 1.79]], 22, Math.PI * 0.45, Math.PI * 1.1));
      A(chest, Pc, lathe([[0.16, 1.7], [0.29, 1.64], [0.4, 1.52], [0.43, 1.44]], 24));
      A(chest, Gl, flameGeo(), [0, 1.38, Z + 0.03], [0, 0, 0], [1.3, 1.3, 1]);
      const ln = pivot(0.29, 1.0, 0.14); ln.rotation.z = 0.12; ln.scale.setScalar(1.7); body.add(ln); // hanging lantern
      A(ln, Ac, C.cyl(0.008, 0.008, 0.1, 4), [0, -0.05, 0]); A(ln, Ac, C.cone(0.06, 0.06, 6), [0, -0.1, 0]); A(ln, Ac, C.cyl(0.05, 0.055, 0.02, 6), [0, -0.24, 0]);
      for (let i = 0; i < 4; i++) A(ln, Ac, C.cyl(0.007, 0.007, 0.12, 4), [Math.cos(i * 1.57 + 0.78) * 0.045, -0.18, Math.sin(i * 1.57 + 0.78) * 0.045]);
      A(ln, Gl, C.sph(0.04, 10, 8), [0, -0.18, 0], [0, 0, 0], [1, 1.25, 1]);
      const stole = tmat(stoleTex(0x7a2410, 0xffa040, 2)); for (const s of [-1, 1]) A(chest, stole, strandGeo([[s * 0.1, 1.66, 0.2], [s * 0.12, 1.42, 0.31], [s * 0.12, 1.1, 0.29], [s * 0.13, 0.72, 0.37], [s * 0.14, 0.3, 0.45]], 0.055, 0.05, 0.15, 8, 12));
    } else if (n === 'aurora') {
      A(chest, Pc, lathe([[0.16, 1.7], [0.29, 1.64], [0.4, 1.53], [0.44, 1.44]], 24));
      const halo = pivot(0, 2.1, -0.4); chest.add(halo); parts.halo = halo; halo.scale.setScalar(1.45);
      A(halo, Ac, C.tor(0.34, 0.01, 4, 36), [0, 0, 0], [0, 0, 0], 1, true);
      ringOf(8, 0, Math.PI * 2 * 7 / 8, (a, i) => shard(A, halo, Gl, [Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0], i % 2 ? 0.12 : 0.2, [0, 0, a - Math.PI / 2], 0.04));
      shard(A, chest, Gl, [0, 1.42, Z + 0.03], 0.16, [0, 0, 0], 0.045); A(chest, Ac, C.tor(0.06, 0.012, 4, 16), [0, 1.42, Z + 0.02]);
    } else if (n === 'wind') {
      A(chest, Gl, leafGeo(), [0.08, 1.42, Z + 0.02], [0, 0, -0.5], [1.1, 1.3, 1]);
      const rb = pivot(0, 1.02, -0.27); body.add(rb); parts.ribbon = rb; const rm = tmat(clothTex(TH.ribbon, 0xffffff, 0.12, false, 0), { side: THREE.DoubleSide });
      for (const [x, l] of [[-0.08, 0.75], [0.0, 0.95], [0.09, 0.65]]) A(rb, rm, strandGeo([[x, 0, 0], [x * 1.4, -0.15, -0.08], [x * 2, -l * 0.6, -0.16], [x * 2.5 + 0.04, -l, -0.12]], 0.04, 0.03, 0.18, 6, 9));
      A(chest, darkLeather, strandGeo([[-0.2, 1.62, 0.21], [0.0, 1.35, 0.33], [0.22, 1.05, 0.28]], 0.024, 0.024, 0.3, 5, 8));
    } else if (n === 'ash') {
      A(chest, darkLeather, C.tor(0.19, 0.012, 4, 24), [0, 1.6, 0.04], [Math.PI / 2 + 0.45, 0, 0]);
      ringOf(5, -0.7, 0.7, (a, i) => A(chest, Ac, C.cone(0.025, i === 2 ? 0.12 : 0.09, 6), [Math.sin(a) * 0.18, 1.52 - Math.abs(Math.cos(a) - 1) * 0.2, 0.27], [Math.PI - 0.3, 0, -a * 0.4]));
      ringOf(5, 2.3, 4.0, (a) => A(chest, F, strandGeo([[0, 0, 0], [Math.sin(a) * 0.05, -0.2, Math.cos(a) * 0.05], [Math.sin(a) * 0.08, -0.55, Math.cos(a) * 0.08]], 0.06, 0.03, 0.25, 5, 6), [Math.sin(a) * 0.3, 1.62, Math.cos(a) * 0.25]));
      const tr = pivot(-0.27, 0.95, 0.1); body.add(tr); A(tr, Ac, C.cap(0.018, 0.16, 6), [0, -0.1, 0], [0, 0, 0.6]); A(tr, Ac, C.cap(0.018, 0.16, 6), [0, -0.1, 0], [0, 0, -0.6]); A(tr, Ac, C.sph(0.045, 10, 8), [0, -0.02, 0.02], [0, 0, 0], [1, 0.9, 0.8]);
    } else if (n === 'frostfang') {
      ringOf(14, -3.0, 3.0, (a) => A(chest, F, strandGeo([[0, 0, 0], [Math.sin(a) * 0.1, 0.03, Math.cos(a) * 0.08], [Math.sin(a) * 0.19, -0.1, Math.cos(a) * 0.15]], 0.09, 0.02, 0.6, 5, 5), [Math.sin(a) * 0.2, 1.64, Math.cos(a) * 0.17], [0, 0, 0], 1, 'thin'));
      ringOf(6, -0.9, 0.9, (a) => A(chest, Ac, C.cone(0.022, 0.09, 6), [Math.sin(a) * 0.3, 1.55, Math.cos(a) * 0.26], [Math.PI, 0, 0]));
      shard(A, chest, Gl, [-0.12, 1.6, 0.26], 0.1, [0, 0, 0.3], 0.035);
    } else if (n === 'spark') {
      A(chest, Ac, lathe([[0.15, 1.62], [0.22, 1.66], [0.28, 1.82], [0.29, 1.86]], 22, Math.PI * 0.4, Math.PI * 1.2));
      ringOf(5, Math.PI * 0.55, Math.PI * 1.45, (a, i) => A(chest, Ac, boltGeo(), [Math.sin(a) * 0.32, 1.98 + (i % 2) * 0.06, Math.cos(a) * 0.3], [0, a + Math.PI, Math.sin(a) * -0.4], [1.8, 2.3 + (i % 2) * 0.5, 1]));
      A(chest, Gl, boltGeo(), [0, 1.4, Z + 0.03], [0, 0, 0], [1.1, 1.1, 1]);
      const ob = pivot(0, 1.3, 0); chest.add(ob); parts.orbit = ob; for (let i = 0; i < 3; i++) { const a = i * 2.09; A(ob, Gl, C.ico(0.07, 1), [Math.cos(a) * 0.55, Math.sin(i * 1.7) * 0.15, Math.sin(a) * 0.5], [0, 0, 0], 1, true); }
    } else if (n === 'pyre') {
      A(chest, Pc, lathe([[0.15, 1.69], [0.28, 1.63], [0.4, 1.5], [0.43, 1.42]], 24));
      ringOf(7, Math.PI * 0.55, Math.PI * 1.45, (a, i) => A(chest, Gl, strandGeo([[0, 0, 0], [Math.sin(a) * 0.05, 0.1, Math.cos(a) * 0.04], [0, 0.2 + (i % 2) * 0.08, 0], [Math.sin(a) * -0.02, 0.3 + (i % 2) * 0.1, 0.02]], 0.06, 0.008, 0.45, 5, 7), [Math.sin(a) * 0.4, 1.72, Math.cos(a) * 0.36 - 0.04], [0, 0, -Math.sin(a) * 0.4], [1.7, 2.2, 1.7], true));
      A(chest, Ac, C.tor(0.06, 0.014, 5, 16), [0, 1.4, Z + 0.03]); A(chest, Gl, flameGeo(), [0, 1.38, Z + 0.04], [0, 0, 0], [0.8, 0.8, 1]);
    } else if (n === 'glacial') {
      A(chest, Ac, lathe([[0.15, 1.62], [0.22, 1.66], [0.26, 1.74], [0.26, 1.76]], 22));
      ringOf(9, Math.PI * 0.42, Math.PI * 1.58, (a, i) => shard(A, chest, Gl, [Math.sin(a) * 0.46, 1.95 + (4 - Math.abs(i - 4)) * 0.07, Math.cos(a) * 0.4 - 0.06], 0.34 + (4 - Math.abs(i - 4)) * 0.1, [Math.cos(a) * -0.5, 0, Math.sin(a) * 0.5], 0.06));
      shard(A, chest, Gl, [0, 1.42, Z + 0.03], 0.18, [0, 0, 0], 0.045);
      const ob = pivot(0, 1.2, 0); chest.add(ob); parts.orbit = ob; for (let i = 0; i < 4; i++) { const a = i * 1.57; shard(A, ob, Gl, [Math.cos(a) * 0.55, (i % 2) * 0.2, Math.sin(a) * 0.5], 0.12, [0.3, 0, 0.2], 0.03); }
    }
  };
  // ---- expansion / raid set families: shared silhouette language per family, varied by class ----
  const famTorso = () => {
    const { P, Pc, A: Ac, G: Gl, F } = TM, f = TH.fam, Z = 0.31, cl = TH.kind === 'cloth';
    const ringOf = (cnt, from, to, fn) => { for (let i = 0; i < cnt; i++) fn(from + (to - from) * (cnt === 1 ? 0.5 : i / (cnt - 1)), i); };
    const stole = (c, m2, t) => { const st = tmat(stoleTex(c, m2, t)); for (const s of [-1, 1]) A(chest, st, strandGeo([[s * 0.1, 1.66, 0.2], [s * 0.12, 1.42, 0.31], [s * 0.12, 1.1, 0.29], [s * 0.13, 0.72, 0.37], [s * 0.14, 0.3, 0.45]], 0.055, 0.05, 0.15, 8, 12)); };
    const mantle = (m) => A(chest, m, lathe([[0.16, 1.7], [0.29, 1.64], [0.4, 1.53], [0.44, 1.44]], 24));
    const gemSet = (r, y = 1.39) => { A(chest, Ac, C.tor(r + 0.018, 0.016, 5, 16), [0, y, Z + 0.03]); A(chest, Gl, C.oct(r), [0, y, Z + 0.045], [0, 0, 0], [1, 1.3, 0.6]); };
    if (f === 'wyrm') {
      const horn = mat(TH.horn, { metal: true, rough: 0.45 });
      if (cl) { mantle(Pc); A(chest, Ac, lathe([[0.15, 1.62], [0.22, 1.66], [0.28, 1.84], [0.3, 1.9]], 22, Math.PI * 0.45, Math.PI * 1.1)); stole(0x6a1418, 0xd8a040, 3); }
      else A(chest, P, lathe([[0.19, 1.6], [0.27, 1.62], [0.29, 1.72], [0.2, 1.76]], 20));
      ringOf(5, Math.PI * 0.62, Math.PI * 1.38, (a, i) => A(chest, horn, strandGeo([[0, 0, 0], [Math.sin(a) * 0.04, 0.09, Math.cos(a) * 0.03], [Math.sin(a) * 0.1, 0.17 + (i === 2 ? 0.05 : 0), Math.cos(a) * 0.12 - 0.05]], 0.034, 0.005, 1, 6, 6), [Math.sin(a) * 0.22, 1.68, Math.cos(a) * 0.2]));
      gemSet(0.055); for (const k of [-1, 0, 1]) A(chest, horn, C.cone(0.016, 0.075, 6), [k * 0.062, 1.39 + (k ? 0.03 : 0.072), Z + 0.05], [0.5, 0, -k * 1.1]); // dragon claw holding the ember
      if (archer) A(chest, darkLeather, strandGeo([[-0.2, 1.62, 0.21], [0.0, 1.35, 0.33], [0.22, 1.05, 0.28]], 0.026, 0.026, 0.3, 5, 8));
      if (archer) for (let i = 0; i < 4; i++) A(chest, mat(0xf0e8d8), C.cone(0.014, 0.06, 5), [-0.1 + i * 0.07, 1.48 - i * 0.075, 0.33 - Math.abs(i - 1.5) * 0.01], [Math.PI, 0, 0.6]); // fang trophies on the strap
    } else if (f === 'tide') {
      if (cl) { mantle(Pc); ringOf(5, Math.PI * 0.62, Math.PI * 1.38, (a, i) => A(chest, Ac, C.cone(0.07, 0.26 + (2 - Math.abs(i - 2)) * 0.05, 6), [Math.sin(a) * 0.34, 1.86 + (2 - Math.abs(i - 2)) * 0.03, Math.cos(a) * 0.3 - 0.02], [Math.cos(a) * -0.35, a, Math.sin(a) * 0.35], [1, 1, 0.35])); // wave-crest collar
        if (style === 'cleric') { stole(0x2a6a7a, 0xd8b060, 2); const bl = pivot(0.28, 1.0, 0.15); bl.rotation.z = 0.12; bl.scale.setScalar(1.6); body.add(bl); A(bl, Ac, C.cyl(0.007, 0.007, 0.1, 4), [0, -0.05, 0]); A(bl, Ac, lathe([[0.012, -0.1], [0.04, -0.13], [0.05, -0.2], [0.064, -0.23]], 10)); A(bl, Gl, C.sph(0.02, 7, 5), [0, -0.235, 0]); } // tide bell at the hip
        else { const halo = pivot(0, 2.05, -0.44); chest.add(halo); parts.halo = halo; halo.scale.setScalar(1.4); A(halo, Gl, C.tor(0.32, 0.012, 4, 32), [0, 0, 0], [0, 0, 0], 1, true); ringOf(6, 0, Math.PI * 5 / 3, (a) => A(halo, Gl, C.sph(0.03, 7, 5), [Math.cos(a) * 0.32, Math.sin(a) * 0.32, 0.02], [0, 0, a], [1, 1.6, 1], true)); } } // abyssal water ring
      else A(chest, P, lathe([[0.19, 1.6], [0.27, 1.62], [0.28, 1.71], [0.19, 1.75]], 20));
      A(chest, Ac, C.cyl(0.08, 0.08, 0.024, 16), [0, 1.4, Z + 0.025], [Math.PI / 2, 0, 0]); A(chest, Gl, C.sph(0.05, 10, 8), [0, 1.4, Z + 0.04], [0, 0, 0], [1, 1, 0.45]);
      for (let i = 0; i < 4; i++) A(chest, Ac, C.cone(0.012, 0.05, 4), [Math.sin(i * 1.571) * 0.1, 1.4 + Math.cos(i * 1.571) * 0.1, Z + 0.03], [0, 0, -i * 1.571], [1, 1, 0.5]); // compass points
      if (archer) { const rb = mat(TH.ribbon); A(chest, rb, strandGeo([[0.22, 1.6, 0.18], [0.12, 1.4, 0.34], [-0.12, 1.12, 0.33], [-0.26, 0.98, 0.16]], 0.05, 0.05, 0.25, 6, 10)); A(body, rb, C.sph(0.05, 8, 6), [-0.24, 0.98, 0.18]); A(body, rb, strandGeo([[0, 0, 0], [-0.02, -0.12, 0.03], [-0.04, -0.3, 0.02]], 0.04, 0.03, 0.3, 5, 6), [-0.24, 0.97, 0.18]); for (let i = 0; i < 3; i++) A(chest, Ac, C.sph(0.016, 6, 5), [0.08, 1.2 + i * 0.11, 0.33]); }
    } else if (f === 'glass') {
      if (cl) mantle(Pc); A(chest, Ac, lathe([[0.17, 1.62], [0.23, 1.65], [0.26, 1.74], [0.2, 1.77]], 22));
      A(chest, Gl, C.oct(0.07), [0, 1.4, Z + 0.045], [0, 0, Math.PI / 4], [1, 1, 0.45]); for (let i = 0; i < 4; i++) A(chest, Ac, C.cone(0.014, 0.08, 4), [Math.sin(i * 1.571 + 0.785) * 0.1, 1.4 + Math.cos(i * 1.571 + 0.785) * 0.1, Z + 0.035], [0, 0, -(i * 1.571 + 0.785)], [1, 1, 0.5]);
      if (fighter) ringOf(6, Math.PI * 0.6, Math.PI * 1.4, (a, i) => shard(A, chest, Gl, [Math.sin(a) * 0.32, 1.82 + (i % 2) * 0.06, Math.cos(a) * 0.28], 0.24 + (i % 2) * 0.1, [Math.cos(a) * -0.45, 0, Math.sin(a) * 0.45], 0.045));
      if (style === 'mage') { const ob = pivot(0, 1.25, 0); chest.add(ob); parts.orbit = ob; A(ob, Ac, C.tor(0.58, 0.008, 4, 40), [0, 0, 0], [Math.PI / 2 - 0.25, 0, 0.15], 1, true); for (let i = 0; i < 3; i++) { const a = i * 2.09; A(ob, i ? Gl : Ac, C.ico(0.045 + i * 0.012, 1), [Math.cos(a) * 0.58, Math.sin(a) * 0.14, Math.sin(a) * 0.56], [0, 0, 0], 1, true); } }
      if (style === 'cleric' && !parts.halo) { const halo = pivot(0, 2.14, -0.42); chest.add(halo); parts.halo = halo; halo.scale.setScalar(1.5); A(halo, Ac, C.tor(0.3, 0.02, 4, 32), [0, 0, 0], [0, 0, 0], 1, true); ringOf(8, 0, Math.PI * 1.75, (a, i) => A(halo, Gl, C.oct(i % 2 ? 0.04 : 0.062), [Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0], [0, 0, a], [1, 1.6, 0.5], true)); }
      if (archer) { const sc = mat(TH.ribbon); A(chest, sc, C.tor(0.15, 0.07, 8, 20), [0, 1.68, 0.01], [Math.PI / 2 + 0.15, 0, 0], [1.05, 1.1, 0.8]); const sp = pivot(0.06, 1.66, -0.15); chest.add(sp); parts.scarf = sp; A(sp, sc, strandGeo([[0, 0, 0], [0.04, -0.1, -0.08], [0.1, -0.32, -0.14], [0.14, -0.58, -0.12]], 0.06, 0.035, 0.3, 6, 8)); A(body, Gl, C.cap(0.022, 0.06, 6), [0.26, 0.93, 0.12], [0, 0, 0.2]); }
    } else if (f === 'cinder') {
      if (cl) { mantle(Pc); ringOf(7, Math.PI * 0.55, Math.PI * 1.45, (a, i) => A(chest, Gl, strandGeo([[0, 0, 0], [Math.sin(a) * 0.05, 0.1, Math.cos(a) * 0.04], [0, 0.2 + (i % 2) * 0.08, 0], [Math.sin(a) * -0.02, 0.3 + (i % 2) * 0.1, 0.02]], 0.06, 0.008, 0.45, 5, 7), [Math.sin(a) * 0.4, 1.7, Math.cos(a) * 0.36 - 0.04], [0, 0, -Math.sin(a) * 0.4], [1.5, 2.0, 1.5], true)); }
      else A(chest, P, lathe([[0.19, 1.6], [0.27, 1.62], [0.28, 1.71], [0.19, 1.75]], 20));
      ringOf(7, -1.15, 1.15, (a, i) => A(chest, Ac, C.cone(0.024, 0.1 + (3 - Math.abs(i - 3)) * 0.025, 6), [Math.sin(a) * 0.22, 1.7, Math.cos(a) * 0.19], [-0.3 * Math.cos(a), 0, 0.3 * Math.sin(a)])); // ash crown collar
      A(chest, Ac, C.tor(0.07, 0.016, 5, 16), [0, 1.39, Z + 0.03]); A(chest, Gl, flameGeo(), [0, 1.37, Z + 0.045], [0, 0, 0], [0.75, 0.75, 1]);
      if (archer) { const vs = pivot(0.06, 1.66, -0.15); chest.add(vs); parts.scarf = vs; const vm = mat(TH.ribbon); A(chest, vm, C.tor(0.15, 0.07, 8, 20), [0, 1.68, 0.01], [Math.PI / 2 + 0.15, 0, 0], [1.05, 1.1, 0.8]); for (const k of [0, 1]) A(vs, vm, strandGeo([[0, 0, 0], [0.04 - k * 0.06, -0.1, -0.08], [0.1 - k * 0.12, -0.32, -0.14], [0.14 - k * 0.14, -0.62 + k * 0.12, -0.12]], 0.06, 0.012, 0.3, 6, 8)); }
    }
  };
  const famShoulder = (arm, s, dome) => {
    const { P, A: Ac, G: Gl } = TM, f = TH.fam, cl = TH.kind === 'cloth', big = !cl && !(archer && s > 0);
    if (archer && s > 0 && f !== 'glass') { dome(P, 0.15); return; } // archers keep the draw arm light
    if (f === 'wyrm') { const horn = mat(TH.horn, { metal: true, rough: 0.45 });
      dome(cl ? Ac : P, big ? 0.23 : 0.18, big ? [1.15, 0.75, 1.05] : [1.1, 0.6, 1.05]); if (big) dome(Ac, 0.19, [1.12, 0.72, 1.05], -0.07);
      for (let i = 0; i < (big ? 3 : 2); i++) A(arm, horn, strandGeo([[0, 0, 0], [s * 0.05, 0.09, -0.03], [s * 0.06, 0.18 + i * 0.03, -0.13]], 0.04 - i * 0.006, 0.005, 1, 6, 6), [s * (0.1 + i * 0.045), 0.15 - i * 0.03, 0.06 - i * 0.07]);
      A(arm, Gl, C.oct(0.035), [s * 0.12, 0.1, 0.16], [0, 0, 0], [1, 1.3, 0.6]); }
    else if (f === 'tide') { dome(cl ? Ac : P, big ? 0.22 : 0.17, big ? [1.12, 0.78, 1.05] : [1.1, 0.6, 1.05]);
      A(arm, Ac, C.sph(big ? 0.15 : 0.12, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), [s * 0.14, 0.1, 0], [0, 0, -s * 1.1], [1, 0.32, 1]); for (let i = -2; i <= 2; i++) A(arm, Ac, C.cyl(0.008, 0.008, big ? 0.14 : 0.11, 4), [s * 0.17, 0.14, i * 0.05], [i * 0.3, 0, -s * 0.45]); // scallop shell ribs
      for (let i = 0; i < 2; i++) A(arm, Gl, strandGeo([[0, 0, 0], [s * 0.02, 0.06, 0.01], [s * 0.06, 0.1, -0.01], [s * 0.04, 0.16, 0.02]], 0.018, 0.006, 1, 5, 6), [s * 0.08, 0.16, -0.08 + i * 0.12], [0, 0, 0], 1, true); }
    else if (f === 'glass') { dome(Ac, big ? 0.21 : 0.17, big ? [1.12, 0.75, 1.05] : [1.1, 0.6, 1.05]); for (let i = 0; i < 4; i++) shard(A, arm, Gl, [s * (0.1 + i * 0.035), 0.16 + (i === 1 || i === 2 ? 0.06 : 0), -0.09 + i * 0.06], (big ? 0.34 : 0.2) + (i === 1 ? 0.12 : 0), [0.25 * (i - 1.5), 0, -s * (0.25 + i * 0.14)], big ? 0.055 : 0.04); if (big) A(arm, Ac, C.tor(0.21, 0.016, 4, 20), [s * 0.045, 0.02, 0], [Math.PI / 2, -s * 0.38, 0], [1.12, 1.05, 1]); }
    else if (f === 'cinder') { dome(cl ? Ac : P, big ? 0.23 : 0.17, big ? [1.18, 0.72, 1.08] : [1.1, 0.6, 1.05]); if (big) { dome(Ac, 0.18, [1.12, 0.7, 1.05], -0.07); A(arm, Ac, C.cone(0.045, 0.22, 7), [s * 0.12, 0.24, 0], [0, 0, -s * 0.5]); }
      for (let i = 0; i < 2; i++) A(arm, Gl, strandGeo([[0, 0, 0], [s * 0.04, 0.08, 0], [s * 0.02, 0.2, 0]], 0.045, 0.006, 0.45, 5, 6), [s * 0.12, 0.1, -0.04 + i * 0.08], [0, 0, -s * 0.4], 1, true); }
  };
  // ---- blue set: per-set shoulder silhouettes (ride the arm pivots) ----
  const themeShoulder = (arm, s) => {
    const { P, A: Ac, G: Gl, F } = TM, n = TH.name;
    const dome = (m, r, sc = [1.12, 0.78, 1.05], y = 0.04) => A(arm, m, C.sph(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), [s * 0.04, y, 0], [0, 0, -s * 0.38], sc);
    if (TH.pvp) { const L = TH.pvp, PP = PVP_PAL[L];
      if (L === 1) { if (s < 0) { dome(P, 0.18); A(arm, mat(0xc8a878), C.tor(0.12, 0.012, 4, 14), [s * 0.05, -0.04, 0], [Math.PI / 2, 0, 0]); } return; }
      const steel = Ac;
      dome(L === 4 ? P : steel, 0.2 + L * 0.012); A(arm, mat(PP.band), C.tor(0.2 + L * 0.012, 0.02, 5, 20), [s * 0.045, 0.02, 0], [Math.PI / 2, -s * 0.38, 0], [1.12, 1.05, 1]);
      if (L >= 3) { dome(steel, 0.18, [1.1, 0.78, 1.05], -0.06); A(arm, Ac, C.cone(0.04, 0.16 + (L - 3) * 0.1, 8), [s * 0.12, 0.2, 0], [0, 0, -s * 0.4]); }
      if (L === 4) { for (let i = 0; i < 3; i++) A(arm, Ac, shapeGeo('pw', (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.04, 0.12, 0.0, 0.26); q.quadraticCurveTo(0.08, 0.14, 0.09, 0.0); q.closePath(); }, 0.018, 0.006), [s * (0.16 + i * 0.04), 0.1 - i * 0.03, -0.06 + i * 0.06], [0, Math.PI / 2, -s * (0.6 + i * 0.25)]); A(arm, Gl, C.sph(0.035, 8, 6), [s * 0.1, 0.12, 0.17], [0, 0, 0], [1, 1, 0.6]); }
      return; }
    if (TH.fam) { famShoulder(arm, s, dome); return; }
    if (n === 'bark') { dome(P, 0.24); dome(P, 0.2, [1.1, 0.8, 1.05], -0.05); for (let i = 0; i < 3; i++) A(arm, F, strandGeo([[0, 0, 0], [s * 0.04, -0.03, 0], [s * 0.06, -0.12, 0]], 0.05, 0.015, 0.5, 5, 5), [s * 0.15, 0.1, -0.1 + i * 0.1], [0, 0, 0], 1, 'thin'); A(arm, Ac, strandGeo([[0, 0, 0], [s * 0.08, 0.16, -0.02], [s * 0.1, 0.34, -0.08], [s * 0.04, 0.48, -0.16]], 0.05, 0.012, 1, 6, 8), [s * 0.12, 0.12, -0.02]); A(arm, F, leafGeo(), [s * 0.2, 0.3, 0.0], [0, 0, -s * 0.6], [0.7, 0.7, 1]); }
    else if (n === 'molten') { dome(P, 0.24, [1.2, 0.7, 1.1]); dome(Ac, 0.19, [1.15, 0.7, 1.05], -0.06); for (let i = 0; i < 3; i++) { A(arm, Ac, C.cyl(0.035, 0.05, 0.26 + i * 0.06, 8), [s * (0.1 + i * 0.03), 0.24 + i * 0.03, -0.1 + i * 0.07], [0.25, 0, -s * 0.3]); A(arm, Gl, C.cyl(0.03, 0.03, 0.02, 8), [s * (0.1 + i * 0.03) + s * 0.04 * (1 + i * 0.2), 0.37 + i * 0.06, -0.06 + i * 0.07], [0.25, 0, -s * 0.3]); } A(arm, Gl, C.sph(0.045, 8, 6), [s * 0.13, 0.08, 0.17]); }
    else if (n === 'ice') { dome(P, 0.25); A(arm, F, C.tor(0.2, 0.04, 6, 18), [s * 0.04, -0.02, 0], [Math.PI / 2, -s * 0.38, 0], [1.1, 1.05, 1]); shard(A, arm, Gl, [s * 0.15, 0.3, 0.0], 0.46, [0, 0, -s * 0.35], 0.07); shard(A, arm, Gl, [s * 0.22, 0.2, 0.1], 0.28, [0.4, 0, -s * 0.8], 0.05); shard(A, arm, Gl, [s * 0.2, 0.2, -0.1], 0.3, [-0.4, 0, -s * 0.7], 0.05); }
    else if (n === 'dawn') { dome(Ac, 0.2); A(arm, P, C.sph(0.17, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), [s * 0.06, -0.06, 0], [0, 0, -s * 0.6], [1.1, 0.7, 1.05]); A(arm, Gl, C.sph(0.035, 8, 6), [s * 0.12, 0.13, 0.08]); }
    else if (n === 'emberlight') { dome(Ac, 0.19); for (let i = -1; i <= 1; i++) A(arm, Gl, strandGeo([[0, 0, 0], [s * 0.03, 0.08, 0], [0, 0.16 + (i === 0 ? 0.06 : 0), 0]], 0.04, 0.006, 0.45, 5, 6), [s * 0.12, 0.14, i * 0.08], [0, 0, -s * 0.3], 1, true); }
    else if (n === 'aurora') { dome(Ac, 0.19); shard(A, arm, Gl, [s * 0.12, 0.2, 0.04], 0.2, [0.2, 0, -s * 0.4], 0.04); shard(A, arm, Gl, [s * 0.16, 0.14, -0.08], 0.14, [-0.3, 0, -s * 0.7], 0.035); }
    else if (n === 'wind') { const big = s < 0; for (let i = 0; i < (big ? 6 : 3); i++) A(arm, F, strandGeo([[0, 0, 0], [s * 0.06, 0.0, -0.02], [s * 0.16, -0.12, -0.03], [s * 0.2, -0.26, 0]], 0.05, 0.01, 0.25, 6, 7), [s * 0.04, 0.12 - i * 0.04, -0.12 + i * 0.05], [0.2 * (i - 2), 0, 0], 1, 'thin'); if (big) A(arm, Ac, C.tor(0.06, 0.012, 4, 12), [s * 0.08, 0.1, 0.02], [0, s * 1.3, 0]); }
    else if (n === 'ash') { if (s < 0) { A(arm, Ac, C.sph(0.15, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), [s * 0.05, 0.05, 0], [0, 0, -s * 0.4], [1.1, 0.9, 1.15]); for (let i = 0; i < 3; i++) A(arm, Ac, C.cone(0.025, 0.14, 6), [s * (0.08 + i * 0.04), 0.17 - i * 0.03, -0.06 + i * 0.06], [0, 0, -s * (0.5 + i * 0.3)]); } else dome(P, 0.15); }
    else if (n === 'frostfang') { dome(P, 0.16); }
    else if (n === 'spark') { dome(Ac, 0.17, [1.1, 0.6, 1.05]); A(arm, Gl, boltGeo(), [s * 0.14, 0.15, 0], [0, s * Math.PI / 2, -s * 0.3], [0.9, 0.9, 1]); }
    else if (n === 'pyre') { dome(Ac, 0.17, [1.1, 0.6, 1.05]); for (let i = 0; i < 2; i++) A(arm, Gl, strandGeo([[0, 0, 0], [s * 0.04, 0.08, 0], [s * 0.02, 0.2, 0]], 0.045, 0.006, 0.45, 5, 6), [s * 0.12, 0.1, -0.04 + i * 0.08], [0, 0, -s * 0.4], 1, true); }
    else if (n === 'glacial') { dome(Ac, 0.17, [1.1, 0.6, 1.05]); for (let i = 0; i < 3; i++) shard(A, arm, Gl, [s * (0.1 + i * 0.04), 0.14 + (i === 1 ? 0.06 : 0), -0.06 + i * 0.06], 0.18 + (i === 1 ? 0.08 : 0), [0, 0, -s * (0.3 + i * 0.15)], 0.035); }
  };
  // ---- torso (by TOP grade, flavoured by class) ----
  const torsoProf = {
    fighter: [[0.25, 0.8], [0.28, 0.9], [0.26, 1.02], [0.31, 1.18], [0.36, 1.36], [0.36, 1.48], [0.28, 1.6], [0.11, 1.68]],
    cleric: [[0.26, 0.82], [0.26, 0.96], [0.24, 1.04], [0.29, 1.2], [0.33, 1.38], [0.33, 1.48], [0.26, 1.6], [0.1, 1.67]],
    archer: [[0.25, 0.82], [0.25, 0.95], [0.22, 1.04], [0.27, 1.2], [0.31, 1.38], [0.31, 1.48], [0.24, 1.6], [0.1, 1.67]],
    mage: [[0.25, 0.82], [0.24, 0.98], [0.22, 1.04], [0.27, 1.2], [0.3, 1.38], [0.3, 1.48], [0.24, 1.6], [0.1, 1.67]],
    npc: [[0.27, 0.82], [0.28, 0.98], [0.27, 1.04], [0.31, 1.2], [0.34, 1.38], [0.33, 1.48], [0.26, 1.6], [0.1, 1.67]],
  }[(gm && TOP.m === 'base') ? 'npc' : style].map(([r, y]) => [r * build * (y > 1.25 ? shoulderW : y > 0.95 && y < 1.15 ? (fem ? 0.93 : 1.03) : 1), y]);
  const fullPlate = fighter && (TOP.m === 'plate' || TOP.m === 'set') && !TOP.legacy;
  const hiT = (TOP.T ?? 0) >= 7 ? 3 : 2, topB = (TOP.T ?? 0) >= 5 ? 0.07 : 0; // white tiers 5..8: richer embroidery / tooling
  const plateC = TOP.m === 'set' ? topC : steelFor(TOP, topC);
  const tPlate = TH && fighter ? TM.P : tmat(plateTex(archer && TOP.m === 'plate' ? steelFor(TOP, 0x8a9aa8) : plateC, TOP.m === 'set' ? trimC : trimFor(TOP), Math.max(1, ot)), { metal: true });
  const torsoM = (() => {
    if (TH) return TM.P;
    switch (TOP.m) {
      case 'base': return tmat(clothTex(topBase, darken(topBase, 0.75), 0.06, false, 0));
      case 'hide': return caster ? tmat(clothTex(mix(0xb8a888, topC, 0.25), 0x7a6040, 0.08, false, 0)) : tmat(leatherTex(topLeatherC, 0, true));
      case 'studded': return caster ? tmat(quiltTex(mix(topC, 0xd8c8a8, 0.3), trimFor(TOP))) : tmat(leatherTex(topLeatherC, 1, true));
      case 'mail': return fighter || style === 'cleric' ? tmat(mailTex(STEEL)) : archer ? tmat(scaleTex(mix(LEATH, topC, 0.45), 0x3a2416)) : tmat(clothTex(topC, trimC, 0.1, true, 2));
      case 'plate': return fighter ? tPlate : archer ? tmat(leatherTex(topLeatherC, hiT >= 3 ? 3 : 2, true)) : tmat(clothTex(topC, trimC, 0.1, true, hiT, topB));
      default: return TOP.legacy ? tmat(clothTex(topC, trimC, 0.1, false, 0)) : fighter ? tPlate : archer ? tmat(leatherTex(darken(topC, 0.9), ot, true)) : tmat(clothTex(topC, trimC, 0.1, true, ot, 0));
    }
  })();
  A(chest, torsoM, torsoGeo(torsoProf, fem));
  const baseBelt = (r, kind) => { // belt band + buckle + pouch, sculpted
    const bm = kind === 'rope' ? rope : kind === 'gold' ? otGold : darkLeather;
    A(body, bm, lathe([[r, 1.0], [r + 0.014, 1.02], [r + 0.014, 1.05], [r, 1.07]], 26), [0, 0, 0], [0, 0, 0], [1, 1, 0.9]);
    if (kind === 'rope') { A(body, rope, strandGeo([[0, 0, 0], [0.02, -0.08, 0.02], [0.01, -0.18, 0.0]], 0.014, 0.01, 1, 5, 5), [0.1, 1.02, r * 0.9 - 0.01]); A(body, rope, C.sph(0.025, 8, 6), [0.1, 1.03, r * 0.9]); }
    else { A(body, kind === 'gold' ? gem : gold, plaque(0.11, 0.085, 0.018), [0, 1.035, r * 0.9 + 0.008]); if (kind !== 'gold') A(body, darkLeather, plaque(0.05, 0.035, 0.02), [0, 1.035, r * 0.9 + 0.012]);
      if (kind !== 'gold') A(body, bm, strandGeo([[0, 0, 0], [0.012, -0.035, 0.008], [0.016, -0.085, 0.002]], 0.017, 0.015, 0.3, 4, 4), [0.075, 1.03, r * 0.9 + 0.012]); // belt tongue
      for (const a of [-1.05, 1.05, 2.3, -2.3]) A(body, kind === 'gold' ? otGold : studM, C.sph(0.012, 6, 4), [Math.sin(a) * (r + 0.016), 1.035, Math.cos(a) * (r + 0.016) * 0.9]); } // rivets
  };
  const pouch = (x, z, ry, m = leather) => { A(body, m, C.sph(0.07, 10, 8), [x, 0.95, z], [0, ry, 0], [1, 1.05, 0.65]); A(body, m, C.sph(0.072, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.45), [x, 0.97, z], [0, ry, 0], [1.05, 0.6, 0.72]); A(body, gold, C.sph(0.013, 6, 5), [x + Math.sin(ry) * 0.05, 0.96, z + Math.cos(ry) * 0.05]); };
  const tabard = (m, len = 0.5, back = false) => { A(body, m, panel(0.31, 1.0 - len, 0.29 * build, 1.0, 0, 0.75, 8)); if (back) A(body, m, panel(0.31, 1.0 - len * 0.85, 0.29 * build, 1.0, Math.PI, 0.75, 8)); };
  const furCollar = () => { for (let i = 0; i < 11; i++) { const a = (i / 11) * Math.PI * 2; A(chest, mat(0xd8c4a0), strandGeo([[0, 0, 0], [Math.sin(a) * 0.05, 0.03, Math.cos(a) * 0.04], [Math.sin(a) * 0.1, -0.04, Math.cos(a) * 0.08]], 0.055, 0.012, 0.6, 5, 5), [Math.sin(a) * 0.15, 1.66, Math.cos(a) * 0.12], [0, 0, 0], 1, 'thin'); } };
  const robeSkirt = (m, len, open) => { // caster skirt; len: bottom height
    const sp = [[0.5, len], [0.48, len + 0.08], [0.39, Math.max(len + 0.12, 0.5)], [0.31, 0.9], [0.27, 1.04]].map(([r, y], i) => [r * build * (i < 3 ? (1 - Math.max(0, len - 0.04) * 0.5) : 1), y]);
    if (open) { A(body, m, lathe(sp, 30, 0.42, Math.PI * 2 - 0.84)); A(body, open, lathe(sp.map(([r, y]) => [r * 0.96, y]), 16, -0.5, 1.0)); }
    else A(body, m, lathe(sp, 30));
  };
  robed = false; let bellM = null, gloveM = null, sleeveKind = 'short', sleeveM = tmat(clothTex(topBase, darken(topBase, 0.75), 0.15, false, 0)), beltKind = 'leather';
  if (TOP.legacy) { // NPCs / monster bipeds: keep their simple clothing
    robed = npc && look.robe && role !== 'smith' && role !== 'farmer';
    if (robed) robeSkirt(tmat(clothTex(topC, trimC, 0.14, true, look.trim != null ? 1 : 0), { side: THREE.DoubleSide }), 0.04);
    sleeveKind = robed || role === 'traveler' ? 'bell' : 'long'; sleeveM = tmat(clothTex(topC, trimC, 0.2, false, 0));
    if (look.shoulders && !look.monster) for (const s of [-1, 1]) A(chest, mat(topC, { metal: true }), C.sph(0.2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), [s * 0.45, 1.6, 0], [0, 0, -s * 0.4], [1.1, 0.78, 1]);
  } else if (TOP.m === 'base') {
    A(chest, sleeveM, lathe([[0.1, 1.64], [0.15, 1.68], [0.12, 1.71]], 18)); // collar
    beltKind = gm ? 'rope' : 'leather';
  } else if (TOP.m === 'hide') {
    beltKind = 'rope';
    if (caster) { robeSkirt(tmat(clothTex(mix(0xb8a888, topC, 0.25), 0x7a6040, 0.1, false, 0), { side: THREE.DoubleSide }), 0.42); sleeveKind = 'long'; sleeveM = tmat(clothTex(mix(0xb8a888, topC, 0.25), 0x7a6040, 0.12, false, 0)); A(chest, mat(0x7a5a3a), C.tor(0.15, 0.008, 4, 16), [0, 1.62, 0.05], [Math.PI / 2 + 0.5, 0, 0]); A(chest, mat(0x8a6a4a), style === 'cleric' ? C.oct(0.035) : C.sph(0.03, 8, 6), [0, 1.48, 0.27]); }
    else { furCollar(); sleeveKind = 'none'; A(chest, tmat(leatherTex(topLeatherC, 0)), C.sph(0.17, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), [-0.44, 1.6, 0], [0, 0, 0.42], [1.1, 0.7, 1.05]); for (let i = 0; i < 4; i++) { const a = -1.2 + i * 0.8; A(body, tmat(leatherTex(topLeatherC, 0)), panel(0.3, 0.68, 0.27, 1.0, a, 0.7, 5)); } }
    gloveM = null; parts.wraps = true;
  } else if (TOP.m === 'studded') {
    if (caster) { robeSkirt(tmat(quiltTex(mix(topC, 0xd8c8a8, 0.3), trimFor(TOP)), { side: THREE.DoubleSide }), 0.06); sleeveKind = 'bell'; sleeveM = tmat(clothTex(mix(topC, 0xd8c8a8, 0.3), trimFor(TOP), 0.2, TOP.green, TOP.green ? 1 : 0)); A(chest, tmat(clothTex(mix(topC, 0xd8c8a8, 0.15), trimFor(TOP), 0.3, false, 0), { side: THREE.DoubleSide }), lathe([[0.16, 1.7], [0.28, 1.64], [0.36, 1.56], [0.39, 1.5]], 24)); }
    else {
      sleeveKind = 'leather'; sleeveM = tmat(leatherTex(topLeatherC, 1)); gloveM = darkLeather;
      for (let r = 0; r < 2; r++) for (let i = -2; i <= 2; i++) A(chest, studM, C.sph(0.016, 6, 5), [i * 0.07, 1.3 + r * 0.1, 0.3 - Math.abs(i) * 0.02]);
      for (const s of [-1, 1]) A(chest, tmat(leatherTex(topLeatherC, 1)), C.sph(0.18, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), [s * 0.45, 1.6, 0], [0, 0, -s * 0.42], [1.1, 0.72, 1.05]);
      for (let i = 0; i < 6; i++) { const a = -1.5 + i * 0.6; A(body, tmat(leatherTex(mix(LEATH, topC, 0.3), 1)), panel(0.31, 0.62, 0.275, 1.0, a, 0.52, 5)); }
      if (fighter) A(chest, darkLeather, strandGeo([[-0.2, 1.62, 0.2], [0.0, 1.35, 0.32], [0.22, 1.05, 0.27]], 0.025, 0.025, 0.3, 5, 8));
    }
  } else if (TOP.m === 'mail') {
    if (fighter || style === 'cleric') {
      A(body, tmat(mailTex(STEEL), { side: THREE.DoubleSide }), lathe([[0.36, 0.6], [0.33, 0.8], [0.29, 1.0]], 24)); // mail skirt
      const sc = tmat(crestTex(topC, trimFor(TOP), fighter ? 'sword' : 'sun', TOP.green ? 1 : 0));
      if (style === 'cleric') robeSkirt(tmat(clothTex(topC, trimC, 0.14, true, 1), { side: THREE.DoubleSide }), 0.06);
      tabard(sc, fighter ? 0.48 : 0.62, true);
      A(chest, tmat(clothTex(topC, trimFor(TOP), 0.0, false, 0)), panel(0.33, 1.05, 0.355, 1.45, 0, 1.0, 8)); // surcoat chest
      for (const s of [-1, 1]) { A(chest, tmat(plateTex(STEEL, 0x8a8a90, 0), { metal: true }), C.sph(0.19, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), [s * 0.45, 1.6, 0], [0, 0, -s * 0.4], [1.1, 0.72, 1.05]); A(chest, studM, C.tor(0.185, 0.012, 4, 20), [s * 0.455, 1.59, 0], [Math.PI / 2, -s * 0.4, 0], [1.1, 1.05, 1]); }
      sleeveKind = style === 'cleric' ? 'bell' : 'mail'; sleeveM = style === 'cleric' ? tmat(clothTex(topC, trimC, 0.2, true, 1)) : tmat(mailTex(STEEL)); gloveM = darkLeather;
    } else if (archer) {
      sleeveKind = 'leather'; sleeveM = tmat(leatherTex(topLeatherC, 1)); gloveM = darkLeather;
      A(chest, tmat(leatherTex(topLeatherC, 1)), C.sph(0.19, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), [-0.45, 1.6, 0], [0, 0, 0.42], [1.1, 0.75, 1.05]);
      A(chest, tmat(scaleTex(mix(LEATH, topC, 0.45), 0x3a2416)), C.sph(0.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [-0.47, 1.52, 0], [0, 0, 0.7], [1.1, 0.7, 1.05]);
      for (let i = 0; i < 6; i++) { const a = -1.5 + i * 0.6; A(body, tmat(scaleTex(mix(LEATH, topC, 0.45), 0x3a2416)), panel(0.31, 0.62, 0.275, 1.0, a, 0.52, 5)); }
    } else { // mage: closed embroidered robe with a layered overskirt and short capelet
      robeSkirt(tmat(clothTex(topC, trimC, 0.12, true, 1, 0.06), { side: THREE.DoubleSide }), 0.03);
      A(body, tmat(clothTex(darken(topC, 0.75), trimC, 0.2, true, 1), { side: THREE.DoubleSide }), lathe([[0.42, 0.5], [0.36, 0.7], [0.29, 0.98], [0.275, 1.04]], 26));
      A(chest, tmat(clothTex(darken(topC, 0.8), trimC, 0.35, false, 1), { side: THREE.DoubleSide }), lathe([[0.15, 1.69], [0.27, 1.64], [0.34, 1.57], [0.36, 1.53]], 24));
      sleeveKind = 'bell'; sleeveM = tmat(clothTex(topC, trimC, 0.2, true, 1)); beltKind = 'sash';
    }
  } else if (TOP.m === 'plate' && !fighter) {
    if (style === 'cleric') { // plate over robe
      robeSkirt(tmat(clothTex(topC, trimC, 0.14, true, hiT), { side: THREE.DoubleSide }), 0.04);
      A(chest, tPlate, torsoGeo(torsoProf.map(([r, y]) => [y > 1.0 && y < 1.62 ? r + 0.02 : r, y]).filter(([, y]) => y > 1.0 && y < 1.62), fem, 22));
      const stole = tmat(stoleTex(trimC, 0xffffff, 1)); for (const s of [-1, 1]) A(body, stole, strandGeo([[s * 0.13, 1.04, 0.3], [s * 0.13, 0.72, 0.38], [s * 0.14, 0.3, 0.46]], 0.055, 0.05, 0.15, 8, 8));
      for (const s of [-1, 1]) { A(chest, tPlate, C.sph(0.2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), [s * 0.45, 1.6, 0], [0, 0, -s * 0.4], [1.12, 0.75, 1.05]); A(chest, otGold, C.tor(0.196, 0.014, 4, 20), [s * 0.455, 1.59, 0], [Math.PI / 2, -s * 0.4, 0], [1.12, 1.05, 1]); }
      sleeveKind = 'bell'; sleeveM = tmat(clothTex(topC, trimC, 0.2, true, hiT)); gloveM = tPlate;
    } else if (archer) { // leather with plate guards
      sleeveKind = 'leather'; sleeveM = tmat(leatherTex(topLeatherC, 2)); gloveM = darkLeather;
      A(chest, tPlate, torsoGeo([[0.0, 1.16], [0.24, 1.2], [0.33, 1.36], [0.3, 1.52], [0.0, 1.55]], fem, 18), [0, 0, 0.03], [0, 0, 0], [1.02, 1, 1.05]); A(chest, otGold, lathe([[0.2, 1.62], [0.24, 1.6], [0.25, 1.65], [0.16, 1.72]], 20));
      A(chest, tPlate, C.sph(0.2, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), [-0.45, 1.6, 0], [0, 0, 0.42], [1.12, 0.75, 1.05]);
      A(chest, otGold, C.tor(0.195, 0.012, 4, 18), [-0.455, 1.59, 0], [Math.PI / 2, 0.42, 0], [1.12, 1.05, 1]);
      for (let i = 0; i < 6; i++) { const a = -1.5 + i * 0.6; A(body, tmat(leatherTex(mix(LEATH, topC, 0.45), 2)), panel(0.31, 0.6, 0.275, 1.0, a, 0.52, 5)); }
    } else { // mage: ornate robe with metal collar and crystals
      robeSkirt(tmat(clothTex(darken(topC, 0.85), trimC, 0.18, true, hiT, 0, true), { side: THREE.DoubleSide }), 0.03, tmat(clothTex(lighten(topC, 0.25), trimC, 0.12, true, hiT)));
      A(chest, tmat(clothTex(darken(topC, 0.8), trimC, 0.25, true, 2), { side: THREE.DoubleSide }), lathe([[0.15, 1.69], [0.28, 1.63], [0.4, 1.5], [0.43, 1.42]], 24));
      A(chest, otGold, lathe([[0.13, 1.62], [0.2, 1.66], [0.25, 1.78], [0.26, 1.8]], 22, Math.PI * 0.4, Math.PI * 1.2));
      const cr = mat(lighten(trimC, 0.3), { emissive: trimC, ei: 0.8 }); for (const s of [-1, 1]) { A(chest, otGold, C.sph(0.15, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), [s * 0.44, 1.62, 0], [0, 0, -s * 0.45], [1.1, 0.55, 1.05]); A(chest, cr, C.oct(0.07), [s * 0.47, 1.74, 0.02], [0, 0, s * 0.3], [0.7, 1.7, 0.7]); } A(chest, cr, C.oct(0.05), [0, 1.45, 0.3], [0, 0, 0], [1, 1.4, 0.6]);
      sleeveKind = 'bell'; sleeveM = tmat(clothTex(topC, trimC, 0.2, true, hiT)); beltKind = 'gold';
    }
  }
  if (fullPlate) { // fighter plate & blue sets: breastplate, gorget, lames, curved tassets, chest gem
    A(chest, tPlate, torsoGeo([[0.0, 1.13], [0.2, 1.17], [0.29, 1.34], [0.25, 1.5], [0.0, 1.54]], false, 20), [0, 0, 0.03], [0, 0, 0], [1.06 * build, 1, 1.1]);
    A(chest, otGold, lathe([[0.2, 1.62], [0.24, 1.6], [0.26, 1.66], [0.16, 1.74]], 22));
    for (let i = 0; i < 3; i++) A(body, i === 1 ? otGold : tPlate, lathe([[0.27 * build, 0.96 + i * 0.065], [0.29 * build, 0.985 + i * 0.065], [0.28 * build, 1.01 + i * 0.065]], 24), [0, 0, 0], [0, 0, 0], [1, 1, 0.9]);
    const nt = ot >= 2 ? 6 : 4;
    for (let i = 0; i < nt; i++) { const a = -1.2 + i * (2.4 / (nt - 1)); A(body, tPlate, panel(0.34, 0.58, 0.29, 0.94, a, 2.4 / nt * 0.95, 5)); A(body, otGold, panel(0.345, 0.58, 0.335, 0.62, a, 2.4 / nt * 0.95, 5)); }
    if (TH) themeTorso();
    else {
      if (ot >= 1 || TOP.t >= 4) { A(chest, otGold, C.tor(0.06, 0.014, 5, 16), [0, 1.38, 0.33]); A(chest, gem, C.sph(0.05, 12, 10), [0, 1.38, 0.33], [0, 0, 0], [1, 1, 0.6]); }
      if (ot >= 2) for (const s of [-1, 1]) A(chest, otGold, strandGeo([[0, 0, 0], [s * 0.1, 0.06, 0.02], [s * 0.2, 0.05, -0.02]], 0.02, 0.008, 0.6, 5, 6), [s * 0.06, 1.4, 0.32]);
      if (ot >= 1) tabard(tmat(crestTex(darken(look.cape ?? topC, 0.85), trimC, 'sword', ot)), 0.55);
    }
    sleeveKind = 'plate'; sleeveM = tPlate; gloveM = TH ? TM.P : tmat(plateTex(darken(plateC, 0.85), trimC, Math.max(1, ot)), { metal: true });
  }
  if (TOP.m === 'set' && !fighter && TH) { // blue sets for the lighter classes: shared base + unique per-set pieces
    if (archer) {
      sleeveKind = 'leather'; sleeveM = TM.P; gloveM = darkLeather;
      for (let i = 0; i < 6; i++) { const a = -1.5 + i * 0.6; A(body, TM.P, panel(0.31, 0.6, 0.275, 1.0, a, 0.52, 5)); }
    } else if (style === 'cleric') { robeSkirt(TM.Pc, 0.04); sleeveKind = 'bell'; sleeveM = TM.P; bellM = TM.Pc; gloveM = tmat(leatherTex(0xe8e0d0, 0)); }
    else { robeSkirt(TM.Pc, 0.03); sleeveKind = 'bell'; sleeveM = TM.P; bellM = TM.Pc; beltKind = 'sash'; }
    themeTorso();
  }
  robed = robed || (caster && !TOP.legacy && TOP.m !== 'base' && !(TOP.m === 'hide'));
  if (TOP.m === 'plate' && (TOP.T ?? 0) >= 6 && (archer || style === 'cleric')) { const z = archer ? 0.36 : 0.345; A(chest, otGold, C.tor(0.05, 0.012, 5, 16), [0, 1.42, z]); A(chest, gem, C.sph(0.04, 10, 8), [0, 1.42, z], [0, 0, 0], [1, 1, 0.6]); }
  if (TOP.m === 'plate' && (TOP.T ?? 0) >= 8 && beltKind === 'leather') beltKind = 'gold';
  if (TOP.m === 'plate' && (TOP.T ?? 0) >= 7 && (archer || style === 'mage')) { // T7+: trimmed shoulder mantle (archer: short, left side cut for the bow string)
    const mm = tmat(clothTex(archer ? mix(topC, 0x2a1a10, 0.35) : darken(topC, 0.7), trimC, 0.3, true, 3), { side: THREE.DoubleSide });
    A(chest, mm, lathe([[0.15, 1.71], [0.28, 1.65], [0.4, 1.52], [0.44, archer ? 1.46 : 1.4]], 24, archer ? 0.9 : 0, archer ? Math.PI * 2 - 1.5 : Math.PI * 2));
    A(chest, otGold, C.tor(0.05, 0.014, 5, 14), [archer ? 0.16 : 0, 1.6, 0.25]); A(chest, gem, C.oct(0.03), [archer ? 0.16 : 0, 1.6, 0.27], [0, 0, 0], [1, 1.3, 0.6]);
  }
  // archer kit: quiver always, scarf from tier 1
  if (archer) {
    const qv = pivot(-0.1, 1.3, -0.3); qv.rotation.z = 0.45; chest.add(qv);
    A(qv, TOP.m === 'base' || TOP.m === 'hide' ? tmat(leatherTex(HIDE, 0)) : leather, lathe([[0.09, -0.3], [0.11, -0.28], [0.115, 0.0], [0.115, 0.24], [0.13, 0.27]], 14));
    const qg = TOP.lv >= 2 ? otGold : darkLeather; A(qv, qg, C.tor(0.115, 0.012, 4, 14), [0, 0.2, 0], [Math.PI / 2, 0, 0]); A(qv, qg, C.tor(0.115, 0.012, 4, 14), [0, -0.2, 0], [Math.PI / 2, 0, 0]);
    const fl = mat(ot >= 3 ? 0x8ad8ff : ot >= 2 ? 0xffd25a : 0xd02a2a);
    for (let i = 0; i < 5; i++) { const ax = -0.06 + i * 0.03, az = (i % 2) * 0.03 - 0.015; A(qv, mat(0xd8c8a0), C.cyl(0.009, 0.009, 0.3, 4), [ax, 0.36, az]); A(qv, fl, C.box(0.006, 0.1, 0.05), [ax, 0.45, az], [0, i * 0.6, 0], 1, true); }
    if (TOP.lv >= 1 && !TH) {
      const scarfC = ot >= 2 ? trimC : mix(topC, 0xd83a2a, 0.65), scarfM = tmat(clothTex(scarfC, darken(scarfC, 0.7), 0.15, false, 0));
      A(chest, scarfM, C.tor(0.15, 0.075, 8, 20), [0, 1.68, 0.01], [Math.PI / 2 + 0.15, 0, 0], [1.05, 1.1, 0.8]); A(chest, scarfM, strandGeo([[0, 0, 0], [0.04, -0.08, 0.04], [0.08, -0.22, 0.02]], 0.06, 0.04, 0.35, 6, 6), [0.08, 1.64, 0.2]);
      const sc = pivot(0.06, 1.66, -0.15); chest.add(sc); parts.scarf = sc;
      A(sc, scarfM, strandGeo([[0, 0, 0], [0.04, -0.1, -0.08], [0.1, -0.32, -0.14], [0.14, -0.58, -0.12]], 0.06, 0.035, 0.3, 6, 8));
      A(sc, scarfM, strandGeo([[0, 0, 0], [-0.02, -0.08, -0.06], [-0.04, -0.26, -0.1], [-0.02, -0.46, -0.06]], 0.055, 0.03, 0.3, 6, 8));
    }
    if (!(TOP.m === 'set')) A(chest, darkLeather, strandGeo([[0.2, 1.62, 0.21], [0.0, 1.35, 0.33], [-0.22, 1.05, 0.28]], 0.022, 0.022, 0.3, 5, 8));
  }
  // ---- townsfolk details ----
  if (look.apron) { const hm = pivot(0.27, 0.95, 0.1); hm.rotation.set(0.1, 0, 0.15); body.add(hm); A(hm, mat(0x6d4c2f), C.cyl(0.022, 0.022, 0.42, 6), [0, -0.12, 0]); A(hm, mat(0x8a8a92, { metal: true }), C.cyl(0.05, 0.05, 0.16, 10), [0, 0.1, 0], [0, 0, Math.PI / 2]); const ap = tmat(leatherTex(0x8a5a32, 1)); A(body, ap, panel(0.36, 0.45, 0.3, 1.05, 0, 1.3, 8)); A(chest, ap, panel(0.32, 1.05, 0.29, 1.5, 0, 1.1, 8)); A(chest, darkLeather, strandGeo([[0.12, 1.5, 0.28], [0.13, 1.66, 0.12], [0.05, 1.72, -0.05]], 0.02, 0.02, 0.3, 4, 5)); A(chest, darkLeather, strandGeo([[-0.12, 1.5, 0.28], [-0.13, 1.66, 0.12], [-0.05, 1.72, -0.05]], 0.02, 0.02, 0.3, 4, 5)); }
  if (role === 'farmer' || role === 'keeper') { // vest
    const vestC = role === 'farmer' ? 0x4a6a9a : 0x5a2a2a, vest = tmat(clothTex(vestC, darken(vestC, 0.6), 0.08, false, 0));
    A(chest, vest, torsoGeo(torsoProf.slice(1, 6).map(([r, y]) => [r + 0.014, y]), fem, 24));
    for (let i = 0; i < 3; i++) A(chest, goldTrim, C.sph(0.018, 6, 6), [0.03, 1.12 + i * 0.1, 0.3]);
  }
  if (role === 'keeper') { const bk = pivot(0.3, 1.0, 0.1); bk.rotation.set(0, 0.5, -0.1); body.add(bk); A(bk, mat(0x7a3a1a), C.rbox(0.06, 0.26, 0.2, 0.025)); A(bk, mat(0xf5ecd0), C.box(0.05, 0.24, 0.185), [0.006, 0, 0]); }
  if (role === 'traveler') { const bp = pivot(0, 1.3, -0.33); chest.add(bp); A(bp, tmat(leatherTex(0x7a5030, 1)), C.sph(0.24, 14, 10), [0, 0, -0.04], [0, 0, 0], [0.95, 1.05, 0.55]); A(bp, mat(0x3a6a3a), C.cyl(0.08, 0.08, 0.5, 10), [0, 0.28, -0.04], [0, 0, Math.PI / 2]); A(bp, darkLeather, strandGeo([[0.14, 0.26, 0.05], [0.16, 0.0, 0.1], [0.14, -0.22, 0.06]], 0.025, 0.025, 0.3, 4, 5)); A(bp, darkLeather, strandGeo([[-0.14, 0.26, 0.05], [-0.16, 0.0, 0.1], [-0.14, -0.22, 0.06]], 0.025, 0.025, 0.3, 4, 5)); }
  if (role === 'healer') { const ap = mat(0xffffff); A(body, ap, panel(0.34, 0.5, 0.3, 1.02, 0, 1.0, 8)); A(body, mat(trimC), plaque(0.11, 0.035, 0.01), [0, 0.86, 0.36], [-0.12, 0, 0]); A(body, mat(trimC), plaque(0.035, 0.11, 0.01), [0, 0.86, 0.36], [-0.12, 0, 0]); }
  if (role === 'jeweler' || role === 'seer') { A(chest, goldTrim, C.tor(0.17, 0.012, 4, 24), [0, 1.62, 0.04], [Math.PI / 2 + 0.35, 0, 0]); A(chest, mat(role === 'seer' ? 0x8ad8ff : 0xd83aa8, { emissive: role === 'seer' ? 0x4ac8ff : 0xb02a8a, ei: 0.8 }), C.oct(0.045), [0, 1.48, 0.29], [0, 0, 0], [1, 1.3, 0.6]); }
  if (role === 'ranger' || role === 'seer') { // travelling cloak
    const ck = mix(topC, 0x2a2a2a, 0.25);
    const cp = new THREE.Group(); cp.position.set(0, 1.64, -0.24); chest.add(cp); parts.cape = cp;
    parts.capeLow = addCape(K, cp, tmat(clothTex(ck, darken(ck, 0.6), 0.06, false, 0), { side: THREE.DoubleSide }), 0.74, role === 'seer' ? 1.55 : 1.3, 'npc');
  }
  // belt + buckle + pouches
  const beltR = (robed && style !== 'npc' ? 0.27 : fullPlate ? 0.29 : 0.28) * build;
  if (beltKind === 'sash') { const sc = TH ? (TH.name === 'glacial' ? 0x6aa8d8 : TH.name === 'pyre' ? 0xe8a83a : 0xf2c040) : trimC; A(body, tmat(clothTex(sc, darken(sc, 0.6), 0, false, 0)), lathe([[0.26, 0.98], [0.275, 1.0], [0.275, 1.08], [0.258, 1.1]], 26)); for (const [x, rz, l] of [[0.12, -0.1, 0.45], [0.18, -0.25, 0.36]]) A(body, mat(sc), strandGeo([[0, 0, 0], [0.01, -0.15, 0.03], [0.02, -l, 0.02]], 0.045, 0.035, 0.3, 5, 6), [x, 1.0, 0.27], [0, 0, rz]); }
  else baseBelt(beltR, beltKind);
  if (!fullPlate && style !== 'mage' && TOP.m !== 'base') pouch(0.24 * build, 0.14, 0.6, TOP.m === 'hide' ? tmat(leatherTex(HIDE, 0)) : leather);
  if (archer || (fullPlate && ot >= 2) || (style === 'mage' && TOP.m === 'hide')) pouch(-0.24 * build, 0.13, -0.6, leather);
  if (role === 'guard' || role === 'quartermaster') { // sheathed sword at the hip
    const sh = pivot(-0.3, 0.95, 0.02); sh.rotation.set(0.25, 0, 0.12); body.add(sh);
    A(sh, darkLeather, lathe([[0.012, -0.76], [0.035, -0.7], [0.04, -0.3], [0.04, 0.0]], 10), [0, 0, 0], [0, 0, 0], [1, 1, 0.45]); A(sh, gold, C.cone(0.04, 0.08, 8), [0, -0.74, 0], [Math.PI, 0, 0], [1, 1, 0.5]); A(sh, gold, C.cap(0.025, 0.16, 6), [0, 0.03, 0], [0, 0, Math.PI / 2]); A(sh, darkLeather, C.cyl(0.025, 0.025, 0.14, 8), [0, 0.12, 0]); A(sh, gold, C.sph(0.035, 8, 6), [0, 0.2, 0]);
  }
  // cape (blue sets / legacy capes); plate-tier fighters get a short plain one
  if (look.cape && !parts.cape && (TOP.legacy || TOP.m === 'set' || TOP.m === 'plate' || !gm)) {
    const capeC = look.cape, ct = TOP.m === 'set' ? ot : 0;
    const cp = new THREE.Group(); cp.position.set(0, 1.62, -0.27); chest.add(cp); parts.cape = cp;
    const cw = 0.6 + ct * 0.04, ch = (TOP.m === 'plate' ? 0.95 : 1.1) + ct * 0.06;
    parts.capeLow = addCape(K, cp, TH && TH.cape ? tmat(clothTex(TH.cape, TH.capeTrim, 0.14, true, 2), { side: THREE.DoubleSide }) : tmat(clothTex(capeC, trimC, 0.08 + ct * 0.02, ct >= 1, ct, 0), { side: THREE.DoubleSide }), cw, ch);
    if (ct >= 1) for (const s of [-1, 1]) { A(cp, gold, C.cyl(0.06, 0.06, 0.03, 14), [s * 0.26, -0.02, 0.06], [Math.PI / 2, 0, 0]); }
  }
  // neck
  A(chest, skin, lathe([[0.1, 1.64], [0.09, 1.72], [0.085, 1.8]], 12));
  // ---- shoulders: fighter plate pauldrons ride the arm pivots ----
  parts.armL = pivot(-0.42 * build * shoulderW, 1.56, 0); parts.armR = pivot(0.42 * build * shoulderW, 1.56, 0);
  parts.pauL = pivot(-0.42 * build * shoulderW, 1.56, 0); parts.pauR = pivot(0.42 * build * shoulderW, 1.56, 0); chest.add(parts.pauL, parts.pauR); // pauldrons: follow the upper arm part-way (animate)
  if (TH) for (const [arm, s] of [[parts.pauL, -1], [parts.pauR, 1]]) themeShoulder(arm, s);
  else if (fullPlate) for (const [arm, s] of [[parts.pauL, -1], [parts.pauR, 1]]) {
    const n = ot >= 2 ? 3 : 2;
    for (let i = 0; i < n; i++) A(arm, tPlate, C.sph(0.22 - i * 0.025, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), [s * (0.04 + i * 0.015), 0.04 - i * 0.085, 0], [0, 0, -s * (0.35 + i * 0.15)], [1.12, 0.78, 1.05]);
    A(arm, otGold, C.tor(0.215, 0.018, 5, 22), [s * 0.045, 0.03, 0], [Math.PI / 2, -s * 0.35, 0], [1.12, 1.05, 1]);
    if (ot >= 1) A(arm, otGold, C.sph(0.04, 8, 6), [s * 0.12, 0.17, 0.0]);
    if (ot >= 2) A(arm, otGold, C.cone(0.045, 0.18 + ot * 0.03, 8), [s * 0.11, 0.24, 0], [0, 0, -s * 0.45]);
    if (ot >= 3) { for (let i = 0; i < 3; i++) A(arm, otGold, shapeGeo('pw', (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.04, 0.12, 0.0, 0.26); q.quadraticCurveTo(0.08, 0.14, 0.09, 0.0); q.closePath(); }, 0.018, 0.006), [s * (0.16 + i * 0.04), 0.1 - i * 0.03, -0.06 + i * 0.06], [0, Math.PI / 2, -s * (0.6 + i * 0.25)]); A(arm, gem, C.sph(0.04, 10, 8), [s * 0.1, 0.12, 0.17], [0, 0, 0], [1, 1, 0.6]); }
  }
  // ---- arms: tapered upper arm, elbow, forearm (elbow pivot), natural hands ----
  const forearmSkin = role === 'smith' || role === 'farmer' || sleeveKind === 'none' || sleeveKind === 'short';
  parts.foreL = pivot(0, -0.31, 0); parts.foreR = pivot(0, -0.31, 0);
  const upperArm = lathe([[0.068, -0.31], [0.076, -0.24], [0.088, -0.1], [0.088, 0.0], [0.07, 0.06]], 14), foreArm = lathe([[0.05, -0.3], [0.056, -0.25], [0.072, -0.11], [0.07, 0.0], [0.06, 0.04]], 14);
  for (const [arm, fore, s] of [[parts.armL, parts.foreL, -1], [parts.armR, parts.foreR, 1]]) {
    const upM = sleeveKind === 'none' ? skin : sleeveM;
    A(arm, upM, upperArm); A(arm, upM, C.sph(0.088, 11, 8), [0, 0, 0]);
    A(arm, sleeveKind === 'none' || sleeveKind === 'short' ? skin : upM, C.sph(0.068, 10, 8), [0, -0.31, 0]); // elbow
    if (sleeveKind === 'short') A(arm, sleeveM, lathe([[0.084, -0.2], [0.094, -0.14], [0.095, 0.02], [0.08, 0.07]], 14));
    A(fore, forearmSkin ? skin : sleeveM, foreArm);
    if (sleeveKind === 'bell') A(fore, bellM || tmat(clothTex(TOP.legacy ? topC : topC, trimC, 0.22, !npcLike, npcLike ? 0 : Math.max(ot, TOP.lv >= 2 ? 1 : 0)), { side: THREE.DoubleSide }), lathe([[0.19, -0.3], [0.17, -0.26], [0.11, -0.1], [0.085, 0.04]], 18));
    if (role === 'smith' || role === 'farmer') A(fore, sleeveM, lathe([[0.075, -0.02], [0.085, 0.02], [0.08, 0.06]], 12)); // rolled sleeve
    if (sleeveKind === 'plate') { // couter + vambrace
      A(arm, otGold, C.sph(0.07, 10, 8), [0, -0.31, 0.02]); A(fore, sleeveM, C.sph(0.082, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.0, -0.03], [-Math.PI / 2 - 0.4, 0, 0], [1, 0.9, 1]);
      A(fore, sleeveM, lathe([[0.066, -0.27], [0.085, -0.22], [0.084, -0.08], [0.076, -0.02]], 14)); A(fore, otGold, C.tor(0.083, 0.011, 4, 14), [0, -0.23, 0], [Math.PI / 2, 0, 0]);
    }
    if (sleeveKind === 'leather' || (archer && TOP.m !== 'base')) { A(fore, TOP.lv >= 3 ? (TH ? TM.P : tPlate) : tmat(leatherTex(darken(topLeatherC, 0.75), Math.max(0, TOP.lv - 1))), lathe([[0.062, -0.28], [0.072, -0.22], [0.08, -0.1], [0.075, -0.06]], 14)); if (TOP.lv >= 2) A(fore, otGold, C.tor(0.076, 0.009, 4, 14), [0, -0.12, 0], [Math.PI / 2, 0, 0]); }
    if (parts.wraps) for (const y of [-0.22, -0.27]) A(fore, mat(0xd8c8a8), C.tor(0.058, 0.011, 4, 12), [0, y, 0], [Math.PI / 2 + s * 0.2, 0, 0]);
    if (style === 'cleric' && TOP.lv >= 2) A(fore, otGold, C.tor(0.06, 0.011, 4, 14), [0, -0.27, 0], [Math.PI / 2, 0, 0]);
    // hand: palm + fused fingers (mitten) on a knuckle pivot + thumb pivot, so parts.setHandPose can curl them (grip / fist / open)
    const twoH = look.weapon === 'sword' && (look.wtype === 'greatsword' || look.wtype === 'greataxe') || look.wtype === 'crossbow';
    const hm = gloveM || skin, hy = -0.335, grip = s > 0 && !!look.weapon && look.weapon !== 'bow' || (s < 0 && (look.weapon === 'bow' || twoH));
    A(fore, hm, softBox(0.07, 0.085, 0.104, 0.03), [-s * 0.004, hy + 0.0, 0.004]); // palm: soft block
    const fg = pivot(-s * 0.008, hy - 0.036, 0.004), th = pivot(-s * 0.022, hy + 0.004, 0.046); fg.userData.hand = th.userData.hand = true; fore.add(fg, th);
    A(fg, hm, softBox(0.046, 0.082, 0.1, 0.021), [0, -0.036, 0]); // four fingers as one paddle (reads as a hand at play distance) // four fingers as one soft block (reads as a hand at play distance)
    A(th, hm, C.sph(0.036, 7, 6), [0, -0.028, 0], [0, 0, 0], [0.52, 1, 0.56]);
    if (gloveM) A(fore, gloveM, lathe([[0.056, -0.31], [0.066, -0.282], [0.068, -0.262], [0.058, -0.252]], 12)); // glove cuff
    parts[s < 0 ? 'fingersL' : 'fingersR'] = fg; parts[s < 0 ? 'thumbL' : 'thumbR'] = th; (parts.handPose ||= {})[s < 0 ? 'L' : 'R'] = grip ? 'grip' : 'relax';
    if (gloveM && sleeveKind === 'plate') A(fore, otGold, C.sph(0.03, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), [s * 0.025, hy + 0.0, 0.0], [0, 0, -s * Math.PI / 2], [1.2, 0.6, 1.6]);
    arm.add(fore); chest.add(arm);
  }
  parts.setHandPose = (side, pose) => setHandPose(parts, side, pose); setHandPose(parts, 'L', parts.handPose.L); setHandPose(parts, 'R', parts.handPose.R);
  // ---- head ----
  parts.head = pivot(0, 2.02, 0);
  const H = parts.head; H.userData.keepThin = true;
  if (look.monster) { // monster bipeds: plain head, monsters.js adds its own features
    H.add(mesh(G.sph(0.29, 26, 20), skin));
    put(H, mesh(G.sph(0.26, 22, 16), skin, 0, -0.1, 0.035)).scale.set(0.86, 0.76, 0.9);
  } else {
    A(H, skin, headGeo(0.29, 0, Math.PI * 2, 0, Math.PI, 28, 22, chin));
    for (const s of [-1, 1]) A(H, skin, C.sph(0.055, 10, 8), [s * 0.275, -0.02, 0.0], [0, 0, 0], [0.45, 1, 0.7], true);
    const irisC = look.eyes ?? [0x2a6ad8, 0x2fa84a, 0xc0482a, 0x8a3ad8, 0xd0a020, 0x20a8b0][seed % 6];
    const eyeShape = role === 'elder' ? 'soft' : heavy || style === 'archer' ? ['sharp', 'round', 'cat'][seed % 3] : ['round', 'soft', 'round', 'cat'][seed % 4];
    const mouth = role === 'elder' || role === 'guard' || role === 'quartermaster' ? 'flat' : ['smile', 'open', 'cat', 'smile', 'flat'][seed % 5];
    const atlas = faceAtlas({ iris: irisC, brow: look.hair ?? 0x4a3020, eye: eyeShape, mouth, fem, skin: skinC, warpaint: promo >= 1 && fighter && promo === 1 ? 1 : promo === 2 && style === 'mage' ? 2 : 0 });
    const fm = faceMaterial(atlas, toonRamp), ftex = fm.map;
    const face = new THREE.Mesh(headGeo(0.293, Math.PI / 2 - FACE.L / 2, FACE.L, FACE.th0, FACE.thL, 22, 18, chin), fm);
    face.userData.noOutline = true; face.renderOrder = 1; H.add(face); parts.face = ftex; initFace(parts, ftex, seed);
    const hairC = look.hair ?? 0x4a3020;
    const hairM = tmat(hairTex(hairC));
    let hs = role === 'honor' ? 'spiky' : look.hairStyle ?? (fem ? ['long', 'twin', 'pony', 'braid', 'bob'] : ['spiky', 'messy', 'pony', 'spiky'])[seed % (fem ? 5 : 4)];
    if (npc && role) hs = { elder: 'long', smith: 'messy', quartermaster: 'messy', healer: 'braid', jeweler: 'twin', chronicler: 'long', honor: 'spiky', keeper: 'bob', traveler: 'long', farmer: 'messy', ranger: 'pony', seer: 'long' }[role] || (role === 'guard' ? ['spiky', 'messy', 'pony'][seed % 3] : HAIRSTYLES[(Math.abs((look.hair ?? 0) ^ (topC >> 3)) + seed) % HAIRSTYLES.length]);
    const helmT = look.head && !(look.gear && !look.gear.helmet) && !(gm && HELM.m === 'base') ? look.head : null; // hair under headgear: 'helm' (helmets/coifs: short bangs, no cap) | 'open' (hoods/hats: full fringe, no tall tufts)
    const covered = helmT && helmT !== 'hood' && helmT !== 'hat' ? 'helm' : helmT || look.hood || look.hat ? 'open' : false;
    const tieM = mat(tier >= 2 ? trimC : [0xd02a2a, 0xffffff, 0x2a6ad8, 0xffc0d8][seed % 4]);
    buildHair(K, H, parts, HAIRSTYLES.includes(hs) ? hs : 'spiky', hairM, covered, tieM, tmat(hairCapTex(hairC)), fem);
    if (look.beard) { // full beard from sideburns along the jaw, moustache, longer for elders
      const L = role === 'elder' ? 0.78 : 0.52;
      for (const s of [-1, 1]) {
        A(H, hairM, strandGeo([[s * 0.27, 0.04, 0.03], [s * 0.28, -0.12, 0.09], [s * 0.19, -0.27, 0.19], [s * 0.05, -0.35, 0.24]], 0.075, 0.05, 0.6, 7, 8), undefined, undefined, 1, 'thin');
        A(H, hairM, strandGeo([[0, -0.11, 0.29], [s * 0.07, -0.125, 0.285], [s * 0.15, -0.19, 0.24]], 0.032, 0.012, 0.6, 5, 6), undefined, undefined, 1, 'thin');
      }
      A(H, hairM, strandGeo([[0, -0.22, 0.24], [0, -0.33, 0.25], [0, -L * 0.75, 0.2], [0.02, -L, 0.12]], role === 'elder' ? 0.15 : 0.13, 0.025, 0.55, 9, 9), undefined, undefined, 1, 'thin');
    }
  }
  if (look.head && !(gm && HELM.m === 'base')) { // helmet styled by its own slot grade
    const hc = darkWiz ? 0x2a1a3a : look.headColor ?? 0x888888, ht = tierOfSet(HELM), isM = look.head === 'helm' || look.head === 'coif';
    const ov = HELM.m === 'hide' || HELM.m === 'studded' ? (isM && look.head === 'helm' ? tmat(leatherTex(mix(HELM.m === 'hide' ? HIDE : LEATH, hc, 0.1), HELM.lv)) : tmat(clothTex(mix(hc, 0xb8a888, 0.35), 0x6a5038, 0.18, false, 0)))
      : HELM.m === 'mail' ? (look.head === 'helm' ? tmat(mailTex(STEEL)) : look.head === 'coif' ? tmat(mailTex(STEEL)) : null)
      : HELM.m === 'plate' && isM ? tmat(plateTex(steelFor(HELM, hc), trimFor(HELM), HELM.t >= 4 ? 2 : 1), { metal: true }) : null;
    headgear(look.head, hc, darkWiz ? trimC : look.trim, gm || HELM.legacy === undefined ? ht : Math.min(tier, 1), K, H, ov, HELM.lv <= 1 && gm);
  }
  if (look.hood) headgear('hood', look.top, look.monster ? null : darken(look.top ?? 0x666666, 0.6), npc ? 0 : tier, K, H);
  if (look.hat) headgear(role === 'farmer' ? 'straw' : 'hat', darken(look.top ?? 0x664422, 0.8), look.trim, npc ? 0 : tier, K, H);
  if (role === 'healer' && !look.hat && !look.hood) headgear('scarf', 0xffffff, trimC, 0, K, H);
  if (role === 'jeweler') { for (const s of [-1, 1]) A(H, goldTrim, C.sph(0.025, 8, 6), [s * 0.29, -0.09, 0.01]); }
  if (role === 'keeper') { const gl = mat(0x6a4a2a); for (const s of [-1, 1]) A(H, gl, C.tor(0.06, 0.008, 4, 16), [s * 0.1, 0.0, 0.29], [0, s * 0.25, 0], 1, true); A(H, gl, C.box(0.06, 0.008, 0.008), [0, 0.01, 0.3], [0, 0, 0], 1, true); }
  // jewelry hints: pendant on the chest, earring glint (look.gear.necklace / earring|earrings)
  if (look.gear && !look.monster) {
    const nk = jewelKey(look.gear.necklace), ek = jewelKey(look.gear.earring || look.gear.earrings);
    if (nk) { const [, gc] = JEWEL_PAL[nk], mm = gold, gm2 = mat(gc, { emissive: gc, ei: 1.3 }); // chain shares the trim-metal draw call
      A(chest, mm, C.tor(0.15, 0.007, 4, 24), [0, 1.6, 0.09], [Math.PI / 2 + 0.55, 0, 0], [1, 1.25, 1]);
      A(chest, mm, C.tor(0.04, 0.009, 4, 12), [0, 1.47, 0.315]); A(chest, gm2, nk === 'unique' ? C.oct(0.045) : C.sph(0.03, 8, 6), [0, 1.47, 0.32], [0, 0, 0], nk === 'unique' ? [1, 1.4, 0.6] : [1, 1.15, 0.6]); }
    if (ek) { const [, gc] = JEWEL_PAL[ek], gm2 = mat(gc, { emissive: gc, ei: 1.3 }); for (const s of [-1, 1]) { A(H, gm2, C.oct(0.022), [s * 0.292, -0.11, 0.01], [0, 0, 0], [1, 1.4, 1], true); } }
  }
  if (role === 'chronicler') { // scholar: spectacles, quill, scholar's cap, floating hourglass
    const gl = mat(0xc8a040, { metal: true }); for (const s of [-1, 1]) A(H, gl, C.tor(0.06, 0.008, 4, 16), [s * 0.1, 0.0, 0.29], [0, s * 0.25, 0], 1, true); A(H, gl, C.box(0.06, 0.008, 0.008), [0, 0.01, 0.3], [0, 0, 0], 1, true);
    const cap = mat(darken(topC, 0.6)); A(H, cap, C.cyl(0.36, 0.3, 0.1, 22), [0.0, 0.3, -0.02], [-0.12, 0, -0.1], [1, 1, 1]); A(H, cap, C.box(0.62, 0.03, 0.62), [0.0, 0.36, -0.02], [-0.12, 0.6, -0.1]); A(H, gl, C.sph(0.035, 8, 6), [0.0, 0.39, 0.0]); A(H, gl, strandGeo([[0, 0, 0], [0.16, -0.02, 0.1], [0.28, -0.2, 0.16]], 0.014, 0.014, 1, 4, 5), [0, 0.39, 0.0]); A(H, gl, C.sph(0.03, 6, 5), [0.28, 0.19, 0.16]);
    A(H, mat(0xf4f0e4), strandGeo([[0, 0, 0], [0.04, 0.12, -0.04], [0.05, 0.26, -0.1]], 0.03, 0.005, 0.25, 5, 6), [0.27, 0.06, -0.03], [0, 0, -0.3]);
    const hg = pivot(0.62, 1.75, 0.18); hg.scale.setScalar(1.9); chest.add(hg); parts.tome = hg; // reuse the floating-tome bob
    const glass = mat(0xd8f0ff, { opacity: 0.55 }), sand = mat(0xf2c870, { emissive: 0xc89030, ei: 0.5 });
    A(hg, gl, C.cyl(0.08, 0.08, 0.02, 12), [0, 0.13, 0]); A(hg, gl, C.cyl(0.08, 0.08, 0.02, 12), [0, -0.13, 0]); for (let i = 0; i < 3; i++) A(hg, gl, C.cyl(0.008, 0.008, 0.26, 4), [Math.cos(i * 2.09) * 0.07, 0, Math.sin(i * 2.09) * 0.07]);
    A(hg, glass, C.cone(0.06, 0.12, 12), [0, 0.06, 0], [Math.PI, 0, 0], 1, true); A(hg, glass, C.cone(0.06, 0.12, 12), [0, -0.06, 0], [0, 0, 0], 1, true); A(hg, sand, C.cone(0.045, 0.06, 10), [0, -0.09, 0]); A(hg, sand, C.cone(0.03, 0.04, 10), [0, 0.04, 0], [Math.PI, 0, 0]);
    const bk = pivot(-0.04, -0.33, 0.12); parts.foreL.add(bk); bk.rotation.set(-1.1, 0, 0.1); A(bk, mat(0x3a2a6a), C.rbox(0.28, 0.06, 0.36, 0.02)); A(bk, mat(0xf5ecd0), C.box(0.26, 0.05, 0.34), [0, 0.004, 0.006]); A(bk, gl, plaque(0.08, 0.1, 0.012), [0, 0.034, 0], [-Math.PI / 2, 0, 0]);
    const hb = pivot(0.25, 0.98, 0.14); body.add(hb); A(hb, gl, C.cyl(0.035, 0.035, 0.012, 10), [0, 0.06, 0]); A(hb, gl, C.cyl(0.035, 0.035, 0.012, 10), [0, -0.06, 0]); A(hb, sand, C.cone(0.03, 0.06, 8), [0, -0.03, 0]); A(hb, glass, C.cone(0.03, 0.06, 8), [0, 0.03, 0], [Math.PI, 0, 0], 1, true);
  }
  if (role === 'honor') { // veteran: eye patch + scar, medals, war-horn
    const blk = mat(0x1a1416); A(H, blk, C.sph(0.06, 10, 8), [0.1, 0.0, 0.265], [0, 0.3, 0], [1, 0.85, 0.35], true); A(H, blk, C.tor(0.295, 0.008, 4, 28, Math.PI * 0.9), [0, 0.06, 0.0], [0.25, 0, -0.35], 1, true);
    A(H, mat(0xc07a70), C.box(0.012, 0.14, 0.01), [-0.12, -0.02, 0.272], [0, -0.3, 0.3], 1, true);
    for (let i = 0; i < 3; i++) { const mc = [0xf2c040, 0xc8ccd4, 0xb07a3a][i]; A(chest, mat([0xa8242c, 0x2a4ad8, 0x2a8a3a][i]), C.box(0.035, 0.05, 0.01), [-0.18 + i * 0.045, 1.5, 0.3], [0, -0.3, 0], 1, true); A(chest, mat(mc, { metal: true }), C.cyl(0.018, 0.018, 0.008, 10), [-0.18 + i * 0.045, 1.45, 0.305], [Math.PI / 2, 0, -0.3], 1, true); }
    const hn = pivot(-0.3, 1.0, 0.0); body.add(hn); hn.rotation.set(0, 0, 0.3); A(hn, mat(0xe8dcc0), strandGeo([[0, 0, 0], [0.04, -0.12, 0.02], [0.0, -0.26, 0.04], [-0.08, -0.32, 0.04]], 0.05, 0.015, 1, 8, 8)); A(hn, mat(0xb08850, { metal: true }), C.tor(0.05, 0.01, 4, 12), [0, -0.01, 0], [Math.PI / 2, 0, 0]);
  }
  H.scale.setScalar(look.monster ? 1.05 : 1.32);
  chest.add(H);
  if (role === 'elder') { // walking staff
    const st = new THREE.Group(); st.position.set(0, -0.33, 0.04); parts.foreL.add(st);
    A(st, mat(0x6a4a2a), strandGeo([[0, -0.75, 0], [0.01, 0, 0.02], [-0.01, 0.7, 0], [0.08, 0.85, 0], [0.1, 0.72, 0]], 0.03, 0.022, 1, 6, 10), [0, 0, 0], [0, 0, 0]);
    A(st, mat(0x8ad8ff, { emissive: 0x4ac8ff, ei: 1 }), C.ico(0.05, 1), [0.04, 0.78, 0]);
    body.position.z = 0; parts.stoop = true;
  }
  // ---- weapon ----
  const WT2 = look.wtype || look.gear?.weapon?.wtype, wkind = ['greatsword', 'greataxe', 'hammer', 'crossbow', 'wand'].includes(WT2) ? WT2 : look.weapon; // per-class weapon types (data.js wtype keys)
  // pose key: newer weapon types (cleric hammer, archer crossbow, mage wand) get their own holds; unknown types keep the class pose
  const wpose = POSE_TYPES.includes(WT2) ? WT2 : wkind;
  if (look.weapon) {
    const wspec = look.gear?.weapon || null;
    const wGlow = wspec ? null : look.weaponGlow; // gear-driven looks: enhancement FX come from spec.plus (addEnhFX), not the old tint
    const w = buildWeapon(wkind, look.weaponColor, wGlow, look.weaponTier, look.monster ? undefined : K, wspec);
    const wst = w.userData.style, autoGlow = !wGlow && !(wspec?.plus > 0) && (wst === 'raid' ? 0xff7a2a : wst === 'colo' ? 0xffc84a : wst?.startsWith('ultra_') || wst === 'blue' ? 0x8ad8ff : null);
    const hs = !look.monster && hero ? HAND_SCALE[wpose] || 1 : 1; if (Array.isArray(hs)) w.scale.set(hs[0], hs[1], hs[0]); else if (hs !== 1) w.scale.setScalar(hs); // readable in-hand size (support classes)
    w.userData.gy = wkind === 'bow' ? 0.45 : wpose === 'hammer' ? -0.32 : 0; w.userData.gx = wkind === 'bow' ? -0.06 : 0; // grip point: bow riser (arrow shelf side), hammer choked up near the pommel
    if (wkind === 'bow') { w.rotation.set(0, Math.PI / 2, 0); parts.foreL.add(w); w.position.set(0, -0.33, 0.05); parts.wType = 'bow'; }
    else {
      // idle grips: sword rests angled down-forward-outward so the blade reads; staff is gripped low and held out from the sleeve
      const k = wpose, two = k === 'greatsword' || k === 'greataxe' || k === 'crossbow', lowStaff = k === 'staff' && !w.userData.qb;
      w.position.set(k === 'staff' ? 0.03 : 0, lowStaff ? -0.75 : -0.33, 0.04);
      parts.wRest = k === 'greatsword' ? GS_REST : k === 'greataxe' ? [1.5, 0.15, -0.6] : k === 'sword' || k === 'blade' ? [2.3, 0, -0.55] : k === 'staff' ? [0.08, 0, -0.12] : k === 'wand' ? [1.15, 0, -0.25] : k === 'crossbow' ? [0.3, 0, 0] : [0.9, 0, -0.2];
      parts.wAtk = [Math.PI / 2.2, 0, 0]; if (two) parts.twoHand = true; parts.wPos = lowStaff ? -0.75 : -0.33;
      w.rotation.set(...parts.wRest); parts.foreR.add(w); parts.wType = k;
    }
    parts.weapon = w;
    if (hero && wkind === 'bow' && w.userData.str) { // drawable string: the baked string hides while a live string + nocked arrow follow the draw hand
      const S0 = w.userData.str, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: S0.c })); line.visible = false; line.frustumCulled = false; w.add(line);
      const arrow = new THREE.Group(); arrow.visible = false; w.add(arrow);
      arrow.add(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 5).translate(0, 0.5, 0), new THREE.MeshToonMaterial({ color: 0x8a6a42 })));
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 5).translate(0, 1.04, 0), new THREE.MeshStandardMaterial({ color: 0xc8ccd4, metalness: 0.8, roughness: 0.3 })); arrow.add(tip);
      const fl = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.12, 0.05).translate(0, 0.08, 0), new THREE.MeshToonMaterial({ color: 0xe8e0d0 })); arrow.add(fl);
      parts.bowStr = { ...S0, line, arrow };
    }
    if (hero && (SUP_TYPES.includes(parts.wType) || parts.wType === 'crossbow')) { parts.sup = true;
      if (parts.wType === 'staff' || parts.wType === 'wand') { // glowing tip + cast flare
        const f = w.userData.fx || { y0: 0.8, len: 0.3 }, ty = f.halo ? f.halo[1] : f.y0 + f.len * 0.6, wd = parts.wType === 'wand';
        const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: look.weaponGlow || (wd ? 0xd89aff : 0xb8e0ff), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: wd ? 0.75 : 0.25 }));
        fl.position.set(f.halo ? f.halo[0] : 0, wd ? Math.max(ty, HAFT_LEN.wand - 0.1) : ty, f.halo ? f.halo[2] : 0); fl.scale.setScalar(wd ? 0.32 : 0.5); w.add(fl); parts.flare = fl; parts.flareBase = wd ? 0.75 : 0.25; parts.flareS = wd ? 0.32 : 0.5;
      } }
    if (wGlow || autoGlow) {
      const hot = wst === 'raid' || wst === 'colo', n = hot ? 24 : wst?.startsWith('ultra_') || wst === 'blue' ? 12 : 26, geo = new THREE.BufferGeometry(), arr = new Float32Array(n * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: wGlow || autoGlow, map: hot ? glowSprite() : sparkleSprite(), size: hot ? 0.18 : 0.3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      pts.userData.seed = Math.random() * 10; pts.userData.fx = w.userData.fx; pts.frustumCulled = false; w.add(pts); parts.fx = pts;
    }
  }
  // shield: its own gear piece (look.gear.offhand). Legacy looks without gear keep the sword-and-board fighter.
  const two2h = wkind === 'greatsword' || wkind === 'greataxe' || wkind === 'crossbow';
  const offSpec = look.gear ? ((style === 'fighter' || style === 'cleric') && !two2h ? look.gear.offhand : null) : (wkind === 'sword' ? { tier: Math.min(4, Math.max(tier + 1, (look.weaponTier ?? weaponTier(look.weaponColor)) >= 3 ? 3 : 2)), rarity: tier >= 1 ? 'green' : 'white', color: look.shield } : null);
  if (offSpec) {
    const sh = new THREE.Group();
    const shHalo = buildShield(K, sh, offSpec, { trimC, topC, darkLeather, style });
    if (shHalo) { const hs = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: shHalo[4], transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 })); hs.position.set(shHalo[0], shHalo[1], shHalo[2]); hs.scale.setScalar(shHalo[3]); sh.add(hs); }
    shieldEnh(sh, offSpec); sh.position.set(-0.11, -0.2, 0.0); sh.rotation.y = -Math.PI / 2; sh.scale.setScalar(0.85 * (style === 'cleric' ? HAND_SCALE.shield : 1)); parts.foreL.add(sh); parts.shield = sh;
  }
  // ---- class promotions (look.promo 1/2): cosmetic identity layered over gear ----
  const P2_COLORS = { warlord: 0xff6a3a, bastion: 0x6aa8ff, templar: 0xffc84a, sanctifier: 0x9affc8, windrunner: 0x9affe0, deadeye: 0xffd27a, archmage: 0xff8a3a, voidcaller: 0xb06aff };
  if (promo && !npcLike) {
    const pg = mat(0xe8b840, { metal: true, rough: 0.26 }), pl = darkLeather;
    const flagM = (c, t) => tmat(clothTex(c, t, 0.15, true, 2), { side: THREE.DoubleSide });
    if (fighter && promo === 1) { // Gladiator: arena belt with boss + leather pteruges, manica arm, spiked gauntlet, transverse crest
      A(body, pl, lathe([[0.3, 0.96], [0.315, 0.99], [0.315, 1.09], [0.3, 1.12]], 26), [0, 0, 0], [0, 0, 0], [1, 1, 0.9]);
      A(body, pg, C.cyl(0.085, 0.085, 0.03, 18), [0, 1.04, 0.29], [Math.PI / 2, 0, 0]); A(body, pg, C.sph(0.04, 10, 8), [0, 1.04, 0.31]);
      for (let i = 0; i < 9; i++) { const a = -2.2 + i * 0.55; A(body, pl, panel(0.33, 0.62, 0.3, 0.96, a, 0.3, 3)); }
      for (let i = 0; i < 4; i++) A(parts.armR, pg, C.tor(0.09 - i * 0.004, 0.018, 5, 16), [0, -0.04 - i * 0.065, 0], [Math.PI / 2, 0, 0]);
      for (let i = -1; i <= 1; i++) A(parts.foreR, pg, C.cone(0.018, 0.07, 6), [0.06, -0.3, i * 0.025], [0, 0, -Math.PI / 2]);
      if (look.head === 'helm') { const cr = mat(0xc02a2a); for (let i = -3; i <= 3; i++) A(H, cr, strandGeo([[0, 0, 0], [i * 0.03, 0.14, 0], [i * 0.07, 0.2 - Math.abs(i) * 0.02, 0]], 0.04, 0.02, 0.35, 5, 5), [0, 0.32, -0.02], [0, 0, 0], 1, 'thin'); }
    } else if (fighter && promo === 2) { // 2nd promotion: ermine mantle, heraldic long cape, gold aiguillette & epaulettes
      const erm = mat(0xf8f4ec); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; A(chest, erm, strandGeo([[0, 0, 0], [Math.sin(a) * 0.08, 0.03, Math.cos(a) * 0.06], [Math.sin(a) * 0.16, -0.05, Math.cos(a) * 0.12]], 0.075, 0.02, 0.6, 5, 5), [Math.sin(a) * 0.2, 1.67, Math.cos(a) * 0.17], [0, 0, 0], 1, 'thin'); }
      A(chest, mat(0x1a1a1a), C.sph(0.012, 4, 4), [0.12, 1.62, 0.25]); A(chest, mat(0x1a1a1a), C.sph(0.012, 4, 4), [-0.14, 1.6, 0.24]);
      A(chest, pg, strandGeo([[0.3, 1.6, 0.12], [0.2, 1.48, 0.33], [0.02, 1.42, 0.36], [-0.1, 1.5, 0.33]], 0.014, 0.014, 1, 4, 8));
      A(chest, mat(0x2a4ad8), strandGeo([[0.26, 1.6, 0.1], [0.1, 1.38, 0.36], [-0.12, 1.12, 0.33], [-0.27, 0.98, 0.1]], 0.06, 0.06, 0.2, 6, 10));
      for (const s of [-1, 1]) for (let i = 0; i < 5; i++) A(s < 0 ? parts.armL : parts.armR, pg, C.cyl(0.012, 0.012, 0.14, 4), [s * (0.14 + i * 0.02), 0.02, 0.1 - i * 0.05]);
      if (parts.cape) { parts.cape.clear(); parts.cape.position.set(0, 1.64, -0.28); parts.capeLow = addCape(K, parts.cape, tmat(crestTex(look.cape ?? 0x2a2a6a, 0xe8b840, 'sword', 3), { side: THREE.DoubleSide }), 0.72, 1.45, 'crest2'); }
    } else if (style === 'cleric' && promo === 1) { // Paladin: holy-sigil tabard, shoulder banner
      const tb = tmat(crestTex(0xf4f0e4, 0xe8b840, 'sun', 3)); A(body, tb, panel(robed ? 0.5 : 0.33, 0.1, 0.3, 1.02, 0, 0.8, 8)); A(chest, tb, panel(0.34, 1.02, 0.36, 1.5, 0, 0.75, 6));
      const bn = pivot(-0.22, 1.2, -0.32); bn.rotation.z = 0.12; chest.add(bn); parts.banner = bn;
      A(bn, mat(0x6a4a2a), C.cyl(0.02, 0.02, 1.9, 6), [0, 0.7, 0]); A(bn, pg, C.cone(0.04, 0.14, 6), [0, 1.7, 0]); A(bn, pg, C.cyl(0.012, 0.012, 0.42, 4), [0.2, 1.6, 0], [0, 0, Math.PI / 2]);
      A(bn, tmat(crestTex(0x2f6ad8, 0xe8b840, 'sun', 2), { side: THREE.DoubleSide }), capeGeo(0.42, 0.75, 'pen'), [0.2, 1.6, 0], [0, 0, 0], 1, true);
    } else if (style === 'cleric' && promo === 2) { // 2nd promotion: radiant wings + halo
      const wg = pivot(0, 1.62, -0.5); wg.scale.setScalar(1.7); chest.add(wg); parts.wings = wg;
      const wm = mat(0xfff4d0, { emissive: 0xffd86a, ei: 0.9 });
      const wing = shapeGeo('hkwing', (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.1, 0.32, 0.32, 0.4); q.quadraticCurveTo(0.55, 0.42, 0.72, 0.3); q.quadraticCurveTo(0.62, 0.22, 0.66, 0.12); q.quadraticCurveTo(0.54, 0.08, 0.56, -0.04); q.quadraticCurveTo(0.44, -0.08, 0.44, -0.2); q.quadraticCurveTo(0.32, -0.2, 0.3, -0.34); q.quadraticCurveTo(0.18, -0.28, 0.14, -0.38); q.quadraticCurveTo(0.06, -0.2, 0, 0); }, 0.02, 0.008, 8);
      const wm2 = mat(0xffe8a0, { emissive: 0xffc040, ei: 0.7 });
      for (const s of [-1, 1]) { A(wg, wm, wing, [s * 0.05, 0, 0], [0, s > 0 ? -0.35 : Math.PI + 0.35, 0], 1, true); A(wg, wm2, wing, [s * 0.07, -0.04, -0.03], [0, s > 0 ? -0.5 : Math.PI + 0.5, 0], [0.7, 0.75, 1], true); }
      if (!parts.halo) { const halo = pivot(0, 2.42, -0.05); chest.add(halo); parts.halo = halo; A(halo, wm, C.tor(0.26, 0.018, 5, 30), [0, 0, 0], [Math.PI / 2, 0, 0], 1, true); }
    } else if (archer && promo === 1) { // Hawkeye: feathered mantle, falconer glove, hawk companion on the left shoulder
      const fm = mat(0x8a6a4a), fw = mat(0xf0e8d8);
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; A(chest, i % 2 ? fw : fm, strandGeo([[0, 0, 0], [Math.sin(a) * 0.08, 0.02, Math.cos(a) * 0.07], [Math.sin(a) * 0.18, -0.16, Math.cos(a) * 0.15]], 0.06, 0.012, 0.3, 5, 6), [Math.sin(a) * 0.2, 1.68, Math.cos(a) * 0.17], [0, 0, 0], 1, 'thin'); }
      A(parts.foreL, pl, lathe([[0.065, -0.3], [0.1, -0.22], [0.11, -0.12], [0.1, -0.08]], 12)); A(parts.foreL, pl, C.sph(0.07, 10, 8), [0, -0.34, 0], [0, 0, 0], [0.8, 1.1, 1.1]);
      const hk = pivot(-0.12, 0.2, 0.02); hk.scale.setScalar(1.7); parts.armL.add(hk); parts.hawk = hk;
      A(hk, fm, C.sph(0.08, 12, 10), [0, 0.06, 0], [0.3, 0, 0], [0.85, 1.1, 1]); A(hk, fw, C.sph(0.055, 10, 8), [0, 0.04, 0.05], [0, 0, 0], [0.8, 1, 0.6]); A(hk, fm, C.sph(0.055, 10, 8), [0, 0.17, 0.03]);
      A(hk, mat(0xf0b030), C.cone(0.018, 0.05, 6), [0, 0.16, 0.09], [Math.PI / 2 + 0.4, 0, 0]); A(hk, mat(0x1a1010), C.sph(0.012, 6, 5), [0.03, 0.18, 0.07]); A(hk, mat(0x1a1010), C.sph(0.012, 6, 5), [-0.03, 0.18, 0.07]);
      for (const s of [-1, 1]) A(hk, fm, strandGeo([[0, 0, 0], [s * 0.05, -0.02, -0.06], [s * 0.04, -0.08, -0.14]], 0.04, 0.01, 0.3, 5, 5), [s * 0.06, 0.08, 0]); A(hk, fm, strandGeo([[0, 0, 0], [0, -0.05, -0.08], [0, -0.06, -0.16]], 0.035, 0.012, 0.3, 5, 5), [0, 0.0, -0.05]);
    } else if (archer && promo === 2) { // 2nd promotion: long coat with tails and turned-up collar, scoped bow
      const cc = darken(topC, 0.55), coat = tmat(clothTex(cc, 0xe8b840, 0.08, false, 0), { side: THREE.DoubleSide });
      A(body, coat, lathe([[0.4, 0.3], [0.36, 0.5], [0.31, 0.8], [0.3, 1.02]], 24, 0.45, Math.PI * 2 - 0.9));
      A(chest, coat, lathe([[0.31, 1.02], [0.33, 1.3], [0.365, 1.48], [0.28, 1.62], [0.18, 1.7]], 24, 0.35, Math.PI * 2 - 0.7));
      for (const s of [-1, 1]) A(chest, pg, strandGeo([[s * 0.12, 1.62, 0.25], [s * 0.15, 1.4, 0.31], [s * 0.13, 1.04, 0.3]], 0.03, 0.025, 0.2, 5, 6));
      A(chest, coat, lathe([[0.16, 1.62], [0.22, 1.66], [0.27, 1.82]], 20, Math.PI * 0.5, Math.PI));
      for (let i = 0; i < 3; i++) for (const s of [-1, 1]) A(chest, pg, C.sph(0.016, 6, 5), [s * 0.12, 1.2 + i * 0.12, 0.3]);
      if (parts.weapon) { const W = parts.weapon; A(W, mat(0x2a2a2a, { metal: true }), C.cyl(0.022, 0.022, 0.24, 10), [-0.12, 0.6, 0], [0, 0, Math.PI / 2]); A(W, mat(0x7ad8ff, { emissive: 0x2a8aff, ei: 0.8 }), C.cyl(0.03, 0.03, 0.03, 10), [-0.25, 0.6, 0], [0, 0, Math.PI / 2]); }
    } else if (style === 'mage' && promo === 1) { // Wizard: grand hat ornaments, staff crescent topper, floating tome
      if (look.head === 'hat') { A(H, pg, plaque(0.12, 0.09, 0.02), [0, 0.24, 0.335], [-0.1, 0, 0]); const sm = mat(0xffe28a, { emissive: 0xffc04a, ei: 1 }); for (let i = 0; i < 5; i++) { const a = -1.3 + i * 0.65; A(H, pg, C.cyl(0.005, 0.005, 0.14, 4), [Math.sin(a) * 0.62, 0.1, Math.cos(a) * 0.62 - 0.05]); A(H, sm, C.oct(0.045), [Math.sin(a) * 0.62, 0.02, Math.cos(a) * 0.62 - 0.05], [0, 0, 0], [1, 1.4, 0.5]); } }
      if (parts.weapon) { const W = parts.weapon, cm = mat(0xffe28a, { metal: true, emissive: 0xffc04a, ei: 0.6 }); A(W, cm, C.tor(0.22, 0.02, 6, 24, Math.PI * 1.3), [0, 1.68, 0], [0, 0, -0.5]); }
      const tm = pivot(-0.62, 1.75, 0.1); tm.scale.setScalar(1.6); chest.add(tm); parts.tome = tm;
      A(tm, mat(0x6a1a3a), C.rbox(0.2, 0.26, 0.05, 0.02), [0, 0, 0], [0.3, 0.5, 0]); A(tm, mat(0xf5ecd0), C.box(0.18, 0.24, 0.035), [0.008, 0, 0.004], [0.3, 0.5, 0]); A(tm, pg, C.oct(0.03), [0.02, 0, 0.03], [0.3, 0.5, 0]);
    } else if (style === 'mage' && promo === 2) { // 2nd promotion: shadow mantle with horns, violet hand flames, shadow particles
      const sm = tmat(clothTex(0x1a1024, 0x9a4aff, 0.12, true, 2), { side: THREE.DoubleSide }), vf = mat(0xb06aff, { emissive: 0x9a4aff, ei: 1.6 });
      A(chest, sm, lathe([[0.16, 1.72], [0.3, 1.64], [0.44, 1.48], [0.48, 1.34]], 24)); A(chest, sm, lathe([[0.17, 1.62], [0.26, 1.68], [0.36, 1.92], [0.38, 2.0]], 20, Math.PI * 0.5, Math.PI));
      for (const s of [-1, 1]) A(chest, sm, strandGeo([[0, 0, 0], [s * 0.06, 0.12, -0.02], [s * 0.04, 0.26, -0.08]], 0.05, 0.01, 0.6, 6, 6), [s * 0.36, 1.66, 0.0]);
      for (const f of [parts.foreL, parts.foreR]) for (let i = 0; i < 3; i++) A(f, vf, strandGeo([[0, 0, 0], [0.01, -0.04, 0.02], [0, -0.1 - i * 0.02, 0]], 0.03, 0.005, 0.6, 5, 5), [(i - 1) * 0.03, -0.36, 0.02], [Math.PI, 0, 0], [2.2, 2.2, 2.2], true);
      const n = 18, geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0x7a3aff, map: glowSprite(), size: 0.32, transparent: true, depthWrite: false, opacity: 0.7 })); pts.frustumCulled = false; body.add(pts); parts.shadowFx = pts;
    }
    if (promo === 2) { // path mark (look.promoPath2): a glowing crest gem on the chest and a slow orbiting ring of the path's colour
      const pc = P2_COLORS[look.promoPath2] || 0xffd84a, gm = mat(pc, { emissive: pc, ei: 1.4 });
      A(chest, pg, C.cyl(0.07, 0.07, 0.025, 14), [0, 1.42, 0.33], [Math.PI / 2, 0, 0]); A(chest, gm, C.oct(0.05), [0, 1.42, 0.355], [0, 0, 0], [1, 1.3, 0.6], true);
      const rg = pivot(0, 0.12, 0); body.add(rg); parts.promoRing = rg; A(rg, gm, C.tor(0.55, 0.012, 4, 40), [0, 0, 0], [Math.PI / 2, 0, 0], 1, true);
    }
  }
  parts.clothPivots = [parts.cape, parts.capeLow, parts.scarf, parts.ribbon, parts.banner].filter(Boolean); // sway candidates for the animator
  let detail;
  if (!look.monster) { // smooth joints: vertices near hips / knees / ankles / elbows blend into the neighbouring bone, and
    // skirts, tassets, tabards and robes below the belt follow the nearest thigh, so no seam or gap opens while moving
    const { legL, legR, shinL, shinR, footL, footR, armL, armR, foreL, foreR } = parts, skirtK = robed ? 0.55 : 0.9;
    const sst = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
    K.softBones = [body, legL, legR, shinL, shinR, footL, footR, armL, armR, foreL, foreR];
    K.soft = (b, x, y, z, W) => {
      if (b === body) { if (y >= 0.98) return 0; const k = Math.min(1, (0.98 - y) / 0.5) * skirtK, r = sst(-0.13, 0.13, x); W[0] = legR; W[1] = k * r; W[2] = legL; W[3] = k * (1 - r); return 2; }
      if (b === legL || b === legR) { if (y > 0.7) { W[0] = body; W[1] = 0.5 * sst(0.7, 0.9, y); return 1; } if (y < 0.5) { W[0] = b === legL ? shinL : shinR; W[1] = 0.45 * sst(0.5, 0.36, y); return 1; } return 0; }
      if (b === shinL || b === shinR) { if (y > 0.3) { W[0] = b === shinL ? legL : legR; W[1] = 0.45 * sst(0.3, 0.45, y); return 1; } if (y < 0.14) { W[0] = b === shinL ? footL : footR; W[1] = 0.45 * sst(0.14, 0.0, y) * sst(0.16, 0.06, z); return 1; } return 0; }
      if (b === footL || b === footR) { if (y > 0.03 && z < 0.12) { W[0] = b === footL ? shinL : shinR; W[1] = 0.45 * sst(0.03, 0.12, y) * sst(0.12, 0.04, z); return 1; } return 0; }
      if (b === armL || b === armR) { if (y < 1.34) { W[0] = b === armL ? foreL : foreR; W[1] = 0.4 * sst(1.34, 1.2, y); return 1; } return 0; }
      if (b === foreL || b === foreR) { if (y > 1.16) { W[0] = b === foreL ? armL : armR; W[1] = 0.4 * sst(1.16, 1.3, y); return 1; } return 0; }
      return 0;
    };
  }
  if (parts.head && !look.monster) { // head + hair budget (debug stat): visible tris and ink-hull tris of everything rigged to the head
    let tv = 0, th = 0; for (const bk of K.b.values()) { let p = bk.parent; while (p && p !== parts.head) p = p.parent; if (p !== parts.head) continue;
      for (const [g] of bk.list) { const n = (g.index ? g.index.count : g.attributes.position.count) / 3; tv += n; if (bk.no !== true) th += n; } for (const [g] of bk.smalls) tv += (g.index ? g.index.count : g.attributes.position.count) / 3; }
    parts.headTris = [tv, th]; }
  if (!look.monster) { // heroes, rivals, NPCs: rigid-skinned merged meshes (a handful of draw calls)
    const sk = K.bakeSkinned(body, !!look.outline);
    detail = sk.hull ? [sk.hull] : []; parts.skinned = sk;
  } else { K.bake(); detail = K.detail; if (parts.weapon?.userData.detail) detail.push(...parts.weapon.userData.detail); }
  if (look.outline && look.monster) {
    const hulls = []; addOutline(body, hulls);
    // hard draw-call budget (phones): drop the ink hulls of the smallest parts first until the character fits in 90 meshes
    let n = 0; root.traverse((o) => { if (o.isMesh) n++; });
    if (n > 90) { hulls.forEach((h) => { h.geometry.boundingSphere || h.geometry.computeBoundingSphere(); }); hulls.sort((a, b) => a.geometry.boundingSphere.radius - b.geometry.boundingSphere.radius);
      while (n > 90 && hulls.length) { const h = hulls.shift(); h.parent.remove(h); n--; } }
    detail.push(...hulls);
  }
  body.scale.setScalar(look.scale ?? 1);
  if (hero) parts.hero = true;
  parts.build = build; parts.cls = style;
  parts.seed = (seed * 1.37 + (look.hair ?? 0) % 7) % 10;
  root.userData = { parts, kind: 'humanoid', height: 2.75 * (look.scale ?? 1), body, lod: { detail } };
  return root;
}

// ---------- ANIMATION ----------
// state: {t, moving, speed (u/s), turn (rad still to turn), atk (0..1), dead, hit (0..1), bow, cast, mounted}. Allocation-free.
const ease = (x) => x * x * (3 - 2 * x);
const TAU = Math.PI * 2;
const ss01 = (x) => { const k = x < 0 ? 0 : x > 1 ? 1 : x; return k * k * (3 - 2 * k); };
const clamp1 = (x) => (x < -1 ? -1 : x > 1 ? 1 : x);
// pauldrons sit between torso and arm: they take part of the upper arm's swing / raise, so neither a seam nor clipping shows
function pauFollow(parts) {
  for (const [p, a] of [[parts.pauL, parts.armL], [parts.pauR, parts.armR]]) {
    const x = a.rotation.x, z = a.rotation.z;
    p.rotation.set(Math.max(-1.1, Math.min(0.7, x * 0.55)), a.rotation.y * 0.3, z * 0.55);
  }
}
const POSE_N = 10;
function savePose(parts) {
  const q = parts.pre ||= new Float32Array(POSE_N), { armL, armR, foreL, foreR, chest } = parts;
  q[0] = armL.rotation.x; q[1] = armL.rotation.y; q[2] = armL.rotation.z; q[3] = armR.rotation.x; q[4] = armR.rotation.y; q[5] = armR.rotation.z;
  q[6] = foreL.rotation.x; q[7] = foreR.rotation.x; q[8] = chest.rotation.y; q[9] = chest.rotation.x; return q;
}
function blendPose(parts, q, k) { // current (attack) pose weighted k over the saved pose
  const { armL, armR, foreL, foreR, chest } = parts, L = (a, b) => a + (b - a) * k;
  armL.rotation.set(L(q[0], armL.rotation.x), L(q[1], armL.rotation.y), L(q[2], armL.rotation.z)); armR.rotation.set(L(q[3], armR.rotation.x), L(q[4], armR.rotation.y), L(q[5], armR.rotation.z));
  foreL.rotation.x = L(q[6], foreL.rotation.x); foreR.rotation.x = L(q[7], foreR.rotation.x); chest.rotation.y = L(q[8], chest.rotation.y); chest.rotation.x = L(q[9], chest.rotation.x);
}
// ---- two-handed "ready" guard: right hand high at the chest, left hand low on the haft near the hip, haft diagonal across
// the body, head out to the left and low. Solved once per character (both hands reach their haft points by small IK).
// ---- support-class weapons (cleric mace+shield / hammer, archer bow / crossbow, mage staff / wand) ----
// HAND_SCALE: in-hand scale per weapon type so the weapon reads at the game camera distance (fighter weapons are the benchmark).
export const HAND_SCALE = { mace: 1.3, hammer: [1.22, 0.9], bow: 1.35, crossbow: 1.3, staff: 1.3, wand: 1.4, shield: 1.0 };
// SUP_POSE: carry + attack poses per type, as data (tuned against the clip check, tools/clip_check.py + clip_tune.py).
// arms: [x, y, z, elbow]; R / L idle, Rr / Lr run deltas, sR / sL walk swing; dir / dirR weapon direction (chest space) idle / run;
// atk: key poses at progress p (anticipation -> strike), then back to the carry; cast: the same for skill casts (optional).
export const GS_REST = [1.5, 0.15, -0.6], GS_ARM = [-0.42, 0, 0.32, -1.95]; // greatsword shoulder carry (weapon rest euler, right arm x/y/z/elbow)
export const SUP_POSE = {
  // fighters (two: left-hand spread along the haft from the right hand, solved per frame by armIK; atk2: alternate swing)
  sword: { R: [0.3, 0.3, 0.47, -0.45], Rr: [-0.15, 0, 0.21, -0.1], sR: 0.06, L: [-0.42, 0.25, -0.28, -1.25], Lr: [-0.2, 0, 0, -0.15], sL: -0.06, dir: [0.65, 0.56, 0.55], dirR: [0.4, 0.25, 0.9], ref: [0, 0, 1], atk: [{ p: 0.32, R: [-2.55, 0.05, 0.42, -0.75], L: [-0.95, 0.35, -0.2, -1.35], dir: [0.25, 0, -1.1], cy: 0.35, bx: -0.06, bz: 0 }, { p: 0.52, R: [-0.05, 0.1, 0.67, -0.05], L: [-0.95, 0.35, -0.2, -1.35], dir: [0, -0.1, 0.95], cy: -0.3, bx: 0.14, bz: 0.12 }], atk2: [{ p: 0.32, R: [-1.3, 0, 1, -0.4], L: [-0.95, 0.35, -0.2, -1.35], dir: [0.9, 0.2, -0.4], cy: 0.4, bx: -0.03, bz: 0 }, { p: 0.52, R: [-1.2, 0.15, -0.3, -0.25], L: [-0.95, 0.35, -0.2, -1.35], dir: [-1, 0.2, 0.4], cy: -0.5, bx: 0.08, bz: 0.1 }] },
  greataxe: { hold: true, two: 0.5, ref: [0, 0, 1], atk: [{ p: 0.3, R: [-2.2, -0.15, 0.3, -0.8], L: [-0.3, 0.2, -0.5, -0.6], dir: [0.45, 0.4, -0.75], cy: 0.2, bx: -0.08, bz: 0 }, { p: 0.5, R: [-1.1, 0, 0.4, -0.4], L: [-0.3, 0.2, -0.6, -0.6], dir: [-0.05, -0.7, 0.65], cy: -0.15, bx: 0.16, bz: 0.14 }], atk2: [{ p: 0.32, R: [-1.25, -0.05, 1.15, -0.45], L: [-0.2, 0, -0.7, -0.4], dir: [0.85, 0.3, -0.45], cy: 0.45, bx: -0.04, bz: 0 }, { p: 0.52, R: [-0.8, 0.3, -0.2, -0.2], L: [-0.2, 0, -0.8, -0.4], dir: [-0.8, 0.35, 0.6], cy: -0.5, bx: 0.08, bz: 0.12 }] },
  greatsword: { hold: true, two: -0.22, ref: [0, 0, 1], atk: [{ p: 0.3, R: [-2.1, 0.05, 0.4, -0.2], L: [-0.2, 0.3, -0.4, -0.55], dir: [1.1, 0.95, -1.6], cy: 0.2, bx: -0.08, bz: 0 }, { p: 0.5, R: [-0.85, 0.3, 1.85, -0.45], L: [-0.3, 0.2, -0.6, -0.6], dir: [-0.65, 0.5, 0.7], cy: -0.15, bx: 0.16, bz: 0.14 }], atk2: [{ p: 0.32, R: [-1.1, -0.6, 1.6, 0.2], L: [-0.2, 0, -0.7, -0.4], dir: [1.15, 0.05, -1.3], cy: 0.45, bx: -0.04, bz: 0 }, { p: 0.52, R: [-1.85, 0.25, 0.2, 0.3], L: [-0.2, 0, -0.8, -0.4], dir: [-0.9, 0.4, -0.05], cy: -0.5, bx: 0.08, bz: 0.12 }] },
  mace: { R: [0.1, 0.2, 0.47, -0.65], Rr: [-0.35, 0, 0.21, -0.3], sR: 0.06, L: [-0.42, 0.25, -0.28, -1.25], Lr: [-0.2, 0, 0, -0.15], sL: -0.06, dir: [0.65, 0.56, 0.6], dirR: [0.6, 0.25, 0.9], ref: [0, 0, 1], atk: [{ p: 0.32, R: [-2.55, 0, 0.37, -0.95], L: [-0.95, 0.35, -0.2, -1.35], dir: [0.1, 0, -1.15], cy: 0.35, bx: -0.06 }, { p: 0.52, R: [-0.05, 0.1, 0.62, -0.05], L: [-0.95, 0.35, -0.2, -1.35], dir: [-0.1, -0.25, 0.95], cy: -0.3, bx: 0.14 }], cast: [{ p: 0.4, R: [-2.6, 0, 0.3, -0.3], L: [-0.95, 0.35, -0.2, -1.35], dir: [0.1, 1, 0.1], cy: 0, bx: -0.05 }] },
  hammer: { R: [0.05, 0.2, 0.47, -0.75], Rr: [-0.35, 0, 0.21, -0.3], sR: 0.05, L: [-0.42, 0.25, -0.28, -1.25], Lr: [-0.2, 0, 0, -0.15], sL: -0.06, dir: [0.45, 0.8, 0.45], dirR: [0.75, 0.6, 0.3], ref: [0, 0, 1], atk: [{ p: 0.42, R: [-2.75, 0, 0.3, -1.2], L: [-0.95, 0.35, -0.2, -1.35], dir: [0.15, 0.2, -1.1], cy: 0.45, bx: -0.1 }, { p: 0.58, R: [-0.15, 0.1, 0.55, -0.05], L: [-0.95, 0.35, -0.2, -1.35], dir: [-0.05, -0.45, 0.95], cy: -0.35, bx: 0.18 }], cast: [{ p: 0.4, R: [-2.6, 0, 0.3, -0.3], L: [-0.95, 0.35, -0.2, -1.35], dir: [0.1, 1, 0.1], cy: 0, bx: -0.05 }] },
  staff: { R: [-0.33, 0.2, 0.7, -0.85], Rr: [-0.2, 0.2, 0, -0.35], sR: 0.22, dir: [0.2, 1, 0.08], dirR: [0.35, 1, 0.68], dS: 0.18, ref: [0, 0, 1], atk: [{ p: 0.32, R: [-2.1, 0.15, 0.5, -0.3], L: [-1, 0, -0.1, -0.9], dir: [0.02, 0.85, 0.4], cy: -0.25, bx: -0.08 }, { p: 0.52, R: [-1.05, 0.1, 0.15, -0.15], L: [-1.3, 0, 0.35, -0.9], dir: [-0.08, 0.3, 1], cy: 0.2, bx: 0.1 }] },
  wand: { R: [0.23, 0.05, 0.35, -0.55], Rr: [-0.1, 0, 0, -0.25], sR: 0.12, dir: [0.02, 0.5, 0.85], dirR: [0.22, 0.55, 0.95], ref: [0, 1, 0], atk: [{ p: 0.32, R: [-1.35, 0.3, 0.72, -1.15], dir: [0.35, 0.9, -0.5], cy: 0.3, bx: 0 }, { p: 0.5, R: [-1.25, 0.15, 0.42, 0.05], dir: [-0.3, 0.26, 0.65], cy: -0.15, bx: 0 }] },
  bow: { left: true, L: [-0.18, -0.05, -0.5, -0.65], Lr: [-0.25, 0, 0, -0.45], sL: -0.12, dir: [0, 1, 0.04], dirR: [0, 1, 0.3], ref: [0, 0, 1], atk: [{ p: 0.14, L: [-1.5, 0.1, -0.21, -0.06], R: [-1.55, -0.7, -0.6, -0.9], dir: [0.05, 1, 0.05], ref: [1, 0, 0], cy: 0.3, bx: -0.02 }, { p: 0.3, L: [-1.5, 0.1, -0.21, -0.06], R: [-1.43, -0.73, -0.39, -1.52], dir: [0.08, 1, 0.05], ref: [1, 0, 0], cy: 0.55, bx: -0.04 }, { p: 0.38, L: [-1.5, 0.1, -0.21, -0.06], R: [-1.25, -0.6, 0.5, -1.1], dir: [0.08, 1, 0.05], ref: [1, 0, 0], cy: 0.55, bx: 0 }] },
};
const SUP_TYPES = Object.keys(SUP_POSE);
const _se1 = new THREE.Euler(), _sq1 = new THREE.Quaternion(), _sq2 = new THREE.Quaternion(), _sm4 = new THREE.Matrix4(), _sx = new THREE.Vector3(), _sy = new THREE.Vector3(), _sz = new THREE.Vector3(), _sh = new THREE.Vector3();
// orient obj (a child of fore) so its +y points along chest-space dir, its +z toward the reference, grip (0,gy,0) in the hand (hx,hy,hz)
function aimObj(obj, arm, fore, dx, dy, dz, rx, ry, rz, gy, hx, hy, hz, gx = 0) {
  _sy.set(dx, dy, dz).normalize(); _sz.set(rx, ry, rz); _sx.crossVectors(_sy, _sz);
  if (_sx.lengthSq() < 0.01) { _sz.set(ry, rz, rx); _sx.crossVectors(_sy, _sz); }
  _sx.normalize(); _sz.crossVectors(_sx, _sy);
  _sm4.makeBasis(_sx, _sy, _sz); _sq1.setFromRotationMatrix(_sm4);
  _sq2.copy(arm.quaternion).multiply(fore.quaternion).invert().multiply(_sq1); obj.quaternion.copy(_sq2);
  _sh.set(gx, gy, 0).applyQuaternion(_sq2); obj.position.set(hx - _sh.x, hy - _sh.y, hz - _sh.z);
}
const mixA = (a, b, k) => a + (b - a) * k;
const seg = (p, a, b) => ease(Math.min(1, Math.max(0, (p - a) / (b - a))));
const lerpA = (o, a, k) => { for (let i = 0; i < o.length; i++) o[i] += (a[i] - o[i]) * k; };
// arms + weapon direction for this frame (carry blended with the attack keys); runs in place of the generic attack pose
function supportPose(parts, body, st, t) {
  const S = SUP_POSE[parts.wType], gw = parts.gwS ?? 0, run = (parts.runS ?? 0) * gw, ph = parts.gp || 0, c = Math.cos(TAU * (ph - 0.03)), sw = gw * (1 - 0.5 * (parts.runS ?? 0));
  const R = parts._sR ||= new Float32Array(4), L = parts._sL ||= new Float32Array(4), D = parts._sd ||= new Float32Array(3), { armL, armR, foreL, foreR, chest } = parts;
  const H = S.hold ? (parts.hold === undefined ? (parts.hold = solveHold(parts)) : parts.hold) : null, RF = parts._sref ||= new Float32Array(3); RF.set(S.ref);
  // carry
  let hasL = !!S.L || !!H, hasR = !!S.R || !!H;
  if (H) { R.set(H.aR); L.set(H.aL); D.set(HOLD[parts.wType].dir); const b = gw * (0.05 + 0.04 * run) * Math.sin(2 * TAU * (ph - 0.1)); R[0] += b; L[0] += b; }
  else {
    if (S.R) for (let i = 0; i < 4; i++) R[i] = S.R[i] + S.Rr[i] * run; if (S.sR) R[0] -= S.sR * sw * c;
    if (S.L) for (let i = 0; i < 4; i++) L[i] = S.L[i] + S.Lr[i] * run; if (S.sL) L[0] -= S.sL * sw * c;
    for (let i = 0; i < 3; i++) D[i] = S.dir[i] + (S.dirR[i] - S.dir[i]) * run; if (S.dS) D[2] += S.dS * c * gw * (1 - run);
  }
  if (!hasR) R.set([armR.rotation.x, armR.rotation.y, armR.rotation.z, foreR.rotation.x]);
  if (!hasL) L.set([armL.rotation.x, armL.rotation.y, armL.rotation.z, foreL.rotation.x]);
  // attack keys
  const keys = st.atk > 0 ? (st.cast && S.cast ? S.cast : parts.atkVar % 2 === 1 && S.atk2 ? S.atk2 : S.atk) : null; let cy = 0, bx = 0, bz = 0;
  if (keys && !st.mounted) {
    const p = st.atk, C0 = parts._sc ||= new Float32Array(11); C0.set(R, 0); C0.set(L, 4); C0.set(D, 8);
    let prev = 0;
    for (const K of keys) { const a = seg(p, prev, K.p); if (K.R) lerpA(R, K.R, a); if (K.L) lerpA(L, K.L, a); lerpA(D, K.dir, a); if (K.ref) lerpA(RF, K.ref, a); cy += ((K.cy || 0) - cy) * a; bx += ((K.bx || 0) - bx) * a; bz += ((K.bz || 0) - bz) * a; prev = K.p; }
    const back = seg(p, prev + 0.08, 1);
    for (let i = 0; i < 4; i++) { R[i] += (C0[i] - R[i]) * back; L[i] += (C0[4 + i] - L[i]) * back; } for (let i = 0; i < 3; i++) { D[i] += (C0[8 + i] - D[i]) * back; RF[i] += (S.ref[i] - RF[i]) * back; }
    cy *= 1 - back; bx *= 1 - back; bz *= 1 - back; hasR = hasL = true; parts._rel = seg(p, 0, 0.14) * (1 - seg(p, prev + 0.1, Math.min(1, prev + 0.4)));
    if (parts.wType === 'staff' || parts.wType === 'wand') parts._flare = Math.max(0, Math.sin(seg(p, keys[0].p * 0.9, Math.min(1, keys[keys.length - 1].p + 0.25)) * Math.PI)); else parts._flare = 0;
  } else { parts._flare = 0; parts._rel = 0; }
  if (!st.mounted) {
    if (hasR) { armR.rotation.set(R[0], R[1], R[2]); foreR.rotation.x = R[3]; }
    if (hasL) { armL.rotation.set(L[0], L[1], L[2]); foreL.rotation.x = L[3]; }
    chest.rotation.y += cy; body.rotation.x += bx; body.position.z += bz; body.position.y -= Math.abs(bx) * 0.15;
  }
}
const _ik = { d: new THREE.Vector3(), h: new THREE.Vector3(), e: new THREE.Vector3(), p: new THREE.Vector3(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), q3: new THREE.Quaternion() };
function armIK(arm, fore, tx, ty, tz, side) { // hand (fore-space 0,-0.34,0.03) to the chest-space target; elbow pointed out and down
  const a = -fore.position.y, b = 0.34, d = _ik.d.set(tx - arm.position.x, ty - arm.position.y, tz - arm.position.z), L = Math.max(0.08, Math.min(a + b - 0.004, d.length()));
  const kn = Math.PI - Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - L * L) / (2 * a * b))));
  fore.rotation.set(-kn, 0, 0);
  const h = _ik.h.set(0, -a - b * Math.cos(kn), b * Math.sin(kn)).normalize(); d.normalize();
  const q = _ik.q.setFromUnitVectors(h, d), e = _ik.e.set(0, -a, 0).applyQuaternion(q), P = _ik.p.set(side * 0.8, -0.6, -0.3);
  e.addScaledVector(d, -e.dot(d)); P.addScaledVector(d, -P.dot(d));
  if (e.lengthSq() > 1e-6 && P.lengthSq() > 1e-6) { e.normalize(); P.normalize(); const ang = Math.atan2(_ik.h.crossVectors(e, P).dot(d), e.dot(P)); q.premultiply(_ik.q2.setFromAxisAngle(d, ang)); }
  arm.quaternion.copy(q);
}
// weapon / shield orientation (runs last, after hit reactions)
function supportWeapon(parts, st, t) {
  const S = SUP_POSE[parts.wType], w = parts.weapon, D = parts._sd; if (!D) return;
  const left = !!S.left, a = left ? parts.armL : parts.armR, f = left ? parts.foreL : parts.foreR, r = parts._sref || S.ref;
  aimObj(w, a, f, D[0], D[1], D[2], r[0], r[1], r[2], (w.userData.gy ?? 0) * w.scale.y, 0, -0.34, left ? 0.04 : 0.03, (w.userData.gx ?? 0) * w.scale.x);
  if (parts.bowStr) bowString(parts, w, st);
  if (S.two != null && !st.mounted) { // off hand on the haft: point `two` along the weapon from the grip, reached by analytic arm IK
    _sh.set(0, (S.two + (w.userData.gy ?? 0)) * w.scale.y, 0).applyQuaternion(w.quaternion).add(w.position).applyQuaternion(parts.foreR.quaternion).add(parts.foreR.position).applyQuaternion(parts.armR.quaternion).add(parts.armR.position);
    const rel = parts._rel || 0;
    if (rel < 0.999) { _ik.q3.copy(parts.armL.quaternion); const f0 = parts.foreL.rotation.x; armIK(parts.armL, parts.foreL, _sh.x, _sh.y, _sh.z, -1); if (rel > 0.001) { parts.armL.quaternion.slerp(_ik.q3, rel); parts.foreL.rotation.x += (f0 - parts.foreL.rotation.x) * rel; } }
  }
  if (parts.shield && (parts.wType === 'mace' || parts.wType === 'hammer' || parts.wType === 'sword')) aimObj(parts.shield, parts.armL, parts.foreL, 0.05, 1, 0.1, -0.3, 0, 1, 0, -0.1, -0.2, 0.02);
  const fl = parts.flare;
  if (fl) { const e = parts._flare || 0; fl.material.opacity = Math.min(1, (parts.flareBase || 0) + 0.9 * e * (0.85 + 0.15 * Math.sin(t * 40))); fl.scale.setScalar((parts.flareS || 0.3) * (1 + 1.6 * e)); }
}
const _bv = new THREE.Vector3(), _bq = new THREE.Quaternion(), _bu = new THREE.Vector3(0, 1, 0);
function bowString(parts, w, st) { // draw: string pulled to the string hand, arrow nocked from the hand through the arrow shelf; release snaps it back
  const B = parts.bowStr, p = st.atk > 0 && st.bow !== false ? st.atk : 0, k = p ? seg(p, 0.1, 0.3) * (1 - seg(p, 0.31, 0.35)) : 0;
  B.p.scale.setScalar(k > 0.01 ? 1e-4 : 1); B.line.visible = k > 0.01; B.arrow.visible = k > 0.01;
  if (k <= 0.01) return;
  parts.foreR.updateWorldMatrix(true, false); w.updateWorldMatrix(true, false);
  parts.foreR.localToWorld(_bv.set(0, -0.36, 0.02)); w.worldToLocal(_bv);
  const mx = (B.a[0] + B.b[0]) / 2, my = (B.a[1] + B.b[1]) / 2, nx = mx + (_bv.x - mx) * k, ny = my + (_bv.y - my) * k, nz = _bv.z * k;
  const P = B.line.geometry.attributes.position; P.setXYZ(0, B.a[0], B.a[1], 0); P.setXYZ(1, nx, ny, nz); P.setXYZ(2, B.b[0], B.b[1], 0); P.needsUpdate = true;
  // arrow: from the nock through the shelf (riser at x -0.06, y 0.45 + 0.1), ~0.25 past it
  const sx = -0.02, sy = 0.5; _bv.set(sx - nx, sy - ny, -nz); const L = _bv.length() + 0.25; _bv.normalize();
  B.arrow.position.set(nx, ny, nz); B.arrow.quaternion.copy(_bq.setFromUnitVectors(_bu, _bv)); B.arrow.scale.set(1, L, 1);
}
function crossbowAttack(parts, body, st, p) { // shoulder up, aim, recoil kick (two-hand hold solved in solveHold)
  const H = parts.hold?.aim; if (!H) return; const k = ease(Math.min(1, p * 6, (1 - p) * 4.5)), kick = Math.sin(seg(p, 0.26, 0.4) * Math.PI) * 0.4, { armL, armR, foreL, foreR, chest } = parts;
  armR.rotation.set(mixA(armR.rotation.x, H.aR[0] - 0.3 * kick, k), mixA(armR.rotation.y, H.aR[1], k), mixA(armR.rotation.z, H.aR[2], k)); foreR.rotation.x = mixA(foreR.rotation.x, H.aR[3], k);
  armL.rotation.set(mixA(armL.rotation.x, H.aL[0] - 0.3 * kick, k), mixA(armL.rotation.y, H.aL[1], k), mixA(armL.rotation.z, H.aL[2], k)); foreL.rotation.x = mixA(foreL.rotation.x, H.aL[3], k);
  chest.rotation.y -= 0.2 * Math.sin(p * Math.PI); chest.rotation.x -= 0.12 * kick; body.rotation.x -= 0.05 * kick;
}
const POSE_TYPES = ['hammer', 'crossbow', 'wand'];
export const HOLD = {
  greataxe: { hand: [0.35, 1.61, 0.31], dir: [-0.82, -0.3, 0.4], spread: 0.5, roll: 0.25 },
  greatsword: { hand: [0, 1.3, 0.75], dir: [0.6, 1, 0.4], spread: -0.22, roll: 0 }, // high guard: hilt at the chest, blade raised up and out past the right shoulder (clear of the face)
  crossbow: { hand: [0.35, 1.15, 0.07], dir: [-0.12, -0.1, 1], spread: 0.45, roll: 1.4, up: true, oneHand: true, aim: { hand: [0.45, 1.3, 0.55], dir: [-0.06, 0.02, 1], L: [-1.2, 0.55, 0.55, -1.1], spread: 0.18, roll: 0, up: true } }, // carried one-handed at the hip, stock forward, prod upright (clears the body); aim: two hands at the shoulder
};
function solveHold(parts, cfg0) {
  const cfg = cfg0 || HOLD[parts.wType]; if (!cfg) return null;
  const { armL, armR, foreL, foreR, weapon: w } = parts;
  const E = new THREE.Euler(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), M = new THREE.Matrix4(), M2 = new THREE.Matrix4();
  const elbow = foreR.position.y, handY = -0.335;
  // hand position (chest space) for arm euler (x,y,z) + elbow bend f
  const handAt = (arm, x, y, z, f, out) => { out.set(0, handY, 0).applyEuler(E.set(f, 0, 0)); out.y += elbow; return out.applyEuler(E.set(x, y, z)).add(arm.position); };
  const solve = (arm, T, sgn, init) => {
    const q = init.slice(), lo = [-2.6, -1.4, -0.6, -2.4], hi = [0.8, 1.4, 0.9, 0];
    if (sgn < 0) { lo[2] = -0.9; hi[2] = 0.6; }
    const cost = () => handAt(arm, q[0], q[1], q[2], q[3], V).distanceToSquared(T) + 0.002 * (q[1] * q[1] + q[2] * q[2]);
    let c = cost();
    for (const st of [0.3, 0.15, 0.08, 0.04, 0.02, 0.01, 0.005]) for (let it = 0; it < 40; it++) { let moved = false;
      for (let i = 0; i < 4; i++) for (const d of [st, -st]) { const o = q[i]; q[i] = Math.max(lo[i], Math.min(hi[i], o + d)); const c2 = cost(); if (c2 < c - 1e-7) { c = c2; moved = true; } else q[i] = o; }
      if (!moved) break; }
    return q;
  };
  const HR = new THREE.Vector3(...cfg.hand), D = new THREE.Vector3(...cfg.dir).normalize();
  const qR = solve(armR, HR, 1, [-0.5, -0.4, 0.1, -1.5]);
  armR.rotation.set(qR[0], qR[1], qR[2]); foreR.rotation.set(qR[3], 0, 0); armR.updateMatrix(); foreR.updateMatrix();
  // weapon orientation: +y along the haft (towards the head), blade plane roughly facing the camera (local z forward), rolled a little
  const Y = D, Z0 = cfg.up ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1), X = new THREE.Vector3().crossVectors(Y, Z0).normalize(), Z = new THREE.Vector3().crossVectors(X, Y);
  M.makeBasis(X, Y, Z); Q.setFromRotationMatrix(M).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), cfg.roll));
  M2.multiplyMatrices(armR.matrix, foreR.matrix); const qf = new THREE.Quaternion().setFromRotationMatrix(M2);
  const wq = qf.invert().multiply(Q); E.setFromQuaternion(wq, 'XYZ'); const wr = [E.x, E.y, E.z];
  // left hand: further along the haft (spread > 0: towards the head)
  const W0 = new THREE.Vector3().copy(w.position).applyMatrix4(M2);
  const TL = W0.clone().addScaledVector(D, cfg.spread);
  const qL = solve(armL, TL, -1, [-0.4, 0.3, -0.1, -1.2]);
  const err = handAt(armL, qL[0], qL[1], qL[2], qL[3], V).distanceTo(TL);
  const out = { aR: qR, aL: qL, w: wr, err };
  if (cfg.aim && !cfg0) { out.aim = solveHold(parts, cfg.aim); if (out.aim && cfg.aim.L) out.aim.aL = cfg.aim.L; /* fixed support arm when the off hand can't reach the stock */ if (out.aim) parts.wAtk = out.aim.w; armR.rotation.set(qR[0], qR[1], qR[2]); foreR.rotation.set(qR[3], 0, 0); }
  return out;
}
// hero locomotion: foot-planted IK walk / run with heel-to-toe roll, pelvis bob / sway / twist, counter-rotating
// shoulders, arm swing, speed-scaled lean, smooth idle with breathing and slow weight shifts. Allocation-free.
const LEG_A = 0.4, LEG_B = 0.34, ANK = 0.06;
function legIK(leg, shin, foot, hx, fx, fy, fz, pitch, body) {
  // foot target (fx, fy, fz) in root space -> body space (undo body position, then rotation XYZ)
  const s = body.scale.x || 1;
  let x = (fx - body.position.x) / s, y = (fy - body.position.y) / s, z = (fz - body.position.z) / s;
  const r = body.rotation; let c = Math.cos(-r.x), n = Math.sin(-r.x), t;
  t = y * c - z * n; z = y * n + z * c; y = t; // Rx^-1
  c = Math.cos(-r.y); n = Math.sin(-r.y); t = x * c + z * n; z = -x * n + z * c; x = t; // Ry^-1
  c = Math.cos(-r.z); n = Math.sin(-r.z); t = x * c - y * n; y = x * n + y * c; x = t; // Rz^-1
  const dx = x - hx, dy = y - 0.8, dz = z;
  const rz = Math.atan2(dx, -dy), dv = -Math.hypot(dx, dy);
  const D = Math.max(0.2, Math.min(LEG_A + LEG_B - 0.004, Math.hypot(dz, dv)));
  const phi = Math.atan2(dz, -dv);
  const al = Math.acos(clamp1((LEG_A * LEG_A + D * D - LEG_B * LEG_B) / (2 * LEG_A * D)));
  const kn = Math.PI - Math.acos(clamp1((LEG_A * LEG_A + LEG_B * LEG_B - D * D) / (2 * LEG_A * LEG_B)));
  leg.rotation.set(-(phi + al), 0, rz); shin.rotation.x = kn;
  foot.rotation.x = pitch - r.x - (kn - phi - al); foot.rotation.z = -rz * 0.8;
}
const _ft = new Float32Array(4);
// one foot over the cycle: p = this foot's phase (0 = heel strike), returns [z (rel. to stride centre), lift, pitch] in _ft
function footCycle(p, duty, Lst, run, gw) {
  if (p < duty) { // stance: planted point slides back at exactly body speed; heel strike roll -> flat -> heel lift onto the ball
    const s = p / duty, z = Lst * (0.5 - s);
    let pitch = 0; if (s < 0.2) pitch = -(0.3 - 0.12 * run) * (1 - s / 0.2) ** 2; else if (s > 0.55) pitch = (0.55 + 0.35 * run) * ((s - 0.55) / 0.45) ** 1.6;
    pitch *= gw;
    let az = z, ay = 0;
    if (pitch >= 0) { az = z + 0.13 + ANK * Math.sin(pitch) - 0.13 * Math.cos(pitch); ay = ANK * Math.cos(pitch) + 0.13 * Math.sin(pitch) - ANK; }
    else { az = z - 0.06 + ANK * Math.sin(pitch) + 0.06 * Math.cos(pitch); ay = ANK * Math.cos(pitch) - 0.06 * Math.sin(pitch) - ANK; }
    _ft[0] = az; _ft[1] = ay; _ft[2] = pitch; return _ft;
  }
  // swing: foot leaves on the toe, knee folds (heel kicks up at a run), reaches forward and lands toe-up on the heel
  const u = (p - duty) / (1 - duty), e = u * u * (3 - 2 * u);
  const toeOff = 0.55 + 0.35 * run, land = -(0.3 - 0.12 * run);
  const z0 = -Lst * 0.5 + 0.13 + ANK * Math.sin(toeOff) - 0.13 * Math.cos(toeOff), y0 = ANK * Math.cos(toeOff) + 0.13 * Math.sin(toeOff) - ANK;
  const z1 = Lst * 0.5 - 0.06 + ANK * Math.sin(land) + 0.06 * Math.cos(land), y1 = ANK * Math.cos(land) - 0.06 * Math.sin(land) - ANK;
  const lift = (0.06 + 0.16 * run) * Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 1.2 * (1 - 0.3 * u);
  _ft[0] = z0 + (z1 - z0) * e - 0.05 * run * Math.sin(Math.PI * u) * (1 - u); // heel trails a moment before the leg swings through
  _ft[1] = (y0 + (y1 - y0) * e + lift) * gw;
  _ft[2] = (toeOff + (land - toeOff) * ss01(u * 1.3) + 0.25 * run * Math.sin(Math.PI * u)) * gw;
  return _ft;
}
function heroLocomotion(parts, body, st, t, v, gw, run, cyc, breath, duty, crouch0, bobA0) {
  parts.gwS = gw; parts.runS = run;
  const ph = parts.gp, ig = 1 - gw, { legL, legR, shinL, shinR, footL, footR, armL, armR, foreL, foreR, chest, head } = parts;
  const Lst = duty * cyc, sd = parts.seed || 0;
  // ---- idle: breathing + an occasional slow weight shift onto one leg ----
  const ws = Math.max(-1, Math.min(1, Math.sin(t * 0.55 + sd) * 2.2)), shift = ig * 0.028 * ws;
  // ---- pelvis ----
  const bobA = bobA0 * gw, bob = -bobA * Math.cos(2 * TAU * (ph - run * duty * 0.5));
  const crouch = -crouch0 * gw;
  const sway = -(0.024 * (1 - 0.6 * run)) * gw * Math.cos(TAU * (ph - duty * 0.5));
  const acc = Math.max(-14, Math.min(14, parts.acc || 0));
  const turnLean = Math.max(-0.22, Math.min(0.22, (st.turn || 0) * 0.35)) * Math.min(1, v / 3);
  const lean = (0.05 + 0.15 * run) * gw + acc * 0.011 + (parts.stoop ? 0.1 : 0) * ig;
  const twist = (0.13 - 0.04 * run) * gw * Math.cos(TAU * ph);
  const roll = -0.035 * gw * (1 - 0.4 * run) * Math.cos(TAU * (ph - duty * 0.5)) - shift * 1.1;
  body.position.set(sway + shift, bob + crouch - Math.abs(shift) * 0.25 + ig * breath * 0.006, 0);
  body.rotation.set(lean, twist + ig * (0.05 + Math.sin(t * 0.8) * 0.02), roll - turnLean);
  // ---- legs: foot targets (root space), blended from the idle stance ----
  const zc = 0.8 * Math.sin(lean) * 0.9 + 0.02 * gw; // stride centred under the leaning hips
  for (let i = 0; i < 2; i++) {
    const L = i === 0, hx = (L ? -0.16 : 0.16) * (parts.build || 1), p = L ? ph : (ph + 0.5) % 1;
    const f = footCycle(p, duty, Lst, run, gw);
    const ix = hx * 1.06 + (L ? 0 : 0), iz = L ? 0.05 : -0.025; // idle stance: feet a touch apart, left slightly ahead
    const fx = ix * ig + hx * (0.9 - 0.3 * run) * gw, fz = iz * ig + (f[0] + zc) * gw, fy = f[1];
    legIK(L ? legL : legR, L ? shinL : shinR, L ? footL : footR, hx, fx, fy + ANK, fz, f[2], body);
  }
  // ---- upper body: counter-rotating shoulders, counter-roll, breathing ----
  chest.rotation.set(0.02 * run * gw - ig * breath * 0.012, -twist * 1.75 + ig * Math.sin(t * 0.5 + sd) * 0.03, -roll * 0.7);
  // ---- arms: swing opposite to the legs (lagging a touch), elbows fold more at a run ----
  const as = (0.3 + 0.42 * run) * gw, ca = Math.cos(TAU * (ph - 0.03));
  armL.rotation.set(as * ca - 0.12 * run * gw + ig * Math.sin(t * 1.3) * 0.035, 0.18 * run * gw * Math.max(0, -ca), -0.1 - breath * 0.02 * ig - (0.1 + 0.08 * run) * gw);
  armR.rotation.set(-as * ca - 0.12 * run * gw - ig * Math.sin(t * 1.3 + 0.5) * 0.035, -0.18 * run * gw * Math.max(0, ca), 0.1 + breath * 0.02 * ig + (0.1 + 0.08 * run) * gw);
  foreL.rotation.x = -0.2 - (0.2 + 0.95 * run) * gw - 0.35 * gw * Math.max(0, -ca);
  foreR.rotation.x = -0.25 - (0.2 + 0.95 * run) * gw - 0.35 * gw * Math.max(0, ca);
  // ---- head: steady gaze (counter the twist and lean), idle glances ----
  head.rotation.set(ig * (Math.sin(t * 0.9) * 0.03 - breath * 0.015) - lean * 0.55, ig * Math.sin(t * 0.7) * 0.12 + twist * 0.6, ig * Math.sin(t * 0.5) * 0.04 - roll * 0.3);
  // ---- greatsword: rests on the right shoulder, left arm swings free (unchanged look) ----
  if (parts.twoHand && parts.wType === 'greatsword') { const b = gw * Math.sin(TAU * ph * 2) * 0.04; armR.rotation.set(GS_ARM[0] + b, GS_ARM[1], GS_ARM[2]); foreR.rotation.x = GS_ARM[3] + b; }
  // ---- two-handed ready guard: both hands on the haft, locked in chest space; the whole grip bobs with the stride ----
  else if (parts.twoHand && !st.mounted) {
    const H = parts.hold === undefined ? (parts.hold = solveHold(parts)) : parts.hold;
    if (H) {
      const b = gw * (0.05 + 0.04 * run) * Math.sin(2 * TAU * (ph - 0.1)) + ig * breath * 0.025; // rigid pre-rotation about the shoulder line keeps both hands on the haft
      armR.rotation.set(H.aR[0] + b, H.aR[1], H.aR[2]); foreR.rotation.x = H.aR[3];
      if (!HOLD[parts.wType]?.oneHand) { armL.rotation.set(H.aL[0] + b, H.aL[1], H.aL[2]); foreL.rotation.x = H.aL[3]; }
    }
  }
  const tl = parts.tails;
  if (tl) { // hair tails: damped spring toward a speed / acceleration / turn target, plus a stride bounce (secondary motion)
    const cv = Math.min(1, v / 6), dts = Math.min(0.05, parts.dtS || 0), hs = parts.hairS ||= new Float32Array(4);
    const tx = cv * 0.55 + Math.max(-0.4, Math.min(0.5, (parts.acc || 0) * 0.04)), tz = -(st.turn || 0) * 0.5;
    if (dts > 0) { hs[1] += ((tx - hs[0]) * 90 - hs[1] * 11) * dts; hs[0] += hs[1] * dts; hs[3] += ((tz - hs[2]) * 70 - hs[3] * 9) * dts; hs[2] += hs[3] * dts; } else { hs[0] = tx; hs[2] = 0; }
    for (let i = 0; i < tl.length; i++) { const p = tl[i]; p.rotation.x = hs[0] + cv * Math.sin(TAU * ph * 2 + i) * 0.1 + (1 - cv) * Math.sin(t * 1.8 + i) * 0.06 + body.rotation.x; p.rotation.z = Math.max(-0.5, Math.min(0.5, hs[2])) + cv * Math.sin(TAU * ph + i * 1.3) * 0.12 + (1 - cv) * Math.sin(t * 1.4 + i * 1.3) * 0.05; } }
}
// ---- death / respawn / idle personality (classic heroes) ----
const lerp3 = (o, a, b, k) => o.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
const DP = { // [kneel (knees buckle, slump), down (on the back)]
  bodyR: [[0.32, 0, 0.06], [-1.5, 0, 0.12]], bodyP: [[0, -0.27, 0.06], [0, 0.24, 0]],
  armL: [[-0.25, 0, -0.2], [-0.6, 0, -1.3]], armR: [[-0.35, 0, 0.25], [-0.6, 0, 1.3]], fore: [[-0.5, -0.5], [-0.4, -0.4]],
  legL: [[-0.75, 0, -0.14], [-0.35, 0, -0.12]], legR: [[-0.2, 0, 0.16], [0.1, 0, 0.15]], shin: [[1.45, 1.75], [0.5, 0.15]], foot: [[0.2, -0.35], [0.3, 0.4]],
  head: [[0.45, 0.15, 0.1], [0.3, 0.5, 0]],
};
const _z3 = [0, 0, 0];
function deathPose(parts, body, e) { // e: seconds since death
  const k1 = ease(Math.min(1, e / 0.3)), k2 = Math.min(1, Math.max(0, (e - 0.26) / 0.5)), f = k2 * k2, bounce = e > 0.76 ? Math.sin(Math.min(1, (e - 0.76) / 0.22) * Math.PI) * 0.07 : 0;
  const P = (key, i) => { const a = DP[key][0], b = DP[key][1]; return i == null ? [a, b] : [a[i], b[i]]; };
  const two = (key, o) => { const [a, b] = P(key); lerp3(o, _z3, a, k1); o.set(o.x + (b[0] - o.x) * f, o.y + (b[1] - o.y) * f, o.z + (b[2] - o.z) * f); return o; };
  two('bodyR', body.rotation); body.rotation.x += bounce; two('bodyP', body.position); two('armL', parts.armL.rotation); two('armR', parts.armR.rotation); two('legL', parts.legL.rotation); two('legR', parts.legR.rotation); two('head', parts.head.rotation);
  if (parts.chest) parts.chest.rotation.set(0.2 * k1 * (1 - f), 0, 0);
  const sc = (pair, j) => pair[0][j] * k1 + (pair[1][j] - pair[0][j] * k1) * f;
  parts.foreL.rotation.x = sc(DP.fore, 0); parts.foreR.rotation.x = sc(DP.fore, 1);
  if (parts.shinL) { parts.shinL.rotation.x = sc(DP.shin, 0); parts.shinR.rotation.x = sc(DP.shin, 1); parts.footL.rotation.set(sc(DP.foot, 0), 0, 0); parts.footR.rotation.set(sc(DP.foot, 1), 0, 0); }
}
// idle fidgets after a few seconds standing (class flavoured), turn-in-place steps, respawn rise
const FIDGET = { fighter: ['shoulder', 'look'], cleric: ['pray', 'look'], archer: ['look', 'string'], mage: ['tap', 'look'] };
function heroExtras(parts, body, st, t, dt) {
  const gw = parts.gwS ?? 0, busy = st.atk > 0 || st.hit > 0 || gw > 0.05;
  // respawn: rise from a kneel over 0.9 s
  if (parts.reviveAt != null) { const r = (t - parts.reviveAt) / 0.9; if (r >= 1 || r < 0) parts.reviveAt = null; else { const w = 1 - ease(r);
    body.position.y -= 0.27 * w; body.rotation.x += 0.3 * w; parts.legL.rotation.x -= 0.75 * w; parts.legR.rotation.x -= 0.2 * w; if (parts.shinL) { parts.shinL.rotation.x += 1.4 * w; parts.shinR.rotation.x += 1.7 * w; parts.footL.rotation.x += 0.2 * w; parts.footR.rotation.x -= 0.35 * w; }
    parts.head.rotation.x += 0.35 * w * w; } }
  // airborne / landing (st.air = height above ground while jumping or knocked up; no jumps in game yet: hook for game / mp)
  const air = st.air || 0;
  if (air > 0.05) { parts.wasAir = true; const k = Math.min(1, air * 2);
    parts.legL.rotation.x -= 0.6 * k; parts.legR.rotation.x -= 0.25 * k; if (parts.shinL) { parts.shinL.rotation.x += 0.9 * k; parts.shinR.rotation.x += 0.6 * k; }
    parts.armL.rotation.z -= 0.5 * k; parts.armR.rotation.z += 0.5 * k; }
  else if (parts.wasAir) { parts.wasAir = false; parts.landAt = t; }
  if (parts.landAt != null) { const r = (t - parts.landAt) / 0.38; if (r >= 1 || r < 0) parts.landAt = null; else { const w = Math.sin(Math.PI * r) * (1 - 0.4 * r); // land: absorb with the knees, settle
    body.position.y -= 0.13 * w; body.rotation.x += 0.16 * w; parts.legL.rotation.x -= 0.4 * w; parts.legR.rotation.x -= 0.4 * w; if (parts.shinL) { parts.shinL.rotation.x += 0.8 * w; parts.shinR.rotation.x += 0.8 * w; parts.footL.rotation.x -= 0.4 * w; parts.footR.rotation.x -= 0.4 * w; }
    parts.head.rotation.x -= 0.12 * w; } }
  // turn in place: the upper body leads, feet step around
  const turn = Math.max(-1, Math.min(1, st.turn || 0)), tk = (1 - gw) * Math.min(1, Math.abs(turn) * 4);
  if (tk > 0.02 && parts.shinL) { const ph = t * 9, a = Math.max(0, Math.sin(ph)), b = Math.max(0, -Math.sin(ph));
    parts.legL.rotation.x -= 0.28 * a * tk; parts.shinL.rotation.x += 0.55 * a * tk; parts.legR.rotation.x -= 0.28 * b * tk; parts.shinR.rotation.x += 0.55 * b * tk;
    parts.chest.rotation.y += 0.3 * turn * (1 - gw); parts.head.rotation.y += 0.35 * turn * (1 - gw); }
  // idle fidgets
  parts.idleT = busy || tk > 0.1 ? 0 : (parts.idleT || 0) + (dt || 0);
  const start = 5 + (parts.seed || 0) % 3, dur = 2.2;
  if (parts.idleT > start) {
    const u = (parts.idleT - start) / dur; if (u >= 1) { parts.idleT = 0; parts.fidgetN = (parts.fidgetN || 0) + 1; return; }
    const w = Math.sin(Math.PI * u), list = FIDGET[parts.cls] || ['look'], kind = list[(parts.fidgetN || 0) % list.length], H = parts.head, C2 = parts.chest;
    if (kind === 'look') { H.rotation.y += 0.65 * Math.sin(u * TAU) * w; H.rotation.x -= 0.08 * w; C2.rotation.y += 0.12 * Math.sin(u * TAU) * w; }
    else if (kind === 'shoulder') { C2.rotation.z += 0.12 * Math.sin(u * TAU * 2) * w; H.rotation.z -= 0.25 * Math.sin(u * TAU * 2) * w; C2.rotation.x -= 0.06 * w; if (!parts.twoHand) { parts.armL.rotation.z -= 0.25 * w; parts.armL.rotation.x -= 0.2 * Math.sin(u * TAU * 2) * w; } }
    else if (kind === 'pray') { H.rotation.x += 0.3 * w; C2.rotation.x += 0.08 * w; body.position.y -= 0.02 * w; }
    else if (kind === 'string') { H.rotation.y += 0.45 * w; H.rotation.x += 0.2 * w; parts.armL.rotation.x -= 0.35 * w; parts.armR.rotation.x -= 0.5 * w; parts.foreR.rotation.x -= 0.6 * w; }
    else if (kind === 'tap') { const tap = Math.max(0, Math.sin(u * TAU * 3)) * w; parts.armR.rotation.x -= 0.25 * tap; body.position.y += 0.015 * tap; H.rotation.x -= 0.1 * w; H.rotation.z += 0.12 * w; }
  }
}
export function animate(group, st) {
  const { parts, body } = group.userData;
  const t = st.t;
  if (parts.fx) {
    const a = parts.fx.geometry.attributes.position, sd = parts.fx.userData.seed, f = parts.fx.userData.fx || { y0: 0.2, len: 1, r: 0.12 };
    for (let i = 0; i < a.count; i++) { const k = (t * 0.7 + i / a.count + sd) % 1; const ang = i * 2.4 + t * 2.5; const rr = f.r * (0.6 + 0.6 * Math.sin(i * 1.7 + t)); a.setXYZ(i, Math.cos(ang) * rr, f.y0 + k * f.len, Math.sin(ang) * rr); }
    a.needsUpdate = true; parts.fx.material.opacity = 0.65 + Math.sin(t * 7) * 0.3; parts.fx.material.size = 0.22 + Math.sin(t * 5.3) * 0.08;
  }
  if (parts.weapon?.userData.halo) parts.weapon.userData.halo.material.opacity = 0.4 + Math.sin(t * 4) * 0.15;
  const hero = parts.hero;
  // ---- locomotion state: smoothed speed and distance-driven gait phase (no foot sliding) ----
  const dt = Math.min(0.1, Math.max(0, t - (parts.lt ?? t))); parts.lt = t;
  const target = st.mounted ? 0 : st.speed ?? (st.moving ? 7.2 : 0);
  const v0 = parts.vs ?? 0, v = parts.vs = dt > 0 ? v0 + (target - v0) * Math.min(1, dt * 7) : target;
  parts.acc = dt > 0 ? (parts.acc ?? 0) + ((v - v0) / dt - (parts.acc ?? 0)) * Math.min(1, dt * 6) : 0; // smoothed acceleration (start / stop lean)
  const run = ss01((v - 3.4) / 2.6); // 0 walk .. 1 run
  const gw = ss01(v / 1.4); // idle -> gait blend
  // stride (two steps) = what the short legs can reach from the (crouched, bobbing) hip height at heel strike; the planted foot
  // travels exactly duty * cyc per cycle, so feet never slide (only very fast dashes stretch it)
  const duty = 0.6 - 0.27 * run, crouch = 0.04 + 0.04 * run, bobA = 0.018 + 0.022 * run;
  const hipC = 0.8 - crouch - bobA * Math.cos(TAU * run * duty) - ANK, reach = Math.sqrt(Math.max(0.01, 0.725 * 0.725 - hipC * hipC));
  const cyc = (2 * reach + 0.1) / duty * (0.5 + 0.5 * ss01(v / 2.2)) + Math.max(0, v - 7.8) * 0.12;
  if (st.phase != null) parts.gp = st.phase; // static viewers
  else { parts.gp = ((parts.gp ?? 0) + dt * v / cyc) % 1; if (dt === 0 && v > 0.25) parts.gp = (t * v / cyc) % 1; }
  const pL = parts.gp, cL = Math.cos(TAU * pL), sL = Math.sin(TAU * pL);
  if (parts.cape) {
    const cv = Math.min(1, v / 6);
    const cs = parts.capeS ||= new Float32Array(4), dtc = Math.min(0.05, dt), tx = cv * 0.45 + Math.max(-0.25, Math.min(0.35, (parts.acc || 0) * 0.03)), tz = -(st.turn || 0) * 0.3; // cloth spring: lags behind starts, stops and turns
    if (dtc > 0) { cs[1] += ((tx - cs[0]) * 60 - cs[1] * 8) * dtc; cs[0] += cs[1] * dtc; cs[3] += ((tz - cs[2]) * 50 - cs[3] * 7) * dtc; cs[2] += cs[3] * dtc; } else { cs[0] = tx; cs[2] = tz; }
    parts.cape.rotation.x = 0.08 + Math.max(-0.05, cs[0]) + cv * Math.sin(TAU * pL * 2) * 0.05 + (1 - cv) * (Math.sin(t * 1.5) * 0.04 + 0.02); parts.cape.rotation.z = Math.sin(t * 1.1) * 0.03 + Math.max(-0.35, Math.min(0.35, cs[2]));
    if (parts.capeLow) { parts.capeLow.rotation.x = cv * (0.32 + Math.sin(TAU * pL * 2 - 1.2) * 0.12) + Math.max(-0.2, Math.min(0.3, cs[1] * 0.08)) + (1 - cv) * (Math.sin(t * 1.5 - 0.9) * 0.07 + 0.03) + (st.hit > 0 ? st.hit * 0.3 : 0); parts.capeLow.rotation.z = Math.sin(t * 1.3 - 0.6) * 0.05; }
  }
  if (parts.tome) { parts.tome.position.y = (parts.tome.userData.y0 ??= parts.tome.position.y) + Math.sin(t * 1.9) * 0.06; parts.tome.rotation.y = Math.sin(t * 0.8) * 0.3; }
  if (parts.wings) { parts.wings.rotation.y = 0; parts.wings.scale.x = 1 + Math.sin(t * 1.6) * 0.06; }
  if (parts.banner) parts.banner.rotation.z = (parts.banner.userData.rz ??= parts.banner.rotation.z) + Math.sin(t * 1.3) * 0.03;
  if (parts.shadowFx) { const a = parts.shadowFx.geometry.attributes.position; for (let i = 0; i < a.count; i++) { const k = (t * 0.35 + i / a.count) % 1, ang = i * 2.39 + t * 0.6; a.setXYZ(i, Math.cos(ang) * (0.35 + 0.25 * k), 0.15 + k * 1.9, Math.sin(ang) * (0.3 + 0.25 * k)); } a.needsUpdate = true; }
  if (parts.orbit) { parts.orbit.rotation.y = t * 0.9; parts.orbit.position.y = (parts.orbit.userData.y0 ??= parts.orbit.position.y) + Math.sin(t * 1.7) * 0.05; }
  if (parts.ribbon) { const cv = Math.min(1, v / 6); parts.ribbon.rotation.x = cv * (1.0 + Math.sin(t * 12) * 0.12) + (1 - cv) * (0.05 + Math.sin(t * 1.6) * 0.06); parts.ribbon.rotation.z = Math.sin(t * 2.1) * 0.1; }
  if (parts.scarf) { const cv = Math.min(1, v / 6); parts.scarf.rotation.x = cv * (0.9 + Math.sin(t * 13) * 0.15) + (1 - cv) * (0.1 + Math.sin(t * 1.7) * 0.08); parts.scarf.rotation.z = Math.sin(t * 2.3) * 0.12; }
  if (parts.halo) { parts.halo.rotation.z = t * 0.4; parts.halo.position.y = (parts.halo.userData.y0 ??= parts.halo.position.y) + Math.sin(t * 1.6) * 0.03; }
  if (parts.faceS) faceUpdate(parts, st, t); // expressions + auto-blink (hero_face.js)
  if (parts.hairPivots) hairSway(group, parts, st, t, dt, v); // hair secondary motion
  if (st.dead) {
    if (hero) { // knees buckle, slump, then topple onto the back with arms flung out and a small bounce (time based)
      if (parts.deadAt == null) parts.deadAt = t;
      deathPose(parts, body, st.deadE ?? Math.max(0, t - parts.deadAt));
      if (parts.weapon && parts.wRest && !parts.sup) parts.weapon.rotation.set(parts.wRest[0], parts.wRest[1], parts.wRest[2]);
      if (parts.pauL) pauFollow(parts);
      return;
    }
    body.rotation.z = Math.min(Math.PI / 2, body.rotation.z + 0.15); body.position.y = Math.max(-0.3, body.position.y - 0.02); return;
  }
  if (parts.deadAt != null) { parts.deadAt = null; parts.reviveAt = t; } // respawn: rise from a kneel
  body.rotation.z = 0;
  const breath = Math.sin(t * 2.2);
  if (!hero) { // monsters built from the humanoid rig: simple swing
    const sw = st.moving ? Math.sin(t * 10) : 0;
    if (parts.legL) { parts.legL.rotation.x = sw * 0.7; parts.legR.rotation.x = -sw * 0.7; if (parts.shinL) { parts.shinL.rotation.x = st.moving ? Math.max(0, -sw) * 0.6 : 0; parts.shinR.rotation.x = st.moving ? Math.max(0, sw) * 0.6 : 0; } }
    if (parts.armL) { parts.armL.rotation.x = -sw * 0.5; parts.armR.rotation.x = sw * 0.5; }
    parts.legs?.forEach((l, i) => { l.rotation.x = st.moving ? Math.sin(t * 12 + (i % 2) * Math.PI + (i > 3 ? 1 : 0)) * 0.6 : 0; });
    if (parts.wingL) { const f = Math.sin(t * (st.moving ? 14 : 6)) * 0.6; parts.wingL.rotation.z = f; parts.wingR.rotation.z = -f; }
    if (parts.float) body.position.y = 0.4 + Math.sin(t * 2.5) * 0.15;
    else body.position.y = st.moving ? Math.abs(Math.sin(t * 10)) * 0.07 : breath * 0.012;
  } else {
    parts.dtS = dt; heroLocomotion(parts, body, st, t, v, gw, run, cyc, breath, duty, crouch, bobA);
  }
  if (st.mounted && parts.legL) { // riding: straddle the saddle with bent knees, hands forward on the reins
    parts.legL.rotation.set(-1.05, 0, -0.45); parts.legR.rotation.set(-1.05, 0, 0.45);
    if (parts.shinL) { parts.shinL.rotation.x = 1.15; parts.shinR.rotation.x = 1.15; parts.footL.rotation.set(-0.15, 0, 0); parts.footR.rotation.set(-0.15, 0, 0); }
    const g = Math.sin(t * 10), bob = st.moving ? Math.pow(0.5 + 0.5 * g, 1.6) * 0.04 : Math.sin(t * 1.8) * 0.008; // posting trot in time with the mount's gait
    body.position.set(0, bob, st.moving ? 0.015 * g : 0); body.rotation.set(st.moving ? 0.12 + 0.04 * Math.sin(t * 10 + 1.2) : 0.03, st.moving ? 0 : Math.sin(t * 0.5) * 0.04, 0);
    if (parts.chest) parts.chest.rotation.set(st.moving ? -0.03 * Math.sin(t * 10 + 1.2) : 0, 0, st.moving ? 0.02 * Math.sin(t * 5) : 0);
    if (parts.foreL) {
      parts.armL.rotation.set(-0.75 + (st.moving ? Math.sin(t * 10) * 0.05 : 0), 0, 0.12); parts.armR.rotation.set(-0.75 + (st.moving ? Math.sin(t * 10 + 0.4) * 0.05 : 0), 0, -0.12);
      parts.foreL.rotation.x = -0.7; parts.foreR.rotation.x = -0.7;
    }
    if (hero) { parts.head.rotation.set(st.moving ? -0.12 : 0, st.moving ? 0 : Math.sin(t * 0.7) * 0.15, 0); }
  }
  if (hero && parts.sup && SUP_POSE[parts.wType]) supportPose(parts, body, st, t);
  if (st.atk > 0 && (!(parts.prevAtk > 0) || st.atk < parts.prevAtk)) parts.atkVar = (parts.atkVar || 0) + 1; parts.prevAtk = st.atk || 0;
  const pre = hero && parts.armR && st.atk > 0 && !parts.sup ? savePose(parts) : null; // locomotion / guard pose the attack blends out of and back into
  if (st.atk > 0) {
    const p = st.atk; // 0..1: wind-up -> strike -> follow-through
    const swing = Math.sin(p * Math.PI);
    if (hero && parts.sup) { if (parts.wType === 'crossbow') crossbowAttack(parts, body, st, p); }
    else if (hero && !st.bow && (!st.cast || parts.cls === 'fighter') && parts.armR) {
      const up = p < 0.35 ? ease(p / 0.35) : 0, down = p >= 0.35 ? ease(Math.min(1, (p - 0.35) / 0.25)) : 0, rec = p > 0.6 ? ease((p - 0.6) / 0.4) : 0;
      parts.armR.rotation.x = (-2.7 * up) + (p >= 0.35 ? -2.7 + 3.2 * down : 0) * (1 - rec);
      parts.armR.rotation.z = 0.1 + swing * 0.25;
      parts.foreR.rotation.x = -0.9 * up - (p >= 0.35 ? 0.9 * (1 - down) : 0) - 0.25;
      parts.armL.rotation.x = -0.6 * swing; parts.foreL.rotation.x = -0.9 * swing;
      parts.chest.rotation.y = (p < 0.35 ? up * 0.35 : 0.35 - down * 0.7 * (1 - rec));
      if (parts.twoHand) { // both hands on the grip: overhead wind-up, heavy downward chop
        parts.armR.rotation.x -= 0.2 * up; parts.armR.rotation.z = -0.38 * Math.max(up, swing); parts.armL.rotation.set(parts.armR.rotation.x, 0, 0.42 * Math.max(up, swing)); parts.foreL.rotation.x = parts.foreR.rotation.x;
        parts.chest.rotation.y *= 0.4; body.rotation.x += p >= 0.35 ? down * 0.12 * (1 - rec) : 0;
      }
      body.rotation.x += p >= 0.35 ? down * 0.12 * (1 - rec) : -0.05 * up;
      if (parts.atkVar % 2 === 1 && !st.cast) { // every other swing: horizontal sweep (wind up out to the right, cut across the body, follow through)
        const sw2 = (p < 0.35 ? up : 1) * (1 - rec), cut = down;
        parts.armR.rotation.set(-1.1 - 0.2 * sw2, 0, (1.2 - 1.8 * cut) * sw2); parts.foreR.rotation.x = -0.2 - 0.25 * up * (1 - cut);
        parts.chest.rotation.y = (0.35 * up - 0.85 * cut) * (1 - rec);
        if (parts.twoHand) { parts.armL.rotation.set(parts.armR.rotation.x, 0, parts.armR.rotation.z + 0.45); parts.foreL.rotation.x = parts.foreR.rotation.x; } else { parts.armL.rotation.x = -0.5 * swing; parts.armL.rotation.z = -0.3 * swing; }
      }
      const pw = st.cast ? 1.5 : 1; // fighter skills: bigger wind-up, torso spin and step-in
      body.position.y -= 0.05 * up * pw * (1 - down); body.position.z += 0.12 * pw * down * (1 - rec); // crouch into the wind-up, step into the blow
      parts.chest.rotation.y *= pw; body.rotation.y += (st.cast ? 0.35 : 0.12) * (up * (1 - down) - 0.8 * down * (1 - rec));
    } else {
      if (parts.armR) { parts.armR.rotation.x = -swing * 2.2; parts.armR.rotation.z = swing * 0.3; }
      if (st.bow && parts.wType === 'crossbow' && parts.hold?.aim) { const H = parts.hold.aim; parts.armR.rotation.set(H.aR[0], H.aR[1], H.aR[2]); parts.foreR.rotation.x = H.aR[3]; parts.armL.rotation.set(H.aL[0], H.aL[1], H.aL[2]); parts.foreL.rotation.x = H.aL[3]; if (hero) parts.chest.rotation.y = -0.2 * swing; } // crossbow: raised to the shoulder
      else if (st.bow && parts.armL) { parts.armL.rotation.x = -1.5; parts.armL.rotation.z = 0; parts.armR.rotation.x = -1.45 + swing * 0.2; parts.armR.rotation.z = 0.25; if (hero) { parts.foreL.rotation.x = 0; parts.foreR.rotation.x = -1.6 - swing * 0.4; parts.chest.rotation.y = -0.35; } }
      if (st.cast && parts.wType === 'wand' && hero) { parts.armR.rotation.set(-1.45 * swing, -0.15 * swing, 0.1); parts.foreR.rotation.x = -0.15 - 0.35 * Math.sin(Math.min(1, st.atk * 1.6) * Math.PI); parts.armL.rotation.x = 0.15 * swing; parts.chest.rotation.y = 0.25 * swing; } // wand: point / flick
      else if (st.cast && parts.armL) { parts.armL.rotation.x = -swing * 1.8; parts.armR.rotation.x = -swing * 2.0; if (hero) { parts.foreL.rotation.x = -0.4 * swing; parts.foreR.rotation.x = -0.3 * swing; parts.armL.rotation.z = -0.3 * swing; body.rotation.x -= 0.06 * swing; } }
    }
    if (!parts.humanoid && !hero && parts.head) parts.head.rotation.x = swing * 0.5;
    if (hero) parts.head.rotation.x = -0.08 * swing;
  } else if (parts.armR && !hero) parts.armR.rotation.z = 0;
  if (pre) { const p = st.atk, k = ease(Math.min(1, p * 6, (1 - p) * 4.5)); blendPose(parts, pre, k); }
  if (!st.atk && parts.head && !parts.humanoid && !hero) parts.head.rotation.x = 0;
  if (hero && parts.wRest && !(parts.sup && SUP_POSE[parts.wType])) { // blend weapon from its resting grip to the swing grip
    const w = parts.weapon, r = parts.hold && !st.mounted ? parts.hold.w : parts.wRest, a = parts.wAtk, wt = st.atk > 0 && parts.wType !== 'staff' && parts.wType !== 'wand' ? ease(Math.min(1, st.atk * 6, (1 - st.atk) * 4.5)) : 0;
    if (parts.hold && !st.mounted && parts.wType === 'crossbow') { _sq1.setFromEuler(_se1.set(r[0], r[1], r[2])); _sq2.setFromEuler(_se1.set(a[0], a[1], a[2])); w.quaternion.slerpQuaternions(_sq1, _sq2, wt); }
    else w.rotation.set(r[0] + (a[0] - r[0]) * wt, r[1] + (a[1] - r[1]) * wt, r[2] + (a[2] - r[2]) * wt);
    // one-handers / staffs keep their carry angle while the arm pumps (no blade or staff sweeping up across the face)
    if (!parts.twoHand && !st.mounted) w.rotation.x += (-0.25 - parts.armR.rotation.x - parts.foreR.rotation.x) * 0.8 * (1 - wt);
    if (parts.wType === 'wand' && st.cast && st.atk > 0) { const k = Math.sin(st.atk * Math.PI); w.rotation.x += (3.1 - w.rotation.x) * k; } // wand points along the casting arm
  }
  if (hero && !st.mounted) heroExtras(parts, body, st, t, dt);
  const h = st.hit > 0 ? Math.min(1, st.hit) : 0;
  if (h > 0) { // hit-react: quick flinch backward, head snaps, arms jerk out
    const f = Math.sin(h * Math.PI * 0.5) * (0.85 + 0.15 * Math.sin(t * 40));
    if (hero) { // flinch away from the attacker (st.hitDir: attacker angle relative to facing, 0 = in front)
      const hd = st.hitDir ?? 0, fb = Math.cos(hd), lr = Math.sin(hd);
      body.rotation.x -= 0.24 * f * fb; body.rotation.z += 0.2 * f * lr; body.position.z = -0.07 * f * fb; body.position.x -= 0.06 * f * lr; body.position.y -= 0.04 * f;
      parts.chest.rotation.y -= 0.3 * f * lr; parts.chest.rotation.x -= 0.1 * f * fb;
      parts.head.rotation.x -= 0.3 * f * fb; parts.head.rotation.z += 0.25 * f * lr;
      if (!parts.twoHand && !parts.sup) { parts.armL.rotation.z -= 0.35 * f; parts.armR.rotation.z += 0.35 * f; parts.armL.rotation.x -= 0.25 * f; }
      else { parts.armL.rotation.x -= 0.15 * f; parts.armR.rotation.x -= 0.15 * f; } // weapon hands stay on the grip
    } else { body.rotation.x = -0.15 * f; body.position.z = -0.08 * f; body.scale.y = (body.userData.sy ??= body.scale.y) * (1 - 0.08 * f); }
    parts.flinch = true;
  } else if (parts.flinch) { parts.flinch = false; body.position.z = 0; if (!hero) body.rotation.x = 0; if (body.userData.sy) body.scale.y = body.userData.sy; }
  if (hero && parts.sup && parts.weapon && SUP_POSE[parts.wType]) supportWeapon(parts, st, t);
  if (parts.pauL) pauFollow(parts);
}

// ---------- MOUNTS ----------
// buildMount(kind, tier): 'emberhorse' | 'fluffbird' | 'frostwolf', tier 0..2 adds barding, armour and glow.
// Faces +z like humanoids. parts.seat is placed so a rider root added to it at (0,0,0) sits with its hips on the saddle.
function furTex(base, accent) {
  return paint(`fur${base}${accent}`, 128, 128, (x, w, h) => {
    x.fillStyle = css(base); x.fillRect(0, 0, w, h); void accent;
    const r = rng(base % 991 + 3);
    for (let i = 0; i < 180; i++) { const px = r() * w, py = r() * h; x.strokeStyle = r() < 0.5 ? rgba(base, 0.35, 0.7) : rgba(base, 0.35, 1.3); x.lineWidth = 1.5; x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + 2, py + 4, px + (r() - 0.5) * 4, py + 9); x.stroke(); }
  }, (t) => { t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); });
}
const MOUNT_DEF = {
  emberhorse: { fur: 0x6a2e1e, back: 0x3a1a12, accent: 0xff7a2a, blanket: 0xb8202a, trim: 0xf2c040 },
  fluffbird: { fur: 0xffe27a, back: 0xffb84a, accent: 0xff5a8a, blanket: 0x3a8ad8, trim: 0xf2c040 },
  frostwolf: { fur: 0xe6eef8, back: 0x8aa0c0, accent: 0x6ad8ff, blanket: 0x2a3a6a, trim: 0xbfe8ff },
  // Lv60 expansion mounts: recoloured bodies of the three base mounts
  stormstrider: { base: 'frostwolf', fur: 0x3a5a78, back: 0x1e2e44, accent: 0x7ae8ff, blanket: 0x1a6a8a, trim: 0xd8f4ff },
  sunmane: { base: 'emberhorse', fur: 0xf4ead0, back: 0xd8b46a, accent: 0xffd84a, blanket: 0xe8a020, trim: 0xfff2b0 },
  ashwing: { base: 'fluffbird', fur: 0x3a2a3e, back: 0x1a1020, accent: 0xff5a2a, blanket: 0x6a1a2a, trim: 0xffb04a },
  tidecharger: { base: 'emberhorse', fur: 0x2a6a78, back: 0x143a48, accent: 0x7affe8, blanket: 0xd8b04a, trim: 0xfff2b0 }, // Sunken Colosseum raid mount (1% from the weekly chest)
};
export function buildMount(kind = 'emberhorse', tier = 0) {
  const D = MOUNT_DEF[kind] || MOUNT_DEF.emberhorse; kind = MOUNT_DEF[kind] ? (D.base || kind) : 'emberhorse'; tier = Math.max(0, Math.min(2, tier | 0));
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const K = new Kit(), parts = { legs: [], lower: [], phase: [] };
  const A = (par, m, geo, p, r, s, no) => K.add(par, m, geo, p, r, s, no);
  const fur = tmat(furTex(D.fur, D.back)), furL = mat(lighten(D.fur, 0.25)), dark = mat(darken(D.fur, 0.45));
  const gold = mat(D.trim, { metal: true, rough: 0.28 });
  const glowC = D.accent, glow = mat(darken(glowC, 0.8), { emissive: darken(glowC, 0.75), ei: 0.9 }), glow2 = mat(mix(glowC, 0xffd040, 0.6), { emissive: mix(glowC, 0xffc020, 0.6), ei: 0.8 });
  const plate = tmat(plateTex(mix(D.blanket, 0xc0c8d0, 0.35), D.trim, tier + 1), { metal: true });
  const blanket = tmat(clothTex(D.blanket, D.trim, 0.22, true, tier + 1), { side: THREE.DoubleSide });
  const leather = tmat(leatherTex(0x5a3420, 1));
  const eyeW = mat(0xffffff), eyeD = mat(0x1a1020), eyeHi = mat(0xffffff, { emissive: 0xffffff, ei: 1 });
  const eyes = (H, x, y, z, r, iris) => { for (const s of [-1, 1]) { A(H, eyeW, C.sph(r, 12, 10), [s * x, y, z], [0, s * 0.5, 0], [0.75, 1, 0.45], true); A(H, iris, C.sph(r * 0.72, 10, 8), [s * (x + 0.012), y - r * 0.1, z + r * 0.3], [0, s * 0.5, 0], [0.7, 0.95, 0.4], true); A(H, eyeHi, C.sph(r * 0.22, 6, 5), [s * (x + 0.02) - s * r * 0.15, y + r * 0.35, z + r * 0.42], [0, 0, 0], 1, true); } };
  const quadLeg = (x, y, z, up, lo, foot, front, phase) => {
    const L = pivot(x, y, z), Lo = pivot(0, -up, 0); L.add(Lo); body.add(L);
    A(L, fur, C.cap(0.11, up * 0.7, 10), [0, -up * 0.45, 0], [0, 0, 0], [1, 1, 1.1]);
    A(Lo, fur, C.cap(0.075, lo * 0.7, 8), [0, -lo * 0.45, 0]);
    foot(Lo, lo);
    parts.legs.push(L); parts.lower.push(Lo); parts.phase.push(phase); return L;
  };
  let saddleY, seatZ = -0.05, height;
  if (kind === 'emberhorse') {
    const by = 1.28;
    A(body, fur, C.cap(0.42, 1.0, 14), [0, by, 0], [Math.PI / 2, 0, 0], [0.85, 1, 1]);
    A(body, fur, C.sph(0.43, 16, 12), [0, by + 0.04, 0.55], [0, 0, 0], [0.88, 1, 1]);
    A(body, fur, C.sph(0.44, 16, 12), [0, by + 0.02, -0.52], [0, 0, 0], [0.92, 0.98, 1]);
    A(body, fur, strandGeo([[0, by + 0.05, 0.62], [0, by + 0.45, 0.88], [0, by + 0.78, 1.06]], 0.24, 0.17, 0.85, 10, 6));
    const H = pivot(0, by + 0.8, 1.1); body.add(H); parts.head = H;
    A(H, fur, C.sph(0.21, 16, 12), [0, 0, 0], [0, 0, 0], [0.9, 1, 1.05]);
    A(H, fur, C.cap(0.135, 0.22, 10), [0, -0.1, 0.2], [1.95, 0, 0], [0.95, 1, 0.9]);
    A(H, dark, C.sph(0.03, 6, 5), [0.06, -0.14, 0.36]); A(H, dark, C.sph(0.03, 6, 5), [-0.06, -0.14, 0.36]);
    for (const s of [-1, 1]) A(H, fur, C.cone(0.06, 0.18, 6), [s * 0.1, 0.2, -0.04], [-0.2, 0, -s * 0.25]);
    eyes(H, 0.14, 0.04, 0.12, 0.06, mat(0x8a2a10));
    // ember mane along the neck + forelock, ember tail
    const mane = [glow, glow2];
    for (let i = 0; i < 7; i++) { const f = i / 6; A(body, mane[i % 2], strandGeo([[0, by + 0.3 + f * 0.5, 0.72 + f * 0.32], [0, by + 0.55 + f * 0.5, 0.6 + f * 0.3], [(i % 2 - 0.5) * 0.1, by + 0.55 + f * 0.42, 0.36 + f * 0.3], [(i % 2 - 0.5) * 0.16, by + 0.4 + f * 0.36, 0.2 + f * 0.3]], 0.09, 0.012, 0.45, 6, 8), [0, 0, 0], [0, 0, 0], 1, 'thin'); }
    A(H, glow2, strandGeo([[0, 0.18, 0.02], [0, 0.22, 0.12], [0, 0.1, 0.2]], 0.05, 0.01, 0.5, 5, 5), [0, 0, 0], [0, 0, 0], 1, 'thin');
    const T = pivot(0, by + 0.15, -0.92); body.add(T); parts.tail = T;
    for (let i = 0; i < 4; i++) A(T, mane[i % 2], strandGeo([[0, 0, 0], [(i - 1.5) * 0.04, 0.1, -0.2], [(i - 1.5) * 0.07, -0.25, -0.38], [(i - 1.5) * 0.08, -0.65, -0.42]], 0.08, 0.02, 0.7, 6, 8), [0, 0, 0], [0, 0, 0], 1, 'thin');
    const hoof = (Lo, lo) => { A(Lo, dark, C.cyl(0.085, 0.105, 0.11, 10), [0, -lo - 0.03, 0.01]); A(Lo, tier >= 1 ? glow : furL, C.sph(0.1, 10, 8), [0, -lo + 0.06, 0], [0, 0, 0], [1, 0.7, 1]); };
    [[0.22, 0.6, 0], [-0.22, 0.6, 0.35], [0.22, -0.58, Math.PI], [-0.22, -0.58, Math.PI + 0.35]].forEach(([x, z, ph]) => quadLeg(x, by - 0.2, z, 0.48, 0.52, hoof, z > 0, ph));
    saddleY = by + 0.44; height = 2.4;
    // tack: blanket, saddle, reins
    A(body, blanket, C.sph(0.45, 18, 8, 0, Math.PI * 2, 0, Math.PI * (tier >= 1 ? 0.42 : 0.32)), [0, by - 0.02, -0.05], [0, 0, 0], [0.95, 1, 1.35]);
    if (tier >= 1) { A(body, mat(D.blanket), C.tor(0.13, 0.03, 6, 16), [0, by + 0.12, 0.84], [0.5, 0, 0], [1.4, 1, 1]); A(H, gold, C.tor(0.15, 0.012, 4, 16), [0, -0.06, 0.18], [1.95, 0, 0]); for (const s of [-1, 1]) A(body, leather, strandGeo([[s * 0.13, by + 0.72, 1.3], [s * 0.18, by + 0.55, 0.9], [s * 0.14, saddleY + 0.08, 0.3]], 0.012, 0.012, 1, 4, 6)); }
    if (tier >= 2) { // armour: chamfron, crinet, peytral, ember sparks
      A(H, plate, C.rbox(0.18, 0.3, 0.12, 0.04), [0, 0.0, 0.24], [1.95 - Math.PI / 2 - 0.1, 0, 0]); A(H, glow, C.cone(0.03, 0.2, 6), [0, 0.2, 0.12], [-0.4, 0, 0]);
      for (let i = 0; i < 3; i++) A(body, plate, C.sph(0.2 - i * 0.02, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, by + 0.5 + i * 0.16, 0.8 + i * 0.1], [-0.9, 0, 0], [0.9, 0.6, 1]);
      A(body, plate, C.sph(0.46, 16, 8, -Math.PI * 0.3 + Math.PI / 2, Math.PI * 0.6, Math.PI * 0.35, Math.PI * 0.35), [0, by + 0.04, 0.56]);
      A(body, gold, C.tor(0.06, 0.016, 5, 14), [0, by + 0.0, 1.0]); A(body, glow2, C.sph(0.045, 8, 6), [0, by, 1.02]);
    }
  } else if (kind === 'fluffbird') {
    const by = 1.3;
    A(body, fur, C.sph(0.62, 20, 16), [0, by, 0], [0, 0, 0], [0.95, 0.88, 1.05]);
    for (let i = 0; i < 9; i++) { const a = (i - 4) * 0.32; A(body, furL, strandGeo([[Math.sin(a) * 0.45, by + 0.05, Math.cos(a) * 0.45], [Math.sin(a) * 0.62, by - 0.12, Math.cos(a) * 0.6], [Math.sin(a) * 0.6, by - 0.3, Math.cos(a) * 0.55]], 0.11, 0.02, 0.6, 6, 6), [0, 0, 0], [0, 0, 0], 1, 'thin'); }
    A(body, fur, strandGeo([[0, by + 0.25, 0.32], [0, by + 0.55, 0.42], [0, by + 0.78, 0.44]], 0.22, 0.2, 1, 10, 6));
    const H = pivot(0, by + 0.92, 0.46); body.add(H); parts.head = H;
    A(H, fur, C.sph(0.3, 18, 14));
    A(H, mat(0xff9a2a), C.cone(0.09, 0.24, 10), [0, -0.06, 0.32], [Math.PI / 2 + 0.15, 0, 0], [1, 1, 0.75]);
    A(H, mat(0xe0702a), C.cone(0.07, 0.16, 10), [0, -0.11, 0.28], [Math.PI / 2 + 0.4, 0, 0], [1, 1, 0.6]);
    eyes(H, 0.15, 0.06, 0.2, 0.085, mat(0x2a4ad8));
    const blush = mat(0xff8aa0, { opacity: 0.6 }); for (const s of [-1, 1]) A(H, blush, C.sph(0.05, 8, 6), [s * 0.2, -0.06, 0.2], [0, s * 0.6, 0], [1, 0.5, 0.3], true);
    const crestM = tier >= 2 ? glow : mat(D.accent);
    for (let i = 0; i < 3; i++) A(H, crestM, strandGeo([[0, 0.24, 0.05 - i * 0.07], [0, 0.42 - i * 0.04, 0.0 - i * 0.12], [0, 0.4 - i * 0.08, -0.16 - i * 0.12]], 0.05, 0.01, 0.5, 5, 6), [0, 0, 0], [0, 0, 0], 1, 'thin');
    for (const s of [-1, 1]) { const Wg = pivot(s * 0.55, by + 0.1, -0.05); body.add(Wg); parts[s < 0 ? 'wingL' : 'wingR'] = Wg; A(Wg, fur, C.sph(0.33, 14, 10), [s * 0.04, -0.05, -0.05], [0.3, 0, -s * 0.2], [0.28, 0.65, 1]); A(Wg, furL, strandGeo([[0, 0, 0], [s * 0.04, -0.2, -0.2], [s * 0.05, -0.35, -0.35]], 0.08, 0.02, 0.4, 5, 5), [s * 0.04, -0.05, -0.05]); }
    const T = pivot(0, by + 0.2, -0.6); body.add(T); parts.tail = T;
    for (let i = 0; i < 5; i++) A(T, i % 2 ? mat(D.accent) : furL, strandGeo([[0, 0, 0], [(i - 2) * 0.08, 0.18, -0.15], [(i - 2) * 0.16, 0.42, -0.28]], 0.08, 0.02, 0.4, 6, 6), [0, 0, 0], [0, 0, 0], 1, 'thin');
    const shank = mat(0xff9a2a);
    for (const [s, ph] of [[-1, 0], [1, Math.PI]]) {
      const L = pivot(s * 0.24, by - 0.38, 0.0), Lo = pivot(0, -0.2, 0); L.add(Lo); body.add(L);
      A(L, fur, C.sph(0.17, 12, 10), [0, -0.04, 0], [0, 0, 0], [1, 1.2, 1]);
      A(Lo, shank, C.cyl(0.04, 0.045, 0.66, 8), [0, -0.33, 0]);
      for (let k = -1; k <= 1; k++) A(Lo, shank, C.cone(0.035, 0.2, 6), [k * 0.06, -0.68, 0.08], [Math.PI / 2, k * 0.4, 0]);
      A(Lo, shank, C.cone(0.03, 0.12, 6), [0, -0.68, -0.07], [-Math.PI / 2, 0, 0]);
      parts.legs.push(L); parts.lower.push(Lo); parts.phase.push(ph);
    }
    parts.biped = true; saddleY = by + 0.55; seatZ = -0.08; height = 2.6;
    A(body, blanket, C.sph(0.6, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.26), [0, by - 0.02, -0.06], [0, 0, 0], [0.98, 0.9, 1.1]);
    if (tier >= 1) { A(body, mat(D.accent), C.tor(0.21, 0.035, 6, 18), [0, by + 0.62, 0.42], [Math.PI / 2 - 0.3, 0, 0]); A(body, mat(D.accent), C.cone(0.07, 0.14, 4), [0.12, by + 0.62, 0.62], [Math.PI / 2, 0, 0.5], [1, 1, 0.4]); A(body, mat(D.accent), C.cone(0.07, 0.14, 4), [-0.12, by + 0.62, 0.62], [Math.PI / 2, 0, -0.5], [1, 1, 0.4]); A(body, leather, C.rbox(0.18, 0.2, 0.12, 0.04), [0.5, by - 0.05, -0.25], [0, 0.3, -0.2]); }
    if (tier >= 2) { A(H, gold, C.sph(0.31, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.32), [0, 0.02, -0.02], [-0.2, 0, 0]); A(H, glow2, C.oct(0.05), [0, 0.2, 0.25], [0, 0, 0], [1, 1.3, 0.6]); A(body, plate, C.sph(0.64, 16, 8, Math.PI / 2 - 0.7, 1.4, Math.PI * 0.4, Math.PI * 0.3), [0, by, 0.02], [0, 0, 0], [0.95, 0.88, 1.05]); }
  } else { // frostwolf
    const by = 1.12;
    A(body, fur, C.cap(0.38, 0.9, 14), [0, by, 0], [Math.PI / 2, 0, 0], [0.85, 1, 1]);
    A(body, fur, C.sph(0.42, 16, 12), [0, by + 0.06, 0.5], [0, 0, 0], [0.9, 1, 1]);
    for (let i = 0; i < 8; i++) { const a = (i - 3.5) * 0.4; A(body, furL, strandGeo([[Math.sin(a) * 0.3, by + 0.25, 0.62 + Math.cos(a) * 0.1], [Math.sin(a) * 0.42, by + 0.0, 0.75], [Math.sin(a) * 0.36, by - 0.28, 0.72]], 0.12, 0.02, 0.6, 6, 6), [0, 0, 0], [0, 0, 0], 1, 'thin'); }
    A(body, fur, strandGeo([[0, by + 0.1, 0.6], [0, by + 0.35, 0.85], [0, by + 0.48, 1.0]], 0.24, 0.2, 0.9, 10, 6));
    const H = pivot(0, by + 0.5, 1.05); body.add(H); parts.head = H;
    A(H, fur, C.sph(0.25, 16, 12), [0, 0, 0], [0, 0, 0], [1, 0.95, 1]);
    A(H, fur, C.cap(0.11, 0.18, 10), [0, -0.07, 0.25], [Math.PI / 2 + 0.1, 0, 0], [1, 0.85, 1]);
    A(H, dark, C.sph(0.045, 8, 6), [0, -0.05, 0.4]);
    for (const s of [-1, 1]) { A(H, fur, C.cone(0.09, 0.24, 6), [s * 0.13, 0.22, -0.03], [-0.15, 0, -s * 0.2], [1, 1, 0.6]); A(H, mat(0xffc0d0), C.cone(0.05, 0.14, 6), [s * 0.13, 0.21, -0.0], [-0.15, 0, -s * 0.2], [1, 1, 0.3], true); A(H, furL, strandGeo([[s * 0.2, -0.02, 0.0], [s * 0.3, -0.1, -0.05], [s * 0.32, -0.18, -0.12]], 0.06, 0.01, 0.5, 5, 5), [0, 0, 0], [0, 0, 0], 1, 'thin'); }
    const eyeC = tier >= 2 ? glow : mat(0x3ab8e8);
    eyes(H, 0.12, 0.05, 0.17, 0.055, eyeC);
    const T = pivot(0, by + 0.15, -0.82); body.add(T); parts.tail = T;
    A(T, fur, strandGeo([[0, 0, 0], [0, 0.18, -0.22], [0, 0.22, -0.5], [0, 0.08, -0.72]], 0.12, 0.05, 1, 8, 8));
    A(T, furL, strandGeo([[0, 0.1, -0.5], [0, 0.12, -0.68], [0, 0.02, -0.8]], 0.08, 0.02, 1, 6, 5));
    const paw = (Lo, lo) => { A(Lo, furL, C.sph(0.1, 10, 8), [0, -lo - 0.02, 0.04], [0, 0, 0], [1, 0.6, 1.25]); };
    [[0.21, 0.55, 0], [-0.21, 0.55, 0.4], [0.21, -0.55, Math.PI], [-0.21, -0.55, Math.PI + 0.4]].forEach(([x, z, ph]) => quadLeg(x, by - 0.15, z, 0.42, 0.5, paw, z > 0, ph));
    saddleY = by + 0.4; height = 2.0;
    A(body, blanket, C.sph(0.41, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.32), [0, by - 0.02, -0.05], [0, 0, 0], [0.92, 1, 1.35]);
    if (tier >= 1) { A(body, leather, C.tor(0.3, 0.04, 6, 20), [0, by + 0.33, 0.85], [Math.PI / 2 - 0.6, 0, 0]); for (let i = 0; i < 6; i++) { const a = (i - 2.5) * 0.45; A(body, gold, C.cone(0.025, 0.08, 5), [Math.sin(a) * 0.32, by + 0.38 + Math.cos(a) * 0.05, 0.86 + Math.cos(a) * 0.14], [Math.PI / 2 - 0.6, 0, -a]); } for (const s of [-1, 1]) A(body, plate, C.sph(0.2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [s * 0.28, by + 0.22, 0.5], [0, 0, -s * 0.6], [1, 0.6, 1.1]); }
    if (tier >= 2) { A(H, plate, C.sph(0.26, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.35), [0, 0.03, -0.02], [-0.3, 0, 0]); A(H, plate, C.rbox(0.12, 0.06, 0.2, 0.02), [0, 0.04, 0.24], [0.15, 0, 0]); for (let i = 0; i < 5; i++) A(body, glow2, C.cone(0.05, 0.22 - Math.abs(i - 2) * 0.03, 5), [0, by + 0.42, 0.62 - i * 0.18 - (i > 1 ? 0.5 : 0)], [-0.3, 0, 0]); for (const s of [-1, 1]) A(body, glow, C.oct(0.06), [s * 0.36, by + 0.3, 0.5], [0, 0, s * 0.5], [1, 1.6, 1]); }
  }
  // saddle (shared): seat, cantle, pommel, stirrups
  A(body, leather, C.rbox(0.44, 0.08, 0.5, 0.04), [0, saddleY - 0.02, seatZ]);
  A(body, leather, C.rbox(0.42, 0.14, 0.08, 0.04), [0, saddleY + 0.04, seatZ - 0.26]);
  A(body, gold, C.cyl(0.04, 0.05, 0.12, 8), [0, saddleY + 0.05, seatZ + 0.26]);
  for (const s of [-1, 1]) { A(body, leather, C.box(0.03, 0.42, 0.05), [s * 0.36, saddleY - 0.25, seatZ + 0.08], [0, 0, s * 0.18]); A(body, gold, C.tor(0.05, 0.012, 4, 10), [s * 0.4, saddleY - 0.48, seatZ + 0.1], [Math.PI / 2, 0, 0], 1, true); }
  if (tier >= 1) A(body, gold, C.tor(0.24, 0.014, 4, 22), [0, saddleY - 0.02, seatZ], [Math.PI / 2, 0, 0], [0.95, 1.1, 1]);
  const seat = pivot(0, saddleY - 0.8, seatZ); body.add(seat); parts.seat = seat;
  if (tier >= 2) { // drifting embers / frost motes / sparkles
    const n = 14, geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: glowC, map: kind === 'frostwolf' || kind === 'fluffbird' ? sparkleSprite() : glowSprite(), size: 0.22, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    pts.frustumCulled = false; body.add(pts); parts.fx = pts; pts.userData.by = saddleY - 0.4;
  }
  const sk = K.bakeSkinned(body, true); const detail = sk.hull ? [sk.hull] : []; parts.skinned = sk;
  root.userData = { parts, kind: 'mount', mountKind: kind, tier, height, body, lod: { detail } };
  return root;
}
// st = {t, moving, speed01}. Quadrupeds gallop (rotary 4-beat), birds run with high knees and flapping wings.
export function animateMount(root, st) {
  const { parts, body } = root.userData, t = st.t, mv = st.moving, sp = st.speed01 ?? (mv ? 1 : 0);
  const f = parts.biped ? 9 + sp * 4 : 8 + sp * 4, L = parts.legs, Lo = parts.lower;
  for (let i = 0; i < L.length; i++) {
    const ph = t * f + parts.phase[i];
    if (parts.biped) { L[i].rotation.x = mv ? Math.sin(ph) * 0.85 : 0; Lo[i].rotation.x = mv ? Math.max(0, Math.cos(ph)) * 1.1 : 0; }
    else { const front = i < 2; L[i].rotation.x = mv ? Math.sin(ph) * (0.35 + sp * 0.35) : 0; Lo[i].rotation.x = mv ? Math.max(0, Math.cos(ph)) * (front ? 1.1 : 0.7) * (0.6 + sp * 0.4) : 0; }
  }
  const stride = Math.sin(t * f * (parts.biped ? 2 : 1));
  body.position.y = mv ? Math.abs(stride) * (parts.biped ? 0.09 : 0.08) : Math.sin(t * 1.8) * 0.012;
  body.rotation.x = mv ? (parts.biped ? 0.05 + stride * 0.03 : Math.sin(t * f) * 0.05) : 0;
  body.rotation.z = parts.biped && mv ? Math.sin(t * f) * 0.04 : 0;
  if (parts.head) { parts.head.rotation.x = mv ? Math.sin(t * f + 1) * 0.12 : Math.sin(t * 0.9) * 0.05; parts.head.rotation.y = mv ? 0 : Math.sin(t * 0.5) * 0.15; parts.head.rotation.z = mv ? 0 : Math.sin(t * 0.7 + 1) * 0.04; }
  if (parts.tail) { parts.tail.rotation.x = mv ? 0.4 + Math.sin(t * f) * 0.12 : Math.sin(t * 1.3) * 0.06; parts.tail.rotation.y = Math.sin(t * (mv ? f * 0.5 : 1.7)) * (mv ? 0.15 : 0.25); }
  if (parts.wingL) { const w = mv ? Math.sin(t * f * 2) * 0.35 + 0.2 : Math.sin(t * 1.5) * 0.04; parts.wingL.rotation.z = -w; parts.wingR.rotation.z = w; }
  if (parts.fx) { const a = parts.fx.geometry.attributes.position, by = parts.fx.userData.by; for (let i = 0; i < a.count; i++) { const k = (t * 0.45 + i / a.count) % 1, ang = i * 2.39 + t * 0.8; a.setXYZ(i, Math.cos(ang) * (0.45 + 0.1 * Math.sin(i)), by + k * 1.1, Math.sin(ang) * 0.75 - (mv ? k * 0.6 : 0)); } a.needsUpdate = true; parts.fx.material.opacity = 0.7 + Math.sin(t * 5) * 0.25; }
}

// ---------- NAMEPLATE ----------
export function nameplate(text, color = '#fff', sub) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const x = c.getContext('2d');
  x.font = 'bold 52px system-ui, sans-serif'; x.textAlign = 'center'; x.lineJoin = 'round';
  x.lineWidth = 10; x.strokeStyle = 'rgba(0,0,0,.85)';
  x.strokeText(text, 256, sub ? 56 : 80); x.fillStyle = color; x.fillText(text, 256, sub ? 56 : 80);
  if (sub) { x.font = '600 36px system-ui, sans-serif'; x.lineWidth = 8; x.strokeText(sub, 256, 108); x.fillStyle = '#e8d9a8'; x.fillText(sub, 256, 108); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.generateMipmaps = true;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(4.2, 1.05, 1); s.renderOrder = 10;
  return s;
}

export function marker(color = 0xffd54f) { // quest "!" marker
  const g = new THREE.Group();
  const m = mat(color, { emissive: color, ei: 0.9 });
  g.add(mesh(G.box(0.16, 0.5, 0.16), m, 0, 0.35, 0));
  g.add(mesh(G.box(0.16, 0.16, 0.16), m, 0, 0, 0));
  return g;
}

// shared helpers for other model files (monsters.js, world.js)
export { G, mesh, put, pivot, darken, lighten, lathe, toonRamp, tmat, paint, css, clothTex, plateTex, leatherTex, crestTex };
