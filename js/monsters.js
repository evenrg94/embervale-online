// Embervale Online - monster models. Owned by the monster artist.
// Everything is procedural. Each monster type is built once into a template whose static parts are merged
// per material (one draw call per material per animated pivot), then cloned for every spawn.
import * as THREE from 'three';
import { mat, addOutline, G, mesh, put, pivot, darken, lighten, lathe, toonRamp, tmat, paint, css } from './models.js';

// ---------- caches ----------
const gcache = new Map();
const gk = (key, fn) => { let g = gcache.get(key); if (!g) { g = fn(); gcache.set(key, g); } return g; };
const Q = new Proxy({}, { get: (_, k) => (...a) => gk(k + ':' + a.join(','), () => G[k](...a)) }); // cached G.*
const L = (pts, segs = 16) => gk('L' + segs + JSON.stringify(pts), () => lathe(pts, segs));
const mcache = new Map();
// toon material, own cache. o: {map, emap, emissive, ei, opacity, side, flat, add, pulse}
function tm(color, o = {}) {
  const key = color + JSON.stringify(o, (k, v) => (v && v.isTexture ? v.uuid : v));
  let m = mcache.get(key);
  if (!m) {
    m = new THREE.MeshToonMaterial({ color, gradientMap: toonRamp });
    if (o.flat) m.flatShading = true; // honoured by the shader even though toon lacks the ctor option
    if (o.map) m.map = o.map;
    if (o.emissive != null) { m.emissive = new THREE.Color(o.emissive); m.emissiveIntensity = o.ei ?? 1; }
    if (o.emap) m.emissiveMap = o.emap;
    if (o.opacity != null) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = o.opacity > 0.7; }
    if (o.side) m.side = o.side;
    if (o.add) { m.transparent = true; m.blending = THREE.AdditiveBlending; m.depthWrite = false; }
    if (o.pulse) m.userData.pulse = { base: m.emissiveIntensity, amp: o.pulse[0], spd: o.pulse[1] };
    mcache.set(key, m);
  }
  return m;
}
const gl = (color, ei = 1.0) => tm(0x000000, { emissive: color, ei }); // pure emissive keeps the hue saturated
const DS = THREE.DoubleSide;
const R = (seed) => { let x = (seed * 9301 + 49297) % 233280 || 1; return () => (x = (x * 16807) % 2147483647) / 2147483647; };

// ---------- placement helpers ----------
function P(parent, geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.scale.set(sx, sy, sz); o.castShadow = true; parent.add(o); return o;
}
const N = (o) => { o.userData.noOutline = true; return o; }; // no ink outline (small/decal parts)
function pv(parent, x, y, z, part) { const g = new THREE.Group(); g.position.set(x, y, z); g.userData.pivot = true; if (part) g.userData.part = part; parent.add(g); return g; }
function grp(parent, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.set(rx, ry, rz); g.scale.setScalar(s); parent.add(g); return g; }
const _up = new THREE.Vector3(0, 1, 0);
// cylinder from a to b (radius r1 at a, r2 at b)
function seg(parent, a, b, r1, r2, m, sides = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
  const o = P(parent, Q.cyl(+r2.toFixed(3), +r1.toFixed(3), +len.toFixed(2), sides), m);
  o.position.copy(A).add(B).multiplyScalar(0.5); o.quaternion.setFromUnitVectors(_up, d.normalize()); return o;
}
// tapered horn/spike grown along +Y from the origin, bent toward -Z (bend) and +X (twist)
function hornGeo(r, len, bend = 0.4, twist = 0, segs = 8) {
  return gk(`horn${r},${len},${bend},${twist},${segs}`, () => {
    const g = new THREE.ConeGeometry(r, len, segs, 6); g.translate(0, len / 2, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) / len; p.setZ(i, p.getZ(i) - bend * len * y * y); p.setX(i, p.getX(i) + twist * len * y * y); }
    g.computeVertexNormals(); return g;
  });
}
// faceted rock chunk with smooth normals (clean outline) - use with flat-shaded material
function rockGeo(r, seed = 1, detail = 1, sx = 1, sy = 1, sz = 1) {
  return gk(`rock${r},${seed},${detail},${sx},${sy},${sz}`, () => {
    const src = new THREE.IcosahedronGeometry(1, detail), p = src.attributes.position, map = new Map(), pos = [], idx = [];
    for (let i = 0; i < p.count; i++) {
      const k = p.getX(i).toFixed(3) + ',' + p.getY(i).toFixed(3) + ',' + p.getZ(i).toFixed(3);
      let j = map.get(k); if (j === undefined) { j = pos.length / 3; map.set(k, j); pos.push(p.getX(i), p.getY(i), p.getZ(i)); } idx.push(j);
    }
    const rnd = R(seed * 97 + 13), uv = [];
    for (let j = 0; j < pos.length; j += 3) { const f = r * (0.84 + rnd() * 0.28); pos[j] *= f * sx; pos[j + 1] *= f * sy; pos[j + 2] *= f * sz; uv.push(pos[j] * 0.8 + pos[j + 2] * 0.5, pos[j + 1] * 0.8 + pos[j + 2] * 0.3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    g.computeVertexNormals(); return g;
  });
}
// tube along points (cached)
function tubeGeo(key, pts, r, tseg = 16, rseg = 6, taper = 0) {
  return gk('tube' + key, () => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const g = new THREE.TubeGeometry(curve, tseg, r, rseg, false);
    if (taper) { const p = g.attributes.position; for (let i = 0; i <= tseg; i++) { const c = curve.getPointAt(i / tseg), k = 1 - taper * (i / tseg); for (let j = 0; j <= rseg; j++) { const vi = i * (rseg + 1) + j; p.setXYZ(vi, c.x + (p.getX(vi) - c.x) * k, c.y + (p.getY(vi) - c.y) * k, c.z + (p.getZ(vi) - c.z) * k); } } g.computeVertexNormals(); }
    return g;
  });
}
// flat shape (x right, y = backward after laying flat) -> horizontal geometry in XZ plane
function shapeGeo(key, pts, flat = true) {
  return gk('shape' + key, () => {
    const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) { const q = pts[i]; if (q.length === 4) s.quadraticCurveTo(q[0], q[1], q[2], q[3]); else s.lineTo(q[0], q[1]); }
    const g = new THREE.ShapeGeometry(s, 10); if (flat) g.rotateX(Math.PI / 2); return g;
  });
}
// tattered cloth panel hanging down from y=0, width w, length h, curved around z
function clothGeo(w, h, tatter = 0.12, curve = 0.12, seed = 1) {
  return gk(`cloth${w},${h},${tatter},${curve},${seed}`, () => {
    const g = new THREE.PlaneGeometry(w, h, 8, 8), p = g.attributes.position, rnd = R(seed);
    const cut = []; for (let i = 0; i <= 8; i++) cut.push(i % 2 ? rnd() * tatter * h + tatter * h * 0.4 : rnd() * tatter * h * 0.3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), t = (h / 2 - y) / h, col = Math.round((x / w + 0.5) * 8);
      p.setX(i, x * (1 + t * 0.35)); p.setZ(i, -Math.cos((x / w) * Math.PI) * curve - t * t * 0.12 + Math.sin(x * 11 + t * 5) * 0.03 * t);
      if (t > 0.99) p.setY(i, y + cut[col]);
    }
    g.translate(0, -h / 2, 0); g.computeVertexNormals(); return g;
  });
}

// ---------- painted textures ----------
function rep(t) { if (t.wrapT !== THREE.RepeatWrapping) { t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; } return t; }
const furTex = (base, dark = 0.72, light = 0.22) => rep(paint(`mfur${base}${dark}${light}`, 128, 128, (x, w, h) => {
  x.fillStyle = css(base); x.fillRect(0, 0, w, h); const r = R(7); x.lineWidth = 1.6; x.lineCap = 'round';
  for (let i = 0; i < 700; i++) { const px = r() * w, py = r() * h; x.strokeStyle = r() < 0.55 ? css(base, dark) : css(lighten(base, light)); x.globalAlpha = 0.55; x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + 2, py + 4, px + (r() - 0.5) * 4, py + 6 + r() * 6); x.stroke(); }
  x.globalAlpha = 1;
}));
const spotTex = (base, spot) => rep(paint(`mspot${base}${spot}`, 128, 128, (x, w, h) => {
  x.drawImage(furTex(base).image, 0, 0); const r = R(3); x.fillStyle = css(spot);
  for (let i = 0; i < 26; i++) { const px = r() * w, py = r() * h, s = 3 + r() * 5; x.globalAlpha = 0.85; x.beginPath(); x.ellipse(px, py, s, s * (0.7 + r() * 0.5), r() * 3, 0, 7); x.fill(); }
  x.globalAlpha = 1;
}));
function crackLines(seed, w, h) { const r = R(seed), lines = []; for (let i = 0; i < 9; i++) { let px = r() * w, py = r() * h; const l = [[px, py]]; for (let k = 0; k < 6; k++) { px += (r() - 0.5) * 34; py += (r() - 0.3) * 26; l.push([px, py]); } lines.push(l); } return lines; }
function drawCracks(x, lines, wid) { x.lineJoin = 'round'; x.lineCap = 'round'; for (const l of lines) { x.lineWidth = wid; x.beginPath(); l.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); } }
const stoneTex = (base, seed = 5) => rep(paint(`mstone${base}${seed}`, 128, 128, (x, w, h) => {
  x.fillStyle = css(base); x.fillRect(0, 0, w, h); const r = R(seed + 1);
  for (let i = 0; i < 60; i++) { x.fillStyle = r() < 0.5 ? css(base, 0.78) : css(lighten(base, 0.18)); x.globalAlpha = 0.45; x.beginPath(); x.arc(r() * w, r() * h, 3 + r() * 9, 0, 7); x.fill(); }
  x.globalAlpha = 1; x.strokeStyle = css(base, 0.35); drawCracks(x, crackLines(seed, w, h), 5);
}));
const crackTex = (seed = 5, k = 1) => rep(paint(`mcrack${seed}_${k}`, 128, 128, (x, w, h) => {
  x.fillStyle = '#000'; x.fillRect(0, 0, w, h); const lines = crackLines(seed, w, h);
  x.strokeStyle = '#8a4410'; drawCracks(x, lines, 8 * k); x.strokeStyle = '#fff'; drawCracks(x, lines, 3.5 * k);
}));
const barkTex = (base) => rep(paint(`mbark${base}`, 128, 128, (x, w, h) => {
  x.fillStyle = css(base); x.fillRect(0, 0, w, h); const r = R(11);
  for (let i = 0; i < 26; i++) { const px = r() * w; x.strokeStyle = r() < 0.6 ? css(base, 0.6) : css(lighten(base, 0.2)); x.lineWidth = 1.5 + r() * 2.5; x.beginPath(); x.moveTo(px, 0); for (let y = 0; y <= h; y += 16) x.lineTo(px + Math.sin(y * 0.08 + i) * 4, y); x.stroke(); }
  for (let i = 0; i < 4; i++) { const px = r() * w, py = r() * h; x.strokeStyle = css(base, 0.45); x.lineWidth = 2; x.beginPath(); x.ellipse(px, py, 5, 8, 0, 0, 7); x.stroke(); }
}));
const scaleTex = (base, key = '') => rep(paint(`mscale${base}${key}`, 128, 128, (x, w, h) => {
  x.fillStyle = css(base); x.fillRect(0, 0, w, h);
  for (let row = 0; row < 12; row++) for (let i = 0; i < 9; i++) { const cx = i * 16 + (row % 2) * 8, cy = row * 11; const g = x.createRadialGradient(cx, cy - 3, 1, cx, cy, 10); g.addColorStop(0, css(lighten(base, 0.22))); g.addColorStop(1, css(base, 0.8)); x.fillStyle = g; x.beginPath(); x.arc(cx, cy, 9, 0, Math.PI); x.fill(); x.strokeStyle = css(base, 0.55); x.lineWidth = 1.2; x.stroke(); }
}));
const plateTexM = (base, trim, key = '') => rep(paint(`mplate${base}${trim}${key}`, 128, 128, (x, w, h) => {
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(lighten(base, 0.3))); g.addColorStop(0.45, css(base)); g.addColorStop(1, css(base, 0.6)); x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.strokeStyle = css(lighten(trim, 0.4)); x.globalAlpha = 0.5; x.lineWidth = 1.5;
  for (let i = 0; i < 4; i++) { x.beginPath(); const cx = i * 32 + 16; x.moveTo(cx, 30); x.quadraticCurveTo(cx + 12, 50, cx, 70); x.quadraticCurveTo(cx - 12, 90, cx, 108); x.stroke(); x.beginPath(); x.arc(cx, 70, 5, 0, 7); x.stroke(); }
  x.globalAlpha = 1; x.fillStyle = css(trim); x.fillRect(0, 0, w, 7); x.fillRect(0, h - 7, w, 7); x.fillStyle = css(lighten(trim, 0.5)); x.fillRect(0, 2, w, 2);
}));
const leatherTexM = (base) => rep(paint(`mleather${base}`, 64, 64, (x, w, h) => {
  x.fillStyle = css(base); x.fillRect(0, 0, w, h); const r = R(17);
  for (let i = 0; i < 80; i++) { x.fillStyle = r() < 0.5 ? css(base, 0.82) : css(lighten(base, 0.12)); x.fillRect(r() * w, r() * h, 2 + r() * 4, 1 + r() * 2); }
  x.strokeStyle = css(lighten(base, 0.35)); x.setLineDash([3, 3]); x.lineWidth = 1; x.strokeRect(4, 4, w - 8, h - 8);
}));
const runeTex = (seed = 1) => rep(paint(`mrune${seed}`, 128, 128, (x, w, h) => {
  x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.strokeStyle = '#fff'; x.lineWidth = 3; x.lineCap = 'round'; const r = R(seed);
  for (let row = 0; row < 4; row++) for (let i = 0; i < 4; i++) { const cx = i * 32 + 16, cy = row * 32 + 16; x.beginPath(); x.moveTo(cx, cy - 10); x.lineTo(cx, cy + 10); const k = Math.floor(r() * 4); if (k === 0) { x.moveTo(cx, cy - 4); x.lineTo(cx + 8, cy - 10); } if (k === 1) { x.moveTo(cx - 8, cy); x.lineTo(cx + 8, cy); } if (k === 2) { x.moveTo(cx, cy); x.lineTo(cx - 8, cy + 8); x.moveTo(cx, cy - 6); x.lineTo(cx + 7, cy - 1); } if (k === 3) { x.arc(cx, cy, 7, 0, 4); } x.stroke(); }
}));
const glowDot = () => paint('mglowdot', 64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
const pmCache = new Map();
// additive glowing particles (static positions; optional slow spin about Y)
function sparks(parent, n, box, color, size, seed = 1, spin = 0) {
  const geo = gk(`spk${n},${box},${seed}`, () => { const r = R(seed), arr = new Float32Array(n * 3); for (let i = 0; i < n; i++) arr.set([(r() - 0.5) * box[0] + (box[3] || 0), r() * box[1] + (box[4] || 0), (r() - 0.5) * box[2] + (box[5] || 0)], i * 3); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(arr, 3)); g.computeBoundingSphere(); return g; });
  const k = color + ',' + size; if (!pmCache.has(k)) pmCache.set(k, new THREE.PointsMaterial({ color, map: glowDot(), size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  const p = new THREE.Points(geo, pmCache.get(k)); p.userData.spin = spin; p.raycast = () => {}; parent.add(p); return p;
}

// ---------- eyes ----------
function cuteEyes(parent, x, y, z, sc = 1, col = 0x1a1010, ry = 0.3) {
  const w = tm(0xffffff), iris = tm(col), irisL = tm(lighten(col, 0.35)), hi = tm(0xffffff, { emissive: 0xffffff, ei: 1 });
  for (const s of [-1, 1]) {
    const e = grp(parent, s * x, y, z, 0, s * ry, 0, sc);
    N(P(e, Q.sph(0.07, 14, 12), w, 0, 0, 0, 0, 0, 0, 0.9, 1.25, 0.45));
    N(P(e, Q.sph(0.052, 12, 10), iris, 0, -0.01, 0.018, 0, 0, 0, 0.9, 1.2, 0.4));
    N(P(e, Q.sph(0.03, 10, 8), irisL, 0, -0.03, 0.03, 0, 0, 0, 0.9, 0.7, 0.4));
    N(P(e, Q.sph(0.018, 8, 6), hi, s * 0.016, 0.03, 0.045));
    N(P(e, Q.sph(0.009, 6, 4), hi, -s * 0.02, -0.035, 0.045));
  }
}
// angry glowing slit eyes
function slitEyes(parent, x, y, z, r, m, tilt = 0.35, sy = 0.45) {
  for (const s of [-1, 1]) N(P(parent, Q.sph(r, 10, 8), m, s * x, y, z, 0, s * 0.3, -s * tilt, 1.3, sy, 0.5));
}

// ---------- one draw call per monster ----------
// Every static piece is merged into ONE skinned mesh per monster (pivots become bones), drawn with ONE shared
// material for all monster types: colours live in vertex colours, painted textures in a shared atlas
// (per-vertex tile offsets), emission + pulse in a vertex attribute. Ink outlines are a second merged skinned
// mesh with one shared material, listed in root.userData.lod.detail so the game can drop them at distance.
const AT = { cols: 16, rows: 8, T: 128, map: new Map(), n: 0, tex: null };
function atlas() {
  if (AT.tex) return AT;
  const c = document.createElement('canvas'); c.width = AT.cols * AT.T; c.height = AT.rows * AT.T;
  AT.ctx = c.getContext('2d'); AT.ctx.fillStyle = '#fff'; AT.ctx.fillRect(0, 0, AT.T, AT.T); AT.n = 1;
  AT.tex = new THREE.CanvasTexture(c); AT.tex.colorSpace = THREE.SRGBColorSpace; AT.tex.anisotropy = 4;
  return AT;
}
function tileOf(tex) {
  atlas();
  const white = [0, 1 - 1 / AT.rows];
  if (!tex || !tex.image) return white;
  let t = AT.map.get(tex.uuid);
  if (!t) {
    const i = AT.n; if (i >= AT.cols * AT.rows) { console.warn('monster atlas full'); return white; }
    AT.n++; const tx = i % AT.cols, ty = Math.floor(i / AT.cols);
    AT.ctx.drawImage(tex.image, tx * AT.T, ty * AT.T, AT.T, AT.T); AT.tex.needsUpdate = true;
    t = [tx / AT.cols, 1 - (ty + 1) / AT.rows]; AT.map.set(tex.uuid, t);
  }
  return t;
}
const U = { uTime: { value: 0 }, uTile: { value: new THREE.Vector2(1 / 16, 1 / 8) } };
let MAIN = null, OUTL = null;
const BOOST1 = { value: 1 };
// shared main material; a boss may get a private copy with its own uBoost (emissive multiplier, e.g. enrage)
function mainMat(boost) {
  if (MAIN && !boost) return MAIN;
  const M = new THREE.MeshToonMaterial({ color: 0xffffff, map: atlas().tex, gradientMap: toonRamp, vertexColors: true });
  const ub = boost || BOOST1; if (!boost) MAIN = M;
  M.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U); sh.uniforms.uBoost = ub;
    sh.vertexShader = 'attribute vec4 aTile;\nattribute vec4 aEmis;\nvarying vec4 vTile;\nvarying vec4 vEmis;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vTile = aTile; vEmis = aEmis;');
    sh.fragmentShader = 'uniform float uTime;\nuniform float uBoost;\nuniform vec2 uTile;\nvarying vec4 vTile;\nvarying vec4 vEmis;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', 'vec2 fu = fract(vMapUv); vec2 gx = dFdx(vMapUv) * uTile, gy = dFdy(vMapUv) * uTile; vec2 tu = (0.02 + fu * 0.96) * uTile;\n  diffuseColor *= textureGrad(map, vTile.xy + tu, gx, gy);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = vEmis.rgb * textureGrad(map, vTile.zw + tu, gx, gy).rgb * (1.0 + vEmis.w * sin(uTime * 2.5)) * uBoost;');
  };
  M.customProgramCacheKey = () => 'emberMonsterMain';
  return M;
}
function outlineMat() {
  if (OUTL) return OUTL;
  OUTL = new THREE.MeshBasicMaterial({ side: THREE.BackSide, toneMapped: false });
  OUTL.color.setRGB(0.07, 0.04, 0.03, THREE.SRGBColorSpace);
  OUTL.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += normalize(objectNormal) * 0.03;'); };
  OUTL.customProgramCacheKey = () => 'emberMonsterOutline';
  return OUTL;
}
const flatCache = new WeakMap();
function flatGeo(g) { let f = flatCache.get(g); if (!f) { f = g.index ? g.toNonIndexed() : g.clone(); f.computeVertexNormals(); flatCache.set(g, f); } return f; }
const _v = new THREE.Vector3(), _nm = new THREE.Matrix3(), _s = new THREE.Vector3();
function mergeSk(list, full) {
  let nv = 0, ni = 0;
  for (const { g } of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), skI = new Uint16Array(nv * 4), skW = new Float32Array(nv * 4), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const uv = full && new Float32Array(nv * 2), col = full && new Float32Array(nv * 3), tile = full && new Float32Array(nv * 4), emis = full && new Float32Array(nv * 4);
  let vo = 0, io = 0;
  for (const it of list) {
    const { g, m, bi } = it, Pa = g.attributes.position, Na = g.attributes.normal, Ua = g.attributes.uv, sg = it.flip ? -1 : 1; _nm.getNormalMatrix(m);
    for (let i = 0; i < Pa.count; i++) {
      const k = vo + i;
      _v.fromBufferAttribute(Pa, i).applyMatrix4(m); pos[k * 3] = _v.x; pos[k * 3 + 1] = _v.y; pos[k * 3 + 2] = _v.z;
      if (Na) { _v.fromBufferAttribute(Na, i).applyMatrix3(_nm).normalize().multiplyScalar(sg); nor[k * 3] = _v.x; nor[k * 3 + 1] = _v.y; nor[k * 3 + 2] = _v.z; }
      skI[k * 4] = bi; skW[k * 4] = 1;
      if (full) {
        if (Ua) { uv[k * 2] = Ua.getX(i); uv[k * 2 + 1] = Ua.getY(i); }
        col[k * 3] = it.col.r; col[k * 3 + 1] = it.col.g; col[k * 3 + 2] = it.col.b;
        tile.set(it.tile, k * 4); emis.set(it.emis, k * 4);
      }
    }
    const flip = (m.determinant() < 0) !== !!it.flip, n = g.index ? g.index.count : Pa.count, I = g.index;
    for (let i = 0; i < n; i += 3) {
      const a = I ? I.getX(i) : i, b = I ? I.getX(i + 1) : i + 1, c = I ? I.getX(i + 2) : i + 2;
      idx[io++] = vo + a; if (flip) { idx[io++] = vo + c; idx[io++] = vo + b; } else { idx[io++] = vo + b; idx[io++] = vo + c; }
    }
    vo += Pa.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skI, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(skW, 4));
  if (full) { g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aTile', new THREE.BufferAttribute(tile, 4)); g.setAttribute('aEmis', new THREE.BufferAttribute(emis, 4)); }
  g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); return g;
}
const noRay = () => {};
let GLOWSH = null;
function glowShellMat() { if (!GLOWSH) GLOWSH = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }); return GLOWSH; }
// one shared additive point-sprite material: per-vertex colour, size and spin (about the original emitter centre)
const PU = { uTime: U.uTime, uScale: { value: 400 }, map: { value: null } };
let PMAT = null;
function pointsMat() {
  if (PMAT) return PMAT;
  PU.map.value = glowDot();
  PMAT = new THREE.ShaderMaterial({ uniforms: PU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'uniform float uTime; uniform float uScale; attribute vec3 aCenter; attribute float aSpin; attribute float aSize; attribute vec3 color; varying vec3 vC;\nvoid main(){ vec3 p = position - aCenter; float a = uTime * aSpin; float c = cos(a), s = sin(a); p.xz = mat2(c, -s, s, c) * p.xz; p += aCenter;\n vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = aSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; vC = color; }',
    fragmentShader: 'uniform sampler2D map; varying vec3 vC; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC * t.rgb, t.a); }' });
  return PMAT;
}
// merge every Points emitter of a monster into ONE Points per bone (normally one per monster); none on Low quality
function mergePoints(body, keep) {
  const groups = new Map(), all = [];
  body.traverse((o) => { if (o.isPoints) all.push(o); });
  const boneOf = (o) => { let q = o.parent; while (q && !(q.userData.boneIndex >= 0)) q = q.parent; return q || body; };
  for (const o of all) { o.parent.remove(o); if (!keep) continue; const b = boneOf(o); if (!groups.has(b)) groups.set(b, []); groups.get(b).push(o); }
  const inv = new THREE.Matrix4(), mm = new THREE.Matrix4(), v = new THREE.Vector3();
  for (const [b, list] of groups) {
    inv.copy(b.matrixWorld).invert(); let n = 0; list.forEach((o) => { n += o.geometry.attributes.position.count; });
    const pos = new Float32Array(n * 3), cen = new Float32Array(n * 3), col = new Float32Array(n * 3), spin = new Float32Array(n), size = new Float32Array(n); let k = 0;
    for (const o of list) {
      mm.multiplyMatrices(inv, o.matrixWorld); const c0 = new THREE.Vector3().applyMatrix4(mm), A = o.geometry.attributes.position, m = o.material;
      for (let i = 0; i < A.count; i++, k++) { v.fromBufferAttribute(A, i).applyMatrix4(mm); pos.set([v.x, v.y, v.z], k * 3); cen.set([c0.x, c0.y, c0.z], k * 3); col.set([m.color.r, m.color.g, m.color.b], k * 3); spin[k] = o.userData.spin || 0; size[k] = m.size; }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aCenter', new THREE.BufferAttribute(cen, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aSpin', new THREE.BufferAttribute(spin, 1)); g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.computeBoundingSphere(); g.boundingSphere.radius += 0.5;
    const P0 = new THREE.Points(g, pointsMat()); P0.raycast = noRay; P0.userData.lodDetail = true; P0.userData.fxNear = true; b.add(P0);
  }
}
// merge everything under body into skinned meshes; returns bone inverse matrices for cloning
function skinBuild(body, outline) {
  body.updateMatrixWorld(true);
  const bones = [body]; body.userData.boneIndex = 0;
  body.traverse((o) => { if (o !== body && o.userData.pivot) { o.userData.boneIndex = bones.length; bones.push(o); } });
  const boneOf = (o) => { let p = o.parent; while (p && !(p.userData.boneIndex >= 0)) p = p.parent; return p ? p.userData.boneIndex : 0; };
  const main = [], outl = [], extra = [], kill = [];
  body.traverse((c) => {
    if (!c.isMesh) return; kill.push(c);
    const m = c.material, g = c.geometry, mw = c.matrixWorld.clone(), bi = boneOf(c);
    if (!g.boundingSphere) g.computeBoundingSphere(); _s.setFromMatrixScale(mw);
    if (m.transparent && (m.blending === THREE.AdditiveBlending || m.opacity < 0.5)) { if (outline) extra.push({ g, m: mw, bi, col: m.color, a: m.opacity }); return; }
    const e = m.emissive ? [m.emissive.r * m.emissiveIntensity, m.emissive.g * m.emissiveIntensity, m.emissive.b * m.emissiveIntensity] : [0, 0, 0];
    const it = { g: m.flatShading ? flatGeo(g) : g, m: mw, bi, col: m.color, tile: [...tileOf(m.map), ...tileOf(m.emissiveMap)], emis: [...e, m.userData.pulse ? m.userData.pulse.amp : 0] };
    main.push(it); if (m.side === THREE.DoubleSide) main.push({ ...it, flip: true });
    if (outline && !c.userData.noOutline && !m.transparent && g.boundingSphere.radius * Math.max(_s.x, _s.y, _s.z) > 0.06) outl.push({ g, m: mw, bi });
  });
  kill.forEach((c) => c.parent && c.parent.remove(c));
  const skel = new THREE.Skeleton(bones);
  const mk = (geo, mat, shadow) => {
    const sm = new THREE.SkinnedMesh(geo, mat); sm.castShadow = shadow; sm.receiveShadow = shadow; sm.raycast = noRay;
    body.add(sm); sm.updateMatrixWorld(); sm.bind(skel, new THREE.Matrix4());
    sm.boundingSphere = geo.boundingSphere.clone(); sm.boundingSphere.radius *= 1.35; return sm;
  };
  mk(mergeSk(main, true), mainMat(body.userData.boost), true).userData.main = true;
  if (outl.length) mk(mergeSk(outl, false), outlineMat(), false).userData.lodDetail = true;
  // all translucent glow shells -> ONE additive skinned mesh (vertex colour = colour * opacity), shared material
  if (extra.length) { const geo = mergeSk(extra.map((e) => ({ ...e, col: new THREE.Color(e.col).multiplyScalar(e.a), tile: [0, 0, 0, 0], emis: [0, 0, 0, 0] })), true); const sm = mk(geo, glowShellMat(), false); sm.userData.lodDetail = true; sm.userData.fxNear = true; }
  mergePoints(body, outline);
  return skel.boneInverses;
}

// ---------- shared rig bits ----------
const BUILD = {};
function legsRig(ctx, x, y) { const { body, parts } = ctx; parts.legL = pv(body, -x, y, 0); parts.legR = pv(body, x, y, 0); return [[parts.legL, -1], [parts.legR, 1]]; }
function armsRig(ctx, x, y, z = 0) { const { body, parts } = ctx; parts.armL = pv(body, -x, y, z); parts.armR = pv(body, x, y, z); return [[parts.armL, -1], [parts.armR, 1]]; }
function claws(parent, x, y, z, n, m, r = 0.025, len = 0.1, spread = 0.05, rx = 2.6) { for (let i = 0; i < n; i++) P(parent, hornGeo(r, len, 0.3), m, x + (i - (n - 1) / 2) * spread, y, z, rx, 0, 0); }
// hand-held weapon mount (blade along +Y of the returned group points forward when arm hangs)
const weaponMount = (arm, y, rx = Math.PI / 2.2) => grp(arm, 0, y, 0.04, rx, 0, 0);
function batWing(parent, s, span, m, boneM, seed = 1) {
  const d = span * 0.75;
  const g = shapeGeo(`bw${span}`, [[0, 0], [span, -0.12 * span], [span * 0.82, span * 0.05, span * 0.78, d * 0.45], [span * 0.62, d * 0.32, span * 0.5, d * 0.78], [span * 0.35, d * 0.5, span * 0.22, d * 0.82], [span * 0.1, d * 0.5, 0, d * 0.55]]);
  const w = grp(parent); w.scale.x = s;
  N(P(w, g, m)); seg(w, [0, 0, 0], [span, 0, 0.12 * span], 0.035 * span, 0.012 * span, boneM, 6);
  seg(w, [span * 0.45, 0, 0.06 * span], [span * 0.5, 0, -d * 0.78], 0.02 * span, 0.008 * span, boneM, 5);
  seg(w, [span * 0.2, 0, 0.03 * span], [span * 0.22, 0, -d * 0.82], 0.018 * span, 0.008 * span, boneM, 5);
  return w;
}

// ---------- Bramble Imp: cute leafy devil ----------
function imp(ctx) {
  const { body, parts, def } = ctx;
  const skin = tm(def.color), belly = tm(lighten(def.color, 0.5)), leaf = tm(def.accent), leafD = tm(darken(def.accent, 0.65)), horn = tm(0x46602e), dark = tm(0x2a1408), pink = tm(0xff9a8a), mem = tm(darken(def.accent, 0.8), { side: DS });
  for (const [l] of legsRig(ctx, 0.16, 0.5)) { P(l, Q.cap(0.1, 0.16, 10), skin, 0, -0.18, 0); P(l, Q.rbox(0.19, 0.13, 0.26, 0.06), dark, 0, -0.44, 0.04); }
  P(body, Q.sph(0.36, 18, 14), skin, 0, 0.84, 0, 0, 0, 0, 1, 1.05, 0.92);
  P(body, Q.sph(0.26, 16, 12), belly, 0, 0.8, 0.13, 0, 0, 0, 1, 1.15, 0.85);
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; const g = grp(body, Math.sin(a) * 0.31, 0.62, Math.cos(a) * 0.28, 0, a, 0); P(g, Q.sph(0.12, 8, 6), i % 2 ? leaf : leafD, 0, -0.08, 0.03, 0.3, 0, 0, 0.75, 1.4, 0.3); }
  // tail with leaf tip
  { const tp = pv(body, 0, 0.66, -0.26, 'tail'), tb = grp(tp, 0, -0.66, 0.26);
  P(tb, tubeGeo('imptail', [[0, 0.66, -0.26], [0, 0.48, -0.55], [0, 0.58, -0.82], [0, 0.86, -0.9]], 0.03, 14, 5), skin);
  P(tb, Q.sph(0.1, 8, 6), leaf, 0, 0.96, -0.9, 0, 0, 0, 0.8, 1.3, 0.35); }
  // head
  const H = parts.head = pv(body, 0, 1.12, 0.02);
  P(H, Q.sph(0.43, 22, 16), skin, 0, 0.38, 0);
  P(H, Q.sph(0.3, 16, 12), skin, 0, 0.24, 0.12, 0, 0, 0, 1.15, 0.8, 1);
  cuteEyes(H, 0.16, 0.38, 0.36, 1.55, 0xc8700a);
  for (const s of [-1, 1]) {
    N(P(H, Q.rbox(0.12, 0.025, 0.02, 0.01), dark, s * 0.17, 0.56, 0.37, 0, 0, s * 0.25)); // brows
    P(H, Q.cone(0.11, 0.34, 6), skin, s * 0.42, 0.42, -0.02, 0, 0, -s * 1.2, 1, 1, 0.45);
    N(P(H, Q.cone(0.06, 0.22, 6), pink, s * 0.43, 0.42, 0.02, 0, 0, -s * 1.2, 1, 1, 0.3));
    P(H, hornGeo(0.08, 0.34, 0.45), horn, s * 0.2, 0.7, 0.04, 0.1, 0, -s * 0.5);
    N(P(H, Q.sph(0.05, 8, 6), tm(0xff8a8a, { opacity: 0.6 }), s * 0.25, 0.24, 0.34, 0, 0, 0, 1, 0.5, 0.3));
    P(H, Q.sph(0.09, 8, 6), s > 0 ? leaf : leafD, s * 0.07, 0.86, -0.02, 0, 0, -s * 0.8, 0.5, 1.4, 0.3); // sprout
  }
  N(P(H, Q.tor(0.08, 0.014, 4, 10, Math.PI), dark, 0, 0.22, 0.385, 0, 0, Math.PI)); // grin
  N(P(H, Q.cone(0.018, 0.05, 5), tm(0xffffff), 0.045, 0.135, 0.39, Math.PI, 0, 0));
  // arms + twig trident
  for (const [arm, s] of armsRig(ctx, 0.33, 1.0)) {
    P(arm, Q.cap(0.075, 0.22, 8), skin, 0, -0.16, 0); P(arm, Q.sph(0.09, 10, 8), skin, 0, -0.35, 0);
    claws(arm, 0, -0.42, 0.04, 3, dark, 0.018, 0.07, 0.04);
  }
  const w = weaponMount(parts.armR, -0.36);
  seg(w, [0, -0.35, 0], [0, 0.75, 0], 0.025, 0.022, tm(0x6a4424), 6);
  for (const x of [-0.07, 0, 0.07]) P(w, Q.cone(0.025, 0.18, 5), leaf, x, 0.84 + (x ? 0 : 0.04), 0, 0, 0, -x * 3);
  P(w, Q.rbox(0.18, 0.04, 0.04, 0.015), tm(0x6a4424), 0, 0.75, 0);
  // little leaf-bat wings
  parts.wingL = pv(body, -0.12, 1.02, -0.26); parts.wingR = pv(body, 0.12, 1.02, -0.26);
  for (const [wp, s] of [[parts.wingL, -1], [parts.wingR, 1]]) batWing(grp(wp, 0, 0, 0, 0, s * 0.35, s * 0.6), s, 0.62, mem, horn);
  return 2.2;
}

// ---------- Duskblade Bandit: hooded, masked rogue with twin daggers ----------
function dagger(parent, steel, grip, gem) {
  P(parent, hornGeo(0.065, 0.66, 0.25), steel, 0, 0.08, 0, 0, 0, 0, 1, 1, 0.3);
  P(parent, Q.rbox(0.2, 0.04, 0.06, 0.015), grip, 0, 0.07, 0);
  P(parent, Q.cyl(0.025, 0.025, 0.16, 6), grip, 0, -0.03, 0);
  N(P(parent, Q.sph(0.035, 8, 6), gem, 0, -0.12, 0));
}
function bandit(ctx) {
  const { body, parts, def } = ctx;
  const cloth = tm(darken(def.color, 0.9)), clothD = tm(darken(def.color, 0.6), { side: DS }), leather = tm(0xffffff, { map: leatherTexM(0x5a3a26) }), lD = tm(0x2a1a12), purp = tm(def.accent), purpDS = tm(def.accent, { side: DS });
  const skin = tm(0xd8a888), steel = tm(0xd0d8e0), gem = tm(def.accent, { emissive: def.accent, ei: 1.2 }), buckle = tm(0xb89a50);
  for (const [l] of legsRig(ctx, 0.16, 0.95)) {
    P(l, Q.cap(0.12, 0.3, 10), cloth, 0, -0.22, 0);
    P(l, L([[0.105, -0.9], [0.125, -0.66], [0.13, -0.5], [0.15, -0.44], [0.14, -0.42]], 12), leather);
    P(l, Q.rbox(0.19, 0.11, 0.3, 0.05), lD, 0, -0.88, 0.05);
    P(l, Q.sph(0.07, 8, 6), leather, 0, -0.45, 0.1, 0, 0, 0, 1, 1, 0.6);
  }
  P(body, L([[0.27, 0.9], [0.28, 1.0], [0.25, 1.08], [0.3, 1.25], [0.35, 1.42], [0.34, 1.52], [0.26, 1.64], [0.1, 1.72]], 16), cloth);
  P(body, gk('bvest', () => new THREE.LatheGeometry([[0.3, 1.04], [0.33, 1.25], [0.37, 1.42], [0.36, 1.53], [0.28, 1.62]].map(([r, y]) => new THREE.Vector2(r, y)), 14, 0.45, Math.PI * 2 - 0.9)), tm(0xffffff, { map: leatherTexM(0x4a3020), side: DS }));
  P(body, Q.cyl(0.3, 0.3, 0.08, 16), lD, 0, 1.02, 0); P(body, Q.rbox(0.1, 0.09, 0.04, 0.02), buckle, 0, 1.02, 0.3);
  for (const s of [-1, 1]) P(body, Q.rbox(0.12, 0.14, 0.08, 0.03), leather, s * 0.27, 0.97, 0.1);
  P(body, Q.box(0.06, 0.78, 0.03), lD, 0, 1.3, 0.31, 0, 0, 0.62);
  for (let i = 0; i < 3; i++) P(body, Q.rbox(0.04, 0.12, 0.03, 0.01), steel, -0.12 + i * 0.1, 1.2 + i * 0.07, 0.33, 0, 0, 0.62); // throwing knives
  P(body, L([[0.16, 1.78], [0.3, 1.68], [0.44, 1.48], [0.46, 1.42]], 16), tm(darken(def.color, 0.75), { side: DS }));
  P(body, Q.tor(0.17, 0.065, 6, 14), purp, 0, 1.74, 0, Math.PI / 2, 0, 0);
  N(P(body, clothGeo(0.14, 0.7, 0.2, 0.02, 3), purpDS, 0.1, 1.64, -0.2, 0.3, 0, 0.12));
  N(P(body, clothGeo(0.12, 0.55, 0.2, 0.02, 4), purpDS, -0.04, 1.64, -0.21, 0.2, 0, -0.08));
  N(P(body, clothGeo(0.62, 0.92, 0.2, 0.12, 5), clothD, 0, 1.6, -0.27, 0.12, 0, 0));
  const H = parts.head = pv(body, 0, 1.95, 0);
  P(H, Q.sph(0.25, 18, 14), skin);
  P(H, Q.sph(0.262, 16, 10, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.33), purp); // face mask
  P(H, Q.sph(0.32, 18, 14, Math.PI / 2 + 0.85, Math.PI * 2 - 1.7, 0, Math.PI * 0.72), tm(darken(def.color, 0.75), { side: DS }), 0, 0.02, -0.02);
  P(H, hornGeo(0.15, 0.36, 0.7), cloth, 0, 0.1, -0.2, -1.25, 0, 0);
  N(P(H, Q.sph(0.255, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), tm(0x1a1418), 0, 0.005, 0.006)); // shadowed brow under hood
  slitEyes(H, 0.09, 0.0, 0.225, 0.034, tm(0xf4ecff, { emissive: 0xc8a0ff, ei: 0.5 }), 0.3, 0.5);
  for (const s of [-1, 1]) N(P(H, Q.sph(0.014, 6, 4), tm(0x2a0a3a), s * 0.09, 0.0, 0.245));
  for (const [arm, s] of armsRig(ctx, 0.42, 1.56)) {
    P(arm, Q.cap(0.085, 0.22, 10), cloth, 0, -0.17, 0);
    P(arm, L([[0.075, -0.62], [0.095, -0.5], [0.09, -0.36], [0.08, -0.32]], 10), leather);
    P(arm, Q.sph(0.08, 10, 8), lD, 0, -0.66, 0);
    if (s < 0) { P(arm, Q.sph(0.17, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), leather, -0.02, 0.0, 0, 0, 0, 0.35, 1.1, 0.8, 1); for (let i = 0; i < 3; i++) N(P(arm, Q.sph(0.018, 6, 4), steel, -0.06 - i * 0.04, 0.08 - i * 0.03, 0.12)); }
  }
  dagger(weaponMount(parts.armR, -0.66), steel, lD, gem);
  dagger(grp(parts.armL, 0, -0.66, 0.04, -Math.PI / 2.4, 0, 0), steel, lD, gem);
  return 2.45;
}

// ---------- Barrow Revenant: skeleton warrior ----------
function skeleton(ctx) {
  const { body, parts, def } = ctx;
  const bone = tm(0xe9e2cc), boneD = tm(0xb0a68e), sock = tm(0x120a06), g = def.glow ?? def.accent, eye = gl(g);
  const rust = tm(0xffffff, { map: stoneTex(0x5c5650, 21) }), rag = tm(0x3e4a34, { side: DS });
  for (const [l] of legsRig(ctx, 0.14, 1.0)) {
    seg(l, [0, 0, 0], [0, -0.45, 0.03], 0.05, 0.04, bone); P(l, Q.sph(0.065, 8, 6), boneD, 0, -0.47, 0.03);
    seg(l, [0, -0.48, 0.03], [0, -0.9, 0], 0.042, 0.035, bone); P(l, Q.rbox(0.12, 0.06, 0.24, 0.025), bone, 0, -0.95, 0.06);
    P(l, Q.sph(0.06, 8, 6), boneD, 0, 0, 0);
  }
  P(body, Q.tor(0.15, 0.05, 6, 14), bone, 0, 1.0, 0, Math.PI / 2, 0, 0, 1, 0.8, 1);
  for (const s of [-1, 1]) P(body, Q.sph(0.11, 10, 8), bone, s * 0.14, 1.06, -0.02, 0, 0, -s * 0.5, 0.5, 1, 0.9);
  for (let i = 0; i < 8; i++) { const y = 1.06 + i * 0.085; P(body, Q.cyl(0.042, 0.045, 0.055, 8), i % 2 ? bone : boneD, 0, y, -0.06 - Math.sin(i * 0.4) * 0.03); }
  for (let i = 0; i < 5; i++) { const y = 1.64 - i * 0.085, r = 0.24 - Math.abs(i - 1.2) * 0.022; P(body, Q.tor(r, 0.022, 4, 14, Math.PI * 1.45), bone, 0, y, -0.02, Math.PI / 2 + 0.12, 0, Math.PI * 0.775, 1, 0.78, 1); }
  P(body, Q.rbox(0.06, 0.32, 0.04, 0.02), bone, 0, 1.5, 0.17, -0.12, 0, 0);
  for (const s of [-1, 1]) seg(body, [0, 1.7, 0.12], [s * 0.38, 1.72, 0], 0.03, 0.025, bone, 6);
  P(body, Q.sph(0.07, 10, 8), eye, 0, 1.42, 0.0);
  sparks(body, 10, [0.3, 0.35, 0.22, 0, 1.28, 0], g, 0.14 * ctx.S, 2, 0.8);
  N(P(body, clothGeo(0.3, 0.5, 0.3, 0.06, 7), rag, 0, 1.02, 0.15, -0.05, 0, 0));
  N(P(body, clothGeo(0.38, 0.62, 0.3, 0.08, 8), rag, 0, 1.06, -0.12, 0.05, Math.PI, 0));
  // skull + broken rusty helm
  const H = parts.head = pv(body, 0, 1.92, 0);
  P(H, Q.sph(0.21, 16, 12), bone, 0, 0.07, -0.02, 0, 0, 0, 0.95, 1, 1.08);
  P(H, Q.rbox(0.25, 0.13, 0.18, 0.05), bone, 0, -0.06, 0.08);
  P(H, Q.rbox(0.19, 0.06, 0.15, 0.025), boneD, 0, -0.17, 0.07, 0.15, 0, 0);
  for (const s of [-1, 1]) { N(P(H, Q.sph(0.062, 10, 8), sock, s * 0.083, 0.02, 0.165, 0, 0, 0, 1, 0.9, 0.6)); N(P(H, Q.sph(0.028, 8, 6), eye, s * 0.083, 0.02, 0.19)); }
  N(P(H, Q.cone(0.03, 0.05, 3), sock, 0, -0.05, 0.19, Math.PI, 0, 0));
  for (let i = 0; i < 6; i++) N(P(H, Q.box(0.022, 0.03, 0.02), tm(0xf4efe6), -0.055 + i * 0.022, -0.115, 0.17));
  P(H, Q.sph(0.235, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.38), rust, 0, 0.06, -0.02);
  P(H, Q.tor(0.2, 0.025, 5, 16), rust, 0, 0.11, -0.02, Math.PI / 2, 0, 0);
  P(H, hornGeo(0.05, 0.3, 0.3, 0), rust, 0.17, 0.2, -0.02, 0, 0, -1.0); P(H, hornGeo(0.05, 0.12, 0.1), rust, -0.17, 0.2, -0.02, 0, 0, 1.0);
  for (const [arm, s] of armsRig(ctx, 0.4, 1.62)) {
    P(arm, Q.sph(0.065, 8, 6), boneD, 0, 0, 0);
    seg(arm, [0, 0, 0], [0, -0.32, 0], 0.04, 0.034, bone); P(arm, Q.sph(0.05, 8, 6), boneD, 0, -0.33, 0);
    seg(arm, [0, -0.34, 0], [0, -0.6, 0.02], 0.032, 0.028, bone); P(arm, Q.rbox(0.07, 0.07, 0.05, 0.02), bone, 0, -0.64, 0.02);
    for (let i = 0; i < 3; i++) seg(arm, [-0.025 + i * 0.025, -0.66, 0.03], [-0.03 + i * 0.03, -0.76, 0.06], 0.012, 0.009, bone, 4);
    if (s < 0) { P(arm, Q.sph(0.16, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), rust, -0.02, 0.03, 0, 0, 0, 0.4, 1.1, 0.7, 1); P(arm, Q.cone(0.04, 0.16, 6), rust, -0.08, 0.12, 0, 0, 0, 0.5); }
  }
  const w = weaponMount(parts.armR, -0.66);
  P(w, Q.rbox(0.1, 0.78, 0.025, 0.01), rust, 0, 0.52, 0);
  P(w, Q.cone(0.05, 0.14, 4), rust, 0, 0.98, 0, 0, Math.PI / 4, 0, 1, 1, 0.25);
  N(P(w, Q.box(0.02, 0.7, 0.03), eye, 0, 0.5, 0));
  for (const y of [0.4, 0.7]) N(P(w, Q.box(0.03, 0.05, 0.03), sock, 0.05, y, 0));
  P(w, Q.rbox(0.26, 0.05, 0.06, 0.02), boneD, 0, 0.12, 0); P(w, Q.cyl(0.025, 0.025, 0.18, 6), tm(0x2a1a12), 0, 0.0, 0); P(w, Q.sph(0.04, 8, 6), boneD, 0, -0.1, 0);
  return 2.4;
}

// ---------- Ashfang Gnoll: hunched hyena warrior ----------
function gnoll(ctx) {
  const { body, parts, def } = ctx;
  const fur = tm(0xffffff, { map: spotTex(0xa07a48, 0x3e2414) }), furD = tm(darken(def.color, 0.6)), mane = tm(0x2e1c12), orange = tm(def.accent), claw = tm(0xf0e6d0), dark = tm(0x1a0e08);
  const leather = tm(0xffffff, { map: leatherTexM(0x5a3a22) }), leatherDS = tm(0xffffff, { map: leatherTexM(0x4a2e1a), side: DS }), steel = tm(0xb8bec4), eye = gl(0xffb300, 1.8);
  for (const [l] of legsRig(ctx, 0.21, 1.05)) {
    seg(l, [0, 0.05, 0], [0, -0.42, 0.2], 0.14, 0.09, fur); P(l, Q.sph(0.09, 8, 6), fur, 0, -0.42, 0.2);
    seg(l, [0, -0.42, 0.2], [0, -0.82, -0.06], 0.08, 0.06, fur); seg(l, [0, -0.82, -0.06], [0, -1.0, 0.06], 0.06, 0.055, furD);
    P(l, Q.rbox(0.16, 0.08, 0.2, 0.035), furD, 0, -1.01, 0.12); claws(l, 0, -1.02, 0.22, 3, claw, 0.02, 0.08, 0.045, 1.9);
  }
  const T = grp(body, 0, 1.0, 0, 0.38, 0, 0);
  P(T, Q.sph(0.44, 16, 12), fur, 0, 0.66, 0.04, 0, 0, 0, 1.08, 1.0, 0.86);
  P(T, Q.sph(0.33, 14, 10), fur, 0, 0.26, 0.02, 0, 0, 0, 1, 1.1, 0.85);
  for (let i = 0; i < 8; i++) P(T, Q.cone(0.07, 0.3 - i * 0.015, 5), i % 3 === 0 ? orange : mane, 0, 1.0 - i * 0.12, -0.24 - Math.sin(i * 0.35) * 0.1, -1.15, 0, 0);
  P(T, Q.tor(0.3, 0.018, 4, 16, Math.PI), tm(0x6a4a2a), 0, 0.88, 0.14, 0.3, 0, Math.PI);
  for (let i = 0; i < 5; i++) { const a = Math.PI * (0.25 + i * 0.125); P(T, Q.cone(0.025, 0.09, 5), claw, Math.cos(a) * 0.3, 0.88 - Math.sin(a) * 0.3 * 0.95 + 0.0, 0.2 + Math.sin(a) * 0.08, Math.PI, 0, 0); }
  P(body, Q.cyl(0.32, 0.3, 0.1, 14), tm(0x3a2416), 0, 1.03, 0.02);
  P(body, Q.rbox(0.12, 0.12, 0.05, 0.03), orange, 0, 1.03, 0.32);
  N(P(body, clothGeo(0.34, 0.55, 0.25, 0.06, 11), leatherDS, 0, 1.0, 0.27, -0.12, 0, 0));
  N(P(body, clothGeo(0.42, 0.6, 0.25, 0.08, 12), leatherDS, 0, 1.0, -0.26, 0.12, Math.PI, 0));
  P(body, Q.sph(0.08, 8, 6), claw, 0.28, 0.95, 0.16); for (const s of [-1, 1]) N(P(body, Q.sph(0.02, 6, 4), dark, 0.28 + s * 0.03, 0.96, 0.23));
  P(body, tubeGeo('gtail', [[0, 1.05, -0.3], [0, 0.85, -0.55], [0, 0.6, -0.7]], 0.07, 10, 6, 0.3), fur); P(body, Q.sph(0.08, 8, 6), mane, 0, 0.56, -0.72, 0, 0, 0, 1, 1.4, 1);
    const H = parts.head = pv(body, 0, 2.2, 0.62); P(body, Q.cap(0.13, 0.2, 8), fur, 0, 2.05, 0.5, 0.9, 0, 0);
  P(H, Q.sph(0.25, 16, 12), fur, 0, 0, 0, 0, 0, 0, 0.95, 0.92, 1.05);
  P(H, Q.cap(0.115, 0.3, 10), fur, 0, -0.06, 0.28, Math.PI / 2 - 0.12, 0, 0);
  P(H, Q.cap(0.075, 0.24, 8), furD, 0, -0.02, 0.33, Math.PI / 2 - 0.12, 0, 0, 1, 1, 0.8);
  P(H, Q.sph(0.055, 8, 6), dark, 0, 0.0, 0.53, 0, 0, 0, 1.2, 0.8, 1);
  P(H, Q.cap(0.075, 0.24, 8), furD, 0, -0.18, 0.24, Math.PI / 2 + 0.28, 0, 0);
  N(P(H, Q.sph(0.08, 8, 6), tm(0x6a1a1a), 0, -0.14, 0.3, 0, 0, 0, 0.9, 0.4, 1.9));
  for (const s of [-1, 1]) {
    N(P(H, Q.cone(0.022, 0.08, 5), claw, s * 0.065, -0.13, 0.45, Math.PI, 0, 0)); N(P(H, Q.cone(0.02, 0.07, 5), claw, s * 0.05, -0.19, 0.38, 0, 0, 0));
    P(H, Q.sph(0.13, 10, 8), fur, s * 0.18, 0.24, -0.06, 0, 0, -s * 0.35, 0.85, 1.15, 0.35); N(P(H, Q.sph(0.09, 8, 6), furD, s * 0.18, 0.24, -0.02, 0, 0, -s * 0.35, 0.65, 0.9, 0.3));
    N(P(H, Q.rbox(0.1, 0.03, 0.03, 0.01), mane, s * 0.09, 0.1, 0.19, 0, 0, s * 0.35));
  }
  slitEyes(H, 0.09, 0.05, 0.2, 0.032, eye, 0.4, 0.55);
  for (let i = 0; i < 4; i++) P(H, Q.cone(0.05, 0.22, 5), i % 2 ? orange : mane, 0, 0.22 - i * 0.02, 0.08 - i * 0.1, -0.7 - i * 0.2, 0, 0);
  for (const [arm, s] of armsRig(ctx, 0.5, 1.78, 0.28)) {
    P(arm, Q.sph(0.14, 10, 8), fur, 0, -0.02, 0);
    if (s < 0) { P(arm, Q.sph(0.15, 10, 8), tm(0xe8dcc0), -0.04, 0.08, 0, 0, 0, 0.3, 1, 0.9, 1.1); for (const t of [-1, 1]) N(P(arm, Q.sph(0.035, 6, 4), dark, -0.04 + t * 0.055, 0.1, 0.13)); for (let i = 0; i < 3; i++) P(arm, Q.cone(0.03, 0.16, 5), claw, -0.1 - i * 0.04, 0.2 - i * 0.03, -0.06 + i * 0.06, 0, 0, 0.7); }
    seg(arm, [0, 0, 0], [0, -0.5, 0], 0.11, 0.08, fur); seg(arm, [0, -0.5, 0], [0, -0.96, 0.08], 0.085, 0.07, fur);
    P(arm, Q.cyl(0.085, 0.085, 0.12, 10), orange, 0, -0.85, 0.06);
    P(arm, Q.sph(0.1, 10, 8), furD, 0, -1.02, 0.08); claws(arm, 0, -1.1, 0.12, 4, claw, 0.018, 0.09, 0.04);
  }
  const w = grp(weaponMount(parts.armR, -1.03), 0, 0, 0, 0, 0, 0, 1.4);
  P(w, Q.cyl(0.03, 0.03, 0.32, 6), tm(0x3a2416), 0, 0.05, 0);
  for (let i = 0; i < 3; i++) P(w, Q.tor(0.035, 0.012, 4, 8), orange, 0, -0.04 + i * 0.07, 0, Math.PI / 2, 0, 0);
  P(w, shapeGeo('cleaver', [[-0.03, 0.18], [0.24, 0.24], [0.3, 0.6], [0.24, 0.82], [0.2, 0.76], [0.14, 0.86], [0.06, 0.8], [-0.03, 0.82]], false), steel, 0, 0, 0.02);
  P(w, shapeGeo('cleaver', [[-0.03, 0.18], [0.24, 0.24], [0.3, 0.6], [0.24, 0.82], [0.2, 0.76], [0.14, 0.86], [0.06, 0.8], [-0.03, 0.82]], false), steel, 0, 0, -0.02, 0, Math.PI, 0, -1, 1, 1);
  P(w, Q.box(0.06, 0.66, 0.05), tm(0x5a5a60), -0.02, 0.5, 0);
  return 2.7;
}

// ---------- Forge Thrall: ember-veined slave of the forge ----------
function thrall(ctx) {
  const { body, parts, def } = ctx;
  const g = def.glow ?? def.accent;
  const skin = tm(0xffffff, { map: stoneTex(lighten(def.color, 0.05), 3), emap: crackTex(3), emissive: g, ei: 1.15 }), iron = tm(0xffffff, { map: plateTexM(0x5a5c62, 0x3a3b40, 'th') }), ironD = tm(0x2e2f33);
  const leather = tm(0xffffff, { map: leatherTexM(0x4a3020) }), hot = gl(g), core = tm(0x111111, { emissive: g, ei: 1.15, pulse: [0.3, 4] });
  for (const [l] of legsRig(ctx, 0.25, 0.85)) {
    P(l, Q.cap(0.15, 0.2, 10), skin, 0, -0.2, 0);
    P(l, L([[0.15, -0.78], [0.17, -0.55], [0.15, -0.4]], 10), iron);
    P(l, Q.rbox(0.26, 0.14, 0.34, 0.05), ironD, 0, -0.78, 0.05);
  }
  P(body, Q.sph(0.5, 16, 12), skin, 0, 1.45, 0, 0, 0, 0, 1.12, 1, 0.86);
  P(body, Q.sph(0.38, 14, 10), skin, 0, 1.02, 0.02, 0, 0, 0, 1, 0.9, 0.85);
  P(body, Q.rbox(0.52, 0.86, 0.04, 0.02), leather, 0, 0.98, 0.36, -0.14, 0, 0);
  P(body, Q.cyl(0.4, 0.4, 0.1, 14), ironD, 0, 1.08, 0);
  // chest furnace
  P(body, Q.cyl(0.17, 0.17, 0.05, 14), core, 0, 1.55, 0.43, Math.PI / 2 + 0.15, 0, 0);
  P(body, Q.tor(0.18, 0.04, 6, 16), iron, 0, 1.55, 0.44, 0.15, 0, 0);
  for (const x of [-0.08, 0, 0.08]) P(body, Q.box(0.025, 0.32, 0.03), ironD, x, 1.55, 0.47, 0.15, 0, 0);
  // iron yoke + broken chain
  P(body, Q.tor(0.32, 0.09, 6, 16), iron, 0, 1.88, 0.0, Math.PI / 2 + 0.2, 0, 0);
  for (let i = 0; i < 4; i++) P(body, Q.tor(0.06, 0.018, 4, 10), ironD, 0.2 + i * 0.02, 1.78 - i * 0.1, 0.3, 0, i % 2 ? Math.PI / 2 : 0, 0.2);
  const H = parts.head = pv(body, 0, 1.98, 0.25);
  P(H, Q.cyl(0.21, 0.24, 0.38, 12), iron, 0, 0.1, 0);
  P(H, Q.sph(0.21, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), iron, 0, 0.29, 0);
  N(P(H, Q.box(0.26, 0.04, 0.05), hot, 0, 0.12, 0.21)); N(P(H, Q.box(0.04, 0.14, 0.05), hot, 0, 0.04, 0.22));
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; N(P(H, Q.sph(0.02, 6, 4), ironD, Math.sin(a) * 0.23, -0.04, Math.cos(a) * 0.23)); }
  P(H, Q.cyl(0.05, 0.06, 0.2, 8), ironD, 0.08, 0.45, -0.06); N(P(H, Q.sph(0.045, 8, 6), hot, 0.08, 0.56, -0.06));
  sparks(H, 6, [0.15, 0.6, 0.15, 0.08, 0.55, -0.06], g, 0.12 * ctx.S, 9, 1.2);
  for (const [arm, s] of armsRig(ctx, 0.62, 1.75)) {
    P(arm, Q.sph(0.2, 12, 8), iron, 0, 0.02, 0, 0, 0, -s * 0.3, 1.1, 0.8, 1);
    P(arm, Q.cap(0.14, 0.26, 10), skin, 0, -0.3, 0);
    P(arm, L([[0.14, -0.8], [0.17, -0.65], [0.15, -0.5]], 10), iron);
    P(arm, Q.tor(0.15, 0.035, 5, 12), ironD, 0, -0.82, 0, Math.PI / 2, 0, 0);
    P(arm, Q.tor(0.05, 0.016, 4, 8), ironD, s * 0.13, -0.9, 0, 0, 0, 0.3); P(arm, Q.tor(0.05, 0.016, 4, 8), ironD, s * 0.15, -0.99, 0, 0, Math.PI / 2, 0.3);
    P(arm, Q.sph(0.16, 12, 8), skin, 0, -0.92, 0.02);
  }
  const w = weaponMount(parts.armR, -0.92);
  P(w, Q.cyl(0.035, 0.035, 0.36, 6), tm(0x2a1a12), 0, 0, 0);
  P(w, Q.rbox(0.2, 0.9, 0.04, 0.015), ironD, 0.04, 0.62, 0);
  N(P(w, Q.box(0.035, 0.84, 0.05), hot, 0.13, 0.62, 0));
  P(w, Q.rbox(0.3, 0.06, 0.08, 0.02), iron, 0, 0.18, 0);
  sparks(body, 12, [1.4, 1.2, 0.8, 0, 1.3, 0], g, 0.12 * ctx.S, 3, 0.4);
  return 2.5;
}

// ---------- Frostbound Knight (and Hollowfrost's armor kit) ----------
const crestTexM = (base, ice) => paint(`mcrest${base}${ice}`, 64, 128, (x, w, h) => {
  x.fillStyle = css(base); x.fillRect(0, 0, w, h); x.fillStyle = css(lighten(ice, 0.2)); x.fillRect(0, 0, w, 6); x.fillRect(0, h - 10, w, 10);
  x.strokeStyle = css(lighten(ice, 0.3)); x.lineWidth = 3; x.lineCap = 'round'; const cx = w / 2, cy = 50;
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * 20, cy + Math.sin(a) * 20); x.moveTo(cx + Math.cos(a) * 12, cy + Math.sin(a) * 12); x.lineTo(cx + Math.cos(a + 0.5) * 17, cy + Math.sin(a + 0.5) * 17); x.stroke(); }
  x.beginPath(); for (let i = 0; i < 5; i++) { x.moveTo(i * 14, h - 10); x.lineTo(i * 14 + 7, h); x.lineTo(i * 14 + 14, h - 10); } x.fillStyle = css(base, 0.6); x.fill();
});
const iceCrystal = (parent, x, y, z, len, m, rx = 0, rz = 0, r = 0.06) => P(parent, Q.cone(r, len, 4), m, x, y, z, rx, 0, rz);
function frostKnight(ctx) {
  const { body, parts, def } = ctx;
  const g = def.glow ?? def.accent;
  const plate = tm(0xffffff, { map: plateTexM(lighten(def.color, 0.12), 0xc8d4dc, 'k') }), plateD = tm(darken(def.color, 0.7)), silver = tm(0xd8e2e8), dark = tm(0x1a2228);
  const ice = tm(0xc8f4ff, { emissive: g, ei: 0.55, flat: true }), glowM = gl(g), cape = tm(0xffffff, { map: crestTexM(0x1c3450, g), side: DS });
  for (const [l] of legsRig(ctx, 0.19, 1.0)) {
    P(l, L([[0.13, -0.42], [0.15, -0.2], [0.14, 0.02]], 12), plate);
    P(l, Q.sph(0.1, 10, 8), silver, 0, -0.46, 0.06); iceCrystal(l, 0, -0.46, 0.16, 0.14, ice, Math.PI / 2);
    P(l, L([[0.11, -0.92], [0.135, -0.7], [0.12, -0.5]], 12), plate);
    P(l, Q.rbox(0.2, 0.12, 0.32, 0.05), plateD, 0, -0.94, 0.06); P(l, Q.cone(0.07, 0.14, 4), silver, 0, -0.94, 0.26, Math.PI / 2, 0, 0, 1, 1, 0.6);
  }
  P(body, L([[0.3, 0.95], [0.31, 1.05], [0.28, 1.12], [0.36, 1.3], [0.42, 1.48], [0.4, 1.58], [0.3, 1.7], [0.12, 1.77]], 18), plate);
  P(body, L([[0.0, 1.2], [0.2, 1.24], [0.28, 1.38], [0.24, 1.54], [0.0, 1.58]], 12), plate, 0, 0, 0.16, 0, 0, 0, 1, 1, 0.55);
  for (let i = 0; i < 3; i++) P(body, Q.tor(0.3 + i * 0.012, 0.022, 5, 20), silver, 0, 1.0 + i * 0.07, 0, Math.PI / 2, 0, 0);
  N(P(body, Q.sph(0.05, 10, 8), glowM, 0, 1.43, 0.36));
  P(body, Q.tor(0.07, 0.02, 5, 12), silver, 0, 1.43, 0.35);
  for (let i = 0; i < 4; i++) { const a = -0.9 + i * 0.6; P(body, Q.rbox(0.2, 0.28, 0.04, 0.02), plateD, Math.sin(a) * 0.33, 0.78, Math.cos(a) * 0.33, 0.18, a, 0); }
  P(body, Q.rbox(0.28, 0.6, 0.02, 0.008), tm(0xffffff, { map: crestTexM(0x1c3450, g) }), 0, 0.72, 0.33, -0.08, 0, 0);
  P(body, Q.cyl(0.32, 0.32, 0.08, 18), dark, 0, 0.98, 0); P(body, Q.rbox(0.14, 0.12, 0.05, 0.02), silver, 0, 0.98, 0.32);
  P(body, L([[0.14, 1.7], [0.22, 1.74], [0.28, 1.86], [0.27, 1.88]], 16), plate);
  N(P(body, clothGeo(0.8, 1.55, 0.14, 0.15, 9), cape, 0, 1.68, -0.3, 0.1, 0, 0));
  const H = parts.head = pv(body, 0, 2.03, 0);
  P(H, L([[0.0, 0.34], [0.16, 0.32], [0.25, 0.2], [0.27, 0.0], [0.26, -0.16], [0.2, -0.27], [0.0, -0.28]], 18), plate);
  N(P(H, Q.box(0.3, 0.04, 0.05), glowM, 0, 0.03, 0.245)); N(P(H, Q.box(0.04, 0.16, 0.05), glowM, 0, -0.05, 0.255));
  P(H, Q.box(0.03, 0.3, 0.06), silver, 0, 0.18, 0.2, -0.5, 0, 0);
  for (let i = 0; i < 5; i++) iceCrystal(H, (i - 2) * 0.07, 0.36 - Math.abs(i - 2) * 0.03, -0.02 - Math.abs(i - 2) * 0.02, 0.36 - Math.abs(i - 2) * 0.08, ice, -0.15, -(i - 2) * 0.3, 0.05);
  for (const s of [-1, 1]) P(H, hornGeo(0.05, 0.36, 0.5, 0), silver, s * 0.24, 0.12, 0, -0.3, 0, -s * 1.1);
  for (const [arm, s] of armsRig(ctx, 0.5, 1.6)) {
    for (let i = 0; i < 3; i++) P(arm, Q.sph(0.26 - i * 0.03, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), i ? plateD : plate, s * (0.04 + i * 0.02), 0.06 - i * 0.1, 0, 0, 0, -s * (0.35 + i * 0.12), 1.1, 0.75, 1);
    iceCrystal(arm, s * 0.08, 0.28, 0, 0.42, ice, 0, -s * 0.35, 0.07); iceCrystal(arm, s * 0.18, 0.2, -0.08, 0.3, ice, -0.3, -s * 0.7); iceCrystal(arm, s * 0.0, 0.22, 0.1, 0.24, ice, 0.4, -s * 0.2, 0.05);
    P(arm, Q.cap(0.09, 0.22, 10), plateD, 0, -0.2, 0);
    P(arm, Q.sph(0.08, 10, 8), silver, 0, -0.36, 0); P(arm, Q.cone(0.035, 0.12, 6), silver, 0, -0.36, -0.1, -Math.PI / 2, 0, 0);
    P(arm, L([[0.09, -0.62], [0.115, -0.5], [0.1, -0.4]], 12), plate);
    P(arm, Q.rbox(0.13, 0.13, 0.13, 0.04), plateD, 0, -0.68, 0);
  }
  const w = weaponMount(parts.armR, -0.68);
  P(w, L([[0.0, 1.32], [0.075, 1.1], [0.075, 0.18], [0.0, 0.14]], 4), tm(0xd8f8ff, { emissive: g, ei: 0.9, flat: true }), 0, 0, 0, 0, Math.PI / 4, 0, 1, 1, 0.35);
  P(w, Q.rbox(0.36, 0.06, 0.08, 0.025), silver, 0, 0.14, 0);
  for (const s of [-1, 1]) iceCrystal(w, s * 0.2, 0.18, 0, 0.14, ice, 0, -s * 0.8, 0.035);
  P(w, Q.cyl(0.03, 0.03, 0.22, 8), dark, 0, 0.0, 0); N(P(w, Q.sph(0.045, 8, 6), glowM, 0, -0.13, 0));
  const sh = grp(parts.armL, -0.14, -0.42, 0, 0, -Math.PI / 2, 0, 0.9);
  P(sh, gk('kite', () => { const s = new THREE.Shape(); s.moveTo(0, 0.42); s.quadraticCurveTo(0.34, 0.4, 0.32, 0.05); s.quadraticCurveTo(0.28, -0.28, 0, -0.5); s.quadraticCurveTo(-0.28, -0.28, -0.32, 0.05); s.quadraticCurveTo(-0.34, 0.4, 0, 0.42); return new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.03, bevelSegments: 1, curveSegments: 10 }); }), plateD);
  P(sh, Q.cone(0.1, 0.32, 4), ice, 0, 0.0, 0.1, 0, 0, 0, 1, 1, 0.5); N(P(sh, Q.sph(0.05, 8, 6), glowM, 0, 0.0, 0.12));
  P(sh, Q.tor(0.17, 0.02, 4, 16), silver, 0, 0, 0.08);
  sparks(body, 12, [1.4, 2.2, 1.0, 0, 0.4, 0], 0xc8f4ff, 0.1 * ctx.S, 4, 0.25);
  return 2.95;
}

// ---------- BOSS: Hollowfrost the Undying, lich-knight of the sepulcher ----------
function hollowfrost(ctx) {
  const { body, parts, def } = ctx; const S = ctx.S;
  const g = def.glow ?? def.accent;
  const plate = tm(0xffffff, { map: plateTexM(def.color, 0x9ab0bc, 'hf') }), plateD = tm(darken(def.color, 0.55)), silver = tm(0xc0ccd4), bone = tm(0xd8e0e4), boneD = tm(0x8a98a0), sock = tm(0x05080c);
  const ice = tm(0xc8f8ff, { emissive: g, ei: 0.8, flat: true }), glowM = gl(g), core = tm(0x111111, { emissive: g, ei: 1.15, pulse: [0.35, 2.2] });
  const robe = tm(0xffffff, { map: crestTexM(0x10161c, g), emap: runeTex(4), emissive: g, ei: 0.35, side: DS }), cape = tm(0xffffff, { map: crestTexM(0x14202c, g), side: DS });
  for (const [l] of legsRig(ctx, 0.22, 1.0)) {
    P(l, L([[0.15, -0.5], [0.17, -0.2], [0.16, 0.02]], 12), plateD);
    P(l, Q.sph(0.12, 10, 8), silver, 0, -0.52, 0.07); P(l, Q.cone(0.05, 0.2, 5), ice, 0, -0.5, 0.18, Math.PI / 2 - 0.3, 0, 0);
    P(l, L([[0.13, -0.92], [0.16, -0.7], [0.14, -0.55]], 12), plate);
    P(l, Q.rbox(0.24, 0.13, 0.36, 0.05), plateD, 0, -0.94, 0.07); P(l, hornGeo(0.06, 0.2, -0.4), silver, 0, -0.93, 0.24, Math.PI / 2, 0, 0);
  }
  // tattered rune robe + armored torso
  N(P(body, gk('hfrobe', () => { const gg = new THREE.LatheGeometry([[0.38, 1.05], [0.46, 0.8], [0.6, 0.35], [0.72, 0.05]].map(([r, y]) => new THREE.Vector2(r, y)).reverse(), 20); const p = gg.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.1) { const a = Math.atan2(p.getZ(i), p.getX(i)); p.setY(i, 0.05 + Math.max(0, Math.sin(a * 9)) * 0.22); } gg.computeVertexNormals(); return gg; }), robe));
  P(body, L([[0.36, 0.95], [0.38, 1.08], [0.35, 1.16], [0.45, 1.36], [0.52, 1.56], [0.5, 1.68], [0.36, 1.82], [0.14, 1.9]], 20), plate);
  P(body, L([[0.0, 1.24], [0.26, 1.3], [0.34, 1.46], [0.3, 1.64], [0.0, 1.7]], 12), plateD, 0, 0, 0.2, 0, 0, 0, 1, 1, 0.55);
  P(body, Q.tor(0.17, 0.035, 6, 20), silver, 0, 1.5, 0.5, -0.15, 0, 0);
  N(P(body, Q.tor(0.12, 0.016, 4, 16), glowM, 0, 1.5, 0.52, -0.15, 0, 0));
  P(body, Q.sph(0.09, 12, 10), core, 0, 1.5, 0.5);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; N(P(body, Q.box(0.025, 0.07, 0.02), glowM, Math.cos(a) * 0.23, 1.5 + Math.sin(a) * 0.23, 0.5, -0.15, 0, a + Math.PI / 2)); }
  for (let i = 0; i < 3; i++) P(body, Q.tor(0.37 + i * 0.012, 0.026, 5, 20), silver, 0, 1.0 + i * 0.07, 0, Math.PI / 2, 0, 0);
  P(body, Q.cyl(0.39, 0.39, 0.09, 20), sock, 0, 0.97, 0);
  // belt skull
  P(body, Q.sph(0.09, 10, 8), bone, 0, 0.97, 0.39); for (const s of [-1, 1]) N(P(body, Q.sph(0.025, 6, 4), glowM, s * 0.035, 0.98, 0.46));
  P(body, L([[0.16, 1.82], [0.28, 1.86], [0.36, 2.0], [0.35, 2.02]], 16), plateD);
  N(P(body, clothGeo(1.1, 2.0, 0.2, 0.2, 13), cape, 0, 1.85, -0.36, 0.08, 0, 0));
  // great pauldrons with ice spikes and skulls are on the arms
  for (const [arm, s] of armsRig(ctx, 0.62, 1.72)) {
    for (let i = 0; i < 4; i++) P(arm, Q.sph(0.36 - i * 0.04, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), i % 2 ? plateD : plate, s * (0.06 + i * 0.03), 0.1 - i * 0.11, 0, 0, 0, -s * (0.3 + i * 0.12), 1.1, 0.8, 1.05);
    iceCrystal(arm, s * 0.1, 0.42, 0, 0.75, ice, -0.1, -s * 0.3, 0.1); iceCrystal(arm, s * 0.26, 0.32, -0.12, 0.55, ice, -0.35, -s * 0.75, 0.08); iceCrystal(arm, s * -0.05, 0.34, 0.12, 0.42, ice, 0.4, -s * 0.15, 0.07); iceCrystal(arm, s * 0.3, 0.22, 0.12, 0.35, ice, 0.3, -s * 1.0, 0.06);
    P(arm, Q.sph(0.11, 10, 8), bone, s * 0.3, 0.06, 0.16, 0, 0, 0, 1, 1, 0.9);
    for (const t of [-1, 1]) N(P(arm, Q.sph(0.028, 6, 4), glowM, s * 0.3 + t * 0.04, 0.08, 0.25));
    P(arm, Q.cap(0.12, 0.28, 10), plateD, 0, -0.26, 0);
    P(arm, Q.sph(0.11, 10, 8), silver, 0, -0.46, 0); P(arm, Q.cone(0.05, 0.18, 6), ice, 0, -0.46, -0.14, -Math.PI / 2, 0, 0);
    P(arm, L([[0.12, -0.8], [0.15, -0.64], [0.13, -0.5]], 12), plate);
    P(arm, Q.rbox(0.17, 0.16, 0.16, 0.05), plateD, 0, -0.86, 0);
    claws(arm, 0, -0.95, 0.04, 3, silver, 0.025, 0.14, 0.05);
  }
  // runeblade (right) and frost orb (left)
  const w = weaponMount(parts.armR, -0.86);
  P(w, Q.rbox(0.28, 2.0, 0.06, 0.02), tm(0xffffff, { map: plateTexM(0x2a3540, 0x7a909c, 'bl'), emap: runeTex(7), emissive: g, ei: 1.15 }), 0, 1.15, 0);
  P(w, Q.cone(0.14, 0.42, 4), plateD, 0, 2.36, 0, 0, Math.PI / 4, 0, 1.4, 1, 0.3);
  P(w, Q.rbox(0.62, 0.09, 0.12, 0.03), silver, 0, 0.26, 0);
  for (const s of [-1, 1]) { P(w, hornGeo(0.05, 0.3, 0.6), silver, s * 0.3, 0.26, 0, 0, Math.PI / 2 * s, -s * 0.9); iceCrystal(w, s * 0.12, 0.42, 0, 0.26, ice, 0, -s * 0.3, 0.05); }
  P(w, Q.cyl(0.045, 0.045, 0.42, 8), sock, 0, 0.0, 0); P(w, Q.sph(0.08, 10, 8), bone, 0, -0.24, 0); N(P(w, Q.sph(0.05, 8, 6), glowM, 0, 0.26, 0.06));
  const orb = grp(parts.armL, 0, -1.1, 0.12);
  P(orb, Q.ico(0.16, 1), core);
  N(P(orb, Q.ico(0.24, 0), tm(g, { opacity: 0.25, add: true })));
  sparks(orb, 14, [0.6, 0.6, 0.6, 0, -0.3, 0], g, 0.16 * S, 5, 1.6);
  // head: skull in an open crown-helm
  const H = parts.head = pv(body, 0, 2.18, 0.02);
  P(H, Q.sph(0.23, 16, 12), bone, 0, 0.04, 0, 0, 0, 0, 0.95, 1, 1.05);
  P(H, Q.rbox(0.25, 0.13, 0.18, 0.05), bone, 0, -0.1, 0.08); P(H, Q.rbox(0.2, 0.07, 0.15, 0.03), boneD, 0, -0.21, 0.06, 0.2, 0, 0);
  for (const s of [-1, 1]) { N(P(H, Q.sph(0.065, 10, 8), sock, s * 0.085, 0.0, 0.17, 0, 0, 0, 1, 0.9, 0.6)); N(P(H, Q.sph(0.04, 8, 6), glowM, s * 0.085, 0.0, 0.2)); }
  for (let i = 0; i < 6; i++) N(P(H, Q.box(0.022, 0.03, 0.02), tm(0xf4efe6), -0.055 + i * 0.022, -0.16, 0.17));
  P(H, Q.sph(0.29, 18, 12, Math.PI / 2 + 0.75, Math.PI * 2 - 1.5, 0, Math.PI * 0.7), plateD, 0, 0.03, -0.02);
  P(H, Q.tor(0.27, 0.04, 6, 20), silver, 0, 0.16, -0.02, Math.PI / 2 - 0.1, 0, 0);
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2, len = 0.3 + (i === 0 ? 0.35 : (i % 2 ? 0.18 : 0.05)); iceCrystal(H, Math.sin(a) * 0.26, 0.2, -0.02 + Math.cos(a) * 0.26, len, ice, Math.cos(a) * 0.25, -Math.sin(a) * 0.25, 0.06); }
  N(P(H, Q.sph(0.05, 8, 6), glowM, 0, 0.22, 0.27));
  for (const s of [-1, 1]) P(H, hornGeo(0.08, 0.6, 0.6, 0), plateD, s * 0.27, 0.06, -0.04, -0.4, 0, -s * 1.0);
  sparks(H, 8, [0.6, 0.5, 0.4, 0, 0.0, 0.1], g, 0.14 * S, 6, 0.5);
  // orbiting ice shards + frost mist
  const ring = pv(body, 0, 1.35, 0); ring.userData.spin = 0.45;
  for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; P(ring, Q.cone(0.07, 0.34, 4), ice, Math.cos(a) * 1.25, Math.sin(i * 2.1) * 0.25, Math.sin(a) * 1.25, 0.3 * Math.sin(i), 0, 0.3 * Math.cos(i)); }
  sparks(body, 30, [2.6, 0.7, 2.6, 0, 0.0, 0], 0xc8f8ff, 0.2 * S, 8, 0.2);
  sparks(body, 16, [1.8, 2.6, 1.6, 0, 0.6, 0], g, 0.15 * S, 9, -0.3);
  return 3.25;
}

// ---------- Golems: Cinder Golem, Slag Golem ----------
function golem(ctx) {
  const { body, parts, def } = ctx; const S = ctx.S;
  const g = def.glow ?? def.accent, slag = /slag/i.test(def.name || '');
  const rock = tm(0xffffff, { map: stoneTex(lighten(def.color, 0.3), 5), emap: crackTex(5), emissive: g, ei: 1.1, flat: true });
  const rockD = tm(0xffffff, { map: stoneTex(lighten(def.color, 0.08), 8), flat: true }), obs = tm(0x1e1614, { flat: true });
  const glowM = gl(g), core = tm(0x111111, { emissive: g, ei: 1.15, pulse: [0.3, 3] }), iron = tm(0xffffff, { map: plateTexM(0x5a5c62, 0x34353a, 'sg') }), ironD = tm(0x2a2b30);
  // pelvis, waist, huge chest
  P(body, rockGeo(0.42, 2, 1, 1.25, 0.7, 0.95), rockD, 0, 0.95, 0);
  P(body, rockGeo(0.4, 6, 1, 1.0, 0.9, 0.85), rock, 0, 1.3, 0.02);
  P(body, rockGeo(0.82, 1, 1, 1.18, 0.82, 0.82), rock, 0, 1.85, 0);
  P(body, rockGeo(0.36, 7, 1, 1.4, 0.6, 0.8), rockD, 0, 2.28, -0.12);
  P(body, Q.sph(0.17, 12, 10), core, 0, 1.9, 0.62);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.3; P(body, rockGeo(0.1, 30 + i, 0), obs, Math.cos(a) * 0.22, 1.9 + Math.sin(a) * 0.22, 0.6); }
  for (let i = 0; i < 4; i++) P(body, Q.cone(0.1 + (i % 2) * 0.04, 0.55 - (i % 2) * 0.15, 5), obs, (i - 1.5) * 0.3, 2.3 - Math.abs(i - 1.5) * 0.08, -0.5, -0.8, 0, -(i - 1.5) * 0.35);
  if (slag) { // riveted scrap plates, molten drips, smoking chimney
    P(body, Q.rbox(0.66, 0.42, 0.08, 0.03), iron, 0, 1.45, 0.42, -0.2, 0, 0);
    for (const [x, y] of [[-0.28, 1.6], [0.28, 1.6], [-0.28, 1.3], [0.28, 1.3]]) N(P(body, Q.sph(0.03, 6, 4), ironD, x, y, 0.47));
    P(body, Q.cyl(0.12, 0.14, 0.8, 10), ironD, 0.32, 2.55, -0.55, -0.3, 0, 0); P(body, Q.tor(0.13, 0.03, 5, 12), iron, 0.32, 2.92, -0.67, Math.PI / 2 - 0.3, 0, 0);
    N(P(body, Q.cyl(0.1, 0.1, 0.03, 10), glowM, 0.32, 2.94, -0.68, -0.3, 0, 0));
    sparks(body, 10, [0.3, 1.2, 0.3, 0.32, 2.9, -0.72], g, 0.16 * S, 11, 0.6);
    for (let i = 0; i < 6; i++) { const a = -0.9 + i * 0.36; P(body, L([[0.0, 0], [0.05, 0.04], [0.035, 0.18], [0.0, 0.25]], 8), glowM, Math.sin(a) * 0.8, 1.8 - Math.abs(a) * 0.15, Math.cos(a) * 0.62, Math.PI, 0, 0, 1, 0.7 + (i % 3) * 0.35, 1); }
  }
  const H = parts.head = pv(body, 0, 2.45, 0.32);
  P(H, rockGeo(0.3, 3, 1, 1.1, 0.9, 1), rockD, 0, 0.08, 0);
  P(H, rockGeo(0.2, 4, 0, 1.9, 0.5, 0.8), slag ? ironD : obs, 0, 0.2, 0.18);
  if (slag) { P(H, Q.rbox(0.42, 0.24, 0.08, 0.03), iron, 0, 0.04, 0.25); slitEyes(H, 0.1, 0.06, 0.3, 0.045, glowM, 0.1, 0.45); }
  else slitEyes(H, 0.11, 0.07, 0.26, 0.05, glowM, 0.35, 0.5);
  N(P(H, Q.box(0.18, 0.035, 0.05), glowM, 0, -0.09, slag ? 0.3 : 0.27));
  for (const [arm, s] of armsRig(ctx, 1.08, 2.1)) {
    P(arm, rockGeo(0.4, 10 + s, 1, 1.1, 0.85, 1), rockD, s * 0.04, 0.04, 0);
    P(arm, Q.cone(0.09, 0.36, 5), obs, s * 0.14, 0.36, -0.05, 0, 0, -s * 0.45);
    P(arm, rockGeo(0.24, 12 + s, 1), rock, 0, -0.45, 0);
    N(P(arm, Q.sph(0.12, 8, 6), glowM, 0, -0.68, 0.02));
    P(arm, rockGeo(0.32, 14 + s, 1, 1, 1.2, 1), rock, 0, -0.95, 0.04);
    P(arm, rockGeo(0.4, 16 + s, 1, 1.05, 0.9, 1.05), rockD, 0, -1.38, 0.08);
    for (let i = 0; i < 3; i++) P(arm, rockGeo(0.12, 20 + i, 0), obs, (i - 1) * 0.17, -1.46, 0.4);
    if (slag) { P(arm, Q.tor(0.28, 0.06, 5, 12), ironD, 0, -0.8, 0.04, Math.PI / 2, 0, 0); for (let i = 0; i < 4; i++) N(P(arm, Q.sph(0.035, 6, 4), iron, Math.cos(i * 1.57) * 0.29, -0.8, 0.04 + Math.sin(i * 1.57) * 0.29)); }
  }
  for (const [l, s] of legsRig(ctx, 0.4, 0.82)) {
    P(l, rockGeo(0.3, 40 + s, 1, 1, 1.15, 1), rock, 0, -0.22, 0);
    P(l, rockGeo(0.34, 42 + s, 1, 1.1, 0.6, 1.3), rockD, 0, -0.64, 0.1);
  }
  sparks(body, 12, [1.8, 1.2, 1.2, 0, 1.9, 0], g, 0.14 * S, 5, 0.3);
  return 3.0;
}

// ---------- BOSS: Vulkra the Forgemother - living furnace-queen ----------
function vulkra(ctx) {
  const { body, parts, def } = ctx; const S = ctx.S;
  const g = def.glow ?? def.accent;
  const obs = tm(0xffffff, { map: stoneTex(lighten(def.color, 0.1), 13), emap: crackTex(13), emissive: g, ei: 1.1, flat: true });
  const obsD = tm(0x1c1412, { flat: true }), bronze = tm(0xb87a3a), bronzeD = tm(0x6a4220), iron = tm(0xffffff, { map: plateTexM(0x3a3236, 0xb87a3a, 'vk') });
  const glowM = gl(g), gold = gl(0xffc04a), core = tm(0x442200, { emissive: 0xff7a1a, ei: 1.15, pulse: [0.35, 2.5] }), magma = tm(0xffffff, { map: crackTex(13), emissive: g, ei: 1.2, emap: crackTex(13) });
  // legs: obsidian pillars, molten knees, clawed feet
  for (const [l, s] of legsRig(ctx, 0.42, 1.0)) {
    P(l, rockGeo(0.3, 50 + s, 1, 1, 1.4, 1), obs, 0, -0.25, 0);
    N(P(l, Q.sph(0.17, 10, 8), glowM, 0, -0.55, 0.06));
    P(l, rockGeo(0.27, 52 + s, 1, 1, 1.3, 1), obsD, 0, -0.75, 0.02);
    P(l, rockGeo(0.33, 54 + s, 1, 1.1, 0.55, 1.4), obs, 0, -0.98, 0.12);
    for (let i = 0; i < 3; i++) P(l, hornGeo(0.06, 0.24, -0.4), obsD, (i - 1) * 0.14, -1.02, 0.44, Math.PI / 2, 0, 0);
  }
  // segmented obsidian skirt with glowing gaps
  P(body, Q.cyl(0.62, 0.7, 0.5, 16), magma, 0, 0.98, 0);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; P(body, Q.rbox(0.36, 0.62, 0.08, 0.03), iron, Math.sin(a) * 0.72, 0.84, Math.cos(a) * 0.72, 0.22, a, 0); }
  // furnace torso
  P(body, L([[0.68, 1.15], [0.82, 1.4], [0.92, 1.8], [0.9, 2.15], [0.72, 2.45], [0.4, 2.6]], 18), iron);
  for (const y of [1.3, 1.95, 2.35]) P(body, Q.tor(y === 1.95 ? 0.93 : y === 1.3 ? 0.76 : 0.75, 0.05, 6, 24), bronze, 0, y, 0, Math.PI / 2, 0, 0);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; N(P(body, Q.sph(0.035, 6, 4), bronzeD, Math.sin(a) * 0.95, 1.95, Math.cos(a) * 0.95)); }
  // the furnace maw
  P(body, Q.cyl(0.38, 0.38, 0.1, 18), core, 0, 1.72, 0.84, Math.PI / 2 - 0.1, 0, 0);
  P(body, Q.tor(0.4, 0.07, 6, 20), bronze, 0, 1.72, 0.86, -0.1, 0, 0);
  for (const x of [-0.24, -0.12, 0, 0.12, 0.24]) P(body, Q.box(0.04, 0.72 - Math.abs(x) * 1.2, 0.05), obsD, x, 1.72, 0.92, -0.1, 0, 0);
  for (let i = 0; i < 7; i++) { const a = Math.PI * (1.15 + i * 0.1); N(P(body, Q.box(0.05, 0.1, 0.03), gold, Math.cos(a) * 0.62, 1.72 + Math.sin(a) * 0.62 + 0.66, 0.6, -0.4, 0, a + Math.PI / 2)); } // rune band
  // chimneys
  for (const s of [-1, 1]) {
    P(body, Q.cyl(0.16, 0.2, 1.1, 10), iron, s * 0.45, 2.75, -0.45, -0.25, 0, s * 0.15);
    P(body, Q.tor(0.18, 0.05, 5, 12), bronze, s * 0.53, 3.28, -0.58, Math.PI / 2 - 0.25, 0, s * 0.15);
    N(P(body, Q.cyl(0.14, 0.14, 0.03, 10), glowM, s * 0.53, 3.3, -0.59, -0.25, 0, s * 0.15));
    sparks(body, 12, [0.4, 1.6, 0.4, s * 0.58, 3.3, -0.7], g, 0.18 * S, 20 + s, 0.4);
  }
  // shoulders + arms: hammer (right) and molten claw (left)
  for (const [arm, s] of armsRig(ctx, 1.08, 2.3)) {
    P(arm, rockGeo(0.44, 60 + s, 1, 1.1, 0.85, 1), obs, s * 0.05, 0.06, 0);
    for (let i = 0; i < 3; i++) P(arm, Q.cone(0.1, 0.65 - i * 0.15, 5), obsD, s * (0.05 + i * 0.18), 0.5 - i * 0.08, (i - 1) * 0.12, (i - 1) * 0.3, 0, -s * (0.25 + i * 0.3));
    for (let i = 0; i < 3; i++) N(P(arm, Q.sph(0.035, 6, 4), gold, s * (0.05 + i * 0.18), 0.88 - i * 0.22, (i - 1) * 0.12 - 0.02));
    P(arm, rockGeo(0.32, 62 + s, 1, 1, 1.3, 1), obsD, 0, -0.5, 0);
    N(P(arm, Q.sph(0.16, 8, 6), glowM, 0, -0.8, 0.02));
    P(arm, L([[0.28, -1.35], [0.34, -1.1], [0.3, -0.85]], 12), iron);
    P(arm, Q.tor(0.33, 0.05, 5, 14), bronze, 0, -1.1, 0, Math.PI / 2, 0, 0);
  }
  { const A = parts.armR; // forge hammer fist
    P(A, Q.cyl(0.08, 0.08, 0.5, 8), bronzeD, 0, -1.55, 0.1);
    P(A, Q.rbox(0.85, 0.56, 0.56, 0.07), iron, 0, -1.95, 0.12);
    P(A, Q.rbox(0.9, 0.09, 0.6, 0.03), bronze, 0, -1.7, 0.12); P(A, Q.rbox(0.9, 0.09, 0.6, 0.03), bronze, 0, -2.2, 0.12);
    for (const s of [-1, 1]) P(A, Q.cone(0.1, 0.25, 4), obsD, s * 0.52, -1.95, 0.12, 0, 0, -s * Math.PI / 2);
    N(P(A, Q.box(0.5, 0.05, 0.05), glowM, 0, -1.88, 0.41)); N(P(A, Q.box(0.5, 0.05, 0.05), glowM, 0, -2.02, 0.41)); for (const x of [-0.2, 0, 0.2]) N(P(A, Q.sph(0.04, 6, 4), gold, x, -1.95, 0.41)); }
  { const A = parts.armL; // molten claw
    P(A, rockGeo(0.3, 70, 1, 1.1, 0.9, 1), obs, 0, -1.5, 0.08); N(P(A, Q.sph(0.14, 10, 8), core, 0, -1.55, 0.32));
    for (let i = 0; i < 4; i++) P(A, hornGeo(0.06, 0.42, 0.35), obsD, (i - 1.5) * 0.16, -1.65, 0.18, Math.PI - 0.3, 0, (i - 1.5) * 0.15);
    sparks(A, 10, [0.5, 0.5, 0.5, 0, -1.9, 0.3], g, 0.16 * S, 22, 1.0); }
  // head: obsidian mask, crown of glowing spires, molten hair
  const H = parts.head = pv(body, 0, 2.8, 0.3);
  P(H, rockGeo(0.22, 79, 1), obsD, 0, -0.2, -0.06);
  P(H, rockGeo(0.4, 80, 1, 0.95, 1.1, 1), obsD, 0, 0.14, -0.04);
  P(H, Q.sph(0.34, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), iron, 0, 0.12, 0.06, 0, 0, 0, 0.95, 1.12, 1.05);
  slitEyes(H, 0.13, 0.12, 0.4, 0.06, gl(0xffe08a), 0.3, 0.42);
  N(P(H, Q.box(0.18, 0.025, 0.05), glowM, 0, -0.06, 0.39));
  for (const s of [-1, 1]) N(P(H, Q.box(0.014, 0.2, 0.02), glowM, s * 0.13, -0.04, 0.39)); // molten tear lines
  P(H, Q.tor(0.33, 0.055, 6, 20), bronze, 0, 0.42, 0, Math.PI / 2, 0, 0);
  for (let i = 0; i < 7; i++) { const a = (i - 3) * 0.3, len = 0.85 - Math.abs(i - 3) * 0.14; const sp = grp(H, Math.sin(a) * 0.3, 0.44, Math.cos(a) * 0.1 + 0.02, -0.12, 0, -a * 0.75); P(sp, Q.cone(0.075, len, 5), obsD, 0, len / 2, 0); N(P(sp, Q.sph(0.05, 6, 4), gold, 0, len * 0.98, 0)); N(P(sp, Q.box(0.025, len * 0.5, 0.02), glowM, 0, len * 0.35, 0.045)); }
  for (let i = 0; i < 7; i++) P(H, hornGeo(0.1, 0.85 - Math.abs(i - 3) * 0.08, 0.75, 0), obs, (i - 3) * 0.11, 0.25, -0.22, -0.65, 0, -(i - 3) * 0.12);
  sparks(body, 40, [3.4, 3.6, 2.6, 0, 0.2, 0], g, 0.18 * S, 23, 0.15);
  return 3.5;
}

// ---------- Spiders: Grave Crawler, Glacier Spider ----------
const skullMarkTex = (base, mark, key) => paint(`mskull${base}${mark}${key}`, 128, 64, (x, w, h) => {
  x.fillStyle = css(base); x.fillRect(0, 0, w, h); const r = R(31);
  for (let i = 0; i < 50; i++) { x.fillStyle = r() < 0.5 ? css(base, 0.75) : css(lighten(base, 0.15)); x.globalAlpha = 0.5; x.beginPath(); x.arc(r() * w, r() * h, 2 + r() * 5, 0, 7); x.fill(); } x.globalAlpha = 1;
  const cx = w * 0.25, cy = h * 0.38; x.fillStyle = css(mark); // mark faces +Z on a sphere (u=0.25)
  if (key === 'skull') { x.beginPath(); x.arc(cx, cy, 11, 0, 7); x.fill(); x.fillRect(cx - 6, cy + 5, 12, 9); x.fillStyle = css(base, 0.4); x.beginPath(); x.arc(cx - 4.5, cy, 3.5, 0, 7); x.arc(cx + 4.5, cy, 3.5, 0, 7); x.fill(); }
  else { for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; x.strokeStyle = css(mark); x.lineWidth = 3; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * 13, cy + Math.sin(a) * 10); x.stroke(); } }
  x.fillStyle = css(mark); for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(w * 0.75 + (i - 1.5) * 10, h * 0.3 + (i % 2) * 8, 3, 0, 7); x.fill(); }
});
function spider(ctx) {
  const { body, parts, def } = ctx; const S = ctx.S;
  const ice = /glacier/i.test(def.name || '');
  const c = tm(ice ? darken(def.color, 0.85) : def.color), cD = tm(darken(def.color, ice ? 0.62 : 0.6)), acc = tm(def.accent);
  const eyeC = ice ? 0x80e8ff : (def.glow ?? def.accent), eye = gl(eyeC);
  const tip = ice ? tm(0x0d3a6a) : tm(0xe8e0d0), bone = tm(0xe8e0d0);
  const abdM = ice ? tm(0xffffff, { map: skullMarkTex(def.color, 0x0d47a1, 'flake') }) : tm(0xffffff, { map: skullMarkTex(def.color, def.accent, 'skull'), emap: skullMarkTex(0x000000, def.accent, 'skull'), emissive: 0xffffff, ei: 0.9 });
  const crystal = tm(0xd8f8ff, { emissive: 0x60c8ff, ei: 0.5, flat: true });
  // abdomen faces +Z texture-wise: rotate so the mark sits on top-back
  P(body, Q.sph(0.56, 18, 14), abdM, 0, 0.82, -0.52, -1.0, Math.PI, 0, 1, 1.15, 0.88);
  P(body, Q.sph(0.2, 10, 8), cD, 0, 0.62, -0.05);
  if (ice) { for (let i = 0; i < 7; i++) { const a = i * 0.9; P(body, Q.cone(0.07 + (i % 3) * 0.02, 0.35 + (i % 3) * 0.15, 4), crystal, Math.sin(a) * 0.2, 1.25 - (i % 2) * 0.08, -0.55 + Math.cos(a) * 0.22, Math.cos(a) * 0.5 - 0.2, 0, -Math.sin(a) * 0.5); } sparks(body, 10, [1.4, 0.8, 1.6, 0, 0.4, -0.3], 0xd8f8ff, 0.1 * S, 12, 0.3); }
  else { for (let i = 0; i < 5; i++) P(body, Q.cone(0.06, 0.24 - i * 0.02, 5), bone, 0, 1.28 - i * 0.04, -0.3 - i * 0.16, -0.6 - i * 0.2, 0, 0); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) P(body, Q.sph(0.11, 8, 6), bone, s * 0.36, 1.0 - i * 0.07, -0.35 - i * 0.2, 0, 0, s * 0.6, 1, 0.35, 0.8); }
  const H = parts.head = pv(body, 0, 0.62, 0.2);
  P(H, Q.sph(0.32, 16, 12), c, 0, 0, 0, 0, 0, 0, 1, 0.82, 1.1);
  P(H, Q.sph(0.2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), cD, 0, 0.12, 0.08, -0.2, 0, 0, 1.2, 0.6, 1.2);
  for (const s of [-1, 1]) {
    N(P(H, Q.sph(0.07, 10, 8), eye, s * 0.1, 0.1, 0.3)); N(P(H, Q.sph(0.045, 8, 6), eye, s * 0.2, 0.14, 0.23)); N(P(H, Q.sph(0.035, 8, 6), eye, s * 0.05, 0.2, 0.29));
    P(H, Q.sph(0.08, 8, 6), cD, s * 0.08, -0.12, 0.3); P(H, hornGeo(0.04, 0.2, -0.5), ice ? tm(0x0d3a6a) : bone, s * 0.07, -0.16, 0.34, Math.PI - 0.3, 0, s * 0.15);
  }
  const ang = [0.95, 0.35, -0.25, -0.85];
  const legPv = [pv(body, 0, 0.62, 0), pv(body, 0, 0.62, 0)]; parts.legs.push(...legPv);
  for (let i = 0; i < 8; i++) {
    const s = i < 4 ? -1 : 1, k = i % 4, a = ang[k];
    // two pivots carry alternating legs (spider tetrapod gait) -> far fewer draw calls
    const pvt = legPv[(k + (s > 0 ? 1 : 0)) % 2], l = grp(pvt, s * 0.18, 0, 0.12 - k * 0.12);
    const dx = Math.cos(a), dz = Math.sin(a);
    const kn = [s * dx * 0.48, 0.38, dz * 0.48], an = [s * dx * 0.84, -0.08, dz * 0.84], ft = [s * dx * 0.98, -0.6, dz * 0.98];
    seg(l, [0, 0, 0], kn, 0.06, 0.05, c, 7); P(l, Q.sph(0.06, 8, 6), cD, ...kn);
    seg(l, kn, an, 0.048, 0.04, cD, 7); P(l, Q.sph(0.045, 8, 6), ice ? acc : c, ...an);
    seg(l, an, ft, 0.038, 0.012, tip, 6);
    if (ice) P(l, Q.tor(0.05, 0.016, 4, 8), acc, (kn[0] + an[0]) / 2, (kn[1] + an[1]) / 2, (kn[2] + an[2]) / 2, Math.PI / 2, 0, 0);
  }
  return 1.45;
}

// ---------- Treants: Hollow Sapling ----------
function sapling(ctx) {
  const { body, parts, def } = ctx;
  const bark = tm(0xffffff, { map: barkTex(def.color) }), barkD = tm(0xffffff, { map: barkTex(darken(def.color, 0.7)) }), leaf = tm(def.accent, { flat: true }), leafL = tm(lighten(def.accent, 0.28), { flat: true });
  const hole = tm(0x120a04), eye = gl(0xe4ff6a, 1.8), moss = tm(0x7a9a3a), capR = tm(0xd8a03a), stem = tm(0xf0e4c8);
  for (const [l, s] of legsRig(ctx, 0.2, 0.52)) {
    seg(l, [0, 0.05, 0], [0, -0.38, 0.02], 0.16, 0.2, bark, 9);
    for (let i = 0; i < 3; i++) { const a = -0.6 + i * 0.6; P(l, hornGeo(0.07, 0.3, -0.25), barkD, Math.sin(a) * 0.12, -0.44, Math.cos(a) * 0.12, Math.PI / 2 + 0.25, a, 0); }
  }
  P(body, L([[0.4, 0.45], [0.34, 0.7], [0.31, 1.15], [0.33, 1.55], [0.3, 1.9], [0.22, 2.08]], 12), bark);
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; P(body, hornGeo(0.12, 0.35, -0.3), barkD, Math.sin(a) * 0.3, 0.75, Math.cos(a) * 0.3, Math.PI - 0.5, a, 0); }
  for (const s of [-1, 1]) { N(P(body, Q.sph(0.1, 10, 8), hole, s * 0.13, 1.5, 0.27, 0, 0, s * 0.2, 1, 1.25, 0.5)); N(P(body, Q.sph(0.035, 8, 6), eye, s * 0.13, 1.47, 0.31)); P(body, rockGeo(0.07, 90 + s, 0, 1.6, 0.6, 0.8), barkD, s * 0.14, 1.64, 0.29, 0, 0, -s * 0.3); }
  N(P(body, Q.sph(0.11, 10, 8), hole, 0, 1.24, 0.29, 0, 0, 0, 1.3, 0.55, 0.5));
  for (let i = 0; i < 3; i++) N(P(body, Q.cone(0.025, 0.06, 4), barkD, -0.06 + i * 0.06, 1.28, 0.33, Math.PI, 0, 0));
  for (let i = 0; i < 4; i++) P(body, Q.sph(0.11, 8, 6), moss, Math.sin(i * 1.7) * 0.3, 0.9 + i * 0.28, Math.cos(i * 1.7) * 0.3 - 0.05, 0, i * 1.7, 0, 1, 0.5, 0.45);
  P(body, Q.cyl(0.03, 0.035, 0.12, 6), stem, 0.32, 1.02, 0.08, 0, 0, -0.5); P(body, Q.sph(0.08, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), capR, 0.36, 1.07, 0.08, 0, 0, -0.5);
  const H = parts.head = pv(body, 0, 2.0, 0);
  for (const [x, y, z, r] of [[0, 0.5, 0, 0.52], [0.38, 0.28, 0.08, 0.36], [-0.38, 0.32, 0.04, 0.38], [0.08, 0.3, -0.38, 0.36], [-0.15, 0.78, -0.08, 0.32], [0.2, 0.68, 0.2, 0.3], [-0.1, 0.24, 0.36, 0.28]]) P(H, rockGeo(r, Math.round(x * 50 + y * 30 + 100), 1), y > 0.5 ? leafL : leaf, x, y, z);
  for (const s of [-1, 1]) seg(H, [0, -0.05, 0], [s * 0.3, 0.3, 0.05], 0.07, 0.04, barkD, 6);
  for (const [arm, s] of armsRig(ctx, 0.3, 1.72)) {
    seg(arm, [0, 0, 0], [s * 0.25, -0.5, 0.05], 0.09, 0.06, bark, 7); seg(arm, [s * 0.25, -0.5, 0.05], [s * 0.3, -0.95, 0.15], 0.06, 0.04, bark, 6);
    for (let i = 0; i < 3; i++) seg(arm, [s * 0.3, -0.95, 0.15], [s * (0.3 + (i - 1) * 0.08), -1.12, 0.22 + (i === 1 ? 0.05 : 0)], 0.025, 0.01, barkD, 4);
    P(arm, rockGeo(0.12, 110 + s, 0), leafL, s * 0.2, -0.38, -0.02);
  }
  return 2.85;
}

// ---------- BOSS: Grimmoss the Barrowlord - ancient grave-tree ----------
function grimmoss(ctx) {
  const { body, parts, def } = ctx; const S = ctx.S;
  const g = def.glow ?? def.accent;
  const bark = tm(0xffffff, { map: barkTex(lighten(def.color, 0.1)), emap: crackTex(9), emissive: g, ei: 1.0 }), barkD = tm(0xffffff, { map: barkTex(darken(def.color, 0.75)) });
  const moss = tm(0x4a6a28, { flat: true }), mossD = tm(0x2a3e1a), hole = tm(0x050805), glowM = gl(g), core = tm(0x111111, { emissive: g, ei: 1.15, pulse: [0.4, 2] }), bone = tm(0xd8d0bc), stone = tm(0x8a8a84, { flat: true });
  const capM = tm(0x3a5a3a), gill = gl(g);
  for (const [l, s] of legsRig(ctx, 0.4, 0.95)) {
    seg(l, [0, 0.1, 0], [0, -0.75, 0.05], 0.32, 0.4, bark, 10);
    for (let i = 0; i < 5; i++) { const a = -1.2 + i * 0.6; P(l, hornGeo(0.13, 0.6, -0.3), barkD, Math.sin(a) * 0.3, -0.82, Math.cos(a) * 0.3, Math.PI / 2 + 0.3, a, 0); }
  }
  const T = grp(body, 0, 0, 0, 0.1, 0, 0);
  P(T, L([[0.6, 0.85], [0.64, 1.2], [0.7, 1.7], [0.76, 2.1], [0.66, 2.5], [0.42, 2.78]], 16), bark);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; P(T, hornGeo(0.2, 0.7, -0.3), barkD, Math.sin(a) * 0.55, 1.05, Math.cos(a) * 0.55, Math.PI - 0.6, a, 0); }
  // hollow chest with glowing heart caged by root-ribs
  N(P(T, Q.sph(0.4, 14, 10), hole, 0, 1.8, 0.48, 0, 0, 0, 1, 1.2, 0.6));
  P(T, Q.ico(0.2, 1), core, 0, 1.8, 0.55);
  N(P(T, Q.ico(0.3, 0), tm(g, { opacity: 0.25, add: true }), 0, 1.8, 0.55));
  for (let i = 0; i < 4; i++) P(T, Q.tor(0.38, 0.045, 5, 10, Math.PI), barkD, 0, 1.5 + i * 0.2, 0.6, 0, 0, 0, 1, 0.4 + i * 0.05, 1);
  P(T, Q.sph(0.13, 10, 8), bone, -0.3, 1.25, 0.62); for (const s of [-1, 1]) N(P(T, Q.sph(0.03, 6, 4), glowM, -0.3 + s * 0.045, 1.27, 0.74));
  // moss beard + mushrooms + tombstone
  for (let i = 0; i < 9; i++) P(T, Q.cone(0.07, 0.5 + (i % 3) * 0.2, 5), i % 2 ? moss : mossD, (i - 4) * 0.1, 2.25, 0.66 - Math.abs(i - 4) * 0.03, Math.PI + 0.15, 0, (i - 4) * 0.04);
  for (const [x, y, z, r] of [[0.55, 2.45, 0.2, 0.22], [0.72, 2.3, -0.05, 0.16], [0.45, 2.55, -0.2, 0.13]]) { P(T, Q.cyl(r * 0.25, r * 0.3, r * 0.8, 6), bone, x, y, z); P(T, Q.sph(r, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), capM, x, y + r * 0.35, z, 0, 0, 0, 1, 0.65, 1); N(P(T, Q.cyl(r * 0.95, r * 0.95, 0.02, 12), gill, x, y + r * 0.33, z)); }
  P(T, Q.rbox(0.42, 0.62, 0.12, 0.08), stone, -0.62, 2.5, -0.1, 0.2, 0.3, 0.45);
  sparks(T, 10, [0.8, 0.8, 0.6, 0.55, 2.4, 0], g, 0.16 * S, 31, 0.5);
  // face + antler crown
  const H = parts.head = pv(body, 0, 2.78, 0.42);
  P(H, rockGeo(0.46, 120, 1, 1.05, 1.0, 0.85), barkD, 0, 0.1, 0);
  P(H, rockGeo(0.2, 121, 0, 2.4, 0.5, 1), bark, 0, 0.3, 0.26);
  for (const s of [-1, 1]) { N(P(H, Q.sph(0.11, 10, 8), hole, s * 0.16, 0.14, 0.33, 0, 0, s * 0.3, 1.1, 0.8, 0.5)); N(P(H, Q.sph(0.06, 8, 6), glowM, s * 0.16, 0.13, 0.37)); }
  N(P(H, Q.sph(0.15, 10, 8), hole, 0, -0.12, 0.33, 0, 0, 0, 1.4, 0.6, 0.5)); N(P(H, Q.sph(0.08, 8, 6), glowM, 0, -0.12, 0.33, 0, 0, 0, 1.6, 0.4, 0.5));
  for (let i = 0; i < 5; i++) { N(P(H, Q.cone(0.03, 0.1, 4), bone, -0.14 + i * 0.07, -0.05, 0.4, Math.PI, 0, 0)); N(P(H, Q.cone(0.025, 0.08, 4), bone, -0.1 + i * 0.05, -0.2, 0.38)); }
  const lantern = (x, y, z) => { seg(H, [x, y, z], [x, y - 0.25, z], 0.012, 0.012, mossD, 4); P(H, Q.sph(0.08, 10, 8), glowM, x, y - 0.32, z); };
  for (const s of [-1, 1]) {
    const b0 = [s * 0.25, 0.4, -0.05], b1 = [s * 0.65, 1.05, -0.15], b2 = [s * 1.1, 1.5, -0.25];
    seg(H, b0, b1, 0.17, 0.11, barkD, 7); seg(H, b1, b2, 0.11, 0.04, barkD, 6);
    const c1 = [s * 0.45, 1.6, 0.05], c2 = [s * 1.0, 0.95, 0.1], c3 = [s * 1.35, 1.25, -0.1];
    seg(H, b1, c1, 0.08, 0.025, barkD, 5); seg(H, [s * 0.85, 1.25, -0.2], c2, 0.07, 0.025, barkD, 5); seg(H, [s * 0.95, 1.35, -0.2], c3, 0.06, 0.02, barkD, 5); seg(H, [s * 0.4, 0.75, -0.08], [s * 0.15, 1.2, -0.3], 0.07, 0.02, barkD, 5);
    lantern(...c2); lantern(s * 0.75, 1.15, -0.17); lantern(...b2.map((v, i) => (i === 1 ? v - 0.02 : v)));
    for (let i = 0; i < 3; i++) P(H, Q.cone(0.035, 0.4, 4), mossD, s * (0.5 + i * 0.2), 0.95 + i * 0.12, -0.12, Math.PI, 0, 0);
    P(H, rockGeo(0.2, 130 + s, 1), moss, s * 0.7, 1.15, -0.2);
  }
  // long clawed arms
  for (const [arm, s] of armsRig(ctx, 1.0, 2.35)) {
    P(arm, rockGeo(0.4, 140 + s, 1, 1.1, 0.9, 1), barkD, s * -0.05, 0.05, 0); P(arm, rockGeo(0.2, 145 + s, 1), moss, s * 0.05, 0.32, -0.05);
    seg(arm, [0, 0, 0], [s * 0.15, -0.9, 0.1], 0.22, 0.16, bark, 9); seg(arm, [s * 0.15, -0.9, 0.1], [s * 0.1, -1.7, 0.32], 0.16, 0.12, bark, 8);
    P(arm, rockGeo(0.18, 150 + s, 1), moss, s * 0.12, -0.6, -0.08);
    for (let i = 0; i < 4; i++) P(arm, hornGeo(0.05, 0.55, -0.35), barkD, s * 0.1 + (i - 1.5) * 0.09, -1.72, 0.35, Math.PI - 0.5, 0, (i - 1.5) * 0.25);
  }
  sparks(body, 36, [4, 3.4, 3, 0, 0.3, 0], g, 0.16 * S, 33, 0.12);
  return 3.9;
}

// ---------- Yeti-type: Frost Troll, Snowmaul ----------
function snowmaul(ctx) {
  const { body, parts, def } = ctx;
  const fur = tm(0xffffff, { map: furTex(0xcdd8e4, 0.7, 0.35) }), face = tm(def.accent), faceL = tm(lighten(def.accent, 0.2)), horn = tm(0x3a3a46), claw = tm(0xe8eef2), mouth = tm(0x2a0a14), eye = gl(0x80d8ff), ice = tm(0xc8f4ff, { emissive: 0x80d8ff, ei: 0.4, flat: true });
  P(body, Q.sph(0.86, 20, 16), fur, 0, 1.55, 0, 0, 0, 0, 1, 1.05, 0.9);
  P(body, Q.sph(0.55, 16, 12), tm(0xffffff, { map: furTex(0xb8c4ce, 0.8, 0.3) }), 0, 1.38, 0.42, 0, 0, 0, 1, 1.1, 0.6);
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; P(body, Q.cone(0.16, 0.42, 5), fur, Math.sin(a) * 0.7, 0.92, Math.cos(a) * 0.62, Math.PI + Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35); }
  for (let i = 0; i < 7; i++) { const a = (i / 6 - 0.5) * 2.4; P(body, Q.cone(0.14, 0.4, 5), fur, Math.sin(a) * 0.55, 2.25 - Math.abs(a) * 0.15, -0.35 + Math.cos(a) * 0.05, -0.9, 0, -a * 0.5); }
  for (const [l, s] of legsRig(ctx, 0.44, 0.92)) {
    P(l, Q.sph(0.34, 12, 10), fur, 0, -0.12, 0); P(l, Q.cap(0.25, 0.3, 10), fur, 0, -0.5, 0);
    P(l, Q.rbox(0.42, 0.18, 0.55, 0.08), face, 0, -0.85, 0.1); claws(l, 0, -0.86, 0.38, 3, claw, 0.035, 0.12, 0.12, 1.9);
  }
  const H = parts.head = pv(body, 0, 2.32, 0.38);
  P(H, Q.sph(0.44, 18, 14), fur, 0, 0.05, 0);
  P(H, Q.sph(0.32, 16, 12), face, 0, -0.06, 0.22, 0, 0, 0, 1.05, 0.95, 0.75);
  P(H, Q.sph(0.16, 12, 8), faceL, 0, -0.14, 0.4, 0, 0, 0, 1.4, 0.75, 0.7);
  P(H, Q.sph(0.4, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.35), fur, 0, 0.08, 0.06, 0.35, 0, 0, 1.05, 1, 1);
  N(P(H, Q.sph(0.1, 10, 8), mouth, 0, -0.2, 0.43, 0, 0, 0, 1.6, 0.7, 0.6));
  for (const s of [-1, 1]) {
    N(P(H, Q.cone(0.03, 0.09, 5), claw, s * 0.08, -0.15, 0.48, Math.PI, 0, 0)); N(P(H, Q.cone(0.03, 0.08, 5), claw, s * 0.12, -0.26, 0.46));
    N(P(H, Q.sph(0.045, 8, 6), eye, s * 0.13, 0.04, 0.42, 0, 0, -s * 0.3, 1.2, 0.7, 0.5));
    P(H, tubeGeo('ramhorn' + s, [[s * 0.3, 0.22, -0.05], [s * 0.55, 0.35, -0.15], [s * 0.66, 0.12, -0.05], [s * 0.55, -0.08, 0.12], [s * 0.42, 0.0, 0.2]], 0.09, 18, 7, 0.65), horn);
  }
  for (const [arm, s] of armsRig(ctx, 0.85, 2.02)) {
    P(arm, Q.sph(0.34, 12, 10), fur, 0, 0, 0);
    P(arm, Q.cap(0.25, 0.55, 10), fur, s * 0.05, -0.5, 0, 0, 0, s * 0.1);
    for (let i = 0; i < 3; i++) P(arm, Q.cone(0.1, 0.3, 5), fur, s * 0.22, -0.6 - i * 0.18, -0.1, 0, 0, s * 2.2);
    P(arm, Q.sph(0.28, 12, 10), face, s * 0.08, -1.12, 0.05, 0, 0, 0, 1, 0.9, 1.1);
    claws(arm, s * 0.08, -1.3, 0.2, 3, claw, 0.035, 0.14, 0.12);
    P(arm, Q.cone(0.05, 0.22, 4), ice, s * 0.15, -0.95, -0.2, Math.PI, 0, 0);
  }
  return 3.0;
}
function troll(ctx) {
  const { body, parts, def } = ctx;
  const skin = tm(0xffffff, { map: spotTex(def.color, darken(def.color, 0.72)) }), skinD = tm(darken(def.color, 0.75)), hair = tm(def.accent), tusk = tm(0xfff8e1), furL = tm(0xffffff, { map: furTex(0x6d5440) });
  const eye = gl(0xffe066, 1.8), ice = tm(0xc8f4ff, { emissive: 0x80d8ff, ei: 0.45, flat: true }), wood = tm(0xffffff, { map: barkTex(0x6a4a30) }), dark = tm(0x1a0e0a);
  for (const [l, s] of legsRig(ctx, 0.3, 1.0)) {
    seg(l, [0, 0.05, 0], [0, -0.48, 0.12], 0.17, 0.12, skin, 9); P(l, Q.sph(0.12, 8, 6), skinD, 0, -0.48, 0.12);
    seg(l, [0, -0.48, 0.12], [0, -0.88, 0.0], 0.12, 0.1, skin, 9);
    P(l, Q.rbox(0.28, 0.12, 0.42, 0.05), skinD, 0, -0.93, 0.1); claws(l, 0, -0.95, 0.32, 3, dark, 0.025, 0.08, 0.08, 1.9);
  }
  const T = grp(body, 0, 1.0, 0, 0.5, 0, 0);
  P(T, Q.sph(0.46, 14, 12), skin, 0, 0.2, 0.05, 0, 0, 0, 1.05, 1, 0.95);
  P(T, Q.sph(0.56, 16, 12), skin, 0, 0.72, 0.0, 0, 0, 0, 1.15, 1, 0.9);
  for (let i = 0; i < 9; i++) P(T, Q.cone(0.1, 0.42 - i * 0.025, 5), hair, (i % 3 - 1) * 0.15, 1.12 - Math.floor(i / 3) * 0.28, -0.42 - Math.floor(i / 3) * 0.05, -1.3, 0, (i % 3 - 1) * 0.3);
  N(P(body, gk('trollskirt', () => { const gg = new THREE.LatheGeometry([[0.46, 0.68], [0.5, 0.82], [0.44, 1.12]].map(([r, y]) => new THREE.Vector2(r, y)), 14); const p = gg.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.75) { const a = Math.atan2(p.getZ(i), p.getX(i)); p.setY(i, 0.62 + Math.abs(Math.sin(a * 5)) * 0.14); } gg.computeVertexNormals(); return gg; }), tm(0xffffff, { map: furTex(0x6d5440), side: DS })));
  P(body, Q.cyl(0.47, 0.47, 0.07, 14), dark, 0, 1.1, 0.0);
  const H = parts.head = pv(body, 0, 2.28, 0.88);
  P(H, Q.sph(0.3, 16, 12), skin, 0, 0, 0);
  P(H, Q.rbox(0.4, 0.2, 0.3, 0.08), skin, 0, -0.17, 0.1);
  P(H, Q.cone(0.08, 0.36, 8), skin, 0, -0.02, 0.36, Math.PI / 2 + 0.5, 0, 0);
  N(P(H, Q.rbox(0.32, 0.03, 0.05, 0.01), dark, 0, -0.16, 0.26));
  for (const s of [-1, 1]) {
    P(H, hornGeo(0.04, 0.2, 0.3), tusk, s * 0.12, -0.17, 0.22, -0.3, 0, -s * 0.2);
    P(H, Q.cone(0.08, 0.38, 6), skin, s * 0.32, 0.06, -0.02, 0, 0, -s * 1.35, 1, 1, 0.4);
    N(P(H, Q.sph(0.035, 8, 6), eye, s * 0.12, 0.06, 0.26, 0, 0, s * 0.3, 1.3, 0.6, 0.6));
    N(P(H, Q.rbox(0.14, 0.04, 0.06, 0.015), skinD, s * 0.11, 0.12, 0.25, 0, 0, s * 0.35));
  }
  for (let i = 0; i < 6; i++) P(H, Q.cone(0.06, 0.3, 5), hair, (i - 2.5) * 0.06, 0.25, -0.05 - Math.abs(i - 2.5) * 0.03, -0.5, 0, (i - 2.5) * 0.25);
  for (let i = 0; i < 5; i++) P(H, Q.cone(0.05, 0.3, 5), hair, (i - 2) * 0.07, -0.33, 0.12, Math.PI + 0.2, 0, (i - 2) * 0.12);
  for (const [arm, s] of armsRig(ctx, 0.62, 1.95, 0.4)) {
    P(arm, Q.sph(0.2, 12, 8), skin, 0, 0, 0);
    seg(arm, [0, 0, 0], [s * 0.05, -0.62, 0], 0.14, 0.11, skin, 9); P(arm, Q.sph(0.11, 8, 6), skinD, s * 0.05, -0.62, 0);
    seg(arm, [s * 0.05, -0.62, 0], [0, -1.3, 0.1], 0.12, 0.15, skin, 9);
    P(arm, Q.cyl(0.155, 0.155, 0.14, 10), furL, 0, -1.22, 0.09);
    P(arm, Q.sph(0.17, 10, 8), skinD, 0, -1.42, 0.12); claws(arm, 0, -1.55, 0.16, 3, dark, 0.03, 0.1, 0.07);
    for (let i = 0; i < 3; i++) P(arm, Q.cone(0.035, 0.18 + i * 0.05, 4), ice, s * 0.08 + (i - 1) * 0.05, -0.85, -0.12, Math.PI, 0, 0);
  }
  const w = weaponMount(parts.armR, -1.45);
  seg(w, [0, -0.2, 0], [0, 1.1, 0], 0.06, 0.13, wood, 8);
  for (let i = 0; i < 6; i++) { const a = i * 1.3, y = 0.6 + i * 0.09; P(w, Q.cone(0.05, 0.22, 4), ice, Math.cos(a) * 0.11, y, Math.sin(a) * 0.11, Math.sin(a) * 1.4, 0, -Math.cos(a) * 1.4); }
  return 2.8;
}

// ---------- field critters & beasts (polished) ----------
const shellTex = (base, acc) => paint(`mshell${base}${acc}`, 256, 128, (x, w, h) => {
  x.fillStyle = css(darken(base, 0.8)); x.fillRect(0, 0, w, h);
  const hex = (cx, cy, r) => { x.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; x.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.9); } x.closePath(); };
  for (let row = 0; row < 4; row++) for (let i = 0; i < 9; i++) { const cx = i * 32 + (row % 2) * 16, cy = 18 + row * 30; const g = x.createRadialGradient(cx, cy - 4, 2, cx, cy, 16); g.addColorStop(0, css(lighten(base, 0.35))); g.addColorStop(1, css(base)); x.fillStyle = g; hex(cx, cy, 14); x.fill(); x.strokeStyle = css(darken(base, 0.55)); x.lineWidth = 2.5; x.stroke(); x.strokeStyle = css(lighten(acc, 0.2)); x.globalAlpha = 0.5; x.lineWidth = 1; hex(cx, cy, 8); x.stroke(); x.globalAlpha = 1; }
  x.fillStyle = css(darken(base, 0.6)); x.fillRect(0, 0, w, 8);
});
const bandTex = (a, b, n = 6, key = '') => paint(`mband${a}${b}${n}${key}`, 64, 128, (x, w, h) => { for (let i = 0; i < n; i++) { x.fillStyle = css(i % 2 ? b : a); x.fillRect(0, (i * h) / n, w, h / n + 1); } x.fillStyle = 'rgba(255,255,255,.18)'; x.fillRect(0, 0, w, 6); });
const capTex = (base) => paint(`mcap${base}`, 128, 128, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(darken(base, 0.75))); g.addColorStop(0.5, css(base)); g.addColorStop(0.9, css(lighten(base, 0.25))); g.addColorStop(1, css(lighten(base, 0.5))); x.fillStyle = g; x.fillRect(0, 0, w, h); });
const featherTex = (base, tip) => rep(paint(`mfeather${base}${tip}`, 128, 128, (x, w, h) => {
  x.fillStyle = css(base); x.fillRect(0, 0, w, h);
  for (let row = 0; row < 16; row++) for (let i = 0; i < 17; i++) { const cx = i * 8 + (row % 2) * 4, cy = row * 8; const g = x.createLinearGradient(cx, cy - 4, cx, cy + 5); g.addColorStop(0, css(base)); g.addColorStop(1, css(tip)); x.fillStyle = g; x.beginPath(); x.ellipse(cx, cy, 3.6, 5, 0, 0, Math.PI); x.fill(); x.strokeStyle = css(base, 0.6); x.lineWidth = 1; x.stroke(); }
}));

BUILD.turtle = (ctx) => {
  const { body, parts, def } = ctx;
  const shell = tm(0xffffff, { map: shellTex(def.color, def.accent) }), rim = tm(darken(def.color, 0.6)), skin = tm(0xa6c070), skinL = tm(0xd8e8a0), moss = tm(def.accent, { flat: true }), mossD = tm(darken(def.accent, 0.7), { flat: true }), dark = tm(0x2a2010);
  P(body, L([[0.0, 1.08], [0.38, 1.03], [0.66, 0.82], [0.82, 0.5], [0.86, 0.36], [0.8, 0.3], [0.0, 0.3]], 24), shell);
  P(body, Q.tor(0.83, 0.06, 6, 28), rim, 0, 0.34, 0, Math.PI / 2, 0, 0);
  P(body, Q.sph(0.78, 18, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), tm(0xe8d8a0), 0, 0.34, 0, 0, 0, 0, 1, 0.22, 1);
  for (const [x, z, r] of [[0.05, 0.05, 0.26], [-0.25, -0.15, 0.2], [0.25, -0.22, 0.18], [-0.1, 0.3, 0.16]]) P(body, rockGeo(r, Math.round(x * 90 + 7), 1, 1, 0.55, 1), r > 0.2 ? moss : mossD, x, 1.0 - Math.hypot(x, z) * 0.4, z);
  for (let i = 0; i < 7; i++) { const a = i * 0.9; P(body, Q.cone(0.025, 0.2, 4), moss, Math.cos(a) * 0.22, 1.12, Math.sin(a) * 0.18, Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3); }
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; N(P(body, Q.sph(0.04, 6, 4), tm(0xffffff), 0.12 + Math.cos(a) * 0.05, 1.2, 0.12 + Math.sin(a) * 0.05, 0, 0, 0, 1, 0.4, 1)); }
  N(P(body, Q.sph(0.035, 6, 4), tm(0xffd54f), 0.12, 1.22, 0.12));
  const H = parts.head = pv(body, 0, 0.52, 0.86);
  P(H, Q.sph(0.3, 18, 14), skin, 0, 0.04, 0);
  P(H, Q.sph(0.2, 12, 10), skinL, 0, -0.09, 0.12, 0, 0, 0, 1.2, 0.7, 1);
  cuteEyes(H, 0.12, 0.1, 0.23, 0.95, 0x2a1a10);
  N(P(H, Q.tor(0.05, 0.012, 4, 8, Math.PI), dark, 0, -0.06, 0.29, 0, 0, Math.PI));
  for (const s of [-1, 1]) N(P(H, Q.sph(0.045, 8, 6), tm(0xff8a8a, { opacity: 0.6 }), s * 0.19, -0.02, 0.22, 0, 0, 0, 1, 0.5, 0.3));
  P(H, Q.sph(0.06, 8, 6), moss, 0.06, 0.32, 0, 0, 0, -0.6, 0.5, 1.4, 0.3); P(H, Q.sph(0.06, 8, 6), mossD, -0.04, 0.32, 0, 0, 0, 0.6, 0.5, 1.4, 0.3);
  for (const [x, z] of [[-0.55, 0.45], [0.55, 0.45], [-0.55, -0.45], [0.55, -0.45]]) { const l = pv(body, x, 0.32, z); P(l, Q.cap(0.13, 0.1, 10), skin, 0, -0.13, 0); for (let i = 0; i < 3; i++) N(P(l, Q.sph(0.035, 6, 4), skinL, (i - 1) * 0.06, -0.27, 0.1)); parts.legs.push(l); }
  P(body, Q.cone(0.08, 0.2, 8), skin, 0, 0.35, -0.86, -Math.PI / 2 - 0.3, 0, 0);
  return 1.4;
};

BUILD.shroom = (ctx) => {
  const { body, parts, def } = ctx;
  const stem = tm(def.accent), stemL = tm(lighten(def.accent, 0.3)), cap = tm(0xffffff, { map: capTex(def.color) }), spot = tm(0xfffaf0), gill = tm(darken(def.color, 0.55)), dark = tm(0x5a2020);
  P(body, L([[0.3, 0], [0.34, 0.08], [0.29, 0.35], [0.25, 0.62], [0.2, 0.7]], 20), stem);
  P(body, L([[0.37, 0.58], [0.31, 0.63], [0.22, 0.61]], 20), stemL);
  const H = parts.head = pv(body, 0, 0.68, 0);
  P(H, L([[0.0, 0.64], [0.3, 0.61], [0.56, 0.46], [0.72, 0.2], [0.68, 0.06], [0.46, 0.02], [0.2, 0.0]], 28), cap);
  P(H, L([[0.66, 0.06], [0.45, 0.0], [0.2, -0.02]], 24), gill);
  [[0, 0.62, 0, 0.13], [0.38, 0.42, 0.22, 0.1], [-0.36, 0.44, 0.2, 0.11], [0.1, 0.4, -0.42, 0.1], [-0.3, 0.32, -0.36, 0.12], [0.45, 0.28, -0.25, 0.09], [0.2, 0.52, 0.27, 0.08], [-0.05, 0.38, 0.47, 0.09], [-0.5, 0.25, -0.05, 0.08], [0.55, 0.2, 0.1, 0.07]].forEach(([x, y, z, r]) => { const sp = P(H, Q.sph(r, 12, 8), spot, x, y, z); sp.lookAt(x * 3, y * 3 + 0.5, z * 3); sp.scale.z = 0.35; });
  sparks(H, 8, [1.4, 0.6, 1.4, 0, 0.3, 0], 0xfff0c0, 0.12 * ctx.S, 41, 0.5);
  cuteEyes(body, 0.11, 0.42, 0.27, 1.05, 0x3a1a10);
  N(P(body, Q.tor(0.04, 0.012, 4, 8, Math.PI), dark, 0, 0.3, 0.3, 0, 0, Math.PI));
  for (const s of [-1, 1]) N(P(body, Q.sph(0.04, 8, 6), tm(0xff8a8a, { opacity: 0.6 }), s * 0.17, 0.33, 0.27, 0, 0, 0, 1, 0.5, 0.3));
  parts.armL = pv(body, -0.27, 0.36, 0.02); parts.armR = pv(body, 0.27, 0.36, 0.02);
  for (const [arm, s] of [[parts.armL, -1], [parts.armR, 1]]) P(arm, Q.cap(0.05, 0.1, 8), stemL, s * 0.03, -0.08, 0, 0, 0, s * 0.4);
  for (const [x, z] of [[-0.15, 0.08], [0.15, 0.08]]) { const l = pv(body, x, 0.12, z); P(l, Q.sph(0.11, 12, 8), tm(darken(def.accent, 0.85)), 0, -0.06, 0.04); parts.legs.push(l); }
  return 1.7;
};

BUILD.blob = (ctx) => {
  const { body, parts, def } = ctx;
  const segM = tm(0xffffff, { map: bandTex(def.color, lighten(def.color, 0.25), 4, 'g') }), back = tm(def.accent), dark = tm(0x2a1010), leg = tm(darken(def.accent, 0.8)), belly = tm(lighten(def.color, 0.45));
  const H = parts.head = pv(body, 0, 0, 0);
  for (let i = 0, z = 0.25; i < 5; z -= (0.46 - i * 0.06 + 0.4 - i * 0.06) * 0.74, i++) { const r = 0.46 - i * 0.06, y = r * 0.9 + Math.sin(i * 1.3) * 0.05;
    P(H, Q.sph(r, 20, 14), segM, 0, y, z, 0.3, 0, 0, 1, 0.88, 1);
    P(H, Q.sph(r * 0.32, 10, 8), back, 0, y + r * 0.78, z - 0.04, 0, 0, 0, 1.4, 0.6, 1);
    for (const s of [-1, 1]) { P(H, Q.cap(0.045, 0.08, 6), leg, s * r * 0.62, 0.06, z + 0.05, 0.3, 0, s * 0.3); N(P(H, Q.sph(r * 0.18, 8, 6), back, s * r * 0.72, y + r * 0.25, z, 0, 0, 0, 0.6, 1, 1)); }
  }
  P(H, Q.sph(0.36, 14, 10), belly, 0, 0.36, 0.38, 0, 0, 0, 1, 0.8, 0.5);
  cuteEyes(H, 0.16, 0.6, 0.6, 1.1, 0x1a2a10);
  N(P(H, Q.tor(0.06, 0.014, 4, 8, Math.PI), dark, 0, 0.42, 0.7, 0, 0, Math.PI));
  for (const s of [-1, 1]) { P(H, hornGeo(0.03, 0.12, -0.6), tm(0x6a4a20), s * 0.07, 0.34, 0.68, Math.PI * 0.85, 0, s * 0.4); N(P(H, Q.sph(0.05, 8, 6), tm(0xff8a8a, { opacity: 0.6 }), s * 0.26, 0.48, 0.64, 0, 0, 0, 1, 0.5, 0.3)); }
  for (const s of [-1, 1]) { P(H, tubeGeo('ant' + s, [[s * 0.12, 0.82, 0.42], [s * 0.18, 1.0, 0.45], [s * 0.3, 1.08, 0.38]], 0.022, 8, 5), back); P(H, Q.sph(0.06, 8, 6), tm(def.accent, { emissive: def.accent, ei: 0.3 }), s * 0.31, 1.09, 0.38); }
  return 1.3;
};

BUILD.quad = (ctx) => {
  const { body, parts, def } = ctx; const S = ctx.S;
  const n = (def.name || '').toLowerCase(), boar = !!def.tusks, magma = !boar && !!def.glow && /magma|hound/.test(n), elite = !!def.elite;
  const g = def.glow ?? def.accent;
  const fur = magma ? tm(0xffffff, { map: stoneTex(lighten(def.color, 0.06), 17), emap: crackTex(17, 0.45), emissive: g, ei: 1.0 }) : tm(0xffffff, { map: furTex(def.color, 0.7, 0.2) });
  const furL = tm(0xffffff, { map: furTex(boar ? lighten(def.color, 0.25) : def.accent, 0.75, 0.25) }), furD = tm(darken(def.color, 0.6)), hoof = tm(0x2a2018), nose = tm(boar ? 0xd08a80 : 0x1a1418), dark = tm(0x140c0a);
  const eyeM = def.glow ? gl(g, 1.1) : tm(0x1a0e0a), ivory = tm(0xf8f0dc), glowM = gl(g);
  // torso: barrel + chest + haunch
  P(body, Q.cap(0.4, 0.62, 14), fur, 0, 0.98, -0.02, Math.PI / 2, 0, 0, 1, 1, boar ? 1.05 : 0.95);
  P(body, Q.sph(boar ? 0.5 : 0.44, 16, 12), fur, 0, boar ? 1.06 : 1.02, 0.42, 0, 0, 0, 0.95, 1, 0.9);
  P(body, Q.sph(0.4, 14, 10), fur, 0, 0.98, -0.5, 0, 0, 0, 0.95, 0.95, 0.9);
  if (boar) for (let i = 0; i < 10; i++) P(body, Q.cone(0.07, 0.3 - Math.abs(i - 3) * 0.02, 5), furD, (i % 2 - 0.5) * 0.06, 1.44 - Math.abs(i - 3) * 0.025, 0.65 - i * 0.14, -0.35, 0, 0);
  else for (let i = 0; i < 8; i++) P(body, Q.cone(0.11, 0.34, 5), i < 5 ? furL : fur, (i % 2 - 0.5) * 0.12, 1.35 - i * 0.02, 0.55 - i * 0.13, -1.0, 0, (i % 2 - 0.5) * 0.4);
  if (!boar) for (let i = 0; i < 7; i++) { const a = (i / 6 - 0.5) * 2.6; P(body, Q.cone(0.1, 0.36, 5), magma ? fur : furL, Math.sin(a) * 0.36, 1.1 + Math.cos(a) * 0.26, 0.62, -1.25, 0, -a * 0.8); } // neck ruff
  if (magma) for (let i = 0; i < 6; i++) P(body, Q.cone(0.06, 0.32 - i * 0.03, 5), glowM, 0, 1.42 - i * 0.02, 0.45 - i * 0.18, -0.6, 0, 0);
  if (elite) { // old scars & broken arrows
    for (let i = 0; i < 3; i++) { const sh = grp(body, -0.15 + i * 0.18, 1.32, -0.15 - i * 0.2, -0.5 + i * 0.3, 0, 0.3 - i * 0.3); seg(sh, [0, 0, 0], [0, 0.45, 0], 0.012, 0.012, tm(0x8a6a40), 4); N(P(sh, Q.box(0.06, 0.1, 0.005), tm(0xe0e0e0), 0, 0.42, 0)); }
    for (let i = 0; i < 3; i++) N(P(body, Q.box(0.03, 0.22, 0.02), tm(0xd8b8a0), 0.4, 1.0 + i * 0.06, 0.2 - i * 0.12, 0.5, 0, 0.2));
  }
  // head
  const H = parts.head = pv(body, 0, boar ? 1.1 : 1.18, boar ? 0.82 : 0.78);
  if (boar) {
    P(H, Q.rbox(0.54, 0.5, 0.55, 0.16), fur, 0, 0, 0.12);
    P(H, Q.rbox(0.36, 0.3, 0.36, 0.12), fur, 0, -0.08, 0.46);
    P(H, Q.cyl(0.16, 0.16, 0.06, 16), nose, 0, -0.06, 0.66, Math.PI / 2, 0, 0, 1.15, 1, 1);
    for (const s of [-1, 1]) {
      N(P(H, Q.sph(0.035, 6, 4), tm(0x5a2a2a), s * 0.06, -0.06, 0.7));
      P(H, hornGeo(elite ? 0.065 : 0.05, elite ? 0.48 : 0.34, 0.45, 0), ivory, s * 0.17, -0.16, 0.5, -0.35, 0, -s * 0.5);
      if (elite) P(H, Q.tor(0.05, 0.015, 4, 10), tm(0xd4a440), s * 0.2, -0.1, 0.53, Math.PI / 2 - 0.3, 0, -s * 0.5);
      P(H, Q.cone(0.11, 0.26, 6), fur, s * 0.24, 0.3, -0.02, -0.4, 0, -s * 0.7, 1, 1, 0.5);
      N(P(H, Q.sph(0.045, 8, 6), eyeM, s * 0.17, 0.08, 0.38)); N(P(H, Q.sph(0.014, 6, 4), tm(0xffffff, { emissive: 0xffffff }), s * 0.18, 0.1, 0.42));
      N(P(H, Q.rbox(0.13, 0.035, 0.04, 0.015), dark, s * 0.15, 0.15, 0.4, 0, 0, s * 0.4));
    }
    if (elite) N(P(H, Q.box(0.03, 0.3, 0.02), tm(0xd8c0a8), 0.12, 0.08, 0.4, 0, 0, 0.5));
  } else {
    P(H, Q.sph(0.27, 16, 12), fur, 0, 0.02, 0.05, 0, 0, 0, 1, 0.95, 1.05);
    P(H, Q.cap(0.11, 0.24, 10), fur, 0, -0.06, 0.3, Math.PI / 2 - 0.1, 0, 0);
    P(H, Q.cap(0.075, 0.18, 8), furL, 0, -0.13, 0.28, Math.PI / 2 + 0.1, 0, 0);
    P(H, Q.sph(0.05, 8, 6), nose, 0, -0.02, 0.5);
    if (magma) N(P(H, Q.box(0.14, 0.03, 0.2), glowM, 0, -0.1, 0.32));
    for (const s of [-1, 1]) {
      P(H, Q.cone(0.1, 0.3, 4), fur, s * 0.15, 0.3, -0.02, -0.15, 0, -s * 0.3, 1, 1, 0.55); N(P(H, Q.cone(0.06, 0.2, 4), furD, s * 0.15, 0.29, 0.01, -0.15, 0, -s * 0.3, 1, 1, 0.4));
      N(P(H, Q.sph(0.045, 8, 6), eyeM, s * 0.12, 0.08, 0.24, 0, s * 0.3, -s * 0.35, 1.3, 0.6, 0.5));
      N(P(H, Q.cone(0.018, 0.06, 5), ivory, s * 0.05, -0.12, 0.44, Math.PI, 0, 0));
    }
  }
  // legs
  for (const [x, z] of [[-0.26, 0.45], [0.26, 0.45], [-0.26, -0.5], [0.26, -0.5]]) {
    const l = pv(body, x, 0.82, z); const front = z > 0;
    P(l, Q.cap(boar ? 0.12 : 0.1, 0.32, 8), fur, 0, -0.22, front ? 0 : -0.03);
    P(l, Q.cap(boar ? 0.085 : 0.07, 0.26, 8), boar ? furD : fur, 0, -0.52, front ? 0.02 : 0.02);
    if (boar) P(l, Q.cyl(0.09, 0.1, 0.12, 8), hoof, 0, -0.74, 0.03); else { P(l, Q.rbox(0.15, 0.08, 0.2, 0.035), furD, 0, -0.76, 0.06); claws(l, 0, -0.78, 0.15, 3, ivory, 0.014, 0.05, 0.035, 1.9); }
    parts.legs.push(l);
  }
  const tp = pv(body, 0, 1.1, -0.82, 'tail'), tb = grp(tp, 0, -1.1, 0.82);
  if (boar) P(tb, tubeGeo('boartail', [[0, 1.1, -0.82], [0, 1.0, -0.98], [0.05, 0.85, -1.0]], 0.035, 8, 5, 0.6), furD);
  else { const tg = tubeGeo('wolftail', [[0, 1.12, -0.82], [0, 1.08, -1.15], [0, 0.85, -1.4]], 0.12, 10, 7, 0.75); P(tb, tg, fur); if (magma) { for (let i = 0; i < 4; i++) N(P(tb, Q.cone(0.07, 0.3, 5), glowM, (i - 1.5) * 0.04, 0.78, -1.42, Math.PI + 0.6 + i * 0.15, 0, (i - 1.5) * 0.3)); sparks(tb, 8, [0.3, 0.6, 0.3, 0, 0.7, -1.45], g, 0.14 * S, 43, 0.8); } else P(tb, Q.sph(0.08, 8, 6), furL, 0, 0.82, -1.42); }
  if (magma) sparks(body, 10, [1, 0.8, 1.6, 0, 1.1, 0], g, 0.12 * S, 44, 0.3);
  return 1.75;
};

const ghostTex = (base, key = '') => paint(`mghost${base}${key}`, 64, 128, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(darken(base, 0.35))); g.addColorStop(0.55, css(base)); g.addColorStop(1, css(lighten(base, 0.35))); x.fillStyle = g; x.fillRect(0, 0, w, h); x.strokeStyle = css(darken(base, 0.7)); x.globalAlpha = 0.4; for (let i = 0; i < 8; i++) { x.beginPath(); x.moveTo(i * 8 + 4, 0); x.lineTo(i * 8 + 2, h); x.stroke(); } });
function robeGeo(key, r0, top, tatter) {
  return gk('robe' + key, () => { const gg = new THREE.LatheGeometry([[r0, 0.35], [r0 * 0.92, 0.6], [r0 * 0.74, 1.1], [r0 * 0.66, 1.6], [r0 * 0.55, 1.9], [0.12, top]].map(([r, y]) => new THREE.Vector2(r, y)), 24); const p = gg.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.4) { const a = Math.atan2(p.getZ(i), p.getX(i)); p.setY(i, 0.35 - Math.max(0, Math.sin(a * 7)) * tatter - Math.max(0, Math.sin(a * 3 + 1)) * tatter * 0.5); } gg.computeVertexNormals(); return gg; });
}
function featherWing(span, depth) { // flat wing with scalloped feather-tip trailing edge (XZ plane, +X out, +Z.. back is -Z)
  return gk(`fw${span},${depth}`, () => { const s = new THREE.Shape(); s.moveTo(0, -0.06); s.lineTo(span, -0.1); let px = span;
    for (let k = 1; k <= 7; k++) { const x1 = span * (1 - k / 7), d = depth * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, (k + 0.5) / 7))), cx = (px + x1) / 2; s.quadraticCurveTo(cx + span * 0.02, d * 1.25, x1, d * (k === 7 ? 0.6 : 0.8)); px = x1; }
    s.closePath(); const g = new THREE.ShapeGeometry(s, 6); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.5, uv.getY(i) * 1.5); g.rotateX(Math.PI / 2); return g; });
}
BUILD.flyer = (ctx) => {
  const { body, parts, def } = ctx; const S = ctx.S, n = (def.name || '').toLowerCase();
  parts.float = true;
  const g = def.glow ?? def.accent;
  if (def.wings) { // ---- Crag Harpy: cute feathered bird-sprite ----
    const fea = tm(0xffffff, { map: featherTex(def.color, def.accent) }), feaL = tm(0xffffff, { map: featherTex(lighten(def.accent, 0.2), lighten(def.accent, 0.5)) }), beak = tm(0xe8b040), talon = tm(0x3a2a1a), tip = tm(def.accent), col = tm(def.color), colD = tm(darken(def.color, 0.65));
    P(body, L([[0.05, 0.85], [0.3, 1.05], [0.38, 1.45], [0.3, 1.82], [0.15, 1.98]], 18), fea);
    P(body, Q.sph(0.26, 14, 10), feaL, 0, 1.4, 0.14, 0, 0, 0, 1, 1.3, 0.7);
    const H = parts.head = pv(body, 0, 2.18, 0);
    P(H, Q.sph(0.32, 18, 14), feaL); P(H, Q.sph(0.33, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), fea, 0, 0.02, -0.02);
    cuteEyes(H, 0.12, 0.02, 0.26, 1.0, 0x8a2a1a);
    P(H, Q.cone(0.07, 0.18, 8), beak, 0, -0.08, 0.32, Math.PI / 2, 0, 0);
    for (let i = 0; i < 5; i++) P(H, hornGeo(0.05, 0.42 - Math.abs(i - 2) * 0.06, 0.6), i % 2 ? tip : col, (i - 2) * 0.07, 0.26, -0.05, -0.3, 0, -(i - 2) * 0.25);
    for (const s of [-1, 1]) N(P(H, Q.sph(0.045, 8, 6), tm(0xff8a8a, { opacity: 0.6 }), s * 0.2, -0.07, 0.24, 0, 0, 0, 1, 0.5, 0.3));
    parts.wingL = pv(body, -0.3, 1.72, 0); parts.wingR = pv(body, 0.3, 1.72, 0);
    for (const [w, s] of [[parts.wingL, -1], [parts.wingR, 1]]) {
      const ww = grp(w); ww.scale.x = s;
      N(P(ww, featherWing(1.1, 0.62), tm(0xffffff, { map: featherTex(def.accent, def.color), side: DS }), 0, -0.02, 0));
      N(P(ww, featherWing(0.8, 0.32), tm(0xffffff, { map: featherTex(def.color, lighten(def.accent, 0.3)), side: DS }), 0, 0.01, 0));
      P(ww, Q.cap(0.07, 0.75, 8), fea, 0.45, 0.02, 0.0, 0, 0, Math.PI / 2, 1, 1, 0.7);
    }
    for (let i = 0; i < 5; i++) P(body, Q.cap(0.06, 0.4, 6), i % 2 ? tip : colD, (i - 2) * 0.08, 0.9, -0.28, -0.9, (i - 2) * 0.3, 0, 1, 1, 0.4);
    for (const s of [-1, 1]) { P(body, Q.cyl(0.04, 0.03, 0.42, 8), beak, s * 0.12, 0.66, 0); claws(body, s * 0.12, 0.44, 0.04, 3, talon, 0.018, 0.08, 0.04, 2.2); P(body, Q.sph(0.09, 10, 8), fea, s * 0.12, 0.86, 0); }
    return 2.6;
  }
  if (/wisp/.test(n)) { // ---- Barrow Wisp: cute will-o'-wisp flame ----
    const H = parts.head = pv(body, 0, 1.0, 0);
    const flame = tm(lighten(def.color, 0.2), { emissive: def.color, ei: 0.55 }), aura = tm(def.color, { opacity: 0.16, add: true });
    const prof = [[0.0, -0.45], [0.26, -0.32], [0.38, -0.08], [0.34, 0.18], [0.2, 0.48], [0.06, 0.78], [0.0, 0.9]];
    P(H, L(prof, 20), flame);
    N(P(H, L(prof, 16), aura, 0, -0.04, 0, 0, 0, 0, 1.35, 1.25, 1.35));
    for (let i = 0; i < 3; i++) P(H, hornGeo(0.08, 0.38 - i * 0.06, 0.6, (i - 1) * 0.5), flame, (i - 1) * 0.14, 0.32, -0.05, -0.3, 0, -(i - 1) * 0.4);
    cuteEyes(H, 0.13, 0.0, 0.3, 1.35, 0x0a3a20);
    N(P(H, Q.tor(0.045, 0.012, 4, 8, Math.PI), tm(0x0a3a20), 0, -0.12, 0.35, 0, 0, Math.PI));
    for (const s of [-1, 1]) N(P(H, Q.sph(0.045, 8, 6), tm(0xffffff, { opacity: 0.5 }), s * 0.2, -0.08, 0.3, 0, 0, 0, 1, 0.5, 0.3));
    for (let i = 0; i < 4; i++) N(P(H, Q.cone(0.1 - i * 0.015, 0.4, 6), aura, Math.sin(i * 2) * 0.12, -0.6 - i * 0.1, Math.cos(i * 2) * 0.1 - 0.05, Math.PI + Math.sin(i) * 0.3, 0, Math.cos(i) * 0.3));
    sparks(H, 14, [1.2, 1.0, 1.2, 0, -0.5, 0], g, 0.16 * S, 51, 1.1);
    return 2.0;
  }
  // ---- robed ghosts: Rime Wraith (icy, ranged) and Sepulcher Shade (scythe, soul lantern) ----
  const wraith = /rime|wraith/.test(n) || def.ranged;
  const robeM = tm(0xffffff, { map: ghostTex(def.color, wraith ? 'w' : 's'), side: DS }), dark = tm(darken(def.color, wraith ? 0.6 : 0.5), { side: DS }), void_ = tm(0x03050a), eye = gl(g, 1.3), ice = tm(0xd8f8ff, { emissive: g, ei: 0.6, flat: true });
  N(P(body, robeGeo(wraith ? 'w' : 's', wraith ? 0.55 : 0.6, 2.05, wraith ? 0.3 : 0.4), robeM));
  P(body, L([[0.44, 0.9], [0.4, 1.2], [0.32, 1.5]], 20), dark);
  P(body, L([[0.18, 1.82], [0.38, 1.76], [0.5, 1.6], [0.52, 1.54]], 20), dark);
  const H = parts.head = pv(body, 0, 2.15, 0);
  P(H, Q.sph(0.34, 20, 14, Math.PI / 2 + 0.8, Math.PI * 2 - 1.6, 0, Math.PI * 0.78), dark, 0, 0, 0, -0.2, 0, 0);
  P(H, hornGeo(0.16, 0.4, 0.8), dark, 0, 0.15, -0.2, -1.1, 0, 0);
  N(P(H, Q.sph(0.27, 16, 12), void_, 0, -0.04, 0.05, 0, 0, 0, 1, 1.1, 0.8));
  slitEyes(H, 0.09, 0.0, 0.25, 0.05, eye, 0.3, 0.55);
  if (wraith) {
    for (let i = 0; i < 7; i++) { const a = ((i - 3) / 3) * 1.1; iceCrystal(H, Math.sin(a) * 0.3, 0.28 - Math.abs(i - 3) * 0.03, Math.cos(a) * 0.12, 0.35 - Math.abs(i - 3) * 0.06, ice, -0.2, -a * 0.6, 0.05); }
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) iceCrystal(body, s * (0.4 + i * 0.12), 1.72 - i * 0.05, -0.05, 0.3 - i * 0.08, ice, 0, -s * (0.7 + i * 0.3), 0.05);
    sparks(body, 16, [1.6, 2.0, 1.4, 0, 0.3, 0], 0xd8f8ff, 0.12 * S, 52, 0.35);
  } else {
    for (let i = 0; i < 9; i++) P(body, Q.tor(0.06, 0.018, 4, 8), tm(0x5a6870), Math.cos(i * 0.6) * 0.42, 1.0 + i * 0.07, Math.sin(i * 0.6) * 0.42, i % 2 ? 0 : Math.PI / 2, i * 0.6, 0.4);
    sparks(body, 12, [1.4, 1.8, 1.4, 0, 0.3, 0], g, 0.12 * S, 53, -0.3);
  }
  N(P(body, Q.ico(0.12, 1), gl(g, 1.1), 0, 1.5, 0.42));
  parts.armL = pv(body, -0.44, 1.8, 0); parts.armR = pv(body, 0.44, 1.8, 0); parts.humanoid = true;
  for (const [arm, s] of [[parts.armL, -1], [parts.armR, 1]]) {
    N(P(arm, L([[0.18, -0.78], [0.13, -0.5], [0.09, -0.1]], 14), robeM));
    P(arm, Q.sph(0.08, 8, 6), void_, 0, -0.74, 0);
    for (let i = 0; i < 3; i++) P(arm, hornGeo(0.022, wraith ? 0.3 : 0.24, -0.4), wraith ? ice : tm(0x9aa8b0), (i - 1) * 0.045, -0.78, 0.04, Math.PI - 0.2, 0, (i - 1) * 0.2);
  }
  if (!wraith) {
    const w = weaponMount(parts.armR, -0.78); // scythe
    seg(w, [0, -0.5, 0], [0, 1.4, 0], 0.03, 0.028, tm(0x2a2026), 6);
    P(w, shapeGeo('scythe', [[0, 0], [0.1, 0.06], [0.8, -0.05, 0.95, -0.42], [0.55, -0.12, 0.0, -0.1]], false), tm(0xb0c4cc, { side: DS }), 0, 1.36, 0, 0, Math.PI / 2, 0);
    N(P(w, Q.sph(0.05, 8, 6), eye, 0, 1.42, 0));
    const lan = grp(parts.armL, 0, -0.95, 0.06); // soul lantern
    seg(lan, [0, 0.2, 0], [0, 0.12, 0], 0.01, 0.01, tm(0x3a3a40), 4);
    P(lan, Q.cyl(0.08, 0.1, 0.04, 8), tm(0x3a3a40), 0, 0.1, 0); P(lan, Q.cyl(0.1, 0.08, 0.04, 8), tm(0x3a3a40), 0, -0.12, 0);
    for (let i = 0; i < 4; i++) P(lan, Q.box(0.015, 0.2, 0.015), tm(0x3a3a40), Math.cos(i * 1.57) * 0.085, 0, Math.sin(i * 1.57) * 0.085);
    N(P(lan, Q.sph(0.065, 10, 8), gl(g, 1.3))); sparks(lan, 5, [0.15, 0.3, 0.15, 0, -0.1, 0], g, 0.2 * S, 54, 1.5);
  }
  return 2.7;
};

BUILD.drake = (ctx) => {
  const { body, parts, def } = ctx; const S = ctx.S, frost = !def.ranged || /ice|wyrm|frost/i.test(def.name || '');
  const isIce = /ice|wyrm|frost/i.test(def.name || '');
  const sc = tm(0xffffff, { map: scaleTex(def.color, 'd') }), belly = tm(0xffffff, { map: bandTex(lighten(def.accent, 0.1), darken(def.accent, 0.85), 8, 'd') }), c = tm(def.color), cD = tm(darken(def.color, 0.65));
  const hornM = tm(isIce ? 0xe8f8ff : 0xf0e6d0), spineM = isIce ? tm(0xd8f8ff, { emissive: 0x80d8ff, ei: 0.5, flat: true }) : tm(def.accent), mem = tm(lighten(def.accent, isIce ? 0 : 0.05), { side: DS }), fire = isIce ? 0x9ae8ff : 0xffa030, glowM = gl(fire, 1.2), claw = tm(0xf0e6d0);
  P(body, Q.cap(0.45, 0.7, 16), sc, 0, 1.0, 0, Math.PI / 2, 0, 0);
  P(body, Q.sph(0.4, 16, 12), belly, 0, 0.88, 0.2, 0, 0, 0, 0.82, 0.8, 1.15);
  seg(body, [0, 1.15, 0.45], [0, 1.38, 0.8], 0.24, 0.18, sc, 10);
  for (let i = 0; i < 8; i++) P(body, Q.cone(0.075 - i * 0.004, 0.24 - Math.abs(i - 2) * 0.015, 5), spineM, 0, 1.46 - Math.abs(i - 2) * 0.035, 0.6 - i * 0.18, -0.35, 0, 0);
  const H = parts.head = pv(body, 0, 1.45, 0.88);
  P(H, Q.rbox(0.44, 0.38, 0.5, 0.14), sc, 0, 0, 0.12);
  P(H, Q.rbox(0.3, 0.18, 0.36, 0.08), sc, 0, -0.04, 0.46);
  P(H, Q.rbox(0.27, 0.08, 0.34, 0.04), cD, 0, -0.16, 0.42, 0.18, 0, 0);
  N(P(H, Q.box(0.2, 0.05, 0.2), glowM, 0, -0.12, 0.45, 0.1, 0, 0));
  for (const s of [-1, 1]) { N(P(H, Q.sph(0.022, 6, 4), tm(0x2a1010), s * 0.07, 0.03, 0.64)); N(P(H, Q.cone(0.018, 0.05, 4), claw, s * 0.1, -0.12, 0.6, Math.PI, 0, 0)); }
  cuteEyes(H, 0.14, 0.1, 0.33, 0.9, def.ranged && !isIce ? 0xd02a1a : 0x1a4ad0);
  for (const s of [-1, 1]) {
    P(H, hornGeo(0.06, 0.42, 0.55), hornM, s * 0.14, 0.15, -0.04, -0.75, 0, -s * 0.25);
    P(H, hornGeo(0.035, 0.22, 0.4), hornM, s * 0.22, 0.04, -0.06, -1.0, 0, -s * 0.9);
    P(H, Q.cone(0.07, 0.22, 4), spineM, s * 0.24, -0.04, 0.04, -1.2, 0, -s * 1.2, 1, 1, 0.4);
  }
  sparks(H, 6, [0.3, 0.3, 0.4, 0, -0.2, 0.75], fire, 0.14 * S, 61, 1.0);
  parts.wingL = pv(body, -0.32, 1.38, 0.12); parts.wingR = pv(body, 0.32, 1.38, 0.12);
  for (const [w, s] of [[parts.wingL, -1], [parts.wingR, 1]]) batWing(grp(w, 0, 0, 0, 0, s * 0.15, s * 0.3), s, 1.35, mem, c);
  for (const [x, z] of [[-0.28, 0.4], [0.28, 0.4], [-0.28, -0.4], [0.28, -0.4]]) { const l = pv(body, x, 0.72, z); P(l, Q.cap(0.11, 0.24, 10), sc, 0, -0.22, 0); P(l, Q.cap(0.08, 0.14, 8), c, 0, -0.48, 0.03); P(l, Q.rbox(0.17, 0.08, 0.2, 0.03), cD, 0, -0.62, 0.05); claws(l, 0, -0.64, 0.15, 3, claw, 0.016, 0.06, 0.05, 1.9); parts.legs.push(l); }
  const tp = pv(body, 0, 1.0, -0.6, 'tail'), tb = grp(tp, 0, -1.0, 0.6);
  P(tb, tubeGeo('dtail', [[0, 1.0, -0.6], [0, 0.85, -1.0], [0, 0.6, -1.35], [0.15, 0.45, -1.7]], 0.2, 14, 8, 0.85), sc);
  if (isIce) for (let i = 0; i < 3; i++) P(tb, Q.cone(0.07, 0.36, 4), spineM, 0.16 + (i - 1) * 0.06, 0.48, -1.78, -1.9 + (i - 1) * 0.4, 0, 0);
  else { P(tb, Q.cone(0.14, 0.3, 4), spineM, 0.16, 0.44, -1.78, -1.8, 0, 0, 1, 1, 0.35); N(P(tb, Q.cone(0.08, 0.3, 6), glowM, 0.16, 0.5, -1.92, -1.6, 0, 0)); }
  if (isIce) sparks(body, 10, [1.6, 1.0, 2.0, 0, 0.6, 0], 0xd8f8ff, 0.1 * S, 62, 0.3);
  return 2.0;
};

// ---------- NEW KINDS: orcs, pixies, bandit crew ----------
// Spawnable kinds (model id = key). Any def may set elite:true for the elite look (gold trim, golden aura, +15% size).
const VY_DEF = { name: 'Emberwyrm Vyrnax', model: 'vyrnax', color: 0x241c1e, accent: 0xff5a1a, glow: 0xff7a2a, scale: 1, boss: true, attack: 'melee' };
export const MONSTER_KINDS = {
  orc_grunt: { name: 'Orc Grunt', model: 'orc_grunt', color: 0x6f9a3c, accent: 0x8a3a2a, scale: 1.1, attack: 'melee' },
  orc_shaman: { name: 'Orc Shaman', model: 'orc_shaman', color: 0x7aa04a, accent: 0x5a3a7a, glow: 0xa070ff, scale: 1.0, attack: 'caster', ranged: true },
  orc_brute: { name: 'Orc Brute', model: 'orc_brute', color: 0x5e8a34, accent: 0x4a3a2a, scale: 1.45, attack: 'melee' },
  pixie_sprite: { name: 'Pixie Sprite', model: 'pixie_sprite', color: 0xffb8dc, accent: 0x7ad8ff, glow: 0xa8f0ff, scale: 0.8, attack: 'caster', ranged: true },
  thornpixie: { name: 'Thornpixie', model: 'thornpixie', color: 0x3e6a2a, accent: 0x5a2a4a, glow: 0xc8ff50, scale: 0.85, attack: 'melee' },
  pixie_queen: { name: 'Pixie Queen', model: 'pixie_queen', color: 0xffd0ec, accent: 0xa070ff, glow: 0xffa8ff, scale: 1.35, elite: true, attack: 'caster', ranged: true },
  bandit_cutthroat: { name: 'Bandit Cutthroat', model: 'bandit_cutthroat', color: 0x4a3a30, accent: 0xa82a2a, scale: 1.0, attack: 'melee' },
  bandit_archer: { name: 'Bandit Archer', model: 'bandit_archer', color: 0x4a5a36, accent: 0x8a5a2a, scale: 1.0, attack: 'ranged', ranged: true },
  vyrnax: VY_DEF, ember_spawn: { name: 'Ember Spawn', model: 'ember_spawn', color: 0x3a2a26, accent: 0xff6a1a, glow: 0xff6a1a, scale: 0.9, attack: 'melee' },
  ember_pylon: { name: 'Ember Pylon', model: 'ember_pylon', color: 0x3a3236, accent: 0xff6a1a, glow: 0xff6a1a, scale: 1, attack: 'none', static: true },
  bandit_captain: { name: 'Bandit Captain', model: 'bandit_captain', color: 0x6a1e24, accent: 0xd4a440, scale: 1.12, elite: true, attack: 'melee' },
};
export const KIND_ALIAS = { pixie_thorn: 'thornpixie', thorn_pixie: 'thornpixie', pixie: 'pixie_sprite', cutthroat: 'bandit_cutthroat', captain: 'bandit_captain' };
const KIND_STYLE = { vyrnax: 'vyrnax', ember_spawn: 'drake', ember_pylon: 'pylon', orc_grunt: 'orc', orc_shaman: 'orc_shaman', orc_brute: 'orc_brute', pixie_sprite: 'pixie', thornpixie: 'thornpixie', pixie_queen: 'pixie_queen', bandit_cutthroat: 'bandit', bandit_archer: 'bandit_archer', bandit_captain: 'captain', gladiator: 'captain', colossus: 'golem' };
const GOLD = () => tm(0xe8b84a), GOLDGLOW = () => tm(0x6a4a10, { emissive: 0xffc84a, ei: 0.5 });

// ---- orcs ----
const orcSkinTex = (c) => rep(paint(`morcskin${c}`, 128, 128, (x, w, h) => { // smooth skin: soft gradient, faint muscle shading, few freckles
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(lighten(c, 0.12))); g.addColorStop(1, css(c, 0.88)); x.fillStyle = g; x.fillRect(0, 0, w, h);
  const r = R(61);
  for (let i = 0; i < 10; i++) { const px = r() * w, py = r() * h, rr = 18 + r() * 22, gg = x.createRadialGradient(px, py, 0, px, py, rr); const lt = i % 2; gg.addColorStop(0, lt ? 'rgba(255,255,230,0.10)' : 'rgba(0,20,0,0.10)'); gg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gg; x.fillRect(0, 0, w, h); }
  x.fillStyle = css(c, 0.75); x.globalAlpha = 0.35; for (let i = 0; i < 14; i++) { x.beginPath(); x.arc(r() * w, r() * h, 0.8 + r() * 1.2, 0, 7); x.fill(); } x.globalAlpha = 1;
}));
function orcBase(ctx, o) {
  const { body, parts, def } = ctx, b = o.bulk, c = new THREE.Color(def.color).lerp(new THREE.Color(0x7c8270), 0.35).getHex();
  const skin = tm(0xffffff, { map: orcSkinTex(c) }), skinD = tm(darken(c, 0.68)), hair = tm(0x1a1410), leather = tm(0xffffff, { map: leatherTexM(0x5a3a22) }), lD = tm(0x2a1a10);
  const tusk = tm(0xf4ecd8), eye = gl(o.eye ?? 0xff4a2a, 1.2), cloth = tm(def.accent, { side: DS }), trim = ctx.elite ? GOLD() : tm(0x6a6c72);
  for (const [l] of legsRig(ctx, 0.22 * b, 0.9)) {
    P(l, Q.cap(0.15 * b, 0.24, 10), leather, 0, -0.2, 0);
    seg(l, [0, -0.42, 0.02], [0, -0.78, 0], 0.12 * b, 0.11 * b, skin, 9);
    P(l, Q.rbox(0.24 * b, 0.13, 0.34 * b, 0.05), lD, 0, -0.84, 0.06);
    P(l, Q.tor(0.12 * b, 0.025, 4, 10), lD, 0, -0.62, 0, PI / 2, 0, 0);
  }
  const T = grp(body, 0, 0.9, 0, o.hunch);
  P(T, Q.sph(0.38 * b, 16, 12), skin, 0, 0.22, 0.02, 0, 0, 0, 1.05, 1, 0.92);
  P(T, Q.sph(0.46 * b, 16, 12), skin, 0, 0.66, 0, 0, 0, 0, 1.18, 0.95, 0.85);
  for (const s of [-1, 1]) P(T, Q.sph(0.17 * b, 10, 8), skin, s * 0.16 * b, 0.68, 0.3 * b, 0, 0, 0, 1.1, 0.8, 0.5); // pecs
  P(T, Q.sph(0.24 * b, 12, 8), skin, 0, 0.9 + 0.12 * b, -0.12, 0, 0, 0, 1.6, 0.6, 1); // traps
  P(body, Q.cyl(0.36 * b, 0.36 * b, 0.1, 16), lD, 0, 0.96, 0.02);
  P(body, Q.sph(0.08, 10, 8), tm(0xe8dcc0), 0, 0.96, 0.36 * b); for (const s of [-1, 1]) N(P(body, Q.sph(0.022, 6, 4), lD, s * 0.03, 0.98, 0.36 * b + 0.07));
  N(P(body, clothGeo(0.36 * b, 0.55, 0.25, 0.06, 21), cloth, 0, 0.94, 0.3 * b, -0.1, 0, 0));
  N(P(body, clothGeo(0.44 * b, 0.6, 0.25, 0.08, 22), cloth, 0, 0.94, -0.3 * b, 0.1, PI, 0));
  const H = parts.head = pv(body, 0, 1.64 + 0.44 * b, 0.2 + o.hunch * 0.55);
  P(H, Q.sph(0.25, 16, 12), skin, 0, 0.04, 0, 0, 0, 0, 1.05, 0.95, 1);
  P(H, Q.rbox(0.36, 0.17, 0.27, 0.07), skin, 0, -0.12, 0.08);
  P(H, Q.rbox(0.34, 0.07, 0.1, 0.03), skinD, 0, 0.1, 0.2, 0.2, 0, 0);
  P(H, Q.sph(0.07, 8, 6), skinD, 0, 0.0, 0.25, 0, 0, 0, 1.3, 0.8, 1);
  N(P(H, Q.rbox(0.22, 0.025, 0.03, 0.01), tm(0x2a0a0a), 0, -0.1, 0.22));
  for (const s of [-1, 1]) {
    P(H, hornGeo(0.048, 0.24, -0.45), tusk, s * 0.12, -0.15, 0.2, -0.1, 0, -s * 0.18);
    P(H, Q.cone(0.07, 0.36, 6), skin, s * 0.27, 0.06, -0.04, -0.5, 0, -s * 1.25, 1, 1, 0.4);
    N(P(H, Q.sph(0.032, 8, 6), eye, s * 0.09, 0.04, 0.22, 0, s * 0.3, -s * 0.35, 1.3, 0.6, 0.5));
  }
  const arms = armsRig(ctx, 0.5 * b + 0.04, 1.5 + 0.3 * b, 0.1 + o.hunch * 0.25);
  for (const [arm, s] of arms) {
    P(arm, Q.sph(0.17 * b, 12, 8), skin, 0, 0, 0);
    P(arm, Q.cap(0.12 * b, 0.26, 10), skin, 0, -0.24, 0);
    P(arm, Q.cap(0.11 * b, 0.22, 10), skin, 0, -0.52, 0.02);
    P(arm, L([[0.12 * b, -0.68], [0.125 * b, -0.52], [0.115 * b, -0.44]], 10), leather);
    P(arm, Q.sph(0.12 * b, 10, 8), skinD, 0, -0.74, 0.03);
  }
  return { skin, skinD, hair, leather, lD, tusk, cloth, trim, H, T, b, handY: -0.74 };
}
function axeHead(w, iron, y0, size = 1, key = 'axe') {
  const pts = [[0, 0.62], [0.1, 0.6], [0.3, 0.5], [0.36, 0.7], [0.33, 0.9], [0.26, 1.0], [0.1, 0.86], [0, 0.86]].map(([x, y]) => [x * size, y0 + (y - 0.62) * size]);
  const g = shapeGeo(key + size + y0, pts, false);
  P(w, g, iron, 0.03, 0, 0.025); P(w, g, iron, 0.03, 0, -0.025, 0, PI, 0, -1, 1, 1);
}
BUILD.orc_grunt = (ctx) => {
  const { body, parts } = ctx, o = orcBase(ctx, { bulk: 1.0, hunch: 0.22 });
  const iron = tm(0xffffff, { map: plateTexM(0x5a5c62, 0x3a3b40, 'og') }), ironD = tm(0x2e2f33), wood = tm(0xffffff, { map: barkTex(0x6a4a30) });
  P(o.T, Q.box(0.07, 0.9, 0.03), o.lD, 0, 0.62, 0.36, 0, 0, 0.62); P(o.T, Q.box(0.07, 0.9, 0.03), o.lD, 0, 0.62, 0.36, 0, 0, -0.62);
  P(o.T, Q.rbox(0.42, 0.34, 0.08, 0.03), iron, 0, 0.3, 0.36, -0.1, 0, 0);
  for (const [x, y] of [[-0.16, 0.42], [0.16, 0.42], [-0.16, 0.18], [0.16, 0.18]]) N(P(o.T, Q.sph(0.025, 6, 4), o.trim, x, y, 0.41));
  const A = parts.armL; // spiked iron pauldron
  P(A, Q.sph(0.24, 14, 8, 0, PI * 2, 0, PI / 2), iron, -0.02, 0.04, 0, 0, 0, 0.4, 1.1, 0.8, 1);
  P(A, Q.tor(0.2, 0.025, 4, 14), o.trim, -0.03, 0.02, 0, PI / 2, 0, 0.4);
  for (let i = 0; i < 3; i++) P(A, Q.cone(0.04, 0.2, 5), ironD, -0.1 - i * 0.04, 0.16 - i * 0.04, -0.08 + i * 0.08, 0, 0, 0.7);
  P(o.H, Q.sph(0.27, 14, 8, 0, PI * 2, 0, PI * 0.36), iron, 0, 0.07, -0.02); // iron skullcap
  P(o.H, Q.tor(0.24, 0.02, 4, 14), o.trim, 0, 0.12, -0.02, PI / 2, 0, 0);
  for (let i = 0; i < 4; i++) P(o.H, Q.cone(0.035, 0.2, 5), o.hair, 0, 0.3 - i * 0.02, -0.04 - i * 0.07, -0.5 - i * 0.25, 0, 0); // mohawk
  const w = weaponMount(parts.armR, o.handY);
  seg(w, [0, -0.3, 0], [0, 1.05, 0], 0.035, 0.03, wood, 6);
  for (const y of [0.0, 0.9]) P(w, Q.cyl(0.042, 0.042, 0.06, 6), o.lD, 0, y, 0);
  axeHead(w, iron, 0.78, 1.15);
  N(P(w, Q.box(0.03, 0.32, 0.06), ctx.elite ? GOLD() : tm(0xc8ccd0), 0.4, 0.82, 0));
  const sh = grp(parts.armL, -0.16, -0.48, 0, 0, 0, PI / 2); // round wooden shield
  P(sh, Q.cyl(0.32, 0.32, 0.06, 16), wood); P(sh, Q.tor(0.32, 0.03, 4, 18), o.trim, 0, 0, 0, PI / 2, 0, 0); P(sh, Q.sph(0.08, 10, 8), o.trim, 0, -0.04, 0);
  for (let i = 0; i < 3; i++) N(P(sh, Q.box(0.6, 0.015, 0.03), o.lD, 0, -0.035, -0.18 + i * 0.18));
  return 2.4;
};
BUILD.orc_shaman = (ctx) => {
  const { body, parts, def } = ctx, o = orcBase(ctx, { bulk: 0.88, hunch: 0.42, eye: def.glow ?? 0xa070ff });
  const g = def.glow ?? def.accent, bone = tm(0xe8dcc0), boneD = tm(0xb0a48a), glowM = gl(g, 1.3), core = tm(0x111111, { emissive: g, ei: 1.2, pulse: [0.35, 3] }), hide = tm(0xffffff, { map: leatherTexM(0x6a4a2e), side: DS }), fur = tm(0xffffff, { map: furTex(0x5a4636) }), wood = tm(0xffffff, { map: barkTex(0x5a3e28) }), feather = tm(def.accent), white = tm(0xf0f0e8);
  N(P(body, gk('shamanrobe', () => { const gg = new THREE.LatheGeometry([[0.36, 1.0], [0.42, 0.7], [0.5, 0.3], [0.56, 0.12]].map(([r, y]) => new THREE.Vector2(r, y)).reverse(), 16); const p = gg.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.15) { const a = Math.atan2(p.getZ(i), p.getX(i)); p.setY(i, 0.12 + Math.abs(Math.sin(a * 6)) * 0.12); } gg.computeVertexNormals(); return gg; }), hide));
  for (let i = 0; i < 12; i++) { const a = (i / 12) * PI * 2; P(o.T, Q.cone(0.1, 0.32, 5), fur, Math.sin(a) * 0.38, 0.95, Math.cos(a) * 0.32, PI + Math.cos(a) * 0.6, 0, -Math.sin(a) * 0.6); }
  P(o.T, Q.tor(0.3, 0.015, 4, 16, PI), boneD, 0, 0.85, 0.16, 0.35, 0, PI);
  for (let i = 0; i < 5; i++) { const a = PI * (0.25 + i * 0.125); P(o.T, Q.cone(0.022, 0.09, 5), bone, Math.cos(a) * 0.3, 0.85 - Math.sin(a) * 0.28, 0.24, PI, 0, 0); }
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) N(P(o.H, Q.box(0.11, 0.018, 0.02), white, s * 0.15, -0.02 - i * 0.05, 0.21, 0, s * 0.5, 0)); // war paint
  // horned beast-skull headdress with feathers
  { const sk = tm(0xa89c86), skD = tm(0x6a5e4c), hole = tm(0x0c0806); // weathered horned beast skull worn over the brow
    P(o.H, Q.sph(0.19, 14, 10), sk, 0, 0.3, 0.02, 0, 0, 0, 1.05, 0.72, 1.1);
    P(o.H, Q.rbox(0.15, 0.1, 0.24, 0.05), sk, 0, 0.27, 0.22, 0.25, 0, 0); // long snout
    P(o.H, Q.rbox(0.12, 0.05, 0.08, 0.02), skD, 0, 0.23, 0.34, 0.25, 0, 0);
    for (const s of [-1, 1]) {
      N(P(o.H, Q.sph(0.055, 8, 6), hole, s * 0.075, 0.34, 0.19, 0, 0, 0, 1, 0.85, 0.6)); // empty sockets
      N(P(o.H, Q.sph(0.016, 6, 4), hole, s * 0.025, 0.27, 0.35)); // nostrils
      P(o.H, tubeGeo('skhorn' + s, [[s * 0.12, 0.36, 0.02], [s * 0.32, 0.42, -0.06], [s * 0.46, 0.34, -0.22], [s * 0.44, 0.48, -0.38], [s * 0.36, 0.62, -0.4]], 0.05, 16, 6, 0.85), skD);
    }
    for (let i = 0; i < 4; i++) N(P(o.H, Q.cone(0.012, 0.04, 4), sk, -0.045 + i * 0.03, 0.2, 0.33, PI, 0, 0)); }
  for (let i = 0; i < 5; i++) P(o.H, Q.cap(0.03, 0.26, 5), i % 2 ? feather : white, (i - 2) * 0.06, 0.42, -0.18, -0.7, 0, (i - 2) * 0.3, 1, 1, 0.35);
  // bone staff with glowing skull gem
  const w = weaponMount(parts.armR, o.handY, 0.2);
  seg(w, [0, -0.6, 0], [0, 1.2, 0], 0.035, 0.03, wood, 6);
  for (const y of [0.2, 0.5, 0.8]) P(w, Q.tor(0.04, 0.014, 4, 8), boneD, 0, y, 0, PI / 2, 0, 0);
  P(w, Q.sph(0.11, 10, 8), bone, 0, 1.28, 0); for (const s of [-1, 1]) N(P(w, Q.sph(0.03, 6, 4), glowM, s * 0.04, 1.3, 0.09));
  P(w, Q.ico(0.09, 1), core, 0, 1.46, 0); for (let i = 0; i < 3; i++) P(w, hornGeo(0.02, 0.22, 0.5), boneD, Math.cos(i * 2.1) * 0.07, 1.36, Math.sin(i * 2.1) * 0.07, 0.3 * Math.sin(i * 2.1), 0, -0.3 * Math.cos(i * 2.1));
  for (let i = 0; i < 2; i++) P(w, Q.cap(0.025, 0.2, 5), feather, 0.05 - i * 0.1, 1.05, 0.04, 0, 0, 0.2 - i * 0.4, 1, 1, 0.4);
  sparks(w, 8, [0.3, 0.4, 0.3, 0, 1.3, 0], g, 0.14 * ctx.S, 71, 1.2);
  // carved totem on the back + orbiting rune stones
  for (let i = 0; i < 3; i++) { P(body, Q.cyl(0.1, 0.11, 0.2, 8), wood, 0, 1.55 + i * 0.2, -0.42); N(P(body, Q.box(0.1, 0.03, 0.03), i === 2 ? glowM : tm(0xb03a2a), 0, 1.58 + i * 0.2, -0.32)); }
  P(body, Q.box(0.5, 0.06, 0.08), wood, 0, 2.1, -0.42);
  const ring = pv(body, 0, 1.1, 0); ring.userData.spin = 0.9;
  for (let i = 0; i < 3; i++) { const a = (i / 3) * PI * 2; P(ring, rockGeo(0.07, 72 + i, 0, 1, 1.4, 0.6), tm(0x6a6a70, { flat: true }), Math.cos(a) * 0.75, sin(i * 2) * 0.1, Math.sin(a) * 0.75); N(P(ring, Q.box(0.03, 0.08, 0.03), glowM, Math.cos(a) * 0.81, sin(i * 2) * 0.1, Math.sin(a) * 0.81)); }
  return 2.45;
};
BUILD.orc_brute = (ctx) => {
  const { body, parts } = ctx, o = orcBase(ctx, { bulk: 1.38, hunch: 0.32 });
  const iron = tm(0xffffff, { map: plateTexM(0x55575d, 0x34353a, 'ob') }), ironD = tm(0x2a2b30), wood = tm(0xffffff, { map: barkTex(0x5a3e28) });
  o.H.scale.setScalar(0.85);
  P(o.H, Q.rbox(0.4, 0.14, 0.3, 0.05), iron, 0, -0.14, 0.1); for (const s of [-1, 1]) N(P(o.H, Q.sph(0.022, 6, 4), o.trim, s * 0.15, -0.14, 0.25));
  for (const [A, s] of [[parts.armL, -1], [parts.armR, 1]]) {
    P(A, Q.sph(0.3, 14, 8, 0, PI * 2, 0, PI / 2), iron, s * 0.03, 0.06, 0, 0, 0, -s * 0.4, 1.1, 0.8, 1);
    for (let i = 0; i < 3; i++) P(A, Q.cone(0.05, 0.26, 5), ironD, s * (0.12 + i * 0.05), 0.22 - i * 0.05, -0.1 + i * 0.1, 0, 0, -s * 0.7);
    P(A, Q.tor(0.15, 0.04, 5, 12), o.trim, 0, -0.38, 0, PI / 2, 0, 0);
  }
  for (let i = 0; i < 7; i++) P(o.T, Q.tor(0.06, 0.02, 4, 8), ironD, -0.35 + i * 0.11, 0.92 - i * 0.08, 0.36 - Math.abs(i - 3) * 0.02, 0, i % 2 ? PI / 2 : 0, 0.75); // chain
  const w = weaponMount(parts.armR, o.handY); // two-handed spiked club
  seg(w, [0, -0.35, 0], [0, 1.45, 0], 0.06, 0.17, wood, 8);
  for (const y of [0.75, 1.2]) P(w, Q.cyl(0.16, 0.16, 0.08, 10), o.trim, 0, y, 0);
  for (let i = 0; i < 9; i++) { const a = i * 2.2, y = 0.85 + (i % 4) * 0.15; P(w, Q.cone(0.035, 0.18, 4), ironD, Math.cos(a) * 0.15, y, Math.sin(a) * 0.15, Math.sin(a) * PI / 2, 0, -Math.cos(a) * PI / 2); }
  return 2.75;
};

// ---- pixies ----
function wingGeo(key, pts) { return shapeGeo('pxw' + key, pts); }
const DRAGON_W = [[0, 0], [0.25, -0.1, 0.6, -0.06], [0.76, 0.06, 0.62, 0.2], [0.3, 0.26, 0, 0.06]];
const BRAMBLE_W = [[0, 0], [0.2, -0.06], [0.38, -0.02], [0.5, -0.1], [0.62, 0.0], [0.7, 0.06], [0.55, 0.1], [0.5, 0.18], [0.36, 0.12], [0.22, 0.2], [0.1, 0.1]];
const butterflyTex = (a, b, g) => paint(`mbfly${a}${b}${g}`, 128, 128, (x, w, h) => {
  const gr = x.createRadialGradient(10, 64, 4, 10, 64, 130); gr.addColorStop(0, css(lighten(a, 0.5))); gr.addColorStop(0.6, css(a)); gr.addColorStop(1, css(b)); x.fillStyle = gr; x.fillRect(0, 0, w, h);
  x.strokeStyle = css(darken(b, 0.6)); x.lineWidth = 2; for (let i = 0; i < 6; i++) { x.beginPath(); x.moveTo(0, 64); x.quadraticCurveTo(60, 64 + (i - 2.5) * 20, 128, 64 + (i - 2.5) * 40); x.stroke(); }
  for (const [cx, cy, r] of [[85, 40, 14], [95, 92, 10]]) { x.fillStyle = css(darken(b, 0.5)); x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); x.fillStyle = css(g); x.beginPath(); x.arc(cx, cy, r * 0.55, 0, 7); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(cx - 2, cy - 2, r * 0.2, 0, 7); x.fill(); }
  x.fillStyle = css(darken(b, 0.5)); x.fillRect(0, 0, w, 3); x.fillRect(0, h - 3, w, 3);
});
function pixieBase(ctx, o) {
  const { body, parts, def } = ctx, g = def.glow ?? def.accent;
  parts.float = true;
  const skin = tm(o.skin ?? 0xffe6da), dress = tm(def.color, o.dressFlat ? { flat: true } : {}), dressD = tm(darken(def.color, 0.75), o.dressFlat ? { flat: true } : {}), hair = tm(def.accent), glowM = gl(g, 1.2);
  const q = o.queen ? 1.35 : 1;
  for (const [l, s] of legsRig(ctx, 0.07, 0.55 * q)) { P(l, Q.cap(0.04 * q, 0.22 * q, 6), skin, 0, -0.16 * q, 0); P(l, hornGeo(0.05 * q, 0.16 * q, -0.6), dressD, 0, -0.32 * q, 0.02, PI / 2 - 0.4, 0, 0); }
  P(body, Q.sph(0.14 * q, 12, 10), dress, 0, 0.72 * q, 0, 0, 0, 0, 1, 1.25, 0.9);
  if (o.queen) P(body, L([[0.12, 1.02], [0.18, 0.9], [0.36, 0.5], [0.5, 0.2], [0.52, 0.16]], 20), tm(def.color, { side: DS }));
  else for (let i = 0; i < 7; i++) { const a = (i / 7) * PI * 2; const pt = grp(body, Math.sin(a) * 0.1, 0.62, Math.cos(a) * 0.09, 0, a, 0); P(pt, Q.sph(0.1, 8, 6), i % 2 ? dress : dressD, 0, -0.06, 0.05, 0.6, 0, 0, 0.7, 1.4, 0.3); }
  const H = parts.head = pv(body, 0, 0.92 * q, 0);
  P(H, Q.sph(0.27, 18, 14), skin, 0, 0.16, 0);
  P(H, Q.sph(0.29, 16, 12, 0, PI * 2, 0, PI * 0.55), hair, 0, 0.18, -0.02);
  for (let i = -2; i <= 2; i++) P(H, hornGeo(0.06, 0.16, -0.4), hair, i * 0.07, 0.32, 0.18, 2.4, 0, i * 0.15);
  cuteEyes(H, 0.1, 0.13, 0.22, 1.25, o.iris ?? 0x2a6ad8);
  if (o.angry) for (const s of [-1, 1]) N(P(H, Q.rbox(0.1, 0.022, 0.02, 0.008), tm(0x1a0a10), s * 0.1, 0.26, 0.255, 0, 0, s * 0.45));
  N(P(H, Q.tor(0.035, 0.01, 4, 8, PI), tm(0x8a2a3a), 0, 0.03, 0.26, 0, 0, o.angry ? 0 : PI));
  for (const s of [-1, 1]) { N(P(H, Q.sph(0.035, 8, 6), tm(0xff8aa8, { opacity: 0.6 }), s * 0.16, 0.06, 0.21, 0, 0, 0, 1, 0.5, 0.3)); P(H, Q.cone(0.05, 0.16, 5), skin, s * 0.26, 0.2, -0.02, 0, 0, -s * 1.2, 1, 1, 0.4); }
  for (const [arm, s] of armsRig(ctx, 0.15 * q, 0.84 * q)) { P(arm, Q.cap(0.035 * q, 0.2 * q, 6), skin, 0, -0.13 * q, 0); N(P(arm, Q.sph(0.045, 8, 6), o.handGlow ? glowM : skin, 0, -0.27 * q, 0)); }
  parts.wingL = pv(body, -0.05, 0.8 * q, -0.1); parts.wingR = pv(body, 0.05, 0.8 * q, -0.1);
  return { H, glowM, g, hair, dress, skin, q };
}
// wing plane stood upright behind the back, swept back and raised by rz; pixies flap it about Y
function wingMount(w, s, rz, size, dy, geo, m) { const a = grp(grp(grp(w, 0, dy, 0, 0, s * 0.35, 0), 0, 0, 0, 0, 0, s * rz), 0, 0, 0, -PI / 2, 0, 0); a.scale.set(s * size, size, size); return P(a, geo, m); }
function dragonflyWings(parts, m, size) {
  for (const [w, s] of [[parts.wingL, -1], [parts.wingR, 1]]) for (const [rz, sz, dy] of [[0.9, 1, 0.02], [0.15, 0.85, -0.04]]) wingMount(w, s, rz, size * sz, dy, wingGeo('df', DRAGON_W), m);
}
BUILD.pixie_sprite = (ctx) => {
  const o = pixieBase(ctx, { handGlow: true, iris: 0x2aa8c8 });
  const wingM = tm(0xe0faff, { emissive: o.g, ei: 0.35, side: DS });
  dragonflyWings(ctx.parts, wingM, 1.0);
  for (const s of [-1, 1]) { P(o.H, tubeGeo('pxant' + s, [[s * 0.06, 0.4, 0.05], [s * 0.12, 0.55, 0.08], [s * 0.2, 0.6, 0.02]], 0.012, 6, 4), o.hair); N(P(o.H, Q.sph(0.04, 8, 6), o.glowM, s * 0.2, 0.6, 0.02)); }
  P(o.H, Q.sph(0.07, 8, 6), tm(0xfff27a), 0.18, 0.36, 0.1, 0, 0, 0, 1, 0.5, 1); for (let i = 0; i < 5; i++) { const a = (i / 5) * PI * 2; P(o.H, Q.sph(0.05, 6, 4), tm(0xffffff), 0.18 + Math.cos(a) * 0.06, 0.37, 0.1 + Math.sin(a) * 0.06, 0, 0, 0, 1, 0.35, 1); }
  sparks(ctx.body, 12, [0.9, 1.0, 0.9, 0, 0.4, 0], o.g, 0.12 * ctx.S, 81, 0.9);
  return 1.45;
};
BUILD.thornpixie = (ctx) => {
  const { parts, def } = ctx;
  const o = pixieBase(ctx, { angry: true, iris: 0x8a1a2a, skin: 0xc8dca8, dressFlat: true });
  const wingM = tm(darken(def.accent, 0.9), { emissive: def.accent, ei: 0.15, side: DS }), thorn = tm(0x2a1a10), vine = tm(0x2e4a1e);
  for (const [w, s] of [[parts.wingL, -1], [parts.wingR, 1]]) for (const [rz, sz, dy] of [[0.85, 1.0, 0.02], [0.1, 0.8, -0.04]]) { const m0 = wingMount(w, s, rz, sz, dy, wingGeo('br', BRAMBLE_W), wingM); seg(m0.parent, [0, 0, 0], [0.65, 0, 0.02], 0.015, 0.006, thorn, 4); }
  for (let i = 0; i < 7; i++) { const a = ((i - 3) / 3) * 1.2; P(o.H, Q.cone(0.025, 0.16, 4), thorn, Math.sin(a) * 0.24, 0.4 - Math.abs(i - 3) * 0.03, Math.cos(a) * 0.1 - 0.02, -0.2, 0, -a * 0.6); }
  P(o.H, Q.tor(0.24, 0.02, 4, 14), vine, 0, 0.33, -0.02, PI / 2, 0, 0);
  for (let i = 0; i < 4; i++) P(ctx.body, Q.cone(0.018, 0.09, 4), thorn, Math.cos(i * 1.6) * 0.13, 0.75 + (i % 2) * 0.08, Math.sin(i * 1.6) * 0.12, Math.sin(i * 1.6) * 1.2, 0, -Math.cos(i * 1.6) * 1.2);
  const w = weaponMount(parts.armR, -0.27); // thorn spear
  seg(w, [0, -0.3, 0], [0, 0.65, 0], 0.016, 0.014, vine, 5); P(w, hornGeo(0.04, 0.22, 0.1), thorn, 0, 0.64, 0);
  for (let i = 0; i < 3; i++) P(w, Q.cone(0.012, 0.06, 4), thorn, 0.02, 0.1 + i * 0.18, 0, 0, 0, -1.2);
  sparks(ctx.body, 8, [0.8, 0.9, 0.8, 0, 0.4, 0], def.glow ?? 0xc8ff50, 0.1 * ctx.S, 82, -0.7);
  return 1.45;
};
BUILD.pixie_queen = (ctx) => {
  const { parts, def, body } = ctx, gold = GOLD();
  const o = pixieBase(ctx, { queen: true, iris: 0x8a3ad8 });
  const wtex = tm(0xffffff, { map: butterflyTex(def.color, def.accent, def.glow ?? 0xffa8ff), side: DS });
  const UP = [[0, 0], [0.2, 0.25, 0.55, 0.42], [0.95, 0.5, 1.0, 0.25], [1.0, 0.05, 0.6, 0.02], [0.3, 0.0, 0, 0]], LO = [[0, 0], [0.3, -0.05, 0.55, -0.15], [0.75, -0.3, 0.6, -0.48], [0.35, -0.5, 0.18, -0.3], [0.05, -0.1, 0, 0]];
  for (const [w, s] of [[parts.wingL, -1], [parts.wingR, 1]]) { const a = grp(grp(w, 0, 0, 0, 0, s * 0.45, 0), 0, 0, 0, -PI / 2 + 0.25 + PI / 2, 0, 0); a.scale.set(s * 1.45, 1.45, 1.45); P(a, shapeGeo('qwu', UP, false), wtex); P(a, shapeGeo('qwl', LO, false), wtex); }
  P(o.H, tubeGeo('qhair', [[0, 0.3, -0.15], [0, 0.05, -0.3], [0, -0.35, -0.3], [0, -0.6, -0.22]], 0.16, 12, 8, 0.5), o.hair);
  P(o.H, Q.cyl(0.17, 0.15, 0.1, 10), gold, 0, 0.44, 0); for (let i = 0; i < 5; i++) { const a = (i / 5) * PI * 2; P(o.H, Q.cone(0.035, 0.16, 4), gold, Math.sin(a) * 0.15, 0.56, Math.cos(a) * 0.15); }
  N(P(o.H, Q.ico(0.045, 0), gl(def.glow ?? 0xffa8ff, 1.3), 0, 0.46, 0.16));
  P(body, Q.tor(0.2, 0.02, 4, 14), gold, 0, 1.0 * o.q, 0, PI / 2, 0, 0);
  const w = weaponMount(parts.armR, -0.36, 0.6); // scepter
  seg(w, [0, -0.15, 0], [0, 0.55, 0], 0.018, 0.018, gold, 6); P(w, Q.tor(0.07, 0.015, 4, 12), gold, 0, 0.62, 0); P(w, Q.ico(0.07, 1), tm(0x221133, { emissive: def.glow ?? 0xffa8ff, ei: 1.2, pulse: [0.4, 3] }), 0, 0.62, 0);
  sparks(w, 6, [0.25, 0.3, 0.25, 0, 0.5, 0], def.glow ?? 0xffa8ff, 0.12 * ctx.S, 83, 1.5);
  sparks(body, 22, [2.0, 1.8, 1.6, 0, 0.1, 0], def.glow ?? 0xffa8ff, 0.11 * ctx.S, 84, 0.4);
  return 2.0;
};

// ---- bandit crew ----
function humanBase(ctx, o) {
  const { body, parts, def } = ctx;
  const skin = tm(o.skin ?? 0xe0b08e), cloth = tm(darken(def.color, 0.9)), pants = tm(o.pants ?? 0x3a3028), leather = tm(0xffffff, { map: leatherTexM(o.leather ?? 0x5a3a26) }), lD = tm(0x2a1a12), hair = tm(o.hair ?? 0x3a2418);
  for (const [l] of legsRig(ctx, 0.16, 0.95)) {
    P(l, Q.cap(0.12, 0.3, 10), pants, 0, -0.22, 0);
    P(l, L([[0.105, -0.9], [0.125, -0.66], [0.13, -0.5], [o.cuff ? 0.17 : 0.145, -0.38], [0.14, -0.36]], 12), o.bootM ?? leather);
    P(l, Q.rbox(0.19, 0.11, 0.3, 0.05), lD, 0, -0.88, 0.05);
  }
  P(body, L([[0.27, 0.9], [0.28, 1.0], [0.25, 1.08], [0.3, 1.25], [0.35, 1.42], [0.34, 1.52], [0.26, 1.64], [0.1, 1.72]], 16), o.torso ?? cloth);
  P(body, Q.cyl(0.3, 0.3, 0.08, 16), lD, 0, 1.02, 0);
  P(body, Q.cyl(0.1, 0.12, 0.16, 10), skin, 0, 1.74, 0);
  const H = parts.head = pv(body, 0, 1.97, 0);
  P(H, Q.sph(0.24, 18, 14), skin); P(H, Q.sph(0.21, 14, 10), skin, 0, -0.08, 0.04, 0, 0, 0, 0.9, 0.8, 0.9);
  cuteEyes(H, 0.09, 0.0, 0.2, 0.8, o.iris ?? 0x5a3a1a, 0.28);
  for (const s of [-1, 1]) N(P(H, Q.rbox(0.09, 0.022, 0.02, 0.008), hair, s * 0.09, 0.09, 0.22, 0, 0, s * 0.22));
  N(P(H, Q.rbox(0.07, 0.014, 0.02, 0.006), tm(0x8a3a2a), 0, -0.13, 0.21));
  P(H, Q.cone(0.02, 0.05, 6), skin, 0, -0.04, 0.24, PI / 2, 0, 0);
  for (const s of [-1, 1]) P(H, Q.sph(0.05, 8, 6), skin, s * 0.23, 0.0, 0, 0, 0, 0, 0.45, 1, 0.75);
  if (!o.noHair) { P(H, Q.sph(0.255, 18, 12, 0, PI * 2, 0, PI * 0.5), hair, 0, 0.03, -0.02); for (let i = -2; i <= 2; i++) P(H, hornGeo(0.05, 0.16, -0.4), hair, i * 0.06, 0.18, 0.17, 2.3, 0, i * 0.15); }
  for (const [arm, s] of armsRig(ctx, 0.42, 1.56)) {
    P(arm, Q.cap(0.085, 0.22, 10), o.sleeve ?? cloth, 0, -0.17, 0);
    P(arm, L([[0.075, -0.62], [0.095, -0.5], [0.09, -0.36], [0.08, -0.32]], 10), leather);
    P(arm, Q.sph(0.075, 10, 8), o.glove ?? lD, 0, -0.66, 0);
  }
  return { skin, cloth, leather, lD, hair, H };
}
BUILD.bandit_cutthroat = (ctx) => {
  const h = bandit(ctx), { body, parts, def } = ctx, red = tm(def.accent, { side: DS });
  N(P(body, clothGeo(0.12, 0.5, 0.25, 0.02, 31), red, 0.26, 1.0, 0.12, 0.1, 0.4, 0.15)); // sash tail
  P(body, Q.tor(0.305, 0.03, 4, 16), tm(def.accent), 0, 1.07, 0, PI / 2, 0, 0);
  N(P(parts.head, Q.box(0.012, 0.12, 0.02), tm(0xb06a5a), -0.13, 0.05, 0.2, 0, 0, 0.3)); // scar
  if (ctx.elite) P(body, Q.rbox(0.1, 0.09, 0.04, 0.02), GOLD(), 0, 1.02, 0.31);
  return h;
};
BUILD.bandit_archer = (ctx) => {
  const { body, parts, def } = ctx, o = humanBase(ctx, { hair: 0x5a3a20, iris: 0x2a6a3a });
  const green = tm(def.color, { side: DS }), feather = tm(0xd84a2a), wood = tm(0xffffff, { map: barkTex(0x7a5232) }), string = tm(0xe8e0cc), trim = ctx.elite ? GOLD() : tm(def.accent);
  P(body, gk('archvest', () => new THREE.LatheGeometry([[0.3, 1.04], [0.33, 1.25], [0.37, 1.42], [0.36, 1.53], [0.28, 1.62]].map(([r, y]) => new THREE.Vector2(r, y)), 14, 0.45, PI * 2 - 0.9)), tm(0xffffff, { map: leatherTexM(0x6a4a2a), side: DS }));
  N(P(body, clothGeo(0.6, 0.75, 0.2, 0.1, 33), green, 0, 1.62, -0.27, 0.1, 0, 0)); // short hooded cape
  P(body, L([[0.16, 1.78], [0.3, 1.68], [0.42, 1.5], [0.44, 1.45]], 16), green);
  P(o.H, Q.sph(0.262, 16, 10, 0, PI * 2, PI * 0.52, PI * 0.33), tm(darken(def.color, 0.8))); // face scarf
  // feathered cap
  P(o.H, Q.sph(0.27, 14, 8, 0, PI * 2, 0, PI * 0.4), green, 0, 0.05, -0.02, -0.15, 0, 0, 1, 1.1, 1.15);
  P(o.H, Q.cone(0.12, 0.3, 8), green, 0, 0.26, -0.18, -1.1, 0, 0);
  P(o.H, Q.cap(0.025, 0.4, 5), feather, 0.14, 0.32, -0.12, -0.9, 0, -0.35, 1, 1, 0.3);
  P(body, Q.box(0.06, 0.8, 0.03), o.lD, 0, 1.3, 0.31, 0, 0, -0.62);
  // quiver with arrows
  const qv = grp(body, -0.14, 1.32, -0.3, 0, 0, 0.4);
  P(qv, L([[0.09, -0.3], [0.11, 0], [0.11, 0.24], [0.12, 0.26]], 12), o.leather); P(qv, Q.tor(0.115, 0.018, 4, 10), trim, 0, 0.24, 0, PI / 2, 0, 0);
  for (let i = 0; i < 5; i++) { seg(qv, [(i - 2) * 0.03, 0.1, (i % 2) * 0.03], [(i - 2) * 0.035, 0.45, (i % 2) * 0.03], 0.008, 0.008, wood, 4); N(P(qv, Q.box(0.05, 0.09, 0.005), feather, (i - 2) * 0.035, 0.42, (i % 2) * 0.03)); }
  // longbow in the left hand (long axis along local Z so it stands up when the arm is raised)
  const bw = grp(parts.armL, 0, -0.66, 0.02);
  const arc = []; for (let i = 0; i <= 8; i++) { const z = -0.62 + i * 0.155, k = z / 0.62; arc.push([0, 0.2 * k * k, z]); }
  P(bw, tubeGeo('longbow', arc, 0.022, 16, 5, 0), wood);
  for (const z of [-0.62, 0.62]) P(bw, Q.sph(0.028, 6, 4), trim, 0, 0.2, z);
  seg(bw, [0, 0.2, -0.62], [0, 0.2, 0.62], 0.006, 0.006, string, 3);
  P(bw, Q.cyl(0.03, 0.03, 0.14, 6), o.lD, 0, 0, 0, PI / 2, 0, 0);
  return 2.45;
};
BUILD.bandit_captain = (ctx) => {
  const { body, parts, def } = ctx, gold = GOLD();
  const coatM = tm(def.color, { side: DS }), coat = tm(def.color), dark = tm(0x1a1214), sash = tm(0x2a3a7a, { side: DS }), white = tm(0xf4efe6), steel = tm(0xd8dee4);
  const o = humanBase(ctx, { hair: 0x1e1410, iris: 0x3a2a1a, torso: tm(0xf0e8dc), sleeve: coat, cuff: true, bootM: tm(0x2a1a12), glove: tm(0x2a1a12), pants: 0x2e2a30 });
  // long coat: shoulders + body + tails
  P(body, gk('capcoat', () => new THREE.LatheGeometry([[0.29, 0.98], [0.32, 1.2], [0.37, 1.42], [0.37, 1.54], [0.28, 1.66], [0.14, 1.74]].map(([r, y]) => new THREE.Vector2(r, y)), 16, 0.55, PI * 2 - 1.1)), coatM);
  for (const [x, ry] of [[-0.2, -0.5], [0.2, 0.5], [0, PI]]) N(P(body, clothGeo(x ? 0.32 : 0.5, 0.82, 0.08, 0.08, 34), coatM, x, 1.02, x ? 0.12 : -0.28, 0.08, ry, 0));
  for (const s of [-1, 1]) { P(body, Q.box(0.05, 0.66, 0.03), gold, s * 0.14, 1.3, 0.31, 0, s * 0.3, 0); for (let i = 0; i < 3; i++) N(P(body, Q.sph(0.022, 6, 4), gold, s * 0.17, 1.12 + i * 0.13, 0.32)); }
  N(P(body, clothGeo(0.12, 0.45, 0.2, 0.02, 35), sash, -0.27, 1.02, 0.1, 0.1, -0.4, -0.1)); P(body, Q.tor(0.31, 0.035, 4, 16), tm(0x2a3a7a), 0, 1.04, 0, PI / 2, 0, 0);
  P(body, Q.cone(0.1, 0.12, 6), white, 0, 1.6, 0.24, -0.3, 0, PI); // jabot
  for (const s of [-1, 1]) { P(parts[s < 0 ? 'armL' : 'armR'], Q.sph(0.16, 12, 8, 0, PI * 2, 0, PI / 2), coat, 0, 0.0, 0, 0, 0, -s * 0.35, 1.1, 0.7, 1); P(parts[s < 0 ? 'armL' : 'armR'], Q.tor(0.14, 0.02, 4, 12), gold, 0, -0.04, 0, PI / 2, 0, -s * 0.35); for (let i = 0; i < 4; i++) N(P(parts[s < 0 ? 'armL' : 'armR'], Q.cyl(0.006, 0.006, 0.08, 3), gold, s * (0.06 + i * 0.03), -0.04, 0.1, 0, 0, 0)); }
  // face: eyepatch + moustache
  P(o.H, Q.tor(0.245, 0.012, 4, 16), dark, 0, 0.02, 0, 0.2, 0, -0.35); P(o.H, Q.sph(0.05, 8, 6), dark, -0.09, 0.0, 0.22, 0, 0, 0, 1, 1.1, 0.4);
  for (const s of [-1, 1]) P(o.H, hornGeo(0.025, 0.13, -0.5), o.hair, s * 0.03, -0.09, 0.23, 0, 0, s * 1.9);
  // tricorn hat with plume
  P(o.H, gk('tricorn', () => { const gg = new THREE.CylinderGeometry(0.42, 0.42, 0.03, 18, 1); const p = gg.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), r = Math.hypot(p.getX(i), p.getZ(i)); p.setY(i, p.getY(i) + Math.pow(Math.abs(Math.sin(a * 1.5 + PI / 4)), 2) * r * 0.45); } gg.computeVertexNormals(); return gg; }), dark, 0, 0.18, 0);
  P(o.H, Q.sph(0.23, 14, 8, 0, PI * 2, 0, PI / 2), dark, 0, 0.18, 0, 0, 0, 0, 1, 1.05, 1);
  P(o.H, Q.tor(0.4, 0.015, 4, 20), gold, 0, 0.2, 0, PI / 2, 0, 0);
  P(o.H, tubeGeo('plume', [[0.15, 0.3, -0.05], [0.3, 0.45, -0.2], [0.35, 0.35, -0.45]], 0.05, 10, 6, 0.7), tm(0xd83a3a));
  N(P(o.H, Q.ico(0.035, 0), gold, 0.15, 0.3, 0.05));
  // cutlass with gold basket hilt
  const w = weaponMount(parts.armR, -0.66);
  P(w, hornGeo(0.06, 0.9, 0.22), steel, 0, 0.1, 0, 0, 0, 0, 1, 1, 0.28);
  P(w, Q.tor(0.07, 0.015, 4, 10, PI), gold, 0, 0.02, 0.0, 0, PI / 2, 0); P(w, Q.rbox(0.2, 0.035, 0.05, 0.015), gold, 0, 0.08, 0); P(w, Q.cyl(0.024, 0.024, 0.14, 6), dark, 0, -0.03, 0);
  return 2.55;
};

// generic elite hook: golden ground aura + rising motes (any kind, def.elite)
function eliteAura(ctx, h) {
  const { body } = ctx, R0 = Math.min(1.1, Math.max(0.45, h * 0.36)), ring = tm(0x3a2a08, { emissive: 0xffc84a, ei: 1.0 });
  const g = grp(body, 0, 0, 0, 0, 0, 0, R0);
  N(P(g, Q.tor(1, 0.035, 4, 36), ring, 0, 0.03, 0, PI / 2, 0, 0)); N(P(g, Q.tor(0.76, 0.02, 4, 30), ring, 0, 0.03, 0, PI / 2, 0, 0));
  for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2; N(P(g, Q.box(0.05, 0.02, 0.2), ring, Math.cos(a) * 0.88, 0.03, Math.sin(a) * 0.88, 0, -a, 0)); }
  sparks(body, 14, [R0 * 2, h * 0.7, R0 * 2, 0, 0.1, 0], 0xffd86a, 0.1 * ctx.S, 91, 0.5);
}

// ---------- RAID: Emberwyrm Vyrnax, Ember Spawn, Ember Pylon ----------
const membraneTex = (base, glow) => rep(paint(`mmemb${base}${glow}`, 128, 128, (x, w, h) => {
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(lighten(base, 0.12))); g.addColorStop(1, css(base, 0.7)); x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.strokeStyle = css(darken(base, 0.5)); x.lineWidth = 2; const r = R(77);
  for (let i = 0; i < 10; i++) { let px = r() * w, py = 0; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 6; k++) { px += (r() - 0.5) * 22; py += h / 6; x.lineTo(px, py); } x.stroke(); }
}));
const fineScaleTex = (base) => rep(paint(`mfscale${base}`, 128, 128, (x, w, h) => {
  x.fillStyle = css(base); x.fillRect(0, 0, w, h);
  for (let row = 0; row < 26; row++) for (let i = 0; i < 17; i++) { const cx = i * 8 + (row % 2) * 4, cy = row * 5; x.fillStyle = css(lighten(base, 0.14)); x.beginPath(); x.arc(cx, cy, 4, 0, Math.PI); x.fill(); x.strokeStyle = css(base, 0.5); x.lineWidth = 1; x.stroke(); }
}));
const veinTex = (seed) => rep(paint(`mvein${seed}`, 128, 128, (x, w, h) => { // emissive vein mask (white = glowing)
  x.fillStyle = '#000'; x.fillRect(0, 0, w, h); const lines = crackLines(seed, w, h);
  x.strokeStyle = '#5a2006'; drawCracks(x, lines.slice(0, 6), 4); x.strokeStyle = '#ffc890'; drawCracks(x, lines.slice(0, 6), 1.5);
}));

BUILD.vyrnax = (ctx) => {
  const { body, parts, def } = ctx, S = ctx.S, g = def.glow ?? 0xff7a2a;
  body.userData.boost = ctx.boost = { value: 1 };
  const sc = tm(0xffffff, { map: fineScaleTex(def.color), emap: veinTex(41), emissive: g, ei: 0.75 }), scD = tm(0xffffff, { map: fineScaleTex(darken(def.color, 0.75)) });
  const belly = tm(0xffffff, { map: bandTex(0x5a3a2a, 0x3a2620, 8, 'vy'), emap: veinTex(43), emissive: g, ei: 0.6 }), obs = tm(0x161012, { flat: true }), horn = tm(0x2e2626), hornT = tm(0x6a5a52);
  const glowM = gl(g, 1.3), hot = gl(0xffd27a, 1.4), memb = tm(0xffffff, { map: membraneTex(0x3a1e1a, g), side: DS }), edge = gl(0xff6a20, 1.2), tooth = tm(0xf0e2c8), eye = gl(0xffe07a, 1.8);
  // ---- torso ----
  P(body, Q.sph(1.0, 20, 14), sc, 0, 2.3, 0.15, 0, 0, 0, 1.05, 0.95, 1.7);
  P(body, Q.sph(0.85, 18, 12), sc, 0, 2.45, 1.25, 0, 0, 0, 1.05, 1.0, 1.0); // chest
  P(body, Q.sph(0.85, 18, 12), belly, 0, 1.95, 0.55, 0, 0, 0, 0.85, 0.75, 1.6);
  P(body, Q.sph(0.8, 16, 12), sc, 0, 2.2, -1.2, 0, 0, 0, 1.05, 0.95, 1.0); // hips
  for (let i = 0; i < 9; i++) { const z = 1.7 - i * 0.42, y = 3.15 - Math.abs(z - 0.4) * 0.18; P(body, hornGeo(0.13, 0.55 - Math.abs(i - 3) * 0.04, 0.5), obs, 0, y, z, -0.3, 0, 0); N(P(body, Q.sph(0.05, 6, 4), glowM, 0, y + 0.42 - Math.abs(i - 3) * 0.03, z - 0.16)); }
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) P(body, rockGeo(0.22, 140 + i + (s > 0 ? 9 : 0), 0, 1.3, 0.5, 1), obs, s * 0.95, 2.5 - i * 0.05, 1.0 - i * 0.7, 0, 0, s * 0.6);
  // ---- legs (front pair clawed, hind pair digitigrade) ----
  for (const [x, z, front] of [[-0.85, 1.25, 1], [0.85, 1.25, 1], [-0.8, -1.15, 0], [0.8, -1.15, 0]]) {
    const l = pv(body, x, 2.0, z); parts.legs.push(l); const s = Math.sign(x);
    P(l, Q.sph(0.45, 14, 10), sc, s * 0.1, 0, 0, 0, 0, 0, 1, 1.25, 1.1);
    seg(l, [s * 0.12, -0.1, 0], [s * 0.18, -1.05, front ? 0.3 : -0.25], 0.36, 0.25, sc, 10);
    seg(l, [s * 0.18, -1.05, front ? 0.3 : -0.25], [s * 0.15, -1.85, front ? 0.15 : 0.1], 0.24, 0.18, scD, 9);
    P(l, Q.rbox(0.5, 0.22, 0.62, 0.1), scD, s * 0.15, -1.92, front ? 0.35 : 0.28);
    claws(l, s * 0.15, -1.95, front ? 0.7 : 0.62, 3, tooth, 0.06, 0.3, 0.16, 1.85);
    for (let i = 0; i < 2; i++) P(l, Q.cone(0.07, 0.3, 5), obs, s * 0.35, -0.6 - i * 0.35, front ? 0.1 : -0.35, 0, 0, -s * 1.3);
  }
  // ---- neck chain + head ----
  const n1 = pv(body, 0, 2.85, 1.75, 'neck1'); seg(n1, [0, 0, 0], [0, 0.75, 0.6], 0.62, 0.5, sc, 12);
  for (let i = 0; i < 3; i++) P(n1, hornGeo(0.1, 0.42, 0.5), obs, 0, 0.35 + i * 0.25, -0.1 + i * 0.22, -0.6, 0, 0);
  P(n1, Q.sph(0.45, 12, 10), belly, 0, 0.3, 0.45, 0, 0, 0, 0.9, 1.2, 0.6);
  const n2 = pv(n1, 0, 0.75, 0.6, 'neck2'); seg(n2, [0, 0, 0], [0, 0.55, 0.65], 0.5, 0.42, sc, 12); P(n2, Q.sph(0.5, 12, 10), sc, 0, 0, 0);
  for (let i = 0; i < 2; i++) P(n2, hornGeo(0.09, 0.38, 0.5), obs, 0, 0.3 + i * 0.25, 0.05 + i * 0.3, -0.7, 0, 0);
  const H = parts.head = pv(n2, 0, 0.6, 0.7);
  P(H, Q.sph(0.5, 16, 12), sc, 0, 0.12, 0, 0, 0, 0, 1.0, 0.85, 1.1);
  P(H, Q.rbox(0.62, 0.36, 1.0, 0.14), sc, 0, 0.08, 0.7, 0.08, 0, 0); // snout
  P(H, Q.rbox(0.5, 0.12, 0.6, 0.05), obs, 0, 0.3, 0.75, 0.15, 0, 0); // nose plate
  for (const s of [-1, 1]) {
    N(P(H, Q.sph(0.04, 6, 4), glowM, s * 0.13, 0.22, 1.18)); // nostril glow
    P(H, Q.rbox(0.3, 0.1, 0.12, 0.04), obs, s * 0.24, 0.33, 0.32, 0, s * 0.3, -s * 0.35); // brow ridge
    N(P(H, Q.sph(0.07, 10, 8), eye, s * 0.26, 0.24, 0.42, 0, s * 0.4, -s * 0.4, 1.4, 0.45, 0.6));
    P(H, tubeGeo('vyhorn' + s, [[s * 0.25, 0.35, 0.0], [s * 0.45, 0.6, -0.5], [s * 0.5, 0.65, -1.1], [s * 0.42, 0.95, -1.55]], 0.13, 16, 7, 0.92), horn); // main swept horns
    P(H, hornGeo(0.07, 0.55, 0.6), hornT, s * 0.42, 0.1, -0.1, -1.2, 0, -s * 0.7);
    for (let i = 0; i < 3; i++) P(H, hornGeo(0.05, 0.3 - i * 0.05, 0.4), obs, s * (0.38 + i * 0.03), -0.05 - i * 0.12, 0.25 - i * 0.18, -0.4, 0, -s * 1.4); // cheek frills
  }
  for (let i = 0; i < 5; i++) P(H, hornGeo(0.06, 0.5 - Math.abs(i - 2) * 0.08, 0.7), obs, (i - 2) * 0.1, 0.42, -0.05 - Math.abs(i - 2) * 0.05, -0.7, 0, -(i - 2) * 0.2); // crest
  for (let i = 0; i < 6; i++) N(P(H, Q.cone(0.035, 0.14, 4), tooth, (i % 2 ? 1 : -1) * (0.26 - Math.floor(i / 2) * 0.02), -0.08, 0.5 + Math.floor(i / 2) * 0.22, PI, 0, 0));
  const J = pv(H, 0, -0.08, 0.15, 'jaw');
  P(J, Q.rbox(0.54, 0.18, 1.0, 0.08), scD, 0, -0.08, 0.52);
  for (let i = 0; i < 6; i++) N(P(J, Q.cone(0.03, 0.12, 4), tooth, (i % 2 ? 1 : -1) * (0.22 - Math.floor(i / 2) * 0.02), 0.04, 0.4 + Math.floor(i / 2) * 0.22));
  for (const s of [-1, 1]) P(J, hornGeo(0.05, 0.3, 0.4), obs, s * 0.24, -0.15, 0.1, -2.4, 0, s * 0.3);
  const MG = pv(H, 0, -0.02, 0.75, 'mouthGlow'); N(P(MG, Q.sph(0.26, 12, 10), hot, 0, 0, 0, 0, 0, 0, 1, 0.6, 1.6)); // breath charge (bone scale 0..1)
  const FL = pv(H, 0, -0.05, 1.15, 'flame'); // breath plume (bone scale 0..1), points +Z
  N(P(FL, gk('vyflame', () => { const gg = new THREE.ConeGeometry(1.0, 6, 12, 4, true); gg.rotateX(-PI / 2); gg.translate(0, 0, 3); return gg; }), tm(0x220400, { emissive: 0xff4a08, ei: 1.0, side: DS })));
  N(P(FL, gk('vyflame2', () => { const gg = new THREE.ConeGeometry(0.55, 5, 10, 2, true); gg.rotateX(-PI / 2); gg.translate(0, 0, 2.5); return gg; }), tm(0x331000, { emissive: 0xffa020, ei: 1.1, side: DS })));
  // ---- wings: arm bone + tip bone, membranes, ember-lit trailing edge ----
  for (const s of [-1, 1]) {
    const W = pv(body, s * 0.75, 3.05, 0.9, s < 0 ? 'wingL' : 'wingR'), w = grp(W); w.scale.x = s;
    seg(w, [0, 0, 0], [2.2, 0.55, -0.3], 0.22, 0.15, sc, 9); P(w, Q.sph(0.2, 10, 8), sc, 2.2, 0.55, -0.3);
    P(w, hornGeo(0.09, 0.45, 0.3), obs, 2.25, 0.65, -0.25, -0.3, 0, -0.9);
    N(P(w, shapeGeo('vymemb1', [[0, 0.3], [2.2, 0.3], [1.9, 1.4, 1.55, 2.4], [0.9, 2.1, 0.2, 2.4], [0, 1.6]]), memb, 0, 0.1, 0, 0, 0, 0.25, 1, 1, -1));
    seg(w, [0.2, 0.05, -2.6], [1.55, 0.35, -2.7], 0.05, 0.05, edge, 5); seg(w, [1.55, 0.35, -2.7], [2.2, 0.55, -0.6], 0.05, 0.05, edge, 5);
    const T = pv(W, s * 2.2, 0.55, -0.3, s < 0 ? 'wingTipL' : 'wingTipR'), t = grp(T); t.scale.x = s;
    seg(t, [0, 0, 0], [2.4, 0.3, 0.3], 0.14, 0.06, sc, 8);
    const fingers = [[2.4, 0.3, 0.3], [2.6, 0.0, -1.0], [2.0, -0.2, -2.1], [1.0, -0.3, -2.7]];
    for (const f of fingers) seg(t, [0, 0, 0], f, 0.09, 0.03, scD, 6);
    P(t, hornGeo(0.08, 0.35, 0.3), obs, 2.4, 0.3, 0.3, -0.5, 0, -1.3);
    N(P(t, shapeGeo('vymemb2', [[0, -0.3], [2.4, -0.3], [2.75, 0.4, 2.6, 1.0], [2.5, 1.6, 2.0, 2.1], [1.6, 2.3, 1.0, 2.7], [0.5, 2.3, 0, 2.6]]), memb, 0, 0, 0, 0, 0, 0, 1, 1, -1));
    for (let i = 0; i < 3; i++) { const a = fingers[i + 1], b = fingers[i]; seg(t, [a[0], a[1], a[2]], [(a[0] + b[0]) / 2 + 0.25, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 - 0.25], 0.045, 0.045, edge, 4); seg(t, [(a[0] + b[0]) / 2 + 0.25, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 - 0.25], [b[0], b[1], b[2]], 0.045, 0.045, edge, 4); }
  }
  // ---- tail chain: 3 bones, spiked ember club ----
  let tp = body, base = [0, 2.25, -1.85]; const radii = [[0.55, 0.42], [0.42, 0.28], [0.28, 0.16]];
  for (let i = 0; i < 3; i++) {
    const T = pv(tp, base[0], base[1], base[2], i ? 'tail' + (i + 1) : 'tail'); tp = T; base = [0, -0.15 - i * 0.05, -1.45];
    seg(T, [0, 0, 0], base, radii[i][0], radii[i][1], sc, 10);
    for (let k = 0; k < 2; k++) P(T, hornGeo(0.09 - i * 0.02, 0.38 - i * 0.07, 0.5), obs, 0, radii[i][0] * 0.8 - k * 0.05, -0.4 - k * 0.6, -0.5, 0, 0);
  }
  P(tp, rockGeo(0.42, 151, 1, 1, 0.85, 1.3), tm(0xffffff, { map: stoneTex(0x2a2224, 51), emap: veinTex(45), emissive: g, ei: 1.4, flat: true }), 0, -0.25, -1.75);
  for (let i = 0; i < 7; i++) { const a = (i / 7) * PI * 2; P(tp, hornGeo(0.09, 0.45, 0), obs, Math.cos(a) * 0.32, -0.25 + Math.sin(a) * 0.3, -1.75 - (i % 2) * 0.25, 0, 0, a - PI / 2); }
  P(tp, hornGeo(0.12, 0.6, 0), obs, 0, -0.3, -2.2, -PI / 2, 0, 0);
  // ---- enrage drips (bone scale 0 -> 1) ----
  const D = pv(body, 0, 0, 0, 'drips');
  for (let i = 0; i < 10; i++) { const a = -1.3 + (i % 5) * 0.65, z = i < 5 ? 0.9 : -0.7; P(D, L([[0.0, 0], [0.05, 0.05], [0.035, 0.22], [0.0, 0.3]], 8), glowM, Math.sin(a) * 1.0, 1.75 - Math.abs(Math.sin(a)) * 0.25, z + Math.cos(a) * 0.2, PI, 0, 0, 1, 0.7 + (i % 3) * 0.4, 1); }
  // embers (single fx object)
  sparks(body, 36, [4.5, 4.5, 6, 0, 0.6, 0], g, 0.22 * S, 101, 0.15);
  return 4.4;
};

BUILD.ember_spawn = (ctx) => { // small magma whelp add
  const { body, parts, def } = ctx, g = def.glow ?? 0xff6a1a;
  const sk = tm(0xffffff, { map: stoneTex(0x3a2a26, 61), emap: veinTex(61), emissive: g, ei: 1.2, flat: true }), obs = tm(0x161012, { flat: true }), hot = gl(0xffb04a, 1.3), belly = tm(0x5a2a1a, { emissive: g, ei: 0.35 });
  P(body, Q.sph(0.4, 14, 10), sk, 0, 0.62, 0, 0, 0, 0, 0.9, 0.82, 1.35);
  P(body, Q.sph(0.3, 12, 8), belly, 0, 0.52, 0.18, 0, 0, 0, 0.9, 0.7, 1.2);
  for (let i = 0; i < 5; i++) P(body, hornGeo(0.06, 0.22, 0.5), obs, 0, 0.95 - i * 0.02, 0.3 - i * 0.18, -0.4, 0, 0);
  const H = parts.head = pv(body, 0, 0.82, 0.55);
  P(H, Q.sph(0.28, 14, 10), sk, 0, 0, 0, 0, 0, 0, 1, 0.85, 1.1); P(H, Q.rbox(0.28, 0.16, 0.42, 0.07), sk, 0, -0.02, 0.32); P(H, Q.rbox(0.24, 0.08, 0.36, 0.04), obs, 0, -0.14, 0.3, 0.2, 0, 0);
  N(P(H, Q.box(0.2, 0.04, 0.26), hot, 0, -0.09, 0.32, 0.1, 0, 0)); for (const s of [-1, 1]) N(P(H, Q.sph(0.025, 6, 4), hot, s * 0.06, 0.04, 0.53));
  for (const s of [-1, 1]) { N(P(H, Q.sph(0.06, 8, 6), gl(0xffe07a, 1.6), s * 0.13, 0.08, 0.25, 0, 0, -s * 0.3, 1.2, 0.7, 0.6)); P(H, hornGeo(0.05, 0.28, 0.6), obs, s * 0.12, 0.18, -0.05, -0.6, 0, -s * 0.3); }
  parts.wingL = pv(body, -0.2, 0.9, 0.15); parts.wingR = pv(body, 0.2, 0.9, 0.15);
  for (const [w, s] of [[parts.wingL, -1], [parts.wingR, 1]]) batWing(grp(w, 0, 0, 0, 0, s * 0.2, s * 0.3), s, 0.55, tm(0x5a1e14, { emissive: g, ei: 0.25, side: DS }), obs);
  for (const [x, z] of [[-0.22, 0.3], [0.22, 0.3], [-0.22, -0.3], [0.22, -0.3]]) { const l = pv(body, x, 0.5, z); P(l, Q.cap(0.08, 0.18, 8), sk, 0, -0.17, 0); P(l, Q.rbox(0.13, 0.06, 0.16, 0.025), obs, 0, -0.34, 0.04); parts.legs.push(l); }
  const tp = pv(body, 0, 0.62, -0.5, 'tail'), tb = grp(tp, 0, -0.62, 0.5);
  P(tb, tubeGeo('estail', [[0, 0.62, -0.5], [0, 0.5, -0.85], [0.1, 0.35, -1.1]], 0.13, 10, 7, 0.85), sk); N(P(tb, Q.cone(0.08, 0.25, 6), hot, 0.1, 0.38, -1.2, -1.6, 0, 0));
  sparks(body, 10, [0.8, 0.9, 1.2, 0, 0.5, 0], g, 0.12 * ctx.S, 102, 0.6);
  return 1.25;
};

BUILD.ember_pylon = (ctx) => { // crystal obelisk that channels a beam to the boss
  const { body, parts, def } = ctx, g = def.glow ?? 0xff6a1a;
  const stone = tm(0xffffff, { map: stoneTex(0x3a3236, 71), flat: true }), obs = tm(0x1a1416, { flat: true }), rune = gl(g, 1.3);
  const crystal = tm(0x3a1206, { emissive: g, ei: 1.0, flat: true, pulse: [0.3, 3] }), crysL = tm(0x6a2a10, { emissive: 0xffb04a, ei: 1.2, flat: true });
  P(body, Q.cyl(1.0, 1.2, 0.4, 8), stone, 0, 0.2, 0); P(body, Q.cyl(0.75, 0.9, 0.35, 8), stone, 0, 0.55, 0);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2 + PI / 8; N(P(body, Q.box(0.18, 0.06, 0.04), rune, Math.cos(a) * 1.06, 0.25, Math.sin(a) * 1.06, 0, -a + PI / 2, 0)); }
  for (let i = 0; i < 4; i++) { const a = (i / 4) * PI * 2 + 0.4; P(body, hornGeo(0.16, 1.3, 0.25), obs, Math.cos(a) * 0.75, 0.6, Math.sin(a) * 0.75, Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35); }
  const C = parts.head = pv(body, 0, 2.3, 0, 'crystal'); // floating crystal (bobs/spins; shatters on death)
  P(C, gk('pylcrys', () => { const gg = new THREE.OctahedronGeometry(0.6, 0); gg.scale(0.75, 2.0, 0.75); return gg; }), crystal);
  for (let i = 0; i < 4; i++) { const a = (i / 4) * PI * 2; P(C, gk('pylcrys2', () => { const gg = new THREE.OctahedronGeometry(0.22, 0); gg.scale(0.7, 1.8, 0.7); return gg; }), crysL, Math.cos(a) * 0.55, -0.3, Math.sin(a) * 0.55, Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3); }
  const ring = pv(body, 0, 2.3, 0, 'ring'); ring.userData.spin = 0.8;
  P(ring, Q.tor(0.95, 0.05, 4, 24), stone, 0, 0, 0, PI / 2, 0, 0); for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2; N(P(ring, Q.box(0.12, 0.12, 0.06), rune, Math.cos(a) * 0.95, 0, Math.sin(a) * 0.95, 0, -a, 0)); }
  const B = pv(body, 0, 2.3, 0, 'beam'); // unit beam along +Z, aimed + stretched by animateMonster(st.beamTo)
  N(P(B, gk('pylbeam', () => { const gg = new THREE.CylinderGeometry(0.12, 0.12, 1, 8, 1, true); gg.rotateX(PI / 2); gg.translate(0, 0, 0.5); return gg; }), tm(0x331100, { emissive: 0xffa040, ei: 1.5, side: DS })));
  N(P(B, gk('pylbeam2', () => { const gg = new THREE.CylinderGeometry(0.05, 0.05, 1, 6, 1, true); gg.rotateX(PI / 2); gg.translate(0, 0, 0.5); return gg; }), tm(0x442200, { emissive: 0xffe8b0, ei: 1.6 })));
  sparks(body, 16, [1.6, 2.8, 1.6, 0, 0.6, 0], g, 0.16 * ctx.S, 103, 0.7);
  return 3.4;
};

// ---------- RAID 2: The Sunken Colosseum (js/colosseum.js) — gladiators, beasts, the Siege Colossus, Lanista Varok ----------
// One parametric gladiator rig (def.gear: 'net' | 'trident' | 'whip' | 'twin' | 'lanista') + a construct for the Colossus.
const scaleMailTex = (base) => rep(paint(`mscale2${base}`, 64, 64, (x, w, h) => { x.fillStyle = css(darken(base, 0.7)); x.fillRect(0, 0, w, h); for (let r = 0; r < 9; r++) for (let i = 0; i < 9; i++) { x.fillStyle = css(r % 2 ? base : lighten(base, 0.1)); x.beginPath(); x.arc(i * 8 + (r % 2) * 4, r * 8, 4.5, 0, Math.PI); x.fill(); } }));
function tideHelm(H, m, crest, visor, s = 1) { // rounded galea with a fin crest and a grilled visor (original design)
  P(H, Q.sph(0.29 * s, 16, 12, 0, PI * 2, 0, PI * 0.62), m, 0, 0.02, -0.01);
  P(H, Q.tor(0.285 * s, 0.03, 4, 18), m, 0, -0.02, 0, PI / 2, 0, 0);
  P(H, shapeGeo('fincrest', [[0, 0], [0.12, 0.16], [0.02, 0.36], [-0.28, 0.42], [-0.5, 0.2], [-0.36, 0.06]], false), crest, 0.012, 0.18, 0.1, 0, -PI / 2, 0, s, s, s);
  for (let i = -2; i <= 2; i++) N(P(H, Q.box(0.012, 0.2, 0.02), visor, i * 0.045, -0.04, 0.27 * s));
  P(H, Q.rbox(0.26, 0.03, 0.03, 0.01), visor, 0, 0.06, 0.27 * s); P(H, Q.rbox(0.26, 0.03, 0.03, 0.01), visor, 0, -0.14, 0.26 * s);
  for (const k of [-1, 1]) P(H, Q.rbox(0.05, 0.2, 0.16, 0.02), m, k * 0.27 * s, -0.08, 0.06);
}
BUILD.gladiator = (ctx) => {
  const { body, parts, def } = ctx, gear = def.gear || 'trident', acc = def.accent ?? 0x2ab8a8, g = def.glow ?? acc;
  const bronze = tm(0xc89a4a), bronzeD = tm(0x8a6a34), steel = tm(0xd8dee4), steelD = tm(0x6a7078), accM = tm(acc), accS = tm(acc, { side: DS }), glowM = gl(g, 1.2);
  const lanista = gear === 'lanista', twin = gear === 'twin';
  const o = humanBase(ctx, { skin: def.skin ?? 0xc89070, hair: def.hair ?? 0x2a1a12, iris: 0x2a2a2a, pants: lanista ? 0x2a1a1a : 0x4a3424, torso: tm(lanista ? darken(def.color, 0.9) : 0xffffff, lanista ? {} : { map: leatherTexM(def.color) }), sleeve: tm(def.skin ?? 0xc89070), noHair: true, cuff: true, bootM: tm(0x3a2a1a), glove: tm(0x3a2a1a) });
  // subligaculum belt + hanging leather strips (pteruges)
  P(body, Q.tor(0.31, 0.05, 5, 18), bronzeD, 0, 1.02, 0, PI / 2, 0, 0);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * PI * 2; N(P(body, Q.rbox(0.09, 0.32, 0.025, 0.01), i % 2 ? accM : tm(0x5a3a22), Math.sin(a) * 0.3, 0.84, Math.cos(a) * 0.3, 0.08, a, 0)); }
  if (lanista) { // heavy muscled cuirass, gold laurel, crimson cloak
    P(body, L([[0.29, 1.0], [0.33, 1.2], [0.38, 1.42], [0.37, 1.55], [0.27, 1.67], [0.12, 1.74]], 18), tm(0xffffff, { map: scaleMailTex(def.color) }));
    P(body, Q.sph(0.2, 12, 8), tm(def.color), -0.12, 1.43, 0.24, 0, 0, 0, 1, 0.8, 0.5); P(body, Q.sph(0.2, 12, 8), tm(def.color), 0.12, 1.43, 0.24, 0, 0, 0, 1, 0.8, 0.5);
    N(P(body, clothGeo(0.9, 1.35, 0.15, 0.12, 61), tm(0x8a1a1a, { side: DS }), 0, 1.66, -0.3, 0.12, 0, 0));
    for (const s of [-1, 1]) { const arm = parts[s < 0 ? 'armL' : 'armR']; P(arm, Q.sph(0.19, 12, 8, 0, PI * 2, 0, PI / 2), GOLD(), 0, 0.02, 0, 0, 0, -s * 0.3, 1.15, 0.8, 1.1); for (let i = 0; i < 3; i++) P(arm, Q.tor(0.11 - i * 0.004, 0.025, 4, 12), GOLD(), 0, -0.36 - i * 0.07, 0, PI / 2, 0, 0); }
  } else { // bare chest with a leather shoulder harness; manica (segmented arm guard) on the weapon arm
    seg(body, [-0.26, 1.62, 0.18], [0.24, 1.05, 0.26], 0.03, 0.03, tm(0x5a3a22), 5); seg(body, [-0.26, 1.62, -0.18], [0.24, 1.05, -0.26], 0.03, 0.03, tm(0x5a3a22), 5);
    for (let i = 0; i < 5; i++) P(parts.armR, Q.cyl(0.1 - i * 0.004, 0.105 - i * 0.004, 0.07, 10), i % 2 ? steelD : steel, 0, -0.05 - i * 0.09, 0);
    P(parts.armR, Q.sph(0.17, 12, 8, 0, PI * 2, 0, PI / 2), bronze, 0.02, 0.04, 0, 0, 0, -0.35, 1.1, 0.7, 1); // galerus shoulder plate
    for (let i = 0; i < 3; i++) P(parts.legL, Q.cyl(0.13, 0.13, 0.06, 10), bronzeD, 0, -0.5 - i * 0.1, 0); // greave wraps
  }
  // helmets
  if (lanista) { P(o.H, Q.sph(0.27, 16, 12, 0, PI * 2, 0, PI * 0.5), tm(0x8a1a1a), 0, 0.03, -0.02); for (let i = 0; i < 9; i++) { const a = -1.2 + i * 0.3; P(o.H, Q.cone(0.035, 0.16, 4), GOLD(), Math.sin(a) * 0.25, 0.16 + Math.cos(a) * 0.02, Math.cos(a) * 0.12 - 0.05, -0.3, 0, -a * 0.6); } // laurel
    P(o.H, Q.tor(0.255, 0.02, 4, 18), GOLD(), 0, 0.12, -0.02, PI / 2 - 0.15, 0, 0); for (const s of [-1, 1]) P(o.H, hornGeo(0.025, 0.12, -0.5), tm(0x3a2a20), s * 0.04, -0.12, 0.22, 0, 0, s * 1.8); }
  else if (twin) { // mirror mask: a smooth half-light, half-dark face plate
    P(o.H, Q.sph(0.265, 16, 12), tm(def.hair ?? 0x1a1a1a), 0, 0.02, -0.03, 0, 0, 0, 1, 1, 0.95);
    P(o.H, Q.sph(0.262, 14, 10, 0, PI, 0, PI), tm(0xf0f0f4), 0, 0, 0.02, 0, -PI / 2, 0, 1, 1, 0.9); P(o.H, Q.sph(0.262, 14, 10, 0, PI, 0, PI), tm(0x1a1a22), 0, 0, 0.02, 0, PI / 2, 0, 1, 1, 0.9);
    for (const s of [-1, 1]) N(P(o.H, Q.sph(0.035, 8, 6), glowM, s * 0.09, 0.02, 0.25, 0, 0, 0, 1.6, 0.6, 0.5));
    N(P(body, clothGeo(0.5, 1.1, 0.25, 0.15, 63), accS, 0, 1.68, -0.26, 0.1, 0, 0)); }
  else if (gear === 'whip') { P(o.H, Q.sph(0.27, 16, 12, 0, PI * 2, 0, PI * 0.55), tm(0xffffff, { map: furTex(0x6a5a44) }), 0, 0.02, -0.02); for (const s of [-1, 1]) P(o.H, tubeGeo('orrunhorn' + s, [[s * 0.2, 0.12, 0], [s * 0.38, 0.24, -0.05], [s * 0.44, 0.46, 0.05]], 0.06, 10, 6, 0.9), tm(0xe8dcc0));
    N(P(body, clothGeo(0.95, 0.75, 0.3, 0.2, 64), tm(0xffffff, { map: furTex(0x7a6448), side: DS }), 0, 1.75, -0.22, 0.2, 0, 0)); P(body, Q.sph(0.34, 14, 8, 0, PI * 2, 0, PI / 2), tm(0xffffff, { map: furTex(0x7a6448) }), 0, 1.6, 0, 0, 0, 0, 1.25, 0.6, 1);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) N(P(body, Q.cone(0.03, 0.12, 4), tm(0xf0e8d8), s * (0.16 + i * 0.05), 1.45 - i * 0.02, 0.32, 0.4, 0, 0)); }
  else tideHelm(o.H, steel, accS, steelD);
  // weapons
  const w = weaponMount(parts.armR, -0.66), wl = weaponMount(parts.armL, -0.66);
  const wood = tm(0x6a4a2e);
  if (gear === 'trident' || lanista) { // long haft, three barbed tines (lanista: a war-spear with a gold-socketed leaf blade)
    P(w, Q.cyl(0.032, 0.032, 2.5, 6), lanista ? tm(0x2a1a14) : wood, 0, 0.55, 0);
    if (lanista) { P(w, gk('leafblade', () => { const gg = new THREE.ConeGeometry(0.12, 0.7, 4, 1); gg.scale(1, 1, 0.3); return gg; }), steel, 0, 2.1, 0); P(w, Q.cyl(0.05, 0.04, 0.16, 8), GOLD(), 0, 1.72, 0); N(P(w, Q.sph(0.04, 6, 4), glowM, 0, 1.68, 0.05)); }
    else { P(w, Q.rbox(0.36, 0.05, 0.05, 0.02), steel, 0, 1.8, 0); for (const x of [-0.16, 0, 0.16]) { P(w, Q.cone(0.035, x ? 0.34 : 0.44, 5), steel, x, 2.0 + (x ? 0 : 0.05), 0); } }
  }
  if (gear === 'net') { // weighted net (left) + short sica (right)
    const net = grp(parts.armL, 0, -0.68, 0.15);
    const nm = tm(0xd8c8a0, { side: DS });
    for (let i = -3; i <= 3; i++) { N(P(net, Q.box(0.8, 0.012, 0.014), nm, 0, -0.02, i * 0.11)); N(P(net, Q.box(0.014, 0.012, 0.8), nm, i * 0.11, -0.02, 0)); }
    P(net, gk('netsag', () => { const gg = new THREE.SphereGeometry(0.4, 10, 6, 0, PI * 2, PI * 0.55, PI * 0.45); return gg; }), tm(0xc8b890, { opacity: 0.55, side: DS }), 0, 0.05, 0);
    for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2; P(net, Q.sph(0.045, 6, 4), steelD, Math.cos(a) * 0.38, -0.12, Math.sin(a) * 0.38); }
    P(w, hornGeo(0.05, 0.55, 0.35), steel, 0, 0.1, 0, 0, 0, 0, 1, 1, 0.3); P(w, Q.cyl(0.024, 0.024, 0.14, 6), tm(0x2a1a12), 0, -0.03, 0);
  }
  if (gear === 'trident') { const sh = grp(parts.armL, 0.08, -0.45, 0.1, 0, PI / 2, 0); P(sh, Q.cyl(0.32, 0.32, 0.05, 16), bronze, 0, 0, 0, 0, 0, PI / 2); P(sh, Q.sph(0.07, 8, 6), steel, 0.04, 0, 0); P(sh, Q.tor(0.3, 0.025, 4, 16), accM, 0.02, 0, 0, 0, PI / 2, 0); }
  if (gear === 'whip') { // coiled whip + hooked goad
    P(w, tubeGeo('whipc', [[0, 0, 0], [0.1, 0.3, 0.05], [-0.1, 0.55, 0.1], [0.15, 0.75, -0.05], [0.05, 1.05, 0.2]], 0.025, 24, 5, 0.6), tm(0x4a2a1a)); P(w, Q.cyl(0.035, 0.03, 0.25, 6), tm(0x2a1a12), 0, -0.05, 0);
    P(wl, Q.cyl(0.025, 0.025, 1.0, 6), wood, 0, 0.3, 0); P(wl, hornGeo(0.035, 0.3, 0.8), steel, 0, 0.78, 0, 0, 0, 0);
  }
  if (twin) for (const [m, s] of [[w, 1], [wl, -1]]) { P(m, tubeGeo('duelblade' + s, [[0, 0.05, 0], [0.04 * s, 0.45, 0], [0.16 * s, 0.85, 0], [0.32 * s, 1.1, 0]], 0.045, 14, 4, 0.85), steel); P(m, Q.rbox(0.18, 0.04, 0.05, 0.015), accM, 0, 0.04, 0); N(P(m, tubeGeo('duelglow' + s, [[0.02 * s, 0.1, 0.03], [0.06 * s, 0.5, 0.03], [0.17 * s, 0.86, 0.03]], 0.012, 10, 3, 0.5), glowM)); }
  if (lanista) { // chain coiled around the off arm (Chain Pull), hook at the end
    for (let i = 0; i < 7; i++) N(P(parts.armL, Q.tor(0.06, 0.018, 4, 8), steelD, Math.sin(i) * 0.05, -0.2 - i * 0.07, 0.11, i % 2 ? PI / 2 : 0, 0, 0));
    P(wl, hornGeo(0.04, 0.22, 0.9), steel, 0, 0.05, 0);
    sparks(body, 12, [1.2, 2.2, 1.2, 0, 1.2, 0], g, 0.1 * ctx.S, 131, 0.4);
  }
  if (gear === 'net' || gear === 'trident') sparks(body, 6, [0.8, 1.5, 0.8, 0, 1.0, 0], 0x7ae8ff, 0.08 * ctx.S, 133, 0.5); // dripping seawater glints
  return lanista ? 2.6 : 2.5;
};
BUILD.colossus = (ctx) => { // the Siege Colossus: a bronze-and-stone war engine on stumpy legs, twin shoulder cannons, furnace heart
  const { body, parts, def } = ctx, g = def.glow ?? 0xffa040;
  const stone = tm(0xffffff, { map: stoneTex(def.color, 23), flat: true }), bronze = tm(0xffffff, { map: plateTexM(0xb08a4a, 0x6a4a24, 'col') }), bronzeD = tm(0x5a4228), iron = tm(0x3a3c42), glowM = gl(g, 1.3), core = tm(0x111111, { emissive: g, ei: 1.2, pulse: [0.35, 2.4] }), teal = tm(def.accent ?? 0x2a9a8a);
  // hull: barrel chest of riveted bronze over a stone base
  P(body, rockGeo(0.62, 71, 1, 1.4, 0.6, 1.1), stone, 0, 1.05, 0);
  P(body, Q.cyl(0.85, 0.7, 1.1, 12), bronze, 0, 1.85, 0);
  P(body, Q.sph(0.85, 14, 8, 0, PI * 2, 0, PI / 2), bronze, 0, 2.38, 0, 0, 0, 0, 1, 0.55, 1);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * PI * 2; N(P(body, Q.sph(0.045, 6, 4), iron, Math.cos(a) * 0.86, 2.3, Math.sin(a) * 0.86)); N(P(body, Q.sph(0.045, 6, 4), iron, Math.cos(a) * 0.72, 1.35, Math.sin(a) * 0.72)); }
  P(body, Q.tor(0.36, 0.07, 6, 16), bronzeD, 0, 1.9, 0.72); P(body, Q.cyl(0.3, 0.3, 0.12, 14), core, 0, 1.9, 0.74, PI / 2, 0, 0);
  for (let i = 0; i < 4; i++) N(P(body, Q.box(0.04, 0.42, 0.04), iron, -0.18 + i * 0.12, 1.9, 0.82)); // furnace grille
  P(body, Q.rbox(1.6, 0.18, 0.4, 0.05), teal, 0, 1.45, 0.3, 0, 0, 0); // seaweed-green sash plate (sunken patina)
  // head: low sensor dome with a visor slit
  const H = parts.head = pv(body, 0, 2.6, 0.2);
  P(H, Q.sph(0.38, 14, 10, 0, PI * 2, 0, PI / 2), bronze, 0, 0, 0); P(H, Q.cyl(0.4, 0.42, 0.14, 14), bronzeD, 0, 0, 0);
  N(P(H, Q.rbox(0.5, 0.06, 0.05, 0.02), glowM, 0, 0.12, 0.34)); P(H, Q.cone(0.06, 0.4, 6), iron, 0, 0.5, 0);
  // shoulder cannons (the rotating cannon arcs fire from these)
  for (const s of [-1, 1]) {
    const C0 = pv(body, s * 1.05, 2.55, 0, s < 0 ? 'cannonL' : 'cannonR');
    P(C0, Q.sph(0.35, 12, 10), bronzeD); P(C0, Q.cyl(0.24, 0.3, 1.5, 12), iron, 0, 0.1, 0.6, PI / 2, 0, 0); P(C0, Q.tor(0.26, 0.06, 6, 14), bronze, 0, 0.1, 1.35);
    N(P(C0, Q.cyl(0.18, 0.18, 0.05, 12), glowM, 0, 0.1, 1.38, PI / 2, 0, 0));
    for (let i = 0; i < 3; i++) P(C0, Q.tor(0.27, 0.035, 4, 12), bronze, 0, 0.1, 0.2 + i * 0.35);
  }
  // arms: piston arms ending in ram-fists
  for (const [arm, s] of armsRig(ctx, 1.0, 2.05)) {
    P(arm, Q.sph(0.32, 12, 10), bronzeD, 0, 0, 0); seg(arm, [0, 0, 0], [s * 0.05, -0.8, 0.05], 0.2, 0.17, iron, 10);
    seg(arm, [s * 0.05, -0.8, 0.05], [0, -1.35, 0.1], 0.13, 0.13, bronze, 8); P(arm, Q.cyl(0.08, 0.08, 0.7, 8), tm(0xc8ccd0), s * 0.18, -0.95, 0.05);
    P(arm, Q.rbox(0.55, 0.55, 0.55, 0.12), stone, 0, -1.6, 0.1); for (let i = 0; i < 4; i++) N(P(arm, Q.cone(0.06, 0.18, 4), iron, (i % 2 ? 0.16 : -0.16), -1.6 + (i > 1 ? 0.16 : -0.16), 0.4, PI / 2, 0, 0));
  }
  // legs: stumpy pillars with clawed bronze feet
  for (const [l, s] of legsRig(ctx, 0.5, 0.82)) { P(l, Q.cyl(0.32, 0.38, 0.7, 10), stone, 0, -0.3, 0); P(l, Q.rbox(0.7, 0.24, 0.9, 0.08), bronzeD, 0, -0.72, 0.12); for (let i = 0; i < 3; i++) N(P(l, Q.cone(0.06, 0.2, 4), iron, (i - 1) * 0.2, -0.72, 0.6, PI / 2, 0, 0)); }
  // barnacles + dripping weed: it was dragged up from the flooded undercroft
  for (let i = 0; i < 9; i++) { const a = i * 2.1; N(P(body, Q.cone(0.06, 0.1, 5), tm(0xd8d0c0), Math.cos(a) * 0.82, 1.5 + (i % 3) * 0.3, Math.sin(a) * 0.82)); }
  for (let i = 0; i < 5; i++) N(P(body, Q.box(0.04, 0.4 + (i % 2) * 0.2, 0.02), teal, -0.6 + i * 0.3, 1.1, 0.75));
  sparks(body, 14, [1.6, 1.4, 1.2, 0, 2.2, 0], g, 0.14 * ctx.S, 141, 0.4);
  return 3.2;
};
// =====================================================================
// Lv60 dungeon bosses: Admiral Corvane (Drowned Bastion), Astrarch Veylith (Sunken Observatory),
// Emberking Malzor (Throne of Ash). Same rig contract as the biped bosses (legL/legR/armL/armR/head pivots).
// =====================================================================
// ---------- Admiral Corvane, the Tidebound: drowned sea admiral, anchor in one hand, ghost-lantern in the other ----------
BUILD.corvane = (ctx) => {
  const { body, parts, def } = ctx, S = ctx.S, g = def.glow ?? 0x6affe0, PI = Math.PI;
  const coat = tm(0xffffff, { map: plateTexM(0x173a48, 0xc8a24a, 'cv') }), coatS = tm(0x173a48, { side: DS }), coatD = tm(0x0e2630), cuff = tm(0x2a5a5a), gold = tm(0xc8a24a), goldD = tm(0x7a5a24), sash = tm(0x6a2226);
  const skin = tm(0x7a9a8a), skinD = tm(0x40584e), boot = tm(0xffffff, { map: leatherTexM(0x2a1e18) }), iron = tm(0x3a4446), ironL = tm(0x6a7a7a), sock = tm(0x05100e);
  const barn = tm(0xd8d4c4, { flat: true }), kelp = tm(0x2e6a3a, { side: DS }), kelpL = tm(0x5a9a4a), coral = tm(0xe07a6a), glowM = gl(g), core = tm(0x0a1a1a, { emissive: g, ei: 1.2, pulse: [0.35, 1.8] });
  const barnacles = (par, x, y, z, n, spread, seed) => { const r = R(seed); for (let i = 0; i < n; i++) N(P(par, Q.cone(0.035 + r() * 0.025, 0.05, 6), barn, x + (r() - 0.5) * spread, y + (r() - 0.5) * spread, z + (r() - 0.5) * spread * 0.4, (r() - 0.5) * 1.2, 0, (r() - 0.5) * 1.2)); };
  // legs: sea boots with wide turned cuffs over salt-stained breeches
  for (const [l, s] of legsRig(ctx, 0.24, 1.0)) {
    P(l, L([[0.15, -0.45], [0.18, -0.2], [0.17, 0.02]], 12), coatD);
    P(l, L([[0.14, -0.94], [0.16, -0.7], [0.19, -0.5], [0.2, -0.42]], 12), boot);
    P(l, Q.cyl(0.24, 0.2, 0.16, 12), boot, 0, -0.4, 0);
    P(l, Q.rbox(0.24, 0.12, 0.38, 0.05), boot, 0, -0.95, 0.08);
    barnacles(l, s * 0.05, -0.72, 0.15, 4, 0.18, 3 + s);
  }
  // greatcoat: open-fronted skirt with a tattered hem, kelp trailing from it
  N(P(body, gk('cvcoat', () => { const gg = new THREE.LatheGeometry([[0.66, 0.16], [0.56, 0.5], [0.45, 0.85], [0.4, 1.08]].map(([r, y]) => new THREE.Vector2(r, y)), 22, 0.4, PI * 2 - 0.8); const p = gg.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.2) { const a = Math.atan2(p.getX(i), p.getZ(i)); p.setY(i, 0.16 + Math.max(0, Math.sin(a * 8)) * 0.14 + Math.max(0, Math.sin(a * 3 + 2)) * 0.08); } gg.computeVertexNormals(); return gg; }), coatS));
  for (let i = 0; i < 7; i++) { const a = 0.7 + i * 0.75; N(P(body, clothGeo(0.1, 0.5 + (i % 3) * 0.2, 0.3, 0.02, 30 + i), kelp, Math.sin(a) * 0.6, 0.3, Math.cos(a) * 0.6, 0.1, a, 0)); }
  P(body, L([[0.36, 0.95], [0.42, 1.2], [0.5, 1.48], [0.53, 1.68], [0.42, 1.86], [0.16, 1.95]], 18), coat);
  for (const s of [-1, 1]) { P(body, Q.box(0.2, 0.62, 0.05), cuff, s * 0.17, 1.55, 0.46, -0.12, 0, s * 0.35); for (let i = 0; i < 4; i++) N(P(body, Q.sph(0.035, 8, 6), gold, s * 0.15, 1.18 + i * 0.13, 0.46 - i * 0.012)); }
  P(body, Q.tor(0.47, 0.045, 5, 22), sash, 0, 1.38, 0.02, PI / 2 + 0.05, 0.45, 0, 1, 0.8, 1);
  P(body, Q.tor(0.41, 0.05, 6, 20), boot, 0, 1.03, 0, PI / 2, 0, 0);
  P(body, Q.rbox(0.2, 0.16, 0.06, 0.02), gold, 0, 1.03, 0.42); N(P(body, Q.tor(0.045, 0.012, 4, 10, PI), glowM, 0, 1.0, 0.455, 0, 0, PI)); N(P(body, Q.box(0.012, 0.09, 0.01), glowM, 0, 1.05, 0.455));
  barnacles(body, 0.3, 1.5, 0.38, 7, 0.22, 7); barnacles(body, -0.25, 1.2, 0.4, 5, 0.2, 8);
  P(body, Q.cyl(0.2, 0.24, 0.14, 12), cuff, 0, 1.94, 0); // high collar
  N(P(body, clothGeo(1.0, 1.5, 0.28, 0.16, 21), coatS, 0, 1.75, -0.38, 0.12, 0, 0)); // coat tails
  // arms: gold-fringed epaulettes, barnacle-crusted sleeves, big turned cuffs
  for (const [arm, s] of armsRig(ctx, 0.6, 1.74)) {
    P(arm, Q.sph(0.22, 14, 10), coat, s * 0.02, 0.02, 0, 0, 0, 0, 1.05, 0.9, 1);
    P(arm, Q.cyl(0.25, 0.27, 0.06, 16), gold, s * 0.04, 0.2, 0, 0, 0, -s * 0.25);
    for (let i = 0; i < 9; i++) { const a = (i / 9) * PI * 2; N(P(arm, Q.cyl(0.018, 0.018, 0.16, 4), goldD, s * 0.04 + Math.cos(a) * 0.25, 0.1, Math.sin(a) * 0.25)); }
    P(arm, Q.cap(0.12, 0.3, 10), coat, 0, -0.3, 0);
    P(arm, Q.cap(0.11, 0.26, 10), coat, 0, -0.64, 0.02);
    P(arm, Q.cyl(0.17, 0.14, 0.2, 12), cuff, 0, -0.78, 0.02); P(arm, Q.tor(0.16, 0.02, 4, 14), gold, 0, -0.7, 0.02, PI / 2, 0, 0);
    P(arm, Q.sph(0.1, 10, 8), skin, 0, -0.95, 0.03, 0, 0, 0, 1, 1.1, 0.9);
    if (s > 0) barnacles(arm, 0.08, 0.15, 0.12, 8, 0.25, 11); else for (let i = 0; i < 3; i++) P(arm, hornGeo(0.03, 0.22, 0.3, 0.2), coral, -0.12 + i * 0.06, 0.24, -0.05, -0.2, 0, 0.3 - i * 0.3);
  }
  // the anchor (right): ring, stock, shank with teal runes, curved arms and flukes
  const w = weaponMount(parts.armR, -0.95);
  P(w, Q.tor(0.13, 0.035, 6, 14), iron, 0, -0.06, 0, 0, PI / 2, 0);
  P(w, Q.rbox(0.95, 0.09, 0.09, 0.03), ironL, 0, 0.3, 0); for (const s of [-1, 1]) P(w, Q.sph(0.07, 8, 6), iron, s * 0.48, 0.3, 0);
  P(w, Q.cyl(0.07, 0.085, 1.8, 8), iron, 0, 1.15, 0);
  for (let i = 0; i < 4; i++) N(P(w, Q.box(0.03, 0.12, 0.015), glowM, 0, 0.6 + i * 0.3, 0.085));
  P(w, Q.tor(0.58, 0.08, 6, 18, PI), iron, 0, 1.45, 0);
  for (const s of [-1, 1]) P(w, Q.cone(0.17, 0.4, 4), ironL, s * 0.6, 1.36, 0, 0, 0, PI - s * 0.45, 1, 1, 0.35);
  P(w, Q.sph(0.1, 8, 6), iron, 0, 2.04, 0);
  for (let i = 0; i < 5; i++) P(w, Q.tor(0.05, 0.015, 4, 8), ironL, 0.04 * (i % 2), -0.18 - i * 0.07, 0.02, 0, (i % 2) * PI / 2, 0);
  N(P(w, clothGeo(0.12, 0.7, 0.3, 0.02, 41), kelp, 0.08, 1.9, 0.05));
  // ghost-lantern on a chain (left)
  const lan = grp(parts.armL, 0, -1.02, 0.08);
  for (let i = 0; i < 3; i++) P(lan, Q.tor(0.04, 0.013, 4, 8), ironL, 0, -i * 0.07, 0, 0, (i % 2) * PI / 2, 0);
  P(lan, Q.cone(0.17, 0.14, 6), iron, 0, -0.27, 0); P(lan, Q.cyl(0.13, 0.15, 0.05, 6), iron, 0, -0.62, 0);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2; P(lan, Q.cyl(0.012, 0.012, 0.3, 4), iron, Math.cos(a) * 0.14, -0.46, Math.sin(a) * 0.14); }
  P(lan, Q.sph(0.09, 10, 8), core, 0, -0.45, 0);
  N(P(lan, Q.sph(0.2, 10, 8), tm(g, { opacity: 0.22, add: true }), 0, -0.45, 0));
  sparks(lan, 10, [0.5, 0.6, 0.5, 0, -0.75, 0], g, 0.13 * S, 51, 1.2);
  // head: drowned face, kelp beard, bicorne storm-hat crusted with coral
  const H = parts.head = pv(body, 0, 2.1, 0.04);
  P(H, Q.sph(0.23, 16, 12), skin, 0, 0.02, 0, 0, 0, 0, 0.92, 1.02, 1);
  P(H, Q.rbox(0.24, 0.12, 0.17, 0.05), skinD, 0, -0.12, 0.07);
  for (const s of [-1, 1]) { N(P(H, Q.sph(0.06, 10, 8), sock, s * 0.085, 0.03, 0.17, 0, 0, 0, 1, 0.8, 0.6)); N(P(H, Q.sph(0.038, 8, 6), glowM, s * 0.085, 0.03, 0.2)); }
  for (let i = 0; i < 7; i++) { const x = (i - 3) * 0.045; P(H, Q.cone(0.03, 0.24 + (i % 3) * 0.08, 5), kelpL, x, -0.28 - (i % 3) * 0.03, 0.13 - Math.abs(x) * 0.3, PI - 0.15, 0, x * 0.8); }
  barnacles(H, 0.14, -0.02, 0.12, 4, 0.1, 13);
  P(H, Q.cyl(0.24, 0.27, 0.12, 16), coatD, 0, 0.2, -0.01);
  P(H, tubeGeo('cvhatL', [[0, 0.3, 0], [-0.32, 0.31, 0], [-0.56, 0.42, 0], [-0.68, 0.58, 0]], 0.2, 12, 10, 0.8), coatD, 0, 0, 0, 0, 0, 0, 1, 1, 0.55);
  P(H, tubeGeo('cvhatR', [[0, 0.3, 0], [0.32, 0.31, 0], [0.56, 0.42, 0], [0.68, 0.58, 0]], 0.2, 12, 10, 0.8), coatD, 0, 0, 0, 0, 0, 0, 1, 1, 0.55);
  P(H, Q.tor(0.2, 0.025, 4, 16, PI), gold, 0, 0.36, 0.08, 0, 0, 0, 1.6, 0.6, 1);
  N(P(H, Q.ico(0.06, 0), glowM, 0, 0.38, 0.11));
  for (let i = 0; i < 5; i++) P(H, hornGeo(0.025, 0.18 + (i % 2) * 0.1, 0.4, 0.2), coral, -0.3 + i * 0.15, 0.44 + Math.abs(i - 2) * 0.04, -0.03, -0.3, 0, (i - 2) * 0.3);
  sparks(body, 22, [1.6, 2.4, 1.4, 0, 0.3, 0], g, 0.14 * S, 52, 0.25); // drifting drowned-light
  sparks(body, 16, [2.4, 0.4, 2.4, 0, 0.0, 0], 0x9af8ff, 0.18 * S, 53, -0.2);
  return 3.0;
};

// ---------- Astrarch Veylith: floating star-reader, orbiting astrolabe, crystal staff ----------
const starClothTex = (base) => rep(paint(`mstarcloth${base}`, 128, 128, (x, w, h) => {
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(darken(base, 0.7))); g.addColorStop(1, css(lighten(base, 0.12))); x.fillStyle = g; x.fillRect(0, 0, w, h); const r = R(73);
  for (let i = 0; i < 70; i++) { const s = r() < 0.15 ? 2.2 : 1; x.fillStyle = r() < 0.3 ? '#fff0c0' : '#c8d8ff'; x.globalAlpha = 0.5 + r() * 0.5; x.fillRect(r() * w, r() * h, s, s); }
  x.globalAlpha = 0.45; x.strokeStyle = '#c8d8ff'; x.lineWidth = 0.8; x.beginPath(); for (let i = 0; i < 5; i++) { const px = r() * w, py = r() * h; x.moveTo(px, py); x.lineTo(px + (r() - 0.5) * 40, py + (r() - 0.5) * 40); } x.stroke(); x.globalAlpha = 1;
}));
BUILD.veylith = (ctx) => {
  const { body, parts, def } = ctx, S = ctx.S, g = def.glow ?? 0xb8c8ff, ac = def.accent ?? 0xfff0b0, PI = Math.PI;
  const robe = tm(0xffffff, { map: starClothTex(0x2a2e6a), side: DS }), robeD = tm(0x14163a), mantle = tm(0xffffff, { map: starClothTex(0x3a3e8a), side: DS });
  const gold = tm(0xe0c070), goldD = tm(0x8a6a2a), porc = tm(0xece6f2), sock = tm(0x0a0c1e), glowM = gl(g), star = gl(ac, 1.3);
  const core = tm(0x1a2040, { emissive: g, ei: 1.2, pulse: [0.4, 1.4] }), crystal = tm(0x9ab0ff, { emissive: g, ei: 0.9, flat: true });
  // hidden legs (keep the biped contract) and a trailing star-robe that never touches the floor
  for (const [l] of legsRig(ctx, 0.16, 0.95)) { P(l, Q.cap(0.09, 0.5, 8), robeD, 0, -0.35, 0); P(l, Q.cone(0.08, 0.3, 6), gold, 0, -0.72, 0.04, PI, 0, 0); }
  N(P(body, robeGeo('veyl', 0.7, 2.0, 0.3), robe));
  for (const y of [0.62, 1.15]) P(body, Q.tor(y < 1 ? 0.6 : 0.47, 0.03, 5, 24), gold, 0, y, 0, PI / 2, 0, 0);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * PI * 2; N(P(body, Q.box(0.04, 0.09, 0.02), star, Math.sin(a) * 0.61, 0.62, Math.cos(a) * 0.61, 0, a, 0)); }
  P(body, L([[0.3, 1.3], [0.36, 1.5], [0.38, 1.7], [0.3, 1.88], [0.12, 1.98]], 16), robeD);
  N(P(body, clothGeo(1.2, 1.6, 0.2, 0.25, 61), mantle, 0, 1.92, -0.2, 0.18, 0, 0));
  // high crescent collar behind the head
  P(body, Q.tor(0.5, 0.05, 6, 24, PI * 1.2), gold, 0, 2.15, -0.22, -0.25, 0, -0.1 * PI);
  for (let i = 0; i < 7; i++) { const a = PI * (0.0 + i * 0.2) - 0.1 * PI; N(P(body, Q.sph(0.035, 6, 4), star, Math.cos(a) * 0.5, 2.15 + Math.sin(a) * 0.5 * Math.cos(0.25), -0.22 - Math.sin(a) * 0.5 * Math.sin(0.25))); }
  P(body, Q.sph(0.12, 12, 10), core, 0, 1.6, 0.36); P(body, Q.tor(0.16, 0.025, 5, 18), gold, 0, 1.6, 0.35);
  // orbiting astrolabe: two tilted rings with planets, spinning in opposite senses
  for (const [sp, tilt, r, n] of [[0.5, 0.5, 1.15, 3], [-0.32, -0.75, 1.4, 2]]) {
    const ring = pv(body, 0, 1.45, 0); ring.userData.spin = sp; const tg = grp(ring, 0, 0, 0, tilt, 0, tilt * 0.4);
    P(tg, Q.tor(r, 0.03, 5, 40), gold, 0, 0, 0, PI / 2, 0, 0);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2; N(P(tg, Q.box(0.06, 0.02, 0.02), goldD, Math.cos(a) * r, 0, Math.sin(a) * r, 0, -a, 0)); }
    for (let i = 0; i < n; i++) { const a = (i / n) * PI * 2 + tilt; P(tg, Q.sph(0.09 + i * 0.02, 10, 8), i % 2 ? crystal : core, Math.cos(a) * r, 0, Math.sin(a) * r); }
  }
  // arms in wide star-sleeves
  for (const [arm, s] of armsRig(ctx, 0.46, 1.78)) {
    P(arm, Q.sph(0.17, 12, 10), robeD, 0, 0, 0);
    P(arm, Q.cap(0.09, 0.4, 8), robeD, 0, -0.3, 0);
    N(P(arm, gk('veysleeve', () => { const gg = new THREE.LatheGeometry([[0.1, 0], [0.2, -0.3], [0.3, -0.55]].map(([r, y]) => new THREE.Vector2(r, y)), 14); gg.computeVertexNormals(); return gg; }), mantle, 0, -0.42, 0));
    P(arm, Q.tor(0.29, 0.02, 4, 16), gold, 0, -0.96, 0, PI / 2, 0, 0);
    P(arm, Q.sph(0.075, 10, 8), porc, 0, -0.9, 0.04);
  }
  // staff of the meridian (right): long gold shaft, crescent head cradling a star-crystal
  const w = weaponMount(parts.armR, -0.9, PI / 2.6);
  P(w, Q.cyl(0.035, 0.04, 2.8, 8), gold, 0, 0.6, 0);
  P(w, Q.sph(0.06, 8, 6), goldD, 0, -0.8, 0);
  P(w, Q.tor(0.26, 0.035, 5, 18, PI * 1.5), gold, 0, 2.15, 0, 0, 0, -PI * 0.25);
  P(w, Q.ico(0.16, 0), crystal, 0, 2.15, 0, 0, 0, 0, 0.8, 1.5, 0.8);
  N(P(w, Q.ico(0.3, 0), tm(g, { opacity: 0.22, add: true }), 0, 2.15, 0));
  sparks(w, 12, [0.7, 0.7, 0.7, 0, 1.8, 0], ac, 0.13 * S, 61, 1.5);
  // left palm: a small star held aloft
  const orb = grp(parts.armL, 0, -1.12, 0.1); P(orb, Q.ico(0.1, 1), core); N(P(orb, Q.ico(0.18, 0), tm(ac, { opacity: 0.25, add: true })));
  sparks(orb, 8, [0.4, 0.4, 0.4, 0, -0.2, 0], ac, 0.12 * S, 62, 2);
  // head: porcelain mask with a single star-slit, veil, crown of rays
  const H = parts.head = pv(body, 0, 2.17, 0.03);
  P(H, Q.sph(0.21, 16, 12), porc, 0, 0.02, 0, 0, 0, 0, 0.9, 1.08, 0.95);
  N(P(H, Q.box(0.035, 0.2, 0.02), star, 0, 0.04, 0.2)); N(P(H, Q.sph(0.03, 6, 4), glowM, 0, 0.16, 0.19));
  for (const s of [-1, 1]) N(P(H, Q.box(0.1, 0.012, 0.01), sock, s * 0.09, 0.0, 0.18, 0, s * 0.35, s * 0.15));
  P(H, Q.sph(0.25, 16, 10, 0, PI * 2, 0, PI * 0.55), robeD, 0, 0.04, -0.03, -0.2, 0, 0);
  N(P(H, clothGeo(0.5, 0.9, 0.2, 0.15, 63), mantle, 0, 0.12, -0.18, 0.1, 0, 0));
  for (let i = 0; i < 7; i++) { const a = (i - 3) * 0.32, len = 0.5 - Math.abs(i - 3) * 0.07; const sp = grp(H, Math.sin(a) * 0.2, 0.2, -0.02 + Math.cos(a) * 0.05, -0.15, 0, -a); P(sp, Q.cone(0.025, len, 4), gold, 0, len / 2, 0); N(P(sp, Q.ico(0.035, 0), star, 0, len + 0.02, 0)); }
  sparks(body, 34, [2.8, 3.2, 2.8, 0, 0.2, 0], ac, 0.15 * S, 64, 0.35); // star motes
  sparks(body, 20, [1.4, 1.0, 1.4, 0, 1.2, 0], g, 0.12 * S, 65, -0.6);
  return 3.15;
};

// ---------- Emberking Malzor: hulking ember-crowned king in cracked magma plate, sun-thief's greatblade ----------
BUILD.malzor = (ctx) => {
  const { body, parts, def } = ctx, S = ctx.S, g = def.glow ?? 0xff6a1a, PI = Math.PI;
  const plate = tm(0xffffff, { map: plateTexM(0x2a1a18, 0xc88a3a, 'mz') }), plateD = tm(0x1a100e), bronze = tm(0xc88a3a), bronzeD = tm(0x6a4220);
  const magma = tm(0xffffff, { map: stoneTex(0x2a1c18, 13), emap: crackTex(13), emissive: g, ei: 1.2, flat: true }), obs = tm(0x161012, { flat: true });
  const cape = tm(0x5a1214, { side: DS }), capeIn = tm(0x2a0a0a, { side: DS }), glowM = gl(g), gold = gl(0xffc04a, 1.2), sun = tm(0x442200, { emissive: 0xffb02a, ei: 1.25, pulse: [0.4, 1.6] });
  const flame = tm(0xff7a1a, { opacity: 0.8, add: true }), flameHot = tm(0xffd070, { opacity: 0.85, add: true });
  // legs: greaves over magma, spurred sabatons
  for (const [l, s] of legsRig(ctx, 0.34, 1.05)) {
    P(l, rockGeo(0.24, 80 + s, 1, 1, 1.5, 1), magma, 0, -0.25, 0);
    P(l, Q.sph(0.17, 10, 8), bronze, 0, -0.52, 0.06); N(P(l, Q.cone(0.06, 0.2, 5), glowM, 0, -0.52, 0.22, PI / 2, 0, 0));
    P(l, L([[0.18, -0.98], [0.21, -0.72], [0.19, -0.56]], 12), plate);
    P(l, Q.rbox(0.3, 0.15, 0.46, 0.05), plateD, 0, -1.0, 0.09); P(l, hornGeo(0.05, 0.2, -0.4), bronze, 0, -0.98, 0.33, PI / 2, 0, 0);
  }
  // fauld and the long burnt royal cape
  for (let i = 0; i < 9; i++) { const a = (i / 9) * PI * 2 + 0.2; if (Math.cos(a) < -0.6) continue; P(body, Q.rbox(0.32, 0.5, 0.07, 0.03), i % 2 ? plate : plateD, Math.sin(a) * 0.58, 0.88, Math.cos(a) * 0.58, 0.25, a, 0); }
  P(body, Q.cyl(0.5, 0.56, 0.4, 16), magma, 0, 0.98, 0);
  N(P(body, clothGeo(1.6, 2.3, 0.22, 0.3, 81), cape, 0, 2.35, -0.48, 0.14, 0, 0)); N(P(body, clothGeo(1.5, 2.2, 0.22, 0.28, 81), capeIn, 0, 2.33, -0.44, 0.14, 0, 0));
  sparks(body, 14, [1.6, 0.6, 0.4, 0, 0.0, -0.75], g, 0.16 * S, 82, 0.2); // embers smouldering at the hem
  // massive breastplate split by magma, the stolen sun burning in the chest
  P(body, L([[0.5, 1.12], [0.64, 1.4], [0.76, 1.8], [0.74, 2.1], [0.56, 2.38], [0.24, 2.48]], 20), plate);
  P(body, rockGeo(0.5, 84, 1, 1.25, 0.9, 0.7), magma, 0, 1.75, 0.34);
  P(body, Q.cyl(0.25, 0.25, 0.08, 18), sun, 0, 1.85, 0.7, PI / 2 - 0.1, 0, 0);
  P(body, Q.tor(0.27, 0.05, 6, 20), bronze, 0, 1.85, 0.72, -0.1, 0, 0);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * PI * 2, len = i % 2 ? 0.16 : 0.28; N(P(body, Q.cone(0.035, len, 4), gold, Math.cos(a) * (0.33 + len / 2), 1.85 + Math.sin(a) * (0.33 + len / 2), 0.7, -0.1, 0, a - PI / 2)); }
  for (const y of [1.25, 2.2]) P(body, Q.tor(y < 2 ? 0.58 : 0.66, 0.045, 6, 22), bronze, 0, y, 0, PI / 2, 0, 0);
  P(body, Q.tor(0.32, 0.07, 6, 18), plateD, 0, 2.45, 0, PI / 2, 0, 0); // gorget
  // pauldrons: stacked obsidian plates with flame vents
  for (const [arm, s] of armsRig(ctx, 0.92, 2.22)) {
    for (let i = 0; i < 3; i++) P(arm, Q.sph(0.42 - i * 0.06, 16, 8, 0, PI * 2, 0, PI / 2), i % 2 ? plateD : plate, s * (0.04 + i * 0.05), 0.12 - i * 0.13, 0, 0, 0, -s * (0.25 + i * 0.15), 1.1, 0.85, 1.05);
    P(arm, Q.tor(0.4, 0.035, 5, 18, PI), bronze, s * 0.05, 0.16, 0, 0, PI / 2, -s * 0.25);
    for (let i = 0; i < 3; i++) { P(arm, hornGeo(0.07, 0.45 - i * 0.08, 0.5), obs, s * (0.12 + i * 0.12), 0.42 - i * 0.06, -0.1 + i * 0.08, -0.3, 0, -s * (0.35 + i * 0.25)); N(P(arm, Q.cone(0.06, 0.32, 5), flame, s * (0.12 + i * 0.12), 0.62 - i * 0.06, -0.06 + i * 0.08, 0, 0, -s * 0.2)); }
    P(arm, rockGeo(0.17, 86 + s, 1, 1, 1.6, 1), magma, 0, -0.38, 0);
    P(arm, Q.sph(0.15, 10, 8), bronze, 0, -0.66, 0);
    P(arm, L([[0.15, -1.06], [0.19, -0.86], [0.16, -0.72]], 12), plate);
    P(arm, Q.rbox(0.24, 0.22, 0.22, 0.06), plateD, 0, -1.14, 0.02);
    for (let i = 0; i < 3; i++) P(arm, hornGeo(0.03, 0.14, 0.3), obs, (i - 1) * 0.07, -1.22, 0.12, 2.6, 0, 0);
  }
  // the Sun-thief's greatblade (right): blackened blade with a molten core, sun-ray guard
  const w = grp(parts.armR, 0, -1.12, 0.04, PI / 2 + 0.4, 0, -0.3); // blade carried low and forward, point toward the ground
  P(w, Q.cyl(0.05, 0.05, 0.6, 8), bronzeD, 0, 0.02, 0); P(w, Q.sph(0.09, 10, 8), sun, 0, -0.3, 0);
  P(w, Q.rbox(0.8, 0.12, 0.16, 0.04), bronze, 0, 0.34, 0);
  for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.35; P(w, Q.cone(0.05, 0.36, 4), bronze, Math.sin(a) * 0.36, 0.4 + Math.cos(a) * 0.12, 0, 0, 0, -a); }
  P(w, Q.rbox(0.38, 2.3, 0.08, 0.025), plateD, 0, 1.6, 0);
  N(P(w, Q.box(0.1, 2.1, 0.09), tm(0x331100, { emissive: 0xff8a2a, ei: 1.4, pulse: [0.3, 3] }), 0, 1.55, 0));
  P(w, Q.cone(0.19, 0.5, 4), plateD, 0, 3.0, 0, 0, PI / 4, 0, 1.4, 1, 0.3);
  for (let i = 0; i < 4; i++) N(P(w, Q.cone(0.07, 0.35, 5), i % 2 ? flame : flameHot, (i % 2 ? 0.2 : -0.2), 0.9 + i * 0.5, 0, 0, 0, i % 2 ? -0.3 : 0.3));
  sparks(w, 18, [0.6, 2.8, 0.3, 0, 0.5, 0], g, 0.16 * S, 87, 0.3);
  // left gauntlet cradles a fist of stolen fire
  const fist = grp(parts.armL, 0, -1.32, 0.12); P(fist, Q.ico(0.12, 1), sun); N(P(fist, Q.ico(0.22, 0), tm(0xffa040, { opacity: 0.25, add: true })));
  for (let i = 0; i < 3; i++) N(P(fist, Q.cone(0.05, 0.3, 5), flame, (i - 1) * 0.08, 0.15, 0, 0, 0, (i - 1) * 0.3));
  sparks(fist, 10, [0.4, 0.8, 0.4, 0, 0.1, 0], 0xffb04a, 0.14 * S, 88, 1.4);
  // head: faceless war-helm with a burning slit, crown of ember spikes and living flame
  const H = parts.head = pv(body, 0, 2.62, 0.06);
  P(H, Q.sph(0.27, 16, 12), plateD, 0, 0.06, 0, 0, 0, 0, 0.95, 1.12, 1.05);
  P(H, Q.rbox(0.36, 0.2, 0.22, 0.06), plate, 0, -0.06, 0.1);
  N(P(H, Q.box(0.28, 0.035, 0.05), gl(0xffe08a, 1.5), 0, 0.07, 0.27)); N(P(H, Q.box(0.035, 0.18, 0.05), glowM, 0, -0.04, 0.27));
  P(H, Q.tor(0.27, 0.05, 6, 20), bronze, 0, 0.28, 0, PI / 2, 0, 0);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * PI * 2, len = i === 0 ? 0.6 : 0.32 + (i % 2) * 0.16, sp = grp(H, Math.sin(a) * 0.26, 0.3, Math.cos(a) * 0.26, Math.cos(a) * 0.2, 0, -Math.sin(a) * 0.2);
    P(sp, Q.cone(0.05, len, 4), obs, 0, len / 2, 0); N(P(sp, Q.cone(0.03, len * 0.6, 4), gold, 0, len * 0.4, 0.02));
    N(P(sp, Q.cone(0.06, 0.28 + (i % 3) * 0.08, 5), i % 2 ? flame : flameHot, 0, len + 0.08, 0));
  }
  N(P(H, Q.cone(0.2, 0.55, 7), flame, 0, 0.52, 0)); N(P(H, Q.cone(0.12, 0.4, 6), flameHot, 0, 0.5, 0));
  sparks(H, 16, [0.7, 1.2, 0.7, 0, 0.4, 0], 0xffb04a, 0.16 * S, 89, 0.8);
  sparks(body, 36, [3.2, 3.8, 2.4, 0, 0.3, 0], g, 0.17 * S, 90, 0.15);
  return 3.4;
};

// ---------- dispatch / template / instancing ----------
function pick(def) {
  const n = (def.name || '').toLowerCase();
  switch (def.model) {
    case 'biped':
      if (def.boss) return hollowfrost;
      if (def.bones) return skeleton;
      if (def.hood) return bandit;
      if (def.helm) return frostKnight;
      if (def.ears) return gnoll;
      if (def.horns) return imp;
      return thrall;
    case 'golem': return def.boss ? vulkra : golem;
    case 'treant': return def.boss ? grimmoss : sapling;
    case 'spider': return spider;
    case 'yeti': return def.tusks ? troll : snowmaul;
    default: return BUILD[def.model] || BUILD[def.kind] || BUILD.blob;
  }
}
const STYLE = new Map([[hollowfrost, 'hollowfrost'], [skeleton, 'skeleton'], [bandit, 'bandit'], [frostKnight, 'knight'], [gnoll, 'gnoll'], [imp, 'imp'], [thrall, 'thrall'], [vulkra, 'vulkra'], [golem, 'golem'], [grimmoss, 'grimmoss'], [sapling, 'sapling'], [spider, 'spider'], [troll, 'troll'], [snowmaul, 'snowmaul']]);
const tplCache = new Map();
function build(def) {
  const root = new THREE.Group(), body = new THREE.Group(); body.userData.isBody = true; root.add(body);
  const parts = { legs: [] };
  const kd = MONSTER_KINDS[def.model] || MONSTER_KINDS[KIND_ALIAS[def.kind] || def.kind];
  if (kd) def = { ...kd, ...def, model: kd.model, color: def.color ?? kd.color, accent: def.accent ?? kd.accent, glow: def.glow ?? kd.glow, ranged: def.ranged ?? kd.ranged };
  const elite = !!def.elite && !def.boss, s0 = def.scale || 1, sc = elite && !kd?.elite ? Math.max(s0, Math.min(s0 * 1.15, 1.9)) : s0; // elite bonus never pushes past 1.9x
  const ctx = { def, body, parts, S: sc, elite };
  const fn = pick(def), h = fn(ctx);
  if (elite) eliteAura(ctx, h);
  const n = (def.name || '').toLowerCase();
  const style = def.model === 'flyer' ? (def.wings ? 'harpy' : /wisp/.test(n) ? 'wisp' : (/rime|wraith/.test(n) || def.ranged) ? 'wraith' : 'shade')
    : def.model === 'quad' ? (def.tusks ? 'boar' : 'wolf') : (KIND_STYLE[def.model] || STYLE.get(fn) || def.model);
  parts.legs.forEach((l, i) => { l.userData.pivot = true; l.userData.part = 'leg#' + i; });
  for (const k of ['head', 'armL', 'armR', 'legL', 'legR', 'wingL', 'wingR']) if (parts[k]) { parts[k].userData.pivot = true; parts[k].userData.part = k; }
  const inverses = skinBuild(body, def.outline !== false);
  body.scale.setScalar(sc);
  const flags = {}; if (parts.float) flags.float = true; if (parts.humanoid || parts.legL) flags.humanoid = true;
  return { root, kind: def.model, height: h * sc, flags, inverses, style, boss: !!def.boss, elite, ranged: !!def.ranged, S: sc, boost: ctx.boost || null };
}
const FX_FAR = 16, OUTLINE_FAR = 22, _lodV = new THREE.Vector3();
function instantiate(t) {
  const root = t.root.clone(true), parts = { legs: [], ...t.flags }, bones = [], spins = [], detail = [], fx = []; let body = null, main = null;
  root.traverse((o) => {
    const u = o.userData;
    if (u.isBody) body = o;
    if (u.boneIndex >= 0) { bones[u.boneIndex] = o; if (u.spin) spins.push([o, u.spin]); }
    if (u.part) { if (u.part.startsWith('leg#')) parts.legs[+u.part.slice(4)] = o; else parts[u.part] = o; }
    if (u.lodDetail) detail.push(o);
    if (o.isPoints) fx.push(o);
    if (u.main) main = o;
  });
  const skel = new THREE.Skeleton(bones, t.inverses);
  root.traverse((o) => { if (o.isSkinnedMesh) { o.bind(skel, o.bindMatrix); o.raycast = noRay; } });
  // own distance LOD (works with or without the game's applyLod): particles/glow shells beyond FX_FAR, ink outline beyond OUTLINE_FAR
  const near = detail.filter((o) => o.userData.fxNear), ol = detail.filter((o) => !o.userData.fxNear), far = t.boss ? 1.8 : 1;
  if (main) main.onBeforeRender = (r, sc, cam) => {
    const tt = performance.now() * 0.001; U.uTime.value = tt; for (const [b, sp] of spins) b.rotation.y = tt * sp;
    PU.uScale.value = r.domElement.height * 0.5;
    if (cam.isOrthographicCamera || !cam.parent && cam.position.lengthSq() === 0) return;
    root.getWorldPosition(_lodV); const d2 = cam.position.distanceToSquared(_lodV) / (far * far);
    const fx = d2 < FX_FAR * FX_FAR, on = d2 < OUTLINE_FAR * OUTLINE_FAR;
    if (near.length && near[0].visible !== fx) for (const o of near) o.visible = fx; // re-checked each frame so the game's applyLod can't leave them on
    if (ol.length && ol[0].visible !== on) for (const o of ol) o.visible = on;
  };
  root.userData = { parts, kind: t.kind, height: t.height, body, lod: { detail, fxFar: FX_FAR, outlineFar: OUTLINE_FAR }, boost: t.boost, bones: bones.filter((b) => b !== body), style: t.style, boss: t.boss, elite: t.elite, ranged: t.ranged, baseScale: t.S, fx };
  return root;
}
export function buildMonster(def) {
  const key = (def.name || '') + '|' + (def.model || def.kind) + '|' + (def.outline !== false) + '|' + (def.scale || 1) + '|' + (def.color ?? '') + '|' + (def.accent ?? '') + '|' + !!def.elite;
  let t = tplCache.get(key);
  if (!t) { t = build(def); tplCache.set(key, t); }
  return instantiate(t);
}

// ---------- ANIMATION: per-type personality ----------
// st = {t, moving, atk (0..1 swing progress), hit (0..1 flinch), dead, deadT}. Pure math on existing bones; no allocation.
const PI = Math.PI, sin = Math.sin, cos = Math.cos, abs = Math.abs, clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x), ease = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const BONE_KEYS = ['head', 'armL', 'armR', 'legL', 'legR', 'wingL', 'wingR', 'tail'];
const GOLEMS = { golem: 1, vulkra: 1 }, TREES = { sapling: 1, grimmoss: 1 }, HEAVY = { golem: 1, vulkra: 1, troll: 1, snowmaul: 1, grimmoss: 1, sapling: 1, orc_brute: 1, malzor: 1 };
const GHOSTS = { wisp: 1, wraith: 1, shade: 1, pixie: 1, thornpixie: 1, pixie_queen: 1 };
function resetPose(P, B, S, bones) {
  B.position.set(0, 0, 0); B.rotation.set(0, 0, 0); B.scale.setScalar(S);
  if (bones) for (let i = 0; i < bones.length; i++) { bones[i].rotation.set(0, 0, 0); bones[i].scale.setScalar(1); }
  else for (let i = 0; i < BONE_KEYS.length; i++) { const o = P[BONE_KEYS[i]]; if (o) { o.rotation.set(0, 0, 0); o.scale.setScalar(1); } }
  for (let i = 0; i < P.legs.length; i++) P.legs[i].rotation.set(0, 0, 0);
}
function deathPose(u, P, B, S, d) {
  const sty = u.style;
  if (GHOSTS[sty]) { const k = ease(d / 1.0); B.scale.setScalar(S * Math.max(0.001, 1 - k)); B.position.y = 0.4 + k * 1.2; B.rotation.y = k * 4; return; }
  if (sty === 'shroom' || sty === 'blob') { const k = ease(d / 0.5); B.scale.set(S * (1 + 0.35 * k), S * (1 - 0.75 * k), S * (1 + 0.35 * k)); if (P.head) P.head.rotation.z = k * 0.3; return; }
  if (sty === 'spider') { const k = ease(d / 0.7); B.rotation.z = k * PI; B.position.y = sin(k * PI) * 0.6 + k * 1.1; for (let i = 0; i < P.legs.length; i++) P.legs[i].rotation.x = (i ? -1 : 1) * 0.5 * k; if (P.head) P.head.rotation.x = 0.4 * k; return; }
  if (GOLEMS[sty]) { // crumble: knees buckle, slump forward, then sink into the ground
    const k = ease(d / 0.9), sink = clamp01((d - 0.9) / 1.4);
    B.rotation.x = 0.55 * k; B.scale.set(S * (1 + 0.1 * k), S * (1 - 0.3 * k - 0.25 * sink), S * (1 + 0.1 * k)); B.position.y = -0.4 * sink * S;
    if (P.armL) { P.armL.rotation.x = -0.9 * k; P.armR.rotation.x = -0.9 * k; P.armL.rotation.z = -0.4 * k; P.armR.rotation.z = 0.4 * k; }
    if (P.legL) { P.legL.rotation.x = -0.7 * k; P.legR.rotation.x = -0.5 * k; } if (P.head) P.head.rotation.x = 0.6 * k; return;
  }
  if (TREES[sty]) { const k = clamp01(d / 1.15); const f = k * k; B.rotation.x = f * PI * 0.48; B.rotation.z = sin(d * 18) * 0.03 * (1 - k); if (P.armL) { P.armL.rotation.x = -1.2 * f; P.armR.rotation.x = -1.0 * f; } return; }
  if (sty === 'harpy') { const k = ease(d / 0.6); B.position.y = 0.4 * (1 - k); B.rotation.z = k * PI / 2; if (P.wingL) { P.wingL.rotation.z = 0.9 * k; P.wingR.rotation.z = -0.9 * k; } return; }
  const k = ease(d / 0.8);
  if (P.legL) { // bipeds topple backwards, arms flung out
    B.rotation.x = -k * PI / 2 * 0.96; B.position.y = 0.05 * sin(k * PI);
    if (P.armL) { P.armL.rotation.z = -1.1 * k; P.armR.rotation.z = 1.1 * k; P.armL.rotation.x = -0.6 * k; P.armR.rotation.x = -0.6 * k; }
    P.legL.rotation.x = -0.35 * k; P.legR.rotation.x = 0.1 * k; if (P.head) P.head.rotation.x = -0.35 * k;
    return;
  }
  // quadrupeds, turtle, drake: roll onto the side, legs go limp
  B.rotation.z = k * PI / 2; B.position.y = 0.1 * sin(k * PI);
  for (let i = 0; i < P.legs.length; i++) P.legs[i].rotation.x = (i % 2 ? 0.35 : -0.35) * k;
  if (P.head) P.head.rotation.x = 0.5 * k; if (P.tail) P.tail.rotation.x = 0.4 * k;
  if (P.wingL) { P.wingL.rotation.z = -0.5 * k; P.wingR.rotation.z = 0.5 * k; }
}
export function animateMonster(root, st) {
  const u = root.userData, P = u.parts, B = u.body, S = u.baseScale || 1, sty = u.style, t = st.t;
  resetPose(P, B, S, u.bones);
  if (sty === 'vyrnax') return animVyrnax(u, P, B, S, st);
  if (sty === 'pylon') return animPylon(u, P, B, S, st, root);
  if (u.fx) for (let i = 0; i < u.fx.length; i++) u.fx[i].scale.setScalar(1);
  if (st.dead) { deathPose(u, P, B, S, st.deadT ?? 1); return; }
  const mv = !!st.moving, p = st.atk || 0, h = st.hit || 0, boss = u.boss;
  // attack phases: anticipation (wu rises 0->1 over A), strike (k1 fast 0->1), recovery (k2)
  const A = boss ? 0.5 : 0.32, wu = p > 0 ? (p < A ? ease(p / A) : 0) : 0, f = p > A ? (p - A) / (1 - A) : 0;
  const k1 = p > A ? ease(f / 0.28) : 0, k2 = p > A ? ease((f - 0.45) / 0.55) : 0, sk = k1 * (1 - k2), hold = p > A ? 1 - k1 : wu; // hold = amount still in wind-up pose
  const flare = u.ranged ? sk : 0;
  if (flare && u.fx) for (let i = 0; i < u.fx.length; i++) u.fx[i].scale.setScalar(1 + 1.6 * flare);
  const sw = mv ? sin(t * (HEAVY[sty] ? 6.5 : 10)) : 0;
  switch (sty) {
    // ---------------- field critters ----------------
    case 'shroom': {
      const hop = mv ? abs(sin(t * 7)) * 0.22 : Math.max(0, sin(t * 3.2)) * 0.12, land = mv ? 1 - abs(sin(t * 7)) : 1 - Math.max(0, sin(t * 3.2));
      B.position.y = hop; B.scale.set(S * (1 + 0.08 * land * land), S * (1 - 0.1 * land * land), S * (1 + 0.08 * land * land));
      if (P.head) { P.head.rotation.z = sin(t * 2.4) * 0.08; P.head.rotation.x = -0.25 * hold + 0.55 * sk; P.head.scale.setScalar(1 + 0.12 * sk); }
      B.rotation.x = 0.35 * sk - 0.15 * hold;
      if (P.armL) { P.armL.rotation.z = -0.3 - sin(t * 3.2) * 0.2 - 0.8 * hold; P.armR.rotation.z = 0.3 + sin(t * 3.2) * 0.2 + 0.8 * hold; }
      for (let i = 0; i < P.legs.length; i++) P.legs[i].rotation.x = mv ? sin(t * 14 + i * PI) * 0.5 : 0;
      break;
    }
    case 'turtle': {
      if (P.head) { P.head.rotation.x = sin(t * 2.1) * 0.12 - 0.35 * hold + 0.5 * sk; P.head.rotation.y = sin(t * 0.6) * 0.35 * (1 - sk); }
      B.position.z = 0.25 * sk; B.position.y = sin(t * 2.1) * 0.01;
      for (let i = 0; i < P.legs.length; i++) P.legs[i].rotation.x = mv ? sin(t * 6 + (i % 2) * PI + (i > 1 ? 1 : 0)) * 0.45 : 0;
      break;
    }
    case 'blob': {
      const sq = mv ? sin(t * 8) : sin(t * 3);
      if (P.head) { P.head.scale.set(1 + 0.05 * sq, 1 - 0.07 * sq, 1 + (mv ? 0.12 : 0.04) * sq); P.head.rotation.x = -0.35 * hold + 0.25 * sk; }
      B.position.z = 0.35 * sk - 0.1 * hold; B.position.y = 0.12 * hold * (1 - sk);
      break;
    }
    case 'boar': case 'wolf': {
      const wolf = sty === 'wolf', sniff = sin(t * 0.7) > 0.55 ? sin(t * 13) * 0.05 : 0;
      for (let i = 0; i < P.legs.length; i++) P.legs[i].rotation.x = mv ? sin(t * 12 + (i % 2) * PI + (i > 1 ? 1 : 0)) * 0.6 : 0;
      B.position.y = mv ? abs(sin(t * 12)) * 0.05 : sin(t * 2) * 0.012;
      if (P.head) { P.head.rotation.x = (mv ? 0 : sin(t * 1.3) * 0.05 + sniff) + (wolf ? -0.35 * hold + 0.35 * sk : 0.4 * hold - 0.85 * sk); P.head.rotation.y = mv ? 0 : sin(t * 0.45) * 0.3 * (1 - hold); }
      if (P.tail) { P.tail.rotation.y = sin(t * (wolf ? 6 : 10)) * (wolf ? 0.35 : 0.5); P.tail.rotation.x = wolf ? -0.1 + 0.3 * hold : 0; }
      if (wolf) { B.rotation.x = -0.25 * hold + 0.12 * sk; if (P.legs[0]) { P.legs[0].rotation.x -= 0.7 * hold; P.legs[1].rotation.x -= 0.7 * hold; } B.position.z = 0.45 * sk; }
      else { B.rotation.x = 0.12 * hold - 0.1 * sk; B.position.z = -0.15 * hold + 0.6 * sk; }
      break;
    }
    case 'spider': {
      const sk8 = mv ? sin(t * 18) * 0.45 : sin(t * 7) * 0.05 * (sin(t * 1.3) > 0.3 ? 1 : 0.2);
      if (P.legs[0]) { P.legs[0].rotation.x = sk8; P.legs[1].rotation.x = -sk8; }
      B.position.y = mv ? abs(sin(t * 18)) * 0.03 : sin(t * 5) * 0.012;
      B.rotation.x = -0.5 * hold + 0.18 * sk; B.position.z = 0.45 * sk; B.position.y += 0.2 * hold;
      if (P.head) { P.head.rotation.y = sin(t * 3.3) * 0.06; P.head.rotation.x = 0.45 * sk - 0.2 * hold; }
      break;
    }
    // ---------------- flyers ----------------
    case 'harpy': {
      B.position.y = 0.4 + sin(t * 2.5) * 0.15 - 0.25 * sk + 0.15 * hold;
      const fl = sin(t * (mv ? 14 : 7)) * 0.6;
      if (P.wingL) { P.wingL.rotation.z = fl + 0.9 * hold; P.wingR.rotation.z = -fl - 0.9 * hold; }
      B.rotation.x = 0.5 * sk - 0.25 * hold; B.position.z = 0.55 * sk;
      if (P.head) P.head.rotation.z = sin(t * 1.7) * 0.12;
      break;
    }
    case 'wisp': {
      B.position.y = 0.4 + sin(t * 2.2) * 0.18; B.rotation.z = sin(t * 1.6) * 0.08;
      if (P.head) { const s2 = sin(t * 4.5) * 0.05; P.head.scale.set(1 + s2 + 0.3 * flare, 1 - s2 + 0.3 * flare, 1 + s2 + 0.3 * flare); P.head.rotation.x = -0.3 * hold + 0.25 * sk; P.head.rotation.y = sin(t * 0.8) * 0.4; }
      break;
    }
    case 'wraith': case 'shade': {
      B.position.y = 0.4 + sin(t * 2.0) * 0.14 + 0.15 * hold; B.rotation.z = sin(t * 1.1) * 0.04;
      const sway = sin(t * 1.6) * 0.12;
      if (P.armL) {
        if (sty === 'wraith') { const c = Math.max(hold, sk); P.armL.rotation.x = sway - 1.5 * c; P.armR.rotation.x = -sway - 1.5 * c; P.armL.rotation.z = -0.25 - 0.4 * hold; P.armR.rotation.z = 0.25 + 0.4 * hold; }
        else { P.armL.rotation.x = -0.5 + sway; P.armR.rotation.x = -0.3 - sway - 1.4 * hold + 0.6 * sk; P.armR.rotation.y = -1.0 * hold + 1.6 * sk; B.rotation.y = 0.5 * hold - 0.7 * sk; }
      }
      if (P.head) { P.head.rotation.x = -0.3 * hold + 0.2 * sk + sin(t * 0.9) * 0.05; P.head.rotation.y = sin(t * 0.5) * 0.3 * (1 - hold); }
      break;
    }
    // ---------------- pixies: hover, flit, buzzing wings ----------------
    case 'pixie': case 'thornpixie': case 'pixie_queen': {
      const q = sty === 'pixie_queen', thorn = sty === 'thornpixie';
      B.position.y = (q ? 0.3 : 0.32) + sin(t * (q ? 1.8 : 3.1)) * (q ? 0.08 : 0.08) + (q ? 0 : sin(t * 7.3) * 0.035);
      B.position.x = q ? sin(t * 0.7) * 0.08 : sin(t * 1.3) * 0.2 + sin(t * 3.7) * 0.06;
      B.rotation.z = q ? sin(t * 1.2) * 0.04 : -cos(t * 1.3) * 0.16; B.rotation.y = q ? sin(t * 0.6) * 0.2 : sin(t * 0.9) * 0.15;
      B.rotation.x = mv ? 0.3 : 0;
      const fl = sin(t * (q ? 6 : 28)) * (q ? 0.35 : 0.45);
      if (P.wingL) { P.wingL.rotation.y = fl + 0.4 * hold; P.wingR.rotation.y = -fl - 0.4 * hold; }
      if (P.legL) { P.legL.rotation.x = sin(t * 2.1) * 0.25 + (mv ? 0.4 : 0); P.legR.rotation.x = sin(t * 2.1 + 1.3) * 0.25 + (mv ? 0.4 : 0); }
      if (P.head) { P.head.rotation.z = sin(t * 1.7) * 0.1; P.head.rotation.y = sin(t * 0.8) * 0.25 * (1 - hold); }
      if (P.armL) { P.armL.rotation.z = -0.35 - sin(t * 3) * 0.1; P.armR.rotation.z = 0.35 + sin(t * 3) * 0.1; }
      if (p > 0) {
        if (thorn) { B.rotation.x = -0.35 * hold + 0.75 * sk; B.position.z = 0.75 * sk - 0.15 * hold; B.position.y += 0.25 * hold - 0.3 * sk; P.armR.rotation.x = -1.3 * hold - 1.5 * sk; }
        else { const c = Math.max(hold, sk); P.armL.rotation.x = -2.3 * c; P.armR.rotation.x = -2.3 * c - (q ? 0.4 * hold : 0); P.armL.rotation.z = -0.6 * hold; P.armR.rotation.z = 0.6 * hold; B.position.y += 0.2 * hold; if (!q) B.rotation.y += PI * 2 * k1; if (P.head) P.head.rotation.x = -0.3 * hold; }
      }
      break;
    }
    // ---------------- drakes ----------------
    case 'drake': {
      const br = sin(t * 2.2);
      B.scale.set(S * (1 + 0.025 * br), S * (1 + 0.02 * br), S);
      B.position.y = mv ? abs(sin(t * 11)) * 0.04 : 0.02 * br;
      for (let i = 0; i < P.legs.length; i++) P.legs[i].rotation.x = mv ? sin(t * 11 + (i % 2) * PI + (i > 1 ? 1 : 0)) * 0.55 : 0;
      if (P.wingL) { const w = (mv ? sin(t * 12) * 0.5 : 0.15 + sin(t * 2.2) * 0.12) + 0.6 * hold - 0.2 * sk; P.wingL.rotation.z = w; P.wingR.rotation.z = -w; }
      if (P.head) { P.head.rotation.x = sin(t * 1.1) * 0.06 - 0.45 * hold + 0.4 * sk; P.head.rotation.y = sin(t * 0.55) * 0.3 * (1 - hold); }
      if (P.tail) { P.tail.rotation.y = sin(t * 1.8) * 0.3 + (u.ranged ? 0 : 1.2 * sk); P.tail.rotation.x = 0.1 * sin(t * 1.3); }
      B.rotation.x = -0.18 * hold + 0.1 * sk;
      break;
    }
    // ---------------- bipeds / brutes ----------------
    default: {
      const heavy = HEAVY[sty], amp = heavy ? 0.42 : 0.7;
      if (P.legL) { P.legL.rotation.x = sw * amp; P.legR.rotation.x = -sw * amp; }
      if (P.armL) { P.armL.rotation.x = -sw * amp * 0.7; P.armR.rotation.x = sw * amp * 0.7; }
      B.position.y = mv ? abs(sw) * (heavy ? 0.1 : 0.06) : 0;
      if (mv && heavy) B.rotation.z = sw * 0.05;
      const br = sin(t * (heavy ? 1.3 : 2));
      // idle stances
      if (!mv) switch (sty) {
        case 'orc': B.rotation.x = 0.04; B.position.y = sin(t * 2.2) * 0.012; P.armR.rotation.x = -0.25 + br * 0.04; P.armL.rotation.x = -0.25; if (P.head) P.head.rotation.y = sin(t * 0.6) * 0.35; break;
        case 'orc_shaman': B.rotation.z = sin(t * 1.4) * 0.06; if (P.head) P.head.rotation.x = sin(t * 2.8) * 0.08; P.armR.rotation.x = -0.3 + sin(t * 1.4) * 0.08; P.armL.rotation.x = -0.7; P.armL.rotation.z = -0.3 + sin(t * 2.8) * 0.18; break;
        case 'orc_brute': B.scale.set(S * (1 + 0.03 * br), S * (1 - 0.012 * br), S * (1 + 0.025 * br)); P.armR.rotation.x = -0.45 + br * 0.05; P.armL.rotation.x = br * 0.08; if (P.head) P.head.rotation.y = sin(t * 0.4) * 0.3; break;
        case 'bandit_archer': P.armL.rotation.x = -0.45; P.armR.rotation.x = -0.15; P.legL.rotation.x = 0.15; P.legR.rotation.x = -0.1; if (P.head) P.head.rotation.y = sin(t * 0.55) * 0.5; break;
        case 'captain': P.armL.rotation.x = 0.25; P.armL.rotation.z = -0.6; P.armR.rotation.x = -0.4 + br * 0.03; B.rotation.y = 0.12; if (P.head) { P.head.rotation.x = -0.06; P.head.rotation.y = sin(t * 0.35) * 0.3; } break;
        case 'imp': B.position.y = abs(sin(t * 4)) * 0.07; if (P.head) P.head.rotation.z = sin(t * 1.5) * 0.15; P.armL.rotation.z = -0.2 - abs(sin(t * 4)) * 0.2; P.armR.rotation.x = -0.4; if (P.tail) P.tail.rotation.y = sin(t * 3) * 0.5; break;
        case 'bandit': B.position.y = -0.04 + br * 0.01; P.armR.rotation.x = -0.55; P.armL.rotation.x = -0.4; P.armR.rotation.z = 0.15; P.armL.rotation.z = -0.15; P.legL.rotation.x = 0.25; P.legR.rotation.x = -0.15; if (P.head) P.head.rotation.y = sin(t * 0.7) * 0.45; break;
        case 'skeleton': if (P.head) { P.head.rotation.z = sin(t * 9) * 0.04 + sin(t * 0.8) * 0.12; P.head.rotation.x = sin(t * 13) * 0.02; } B.rotation.z = sin(t * 1.1) * 0.03; P.armL.rotation.x = sin(t * 7) * 0.04; break;
        case 'gnoll': if (P.head) P.head.rotation.x = sin(t * 5) * 0.06; P.armL.rotation.x = sin(t * 1.2) * 0.15; P.armR.rotation.x = -sin(t * 1.2) * 0.15; B.position.y = sin(t * 5) * 0.012; break;
        case 'thrall': B.scale.set(S * (1 + 0.025 * br), S * (1 - 0.01 * br), S * (1 + 0.02 * br)); P.armL.rotation.z = -0.1; P.armR.rotation.z = 0.1; if (P.head) P.head.rotation.x = 0.1 + br * 0.04; break;
        case 'knight': P.armR.rotation.x = -0.35 + br * 0.03; P.armL.rotation.x = -0.25; if (P.head) P.head.rotation.y = sin(t * 0.4) * 0.25; break;
        case 'golem': case 'vulkra': B.rotation.z = sin(t * 1.1) * 0.035; P.armL.rotation.x = sin(t * 1.1) * 0.1; P.armR.rotation.x = -sin(t * 1.1) * 0.1; if (P.head) P.head.rotation.y = sin(t * 0.5) * 0.25; if (sty === 'vulkra') { B.scale.set(S * (1 + 0.02 * br), S * (1 + 0.015 * br), S * (1 + 0.02 * br)); P.armR.rotation.x -= 0.15; } break;
        case 'sapling': case 'grimmoss': B.rotation.z = sin(t * 0.8) * 0.045; B.rotation.x = sin(t * 0.55) * 0.025; if (P.head) { P.head.rotation.z = sin(t * 0.8 + 1) * 0.08; P.head.rotation.y = sin(t * 0.35) * 0.2; } P.armL.rotation.x = sin(t * 0.9) * 0.12; P.armR.rotation.x = sin(t * 0.9 + 2) * 0.12; P.armL.rotation.z = -0.08; P.armR.rotation.z = 0.08; break;
        case 'troll': B.rotation.x = 0.06; P.armL.rotation.x = sin(t * 1.4) * 0.18; P.armR.rotation.x = sin(t * 1.4 + 1.5) * 0.18; if (P.head) P.head.rotation.y = sin(t * 0.6) * 0.35; break;
        case 'snowmaul': { const beat = sin(t * 0.5) > 0.85; P.armL.rotation.x = beat ? -1.3 + abs(sin(t * 10)) * 0.4 : sin(t * 1.3) * 0.1; P.armR.rotation.x = beat ? -1.3 + abs(sin(t * 10 + 1.6)) * 0.4 : -sin(t * 1.3) * 0.1; P.armL.rotation.z = beat ? 0.6 : 0; P.armR.rotation.z = beat ? -0.6 : 0; if (P.head) P.head.rotation.x = beat ? -0.3 : br * 0.05; break; }
        case 'corvane': B.rotation.z = sin(t * 0.9) * 0.05; B.rotation.x = sin(t * 0.6) * 0.02; P.armR.rotation.x = -0.25 + br * 0.03; P.armL.rotation.x = -0.5 + sin(t * 1.2) * 0.06; P.armL.rotation.z = -0.15; if (P.head) P.head.rotation.y = sin(t * 0.4) * 0.35; break;
        case 'veylith': P.armR.rotation.x = -0.35 + br * 0.04; P.armL.rotation.x = -0.9 + sin(t * 1.3) * 0.1; P.armL.rotation.z = -0.35; if (P.head) { P.head.rotation.x = -0.1 + sin(t * 0.5) * 0.05; P.head.rotation.y = sin(t * 0.3) * 0.3; } P.legL.rotation.x = 0.12; P.legR.rotation.x = -0.05; break;
        case 'malzor': B.scale.set(S * (1 + 0.02 * br), S * (1 + 0.012 * br), S * (1 + 0.02 * br)); B.rotation.x = 0.04; P.armR.rotation.x = -0.2 + br * 0.03; P.armL.rotation.x = -0.35; P.armL.rotation.z = -0.15; if (P.head) P.head.rotation.y = sin(t * 0.35) * 0.25; break;
        case 'hollowfrost': B.position.y = 0.12 + sin(t * 1.4) * 0.07; P.armL.rotation.x = -0.75 + sin(t * 1.4) * 0.1; P.armL.rotation.z = -0.25; P.armR.rotation.x = -0.2 + br * 0.04; if (P.head) { P.head.rotation.y = sin(t * 0.35) * 0.35; P.head.rotation.x = sin(t * 0.7) * 0.05; } P.legL.rotation.x = 0.08; P.legR.rotation.x = -0.08; break;
      }
      if (P.wingL) { const fl = sin(t * 16) * 0.35; P.wingL.rotation.z = fl; P.wingR.rotation.z = -fl; }
      if (sty === 'veylith') { B.position.y = 0.35 + sin(t * 1.3) * 0.12; if (mv) { P.legL.rotation.x *= 0.3; P.legR.rotation.x *= 0.3; B.rotation.x = 0.12; } } // she never touches the floor
      // attacks
      if (p > 0) {
        if (GOLEMS[sty] || sty === 'snowmaul' || sty === 'grimmoss' || sty === 'orc_brute') { // two-arm overhead slam
          const a = -2.7 * hold + 0.4 * sk; P.armL.rotation.x = a; P.armR.rotation.x = a; P.armL.rotation.z = -0.2 * hold; P.armR.rotation.z = 0.2 * hold;
          B.rotation.x = -0.18 * hold + 0.28 * sk; B.position.y += 0.08 * hold - 0.06 * sk; if (P.head) P.head.rotation.x = -0.3 * hold + 0.3 * sk;
        } else if (sty === 'orc_shaman' || sty === 'veylith') { // raise the staff, then thrust the spell forward
          P.armR.rotation.x = -2.6 * hold - 1.3 * sk; P.armL.rotation.x = -1.6 * hold - 1.0 * sk; P.armL.rotation.z = -0.5 * hold; B.rotation.x = -0.15 * hold + 0.15 * sk; B.rotation.z = 0; if (P.head) P.head.rotation.x = -0.3 * hold + 0.1 * sk;
        } else if (sty === 'bandit_archer') { // draw, aim, loose
          const aim = p < A ? ease(p / A) : 1 - k2;
          P.armL.rotation.x = -1.55 * aim; P.armL.rotation.z = 0; P.armR.rotation.x = -1.45 * aim + 0.35 * k1 * (1 - k2); P.armR.rotation.z = -0.55 * aim * (1 - k1); P.armR.rotation.y = 0.4 * aim;
          B.rotation.y = 0.3 * aim; if (P.head) P.head.rotation.y = -0.25 * aim;
        } else if (sty === 'gnoll' || sty === 'captain') { // lunging swipe / cutlass slash
          P.armR.rotation.x = -1.3 * (hold + sk); P.armR.rotation.z = 1.0 * hold - 0.6 * sk; P.armR.rotation.y = 1.2 * sk; P.armL.rotation.x = -0.6 * hold;
          B.position.z = 0.4 * sk; B.rotation.y = 0.4 * hold - 0.5 * sk; B.rotation.x = 0.15 * sk; if (P.head) P.head.rotation.x = 0.3 * sk;
        } else if (sty === 'bandit') { // double stab
          const s1 = sin(clamp01(f * 2) * PI), s2 = sin(clamp01(f * 2 - 1) * PI);
          P.armR.rotation.x = -0.6 - 0.8 * hold - 0.9 * s1; P.armL.rotation.x = -0.5 - 0.5 * hold - 0.9 * s2; B.position.z = 0.25 * (s1 + s2); B.rotation.y = 0.3 * s1 - 0.3 * s2;
        } else if (sty === 'imp') { // hopping trident poke
          P.armR.rotation.x = -0.4 + 0.7 * hold - 1.2 * sk; B.position.z = 0.3 * sk; B.position.y += 0.2 * sin(clamp01(f) * PI); B.rotation.x = 0.2 * sk;
        } else if (sty === 'troll') { // club swing
          P.armR.rotation.x = -2.6 * hold + 0.5 * sk; P.armR.rotation.z = 0.4 * hold; B.rotation.y = 0.35 * hold - 0.4 * sk; B.rotation.x = 0.06 - 0.1 * hold + 0.25 * sk;
        } else if (sty === 'hollowfrost' || sty === 'corvane' || sty === 'malzor') { // huge wind-up, then a ground-shaking cleave
          const by = sty === 'hollowfrost' ? 0.12 : 0;
          P.armR.rotation.x = -2.9 * hold + 0.7 * sk; P.armR.rotation.z = 0.5 * hold; P.armL.rotation.x = -1.4 * hold - 0.4 * sk; P.armL.rotation.z = -0.6 * hold;
          B.rotation.x = -0.22 * hold + 0.35 * sk; B.rotation.y = 0.35 * hold - 0.2 * sk; B.position.y = by + 0.35 * hold - 0.15 * sk; if (P.head) P.head.rotation.x = -0.35 * hold + 0.25 * sk;
        } else { // overhead chop (skeleton, knight, thrall, sapling)
          P.armR.rotation.x = -2.5 * hold + 0.5 * sk; P.armR.rotation.z = 0.25 * hold; if (P.armL) P.armL.rotation.x = -0.3 * hold;
          B.rotation.x = -0.12 * hold + 0.2 * sk; B.rotation.y = 0.2 * hold - 0.15 * sk; if (P.head) P.head.rotation.x = -0.15 * hold + 0.15 * sk;
        }
        if (boss) B.position.y += 0.0; // (bosses already exaggerated above)
      }
    }
  }
  // hit flinch: recoil away from the blow, head snaps back, limbs jolt
  if (h > 0) {
    const j = h * h;
    B.rotation.x -= 0.22 * j; B.position.z -= 0.12 * j; B.scale.y *= 1 - 0.05 * j;
    if (P.head) P.head.rotation.x -= 0.35 * j;
    if (P.armL) { P.armL.rotation.z -= 0.35 * j; P.armR.rotation.z += 0.35 * j; }
    if (P.wingL) { P.wingL.rotation.z += 0.5 * j; P.wingR.rotation.z -= 0.5 * j; }
  }
}

// ---------- raid animation ----------
// Vyrnax st: {t, moving, atk 0..1, action: 'breath'|'tail'|'claw'|'roar'|'takeoff'|'land'|'dive', flying, enraged, air (0..1 override), hit, dead, deadT}
const _tv = new THREE.Vector3(), _ts = new THREE.Vector3();
function animVyrnax(u, P, B, S, st) {
  const t = st.t, p = st.atk || 0, act = p > 0 ? (st.action || 'claw') : null, mv = !!st.moving, enr = !!st.enraged, H = u.height / S;
  const ph = (a, b) => ease((p - a) / (b - a)); // phase ramp inside the action
  let air = st.air ?? (st.flying ? 1 : 0); if (act === 'takeoff') air = ease(p); if (act === 'land') air = 1 - ease(p);
  if (u.boost) u.boost.value = (enr ? 1.9 + 0.35 * sin(t * 6) : 1 + 0.12 * sin(t * 1.7)) * (st.dead ? Math.max(0.15, 1 - (st.deadT || 0) * 0.6) : 1);
  if (P.drips) P.drips.scale.set(1, enr && !st.dead ? 0.85 + 0.15 * sin(t * 3) : 0.001, 1);
  if (P.mouthGlow) P.mouthGlow.scale.setScalar(0.001); if (P.flame) P.flame.scale.setScalar(0.001);
  const spd = enr ? 1.35 : 1, legs = P.legs, tails = [P.tail, P.tail2, P.tail3];
  if (st.dead) { // fall out of the sky / collapse onto the side, wings splay, glow fades
    const d = st.deadT || 0, k = ease(d / 1.2), fall = Math.max(0, 1 - d * d * 1.4);
    B.position.y = air * H * 1.1 * fall; B.rotation.z = k * 1.35; B.rotation.x = 0.15 * k;
    if (P.neck1) { P.neck1.rotation.x = 0.9 * k; P.neck2.rotation.x = 0.5 * k; P.head.rotation.x = 0.4 * k; } if (P.jaw) P.jaw.rotation.x = 0.5 * k;
    if (P.wingL) { P.wingL.rotation.z = -0.2 + 0.5 * k; P.wingR.rotation.z = 0.2 - 1.1 * k; P.wingL.rotation.y = -0.4; P.wingR.rotation.y = 0.4; }
    legs.forEach((l, i) => { l.rotation.x = (i % 2 ? 0.4 : -0.3) * k; });
    tails.forEach((o, i) => o && (o.rotation.y = 0.25 * k * (i + 1)));
    return;
  }
  // ---- base idle / walk / hover ----
  const br = sin(t * 1.4 * spd);
  B.scale.set(S * (1 + 0.012 * br), S * (1 + 0.015 * br), S);
  const fl = sin(t * 5.5 * spd);
  B.position.y = air * (H * 1.1 + fl * 0.25);
  B.rotation.x = -0.12 * air + (mv ? 0.05 : 0);
  if (P.wingL) {
    const fold = 1 - air, flap = air * (0.1 + fl * 0.7) + fold * (0.05 + br * 0.03);
    P.wingR.rotation.z = flap; P.wingL.rotation.z = -P.wingR.rotation.z; P.wingR.rotation.y = 1.05 * fold + 0.1 * air; P.wingL.rotation.y = -P.wingR.rotation.y;
    const tip = fold * 0.55 + air * sin(t * 5.5 * spd - 0.9) * 0.45; P.wingTipR.rotation.z = tip; P.wingTipL.rotation.z = -tip;
    P.wingTipR.rotation.y = fold * 2.2; P.wingTipL.rotation.y = -fold * 2.2;
  }
  legs.forEach((l, i) => { l.rotation.x = air * (i < 2 ? -0.7 : 0.9) + (1 - air) * (mv ? sin(t * 6 * spd + (i % 2) * PI + (i > 1 ? 1.3 : 0)) * 0.45 : 0); });
  if (mv && air < 0.5) B.position.y += abs(sin(t * 6 * spd)) * 0.08;
  if (P.neck1) { P.neck1.rotation.x = sin(t * 0.9) * 0.06 - 0.1 * air; P.neck2.rotation.x = sin(t * 0.9 - 0.6) * 0.06; P.neck1.rotation.y = sin(t * 0.45) * 0.18; P.head.rotation.y = sin(t * 0.6) * 0.15; P.head.rotation.x = sin(t * 1.1) * 0.05 + 0.1 * air; }
  if (P.jaw) P.jaw.rotation.x = Math.max(0, sin(t * 0.7)) * 0.08 + (enr ? 0.1 + 0.05 * sin(t * 8) : 0);
  tails.forEach((o, i) => { if (o) { o.rotation.y = sin(t * 1.2 * spd - i * 0.7) * (0.12 + i * 0.06); o.rotation.x = 0.05 + air * 0.15 * (i + 1) * 0.5 + sin(t * 0.8 - i) * 0.04; } });
  // ---- actions ----
  if (act === 'breath') { // telegraph: head dips, jaw parts, mouth glow builds (0..0.55); fire (0.55..0.9); recover
    const w = ph(0, 0.55), f = p > 0.55 ? ph(0.55, 0.62) * (1 - ph(0.88, 1)) : 0;
    P.neck1.rotation.x += 0.35 * w - 0.25 * f; P.neck2.rotation.x += 0.25 * w - 0.1 * f; P.head.rotation.x += -0.3 * w + 0.25 * f; P.neck1.rotation.y = sin(t * 2) * 0.25 * f;
    B.rotation.x += 0.08 * w; P.jaw.rotation.x = 0.15 * w + 0.55 * f;
    P.mouthGlow.scale.setScalar(0.001 + w * (1.1 + 0.15 * sin(t * 18)) * (1 - f * 0.5));
    P.flame.scale.set(f * (1 + 0.08 * sin(t * 23)), f * (1 + 0.08 * sin(t * 19)), f * (1 + 0.05 * sin(t * 13)));
  } else if (act === 'tail') { // wind up, then a wide rear sweep with the club
    const w = ph(0, 0.35), k = ph(0.35, 0.6), r = ph(0.75, 1), a = 0.45 * w - 1.6 * k * (1 - r) + 0 * r;
    B.rotation.y = a * 0.55; tails.forEach((o, i) => { if (o) o.rotation.y = -a * (0.35 + i * 0.2); });
    legs.forEach((l, i) => { l.rotation.x += (i < 2 ? -0.15 : 0.15) * k * (1 - r); });
  } else if (act === 'claw') { // rear the right forelimb, rake down
    const w = ph(0, 0.4), k = ph(0.4, 0.55) * (1 - ph(0.75, 1)), hold = p < 0.4 ? w : 1 - ph(0.4, 0.55);
    const L1 = legs[1]; L1.rotation.x = -1.6 * hold + 0.5 * k; L1.rotation.z = -0.3 * hold; B.rotation.x += -0.15 * hold + 0.12 * k; B.position.z = 0.6 * k; B.rotation.y = 0.15 * hold - 0.2 * k;
    P.neck1.rotation.x += -0.2 * hold + 0.2 * k; P.jaw.rotation.x = 0.35 * hold;
  } else if (act === 'roar') { // rear up, wings flare, throat glows
    const k = ph(0, 0.25) * (1 - ph(0.8, 1));
    B.rotation.x += -0.35 * k; B.position.y += 0.4 * k; P.neck1.rotation.x -= 0.5 * k; P.neck2.rotation.x -= 0.3 * k; P.head.rotation.x -= 0.25 * k + sin(t * 30) * 0.03 * k; P.jaw.rotation.x = 0.7 * k;
    if (P.wingL) { P.wingR.rotation.z = 0.25 * k + P.wingR.rotation.z * (1 - k); P.wingL.rotation.z = -P.wingR.rotation.z; P.wingR.rotation.y *= 1 - k; P.wingL.rotation.y *= 1 - k; P.wingTipR.rotation.y *= 1 - k; P.wingTipL.rotation.y *= 1 - k; P.wingTipR.rotation.z = 0.2 * k; P.wingTipL.rotation.z = -0.2 * k; }
    legs[0].rotation.x -= 0.5 * k; legs[1].rotation.x -= 0.5 * k; P.mouthGlow.scale.setScalar(0.001 + 0.6 * k);
  } else if (act === 'dive') { // climb, tuck wings, plunge forward to the ground
    const w = ph(0, 0.35), k = ph(0.35, 0.75), r = ph(0.85, 1);
    B.position.y = (H * 1.1 + 1.2 * w) * (1 - k) + 0.2 * k * (1 - r); B.position.z = 5 * k * (1 - r);
    B.rotation.x = -0.35 * w * (1 - k) + 0.75 * k * (1 - ph(0.75, 0.85));
    if (P.wingL) { const tuck = k * (1 - r); P.wingR.rotation.z = P.wingR.rotation.z * (1 - tuck) + 0.6 * tuck; P.wingL.rotation.z = -P.wingR.rotation.z; P.wingR.rotation.y = 1.2 * tuck; P.wingL.rotation.y = -1.2 * tuck; }
    legs.forEach((l, i) => { l.rotation.x = (i < 2 ? -1.0 : 0.3) * k * (1 - r); }); P.jaw.rotation.x = 0.5 * k;
  } else if (act === 'takeoff' || act === 'land') { // crouch/push + heavy beats
    const c = sin(p * PI); B.position.y -= 0.3 * c * (act === 'takeoff' ? (1 - air) : air); if (P.wingL) { const big = sin(t * 9) * 0.9 * c; P.wingR.rotation.z += big; P.wingL.rotation.z -= big; P.wingR.rotation.y *= 1 - c; P.wingL.rotation.y *= 1 - c; P.wingTipR.rotation.y *= 1 - c; P.wingTipL.rotation.y *= 1 - c; }
  }
  if (st.hit > 0) { const j = st.hit * st.hit; B.rotation.x -= 0.06 * j; if (P.neck1) P.neck1.rotation.x -= 0.2 * j; if (P.jaw) P.jaw.rotation.x += 0.2 * j; }
}
// Pylon st: {t, beamTo: THREE.Vector3 (world point, e.g. boss chest) or null, hit, dead, deadT}
function animPylon(u, P, B, S, st, root) {
  const t = st.t, C = P.head, Bm = P.beam, R0 = P.ring;
  if (st.dead) { // crystal cracks, drops and shrinks; ring falls
    const d = st.deadT || 0, k = ease(d / 0.8);
    if (C) { C.position.y = 2.3 - 1.9 * k * k; C.rotation.z = 0.8 * k; C.scale.setScalar(Math.max(0.001, 1 - 0.85 * k)); }
    if (R0) { R0.position.y = 2.3 - 2.0 * k; R0.rotation.x = 0.4 * k; } if (Bm) Bm.scale.setScalar(0.001); return;
  }
  if (C) { C.position.y = 2.3 + sin(t * 1.6) * 0.12; C.rotation.y = t * 0.6; if (st.hit > 0) { C.position.x = sin(t * 60) * 0.06 * st.hit; C.scale.setScalar(1 + 0.12 * st.hit); } else C.position.x = 0; }
  if (R0) R0.position.y = 2.3 + sin(t * 1.6 + 1) * 0.06;
  if (Bm) {
    if (st.beamTo && st.beamTo.isVector3) {
      Bm.position.y = C ? C.position.y : 2.3; Bm.updateWorldMatrix(true, false); Bm.lookAt(st.beamTo);
      Bm.getWorldPosition(_tv); root.getWorldScale(_ts); const len = _tv.distanceTo(st.beamTo) / (_ts.x * S || 1), wv = 1 + 0.25 * sin(t * 14);
      Bm.scale.set(wv, wv, Math.max(0.001, len));
    } else Bm.scale.setScalar(0.001);
  }
}
