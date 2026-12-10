// Zone construction: terrain, decor, buildings, dungeons, portals.
import * as THREE from 'three';
import { mat, nameplate } from './models.js';

// ---- seeded noise ----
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

// ---- procedural textures (no image files) ----
const texCache = {};
function noiseTex(kind) {
  if (texCache[kind]) return texCache[kind];
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), img = x.createImageData(N, N), r = rng(kind.length * 97 + 13);
  const base = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) base[i] = r();
  const at = (px, py) => base[((py + N) % N) * N + ((px + N) % N)];
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    let v;
    if (kind === 'ground') {
      const bl = (sc) => { const fx = px / sc, fy = py / sc, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0; const a = at(x0 * 7, y0 * 7), b = at(x0 * 7 + 7, y0 * 7), cc = at(x0 * 7, y0 * 7 + 7), d = at(x0 * 7 + 7, y0 * 7 + 7); return a + (b - a) * tx + (cc - a) * ty + (a - b - cc + d) * tx * ty; };
      v = 0.8 + (at(px, py) - 0.5) * 0.12 + (bl(4) - 0.5) * 0.16 + (bl(16) - 0.5) * 0.2;
    }
    else if (kind === 'brick') {
      const row = Math.floor(py / 21), bx = (px + (row % 2) * 24) % 48, by = py % 21;
      const edge = bx < 3 || by < 3;
      const id = Math.floor((px + (row % 2) * 24) / 48) * 13 + row * 7;
      v = edge ? 0.35 : 0.72 + (base[(id * 97) % (N * N)] - 0.5) * 0.3 + (at(px, py) - 0.5) * 0.14 - (by > 15 ? 0.06 : 0);
    }
    else { // stone tiles
      const tx = Math.floor((px + (Math.floor(py / 32) % 2) * 16) / 32), ty = Math.floor(py / 32);
      const gx = (px + (Math.floor(py / 32) % 2) * 16) % 32, gy = py % 32;
      const edge = gx < 2 || gy < 2;
      v = edge ? 0.45 : 0.78 + (base[(ty * 31 + tx * 17) % (N * N)] - 0.5) * 0.25 + (at(px, py) - 0.5) * 0.12;
    }
    const k = (py * N + px) * 4, b = Math.max(0, Math.min(255, v * 255));
    img.data[k] = img.data[k + 1] = img.data[k + 2] = b; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return (texCache[kind] = t);
}
function skyDome(top, horizon, sunDir) {
  const geo = new THREE.SphereGeometry(360, 32, 16);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(top) }, hor: { value: new THREE.Color(horizon) }, sun: { value: sunDir.clone().normalize() } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 hor; uniform vec3 sun; varying vec3 vP; void main(){ float h = clamp(vP.y*1.6+0.05,0.0,1.0); vec3 c = mix(hor, top, pow(h,0.7)); float s = max(dot(vP, sun),0.0); c += vec3(1.0,0.85,0.6)*(pow(s,600.0)*1.6 + pow(s,12.0)*0.18); gl_FragColor = vec4(c,1.0); }',
  });
  const sky = new THREE.Mesh(geo, m); sky.renderOrder = -1; sky.frustumCulled = false; sky.userData.dyn = true;
  return sky;
}

const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz;
  let t = l ? ((px - ax) * dx + (pz - az) * dz) / l : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
};

export function buildZone(key, Z, scene, opts = {}) {
  const group = new THREE.Group(); scene.add(group);
  const animated = []; // {update(t)}
  const obstacles = []; // {x,z,r}
  const noise = makeNoise(Z.seed || 1);
  const R = rng(Z.seed * 31 + 5);
  scene.background = new THREE.Color(Z.sky);
  if (Z.kind !== 'dungeon') {
    const top = new THREE.Color(Z.sky).multiplyScalar(Z.snow ? 0.85 : 0.72), hor = new THREE.Color(Z.fog);
    const sky = skyDome(top, hor, new THREE.Vector3(30, 40, 20)); group.add(sky);
    animated.push({ update: (t, dt, focus) => sky.position.copy(focus) });
  }
  scene.fog = new THREE.Fog(Z.fog, Z.kind === 'dungeon' ? 22 : 60, Z.kind === 'dungeon' ? 80 : 190);

  const isDungeon = Z.kind === 'dungeon';
  const half = (Z.size || 200) / 2;
  // flat spots: spawn, portals, npcs
  const flats = [];
  if (!isDungeon) {
    flats.push([Z.spawn[0], Z.spawn[1], 14]);
    Z.portals.forEach((p) => flats.push([p.x, p.z, 7]));
    Z.npcs.forEach((n) => flats.push([n.x, n.z, Z.kind === 'town' ? 6 : 12]));
    if (Z.kind === 'town') flats.push([0, 0, 40]);
  }
  // roads: from spawn to each portal (fields), plaza to portals (town)
  const roads = [];
  if (!isDungeon) {
    const o = Z.kind === 'town' ? [0, 0] : Z.spawn;
    Z.portals.forEach((p) => roads.push([o[0], o[1], p.x, p.z]));
  }

  let heightAt;
  if (isDungeon) heightAt = () => 0;
  else {
    const amp = Z.kind === 'town' ? 2.5 : Z.kind === 'pvp' ? 5 : 9;
    heightAt = (x, z) => {
      let h = (noise(x / 38 + 50, z / 38 + 50) - 0.45) * amp * 2;
      for (const [fx, fz, fr] of flats) { const d = Math.hypot(x - fx, z - fz); if (d < fr * 1.6) h *= smooth(fr * 0.7, fr * 1.6, d); }
      for (const [ax, az, bx, bz] of roads) { const d = segDist(x, z, ax, az, bx, bz); if (d < 6) h *= 0.4 + 0.6 * smooth(1, 6, d); }
      const edge = Math.max(Math.abs(x), Math.abs(z));
      h += smooth(half - 10, half + 6, edge) * 30 * (0.6 + noise(x / 9, z / 9));
      return h;
    };
  }
  const roadAt = (x, z) => { for (const r of roads) if (segDist(x, z, ...r) < 3.2) return true; return false; };

  // ---- ground ----
  const pal = Z.ground.map((c) => new THREE.Color(c));
  if (!isDungeon) {
    const size = Z.size, seg = Math.min(220, Math.round(size / 1.1));
    const geo = new THREE.PlaneGeometry(size, size, seg, seg); geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3), col = new THREE.Color();
    const road = new THREE.Color(Z.snow ? 0xb8c8d4 : Z.lava ? 0x2a201c : 0xa48a5c);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), y = heightAt(x, z);
      pos.setY(i, y);
      const n = noise(x / 12, z / 12);
      col.copy(pal[0]).lerp(pal[1], n);
      if (y > 6) col.lerp(pal[2], Math.min(1, (y - 6) / 10));
      if (roadAt(x, z)) col.lerp(road, 0.85);
      col.multiplyScalar(0.92 + R() * 0.12);
      cols.set([col.r, col.g, col.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    const gtex = noiseTex('ground').clone(); gtex.needsUpdate = true; gtex.repeat.set(size / 7, size / 7);
    const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: gtex, roughness: Z.snow ? 0.7 : 0.95 }));
    ground.receiveShadow = true; group.add(ground);
  }

  // ---- dungeon geometry ----
  let walkable;
  if (isDungeon) {
    const rooms = Z.rooms.map(([x, z, r]) => ({ x, z, r }));
    const cors = [];
    for (let i = 1; i < rooms.length; i++) cors.push([rooms[i - 1].x, rooms[i - 1].z, rooms[i].x, rooms[i].z]);
    walkable = (x, z) => rooms.some((r) => Math.hypot(x - r.x, z - r.z) < r.r - 0.8) || cors.some((c) => segDist(x, z, ...c) < 2.6);
    const stone = noiseTex('stone');
    const mkFloor = (c) => { const t = stone.clone(); t.needsUpdate = true; t.repeat.set(6, 6); return new THREE.MeshStandardMaterial({ color: new THREE.Color(c).multiplyScalar(1.5), map: t, roughness: Z.key === 'sepulcher' || key === 'sepulcher' ? 0.35 : 0.85 }); };
    const floorM = mkFloor(Z.ground[0]), floorB = mkFloor(Z.ground[1]), wallM = mat(Z.ground[2], { flat: true, rough: 0.9 });
    rooms.forEach((r, i) => {
      const f = new THREE.Mesh(new THREE.CircleGeometry(r.r, 20), i % 2 ? floorB : floorM); f.rotation.x = -Math.PI / 2; f.position.set(r.x, 0.01, r.z); f.receiveShadow = true; group.add(f);
      const brick = noiseTex('brick');
      const wallMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(Z.ground[2]).lerp(new THREE.Color(0xffffff), 0.35), map: brick, roughness: 0.9 });
      const segs = Math.max(10, Math.round(r.r * 1.6)), wh = 7;
      for (let k = 0; k < segs; k++) {
        const a = (k + 0.5) / segs * Math.PI * 2, px = r.x + Math.cos(a) * (r.r + 0.7), pz = r.z + Math.sin(a) * (r.r + 0.7);
        if (cors.some((c) => segDist(px, pz, ...c) < 3.3)) continue;
        const w = (2 * Math.PI * (r.r + 0.7)) / segs + 0.25;
        const g = new THREE.BoxGeometry(w, wh, 1.4); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 4, uv.getY(i) * wh / 4);
        const b = new THREE.Mesh(g, wallMat); b.position.set(px, wh / 2, pz); b.rotation.y = -a + Math.PI / 2; b.castShadow = b.receiveShadow = true; group.add(b);
        if (k % 3 === 0) { const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, wh + 0.4, 10), wallM); col.position.set(r.x + Math.cos(a) * (r.r - 0.1), wh / 2, r.z + Math.sin(a) * (r.r - 0.1)); group.add(col); }
        if (Z.lava ? false : R() < 0.35) { const moss = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, 0.8 + R() * 1.5, 0.15), mat(Z.key === 'sepulcher' || key === 'sepulcher' ? 0xbfe6ff : 0x3e7a2a)); moss.position.set(r.x + Math.cos(a) * (r.r + 0.02), wh - 0.6, r.z + Math.sin(a) * (r.r + 0.02)); moss.rotation.y = -a + Math.PI / 2; group.add(moss); }
      }
    });
    cors.forEach(([ax, az, bx, bz]) => {
      const len = Math.hypot(bx - ax, bz - az), ang = Math.atan2(bx - ax, bz - az);
      const f = new THREE.Mesh(new THREE.PlaneGeometry(5.6, len), floorM); floorM.map.repeat.set(6, 6); f.rotation.x = -Math.PI / 2; f.rotation.z = -ang;
      f.position.set((ax + bx) / 2, 0.005, (az + bz) / 2); f.receiveShadow = true; group.add(f);
      const brick = noiseTex('brick');
      const cwm = new THREE.MeshStandardMaterial({ color: new THREE.Color(Z.ground[2]).lerp(new THREE.Color(0xffffff), 0.35), map: brick, roughness: 0.9 });
      const r0 = rooms.find((r) => r.x === ax && r.z === az), r1 = rooms.find((r) => r.x === bx && r.z === bz);
      const startD = r0.r + 0.2, endD = len - r1.r - 0.2, cl = endD - startD;
      if (cl > 0.5) for (const sd of [-1, 1]) {
        const t = (startD + cl / 2) / len, cx = ax + (bx - ax) * t, cz = az + (bz - az) * t;
        const nx = Math.cos(ang) * sd * 3.5, nz = -Math.sin(ang) * sd * 3.5;
        const g = new THREE.BoxGeometry(1.4, 6, cl); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * cl / 4, uv.getY(i) * 1.5);
        const w = new THREE.Mesh(g, cwm); w.position.set(cx + nx, 3, cz + nz); w.rotation.y = ang; w.castShadow = w.receiveShadow = true; group.add(w);
      }
    });
    // torches in every room
    rooms.forEach((r, i) => {
      const tc = Z.lava ? 0xff6a1a : Z.key === 'sepulcher' || key === 'sepulcher' ? 0x7fd8ff : 0x8aff6a;
      for (let k = 0; k < 2; k++) {
        const a = k * Math.PI + i, tx = r.x + Math.cos(a) * (r.r - 1.2), tz = r.z + Math.sin(a) * (r.r - 1.2);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 2, 5), mat(0x3a2a1a)); post.position.set(tx, 1, tz); group.add(post);
        const fl = new THREE.Mesh(new THREE.IcosahedronGeometry(0.25, 0), mat(tc, { emissive: tc, ei: 1.5 })); fl.position.set(tx, 2.2, tz); fl.userData.dyn = true; group.add(fl);
        animated.push({ update: (t) => { fl.scale.setScalar(1 + Math.sin(t * 9 + k + i) * 0.15); } });
        if (!opts.low) { const L = new THREE.PointLight(tc, 40, 28, 1.5); L.position.set(tx, 2.6, tz); group.add(L); }
      }
      // rubble / bones decor
      for (let k = 0; k < 5; k++) {
        const a = R() * 6.28, d = R() * (r.r - 2.5);
        const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.2 + R() * 0.35, 0), wallM); s.position.set(r.x + Math.cos(a) * d, 0.15, r.z + Math.sin(a) * d); group.add(s);
      }
    });
    if (Z.lava) rooms.forEach((r, i) => { if (i % 2) { const lv = new THREE.Mesh(new THREE.CircleGeometry(2.2, 10), mat(0xff4a00, { emissive: 0xff3a00, ei: 1.2 })); lv.rotation.x = -Math.PI / 2; lv.position.set(r.x + r.r * 0.45, 0.03, r.z - r.r * 0.3); group.add(lv); obstacles.push({ x: lv.position.x, z: lv.position.z, r: 2.4 }); } });
    Z._rooms = rooms;
  } else {
    const lim = half - 8;
    walkable = (x, z) => Math.abs(x) < lim && Math.abs(z) < lim;
  }

  // ---- decor for open zones ----
  const occupied = (x, z, pad = 0) => flats.some(([fx, fz, fr]) => Math.hypot(x - fx, z - fz) < fr + 3 + pad) || roadAt(x, z) || Math.hypot(x - (Z.portals?.[0]?.x ?? 999), z - (Z.portals?.[0]?.z ?? 999)) < 6;
  function scatterInstanced(geo, material, count, minS, maxS, yOff, collideR, filter) {
    const im = new THREE.InstancedMesh(geo, material, count); im.castShadow = true;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    let n = 0, tries = 0;
    const placed = [];
    while (n < count && tries++ < count * 20) {
      const x = (R() * 2 - 1) * (half - 4), z = (R() * 2 - 1) * (half - 4);
      if (occupied(x, z) || (filter && !filter(x, z))) continue;
      const sc = minS + R() * (maxS - minS);
      q.setFromEuler(new THREE.Euler(0, R() * 6.28, 0)); s.set(sc, sc, sc); p.set(x, heightAt(x, z) + yOff * sc, z);
      m4.compose(p, q, s); im.setMatrixAt(n++, m4); placed.push([x, z, sc]);
      if (collideR && Math.max(Math.abs(x), Math.abs(z)) < half - 6) obstacles.push({ x, z, r: collideR * sc });
    }
    im.count = n; group.add(im);
    return placed;
  }
  if (!isDungeon) {
    const spawnClear = (x, z) => !(Z.spawns || []).some(([, , , , cx, cz, r]) => Math.hypot(x - cx, z - cz) < r * 0.55);
    if (Z.snow) {
      const tr = scatterInstanced(new THREE.CylinderGeometry(0.2, 0.3, 1.6, 5), mat(0x5a4030), 140, 0.9, 1.6, 0.8, 0.7, spawnClear);
      placeFoliage(tr, new THREE.ConeGeometry(1.4, 3.6, 6), mat(0x2e5a46), 2.8);
      placeFoliage(tr, new THREE.ConeGeometry(1.0, 1.4, 6), mat(0xf4f8fb), 4.2);
      scatterInstanced(new THREE.OctahedronGeometry(0.8, 0), mat(0x9fdcff, { emissive: 0x5ab0ff, ei: 0.4, opacity: 0.85 }), 40, 0.6, 1.8, 0.6, 0.6);
      scatterInstanced(new THREE.DodecahedronGeometry(1, 0), mat(0x9aaab4), 60, 0.6, 2, 0.3, 0.9);
    } else if (Z.lava) {
      const tr = scatterInstanced(new THREE.CylinderGeometry(0.12, 0.25, 3, 5), mat(0x2a1e18), 60, 0.8, 1.4, 1.5, 0.4, spawnClear);
      scatterInstanced(new THREE.DodecahedronGeometry(1.4, 0), mat(0x3a2e28), 120, 0.5, 2.6, 0.2, 1.2);
      scatterInstanced(new THREE.ConeGeometry(1.2, 3.5, 5), mat(0x2e2420), 40, 0.8, 2.2, 1.6, 1.0);
      // lava pools
      for (let i = 0; i < 14; i++) {
        let x, z, k = 0; do { x = (R() * 2 - 1) * (half - 25); z = (R() * 2 - 1) * (half - 25); } while ((occupied(x, z, 6) || !spawnClear(x, z)) && k++ < 30);
        const r = 2.5 + R() * 3.5;
        const lv = new THREE.Mesh(new THREE.CircleGeometry(r, 12), mat(0xff4a00, { emissive: 0xff3a00, ei: 1.1 })); lv.rotation.x = -Math.PI / 2; lv.position.set(x, heightAt(x, z) + 0.15, z); group.add(lv);
        obstacles.push({ x, z, r: r + 0.4 });
        animated.push({ update: (t) => { lv.material.emissiveIntensity = 1 + Math.sin(t * 2 + i) * 0.25; } });
      }
    } else {
      const dark = Z.dark;
      const count = Z.kind === 'town' ? 50 : Z.kind === 'pvp' ? 60 : 170;
      const tr = scatterInstanced(new THREE.CylinderGeometry(0.2, 0.34, 2, 9), mat(dark ? 0x3a2a22 : 0x6a4a2e, { rough: 0.95 }), count, 0.9, 1.7, 1, 0.7, (x, z) => spawnClear(x, z) && (Z.kind !== 'town' || Math.hypot(x, z) > 42));
      if (dark) { placeFoliage(tr, new THREE.ConeGeometry(1.7, 3.2, 9), mat(0x1f3a2a, { flat: true }), 3.0); placeFoliage(tr, new THREE.ConeGeometry(1.35, 2.8, 9), mat(0x264a32, { flat: true }), 4.3); placeFoliage(tr, new THREE.ConeGeometry(0.95, 2.4, 9), mat(0x2e5a3a, { flat: true }), 5.6); }
      else { placeFoliage(tr, new THREE.IcosahedronGeometry(1.7, 1), mat(Z.kind === 'pvp' ? 0x7a7a3a : 0x3f8a3a, { flat: true }), 3.1); placeFoliage(tr, new THREE.IcosahedronGeometry(1.25, 1), mat(Z.kind === 'pvp' ? 0x8a8a4a : 0x4e9e40, { flat: true }), 3.6, 0.9); placeFoliage(tr, new THREE.IcosahedronGeometry(1.0, 1), mat(Z.kind === 'pvp' ? 0x9a9a5a : 0x62b44e, { flat: true }), 4.4, -0.6); }
      scatterInstanced(new THREE.DodecahedronGeometry(0.9, 0), mat(dark ? 0x4a4e52 : 0x8a8a82), Z.kind === 'town' ? 20 : 60, 0.5, 1.8, 0.3, 0.8);
      if (!dark && Z.kind !== 'pvp') { // flowers & bushes
        scatterInstanced(new THREE.IcosahedronGeometry(0.6, 0), mat(0x4e9a3a), 90, 0.6, 1.2, 0.3, 0);
        scatterInstanced(new THREE.SphereGeometry(0.12, 4, 3), mat(0xffe36a), 120, 0.8, 1.4, 0.15, 0);
        scatterInstanced(new THREE.SphereGeometry(0.12, 4, 3), mat(0xff7aa8), 120, 0.8, 1.4, 0.15, 0);
      }
      if (dark) scatterInstanced(new THREE.CylinderGeometry(0.15, 0.25, 0.5, 6), mat(0xbfa6ff, { emissive: 0x8a6aff, ei: 0.8 }), 70, 0.6, 1.5, 0.25, 0);
    }
    function placeFoliage(trunks, geo, material, y, off = 0) {
      const im = new THREE.InstancedMesh(geo, material, trunks.length); im.castShadow = true; im.receiveShadow = true;
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
      trunks.forEach(([x, z, sc], i) => { q.setFromEuler(new THREE.Euler(R() * 0.3, R() * 6, R() * 0.3)); m4.compose(new THREE.Vector3(x + off * sc, heightAt(x, z) + y * sc, z + off * 0.5 * sc), q, new THREE.Vector3(sc, sc * (0.9 + R() * 0.2), sc)); im.setMatrixAt(i, m4); });
      group.add(im);
    }
    // grass blades (instanced, tinted per blade)
    if (!Z.snow && !Z.lava && !opts.low) {
      const cnt = Z.kind === 'town' ? 9000 : 16000;
      const bg = new THREE.ConeGeometry(0.05, 0.55, 3); bg.translate(0, 0.275, 0);
      { const p = bg.attributes.position, cc = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const k = 0.45 + (p.getY(i) / 0.55) * 0.85; cc.set([k, k, k], i * 3); } bg.setAttribute('color', new THREE.BufferAttribute(cc, 3)); }
      const gm = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
      const im = new THREE.InstancedMesh(bg, gm, cnt); im.receiveShadow = true;
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color(), gc = [new THREE.Color(Z.ground[0]), new THREE.Color(Z.ground[1])];
      let n = 0;
      for (let i = 0; i < cnt * 3 && n < cnt; i++) {
        const x = (R() * 2 - 1) * (half - 10), z = (R() * 2 - 1) * (half - 10);
        if (roadAt(x, z) || (Z.kind === 'town' && Math.hypot(x, z) < 27)) continue;
        const sc = 0.55 + R() * 0.6;
        q.setFromEuler(new THREE.Euler((R() - 0.5) * 0.7, R() * 6.28, (R() - 0.5) * 0.5));
        m4.compose(new THREE.Vector3(x, heightAt(x, z) - 0.05, z), q, new THREE.Vector3(sc, sc * (0.7 + R() * 0.8), sc));
        im.setMatrixAt(n, m4); col.copy(gc[0]).lerp(gc[1], R()).multiplyScalar(0.7 + R() * 0.45); im.setColorAt(n, col); n++;
      }
      im.count = n; group.add(im);
    }
    // ambient particles
    const pc = Z.snow ? 500 : Z.dark ? 120 : Z.lava ? 200 : 0;
    if (pc && !opts.low) {
      const pg = new THREE.BufferGeometry(), arr = new Float32Array(pc * 3);
      for (let i = 0; i < pc; i++) arr.set([(R() * 2 - 1) * 60, R() * 25, (R() * 2 - 1) * 60], i * 3);
      pg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: Z.snow ? 0xffffff : Z.dark ? 0xd4ff6a : 0xff8a3a, size: Z.snow ? 0.25 : 0.2, transparent: true, opacity: 0.85 }));
      group.add(pts);
      animated.push({ update: (t, dt, focus) => {
        pts.position.set(focus.x, 0, focus.z);
        const a = pg.attributes.position;
        for (let i = 0; i < pc; i++) {
          let y = a.getY(i) + (Z.snow ? -2.2 : Z.lava ? 1.4 : Math.sin(t + i) * 0.3) * dt;
          if (y < 0) y = 25; if (y > 25) y = 0;
          a.setY(i, y);
        }
        a.needsUpdate = true;
      } });
    }
  }

  // ---- town buildings ----
  if (Z.kind === 'town') buildTown(group, heightAt, obstacles, animated, R);
  // camps for field npc
  if (Z.kind === 'field' || Z.kind === 'pvp') Z.npcs.forEach((n) => buildCamp(group, n.x, n.z, heightAt, obstacles, animated, Z.kind === 'pvp'));
  if (Z.kind === 'pvp') buildWarfront(group, heightAt, obstacles, R);

  mergeStatic(group);

  // ---- portals ----
  const portals = [];
  let portalList = Z.portals;
  if (isDungeon) { const [x0, z0, r0] = Z.rooms[0], [x1, z1] = Z.rooms[1], L = Math.hypot(x1 - x0, z1 - z0); const px = (z1 - z0) / L, pz = -(x1 - x0) / L; portalList = [{ to: Z.exitTo, x: x0 + px * (r0 - 3), z: z0 + pz * (r0 - 3), label: 'Exit' }]; }
  portalList.forEach((p) => {
    const g = new THREE.Group();
    const y = heightAt(p.x, p.z);
    const col = isDungeon || /Dungeon/.test(p.label) ? 0xb04aff : p.to === 'warfront' ? 0xff4a4a : 0x4ad6ff;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2, 0.28, 6, 18), mat(0x6a6a7a)); ring.position.y = 2.3; g.add(ring);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.8, 18), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.7, side: THREE.DoubleSide })); disc.position.y = 2.3; g.add(disc);
    for (let i = 0; i < 6; i++) { const r = new THREE.Mesh(new THREE.OctahedronGeometry(0.18), mat(col, { emissive: col, ei: 1 })); g.add(r); animated.push({ update: (t) => { const a = t * 1.5 + i * 1.05; r.position.set(Math.cos(a) * 2.6, 2.3 + Math.sin(a) * 2.6, 0); } }); }
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.9, 0.4, 10), mat(0x7a7a84)); base.position.y = 0.1; g.add(base);
    const tag = nameplate(p.label, '#bfefff'); tag.position.y = 5.2; g.add(tag);
    g.position.set(p.x, y, p.z);
    // face toward map centre
    g.rotation.y = Math.atan2(-p.x, -p.z);
    animated.push({ update: (t) => { disc.material.opacity = 0.55 + Math.sin(t * 3) * 0.15; disc.rotation.z = t; } });
    group.add(g);
    portals.push({ ...p, pos: new THREE.Vector3(p.x, y, p.z) });
  });

  return {
    group, heightAt, walkable, obstacles, portals, animated,
    dispose() { scene.remove(group); group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material?.map) o.material.map.dispose(); }); },
  };
}

function house(group, x, z, w, d, rot, heightAt, obstacles, colors) {
  const g = new THREE.Group();
  const y = heightAt(x, z);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 4, d), mat(colors[0])); wall.position.y = 2; wall.castShadow = wall.receiveShadow = true; g.add(wall);
  const beams = mat(0x5a3a22);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4.1, 0.3), beams); b.position.set(sx * w / 2, 2, sz * d / 2); g.add(b); }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, 3.2, 4), mat(colors[1])); roof.position.y = 5.6; roof.rotation.y = Math.PI / 4; roof.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d)); roof.castShadow = true; g.add(roof);
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.2, 0.1), beams); door.position.set(0, 1.1, d / 2 + 0.05); g.add(door);
  for (const sx of [-1, 1]) { const win = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.1), mat(0xffe08a, { emissive: 0xffc04a, ei: 0.5 })); win.position.set(sx * w * 0.3, 2.5, d / 2 + 0.05); g.add(win); }
  const chim = new THREE.Mesh(new THREE.BoxGeometry(0.6, 2, 0.6), mat(0x7a6a62)); chim.position.set(w * 0.25, 6.2, 0); g.add(chim);
  g.position.set(x, y, z); g.rotation.y = rot; group.add(g);
  const r = Math.max(w, d) * 0.55;
  obstacles.push({ x, z, r });
}
function stall(group, x, z, rot, heightAt, color, obstacles) {
  const g = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.15, 2.4), mat(color)); top.position.y = 2.8; top.rotation.x = 0.15; g.add(top);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.8, 5), mat(0x6a4a2e)); p.position.set(sx * 1.5, 1.4, sz * 1.0); g.add(p); }
  const table = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 1), mat(0x8a6a42)); table.position.set(0, 0.5, 1.4); g.add(table);
  g.position.set(x, heightAt(x, z), z); g.rotation.y = rot; group.add(g);
  obstacles.push({ x: x + Math.sin(rot) * 1.4, z: z + Math.cos(rot) * 1.4, r: 1.3 });
}
function buildTown(group, heightAt, obstacles, animated, R) {
  // plaza
  const ptx = noiseTex('stone').clone(); ptx.needsUpdate = true; ptx.repeat.set(9, 9);
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(26, 48), new THREE.MeshStandardMaterial({ color: 0xd8c8a6, map: ptx, roughness: 0.85 })); plaza.rotation.x = -Math.PI / 2; plaza.position.y = heightAt(0, 0) + 0.06; plaza.receiveShadow = true; group.add(plaza);
  const pr = new THREE.Mesh(new THREE.RingGeometry(24.5, 26, 40), mat(0x8a7a5e)); pr.rotation.x = -Math.PI / 2; pr.position.y = heightAt(0, 0) + 0.08; group.add(pr);
  // fountain
  const fb = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 0.9, 32), mat(0x9a9aa2, { rough: 0.6 })); fb.position.set(0, 0.45, 0); group.add(fb);
  const water = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.0, 0.2, 32), new THREE.MeshStandardMaterial({ color: 0x3a8ad8, roughness: 0.08, metalness: 0.3, transparent: true, opacity: 0.85 })); water.position.set(0, 0.85, 0); group.add(water);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 2.6, 8), mat(0x9a9aa2)); col.position.set(0, 1.6, 0); group.add(col);
  const ember = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 0), mat(0xff7a2a, { emissive: 0xff5a00, ei: 1.4 })); ember.position.set(0, 3.4, 0); ember.userData.dyn = true; group.add(ember);
  animated.push({ update: (t) => { ember.rotation.y = t; ember.position.y = 3.4 + Math.sin(t * 2) * 0.2; } });
  obstacles.push({ x: 0, z: 0, r: 3.8 });
  // houses ring
  const C = [[0xe8dcc0, 0xa8442a], [0xd8c8a8, 0x3a5a8a], [0xe0d0b0, 0x5a7a3a], [0xd0c0a0, 0x8a3a5a]];
  const spots = [[-30, -24, 0.6], [-34, 8, 1.4], [-28, 30, 2.3], [30, -26, -0.6], [31, 27, -2.3], [12, -34, 0], [-12, 36, 3.14], [20, 36, -2.6], [-40, -6, 1.57], [40, -8, -1.57], [-14, -34, 0.2]];
  spots.forEach(([x, z, r], i) => house(group, x, z, 7 + (i % 3), 6 + (i % 2) * 2, r, heightAt, obstacles, C[i % 4]));
  // npc stalls
  stall(group, 18, 7.5, 0, heightAt, 0x8a3a2a, obstacles); // smith
  stall(group, 18, 17.5, 0, heightAt, 0x7a2a6a, obstacles); // jeweler
  stall(group, -16, 3.5, 0, heightAt, 0x3a8a4a, obstacles); // healer
  stall(group, -16, -12.5, 0, heightAt, 0x8a7a3a, obstacles); // storage
  // anvil + forge glow
  const anvil = new THREE.Mesh(new THREE.BoxGeometry(1, 0.6, 0.5), mat(0x3a3a42)); anvil.position.set(21.5, heightAt(21.5, 12) + 0.5, 12); group.add(anvil);
  const forge = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.4, 1.6), mat(0x6a5a52)); forge.position.set(23, heightAt(23, 8) + 0.7, 8); group.add(forge);
  const fire = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 0), mat(0xff6a1a, { emissive: 0xff4a00, ei: 1.5 })); fire.position.set(23, heightAt(23, 8) + 1.6, 8); fire.userData.dyn = true; group.add(fire);
  animated.push({ update: (t) => fire.scale.setScalar(1 + Math.sin(t * 11) * 0.2) });
  // lamp posts
  for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28 + 0.2, x = Math.cos(a) * 27, z = Math.sin(a) * 27; const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 3.6, 5), mat(0x2a2a2a)); p.position.set(x, heightAt(x, z) + 1.8, z); group.add(p); const l = new THREE.Mesh(new THREE.OctahedronGeometry(0.3), mat(0xffd27a, { emissive: 0xffb04a, ei: 1 })); l.position.set(x, heightAt(x, z) + 3.8, z); group.add(l); obstacles.push({ x, z, r: 0.4 }); }
  // fences around village edge
  const fm = mat(0x7a5a3a);
  for (let i = 0; i < 64; i++) {
    const a = i / 64 * 6.28, x = Math.cos(a) * 47, z = Math.sin(a) * 47;
    if (Math.abs(z) < 7 && x > 0) continue; if (Math.abs(x) < 7 && z < 0) continue;
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.4, 0.3), fm); p.position.set(x, heightAt(x, z) + 0.7, z); group.add(p);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 4.8), fm); rail.position.set(x, heightAt(x, z) + 1, z); rail.rotation.y = -a; group.add(rail);
  }
}
function buildCamp(group, x, z, heightAt, obstacles, animated, war) {
  const y = heightAt(x, z);
  const tx = x - 5, tz = z - 4;
  const tent = new THREE.Mesh(new THREE.ConeGeometry(3, 3.4, 4), mat(war ? 0x8a2a2a : 0xc8b48a)); tent.position.set(tx, heightAt(tx, tz) + 1.7, tz); tent.rotation.y = 0.78; tent.castShadow = true; group.add(tent);
  obstacles.push({ x: tx, z: tz, r: 2.4 });
  const fx = x + 3, fz = z - 3;
  for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), mat(0x6a6a6a)); s.position.set(fx + Math.cos(i) * 0.8, heightAt(fx, fz) + 0.15, fz + Math.sin(i) * 0.8); group.add(s); }
  const fire = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1, 5), mat(0xff7a2a, { emissive: 0xff4a00, ei: 1.4 })); fire.position.set(fx, heightAt(fx, fz) + 0.5, fz); fire.userData.dyn = true; group.add(fire);
  animated.push({ update: (t) => { fire.scale.y = 1 + Math.sin(t * 12) * 0.25; } });
  obstacles.push({ x: fx, z: fz, r: 1 });
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat(0x8a6a3a)); crate.position.set(x - 2, heightAt(x - 2, z + 3) + 0.5, z + 3); group.add(crate);
  if (war) { const flag = new THREE.Mesh(new THREE.BoxGeometry(0.1, 5, 0.1), mat(0x3a2a1a)); flag.position.set(x + 6, y + 2.5, z); group.add(flag); const cl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.2, 2), mat(0xc82a2a)); cl.position.set(x + 6, y + 4.3, z + 1); group.add(cl); }
}
function buildWarfront(group, heightAt, obstacles, R) {
  // ruined walls & barricades
  for (let i = 0; i < 26; i++) {
    const x = (R() * 2 - 1) * 70, z = (R() * 2 - 1) * 60 - 10;
    if (Math.hypot(x, z - 88) < 20) continue;
    const w = 3 + R() * 6, h = 1.5 + R() * 3;
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 1.2), mat(0x8a7a6a)); b.position.set(x, heightAt(x, z) + h / 2, z); b.rotation.y = R() * 3; b.castShadow = true; group.add(b);
    obstacles.push({ x, z, r: w * 0.45 });
  }
  for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.78, x = Math.cos(a) * 30, z = Math.sin(a) * 30 - 10; const t = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, 9, 8), mat(0x7a6a5a)); t.position.set(x, heightAt(x, z) + 4.5, z); t.castShadow = true; group.add(t); const r = new THREE.Mesh(new THREE.ConeGeometry(3, 3, 8), mat(0x6a2a2a)); r.position.set(x, heightAt(x, z) + 10.5, z); group.add(r); obstacles.push({ x, z, r: 2.8 }); }
}

// Bake every static plain mesh into one mesh per material to cut draw calls (big win on phones).
function mergeStatic(group) {
  group.updateMatrixWorld(true);
  const buckets = new Map(), kill = [];
  group.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.dyn || o.material.transparent || o.geometry.attributes.color) return;
    let p = o.parent, dyn = false; while (p && p !== group) { if (p.userData.dyn) dyn = true; p = p.parent; } if (dyn) return;
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone());
    g.applyMatrix4(o.matrixWorld);
    if (!buckets.has(o.material)) buckets.set(o.material, []);
    buckets.get(o.material).push(g); kill.push(o);
  });
  kill.forEach((o) => o.parent.remove(o));
  for (const [material, geos] of buckets) {
    let n = 0; geos.forEach((g) => { n += g.attributes.position.count; });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2); let off = 0;
    geos.forEach((g) => { pos.set(g.attributes.position.array, off * 3); if (g.attributes.normal) nor.set(g.attributes.normal.array, off * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array, off * 2); off += g.attributes.position.count; g.dispose(); });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, material); m.castShadow = m.receiveShadow = true; group.add(m);
  }
}
