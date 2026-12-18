// Zone construction: terrain, vegetation, buildings, dungeons, portals.
// Everything is procedural: painted canvas textures, vertex-coloured instanced vegetation, merged static props.
import * as THREE from 'three';
import { mat, nameplate, glowSprite } from './models.js';

// =====================================================================
// utilities
// =====================================================================
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function makeNoise(seed) {
  const r = rng(seed * 9973 + 7), P = new Float32Array(512);
  for (let i = 0; i < 512; i++) P[i] = r();
  const h = (x, z) => P[((x * 73856093) ^ (z * 19349663)) & 511];
  const sm = (t) => t * t * (3 - 2 * t);
  const v = (x, z) => {
    const xi = Math.floor(x), zi = Math.floor(z), xf = sm(x - xi), zf = sm(z - zi);
    const a = h(xi, zi), b = h(xi + 1, zi), c = h(xi, zi + 1), d = h(xi + 1, zi + 1);
    return a + (b - a) * xf + (c - a) * zf + (a - b - c + d) * xf * zf;
  };
  return (x, z) => v(x, z) * 0.6 + v(x * 2.1, z * 2.1) * 0.28 + v(x * 4.3, z * 4.3) * 0.12;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const TAU = Math.PI * 2;
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz;
  let t = l ? ((px - ax) * dx + (pz - az) * dz) / l : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
};
const n3 = (x, y, z, s) => Math.sin(x * 1.7 + s) * Math.sin(y * 2.3 + s * 1.3) * Math.sin(z * 1.9 + s * 0.7) + 0.5 * Math.sin(x * 3.9 + s * 2) * Math.sin(z * 4.1 + y * 1.1 + s);
const C = (h) => new THREE.Color(h);
function M(px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));
}
// shared time uniform for every wind / water / cloud shader
const U = { time: { value: 0 } };
let LOWQ = false, STREAM = null, SETS60 = [];
const QUALITY = { low: false }; // live quality (world.applyQuality)

// =====================================================================
// painted canvas textures (cached)
// =====================================================================
const texCache = {};
function canvasTex(key, N, painter, opts = {}) {
  if (texCache[key]) return texCache[key];
  const c = document.createElement('canvas'); c.width = N; c.height = opts.h || N;
  const x = c.getContext('2d');
  painter(x, N, rng(hashStr(key)), opts.h || N);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = opts.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (!opts.data) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return (texCache[key] = t);
}
const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;
function wrapDo(N, x, y, r, fn) { for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) { const X = x + dx, Y = y + dy; if (X + r < 0 || X - r > N || Y + r < 0 || Y - r > N) continue; fn(X, Y); } }
function blotches(x, N, R, n, r0, r1, col) {
  for (let i = 0; i < n; i++) {
    const px = R() * N, py = R() * N, r = r0 + R() * (r1 - r0), c = col(R);
    wrapDo(N, px, py, r, (X, Y) => { const g = x.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, c); g.addColorStop(1, c.replace(/[\d.]+\)$/, '0)')); x.fillStyle = g; x.fillRect(X - r, Y - r, r * 2, r * 2); });
  }
}
function strokes(x, N, R, n, len0, len1, w0, w1, col, ang) {
  x.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const px = R() * N, py = R() * N, l = len0 + R() * (len1 - len0), a = ang(R);
    const ex = Math.cos(a) * l, ey = Math.sin(a) * l;
    x.strokeStyle = col(R); x.lineWidth = w0 + R() * (w1 - w0);
    wrapDo(N, px, py, l, (X, Y) => { x.beginPath(); x.moveTo(X, Y); x.quadraticCurveTo(X + ex * 0.5 + (R() - 0.5) * 2, Y + ey * 0.5, X + ex, Y + ey); x.stroke(); });
  }
}
function pebbles(x, N, R, n, r0, r1, col, shadow = 0.35) {
  for (let i = 0; i < n; i++) {
    const px = R() * N, py = R() * N, rx = r0 + R() * (r1 - r0), ry = rx * (0.55 + R() * 0.35), a = R() * Math.PI, c = col(R);
    wrapDo(N, px, py, rx + 2, (X, Y) => {
      x.fillStyle = `rgba(0,0,0,${shadow})`; x.beginPath(); x.ellipse(X + 1, Y + 1.5, rx, ry, a, 0, TAU); x.fill();
      x.fillStyle = c; x.beginPath(); x.ellipse(X, Y, rx, ry, a, 0, TAU); x.fill();
      x.fillStyle = 'rgba(255,255,255,0.22)'; x.beginPath(); x.ellipse(X - rx * 0.25, Y - ry * 0.3, rx * 0.45, ry * 0.4, a, 0, TAU); x.fill();
    });
  }
}
function cracks(x, N, R, n, len, col, w = 1.5) {
  x.lineCap = 'round'; x.lineJoin = 'round';
  for (let i = 0; i < n; i++) {
    let px = R() * N, py = R() * N, a = R() * TAU; x.strokeStyle = col; x.lineWidth = w;
    const pts = [[px, py]];
    for (let k = 0; k < 6; k++) { a += (R() - 0.5) * 1.4; px += Math.cos(a) * len / 6; py += Math.sin(a) * len / 6; pts.push([px, py]); }
    for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) { x.beginPath(); pts.forEach(([X, Y], j) => (j ? x.lineTo(X + dx, Y + dy) : x.moveTo(X + dx, Y + dy))); x.stroke(); }
  }
}
// irregular stones laid on a jittered grid (cobbles / flagstones / bricks with variation)
function stones(x, N, R, cells, mortar, col, round = 0.35, gap = 0.08) {
  x.fillStyle = mortar; x.fillRect(0, 0, N, N);
  const cs = N / cells;
  for (let gy = 0; gy < cells; gy++) for (let gx = 0; gx < cells; gx++) {
    const cx = (gx + 0.5 + (R() - 0.5) * 0.3) * cs, cy = (gy + 0.5 + (R() - 0.5) * 0.3) * cs;
    const w = cs * (1 - gap) * (0.85 + R() * 0.2), h = cs * (1 - gap) * (0.85 + R() * 0.2), c = col(R);
    wrapDo(N, cx, cy, cs, (X, Y) => {
      x.fillStyle = 'rgba(0,0,0,0.3)'; rr(x, X - w / 2 + 1.5, Y - h / 2 + 2, w, h, w * round); x.fill();
      x.fillStyle = c; rr(x, X - w / 2, Y - h / 2, w, h, w * round); x.fill();
      const g = x.createLinearGradient(X - w / 2, Y - h / 2, X + w / 2, Y + h / 2); g.addColorStop(0, 'rgba(255,255,255,0.25)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.22)');
      x.fillStyle = g; rr(x, X - w / 2, Y - h / 2, w, h, w * round); x.fill();
    });
  }
}
function rr(x, X, Y, w, h, r) { r = Math.min(r, w / 2, h / 2); x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }
const jit = (R, b, v) => b + (R() - 0.5) * 2 * v;

// ---- ground layers: name -> painter ----
function groundTex(name) {
  return canvasTex('g:' + name, 512, (x, N, R) => {
    const [kind, variant] = name.split(':');
    const grass = (h, s, l, flowers) => {
      x.fillStyle = hsl(h, s, l); x.fillRect(0, 0, N, N);
      blotches(x, N, R, 70, 25, 90, (R) => hsl(jit(R, h, 10), jit(R, s, 10), jit(R, l, 9), 0.35));
      strokes(x, N, R, 3800, 5, 13, 1.5, 3, (R) => hsl(jit(R, h, 9), s, jit(R, l + 2, 14), 0.75), (R) => -Math.PI / 2 + (R() - 0.5) * 1.2);
      strokes(x, N, R, 900, 4, 9, 1.2, 2, (R) => hsl(jit(R, h - 6, 6), s + 8, l + 16, 0.7), (R) => -Math.PI / 2 + (R() - 0.5) * 0.9);
      if (flowers) for (let i = 0; i < 260; i++) { const px = R() * N, py = R() * N, c = flowers[Math.floor(R() * flowers.length)]; x.fillStyle = c; x.beginPath(); x.arc(px, py, 1.6 + R() * 1.8, 0, TAU); x.fill(); x.fillStyle = 'rgba(255,240,150,.9)'; x.beginPath(); x.arc(px, py, 0.8, 0, TAU); x.fill(); }
    };
    switch (kind) {
      case 'grass':
        if (variant === 'lush') grass(98, 52, 40);
        else if (variant === 'flowers') grass(92, 55, 43, ['#fff6f0', '#ffd84a', '#ff8ab8', '#b98aff', '#ffffff']);
        else if (variant === 'dusk') grass(150, 30, 21);
        else if (variant === 'dry') grass(52, 38, 40);
        else if (variant === 'jungle') grass(112, 48, 25);
        break;
      case 'dirt': {
        const base = variant === 'leaves' ? [28, 30, 22] : variant === 'basalt' ? [18, 12, 32] : variant === 'mud' ? [30, 28, 28] : [34, 38, 47];
        x.fillStyle = hsl(...base); x.fillRect(0, 0, N, N);
        blotches(x, N, R, 90, 15, 70, (R) => hsl(jit(R, base[0], 6), base[1], jit(R, base[2], 8), 0.4));
        strokes(x, N, R, 500, 6, 20, 2, 5, (R) => hsl(base[0], base[1], jit(R, base[2] - 6, 4), 0.25), (R) => (R() - 0.5) * 0.4);
        pebbles(x, N, R, variant === 'basalt' ? 140 : 220, 1.5, 6, (R) => hsl(jit(R, base[0], 8), base[1] * 0.6, jit(R, base[2] + 10, 10)));
        if (variant === 'leaves') for (let i = 0; i < 420; i++) { const px = R() * N, py = R() * N; x.fillStyle = hsl(jit(R, 25, 18), 60, jit(R, 30, 10), 0.85); x.beginPath(); x.ellipse(px, py, 4 + R() * 3, 2 + R() * 1.5, R() * 3, 0, TAU); x.fill(); }
        if (variant === 'path') strokes(x, N, R, 300, 4, 8, 1.2, 2, (R) => hsl(95, 40, jit(R, 38, 8), 0.5), (R) => -Math.PI / 2 + (R() - 0.5) * 1.2);
        break;
      }
      case 'cobble':
        stones(x, N, R, 9, '#6a5e4e', (R) => hsl(jit(R, 35, 12), jit(R, 14, 6), jit(R, 60, 9)), 0.42, 0.12);
        blotches(x, N, R, 30, 30, 80, (R) => (R() < 0.5 ? 'rgba(60,50,30,0.18)' : 'rgba(255,250,230,0.12)'));
        break;
      case 'rock': {
        const base = variant === 'mossy' ? [150, 8, 30] : variant === 'dark' ? [15, 10, 20] : variant === 'frost' ? [210, 16, 55] : variant === 'warm' ? [30, 18, 45] : [40, 6, 50];
        x.fillStyle = hsl(...base); x.fillRect(0, 0, N, N);
        for (let i = 0; i < 140; i++) { // angular facets
          const px = R() * N, py = R() * N, r = 14 + R() * 38, k = 3 + Math.floor(R() * 3), a0 = R() * TAU, c = hsl(jit(R, base[0], 6), base[1], jit(R, base[2], 10), 0.55);
          wrapDo(N, px, py, r, (X, Y) => { x.fillStyle = c; x.beginPath(); for (let j = 0; j < k; j++) { const a = a0 + j / k * TAU + (R() - 0.5) * 0.6; x.lineTo(X + Math.cos(a) * r, Y + Math.sin(a) * r * 0.7); } x.closePath(); x.fill(); });
        }
        cracks(x, N, R, 40, 70, hsl(base[0], base[1], base[2] - 18, 0.8), 1.6);
        cracks(x, N, R, 30, 50, hsl(base[0], base[1], base[2] + 18, 0.5), 1);
        if (variant === 'mossy') blotches(x, N, R, 40, 10, 40, (R) => hsl(jit(R, 120, 15), 45, 28, 0.55));
        if (variant === 'frost') blotches(x, N, R, 40, 10, 40, () => 'rgba(240,250,255,0.5)');
        break;
      }
      case 'moss':
        x.fillStyle = hsl(140, 35, 18); x.fillRect(0, 0, N, N);
        blotches(x, N, R, 120, 8, 40, (R) => hsl(jit(R, 135, 20), 40, jit(R, 22, 8), 0.5));
        for (let i = 0; i < 160; i++) { x.fillStyle = R() < 0.5 ? 'rgba(170,255,200,.8)' : 'rgba(200,170,255,.7)'; x.beginPath(); x.arc(R() * N, R() * N, 1 + R() * 1.5, 0, TAU); x.fill(); }
        break;
      case 'ash':
        x.fillStyle = hsl(15, 8, 26); x.fillRect(0, 0, N, N);
        blotches(x, N, R, 90, 20, 80, (R) => hsl(jit(R, 20, 10), 8, jit(R, 30, 10), 0.4));
        strokes(x, N, R, 700, 8, 30, 2, 6, (R) => hsl(20, 6, jit(R, 40, 8), 0.18), () => 0.2);
        blotches(x, N, R, 26, 25, 70, (R) => (R() < 0.5 ? hsl(jit(R, 18, 8), 38, 30, 0.35) : hsl(40, 25, 42, 0.25)));
        cracks(x, N, R, 18, 60, 'rgba(20,10,8,0.45)', 1.5);
        pebbles(x, N, R, 160, 1.5, 5, (R) => hsl(10, 8, jit(R, 18, 6)));
        for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(255,${120 + R() * 80 | 0},40,${0.5 + R() * 0.5})`; x.beginPath(); x.arc(R() * N, R() * N, 0.8 + R(), 0, TAU); x.fill(); }
        break;
      case 'lava': { // basalt with glowing crack network (also used as emissive)
        x.fillStyle = '#1c1210'; x.fillRect(0, 0, N, N);
        blotches(x, N, R, 50, 20, 60, () => 'rgba(60,30,20,0.4)');
        cracks(x, N, R, 34, 150, 'rgba(255,90,10,0.55)', 9);
        cracks(x, N, R, 34, 150, 'rgba(255,150,30,0.9)', 4);
        cracks(x, N, R, 50, 80, 'rgba(255,220,120,0.9)', 1.6);
        break;
      }
      case 'snow':
        if (variant === 'packed') { x.fillStyle = hsl(205, 30, 80); x.fillRect(0, 0, N, N); blotches(x, N, R, 80, 15, 60, (R) => hsl(210, 30, jit(R, 74, 8), 0.4)); strokes(x, N, R, 300, 20, 60, 3, 6, () => 'rgba(150,170,195,0.25)', (R) => (R() - 0.5) * 0.2); pebbles(x, N, R, 60, 1.5, 4, () => hsl(210, 10, 50), 0.15); }
        else { x.fillStyle = hsl(205, 40, 92); x.fillRect(0, 0, N, N); blotches(x, N, R, 110, 20, 90, (R) => (R() < 0.6 ? hsl(212, 45, jit(R, 82, 6), 0.35) : 'rgba(255,255,255,0.5)')); strokes(x, N, R, 400, 15, 50, 2, 5, () => 'rgba(170,195,225,0.22)', (R) => 0.2 + (R() - 0.5) * 0.4); }
        for (let i = 0; i < 260; i++) { x.fillStyle = 'rgba(255,255,255,0.95)'; x.fillRect(R() * N, R() * N, 1.5, 1.5); }
        break;
      case 'ice':
        x.fillStyle = hsl(195, 55, 72); x.fillRect(0, 0, N, N);
        blotches(x, N, R, 60, 30, 100, (R) => (R() < 0.5 ? hsl(205, 60, 55, 0.4) : 'rgba(235,250,255,0.4)'));
        cracks(x, N, R, 40, 120, 'rgba(255,255,255,0.75)', 1.6);
        cracks(x, N, R, 30, 80, 'rgba(90,150,200,0.5)', 1);
        break;
      case 'sand': { // beach / dune sand: wind ripples, pebbles, shell flecks; 'glass' variant glints with fused glass
        const dune = variant === 'dune' || variant === 'glass', base = dune ? [38, 52, 66] : [42, 40, 70];
        x.fillStyle = hsl(...base); x.fillRect(0, 0, N, N);
        blotches(x, N, R, 70, 25, 90, (R) => hsl(jit(R, base[0], 5), base[1], jit(R, base[2], 7), 0.35));
        strokes(x, N, R, 900, 18, 46, 1.5, 3, (R) => hsl(base[0], base[1] - 8, jit(R, base[2] - 12, 4), 0.35), (R) => 0.15 + (R() - 0.5) * 0.25);
        strokes(x, N, R, 600, 14, 36, 1, 2, (R) => hsl(base[0], base[1], base[2] + 12, 0.45), (R) => 0.15 + (R() - 0.5) * 0.25);
        pebbles(x, N, R, dune ? 50 : 140, 1.2, 3.5, (R) => hsl(jit(R, 30, 12), 18, jit(R, 55, 15)), 0.25);
        if (!dune) for (let i = 0; i < 70; i++) { x.fillStyle = R() < 0.5 ? 'rgba(255,245,235,0.85)' : 'rgba(240,170,150,0.7)'; x.beginPath(); x.ellipse(R() * N, R() * N, 2 + R() * 2, 1.2 + R(), R() * 3, 0, TAU); x.fill(); }
        if (variant === 'glass') for (let i = 0; i < 160; i++) { const px = R() * N, py = R() * N, r = 2 + R() * 6, k = R() < 0.5 ? 'rgba(150,240,235,0.75)' : 'rgba(255,220,150,0.7)'; x.fillStyle = k; x.beginPath(); x.moveTo(px, py - r); x.lineTo(px + r * 0.5, py); x.lineTo(px, py + r * 0.6); x.lineTo(px - r * 0.45, py); x.closePath(); x.fill(); x.fillStyle = 'rgba(255,255,255,0.9)'; x.fillRect(px - 0.6, py - r * 0.5, 1.2, 1.2); }
        break;
      }
      case 'void': { // ashen basalt split by violet rift-light (also used as emissive)
        x.fillStyle = '#1a1420'; x.fillRect(0, 0, N, N);
        blotches(x, N, R, 50, 20, 60, () => 'rgba(70,40,90,0.35)');
        cracks(x, N, R, 30, 150, 'rgba(150,60,255,0.5)', 9);
        cracks(x, N, R, 30, 150, 'rgba(200,120,255,0.9)', 3.5);
        cracks(x, N, R, 46, 80, 'rgba(255,200,255,0.9)', 1.4);
        break;
      }
      case 'scorched':
        x.fillStyle = hsl(20, 18, 16); x.fillRect(0, 0, N, N);
        blotches(x, N, R, 90, 15, 70, (R) => hsl(jit(R, 25, 10), 20, jit(R, 20, 8), 0.45));
        strokes(x, N, R, 900, 4, 9, 1.2, 2.2, (R) => hsl(40, 20, jit(R, 22, 8), 0.6), (R) => -Math.PI / 2 + (R() - 0.5) * 1.6);
        for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(255,110,30,0.6)'; x.beginPath(); x.arc(R() * N, R() * N, 1, 0, TAU); x.fill(); }
        break;
    }
  });
}
// ---- building / prop textures ----
function propTex(name) {
  return canvasTex('p:' + name, 256, (x, N, R) => {
    switch (name) {
      case 'plaster':
        x.fillStyle = '#f2ead8'; x.fillRect(0, 0, N, N);
        blotches(x, N, R, 40, 10, 50, (R) => (R() < 0.5 ? 'rgba(200,180,140,0.22)' : 'rgba(255,255,255,0.3)'));
        cracks(x, N, R, 6, 40, 'rgba(120,100,70,0.35)', 1);
        for (let i = 0; i < 3; i++) { const px = R() * N, py = R() * N; for (let k = 0; k < 4; k++) { x.fillStyle = 'rgba(160,90,60,0.35)'; x.fillRect(px + (k % 2) * 12, py + k * 7, 11, 6); } }
        break;
      case 'wood':
        x.fillStyle = '#8a6440'; x.fillRect(0, 0, N, N);
        for (let i = 0; i < 4; i++) { x.fillStyle = hsl(jit(R, 28, 5), 40, jit(R, 36, 6)); x.fillRect(0, i * 64 + 2, N, 61); }
        strokes(x, N, R, 260, 30, 120, 1, 2.5, (R) => hsl(25, 40, jit(R, 26, 8), 0.5), (R) => (R() - 0.5) * 0.05);
        for (let i = 0; i < 4; i++) { x.fillStyle = 'rgba(30,18,8,0.6)'; x.fillRect(0, i * 64, N, 2.5); }
        for (let i = 0; i < 5; i++) { x.strokeStyle = 'rgba(40,25,10,0.5)'; x.lineWidth = 1.5; x.beginPath(); x.ellipse(R() * N, R() * N, 6, 3, 0, 0, TAU); x.stroke(); }
        break;
      case 'planks':
        x.fillStyle = '#6a4a2c'; x.fillRect(0, 0, N, N);
        for (let i = 0; i < 6; i++) { x.fillStyle = hsl(jit(R, 26, 5), 38, jit(R, 32, 6)); x.fillRect(i * (N / 6) + 2, 0, N / 6 - 3, N); }
        strokes(x, N, R, 200, 40, 120, 1, 2, (R) => hsl(25, 40, jit(R, 22, 6), 0.45), () => Math.PI / 2 + (R() - 0.5) * 0.04);
        break;
      case 'shingle':
        x.fillStyle = '#5a5a5a'; x.fillRect(0, 0, N, N);
        for (let row = 0; row < 8; row++) for (let k = -1; k < 9; k++) {
          const X = k * 32 + (row % 2) * 16, Y = row * 32, l = jit(R, 78, 9);
          const g = x.createLinearGradient(0, Y, 0, Y + 34); g.addColorStop(0, hsl(0, 0, l - 22)); g.addColorStop(0.35, hsl(0, 0, l)); g.addColorStop(1, hsl(0, 0, l - 8));
          x.fillStyle = g; x.beginPath(); x.moveTo(X + 1, Y); x.lineTo(X + 31, Y); x.lineTo(X + 31, Y + 24); x.quadraticCurveTo(X + 16, Y + 38, X + 1, Y + 24); x.closePath(); x.fill();
          x.strokeStyle = 'rgba(0,0,0,0.35)'; x.lineWidth = 1.5; x.stroke();
        }
        break;
      case 'stone': // foundation / wall blocks
        stones(x, N, R, 6, '#4a4640', (R) => hsl(jit(R, 35, 15), 8, jit(R, 58, 10)), 0.25, 0.1);
        blotches(x, N, R, 20, 10, 40, () => 'rgba(80,110,50,0.22)');
        break;
      case 'brickMoss': case 'brickSoot': case 'brickFrost': case 'brickWar': {
        const base = name === 'brickMoss' ? [70, 7, 47] : name === 'brickSoot' ? [12, 30, 40] : name === 'brickFrost' ? [210, 20, 62] : [32, 22, 55];
        x.fillStyle = hsl(base[0], base[1], base[2] - 26); x.fillRect(0, 0, N, N);
        const rows = 8, bh = N / rows;
        for (let r = 0; r < rows; r++) for (let k = -1; k < 5; k++) {
          const bw = N / 4, X = k * bw + (r % 2) * bw / 2 + 2, Y = r * bh + 2, l = jit(R, base[2], 9), w = bw - 4, h = bh - 4;
          x.fillStyle = hsl(jit(R, base[0], 8), base[1], l); rr(x, X, Y, w, h, 3); x.fill();
          x.fillStyle = 'rgba(255,255,255,0.18)'; x.fillRect(X + 2, Y + 1, w - 4, 3);
          x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(X + 2, Y + h - 4, w - 4, 3);
          if (R() < 0.3) { x.strokeStyle = 'rgba(0,0,0,0.3)'; x.lineWidth = 1; x.beginPath(); x.moveTo(X + R() * w, Y); x.lineTo(X + R() * w, Y + h); x.stroke(); }
        }
        if (name === 'brickMoss') { blotches(x, N, R, 26, 8, 30, (R) => hsl(jit(R, 105, 15), 50, 30, 0.6)); for (let i = 0; i < 18; i++) { const px = R() * N; x.fillStyle = hsl(110, 45, 30, 0.7); x.fillRect(px, 0, 3 + R() * 4, 20 + R() * 60); } }
        if (name === 'brickSoot') blotches(x, N, R, 30, 15, 50, () => 'rgba(10,5,5,0.4)');
        if (name === 'brickFrost') { blotches(x, N, R, 30, 10, 40, () => 'rgba(240,250,255,0.45)'); for (let i = 0; i < 60; i++) { x.fillStyle = 'rgba(255,255,255,.9)'; x.fillRect(R() * N, R() * N, 2, 2); } }
        break;
      }
      case 'flagMoss': case 'flagSoot': case 'flagFrost': {
        const base = name === 'flagMoss' ? [55, 6, 42] : name === 'flagSoot' ? [15, 18, 30] : [205, 25, 62];
        x.fillStyle = hsl(base[0], base[1], base[2] - 20); x.fillRect(0, 0, N, N);
        // rows of uneven slabs
        let y = 0; while (y < N) { const h = 42 + R() * 22 | 0, hh = Math.min(h, N - y); let X = -R() * 40; while (X < N) { const w = 50 + R() * 50; const l = jit(R, base[2], 8); x.fillStyle = hsl(jit(R, base[0], 6), base[1], l); rr(x, X + 2, y + 2, w - 4, hh - 4, 5); x.fill(); x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(X + 4, y + 3, w - 8, 3); X += w; } y += h; }
        cracks(x, N, R, 14, 40, 'rgba(0,0,0,0.35)', 1.2);
        if (name === 'flagMoss') blotches(x, N, R, 30, 6, 26, (R) => hsl(jit(R, 110, 10), 45, 28, 0.55));
        if (name === 'flagSoot') { blotches(x, N, R, 20, 10, 40, () => 'rgba(0,0,0,0.35)'); cracks(x, N, R, 6, 60, 'rgba(255,100,20,0.6)', 1.5); }
        if (name === 'flagFrost') { blotches(x, N, R, 30, 10, 40, () => 'rgba(255,255,255,0.4)'); cracks(x, N, R, 10, 50, 'rgba(255,255,255,0.6)', 1); }
        break;
      }
      case 'water':
        x.fillStyle = '#3d8fc8'; x.fillRect(0, 0, N, N);
        blotches(x, N, R, 30, 20, 60, (R) => (R() < 0.5 ? 'rgba(30,90,160,0.5)' : 'rgba(110,200,240,0.4)'));
        x.lineCap = 'round';
        for (let i = 0; i < 70; i++) { const px = R() * N, py = R() * N, w = 8 + R() * 22; x.strokeStyle = `rgba(230,250,255,${0.35 + R() * 0.4})`; x.lineWidth = 1.5 + R() * 1.5; wrapDo(N, px, py, w, (X, Y) => { x.beginPath(); x.moveTo(X - w, Y); x.quadraticCurveTo(X, Y - 4, X + w, Y); x.stroke(); }); }
        break;
      case 'lavaflow':
        x.fillStyle = '#c42a00'; x.fillRect(0, 0, N, N);
        blotches(x, N, R, 40, 15, 50, (R) => (R() < 0.5 ? 'rgba(255,190,40,0.8)' : 'rgba(255,110,0,0.7)'));
        for (let i = 0; i < 26; i++) { const px = R() * N, py = R() * N, r = 6 + R() * 16; wrapDo(N, px, py, r, (X, Y) => { x.fillStyle = 'rgba(40,10,5,0.85)'; x.beginPath(); for (let j = 0; j < 6; j++) { const a = j / 6 * TAU + R() * 0.5; x.lineTo(X + Math.cos(a) * r, Y + Math.sin(a) * r * 0.7); } x.closePath(); x.fill(); }); }
        strokes(x, N, R, 80, 10, 30, 1.5, 3, () => 'rgba(255,240,160,0.8)', (R) => R() * TAU);
        break;
      case 'canvas':
        x.fillStyle = '#e6d8b4'; x.fillRect(0, 0, N, N);
        for (let i = 0; i < N; i += 3) { x.fillStyle = `rgba(120,100,60,${0.05 + R() * 0.06})`; x.fillRect(i, 0, 1, N); x.fillRect(0, i, N, 1); }
        blotches(x, N, R, 14, 15, 50, () => 'rgba(140,110,70,0.18)');
        for (let i = 0; i < 3; i++) { x.fillStyle = hsl(jit(R, 35, 10), 30, 60); x.fillRect(R() * N, R() * N, 30, 26); }
        break;
      case 'bark':
        x.fillStyle = '#5a3e28'; x.fillRect(0, 0, N, N);
        strokes(x, N, R, 300, 20, 70, 2, 5, (R) => hsl(25, 35, jit(R, 22, 8), 0.6), () => Math.PI / 2 + (R() - 0.5) * 0.15);
        break;
      case 'iron':
        x.fillStyle = '#3c3c44'; x.fillRect(0, 0, N, N);
        blotches(x, N, R, 30, 10, 40, (R) => (R() < 0.5 ? 'rgba(90,60,40,0.35)' : 'rgba(150,150,170,0.2)'));
        for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(0,0,0,0.5)'; x.beginPath(); x.arc(R() * N, R() * N, 2, 0, TAU); x.fill(); }
        break;
    }
  });
}
// atlas of shop signs: anvil | gem | potion | chest | compass
function signAtlas() {
  return canvasTex('signs', 640, (x, N, R, H) => {
    for (let i = 0; i < 5; i++) {
      const X = i * 128;
      x.fillStyle = '#7a5230'; rr(x, X + 4, 4, 120, 120, 14); x.fill();
      x.fillStyle = '#a0703e'; rr(x, X + 12, 12, 104, 104, 10); x.fill();
      for (let k = 0; k < 5; k++) { x.fillStyle = 'rgba(70,40,20,0.25)'; x.fillRect(X + 12, 20 + k * 20, 104, 2); }
      x.save(); x.translate(X + 64, 64); x.lineJoin = 'round'; x.lineWidth = 5; x.strokeStyle = '#2a1a10';
      if (i === 0) { x.fillStyle = '#4a4e58'; x.beginPath(); x.moveTo(-38, -14); x.lineTo(30, -14); x.quadraticCurveTo(44, -12, 46, -2); x.lineTo(14, 2); x.lineTo(10, 14); x.lineTo(22, 30); x.lineTo(-22, 30); x.lineTo(-12, 14); x.lineTo(-16, 2); x.lineTo(-38, -2); x.closePath(); x.fill(); x.stroke(); x.fillStyle = '#8a94a8'; x.fillRect(-34, -12, 60, 5); }
      if (i === 1) { x.fillStyle = '#3ad0ff'; x.beginPath(); x.moveTo(0, 38); x.lineTo(-36, -6); x.lineTo(-20, -30); x.lineTo(20, -30); x.lineTo(36, -6); x.closePath(); x.fill(); x.stroke(); x.fillStyle = '#b8f2ff'; x.beginPath(); x.moveTo(-20, -30); x.lineTo(-8, -6); x.lineTo(8, -6); x.lineTo(20, -30); x.closePath(); x.fill(); x.beginPath(); x.moveTo(-36, -6); x.lineTo(36, -6); x.stroke(); }
      if (i === 2) { x.fillStyle = '#e8364a'; x.beginPath(); x.arc(0, 12, 28, 0, TAU); x.fill(); x.stroke(); x.fillStyle = '#d8e8f0'; x.fillRect(-9, -36, 18, 24); x.strokeRect(-9, -36, 18, 24); x.fillStyle = '#8a5a30'; x.fillRect(-11, -44, 22, 9); x.fillStyle = 'rgba(255,255,255,.7)'; x.beginPath(); x.arc(-10, 4, 7, 0, TAU); x.fill(); }
      if (i === 3) { x.fillStyle = '#8a4a20'; x.fillRect(-36, -10, 72, 42); x.strokeRect(-36, -10, 72, 42); x.beginPath(); x.moveTo(-36, -10); x.quadraticCurveTo(0, -42, 36, -10); x.closePath(); x.fill(); x.stroke(); x.fillStyle = '#ffd040'; x.fillRect(-6, -14, 12, 16); x.fillRect(-36, 4, 72, 6); }
      if (i === 4) { x.fillStyle = '#f0e0b0'; x.beginPath(); x.arc(0, 0, 36, 0, TAU); x.fill(); x.stroke(); x.fillStyle = '#d83a2a'; x.beginPath(); x.moveTo(0, -32); x.lineTo(9, 0); x.lineTo(-9, 0); x.closePath(); x.fill(); x.fillStyle = '#3a4a6a'; x.beginPath(); x.moveTo(0, 32); x.lineTo(9, 0); x.lineTo(-9, 0); x.closePath(); x.fill(); }
      x.restore();
    }
  }, { h: 128, clamp: true });
}
function bannerTex(kind) { // emblem banners: 'ember' (red/gold), 'blue', 'barrow', 'forge', 'frost'
  return canvasTex('banner:' + kind, 128, (x, N, R, H) => {
    const cols = { ember: ['#a8222a', '#ffcc4a'], blue: ['#24488a', '#e8e8f0'], barrow: ['#2a4a2a', '#9aff7a'], forge: ['#4a1a10', '#ff8a2a'], frost: ['#2a4a6a', '#bfeaff'], bandit: ['#3a2048', '#d8d0e0'], gnoll: ['#6a2e14', '#e8d8b0'] }[kind];
    x.fillStyle = cols[0]; x.fillRect(0, 0, N, H);
    x.fillStyle = 'rgba(0,0,0,0.2)'; for (let i = 0; i < N; i += 16) x.fillRect(i, 0, 3, H);
    x.fillStyle = cols[1]; x.fillRect(0, 8, N, 6); x.fillRect(0, H - 30, N, 5);
    // swallowtail
    x.clearRect(0, H - 22, N, 22); x.fillStyle = cols[0]; x.beginPath(); x.moveTo(0, H - 22); x.lineTo(N, H - 22); x.lineTo(N, H); x.lineTo(N / 2, H - 22); x.lineTo(0, H); x.closePath(); x.fill();
    x.fillStyle = cols[1]; x.save(); x.translate(N / 2, H * 0.42);
    if (kind === 'ember' || kind === 'forge') { x.beginPath(); x.moveTo(0, -38); x.quadraticCurveTo(26, -6, 16, 22); x.quadraticCurveTo(8, 34, 0, 34); x.quadraticCurveTo(-8, 34, -16, 22); x.quadraticCurveTo(-26, -6, 0, -38); x.fill(); x.fillStyle = cols[0]; x.beginPath(); x.moveTo(0, -6); x.quadraticCurveTo(10, 10, 5, 24); x.lineTo(-5, 24); x.quadraticCurveTo(-10, 10, 0, -6); x.fill(); }
    else if (kind === 'blue') { x.beginPath(); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU - Math.PI / 2, r = i % 2 ? 14 : 34; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); x.fill(); }
    else if (kind === 'barrow') { x.beginPath(); x.arc(0, -6, 24, 0, TAU); x.fill(); x.fillStyle = cols[0]; x.beginPath(); x.arc(-9, -9, 6, 0, TAU); x.arc(9, -9, 6, 0, TAU); x.fill(); x.fillRect(-12, 10, 24, 12); }
    else { x.lineWidth = 6; x.strokeStyle = cols[1]; for (let i = 0; i < 3; i++) { x.rotate(Math.PI / 3); x.beginPath(); x.moveTo(-30, 0); x.lineTo(30, 0); x.stroke(); } }
    x.restore();
  }, { h: 256, clamp: true });
}
function runeTex() {
  return canvasTex('rune', 256, (x, N, R) => {
    x.clearRect(0, 0, N, N); x.translate(N / 2, N / 2); x.strokeStyle = 'rgba(255,255,255,0.95)'; x.fillStyle = 'rgba(255,255,255,0.9)';
    x.lineWidth = 5; x.beginPath(); x.arc(0, 0, 118, 0, TAU); x.stroke(); x.lineWidth = 2.5; x.beginPath(); x.arc(0, 0, 100, 0, TAU); x.stroke(); x.beginPath(); x.arc(0, 0, 56, 0, TAU); x.stroke();
    x.font = 'bold 18px serif'; x.textAlign = 'center'; const gl = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒ';
    for (let i = 0; i < 18; i++) { x.save(); x.rotate(i / 18 * TAU); x.fillText(gl[i], 0, -103); x.restore(); }
    x.lineWidth = 2; x.beginPath(); for (let i = 0; i <= 6; i++) { const a = i * 2 / 6 * TAU * 1.0 - Math.PI / 2; const p = [Math.cos(a * 1) * 96, Math.sin(a * 1) * 96]; i ? x.lineTo(...p) : x.moveTo(...p); } x.stroke();
    x.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; x.moveTo(Math.cos(a) * 56, Math.sin(a) * 56); x.lineTo(Math.cos(a + Math.PI * 2 / 3) * 96 * 0 + Math.cos(a) * 96, Math.sin(a) * 96); } x.stroke();
  }, { clamp: true });
}

// =====================================================================
// materials
// =====================================================================
const vegRamp = (() => { const d = new Uint8Array([120, 120, 120, 255, 185, 185, 185, 255, 232, 232, 232, 255, 255, 255, 255, 255]); const t = new THREE.DataTexture(d, 4, 1); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
const myMats = new Map();
// ---- camera occlusion: each occluder owns an id; its fade (0..1) lives in a 2048x1 texture read by every world material.
// Faded fragments are screen-door dithered (discard), so there is no transparency sorting and no material swapping.
const OCC_N = 2048;
const OCC = { data: new Uint8Array(OCC_N * 4).fill(255), list: [], next: 1, alpha: new Float32Array(OCC_N).fill(1), last: 0 };
OCC.tex = new THREE.DataTexture(OCC.data, OCC_N, 1, THREE.RGBAFormat); OCC.tex.minFilter = OCC.tex.magFilter = THREE.NearestFilter; OCC.tex.needsUpdate = true;
const OCC_U = { value: OCC.tex };
// occluder footprints for instanced species: centre height (h) and radius (r) per unit scale, min scale to qualify
const OC = { pine: { h: 3.6, r: 2.1 }, round: { h: 4.3, r: 2.4 }, birch: { h: 5, r: 1.6 }, gloom: { h: 4.6, r: 2.5 }, dead: { h: 2.8, r: 1.7 }, mush: { h: 2.4, r: 1.7 }, basalt: { h: 1.8, r: 1.6 }, rock: { h: 0.5, r: 1.1, min: 1.3 }, cluster: { h: 0.6, r: 1.3, min: 1.1 }, crystal: { h: 1.1, r: 1.0, min: 1.0 } };
function occReset() { OCC.data.fill(255); OCC.alpha.fill(1); OCC.tex.needsUpdate = true; OCC.list = []; OCC.next = 1; }
function occAdd(x, y, z, r) { if (OCC.next >= OCC_N) return 0; const id = OCC.next++; OCC.list.push({ id, x, y, z, r }); return id; }
// ---- navigation colliders: world.obstacles (circles) is what the hero collides with; boxes/polylines describe exact
// footprints and are always covered by circles that were pushed into obstacles at the same time.
const NAVX = { boxes: [], lines: [] };
function navBox(obstacles, x, z, w, d, rot, kind) {
  NAVX.boxes.push({ x, z, w, d, rot, kind });
  // grid of circles, each circumscribing a <=3.3 m cell: the box is fully covered, overshoot at the edges <= ~0.7 m
  const n = Math.max(1, Math.ceil(w / 3.3)), m = Math.max(1, Math.ceil(d / 3.3)), cw = w / n, cd = d / m, r = Math.hypot(cw, cd) / 2 + 0.02, c = Math.cos(rot), s = Math.sin(rot);
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const lx = -w / 2 + (i + 0.5) * cw, lz = -d / 2 + (j + 0.5) * cd; obstacles.push({ x: x + lx * c + lz * s, z: z - lx * s + lz * c, r, kind }); }
}
// circles along the line, spaced <= step: gaps stay narrower than the hero (0.9 m), so the line is impassable
function navLine(obstacles, pts, width, kind, closed = false, step = 1.2) {
  NAVX.lines.push({ points: pts.map((p) => [+p[0].toFixed(2), +p[1].toFixed(2)]), width, closed, kind });
  const segs = closed ? pts.length : pts.length - 1, r = width / 2 + 0.05;
  let carry = 0;
  for (let i = 0; i < segs; i++) { const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], L = Math.hypot(bx - ax, bz - az); let t = carry; while (t < L) { obstacles.push({ x: ax + (bx - ax) * t / L, z: az + (bz - az) * t / L, r, kind }); t += step; } carry = t - L; }
  if (!closed) { const [x, z] = pts[pts.length - 1]; obstacles.push({ x, z, r, kind }); }
}
function occPatch(sh) {
  sh.uniforms.uOccTex = OCC_U;
  sh.vertexShader = 'attribute float aOcc; uniform sampler2D uOccTex; varying float vOccFade;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vOccFade = aOcc > 0.5 ? texelFetch(uOccTex, ivec2(int(aOcc + 0.5), 0), 0).r : 1.0;');
  sh.fragmentShader = 'varying float vOccFade;\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (vOccFade < 0.995) { float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (ign > vOccFade) discard; }');
}
// install onBeforeCompile = (material-specific patch) + occlusion patch
function finishMat(m, key, patch) {
  if (patch) m.userData.patched = true; // sway / cloth / noflip: never baked into a shared bucket
  m.onBeforeCompile = (sh) => { patch?.(sh); occPatch(sh); };
  m.customProgramCacheKey = () => key + '|occ';
  return m;
}
const NOFLIP = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);'); };
function texMat(texName, color = 0xffffff, o = {}) {
  const key = 'T' + texName + color + JSON.stringify(o);
  if (!myMats.has(key)) {
    const map = texName ? (texName.startsWith('g:') ? groundTex(texName.slice(2)) : propTex(texName)) : null;
    const m = new THREE.MeshToonMaterial({ color, map, gradientMap: vegRamp });
    if (o.emissive) { m.emissive = C(o.emissive); m.emissiveIntensity = o.ei ?? 0.6; }
    if (o.side) m.side = o.side;
    finishMat(m, 'tm');
    myMats.set(key, m);
  }
  return myMats.get(key);
}
// vertex-coloured toon material with optional wind sway (used by instanced vegetation)
function vcMat(key, o = {}) {
  const k = 'V' + key;
  if (myMats.has(k)) return myMats.get(k);
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: vegRamp, side: o.side ?? THREE.FrontSide });
  if (o.emissive) { m.emissive = C(o.emissive); m.emissiveIntensity = o.ei ?? 0.6; }
  if (o.sway) addSway(m, o.sway, o.swayMin ?? 1.5, o.side === THREE.DoubleSide);
  else if (o.side === THREE.DoubleSide) finishMat(m, 'noflip', NOFLIP);
  else finishMat(m, 'vc');
  myMats.set(k, m);
  return m;
}
function addSway(m, amp, minY, noFlip) {
  finishMat(m, 'sway' + amp + minY + !!noFlip, (sh) => {
    if (noFlip) NOFLIP(sh);
    sh.uniforms.uTime = U.time;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
      #else
        vec3 ip = (modelMatrix * vec4(transformed, 1.0)).xyz * 0.3;
      #endif
      float hgt = max(position.y - ${minY.toFixed(2)}, 0.0);
      float sw = sin(uTime * 1.3 + ip.x * 0.21 + ip.z * 0.17) * 0.7 + sin(uTime * 2.7 + ip.x * 0.5) * 0.3;
      transformed.x += sw * hgt * ${amp.toFixed(3)};
      transformed.z += cos(uTime * 1.1 + ip.z * 0.19) * hgt * ${(amp * 0.6).toFixed(3)};`);
  });
}
const glowMats = {};
function glowPoints(list, size = 2.2, opacity = 0.9) { // list of [x,y,z,color]
  if (!list.length) return null;
  const g = new THREE.BufferGeometry(), p = new Float32Array(list.length * 3), c = new Float32Array(list.length * 3), col = new THREE.Color();
  list.forEach(([x, y, z, cc], i) => { p.set([x, y, z], i * 3); col.set(cc); c.set([col.r, col.g, col.b], i * 3); });
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  const k = size + ':' + opacity;
  const m = glowMats[k] || (glowMats[k] = new THREE.PointsMaterial({ size, map: glowSprite(), vertexColors: true, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
  m.userData.base = opacity;
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.userData.dyn = true;
  return pts;
}

// =====================================================================
// geometry helpers
// =====================================================================
// vertex-colour geometry builder: add(geo, colour|fn(p,n,c), matrix)
function VB() {
  const P = [], N = [], Cc = [], v = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color();
  return {
    add(geo, col, mtx, keepNormals = true) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      if (mtx) g.applyMatrix4(mtx);
      if (!keepNormals || !g.attributes.normal) g.computeVertexNormals();
      const pa = g.attributes.position, na = g.attributes.normal;
      for (let i = 0; i < pa.count; i++) {
        v.fromBufferAttribute(pa, i); n.fromBufferAttribute(na, i);
        if (typeof col === 'function') col(v, n, c); else c.copy(col);
        P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); Cc.push(c.r, c.g, c.b);
      }
      g.dispose(); geo.dispose();
      return this;
    },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));
      g.computeBoundingSphere(); return g;
    },
  };
}
// lumpy foliage blob with smooth "puffy" normals
function blobGeo(r, detail, seed, amp = 0.16, sy = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, nrm = g.attributes.normal, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const f = 1 + amp * n3(v.x * 2.2, v.y * 2.2, v.z * 2.2, seed);
    nrm.setXYZ(i, v.x, v.y, v.z);
    p.setXYZ(i, v.x * r * f, v.y * r * f * sy, v.z * r * f);
  }
  return g;
}
function rockGeo(r, seed, sy = 0.65, detail = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const f = 1 + 0.28 * n3(v.x * 1.6, v.y * 1.6, v.z * 1.6, seed);
    p.setXYZ(i, v.x * r * f, Math.max(-0.25, v.y) * r * f * sy, v.z * r * f);
  }
  g.computeVertexNormals(); // non-indexed -> faceted
  return g;
}
// box with UVs scaled to world size (ts = metres per texture repeat)
function boxT(w, h, d, ts = 2) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / ts, uv.getY(i) * dims[f][1] / ts); }
  return g;
}
function planarUV(g, s, ox = 0, oz = 0) { const p = g.attributes.position, uv = g.attributes.uv || new THREE.BufferAttribute(new Float32Array(p.count * 2), 2); for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + ox) * s, (p.getZ(i) + oz) * s); g.setAttribute('uv', uv); return g; }
function mk(geo, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { const m = new THREE.Mesh(geo, material); m.position.set(x, y, z); m.rotation.set(rx, ry, rz, 'YXZ'); m.castShadow = m.receiveShadow = true; return m; }
// grass tuft / fern / reed: blades radiating out, normals up so they light like the ground
function tuftGeo(R, blades, h, w, lean, colBase, colTip, segs = 2) {
  const P = [], Cc = [], cb = C(colBase), ct = C(colTip), tmp = new THREE.Color();
  for (let b = 0; b < blades; b++) {
    const a = b / blades * TAU + R() * 0.8, bh = h * (0.65 + R() * 0.55), ln = lean * (0.6 + R() * 0.7);
    const dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx, off = 0.03 + R() * 0.05;
    const pts = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, y = bh * t, bend = ln * bh * t * t, ww = w * (1 - t) * (s === segs ? 0 : 1);
      const cx = dx * (off + bend), cz = dz * (off + bend);
      pts.push([[cx - sx * ww / 2, y, cz - sz * ww / 2], [cx + sx * ww / 2, y, cz + sz * ww / 2], t]);
    }
    const push = (p, t) => { P.push(...p); tmp.copy(cb).lerp(ct, Math.pow(t, 0.8)); Cc.push(tmp.r, tmp.g, tmp.b); };
    for (let s = 0; s < segs; s++) {
      const [a0, b0, t0] = pts[s], [a1, b1, t1] = pts[s + 1];
      push(a0, t0); push(b0, t0); push(b1, t1);
      if (s < segs - 1) { push(a0, t0); push(b1, t1); push(a1, t1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(P.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));
  return g;
}
function flowerGeo(R, colors, n = 3) {
  const P = [], Cc = [], tmp = new THREE.Color();
  const tri = (a, b, c, col, cb = col) => { P.push(...a, ...b, ...c); tmp.set(cb); Cc.push(tmp.r, tmp.g, tmp.b); tmp.set(col); Cc.push(tmp.r, tmp.g, tmp.b, tmp.r, tmp.g, tmp.b); };
  for (let k = 0; k < n; k++) {
    const x = (R() - 0.5) * 0.5, z = (R() - 0.5) * 0.5, h = 0.3 + R() * 0.28, col = colors[k % colors.length], pr = 0.15 + R() * 0.06, a0 = R() * TAU;
    tri([x - 0.02, 0, z], [x + 0.02, 0, z], [x, h, z], 0x4a8a2a);
    for (let p = 0; p < 2; p++) { const a = a0 + p * Math.PI / 4; const c = Math.cos(a) * pr, s = Math.sin(a) * pr;
      tri([x + c, h, z + s], [x - s, h + 0.015, z + c], [x - c, h, z - s], col, 0xffe86a); tri([x - c, h, z - s], [x + s, h + 0.015, z - c], [x + c, h, z + s], col, 0xffe86a); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(P.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));
  return g;
}

// =====================================================================
// vegetation species (one merged vertex-coloured geometry each -> one InstancedMesh)
// =====================================================================
function foliageCol(dark, mid, light, yMin, yMax) {
  const d = C(dark), m = C(mid), l = C(light);
  return (p, n, c) => { const t = n.y * 0.5 + 0.5, hy = clamp01((p.y - yMin) / (yMax - yMin)); c.copy(d).lerp(m, smooth(0.15, 0.55, t)).lerp(l, smooth(0.62, 0.95, t) * 0.85); c.multiplyScalar(0.72 + 0.38 * hy); };
}
function barkCol(hex, k = 0.25) { const b = C(hex); return (p, n, c) => { c.copy(b).multiplyScalar(1 - k + k * (0.5 + 0.5 * Math.sin(Math.atan2(n.z, n.x) * 4 + p.y * 2))); }; }
const SPECIES = {
  round(pal, lo) {
    const b = VB(), bc = barkCol(pal.bark);
    b.add(new THREE.CylinderGeometry(0.2, 0.34, 3.4, lo ? 5 : 7, 1, lo), bc, M(0, 1.7, 0));
    const fc = foliageCol(pal.dark, pal.mid, pal.light, 2.4, 6.6);
    if (lo) { [[0, 4.5, 0, 2.05], [1.0, 3.9, 0.3, 1.45], [-0.9, 4.0, -0.5, 1.5], [0.2, 5.4, 0.1, 1.3]].forEach(([x, y, z, r], i) => b.add(blobGeo(r, 0, i * 1.7 + pal.seed, 0.12), fc, M(x, y, z))); return b.build(); }
    b.add(new THREE.ConeGeometry(0.6, 0.9, 7, 1, true), bc, M(0, 0.35, 0));
    b.add(new THREE.CylinderGeometry(0.06, 0.13, 1.5, 5, 1, true), bc, M(0.5, 2.9, 0, 0, 0, -0.9));
    b.add(new THREE.CylinderGeometry(0.06, 0.13, 1.4, 5, 1, true), bc, M(-0.45, 3.0, 0.2, 0.3, 0, 0.9));
    [[0, 4.5, 0, 1.8], [1.15, 3.85, 0.35, 1.25], [-1.05, 3.95, -0.4, 1.3], [0.25, 3.75, 1.15, 1.2], [-0.25, 4.0, -1.15, 1.15], [0.3, 5.5, 0.1, 1.2]]
      .forEach(([x, y, z, r], i) => b.add(blobGeo(r, 1, i * 1.7 + pal.seed), fc, M(x, y, z)));
    return b.build();
  },
  birch(pal, lo) {
    const b = VB();
    const bark = (p, n, c) => { const band = Math.sin(p.y * 6.5 + Math.sin(Math.atan2(n.z, n.x) * 3) * 1.6); c.set(band > 0.8 ? 0x2a2622 : 0xeee8dc); };
    b.add(new THREE.CylinderGeometry(0.11, 0.17, 5, lo ? 4 : 7, lo ? 2 : 6, true), bark, M(0, 2.5, 0));
    const fc = foliageCol(pal.dark, pal.mid, pal.light, 3.4, 7);
    if (lo) { [[0, 5.0, 0, 1.3], [0.5, 4.3, 0.2, 0.95], [-0.2, 5.9, 0.1, 0.9]].forEach(([x, y, z, r], i) => b.add(blobGeo(r, 0, i * 2.1 + pal.seed, 0.15, 1.25), fc, M(x, y, z))); return b.build(); }
    b.add(new THREE.CylinderGeometry(0.04, 0.07, 1.4, 4, 1, true), bark, M(0.35, 3.6, 0, 0, 0, -0.7));
    [[0, 5.2, 0, 1.1], [0.6, 4.4, 0.2, 0.85], [-0.5, 4.6, -0.3, 0.9], [0.1, 6.0, 0.2, 0.8]].forEach(([x, y, z, r], i) => b.add(blobGeo(r, 1, i * 2.1 + pal.seed, 0.2, 1.25), fc, M(x, y, z)));
    return b.build();
  },
  pine(pal, lo) {
    const b = VB(), snow = !!pal.snow, white = C(0xf4f8ff), d = C(pal.dark), m = C(pal.mid), l = C(pal.light);
    b.add(new THREE.CylinderGeometry(0.14, 0.28, 2.4, lo ? 4 : 6, 1, true), barkCol(pal.bark), M(0, 1.2, 0));
    const tiers = lo ? 3 : 5, seg = lo ? 6 : 10;
    for (let k = 0; k < tiers; k++) {
      const kk = lo ? k * 1.6 : k;
      const r = 2.0 - kk * 0.36, h = (2.0 - kk * 0.18) * (lo ? 1.35 : 1), y0 = 1.4 + kk * 1.0;
      const g = new THREE.ConeGeometry(r, h, seg, 1), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { if (p.getY(i) < -h / 2 + 0.01) { const a = Math.atan2(p.getZ(i), p.getX(i)); p.setY(i, p.getY(i) + Math.cos(a * seg / 2) * 0.16 - 0.05); const f = 1 + Math.cos(a * seg / 2) * 0.08; p.setX(i, p.getX(i) * f); p.setZ(i, p.getZ(i) * f); } }
      g.computeVertexNormals();
      b.add(g, (p, n, c) => {
        const t = clamp01((p.y - y0) / h), up = n.y * 0.5 + 0.5;
        c.copy(d).lerp(m, smooth(0.35, 0.7, up) * (0.4 + t * 0.6)).lerp(l, smooth(0.75, 1, t) * 0.6);
        c.multiplyScalar(0.75 + 0.3 * (kk / 5));
        if (snow) { const s = smooth(0.35, 0.55, t + 0.12 * Math.sin(p.x * 5 + p.z * 4)) * (n.y > -0.2 ? 1 : 0); c.lerp(white, s * 0.95); }
      }, M(0, y0 + h / 2, 0));
    }
    return b.build();
  },
  dead(pal, lo) {
    const b = VB(), bc = barkCol(pal.bark, 0.3), frost = pal.frost ? C(0xeef6ff) : null;
    const col = frost ? (p, n, c) => { bc(p, n, c); if (n.y > 0.25) c.lerp(frost, 0.85); } : bc;
    const tw = new THREE.CylinderGeometry(0.12, 0.32, 3.8, lo ? 5 : 7, lo ? 2 : 5, true), tp = tw.attributes.position;
    for (let i = 0; i < tp.count; i++) { const y = tp.getY(i); tp.setX(i, tp.getX(i) + Math.sin(y * 1.3) * 0.18); }
    b.add(tw, col, M(0, 1.9, 0), false);
    const R = rng(pal.seed * 7 + 3);
    for (let k = 0; k < (lo ? 3 : 6); k++) {
      const a = k / (lo ? 3 : 6) * TAU + R(), y = 1.8 + R() * 1.8, l = 1 + R() * 1.1, tilt = 0.7 + R() * 0.5;
      b.add(new THREE.CylinderGeometry(0.03, 0.09, l, lo ? 3 : 5, 1, true), col, M(Math.cos(a) * l * 0.42, y + l * 0.35, Math.sin(a) * l * 0.42, 0, -a, -tilt));
      if (lo) continue;
      const ex = Math.cos(a) * l * 0.85, ez = Math.sin(a) * l * 0.85, ey = y + l * 0.7;
      b.add(new THREE.CylinderGeometry(0.015, 0.04, 0.7, 3, 1, true), col, M(ex + Math.cos(a + 0.6) * 0.25, ey + 0.25, ez + Math.sin(a + 0.6) * 0.25, 0, -a - 0.6, -0.35));
    }
    return b.build();
  },
  gloom(pal, lo) { // Duskwood: twisted trunk, drooping indigo/teal canopy
    const b = VB(), bc = barkCol(pal.bark, 0.3);
    const tw = new THREE.CylinderGeometry(0.22, 0.45, 4.2, lo ? 5 : 8, lo ? 3 : 6, true), tp = tw.attributes.position;
    for (let i = 0; i < tp.count; i++) { const y = tp.getY(i), a = y * 0.9; const x = tp.getX(i), z = tp.getZ(i); tp.setX(i, x * Math.cos(a) - z * Math.sin(a) + Math.sin(y * 1.1) * 0.25); tp.setZ(i, x * Math.sin(a) + z * Math.cos(a)); }
    b.add(tw, bc, M(0, 2.1, 0), false);
    const fc = foliageCol(pal.dark, pal.mid, pal.light, 3.2, 6.6);
    if (lo) { [[0, 4.9, 0, 2.3], [1.2, 4.3, 0.3, 1.5], [-1.1, 4.4, -0.4, 1.55]].forEach(([x, y, z, r], i) => b.add(blobGeo(r, 0, i * 1.3 + pal.seed, 0.15, 0.62), fc, M(x, y, z))); return b.build(); }
    b.add(new THREE.CylinderGeometry(0.06, 0.16, 1.6, 5, 1, true), bc, M(0.6, 3.6, 0.1, 0, 0, -1.0));
    [[0, 5.0, 0, 1.9], [1.3, 4.3, 0.2, 1.3], [-1.2, 4.4, -0.3, 1.35], [0.2, 4.2, 1.3, 1.2], [-0.1, 4.5, -1.3, 1.2]].forEach(([x, y, z, r], i) => b.add(blobGeo(r, 1, i * 1.3 + pal.seed, 0.22, 0.62), fc, M(x, y, z)));
    for (let k = 0; k < 7; k++) { const a = k / 7 * TAU; b.add(new THREE.ConeGeometry(0.12, 1.4, 3, 1, true), C(pal.moss || 0x3a6a5a), M(Math.cos(a) * 1.7, 3.6, Math.sin(a) * 1.7, Math.PI, 0, 0)); }
    return b.build();
  },
  bush(pal, lo) {
    const b = VB(), fc = foliageCol(pal.dark, pal.mid, pal.light, 0, 1.4);
    if (lo) { [[0, 0.5, 0, 0.95], [0.6, 0.4, 0.3, 0.7]].forEach(([x, y, z, r], i) => b.add(blobGeo(r, 0, i * 1.9 + pal.seed, 0.12, 0.85), fc, M(x, y, z))); return b.build(); }
    [[0, 0.5, 0, 0.85], [0.7, 0.4, 0.2, 0.62], [-0.6, 0.38, -0.25, 0.65], [0.1, 0.42, 0.65, 0.55]].forEach(([x, y, z, r], i) => b.add(blobGeo(r, 1, i * 1.9 + pal.seed, 0.2, 0.85), fc, M(x, y, z)));
    if (pal.berries) { const R = rng(pal.seed + 99); for (let k = 0; k < 12; k++) { const a = R() * TAU, e = 0.2 + R() * 0.9; const r = 0.82; b.add(new THREE.TetrahedronGeometry(0.1, 0), C(pal.berries[k % pal.berries.length]), M(Math.cos(a) * r * Math.cos(e) * 0.95, 0.5 + Math.sin(e) * 0.75, Math.sin(a) * r * Math.cos(e) * 0.95)); } }
    return b.build();
  },
  rock(pal) {
    const b = VB(), base = C(pal.rock), top = pal.cap != null ? C(pal.cap) : null, dark = base.clone().multiplyScalar(0.7);
    const col = (p, n, c) => { c.copy(dark).lerp(base, n.y * 0.5 + 0.5); c.multiplyScalar(0.9 + 0.2 * Math.sin(p.x * 3.1 + p.z * 2.3)); if (top) c.lerp(top, smooth(0.5, 0.75, n.y + 0.15 * Math.sin(p.x * 4 + p.z * 5))); };
    b.add(rockGeo(1, pal.seed), col, null, true);
    return b.build();
  },
  rockCluster(pal) {
    const b = VB(), base = C(pal.rock), top = pal.cap != null ? C(pal.cap) : null, dark = base.clone().multiplyScalar(0.7);
    const col = (p, n, c) => { c.copy(dark).lerp(base, n.y * 0.5 + 0.5); if (top) c.lerp(top, smooth(0.5, 0.75, n.y + 0.15 * Math.sin(p.x * 4 + p.z * 5))); };
    b.add(rockGeo(0.8, pal.seed + 1, 0.8), col, M(0, 0.1, 0));
    b.add(rockGeo(0.5, pal.seed + 2, 0.7), col, M(0.9, 0, 0.3));
    b.add(rockGeo(0.35, pal.seed + 3, 0.7), col, M(-0.6, 0, 0.7));
    return b.build();
  },
  crystal(pal) {
    const b = VB(), lo = C(pal.lo), hi = C(pal.hi), R = rng(pal.seed + 5);
    const col = (p, n, c) => { c.copy(lo).lerp(hi, clamp01(p.y / 2.2)); c.multiplyScalar(0.8 + 0.25 * Math.abs(n.x)); };
    for (let k = 0; k < 6; k++) {
      const h = 1 + R() * 1.6, r = 0.18 + R() * 0.16, a = R() * TAU, tilt = k ? 0.25 + R() * 0.5 : 0;
      const g = new THREE.CylinderGeometry(0.02, r, h, 6); g.translate(0, h / 2, 0);
      b.add(g, col, M(Math.cos(a) * 0.25 * (k ? 1 : 0), -0.1, Math.sin(a) * 0.25 * (k ? 1 : 0), 0, a, tilt), false);
    }
    return b.build();
  },
  basalt(pal) {
    const b = VB(), R = rng(pal.seed + 11), base = C(0x2e2826), topc = C(0x5a4e48);
    const col = (p, n, c) => { c.copy(base).multiplyScalar(0.8 + 0.3 * Math.abs(n.x)); if (n.y > 0.9) c.copy(topc); };
    for (let k = 0; k < 7; k++) {
      const h = 1.5 + R() * 3.5, a = k / 7 * TAU, d = k ? 0.55 : 0;
      b.add(new THREE.CylinderGeometry(0.42, 0.45, h, 6), col, M(Math.cos(a) * d, h / 2 - 0.2, Math.sin(a) * d, 0, R(), 0), false);
    }
    return b.build();
  },
  mushStem() { const b = VB(); const g = new THREE.CylinderGeometry(0.22, 0.38, 2.8, 8, 4), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + Math.sin(p.getY(i) * 0.9) * 0.18); b.add(g, (p, n, c) => c.set(0xd8d0c4).multiplyScalar(0.75 + 0.25 * (p.y / 2.8)), M(0, 1.4, 0), false); b.add(new THREE.CircleGeometry(1.45, 14), C(0xc8b0d8), M(0, 2.62, 0, Math.PI / 2, 0, 0)); return b.build(); },
  mushCap() { const b = VB(); const g = new THREE.SphereGeometry(1.5, 14, 6, 0, TAU, 0, Math.PI / 2); b.add(g, (p, n, c) => { const s = Math.sin(p.x * 3.3) * Math.sin(p.z * 3.1) * Math.sin(p.y * 4 + 1); c.set(s > 0.45 ? 0xffffff : 0x9a8aff); c.multiplyScalar(0.7 + 0.3 * n.y); }, M(0, 2.6, 0, 0, 0, 0, 1, 0.55, 1)); return b.build(); },
};

// =====================================================================
// sky dome: gradient + painted clouds + distant ranges + stars / aurora / moon
// =====================================================================
function skyDome(cfg) {
  const geo = new THREE.SphereGeometry(360, 32, 16);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: C(cfg.top) }, hor: { value: C(cfg.hor) }, sun: { value: new THREE.Vector3(30, 40, 20).normalize() },
      cloudCol: { value: C(cfg.cloud) }, cloudShade: { value: C(cfg.cloudShade) }, cloudAmt: { value: cfg.clouds }, mount: { value: C(cfg.mount) },
      stars: { value: cfg.stars || 0 }, aurora: { value: cfg.aurora || 0 }, moon: { value: cfg.moon || 0 }, sunVis: { value: cfg.moon ? 0 : 1 }, moonDir: { value: new THREE.Vector3(-0.5, 0.35, -0.6).normalize() }, glow: { value: C(cfg.glow || cfg.hor) }, uTime: U.time,
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top, hor, sun, cloudCol, cloudShade, mount, glow; uniform float cloudAmt, stars, aurora, moon, sunVis, uTime; uniform vec3 moonDir; varying vec3 vP;
      float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<5;i++){ v+=a*vn(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return v; }
      void main(){
        vec3 d = normalize(vP);
        float h = clamp(d.y*1.5+0.04,0.0,1.0);
        vec3 c = mix(hor, top, pow(h,0.65));
        c = mix(c, glow, (1.0-smoothstep(0.0,0.25,abs(d.y-0.03)))*0.35);
        float s = max(dot(d, sun),0.0);
        c += vec3(1.0,0.86,0.62)*(smoothstep(0.9975,0.9985,s)*1.2 + pow(s,10.0)*0.22)*sunVis;
        if (moon > 0.0) { float ms = dot(d, moonDir); c += vec3(0.85,0.9,1.0)*(smoothstep(0.9988,0.9992,ms)*1.1 + pow(max(ms,0.0),60.0)*0.25)*moon; }
        if (stars > 0.0) { vec3 sd = d*160.0; vec3 id = floor(sd); float hs = hash(id.xz + id.y*7.31); float st = step(0.9965, hs) * smoothstep(0.45, 0.0, length(fract(sd)-0.5)); c += vec3(0.9,0.95,1.0) * st * stars * (0.6+0.4*sin(uTime*2.0+hs*90.0)) * smoothstep(0.05,0.3,d.y); }
        if (aurora > 0.0 && d.y > 0.05) { float az = atan(d.z, d.x); float band = sin(az*3.0 + uTime*0.05 + fbm(vec2(az*2.0, uTime*0.03))*3.0); float a = smoothstep(0.6, 1.0, band) * smoothstep(0.12,0.3,d.y) * (1.0-smoothstep(0.45,0.7,d.y)); c += mix(vec3(0.2,1.0,0.6), vec3(0.5,0.4,1.0), d.y*2.0) * a * aurora * (0.6+0.4*fbm(vec2(az*8.0, d.y*10.0 - uTime*0.2))); }
        // distant mountain ranges
        float az2 = atan(d.z, d.x); vec2 ring = vec2(cos(az2), sin(az2));
        float r1 = 0.035 + 0.075*fbm(ring*2.2+3.0), r2 = 0.01 + 0.05*fbm(ring*4.5+11.0);
        if (d.y < r1) c = mix(c, mix(mount, hor, 0.55), 0.85);
        if (d.y < r2) c = mix(c, mount, 0.8);
        // painted clouds: crisp anime edges, two-tone shading
        if (d.y > 0.0 && cloudAmt > 0.0) {
          vec2 cp = d.xz/(d.y+0.18)*0.85 + vec2(uTime*0.006, uTime*0.0025);
          float n = fbm(cp*1.4);
          float cov = smoothstep(1.02-cloudAmt*0.62, 1.08-cloudAmt*0.62, n);
          float n2 = fbm(cp*1.4 + sun.xz*0.06);
          float lit = smoothstep(-0.02, 0.03, n - n2 + 0.01);
          vec3 cc = mix(cloudShade, cloudCol, lit);
          c = mix(c, cc, cov * smoothstep(0.0, 0.16, d.y) * 0.95);
        }
        gl_FragColor = vec4(c,1.0);
      }`,
  });
  const sky = new THREE.Mesh(geo, m); sky.renderOrder = -1; sky.frustumCulled = false; sky.userData.dyn = true;
  return sky;
}

// =====================================================================
// zone styles
// =====================================================================
const STYLES = {
  town: { layers: ['grass:lush', 'cobble', 'rock:gray', 'grass:flowers'], road: 'cobble', sky: { top: 0x3f8ee8, cloud: 0xffffff, cloudShade: 0xc8d8ee, clouds: 0.55, mount: 0x7a9ab8 }, grass: [0x3e8a2a, 0x6aaa34], fog: [60, 200] },
  greenmoor: { layers: ['grass:lush', 'dirt:path', 'rock:gray', 'grass:flowers'], sky: { top: 0x3f8ee8, cloud: 0xffffff, cloudShade: 0xc8d8ee, clouds: 0.6, mount: 0x7a9ab8 }, grass: [0x3e8a2a, 0x70ae38], fog: [60, 200] },
  duskwood: { layers: ['grass:dusk', 'dirt:leaves', 'rock:mossy', 'moss:dusk'], sky: { top: 0x161a3e, cloud: 0x6a5a8a, cloudShade: 0x2e2a4a, clouds: 0.35, mount: 0x232a3e, stars: 1, moon: 1, glow: 0x8a5a8a }, grass: [0x346a52, 0x50886a], fog: [28, 150] },
  ashen: { layers: ['ash', 'dirt:basalt', 'rock:dark', 'lava:cracks'], sky: { top: 0x2a1410, cloud: 0x6a4438, cloudShade: 0x2e1c18, clouds: 0.75, mount: 0x2a1c18, glow: 0xff6a2a }, fog: [40, 175], emit: [2.2, 0.7, 0.15] },
  frostveil: { layers: ['snow', 'snow:packed', 'rock:frost', 'ice'], sky: { top: 0x6aa6dc, cloud: 0xffffff, cloudShade: 0xc0d4ea, clouds: 0.5, mount: 0x9ab4cc, aurora: 0.55 }, fog: [50, 185] },
  caldera: { layers: ['ash', 'dirt:basalt', 'rock:dark', 'lava:cracks'], sky: { top: 0x1a0604, cloud: 0x5a2a20, cloudShade: 0x1e0c08, clouds: 0.85, mount: 0x1a0c08, glow: 0xff3a10 }, fog: [45, 160], emit: [2.4, 0.7, 0.15] },
  // Lv60 expansion
  solspire: { layers: ['grass:dry', 'cobble', 'rock:warm', 'grass:flowers'], road: 'cobble', sky: { top: 0x3a8ae8, cloud: 0xfff6e0, cloudShade: 0xe8d0a8, clouds: 0.45, mount: 0xc8a070, glow: 0xffd27a }, grass: [0x8aa040, 0xb8b850], fog: [70, 220] },
  stormbreak: { layers: ['grass:dry', 'dirt:path', 'rock:gray', 'sand'], sky: { top: 0x3a5a7a, cloud: 0xd8e0e8, cloudShade: 0x6a7a8a, clouds: 0.8, mount: 0x5a6a78 }, grass: [0x6a8a4a, 0x8aa858], fog: [50, 190] },
  thornwild: { layers: ['grass:jungle', 'dirt:leaves', 'rock:mossy', 'moss:dusk'], sky: { top: 0x2a7a5a, cloud: 0xe0f0d8, cloudShade: 0x7aa08a, clouds: 0.5, mount: 0x2a5a3a, glow: 0xb8ff8a }, grass: [0x1e5a24, 0x3a8a2e], fog: [35, 160] },
  glasswind: { layers: ['sand:dune', 'dirt:path', 'rock:warm', 'sand:glass'], sky: { top: 0x4a9ae0, cloud: 0xfff0d8, cloudShade: 0xd8b890, clouds: 0.25, mount: 0xd8a868, glow: 0xffe0a0 }, fog: [55, 200] },
  starfall: { layers: ['grass:dusk', 'dirt:path', 'rock:gray', 'moss:dusk'], sky: { top: 0x10163a, cloud: 0x6a6aa8, cloudShade: 0x2a2a5a, clouds: 0.3, mount: 0x2a3050, stars: 1, moon: 1, aurora: 0.4, glow: 0xb8c8ff }, grass: [0x3a5a7a, 0x5a7aa0], fog: [40, 180] },
  voidscar: { layers: ['ash', 'dirt:basalt', 'rock:dark', 'void'], sky: { top: 0x140a24, cloud: 0x4a2a6a, cloudShade: 0x1a0e2a, clouds: 0.8, mount: 0x1a1028, stars: 1, glow: 0xb84aff }, fog: [38, 165], emit: [1.2, 0.4, 2.2] },
  colosseum: { layers: ['dirt:path', 'cobble', 'rock:warm', 'dirt:mud'], sky: { top: 0x2a6a8a, cloud: 0xf0e8d8, cloudShade: 0x8a9aa0, clouds: 0.6, mount: 0x5a6a70, glow: 0xffc890 }, fog: [70, 220] },
  warfront: { layers: ['grass:dry', 'dirt:mud', 'rock:warm', 'scorched'], sky: { top: 0x6a5a6a, cloud: 0xd0a888, cloudShade: 0x8a6a5a, clouds: 0.65, mount: 0x6a5048, glow: 0xffa060 }, grass: [0x7a7a34, 0x9a8a40], fog: [55, 185] },
};

// =====================================================================
// buildZone
// =====================================================================
export function buildZone(key, Z, scene, opts = {}) {
  const low = !!opts.low; LOWQ = low;
  occReset(); NAVX.boxes = []; NAVX.lines = []; SETS60 = [];
  QUALITY.low = low;
  // extras built at every quality and hidden on Low by world.applyQuality (so switching quality needs no reload)
  const tagMed = (fn) => { const n0 = group.children.length; const r = fn(); for (let i = n0; i < group.children.length; i++) group.children[i].userData.q = 'med'; return r; };
  const qctl = { lods: [], refresh: () => {} };
  resetNightGlow();
  const group = new THREE.Group(); scene.add(group);
  const animated = []; // {update(t, dt, focus)}
  const obstacles = []; // {x,z,r}
  const noise = makeNoise(Z.seed || 1);
  const R = rng(Z.seed * 31 + 5);
  const isDungeon = Z.kind === 'dungeon';
  const style = isDungeon ? null : STYLES[key] || STYLES[Z.snow ? 'frostveil' : Z.lava ? 'ashen' : Z.dark ? 'duskwood' : Z.kind === 'pvp' ? 'warfront' : Z.kind === 'town' ? 'town' : 'greenmoor'];
  animated.push({ update: (t) => { U.time.value = t; } });

  scene.background = new THREE.Color(Z.sky);
  if (!isDungeon) {
    var sky = skyDome({ ...style.sky, hor: Z.fog }); group.add(sky);
    animated.push({ update: (t, dt, focus) => sky.position.copy(focus) });
    scene.fog = new THREE.Fog(Z.fog, style.fog[0], style.fog[1]);
  } else scene.fog = new THREE.Fog(Z.fog, 22, 80);

  const half = (Z.size || 200) / 2;
  // flat spots: spawn, portals, npcs
  const flats = [];
  const pond = key === 'town' ? { x: -40, z: 44, r: 6.5 } : null;
  const lake = key === 'frostveil' ? { x: -45, z: 62, r: 15 } : null;
  const stream = key === 'greenmoor' ? makeStream() : null; STREAM = stream;
  const raidA = (key === 'caldera' || Z.kind === 'raid') && !Z.colosseum ? raidSpec(Z) : null; RAID = raidA;
  const colo = Z.colosseum ? coloSpec(Z) : null; // The Sunken Colosseum (Lv60 raid)
  if (!isDungeon) {
    flats.push([Z.spawn[0], Z.spawn[1], 14]);
    Z.portals.forEach((p) => flats.push([p.x, p.z, 7]));
    Z.npcs.forEach((n) => flats.push([n.x, n.z, Z.kind === 'town' ? 6 : 12]));
    if (Z.kind === 'town') flats.push([0, 0, 40]);
    if (pond) flats.push([pond.x, pond.z, 11]);
    if (lake) flats.push([lake.x, lake.z, 23]);
  }
  // roads: from spawn to each portal (fields), plaza to portals (town)
  const roads = [];
  if (!isDungeon) {
    const o = Z.kind === 'town' ? [0, 0] : Z.spawn;
    Z.portals.forEach((p) => roads.push([o[0], o[1], p.x, p.z]));
  }
  const pois = isDungeon ? [] : planPOIs(key, Z, roads, half, lake);
  if (isDungeon) PATHS = [];
  pois.forEach((p) => { if (p.flat) flats.push([p.x, p.z, p.flat]); });
  const dents = []; // [x, z, r, depth] shallow bowls (craters, tide pools) registered by the Lv60 set-pieces

  let heightAt;
  if (isDungeon) heightAt = () => 0;
  else {
    const amp = Z.kind === 'town' ? 2.5 : Z.kind === 'pvp' ? 5 : raidA ? 3 : 9;
    heightAt = (x, z) => {
      if (colo) { const edge = Math.max(Math.abs(x), Math.abs(z)); return colo.inside(x, z, 6) ? 0 : 2 + noise(x / 18, z / 18) * 6 + smooth(half - 10, half + 6, edge) * 30; }
      let h = (noise(x / 38 + 50, z / 38 + 50) - 0.45) * amp * 2;
      for (const [fx, fz, fr] of flats) { const d = Math.hypot(x - fx, z - fz); if (d < fr * 1.6) h *= smooth(fr * 0.7, fr * 1.6, d); }
      for (const [ax, az, bx, bz] of roads) { const d = segDist(x, z, ax, az, bx, bz); if (d < 6) h *= 0.4 + 0.6 * smooth(1, 6, d); }
      for (const [cx, cz, cr, cd] of dents) { const d = Math.hypot(x - cx, z - cz); if (d < cr) h -= cd * (1 - smooth(cr * 0.35, cr, d)); }
      if (raidA) { // flat crater floor, rim ridge with a ramp at the entrance
        const d = Math.hypot(x - raidA.x, z - raidA.z), a = Math.atan2(z - raidA.z, x - raidA.x);
        h *= smooth(raidA.r - 1, raidA.r + 10, d);
        h += 7 * Math.exp(-(((d - raidA.ridgeR) / 4.5) ** 2)) * smooth(0.28, 0.6, angDiff(a, raidA.entAng)) * (0.8 + 0.4 * noise(x / 7, z / 7));
      }
      const edge = Math.max(Math.abs(x), Math.abs(z));
      h += smooth(half - 10, half + 6, edge) * 30 * (0.6 + noise(x / 9, z / 9));
      if (pond) { const d = Math.hypot(x - pond.x, z - pond.z); if (d < pond.r + 2) h -= 1.5 * (1 - smooth(pond.r * 0.4, pond.r + 2, d)); }
      if (stream) { const sd = stream.dist(x, z); if (sd < 5.2) { let rd = 1e9; for (const r of roads) rd = Math.min(rd, segDist(x, z, ...r)); h -= 0.9 * (1 - smooth(2.2, 5, sd)) * smooth(4, 8, rd); } }
      return h;
    };
  }
  const roadDist = (x, z) => { let m = 1e9; for (const r of roads) m = Math.min(m, segDist(x, z, ...r)); return m; };
  const roadAt = (x, z) => roadDist(x, z) < 3.2;

  // ---- dungeon geometry ----
  let walkable;
  const glows = []; // [x,y,z,color] collected for one Points draw
  const flames = []; // [x,y,z,scale,color]
  if (isDungeon) {
    walkable = buildDungeon(key, Z, group, obstacles, animated, glows, flames, R, low);
    obstacles.forEach((o) => { o.kind ||= 'prop'; });
  } else {
    const lim = half - 8;
    walkable = colo ? (x, z) => colo.inside(x, z) : (x, z) => Math.abs(x) < lim && Math.abs(z) < lim;
  }

  // ---- open zones ----
  if (!isDungeon) {
    const smokes = []; // [x,y,z, scale]
    // structures first (they register obstacles that vegetation avoids)
    const tagNew = (k) => obstacles.forEach((o) => { o.kind ||= k; });
    if (Z.kind === 'town') buildTown(group, heightAt, obstacles, animated, glows, flames, smokes, pond, low, Z.theme);
    tagNew('structure');
    var raidCtl = raidA ? buildCaldera(Z, raidA, group, heightAt, obstacles, animated, glows, flames, smokes, R) : null;
    var coloCtl = colo ? buildColosseum(Z, colo, group, heightAt, obstacles, animated, glows, flames, smokes, R) : null;
    if (colo) Z.npcs.forEach((n) => { if (/steward|vendor/i.test(n.id)) stall(group, n.x, n.z - 2.5, 0, heightAt, 0x1e6a7a, obstacles, 'smith', glows); else buildCamp(group, n.x, n.z, heightAt, obstacles, glows, flames, smokes, false, key); });
    if (raidA) Z.npcs.forEach((n, i) => { if (/vendor|merchant|quartermaster/i.test(n.id)) stall(group, n.x, n.z - 2.5, 0, heightAt, 0x8a2a1a, obstacles, 'smith', glows); else buildCamp(group, n.x, n.z, heightAt, obstacles, glows, flames, smokes, true, key); });
    if (Z.kind === 'field' || Z.kind === 'pvp') Z.npcs.forEach((n) => buildCamp(group, n.x, n.z, heightAt, obstacles, glows, flames, smokes, Z.kind === 'pvp', key));
    tagNew('camp');
    if (Z.kind === 'pvp') buildWarfront(group, heightAt, obstacles, glows, flames, smokes, rng(Z.seed * 17 + 3));
    tagNew('ruin');
    const poiBatches = Z.kind === 'field' ? buildPOIs(key, Z, pois, { group, heightAt, obstacles, glows, flames, smokes, animated, R, half, roads, low }) : [];
    tagNew('poi');

    const spawnClear = (x, z) => !(Z.spawns || []).some(([, , , , cx, cz, r]) => Math.hypot(x - cx, z - cz) < r * 0.55);
    const occupied = (x, z, pad = 0) => flats.some(([fx, fz, fr]) => Math.hypot(x - fx, z - fz) < fr + 3 + pad) || roadAt(x, z) || Math.hypot(x - (Z.portals?.[0]?.x ?? 999), z - (Z.portals?.[0]?.z ?? 999)) < 6
      || (lake && Math.hypot(x - lake.x, z - lake.z) < lake.r + 2) || (raidA && Math.hypot(x - raidA.x, z - raidA.z) < raidA.ridgeR + 5) || (stream && stream.dist(x, z) < 4.5) || pois.some((p) => Math.hypot(x - p.x, z - p.z) < p.clear + 1 + pad) || obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + 1.2 + pad);
    // scatter placements: returns [[x,z,sc,rot]]
    const scatter = (count, minS, maxS, collideR, filter, pad = 0, edgeOK = true) => {
      const out = []; let tries = 0;
      while (out.length < count && tries++ < count * 25) {
        const x = (R() * 2 - 1) * (half - 4), z = (R() * 2 - 1) * (half - 4);
        if (!edgeOK && Math.max(Math.abs(x), Math.abs(z)) > half - 12) continue;
        if (occupied(x, z, pad) || (filter && !filter(x, z))) continue;
        const sc = minS + R() * (maxS - minS);
        out.push([x, z, sc, R() * TAU]);
        if (collideR && Math.max(Math.abs(x), Math.abs(z)) < half - 6) obstacles.push({ x, z, r: collideR * sc, kind: 'vegetation' });
      }
      return out;
    };
    // instanced scatter; with o.lo (geometry) or o.lo === null (hide far) instances are re-bucketed by distance to the player
    const lodSets = [];
    const inst = (geo, material, list, o = {}) => {
      if (!list.length) { geo.dispose(); if (o.lo) o.lo.dispose(); return null; }
      const im = new THREE.InstancedMesh(geo, material, list.length); im.castShadow = o.shadow ?? true; im.receiveShadow = true;
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
      const mats = [], cols = [];
      list.forEach(([x, z, sc, rot, y], i) => {
        e.set((R() - 0.5) * (o.tilt || 0), rot, (R() - 0.5) * (o.tilt || 0)); q.setFromEuler(e);
        m4.compose(new THREE.Vector3(x, (y ?? heightAt(x, z)) + (o.y || 0) * sc, z), q, new THREE.Vector3(sc, sc * (o.sy ? 0.85 + R() * 0.3 : 1), sc)); im.setMatrixAt(i, m4); mats.push(m4.clone());
        if (o.tint) { const v = o.tint; col.setRGB(1 - v / 2 + R() * v, 1 - v / 2 + R() * v, 1 - v / 2 + R() * v); if (o.hue) col.multiply(C(o.hue[Math.floor(R() * o.hue.length)])); im.setColorAt(i, col); cols.push(col.clone()); }
      });
      if (o.dyn) im.userData.dyn = true;
      if (o.occ === OC.rock) im.castShadow = false; // small ground rocks: shadows not worth a shadow-pass draw
      group.add(im);
      let ids = null;
      if (o.occ) { // camera occluders: one id per (large enough) instance
        ids = new Float32Array(list.length);
        list.forEach(([x, z, sc, rot, y], i) => { if (sc >= (o.occ.min || 0)) ids[i] = occAdd(x, (y ?? heightAt(x, z)) + o.occ.h * sc, z, o.occ.r * sc); });
        geo.setAttribute('aOcc', new THREE.InstancedBufferAttribute(ids.slice(), 1));
        if (o.lo) o.lo.setAttribute('aOcc', new THREE.InstancedBufferAttribute(new Float32Array(list.length), 1));
      }
      if (o.lo !== undefined) {
        const lo = o.lo ? new THREE.InstancedMesh(o.lo, material, list.length) : null;
        if (lo) { lo.castShadow = false; lo.receiveShadow = true; lo.frustumCulled = false; group.add(lo); }
        im.frustumCulled = false;
        const baseR = o.lodR || 40;
        lodSets.push({ hi: im, lo, mats, cols, ids, xz: list.map(([x, z]) => [x, z]), baseR, r2: (QUALITY.low ? baseR * 0.7 : baseR) ** 2 });
      }
      return im;
    };
    qctl.lods = lodSets; qctl.refresh = () => { lodAt = null; };
    const trees = []; // [x,z,radius] for ground AO
    let lodAt = null;
    animated.push({ update: (t, dt, f) => {
      if (lodAt && Math.hypot(f.x - lodAt.x, f.z - lodAt.z) < 4) return; // eslint-disable-line
      lodAt = { x: f.x, z: f.z };
      for (const L of lodSets) {
        let nh = 0, nl = 0;
        for (let i = 0; i < L.mats.length; i++) {
          const dx = L.xz[i][0] - f.x, dz = L.xz[i][1] - f.z;
          if (dx * dx + dz * dz < L.r2) { L.hi.setMatrixAt(nh, L.mats[i]); if (L.cols.length) L.hi.setColorAt(nh, L.cols[i]); if (L.ids) L.hi.geometry.attributes.aOcc.array[nh] = L.ids[i]; nh++; }
          else if (L.lo) { L.lo.setMatrixAt(nl, L.mats[i]); if (L.cols.length) L.lo.setColorAt(nl, L.cols[i]); if (L.ids) L.lo.geometry.attributes.aOcc.array[nl] = L.ids[i]; nl++; }
        }
        if (L.ids) { L.hi.geometry.attributes.aOcc.needsUpdate = true; if (L.lo) L.lo.geometry.attributes.aOcc.needsUpdate = true; }
        L.hi.count = nh; L.hi.instanceMatrix.needsUpdate = true; if (L.hi.instanceColor) L.hi.instanceColor.needsUpdate = true;
        if (L.lo) { L.lo.count = nl; L.lo.instanceMatrix.needsUpdate = true; if (L.lo.instanceColor) L.lo.instanceColor.needsUpdate = true; }
      }
    } });
    const addTrees = (list, rad) => list.forEach(([x, z, sc]) => trees.push([x, z, rad * sc]));
    poiBatches.forEach(([g, m, l, o]) => inst(g, m, l, o));
    const townFilter = (x, z) => spawnClear(x, z) && (Z.kind !== 'town' || Math.hypot(x, z) > 42);
    const pvp = Z.kind === 'pvp';
    const special = []; // [x,z,r] areas for special ground layer (craters etc.)

    // ---------------- vegetation per style ----------------
    if (ZONE60[key]) ZONE60[key]({ Z, key, group, heightAt, obstacles, glows, animated, R, low, half, scatter, inst, addTrees, tagMed, spawnClear, occupied, roadDist, flats, dents, noise });
    else if (Z.snow) {
      const pines = scatter(low ? 90 : 125, 0.8, 1.6, 0.7, spawnClear);
      { const pp = { bark: 0x4a3426, dark: 0x1e3e34, mid: 0x2e5a46, light: 0x4a7a5a, snow: true }; inst(SPECIES.pine(pp), vcMat('pineSnow', { sway: 0.012 }), pines, { occ: OC.pine, sy: true, lo: SPECIES.pine(pp, true) }); }
      addTrees(pines, 2.2);
      const dead = scatter(28, 0.8, 1.3, 0.5, spawnClear);
      inst(SPECIES.dead({ bark: 0x5a5a62, seed: 4, frost: true }), vcMat('deadFrost'), dead, { occ: OC.dead, lo: SPECIES.dead({ bark: 0x5a5a62, seed: 4, frost: true }, true) });
      const crystals = scatter(46, 0.7, 1.7, 0.6, null);
      inst(SPECIES.crystal({ lo: 0x2a78c8, hi: 0xc8f4ff, seed: 3 }), vcMat('iceCrystal', { emissive: 0x2a7ad8, ei: 0.55 }), crystals, { occ: OC.crystal, y: 0, tilt: 0.3 });
      crystals.forEach(([x, z, sc]) => glows.push([x, heightAt(x, z) + 1.2 * sc, z, 0x6ac8ff]));
      inst(SPECIES.rock({ rock: 0x8a9aa8, cap: 0xf4f8ff, seed: 2 }), vcMat('rockSnow'), scatter(60, 0.6, 2.2, 0.9, null), { occ: OC.rock, y: 0.1 });
      inst(SPECIES.rockCluster({ rock: 0x8a9aa8, cap: 0xf4f8ff, seed: 5 }), vcMat('rockSnowC'), scatter(30, 0.8, 1.6, 0.8, null), { occ: OC.cluster, y: 0 });
      // snow drifts
      const drifts = scatter(low ? 30 : 80, 1, 2.6, 0, null);
      inst(blobGeo(1.2, 1, 3, 0.12, 0.35), texMat('g:snow', 0xffffff), drifts, { y: -0.05, shadow: false });
    } else if (Z.lava) {
      const dead = scatter(60, 0.8, 1.4, 0.4, spawnClear);
      inst(SPECIES.dead({ bark: 0x241a16, seed: 9 }), vcMat('deadAsh'), dead, { occ: OC.dead, lo: SPECIES.dead({ bark: 0x241a16, seed: 9 }, true) });
      inst(SPECIES.basalt({ seed: 1 }), vcMat('basalt'), scatter(34, 0.7, 1.5, 1.2, spawnClear), { occ: OC.basalt, y: 0 });
      inst(SPECIES.rock({ rock: 0x3a302c, cap: null, seed: 7 }), vcMat('rockAsh'), scatter(110, 0.5, 2.6, 1.1, null), { occ: OC.rock, y: 0.15 });
      inst(SPECIES.rockCluster({ rock: 0x3a2e28, cap: null, seed: 8 }), vcMat('rockAshC'), scatter(40, 0.8, 1.8, 1.0, null), { occ: OC.cluster, y: 0 });
      const crystals = scatter(22, 0.6, 1.3, 0.5, null);
      inst(SPECIES.crystal({ lo: 0xa82a08, hi: 0xffb04a, seed: 6 }), vcMat('fireCrystal', { emissive: 0xff4a00, ei: 0.7 }), crystals, { occ: OC.crystal, tilt: 0.3 });
      crystals.forEach(([x, z, sc]) => glows.push([x, heightAt(x, z) + sc, z, 0xff7a2a]));
      if (!raidA) buildLava(group, heightAt, obstacles, animated, glows, smokes, R, half, occupied, spawnClear, special);
    } else if (Z.colosseum) { // enclosed arena: no vegetation, a little rubble in the antechamber corners
      inst(SPECIES.rock({ rock: 0xb8a888, cap: null, seed: 3 }), vcMat('rockColo'), scatter(10, 0.4, 0.9, 0.5, (x, z) => z > colo.room.z0 + 2 && Math.abs(x) > colo.room.x1 - 5 && colo.inside(x, z, -1.5)), { occ: OC.rock, y: 0.1 });
    } else if (Z.dark) {
      const pines = scatter(low ? 60 : 85, 0.9, 1.7, 0.7, spawnClear);
      { const pp = { bark: 0x2e2420, dark: 0x0e2420, mid: 0x1e3e34, light: 0x2e5a4a }; inst(SPECIES.pine(pp), vcMat('pineDark', { sway: 0.01 }), pines, { occ: OC.pine, sy: true, lo: SPECIES.pine(pp, true) }); }
      const gloom = scatter(low ? 45 : 65, 0.9, 1.5, 0.8, spawnClear);
      { const gp = { bark: 0x3a2a2e, dark: 0x1a2048, mid: 0x2e3e7a, light: 0x4a7aa8, moss: 0x3a5a6a, seed: 2 }; inst(SPECIES.gloom(gp), vcMat('gloom', { sway: 0.015, swayMin: 2.5 }), gloom, { occ: OC.gloom, sy: true, lo: SPECIES.gloom(gp, true) }); }
      addTrees(pines, 2.2); addTrees(gloom, 2.6);
      const mush = scatter(22, 0.7, 1.5, 0.5, spawnClear);
      const stems = inst(SPECIES.mushStem(), vcMat('mushStem'), mush, { occ: OC.mush, });
      inst(SPECIES.mushCap(), vcMat('mushCap', { emissive: 0x6a4aff, ei: 0.55 }), mush, { occ: OC.mush, tint: 0.1, hue: [0xffffff, 0xa0c8ff, 0xffa8f0] });
      mush.forEach(([x, z, sc]) => glows.push([x, heightAt(x, z) + 2.6 * sc, z, 0x9a7aff]));
      const small = scatter(low ? 60 : 140, 0.5, 1.2, 0, null);
      inst(smallMushGeo(), vcMat('mushSmall', { emissive: 0x4ac8a8, ei: 0.6 }), small, { lo: null, lodR: 45 });
      small.forEach(([x, z, sc], i) => { if (i % 3 === 0) glows.push([x, heightAt(x, z) + 0.4, z, 0x5affd0]); });
      { const bp = { dark: 0x0e2a24, mid: 0x1e4a3a, light: 0x2e6a52, seed: 3, berries: [0x8affd8, 0xc8a0ff] }; inst(SPECIES.bush(bp), vcMat('bushDusk', { sway: 0.02, swayMin: 0.3 }), scatter(70, 0.7, 1.4, 0, null), { y: 0, lo: SPECIES.bush(bp, true) }); }
      inst(SPECIES.rock({ rock: 0x4a5250, cap: 0x2e5a3a, seed: 4 }), vcMat('rockMoss'), scatter(55, 0.5, 1.9, 0.8, null), { occ: OC.rock, y: 0.1 });
      tagMed(() => inst(tuftGeo(rng(3), 7, 0.9, 0.24, 0.85, 0x1e4a34, 0x5a9a6a, 2), vcMat('fern', { side: THREE.DoubleSide, sway: 0.05, swayMin: 0.1 }), scatter(500, 0.8, 1.6, 0, null), { shadow: false, lo: null, lodR: 45 }));
    } else {
      // Greenmoor / Thornwick / Warfront: round broadleaf, birch, pine, blossom
      const lush = { bark: 0x6a4a2e, dark: 0x2a5a26, mid: 0x4e9a3a, light: 0x9ad860, seed: 1 };
      const dry = { bark: 0x4a3626, dark: 0x4a4a1e, mid: 0x7a7a34, light: 0xb0a850, seed: 1 };
      const nTrees = Z.kind === 'town' ? 50 : pvp ? 30 : 170;
      const round = scatter(Math.round(nTrees * (pvp ? 1 : 0.55)), 0.85, 1.6, 0.7, townFilter);
      inst(SPECIES.round(pvp ? dry : lush), vcMat(pvp ? 'roundDry' : 'round', { sway: 0.012, swayMin: 2.5 }), round, { occ: OC.round, sy: true, tint: 0.16, lo: SPECIES.round(pvp ? dry : lush, true) });
      addTrees(round, 2.6);
      if (!pvp) {
        const birch = scatter(Math.round(nTrees * 0.2), 0.8, 1.3, 0.45, townFilter);
        { const bp = { dark: 0x5a8a2a, mid: 0x8ac040, light: 0xd8f070, seed: 5 }; inst(SPECIES.birch(bp), vcMat('birch', { sway: 0.015, swayMin: 3 }), birch, { occ: OC.birch, sy: true, tint: 0.12, lo: SPECIES.birch(bp, true) }); }
        const pine = scatter(Math.round(nTrees * 0.15), 0.8, 1.4, 0.6, townFilter);
        { const pp = { bark: 0x5a3e28, dark: 0x1e4a2e, mid: 0x2e6e3e, light: 0x5a9a4a }; inst(SPECIES.pine(pp), vcMat('pine', { sway: 0.01 }), pine, { occ: OC.pine, sy: true, lo: SPECIES.pine(pp, true) }); }
        const blossom = scatter(Math.round(nTrees * 0.12), 0.8, 1.3, 0.7, townFilter);
        { const bp = { bark: 0x5a3a2e, dark: 0xc85a8a, mid: 0xf090b8, light: 0xffd8ea, seed: 7 }; inst(SPECIES.round(bp), vcMat('blossom', { sway: 0.012, swayMin: 2.5 }), blossom, { occ: OC.round, sy: true, lo: SPECIES.round(bp, true) }); }
        addTrees(birch, 1.6); addTrees(pine, 2); addTrees(blossom, 2.6);
        inst(SPECIES.bush({ ...lush, seed: 3 }), vcMat('bush', { sway: 0.02, swayMin: 0.3 }), scatter(Z.kind === 'town' ? 30 : 90, 0.7, 1.4, 0, null), { y: 0, tint: 0.2, lo: SPECIES.bush({ ...lush, seed: 3 }, true) });
        inst(SPECIES.bush({ ...lush, seed: 6, berries: [0xff5a7a, 0xffffff, 0xffd84a] }), vcMat('bushFlower', { sway: 0.02, swayMin: 0.3 }), scatter(Z.kind === 'town' ? 20 : 50, 0.7, 1.2, 0, null), { y: 0, lo: SPECIES.bush({ ...lush, seed: 6 }, true) });
      } else {
        const dead = scatter(30, 0.8, 1.3, 0.4, spawnClear);
        inst(SPECIES.dead({ bark: 0x3a2e26, seed: 12 }), vcMat('deadWar'), dead, { occ: OC.dead, lo: SPECIES.dead({ bark: 0x3a2e26, seed: 12 }, true) });
        inst(SPECIES.bush(dry), vcMat('bushDry', { sway: 0.02, swayMin: 0.3 }), scatter(40, 0.6, 1.2, 0, null), { y: 0, lo: SPECIES.bush(dry, true) });
      }
      inst(SPECIES.rock({ rock: pvp ? 0x8a7a6a : 0x8a8a82, cap: pvp ? null : 0x5a9a3a, seed: 2 }), vcMat(pvp ? 'rockWar' : 'rockGreen'), scatter(Z.kind === 'town' ? 20 : 55, 0.5, 1.8, 0.8, null), { occ: OC.rock, y: 0.1 });
      inst(SPECIES.rockCluster({ rock: pvp ? 0x8a7a6a : 0x8a8a82, cap: pvp ? null : 0x5a9a3a, seed: 5 }), vcMat(pvp ? 'rockWarC' : 'rockGreenC'), scatter(Z.kind === 'town' ? 8 : 25, 0.7, 1.4, 0.8, null), { occ: OC.cluster, y: 0 });
      if (!pvp) tagMed(() => { // tall meadow clumps
        inst(tuftGeo(rng(9), 8, 0.95, 0.16, 0.45, 0x4a8a30, 0xc8ec80, 2), vcMat('tallgrass', { side: THREE.DoubleSide, sway: 0.08, swayMin: 0.1 }), scatter(Z.kind === 'town' ? 250 : 900, 0.8, 1.4, 0, (x, z) => noise(x / 20 + 9, z / 20) > 0.42), { shadow: false, lo: null, lodR: 38 });
      });
      if (pvp) { // craters
        for (let i = 0; i < 9; i++) { const pl = scatter(1, 1, 1, 0, null, 4)[0]; if (pl) special.push([pl[0], pl[1], 4 + R() * 4]); }
      }
    }

    if (stream) buildStream(group, stream, heightAt, roads, R, inst);
    // ---------------- terrain ----------------
    const terrain = buildTerrain(Z, style, group, heightAt, roadDist, noise, R, trees, flats, special, lake, pond, animated);

    // ---------------- grass window around the player ----------------
    if (style.grass) {
      const grassOK = (x, z) => {
        if (Math.max(Math.abs(x), Math.abs(z)) > half - 6) return 0;
        const rd = roadDist(x, z); let k = smooth(2.6, 4.2, rd);
        if (Z.kind === 'town' && Math.hypot(x, z) < 29) k = 0;
        if (pond && Math.hypot(x - pond.x, z - pond.z) < pond.r + 0.5) k = 0;
        if (stream) k *= smooth(3.0, 4.2, stream.dist(x, z));
        if (PATHS.length) k *= smooth(0.9, 2.0, pathDist(x, z));
        for (const p of pois) if (p.type === 'pond' && Math.hypot(x - p.x, z - p.z) < 5.6) k = 0;
        for (const o of obstacles) { const d = Math.hypot(x - o.x, z - o.z); if (d < o.r + 0.3) { k *= smooth(o.r * 0.6, o.r + 0.3, d); } }
        for (const [cx, cz, cr] of special) if (Math.hypot(x - cx, z - cz) < cr) k = 0;
        return k;
      };
      tagMed(() => buildGrassField(group, terrain, grassOK, style, Z, animated, R, half));
    }

    // ---------------- ambient particles ----------------
    tagMed(() => ambientParticles(Z, key, group, animated, R, heightAt, half));
    tagMed(() => {
      if (key === 'greenmoor' || key === 'town') { critters(group, animated, 'butterfly', 26, heightAt, R); critters(group, animated, 'bird', 9, heightAt, R); }
      if (key === 'duskwood') critters(group, animated, 'bat', 16, heightAt, R);
      if (key === 'frostveil') iceGlints(group, animated, heightAt, R);
    });
    if (smokes.length) tagMed(() => group.add(smokeSystem(smokes, animated, Z.lava ? 0xa89890 : 0xd8d4cc)));
  }

  // flames (instanced, one draw) & glows (one Points draw)
  if (flames.length) group.add(flameSystem(flames, animated));
  if (glows.length) { const gp = glowPoints(glows, isDungeon ? 3.2 : 2.4, isDungeon ? 0.75 : 0.8); group.add(gp); }

  obstacles.forEach((o) => { o.kind ||= 'prop'; });
  mergeStatic(group);

  // ---- portals ----
  const portals = [];
  let portalList = Z.portals;
  if (isDungeon) { const [x0, z0, r0] = Z.rooms[0], [x1, z1] = Z.rooms[1], L = Math.hypot(x1 - x0, z1 - z0); const px = (z1 - z0) / L, pz = -(x1 - x0) / L; portalList = [{ to: Z.exitTo, x: x0 + px * (r0 - 3), z: z0 + pz * (r0 - 3), label: 'Exit' }]; }
  const stoneM = texMat('stone', 0xb8b4c0);
  portalList.forEach((p) => {
    const g = new THREE.Group(); g.userData.dyn = true;
    const y = heightAt(p.x, p.z);
    const col = isDungeon || /Dungeon/.test(p.label) ? 0xb04aff : p.to === 'warfront' ? 0xff4a4a : 0x4ad6ff;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2, 0.3, 8, 24), stoneM); ring.position.y = 2.3; g.add(ring);
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; const k = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.55, 0.75), stoneM); k.position.set(Math.cos(a) * 2.05, 2.3 + Math.sin(a) * 2.05, 0); k.rotation.z = a; g.add(k); }
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.32), mat(col, { emissive: col, ei: 1.2 })); gem.position.set(0, 4.45, 0); g.add(gem);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.8, 24), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })); disc.position.y = 2.3; g.add(disc);
    const orbs = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.18), mat(col, { emissive: col, ei: 1 }), 6); orbs.frustumCulled = false; g.add(orbs);
    const m4 = new THREE.Matrix4();
    animated.push({ update: (t) => { for (let i = 0; i < 6; i++) { const a = t * 1.5 + i * 1.05; m4.makeTranslation(Math.cos(a) * 2.6, 2.3 + Math.sin(a) * 2.6, 0); orbs.setMatrixAt(i, m4); } orbs.instanceMatrix.needsUpdate = true; } });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.95, 0.45, 16), stoneM); base.position.y = 0.1; g.add(base);
    const rune = new THREE.Mesh(new THREE.CircleGeometry(2.4, 24), new THREE.MeshBasicMaterial({ map: runeTex(), color: col, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending })); rune.rotation.x = -Math.PI / 2; rune.position.y = 0.34; g.add(rune);
    const tag = nameplate(p.label, '#bfefff'); tag.position.y = 5.4; g.add(tag);
    mergeStatic(g);
    g.position.set(p.x, y, p.z);
    g.rotation.y = Math.atan2(-p.x, -p.z); // face toward map centre
    animated.push({ update: (t) => { disc.material.opacity = 0.55 + Math.sin(t * 3) * 0.15; disc.rotation.z = t; rune.rotation.z = -t * 0.4; } });
    group.add(g);
    portals.push({ ...p, pos: new THREE.Vector3(p.x, y, p.z) });
  });

  const env = isDungeon ? null : makeEnv(key, Z, style, scene, sky, group, animated, low);
  applyWorldQuality(group, low ? 'low' : 'medium', qctl);
  return {
    group, heightAt, walkable, obstacles, portals, animated,
    // day/night: t01 0 = midnight, .25 sunrise, .5 noon, .75 sunset. Returns the lighting suggestion (null in dungeons).
    setTime: (t01) => (env ? env.setTime(t01) : null),
    // weather: 'rain' | 'snow' | 'ash' | null. Disables the automatic weather cycle. Returns the active kind.
    setWeather: (kind, instant) => (env ? env.setWeather(kind, instant) : null),
    get weather() { return env ? env.weather() : null; },
    light: env ? env.light : null,
    pois: pois.map((p) => ({ type: p.type, x: p.x, z: p.z, rot: p.rot })), // points of interest (debug / minimap)
    setPieces: SETS60.slice(), // Lv60 zone set-pieces {type, x, z} (debug / screenshots)
    // every collider that blocks walking (see CONTRACT-world.md). zoneId optional; null if it is not the loaded zone.
    navObstacles: (zoneId) => (zoneId && zoneId !== key ? null : navData(key, Z, isDungeon, half, obstacles)),
    // fade props between camera and hero; call once per frame. Returns the number of occluders currently faded.
    updateOccluders: (camPos, heroPos) => occUpdate(camPos, heroPos),
    get occluderCount() { return OCC.list.length; },
    // live quality switch: 'low' hides grass/flowers/ferns/critters/particles/smoke/dungeon lights, turns off world
    // shadow casting, shortens tree LOD and stops weather; 'medium'/'high' restore. No zone reload needed.
    applyQuality: (q) => applyWorldQuality(group, q, qctl),
    get quality() { return QUALITY.low ? 'low' : 'medium'; },
    // suggested camera yaw on arrival at the zone's spawn (town: frames Elder Maren beside the fountain). null = keep default.
    spawnView: key === 'town' ? { yaw: 0.22 } : colo ? { yaw: Math.atan2(Z.spawn[0] - colo.x, Z.spawn[1] - colo.z) } : raidA ? { yaw: Math.atan2(Z.spawn[0] - raidA.x, Z.spawn[1] - raidA.z) } : null,
    // ---- raid arena (Cinder Caldera); null / no-ops elsewhere ----
    raid: raidCtl ? raidCtl.info : null,                                     // {center, radius, entrance, bossSpawn, pylons[4], lavafall}
    setRaidPhase: (n, instant) => (raidCtl ? raidCtl.setPhase(n, instant) : null), // 0 idle, 1 ground, 2 sky (rivers widen), 3 enrage
    setArenaRadius: (r, instant) => (raidCtl ? raidCtl.setRadius(r, instant) : null), // safe radius; lava rises outside it. null = reset
    lavaAt: (x, z) => (raidCtl ? raidCtl.lavaAt(x, z) : 0),                // 1 if (x,z) is in lava right now (damage check)
    lavaZones: () => (raidCtl ? raidCtl.zones() : null),
    // ---- The Sunken Colosseum; null / no-ops elsewhere ----
    colo: coloCtl ? coloCtl.info : null,                                    // {center, radius, sandR, gate, gates[3], startRing, antechamber, corridor}
    setTide: (r, instant) => (coloCtl ? coloCtl.setTide(r, instant) : null), // rising-tide safe radius (null = calm)
    tideAt: (x, z) => (coloCtl ? coloCtl.tideAt(x, z) : 0),
    tideRadius: () => (coloCtl ? coloCtl.tideRadius() : null),
    setCrowd: (k) => (coloCtl ? coloCtl.setCrowd(k) : null),             // 0..1 crowd excitement (spectators bob)
    setStartRing: (on) => (coloCtl ? coloCtl.setStartRing(on) : null),
    fadedOccluders: () => OCC.list.filter((o) => OCC.alpha[o.id] < 0.99).map((o) => ({ x: +o.x.toFixed(2), y: +o.y.toFixed(2), z: +o.z.toFixed(2), r: +o.r.toFixed(2), alpha: +OCC.alpha[o.id].toFixed(2) })),
    dispose() { scene.remove(group); group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material?.map) o.material.map.dispose(); }); },
  };
}

// =====================================================================
// terrain: splat-blended painted layers (grass / path / rock / special)
// =====================================================================
function buildTerrain(Z, style, group, heightAt, roadDist, noise, R, trees, flats, special, lake, pond, animated) {
  const size = Z.size, seg = Math.min(LOWQ ? 110 : 160, Math.round(size / (LOWQ ? 2.2 : 1.5))), n1 = seg + 1, half = size / 2, cell = size / seg;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, cnt = pos.count;
  // heights on the grid (PlaneGeometry vertex order: rows of z, columns of x)
  const H = new Float32Array(cnt);
  for (let i = 0; i < cnt; i++) H[i] = heightAt(pos.getX(i), pos.getZ(i));
  // tree shade grid
  const tg = new Map(), tk = (x, z) => (Math.floor(x / 8) + 100) * 1000 + Math.floor(z / 8) + 100;
  trees.forEach((t) => { const k = tk(t[0], t[1]); if (!tg.has(k)) tg.set(k, []); tg.get(k).push(t); });
  const shadeAt = (x, z) => { let s = 0; const cx = Math.floor(x / 8), cz = Math.floor(z / 8); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = tg.get((cx + a + 100) * 1000 + cz + b + 100); if (l) for (const [tx, tz, tr] of l) { const d = Math.hypot(x - tx - 0.6, z - tz - 0.4); if (d < tr) s = Math.max(s, 1 - d / tr); } } return s; };
  const splat = new Float32Array(cnt * 4), cols = new Float32Array(cnt * 3), col = new THREE.Color();
  const pal = Z.ground.map((c) => C(c));
  const town = Z.kind === 'town', snow = Z.snow, lava = Z.lava, dark = Z.dark, pvp = Z.kind === 'pvp';
  const hm = new Float32Array(cnt * 4); // grass heightmap: h, mask(filled later), -, tint
  for (let i = 0; i < cnt; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = H[i];
    pos.setY(i, y);
    const ix = i % n1, iz = Math.floor(i / n1);
    const hx = H[iz * n1 + Math.min(seg, ix + 1)] - H[iz * n1 + Math.max(0, ix - 1)], hz = H[Math.min(seg, iz + 1) * n1 + ix] - H[Math.max(0, iz - 1) * n1 + ix];
    const slope = Math.hypot(hx, hz) / (2 * cell);
    const nz = noise(x / 14 + 3, z / 14 - 7), nz2 = noise(x / 5, z / 5);
    const rd = roadDist(x, z) + (nz2 - 0.5) * 1.6;
    let wRoad = 1 - smooth(1.8, 3.6, rd);
    let wRock = Math.max(smooth(0.42, 0.8, slope + (nz2 - 0.5) * 0.2), smooth(9, 15, y) * 0.8);
    let wSp = 0;
    if (snow) { wSp = smooth(0.62, 0.72, noise(x / 30 + 5, z / 30)) * 0.8; if (lake) { const d = Math.hypot(x - lake.x, z - lake.z); wSp = Math.max(wSp, 1 - smooth(lake.r - 1, lake.r + 3, d + (nz2 - 0.5) * 3)); } }
    else if (lava) { const v = 1 - Math.abs(noise(x / 26 + 11, z / 26 - 4) - 0.5) * 2; wSp = smooth(0.86, 0.95, v) * (1 - wRoad) * (RAID ? smooth(RAID.r + 2, RAID.r + 9, Math.hypot(x - RAID.x, z - RAID.z)) : 1) * smooth(10, 16, Math.min(...flats.map(([fx, fz, fr]) => Math.hypot(x - fx, z - fz) - fr))); }
    else if (dark) wSp = smooth(0.55, 0.68, noise(x / 18 - 4, z / 18 + 2)) * 0.9;
    else if (pvp) { wSp = smooth(0.66, 0.74, nz) * 0.7; for (const [cx, cz, cr] of special) wSp = Math.max(wSp, 1 - smooth(cr * 0.6, cr * 1.4, Math.hypot(x - cx, z - cz))); }
    else wSp = smooth(0.56, 0.66, noise(x / 22 - 9, z / 22 + 4)) * 0.95;
    if (town) { const d = Math.hypot(x, z); if (d < 27) wRoad = 1; }
    if (PATHS.length) { const pd = pathDist(x, z) + (nz2 - 0.5) * 0.9; wRoad = Math.max(wRoad, (1 - smooth(0.8, 1.9, pd)) * 0.85); }
    if (STREAM) { const sd = STREAM.dist(x, z) + (nz2 - 0.5) * 1.2; wRoad = Math.max(wRoad, (1 - smooth(2.6, 4.4, sd)) * 0.9); }
    wRock *= 1 - wRoad;
    if (pond) { const d = Math.hypot(x - pond.x, z - pond.z); if (d < pond.r + 2.5) wRock = Math.max(wRock, (1 - smooth(pond.r - 0.5, pond.r + 2.2, d + (nz2 - 0.5) * 1.5)) * 0.9); }
    wSp *= (1 - wRoad) * (1 - wRock);
    const wBase = Math.max(0, 1 - wRoad - wRock - wSp);
    splat.set([wBase, wRoad, wRock, wSp], i * 4);
    // macro tint: palette hue kept subtle, brightness variation, tree AO, darker valleys
    col.copy(pal[0]).lerp(pal[1], nz);
    const lum = col.r * 0.3 + col.g * 0.59 + col.b * 0.11 || 1;
    col.multiplyScalar(0.22 / lum).addScalar(0.8);
    const sh = shadeAt(x, z);
    col.multiplyScalar((0.9 + nz * 0.2) * (1 - sh * 0.38) * (0.94 + clamp01(y / 12) * 0.12));
    if (lava) { const k = (noise(x / 40 + 20, z / 40 - 13) - 0.5) * 2; col.r *= 1 + 0.28 * k; col.b *= 1 - 0.3 * k; col.multiplyScalar(0.82 + 0.4 * noise(x / 9 + 7, z / 9)); }
    cols.set([col.r, col.g, col.b], i * 3);
    hm[i * 4] = y; hm[i * 4 + 3] = clamp01(nz * 1.2 - 0.1) * (1 - sh * 0.5);
    hm[i * 4 + 2] = wSp;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.setAttribute('splat', new THREE.BufferAttribute(splat, 4));
  geo.computeVertexNormals();
  const texs = style.layers.map((l) => groundTex(l));
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  const emit = style.emit || [0, 0, 0];
  const scales = { cobble: 0.34, 'grass:lush': 0.16, 'grass:flowers': 0.16, 'rock:gray': 0.09 };
  const sc = style.layers.map((l) => scales[l] || (l.startsWith('rock') ? 0.09 : 0.15));
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { tA: { value: texs[0] }, tB: { value: texs[1] }, tC: { value: texs[2] }, tD: { value: texs[3] }, uSc: { value: new THREE.Vector4(...sc) }, uEmit: { value: new THREE.Vector3(...emit) }, uTime: U.time });
    sh.vertexShader = 'attribute vec4 splat; varying vec4 vSplat; varying vec2 vWxz;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSplat = splat; vWxz = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = 'uniform sampler2D tA, tB, tC, tD; uniform vec4 uSc; uniform vec3 uEmit; uniform float uTime; varying vec4 vSplat; varying vec2 vWxz;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
        vec3 cA = texture2D(tA, vWxz * uSc.x).rgb, cB = texture2D(tB, vWxz * uSc.y).rgb, cC = texture2D(tC, vWxz * uSc.z).rgb, cD = texture2D(tD, vWxz * uSc.w).rgb;
        vec4 w = vSplat;
        // height-aware blend: brighter texels win at transitions -> painted, crisp edges
        vec4 hb = w * (vec4(dot(cA, vec3(.33)), dot(cB, vec3(.33)), dot(cC, vec3(.33)), dot(cD, vec3(.33))) * 0.6 + 0.4) + w * 0.6;
        float mx = max(max(hb.x, hb.y), max(hb.z, hb.w));
        hb = max(hb - (mx - 0.32), 0.0) * step(0.001, w);
        hb /= max(hb.x + hb.y + hb.z + hb.w, 1e-4);
        vec3 tcol = cA * hb.x + cB * hb.y + cC * hb.z + cD * hb.w;
        diffuseColor.rgb *= tcol;`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += cD * cD * hb.w * uEmit * (0.85 + 0.15 * sin(uTime * 2.0 + vWxz.x * 0.2));');
  };
  m.customProgramCacheKey = () => 'terrain4';
  const ground = new THREE.Mesh(geo, m); ground.receiveShadow = true; ground.userData.dyn = true; group.add(ground);
  return { hm, n1, seg, half, cell, geo, H };
}

// =====================================================================
// grass: dense tufts recycled around the player (heightmap sampled in the vertex shader)
// =====================================================================
function buildGrassField(group, T, grassOK, style, Z, animated, R, half) {
  const { hm, n1, seg, cell } = T;
  for (let i = 0; i < n1 * n1; i++) { const x = -half + (i % n1) * cell, z = -half + Math.floor(i / n1) * cell; hm[i * 4 + 1] = grassOK(x, z); }
  const data = new Uint16Array(n1 * n1 * 4);
  for (let i = 0; i < data.length; i++) data[i] = THREE.DataUtils.toHalfFloat(hm[i]);
  const tex = new THREE.DataTexture(data, n1, n1, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const focus = { value: new THREE.Vector3() };
  const mkField = (geo, count, win, tint, flowers, inner = 0) => {
    const ig = new THREE.InstancedBufferGeometry(); ig.index = null;
    for (const k of ['position', 'normal', 'color']) ig.setAttribute(k, geo.attributes[k]);
    const off = new Float32Array(count * 4), side = Math.ceil(Math.sqrt(count));
    for (let i = 0; i < count; i++) off.set([((i % side) + R()) / side, (Math.floor(i / side) + R()) / side, R() * TAU, 0.6 + R() * 0.7], i * 4);
    ig.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4)); ig.instanceCount = count;
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uHM: { value: tex }, uFocus: focus, uTime: U.time, uC1: { value: C((tint || [0xffffff])[0]) }, uC2: { value: C((tint || [0, 0xffffff])[1]) } });
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);');
      sh.vertexShader = `uniform sampler2D uHM; uniform vec3 uFocus; uniform float uTime; uniform vec3 uC1, uC2; attribute vec4 aOff;\n` + sh.vertexShader
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float W = ${win.toFixed(1)};
          vec2 base = uFocus.xz - W * 0.5;
          vec2 wp = base + mod(aOff.xy * W - base, W);
          vec2 huv = ((wp + ${half.toFixed(2)}) / ${cell.toFixed(5)} + 0.5) / ${n1.toFixed(1)};
          vec4 hm = texture2D(uHM, huv);
          float dd = length(wp - uFocus.xz);
          float hh = fract(sin(dot(aOff.xy, vec2(12.9898, 78.233))) * 43758.5453);
          float msk = ${flowers ? 'hm.g * max(smoothstep(0.15, 0.5, hm.b), step(hh, 0.38))' : 'hm.g'};
          float s = aOff.w * smoothstep(0.05, 0.5, msk) * (1.0 - smoothstep(W * 0.3, W * 0.48, dd))${inner ? ` * smoothstep(${(inner - 3).toFixed(1)}, ${inner.toFixed(1)}, dd)` : ''};
          float cs = cos(aOff.z), sn = sin(aOff.z);
          vec3 p = transformed * s; p.xz = mat2(cs, -sn, sn, cs) * p.xz;
          float sw = sin(uTime * 1.8 + wp.x * 0.35 + wp.y * 0.27) * 0.16 + sin(uTime * 3.1 + wp.x * 0.9) * 0.05;
          p.x += sw * position.y * s; p.z += sw * 0.5 * position.y * s;
          transformed = p + vec3(wp.x, hm.r - 0.04, wp.y);
          ${flowers ? '' : `float gt = vColor.r; vec3 gb = mix(uC1, uC2, clamp(hm.a * 0.7 + hh * 0.5, 0.0, 1.0));
            gb = mix(gb, gb * vec3(1.3, 1.12, 0.55), step(0.86, hh)); gb = mix(gb, gb * vec3(0.8, 1.05, 1.05), step(hh, 0.1));
            vColor.rgb = mix(gb * 1.15, gb * 1.72 + vec3(0.06, 0.08, 0.01), gt);`}`);
    };
    m.customProgramCacheKey = () => 'grassF' + win + (flowers ? 'f' : '') + n1 + half;
    const mesh = new THREE.Mesh(ig, m); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.userData.dyn = true;
    group.add(mesh);
    return mesh;
  };
  const dry = Z.kind === 'pvp';
  const tuft = tuftGeo(rng(7), 6, dry ? 0.4 : 0.42, 0.15, 0.55, 0x000000, 0xffffff, 2);
  const tuftLo = tuftGeo(rng(8), 7, dry ? 0.4 : 0.42, 0.17, 0.4, 0x000000, 0xffffff, 1);
  mkField(tuft, Z.kind === 'town' ? 2400 : 2500, 28, style.grass);           // dense ring right around the player (curved blades)
  mkField(tuftLo, Z.kind === 'town' ? 1600 : 2200, 60, style.grass, false, 11); // sparse outer ring
  if (!dry && !Z.dark) mkField(flowerGeo(rng(5), [0xffffff, 0xffd84a, 0xff8ab8, 0xb89aff, 0xff7a5a]), 1100, 40, null, true);
  animated.push({ update: (t, dt, f) => focus.value.copy(f) });
}

// =====================================================================
// effects: flames, smoke, ambient particles
// =====================================================================
function flameSystem(list, animated) {
  const g1 = new THREE.ConeGeometry(0.22, 0.75, 7); g1.translate(0, 0.32, 0);
  const g2 = new THREE.ConeGeometry(0.12, 0.45, 6); g2.translate(0, 0.22, 0);
  const outer = new THREE.InstancedMesh(g1, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }), list.length);
  const inner = new THREE.InstancedMesh(g2, new THREE.MeshBasicMaterial({ color: 0xfff6c8 }), list.length);
  const col = new THREE.Color();
  list.forEach(([, , , , c], i) => { col.set(c); outer.setColorAt(i, col); col.lerp(new THREE.Color(0xffffff), 0.6); inner.setColorAt(i, col); });
  const grp = new THREE.Group(); grp.add(outer, inner); grp.userData.dyn = true;
  outer.frustumCulled = inner.frustumCulled = false;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
  animated.push({ update: (t) => {
    list.forEach(([x, y, z, sc], i) => {
      const f = 1 + Math.sin(t * 13 + i * 2.3) * 0.12 + Math.sin(t * 7.3 + i) * 0.08;
      e.set(Math.sin(t * 5 + i) * 0.08, t * 2 + i, Math.cos(t * 6 + i) * 0.08); q.setFromEuler(e);
      m4.compose(v.set(x, y, z), q, s.set(sc * (2 - f), sc * f * 1.1, sc * (2 - f))); outer.setMatrixAt(i, m4);
      m4.compose(v.set(x, y, z), q, s.set(sc, sc * f, sc)); inner.setMatrixAt(i, m4);
    });
    outer.instanceMatrix.needsUpdate = inner.instanceMatrix.needsUpdate = true;
  } });
  return grp;
}
function smokeSystem(src, animated, color) {
  const per = 10, n = src.length * per, g = new THREE.BufferGeometry(), p = new Float32Array(n * 3);
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ color, size: 2.2, map: glowSprite(), transparent: true, opacity: 0.32, depthWrite: false, sizeAttenuation: true }));
  pts.frustumCulled = false; pts.userData.dyn = true;
  animated.push({ update: (t) => {
    for (let i = 0; i < n; i++) { const [x, y, z, s] = src[Math.floor(i / per)], k = ((t * 0.18 * (s || 1) + (i % per) / per) % 1); p[i * 3] = x + Math.sin(k * 4 + i) * 0.6 * k + k * 1.6; p[i * 3 + 1] = y + k * 7 * (s || 1); p[i * 3 + 2] = z + Math.cos(k * 3 + i) * 0.5 * k; }
    g.attributes.position.needsUpdate = true;
  } });
  return pts;
}
function ambientParticles(Z, key, group, animated, R, heightAt, half) {
  const kind = Z.snow ? 'snow' : Z.dark ? 'fireflies' : Z.lava ? 'embers' : Z.kind === 'pvp' ? 'embers' : 'motes';
  const pc = { snow: 600, fireflies: 160, embers: 220, motes: 90 }[kind];
  const pg = new THREE.BufferGeometry(), arr = new Float32Array(pc * 3), base = new Float32Array(pc * 3);
  for (let i = 0; i < pc; i++) { base.set([(R() * 2 - 1) * 45, R() * (kind === 'fireflies' ? 5 : 22), (R() * 2 - 1) * 45], i * 3); }
  arr.set(base);
  pg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const cfg = { snow: [0xffffff, 0.35, 0.9, THREE.NormalBlending], fireflies: [0xd4ff6a, 0.5, 1, THREE.AdditiveBlending], embers: [0xff8a3a, 0.3, 0.9, THREE.AdditiveBlending], motes: [0xfff6c0, 0.3, 0.7, THREE.AdditiveBlending] }[kind];
  const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: cfg[0], size: cfg[1], map: glowSprite(), transparent: true, opacity: cfg[2], depthWrite: false, blending: cfg[3] }));
  pts.frustumCulled = false; pts.userData.dyn = true; group.add(pts);
  const W = 90;
  animated.push({ update: (t, dt, f) => {
    for (let i = 0; i < pc; i++) {
      let x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2];
      if (kind === 'snow') { y = (y - t * 2.2) % 22; if (y < 0) y += 22; x += Math.sin(t * 0.7 + i) * 1.2; }
      else if (kind === 'embers') { y = (y + t * 1.6) % 22; x += Math.sin(t + i) * 1.5; }
      else if (kind === 'fireflies') { x += Math.sin(t * 0.5 + i * 1.3) * 2; z += Math.cos(t * 0.4 + i * 0.7) * 2; y += Math.sin(t * 1.3 + i) * 0.6; }
      else { x += Math.sin(t * 0.2 + i) * 3; y = (y + t * 0.3) % 10 + 0.5; z += Math.cos(t * 0.25 + i) * 3; }
      // wrap around the player
      const wx = f.x + ((((x - f.x) % W) + W * 1.5) % W) - W / 2, wz = f.z + ((((z - f.z) % W) + W * 1.5) % W) - W / 2;
      arr[i * 3] = wx; arr[i * 3 + 1] = (kind === 'snow' || kind === 'embers') ? f.y - 4 + y : heightAt(wx, wz) + y + (kind === 'fireflies' ? 0.6 : 0); arr[i * 3 + 2] = wz;
    }
    pg.attributes.position.needsUpdate = true;
  } });
  if (Z.dark) { // low-lying mist banks
    const mn = 70, mg = new THREE.BufferGeometry(), ma = new Float32Array(mn * 3);
    for (let i = 0; i < mn; i++) { const x = (R() * 2 - 1) * (half - 15), z = (R() * 2 - 1) * (half - 15); ma.set([x, heightAt(x, z) + 1.2, z], i * 3); }
    mg.setAttribute('position', new THREE.BufferAttribute(ma, 3));
    const mist = new THREE.Points(mg, new THREE.PointsMaterial({ color: 0x8a9ac8, size: 26, map: glowSprite(), transparent: true, opacity: 0.16, depthWrite: false }));
    mist.frustumCulled = false; mist.userData.dyn = true; group.add(mist);
  }
}
function smallMushGeo() {
  const b = VB();
  [[0, 0, 0.32, 1], [0.28, 0.15, 0.22, 0.8], [-0.22, 0.2, 0.18, 0.7]].forEach(([x, z, r, h]) => {
    b.add(new THREE.CylinderGeometry(r * 0.25, r * 0.35, h * 0.4, 6), C(0xd8d0c0), M(x, h * 0.2, z));
    b.add(new THREE.SphereGeometry(r, 6, 3, 0, TAU, 0, Math.PI / 2), (p, n, c) => c.set(0x5affd0).multiplyScalar(0.7 + 0.4 * n.y), M(x, h * 0.4, z, 0, 0, 0, 1, 0.6, 1));
  });
  return b.build();
}

// =====================================================================
// Ashen Crags: lava pools with crust rims, vents
// =====================================================================
function buildLava(group, heightAt, obstacles, animated, glows, smokes, R, half, occupied, spawnClear, special) {
  const lt = propTex('lavaflow');
  const lavaM = new THREE.MeshBasicMaterial({ map: lt, color: 0xffffff });
  animated.push({ update: (t) => { lt.offset.set(t * 0.015, t * 0.01); } });
  const rimM = vcMat('lavaRim');
  const rb = VB();
  for (let i = 0; i < 14; i++) {
    let x, z, k = 0; do { x = (R() * 2 - 1) * (half - 25); z = (R() * 2 - 1) * (half - 25); } while ((occupied(x, z, 6) || !spawnClear(x, z)) && k++ < 30);
    const r = 2.5 + R() * 3.5, y = heightAt(x, z);
    const g = new THREE.CircleGeometry(r, 20), p = g.attributes.position;
    for (let j = 1; j < p.count; j++) { const a = Math.atan2(p.getY(j), p.getX(j)); const f = 1 + 0.12 * Math.sin(a * 3 + i) + 0.06 * Math.sin(a * 7); p.setXY(j, p.getX(j) * f, p.getY(j) * f); }
    g.rotateX(-Math.PI / 2); g.translate(x, y + 0.18, z); planarUV(g, 0.12);
    const lv = new THREE.Mesh(g, lavaM); lv.userData.dyn = false; group.add(lv);
    // crust rim: ring of dark rocks
    const nr = Math.round(r * 3);
    for (let j = 0; j < nr; j++) { const a = j / nr * TAU + R() * 0.2, rr2 = r * (1 + 0.12 * Math.sin(a * 3 + i)) + 0.2; const s = 0.35 + R() * 0.45; rb.add(rockGeo(s, i * 10 + j, 0.6, 0), (p, n, c) => c.set(0x2a201c).lerp(C(0xff6a1a), smooth(-0.2, -0.8, n.x * Math.cos(a) + n.z * Math.sin(a)) * 0.6), M(x + Math.cos(a) * rr2, heightAt(x + Math.cos(a) * rr2, z + Math.sin(a) * rr2) + 0.05, z + Math.sin(a) * rr2, 0, R() * 3, 0)); }
    obstacles.push({ x, z, r: r + 0.4, kind: 'lava' });
    special.push([x, z, r + 1.5]);
    glows.push([x, y + 1.2, z, 0xff5a10]);
    if (i % 3 === 0) smokes.push([x, y + 0.5, z, 0.8]);
  }
  const rim = new THREE.Mesh(rb.build(), rimM); rim.castShadow = rim.receiveShadow = true; group.add(rim);
  // steam vents
  for (let i = 0; i < 10; i++) { const x = (R() * 2 - 1) * (half - 20), z = (R() * 2 - 1) * (half - 20); if (occupied(x, z)) continue; const y = heightAt(x, z); const v = mk(new THREE.CylinderGeometry(0.35, 0.9, 0.7, 7), mat(0x2a201c), x, y + 0.2, z); group.add(v); glows.push([x, y + 0.6, z, 0xff6a1a]); smokes.push([x, y + 0.6, z, 1]); }
}

// =====================================================================
// Thornwick village
// =====================================================================
const WALLS = [0xf4ead6, 0xf0dcc0, 0xe8e0d0];
const ROOFS = [0xc0503a, 0x4a6aa8, 0x5a8a4a, 0x9a4a6a];
const SHUTTERS = [0x3a6a9a, 0x9a3a3a, 0x3a7a4a];
function beam(g, wood, face, u0, v0, u1, v1, t = 0.22, out = 0) { // beam in a wall face plane
  const du = u1 - u0, dv = v1 - v0, len = Math.hypot(du, dv);
  const m = new THREE.Mesh(boxT(len + t * 0.5, t, t, 1.5), wood);
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  const [ox, oz, ry, nx, nz] = face; // face origin offset + rotation, along-u vector
  m.position.set(ox + nx * cu, cv, oz + nz * cu);
  m.rotation.set(0, ry, Math.atan2(dv, du), 'YXZ');
  if (out) { m.position.x += Math.sin(ry) * out; m.position.z += Math.cos(ry) * out; }
  g.add(m); return m;
}
function house(group, x, z, w, d, rot, heightAt, obstacles, i, smokes, glows) {
  const g = new THREE.Group();
  const y = heightAt(x, z);
  const two = i % 3 !== 1;
  const plaster = texMat('plaster', WALLS[i % 3]), wood = texMat('wood', 0x7a5232), stone = texMat('stone', 0xd8d0c8), roofM = texMat('shingle', ROOFS[i % 4]);
  const shut = texMat('planks', SHUTTERS[i % 3]), glass = lampMat(0.55);
  g.add(mk(boxT(w + 0.5, 1.4, d + 0.5, 2), stone, 0, 0.0, 0));
  const f1 = 3, f2 = 2.6, y1 = 0.7;
  g.add(mk(boxT(w, f1, d, 2.5), plaster, 0, y1 + f1 / 2, 0));
  let top = y1 + f1, W2 = w, D2 = d;
  if (two) { W2 = w + 0.5; D2 = d + 0.5; g.add(mk(boxT(W2, f2, D2, 2.5), plaster, 0, top + f2 / 2, 0)); }
  const floors = two ? [[y1, f1, w, d], [top, f2, W2, D2]] : [[y1, f1, w, d]];
  if (two) top += f2;
  // timber framing per floor & face
  floors.forEach(([fy, fh, fw, fd], fi) => {
    const faces = [[0, fd / 2 + 0.02, 0, 1, 0, fw], [0, -fd / 2 - 0.02, Math.PI, -1, 0, fw], [fw / 2 + 0.02, 0, Math.PI / 2, 0, -1, fd], [-fw / 2 - 0.02, 0, -Math.PI / 2, 0, 1, fd]];
    faces.forEach(([ox, oz, ry, nx, nz, L], k) => {
      const F = [ox, oz, ry, nx, nz], hl = L / 2;
      beam(g, wood, F, -hl, fy + 0.1, hl, fy + 0.1); beam(g, wood, F, -hl, fy + fh - 0.1, hl, fy + fh - 0.1);
      beam(g, wood, F, -hl + 0.1, fy, -hl + 0.1, fy + fh); beam(g, wood, F, hl - 0.1, fy, hl - 0.1, fy + fh);
      const isFront = k === 0, door = isFront && fi === 0;
      const studs = Math.max(2, Math.round(L / 2.2));
      for (let s = 1; s < studs; s++) { const u = -hl + s * L / studs; if (door && Math.abs(u) < 1) continue; beam(g, wood, F, u, fy, u, fy + fh, 0.18); }
      // diagonal braces at ends
      beam(g, wood, F, -hl + 0.1, fy + 0.2, -hl + Math.min(1.4, L / studs - 0.1), fy + fh * 0.62, 0.16);
      beam(g, wood, F, hl - 0.1, fy + 0.2, hl - Math.min(1.4, L / studs - 0.1), fy + fh * 0.62, 0.16);
      // windows between studs
      for (let s = 0; s < studs; s++) {
        const u = -hl + (s + 0.5) * L / studs; if (door && Math.abs(u) < 1.4) continue; if ((s + k + fi) % 2 && studs > 2) continue;
        const wy = fy + fh * 0.55, ww = Math.min(0.95, L / studs - 0.6);
        if (ww < 0.5) continue;
        const px = ox + nx * u + Math.sin(ry) * 0.04, pz = oz + nz * u + Math.cos(ry) * 0.04;
        g.add(mk(new THREE.BoxGeometry(ww, 1.0, 0.05), glass, px, wy, pz, 0, ry));
        beam(g, wood, F, u - ww / 2, wy - 0.55, u + ww / 2, wy - 0.55, 0.12, 0.05); beam(g, wood, F, u - ww / 2, wy + 0.55, u + ww / 2, wy + 0.55, 0.12, 0.05);
        beam(g, wood, F, u, wy - 0.5, u, wy + 0.5, 0.07, 0.06); beam(g, wood, F, u - ww / 2, wy, u + ww / 2, wy, 0.07, 0.06);
        for (const sd of [-1, 1]) { const sx = ox + nx * (u + sd * (ww / 2 + 0.28)) + Math.sin(ry) * 0.08, sz = oz + nz * (u + sd * (ww / 2 + 0.28)) + Math.cos(ry) * 0.08; g.add(mk(boxT(0.48, 1.12, 0.07, 1), shut, sx, wy, sz, 0, ry)); }
        if (fi === 0 || k === 0) { // flower box
          const bx = ox + nx * u + Math.sin(ry) * 0.25, bz = oz + nz * u + Math.cos(ry) * 0.25;
          g.add(mk(boxT(ww + 0.25, 0.25, 0.32, 1), wood, bx, wy - 0.68, bz, 0, ry));
          for (let f = 0; f < 4; f++) { const fu = u - ww / 2 + (f + 0.5) * (ww / 4); g.add(mk(new THREE.IcosahedronGeometry(0.13, 0), texMat(null, [0xff5a7a, 0xffd84a, 0xff8ad8, 0xffffff][(f + i) % 4]), ox + nx * fu + Math.sin(ry) * 0.27, wy - 0.48, oz + nz * fu + Math.cos(ry) * 0.27)); }
          g.add(mk(new THREE.BoxGeometry(ww + 0.1, 0.12, 0.2), texMat(null, 0x3a7a2a), bx, wy - 0.52, bz, 0, ry));
        }
      }
    });
  });
  // door, frame, step, lantern
  g.add(mk(boxT(1.3, 2.2, 0.14, 1.2), texMat('planks', 0x8a5a3a), 0, y1 + 1.1, d / 2 + 0.05));
  g.add(mk(new THREE.BoxGeometry(0.12, 0.12, 0.1), mat(0xd4a440, { metal: true }), 0.42, y1 + 1.1, d / 2 + 0.14));
  g.add(mk(boxT(1.8, 0.25, 0.9, 1), stone, 0, 0.75, d / 2 + 0.55));
  g.add(mk(new THREE.BoxGeometry(0.28, 0.4, 0.28), lampMat(1), 1.05, y1 + 2.45, d / 2 + 0.28));
  g.add(mk(new THREE.ConeGeometry(0.26, 0.22, 4), texMat(null, 0x2a2a2a), 1.05, y1 + 2.75, d / 2 + 0.28, 0, Math.PI / 4));
  // gabled roof (ridge along x)
  const rh = D2 * 0.5, ov = 0.55, ang = Math.atan2(rh, D2 / 2), run = D2 / 2 + ov, slant = run / Math.cos(ang);
  for (const sd of [-1, 1]) {
    const r = mk(boxT(W2 + 1.1, 0.22, slant + 0.1, 2.2), roofM, 0, top + rh - run / 2 * Math.tan(ang) + 0.1, sd * run / 2, sd * ang, 0, 0);
    g.add(r);
  }
  g.add(mk(boxT(W2 + 1.2, 0.28, 0.32, 1.5), wood, 0, top + rh + 0.02, 0));
  // gable triangles + king post
  for (const sd of [-1, 1]) {
    const tg = new THREE.BufferGeometry();
    const xx = sd * (W2 / 2 + 0.01), vs = [xx, top, -D2 / 2, xx, top, D2 / 2, xx, top + rh, 0];
    tg.setAttribute('position', new THREE.Float32BufferAttribute(sd < 0 ? vs : [vs[0], vs[1], vs[2], vs[6], vs[7], vs[8], vs[3], vs[4], vs[5]], 3));
    tg.setAttribute('uv', new THREE.Float32BufferAttribute(sd < 0 ? [0, 0, D2 / 2.5, 0, D2 / 5, rh / 2.5] : [0, 0, D2 / 5, rh / 2.5, D2 / 2.5, 0], 2));
    tg.computeVertexNormals(); g.add(mk(tg, plaster));
    const F = [xx + sd * 0.02, 0, sd * Math.PI / 2, 0, -sd];
    beam(g, wood, F, 0, top, 0, top + rh, 0.2); beam(g, wood, F, -D2 / 2, top + 0.1, D2 / 2, top + 0.1, 0.2);
    beam(g, wood, F, -D2 / 4, top, 0, top + rh * 0.55, 0.15); beam(g, wood, F, D2 / 4, top, 0, top + rh * 0.55, 0.15);
    // round attic window
    g.add(mk(new THREE.CylinderGeometry(0.32, 0.32, 0.06, 10), glass, xx + sd * 0.03, top + rh * 0.42, 0, 0, 0, Math.PI / 2));
  }
  // chimney
  const cx = W2 * 0.28, cz = -D2 * 0.18, ch = top + rh + 1.0;
  g.add(mk(boxT(0.85, ch - top + 0.6, 0.85, 1.2), stone, cx, (ch + top - 0.6) / 2, cz));
  g.add(mk(boxT(1.05, 0.22, 1.05, 1), stone, cx, ch + 0.05, cz));
  // side props: barrels, crates, bench
  const barrelM = texMat('planks', 0x9a6a3a);
  g.add(mk(new THREE.CylinderGeometry(0.4, 0.36, 0.95, 10), barrelM, w / 2 + 0.6, 0.48, d / 2 - 0.4));
  g.add(mk(new THREE.TorusGeometry(0.4, 0.035, 4, 12), texMat(null, 0x3a3a3a), w / 2 + 0.6, 0.72, d / 2 - 0.4, Math.PI / 2, 0, 0));
  if (i % 2) g.add(mk(boxT(0.8, 0.8, 0.8, 0.8), texMat('wood', 0xb08050), -w / 2 - 0.55, 0.4, d / 2 - 0.6, 0, 0.3));
  else { g.add(mk(boxT(1.6, 0.12, 0.45, 1), wood, -w / 2 + 1.2, 0.55, d / 2 + 0.45)); for (const s of [-0.65, 0.65]) g.add(mk(new THREE.BoxGeometry(0.12, 0.45, 0.4), wood, -w / 2 + 1.2 + s, 0.28, d / 2 + 0.45)); }
  g.position.set(x, y, z); g.rotation.y = rot; group.add(g);
  g.updateMatrixWorld(true);
  const cp = new THREE.Vector3(cx, ch + 0.3, cz).applyMatrix4(g.matrixWorld); smokes.push([cp.x, cp.y, cp.z, 0.8]);
  const lp = new THREE.Vector3(1.05, y1 + 2.45, d / 2 + 0.28).applyMatrix4(g.matrixWorld); glows.push([lp.x, lp.y, lp.z, 0xffc060]);
  navBox(obstacles, x, z, w + 0.5, d + 0.5, rot, 'building');
  g.userData.occR = Math.max(w, d) * 0.62; g.userData.occH = 3.5;
  return g;
}
function stall(group, x, z, rot, heightAt, color, obstacles, kind, glows) {
  const g = new THREE.Group();
  const wood = texMat('wood', 0x9a7048), post = texMat('wood', 0x6a4a2e);
  const cloth = stripeMat(color);
  // awning sloped forward + valance
  const aw = mk(boxT(3.6, 0.1, 2.6, 1), cloth, 0, 2.85, 0.1, 0.18, 0, 0); g.add(aw);
  g.add(mk(boxT(3.6, 0.4, 0.06, 1), cloth, 0, 2.45, 1.42));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(mk(new THREE.CylinderGeometry(0.08, 0.09, sz > 0 ? 2.6 : 3.0, 6), post, sx * 1.55, sz > 0 ? 1.3 : 1.5, sz * 1.05));
  // counter
  g.add(mk(boxT(3.1, 0.95, 1.0, 1.2), texMat('planks', 0x8a6040), 0, 0.48, 1.4));
  g.add(mk(boxT(3.3, 0.08, 1.15, 1.2), wood, 0, 0.98, 1.4));
  // goods
  const top = 1.02;
  if (kind === 'smith') {
    for (let k = 0; k < 3; k++) { g.add(mk(new THREE.BoxGeometry(0.08, 0.9, 0.03), mat(0xc0c8d0, { metal: true }), -1 + k * 0.25, top + 0.45, 1.3, 0, 0, 0.2)); g.add(mk(new THREE.BoxGeometry(0.28, 0.05, 0.05), mat(0x8a6a3a), -1 + k * 0.25 - 0.05, top + 0.1, 1.3, 0, 0, 0.2)); }
    g.add(mk(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 12), mat(0x8a2a2a), 0.4, top + 0.42, 1.2, 1.3, 0, 0)); g.add(mk(new THREE.CylinderGeometry(0.15, 0.15, 0.1, 8), mat(0xd4a440, { metal: true }), 0.4, top + 0.44, 1.25, 1.3, 0, 0));
    for (let k = 0; k < 3; k++) g.add(mk(new THREE.BoxGeometry(0.35, 0.1, 0.16), mat(0x9aa0aa, { metal: true }), 1.0, top + 0.05 + k * 0.1, 1.45));
  } else if (kind === 'jeweler') {
    g.add(mk(new THREE.BoxGeometry(2.4, 0.06, 0.7), mat(0x5a1a6a), 0, top + 0.03, 1.4));
    [0x3ad0ff, 0xff4a8a, 0x6aff6a, 0xffd04a, 0xb06aff].forEach((c, k) => { g.add(mk(new THREE.OctahedronGeometry(0.11), mat(c, { emissive: c, ei: 0.7 }), -0.9 + k * 0.45, top + 0.16, 1.35)); });
    g.add(mk(new THREE.TorusGeometry(0.1, 0.025, 6, 12), mat(0xd4a440, { metal: true }), 0.6, top + 0.12, 1.6, 0.4, 0, 0));
  } else if (kind === 'healer') {
    [0xe8364a, 0x3a6aff, 0x4ae86a, 0xe8364a, 0x3a6aff].forEach((c, k) => { g.add(mk(new THREE.SphereGeometry(0.13, 8, 6), mat(c, { emissive: c, ei: 0.3 }), -1 + k * 0.45, top + 0.14, 1.35)); g.add(mk(new THREE.CylinderGeometry(0.04, 0.05, 0.14, 6), mat(0xd8e8f0), -1 + k * 0.45, top + 0.3, 1.35)); });
    for (let k = 0; k < 4; k++) g.add(mk(new THREE.ConeGeometry(0.12, 0.45, 5), mat(0x5a8a3a), -1.2 + k * 0.8, 2.25, 1.0, Math.PI, 0, 0));
  } else {
    g.add(mk(boxT(0.9, 0.6, 0.6, 0.8), texMat('planks', 0x8a4a20), -0.8, top + 0.3, 1.4)); g.add(mk(new THREE.BoxGeometry(0.95, 0.08, 0.65), mat(0xd4a440, { metal: true }), -0.8, top + 0.35, 1.4));
    g.add(mk(new THREE.CylinderGeometry(0.32, 0.3, 0.8, 10), texMat('planks', 0x9a6a3a), 0.7, top + 0.4, 1.4));
  }
  // hanging sign with icon (atlas cell)
  const cellI = { smith: 0, jeweler: 1, healer: 2, storage: 3 }[kind];
  const sg = boxT(0.9, 0.9, 0.06, 1), uv = sg.attributes.uv;
  // BoxGeometry face uv order per face: (0,1),(1,1),(0,0),(1,0)
  for (let f = 0; f < 6; f++) { const b = f * 4; uv.setXY(b, (cellI + 0.03) / 5, 0.97); uv.setXY(b + 1, (cellI + 0.97) / 5, 0.97); uv.setXY(b + 2, (cellI + 0.03) / 5, 0.03); uv.setXY(b + 3, (cellI + 0.97) / 5, 0.03); }
  const signM = myMats.get('signs') || (myMats.set('signs', finishMat(new THREE.MeshToonMaterial({ map: signAtlas(), gradientMap: vegRamp }), 'sign')), myMats.get('signs'));
  g.add(mk(new THREE.CylinderGeometry(0.06, 0.07, 3.6, 6), post, 1.95, 1.8, 1.3));
  g.add(mk(new THREE.BoxGeometry(1.2, 0.08, 0.08), post, 1.95 + 0.5, 3.4, 1.3));
  g.add(mk(sg, signM, 1.95 + 0.7, 2.85, 1.3, 0, Math.PI / 2 * 0, 0));
  g.position.set(x, heightAt(x, z), z); g.rotation.y = rot; group.add(g);
  obstacles.push({ x: x + Math.sin(rot) * 1.4, z: z + Math.cos(rot) * 1.4, r: 1.3, kind: 'stall' });
  g.userData.occR = 2.4; g.userData.occH = 2.2;
}
function stripeMat(color) {
  const key = 'stripe' + color;
  if (myMats.has(key)) return myMats.get(key);
  const t = canvasTex('stripe' + color, 64, (x, N) => { x.fillStyle = '#f4ecd8'; x.fillRect(0, 0, N, N); x.fillStyle = '#' + new THREE.Color(color).getHexString(); for (let i = 0; i < 4; i++) x.fillRect(i * 16, 0, 8, N); });
  const m = finishMat(new THREE.MeshToonMaterial({ map: t, gradientMap: vegRamp }), 'stripe'); myMats.set(key, m); return m;
}
function clothMat(kind) {
  const key = 'cloth' + kind;
  if (myMats.has(key)) return myMats.get(key);
  const m = new THREE.MeshToonMaterial({ map: bannerTex(kind), gradientMap: vegRamp, side: THREE.DoubleSide, alphaTest: 0.5 });
  finishMat(m, 'cloth', (sh) => { sh.uniforms.uTime = U.time; sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n float wv = (1.0 - uv.y); vec3 wp0 = (modelMatrix * vec4(position,1.0)).xyz; transformed.x += sin(uTime * 2.4 + wp0.y * 1.3 + wp0.x * 0.4 + wp0.z * 0.4) * 0.09 * wv; transformed.z += cos(uTime * 2.0 + wp0.y * 1.1 + wp0.x * 0.3) * 0.12 * wv;'); });
  myMats.set(key, m); return m;
}
function banner(g, kind, x, y, z, ry, w = 0.9, h = 1.8) {
  const pg = new THREE.PlaneGeometry(w, h, 2, 6);
  g.add(mk(pg, clothMat(kind), x, y, z, 0, ry));
  g.add(mk(new THREE.CylinderGeometry(0.03, 0.03, w + 0.25, 5), mat(0x4a3a2a), x, y + h / 2 + 0.03, z, 0, ry, Math.PI / 2));
}
// Solspire (Lv36+ capital on the sun-mesa): the Sun-Crystal hangs over the fountain inside a ring of white sun-pillars
function solspireCrown(group, heightAt, obstacles, animated, glows, ember) {
  ember.material = mat(0xffd84a, { emissive: 0xffb020, ei: 1.6 }); ember.scale.setScalar(2.4);
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.3, 0), mat(0xfff2b0, { emissive: 0xffc840, ei: 1.2 }));
  crystal.scale.set(0.8, 1.9, 0.8); crystal.position.set(0, 8.5, 0); crystal.userData.dyn = true; group.add(crystal);
  glows.push([0, 8.5, 0, 0xffd84a]);
  const rings = [0, 1].map((i) => { const r = new THREE.Mesh(new THREE.TorusGeometry(2.4 + i * 0.7, 0.07, 6, 40), mat(0xffe08a, { emissive: 0xffb020, ei: 1.2, metal: true })); r.position.set(0, 8.5, 0); r.userData.dyn = true; group.add(r); return r; });
  animated.push({ update: (t) => { crystal.rotation.y = t * 0.4; crystal.position.y = 8.5 + Math.sin(t * 0.9) * 0.3; rings[0].rotation.set(t * 0.5, t * 0.3, 0); rings[1].rotation.set(-t * 0.35, 0, t * 0.45); } });
  const white = texMat('stone', 0xf2ece0), goldM = mat(0xe8b84a, { metal: true, rough: 0.3 });
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + Math.PI / 8, x = Math.cos(a) * 9.5, z = Math.sin(a) * 9.5, y = heightAt(x, z);
    group.add(mk(new THREE.CylinderGeometry(0.42, 0.55, 6, 10), white, x, y + 3, z));
    group.add(mk(new THREE.CylinderGeometry(0.75, 0.75, 0.35, 10), white, x, y + 0.17, z));
    group.add(mk(new THREE.ConeGeometry(0.5, 0.9, 8), goldM, x, y + 6.45, z));
    glows.push([x, y + 6.2, z, 0xffd27a]); obstacles.push({ x, z, r: 0.8 });
  }
}
function buildTown(group, heightAt, obstacles, animated, glows, flames, smokes, pond, low, theme) {
  const stone = texMat('stone', 0xd8d0c8), wood = texMat('wood', 0x8a6040);
  // plaza curb + compass inlay (the cobbles are painted into the terrain)
  const curb = new THREE.RingGeometry(26, 27.2, 64, 1); curb.rotateX(-Math.PI / 2); planarUV(curb, 0.5);
  group.add(mk(curb, texMat('stone', 0xb8ae9e), 0, 0.07, 0));
  const inlayM = texMat('stone', 0xe8dcc0), inlay2 = texMat('stone', 0x8a7a6a);
  const ring1 = new THREE.RingGeometry(6.5, 7.3, 48); ring1.rotateX(-Math.PI / 2); planarUV(ring1, 0.6); group.add(mk(ring1, inlay2, 0, 0.05, 0));
  for (let k = 0; k < 8; k++) { const a = k / 8 * TAU, L = k % 2 ? 9 : 13; const s = new THREE.BufferGeometry(); const w = k % 2 ? 0.7 : 1.1; s.setAttribute('position', new THREE.Float32BufferAttribute([Math.cos(a) * 7.3, 0, Math.sin(a) * 7.3, Math.cos(a + w / 7.3) * 7.3, 0, Math.sin(a + w / 7.3) * 7.3, Math.cos(a) * L, 0, Math.sin(a) * L, Math.cos(a) * 7.3, 0, Math.sin(a) * 7.3, Math.cos(a) * L, 0, Math.sin(a) * L, Math.cos(a - w / 7.3) * 7.3, 0, Math.sin(a - w / 7.3) * 7.3], 3)); s.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(18).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); planarUV(s, 0.6); group.add(mk(s, k % 2 ? inlay2 : inlayM, 0, 0.06, 0)); }
  // fountain: tiered basin, animated water, ember crystal
  const fb = new THREE.LatheGeometry([[0, 0], [3.7, 0], [3.8, 0.2], [3.7, 0.95], [3.45, 1.0], [3.3, 0.35], [0, 0.35]].map(([a, b]) => new THREE.Vector2(a, b)), 32);
  group.add(mk(fb, texMat('stone', 0xc8c4cc), 0, 0, 0));
  const waterT = propTex('water');
  animated.push({ update: (t) => { waterT.offset.set(t * 0.02, t * 0.013); } });
  const fwM = waterMat('circle', 0x165a96, 0x48b4dc);
  const w1 = new THREE.CircleGeometry(3.35, 32); w1.rotateX(-Math.PI / 2); group.add(mk(w1, fwM, 0, 0.82, 0));
  group.add(mk(new THREE.CylinderGeometry(0.55, 0.8, 1.6, 10), texMat('stone', 0xc8c4cc), 0, 1.1, 0));
  const fb2 = new THREE.LatheGeometry([[0, 0], [1.6, 0], [1.7, 0.1], [1.6, 0.45], [1.45, 0.5], [1.4, 0.15], [0, 0.15]].map(([a, b]) => new THREE.Vector2(a, b)), 24);
  group.add(mk(fb2, texMat('stone', 0xc8c4cc), 0, 1.9, 0));
  const w2 = new THREE.CircleGeometry(1.42, 24); w2.rotateX(-Math.PI / 2); group.add(mk(w2, fwM, 0, 2.3, 0));
  group.add(mk(new THREE.CylinderGeometry(0.25, 0.35, 0.7, 8), texMat('stone', 0xc8c4cc), 0, 2.6, 0));
  // falling water sheet
  const fallM = new THREE.MeshBasicMaterial({ color: 0xc8eeff, map: waterT, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
  const fall = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.75, 1.45, 24, 1, true), fallM); fall.position.y = 1.55; fall.userData.dyn = true; group.add(fall);
  const ember = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), mat(0xff7a2a, { emissive: 0xff5a00, ei: 1.4 })); ember.position.set(0, 3.35, 0); ember.userData.dyn = true; group.add(ember);
  animated.push({ update: (t) => { ember.rotation.y = t; ember.position.y = 3.35 + Math.sin(t * 2) * 0.15; } });
  glows.push([0, 3.35, 0, 0xff7a2a]);
  obstacles.push({ x: 0, z: 0, r: 3.8 });
  if (theme === 'solspire') solspireCrown(group, heightAt, obstacles, animated, glows, ember);
  // houses ring (same footprint/obstacles as the original layout)
  const spots = [[-30, -24, 0.6], [-34, 8, 1.4], [-28, 30, 2.3], [30, -26, -0.6], [31, 27, -2.3], [12, -34, 0], [-12, 36, 3.14], [20, 36, -2.6], [-40, -6, 1.57], [40, -8, -1.57], [-14, -34, 0.2]];
  const hs = spots.map(([x, z, r], i) => { const w = 7 + (i % 3), d = 6 + (i % 2) * 2; const rot = Math.atan2(-x, -z); return [x, z, w, d, rot, i]; });
  hs.forEach(([x, z, w, d, rot, i]) => house(group, x, z, w, d, rot, heightAt, obstacles, i, smokes, glows));
  // npc stalls
  stall(group, 18, 7.5, 0, heightAt, 0xa83a2a, obstacles, 'smith', glows);
  stall(group, 18, 17.5, 0, heightAt, 0x7a2a8a, obstacles, 'jeweler', glows);
  stall(group, -16, 3.5, 0, heightAt, 0x3a9a5a, obstacles, 'healer', glows);
  stall(group, -16, -12.5, 0, heightAt, 0xc89a2a, obstacles, 'storage', glows);
  // smithy forge + anvil
  const anvil = new THREE.Group();
  anvil.add(mk(new THREE.BoxGeometry(0.5, 0.5, 0.4), mat(0x5a4030), 0, 0.25, 0));
  anvil.add(mk(new THREE.BoxGeometry(1.1, 0.3, 0.45), mat(0x3a3a42, { metal: true }), 0, 0.65, 0));
  anvil.add(mk(new THREE.ConeGeometry(0.22, 0.5, 4), mat(0x3a3a42, { metal: true }), 0.75, 0.68, 0, 0, Math.PI / 4, -Math.PI / 2));
  anvil.position.set(21.5, heightAt(21.5, 12), 12); group.add(anvil);
  const forge = new THREE.Group();
  forge.add(mk(boxT(1.9, 1.2, 1.9, 1), stone, 0, 0.6, 0));
  forge.add(mk(new THREE.CylinderGeometry(0.75, 0.75, 0.1, 12), mat(0xff6a1a, { emissive: 0xff4a00, ei: 1.3 }), 0, 1.22, 0));
  forge.add(mk(boxT(0.8, 3.2, 0.8, 1), stone, 0, 2.6, -0.55));
  forge.position.set(23, heightAt(23, 8), 8); group.add(forge); navBox(obstacles, 23, 8, 1.9, 1.9, 0, 'prop'); obstacles.push({ x: 21.5, z: 12, r: 0.6, kind: 'prop' });
  flames.push([23, heightAt(23, 8) + 1.25, 8, 1.1, 0xff6a1a]);
  glows.push([23, heightAt(23, 8) + 1.6, 8, 0xff7a2a]);
  smokes.push([23, heightAt(23, 8) + 4.3, 7.45, 0.7]);
  // well
  const well = new THREE.Group();
  const wl = new THREE.LatheGeometry([[1.0, 0], [1.15, 0], [1.15, 0.9], [1.25, 0.95], [1.25, 1.05], [0.95, 1.05], [0.95, 0.1]].map(([a, b]) => new THREE.Vector2(a, b)), 16);
  well.add(mk(wl, stone, 0, 0, 0));
  well.add(mk(new THREE.CircleGeometry(0.96, 16), mat(0x1a3a5a), 0, 0.6, 0, -Math.PI / 2));
  for (const s of [-1, 1]) well.add(mk(new THREE.BoxGeometry(0.16, 2.3, 0.16), wood, s * 1.05, 1.15, 0));
  well.add(mk(new THREE.CylinderGeometry(0.07, 0.07, 2.3, 6), wood, 0, 1.9, 0, 0, 0, Math.PI / 2));
  for (const s of [-1, 1]) well.add(mk(boxT(2.7, 0.08, 1.2, 1.2), texMat('shingle', 0xa84a3a), 0, 2.55, s * 0.45, s * 0.6, 0, 0));
  well.add(mk(new THREE.CylinderGeometry(0.18, 0.14, 0.3, 8), texMat('planks', 0x8a5a3a), 0.3, 1.3, 0));
  well.position.set(11, 0, -21); group.add(well); obstacles.push({ x: 11, z: -21, r: 1.6 });
  // lamp posts with lanterns + banners
  const iron = mat(0x2a2a30);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * TAU + 0.2, x = Math.cos(a) * 27, z = Math.sin(a) * 27, y = heightAt(x, z);
    const L = new THREE.Group();
    L.add(mk(new THREE.CylinderGeometry(0.22, 0.3, 0.4, 8), stone, 0, 0.2, 0));
    L.add(mk(new THREE.CylinderGeometry(0.07, 0.1, 3.8, 6), iron, 0, 2.1, 0));
    L.add(mk(new THREE.BoxGeometry(0.9, 0.06, 0.06), iron, 0.35, 3.85, 0));
    L.add(mk(new THREE.BoxGeometry(0.34, 0.45, 0.34), lampMat(1.1), 0.75, 3.5, 0));
    L.add(mk(new THREE.ConeGeometry(0.3, 0.25, 4), iron, 0.75, 3.85, 0, 0, Math.PI / 4));
    if (i % 2 === 0) banner(L, i % 4 ? 'blue' : 'ember', -0.02, 2.4, 0.12, 0, 0.7, 1.5);
    L.position.set(x, y, z); L.rotation.y = -a + Math.PI; group.add(L);
    L.updateMatrixWorld(true); const lp = new THREE.Vector3(0.75, 3.5, 0).applyMatrix4(L.matrixWorld); glows.push([lp.x, lp.y, lp.z, 0xffc060]);
    obstacles.push({ x, z, r: 0.4 });
  }
  // bunting strung between lamp posts
  const bb = VB(), cols = [0xff5a5a, 0xffd84a, 0x5ab4ff, 0x7ae05a, 0xff8ad8];
  for (let i = 0; i < 8; i++) {
    const a0 = i / 8 * TAU + 0.2, a1 = (i + 1) / 8 * TAU + 0.2;
    const p0 = new THREE.Vector3(Math.cos(a0) * 26.4, 3.95, Math.sin(a0) * 26.4), p1 = new THREE.Vector3(Math.cos(a1) * 26.4, 3.95, Math.sin(a1) * 26.4);
    const nf = 12;
    for (let k = 0; k < nf; k++) {
      const t = (k + 0.5) / nf, p = p0.clone().lerp(p1, t); p.y -= Math.sin(t * Math.PI) * 1.1;
      const dir = p1.clone().sub(p0).normalize();
      const tri = new THREE.BufferGeometry(), s = 0.28;
      tri.setAttribute('position', new THREE.Float32BufferAttribute([p.x - dir.x * s, p.y, p.z - dir.z * s, p.x + dir.x * s, p.y, p.z + dir.z * s, p.x, p.y - 0.55, p.z], 3));
      bb.add(tri, C(cols[(k + i) % cols.length]), null, false);
    }
  }
  const bunting = new THREE.Mesh(bb.build(), vcMat('bunting', { side: THREE.DoubleSide })); group.add(bunting);
  // flower planters at plaza edge
  const planterM = texMat('stone', 0xc8b8a0);
  [[-0.9, 21], [2.6, 21], [4.0, 21], [-2.0, 21]].forEach(([a, r]) => {
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    group.add(mk(new THREE.CylinderGeometry(1.1, 1.0, 0.6, 12), planterM, x, 0.3, z)); obstacles.push({ x, z, r: 1.1, kind: 'prop' });
    group.add(mk(new THREE.CylinderGeometry(1.0, 1.0, 0.1, 12), mat(0x4a3020), x, 0.58, z));
    for (let k = 0; k < 9; k++) { const aa = k / 9 * TAU; group.add(mk(new THREE.IcosahedronGeometry(0.22, 0), mat([0xff5a7a, 0xffd84a, 0xffffff, 0xb07aff][k % 4]), x + Math.cos(aa) * 0.6, 0.8, z + Math.sin(aa) * 0.6)); }
    group.add(mk(new THREE.IcosahedronGeometry(0.5, 1), mat(0x4e9a3a), x, 0.85, z));
  });
  // wayfinder signpost near Odo
  const sp = new THREE.Group();
  sp.add(mk(new THREE.CylinderGeometry(0.09, 0.11, 2.8, 6), wood, 0, 1.4, 0));
  [[0.4, 2.4, 0.3], [-0.5, 2.0, -0.4], [0.3, 1.6, 2.2]].forEach(([dx, yy, ry]) => sp.add(mk(boxT(1.2, 0.28, 0.06, 1), texMat('planks', 0xb08050), dx * 0.0 + Math.cos(ry) * 0.5, yy, -Math.sin(ry) * 0.5, 0, ry)));
  sp.position.set(-8.6, 0, 24.2); group.add(sp); obstacles.push({ x: -8.6, z: 24.2, r: 0.3, kind: 'prop' });
  // fences around village edge (posts + rails), gate arches at the two exits
  const fm = texMat('wood', 0x9a7048);
  { // fence colliders: one polyline per run of fence between the two gates
    let run = [];
    const flush = () => { if (run.length > 1) navLine(obstacles, run, 0.6, 'fence'); run = []; };
    for (let i = 0; i <= 128; i++) { const a = i / 128 * TAU, x = Math.cos(a) * 47, z = Math.sin(a) * 47; const gap = (Math.abs(z) < 6.2 && x > 0) || (Math.abs(x) < 6.2 && z < 0); if (gap) flush(); else run.push([x, z]); }
    flush();
  }
  for (let i = 0; i < 64; i++) {
    const a = i / 64 * TAU, x = Math.cos(a) * 47, z = Math.sin(a) * 47;
    if (Math.abs(z) < 7 && x > 0) continue; if (Math.abs(x) < 7 && z < 0) continue;
    const y = heightAt(x, z);
    group.add(mk(new THREE.BoxGeometry(0.26, 1.4, 0.26), fm, x, y + 0.6, z, 0, -a));
    group.add(mk(new THREE.ConeGeometry(0.2, 0.3, 4), fm, x, y + 1.45, z, 0, -a + Math.PI / 4));
    for (const ry of [0.55, 1.0]) group.add(mk(boxT(0.1, 0.14, 4.7, 1.5), fm, x, y + ry, z, 0, -a));
  }
  const gate = (x, z, ry) => {
    const g = new THREE.Group();
    for (const s of [-1, 1]) { g.add(mk(boxT(0.5, 4.4, 0.5, 1.5), wood, s * 6, 2.2, 0)); g.add(mk(boxT(0.9, 0.6, 0.9, 1), stone, s * 6, 0.3, 0)); banner(g, 'ember', s * 6, 2.6, 0.32, 0, 0.8, 1.8); }
    g.add(mk(boxT(13.2, 0.45, 0.6, 1.5), wood, 0, 4.45, 0));
    for (const s of [-1, 1]) g.add(mk(boxT(13.4, 0.15, 1.3, 2.2), texMat('shingle', 0xc0503a), 0, 4.85, s * 0.45, s * 0.55, 0, 0));
    g.add(mk(boxT(2.6, 0.7, 0.08, 1), texMat('planks', 0xb08050), 0, 3.85, 0.33));
    g.position.set(x, heightAt(x, z), z); g.rotation.y = ry; group.add(g);
  };
  gate(47.5, 0, Math.PI / 2); gate(0, -47.5, 0);
  for (const s of [-6, 6]) { obstacles.push({ x: 47.5, z: s, r: 0.55, kind: 'prop' }); obstacles.push({ x: s, z: -47.5, r: 0.55, kind: 'prop' }); }
  // pond with reeds, lily pads, rocks and a little jetty
  if (pond) {
    const wT = propTex('water');
    const pg = new THREE.CircleGeometry(pond.r + 0.9, 28); pg.rotateX(-Math.PI / 2);
    const pw = mk(pg, waterMat('circle', 0x0c4868, 0x3aa4bc), pond.x, -0.35, pond.z); pw.receiveShadow = true; group.add(pw);
    const lily = VB(), pr = rng(77);
    for (let k = 0; k < 9; k++) { const a = pr() * TAU, d = pr() * (pond.r - 1.5); const g = new THREE.CircleGeometry(0.35 + pr() * 0.2, 8, 0.4, TAU - 0.5); g.rotateX(-Math.PI / 2); lily.add(g, C(0x4a9a3a), M(pond.x + Math.cos(a) * d, -0.3, pond.z + Math.sin(a) * d, 0, pr() * 6, 0), false); if (k % 3 === 0) lily.add(new THREE.IcosahedronGeometry(0.12, 0), C(0xffb0d0), M(pond.x + Math.cos(a) * d, -0.22, pond.z + Math.sin(a) * d)); }
    for (let k = 0; k < 14; k++) { const a = k / 14 * TAU + pr() * 0.3, d = pond.r + 0.6 + pr() * 0.8; lily.add(rockGeo(0.35 + pr() * 0.4, k, 0.6, 0), (p, n, c) => c.set(0x8a8a82).lerp(C(0x5a9a3a), smooth(0.5, 0.8, n.y)), M(pond.x + Math.cos(a) * d, heightAt(pond.x + Math.cos(a) * d, pond.z + Math.sin(a) * d), pond.z + Math.sin(a) * d)); }
    group.add(mk(lily.build(), vcMat('lily')));
    const reeds = VB();
    for (let k = 0; k < 16; k++) { const a = pr() * TAU, d = pond.r - 0.4 + pr() * 1.2; reeds.add(tuftGeo(pr, 6, 1.5, 0.07, 0.15, 0x2e5a22, 0x8ab84a, 2), (p, n, c) => c.set(0x3a6a2a).lerp(C(0x9ac85a), clamp01(p.y / 1.5)), M(pond.x + Math.cos(a) * d, -0.4, pond.z + Math.sin(a) * d), true); reeds.add(new THREE.CylinderGeometry(0.06, 0.06, 0.3, 5), C(0x6a3a1a), M(pond.x + Math.cos(a) * d, 1.0, pond.z + Math.sin(a) * d)); }
    group.add(mk(reeds.build(), vcMat('reeds', { side: THREE.DoubleSide, sway: 0.06, swayMin: 0.0 })));
    const jet = new THREE.Group(); const pl = texMat('planks', 0x9a7048);
    jet.add(mk(boxT(1.6, 0.12, 4.2, 1.5), pl, 0, 0.1, 0));
    for (const s of [-0.7, 0.7]) for (const zz of [-1.8, 0, 1.8]) jet.add(mk(new THREE.CylinderGeometry(0.1, 0.1, 1.2, 6), wood, s, -0.4, zz));
    jet.position.set(pond.x + 5.2, 0, pond.z - 3.6); jet.rotation.y = -0.9; group.add(jet);
    obstacles.push({ x: pond.x, z: pond.z, r: pond.r - 0.3, kind: 'water' });
  }
  // hay bales & cart by the east gate
  const hay = texMat('g:grass:dry', 0xffe0a0);
  [[39, -9.5], [40.5, -11], [38, 10]].forEach(([x, z]) => obstacles.push({ x, z, r: 0.8, kind: 'prop' }));
  [[39, -9.5], [40.5, -11], [38, 10]].forEach(([x, z], k) => group.add(mk(new THREE.CylinderGeometry(0.75, 0.75, 1.2, 12), hay, x, heightAt(x, z) + 0.75, z, 0, k, Math.PI / 2)));
  const cart = new THREE.Group();
  cart.add(mk(boxT(2.2, 0.6, 1.3, 1), texMat('planks', 0x8a6040), 0, 0.95, 0));
  for (const s of [-1, 1]) { cart.add(mk(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 12), wood, 0.3, 0.55, s * 0.72, Math.PI / 2, 0, 0)); }
  cart.add(mk(new THREE.BoxGeometry(1.8, 0.08, 0.08), wood, -1.8, 0.7, 0.3)); cart.add(mk(new THREE.BoxGeometry(1.8, 0.08, 0.08), wood, -1.8, 0.7, -0.3));
  for (let k = 0; k < 5; k++) cart.add(mk(new THREE.SphereGeometry(0.22, 8, 6), mat([0xff6a2a, 0xffd84a, 0x8ad84a][k % 3]), -0.6 + k * 0.3, 1.35, (k % 2) * 0.3 - 0.15));
  cart.position.set(36, heightAt(36, 12), 12.5); cart.rotation.y = 0.4; group.add(cart); navBox(obstacles, 35.6, 12.6, 3.0, 1.6, 0.4, 'prop');
}

// =====================================================================
// field camps (NPC outposts)
// =====================================================================
function buildCamp(group, x, z, heightAt, obstacles, glows, flames, smokes, war, key) {
  const y = heightAt(x, z);
  const canvasM = texMat('canvas', war ? 0xc85a4a : key === 'frostveil' ? 0xd8e4f0 : key === 'duskwood' ? 0x9aa88a : 0xffffff), wood = texMat('wood', 0x8a6040);
  // A-frame tent
  const tx = x - 5, tz = z - 4, tent = new THREE.Group();
  for (const s of [-1, 1]) tent.add(mk(boxT(4.2, 0.08, 3.4, 2), canvasM, 0, 1.45, s * 1.15, s * 0.82, 0, 0));
  const back = new THREE.BufferGeometry(); back.setAttribute('position', new THREE.Float32BufferAttribute([-2.05, 0, -2.3, -2.05, 0, 2.3, -2.05, 2.75, 0], 3)); back.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 1, 1.3], 2)); back.computeVertexNormals(); tent.add(mk(back, canvasM));
  tent.add(mk(new THREE.CylinderGeometry(0.06, 0.06, 4.4, 5), wood, 0, 2.8, 0, 0, 0, Math.PI / 2));
  for (const s of [-1, 1]) tent.add(mk(new THREE.CylinderGeometry(0.05, 0.05, 2.9, 5), wood, s * 2.1, 1.4, 0));
  // dark interior, open front flaps, trim, guy ropes & pegs, pennant, bedroll and rug
  const inner = new THREE.BufferGeometry(); inner.setAttribute('position', new THREE.Float32BufferAttribute([-1.98, 0.02, 2.2, -1.98, 0.02, -2.2, -1.98, 2.68, 0, -2.0, 0.05, 2.1, 1.9, 0.05, 2.1, -2.0, 2.55, 0.02, 1.9, 0.05, -2.1, -2.0, 0.05, -2.1, -2.0, 2.55, -0.02, 1.9, 0.05, 2.1, 1.9, 2.55, 0.02, -2.0, 2.55, 0.02, -2.0, 2.55, -0.02, 1.9, 2.55, -0.02, 1.9, 0.05, -2.1], 3));
  inner.computeVertexNormals(); tent.add(mk(inner, texMat(null, 0x3a2c20, { side: THREE.DoubleSide })));
  for (const s of [-1, 1]) { const fl = new THREE.BufferGeometry(); fl.setAttribute('position', new THREE.Float32BufferAttribute(s > 0 ? [2.1, 0, 2.3, 2.1, 2.75, 0, 2.75, 0.2, 1.3] : [2.1, 2.75, 0, 2.1, 0, -2.3, 2.75, 0.2, -1.3], 3)); fl.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0.5, 1.3, 0.8, 0], 2)); fl.computeVertexNormals(); tent.add(mk(fl, texMat('canvas', war ? 0xa84a3a : 0xd8c8a0, { side: THREE.DoubleSide }))); }
  const trimM = mat(war ? 0x8a1a1a : key === 'duskwood' ? 0x3a5a3a : key === 'frostveil' ? 0x4a6a9a : 0xa84a2a);
  for (const s of [-1, 1]) { tent.add(mk(new THREE.BoxGeometry(4.25, 0.18, 0.1), trimM, 0, 0.32, s * 2.12, s * 0.82, 0, 0)); tent.add(mk(new THREE.BoxGeometry(4.25, 0.1, 0.1), trimM, 0, 2.62, s * 0.16, s * 0.82, 0, 0)); }
  for (const [px, pz] of [[-2.1, 2.9], [-2.1, -2.9], [2.1, 2.9], [2.1, -2.9], [-3.0, 0], [3.2, 0]]) {
    const top = Math.abs(px) > 2.5 ? [Math.sign(px) * 2.15, 2.75, 0] : [px * 0.95, 1.0, Math.sign(pz) * 1.9];
    const a = new THREE.Vector3(...top), bb = new THREE.Vector3(px, 0.1, pz), mid = a.clone().add(bb).multiplyScalar(0.5), len = a.distanceTo(bb);
    const rope = mk(new THREE.CylinderGeometry(0.015, 0.015, len, 3), mat(0xd8c89a), mid.x, mid.y, mid.z); rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), a.clone().sub(bb).normalize()); tent.add(rope);
    tent.add(mk(new THREE.CylinderGeometry(0.04, 0.02, 0.35, 4), wood, px, 0.1, pz));
  }
  for (const s of [-1, 1]) tent.add(mk(new THREE.SphereGeometry(0.09, 6, 4), wood, s * 2.25, 2.8, 0));
  tent.add(mk(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 4), wood, -2.1, 3.3, 0));
  { const pn = new THREE.BufferGeometry(); pn.setAttribute('position', new THREE.Float32BufferAttribute([-2.1, 3.85, 0, -2.1, 3.45, 0, -2.1, 3.65, -0.7], 3)); pn.computeVertexNormals(); tent.add(mk(pn, mat(war ? 0xffcc4a : 0xd83a3a, { side: THREE.DoubleSide }))); }
  tent.add(mk(boxT(2.4, 0.06, 1.3, 1), stripeMat(war ? 0x6a2a2a : 0x3a6a8a), 2.8, 0.04, 0));
  tent.add(mk(new THREE.CapsuleGeometry(0.28, 1.4, 3, 6), mat(0x6a4a8a), -0.6, 0.25, 0.8, 0, 0, Math.PI / 2));
  tent.position.set(tx, heightAt(tx, tz), tz); tent.rotation.y = 0.78; group.add(tent); tent.userData.occR = 2.6; tent.userData.occH = 1.4;
  obstacles.push({ x: tx, z: tz, r: 2.4 });
  // campfire
  const fx = x + 3, fz = z - 3, fy = heightAt(fx, fz);
  for (let i = 0; i < 8; i++) group.add(mk(new THREE.DodecahedronGeometry(0.28, 0), mat(0x7a7a7a), fx + Math.cos(i / 8 * TAU) * 0.85, fy + 0.12, fz + Math.sin(i / 8 * TAU) * 0.85, i, i, 0));
  for (let i = 0; i < 4; i++) group.add(mk(new THREE.CylinderGeometry(0.09, 0.11, 1.1, 6), texMat('bark', 0xffffff), fx, fy + 0.25, fz, 0, i * 0.8, 1.2));
  flames.push([fx, fy + 0.2, fz, 1.3, 0xff7a2a]);
  glows.push([fx, fy + 0.9, fz, 0xff8a3a]);
  smokes.push([fx, fy + 1.4, fz, 0.6]);
  obstacles.push({ x: fx, z: fz, r: 1 });
  const pot = new THREE.Group();
  for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; const leg = mk(new THREE.CylinderGeometry(0.035, 0.045, 2.1, 4), wood, Math.cos(a) * 0.55, 0.95, Math.sin(a) * 0.55); leg.rotation.set(Math.sin(a) * 0.28, 0, -Math.cos(a) * 0.28); pot.add(leg); }
  pot.add(mk(new THREE.SphereGeometry(0.32, 8, 6, 0, TAU, Math.PI * 0.35, Math.PI * 0.65), mat(0x2a2a2e, { metal: true }), 0, 1.05, 0));
  pot.add(mk(new THREE.CylinderGeometry(0.01, 0.01, 0.8, 3), mat(0x3a3a3a), 0, 1.55, 0));
  pot.position.set(fx, fy, fz); group.add(pot);
  const stack = new THREE.Group();
  for (let r = 0; r < 3; r++) for (let k = 0; k < 4 - r; k++) stack.add(mk(new THREE.CylinderGeometry(0.16, 0.16, 1.3, 6), texMat('bark', 0xffffff), (k - (3 - r) / 2) * 0.33, 0.17 + r * 0.29, 0, Math.PI / 2, 0, 0));
  stack.position.set(x - 4.2, heightAt(x - 4.2, z + 0.5), z + 0.5); stack.rotation.y = 0.5; group.add(stack);
  navBox(obstacles, x - 4.2, z + 0.5, 1.4, 1.3, 0.5, 'prop'); obstacles.push({ x: x - 2, z: z + 3, r: 0.75, kind: 'prop' }, { x: x - 3.3, z: z + 2.2, r: 0.45, kind: 'prop' }, { x: x + 1.5, z: z + 3.5, r: 0.2, kind: 'prop' });
  for (const [sx, sz] of [[fx - 1.6, fz - 1.2], [fx + 0.4, fz - 2.0]]) { group.add(mk(new THREE.CylinderGeometry(0.3, 0.33, 0.45, 8), texMat('bark', 0xffffff), sx, heightAt(sx, sz) + 0.22, sz)); group.add(mk(new THREE.CylinderGeometry(0.29, 0.29, 0.02, 8), mat(0xc8a070), sx, heightAt(sx, sz) + 0.46, sz)); }
  // logs to sit on, crates, barrel
  group.add(mk(new THREE.CylinderGeometry(0.25, 0.25, 1.6, 8), texMat('bark', 0xffffff), fx + 1.9, fy + 0.25, fz + 0.4, 0, 0.3, Math.PI / 2));
  group.add(mk(boxT(1, 1, 1, 1), texMat('planks', 0xb08050), x - 2, heightAt(x - 2, z + 3) + 0.5, z + 3, 0, 0.3, 0));
  group.add(mk(boxT(0.7, 0.7, 0.7, 1), texMat('planks', 0xa07040), x - 2.2, heightAt(x - 2, z + 3) + 1.35, z + 3.1, 0, 0.8, 0));
  group.add(mk(new THREE.CylinderGeometry(0.4, 0.36, 0.95, 10), texMat('planks', 0x9a6a3a), x - 3.3, heightAt(x - 3.3, z + 2.2) + 0.48, z + 2.2));
  // lantern pole
  const lx = x + 1.5, lz = z + 3.5, ly = heightAt(lx, lz);
  group.add(mk(new THREE.CylinderGeometry(0.06, 0.08, 2.8, 6), wood, lx, ly + 1.4, lz));
  group.add(mk(new THREE.BoxGeometry(0.6, 0.06, 0.06), wood, lx + 0.25, ly + 2.75, lz));
  group.add(mk(new THREE.BoxGeometry(0.25, 0.35, 0.25), lampMat(1.1), lx + 0.5, ly + 2.45, lz));
  glows.push([lx + 0.5, ly + 2.45, lz, 0xffc060]);
  if (war) {
    const pole = new THREE.Group();
    pole.add(mk(new THREE.CylinderGeometry(0.07, 0.09, 5.5, 6), mat(0x3a2a1a), 0, 2.75, 0));
    banner(pole, 'ember', 0, 4.3, 0.1, 0, 1.0, 2.0);
    pole.position.set(x + 6, y, z); group.add(pole); obstacles.push({ x: x + 6, z, r: 0.2, kind: 'prop' });
  }
}

// =====================================================================
// The Warfront: ruined walls, towers, barricades, tents, banners
// =====================================================================
function buildWarfront(group, heightAt, obstacles, glows, flames, smokes, R) {
  const brick = texMat('brickWar', 0xffffff), stone = texMat('stone', 0xc8b8a8), wood = texMat('wood', 0x7a5a3a);
  for (let i = 0; i < 26; i++) {
    const x = (R() * 2 - 1) * 70, z = (R() * 2 - 1) * 60 - 10;
    if (Math.hypot(x, z - 88) < 20 || Math.hypot(x - 10, z - 72) < 12) continue;
    const w = 3 + R() * 6, h = 1.5 + R() * 3, ry = R() * 3, y = heightAt(x, z);
    const g = new THREE.Group();
    // jagged broken top: stacked shrinking blocks
    let cx = -w / 2;
    const n = Math.max(2, Math.round(w / 1.4));
    for (let k = 0; k < n; k++) { const bw = w / n, bh = h * (0.45 + R() * 0.65); g.add(mk(boxT(bw + 0.02, bh, 1.2, 2), brick, cx + bw / 2, bh / 2 - 0.3, 0)); cx += bw; }
    g.add(mk(boxT(w + 0.4, 0.5, 1.6, 2), stone, 0, -0.05, 0));
    for (let k = 0; k < 4; k++) g.add(mk(new THREE.DodecahedronGeometry(0.3 + R() * 0.3, 0), stone, (R() - 0.5) * w, 0.15, (R() < 0.5 ? -1 : 1) * (1 + R()), R(), R(), 0));
    g.position.set(x, y, z); g.rotation.y = ry; group.add(g);
    obstacles.push({ x, z, r: w * 0.45 });
  }
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + 0.78, x = Math.cos(a) * 30, z = Math.sin(a) * 30 - 10, y = heightAt(x, z);
    const t = new THREE.Group();
    t.add(mk(new THREE.CylinderGeometry(2.2, 2.6, 9, 12), texMat('brickWar', 0xe8e0d8), 0, 4.5, 0));
    t.add(mk(new THREE.CylinderGeometry(2.7, 2.5, 0.6, 12), stone, 0, 9.1, 0));
    for (let k = 0; k < 8; k++) { const aa = k / 8 * TAU; t.add(mk(boxT(0.8, 0.8, 0.5, 1), stone, Math.cos(aa) * 2.45, 9.75, Math.sin(aa) * 2.45, 0, -aa + Math.PI / 2)); }
    t.add(mk(new THREE.ConeGeometry(3, 3, 12), texMat('shingle', 0x8a2a2a), 0, 11.6, 0));
    t.add(mk(new THREE.BoxGeometry(1.4, 2.4, 0.3), texMat('planks', 0x5a3a22), 0, 1.2, 2.45));
    t.add(mk(new THREE.BoxGeometry(0.5, 1.0, 0.2), mat(0x1a1410), 0, 6, 2.5));
    const pole = new THREE.Group(); pole.add(mk(new THREE.CylinderGeometry(0.06, 0.06, 3, 5), mat(0x3a2a1a), 0, 1.5, 0)); banner(pole, i % 2 ? 'blue' : 'ember', 0.55, 2.2, 0, 0, 1.0, 1.2);
    pole.position.set(0, 13, 0); t.add(pole);
    t.position.set(x, y, z); t.rotation.y = -a; group.add(t);
    flames.push([x + Math.cos(a) * 2.9, y + 9.6, z + Math.sin(a) * 2.9, 0.9, 0xff7a2a]);
    obstacles.push({ x, z, r: 2.8 });
  }
  // spiked barricades, burnt tents, smoke, weapon debris
  const spikeB = VB(), sw = C(0x6a4a2e), tip = C(0xc8b088);
  for (let i = 0; i < 18; i++) {
    const x = (R() * 2 - 1) * 72, z = (R() * 2 - 1) * 62 - 8; if (Math.hypot(x, z - 80) < 18) continue;
    const ry = R() * 3, y = heightAt(x, z), mtx = M(x, y + 0.6, z, 0, ry, 0);
    for (let k = -1; k <= 1; k++) for (const s of [-1, 1]) spikeB.add(new THREE.CylinderGeometry(0.0, 0.1, 2.4, 5), (p, n, c) => c.copy(sw).lerp(tip, 0), mtx.clone().multiply(M(k * 1.0, 0, 0, s * 0.7, 0, 0)));
    spikeB.add(new THREE.CylinderGeometry(0.11, 0.11, 2.6, 6), sw, mtx.clone().multiply(M(0, 0, 0, 0, 0, Math.PI / 2)));
    obstacles.push({ x, z, r: 1.0 });
  }
  group.add(mk(spikeB.build(), vcMat('spikes')));
  for (let i = 0; i < 6; i++) { const x = (R() * 2 - 1) * 60, z = (R() * 2 - 1) * 50 - 10; smokes.push([x, heightAt(x, z) + 0.5, z, 1.4]); glows.push([x, heightAt(x, z) + 0.4, z, 0xff6a2a]); flames.push([x, heightAt(x, z), z, 0.9, 0xff6a2a]); }
  // arrows stuck in the ground
  const ab = VB();
  for (let i = 0; i < 70; i++) { const x = (R() * 2 - 1) * 70, z = (R() * 2 - 1) * 60 - 10, y = heightAt(x, z); const m4 = M(x, y + 0.35, z, (R() - 0.5) * 0.8, R() * 3, (R() - 0.5) * 0.8); ab.add(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 3), C(0x8a6a3a), m4); ab.add(new THREE.BoxGeometry(0.12, 0.18, 0.01), C(0xeeeeee), m4.clone().multiply(M(0, 0.4, 0))); }
  group.add(mk(ab.build(), vcMat('arrows')));
  // catapult wreck
  const cat = new THREE.Group();
  cat.add(mk(boxT(4, 0.4, 2.2, 1.5), wood, 0, 0.6, 0, 0, 0, 0.12));
  cat.add(mk(boxT(4.6, 0.3, 0.3, 1.5), wood, 0.4, 1.6, 0, 0, 0, 0.6));
  for (const s of [-1, 1]) { cat.add(mk(new THREE.CylinderGeometry(0.7, 0.7, 0.15, 12), wood, 1.2, 0.5, s * 1.2, Math.PI / 2, 0, 0)); cat.add(mk(boxT(0.3, 2.2, 0.3, 1), wood, 0, 1.4, s * 0.9, 0, 0, -0.3)); }
  cat.position.set(-24, heightAt(-24, 12), 12); cat.rotation.y = 0.7; group.add(cat); obstacles.push({ x: -24, z: 12, r: 2.4 });
  smokes.push([-24, heightAt(-24, 12) + 1.5, 12, 1]);
}

// =====================================================================
// dungeons: Mossgrave Barrow, Cinderdeep Forge, Frozen Sepulcher
// =====================================================================
function buildDungeon(key, Z, group, obstacles, animated, glows, flames, R, low) {
  const lava = !!Z.lava, frost = key === 'sepulcher' || (!lava && Z.ground[0] > 0x500000);
  const theme = lava ? 'forge' : frost ? 'frost' : 'barrow';
  const rooms = Z.rooms.map(([x, z, r]) => ({ x, z, r }));
  const cors = [];
  for (let i = 1; i < rooms.length; i++) cors.push([rooms[i - 1].x, rooms[i - 1].z, rooms[i].x, rooms[i].z]);
  const walkable = (x, z) => rooms.some((r) => Math.hypot(x - r.x, z - r.z) < r.r - 0.8) || cors.some((c) => segDist(x, z, ...c) < 2.6);
  const floorT = { barrow: 'flagMoss', forge: 'flagSoot', frost: 'flagFrost' }[theme], brickT = { barrow: 'brickMoss', forge: 'brickSoot', frost: 'brickFrost' }[theme];
  const floorM = texMat(floorT, 0xffffff), floorB = texMat(floorT, 0xd8d8d8);
  if (frost) { floorM.emissive = C(0x0a1a2a); }
  const wallM = texMat(brickT, 0xffffff), capM = texMat('stone', theme === 'frost' ? 0xe8f4ff : theme === 'forge' ? 0x6a5048 : 0x8a9a7a), trimM = texMat('stone', theme === 'frost' ? 0xa8c0d8 : theme === 'forge' ? 0x5a4038 : 0x7a7a6a);
  const lightC = lava ? 0xff6a1a : frost ? 0x7fd8ff : 0xa8f088;
  const accent = { barrow: 'barrow', forge: 'forge', frost: 'frost' }[theme];
  const portalAt = (() => { const [x0, z0, r0] = Z.rooms[0], [x1, z1] = Z.rooms[1], L = Math.hypot(x1 - x0, z1 - z0); return [x0 + (z1 - z0) / L * (r0 - 3), z0 - (x1 - x0) / L * (r0 - 3)]; })();
  const nearCor = (px, pz, d = 3.3) => cors.some((c) => segDist(px, pz, ...c) < d);
  const free = (px, pz, pad = 3) => !nearCor(px, pz, pad + 1.5) && Math.hypot(px - portalAt[0], pz - portalAt[1]) > 4.5;
  const crystalsL = [], rubble = [], bones = [];
  rooms.forEach((r, i) => {
    const fg = new THREE.CircleGeometry(r.r + 0.6, 40); fg.rotateX(-Math.PI / 2); fg.translate(r.x, 0.01, r.z); planarUV(fg, 0.22);
    group.add(mk(fg, i % 2 ? floorB : floorM));
    const segs = Math.max(10, Math.round(r.r * 1.6)), wh = 7;
    for (let k = 0; k < segs; k++) {
      const a = (k + 0.5) / segs * TAU, px = r.x + Math.cos(a) * (r.r + 0.7), pz = r.z + Math.sin(a) * (r.r + 0.7);
      if (nearCor(px, pz)) continue;
      const w = (TAU * (r.r + 0.7)) / segs + 0.25, ry = -a + Math.PI / 2;
      { const wm = mk(boxT(w, wh, 1.4, 3.5), wallM, px, wh / 2, pz, 0, ry); wm.userData.occR = Math.min(w * 0.5, 2.0); group.add(wm); }
      group.add(mk(boxT(w + 0.1, 0.5, 1.8, 2), capM, px, wh + 0.2, pz, 0, ry));
      if (k % 2) group.add(mk(boxT(w * 0.6, 0.45, 0.6, 1.2), capM, px + Math.cos(a) * 0.1, wh + 0.65, pz + Math.sin(a) * 0.1, 0, ry));
      group.add(mk(boxT(w + 0.05, 0.6, 0.4, 2), trimM, r.x + Math.cos(a) * (r.r - 0.05), 0.3, r.z + Math.sin(a) * (r.r - 0.05), 0, ry));
      if (k % 3 === 0) { // pillar with base and capital
        const cx = r.x + Math.cos(a) * (r.r - 0.1), cz = r.z + Math.sin(a) * (r.r - 0.1);
        { const pm = mk(new THREE.CylinderGeometry(0.5, 0.55, wh, 10), trimM, cx, wh / 2, cz); pm.userData.occR = 1.6; group.add(pm); obstacles.push({ x: cx, z: cz, r: 0.6, kind: 'pillar' }); }
        group.add(mk(boxT(1.4, 0.5, 1.4, 1), capM, cx, 0.25, cz, 0, ry)); group.add(mk(boxT(1.4, 0.45, 1.4, 1), capM, cx, wh - 0.1, cz, 0, ry));
      } else if (k % 3 === 1 && R() < 0.55) { // wall decoration: banner / chains / roots / icicles
        const dx = r.x + Math.cos(a) * (r.r - 0.12), dz = r.z + Math.sin(a) * (r.r - 0.12);
        const roll = R();
        if (roll < 0.4) banner(group, accent, dx, 4.2, dz, ry + Math.PI, 1.1, 2.4);
        else if (roll < 0.7) chain(group, dx - Math.cos(a) * 0.2, dz - Math.sin(a) * 0.2, wh - 0.4, 2.5 + R() * 2.5, ry);
        else if (theme === 'frost') for (let j = 0; j < 4; j++) group.add(mk(new THREE.ConeGeometry(0.15 + R() * 0.1, 0.8 + R() * 1.4, 5), mat(0xd8f4ff, { emissive: 0x4a9ad8, ei: 0.3 }), dx + Math.cos(a + Math.PI / 2) * (j - 1.5) * 0.4 - Math.cos(a) * 0.3, wh - 0.6, dz + Math.sin(a + Math.PI / 2) * (j - 1.5) * 0.4 - Math.sin(a) * 0.3, Math.PI, 0, 0));
        else if (theme === 'barrow') for (let j = 0; j < 3; j++) group.add(mk(new THREE.CylinderGeometry(0.04, 0.1, 2 + R() * 2, 4), mat(0x4a3a24), dx - Math.cos(a) * 0.25 + Math.cos(a + Math.PI / 2) * (j - 1) * 0.5, wh - 1.4, dz - Math.sin(a) * 0.25 + Math.sin(a + Math.PI / 2) * (j - 1) * 0.5, 0, 0, (R() - 0.5) * 0.3));
        else group.add(mk(new THREE.TorusGeometry(0.9, 0.18, 6, 10), mat(0x4a4448, { metal: true }), dx - Math.cos(a) * 0.15, 4.5, dz - Math.sin(a) * 0.15, 0, ry, 0));
      }
      if (theme !== 'forge' && R() < 0.35) group.add(mk(new THREE.BoxGeometry(w * 0.7, 0.8 + R() * 1.5, 0.12), mat(frost ? 0xd8f0ff : 0x3e7a2a), r.x + Math.cos(a) * (r.r - 0.04), wh - 0.6, r.z + Math.sin(a) * (r.r - 0.04), 0, ry));
    }
    // wall torches on sconces
    for (let k = 0; k < 2; k++) {
      const a = k * Math.PI + i, tx = r.x + Math.cos(a) * (r.r - 0.25), tz = r.z + Math.sin(a) * (r.r - 0.25);
      if (nearCor(tx, tz, 3.6)) continue;
      group.add(mk(new THREE.BoxGeometry(0.2, 0.7, 0.2), mat(0x3a3438, { metal: true }), tx, 3.2, tz));
      group.add(mk(new THREE.CylinderGeometry(0.22, 0.12, 0.3, 6), mat(0x3a3438, { metal: true }), tx - Math.cos(a) * 0.25, 3.6, tz - Math.sin(a) * 0.25));
      flames.push([tx - Math.cos(a) * 0.25, 3.7, tz - Math.sin(a) * 0.25, 0.85, lightC]);
      glows.push([tx - Math.cos(a) * 0.3, 4.0, tz - Math.sin(a) * 0.3, lightC]);
    }
    // braziers
    const nb = r.r >= 11 ? 2 : 1;
    for (let k = 0; k < nb; k++) {
      const a = i * 1.3 + k * Math.PI + 0.8, d = r.r * 0.62, bx = r.x + Math.cos(a) * d, bz = r.z + Math.sin(a) * d;
      if (!free(bx, bz)) continue;
      const bowl = new THREE.LatheGeometry([[0, 0], [0.75, 0.05], [0.85, 0.45], [0.7, 0.5], [0, 0.35]].map(([u, v]) => new THREE.Vector2(u, v)), 12);
      group.add(mk(bowl, mat(0x3a3438, { metal: true }), bx, 1.05, bz));
      for (let j = 0; j < 3; j++) group.add(mk(new THREE.CylinderGeometry(0.05, 0.07, 1.2, 5), mat(0x2a2428, { metal: true }), bx + Math.cos(j * 2.1) * 0.45, 0.55, bz + Math.sin(j * 2.1) * 0.45, Math.sin(j * 2.1) * 0.3, 0, -Math.cos(j * 2.1) * 0.3));
      group.add(mk(new THREE.CylinderGeometry(0.62, 0.62, 0.08, 10), mat(lightC, { emissive: lightC, ei: 1.2 }), bx, 1.42, bz));
      flames.push([bx, 1.42, bz, 1.6, lightC]);
      glows.push([bx, 2.1, bz, lightC]);
      obstacles.push({ x: bx, z: bz, r: 0.8 });
    }
    // one light per room (cheaper than per torch)
    { const L = new THREE.PointLight(lightC, theme === 'barrow' ? 30 : theme === 'frost' ? 40 : 55, r.r * 3.2, 1.4); L.position.set(r.x, 5.5, r.z); L.userData.q = 'med'; group.add(L); }
    // rubble, bones, crystals along walls
    for (let k = 0; k < 7; k++) { const a = R() * TAU, d = r.r - 0.8 - R() * 1.2, px = r.x + Math.cos(a) * d, pz = r.z + Math.sin(a) * d; if (nearCor(px, pz, 3) || Math.hypot(px - portalAt[0], pz - portalAt[1]) < 4.5) continue; const sc = 0.6 + R() * 0.8; rubble.push([px, pz, sc, R() * 6, 0]); obstacles.push({ x: px, z: pz, r: 0.75 * sc, kind: 'rubble' }); }
    for (let k = 0; k < 5; k++) { const a = R() * TAU, d = R() * (r.r - 2.5), px = r.x + Math.cos(a) * d, pz = r.z + Math.sin(a) * d; bones.push([px, pz, 0.8 + R() * 0.5, R() * 6, 0]); }
    for (let k = 0; k < (i === rooms.length - 1 ? 5 : 2); k++) { const a = R() * TAU, d = r.r - 1.1, px = r.x + Math.cos(a) * d, pz = r.z + Math.sin(a) * d; if (!free(px, pz, 2)) continue; const sc = 0.8 + R() * 0.7; crystalsL.push([px, pz, sc, R() * 6, 0]); obstacles.push({ x: px, z: pz, r: 0.45 * sc + 0.15, kind: 'crystal' }); }
    // theme set pieces
    if (theme === 'barrow' && i > 0 && i < rooms.length - 1) { const a = i * 2.1, px = r.x + Math.cos(a) * r.r * 0.45, pz = r.z + Math.sin(a) * r.r * 0.45; if (free(px, pz)) { sarcophagus(group, px, pz, a, capM, trimM); obstacles.push({ x: px, z: pz, r: 1.4 }); } }
    if (theme === 'frost' && i > 0) { const a = i * 2.4, px = r.x + Math.cos(a) * r.r * 0.5, pz = r.z + Math.sin(a) * r.r * 0.5; if (free(px, pz)) { sarcophagus(group, px, pz, a, texMat('stone', 0xd8ecff), mat(0xbfeaff, { emissive: 0x3a8ad8, ei: 0.35 })); obstacles.push({ x: px, z: pz, r: 1.4 }); } }
    if (theme === 'forge' && i % 2 === 0 && i > 0) { const a = i * 1.7, px = r.x + Math.cos(a) * r.r * 0.5, pz = r.z + Math.sin(a) * r.r * 0.5; if (free(px, pz)) { const an = new THREE.Group(); an.add(mk(new THREE.BoxGeometry(0.7, 0.6, 0.5), mat(0x2a2224), 0, 0.3, 0)); an.add(mk(new THREE.BoxGeometry(1.4, 0.38, 0.6), mat(0x3a3a42, { metal: true }), 0, 0.78, 0)); an.add(mk(new THREE.ConeGeometry(0.28, 0.6, 4), mat(0x3a3a42, { metal: true }), 0.95, 0.8, 0, 0, Math.PI / 4, -Math.PI / 2)); an.position.set(px, 0, pz); an.rotation.y = a; group.add(an); obstacles.push({ x: px, z: pz, r: 1 }); } }
  });
  // corridors: floors, walls with caps, arches at both ends
  cors.forEach(([ax, az, bx, bz]) => {
    const len = Math.hypot(bx - ax, bz - az), ang = Math.atan2(bx - ax, bz - az);
    const fg = new THREE.PlaneGeometry(5.6, len); fg.rotateX(-Math.PI / 2); fg.rotateY(ang); fg.translate((ax + bx) / 2, 0.005, (az + bz) / 2); planarUV(fg, 0.22);
    group.add(mk(fg, floorM));
    const r0 = rooms.find((r) => r.x === ax && r.z === az), r1 = rooms.find((r) => r.x === bx && r.z === bz);
    const startD = r0.r + 0.2, endD = len - r1.r - 0.2, cl = endD - startD;
    const dirx = (bx - ax) / len, dirz = (bz - az) / len;
    if (cl > 0.5) for (const sd of [-1, 1]) {
      const t = (startD + cl / 2) / len, cx = ax + (bx - ax) * t, cz = az + (bz - az) * t;
      const nx = Math.cos(ang) * sd * 3.5, nz = -Math.sin(ang) * sd * 3.5;
      group.add(mk(boxT(1.4, 6, cl, 3.5), wallM, cx + nx, 3, cz + nz, 0, ang));
      group.add(mk(boxT(1.8, 0.5, cl, 2), capM, cx + nx, 6.2, cz + nz, 0, ang));
    }
    // arches where the corridor meets each room
    for (const [d, rr] of [[r0.r + 0.4, r0], [len - r1.r - 0.4, r1]]) {
      const cx = ax + dirx * d, cz = az + dirz * d, g = new THREE.Group();
      for (const s of [-1, 1]) { g.add(mk(boxT(1.2, 5.6, 1.6, 2), trimM, s * 3.3, 2.8, 0)); g.add(mk(boxT(1.5, 0.5, 1.9, 1), capM, s * 3.3, 0.25, 0)); }
      const arch = new THREE.TorusGeometry(3.3, 0.6, 6, 14, Math.PI); g.add(mk(arch, trimM, 0, 5.6, 0));
      g.add(mk(boxT(1.0, 1.1, 1.0, 1), capM, 0, 8.9, 0));
      g.add(mk(new THREE.OctahedronGeometry(0.35), mat(lightC, { emissive: lightC, ei: 1 }), 0, 8.9, 0.6));
      g.position.set(cx, 0, cz); g.rotation.y = ang; g.userData.occR = 3.6; g.userData.occH = 4.5; group.add(g);
      glows.push([cx, 8.9, cz, lightC]);
    }
  });
  // lava pools (forge) as before, now with flowing texture and rims
  if (lava) {
    const lt = propTex('lavaflow'); const lavaM = new THREE.MeshBasicMaterial({ map: lt });
    animated.push({ update: (t) => lt.offset.set(t * 0.02, t * 0.012) });
    rooms.forEach((r, i) => { if (i % 2) {
      const x = r.x + r.r * 0.45, z = r.z - r.r * 0.3;
      const g = new THREE.CircleGeometry(2.2, 16); g.rotateX(-Math.PI / 2); g.translate(x, 0.04, z); planarUV(g, 0.2); group.add(mk(g, lavaM));
      const rim = new THREE.TorusGeometry(2.3, 0.28, 5, 18); group.add(mk(rim, mat(0x2a1a14), x, 0.08, z, Math.PI / 2, 0, 0));
      obstacles.push({ x, z, r: 2.4 }); glows.push([x, 0.8, z, 0xff5a10]);
    } });
    // lava channels along the boss room
    const br = rooms[rooms.length - 1];
    for (const s of [-1, 1]) { const g = new THREE.PlaneGeometry(1.2, br.r * 1.4); g.rotateX(-Math.PI / 2); g.translate(br.x + s * br.r * 0.62, 0.03, br.z); planarUV(g, 0.25); group.add(mk(g, lavaM)); glows.push([br.x + s * br.r * 0.62, 0.6, br.z, 0xff5a10]); }
  }
  // boss room: glowing rune circle & altar
  const br = rooms[rooms.length - 1];
  const rune = new THREE.Mesh(new THREE.CircleGeometry(br.r * 0.55, 40), new THREE.MeshBasicMaterial({ map: runeTex(), color: lightC, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  rune.rotation.x = -Math.PI / 2; rune.position.set(br.x, 0.04, br.z); rune.userData.dyn = true; group.add(rune);
  animated.push({ update: (t) => { rune.rotation.z = t * 0.1; rune.material.opacity = 0.4 + Math.sin(t * 1.5) * 0.15; } });
  { const a = Math.atan2(br.z - rooms[rooms.length - 2].z, br.x - rooms[rooms.length - 2].x), px = br.x + Math.cos(a) * (br.r - 3), pz = br.z + Math.sin(a) * (br.r - 3);
    const alt = new THREE.Group(); alt.add(mk(boxT(4, 0.6, 2.6, 2), capM, 0, 0.3, 0)); alt.add(mk(boxT(3, 0.5, 1.8, 2), trimM, 0, 0.85, 0)); alt.add(mk(boxT(1.6, 3.2, 0.6, 2), capM, 0, 2.6, -0.6));
    alt.add(mk(new THREE.OctahedronGeometry(0.5), mat(lightC, { emissive: lightC, ei: 1.3 }), 0, 4.6, -0.6));
    alt.position.set(px, 0, pz); alt.rotation.y = -a - Math.PI / 2; alt.userData.occR = 2.4; alt.userData.occH = 2; group.add(alt); glows.push([px, 4.6, pz, lightC]); obstacles.push({ x: px, z: pz, r: 1.8 });
    for (const s of [-1, 1]) { const bx = px + Math.cos(a + Math.PI / 2) * s * 3.4, bz = pz + Math.sin(a + Math.PI / 2) * s * 3.4; banner(group, accent, bx, 3.4, bz, -a - Math.PI / 2, 1.3, 3); group.add(mk(new THREE.CylinderGeometry(0.08, 0.1, 5.4, 6), trimM, bx - Math.cos(a) * 0.15, 2.7, bz - Math.sin(a) * 0.15)); obstacles.push({ x: bx - Math.cos(a) * 0.15, z: bz - Math.sin(a) * 0.15, r: 0.3, kind: 'prop' }); } }
  // instanced clutter
  const instD = (geo, material, list, y = 0, occ = null) => { if (!list.length) return; const im = new THREE.InstancedMesh(geo, material, list.length); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(); list.forEach(([x, z, s, r], i) => { q.setFromEuler(e.set(0, r, 0)); m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s)); im.setMatrixAt(i, m4); }); im.castShadow = im.receiveShadow = true;
    if (occ) geo.setAttribute('aOcc', new THREE.InstancedBufferAttribute(Float32Array.from(list, ([x, z, s]) => occAdd(x, y + occ.h * s, z, occ.r * s)), 1));
    group.add(im); };
  const rockC = theme === 'frost' ? [0x8aa0b4, 0xf0f8ff] : theme === 'forge' ? [0x3a2a24, null] : [0x4a5040, 0x3e7a2a];
  instD(SPECIES.rockCluster({ rock: rockC[0], cap: rockC[1], seed: 3 }), vcMat('dRubble' + theme), rubble, 0, { h: 0.5, r: 1.1 });
  instD(boneGeo(), vcMat('bones'), bones); group.children[group.children.length - 1].castShadow = false;
  const cc = theme === 'frost' ? [0x2a78c8, 0xc8f4ff, 0x2a7ad8] : theme === 'forge' ? [0xa82a08, 0xffb04a, 0xff4a00] : [0x2a8a3a, 0xc8ffb0, 0x3ad84a];
  instD(SPECIES.crystal({ lo: cc[0], hi: cc[1], seed: 2 }), vcMat('dCrystal' + theme, { emissive: cc[2], ei: 0.6 }), crystalsL, 0, { h: 1.1, r: 1.4 });
  crystalsL.forEach(([x, z, s]) => glows.push([x, 1.2 * s, z, cc[1]]));
  // drifting dust / embers / snow motes inside the dungeon (hidden on Low)
  {
    const pc = 140, pg = new THREE.BufferGeometry(), arr = new Float32Array(pc * 3), base = [];
    for (let i = 0; i < pc; i++) { const r = rooms[i % rooms.length], a = R() * TAU, d = R() * r.r; base.push([r.x + Math.cos(a) * d, R() * 6, r.z + Math.sin(a) * d]); }
    pg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: lava ? 0xff8a3a : frost ? 0xe8f8ff : 0xb8ff9a, size: 0.22, map: glowSprite(), transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
    pts.frustumCulled = false; pts.userData.dyn = true; pts.userData.q = 'med'; group.add(pts);
    animated.push({ update: (t) => { if (QUALITY.low) return; for (let i = 0; i < pc; i++) { const [x, y, z] = base[i]; arr[i * 3] = x + Math.sin(t * 0.3 + i) * 1.5; arr[i * 3 + 1] = lava ? (y + t * 0.8) % 6 : frost ? 6 - ((6 - y + t * 0.5) % 6) : y + Math.sin(t * 0.7 + i) * 0.5; arr[i * 3 + 2] = z + Math.cos(t * 0.25 + i) * 1.5; } pg.attributes.position.needsUpdate = true; } });
  }
  // ---- room identities: crypt candles & sarcophagus rows, forge pipes/gears/cranes, frozen icicles & statues ----
  const iciL = [], molten = new THREE.MeshBasicMaterial({ map: propTex('lavaflow') });
  rooms.forEach((r, i) => {
    if (theme === 'barrow') {
      for (let k = 0; k < 4; k++) { const a = (k + 0.5) / 4 * TAU + i, d = r.r - 1.0, x = r.x + Math.cos(a) * d, z = r.z + Math.sin(a) * d; if (!free(x, z, 1)) continue;
        for (let c2 = 0; c2 < 3; c2++) { const ox = x + Math.cos(c2 * 2.1) * 0.25, oz = z + Math.sin(c2 * 2.1) * 0.25, h = 0.3 + c2 * 0.18; group.add(mk(new THREE.CylinderGeometry(0.06, 0.07, h, 6), mat(0xf0e8d0), ox, h / 2, oz)); flames.push([ox, h, oz, 0.22, 0xffc860]); }
        glows.push([x, 0.9, z, 0xffc860]); }
      if (i === 2 || i === 3) for (const s of [-1, 1]) for (const k of [-1, 1]) { const x = r.x + s * r.r * 0.5, z = r.z + k * 3.2; if (!free(x, z, 1.5)) continue; sarcophagus(group, x, z, 0, capM, trimM); obstacles.push({ x, z, r: 1.4 }); }
    }
    if (theme === 'forge') {
      for (let k = 0; k < 3; k++) { const a = (k + 0.3) / 3 * TAU + i, x = r.x + Math.cos(a) * (r.r - 0.25), z = r.z + Math.sin(a) * (r.r - 0.25); if (nearCor(x, z, 4.5)) continue;
        group.add(mk(new THREE.CylinderGeometry(0.22, 0.22, 4.5, 8), mat(0x6a5a50, { metal: true }), x, 5.4, z, 0, -a, Math.PI / 2));
        if (k === 1) { const gx = x - Math.cos(a) * 0.15, gz = z - Math.sin(a) * 0.15; group.add(mk(new THREE.TorusGeometry(1.1, 0.2, 5, 12), mat(0x5a4a44, { metal: true }), gx, 3.2, gz, 0, -a + Math.PI / 2, 0)); for (let sp = 0; sp < 3; sp++) group.add(mk(new THREE.BoxGeometry(0.15, 2.1, 0.12), mat(0x5a4a44, { metal: true }), gx, 3.2, gz, 0, -a + Math.PI / 2, sp * Math.PI / 3)); } }
      if (i === 2 || i === 4) { const dx = Math.cos(i), dz = Math.sin(i);
        for (const s of [-1, 1]) { const cxp = r.x + dx * s * (r.r - 1.3), czp = r.z + dz * s * (r.r - 1.3); const pm = mk(boxT(0.5, 8, 0.5, 2), texMat('wood', 0x6a4a2e), cxp, 4, czp); pm.userData.occR = 1.5; group.add(pm); obstacles.push({ x: cxp, z: czp, r: 0.45, kind: 'prop' }); }
        group.add(mk(boxT(0.45, 0.45, (r.r - 1.3) * 2 + 0.5, 2), texMat('wood', 0x6a4a2e), r.x, 7.9, r.z, 0, Math.atan2(dx, dz), 0));
        chain(group, r.x + dx * 1.5, r.z + dz * 1.5, 7.6, 3.6, i);
        const cru = new THREE.LatheGeometry([[0, 0], [0.7, 0.05], [0.85, 0.9], [0.75, 0.95]].map(([u, v]) => new THREE.Vector2(u, v)), 10); group.add(mk(cru, mat(0x3a3438, { metal: true }), r.x + dx * 1.5, 3.1, r.z + dz * 1.5));
        group.add(mk(new THREE.CircleGeometry(0.72, 10), molten, r.x + dx * 1.5, 3.95, r.z + dz * 1.5, -Math.PI / 2, 0, 0)); glows.push([r.x + dx * 1.5, 4.3, r.z + dz * 1.5, 0xff7a2a]); }
      if (i === 1 || i === 3) { const a = i * 2.2, x = r.x + Math.cos(a) * (r.r - 2.2), z = r.z + Math.sin(a) * (r.r - 2.2); if (free(x, z, 2)) { const tr = new THREE.PlaneGeometry(1.0, 6); tr.rotateX(-Math.PI / 2); tr.rotateY(-a); planarUV(tr, 0.25); tr.translate(x, 0.04, z); group.add(mk(tr, molten)); group.add(mk(new THREE.BoxGeometry(1.3, 0.2, 6.2), mat(0x2a1a14), x, 0.0, z, 0, -a, 0)); glows.push([x, 0.6, z, 0xff5a10]); obstacles.push({ x, z, r: 1.2 }); } }
    }
    if (theme === 'frost') {
      const segs = Math.round(r.r * 2.4);
      for (let k = 0; k < segs; k++) { const a = (k + 0.5) / segs * TAU, x = r.x + Math.cos(a) * (r.r - 0.05), z = r.z + Math.sin(a) * (r.r - 0.05); if (nearCor(x, z, 3.4)) continue; iciL.push([x, z, 0.6 + R() * 0.9, R() * 6]); }
      if (i > 0 && i < rooms.length - 1) for (const s of [-1, 1]) { const a = i * 1.9 + s * 0.9, x = r.x + Math.cos(a) * (r.r - 2.2), z = r.z + Math.sin(a) * (r.r - 2.2); if (!free(x, z, 1.5)) continue; const st = new THREE.Group(), im = mat(0xbfeaff, { emissive: 0x3a8ad8, ei: 0.35 }); st.add(mk(boxT(1.2, 0.5, 1.2, 1), capM, 0, 0.25, 0)); st.add(mk(new THREE.BoxGeometry(0.9, 1.4, 0.5), im, 0, 1.6, 0)); st.add(mk(new THREE.SphereGeometry(0.32, 8, 6), im, 0, 2.6, 0)); st.add(mk(new THREE.BoxGeometry(0.12, 2, 0.12), mat(0xd8e8f0, { metal: true }), 0.55, 1.5, 0.25)); st.userData.occR = 1.3; st.userData.occH = 1.5; st.position.set(x, 0, z); st.rotation.y = Math.atan2(r.x - x, r.z - z); group.add(st); obstacles.push({ x, z, r: 0.9 }); glows.push([x, 2.2, z, 0x7fd8ff]); }
    }
  });
  if (iciL.length) { const ic = new THREE.ConeGeometry(0.13, 1, 5); ic.rotateX(Math.PI); ic.translate(0, -0.5, 0); instD(ic, mat(0xd8f4ff, { emissive: 0x4a9ad8, ei: 0.3 }), iciL, 6.95); }
  if (theme === 'frost') { // frozen throne behind the boss altar
    const pr = rooms[rooms.length - 2], a = Math.atan2(br.z - pr.z, br.x - pr.x), px = br.x + Math.cos(a) * (br.r - 1.3), pz = br.z + Math.sin(a) * (br.r - 1.3);
    const th = new THREE.Group(), im = mat(0xbfeaff, { emissive: 0x3a8ad8, ei: 0.4 });
    th.add(mk(new THREE.CylinderGeometry(2.2, 2.4, 0.4, 10), capM, 0, 0.2, 0)); th.add(mk(new THREE.CylinderGeometry(1.7, 1.9, 0.4, 10), capM, 0, 0.6, 0));
    th.add(mk(boxT(1.6, 0.6, 1.3, 1), trimM, 0, 1.1, 0)); th.add(mk(boxT(1.6, 3.2, 0.35, 1), trimM, 0, 2.4, -0.55));
    for (let k = 0; k < 5; k++) th.add(mk(new THREE.ConeGeometry(0.2, 1.2 + (2 - Math.abs(k - 2)) * 0.5, 5), im, -0.8 + k * 0.4, 4.3 + (2 - Math.abs(k - 2)) * 0.2, -0.55));
    th.position.set(px, 0, pz); th.rotation.y = -a - Math.PI / 2; th.userData.occR = 2.4; th.userData.occH = 2; group.add(th); glows.push([px, 4.5, pz, 0x7fd8ff]); obstacles.push({ x: px, z: pz, r: 1.8 });
  }
  Z._rooms = rooms;
  return walkable;
}
function chain(group, x, z, top, len, ry) {
  const n = Math.round(len / 0.32), m = mat(0x5a5458, { metal: true });
  for (let k = 0; k < n; k++) group.add(mk(new THREE.TorusGeometry(0.12, 0.035, 4, 8), m, x, top - k * 0.3, z, 0, ry + (k % 2) * Math.PI / 2, 0));
}
function sarcophagus(group, x, z, a, lidM, baseM) {
  const g = new THREE.Group();
  g.add(mk(boxT(1.4, 0.9, 2.6, 1.5), baseM, 0, 0.45, 0));
  g.add(mk(boxT(1.55, 0.25, 2.75, 1.5), lidM, 0, 1.0, 0));
  g.add(mk(new THREE.SphereGeometry(0.3, 8, 6), lidM, 0, 1.25, -0.9));
  g.add(mk(boxT(0.7, 0.2, 1.4, 1), lidM, 0, 1.2, 0.2));
  g.position.set(x, 0, z); g.rotation.y = a; g.userData.occR = 1.6; g.userData.occH = 0.7; group.add(g);
}
function boneGeo() {
  const b = VB(), c = C(0xe8e0c8);
  b.add(new THREE.SphereGeometry(0.22, 8, 6), c, M(0, 0.2, 0, 0, 0, 0, 1, 0.9, 1.1));
  b.add(new THREE.BoxGeometry(0.06, 0.06, 0.06), C(0x1a1410), M(-0.08, 0.24, 0.2));
  b.add(new THREE.BoxGeometry(0.06, 0.06, 0.06), C(0x1a1410), M(0.08, 0.24, 0.2));
  b.add(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 5), c, M(0.5, 0.05, 0.1, 0, 0.4, Math.PI / 2));
  b.add(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 5), c, M(-0.4, 0.05, -0.3, 0, -0.7, Math.PI / 2));
  return b.build();
}

// =====================================================================
// night-brightening lamps & glows
// =====================================================================
const LAMPS = [];
function lampMat(ei) {
  const k = 'lamp' + ei;
  if (!myMats.has(k)) { const m = texMat(null, 0xffe08a, { emissive: 0xffb04a, ei }); m.userData.baseEi = ei; myMats.set(k, m); LAMPS.push(m); }
  return myMats.get(k);
}
function setNightGlow(k) { // k: 0 = bright day, 1 = deep night; null = authored defaults
  LAMPS.forEach((m) => { m.emissiveIntensity = k == null ? m.userData.baseEi : m.userData.baseEi * (0.55 + 1.6 * k); });
  Object.values(glowMats).forEach((m) => { m.opacity = k == null ? m.userData.base : Math.min(1, m.userData.base * (0.45 + 0.85 * k)); m.size = (m.userData.size0 ??= m.size) * (k == null ? 1 : 0.85 + 0.45 * k); });
}
function resetNightGlow() { setNightGlow(null); }

// =====================================================================
// stylised water: analytic waves, fresnel sky tint, sun glints, sparkles, foam rim
// =====================================================================
const WU = { sky: { value: new THREE.Color(0xbfe3ff) }, sunDir: { value: new THREE.Vector3(30, 40, 20).normalize() }, sunI: { value: 1 } };
function waterMat(mode, deep, shallow) {
  const k = 'water' + mode + deep;
  if (myMats.has(k)) return myMats.get(k);
  const strip = mode === 'strip';
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uDeep: { value: C(deep) }, uShallow: { value: C(shallow) } }]),
    vertexShader: `#include <common>
      #include <fog_pars_vertex>
      uniform float uTime; varying vec3 vWP; varying vec2 vUv;
      void main() {
        vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0);
        wp.y += sin(wp.x * 0.8 + uTime * 1.5) * 0.025 + cos(wp.z * 0.7 + uTime * 1.2) * 0.025;
        vWP = wp.xyz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <fog_pars_fragment>
      uniform vec3 uDeep, uShallow, uSky, uSunDir; uniform float uTime, uSunI; varying vec3 vWP; varying vec2 vUv;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        float t = uTime;
        vec2 p = ${strip ? 'vec2(vUv.x * 4.0, vUv.y * 3.0 - t * 1.4)' : 'vWP.xz'};
        float dx = cos(p.x * 1.3 + t * 1.6) * 0.35 + cos((p.x + p.y) * 2.1 - t * 2.3) * 0.22 + cos(p.x * 4.7 + p.y * 1.3 + t * 3.1) * 0.1;
        float dz = cos(p.y * 1.1 - t * 1.3) * 0.35 + cos((p.x - p.y) * 1.9 + t * 2.0) * 0.22 + cos(p.y * 5.1 - p.x * 1.7 + t * 2.7) * 0.1;
        vec3 n = normalize(vec3(dx * 0.28, 1.0, dz * 0.28));
        vec3 v = normalize(cameraPosition - vWP);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        float edge = ${strip ? 'abs(vUv.x - 0.5) * 2.0' : 'length(vUv - 0.5) * 2.0'};
        vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 0.85, 1.0 - edge) * 0.85);
        col = mix(col, uSky, clamp(fres * 0.6 + 0.06, 0.0, 1.0));
        float band = sin((dx + dz) * 7.0 + t * 0.7);
        col += smoothstep(0.8, 1.0, band) * 0.07;
        vec3 hv = normalize(uSunDir + v);
        float sp = pow(max(dot(n, hv), 0.0), 140.0) * 1.6 * uSunI;
        vec2 g = floor(p * 5.0 + vec2(t * 0.6, -t * 0.4));
        float gl = step(0.982, h21(g)) * smoothstep(0.3, 1.0, sin(t * 5.0 + h21(g) * 40.0)) * (0.35 + 0.65 * uSunI);
        col += vec3(1.0, 0.97, 0.9) * (sp + gl * 0.7);
        float foam = smoothstep(${strip ? '0.55, 0.85' : '0.86, 0.98'}, edge + sin(dx * 4.0 + t) * 0.03);
        col = mix(col, vec3(0.94, 0.98, 1.0), foam * 0.6);
        float a = mix(0.8, 0.96, fres) * (1.0 - smoothstep(${strip ? '0.88' : '0.985'}, 1.0, edge));
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  m.uniforms.uTime = U.time; m.uniforms.uSky = WU.sky; m.uniforms.uSunDir = WU.sunDir; m.uniforms.uSunI = WU.sunI;
  myMats.set(k, m); return m;
}

// =====================================================================
// Greenmoor stream: meanders north-south west of the field centre, bridged where the road crosses
// =====================================================================
function makeStream() {
  const fx = (z) => -25 + 10 * Math.sin(z / 22) + 4 * Math.sin(z / 9 + 1);
  const dfx = (z) => 10 / 22 * Math.cos(z / 22) + 4 / 9 * Math.cos(z / 9 + 1);
  return { fx, dist: (x, z) => Math.abs(x - fx(z)) / Math.sqrt(1 + dfx(z) ** 2), dfx };
}
function buildStream(group, st, heightAt, roads, R, inst) {
  const half = 108, step = 2, hw = 3.8;
  const roadD = (x, z) => { let m = 1e9; for (const r of roads) m = Math.min(m, segDist(x, z, ...r)); return m; };
  const P = [], UV = [], I = [];
  let along = 0, n = 0;
  for (let z = -half; z <= half; z += step, n++) {
    const x = st.fx(z), d = st.dfx(z), L = Math.hypot(1, d), nx = 1 / L, nz = -d / L; // normal across the flow
    const rf = smooth(4, 8, roadD(x, z));
    const y = heightAt(x, z) + 0.45 * rf + 0.05;
    P.push(x - nx * hw, y, z - nz * hw, x + nx * hw, y, z + nz * hw); UV.push(0, along / 6, 1, along / 6);
    if (n) { const a = (n - 1) * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    along += step * L;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setIndex(I); g.computeVertexNormals();
  const w = new THREE.Mesh(g, waterMat('strip', 0x146a86, 0x58c4d4)); w.userData.dyn = true; w.renderOrder = 1; group.add(w);
  // bridge where each road crosses
  for (const [ax, az, bx, bz] of roads) {
    let prev = null;
    for (let k = 0; k <= 200; k++) {
      const t = k / 200, x = ax + (bx - ax) * t, z = az + (bz - az) * t, s = Math.sign(x - st.fx(z));
      if (prev != null && s !== prev) {
        const ang = Math.atan2(bx - ax, bz - az), y = heightAt(x, z), br = new THREE.Group(), wood = texMat('wood', 0x9a7048), planks = texMat('planks', 0xa87a4a);
        br.add(mk(boxT(3.6, 0.16, 10, 1.5), planks, 0, 0.12, 0));
        for (const sd of [-1, 1]) {
          br.add(mk(boxT(0.18, 0.18, 10, 1.5), wood, sd * 1.75, 0.95, 0));
          for (const zz of [-4.8, -2.4, 0, 2.4, 4.8]) br.add(mk(new THREE.BoxGeometry(0.22, 1.0, 0.22), wood, sd * 1.75, 0.5, zz));
          br.add(mk(new THREE.CylinderGeometry(0.12, 0.14, 1.6, 6), wood, sd * 1.75, -0.5, 0));
        }
        br.position.set(x, y, z); br.rotation.y = ang; group.add(br);
      }
      prev = s;
    }
  }
  // reeds & stones along the banks
  const reeds = [], stones = [];
  for (let z = -half; z <= half; z += 1.6) {
    for (const sd of [-1, 1]) {
      const x = st.fx(z) + sd * (3.4 + R() * 1.2);
      if (roadD(x, z) < 5) continue;
      if (R() < 0.45) reeds.push([x, z, 0.7 + R() * 0.6, R() * TAU]);
      else if (R() < 0.3) stones.push([x, z, 0.25 + R() * 0.45, R() * TAU]);
    }
  }
  inst(tuftGeo(rng(31), 7, 1.4, 0.08, 0.18, 0x2e5a22, 0x9ac85a, 2), vcMat('reeds2', { side: THREE.DoubleSide, sway: 0.06, swayMin: 0.0 }), reeds, { shadow: false, lo: null, lodR: 50 });
  inst(SPECIES.rock({ rock: 0x8a8a82, cap: 0x5a9a3a, seed: 9 }), vcMat('rockGreen'), stones, { occ: OC.rock, y: 0.05 });
}

// =====================================================================
// day / night cycle + weather for open zones
// =====================================================================
function makeEnv(key, Z, style, scene, sky, group, animated, low) {
  const u = sky.material.uniforms;
  const ash = !!Z.lava, snow = !!Z.snow, dark = !!Z.dark;
  const S = style.sky;
  const DAY = { top: C(S.top), hor: C(Z.fog), glow: C(S.glow || Z.fog), cloud: C(S.cloud), shade: C(S.cloudShade), mount: C(S.mount) };
  const SET = { top: C(dark ? 0x26245e : 0x3a4c8e), hor: C(ash ? 0xff6a34 : snow ? 0xf4b0a8 : dark ? 0xc8708a : 0xffa070), glow: C(ash ? 0xff4a1a : 0xff7aa8), cloud: C(0xffb890), shade: C(0x8a5a8e), mount: C(0x4a3a5e) };
  const NIGHT = { top: C(0x050a1e), hor: C(ash ? 0x3a160e : snow ? 0x1e3454 : dark ? 0x121830 : 0x18243e), glow: C(ash ? 0x8a2a10 : 0x22325c), cloud: C(ash ? 0x4a2418 : 0x2e3a5e), shade: C(0x10162a), mount: C(ash ? 0x1a0c08 : 0x0c1222) };
  const STORM = C(snow ? 0xc4d0dc : ash ? 0x6a5a54 : 0x66707c);
  const L_DAY = { hemi: C(ash ? 0xffd0a8 : snow ? 0xe8f4ff : 0xfff4e0), ground: C(ash ? 0x5a2a1a : snow ? 0x8aa0b4 : dark ? 0x2a3a2a : 0x5a4a32), hi: dark ? 1.1 : snow ? 0.9 : 1.35, sun: C(ash ? 0xffb07a : snow ? 0xeaf4ff : dark ? 0xa0b8ff : 0xfff0d0), si: dark ? 1.4 : snow ? 1.9 : 3.0 };
  const L_SET = { hemi: C(0xffc8b4), ground: C(0x5a3a40), hi: dark ? 0.95 : 1.1, sun: C(ash ? 0xff7a3a : 0xff9a5a), si: dark ? 1.1 : 1.9 };
  const L_NIGHT = { hemi: C(ash ? 0xb08a9a : 0x7a92d4), ground: C(ash ? 0x3a1810 : 0x1a2236), hi: dark ? 0.7 : 0.8, sun: C(0x8aa8ff), si: 0.7 };
  const light = { hemiColor: L_DAY.hemi.clone(), hemiGround: L_DAY.ground.clone(), hemiIntensity: L_DAY.hi, sunColor: L_DAY.sun.clone(), sunIntensity: L_DAY.si, sunDir: new THREE.Vector3(30, 40, 20).normalize(), fogColor: C(Z.fog), time: null, weather: null, wetness: 0 };
  const zoneKind = (key === 'greenmoor' || key === 'duskwood' || key === 'town') ? 'rain' : snow ? 'snow' : ash ? 'ash' : null;
  const always = (Z.kind === 'raid' && !Z.colosseum) || key === 'caldera'; // the caldera is always under falling ash
  let time = null, kind = null, target = 0, w = 0, auto = !!zoneKind, autoT = 40 + Math.random() * 80;
  const fogN = style.fog[0], fogF = style.fog[1];
  const tc = new THREE.Color();
  const mix3 = (k, night, set) => tc.copy(DAY[k]).lerp(NIGHT[k], night).lerp(SET[k], set);
  function apply() {
    let night = 0, set = 0;
    const sd = new THREE.Vector3(30, 40, 20).normalize();
    if (time != null) {
      const a = (time - 0.25) * TAU;
      sd.set(Math.cos(a) * 0.85, Math.sin(a), 0.42).normalize();
      night = 1 - smooth(-0.12, 0.28, sd.y);
      set = Math.exp(-(((sd.y - 0.02) / 0.2) ** 2)) * 0.85;
      u.sun.value.copy(sd); u.sunVis.value = smooth(-0.08, 0.03, sd.y);
      u.moonDir.value.set(-sd.x, Math.max(0.25, -sd.y * 0.9), -sd.z).normalize(); u.moon.value = smooth(0.3, 0.8, night);
      u.stars.value = Math.max(smooth(0.4, 0.9, night), dark ? 0.5 : 0) * (1 - w);
      if (snow) u.aurora.value = 0.3 + 0.7 * night;
    }
    const wk = w * (kind === 'snow' ? 0.8 : kind === 'ash' ? 0.7 : 0.8);
    const grey = (c) => { const l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11; return c.lerp(tc.clone().setRGB(l, l, l).multiply(STORM).multiplyScalar(1.5 - night), wk); };
    u.top.value.copy(grey(mix3('top', night, set * 0.6)));
    const hor = grey(mix3('hor', night, set).clone());
    u.hor.value.copy(hor); u.glow.value.copy(grey(mix3('glow', night, set)));
    u.cloudCol.value.copy(grey(mix3('cloud', night, set))); u.cloudShade.value.copy(grey(mix3('shade', night, set))); u.mount.value.copy(mix3('mount', night, set * 0.5));
    u.cloudAmt.value = S.clouds + (0.97 - S.clouds) * w;
    scene.fog.color.copy(hor); if (scene.background?.isColor) scene.background.copy(hor);
    const fk = w * (kind === 'snow' ? 0.7 : kind === 'ash' ? 0.6 : 0.45);
    scene.fog.near = fogN * (1 - fk); scene.fog.far = fogF * (1 - fk * 0.8);
    // light suggestion
    const lerpL = (f) => tc.copy(L_DAY[f]).lerp(L_NIGHT[f], night).lerp(L_SET[f], set);
    light.hemiColor.copy(lerpL('hemi')); light.hemiGround.copy(lerpL('ground')); light.sunColor.copy(lerpL('sun'));
    light.hemiIntensity = (L_DAY.hi + (L_NIGHT.hi - L_DAY.hi) * night + (L_SET.hi - L_DAY.hi) * set * (1 - night)) * (1 - 0.25 * w);
    light.sunIntensity = (L_DAY.si + (L_NIGHT.si - L_DAY.si) * night + (L_SET.si - L_DAY.si) * set * (1 - night)) * (1 - 0.72 * w);
    const ld = sd.y > -0.02 ? sd.clone() : u.moonDir.value.clone();
    if (ld.y < 0.28) { ld.y = 0.28; ld.normalize(); } // keep shadows readable near the horizon
    light.sunDir.copy(ld); light.fogColor.copy(hor);
    light.time = time; light.weather = target > 0 ? kind : null; light.wetness = w;
    WU.sky.value.copy(tc.copy(u.top.value).lerp(hor, 0.55)); WU.sunDir.value.copy(sd.y > 0 ? sd : u.moonDir.value); WU.sunI.value = (sd.y > 0 ? 1 - night : 0.25) * (1 - w);
    if (time != null) setNightGlow(Math.min(1, night + w * 0.35));
  }
  // precipitation systems (created lazily)
  const sys = {};
  function getSys(k) {
    if (sys[k]) return sys[k];
    const N = k === 'rain' ? 1000 : k === 'snow' ? 1500 : 1000, B = 44, H = 22;
    const base = new Float32Array(N * 4); for (let i = 0; i < N; i++) base.set([Math.random() * B, Math.random() * H, Math.random() * B, Math.random()], i * 4);
    const g = new THREE.BufferGeometry(), arr = new Float32Array(N * (k === 'rain' ? 6 : 3));
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    let obj;
    if (k === 'rain') obj = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xb8cce4, transparent: true, opacity: 0, depthWrite: false }));
    else obj = new THREE.Points(g, new THREE.PointsMaterial({ color: k === 'snow' ? 0xffffff : 0xc8bcb2, size: k === 'snow' ? 0.5 : 0.45, map: glowSprite(), transparent: true, opacity: 0, depthWrite: false }));
    obj.frustumCulled = false; obj.userData.dyn = true; obj.visible = false; group.add(obj);
    const wrap = (v, c) => c - B / 2 + ((((v - c + B / 2) % B) + B) % B);
    const s = sys[k] = { obj, update(t, f) {
      for (let i = 0; i < N; i++) {
        const bx = base[i * 4], by = base[i * 4 + 1], bz = base[i * 4 + 2], r = base[i * 4 + 3];
        if (k === 'rain') {
          const y = f.y - 4 + (((by - t * (20 + r * 6)) % H) + H) % H, x = wrap(bx + t * 2.5, f.x), z = wrap(bz + t * 1.2, f.z);
          arr.set([x, y, z, x + 0.12, y + 0.85, z + 0.06], i * 6);
        } else if (k === 'snow') {
          const y = f.y - 4 + (((by - t * (3 + r * 2.5)) % H) + H) % H, x = wrap(bx + t * (9 + r * 5) + Math.sin(t * 2 + i) * 1.5, f.x), z = wrap(bz + Math.cos(t * 1.3 + i) * 2 + t * 2, f.z);
          arr.set([x, y, z], i * 3);
        } else {
          const y = f.y - 4 + (((by - t * (0.9 + r * 0.8)) % H) + H) % H, x = wrap(bx + Math.sin(t * 0.5 + i) * 2 + t * 0.6, f.x), z = wrap(bz + Math.cos(t * 0.4 + i * 1.3) * 2, f.z);
          arr.set([x, y, z], i * 3);
        }
      }
      g.attributes.position.needsUpdate = true;
    } };
    return s;
  }
  animated.push({ update: (t, dt, f) => {
    if (always && !QUALITY.low && target === 0 && auto) { kind = 'ash'; target = 1; }
    if (auto && !always) {
      autoT -= dt;
      if (autoT <= 0) {
        if (target > 0) { target = 0; autoT = (ash ? 50 : 100) + Math.random() * 140; }
        else { kind = zoneKind; target = 1; autoT = 45 + Math.random() * 60; }
      }
    }
    const pw = w;
    w += Math.sign(target - w) * Math.min(Math.abs(target - w), dt / 5);
    if (w !== pw) apply();
    if (QUALITY.low && target > 0) target = 0; // no weather on Low
    if (kind) {
      const s = getSys(kind);
      s.obj.visible = w > 0.01;
      if (s.obj.visible) { s.obj.material.opacity = (kind === 'rain' ? 0.5 : 0.85) * w; s.update(t, f); }
      if (w === 0 && target === 0) s.obj.visible = false;
    }
  } });
  return {
    light,
    setTime(t01) { time = ((Number(t01) % 1) + 1) % 1; apply(); return light; },
    setWeather(k, instant) {
      auto = false;
      if (QUALITY.low) return null;
      if (!k) { target = 0; if (instant) { w = 0; apply(); } return null; }
      if (!['rain', 'snow', 'ash'].includes(k)) return kind;
      if (kind && kind !== k && sys[kind]) { sys[kind].obj.visible = false; w = 0; }
      kind = k; target = 1; if (instant) { w = 1; apply(); } return kind;
    },
    weather: () => (target > 0 ? kind : null),
  };
}

// =====================================================================
// Points of interest: themed set pieces beside each monster area (round 4)
// =====================================================================
let PATHS = [];
const POI_PLAN = { // [type, spawn index, clear radius, flat radius]
  greenmoor: [['farm', 3, 12, 14], ['pond', 0, 7, 10], ['mushring', 1, 6, 0], ['burnt', 2, 7, 9], ['burnt', 5, 6, 8]],
  duskwood: [['banditcamp', 3, 12, 14], ['shrine', 2, 10, 12], ['den', 0, 8, 0], ['rot', 1, 6, 0]],
  ashen: [['gnollcamp', 2, 12, 14], ['quarry', 0, 10, 12], ['nests', 3, 9, 0], ['spires', 1, 8, 0]],
  frostveil: [['trollcave', 2, 10, 0], ['frozenruins', 1, 10, 12], ['yetibones', 3, 7, 0], ['crevasse', 0, 8, 10]],
};
function planPOIs(key, Z, roads, half, lake) {
  const out = [];
  const okAt = (x, z, clear) => {
    if (Math.max(Math.abs(x), Math.abs(z)) > half - 16 - clear * 0.4) return false;
    for (const r of roads) if (segDist(x, z, ...r) < clear + 4) return false;
    for (const p of Z.portals) if (Math.hypot(x - p.x, z - p.z) < clear + 10) return false;
    for (const n of Z.npcs) if (Math.hypot(x - n.x, z - n.z) < clear + 14) return false;
    if (Math.hypot(x - Z.spawn[0], z - Z.spawn[1]) < clear + 16) return false;
    for (const s of Z.spawns || []) if (Math.hypot(x - s[4], z - s[5]) < s[6] * 0.6 + clear) return false;
    for (const e of Z.elites || []) if (Math.hypot(x - e[2], z - e[3]) < clear + 12) return false;
    for (const q of out) if (Math.hypot(x - q.x, z - q.z) < clear + q.clear + 4) return false;
    if (STREAM && STREAM.dist(x, z) < clear + 5) return false;
    if (lake && Math.hypot(x - lake.x, z - lake.z) < lake.r + clear + 4) return false;
    return true;
  };
  const place = (type, cx, cz, r, clear, flat) => {
    const a0 = Math.atan2(cz, cx);
    for (let k = 0; k < 40; k++) {
      const a = a0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.17;
      for (const f of [0.62 + clear / r, 0.8 + clear / r, 1.0 + clear / r]) {
        const x = cx + Math.cos(a) * r * f, z = cz + Math.sin(a) * r * f;
        if (okAt(x, z, clear)) { out.push({ type, x, z, clear, flat, rot: Math.atan2(cx - x, cz - z) }); return; }
      }
    }
  };
  for (const [type, si, clear, flat] of POI_PLAN[key] || []) { const s = Z.spawns[si]; if (s) place(type, s[4], s[5], s[6], clear, flat); }
  if (key === 'greenmoor') { place('ruins', -30, -95, 6, 8, 0); const el = (Z.elites || [])[0]; if (el) out.push({ type: 'lair', x: el[2], z: el[3], clear: 2, flat: 0, rot: 0 }); }
  if (key === 'duskwood') place('ruins', 10, 95, 6, 8, 0);
  if (key === 'frostveil') place('ruins', 10, 95, 6, 8, 0);
  // footpaths from each POI to the nearest road
  PATHS = out.filter((p) => p.type !== 'lair').map((p) => {
    let best = null, bd = 1e9;
    for (const [ax, az, bx, bz] of roads) { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz; const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / l)); const qx = ax + t * dx, qz = az + t * dz, d = Math.hypot(p.x - qx, p.z - qz); if (d < bd) { bd = d; best = [qx, qz]; } }
    return best && bd < 70 ? [p.x, p.z, best[0], best[1]] : null;
  }).filter(Boolean);
  return out;
}
const pathDist = (x, z) => { let m = 1e9; for (const p of PATHS) m = Math.min(m, segDist(x, z, ...p)); return m; };

function buildPOIs(key, Z, pois, c) {
  const { group, heightAt, obstacles, glows, flames, smokes, animated, R } = c;
  const later = []; // deferred instanced batches [geo, mat, list, opts]
  const rocks = [], bones = [], big = [];
  const stone = texMat('stone', 0xc8c0b8), wood = texMat('wood', 0x8a6040), planks = texMat('planks', 0xa87a4a), bark = texMat('bark', 0xffffff);
  const mkG = (p) => {
    const g = new THREE.Group(), gy = heightAt(p.x, p.z), cs = Math.cos(p.rot), sn = Math.sin(p.rot);
    g.position.set(p.x, gy, p.z); g.rotation.y = p.rot; group.add(g);
    const W = (lx, lz) => [p.x + lx * cs + lz * sn, p.z - lx * sn + lz * cs];
    const hy = (lx, lz) => { const [wx, wz] = W(lx, lz); return heightAt(wx, wz) - gy; };
    const put = (m, lx, lz, y = 0) => { m.position.set(lx, hy(lx, lz) + y, lz); g.add(m); return m; };
    const ob = (lx, lz, r) => { const [wx, wz] = W(lx, lz); obstacles.push({ x: wx, z: wz, r }); };
    const wp = (lx, lz, y = 0) => { const [wx, wz] = W(lx, lz); return [wx, heightAt(wx, wz) + y, wz]; };
    const rock = (lx, lz, sc, list = rocks) => { const [wx, wz] = W(lx, lz); list.push([wx, wz, sc, R() * TAU]); };
    return { g, W, hy, put, ob, wp, rock };
  };
  const column = (P, lx, lz, h, m = stone, broken = false) => {
    { const cm = mk(new THREE.CylinderGeometry(0.42, 0.48, h, 8), m); cm.userData.occR = h / 2 + 0.3; P.put(cm, lx, lz, h / 2); }
    P.put(mk(boxT(1.2, 0.35, 1.2, 1), m), lx, lz, 0.17);
    if (!broken) P.put(mk(boxT(1.15, 0.3, 1.15, 1), m), lx, lz, h + 0.1);
    else { const t = mk(new THREE.CylinderGeometry(0.3, 0.42, 0.5, 8), m); t.rotation.z = 0.3; P.put(t, lx, lz, h + 0.1); }
  };
  const tentAt = (P, lx, lz, ry, color) => {
    const t = new THREE.Group(), cm = texMat('canvas', color), dark = texMat(null, 0x2e241c, { side: THREE.DoubleSide });
    for (const s of [-1, 1]) t.add(mk(boxT(3.6, 0.08, 2.9, 2), cm, 0, 1.2, s * 0.98, s * 0.82, 0, 0));
    const bk = new THREE.BufferGeometry(); bk.setAttribute('position', new THREE.Float32BufferAttribute([-1.75, 0, -1.95, -1.75, 0, 1.95, -1.75, 2.35, 0], 3)); bk.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 1, 1.2], 2)); bk.computeVertexNormals(); t.add(mk(bk, dark));
    t.add(mk(new THREE.CylinderGeometry(0.05, 0.05, 3.8, 5), wood, 0, 2.38, 0, 0, 0, Math.PI / 2));
    for (const s of [-1, 1]) t.add(mk(new THREE.CylinderGeometry(0.05, 0.05, 2.5, 5), wood, s * 1.8, 1.2, 0));
    t.rotation.y = ry; t.userData.occR = 2.4; t.userData.occH = 1.2; P.put(t, lx, lz, 0);
  };
  const fire = (P, lx, lz, sc = 1) => {
    for (let i = 0; i < 7; i++) P.put(mk(new THREE.DodecahedronGeometry(0.24 * sc, 0), mat(0x6a6a6a)), lx + Math.cos(i / 7 * TAU) * 0.75 * sc, lz + Math.sin(i / 7 * TAU) * 0.75 * sc, 0.1);
    for (let i = 0; i < 3; i++) { const l = mk(new THREE.CylinderGeometry(0.08, 0.1, 1.0 * sc, 5), bark); l.rotation.set(0, i * 1.1, 1.2, 'YXZ'); P.put(l, lx, lz, 0.22); }
    const [x, y, z] = P.wp(lx, lz, 0.2); flames.push([x, y, z, 1.2 * sc, 0xff7a2a]); glows.push([x, y + 0.7, z, 0xff8a3a]); smokes.push([x, y + 1.2, z, 0.6]);
    P.ob(lx, lz, 0.9 * sc);
  };
  const crate = (P, lx, lz, s = 0.9, y = 0) => P.put(mk(boxT(s, s, s, 1), texMat('planks', 0xb08050), 0, 0, 0, 0, R(), 0), lx, lz, y + s / 2);
  const barrel = (P, lx, lz) => P.put(mk(new THREE.CylinderGeometry(0.4, 0.36, 0.95, 10), texMat('planks', 0x9a6a3a)), lx, lz, 0.48);
  const pole = (P, lx, lz, kind, h = 4.5) => { const pg = new THREE.Group(); pg.add(mk(new THREE.CylinderGeometry(0.06, 0.08, h, 6), mat(0x3a2a1a), 0, h / 2, 0)); banner(pg, kind, 0.5, h - 1.1, 0, 0, 0.9, 1.8); P.put(pg, lx, lz, 0); };
  const spikes = (P, lx, lz, ry, n = 3) => { const s = new THREE.Group(); for (let k = 0; k < n; k++) for (const sd of [-1, 1]) s.add(mk(new THREE.CylinderGeometry(0, 0.1, 2.2, 5), texMat('bark', 0xffffff), (k - (n - 1) / 2) * 0.9, 0.5, 0, sd * 0.7, 0, 0)); s.add(mk(new THREE.CylinderGeometry(0.1, 0.1, n * 0.9 + 0.4, 6), texMat('bark', 0xffffff), 0, 0.5, 0, 0, 0, Math.PI / 2)); s.rotation.y = ry; P.put(s, lx, lz, 0); };
  const skullTotem = (P, lx, lz) => { P.put(mk(new THREE.CylinderGeometry(0.09, 0.12, 3.2, 6), bark), lx, lz, 1.6); for (let k = 0; k < 3; k++) { P.put(mk(new THREE.SphereGeometry(0.26 - k * 0.03, 8, 6), mat(0xe8dcc0)), lx, lz, 2.0 + k * 0.5); } const hb = mk(new THREE.ConeGeometry(0.08, 0.7, 5), mat(0xd8c8a8)); hb.rotation.z = 1.2; P.put(hb, lx + 0.35, lz, 3.2); const hb2 = mk(new THREE.ConeGeometry(0.08, 0.7, 5), mat(0xd8c8a8)); hb2.rotation.z = -1.2; P.put(hb2, lx - 0.35, lz, 3.2); const [x, y, z] = P.wp(lx, lz, 3.05); glows.push([x, y, z, 0xff4a1a]); P.ob(lx, lz, 0.4); };
  const nest = (P, lx, lz, y, eggC) => { const n = mk(new THREE.TorusGeometry(0.75, 0.28, 5, 10), texMat('bark', 0xc8a070)); n.rotation.x = Math.PI / 2; P.put(n, lx, lz, y + 0.2); for (let k = 0; k < 3; k++) { const e = mk(new THREE.SphereGeometry(0.22, 8, 6), mat(eggC, { emissive: eggC, ei: 0.5 })); e.scale.y = 1.3; P.put(e, lx + Math.cos(k * 2.1) * 0.25, lz + Math.sin(k * 2.1) * 0.25, y + 0.3); } const [x, yy, z] = P.wp(lx, lz, y + 0.5); glows.push([x, yy, z, eggC]); };
  const scorch = (P, lx, lz, r) => { const g = new THREE.CircleGeometry(r, 16); g.rotateX(-Math.PI / 2); planarUV(g, 0.2); P.put(mk(g, texMat('g:scorched', 0xffffff)), lx, lz, 0.04); };

  for (const p of pois) {
    const P = mkG(p);
    switch (p.type) {
      case 'farm': {
        const [hx, hz] = P.W(-1, -7.5); house(group, hx, hz, 7, 6, p.rot, heightAt, obstacles, 4, smokes, glows);
        // windmill
        const wm = new THREE.Group();
        wm.add(mk(new THREE.CylinderGeometry(1.5, 2.3, 8, 8), texMat('plaster', 0xf0e6d0), 0, 4, 0));
        wm.add(mk(new THREE.ConeGeometry(2.1, 2.6, 8), texMat('shingle', 0xa84a3a), 0, 9.3, 0));
        wm.add(mk(boxT(1.1, 1.9, 0.12, 1), planks, 0, 0.95, 2.15));
        for (let k = 0; k < 3; k++) wm.add(mk(new THREE.BoxGeometry(0.5, 0.6, 0.06), lampMat(0.55), Math.sin(k * 2) * 0.1, 3 + k * 1.8, 1.95 - k * 0.12));
        wm.userData.occR = 3.2; wm.userData.occH = 4.5; P.put(wm, 7, -3, 0); P.ob(7, -3, 2.5);
        const sb = VB(), sw = C(0x7a5232), sc = C(0xeee2c8);
        for (let k = 0; k < 4; k++) { const a = k / 4 * TAU; const m = M(0, 0, 0, 0, 0, a); sb.add(new THREE.BoxGeometry(0.18, 4.6, 0.12), sw, m.clone().multiply(M(0, 2.3, 0))); sb.add(new THREE.BoxGeometry(1.1, 3.4, 0.04), sc, m.clone().multiply(M(0.62, 2.9, 0.05))); }
        sb.add(new THREE.CylinderGeometry(0.3, 0.3, 0.5, 8), sw, M(0, 0, 0, Math.PI / 2, 0, 0));
        const sails = new THREE.Mesh(sb.build(), vcMat('sails', { side: THREE.DoubleSide })); sails.userData.dyn = true; sails.castShadow = true;
        const [sx, sy, sz] = P.wp(7, -3, 7.6); const [fx2, fz2] = P.W(7, -0.4); sails.position.set(fx2, sy, fz2); sails.rotation.y = p.rot; sails.userData.occR = 3.6; group.add(sails);
        animated.push({ update: (t) => { sails.rotation.z = t * 0.6; } });
        // crop field with fence
        const soil = new THREE.PlaneGeometry(7, 8); soil.rotateX(-Math.PI / 2); planarUV(soil, 0.3); P.put(mk(soil, texMat('g:dirt:path', 0xc09a70)), -6, 4, 0.03);
        const cb = VB();
        for (let r = 0; r < 6; r++) for (let k = 0; k < 7; k++) { const x = -9 + r * 1.2, z = 0.7 + k * 1.1; if (r < 3) cb.add(new THREE.ConeGeometry(0.22, 1.1, 5), (pp, n, cc) => cc.set(0xd8b84a).multiplyScalar(0.7 + 0.4 * clamp01(pp.y)), M(x, P.hy(x, z) + 0.55, z)); else cb.add(new THREE.IcosahedronGeometry(0.32, 0), (pp, n, cc) => cc.set(0x6ab83a).multiplyScalar(0.75 + 0.3 * n.y), M(x, P.hy(x, z) + 0.25, z, 0, 0, 0, 1, 0.7, 1)); }
        const crops = new THREE.Mesh(cb.build(), vcMat('crops', { sway: 0.05, swayMin: -1 })); P.g.add(crops);
        for (let k = 0; k <= 8; k++) { for (const [ax, az] of [[-10, 0 + k], [-2, 0 + k]]) P.put(mk(new THREE.BoxGeometry(0.16, 1.0, 0.16), wood), ax, az, 0.45); }
        for (const ax of [-10, -2]) P.put(mk(boxT(0.08, 0.1, 8, 1.5), wood, 0, 0, 0), ax, 4, 0.75);
        // haystacks & cart
        for (const [hx2, hz2, s] of [[3, 6, 1], [5, 8, 0.8], [1.5, 9, 0.9]]) { P.put(mk(new THREE.CylinderGeometry(1.1 * s, 1.3 * s, 1.4 * s, 10), texMat('g:grass:dry', 0xffe0a0)), hx2, hz2, 0.7 * s); P.put(mk(new THREE.ConeGeometry(1.15 * s, 1.0 * s, 10), texMat('g:grass:dry', 0xffe0a0)), hx2, hz2, 1.9 * s); P.ob(hx2, hz2, 1.3 * s); }
        crate(P, -1, -2.5); barrel(P, 0.2, -3); crate(P, -1.4, -2.2, 0.6, 0.9);
        break;
      }
      case 'pond': {
        const pg = new THREE.CircleGeometry(5, 28); pg.rotateX(-Math.PI / 2); P.put(new THREE.Mesh(pg, waterMat('circle', 0x0e5068, 0x46a8b8)), 0, 0, 0.06); P.ob(0, 0, 4.6);
        const lily = VB(); for (let k = 0; k < 8; k++) { const a = R() * TAU, d = R() * 3.6; const g = new THREE.CircleGeometry(0.3 + R() * 0.2, 7, 0.4, TAU - 0.5); g.rotateX(-Math.PI / 2); lily.add(g, C(0x4a9a3a), M(Math.cos(a) * d, 0.1, Math.sin(a) * d, 0, R() * 6, 0), false); }
        P.g.add(mk(lily.build(), vcMat('lily')));
        const reeds = []; for (let k = 0; k < 14; k++) { const a = R() * TAU, d = 5 + R() * 1; const [x, z] = P.W(Math.cos(a) * d, Math.sin(a) * d); reeds.push([x, z, 0.7 + R() * 0.5, R() * 6]); }
        later.push([tuftGeo(rng(41), 7, 1.4, 0.08, 0.18, 0x2e5a22, 0x9ac85a, 2), vcMat('reeds2', { side: THREE.DoubleSide, sway: 0.06, swayMin: 0.0 }), reeds, { shadow: false }]);
        for (let k = 0; k < 9; k++) { const a = k / 9 * TAU + R() * 0.3; P.rock(Math.cos(a) * 5.8, Math.sin(a) * 5.8, 0.35 + R() * 0.4); }
        const log = mk(new THREE.CylinderGeometry(0.35, 0.4, 3.2, 8), bark); log.rotation.set(0, 0.6, Math.PI / 2, 'YXZ'); P.put(log, 4.5, 4.5, 0.3);
        for (const [x, z] of [[-5.6, 2.6], [5.2, -3]]) { const sh = mk(new THREE.SphereGeometry(0.55, 8, 5, 0, TAU, 0, Math.PI / 2), mat(0x5a7a3a)); sh.scale.y = 0.6; P.put(sh, x, z, 0); }
        break;
      }
      case 'mushring': {
        const list = []; for (let k = 0; k < 11; k++) { const a = k / 11 * TAU; const [x, z] = P.W(Math.cos(a) * 4.2, Math.sin(a) * 4.2); list.push([x, z, 0.45 + R() * 0.35, R() * 6]); }
        later.push([toadstoolGeo(), vcMat('toadstool'), list, {}]);
        for (let k = 0; k < 6; k++) { const [x, y, z] = P.wp((R() - 0.5) * 5, (R() - 0.5) * 5, 0.6 + R() * 1.2); glows.push([x, y, z, 0xd8ffb0]); }
        P.rock(0, 0, 0.6);
        break;
      }
      case 'burnt': {
        scorch(P, 0, 0, 5.5);
        const dl = []; for (let k = 0; k < 4; k++) { const a = k * 1.6 + R(), d = 2.5 + R() * 3; const [x, z] = P.W(Math.cos(a) * d, Math.sin(a) * d); dl.push([x, z, 0.5 + R() * 0.3, R() * 6]); obstacles.push({ x, z, r: 0.4 }); }
        later.push([SPECIES.dead({ bark: 0x241a16, seed: 9 }), vcMat('deadAsh'), dl, { occ: OC.dead }]);
        const cart = new THREE.Group(); cart.add(mk(boxT(2.2, 0.5, 1.3, 1), texMat('planks', 0x5a3e2a), 0, 0.6, 0, 0, 0, 0.25)); cart.add(mk(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 10), wood, 0.6, 0.45, 0.75, Math.PI / 2, 0, 0)); cart.add(mk(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 10), wood, -0.9, 0.2, -0.6, 0.3, 0, 1.3));
        P.put(cart, -1.5, -1, 0); P.ob(-1.5, -1, 1.3);
        crate(P, 1.5, 1.6, 0.7); crate(P, 2.3, 0.9, 0.6);
        const [x, y, z] = P.wp(0.8, -0.6, 0.1); flames.push([x, y, z, 0.7, 0xff6a1a]); glows.push([x, y + 0.4, z, 0xff6a1a]); smokes.push([x, y + 0.6, z, 0.9]);
        break;
      }
      case 'ruins': case 'frozenruins': {
        const frost = key === 'frostveil', mossy = key === 'duskwood';
        const sm = texMat('stone', frost ? 0xd8e8f4 : mossy ? 0x9aa890 : 0xd8d0c0);
        const n = 7; for (let k = 0; k < n; k++) { const a = k / n * TAU; if (k === 3) continue; column(P, Math.cos(a) * 5.5, Math.sin(a) * 5.5, k % 2 ? 1.6 + R() * 1.4 : 4 + R(), sm, k % 2 === 1); P.ob(Math.cos(a) * 5.5, Math.sin(a) * 5.5, 0.7); }
        const fallen = mk(new THREE.CylinderGeometry(0.42, 0.42, 4, 8), sm); fallen.rotation.set(0, 0.8, Math.PI / 2, 'YXZ'); P.put(fallen, 1, -2.2, 0.4);
        // archway
        for (const s of [-1.6, 1.6]) { P.put(mk(boxT(0.8, 4.2, 0.8, 1.5), sm), s, 6.8, 2.1); }
        P.put(mk(boxT(4.2, 0.7, 0.9, 1.5), sm), 0, 6.8, 4.5);
        const floor = new THREE.CircleGeometry(4.2, 10); floor.rotateX(-Math.PI / 2); planarUV(floor, 0.3); P.put(mk(floor, texMat('stone', frost ? 0xc8d8e8 : 0xb8b0a0)), 0, 0, 0.05);
        if (frost) { const st = new THREE.Group(); const im = mat(0xbfeaff, { emissive: 0x3a8ad8, ei: 0.35 }); st.add(mk(new THREE.BoxGeometry(0.9, 1.4, 0.5), im, 0, 1.6, 0)); st.add(mk(new THREE.SphereGeometry(0.32, 8, 6), im, 0, 2.6, 0)); st.add(mk(new THREE.BoxGeometry(0.3, 1.0, 0.3), im, -0.25, 0.5, 0)); st.add(mk(new THREE.BoxGeometry(0.3, 1.0, 0.3), im, 0.25, 0.5, 0)); st.add(mk(new THREE.BoxGeometry(0.12, 1.8, 0.12), mat(0xd8e8f0, { metal: true }), 0.6, 1.4, 0.2)); st.add(mk(boxT(1.3, 0.5, 1.0, 1), sm, 0, 0.0, 0)); P.put(st, 0, 0, 0.25); P.ob(0, 0, 0.9); const [x, y, z] = P.wp(0, 0, 2); glows.push([x, y, z, 0x7fd8ff]);
          const cl = []; for (let k = 0; k < 4; k++) { const [x2, z2] = P.W((R() - 0.5) * 9, (R() - 0.5) * 9); cl.push([x2, z2, 0.6 + R() * 0.6, R() * 6]); }
          later.push([SPECIES.crystal({ lo: 0x2a78c8, hi: 0xc8f4ff, seed: 3 }), vcMat('iceCrystal', { emissive: 0x2a7ad8, ei: 0.55 }), cl, { occ: OC.crystal, tilt: 0.3 }]); }
        else { P.put(mk(boxT(1.6, 0.9, 1.0, 1), sm), 0, 0, 0.45); P.ob(0, 0, 0.9); }
        for (let k = 0; k < 6; k++) P.rock((R() - 0.5) * 12, (R() - 0.5) * 12, 0.3 + R() * 0.4);
        break;
      }
      case 'lair': {
        for (let k = 0; k < 9; k++) { if (k === 2 || k === 6) continue; const a = k / 9 * TAU, d = 13 + R() * 2; const sc = 1.8 + R() * 1.4; P.rock(Math.cos(a) * d, Math.sin(a) * d, sc, big); P.ob(Math.cos(a) * d, Math.sin(a) * d, sc * 0.85); }
        for (let k = 0; k < 6; k++) { const [x, z] = P.W((R() - 0.5) * 14, (R() - 0.5) * 14); bones.push([x, z, 0.9 + R() * 0.5, R() * 6]); }
        break;
      }
      case 'banditcamp': {
        tentAt(P, -5, -6, 0.5, 0x6a5a6a); tentAt(P, 5, -6.5, -0.4, 0x5a5048); P.ob(-5, -6, 2.2); P.ob(5, -6.5, 2.2);
        fire(P, 0, -1);
        spikes(P, -9, 1.5, 1.2); spikes(P, 9, 1.5, -1.2); P.ob(-9, 1.5, 1.3); P.ob(9, 1.5, 1.3);
        const tw = new THREE.Group(); for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) tw.add(mk(new THREE.CylinderGeometry(0.1, 0.12, 5, 6), bark, x, 2.5, z)); tw.add(mk(boxT(2.6, 0.15, 2.6, 1.5), planks, 0, 4.2, 0)); for (const s of [-1, 1]) { tw.add(mk(boxT(2.6, 0.7, 0.08, 1.5), planks, 0, 4.6, s * 1.28)); tw.add(mk(boxT(0.08, 0.7, 2.6, 1.5), planks, s * 1.28, 4.6, 0)); } tw.add(mk(new THREE.ConeGeometry(2.1, 1.2, 4), texMat('canvas', 0x4a3a4a), 0, 5.9, 0, 0, Math.PI / 4));
        tw.userData.occR = 2.4; tw.userData.occH = 3.2; P.put(tw, 0, -9.5, 0); P.ob(0, -9.5, 1.7);
        crate(P, 3, -2.5); crate(P, 3.6, -1.8, 0.7); crate(P, 3.2, -2.3, 0.6, 0.9); barrel(P, -3.2, -2.2); barrel(P, -3.8, -1.4);
        pole(P, -7.5, -2, 'bandit'); pole(P, 7.5, -2.5, 'bandit');
        const rack = new THREE.Group(); rack.add(mk(boxT(2, 0.1, 0.1, 1), wood, 0, 1.3, 0)); for (const s of [-0.9, 0.9]) rack.add(mk(new THREE.BoxGeometry(0.1, 1.4, 0.1), wood, s, 0.7, 0)); for (let k = 0; k < 4; k++) rack.add(mk(new THREE.BoxGeometry(0.06, 1.3, 0.03), mat(0xb0b8c0, { metal: true }), -0.6 + k * 0.4, 0.75, 0.08, 0, 0, 0.15));
        P.put(rack, -2, -4.2, 0);
        break;
      }
      case 'shrine': {
        const sm = texMat('stone', 0x9aa890);
        P.put(mk(new THREE.CylinderGeometry(5.2, 5.5, 0.5, 18), sm), 0, 0, 0.1);
        for (let k = 0; k < 6; k++) { const a = k / 6 * TAU + 0.3; column(P, Math.cos(a) * 4.4, Math.sin(a) * 4.4, k % 2 ? 1.8 : 3.8, sm, k % 2 === 1); P.ob(Math.cos(a) * 4.4, Math.sin(a) * 4.4, 0.7); }
        P.put(mk(boxT(1.6, 1.0, 1.0, 1), sm), 0, 0, 0.8);
        const orb = mk(new THREE.OctahedronGeometry(0.4), mat(0x8affd0, { emissive: 0x4affb0, ei: 1.2 })); P.put(orb, 0, 0, 2.0); P.ob(0, 0, 1.0);
        { const [x, y, z] = P.wp(0, 0, 2); glows.push([x, y, z, 0x6affc8]); }
        const rn = new THREE.Mesh(new THREE.CircleGeometry(3.4, 32), new THREE.MeshBasicMaterial({ map: runeTex(), color: 0x6affc8, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending })); rn.rotation.x = -Math.PI / 2; rn.userData.dyn = true; P.put(rn, 0, 0, 0.38);
        animated.push({ update: (t) => { rn.rotation.z = t * 0.15; } });
        for (const [x, z] of [[-7.5, -4], [7.5, -3.5]]) { P.put(mk(new THREE.CylinderGeometry(1.1, 1.5, 3.4, 9, 1, true), texMat('bark', 0xb0a0a0), 0, 0, 0, 0, 0, 0), x, z, 1.7); P.put(mk(new THREE.CircleGeometry(1.05, 9), mat(0x140c08), 0, 0, 0, -Math.PI / 2, 0, 0), x, z, 3.2); P.ob(x, z, 1.5); }
        break;
      }
      case 'den': {
        for (let k = 0; k < 7; k++) { const a = Math.PI + (k - 3) * 0.42, d = 5.5; const sc = 2 + R() * 1.3; P.rock(Math.cos(a) * d * 0.9, Math.sin(a) * d - 1, sc, big); P.ob(Math.cos(a) * d * 0.9, Math.sin(a) * d - 1, sc * 0.8); }
        { const dr = mk(rockGeo(3.2, 3, 0.35), texMat('stone', 0x6a706a)); dr.userData.occR = 3.4; P.put(dr, 0, -4.5, 3.2); }
        const hole = mk(new THREE.CircleGeometry(2, 10), mat(0x0a0a0c)); hole.rotation.x = -Math.PI / 2; P.put(hole, 0, -3, 0.05);
        for (let k = 0; k < 7; k++) { const [x, z] = P.W((R() - 0.5) * 7, (R() - 0.2) * 5); bones.push([x, z, 0.8 + R() * 0.5, R() * 6]); }
        break;
      }
      case 'rot': {
        for (let k = 0; k < 3; k++) { const l = mk(new THREE.CylinderGeometry(0.45, 0.55, 4 + R() * 2, 8), texMat('bark', 0x8a9a70)); l.rotation.set(0, R() * 3, Math.PI / 2, 'YXZ'); P.put(l, (R() - 0.5) * 7, (R() - 0.5) * 7, 0.35); }
        const sl = VB(); for (let k = 0; k < 5; k++) { const g = new THREE.CircleGeometry(0.8 + R() * 0.9, 10); g.rotateX(-Math.PI / 2); const lx = (R() - 0.5) * 9, lz = (R() - 0.5) * 9; sl.add(g, C(0x6ad84a), M(lx, P.hy(lx, lz) + 0.05, lz, 0, 0, 0, 1, 1, 0.7), false); }
        P.g.add(mk(sl.build(), vcMat('slime', { emissive: 0x3a9a2a, ei: 0.6 })));
        const ml = []; for (let k = 0; k < 10; k++) { const [x, z] = P.W((R() - 0.5) * 9, (R() - 0.5) * 9); ml.push([x, z, 0.6 + R() * 0.5, R() * 6]); }
        later.push([smallMushGeo(), vcMat('mushSmall', { emissive: 0x4ac8a8, ei: 0.6 }), ml, {}]);
        break;
      }
      case 'gnollcamp': {
        for (const [x, z, s] of [[-5.5, -6, 1], [5, -6.5, 1.1], [0, -9.5, 0.9]]) { const tp = mk(new THREE.ConeGeometry(2.1 * s, 4 * s, 7), texMat('canvas', 0xb08060)); tp.userData.occR = 2.4 * s; P.put(tp, x, z, 2 * s); for (let k = 0; k < 4; k++) { const st = mk(new THREE.CylinderGeometry(0.05, 0.05, 1.4, 4), bark); st.rotation.set(0, k * 1.6, 0.35, 'YXZ'); P.put(st, x, z, 4.1 * s); } P.ob(x, z, 2 * s); }
        fire(P, 0, -1.5, 1.2);
        skullTotem(P, -8.5, 1); skullTotem(P, 8.5, 1); skullTotem(P, -3, -3.2);
        spikes(P, -7, -10, 0.6, 4); spikes(P, 7, -10, -0.6, 4); P.ob(-7, -10, 1.6); P.ob(7, -10, 1.6);
        const drum = mk(new THREE.CylinderGeometry(0.55, 0.5, 0.9, 10), texMat('canvas', 0x8a5a3a)); P.put(drum, 3, -2.5, 0.45);
        pole(P, -6.5, -2, 'gnoll'); pole(P, 6.5, -2, 'gnoll');
        for (let k = 0; k < 5; k++) { const [x, z] = P.W((R() - 0.5) * 12, (R() - 0.5) * 8); bones.push([x, z, 0.9, R() * 6]); }
        break;
      }
      case 'quarry': {
        const qm = texMat('stone', 0x9a8a80);
        for (let k = 0; k < 6; k++) { const x = -6 + (k % 3) * 1.7, z = -6 + Math.floor(k / 3) * 1.7; P.put(mk(boxT(1.5, 1.2, 1.5, 1.2), qm), x, z, 0.6); if (k < 2) P.put(mk(boxT(1.4, 1.1, 1.4, 1.2), qm), x, z, 1.75); }
        P.ob(-4.3, -5.2, 2.6);
        // broken statue: head, torso, hand
        const head = new THREE.Group(); head.add(mk(boxT(2.4, 2.6, 2.2, 1.5), qm, 0, 1.3, 0)); head.add(mk(new THREE.BoxGeometry(1.8, 0.5, 0.3), mat(0x3a2a24), 0, 1.7, 1.12)); head.add(mk(new THREE.BoxGeometry(0.5, 0.9, 0.5), qm, 0, 1.1, 1.3)); head.add(mk(new THREE.BoxGeometry(0.35, 0.25, 0.1), mat(0xff6a1a, { emissive: 0xff4a00, ei: 1 }), -0.5, 1.75, 1.3)); head.add(mk(new THREE.BoxGeometry(0.35, 0.25, 0.1), mat(0xff6a1a, { emissive: 0xff4a00, ei: 1 }), 0.5, 1.75, 1.3));
        head.rotation.set(0.25, 0.6, 0.2); head.userData.occR = 2; head.userData.occH = 1.3; P.put(head, 5, -5, -0.2); P.ob(5, -5, 1.9);
        P.put(mk(boxT(3, 3.5, 2, 1.5), qm, 0, 0, 0, 0, 0.3, 0.15), 6.5, 1, 1.6); P.ob(6.5, 1, 1.9);
        const sc = new THREE.Group(); for (const [x, z] of [[-1.5, -1], [1.5, -1], [-1.5, 1], [1.5, 1]]) sc.add(mk(new THREE.CylinderGeometry(0.08, 0.08, 4, 5), wood, x, 2, z)); for (const y of [1.5, 3]) sc.add(mk(boxT(3.4, 0.1, 2.4, 1.5), planks, 0, y, 0));
        sc.userData.occR = 2.6; sc.userData.occH = 2; P.put(sc, 6.5, 1, 0);
        const rail = new THREE.Group(); for (const s of [-0.45, 0.45]) rail.add(mk(new THREE.BoxGeometry(0.08, 0.08, 9), mat(0x4a4448, { metal: true }), s, 0.1, 0)); for (let k = 0; k < 9; k++) rail.add(mk(boxT(1.3, 0.1, 0.25, 1), planks, 0, 0.03, -4 + k));
        rail.add(mk(boxT(1.2, 0.8, 1.6, 1), mat(0x5a4a40, { metal: true }), 0, 0.65, 1)); rail.add(mk(new THREE.DodecahedronGeometry(0.4, 0), mat(0xffa040, { emissive: 0xff6a00, ei: 0.8 }), 0, 1.15, 1));
        rail.rotation.y = 0.4; P.put(rail, -2, 3, 0);
        for (let k = 0; k < 8; k++) P.rock((R() - 0.5) * 16, (R() - 0.5) * 16, 0.3 + R() * 0.5);
        smokes.push([...P.wp(0, 0, 0.5), 0.8]);
        break;
      }
      case 'nests': case 'spires': {
        const n = p.type === 'nests' ? 4 : 3;
        for (let k = 0; k < n; k++) {
          const a = Math.PI + (k - (n - 1) / 2) * 0.9, d = p.type === 'nests' ? 5.5 : 4.5, x = Math.cos(a) * d, z = Math.sin(a) * d - 1, h = 5 + R() * 4;
          const sg = rockGeo(1.5 + R() * 0.4, k * 3 + 1, 2.6 + R() * 1.2); sg.computeBoundingBox();
          { const spm = mk(sg, texMat('stone', p.type === 'nests' ? 0x3a302c : 0x6a5a54)); spm.userData.occR = 2.6; spm.userData.occH = sg.boundingBox.max.y * 0.55; P.put(spm, x, z, 0); } P.ob(x, z, 1.5);
          nest(P, x, z, sg.boundingBox.max.y - 0.35, p.type === 'nests' ? 0xffa040 : 0xd8c8a8);
        }
        for (let k = 0; k < 6; k++) { const [x, y, z] = P.wp((R() - 0.5) * 10, (R() - 0.5) * 10, 0.05); group.add(mk(new THREE.PlaneGeometry(0.15, 0.6), mat(0xd8b080), x, y, z, -Math.PI / 2, R() * 6, 0)); }
        smokes.push([...P.wp(0, 2, 0.3), 1.2]);
        break;
      }
      case 'trollcave': {
        for (let k = 0; k < 9; k++) { const a = Math.PI * (0.15 + k / 8 * 0.7) + Math.PI, d = 6; const sc = 2.2 + R() * 1.4; P.rock(Math.cos(a) * d, Math.sin(a) * d * 0.7 - 2, sc, big); P.ob(Math.cos(a) * d, Math.sin(a) * d * 0.7 - 2, sc * 0.8); }
        { const cr = mk(rockGeo(4, 5, 0.4), texMat('stone', 0x8a98a8)); cr.userData.occR = 4.2; P.put(cr, 0, -5, 3.6); }
        const mouth = mk(new THREE.CircleGeometry(2.6, 12, 0, Math.PI), mat(0x05080c)); P.put(mouth, 0, -3.6, 0);
        for (let k = 0; k < 7; k++) P.put(mk(new THREE.ConeGeometry(0.15, 0.6 + R(), 5), mat(0xd8f4ff, { emissive: 0x4a9ad8, ei: 0.3 }), 0, 0, 0, Math.PI, 0, 0), -2.2 + k * 0.7, -3.3, 2.5);
        fire(P, 2.5, 1.5, 1);
        const club = mk(new THREE.CylinderGeometry(0.35, 0.12, 2.6, 7), bark); club.rotation.set(0, 0.7, Math.PI / 2 - 0.2, 'YXZ'); P.put(club, -2.5, 1.5, 0.35);
        for (let k = 0; k < 6; k++) { const [x, z] = P.W((R() - 0.5) * 8, R() * 5); bones.push([x, z, 1, R() * 6]); }
        break;
      }
      case 'yetibones': {
        const bm = mat(0xe8e0c8);
        for (let k = 0; k < 6; k++) { const rib = mk(new THREE.TorusGeometry(1.4 - Math.abs(k - 2.5) * 0.15, 0.1, 5, 10, Math.PI), bm); rib.rotation.set(0, Math.PI / 2, 0); P.put(rib, -2.5 + k * 0.8, 0, 0); }
        P.put(mk(new THREE.CylinderGeometry(0.12, 0.12, 5.5, 6), bm, 0, 0, 0, 0, 0, Math.PI / 2), 0, 0, 0.12);
        P.put(mk(new THREE.SphereGeometry(0.9, 10, 8), bm), 3.8, 0, 0.6); for (const s of [-1, 1]) { const tk = mk(new THREE.ConeGeometry(0.15, 1.6, 6), bm); tk.rotation.set(0.5 * s, 0, -1.2); P.put(tk, 4.6, s * 0.5, 0.6); }
        P.ob(0, 0, 1.6); P.ob(3.8, 0, 1);
        for (let k = 0; k < 10; k++) { const [x, z] = P.W((R() - 0.5) * 10, (R() - 0.5) * 10); bones.push([x, z, 1 + R() * 0.6, R() * 6]); }
        break;
      }
      case 'crevasse': {
        const cr = new THREE.PlaneGeometry(2.2, 14, 1, 6); const pp = cr.attributes.position; for (let i = 0; i < pp.count; i++) pp.setX(i, pp.getX(i) * (1 - Math.abs(pp.getY(i)) / 8) + Math.sin(pp.getY(i) * 0.6) * 0.8); cr.rotateX(-Math.PI / 2);
        P.put(mk(cr, mat(0x0a1a3a)), 0, 0, 0.05);
        const cl = []; for (let k = 0; k < 8; k++) { const side = k % 2 ? 1 : -1, lz = -6 + k * 1.6; const [x, z] = P.W(side * 1.6 + Math.sin(lz * 0.6) * 0.8, lz); cl.push([x, z, 0.5 + R() * 0.6, R() * 6]); }
        later.push([SPECIES.crystal({ lo: 0x2a78c8, hi: 0xc8f4ff, seed: 3 }), vcMat('iceCrystal', { emissive: 0x2a7ad8, ei: 0.55 }), cl, { occ: OC.crystal, tilt: 0.4 }]);
        for (let k = 0; k < 5; k++) { const a = R() * TAU; P.rock(Math.cos(a) * 6, Math.sin(a) * 6, 1 + R() * 0.8, big); }
        // webs and cocoons
        const wb = VB(); for (let k = 0; k < 5; k++) { const lx = (R() - 0.5) * 8, lz = (R() - 0.5) * 10, y0 = P.hy(lx, lz); for (let s = 0; s < 6; s++) { const a = s / 6 * TAU, a2 = a + TAU / 6; const t = new THREE.BufferGeometry(); t.setAttribute('position', new THREE.Float32BufferAttribute([lx, y0 + 1.2, lz, lx + Math.cos(a) * 1.4, y0 + 1.2 + Math.sin(a) * 1.1, lz + 0.2, lx + Math.cos(a2) * 1.4, y0 + 1.2 + Math.sin(a2) * 1.1, lz + 0.2], 3)); wb.add(t, C(s % 2 ? 0xffffff : 0xd8e8f4), null, false); } }
        const web = new THREE.Mesh(wb.build(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false })); P.g.add(web);
        for (let k = 0; k < 3; k++) { const co = mk(new THREE.SphereGeometry(0.4, 8, 6), mat(0xf0f0e8)); co.scale.set(1, 2.2, 1); P.put(co, -3 + k * 3, 4.5 - k, 0.8); }
        break;
      }
    }
  }
  if (rocks.length) later.push([SPECIES.rock({ rock: key === 'frostveil' ? 0x8a9aa8 : Z.lava ? 0x3a302c : Z.dark ? 0x4a5250 : 0x8a8a82, cap: key === 'frostveil' ? 0xf4f8ff : Z.lava ? null : Z.dark ? 0x2e5a3a : 0x5a9a3a, seed: 21 }), vcMat('poiRock' + key), rocks, { y: 0.1 }]);
  const bigR = big.filter((b) => b[4] !== 'basalt'), bas = big.filter((b) => b[4] === 'basalt');
  if (bigR.length) later.push([SPECIES.rockCluster({ rock: key === 'frostveil' ? 0x8a9aa8 : Z.lava ? 0x3a2e28 : Z.dark ? 0x52585a : 0x8a8a82, cap: key === 'frostveil' ? 0xf4f8ff : Z.lava ? null : 0x4a8a3a, seed: 22 }), vcMat('poiBig' + key), bigR, { occ: OC.cluster, y: 0 }]);
  if (bas.length) later.push([SPECIES.basalt({ seed: 4 }), vcMat('basalt'), bas.map((b) => b.slice(0, 4)), { occ: OC.basalt, y: 0 }]);
  if (bones.length) later.push([boneGeo(), vcMat('bones'), bones, { y: 0 }]);
  // signpost at the spawn crossroads, one arm per portal
  if (Z.kind === 'field') {
    const [sx, sz] = Z.spawn; let best = null;
    for (let k = 0; k < 16; k++) { const a = k / 16 * TAU, x = sx + Math.cos(a) * 6.5, z = sz + Math.sin(a) * 6.5; let rd = 1e9; for (const r of c.roads) rd = Math.min(rd, segDist(x, z, ...r)); if (rd > 2.6 && rd < 5 && (!best || rd < best[2])) best = [x, z, rd]; }
    if (best) {
      const labels = Z.portals.map((p) => p.label.replace(/ \(.*\)/, '')), tex = signLabelTex(labels), sm = new THREE.MeshToonMaterial({ map: tex, gradientMap: vegRamp });
      const sp = new THREE.Group(); sp.add(mk(new THREE.CylinderGeometry(0.1, 0.12, 3.4, 6), wood, 0, 1.7, 0));
      Z.portals.forEach((p, i) => {
        const a = Math.atan2(p.z - best[1], p.x - best[0]), g = boxT(1.9, 0.36, 0.07, 1), uv = g.attributes.uv;
        for (let f = 0; f < 6; f++) { const b = f * 4, v0 = 1 - (i + 1) / labels.length, v1 = 1 - i / labels.length, fl = false; uv.setXY(b, fl ? 1 : 0, v1); uv.setXY(b + 1, fl ? 0 : 1, v1); uv.setXY(b + 2, fl ? 1 : 0, v0); uv.setXY(b + 3, fl ? 0 : 1, v0); }
        sp.add(mk(g, sm, Math.cos(a) * 0.95, 2.9 - i * 0.45, Math.sin(a) * 0.95, 0, -a, 0));
      });
      sp.position.set(best[0], heightAt(best[0], best[1]), best[1]); group.add(sp);
    }
  }
  // rock formations framing the zone edge
  const edge = [], half = c.half;
  for (let k = 0; k < 40; k++) { const s = Math.floor(R() * 4), t = (R() * 2 - 1) * (half - 10), d = half - 6 + R() * 6; const x = s === 0 ? d : s === 1 ? -d : t, z = s === 2 ? d : s === 3 ? -d : t; if (Z.portals.some((p) => Math.hypot(x - p.x, z - p.z) < 16)) continue; edge.push([x, z, 3 + R() * 3.5, R() * 6]); }
  later.push([SPECIES.rockCluster({ rock: key === 'frostveil' ? 0x8a9aa8 : Z.lava ? 0x3a2e28 : Z.dark ? 0x4a5052 : 0x8a8478, cap: key === 'frostveil' ? 0xf4f8ff : Z.lava ? null : Z.dark ? 0x2e5a3a : 0x5a9a3a, seed: 30 }), vcMat('edgeRock' + key), edge, { y: -0.3, lo: SPECIES.rock({ rock: key === 'frostveil' ? 0x8a9aa8 : Z.lava ? 0x3a2e28 : Z.dark ? 0x4a5052 : 0x8a8478, cap: null, seed: 31 }), lodR: 1 }]);
  // puddles along the roads (rainy zones)
  if (key === 'greenmoor' || key === 'duskwood') {
    const P = [], U2 = [], I = []; let n = 0;
    for (let k = 0; k < 10; k++) {
      const r = c.roads[k % c.roads.length], t = 0.15 + R() * 0.7, x = r[0] + (r[2] - r[0]) * t + (R() - 0.5) * 3, z = r[1] + (r[3] - r[1]) * t + (R() - 0.5) * 3, rad = 0.8 + R() * 1.1, y = heightAt(x, z) + 0.06;
      if (pois.some((p) => Math.hypot(x - p.x, z - p.z) < p.clear)) continue;
      const g = new THREE.CircleGeometry(rad, 12); g.rotateX(-Math.PI / 2); g.scale(1, 1, 0.7); g.translate(x, y, z);
      const gp = g.attributes.position, gu = g.attributes.uv; for (let i = 0; i < gp.count; i++) { P.push(gp.getX(i), gp.getY(i), gp.getZ(i)); U2.push(gu.getX(i), gu.getY(i)); } g.index.array.forEach((ix) => I.push(ix + n)); n += gp.count;
    }
    if (n) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U2, 2)); g.setIndex(I); const pm = new THREE.Mesh(g, waterMat('circle', key === 'duskwood' ? 0x101c2a : 0x3a5a6a, key === 'duskwood' ? 0x2a3a4a : 0x6a8a9a)); pm.userData.dyn = true; group.add(pm); }
  }
  return later;
}
function toadstoolGeo() {
  const b = VB();
  b.add(new THREE.CylinderGeometry(0.28, 0.4, 2.2, 7), (p, n, c) => c.set(0xf0e8d8).multiplyScalar(0.8 + 0.2 * n.x), M(0, 1.1, 0));
  b.add(new THREE.SphereGeometry(1.3, 12, 5, 0, TAU, 0, Math.PI / 2), (p, n, c) => { const s = Math.sin(p.x * 4.1) * Math.sin(p.z * 3.7) * Math.sin(p.y * 5 + 1); c.set(s > 0.42 ? 0xffffff : 0xd83a3a).multiplyScalar(0.75 + 0.3 * n.y); }, M(0, 2.1, 0, 0, 0, 0, 1, 0.6, 1));
  b.add(new THREE.CircleGeometry(1.25, 12), C(0xe8d8c0), M(0, 2.1, 0, Math.PI / 2, 0, 0));
  return b.build();
}
function signLabelTex(labels) {
  return canvasTex('signlbl:' + labels.join('|'), 256, (x, N, R, H) => {
    labels.forEach((l, i) => {
      const y = i * 64; x.fillStyle = '#a0703e'; x.fillRect(0, y, N, 64); x.fillStyle = '#7a5230'; x.fillRect(0, y, N, 5); x.fillRect(0, y + 59, N, 5);
      x.fillStyle = '#2a1a0e'; let fs = 30; x.font = `bold ${fs}px serif`; while (x.measureText(l).width > 220 && fs > 14) { fs -= 2; x.font = `bold ${fs}px serif`; }
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(l, N / 2 - 8, y + 33); x.beginPath(); x.moveTo(N - 18, y + 22); x.lineTo(N - 4, y + 32); x.lineTo(N - 18, y + 42); x.fill();
    });
  }, { h: labels.length * 64, clamp: true });
}
// flying critters around the player: butterflies, birds, bats (one InstancedMesh each)
function critters(group, animated, kind, n, heightAt, R) {
  const wing = kind === 'butterfly' ? [0, 0, 0, -0.2, 0, 0.12, -0.18, 0, -0.14] : kind === 'bird' ? [0, 0, 0, -0.75, 0.06, -0.2, -0.55, 0, 0.12] : [0, 0, 0, -0.4, 0.05, -0.18, -0.3, 0, 0.12];
  const pos = [...wing, ...wing.map((v, i) => (i % 3 === 0 ? -v : v))];
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  const m = new THREE.MeshBasicMaterial({ color: kind === 'butterfly' ? 0xffffff : kind === 'bird' ? 0x2a2a34 : 0x141018, side: THREE.DoubleSide });
  const im = new THREE.InstancedMesh(g, m, n); im.frustumCulled = false; im.userData.dyn = true;
  const cols = [0xffe04a, 0xff8ac8, 0xffffff, 0x8ad0ff, 0xffa04a], col = new THREE.Color();
  const P = []; for (let i = 0; i < n; i++) { P.push([R() * 60 - 30, R() * 60 - 30, R() * TAU, 0.5 + R(), R()]); if (kind === 'butterfly') im.setColorAt(i, col.set(cols[i % cols.length])); }
  group.add(im);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
  animated.push({ update: (t, dt, f) => {
    for (let i = 0; i < n; i++) {
      const [ax, az, ph, sp, rr] = P[i]; let x, y, z, head;
      if (kind === 'butterfly') { const W = 40; x = f.x + ((((ax + Math.sin(t * 0.3 * sp + ph) * 4 - f.x) % W) + W * 1.5) % W) - W / 2; z = f.z + ((((az + Math.cos(t * 0.25 * sp + ph) * 4 - f.z) % W) + W * 1.5) % W) - W / 2; y = heightAt(x, z) + 0.7 + Math.sin(t * 2.3 + ph) * 0.35; head = t * 0.3 * sp + ph; }
      else if (kind === 'bird') { const a = t * 0.12 * sp + ph, r = 25 + rr * 25; x = f.x + ax * 0.5 + Math.cos(a) * r; z = f.z + az * 0.5 + Math.sin(a) * r; y = f.y + 22 + rr * 14 + Math.sin(t * 0.5 + ph) * 2; head = -a; }
      else { const a = t * (0.9 + sp * 0.6) + ph, r = 6 + rr * 10; x = f.x + Math.cos(a) * r + Math.sin(t * 3 + ph) * 1.2; z = f.z + Math.sin(a * 1.3) * r; y = heightAt(x, z) + 4 + rr * 6 + Math.sin(t * 4 + ph); head = -a; }
      const flap = kind === 'bird' ? 0.55 + 0.45 * Math.sin(t * 5 + ph) : 0.25 + 0.75 * Math.abs(Math.sin(t * (kind === 'bat' ? 18 : 12) + ph));
      e.set(0, head, 0); q.setFromEuler(e); const sc = kind === 'butterfly' ? 1 : kind === 'bird' ? 1 : 0.9;
      m4.compose(v.set(x, y, z), q, s.set(sc * flap, sc, sc)); im.setMatrixAt(i, m4);
    }
    im.instanceMatrix.needsUpdate = true;
  } });
}
function iceGlints(group, animated, heightAt, R) {
  const n = 80, sets = [0, 1].map(() => { const g = new THREE.BufferGeometry(), arr = new Float32Array(n * 3), base = []; for (let i = 0; i < n; i++) base.push([R() * 50, R() * 50]); g.setAttribute('position', new THREE.BufferAttribute(arr, 3)); const m = new THREE.PointsMaterial({ color: 0xffffff, size: 0.24, map: glowSprite(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }); const p = new THREE.Points(g, m); p.frustumCulled = false; p.userData.dyn = true; group.add(p); return { g, arr, base, m }; });
  let last = null;
  animated.push({ update: (t, dt, f) => {
    sets[0].m.opacity = 0.5 + 0.5 * Math.sin(t * 3); sets[1].m.opacity = 0.5 - 0.5 * Math.sin(t * 3);
    if (last && Math.hypot(f.x - last.x, f.z - last.z) < 3) return; last = { x: f.x, z: f.z };
    for (const s of sets) { for (let i = 0; i < n; i++) { const W = 50, x = f.x + ((((s.base[i][0] - f.x) % W) + W * 1.5) % W) - W / 2, z = f.z + ((((s.base[i][1] - f.z) % W) + W * 1.5) % W) - W / 2; s.arr.set([x, heightAt(x, z) + 0.12, z], i * 3); } s.g.attributes.position.needsUpdate = true; }
  } });
}

// =====================================================================
// Cinder Caldera raid arena: crater bowl, dwarven pillar ring, phase-driven lava rivers, shrinking lava ring
// =====================================================================
let RAID = null;
function raidSpec(Z) { // arena geometry; data.js may override with Z.arena = {x, z, r}
  const a = Z.arena || { x: 0, z: -5, r: 30 };
  const sp = Z.spawn || [0, 52], ent = Math.atan2(sp[1] - a.z, sp[0] - a.x);
  return { x: a.x, z: a.z, r: a.r, entAng: ent, ridgeR: a.r + 8 };
}
const angDiff = (a, b) => Math.abs(((a - b + Math.PI * 3) % TAU) - Math.PI);
function lavaRiverMat() {
  if (myMats.has('lavaRiver')) return myMats.get('lavaRiver');
  const m = new THREE.ShaderMaterial({
    fog: true, side: THREE.DoubleSide,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uHalfW: { value: 0.9 }, uHeat: { value: 0.8 } }]),
    vertexShader: `#include <common>
      #include <fog_pars_vertex>
      attribute float aSide; attribute vec2 aN; uniform float uHalfW, uTime; varying vec2 vUv; varying float vSide;
      void main() {
        vUv = uv; vSide = aSide;
        vec3 p = position; p.xz += aN * aSide * (uHalfW + 0.35);
        p.y += (1.0 - abs(aSide)) * 0.04 * sin(uTime * 2.0 + uv.y * 3.0);
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <fog_pars_fragment>
      uniform float uTime, uHeat, uHalfW; varying vec2 vUv; varying float vSide;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float s = abs(vSide) * (uHalfW + 0.35) / max(uHalfW, 0.01);   // 0 centre .. 1 at the damage edge .. >1 crust lip
        vec2 q = vec2(vSide * 2.0, vUv.y * 0.9 - uTime * 0.55);
        float n = vn(q * 2.0) * 0.6 + vn(q * 5.0 + 3.1) * 0.4;
        float crust = smoothstep(0.55, 0.8, n) * smoothstep(0.2, 0.9, s);
        vec3 hot = mix(vec3(0.85, 0.16, 0.02), vec3(1.0, 0.62, 0.12), smoothstep(0.45, 0.0, s) * (0.5 + 0.5 * n));
        vec3 col = mix(hot * (0.75 + uHeat * 0.45), vec3(0.12, 0.05, 0.03), max(crust * 0.8, smoothstep(1.0, 1.25, s)));
        col *= 0.9 + 0.2 * sin(uTime * 3.0 + vUv.y * 0.7);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  m.uniforms.uTime = U.time;
  myMats.set('lavaRiver', m); return m;
}
function lavaRingMat() {
  const m = new THREE.ShaderMaterial({
    fog: true, side: THREE.DoubleSide,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uR: { value: 99 }, uC: { value: new THREE.Vector2() } }]),
    vertexShader: `#include <common>
      #include <fog_pars_vertex>
      varying vec2 vW;
      void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <fog_pars_fragment>
      uniform float uR, uTime; uniform vec2 uC; varying vec2 vW;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float d = length(vW - uC) - uR;
        if (d < 0.0) discard;
        float n = vn(vW * 0.35 + vec2(uTime * 0.12, -uTime * 0.08)) * 0.6 + vn(vW * 1.1 - uTime * 0.2) * 0.4;
        vec3 col = mix(vec3(0.7, 0.12, 0.01), vec3(1.0, 0.5, 0.08), n);
        col = mix(col, vec3(0.1, 0.04, 0.02), smoothstep(0.55, 0.85, n) * smoothstep(1.5, 5.0, d) * 0.85);
        col += vec3(1.0, 0.6, 0.2) * (1.0 - smoothstep(0.0, 0.9, d)) * (0.5 + 0.3 * sin(uTime * 6.0));  // bright rising edge
        gl_FragColor = vec4(col * 0.95, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  m.uniforms.uTime = U.time;
  return m;
}
function buildCaldera(Z, A, group, heightAt, obstacles, animated, glows, flames, smokes, R) {
  const dark = texMat('stone', 0x6a5a54), darker = texMat('stone', 0x4a3e3a), bronze = texMat(null, 0xb07a3a), wood = texMat('wood', 0x6a4a2e);
  // carved arena floor + central rune
  const fl = new THREE.CircleGeometry(A.r + 1.5, 48); fl.rotateX(-Math.PI / 2); fl.translate(A.x, 0.03, A.z); planarUV(fl, 0.16); group.add(mk(fl, texMat('flagSoot', 0xd8c8c0)));
  for (const rr of [A.r * 0.42, A.r * 0.75]) { const ring = new THREE.RingGeometry(rr, rr + 0.7, 64); ring.rotateX(-Math.PI / 2); ring.translate(A.x, 0.05, A.z); planarUV(ring, 0.5); group.add(mk(ring, darker)); }
  const rune = new THREE.Mesh(new THREE.CircleGeometry(7, 40), new THREE.MeshBasicMaterial({ map: runeTex(), color: 0xff6a2a, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
  rune.rotation.x = -Math.PI / 2; rune.position.set(A.x, 0.07, A.z); rune.userData.dyn = true; group.add(rune);
  // broken dwarven pillar ring (gap at the entrance)
  const n = 18;
  for (let k = 0; k < n; k++) {
    const a = k / n * TAU; if (angDiff(a, A.entAng) < 0.42) continue;
    const pr = A.r + 1.6, x = A.x + Math.cos(a) * pr, z = A.z + Math.sin(a) * pr, y = heightAt(x, z), broken = k % 3 === 1, h = broken ? 2.5 + R() * 2.5 : 8 + R() * 3;
    const p = new THREE.Group();
    p.add(mk(boxT(2.6, 0.9, 2.6, 1.5), darker, 0, 0.3, 0));
    p.add(mk(boxT(1.9, h, 1.9, 2), dark, 0, h / 2 + 0.7, 0));
    for (const by of [1.6, h * 0.6]) if (by < h) p.add(mk(boxT(2.05, 0.3, 2.05, 1), bronze, 0, by + 0.7, 0));
    p.add(mk(new THREE.BoxGeometry(0.5, 0.9, 0.08), mat(0xff6a1a, { emissive: 0xff4a00, ei: 1.2 }), 0, h * 0.45 + 0.7, -0.99));
    if (!broken) { p.add(mk(boxT(2.5, 0.8, 2.5, 1.5), darker, 0, h + 1.1, 0)); p.add(mk(boxT(1.6, 0.6, 1.6, 1), dark, 0, h + 1.8, 0)); }
    else { const c = mk(boxT(1.9, 1.6, 1.9, 2), dark, 0, 0, 0); c.rotation.set(0.3, 0.4, 0.5); c.position.set(0, h + 1.2, 0); p.add(c); }
    p.position.set(x, y, z); p.rotation.y = -a + Math.PI / 2; p.userData.occR = Math.max(2.2, h * 0.45); p.userData.occH = h * 0.5; group.add(p);
    obstacles.push({ x, z, r: 1.45, kind: 'pillar' });
    if (broken) { const fx = A.x + Math.cos(a + 0.05) * (pr + 3.2), fz = A.z + Math.sin(a + 0.05) * (pr + 3.2); const fall = mk(boxT(1.9, 1.9, 5, 2), dark, fx, heightAt(fx, fz) + 0.8, fz, 0, -a + 0.5, 0.2); group.add(fall); obstacles.push({ x: fx, z: fz, r: 1.6, kind: 'pillar' }); }
    glows.push([x - Math.cos(a) * 1.1, y + h * 0.45 + 0.7, z - Math.sin(a) * 1.1, 0xff6a1a]);
  }
  // dwarven gate at the entrance
  { const gr = A.r + 1.6, gx = A.x + Math.cos(A.entAng) * gr, gz = A.z + Math.sin(A.entAng) * gr, gy = heightAt(gx, gz), g = new THREE.Group();
    for (const s of [-1, 1]) { g.add(mk(boxT(2.4, 11, 2.4, 2), dark, s * 5, 5.5, 0)); g.add(mk(boxT(3, 1, 3, 1.5), darker, s * 5, 0.5, 0)); g.add(mk(boxT(2.6, 0.35, 2.6, 1), bronze, s * 5, 7.5, 0)); }
    const lint = mk(boxT(9, 1.6, 2.2, 2), dark, -1.4, 11.6, 0, 0, 0, -0.12); g.add(lint);
    g.add(mk(boxT(3.2, 1.2, 0.3, 1), bronze, -1.2, 11.5, 1.15, 0, 0, -0.12));
    g.position.set(gx, gy, gz); g.rotation.y = -A.entAng + Math.PI / 2; g.userData.occR = 6; g.userData.occH = 6; group.add(g);
    const tx = -Math.sin(A.entAng), tz = Math.cos(A.entAng);
    for (const s of [-1, 1]) obstacles.push({ x: gx + tx * 5 * s, z: gz + tz * 5 * s, r: 1.6, kind: 'pillar' });
  }
  // lavafall on the far rim (opposite the entrance) feeding the rivers
  const fa = A.entAng + Math.PI, lfx = A.x + Math.cos(fa) * (A.r + 3), lfz = A.z + Math.sin(fa) * (A.r + 3);
  const lavaT = propTex('lavaflow'), fallM = new THREE.MeshBasicMaterial({ map: lavaT, color: 0xffffff });
  animated.push({ update: (t) => lavaT.offset.set(0, -t * 0.25) });
  const lf = new THREE.Mesh(new THREE.PlaneGeometry(6, 9, 1, 1), fallM); lf.position.set(lfx, heightAt(lfx, lfz) + 3.5, lfz); lf.rotation.set(-0.35, -fa - Math.PI / 2, 0, 'YXZ'); lf.userData.dyn = true; group.add(lf);
  glows.push([lfx, heightAt(lfx, lfz) + 3, lfz, 0xff7a2a], [lfx, heightAt(lfx, lfz) + 6, lfz, 0xff5a10]); smokes.push([lfx, heightAt(lfx, lfz) + 6, lfz, 1.6]);
  // lava rivers (damage zones): from the lavafall, branching left and right to the arena edge
  const loc = (u, v) => { const ux = Math.cos(fa), uz = Math.sin(fa), vx = -uz, vz = ux; return new THREE.Vector3(A.x + ux * u + vx * v, 0, A.z + uz * u + vz * v); };
  const rivers = [
    [loc(A.r + 2, 0), loc(A.r * 0.62, 1.5), loc(A.r * 0.35, -5), loc(A.r * 0.05, -16), loc(-A.r * 0.3, -A.r - 2)],
    [loc(A.r * 0.62, 1.5), loc(A.r * 0.45, 9), loc(A.r * 0.1, 19), loc(-A.r * 0.25, A.r + 2)],
    [loc(A.r * 0.1, -A.r - 2), loc(A.r * 0.02, -A.r * 0.62), loc(-A.r * 0.15, -A.r * 0.48)],
  ].map((pts) => new THREE.CatmullRomCurve3(pts).getSpacedPoints(Math.round(pts.length * 14)));
  const P = [], N2 = [], S = [], UV = [], I = [];
  let base = 0;
  for (const pts of rivers) {
    let along = 0;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
      if (i) along += p.distanceTo(pts[i - 1]);
      for (const sd of [-1, 0, 1]) { P.push(p.x, heightAt(p.x, p.z) + 0.07, p.z); N2.push(-dz / L, dx / L); S.push(sd); UV.push(sd, along / 4); }
      if (i) { const o = base + (i - 1) * 3; I.push(o, o + 3, o + 1, o + 1, o + 3, o + 4, o + 1, o + 4, o + 2, o + 2, o + 4, o + 5); }
    });
    base += pts.length * 3;
  }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); rg.setAttribute('aN', new THREE.Float32BufferAttribute(N2, 2)); rg.setAttribute('aSide', new THREE.Float32BufferAttribute(S, 1)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); rg.setIndex(I); rg.computeBoundingSphere(); rg.boundingSphere.radius += 6;
  const rm = lavaRiverMat(), rivMesh = new THREE.Mesh(rg, rm); rivMesh.userData.dyn = true; rivMesh.renderOrder = 1; group.add(rivMesh);
  rivers.forEach((pts) => pts.forEach((p, i) => { if (i % 7 === 3) glows.push([p.x, 0.9, p.z, 0xff5a10]); }));
  // rising lava ring (outside the safe radius)
  const ringM = lavaRingMat(); ringM.uniforms.uC.value.set(A.x, A.z);
  const ringMesh = new THREE.Mesh(new THREE.RingGeometry(4, A.r + 7, 72, 1), ringM); ringMesh.rotation.x = -Math.PI / 2; ringMesh.position.set(A.x, 0.11, A.z); ringMesh.userData.dyn = true; ringMesh.visible = false; group.add(ringMesh);
  // pylon sockets (gameplay spawns the Ember Pylons here) + boss spawn
  const pylons = [0.25, 0.75, 1.25, 1.75].map((f) => { const a = A.entAng + Math.PI * f, x = A.x + Math.cos(a) * A.r * 0.62, z = A.z + Math.sin(a) * A.r * 0.62; group.add(mk(new THREE.CylinderGeometry(1.4, 1.7, 0.45, 8), darker, x, 0.22, z)); group.add(mk(new THREE.TorusGeometry(1.2, 0.08, 4, 16), mat(0xff6a1a, { emissive: 0xff4a00, ei: 1 }), x, 0.47, z, Math.PI / 2, 0, 0)); return { x: +x.toFixed(2), z: +z.toFixed(2) }; });
  // control: phases + ring radius, smoothly animated
  const st = { phase: 1, halfW: 0.9, halfWT: 0.9, heat: 0.8, heatT: 0.8, ringR: A.r + 8, ringT: A.r + 8 };
  const PH = { 0: [0.9, 0.6], 1: [0.9, 0.8], 2: [2.2, 1.3], 3: [2.6, 1.7] };
  animated.push({ update: (t, dt) => {
    const k = Math.min(1, dt * 0.8);
    st.halfW += (st.halfWT - st.halfW) * k; st.heat += (st.heatT - st.heat) * k;
    const rk = Math.min(1, dt * 1.2); st.ringR += Math.max(-dt * 2.5, Math.min(dt * 2.5, st.ringT - st.ringR)) * (rk > 0 ? 1 : 0);
    rm.uniforms.uHalfW.value = st.halfW; rm.uniforms.uHeat.value = st.heat;
    ringM.uniforms.uR.value = st.ringR; ringMesh.visible = st.ringR < A.r + 6.5;
    rune.material.opacity = 0.35 + 0.15 * Math.sin(t * 1.5) + (st.phase >= 3 ? 0.25 : 0);
  } });
  const segD = (x, z) => { let m = 1e9; for (const pts of rivers) for (let i = 1; i < pts.length; i++) m = Math.min(m, segDist(x, z, pts[i - 1].x, pts[i - 1].z, pts[i].x, pts[i].z)); return m; };
  return {
    info: { center: { x: A.x, z: A.z }, radius: A.r, entrance: { x: +(A.x + Math.cos(A.entAng) * A.r).toFixed(2), z: +(A.z + Math.sin(A.entAng) * A.r).toFixed(2) }, bossSpawn: { x: +loc(A.r * 0.3, 0).x.toFixed(2), z: +loc(A.r * 0.3, 0).z.toFixed(2) }, pylons, lavafall: { x: +lfx.toFixed(2), z: +lfz.toFixed(2) } },
    setPhase(p, instant) { st.phase = p; const [w, h] = PH[p] || PH[1]; st.halfWT = w; st.heatT = h; if (instant) { st.halfW = w; st.heat = h; } return p; },
    setRadius(r, instant) { st.ringT = r == null ? A.r + 8 : Math.max(4, Math.min(A.r + 8, r)); if (instant) st.ringR = st.ringT; return st.ringT; },
    lavaAt(x, z) { // 0 = safe, 1 = in lava (rivers at their current width, or outside the current safe radius)
      const dc = Math.hypot(x - A.x, z - A.z);
      if (dc <= A.r + 4 && dc > st.ringR) return 1;
      return segD(x, z) < st.halfW ? 1 : 0;
    },
    zones() { return { rivers: rivers.map((pts) => ({ points: pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1).map((p) => [+p.x.toFixed(2), +p.z.toFixed(2)]), halfWidth: +st.halfW.toFixed(2), targetHalfWidth: st.halfWT })), ring: { x: A.x, z: A.z, safeRadius: +Math.min(st.ringR, A.r + 4).toFixed(2), targetSafeRadius: st.ringT, outerRadius: A.r + 4 }, phase: st.phase }; },
  };
}

// =====================================================================
// The Sunken Colosseum (Lv60 raid, js/colosseum.js): half-flooded arena bowl, tiered stands with a crowd,
// sunken colonnade, south gate + corridor to a walled antechamber, rising-tide water ring (gameplay-driven)
// =====================================================================
function coloSpec(Z) {
  const a = Z.arena || { x: 0, z: -10, r: 28 };
  const ent = Math.PI / 2; // gate faces +z (atan2(z, x) convention)
  const room = Z.ante || { x0: -21, x1: 21, z0: 37, z1: 68 };
  const cor = { hw: 4.2, z0: a.z + a.r - 2, z1: room.z0 + 1 };
  const inside = (x, z, pad = 0) => Math.hypot(x - a.x, z - a.z) < a.r + 0.6 + pad || (Math.abs(x) < cor.hw + pad && z > cor.z0 - pad && z < cor.z1 + pad) || (x > room.x0 - pad && x < room.x1 + pad && z > room.z0 - pad && z < room.z1 + pad);
  return { x: a.x, z: a.z, r: a.r, entAng: ent, room, cor, inside, standR: a.r + 2.6 };
}
function waterRingMat(A) {
  const m = new THREE.ShaderMaterial({
    fog: true, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uR: { value: 99 }, uC: { value: new THREE.Vector2(A.x, A.z) }, uDeep: { value: 0 } }]),
    vertexShader: `#include <common>
      #include <fog_pars_vertex>
      varying vec2 vW;
      void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <fog_pars_fragment>
      uniform float uR, uTime, uDeep; uniform vec2 uC; varying vec2 vW;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float d = length(vW - uC) - uR;
        if (d < 0.0) discard;
        float n = vn(vW * 0.45 + vec2(uTime * 0.25, -uTime * 0.18)) * 0.6 + vn(vW * 1.3 - uTime * 0.35) * 0.4;
        vec3 shallow = vec3(0.16, 0.52, 0.56), deep = vec3(0.04, 0.2, 0.3);
        vec3 col = mix(shallow, deep, clamp(d / 6.0, 0.0, 1.0) * (0.4 + 0.6 * uDeep));
        col += vec3(0.55, 0.85, 0.9) * smoothstep(0.62, 0.8, n) * 0.35;
        float foam = 1.0 - smoothstep(0.0, 0.7 + 0.3 * sin(uTime * 4.0 + vW.x), d);
        col = mix(col, vec3(0.92, 0.98, 1.0), foam * (0.55 + 0.45 * uDeep));
        float a = mix(0.55, 0.8, uDeep) + foam * 0.2;
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  m.uniforms.uTime = U.time;
  return m;
}
function buildColosseum(Z, A, group, heightAt, obstacles, animated, glows, flames, smokes, R) {
  const stone = texMat('stone', 0xd8c8a8), stoneD = texMat('stone', 0xa89880), stoneW = texMat('stone', 0x8a9a92), plaster = texMat('plaster', 0xe8dcc0), bronze = texMat(null, 0x3a8a7a), gold = mat(0xd8b04a, { metal: true, rough: 0.3 });
  const BS = (m) => { const c = m.clone(); c.side = THREE.BackSide; return c; };
  const stoneBS = BS(stone), stoneDBS = BS(stoneD);
  const gap = 0.2, gA0 = A.entAng + gap, gLen = TAU - gap * 2; // ring arcs (gate gap at +z); RingGeometry theta: (cos, sin) -> (x, -z) after rotateX(-PI/2)
  const thetaOf = (a) => -a; // world angle a (atan2(z, x)) -> ring theta
  const arc = (r0, r1, y, m, t0 = thetaOf(A.entAng) + gap, tl = gLen, seg = 96) => { const g = new THREE.RingGeometry(r0, r1, seg, 1, t0, tl); g.rotateX(-Math.PI / 2); g.translate(A.x, y, A.z); planarUV(g, 0.25); const o = mk(g, m); o.userData.dyn = true; return o; };
  const wall = (r, y0, y1, m, t0 = gA0, tl = gLen, seg = 96) => { const g = new THREE.CylinderGeometry(r, r, y1 - y0, seg, 1, true, t0 + Math.PI / 2, tl); g.translate(A.x, (y0 + y1) / 2, A.z); const o = mk(g, m); o.userData.dyn = true; o.castShadow = false; return o; };
  // --- arena floor: sand disc + inlaid stone rings + the sunken outer ring (shallow water, gameplay tide on top) ---
  const sandR = A.r - 7;
  { const g = new THREE.CircleGeometry(sandR + 0.4, 64); g.rotateX(-Math.PI / 2); g.translate(A.x, 0.03, A.z); planarUV(g, 0.12); group.add(mk(g, texMat('g:dirt:path', 0xf0dcb0))); }
  for (const rr of [4, sandR * 0.62, sandR]) { const g = new THREE.RingGeometry(rr, rr + 0.55, 72); g.rotateX(-Math.PI / 2); g.translate(A.x, 0.05, A.z); planarUV(g, 0.5); group.add(mk(g, stoneD)); }
  { const g = new THREE.RingGeometry(sandR + 0.5, A.r + 1.2, 72); g.rotateX(-Math.PI / 2); g.translate(A.x, -0.05, A.z); planarUV(g, 0.2); group.add(mk(g, texMat('stone', 0x5a6a62))); } // drowned flagstones under the water
  const emblem = new THREE.Mesh(new THREE.CircleGeometry(3.6, 40), new THREE.MeshBasicMaterial({ map: runeTex(), color: 0x6ae0d0, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  emblem.rotation.x = -Math.PI / 2; emblem.position.set(A.x, 0.07, A.z); emblem.userData.dyn = true; group.add(emblem);
  const shallowM = new THREE.MeshBasicMaterial({ color: 0x2a8a8a, transparent: true, opacity: 0.5, depthWrite: false });
  { const g = new THREE.RingGeometry(sandR + 0.3, A.r + 1.4, 72, 1); g.rotateX(-Math.PI / 2); const o = new THREE.Mesh(g, shallowM); o.position.set(A.x, 0.09, A.z); o.userData.dyn = true; o.renderOrder = 1; group.add(o); animated.push({ update: (t) => { shallowM.opacity = 0.45 + 0.06 * Math.sin(t * 0.9); } }); }
  const tideM = waterRingMat(A), tide = new THREE.Mesh(new THREE.RingGeometry(2, A.r + 1.4, 80, 1), tideM); tide.rotation.x = -Math.PI / 2; tide.position.set(A.x, 0.16, A.z); tide.userData.dyn = true; tide.renderOrder = 2; tide.visible = false; group.add(tide);
  // --- tiered stands (BackSide faces: they vanish when the camera swings outside the bowl) ---
  const tiers = 6, step = 2.6, rise = 1.55;
  group.add(wall(A.r + 1.4, -0.2, 2.2, stoneDBS)); // podium wall
  group.add(arc(A.r + 1.4, A.standR, 2.2, stone));
  for (let i = 0; i < tiers; i++) {
    const r0 = A.standR + i * step, y0 = 2.2 + i * rise, y1 = y0 + rise;
    group.add(wall(r0, y0, y1, i % 2 ? stoneBS : stoneDBS));
    group.add(arc(r0, r0 + step, y1, i % 2 ? plaster : stone));
  }
  const outerR = A.standR + tiers * step, topY = 2.2 + tiers * rise;
  group.add(wall(outerR, topY, topY + 4.5, stoneDBS)); group.add(arc(outerR, outerR + 1.2, topY + 4.5, stoneD));
  // outer shell (seen from the antechamber / outside), arches painted dark
  { const g = new THREE.CylinderGeometry(outerR + 1.2, outerR + 2.5, topY + 4.6, 96, 1, true, gA0 + Math.PI / 2, gLen); g.translate(A.x, (topY + 4.6) / 2 - 0.1, A.z); const o = mk(g, stoneD); o.userData.dyn = true; group.add(o); }
  // crowd: instanced spectators on the tiers (bob when the crowd roars)
  const crowdN = QUALITY.low ? 160 : 360, body = new THREE.CapsuleGeometry(0.28, 0.5, 2, 6); body.translate(0, 0.55, 0);
  { const head = new THREE.SphereGeometry(0.22, 8, 6); head.translate(0, 1.15, 0); const merged = mergeGeos([body, head]); var crowd = new THREE.InstancedMesh(merged, new THREE.MeshLambertMaterial({ color: 0xffffff }), crowdN); }
  crowd.castShadow = false; crowd.frustumCulled = false; crowd.userData.dyn = true;
  const seats = [], CC = [0xc84a3a, 0x3a7ac8, 0xe8c84a, 0x6aa84a, 0xe8e0d0, 0x8a4ab8, 0xd87a2a, 0x2aa8a0], ccol = new THREE.Color(), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler(), v4 = new THREE.Vector3(), s4 = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < crowdN; i++) {
    let a, tier, tries = 0; do { a = R() * TAU; tier = Math.floor(R() * tiers); tries++; } while ((angDiff(a, A.entAng) < gap + 0.12 || (angDiff(a, A.entAng + Math.PI * 0.72) < 0.32 && tier < 4)) && tries < 20); // gate + the collapsed section stay empty
    const r = A.standR + tier * step + step * (0.35 + R() * 0.3), x = A.x + Math.cos(a) * r, z = A.z + Math.sin(a) * r, y = 2.2 + (tier + 1) * rise;
    seats.push([x, y, z, -a - Math.PI / 2, R() * TAU, 0.85 + R() * 0.3]);
    crowd.setColorAt(i, ccol.set(CC[Math.floor(R() * CC.length)]).multiplyScalar(0.75 + R() * 0.35));
  }
  const crowdSt = { k: 0.25, kT: 0.25 };
  const placeCrowd = (t) => { for (let i = 0; i < seats.length; i++) { const [x, y, z, ry, ph, sc] = seats[i]; const bob = Math.max(0, Math.sin(t * (3 + crowdSt.k * 6) + ph)) * 0.35 * crowdSt.k; e4.set(0, ry, 0); q4.setFromEuler(e4); m4.compose(v4.set(x, y + bob, z), q4, s4.setScalar(sc)); crowd.setMatrixAt(i, m4); } crowd.instanceMatrix.needsUpdate = true; };
  placeCrowd(0); group.add(crowd);
  let crowdT = 0;
  animated.push({ update: (t, dt) => { crowdSt.k += (crowdSt.kT - crowdSt.k) * Math.min(1, dt * 1.5); if ((crowdT += dt) > (QUALITY.low ? 0.12 : 0.05) && crowdSt.k > 0.05) { crowdT = 0; placeCrowd(t); } } });
  // collapsed section of the stands sliding into the water (rubble)
  { const a0 = A.entAng + Math.PI * 0.72; for (let i = 0; i < 9; i++) { const a = a0 + (R() - 0.5) * 0.5, r = A.r + 1 + R() * 10, x = A.x + Math.cos(a) * r, z = A.z + Math.sin(a) * r, s = 1.2 + R() * 1.6; const b = mk(boxT(s * 1.6, s, s * 1.2, 1.5), i % 2 ? stone : stoneW, x, s * 0.3 + (r > A.r + 3 ? 2 + (r - A.r) * 0.4 : -0.2), z, R() * 0.6, R() * 3, R() * 0.6); b.userData.occR = 0; group.add(b); if (r < A.r + 1) obstacles.push({ x, z, r: s * 0.8, kind: 'rubble' }); } }
  // sunken colonnade on the water ring: tall columns, some broken / tilted, bronze-teal bands
  const colN = 16;
  for (let k = 0; k < colN; k++) {
    const a = (k + 0.5) / colN * TAU; if (angDiff(a, A.entAng) < 0.35) continue;
    const r = A.r - 2.2, x = A.x + Math.cos(a) * r, z = A.z + Math.sin(a) * r, broken = k % 4 === 1 || k % 5 === 3, h = broken ? 2.2 + R() * 2 : 9 + R() * 1.5;
    const p = new THREE.Group();
    p.add(mk(boxT(2, 0.6, 2, 1), stoneW, 0, 0.1, 0));
    p.add(mk(new THREE.CylinderGeometry(0.7, 0.8, h, 12), stone, 0, h / 2 + 0.4, 0));
    for (let f = 0; f < 6; f++) { const fa = f / 6 * TAU; p.add(mk(new THREE.BoxGeometry(0.12, h * 0.92, 0.14), stoneD, Math.cos(fa) * 0.74, h / 2 + 0.4, Math.sin(fa) * 0.74, 0, -fa, 0)); }
    p.add(mk(new THREE.CylinderGeometry(0.86, 0.86, 0.3, 12), bronze, 0, 1.1, 0));
    if (!broken) { p.add(mk(boxT(1.9, 0.6, 1.9, 1), stone, 0, h + 0.7, 0)); p.add(mk(new THREE.CylinderGeometry(0.9, 0.7, 0.5, 12), stoneD, 0, h + 0.25, 0)); }
    else { const c = mk(new THREE.CylinderGeometry(0.7, 0.7, 2.6, 10), stone, 0, 0, 0); c.rotation.set(1.3, R() * 3, 0.2); c.position.set(Math.cos(a) * 1.6, 0.45, Math.sin(a) * 1.6); p.add(c); }
    p.position.set(x, 0, z); p.rotation.y = R() * 0.3; if (broken) p.rotation.z = (R() - 0.5) * 0.1; p.userData.occR = Math.max(1.6, h * 0.4); p.userData.occH = h * 0.5; group.add(p);
    obstacles.push({ x, z, r: 1.0, kind: 'pillar' });
    if (!broken && k % 2 === 0) { flames.push([x - Math.cos(a) * 0.95, h + 1.05, z - Math.sin(a) * 0.95, 1.2, 0x7ae8ff]); glows.push([x, h + 1.4, z, 0x6ad8ff]); }
  }
  // braziers on the podium rim (warm light against the teal water)
  for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU + 0.31; if (angDiff(a, A.entAng) < 0.4) continue; const r = A.r + 2.0, x = A.x + Math.cos(a) * r, z = A.z + Math.sin(a) * r; const g = new THREE.Group(); g.add(mk(new THREE.CylinderGeometry(0.25, 0.35, 1.2, 8), bronze, 0, 2.8, 0)); g.add(mk(new THREE.CylinderGeometry(0.75, 0.4, 0.5, 10), bronze, 0, 3.55, 0)); g.position.set(x, 0, z); group.add(g); flames.push([x, 3.75, z, 1.6, 0xff9a3a]); glows.push([x, 4.2, z, 0xffa040]); }
  // champion's box (opposite the gate): raised dais, canopy, banners
  { const a = A.entAng + Math.PI, r = A.standR + 1.5, x = A.x + Math.cos(a) * r, z = A.z + Math.sin(a) * r, g = new THREE.Group();
    g.add(mk(boxT(12, 1.2, 6, 2), stone, 0, 5.4, 0)); for (const s of [-1, 1]) { g.add(mk(new THREE.CylinderGeometry(0.4, 0.45, 6, 10), stone, s * 5.4, 8.6, 1.8)); g.add(mk(new THREE.CylinderGeometry(0.4, 0.45, 6, 10), stone, s * 5.4, 8.6, -1.8)); }
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 7.6, 2.4, 4, 1), texMat('canvas', 0x1e7a78)); can.rotation.y = Math.PI / 4; can.position.y = 12.8; can.scale.set(1, 1, 0.55); g.add(can);
    g.add(mk(boxT(12.6, 0.5, 4.6, 1), gold, 0, 11.6, 0));
    for (const s of [-2.6, 0, 2.6]) { const b = mk(new THREE.PlaneGeometry(1.8, 4.2), texMat('canvas', s ? 0x1e6a7a : 0xd8b04a, { side: THREE.DoubleSide }), s, 3.2, 3.05); g.add(b); }
    g.position.set(x, 0, z); g.rotation.y = -a + Math.PI / 2; g.userData.occR = 0; group.add(g); glows.push([x, 7, z, 0xffd27a]); }
  // banners hanging off the top rim, alternating teal / gold
  for (let k = 0; k < 14; k++) { const a = (k / 14) * TAU + 0.12; if (angDiff(a, A.entAng) < 0.45) continue; const r = outerR - 0.15, x = A.x + Math.cos(a) * r, z = A.z + Math.sin(a) * r; const b = mk(new THREE.PlaneGeometry(1.6, 4.4), texMat('canvas', k % 2 ? 0x1e7a78 : 0xd8a83a, { side: THREE.DoubleSide }), x, topY + 2.2, z, 0, -a + Math.PI / 2, 0); b.userData.dyn = true; group.add(b); }
  // beast gates (north + east + west): dark arched recesses in the podium wall where the champions enter
  const gates = [A.entAng + Math.PI, A.entAng + Math.PI / 2, A.entAng - Math.PI / 2].map((a) => {
    const r = A.r + 1.5, x = A.x + Math.cos(a) * r, z = A.z + Math.sin(a) * r, g = new THREE.Group();
    for (const s of [-1, 1]) g.add(mk(boxT(1.2, 5, 1.6, 1.5), stoneD, s * 2.4, 2.5, 0));
    g.add(mk(boxT(6, 1.2, 1.8, 1.5), stoneD, 0, 5.4, 0));
    g.add(mk(new THREE.PlaneGeometry(3.6, 4.6), new THREE.MeshBasicMaterial({ color: 0x050808 }), 0, 2.3, 0.2));
    for (let i = 0; i < 5; i++) g.add(mk(new THREE.BoxGeometry(0.09, 4.4, 0.09), texMat('iron', 0x5a5a5a), -1.5 + i * 0.75, 3.6, 0.35)); // raised portcullis
    g.position.set(x, 0, z); g.rotation.y = -a - Math.PI / 2; group.add(g);
    flames.push([x - Math.cos(a) * 0.4 + Math.sin(a) * 3.2, 4.0, z - Math.sin(a) * 0.4 - Math.cos(a) * 3.2, 1, 0xff9a3a], [x - Math.cos(a) * 0.4 - Math.sin(a) * 3.2, 4.0, z - Math.sin(a) * 0.4 + Math.cos(a) * 3.2, 1, 0xff9a3a]);
    return { x: +(A.x + Math.cos(a) * (A.r - 3)).toFixed(2), z: +(A.z + Math.sin(a) * (A.r - 3)).toFixed(2) };
  });
  // the great gate (south) + corridor through the stands
  { const gz = A.z + A.r + 1.6, g = new THREE.Group();
    for (const s of [-1, 1]) { g.add(mk(boxT(3, 14, 3.4, 2), stoneD, s * 6.2, 7, 0)); g.add(mk(boxT(3.4, 0.6, 3.8, 1), bronze, s * 6.2, 9.5, 0)); }
    const archG = new THREE.TorusGeometry(6.2, 1.1, 8, 20, Math.PI); g.add(mk(archG, stone, 0, 10.5, 0));
    g.add(mk(boxT(15.4, 1.6, 3.6, 2), stoneD, 0, 17.6, 0)); g.add(mk(new THREE.PlaneGeometry(5, 2.2), texMat('canvas', 0x1e7a78, { side: THREE.DoubleSide }), 0, 15.2, -1.9));
    g.position.set(A.x, 0, gz); group.add(g); flames.push([A.x - 6.2, 14.4, gz, 1.8, 0xff9a3a], [A.x + 6.2, 14.4, gz, 1.8, 0xff9a3a]);
    for (const s of [-1, 1]) obstacles.push({ x: A.x + s * 6.2, z: gz, r: 1.7, kind: 'pillar' });
    const C0 = A.cor, len = C0.z1 - gz; for (const s of [-1, 1]) { const w0 = mk(boxT(1.2, 9, len, 2), stoneD, s * (C0.hw + 0.6), 4.5, gz + len / 2); w0.userData.dyn = true; w0.material = BS(stoneD).clone(); w0.material.side = THREE.DoubleSide; group.add(w0); }
    const roof = mk(boxT(C0.hw * 2 + 2.4, 1, len - 4, 2), stoneD, 0, 9.4, gz + len / 2 + 1); group.add(roof);
    for (let i = 1; i < 4; i++) { flames.push([-(C0.hw - 0.2), 4.2, gz + i * len / 4, 0.9, 0xff9a3a], [C0.hw - 0.2, 4.2, gz + i * len / 4, 0.9, 0xff9a3a]); glows.push([0, 4.5, gz + i * len / 4, 0xffa040]); }
  }
  // --- antechamber: flagstone hall, low walls with arches, weapon racks, statues of past champions ---
  const RM = A.room, rw = RM.x1 - RM.x0, rd = RM.z1 - RM.z0, rcx = (RM.x0 + RM.x1) / 2, rcz = (RM.z0 + RM.z1) / 2;
  { const g = new THREE.PlaneGeometry(rw + 2, rd + 2); g.rotateX(-Math.PI / 2); g.translate(rcx, 0.04, rcz); planarUV(g, 0.2); group.add(mk(g, texMat('flagMoss', 0xe8dcc8))); }
  const aw = (x, z, w, d, h = 6) => { const o = mk(boxT(w, h, d, 2), stone, x, h / 2, z); group.add(o); };
  aw(RM.x0 - 0.8, rcz, 1.6, rd + 2); aw(RM.x1 + 0.8, rcz, 1.6, rd + 2); aw(rcx, RM.z1 + 0.8, rw + 3.2, 1.6);
  for (const s of [-1, 1]) aw(s * (A.cor.hw + (RM.x1 - A.cor.hw) / 2 + 0.6), RM.z0 - 0.8, RM.x1 - A.cor.hw - 1.2, 1.6, 9);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { const z = RM.z0 + 5 + i * (rd - 8) / 3, x = s * (RM.x1 - 0.6); group.add(mk(new THREE.CylinderGeometry(0.55, 0.65, 6.6, 10), stoneD, x, 3.3, z)); flames.push([x - s * 0.6, 4.6, z, 0.9, 0xff9a3a]); glows.push([x - s * 1, 4.8, z, 0xffa040]); }
  // champion statues flanking the corridor mouth: a stone gladiator raising a trident on a plinth
  for (const s of [-1, 1]) { const x = s * 9, z = RM.z0 + 3, g = new THREE.Group();
    g.add(mk(boxT(3, 1.6, 3, 1.5), stoneD, 0, 0.8, 0)); g.add(mk(new THREE.CylinderGeometry(0.55, 0.75, 2.4, 10), stone, 0, 3.0, 0)); g.add(mk(new THREE.SphereGeometry(0.5, 12, 10), stone, 0, 4.7, 0)); g.add(mk(new THREE.CylinderGeometry(0.85, 0.3, 0.9, 10), stone, 0, 4.0, 0));
    g.add(mk(new THREE.CylinderGeometry(0.18, 0.18, 1.6, 8), stone, -s * 0.85, 3.6, 0, 0, 0, s * 0.5)); g.add(mk(new THREE.CylinderGeometry(0.06, 0.06, 5, 6), bronze, s * 0.8, 4.4, 0)); g.add(mk(new THREE.ConeGeometry(0.4, 0.8, 4), bronze, s * 0.8, 7.2, 0));
    g.add(mk(new THREE.SphereGeometry(0.55, 12, 8, 0, TAU, 0, Math.PI / 2), bronze, 0, 4.75, 0)); g.position.set(x, 0, z); g.rotation.y = s * 0.3; group.add(g); obstacles.push({ x, z, r: 1.7, kind: 'statue' }); }
  for (const [x, z] of [[-17, 58], [17, 58], [-17, 48], [17, 50]]) { const g = new THREE.Group(); g.add(mk(boxT(3, 0.2, 0.9, 1), texMat('wood', 0x7a5a3a), 0, 1.6, 0)); for (const s of [-1, 1]) g.add(mk(new THREE.BoxGeometry(0.15, 1.8, 0.15), texMat('wood', 0x6a4a2e), s * 1.4, 0.9, 0)); for (let i = 0; i < 4; i++) { g.add(mk(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 5), texMat('iron', 0x8a8a8a), -1 + i * 0.66, 1.2, 0.2, 0.15, 0, 0)); } g.position.set(x, 0, z); g.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2; group.add(g); obstacles.push({ x, z, r: 1.2, kind: 'rack' }); }
  // start ring (gameplay lights it while the gauntlet is idle)
  const sr = { x: A.x, z: A.z + A.r - 6, r: 2.6 };
  const startM = new THREE.MeshBasicMaterial({ map: runeTex(), color: 0x7affe8, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending });
  const start = new THREE.Mesh(new THREE.CircleGeometry(sr.r, 40), startM); start.rotation.x = -Math.PI / 2; start.position.set(sr.x, 0.11, sr.z); start.userData.dyn = true; group.add(start);
  const startRing = new THREE.Mesh(new THREE.TorusGeometry(sr.r, 0.08, 4, 40), new THREE.MeshBasicMaterial({ color: 0xbafff4 })); startRing.rotation.x = Math.PI / 2; startRing.position.set(sr.x, 0.15, sr.z); startRing.userData.dyn = true; group.add(startRing);
  // control
  const st = { tideR: A.r + 2, tideT: A.r + 2, deep: 0, start: true };
  animated.push({ update: (t, dt) => {
    st.tideR += Math.max(-dt * 1.5, Math.min(dt * 3, st.tideT - st.tideR));
    tideM.uniforms.uR.value = st.tideR; tide.visible = st.tideR < A.r + 1.2; tideM.uniforms.uDeep.value = st.deep;
    emblem.material.opacity = 0.25 + 0.1 * Math.sin(t * 1.2);
    start.visible = startRing.visible = st.start; if (st.start) { start.rotation.z = t * 0.4; startM.opacity = 0.55 + 0.25 * Math.sin(t * 3); }
  } });
  return {
    info: { center: { x: A.x, z: A.z }, radius: A.r, sandR, gate: { x: A.x, z: +(A.z + A.r).toFixed(2) }, gates, startRing: sr, antechamber: { ...RM }, corridor: { ...A.cor } },
    setTide(r, instant) { st.tideT = r == null ? A.r + 2 : Math.max(4, Math.min(A.r + 2, r)); st.deep = r == null ? 0 : 1; if (instant) st.tideR = st.tideT; return st.tideT; },
    tideAt(x, z) { const d = Math.hypot(x - A.x, z - A.z); return d > st.tideR && d < A.r + 2 ? 1 : 0; },
    tideRadius: () => st.tideR,
    setCrowd(k) { crowdSt.kT = Math.max(0, Math.min(1, k)); return crowdSt.kT; },
    setStartRing(on) { st.start = !!on; },
  };
}
function mergeGeos(list) { // tiny local merge (position/normal/uv) for instanced crowd bodies
  const gs = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0; gs.forEach((g) => { n += g.attributes.position.count; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
  gs.forEach((g) => { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; });
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); return out;
}

// =====================================================================
// navigation export & camera occlusion update
// =====================================================================
function navData(key, Z, isDungeon, half, obstacles) {
  const out = { zone: key, kind: Z.kind, heroRadius: 0.45, circles: obstacles.map((o) => ({ x: +o.x.toFixed(2), z: +o.z.toFixed(2), r: +o.r.toFixed(2), kind: o.kind || 'prop' })), boxes: NAVX.boxes.map((b) => ({ ...b })), polylines: NAVX.lines.map((l) => ({ ...l })), walls: [] };
  if (isDungeon) {
    const rooms = Z.rooms.map(([x, z, r]) => ({ x, z, r })), cors = [];
    for (let i = 1; i < rooms.length; i++) cors.push({ ax: rooms[i - 1].x, az: rooms[i - 1].z, bx: rooms[i].x, bz: rooms[i].z, halfWidth: 2.6 });
    out.walkable = { type: 'rooms', rooms: rooms.map((r) => ({ x: r.x, z: r.z, r: r.r - 0.8 })), corridors: cors };
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9; rooms.forEach((r) => { minX = Math.min(minX, r.x - r.r); maxX = Math.max(maxX, r.x + r.r); minZ = Math.min(minZ, r.z - r.r); maxZ = Math.max(maxZ, r.z + r.r); });
    out.bounds = { minX, maxX, minZ, maxZ };
    // wall faces (informative; walls are enforced by walkable(), not by circles)
    rooms.forEach((r) => { const pts = []; for (let k = 0; k < 32; k++) { const a = k / 32 * TAU; pts.push([+(r.x + Math.cos(a) * r.r).toFixed(2), +(r.z + Math.sin(a) * r.r).toFixed(2)]); } out.walls.push({ points: pts, closed: true, kind: 'roomWall' }); });
    cors.forEach((c) => { const L = Math.hypot(c.bx - c.ax, c.bz - c.az), nx = (c.bz - c.az) / L * 2.8, nz = -(c.bx - c.ax) / L * 2.8; for (const s of [-1, 1]) out.walls.push({ points: [[c.ax + nx * s, c.az + nz * s], [c.bx + nx * s, c.bz + nz * s]], closed: false, kind: 'corridorWall' }); });
  } else {
    const lim = half - 8;
    out.walkable = { type: 'rect', minX: -lim, maxX: lim, minZ: -lim, maxZ: lim };
    out.bounds = { minX: -lim, maxX: lim, minZ: -lim, maxZ: lim };
  }
  return out;
}
function applyWorldQuality(group, q, qctl) {
  const low = q === 'low';
  QUALITY.low = low;
  group.traverse((o) => {
    if (o.userData.q === 'med') o.visible = !low;
    if (o.isMesh || o.isInstancedMesh) { if (o.userData.cs0 === undefined) o.userData.cs0 = o.castShadow; o.castShadow = low ? false : o.userData.cs0; }
  });
  for (const L of qctl.lods) L.r2 = (low ? L.baseR * 0.7 : L.baseR) ** 2;
  qctl.refresh();
  return true;
}
let _occLast = 0;
function occUpdate(cam, hero) {
  const now = performance.now(), dt = Math.min(0.1, Math.max(0.001, (now - (_occLast || now - 16)) / 1000)); _occLast = now;
  if (!cam || !hero) return 0;
  const hx = hero.x, hy = hero.y + 1.2, hz = hero.z, dx = hx - cam.x, dy = hy - cam.y, dz = hz - cam.z, L = Math.hypot(dx, dy, dz);
  if (L < 0.01) return 0;
  const ux = dx / L, uy = dy / L, uz = dz / L, segL = Math.max(0, L - 0.5), k = Math.min(1, dt * 7);
  let changed = false, faded = 0;
  for (const o of OCC.list) {
    let target = 1;
    const ox = o.x - cam.x, oz = o.z - cam.z;
    if (Math.abs(ox) < L + o.r && Math.abs(oz) < L + o.r) {
      const oy = o.y - cam.y, t = Math.max(0, Math.min(segL, ox * ux + oy * uy + oz * uz));
      const ex = ox - ux * t, ey = oy - uy * t, ez = oz - uz * t;
      if (ex * ex + ey * ey + ez * ez < o.r * o.r) target = 0.25;
    }
    const a = OCC.alpha[o.id];
    if (a !== target) {
      let na = a + (target - a) * k; if (Math.abs(na - target) < 0.02) na = target;
      OCC.alpha[o.id] = na; OCC.data[o.id * 4] = Math.round(na * 255); changed = true;
    }
    if (OCC.alpha[o.id] < 0.99) faded++;
  }
  if (changed) OCC.tex.needsUpdate = true;
  return faded;
}

// =====================================================================
// Bake every static plain mesh into one mesh per material (keeps draw calls low on phones).
// =====================================================================
const bakeMats = new Map();
function bakeMat(m) {
  if (m.transparent || m.userData.patched || m.alphaTest || m.normalMap || m.isShaderMaterial || m.isMeshBasicMaterial || m.isMeshPhongMaterial) return null;
  if (!(m.isMeshToonMaterial || m.isMeshStandardMaterial || m.isMeshLambertMaterial)) return null;
  if (m.emissive && m.emissiveIntensity > 0 && m.emissive.r + m.emissive.g + m.emissive.b > 0.001) return null; // lamps & glows keep their own (night-brightened) materials
  const key = (m.map ? m.map.uuid : '-') + '|' + m.side;
  if (!bakeMats.has(key)) bakeMats.set(key, finishMat(new THREE.MeshToonMaterial({ map: m.map || null, vertexColors: true, gradientMap: vegRamp, side: m.side }), 'bake'));
  return bakeMats.get(key);
}
function mergeStatic(group) {
  group.updateMatrixWorld(true);
  // register camera occluders tagged with userData.occR (+ optional occH = centre height above the object origin)
  group.traverse((o) => {
    if (!o.userData.occR || o.userData.occId) return;
    const c = new THREE.Vector3(0, o.userData.occH || 0, 0).applyMatrix4(o.matrixWorld);
    o.userData.occId = occAdd(c.x, c.y, c.z, o.userData.occR);
    const tag = (m) => { if (m.isMesh && !m.isInstancedMesh && (m.userData.dyn || m.material?.transparent)) m.geometry.setAttribute('aOcc', new THREE.BufferAttribute(new Float32Array(m.geometry.attributes.position.count).fill(o.userData.occId), 1)); };
    if (o.userData.dyn) o.traverse(tag); else tag(o);
  });
  const occOf = (o) => { for (let p = o; p && p !== group; p = p.parent) if (p.userData.occId) return p.userData.occId; return 0; };
  const buckets = new Map(), kill = [];
  group.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.dyn || o.material.transparent) return;
    let p = o.parent, dyn = false; while (p && p !== group) { if (p.userData.dyn) dyn = true; p = p.parent; } if (dyn) return;
    const hasC = !!o.geometry.attributes.color;
    if (hasC !== !!o.material.vertexColors) return; // keep odd combos as-is
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone());
    g.applyMatrix4(o.matrixWorld);
    g.userData.occ = occOf(o);
    let k = o.material;
    const bm = bakeMat(o.material);
    if (bm) { // bake the material colour into vertex colours so every prop sharing a texture (or none) is one draw call
      const n = g.attributes.position.count, src = g.attributes.color, col = new Float32Array(n * 3), mc = o.material.color;
      for (let i = 0; i < n; i++) { col[i * 3] = (src ? src.getX(i) : 1) * mc.r; col[i * 3 + 1] = (src ? src.getY(i) : 1) * mc.g; col[i * 3 + 2] = (src ? src.getZ(i) : 1) * mc.b; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3)); k = bm;
    }
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(g); kill.push(o);
  });
  kill.forEach((o) => { o.parent.remove(o); o.geometry.dispose(); });
  for (const [material, geos] of buckets) {
    let n = 0; geos.forEach((g) => { n += g.attributes.position.count; });
    const vc = !!material.vertexColors;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = vc ? new Float32Array(n * 3) : null; let off = 0;
    const anyOcc = geos.some((g) => g.userData.occ), occA = anyOcc ? new Float32Array(n) : null;
    geos.forEach((g) => {
      if (anyOcc && g.userData.occ) occA.fill(g.userData.occ, off, off + g.attributes.position.count);
      pos.set(g.attributes.position.array, off * 3);
      if (g.attributes.normal) nor.set(g.attributes.normal.array, off * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, off * 2);
      if (vc) col.set(g.attributes.color.array, off * 3);
      off += g.attributes.position.count; g.dispose();
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (vc) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (anyOcc) geo.setAttribute('aOcc', new THREE.BufferAttribute(occA, 1));
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, material); m.castShadow = m.receiveShadow = true; group.add(m);
  }
}

// =====================================================================
// Lv60 lands: per-zone prop sets + set-pieces (Stormbreak, Thornwild, Glasswind, Starfall, Voidscar)
// Props are merged vertex-coloured geometry (instanced for repeats, one baked mesh per set-piece) so each
// zone stays at a handful of extra draw calls. Big pieces register obstacles; spawn circles / portals / roads stay clear.
// =====================================================================
const OC60 = { palm: { h: 4.4, r: 1.7 }, giant: { h: 8, r: 4.6, min: 0.9 }, spire: { h: 2.2, r: 1.5, min: 1 }, menhir: { h: 1.6, r: 1.0, min: 1 }, pillar: { h: 1.9, r: 1.2, min: 1 } };
const _Y = new THREE.Vector3(0, 1, 0);
function Mseg(a, b) { // cylinder matrix from a to b (unit-height geometry along +Y)
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length();
  return { L, m: new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), new THREE.Quaternion().setFromUnitVectors(_Y, d.normalize()), new THREE.Vector3(1, 1, 1)) };
}
const segAdd = (b, a, c, r0, r1, col, sides = 6, pre) => { const s = Mseg(a, c); b.add(new THREE.CylinderGeometry(r1, r0, s.L, sides, 1, true), col, pre ? pre.clone().multiply(s.m) : s.m); };
// leaf / frond strip: length L along +X, width W; arches up then droops; V-fold along the midrib; jag = leaflet notches
function leafGeo(L, W, segL, arch, droop, fold, jag = 0) {
  const g = new THREE.PlaneGeometry(1, 1, segL, 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5, v = p.getY(i), si = Math.round(u * segL);
    const w = Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.1)), 0.7) * W * (jag && si % 2 ? 1 - jag : 1);
    p.setXYZ(i, u * L, arch * Math.sin(Math.PI * u * 0.7) - droop * u * u + Math.abs(v) * fold, -v * w);
  }
  g.computeVertexNormals(); return g;
}
const nz3 = (p, k, s) => n3(p.x * k, p.y * k, p.z * k, s);
Object.assign(SPECIES, {
  palm(pal, lo) { // leaning ringed trunk, drooping notched fronds
    const b = VB(), bark = C(pal.bark), dk = bark.clone().multiplyScalar(0.62), H = 5.6, lean = pal.lean ?? 1.5, n = lo ? 3 : 6;
    const at = (t) => [lean * t * t, H * t];
    for (let i = 0; i < n; i++) {
      const [x0, y0] = at(i / n), [x1, y1] = at((i + 1) / n), len = Math.hypot(x1 - x0, y1 - y0) + 0.08, r0 = 0.3 - 0.13 * i / n, r1 = 0.3 - 0.13 * (i + 1) / n;
      b.add(new THREE.CylinderGeometry(r1, r0, len, lo ? 5 : 7, lo ? 1 : 4, true), (p, nn, c) => c.copy(Math.sin(p.y * 8) > 0.35 ? dk : bark), M((x0 + x1) / 2, (y0 + y1) / 2, 0, 0, 0, -Math.atan2(x1 - x0, y1 - y0)));
    }
    const [tx, ty] = at(1), fd = C(pal.dark), fm = C(pal.mid), fl = C(pal.light);
    const fc = (p, nn, c) => { const k = clamp01(Math.hypot(p.x - tx, p.z) / 3); c.copy(fd).lerp(fm, smooth(0, 0.4, k)).lerp(fl, smooth(0.55, 1, k) * 0.75); };
    const nf = lo ? 5 : 8;
    for (let k = 0; k < nf; k++) b.add(leafGeo(2.9, 0.8, lo ? 3 : 8, 0.55, 1.9, 0.18, lo ? 0 : 0.4), fc, M(tx, ty, 0, 0, k / nf * TAU + (k % 2) * 0.3, (k % 3 - 1) * 0.15));
    if (!lo) for (let k = 0; k < 3; k++) { const a = k / 3 * TAU; b.add(new THREE.SphereGeometry(0.17, 6, 5), C(0x5a3a1e), M(tx + Math.cos(a) * 0.25, ty - 0.25, Math.sin(a) * 0.25)); }
    return b.build();
  },
  windswept(pal, lo) { // trunk bent by the sea wind, flattened canopy streaming to +X
    const b = VB(), bc = barkCol(pal.bark, 0.3);
    const tw = new THREE.CylinderGeometry(0.16, 0.36, 3.6, lo ? 5 : 7, lo ? 2 : 6, true), tp = tw.attributes.position;
    for (let i = 0; i < tp.count; i++) { const y = tp.getY(i) + 1.8; tp.setX(i, tp.getX(i) + 0.09 * y * y); }
    b.add(tw, bc, M(0, 1.8, 0), false);
    const fc = foliageCol(pal.dark, pal.mid, pal.light, 2.6, 4.8);
    const bl = lo ? [[1.6, 3.7, 0, 1.6], [0.4, 3.5, 0.2, 1.1]] : [[1.4, 3.8, 0, 1.4], [2.5, 3.5, 0.3, 1.1], [0.4, 3.6, -0.3, 1.0], [1.8, 4.3, -0.2, 1.0], [3.2, 3.2, 0, 0.8]];
    bl.forEach(([x, y, z, r], i) => b.add(blobGeo(r, lo ? 0 : 1, i * 2.3 + pal.seed, 0.2, 0.55), fc, M(x, y, z, 0, 0, 0, 1.25, 1, 1)));
    return b.build();
  },
  giant(pal, lo) { // jungle giant: twisted buttressed trunk, layered umbrella canopy, hanging vines
    const b = VB(), bc = barkCol(pal.bark, 0.35), H = 10;
    const tw = new THREE.CylinderGeometry(0.75, 1.25, H, lo ? 6 : 10, lo ? 2 : 6, true), tp = tw.attributes.position;
    for (let i = 0; i < tp.count; i++) { const y = tp.getY(i), a = y * 0.18, x = tp.getX(i), z = tp.getZ(i); tp.setX(i, x * Math.cos(a) - z * Math.sin(a) + Math.sin(y * 0.4) * 0.3); tp.setZ(i, x * Math.sin(a) + z * Math.cos(a)); }
    b.add(tw, bc, M(0, H / 2, 0), false);
    const nr = lo ? 4 : 6;
    for (let k = 0; k < nr; k++) { const a = k / nr * TAU + 0.4; b.add(new THREE.ConeGeometry(1.6, 3.4, 4, 1), bc, M(Math.cos(a) * 0.95, 1.5, Math.sin(a) * 0.95, 0, Math.PI / 2 - a, 0, 0.22, 1, 1)); }
    const fc = foliageCol(pal.dark, pal.mid, pal.light, 8.5, 13.5);
    const cn = lo ? [[0, 11, 0, 4.4]] : [[0, 11.2, 0, 4], [3.3, 10.2, 1.2, 2.8], [-3, 10.4, -1, 2.9], [0.8, 10, -3.3, 2.6], [-1.2, 10.1, 3.1, 2.6], [0.4, 12.6, 0.2, 2.6]];
    cn.forEach(([x, y, z, r], i) => { b.add(blobGeo(r, 1, i * 1.9 + pal.seed, 0.22, 0.5), fc, M(x, y, z)); if (i && !lo) segAdd(b, [0, 8.4, 0], [x * 0.8, y - 0.6, z * 0.8], 0.32, 0.12, bc, 5); });
    if (!lo) { const R = rng(pal.seed + 41), vine = C(pal.vine || 0x2e5a26);
      for (let k = 0; k < 12; k++) { const a = R() * TAU, r = 1.8 + R() * 2.6, len = 2.5 + R() * 4; segAdd(b, [Math.cos(a) * r, 10.2 - R() * 0.6, Math.sin(a) * r], [Math.cos(a) * r * 1.02, 10 - len, Math.sin(a) * r * 1.02], 0.06, 0.03, vine, 3);
        b.add(new THREE.TetrahedronGeometry(0.22, 0), C(pal.mid), M(Math.cos(a) * r, 10 - len, Math.sin(a) * r, R(), R(), R())); } }
    return b.build();
  },
  broadleaf(pal) { // giant-eared understorey plant (double sided leaves)
    const b = VB(), d = C(pal.dark), m = C(pal.mid), l = C(pal.light), R = rng(pal.seed + 3), n = 7;
    const col = (p, nn, c) => { c.copy(d).lerp(m, clamp01(p.y / 1.3)).lerp(l, smooth(0.5, 1, Math.abs(nn.y)) * 0.3 * clamp01(p.y)); };
    for (let k = 0; k < n; k++) {
      const a = k / n * TAU + R() * 0.5, L = 1.3 + R() * 0.9, tilt = 0.45 + R() * 0.5, sx = Math.cos(a) * 0.35, sz = Math.sin(a) * 0.35, sy = 0.55 + R() * 0.45;
      segAdd(b, [0, 0, 0], [sx, sy, sz], 0.06, 0.035, d, 4);
      b.add(leafGeo(L, 0.62 * L, 5, 0.25, 0.9, 0.14), col, M(sx, sy, sz, 0, -a, tilt));
    }
    return b.build();
  },
  spire(pal) { // jagged shard cluster (glass / obsidian / void crystal)
    const b = VB(), lo = C(pal.lo), hi = C(pal.hi), R = rng(pal.seed + 9), n = pal.n || 5, hs = pal.h || 1;
    for (let k = 0; k < n; k++) {
      const h = (k ? 1.2 + R() * 2.2 : 3.4 + R() * 1.2) * hs, r = (k ? 0.22 + R() * 0.22 : 0.5) * Math.sqrt(hs), a = R() * TAU, d = k ? 0.45 + R() * 0.4 : 0, tilt = k ? 0.3 + R() * 0.5 : 0.08;
      const g = new THREE.CylinderGeometry(0, r, h, pal.sides || 4, 1); g.translate(0, h / 2, 0);
      b.add(g, (p, nn, c) => { c.copy(lo).lerp(hi, clamp01(p.y / (4.2 * hs))); c.multiplyScalar(0.72 + 0.4 * Math.abs(nn.x * 0.8 + nn.z * 0.5)); }, M(Math.cos(a) * d, -0.25, -Math.sin(a) * d, 0, a, -tilt), false);
    }
    return b.build();
  },
  menhir(pal) { // weathered standing stone, lichen on top
    const b = VB(), base = C(pal.rock), top = C(pal.cap), dk = base.clone().multiplyScalar(0.7);
    const g = new THREE.BoxGeometry(1, 3.2, 0.7, 2, 5, 2), p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const y = v.y / 3.2 + 0.5, t = 1 - 0.38 * y * y, j = 0.09 * n3(v.x * 3, v.y * 2, v.z * 3, pal.seed); p.setXYZ(i, v.x * t + j, v.y + (y > 0.95 ? -0.35 * (0.5 + 0.5 * Math.sin(v.x * 5 + pal.seed)) : 0), v.z * t + j * 0.6); }
    b.add(g, (pp, n, c) => { c.copy(dk).lerp(base, n.y * 0.4 + 0.6 + 0.1 * Math.sin(pp.y * 3)); c.lerp(top, smooth(0.45, 0.8, n.y + 0.25 * nz3(pp, 2, pal.seed))); }, M(0, 1.35, 0), false);
    return b.build();
  },
  floatRock(pal) { // rock island with a hanging spike root
    const b = VB(), base = C(pal.rock), dk = base.clone().multiplyScalar(0.5);
    b.add(rockGeo(1.1, pal.seed, 0.5), (p, n, c) => c.copy(dk).lerp(base, n.y * 0.5 + 0.5), null, true);
    const g = new THREE.ConeGeometry(0.95, 2.1, 6, 2), gp = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < gp.count; i++) { v.fromBufferAttribute(gp, i); gp.setX(i, v.x + 0.15 * n3(v.x * 2, v.y * 2, v.z * 2, pal.seed)); }
    b.add(g, (p, n, c) => c.copy(dk).multiplyScalar(0.75 + 0.35 * Math.abs(n.x)), M(0, -1.1, 0, Math.PI, 0, 0), false);
    return b.build();
  },
  floatVein(pal) { // glowing shards under a floating rock (shares the rock's instance matrices)
    const b = VB(), g = C(pal.glow), R = rng(pal.seed);
    for (let k = 0; k < 5; k++) { const a = k / 5 * TAU + R(), r = 0.45 + R() * 0.35, h = 0.5 + R() * 0.7; const cg = new THREE.ConeGeometry(0.12, h, 4); b.add(cg, g, M(Math.cos(a) * r, -0.35 - h / 2 - (1 - r) * 0.8, Math.sin(a) * r, Math.PI + (R() - 0.5) * 0.5, 0, (R() - 0.5) * 0.5), false); }
    b.add(new THREE.TorusGeometry(1.0, 0.05, 4, 18), g, M(0, -0.12, 0, Math.PI / 2, 0, 0));
    return b.build();
  },
  bones(pal) { // sun-bleached bone litter: long bones, a horned skull, a curled rib
    const b = VB(), bone = C(pal.bone || 0xe8dfc8), dk = C(0x8a7e68), R = rng(pal.seed);
    const col = (p, n, c) => { c.copy(bone).multiplyScalar(0.8 + 0.25 * (n.y * 0.5 + 0.5)); };
    for (let k = 0; k < 4; k++) {
      const a = R() * TAU, L = 0.7 + R() * 0.8, x = (R() - 0.5) * 1.6, z = (R() - 0.5) * 1.6;
      b.add(new THREE.CylinderGeometry(0.06, 0.06, L, 5), col, M(x, 0.07, z, 0, a, Math.PI / 2));
      for (const s of [-1, 1]) b.add(new THREE.SphereGeometry(0.1, 6, 4), col, M(x + Math.cos(a) * s * L / 2, 0.08, z - Math.sin(a) * s * L / 2));
    }
    b.add(new THREE.SphereGeometry(0.32, 8, 6), col, M(0.6, 0.22, -0.4, 0, 0.6, 0, 1, 0.75, 1.35));
    for (const s of [-1, 1]) { b.add(new THREE.SphereGeometry(0.08, 5, 4), dk, M(0.6 + s * 0.15, 0.3, -0.05, 0, 0.6, 0)); segAdd(b, [0.6 + s * 0.2, 0.35, -0.55], [0.6 + s * 0.65, 0.75, -0.85], 0.07, 0.02, col, 5); }
    b.add(new THREE.TorusGeometry(0.6, 0.05, 4, 10, 2.2), col, M(-0.6, 0.05, 0.5, -1.3, 0.8, 0));
    return b.build();
  },
  driftwood(pal) { // grey sea-worn log with snapped branch stubs
    const b = VB(), w = C(pal.wood || 0x9a8e80), dk = w.clone().multiplyScalar(0.7);
    const col = (p, n, c) => c.copy(dk).lerp(w, 0.5 + 0.5 * Math.sin(Math.atan2(n.z, n.y) * 5 + p.x * 3));
    b.add(new THREE.CylinderGeometry(0.2, 0.28, 3.2, 7, 3), col, M(0, 0.2, 0, 0, 0, Math.PI / 2));
    segAdd(b, [0.6, 0.3, 0], [1.0, 0.9, 0.3], 0.1, 0.04, col, 5); segAdd(b, [-0.8, 0.3, 0.05], [-1.1, 0.5, -0.6], 0.1, 0.05, col, 5);
    b.add(new THREE.CylinderGeometry(0.42, 0.3, 0.5, 7), col, M(-1.75, 0.3, 0, 0, 0, Math.PI / 2));
    return b.build();
  },
  mast(pal) { // a broken mast driven into the sand, yard arm and frayed rope
    const b = VB(), w = C(0x5a4030), dk = C(0x3a281c), rope = C(0xb8a478);
    b.add(new THREE.CylinderGeometry(0.17, 0.24, 5.2, 7, 2), (p, n, c) => c.copy(Math.sin(p.y * 2.2) > 0.8 ? dk : w), M(0, 2.4, 0));
    b.add(new THREE.ConeGeometry(0.19, 0.7, 7), dk, M(0.04, 5.3, 0, 0, 0, 0.25));
    segAdd(b, [-1.7, 3.6, 0], [1.4, 3.3, 0.1], 0.09, 0.07, w, 5);
    b.add(new THREE.TorusGeometry(0.26, 0.05, 4, 8), dk, M(0, 3.45, 0, Math.PI / 2, 0, 0));
    segAdd(b, [1.3, 3.3, 0.1], [1.0, 1.5, 0.35], 0.025, 0.02, rope, 3); segAdd(b, [-1.6, 3.55, 0], [-1.9, 0.0, 0.6], 0.025, 0.02, rope, 3);
    return b.build();
  },
  pillar(pal) { // ruined column: plinth, fluted drum, snapped top; moss / sand drift by palette
    const b = VB(), st = C(pal.stone), dk = st.clone().multiplyScalar(0.68), moss = pal.moss != null ? C(pal.moss) : null, h = pal.h || 3.4;
    const col = (p, n, c) => { c.copy(dk).lerp(st, 0.55 + 0.45 * Math.sin(Math.atan2(n.z, n.x) * 8) * 0.5 + 0.2 * n.y); if (moss) c.lerp(moss, smooth(0.35, 0.75, n.y * 0.6 + nz3(p, 1.6, pal.seed) * 0.5 + (p.y < 0.8 ? 0.35 : 0))); };
    b.add(new THREE.BoxGeometry(1.4, 0.5, 1.4), col, M(0, 0.15, 0), false);
    const g = new THREE.CylinderGeometry(0.46, 0.52, h, 10, 3), gp = g.attributes.position;
    for (let i = 0; i < gp.count; i++) if (gp.getY(i) > h / 2 - 0.01) { const a = Math.atan2(gp.getZ(i), gp.getX(i)); gp.setY(i, gp.getY(i) - 0.45 * (1 + Math.sin(a * 3 + pal.seed))); }
    b.add(g, col, M(0, 0.4 + h / 2, 0), false);
    if (moss) for (let k = 0; k < 4; k++) { const a = k * 1.7 + pal.seed; segAdd(b, [Math.cos(a) * 0.5, h * (0.55 + 0.1 * k), Math.sin(a) * 0.5], [Math.cos(a + 0.5) * 0.53, 0.3, Math.sin(a + 0.5) * 0.53], 0.05, 0.04, moss, 3); }
    return b.build();
  },
  dune(pal) { // long low wind-shaped sand ridge
    const b = VB(), lo = C(pal.lo), hi = C(pal.hi);
    b.add(blobGeo(1, 2, pal.seed, 0.08, 1), (p, n, c) => { c.copy(lo).lerp(hi, clamp01(n.y * 0.8 + 0.2 * Math.sin(p.x * 7 + p.z * 2.5))); }, M(0, 0, 0, 0, 0, 0, 1.9, 0.24, 1));
    return b.build();
  },
});

// ---------- set-piece builder: geometry in local space, one baked mesh per material ----------
function setPiece(c, x, z, rot, fn, o = {}) {
  SETS60.push({ type: o.type || fn.name || 'piece', x: +x.toFixed(1), z: +z.toFixed(1) });
  const y = (o.y ?? c.heightAt(x, z)), b = VB(), e = VB(), d = VB(), cnt = { b: 0, e: 0, d: 0 }, k = o.s || 1, cs = Math.cos(rot) * k, sn = Math.sin(rot) * k;
  const W = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
  const tf = { m: new THREE.Matrix4() };
  const mm = (args) => tf.m.clone().multiply(M(...args));
  const S = {
    R: c.R, tf,
    add: (geo, col, ...a) => { cnt.b++; b.add(geo, col, mm(a)); },
    flat: (geo, col, ...a) => { cnt.b++; b.add(geo, col, mm(a), false); },
    glow: (geo, col, ...a) => { cnt.e++; e.add(geo, col, mm(a)); },
    cloth: (geo, col, ...a) => { cnt.d++; d.add(geo, col, mm(a)); },
    seg: (a, bb, r0, r1, col, sides = 6) => { cnt.b++; segAdd(b, a, bb, r0, r1, col, sides, tf.m); },
    gy: (lx, lz) => { const [wx, wz] = W(lx, lz); return (c.heightAt(wx, wz) - y) / k; },
    ob: (lx, lz, r) => { const [wx, wz] = W(lx, lz); c.obstacles.push({ x: wx, z: wz, r: r * k, kind: 'structure' }); },
    box: (lx, lz, w, dd, r = 0) => { const [wx, wz] = W(lx, lz); navBox(c.obstacles, wx, wz, w * k, dd * k, rot + r, 'structure'); },
    pt: (lx, ly, lz, col) => { const [wx, wz] = W(lx, lz); c.glows.push([wx, y + ly * k, wz, col]); },
    W,
  };
  fn(S);
  const put = (vb, n, material, occ) => { if (!n) return; const m = new THREE.Mesh(vb.build(), material); m.position.set(x, y, z); m.rotation.y = rot; m.scale.setScalar(k); m.castShadow = m.receiveShadow = true; if (occ && o.occR) { m.userData.occR = o.occR * k; m.userData.occH = (o.occH || 0); } c.group.add(m); };
  put(b, cnt.b, vcMat('set60'), true);
  put(e, cnt.e, vcMat('set60glow' + c.key, { emissive: o.glow ?? 0xffffff, ei: o.ei ?? 0.8 }), false);
  put(d, cnt.d, vcMat('set60cloth', { side: THREE.DoubleSide }), false);
}
// stone colour with moss / sand / lichen on upward faces
const weathered = (base, top, k = 1, seed = 1) => { const s = C(base), t = top != null ? C(top) : null, dk = s.clone().multiplyScalar(0.7); return (p, n, c) => { c.copy(dk).lerp(s, 0.6 + 0.4 * n.y * 0.5 + 0.15 * nz3(p, 1.3, seed)); if (t) c.lerp(t, k * smooth(0.45, 0.8, n.y + 0.3 * nz3(p, 0.9, seed + 3))); }; };
// jagged stone block (shared vertices jittered by position so faces stay closed)
function chunkGeo(w, h, d, seed, amp = 0.12) {
  const g = new THREE.BoxGeometry(w, h, d, 2, 2, 2), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); p.setXYZ(i, v.x + amp * n3(v.x * 2, v.y * 2, v.z * 2, seed), v.y + amp * 0.6 * n3(v.y * 2, v.z * 2, v.x * 2, seed + 1), v.z + amp * n3(v.z * 2, v.x * 2, v.y * 2, seed + 2)); }
  return g;
}

// ---------- Stormbreak Coast ----------
function shipwreck(S) { // a merchant hull broken on the shore: planked port side, bare ribs at the stern, snapped mast and sail
  const R = S.R, wood = C(0x6a4a30), woodD = C(0x3e2a1c), woodL = C(0x8e6c48), barn = C(0xc8c4b4), weed = C(0x3a6a3a), sail = C(0xd4c8a8);
  const plank = (p, n, c) => { c.copy(woodD).lerp(wood, 0.5 + 0.5 * n.y).lerp(woodL, 0.3 * (0.5 + 0.5 * Math.sin(p.z * 3 + p.x))); if (p.y < 0.5) c.lerp(weed, smooth(0.5, -0.2, p.y) * 0.7); };
  S.tf.m = M(0, -0.35, 0, 0, 0, 0.3); // listing to port, settled in the sand
  const HL = 17, RB = 3.3, rad = (zz) => RB - Math.pow(Math.abs(zz) / (HL / 2), 2.2) * 1.8;
  for (let i = 0; i < 10; i++) { // ribs (the stern ones stand bare)
    const zz = -HL / 2 + 0.8 + i * (HL - 1.6) / 9, r = rad(zz), arc = i > 6 ? 3.5 : 3.1;
    S.add(new THREE.TorusGeometry(r, 0.15, 5, 14, arc), woodD, 0, r, zz, 0, 0, -Math.PI / 2 - arc / 2);
  }
  for (let k = -5; k <= 5; k++) { // hull planks: the stern third is stove in
    const th = k * 0.29;
    for (let sgi = 0; sgi < 6; sgi++) {
      const zc = -HL / 2 + (sgi + 0.5) * HL / 6; if (sgi >= 4 && (Math.abs(k) + sgi) % 2 === 0) continue; if (sgi === 5 && Math.abs(k) > 2) continue; if (sgi === 4 && k > 2) continue;
      const r = rad(zc);
      S.flat(new THREE.BoxGeometry(0.9, 0.16, HL / 6 + 0.06), plank, Math.sin(th) * r, r - Math.cos(th) * r, zc, 0, 0, th);
    }
  }
  for (const s of [-1, 1]) S.add(new THREE.BoxGeometry(0.28, 0.3, HL * 0.62), woodL, s * Math.sin(1.5) * RB, RB - Math.cos(1.5) * RB + 0.35, -HL * 0.17, 0, 0, s * 0.2); // gunwales
  S.add(new THREE.BoxGeometry(0.45, 0.55, HL + 1.4), woodD, 0, 0.1, 0.3); // keel
  S.flat(new THREE.BoxGeometry(0.4, 4.2, 0.6), woodD, 0, 2.2, -HL / 2 - 0.4, 0.45, 0, 0); // stem post + bowsprit
  S.seg([0, 4.0, -HL / 2 - 1.2], [0, 5.0, -HL / 2 - 4.2], 0.16, 0.08, wood, 6);
  S.flat(new THREE.BoxGeometry(RB * 1.7, 0.2, 4.2), woodL, 0, RB * 0.95, -HL / 2 + 3.2); // fore deck stub
  S.flat(new THREE.BoxGeometry(0.2, 1.0, 4.2), woodD, RB * 0.85, RB * 0.95 + 0.5, -HL / 2 + 3.2);
  for (let k = 0; k < 26; k++) S.add(new THREE.SphereGeometry(0.1 + R() * 0.09, 5, 4), barn, -RB * 0.9 + R() * 0.8, 0.3 + R() * 1.2, (R() - 0.5) * HL * 0.8);
  S.tf.m = new THREE.Matrix4();
  // snapped mast, yard and a torn sail spread on the sand
  S.seg([-0.5, 0, -1.5], [-5.6, 6.6, -2.4], 0.3, 0.22, wood, 7);
  S.seg([-4.5, 5.2, -4.8], [-5.8, 5.5, 0.2], 0.12, 0.1, woodD, 5);
  const sg = new THREE.PlaneGeometry(4.4, 3.2, 7, 5), sp = sg.attributes.position;
  for (let i = 0; i < sp.count; i++) { const sx = sp.getX(i), sy = sp.getY(i); sp.setZ(i, Math.sin(sx * 1.4) * 0.35 + Math.sin(sy * 2.1) * 0.2); if (sy < -1 && Math.sin(sx * 6) > 0.1) sp.setY(i, sy + 0.7); }
  S.cloth(sg, sail, -5.9, 3.6, -2.4, 0, 1.45, 0.12);
  // spilled cargo + seaweed
  for (let k = 0; k < 6; k++) { const a = R() * TAU, d = 4 + R() * 3, x = 4 + Math.cos(a) * d * 0.5, z = Math.sin(a) * d; if (k % 2) S.add(new THREE.CylinderGeometry(0.45, 0.45, 1.1, 9), (p, n, c) => c.copy(Math.abs(Math.sin(p.y * 6)) > 0.85 ? woodD : woodL), x, S.gy(x, z) + 0.25, z, 0, R() * 3, 1.4); else S.flat(new THREE.BoxGeometry(1, 1, 1), plank, x, S.gy(x, z) + 0.35, z, 0.2, R() * 3, 0.1); }
  for (let k = 0; k < 8; k++) { const x = -RB + (R() - 0.5) * 3, z = (R() - 0.5) * HL; S.add(tuftGeo(rng(k + 7), 6, 0.7, 0.12, 0.9, 0x2a4a2a, 0x6a9a4a, 2), weed, x, S.gy(x, z), z); }
  for (const zz of [-6.5, -3.2, 0, 3.2, 6.5]) S.ob(0.4, zz, 3.0);
  S.ob(-3.8, -2.2, 1.0);
}
function lighthouse(S) {
  const R = S.R, stone = C(0x9a968e), red = C(0xa8483a), white = C(0xe6e0d2), dark = C(0x1a1c20), iron = C(0x3a3a3e);
  const H = 12;
  S.flat(chunkGeo(7.4, 1.4, 7.4, 3, 0.25), weathered(0x8a867e, 0x6a8a5a, 0.6), 0, 0.2, 0, 0, 0.4, 0);
  const g = new THREE.CylinderGeometry(1.9, 2.7, H, 14, 8, true), gp = g.attributes.position;
  for (let i = 0; i < gp.count; i++) if (gp.getY(i) > H / 2 - 0.01) { const a = Math.atan2(gp.getZ(i), gp.getX(i)); gp.setY(i, gp.getY(i) - (1.2 + Math.sin(a * 3) * 0.9 + Math.sin(a * 7) * 0.5)); }
  const band = (p, n, c) => { c.copy(Math.floor((p.y + 0.3) / 2.1) % 2 ? red : white).multiplyScalar(0.78 + 0.25 * (0.5 + 0.5 * Math.sin(Math.atan2(n.z, n.x) - 0.8)) - 0.12 * Math.max(0, nz3(p, 1.1, 5))); };
  S.add(g, band, 0, H / 2 + 0.6, 0);
  S.add(new THREE.CylinderGeometry(1.9, 2.7, H, 14, 1, true), (p, n, c) => c.copy(dark), 0, H / 2 + 0.4, 0, 0, 0, 0, -0.92, 0.97, 0.92); // inner wall (mirrored)
  S.flat(new THREE.BoxGeometry(1.0, 1.9, 0.4), dark, 0, 1.6, 2.62, -0.1, 0, 0);
  for (let k = 0; k < 4; k++) { const a = k * 1.9 + 0.5, h = 3.5 + k * 2, r = 2.75 - 0.8 * (h - 0.6) / 12; S.flat(new THREE.BoxGeometry(0.45, 0.75, 0.3), dark, Math.sin(a) * r, h, Math.cos(a) * r, -0.08, a, 0); }
  // gallery stub, bent lantern posts, and the ghost-lamp that still burns
  S.add(new THREE.TorusGeometry(2.25, 0.12, 5, 18, 3.6), iron, 0, H - 1.6, 0, Math.PI / 2, 0, 0.5);
  for (let k = 0; k < 3; k++) { const a = 0.5 + k * 0.9; S.seg([Math.cos(a) * 1.4, H - 1.9, Math.sin(a) * 1.4], [Math.cos(a) * 1.25 + 0.2 * k, H + 0.4 - k * 0.3, Math.sin(a) * 1.25], 0.06, 0.05, iron, 4); }
  S.glow(new THREE.IcosahedronGeometry(0.55, 1), C(0xd8fff0), 0.3, H - 1.4, 0.6);
  S.pt(0.3, H - 1.4, 0.6, 0x8affe0); S.pt(0.3, H - 1.4, 0.6, 0x8affe0);
  // the top section that fell, and rubble
  const fx = 6.5, fz = -2.5;
  S.add(new THREE.CylinderGeometry(1.75, 1.95, 3.6, 12, 2, true), band, fx, S.gy(fx, fz) + 1.2, fz, 0, 0.6, Math.PI / 2 - 0.15);
  for (let k = 0; k < 14; k++) { const a = R() * TAU, d = 3.8 + R() * 4, x = Math.cos(a) * d, z = Math.sin(a) * d; S.flat(chunkGeo(0.5 + R() * 0.7, 0.4 + R() * 0.5, 0.5 + R() * 0.6, k), weathered(0x9a968e, 0x6a8a5a, 0.5, k), x, S.gy(x, z) + 0.15, z, R(), R() * 3, R()); }
  S.ob(0, 0, 3.6); S.ob(fx - 1.2, fz - 0.8, 1.9); S.ob(fx + 1.0, fz + 0.7, 1.9);
}
function tidePool(S, c, x, z, r) {
  const R = S.R, rock = C(0x6a6e6a), wet = C(0x3a403e), weed = C(0x4a7a3a), star = [0xff7a3a, 0xc84a8a, 0xffb84a];
  const n = 10 + Math.round(r * 2);
  for (let k = 0; k < n; k++) { const a = k / n * TAU + R() * 0.3, d = r + 0.2 + R() * 0.6, lx = Math.cos(a) * d, lz = Math.sin(a) * d, s = 0.4 + R() * 0.6; S.flat(rockGeo(s, k + 3, 0.7), (p, nn, cc) => { cc.copy(wet).lerp(rock, smooth(0.0, 0.6, (p.y - S.gy(lx, lz)) / s + nn.y * 0.3)); }, lx, S.gy(lx, lz) - 0.1, lz, 0, R() * 3, 0); }
  for (let k = 0; k < 4; k++) { const a = R() * TAU, d = r * (0.3 + R() * 0.55), lx = Math.cos(a) * d, lz = Math.sin(a) * d; S.add(tuftGeo(rng(k + 31), 5, 0.5, 0.1, 0.7, 0x1e3a2a, 0x5a8a3a, 2), weed, lx, -0.15, lz); }
  for (let k = 0; k < 3; k++) { const a = R() * TAU, d = r + 0.6, lx = Math.cos(a) * d, lz = Math.sin(a) * d, sc = C(star[k % 3]); for (let j = 0; j < 5; j++) S.flat(new THREE.ConeGeometry(0.06, 0.32, 3), sc, lx + Math.cos(j * 1.256) * 0.14, S.gy(lx, lz) + 0.22, lz + Math.sin(j * 1.256) * 0.14, 0, -j * 1.256, Math.PI / 2 - 0.1); }
  const g = new THREE.CircleGeometry(r + 0.3, 20); g.rotateX(-Math.PI / 2);
  const w = new THREE.Mesh(g, waterMat('circle', 0x0e3a48, 0x4aa8a8)); w.position.set(x, -0.2, z); w.userData.dyn = true; c.group.add(w);
}
function zoneStormbreak(c) {
  const { scatter, inst, addTrees, low, R } = c;
  const places = setPieces(c, [[shipwreck, 11, 3, 0.62], [lighthouse, 8, 1, 0], [null, 5, low ? 4 : 7, 0]], (fn, x, z, rot) => {
    if (fn) return setPiece(c, x, z, rot, fn, fn === lighthouse ? { y: 0, occR: 4.5, occH: 6, glow: 0x6affd8, ei: 1.2 } : { y: 0, occR: 6, occH: 2 });
    const r = 2 + R() * 1.6; c.dents.push([x, z, r + 0.8, 0.5]);
    setPiece(c, x, z, rot, (S) => tidePool(S, c, x, z, r), { y: 0, type: 'tidepool' });
  });
  const palms = scatter(low ? 55 : 85, 0.85, 1.35, 0.45, c.spawnClear);
  { const pp = { bark: 0x8a6a48, dark: 0x2a5a24, mid: 0x4a8a2e, light: 0xa8c858, lean: 1.5 }; inst(SPECIES.palm(pp), vcMat('palm60', { side: THREE.DoubleSide, sway: 0.02, swayMin: 3.5 }), palms, { occ: OC60.palm, sy: true, tint: 0.12, lo: SPECIES.palm(pp, true) }); }
  addTrees(palms, 1.8);
  const wind = scatter(low ? 22 : 34, 0.85, 1.4, 0.5, c.spawnClear);
  { const wp = { bark: 0x5a4636, dark: 0x2e4a2a, mid: 0x5a7a3a, light: 0x9aa860, seed: 4 }; inst(SPECIES.windswept(wp), vcMat('wind60', { sway: 0.012, swayMin: 2.4 }), wind.map(([x, z, s]) => [x, z, s, -0.35 + (R() - 0.5) * 0.5]), { occ: OC.round, tint: 0.14, lo: SPECIES.windswept(wp, true) }); addTrees(wind, 2.2); }
  inst(SPECIES.mast({}), vcMat('mast60'), scatter(low ? 7 : 12, 0.8, 1.15, 0.45, c.spawnClear, 2), { tilt: 0.4, occ: OC.dead });
  inst(SPECIES.driftwood({}), vcMat('drift60'), scatter(low ? 25 : 45, 0.7, 1.3, 0.6, null), { y: 0 });
  inst(SPECIES.rock({ rock: 0x7a7c78, cap: 0x5a7a4a, seed: 61 }), vcMat('rockCoast'), scatter(55, 0.6, 2.2, 0.9, null), { occ: OC.rock, y: 0.1 });
  inst(SPECIES.rockCluster({ rock: 0x6e706c, cap: 0xd8d4c8, seed: 62 }), vcMat('rockCoastC'), scatter(28, 0.8, 1.7, 0.85, null), { occ: OC.cluster, y: 0 });
  { const bp = { dark: 0x3a5a2a, mid: 0x6a8a3a, light: 0xb8c070, seed: 8, berries: [0xfff0e0, 0xffd0a0] }; inst(SPECIES.bush(bp), vcMat('bushCoast', { sway: 0.02, swayMin: 0.3 }), scatter(50, 0.6, 1.2, 0, null), { y: 0, lo: SPECIES.bush(bp, true) }); }
  c.tagMed(() => inst(tuftGeo(rng(19), 9, 1.1, 0.07, 0.75, 0x7a7a3a, 0xe0d8a0, 2), vcMat('marram', { side: THREE.DoubleSide, sway: 0.1, swayMin: 0.1 }), scatter(low ? 250 : 700, 0.8, 1.5, 0, (x, z) => c.noise(x / 18 + 4, z / 18) > 0.45), { shadow: false, lo: null, lodR: 40 }));
  return places;
}

// ---------- Thornwild Jungle ----------
function jungleTemple(S) {
  const R = S.R, stone = weathered(0x8a9284, 0x3e7a34, 0.9, 7), glyph = C(0x9affc8), vine = C(0x2e5a26), root = C(0x4a3a2a);
  const tiers = [[13, 0.6], [9.6, 2.2], [6.4, 3.8]];
  tiers.forEach(([w, y], i) => { S.flat(chunkGeo(w, 1.7, w, i + 2, 0.18), stone, 0, y, 0); for (const s of [-1, 1]) for (let k = -1; k <= 1; k++) if (k || i) S.glow(new THREE.BoxGeometry(0.7, 0.7, 0.06), glyph, k * w * 0.28, y + 0.05, s * (w / 2 + 0.06), 0, 0, Math.PI / 4); });
  for (let k = 0; k < 7; k++) S.flat(chunkGeo(3.2, 0.5, 0.9, 20 + k, 0.06), stone, 0, 0.1 + k * 0.6, 7.6 - k * 0.55 - 0.9); // stair up the north face
  // shrine on top: four pillars (one snapped), lintels, a jade altar
  const ph = [3.4, 3.4, 1.8, 3.4];
  [[-2.2, -2.2], [2.2, -2.2], [2.2, 2.2], [-2.2, 2.2]].forEach(([x, z], i) => S.flat(chunkGeo(0.9, ph[i], 0.9, 40 + i, 0.07), stone, x, 4.7 + ph[i] / 2, z));
  S.flat(chunkGeo(5.4, 0.6, 1.2, 50, 0.08), stone, 0, 8.4, -2.2); S.flat(chunkGeo(1.2, 0.6, 5.4, 51, 0.08), stone, -2.2, 8.4, 0);
  S.flat(chunkGeo(1.6, 1.1, 1.0, 52, 0.05), stone, 0, 5.2, 0);
  S.glow(new THREE.OctahedronGeometry(0.42, 0), glyph, 0, 6.3, 0, 0, 0.5, 0, 1, 1.6, 1); S.pt(0, 6.3, 0, 0x7affb0); S.pt(0, 6.3, 0, 0x7affb0);
  // roots grip the steps, vines hang from every ledge, moss mounds on the corners
  for (let k = 0; k < 5; k++) { const a = k * 1.3 + 0.4, r0 = 3.5, r1 = 7.2; S.seg([Math.cos(a) * r0, 4.6, Math.sin(a) * r0], [Math.cos(a) * 5.2, 2.8, Math.sin(a) * 5.2], 0.35, 0.28, root, 6); S.seg([Math.cos(a) * 5.2, 2.8, Math.sin(a) * 5.2], [Math.cos(a + 0.15) * r1, -0.2, Math.sin(a + 0.15) * r1], 0.28, 0.18, root, 6); }
  for (let k = 0; k < 26; k++) { const t = tiers[k % 3], a = R() * TAU, hw = t[0] / 2, x = Math.max(-hw, Math.min(hw, Math.cos(a) * hw * 1.4)), z = Math.max(-hw, Math.min(hw, Math.sin(a) * hw * 1.4)), L = 0.8 + R() * 1.4; S.seg([x, t[1] + 0.85, z], [x * 1.01, t[1] + 0.85 - L, z * 1.01], 0.05, 0.03, vine, 3); }
  for (let k = 0; k < 6; k++) { const t = tiers[k % 3], s = k < 3 ? 1 : -1; S.add(blobGeo(0.9, 1, k + 3, 0.25, 0.5), foliageCol(0x1e4a1e, 0x3a7a2a, 0x7ab040, 0, 2), s * t[0] * 0.42, t[1] + 0.9, -t[0] * 0.42 * (k % 2 ? 1 : -1)); }
  S.box(0, 0, 13.4, 13.4);
}
function colonnade(S) {
  const R = S.R, stone = weathered(0x8a9284, 0x3e7a34, 0.8, 11), vine = C(0x2e5a26);
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * 3.2, broken = i === 1 || i === 4, h = broken ? 1.6 + R() : 4.2;
    for (const z of [-2.2, 2.2]) { if (broken && z > 0) continue; S.flat(chunkGeo(1.0, h, 1.0, i * 7 + (z > 0 ? 1 : 0), 0.08), stone, x, h / 2 - 0.2, z); S.seg([x + 0.5, h - 0.4, z], [x + 0.52, 0.2, z + 0.1], 0.05, 0.04, vine, 3); S.ob(x, z, 0.85); }
    if (!broken && i < 5 && i !== 3) S.flat(chunkGeo(1.2, 0.55, 5.6, 60 + i, 0.06), stone, x, 4.2, 0);
  }
  for (let k = 0; k < 2; k++) { const x = -4 + k * 8, z = 4.6 + k; S.flat(new THREE.CylinderGeometry(0.5, 0.5, 3.6, 9), stone, x, S.gy(x, z) + 0.4, z, 0, 0.3 + k, Math.PI / 2); S.ob(x - 1, z, 0.9); S.ob(x + 1, z, 0.9); }
  for (let k = 0; k < 4; k++) { const x = (R() - 0.5) * 16, z = (R() - 0.5) * 7; S.add(blobGeo(0.7, 1, k + 13, 0.25, 0.55), foliageCol(0x1e4a1e, 0x3a7a2a, 0x7ab040, 0, 1.5), x, S.gy(x, z) + 0.2, z); }
}
function zoneThornwild(c) {
  const { scatter, inst, addTrees, low } = c;
  const places = setPieces(c, [[jungleTemple, 13, 2, 0], [colonnade, 10, 2, 0]], (fn, x, z, rot) => setPiece(c, x, z, rot, fn, fn === jungleTemple ? { occR: 6, occH: 3, glow: 0x4aff9a, ei: 0.9 } : { occR: 5, occH: 2 }));
  const giants = scatter(low ? 26 : 40, 0.85, 1.3, 1.5, c.spawnClear, 2);
  { const gp = { bark: 0x5a4a38, dark: 0x1a4a1e, mid: 0x2e7a2a, light: 0x7ab840, seed: 5, vine: 0x2a5a22 }; inst(SPECIES.giant(gp), vcMat('giant60', { sway: 0.006, swayMin: 8 }), giants, { occ: OC60.giant, sy: true, tint: 0.12, lo: SPECIES.giant(gp, true), lodR: 60 }); }
  addTrees(giants, 5);
  const round = scatter(low ? 60 : 95, 0.9, 1.6, 0.7, c.spawnClear);
  { const rp = { bark: 0x4a3a2a, dark: 0x1e4a1e, mid: 0x2e7a2e, light: 0x8ac840, seed: 9 }; inst(SPECIES.round(rp), vcMat('roundJungle', { sway: 0.012, swayMin: 2.5 }), round, { occ: OC.round, sy: true, tint: 0.18, lo: SPECIES.round(rp, true) }); addTrees(round, 2.6); }
  const pal = scatter(low ? 35 : 55, 0.8, 1.3, 0.45, c.spawnClear);
  { const pp = { bark: 0x5a4a32, dark: 0x1e4a1e, mid: 0x3a7a2a, light: 0x8ab848, lean: 0.8 }; inst(SPECIES.palm(pp), vcMat('palmJungle', { side: THREE.DoubleSide, sway: 0.02, swayMin: 3.5 }), pal, { occ: OC60.palm, sy: true, tint: 0.1, lo: SPECIES.palm(pp, true) }); }
  inst(SPECIES.broadleaf({ dark: 0x14401a, mid: 0x2e8a30, light: 0xa8e060, seed: 2 }), vcMat('broadleaf', { side: THREE.DoubleSide, sway: 0.05, swayMin: 0.3 }), scatter(low ? 150 : 320, 0.8, 1.9, 0, null), { y: 0, tint: 0.15, lo: null, lodR: 55 });
  inst(SPECIES.pillar({ stone: 0x8a9284, moss: 0x3e7a34, seed: 3, h: 3.2 }), vcMat('pillarJungle'), scatter(low ? 10 : 16, 0.8, 1.2, 0.7, c.spawnClear, 2), { occ: OC60.pillar, tilt: 0.25 });
  { const bp = { dark: 0x0e3a1a, mid: 0x1e6a2a, light: 0x5aa040, seed: 13, berries: [0xff4a6a, 0xffd04a] }; inst(SPECIES.bush(bp), vcMat('bushJungle', { sway: 0.02, swayMin: 0.3 }), scatter(low ? 90 : 140, 0.7, 1.5, 0, null), { y: 0, lo: SPECIES.bush(bp, true) }); }
  inst(SPECIES.rock({ rock: 0x5a625a, cap: 0x3a7a34, seed: 71 }), vcMat('rockJungle'), scatter(40, 0.5, 1.7, 0.8, null), { occ: OC.rock, y: 0.1 });
  const small = scatter(low ? 40 : 90, 0.5, 1.1, 0, null);
  inst(smallMushGeo(), vcMat('mushSmall', { emissive: 0x4ac8a8, ei: 0.6 }), small, { lo: null, lodR: 45 });
  small.forEach(([x, z], i) => { if (i % 3 === 0) c.glows.push([x, c.heightAt(x, z) + 0.4, z, 0x8aff8a]); });
  c.tagMed(() => inst(tuftGeo(rng(3), 7, 1.0, 0.26, 0.85, 0x1e4a24, 0x6aaa4a, 2), vcMat('fern', { side: THREE.DoubleSide, sway: 0.05, swayMin: 0.1 }), scatter(low ? 250 : 650, 0.8, 1.7, 0, null), { shadow: false, lo: null, lodR: 45 }));
  return places;
}

// ---------- Glasswind Wastes ----------
function beastBones(S) { // a colossal sand-beast skeleton: arching spine, standing ribs, horned skull
  const R = S.R, bone = C(0xe8dec4), dk = C(0x9a8e72), sand = C(0xe0c488);
  const col = (p, n, c) => { c.copy(dk).lerp(bone, 0.55 + 0.45 * (n.y * 0.5 + 0.5) - 0.15 * Math.max(0, nz3(p, 0.8, 3))); if (p.y < 0.4) c.lerp(sand, 0.5); };
  const spineY = (x) => 3.6 - Math.pow(x / 10.5, 2) * 4.2;
  for (let i = 0; i < 15; i++) { const x = -10 + i * 1.45, y = spineY(x); S.add(new THREE.SphereGeometry(0.5, 8, 6), col, x, y, 0, 0, 0, 0, 0.8, 1, 0.9); S.add(new THREE.ConeGeometry(0.16, 0.9, 5), col, x, y + 0.7, 0, 0, 0, -0.2); }
  for (let i = 0; i < 7; i++) {
    const x = -6.5 + i * 1.9, y = spineY(x), rr = Math.max(1.6, y * 0.86), arc = Math.PI / 2 + 0.05;
    for (const s of [-1, 1]) { S.add(new THREE.TorusGeometry(rr, 0.17, 5, 12, arc + 0.25), col, x, y - rr, 0, 0, s * Math.PI / 2, -0.25); S.ob(x, s * (rr + 0.1), 0.55); }
  }
  // skull
  const sx = 11.2, sy = 1.4;
  S.add(new THREE.SphereGeometry(1.4, 12, 9), col, sx, sy, 0, 0, 0, 0.15, 1.5, 0.8, 1.05);
  S.add(new THREE.ConeGeometry(0.75, 2.4, 8), col, sx + 2.1, sy - 0.3, 0, 0, 0, -Math.PI / 2 - 0.15, 1, 1, 0.8);
  for (const s of [-1, 1]) { S.add(new THREE.SphereGeometry(0.34, 8, 6), C(0x2a2016), sx + 0.9, sy + 0.35, s * 0.72); let p0 = [sx - 0.4, sy + 0.8, s * 0.6]; for (let k = 1; k <= 4; k++) { const p1 = [sx - 0.4 - k * 0.7, sy + 0.8 + k * 0.55 - k * k * 0.06, s * (0.6 + k * 0.45)]; S.seg(p0, p1, 0.3 - k * 0.055, 0.3 - (k + 1) * 0.055, col, 7); p0 = p1; } }
  S.add(new THREE.BoxGeometry(2.6, 0.35, 1.2), col, sx + 1.2, 0.2, 0.3, 0, 0.25, 0.12);
  S.ob(sx + 0.3, 0, 1.9); S.ob(sx + 2.2, 0, 1.0);
  for (let k = 0; k < 6; k++) { const x = (R() - 0.5) * 22, z = (R() - 0.5) * 6; S.add(blobGeo(1.3, 1, k + 5, 0.1, 0.3), sand, x, S.gy(x, z) - 0.1, z, 0, R() * 3, 0, 1.6, 1, 1); }
}
function glassSpires(S) { // great fused-glass shards that hum in the heat
  const R = S.R, lo = C(0x2a8a9a), hi = C(0xd8fff4), amber = C(0xffc070);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU + R() * 0.5, d = i ? 2.6 + R() * 2 : 0, h = i ? 4 + R() * 4.5 : 10.5, r = i ? 0.6 + R() * 0.4 : 1.25, tilt = i ? 0.15 + R() * 0.35 : 0.06;
    const g = new THREE.CylinderGeometry(0, r, h, 5, 1); g.translate(0, h / 2, 0);
    const x = Math.cos(a) * d, z = -Math.sin(a) * d;
    S.glow(g, (p, n, c) => { c.copy(lo).lerp(i % 2 ? amber : hi, clamp01((p.y + 0.5) / 9)); c.multiplyScalar(0.7 + 0.45 * Math.abs(n.x)); }, x, -0.4, z, 0, a, -tilt);
    S.ob(x + Math.cos(a) * Math.sin(tilt) * h * 0.25, z - Math.sin(a) * Math.sin(tilt) * h * 0.25, r + 0.3);
    if (i < 3) S.pt(x, h * 0.6, z, i % 2 ? 0xffd890 : 0x9afff0);
  }
  for (let k = 0; k < 16; k++) { const a = R() * TAU, d = 2 + R() * 6, x = Math.cos(a) * d, z = Math.sin(a) * d, h = 0.4 + R() * 0.8; const g = new THREE.CylinderGeometry(0, 0.18, h, 4); g.translate(0, h / 2, 0); S.glow(g, R() < 0.5 ? lo : amber, x, S.gy(x, z) - 0.1, z, R() - 0.5, R() * 3, R() - 0.5); }
  S.flat(chunkGeo(4.4, 0.6, 4.0, 9, 0.35), weathered(0xb89a6a, 0xe8d0a0, 0.8, 9), 0, -0.1, 0);
}
function sandRuin(S) { // sand-blasted gate and wall stubs, half drowned in drifts
  const R = S.R, st = weathered(0xd0aa78, 0xf0d8a8, 0.8, 17), sand = C(0xe4c88e), tile = C(0x3a8a9a);
  S.flat(chunkGeo(1.4, 5.2, 1.4, 1, 0.12), st, -2.4, 2.2, 0); S.flat(chunkGeo(1.4, 4.4, 1.4, 2, 0.12), st, 2.4, 1.8, 0);
  S.flat(chunkGeo(6.6, 1.0, 1.6, 3, 0.15), st, -0.3, 4.9, 0, 0, 0, -0.08);
  S.glow(new THREE.BoxGeometry(1.4, 0.5, 0.08), tile, -0.3, 4.9, 0.82);
  for (const [x, z, w, h, r] of [[-7.5, 1.5, 5, 2.4, 0.3], [6.8, -1.2, 4.2, 1.6, -0.2], [0, -6.5, 6, 1.2, 1.4]]) { S.flat(chunkGeo(w, h, 1.0, x | 0, 0.2), st, x, S.gy(x, z) + h / 2 - 0.3, z, 0, r, 0); S.box(x, z, w, 1.2, r); }
  for (let k = 0; k < 3; k++) { const x = -4 + k * 4 + R(), z = 4 + R() * 2; S.flat(new THREE.CylinderGeometry(0.55, 0.6, 2.4, 9), st, x, S.gy(x, z) + 0.3, z, 0, R() * 3, Math.PI / 2 - 0.2); S.ob(x, z, 1.0); }
  for (let k = 0; k < 7; k++) { const x = (R() - 0.5) * 16, z = (R() - 0.5) * 12; S.add(blobGeo(1.5, 1, k + 21, 0.1, 0.3), sand, x, S.gy(x, z) - 0.15, z, 0, R() * 3, 0, 1.7, 1, 1); }
  S.ob(-2.4, 0, 1.1); S.ob(2.4, 0, 1.1);
}
function zoneGlasswind(c) {
  const { scatter, inst, low, R } = c;
  const places = setPieces(c, [[beastBones, 18, 2, 0], [glassSpires, 8, low ? 4 : 6, 0], [sandRuin, 13, 3, 0]], (fn, x, z, rot) => setPiece(c, x, z, rot, fn, fn === glassSpires ? { s: 1.2, occR: 3.5, occH: 4, glow: 0x3ac8c8, ei: 0.45 } : fn === beastBones ? { s: 1.4, occR: 6, occH: 2 } : { s: 1.3, occR: 5, occH: 2, glow: 0x3ab8c8, ei: 0.6 }));
  inst(SPECIES.dune({ lo: 0xdcb47a, hi: 0xf8e4b8, seed: 3 }), vcMat('dune60'), scatter(low ? 26 : 44, 3.5, 7.5, 0, (x, z) => !(c.Z.spawns || []).some((s) => Math.hypot(x - s[4], z - s[5]) < s[6] + 4), 4, false), { y: -0.12, shadow: false });
  const mid = scatter(low ? 22 : 34, 0.8, 1.5, 0.7, c.spawnClear, 1);
  inst(SPECIES.spire({ lo: 0x2a8a9a, hi: 0xe8fff8, seed: 4 }), vcMat('glass60', { emissive: 0x2aa8b8, ei: 0.35 }), mid, { occ: OC60.spire });
  mid.forEach(([x, z, sc], i) => { if (i % 2 === 0) c.glows.push([x, c.heightAt(x, z) + 2 * sc, z, i % 4 ? 0x9afff0 : 0xffd890]); });
  inst(SPECIES.spire({ lo: 0xa86a2a, hi: 0xffe0a0, seed: 8, n: 4, h: 0.4 }), vcMat('glassAmber60', { emissive: 0xff9a3a, ei: 0.35 }), scatter(low ? 40 : 80, 0.7, 1.4, 0, null), { y: 0, lo: null, lodR: 50 });
  inst(SPECIES.bones({ seed: 5 }), vcMat('bones60'), scatter(low ? 25 : 45, 0.8, 1.5, 0, null), { y: 0 });
  inst(SPECIES.pillar({ stone: 0xd0aa78, seed: 7, h: 2.6 }), vcMat('pillarSand'), scatter(low ? 8 : 14, 0.8, 1.2, 0.7, c.spawnClear, 2), { occ: OC60.pillar, tilt: 0.3, y: -0.3 });
  inst(SPECIES.dead({ bark: 0xb8a68a, seed: 15 }), vcMat('deadBleach'), scatter(low ? 10 : 18, 0.6, 1.0, 0.35, c.spawnClear), { occ: OC.dead, lo: SPECIES.dead({ bark: 0xb8a68a, seed: 15 }, true) });
  inst(SPECIES.rock({ rock: 0xb8946a, cap: 0xe8d0a0, seed: 81 }), vcMat('rockDesert'), scatter(45, 0.5, 2.0, 0.85, null), { occ: OC.rock, y: 0.1 });
  inst(SPECIES.rockCluster({ rock: 0xa8845a, cap: 0xe8d0a0, seed: 82 }), vcMat('rockDesertC'), scatter(22, 0.8, 1.6, 0.85, null), { occ: OC.cluster, y: 0 });
  c.tagMed(() => inst(tuftGeo(rng(23), 7, 0.6, 0.06, 0.9, 0x8a7a3a, 0xe0d090, 2), vcMat('desertTuft', { side: THREE.DoubleSide, sway: 0.08, swayMin: 0.1 }), scatter(low ? 120 : 300, 0.7, 1.3, 0, null), { shadow: false, lo: null, lodR: 40 }));
  return places;
}

// ---------- Starfall Highlands ----------
function stoneCircle(S) {
  const R = S.R, st = weathered(0x7a7a8a, 0x6a8a7a, 0.7, 23), rune = C(0xb8d0ff);
  const n = 9, r = 7;
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (i === 6) { S.flat(chunkGeo(1.0, 3.4, 0.8, i, 0.12), st, x * 1.12, S.gy(x * 1.12, z * 1.12) + 0.4, z * 1.12, 0, -a, Math.PI / 2 - 0.1); S.ob(x * 1.12, z * 1.12, 1.3); continue; }
    const h = [0, 1, 3, 4].includes(i) ? 4.4 : 3.4 + (i % 3) * 0.4;
    S.flat(chunkGeo(1.3, h, 0.8, i, 0.12), st, x, S.gy(x, z) + h / 2 - 0.3, z, 0, -a + Math.PI / 2, (R() - 0.5) * 0.1);
    S.glow(new THREE.BoxGeometry(0.16, 0.9, 0.06), rune, x * 0.94, S.gy(x, z) + h * 0.55, z * 0.94, 0, -a + Math.PI / 2, 0);
    S.ob(x, z, 0.95);
  }
  for (const i of [0, 3]) { const a0 = i / n * TAU, a1 = (i + 1) / n * TAU, x = Math.cos((a0 + a1) / 2) * r * 0.99, z = Math.sin((a0 + a1) / 2) * r * 0.99; S.flat(chunkGeo(5.2, 0.7, 1.0, 30 + i, 0.08), st, x, S.gy(x, z) + 4.45, z, 0, -(a0 + a1) / 2 + Math.PI / 2, 0); }
  S.flat(chunkGeo(2.6, 0.7, 1.6, 40, 0.1), st, 0, 0.25, 0);
  S.glow(new THREE.TorusGeometry(1.1, 0.05, 4, 24), rune, 0, 0.62, 0, Math.PI / 2, 0, 0);
  S.glow(new THREE.OctahedronGeometry(0.35, 0), C(0xe8f0ff), 0, 2.0, 0, 0, 0.4, 0, 1, 1.7, 1); S.pt(0, 2.0, 0, 0xb8c8ff); S.pt(0, 0.8, 0, 0x8aa8ff);
  S.ob(0, 0, 1.6);
}
function starCrater(S, big, r, dd) { // scorched glassy bowl; small ones hold the fallen star, the great one is empty but for its footprints
  const R = S.R, rim = C(0x3a3448), glass = C(0x5a6a9a), soot = C(0x1e1a26), R0 = r * 0.9, rh = big ? 1.4 : 0.55;
  const dent = (d) => -dd * (1 - smooth(R0 * 0.35, R0, d));
  const prof = [];
  for (let i = 0; i <= 6; i++) { const d = r * (0.3 + 0.1 * i); prof.push([d, dent(d) + 0.14]); }
  prof.push([r, rh], [r * 1.12, rh * 0.75], [r * 1.35, 0.08], [r * 1.5, -0.3]);
  S.add(new THREE.LatheGeometry(prof.map(([u, v]) => new THREE.Vector2(u, v)), big ? 48 : 18), (p, n, c) => { const d = Math.hypot(p.x, p.z) / r; c.copy(soot).lerp(rim, smooth(0.75, 1.05, d)).lerp(glass, (1 - smooth(0.3, 0.8, d)) * 0.7); c.multiplyScalar(0.85 + 0.2 * nz3(p, big ? 0.3 : 1, 7)); }, 0, 0, 0);
  S.add(new THREE.CircleGeometry(r * 0.34, big ? 24 : 10), glass, 0, -dd + 0.12, 0, -Math.PI / 2, 0, 0);
  const nr = big ? 26 : 7;
  for (let k = 0; k < nr; k++) { const a = R() * TAU, d = r * (1.05 + R() * 0.4), x = Math.cos(a) * d, z = Math.sin(a) * d, s = (big ? 0.7 : 0.35) + R() * 0.5; S.flat(rockGeo(s, k + 50, 0.6), weathered(0x4a4458, null, 0, k), x, S.gy(x, z) + 0.2, z, 0, R() * 3, 0); }
  if (!big) {
    S.glow(SPECIES.crystal({ lo: 0x4a6aff, hi: 0xf4f8ff, seed: 20 + (R() * 9 | 0) }), (p, n, c) => c.set(0x9ab4ff).lerp(C(0xffffff), clamp01(p.y / 3.6)), 0, -dd + 0.05, 0, 0.3, R() * 3, 0.2, 1.9, 1.9, 1.9);
    S.pt(0, 1.2 - dd, 0, 0xc8d8ff); S.pt(0, 0.6 - dd, 0, 0x8aa8ff); S.ob(0, 0, 1.4);
  } else for (let k = 0; k < 14; k++) { const x = r * 0.1 + k * 1.6, z = (k % 2 ? 0.5 : -0.5) + Math.sin(k * 0.6) * 2; S.pt(x, S.gy(x, z) + 0.15, z, 0xd8e8ff); }
}
function zoneStarfall(c) {
  const { scatter, inst, addTrees, low, R, Z } = c;
  // the great crater (quest: "Where the Star Fell") - decorative rim only, its floor stays open for the champion
  const gc = [0, 10]; c.flats.push([gc[0], gc[1], 26]); c.dents.push([gc[0], gc[1], 15 * 0.9, 2.4]);
  setPiece(c, gc[0], gc[1], 0.3, (S) => starCrater(S, true, 15, 2.4), { y: 0, type: 'greatcrater', glow: 0x8aa8ff, ei: 1 });
  const places = setPieces(c, [[stoneCircle, 9, low ? 2 : 3, 0], [null, 6, low ? 6 : 10, 0]], (fn, x, z, rot) => {
    if (fn) return setPiece(c, x, z, rot, fn, { y: 0, occR: 5, occH: 2, glow: 0x8aa8ff, ei: 0.9 });
    const r = 3.2 + R() * 1.6; c.dents.push([x, z, r * 0.9, 0.7]);
    setPiece(c, x, z, rot, (S) => starCrater(S, false, r, 0.7), { y: 0, type: 'crater', glow: 0xb8c8ff, ei: 1.2 });
  }, [[gc[0], gc[1], 24]]);
  const pines = scatter(low ? 40 : 60, 0.8, 1.6, 0.7, c.spawnClear);
  { const pp = { bark: 0x3a3030, dark: 0x16243a, mid: 0x26405a, light: 0x4a6a8a }; inst(SPECIES.pine(pp), vcMat('pineStar', { sway: 0.01 }), pines, { occ: OC.pine, sy: true, tint: 0.1, lo: SPECIES.pine(pp, true) }); addTrees(pines, 2.2); }
  inst(SPECIES.menhir({ rock: 0x7a7a8a, cap: 0x6a8a7a, seed: 3 }), vcMat('menhir60'), scatter(low ? 20 : 32, 0.8, 1.3, 0.75, c.spawnClear, 1), { occ: OC60.menhir, tilt: 0.18 });
  const shards = scatter(low ? 20 : 36, 0.4, 0.9, 0, null);
  inst(SPECIES.crystal({ lo: 0x4a6aff, hi: 0xf4f8ff, seed: 9 }), vcMat('starShard60', { emissive: 0x6a8aff, ei: 0.8 }), shards, { tilt: 0.5 });
  shards.forEach(([x, z, sc], i) => { if (i % 2 === 0) c.glows.push([x, c.heightAt(x, z) + sc, z, 0xb8c8ff]); });
  inst(SPECIES.rock({ rock: 0x6a6a7a, cap: 0x5a7a6a, seed: 91 }), vcMat('rockHigh'), scatter(60, 0.5, 2.1, 0.85, null), { occ: OC.rock, y: 0.1 });
  inst(SPECIES.rockCluster({ rock: 0x62627a, cap: 0x5a7a6a, seed: 92 }), vcMat('rockHighC'), scatter(30, 0.8, 1.7, 0.85, null), { occ: OC.cluster, y: 0 });
  { const bp = { dark: 0x1e2a3a, mid: 0x3a4a6a, light: 0x6a7aa8, seed: 17, berries: [0xc8a0ff, 0xffffff] }; inst(SPECIES.bush(bp), vcMat('bushHigh', { sway: 0.02, swayMin: 0.3 }), scatter(45, 0.6, 1.2, 0, null), { y: 0, lo: SPECIES.bush(bp, true) }); }
  c.tagMed(() => inst(tuftGeo(rng(29), 9, 0.55, 0.12, 0.6, 0x3a2a4a, 0xa880d0, 2), vcMat('heather', { side: THREE.DoubleSide, sway: 0.06, swayMin: 0.1 }), scatter(low ? 200 : 520, 0.8, 1.5, 0, (x, z) => c.noise(x / 16 + 2, z / 16 - 3) > 0.4), { shadow: false, lo: null, lodR: 40 }));
  return places;
}

// ---------- Voidscar Rift ----------
function voidMonolith(S) { // a split obelisk with the void pouring out between the halves
  const R = S.R, ob = weathered(0x1e1824, 0x3a2a4a, 0.5, 31), core = C(0xe0a0ff);
  for (const s of [-1, 1]) { S.flat(chunkGeo(1.6, 8.5, 1.6, s + 3, 0.18), ob, s * 1.3, 3.6, 0, 0, s * 0.2, -s * 0.22); S.ob(s * 1.6, 0, 1.3); }
  S.glow(new THREE.OctahedronGeometry(0.9, 0), core, 0, 4.2, 0, 0, 0.3, 0, 0.7, 2.2, 0.7);
  S.glow(new THREE.TorusGeometry(2.4, 0.08, 4, 30), C(0xb06aff), 0, 0.25, 0, Math.PI / 2, 0, 0);
  for (let k = 0; k < 9; k++) { const a = k / 9 * TAU, x = Math.cos(a) * 4.2, z = Math.sin(a) * 4.2, h = 1.2 + R() * 2.4; const g = new THREE.CylinderGeometry(0, 0.4, h, 5); g.translate(0, h / 2, 0); S.flat(g, ob, x, S.gy(x, z) - 0.2, z, (R() - 0.5) * 0.5, R() * 3, (R() - 0.5) * 0.5); }
  S.pt(0, 4.2, 0, 0xd08aff); S.pt(0, 4.2, 0, 0xd08aff); S.pt(0, 1.5, 0, 0x9a4aff);
}
function voidRifts(c, n) { // glowing fissures following the ground: dark lips + violet light, one merged mesh each
  const { R, heightAt, half } = c, E = [], G2 = [], ec = [], gc = [], pts = [];
  const tri = (a, b, cc, ca, cb, ccol, arr, carr) => { arr.push(...a, ...b, ...cc); for (const k of [ca, cb, ccol]) carr.push(k.r, k.g, k.b); };
  const lip = C(0x0e0a12), hot = C(0xe8b0ff), mid = C(0x8a3aff);
  for (let k = 0; k < n; k++) {
    let x = (R() * 2 - 1) * (half - 30), z = (R() * 2 - 1) * (half - 30), a = R() * TAU; const line = [];
    for (let i = 0; i < 26; i++) { if (c.occupied(x, z, 1) || Math.max(Math.abs(x), Math.abs(z)) > half - 14) break; line.push([x, z]); a += (R() - 0.5) * 0.9; x += Math.cos(a) * 1.6; z += Math.sin(a) * 1.6; }
    if (line.length < 6) continue;
    pts.push(line);
    const L = line.length;
    for (let i = 0; i < L - 1; i++) {
      const [x0, z0] = line[i], [x1, z1] = line[i + 1], dx = x1 - x0, dz = z1 - z0, dl = Math.hypot(dx, dz) || 1, nx = -dz / dl, nz = dx / dl;
      const w = (t) => Math.sin(Math.PI * t / (L - 1)) * 1.7 + 0.2, w0 = w(i), w1 = w(i + 1);
      const P = (xx, zz, wd, s, up) => [xx + nx * wd * s, heightAt(xx + nx * wd * s, zz + nz * wd * s) + up, zz + nz * wd * s];
      // outer dark lip (wider) and inner glowing seam
      const o = [P(x0, z0, w0 * 1.8, -1, 0.07), P(x0, z0, w0 * 1.8, 1, 0.07), P(x1, z1, w1 * 1.8, 1, 0.07), P(x1, z1, w1 * 1.8, -1, 0.07)];
      tri(o[0], o[1], o[2], lip, lip, lip, E, ec); tri(o[0], o[2], o[3], lip, lip, lip, E, ec);
      const ii = [P(x0, z0, w0 * 0.55, -1, 0.11), P(x0, z0, 0, 1, 0.13), P(x0, z0, w0 * 0.55, 1, 0.11), P(x1, z1, w1 * 0.55, -1, 0.11), P(x1, z1, 0, 1, 0.13), P(x1, z1, w1 * 0.55, 1, 0.11)];
      const cl = [mid, hot, mid, mid, hot, mid];
      for (const [a0, b0, a1, b1] of [[0, 1, 3, 4], [1, 2, 4, 5]]) { tri(ii[a0], ii[b0], ii[b1], cl[a0], cl[b0], cl[b1], G2, gc); tri(ii[a0], ii[b1], ii[a1], cl[a0], cl[b1], cl[a1], G2, gc); }
      if (i % 3 === 1) c.glows.push([x0, heightAt(x0, z0) + 0.5, z0, 0xa85aff]);
    }
  }
  const mkMesh = (arr, carr, m) => { if (!arr.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(carr, 3)); g.computeVertexNormals(); const nn = g.attributes.normal; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0); const me = new THREE.Mesh(g, m); me.receiveShadow = true; c.group.add(me); };
  mkMesh(E, ec, vcMat('riftLip')); mkMesh(G2, gc, vcMat('riftGlow', { emissive: 0x7a2aff, ei: 0.9 }));
  return pts;
}
function zoneVoidscar(c) {
  const { scatter, inst, addTrees, low, R, heightAt, animated, group } = c;
  const places = setPieces(c, [[voidMonolith, 5, low ? 3 : 4, 0]], (fn, x, z, rot) => setPiece(c, x, z, rot, fn, { occR: 3, occH: 4, glow: 0xa04aff, ei: 1.0 }));
  const rifts = voidRifts(c, low ? 8 : 14);
  // floating rock islands: bob and turn slowly over the rifts and monoliths (two instanced draws, shared matrices)
  const fl = [];
  places.forEach(([x, z]) => { for (let k = 0; k < 3; k++) { const a = k * 2.1 + R(), d = 5 + R() * 3; fl.push([x + Math.cos(a) * d, z + Math.sin(a) * d, 1.0 + R() * 0.8]); } });
  rifts.forEach((line) => { for (let k = 0; k < 2; k++) { const [x, z] = line[Math.floor(R() * line.length)]; fl.push([x + (R() - 0.5) * 3, z + (R() - 0.5) * 3, 0.9 + R() * 0.9]); } });
  for (const [x, z, sc] of scatter(low ? 8 : 16, 1.0, 2.0, 0, null)) fl.push([x, z, sc]);
  const nF = Math.min(fl.length, low ? 22 : 44);
  if (nF) {
    const rockIM = new THREE.InstancedMesh(SPECIES.floatRock({ rock: 0x3a3040, seed: 7 }), vcMat('floatRock'), nF), veinIM = new THREE.InstancedMesh(SPECIES.floatVein({ glow: 0xd8a0ff, seed: 3 }), vcMat('floatVein', { emissive: 0x9a4aff, ei: 1.0 }), nF);
    [rockIM, veinIM].forEach((im) => { im.frustumCulled = false; im.userData.dyn = true; im.castShadow = true; group.add(im); });
    veinIM.castShadow = false;
    const st = fl.slice(0, nF).map(([x, z, sc], i) => ({ x, z, sc, y: heightAt(x, z) + 4.2 + sc * 1.8 + (i % 4) * 0.9, ph: R() * TAU, sp: 0.3 + R() * 0.4, rot: R() * TAU }));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
    const upd = (t) => { for (let i = 0; i < nF; i++) { const f = st[i]; e.set(Math.sin(t * 0.4 + f.ph) * 0.08, f.rot + t * f.sp * 0.25, Math.cos(t * 0.35 + f.ph) * 0.08); q.setFromEuler(e); v.set(f.x, f.y + Math.sin(t * f.sp + f.ph) * 0.45, f.z); s.setScalar(f.sc); m4.compose(v, q, s); rockIM.setMatrixAt(i, m4); veinIM.setMatrixAt(i, m4); } rockIM.instanceMatrix.needsUpdate = true; veinIM.instanceMatrix.needsUpdate = true; };
    upd(0); let acc = 0; animated.push({ update: (t, dt) => { acc += dt || 0.016; if (low && acc < 0.05) return; acc = 0; upd(t); } });
    st.forEach((f, i) => { if (i % 2 === 0) c.glows.push([f.x, f.y - 1.6 * f.sc, f.z, 0xb06aff]); });
  }
  const dead = scatter(low ? 40 : 60, 0.8, 1.4, 0.4, c.spawnClear);
  inst(SPECIES.dead({ bark: 0x1e1822, seed: 19 }), vcMat('deadVoid'), dead, { occ: OC.dead, lo: SPECIES.dead({ bark: 0x1e1822, seed: 19 }, true) });
  addTrees(dead, 1.4);
  inst(SPECIES.spire({ lo: 0x0e0a14, hi: 0x4a2a6a, seed: 6, n: 4, sides: 5 }), vcMat('obsidian60'), scatter(low ? 18 : 28, 0.7, 1.5, 0.8, c.spawnClear, 1), { occ: OC60.spire, y: 0 });
  const vc = scatter(low ? 16 : 26, 0.5, 1.1, 0.5, null);
  inst(SPECIES.crystal({ lo: 0x4a1a8a, hi: 0xf0c8ff, seed: 12 }), vcMat('voidCrystal60', { emissive: 0x8a2aff, ei: 0.8 }), vc, { occ: OC.crystal, tilt: 0.4 });
  vc.forEach(([x, z, sc]) => c.glows.push([x, heightAt(x, z) + sc, z, 0xb86aff]));
  inst(SPECIES.rock({ rock: 0x3a3440, cap: 0x5a5060, seed: 101 }), vcMat('rockVoid'), scatter(70, 0.5, 2.3, 0.9, null), { occ: OC.rock, y: 0.12 });
  inst(SPECIES.rockCluster({ rock: 0x342e3a, cap: null, seed: 102 }), vcMat('rockVoidC'), scatter(30, 0.8, 1.8, 0.9, null), { occ: OC.cluster, y: 0 });
  inst(blobGeo(1.1, 1, 9, 0.12, 0.3), texMat('g:ash', 0xb8b0b8), scatter(low ? 25 : 50, 0.8, 2.2, 0, null), { y: -0.08, shadow: false });
  return places;
}
// place set-pieces: list of [builder, radius, count, -], callback(fn, x, z, rot); avoids spawns, portals, roads, camps, champions
function setPieces(c, list, cb, extra = []) {
  const { Z, R, half } = c, placed = [...extra], out = [];
  const clearFor = (x, z, r) => !c.occupied(x, z, r * 1.6) && c.roadDist(x, z) > r + 6
    && !(Z.spawns || []).some((s) => Math.hypot(x - s[4], z - s[5]) < s[6] + r + 3)
    && !Z.portals.some((p) => Math.hypot(x - p.x, z - p.z) < r + 14) && !Z.npcs.some((n) => Math.hypot(x - n.x, z - n.z) < r + 16)
    && Math.hypot(x - Z.spawn[0], z - Z.spawn[1]) > r + 20
    && !(Z.elites || []).some((e) => Math.hypot(x - e[2], z - e[3]) < r + 12)
    && !(Z.champion && Math.hypot(x - Z.champion[2], z - Z.champion[3]) < r + 14)
    && !placed.some(([px, pz, pr]) => Math.hypot(x - px, z - pz) < r + pr + 8);
  for (const [fn, r, n] of list) for (let i = 0; i < n; i++) {
    for (let k = 0; k < 120; k++) {
      const x = (R() * 2 - 1) * (half - 22 - r), z = (R() * 2 - 1) * (half - 22 - r);
      if (!clearFor(x, z, r)) continue;
      placed.push([x, z, r]); out.push([x, z, r]);
      c.flats.push([x, z, r * 0.9]);
      cb(fn, x, z, R() * TAU);
      break;
    }
  }
  return out;
}
const ZONE60 = { stormbreak: zoneStormbreak, thornwild: zoneThornwild, glasswind: zoneGlasswind, starfall: zoneStarfall, voidscar: zoneVoidscar };
