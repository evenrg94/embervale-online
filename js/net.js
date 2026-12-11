// Online layer. Off until you paste your Supabase project's URL and publishable key below.
// With it on: each player signs in anonymously and their heroes are backed up to the
// `characters` table (see supabase/schema.sql). Live multiplayer (seeing other players,
// chat, real PvP) is the next step and plugs in here too.
export const SUPABASE_URL = 'https://weqhkwrqthnkaodjbzuf.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_sJWJHfcvHKBAuiwCDpc-aQ_GnGj1H3y'; // publishable key: safe to ship in the page

let sb = null, user = null, lastErr = '';
const saveTimers = new Map(); // one debounce per hero

export const Net = {
  get online() { return !!user; },
  async init() {
    if (!SUPABASE_URL || !SUPABASE_KEY) return;
    try {
      const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
      let { data } = await sb.auth.getSession();
      if (!data.session) { const r = await sb.auth.signInAnonymously(); if (r.error) throw r.error; data = r.data; }
      user = (data.session || data).user;
      // pull cloud heroes and merge (newest copy wins)
      const { data: rows, error } = await sb.from('characters').select('id,data,updated_at').eq('user_id', user.id);
      if (error) throw error;
      const { state: G } = await import('./items.js');
      for (const r of rows || []) {
        const i = G.store.chars.findIndex((c) => c.id === r.id);
        if (i < 0) G.store.chars.push(r.data);
        else if ((r.data.savedAt || 0) > (G.store.chars[i].savedAt || 0)) G.store.chars[i] = r.data;
      }
      G.writeStore();
    } catch (e) { lastErr = e.message || String(e); console.warn('Supabase off:', e); sb = null; user = null; }
  },
  saveChar(s) {
    if (!sb || !user) return;
    clearTimeout(saveTimers.get(s.id));
    saveTimers.set(s.id, setTimeout(() => {
      sb.from('characters').upsert({ id: s.id, user_id: user.id, name: s.name, cls: s.cls, level: s.level, data: s, updated_at: new Date().toISOString() })
        .then(({ error }) => { if (error) { lastErr = error.message; console.warn(error); } });
    }, 1500));
  },
  deleteChar(s) { if (sb && user) sb.from('characters').delete().eq('id', s.id).then(() => {}); },
  status() {
    if (user) return '☁️ Cloud save is on. Your heroes are backed up online.';
    if (SUPABASE_URL) return `☁️ Cloud save could not connect${lastErr ? ': ' + lastErr : ''}. Saving on this device.`;
    return '💾 Saving on this device. Cloud save turns on once Supabase is set up.';
  },
};
