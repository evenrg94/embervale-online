// Embervale Online — painted parchment map (Local zone map + World map). Used by ui.js (Map panel).
// Local map: top-down orthographic render of the zone through the game's own renderer (cached per zone), parchment-toned,
// with NPC role icons, portals, quest markers, monster camps, player arrow; pinch/wheel zoom, drag pan, tap to walk.
import * as THREE from 'three';
import * as D from './data.js';
import { state as G } from './items.js';
import { glyphURL, crestURL, itemIconURL } from './icons.js';
const raidCd = (zone) => { const Z = D.ZONES[zone]; if (!Z || ((Z.kind !== 'raid' || Z.colosseum) && zone !== 'caldera')) return null; try { const S = G.raid?.schedule?.(); if (!S) return null; const f = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), mi = Math.floor(s % 3600 / 60); return h ? `${h}:${String(mi).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${mi}:${String(s % 60).padStart(2, '0')}`; }; return S.up ? { up: true, text: S.secsLeft > 0 ? `🐉 Awake · ${f(S.secsLeft)} left` : '🐉 Awake until slain' } : { up: false, text: `🐉 Wakes in ${f(S.secsToNext)}` }; } catch { return null; } };
const raidGs = (zone) => { const Z = D.ZONES[zone]; if (!Z || ((Z.kind !== 'raid' || Z.colosseum) && zone !== 'caldera') || !G.raid?.recommendedGS) return ''; try { const rec = G.raid.recommendedGS(), gs = G.gearScore?.() ?? 0; return ` · <span class="req ${gs < rec * 0.8 ? 'bad' : ''}">Recommended gear score ${rec} (yours ${gs})</span>`; } catch { return ''; } };
const rcdHtml = (zone) => { const c = raidCd(zone); return c ? `<span class="rcd ${c.up ? 'up' : ''}" data-rcd="${zone}">${c.text}</span>` : ''; };
let rcdTimer = 0;
function rcdStart() { clearInterval(rcdTimer); rcdTimer = setInterval(() => { const els = document.querySelectorAll('[data-rcd]'); if (!els.length) { clearInterval(rcdTimer); return; } els.forEach((e) => { const c = raidCd(e.dataset.rcd); if (c) { e.textContent = c.text; e.classList.toggle('up', c.up); } }); }, 1000); }

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const imgs = new Map();
const img = (url) => { if (!url) return null; let i = imgs.get(url); if (!i) { i = new Image(); i.src = url; imgs.set(url, i); } return i; };
const S2L = (() => { const t = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) { const c = i / 255; t[i] = Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); } return t; })();

// ---------- zone extents (world units) ----------
function extent(Z) {
  if (Z.kind === 'dungeon' && Z.rooms) {
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9; Z.rooms.forEach(([x, z, r]) => { a = Math.min(a, x - r); b = Math.max(b, x + r); c = Math.min(c, z - r); d = Math.max(d, z + r); });
    const cx = (a + b) / 2, cz = (c + d) / 2, size = Math.max(b - a, d - c) + 16; return { cx, cz, size };
  }
  return { cx: 0, cz: 0, size: Z.size || 200 };
}

// ---------- terrain bake (once per zone) ----------
const bakes = new Map();
function bakeZone(key) {
  if (bakes.has(key)) return bakes.get(key);
  const Z = D.ZONES[key], r = G.renderer, scene = G.p?.mesh?.parent;
  let out = null;
  if (r && scene && G.s?.zone === key) {
    try {
      const { cx, cz, size } = extent(Z), N = 768;
      const cam = new THREE.OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 1, 600);
      cam.position.set(cx, 300, cz); cam.up.set(0, 0, -1); cam.lookAt(cx, 0, cz);
      const hidden = [];
      const hide = (o) => { if (o && o.visible) { o.visible = false; hidden.push(o); } };
      (G.ents || []).forEach((e) => hide(e.mesh)); hide(G.p.mesh); scene.traverse((o) => { if (o.isSprite || o.isPoints) hide(o); });
      const fog = scene.fog; scene.fog = null;
      const rt = new THREE.WebGLRenderTarget(N, N, { depthBuffer: true });
      const prev = r.getRenderTarget(), sm = r.shadowMap.enabled;
      r.shadowMap.enabled = false; r.setRenderTarget(rt); r.clear(); r.render(scene, cam);
      const buf = new Uint8Array(N * N * 4); r.readRenderTargetPixels(rt, 0, 0, N, N, buf);
      r.setRenderTarget(prev); r.shadowMap.enabled = sm; rt.dispose(); scene.fog = fog; hidden.forEach((o) => { o.visible = true; });
      const c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d'), id = x.createImageData(N, N);
      let sum = 0; for (let k = 0; k < buf.length; k += 16) sum += S2L[buf[k]] * 0.3 + S2L[buf[k + 1]] * 0.59 + S2L[buf[k + 2]] * 0.11;
      const gain = Math.max(1, Math.min(3.2, 135 / Math.max(1, sum / (buf.length / 16))));
      for (let y = 0; y < N; y++) for (let i = 0; i < N; i++) {
        const si = ((N - 1 - y) * N + i) * 4, di = (y * N + i) * 4;
        // parchment grade: lift + warm tint, slight desaturation
        const R = Math.min(255, S2L[buf[si]] * gain), Gc = Math.min(255, S2L[buf[si + 1]] * gain), B = Math.min(255, S2L[buf[si + 2]] * gain), l = (R * 0.3 + Gc * 0.59 + B * 0.11);
        id.data[di] = Math.min(255, (R * 0.55 + l * 0.45) * 0.78 + 58); id.data[di + 1] = Math.min(255, (Gc * 0.55 + l * 0.45) * 0.76 + 46); id.data[di + 2] = Math.min(255, (B * 0.55 + l * 0.45) * 0.64 + 24); id.data[di + 3] = 255;
      }
      x.putImageData(id, 0, 0);
      // ink edge pass: darken high-contrast edges for a drawn look
      x.globalCompositeOperation = 'multiply'; x.filter = 'blur(0.6px) contrast(1.15)'; x.drawImage(c, 0, 0); x.filter = 'none'; x.globalCompositeOperation = 'source-over';
      out = c;
    } catch (e) { console.warn('map bake failed', e); out = null; }
  }
  if (!out) out = stylized(key);
  bakes.set(key, out); return out;
}
// fallback: stylised map from zone data (used for zones you are not in / no renderer)
function stylized(key) {
  const Z = D.ZONES[key], N = 768, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d');
  const { cx, cz, size } = extent(Z), sc = N / size, to = (wx, wz) => [(wx - cx) * sc + N / 2, (wz - cz) * sc + N / 2];
  const g = Z.ground ? '#' + Z.ground[0].toString(16).padStart(6, '0') : '#7a8a5a';
  x.fillStyle = '#d8c49a'; x.fillRect(0, 0, N, N); x.globalAlpha = 0.45; x.fillStyle = g; x.fillRect(0, 0, N, N); x.globalAlpha = 1;
  if (Z.rooms) { x.strokeStyle = '#8a6a44'; x.lineWidth = 6 * sc; for (let i = 1; i < Z.rooms.length; i++) { x.beginPath(); x.moveTo(...to(Z.rooms[i - 1][0], Z.rooms[i - 1][1])); x.lineTo(...to(Z.rooms[i][0], Z.rooms[i][1])); x.stroke(); } x.fillStyle = '#b89a6a'; Z.rooms.forEach(([a, b, r]) => { x.beginPath(); x.arc(...to(a, b), r * sc, 0, 7); x.fill(); }); }
  return c;
}
// parchment frame texture (static)
let parch = null;
function parchment(N) {
  if (parch && parch.width === N) return parch;
  const c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d');
  const g = x.createRadialGradient(N / 2, N / 2, N * 0.35, N / 2, N / 2, N * 0.72); g.addColorStop(0, 'rgba(90,60,20,0)'); g.addColorStop(1, 'rgba(70,40,10,.38)');
  x.fillStyle = g; x.fillRect(0, 0, N, N);
  let s = 7; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? '60,40,10' : '255,240,200'},${rnd() * 0.06})`; x.fillRect(rnd() * N, rnd() * N, 1 + rnd() * 3, 1 + rnd() * 3); }
  parch = c; return c;
}

// ---------- markers ----------
const SVC_ICON = (n) => { const s = n.services || []; return s.includes('heal') ? glyphURL('heal') : s.includes('enhance') || s.includes('gear') ? glyphURL('anvil') : s.includes('storage') ? glyphURL('storage') : s.includes('jewels') ? itemIconURL({ type: 'gear', slot: 'ring', lvl: 15, rarity: 'white' }) : s.includes('travel') ? glyphURL('travel') : s.includes('honor') ? glyphURL('honor') : glyphURL('quests'); };
function markers(key) {
  const Z = D.ZONES[key], out = { npcs: [], portals: [], camps: [], quests: [] };
  (Z.npcs || []).forEach((n) => { const N = D.NPCS[n.id]; if (!N) return; const st = G.npcQuestState?.(n.id); out.npcs.push({ id: n.id, x: n.x, z: n.z, name: N.name, title: N.title, icon: SVC_ICON(N), q: st }); });
  const wp = G.world?.portals || [];
  (G.s?.zone === key && wp.length ? wp.map((p) => ({ to: p.to, label: p.label, x: p.pos.x, z: p.pos.z, lvl: p.lvl })) : (Z.portals || [])).forEach((p) => out.portals.push(p));
  (Z.spawns || []).forEach(([k, a, b, n, sx, sz, r]) => out.camps.push({ k, x: sx, z: sz, r, label: `${D.MONSTERS[k]?.name || k} ${a}-${b}` }));
  // quest objective areas for active quests
  Object.keys(G.s?.quests?.active || {}).forEach((qid) => {
    if (G.questForMe && !G.questForMe(qid)) return;
    const Q = D.QUESTS[qid]; if (!Q) return;
    Q.obj.forEach((o, i) => {
      const t = G.objText?.(qid, i); if (t?.done) return;
      const mk = o.t === 'kill' || o.t === 'boss' ? [o.m] : o.t === 'collect' ? o.from || [] : [];
      out.camps.forEach((c) => { if (mk.includes(c.k)) out.quests.push({ x: c.x, z: c.z, r: c.r, qid, name: Q.name }); });
    });
    if (G.questReady?.(qid)) { const d = G.questDest?.(qid); if (d && d.zone === key && !d.npc) out.quests.push({ x: d.x, z: d.z, r: 0, qid, name: Q.name, ready: true }); }
  });
  return out;
}

// ---------- local map view ----------
let V = null; // {key, cv, ctx, zoom, px, py, pin, sel, ptrs, raf}
export function localMapHtml() {
  return `<div class="mapwrap"><canvas id="mapcv"></canvas>
    <div class="maptools"><button class="mt" data-mz="1" aria-label="Zoom in">＋</button><button class="mt" data-mz="-1" aria-label="Zoom out">－</button><button class="mt" data-mz="0" aria-label="Center on me">◎</button><button class="mt ${legend ? 'on' : ''}" data-legend="1" aria-label="Legend">?</button></div>
    <div class="mapcard hidden" id="mapcard"></div>
    ${legend ? `<div class="maplegend"><span><img src="${glyphURL('travel')}">Portal</span><span><i class="lq">!</i>Quest</span><span><i class="lq ok">?</i>Turn in</span><span><i class="lc"></i>Monster camp</span><span><i class="lqa"></i>Quest area</span><span><i class="lp"></i>You</span></div>` : ''}
    <div class="maphint">Tap the map to walk there · pinch or scroll to zoom</div></div>`;
}
let legend = false;
export function mountLocalMap(onClose) {
  const key = G.s.zone, cv = document.getElementById('mapcv'); if (!cv) return;
  if (V?.raf) cancelAnimationFrame(V.raf);
  const keep = V && V.key === key ? { zoom: V.zoom, px: V.px, py: V.py, pin: V.pin } : null;
  const Z = D.ZONES[key], ex = extent(Z);
  V = { key, cv, ctx: cv.getContext('2d'), ex, base: bakeZone(key), mk: markers(key), zoom: keep?.zoom || 1, px: keep?.px ?? 0.5, py: keep?.py ?? 0.5, pin: keep?.pin || null, sel: null, ptrs: new Map(), onClose, hits: [] };
  if (!keep) { const [u, v] = w2n(G.p.pos.x, G.p.pos.z); V.zoom = Z.kind === 'town' ? 1.15 : 1.3; V.px = u; V.py = v; }
  clampView();
  // controls
  const wrap = cv.parentElement;
  wrap.querySelectorAll('[data-mz]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); const d = +b.dataset.mz; if (d) zoomAt(d > 0 ? 1.4 : 1 / 1.4); else { const [u, v] = w2n(G.p.pos.x, G.p.pos.z); V.px = u; V.py = v; clampView(); } }; });
  wrap.querySelector('[data-legend]').onclick = (e) => { e.stopPropagation(); legend = !legend; onClose?.('rerender'); };
  cv.onpointerdown = (e) => { cv.setPointerCapture?.(e.pointerId); V.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() }); if (V.ptrs.size === 2) { const [a, b] = [...V.ptrs.values()]; V.pinch = Math.hypot(a.x - b.x, a.y - b.y); } };
  cv.onpointermove = (e) => {
    const p = V.ptrs.get(e.pointerId); if (!p) return;
    const r = cv.getBoundingClientRect(), dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (V.ptrs.size === 2) { const [a, b] = [...V.ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (V.pinch) zoomAt(d / V.pinch); V.pinch = d; return; }
    const M = Math.max(r.width, r.height) * V.zoom; V.px -= dx / M; V.py -= dy / M; clampView();
  };
  const up = (e) => { const p = V.ptrs.get(e.pointerId); V.ptrs.delete(e.pointerId); if (V.ptrs.size < 2) V.pinch = 0; if (p && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 9 && performance.now() - p.t < 500 && V.ptrs.size === 0) tap(e); };
  cv.onpointerup = up; cv.onpointercancel = (e) => V.ptrs.delete(e.pointerId);
  cv.onwheel = (e) => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.18 : 1 / 1.18); };
  const loop = () => { if (!V || !cv.isConnected) { V && (V.raf = 0); return; } draw(); V.raf = requestAnimationFrame(loop); };
  V.raf = requestAnimationFrame(loop);
}
export function unmountMap() { if (V?.raf) cancelAnimationFrame(V.raf); if (V) V.raf = 0; }
const w2n = (x, z) => [(x - V.ex.cx) / V.ex.size + 0.5, (z - V.ex.cz) / V.ex.size + 0.5];
const n2w = (u, v) => [(u - 0.5) * V.ex.size + V.ex.cx, (v - 0.5) * V.ex.size + V.ex.cz];
function clampView() { V.zoom = Math.max(1, Math.min(6, V.zoom)); const r = V.cv.getBoundingClientRect(), M = Math.max(r.width, r.height) || 1, hx = Math.min(0.5, r.width / M / 2 / V.zoom), hy = Math.min(0.5, r.height / M / 2 / V.zoom); V.px = Math.max(hx, Math.min(1 - hx, V.px)); V.py = Math.max(hy, Math.min(1 - hy, V.py)); }
function zoomAt(f) { V.zoom *= f; clampView(); }
function view() { const cv = V.cv, r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(r.width * dpr), H = Math.round(r.height * dpr); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } return { W, H, dpr, S: Math.max(W, H) * V.zoom }; }
// normalized -> canvas px
const n2c = (u, v, vw) => [(u - V.px) * vw.S + vw.W / 2, (v - V.py) * vw.S + vw.H / 2];

function draw() {
  const vw = view(), x = V.ctx, { W, H, dpr, S } = vw;
  x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#c8b086'; x.fillRect(0, 0, W, H);
  const [ox, oy] = n2c(0, 0, vw);
  x.imageSmoothingQuality = 'high'; x.drawImage(V.base, ox, oy, S, S);
  const wsc = S / V.ex.size, at = (wx, wz) => n2c(...w2n(wx, wz), vw);
  V.hits = [];
  // monster camps
  V.mk.camps.forEach((c) => { const [a, b] = at(c.x, c.z); x.beginPath(); x.arc(a, b, c.r * wsc, 0, 7); x.fillStyle = 'rgba(170,40,20,.14)'; x.fill(); x.setLineDash([5 * dpr, 4 * dpr]); x.strokeStyle = 'rgba(120,30,10,.45)'; x.lineWidth = 1.5 * dpr; x.stroke(); x.setLineDash([]); });
  // quest areas
  const t = performance.now() / 1000;
  V.mk.quests.forEach((q) => { const [a, b] = at(q.x, q.z); if (q.r) { x.beginPath(); x.arc(a, b, q.r * wsc, 0, 7); x.fillStyle = 'rgba(255,200,60,.16)'; x.fill(); x.strokeStyle = `rgba(255,200,60,${0.6 + Math.sin(t * 3) * 0.25})`; x.lineWidth = 2.5 * dpr; x.stroke(); } qMark(x, a, b - (q.r ? 0 : 0), q.ready ? '?' : '!', q.ready, dpr); V.hits.push({ kind: 'quest', a, b, r: 14 * dpr, q }); });
  // portals
  V.mk.portals.forEach((p) => { const [a, b] = at(p.x, p.z); const g = x.createRadialGradient(a, b, 0, a, b, 22 * dpr); g.addColorStop(0, 'rgba(210,150,255,.9)'); g.addColorStop(1, 'rgba(160,80,255,0)'); x.fillStyle = g; x.beginPath(); x.arc(a, b, 22 * dpr, 0, 7); x.fill(); icon(x, glyphURL('travel'), a, b, 24 * dpr); V.hits.push({ kind: 'portal', a, b, r: 18 * dpr, p }); });
  // NPCs
  V.mk.npcs.forEach((n) => { const [a, b] = at(n.x, n.z); x.beginPath(); x.arc(a, b, 13 * dpr, 0, 7); x.fillStyle = '#2a1a10e0'; x.fill(); x.strokeStyle = '#e0b25a'; x.lineWidth = 2 * dpr; x.stroke(); icon(x, n.icon, a, b, 20 * dpr); if (n.q === 'avail' || n.q === 'ready') qMark(x, a + 10 * dpr, b - 14 * dpr, n.q === 'ready' ? '?' : '!', n.q === 'ready', dpr * 0.8); V.hits.push({ kind: 'npc', a, b, r: 18 * dpr, n }); });
  // labels with greedy collision avoidance (portals + NPCs + camps), selected item always labelled
  const fs = Math.round(11.5 * dpr);
  // reserved screen areas: zone banner (top centre), tool column (left), help pill (bottom), compass, quest/NPC/portal markers
  const boxes = [[W / 2 - 110 * dpr, 0, W / 2 + 110 * dpr, 40 * dpr], [0, 0, 56 * dpr, 230 * dpr], [W / 2 - 150 * dpr, H - 26 * dpr, W / 2 + 150 * dpr, H], [W - 76 * dpr, H - 86 * dpr, W, H]];
  V.hits.forEach((h) => boxes.push([h.a - h.r * 0.8, h.b - h.r * 0.8, h.a + h.r * 0.8, h.b + h.r * 0.8]));
  x.font = `800 ${fs}px "Nunito Sans", system-ui, sans-serif`; x.textBaseline = 'middle';
  const lab = (txt, a, b, col, force) => {
    const w = x.measureText(txt).width + 8 * dpr, h = fs + 4 * dpr, g = 16 * dpr;
    const hitAny = (bx) => boxes.some((o) => !(bx[2] < o[0] || bx[0] > o[2] || bx[3] < o[1] || bx[1] > o[3]));
    // try below, above, right, left of the anchor; skip the label if all collide (selected label always shows)
    let box = null;
    for (const [ox, oy] of [[-w / 2, g], [-w / 2, -g - h], [g, -h / 2], [-g - w, -h / 2]]) {
      let lx = Math.max(4, Math.min(W - w - 4, a + ox)), ly = Math.max(4, Math.min(H - h - 4, b + oy)); const bx = [lx, ly, lx + w, ly + h];
      if (force || !hitAny(bx)) { box = bx; break; }
    }
    if (!box) return;
    const [lx, ly] = box;
    boxes.push(box);
    x.fillStyle = 'rgba(36,22,10,.78)'; rrect(x, lx, ly, w, h, 5 * dpr); x.fill();
    x.fillStyle = col; x.textAlign = 'left'; x.fillText(txt, lx + 4 * dpr, ly + h / 2 + 0.5);
  };
  const sel = V.sel;
  if (sel) lab(sel.label, sel.a, sel.b, '#fff2c8', true);
  V.mk.portals.forEach((p) => { const [a, b] = at(p.x, p.z); lab('⇢ ' + p.label, a, b, '#e8d0ff'); });
  V.mk.npcs.forEach((n) => { const [a, b] = at(n.x, n.z); lab(V.zoom >= 1.6 ? n.name : n.title, a, b, '#ffe9a8'); });
  if (V.zoom >= 1.2) V.mk.camps.forEach((c) => { const [a, b] = at(c.x, c.z); lab(c.label, a, b - 16 * dpr, '#ffc0b0'); });
  // pin
  if (V.pin && V.pin.zone === V.key) { const [a, b] = at(V.pin.x, V.pin.z); x.fillStyle = '#d02a2a'; x.strokeStyle = '#2a0a06'; x.lineWidth = 2 * dpr; x.beginPath(); x.moveTo(a, b); x.bezierCurveTo(a - 10 * dpr, b - 14 * dpr, a - 8 * dpr, b - 26 * dpr, a, b - 26 * dpr); x.bezierCurveTo(a + 8 * dpr, b - 26 * dpr, a + 10 * dpr, b - 14 * dpr, a, b); x.fill(); x.stroke(); x.beginPath(); x.arc(a, b - 18 * dpr, 3.5 * dpr, 0, 7); x.fillStyle = '#fff'; x.fill(); }
  // player arrow (north-up map: canvas angle = PI - yaw)
  const [pa, pb] = at(G.p.pos.x, G.p.pos.z);
  x.save(); x.translate(pa, pb); x.rotate(Math.PI - (G.p.yaw || 0));
  x.beginPath(); x.arc(0, 0, 15 * dpr, 0, 7); x.fillStyle = 'rgba(80,190,255,.25)'; x.fill();
  x.beginPath(); x.moveTo(0, -13 * dpr); x.lineTo(9 * dpr, 9 * dpr); x.lineTo(0, 4 * dpr); x.lineTo(-9 * dpr, 9 * dpr); x.closePath(); x.fillStyle = '#9fe0ff'; x.strokeStyle = '#06202e'; x.lineWidth = 2.5 * dpr; x.fill(); x.stroke(); x.restore();
  // parchment overlay + compass + banner
  x.drawImage(parchment(Math.max(W, H)), 0, 0, W, H);
  compass(x, W - 40 * dpr, H - 46 * dpr, 28 * dpr);
  const zn = D.ZONES[V.key].name; x.font = `800 ${Math.round(15 * dpr)}px Cinzel, Georgia, serif`; const bw = x.measureText(zn).width + 44 * dpr, bh = 26 * dpr, bx = W / 2 - bw / 2, by = 8 * dpr;
  const bg = x.createLinearGradient(0, by, 0, by + bh); bg.addColorStop(0, '#ffe8a8'); bg.addColorStop(0.6, '#d09a3e'); bg.addColorStop(1, '#a06a24');
  x.fillStyle = bg; x.beginPath(); x.moveTo(bx, by); x.lineTo(bx + bw, by); x.lineTo(bx + bw - 10 * dpr, by + bh / 2); x.lineTo(bx + bw, by + bh); x.lineTo(bx, by + bh); x.lineTo(bx + 10 * dpr, by + bh / 2); x.closePath(); x.fill(); x.strokeStyle = '#5a3410'; x.lineWidth = 1.5 * dpr; x.stroke();
  x.fillStyle = '#2a1608'; x.textAlign = 'center'; x.fillText(zn, W / 2, by + bh / 2 + 1);
}
function rrect(x, X, Y, w, h, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }
function icon(x, url, a, b, s) { const i = img(url); if (i && i.complete && i.naturalWidth) x.drawImage(i, a - s / 2, b - s / 2, s, s); }
function qMark(x, a, b, ch, ok, dpr) { x.beginPath(); x.arc(a, b, 10 * dpr, 0, 7); const g = x.createRadialGradient(a - 3 * dpr, b - 3 * dpr, 1, a, b, 10 * dpr); g.addColorStop(0, ok ? '#e0ffd0' : '#fff2b0'); g.addColorStop(0.6, ok ? '#5ac84a' : '#f0b030'); g.addColorStop(1, ok ? '#1a6a10' : '#a0600a'); x.fillStyle = g; x.fill(); x.strokeStyle = '#3a1a00'; x.lineWidth = 1.5 * dpr; x.stroke(); x.fillStyle = '#2a1000'; x.font = `900 ${Math.round(13 * dpr)}px Cinzel, serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(ch, a, b + 1); }
function compass(x, a, b, r) {
  x.save(); x.translate(a, b); x.globalAlpha = 0.85;
  x.beginPath(); x.arc(0, 0, r, 0, 7); x.fillStyle = 'rgba(250,236,200,.7)'; x.fill(); x.strokeStyle = '#6a4418'; x.lineWidth = r / 14; x.stroke();
  for (let i = 0; i < 4; i++) { x.rotate(Math.PI / 2); x.beginPath(); x.moveTo(0, -r * 0.9); x.lineTo(r * 0.2, 0); x.lineTo(-r * 0.2, 0); x.closePath(); x.fillStyle = i === 3 ? '#b02a1a' : '#5a3a18'; x.fill(); }
  x.fillStyle = '#2a1608'; x.font = `900 ${Math.round(r * 0.42)}px Cinzel, serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('N', 0, -r * 1.25 + r * 0.05);
  x.restore();
}
function tap(e) {
  const r = V.cv.getBoundingClientRect(), vw = view(), cx = (e.clientX - r.left) * vw.dpr, cy = (e.clientY - r.top) * vw.dpr;
  const hit = V.hits.filter((h) => Math.hypot(h.a - cx, h.b - cy) < h.r).sort((p, q) => Math.hypot(p.a - cx, p.b - cy) - Math.hypot(q.a - cx, q.b - cy))[0];
  if (hit) {
    if (hit.kind === 'npc') { const n = hit.n; V.sel = { a: hit.a, b: hit.b, label: n.name }; card(`<b>${esc(n.name)}</b><small>${esc(n.title)}</small>`, [['Walk here', () => go({ zone: V.key, x: n.x, z: n.z, label: n.name, stopR: 3 })], ['Talk', () => go({ zone: V.key, x: n.x, z: n.z, npc: n.id, label: n.name })]]); }
    else if (hit.kind === 'portal') { const p = hit.p; V.sel = { a: hit.a, b: hit.b, label: p.label }; rcdStart(); card(`<b>⇢ ${esc(p.label)}</b>${rcdHtml(p.to)}<small>Portal${reqText(p.to, p.lvl)}${raidGs(p.to)}</small>`, [['Walk here', () => go({ zone: V.key, x: p.x, z: p.z, label: p.label, stopR: 1.5 })]]); }
    else if (hit.kind === 'quest') { const q = hit.q; card(`<b>${esc(q.name)}</b><small>${q.ready ? 'Ready to turn in' : 'Quest area'}</small>`, [['Go', () => { G.autoWalkQuest?.(q.qid); V.onClose?.('close'); }]]); }
    return;
  }
  const [u, v] = [V.px + (cx - vw.W / 2) / vw.S, V.py + (cy - vw.H / 2) / vw.S];
  if (u < 0 || u > 1 || v < 0 || v > 1) return;
  const [wx, wz] = n2w(u, v);
  if (G.world?.walkable && !G.world.walkable(wx, wz)) { G.toast?.("You can't walk there."); return; }
  V.pin = { zone: V.key, x: wx, z: wz }; V.sel = null; hideCard();
  const ok = G.walkToPoint ? G.walkToPoint(V.key, wx, wz) : G.autoWalkTo?.({ zone: V.key, x: wx, z: wz, stopR: 2, label: 'the waypoint' });
  if (ok === false) G.toast?.('No path there.');
}
function go(dest) { hideCard(); V.sel = null; const ok = G.autoWalkTo?.(dest); if (ok !== false) V.onClose?.('close'); }
function card(html, btns) {
  const c = document.getElementById('mapcard'); if (!c) return;
  c.innerHTML = `<div class="mci">${html}</div><div class="row">${btns.map(([l], i) => `<button class="btn ${i === btns.length - 1 ? 'pri' : ''} sm" data-mb="${i}">${l}</button>`).join('')}<button class="btn sm" data-mb="x">✕</button></div>`;
  c.classList.remove('hidden');
  c.querySelectorAll('[data-mb]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); if (b.dataset.mb === 'x') { hideCard(); V.sel = null; return; } btns[+b.dataset.mb][1](); }; });
}
function hideCard() { document.getElementById('mapcard')?.classList.add('hidden'); }

// "Requires Lv X" from the zone's gate (minLevel / gate.lvl) or the portal's recommended level
function reqText(zone, plvl, short) {
  const g = (G.zoneGate || G.zoneReq)?.(zone);
  if (g) {
    if (short) return g.ok === false ? `<span class="req bad wreq">🔒 ${g.minLevel && (G.s?.level || 1) < g.minLevel ? 'Lv ' + g.minLevel : ''}${g.quest && !g.quest.done ? ((G.s?.level || 1) < (g.minLevel || 0) ? ' + ' : '') + 'quest' : ''}</span>` : g.over ? '<span class="req wreq">⬇ low XP</span>' : '';
    const parts = [];
    if (g.minLevel) parts.push(`<span class="req ${g.ok === false && (G.s?.level || 1) < g.minLevel ? 'bad' : ''}">Requires Lv ${g.minLevel}+</span>`);
    if (g.quest) parts.push(`<span class="req ${g.quest.done ? '' : 'bad'}">${g.quest.done ? '✔' : '🔒'} Quest “${esc(g.quest.name)}”</span>`);
    if (g.over) parts.push(`<span class="req over">${esc(g.overNote || 'Over-levelled: reduced XP, no set drops')}</span>`);
    return parts.length ? ' · ' + parts.join(' · ') : '';
  }
  const Z = D.ZONES[zone] || {}, need = Z.minLevel ?? plvl ?? 0; if (!need) return '';
  const bad = (G.s?.level || 1) < need;
  return short ? (bad ? ` · <span class="req bad">🔒${need}+</span>` : '') : ` · <span class="req ${bad ? 'bad' : ''}">Recommended Lv ${need}+</span>`;
}
// ---------- world map ----------
const KIND_ICON = { raid: () => '', town: () => glyphURL('storage'), field: () => itemIconURL({ type: 'quest', key: 'twig' }), dungeon: () => glyphURL('lock'), pvp: () => glyphURL('honor') };
function worldGraph() {
  const keys = Object.keys(D.ZONES), edges = new Set(), adj = {};
  keys.forEach((k) => { adj[k] = new Set(); });
  keys.forEach((k) => {
    const Z = D.ZONES[k];
    (Z.portals || []).forEach((p) => { if (D.ZONES[p.to]) { adj[k].add(p.to); adj[p.to].add(k); edges.add([k, p.to].sort().join('|')); } });
    if (Z.exitTo && D.ZONES[Z.exitTo]) { adj[k].add(Z.exitTo); adj[Z.exitTo].add(k); edges.add([k, Z.exitTo].sort().join('|')); }
  });
  // layout: main chain by BFS depth along x; dungeons/pvp hang below/above their parent
  const pos = {}, depth = { town: 0 }, q = ['town'];
  while (q.length) { const k = q.shift(); adj[k].forEach((n) => { if (depth[n] == null) { depth[n] = depth[k] + (D.ZONES[n].kind === 'field' || D.ZONES[n].kind === 'town' ? 1 : 0); q.push(n); } }); }
  keys.forEach((k) => { const Z = D.ZONES[k], d = depth[k] ?? 0; if (Z.kind === 'town' || Z.kind === 'field') pos[k] = [Z.mapCol ?? d, 0]; }); // mapCol: fixed slot in story order (Lv60 lands)
  // side zones (dungeons/raids right, pvp left): each lane keeps its nodes at least SIDE_GAP steps apart so they never stack
  const SIDE_GAP = 0.9, lastRow = { '-1': -9, '1': -9 };
  keys.filter((k) => !pos[k]).map((k) => { const Z = D.ZONES[k], par = [...adj[k]].find((n) => pos[n]) || 'town'; return { k, off: Z.kind === 'pvp' ? -1 : 1, row: (pos[par] || [0])[0] }; })
    .sort((a, b) => a.row - b.row).forEach(({ k, off, row }) => { const r = Math.max(row, lastRow[off] + SIDE_GAP); lastRow[off] = r; pos[k] = [r, off]; });
  return { pos, edges: [...edges].map((e) => e.split('|')) };
}
export function worldMapHtml() {
  const { pos, edges } = worldGraph(), s = G.s;
  const xs = Object.values(pos).map((p) => p[0]), maxX = Math.max(...xs, 1);
  const tall = innerHeight > innerWidth * 1.1;
  // portrait: fixed 108 px per step (node + 2-line label + level line) and the map scrolls; landscape: spread across the width
  const STEP = 108, PAD = 58, H = PAD * 2 + maxX * STEP;
  const P = (k) => tall ? [50 + pos[k][1] * 31, (PAD + pos[k][0] * STEP) / H * 100] : [7 + pos[k][0] / maxX * 86, 38 + pos[k][1] * (pos[k][1] > 0 ? 28 : 24)];
  const svg = edges.map(([a, b]) => { const [x1, y1] = P(a), [x2, y2] = P(b), known = s.discovered.includes(a) && s.discovered.includes(b); return `<path d="M${x1} ${y1} Q${(x1 + x2) / 2 + (x1 === x2 ? 6 : 0)} ${(y1 + y2) / 2 + (y1 === y2 ? 6 : 0)} ${x2} ${y2}" class="${known ? 'k' : ''}"/>`; }).join('');
  const nodes = Object.entries(D.ZONES).map(([k, Z]) => {
    const [x, y] = P(k), known = s.discovered.includes(k), here = s.zone === k;
    return `<button class="wnode wk-${Z.kind} ${known ? '' : 'unk'} ${here ? 'here' : ''}" style="left:${x}%;top:${y}%" data-wz="${k}"><span class="wi">${Z.colosseum ? '🏛️' : Z.kind === 'raid' ? '🐉' : known ? `<img src="${KIND_ICON[Z.kind]?.() || ''}" alt="">` : '?'}</span><b>${known ? esc(Z.name) : '???'}</b><small>Lv ${Z.lvl}${Z.kind === 'dungeon' ? ' · Dungeon' : Z.kind === 'pvp' ? ' · PvP' : Z.kind === 'raid' ? ' · Raid' : Z.kind === 'town' ? ' · Town' : ''}</small>${reqText(k, 0, true)}${known || G.s.level >= 25 ? rcdHtml(k) : ''}${here ? '<i class="youhere">You</i>' : ''}</button>`;
  }).join('');
  const perScreen = Math.max(4, Math.floor((innerWidth - 60) / 130)), wide = !tall ? Math.max(100, Math.round((maxX + 1) / perScreen * 100)) : 100; // landscape: ~130 px per column so names never touch; scroll sideways
  const tallH = tall ? `height:${H}px;min-height:${H}px;flex:none;` : '';
  return `<div style="overflow:auto;-webkit-overflow-scrolling:touch;${tall ? 'max-height:calc(100vh - 230px);border-radius:10px' : ''}" class="wscroll"><div class="worldmap" style="${wide > 100 ? `width:${wide}%;` : ''}${tallH}"><svg viewBox="0 0 100 100" preserveAspectRatio="none" class="wroads">${svg}</svg>${nodes}<div class="mapcard hidden" id="wcard"></div></div></div>
    <p class="soft" style="font-size:12px;margin:6px 2px 0">Tap a place to travel there on foot. The Wayfinders (Odo in Thornwick, Sorrel in Solspire) can send you to places you have visited.</p>`;
}
// the travel NPC to walk to: Sorrel in Solspire while in the expansion (once Solspire is discovered), else Odo in Thornwick
function wayfinder() {
  const s = G.s, find = (z) => { const n = (D.ZONES[z]?.npcs || []).find((x) => D.NPCS[x.id]?.services?.includes('travel')); return n && s.discovered.includes(z) ? { zone: z, id: n.id } : null; };
  return (D.ZONES[s.zone]?.exp && find('solspire')) || find('town') || find('solspire');
}
export function mountWorldMap(onClose) {
  rcdStart();
  document.querySelectorAll('[data-wz]').forEach((b) => { b.onclick = (e) => {
    e.stopPropagation(); const k = b.dataset.wz, Z = D.ZONES[k], known = G.s.discovered.includes(k), c = document.getElementById('wcard');
    const sp = Z.kind === 'dungeon' && Z.rooms ? [Z.rooms[0][0], Z.rooms[0][1]] : Z.spawn || [0, 0];
    const canWay = known && Z.kind !== 'dungeon' && k !== G.s.zone && !!wayfinder();
    c.innerHTML = `<div class="mci"><b>${known ? esc(Z.name) : '???'}</b>${rcdHtml(k)}<small>Level ${Z.lvl}${reqText(k, 0)}${raidGs(k)} · ${{ raid: 'Raid arena · world boss', town: 'Town (safe)', field: 'Hunting grounds', dungeon: 'Dungeon · boss respawns every 15–20 min', pvp: 'PvP zone' }[Z.kind]}${k === G.s.zone ? ' · you are here' : ''}</small></div>
      <div class="row">${k !== G.s.zone ? '<button class="btn pri sm" data-wgo="walk">Travel (walk)</button>' : ''}${canWay ? '<button class="btn sm" data-wgo="way">Via Wayfinder</button>' : ''}<button class="btn sm" data-wgo="x">✕</button></div>`;
    c.classList.remove('hidden');
    c.querySelectorAll('[data-wgo]').forEach((x) => { x.onclick = (ev) => { ev.stopPropagation(); const m = x.dataset.wgo;
      if (m === 'x') { c.classList.add('hidden'); return; }
      let ok;
      if (m === 'walk') ok = G.walkToPoint ? G.walkToPoint(k, sp[0], sp[1]) : G.autoWalkTo?.({ zone: k, x: sp[0], z: sp[1], label: Z.name });
      else { const w = wayfinder(), t = w && (D.ZONES[w.zone].npcs || []).find((n) => n.id === w.id); ok = t ? G.autoWalkTo?.({ zone: w.zone, x: t.x, z: t.z, npc: w.id, label: D.NPCS[w.id]?.name || 'Wayfinder' }) : false; }
      if (ok !== false) onClose?.('close'); else G.toast?.('No route found.'); }; });
  }; });
}
