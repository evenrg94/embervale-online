// Embervale Online — procedurally painted UI art (item icons, skill icons, class crests, menu glyphs, panel textures).
// Everything is drawn once on a 2D canvas, cached as a dataURL and reused. No external image files.
import * as D from './data.js';

const S = 96;                 // canvas pixels per icon (displayed at 32-64 css px, crisp at dpr 2)
const OUT = '#1c1008';        // ink outline colour
const cache = new Map();

// ---------- colour helpers ----------
const hx = (n) => (typeof n === 'number' ? '#' + n.toString(16).padStart(6, '0') : n);
const rgb = (c) => { c = hx(c).slice(1); return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)]; };
const mix = (a, b, t) => { const A = rgb(a), B = rgb(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const lt = (c, t) => mix(c, '#ffffff', t);
const dk = (c, t) => mix(c, '#000000', t);
const rgba = (c, a) => { const [r, g, b] = rgb(c); return `rgba(${r},${g},${b},${a})`; };

// ---------- canvas helpers (all drawing in a 64x64 unit space) ----------
function canvas(px = S) {
  const c = document.createElement('canvas'); c.width = c.height = px;
  const x = c.getContext('2d'); x.scale(px / 64, px / 64); x.lineJoin = 'round'; x.lineCap = 'round';
  return [c, x];
}
// stroke the current path with a thick ink line, then fill on top -> crisp cel outline
function ink(x, fill, lw = 3.6) { x.strokeStyle = OUT; x.lineWidth = lw; x.stroke(); x.fillStyle = fill; x.fill(); }
function shape(x, fn, fill, lw) { x.beginPath(); fn(x); ink(x, fill, lw); }
function lin(x, x0, y0, x1, y1, stops) { const g = x.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; }
function rad(x, cx, cy, r0, r1, stops, ox = 0, oy = 0) { const g = x.createRadialGradient(cx + ox, cy + oy, r0, cx, cy, r1); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; }
// glossy metal across an axis
const metal = (x, x0, y0, x1, y1, c) => lin(x, x0, y0, x1, y1, [[0, lt(c, 0.55)], [0.3, c], [0.48, lt(c, 0.7)], [0.62, dk(c, 0.18)], [1, dk(c, 0.5)]]);
const soft = (x, x0, y0, x1, y1, c) => lin(x, x0, y0, x1, y1, [[0, lt(c, 0.3)], [0.55, c], [1, dk(c, 0.35)]]);
function line(x, pts, col, w) { x.beginPath(); x.moveTo(...pts[0]); for (let i = 1; i < pts.length; i++) x.lineTo(...pts[i]); x.strokeStyle = col; x.lineWidth = w; x.stroke(); }
function hilite(x, pts, a = 0.75, w = 1.6) { line(x, pts, `rgba(255,255,255,${a})`, w); }
function circ(x, cx, cy, r) { x.moveTo(cx + r, cy); x.arc(cx, cy, r, 0, Math.PI * 2); }
function rr(x, X, Y, W, H, r) { x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r); x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath(); }
function gem(x, cx, cy, r, col) {
  x.beginPath(); circ(x, cx, cy, r); ink(x, rad(x, cx, cy, 0, r, [[0, lt(col, 0.75)], [0.45, col], [1, dk(col, 0.45)]], -r * 0.35, -r * 0.35), Math.max(2, r * 0.55));
  x.beginPath(); circ(x, cx - r * 0.35, cy - r * 0.35, r * 0.28); x.fillStyle = 'rgba(255,255,255,.9)'; x.fill();
}
function star(x, cx, cy, r, col = '#fff', a = 1) {
  x.save(); x.globalAlpha = a; x.beginPath();
  for (let i = 0; i < 8; i++) { const ang = i * Math.PI / 4, rr2 = i % 2 ? r * 0.28 : r; x.lineTo(cx + Math.cos(ang) * rr2, cy + Math.sin(ang) * rr2); }
  x.closePath(); x.fillStyle = col; x.fill(); x.restore();
}
function halo(x, cx, cy, r, col, a = 0.55) { x.beginPath(); circ(x, cx, cy, r); x.fillStyle = rad(x, cx, cy, 0, r, [[0, rgba(col, a)], [0.6, rgba(col, a * 0.35)], [1, rgba(col, 0)]]); x.fill(); }
function rot(x, deg, fn) { x.save(); x.translate(32, 32); x.rotate(deg * Math.PI / 180); x.translate(-32, -32); fn(); x.restore(); }
function seeded(n) { let s = n >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ---------- palettes ----------
const METAL = ['#8f806b', '#aab4be', '#dfe7ee', '#6f6f96', '#f0a24e', '#b4bcc4', '#7c808c', '#e2e2ea', '#f0dcb0']; // = models.js TIER_PAL metal (neutral: blue/green are rarity colours) // +Lv36 Stormforged / 43 Abyssal / 50 Starsteel / 57 Sunforged       // Rusted / Iron / Steel / Darksteel / Emberforged
const ACC_METAL = ['#c9804c', '#d4dae2', '#eab656', '#cdd6f4', '#ffd47a', '#8fd0f0', '#7ad8a8', '#c8b0ff', '#fff0a8'];   // copper / silver / gold / moonsilver / starfire
const ACC_GEM = { necklace: ['#c0502e', '#5a8ee0', '#e8962c', '#bfe8ff', '#ff5a3a', '#3ac0ff', '#2ad88a', '#a07aff', '#ffe04a'], earring: ['#e8e0cc', '#7ab4ff', '#d8283e', '#d8b8ff', '#ffd24a', '#5ae0ff', '#4affc0', '#d0a0ff', '#fff07a'], ring: ['#c06a3a', '#6ab0ff', '#38c070', '#3a6af0', '#ff4a2a', '#4ab0ff', '#3ae09a', '#b88aff', '#ffd84a'] };
const ORB = ['#9fd8ff', '#6ab4ff', '#4ae8e0', '#c46aff', '#ff7a3a', '#5ad0ff', '#3affb0', '#b08aff', '#fff07a'];
const CLS = Object.fromEntries(Object.entries(D.CLASSES).map(([k, C]) => [k, { c: hx(C.color), t: hx(C.trim) }]));

// ================= GEAR PAINTERS =================
function pAxe(x, o) {
  rot(x, 40, () => {
    const m = o.metal;
    shape(x, (x) => rr(x, 29.5, 8, 5, 54, 2), soft(x, 29, 0, 35, 0, '#6a4022'));
    for (let y = 44; y < 58; y += 3) line(x, [[29.8, y], [34.2, y + 1.5]], '#2a160a', 1);
    shape(x, (x) => { x.moveTo(34, 10); x.quadraticCurveTo(58, 4, 60, 24); x.quadraticCurveTo(58, 40, 34, 32); x.closePath(); }, metal(x, 34, 8, 60, 36, m));
    shape(x, (x) => { x.moveTo(30, 12); x.quadraticCurveTo(14, 10, 12, 22); x.quadraticCurveTo(16, 30, 30, 28); x.closePath(); }, metal(x, 12, 10, 30, 30, m), 3);
    hilite(x, [[40, 10], [55, 11], [58, 22]], 0.9, 1.6);
    shape(x, (x) => rr(x, 28, 8, 8, 26, 2), metal(x, 28, 0, 36, 0, o.t >= 2 ? '#e8b850' : dk(m, 0.2)), 2.4);
    if (o.t >= 1) gem(x, 32, 21, 2.6, o.accent);
    if (o.t >= 4) halo(x, 46, 20, 18, '#ff7a2a', 0.35);
  });
}
function pSword(x, o) {
  if (o.wtype === 'greataxe') return pAxe(x, o);
  if (o.wtype === 'sword_shield') { // small round buckler behind the blade
    x.beginPath(); circ(x, 22, 42, 14); ink(x, rad(x, 22, 42, 2, 14, [[0, lt(o.cc, 0.3)], [0.7, o.cc], [1, dk(o.cc, 0.5)]], -3, -3), 3.4);
    x.beginPath(); circ(x, 22, 42, 9.5); x.strokeStyle = '#e8b850'; x.lineWidth = 1.8; x.stroke(); x.beginPath(); circ(x, 22, 42, 3.4); ink(x, metal(x, 18, 38, 26, 46, '#e8b850'), 2);
  }
  if (o.wtype === 'greatsword') { x.save(); x.translate(32, 32); x.scale(1.12, 1.12); x.translate(-32, -32); o = { ...o, t: Math.max(o.t, 3) }; }
  rot(x, 45, () => {
    const m = o.metal, wide = o.t >= 3 ? 1.5 : o.t >= 1 ? 0.8 : 0;
    // blade
    shape(x, (x) => { x.moveTo(32, 2); x.lineTo(36.5 + wide, 10); x.lineTo(36.5 + wide, 43); x.lineTo(27.5 - wide, 43); x.lineTo(27.5 - wide, 10); x.closePath(); }, metal(x, 27 - wide, 0, 37 + wide, 0, m));
    line(x, [[32, 9], [32, 39]], dk(m, 0.35), 1.4);
    hilite(x, [[29 - wide * 0.6, 11], [29 - wide * 0.6, 40]], 0.8, 1.2);
    if (o.t >= 4) { line(x, [[37.2 + wide, 12], [37.2 + wide, 40]], 'rgba(255,170,60,.9)', 1.2); halo(x, 32, 22, 16, '#ff7a2a', 0.35); }
    // guard
    const gc = o.t >= 2 ? '#e8b850' : dk(m, 0.15);
    shape(x, (x) => { if (o.t >= 2) { x.moveTo(15, 41); x.quadraticCurveTo(20, 47, 32, 45); x.quadraticCurveTo(44, 47, 49, 41); x.lineTo(47, 48.5); x.quadraticCurveTo(40, 51, 32, 50); x.quadraticCurveTo(24, 51, 17, 48.5); x.closePath(); } else rr(x, 18, 43, 28, 5.5, 2); }, metal(x, 0, 42, 0, 50, gc));
    // grip + pommel
    shape(x, (x) => rr(x, 29.5, 49, 5, 10, 1.5), soft(x, 29, 0, 35, 0, '#6a3a1e'));
    for (let y = 51; y < 58; y += 2.5) line(x, [[29.8, y], [34.2, y + 1.2]], '#2a160a', 0.9);
    x.beginPath(); circ(x, 32, 61, 3.6); ink(x, metal(x, 28, 58, 36, 64, gc), 3);
    if (o.t >= 1) gem(x, 32, 46.8, 2.6, o.accent);
  });
  if (o.wtype === 'greatsword') x.restore();
}
function pMace(x, o) {
  rot(x, 40, () => {
    const m = o.metal;
    shape(x, (x) => rr(x, 29.5, 22, 5, 38, 2), soft(x, 29, 0, 35, 0, o.t >= 2 ? '#7a5030' : '#6a4a2c'));
    for (let y = 44; y < 58; y += 3) line(x, [[29.8, y], [34.2, y + 1.5]], '#2a160a', 1);
    x.beginPath(); circ(x, 32, 60.5, 3.2); ink(x, metal(x, 29, 57, 35, 64, '#e8b850'), 3);
    // flanges
    const n = o.t >= 2 ? 8 : 6;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), L = o.t >= 3 ? 16 : 14;
      shape(x, (x) => { x.moveTo(32 + ca * 6 - sa * 3, 15 + sa * 6 + ca * 3); x.lineTo(32 + ca * L, 15 + sa * L); x.lineTo(32 + ca * 6 + sa * 3, 15 + sa * 6 - ca * 3); x.closePath(); }, metal(x, 16, 0, 48, 0, m), 3);
    }
    x.beginPath(); circ(x, 32, 15, 8.5); ink(x, rad(x, 32, 15, 0, 9, [[0, lt(m, 0.7)], [0.5, m], [1, dk(m, 0.45)]], -3, -3));
    shape(x, (x) => rr(x, 27, 22.5, 10, 4, 1.5), metal(x, 0, 22, 0, 27, '#e8b850'), 2.6);
    if (o.t >= 1) gem(x, 32, 15, 3.2, o.t >= 4 ? '#ffd24a' : '#4aa8ff');
    if (o.t >= 4) halo(x, 32, 15, 18, '#ffe08a', 0.4);
  });
}
// ---- new weapon types: war hammer (cleric 2h), wand (mage 1h), crossbow (archer) ----
function pHammer(x, o) {
  rot(x, 40, () => {
    const m = o.metal;
    shape(x, (x) => rr(x, 30.5, 14, 3, 48, 1.5), soft(x, 30, 0, 34, 0, '#5a3a22')); for (const y of [30, 44, 56]) shape(x, (x) => rr(x, 29, y, 6, 3, 1), metal(x, 0, y, 0, y + 3, '#e8b850'), 1.6);
    shape(x, (x) => { x.moveTo(32, 62); x.lineTo(29.5, 58); x.lineTo(34.5, 58); x.closePath(); }, metal(x, 29, 58, 35, 62, '#e8b850'), 2);
    shape(x, (x) => rr(x, 15, 6, 34, 16, 3), metal(x, 15, 0, 49, 0, m), 3.2); // head
    shape(x, (x) => rr(x, 20, 9, 24, 10, 2), lin(x, 0, 9, 0, 19, [[0, lt(o.accent, 0.5)], [1, dk(o.accent, 0.3)]]), 2); // inset panel
    for (const xx of [15, 46]) shape(x, (x) => rr(x, xx, 5, 3.5, 18, 1), metal(x, xx, 0, xx + 3, 0, '#e8b850'), 2);
    shape(x, (x) => { x.moveTo(15, 11); x.lineTo(7, 14); x.lineTo(15, 17); x.closePath(); }, metal(x, 7, 0, 15, 0, '#e8b850'), 2); // back spike
    if (o.t >= 1) gem(x, 32, 14, 2.8, o.accent); if (o.t >= 4) halo(x, 32, 14, 18, o.accent, 0.35);
  });
}
function pWand(x, o) {
  rot(x, 40, () => {
    shape(x, (x) => { x.moveTo(30, 58); x.lineTo(34, 58); x.lineTo(35, 26); x.lineTo(29, 26); x.closePath(); }, soft(x, 29, 0, 35, 0, o.t >= 2 ? '#4a2a5a' : '#6a4a2c'));
    for (const y of [32, 44, 52]) shape(x, (x) => rr(x, 28, y, 8, 3, 1), metal(x, 0, y, 0, y + 3, '#e8b850'), 1.6);
    shape(x, (x) => { x.moveTo(24, 26); x.quadraticCurveTo(32, 30, 40, 26); x.lineTo(38, 20); x.quadraticCurveTo(32, 24, 26, 20); x.closePath(); }, metal(x, 24, 0, 40, 0, '#e8b850'), 2.4); // claw cradle
    halo(x, 32, 15, 16, o.accent, 0.55); shape(x, (x) => { x.moveTo(32, 4); x.lineTo(38, 14); x.lineTo(32, 24); x.lineTo(26, 14); x.closePath(); }, lin(x, 26, 4, 38, 24, [[0, '#ffffff'], [0.5, lt(o.accent, 0.3)], [1, dk(o.accent, 0.2)]]), 2.4); // focus crystal
    star(x, 30, 10, 2.6, '#fff');
  });
}
function pCrossbow(x, o) {
  rot(x, 0, () => {
    const m = o.metal;
    shape(x, (x) => { x.moveTo(30, 10); x.lineTo(34, 10); x.lineTo(35, 50); x.lineTo(38, 60); x.lineTo(26, 60); x.lineTo(29, 50); x.closePath(); }, soft(x, 26, 0, 38, 0, '#6a4a2c')); // stock
    shape(x, (x) => { x.moveTo(8, 20); x.quadraticCurveTo(32, 8, 56, 20); x.lineTo(56, 24); x.quadraticCurveTo(32, 13, 8, 24); x.closePath(); }, metal(x, 8, 0, 56, 0, m), 2.6); // prod
    line(x, [[9, 23], [32, 34], [55, 23]], '#f2ecd8', 1.2); line(x, [[32, 8], [32, 40]], '#2a1a0a', 2.2); // string + bolt
    shape(x, (x) => { x.moveTo(32, 3); x.lineTo(35, 9); x.lineTo(29, 9); x.closePath(); }, metal(x, 29, 0, 35, 0, '#dfe7ee'), 1.6);
    shape(x, (x) => rr(x, 27, 16, 10, 6, 1.5), metal(x, 0, 16, 0, 22, '#e8b850'), 2); x.beginPath(); circ(x, 32, 8.5, 3); x.strokeStyle = '#2a2a2a'; x.lineWidth = 1.6; x.stroke(); // stirrup
    if (o.t >= 1) gem(x, 32, 19, 2.4, o.accent);
  });
}
function pBow(x, o) {
  rot(x, 35, () => {
    const wood = o.t >= 3 ? '#4a2e22' : o.t >= 2 ? '#7a4a24' : '#8a5a2c', tipC = o.t >= 2 ? '#e8b850' : '#c8b48a';
    // string
    line(x, [[22, 6], [22, 58]], '#2a1a10', 2.2); line(x, [[22, 6], [22, 58]], '#f2ead2', 0.9);
    // limb: thick ink stroke, wood stroke, highlight
    const limb = () => { x.beginPath(); x.moveTo(22, 5); if (o.t >= 2) { x.bezierCurveTo(30, 6, 48, 16, 44, 32); x.bezierCurveTo(48, 48, 30, 58, 22, 59); } else x.quadraticCurveTo(58, 32, 22, 59); };
    limb(); x.strokeStyle = OUT; x.lineWidth = 8; x.stroke();
    limb(); x.strokeStyle = lin(x, 30, 0, 50, 0, [[0, lt(wood, 0.3)], [1, dk(wood, 0.3)]]); x.lineWidth = 4.6; x.stroke();
    limb(); x.strokeStyle = 'rgba(255,230,190,.45)'; x.lineWidth = 1.2; x.stroke();
    shape(x, (x) => rr(x, 38.5, 27, 7.5, 10, 2), soft(x, 38, 0, 46, 0, o.t >= 1 ? hx(D.CLASSES.archer.color) : '#5a3a1e'), 3);
    for (const [ty, s] of [[5, 1], [59, -1]]) { x.beginPath(); circ(x, 22, ty, 2.6); ink(x, metal(x, 19, ty - 3, 25, ty + 3, tipC), 2.6); }
    // nocked arrow
    line(x, [[8, 32], [50, 32]], OUT, 3.4); line(x, [[8, 32], [50, 32]], '#d8c090', 1.6);
    shape(x, (x) => { x.moveTo(56, 32); x.lineTo(48, 28); x.lineTo(50, 32); x.lineTo(48, 36); x.closePath(); }, metal(x, 48, 28, 56, 36, o.metal), 2.6);
    shape(x, (x) => { x.moveTo(6, 28); x.lineTo(14, 31); x.lineTo(14, 33); x.lineTo(6, 36); x.lineTo(9, 32); x.closePath(); }, o.t >= 2 ? '#e84a3a' : '#e8e0d0', 2.4);
    if (o.t >= 4) halo(x, 44, 32, 16, '#7affc0', 0.35);
  });
}
function pStaff(x, o) {
  rot(x, 40, () => {
    const wood = o.t >= 3 ? '#3a2a4a' : '#7a5030', orb = ORB[o.t];
    shape(x, (x) => { x.moveTo(30, 20); x.lineTo(34, 20); x.lineTo(33.4, 61); x.quadraticCurveTo(32, 63, 30.6, 61); x.closePath(); }, soft(x, 30, 0, 34, 0, wood), 3.2);
    line(x, [[31, 24], [31, 58]], 'rgba(255,230,200,.35)', 0.9);
    shape(x, (x) => rr(x, 28.5, 38, 7, 4, 1.5), metal(x, 0, 38, 0, 42, '#e8b850'), 2.4);
    halo(x, 32, 13, 20, orb, 0.55);
    // claws holding the orb
    const cl = o.t >= 2 ? '#e8b850' : dk(wood, 0.05);
    for (const s of [-1, 1]) shape(x, (x) => { x.moveTo(32 + s * 2, 22); x.quadraticCurveTo(32 + s * 13, 18, 32 + s * 9, 5); x.quadraticCurveTo(32 + s * 9, 14, 32 + s * 3, 18); x.closePath(); }, metal(x, 20, 0, 44, 0, cl), 2.8);
    x.beginPath(); circ(x, 32, 13, 7.5); ink(x, rad(x, 32, 13, 0, 8, [[0, '#ffffff'], [0.3, lt(orb, 0.4)], [0.75, orb], [1, dk(orb, 0.4)]], -2.5, -2.5), 3);
    star(x, 29.5, 10.5, 3.5, '#fff', 0.95);
    if (o.t >= 3) for (let i = 0; i < 3; i++) star(x, 18 + i * 13, 4 + (i % 2) * 18, 2.4, lt(orb, 0.5), 0.9);
  });
}
function pHelm(x, o) {
  const m = o.metal, base = o.set ? mix(m, o.c, 0.45) : m;
  if (o.t >= 1 || o.set) { // plume
    const pc = o.set ? lt(o.c, 0.1) : o.cc;
    shape(x, (x) => { x.moveTo(30, 12); x.bezierCurveTo(30, 2, 44, -1, 52, 8); x.bezierCurveTo(44, 6, 40, 10, 36, 14); x.closePath(); }, soft(x, 34, 2, 46, 14, pc), 3);
  }
  shape(x, (x) => { x.moveTo(13, 44); x.bezierCurveTo(11, 16, 22, 9, 32, 9); x.bezierCurveTo(42, 9, 53, 16, 51, 44); x.lineTo(49, 56); x.lineTo(38, 58); x.lineTo(37, 44); x.lineTo(27, 44); x.lineTo(26, 58); x.lineTo(15, 56); x.closePath(); }, metal(x, 12, 0, 52, 0, base));
  // visor slit + breaths
  shape(x, (x) => { x.moveTo(17, 31); x.lineTo(47, 31); x.lineTo(45, 35); x.lineTo(19, 35); x.closePath(); }, '#120a06', 2.2);
  line(x, [[32, 10], [32, 31]], dk(base, 0.3), 1.6); hilite(x, [[18, 40], [17, 24], [24, 14]], 0.7, 1.6);
  for (let i = 0; i < 3; i++) line(x, [[41, 39 + i * 4], [45, 39 + i * 4]], '#120a06', 1.4);
  const tr = '#e8b850';
  if (o.t >= 2 || o.set) { shape(x, (x) => { x.moveTo(13.5, 44); x.lineTo(26.5, 44); x.lineTo(26, 47); x.lineTo(14, 47); x.closePath(); x.moveTo(37.5, 44); x.lineTo(50.5, 44); x.lineTo(50, 47); x.lineTo(38, 47); x.closePath(); }, metal(x, 0, 44, 0, 47, tr), 2); gem(x, 32, 22, 2.8, o.accent); }
  for (const [rx, ry] of [[16, 48], [48, 48], [20, 20], [44, 20]]) { x.beginPath(); circ(x, rx, ry, 1.4); x.fillStyle = lt(base, 0.6); x.fill(); }
}
function pCoif(x, o) {
  const mail = o.set ? mix('#c8ccd4', o.c, 0.35) : o.metal;
  shape(x, (x) => { x.moveTo(10, 58); x.bezierCurveTo(8, 30, 14, 8, 32, 8); x.bezierCurveTo(50, 8, 56, 30, 54, 58); x.closePath(); }, soft(x, 10, 8, 54, 58, mail));
  // chain links
  x.save(); x.beginPath(); x.moveTo(10, 58); x.bezierCurveTo(8, 30, 14, 8, 32, 8); x.bezierCurveTo(50, 8, 56, 30, 54, 58); x.closePath(); x.clip();
  x.strokeStyle = rgba(dk(mail, 0.55), 0.6); x.lineWidth = 0.8;
  for (let yy = 10; yy < 60; yy += 3.2) for (let xx = 8 + ((yy / 3.2) % 2) * 1.8; xx < 58; xx += 3.6) { x.beginPath(); x.arc(xx, yy, 1.5, 0, Math.PI); x.stroke(); }
  x.restore();
  shape(x, (x) => x.ellipse(32, 36, 12, 14, 0, 0, Math.PI * 2), lin(x, 0, 22, 0, 50, [[0, '#0e0806'], [1, '#3a2418']]), 3);
  // cloth band
  const cloth = o.set ? o.c : '#f6f2e6', trim = o.set ? '#e8b850' : o.ct;
  shape(x, (x) => { x.moveTo(14, 20); x.quadraticCurveTo(32, 10, 50, 20); x.lineTo(51, 26); x.quadraticCurveTo(32, 17, 13, 26); x.closePath(); }, soft(x, 0, 14, 0, 26, cloth), 3);
  line(x, [[15, 24.5], [32, 16.5], [49, 24.5]], trim, 1.4);
  if (o.t >= 1 || o.set) gem(x, 32, 18.5, 2.8, o.t >= 3 ? '#ff4a8a' : '#4ab0ff');
  hilite(x, [[15, 50], [14, 36]], 0.5, 1.4);
}
function pHood(x, o) {
  const c = o.set ? o.c : dk(o.cc, o.t >= 3 ? 0.35 : 0.12);
  // cowl drape behind
  shape(x, (x) => { x.moveTo(6, 58); x.quadraticCurveTo(10, 44, 18, 42); x.lineTo(46, 42); x.quadraticCurveTo(54, 44, 58, 58); x.quadraticCurveTo(32, 62, 6, 58); x.closePath(); }, soft(x, 0, 42, 0, 60, dk(c, 0.2)));
  // hood dome with drooping peak
  shape(x, (x) => { x.moveTo(12, 48); x.bezierCurveTo(8, 24, 18, 10, 32, 8); x.quadraticCurveTo(44, 6, 52, 2); x.quadraticCurveTo(50, 10, 50, 16); x.bezierCurveTo(56, 26, 56, 40, 52, 48); x.quadraticCurveTo(32, 54, 12, 48); x.closePath(); }, rad(x, 30, 24, 2, 30, [[0, lt(c, 0.3)], [0.6, c], [1, dk(c, 0.4)]], -6, -6));
  // face opening in shadow
  shape(x, (x) => { x.moveTo(20, 46); x.bezierCurveTo(18, 30, 24, 22, 32, 22); x.bezierCurveTo(40, 22, 46, 30, 44, 46); x.quadraticCurveTo(32, 50, 20, 46); x.closePath(); }, lin(x, 0, 22, 0, 48, [[0, '#0b0705'], [1, '#3a2414']]), 3);
  for (const s of [-1, 1]) { x.beginPath(); x.ellipse(32 + s * 5, 36, 2.2, 1.2, 0, 0, Math.PI * 2); x.fillStyle = 'rgba(255,220,140,.5)'; x.fill(); }
  hilite(x, [[15, 40], [16, 26], [26, 13]], 0.45, 1.6);
  for (let i = 0; i < 3; i++) line(x, [[48, 26 + i * 7], [52, 27 + i * 7]], dk(c, 0.45), 1);
  const trim = o.set || o.t >= 2 ? '#e8b850' : '#b07a3a';
  line(x, [[19, 47], [32, 50], [45, 47]], OUT, 4); line(x, [[19.5, 47], [32, 50], [44.5, 47]], trim, 2);
  if (o.t >= 2 || o.set) gem(x, 32, 52, 3, o.accent);
}
function pHat(x, o) {
  const c = o.set ? o.c : (o.t >= 3 ? dk(o.cc, 0.35) : o.cc), trim = o.set ? '#e8b850' : o.ct;
  shape(x, (x) => { x.moveTo(17, 44); x.bezierCurveTo(22, 30, 26, 18, 34, 10); x.quadraticCurveTo(44, 2, 56, 8); x.quadraticCurveTo(46, 10, 42, 20); x.bezierCurveTo(42, 30, 46, 38, 47, 44); x.closePath(); }, soft(x, 17, 4, 50, 44, c));
  shape(x, (x) => x.ellipse(32, 47, 28, 8, 0, 0, Math.PI * 2), soft(x, 0, 40, 0, 55, dk(c, 0.1)));
  x.beginPath(); x.ellipse(32, 46, 16, 3.6, 0, 0, Math.PI * 2); x.fillStyle = rgba('#000000', 0.35); x.fill();
  shape(x, (x) => { x.moveTo(17.5, 43); x.quadraticCurveTo(32, 46, 46.5, 43); x.lineTo(45.5, 37.5); x.quadraticCurveTo(32, 41, 19.5, 37.5); x.closePath(); }, soft(x, 0, 37, 0, 45, trim), 2.6);
  hilite(x, [[24, 34], [28, 22], [35, 12]], 0.45, 1.6);
  if (o.t >= 1 || o.set) { gem(x, 32, 40.8, 2.8, o.t >= 3 ? '#ffd24a' : '#7ae0ff'); }
  if (o.t >= 2) { star(x, 38, 24, 3.4, '#fff2a8'); star(x, 30, 30, 2.2, '#fff2a8'); }
  x.beginPath(); circ(x, 56, 8, 2.6); ink(x, '#ffd24a', 2.2);
}
// ---- body armour ----
function pTop(x, o) {
  const k = o.cls;
  if (k === 'fighter') {
    const plate = o.set ? mix(o.metal, o.c, 0.55) : mix(o.metal, o.cc, 0.3);
    shape(x, (x) => { x.moveTo(17, 14); x.lineTo(47, 14); x.lineTo(49, 34); x.lineTo(47, 50); x.lineTo(17, 50); x.lineTo(15, 34); x.closePath(); }, metal(x, 15, 0, 49, 0, plate));
    line(x, [[32, 18], [32, 38]], dk(plate, 0.3), 1.4); hilite(x, [[19.5, 19], [18.5, 34]], 0.75, 1.5);
    for (let i = 0; i < 3; i++) shape(x, (x) => { const y = 38 + i * 6; x.moveTo(16, y); x.quadraticCurveTo(32, y + 3, 48, y); x.lineTo(47.5 - i, y + 6); x.quadraticCurveTo(32, y + 9, 16.5 + i, y + 6); x.closePath(); }, metal(x, 0, 38 + i * 6, 0, 46 + i * 6, dk(plate, 0.08 * i)), 2.4);
    for (const s of [-1, 1]) for (let j = 0; j < 2; j++) shape(x, (x) => { const cx = 32 + s * (17 + j * 3), cy = 15 + j * 7; x.moveTo(cx - 10, cy + 4); x.quadraticCurveTo(cx - 9, cy - 8, cx, cy - 8); x.quadraticCurveTo(cx + 9, cy - 8, cx + 10, cy + 4); x.quadraticCurveTo(cx, cy + 1, cx - 10, cy + 4); x.closePath(); }, metal(x, 32 + s * 8, 6, 32 + s * 30, 22, j ? dk(o.metal, 0.1) : o.metal), 2.8);
    shape(x, (x) => { x.moveTo(24, 10); x.lineTo(40, 10); x.lineTo(38, 15); x.quadraticCurveTo(32, 17, 26, 15); x.closePath(); }, metal(x, 0, 10, 0, 16, dk(o.metal, 0.2)), 2.4);
    if (o.t >= 2 || o.set) { shape(x, (x) => { x.moveTo(32, 21); x.lineTo(37, 27); x.lineTo(32, 33); x.lineTo(27, 27); x.closePath(); }, metal(x, 27, 21, 37, 33, '#e8b850'), 2.4); gem(x, 32, 27, 2, o.accent); }
  } else if (k === 'cleric') {
    const cloth = o.set ? o.c : '#f2ede0', trim = o.set ? '#e8b850' : o.ct;
    for (const s of [-1, 1]) shape(x, (x) => { x.moveTo(32 + s * 10, 12); x.lineTo(32 + s * 24, 18); x.lineTo(32 + s * 28, 40); x.lineTo(32 + s * 19, 42); x.lineTo(32 + s * 15, 26); x.closePath(); }, soft(x, 0, 12, 0, 42, '#b8bec8'));
    shape(x, (x) => { x.moveTo(20, 12); x.lineTo(44, 12); x.lineTo(46, 58); x.lineTo(18, 58); x.closePath(); }, soft(x, 18, 0, 46, 0, cloth));
    line(x, [[20, 13], [18.6, 57]], trim, 2); line(x, [[44, 13], [45.4, 57]], trim, 2);
    shape(x, (x) => { x.moveTo(26, 12); x.lineTo(38, 12); x.lineTo(32, 20); x.closePath(); }, '#2a1a12', 2.4);
    shape(x, (x) => { x.moveTo(30, 26); x.lineTo(34, 26); x.lineTo(34, 31); x.lineTo(39, 31); x.lineTo(39, 35); x.lineTo(34, 35); x.lineTo(34, 46); x.lineTo(30, 46); x.lineTo(30, 35); x.lineTo(25, 35); x.lineTo(25, 31); x.lineTo(30, 31); x.closePath(); }, metal(x, 25, 26, 39, 46, '#e8b850'), 2.2);
    shape(x, (x) => rr(x, 18.5, 47, 27, 4.5, 1.5), soft(x, 0, 47, 0, 52, o.t >= 2 ? '#e8b850' : '#7a5a3a'), 2.2);
    if (o.t >= 1 || o.set) gem(x, 32, 33, 2.3, '#4ab0ff');
  } else if (k === 'archer') {
    const lea = o.set ? o.c : (o.t >= 3 ? '#4a3a2a' : '#7a5230'), vest = o.set ? dk(o.c, 0.25) : o.t >= 2 ? '#3a7a3a' : o.cc;
    for (const s of [-1, 1]) shape(x, (x) => { x.moveTo(32 + s * 10, 12); x.lineTo(32 + s * 22, 16); x.lineTo(32 + s * 27, 38); x.lineTo(32 + s * 19, 40); x.lineTo(32 + s * 15, 24); x.closePath(); }, soft(x, 0, 12, 0, 40, dk(vest, 0.15)));
    shape(x, (x) => { x.moveTo(19, 13); x.lineTo(45, 13); x.lineTo(47, 54); x.quadraticCurveTo(32, 58, 17, 54); x.closePath(); }, soft(x, 17, 0, 47, 0, lea));
    shape(x, (x) => { x.moveTo(26, 13); x.lineTo(38, 13); x.lineTo(32, 26); x.closePath(); }, '#2a1a12', 2.4);
    for (let i = 0; i < 4; i++) line(x, [[29.5, 27 + i * 4.5], [34.5, 29 + i * 4.5]], '#e8d8b0', 1); for (let i = 0; i < 4; i++) line(x, [[34.5, 27 + i * 4.5], [29.5, 29 + i * 4.5]], '#e8d8b0', 1);
    line(x, [[18, 24], [46, 50]], OUT, 4.4); line(x, [[18, 24], [46, 50]], '#4a2e1a', 2.4);
    shape(x, (x) => rr(x, 17.5, 44, 29, 5, 1.5), soft(x, 0, 44, 0, 50, '#3a2414'), 2.2);
    shape(x, (x) => rr(x, 29, 44, 6, 5, 1), metal(x, 0, 44, 0, 49, '#e8b850'), 2);
    hilite(x, [[21, 18], [20, 44]], 0.4, 1.4);
  } else {
    const robe = o.set ? o.c : (o.t >= 3 ? dk(o.cc, 0.35) : o.cc), trim = o.set ? '#e8b850' : o.ct;
    for (const s of [-1, 1]) shape(x, (x) => { x.moveTo(32 + s * 9, 12); x.lineTo(32 + s * 20, 15); x.lineTo(32 + s * 29, 44); x.lineTo(32 + s * 17, 46); x.lineTo(32 + s * 14, 26); x.closePath(); }, soft(x, 0, 12, 0, 46, dk(robe, 0.12)));
    shape(x, (x) => { x.moveTo(21, 12); x.lineTo(43, 12); x.lineTo(50, 60); x.lineTo(14, 60); x.closePath(); }, soft(x, 14, 0, 50, 0, robe));
    line(x, [[32, 20], [32, 59]], trim, 2.2); line(x, [[15, 59], [49, 59]], trim, 2.4);
    shape(x, (x) => { x.moveTo(24, 10); x.quadraticCurveTo(32, 18, 40, 10); x.lineTo(42, 14); x.quadraticCurveTo(32, 24, 22, 14); x.closePath(); }, soft(x, 0, 10, 0, 22, trim), 2.4);
    shape(x, (x) => rr(x, 18, 33, 28, 5, 2), metal(x, 0, 33, 0, 38, '#e8b850'), 2.2);
    gem(x, 32, 35.5, 2.6, o.t >= 2 ? '#ff6ad8' : '#7ae0ff');
    if (o.t >= 2 || o.set) { star(x, 24, 48, 2.4, '#fff2a8', 0.9); star(x, 41, 52, 2, '#fff2a8', 0.9); }
  }
}
function pPants(x, o) {
  const k = o.cls;
  const col = k === 'fighter' ? (o.set ? mix(o.metal, o.c, 0.5) : o.metal) : o.set ? o.c : k === 'cleric' ? '#d8d2c2' : k === 'archer' ? (o.t >= 3 ? '#3a3024' : '#5a4430') : (o.t >= 3 ? '#2a1a40' : '#4a2a70');
  const g = k === 'fighter' ? metal(x, 12, 0, 52, 0, col) : soft(x, 12, 0, 52, 0, col);
  shape(x, (x) => { x.moveTo(15, 8); x.lineTo(49, 8); x.lineTo(51, 58); x.lineTo(37, 58); x.lineTo(33, 28); x.lineTo(31, 28); x.lineTo(27, 58); x.lineTo(13, 58); x.closePath(); }, g);
  shape(x, (x) => rr(x, 14, 6, 36, 6.5, 2), soft(x, 0, 6, 0, 13, k === 'fighter' ? '#5a3a24' : k === 'mage' ? (o.set ? '#e8b850' : o.ct) : '#4a2e1a'), 2.4);
  shape(x, (x) => rr(x, 29, 6.5, 6, 5.5, 1), metal(x, 0, 6, 0, 12, '#e8b850'), 2);
  if (k === 'fighter') { for (const cx of [20, 44]) { shape(x, (x) => { x.moveTo(cx - 7, 34); x.quadraticCurveTo(cx, 28, cx + 7, 34); x.lineTo(cx + 5, 40); x.quadraticCurveTo(cx, 37, cx - 5, 40); x.closePath(); }, metal(x, cx - 7, 0, cx + 7, 0, o.t >= 2 || o.set ? '#e8b850' : lt(col, 0.15)), 2.4); for (let i = 0; i < 2; i++) line(x, [[cx - 6, 46 + i * 5], [cx + 6, 46 + i * 5]], dk(col, 0.4), 1.2); } }
  else { line(x, [[21, 14], [20, 56]], rgba('#000000', 0.25), 1.2); line(x, [[43, 14], [44, 56]], rgba('#000000', 0.25), 1.2); }
  if (k === 'cleric') { line(x, [[13.4, 55], [27, 55]], o.set ? '#e8b850' : o.ct, 2); line(x, [[37, 55], [50.6, 55]], o.set ? '#e8b850' : o.ct, 2); }
  if (k === 'archer') for (const cx of [20, 44]) shape(x, (x) => rr(x, cx - 5, 30, 10, 7, 2), soft(x, 0, 30, 0, 37, '#3a2414'), 2);
  hilite(x, [[16.5, 14], [15.5, 54]], 0.5, 1.4);
}
function pBoots(x, o) {
  const k = o.cls;
  const col = k === 'fighter' ? (o.set ? mix(o.metal, o.c, 0.5) : o.metal) : o.set ? o.c : k === 'cleric' ? '#8a6a48' : k === 'archer' ? (o.t >= 3 ? '#3a2a20' : '#6a4426') : (o.t >= 3 ? '#3a1a5a' : o.cc);
  const g = k === 'fighter' ? metal(x, 14, 0, 46, 0, col) : soft(x, 14, 0, 46, 0, col);
  if (k === 'mage') {
    shape(x, (x) => { x.moveTo(20, 20); x.lineTo(36, 20); x.lineTo(38, 40); x.quadraticCurveTo(48, 40, 54, 34); x.quadraticCurveTo(60, 40, 54, 48); x.quadraticCurveTo(40, 54, 14, 52); x.quadraticCurveTo(12, 44, 18, 40); x.closePath(); }, g);
    x.beginPath(); circ(x, 56, 33, 2.4); ink(x, '#ffd24a', 2);
    line(x, [[19, 24], [37, 24]], o.set ? '#e8b850' : o.ct, 2.2);
  } else {
    const top = k === 'archer' ? 6 : 12;
    shape(x, (x) => { x.moveTo(18, top); x.lineTo(38, top); x.lineTo(38, 36); x.quadraticCurveTo(52, 38, 56, 46); x.lineTo(56, 52); x.lineTo(14, 52); x.lineTo(16, 36); x.closePath(); }, g);
    shape(x, (x) => rr(x, 12.5, 50, 44.5, 6, 2), soft(x, 0, 50, 0, 56, '#2a1a10'), 2.4);
    if (k === 'fighter') { for (let i = 0; i < 3; i++) line(x, [[38, 38 + i * 4], [52 - i * 2, 44 + i * 2.6]], dk(col, 0.45), 1.3); shape(x, (x) => rr(x, 16, top - 1, 24, 6, 2), metal(x, 0, top, 0, top + 6, o.t >= 2 || o.set ? '#e8b850' : dk(col, 0.15)), 2.4); for (let i = 0; i < 2; i++) line(x, [[17, 24 + i * 6], [38, 24 + i * 6]], dk(col, 0.4), 1.2); }
    else { shape(x, (x) => { x.moveTo(16, top); x.lineTo(40, top); x.lineTo(40, top + 7); x.lineTo(16, top + 7); x.closePath(); }, soft(x, 0, top, 0, top + 7, k === 'cleric' ? (o.set ? '#e8b850' : o.ct) : dk(col, 0.25)), 2.4); for (let i = 0; i < 3; i++) line(x, [[22, top + 12 + i * 6], [32, top + 12 + i * 6]], '#e8d8b0', 1.1); }
  }
  hilite(x, [[19, 16], [18, 46]], 0.45, 1.4);
}
// ---- jewellery ----
function pNecklace(x, o) {
  const m = o.metal, g = o.gem;
  for (let i = 0; i <= 16; i++) { const a = Math.PI * (0.05 + 0.9 * i / 16), px = 32 - Math.cos(a) * 22, py = 10 + Math.sin(a) * 26; x.beginPath(); circ(x, px, py, 2.4); ink(x, metal(x, px - 2, py - 2, px + 2, py + 2, m), 1.8); }
  shape(x, (x) => { x.moveTo(32, 34); x.lineTo(40, 42); x.lineTo(32, 58); x.lineTo(24, 42); x.closePath(); }, metal(x, 24, 34, 40, 58, m), 3.2);
  shape(x, (x) => { x.moveTo(32, 38); x.lineTo(37, 43); x.lineTo(32, 53); x.lineTo(27, 43); x.closePath(); }, lin(x, 27, 38, 37, 53, [[0, lt(g, 0.6)], [0.5, g], [1, dk(g, 0.45)]]), 1.6);
  star(x, 30, 42, 2.6, '#fff', 0.9);
  if (o.t >= 3 || o.unique) for (const s of [-1, 1]) { x.beginPath(); circ(x, 32 + s * 10, 37, 2.6); ink(x, rad(x, 32 + s * 10, 37, 0, 3, [[0, lt(g, 0.6)], [1, g]]), 2); }
}
function pEarring(x, o) {
  const m = o.metal, g = o.gem;
  x.beginPath(); x.arc(32, 14, 7, Math.PI * 0.9, Math.PI * 2.15); x.strokeStyle = OUT; x.lineWidth = 4.4; x.stroke(); x.strokeStyle = lt(m, 0.2); x.lineWidth = 2.2; x.stroke();
  x.beginPath(); circ(x, 32, 24, 4.2); ink(x, metal(x, 28, 20, 36, 28, m), 3);
  line(x, [[32, 27], [32, 31]], OUT, 3); line(x, [[32, 27], [32, 31]], m, 1.4);
  shape(x, (x) => { x.moveTo(32, 30); x.bezierCurveTo(42, 40, 42, 56, 32, 58); x.bezierCurveTo(22, 56, 22, 40, 32, 30); x.closePath(); }, rad(x, 32, 46, 0, 14, [[0, lt(g, 0.65)], [0.5, g], [1, dk(g, 0.5)]], -3, -4), 3.4);
  star(x, 28.5, 42, 3, '#fff', 0.95);
  if (o.t >= 2 || o.unique) { shape(x, (x) => { x.moveTo(24, 31); x.quadraticCurveTo(32, 36, 40, 31); x.lineTo(38, 35); x.quadraticCurveTo(32, 38, 26, 35); x.closePath(); }, metal(x, 0, 31, 0, 37, m), 2); }
}
function pRing(x, o) {
  const m = o.metal, g = o.gem;
  x.beginPath(); x.ellipse(32, 40, 19, 15, 0, 0, Math.PI * 2); x.strokeStyle = OUT; x.lineWidth = 10; x.stroke();
  x.beginPath(); x.ellipse(32, 40, 19, 15, 0, 0, Math.PI * 2); x.strokeStyle = metal(x, 13, 25, 51, 55, m); x.lineWidth = 6.4; x.stroke();
  x.beginPath(); x.ellipse(32, 40, 19, 15, 0, Math.PI * 1.1, Math.PI * 1.45); x.strokeStyle = 'rgba(255,255,255,.8)'; x.lineWidth = 1.6; x.stroke();
  shape(x, (x) => { x.moveTo(22, 26); x.lineTo(42, 26); x.lineTo(38, 18); x.lineTo(26, 18); x.closePath(); }, metal(x, 22, 18, 42, 26, m), 3);
  shape(x, (x) => { x.moveTo(24, 18); x.lineTo(28, 8); x.lineTo(36, 8); x.lineTo(40, 18); x.closePath(); }, lin(x, 24, 8, 40, 18, [[0, lt(g, 0.7)], [0.45, g], [1, dk(g, 0.45)]]), 3);
  line(x, [[28, 8], [30, 18]], rgba('#ffffff', 0.5), 1); line(x, [[36, 8], [34, 18]], rgba('#000000', 0.25), 1);
  star(x, 29, 11, 3, '#fff', 0.95);
  if (o.unique) { star(x, 50, 26, 3, lt(g, 0.5), 0.9); star(x, 14, 30, 2.4, lt(g, 0.5), 0.9); }
}

// ================= CONSUMABLES / QUEST ITEMS =================
function pPotion(x, liquid, tier) {
  const L = liquid;
  const glass = (fn) => { x.beginPath(); fn(x); x.strokeStyle = OUT; x.lineWidth = 3.6; x.stroke(); x.fillStyle = 'rgba(220,240,255,.28)'; x.fill(); };
  const liq = (fn, top, bot) => { x.save(); x.beginPath(); fn(x); x.clip(); x.fillStyle = lin(x, 0, top, 0, bot, [[0, lt(L, 0.35)], [0.5, L], [1, dk(L, 0.45)]]); x.fillRect(0, top, 64, bot - top); x.fillStyle = rgba(lt(L, 0.6), 0.8); x.fillRect(0, top, 64, 1.6); x.restore(); };
  let body, top, bot, neckY, neckW = 4.5;
  if (tier === 1) { body = (x) => { x.moveTo(27.5, 18); x.lineTo(27.5, 26); x.bezierCurveTo(16, 29, 13, 41, 17, 50); x.bezierCurveTo(22, 60, 42, 60, 47, 50); x.bezierCurveTo(51, 41, 48, 29, 36.5, 26); x.lineTo(36.5, 18); x.closePath(); }; top = 33; bot = 58; neckY = 12; }
  else if (tier === 2) { body = (x) => { x.moveTo(28, 14); x.lineTo(28, 24); x.bezierCurveTo(13, 27, 10, 44, 15, 52); x.bezierCurveTo(21, 62, 43, 62, 49, 52); x.bezierCurveTo(54, 44, 51, 27, 36, 24); x.lineTo(36, 14); x.closePath(); }; top = 30; bot = 60; neckY = 8; }
  else if (tier === 3) { body = (x) => { x.moveTo(28, 14); x.lineTo(28, 22); x.lineTo(16, 34); x.lineTo(16, 54); x.quadraticCurveTo(16, 60, 22, 60); x.lineTo(42, 60); x.quadraticCurveTo(48, 60, 48, 54); x.lineTo(48, 34); x.lineTo(36, 22); x.lineTo(36, 14); x.closePath(); }; top = 32; bot = 60; neckY = 8; }
  else { body = (x) => { x.moveTo(28, 15); x.lineTo(28, 22); x.bezierCurveTo(10, 24, 8, 38, 16, 46); x.lineTo(32, 60); x.lineTo(48, 46); x.bezierCurveTo(56, 38, 54, 24, 36, 22); x.lineTo(36, 15); x.closePath(); }; top = 28; bot = 60; neckY = 9; }
  if (tier >= 3) halo(x, 32, 42, 26, L, 0.4);
  glass(body); liq(body, top, bot);
  x.beginPath(); body(x); x.strokeStyle = OUT; x.lineWidth = 2; x.stroke();
  // bubbles + shine
  for (const [bx, by, r] of [[37, 48, 1.8], [31, 53, 1.2], [40, 42, 1]]) { x.beginPath(); circ(x, bx, by, r); x.fillStyle = 'rgba(255,255,255,.6)'; x.fill(); }
  hilite(x, tier === 3 ? [[20, 37], [20, 54]] : [[20, 38], [19, 46], [22, 52]], 0.85, 2.2);
  // cork / cap
  if (tier >= 3) { shape(x, (x) => rr(x, 25, neckY - 1, 14, 7, 2), metal(x, 25, 0, 39, 0, '#e8b850'), 3); gem(x, 32, neckY + 2.5, 2.2, lt(L, 0.2)); }
  else shape(x, (x) => rr(x, 26, neckY, 12, 7, 2.5), soft(x, 26, 0, 38, 0, '#b07a4a'), 3);
  if (tier >= 2) shape(x, (x) => rr(x, 26.5, neckY + 7.5, 11, 3, 1), metal(x, 0, neckY + 7, 0, neckY + 11, tier >= 3 ? '#e8b850' : '#c8b48a'), 2);
  if (tier === 4) { for (const s of [-1, 1]) shape(x, (x) => { x.moveTo(32 + s * 13, 28); x.quadraticCurveTo(32 + s * 30, 18, 32 + s * 28, 34); x.quadraticCurveTo(32 + s * 22, 30, 32 + s * 16, 34); x.closePath(); }, metal(x, 0, 18, 0, 34, '#e8b850'), 2.6); star(x, 44, 14, 3.4, '#fff', 0.95); }
  if (tier === 2) { shape(x, (x) => rr(x, 24, 40, 16, 9, 1.5), soft(x, 0, 40, 0, 49, '#f0e2bc'), 2); line(x, [[27, 44.5], [37, 44.5]], dk(L, 0.2), 1.6); }
}
function pShard(x) {
  halo(x, 32, 36, 28, '#ff8a2a', 0.5);
  const cr = (cx, cy, w, h, a) => { x.save(); x.translate(cx, cy); x.rotate(a); shape(x, (x) => { x.moveTo(0, -h); x.lineTo(w, -h * 0.6); x.lineTo(w, h * 0.7); x.lineTo(0, h); x.lineTo(-w, h * 0.7); x.lineTo(-w, -h * 0.6); x.closePath(); }, lin(x, -w, -h, w, h, [[0, '#ffe8a0'], [0.4, '#ffa040'], [1, '#c83a10']]), 3); line(x, [[0, -h], [0, h]], 'rgba(255,255,255,.55)', 1.2); x.restore(); };
  cr(20, 42, 6, 13, -0.45); cr(44, 42, 6, 12, 0.5); cr(32, 34, 8, 21, 0);
  shape(x, (x) => x.ellipse(32, 56, 20, 5, 0, 0, Math.PI * 2), soft(x, 0, 51, 0, 61, '#5a4a40'), 3);
  star(x, 28, 22, 4, '#fff'); star(x, 47, 30, 2.6, '#fff8c0');
}
function pScroll(x) {
  rot(x, -20, () => {
    shape(x, (x) => rr(x, 12, 18, 40, 28, 2), lin(x, 0, 18, 0, 46, [[0, '#fff2d0'], [1, '#d8b878']]));
    for (const cx of [12, 52]) { x.beginPath(); x.ellipse(cx, 32, 5, 15, 0, 0, Math.PI * 2); ink(x, lin(x, cx - 5, 0, cx + 5, 0, [[0, '#c8a060'], [0.5, '#fff2d0'], [1, '#a07840']]), 3); }
    halo(x, 32, 32, 14, '#6ac8ff', 0.7);
    x.beginPath(); circ(x, 32, 32, 7); x.strokeStyle = '#2a7ad8'; x.lineWidth = 1.6; x.stroke();
    line(x, [[32, 26], [32, 38]], '#2a7ad8', 1.6); line(x, [[27, 29], [37, 35]], '#2a7ad8', 1.4); line(x, [[37, 29], [27, 35]], '#2a7ad8', 1.4);
    for (const yy of [22, 42]) line(x, [[19, yy], [45, yy]], '#b09060', 1);
    x.beginPath(); circ(x, 44, 46, 5); ink(x, rad(x, 44, 46, 0, 5, [[0, '#ff7a6a'], [1, '#a01a1a']], -1.5, -1.5), 2.6);
  });
}
const QUEST_PAINT = {
  twig: (x) => { rot(x, -35, () => { shape(x, (x) => { x.moveTo(6, 33); x.lineTo(58, 28); x.lineTo(59, 36); x.lineTo(7, 40); x.closePath(); x.moveTo(28, 33); x.lineTo(40, 16); x.lineTo(45, 18); x.lineTo(36, 32); x.closePath(); }, lin(x, 0, 28, 0, 40, [[0, '#5a4030'], [1, '#1a100a']]), 3); for (const [a, b] of [[50, 32], [41, 21], [16, 35]]) { halo(x, a, b, 7, '#ff6a1a', 0.9); star(x, a, b, 2.6, '#ffe080'); } }); },
  spore: (x) => { shape(x, (x) => rr(x, 26, 32, 12, 24, 4), soft(x, 26, 0, 38, 0, '#f2e6cc')); shape(x, (x) => { x.moveTo(8, 36); x.bezierCurveTo(8, 12, 56, 12, 56, 36); x.quadraticCurveTo(32, 42, 8, 36); x.closePath(); }, rad(x, 32, 28, 2, 26, [[0, '#ffd8a0'], [0.6, '#d8a060'], [1, '#8a5a2a']], -6, -6)); for (const [a, b, r] of [[22, 24, 3.4], [36, 20, 2.6], [44, 29, 2.8], [30, 31, 2]]) { x.beginPath(); circ(x, a, b, r); x.fillStyle = '#fff6e0'; x.fill(); } for (let i = 0; i < 6; i++) { x.beginPath(); circ(x, 14 + i * 7, 10 - (i % 2) * 4, 1.4); x.fillStyle = 'rgba(255,240,180,.8)'; x.fill(); } },
  ichor: (x) => { pPotionSmall(x, '#7ad83a'); for (const [a, b] of [[20, 58], [44, 58]]) { x.beginPath(); x.ellipse(a, b, 5, 2, 0, 0, Math.PI * 2); x.fillStyle = '#5ab82a'; x.fill(); } },
  crate: (x) => { shape(x, (x) => rr(x, 10, 14, 44, 42, 3), soft(x, 10, 14, 54, 56, '#b07a42')); for (let i = 1; i < 4; i++) line(x, [[11, 14 + i * 10.5], [53, 14 + i * 10.5]], '#5a3a1a', 1.4); line(x, [[12, 16], [52, 54]], OUT, 5); line(x, [[12, 16], [52, 54]], '#d09a5a', 2.6); for (const [a, b] of [[14, 18], [50, 18], [14, 52], [50, 52]]) { x.beginPath(); circ(x, a, b, 1.6); x.fillStyle = '#d8d8d8'; x.fill(); } shape(x, (x) => rr(x, 24, 28, 16, 10, 1), '#f2e2bc', 2); line(x, [[27, 33], [37, 33]], '#a01a1a', 1.6); },
  feather: (x) => { rot(x, 35, () => { shape(x, (x) => { x.moveTo(32, 4); x.bezierCurveTo(46, 14, 44, 40, 33, 54); x.lineTo(31, 54); x.bezierCurveTo(20, 40, 18, 14, 32, 4); x.closePath(); }, lin(x, 20, 0, 46, 0, [[0, '#ffd08a'], [0.5, '#f06a2a'], [1, '#a02a1a']])); line(x, [[32, 6], [32, 62]], '#fff2d8', 1.6); for (let i = 0; i < 6; i++) { line(x, [[32, 14 + i * 6], [24 + i * 0.6, 20 + i * 6]], 'rgba(90,20,10,.6)', 0.9); line(x, [[32, 14 + i * 6], [40 - i * 0.6, 20 + i * 6]], 'rgba(90,20,10,.6)', 0.9); } }); },
  scale: (x) => { halo(x, 32, 34, 28, '#ff5a1a', 0.5); shape(x, (x) => { x.moveTo(32, 6); x.bezierCurveTo(50, 10, 54, 28, 48, 42); x.quadraticCurveTo(42, 54, 32, 60); x.quadraticCurveTo(22, 54, 16, 42); x.bezierCurveTo(10, 28, 14, 10, 32, 6); x.closePath(); }, rad(x, 32, 30, 2, 30, [[0, '#ffe07a'], [0.45, '#ff7a2a'], [1, '#8a1a0a']], -6, -8)); line(x, [[32, 10], [32, 56]], 'rgba(120,20,0,.5)', 1.4); hilite(x, [[20, 18], [18, 34]], 0.7, 1.8); star(x, 24, 20, 3.4, '#fff'); },
  essence: (x) => { halo(x, 32, 34, 30, '#6ae0ff', 0.6); shape(x, (x) => { x.moveTo(32, 4); x.lineTo(44, 24); x.lineTo(38, 58); x.lineTo(26, 58); x.lineTo(20, 24); x.closePath(); }, lin(x, 20, 4, 44, 58, [[0, '#ffffff'], [0.4, '#9ae8ff'], [1, '#2a7ad8']])); line(x, [[32, 4], [32, 58]], 'rgba(255,255,255,.6)', 1.2); line(x, [[20, 24], [44, 24]], 'rgba(255,255,255,.5)', 1); star(x, 26, 18, 4, '#fff'); star(x, 46, 44, 2.6, '#d8f8ff'); star(x, 16, 46, 2, '#d8f8ff'); },
  pelt: (x) => { shape(x, (x) => { x.moveTo(14, 12); x.quadraticCurveTo(32, 18, 50, 12); x.lineTo(56, 22); x.quadraticCurveTo(48, 30, 52, 40); x.lineTo(58, 52); x.quadraticCurveTo(32, 46, 6, 52); x.lineTo(12, 40); x.quadraticCurveTo(16, 30, 8, 22); x.closePath(); }, rad(x, 32, 32, 2, 30, [[0, '#ffffff'], [0.6, '#dfe6ee'], [1, '#9aa8b8']], -4, -6)); for (let i = 0; i < 10; i++) line(x, [[14 + i * 4, 22 + (i % 3) * 6], [16 + i * 4, 26 + (i % 3) * 6]], 'rgba(90,110,130,.5)', 1); },
  tusk: (x) => { shape(x, (x) => { x.moveTo(12, 54); x.bezierCurveTo(10, 30, 30, 8, 54, 8); x.bezierCurveTo(40, 16, 28, 30, 26, 56); x.closePath(); }, lin(x, 10, 50, 54, 8, [[0, '#b8a07a'], [0.5, '#fff6e0'], [1, '#f2e2c0']])); for (let i = 0; i < 3; i++) line(x, [[14 + i * 4, 50 - i * 9], [24 + i * 3, 52 - i * 10]], 'rgba(120,90,50,.5)', 1.1); shape(x, (x) => rr(x, 10, 50, 18, 8, 2), soft(x, 0, 50, 0, 58, '#6a4a2a'), 2.6); },
};
function pPotionSmall(x, L) {
  shape(x, (x) => { x.moveTo(26, 12); x.lineTo(38, 12); x.lineTo(38, 22); x.lineTo(46, 34); x.lineTo(46, 54); x.quadraticCurveTo(46, 58, 42, 58); x.lineTo(22, 58); x.quadraticCurveTo(18, 58, 18, 54); x.lineTo(18, 34); x.lineTo(26, 22); x.closePath(); }, 'rgba(220,255,220,.3)');
  x.save(); x.beginPath(); x.moveTo(18, 30); x.lineTo(46, 30); x.lineTo(46, 54); x.quadraticCurveTo(46, 58, 42, 58); x.lineTo(22, 58); x.quadraticCurveTo(18, 58, 18, 54); x.closePath(); x.clip();
  x.fillStyle = lin(x, 0, 30, 0, 58, [[0, lt(L, 0.4)], [1, dk(L, 0.5)]]); x.fillRect(0, 30, 64, 30); x.restore();
  hilite(x, [[22, 36], [22, 52]], 0.8, 2); shape(x, (x) => rr(x, 25, 6, 14, 7, 2), soft(x, 25, 0, 39, 0, '#8a6a4a'), 3);
}

// ================= PUBLIC: ITEMS =================
function gearOpts(it, cls) {
  const t = D.tierOf(it.lvl || 1), k = it.cls || cls || 'fighter';
  const o = { wtype: it.wtype, t, cls: k, metal: METAL[t], cc: CLS[k].c, ct: CLS[k].t, set: !!it.set, rarity: it.rarity || 'white', unique: !!it.unique };
  if (it.set) { const S = D.SETS[k]?.[it.setTier]; o.c = S ? hx(S.color) : '#4fa3ff'; o.t = Math.max(t, (it.setTier || 0) + 2); }
  o.accent = o.set ? '#4ab0ff' : o.rarity === 'green' ? '#3ad86a' : ['#d84a3a', '#4a8ad8', '#4ab0ff', '#c46aff', '#ff7a2a', '#e8f4ff', '#ff6a9a', '#b08aff', '#ff5a3a'][o.t];
  return o;
}
// ---- shields (offhand): wooden round → iron kite → steel kite → darksteel tower → emberforged; rarity adds trims ----
function pShield(x, o) {
  const t = o.t, m = o.metal, face = o.cls === 'cleric' ? (o.ultra ? '#2a5ad8' : '#f2ede0') : o.cc, rim = t >= 2 ? '#e8b850' : dk(m, 0.1);
  if (t === 0) {
    x.beginPath(); circ(x, 32, 32, 25); ink(x, rad(x, 32, 30, 2, 26, [[0, '#c8904a'], [0.7, '#8a5a2a'], [1, '#5a3418']], -5, -6), 4);
    for (let i = -2; i <= 2; i++) line(x, [[32 + i * 9, 10], [32 + i * 9, 54]], 'rgba(60,30,10,.45)', 1.4);
    x.beginPath(); circ(x, 32, 32, 25); x.strokeStyle = metal(x, 7, 7, 57, 57, m); x.lineWidth = 3.4; x.stroke();
    x.beginPath(); circ(x, 32, 32, 7); ink(x, metal(x, 25, 25, 39, 39, m), 3); hilite(x, [[14, 40], [12, 28], [18, 16]], 0.45, 1.6); return;
  }
  const body = t >= 3
    ? (x) => { x.moveTo(12, 6); x.lineTo(52, 6); x.lineTo(54, 44); x.quadraticCurveTo(48, 56, 32, 61); x.quadraticCurveTo(16, 56, 10, 44); x.closePath(); }
    : (x) => { x.moveTo(32, 4); x.quadraticCurveTo(48, 8, 56, 8); x.quadraticCurveTo(57, 40, 32, 61); x.quadraticCurveTo(7, 40, 8, 8); x.quadraticCurveTo(16, 8, 32, 4); x.closePath(); };
  x.beginPath(); body(x); ink(x, metal(x, 8, 0, 56, 0, rim), 4);
  x.save(); x.translate(32, 33); x.scale(0.82, 0.84); x.translate(-32, -33);
  x.beginPath(); body(x); x.fillStyle = rad(x, 30, 26, 2, 34, [[0, lt(face, 0.35)], [0.6, face], [1, dk(face, 0.5)]], -6, -8); x.fill();
  x.restore();
  // emblem
  if (o.cls === 'cleric') { shape(x, (x) => { x.moveTo(29, 16); x.lineTo(35, 16); x.lineTo(35, 27); x.lineTo(45, 27); x.lineTo(45, 33); x.lineTo(35, 33); x.lineTo(35, 50); x.lineTo(29, 50); x.lineTo(29, 33); x.lineTo(19, 33); x.lineTo(19, 27); x.lineTo(29, 27); x.closePath(); }, metal(x, 19, 16, 45, 50, '#e8b850'), 2.4); }
  else { line(x, [[32, 10], [32, 56]], dk(face, 0.4), 2.4); line(x, [[13, 26], [51, 26]], dk(face, 0.4), 2.4); x.beginPath(); circ(x, 32, 28, 8); ink(x, metal(x, 24, 20, 40, 36, rim), 2.6); }
  if (t >= 3) for (const [a, b] of [[16, 12], [48, 12], [14, 42], [50, 42]]) { x.beginPath(); circ(x, a, b, 2.2); ink(x, metal(x, a - 2, b - 2, a + 2, b + 2, '#c8d0d8'), 1.6); }
  if (t >= 2 || o.rarity !== 'white') gem(x, 32, o.cls === 'cleric' ? 30 : 28, t >= 3 ? 3.6 : 2.8, o.accent);
  if (t >= 4) { line(x, [[10, 44], [32, 61], [54, 44]], 'rgba(255,150,50,.85)', 1.6); }
  hilite(x, [[12, 14], [11, 34], [18, 48]], 0.45, 1.6);
}
// ---- ultra-rare (blue) and raid (orange) weapon dressing: drawn behind/over the class weapon so they read at a glance ----
function weaponAura(x, it, before) {
  const v = hashStr(it.name || '') % 3;
  if (it.rarity === 'orange') {
    const colo = (it.lvl || 0) > 40 && !/^raid/.test(it.model || ''), c1 = colo ? '#ffc84a' : '#ff7a1a', c2 = colo ? '#7af0e0' : '#ff5a1a';
    if (before) { halo(x, 32, 32, 34, c1, 0.7); x.save(); x.globalAlpha = 0.55; for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2 + v; x.beginPath(); x.moveTo(32 + Math.cos(a) * 14, 32 + Math.sin(a) * 14); x.quadraticCurveTo(32 + Math.cos(a + 0.35) * 30, 32 + Math.sin(a + 0.35) * 30, 32 + Math.cos(a + 0.15) * 31, 32 + Math.sin(a + 0.15) * 31); x.strokeStyle = i % 2 ? '#ffd070' : c2; x.lineWidth = 3; x.stroke(); } x.restore(); }
    else { for (const [a, b, r] of [[52, 10, 4.6], [10, 52, 3.4], [54, 46, 2.6], [12, 14, 2.4]]) star(x, a, b, r, r > 4 ? '#fff2c0' : '#ffb04a'); }
  } else if (it.rarity === 'blue' && !it.set) {
    if (before) { halo(x, 32, 32, 34, ['#3a9aff', '#6a5aff', '#2ad8ff'][v], 0.6); x.beginPath(); circ(x, 32, 32, 26); x.strokeStyle = 'rgba(190,230,255,.55)'; x.lineWidth = 1.4; x.setLineDash([3, 3]); x.stroke(); x.setLineDash([]); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + v; star(x, 32 + Math.cos(a) * 26, 32 + Math.sin(a) * 26, 2.4, '#bfe4ff', 0.9); } }
    else { star(x, 52, 10, 4.6, '#e8f6ff'); star(x, 12, 50, 3.2, '#bfe4ff'); }
  }
}
const ACC_PAINT = { necklace: pNecklace, earring: pEarring, ring: pRing };
const GEAR_PAINT = { weapon: { fighter: pSword, cleric: pMace, archer: pBow, mage: pStaff }, helmet: { fighter: pHelm, cleric: pCoif, archer: pHood, mage: pHat }, top: pTop, pants: pPants, boots: pBoots, offhand: pShield, shield: pShield };

function itemKey(it) {
  if (it.type === 'cons') return 'c:' + it.key;
  if (it.type === 'quest') return 'q:' + it.key;
  const t = D.tierOf(it.lvl || 1);
  const named = it.unique || ((it.rarity === 'blue' || it.rarity === 'orange') && !it.set);
  return `g:${it.slot}:${it.cls || '-'}:${it.wtype || ''}:${t}:${it.rarity}:${it.set ? it.set : ''}:${named ? hashStr(it.name) % 5 : ''}`;
}
const hashStr = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

function paintItem(it) {
  const [c, x] = canvas();
  if (it.type === 'cons') {
    const k = it.key;
    if (/^hp\d/.test(k)) pPotion(x, '#e8283a', +k[2]);
    else if (/^mp\d/.test(k)) pPotion(x, '#2a6ae8', +k[2]);
    else if (k === 'shard') pShard(x);
    else if (k === 'recall') pScroll(x);
    else return null;
    return c;
  }
  if (it.type === 'quest') { const f = QUEST_PAINT[it.key]; if (!f) return null; f(x); return c; }
  const slot = it.slot === 'ring1' || it.slot === 'ring2' ? 'ring' : it.slot;
  const rar = it.rarity || 'white';
  // rarity aura behind the object
  const fancyW = slot === 'weapon' && (rar === 'orange' || (rar === 'blue' && !it.set));
  if (fancyW) weaponAura(x, it, true);
  else if (rar === 'orange') halo(x, 32, 32, 34, '#ff8a2a', 0.6);
  else if (rar === 'blue') { halo(x, 32, 32, 34, '#3a9aff', 0.55); }
  else if (rar === 'green') halo(x, 32, 32, 30, it.unique ? '#c8d86a' : '#3ad86a', it.unique ? 0.4 : 0.28);
  if (ACC_PAINT[slot]) {
    const t = D.tierOf(it.lvl || 1);
    const o = { t, metal: it.unique ? '#ffd47a' : ACC_METAL[t], gem: it.unique ? ['#ff3a6a', '#3ae0ff', '#c46aff', '#ffb02a', '#5aff9a'][hashStr(it.name) % 5] : ACC_GEM[slot][t], unique: !!it.unique };
    ACC_PAINT[slot](x, o);
  } else {
    const o = gearOpts(it);
    if (rar === 'orange') { o.t = 4; o.accent = '#ffd24a'; }
    else if (fancyW) { o.t = Math.max(o.t, 3); o.metal = ['#bfe4ff', '#c8b8ff', '#9af0ff'][hashStr(it.name || '') % 3]; o.accent = '#4ab0ff'; o.ultra = true; }
    if (slot === 'offhand' || slot === 'shield') { o.cls = it.cls || 'fighter'; o.cc = CLS[o.cls].c; o.ultra = rar === 'blue'; if (rar === 'orange') o.cc = '#c8401a'; }
    const p = GEAR_PAINT[slot]; if (!p) return null;
    const byType = slot === 'weapon' && { hammer: pHammer, wand: pWand, crossbow: pCrossbow }[it.wtype]; (byType || (typeof p === 'function' ? p : p[o.cls]))(x, o);
  }
  if (fancyW) weaponAura(x, it, false);
  else if (rar === 'orange') { star(x, 52, 10, 4.4, '#fff2c0'); star(x, 10, 50, 3, '#ffb04a'); }
  else if (rar === 'blue') { star(x, 52, 10, 4.2, '#dff2ff'); star(x, 10, 50, 3, '#bfe4ff', 0.9); }
  else if (rar === 'green') star(x, 53, 10, it.unique ? 4.2 : 3, it.unique ? '#ffe27a' : '#d8ffd8', 0.95);
  return c;
}
export function itemIconURL(it) {
  if (!it) return '';
  const k = itemKey(it);
  if (cache.has(k)) return cache.get(k);
  let url = '';
  try { const c = paintItem(it); url = c ? c.toDataURL() : ''; } catch (e) { url = ''; }
  cache.set(k, url); return url;
}
// emoji fallback is passed in so this module needs nothing from items.js
export function itemIconHtml(it, fallback = '', cls = 'ico') { const u = itemIconURL(it); return u ? `<img class="${cls}" src="${u}" alt="" draggable="false">` : fallback; }
export const consIconHtml = (key, fb = '', cls = 'ico') => itemIconHtml({ type: 'cons', key }, fb, cls);
export const questIconHtml = (key, fb = '', cls = 'ico') => itemIconHtml({ type: 'quest', key }, fb, cls);
// equipment-slot placeholder silhouettes
export function slotGhostURL(slot, cls) {
  const k = 'ghost:' + slot + cls; if (cache.has(k)) return cache.get(k);
  const s = slot === 'ring1' || slot === 'ring2' ? 'ring' : slot;
  const it = ['necklace', 'earring', 'ring'].includes(s) ? { type: 'gear', slot: s, lvl: 1, rarity: 'white' } : { type: 'gear', slot: s, lvl: s === 'offhand' ? 8 : 1, rarity: 'white', cls };
  const [c, x] = canvas(64); const src = paintItem(it);
  if (src) { x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 0.9; x.filter = 'grayscale(1) brightness(0.55) contrast(0.8)'; x.drawImage(src, 0, 0, 64, 64); }
  const u = c.toDataURL(); cache.set(k, u); return u;
}

// ================= SKILL ICONS =================
const SKILL_BG = {
  fighter: ['#3a0a08', '#c8402a', '#ffb070'], cleric: ['#4a3208', '#e8b040', '#fff4c8'], archer: ['#0e2a12', '#3a9a3a', '#c8f08a'], mage: ['#1a0a3a', '#7a3ad8', '#e0b8ff'],
  heal: ['#0a3a1a', '#2ab05a', '#c8ffd8'], ice: ['#0a2440', '#2a8ad8', '#d8f4ff'], fire: ['#3a0a04', '#e0501a', '#ffd070'], storm: ['#10103a', '#4a4ae0', '#e0e8ff'], earth: ['#2a1606', '#9a5a20', '#ffd890'],
};
const SKILL_BG_OF = { c_heal: 'heal', m_nova: 'ice', m_bolt: 'fire', m_meteor: 'fire', m_shield: 'ice', m_set: 'storm', f_set: 'earth', a_set: 'storm' };
const W = '#fffaf0', GOLD = '#ffd45a';
const SKILL_PAINT = {
  f_cleave: (x) => { x.beginPath(); x.arc(32, 36, 22, Math.PI * 1.05, Math.PI * 1.9); x.strokeStyle = 'rgba(255,240,200,.85)'; x.lineWidth = 5; x.stroke(); rot(x, 30, () => { shape(x, (x) => rr(x, 29.5, 14, 5, 44, 2), soft(x, 29, 0, 35, 0, '#7a4a24')); shape(x, (x) => { x.moveTo(33, 12); x.quadraticCurveTo(52, 8, 54, 22); x.quadraticCurveTo(54, 34, 34, 32); x.closePath(); }, metal(x, 34, 10, 54, 34, '#dfe7ee')); hilite(x, [[40, 13], [51, 17], [52, 27]], 0.9, 1.6); }); },
  f_bash: (x) => { for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; line(x, [[32 + Math.cos(a) * 18, 32 + Math.sin(a) * 18], [32 + Math.cos(a) * 28, 32 + Math.sin(a) * 28]], 'rgba(255,240,160,.9)', 2.6); } shape(x, (x) => { x.moveTo(32, 10); x.quadraticCurveTo(46, 12, 48, 16); x.quadraticCurveTo(48, 40, 32, 54); x.quadraticCurveTo(16, 40, 16, 16); x.quadraticCurveTo(18, 12, 32, 10); x.closePath(); }, metal(x, 16, 0, 48, 0, '#c8d0d8')); shape(x, (x) => { x.moveTo(32, 15); x.quadraticCurveTo(42, 17, 43, 19); x.quadraticCurveTo(43, 38, 32, 48); x.quadraticCurveTo(21, 38, 21, 19); x.quadraticCurveTo(22, 17, 32, 15); x.closePath(); }, soft(x, 0, 15, 0, 48, '#c02a2a'), 2.4); star(x, 32, 30, 7, GOLD); },
  f_cry: (x) => { for (let i = 0; i < 3; i++) { x.beginPath(); x.arc(40, 30, 8 + i * 6, -0.8, 0.8); x.strokeStyle = 'rgba(255,240,200,.9)'; x.lineWidth = 2.6; x.stroke(); } shape(x, (x) => { x.moveTo(8, 44); x.quadraticCurveTo(14, 30, 36, 22); x.lineTo(42, 40); x.quadraticCurveTo(24, 42, 14, 52); x.closePath(); }, lin(x, 8, 52, 42, 22, [[0, '#f2e2c0'], [1, '#c8a060']])); shape(x, (x) => x.ellipse(39, 31, 4.5, 9.5, -0.35, 0, Math.PI * 2), metal(x, 34, 22, 44, 40, '#e8b850'), 3); for (const t of [0.35, 0.6]) line(x, [[8 + 28 * t, 44 - 20 * t], [14 + 28 * t, 50 - 12 * t]], '#a07840', 2); },
  f_whirl: (x) => { for (let i = 0; i < 3; i++) rot(x, i * 120, () => { shape(x, (x) => { x.moveTo(32, 32); x.bezierCurveTo(34, 18, 46, 10, 58, 12); x.bezierCurveTo(48, 16, 42, 24, 38, 34); x.closePath(); }, lin(x, 32, 32, 58, 12, [[0, 'rgba(255,255,255,.2)'], [0.6, '#e8f0f8'], [1, '#ffffff']]), 2.6); }); x.beginPath(); circ(x, 32, 32, 6); ink(x, metal(x, 26, 26, 38, 38, '#e8b850'), 3); },
  f_set: (x) => { shape(x, (x) => { x.moveTo(2, 44); x.lineTo(62, 40); x.lineTo(62, 64); x.lineTo(2, 64); x.closePath(); }, soft(x, 0, 40, 0, 64, '#6a4020')); line(x, [[8, 46], [22, 50], [30, 46], [40, 52], [56, 44]], '#ffe07a', 3.2); for (const [cx, h, w] of [[16, 22, 6], [32, 30, 8], [48, 20, 6]]) shape(x, (x) => { x.moveTo(cx - w, 48); x.lineTo(cx - 1, 48 - h); x.lineTo(cx + w, 48); x.closePath(); }, lin(x, cx - w, 0, cx + w, 0, [[0, '#d8b080'], [1, '#6a4020']]), 3); star(x, 32, 14, 5, '#fff2a8'); },
  c_smite: (x) => { x.fillStyle = lin(x, 0, 0, 0, 44, [[0, 'rgba(255,255,255,0)'], [1, 'rgba(255,250,210,.95)']]); x.fillRect(25, 0, 14, 44); for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; line(x, [[32 + Math.cos(a) * 8, 46 + Math.sin(a) * 5], [32 + Math.cos(a) * 20, 46 + Math.sin(a) * 12]], 'rgba(255,230,140,.95)', 2.4); } x.beginPath(); circ(x, 32, 46, 8); ink(x, rad(x, 32, 46, 0, 8, [[0, '#fff'], [1, '#ffd45a']]), 3); },
  c_heal: (x) => { halo(x, 32, 32, 26, '#aaffc0', 0.6); shape(x, (x) => { x.moveTo(27, 12); x.lineTo(37, 12); x.lineTo(37, 27); x.lineTo(52, 27); x.lineTo(52, 37); x.lineTo(37, 37); x.lineTo(37, 52); x.lineTo(27, 52); x.lineTo(27, 37); x.lineTo(12, 37); x.lineTo(12, 27); x.lineTo(27, 27); x.closePath(); }, lin(x, 12, 12, 52, 52, [[0, '#ffffff'], [0.5, '#9affb0'], [1, '#2ab05a']])); star(x, 14, 14, 4, '#fff'); star(x, 50, 50, 3.2, '#e0ffe8'); star(x, 50, 14, 2.4, '#e0ffe8'); },
  c_sanct: (x) => { x.beginPath(); x.arc(32, 48, 24, Math.PI, 0); x.strokeStyle = 'rgba(255,250,210,.95)'; x.lineWidth = 3; x.stroke(); x.beginPath(); x.arc(32, 48, 24, Math.PI, 0); x.fillStyle = 'rgba(255,240,180,.25)'; x.fill(); shape(x, (x) => { x.moveTo(20, 50); x.lineTo(20, 32); x.lineTo(32, 20); x.lineTo(44, 32); x.lineTo(44, 50); x.closePath(); }, soft(x, 20, 20, 44, 50, '#f6f2e6')); shape(x, (x) => { x.moveTo(28, 50); x.lineTo(28, 40); x.quadraticCurveTo(32, 34, 36, 40); x.lineTo(36, 50); x.closePath(); }, '#4a3010', 2.2); line(x, [[32, 8], [32, 18]], OUT, 4); line(x, [[28, 12], [36, 12]], OUT, 4); line(x, [[32, 8], [32, 18]], GOLD, 2); line(x, [[28, 12], [36, 12]], GOLD, 2); line(x, [[4, 50], [60, 50]], OUT, 3.6); line(x, [[4, 50], [60, 50]], GOLD, 1.6); },
  c_judge: (x) => { line(x, [[32, 10], [32, 52]], OUT, 5); line(x, [[32, 10], [32, 52]], GOLD, 2.6); line(x, [[12, 18], [52, 18]], OUT, 5); line(x, [[12, 18], [52, 18]], GOLD, 2.6); for (const cx of [14, 50]) { line(x, [[cx - 2, 18], [cx - 8, 36]], '#f2e2c0', 1); line(x, [[cx + 2, 18], [cx + 8, 36]], '#f2e2c0', 1); shape(x, (x) => { x.moveTo(cx - 10, 36); x.quadraticCurveTo(cx, 46, cx + 10, 36); x.closePath(); }, metal(x, cx - 10, 36, cx + 10, 44, '#e8b850'), 3); } shape(x, (x) => rr(x, 22, 50, 20, 6, 2), metal(x, 0, 50, 0, 56, '#e8b850'), 3); star(x, 32, 10, 5, '#fff'); },
  c_set: (x) => { for (const s of [-1, 1]) shape(x, (x) => { x.moveTo(32 + s * 10, 24); x.quadraticCurveTo(32 + s * 30, 8, 32 + s * 30, 30); x.quadraticCurveTo(32 + s * 22, 26, 32 + s * 20, 36); x.quadraticCurveTo(32 + s * 18, 30, 32 + s * 12, 36); x.closePath(); }, lin(x, 0, 8, 0, 36, [[0, '#ffffff'], [1, '#bfe0ff']]), 2.6); shape(x, (x) => { x.moveTo(32, 12); x.quadraticCurveTo(44, 14, 46, 18); x.quadraticCurveTo(46, 42, 32, 56); x.quadraticCurveTo(18, 42, 18, 18); x.quadraticCurveTo(20, 14, 32, 12); x.closePath(); }, metal(x, 18, 0, 46, 0, '#ffe08a')); star(x, 32, 32, 9, '#ffffff'); },
  a_power: (x) => { for (const r of [22, 14, 6]) { x.beginPath(); circ(x, 40, 26, r); x.strokeStyle = r === 14 ? 'rgba(255,255,255,.85)' : 'rgba(255,90,60,.9)'; x.lineWidth = 3; x.stroke(); } line(x, [[6, 58], [38, 28]], OUT, 4.4); line(x, [[6, 58], [38, 28]], '#e8d8b0', 2.2); shape(x, (x) => { x.moveTo(42, 24); x.lineTo(32, 28); x.lineTo(36, 32); x.closePath(); }, '#dfe7ee', 2.4); shape(x, (x) => { x.moveTo(6, 58); x.lineTo(4, 50); x.lineTo(10, 54); x.lineTo(14, 48); x.lineTo(12, 56); x.closePath(); }, '#e84a3a', 2.2); for (let i = 0; i < 3; i++) line(x, [[10 + i * 4, 42 + i * 6], [18 + i * 4, 36 + i * 6]], 'rgba(255,255,255,.6)', 1.4); },
  a_multi: (x) => { for (const a of [-28, 0, 28]) rot(x, a, () => { line(x, [[32, 58], [32, 12]], OUT, 4.2); line(x, [[32, 58], [32, 12]], '#e8d8b0', 2); shape(x, (x) => { x.moveTo(32, 4); x.lineTo(37, 14); x.lineTo(27, 14); x.closePath(); }, '#dfe7ee', 2.4); shape(x, (x) => { x.moveTo(32, 50); x.lineTo(37, 58); x.lineTo(32, 56); x.lineTo(27, 58); x.closePath(); }, '#f2f2e8', 2); }); },
  a_roll: (x) => { x.beginPath(); x.arc(32, 32, 20, Math.PI * 0.2, Math.PI * 1.75); x.strokeStyle = OUT; x.lineWidth = 9; x.stroke(); x.beginPath(); x.arc(32, 32, 20, Math.PI * 0.2, Math.PI * 1.75); x.strokeStyle = lin(x, 0, 0, 64, 64, [[0, '#ffffff'], [1, '#bff0a0']]); x.lineWidth = 5; x.stroke(); shape(x, (x) => { x.moveTo(50, 12); x.lineTo(54, 26); x.lineTo(40, 22); x.closePath(); }, '#ffffff', 2.6); for (const [a, b, r] of [[14, 54, 6], [24, 58, 4.5], [8, 46, 4]]) { x.beginPath(); circ(x, a, b, r); x.fillStyle = 'rgba(230,220,190,.75)'; x.fill(); } },
  a_rain: (x) => { for (let i = 0; i < 5; i++) { const ax = 12 + i * 10, ay = 30 + (i % 2) * 8; line(x, [[ax, ay], [ax - 4, ay + 18]], OUT, 3.4); line(x, [[ax, ay], [ax - 4, ay + 18]], '#e8d8b0', 1.6); shape(x, (x) => { x.moveTo(ax - 5, ay + 24); x.lineTo(ax - 7, ay + 16); x.lineTo(ax - 1, ay + 17); x.closePath(); }, '#dfe7ee', 2); } shape(x, (x) => { x.moveTo(10, 26); x.bezierCurveTo(4, 26, 4, 14, 14, 14); x.bezierCurveTo(16, 4, 30, 4, 32, 12); x.bezierCurveTo(40, 4, 54, 8, 52, 16); x.bezierCurveTo(62, 16, 62, 26, 54, 26); x.closePath(); }, lin(x, 0, 6, 0, 26, [[0, '#f2f4f8'], [1, '#8a98a8']])); },
  a_set: (x) => { for (let i = 0; i < 3; i++) { x.beginPath(); x.ellipse(30, 32, 24 - i * 6, 10 - i * 2.5, -0.6, 0, Math.PI * 2); x.strokeStyle = `rgba(200,240,255,${0.9 - i * 0.2})`; x.lineWidth = 2.4; x.stroke(); } rot(x, -36, () => { line(x, [[4, 32], [52, 32]], OUT, 4.6); line(x, [[4, 32], [52, 32]], '#e0f4ff', 2.4); shape(x, (x) => { x.moveTo(62, 32); x.lineTo(50, 26); x.lineTo(52, 32); x.lineTo(50, 38); x.closePath(); }, metal(x, 50, 26, 62, 38, '#bfe8ff'), 2.6); }); },
  m_bolt: (x) => { shape(x, (x) => { x.moveTo(6, 58); x.quadraticCurveTo(20, 46, 30, 28); x.quadraticCurveTo(46, 30, 38, 44); x.quadraticCurveTo(26, 54, 6, 58); x.closePath(); }, lin(x, 6, 58, 40, 30, [[0, 'rgba(255,120,30,0)'], [1, '#ff8a2a']]), 0.1); x.beginPath(); circ(x, 38, 26, 14); ink(x, rad(x, 38, 26, 0, 14, [[0, '#ffffff'], [0.3, '#fff08a'], [0.7, '#ff8a2a'], [1, '#c8300a']], -3, -3)); for (const [a, b, s] of [[22, 44, 5], [14, 52, 3.4], [30, 50, 2.6]]) { x.beginPath(); circ(x, a, b, s); x.fillStyle = '#ffb040'; x.fill(); } },
  m_nova: (x) => { for (let i = 0; i < 6; i++) rot(x, i * 60, () => { line(x, [[32, 32], [32, 6]], OUT, 5.4); line(x, [[32, 32], [32, 6]], '#e8f8ff', 3); for (const yy of [14, 22]) { line(x, [[32, yy], [26, yy - 6]], '#e8f8ff', 2.2); line(x, [[32, yy], [38, yy - 6]], '#e8f8ff', 2.2); } }); x.beginPath(); circ(x, 32, 32, 6); ink(x, rad(x, 32, 32, 0, 6, [[0, '#fff'], [1, '#8ad8ff']]), 3); },
  m_shield: (x) => { const hexP = (r) => (x) => { for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 - Math.PI / 2; x.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } x.closePath(); }; shape(x, hexP(25), rad(x, 32, 32, 0, 26, [[0, 'rgba(180,230,255,.25)'], [1, 'rgba(120,200,255,.85)']])); x.beginPath(); hexP(17)(x); x.strokeStyle = '#e8f8ff'; x.lineWidth = 2; x.stroke(); star(x, 32, 32, 9, '#ffffff'); x.beginPath(); circ(x, 32, 32, 3); x.fillStyle = '#6ac8ff'; x.fill(); },
  m_meteor: (x) => { for (let i = 0; i < 3; i++) line(x, [[6 + i * 6, 6], [30 + i * 2, 30 + i * 2]], `rgba(255,${160 + i * 30},60,${0.9 - i * 0.2})`, 7 - i * 2); x.beginPath(); circ(x, 38, 38, 14); ink(x, rad(x, 38, 38, 0, 14, [[0, '#ffd070'], [0.5, '#a0502a'], [1, '#4a2010']], -4, -4)); for (const [a, b, r] of [[42, 42, 3], [34, 34, 2], [44, 32, 1.6]]) { x.beginPath(); circ(x, a, b, r); x.fillStyle = '#ff7a2a'; x.fill(); } },
  m_set: (x) => { const bolt = [[36, 4], [22, 30], [32, 30], [20, 60], [44, 26], [33, 26], [42, 4]]; x.beginPath(); bolt.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p))); x.closePath(); ink(x, lin(x, 20, 4, 44, 60, [[0, '#ffffff'], [0.5, '#fff6a0'], [1, '#ffd24a']])); line(x, [[40, 30], [52, 38], [48, 46], [58, 54]], '#e0e8ff', 2); line(x, [[24, 36], [12, 40], [16, 48], [6, 52]], '#e0e8ff', 2); },
};
// ---- generic motifs so any new skill gets a sensible painted icon (picked from id / name / kind / element / emoji) ----
const MOTIF = {
  fire: SKILL_PAINT.m_bolt, meteor: SKILL_PAINT.m_meteor, ice: SKILL_PAINT.m_nova, ward: SKILL_PAINT.m_shield, lightning: SKILL_PAINT.m_set,
  holy: SKILL_PAINT.c_smite, heal: SKILL_PAINT.c_heal, sanct: SKILL_PAINT.c_sanct, judge: SKILL_PAINT.c_judge, aegis: SKILL_PAINT.c_set,
  arrow: SKILL_PAINT.a_power, volley: SKILL_PAINT.a_multi, rain: SKILL_PAINT.a_rain, dash: SKILL_PAINT.a_roll, wind: SKILL_PAINT.a_set,
  cleave: SKILL_PAINT.f_cleave, bash: SKILL_PAINT.f_bash, cry: SKILL_PAINT.f_cry, whirl: SKILL_PAINT.f_whirl, earth: SKILL_PAINT.f_set,
  slash: (x) => { x.beginPath(); x.arc(30, 34, 24, Math.PI * 0.95, Math.PI * 1.85); x.strokeStyle = 'rgba(255,255,255,.9)'; x.lineWidth = 4; x.stroke(); x.beginPath(); x.arc(30, 34, 18, Math.PI * 1.0, Math.PI * 1.75); x.strokeStyle = 'rgba(255,220,160,.6)'; x.lineWidth = 2; x.stroke(); rot(x, 40, () => { shape(x, (x) => { x.moveTo(32, 4); x.lineTo(36.5, 11); x.lineTo(36.5, 42); x.lineTo(27.5, 42); x.lineTo(27.5, 11); x.closePath(); }, metal(x, 27, 0, 37, 0, '#e8eef4')); hilite(x, [[29, 12], [29, 40]], 0.9, 1.2); shape(x, (x) => rr(x, 19, 42, 26, 5, 2), metal(x, 0, 42, 0, 47, GOLD), 2.6); shape(x, (x) => rr(x, 29.5, 47, 5, 10, 1.5), '#6a3a1e', 2.4); x.beginPath(); circ(x, 32, 59.5, 3.2); ink(x, GOLD, 2.4); }); },
  arcane: (x) => { for (let i = 0; i < 3; i++) { x.beginPath(); x.ellipse(32, 32, 26, 9, i * Math.PI / 3, 0, Math.PI * 2); x.strokeStyle = 'rgba(230,200,255,.75)'; x.lineWidth = 2; x.stroke(); } x.beginPath(); circ(x, 32, 32, 11); ink(x, rad(x, 32, 32, 0, 11, [[0, '#ffffff'], [0.4, '#e0b0ff'], [1, '#7a2ad8']], -3, -3), 3); star(x, 32, 32, 7, '#fff'); for (const [a, b] of [[10, 22], [54, 42], [44, 10]]) star(x, a, b, 3.2, '#f0d8ff'); },
  buff: (x) => { halo(x, 32, 34, 26, '#ffe08a', 0.55); for (const [cx, h] of [[18, 26], [32, 34], [46, 26]]) shape(x, (x) => { x.moveTo(cx, 56 - h - 10); x.lineTo(cx + 9, 56 - h + 2); x.lineTo(cx + 4, 56 - h + 2); x.lineTo(cx + 4, 56); x.lineTo(cx - 4, 56); x.lineTo(cx - 4, 56 - h + 2); x.lineTo(cx - 9, 56 - h + 2); x.closePath(); }, lin(x, 0, 10, 0, 56, [[0, '#ffffff'], [0.5, '#ffd45a'], [1, '#c8761a']]), 3); },
  debuff: (x) => { halo(x, 32, 30, 26, '#c46aff', 0.5); shape(x, (x) => { x.moveTo(16, 30); x.bezierCurveTo(14, 10, 50, 10, 48, 30); x.quadraticCurveTo(48, 40, 42, 42); x.lineTo(42, 50); x.lineTo(22, 50); x.lineTo(22, 42); x.quadraticCurveTo(16, 40, 16, 30); x.closePath(); }, rad(x, 32, 26, 2, 24, [[0, '#ffffff'], [1, '#b8a8c8']], -4, -6)); for (const cx of [25, 39]) { x.beginPath(); x.ellipse(cx, 31, 4.5, 5, 0, 0, Math.PI * 2); x.fillStyle = '#3a0a5a'; x.fill(); } shape(x, (x) => { x.moveTo(32, 36); x.lineTo(35, 41); x.lineTo(29, 41); x.closePath(); }, '#3a0a5a', 1.5); for (const cx of [27, 32, 37]) line(x, [[cx, 45], [cx, 50]], '#3a0a5a', 1.6); shape(x, (x) => { x.moveTo(50, 44); x.lineTo(58, 44); x.lineTo(58, 54); x.lineTo(62, 54); x.lineTo(54, 62); x.lineTo(46, 54); x.lineTo(50, 54); x.closePath(); }, '#ff5a8a', 2.6); },
  poison: (x) => { shape(x, (x) => { x.moveTo(32, 6); x.bezierCurveTo(40, 20, 50, 30, 50, 40); x.bezierCurveTo(50, 52, 42, 58, 32, 58); x.bezierCurveTo(22, 58, 14, 52, 14, 40); x.bezierCurveTo(14, 30, 24, 20, 32, 6); x.closePath(); }, rad(x, 32, 40, 2, 24, [[0, '#e0ffb0'], [0.45, '#6ad83a'], [1, '#1a5a0a']], -5, -6)); hilite(x, [[22, 34], [21, 46]], 0.8, 2); for (const [a, b, r] of [[50, 14, 4], [56, 26, 2.6], [12, 18, 3]]) { x.beginPath(); circ(x, a, b, r); ink(x, '#9aff6a', 1.6); } line(x, [[27, 42], [37, 50]], '#0a3a04', 2.2); line(x, [[37, 42], [27, 50]], '#0a3a04', 2.2); },
  trap: (x) => { x.beginPath(); x.ellipse(32, 46, 26, 9, 0, 0, Math.PI * 2); ink(x, metal(x, 6, 38, 58, 56, '#8a96a4'), 3); for (const s of [-1, 1]) shape(x, (x) => { x.moveTo(8, 44); for (let i = 0; i <= 8; i++) x.lineTo(8 + i * 6, 44 + s * (i % 2 ? -14 : -4) * (s < 0 ? -1 : 1) * -1); x.lineTo(56, 44); x.quadraticCurveTo(32, 44 + s * 6, 8, 44); x.closePath(); }, metal(x, 8, 28, 56, 48, '#c8d0d8'), 2.4); x.beginPath(); circ(x, 32, 46, 4); ink(x, GOLD, 2); line(x, [[32, 50], [32, 62]], OUT, 3); },
  taunt: (x) => { halo(x, 32, 32, 28, '#ff4a2a', 0.6); for (let i = 0; i < 3; i++) { x.beginPath(); x.arc(20, 34, 12 + i * 8, -0.7, 0.7); x.strokeStyle = 'rgba(255,230,180,.9)'; x.lineWidth = 3; x.stroke(); } shape(x, (x) => { x.moveTo(48, 8); x.lineTo(56, 8); x.lineTo(54, 40); x.lineTo(50, 40); x.closePath(); }, lin(x, 0, 8, 0, 40, [[0, '#fff2a0'], [1, '#ff8a2a']]), 3); x.beginPath(); circ(x, 52, 49, 4.4); ink(x, '#ffd45a', 3); shape(x, (x) => { x.moveTo(6, 22); x.quadraticCurveTo(20, 18, 22, 34); x.quadraticCurveTo(20, 48, 6, 46); x.closePath(); }, '#7a1a10', 2.6); },
};
const SKILL_KEYS = [
  ['meteor', /meteor|comet|star ?fall/], ['fire', /fire|flame|burn|blaze|ember|inferno|pyre|scorch|ignite|🔥/], ['ice', /frost|ice|freez|blizzard|snow|glacial|chill|❄/],
  ['lightning', /lightning|thunder|shock|storm|chain|spark|bolt(?!.*fire)|⚡/], ['poison', /poison|venom|toxic|blight|plague|acid|🧪|☠/], ['trap', /trap|snare|caltrop|net/],
  ['taunt', /taunt|provoke|challenge|roar|intimidat|threat/], ['debuff', /curse|weaken|hex|sunder|expose|silence|slow|cripple|blind|debuff|mark/],
  ['heal', /heal|mend|renew|restor|regen|prayer|cure|revive|life|💚|✚/], ['aegis', /aegis|divine shield|holy shield|bulwark/], ['ward', /ward|barrier|mana shield|bubble|🔷/],
  ['bash', /bash|stun|slam|shield|block|guard|parry|skin|iron|fortif|wall|unbreak|stalwart|🛡/], ['sanct', /sanctu|consecrat|aura|sacred ground|⛪/], ['judge', /judg|wrath|verdict|⚖/],
  ['holy', /holy|smite|light|divine|radian|sun|bless|☀|🔆/], ['rain', /rain|barrage|hail of|storm of arrow|🌧/], ['volley', /volley|multi|spread|fan|scatter|🪶/],
  ['wind', /wind|gale|gust|pierc|cyclone|tornado|🌪/], ['dash', /dash|roll|tumble|leap|charge|blink|evade|sprint|step|💨/], ['whirl', /whirl|spin|blade storm|🌀/],
  ['earth', /earth|quake|split|stone|rock|tremor|⛰/], ['arrow', /arrow|shot|snipe|aim|bow|🎯/], ['cry', /cry|shout|rally|horn|war|rage|fury|berserk|📯/],
  ['buff', /buff|empower|haste|focus|might|inspire|enchant/], ['arcane', /arcane|mana|missile|magic|rune|astral|void|blink|🔮|✨/], ['cleave', /cleave|axe|chop|🪓/],
  ['slash', /slash|strike|cut|blade|sword|stab|thrust|rend|lunge|⚔|🗡/],
];
const MOTIF_BG = { fire: 'fire', meteor: 'fire', ice: 'ice', ward: 'ice', lightning: 'storm', wind: 'storm', earth: 'earth', heal: 'heal', poison: 'poison', debuff: 'curse', taunt: 'fighter', arcane: 'mage', holy: 'cleric', judge: 'cleric', sanct: 'cleric', aegis: 'cleric', buff: 'cleric' };
SKILL_BG.poison = ['#0e2a06', '#4a9a1a', '#d8ffa0']; SKILL_BG.curse = ['#1a0628', '#6a2a9a', '#f0c8ff'];
function motifFor(sk) {
  // most specific first: the display name (+ explicit element/school/emoji), then the id
  for (const hay of [[sk.name, sk.element, sk.school, sk.type, sk.icon], [String(sk.id || '').replace(/^[a-z]_/, '')]].map((L) => L.filter(Boolean).join(' ').toLowerCase())) {
    if (hay) for (const [m, re] of SKILL_KEYS) if (re.test(hay)) return m;
  }
  return { single: 'slash', cone: 'cleave', aoeSelf: 'whirl', aoeTarget: 'meteor', buff: 'buff', heal: 'heal', shield: 'ward', dash: 'dash', line: 'wind', chain: 'lightning', debuff: 'debuff', dot: 'poison' }[sk.kind] || 'arcane';
}
export function skillIconURL(sk) {
  if (!sk) return '';
  const k = 'sk:' + sk.id; if (cache.has(k)) return cache.get(k);
  const own = SKILL_PAINT[sk.id], motif = own ? null : motifFor(sk), f = own || MOTIF[motif];
  const cls = sk.cls || { f: 'fighter', c: 'cleric', a: 'archer', m: 'mage' }[String(sk.id)[0]] || 'mage';
  const [bg0, bg1, bg2] = SKILL_BG[SKILL_BG_OF[sk.id] || (motif && MOTIF_BG[motif]) || cls] || SKILL_BG.mage;
  const [c, x] = canvas();
  x.beginPath(); circ(x, 32, 32, 32); x.fillStyle = rad(x, 32, 32, 2, 34, [[0, bg2], [0.4, bg1], [1, bg0]], -6, -8); x.fill();
  // painterly swirl in the background
  const r = seeded(hashStr(sk.id));
  for (let i = 0; i < 7; i++) { x.beginPath(); x.arc(r() * 64, r() * 64, 6 + r() * 14, r() * 6, r() * 6 + 2); x.strokeStyle = `rgba(255,255,255,${0.05 + r() * 0.08})`; x.lineWidth = 3 + r() * 4; x.stroke(); }
  if (!own) { // kind backdrop + slight per-skill variation so skills sharing a motif still read differently
    const k = sk.passive ? 'passive' : sk.kind, w = 'rgba(255,255,255,.22)';
    x.save();
    if (k === 'aoeSelf' || k === 'aoeTarget') for (const rr2 of [14, 22, 30]) { x.beginPath(); circ(x, 32, 32, rr2); x.strokeStyle = w; x.lineWidth = 2.4; x.stroke(); }
    else if (k === 'cone') { x.beginPath(); x.moveTo(32, 58); x.arc(32, 58, 52, -Math.PI * 0.78, -Math.PI * 0.22); x.closePath(); x.fillStyle = 'rgba(255,255,255,.13)'; x.fill(); }
    else if (k === 'line') { x.fillStyle = 'rgba(255,255,255,.14)'; x.translate(32, 32); x.rotate(-0.6); x.fillRect(-34, -6, 68, 12); }
    else if (k === 'chain') { line(x, [[4, 40], [16, 26], [26, 42], [38, 24], [48, 40], [60, 26]], w, 2.4); }
    else if (k === 'buff' || k === 'mana') for (let i = 0; i < 6; i++) { const rx = 8 + i * 10, ry = 50 - (i % 3) * 14; line(x, [[rx, ry], [rx, ry - 8]], w, 2.2); }
    else if (k === 'passive') { for (let i = 0; i < 14; i++) { const a = Math.PI * (0.62 + i / 13 * 1.76); x.beginPath(); x.ellipse(32 + Math.cos(a) * 27, 32 + Math.sin(a) * 27, 4, 2, a + 1.2, 0, Math.PI * 2); x.fillStyle = 'rgba(255,230,150,.35)'; x.fill(); } }
    x.restore();
    const rr = seeded(hashStr(sk.id + 'v')); x.save(); x.translate(32, 32); x.rotate((rr() - 0.5) * 0.45); const sc = 0.9 + rr() * 0.14; x.scale(sc, sc); x.translate(-32, -32);
    try { f(x); } catch (e) { /* keep background */ }
    x.restore();
    if (k === 'passive') { x.beginPath(); circ(x, 51, 51, 7); ink(x, rad(x, 51, 51, 0, 7, [[0, '#fff6c0'], [1, '#c8861a']], -2, -2), 2.4); star(x, 51, 51, 4.5, '#fff'); }
  } else try { f(x); } catch (e) { /* keep background */ }
  // inner vignette
  x.beginPath(); circ(x, 32, 32, 32); x.fillStyle = rad(x, 32, 32, 22, 33, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.55)']]); x.fill();
  const u = c.toDataURL(); cache.set(k, u); return u;
}
export function skillIconHtml(sk, cls = 'sico') { const u = skillIconURL(sk); return u ? `<img class="${cls}" src="${u}" alt="" draggable="false">` : (sk?.icon || ''); }

// ================= CLASS CRESTS + MENU GLYPHS =================
function crestEmblem(x, cls) {
  if (cls === 'fighter') { for (const a of [-40, 40]) rot(x, a, () => { shape(x, (x) => { x.moveTo(32, 8); x.lineTo(35, 13); x.lineTo(35, 40); x.lineTo(29, 40); x.lineTo(29, 13); x.closePath(); }, metal(x, 29, 0, 35, 0, '#e8eef4'), 2.6); shape(x, (x) => rr(x, 24, 40, 16, 4, 1.5), metal(x, 0, 40, 0, 44, GOLD), 2.4); shape(x, (x) => rr(x, 30.5, 44, 3, 8, 1), '#6a3a1e', 2); }); }
  else if (cls === 'cleric') { for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; line(x, [[32 + Math.cos(a) * 10, 30 + Math.sin(a) * 10], [32 + Math.cos(a) * 18, 30 + Math.sin(a) * 18]], GOLD, 2.4); } shape(x, (x) => { x.moveTo(29, 14); x.lineTo(35, 14); x.lineTo(35, 26); x.lineTo(45, 26); x.lineTo(45, 32); x.lineTo(35, 32); x.lineTo(35, 48); x.lineTo(29, 48); x.lineTo(29, 32); x.lineTo(19, 32); x.lineTo(19, 26); x.lineTo(29, 26); x.closePath(); }, metal(x, 19, 14, 45, 48, '#ffffff'), 2.6); }
  else if (cls === 'archer') { x.beginPath(); x.moveTo(24, 10); x.quadraticCurveTo(52, 30, 24, 50); x.strokeStyle = OUT; x.lineWidth = 6.4; x.stroke(); x.beginPath(); x.moveTo(24, 10); x.quadraticCurveTo(52, 30, 24, 50); x.strokeStyle = '#e8c890'; x.lineWidth = 3.4; x.stroke(); line(x, [[24, 10], [24, 50]], '#fff', 1); line(x, [[14, 30], [46, 30]], OUT, 3.4); line(x, [[14, 30], [46, 30]], '#fff', 1.6); shape(x, (x) => { x.moveTo(50, 30); x.lineTo(43, 26); x.lineTo(43, 34); x.closePath(); }, '#e8eef4', 2.2); }
  else { x.beginPath(); x.arc(30, 30, 15, 0.6, Math.PI * 2 - 0.6, false); x.arc(38, 30, 12, Math.PI * 2 - 0.9, 0.9, true); x.closePath(); ink(x, lin(x, 15, 15, 45, 45, [[0, '#ffffff'], [1, '#ffc8f0']]), 3); star(x, 40, 22, 7, '#fff6a0'); star(x, 44, 38, 3.4, '#fff'); }
}
export function crestURL(cls, px = S) {
  const k = 'crest:' + cls + px; if (cache.has(k)) return cache.get(k);
  const [c, x] = canvas(px), C = CLS[cls] || CLS.fighter;
  const shield = (x) => { x.moveTo(32, 3); x.quadraticCurveTo(48, 8, 58, 6); x.quadraticCurveTo(60, 40, 32, 61); x.quadraticCurveTo(4, 40, 6, 6); x.quadraticCurveTo(16, 8, 32, 3); x.closePath(); };
  x.beginPath(); shield(x); ink(x, metal(x, 4, 0, 60, 0, '#e8b850'), 4);
  x.save(); x.translate(32, 32); x.scale(0.84, 0.84); x.translate(-32, -32);
  x.beginPath(); shield(x); x.fillStyle = rad(x, 32, 28, 2, 34, [[0, lt(C.c, 0.35)], [0.6, C.c], [1, dk(C.c, 0.55)]], -6, -8); x.fill();
  x.restore();
  x.save(); x.translate(32, 33); x.scale(0.82, 0.82); x.translate(-32, -32); crestEmblem(x, cls); x.restore();
  gem(x, 32, 7.5, 3, C.t);
  const u = c.toDataURL(); cache.set(k, u); return u;
}
const MENU_PAINT = {
  bag: (x) => { shape(x, (x) => { x.moveTo(20, 18); x.quadraticCurveTo(6, 36, 12, 52); x.quadraticCurveTo(32, 62, 52, 52); x.quadraticCurveTo(58, 36, 44, 18); x.closePath(); }, rad(x, 32, 38, 2, 28, [[0, '#d8a060'], [0.6, '#9a6030'], [1, '#5a3418']], -6, -6)); shape(x, (x) => { x.moveTo(18, 18); x.quadraticCurveTo(32, 24, 46, 18); x.lineTo(42, 10); x.quadraticCurveTo(32, 14, 22, 10); x.closePath(); }, soft(x, 0, 10, 0, 24, '#b07a42'), 3); line(x, [[19, 19], [45, 19]], OUT, 4); line(x, [[19, 19], [45, 19]], GOLD, 2); gem(x, 32, 38, 4, '#e84a3a'); hilite(x, [[16, 30], [15, 44]], 0.5, 1.8); },
  skills: (x) => { shape(x, (x) => { x.moveTo(8, 14); x.quadraticCurveTo(20, 10, 32, 16); x.quadraticCurveTo(44, 10, 56, 14); x.lineTo(56, 52); x.quadraticCurveTo(44, 48, 32, 54); x.quadraticCurveTo(20, 48, 8, 52); x.closePath(); }, '#f2e2bc'); line(x, [[32, 16], [32, 54]], '#8a6a40', 1.6); for (let i = 0; i < 4; i++) { line(x, [[13, 22 + i * 6], [27, 23 + i * 6]], '#a08660', 1); line(x, [[37, 23 + i * 6], [51, 22 + i * 6]], '#a08660', 1); } shape(x, (x) => { x.moveTo(6, 52); x.quadraticCurveTo(20, 48, 32, 56); x.quadraticCurveTo(44, 48, 58, 52); x.lineTo(58, 57); x.quadraticCurveTo(44, 53, 32, 60); x.quadraticCurveTo(20, 53, 6, 57); x.closePath(); }, '#7a2a1a', 2.4); star(x, 44, 32, 6, '#7ad0ff'); },
  quests: (x) => { rot(x, -25, () => { shape(x, (x) => rr(x, 14, 14, 36, 38, 2), lin(x, 0, 14, 0, 52, [[0, '#fff2d0'], [1, '#d8b878']])); for (const cy of [14, 52]) { x.beginPath(); x.ellipse(32, cy, 20, 4.5, 0, 0, Math.PI * 2); ink(x, lin(x, 0, cy - 4, 0, cy + 4, [[0, '#a07840'], [0.5, '#fff2d0'], [1, '#a07840']]), 3); } for (let i = 0; i < 4; i++) line(x, [[20, 24 + i * 6], [44 - (i % 2) * 6, 24 + i * 6]], '#8a6a40', 1.3); shape(x, (x) => { x.moveTo(30, 34); x.lineTo(34, 34); x.lineTo(34, 30); x.closePath(); }, '#c8302a', 0.1); }); x.beginPath(); circ(x, 44, 46, 6); ink(x, rad(x, 44, 46, 0, 6, [[0, '#ff7a6a'], [1, '#a01a1a']], -2, -2), 3); },
  map: (x) => { shape(x, (x) => { x.moveTo(6, 14); x.lineTo(22, 8); x.lineTo(42, 14); x.lineTo(58, 8); x.lineTo(58, 50); x.lineTo(42, 56); x.lineTo(22, 50); x.lineTo(6, 56); x.closePath(); }, lin(x, 0, 8, 64, 56, [[0, '#f2e2bc'], [1, '#c8a870']])); line(x, [[22, 8], [22, 50]], 'rgba(100,70,30,.5)', 1.4); line(x, [[42, 14], [42, 56]], 'rgba(100,70,30,.5)', 1.4); x.beginPath(); x.ellipse(18, 30, 8, 10, 0.4, 0, Math.PI * 2); x.fillStyle = 'rgba(80,150,70,.6)'; x.fill(); x.setLineDash([2.4, 2.4]); line(x, [[14, 44], [26, 34], [36, 38], [46, 24]], '#8a2a1a', 1.6); x.setLineDash([]); line(x, [[42, 20], [50, 28]], OUT, 4); line(x, [[50, 20], [42, 28]], OUT, 4); line(x, [[42, 20], [50, 28]], '#e83a2a', 2.2); line(x, [[50, 20], [42, 28]], '#e83a2a', 2.2); },
  sys: (x) => { x.beginPath(); for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, r = i % 2 ? 22 : 27; x.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } x.closePath(); ink(x, metal(x, 6, 6, 58, 58, '#c8d0d8')); x.beginPath(); circ(x, 32, 32, 14); ink(x, metal(x, 18, 18, 46, 46, '#e8b850'), 3); x.beginPath(); circ(x, 32, 32, 6); x.fillStyle = '#2a1a10'; x.fill(); gem(x, 32, 32, 3.4, '#4ab0ff'); },
  coin: (x) => { for (const [cx, cy] of [[24, 40], [40, 36], [32, 26]]) { x.beginPath(); x.ellipse(cx, cy, 14, 14, 0, 0, Math.PI * 2); ink(x, rad(x, cx, cy, 1, 15, [[0, '#fff6c0'], [0.5, '#f0c040'], [1, '#a06a10']], -4, -4), 3); x.beginPath(); circ(x, cx, cy, 9); x.strokeStyle = 'rgba(120,70,0,.6)'; x.lineWidth = 1.4; x.stroke(); star(x, cx, cy, 5, '#fff8d8', 0.9); } },
  honor: (x) => { shape(x, (x) => { x.moveTo(20, 4); x.lineTo(32, 22); x.lineTo(44, 4); x.lineTo(52, 4); x.lineTo(36, 30); x.lineTo(28, 30); x.lineTo(12, 4); x.closePath(); }, soft(x, 0, 4, 0, 30, '#c02a2a'), 3); x.beginPath(); circ(x, 32, 42, 16); ink(x, metal(x, 16, 26, 48, 58, '#e8b850')); for (const a of [-40, 40]) { x.save(); x.translate(32, 42); x.rotate(a * Math.PI / 180); line(x, [[0, -11], [0, 11]], OUT, 3.6); line(x, [[0, -11], [0, 11]], '#f2f4f8', 1.8); line(x, [[-4, 6], [4, 6]], OUT, 3); line(x, [[-4, 6], [4, 6]], '#8a5a20', 1.4); x.restore(); } },
  lock: (x) => { x.beginPath(); x.arc(32, 28, 11, Math.PI, 0); x.strokeStyle = OUT; x.lineWidth = 8; x.stroke(); x.strokeStyle = '#c8d0d8'; x.lineWidth = 4.4; x.stroke(); shape(x, (x) => rr(x, 16, 28, 32, 26, 4), metal(x, 16, 28, 48, 54, '#e8b850')); x.beginPath(); circ(x, 32, 38, 3.6); x.fillStyle = '#2a1a10'; x.fill(); x.fillRect(30.6, 38, 2.8, 8); },
  heal: (x) => { halo(x, 32, 32, 28, '#7aff9a', 0.6); SKILL_PAINT.c_heal(x); },
  travel: (x) => { for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(32, 32, 6 + i * 6, i, i + 4.4); x.strokeStyle = ['#ffffff', '#e0c0ff', '#b07aff', '#7a3ad8'][i]; x.lineWidth = 4; x.stroke(); } star(x, 32, 32, 6, '#fff'); },
  anvil: (x) => { shape(x, (x) => { x.moveTo(6, 22); x.lineTo(50, 22); x.quadraticCurveTo(60, 22, 60, 16); x.lineTo(60, 30); x.lineTo(44, 32); x.lineTo(40, 42); x.lineTo(48, 52); x.lineTo(16, 52); x.lineTo(24, 42); x.lineTo(20, 32); x.quadraticCurveTo(8, 30, 6, 22); x.closePath(); }, metal(x, 0, 16, 0, 52, '#8a96a4')); star(x, 30, 14, 7, '#ffd070'); star(x, 44, 10, 3.6, '#fff'); },
  mount: (x) => {
    // stylised steed head in profile, gold bridle
    shape(x, (x) => { x.moveTo(12, 62); x.bezierCurveTo(10, 40, 14, 22, 24, 14); x.lineTo(24, 4); x.lineTo(30, 11); x.lineTo(34, 5); x.lineTo(36, 13); x.bezierCurveTo(44, 18, 52, 26, 57, 36); x.quadraticCurveTo(60, 44, 52, 46); x.quadraticCurveTo(44, 46, 40, 42); x.quadraticCurveTo(36, 50, 38, 62); x.closePath(); }, rad(x, 34, 28, 2, 34, [[0, '#fff4e0'], [0.45, '#e0c09a'], [1, '#8a6040']], -4, -8));
    shape(x, (x) => { x.moveTo(24, 12); x.quadraticCurveTo(14, 18, 12, 30); x.quadraticCurveTo(8, 44, 12, 58); x.quadraticCurveTo(16, 44, 18, 34); x.quadraticCurveTo(22, 24, 30, 16); x.closePath(); }, lin(x, 10, 10, 30, 60, [[0, '#ff8a4a'], [1, '#a02a10']]), 3);
    line(x, [[30, 22], [52, 38]], OUT, 4); line(x, [[30, 22], [52, 38]], GOLD, 2);
    line(x, [[46, 30], [44, 44]], OUT, 4); line(x, [[46, 30], [44, 44]], GOLD, 2);
    x.beginPath(); circ(x, 46, 30, 2.6); ink(x, '#ffd45a', 2);
    x.beginPath(); x.ellipse(36, 22, 2.6, 3.2, -0.3, 0, Math.PI * 2); x.fillStyle = '#1a0e08'; x.fill(); x.beginPath(); circ(x, 35.2, 21, 0.9); x.fillStyle = '#fff'; x.fill();
    x.beginPath(); x.ellipse(53, 40, 1.6, 1.1, 0.5, 0, Math.PI * 2); x.fillStyle = '#3a2214'; x.fill();
    hilite(x, [[18, 50], [17, 34], [22, 22]], 0.45, 1.6);
  },
  target: (x) => { for (const r of [22, 13]) { x.beginPath(); circ(x, 32, 32, r); x.strokeStyle = OUT; x.lineWidth = 6; x.stroke(); x.strokeStyle = r > 20 ? '#ff6a4a' : '#fff2d8'; x.lineWidth = 3; x.stroke(); } for (const [a, b, c, d] of [[32, 2, 32, 14], [32, 50, 32, 62], [2, 32, 14, 32], [50, 32, 62, 32]]) { line(x, [[a, b], [c, d]], OUT, 5.5); line(x, [[a, b], [c, d]], '#fff2d8', 2.6); } x.beginPath(); circ(x, 32, 32, 4); ink(x, '#ff4a2a', 2.4); shape(x, (x) => { x.moveTo(48, 6); x.lineTo(60, 12); x.lineTo(50, 18); x.closePath(); }, GOLD, 2.4); },
  xp: (x) => { halo(x, 32, 32, 30, '#c79bff', 0.6); star(x, 32, 32, 26, '#e8d0ff'); x.beginPath(); circ(x, 32, 32, 11); ink(x, rad(x, 32, 32, 0, 11, [[0, '#ffffff'], [0.5, '#c79bff'], [1, '#5a2aa8']], -3, -3), 3); star(x, 29, 29, 4, '#fff'); },
  storage: (x) => { shape(x, (x) => rr(x, 8, 24, 48, 32, 3), soft(x, 8, 24, 56, 56, '#9a6a3a')); shape(x, (x) => { x.moveTo(8, 26); x.quadraticCurveTo(8, 8, 32, 8); x.quadraticCurveTo(56, 8, 56, 26); x.closePath(); }, soft(x, 0, 8, 0, 26, '#b07a42')); for (const cx of [16, 48]) { line(x, [[cx, 9], [cx, 55]], OUT, 5); line(x, [[cx, 10], [cx, 54]], '#c8d0d8', 2.6); } shape(x, (x) => rr(x, 27, 22, 10, 12, 2), metal(x, 27, 22, 37, 34, GOLD), 2.4); x.fillStyle = '#2a1a10'; x.fillRect(31, 26, 2, 5); },
};
export function glyphURL(name, px = 72) {
  const k = 'gl:' + name + px; if (cache.has(k)) return cache.get(k);
  const f = MENU_PAINT[name]; if (!f) return '';
  const [c, x] = canvas(px); f(x); const u = c.toDataURL(); cache.set(k, u); return u;
}
export const glyph = (name, cls = 'gly') => { const u = glyphURL(name); return u ? `<img class="${cls}" src="${u}" alt="" draggable="false">` : ''; };

// ================= PANEL TEXTURES =================
// Seeded noise textures used as CSS backgrounds (leather for frames, parchment for dialogue).
function noiseTex(w, base, spread, fibres, seed) {
  const c = document.createElement('canvas'); c.width = c.height = w; const x = c.getContext('2d');
  const id = x.createImageData(w, w), r = seeded(seed), [R, G, B] = rgb(base);
  for (let i = 0; i < w * w; i++) { const n = (r() - 0.5) * spread; id.data[i * 4] = R + n; id.data[i * 4 + 1] = G + n * 0.9; id.data[i * 4 + 2] = B + n * 0.8; id.data[i * 4 + 3] = 255; }
  x.putImageData(id, 0, 0);
  for (let i = 0; i < fibres; i++) { // creases / fibres
    x.beginPath(); const sx = r() * w, sy = r() * w; x.moveTo(sx, sy); x.quadraticCurveTo(sx + (r() - 0.5) * 40, sy + (r() - 0.5) * 40, sx + (r() - 0.5) * 60, sy + (r() - 0.5) * 60);
    x.strokeStyle = r() > 0.5 ? 'rgba(255,240,210,.05)' : 'rgba(0,0,0,.12)'; x.lineWidth = 0.6 + r() * 1.4; x.stroke();
  }
  return c.toDataURL();
}
let texDone = false;
export function installTextures() {
  if (texDone) return; texDone = true;
  const st = document.documentElement.style;
  try {
    st.setProperty('--tex-leather', `url(${noiseTex(128, '#2a1d14', 26, 40, 11)})`);
    st.setProperty('--tex-parch', `url(${noiseTex(128, '#3a2c1e', 18, 30, 23)})`);
    st.setProperty('--ico-coin', `url(${glyphURL('coin')})`);
  } catch (e) { /* plain CSS fallback */ }
}
