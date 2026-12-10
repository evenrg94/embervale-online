// Embervale Online - monster models. Owned by the monster artist.
import * as THREE from 'three';
import { mat, addOutline, G, mesh, put, pivot, darken, lighten, lathe, toonRamp, tmat, paint, css, buildHumanoid } from './models.js';

// ---------- MONSTERS ----------
// cute anime eyes for monsters
function cuteEyes(parent, x, y, z, sc = 1, col = 0x1a1010) {
  for (const s of [-1, 1]) {
    const e = new THREE.Group(); e.position.set(s * x, y, z); e.rotation.y = s * 0.3; e.scale.setScalar(sc);
    put(e, mesh(G.sph(0.07, 14, 12), mat(0xffffff))).scale.set(0.9, 1.25, 0.45);
    put(e, mesh(G.sph(0.05, 12, 10), mat(col), 0, -0.01, 0.02)).scale.set(0.9, 1.2, 0.4);
    e.add(mesh(G.sph(0.016, 8, 6), mat(0xffffff, { emissive: 0xffffff, ei: 1 }), s * 0.016, 0.03, 0.045));
    e.children.forEach((c) => { c.userData.noOutline = true; });
    parent.add(e);
  }
}

export function buildMonster(def) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const rocky = def.model === 'golem'; const c = mat(def.color, rocky ? { flat: true, rough: 0.9 } : { rough: def.bones ? 0.5 : 0.75 }), a = mat(def.accent, rocky ? { flat: true } : {});
  const glow = def.glow ? mat(def.glow, { emissive: def.glow, ei: 2.2 }) : mat(0x18100c, { rough: 0.15 });
  const eyes = (parent, x, y, z, s = 0.07) => { parent.add(mesh(G.sph(s), glow, -x, y, z)); parent.add(mesh(G.sph(s), glow, x, y, z)); };
  const parts = { legs: [] };
  let h = 1.6;
  switch (def.model) {
    case 'turtle': {
      body.add(mesh(lathe([[0.0, 1.05], [0.4, 1.0], [0.7, 0.75], [0.85, 0.4], [0.82, 0.3], [0.0, 0.3]], 24), c));
      for (let i = 0; i < 6; i++) { const a2 = i / 6 * Math.PI * 2; const p = mesh(G.sph(0.17, 10, 8), a, Math.cos(a2) * 0.48, 0.82, Math.sin(a2) * 0.48); p.lookAt(Math.cos(a2) * 2, 2.5, Math.sin(a2) * 2); p.scale.z = 0.4; body.add(p); }
      body.add(mesh(G.sph(0.22, 12, 8), a, 0, 1.0, 0));
      put(body, mesh(G.tor(0.82, 0.05, 6, 28), mat(darken(def.color, 0.7)), 0, 0.33, 0)).rotation.x = Math.PI / 2;
      const skinT = mat(0x9ab468);
      parts.head = pivot(0, 0.5, 0.82); parts.head.add(mesh(G.sph(0.27, 16, 12), skinT)); cuteEyes(parts.head, 0.1, 0.08, 0.2, 0.85); body.add(parts.head);
      for (const [x, z] of [[-.52, .42], [.52, .42], [-.52, -.42], [.52, -.42]]) { const l = pivot(x, 0.32, z); l.add(mesh(G.cap(0.12, 0.12, 10), skinT, 0, -0.14, 0)); body.add(l); parts.legs.push(l); }
      h = 1.4; break;
    }
    case 'shroom': {
      body.add(mesh(lathe([[0.3, 0], [0.33, 0.08], [0.28, 0.35], [0.24, 0.62], [0.2, 0.7]], 20), a));
      body.add(mesh(lathe([[0.36, 0.58], [0.3, 0.62], [0.22, 0.6]], 20), mat(lighten(def.accent, 0.2))));
      parts.head = pivot(0, 0.68, 0);
      parts.head.add(mesh(lathe([[0.0, 0.62], [0.28, 0.6], [0.55, 0.45], [0.7, 0.2], [0.66, 0.06], [0.45, 0.02], [0.2, 0.0]], 28), c));
      [[0, 0.6, 0], [0.38, 0.42, 0.22], [-0.36, 0.44, 0.2], [0.1, 0.4, -0.42], [-0.3, 0.32, -0.36], [0.45, 0.28, -0.25], [0.2, 0.5, 0.25], [-0.05, 0.38, 0.45]].forEach(([x, y, z], i) => { const sp = mesh(G.sph(0.09 + (i % 3) * 0.025, 12, 8), a, x, y, z); sp.lookAt(x * 3, y * 3 + 0.5, z * 3); sp.scale.z = 0.35; parts.head.add(sp); });
      body.add(parts.head);
      cuteEyes(body, 0.11, 0.42, 0.27, 1);
      body.add(mesh(G.rbox(0.07, 0.025, 0.02, 0.01), mat(0x6a2a2a), 0, 0.3, 0.3));
      for (const s2 of [-1, 1]) { const bl = mesh(G.sph(0.04, 8, 6), mat(0xff8a8a, { opacity: 0.6 }), s2 * 0.17, 0.33, 0.27); bl.scale.set(1, 0.5, 0.3); bl.userData.noOutline = true; body.add(bl); }
      for (const [x, z] of [[-0.15, 0.08], [0.15, 0.08]]) { const l = pivot(x, 0.12, z); l.add(mesh(G.sph(0.11, 12, 8), mat(darken(def.accent, 0.85)), 0, -0.06, 0.04)); body.add(l); parts.legs.push(l); }
      h = 1.7; break;
    }
    case 'blob': {
      parts.head = pivot(0, 0, 0);
      for (let i = 0; i < 4; i++) { const seg = mesh(G.sph(0.46 - i * 0.07, 20, 14), i % 2 ? a : c, 0, 0.42 - i * 0.03, 0.25 - i * 0.48); seg.scale.y = 0.85; parts.head.add(seg); }
      cuteEyes(parts.head, 0.15, 0.58, 0.6, 1.0);
      parts.head.add(mesh(G.rbox(0.12, 0.03, 0.02, 0.01), mat(0x2a1010), 0, 0.38, 0.69));
      for (const s2 of [-1, 1]) { const an = mesh(lathe([[0.03, 0], [0.02, 0.25], [0.0, 0.3]], 8), a, s2 * 0.14, 0.82, 0.4); an.rotation.z = -s2 * 0.4; parts.head.add(an); parts.head.add(mesh(G.sph(0.05, 8, 6), mat(def.accent), s2 * 0.26, 1.08, 0.4)); }
      body.add(parts.head); h = 1.3; break;
    }
    case 'quad': {
      const torso = mesh(G.cap(0.42, 0.75, 14), c, 0, 0.95, 0); torso.rotation.x = Math.PI / 2; torso.scale.set(1, 1, 0.95); body.add(torso);
      if (def.tusks) for (let i = 0; i < 7; i++) { const b = mesh(G.cone(0.06, 0.28, 6), a, 0, 1.36, 0.45 - i * 0.15); b.rotation.x = -0.4; body.add(b); } // bristles
      else for (let i = 0; i < 6; i++) { const b = mesh(G.cone(0.09, 0.3, 6), a, 0, 1.33, 0.4 - i * 0.16); b.rotation.x = -0.9; body.add(b); } // ruff
      parts.head = pivot(0, 1.1, 0.78);
      parts.head.add(mesh(G.rbox(0.52, 0.48, 0.55, 0.14), c, 0, 0, 0.15));
      parts.head.add(mesh(G.rbox(0.34, 0.28, 0.36, 0.1), mat(darken(def.color, 0.85)), 0, -0.08, 0.52));
      parts.head.add(mesh(G.sph(0.05), mat(0x111111), -0.07, -0.04, 0.7)); parts.head.add(mesh(G.sph(0.05), mat(0x111111), 0.07, -0.04, 0.7)); // nostrils
      eyes(parts.head, 0.16, 0.1, 0.42, 0.06);
      if (def.tusks) { for (const s of [-1, 1]) { const t = mesh(G.cone(0.05, 0.32, 10), mat(0xf8f0dc, { rough: 0.4 }), s * 0.18, -0.12, 0.62); t.rotation.x = -0.9; t.rotation.z = -s * 0.3; parts.head.add(t); } }
      if (def.ears) { for (const s of [-1, 1]) parts.head.add(mesh(G.cone(0.1, 0.3, 8), c, s * 0.18, 0.36, 0.05)); }
      else for (const s of [-1, 1]) { const e = mesh(G.sph(0.1), c, s * 0.24, 0.24, 0); e.scale.set(0.5, 1, 0.8); parts.head.add(e); }
      body.add(parts.head);
      for (const [x, z] of [[-.26, .5], [.26, .5], [-.26, -.5], [.26, -.5]]) { const l = pivot(x, 0.72, z); l.add(mesh(G.cap(0.1, 0.42, 8), c, 0, -0.3, 0)); l.add(mesh(G.cyl(0.1, 0.12, 0.1, 10), mat(0x2a2018), 0, -0.62, 0.02)); body.add(l); parts.legs.push(l); }
      const tail = mesh(G.cyl(0.05, 0.02, 0.5, 8), c, 0, 1.05, -0.88); tail.rotation.x = -0.8; body.add(tail);
      h = 1.7; break;
    }
    case 'spider': {
      body.add(mesh(G.sph(0.55), c, 0, 0.7, -0.45));
      parts.head = pivot(0, 0.6, 0.35); parts.head.add(mesh(G.sph(0.35), a)); body.add(parts.head);
      eyes(parts.head, 0.12, 0.12, 0.28, 0.06); eyes(parts.head, 0.05, 0.2, 0.3, 0.04);
      for (let i = 0; i < 8; i++) {
        const s = i < 4 ? -1 : 1, k = i % 4;
        const l = pivot(s * 0.3, 0.65, 0.3 - k * 0.25);
        const seg = mesh(G.cyl(0.04, 0.04, 0.9, 10), c, s * 0.4, 0.1, 0); seg.rotation.z = s * 1.1; l.add(seg);
        const seg2 = mesh(G.cyl(0.035, 0.02, 0.8, 10), c, s * 0.82, -0.3, 0); seg2.rotation.z = -s * 0.4; l.add(seg2);
        body.add(l); parts.legs.push(l);
      }
      h = 1.3; break;
    }
    case 'biped': {
      const hl = buildHumanoid({ monster: true, skin: def.color, top: def.bones ? def.color : darken(def.color, 0.85), pants: darken(def.color, 0.6), boots: darken(def.color, 0.4), trim: def.accent,
        weapon: def.blade ? 'blade' : null, weaponColor: def.accent, weaponGlow: def.glow, head: def.helm ? 'helm' : null, headColor: darken(def.color, 0.8), hood: def.hood });
      Object.assign(parts, hl.userData.parts);
      body.add(hl.userData.body);
      if (def.horns) for (const s of [-1, 1]) { const hn = mesh(G.cone(0.08, 0.35, 4), a, s * 0.2, 0.3, 0); hn.rotation.z = -s * 0.4; parts.head.add(hn); }
      if (def.ears) for (const s of [-1, 1]) { const e = mesh(G.cone(0.1, 0.35, 4), mat(def.color), s * 0.26, 0.25, 0); e.rotation.z = -s * 0.5; parts.head.add(e); parts.head.add(mesh(G.box(0.25, 0.2, 0.3), mat(def.color), 0, -0.08, 0.3)); }
      if (def.glow) eyes(parts.head, 0.1, 0.03, 0.29, 0.05);
      parts.humanoid = true; h = 2.5; break;
    }
    case 'yeti': {
      body.add(mesh(G.sph(0.85), c, 0, 1.5, 0));
      body.add(mesh(G.sph(0.55), a, 0, 1.4, 0.45));
      parts.head = pivot(0, 2.35, 0.2); parts.head.add(mesh(G.sph(0.42), c)); parts.head.add(mesh(G.box(0.4, 0.25, 0.2), a, 0, -0.1, 0.32)); eyes(parts.head, 0.14, 0.08, 0.36, 0.06);
      if (def.tusks) for (const s of [-1, 1]) { const t = mesh(G.cone(0.06, 0.3, 4), mat(0xffffff), s * 0.15, -0.2, 0.42); parts.head.add(t); }
      body.add(parts.head);
      parts.armL = pivot(-0.9, 2.0, 0); parts.armR = pivot(0.9, 2.0, 0);
      for (const arm of [parts.armL, parts.armR]) { arm.add(mesh(G.cyl(0.25, 0.3, 1.3, 10), c, 0, -0.6, 0)); arm.add(mesh(G.sph(0.3), a, 0, -1.3, 0)); body.add(arm); }
      parts.legL = pivot(-0.4, 0.8, 0); parts.legR = pivot(0.4, 0.8, 0);
      for (const leg of [parts.legL, parts.legR]) { leg.add(mesh(G.cyl(0.28, 0.25, 0.8, 10), c, 0, -0.4, 0)); body.add(leg); }
      parts.humanoid = true; h = 3; break;
    }
    case 'golem': {
      body.add(mesh(G.ico(0.8, 0), c, 0, 1.5, 0));
      for (let i = 0; i < 5; i++) body.add(mesh(G.box(0.12, 0.5, 0.05), glow, Math.cos(i * 1.2) * 0.5, 1.3 + (i % 3) * 0.2, 0.62));
      parts.head = pivot(0, 2.35, 0.1); parts.head.add(mesh(G.ico(0.38, 0), c)); eyes(parts.head, 0.13, 0.05, 0.32, 0.08); body.add(parts.head);
      parts.armL = pivot(-1.0, 2.0, 0); parts.armR = pivot(1.0, 2.0, 0);
      for (const arm of [parts.armL, parts.armR]) { arm.add(mesh(G.ico(0.35, 0), c, 0, -0.35, 0)); arm.add(mesh(G.ico(0.45, 0), a === c ? c : mat(darken(def.color, 0.8)), 0, -1.0, 0)); arm.add(mesh(G.ico(0.2, 0), glow, 0, -1.05, 0.3)); body.add(arm); }
      parts.legL = pivot(-0.45, 0.85, 0); parts.legR = pivot(0.45, 0.85, 0);
      for (const leg of [parts.legL, parts.legR]) { leg.add(mesh(G.box(0.5, 0.85, 0.55), c, 0, -0.42, 0)); body.add(leg); }
      parts.humanoid = true; h = 3; break;
    }
    case 'treant': {
      body.add(mesh(G.cyl(0.45, 0.6, 1.8, 10), c, 0, 1.3, 0));
      parts.head = pivot(0, 2.4, 0);
      for (let i = 0; i < 4; i++) parts.head.add(mesh(G.ico(0.6 - i * 0.08, 0), mat(def.accent), Math.cos(i * 1.6) * 0.4, 0.3 + i * 0.12, Math.sin(i * 1.6) * 0.4));
      body.add(parts.head);
      eyes(body, 0.15, 1.8, 0.43, 0.08);
      body.add(mesh(G.box(0.4, 0.08, 0.05), mat(0x111111), 0, 1.5, 0.48));
      parts.armL = pivot(-0.55, 1.9, 0); parts.armR = pivot(0.55, 1.9, 0);
      for (const [arm, s] of [[parts.armL, -1], [parts.armR, 1]]) { const br = mesh(G.cyl(0.08, 0.14, 1.3, 10), c, s * 0.2, -0.55, 0); br.rotation.z = s * 0.3; arm.add(br); arm.add(mesh(G.cone(0.06, 0.4, 4), c, s * 0.42, -1.25, 0)); body.add(arm); }
      parts.legL = pivot(-0.3, 0.5, 0); parts.legR = pivot(0.3, 0.5, 0);
      for (const leg of [parts.legL, parts.legR]) { leg.add(mesh(G.cyl(0.18, 0.28, 0.6, 10), c, 0, -0.25, 0)); body.add(leg); }
      parts.humanoid = true; h = 3.2; break;
    }
    case 'flyer': {
      parts.float = true;
      if (def.wings) {
        body.add(mesh(lathe([[0.05, 0.9], [0.3, 1.1], [0.38, 1.5], [0.3, 1.85], [0.15, 1.98]], 18), c));
        parts.head = pivot(0, 2.2, 0); parts.head.add(mesh(G.sph(0.3), a)); cuteEyes(parts.head, 0.1, 0.02, 0.25, 0.9, 0x8a2a1a);
        const beak = mesh(G.cone(0.07, 0.2, 8), mat(0xe8b040), 0, -0.05, 0.3); beak.rotation.x = Math.PI / 2; parts.head.add(beak);
        for (let i = 0; i < 4; i++) { const f = mesh(G.cone(0.05, 0.3, 6), a, (i - 1.5) * 0.08, 0.28, -0.1); f.rotation.x = -0.8; parts.head.add(f); }
        body.add(parts.head);
        parts.wingL = pivot(-0.3, 1.75, 0); parts.wingR = pivot(0.3, 1.75, 0);
        for (const [w, s2] of [[parts.wingL, -1], [parts.wingR, 1]]) for (let i = 0; i < 6; i++) { const f = mesh(G.rbox(0.18, 0.04, 0.6 - i * 0.05, 0.02), i % 2 ? a : c, s2 * (0.15 + i * 0.2), -i * 0.04, -i * 0.04); f.rotation.y = s2 * 0.1 * i; w.add(f); }
        body.add(parts.wingL, parts.wingR);
        for (const s2 of [-1, 1]) body.add(mesh(G.cyl(0.04, 0.03, 0.5, 8), mat(0xe8b040), s2 * 0.12, 0.7, 0));
      } else {
        const robeGeo = lathe([[0.55, 0.35], [0.5, 0.6], [0.4, 1.1], [0.36, 1.6], [0.3, 1.9], [0.12, 2.05]], 28);
        const rp = robeGeo.attributes.position; for (let i = 0; i < rp.count; i++) if (rp.getY(i) < 0.4) { const ang = Math.atan2(rp.getZ(i), rp.getX(i)); rp.setY(i, 0.35 - Math.max(0, Math.sin(ang * 7)) * 0.3); }
        robeGeo.computeVertexNormals();
        const rm = mat(def.color, { opacity: 0.9 }); rm.side = THREE.DoubleSide;
        body.add(mesh(robeGeo, rm));
        body.add(mesh(lathe([[0.42, 0.9], [0.38, 1.2], [0.3, 1.5]], 24), mat(darken(def.color, 0.7), { opacity: 0.85 })));
        parts.head = pivot(0, 2.15, 0);
        put(parts.head, mesh(G.sph(0.34, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.75), mat(darken(def.color, 0.8)))).rotation.x = -0.25;
        put(parts.head, mesh(G.sph(0.25, 16, 12), mat(0x05060a), 0, -0.04, 0.1)).scale.set(1, 1.1, 0.6);
        eyes(parts.head, 0.09, 0.0, 0.25, 0.05);
        body.add(parts.head);
        parts.armL = pivot(-0.42, 1.8, 0); parts.armR = pivot(0.42, 1.8, 0);
        for (const arm of [parts.armL, parts.armR]) { arm.add(mesh(lathe([[0.16, -0.75], [0.12, -0.5], [0.09, -0.1]], 14), mat(def.color, { opacity: 0.85 }))); arm.add(mesh(G.cone(0.05, 0.25, 6), mat(def.accent, { emissive: def.glow || def.accent, ei: 0.6 }), 0, -0.85, 0)); body.add(arm); }
        parts.humanoid = true;
      }
      if (def.glow) body.add(mesh(G.ico(0.14, 1), glow, 0, 1.55, 0.4));
      h = 2.7; break;
    }
    case 'drake': {
      const bd = mesh(G.cap(0.45, 0.7, 16), c, 0, 1.0, 0); bd.rotation.x = Math.PI / 2; body.add(bd);
      const belly = mesh(G.sph(0.4, 16, 12), mat(lighten(def.accent, 0.1)), 0, 0.88, 0.2); belly.scale.set(0.8, 0.8, 1.1); body.add(belly);
      for (let i = 0; i < 7; i++) { const sp = mesh(G.cone(0.07, 0.2, 6), a, 0, 1.46 - Math.abs(i - 2) * 0.03, 0.55 - i * 0.2); sp.rotation.x = -0.3; body.add(sp); }
      parts.head = pivot(0, 1.45, 0.85);
      parts.head.add(mesh(G.rbox(0.42, 0.36, 0.5, 0.12), c, 0, 0, 0.12));
      parts.head.add(mesh(G.rbox(0.3, 0.2, 0.36, 0.08), c, 0, -0.08, 0.45));
      cuteEyes(parts.head, 0.13, 0.08, 0.33, 0.85, def.ranged ? 0xd02a1a : 0x1a4ad0);
      for (const s2 of [-1, 1]) { const hn = mesh(lathe([[0.05, 0], [0.04, 0.15], [0.005, 0.35]], 8), mat(0xf0e6d0), s2 * 0.13, 0.15, -0.05); hn.rotation.x = -0.9; hn.rotation.z = -s2 * 0.25; parts.head.add(hn); }
      body.add(parts.head);
      const ws = new THREE.Shape(); ws.moveTo(0, 0); ws.lineTo(1.3, 0.35); ws.quadraticCurveTo(1.2, -0.05, 1.05, -0.25); ws.quadraticCurveTo(0.85, -0.12, 0.72, -0.4); ws.quadraticCurveTo(0.55, -0.22, 0.38, -0.45); ws.quadraticCurveTo(0.22, -0.2, 0, -0.3); ws.closePath();
      const wg = new THREE.ShapeGeometry(ws, 12); wg.rotateX(-Math.PI / 2);
      const wm = new THREE.MeshToonMaterial({ color: def.accent, gradientMap: toonRamp, side: THREE.DoubleSide });
      parts.wingL = pivot(-0.35, 1.35, 0.1); parts.wingR = pivot(0.35, 1.35, 0.1);
      { const w = new THREE.Mesh(wg, wm); w.scale.x = -1; w.userData.noOutline = true; w.castShadow = true; parts.wingL.add(w); const b = mesh(G.cyl(0.035, 0.02, 1.35, 6), c, -0.65, 0.02, 0.17); b.rotation.z = Math.PI / 2; b.rotation.y = 0.26; parts.wingL.add(b); }
      { const w = new THREE.Mesh(wg, wm); w.userData.noOutline = true; w.castShadow = true; parts.wingR.add(w); const b = mesh(G.cyl(0.035, 0.02, 1.35, 6), c, 0.65, 0.02, 0.17); b.rotation.z = Math.PI / 2; b.rotation.y = -0.26; parts.wingR.add(b); }
      body.add(parts.wingL, parts.wingR);
      for (const [x, z] of [[-.28, .4], [.28, .4], [-.28, -.4], [.28, -.4]]) { const l = pivot(x, 0.72, z); l.add(mesh(G.cap(0.09, 0.32, 10), c, 0, -0.28, 0)); l.add(mesh(G.rbox(0.16, 0.08, 0.2, 0.03), c, 0, -0.6, 0.04)); body.add(l); parts.legs.push(l); }
      const tail = mesh(lathe([[0.22, 0], [0.15, 0.5], [0.08, 1.0], [0.0, 1.3]], 12), c, 0, 0.95, -0.6); tail.rotation.x = -1.9; body.add(tail);
      h = 2.0; break;
    }
  }
  if (def.outline !== false) addOutline(body);
  body.scale.setScalar(def.scale || 1);
  root.userData = { parts, kind: def.model, height: h * (def.scale || 1), body };
  return root;
}

