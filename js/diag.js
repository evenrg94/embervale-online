// Connection diagnostics: test each server the game uses, turn the result into a short code, and log it.
// Used by diag.html, by auth.js after a failed login, and by net.js to send reports queued while offline.
// No imports on purpose, so it works even when the game's other modules or Supabase can't load.
//
// CODE FORMAT  e.g.  GJBBB-7K2Q
//   5 letters, one per check, in this order:
//     1 G  game files (GitHub Pages)        4 R  save server (Supabase REST)
//     2 J  game library (jsDelivr CDN)      5 A  login server (Supabase Auth)
//     3 S  account server health (Supabase)
//   Each letter is the check's own letter when it reached the server, otherwise:
//     B = blocked (the request never got an answer: filter, DNS, no network)   T = timed out (> 10 s)
//     4 = answered with an unexpected 4xx       5 = answered with a 5xx (server trouble)
//   After the dash: a 4-character report id, to find the full report in the admin portal (Diagnostics tab).
//   All five letters as-is (GJSRA) = everything reachable.
export const SB_URL = 'https://weqhkwrqthnkaodjbzuf.supabase.co';
export const SB_KEY = 'sb_publishable_sJWJHfcvHKBAuiwCDpc-aQ_GnGj1H3y';
const QKEY = 'embervale.diagQueue';
export const CHECKS = [
  { k: 'G', name: 'Game files (GitHub)', ok: [200, 304], run: () => fetch(new URL('manifest.webmanifest', document.baseURI), { cache: 'no-store' }) },
  { k: 'J', name: 'Game library (jsDelivr)', ok: [200, 304], run: () => fetch('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/package.json', { cache: 'no-store' }) },
  { k: 'S', name: 'Account server (Supabase)', ok: [200], run: () => fetch(SB_URL + '/auth/v1/health', { headers: { apikey: SB_KEY }, cache: 'no-store' }) },
  { k: 'R', name: 'Save server (Supabase data)', ok: [200, 206], run: () => fetch(SB_URL + '/rest/v1/game_knobs?select=key&limit=1', { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY }, cache: 'no-store' }) },
  // a fake login: 400 "invalid credentials" means the login server answered normally
  { k: 'A', name: 'Login server (Supabase auth)', ok: [400], run: () => fetch(SB_URL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'connection-test@example.com', password: 'not-a-real-password' }) }) },
];
export const LETTER_MEANING = { B: 'blocked (no answer: network filter, DNS or offline)', T: 'timed out', 4: 'unexpected 4xx answer', 5: 'server error (5xx)' };

const rid4 = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('');

// Run every check (in parallel). Returns { code, rid, results[], ran_at, ua, online }.
export async function runDiag(onEach) {
  const results = await Promise.all(CHECKS.map(async (c) => {
    const t0 = performance.now(); let letter, status = null, err = null;
    try {
      const r = await Promise.race([c.run(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000))]);
      status = r.status;
      letter = c.ok.includes(r.status) ? c.k : r.status >= 500 ? '5' : '4';
    } catch (e) { err = String(e?.message || e).slice(0, 120); letter = err === 'timeout' ? 'T' : 'B'; }
    const res = { k: c.k, name: c.name, letter, status, err, ms: Math.round(performance.now() - t0) };
    onEach?.(res); return res;
  }));
  const rid = rid4();
  return { code: results.map((r) => r.letter).join('') + '-' + rid, rid, results, ran_at: new Date().toISOString(), ua: navigator.userAgent.slice(0, 400), online: navigator.onLine };
}
export const allOk = (code) => /^GJSRA-/.test(code || '');
// Plain-words summary of a code, for players and the admin portal.
export function explain(code) {
  const L = String(code || '').split('-')[0];
  const bad = CHECKS.map((c, i) => [c, L[i]]).filter(([c, l]) => l && l !== c.k);
  if (!L || L.length < 5) return 'Not a diagnostic code.';
  if (!bad.length) return 'Everything was reachable.';
  const onlySb = bad.every(([c]) => 'SRA'.includes(c.k));
  const parts = bad.map(([c, l]) => `${c.name}: ${LETTER_MEANING[l] || l}`);
  const hint = onlySb && bad.every(([, l]) => l === 'B') ? ' → Supabase is blocked on this network or device (filter, DNS, content blocker).'
    : bad.some(([, l]) => l === '5') ? ' → Supabase answered with errors: check the project in the Supabase dashboard.'
    : bad.length === 5 && bad.every(([, l]) => l === 'B' || l === 'T') ? ' → The device seems offline.' : '';
  return parts.join(' · ') + hint;
}

// ---- logging: send now, or queue on the device and send later ----
function readQ() { try { return JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch { return []; } }
function writeQ(q) { try { localStorage.setItem(QKEY, JSON.stringify(q.slice(-10))); } catch {} }
async function post(rep, token) {
  const r = await fetch(SB_URL + '/rest/v1/rpc/submit_diag', {
    method: 'POST',
    headers: { apikey: SB_KEY, Authorization: 'Bearer ' + (token || SB_KEY), 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_code: rep.code, p_rid: rep.rid, p_data: { results: rep.results, online: rep.online, extra: rep.extra || null },
      p_email: rep.email || null, p_ver: rep.ver || null, p_ua: rep.ua, p_source: rep.source || null, p_ran_at: rep.ran_at }),
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
}
// Log a report: try to send; if that fails, keep it on the device for sendQueued().
export async function logDiag(rep, opts = {}) {
  const full = { ...rep, email: opts.email || null, ver: opts.ver || null, source: opts.source || null, extra: opts.extra || null };
  try { await post(full, opts.token); return true; } catch { const q = readQ(); q.push(full); writeQ(q); return false; }
}
// Send reports queued while Supabase couldn't be reached. Safe to call often.
export async function sendQueued(token) {
  const q = readQ(); if (!q.length) return 0;
  const left = []; let sent = 0;
  for (const rep of q) { try { await post(rep, token); sent++; } catch { left.push(rep); } }
  writeQ(left); return sent;
}
