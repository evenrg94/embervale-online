// Art-lab prototype props: lantern-lit market stall, "hearthoak" tree, lantern post, cobble ground patch.
// Reference implementations for the environment artist (see tools/STYLE-TASKS.md). All merged per material.
import * as THREE from 'three';
import * as S from '../style.js';
import { Kit, P, lathe, lock, shape, cached } from './kit.js';

const TAU = Math.PI * 2;
const rng = (s) => () => { s = (s * 16807 + 11) % 2147483647; return (s % 10000) / 10000; };

/** wood with the toon ramp; planks texture */
const woodM = (c = 0xb07a48, n = 4) => S.toonMat(0xffffff, { map: S.woodTex(c, n), ramp: 'crisp' });
function scallopTex(a, b, trim) { // valance: wide stripes + gold edge + scalloped bottom (alpha)
  return cached('scallop' + a + b, () => {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const x = cv.getContext('2d');
    x.fillStyle = S.css(a); x.fillRect(0, 0, 256, 64); x.fillStyle = S.css(b); for (let i = 0; i < 8; i += 2) x.fillRect(i * 32, 0, 32, 64);
    x.fillStyle = S.css(trim); x.fillRect(0, 0, 256, 6); x.fillStyle = S.css(trim, 0.6); x.fillRect(0, 6, 256, 2);
    x.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 8; i++) { x.beginPath(); x.arc(i * 32 + 16, 70, 18, 0, TAU); x.fill(); }
    x.globalCompositeOperation = 'source-over'; x.strokeStyle = S.css(trim); x.lineWidth = 3; for (let i = 0; i < 8; i++) { x.beginPath(); x.arc(i * 32 + 16, 70, 19.5, Math.PI * 1.08, Math.PI * 1.92); x.stroke(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t;
  });
}
function signTex() {
  return cached('potionSign', () => {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 96; const x = cv.getContext('2d');
    x.fillStyle = '#7a4a2a'; x.fillRect(0, 0, 128, 96); x.fillStyle = '#9a6a3e'; x.fillRect(6, 6, 116, 84);
    x.strokeStyle = '#f2c040'; x.lineWidth = 3; x.strokeRect(10, 10, 108, 76);
    x.fillStyle = '#2fb3a6'; x.beginPath(); x.arc(64, 56, 20, 0, TAU); x.fill(); x.fillRect(56, 22, 16, 20); x.fillStyle = '#8ae6d8'; x.beginPath(); x.arc(58, 50, 6, 0, TAU); x.fill();
    x.fillStyle = '#5a3420'; x.fillRect(54, 16, 20, 8);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  });
}
function cobbleTex() {
  return cached('cobbleDisc', () => {
    const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N; const x = cv.getContext('2d'), r = rng(31);
    x.fillStyle = '#6a8a3a'; x.fillRect(0, 0, N, N);
    const g = x.createRadialGradient(N / 2, N / 2, N * 0.3, N / 2, N / 2, N * 0.5); g.addColorStop(0, '#8a7a62'); g.addColorStop(1, 'rgba(138,122,98,0)'); x.fillStyle = g; x.fillRect(0, 0, N, N);
    for (let i = 0; i < 260; i++) { const a = r() * TAU, d = Math.sqrt(r()) * N * 0.42, cx = N / 2 + Math.cos(a) * d, cy = N / 2 + Math.sin(a) * d, s = 6 + r() * 7; const k = 0.85 + r() * 0.3; x.fillStyle = `rgb(${200 * k | 0},${180 * k | 0},${150 * k | 0})`; x.beginPath(); x.ellipse(cx, cy, s, s * 0.8, r() * 3, 0, TAU); x.fill(); x.fillStyle = 'rgba(255,255,255,0.25)'; x.beginPath(); x.ellipse(cx - 1.5, cy - 1.5, s * 0.55, s * 0.4, 0, 0, TAU); x.fill(); }
    for (let i = 0; i < 120; i++) { const a = r() * TAU, d = N * (0.4 + r() * 0.1); x.strokeStyle = r() < 0.5 ? '#8ad04a' : '#5aa83a'; x.lineWidth = 2; const cx = N / 2 + Math.cos(a) * d, cy = N / 2 + Math.sin(a) * d; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + (r() - 0.5) * 6, cy - 7); x.stroke(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  });
}

/** Lantern-lit market stall (potion seller). ~10 draw calls incl. outlines, ~5k tris. */
export function marketStall(opts = {}) {
  const g = new THREE.Group(), K = new Kit(), VC = S.vcToon(), VM = S.vcMetal();
  const A = S.PAL, stripeA = opts.stripe ?? 0x2fb3a6, stripeB = 0xfff1d6;
  const post = 0x7a4a2a, wood = woodM(0xb07a48, 4), plank = wood; // one wood material for the whole stall
  // deck + counter
  K.add(g, plank, P.box(3.4, 0.16, 2.2), [0, 0.08, 0]);
  K.add(g, wood, P.box(3.0, 0.82, 0.8), [0, 0.57, 0.55]);
  K.add(g, VC, P.box(3.2, 0.09, 0.95), [0, 1.02, 0.55], [0, 0, 0], 1, { color: 0xd8a070 });
  // draped cloth on the counter front with gold trim
  const drape = S.clothMat(0xffffff, S.fabricTex({ base: 0xc8322a, accent: 0xd84a3a, pattern: 'diamond', hem: 0.2, hemTier: 2, trim: A.gold, size: 128 }), { side: THREE.DoubleSide });
  K.add(g, drape, cached('drapeGeo', () => { const q = new THREE.PlaneGeometry(2.4, 0.55, 12, 2), p = q.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, Math.sin(x * 5) * 0.03); p.setY(i, y - (y < 0 ? Math.abs(Math.sin(x * 2.6)) * 0.12 : 0)); } q.computeVertexNormals(); return q; }), [0, 0.7, 0.965]);
  // turned posts (lathe) with amber caps
  for (const sx of [-1.5, 1.5]) for (const sz of [-0.9, 0.9]) {
    const h = 2.78;
    K.add(g, VC, lathe([[0.11, 0], [0.13, 0.08], [0.09, 0.22], [0.075, 0.4], [0.07, h - 0.25], [0.1, h - 0.15], [0.08, h - 0.05], [0.0, h]], 10), [sx, 0.16, sz], [0, 0, 0], 1, { color: post });
    K.add(g, VM, P.tor(0.085, 0.02, 4, 12), [sx, 0.16 + h - 0.32, sz], [Math.PI / 2, 0, 0], 1, { color: A.bronze });
  }
  // awning: curved canopy (open cylinder arc) + scalloped valance on 3 sides
  const awT = S.fabricTex({ base: stripeB, accent: stripeA, pattern: 'stripe', trim: A.gold, folds: false, size: 128 });
  awT.repeat.set(3, 1);
  const awning = S.clothMat(0xffffff, awT, { side: THREE.DoubleSide });
  K.add(g, awning, cached('awn', () => { const q = new THREE.CylinderGeometry(1.5, 1.5, 3.5, 14, 1, true, -1.05, 2.1); q.rotateZ(Math.PI / 2); q.rotateX(-Math.PI / 2); q.scale(1, 0.45, 0.9); return q; }), [0, 2.45, 0.0]);
  const val = S.toonMat(0xffffff, { map: scallopTex(stripeA, stripeB, A.gold), side: THREE.DoubleSide, alphaTest: 0.5 });
  scallopTex(stripeA, stripeB, A.gold).repeat.set(3, 1);
  K.add(g, val, P.box(3.5, 0.34, 0.001), [0, 2.62, 1.18], [0, 0, 0], 1, { noOutline: true });
  K.add(g, val, P.box(3.5, 0.34, 0.001), [0, 2.62, -1.18], [0, 0, 0], 1, { noOutline: true });
  // front beam, hanging sign arm
  K.add(g, VC, P.box(3.3, 0.1, 0.1), [0, 2.47, 0.9], [0, 0, 0], 1, { color: post });
  // goods: wicker baskets of fruit, potion rack, crates + sack
  const basket = lathe([[0.0, 0], [0.2, 0.01], [0.26, 0.1], [0.28, 0.16], [0.25, 0.165]], 12);
  [[-1.05, 0xff5a3a], [-0.45, 0xffa02a], [1.1, 0x8ad04a]].forEach(([x, c], k) => {
    K.add(g, VC, basket, [x, 1.065, 0.55], [0, 0, 0], 1, { color: 0xc89a5a });
    K.add(g, VC, P.tor(0.265, 0.02, 4, 14), [x, 1.23, 0.55], [Math.PI / 2, 0, 0], 1, { color: 0xa87a42 });
    const r = rng(k + 3); for (let i = 0; i < 7; i++) { const a = i / 7 * TAU + r(), d = i ? 0.13 : 0; K.add(g, VC, P.sph(0.085, 9, 7), [x + Math.cos(a) * d, 1.24 + (i ? 0 : 0.05), 0.55 + Math.sin(a) * d], [0, 0, 0], 1, { color: S.mix(c, 0xffffff, r() * 0.15) }); }
  });
  const bottle = lathe([[0, 0], [0.06, 0.0], [0.075, 0.06], [0.06, 0.14], [0.025, 0.18], [0.025, 0.24]], 10);
  [S.PAL.teal, 0xff4a6a, S.PAL.amber, 0x8a5aff, S.PAL.teal].forEach((c, i) => { K.add(g, VC, bottle, [0.15 + i * 0.17, 1.065, 0.42 + (i % 2) * 0.16], [0, 0, 0], 1.0, { noOutline: true, color: S.lighten(c, 0.2) }); K.add(g, VC, P.cyl(0.028, 0.024, 0.04, 6), [0.15 + i * 0.17, 1.33, 0.42 + (i % 2) * 0.16], [0, 0, 0], 1, { color: 0x8a5a34 }); });
  const crate = wood;
  K.add(g, crate, P.box(0.6, 0.55, 0.6), [2.05, 0.28, 0.6], [0, 0.2, 0]); K.add(g, crate, P.box(0.5, 0.45, 0.5), [2.0, 0.78, 0.55], [0, -0.15, 0]);
  K.add(g, VC, cached('sack', () => { const q = new THREE.SphereGeometry(0.3, 12, 10), p = q.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setY(i, y > 0 ? y * 1.3 : y * 0.7); if (y > 0.2) { p.setX(i, p.getX(i) * 0.55); p.setZ(i, p.getZ(i) * 0.55); } } q.computeVertexNormals(); return q; }), [-2.0, 0.22, 0.75], [0, 0, 0.1], 1, { color: 0xe0c89a });
  K.add(g, VC, P.tor(0.09, 0.02, 4, 10), [-2.02, 0.6, 0.75], [Math.PI / 2, 0, 0], 1, { color: 0x8a5a34 });
  // hanging sign
  const sg = new THREE.Group(); sg.position.set(1.0, 2.2, 0.95); g.add(sg);
  K.add(sg, S.toonMat(0xffffff, { map: signTex() }), P.box(0.62, 0.46, 0.05), [0, -0.12, 0]);
  K.add(g, VC, P.cyl(0.008, 0.008, 0.2, 4), [0.8, 2.32, 0.95], [0, 0, 0], 1, { color: 0x3a2a20, noOutline: true }); K.add(g, VC, P.cyl(0.008, 0.008, 0.2, 4), [1.2, 2.32, 0.95], [0, 0, 0], 1, { color: 0x3a2a20, noOutline: true });
  // bunting between the front posts
  const flagG = shape('flag', (q) => { q.moveTo(-0.09, 0); q.lineTo(0.09, 0); q.lineTo(0, -0.2); q.closePath(); }, 0.008, 0);
  const cols = [A.amber, A.teal, 0xd8452a, A.cream, 0x8a5aff];
  for (let i = 0; i < 13; i++) { const t = i / 12, x = -1.45 + t * 2.9, y = 2.38 - Math.sin(t * Math.PI) * 0.22; K.add(g, VC, flagG, [x, y, 1.0], [0, 0, 0], 1, { color: cols[i % cols.length], noOutline: true }); }
  // paper lanterns on the beam: amber emissive bodies + dark caps + halos (fake bloom, works on Low)
  const lanternG = lathe([[0.0, -0.2], [0.11, -0.17], [0.17, -0.07], [0.18, 0.02], [0.15, 0.12], [0.08, 0.18], [0, 0.19]], 12);
  const lanterns = [];
  for (const [x, c] of [[-1.15, A.amber], [-0.35, A.amber], [0.45, A.amber]].slice(0, opts.lanterns ?? 3)) {
    const y = 2.1; K.add(g, S.lanternMat(c, 1.25), lanternG, [x, y, 1.05], [0, 0, 0], 1, { noOutline: true });
    for (const dy of [-0.2, 0.19]) K.add(g, VC, P.cyl(0.06, 0.07, 0.04, 8), [x, y + dy, 1.05], [0, 0, 0], 1, { color: 0x3a2420, noOutline: true });
    K.add(g, VC, P.cyl(0.006, 0.006, 0.16, 4), [x, y + 0.26, 1.0], [0, 0, 0], 1, { color: 0x3a2420, noOutline: true });
    const h = S.halo(c, 1.6, 0.7); h.position.set(x, y, 1.05); g.add(h); lanterns.push(h);
  }
  K.bake();
  S.addOutline(g, { width: S.OUTLINE.prop, minRadius: 0.12 });
  g.userData.lanterns = lanterns;
  g.traverse((o) => { if (o.isMesh && !o.userData.isOutline) { o.castShadow = !o.material.transparent && !o.material.alphaTest; o.receiveShadow = true; } });
  return g;
}

// ---- foliage blob: icosphere with low-frequency lobes, vertex-coloured teal-shade -> warm-light gradient ----
function blobGeo(r, seed, cols) {
  return cached('blob' + r + seed + cols.join(), () => {
    const q = new THREE.SphereGeometry(r, 18, 12), p = q.attributes.position, v = new THREE.Vector3(), R = rng(seed);
    const lobes = Array.from({ length: 6 }, () => new THREE.Vector3(R() - 0.5, R() - 0.3, R() - 0.5).normalize());
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = v.clone().normalize(); let k = 0; for (const l of lobes) k += Math.max(0, n.dot(l)) ** 4; v.multiplyScalar(1 + 0.18 * k - 0.06); v.y *= 0.85; p.setXYZ(i, v.x, v.y, v.z); }
    q.computeVertexNormals();
    // colours: by height in the blob + facing up (sunlit tops are yellow-green, undersides deep teal)
    const c = new Float32Array(p.count * 3), c0 = new THREE.Color(cols[0]), c1 = new THREE.Color(cols[1]), c2 = new THREE.Color(cols[2]), tmp = new THREE.Color(), nrm = q.attributes.normal;
    for (let i = 0; i < p.count; i++) { const h = THREE.MathUtils.clamp(p.getY(i) / r * 0.5 + 0.5, 0, 1), up = nrm.getY(i); tmp.copy(c0).lerp(c1, THREE.MathUtils.smoothstep(h, 0.1, 0.6)).lerp(c2, THREE.MathUtils.smoothstep(up + h * 0.4, 0.75, 1.25)); c.set([tmp.r, tmp.g, tmp.b], i * 3); }
    q.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return q;
  });
}
/** Hearthoak: chunky stylised tree with clumped cel foliage, one hanging lantern and ember motes. ~6 draws, ~4k tris */
export function hearthTree(opts = {}) {
  const g = new THREE.Group(), K = new Kit(), Z = S.ZONE[opts.zone || 'town'], VC = S.vcToon();
  const barkM = S.toonMat(0xffffff, { map: barkTex(), shade: S.SHADE.warm, ramp: 'crisp' });
  K.add(g, barkM, lathe([[0.62, 0], [0.42, 0.18], [0.32, 0.6], [0.28, 1.5], [0.3, 2.1], [0.22, 2.6]], 12));
  for (let i = 0; i < 5; i++) { const a = i / 5 * TAU + 0.3; K.add(g, barkM, lock([[Math.cos(a) * 0.2, 0.35, Math.sin(a) * 0.2], [Math.cos(a) * 0.5, 0.12, Math.sin(a) * 0.5], [Math.cos(a) * 0.8, 0.02, Math.sin(a) * 0.8]], 0.16, 0.05, 0.8, 6, 5)); }
  for (const [a, h, l] of [[0.4, 1.9, 1.2], [2.5, 2.2, 1.0], [4.4, 2.0, 1.1]]) K.add(g, barkM, lock([[0, h, 0], [Math.cos(a) * l * 0.5, h + 0.35, Math.sin(a) * l * 0.5], [Math.cos(a) * l, h + 0.75, Math.sin(a) * l]], 0.14, 0.06, 0.9, 6, 5));
  const leaf = S.foliageMat({ shade: Z.shadeTint });
  const fc = Z.foliage;
  const blobs = [[0, 3.35, 0, 1.35], [1.0, 2.95, 0.3, 0.95], [-0.95, 3.0, -0.2, 1.0], [0.2, 2.85, 1.0, 0.9], [-0.3, 2.9, -0.95, 0.9], [0.35, 4.15, -0.1, 0.85], [-0.6, 3.75, 0.55, 0.75]];
  blobs.forEach(([x, y, z, r], i) => K.add(g, leaf, blobGeo(r, i + 11, fc), [x, y, z], [0, i, 0]));
  // hanging lantern on the lowest branch
  const lx = Math.cos(0.4) * 1.05, lz = Math.sin(0.4) * 1.05;
  K.add(g, VC, P.cyl(0.006, 0.006, 0.4, 4), [lx, 2.33, lz], [0, 0, 0], 1, { color: 0x3a2420, noOutline: true });
  K.add(g, S.lanternMat(S.PAL.amber, 1.3), lathe([[0, -0.14], [0.08, -0.12], [0.12, -0.03], [0.11, 0.07], [0.05, 0.12], [0, 0.13]], 10), [lx, 2.0, lz], [0, 0, 0], 1, { noOutline: true });
  K.add(g, VC, P.cyl(0.05, 0.06, 0.03, 8), [lx, 2.14, lz], [0, 0, 0], 1, { color: 0x3a2420, noOutline: true });
  const h = S.halo(S.PAL.amber, 1.3, 0.7); h.position.set(lx, 2.0, lz); g.add(h);
  K.bake();
  S.addOutline(g, { width: S.OUTLINE.tree, minRadius: 0.2 });
  g.traverse((o) => { if (o.isMesh && !o.userData.isOutline) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
function barkTex() {
  return cached('barkTex', () => {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const x = cv.getContext('2d'), r = rng(5);
    const g = x.createLinearGradient(0, 0, 64, 0); g.addColorStop(0, '#7a4e32'); g.addColorStop(0.5, '#9a6a44'); g.addColorStop(1, '#7a4e32'); x.fillStyle = g; x.fillRect(0, 0, 64, 128);
    for (let i = 0; i < 14; i++) { const sx = r() * 64; x.strokeStyle = r() < 0.5 ? 'rgba(70,40,26,0.55)' : 'rgba(200,150,100,0.35)'; x.lineWidth = 2 + r() * 2; x.beginPath(); x.moveTo(sx, 0); x.bezierCurveTo(sx + 6, 40, sx - 6, 80, sx + 3, 128); x.stroke(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  });
}
/** wrought-iron lantern post with curled bracket and a glass ember lantern */
export function lanternPost() {
  const g = new THREE.Group(), K = new Kit(), VM = S.vcMetal(), IRON = 0x4a4250;
  K.add(g, VM, lathe([[0.2, 0], [0.18, 0.1], [0.08, 0.18], [0.06, 0.5], [0.05, 2.6], [0.07, 2.7], [0, 2.75]], 10), [0, 0, 0], [0, 0, 0], 1, { color: IRON });
  K.add(g, VM, lock([[0, 2.45, 0], [0.25, 2.7, 0], [0.5, 2.62, 0], [0.55, 2.45, 0]], 0.03, 0.025, 1, 5, 8), [0, 0, 0], [0, 0, 0], 1, { color: IRON });
  K.add(g, VM, lock([[0.05, 2.2, 0], [0.2, 2.3, 0], [0.22, 2.45, 0], [0.12, 2.5, 0]], 0.02, 0.01, 1, 5, 8), [0, 0, 0], [0, 0, 0], 1, { color: IRON });
  K.add(g, VM, P.cone(0.17, 0.14, 6), [0.55, 2.38, 0], [0, 0, 0], 1, { color: IRON });
  K.add(g, S.lanternMat(S.PAL.amber, 1.4), P.cyl(0.1, 0.08, 0.26, 6), [0.55, 2.18, 0], [0, 0, 0], 1, { noOutline: true });
  K.add(g, VM, P.cyl(0.1, 0.1, 0.03, 6), [0.55, 2.04, 0], [0, 0, 0], 1, { color: S.PAL.gold });
  K.bake(); S.addOutline(g, { width: S.OUTLINE.prop, minRadius: 0.1 });
  const h = S.halo(S.PAL.amber, 1.5, 0.75); h.position.set(0.55, 2.18, 0); g.add(h);
  return g;
}
/** crisp cobbles: irregular rounded stones on a jittered grid, dark mortar, per-stone tint, bevel light/shadow, moss in gaps */
export function cobbleTex2(base = 0xc8b89a) {
  return cached('cobble2' + base, () => {
    const N = 512, cv = document.createElement('canvas'); cv.width = cv.height = N; const x = cv.getContext('2d'), r = rng(41), n = 9, cell = N / n;
    x.fillStyle = '#4a4034'; x.fillRect(0, 0, N, N);
    const b = new THREE.Color(base);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const cx = (i + 0.5 + (j % 2) * 0.5 + (r() - 0.5) * 0.18) * cell, cy = (j + 0.5 + (r() - 0.5) * 0.18) * cell, w = cell * (0.42 + r() * 0.06), h = cell * (0.38 + r() * 0.06), k = 0.82 + r() * 0.3, hue = (r() - 0.5) * 0.06;
      const c = b.clone().offsetHSL(hue, (r() - 0.5) * 0.1, 0).multiplyScalar(k);
      for (const dx of [-N, 0, N]) {
        const X = cx + dx; if (X < -cell || X > N + cell) continue;
        rr(x, X - w, cy - h, w * 2, h * 2, w * 0.55); x.fillStyle = '#' + c.getHexString(); x.fill();
        const g = x.createLinearGradient(X - w, cy - h, X + w, cy + h); g.addColorStop(0, 'rgba(255,250,235,0.45)'); g.addColorStop(0.35, 'rgba(255,255,255,0)'); g.addColorStop(0.7, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(40,25,15,0.45)');
        x.fillStyle = g; x.fill(); x.strokeStyle = 'rgba(40,30,20,0.6)'; x.lineWidth = 2; x.stroke();
      }
    }
    for (let i = 0; i < 160; i++) { x.fillStyle = r() < 0.6 ? 'rgba(90,140,60,0.55)' : 'rgba(120,170,70,0.5)'; x.beginPath(); x.arc(r() * N, r() * N, 1.5 + r() * 2.5, 0, TAU); x.fill(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  });
}
function rr(x, X, Y, w, h, rad) { x.beginPath(); x.moveTo(X + rad, Y); x.arcTo(X + w, Y, X + w, Y + h, rad); x.arcTo(X + w, Y + h, X, Y + h, rad); x.arcTo(X, Y + h, X, Y, rad); x.arcTo(X, Y, X + w, Y, rad); x.closePath(); }
/** meadow ground: 3-value blotches (teal shade / mid / sunlit) + short strokes, tiled */
function meadowTex(cols) {
  return cached('meadow' + cols.join(), () => {
    const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N; const x = cv.getContext('2d'), r = rng(12);
    x.fillStyle = S.css(cols[1]); x.fillRect(0, 0, N, N);
    for (let i = 0; i < 60; i++) { const c = r() < 0.5 ? cols[0] : cols[2], X = r() * N, Y = r() * N, R = 14 + r() * 30; for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) { const g = x.createRadialGradient(X + dx, Y + dy, 0, X + dx, Y + dy, R); g.addColorStop(0, S.rgba(c, 0.45)); g.addColorStop(1, S.rgba(c, 0)); x.fillStyle = g; x.fillRect(X + dx - R, Y + dy - R, R * 2, R * 2); } }
    for (let i = 0; i < 700; i++) { const X = r() * N, Y = r() * N; x.strokeStyle = S.rgba(r() < 0.5 ? cols[0] : cols[2], 0.55); x.lineWidth = 1.2; x.beginPath(); x.moveTo(X, Y); x.lineTo(X + (r() - 0.5) * 3, Y - 4 - r() * 4); x.stroke(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  });
}
/** grass tuft: 5 bent blades, vertex colours shade (root) -> mid -> tip */
function tuftGeo(cols) {
  return cached('tuft' + cols.join(), () => {
    const pos = [], col = [], c0 = new THREE.Color(cols[0]), c1 = new THREE.Color(cols[1]), c2 = new THREE.Color(cols[2]), R = rng(3);
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * TAU + R(), h = 0.22 + R() * 0.16, w = 0.035, lean = 0.08 + R() * 0.06, ox = Math.cos(a) * 0.05, oz = Math.sin(a) * 0.05, px = -Math.sin(a), pz = Math.cos(a);
      const tip = [ox + Math.cos(a) * lean, h, oz + Math.sin(a) * lean], mid = [ox + Math.cos(a) * lean * 0.4, h * 0.55, oz + Math.sin(a) * lean * 0.4];
      const q = [[ox - px * w, 0, oz - pz * w], [ox + px * w, 0, oz + pz * w], [mid[0] + px * w * 0.6, mid[1], mid[2] + pz * w * 0.6], [mid[0] - px * w * 0.6, mid[1], mid[2] - pz * w * 0.6]];
      pos.push(...q[0], ...q[1], ...q[2], ...q[0], ...q[2], ...q[3], ...q[3], ...q[2], ...tip);
      for (const c of [c0, c0, c1, c0, c1, c1, c1, c1, c2]) col.push(c.r, c.g, c.b);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
    const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); // up-facing normals: grass lit like the ground, no dark backfaces
    return g;
  });
}
/** instanced grass blades in a ring (1 draw call), per-instance tint variation for hue patches */
export function grassField(r0 = 6.8, r1 = 22, count = 1600, zone = 'town') {
  const Z = S.ZONE[zone], cols = [S.mix(Z.grass[0], 0x1d6f73, 0.35), Z.grass[1], Z.grass[2]];
  const m = S.toonMat(0xffffff, { vertexColors: true, ramp: 'foliage', shade: S.SHADE.foliage, side: THREE.DoubleSide, rim: [0xfff0a0, 0.25, 0.5] });
  const im = new THREE.InstancedMesh(tuftGeo(cols), m, count), R = rng(5), o = new THREE.Object3D(), c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const a = R() * TAU, d = r0 + Math.sqrt(R()) * (r1 - r0); o.position.set(Math.cos(a) * d, 0, Math.sin(a) * d); o.rotation.y = R() * TAU; o.scale.setScalar(0.8 + R() * 0.7); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
    const patch = Math.sin(o.position.x * 0.35) * Math.cos(o.position.z * 0.4); c.setRGB(1, 1, 1).lerp(new THREE.Color(patch > 0 ? 0xfff2b0 : 0x9ad8c8), Math.abs(patch) * 0.45); im.setColorAt(i, c);
  }
  im.receiveShadow = true; im.userData.noOutline = true; return im;
}
/** cobbled plaza disc (crisp tiled cobbles) + meadow ring with grass blades + flower clumps */
export function groundPatch(r = 7, zone = 'town') {
  const g = new THREE.Group(), Z = S.ZONE[zone];
  const ct = cobbleTex2(); const cg = new THREE.CircleGeometry(r, 48), uv = cg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r / 1.6, uv.getY(i) * r / 1.6);
  const m = new THREE.Mesh(cg, S.toonMat(0xffffff, { map: ct, ramp: 'crisp', shade: S.SHADE.stone, rim: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.004; m.receiveShadow = true; m.userData.noOutline = true; g.add(m);
  const mt = meadowTex([S.mix(Z.grass[0], 0x1d6f73, 0.3), Z.grass[0], Z.grass[1]]);
  const rg = new THREE.RingGeometry(r - 0.4, 40, 64, 2), ru = rg.attributes.uv, rp = rg.attributes.position; for (let i = 0; i < ru.count; i++) ru.setXY(i, rp.getX(i) / 3, rp.getY(i) / 3);
  const ring = new THREE.Mesh(rg, S.toonMat(0xffffff, { map: mt, ramp: 'foliage', shade: S.SHADE.foliage, rim: false })); ring.rotation.x = -Math.PI / 2; ring.receiveShadow = true; ring.userData.noOutline = true; g.add(ring);
  g.add(grassField(r - 0.2, 22, 1200, zone));
  const K = new Kit(), VC = S.vcToon(S.SHADE.foliage), R = rng(77);
  for (let i = 0; i < 26; i++) { const a = R() * TAU, d = r * (0.95 + R() * 0.3), x = Math.cos(a) * d, z = Math.sin(a) * d; const c = [0xff8ab8, 0xfff0a0, 0xffffff, 0xb08aff][i % 4];
    for (let k = 0; k < 4; k++) { K.add(g, VC, P.sph(0.045, 6, 5), [x + (R() - 0.5) * 0.3, 0.26 + R() * 0.06, z + (R() - 0.5) * 0.3], [0, 0, 0], [1, 0.6, 1], { color: c, noOutline: true }); } }
  K.bake(); return g;
}

// ---------------------------------------------------------------------------------------------------------------
// DUNGEON CORNER (Mossgrave Barrow): flagstones, block walls with moss, pillar, torch sconce, rubble, bones, chains, banner
// ---------------------------------------------------------------------------------------------------------------
function flagTex() {
  return cached('flagstones', () => {
    const N = 512, cv = document.createElement('canvas'); cv.width = cv.height = N; const x = cv.getContext('2d'), r = rng(23);
    x.fillStyle = '#1e2420'; x.fillRect(0, 0, N, N);
    const rows = 4; for (let j = 0; j < rows; j++) { let X = (j % 2) * -60; while (X < N) { const w = 90 + r() * 80, h = N / rows; const k = 0.8 + r() * 0.3, c = new THREE.Color(0x626862).offsetHSL((r() - 0.5) * 0.04, 0, 0).multiplyScalar(k);
      for (const dx of [0, N]) { rr(x, X + 4 - dx * 0, j * h + 4, w - 8, h - 8, 8); x.fillStyle = '#' + c.getHexString(); x.fill(); const g = x.createLinearGradient(X, j * h, X + w, j * h + h); g.addColorStop(0, 'rgba(220,240,220,0.22)'); g.addColorStop(0.4, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,10,5,0.35)'); x.fillStyle = g; x.fill(); }
      x.strokeStyle = 'rgba(20,25,20,0.7)'; x.lineWidth = 1.5; if (r() < 0.4) { x.beginPath(); let cx = X + w * r(), cy = j * h + 10; x.moveTo(cx, cy); for (let k2 = 0; k2 < 4; k2++) { cx += (r() - 0.5) * 30; cy += 20; x.lineTo(cx, cy); } x.stroke(); }
      X += w; } }
    for (let i = 0; i < 220; i++) { x.fillStyle = r() < 0.5 ? 'rgba(70,140,60,0.5)' : 'rgba(110,170,70,0.45)'; x.beginPath(); x.arc(r() * N, r() * N, 2 + r() * 4, 0, TAU); x.fill(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  });
}
function blockTex() {
  return cached('wallblocks', () => {
    const N = 512, cv = document.createElement('canvas'); cv.width = cv.height = N; const x = cv.getContext('2d'), r = rng(29);
    x.fillStyle = '#1a201c'; x.fillRect(0, 0, N, N);
    const rows = 6, h = N / rows; for (let j = 0; j < rows; j++) { let X = (j % 2) * -48; while (X < N) { const w = 80 + r() * 50, c = new THREE.Color(0x5e6e60).offsetHSL((r() - 0.5) * 0.05, 0, 0).multiplyScalar(0.78 + r() * 0.32);
      rr(x, X + 3, j * h + 3, w - 6, h - 6, 5); x.fillStyle = '#' + c.getHexString(); x.fill(); x.fillStyle = 'rgba(230,240,220,0.22)'; x.fillRect(X + 4, j * h + 4, w - 8, 4); x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(X + 4, j * h + h - 10, w - 8, 5); X += w; } }
    for (let i = 0; i < 12; i++) { const X = r() * N, L = 20 + r() * 70; const g = x.createLinearGradient(0, 0, 0, L); g.addColorStop(0, 'rgba(70,120,50,0.6)'); g.addColorStop(1, 'rgba(80,150,60,0)'); x.fillStyle = g; x.fillRect(X, 0, 4 + r() * 6, L); }
    const gb = x.createLinearGradient(0, N * 0.75, 0, N); gb.addColorStop(0, 'rgba(0,0,0,0)'); gb.addColorStop(1, 'rgba(10,20,10,0.6)'); x.fillStyle = gb; x.fillRect(0, N * 0.75, N, N * 0.25); // AO at the wall base
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  });
}
const flameMat = (c) => cached('flame' + c, () => new THREE.MeshBasicMaterial({ color: c, toneMapped: false }));
export function dungeonCorner() {
  const g = new THREE.Group(), K = new Kit(), VC = S.vcToon(S.SHADE.stone), VM = S.vcMetal();
  const ft = flagTex(); ft.repeat.set(3, 3);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), S.stoneMat(0xffffff, ft)); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.userData.noOutline = true; g.add(floor);
  const bt = blockTex(); bt.repeat.set(2.5, 1.2);
  const wallM = S.stoneMat(0xffffff, bt);
  K.add(g, wallM, P.box(10, 4.6, 0.6), [0, 2.3, -4.3]); K.add(g, wallM, P.box(0.6, 4.6, 10), [-4.3, 2.3, 0]);
  // corner pillar + 2 pilasters with base / capital
  const col = lathe([[0.55, 0], [0.55, 0.25], [0.44, 0.35], [0.4, 0.6], [0.38, 3.6], [0.44, 3.8], [0.56, 3.95], [0.56, 4.15]], 14);
  for (const [px, pz] of [[-3.75, -3.75], [-0.6, -3.95], [-3.95, 0.6]]) K.add(g, VC, col, [px, 0, pz], [0, 0, 0], 1, { color: 0x6a6e68 });
  // torch sconce on the back wall: iron bracket, cup, flame (emissive) + halo
  const T = [-2.1, 2.3, -3.85];
  K.add(g, VM, P.box(0.08, 0.5, 0.08), [T[0], T[1] - 0.2, T[2] - 0.1], [0.5, 0, 0], 1, { color: 0x2a2428 });
  K.add(g, VM, lathe([[0.04, -0.12], [0.16, 0.0], [0.17, 0.05]], 10), [T[0], T[1], T[2] + 0.12], [0, 0, 0], 1, { color: 0x3a3438 });
  K.add(g, flameMat(0xff6a1a), P.cone(0.12, 0.38, 8), [T[0], T[1] + 0.2, T[2] + 0.12], [0, 0, 0], 1, { noOutline: true });
  K.add(g, flameMat(0xffd060), P.cone(0.06, 0.22, 6), [T[0], T[1] + 0.14, T[2] + 0.16], [0, 0, 0], 1, { noOutline: true });
  // rubble, skull and bones, moss clumps
  const R = rng(17);
  for (let i = 0; i < 12; i++) { const a = R(), x = -3.6 + R() * 2.2 * (a < 0.5 ? 1 : 0.4), z = -3.6 + R() * 2.2 * (a < 0.5 ? 0.4 : 1); K.add(g, VC, P.ico(0.12 + R() * 0.16, 0), [x, 0.08, z], [R() * 3, R() * 3, 0], [1, 0.7, 1], { color: S.mix(0x6a7a6a, 0x4a5a4a, R()) }); }
  K.add(g, VC, P.sph(0.13, 10, 8), [-1.2, 0.12, -2.9], [0, 0.4, 0], [1, 0.95, 1.1], { color: 0xe8e0c8 });
  K.add(g, VC, P.box(0.14, 0.06, 0.1), [-1.18, 0.04, -2.78], [0, 0.4, 0], 1, { color: 0xd8d0b8 });
  for (const s of [-1, 1]) K.add(g, VC, P.sph(0.03, 6, 4), [-1.2 + s * 0.045, 0.14, -2.79], [0, 0, 0], 1, { color: 0x101410, noOutline: true });
  for (let i = 0; i < 3; i++) K.add(g, VC, P.cyl(0.025, 0.025, 0.45, 6), [-0.8 + i * 0.15, 0.03, -2.6 + i * 0.1], [Math.PI / 2, 0, 0.6 * i], 1, { color: 0xe0d8c0 });
  for (let i = 0; i < 10; i++) K.add(g, VC, P.sph(0.25 + R() * 0.2, 10, 6), [-3.9 + R() * 1.2, 0.0, -3.9 + R() * 4], [0, 0, 0], [1, 0.25, 1], { color: S.mix(0x2e5a34, 0x4a7a3a, R()), noOutline: true });
  // hanging chains + tattered banner
  for (const cx of [-0.1, 0.4]) for (let i = 0; i < 9; i++) K.add(g, VM, P.tor(0.05, 0.014, 4, 10), [cx, 3.6 - i * 0.085, -3.9], [0, i % 2 ? Math.PI / 2 : 0, 0], 1, { color: 0x4a4650, noOutline: true });
  const banT = S.fabricTex({ base: 0x2a5a3a, accent: 0x3a7a4a, pattern: 'damask', hem: 0.12, hemTier: 2, trim: S.PAL.goldDeep, worn: 1.5, size: 128 });
  K.add(g, S.clothMat(0xffffff, banT, { side: THREE.DoubleSide }), cached('banner', () => { const q = new THREE.PlaneGeometry(0.9, 1.8, 4, 8), p = q.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), x = p.getX(i); p.setZ(i, Math.sin(x * 6 + y * 2) * 0.03); if (y < -0.75) p.setY(i, y + (Math.abs(Math.sin(x * 9)) * 0.18)); } q.computeVertexNormals(); return q; }), [-3.98, 2.6, -1.6], [0, Math.PI / 2, 0]);
  K.add(g, VC, P.cyl(0.03, 0.03, 1.1, 6), [-3.95, 3.52, -1.6], [Math.PI / 2, 0, 0], 1, { color: 0x3a2418 });
  K.bake();
  S.addOutline(g, { width: S.OUTLINE.prop, minRadius: 0.15 });
  g.traverse((o) => { if (o.isMesh && !o.userData.isOutline) { o.castShadow = !o.material.transparent; o.receiveShadow = true; } });
  const h = S.halo(0xff9a3a, 1.8, 0.8); h.position.set(T[0], T[1] + 0.2, T[2] + 0.14); g.add(h);
  const light = new THREE.PointLight(0xff9a4a, 6, 9, 1.6); light.position.set(T[0], T[1] + 0.3, T[2] + 0.5); g.add(light); g.userData.torch = light;
  const motes = S.emberField({ count: 40, radius: 3.5, height: 3.5, color: S.ZONE.barrow.embers, size: 0.07, speed: 0.2, center: [-1.5, 0, -1.5] }); g.add(motes); g.userData.motes = motes;
  const embers = S.emberField({ count: 14, radius: 0.15, height: 1.2, color: 0xff8a3a, size: 0.06, speed: 0.6, center: [T[0], T[1] + 0.3, T[2] + 0.14] }); g.add(embers); g.userData.embers = embers;
  return g;
}
