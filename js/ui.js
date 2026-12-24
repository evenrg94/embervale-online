// Embervale Online — HUD, panels, NPC services, title screen.
import * as D from './data.js';
import { state as G, HOTBAR_N, BLESSINGS, genItem, jewelFrom, mkCons, itemValue, itemIcon, itemName, computeStats, canEquip, eqSlotFor, gearScore, setInfo, isAcc, clamp, pick, statOf, statKeys, enhGainSum, enhTier, withCarry, baseOf, wtypeOf, wtypeInfo, classWtypes } from './items.js';
import { Net, VERSION as GAME_VERSION } from './net.js';
import * as MAP from './mapui.js';
import * as AUTH from './auth.js';
import * as THREE from 'three';
import { buildHumanoid, animate } from './models.js';
import * as HERO from './assets.js';
import { itemIconHtml, skillIconHtml, slotGhostURL, crestURL, glyph, glyphURL, installTextures } from './icons.js';
installTextures();
const ico = (it, cls) => itemIconHtml(it, itemIcon(it), cls);   // painted icon, emoji fallback
const gi = (name) => glyph(name, 'gi');                          // small inline glyph
const ii = (it) => itemIconHtml(it, itemIcon(it), 'gi');         // small inline item icon
// rarity info incl. loot-v2 'orange' (raid) even before data.js defines it
const RAR = (r) => D.RARITY[r] || ({ orange: { name: 'Raid', color: '#ff9a2a' } })[r] || D.RARITY.white;
const slotName = (sl) => D.SLOT_NAMES?.[sl] || { offhand: 'Off-hand', shield: 'Shield', ring: 'Ring' }[sl] || 'Ring';
const TWO_HAND = (w) => !!w && (w.twoHand || w.twoHanded || (D.TWO_HANDED || ['greatsword', 'greataxe']).includes(w.wtype));
const hasOffhand = (s) => 'offhand' in (s.equip || {}) || (D.SLOTS || []).includes('offhand');
const skillOf = (id) => { if (!id) return null; for (const [c, L] of Object.entries(D.SKILL_TREES || D.SKILLS)) { const f = L.find((x) => x.id === id); if (f) return { ...f, cls: c }; } return Object.values(D.SET_SKILLS).find((x) => x.id === id); };
const cTitle = (s) => (D.classTitle ? D.classTitle(s) : '') || D.CLASSES[s.cls].name;
const forMe = (q) => !G.questForMe || G.questForMe(q);

export const VERSION = GAME_VERSION;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString();
const pct = (v) => (Math.round(v * 10) / 10) + '%';

// ================= HUD =================
let last = {};
// portrait phones: the auto-play pill sits just below the menu buttons (which wrap into 2-3 rows), never over them
function placeApPill() {
  const mb = document.getElementById('menubar'), root = document.documentElement;
  if (!mb || innerHeight <= innerWidth) { root.style.removeProperty('--apTop'); return; }
  root.style.setProperty('--apTop', Math.round(mb.getBoundingClientRect().bottom + 8) + 'px');
}
addEventListener('resize', () => setTimeout(placeApPill, 50));
export function initHud() {
  const s = G.s, C = D.CLASSES[s.cls];
  $('meName').textContent = s.name;
  const xp = $('xpPromo'); if (xp) xp.onclick = () => { if (xp.dataset.kind === 'story') { const sc = G.softCap?.(), q = sc?.next || sc?.quest; if (q && (q.active || G.s.quests.active[q.id] || G.questAvailable?.(q.id) || q.ready)) G.autoWalkQuest?.(q.id); else openPanel('quests'); return; } const q = nextPromoQuest(); if (q) G.autoWalkQuest?.(q); else openPanel('quests'); };
  refreshPortrait();
  if ($('btnMount')) $('btnMount').innerHTML = `${glyph('mount', 'gly')}<span class="key">R</span>`;
  $('btnAtk').innerHTML = ico({ type: 'gear', slot: 'weapon', cls: s.cls, lvl: 15, rarity: 'white' });
  const MG = { char: null, bag: 'bag', skills: 'skills', quests: 'quests', map: 'map', sys: 'sys' };
  document.querySelectorAll('[data-open]').forEach((b) => {
    b.onclick = () => openPanel(b.dataset.open);
    const k = b.dataset.open, u = k === 'char' ? crestURL(s.cls, 72) : glyphURL(MG[k]);
    if (u) { [...b.childNodes].forEach((n) => { if (n.nodeType === 3 || n.tagName === 'IMG') n.remove(); }); b.insertAdjacentHTML('afterbegin', `<img class="gly" src="${u}" alt="">`); }
  });
  $('pClose').onclick = closePanel;
  $('panel').onclick = (e) => { if (e.target.id === 'panel') closePanel(); };
  const bt = $('btnTarget');
  if (bt) { bt.innerHTML = glyph('target', 'gly'); bt.classList.toggle('hidden', !G.cycleTarget); bt.onclick = (ev) => { ev.stopPropagation(); G.cycleTarget?.(1); }; }
  $('target').onclick = () => G.cycleTarget?.(1);
  const pg = $('btnPage'); if (pg) pg.onclick = (ev) => { ev.stopPropagation(); setHotbarPage(hbPage ? 0 : 1); };
  setupAutoBtn();
  try { const pend = G.autoQuestPrompt?.(); if (pend) showAutoQuestPrompt(pend); } catch {}
  G.onAutoPlay = () => { last.ap = null; refreshAuto(); if (panelKind === 'sys') renderPanel(); };
  const pl = $('ptsPill'); if (pl) pl.onclick = () => openPanel(G.s.skillPoints ? 'skills' : 'char');
  const aw = $('awBanner'); if (aw) aw.onclick = () => { G.cancelAutoWalk?.(); aw.classList.add('hidden'); };
  G.onStatsChanged = statsChanged;
  ptsSeen = { st: s.statPoints || 0, sk: s.skillPoints || 0 };
  renderSkillBar(); renderTracker(); renderBuffs(); last = {};
}
// ---------- honor ranks & leaderboards ----------
const RANK_COL = { Recruit: '#b9a78e', Skirmisher: '#8ad8ff', Vanguard: '#5ad84a', Warden: '#4fa3ff', Champion: '#c46aff', Warlord: '#ffb02a' };
function rankOf(s) { const t = s?.honorRank || s?.rankTitle || (Net.rankTitle ? Net.rankTitle(s?.honorTotal ?? s?.honor ?? 0) : ''); return t || ''; }
function rankBadge(s) { const t = rankOf(s); return t ? `<span class="rbadge" style="--rc:${RANK_COL[t] || '#e0b25a'}">${gi('honor')}${esc(t)}</span>` : ''; }
const lbState = { b: 0, p: 'week', cache: new Map() };
// ---------- mail & trade (Net.mail, schema_v6) ----------
const CLS_ICO = { fighter: '⚔️', cleric: '✨', archer: '🏹', mage: '🔮' };
const mailRecent = () => { try { return JSON.parse(localStorage.getItem('embervale.mailRecent') || '[]'); } catch { return []; } };
const mailRemember = (n) => { try { localStorage.setItem('embervale.mailRecent', JSON.stringify([n, ...mailRecent().filter((x) => x.toLowerCase() !== n.toLowerCase())].slice(0, 8))); } catch {} };
const mailState = { tab: 'inbox', sugg: null, suggQ: null, suggOpen: false, inbox: null, sent: null, busy: false, err: '', to: '', uid: null, qty: 0, gold: '', cod: '', note: '', confirm: false, count: 0 };
const mailItems = new Map(); // uid -> item shown in mail, so hover tooltips work for items not in the bag
function mailHookTips() { if (G.findItem && !G.findItem._mail) { const f = G.findItem; G.findItem = Object.assign((u) => f(u) || mailItems.get(u), { _mail: true }); } }
const mailPicked = (s) => { const u = mailState.uid; if (!u) return null; if (u.startsWith('pouch:')) { const k = u.slice(6); return +(s.pouch?.[k]) > 0 ? { ...pouchIt(k), uid: u } : null; } return s.bag.find((x) => x && x.uid === u) || null; };
async function mailSendNow(it) {
  const s = G.s, r = await Net.mail.send(s, { to: mailState.to.trim(), uid: it?.uid, qty: it && it.qty > 1 && !it._pouch ? clamp(+mailState.qty || it.qty, 1, it.qty) : null, gold: +mailState.gold || 0, cod: it ? +mailState.cod || 0 : 0, note: mailState.note });
  mailRemember(r.to); G.toast(`Sent to ${r.to} (postage ${fmt(r.fee)}g)`); Object.assign(mailState, { uid: null, qty: 0, gold: '', cod: '', note: '', sent: null }); G.recalc?.();
}
const mailFee = (hasItem, gold) => (hasItem ? Math.round(Net.knobs?.mailPostage ?? 100) : 0) + Math.ceil((+gold || 0) * (Net.knobs?.mailGoldFeePct ?? 1) / 100);
const ago = (t) => { const m = (Date.now() - new Date(t)) / 60000; return m < 60 ? Math.max(1, Math.round(m)) + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd'; };
function mailLoad(which) {
  const s = G.s; if (!Net.mail?.ready) return;
  mailState[which] = 'loading';
  Net.mail[which === 'inbox' ? 'list' : 'sent'](s).then((r) => { mailState[which] = r || []; if (which === 'inbox') { mailState.count = r.length; mailState.maxId = Math.max(0, ...r.map((m) => +m.id)); if (panelKind === 'mail' && panelTab === 'inbox') mailMarkSeen(); mailBadge(); } }, (e) => { mailState[which] = []; mailState.err = e.message; })
    .finally(() => { if (panelKind === 'mail') renderPanel(); });
}
// unread = any letter newer than the newest one shown in your Inbox (mail ids only grow); stored per hero
const mailSeenKey = () => 'embervale.mailSeen.' + (G.s?.id || '');
const mailSeen = () => { try { return +localStorage.getItem(mailSeenKey()) || 0; } catch { return 0; } };
function mailMarkSeen() { if (!(mailState.maxId > mailSeen())) return; try { localStorage.setItem(mailSeenKey(), String(mailState.maxId)); } catch {} mailBadge(); }
function mailBadge() {
  const d = $('mdot'); if (d) d.classList.toggle('hidden', !mailState.count);
  const b = document.querySelector('.mb[data-open="mail"]'); if (b) b.classList.toggle('mbnew', !!mailState.count && mailState.maxId > mailSeen());
}
function pMail() {
  const s = G.s; mailHookTips(); panelTab ||= 'inbox';
  const tabs = [['inbox', `Inbox${mailState.count ? ` (${mailState.count})` : ''}`], ['send', 'Send'], ['sent', 'Sent']];
  if (!Net.mail?.ready) return setPanel('📬 Mail', `<p class="soft">Mail needs a signed-in account (not a guest) and an internet connection.</p>`, tabs);
  const err = mailState.err ? `<div class="mailerr">${esc(mailState.err)}</div>` : '';
  const goldStr = (g) => `<b class="gold">${gi('coin')} ${fmt(g)}g</b>`;
  let html = '';
  if (panelTab === 'inbox') {
    if (mailState.inbox == null) mailLoad('inbox');
    const L = Array.isArray(mailState.inbox) ? mailState.inbox : null; if (L) mailMarkSeen();
    html = !L ? '<div class="lbload"><div class="spin"></div>Checking your mail…</div>' : !L.length ? '<p class="soft">No mail. Letters from other heroes arrive here.</p>' :
      `<div class="mlist">${L.map((m) => { if (m.item?.uid) mailItems.set(m.item.uid, m.item);
        const icon = m.kind === 'return' ? '↩️' : m.kind === 'cod_paid' ? '💰' : m.kind === 'system' ? '📜' : '✉️';
        const left = m.expires ? Math.max(0, Math.ceil((new Date(m.expires) - Date.now()) / 864e5)) : null;
        return `<div class="mrow"><div class="mhead">${icon} <b>${esc(m.from)}</b><small class="soft"> · ${ago(m.at)} ago${left != null ? ` · returns in ${left}d` : ''}</small></div>
          ${m.note ? `<div class="mnote">${esc(m.note)}</div>` : ''}
          <div class="row" style="gap:8px;flex-wrap:wrap">${m.item ? slotTile(m.item, 'noop', '') + `<span>${esc(itemName(m.item))}${m.item.qty > 1 ? ' ×' + m.item.qty : ''}</span>` : ''}${m.gold ? goldStr(m.gold) : ''}
          ${m.cod ? `<span class="mcod">Cash on delivery: ${goldStr(m.cod)}</span>` : ''}
          <span style="margin-left:auto;display:flex;gap:6px">${m.kind === 'player' ? `<button class="btn sm" data-act="mailret" data-id="${m.id}" ${mailState.busy ? 'disabled' : ''}>Return</button>` : ''}
          <button class="btn pri sm" data-act="mailtake" data-id="${m.id}" ${mailState.busy || (m.cod && s.gold < m.cod) ? 'disabled' : ''}>${m.cod ? `Pay ${fmt(m.cod)}g & take` : 'Take'}</button></span></div></div>`; }).join('')}</div>`;
    html += `<div class="row" style="margin-top:8px"><button class="btn sm" data-act="mailrefresh">↻ Refresh</button></div>`;
  } else if (panelTab === 'send') {
    const it = mailPicked(s); if (mailState.uid && !it) mailState.uid = null;
    const stack = it && (it.qty || 1) > 1, qty = it ? (stack ? clamp(+mailState.qty || it.qty, 1, it.qty) : 1) : 0;
    const fee = mailFee(!!it, mailState.gold), total = (+mailState.gold || 0) + fee;
    const bagItems = [...(D.POUCH_KEYS || []).filter((k) => +(s.pouch?.[k]) > 0).map((k) => [{ ...pouchIt(k), uid: 'pouch:' + k }, -1]), ...s.bag.map((x, i) => [x, i]).filter(([x]) => x)];
    html = `<div class="mform">
      <label style="position:relative">To (hero name)<input id="mTo" maxlength="40" value="${esc(mailState.to)}" placeholder="Type or pick a hero" autocomplete="off">
        <div id="mSugg" class="msugg ${mailState.suggOpen ? '' : 'hidden'}"></div></label>
      <label>Note<input id="mNote" maxlength="200" value="${esc(mailState.note)}" placeholder="optional"></label>
      <div class="mpick"><div class="soft" style="font-size:12px;margin-bottom:4px">Item (optional) — tap one from your bag:</div>
        <div class="grid mgrid">${bagItems.map(([x]) => `<span class="${x.uid === mailState.uid ? 'msel' : ''}">${slotTile(x, 'mailpick', `data-u="${esc(x.uid)}"`)}</span>`).join('') || '<span class="soft">Your bag is empty.</span>'}</div></div>
      ${it ? `<div class="row" style="gap:8px">${slotTile(it, 'noop')}<b>${esc(itemName(it))}</b>${it.locked ? '<span class="mailerr" style="margin:0">🔒 Unlock it in your bag first</span>' : ''}
        ${stack ? `<label style="margin-left:auto">Amount<input id="mQty" type="number" min="1" max="${it.qty}" value="${qty}" style="width:80px"></label>` : ''}<button class="btn sm" data-act="mailpick" data-u="">✕</button></div>` : ''}
      <div class="row" style="gap:8px;flex-wrap:wrap"><label>Send gold<input id="mGold" type="number" min="0" value="${esc(mailState.gold)}" placeholder="0" style="width:120px"></label>
        ${it ? `<label>Cash on delivery<input id="mCod" type="number" min="0" value="${esc(mailState.cod)}" placeholder="0" style="width:120px"></label>` : ''}</div>
      ${it ? '<div class="soft" style="font-size:11px">Cash on delivery: the recipient pays this much gold to take the item, and it is mailed to you. They can also send it back.</div>' : ''}
      <div class="row"><span>Postage ${goldStr(fee)}${+mailState.gold ? ` · total ${goldStr(total)}` : ''} · you have ${goldStr(s.gold)}</span>
        <button class="btn ${mailState.confirm ? 'bad' : 'pri'} sm" data-act="mailsend" style="margin-left:auto" ${mailState.busy || (!it && !(+mailState.gold > 0)) || !mailState.to.trim() || total > s.gold || it?.locked ? 'disabled' : ''}>${mailState.busy ? 'Sending…' : mailState.confirm ? `Confirm: send to ${esc(mailState.to.trim())}` : 'Send'}</button></div>
      <div class="soft" style="font-size:11px">Unclaimed mail returns to you after 30 days. Anything you send leaves your bag right away.</div></div>`;
  } else {
    if (mailState.sent == null) mailLoad('sent');
    const L = Array.isArray(mailState.sent) ? mailState.sent : null;
    html = !L ? '<div class="lbload"><div class="spin"></div>Loading…</div>' : !L.length ? '<p class="soft">You have not sent any mail yet.</p>' :
      `<div class="mlist">${L.map((m) => { if (m.item?.uid) mailItems.set(m.item.uid, m.item); return `<div class="mrow"><div class="mhead">✉️ to <b>${esc(m.to)}</b><small class="soft"> · ${ago(m.at)} ago</small><span class="mstate ${m.state}">${m.state === 'taken' ? 'Delivered' : m.state === 'returned' ? 'Returned' : 'Waiting'}</span></div>
        <div class="row" style="gap:8px">${m.item ? slotTile(m.item, 'noop') + `<span>${esc(itemName(m.item))}${m.item.qty > 1 ? ' ×' + m.item.qty : ''}</span>` : ''}${m.gold ? goldStr(m.gold) : ''}${m.cod ? `<span class="mcod">COD ${goldStr(m.cod)}</span>` : ''}</div></div>`; }).join('')}</div>`;
  }
  setPanel('📬 Mail', err + html, tabs);
  const bind = (id, k) => { const el = $(id); if (el) el.oninput = () => { mailState[k] = el.value; mailState.confirm = false; if (k === 'gold' || k === 'qty') { clearTimeout(bind.t); bind.t = setTimeout(() => { const f = document.activeElement?.id; renderPanel(); if (f) { const e2 = $(f); e2?.focus(); try { e2.setSelectionRange(e2.value.length, e2.value.length); } catch {} } }, 400); } }; };
  bind('mTo', 'to'); bind('mNote', 'note');
  const to = $('mTo'), box = $('mSugg');
  if (to && box) {
    const draw = () => {
      const q = to.value.trim().toLowerCase(), rec = mailRecent();
      let L = Array.isArray(mailState.sugg) ? mailState.sugg : [];
      const recent = !q ? rec.map((n) => L.find((x) => x.name.toLowerCase() === n.toLowerCase()) || { name: n, recent: true }) : [];
      const rows = [...recent.map((x) => ({ ...x, recent: true })), ...L.filter((x) => !recent.some((r) => r.name.toLowerCase() === x.name.toLowerCase()))].slice(0, 25);
      box.innerHTML = mailState.sugg === 'loading' && !rows.length ? '<div class="soft msi">Searching…</div>' : !rows.length ? '<div class="soft msi">No heroes found</div>' :
        rows.map((x) => `<div class="msi" data-n="${esc(x.name)}">${x.recent ? '🕘' : CLS_ICO[x.cls] || '👤'} <b>${esc(x.name)}</b>${x.lvl ? ` <small class="soft">Lv ${x.lvl} ${esc(x.cls || '')}</small>` : ''}${x.dup ? ' <small class="mailerr" style="padding:0 4px;margin:0">name shared</small>' : ''}</div>`).join('');
      box.querySelectorAll('.msi[data-n]').forEach((el) => { el.onpointerdown = (ev) => { ev.preventDefault(); to.value = mailState.to = el.dataset.n; mailState.suggOpen = false; mailState.confirm = false; box.classList.add('hidden'); renderPanel(); }; });
    };
    const fetchS = () => { const q = to.value.trim(); if (mailState.suggQ === q && Array.isArray(mailState.sugg)) return draw(); mailState.suggQ = q; mailState.sugg = 'loading'; draw();
      Net.mail.recipients(s, q).then((r) => { if (mailState.suggQ !== q) return; mailState.sugg = r; draw(); }); };
    const open = () => { mailState.suggOpen = true; box.classList.remove('hidden'); clearTimeout(open.t); open.t = setTimeout(fetchS, 220); draw(); };
    to.onfocus = open; to.addEventListener('input', open);
    to.onblur = () => setTimeout(() => { mailState.suggOpen = false; box.classList.add('hidden'); }, 150);
    if (mailState.suggOpen) draw();
  } bind('mGold', 'gold'); bind('mCod', 'cod'); bind('mQty', 'qty');
}
async function mailDo(fn) {
  mailState.busy = true; mailState.err = ''; renderPanel();
  try { await fn(); } catch (e) { mailState.err = e.message || String(e); }
  mailState.busy = false; if (panelKind === 'mail') renderPanel();
}
let mailPollT = 0, mailPollChar = null, mailPolling = false;
setInterval(() => { // new-mail check: right after you enter the world, then every 90 s
  if (!G.s || !Net.mail?.ready || document.hidden || mailPolling) return;
  if (mailPollChar !== G.s.id) { mailPollChar = G.s.id; mailPollT = 0; Object.assign(mailState, { count: 0, maxId: 0, inbox: null, sent: null }); }
  if (Date.now() - mailPollT < 90000) return;
  mailPollT = Date.now(); mailPolling = true;
  Net.mail.count(G.s).then(async (n) => {
    if (n && (n !== mailState.count || !mailState.maxId)) { // something changed: fetch the letters to see what is new
      const L = await Net.mail.list(G.s).catch(() => null); if (!L) return;
      const prevMax = mailState.maxId || 0; mailState.inbox = L; mailState.count = L.length; mailState.maxId = Math.max(0, ...L.map((m) => +m.id));
      if (mailState.maxId > prevMax && mailState.maxId > mailSeen() && G.toast) { const nw = L.filter((m) => +m.id > Math.max(prevMax, mailSeen())); G.toast(`📬 New mail${nw.length === 1 ? ` from ${nw[0].from}` : ` (${nw.length})`}`); }
      if (panelKind === 'mail') renderPanel();
    } else if (!n) { mailState.count = 0; mailState.inbox = mailState.inbox && []; }
    mailBadge();
  }).finally(() => { mailPolling = false; });
}, 4000);
function pLeaderboard() {
  const s = G.s, B = Net.BRACKETS || [{ id: 1, min: 1, max: 9 }, { id: 2, min: 10, max: 17 }, { id: 3, min: 18, max: 25 }, { id: 4, min: 26, max: 35 }, { id: 5, min: 36, max: 47 }, { id: 6, min: 48, max: 60 }];
  if (!lbState.b) lbState.b = Net.bracketOf ? Net.bracketOf(s.level) : 1;
  const key = lbState.b + '|' + lbState.p, got = lbState.cache.get(key);
  const tabs = `<div class="lbtabs">${B.map((b) => `<button class="brt ${b.id === lbState.b ? 'on' : ''}" style="--bc:#e0b25a" data-act="lbb" data-b="${b.id}">Lv ${b.min}–${b.max}</button>`).join('')}</div>
    <div class="row" style="margin:6px 0 8px">${[['week', 'This week'], ['lastweek', 'Last week'], ['all', 'All-time']].map(([k, l]) => `<button class="chip ${lbState.p === k ? 'sel' : ''}" data-act="lbp" data-p="${k}">${l}</button>`).join('')}<span style="margin-left:auto">${rankBadge(s)}</span></div>`;
  let list;
  if (!Net.leaderboard) list = '<p class="soft">Leaderboards are not available in this build.</p>';
  else if (!got) {
    list = '<div class="lbload"><div class="spin"></div>Loading…</div>';
    lbState.cache.set(key, 'loading');
    Promise.resolve(Net.leaderboard(lbState.b, lbState.p)).then((r) => { lbState.cache.set(key, r || 'none'); setTimeout(() => lbState.cache.delete(key), 60000); if (panelKind === 'lb') renderPanel(); });
  } else if (got === 'loading') list = '<div class="lbload"><div class="spin"></div>Loading…</div>';
  else if (got === 'none' || !got.rows) list = '<p class="soft">Could not load the leaderboard (offline or cloud saves off). Your honor still counts locally.</p>';
  else if (!got.rows.length) list = '<p class="soft">No one has earned honor in this bracket yet. Be the first on the Warfront!</p>';
  else {
    const mine = new Set((got.me || []).map((m) => m.char_id).concat(G.store?.chars?.map((c) => c.id) || []));
    list = `<div class="lbl">${got.rows.map((r) => `<div class="lbr ${mine.has(r.char_id) ? 'me' : ''} ${r.rank <= 3 ? 't' + r.rank : ''}"><span class="lbn">${r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</span><img class="gi" src="${crestURL(r.cls || 'fighter', 48)}" alt=""><span class="lbname"><b>${esc(r.name)}</b><small>Lv ${r.level} ${esc(D.CLASSES[r.cls]?.name || '')}${r.matches != null ? ` · ${r.matches} matches` : ''}</small></span>${r.title ? `<span class="rbadge" style="--rc:${RANK_COL[r.title] || '#e0b25a'}">${esc(r.title)}</span>` : ''}<span class="lbh">${fmt(r.honor)}</span></div>`).join('')}</div>
      ${(got.me || []).filter((m) => !got.rows.some((r) => r.char_id === m.char_id)).map((m) => `<div class="lbr me"><span class="lbn">${m.rank || '—'}</span><span class="lbname"><b>${esc(m.name || 'You')}</b></span><span class="lbh">${fmt(m.honor || 0)}</span></div>`).join('')}`;
  }
  setPanel(`🏆 Warfront Leaderboards`, tabs + list + `<p class="soft" style="font-size:12px">Defeat rivals on the Warfront to earn honor. Brackets keep fights fair: you are ranked with heroes of similar level. Weekly boards reset every Monday.</p>`);
}
// level "con" colour vs the player: grey (6+ below, ~no XP) · green (3-5 below) · yellow (±2) · orange (3-4 above) · red (5+ above)
function conClass(lv) { if (G.xpCon) { const c = G.xpCon(lv); return 'con-' + c; }
  return conClass0(lv); }
function conClass0(lv) { const d = (lv || 1) - (G.s?.level || 1); return d <= -6 ? 'con-grey' : d <= -3 ? 'con-green' : d <= 2 ? 'con-yellow' : d <= 4 ? 'con-orange' : 'con-red'; }
// ---------- auto-play (hunt / quest) ----------
// Quest mode is offered only once gameplay supports it (toggleAutoPlay(on, mode) and autoPlayState().mode).
const apQuestOK = () => { try { return !!G.toggleAutoPlay && (G.toggleAutoPlay.length >= 2 || 'mode' in (G.autoPlayState?.() || {})); } catch { return false; } };
const apMode = () => G.autoPlayMode || G.autoPlayState?.()?.mode || 'hunt';
function apStart(mode) {
  if (!G.toggleAutoPlay) return;
  if (G.autoPlay) G.toggleAutoPlay(false);
  if (apQuestOK()) G.toggleAutoPlay(true, mode); else G.toggleAutoPlay(true);
  last.ap = null; refreshAuto();
}
function setupAutoBtn() {
  const ab = $('autoBtn'); if (!ab) return;
  ab.classList.toggle('hidden', !G.toggleAutoPlay);
  let lp = 0, longed = false;
  const openPick = () => { longed = true; autoPicker(true); };
  ab.onpointerdown = () => { longed = false; clearTimeout(lp); if (apQuestOK()) lp = setTimeout(openPick, 480); };
  ab.onpointerup = ab.onpointerleave = ab.onpointercancel = () => clearTimeout(lp);
  ab.onclick = (ev) => {
    ev.stopPropagation(); if (longed) { longed = false; return; }
    if (ev.target.closest('.apc')) { autoPicker(); return; }
    if (G.autoPlay) { G.toggleAutoPlay(false); last.ap = null; refreshAuto(); }
    else apStart(G.settings.autoMode !== 'hunt' && apQuestOK() ? 'quest' : 'hunt');
  };
  ab.oncontextmenu = (e) => e.preventDefault();
  const pill = $('apPill'); if (pill) pill.onclick = () => { G.toggleAutoPlay?.(false); last.ap = null; refreshAuto(); };
}
function autoPicker(force) {
  let pk = $('autoPick');
  if (pk && !force) { pk.remove(); return; }
  pk?.remove();
  const ab = $('autoBtn'), r = ab.getBoundingClientRect();
  document.body.insertAdjacentHTML('beforeend', `<div id="autoPick"><button data-m="quest"><i>📜</i><b>Do quests</b><small>Follow your quest log (tap AUTO)</small></button><button data-m="hunt"><i>⚔</i><b>Hunt here</b><small>Fight within ${G.settings.autoRadius || 30}m</small></button>${G.autoPlay ? '<button data-m="off"><i>■</i><b>Stop</b></button>' : ''}</div>`);
  pk = $('autoPick');
  pk.style.bottom = (innerHeight - r.top + 8) + 'px'; const pw = pk.offsetWidth || 170; pk.style.left = Math.max(6, Math.min(innerWidth - pw - 6, r.left + r.width / 2 - pw / 2)) + 'px';
  pk.querySelectorAll('[data-m]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); pk.remove(); if (b.dataset.m === 'off') { G.toggleAutoPlay(false); last.ap = null; refreshAuto(); } else apStart(b.dataset.m); }; });
  setTimeout(() => { const off = (e) => { if (!pk.contains(e.target)) { pk.remove(); removeEventListener('pointerdown', off, true); } }; addEventListener('pointerdown', off, true); }, 0);
}
function refreshAuto() {
  const ab = $('autoBtn'); if (!ab) return;
  const on = !!G.autoPlay, q = on && apMode() === 'quest', qok = apQuestOK();
  if (!q && $('aqCard')) { aqCur = null; $('aqCard').remove(); } // quest prompt only lives while quest auto-play runs
  const key = `${on}|${q}|${qok}`;
  if (last.ap !== key) {
    last.ap = key;
    ab.classList.toggle('on', on && !q); ab.classList.toggle('qon', q);
    ab.innerHTML = `<b>${q ? 'QUEST' : 'AUTO'}</b>${qok ? '<i class="apc">▾</i>' : ''}`;
  }
  // status pill
  const pill = $('apPill'); if (!pill) return;
  let txt = '';
  if (on) {
    const st = G.autoPlayState?.() || {};
    if (q) { const Q = D.QUESTS[st.quest] || null, qn = Q ? Q.name : (st.quest || ''); txt = `🤖 Questing${qn ? ': ' + qn : ''}${st.step ? ' — ' + st.step : ''}`; }
    else txt = st.step && /^hunting\b/i.test(st.step) && !st.retreating ? `🤖 ${st.step}` : `🤖 Hunting${st.retreating ? ' — retreating' : st.step ? ' — ' + st.step : ` within ${st.radius || G.settings.autoRadius || 30}m`}`;
  }
  if (last.apTxt !== txt) { last.apTxt = txt; pill.innerHTML = txt ? `<span>${esc(txt)}</span><small>tap to stop</small>` : ''; pill.classList.toggle('hidden', !txt); pill.classList.toggle('q', q); document.body.classList.toggle('appill', !!txt); placeApPill(); }
}
// called by game.js (G.onStatsChanged) whenever level / points / allocation / skills change
function statsChanged() { last = {}; if (panelKind === 'char' || panelKind === 'skills') renderPanel(); renderSkillBar(); }
let ptsSeen = { st: 0, sk: 0 };
// HUD portrait: head render of the current look (helmet included). Cached by look, so cheap when nothing changed.
export function refreshPortrait() {
  const s = G.s; if (!s || !$('meIcon')) return;
  const u = snapshot(heroLook(s), 'head', 72, 72);
  const cur = $('meIcon').querySelector('img');
  if (cur && cur.dataset.u === u && u) return;
  $('meIcon').innerHTML = `<img src="${u || crestURL(s.cls)}" data-u="${u ? u : ''}" alt="">`;
}
export function onZone() { $('zoneName').textContent = G.Z.name; renderTracker(); }
export function updateHud() {
  const p = G.p, s = G.s; if (!p) return;
  const set = (id, prop, v) => { if (last[id + prop] !== v) { last[id + prop] = v; const el = $(id); if (!el) return; if (prop === 'w') el.style.width = v; else if (prop === 'c') el.classList.toggle('hidden', !v); else el.textContent = v; } };
  set('hpU', 'w', (p.hp / p.maxHp * 100).toFixed(1) + '%'); set('hpT', 't', `${fmt(p.hp)} / ${fmt(p.maxHp)}`);
  set('mpU', 'w', (p.mp / p.maxMp * 100).toFixed(1) + '%'); set('mpT', 't', `${fmt(p.mp)} / ${fmt(p.maxMp)}`);
  set('meLv', 't', s.level); set('meName', 't', s.name); set('meCls', 't', cTitle(s));
  const capped = !!(G.xpCapped?.() || (G.promoRequired?.() && s.xp >= D.xpToNext(s.level) - 1));
  let sc = null; try { sc = G.softCap?.(); } catch { sc = null; }
  const story = !capped && !!sc?.capped && !!sc.quest && s.level < D.LEVEL_CAP; // no XP to gain at the level cap: no story-cap banner
  set('xpPromo', 'c', capped || story);
  if (capped) { const P = D.PROMOTIONS?.[s.cls]?.[(s.promo || 0)]; set('xpPromoT', 't', `Promotion required — visit ${D.NPCS[P?.trainer]?.name || 'your trainer'}`); }
  else if (story) set('xpPromoT', 't', `Story cap Lv ${sc.cap} — finish “${sc.quest.name}” for full XP`);
  if ($('xpPromo')) { const k = story ? 'story' : 'promo'; if ($('xpPromo').dataset.kind !== k) { $('xpPromo').dataset.kind = k; $('xpPromo').classList.toggle('story', story); } }
  { const lk = !!(s.xpLocked ?? G.xpLocked?.()); set('xpLock', 'c', lk); }
  const need = D.xpToNext(s.level);
  set('xpU', 'w', s.level >= D.LEVEL_CAP ? '100%' : (s.xp / need * 100).toFixed(2) + '%');
  set('xptext', 't', capped ? '' : s.level >= D.LEVEL_CAP ? 'MAX LEVEL' : `Lv ${s.level} · ${fmt(s.xp)} / ${fmt(need)} XP (${(s.xp / need * 100).toFixed(1)}%)`);
  // target
  const t = G.target;
  if (t && !t.dead) {
    $('target').classList.remove('hidden'); $('target').classList.toggle('boss', !!t.boss);
    { const k = t.name + '|' + t.lvl; if (last.tgn !== k) { last.tgn = k; $('tgName').innerHTML = `${esc(t.name)} <small class="tlv ${conClass(t.lvl)}">Lv ${t.lvl}</small>`; } }
    set('tgU', 'w', (t.hp / t.maxHp * 100).toFixed(1) + '%'); set('tgT', 't', t.kind === 'rplayer' ? `${Math.max(0, Math.round(t.hp))}%` : `${fmt(Math.max(0, t.hp))} / ${fmt(t.maxHp)}`); // rplayer: live player (HP % from the server)
  } else $('target').classList.add('hidden');
  { const n = availCount(); set('qcount', 't', n ? String(n) : ''); set('qcount', 'c', n > 0); }
  raidHud();
  // unspent points, auto-walk banner, target debuffs
  set('cdot', 'c', (s.statPoints || 0) > 0); set('sdot', 'c', (s.skillPoints || 0) > 0); set('cdot', 't', s.statPoints || ''); set('sdot', 't', s.skillPoints || '');
  const pp = `${s.skillPoints ? `<b>${s.skillPoints}</b> skill` : ''}${s.skillPoints && s.statPoints ? ' · ' : ''}${s.statPoints ? `<b>${s.statPoints}</b> stat` : ''}`;
  if (last.pp !== pp) { last.pp = pp; const el = $('ptsPill'); if (el) { el.innerHTML = pp ? `✦ ${pp} point${(s.skillPoints || 0) + (s.statPoints || 0) > 1 ? 's' : ''}` : ''; el.classList.toggle('hidden', !pp); } }
  if ($('autoBtn')) { set('autoBtn', 'c', !!G.toggleAutoPlay); refreshAuto(); }
  ptsSeen = { st: s.statPoints || 0, sk: s.skillPoints || 0 };
  const aw = G.autoWalkState?.();
  set('awBanner', 'c', !!aw?.active && !G.autoPlay); if (aw?.active) set('awText', 't', `Auto-walking to ${aw.label || 'destination'}…`);
  if (t && !t.dead) { const db = debuffHtml(t); if (last.db !== db) { last.db = db; $('tgDebuffs').innerHTML = db; } }
  const now = performance.now() / 1000;
  G.skills.forEach((sk, i) => {
    const el = $('sk' + i); if (!el) return;
    const cdEnd = G.cds[sk.id] || 0, left = cdEnd - now;
    const p100 = left > 0 ? (left / sk.cd * 100) : 0;
    const k = `cd${i}`, v = left > 0 ? Math.ceil(left) : '';
    if (last[k] !== v) { last[k] = v; el.querySelector('.cdt').textContent = v; }
    el.querySelector('.cd').style.setProperty('--p', p100.toFixed(0) + '%');
    el.classList.toggle('nomp', !sk.locked && G.p.mp < sk.mp);
  });
  // potions
  const pc = (pre) => [1, 2, 3, 4].reduce((n, i) => n + G.count('cons', pre + i), 0);
  set('potHq', 't', pc('hp')); set('potMq', 't', pc('mp'));
}
let hbPage = 0;
const HB_PAGE = 5; // phones: 5 hotbar slots per page (slots 1-5 / 6-10)
// keyboard keys: slots 1-9 → '1'-'9', slot 10 → '0', set skill → '-'
export const hotkeyOf = (i) => (i < 9 ? i + 1 : i === 9 ? 0 : '-');
function setHotbarPage(p) { hbPage = p; $('actions').classList.toggle('pg2', !!p); const b = $('btnPage'); if (b) b.querySelector('b').textContent = p + 1; }
export function renderSkillBar() {
  if (!G.skills) return;
  const hb = Array.isArray(G.s?.hotbar) && G.skills.length > HOTBAR_N; // 10-slot hotbar + set skill (slot 10)
  $('actions').classList.toggle('hb', hb);
  $('btnPage')?.classList.toggle('hidden', !hb);
  for (let i = 0; i <= HOTBAR_N; i++) {
    const el = $('sk' + i); if (!el) continue;
    const sk = (hb || i < 5) ? G.skills[i] : null;
    el.onclick = null;
    if (!sk || (sk.empty && (!hb || i === HOTBAR_N))) { el.classList.add('hidden'); el.innerHTML = '<span class="cd"></span><span class="cdt"></span><span class="key"></span>'; continue; }
    el.classList.remove('hidden');
    const key = hb ? hotkeyOf(i) : i + 1;
    if (sk.empty) {
      el.classList.add('empty'); el.classList.remove('lock');
      el.innerHTML = `<span class="cd"></span><span class="cdt"></span><span class="key">${key}</span>`;
      el.setAttribute('aria-label', 'Empty skill slot ' + key);
      el.onclick = () => openPanel('skills');
      continue;
    }
    el.classList.remove('empty');
    el.classList.toggle('lock', !!sk.locked);
    el.innerHTML = `${skillIconHtml(sk)}${sk.locked ? `<i class="lk">${glyph('lock')}</i>` : ''}<span class="cd"></span><span class="cdt"></span><span class="key">${sk.locked && sk.lvl ? 'Lv' + sk.lvl : key}</span>`;
    el.setAttribute('aria-label', sk.name);
  }
  if (hb) {
    // phones show only one small '+' (first empty slot on the visible page); page flip only when page 2 is in use or page 1 is full
    const page = (p) => [0, 1, 2, 3, 4].map((k) => G.skills[p * HB_PAGE + k]);
    const p2used = page(1).some((x) => x && !x.empty), p1full = page(0).every((x) => x && !x.empty);
    $('btnPage')?.classList.toggle('hidden', !(p2used || p1full));
    if (!p2used && !p1full && hbPage) hbPage = 0;
    for (let i = 0; i < HOTBAR_N; i++) $('sk' + i)?.classList.remove('firstempty');
    for (const p of [0, 1]) { const k = page(p).findIndex((x) => !x || x.empty); if (k >= 0) $('sk' + (p * HB_PAGE + k))?.classList.add('firstempty'); }
    setHotbarPage(hbPage);
  }
  const best = (pre) => { for (let i = 4; i >= 1; i--) if (G.count('cons', pre + i)) return pre + i; return pre + 1; };
  const ph = best('hp'), pm = best('mp');
  $('potH').innerHTML = `${ico({ type: 'cons', key: ph })}<span class="q" id="potHq">0</span>`; $('potM').innerHTML = `${ico({ type: 'cons', key: pm })}<span class="q" id="potMq">0</span>`;
  last = {};
}
export function renderBuffs() {
  const t = Date.now(), bl = Object.entries(G.s?.blessings || {}).filter(([k, b]) => b && b.until > t && BLESSINGS[k]);
  $('buffs').innerHTML = bl.map(([k, b]) => `<i class="bless" title="${esc(BLESSINGS[k].name)}: +${Math.round(b.pct * 100)}% ${BLESSINGS[k].what} · ${Math.ceil((b.until - t) / 60000)} min left${b.by && b.by !== 'you' ? ' · from ' + esc(b.by) : ''}">${BLESSINGS[k].icon}<small>${Math.ceil((b.until - t) / 60000)}m</small></i>`).join('')
    + G.buffs.map((b) => `<i title="${esc(b.name)}">${skillOf(b.id) ? skillIconHtml(skillOf(b.id), '') : b.icon}</i>`).join('');
}
export function renderTracker() {
  const s = G.s; if (!s) return;
  const narrow = matchMedia('(max-width:600px), (max-height:430px)').matches;
  const all = Object.keys(s.quests.active).filter(forMe).sort((a, b) => (D.QUESTS[b].main ? 1 : 0) - (D.QUESTS[a].main ? 1 : 0)), ids = all.slice(0, narrow ? 2 : 3);
  const el = $('tracker');
  if (!ids.length) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const col = localStorage.getItem('ev_trk_col') === '1';
  el.classList.toggle('col', col);
  el.innerHTML = `<div class="th" data-th="1">Quests <span>${all.length}</span><i>${col ? '▸' : '▾'}</i></div>` + (col ? '' : ids.map((id) => {
    const q = D.QUESTS[id], ready = G.questReady(id);
    return `<div class="q"><b>${q.main ? '★ ' : ''}${esc(q.name)}${G.autoWalkQuest ? `<button class="qgo" data-go="${id}">🧭 Go</button>` : ''}</b>${ready ? `<div class="ok">✔ Return to ${esc(D.NPCS[G.questTurnInNpc(id)].name)}</div>` : q.obj.map((o, i) => { const t = G.objText(id, i); return `<div class="${t.done ? 'ok' : ''}">${o.t === 'collect' ? ii({ type: 'quest', key: o.i }) : '·'} ${esc(t.t)}${t.simple ? '' : ` ${t.p}/${t.n}`}</div>`; }).join('')}</div>`;
  }).join('') + (all.length > ids.length ? `<div class="more">+${all.length - ids.length} more…</div>` : ''));
  el.onclick = () => openPanel('quests');
  el.querySelector('[data-th]').onclick = (ev) => { ev.stopPropagation(); localStorage.setItem('ev_trk_col', col ? '0' : '1'); renderTracker(); };
  el.querySelectorAll('[data-go]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); G.autoWalkQuest?.(b.dataset.go); }; });
}
const DEBUFF_WORD = { slow: 'Slowed', root: 'Rooted', stun: 'Stunned', poison: 'Poisoned', burn: 'Burning', bleed: 'Bleeding', weak: 'Weakened', weaken: 'Weakened', armor: 'Armor Break', armorbreak: 'Armor Break', silence: 'Silenced', freeze: 'Frozen', taunt: 'Taunted' };
const DEBUFF_EL = { slow: 'frost chill', root: 'root earth', stun: 'stun bash', poison: 'poison', burn: 'fire burn', bleed: 'bleed slash', weak: 'curse weaken', weaken: 'curse weaken', armor: 'sunder', armorbreak: 'sunder', silence: 'silence curse', freeze: 'ice freeze', taunt: 'taunt' };
const KIND_WORD = { single: 'Single target', cone: 'Cone attack', aoeSelf: 'Area around you', aoeTarget: 'Area at target', line: 'Line attack', chain: 'Chain', buff: 'Buff', heal: 'Heal', shield: 'Shield', dash: 'Movement', taunt: 'Taunt', mana: 'Mana', passive: 'Passive', debuff: 'Debuff', dot: 'Damage over time' };
// target debuffs: accepts an array or an id->obj map of {id|key, name, icon, until|t, stacks}
function debuffHtml(t) {
  let L = t.debuffs; if (!L) return '';
  if (!Array.isArray(L)) L = Object.entries(L).map(([k, v]) => ({ id: k, ...(typeof v === 'object' ? v : { until: v }) }));
  const now = performance.now() / 1000;
  return L.filter((d) => d && (d.until == null || d.until > now)).slice(0, 6).map((d) => {
    const ty = String(d.type || d.kind || d.key || d.id || d.name || 'debuff').toLowerCase();
    const sk = skillOf(d.src || d.skill) || { id: 'db_' + ty, name: DEBUFF_WORD[ty] || ty, kind: 'debuff', element: DEBUFF_EL[ty] || ty };
    const left = d.until != null ? Math.ceil(d.until - now) : '';
    return `<i title="${esc(d.name || sk.name || '')}">${skillIconHtml(sk, '')}${d.stacks > 1 ? `<b>${d.stacks}</b>` : left !== '' && left < 100 ? `<b>${left}</b>` : ''}</i>`;
  }).join('');
}
export function bagChanged() { if (panelKind === 'bag') renderPanel(); if (panelKind === 'npc') renderPanel(); }

// minimap
export function drawMini() {
  const cv = $('mini'), x = cv.getContext('2d'), W = cv.width, R = 60, p = G.p.pos, sc = W / 2 / R;
  x.clearRect(0, 0, W, W);
  x.save(); x.beginPath(); x.arc(W / 2, W / 2, W / 2, 0, 7); x.clip();
  x.fillStyle = G.Z.kind === 'dungeon' ? '#0a0806' : '#1e2a1a88'; x.fillRect(0, 0, W, W);
  const yaw = G.cam.yaw;
  x.translate(W / 2, W / 2); x.rotate(yaw);
  const to = (wx, wz) => [(wx - p.x) * sc, (wz - p.z) * sc];
  if (G.Z.kind === 'dungeon') {
    x.fillStyle = '#4a3e30'; x.strokeStyle = '#4a3e30'; x.lineWidth = 5.6 * sc;
    const rooms = G.Z.rooms;
    for (let i = 1; i < rooms.length; i++) { x.beginPath(); x.moveTo(...to(rooms[i - 1][0], rooms[i - 1][1])); x.lineTo(...to(rooms[i][0], rooms[i][1])); x.stroke(); }
    rooms.forEach(([rx, rz, rr]) => { x.beginPath(); x.arc(...to(rx, rz), rr * sc, 0, 7); x.fill(); });
  } else {
    const h = G.Z.size / 2 - 12; x.strokeStyle = '#ffffff33'; x.lineWidth = 2; x.strokeRect(...to(-h, -h), h * 2 * sc, h * 2 * sc);
  }
  G.world.portals.forEach((pt) => { x.fillStyle = '#c87aff'; x.beginPath(); x.arc(...to(pt.pos.x, pt.pos.z), 6, 0, 7); x.fill(); });
  G.ents.forEach((e) => {
    if (e.dead) return;
    const [a, b] = to(e.pos.x, e.pos.z); if (Math.hypot(a, b) > W / 2) return;
    if (e.kind === 'npc') { const st = G.npcQuestState(e.id); x.fillStyle = st === 'ready' ? '#6fd86a' : st === 'avail' ? '#ffd54f' : '#e8d9a8'; x.beginPath(); x.arc(a, b, 5, 0, 7); x.fill(); }
    else { x.fillStyle = e.boss ? '#d07aff' : e.kind === 'rival' ? '#ff7a6a' : e.def.passive ? '#c8b86a' : '#ff4a3a'; x.beginPath(); x.arc(a, b, e.boss ? 7 : 3.5, 0, 7); x.fill(); }
  });
  x.restore();
  // player arrow (screen-up = camera forward)
  x.save(); x.translate(W / 2, W / 2); x.rotate(yaw - G.p.yaw + Math.PI);
  x.fillStyle = '#9fe0ff'; x.strokeStyle = '#000'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, -10); x.lineTo(7, 8); x.lineTo(0, 4); x.lineTo(-7, 8); x.closePath(); x.fill(); x.stroke(); x.restore();
}

// ================= PANELS =================
let panelKind = null, panelArg = null, panelTab = null, sub = null; // sub = item view stack
export function openPanel(kind, arg, tab) {
  if (!G.s) return;
  if (panelKind === kind && !arg && !sub && $('panel').classList.contains('hidden') === false) { closePanel(); return; }
  panelKind = kind; panelArg = arg; panelTab = tab || null; sub = null;
  $('panel').classList.remove('hidden');
  renderPanel();
}
export function closePanel() { MAP.unmountMap(); $('panel').classList.remove('mapmode'); panelKind = null; sub = null; $('panel').classList.add('hidden'); G.saveNow?.(); }
function setPanel(title, html, tabs) {
  $('pTitle').innerHTML = title; $('pBody').innerHTML = html;
  const tb = $('pTabs');
  if (tabs) { tb.classList.remove('hidden'); tb.innerHTML = tabs.map(([k, l]) => `<button class="tab ${k === panelTab ? 'on' : ''}" data-tab="${k}">${l}</button>`).join(''); tb.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { panelTab = b.dataset.tab; sub = null; renderPanel(); }; }); }
  else tb.classList.add('hidden');
  $('pBody').querySelectorAll('[data-act]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); act(b.dataset.act, b.dataset); }; });
}
function renderPanel() {
  if (!panelKind) return;
  if (panelKind !== 'map') { $('panel').classList.remove('mapmode'); MAP.unmountMap(); }
  if (sub) return sub.promo ? renderPromotion() : renderItemView();
  const body = $('pBody'), sc = body.scrollTop;
  ({ char: pChar, bag: pBag, skills: pSkills, quests: pQuests, map: pMap, sys: pSys, npc: pNpc, lb: pLeaderboard, raid: pRaid, mail: pMail })[panelKind]();
  body.scrollTop = sc;
}
const slotTile = (it, act, data = '', extra = '') => {
  if (!it) return `<button class="slot empty" data-act="${act}" ${data}>${extra}</button>`;
  const bad = it.type === 'gear' && !canEquip(it, G.s);
  return `<button class="slot r-${it.rarity || 'white'} ${bad ? 'bad' : ''}" data-act="${act}" ${data} data-tip="${esc(it.uid || '')}" aria-label="${esc(itemName(it))}">${ico(it)}${it.plus ? `<span class="pl">+${it.plus}</span>` : ''}${it.qty > 1 ? `<span class="qt">${it.qty}</span>` : ''}${act === 'eqview' ? '' : upMark(it)}${it.locked ? '<span class="lck">🔒</span>' : ''}${it.unique && it.rarity === 'green' ? '<span class="ustb">★</span>' : ''}</button>`;
};
// ---- bulk sell (G.bulkSellPreview / G.bulkSell when present, local fallback otherwise) ----
const bulk = { open: false, r: { white: true, green: false, unique: false, blue: false, orange: false }, keep: true, mode: 'sell', conf: false }; // mode 'salvage' in the bag
const bulkOpts = () => ({ rarities: Object.keys(bulk.r).filter((k) => bulk.r[k]), excludeUpgrades: bulk.keep });
const RAR_CHIPS = [['white', 'Normal', '#e6e1d6'], ['green', 'Fine', '#5fd068'], ['unique', 'Unique ★', '#ffd86a'], ['blue', 'Rare', '#4fa3ff'], ['orange', 'Raid', '#ff8a2a']];
const rarChips = () => RAR_CHIPS.map(([k, l, c]) => `<button class="rchk ${bulk.r[k] ? 'on' : ''}" data-act="bulkr" data-r="${k}"><i style="background:${c}"></i>${l}</button>`).join('');
const preciousN = (items) => items.filter((it) => G.isPreciousCat?.(G.itemCat?.(it))).length;
const bulkBtn = (act, verb, n, items) => { const p = preciousN(items); return `<button class="btn ${bulk.conf && p ? 'bad' : 'pri'} sm" data-act="${act}" style="margin-left:auto" ${n ? '' : 'disabled'}>${bulk.conf && p ? `Confirm: ${verb} ${n} (${p} rare)` : `${verb} ${n}`}</button>`; };
const findIt = (u) => typeof u === 'object' ? u : [...G.s.bag, ...Object.values(G.s.equip)].find((x) => x && x.uid === u);
function bulkPreview() {
  if (G.bulkSellPreview) {
    try { const r = G.bulkSellPreview(bulkOpts()); const items = (Array.isArray(r) ? r : r?.items || []).map(findIt).filter(Boolean); return { items, gold: r?.gold ?? items.reduce((n, it) => n + itemValue(it) * (it.qty || 1), 0) }; } catch { /* fall back */ }
  }
  const keeper = (it) => it.unique || it.rarity === 'orange' || (it.rarity === 'blue' && (!it.set || !bulk.r.blue)) || (bulk.keep && (upInfo(it)?.better || G.isKeeper?.(it)));
  const items = G.s.bag.filter((it) => it && it.type === 'gear' && !it.locked && bulk.r[it.rarity] && !keeper(it));
  return { items, gold: items.reduce((n, it) => n + itemValue(it), 0) };
}
function bulkSheet(mode = 'sell') {
  if (!bulk.open || bulk.mode !== mode) return '';
  if (mode === 'salvage') return salvageSheet();
  const pv = bulkPreview();
  const chip = (k, l, c) => `<button class="rchk ${bulk.r[k] ? 'on' : ''}" data-act="bulkr" data-r="${k}"><i style="background:${c}"></i>${l}</button>`;
  return `<div class="bulk"><div class="row"><b class="cz" style="color:var(--gold2)">Bulk sell</b><span class="soft" style="font-size:11px;margin-left:auto">Equipped and 🔒 locked items are never sold</span></div>
    <div class="row" style="margin:6px 0;flex-wrap:wrap;gap:4px">${rarChips()}</div><div class="soft" style="font-size:11px;margin:-2px 0 4px">Unique, Rare and Raid items (set, PvP and raid pieces too) are only included if you pick them, and ask you to confirm.</div>
    <div class="row"><button class="rchk ${bulk.keep ? 'on' : ''}" data-act="bulkkeep"><i style="background:#5ad84a"></i>Keep possible upgrades ▲</button></div>
    <div class="bprev">${pv.items.length ? pv.items.map((it) => `<span class="slot r-${it.rarity}">${ico(it)}</span>`).join('') : '<span class="soft" style="font-size:12px">Nothing matches.</span>'}</div>
    <div class="row"><span>${pv.items.length} item${pv.items.length === 1 ? '' : 's'} · <b class="gold">${gi('coin')} ${fmt(pv.gold)}g</b></span>${bulkBtn('bulkgo', 'Sell', pv.items.length, pv.items)}<button class="btn sm" data-act="bulkopen">Cancel</button></div></div>`;
}
// bulk salvage (bag): same filters as bulk sell, preview of total Forge Shards (G.bulkSalvagePreview / G.bulkSalvage)
function salvageSheet() {
  const pv = G.bulkSalvagePreview ? G.bulkSalvagePreview(bulkOpts()) : { items: [], shards: 0 }, items = pv.items.map(findIt).filter(Boolean);
  const chip = (k, l, c) => `<button class="rchk ${bulk.r[k] ? 'on' : ''}" data-act="bulkr" data-r="${k}"><i style="background:${c}"></i>${l}</button>`;
  const sh = ii({ type: 'cons', key: 'shard' });
  return `<div class="bulk"><div class="row"><b class="cz" style="color:var(--gold2)">Bulk salvage</b><span class="soft" style="font-size:11px;margin-left:auto">Equipped and 🔒 locked items are never salvaged</span></div>
    <div class="row" style="margin:6px 0;flex-wrap:wrap;gap:4px">${rarChips()}</div><div class="soft" style="font-size:11px;margin:-2px 0 4px">Unique, Rare and Raid items (set, PvP and raid pieces too) are only included if you pick them, and ask you to confirm.</div>
    <div class="row"><button class="rchk ${bulk.keep ? 'on' : ''}" data-act="bulkkeep"><i style="background:#5ad84a"></i>Keep possible upgrades ▲</button></div>
    <div class="bprev">${items.length ? items.map((it) => `<span class="slot r-${it.rarity}">${ico(it)}</span>`).join('') : '<span class="soft" style="font-size:12px">Nothing matches.</span>'}</div>
    <div class="row"><span>${items.length} item${items.length === 1 ? '' : 's'} · <b>${sh} +${fmt(pv.shards)} Forge Shards</b></span>${bulkBtn('bulksgo', 'Salvage', items.length, items)}<button class="btn sm" data-act="bulksalv">Cancel</button></div></div>`;
}
// ---- auto-play quest prompt ----
let aqCur = null;
function aqDo(k) { const c = aqCur; aqCur = null; $('aqCard')?.remove(); if (!(G.autoPlay && apMode() === 'quest')) return; try { c?.[k]?.(); } catch (e) { console.warn(e); } }
function showAutoQuestPrompt(o) {
  aqCur = o; $('aqCard')?.remove();
  const qid = typeof o.quest === 'string' ? o.quest : o.quest?.id, Q = D.QUESTS[qid] || o.quest || {};
  const npcId = typeof o.npc === 'string' ? o.npc : o.npc?.id || Q.giver, N = D.NPCS[npcId];
  const por = npcId && D.NPCS[npcId] ? npcPortrait(npcId) : '';
  document.getElementById('hud').insertAdjacentHTML('beforeend', `<div id="aqCard"><div class="aqh">${por ? `<img src="${por}" alt="">` : ''}<div><small>${N ? esc(N.name) + ' offers' : 'New quest'}</small><b>${esc(Q.name || 'Quest')}</b><small>Lv ${Q.lvl || '?'}${Q.main ? ' · Main story' : Q.repeat ? ' · Repeatable' : ''}</small></div></div>
    ${Q.reward ? rewardChips(Q) : ''}<div class="row aqb"><button class="btn pri sm" data-act="aqok">Accept</button><button class="btn sm" data-act="aqskip">Skip</button>${o.acceptAll && (o.more == null || o.more > 0) ? `<button class="btn sm" data-act="aqall">Accept all${o.more ? ` (${o.more + 1})` : ''}</button>` : ''}</div></div>`);
  $('aqCard').querySelectorAll('[data-act]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); act(b.dataset.act, b.dataset); }; });
}
G.onAutoQuestPrompt = showAutoQuestPrompt;

// ---- upgrade indicator (G.upgradeScore when present, else a gear-score comparison) ----
function upInfo(it) {
  if (!it || it.type !== 'gear' || !G.s) return null;
  if (it.cls && it.cls !== G.s.cls) return null;
  let r = null;
  if (G.upgradeScore) { try { r = G.upgradeScore(it); } catch { r = null; } }
  if (!r) {
    const eq = G.s.equip, slot = eqSlotFor(it, eq, G.s.cls);
    const cur = eq[slot]; if (cur === it) return null;
    const a = gearScore(it), b = cur ? gearScore(cur) : 0;
    r = { better: a > b * 1.02 + 0.5, worse: a < b * 0.98, delta: a - b };
  }
  if (typeof r === 'number') r = { better: r > 0, worse: r < 0, delta: r };
  if (r.relevant === false) return null;
  const low = r.levelOk === false || !!r.upgradeAt || (it.lvl || 1) > G.s.level;
  return { better: !!(r.better || r.upgradeAt), worse: r.worse != null ? !!r.worse && !r.better : (r.delta < 0 && !r.better && !r.upgradeAt), low, at: r.upgradeAt || it.lvl, delta: r.delta };
}
function upMark(it) {
  const u = upInfo(it); if (!u) return '';
  if (u.better) return u.low ? `<span class="upm low" title="Upgrade at level ${u.at}">▲<small>Lv${u.at}</small></span>` : '<span class="upm" title="Upgrade">▲</span>';
  if (u.worse) return '<span class="upm dn">▼</span>';
  return '';
}
// ---- item lock ----
function toggleLock(it) {
  const before = !!it.locked;
  if (G.toggleLock) { try { G.toggleLock(it.uid); } catch {} }
  if (!!it.locked === before) it.locked = !before;
  G.toast(it.locked ? `🔒 Locked ${itemName(it)} (won't be sold or destroyed)` : `Unlocked ${itemName(it)}`);
}

// ---- character ----
function pChar() {
  const s = G.s, st = G.st, C = D.CLASSES[s.cls], e = s.equip;
  const eq = (slot) => `<div class="eq">${slotTile(e[slot], 'eqview', `data-slot="${slot}"`, `<img class="ghost" src="${slotGhostURL(slot, s.cls)}" alt="">`)}<div>${slotName(slot)}</div></div>`;
  const row = (l, v) => `<div class="stat"><span>${l}</span><b>${v}</b></div>`;
  const gs = (k) => st.gearStats[k] ? ` <span class="up" style="font-size:11px">(+${st.gearStats[k]})</span>` : '';
  const fig = snapshot(heroLook(s), 'full', 150, 280);
  const offSlot = () => { if (!(hasOffhand(s) && (s.cls === 'fighter' || s.cls === 'cleric'))) return ''; const blocked = G.st?.twoHand ?? TWO_HAND(e.weapon); return blocked ? `<div class="eq off2h"><div class="slot empty" title="Two-handed weapon equipped"><img class="ghost" src="${slotGhostURL('offhand', s.cls)}" alt=""><span class="twoh">2H</span></div><div>Off-hand</div></div>` : eq('offhand'); };
  setPanel(`<img class="gi" src="${crestURL(s.cls, 72)}" alt=""> ${esc(s.name)} · Lv ${s.level} ${esc(cTitle(s))}`, `
  <div class="two">
    <div>
      <div class="doll"><div class="col">${eq('weapon')}${offSlot()}${eq('helmet')}${eq('top')}${eq('pants')}${eq('boots')}</div>
        <div class="figure">${fig ? `<img src="${fig}" alt="">` : `<img src="${crestURL(s.cls)}" alt="" style="inset:25%;width:50%;height:50%">`}</div>
        <div class="col">${eq('necklace')}${eq('earring')}${eq('ring1')}${eq('ring2')}<div class="eq"><div class="slot" style="pointer-events:none"><b style="font-family:Cinzel,serif;font-size:15px;color:#ffd84a">${fmt(Object.values(s.equip).reduce((n, it) => n + gearScore(it), 0))}</b></div><div>Gear score</div></div></div></div>
      <div class="row" style="justify-content:center;margin-top:12px"><span class="pill gold">${gi('coin')} ${fmt(s.gold)}</span><span class="pill" style="color:#ff9a8a">${gi('honor')} ${fmt(s.honor)} Honor</span>${rankBadge(s)}<span class="pill">☠ ${fmt(s.kills)} kills</span></div>
      ${[...new Set(Object.values(s.equip).map(jsetOf).filter(Boolean))].map(jsetBox).join('')}
      ${Object.entries(st.sets.counts).map(([k, n]) => { const S = D.SETS[s.cls].find((x) => x?.key === k); if (!S) return ''; return setBox(S, n); }).join('')}
    </div>
    <div>
      ${G.allocStat ? statAlloc() : `<div class="sect">Attributes</div>${D.STATS.map((k) => row(D.STAT_NAMES[k], st[k] + gs(k))).join('')}`}
      <div class="sect">Combat</div>
      ${row('Max HP', fmt(st.maxHp))}${row('Max MP', fmt(st.maxMp))}
      ${row('Attack power', fmt(st.atk))}${row('Skill power', fmt(st.spell))}
      ${row('Defense', fmt(st.def))}${st.res != null ? row('Resist', `${fmt(st.res)} <span class="soft">(−${st.resPct}% magic)</span>`) : ''}${row('Critical chance', pct(st.crit))}${row('Critical damage', pct(st.critDmg))}
      ${row('Attack speed', st.atkSpd.toFixed(2) + 's')}${st.hit != null ? row('Hit chance', pct(st.hit)) : ''}${row(st.hit != null ? 'Evasion' : 'Dodge', pct(st.dodge))}${st.heal ? row('Healing power', fmt(st.heal)) : ''}
      ${st.wtype && D.WEAPON_TYPES?.[st.wtype] ? row('Weapon type', `${esc(D.WEAPON_TYPES[st.wtype].name)} <span class="soft">(${st.hands === 2 ? 'two-handed' : 'one-handed'})</span>`) : ''}${st.range ? row('Attack range', (+st.range).toFixed(1) + 'm') : ''}${st.pierce ? row('Armor pierce', pct(st.pierce)) : ''}
      ${st.dmgPct ? row('Bonus damage', pct(st.dmgPct)) : ''}${st.dr ? row('Damage reduction', pct(st.dr)) : ''}
      ${row('HP regen', st.hpRegen.toFixed(1) + '/s')}${row('MP regen', st.mpRegen.toFixed(1) + '/s')}
      ${st.buff.move ? row('Move speed', '+' + pct(st.buff.move)) : ''}${st.xpPct ? row('XP bonus', '+' + pct(st.xpPct)) : ''}${st.goldPct ? row('Gold bonus', '+' + pct(st.goldPct)) : ''}
      <p class="soft" style="font-size:12px">${G.allocStat ? 'Each level grants stat points to spend. Gear adds the rest.' : 'Stats grow automatically each level. Gear adds the rest.'}</p>
    </div>
  </div>`);
}
// ---- promotion ----
let promoW = 'sword_shield';
function nextPromoQuest() {
  const s = G.s, P = D.PROMOTIONS?.[s.cls]?.[(s.promo || 0)]; if (!P || P.locked) return null;
  const step = (s.promo || 0) + 1, chain = Object.keys(D.QUESTS).filter((q) => D.QUESTS[q].cls === s.cls && D.QUESTS[q].promo && (D.QUESTS[q].promo === true ? 1 : D.QUESTS[q].promo) === step);
  const act = chain.find((q) => s.quests.active[q]); if (act) return act;
  return chain.find((q) => !s.quests.done[q] && G.questAvailable?.(q)) || P.questId;
}
const aAn = (w) => (/^[aeiou]/i.test(String(w || '')) ? 'an' : 'a'); // "Become an Archmage"
function showPromotion(id) { const s = G.s; promoW = s.equip.weapon?.wtype || s.wstyle || 'sword_shield'; sub = { promo: id }; renderPromotion(); }
function renderPromotion() {
  const s = G.s, id = sub.promo, P = D.PROMOTIONS?.[s.cls]?.[(s.promo || 0)] || {}, Q = D.QUESTS[id];
  if (P.paths) return renderPromotion2(P, Q);
  const bonus = Object.entries(P.bonus || {}).map(([k, v]) => `<span class="rc"><b>+${v}</b> ${D.STAT_NAMES[k]}</span>`).join('');
  const buffs = Object.entries(P.buffs || {}).map(([k, v]) => `<span class="rc"><b>+${v}${D.BUFFS[k]?.[3] ?? ''}</b> ${D.BUFFS[k]?.[0] || k}</span>`).join('');
  const promoSkills = (D.SKILL_TREES?.[s.cls] || []).filter((d) => d.promo === (s.promo || 0) + 1);
  const W = s.cls === 'fighter' && D.WEAPON_TYPES ? `<div class="sect">Choose your weapon style</div><div class="wpick">${Object.entries(D.WEAPON_TYPES).filter(([, w]) => (w.cls || 'fighter') === 'fighter').map(([k, w]) => `<button class="wopt ${promoW === k ? 'on' : ''}" data-act="promopick" data-w="${k}"><span class="wi">${ico({ type: 'gear', slot: 'weapon', cls: 'fighter', lvl: 26, rarity: 'green', wtype: k })}</span><b>${esc(w.name)}</b><small>${esc(w.desc || '')}</small></button>`).join('')}</div>` : '';
  $('pTabs').classList.add('hidden'); $('pTitle').innerHTML = `${gi('honor')} Promotion`;
  $('pBody').innerHTML = `<div class="promo"><div class="prc"><img src="${crestURL(s.cls)}" alt=""><i></i></div>
    <div class="prt"><small>${esc(D.CLASSES[s.cls].name)} → </small>${esc(P.name || 'Promotion')}</div>
    <p class="prd">${esc(P.desc || '')}</p>
    ${Q?.done ? `<div class="dlg">“${esc(Q.done)}”</div>` : ''}
    <div class="qrew" style="border:0;justify-content:center">${bonus}${buffs}</div>
    ${promoSkills.length ? `<div class="sect">New skills unlocked</div><div class="prsk">${promoSkills.map((d) => `<span>${skillIconHtml({ ...d, cls: s.cls }, 'gi')} ${esc(d.name)}</span>`).join('')}</div>` : ''}
    ${W}
    <div class="row actrow" style="justify-content:center"><button class="btn pri big" data-act="promook">Become ${aAn(P.name || 'champion')} ${esc(P.name || 'champion')}</button><button class="btn" data-act="back">Not yet</button></div></div>`;
  $('pBody').querySelectorAll('[data-act]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); act(b.dataset.act, b.dataset); }; });
}

// second promotion: a permanent choice between two paths (each button promotes straight away)
function renderPromotion2(P, Q) {
  const s = G.s, tree = D.SKILL_TREES?.[s.cls] || [];
  const hex = (c) => '#' + (c || 0xffd84a).toString(16).padStart(6, '0');
  const card = (x) => {
    const bonus = Object.entries(x.bonus || {}).map(([k, v]) => `<span class="rc"><b>+${v}</b> ${D.STAT_NAMES[k]}</span>`).join('');
    const buffs = Object.entries(x.buffs || {}).map(([k, v]) => `<span class="rc"><b>+${v}${D.BUFFS[k]?.[3] ?? ''}</b> ${D.BUFFS[k]?.[0] || k}</span>`).join('');
    const sk = tree.filter((d) => d.path === x.key).map((d) => `<span>${skillIconHtml({ ...d, cls: s.cls }, 'gi')} ${esc(d.name)} <small class="soft">Lv ${d.reqLvl}</small></span>`).join('');
    return `<div class="p2path" style="border:1px solid ${hex(x.color)}88;border-radius:10px;padding:10px;margin:8px 0;background:${hex(x.color)}14">
      <div class="prt" style="color:${hex(x.color)}">${esc(x.icon || '')} ${esc(x.name)}</div><p class="prd">${esc(x.desc)}</p>
      <div class="qrew" style="border:0;justify-content:center">${bonus}${buffs}</div><div class="prsk">${sk}</div>
      <div class="row" style="justify-content:center;margin-top:10px"><button class="btn pri big" data-act="promopath" data-path="${x.key}">Become ${aAn(x.name)} ${esc(x.name)}</button></div></div>`; // not sticky: two sticky rows piled up over "Not yet" on phones
  };
  $('pTabs').classList.add('hidden'); $('pTitle').innerHTML = `${gi('honor')} Second Promotion`;
  $('pBody').innerHTML = `<div class="promo"><div class="prc"><img src="${crestURL(s.cls)}" alt=""><i></i></div>
    <div class="prt"><small>${esc(D.classTitle(s))} → </small>Choose your path</div>
    ${Q?.done ? `<div class="dlg">“${esc(Q.done)}”</div>` : ''}
    <p class="prd"><b>This choice is permanent.</b> The other path's skills will be closed to you.</p>
    ${P.paths.map(card).join('')}
    <div class="row actrow" style="justify-content:center"><button class="btn" data-act="back">Not yet</button></div></div>`;
  $('pBody').querySelectorAll('[data-act]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); act(b.dataset.act, b.dataset); }; });
}

// ---- stat allocation (draft → preview → confirm) ----
let statDraft = {};
const draftUsed = () => Object.values(statDraft).reduce((a, b) => a + b, 0);
const STAT_ORDER = ['str', 'end', 'dex', 'spr', 'int'];
const STAT_HINT = { str: 'Physical attack damage (Fighter, Cleric, Archer)', end: 'HP and defense', dex: 'Aim and evasion', spr: 'MP and critical rate', int: 'Magic damage (Mage only)' };
function statAlloc() {
  const s = G.s, st = G.st, free = (s.statPoints || 0) - draftUsed(), used = draftUsed();
  const alloc = { ...(s.alloc || {}) }; for (const [k, n] of Object.entries(statDraft)) alloc[k] = (alloc[k] || 0) + n;
  let pv = st; if (used) { try { pv = computeStats({ ...s, alloc, statPoints: free }); } catch (e) { pv = st; } }
  const order = STAT_ORDER.filter((k) => D.STATS.includes(k));
  const rows = order.map((k) => {
    const dn = statDraft[k] || 0, desc = String(D.STAT_DESC?.[k] || STAT_HINT[k]).replace(/^\s*[A-Za-z]+\s*:\s*/, '').replace(/^./, (c) => c.toUpperCase());
    return `<div class="sta ${(s.cls !== 'mage' && k === 'int') || (s.cls === 'mage' && k === 'str') ? 'dim' : ''}"><div class="stn"><b>${D.STAT_NAMES[k]}</b><small>${esc(desc)}</small></div>
      <div class="stv"><b>${pv[k]}</b>${dn ? `<em>+${dn}</em>` : ''}<small>${st.base?.[k] != null ? `${st.base[k]} base` : ''}${st.gearStats?.[k] ? ` · +${st.gearStats[k]} gear` : ''}${s.alloc?.[k] ? ` · +${s.alloc[k]} spent` : ''}</small></div>
      <div class="stb">${dn ? `<button class="sbtn m" data-act="stsub" data-k="${k}">−</button>` : ''}<button class="sbtn" data-act="stadd" data-k="${k}" data-n="1" ${free > 0 ? '' : 'disabled'}>+1</button><button class="sbtn" data-act="stadd" data-k="${k}" data-n="5" ${free > 0 ? '' : 'disabled'}>+5</button></div></div>`;
  }).join('');
  const D2 = [['atk', 'Attack', fmt], ['spell', s.cls === 'mage' ? 'Magic power' : 'Skill power', fmt], ['maxHp', 'HP', fmt], ['maxMp', 'MP', fmt], ['def', 'Defense', fmt], ['res', 'Resist', fmt], ['hit', 'Aim (hit %)', pct], ['dodge', 'Evasion', pct], ['crit', 'Crit', pct]].filter(([k]) => st[k] != null);
  const prev = `<div class="stprev">${D2.map(([k, l, f]) => { const a = st[k], b = pv[k], dd = Math.round((b - a) * 10) / 10; return `<div><span>${l}</span><b>${f(b)}</b>${dd ? `<em class="${dd > 0 ? 'up' : 'down'}">${dd > 0 ? '+' : ''}${k === 'hit' || k === 'dodge' || k === 'crit' ? dd + '%' : fmt(dd)}</em>` : ''}</div>`; }).join('')}</div>`;
  const cost = G.resetStatsCost?.() || 0, spent = Object.values(s.alloc || {}).reduce((a, b) => a + b, 0);
  const fo = G.focus?.() || 'balanced', F = D.FOCUSES || {};
  const focusBox = G.setFocus ? `<div class="sect">Build focus</div>
    <div class="row" style="gap:6px;flex-wrap:wrap">${Object.entries(F).map(([k, f]) => `<button class="rchk ${k === fo ? 'on' : ''}" data-act="focus" data-f="${k}">${esc(f.name)}</button>`).join('')}</div>
    <div class="soft" style="font-size:12px;margin:4px 0">${esc(F[fo]?.desc || '')} Item scores, ▲ upgrade marks and auto-equip follow this focus.</div>
    <div style="font-size:12px;margin:2px 0 6px">Recommended for ${esc(F[fo]?.name || fo)} ${esc(D.CLASSES[s.cls].name)}: <b>${esc(G.buildPointsText())}</b></div>
    <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:6px"><button class="rchk ${G.settings.autoEquip !== false ? 'on' : ''}" data-act="autoeq"><i style="background:#5ad84a"></i>Auto-equip upgrades</button><button class="btn sm" data-act="eqbest">Equip best</button></div>` : '';
  return `${focusBox}<div class="sect">Attributes <span class="pill ptsb ${free > 0 ? 'has' : ''}" style="margin-left:4px">${free} point${free === 1 ? '' : 's'}</span></div>
    ${rows}
    <div class="sect" style="font-size:12px">${used ? 'Preview' : 'Derived stats'}</div>${prev}
    <div class="row ${used ? 'stbar' : ''}" style="margin-top:8px">${used ? `<button class="btn pri sm" data-act="stok">Confirm (${used})</button><button class="btn sm" data-act="stcancel">Cancel</button>` : ''}
      ${!used && free > 0 && G.allocRecommended ? `<button class="btn sm" data-act="stauto">Auto-assign${G.allocFocus ? ` (${esc(D.FOCUSES?.[G.focus()]?.name || '')})` : ''}</button>` : ''}
      ${spent && G.resetStats ? `<button class="btn sm bad" data-act="streset">Reset · ${fmt(cost)}g</button>` : ''}</div>`;
}
// ---- jewelry sets (D.JEWEL_SETS when gameplay adds them): {key:{name, pieces?, bonus:{2:{buffKey:v}, 3:{...}}}} ----
function jsetOf(it) { const k = it && (it.jset || it.jewelSet); return k && D.JEWEL_SETS?.[k] ? k : null; }
function jsetBox(k) {
  const S = D.JEWEL_SETS[k], n = Object.values(G.s.equip).filter((x) => jsetOf(x) === k).length, total = S.pieces?.length || S.size || 3;
  const fb = (o) => Object.entries(o || {}).map(([b, v]) => D.BUFFS[b] ? `${D.BUFFS[b][0]} +${v}${D.BUFFS[b][3]}` : D.STAT_NAMES[b] ? `+${v} ${D.STAT_NAMES[b]}` : `${b} +${v}`).join(', ');
  const tiers = S.bonus ? Object.entries(S.bonus) : [['2', S.two], ['3', S.three]].filter(([, v]) => v);
  return `<div class="setbox jset"><b style="color:#ffb84a">${esc(S.name)}</b> (${n}/${total})${tiers.map(([c, o]) => `<div class="${n >= +c ? 'on' : 'off'}">(${c}) ${fb(o)}</div>`).join('')}</div>`;
}
function setBox(S, n) {
  const fb = (o) => Object.entries(o).map(([k, v]) => `${D.BUFFS[k][0]} +${v}${D.BUFFS[k][3]}`).join(', ');
  const sk = D.SET_SKILLS[G.s.cls];
  return `<div class="setbox"><b style="color:#4fa3ff">${esc(S.name)}</b> (${n}/3)
    <div class="${n >= 2 ? 'on' : 'off'}">(2) ${fb(S.two)}</div>
    <div class="${n >= 3 ? 'on' : 'off'}">(3) ${fb(S.three)} · Unlocks skill <b>${skillIconHtml(sk, 'gi')} ${sk.name}</b> rank ${D.SETS[G.s.cls].indexOf(S) + 1}</div></div>`;
}

// ---- bag ----
let bagPage = 0;
const BAG_PAGE = 32;
function bagGrid(act, extra = '') {
  const s = G.s, pages = Math.max(1, Math.ceil(s.bag.length / BAG_PAGE));
  if (bagPage >= pages) bagPage = 0;
  const tabs = pages > 1 ? `<div class="bagtabs">${Array.from({ length: pages }, (_, p) => { const sl = s.bag.slice(p * BAG_PAGE, (p + 1) * BAG_PAGE); return `<button class="bagtab ${p === bagPage ? 'on' : ''}" data-act="bagpage" data-p="${p}" aria-label="Bag page ${p + 1}">${pages > 2 ? '' : gi('bag') + ' Bag '}${p + 1} <small>${sl.filter(Boolean).length}/${sl.length}</small></button>`; }).join('')}</div>` : '';
  const from = bagPage * BAG_PAGE;
  return tabs + `<div class="grid bagswipe">${s.bag.slice(from, from + BAG_PAGE).map((it, k) => slotTile(it, act, `data-i="${from + k}" ${extra}`)).join('')}</div>`;
}
// pouch (owner 12-18): potions, Forge Shards and Re-roll Stones, no bag space
const pouchIt = (k) => ({ type: 'cons', key: k, qty: +(G.s.pouch?.[k]) || 0 });
function pouchStrip(extra = '') {
  const P = G.s.pouch || {}, keys = (D.POUCH_KEYS || []).filter((k) => +P[k] > 0);
  return `<div class="sect" style="margin-top:2px">${ii({ type: 'cons', key: 'hp2' })} Pouch <span class="soft" style="font-size:11px;font-weight:400">potions, shards, re-roll stones, scrolls · no bag space</span></div>
    <div class="grid pouchgrid">${keys.map((k) => slotTile(pouchIt(k), 'pouchview', `data-k="${k}" ${extra}`)).join('') || '<span class="soft" style="font-size:12px">Empty</span>'}</div>`;
}
function bindBagSwipe() {
  const g = document.querySelector('#pBody .bagswipe'); if (!g || G.s.bag.length <= BAG_PAGE) return;
  let x0 = null;
  g.addEventListener('pointerdown', (e) => { x0 = e.clientX; });
  g.addEventListener('pointerup', (e) => { if (x0 == null) return; const dx = e.clientX - x0; x0 = null; const pages = Math.ceil(G.s.bag.length / BAG_PAGE); if (Math.abs(dx) > 60) { bagPage = (bagPage + (dx < 0 ? 1 : -1) + pages) % pages; renderPanel(); } });
}
function pBag() {
  const s = G.s;
  setPanel(`${gi('bag')} Bag <span class="soft" style="font-size:13px;font-family:'Nunito Sans'">${s.bag.filter(Boolean).length}/${s.bag.length}</span>`, `
    <div class="row" style="margin-bottom:10px"><span class="pill gold">${gi('coin')} ${fmt(s.gold)}</span><span class="soft" style="font-size:12px">Tap an item to use or equip it.</span></div>
    ${pouchStrip()}
    <div class="sect">Bag</div>
    ${bagGrid('bagview')}
    ${bulkSheet('salvage')}
    <div class="row" style="margin-top:12px"><button class="btn sm" data-act="sortbag">Sort</button>${G.bulkSalvage ? `<button class="btn sm" data-act="bulksalv">${ii({ type: 'cons', key: 'shard' })} Bulk salvage…</button>` : ''}<span class="soft" style="font-size:11px"><b class="up">▲</b> upgrade · <b style="color:#9a9a9a">▲Lv</b> upgrade at that level · 🔒 locked</span></div>`);
  bindBagSwipe();
}

// ---- skills ----
let skSel = null, skBranch = null;
function pSkills() {
  if (!D.SKILL_TREES || !G.skillInfo) return pSkillsOld();
  const s = G.s, cls = s.cls, tree = (D.SKILL_TREES[cls] || []).filter((d) => !d.path || !s.promoPath2 || d.path === s.promoPath2), branches = D.SKILL_BRANCHES?.[cls] || [{ key: undefined, name: 'Skills', color: '#e0b25a' }];
  if (!skBranch || !branches.some((b) => b.key === skBranch)) skBranch = branches[0].key;
  if (skSel && !tree.some((d) => d.id === skSel)) skSel = null;
  const rank = (id) => s.skills?.[id] || 0;
  const col = (c) => typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : (c || '#e0b25a');
  const node = (d) => {
    const r = rank(d.id), can = G.canLearn(d.id) || {}, max = d.maxRank || 5;
    const st = r >= max ? 'max' : r > 0 ? (can.ok ? 'up' : 'have') : can.ok ? 'can' : 'lock';
    const pips = Array.from({ length: max }, (_, i) => `<i class="${i < r ? 'on' : ''}"></i>`).join('');
    return `<button class="sknode ${st} ${skSel === d.id ? 'sel' : ''} ${d.passive || d.kind === 'passive' ? 'pas' : ''}" data-act="sksel" data-id="${d.id}" data-node="${d.id}"><span class="skic">${skillIconHtml({ ...d, cls })}${st === 'lock' ? `<em>${glyph('lock', 'gly')}</em>` : ''}${st === 'can' || st === 'up' ? '<u>+</u>' : ''}</span><span class="pips">${pips}</span><span class="nm">${esc(d.name)}</span></button>`;
  };
  const colHtml = (b) => {
    const list = tree.filter((d) => b.key === undefined || d.branch === b.key), tiers = [...new Set(list.map((d) => d.tier || 1))].sort((x, y) => x - y);
    return `<div class="brcol ${b.key === skBranch ? 'on' : ''}" data-br="${b.key}" style="--bc:${col(b.color)}"><div class="brh">${esc(b.name)}<small>${list.reduce((n, d) => n + rank(d.id), 0)} pts</small></div><svg class="brlines"></svg>
      ${tiers.map((t) => { const tl = list.filter((d) => (d.tier || 1) === t); return `<div class="tier"><span class="tl">Lv ${Math.min(...tl.map((d) => d.reqLvl || d.lvl || 1))}</span>${tl.map(node).join('')}</div>`; }).join('')}</div>`;
  };
  // detail card
  let det = '';
  if (skSel) {
    const d = tree.find((x) => x.id === skSel), r = rank(skSel), info = G.skillInfo(skSel, Math.max(1, r)) || d, can = G.canLearn(skSel) || {};
    const max = info.maxRank || d.maxRank || 5, passive = info.passive || d.kind === 'passive';
    const inBar = (s.hotbar || []).indexOf(skSel);
    const reqs = (d.req || []).map((id) => tree.find((x) => x.id === id)).filter(Boolean);
    const stat = [info.mp ? `${info.mp} MP` : '', info.cd ? `${info.cd}s cooldown` : '', info.range ? `${info.range}m range` : '', info.radius ? `${info.radius}m radius` : ''].filter(Boolean).join(' · ');
    det = `<div class="skdet" style="--bc:${col((branches.find((b) => b.key === d.branch) || {}).color)}">
      <div class="skdh"><span class="skic big">${skillIconHtml({ ...d, cls })}</span><div><b>${esc(info.name)}</b><small>${passive ? 'Passive' : esc(KIND_WORD[info.kind] || info.kind || '')} · Rank ${r}/${max}${d.reqLvl ? ` · Requires level ${d.reqLvl}` : ''}</small>${stat && !passive ? `<small>${stat}</small>` : ''}</div><button class="x2" data-act="skclose" aria-label="Close">✕</button></div>
      ${r ? `<div class="skr"><span>Rank ${r}</span>${esc(info.desc || '')}</div>` : `<div class="skr"><span>Rank 1</span>${esc(info.desc || d.desc || '')}</div>`}
      ${r && r < max && info.next ? `<div class="skr nx"><span>Rank ${r + 1}</span>${esc(info.next)}</div>` : ''}
      ${reqs.length ? `<div class="skreq">Requires: ${reqs.map((q) => `<b class="${rank(q.id) ? 'up' : 'down'}">${esc(q.name)}</b>`).join(', ')}</div>` : ''}
      <div class="row" style="margin-top:8px">
        <button class="btn pri" data-act="sklearn" data-id="${skSel}" ${can.ok ? '' : 'disabled'}>${r ? (r >= max ? 'Max rank' : `Rank up → ${r + 1}`) : 'Learn'}${can.ok ? ` · 1 ${gi('xp')}` : ''}</button>
        ${!can.ok && can.reason && r < max ? `<span class="soft" style="font-size:12px">${esc(can.reason)}</span>` : ''}
      </div>
      ${!passive && r ? `<div class="hbpick"><span class="rl">Hotbar</span>${Array.from({ length: HOTBAR_N }, (_, i) => { const id = s.hotbar?.[i], o = id && (tree.find((x) => x.id === id)); return `<button class="hbs ${i === inBar ? 'on' : ''}" data-act="skbar" data-slot="${i}" data-id="${skSel}" aria-label="Slot ${i + 1}">${o ? skillIconHtml({ ...o, cls }, '') : ''}<b>${i + 1}</b></button>`; }).join('')}${inBar >= 0 ? `<button class="btn sm" data-act="skbar" data-slot="${inBar}" data-id="">Remove</button>` : ''}</div>` : passive ? '<p class="soft" style="font-size:12px;margin:6px 0 0">Passive skills work automatically once learned.</p>' : ''}
    </div>`;
  }
  const set = G.skills?.[HOTBAR_N], sets = D.SET_SKILLS[cls];
  setPanel(`${gi('skills')} Skills`, `
    <div class="row" style="margin-bottom:8px"><span class="pill ptsb ${s.skillPoints ? 'has' : ''}">${gi('xp')} ${s.skillPoints || 0} skill point${s.skillPoints === 1 ? '' : 's'}</span><span class="soft" style="font-size:12px">Tap a skill to learn it or put it on your hotbar.</span>${G.skillPointsSpent?.() ? `<button class="btn sm bad" data-act="skreset" style="margin-left:auto">Reset · ${fmt(G.resetSkillsCost())}g</button>` : ''}</div>
    ${det}
    <div class="brtabs">${branches.map((b) => `<button class="brt ${b.key === skBranch ? 'on' : ''}" data-act="skbr" data-br="${b.key}" style="--bc:${col(b.color)}">${esc(b.name)}</button>`).join('')}</div>
    <div class="tree n${branches.length}">${branches.map(colHtml).join('')}</div>
    <div class="li" style="margin-top:10px;border-color:#4fa3ff88;${set && !set.empty ? '' : 'opacity:.7'}"><div class="ic round">${skillIconHtml(sets)}</div><div class="tx"><b style="color:#4fa3ff">${esc(sets.name)} · Set skill${set?.rank ? ` rank ${set.rank}` : ''}</b><small>${esc(sets.desc)}</small><small>${set && !set.empty ? 'Active: on hotkey 9 / the blue button.' : `Wear all 3 pieces (top, pants, boots) of a blue ${D.CLASSES[cls].name} set to unlock.`}</small></div></div>`);
  requestAnimationFrame(drawSkillLines);
}
function drawSkillLines() {
  if (panelKind !== 'skills') return;
  const tree = D.SKILL_TREES?.[G.s.cls] || [];
  document.querySelectorAll('#pBody .brcol').forEach((colEl) => {
    const svg = colEl.querySelector('.brlines'); if (!svg) return;
    const cr = colEl.getBoundingClientRect(); svg.setAttribute('viewBox', `0 0 ${cr.width} ${cr.height}`);
    let h = '';
    colEl.querySelectorAll('[data-node]').forEach((n) => {
      const d = tree.find((x) => x.id === n.dataset.node); if (!d?.req) return;
      const a = n.querySelector('.skic').getBoundingClientRect();
      d.req.forEach((rid) => {
        const m = colEl.querySelector(`[data-node="${rid}"] .skic`); if (!m) return;
        const b = m.getBoundingClientRect(), on = (G.s.skills?.[rid] || 0) > 0;
        const x1 = b.left + b.width / 2 - cr.left, y1 = b.bottom - cr.top, x2 = a.left + a.width / 2 - cr.left, y2 = a.top - cr.top;
        h += `<path d="M${x1} ${y1} C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}" class="${on ? 'on' : ''}"/>`;
      });
    });
    svg.innerHTML = h;
  });
}
function pSkillsOld() {

  const s = G.s;
  const sets = D.SET_SKILLS[s.cls];
  setPanel(`${gi('skills')} Skills`, `<div class="list">${G.skills.map((sk, i) => `<div class="li" style="${sk.locked ? 'opacity:.5' : ''}${sk.rank ? ';border-color:#4fa3ff' : ''}"><div class="ic round">${skillIconHtml(sk)}</div><div class="tx"><b>${esc(sk.name)}${sk.rank ? ` <span style="color:#4fa3ff">· Set rank ${sk.rank}</span>` : ''}</b><small>${esc(sk.desc)}</small><small>${sk.mp} MP · ${sk.cd}s cooldown${sk.locked ? ` · <b style="color:#ffd84a">Unlocks at level ${sk.lvl}</b>` : ''}</small></div><span class="pill">${i + 1}</span></div>`).join('')}
    ${G.st.setRank ? '' : `<div class="li" style="opacity:.6;border-color:#4fa3ff66"><div class="ic round">${skillIconHtml(sets)}</div><div class="tx"><b style="color:#4fa3ff">${sets.name} (Set skill)</b><small>${esc(sets.desc)}</small><small>Wear all 3 pieces (top, pants, boots) of a blue ${D.CLASSES[s.cls].name} set to unlock. Higher set tiers give higher ranks.</small></div></div>`}
    </div><p class="soft" style="font-size:12px">Normal attacks: tap the big attack button once and you'll keep swinging at your target. Skills cost MP and share a short global cooldown.</p>`);
}

// ---- quests ----
let qTab = 'active';
const syncQTab = () => { if (panelKind === 'quests' && ['active', 'available', 'done'].includes(panelTab)) qTab = panelTab; };
// quests the hero could pick up now, plus "coming soon" ones 1-3 levels above
function questLists() {
  const s = G.s, now = [], soon = [];
  for (const id of Object.keys(D.QUESTS)) {
    const q = D.QUESTS[id]; if (!forMe(id) || s.quests.active[id]) continue;
    if (G.questAvailable?.(id)) now.push(id);
    else if (!q.locked && (!q.cls || q.cls === s.cls) && (q.repeat || !s.quests.done[id]) && (!q.pre || s.quests.done[q.pre]) && q.lvl > s.level && q.lvl <= s.level + 3) soon.push(id);
  }
  const byLvl = (a, b) => (D.QUESTS[b].main ? 1 : 0) - (D.QUESTS[a].main ? 1 : 0) || D.QUESTS[a].lvl - D.QUESTS[b].lvl;
  return { now: now.sort(byLvl), soon: soon.sort(byLvl) };
}
let qCountT = 0, qCountV = 0;
function availCount() { const t = performance.now(); if (t - qCountT > 1500) { qCountT = t; try { qCountV = questLists().now.length; } catch { qCountV = 0; } } return qCountV; }
function goGiver(id) {
  const Q = D.QUESTS[id], z = G.NPC_ZONE?.[Q.giver], n = (D.ZONES[z]?.npcs || []).find((x) => x.id === Q.giver);
  if (n && G.autoWalkTo) { if (G.autoWalkTo({ zone: z, x: n.x, z: n.z, npc: Q.giver, label: D.NPCS[Q.giver].name }) !== false) closePanel(); }
  else if (n && G.walkToPoint) { G.walkToPoint(z, n.x, n.z); closePanel(); }
}
function availCard(id, soon) {
  const Q = D.QUESTS[id], N = D.NPCS[Q.giver], z = D.ZONES[G.NPC_ZONE?.[Q.giver]];
  return `<div class="qcard avl ${Q.main ? 'main' : ''} ${soon ? 'soon' : ''}"><div class="qhead"><span class="qmark ${soon ? 'wait' : ''}">${Q.main ? '★' : Q.repeat ? '↻' : '!'}</span><b>${esc(Q.name)}</b><span class="qlv ${soon ? 'lvb' : ''}">${soon ? `Lv ${Q.lvl}` : `Lv ${Q.lvl}${Q.main ? ' · Main story' : Q.repeat ? ' · Repeatable' : ''}`}</span></div>
    <div class="qgiver">${N ? `${esc(N.name)}${z ? ` · ${esc(z.name)}` : ''}` : ''}${soon ? ` · <i>Coming soon (reach level ${Q.lvl})</i>` : ''}</div>
    ${soon ? '' : `<p class="qtext">${esc(Q.text)}</p>`}${rewardChips(Q)}
    ${soon ? '' : `<div class="qact">${G.autoWalkTo || G.walkToPoint ? `<button class="btn sm" data-act="qgiver" data-id="${id}">🧭 Go to ${esc(N?.name.split(' ')[0] || 'giver')}</button>` : ''}</div>`}</div>`;
}
function pQuests() {
  syncQTab();
  const s = G.s, ids = Object.keys(s.quests.active).filter(forMe).sort((a, b) => (D.QUESTS[b].main ? 1 : 0) - (D.QUESTS[a].main ? 1 : 0)), L = questLists(); // main story first (like the tracker)
  if (qTab === 'available') {
    const zones = {}; L.now.forEach((id) => { const z = G.NPC_ZONE?.[D.QUESTS[id].giver] || 'town'; (zones[z] ||= []).push(id); });
    const zo = Object.keys(D.ZONES).filter((z) => zones[z]);
    setPanel(`${gi('quests')} Quest Log`, `${!L.now.length ? '<p class="soft">Nothing new to pick up right now. Level up or finish your active quests to unlock more.</p>' : ''}
      ${zo.map((z) => `<div class="sect">${esc(D.ZONES[z].name)} <span class="soft" style="font-family:'Nunito Sans';font-size:11px">${zones[z].length}</span></div>${zones[z].map((id) => availCard(id)).join('')}`).join('')}
      ${L.soon.length ? `<div class="sect">Coming soon</div>${L.soon.map((id) => availCard(id, true)).join('')}` : ''}`, qTabs(ids.length, L.now.length));
    return;
  }
  if (qTab === 'done') {
    const done = Object.keys(s.quests.done).filter((id) => D.QUESTS[id] && forMe(id)).reverse();
    setPanel(`${gi('quests')} Quest Log`, `<div class="list">${done.map((id) => { const Q = D.QUESTS[id]; return `<div class="li" style="opacity:.8"><div class="ic round" style="font-size:18px;color:#5ad84a">✔</div><div class="tx"><b>${Q.main ? '★ ' : ''}${esc(Q.name)}</b><small>Lv ${Q.lvl} · ${esc(D.NPCS[Q.giver]?.name || '')}</small></div></div>`; }).join('') || '<p class="soft">No completed quests yet.</p>'}</div>`, qTabs(ids.length, L.now.length));
    return;
  }
  qTab = 'active';
  const doneMain = Object.keys(D.QUESTS).filter((id) => D.QUESTS[id].main && s.quests.done[id]).length;
  const totalMain = Object.keys(D.QUESTS).filter((id) => D.QUESTS[id].main).length;
  setPanel(`${gi('quests')} Quest Log`, `
    <div class="soft" style="margin-bottom:8px;font-size:13px">Main story: ${storyChapter()} · ${doneMain}/${totalMain} complete</div>
    ${ids.length ? '' : '<p class="soft">No active quests. NPCs with a <b style="color:#ffd54f">!</b> have work for you.</p>'}
    <div class="list">${ids.map((id) => { const q = D.QUESTS[id], ready = G.questReady(id); const z = D.ZONES[G.NPC_ZONE[G.questTurnInNpc(id)]];
      return `<div class="li" style="align-items:flex-start;${q.main ? 'border-color:#e0b25a' : ''}"><div class="ic round">${q.main ? `<img class="gly" src="${crestURL(G.s.cls, 72)}" alt="">` : glyph(q.repeat ? 'coin' : 'quests')}</div><div class="tx"><b style="${q.main ? 'color:#f5d58a' : ''}">${esc(q.name)}</b> <span class="soft" style="font-size:12px">Lv ${q.lvl}${q.main ? ' · Main story' : ''}</span><small>${esc(q.text)}</small>
      ${q.obj.map((o, i) => { const t = G.objText(id, i); return `<div class="qobj ${t.done ? 'up' : ''}">${o.t === 'collect' ? ii({ type: 'quest', key: o.i }) : t.done ? '✔' : '○'} ${esc(t.t)}${t.simple ? '' : ` ${t.p}/${t.n}`}</div>`; }).join('')}
      ${ready ? `<div class="up" style="font-size:13px;font-weight:800">Return to ${esc(D.NPCS[G.questTurnInNpc(id)].name)} (${esc(z.name)})</div>` : ''}
      <small>Reward: ${rewardText(q)}</small></div><div style="display:flex;flex-direction:column;gap:6px;flex:none">${G.autoWalkQuest ? `<button class="btn sm" data-act="autowalk" data-id="${id}">🧭 Go</button>` : ''}${q.main ? '' : `<button class="btn sm bad" data-act="abandon" data-id="${id}">✕</button>`}</div></div>`; }).join('')}</div>`, qTabs(ids.length, L.now.length));
}
// the chapter the hero is in (first one whose finale is not turned in); was hard-coded "Chapter I"
function storyChapter() { const C = D.CHAPTERS || [], ch = C.find((c) => !G.s.quests.done[c.finale]) || C[C.length - 1]; if (!ch) return 'Chapter I'; const R = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']; return `Chapter ${R[ch.n] || ch.n} · ${esc(ch.name)}`; }
function qTabs(a, n) { panelTab = qTab; return [['active', `Active <span class="tcount">${a}</span>`], ['available', `Available <span class="tcount ${n ? 'hot' : ''}">${n}</span>`], ['done', 'Completed']]; }
function rewardText(q) {
  const r = q.reward, parts = [];
  if (r.xp) parts.push(`${fmt(r.xp)} XP`); if (r.gold) parts.push(`${fmt(r.gold)} gold`); if (r.honor) parts.push(`${r.honor} Honor`);
  if (r.item) parts.push(`<span style="color:${RAR(r.item.rarity).color}">${ii({ type: 'gear', slot: r.item.slot, cls: ['necklace', 'earring', 'ring'].includes(r.item.slot) ? null : G.s.cls, lvl: q.lvl, rarity: r.item.rarity })} ${RAR(r.item.rarity).name} ${slotName(r.item.slot)}</span>`);
  if (r.pots) parts.push(Object.entries(r.pots).map(([k, n]) => `${ii({ type: 'cons', key: k })}${n}× ${D.CONSUMABLES[k].name}`).join(', '));
  return parts.join(' · ');
}

// ---- map ----
function pMap() {
  if (panelTab !== 'world') panelTab = 'local';
  const Z = G.Z, cb = (m) => { if (m === 'close') closePanel(); else renderPanel(); };
  setPanel(`${gi('map')} ${panelTab === 'world' ? 'World of Embervale' : esc(Z.name)}`, panelTab === 'world' ? MAP.worldMapHtml() : MAP.localMapHtml(), [['local', `${gi('map')} Local`], ['world', `${gi('travel')} World`]]);
  $('panel').classList.add('mapmode');
  if (panelTab === 'world') MAP.mountWorldMap(cb); else MAP.mountLocalMap(cb);
}
const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
function label(x, a, b, t, c) {
  x.font = 'bold 15px system-ui'; const W = x.canvas.width, w = x.measureText(t).width, pad = 6;
  // keep labels inside the map: flip alignment near the edges
  if (a - w / 2 < pad) { x.textAlign = 'left'; a = Math.max(pad, a - 8); } else if (a + w / 2 > W - pad) { x.textAlign = 'right'; a = Math.min(W - pad, a + 8); } else x.textAlign = 'center';
  b = Math.max(16, Math.min(x.canvas.height - 6, b));
  x.lineWidth = 4; x.strokeStyle = '#000c'; x.strokeText(t, a, b); x.fillStyle = c; x.fillText(t, a, b); x.textAlign = 'center';
}

// ---- auto-play settings: renders whatever G.settings.autoPlay* knobs exist ----
function autoPlaySettings(st) {
  if (!G.toggleAutoPlay) return '';
  const qok = apQuestOK();
  const pick = (k, opts, unit) => `<div class="row"><span class="aplab">${{ autoHpPct: 'Drink HP potion below', autoRadius: 'Hunting radius' }[k]}</span>${opts.map((o) => `<button class="btn sm ${st[k] === o ? 'pri' : ''}" data-act="apset" data-k="${k}" data-v="${o}">${o}${unit}</button>`).join('')}</div>`;
  const tog = (k, l) => k in st ? `<div class="row"><span class="aplab">${l}</span><button class="btn sm ${st[k] ? 'pri' : ''}" data-act="apset" data-k="${k}">${st[k] ? 'On' : 'Off'}</button></div>` : '';
  const mode = st.autoMode !== 'hunt' && qok ? 'quest' : 'hunt';
  return `<div class="sect">Auto-play</div>
    <div class="row"><button class="btn sm ${G.autoPlay ? 'pri' : ''}" data-act="aptoggle">Auto-play: ${G.autoPlay ? (apMode() === 'quest' ? 'Questing' : 'Hunting') : 'Off'}</button><span class="soft" style="font-size:12px">Also the AUTO button by the attack button (Z on desktop)${qok ? '; hold it to pick a mode' : ''}. Not in towns or PvP.</span></div>
    ${qok ? `<div class="row"><span class="aplab">AUTO button does</span><button class="btn sm ${mode === 'quest' ? 'pri' : ''}" data-act="apmode" data-v="quest">Do quests</button><button class="btn sm ${mode === 'hunt' ? 'pri' : ''}" data-act="apmode" data-v="hunt">Hunt here</button></div>` : ''}
    ${pick('autoHpPct', [25, 40, 55, 70], '%')}
    ${pick('autoRadius', [1, 15, 30, 45, 60], 'm')}${st.autoRadius <= 1 ? '<div class="soft" style="font-size:11px;margin:-2px 0 4px">1 m: stay on the spot and fight whatever comes to you (no roaming, no elite hunting).</div>' : ''}
    <div class="row"><span class="aplab">Use skills</span><button class="btn sm ${st.autoSkills ? 'pri' : ''}" data-act="apset" data-k="autoSkills">${st.autoSkills ? 'On' : 'Off'}</button></div>
    ${tog('autoAcceptQuests', 'Auto-accept quests')}${tog('autoSpendPoints', 'Spend new points')}${tog('autoRestock', 'Restock potions in town')}${tog('autoRevive', 'Revive and resume')}`;
}
// ---- system ----
function pSys() {
  const st = G.settings;
  setPanel(`${gi('sys')} Menu`, `
    <div class="sect">Graphics</div>
    <div class="row">${['low', 'medium', 'high'].map((q) => `<button class="btn sm ${st.quality === q ? 'pri' : ''}" data-act="quality" data-q="${q}">${q[0].toUpperCase() + q.slice(1)}</button>`).join('')}
    <button class="btn sm ${st.shadows ? 'pri' : ''}" data-act="shadows">Shadows: ${st.shadows ? 'On' : 'Off'}</button>
    <button class="btn sm ${st.newModels ? 'pri' : ''}" data-act="newModels">Anime character models: ${st.newModels ? 'On' : 'Off'}</button></div>
    ${Net.role === 'owner' ? `<div class="row"><button class="btn sm ${st.oneHit ? 'bad' : ''}" data-act="oneHit">👑 Owner: 1-hit kill ${st.oneHit ? 'ON' : 'Off'}</button><span class="soft" style="font-size:11px">Only you see this. Warfront honor isn't submitted while it's on.</span></div>` : ''}
    <p class="soft" style="font-size:12px">If the game feels slow on your phone, choose Low and turn shadows off.</p>
    <div class="sect">Gameplay</div>
    <div class="row"><button class="btn sm ${st.autoAttack ? 'pri' : ''}" data-act="autoatk">Auto-attack: ${st.autoAttack ? 'On' : 'Off'}</button></div>
    <p class="soft" style="font-size:12px">With auto-attack on, your hero keeps fighting the current target (and picks the next nearby foe) without holding the attack button.</p>
    ${autoPlaySettings(st)}
    <div class="sect">Account</div>
    <div class="row"><button class="btn sm" data-act="savenow">💾 Save now</button><button class="btn sm" data-act="title">👥 Switch character</button><button class="btn sm" data-act="unstuck">🆘 Unstuck</button><button class="btn sm" data-act="lbopen">🏆 Leaderboards</button><button class="btn sm" data-act="xfer">⇄ Transfer heroes</button></div>
    <p class="soft" style="font-size:12px">${Net.status()}</p>
    <p class="soft vtag">Embervale Online ${VERSION}</p>
    ${AUTH.accountMenuHtml?.() || ''}
    <div class="sect">Controls</div>
    <div class="soft" style="font-size:13px">
      <b>Phone:</b> drag anywhere on the left half to move · swipe the right side to turn the camera · pinch to zoom · tap a monster to target it · tap an NPC to walk over and talk.<br>
      <b>Desktop:</b> WASD move · drag to look · scroll to zoom · Space attack · 1–9, 0 hotbar skills (10 slots) · − (minus) or G set skill · Tab next target · Q/E potions · Z auto-play · R mount · F talk/enter · C character · B bag · K skills · L quests · M map.
    </div>`);
}

// ================= ITEM VIEW =================
// sub = {it, from:'bag'|'equip'|'shop'|'storage'|'honor', i, slot, price}
function showItem(o) { sub = o; renderItemView(); }
function itemLines(it) {
  if (it.type === 'cons') { const c = D.CONSUMABLES[it.key]; return `<div class="it-line">${c.hp ? `Restores ${c.hp} HP` : c.mp ? `Restores ${c.mp} MP` : esc(c.desc || '')}</div>${c.lvl ? `<div class="it-line soft">Requires level ${c.lvl}</div>` : ''}`; }
  if (it.type === 'quest') return '<div class="it-line soft">Quest item</div>';
  const m = 1 + (it.plus || 0) * D.ENHANCE.perLevel;
  const lines = [];
  lines.push(`<div class="it-line soft">${slotName(it.slot)}${it.cls ? ' · ' + D.CLASSES[it.cls].name : it.classes ? ' · ' + it.classes.map((c) => D.CLASSES[c].name).join(', ') : ' · Any class'} · <span style="color:${RAR(it.rarity).color}">${RAR(it.rarity).name}</span></div>`);
  lines.push(`<div class="it-line ${it.lvl > G.s.level ? 'down' : ''}">Requires level ${it.lvl}</div>`);
  if (it.cls && it.cls !== G.s.cls) lines.push(`<div class="it-line down">Only ${D.CLASSES[it.cls].name}s can use this</div>`);
  const wi = it.slot === 'weapon' ? wtypeInfo(wtypeOf(it)) : null; // weapon type: name · hands, then its trade-off
  if (wi) lines.push(`<div class="it-line wtype"><b style="color:#ffd9a0">${esc(wi.name)}</b> · ${esc(wi.hands)}</div><div class="it-line soft" style="font-size:12px">${esc(wi.trade)}</div>`);
  const rp = rollPct(it);
  if (rp != null) lines.push(`<div class="it-line rollall">Roll: <b style="color:${rollCol(rp)}">${Math.round(rp)}%</b>${rollBar(rp)}</div>`);
  if (it.dmg) lines.push(`<div class="it-line"><b>${Math.round(it.dmg * m)}</b> weapon damage${rollTxt(it, 'dmg', it.dmg, m)}</div>`);
  if (it.armor) lines.push(`<div class="it-line"><b>${Math.round(it.armor * m)}</b> armor${rollTxt(it, 'armor', it.armor, m)}</div>`);
  if (it.res) lines.push(`<div class="it-line"><b>${Math.round(it.res * m)}</b> resist <span class="soft">(magic)</span>${rollTxt(it, 'res', it.res, m)}</div>`);
  if (it.block) lines.push(`<div class="it-line"><b>${+(+it.block).toFixed(1)}%</b> block chance${rollTxt(it, 'block', it.block, 1, '%')}</div>`);
  for (const k of statKeys(it)) { const v = it.stats?.[k] || 0, gn = it.enhGains ? enhGainSum(it)[k] || 0 : 0; lines.push(`<div class="it-line up">+${statOf(it, k)} ${STAT_ABBR[k] || D.STAT_NAMES[k]}${gn ? ` <span class="soft">(${v} +${gn} enh)</span>` : ''}${v ? rollTxt(it, k, v, it.enhGains ? 1 : m) : ''}</div>`); }
  for (const [k, v] of Object.entries(it.buffs || {})) lines.push(`<div class="it-line" style="color:#9fd0ff">+${v}${D.BUFFS[k][3]} ${D.BUFFS[k][0]}</div>`);
  if (jsetOf(it)) lines.push(jsetBox(jsetOf(it)));
  if (it.set && D.SETS[it.cls]?.[it.setTier]) { const S = D.SETS[it.cls][it.setTier]; lines.push(setBox(S, setInfo(G.s.equip, G.s.cls).counts[S.key] || 0)); }
  return lines.join('');
}
// ---- loot v2 stat rolls: accepts item.roll[k] / item.roll.stats[k] / item.rolls[k] as [lo,hi] | {lo,hi} | {min,max} | {floor,cap} ----
const STAT_ABBR = { str: 'STR', end: 'END', dex: 'DEX', int: 'INT', spr: 'SPR' };
function rollRange(it, k) {
  const R = it.roll || it.rolls; if (!R || typeof R !== 'object') return null;
  const r = R.stats?.[k] ?? R[k]; if (r == null) return null;
  const lo = Array.isArray(r) ? r[0] : r.lo ?? r.min ?? r.floor, hi = Array.isArray(r) ? r[1] : r.hi ?? r.max ?? r.cap;
  return lo != null && hi != null ? [+lo, +hi] : null;
}
function rollPct(it) {
  const p = it.rollPct ?? it.roll?.pct ?? (typeof it.roll === 'number' ? it.roll : null);
  if (p != null) return p <= 1 && p >= 0 && !Number.isInteger(p) ? p * 100 : +p;
  const ks = [...Object.keys(it.stats || {}), 'dmg', 'armor', 'res'].map((k) => [k, rollRange(it, k)]).filter(([, r]) => r && r[1] > r[0]);
  if (!ks.length) return null;
  return ks.reduce((n, [k, [lo, hi]]) => n + Math.max(0, Math.min(1, ((k === 'dmg' || k === 'armor' || k === 'res' ? it[k] : it.stats[k]) - lo) / (hi - lo))), 0) / ks.length * 100;
}
const rollCol = (p) => p >= 90 ? '#ffb02a' : p >= 70 ? '#5ad84a' : p >= 40 ? '#e8e0c8' : '#c8a080';
const rollBar = (p) => `<i class="rbar"><u style="width:${Math.max(4, Math.min(100, p)).toFixed(0)}%;background:${rollCol(p)}"></u></i>`;
function rollTxt(it, k, v, m = 1, unit = '') {
  const r = rollRange(it, k); if (!r) return '';
  const [lo, hi] = r, f = (n) => unit ? +(+n * m).toFixed(1) : Math.round(n * m), p = hi > lo ? Math.max(0, Math.min(100, 100 * (v - lo) / (hi - lo))) : 100;
  return ` <span class="rng">(${f(lo)}–${f(hi)}${unit})</span>${rollBar(p)}`;
}
const nameHtml = (it) => `${it.unique && it.rarity === 'green' ? '<span class="ustar" title="Unique">★</span> ' : ''}${esc(itemName(it))}`;
// ---- hover details (mouse / trackpad only; touch keeps tap-to-open) ----
const HOVER_OK = typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;
let hoverEl = null;
function hideHoverTip() { if (hoverEl) hoverEl.style.display = 'none'; }
function hoverTipFor(it) {
  const col = it.type === 'gear' ? RAR(it.rarity).color : '#e6e1d6';
  const val = itemValue(it);
  return `<div class="it-name ${it.unique ? 'uniq' : ''}" style="color:${it.unique && it.rarity === 'green' ? '#ffd86a' : col};font-size:15px">${nameHtml(it)}${it.qty > 1 ? ' ×' + it.qty : ''}</div>${itemLines(it)}${Number.isFinite(val) ? `<div class="it-line soft">Sells for ${fmt(val)}g${it.qty > 1 ? ' each' : ''}</div>` : ''}${compareLine(it)}`;
}
if (HOVER_OK && typeof document !== 'undefined') {
  document.addEventListener('mouseover', (e) => {
    const b = e.target.closest?.('[data-tip]');
    if (!b || !b.dataset.tip || !G.findItem) return;
    const it = G.findItem(b.dataset.tip); if (!it) return hideHoverTip();
    if (!hoverEl) { hoverEl = document.createElement('div'); hoverEl.id = 'hoverTip'; document.body.appendChild(hoverEl); }
    try { hoverEl.innerHTML = hoverTipFor(it); } catch { return hideHoverTip(); }
    hoverEl.style.display = 'block';
    const r = b.getBoundingClientRect(), w = hoverEl.offsetWidth, h = hoverEl.offsetHeight;
    let x = r.right + 10, y = r.top;
    if (x + w > innerWidth - 8) x = r.left - w - 10;
    if (x < 8) x = Math.max(8, Math.min(innerWidth - w - 8, r.left));
    if (y + h > innerHeight - 8) y = Math.max(8, innerHeight - h - 8);
    hoverEl.style.left = x + 'px'; hoverEl.style.top = y + 'px';
  });
  document.addEventListener('mouseout', (e) => { const b = e.target.closest?.('[data-tip]'); if (b && !b.contains(e.relatedTarget)) hideHoverTip(); });
  document.addEventListener('pointerdown', hideHoverTip, true);
  addEventListener('scroll', hideHoverTip, true);
}
function compareLine(it) {
  if (it.type !== 'gear' || !canEquip(it, G.s)) return '';
  const slot = eqSlotFor(it, G.s.equip, G.s.cls), cur = G.s.equip[slot];
  if (cur === it) return '';
  const eq2 = { ...G.s.equip, [slot]: it }, notes = [];
  if ((cur?.plus || 0) > (it.plus || 0)) notes.push(`Your equipped item's <b>+${cur.plus}</b> stays on it (enhancement does not transfer)`);
  if (slot === 'weapon' && TWO_HAND(it) && G.s.equip.offhand) { eq2.offhand = null; notes.push(`also unequips <b>${esc(itemName(G.s.equip.offhand))}</b> (two-handed)`); }
  if (slot === 'offhand' && TWO_HAND(G.s.equip.weapon)) { eq2.weapon = null; notes.push(`also unequips <b>${esc(itemName(G.s.equip.weapon))}</b> (two-handed)`); }
  if (slot === 'weapon' && cur && wtypeOf(it) !== wtypeOf(cur)) { const wi = wtypeInfo(wtypeOf(it)); if (wi) notes.push(`switches you to a <b>${esc(wi.name)}</b> (${esc(wi.hands.toLowerCase())})`); }
  // owner (12-18): no enhancement transfer, so both items are compared as they are (with their own +level)
  const eqA = { ...G.s.equip }, eqB = { ...eq2 };
  const a = computeStats({ ...G.s, equip: eqA }), b = computeStats({ ...G.s, equip: eqB });
  const keys = [['atk', 'Attack'], ['spell', 'Skill power'], ['def', 'Defense'], ['res', 'Resist'], ['maxHp', 'HP'], ['maxMp', 'MP'], ['crit', 'Crit %']];
  if (a.block != null || b.block != null) keys.push(['block', 'Block %']);
  keys.push(['range', 'Range'], ['pierce', 'Armor pierce %']);
  const diffs = keys.map(([k, l]) => { const d = Math.round(((b[k] || 0) - (a[k] || 0)) * 10) / 10; return d ? `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d} ${l}</span>` : ''; }).filter(Boolean);
  if (a.atkSpd && b.atkSpd && Math.abs(b.atkSpd / a.atkSpd - 1) > 0.005) { const d = Math.round((a.atkSpd / b.atkSpd - 1) * 100); diffs.push(`<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d}% Attack speed</span>`); }
  return `<div class="dlg" style="font-style:normal;font-size:13px">Compared to ${cur ? `<b>${esc(itemName(cur))}</b>` : 'nothing equipped'}: ${diffs.length ? diffs.join(' · ') : 'no change'}${notes.length ? `<br><span class="soft">${notes.join(' · ')}</span>` : ''}</div>`;
}
// ---- side-by-side compare (G.compareInfo): selected | equipped (both rings) | removed shield / two-hander ----
function renderCompare() {
  const o = sub, it = o.it, C = G.compareInfo(it);
  const col = (c) => `<div class="cmpcol"><div class="soft" style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px">${esc(c.label)}</div>${c.item
    ? `<div class="ibox" style="gap:6px"><div class="slot r-${c.item.rarity || 'white'}">${ico(c.item)}${c.item.plus ? `<span class="pl">+${c.item.plus}</span>` : ''}</div><div style="flex:1;min-width:0"><div class="it-name" style="color:${c.item.unique && c.item.rarity === 'green' ? '#ffd86a' : RAR(c.item.rarity).color}">${esc(itemName(c.item))}</div><div class="soft" style="font-size:12px">Lv ${c.item.lvl} · ${esc(RAR(c.item.rarity).name)}</div>${itemLines(c.item)}</div></div>`
    : '<div class="soft" style="font-size:13px">Nothing equipped</div>'}</div>`;
  const dl = C.deltas.map((d) => `<div class="it-line">vs <b>${esc(d.label)}</b>: <b class="${d.delta > 0 ? 'up' : d.delta < 0 ? 'down' : ''}">${d.delta > 0 ? '+' : ''}${d.delta}</b> score${(d.vs?.plus || 0) > (it.plus || 0) ? ` · <span class="soft">its +${d.vs.plus} stays on it</span>` : ''}${d.notes.length ? ` · <span class="soft">${esc(d.notes.join(' · '))}</span>` : ''}</div>`).join('');
  const btn = [];
  if (o.from === 'bag' && C.canEquip) { if (C.rings) C.deltas.forEach((d) => btn.push(`<button class="btn pri" data-act="cmpequip" data-slot="${d.slot}">Replace ${esc(d.label.toLowerCase())}</button>`)); else btn.push(`<button class="btn pri" data-act="cmpequip">Equip</button>`); }
  else if (o.from !== 'bag') btn.push('<span class="soft" style="font-size:12px">Move it to your bag to equip it.</span>');
  btn.push(`<button class="btn" data-act="cmpback">Back</button>`);
  $('pTabs').classList.add('hidden');
  $('pTitle').innerHTML = `${ii(it)} Compare`;
  $('pBody').innerHTML = `<style>.cmpgrid{display:flex;gap:10px;overflow-x:auto;padding-bottom:6px;scroll-snap-type:x mandatory}.cmpcol{flex:1 0 210px;max-width:320px;scroll-snap-align:start;background:rgba(0,0,0,.18);border-radius:10px;padding:8px}
    @media (max-width:520px){.cmpgrid{flex-direction:column;overflow-x:visible}.cmpcol{max-width:none;flex-basis:auto}}</style>
    <div class="cmpgrid">${C.cols.map(col).join('')}</div><div class="dlg" style="font-style:normal;font-size:13px;margin-top:8px">${dl}</div><div class="row" style="margin-top:10px;flex-wrap:wrap">${btn.join('')}</div>`;
  $('pBody').querySelectorAll('[data-act]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); act(b.dataset.act, b.dataset); }; });
}
const hasPrimary = (it) => Object.keys(it?.stats || {}).some((k) => D.STATS.includes(k)); // re-roll needs primary stats (white items have none)
const questItemNeeded = (key) => Object.keys(G.s.quests.active).some((q) => D.QUESTS[q]?.obj.some((o) => o.t === 'collect' && o.i === key));
function renderItemView() {
  const o = sub, it = o.it, s = G.s;
  if (o.compare && G.compareInfo) return renderCompare();
  if (o.reroll && G.rerollItem) { $('pTabs').classList.add('hidden'); $('pTitle').innerHTML = `${ii(it)} Re-roll`; $('pBody').innerHTML = rerollBox(it); $('pBody').querySelectorAll('[data-act]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); act(b.dataset.act, b.dataset); }; }); return; }
  const col = it.type === 'gear' ? RAR(it.rarity).color : '#e6e1d6';
  const btn = [];
  if (o.from === 'bag') {
    if (it.type === 'gear') btn.push(`<button class="btn pri" data-act="equip" ${canEquip(it, s) ? '' : 'disabled'}>Equip</button>`);
    if (it.type === 'gear' && G.compareInfo) btn.push(`<button class="btn" data-act="compare">Compare</button>`);
    if (it.type === 'gear' && G.rerollItem && !it.locked && hasPrimary(it)) btn.push(`<button class="btn" data-act="rerollopen">Re-roll stats · ${G.rerollCost(it)} ${ii({ type: 'cons', key: 'reroll' })}</button>`);
    if (it.type === 'cons' && !D.CONSUMABLES[it.key].mat) btn.push(`<button class="btn pri" data-act="use">Use</button>`);
    if (o.npc && G.npcSells && !it.locked && it.type !== 'quest') btn.push(`<button class="btn" data-act="sell">Sell · ${fmt(itemValue(it) * (it.qty || 1))}g</button>`);
    if (o.storage) btn.push(`<button class="btn" data-act="store">Move to storage</button>`);
    if (it.type === 'gear') btn.push(`<button class="btn" data-act="lock">${it.locked ? '🔓 Unlock' : '🔒 Lock'}</button>`);
    if (it.type === 'gear' && !it.locked && G.salvageInfo) { const si = G.salvageInfo(it.uid); btn.push(`<button class="btn" data-act="salvage" ${si.ok ? '' : `disabled title="${esc(si.reason || '')}"`}>Salvage · +${si.shards || 0} ${ii({ type: 'cons', key: 'shard' })}</button>`); }
    if ((it.type !== 'quest' || !questItemNeeded(it.key)) && !it.locked) btn.push(`<button class="btn bad" data-act="destroy">Destroy</button>`); // leftover quest items (abandoned quest) can be thrown away
  } else if (o.from === 'pouch') {
    it.qty = +(s.pouch?.[it.key]) || 0;
    const c = D.CONSUMABLES[it.key], v = itemValue(it);
    if (!c.mat) btn.push(`<button class="btn pri" data-act="puse" ${it.qty > 0 ? '' : 'disabled'}>Use</button>`);
    if (o.npc && G.npcSells && c.sell !== 0 && it.qty > 0) { btn.push(`<button class="btn" data-act="psell" data-n="1">Sell 1 · ${fmt(v)}g</button>`); if (it.qty > 1) btn.push(`<button class="btn" data-act="psell" data-n="all">Sell all ${it.qty} · ${fmt(v * it.qty)}g</button>`); }
  } else if (o.from === 'equip') {
    btn.push(`<button class="btn" data-act="unequip">Unequip</button>`);
    if (it.type === 'gear' && G.rerollItem && !it.locked && hasPrimary(it)) btn.push(`<button class="btn" data-act="rerollopen">Re-roll stats · ${G.rerollCost(it)} ${ii({ type: 'cons', key: 'reroll' })}</button>`);
  } else if (o.from === 'raidshop') {
    btn.push(`<button class="btn pri" data-act="raidbuy" data-id="${esc(o.id)}" ${o.ok ? '' : 'disabled'}>Buy · ${o.price} Raid Ember${o.price > 1 ? 's' : ''}</button>`);
    if (!o.ok && o.reason) btn.push(`<span class="down" style="font-size:12px">${esc(o.reason)}</span>`);
  } else if (o.from === 'honor2') {
    btn.push(`<button class="btn pri" data-act="buyhonor" data-id="${esc(o.id)}" ${o.ok ? '' : 'disabled'}>Buy · ${fmt(o.price)} Honor</button>`);
    if (!o.ok && o.reason) btn.push(`<span class="down" style="font-size:12px">${esc(o.reason)}</span>`);
  } else if (o.from === 'shop' || o.from === 'honor') {
    const cost = o.price, cur = o.from === 'honor' ? s.honor : s.gold;
    btn.push(`<button class="btn pri" data-act="buy" ${cur >= cost ? '' : 'disabled'}>Buy · ${fmt(cost)} ${o.from === 'honor' ? 'Honor' : 'gold'}</button>`);
  } else if (o.from === 'storage') { btn.push(`<button class="btn pri" data-act="unstore">Move to bag</button>`); if (it.type === 'gear' && G.compareInfo) btn.push(`<button class="btn" data-act="compare">Compare</button>`); }
  btn.push(`<button class="btn" data-act="back">Back</button>`);
  $('pTabs').classList.add('hidden');
  $('pTitle').innerHTML = `${ii(it)} Item`;
  $('pBody').innerHTML = `<div class="ibox"><div class="slot r-${it.rarity || 'white'}">${ico(it)}${it.plus ? `<span class="pl">+${it.plus}</span>` : ''}</div><div style="flex:1;min-width:0"><div class="it-name ${it.unique ? 'uniq' : ''}" style="color:${it.unique && it.rarity === 'green' ? '#ffd86a' : col}">${nameHtml(it)}${it.qty > 1 ? ' ×' + it.qty : ''}</div>${itemLines(it)}${Number.isFinite(itemValue(it)) ? `<div class="it-line soft">Sells for ${fmt(itemValue(it))}g${it.qty > 1 ? ' each' : ''}</div>` : ''}</div></div>${compareLine(it)}<div class="row actrow">${btn.join('')}</div>`;
  $('pBody').querySelectorAll('[data-act]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); act(b.dataset.act, b.dataset); }; });
}

// ================= NPC =================
let npcStock = {};
export function openNpc(id) { openPanel('npc', id); }
function pNpc() {
  const id = panelArg, N = D.NPCS[id], s = G.s;
  const tabs = [];
  const sv = N.services;
  const qsv = sv.includes('quests') || npcHasQuestStuff(id); // owner (12-19): any NPC who gives or takes a quest shows the Quests tab (Brom, Ilsa had none)
  if (qsv) tabs.push(['quests', `${gi('quests')} Quests`]);
  if (sv.includes('heal')) tabs.push(['heal', `${gi('heal')} Heal`]);
  if (sv.includes('potions')) tabs.push(['potions', `${ii({ type: 'cons', key: 'hp2' })} Potions`]);
  if (sv.includes('gear')) tabs.push(['gear', `${ii({ type: 'gear', slot: 'weapon', cls: s.cls, lvl: 8, rarity: 'white' })} Buy gear`]);
  if (sv.includes('jewels')) tabs.push(['jewels', `${ii({ type: 'gear', slot: 'ring', lvl: 15, rarity: 'white' })} Jewelry`]);
  if (sv.includes('sell') || sv.includes('potions')) tabs.push(['sell', `${gi('coin')} Sell`]);
  if (sv.includes('enhance')) tabs.push(['enhance', `${gi('anvil')} Enhance`]);
  if (sv.includes('enhance') && G.rerollItem) tabs.push(['reroll', `${ii({ type: 'cons', key: 'reroll' })} Re-roll`]);
  if (sv.includes('storage')) tabs.push(['storage', `${gi('storage')} Storage`]);
  if (sv.includes('travel')) tabs.push(['travel', `${gi('travel')} Travel`]);
  if (sv.includes('xplock') || (G.toggleXpLock && id === (D.XPLOCK_NPC || 'chronicler'))) tabs.push(['xplock', `🔒 Experience`]);
  if (sv.includes('honor')) tabs.push(['honor', `${gi('honor')} Honor shop`]);
  if (!panelTab || !tabs.some((t) => t[0] === panelTab)) panelTab = (qsv && npcHasQuestStuff(id)) ? 'quests' : tabs[0][0];
  G.npcSells = true;
  const por = npcPortrait(id);
  const head = `<div class="npcdlg"><div class="npor"><div class="nring">${por ? `<img src="${por}" alt="">` : glyph('quests')}</div><div class="nplate">${esc(N.name)}<small>${esc(N.title)}</small></div></div><div class="nsay"><p>${esc(N.greet)}</p></div></div><div class="row" style="margin-bottom:8px"><span class="pill gold">${gi('coin')} ${fmt(s.gold)}</span>${panelTab === 'honor' ? `<span class="pill" style="color:#ff9a8a">${gi('honor')} ${fmt(s.honor)} Honor</span>` : ''}${panelTab === 'enhance' ? `<span class="pill">${ii({ type: 'cons', key: 'shard' })} ${G.count('cons', 'shard')} Forge Shards</span>` : ''}</div>`;
  const body = ({ quests: tQuests, heal: tHeal, potions: tPotions, gear: tGear, jewels: tJewels, sell: tSell, enhance: tEnhance, reroll: tReroll, storage: tStorage, travel: tTravel, honor: tHonorWrap, xplock: tXpLock })[panelTab](id);
  setPanel(`${esc(N.name)} <span class="soft" style="font-size:13px;font-family:inherit">${esc(N.title)}</span>`, head + body, tabs.length > 1 ? tabs : null);
}
// Same look game.js uses for town NPCs (spawnNpc), framed as a head-and-shoulders bust.
function npcLook(id) {
  const L = D.NPCS[id].look, dk = (c) => { const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255; return ((r * 0.55) << 16) | ((g * 0.55) << 8) | (b * 0.55); };
  return { role: L.role, top: L.robe, pants: 0x3a2a1a, hair: L.hair, beard: L.beard, hat: L.hat, hood: L.hood, apron: L.apron, robe: !L.armor && !L.short, trim: L.trim, shoulders: L.armor, armor: L.armor ? 'heavy' : null, cape: L.armor ? dk(L.robe) : null, outline: true, seed: id.length, hairStyle: id.length % 2 ? 'long' : 'spiky' };
}
export function npcPortrait(id) { return D.NPCS[id] ? snapshot(npcLook(id), 'bust', 96, 108) : ''; }
function rewardChips(q) {
  const r = q.reward, out = [];
  if (r.xp) out.push(`<span class="rc">${gi('xp')}<b>${fmt(r.xp)}</b> XP</span>`);
  if (r.gold) out.push(`<span class="rc">${gi('coin')}<b>${fmt(r.gold)}</b></span>`);
  if (r.honor) out.push(`<span class="rc">${gi('honor')}<b>${r.honor}</b> Honor</span>`);
  if (r.item) { const it = { type: 'gear', slot: r.item.slot, cls: ['necklace', 'earring', 'ring'].includes(r.item.slot) ? null : G.s.cls, lvl: q.lvl, rarity: r.item.rarity }; out.push(`<span class="rc ri"><span class="slot r-${r.item.rarity}">${ico(it)}</span><span style="color:${RAR(r.item.rarity).color}">${RAR(r.item.rarity).name} ${slotName(r.item.slot)}</span></span>`); }
  if (r.pots) Object.entries(r.pots).forEach(([k, n]) => out.push(`<span class="rc ri"><span class="slot">${ico({ type: 'cons', key: k })}</span><b>×${n}</b></span>`));
  return `<div class="qrew"><span class="rl">Rewards</span>${out.join('')}</div>`;
}
const objPreview = (o) => { const M = (k) => k === '*' ? 'monsters' : (D.MONSTERS[k]?.name || k); return o.t === 'escort' ? { t: `Escort ${o.who || 'the traveller'} to ${o.label || 'safety'}`, simple: true } : o.t === 'defend' ? { t: `Defend ${o.label || 'the ward'} (${o.waves.length} waves)`, simple: true } : o.t === 'survive' ? { t: `Survive ${o.waves.length} waves at ${o.label || 'the ring'}`, simple: true } : o.t === 'goto' ? { t: `Explore ${o.label || D.ZONES[o.zone]?.name || 'the area'}`, simple: true } : o.t === 'kill' ? { t: `Defeat ${o.n} ${M(o.m)}`, simple: true } : o.t === 'collect' ? { t: `Collect ${o.n} ${D.QUEST_ITEMS[o.i]?.name || o.i}`, simple: true } : o.t === 'talk' ? { t: `Speak with ${D.NPCS[o.npc]?.name || o.npc}`, simple: true } : o.t === 'boss' ? { t: `Defeat ${M(o.m)}`, simple: true } : o.t === 'rival' ? { t: `Defeat ${o.n} rivals`, simple: true } : { t: '', simple: true }; };
const objList = (id) => `<div class="qobjs">${D.QUESTS[id].obj.map((o, i) => { const t = G.s.quests.active[id] ? G.objText(id, i) : objPreview(o); return `<div class="qobj ${t.done ? 'up' : ''}">${o.t === 'collect' ? ii({ type: 'quest', key: o.i }) : t.done ? '✔' : '◇'} ${esc(t.t)}${t.simple ? '' : ` <b>${t.p}/${t.n}</b>`}</div>`; }).join('')}</div>`;
function npcHasQuestStuff(id) { return !!G.npcQuestState(id) || Object.keys(G.s.quests.active).some((q) => D.QUESTS[q].giver === id); }
function tQuests(id) {
  const s = G.s;
  const ready = Object.keys(s.quests.active).filter((q) => G.questTurnInNpc(q) === id && G.questReady(q));
  const avail = Object.keys(D.QUESTS).filter((q) => D.QUESTS[q].giver === id && forMe(q) && G.questAvailable(q)).sort((a, b) => (D.QUESTS[b].main ? 1 : 0) - (D.QUESTS[a].main ? 1 : 0)); // main story first
  const prog = Object.keys(s.quests.active).filter((q) => D.QUESTS[q].giver === id && !ready.includes(q));
 const later = Object.keys(D.QUESTS).filter((q) => D.QUESTS[q].giver === id && forMe(q) && D.QUESTS[q].lvl > s.level && !s.quests.active[q] && !s.quests.done[q] && !G.questAvailable(q) && (!D.QUESTS[q].pre || s.quests.done[D.QUESTS[q].pre])); // only level-locked ones ("Come back at level N")
  let h = '';
  ready.forEach((q) => { const Q = D.QUESTS[q]; h += `<div class="qcard done"><div class="seal">✔</div><div class="qhead"><span class="qmark ok">?</span><b>${esc(Q.name)}</b><span class="qlv">Complete</span></div><p class="qtext">“${esc(Q.done)}”</p>${rewardChips(Q)}<div class="qact"><button class="btn pri" data-act="turnin" data-id="${q}">Complete quest</button></div></div>`; });
  avail.forEach((q) => { const Q = D.QUESTS[q]; h += `<div class="qcard ${Q.main ? 'main' : ''}"><div class="qhead"><span class="qmark">${Q.repeat ? '↻' : '!'}</span><b>${esc(Q.name)}</b><span class="qlv">Lv ${Q.lvl}${Q.main ? ' · Main story' : Q.repeat ? ' · Repeatable' : ''}</span></div><p class="qtext">${esc(Q.text)}</p>${objList(q)}${rewardChips(Q)}<div class="qact"><button class="btn pri" data-act="accept" data-id="${q}">Accept quest</button></div></div>`; });
  prog.forEach((q) => { const Q = D.QUESTS[q]; h += `<div class="qcard prog"><div class="qhead"><span class="qmark wait">…</span><b>${esc(Q.name)}</b><span class="qlv">In progress</span></div>${objList(q)}</div>`; });
  later.slice(0, 2).forEach((q) => { const Q = D.QUESTS[q]; h += `<div class="li" style="opacity:.45"><div class="ic">🔒</div><div class="tx"><b>${esc(Q.name)}</b><small>Come back at level ${Q.lvl}.</small></div></div>`; });
  return `<div class="list">${h || '<p class="soft">Nothing for you right now.</p>'}</div>`;
}
function tHeal() {
  const p = G.p;
  return `<div class="list"><div class="li"><div class="ic round">${glyph('heal')}</div><div class="tx"><b>Restore health and mana</b><small>${fmt(p.hp)}/${fmt(p.maxHp)} HP · ${fmt(p.mp)}/${fmt(p.maxMp)} MP · Free for ${esc(D.ZONES[G.s.zone]?.safe ? D.ZONES[G.s.zone].name : 'Thornwick')}'s defenders.</small></div><button class="btn pri sm" data-act="heal">Heal</button></div></div>`;
}
function tPotions() {
  const s = G.s;
  const keys = Object.keys(D.CONSUMABLES).filter((k) => D.CONSUMABLES[k].price && D.CONSUMABLES[k].lvl <= s.level + 2);
  return `<div class="list">${keys.map((k) => { const c = D.CONSUMABLES[k]; return `<div class="li"><div class="ic slot">${ico({ type: 'cons', key: k })}</div><div class="tx"><b style="color:${c.color || 'inherit'}">${esc(c.name)}</b><small>${c.hp ? `+${c.hp} HP` : c.mp ? `+${c.mp} MP` : esc(c.desc)} · ${c.price}g each${c.lvl > s.level ? ` · <span class="down">Lv ${c.lvl}</span>` : ''} · you have ${G.count('cons', k)}</small></div>
    <div class="row" style="flex-wrap:nowrap">${[1, 5, 20].map((n) => `<button class="btn sm" data-act="buypot" data-k="${k}" data-n="${n}" ${s.gold >= c.price * n && !(D.isPotion(k) && (+(s.pouch?.[k]) || 0) + n > D.POTION_CAP) ? '' : 'disabled'}>×${n}</button>`).join('')}</div></div>`; }).join('')}</div>`;
}
function stockFor(kind) {
  const s = G.s, key = kind + s.level + s.cls;
  if (!npcStock[key]) {
    const t = D.tierOf(s.level), lvl = Math.max(1, Math.min(s.level, D.TIERS[t] + 3));
    const list = [];
    if (kind === 'gear') {
      for (const wtype of classWtypes(s.cls)) list.push(genItem({ slot: 'weapon', rarity: 'white', lvl, cls: s.cls, wtype })); // every weapon type of the class
      ['helmet', 'top', 'pants', 'boots'].forEach((slot) => list.push(genItem({ slot, rarity: 'white', lvl, cls: s.cls })));
      for (let i = 0; i < 3; i++) list.push(genItem({ slot: pick(['weapon', 'helmet', 'top', 'pants', 'boots']), rarity: 'green', lvl, cls: s.cls }));
    } else {
      ['necklace', 'earring', 'ring'].forEach((slot) => list.push(genItem({ slot, rarity: 'white', lvl })));
      for (let i = 0; i < 3; i++) list.push(genItem({ slot: pick(['necklace', 'earring', 'ring']), rarity: 'green', lvl }));
    }
    npcStock[key] = list;
  }
  return npcStock[key];
}
const shopList = (list, from) => `<div class="list">${list.map((it, i) => `<div class="li"><div class="ic slot r-${it.rarity}">${ico(it)}${upMark(it)}</div><div class="tx"><b style="color:${RAR(it.rarity).color}">${esc(itemName(it))}</b><small>Lv ${it.lvl} · ${it.dmg ? (it.slot === 'weapon' && wtypeInfo(wtypeOf(it)) ? esc(wtypeInfo(wtypeOf(it)).name) + ' · ' : '') + it.dmg + ' dmg' : it.armor ? it.armor + ' armor' : Object.entries(it.buffs).map(([k, v]) => `+${v}${D.BUFFS[k][3]} ${D.BUFFS[k][0]}`).join(', ') || Object.entries(it.stats).map(([k, v]) => `+${v} ${k.toUpperCase()}`).join(' ')}</small></div><button class="btn sm" data-act="shopview" data-i="${i}" data-from="${from}">${fmt(from === 'honor' ? it.cost : itemValue(it) * 4)}${from === 'honor' ? ' ' + gi('honor') : ' ' + gi('coin')}</button></div>`).join('')}</div>`;
function tGear() { return `<p class="soft" style="font-size:12px;margin-top:0">Fresh stock for your level. Better gear drops in the wild and in dungeons.</p>` + shopList(stockFor('gear'), 'gear'); }
function tJewels() { return `<p class="soft" style="font-size:12px;margin-top:0">Necklaces, earrings and rings for any class.</p>` + shopList(stockFor('jewels'), 'jewels'); }
let honorB = 0;
function tHonor() {
  if (G.honorShop) {
    const all = G.honorShop() || [], B = [...new Set(all.map((x) => x.bracket))].sort((a, b) => a - b);
    if (!honorB || !B.includes(honorB)) honorB = G.bracketOf?.(G.s.level) || B[0] || 1;
    const br = (G.brackets?.() || []).find((b) => b.id === honorB);
    const list = all.filter((x) => x.bracket === honorB); G._honorShop = list;
    const sets = [...new Set(list.map((x) => x.setName))];
    return `<div class="lbtabs" style="margin-bottom:6px">${B.map((b) => { const r = (G.brackets?.() || []).find((x) => x.id === b); return `<button class="brt ${b === honorB ? 'on' : ''}" style="--bc:#e0b25a" data-act="honorb" data-b="${b}">${r ? `Lv ${r.min}–${r.max}` : 'Bracket ' + b}</button>`; }).join('')}</div>
      <p class="soft" style="font-size:12px;margin:0 0 6px">Your rank in this bracket: ${br ? `<span class="rbadge" style="--rc:${RANK_COL[br.title] || '#e0b25a'}">${gi('honor')}${esc(br.title)}</span> · ${fmt(br.honor)} honor earned` : rankBadge(G.s)}. Higher pieces need a higher rank.</p>
      ${sets.map((sn) => `<div class="sect">${esc(sn)}</div><div class="list">${list.filter((x) => x.setName === sn).map((x) => { const it = x.item; return `<div class="li" style="${x.ok ? '' : 'opacity:.6'}"><div class="ic slot r-${it?.rarity || 'blue'}">${it ? ico(it) : ''}${it ? upMark(it) : ''}</div><div class="tx"><b style="color:${RAR(it?.rarity || 'blue').color}">${esc(x.name)}</b><small>Lv ${x.lvl} · ${esc(D.SLOT_NAMES[x.slot] || x.slot)} · needs <span style="color:${RANK_COL[x.rank] || '#e0b25a'}">${esc(x.rank)}</span></small>${!x.ok && x.reason ? `<small class="down">${esc(x.reason)}</small>` : ''}</div><button class="btn sm ${x.ok ? 'pri' : ''}" data-act="honorview" data-id="${esc(x.id)}">${fmt(x.cost)} ${gi('honor')}</button></div>`; }).join('')}</div>`).join('')}`;
  }
  const list = (D.HONOR_SHOP || []).map((J) => Object.assign(jewelFrom(J), { cost: J.cost }));
  G._honorList = list;
  return `<p class="soft" style="font-size:12px;margin-top:0">Earn Honor by defeating rivals on the Warfront.</p>` + shopList(list, 'honor');
}
function tXpLock() {
  const s = G.s, on = !!(s.xpLocked ?? G.xpLocked?.()), fee = G.xpLockCost?.() ?? D.XPLOCK_FEE ?? 0;
  if (!G.toggleXpLock) return '<p class="soft">The Chronicler is still sorting his scrolls. Come back later.</p>';
  return `<div class="list"><div class="li"><div class="ic round" style="font-size:24px">${on ? '🔒' : '🔓'}</div><div class="tx"><b>${on ? 'Your experience is locked' : 'Lock your experience'}</b><small>${on ? 'You gain no XP from monsters or quests. Unlock any time to start levelling again.' : 'Stay at your level to master a Warfront bracket or help friends. Quests still give gold and items.'}</small>${fee ? `<small>Fee: <b class="gold">${fmt(fee)}g</b></small>` : ''}</div><button class="btn ${on ? '' : 'pri'} sm" data-act="xplock" ${!on && fee > s.gold ? 'disabled' : ''}>${on ? 'Unlock' : 'Lock XP'}</button></div></div>`;
}
function tHonorWrap() { return `<div class="row" style="margin-bottom:8px">${rankBadge(G.s)}<button class="btn sm" data-act="lbopen" style="margin-left:auto">🏆 Leaderboards</button></div>` + tHonor();
}
function tSell() {
  const s = G.s;
  const junk = s.bag.filter((it) => it && it.type === 'gear' && it.rarity === 'white');
  return `<div class="row" style="margin-bottom:8px"><button class="btn pri sm" data-act="bulkopen">${gi('coin')} Bulk sell…</button></div>
    ${bulkSheet('sell')}
    <p class="soft" style="font-size:12px;margin:4px 0 8px">Tap an item in your bag to sell it. Locked items (🔒) are never bulk-sold.</p>
    ${pouchStrip('data-npc="1"')}
    <div class="sect">Bag</div>
    ${bagGrid('bagview', 'data-npc="1"')}`;
}
function tEnhance() {
  const s = G.s, sel = G._enhSel;
  // owner request: only equipped gear is offered for enhancing (in slot order)
  const order = Object.keys(D.SLOT_NAMES || {}), rank = (k) => (order.indexOf(k) + 1 || 99);
  const items = Object.entries(s.equip).filter(([, it]) => it && it.type === 'gear').sort((a, b) => rank(a[0]) - rank(b[0])).map(([slot, it]) => ({ it, slot }));
  let panel = '';
  const it = items.find((x) => x.it.uid === sel)?.it;
  if (it) {
    const E = D.ENHANCE;
    if (it.plus >= E.max) panel = `<div class="dlg" style="font-style:normal"><b>${esc(itemName(it))}</b> is fully enhanced. Even I can't improve perfection.</div>`;
    else {
      const ch = E.chance[it.plus], sh = E.shards(it), have = G.count('cons', 'shard');
      const risk = it.plus + 1 >= E.dropOnFailFrom, pg = risk && G.enhanceProtectGold ? G.enhanceProtectGold(it) : 0, prot = risk && !!G._enhProtect;
      const gold = E.gold(it) + (prot ? pg : 0);
      panel = `<div class="dlg" style="font-style:normal"><div class="it-name" style="color:${RAR(it.rarity).color}">${esc(itemName(it))} → +${it.plus + 1}</div>
        <div class="it-line">Success chance: <b class="${ch >= 0.7 ? 'up' : ch >= 0.4 ? '' : 'down'}">${Math.round(ch * 100)}%</b></div>
        <div class="it-line">Cost: <b class="gold">${gi('coin')} ${fmt(gold)}g</b> + <b>${sh} ${ii({ type: 'cons', key: 'shard' })} Forge Shard${sh > 1 ? 's' : ''}</b> (you have ${have})</div>
        <div class="it-line">Each + adds 7% to the item's damage, armor, block and Resist${(() => { const g = D.ENHANCE.statGain?.[enhTier(it)]; return g && Object.keys(it.stats || {}).length ? `, and ${g[0] === g[1] ? g[0] : g[0] + '–' + g[1]} to every stat on this item` : ''; })()}.</div>
        ${risk ? (prot ? `<div class="it-line up">🛡️ Protected: a failure won't drop the item's level.</div>` : `<div class="it-line down">⚠️ Failing at +${E.dropOnFailFrom} or higher drops the item back one level.</div>`) + `<div class="row" style="margin-top:4px"><button class="btn sm ${prot ? 'pri' : ''}" data-act="enhprot">🛡️ Protect level: ${prot ? 'On' : 'Off'} <small>(+${fmt(pg)}g)</small></button></div>` : `<div class="it-line soft">Failing below +${E.dropOnFailFrom} only costs the materials.</div>`}
        <div class="row" style="margin-top:8px"><button class="btn pri" data-act="enhance" ${s.gold >= gold && have >= sh ? '' : 'disabled'}>${gi('anvil')} Strike the anvil</button></div></div>`;
    }
  }
  if (!items.length) return `<p class="soft" style="font-size:13px;margin:6px 0">Equip some gear first: only what you're wearing can be enhanced here.</p>`;
  return panel + `<p class="soft" style="font-size:12px;margin:4px 0 8px">Choose a piece you're wearing. Forge Shards drop from monsters (more often in dungeons) or come from salvaging gear.</p>
    <div class="grid">${items.map(({ it, slot }) => `<div style="position:relative" title="${esc(D.SLOT_NAMES?.[slot] || slot)}">${slotTile(it, 'enhsel', `data-u="${it.uid}"`)}${it.uid === sel ? '<div style="position:absolute;inset:-3px;border:2px solid #ffd84a;border-radius:11px;pointer-events:none;box-shadow:0 0 10px #ffd84a"></div>' : ''}</div>`).join('')}</div>`;
}
// ---- re-roll (Re-roll Stones): confirm box + blacksmith tab (equipped + bag gear) ----
function rerollBox(it) {
  const r = G.rerollInfo(it.uid), sh = ii({ type: 'cons', key: 'reroll' });
  const cur = Object.entries(r.stats || {}).map(([k, v]) => `+${v} ${(STAT_ABBR[k] || k).toString().toUpperCase()}`).join(' · ') || '—';
  return `<div class="dlg" style="font-style:normal"><div class="it-name" style="color:${it.unique && it.rarity === 'green' ? '#ffd86a' : RAR(it.rarity).color}">${esc(itemName(it))}</div>
    <div class="it-line">Current stats: <b>${cur}</b></div>
    <div class="it-line">Cost: <b>${r.cost || G.rerollCost(it)} ${sh} Re-roll Stone${(r.cost || 1) > 1 ? 's' : ''}</b> (you have ${r.have})</div>
    ${r.max ? `<div class="it-line">Re-rolls left on this item: <b class="${r.left > 0 ? '' : 'down'}">${r.left} / ${r.max}</b></div>` : ''}
    <div class="it-line soft">A new random set of primary stats (same number) with fresh rolls. Damage, armor, Resist, block, buffs, set and +level stay. <b class="down">The new stats replace these; this can't be undone.</b></div>
    ${r.ok ? '' : `<div class="it-line down">${esc(r.reason || '')}</div>`}
    <div class="row" style="margin-top:8px"><button class="btn pri" data-act="rerollgo" data-u="${it.uid}" ${r.ok ? '' : 'disabled'}>${sh} Re-roll stats</button>${sub ? '<button class="btn" data-act="rerollback">Back</button>' : ''}</div></div>`;
}
function tReroll() {
  const s = G.s, sel = G._rrSel, order = Object.keys(D.SLOT_NAMES || {}), rank = (k) => (order.indexOf(k) + 1 || 99);
  const eq = Object.entries(s.equip).filter(([, it]) => it && it.type === 'gear').sort((a, b) => rank(a[0]) - rank(b[0])).map(([, it]) => it);
  const bag = s.bag.filter((it) => it && it.type === 'gear'), all = [...eq, ...bag], it = all.find((x) => x.uid === sel);
  const tile = (x) => `<div style="position:relative">${slotTile(x, 'rrsel', `data-u="${x.uid}"`)}${x.uid === sel ? '<div style="position:absolute;inset:-3px;border:2px solid #7fc8ff;border-radius:10px;pointer-events:none"></div>' : ''}</div>`;
  return (it ? rerollBox(it) : '') + `<p class="soft" style="font-size:12px;margin:4px 0 8px">Re-roll Stones (${G.count('cons', 'reroll')}) drop from elites, dungeon bosses and Vyrnax. Choose a piece of gear.</p>
    <div class="sect">Equipped</div><div class="grid">${eq.map(tile).join('')}</div><div class="sect">Bag</div><div class="grid">${bag.map(tile).join('') || '<span class="soft">No gear in your bag.</span>'}</div>`;
}
function tStorage() {
  const s = G.s;
  return `<p class="soft" style="font-size:12px;margin-top:0">Your vault is shared by nothing and no one. Tap an item to move it.</p>
    <div class="sect">Storage (${s.storage.filter(Boolean).length}/${s.storage.length})</div><div class="grid">${s.storage.map((it, i) => slotTile(it, 'store2bag', `data-i="${i}"`)).join('')}</div>
    <div class="sect">Bag (${s.bag.filter(Boolean).length}/${s.bag.length})</div>${bagGrid('bag2store')}`;
}
function tTravel() {
  const s = G.s;
  const list = s.discovered.filter((k) => D.ZONES[k].kind !== 'dungeon' && k !== s.zone);
  return `<div class="list">${list.map((k) => { const z = D.ZONES[k], cost = Math.max(5, s.level * 4); return `<div class="li"><div class="ic round">${glyph('travel')}</div><div class="tx"><b>${esc(z.name)}</b><small>Level ${z.lvl}</small></div><button class="btn sm" data-act="travel" data-z="${k}" ${s.gold >= cost ? '' : 'disabled'}>${cost}g</button></div>`; }).join('') || '<p class="soft">Discover more places first and I can send you back to them.</p>'}</div>`;
}

// ================= ACTIONS =================
function act(a, d) {
  const s = G.s;
  const bagIt = () => s.bag[+d.i];
  switch (a) {
    case 'back': sub = null; renderPanel(); return;
    case 'noop': return;
    case 'mailpick': mailState.uid = d.u || null; mailState.qty = 0; mailState.confirm = false; renderPanel(); return;
    case 'mailrefresh': mailState.inbox = null; mailState.err = ''; renderPanel(); return;
    case 'mailret': mailDo(async () => { await Net.mail.ret(s, +d.id); mailState.inbox = null; mailState.sent = null; G.toast('Returned to sender.'); }); return;
    case 'mailtake': mailDo(async () => { const r = await Net.mail.take(s, +d.id); G.sweepPouch?.(s); mailState.inbox = null; G.toast(r.item ? `Took ${itemName(r.item)}${r.item.qty > 1 ? ' ×' + r.item.qty : ''}` : 'Gold collected.'); G.recalc?.(); }); return;
    case 'mailsend': {
      if (!mailState.confirm) { mailState.confirm = true; renderPanel(); return; }
      mailState.confirm = false;
      let it = mailPicked(s);
      if (it && it.uid.startsWith('pouch:')) { // pouch stacks are mailed from a bag slot: move the amount into the bag first
        const n = it.qty > 1 ? clamp(+mailState.qty || it.qty, 1, it.qty) : 1, slot = s.bag.findIndex((x) => !x);
        if (slot < 0) { G.toast('Free one bag slot to mail from your pouch.'); return; }
        const st = mkCons(it.key, n); G.removeItems('cons', it.key, n); s.bag[slot] = st; it = st;
        mailState.qty = 0;
      }
      const back = () => { G.sweepPouch?.(s); renderPanel(); };
      mailDo(async () => { try { await mailSendNow(it); } finally { back(); } }); return;
    }
    case 'compare': sub.compare = true; renderItemView(); return;
    case 'rerollopen': sub.reroll = true; renderItemView(); return;
    case 'rerollback': if (sub) { sub.reroll = false; renderItemView(); } else renderPanel(); return;
    case 'rrsel': G._rrSel = d.u; renderPanel(); return;
    case 'rerollgo': { const r = G.rerollItem(d.u); if (!r?.ok) { G.toast(r?.reason || 'Cannot re-roll'); return; } if (sub) { sub.reroll = false; renderItemView(); } else renderPanel(); return; }
    case 'cmpback': sub.compare = false; renderItemView(); return;
    case 'cmpequip': { const i = s.bag.indexOf(sub.it); if (i < 0) return; const r = G.equipItem(i, d.slot ? { slot: d.slot } : {}); if (r && r.ok === false) { G.toast(r.reason || 'Cannot equip that.'); return; } G.toast(`Equipped ${itemName(sub.it)}`); sub = null; renderPanel(); return; }
    case 'bagview': { const it = bagIt(); if (!it) return; showItem({ it, from: 'bag', i: +d.i, npc: !!d.npc }); return; }
    case 'eqview': { const it = s.equip[d.slot]; if (!it) return; showItem({ it, from: 'equip', slot: d.slot }); return; }
    case 'shopview': { const list = d.from === 'honor' ? G._honorList : stockFor(d.from); const it = list[+d.i]; showItem({ it, from: d.from === 'honor' ? 'honor' : 'shop', i: +d.i, list: d.from, price: d.from === 'honor' ? it.cost : itemValue(it) * 4 }); return; }
    case 'equip': {
      const it = sub.it;
      if (G.equipItem && sub.i != null) { const r = G.equipItem(sub.i); if (r && r.ok === false) { G.toast(r.reason || 'Cannot equip that.'); return; } sub = null; G.toast(`Equipped ${itemName(it)}`); renderPanel(); return; }
      if (!canEquip(it, s)) return;
      const slot = eqSlotFor(it, s.equip, s.cls), old = s.equip[slot];
      s.equip[slot] = it; s.bag[sub.i] = old || null;
      G.rebuildPlayer(); sub = null; G.toast(`Equipped ${itemName(it)}`); renderPanel(); return;
    }
    case 'unequip': {
      const i = s.bag.findIndex((b) => !b); if (i < 0) { G.toast('Your bag is full!'); return; }
      s.bag[i] = s.equip[sub.slot]; s.equip[sub.slot] = null; G.rebuildPlayer(); sub = null; renderPanel(); return;
    }
    case 'pouchview': { const k = d.k; if (!(+(s.pouch?.[k]) > 0)) return; showItem({ it: pouchIt(k), from: 'pouch', npc: !!d.npc }); return; }
    case 'puse': { G.useItem(sub.it.key); if (!(+(s.pouch?.[sub.it.key]) > 0)) { sub = null; renderPanel(); } else renderItemView(); return; }
    case 'psell': { const k = sub.it.key, have = +(s.pouch?.[k]) || 0, n = d.n === 'all' ? have : Math.min(1, have); if (n <= 0) return; const v = itemValue(pouchIt(k)) * n; G.removeItems('cons', k, n); s.gold += v; G.toast(`Sold ${n}× ${D.CONSUMABLES[k].name} for ${fmt(v)}g`); if (!(+(s.pouch?.[k]) > 0)) { sub = null; renderPanel(); } else renderItemView(); return; }
    case 'use': { const it = sub.it; G.useItem(it.key); if (!s.bag.includes(it) || !it.qty) sub = null; renderPanel(); return; }
    case 'sell': { const it = sub.it; if (it.type === 'quest' || it.locked) return; const v = itemValue(it) * (it.qty || 1); s.gold += v; s.bag[sub.i] = null; G.toast(`Sold for ${fmt(v)}g`); sub = null; renderPanel(); return; }
    case 'destroy': { if (sub.confirm !== true) { sub.confirm = true; G.toast('Tap Destroy again to confirm'); return; } s.bag[sub.i] = null; sub = null; renderPanel(); return; }
    case 'buy': {
      const o = sub;
      if (o.from === 'honor') { if (s.honor < o.price) return; const it = { ...o.it }; delete it.cost; if (!G.addItem(it)) return; s.honor -= o.price; }
      else { if (s.gold < o.price) return; if (!G.addItem(o.it)) return; s.gold -= o.price; const list = stockFor(o.list); list.splice(list.indexOf(o.it), 1); }
      G.toast(`Bought ${itemName(o.it)}`); sub = null; renderPanel(); return;
    }
    case 'buypot': { const c = D.CONSUMABLES[d.k], n = +d.n; if (s.gold < c.price * n) return; if (D.isPotion(d.k) && (+(s.pouch?.[d.k]) || 0) + n > D.POTION_CAP) { G.toast(`Your pouch holds up to ${D.POTION_CAP} of each potion.`); return; } if (!G.addItem(mkCons(d.k, n))) return; s.gold -= c.price * n; G.toast(`Bought ${n}× ${c.name}`); renderPanel(); return; }
    case 'selljunk': { let g = 0; s.bag.forEach((it, i) => { if (it && it.type === 'gear' && it.rarity === 'white') { g += itemValue(it); s.bag[i] = null; } }); s.gold += g; G.toast(`Sold for ${fmt(g)}g`); renderPanel(); return; }
    case 'heal': G.p.hp = G.p.maxHp; G.p.mp = G.p.maxMp; G.toast('You feel restored.'); renderPanel(); return;
    case 'accept': G.acceptQuest(d.id); renderPanel(); return;
    case 'turnin': if (D.QUESTS[d.id]?.reward?.promote) { showPromotion(d.id); return; } if (G.turnInQuest(d.id)) renderPanel(); return;
    case 'promopick': promoW = d.w; renderPromotion(); return;
    case 'promopath': { const id = sub?.promo; sub = null; if (id) G.turnInQuest(id, { path: d.path }); renderPanel(); return; }
    case 'promook': { const id = sub?.promo; sub = null; if (id && G.turnInQuest(id, { wtype: promoW })) { renderPanel(); } else renderPanel(); return; }
    case 'abandon': G.abandonQuest(d.id); renderPanel(); return;
    case 'enhsel': G._enhSel = d.u; renderPanel(); return;
    case 'enhprot': G._enhProtect = !G._enhProtect; renderPanel(); return;
    case 'enhance': {
      if (G.enhanceItem) { const r = G.enhanceItem(G._enhSel, { protect: !!G._enhProtect }); if (r?.ok) renderPanel(); return; }
      const all = [...Object.values(s.equip), ...s.bag].filter(Boolean); const it = all.find((x) => x.uid === G._enhSel); if (!it) return;
      const E = D.ENHANCE, gold = E.gold(it), sh = E.shards(it);
      if (s.gold < gold || G.count('cons', 'shard') < sh || it.plus >= E.max) return;
      s.gold -= gold; G.removeItems('cons', 'shard', sh);
      if (Math.random() < E.chance[it.plus]) { it.plus++; G.toast(`✨ Success! ${itemName(it)}`, true); }
      else if (it.plus + 1 >= E.dropOnFailFrom) { it.plus--; G.toast(`💥 Failed… the item dropped to +${it.plus}`, true); }
      else G.toast('💥 Failed. The materials are lost.');
      if (Object.values(s.equip).includes(it)) G.rebuildPlayer();
      G.saveNow(); renderPanel(); return;
    }
    case 'bag2store': { const it = bagIt(); if (!it) return; if (it.type === 'quest') { G.toast('Quest items stay in your bag.'); return; } const j = s.storage.findIndex((b) => !b); if (j < 0) { G.toast('Storage is full.'); return; } s.storage[j] = it; s.bag[+d.i] = null; renderPanel(); return; }
    case 'store2bag': { const it = s.storage[+d.i]; if (!it) return; const j = s.bag.findIndex((b) => !b); if (j < 0) { G.toast('Your bag is full!'); return; } s.bag[j] = it; s.storage[+d.i] = null; renderPanel(); return; }
    case 'travel': { const cost = Math.max(5, s.level * 4); if (s.gold < cost) return; const gate = G.zoneReq?.(d.z); if (gate && !gate.ok) { G.toast(`🔒 ${D.ZONES[d.z].name}: ${gate.reason}`); return; } s.gold -= cost; closePanel(); (G.travel || G.loadZone)(d.z, D.ZONES[d.z].spawn); return; }
    case 'sortbag': {
      const order = { gear: 0, cons: 1, quest: 2 }, r = { blue: 0, green: 1, white: 2 };
      const items = s.bag.filter(Boolean).sort((a, b) => order[a.type] - order[b.type] || (r[a.rarity] ?? 3) - (r[b.rarity] ?? 3) || (b.lvl || 0) - (a.lvl || 0) || String(a.key || a.slot).localeCompare(b.key || b.slot));
      s.bag = [...items, ...Array(s.bag.length - items.length).fill(null)]; renderPanel(); return;
    }
    case 'quality': { const wasLow = G.settings.quality === 'low'; G.settings.quality = d.q; G.writeStore(); G.applyQuality(); G.world?.applyQuality?.(G.settings.quality); if (G.p?.mesh && wasLow !== (d.q === 'low')) G.rebuildPlayer?.(); } renderPanel(); G.toast('Graphics updated.'); return;
    case 'sksel': skSel = skSel === d.id ? null : d.id; renderPanel(); if (skSel) $('pBody').scrollTop = 0; return;
    case 'skclose': skSel = null; renderPanel(); return;
    case 'skbr': skBranch = d.br === 'undefined' ? undefined : d.br; renderPanel(); return;
    case 'sklearn': if (G.learnSkill?.(d.id)) { G.toast(`Learned ${G.skillInfo?.(d.id)?.name || 'skill'} (rank ${G.s.skills?.[d.id] || 1})`); } renderPanel(); renderSkillBar(); return;
    case 'skbar': G.setHotbar?.(+d.slot, d.id || null); renderPanel(); renderSkillBar(); return;
    case 'stadd': { const k = d.k, n = +d.n, free = (s.statPoints || 0) - draftUsed(); const add = Math.min(n, free); if (add > 0) statDraft[k] = (statDraft[k] || 0) + add; renderPanel(); return; }
    case 'stsub': { statDraft[d.k] = Math.max(0, (statDraft[d.k] || 0) - 1); renderPanel(); return; }
    case 'stok': { for (const [k, n] of Object.entries(statDraft)) if (n > 0) G.allocStat?.(k, n); statDraft = {}; renderPanel(); return; }
    case 'stcancel': statDraft = {}; renderPanel(); return;
    case 'stauto': statDraft = {}; (G.allocFocus || G.allocRecommended)?.(); renderPanel(); return;
    case 'focus': G.setFocus?.(d.f); renderPanel(); return;
    case 'autoeq': G.settings.autoEquip = G.settings.autoEquip === false; G.writeStore?.(); renderPanel(); return;
    case 'eqbest': G.equipBest?.(); renderPanel(); return;
    case 'streset': { if (sub?.resetArm !== true && !G._resetArm) { G._resetArm = true; G.toast(`Tap Reset again to confirm (${fmt(G.resetStatsCost?.() || 0)} gold)`); setTimeout(() => { G._resetArm = false; }, 4000); return; } G._resetArm = false; statDraft = {}; if (G.resetStats?.()) G.toast('Stat points refunded.'); renderPanel(); return; }
    case 'skreset': { if (!G._skResetArm) { G._skResetArm = true; G.toast(`Tap Reset again to confirm: refund ${G.skillPointsSpent()} skill points for ${fmt(G.resetSkillsCost() || 0)} gold`); setTimeout(() => { G._skResetArm = false; }, 4000); return; } G._skResetArm = false; G.resetSkills(); renderPanel(); return; }
    case 'aptoggle': if (G.autoPlay) G.toggleAutoPlay(false); else apStart(G.settings.autoMode !== 'hunt' && apQuestOK() ? 'quest' : 'hunt'); renderPanel(); return;
    case 'apmode': G.settings.autoMode = d.v; G.writeStore(); renderPanel(); return;
    case 'apset': { const k = d.k, v = G.settings[k]; G.settings[k] = typeof v === 'boolean' ? !v : +d.v; G.writeStore(); renderPanel(); return; }
    case 'bagpage': bagPage = +d.p; renderPanel(); return;
    case 'lock': toggleLock(sub.it); renderItemView(); return;
    case 'bulkopen': bulk.conf = false; bulk.open = !(bulk.open && bulk.mode === 'sell'); bulk.mode = 'sell'; renderPanel(); return;
    case 'bulksalv': bulk.conf = false; bulk.open = !(bulk.open && bulk.mode === 'salvage'); bulk.mode = 'salvage'; renderPanel(); return;
    case 'bulksgo': { { const pv0 = G.bulkSalvagePreview?.(bulkOpts()); const its = (pv0?.items || []).map(findIt).filter(Boolean); if (preciousN(its) && !bulk.conf) { bulk.conf = true; renderPanel(); return; } } bulk.conf = false; const r = G.bulkSalvage?.(bulkOpts()); if (r?.ok) G.toast(`Salvaged ${r.salvaged} item${r.salvaged > 1 ? 's' : ''} · +${r.shards} Forge Shards`); else if (r) G.toast(r.reason || 'Nothing to salvage'); bulk.open = false; renderPanel(); return; }
    case 'salvage': { const r = G.salvageItem?.(sub.it.uid, { confirm: sub.sconfirm === true }); if (!r) return;
      if (r.needConfirm) { sub.sconfirm = true; G.toast(`Tap Salvage again to break down ${esc(itemName(sub.it))} for ${r.shards} Forge Shards`); return; }
      if (!r.ok) { G.toast(r.reason || 'Cannot salvage'); return; }
      G.toast(`+${r.shards} Forge Shard${r.shards > 1 ? 's' : ''}`); sub = null; renderPanel(); return; }
    case 'bulkr': bulk.r[d.r] = !bulk.r[d.r]; bulk.conf = false; renderPanel(); return;
    case 'bulkkeep': bulk.keep = !bulk.keep; bulk.conf = false; renderPanel(); return;
    case 'bulkgo': { const pv = bulkPreview(); if (!pv.items.length) return; if (preciousN(pv.items) && !bulk.conf) { bulk.conf = true; renderPanel(); return; } bulk.conf = false; let res = null;
      if (G.bulkSell) { try { res = G.bulkSell(bulkOpts()); } catch { res = null; } }
      if (res && res.ok === false) { G.toast(res.reason || 'Cannot sell here.'); return; }
      if (res == null) { let g = 0; pv.items.forEach((it) => { const i = s.bag.indexOf(it); if (i >= 0) { g += itemValue(it) * (it.qty || 1); s.bag[i] = null; } }); s.gold += g; res = { gold: g, count: pv.items.length }; G.saveNow?.(); }
      const gold = typeof res === 'number' ? res : res.gold ?? pv.gold, n = res.sold ?? res.count ?? pv.items.length;
      G.toast(`Sold ${n} item${n > 1 ? 's' : ''} for ${fmt(gold)}g`); bulk.open = false; renderPanel(); return; }
    case 'aqok': aqDo('accept'); return;
    case 'aqskip': aqDo('decline'); return;
    case 'aqall': aqDo('acceptAll'); return;
    case 'honorb': honorB = +d.b; renderPanel(); return;
    case 'honorview': { const x = (G._honorShop || []).find((y) => y.id === d.id); if (x) showItem({ it: x.item, from: 'honor2', id: x.id, ok: x.ok, reason: x.reason, price: x.cost }); return; }
    case 'buyhonor': { const r = G.buyHonorItem?.(d.id); if (r?.ok) { G.toast(`Bought ${itemName(r.item || sub.it)}`); sub = null; } else G.toast(r?.reason || 'Cannot buy that.'); renderPanel(); return; }
    case 'mhire': { const r = G.companions?.hire(d.r); if (r && r.ok === false) G.toast(r.reason || 'Cannot hire.'); renderPanel(); return; }
    case 'mdismiss': G.companions?.dismiss(d.r, 'dismissed.'); renderPanel(); return;
    case 'mrevive': { if (!G.companions?.revive()) G.toast('Not while fighting.'); renderPanel(); return; }
    case 'raidview': { const v = (G._raidShop || []).find((x) => x.id === d.id); if (v) showItem({ it: v.item, from: 'raidshop', id: v.id, ok: v.ok, reason: v.reason, price: v.cost }); return; }
    case 'raidbuy': { const r = G.raid?.buy(d.id); if (r?.ok !== false) { G.toast('Forged!'); sub = null; } else G.toast(r.reason || 'Cannot buy that.'); renderPanel(); return; }
    case 'raidtab': panelArg = { ...panelArg, k: d.k }; renderPanel(); return;
    case 'raidtitle': G.raid?.setTitle(d.t || null); renderPanel(); return;
    case 'bagopen': openPanel('bag'); return;
    case 'lbopen': openPanel('lb'); return;
    case 'lbb': lbState.b = +d.b; renderPanel(); return;
    case 'lbp': lbState.p = d.p; renderPanel(); return;
    case 'xplock': { const r = G.toggleXpLock?.(); if (r && r.ok === false && r.reason) G.toast(r.reason); else if (r?.ok) G.toast(r.locked ? '🔒 Experience locked.' : '🔓 Experience unlocked.'); renderPanel(); return; }
    case 'qgiver': goGiver(d.id); return;
    case 'autoatk': G.settings.autoAttack = !G.settings.autoAttack; G.writeStore(); renderPanel(); G.toast(`Auto-attack ${G.settings.autoAttack ? 'on' : 'off'}`); return;
    case 'autowalk': closePanel(); G.autoWalkQuest?.(d.id); return;
    case 'shadows': G.settings.shadows = !G.settings.shadows; G.writeStore(); G.applyQuality(); renderPanel(); return;
    case 'oneHit': if (Net.role !== 'owner') return; G.settings.oneHit = !G.settings.oneHit; G.writeStore(); G.toast(G.settings.oneHit ? '👑 1-hit kill ON' : '1-hit kill off'); renderPanel(); return;
    case 'newModels': G.settings.newModels = !G.settings.newModels; G.settings.newModelsSet = 1; G.writeStore(); G.rebuildPlayer?.(); renderPanel(); return;
    case 'savenow': G.saveNow(); G.toast('Saved.'); return;
    case 'xfer': G.saveNow(); transferDialog(); return;
    case 'title': G.quitToTitle(); return;
    case 'unstuck': closePanel(); G.loadZone(G.Z.kind === 'dungeon' ? G.Z.exitTo : G.s.zone, G.Z.kind === 'dungeon' ? G.Z.exitAt : G.Z.spawn); return;
  }
}

// ================= HERO LOOKS / 3D SNAPSHOTS =================
// Same palette + fallback hashing as game.js so previews match the in-game hero when s.look is missing.
export const HAIR_COLORS = [0x5a3a20, 0x1a1420, 0xf0c850, 0xd8322a, 0xff8ab8, 0x8a4ad8, 0x3a7ad8, 0xd8dce8, 0x2fa86a, 0xe07a2a];
const HAIR_FALLBACK = [0xd8322a, 0xf0c850, 0x1a1420, 0x8a4ad8, 0xff8ab8, 0xd8dce8, 0x5a3a20, 0x3a7ad8];
export const EYE_COLORS = [0x2a6ad8, 0x2fa84a, 0xc0482a, 0x8a3ad8, 0xd0a020, 0x20a8b0, 0x7a4a2a, 0xe0306a];
export const HAIR_STYLES = ['spiky', 'long', 'pony', 'twin', 'messy', 'braid', 'bob'];
const HS_NAMES = { spiky: 'Spiky', long: 'Long', pony: 'Ponytail', twin: 'Twin tails', messy: 'Messy', braid: 'Braid', bob: 'Bob' };
const hashName = (n) => [...n].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const hex6 = (n) => '#' + (n >>> 0).toString(16).padStart(6, '0');
// opts.bare: no helmet (portraits), opts.equip: override equipment
export function heroLook(s, opts = {}) {
  const C = D.CLASSES[s.cls], e = opts.equip || s.equip || {};
  const lerpHex = (a, b, t) => { const A = [a >> 16, (a >> 8) & 255, a & 255], B = [b >> 16, (b >> 8) & 255, b & 255]; return A.map((v, i) => Math.round(v + (B[i] - v) * t)).reduce((n, v) => n * 256 + v, 0); };
  const col = (it, fb) => it ? (it.set && D.SETS[s.cls]?.[it.setTier] ? D.SETS[s.cls][it.setTier].color : it.rarity === 'green' ? lerpHex(fb, 0x4a9a4a, 0.25) : fb) : null;
  const t = e.weapon ? D.tierOf(e.weapon.lvl) : 0;
  const setTier = ['top', 'pants', 'boots'].reduce((m, k) => (e[k]?.set && D.SETS[s.cls]?.[e[k].setTier] ? Math.max(m, e[k].setTier) : m), -1);
  const h = hashName(s.name || 'Hero'), L = s.look || {};
  return {
    style: s.cls, top: col(e.top, C.color) ?? 0xd8cfb8, pants: col(e.pants, 0x4a3a2a) ?? 0x8a7a5a, boots: col(e.boots, 0x3a2a1a) ?? 0x6a5040, trim: C.trim,
    head: e.helmet && !opts.bare ? C.head : null, headColor: e.helmet && !opts.bare ? (setTier >= 0 ? D.SETS[s.cls][setTier].color : col(e.helmet, C.trim)) : null, tier: setTier + 1,
    weapon: C.weapon, weaponColor: [0x9a9a9a, 0xb0b8c0, 0xd0d8e0, 0x6a6a8a, 0xff8a4a, 0x5f9ec8, 0x4fb88a, 0x9a7ae0, 0xffd86a].at(Math.min(t, 8)), weaponGlow: (e.weapon?.plus || 0) >= 4 ? (e.weapon.plus >= 9 ? 0xff4a8a : e.weapon.plus >= 7 ? 0xc84aff : 0x4ac8ff) : null,
    shoulders: s.cls === 'fighter' && !!e.top, armor: C.armor, outline: true,
    seed: L.seed ?? h, hair: L.hair ?? HAIR_FALLBACK[h % HAIR_FALLBACK.length], hairStyle: L.hairStyle ?? ['spiky', 'spiky', 'long', 'pony'][hashName((s.name || 'Hero') + 'x') % 4],
    eyes: L.eyes, gender: L.gender,
    // per-piece gear info so models can style each slot by its level/material (0 Rusted/hide .. 4 Emberforged)
    cape: e.top && s.cls !== 'archer' ? { fighter: 0x8a1a1a, cleric: 0x2a5aa8, mage: 0x3a1a6a }[s.cls] : null,
    gear: gearHints(e),
  };
}
// per-slot hints for models.js: PvP set ids, blue set tier, jewelry sets / boss uniques
function gearHints(e) {
  const g = {}, pv = (it) => it.pvp ?? it.pvpTier ?? (/^pvp(\d)$/.test(it.set || '') ? +it.set.slice(3) : null);
  ['weapon', 'helmet', 'top', 'pants', 'boots'].forEach((k) => { const it = e[k]; if (!it) { g[k] = null; return; } const p = k === 'weapon' ? null : pv(it); g[k] = { set: p ? 'pvp' + p : (it.set && typeof it.setTier === 'number' ? it.setTier : -1), tier: D.tierOf(it.lvl || 1), lvl: it.lvl, rarity: it.rarity, plus: it.plus || 0 };; if (k === 'weapon') Object.assign(g[k], { boss: it.boss, model: it.model, unique: !!it.unique, wtype: it.wtype }); });
  { const it = e.offhand; g.offhand = it ? { tier: D.tierOf(it.lvl || 1), lvl: it.lvl, rarity: it.rarity, unique: !!it.unique, boss: it.boss, model: it.model, plus: it.plus || 0 } : null; }
  ['necklace', 'earring'].forEach((k) => { const it = e[k]; if (!it) return; const js = it.jset || it.jewelSet || it.set, p = it.pvp ?? (/^pvpj(\d)$/.test(js || '') ? +js.slice(4) : null);
    g[k] = p ? { set: 'pvpj' + p, rarity: it.rarity } : it.unique ? { unique: it.boss || it.bossKey || true, rarity: it.rarity } : { rarity: it.rarity }; });
  return g;
}
function lightRig(scene) {
  scene.add(new THREE.HemisphereLight(0xfff0dc, 0x3a2418, 1.6));
  const key = new THREE.DirectionalLight(0xfff2e0, 2.4); key.position.set(2.5, 4, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0xff9a4a, 1.6); rim.position.set(-3, 2.5, -3); scene.add(rim);
  const fill = new THREE.DirectionalLight(0x8ab8ff, 0.6); fill.position.set(-3, 1, 3); scene.add(fill);
}
// Renders a look into a dataURL through the game's own renderer (render target + readback), so no extra WebGL context.
const snapCache = new Map(); let snapScene = null;
const glbSnaps = new Map(); // look key -> glTF hero being loaded for a portrait
// Free a model built by buildHumanoid: its baked geometries and per-build face material/texture.
// (Cached shared materials are left alone; a shared geometry that gets disposed is simply re-uploaded on next use.)
function disposeMesh(root) {
  if (!root) return;
  const face = root.userData?.parts?.face;
  root.traverse((o) => {
    if (o.geometry && !o.geometry.userData?.keep) o.geometry.dispose();
    if (o.material && o.material.map && o.material.map === face) { o.material.dispose(); face.dispose(); }
  });
  root.removeFromParent();
}
const S2L = (() => { const t = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) { const c = i / 255; t[i] = Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); } return t; })();
export function snapshot(look, mode, w, h) {
  const r = G.renderer; if (!r) return '';
  const key = mode + w + 'x' + h + JSON.stringify(look);
  if (snapCache.has(key)) return snapCache.get(key);
  let url = '';
  // glTF heroes (Settings > New character models): portraits come from the glTF head once it has loaded; until then the
  // procedural portrait is shown (not cached) and the HUD portrait refreshes when the glTF hero is ready
  let glbRoot = null;
  if (G.useGLB?.() && mode !== 'full') {
    glbRoot = glbSnaps.get(key);
    if (!glbRoot) { glbRoot = HERO.buildHeroGLB(look); glbRoot.userData.lodLock = 0; glbSnaps.set(key, glbRoot); const gr = glbRoot; gr.userData.glbPromise?.then(() => { if (gr.userData.glb?.ready) { snapCache.delete(key); refreshPortrait(); } }); }
    if (!glbRoot.userData.glb?.ready) glbRoot = null;
  }
  try {
    if (!snapScene) { snapScene = new THREE.Scene(); lightRig(snapScene); }
    const mesh = glbRoot || buildHumanoid(look); snapScene.add(mesh);
    (glbRoot ? HERO.animate : animate)(mesh, { t: 0.4 }); mesh.updateMatrixWorld(true);
    const W = w * 2, H = h * 2, cam = new THREE.PerspectiveCamera(mode === 'head' ? 20 : 26, W / H, 0.05, 50);
    if (glbRoot) { // glTF head: world-space framing (hero faces +z, head bone = top of the neck)
      const b = mode === 'bust', hp = glbRoot.userData.glb.bones.get('head').getWorldPosition(new THREE.Vector3());
      const tg = hp.clone().add(new THREE.Vector3(0, b ? -0.18 : 0.15, 0.04));
      cam.position.copy(tg).add(new THREE.Vector3(b ? 0.45 : 0.22, b ? 0.12 : 0.03, b ? 3.0 : 1.9)); cam.up.set(0, 1, 0); cam.lookAt(tg);
    } else if (mode === 'head' || mode === 'bust') {
      const b = mode === 'bust', hd = mesh.userData.parts.head || mesh, tg = hd.localToWorld(new THREE.Vector3(0, b ? -0.42 : -0.02, 0.08));
      cam.position.copy(hd.localToWorld(new THREE.Vector3(b ? 0.5 : 0.24, b ? -0.2 : 0.06, b ? 3.3 : 2.0))); cam.up.set(0, 1, 0); cam.lookAt(tg);
    } else {
      mesh.rotation.y = -0.45; mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(mesh), c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
      const fit = Math.max(sz.y, sz.x * H / W) * 1.08, dist = fit / 2 / Math.tan(THREE.MathUtils.degToRad(13));
      cam.position.set(c.x, c.y + sz.y * 0.04, c.z + dist); cam.lookAt(c.x, c.y, c.z);
    }
    const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: true });
    const prev = r.getRenderTarget(), cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), sm = r.shadowMap.enabled;
    r.shadowMap.enabled = false;
    r.setRenderTarget(rt); r.setClearColor(0x000000, 0); r.clear(); r.render(snapScene, cam);
    const buf = new Uint8Array(W * H * 4); r.readRenderTargetPixels(rt, 0, 0, W, H, buf);
    r.setRenderTarget(prev); r.setClearColor(cc, ca); r.shadowMap.enabled = sm; rt.dispose();
    if (glbRoot) { snapScene.remove(glbRoot); glbSnaps.delete(key); } else disposeMesh(mesh);
    const big = document.createElement('canvas'); big.width = W; big.height = H; const bx = big.getContext('2d'), id = bx.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const si = ((H - 1 - y) * W + x) * 4, di = (y * W + x) * 4; id.data[di] = S2L[buf[si]]; id.data[di + 1] = S2L[buf[si + 1]]; id.data[di + 2] = S2L[buf[si + 2]]; id.data[di + 3] = buf[si + 3]; }
    bx.putImageData(id, 0, 0);
    const k = mode === 'full' ? 1.5 : 1, out = document.createElement('canvas'); out.width = w * k; out.height = h * k;
    const ox = out.getContext('2d'); ox.imageSmoothingQuality = 'high'; ox.drawImage(big, 0, 0, out.width, out.height);
    url = out.toDataURL();
  } catch (err) { console.warn('snapshot failed', err); url = ''; }
  if (snapCache.size > 40) snapCache.clear();
  snapCache.set(key, url); return url;
}

// ---------- live title-screen preview (own small renderer, disposed before play) ----------
let PV = null;
function pvEnsure() {
  if (PV) return PV;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.08; renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene(); lightRig(scene);
  const ped = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.25, 0.16, 40), new THREE.MeshStandardMaterial({ color: 0x4a3424, roughness: 0.7, metalness: 0.2 })); disc.position.y = -0.08; ped.add(disc);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.035, 8, 48), new THREE.MeshStandardMaterial({ color: 0xe0b25a, metalness: 0.9, roughness: 0.3, emissive: 0x4a2a08 })); ring.rotation.x = Math.PI / 2; ped.add(ring);
  const glow = new THREE.Mesh(new THREE.CircleGeometry(1.05, 40), new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: 0.22, depthWrite: false })); glow.rotation.x = -Math.PI / 2; glow.position.y = 0.005; ped.add(glow);
  scene.add(ped);
  const cam = new THREE.PerspectiveCamera(28, 1, 0.1, 50); cam.position.set(0, 1.82, 7.6); cam.lookAt(0, 1.52, 0);
  const canvas = renderer.domElement; canvas.className = 'pvcanvas';
  PV = { renderer, scene, cam, canvas, mesh: null, key: '', yaw: 0.35, spin: 0.35, drag: null, idle: 0, t: 0, raf: 0, last: performance.now(), glow };
  canvas.addEventListener('pointerdown', (e) => { PV.drag = e.clientX; PV.idle = 0; try { canvas.setPointerCapture(e.pointerId); } catch {} });
  canvas.addEventListener('pointermove', (e) => { if (PV?.drag == null) return; PV.yaw += (e.clientX - PV.drag) * 0.012; PV.drag = e.clientX; });
  const up = () => { if (PV) { PV.drag = null; PV.idle = 0; } };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  const loop = (now) => {
    if (!PV) return; PV.raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - PV.last) / 1000); PV.last = now; PV.t += dt;
    if (!canvas.isConnected || $('title').classList.contains('hidden')) return;
    const w = canvas.clientWidth | 0, h = canvas.clientHeight | 0; if (!w || !h) return;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.fov = w / h < 0.62 ? 34 : 28; cam.updateProjectionMatrix(); }
    // face the camera (front 3/4) with a gentle sway; after a drag, ease back to the front
    if (PV.drag == null) { PV.idle += dt; const want = 0.35 + Math.sin(PV.t * 0.6) * 0.28; const d = Math.atan2(Math.sin(want - PV.yaw), Math.cos(want - PV.yaw)); PV.yaw += d * Math.min(1, dt * (PV.idle > 2.5 ? 2 : 0.15)); }
    if (PV.mesh) { PV.mesh.rotation.y = PV.yaw; (PV.mesh.userData.glb ? HERO.animate : animate)(PV.mesh, { t: PV.t }); }
    if (PV.mesh?.userData.glb?.ready) { const d = (2.36 / 0.7) / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)); cam.position.set(0, 1.3, d); cam.lookAt(0, 1.18, 0); } // glTF hero fills ~70% of the stage
    else { cam.position.set(0, 1.82, 7.6); cam.lookAt(0, 1.52, 0); }
    PV.glow.material.opacity = 0.18 + Math.sin(PV.t * 2) * 0.06;
    renderer.render(scene, cam);
  };
  PV.raf = requestAnimationFrame(loop);
  return PV;
}
function pvShow(look, slot) {
  const pv = pvEnsure();
  if (slot && pv.canvas.parentNode !== slot) slot.prepend(pv.canvas);
  const key = JSON.stringify(look); if (key === pv.key) return; pv.key = key;
  if (pv.mesh) { disposeMesh(pv.mesh); pv.mesh = null; }
  try { pv.mesh = G.useGLB?.() ? HERO.buildHeroGLB(look) : buildHumanoid(look); if (pv.mesh.userData.glb) pv.mesh.userData.lodLock = 0; pv.scene.add(pv.mesh); } catch (e) { console.warn('preview failed', e); pv.mesh = null; }
}
export function disposePreview() {
  if (!PV) return;
  cancelAnimationFrame(PV.raf);
  disposeMesh(PV.mesh);
  try { PV.renderer.dispose(); PV.renderer.forceContextLoss(); } catch {}
  PV.canvas.remove(); PV = null;
}

// ================= TITLE =================
let tState = { mode: 'list', cls: 'fighter', sel: 0 };
const rnd = (a) => a[Math.floor(Math.random() * a.length)];
function randomLook() { return { gender: Math.random() < 0.5 ? 'f' : 'm', hairStyle: rnd(HAIR_STYLES), hair: rnd(HAIR_COLORS), eyes: rnd(EYE_COLORS), seed: Math.floor(Math.random() * 60) }; }
let synced = false; // cloud hero list refreshed once per title-screen visit
export function showTitle() {
  if (!synced) { synced = true; Promise.resolve(Net.syncHeroes?.()).then((changed) => { if (changed && !$('title').classList.contains('hidden')) renderTitle(); }).catch(() => {}); }
  if (/^#import=/.test(location.hash)) {
    const code = decodeURIComponent(location.hash.slice(8));
    history.replaceState(null, '', location.pathname + location.search);
    setTimeout(() => { transferDialog(); const i = document.querySelector('#xfIn'); if (i) { i.value = code; document.querySelector('#xfImport')?.click(); } }, 50);
  }
  $('title').classList.remove('hidden');
  if (!$('tVer')) $('title').insertAdjacentHTML('beforeend', `<div id="tVer">${VERSION}</div>`);
  const chars = G.store.chars;
  if (!chars.length) tState.mode = 'create';
  tState.sel = Math.min(tState.sel || 0, Math.max(0, chars.length - 1));
  renderTitle();
}
function startHero(s) { synced = false; disposePreview(); G.startGame(s); }
// ---------- patch notes on the hero select screen (read from CHANGELOG.md, player-facing lines only) ----------
const NOTES = { list: null, loading: false };
const NOTES_HIDE = /admin|knob|supabase|schema_|\.sql|tuning|\bQA\b|portal|test hook|rpc\b/i;
function notesClean(line) {
  let t = line.replace(/\(([^()]*)\)/g, (m, inner) => (NOTES_HIDE.test(inner) ? '' : m)); // drop technical parentheticals
  t = t.split(/(?<=[.!?])\s+/).filter((x) => !NOTES_HIDE.test(x)).join(' ').trim(); // drop technical sentences
  return t.replace(/\s+([.,;:])/g, '$1').replace(/\s{2,}/g, ' ');
}
const notesMd = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '$1');
function loadNotes() {
  if (NOTES.list || NOTES.loading) return; NOTES.loading = true;
  fetch('./CHANGELOG.md', { cache: 'no-cache' }).then((r) => (r.ok ? r.text() : '')).then((txt) => {
    NOTES.list = txt.split(/^## /m).slice(1).map((blk) => {
      const [head, ...rest] = blk.split('\n'); const m = head.match(/^(\S+)\s+—\s+(v[\d.]+)(?::\s*(.*))?/);
      if (!m) return null;
      const items = rest.filter((l) => /^- /.test(l)).map((l) => notesClean(l.slice(2))).filter((l) => l.length > 3);
      return items.length ? { date: m[1], ver: m[2], title: (m[3] || '').trim(), items } : null;
    }).filter(Boolean).slice(0, 15);
  }).catch(() => { NOTES.list = []; }).finally(() => { NOTES.loading = false; if ($('tNotes')) $('tNotes').innerHTML = notesCard(); bindNotes(); });
}
const notesSeen = () => { try { return localStorage.getItem('embervale.notesSeen'); } catch { return null; } };
const fmtDate = (d) => { try { return new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch { return d; } };
function notesCard() {
  const L = NOTES.list; if (!L) return '<div class="soft" style="font-size:12px">Loading patch notes…</div>';
  if (!L.length) return '';
  const n = L[0], isNew = notesSeen() !== n.ver;
  return `<div class="pnhead"><b>📜 Patch notes</b>${isNew ? '<span class="pnnew">NEW</span>' : ''}<small class="soft">${esc(n.ver)} · ${fmtDate(n.date)}</small></div>
    ${n.title ? `<div class="pntitle">${esc(n.title)}</div>` : ''}<ul class="pnlist">${n.items.slice(0, 3).map((x) => `<li>${notesMd(x)}</li>`).join('')}</ul>
    <button class="btn sm" id="tNotesAll" style="width:100%">See all updates${n.items.length > 3 ? ` (+${n.items.length - 3} more in this one)` : ''}</button>`;
}
function bindNotes() {
  const all = $('tNotesAll'); if (!all) return;
  all.onclick = () => {
    const L = NOTES.list || []; try { if (L[0]) localStorage.setItem('embervale.notesSeen', L[0].ver); } catch {}
    const ov = document.createElement('div'); ov.className = 'pnov';
    ov.innerHTML = `<div class="pnbox frame"><div class="pnbar"><b>📜 Patch notes</b><button class="btn sm" data-x>✕</button></div><div class="pnscroll">${L.map((n) => `<section><h3>${esc(n.ver)}${n.title ? ` — ${esc(n.title)}` : ''} <small class="soft">${fmtDate(n.date)}</small></h3><ul class="pnlist">${n.items.map((x) => `<li>${notesMd(x)}</li>`).join('')}</ul></section>`).join('')}</div></div>`;
    const close = () => { ov.remove(); if ($('tNotes')) { $('tNotes').innerHTML = notesCard(); bindNotes(); } };
    ov.onclick = (e) => { if (e.target === ov || e.target.closest('[data-x]')) close(); };
    document.body.appendChild(ov);
  };
}
function renderTitle() {
  const b = $('tbody'), chars = G.store.chars;
  if (tState.mode === 'list') {
    const cur = chars[tState.sel] || chars[0];
    b.innerHTML = `<div class="cwrap"><div class="pvbox" id="pvSlot"><div class="pvhint">drag to rotate</div><div class="pvname">${cur ? `${esc(cur.name)}<small>Level ${cur.level} ${esc(cTitle(cur))}</small>` : ''}</div></div>
      <div class="cform"><h2>Choose your hero <small style="font-size:12px;opacity:.6;font-weight:400">${VERSION}</small></h2>${chars.map((c, i) => { const por = snapshot(heroLook(c, { bare: true }), 'head', 60, 60); return `<div class="charrow ${i === tState.sel ? 'sel' : ''}" data-pick="${i}"><div class="ci">${por ? `<img src="${por}" alt="">` : `<img src="${crestURL(c.cls)}" alt="" style="width:80%;height:80%">`}</div><div class="meta"><b>${esc(c.name)}</b><small><img class="gi" src="${crestURL(c.cls, 48)}" alt=""> Level ${c.level} ${esc(cTitle(c))} · ${esc(D.ZONES[c.zone]?.name || 'Thornwick')} ${c.honor ? rankBadge(c) : ''} <span class="sbadge">${Net.syncBadgeHtml?.(c) || ''}</span></small></div><button class="btn pri" data-play="${i}">Play</button><button class="btn sm bad" data-del="${i}" aria-label="Delete">✕</button></div>`; }).join('')}
      ${chars.length < 4 ? '<button class="btn" id="tNew" style="width:100%;margin-top:4px">＋ Create a new hero</button>' : ''}<button class="btn sm" id="tXfer" style="width:100%;margin-top:8px">⇄ Transfer heroes (export / import)</button>
      <div class="pncard" id="tNotes">${notesCard()}</div></div></div>`;
    if (cur) pvShow(heroLook(cur), $('pvSlot'));
    b.querySelectorAll('[data-pick]').forEach((x) => { x.onclick = () => { if (tState.sel === +x.dataset.pick) return; tState.sel = +x.dataset.pick; renderTitle(); }; });
    b.querySelectorAll('[data-play]').forEach((x) => { x.onclick = (ev) => { ev.stopPropagation(); startHero(chars[+x.dataset.play]); }; });
    b.querySelectorAll('[data-del]').forEach((x) => { x.onclick = (ev) => { ev.stopPropagation(); const c = chars[+x.dataset.del]; if (x.dataset.sure) { chars.splice(+x.dataset.del, 1); G.writeStore(); Net.deleteChar(c); tState.sel = 0; showTitle(); } else { x.dataset.sure = 1; x.textContent = 'Sure?'; } }; });
    const n = $('tNew'); if (n) n.onclick = () => { tState.mode = 'create'; renderTitle(); };
    const xf = $('tXfer'); if (xf) xf.onclick = () => transferDialog();
    loadNotes(); bindNotes();
  } else {
    tState.look ||= randomLook();
    const L = tState.look, C = D.CLASSES[tState.cls];
    const bar = (v) => `<i><u style="width:${Math.min(100, v / 16 * 100)}%"></u></i>`;
    const chip = (k, v, label) => `<button class="chip ${L[k] === v ? 'sel' : ''}" data-look="${k}" data-v="${v}">${label}</button>`;
    const sw = (k, v) => `<button class="sw ${L[k] === v ? 'sel' : ''}" data-look="${k}" data-v="${v}" style="background:${hex6(v)}" aria-label="${k} colour"></button>`;
    b.innerHTML = `<div class="cwrap"><div class="pvbox" id="pvSlot"><div class="pvhint">drag to rotate</div><div class="pvname">${esc(tState.name || 'Your hero')}<small>${C.name}</small></div></div>
      <div class="cform"><h2>Create your hero</h2>
      <input class="field" id="tName" maxlength="14" placeholder="Hero name" autocomplete="off" value="${esc(tState.name || '')}">
      <div class="clsrow">${Object.entries(D.CLASSES).map(([k, Cc]) => `<button class="classcard ${tState.cls === k ? 'sel' : ''}" data-cls="${k}"><img src="${crestURL(k)}" alt=""><b>${Cc.name}</b></button>`).join('')}</div>
      <div class="clsinfo"><p>${esc(C.blurb)}<br><span class="soft" style="font-size:12px">Skills: ${(D.SKILL_TREES || D.SKILLS)[tState.cls].filter((sk) => (sk.tier || 1) === 1 && !sk.promo).slice(0, 4).map((sk) => `${skillIconHtml(sk, 'gi')} ${esc(sk.name)}`).join(' ')}</span></p><div>${D.STATS.map((k) => `<div class="sbar"><span style="width:26px">${k.toUpperCase()}</span>${bar(C.base[k])}</div>`).join('')}</div></div>
      <div class="opt"><label>Body</label><div class="chips">${chip('gender', 'f', 'Female')}${chip('gender', 'm', 'Male')}<button class="chip" id="tRand">🎲 Randomize</button></div></div>
      <div class="opt"><label>Hair</label><div class="chips">${HAIR_STYLES.map((h) => chip('hairStyle', h, HS_NAMES[h])).join('')}</div></div>
      <div class="opt"><label>Hair colour</label><div class="chips">${HAIR_COLORS.map((c) => sw('hair', c)).join('')}</div></div>
      <div class="opt"><label>Eyes</label><div class="chips">${EYE_COLORS.map((c) => sw('eyes', c)).join('')}</div></div>
      <div class="opt"><label>Face</label><div class="chips">${[0, 1, 2, 3, 4, 5].map((f) => `<button class="chip ${L.seed % 6 === f ? 'sel' : ''}" data-face="${f}">${f + 1}</button>`).join('')}</div></div>
      <div class="row createbar"><button class="btn pri big" id="tCreate" style="flex:1">Enter Embervale</button>${chars.length ? '<button class="btn" id="tBack">Back</button>' : ''}</div>
      <button class="btn sm" id="tXfer2" style="width:100%;margin-top:8px">⇄ Have a hero on another device? Import it</button>
      <p class="soft" id="tErr" style="font-size:13px;min-height:18px;margin:0"></p></div></div>`;
    const draft = { name: tState.name || 'Hero', cls: tState.cls, look: L, equip: { weapon: { lvl: 1, rarity: 'white' }, top: { lvl: 1, rarity: 'white' } } };
    pvShow(heroLook(draft), $('pvSlot'));
    const keep = () => { tState.name = $('tName').value; };
    $('tName').oninput = () => { const n = b.querySelector('.pvname'); if (n) n.firstChild.textContent = $('tName').value || 'Your hero'; };
    b.querySelectorAll('[data-cls]').forEach((x) => { x.onclick = () => { keep(); tState.cls = x.dataset.cls; renderTitle(); }; });
    b.querySelectorAll('[data-look]').forEach((x) => { x.onclick = () => { keep(); const k = x.dataset.look; L[k] = k === 'hair' || k === 'eyes' ? +x.dataset.v : x.dataset.v; renderTitle(); }; });
    b.querySelectorAll('[data-face]').forEach((x) => { x.onclick = () => { keep(); L.seed = Math.floor(L.seed / 6) * 6 + +x.dataset.face; renderTitle(); }; });
    $('tRand').onclick = () => { keep(); tState.look = randomLook(); renderTitle(); };
    $('tCreate').onclick = () => {
      const name = $('tName').value.trim().replace(/[^\p{L}\p{N} _'-]/gu, '');
      if (name.length < 2) { $('tErr').textContent = 'Pick a name with at least 2 letters.'; return; }
      if (chars.some((c) => c.name.toLowerCase() === name.toLowerCase())) { $('tErr').textContent = 'You already have a hero with that name.'; return; }
      const s = G.newChar(name, tState.cls);
      s.look = { ...L };
      chars.push(s); G.writeStore(); tState = { mode: 'list', cls: 'fighter', sel: chars.length - 1 };
      startHero(s);
    };
    const xf2 = $('tXfer2'); if (xf2) xf2.onclick = () => transferDialog();
    const bk = $('tBack'); if (bk) bk.onclick = () => { keep(); tState.mode = 'list'; renderTitle(); };
  }
}

// ================= LOADING SCREEN =================
const TIPS = [
  'Tap the attack button once and you keep swinging at your target.',
  'Wear all three pieces of a blue set to unlock a powerful set skill.',
  'Forge Shards drop more often in dungeons. Torvald turns them into +levels.',
  'Failing an enhancement at +7 or higher drops the item back one level.',
  'Dungeon bosses return 15 to 20 minutes after they fall.',
  'NPCs with a gold ! have work for you. A green ? means a quest is ready.',
  'Healer Lissa restores your health and mana for free.',
  'Odo the Wayfinder can send you back to any place you have discovered.',
  'Rivals on the Warfront attack on sight. Defeat them for Honor.',
  'Pinch to zoom the camera, swipe the right side to look around.',
  'Hearthstone Scrolls bring you straight home to Thornwick.',
  'Green Fine gear rolls extra stats. Blue jewels come from bosses.',
];
let ldShownAt = 0, ldHideT = 0;
export function showLoading(text) {
  const el = $('loading'); if (!el) return;
  clearTimeout(ldHideT);
  if ($('ldText')) $('ldText').textContent = text || 'Loading…';
  if ($('ldTip')) $('ldTip').textContent = 'Tip: ' + TIPS[Math.floor(Math.random() * TIPS.length)];
  el.classList.remove('hidden', 'out', 'done'); el.classList.add('zone');
  const bar = el.querySelector('.ldbar u'); if (bar) { bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = ''; }
  ldShownAt = performance.now();
}
export function hideLoading() {
  const el = $('loading'); if (!el) return;
  const wait = Math.max(0, 450 - (performance.now() - ldShownAt));
  ldHideT = setTimeout(() => { el.classList.add('done'); ldHideT = setTimeout(() => { el.classList.add('out'); ldHideT = setTimeout(() => { el.classList.add('hidden'); el.classList.remove('out', 'done', 'zone'); }, 320); }, 160); }, wait);
}
// Shows the loading screen, lets it paint, runs fn (e.g. a synchronous G.loadZone), then fades it out.
export function withLoading(text, fn) {
  showLoading(text);
  return new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => { try { res(fn()); } finally { hideLoading(); } })));
}

// Tag big toasts so level-ups / quest completions get their own banner art.
(() => {
  const t = document.getElementById('toasts'); if (!t || typeof MutationObserver === 'undefined') return;
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
    if (!n.classList?.contains('big')) return;
    const tx = n.textContent || '';
    if (/^Level \d+!/.test(tx)) {
      n.classList.add('lvl');
      const s = G.s; if (s && s.statPoints != null) {
        const a = Math.max(0, (s.statPoints || 0) - ptsSeen.st), b = Math.max(0, (s.skillPoints || 0) - ptsSeen.sk);
        if (a || b) n.insertAdjacentHTML('beforeend', `<div class="lvpts">${a ? `<em>+${a}</em> stat point${a > 1 ? 's' : ''}` : ''}${a && b ? ' · ' : ''}${b ? `<em>+${b}</em> skill point${b > 1 ? 's' : ''}` : ''}</div>`);
        ptsSeen = { st: s.statPoints || 0, sk: s.skillPoints || 0 };
      }
    } else if (/^Quest complete/.test(tx)) n.classList.add('qdone');
  }))).observe(t, { childList: true });
})();

// ================= HERO TRANSFER (move saves between devices/sites) =================
export function transferDialog() {
  G.saveNow?.();
  const chars = G.store.chars || [];
  const code = 'EMBERVALE1:' + btoa(unescape(encodeURIComponent(JSON.stringify(chars))));
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;z-index:90;background:#000b;display:flex;align-items:center;justify-content:center;padding:14px';
  ov.innerHTML = `<div style="width:min(560px,100%);max-height:100%;overflow:auto;background:linear-gradient(#2a1f17,#1a120c);border:1px solid #8a6a3a;border-radius:14px;padding:16px;color:#f3e9d8;font:15px 'Nunito Sans',system-ui,sans-serif">
    <h2 style="font-family:Cinzel,serif;color:#f5d58a;margin:0 0 6px">Transfer heroes</h2>
    <p style="margin:0 0 10px;color:#b9a78e;font-size:14px">Copy this code here, then paste it into <b>Import</b> on the other device or site (for example the GitHub version of the game).</p>
    <b>Export (${chars.length} hero${chars.length === 1 ? '' : 'es'})</b>
    <textarea readonly id="xfOut" style="width:100%;height:90px;margin:6px 0;border-radius:8px;border:1px solid #5a4430;background:#0007;color:#f3e9d8;font:12px monospace;user-select:text;-webkit-user-select:text">${code}</textarea>
    <button class="btn pri" id="xfCopy">Copy code</button> <span id="xfMsg1" style="font-size:13px;color:#6fd86a"></span>
    <hr style="border:0;border-top:1px solid #5a4430;margin:14px 0">
    <b>Import</b>
    <textarea id="xfIn" placeholder="Paste a transfer code here" style="width:100%;height:90px;margin:6px 0;border-radius:8px;border:1px solid #5a4430;background:#0007;color:#f3e9d8;font:12px monospace;user-select:text;-webkit-user-select:text"></textarea>
    <button class="btn pri" id="xfImport">Import heroes</button> <span id="xfMsg2" style="font-size:13px"></span>
    <div style="text-align:right;margin-top:12px"><button class="btn" id="xfClose">Close</button></div></div>`;
  document.body.appendChild(ov);
  const out = ov.querySelector('#xfOut');
  ov.querySelector('#xfCopy').onclick = async () => {
    try { await navigator.clipboard.writeText(code); ov.querySelector('#xfMsg1').textContent = 'Copied!'; }
    catch { out.focus(); out.select(); ov.querySelector('#xfMsg1').textContent = 'Selected: press Ctrl/Cmd+C to copy.'; }
  };
  ov.querySelector('#xfClose').onclick = () => { ov.remove(); if (!G.s) showTitle(); };
  ov.querySelector('#xfImport').onclick = () => {
    const m = ov.querySelector('#xfMsg2');
    try {
      const raw = ov.querySelector('#xfIn').value.trim();
      const flat = raw.replace(/\s+/g, ''); const at = flat.toUpperCase().indexOf('EMBERVALE1:');
      if (at < 0) throw new Error('That is not an Embervale transfer code.');
      let b64 = (flat.slice(at + 11).match(/^[A-Za-z0-9+/=_-]+/) || [''])[0].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const list = JSON.parse(decodeURIComponent(escape(atob(b64))));
      if (!Array.isArray(list)) throw new Error('Code is damaged.');
      let added = 0, updated = 0;
      for (const c of list) {
        if (!c || !c.id || !c.name || !D.CLASSES[c.cls]) continue;
        const i = G.store.chars.findIndex((x) => x.id === c.id);
        if (i < 0) { G.store.chars.push(c); added++; }
        else if ((c.savedAt || 0) >= (G.store.chars[i].savedAt || 0)) { G.store.chars[i] = c; updated++; }
        Net.saveChar(c);
      }
      G.writeStore();
      m.style.color = '#6fd86a'; m.textContent = `Imported: ${added} new, ${updated} updated.`;
    } catch (e) { m.style.color = '#ff7a6a'; m.textContent = e.message || 'Could not read that code.'; }
  };
}

// tag 'Block' floaters (game.js gives them class 'miss')
(() => { const f = document.getElementById('floaters'); if (!f || typeof MutationObserver === 'undefined') return; new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.textContent === 'Block') n.classList?.add('block'); }))).observe(f, { childList: true }); })();

// ================= RAID (Cinder Caldera / Vyrnax) + COMPANIONS =================
// Reads G.raid.state() / G.raid.schedule() / G.companions.* (js/raid.js). Everything hides itself while those are missing.
const ROLE_SK = { guardian: { id: 'role_guardian', name: 'Shield Wall guard' }, lightbinder: { id: 'role_lightbinder', name: 'Heal renew' }, ranger: { id: 'role_ranger', name: 'Aimed shot arrow' }, spellblade: { id: 'role_spellblade', name: 'Arcane blade slash', element: 'arcane' }, bane: { id: 'role_bane', name: 'Greataxe cleave', element: 'fire' } };
const roleIcon = (r, cls = 'sico') => skillIconHtml({ ...(ROLE_SK[r] || { id: 'role_' + r, name: r }), cls: 'cleric' }, cls);
const mmss = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`; };
export function raidCountdown() { // {up, text} for map / portal cards
  try { const S = G.raid?.schedule?.(); if (!S) return null; return S.up ? { up: true, text: 'Vyrnax is awake until slain' } : { up: false, text: `Vyrnax wakes in ${mmss(S.secsToNext)}` }; } catch { return null; }
}
let raidSig = '', partySig = '';
function raidHud() {
  const hud = $('hud'); if (!hud) return;
  let st = null; try { st = G.raid?.state?.(); } catch { st = null; }
  const b = st && st.zone && st.up ? G.raid.boss?.() : null;
  const show = !!b && (st.engaged || Math.hypot(b.pos.x - G.p.pos.x, b.pos.z - G.p.pos.z) < 45);
  let rb = $('raidFrame');
  if (show && !rb) { $('tracker').insertAdjacentHTML('beforebegin', '<div id="raidFrame" class="frame"><div class="rbn"><b id="rbName"></b><span id="rbPhase"></span></div><div class="rbbar"><u id="rbHp"></u><i style="left:70%"></i><i style="left:40%"></i><span id="rbPct"></span></div><div class="rbn sm"><span id="rbInfo"></span><span id="rbGs"></span></div><div id="rbCast" class="hidden"><div class="rbn sm"><span id="rbCastN"></span><span id="rbCastT"></span></div><div class="rbcb"><u id="rbCastU"></u></div></div><div id="rbMeter" class="rbn sm hidden"></div></div>'); rb = $('raidFrame'); raidSig = ''; }
  if (rb) rb.classList.toggle('hidden', !show);
  hud.classList.toggle('raidon', show); hud.classList.toggle('raidtg', show && G.target === b);
  if (show) {
    const sig = `${b.name}|${st.phaseName}|${st.shielded}|${st.pylons}|${st.adds}|${st.gearScore}|${st.recommendedGS}|${st.hardEnrage}`;
    if (sig !== raidSig) {
      raidSig = sig;
      $('rbName').innerHTML = `🐉 ${esc(b.name)} <small class="tlv con-red">Lv ${G.raid.BOSS_LVL || b.lvl}</small>`;
      rb.classList.toggle('p3', st.phase >= 3); rb.classList.toggle('shield', !!st.shielded);
      $('rbInfo').innerHTML = `${st.shielded ? `🛡 Shielded · destroy ${st.pylons} pylon${st.pylons === 1 ? '' : 's'}` : st.flying ? '🦅 In the sky' : ''}${st.adds ? ` · ${st.adds} spawn${st.adds === 1 ? '' : 's'}` : ''}`;
      const low = st.gearScore < st.recommendedGS * 0.8, ok = st.gearScore >= st.recommendedGS;
      $('rbGs').innerHTML = `Gear <b class="${ok ? 'up' : low ? 'down' : ''}">${fmt(st.gearScore)}</b> / rec. ${fmt(st.recommendedGS)}`;
    }
    $('rbPhase').textContent = st.phaseName + (st.engaged ? ` · ${st.hardEnrage ? 'ENRAGED' : 'enrage ' + mmss(st.enrageIn)}` : '');
    $('rbHp').style.width = (st.pct * 100).toFixed(1) + '%'; $('rbPct').textContent = `${(st.pct * 100).toFixed(1)}%  ·  ${fmt(st.hp)}`;
    const c = st.cast; $('rbCast').classList.toggle('hidden', !c);
    const kfmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n | 0));
    const mt = st.meter || [], ms = mt.map((p) => p.n + p.d).join('|'); // MP HOOK: live raid damage meter (server numbers)
    if ($('rbMeter') && ms !== $('rbMeter').dataset.s) { const el = $('rbMeter'); el.dataset.s = ms; el.classList.toggle('hidden', !mt.length); el.innerHTML = `<span>⚔️ ${mt.slice(0, 4).map((p) => `${esc(p.n)} <b>${kfmt(p.d)}</b>${p.h ? ` <small class="up">+${kfmt(p.h)}</small>` : ''}`).join(' · ')}</span>`; }
    if (c) { $('rbCastN').textContent = `${c.icon || ''} ${c.name}`; $('rbCastT').textContent = Math.max(0, c.dur - c.t).toFixed(1) + 's'; $('rbCastU').style.width = Math.min(100, 100 * c.t / c.dur).toFixed(0) + '%'; }
  }
  // party frames
  let L = []; try { L = G.companions?.list?.() || []; } catch { L = []; }
  let pf = $('partyFrames');
  if (L.length && !pf) { $('tracker').insertAdjacentHTML('beforebegin', '<div id="partyFrames"></div>'); pf = $('partyFrames'); partySig = ''; }
  if (pf) {
    pf.classList.toggle('hidden', !L.length);
    const sig = L.map((m) => `${m.role}${m.dead ? 'x' : ''}${m.here ? '' : 'a'}${m.minsLeft}`).join('|');
    if (sig !== partySig) { partySig = sig; pf.innerHTML = L.map((m) => `<div class="pfm ${m.dead ? 'dead' : ''} ${m.here ? '' : 'away'}" data-r="${m.role}"><span class="pfi">${roleIcon(m.role)}</span><div class="pft"><b>${esc(m.name)}</b><small>${esc(m.roleName)}${m.dead ? ' · fallen' : m.here ? '' : ' · waiting'}${m.raid ? '' : ` · ${m.minsLeft}m`}</small><div class="pfb"><u></u></div></div></div>`).join(''); pf.onclick = () => openPanel('raid', { k: 'mercs' }); }
    L.forEach((m) => { const u = pf.querySelector(`[data-r="${m.role}"] u`); if (u) u.style.width = (m.maxHp ? Math.max(0, 100 * m.hp / m.maxHp) : 0).toFixed(0) + '%'; });
  }
  // stack: (portrait) raid frame -> party frames -> tracker
  const narrow = matchMedia('(orientation:portrait) and (max-width:600px)').matches;
  const rh = show && narrow ? rb.offsetHeight + 6 : 0, ph = L.length ? pf.offsetHeight + 6 : 0, k = rh + '|' + ph;
  if (last.rstack !== k) { last.rstack = k; hud.style.setProperty('--rstack', rh + 'px'); hud.style.setProperty('--pstack', (rh + ph) + 'px'); }
}
function pRaid() {
  const a = panelArg || {}, k = a.k || 'mercs', s = G.s, N = a.npc && D.NPCS[a.npc];
  const head = N ? (() => { const por = npcPortrait(a.npc); return `<div class="npcdlg"><div class="npor"><div class="nring">${por ? `<img src="${por}" alt="">` : ''}</div><div class="nplate">${esc(N.name)}<small>${esc(N.title)}</small></div></div><div class="nsay"><p>${esc(N.greet)}</p></div></div>`; })() : '';
  if (k === 'mercs') {
    const C = G.companions; if (!C) { setPanel('Companions', '<p class="soft">Companions are not available yet.</p>'); return; }
    const L = C.list(), R = C.roster(), max = C.CFG?.maxHires?.() ?? 3;
    setPanel(`${gi('honor')} Companions <span class="soft" style="font-size:13px;font-family:'Nunito Sans'">${L.length}/${max}</span>`, `${head}
      <div class="row" style="margin-bottom:8px"><span class="pill gold">${gi('coin')} ${fmt(s.gold)}</span><span class="soft" style="font-size:12px">Hire up to ${max}. They fight at your level${C.CFG?.contractMin ? ` for ${C.CFG.contractMin()} min${G.s.zone === 'caldera' ? ' or one Vyrnax fight' : ''}` : ''}.</span></div>
      <div class="list">${R.map((r) => { const m = L.find((x) => x.role === r.role); return `<div class="li" style="${r.hired ? 'border-color:#5ad84a' : ''}"><div class="ic round">${roleIcon(r.role)}</div><div class="tx"><b>${esc(r.name)}${m ? ` <span class="up" style="font-size:12px">· ${esc(m.name)}${m.dead ? ' (fallen)' : ''}</span>` : ''}</b><small>${esc(r.desc)}</small>${m ? `<small>${m.raid ? 'Contract: this raid' : `${m.minsLeft} min left`}${m.here ? ` · HP ${fmt(m.hp)}/${fmt(m.maxHp)}` : ' · waiting outside'}</small>` : ''}</div>${r.hired ? `<button class="btn sm bad" data-act="mdismiss" data-r="${r.role}">Dismiss</button>` : `<button class="btn sm ${r.ok ? 'pri' : ''}" data-act="mhire" data-r="${r.role}" ${r.ok ? '' : 'disabled'}>${fmt(r.cost)} ${gi('coin')}</button>`}</div>`; }).join('')}</div>
      ${L.some((m) => m.dead) ? '<div class="row" style="margin-top:8px"><button class="btn" data-act="mrevive">Revive fallen companions</button></div>' : ''}
      <p class="soft" style="font-size:12px">A balanced party is a Guardian to hold the boss, a Lightbinder to heal and one damage dealer. Companions wait outside the Warfront.</p>`);
    return;
  }
  if (k === 'vendor') {
    const Rd = G.raid; if (!Rd) { setPanel('Raid Quartermaster', '<p class="soft">Not available yet.</p>'); return; }
    const list = Rd.shop(); G._raidShop = list; const sets = [...new Set(list.map((v) => v.setName))], titles = s.raid?.titles || [];
    setPanel(`🔥 ${N ? esc(N.name) : 'Raid Quartermaster'}`, `${head}
      <div class="row" style="margin-bottom:8px"><span class="pill" style="color:#ffb04a">🔥 <b>${Rd.embers() ?? 0}</b> Raid Embers</span><span class="pill">🐉 ${s.raid?.kills || 0} kills</span></div>
      ${titles.length ? `<div class="row" style="margin-bottom:8px"><span class="aplab">Title</span>${titles.map((t) => `<button class="chip ${s.title === t ? 'sel' : ''}" data-act="raidtitle" data-t="${esc(t)}">${esc(t)}</button>`).join('')}<button class="chip ${s.title ? '' : 'sel'}" data-act="raidtitle" data-t="">None</button></div>` : ''}
      ${sets.map((sn) => `<div class="sect">${esc(sn)}</div><div class="list">${list.filter((v) => v.setName === sn).map((v) => `<div class="li" style="${v.ok ? '' : 'opacity:.7'}"><div class="ic slot r-${v.item.rarity || 'blue'}">${ico(v.item)}${upMark(v.item)}</div><div class="tx"><b style="color:${RAR(v.item.rarity || 'blue').color}">${esc(v.name)}</b><small>Lv ${v.item.lvl} · ${esc(slotName(v.slot))}</small></div><button class="btn sm ${v.ok ? 'pri' : ''}" data-act="raidview" data-id="${esc(v.id)}">${v.cost} 🔥</button></div>`).join('')}</div>`).join('')}
      <p class="soft" style="font-size:12px">Every Vyrnax kill you take part in grants a Raid Ember.</p>`);
    return;
  }
  // loot window
  const LL = a.loot || G.raid?.state?.().lastLoot, last2 = G.raid?.state?.().last, party = (last2?.party || []).slice().sort((x, y) => y.dmg - x.dmg), top = Math.max(1, ...party.map((p) => p.dmg + p.heal + p.tank));
  const row = (l) => l.kind === 'item' ? `<div class="li ${l.rare ? 'rare' : ''}"><div class="ic slot r-${l.item.rarity || 'blue'}">${ico(l.item)}${upMark(l.item)}</div><div class="tx"><b style="color:${RAR(l.item.rarity || 'blue').color}">${esc(itemName(l.item))}</b><small>Lv ${l.item.lvl} · ${esc(slotName(l.item.slot))}${l.rare ? ' · <b style="color:#ffb02a">Signature drop!</b>' : ''}</small></div></div>`
    : `<div class="li"><div class="ic round" style="font-size:22px">${{ gold: glyph('coin'), xp: glyph('xp'), embers: '🔥', mount: glyph('mount'), title: '🏆' }[l.kind] || '✦'}</div><div class="tx"><b>${l.kind === 'gold' ? `${fmt(l.n)} gold` : l.kind === 'xp' ? `${fmt(l.n)} XP` : l.kind === 'embers' ? `${l.n || 1} Raid Ember` : l.kind === 'mount' ? `Mount: ${esc(l.name)}` : `Title: ${esc(l.name)}`}</b></div></div>`;
  setPanel(`🐉 Vyrnax's Hoard`, `<div class="lootwin"><div class="prt" style="font-size:24px">Emberwyrm slain</div>
    <p class="soft" style="margin:2px 0 10px">${LL ? `Kill time ${mmss(LL.secs)} · your contribution ${LL.eligible?.pct ?? 0}%${LL.eligible?.ok === false ? ' · <span class="down">below the 3% needed for loot</span>' : ''}` : 'No kill recorded yet.'}</p></div>
    <div class="list">${(LL?.loot || []).map(row).join('') || '<p class="soft">Nothing this time.</p>'}</div>
    ${party.length ? `<div class="sect">Party</div>${party.map((p) => `<div class="dmrow"><span>${esc(p.name || p.role || 'Hero')}</span><div class="dmbar"><u style="width:${(100 * p.dmg / top).toFixed(0)}%"></u><i style="width:${(100 * p.heal / top).toFixed(0)}%"></i></div><b>${fmt(p.dmg)}${p.heal ? ` <small class="up">+${fmt(p.heal)}</small>` : ''}</b></div>`).join('')}<p class="soft" style="font-size:11px;margin:4px 0 0"><span style="color:#ff8a4a">■</span> damage <span class="up">■</span> healing</p>` : ''}
    <div class="row" style="margin-top:10px;justify-content:center"><button class="btn pri" data-act="bagopen">Open bag</button></div>`);
}
G.raidUiReady = true;
G.onRaidPanel = (kind, id) => { if (!G.s) return false; openPanel('raid', { k: kind === 'vendor' ? 'vendor' : 'mercs', npc: id }); return true; };
G.onRaidLoot = (L) => { if (!G.s) return false; setTimeout(() => openPanel('raid', { k: 'loot', loot: L }), 1800); return true; };
G.onCompanions = () => { partySig = ''; if (panelKind === 'raid') renderPanel(); };
