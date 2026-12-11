// Online layer: Supabase accounts (email + password), cloud saves, telemetry, bug reports and live
// tuning knobs. The sign-in UI lives in js/auth.js; this file has no UI.
// SQL: supabase/schema.sql + supabase/schema_v2.sql. Setup: supabase/README-setup.md.
import { state as G } from './items.js';

export const SUPABASE_URL = 'https://weqhkwrqthnkaodjbzuf.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_sJWJHfcvHKBAuiwCDpc-aQ_GnGj1H3y'; // publishable key: safe to ship in the page
export const SUPABASE_CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
export const VERSION = '2026-12-11'; // client version tag sent with telemetry and bug reports; bump on release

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
  } catch (e) { console.warn('knobs:', e.message || e); }
}

// Pull this account's heroes and merge with the device store. Newest savedAt wins; local copies that
// are newer (played offline) get pushed up. Heroes owned by a different account are parked.
async function syncHeroes() {
  if (!sb || !user || !G.store) return;
  const st = G.store; st.chars ||= []; st.parked ||= [];
  // un-park mine, park other accounts'
  const all = [...st.chars, ...st.parked.filter((c) => c._owner === user.id)];
  st.parked = st.parked.filter((c) => c._owner !== user.id);
  st.chars = [];
  for (const c of all) { if (c._owner && c._owner !== user.id && c._owner !== 'device') st.parked.push(c); else st.chars.push(c); }
  const { data: rows, error } = await sb.from('characters').select('id,data,updated_at').eq('user_id', user.id);
  if (error) throw error;
  const cloudIds = new Set();
  for (const r of rows || []) {
    if (!r.data) continue;
    cloudIds.add(r.id);
    const d = { ...r.data, id: r.id, _owner: user.id };
    const i = st.chars.findIndex((c) => c.id === r.id);
    if (i < 0) st.chars.push(d);
    else if ((d.savedAt || 0) >= (st.chars[i].savedAt || 0)) st.chars[i] = d;
    else { st.chars[i]._owner = user.id; Net.saveChar(st.chars[i], true); } // local is newer
  }
  // mine locally but missing in the cloud (e.g. created right before a dropped connection): push
  for (const c of st.chars) if (c._owner === user.id && !cloudIds.has(c.id)) Net.saveChar(c, true);
  G.writeStore?.();
}

// Guest (old anonymous) session: pull its cloud heroes into the device store, unowned, so they can be
// kept by upgrading the guest in place, or copied into another account on log in.
async function pullAnonHeroes() {
  if (!sb || !anon || !G.store) return;
  const { data: rows, error } = await sb.from('characters').select('id,data,updated_at').eq('user_id', anon.id);
  if (error) throw error;
  const st = G.store; st.chars ||= [];
  for (const r of rows || []) {
    if (!r.data) continue;
    const d = { ...r.data, id: r.id }; delete d._owner;
    const i = st.chars.findIndex((c) => c.id === r.id);
    if (i < 0) st.chars.push(d);
    else if ((d.savedAt || 0) > (st.chars[i].savedAt || 0)) st.chars[i] = { ...d, _owner: st.chars[i]._owner };
  }
  G.writeStore?.();
}

async function afterLogin() {
  anon = null;
  try {
    const w = await sb.rpc('whoami');
    me = w.error ? null : w.data;
  } catch { me = null; }
  try { await syncHeroes(); } catch (e) { lastErr = e.message || String(e); console.warn('cloud heroes:', e); }
  sb.rpc('touch').then(() => {}, () => {}); lastTouch = Date.now();
  Net.track('login', { ua: navigator.userAgent.slice(0, 120) });
}

function guestSave(s, now) {
  const p = saveTimers.get(s.id); if (p) clearTimeout(p.t);
  const run = () => { saveTimers.delete(s.id); return upsertChar(s, anon).catch((e) => { lastErr = e.message || String(e); console.warn('guest save:', e); }); };
  saveTimers.set(s.id, { t: setTimeout(run, now ? 0 : 1500), run });
}
async function upsertChar(s, as = user) {
  const row = { id: s.id, user_id: as.id, name: String(s.name || '?'), cls: String(s.cls || '?'), level: s.level | 0 || 1, data: s, updated_at: new Date().toISOString() };
  let { error } = await sb.from('characters').upsert(row);
  if (error && as === user && /row-level security|violates|duplicate key/i.test(error.message)) {
    // this id already belongs to another account (old anonymous save): give the hero a fresh id
    const old = s.id;
    s.id = 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const i = G.store?.chars?.findIndex((c) => c.id === old);
    if (i >= 0 && G.store.chars[i] !== s) G.store.chars[i].id = s.id;
    G.writeStore?.();
    ({ error } = await sb.from('characters').upsert({ ...row, id: s.id, data: s }));
  }
  if (error) throw error;
}

export const Net = {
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

  // Creates the client and restores a remembered session (also completes email-confirmation and
  // password-recovery links). Never throws; leaves Net offline if Supabase can't be reached.
  async init() {
    if (sb || !SUPABASE_URL || !SUPABASE_KEY) return;
    try {
      const { createClient } = await import(SUPABASE_CDN);
      sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' } });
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
      else if (u?.is_anonymous) { anon = u; try { await pullAnonHeroes(); } catch (e) { console.warn('guest heroes:', e); } }
      await loadKnobs();
      setInterval(loadKnobs, 10 * 60e3);
    } catch (e) { lastErr = e.message || String(e); console.warn('Supabase off:', e); sb = null; user = null; }
  },
  recovery: /type=recovery/.test(INITIAL_HASH) || /^#reset\b/.test(INITIAL_HASH),

  onAuth(f) { listeners.add(f); return () => listeners.delete(f); },

  // ---- account actions (used by auth.js and admin.html) ----
  async signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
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
    try { await sb.auth.signOut(); } catch (e) { console.warn(e); }
    user = null; me = null; session = null;
  },
  async refreshAfterLogin() { if (sb && user) await afterLogin(); },
  // Upload heroes that live only on this device into the account (they become this user's heroes).
  async uploadLocal(heroes) {
    let ok = 0; const errs = [];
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
    if (!sb || !s) return;
    if (!user) { if (anon && !s._owner) guestSave(s, now); return; } // guest keeps saving to its own rows until it upgrades
    if (s._owner && s._owner !== user.id) return; // device-only or another account's hero
    // play time: time between saves while playing (game saves every ~20 s), capped per gap
    const t = Date.now(), prev = lastSaveAt.get(s.id);
    if (G.s === s && prev && !now) s.playSec = Math.round((s.playSec || 0) + Math.min(60, (t - prev) / 1000));
    lastSaveAt.set(s.id, t);
    s._owner = user.id;
    const id = s.id, p = saveTimers.get(id);
    if (p) clearTimeout(p.t);
    const run = () => { saveTimers.delete(id); return upsertChar(s).catch((e) => { lastErr = e.message || String(e); console.warn('save:', e); }); };
    saveTimers.set(id, { t: setTimeout(run, now ? 0 : 1500), run });
  },
  // Run any debounced saves right away (before sign-out / page unload). Resolves when done.
  async flushSaves() {
    const runs = [...saveTimers.values()]; runs.forEach((p) => clearTimeout(p.t));
    await Promise.all(runs.map((p) => p.run()));
  },
  deleteChar(s) {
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
