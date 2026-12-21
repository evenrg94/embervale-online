// Online layer: Supabase accounts (email + password), cloud saves, telemetry, bug reports and live
// tuning knobs. The sign-in UI lives in js/auth.js; this file has no UI.
// SQL: supabase/schema.sql + schema_v2.sql + schema_v3.sql (single active session, save_character). Setup: supabase/README-setup.md.
import { state as G } from './items.js';
import { sendQueued as sendQueuedDiags } from './diag.js';
import { applyGearKnobs } from './data.js';

export const SUPABASE_URL = 'https://weqhkwrqthnkaodjbzuf.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_sJWJHfcvHKBAuiwCDpc-aQ_GnGj1H3y'; // publishable key: safe to ship in the page
export const SUPABASE_CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
export const VERSION = 'v0.19.9';
// Live multiplayer server (docs/multiplayer.md, server/README.md). Empty = off. Once deployed, set the wss:// address here
// AND switch it on with the game knob mpOn = 1 (admin Tuning tab); mpOn = 0 turns it off again for everyone without an update.
export const MP_URL = ''; // THE game version (shown on login/hero screens, sent with telemetry and bug reports). Bump on every release.

// The URL hash as the page was opened (email links land here: #access_token=...&type=recovery|signup,
// #error=..., or our own #reset). Captured before supabase-js parses and clears it.
export const INITIAL_HASH = typeof location !== 'undefined' ? location.hash : '';

let sb = null, user = null, anon = null, session = null, lastErr = '', me = null;
const UPGRADE_KEY = 'embervale_upgrade_pending'; // email we're converting a guest (anonymous) session to
const saveTimers = new Map(); // one debounce per hero
const lastSaveAt = new Map(); // hero id -> ms, for play-time accounting

// ---- console error capture (for bug reports) ----
const recentErrors = [];
const pushErr = (s) => { recentErrors.push({ t: new Date().toISOString(), m: String(s).slice(0, 400) }); if (recentErrors.length > 15) recentErrors.shift(); };
if (typeof window !== 'undefined') {
  const ce = console.error.bind(console);
  console.error = (...a) => { try { pushErr(a.map((x) => (x && x.stack) || (typeof x === 'object' ? safeJson(x) : String(x))).join(' ')); } catch {} ce(...a); };
  addEventListener('error', (e) => pushErr(`${e.message} @ ${(e.filename || '').split('/').pop()}:${e.lineno}`));
  addEventListener('unhandledrejection', (e) => pushErr('Unhandled: ' + ((e.reason && (e.reason.stack || e.reason.message)) || e.reason)));
}
function safeJson(x) { try { return JSON.stringify(x).slice(0, 300); } catch { return String(x); } }

// ---- Warfront honor (schema_v4.sql) ----
// Brackets by hero level; rank titles from all-time leaderboard honor in a bracket (same table as SQL honor_rank()).
export const BRACKETS = [{ id: 1, min: 1, max: 9 }, { id: 2, min: 10, max: 17 }, { id: 3, min: 18, max: 25 }, { id: 4, min: 26, max: 35 }, { id: 5, min: 36, max: 47 }, { id: 6, min: 48, max: 60 }];
export const HONOR_RANKS = [[0, 'Recruit'], [100, 'Skirmisher'], [400, 'Vanguard'], [1200, 'Warden'], [3000, 'Champion'], [7500, 'Warlord']];
export const bracketOf = (lv) => (BRACKETS.find((b) => (+lv || 1) <= b.max) || BRACKETS[BRACKETS.length - 1]).id; // 1-6 (Lv36-47 = 5, Lv48-60 = 6; same as SQL honor_bracket_of)
export const rankTitle = (honor) => { let t = HONOR_RANKS[0][1]; for (const [n, name] of HONOR_RANKS) if ((+honor || 0) >= n) t = name; return t; };

const isRealUser = (u) => !!u && !u.is_anonymous && !!u.email;

// ---- telemetry queue ----
const queue = [];
let flushing = false, lastTouch = 0;
function heroCtx() {
  const s = G.s;
  return s ? { char_id: String(s.id || '').slice(0, 64), char_name: String(s.name || '').slice(0, 40), level: s.level | 0, cls: s.cls || null, zone: s.zone || null } : { zone: null };
}
async function flush(keepalive = false) {
  if (!sb || !user || !queue.length || (flushing && !keepalive)) return;
  const rows = queue.splice(0, 100).map((r) => ({ ...r, user_id: user.id }));
  try {
    if (keepalive && session?.access_token) {
      // page is going away: plain fetch with keepalive survives unload
      fetch(`${SUPABASE_URL}/rest/v1/events`, {
        method: 'POST', keepalive: true,
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(rows),
      }).catch(() => {});
      return;
    }
    flushing = true;
    const { error } = await sb.from('events').insert(rows);
    if (error) { lastErr = error.message; if (!/violates|permission|does not exist|schema cache/i.test(error.message) && queue.length < 300) queue.unshift(...rows); }
    if (Date.now() - lastTouch > 5 * 60e3) { lastTouch = Date.now(); sb.rpc('touch').then(() => {}, () => {}); }
  } catch (e) { lastErr = e.message || String(e); } finally { flushing = false; }
}
if (typeof window !== 'undefined') {
  setInterval(() => flush(), 10e3);
  addEventListener('pagehide', () => flush(true));
  addEventListener('visibilitychange', () => { if (document.hidden) flush(true); });
}

async function loadKnobs() {
  try {
    const { data, error } = await sb.from('game_knobs').select('key,value');
    if (error) throw error;
    const k = {}; for (const r of data || []) if (Number.isFinite(+r.value)) k[r.key] = +r.value;
    // replace contents in place so modules holding a reference to Net.knobs see updates
    Object.keys(Net.knobs).forEach((x) => delete Net.knobs[x]); Object.assign(Net.knobs, k);
    applyGearKnobs(k); // admin Gear tab overrides (gt_/wr_/wt_/am_/nw_ knobs)
  } catch (e) { console.warn('knobs:', e.message || e); }
}

// ================= single active session + authoritative saves (schema_v3.sql) =================
// Each tab has its own session id. Signing in / opening the game / entering the world "claims" the
// account (account_sessions row). Saves go through the save_character RPC, which only accepts them
// from the device holding the claim and only if they are not older than the cloud copy (save_seq).
// A device that loses the claim is "kicked": it stops saving and auth.js shows a modal.
const SESSION_ID = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => ((Math.random() * 16) | 0).toString(16));
const DEVICE = (() => {
  if (typeof navigator === 'undefined') return 'device';
  const u = navigator.userAgent;
  const os = /iPhone/.test(u) ? 'iPhone' : /iPad|Macintosh.*Mobile/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows PC' : /Mac OS X/.test(u) ? 'Mac' : /CrOS/.test(u) ? 'Chromebook' : /Linux/.test(u) ? 'Linux PC' : 'device';
  const br = /Edg\//.test(u) ? 'Edge' : /OPR\//.test(u) ? 'Opera' : /Firefox\//.test(u) ? 'Firefox' : /CriOS|Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : '';
  return br ? `${os} · ${br}` : os;
})();
let v3 = null;          // null = unknown, true = schema_v3 present, false = old schema (legacy direct upserts)
let claimed = false, kicked = null, watchCh = null, pollT = null;
const inflight = new Map(); // hero id -> promise of the save in flight (saves per hero are serialized)
const kickListeners = new Set();
const honorCache = new Map();
const who = () => user || anon;
const isMissingFn = (e) => /does not exist|schema cache|Could not find the function/i.test(e?.message || '');

function syncInfo(id, info) { G.store.sync ||= {}; if (info) G.store.sync[id] = info; return G.store.sync[id]; }
function stash(c, why) { if (!G.store) return; G.store.conflicts ||= []; G.store.conflicts.unshift({ at: Date.now(), why, hero: c }); G.store.conflicts.length = Math.min(G.store.conflicts.length, 6); }

async function claim() {
  const u = who(); if (!sb || !u) return false;
  const { data, error } = await sb.rpc('claim_session', { p_session: SESSION_ID, p_device: DEVICE });
  if (error) { if (isMissingFn(error)) { v3 = false; return false; } throw error; }
  v3 = true; claimed = true; kicked = null; G.kicked = false;
  watchClaim(u.id);
  return data || true;
}
function stopWatch() {
  try { if (watchCh) sb.removeChannel(watchCh); } catch {}
  watchCh = null; clearInterval(pollT); pollT = null;
}
function watchClaim(uid) {
  stopWatch();
  try {
    watchCh = sb.channel(`acct-${uid}-${SESSION_ID.slice(0, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'account_sessions', filter: `user_id=eq.${uid}` }, (p) => {
        const r = p?.new; if (r && r.session_id && r.session_id !== SESSION_ID) kick('session', r);
      }).subscribe();
  } catch (e) { console.warn('realtime:', e); }
  pollT = setInterval(checkClaim, 15e3);
}
async function checkClaim() {
  const u = who(); if (!sb || !u || !claimed || kicked) return;
  try {
    const { data, error } = await sb.from('account_sessions').select('session_id,device,claimed_at').eq('user_id', u.id).maybeSingle();
    if (!error && data && data.session_id !== SESSION_ID) kick('session', data);
  } catch {}
}
if (typeof window !== 'undefined') addEventListener('visibilitychange', () => { if (!document.hidden) checkClaim(); });

// Lost the claim (another device signed in) or the cloud save moved on (another device / support restore).
function kick(reason, info) {
  if (kicked) return;
  kicked = { reason, device: info?.device || info?.saved_by || '', at: info?.claimed_at || info?.updated_at || null };
  claimed = false;
  // final save: whatever is pending goes to the server once; save_character only accepts it if this
  // tab still held the claim and the save is not older than the cloud copy. Nothing after that.
  const runs = [...saveTimers.values()]; saveTimers.clear(); runs.forEach((p) => { clearTimeout(p.t); p.run(); });
  try { G.toggleAutoPlay?.(false); } catch {}
  try { G.cancelAutoWalk?.(); } catch {}
  G.kicked = true;
  stopWatch();
  for (const f of kickListeners) try { f(kicked); } catch (e) { console.warn(e); }
}

// Merge one cloud row into the device store. Cloud wins unless the local copy is newer AND continues
// from the same cloud version (same saveSeq: e.g. played offline on this device). Returns the hero to use.
function mergeRow(r, owner) {
  const st = G.store; st.chars ||= [];
  const cseq = +(r.save_seq ?? r.data?.saveSeq ?? 0) || 0;
  const d = { ...r.data, id: r.id, saveSeq: cseq };
  if (owner) d._owner = owner; else delete d._owner;
  syncInfo(r.id, { at: r.updated_at || null, device: r.saved_by || r.data?.savedBy || '', seq: cseq });
  const i = st.chars.findIndex((c) => c.id === r.id);
  if (i < 0) { st.chars.push(d); return d; }
  const L = st.chars[i];
  if ((L.savedAt || 0) > (d.savedAt || 0) && (+L.saveSeq || 0) === cseq) { // fast-forward: push local
    if (owner) L._owner = owner;
    L.saveSeq = cseq; Net.saveChar(L, true); return L;
  }
  if ((L.savedAt || 0) > (d.savedAt || 0)) stash(L, 'older cloud copy kept: local copy diverged');
  if (L === G.s) { Object.keys(L).forEach((k) => delete L[k]); Object.assign(L, d); return L; } // keep object identity
  st.chars[i] = d; return d;
}

// Sign-in / title screen: ALWAYS read the cloud first; newest per the rule above.
async function syncHeroes() {
  if (!sb || !user || !G.store) return false;
  const st = G.store; st.chars ||= []; st.parked ||= [];
  // un-park mine, park other accounts'
  const all = [...st.chars, ...st.parked.filter((c) => c._owner === user.id)];
  st.parked = st.parked.filter((c) => c._owner !== user.id);
  st.chars = [];
  for (const c of all) { if (c._owner && c._owner !== user.id && c._owner !== 'device') st.parked.push(c); else st.chars.push(c); }
  const before = JSON.stringify(st.chars.map((c) => [c.id, c.savedAt, c.level]));
  const { data: rows, error } = await sb.from('characters').select('*').eq('user_id', user.id);
  if (error) throw error;
  const cloudIds = new Set();
  for (const r of rows || []) { if (!r.data) continue; cloudIds.add(r.id); mergeRow(r, user.id); }
  for (const c of [...st.chars]) {
    if (c._owner !== user.id || cloudIds.has(c.id)) continue;
    if (v3 && (+c.saveSeq || 0) > 0) { stash(c, 'deleted on another device'); st.chars.splice(st.chars.indexOf(c), 1); } // was in the cloud, now gone
    else Net.saveChar(c, true); // never uploaded (e.g. created right before a dropped connection)
  }
  G.writeStore?.();
  return before !== JSON.stringify(st.chars.map((c) => [c.id, c.savedAt, c.level]));
}

// Guest (old anonymous) session: pull its cloud heroes into the device store, unowned, so they can be
// kept by upgrading the guest in place, or copied into another account on log in.
async function pullAnonHeroes() {
  if (!sb || !anon || !G.store) return;
  const { data: rows, error } = await sb.from('characters').select('*').eq('user_id', anon.id);
  if (error) throw error;
  for (const r of rows || []) if (r.data) mergeRow(r, undefined);
  G.writeStore?.();
}

async function afterLogin() {
  anon = null;
  try {
    const w = await sb.rpc('whoami');
    me = w.error ? null : w.data;
  } catch { me = null; }
  try { await claim(); } catch (e) { console.warn('claim:', e); }
  try { await syncHeroes(); } catch (e) { lastErr = e.message || String(e); console.warn('cloud heroes:', e); }
  sb.rpc('touch').then(() => {}, () => {}); lastTouch = Date.now();
  Net.track('login', { ua: navigator.userAgent.slice(0, 120), device: DEVICE });
}

function reId(s) {
  const old = s.id;
  s.id = 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const i = G.store?.chars?.findIndex((c) => c.id === old);
  if (i >= 0 && G.store.chars[i] !== s) G.store.chars[i].id = s.id;
  s.saveSeq = 0; G.writeStore?.();
}
// One cloud save. Returns true when stored.
async function upsertChar(s, as = user) {
  if (v3 !== false) {
    const call = () => sb.rpc('save_character', { p_id: s.id, p_data: s, p_session: SESSION_ID, p_base_seq: s.saveSeq == null ? null : +s.saveSeq || 0 });
    let { data, error } = await call();
    if (error && isMissingFn(error)) v3 = false;
    else {
      if (error) throw error;
      if (data && data.conflict === 'owner' && as === user) { reId(s); ({ data, error } = await call()); if (error) throw error; }
      if (data && data.ok) {
        s.saveSeq = +data.seq; s.savedBy = DEVICE;
        syncInfo(s.id, { at: data.saved_at || new Date().toISOString(), device: DEVICE, seq: +data.seq });
        G.writeStore?.();
        return true;
      }
      const c = data?.conflict || 'unknown';
      if (c === 'session') kick('session', data);
      else if (c === 'stale') { if (G.s && G.s.id === s.id) kick('stale', data); else syncInfo(s.id, { ...(syncInfo(s.id) || {}), conflict: true }); }
      const e = new Error(`save refused (${c})`); e.conflict = c; throw e;
    }
  }
  // legacy path (schema_v3 not installed yet)
  const row = { id: s.id, user_id: as.id, name: String(s.name || '?'), cls: String(s.cls || '?'), level: s.level | 0 || 1, data: s, updated_at: new Date().toISOString() };
  let { error } = await sb.from('characters').upsert(row);
  if (error && as === user && /row-level security|violates|duplicate key/i.test(error.message)) { reId(s); ({ error } = await sb.from('characters').upsert({ ...row, id: s.id, data: s })); }
  if (error) throw error;
  syncInfo(s.id, { at: new Date().toISOString(), device: DEVICE });
  return true;
}
function queueSave(s, now) {
  const id = s.id, p = saveTimers.get(id);
  if (p) clearTimeout(p.t);
  const run = () => {
    if (saveTimers.get(id)?.run === run) saveTimers.delete(id);
    const prev = inflight.get(id) || Promise.resolve();
    const next = prev.then(() => upsertChar(s, user || anon)).catch((e) => { if (!e?.conflict) { lastErr = e.message || String(e); console.warn('save:', e); } });
    inflight.set(id, next); next.finally(() => { if (inflight.get(id) === next) inflight.delete(id); });
    return next;
  };
  saveTimers.set(id, { t: setTimeout(run, now ? 0 : 1500), run });
}

// ---- mail & trade (schema_v6). Each op runs in the same per-hero queue as saves: flush the save, then call the RPC with
// the save_seq the cloud has, then mirror the server's change locally and adopt its new seq. The server edits the cloud save
// in the same transaction as the mail row, so an item is never in two places.
async function mailOp(s, fn, params) {
  if (!sb || !user || !s) throw new Error('Sign in to use mail.');
  const id = s.id, p = saveTimers.get(id); if (p) { clearTimeout(p.t); saveTimers.delete(id); }
  const prev = inflight.get(id) || Promise.resolve();
  const run = prev.catch(() => {}).then(async () => {
    await upsertChar(s, user); // flush: the cloud must hold this exact bag/gold
    const { data, error } = await sb.rpc(fn, { p_char: s.id, p_session: SESSION_ID, p_base_seq: +s.saveSeq || 0, ...params });
    if (error) throw new Error(/mail_resync/.test(error.message) ? 'Your game was still saving — try again.' : error.message);
    if (data?.seq != null) s.saveSeq = +data.seq;
    return data;
  });
  inflight.set(id, run); run.finally(() => { if (inflight.get(id) === run) inflight.delete(id); }).catch(() => {});
  return run;
}
const mailRpc = async (fn, params) => { if (!sb || !user) return null; const { data, error } = await sb.rpc(fn, params); if (error) throw new Error(error.message); return data; };

const legendCache = {};
export const Net = {
  // legendary mercenaries (schema_v7): the live hero's build, cached 10 min; null when offline (callers fall back to the baked copy)
  async legend(key) {
    const c = legendCache[key]; if (c && Date.now() - c.t < 600000) return c.v;
    if (!sb) return null;
    try { const { data, error } = await sb.rpc('legend_hero', { p_key: key }); if (error || !data) return null; legendCache[key] = { t: Date.now(), v: data }; return data; } catch { return null; }
  },
  // mail: send(s, {to, uid, qty, gold, cod, note}) / take(s, id) / ret(s, id) / list(s) / sent(s) / count(s)
  mail: {
    get ready() { return !!sb && !!user; },
    async send(s, o) {
      const d = await mailOp(s, 'send_mail', { p_to: o.to, p_uid: o.uid || null, p_qty: o.qty || null, p_gold: Math.floor(o.gold || 0), p_cod: Math.floor(o.cod || 0), p_note: o.note || '' });
      if (o.uid) { const i = s.bag.findIndex((x) => x && x.uid === o.uid); if (i >= 0) { if (d.qtyLeft > 0) s.bag[i].qty = d.qtyLeft; else s.bag[i] = null; } }
      s.gold = +d.gold; G.writeStore?.(); return d;
    },
    async take(s, id) {
      const d = await mailOp(s, 'take_mail', { p_id: id });
      if (d.item) { while (s.bag.length <= d.slot) s.bag.push(null); s.bag[d.slot] = d.item; }
      s.gold = +d.gold; G.writeStore?.(); return d;
    },
    async ret(s, id) { return mailRpc('return_mail', { p_char: s.id, p_id: id }); },
    async list(s) { return (await mailRpc('my_mail', { p_char: s.id })) || []; },
    async sent(s) { return (await mailRpc('my_sent_mail', { p_char: s.id })) || []; },
    async recipients(s, q) { try { return (await mailRpc('mail_recipients', { p_char: s.id, p_search: q || '' })) || []; } catch { return []; } },
    async count(s) { try { return (await mailRpc('mail_count', { p_char: s.id })) || 0; } catch { return 0; } },
  },
  VERSION,
  knobs: {},              // live tuning numbers from game_knobs (xpMult, goldMult, dropMult, bossRespawnMult, ...)
  get online() { return !!user; },
  get anonUser() { return anon; },       // guest session from the pre-accounts build (cloud-saved, no email)
  get upgradePending() { try { return localStorage.getItem(UPGRADE_KEY) || ''; } catch { return ''; } },
  get user() { return user; },
  get client() { return sb; },
  get session() { return session; },
  get role() { return (user && me && me.role) || 'player'; },
  get isAdmin() { return !!user && !!me && (me.role === 'owner' || me.role === 'mod'); },
  get mustReset() { return !!(user && me && me.must_reset); },
  get recentErrors() { return recentErrors.slice(); },
  get lastError() { return lastErr; },
  get sessionId() { return SESSION_ID; },
  get device() { return DEVICE; },
  get kicked() { return kicked; },       // null, or {reason:'session'|'stale', device, at}
  get claimed() { return claimed; },
  onKick(f) { kickListeners.add(f); if (kicked) try { f(kicked); } catch {} return () => kickListeners.delete(f); },
  // Take this account for this tab (sign-in, "Play here instead"). Other devices get kicked.
  async claim() { try { return await claim(); } catch (e) { lastErr = e.message || String(e); return false; } },
  // Re-read the account's heroes from the cloud (title screen). Resolves true if the list changed.
  async syncHeroes() { try { return await syncHeroes(); } catch (e) { lastErr = e.message || String(e); return false; } },
  // Before entering the world: claim the account and make sure we play the newest copy of this hero.
  // Returns the hero object to play (may differ from the one passed in).
  async beforePlay(s) {
    const u = who(); if (!sb || !u || !s) return s;
    if (kicked) return s;
    if (s._owner && s._owner !== u.id) return s; // device-only hero
    if (v3 !== false) try { await claim(); } catch (e) { console.warn('claim:', e); }
    try {
      const { data, error } = await sb.from('characters').select('*').eq('id', s.id);
      const r = !error && data && data[0];
      if (r && r.user_id === u.id && r.data) { const h = mergeRow(r, user ? user.id : undefined); G.writeStore?.(); return h; }
    } catch (e) { console.warn('beforePlay:', e); }
    return s;
  },
  // ---- Warfront honor & leaderboards (schema_v4.sql) ----
  BRACKETS, HONOR_RANKS, bracketOf, rankTitle,
  // Report leaderboard honor after a Warfront match. bracket: 1-4 (default: from the hero's level).
  // Resolves {ok:true, awarded, capped, total, weekly, rank, week} or {ok:false, error}. Never throws.
  // error: 'offline' | 'session' (another device has the account) | 'rate' (retried automatically once a minute later)
  //        | 'hourly cap' | 'level not in bracket' | 'not your hero' | 'unavailable' (SQL not installed) | network message.
  async submitHonor(bracket, amount, match = {}, s = G.s) {
    try {
      const u = who();
      if (!sb || !u || !s) return { ok: false, error: 'offline' };
      if (kicked) return { ok: false, error: 'session' };
      if (s._owner && s._owner !== u.id) return { ok: false, error: 'not your hero' };
      bracket = +bracket || bracketOf(s.level | 0);
      amount = Math.round(+amount || 0);
      if (G.oneHitOn?.()) return { ok: false, error: 'owner 1-hit mode: honor not submitted' };
      if (amount <= 0) return { ok: false, error: 'bad amount' };
      // the hero must exist in the cloud first: push any pending save now
      const p = saveTimers.get(s.id); if (p) { clearTimeout(p.t); p.run(); }
      if (inflight.get(s.id)) await inflight.get(s.id);
      const m = match && typeof match === 'object' ? match : {};
      const { data, error } = await sb.rpc('submit_honor', { p_char: s.id, p_bracket: bracket, p_amount: amount, p_match: m, p_session: SESSION_ID });
      if (error) return { ok: false, error: isMissingFn(error) ? 'unavailable' : error.message };
      if (data && !data.ok && data.error === 'session') checkClaim();
      if (data && !data.ok && data.error === 'rate' && !m._retry) {
        setTimeout(() => Net.submitHonor(bracket, amount, { ...m, _retry: 1 }, s), 61e3);
      }
      if (data?.ok) { honorCache.set(`${s.id}:${bracket}`, { total: data.total, weekly: data.weekly, rank: data.rank, at: Date.now() }); Net.track('honor', { bracket, amount: data.awarded, asked: amount }); }
      return data || { ok: false, error: 'no answer' };
    } catch (e) { return { ok: false, error: e.message || String(e) }; }
  },
  // Top heroes of a bracket. period: 'week' (default) | 'lastweek' | 'all'.
  // Resolves {bracket, period, week, rows:[{rank, char_id, name, cls, level, honor, matches, title}], me:[your heroes]} or null.
  async leaderboard(bracket, period = 'week', limit = 50) {
    try {
      if (!sb) return null;
      const { data, error } = await sb.rpc('honor_leaderboard', { p_bracket: +bracket || 1, p_period: period, p_limit: limit });
      if (error) { lastErr = error.message; return null; }
      return data;
    } catch (e) { lastErr = e.message || String(e); return null; }
  },
  // Your heroes' honor per bracket: [{char_id, bracket, honor, weekly, matches, title}] (optionally one hero). [] when offline.
  async myHonor(charId) {
    try {
      if (!sb || !who()) return [];
      const { data, error } = await sb.rpc('my_honor', { p_char: charId || null });
      return error ? [] : data || [];
    } catch { return []; }
  },
  // Last known {total, weekly, rank} from submitHonor for a hero+bracket (no network).
  honorCached(charId, bracket) { return honorCache.get(`${charId}:${bracket}`) || null; },

  // Small HTML badge for the hero list: "☁ synced 2 min ago · iPhone".
  syncBadgeHtml(c) {
    if (!sb || !c || !(user || anon)) return '';
    if (c._owner === 'device') return '<span class="ev-sync" style="opacity:.75">💾 this device only</span>';
    if (user && !c._owner) return '<span class="ev-sync" style="opacity:.75">💾 not in your account yet</span>';
    const i = G.store?.sync?.[c.id], pend = saveTimers.has(c.id) || inflight.has(c.id);
    if (pend) return '<span class="ev-sync">☁ saving…</span>';
    if (!i) return '<span class="ev-sync" style="opacity:.75">☁ not synced yet</span>';
    if (i.conflict) return '<span class="ev-sync" style="color:#ffb84a">☁ newer copy in the cloud</span>';
    const t = i.at ? new Date(i.at) : null, m = t ? (Date.now() - t) / 6e4 : null;
    const ago = m == null ? '' : m < 1.5 ? 'just now' : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : t.toLocaleDateString();
    return `<span class="ev-sync" title="Saved to the cloud${t ? ' ' + escapeHtml(t.toLocaleString()) : ''}${i.device ? ' from ' + escapeHtml(i.device) : ''}">☁ synced ${ago}${i.device ? ' · ' + escapeHtml(i.device) : ''}</span>`;
  },

  // Creates the client and restores a remembered session (also completes email-confirmation and
  // password-recovery links). Never throws; leaves Net offline if Supabase can't be reached.
  async init() {
    if (sb || !SUPABASE_URL || !SUPABASE_KEY) return;
    try {
      const { createClient } = await import(SUPABASE_CDN);
      sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' } });
      setTimeout(() => sendQueuedDiags().catch(() => {}), 4000); // connection-test reports saved while offline
      sb.auth.onAuthStateChange((ev, ses) => {
        session = ses || null;
        if (ev === 'PASSWORD_RECOVERY') Net.recovery = true;
        const u = ses?.user;
        if (ev === 'SIGNED_OUT') { user = null; me = null; anon = null; }
        else if (u && isRealUser(u)) user = u;
        else if (u && u.is_anonymous && !user) anon = u;
        for (const f of listeners) try { f(ev, ses); } catch {}
      });
      const { data, error } = await sb.auth.getSession();
      if (error) lastErr = error.message;
      session = data?.session || null;
      const u = session?.user;
      if (isRealUser(u)) { user = u; await afterLogin(); }
      else if (u?.is_anonymous) { anon = u; try { await claim(); } catch (e) { console.warn('claim:', e); } try { await pullAnonHeroes(); } catch (e) { console.warn('guest heroes:', e); } }
      await loadKnobs();
      setInterval(loadKnobs, 3 * 60e3); // 3 min: admin respawns / tuning reach players quickly
    } catch (e) { lastErr = e.message || String(e); console.warn('Supabase off:', e); sb = null; user = null; }
  },
  recovery: /type=recovery/.test(INITIAL_HASH) || /^#reset\b/.test(INITIAL_HASH),

  onAuth(f) { listeners.add(f); return () => listeners.delete(f); },

  // ---- account actions (used by auth.js and admin.html) ----
  async signIn(email, password) {
    // network hiccups ("Load failed" / "Failed to fetch") are retried twice before giving up
    const isNet = (e) => /load failed|failed to fetch|networkerror|network request failed|fetch/i.test(String(e?.message || e)) && !e?.status;
    let data, error;
    for (let i = 0; i < 3; i++) {
      try { ({ data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password })); } catch (e) { error = e; }
      if (!error || !isNet(error)) break;
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
    if (error) throw error;
    user = data.user; session = data.session; await afterLogin(); return user;
  },
  async signUp(email, password, displayName) {
    const { data, error } = await sb.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: location.origin + location.pathname, data: displayName ? { display_name: displayName } : {} } });
    if (error) throw error;
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) { const e = new Error('An account with this email already exists. Log in, or use "Forgot password".'); e.code = 'exists'; throw e; }
    if (data.session) { user = data.user; session = data.session; await afterLogin(); return { needsConfirm: false }; }
    return { needsConfirm: true };
  },
  // Turn the guest session into a real account IN PLACE: same user_id, so its characters rows stay.
  // Supabase only lets a guest set a password after the email is verified, so the password is chosen
  // when the player comes back from the confirmation link (auth.js shows "Set your password").
  async upgradeGuest(email) {
    const { data, error } = await sb.auth.updateUser({ email: email.trim() }, { emailRedirectTo: location.origin + location.pathname });
    if (error) {
      if (/already been registered|already registered|exists/i.test(error.message)) { const e = new Error('An account with this email already exists. Log in instead: you can copy your guest heroes into it.'); e.code = 'exists'; throw e; }
      throw error;
    }
    try { localStorage.setItem(UPGRADE_KEY, email.trim().toLowerCase()); } catch {}
    const u = data?.user;
    if (u && isRealUser(u) && (u.email || '').toLowerCase() === email.trim().toLowerCase()) { user = u; await afterLogin(); return { needsConfirm: false }; } // confirmations off
    return { needsConfirm: true };
  },
  clearUpgrade() { try { localStorage.removeItem(UPGRADE_KEY); } catch {} },
  async resendConfirm(email) {
    if (anon && !user) { const { error } = await sb.auth.updateUser({ email: email.trim() }, { emailRedirectTo: location.origin + location.pathname }); if (error) throw error; return; } const { error } = await sb.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: location.origin + location.pathname } }); if (error) throw error; },
  async sendReset(email) { const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + location.pathname + '#reset' }); if (error) throw error; },
  async setPassword(password) {
    const { error } = await sb.auth.updateUser({ password }); if (error) throw error;
    Net.recovery = false;
    if (me?.must_reset) { me.must_reset = false; sb.rpc('clear_must_reset').then(() => {}, () => {}); }
  },
  async signOut() {
    await flush();
    stopWatch(); claimed = false;
    try { await sb.auth.signOut(); } catch (e) { console.warn(e); }
    user = null; me = null; session = null;
  },
  async refreshAfterLogin() { if (sb && user) await afterLogin(); },
  // Upload heroes that live only on this device into the account (they become this user's heroes).
  async uploadLocal(heroes) {
    let ok = 0; const errs = [];
    if (v3 !== false && !claimed) { try { await claim(); } catch {} }
    const taken = new Set((G.store?.chars || []).filter((c) => c._owner === user.id && !heroes.includes(c)).map((c) => String(c.name).toLowerCase()));
    for (const s of heroes) {
      // name clash with a hero already in the account: add a number (Bane -> Bane2)
      if (taken.has(String(s.name).toLowerCase())) { const base = String(s.name).slice(0, 14); let n = 2; while (taken.has((base + n).toLowerCase())) n++; s.name = base + n; }
      taken.add(String(s.name).toLowerCase());
      try { s._owner = user.id; await upsertChar(s); ok++; } catch (e) { delete s._owner; errs.push(`${s.name}: ${e.message || e}`); }
    }
    G.writeStore?.();
    return { ok, errs };
  },
  keepLocal(heroes) { for (const s of heroes) s._owner = 'device'; G.writeStore?.(); },
  // Heroes on this device that are not in this account (offered for upload).
  localOnly() { return user && G.store?.chars ? G.store.chars.filter((c) => !c._owner) : []; },
  deviceOnly() { return user && G.store?.chars ? G.store.chars.filter((c) => c._owner === 'device') : []; },

  // ---- cloud saves ----
  saveChar(s, now) {
    if (!sb || !s || kicked) return; // a kicked device never saves again
    if (!user) { if (anon && !s._owner) queueSave(s, now); return; } // guest keeps saving to its own rows until it upgrades
    if (s._owner && s._owner !== user.id) return; // device-only or another account's hero
    // play time: time between saves while playing (game saves every ~20 s), capped per gap
    const t = Date.now(), prev = lastSaveAt.get(s.id);
    if (G.s === s && prev && !now) s.playSec = Math.round((s.playSec || 0) + Math.min(60, (t - prev) / 1000));
    lastSaveAt.set(s.id, t);
    s._owner = user.id;
    queueSave(s, now);
  },
  // Run any debounced saves right away (before sign-out / page unload). Resolves when done.
  async flushSaves() {
    const runs = [...saveTimers.values()]; runs.forEach((p) => clearTimeout(p.t));
    await Promise.all([...runs.map((p) => p.run()), ...inflight.values()]);
  },
  deleteChar(s) {
    if (kicked) return;
    if (sb && !user && anon && s && !s._owner) { sb.from('characters').delete().eq('id', s.id).then(() => {}, () => {}); return; }
    if (!sb || !user || !s || (s._owner && s._owner !== user.id)) return;
    sb.from('characters').delete().eq('id', s.id).then(({ error }) => { if (error) lastErr = error.message; }, () => {});
  },
  status() {
    if (!user && anon) return '☁️ Playing as a guest: heroes are saved online for this device only. Create an account to keep them anywhere.';
    if (user) return `☁️ Signed in as ${escapeHtml(user.email)}. Your heroes are saved to your account.`;
    if (sb) return '💾 Playing offline: heroes are saved on this device only.';
    return `☁️ Cloud save could not connect${lastErr ? ': ' + escapeHtml(lastErr) : ''}. Saving on this device.`;
  },

  // ---- telemetry ----
  // Net.track('kill', {mob:'imp'}). Batched (flush every 10 s and when the page hides). Never throws.
  track(type, data) {
    try {
      if (!sb) return;
      let d = data && typeof data === 'object' ? data : (data == null ? {} : { v: data });
      let js = JSON.stringify(d);
      if (js.length > 3000) d = { truncated: true, head: js.slice(0, 2000) };
      queue.push({ type: String(type).slice(0, 32), ...heroCtx(), ver: VERSION, data: d });
      if (queue.length > 400) queue.splice(0, queue.length - 400);
      if (queue.length >= 50) flush();
    } catch {}
  },
  flush: () => flush(),

  // ---- bug reports ----
  async reportBug(text, context = {}) {
    try {
      if (!sb || !user) return { ok: false, error: 'Log in to send bug reports.' };
      text = String(text || '').trim().slice(0, 4000);
      if (!text) return { ok: false, error: 'Please describe the problem.' };
      const s = G.s, p = G.p;
      const ctx = {
        ...heroCtx(), ver: VERSION, url: location.href.split('#')[0], ua: navigator.userAgent,
        screen: `${innerWidth}x${innerHeight}@${devicePixelRatio || 1}`, time: new Date().toISOString(),
        pos: p?.pos ? [+p.pos.x.toFixed(1), +p.pos.y.toFixed(1), +p.pos.z.toFixed(1)] : s?.pos || null,
        hero: s ? { id: s.id, name: s.name, cls: s.cls, level: s.level, gold: s.gold, hp: p ? Math.round(p.hp) : s.hp, dead: !!p?.dead } : null,
        settings: G.settings ? { quality: G.settings.quality, shadows: G.settings.shadows } : null,
        errors: recentErrors.slice(-12), ...context,
      };
      let js = JSON.stringify(ctx);
      const context2 = js.length > 30000 ? { ...ctx, errors: ctx.errors.slice(-3), extra: undefined } : ctx;
      const { error } = await sb.from('bug_reports').insert({ user_id: user.id, text, context: context2 });
      if (error) return { ok: false, error: error.message };
      return { ok: true };
    } catch (e) { return { ok: false, error: e.message || String(e) }; }
  },
};
const listeners = new Set();
function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
if (typeof window !== 'undefined') window.__Net = Net;
