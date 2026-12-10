// Procedural 3D models built from primitives. No external art files.
// Characters are assembled from many small pieces that get merged per (body part, material) so that a fully
// geared hero stays at a few dozen draw calls. All canvas textures and source geometries are cached by key.
import * as THREE from 'three';
import { SETS } from './data.js';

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
    matCache.set(key, m);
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
  const hull = (geo, parent, thin) => { const h = new THREE.Mesh(geo, thin ? outlineThin : outlineMat); h.userData.noOutline = true; h.castShadow = false; h.raycast = () => {}; parent.add(h); if (out) out.push(h); return h; };
  list.forEach((o) => {
    o.updateMatrix();
    if (o.parent && o.matrix.equals(_id) && !o.isSkinnedMesh) { const k = o.parent.uuid + !!o.userData.thinOutline; let g = groups.get(k); if (!g) groups.set(k, g = { parent: o.parent, thin: !!o.userData.thinOutline, list: [] }); g.list.push(o.geometry); }
    else hull(o.geometry, o, o.userData.thinOutline);
  });
  for (const { parent, thin, list: geos } of groups.values()) {
    if (geos.length === 1) { hull(geos[0], parent, thin); continue; }
    let nv = 0, ni = 0; for (const g of geos) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let vo = 0, io = 0;
    for (const g of geos) {
      const P = g.attributes.position, N = g.attributes.normal, n = P.count;
      for (let i = 0; i < n; i++) { pos[(vo + i) * 3] = P.getX(i); pos[(vo + i) * 3 + 1] = P.getY(i); pos[(vo + i) * 3 + 2] = P.getZ(i); nor[(vo + i) * 3] = N.getX(i); nor[(vo + i) * 3 + 1] = N.getY(i); nor[(vo + i) * 3 + 2] = N.getZ(i); }
      if (g.index) { const I = g.index.array; for (let i = 0; i < I.length; i++) idx[io++] = I[i] + vo; } else for (let i = 0; i < n; i++) idx[io++] = vo + i;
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
  g.computeVertexNormals(); rbCache.set(k, g); return g;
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
const cached = (key, fn) => { let g = gc.get(key); if (!g) { g = fn(); gc.set(key, g); } return g; };
const C = {
  box: (w, h, d) => cached(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)),
  rbox: (w, h, d, r = 0.04) => roundedBox(w, h, d, r),
  cyl: (rt, rb, h, s = 14, open = false) => cached(`c${rt},${rb},${h},${s},${open}`, () => new THREE.CylinderGeometry(rt, rb, h, s, 1, open)),
  sph: (r, w = 16, h = 12, ps = 0, pl = Math.PI * 2, ts = 0, tl = Math.PI) => cached(`s${r},${w},${h},${ps},${pl},${ts},${tl}`, () => new THREE.SphereGeometry(r, w, h, ps, pl, ts, tl)),
  cone: (r, h, s = 12) => cached(`k${r},${h},${s}`, () => new THREE.ConeGeometry(r, h, s)),
  ico: (r, d = 0) => cached(`i${r},${d}`, () => new THREE.IcosahedronGeometry(r, d)),
  oct: (r) => cached(`o${r}`, () => new THREE.OctahedronGeometry(r, 0)),
  cap: (r, l, s = 10) => cached(`p${r},${l},${s}`, () => new THREE.CapsuleGeometry(r, l, 3, s)),
  tor: (r, t, rs = 6, ts = 18, arc = Math.PI * 2) => cached(`t${r},${t},${rs},${ts},${arc}`, () => new THREE.TorusGeometry(r, t, rs, ts, arc)),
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
function strandGeo(pts, r0, r1, flat = 0.6, radial = 7, segs = 8, twist = 0) {
  return cached(`S${pts.join(';')}|${r0}|${r1}|${flat}|${radial}|${segs}|${twist}`, () => {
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
        uvs.push(j / radial, 1 - t * 0.8);
      }
    }
    for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) { const a = i * (radial + 1) + j, b = a + radial + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
    return g;
  });
}
function shapeGeo(key, build, depth = 0.03, bevel = 0.012, curveSeg = 10) { // extruded 2D shape with planar uvs
  return cached('X' + key + depth + bevel, () => {
    const sh = new THREE.Shape(); build(sh);
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: curveSeg });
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
    if (!no) { if (!geo.boundingSphere) geo.computeBoundingSphere(); if (geo.boundingSphere.radius * Math.max(_o.scale.x, _o.scale.y, _o.scale.z) < 0.055) no = 'small'; }
    const key = parent.uuid + m.uuid + no;
    let bk = this.b.get(key); if (!bk) this.b.set(key, bk = { parent, m, no, list: [] });
    bk.list.push([geo, _o.matrix.clone()]);
  }
  bake() {
    for (const { parent, m, no, list } of this.b.values()) {
      let nv = 0, ni = 0;
      for (const [g] of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let vo = 0, io = 0;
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
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
      const me = new THREE.Mesh(g, m); me.castShadow = !no || no === 'thin'; me.receiveShadow = true; if (no === true || no === 'small') me.userData.noOutline = true; if (no === 'thin') me.userData.thinOutline = true; if (no === 'small') this.detail.push(me);
      parent.add(me);
    }
    this.b.clear();
  }
}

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
    x.strokeStyle = css(base, 1.6); x.setLineDash([6, 5]); x.lineWidth = 2;
    for (const y of [16, h - 16]) { x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke(); }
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
// Hair: dark roots, glossy "angel ring" highlight band, fine strand lines
function hairTex(base) {
  return paint(`hair${base}`, 64, 128, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(base, 1.08)); g.addColorStop(0.55, css(base, 0.98)); g.addColorStop(1, css(base, 0.66)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const r = rng(base % 997 + 1);
    for (let i = 0; i < 24; i++) { x.strokeStyle = r() < 0.5 ? rgba(base, 0.18, 0.6) : rgba(base, 0.18, 1.4); x.lineWidth = 1; const sx = r() * w; x.beginPath(); x.moveTo(sx, 0); x.lineTo(sx, h); x.stroke(); }
    const b = x.createLinearGradient(0, h * 0.2, 0, h * 0.44); b.addColorStop(0, 'rgba(255,255,255,0)'); b.addColorStop(0.45, 'rgba(255,255,255,0.42)'); b.addColorStop(0.6, 'rgba(255,255,255,0.3)'); b.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = b; x.fillRect(0, h * 0.2, w, h * 0.24);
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
// Anime face decal: big glossy eyes, brows, mouth, blush. Atlas rows (top->bottom): open, closed (blink), angry (attacking), hurt (> <).
const FACE = { W: 384, H: 288, L: 1.9, th0: 0.27 * Math.PI };
FACE.k = FACE.W / FACE.L; FACE.thL = FACE.H / FACE.k;
function faceTex(iris, brow, eye, mouth, fem = true, dark = false) {
  return paint(`face${iris}${brow}${eye}${mouth}${fem}${dark}`, FACE.W, FACE.H * 4, (x, W) => {
    const k = FACE.k, fx = (a) => W / 2 + a * k, fy = (th) => (th - FACE.th0) * k;
    const sharp = eye === 'sharp', soft = eye === 'soft', cat = eye === 'cat';
    for (let half = 0; half < 4; half++) {
      const angry = half === 2, hurt = half === 3;
      x.save(); x.translate(0, half * FACE.H);
      // blush with hatch marks
      for (const s of [-1, 1]) {
        const bx = fx(s * 0.43), by = fy(1.97);
        const rg = x.createRadialGradient(bx, by, 0, bx, by, 34); rg.addColorStop(0, dark ? 'rgba(255,80,105,0.7)' : 'rgba(255,120,130,0.55)'); rg.addColorStop(1, 'rgba(255,100,120,0)');
        x.fillStyle = rg; x.beginPath(); x.ellipse(bx, by, 36, 18, 0, 0, 7); x.fill();
        x.strokeStyle = dark ? 'rgba(255,190,200,0.75)' : 'rgba(230,80,90,0.55)'; x.lineWidth = 2; for (let i = -1; i <= 1; i++) { x.beginPath(); x.moveTo(bx + i * 9 + 4, by - 6); x.lineTo(bx + i * 9 - 3, by + 6); x.stroke(); }
      }
      // nose: tiny shade
      x.fillStyle = dark ? 'rgba(40,15,10,0.45)' : 'rgba(190,110,90,0.55)'; x.beginPath(); x.ellipse(fx(0.01), fy(1.86), 3, 4, 0, 0, 7); x.fill();
      // mouth
      const mx = fx(0), my = fy(2.1);
      x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = dark ? '#2a0a0a' : '#5a2020'; x.lineWidth = 3.5;
      if (angry) { x.fillStyle = '#7a2222'; x.beginPath(); x.moveTo(mx - 17, my - 3); x.lineTo(mx + 17, my - 3); x.quadraticCurveTo(mx + 12, my + 18, mx, my + 18); x.quadraticCurveTo(mx - 12, my + 18, mx - 17, my - 3); x.fill(); x.stroke(); x.fillStyle = '#fff'; x.fillRect(mx - 13, my - 2, 26, 5); }
      else if (hurt) { x.beginPath(); x.moveTo(mx - 16, my + 4); for (let i = 1; i <= 4; i++) x.quadraticCurveTo(mx - 16 + i * 8 - 4, my + (i % 2 ? -4 : 8), mx - 16 + i * 8, my + 3); x.stroke(); }
      else if (mouth === 'open') { x.fillStyle = '#7a2222'; x.beginPath(); x.moveTo(mx - 15, my - 4); x.quadraticCurveTo(mx, my - 1, mx + 15, my - 4); x.quadraticCurveTo(mx + 10, my + 16, mx, my + 16); x.quadraticCurveTo(mx - 10, my + 16, mx - 15, my - 4); x.fill(); x.stroke(); x.fillStyle = '#e86a6a'; x.beginPath(); x.ellipse(mx, my + 10, 8, 5, 0, 0, 7); x.fill(); }
      else if (mouth === 'cat') { x.beginPath(); x.moveTo(mx - 14, my - 2); x.quadraticCurveTo(mx - 7, my + 8, mx, my); x.quadraticCurveTo(mx + 7, my + 8, mx + 14, my - 2); x.stroke(); }
      else if (mouth === 'flat') { x.beginPath(); x.moveTo(mx - 10, my + 2); x.quadraticCurveTo(mx, my, mx + 12, my - 1); x.stroke(); }
      else if (mouth === 'o') { x.fillStyle = '#7a2222'; x.beginPath(); x.ellipse(mx, my + 2, 6, 7, 0, 0, 7); x.fill(); x.stroke(); }
      else { x.beginPath(); x.moveTo(mx - 13, my - 3); x.quadraticCurveTo(mx, my + 9, mx + 13, my - 3); x.stroke(); }
      // brows
      x.strokeStyle = css(brow, dark ? 0.55 : 0.8); x.lineWidth = fem ? 4.5 : 7;
      for (const s of [-1, 1]) { const bx = fx(s * 0.37), by = fy(1.2); x.beginPath(); if (angry) { x.moveTo(bx - s * 28, by + 16); x.lineTo(bx + s * 30, by - 8); } else if (hurt) { x.moveTo(bx - s * 28, by - 10); x.quadraticCurveTo(bx, by - 4, bx + s * 30, by + 6); } else if (sharp) { x.moveTo(bx - s * 26, by + 6); x.quadraticCurveTo(bx, by - 2, bx + s * 30, by - 6); } else if (soft) { x.moveTo(bx - s * 26, by - 2); x.quadraticCurveTo(bx, by - 8, bx + s * 30, by + 4); } else { x.moveTo(bx - s * 26, by + 2); x.quadraticCurveTo(bx, by - 8, bx + s * 30, by); } x.stroke(); }
      for (const s of [-1, 1]) { // eyes (s=-1 viewer-left)
        const cx = fx(s * 0.36), cy = fy(1.61) + (fem ? 0 : 5) + (angry ? 6 : 0), hw = fem ? 38 : 36, hh = (sharp ? 46 : 54) * (fem ? 1 : 0.84) * (angry ? 0.72 : 1);
        if (hurt) { x.strokeStyle = '#1e1014'; x.lineWidth = 7; x.beginPath(); x.moveTo(cx + s * hw * 0.6, cy - 22); x.lineTo(cx - s * hw * 0.55, cy); x.lineTo(cx + s * hw * 0.6, cy + 22); x.stroke(); continue; }
        const inner = [cx - s * hw * 0.92, cy + (sharp ? 4 : 10) + (angry ? 6 : 0)], outer = [cx + s * hw, cy + (soft ? 16 : sharp ? -14 : cat ? -10 : 2)];
        if (half === 1) { // closed: content arc with lashes
          x.strokeStyle = '#1e1014'; x.lineWidth = 6; x.beginPath(); x.moveTo(inner[0], cy + 14); x.quadraticCurveTo(cx, cy + 30, outer[0], cy + 10); x.stroke();
          x.lineWidth = 3; x.beginPath(); x.moveTo(outer[0], cy + 10); x.lineTo(outer[0] + s * 9, cy + 4); x.stroke();
          continue;
        }
        const top = cy - hh, bot = cy + hh * 0.82;
        const shape = () => { x.beginPath(); x.moveTo(...inner); x.bezierCurveTo(inner[0], top + (sharp ? 18 : 4), outer[0] - s * 10, top + (sharp ? 6 : 0), ...outer); x.bezierCurveTo(outer[0], bot - 6, inner[0] + s * 8, bot + 2, ...inner); x.closePath(); };
        x.save(); shape(); x.clip();
        x.fillStyle = '#fbfbff'; x.fillRect(cx - 60, top - 10, 120, hh * 2 + 20);
        x.fillStyle = 'rgba(120,130,170,0.35)'; x.fillRect(cx - 60, top - 10, 120, hh * 0.45);
        const ir = sharp ? 25 : 28, iy = cy + 4, iry = hh * (sharp ? 0.84 : 0.8);
        const ig = x.createLinearGradient(0, iy - iry, 0, iy + iry); ig.addColorStop(0, css(iris, 0.28)); ig.addColorStop(0.45, css(iris, 0.9)); ig.addColorStop(0.85, css(lighten(iris, 0.35))); ig.addColorStop(1, css(lighten(iris, 0.55)));
        x.fillStyle = ig; x.beginPath(); x.ellipse(cx + s * 2, iy, ir, iry, 0, 0, 7); x.fill();
        x.strokeStyle = css(iris, 0.3); x.lineWidth = 3; x.stroke();
        x.fillStyle = css(iris, 0.18); x.beginPath(); x.ellipse(cx + s * 2, iy - 2, ir * 0.42, iry * 0.5, 0, 0, 7); x.fill();
        x.fillStyle = rgba(lighten(iris, 0.6), 0.75); x.beginPath(); x.ellipse(cx + s * 2, iy + iry * 0.62, ir * 0.6, iry * 0.18, 0, 0, 7); x.fill();
        x.fillStyle = '#fff'; x.beginPath(); x.ellipse(cx - 9, iy - iry * 0.42, 9, 12, -0.3, 0, 7); x.fill();
        x.beginPath(); x.arc(cx + 11, iy + iry * 0.3, 4.5, 0, 7); x.fill();
        x.restore();
        // upper lash line (thick, winged), lower lash
        const lw = fem ? 1 : 0.55; // lash weight
        x.fillStyle = '#1e1014'; x.beginPath(); x.moveTo(inner[0], inner[1] + 2); x.bezierCurveTo(inner[0], top + (sharp ? 14 : 0), outer[0] - s * 10, top + (sharp ? 2 : -4), outer[0] + s * (fem ? 10 : 3), outer[1] - (fem ? 10 : 4));
        x.lineTo(outer[0] + s * 2, outer[1] + 4); x.bezierCurveTo(outer[0] - s * 10, top + (sharp ? 12 : 8) + 8 * (1 - lw), inner[0] + s * 4, top + (sharp ? 22 : 10) + 8 * (1 - lw), inner[0] + s * 1, inner[1] + 4); x.fill();
        if (fem) { x.strokeStyle = '#1e1014'; x.lineWidth = 3; for (let i = 0; i < 2; i++) { const lx = outer[0] - s * (4 + i * 9), ly = top + 6 + i * 2; x.beginPath(); x.moveTo(lx, ly + 6); x.lineTo(lx + s * 8, ly - 6); x.stroke(); } }
        if (fem) { x.strokeStyle = '#1e1014'; x.lineWidth = 4; x.beginPath(); x.moveTo(outer[0] + s * 6, outer[1] - 8); x.lineTo(outer[0] + s * 14, outer[1] - 16); x.stroke(); }
        x.lineWidth = 2.5; x.strokeStyle = 'rgba(40,20,24,0.8)'; x.beginPath(); x.moveTo(outer[0] - s * 4, bot - 10); x.quadraticCurveTo(cx + s * 6, bot + 2, cx - s * 12, bot - 2); x.stroke();
      }
      x.restore();
    }
  });
}
const tmatCache = new Map();
function tmat(tex, opts = {}) { // textured material (toon, or glossy metal)
  const key = tex.uuid + JSON.stringify(opts);
  if (!tmatCache.has(key)) {
    const m = opts.metal ? new THREE.MeshStandardMaterial({ map: tex, metalness: opts.metalness ?? 0.55, roughness: opts.rough ?? 0.34, envMap: metalEnv(), envMapIntensity: 0.8 }) : new THREE.MeshToonMaterial({ map: tex, gradientMap: toonRamp });
    if (opts.side) m.side = opts.side;
    if (opts.emissive) { m.emissive = new THREE.Color(opts.emissive); m.emissiveIntensity = opts.ei ?? 0.5; }
    tmatCache.set(key, m);
  }
  return tmatCache.get(key);
}
function capeGeo(w, h, key = '', t0 = 0, t1 = 1) { // curved, flared cloth panel; [t0,t1] = slice of its length (for the hinged lower half)
  return cached(`cape${w},${h}${key}${t0},${t1}`, () => {
    const hs = h * (t1 - t0), g = new THREE.PlaneGeometry(w, hs, 8, Math.max(3, Math.round(10 * (t1 - t0)))), p = g.attributes.position;
    const zf = (x, t) => -Math.cos((x / w) * Math.PI) * 0.1 - t * t * 0.18 + Math.sin(x * 9 + t * 4) * 0.025 * t;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), t = t0 + (hs / 2 - p.getY(i)) / h; p.setXYZ(i, x * (1 + t * 0.45), -(t - t0) * h, zf(x, t) - zf(0, t0)); }
    g.computeVertexNormals(); return g;
  });
}
// two-piece cape: upper panel on `par`, lower panel on a hinge pivot that lags behind for cloth-like follow-through
function addCape(K, par, m, w, h, key = '') {
  const hinge = 0.42;
  K.add(par, m, capeGeo(w, h, key, 0, hinge), [0, 0, 0], [0, 0, 0], 1, true);
  const zf = (x, t) => -Math.cos((x / w) * Math.PI) * 0.1 - t * t * 0.18 + Math.sin(x * 9 + t * 4) * 0.025 * t;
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
const WEAPON_COLS = [0x9a9a9a, 0xb0b8c0, 0xd0d8e0, 0x6a6a8a, 0xff8a4a];
const CLASS_OF = { fighter: 'fighter', cleric: 'cleric', archer: 'archer', mage: 'mage' };
function armorTier(look, style) { // 0 starter .. 3 top blue set
  if (look.tier != null) return Math.max(0, Math.min(3, look.tier | 0));
  const sets = SETS[CLASS_OF[style]];
  if (sets) { const i = sets.findIndex((s) => s.color === look.top || s.color === look.headColor); if (i >= 0) return i + 1; }
  return 0;
}
function weaponTier(color, glow) { const i = WEAPON_COLS.indexOf(color); return Math.max(0, i < 0 ? 1 : i); }

// ---------- WEAPONS ----------
// type: sword|mace|bow|staff|blade. tier 0..4 (derived from the weapon colour when omitted). glow = enhancement colour.
export function buildWeapon(type, color = 0xb0b8c0, glow, tier) {
  const g = new THREE.Group(), K = new Kit();
  tier = tier ?? weaponTier(color, glow);
  const metal = glow ? mat(color, { metal: true, emissive: glow, ei: 0.55 }) : mat(color, { metal: true });
  const edge = mat(lighten(color, 0.45), { metal: true, rough: 0.2, ...(glow ? { emissive: glow, ei: 0.9 } : {}) });
  const gold = mat(tier >= 3 ? 0xffd25a : 0xd4a440, { metal: true, rough: 0.25 });
  const wood = mat(tier >= 2 ? 0x4a2a1a : 0x6d4c2f), leather = mat(0x4a2e1c);
  const gemC = glow || [0x4ac8ff, 0x4ac8ff, 0x3ad87a, 0xb04aff, 0xff5a3a][tier];
  const gem = mat(gemC, { emissive: gemC, ei: glow ? 1.6 : 0.7 });
  const A = (m, geo, p, r, s, no) => K.add(g, m, geo, p, r, s, no);
  let fx = { y0: 0.25, len: 1.0, r: 0.1 };
  if (type === 'sword') {
    const L = 0.95 + tier * 0.06, W = 0.055 + tier * 0.006;
    const bl = shapeGeo(`sw${tier}`, (s) => { s.moveTo(-W, 0); s.lineTo(W, 0); if (tier >= 3) { s.lineTo(W * 1.25, L * 0.55); s.lineTo(W * 0.85, L * 0.75); } s.lineTo(W * 0.9, L); s.lineTo(0, L + 0.17); s.lineTo(-W * 0.9, L); if (tier >= 3) { s.lineTo(-W * 0.85, L * 0.75); s.lineTo(-W * 1.25, L * 0.55); } s.closePath(); }, 0.02, 0.014);
    A(metal, bl, [0, 0.24, 0]);
    A(edge, C.box(0.016, L * 0.82, 0.05), [0, 0.24 + L * 0.44, 0]); // fuller / rune line
    if (tier >= 2) A(gem, C.oct(0.035), [0, 0.32, 0.025], [0, 0, 0], [1, 1.4, 0.5]);
    // crossguard
    const gw = 0.2 + tier * 0.03;
    const guard = shapeGeo(`gd${tier}`, (s) => { s.moveTo(-gw, 0.02); s.quadraticCurveTo(-gw * 0.6, -0.03, 0, -0.03); s.quadraticCurveTo(gw * 0.6, -0.03, gw, 0.02); s.quadraticCurveTo(gw + 0.03, (tier >= 2 ? 0.12 : 0.06), gw * 0.85, (tier >= 2 ? 0.1 : 0.05)); s.quadraticCurveTo(gw * 0.5, 0.04, 0, 0.05); s.quadraticCurveTo(-gw * 0.5, 0.04, -gw * 0.85, (tier >= 2 ? 0.1 : 0.05)); s.quadraticCurveTo(-gw - 0.03, (tier >= 2 ? 0.12 : 0.06), -gw, 0.02); }, 0.07, 0.015);
    A(gold, guard, [0, 0.2, 0]);
    A(gem, C.sph(0.035, 10, 8), [0, 0.22, 0.045], [0, 0, 0], [1, 1, 0.6]);
    A(leather, C.cyl(0.032, 0.036, 0.22, 10), [0, 0.08, 0]);
    for (let i = 0; i < 4; i++) A(gold, C.tor(0.036, 0.007, 4, 12), [0, 0.0 + i * 0.055, 0], [Math.PI / 2, 0, 0]);
    A(gold, C.sph(0.05, 12, 10), [0, -0.06, 0]);
    if (tier >= 1) A(gem, C.sph(0.025, 8, 6), [0, -0.06, 0.04]);
    fx = { y0: 0.3, len: L, r: 0.07 };
  } else if (type === 'mace') {
    A(wood, C.cyl(0.032, 0.042, 0.85, 10), [0, 0.35, 0]);
    A(leather, C.cyl(0.048, 0.048, 0.18, 10), [0, 0.06, 0]);
    for (let i = 0; i < 3; i++) A(gold, C.tor(0.05, 0.008, 4, 12), [0, -0.02 + i * 0.08, 0], [Math.PI / 2, 0, 0]);
    A(gold, C.sph(0.05, 10, 8), [0, -0.06, 0]);
    A(gold, C.cyl(0.06, 0.045, 0.1, 12), [0, 0.74, 0]);
    A(metal, C.sph(0.14, 16, 12), [0, 0.88, 0]);
    const nf = 6 + (tier >= 2 ? 2 : 0);
    for (let i = 0; i < nf; i++) { const a = i / nf * Math.PI * 2; const fl = shapeGeo(`fl${tier}`, (s) => { s.moveTo(0, -0.14); s.quadraticCurveTo(0.1 + tier * 0.012, -0.05, 0.08 + tier * 0.015, 0.06); s.lineTo(0.02, 0.16); s.lineTo(0, 0.16); s.closePath(); }, 0.03, 0.008); A(tier >= 3 ? gold : metal, fl, [Math.cos(a) * 0.08, 0.88, Math.sin(a) * 0.08], [0, -a, 0]); }
    A(gold, C.cone(0.05, 0.16, 8), [0, 1.07, 0]);
    if (tier >= 2) { A(gem, C.oct(0.05), [0, 1.18, 0], [0, 0, 0], [1, 1.5, 1]); A(gold, C.tor(0.2, 0.012, 4, 24), [0, 0.88, 0], [Math.PI / 2, 0, 0]); }
    if (tier >= 3) for (const s of [-1, 1]) { const wg = shapeGeo('mw', (sh) => { sh.moveTo(0, 0); sh.quadraticCurveTo(0.1, 0.12, 0.26, 0.18); sh.quadraticCurveTo(0.18, 0.08, 0.22, 0.04); sh.quadraticCurveTo(0.12, 0.02, 0.18, -0.06); sh.quadraticCurveTo(0.08, -0.04, 0, 0); }, 0.015, 0.006); A(gold, wg, [s * 0.14, 0.92, 0], [0, s < 0 ? Math.PI : 0, 0]); }
    fx = { y0: 0.75, len: 0.4, r: 0.22 };
  } else if (type === 'bow') {
    const reach = 0.62 + tier * 0.03, cur = 0.12 + tier * 0.02;
    const limb = (s) => strandGeo([[0, 0, 0], [-0.1, s * 0.25, 0], [-0.12, s * reach * 0.75, 0], [-0.04 + cur * 0.4, s * reach, 0], [cur * 0.6, s * (reach + 0.04), 0]], 0.04, 0.016, 0.7, 6, 12);
    // bow lies in the x/y plane with grip at origin; x>0 toward the string
    A(wood, limb(1), [-0.06, 0.45, 0]); A(wood, limb(-1), [-0.06, 0.45, 0]);
    A(leather, C.cyl(0.045, 0.045, 0.22, 10), [-0.06, 0.45, 0]);
    for (const s of [-1, 1]) { A(gold, C.tor(0.04, 0.01, 4, 12), [-0.12, 0.45 + s * 0.13, 0], [Math.PI / 2, 0, 0]); A(gold, C.sph(0.03, 8, 6), [-0.06 + cur * 0.6, 0.45 + s * (reach + 0.04), 0]); }
    if (tier >= 2) for (const s of [-1, 1]) { const bl = shapeGeo('bb', (sh) => { sh.moveTo(0, 0); sh.quadraticCurveTo(-0.08, 0.1, -0.05, 0.24); sh.quadraticCurveTo(-0.02, 0.12, 0.03, 0.02); sh.closePath(); }, 0.015, 0.006); A(tier >= 3 ? gold : metal, bl, [-0.17, 0.45 + s * 0.25, 0], [0, 0, s > 0 ? 0 : Math.PI], [1, 1, 1]); }
    if (tier >= 1) A(gem, C.oct(0.04), [-0.1, 0.45, 0], [0, 0, 0], [1, 1.4, 1]);
    const sx = -0.06 + cur * 0.6, sl = (reach + 0.04) * 2;
    A(mat(0xf2ecd8), C.cyl(0.005, 0.005, sl, 4), [sx, 0.45, 0], [0, 0, 0], 1, true);
    fx = { y0: -0.1, len: 1.1, r: 0.08 };
  } else if (type === 'staff') {
    const sh = strandGeo([[0, -0.1, 0], [0.012, 0.4, 0.01], [-0.01, 0.9, -0.01], [0, 1.45, 0]], 0.045, 0.03, 1, 7, 10, tier >= 2 ? 10 : 0);
    A(wood, sh, [0, 0, 0]);
    A(gold, C.cone(0.045, 0.1, 8), [0, -0.14, 0], [Math.PI, 0, 0]);
    for (let i = 0; i < 2 + Math.min(tier, 2); i++) A(gold, C.tor(0.045, 0.01, 4, 12), [0, 0.15 + i * 0.32, 0], [Math.PI / 2, 0, 0]);
    // head: curled prongs cradling an orb
    const np = tier >= 2 ? 4 : 3, oy = 1.62 + tier * 0.02;
    for (let i = 0; i < np; i++) { const a = i / np * Math.PI * 2; const pr = strandGeo([[0, 0, 0], [0.08, 0.1, 0], [0.13, 0.22, 0], [0.08, 0.34, 0], [0.03, 0.36, 0]], 0.028, 0.008, 1, 5, 8); A(tier >= 3 ? gold : wood, pr, [0, 1.42, 0], [0, a, 0]); }
    A(gold, C.cyl(0.05, 0.035, 0.08, 10), [0, 1.42, 0]);
    const orbC = glow || color;
    A(mat(orbC, { emissive: orbC, ei: 1.6, rough: 0.15 }), C.ico(0.1 + tier * 0.01, 2), [0, oy, 0]);
    if (tier >= 2) { A(gold, C.tor(0.17, 0.01, 4, 24), [0, oy, 0], [Math.PI / 2, 0.4, 0]); }
    if (tier >= 3) for (const s of [-1, 1]) { const wg = shapeGeo('sw2', (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.12, 0.08, 0.3, 0.22); q.quadraticCurveTo(0.2, 0.1, 0.26, 0.06); q.quadraticCurveTo(0.14, 0.04, 0.2, -0.04); q.quadraticCurveTo(0.08, -0.02, 0, 0); }, 0.015, 0.006); A(gold, wg, [s * 0.05, 1.36, 0], [0, s < 0 ? Math.PI : 0, 0]); }
    fx = { y0: oy - 0.15, len: 0.3, r: 0.18 };
  } else if (type === 'blade') {
    A(metal, C.box(0.08, 0.8, 0.025), [0, 0.5, 0]);
    A(metal, C.box(0.22, 0.05, 0.07), [0, 0.1, 0]);
    A(leather, C.cyl(0.03, 0.035, 0.2), [0, 0.0, 0]);
  }
  K.bake();
  g.userData.fx = fx; g.userData.tier = tier; g.userData.detail = K.detail;
  if (glow && (type === 'staff' || tier >= 2)) { // soft halo on the business end
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }));
    halo.position.set(type === 'bow' ? -0.1 : 0, fx.y0 + fx.len * (type === 'staff' ? 0.5 : 0.55), 0); halo.scale.setScalar(type === 'staff' ? 0.7 : 0.45); g.add(halo); g.userData.halo = halo;
  }
  return g;
}

// ---------- HEADGEAR ----------
// Open-faced so the anime face always shows. tier adds layers of ornament.
function headgear(type, color, trim, tier = 1, K, H) {
  const own = !K; const g = own ? new THREE.Group() : H; K = K || new Kit();
  const isMetal = type === 'helm' || type === 'coif';
  const m = isMetal ? tmat(plateTex(color, trim || darken(color), tier), { metal: true }) : tmat(clothTex(color, trim || darken(color), 0.18, true, tier));
  const t = mat(trim || darken(color), { metal: true, rough: 0.3 });
  const gemC = [0x4ac8ff, 0x4ac8ff, 0x3ad87a, 0xff4a8a][Math.min(3, tier)], gem = mat(gemC, { emissive: gemC, ei: tier >= 3 ? 1.4 : 0.8 });
  const A = (mm, geo, p, r, s, no) => K.add(g, mm, geo, p, r, s, no);
  if (type === 'helm') { // open-face sallet with cheek guards and crest
    A(m, C.sph(0.345, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), [0, 0.03, -0.01], [-0.18, 0, 0], [1.02, 1.0, 1.04]);
    A(m, lathe([[0.355, 0.0], [0.36, 0.08], [0.35, 0.12]], 22, Math.PI * 0.62, Math.PI * 0.76), [0, -0.1, -0.02], [-0.1, 0, 0]); // back skirt
    A(t, C.tor(0.35, 0.03, 5, 26), [0, 0.1, -0.01], [Math.PI / 2 - 0.2, 0, 0]);
    for (const s of [-1, 1]) { // cheek guards
      A(m, C.rbox(0.05, 0.24, 0.17, 0.02), [s * 0.32, -0.1, 0.06], [0, 0, s * 0.08]);
      A(t, C.rbox(0.055, 0.03, 0.18, 0.012), [s * 0.325, 0.02, 0.06]);
      if (tier >= 2) { const wg = shapeGeo(`hw${tier}`, (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.05, 0.14, 0.02, 0.3 + tier * 0.04); q.quadraticCurveTo(0.08, 0.16, 0.14, 0.2 + tier * 0.03); q.quadraticCurveTo(0.1, 0.06, 0.16, 0.04); q.quadraticCurveTo(0.06, 0.0, 0, 0); }, 0.02, 0.008); A(t, wg, [s * 0.3, 0.1, -0.06], [0, s * 0.7, 0], [s, 1, 1]); }
    }
    A(t, C.rbox(0.05, 0.12, 0.42, 0.02), [0, 0.33, -0.04], [-0.2, 0, 0]); // crest ridge
    if (tier >= 1) { A(gem, C.oct(0.045), [0, 0.2, 0.31], [0, 0, 0], [1, 1.3, 0.6]); A(t, C.tor(0.05, 0.012, 4, 12), [0, 0.2, 0.3]); }
    const plumeC = tier >= 3 ? 0xffffff : tier >= 2 ? 0x2a5ad8 : 0xc02a2a;
    const pl = mat(plumeC);
    // crest: a thin fan running front-to-back over the dome (reads as a mohawk crest from the front)
    const ch = 0.16 + tier * 0.04;
    const crest = shapeGeo(`crest${tier}`, (q) => { q.moveTo(-0.2, -0.02); q.quadraticCurveTo(-0.14, ch * 0.9, 0.06, ch); q.quadraticCurveTo(0.3, ch * 0.95, 0.46, ch * 0.2 - 0.12); q.quadraticCurveTo(0.38, -0.02, 0.3, -0.12); q.quadraticCurveTo(0.1, -0.04, -0.2, -0.02); }, 0.035, 0.012, 12);
    A(pl, crest, [0, 0.36, -0.02], [-0.15, Math.PI / 2, 0]);
    if (tier >= 2) A(t, shapeGeo(`crestR${tier}`, (q) => { q.moveTo(-0.2, -0.02); q.quadraticCurveTo(-0.14, ch * 0.9, 0.06, ch); q.quadraticCurveTo(0.3, ch * 0.95, 0.46, ch * 0.2 - 0.12); q.lineTo(0.42, ch * 0.2 - 0.14); q.quadraticCurveTo(0.28, ch * 0.8, 0.06, ch * 0.82); q.quadraticCurveTo(-0.1, ch * 0.75, -0.17, -0.02); }, 0.045, 0.01, 12), [0, 0.36, -0.02], [-0.15, Math.PI / 2, 0]);
  } else if (type === 'coif') { // holy circlet + veil draped behind
    const veil = tmat(clothTex(color, trim || darken(color), 0.16, true, tier), { side: THREE.DoubleSide });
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
function buildHair(K, H, parts, hs, hairM, covered, tieM) {
  const A = (m, geo, p, r, s, no) => K.add(H, m, geo, p, r, s, no);
  const lock = (pts, r0, r1, flat = 0.55, par = H) => K.add(par, hairM, strandGeo(pts, r0, r1, flat, 7, 9), undefined, undefined, 1, 'thin');
  const lockN = (pts, r0, r1, flat = 0.55) => K.add(H, hairM, strandGeo(pts, r0, r1, flat, 7, 9), undefined, undefined, 1, true); // bangs: no ink, keeps the face clean
  if (!covered) {
    A(hairM, C.sph(0.318, 26, 14, 0, Math.PI * 2, 0, Math.PI * 0.52), [0, 0.03, -0.02]);
    A(hairM, C.sph(0.305, 22, 12, Math.PI * 0.85, Math.PI * 1.3, Math.PI * 0.4, Math.PI * 0.32), [0, 0, -0.035], [0, 0, 0], [1.04, 1, 1.02]);
  } else A(hairM, C.sph(0.3, 22, 12, Math.PI * 0.85, Math.PI * 1.3, Math.PI * 0.42, Math.PI * 0.3), [0, 0, -0.04], [0, 0, 0], [1.05, 1, 1.03]);
  // bangs: swept, layered locks over the forehead (shorter under helmets)
  const bl = covered ? 0.75 : 1;
  const bangs = hs === 'messy' || hs === 'spiky' ? [[-0.2, -0.6], [-0.1, 0.25], [0, -0.3], [0.1, 0.35], [0.2, -0.2]] : hs === 'bob' ? [[-0.22, 0.1], [-0.11, 0.05], [0, 0], [0.11, -0.05], [0.22, -0.1]] : [[-0.2, 0.25], [-0.1, 0.15], [0.02, -0.1], [0.12, -0.2], [0.21, -0.3]];
  bangs.forEach(([bx, sw], i) => {
    const len = (0.2 + (i % 2) * 0.05) * bl;
    if (covered) lockN([[bx * 0.8, 0.17, 0.22 - Math.abs(bx) * 0.3], [bx * 0.95, 0.13, 0.3 - Math.abs(bx) * 0.25], [bx + sw * 0.05, 0.06, 0.31 - Math.abs(bx) * 0.25], [bx + sw * 0.1, 0.0, 0.3 - Math.abs(bx) * 0.3]], 0.07, 0.02, 0.45);
    else lockN([[bx * 0.6, 0.27, 0.08], [bx * 0.95, 0.24, 0.27], [bx + sw * 0.05, 0.24 - len * 0.6, 0.33 - Math.abs(bx) * 0.25], [bx + sw * 0.1, 0.24 - len, 0.31 - Math.abs(bx) * 0.3]], 0.075, 0.02, 0.45);
  });
  // side locks framing the face
  for (const s of [-1, 1]) {
    const long = hs === 'long' || hs === 'twin' || hs === 'braid' || hs === 'bob';
    lock([[s * 0.22, 0.2, 0.12], [s * 0.29, 0.05, 0.16], [s * 0.3, -0.12, 0.15], [s * 0.27, long ? -0.32 : -0.2, 0.13]], 0.07, 0.02, 0.5);
    if (hs !== 'pony') lock([[s * 0.27, 0.14, -0.02], [s * 0.33, -0.02, 0.0], [s * 0.33, -0.18, -0.02]], 0.08, 0.025, 0.5);
  }
  const back = (pts, r0, r1, flat = 0.55, par = H) => lock(pts, r0, r1, flat, par);
  if (hs === 'spiky' && !covered) {
    [[0, 0.24, -0.02, 0.26, 0.5, -0.12], [0.16, 0.22, -0.02, 0.4, 0.42, -0.15], [-0.16, 0.22, -0.02, -0.4, 0.42, -0.15], [0.26, 0.1, -0.08, 0.5, 0.18, -0.2], [-0.26, 0.1, -0.08, -0.5, 0.18, -0.2], [0, 0.14, -0.24, 0.0, 0.3, -0.56], [0.15, 0.04, -0.26, 0.3, 0.08, -0.52], [-0.15, 0.04, -0.26, -0.3, 0.08, -0.52], [0.06, 0.28, 0.1, 0.12, 0.56, 0.05]]
      .forEach(([x0, y0, z0, x1, y1, z1]) => lock([[x0 * 0.7, y0 * 0.7, z0 * 0.7], [x0, y0, z0], [(x0 + x1) / 2, (y0 + y1) / 2 + 0.03, (z0 + z1) / 2], [x1, y1, z1]], 0.1, 0.01, 0.8));
  }
  if (hs === 'messy') {
    const tufts = covered ? [] : [[0.05, 0.3, 0.02, -0.4], [-0.14, 0.28, -0.05, 0.6], [0.18, 0.26, -0.06, -0.8], [0, 0.22, -0.22, 0.2], [-0.2, 0.15, -0.18, 1.2], [0.22, 0.12, -0.18, -1.3]];
    tufts.forEach(([x, y, z, rz]) => lock([[x * 0.8, y * 0.85, z], [x, y, z], [x - Math.sin(rz) * 0.12, y + 0.08, z - 0.06], [x - Math.sin(rz) * 0.2, y + 0.06, z - 0.12]], 0.08, 0.01, 0.7));
    for (let i = -2; i <= 2; i++) lock([[i * 0.08, 0.0, -0.27], [i * 0.1, -0.1, -0.31], [i * 0.14, -0.2, -0.33 + Math.abs(i) * 0.03], [i * 0.17 + 0.03, -0.27, -0.36]], 0.07, 0.015, 0.6);
  }
  if (hs === 'long') {
    for (let i = -3; i <= 3; i++) { const a = i * 0.36; back([[Math.sin(a) * 0.22, 0.2, -Math.cos(a) * 0.22], [Math.sin(a) * 0.32, -0.02, -Math.cos(a) * 0.3], [Math.sin(a) * 0.33, -0.35, -Math.cos(a) * 0.3], [Math.sin(a) * 0.3 + 0.02, -0.72 + Math.abs(i) * 0.05, -Math.cos(a) * 0.26]], 0.12, 0.04, 0.4); }
  }
  if (hs === 'bob') {
    for (let i = -4; i <= 4; i++) { const a = i * 0.36; back([[Math.sin(a) * 0.24, 0.18, -Math.cos(a) * 0.24], [Math.sin(a) * 0.34, 0.0, -Math.cos(a) * 0.33], [Math.sin(a) * 0.36, -0.15, -Math.cos(a) * 0.34], [Math.sin(a) * 0.31, -0.25, -Math.cos(a) * 0.28]], 0.12, 0.05, 0.35); }
  }
  // swinging tails live in their own pivots (secondary motion in animate)
  const tails = [];
  const tail = (x, y, z) => { const p = pivot(x, y, z); H.add(p); tails.push(p); return p; };
  if (hs === 'pony') {
    const p = tail(0, covered ? 0.02 : 0.12, -0.3);
    back([[0, 0, 0], [0, 0.06, -0.12], [0, -0.15, -0.2], [0.02, -0.45, -0.16], [0.04, -0.7, -0.1]], 0.1, 0.03, 0.8, p);
    back([[0, 0, 0], [0.04, 0.03, -0.1], [0.07, -0.2, -0.14], [0.08, -0.5, -0.06]], 0.07, 0.02, 0.8, p);
    K.add(p, tieM, C.tor(0.055, 0.022, 5, 12), [0, 0, -0.02], [0.3, 0, 0]);
  }
  if (hs === 'twin') {
    for (const s of [-1, 1]) {
      const p = tail(s * 0.27, covered ? 0.02 : 0.14, -0.1);
      back([[0, 0, 0], [s * 0.1, 0.02, -0.04], [s * 0.18, -0.2, -0.06], [s * 0.16, -0.5, -0.02], [s * 0.1, -0.78, 0.0]], 0.1, 0.03, 0.75, p);
      back([[0, 0, 0], [s * 0.08, -0.02, -0.07], [s * 0.12, -0.3, -0.1], [s * 0.08, -0.6, -0.08]], 0.07, 0.02, 0.75, p);
      K.add(p, tieM, C.sph(0.05, 10, 8), [s * 0.02, 0, 0]);
      for (const r of [-1, 1]) K.add(p, tieM, C.cone(0.06, 0.13, 4), [s * 0.02, 0.02, r * 0.07], [r * Math.PI / 2, 0, 0], [1, 1, 0.4]);
    }
  }
  if (hs === 'braid') {
    for (let i = -2; i <= 2; i++) { const a = i * 0.4; back([[Math.sin(a) * 0.22, 0.18, -Math.cos(a) * 0.22], [Math.sin(a) * 0.32, -0.02, -Math.cos(a) * 0.3], [Math.sin(a) * 0.3, -0.24, -Math.cos(a) * 0.28]], 0.11, 0.05, 0.4); }
    const p = tail(0, -0.18, -0.28);
    for (let i = 0; i < 7; i++) K.add(p, hairM, C.sph(0.07 - i * 0.004, 10, 8), [(i % 2 ? 0.025 : -0.025), -i * 0.085, -0.02 * i], [0, 0, (i % 2 ? 0.5 : -0.5)], [1, 1.25, 0.85]);
    K.add(p, tieM, C.tor(0.04, 0.016, 5, 10), [0, -0.62, -0.13], [Math.PI / 2, 0, 0]);
    back([[0, -0.64, -0.13], [0.01, -0.74, -0.14], [0, -0.82, -0.13]], 0.05, 0.015, 0.8, p);
  }
  if (!covered && hs !== 'spiky') lock([[0.0, 0.3, 0.02], [0.02, 0.38, 0.0], [0.08, 0.43, 0.04], [0.12, 0.4, 0.09]], 0.025, 0.008, 0.8); // ahoge
  parts.tails = tails;
}

// ---------- NPC roles (derived from look fields so each townsperson reads differently) ----------
function npcRole(look) {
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

// ---------- HUMANOID (players, rivals, NPCs) ----------
// look: {style:'fighter'|'cleric'|'archer'|'mage'|'npc', skin, hair, hairStyle, eyes, seed, top, pants, boots, trim, head, headColor,
//        weapon, weaponColor, weaponGlow, robe, beard, hat, hood, apron, shoulders, cape, armor, outline, scale, tier(0-3 optional)}
export function buildHumanoid(look) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  let style = look.style || { heavy: 'fighter', mail: 'cleric', leather: 'archer', cloth: 'mage' }[look.armor] || 'npc';
  const hero = !look.monster;
  const role = hero && (style === 'npc' || look.weapon == null) && !SETS[style]?.some((s) => s.color === look.top) && (look.robe != null || look.hat || look.hood || look.apron || look.beard || look.shoulders) ? npcRole(look) : null;
  const tier = role === 'guard' || role === 'quartermaster' ? (look.beard ? 1 : 2) : armorTier(look, style);
  const topC = look.top ?? 0x777777, trimC = look.trim ?? 0xd4a440, pantsC = look.pants ?? 0x4a3a2a, bootC = look.boots ?? 0x3a2a1a;
  const seed = look.seed ?? 0;
  const K = new Kit();
  const skinC = look.skin ?? 0xf6d2b0, skin = mat(skinC);
  const gold = mat(tier >= 3 ? lighten(trimC, 0.15) : trimC, { metal: true, rough: 0.28 });
  const goldTrim = mat(0xe0b040, { metal: true, rough: 0.28 });
  const gemC = [0x4ac8ff, 0x4ac8ff, 0x3ad87a, 0xff4a8a][tier];
  const gem = mat(gemC, { emissive: gemC, ei: tier >= 3 ? 1.5 : 0.7 });
  const plate = tmat(plateTex(topC, trimC, tier), { metal: true });
  const leather = tmat(leatherTex(style === 'archer' ? darken(topC, 0.9) : 0x6a4428, tier));
  const darkLeather = tmat(leatherTex(0x3a2416, 0));
  const parts = {};
  const heavy = style === 'fighter', robed = style === 'cleric' || style === 'mage' || (style === 'npc' && look.robe && role !== 'smith' && role !== 'farmer');
  const npc = style === 'npc';
  const fem = look.gender ? look.gender === 'f' : look.beard || role === 'elder' || role === 'smith' || role === 'quartermaster' || role === 'farmer' ? false : role === 'healer' || role === 'jeweler' || role === 'seer' ? true : Math.abs(seed | 0) % 2 === 1;
  const chin = fem ? 0.22 : 0.13, shoulderW = fem ? 0.94 : 1.04;
  const build = role === 'smith' || role === 'quartermaster' ? 1.12 : role === 'keeper' ? 1.08 : role === 'elder' ? 0.97 : 1;
  const A = (par, m, geo, p, r, s, no) => K.add(par, m, geo, p, r, s, no);

  // ---- legs ----
  parts.legL = pivot(-0.16 * build, 0.8, 0); parts.legR = pivot(0.16 * build, 0.8, 0);
  const pantsMat = heavy ? tmat(plateTex(pantsC, trimC, tier), { metal: true }) : style === 'archer' ? tmat(leatherTex(darken(pantsC, 0.72), tier)) : tmat(clothTex(pantsC, darken(pantsC, 0.7), 0, false, 0));
  const bootMat = heavy ? tmat(plateTex(bootC, trimC, tier), { metal: true }) : tmat(leatherTex(style === 'archer' || style === 'cleric' ? bootC : darken(bootC, 1), tier));
  const soleM = mat(0x2a1c12);
  const highBoot = style === 'archer', cuffY = highBoot ? -0.22 : heavy ? -0.36 : -0.42;
  for (const [leg, s] of [[parts.legL, -1], [parts.legR, 1]]) {
    A(leg, pantsMat, lathe([[0.09, -0.5], [0.105, -0.36], [0.122, -0.16], [0.125, -0.02], [0.1, 0.06]], 14));
    // boot shaft + folded cuff + toe + sole + heel
    A(leg, bootMat, lathe([[0.098, -0.79], [0.108, -0.7], [0.112, -0.56], [0.122, cuffY - 0.02], [0.126, cuffY]], 16));
    A(leg, bootMat, lathe([[0.122, cuffY - 0.03], [0.145, cuffY], [0.15, cuffY + 0.06], [0.128, cuffY + 0.07]], 16));
    A(leg, bootMat, C.sph(0.105, 14, 10), [0, -0.73, 0.075], [0, 0, 0], [0.95, 0.62, 1.55]);
    A(leg, soleM, C.rbox(0.19, 0.035, 0.33, 0.015), [0, -0.79, 0.07]);
    A(leg, soleM, C.rbox(0.14, 0.06, 0.09, 0.02), [0, -0.775, -0.06]);
    if (heavy) { // greave + knee cop + layered sabaton
      A(leg, gold, C.tor(0.13, 0.016, 5, 16), [0, cuffY + 0.07, 0], [Math.PI / 2, 0, 0]);
      A(leg, bootMat, C.sph(0.095, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), [0, -0.4, 0.07], [Math.PI / 2, 0, 0], [1, 0.8, 1]);
      A(leg, gold, C.sph(0.04, 10, 8), [0, -0.4, 0.15]);
      if (tier >= 2) A(leg, gold, shapeGeo('kf', (q) => { q.moveTo(-0.08, 0); q.quadraticCurveTo(0, 0.14, 0.08, 0); q.quadraticCurveTo(0, 0.05, -0.08, 0); }, 0.02, 0.006), [0, -0.36, 0.14], [-0.2, 0, 0]);
      for (let i = 0; i < 3; i++) A(leg, bootMat, C.sph(0.1 - i * 0.004, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, -0.71 + i * 0.012, 0.11 + i * 0.045], [0.6 + i * 0.1, 0, 0], [0.95, 0.5, 0.9]);
      if (tier >= 3) A(leg, gem, C.oct(0.03), [0, -0.4, 0.17], [0, 0, 0], [1, 1.3, 0.6]);
    } else {
      A(leg, darkLeather, C.tor(0.1, 0.018, 5, 16), [0, -0.68, 0.02], [Math.PI / 2 + 0.3, 0, 0], [1, 1.25, 1]);
      A(leg, goldTrim, C.rbox(0.05, 0.04, 0.02, 0.008), [s * 0.08, -0.69, 0.08], [0, s * 0.6, 0]);
      if (highBoot) { A(leg, gold, C.tor(0.15, 0.014, 4, 16), [0, cuffY + 0.07, 0], [Math.PI / 2, 0, 0]); A(leg, darkLeather, C.tor(0.115, 0.015, 4, 16), [0, -0.5, 0], [Math.PI / 2, 0, 0]); }
      if (tier >= 2 && !npc) A(leg, gold, C.sph(0.035, 8, 6), [0, cuffY + 0.03, 0.15]);
    }
    body.add(leg);
  }
  // ---- torso ----
  const torsoProf = {
    fighter: [[0.25, 0.8], [0.28, 0.9], [0.26, 1.02], [0.31, 1.18], [0.36, 1.36], [0.36, 1.48], [0.28, 1.6], [0.11, 1.68]],
    cleric: [[0.26, 0.82], [0.26, 0.96], [0.24, 1.04], [0.29, 1.2], [0.33, 1.38], [0.33, 1.48], [0.26, 1.6], [0.1, 1.67]],
    archer: [[0.25, 0.82], [0.25, 0.95], [0.22, 1.04], [0.27, 1.2], [0.31, 1.38], [0.31, 1.48], [0.24, 1.6], [0.1, 1.67]],
    mage: [[0.25, 0.82], [0.24, 0.98], [0.22, 1.04], [0.27, 1.2], [0.3, 1.38], [0.3, 1.48], [0.24, 1.6], [0.1, 1.67]],
    npc: [[0.27, 0.82], [0.28, 0.98], [0.27, 1.04], [0.31, 1.2], [0.34, 1.38], [0.33, 1.48], [0.26, 1.6], [0.1, 1.67]],
  }[style].map(([r, y]) => [r * build * (y > 1.25 ? shoulderW : y > 0.95 && y < 1.15 ? (fem ? 0.93 : 1.03) : 1), y]);
  const torsoMat = heavy ? plate : style === 'archer' ? tmat(leatherTex(darken(topC, 0.9), tier, true)) : tmat(clothTex(topC, trimC, 0.1, !npc, npc ? 0 : tier, 0));
  A(body, torsoMat, lathe(torsoProf, 24), [0, 0, 0], [0, 0, 0], [1, 1, 0.88]);
  A(body, pantsMat, lathe([[0.18 * build, 0.68], [0.26 * build, 0.74], [0.27 * build, 0.84]], 18)); // hips
  if (heavy) { // breastplate, gorget, abdomen lames, tassets, chest gem
    A(body, plate, lathe([[0.0, 1.14], [0.2, 1.18], [0.28, 1.34], [0.24, 1.5], [0.0, 1.54]], 18), [0, 0, 0.12], [0, 0, 0], [1.05 * build, 1, 0.6]);
    A(body, gold, lathe([[0.2, 1.62], [0.24, 1.6], [0.26, 1.66], [0.16, 1.74]], 20)); // gorget
    for (let i = 0; i < 3; i++) A(body, i === 1 ? gold : plate, C.tor(0.272 + i * 0.012, 0.024, 6, 24), [0, 0.98 + i * 0.065, 0], [Math.PI / 2, 0, 0], [build, 0.88 * build, 1]);
    const nt = tier >= 2 ? 6 : 4;
    for (let i = 0; i < nt; i++) { const a = -1.15 + i * (2.3 / (nt - 1)); A(body, plate, C.rbox(0.18, 0.26, 0.035, 0.02), [Math.sin(a) * 0.29 * build, 0.72, Math.cos(a) * 0.29 * 0.9], [0.2, a, 0]); A(body, gold, C.rbox(0.185, 0.03, 0.04, 0.012), [Math.sin(a) * 0.3 * build, 0.6, Math.cos(a) * 0.3 * 0.9], [0.2, a, 0]); }
    if (tier >= 1) { A(body, gold, C.tor(0.06, 0.014, 5, 16), [0, 1.38, 0.31]); A(body, gem, C.sph(0.05, 12, 10), [0, 1.38, 0.31], [0, 0, 0], [1, 1, 0.6]); }
    if (tier >= 2) for (const s of [-1, 1]) A(body, gold, strandGeo([[0, 0, 0], [s * 0.1, 0.06, 0.02], [s * 0.2, 0.05, -0.02]], 0.02, 0.008, 0.6, 5, 6), [s * 0.06, 1.4, 0.3]);
  }
  if (style === 'archer') { // laced jerkin, bandolier, skirt flaps, quiver, scarf
    A(body, darkLeather, C.box(0.065, 0.82, 0.03), [0.02, 1.28, 0.27], [0, 0, 0.72]);
    for (let i = 0; i < 3; i++) A(body, goldTrim, C.rbox(0.05, 0.05, 0.03, 0.01), [0.02 - 0.18 + i * 0.18 * 0.95, 1.28 + 0.12 - i * 0.12 * 1.0 + 0.0, 0.29], [0, 0, 0.72]);
    const nf = 6;
    for (let i = 0; i < nf; i++) { const a = -1.5 + i * 0.6; A(body, tmat(leatherTex(darken(topC, 0.75), tier)), C.rbox(0.15, 0.26, 0.03, 0.012), [Math.sin(a) * 0.27, 0.72, Math.cos(a) * 0.27 * 0.95], [0.16, a, 0]); }
    const qv = pivot(-0.1, 1.3, -0.3); qv.rotation.z = 0.45; body.add(qv);
    A(qv, leather, lathe([[0.09, -0.3], [0.11, -0.28], [0.115, 0.0], [0.115, 0.24], [0.13, 0.27]], 14));
    A(qv, gold, C.tor(0.115, 0.012, 4, 14), [0, 0.2, 0], [Math.PI / 2, 0, 0]); A(qv, gold, C.tor(0.115, 0.012, 4, 14), [0, -0.2, 0], [Math.PI / 2, 0, 0]);
    const fl = mat(tier >= 3 ? 0x8ad8ff : tier >= 2 ? 0xffd25a : 0xd02a2a);
    for (let i = 0; i < 5; i++) { const ax = -0.06 + i * 0.03, az = (i % 2) * 0.03 - 0.015; A(qv, mat(0xd8c8a0), C.cyl(0.009, 0.009, 0.3, 4), [ax, 0.36, az]); A(qv, fl, C.box(0.006, 0.1, 0.05), [ax, 0.45, az], [0, i * 0.6, 0], 1, true); }
    if (tier >= 2) { // one-shouldered mantle
      const mt = tmat(clothTex(trimC, darken(trimC, 0.6), 0.2, true, tier), { side: THREE.DoubleSide });
      A(body, mt, lathe([[0.16, 1.7], [0.3, 1.63], [0.42, 1.46], [0.46, 1.28]], 16, Math.PI * 1.12, Math.PI * 0.76));
      A(body, gold, C.tor(0.05, 0.014, 5, 12), [-0.2, 1.62, 0.18], [0.3, -0.4, 0]); A(body, gem, C.sph(0.03, 8, 6), [-0.2, 1.62, 0.19]);
    }
    if (tier >= 3) { // gilded chest guard and knee cops
      A(body, tmat(plateTex(lighten(topC, 0.1), trimC, 2), { metal: true }), C.rbox(0.22, 0.22, 0.04, 0.03), [0.13, 1.38, 0.26], [-0.1, 0.35, 0]);
      A(body, gold, C.tor(0.035, 0.01, 4, 10), [0.13, 1.38, 0.29], [-0.1, 0.35, 0]);
      for (const leg of [parts.legL, parts.legR]) { A(leg, gold, C.sph(0.075, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, -0.42, 0.09], [Math.PI / 2, 0, 0], [1, 0.7, 1]); A(leg, gem, C.sph(0.025, 8, 6), [0, -0.42, 0.15]); }
    }
    // scarf: wraps the neck, tails flutter behind
    const scarfC = tier >= 2 ? trimC : mix(topC, 0xd83a2a, 0.65), scarfM = tmat(clothTex(scarfC, darken(scarfC, 0.7), 0.15, false, 0));
    A(body, scarfM, C.tor(0.15, 0.075, 8, 20), [0, 1.68, 0.01], [Math.PI / 2 + 0.15, 0, 0], [1.05, 1.1, 0.8]); A(body, scarfM, strandGeo([[0, 0, 0], [0.04, -0.08, 0.04], [0.08, -0.22, 0.02]], 0.06, 0.04, 0.35, 6, 6), [0.08, 1.64, 0.2]);
    const sc = pivot(0.06, 1.66, -0.15); body.add(sc); parts.scarf = sc;
    A(sc, scarfM, strandGeo([[0, 0, 0], [0.04, -0.1, -0.08], [0.1, -0.32, -0.14], [0.14, -0.58, -0.12]], 0.06, 0.035, 0.3, 6, 8));
    A(sc, scarfM, strandGeo([[0, 0, 0], [-0.02, -0.08, -0.06], [-0.04, -0.26, -0.1], [-0.02, -0.46, -0.06]], 0.055, 0.03, 0.3, 6, 8));
  }
  if (robed) { // long robe skirt with painted hem; mage robe opens in front over an underskirt
    const robeC = style === 'mage' ? darken(topC, 0.85) : topC;
    const skirtProf = style === 'mage' ? [[0.54, 0.03], [0.52, 0.1], [0.42, 0.5], [0.3, 0.88], [0.25, 1.04]] : [[0.5, 0.04], [0.48, 0.12], [0.39, 0.5], [0.31, 0.9], [0.27, 1.04]];
    const sp = skirtProf.map(([r, y]) => [r * build, y]);
    if (style === 'mage') {
      A(body, tmat(clothTex(robeC, trimC, 0.16, true, tier, 0, true), { side: THREE.DoubleSide }), lathe(sp, 30, 0.42, Math.PI * 2 - 0.84));
      A(body, tmat(clothTex(lighten(topC, 0.25), trimC, 0.12, true, Math.min(tier, 1))), lathe(sp.map(([r, y]) => [r * 0.96, y]), 16, -0.5, 1.0));
    } else A(body, tmat(clothTex(robeC, trimC, 0.14, true, npc ? (look.trim != null ? 1 : 0) : tier), { side: THREE.DoubleSide }), lathe(sp, 30));
  }
  if (heavy && tier >= 1) { // tabard with crest
    const tb = tmat(crestTex(darken(look.cape ?? topC, 0.85), trimC, 'sword', tier));
    A(body, tb, C.rbox(0.3, 0.62, 0.02, 0.008), [0, 0.76, 0.31], [-0.1, 0, 0]);
  }
  if (style === 'cleric') { // short capelet, priest's stole, holy pendant
    const mantle = tmat(clothTex(topC, trimC, 0.3, true, tier), { side: THREE.DoubleSide });
    A(body, mantle, lathe([[0.16, 1.7], [0.28, 1.64], [0.38, 1.55], [0.42, 1.47]], 24));
    const stole = tmat(stoleTex(trimC, tier >= 2 ? 0xffe28a : 0xffffff, tier));
    for (const s of [-1, 1]) A(body, stole, strandGeo([[s * 0.1, 1.66, 0.2], [s * 0.12, 1.42, 0.31], [s * 0.12, 1.1, 0.29], [s * 0.13, 0.72, 0.37], [s * 0.14, 0.3, 0.45]], 0.055, 0.05, 0.15, 8, 12));
    A(body, gold, C.tor(0.06, 0.012, 5, 14), [0, 1.5, 0.33]); A(body, gem, C.oct(0.045), [0, 1.5, 0.33], [0, 0, 0], [1, 1.3, 0.6]);
  }
  if (style === 'mage') { // sash with tails, high collar, shoulder capelet, spellbook
    A(body, tmat(clothTex(trimC, darken(trimC, 0.6), 0, false, 0)), C.cyl(0.255, 0.27, 0.12, 24), [0, 1.04, 0]);
    for (const [x, rz, l] of [[0.12, -0.1, 0.45], [0.18, -0.25, 0.36]]) A(body, mat(trimC), strandGeo([[0, 0, 0], [0.01, -0.15, 0.03], [0.02, -l, 0.02]], 0.045, 0.035, 0.3, 5, 6), [x, 1.0, 0.27], [0, 0, rz]);
    A(body, tmat(clothTex(darken(topC, 0.7), trimC, 0.35, false, tier), { side: THREE.DoubleSide }), lathe([[0.13, 1.62], [0.2, 1.66], [0.27, 1.84], [0.28, 1.88]], 22, Math.PI * 0.35, Math.PI * 1.3));
    A(body, tmat(clothTex(darken(topC, 0.8), trimC, 0.25, true, tier), { side: THREE.DoubleSide }), lathe([[0.15, 1.69], [0.28, 1.63], [0.4, 1.5], [0.43, 1.42]], 24));
    const bk = pivot(-0.27, 0.94, 0.08); bk.rotation.set(0, -0.4, 0.15); body.add(bk);
    A(bk, mat(tier >= 2 ? 0x6a1a3a : 0x5a3a8a), C.rbox(0.05, 0.2, 0.15, 0.015)); A(bk, mat(0xf5ecd0), C.box(0.04, 0.18, 0.14), [0.006, 0, 0]); A(bk, gold, C.rbox(0.055, 0.06, 0.08, 0.01), [0, 0, 0.03]);
    if (tier >= 3) { const halo = pivot(0, 1.9, -0.32); body.add(halo); parts.halo = halo; A(halo, mat(trimC, { emissive: trimC, ei: 1.2 }), C.tor(0.38, 0.012, 4, 36), [0, 0, 0], [0, 0, 0], 1, true); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; A(halo, gem, C.oct(0.035), [Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0], [0, 0, a], 1, true); } }
  }
  if (style === 'cleric' && tier >= 3) { const halo = pivot(0, 2.0, -0.3); body.add(halo); parts.halo = halo; A(halo, mat(0xfff0b0, { emissive: 0xffd86a, ei: 1.2 }), C.tor(0.34, 0.016, 4, 36), [0, 0, 0], [0, 0, 0], 1, true); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; A(halo, mat(0xfff0b0, { emissive: 0xffd86a, ei: 1.2 }), C.cone(0.02, 0.1, 4), [Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0], [0, 0, a - Math.PI / 2], 1, true); } }
  // ---- townsfolk details ----
  if (look.apron) { const hm = pivot(0.27, 0.95, 0.1); hm.rotation.set(0.1, 0, 0.15); body.add(hm); A(hm, mat(0x6d4c2f), C.cyl(0.022, 0.022, 0.42, 6), [0, -0.12, 0]); A(hm, mat(0x8a8a92, { metal: true }), C.rbox(0.16, 0.08, 0.08, 0.02), [0, 0.1, 0]); A(body, tmat(leatherTex(0x8a5a32, 1)), C.rbox(0.46, 0.8, 0.03, 0.015), [0, 0.98, 0.29], [-0.06, 0, 0]); A(body, darkLeather, C.box(0.05, 0.4, 0.02), [0.12, 1.55, 0.27], [0.2, 0, 0]); A(body, darkLeather, C.box(0.05, 0.4, 0.02), [-0.12, 1.55, 0.27], [0.2, 0, 0]); }
  if (role === 'farmer' || role === 'keeper') { // vest
    const vestC = role === 'farmer' ? 0x4a6a9a : 0x5a2a2a, vest = tmat(clothTex(vestC, darken(vestC, 0.6), 0.08, false, 0));
    A(body, vest, lathe(torsoProf.slice(1, 6).map(([r, y]) => [r + 0.012, y]), 24, 0.35, Math.PI * 2 - 0.7), [0, 0, 0], [0, 0, 0], [1, 1, 0.9]);
    for (let i = 0; i < 3; i++) A(body, goldTrim, C.sph(0.018, 6, 6), [0.075, 1.12 + i * 0.1, 0.27]);
  }
  if (role === 'keeper') { const bk = pivot(0.3, 1.0, 0.1); bk.rotation.set(0, 0.5, -0.1); body.add(bk); A(bk, mat(0x7a3a1a), C.rbox(0.06, 0.26, 0.2, 0.015)); A(bk, mat(0xf5ecd0), C.box(0.05, 0.24, 0.185), [0.006, 0, 0]); }
  if (role === 'traveler') { const bp = pivot(0, 1.3, -0.33); body.add(bp); A(bp, tmat(leatherTex(0x7a5030, 1)), C.rbox(0.42, 0.46, 0.2, 0.06)); A(bp, mat(0x3a6a3a), C.cyl(0.08, 0.08, 0.5, 10), [0, 0.28, 0], [0, 0, Math.PI / 2]); A(bp, darkLeather, C.box(0.06, 0.5, 0.03), [0.14, 0.02, 0.11]); A(bp, darkLeather, C.box(0.06, 0.5, 0.03), [-0.14, 0.02, 0.11]); }
  if (role === 'healer') { A(body, mat(0xffffff), C.rbox(0.36, 0.5, 0.025, 0.012), [0, 0.88, 0.3], [-0.12, 0, 0]); A(body, mat(trimC), C.box(0.12, 0.035, 0.03), [0, 1.0, 0.315], [-0.12, 0, 0]); A(body, mat(trimC), C.box(0.035, 0.12, 0.03), [0, 1.0, 0.315], [-0.12, 0, 0]); }
  if (role === 'jeweler' || role === 'seer') { A(body, goldTrim, C.tor(0.17, 0.012, 4, 24), [0, 1.62, 0.04], [Math.PI / 2 + 0.35, 0, 0]); A(body, mat(role === 'seer' ? 0x8ad8ff : 0xd83aa8, { emissive: role === 'seer' ? 0x4ac8ff : 0xb02a8a, ei: 0.8 }), C.oct(0.045), [0, 1.48, 0.27], [0, 0, 0], [1, 1.3, 0.6]); }
  if (role === 'ranger' || role === 'seer') { // travelling cloak
    const ck = mix(topC, 0x2a2a2a, 0.25);
    const cp = new THREE.Group(); cp.position.set(0, 1.64, -0.24); body.add(cp); parts.cape = cp;
    parts.capeLow = addCape(K, cp, tmat(clothTex(ck, darken(ck, 0.6), 0.06, false, 0), { side: THREE.DoubleSide }), 0.74, role === 'seer' ? 1.55 : 1.3, 'npc');
  }
  // belt + buckle + pouches
  const beltR = (robed && style !== 'npc' ? 0.27 : heavy ? 0.29 : 0.28) * build;
  A(body, style === 'mage' ? gold : darkLeather, C.cyl(beltR, beltR, 0.07, 24), [0, 1.03, 0], [0, 0, 0], [1, 1, 0.9]);
  A(body, goldTrim, C.rbox(0.12, 0.1, 0.04, 0.02), [0, 1.03, beltR * 0.9]);
  A(body, darkLeather, C.rbox(0.06, 0.05, 0.045, 0.01), [0, 1.03, beltR * 0.9 + 0.005]);
  if (!heavy && style !== 'mage') { A(body, leather, C.rbox(0.12, 0.13, 0.07, 0.03), [0.24 * build, 0.96, 0.13], [0, 0.6, 0]); A(body, goldTrim, C.sph(0.015, 6, 6), [0.27 * build, 0.98, 0.17]); }
  if (style === 'archer' || (heavy && tier >= 2)) { A(body, leather, C.rbox(0.1, 0.11, 0.06, 0.025), [-0.24, 0.97, 0.12], [0, -0.6, 0]); }
  if (role === 'guard' || role === 'quartermaster') { // sheathed sword at the hip
    const sh = pivot(-0.3, 0.95, 0.02); sh.rotation.set(0.25, 0, 0.12); body.add(sh);
    A(sh, darkLeather, C.rbox(0.07, 0.75, 0.03, 0.012), [0, -0.38, 0]); A(sh, gold, C.box(0.075, 0.06, 0.035), [0, -0.74, 0]); A(sh, gold, C.rbox(0.2, 0.035, 0.05, 0.012), [0, 0.03, 0]); A(sh, darkLeather, C.cyl(0.025, 0.025, 0.14, 8), [0, 0.12, 0]); A(sh, gold, C.sph(0.035, 8, 6), [0, 0.2, 0]);
  }
  // cape
  if (look.cape && !parts.cape) {
    const capeC = look.cape;
    const cp = new THREE.Group(); cp.position.set(0, 1.62, -0.27); body.add(cp); parts.cape = cp;
    const cw = 0.6 + tier * 0.04, ch = 1.1 + tier * 0.06;
    parts.capeLow = addCape(K, cp, tmat(clothTex(capeC, trimC, 0.08 + tier * 0.02, tier >= 1, tier, 0), { side: THREE.DoubleSide }), cw, ch);
    if (tier >= 1) for (const s of [-1, 1]) { A(cp, gold, C.cyl(0.06, 0.06, 0.03, 14), [s * 0.26, -0.02, 0.06], [Math.PI / 2, 0, 0]); A(cp, gem, C.sph(0.03, 8, 6), [s * 0.26, -0.02, 0.08]); }
  }
  // neck
  A(body, skin, C.cyl(0.09, 0.11, 0.18, 12), [0, 1.73, 0]);
  // ---- shoulders: pauldrons ride the arm pivots ----
  parts.armL = pivot(-0.42 * build * shoulderW, 1.56, 0); parts.armR = pivot(0.42 * build * shoulderW, 1.56, 0);
  for (const [arm, s] of [[parts.armL, -1], [parts.armR, 1]]) {
    if (heavy) {
      const n = tier >= 2 ? 3 : tier >= 1 ? 2 : 1;
      for (let i = 0; i < n; i++) A(arm, plate, C.sph(0.22 - i * 0.025, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), [s * (0.04 + i * 0.015), 0.04 - i * 0.085, 0], [0, 0, -s * (0.35 + i * 0.15)], [1.12, 0.78, 1.05]);
      A(arm, gold, C.tor(0.215, 0.018, 5, 22), [s * 0.045, 0.03, 0], [Math.PI / 2, -s * 0.35, 0], [1.12, 1.05, 1]);
      if (tier >= 1) A(arm, gold, C.sph(0.04, 8, 6), [s * 0.12, 0.17, 0.0]);
      if (tier >= 2) A(arm, gold, C.cone(0.045, 0.18 + tier * 0.03, 8), [s * 0.11, 0.24, 0], [0, 0, -s * 0.45]);
      if (tier >= 3) { for (let i = 0; i < 3; i++) A(arm, gold, shapeGeo('pw', (q) => { q.moveTo(0, 0); q.quadraticCurveTo(0.04, 0.12, 0.0, 0.26); q.quadraticCurveTo(0.08, 0.14, 0.09, 0.0); q.closePath(); }, 0.018, 0.006), [s * (0.16 + i * 0.04), 0.1 - i * 0.03, -0.06 + i * 0.06], [0, Math.PI / 2, -s * (0.6 + i * 0.25)]); A(arm, gem, C.sph(0.04, 10, 8), [s * 0.1, 0.12, 0.17], [0, 0, 0], [1, 1, 0.6]); }
    } else if (style === 'cleric') {
      A(arm, tmat(plateTex(topC, trimC, tier), { metal: true }), C.sph(0.19, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), [s * 0.03, 0.06, 0], [0, 0, -s * 0.4], [1.1, 0.75, 1.05]);
      A(arm, gold, C.tor(0.185, 0.018, 5, 20), [s * 0.035, 0.05, 0], [Math.PI / 2, -s * 0.4, 0], [1.1, 1.05, 1]);
      if (tier >= 2) A(arm, gem, C.oct(0.03), [s * 0.08, 0.15, 0.1]);
    } else if (style === 'archer') {
      if (s < 0 || tier >= 2) { A(arm, leather, C.sph(0.17, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), [s * 0.03, 0.05, 0], [0, 0, -s * 0.4], [1.1, 0.75, 1.05]); A(arm, gold, C.tor(0.165, 0.012, 4, 18), [s * 0.035, 0.04, 0], [Math.PI / 2, -s * 0.4, 0], [1.1, 1.05, 1]); }
    } else if (look.shoulders && !heavy) A(arm, mat(topC, { metal: true }), C.sph(0.2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), [s * 0.03, 0.05, 0], [0, 0, -s * 0.4], [1.1, 0.78, 1]);
  }
  // ---- arms with elbow pivots and proper hands ----
  const sleeveM = style === 'archer' ? skin : heavy ? plate : style === 'cleric' ? tmat(mailTex(lighten(0x9aa4b0, 0.1))) : tmat(clothTex(npc ? topC : topC, trimC, 0.2, !npc, npc ? 0 : tier));
  const bell = robed || role === 'traveler';
  const gloveM = heavy ? tmat(plateTex(darken(topC, 0.85), trimC, tier), { metal: true }) : style === 'archer' ? darkLeather : style === 'cleric' ? tmat(leatherTex(0xe8e0d0, 0)) : null;
  const forearmSkin = role === 'smith' || role === 'farmer';
  parts.foreL = pivot(0, -0.31, 0); parts.foreR = pivot(0, -0.31, 0);
  for (const [arm, fore, s] of [[parts.armL, parts.foreL, -1], [parts.armR, parts.foreR, 1]]) {
    A(arm, style === 'archer' ? skin : sleeveM, C.cap(0.085, 0.2, 12), [0, -0.15, 0]);
    if (style === 'archer') A(arm, tmat(leatherTex(darken(topC, 0.9), tier)), lathe([[0.09, -0.16], [0.095, 0.02], [0.08, 0.06]], 14)); // short sleeve
    if (heavy) { A(arm, gold, C.sph(0.07, 10, 8), [0, -0.31, 0.02]); A(fore, plate, C.sph(0.085, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.0, -0.03], [-Math.PI / 2 - 0.4, 0, 0], [1, 0.9, 1]); }
    A(fore, forearmSkin || style === 'archer' ? skin : sleeveM, C.cap(0.075, 0.15, 12), [0, -0.12, 0]);
    if (bell) { A(fore, tmat(clothTex(npc ? topC : topC, trimC, 0.22, true, npc ? 0 : tier), { side: THREE.DoubleSide }), lathe([[0.19, -0.3], [0.17, -0.26], [0.11, -0.1], [0.088, 0.04]], 18)); }
    if (role === 'smith' || role === 'farmer') A(fore, sleeveM, lathe([[0.085, -0.02], [0.095, 0.02], [0.09, 0.06]], 12)); // rolled sleeve
    if (heavy) { A(fore, plate, lathe([[0.088, -0.27], [0.105, -0.22], [0.1, -0.06], [0.09, -0.02]], 14)); A(fore, gold, C.tor(0.1, 0.012, 4, 14), [0, -0.24, 0], [Math.PI / 2, 0, 0]); }
    if (style === 'archer') { A(fore, tmat(leatherTex(darken(topC, 0.7), tier)), lathe([[0.085, -0.28], [0.092, -0.22], [0.088, -0.08], [0.08, -0.05]], 14)); A(fore, gold, C.tor(0.09, 0.01, 4, 14), [0, -0.12, 0], [Math.PI / 2, 0, 0]); }
    if (style === 'cleric') A(fore, gold, C.tor(0.088, 0.012, 4, 14), [0, -0.26, 0], [Math.PI / 2, 0, 0]);
    // hand (relaxed fist): palm, knuckle roll, thumb
    const hm = gloveM || skin, hy = -0.32;
    A(fore, hm, C.sph(0.066, 12, 10), [0, hy, 0.0], [0, 0, 0], [0.82, 1.0, 1.05]);
    A(fore, hm, C.cap(0.034, 0.07, 8), [s * -0.008, hy - 0.05, 0.03], [0, 0, Math.PI / 2], [1, 1, 1.1]);
    A(fore, hm, C.cap(0.024, 0.045, 8), [s * -0.045, hy - 0.01, 0.04], [0.4, 0, s * 0.5]);
    if (heavy) A(fore, gold, C.rbox(0.07, 0.025, 0.05, 0.01), [0, hy + 0.01, 0.045]);
    arm.add(fore); body.add(arm);
  }
  // ---- head ----
  parts.head = pivot(0, 2.02, 0);
  const H = parts.head;
  if (look.monster) { // monster bipeds: plain head, monsters.js adds its own features
    H.add(mesh(G.sph(0.29, 26, 20), skin));
    put(H, mesh(G.sph(0.26, 22, 16), skin, 0, -0.1, 0.035)).scale.set(0.86, 0.76, 0.9);
  } else {
    A(H, skin, headGeo(0.29, 0, Math.PI * 2, 0, Math.PI, 28, 22, chin));
    for (const s of [-1, 1]) A(H, skin, C.sph(0.055, 10, 8), [s * 0.275, -0.02, 0.0], [0, 0, 0], [0.45, 1, 0.7], true);
    const irisC = look.eyes ?? [0x2a6ad8, 0x2fa84a, 0xc0482a, 0x8a3ad8, 0xd0a020, 0x20a8b0][seed % 6];
    const eyeShape = role === 'elder' ? 'soft' : heavy || style === 'archer' ? ['sharp', 'round', 'cat'][seed % 3] : ['round', 'soft', 'round', 'cat'][seed % 4];
    const mouth = role === 'elder' || role === 'guard' || role === 'quartermaster' ? 'flat' : ['smile', 'open', 'cat', 'smile', 'flat'][seed % 5];
    const ftex = faceTex(irisC, look.hair ?? 0x4a3020, eyeShape, mouth, fem, lum(skinC) < 0.5).clone();
    ftex.repeat.set(1, 0.25); ftex.offset.set(0, 0.75); ftex.needsUpdate = true;
    const fm = new THREE.MeshToonMaterial({ map: ftex, gradientMap: toonRamp, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const face = new THREE.Mesh(headGeo(0.293, Math.PI / 2 - FACE.L / 2, FACE.L, FACE.th0, FACE.thL, 20, 16, chin), fm);
    face.userData.noOutline = true; face.renderOrder = 1; H.add(face); parts.face = ftex;
    const hairC = look.hair ?? 0x4a3020;
    const hairM = tmat(hairTex(hairC));
    let hs = look.hairStyle ?? (fem ? ['long', 'twin', 'pony', 'braid', 'bob'] : ['spiky', 'messy', 'pony', 'spiky'])[seed % (fem ? 5 : 4)];
    if (npc && role) hs = { elder: 'long', smith: 'messy', quartermaster: 'messy', healer: 'braid', jeweler: 'twin', keeper: 'bob', traveler: 'long', farmer: 'messy', ranger: 'pony', seer: 'long' }[role] || (role === 'guard' ? ['spiky', 'messy', 'pony'][seed % 3] : HAIRSTYLES[(Math.abs((look.hair ?? 0) ^ (topC >> 3)) + seed) % HAIRSTYLES.length]);
    const covered = !!(look.head || look.hood || look.hat);
    const tieM = mat(tier >= 2 ? trimC : [0xd02a2a, 0xffffff, 0x2a6ad8, 0xffc0d8][seed % 4]);
    buildHair(K, H, parts, HAIRSTYLES.includes(hs) ? hs : 'spiky', hairM, covered, tieM);
    if (look.beard) { // full beard from sideburns along the jaw, moustache, longer for elders
      const L = role === 'elder' ? 0.78 : 0.52;
      for (const s of [-1, 1]) {
        A(H, hairM, strandGeo([[s * 0.27, 0.04, 0.03], [s * 0.28, -0.12, 0.09], [s * 0.19, -0.27, 0.19], [s * 0.05, -0.35, 0.24]], 0.075, 0.05, 0.6, 7, 8), undefined, undefined, 1, 'thin');
        A(H, hairM, strandGeo([[0, -0.11, 0.29], [s * 0.07, -0.125, 0.285], [s * 0.15, -0.19, 0.24]], 0.032, 0.012, 0.6, 5, 6), undefined, undefined, 1, 'thin');
      }
      A(H, hairM, strandGeo([[0, -0.22, 0.24], [0, -0.33, 0.25], [0, -L * 0.75, 0.2], [0.02, -L, 0.12]], role === 'elder' ? 0.15 : 0.13, 0.025, 0.55, 9, 9), undefined, undefined, 1, 'thin');
    }
  }
  const hgTier = look.headColor != null ? tier : Math.min(tier, 1);
  if (look.head) headgear(look.head, look.headColor ?? 0x888888, look.trim, hgTier, K, H);
  if (look.hood) headgear('hood', look.top, look.monster ? null : darken(look.top ?? 0x666666, 0.6), npc ? 0 : tier, K, H);
  if (look.hat) headgear(role === 'farmer' ? 'straw' : 'hat', darken(look.top ?? 0x664422, 0.8), look.trim, npc ? 0 : tier, K, H);
  if (role === 'healer' && !look.hat && !look.hood) headgear('scarf', 0xffffff, trimC, 0, K, H);
  if (role === 'jeweler') { for (const s of [-1, 1]) A(H, goldTrim, C.sph(0.025, 8, 6), [s * 0.29, -0.09, 0.01]); }
  if (role === 'keeper') { const gl = mat(0x6a4a2a); for (const s of [-1, 1]) A(H, gl, C.tor(0.06, 0.008, 4, 16), [s * 0.1, 0.0, 0.29], [0, s * 0.25, 0], 1, true); A(H, gl, C.box(0.06, 0.008, 0.008), [0, 0.01, 0.3], [0, 0, 0], 1, true); }
  H.scale.setScalar(look.monster ? 1.05 : 1.32);
  body.add(H);
  if (role === 'elder') { // walking staff
    const st = new THREE.Group(); st.position.set(0, -0.33, 0.04); parts.foreL.add(st);
    A(st, mat(0x6a4a2a), strandGeo([[0, -0.75, 0], [0.01, 0, 0.02], [-0.01, 0.7, 0], [0.08, 0.85, 0], [0.1, 0.72, 0]], 0.03, 0.022, 1, 6, 10), [0, 0, 0], [0, 0, 0]);
    A(st, mat(0x8ad8ff, { emissive: 0x4ac8ff, ei: 1 }), C.ico(0.05, 1), [0.04, 0.78, 0]);
    body.position.z = 0; parts.stoop = true;
  }
  // ---- weapon ----
  if (look.weapon) {
    const w = buildWeapon(look.weapon, look.weaponColor, look.weaponGlow, look.weaponTier);
    if (look.weapon === 'bow') { w.rotation.set(0, Math.PI / 2, 0); parts.foreL.add(w); w.position.set(0, -0.33, 0.05); }
    else {
      // idle grips: sword rests angled down-forward-outward so the blade reads; staff is gripped low and held out from the sleeve
      const k = look.weapon;
      w.position.set(k === 'staff' ? 0.03 : 0, k === 'staff' ? -0.75 : -0.33, 0.04);
      parts.wRest = k === 'sword' || k === 'blade' ? [2.3, 0, -0.55] : k === 'staff' ? [0.08, 0, -0.12] : [0.9, 0, -0.2];
      parts.wAtk = [Math.PI / 2.2, 0, 0]; parts.wPos = k === 'staff' ? -0.75 : -0.33;
      w.rotation.set(...parts.wRest); parts.foreR.add(w); parts.wType = k;
    }
    parts.weapon = w;
    if (look.weaponGlow) {
      const n = 26, geo = new THREE.BufferGeometry(), arr = new Float32Array(n * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: look.weaponGlow, map: sparkleSprite(), size: 0.3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      pts.userData.seed = Math.random() * 10; pts.userData.fx = w.userData.fx; pts.frustumCulled = false; w.add(pts); parts.fx = pts;
    }
  }
  if (look.weapon === 'sword') { // kite shield with painted crest
    const sh = new THREE.Group(), wt = look.weaponTier ?? weaponTier(look.weaponColor);
    const sg = shapeGeo('kite', (q) => { q.moveTo(0, 0.42); q.quadraticCurveTo(0.34, 0.4, 0.32, 0.05); q.quadraticCurveTo(0.28, -0.28, 0, -0.48); q.quadraticCurveTo(-0.28, -0.28, -0.32, 0.05); q.quadraticCurveTo(-0.34, 0.4, 0, 0.42); }, 0.04, 0.025, 16);
    const shC = look.shield ?? darken(topC, 0.85);
    K.add(sh, tmat(shieldTex(shC, trimC, Math.max(tier, wt >= 3 ? 2 : 0)), { metal: true, metalness: 0.35, rough: 0.45 }), sg);
    K.add(sh, gold, C.tor(0.1, 0.018, 5, 18), [0, 0.0, 0.05]);
    K.add(sh, gold, C.sph(0.07, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.0, 0.04], [Math.PI / 2, 0, 0], [1, 0.6, 1]);
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + Math.PI / 6; K.add(sh, gold, C.sph(0.022, 8, 6), [Math.cos(a) * 0.24, Math.sin(a) * 0.24 - 0.03, 0.05]); }
    if (tier >= 2 || wt >= 3) K.add(sh, gem, C.oct(0.045), [0, 0.28, 0.05], [0, 0, 0], [1, 1.3, 0.6]);
    sh.position.set(-0.11, -0.2, 0.0); sh.rotation.y = -Math.PI / 2; sh.scale.setScalar(0.85); parts.foreL.add(sh);
  }
  K.bake();
  const detail = K.detail; if (parts.weapon?.userData.detail) detail.push(...parts.weapon.userData.detail);
  if (look.outline) addOutline(body, detail);
  body.scale.setScalar(look.scale ?? 1);
  if (hero) parts.hero = true;
  parts.seed = (seed * 1.37 + (look.hair ?? 0) % 7) % 10;
  root.userData = { parts, kind: 'humanoid', height: 2.75 * (look.scale ?? 1), body, lod: { detail } };
  return root;
}

// ---------- ANIMATION ----------
// state: {t, moving, atk (0..1 swing progress, 0 = none), dead, bow, cast}. Allocation-free.
const ease = (x) => x * x * (3 - 2 * x);
export function animate(group, st) {
  const { parts, body } = group.userData;
  const t = st.t;
  if (parts.fx) {
    const a = parts.fx.geometry.attributes.position, sd = parts.fx.userData.seed, f = parts.fx.userData.fx || { y0: 0.2, len: 1, r: 0.12 };
    for (let i = 0; i < a.count; i++) { const k = (t * 0.7 + i / a.count + sd) % 1; const ang = i * 2.4 + t * 2.5; const rr = f.r * (0.6 + 0.6 * Math.sin(i * 1.7 + t)); a.setXYZ(i, Math.cos(ang) * rr, f.y0 + k * f.len, Math.sin(ang) * rr); }
    a.needsUpdate = true; parts.fx.material.opacity = 0.65 + Math.sin(t * 7) * 0.3; parts.fx.material.size = 0.22 + Math.sin(t * 5.3) * 0.08;
  }
  if (parts.weapon?.userData.halo) parts.weapon.userData.halo.material.opacity = 0.4 + Math.sin(t * 4) * 0.15;
  const mv = st.moving;
  if (parts.cape) {
    parts.cape.rotation.x = 0.08 + (mv ? 0.4 + Math.sin(t * 10) * 0.07 : Math.sin(t * 1.5) * 0.04 + 0.02); parts.cape.rotation.z = Math.sin(t * 1.1) * 0.03;
    if (parts.capeLow) { parts.capeLow.rotation.x = mv ? 0.3 + Math.sin(t * 10 - 1.2) * 0.14 : Math.sin(t * 1.5 - 0.9) * 0.07 + 0.03 + (st.hit > 0 ? st.hit * 0.3 : 0); parts.capeLow.rotation.z = Math.sin(t * 1.3 - 0.6) * 0.05; }
  }
  if (parts.scarf) { parts.scarf.rotation.x = (mv ? 0.9 + Math.sin(t * 13) * 0.15 : 0.1 + Math.sin(t * 1.7) * 0.08); parts.scarf.rotation.z = Math.sin(t * 2.3) * 0.12; }
  if (parts.halo) { parts.halo.rotation.z = t * 0.4; parts.halo.position.y = (parts.halo.userData.y0 ??= parts.halo.position.y) + Math.sin(t * 1.6) * 0.03; }
  if (parts.face) { // rows: 0.75 open, 0.5 blink, 0.25 angry (attacking), 0 hurt
    const b = (t * 0.83 + parts.seed * 1.9) % 4.2;
    parts.face.offset.y = st.dead || st.hit > 0.25 ? 0 : st.atk > 0.12 && st.atk < 0.85 ? 0.25 : b < 0.13 || (b > 0.3 && b < 0.4 && parts.seed > 6) ? 0.5 : 0.75;
  }
  if (st.dead) {
    if (parts.hero) { // knocked onto the back: stagger, topple with arms flung out, settle with a small bounce
      const d = (parts.deadT = (parts.deadT || 0) + 1); // frames since death
      const k = Math.min(1, d / 22), fall = k * k;
      body.rotation.set(-1.5 * fall + (k >= 1 ? Math.sin(Math.min(1, (d - 22) / 8) * Math.PI) * 0.06 : 0), 0, 0.12 * fall);
      body.position.y = 0.05 * Math.sin(k * Math.PI) + 0.24 * fall;
      parts.armL.rotation.set(-0.6 * k, 0, -1.3 * k); parts.armR.rotation.set(-0.6 * k, 0, 1.3 * k);
      parts.foreL.rotation.x = -0.4 * k; parts.foreR.rotation.x = -0.4 * k;
      parts.legL.rotation.set(-0.25 * k, 0, -0.12 * k); parts.legR.rotation.set(0.1 * k, 0, 0.15 * k);
      parts.head.rotation.set(0.3 * k, 0.5 * k, 0);
      if (parts.weapon && parts.wRest) parts.weapon.rotation.set(parts.wRest[0], parts.wRest[1], parts.wRest[2]);
      return;
    }
    body.rotation.z = Math.min(Math.PI / 2, body.rotation.z + 0.15); body.position.y = Math.max(-0.3, body.position.y - 0.02); return;
  }
  if (parts.deadT) { parts.deadT = 0; if (parts.legL) { parts.legL.rotation.z = 0; parts.legR.rotation.z = 0; } }
  body.rotation.z = 0;
  const hero = parts.hero;
  const sw = mv ? Math.sin(t * 10) : 0;
  if (parts.legL) { parts.legL.rotation.x = sw * 0.7; parts.legR.rotation.x = -sw * 0.7; if (parts.hero) { const ws = mv ? 0 : Math.sin(t * 0.8) * 0.02; parts.legL.rotation.z = mv ? 0 : -0.07 + ws; parts.legR.rotation.z = mv ? 0 : 0.07 + ws; } }
  const breath = Math.sin(t * 2.2);
  if (parts.armL) {
    parts.armL.rotation.x = -sw * 0.5; parts.armR.rotation.x = sw * 0.5;
    if (hero) { // idle arm sway, slight outward rest pose, soft elbows
      parts.armL.rotation.z = -0.1 - breath * 0.025; parts.armR.rotation.z = 0.1 + breath * 0.025;
      if (!mv) { parts.armL.rotation.x = Math.sin(t * 1.3) * 0.04; parts.armR.rotation.x = -Math.sin(t * 1.3 + 0.5) * 0.04; }
      parts.foreL.rotation.x = -0.18 - (mv ? Math.max(0, -sw) * 0.5 : 0); parts.foreR.rotation.x = -0.25 - (mv ? Math.max(0, sw) * 0.5 : 0);
    }
  }
  parts.legs?.forEach((l, i) => { l.rotation.x = mv ? Math.sin(t * 12 + (i % 2) * Math.PI + (i > 3 ? 1 : 0)) * 0.6 : 0; });
  if (parts.wingL) { const f = Math.sin(t * (mv ? 14 : 6)) * 0.6; parts.wingL.rotation.z = f; parts.wingR.rotation.z = -f; }
  if (parts.float) body.position.y = 0.4 + Math.sin(t * 2.5) * 0.15;
  else body.position.y = mv ? Math.abs(Math.sin(t * 10)) * 0.07 : breath * 0.012;
  if (hero) {
    body.rotation.y = mv ? Math.sin(t * 10) * 0.08 : 0.06 + Math.sin(t * 0.8) * 0.02; // slight three-quarter idle stance
    body.position.x = mv ? 0 : Math.sin(t * 0.8) * 0.015;
    body.rotation.x = mv ? 0.08 : (parts.stoop ? 0.1 : 0);
    parts.head.rotation.y = mv ? -Math.sin(t * 10) * 0.06 : Math.sin(t * 0.7) * 0.12;
    parts.head.rotation.x = mv ? -0.04 : Math.sin(t * 0.9) * 0.03 - breath * 0.015;
    parts.head.rotation.z = mv ? 0 : Math.sin(t * 0.5) * 0.04;
    const tl = parts.tails;
    if (tl) for (let i = 0; i < tl.length; i++) { const p = tl[i]; p.rotation.x = (mv ? 0.55 + Math.sin(t * 10 + i) * 0.12 : Math.sin(t * 1.8 + i) * 0.06) + body.rotation.x; p.rotation.z = Math.sin(t * (mv ? 10 : 1.4) + i * 1.3) * (mv ? 0.1 : 0.05); }
  }
  if (st.atk > 0) {
    const p = st.atk; // 0..1: wind-up -> strike -> follow-through
    const swing = Math.sin(p * Math.PI);
    if (hero && !st.bow && !st.cast && parts.armR) {
      const up = p < 0.35 ? ease(p / 0.35) : 0, down = p >= 0.35 ? ease(Math.min(1, (p - 0.35) / 0.25)) : 0, rec = p > 0.6 ? ease((p - 0.6) / 0.4) : 0;
      parts.armR.rotation.x = (-2.7 * up) + (p >= 0.35 ? -2.7 + 3.2 * down : 0) * (1 - rec);
      parts.armR.rotation.z = 0.1 + swing * 0.25;
      parts.foreR.rotation.x = -0.9 * up - (p >= 0.35 ? 0.9 * (1 - down) : 0) - 0.25;
      parts.armL.rotation.x = -0.6 * swing; parts.foreL.rotation.x = -0.9 * swing;
      body.rotation.y = (p < 0.35 ? up * 0.35 : 0.35 - down * 0.7 * (1 - rec)) ;
      body.rotation.x = p >= 0.35 ? down * 0.15 * (1 - rec) : -0.05 * up;
    } else {
      if (parts.armR) { parts.armR.rotation.x = -swing * 2.2; parts.armR.rotation.z = swing * 0.3; }
      if (st.bow && parts.armL) { parts.armL.rotation.x = -1.5; parts.armL.rotation.z = 0; parts.armR.rotation.x = -1.45 + swing * 0.2; parts.armR.rotation.z = 0.25; if (hero) { parts.foreL.rotation.x = 0; parts.foreR.rotation.x = -1.6 - swing * 0.4; body.rotation.y = -0.35; } }
      if (st.cast && parts.armL) { parts.armL.rotation.x = -swing * 1.8; parts.armR.rotation.x = -swing * 2.0; if (hero) { parts.foreL.rotation.x = -0.4 * swing; parts.foreR.rotation.x = -0.3 * swing; parts.armL.rotation.z = -0.3 * swing; body.rotation.x = -0.06 * swing; } }
    }
    if (!parts.humanoid && !hero && parts.head) parts.head.rotation.x = swing * 0.5;
    if (hero) parts.head.rotation.x = -0.08 * swing;
  } else if (parts.armR && !hero) parts.armR.rotation.z = 0;
  if (!st.atk && parts.head && !parts.humanoid && !hero) parts.head.rotation.x = 0;
  if (hero && parts.wRest) { // blend weapon from its resting grip to the swing grip
    const w = parts.weapon, r = parts.wRest, a = parts.wAtk, wt = st.atk > 0 && parts.wType !== 'staff' ? Math.min(1, st.atk * 6, (1 - st.atk) * 5) : 0;
    w.rotation.set(r[0] + (a[0] - r[0]) * wt, r[1] + (a[1] - r[1]) * wt, r[2] + (a[2] - r[2]) * wt);
  }
  const h = st.hit > 0 ? Math.min(1, st.hit) : 0;
  if (h > 0) { // hit-react: quick flinch backward, head snaps, arms jerk out (amount eases out as the timer runs down)
    const f = Math.sin(h * Math.PI * 0.5) * (0.85 + 0.15 * Math.sin(t * 40));
    if (hero) { // hero pose is rebuilt every frame, so offsets are safe to add
      body.rotation.x -= 0.22 * f; body.position.z = -0.06 * f;
      parts.head.rotation.x -= 0.3 * f;
      parts.armL.rotation.z -= 0.35 * f; parts.armR.rotation.z += 0.35 * f; parts.armL.rotation.x -= 0.25 * f;
    } else { body.rotation.x = -0.15 * f; body.position.z = -0.08 * f; body.scale.y = (body.userData.sy ??= body.scale.y) * (1 - 0.08 * f); }
    parts.flinch = true;
  } else if (parts.flinch) { parts.flinch = false; body.position.z = 0; if (!hero) body.rotation.x = 0; if (body.userData.sy) body.scale.y = body.userData.sy; }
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
