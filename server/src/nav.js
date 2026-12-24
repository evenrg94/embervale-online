// Zone collision maps for the server: the exact colliders the game uses (world.navObstacles), exported per zone to
// server/data/nav/<zone>.json by tools/t_mp_navexport.py (deterministic: seeded, identical on Low/High quality).
// Used for line of sight (ranged/caster PvP hits, monster aggro), knock-back/pull and server monster movement.
import { readFileSync, existsSync } from 'node:fs';
const DIR = new URL('../data/nav/', import.meta.url);
const CELL = 8;
const cache = new Map();
// what blocks a shot: buildings, walls, ruins, pillars, rocks, trees... not water/lava, low fences or small bushes
const SEE_THROUGH = new Set(['water', 'lava', 'fence']);
export const LOS_SHRINK = 0.7;   // tolerance: only the inner 70% of a collider blocks (edges, latency)
export const LOS_END_SKIP = 1.2; // ignore colliders hugging the shooter or the target

export function zoneNav(zone) {
  if (cache.has(zone)) return cache.get(zone);
  const f = new URL(`${zone}.json`, DIR);
  let N = null;
  if (/^[a-z][a-z0-9_]{0,31}$/.test(zone) && existsSync(f)) {
    const d = JSON.parse(readFileSync(f, 'utf8'));
    const grid = new Map(), los = new Map();
    const add = (m, c) => { const r = c.r; for (let gx = Math.floor((c.x - r) / CELL); gx <= Math.floor((c.x + r) / CELL); gx++) for (let gz = Math.floor((c.z - r) / CELL); gz <= Math.floor((c.z + r) / CELL); gz++) { const k = gx + ',' + gz; if (!m.has(k)) m.set(k, []); m.get(k).push(c); } };
    for (const c of d.circles) { add(grid, c); if (!SEE_THROUGH.has(c.kind) && !(c.kind === 'vegetation' && c.r < 0.9)) add(los, c); }
    const W = d.walkable;
    const segDist = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / l; t = Math.max(0, Math.min(1, t)); return Math.hypot(x - (ax + t * dx), z - (az + t * dz)); };
    const walkable = W.type === 'colo' // the Sunken Colosseum: arena circle + corridor + antechamber (world.js coloSpec().inside)
      ? (x, z) => Math.hypot(x - W.x, z - W.z) < W.r + 0.6 || (Math.abs(x) < W.cor.hw && z > W.cor.z0 && z < W.cor.z1) || (x > W.room.x0 && x < W.room.x1 && z > W.room.z0 && z < W.room.z1)
      : W.type === 'rooms'
      ? (x, z) => W.rooms.some((r) => Math.hypot(x - r.x, z - r.z) < r.r) || W.corridors.some((c) => segDist(x, z, c.ax, c.az, c.bx, c.bz) < c.halfWidth)
      : (x, z) => x > W.minX && x < W.maxX && z > W.minZ && z < W.maxZ;
    const H = d.height;
    const heightAt = (x, z) => { if (!H) return 0; const i = Math.round((x - H.x0) / H.step), j = Math.round((z - H.z0) / H.step); const row = H.h[Math.max(0, Math.min(H.h.length - 1, i))]; return row ? row[Math.max(0, Math.min(row.length - 1, j))] : 0; };
    const near = (m, x, z) => m.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) || [];
    // first collider on the segment a->b (null = clear)
    function losBlocker(ax, az, bx, bz) {
      const L = Math.hypot(bx - ax, bz - az); if (L < 0.5) return null;
      const seen = new Set();
      for (let s = 0; s <= L + CELL; s += CELL / 2) {
        const t = Math.min(1, s / L), x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) for (const c of near(los, x + ox * CELL, z + oz * CELL)) {
          if (seen.has(c)) continue; seen.add(c);
          if (Math.hypot(c.x - ax, c.z - az) < c.r + LOS_END_SKIP || Math.hypot(c.x - bx, c.z - bz) < c.r + LOS_END_SKIP) continue;
          if (segDist(c.x, c.z, ax, az, bx, bz) < c.r * LOS_SHRINK) return c;
        }
        if (t >= 1) break;
      }
      return null;
    }
    // the game's tryMove rule: walkable area + push out of colliders (hero radius 0.45)
    function free(x, z) {
      if (!walkable(x, z)) return false;
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) for (const c of near(grid, x + ox * CELL, z + oz * CELL)) if (Math.hypot(x - c.x, z - c.z) < c.r + 0.45 && c.kind !== 'water') return false;
      return true;
    }
    N = { zone, kind: d.kind, circles: d.circles.length, bounds: d.bounds, spawn: d.spawn, walkable, heightAt, losBlocker, los: (ax, az, bx, bz) => !losBlocker(ax, az, bx, bz), free, lava: d.lava || null }; // lava: the caldera's rivers (raid_vyrnax.js)
  }
  cache.set(zone, N);
  return N;
}
