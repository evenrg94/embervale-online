// Minimal Supabase REST client for the multiplayer server. Phase 2 (live PvP) reads a fighter's save READ-ONLY and
// submits honor through the existing submit_honor RPC — both AS THE PLAYER (their own access token: RLS lets them read
// only their own hero, the RPC checks their account claim). No service-role key is needed. Tokens are never logged.
export function makeSupa({ url, key, fetch = globalThis.fetch, timeoutMs = 6000 }) {
  url = (url || '').replace(/\/+$/, '');
  const on = !!url && !!key;
  const H = (tk) => ({ apikey: key, Authorization: `Bearer ${tk || key}`, 'Content-Type': 'application/json', Accept: 'application/json' });
  async function call(path, tk, opts = {}) {
    const r = await fetch(url + path, { ...opts, headers: { ...H(tk), ...(opts.headers || {}) }, signal: AbortSignal.timeout(timeoutMs) });
    const text = await r.text();
    let j = null; try { j = text ? JSON.parse(text) : null; } catch {}
    if (!r.ok) throw Object.assign(new Error((j && (j.message || j.error)) || `HTTP ${r.status}`), { status: r.status });
    return j;
  }
  return {
    on,
    // -> {id, user_id, level, data} or null (not found / not visible to this user)
    async loadHero(heroId, tk) {
      if (!on) throw new Error('supabase not configured');
      const rows = await call(`/rest/v1/characters?id=eq.${encodeURIComponent(heroId)}&select=id,user_id,level,data`, tk);
      return Array.isArray(rows) && rows[0] ? rows[0] : null;
    },
    // existing RPC (schema_v4/v9): {ok, awarded, total, ...} or {ok:false, error}
    async submitHonor(tk, a) {
      if (!on) throw new Error('supabase not configured');
      return call('/rest/v1/rpc/submit_honor', tk, { method: 'POST', body: JSON.stringify({ p_char: a.char, p_bracket: a.bracket, p_amount: a.amount, p_match: a.match || {}, p_session: a.session || null }) });
    },
    async knobs() {
      if (!on) return {};
      const rows = await call('/rest/v1/game_knobs?select=key,value', null);
      const k = {}; for (const r of rows || []) if (Number.isFinite(+r.value)) k[r.key] = +r.value; return k;
    },
  };
}
