// Procedural 3D models built from primitives. No external art files.
import * as THREE from 'three';

// Cel-shaded (anime) materials. Metal stays glossy PBR. opts: {emissive, ei, opacity, metal, rough, flat, std}
const toonRamp = (() => { const d = new Uint8Array([90, 90, 90, 255, 170, 170, 170, 255, 235, 235, 235, 255, 255, 255, 255, 255]); const t = new THREE.DataTexture(d, 4, 1); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) {
    let m;
    if (opts.metal || opts.std) m = new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? (opts.metal ? 0.28 : 0.8), metalness: opts.metal ? 0.7 : 0, flatShading: !!opts.flat });
    else m = new THREE.MeshToonMaterial({ color, gradientMap: toonRamp });
    if (opts.opacity != null) { m.transparent = true; m.opacity = opts.opacity; }
    if (opts.emissive) { m.emissive = new THREE.Color(opts.emissive); m.emissiveIntensity = opts.ei ?? 0.8; }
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
export function addOutline(root) {
  const list = [];
  root.traverse((o) => { if (o.isMesh && !o.userData.noOutline && o.material !== outlineMat && !o.material.transparent && o.geometry.attributes.normal) { o.geometry.computeBoundingSphere(); if (o.geometry.boundingSphere.radius > 0.07) list.push(o); } });
  list.forEach((o) => { const h = new THREE.Mesh(o.geometry, outlineMat); h.userData.noOutline = true; h.castShadow = false; h.raycast = () => {}; o.add(h); });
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

// ---------- WEAPONS ----------
export function buildWeapon(type, color = 0xb0b8c0, glow) {
  const g = new THREE.Group();
  const metal = glow ? mat(color, { metal: true, emissive: glow, ei: 0.7 }) : mat(color, { metal: true });
  const gold = mat(0xd4a440, { metal: true, rough: 0.28 });
  const wood = mat(0x6d4c2f, { rough: 0.85 });
  const leather = mat(0x4a2e1c, { rough: 0.9 });
  if (type === 'sword') {
    const blade = new THREE.Shape(); blade.moveTo(-0.055, 0); blade.lineTo(0.055, 0); blade.lineTo(0.05, 0.95); blade.lineTo(0, 1.12); blade.lineTo(-0.05, 0.95); blade.closePath();
    const bg = new THREE.ExtrudeGeometry(blade, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2 }); bg.translate(0, 0, -0.0125);
    g.add(mesh(bg, metal, 0, 0.24, 0));
    g.add(mesh(G.box(0.012, 0.75, 0.05), mat(darken(color, 0.6), { metal: true }), 0, 0.62, 0)); // fuller
    g.add(mesh(G.rbox(0.42, 0.06, 0.1, 0.025), gold, 0, 0.22, 0));
    g.add(mesh(G.sph(0.04), gold, 0.22, 0.22, 0)); g.add(mesh(G.sph(0.04), gold, -0.22, 0.22, 0));
    g.add(mesh(G.cyl(0.035, 0.04, 0.24), leather, 0, 0.08, 0));
    g.add(mesh(G.sph(0.055), gold, 0, -0.06, 0));
  } else if (type === 'mace') {
    g.add(mesh(G.cyl(0.035, 0.045, 0.85), wood, 0, 0.35, 0));
    g.add(mesh(G.cyl(0.05, 0.05, 0.16), leather, 0, 0.05, 0));
    g.add(mesh(G.sph(0.15), metal, 0, 0.85, 0));
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; const f = mesh(G.box(0.04, 0.26, 0.13), metal, Math.cos(a) * 0.14, 0.85, Math.sin(a) * 0.14); f.rotation.y = -a; g.add(f); }
    g.add(mesh(G.cone(0.05, 0.14), gold, 0, 1.03, 0));
    put(g, mesh(G.tor(0.07, 0.018), gold, 0, 0.7, 0)).rotation.x = Math.PI / 2;
  } else if (type === 'bow') {
    const arc = new THREE.Mesh(G.tor(0.62, 0.032, 8, 28, Math.PI), wood);
    arc.rotation.z = Math.PI / 2; arc.position.set(0, 0.45, 0); arc.castShadow = true; g.add(arc);
    for (const y of [-0.17, 1.07]) g.add(mesh(G.sph(0.04), gold, 0, y, 0));
    g.add(mesh(G.cyl(0.05, 0.05, 0.22), leather, -0.62, 0.45, 0));
    g.add(mesh(G.cyl(0.005, 0.005, 1.24, 4), mat(0xeeeeee), 0, 0.45, 0));
    if (glow) g.add(mesh(G.sph(0.06), mat(glow, { emissive: glow, ei: 2 }), -0.62, 0.45, 0.06));
  } else if (type === 'staff') {
    g.add(mesh(G.cyl(0.03, 0.045, 1.7), wood, 0, 0.6, 0));
    for (let i = 0; i < 3; i++) put(g, mesh(G.tor(0.04, 0.012), gold, 0, 0.2 + i * 0.45, 0)).rotation.x = Math.PI / 2;
    for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; const p = mesh(G.cone(0.025, 0.32, 6), wood, Math.cos(a) * 0.09, 1.5, Math.sin(a) * 0.09); p.rotation.z = -Math.cos(a) * 0.35; p.rotation.x = Math.sin(a) * 0.35; g.add(p); }
    const orb = mat(glow || color, { emissive: glow || color, ei: 1.8, rough: 0.15 });
    g.add(mesh(G.ico(0.12, 1), orb, 0, 1.6, 0));
  } else if (type === 'blade') {
    g.add(mesh(G.box(0.08, 0.8, 0.025), metal, 0, 0.5, 0));
    g.add(mesh(G.box(0.22, 0.05, 0.07), metal, 0, 0.1, 0));
    g.add(mesh(G.cyl(0.03, 0.035, 0.2), leather, 0, 0.0, 0));
  }
  return g;
}

// ---------- HEADGEAR ----------
function headgear(type, color, trim) {
  const g = new THREE.Group();
  const isMetal = type === 'helm' || type === 'coif';
  const m = mat(color, isMetal ? { metal: true } : {}), t = mat(trim || darken(color), { metal: true, rough: 0.3 });
  if (type === 'helm') {
    g.add(mesh(G.sph(0.35, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), m, 0, 0.02, 0));
    g.add(mesh(G.cyl(0.355, 0.355, 0.08, 20), t, 0, -0.06, 0));
    g.add(mesh(G.box(0.07, 0.34, 0.06), t, 0, 0.02, 0.33)); // nose guard
    g.add(mesh(G.box(0.05, 0.1, 0.45), t, 0, 0.36, -0.02)); // crest base
    const plume = mesh(G.cap(0.06, 0.36, 8), mat(0xb02a2a), 0, 0.42, -0.1); plume.rotation.x = 1.3; g.add(plume);
    for (const s of [-1, 1]) g.add(mesh(G.box(0.05, 0.24, 0.2), m, s * 0.33, -0.16, 0.1));
  } else if (type === 'coif') {
    g.add(mesh(G.sph(0.345, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.6), m, 0, 0.03, -0.01));
    g.add(mesh(G.cyl(0.36, 0.42, 0.34, 20, 1, true), m, 0, -0.22, -0.02));
    put(g, mesh(G.tor(0.34, 0.03, 6, 24), t, 0, 0.05, 0)).rotation.x = Math.PI / 2;
    g.add(mesh(G.ico(0.06, 0), mat(0x4fa3ff, { emissive: 0x2a6aff, ei: 1 }), 0, 0.14, 0.33));
  } else if (type === 'hood') {
    g.add(mesh(G.sph(0.37, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.72), m, 0, 0.05, -0.05));
    const tip = mesh(G.cone(0.18, 0.45), m, 0, 0.12, -0.38); tip.rotation.x = -1.9; g.add(tip);
    put(g, mesh(G.tor(0.3, 0.035, 6, 20, Math.PI), mat(darken(color, 0.75)), 0, 0.02, 0.12)).rotation.x = -0.2;
  } else if (type === 'hat') {
    g.add(mesh(G.cyl(0.6, 0.62, 0.04, 28), m, 0, 0.16, 0));
    const c = mesh(G.cone(0.3, 0.8, 18), m, 0, 0.56, -0.04); c.rotation.x = -0.32; g.add(c);
    g.add(mesh(G.cyl(0.315, 0.315, 0.08, 20), t, 0, 0.21, 0));
    g.add(mesh(G.ico(0.05, 1), mat(0xffe28a, { emissive: 0xffc04a, ei: 1.5 }), 0, 0.23, 0.31));
  }
  return g;
}

// ---------- PAINTED TEXTURES (canvas, hand-painted look) ----------
const texStore = new Map();
function paint(key, w, h, fn) {
  if (texStore.has(key)) return texStore.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); fn(x, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = THREE.RepeatWrapping;
  texStore.set(key, t); return t;
}
const css = (hex, f = 1) => '#' + new THREE.Color(hex).multiplyScalar(f).getHexString();
// Cloth: soft vertical folds, painted hem band (bottom of canvas = bottom of mesh)
function clothTex(base, trim, hem = 0.1, pattern = true) {
  return paint(`cloth${base}${trim}${hem}${pattern}`, 256, 256, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(base, 1.08)); g.addColorStop(1, css(base, 0.82)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) { const gx = x.createLinearGradient(i * 16, 0, i * 16 + 16, 0); gx.addColorStop(0, 'rgba(0,0,0,0.10)'); gx.addColorStop(0.5, 'rgba(255,255,255,0.07)'); gx.addColorStop(1, 'rgba(0,0,0,0.10)'); x.fillStyle = gx; x.fillRect(i * 16, 0, 16, h); }
    if (hem > 0) {
      const hy = h * (1 - hem);
      x.fillStyle = css(trim); x.fillRect(0, hy, w, h - hy);
      x.fillStyle = css(trim, 0.6); x.fillRect(0, hy, w, 3); x.fillRect(0, h - 4, w, 4);
      if (pattern) { x.fillStyle = css(base, 0.9); for (let i = 0; i < 16; i++) { const cx = i * 16 + 8, cy = hy + (h - hy) / 2, r = (h - hy) * 0.28; x.beginPath(); x.moveTo(cx, cy - r); x.lineTo(cx + r, cy); x.lineTo(cx, cy + r); x.lineTo(cx - r, cy); x.fill(); } }
    }
  });
}
// Metal plate: painted highlight band, gilded rims, rivets
function plateTex(base, trim) {
  return paint(`plate${base}${trim}`, 256, 256, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(base, 0.75)); g.addColorStop(0.35, css(base, 1.25)); g.addColorStop(0.5, css(base, 1.0)); g.addColorStop(1, css(base, 0.7)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = css(trim); x.fillRect(0, 0, w, 14); x.fillRect(0, h - 14, w, 14);
    x.fillStyle = css(trim, 1.3); x.fillRect(0, 2, w, 3); x.fillRect(0, h - 12, w, 3);
    x.fillStyle = css(trim, 0.8); for (let i = 0; i < 12; i++) { x.beginPath(); x.arc(i * 21.3 + 10, 26, 3.5, 0, 7); x.fill(); x.beginPath(); x.arc(i * 21.3 + 10, h - 26, 3.5, 0, 7); x.fill(); }
    x.strokeStyle = 'rgba(0,0,0,0.25)'; x.lineWidth = 2; for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(i * 64 + 32, 30); x.lineTo(i * 64 + 32, h - 30); x.stroke(); }
  });
}
// Leather: stitched seams and wear
function leatherTex(base) {
  return paint(`leather${base}`, 256, 256, (x, w, h) => {
    x.fillStyle = css(base); x.fillRect(0, 0, w, h);
    for (let i = 0; i < 400; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.06})`; x.fillRect(Math.random() * w, Math.random() * h, 6 + Math.random() * 20, 2 + Math.random() * 6); }
    x.strokeStyle = css(base, 1.5); x.setLineDash([6, 5]); x.lineWidth = 2;
    for (const y of [18, h - 18, h / 2]) { x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke(); }
    x.setLineDash([]); x.fillStyle = css(base, 0.6); x.fillRect(0, 0, w, 6); x.fillRect(0, h - 6, w, 6);
  });
}
// Tabard / banner front with a class crest
function crestTex(base, trim, crest) {
  return paint(`crest${base}${trim}${crest}`, 128, 256, (x, w, h) => {
    x.fillStyle = css(base); x.fillRect(0, 0, w, h);
    x.fillStyle = css(trim); x.fillRect(0, 0, 10, h); x.fillRect(w - 10, 0, 10, h); x.fillRect(0, h - 14, w, 14);
    x.save(); x.translate(w / 2, h * 0.38); x.fillStyle = css(trim, 1.1); x.strokeStyle = css(trim, 0.6); x.lineWidth = 3;
    if (crest === 'sword') { x.fillRect(-5, -40, 10, 70); x.fillRect(-22, 14, 44, 8); x.beginPath(); x.arc(0, 32, 7, 0, 7); x.fill(); }
    else if (crest === 'sun') { x.beginPath(); x.arc(0, 0, 18, 0, 7); x.fill(); for (let i = 0; i < 12; i++) { x.rotate(Math.PI / 6); x.fillRect(-3, 22, 6, 16); } }
    else if (crest === 'star') { x.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 14 : 34, a = i * Math.PI / 5 - Math.PI / 2; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); x.fill(); x.stroke(); }
    else { x.beginPath(); x.moveTo(0, -36); x.quadraticCurveTo(30, 0, 0, 36); x.quadraticCurveTo(-30, 0, 0, -36); x.fill(); x.stroke(); }
    x.restore();
    const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, 'rgba(0,0,0,.25)'); g.addColorStop(0.5, 'rgba(255,255,255,.08)'); g.addColorStop(1, 'rgba(0,0,0,.25)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  });
}
const tmatCache = new Map();
function tmat(tex, opts = {}) { // textured material (toon, or glossy metal)
  const key = tex.uuid + JSON.stringify(opts);
  if (!tmatCache.has(key)) {
    const m = opts.metal ? new THREE.MeshStandardMaterial({ map: tex, metalness: 0.65, roughness: 0.32 }) : new THREE.MeshToonMaterial({ map: tex, gradientMap: toonRamp });
    if (opts.side) m.side = opts.side;
    tmatCache.set(key, m);
  }
  return tmatCache.get(key);
}
const lathe = (pts, segs = 26) => { if (pts[0][1] > pts[pts.length - 1][1]) pts = [...pts].reverse(); return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs); };
function capeGeo(w, h) { // curved, flared cloth panel
  const g = new THREE.PlaneGeometry(w, h, 8, 10), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), t = (h / 2 - y) / h; p.setX(i, x * (1 + t * 0.45)); p.setZ(i, -Math.cos((x / w) * Math.PI) * 0.1 - t * t * 0.18 + Math.sin(x * 9 + t * 4) * 0.025 * t); }
  g.translate(0, -h / 2, 0); g.computeVertexNormals(); return g;
}

// ---------- HUMANOID (players, rivals, NPCs) ----------
// look: {style:'fighter'|'cleric'|'archer'|'mage'|'npc', skin, hair, hairStyle, eyes, seed, top, pants, boots, trim, head, headColor,
//        weapon, weaponColor, weaponGlow, robe, beard, hat, hood, apron, shoulders, cape, armor, outline, scale}
export function buildHumanoid(look) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const style = look.style || { heavy: 'fighter', mail: 'cleric', leather: 'archer', cloth: 'mage' }[look.armor] || 'npc';
  const topC = look.top ?? 0x777777, trimC = look.trim ?? 0xd4a440, pantsC = look.pants ?? 0x4a3a2a, bootC = look.boots ?? 0x3a2a1a;
  const skin = mat(look.skin ?? 0xf6d2b0);
  const gold = mat(trimC, { metal: true, rough: 0.28 });
  const plate = tmat(plateTex(topC, trimC), { metal: true });
  const leather = tmat(leatherTex(style === 'archer' ? darken(topC, 0.9) : 0x5a3a22));
  const darkLeather = mat(0x3a2416);
  const parts = {};
  const heavy = style === 'fighter';

  // ---- legs ----
  parts.legL = pivot(-0.16, 0.8, 0); parts.legR = pivot(0.16, 0.8, 0);
  const legMat = heavy ? tmat(plateTex(pantsC, trimC), { metal: true }) : style === 'archer' ? leather : mat(pantsC);
  const bootMat = heavy ? tmat(plateTex(bootC, trimC), { metal: true }) : style === 'archer' ? tmat(leatherTex(bootC)) : mat(bootC);
  for (const leg of [parts.legL, parts.legR]) {
    leg.add(mesh(G.cap(0.115, 0.26, 14), legMat, 0, -0.2, 0));
    const shaft = mesh(lathe([[0.1, -0.78], [0.12, -0.66], [0.115, -0.5], [style === 'archer' ? 0.14 : 0.135, style === 'archer' ? -0.3 : -0.4], [0.125, style === 'archer' ? -0.28 : -0.38]], 18), bootMat); leg.add(shaft);
    leg.add(mesh(G.rbox(0.2, 0.12, 0.32, 0.055), bootMat, 0, -0.74, 0.06));
    leg.add(mesh(G.rbox(0.21, 0.035, 0.33, 0.015), mat(0x1e140e), 0, -0.795, 0.06));
    if (heavy) { leg.add(mesh(G.sph(0.09, 14, 10), gold, 0, -0.4, 0.08)); const sp = mesh(G.cone(0.04, 0.12, 8), gold, 0, -0.4, 0.17); sp.rotation.x = Math.PI / 2; leg.add(sp); }
    if (style === 'archer') put(leg, mesh(G.tor(0.135, 0.018, 6, 18), gold, 0, -0.3, 0)).rotation.x = Math.PI / 2;
    body.add(leg);
  }
  // ---- torso ----
  const torsoProf = {
    fighter: [[0.29, 0.82], [0.3, 0.92], [0.26, 1.02], [0.33, 1.18], [0.39, 1.36], [0.38, 1.48], [0.28, 1.6], [0.11, 1.67]],
    cleric: [[0.28, 0.84], [0.27, 0.98], [0.25, 1.04], [0.31, 1.2], [0.35, 1.38], [0.34, 1.48], [0.26, 1.6], [0.1, 1.67]],
    archer: [[0.27, 0.84], [0.27, 0.95], [0.24, 1.04], [0.29, 1.2], [0.33, 1.38], [0.32, 1.48], [0.24, 1.6], [0.1, 1.67]],
    mage: [[0.27, 0.84], [0.26, 0.98], [0.23, 1.04], [0.29, 1.2], [0.32, 1.38], [0.31, 1.48], [0.24, 1.6], [0.1, 1.67]],
    npc: [[0.29, 0.84], [0.29, 0.98], [0.27, 1.04], [0.32, 1.2], [0.35, 1.38], [0.34, 1.48], [0.26, 1.6], [0.1, 1.67]],
  }[style];
  const torsoMat = heavy ? plate : style === 'archer' ? leather : tmat(clothTex(topC, trimC, 0.12, style !== 'npc'));
  body.add(mesh(lathe(torsoProf), torsoMat));
  if (heavy) { // breastplate ridge, abdomen bands, tassets
    const bp = mesh(lathe([[0.0, 1.16], [0.2, 1.2], [0.27, 1.36], [0.22, 1.5], [0.0, 1.53]], 16), plate, 0, 0, 0.13); bp.scale.set(1, 1, 0.55); body.add(bp);
    for (let i = 0; i < 3; i++) put(body, mesh(G.tor(0.285 + i * 0.012, 0.022, 6, 24), gold, 0, 1.0 + i * 0.07, 0)).rotation.x = Math.PI / 2;
    for (let i = 0; i < 4; i++) { const a = -0.9 + i * 0.6; const t = mesh(G.rbox(0.2, 0.26, 0.04, 0.02), plate, Math.sin(a) * 0.32, 0.72, Math.cos(a) * 0.32); t.rotation.y = a; t.rotation.x = 0.18; body.add(t); }
  }
  if (style === 'archer') { // vest straps, short skirt flaps, quiver
    const strap = mesh(G.box(0.07, 0.85, 0.03), darkLeather, 0, 1.28, 0.3); strap.rotation.z = 0.75; body.add(strap);
    for (let i = 0; i < 5; i++) { const a = -1.2 + i * 0.6; const f = mesh(G.rbox(0.16, 0.24, 0.03, 0.01), leather, Math.sin(a) * 0.29, 0.73, Math.cos(a) * 0.29); f.rotation.y = a; f.rotation.x = 0.15; body.add(f); }
    const q = mesh(lathe([[0.1, -0.28], [0.12, 0], [0.12, 0.26], [0.13, 0.28]], 14), leather, -0.12, 1.32, -0.32); q.rotation.z = 0.45; body.add(q);
    for (let i = 0; i < 5; i++) { const ar = new THREE.Group(); ar.add(mesh(G.cyl(0.01, 0.01, 0.35, 5), mat(0xd8c8a0))); ar.add(mesh(G.cone(0.03, 0.09, 4), mat(0xffffff), 0, 0.2, 0)); const fl = mesh(G.box(0.05, 0.08, 0.005), mat(0xd02a2a), 0, -0.15, 0); fl.userData.noOutline = true; ar.add(fl); ar.position.set(-0.24 + i * 0.03, 1.6 + (i % 2) * 0.03, -0.32); ar.rotation.z = 0.45; body.add(ar); }
  }
  if (style === 'cleric' || style === 'mage' || (style === 'npc' && look.robe)) { // long robe skirt with painted hem
    const skirt = mesh(lathe(style === 'mage' ? [[0.52, 0.04], [0.5, 0.12], [0.4, 0.5], [0.3, 0.9], [0.25, 1.04]] : [[0.5, 0.05], [0.48, 0.12], [0.39, 0.5], [0.31, 0.9], [0.27, 1.04]], 28), tmat(clothTex(style === 'mage' ? darken(topC, 0.85) : topC, trimC, 0.14, true), { side: THREE.DoubleSide }));
    body.add(skirt);
  }
  if (heavy || style === 'cleric') { // tabard with crest
    const tb = mesh(G.rbox(0.3, 0.55, 0.02, 0.008), tmat(crestTex(heavy ? darken(topC, 0.7) : topC, trimC, heavy ? 'sword' : 'sun')), 0, 0.8, 0.31); tb.rotation.x = -0.08; body.add(tb);
  }
  if (style === 'mage') { // sash + collar
    const sash = mesh(G.box(0.09, 0.62, 0.02), mat(trimC), 0.12, 0.72, 0.29); sash.rotation.x = -0.15; body.add(sash);
    body.add(mesh(lathe([[0.13, 1.62], [0.2, 1.66], [0.28, 1.82], [0.27, 1.84]], 20), tmat(clothTex(darken(topC, 0.7), trimC, 0.3, false), { side: THREE.DoubleSide })));
  }
  if (look.apron) body.add(mesh(G.rbox(0.46, 0.75, 0.035, 0.015), mat(0x4a3220), 0, 1.0, 0.3));
  // belt + buckle
  body.add(mesh(G.cyl(0.3, 0.3, 0.08, 22), darkLeather, 0, 1.03, 0));
  body.add(mesh(G.rbox(0.13, 0.11, 0.04, 0.02), gold, 0, 1.03, 0.3));
  if (style === 'archer') body.add(mesh(G.rbox(0.12, 0.13, 0.08, 0.03), leather, 0.26, 0.98, 0.12)); // pouch
  // cape
  const capeC = look.cape;
  if (capeC) { const cp = mesh(capeGeo(0.62, 1.15), tmat(clothTex(capeC, trimC, 0.08, false), { side: THREE.DoubleSide }), 0, 1.6, -0.27); cp.rotation.x = 0.1; cp.userData.noOutline = true; body.add(cp); parts.cape = cp; }
  // neck & collar
  body.add(mesh(G.cyl(0.1, 0.12, 0.16, 14), skin, 0, 1.72, 0));
  // shoulders
  if (heavy) for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) { const pd = mesh(G.sph(0.24 - i * 0.03, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), plate, s * (0.46 + i * 0.02), 1.6 - i * 0.09, 0); pd.rotation.z = -s * (0.45 + i * 0.12); pd.scale.set(1.1, 0.75, 1); body.add(pd); }
    const sp = mesh(G.cone(0.05, 0.18, 8), gold, s * 0.5, 1.75, 0); sp.rotation.z = -s * 0.5; body.add(sp);
  } else if (style === 'cleric') for (const s of [-1, 1]) {
    const pd = mesh(G.sph(0.2, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat(topC), s * 0.44, 1.58, 0); pd.rotation.z = -s * 0.4; body.add(pd);
    put(body, mesh(G.tor(0.19, 0.022, 6, 20), gold, s * 0.44, 1.58, 0)).rotation.set(Math.PI / 2, -s * 0.4, 0);
  } else if (style === 'archer') { const pd = mesh(G.sph(0.18, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), leather, -0.42, 1.58, 0); pd.rotation.z = 0.4; body.add(pd); }
  else if (look.shoulders) for (const s of [-1, 1]) { const pd = mesh(G.sph(0.2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat(topC, { metal: true }), s * 0.45, 1.58, 0); pd.rotation.z = -s * 0.4; body.add(pd); }
  // ---- arms ----
  parts.armL = pivot(-0.42, 1.56, 0); parts.armR = pivot(0.42, 1.56, 0);
  const sleeveMat = heavy ? plate : style === 'archer' ? skin : tmat(clothTex(topC, trimC, 0.18, false), { side: THREE.DoubleSide });
  for (const arm of [parts.armL, parts.armR]) {
    arm.add(mesh(G.cap(0.085, 0.22, 12), style === 'archer' ? skin : (heavy ? plate : mat(topC)), 0, -0.17, 0));
    if (style === 'mage' || style === 'cleric' || (style === 'npc' && look.robe)) arm.add(mesh(lathe([[0.19, -0.6], [0.17, -0.55], [0.11, -0.36], [0.09, -0.24]], 18), sleeveMat)); // bell sleeve
    else arm.add(mesh(G.cap(0.078, 0.18, 12), heavy ? plate : style === 'archer' ? skin : mat(topC), 0, -0.42, 0));
    if (heavy) { arm.add(mesh(lathe([[0.1, -0.6], [0.12, -0.5], [0.105, -0.4], [0.1, -0.38]], 16), plate)); arm.add(mesh(G.sph(0.06, 10, 8), gold, 0, -0.32, 0.06)); }
    if (style === 'archer') arm.add(mesh(lathe([[0.09, -0.6], [0.095, -0.4], [0.085, -0.36]], 14), leather));
    arm.add(mesh(G.sph(0.078, 14, 10), heavy ? mat(0x9a9aa4, { metal: true }) : style === 'archer' ? darkLeather : skin, 0, -0.64, 0));
    body.add(arm);
  }
  // ---- head ----
  parts.head = pivot(0, 2.02, 0);
  const H = parts.head;
  H.add(mesh(G.sph(0.29, 26, 20), skin));
  put(H, mesh(G.sph(0.26, 22, 16), skin, 0, -0.1, 0.035)).scale.set(0.86, 0.76, 0.9);
  const hairM = mat(look.hair ?? 0x4a3020);
  if (!look.monster) {
  const seed = look.seed ?? 0;
  const irisC = look.eyes ?? [0x2a6ad8, 0x2fa84a, 0xc0482a, 0x8a3ad8, 0xd0a020, 0x20a8b0][seed % 6];
  const eyeW = mat(0xffffff), iris = mat(irisC), irisD = mat(darken(irisC, 0.5)), pup = mat(0x0a0a14), lash = mat(0x1a1010);
  for (const s of [-1, 1]) {
    const e = new THREE.Group(); e.position.set(s * 0.105, -0.005, 0.245); e.rotation.y = s * 0.28;
    put(e, mesh(G.sph(0.064, 16, 12), eyeW)).scale.set(0.85, 1.3, 0.45);
    put(e, mesh(G.sph(0.048, 16, 12), irisD, 0, -0.01, 0.016)).scale.set(0.85, 1.25, 0.4);
    put(e, mesh(G.sph(0.038, 14, 10), iris, 0, -0.018, 0.022)).scale.set(0.85, 1.0, 0.4);
    put(e, mesh(G.sph(0.022, 10, 8), pup, 0, -0.006, 0.032)).scale.set(0.8, 1.2, 0.4);
    e.add(mesh(G.sph(0.013, 8, 6), mat(0xffffff, { emissive: 0xffffff, ei: 1 }), s * 0.014, 0.026, 0.04));
    const l = mesh(G.rbox(0.13, 0.022, 0.03, 0.01), lash, 0, 0.078, 0.02); l.rotation.z = s * 0.18; e.add(l);
    const tip = mesh(G.cone(0.012, 0.05, 6), lash, s * 0.07, 0.07, 0.02); tip.rotation.z = -s * 1.1; e.add(tip);
    e.children.forEach((c) => { c.userData.noOutline = true; });
    H.add(e);
    put(H, mesh(G.rbox(0.11, 0.02, 0.02, 0.008), mat(look.hair ?? 0x4a3020), s * 0.105, 0.125, 0.268)).rotation.z = s * -0.18;
    put(H, mesh(G.sph(0.06, 10, 8), skin, s * 0.285, 0.0, 0)).scale.set(0.45, 1, 0.75);
    const bl = mesh(G.sph(0.045, 10, 8), mat(0xff9a9a, { opacity: 0.55 }), s * 0.15, -0.09, 0.225); bl.scale.set(1, 0.5, 0.3); bl.userData.noOutline = true; H.add(bl);
  }
  put(H, mesh(G.cone(0.022, 0.06, 8), skin, 0, -0.065, 0.29)).rotation.x = Math.PI / 2;
  H.add(mesh(G.rbox(0.065, 0.013, 0.02, 0.006), mat(0xa03a3a), 0, -0.155, 0.255));
  if (!look.head && !look.hood) {
    H.add(mesh(G.sph(0.318, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.54), hairM, 0, 0.035, -0.02));
    put(H, mesh(G.sph(0.3, 20, 14, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.3), hairM, 0, 0.0, -0.05)).scale.set(1.04, 1, 1); // back
    const hs = look.hairStyle ?? 'spiky';
    const lock = (x, y, z, rx, rz, len = 0.34, r = 0.085) => { const c = mesh(lathe([[r, 0], [r * 0.9, len * 0.35], [r * 0.5, len * 0.75], [0.005, len]], 8), hairM, x, y, z); c.rotation.set(rx, 0, rz); H.add(c); };
    if (hs === 'spiky') [[0, 0.25, -0.05, -0.55, 0], [0.15, 0.24, -0.05, -0.45, -0.7], [-0.15, 0.24, -0.05, -0.45, 0.7], [0.24, 0.12, -0.1, -0.9, -1.25], [-0.24, 0.12, -0.1, -0.9, 1.25], [0, 0.15, -0.24, -1.45, 0], [0.13, 0.05, -0.26, -1.75, -0.45], [-0.13, 0.05, -0.26, -1.75, 0.45]].forEach((a) => lock(...a));
    if (hs === 'long') { put(H, mesh(lathe([[0.27, 0.15], [0.3, 0], [0.28, -0.3], [0.2, -0.55], [0.06, -0.62]], 18), hairM, 0, 0, -0.08)).scale.set(1.05, 1, 0.75); for (const s of [-1, 1]) lock(s * 0.24, -0.02, 0.1, Math.PI, s * -0.1, 0.42, 0.06); }
    if (hs === 'pony') { lock(0, 0.05, -0.3, -2.4, 0, 0.6, 0.09); H.add(mesh(G.tor(0.05, 0.02, 6, 12), mat(0xd02a2a), 0, 0.06, -0.3)); }
    for (let i = -2; i <= 2; i++) lock(i * 0.085, 0.24, 0.2, 2.55, i * 0.16, 0.22, 0.065); // bangs
    lock(0.02, 0.31, 0.02, -0.25, -0.5, 0.2, 0.03); // ahoge
  }
  }
  if (look.beard) { put(H, mesh(G.cone(0.2, 0.42, 14), hairM, 0, -0.32, 0.15)).rotation.x = Math.PI + 0.25; H.add(mesh(G.box(0.18, 0.04, 0.05), hairM, 0, -0.08, 0.27)); }
  if (look.head) H.add(headgear(look.head, look.headColor ?? 0x888888, look.trim));
  if (look.hood) H.add(headgear('hood', look.top));
  if (look.hat) H.add(headgear('hat', darken(look.top ?? 0x664422, 0.8), look.trim));
  H.scale.setScalar(look.monster ? 1.05 : 1.3);
  body.add(H);
  // ---- weapon ----
  if (look.weapon) {
    const w = buildWeapon(look.weapon, look.weaponColor, look.weaponGlow);
    w.position.set(0, -0.64, 0.05);
    if (look.weapon === 'bow') { w.rotation.set(0, Math.PI / 2, 0); parts.armL.add(w); w.position.set(0, -0.6, 0.1); }
    else { w.rotation.x = Math.PI / 2.2; parts.armR.add(w); }
    parts.weapon = w;
    if (look.weaponGlow) {
      const n = 22, geo = new THREE.BufferGeometry(), arr = new Float32Array(n * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: look.weaponGlow, map: glowSprite(), size: 0.38, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      pts.userData.seed = Math.random() * 10; pts.frustumCulled = false; w.add(pts); parts.fx = pts;
    }
  }
  if (look.weapon === 'sword') { // kite shield with painted crest
    const sh = new THREE.Group();
    const shape = new THREE.Shape(); shape.moveTo(0, 0.42); shape.quadraticCurveTo(0.34, 0.4, 0.32, 0.05); shape.quadraticCurveTo(0.28, -0.28, 0, -0.48); shape.quadraticCurveTo(-0.28, -0.28, -0.32, 0.05); shape.quadraticCurveTo(-0.34, 0.4, 0, 0.42);
    const sg = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.03, bevelSegments: 2, curveSegments: 16 });
    sh.add(mesh(sg, mat(look.shield ?? darken(topC, 0.85), { metal: true, rough: 0.4 })));
    const em = mesh(G.cyl(0.11, 0.11, 0.02, 18), gold, 0, 0.04, 0.075); em.rotation.x = Math.PI / 2; sh.add(em);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; const r = mesh(G.sph(0.025, 8, 6), gold, Math.cos(a) * 0.22, Math.sin(a) * 0.22 - 0.02, 0.07); sh.add(r); }
    sh.position.set(-0.12, -0.42, 0.0); sh.rotation.y = -Math.PI / 2; sh.scale.setScalar(0.85); parts.armL.add(sh);
  }
  if (look.outline) addOutline(body);
  body.scale.setScalar(look.scale ?? 1);
  root.userData = { parts, kind: 'humanoid', height: 2.75 * (look.scale ?? 1), body };
  return root;
}

// ---------- ANIMATION ----------
// state: {t, moving, atk (0..1 swing progress, 0 = none), dead}
export function animate(group, st) {
  const { parts, body } = group.userData;
  const t = st.t;
  if (parts.fx) { const a = parts.fx.geometry.attributes.position, sd = parts.fx.userData.seed; for (let i = 0; i < a.count; i++) { const k = (t * 0.9 + i / a.count + sd) % 1; const ang = i * 2.4 + t * 3; a.setXYZ(i, Math.cos(ang) * 0.12, 0.2 + k * 1.0, Math.sin(ang) * 0.12); } a.needsUpdate = true; parts.fx.material.opacity = 0.6 + Math.sin(t * 6) * 0.3; }
  if (parts.cape) parts.cape.rotation.x = 0.1 + (st.moving ? 0.35 + Math.sin(t * 10) * 0.06 : Math.sin(t * 1.5) * 0.03);
  if (st.dead) { body.rotation.z = Math.min(Math.PI / 2, body.rotation.z + 0.15); body.position.y = Math.max(-0.3, body.position.y - 0.02); return; }
  body.rotation.z = 0;
  const sw = st.moving ? Math.sin(t * 10) : 0;
  if (parts.legL) { parts.legL.rotation.x = sw * 0.7; parts.legR.rotation.x = -sw * 0.7; }
  if (parts.armL) { parts.armL.rotation.x = -sw * 0.5; parts.armR.rotation.x = sw * 0.5; }
  parts.legs?.forEach((l, i) => { l.rotation.x = st.moving ? Math.sin(t * 12 + (i % 2) * Math.PI + (i > 3 ? 1 : 0)) * 0.6 : 0; });
  if (parts.wingL) { const f = Math.sin(t * (st.moving ? 14 : 6)) * 0.6; parts.wingL.rotation.z = f; parts.wingR.rotation.z = -f; }
  if (parts.float) body.position.y = 0.4 + Math.sin(t * 2.5) * 0.15;
  else body.position.y = st.moving ? Math.abs(Math.sin(t * 10)) * 0.06 : Math.sin(t * 2) * 0.015;
  if (st.atk > 0) {
    const p = st.atk; // 0..1
    const swing = Math.sin(p * Math.PI);
    if (parts.armR) { parts.armR.rotation.x = -swing * 2.2; parts.armR.rotation.z = swing * 0.3; }
    if (st.bow && parts.armL) { parts.armL.rotation.x = -1.5; parts.armR.rotation.x = -1.4 + swing * 0.3; }
    if (st.cast && parts.armL) { parts.armL.rotation.x = -swing * 1.8; }
    if (!parts.humanoid && parts.head) parts.head.rotation.x = swing * 0.5;
  } else if (parts.armR) parts.armR.rotation.z = 0;
  if (!st.atk && parts.head && !parts.humanoid) parts.head.rotation.x = 0;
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
