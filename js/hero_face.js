// Procedural hero face (models.js buildHumanoid): one painted atlas per face config with 8 expression cells,
// shared by every hero with that config (each hero only clones the Texture to get its own UV offset).
// Cells: neutral, half (mid-blink), blink, hit (wince), cast (focused), attack (fierce), dead (x eyes), happy (^ ^).
// Expression state lives on parts: parts.setExpr(name, holdSeconds) + auto-blink every 3-6 s (faceUpdate, called from animate).
import * as THREE from 'three';

// canvas space = sphere angles: x = azimuth (rad, 0 = straight ahead), y = polar angle from the crown (rad)
export const FACE = { K: 232, CW: 320, CH: 320, PAD: 24, COLS: 1, ROWS: 8, th0: 0.96 };
FACE.L = FACE.CW / FACE.K; FACE.thL = FACE.CH / FACE.K;
FACE.TW = FACE.COLS * (FACE.CW + 2 * FACE.PAD); FACE.TH = FACE.ROWS * (FACE.CH + 2 * FACE.PAD);
export const EXPRS = ['neutral', 'half', 'blink', 'hit', 'cast', 'attack', 'dead', 'happy'];
const CELL = Object.fromEntries(EXPRS.map((e, i) => [e, i]));
// default hold times (s) for parts.setExpr(name) without an explicit hold; 'dead' holds until another setExpr
const HOLD = { neutral: 0, half: 0.06, blink: 0.12, hit: 0.4, cast: 0.7, attack: 0.5, dead: Infinity, happy: 2.2 };

const C3 = new THREE.Color();
const col = (hex, f = 1) => C3.set(hex).multiplyScalar(f);
const css = (hex, f = 1) => '#' + col(hex, f).getHexString();
const rgba = (hex, a, f = 1) => { const c = col(hex, f); return `rgba(${Math.min(255, c.r * 255) | 0},${Math.min(255, c.g * 255) | 0},${Math.min(255, c.b * 255) | 0},${a})`; };
const lighten = (hex, f) => C3.set(hex).lerp(new THREE.Color(0xffffff), f).getHex();
const lum = (hex) => { const k = new THREE.Color(hex); return k.r * 0.3 + k.g * 0.59 + k.b * 0.11; };
const bz = (p0, p1, p2, p3, t) => { const u = 1 - t; return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]; };

const store = new Map();
// cfg: {iris, brow, eye:'round'|'soft'|'sharp'|'cat', mouth:'smile'|'open'|'cat'|'flat'|'o', fem, skin, warpaint:0|1|2}
export function faceAtlas(cfg) {
  const key = `F2|${cfg.iris}|${cfg.brow}|${cfg.eye}|${cfg.mouth}|${cfg.fem}|${cfg.skin}|${cfg.warpaint}`;
  let t = store.get(key); if (t) return t;
  const c = document.createElement('canvas'); c.width = FACE.TW; c.height = FACE.TH;
  const x = c.getContext('2d');
  EXPRS.forEach((ex, i) => {
    const ox = (i % FACE.COLS) * (FACE.CW + 2 * FACE.PAD) + FACE.PAD, oy = Math.floor(i / FACE.COLS) * (FACE.CH + 2 * FACE.PAD) + FACE.PAD;
    x.save(); x.beginPath(); x.rect(ox, oy, FACE.CW, FACE.CH); x.clip(); x.translate(ox, oy);
    drawFace(x, cfg, ex); x.restore();
  });
  t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.premultiplyAlpha = true; // filtered premultiplied, un-premultiplied in the shader: no dark fringes
  t.repeat.set(FACE.CW / FACE.TW, FACE.CH / FACE.TH);
  t.userData.faceKey = key; store.set(key, t); return t;
}
// per-hero material (own texture clone => own expression offset; GPU texture is shared through the Source)
export function faceMaterial(atlas, toonRamp) {
  const sv = atlas.source.version, tex = atlas.clone(); tex.source.version = sv; // clone() flags the shared Source dirty: undo, so building a hero doesn't re-upload the atlas
  const m = new THREE.MeshToonMaterial({ map: tex, gradientMap: toonRamp, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\n vec4 sampledDiffuseColor = texture2D( map, vMapUv );\n sampledDiffuseColor.rgb /= max( sampledDiffuseColor.a, 0.004 );\n diffuseColor *= sampledDiffuseColor;\n#endif'); };
  m.customProgramCacheKey = () => 'heroFaceUnpremul';
  setCell(tex, 0);
  return m;
}
const cellY = (i) => 1 - (Math.floor(i / FACE.COLS) * (FACE.CH + 2 * FACE.PAD) + FACE.PAD + FACE.CH) / FACE.TH;
// expression -> texture offset.y (single-column atlas: offset.x is constant), for animation code that picks rows itself
export const FACE_ROWS = Object.freeze({ idle: cellY(0), neutral: cellY(0), half: cellY(1), blink: cellY(2), hit: cellY(3), cast: cellY(4), attack: cellY(5), dead: cellY(6), happy: cellY(7) });
function setCell(tex, i) {
  const col = i % FACE.COLS, row = Math.floor(i / FACE.COLS);
  tex.offset.set((col * (FACE.CW + 2 * FACE.PAD) + FACE.PAD) / FACE.TW, 1 - (row * (FACE.CH + 2 * FACE.PAD) + FACE.PAD + FACE.CH) / FACE.TH);
}
// expression state on a parts object; tex = the hero's face texture clone
export function initFace(parts, tex, seed = 0) {
  const F = parts.faceS = { tex, cur: -1, expr: 'neutral', until: 0, req: null, reqHold: 0, next: -1, lastT: -1, blinkAt: -9, seed: (Math.abs(seed * 7919) % 997) / 997 };
  parts.setExpr = (name, hold) => { if (!(name in CELL)) return; F.req = name; F.reqHold = hold ?? HOLD[name]; };
  parts.exprNames = EXPRS; parts.faceRows = FACE_ROWS;
  setFaceCell(F, 0);
}
function setFaceCell(F, i) { F.cur = i; setCell(F.tex, i); } // set every frame (cheap) so nothing else can leave a stale row
// st: animate() state. Game-state expressions (dead > hit > attack/cast) override hook-set ones; blink runs underneath.
export function faceUpdate(parts, st, t) {
  const F = parts.faceS; if (!F) return;
  if (t < F.lastT || t - F.lastT > 8 || F.next < 0) { F.next = t + 1.6 + F.seed * 2.5; if (F.until !== Infinity) F.until = 0; } // new/jumped clock (portraits, viewers): no blink straight away
  F.lastT = t;
  if (F.req) { F.expr = F.req; F.until = t + F.reqHold; F.req = null; }
  // parts.expr (set per frame by the movement code: 'dead'|'hit'|'cast'|'attack'|'blink'|null) wins; else derive from st
  const pe = parts.expr === 'idle' ? 'neutral' : parts.expr;
  let e = pe && pe in CELL ? pe : st.dead ? 'dead' : st.hit > 0.25 ? 'hit' : st.atk > 0.12 && st.atk < 0.85 ? (st.cast ? 'cast' : 'attack') : null;
  if (!e && F.until > t) e = F.expr;
  if (!e || e === 'neutral' || e === 'cast') { // auto-blink: half -> closed -> half over ~0.16 s, every 3-6 s, sometimes twice
    if (t >= F.next) { F.blinkAt = t; F.seed = (F.seed * 9301 + 0.4927) % 1; F.next = t + 3 + F.seed * 3; if (F.seed < 0.18) F.next = t + 0.32; }
    const b = t - F.blinkAt;
    if (!st.noBlink && b >= 0 && b < 0.17) e = b < 0.04 || b > 0.12 ? 'half' : 'blink';
  }
  setFaceCell(F, CELL[e || 'neutral']);
}

// ---------------- painting ----------------
function drawFace(x, o, ex) {
  const K = FACE.K, q = K / 232, fx = (a) => FACE.CW / 2 + a * K, fy = (th) => (th - FACE.th0) * K;
  const dark = lum(o.skin) < 0.5, fem = o.fem;
  x.lineCap = 'round'; x.lineJoin = 'round';
  // soft hair shadow on the forehead (shows between the bang locks)
  { const g = x.createLinearGradient(0, 0, 0, fy(1.3)); g.addColorStop(0, rgba(o.skin, dark ? 0.55 : 0.5, dark ? 0.55 : 0.72)); g.addColorStop(1, rgba(o.skin, 0, 0.72)); x.fillStyle = g; x.fillRect(0, 0, FACE.CW, fy(1.3)); }
  // blush
  const happy = ex === 'happy', hit = ex === 'hit';
  for (const s of [-1, 1]) {
    const bx = fx(s * 0.47), by = fy(1.92), a = happy ? 0.85 : 0.6;
    const rg = x.createRadialGradient(bx, by, 0, bx, by, 40 * q); rg.addColorStop(0, dark ? `rgba(255,90,110,${a})` : `rgba(255,120,135,${a})`); rg.addColorStop(1, 'rgba(255,110,125,0)');
    x.save(); x.translate(bx, by); x.scale(1, 0.5); x.translate(-bx, -by); x.fillStyle = rg; x.beginPath(); x.arc(bx, by, 40 * q, 0, 7); x.fill(); x.restore();
    x.strokeStyle = dark ? 'rgba(255,200,210,0.7)' : 'rgba(225,80,95,0.5)'; x.lineWidth = 2 * q;
    for (let i = -1; i <= 1; i++) { x.beginPath(); x.moveTo(bx + (i * 9 + 4) * q, by - 6 * q); x.lineTo(bx + (i * 9 - 3) * q, by + 6 * q); x.stroke(); }
  }
  if (o.warpaint) for (const s of [-1, 1]) { x.fillStyle = o.warpaint === 2 ? 'rgba(120,60,200,0.88)' : 'rgba(200,30,30,0.88)'; for (let k = 0; k < 2; k++) { const bx = fx(s * (0.36 + k * 0.1)), by = fy(1.88); x.beginPath(); x.moveTo(bx - 4 * q, by - 10 * q); x.lineTo(bx + 4 * q, by - 10 * q); x.lineTo(bx + 1 * q, by + 22 * q); x.closePath(); x.fill(); } }
  // nose: tiny shade + highlight dot
  x.fillStyle = dark ? 'rgba(30,10,8,0.5)' : 'rgba(180,100,85,0.6)'; x.beginPath(); x.ellipse(fx(0.012), fy(1.875), 3 * q, 4.5 * q, -0.3, 0, 7); x.fill();
  x.fillStyle = 'rgba(255,255,255,0.35)'; x.beginPath(); x.arc(fx(-0.01), fy(1.86), 1.6 * q, 0, 7); x.fill();
  drawMouth(x, o, ex, fx(0), fy(2.075), q * (ex === 'attack' || ex === 'happy' || ex === 'hit' ? 2.0 : ex === 'cast' || ex === 'dead' ? 1.7 : 1.45), dark);
  for (const s of [-1, 1]) drawBrow(x, o, ex, s, fx(s * 0.38), fy(fem ? 1.205 : 1.235), q, dark);
  for (const s of [-1, 1]) drawEye(x, o, ex, s, fx(s * 0.37), fy(1.585) + (fem ? 0 : 4 * q), q, dark);
  if (hit) { const dx = fx(0.6), dy = fy(1.3); x.fillStyle = 'rgba(150,210,255,0.9)'; x.strokeStyle = 'rgba(60,120,200,0.9)'; x.lineWidth = 2 * q; x.beginPath(); x.moveTo(dx, dy - 14 * q); x.quadraticCurveTo(dx + 9 * q, dy + 2 * q, dx, dy + 6 * q); x.quadraticCurveTo(dx - 9 * q, dy + 2 * q, dx, dy - 14 * q); x.fill(); x.stroke(); }
}
const INK = '#24141a';
function drawBrow(x, o, ex, s, bx, by, q, dark) {
  const sh = o.eye, fem = o.fem;
  // inner end (toward the nose = -s) and outer end, plus arch height; per expression
  let yi = 2, yo = 0, arch = -8;
  if (sh === 'sharp') { yi = 6; yo = -6; arch = -3; } else if (sh === 'soft') { yi = -2; yo = 5; arch = -9; } else if (sh === 'cat') { yi = 5; yo = -4; arch = -5; }
  if (ex === 'attack') { yi = 20; yo = -10; arch = 0; } else if (ex === 'cast') { yi = 10; yo = -2; arch = -2; } else if (ex === 'hit' || ex === 'dead') { yi = -14; yo = 8; arch = -4; } else if (ex === 'happy') { yi = -6; yo = -4; arch = -11; }
  const L0 = 30 * q, L1 = 34 * q, w0 = (fem ? 5.5 : 9) * q, w1 = (fem ? 1.6 : 3.2) * q;
  const P0 = [bx - s * L0, by + yi * q], P3 = [bx + s * L1, by + yo * q], P1 = [bx - s * L0 * 0.3, by + (arch + yi * 0.5) * q], P2 = [bx + s * L1 * 0.4, by + (arch + yo * 0.6) * q];
  x.fillStyle = css(o.brow, dark ? 0.5 : lum(o.brow) > 0.6 ? 0.62 : 0.72);
  const N = 12, top = [], bot = [];
  for (let i = 0; i <= N; i++) { const t = i / N, p = bz(P0, P1, P2, P3, t), w = w0 + (w1 - w0) * t; top.push([p[0], p[1] - w * 0.55]); bot.push([p[0], p[1] + w * 0.45]); }
  x.beginPath(); x.moveTo(...top[0]); for (const p of top) x.lineTo(...p); for (let i = bot.length - 1; i >= 0; i--) x.lineTo(...bot[i]); x.closePath(); x.fill();
  if (ex === 'attack' && !fem) { x.strokeStyle = x.fillStyle; x.lineWidth = 2 * q; } // (kept simple)
}
function drawEye(x, o, ex, s, cx, cy, q, dark) {
  const fem = o.fem, sh = o.eye;
  const sharp = sh === 'sharp', soft = sh === 'soft', cat = sh === 'cat';
  const hw = (fem ? 49 : 46) * q, hh = (fem ? 62 : 50) * q * (sharp ? 0.84 : 1);
  const lw = fem ? 1 : 0.75;
  x.strokeStyle = INK; x.fillStyle = INK;
  if (ex === 'hit') { // > <  (tips point at the nose)
    x.lineWidth = 8 * q; x.beginPath(); x.moveTo(cx + s * hw * 0.55, cy - 24 * q); x.lineTo(cx - s * hw * 0.5, cy + 2 * q); x.lineTo(cx + s * hw * 0.55, cy + 26 * q); x.stroke(); return;
  }
  if (ex === 'dead') { x.lineWidth = 7 * q; const r = hw * 0.5; x.beginPath(); x.moveTo(cx - r, cy - r); x.lineTo(cx + r, cy + r); x.moveTo(cx + r, cy - r); x.lineTo(cx - r, cy + r); x.stroke(); return; }
  if (ex === 'happy') { // ^ ^
    x.lineWidth = 7.5 * q; x.beginPath(); x.moveTo(cx - hw * 0.75, cy + 14 * q); x.quadraticCurveTo(cx, cy - 30 * q, cx + hw * 0.75, cy + 14 * q); x.stroke();
    if (fem) { x.lineWidth = 3.5 * q; x.beginPath(); x.moveTo(cx + s * hw * 0.72, cy + 8 * q); x.lineTo(cx + s * hw * 1.0, cy - 2 * q); x.stroke(); }
    return;
  }
  if (ex === 'blink') { // closed: soft downward lash arc + outer flick
    x.lineWidth = 6.5 * q; x.beginPath(); x.moveTo(cx - s * hw * 0.92, cy + 10 * q); x.quadraticCurveTo(cx, cy + 30 * q, cx + s * hw, cy + 8 * q); x.stroke();
    x.lineWidth = 3 * q; x.beginPath(); x.moveTo(cx + s * hw, cy + 8 * q); x.lineTo(cx + s * (hw + (fem ? 11 : 6) * q), cy + (fem ? -1 : 3) * q); x.stroke();
    if (fem) { x.beginPath(); x.moveTo(cx + s * hw * 0.55, cy + 22 * q); x.lineTo(cx + s * hw * 0.66, cy + 32 * q); x.stroke(); }
    return;
  }
  // open eye family: neutral / half / cast / attack. Upper lid = cubic inner corner -> outer corner, lowered by lid factors.
  const inner = [cx - s * hw * 0.94, cy + (sharp ? 8 : 12) * q], outer = [cx + s * hw, cy + (soft ? 16 : sharp ? -10 : cat ? -14 : 4) * q];
  const top = cy - hh, bot = cy + hh * 0.8;
  let lidI = 0, lidO = 0; // 0 open .. 1 shut (inner / outer half)
  if (ex === 'half') { lidI = 0.58; lidO = 0.58; } else if (ex === 'cast') { lidI = 0.46; lidO = 0.4; } else if (ex === 'attack') { lidI = 0.72; lidO = 0.22; }
  const c1 = [inner[0] + s * hw * 0.12, top + (cat ? 14 : sharp ? 12 : 2) * q], c2 = [outer[0] - s * hw * (cat ? 0.12 : 0.3), top + (cat ? -2 : sharp ? 2 : -2) * q];
  c1[1] += (inner[1] - c1[1]) * lidI; c2[1] += (outer[1] - c2[1]) * lidO;
  const lc1 = [outer[0] - s * 6 * q, bot - 4 * q], lc2 = [inner[0] + s * hw * 0.3, bot + 4 * q];
  const shape = () => { x.beginPath(); x.moveTo(...inner); x.bezierCurveTo(...c1, ...c2, ...outer); x.bezierCurveTo(...lc1, ...lc2, ...inner); x.closePath(); };
  x.save(); shape(); x.clip();
  x.fillStyle = '#fbfbff'; x.fillRect(cx - hw * 1.4, top - 10 * q, hw * 2.8, hh * 2 + 20 * q);
  // iris
  const fierce = ex === 'attack', irx = hw * (fem ? 0.64 : 0.6) * (fierce ? 0.9 : 1), iry = hh * 0.8 * (fierce ? 0.88 : 1), icx = cx + s * 1.5 * q, icy = cy + hh * 0.1;
  const ig = x.createLinearGradient(0, icy - iry, 0, icy + iry);
  ig.addColorStop(0, css(o.iris, 0.22)); ig.addColorStop(0.38, css(o.iris, 0.8)); ig.addColorStop(0.75, css(lighten(o.iris, 0.25))); ig.addColorStop(1, css(lighten(o.iris, 0.6)));
  x.fillStyle = ig; x.beginPath(); x.ellipse(icx, icy, irx, iry, 0, 0, 7); x.fill();
  x.strokeStyle = rgba(lighten(o.iris, 0.5), 0.22); x.lineWidth = 1.4 * q; // fine radial fibres
  for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; x.beginPath(); x.moveTo(icx + Math.cos(a) * irx * 0.42, icy + Math.sin(a) * iry * 0.42); x.lineTo(icx + Math.cos(a) * irx * 0.86, icy + Math.sin(a) * iry * 0.86); x.stroke(); }
  x.fillStyle = css(o.iris, 0.13); x.beginPath(); x.ellipse(icx, icy - iry * 0.06, irx * (fierce ? 0.3 : 0.42), iry * (fierce ? 0.36 : 0.48), 0, 0, 7); x.fill(); // pupil
  x.fillStyle = rgba(lighten(o.iris, 0.7), 0.7); x.beginPath(); x.ellipse(icx, icy + iry * 0.66, irx * 0.62, iry * 0.17, 0, 0, 7); x.fill(); // lower glow crescent
  x.strokeStyle = css(o.iris, 0.25); x.lineWidth = 3 * q; x.beginPath(); x.ellipse(icx, icy, irx, iry, 0, 0, 7); x.stroke();
  // lid shadow over sclera + iris top
  const sg = x.createLinearGradient(0, top, 0, cy); sg.addColorStop(0, 'rgba(70,60,110,0.55)'); sg.addColorStop(0.55, 'rgba(90,90,150,0.18)'); sg.addColorStop(1, 'rgba(90,90,150,0)');
  x.fillStyle = sg; x.fillRect(cx - hw * 1.4, top - 10 * q, hw * 2.8, hh + 10 * q);
  // two highlights, same light side on both eyes (upper viewer-left, small lower-right)
  x.fillStyle = '#fff';
  x.beginPath(); x.ellipse(icx - irx * 0.36, icy - iry * 0.4, irx * 0.32, iry * 0.25, -0.5, 0, 7); x.fill();
  x.beginPath(); x.arc(icx + irx * 0.38, icy + iry * 0.32, irx * 0.14, 0, 7); x.fill();
  if (ex === 'cast') { // focused: a glinting four-point star in each iris
    const gx = icx + irx * 0.05, gy = icy + iry * 0.12, R = irx * 0.55; x.fillStyle = rgba(lighten(o.iris, 0.85), 0.95);
    x.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i % 2 ? R * 0.22 : R; x.lineTo(gx + Math.sin(a) * r, gy - Math.cos(a) * r); } x.closePath(); x.fill(); }
  x.restore();
  // upper lash line: thick tapered band along the lid, heavier at the outer corner, winged for female faces
  const N = 16, up = [], dn = [], P0 = inner, P3 = outer;
  for (let i = 0; i <= N; i++) { const t = i / N, p = bz(P0, c1, c2, P3, t), th = (2.5 + (fem ? 7.5 : 5.5) * Math.pow(t, 1.3)) * q * (0.75 + 0.25 * lw); up.push([p[0], p[1] - th]); dn.push([p[0], p[1] + 1.8 * q]); }
  x.fillStyle = INK; x.beginPath(); x.moveTo(...up[0]);
  for (const p of up) x.lineTo(...p);
  x.lineTo(outer[0] + s * (fem ? 11 : 4) * q, outer[1] - (fem ? 9 : 3) * q); x.lineTo(outer[0] + s * 1 * q, outer[1] + 4 * q);
  for (let i = dn.length - 1; i >= 0; i--) x.lineTo(...dn[i]); x.closePath(); x.fill();
  if (fem) { x.strokeStyle = INK; x.lineWidth = 3 * q; for (let i = 0; i < 2; i++) { const p = bz(P0, c1, c2, P3, 0.72 + i * 0.13); x.beginPath(); x.moveTo(p[0], p[1] - 6 * q); x.lineTo(p[0] + s * 7 * q, p[1] - 15 * q); x.stroke(); } }
  // crease above the lid (depth), lower lash (outer half)
  x.strokeStyle = dark ? 'rgba(20,8,6,0.45)' : 'rgba(150,80,70,0.4)'; x.lineWidth = 2 * q; x.beginPath();
  for (let i = 0; i <= 8; i++) { const p = bz(P0, c1, c2, P3, 0.28 + i * 0.07); i ? x.lineTo(p[0], p[1] - 13 * q) : x.moveTo(p[0], p[1] - 13 * q); } x.stroke();
  x.strokeStyle = 'rgba(40,20,26,0.85)'; x.lineWidth = 2.6 * q; x.beginPath(); x.moveTo(outer[0] - s * 3 * q, outer[1] + 6 * q); x.bezierCurveTo(lc1[0], lc1[1] + 1 * q, cx + s * hw * 0.2, bot + 2 * q, cx - s * hw * 0.25, bot - 1 * q); x.stroke();
  if (fem) { x.lineWidth = 2 * q; x.beginPath(); x.moveTo(cx + s * hw * 0.55, bot - 3 * q); x.lineTo(cx + s * hw * 0.62, bot + 5 * q); x.stroke(); }
}
function drawMouth(x, o, ex, mx, my, q, dark) {
  const ink = dark ? '#2a0a0a' : '#5a2020', inside = '#7a2228', tongue = '#e86a6a';
  x.strokeStyle = ink; x.lineWidth = 3.4 * q;
  const fillOpen = (pts) => { x.fillStyle = inside; x.beginPath(); pts(); x.fill(); x.stroke(); };
  const m = ex === 'attack' ? 'shout' : ex === 'happy' ? 'grin' : ex === 'hit' ? 'grit' : ex === 'dead' ? 'dead' : ex === 'cast' ? 'murmur' : o.mouth;
  if (m === 'shout') { fillOpen(() => { x.moveTo(mx - 17 * q, my - 4 * q); x.lineTo(mx + 17 * q, my - 4 * q); x.quadraticCurveTo(mx + 13 * q, my + 20 * q, mx, my + 20 * q); x.quadraticCurveTo(mx - 13 * q, my + 20 * q, mx - 17 * q, my - 4 * q); }); x.fillStyle = '#fff'; x.fillRect(mx - 13 * q, my - 3 * q, 26 * q, 5 * q); x.fillStyle = tongue; x.beginPath(); x.ellipse(mx, my + 14 * q, 8 * q, 4 * q, 0, 0, 7); x.fill(); }
  else if (m === 'grin') { fillOpen(() => { x.moveTo(mx - 18 * q, my - 5 * q); x.quadraticCurveTo(mx, my - 1 * q, mx + 18 * q, my - 5 * q); x.quadraticCurveTo(mx + 12 * q, my + 18 * q, mx, my + 18 * q); x.quadraticCurveTo(mx - 12 * q, my + 18 * q, mx - 18 * q, my - 5 * q); }); x.fillStyle = tongue; x.beginPath(); x.ellipse(mx, my + 11 * q, 9 * q, 5.5 * q, 0, 0, 7); x.fill(); }
  else if (m === 'grit') { x.beginPath(); x.moveTo(mx - 15 * q, my + 3 * q); for (let i = 1; i <= 4; i++) x.quadraticCurveTo(mx + (-15 + i * 7.5 - 3.75) * q, my + (i % 2 ? -5 : 9) * q, mx + (-15 + i * 7.5) * q, my + 3 * q); x.stroke(); }
  else if (m === 'dead') { fillOpen(() => { x.ellipse(mx, my + 3 * q, 7 * q, 5 * q, 0.2, 0, 7); }); }
  else if (m === 'murmur') { fillOpen(() => { x.ellipse(mx, my + 2 * q, 5 * q, 4.5 * q, 0, 0, 7); }); }
  else if (m === 'open') { fillOpen(() => { x.moveTo(mx - 15 * q, my - 4 * q); x.quadraticCurveTo(mx, my - 1 * q, mx + 15 * q, my - 4 * q); x.quadraticCurveTo(mx + 10 * q, my + 15 * q, mx, my + 15 * q); x.quadraticCurveTo(mx - 10 * q, my + 15 * q, mx - 15 * q, my - 4 * q); }); x.fillStyle = tongue; x.beginPath(); x.ellipse(mx, my + 9 * q, 7.5 * q, 4.5 * q, 0, 0, 7); x.fill(); }
  else if (m === 'cat') { x.beginPath(); x.moveTo(mx - 14 * q, my - 2 * q); x.quadraticCurveTo(mx - 7 * q, my + 8 * q, mx, my); x.quadraticCurveTo(mx + 7 * q, my + 8 * q, mx + 14 * q, my - 2 * q); x.stroke(); }
  else if (m === 'flat') { x.beginPath(); x.moveTo(mx - 10 * q, my + 2 * q); x.quadraticCurveTo(mx, my, mx + 12 * q, my - 1 * q); x.stroke(); }
  else if (m === 'o') { fillOpen(() => { x.ellipse(mx, my + 2 * q, 6 * q, 7 * q, 0, 0, 7); }); }
  else { x.beginPath(); x.moveTo(mx - 13 * q, my - 3 * q); x.quadraticCurveTo(mx, my + 9 * q, mx + 13 * q, my - 3 * q); x.stroke(); }
}
