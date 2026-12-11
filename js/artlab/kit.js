// Art-lab geometry kit: cached primitives, a hair-lock sweeper, and a merge-by-(parent,material) baker.
// Kept separate from style.js because it is builder plumbing, not art direction. Artists may copy what they need.
import * as THREE from 'three';

const gc = new Map();
export const cached = (k, fn) => { let g = gc.get(k); if (!g) { g = fn(); gc.set(k, g); } return g; };
export const P = {
  sph: (r, w = 16, h = 12, ps = 0, pl = Math.PI * 2, ts = 0, tl = Math.PI) => cached(`s${r},${w},${h},${ps},${pl},${ts},${tl}`, () => new THREE.SphereGeometry(r, w, h, ps, pl, ts, tl)),
  cyl: (rt, rb, h, s = 12, open = false) => cached(`c${rt},${rb},${h},${s},${open}`, () => new THREE.CylinderGeometry(rt, rb, h, s, 1, open)),
  cap: (r, l, s = 10) => cached(`p${r},${l},${s}`, () => new THREE.CapsuleGeometry(r, l, 3, s)),
  tor: (r, t, rs = 6, ts = 20, arc = Math.PI * 2) => cached(`t${r},${t},${rs},${ts},${arc}`, () => new THREE.TorusGeometry(r, t, rs, ts, arc)),
  oct: (r) => cached(`o${r}`, () => new THREE.OctahedronGeometry(r, 0)),
  ico: (r, d = 0) => cached(`i${r},${d}`, () => new THREE.IcosahedronGeometry(r, d)),
  box: (w, h, d) => cached(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)),
  cone: (r, h, s = 10) => cached(`k${r},${h},${s}`, () => new THREE.ConeGeometry(r, h, s)),
};
/** lathe with v = arc length (bottom 0 -> top 1) so painted hems/collars land where expected. pts [[r,y],...] bottom->top */
export function lathe(pts, segs = 20, ps = 0, pl = Math.PI * 2) {
  return cached(`L${pts.join(';')}|${segs}|${ps}|${pl}`, () => {
    const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs, ps, pl);
    const cum = [0]; for (let j = 1; j < pts.length; j++) cum.push(cum[j - 1] + Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]));
    const tot = cum[cum.length - 1] || 1, uv = g.attributes.uv, n = pts.length;
    for (let i = 0; i < uv.count; i++) uv.setY(i, cum[i % n] / tot);
    return g;
  });
}
/** tapered, flattened tube along a Catmull-Rom curve; pointed tip. The anime hair lock. flat<1 = ribbon-like */
export function lock(pts, r0, r1, flat = 0.5, radial = 6, segs = 8, curl = 0) {
  return cached(`H${pts.join(';')}|${r0}|${r1}|${flat}|${radial}|${segs}|${curl}`, () => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const fr = curve.computeFrenetFrames(segs, false), pos = [], nor = [], uvs = [], idx = [], Pt = new THREE.Vector3(), N = new THREE.Vector3(), V = new THREE.Vector3();
    for (let i = 0; i <= segs; i++) {
      const t = i / segs; curve.getPointAt(t, Pt);
      const r = (r0 + (r1 - r0) * Math.pow(t, 0.8)) * (i === segs ? 0.08 : 1) * (i === 0 ? 0.85 : 1);
      for (let j = 0; j <= radial; j++) {
        const a = j / radial * Math.PI * 2 + curl * t, ca = Math.cos(a), sa = Math.sin(a);
        N.copy(fr.normals[i]).multiplyScalar(ca * flat).addScaledVector(fr.binormals[i], sa);
        V.copy(Pt).addScaledVector(N, r); pos.push(V.x, V.y, V.z);
        N.copy(fr.normals[i]).multiplyScalar(ca / Math.max(flat, 0.25)).addScaledVector(fr.binormals[i], sa).normalize(); nor.push(N.x, N.y, N.z);
        uvs.push(j / radial, 1 - t);
      }
    }
    for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) { const a = i * (radial + 1) + j, b = a + radial + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
    return g;
  });
}
/** extruded 2D outline (blades, wings, shields, leaves) with planar UVs */
export function shape(key, build, depth = 0.03, bevel = 0.01, seg = 5) {
  return cached('X' + key + depth + bevel, () => {
    const sh = new THREE.Shape(); build(sh);
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: seg });
    g.translate(0, 0, -depth / 2); g.computeBoundingBox(); const bb = g.boundingBox, p = g.attributes.position, uv = g.attributes.uv, w = bb.max.x - bb.min.x || 1, h = bb.max.y - bb.min.y || 1;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - bb.min.x) / w, (p.getY(i) - bb.min.y) / h);
    g.computeVertexNormals(); return g;
  });
}
/** deform a geometry in place (cloned): fn(v: Vector3) */
export function deform(key, geo, fn) { return cached('D' + key, () => { const g = geo.clone(), p = g.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); fn(v); p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); return g; }); }
export function pivot(parent, x = 0, y = 0, z = 0) { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; }

const _o = new THREE.Object3D(), _m3 = new THREE.Matrix3(), _v = new THREE.Vector3();
/** Collect pieces per (parent, material) then bake each bucket into ONE mesh: a full hero = ~12-18 draw calls. */
export class Kit {
  constructor() { this.b = new Map(); this.small = []; }
  add(parent, m, geo, p = [0, 0, 0], r = [0, 0, 0], s = 1, flags = {}) {
    _o.position.set(...p); _o.rotation.set(...r); if (typeof s === 'number') _o.scale.setScalar(s); else _o.scale.set(...s); _o.updateMatrix();
    const k = parent.uuid + m.uuid + (flags.noOutline ? 'n' : '') + (flags.part || '');
    let b = this.b.get(k); if (!b) this.b.set(k, b = { parent, m, list: [], flags });
    b.list.push([geo, _o.matrix.clone(), flags.color != null ? new THREE.Color(flags.color) : null]); return this;
  }
  bake() {
    const out = [];
    for (const { parent, m, list, flags } of this.b.values()) {
      const vc = !!m.vertexColors, col = vc ? new Float32Array(list.reduce((a, [g]) => a + g.attributes.position.count, 0) * 3) : null;
      let nv = 0, ni = 0; for (const [g] of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let vo = 0, io = 0;
      for (const [g, mx, c] of list) {
        if (vc && !c && g.attributes.color) { const GC = g.attributes.color; for (let i = 0; i < GC.count; i++) col.set([GC.getX(i), GC.getY(i), GC.getZ(i)], (vo + i) * 3); }
        else if (vc) { const cc = c || new THREE.Color(1, 1, 1); for (let i = 0; i < g.attributes.position.count; i++) col.set([cc.r, cc.g, cc.b], (vo + i) * 3); }
        const Pa = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, n = Pa.count; _m3.getNormalMatrix(mx); const flip = mx.determinant() < 0;
        for (let i = 0; i < n; i++) { _v.fromBufferAttribute(Pa, i).applyMatrix4(mx); pos.set([_v.x, _v.y, _v.z], (vo + i) * 3); if (N) { _v.fromBufferAttribute(N, i).applyMatrix3(_m3).normalize(); nor.set([_v.x, _v.y, _v.z], (vo + i) * 3); } if (U) { uv[(vo + i) * 2] = U.getX(i); uv[(vo + i) * 2 + 1] = U.getY(i); } }
        if (g.index) { const I = g.index.array; for (let i = 0; i < I.length; i += 3) { idx[io++] = I[i] + vo; idx[io++] = I[flip ? i + 2 : i + 1] + vo; idx[io++] = I[flip ? i + 1 : i + 2] + vo; } }
        else for (let i = 0; i < n; i += 3) { idx[io++] = vo + i; idx[io++] = vo + (flip ? i + 2 : i + 1); idx[io++] = vo + (flip ? i + 1 : i + 2); }
        vo += n;
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1)); if (vc) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const me = new THREE.Mesh(g, m); me.castShadow = !m.transparent; me.receiveShadow = true;
      if (flags.noOutline) me.userData.noOutline = true; if (flags.outlineW) me.userData.outlineW = flags.outlineW;
      parent.add(me); out.push(me);
    }
    this.b.clear(); return out;
  }
}
