// Secondary motion for cape and hair bones (animator, 2026-12). Cheap verlet spring per bone, run AFTER the
// AnimationMixer each frame, so it works for every clip and reacts to real movement (running, turning, knockback).
//   import { attachSway } from './sway.js';
//   const sway = attachSway(bonesMap);         // Map name -> THREE.Bone (assets.js G.bones), call once after assembly
//   sway.update(dt);                           // every frame, right after G.mixer.update(dt)
//   sway.reset();                              // after teleports / zone loads (snaps the springs to the pose)
// Chains handled (if present): capeA>capeB, hairA1>A2>A3 (pony/braid), hairB1>B2 (long), hairL1>L2, hairR1>R2 (twin).
// Cost: ~11 bones x 2 substeps of vector math per hero; skip it for far LODs (call with dt = 0 or don't call).
import * as THREE from 'three';

const CHAINS = [
  { bones: ['capeA', 'capeB'], k: 0.05, damp: 0.86, air: 1.1, grav: 9.8, cape: true, cone: 80 },
  { bones: ['hairA1', 'hairA2', 'hairA3'], k: 0.12, damp: 0.84, air: 0.5, grav: 9.8, cone: 45 },
  { bones: ['hairB1', 'hairB2'], k: 0.16, damp: 0.84, air: 0.45, grav: 9.8, cone: 65 },
  { bones: ['hairL1', 'hairL2'], k: 0.12, damp: 0.84, air: 0.5, grav: 9.8, cone: 65 },
  { bones: ['hairR1', 'hairR2'], k: 0.12, damp: 0.84, air: 0.5, grav: 9.8, cone: 65 },
];
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();
const STEP = 1 / 60;

export function attachSway(bones, opts = {}) {
  const chains = [];
  for (const def of CHAINS) {
    const list = def.bones.map((n) => bones.get(n)).filter(Boolean);
    if (!list.length) continue;
    const links = list.map((b, i) => {
      const next = list[i + 1];
      const len = next ? next.position.length() : (list[i - 1] ? b.position.length() * 0.9 : 0.25);
      return { b, len: Math.max(0.05, len), p: new THREE.Vector3(), pp: new THREE.Vector3(), anim: new THREE.Quaternion(), rest: b.quaternion.clone() };
    });
    chains.push({ def, links, root: list[0].parent, init: false });
  }
  const scale = opts.stiffness ?? 1;
  // rest-pose frames: chest forward axis (cape limit) and head collider (hair), in bone-local space
  let top = bones.get('hips'); while (top?.parent) top = top.parent;
  const chest = bones.get('chest'), headBone = bones.get('head');
  top?.updateMatrixWorld(true);
  const fwdW = new THREE.Vector3(0, 0, 1).applyQuaternion(top ? top.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion());
  const chestFwd = chest ? fwdW.clone().applyQuaternion(chest.getWorldQuaternion(new THREE.Quaternion()).invert()) : null;
  const headC = headBone ? headBone.worldToLocal(headBone.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.12, -0.01).applyQuaternion(top.getWorldQuaternion(new THREE.Quaternion())))) : null;
  const HEAD_R = opts.headRadius ?? 0.15;
  let acc = 0;
  function snap(ch) {
    for (const L of ch.links) { L.b.updateMatrixWorld(true); tipOf(L, L.p); L.pp.copy(L.p); }
    ch.init = true;
  }
  function tipOf(L, out) { return out.set(0, L.len, 0).applyMatrix4(L.b.matrixWorld); } // bone points along local +Y
  function step(ch, h) {
    const { def, links } = ch;
    for (const L of links) L.anim.copy(L.b.quaternion); // animated local rotation (target)
    for (const L of links) {
      const b = L.b;
      b.updateMatrixWorld(true);
      const head = _a.setFromMatrixPosition(b.matrixWorld);
      const target = tipOf(L, _b);                                            // where the clip puts the tip
      // verlet: inertia with world-space air drag, gravity, then a soft pull back toward the animated pose
      const vel = _c.subVectors(L.p, L.pp);
      L.pp.copy(L.p);
      L.p.addScaledVector(vel, def.damp * Math.max(0, 1 - def.air * h));
      L.p.y -= def.grav * h * h;
      L.p.lerp(target, def.k * scale);
      // cone limit around the target direction (stability + no whip-overs), and the floor
      const dT = _c.subVectors(target, head).normalize(), dP = _b.subVectors(L.p, head); const lp = dP.length() || 1e-6; dP.divideScalar(lp);
      const ang = Math.acos(Math.max(-1, Math.min(1, dT.dot(dP)))), lim = (def.cone ?? 75) * Math.PI / 180;
      if (ang > lim) { _q.setFromUnitVectors(dT, dP); const ax = new THREE.Vector3(_q.x, _q.y, _q.z).normalize(); dP.copy(dT).applyAxisAngle(ax, lim); L.p.copy(head).addScaledVector(dP, lp); }
      if (L.p.y < (opts.floor ?? 0.03)) L.p.y = opts.floor ?? 0.03;
      // keep the bone length
      const d = _c.subVectors(L.p, head); const len = d.length() || 1e-6; L.p.copy(head).addScaledVector(d, L.len / len);
      // cape stays behind the body: no further forward than 0.04 in front of its own attach plane
      if (def.cape && chest && chestFwd) { // cape stays behind its attach line (no swinging through the legs/torso)
        const f = _c.copy(chestFwd).applyQuaternion(chest.getWorldQuaternion(_q2)).normalize();
        const a0 = _b.setFromMatrixPosition(links[0].b.matrixWorld);
        const over = _a.subVectors(L.p, a0).dot(f) - 0.02; if (over > 0) L.p.addScaledVector(f, -over);
        _a.setFromMatrixPosition(b.matrixWorld);
      } else if (!def.cape && headBone && headC) { // hair tips stay outside a sphere around the skull
        const c = _c.copy(headC).applyMatrix4(headBone.matrixWorld); const dd = _b.subVectors(L.p, c), dl = dd.length();
        if (dl < HEAD_R) L.p.copy(c).addScaledVector(dd, HEAD_R / Math.max(1e-5, dl));
      }
      // rotate the bone so its +Y points at the simulated tip (world delta, applied in parent space)
      const cur = _b.subVectors(tipOf(L, _b), head).normalize();
      const want = _c.subVectors(L.p, head).normalize();
      _q.setFromUnitVectors(cur, want);
      const wq = b.getWorldQuaternion(_q2); const nwq = _q.multiply(wq);
      const pq = b.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
      b.quaternion.copy(pq.multiply(nwq));
      b.updateMatrixWorld(true);
    }
  }
  return {
    update(dt) {
      if (!(dt > 0)) return;
      for (const ch of chains) if (!ch.init) snap(ch);
      acc = Math.min(acc + dt, STEP * 4);
      const n = Math.max(1, Math.floor(acc / STEP)); acc -= n * STEP;
      // the mixer wrote the animated pose; substeps re-simulate from it (the anim rotations are restored each substep)
      // target pose = the rest rotation (clips don't key these bones; the mixer never resets them), unless opts.keyed
      for (const ch of chains) { const keep = ch.links.map((L) => (opts.keyed ? L.b.quaternion.clone() : L.rest)); for (let i = 0; i < n; i++) { ch.links.forEach((L, j) => L.b.quaternion.copy(keep[j])); step(ch, STEP); } }
    },
    reset() { for (const ch of chains) { ch.init = false; for (const L of ch.links) L.b.quaternion.copy(L.rest); } },
    chains,
  };
}
