// M6: server-side zone entry gates. The game gates a zone with G.zoneReq (js/game.js): Z.minLevel and Z.reqQuest (a story
// quest turned in). The server repeats the same check from the hero's CLOUD SAVE (read-only, the player's own token) so a
// modified client cannot walk into the Sunken Colosseum at Lv20. Nothing else gates entry in the game today: dungeon boss
// timers and the raid lockout only decide credit/loot (the server already applies them there), and there is no
// promotion requirement on any zone — so the server adds none (that would be a design change).
// Fail-open rule: no Supabase / no token / REST error -> allowed and logged (the client's own gate still applies), so a
// Supabase hiccup never strands an honest player at a portal.
import * as D from '../../js/data.js';

// the game's G.zoneReq, from a save object
export function zoneGate(zone, s) {
  const Z = D.ZONES[zone]; if (!Z) return { ok: false, reason: 'Unknown place' };
  const minLevel = Z.minLevel || 0, q = Z.reqQuest && D.QUESTS[Z.reqQuest] ? D.QUESTS[Z.reqQuest] : null;
  const lvl = s?.level | 0, done = !!(q && s?.quests?.done?.[Z.reqQuest]);
  const lvlOk = lvl >= minLevel, qOk = !q || done;
  if (lvlOk && qOk) return { ok: true };
  // friendly refusal (the client shows it as a toast and walks the hero back out)
  const giver = q ? D.NPCS[q.giver]?.name : null;
  const parts = [];
  if (!lvlOk) parts.push(`reach Lv ${minLevel} (you are Lv ${lvl || 1})`);
  if (!qOk) parts.push(`finish the story quest “${q.name}”${giver ? ` from ${giver}` : ''}`);
  return { ok: false, minLevel, quest: q ? Z.reqQuest : null, reason: `${Z.name} is sealed to you for now — ${parts.join(' and ')}.` };
}
export const gated = (zone) => { const Z = D.ZONES[zone]; return !!(Z && (Z.minLevel || Z.reqQuest)); };
// where a refused hero goes back to: the dungeon's exit, else the zone holding the portal to it, else town
export function backOf(zone) {
  const Z = D.ZONES[zone];
  if (Z?.exitTo && D.ZONES[Z.exitTo]) return { z: Z.exitTo, at: Z.exitAt || null };
  for (const [k, O] of Object.entries(D.ZONES)) { const p = (O.portals || []).find((x) => x.to === zone); if (p) return { z: k, at: null }; } // the game places the hero next to the portal it came through
  return { z: 'town', at: null };
}

export function createGates({ supa, log, now = Date.now }) {
  // per session: the hero's level + finished quests from the cloud save, re-read when older than 60 s (or on a refusal)
  async function facts(P, fresh) {
    const c = P.gateFacts;
    if (c && !fresh && now() - c.at < 60e3) return c;
    const row = await supa.loadHero(P.hero.id, P.tk);
    if (!row?.data) throw new Error('no save');
    if (row.user_id !== P.uid) throw new Error('not your hero');
    P.gateFacts = { at: now(), save: { level: row.data.level | 0, quests: { done: { ...(row.data.quests?.done || {}) } } } };
    return P.gateFacts;
  }
  // -> {ok, reason?, unverified?}
  async function check(P, zone) {
    if (!gated(zone)) return { ok: true };
    if (!supa?.on || !P.tk || !P.hero?.id) return { ok: true, unverified: 'no-supabase' };
    try {
      let g = zoneGate(zone, (await facts(P, false)).save);
      if (!g.ok) { await new Promise((r) => setTimeout(r, 1500)); g = zoneGate(zone, (await facts(P, true)).save); } // the save may lag a level-up by a moment
      if (!g.ok) log('gate_refused', { id: P.id, u: P.uidh, zone, need: g.minLevel, quest: g.quest });
      return g;
    } catch (e) {
      log('gate_unverified', { id: P.id, zone, why: String(e.message || e).slice(0, 60) });
      return { ok: true, unverified: 'error' };
    }
  }
  return { check, zoneGate, backOf };
}
