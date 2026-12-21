// Input validation + rate limiting. Everything a client sends is untrusted.
export const CLASSES = new Set(['fighter', 'cleric', 'archer', 'mage']);
export const ANIM = { idle: 0, walk: 1, run: 2, attack: 3, cast: 4, dead: 5, mounted: 6 }; // wire codes (also in js/mp.js)
export const ZONE_KINDS = new Set(['town', 'field', 'dungeon', 'pvp', 'raid']); // client-declared; raid/dungeon = instanced
export const MAX_LEVEL = 99;

const ZONE_RE = /^[a-z][a-z0-9_]{0,31}$/;
export const isZone = (z) => typeof z === 'string' && ZONE_RE.test(z);
export const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
export const int = (v, lo, hi) => { const n = num(v, lo, hi); return n == null ? null : Math.round(n); };

// hero names: letters/digits/space/_-', 2-20 chars (the game's own creator allows up to 16); no markup
export function cleanName(s) {
  if (typeof s !== 'string') return null;
  const t = s.normalize('NFKC').replace(/[\u0000-\u001f\u007f<>&"`\\]/g, '').replace(/\s+/g, ' ').trim();
  return t.length >= 1 && t.length <= 20 ? t : null;
}
export function cleanText(s, max = 200) {
  if (typeof s !== 'string') return null;
  const t = s.normalize('NFKC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
}

// The look object (ui.js heroLook + promo/wtype) is relayed to other clients to build a mesh. Keep only plain data:
// numbers, short safe strings, booleans, null; nested objects (gear hints) to depth 3. Rejects anything oversized.
const STR_RE = /^[\w .#:+-]{0,40}$/;
export function cleanLook(v, depth = 0) {
  if (v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) && Math.abs(v) < 1e9 ? v : null;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') return STR_RE.test(v) ? v : null;
  if (depth >= 3) return null;
  if (Array.isArray(v)) return v.length <= 8 ? v.map((x) => cleanLook(x, depth + 1)) : null;
  if (typeof v === 'object') {
    const ks = Object.keys(v); if (ks.length > 40) return null;
    const o = {};
    for (const k of ks) { if (!/^[A-Za-z_][\w]{0,23}$/.test(k) || k === '__proto__' || k === 'constructor' || k === 'prototype') continue; const c = cleanLook(v[k], depth + 1); if (c !== null && c !== undefined) o[k] = c; }
    return o;
  }
  return null;
}

// hero profile sent in hello / look
export function cleanHero(h) {
  if (!h || typeof h !== 'object') return null;
  const name = cleanName(h.name), cls = CLASSES.has(h.cls) ? h.cls : null, lv = int(h.lv, 1, MAX_LEVEL);
  if (!name || !cls || lv == null) return null;
  const look = cleanLook(h.look) || {};
  if (JSON.stringify(look).length > 3000) return null;
  return {
    id: typeof h.id === 'string' && /^[\w-]{1,40}$/.test(h.id) ? h.id : null,
    name, cls, lv, promo: int(h.promo, 0, 9) ?? 0,
    look, mount: typeof h.mount === 'string' && /^[a-z_]{1,24}$/.test(h.mount) ? h.mount : null,
    guild: cleanText(h.guild, 24) || null,
  };
}

// Token bucket: rate per second, burst capacity.
export class Bucket {
  constructor(rate, burst) { this.rate = rate; this.burst = burst; this.tokens = burst; this.t = Date.now(); }
  take(n = 1, now = Date.now()) {
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.t) / 1000) * this.rate); this.t = now;
    if (this.tokens < n) return false;
    this.tokens -= n; return true;
  }
}
// per-connection limits (messages per second, burst)
export const LIMITS = {
  all: [40, 80], st: [15, 25], chat: [1, 5], world: [0.25, 2], party: [3, 8], kill: [4, 10], look: [0.5, 5], zone: [1, 4], ping: [2, 5], cast: [8, 14], pot: [2, 4], pve: [12, 20], rsp: [1, 3], tk: [0.2, 3],
};
export const makeBuckets = () => Object.fromEntries(Object.entries(LIMITS).map(([k, [r, b]]) => [k, new Bucket(r, b)]));
