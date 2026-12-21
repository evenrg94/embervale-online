// Live multiplayer UI: chat panel (Zone / World / Party / Whisper), party frames, invite prompts, player menu + inspect,
// online/offline indicator. Only mounted when multiplayer is enabled (js/mp.js); otherwise nothing here runs.
import { state as G } from './items.js';
import * as D from './data.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CH = { z: 'Zone', w: 'World', p: 'Party', wh: 'Whisper', s: 'System' };
const TABS = ['z', 'w', 'p', 'wh'];
const BLOCK_KEY = 'embervale_mp_block';
let A = null, open = false, tab = 'z', unread = 0, unreadWh = false, lastWh = '', mounted = false, myId = 0, party = null, sheet = null;
const msgs = [];
if (typeof window !== 'undefined') window.__MPchat = msgs; // tests / debugging
let blocked = new Set(); try { blocked = new Set(JSON.parse(localStorage.getItem(BLOCK_KEY) || '[]')); } catch {}
const saveBlocked = () => { try { localStorage.setItem(BLOCK_KEY, JSON.stringify([...blocked])); } catch {} };
export const isBlocked = (n) => blocked.has(String(n || '').toLowerCase());

const CSS = `
#mpChatBtn{position:absolute;left:calc(160px + var(--sa-l));bottom:calc(20px + var(--sa-b));width:44px;height:44px;border-radius:50%;z-index:12;display:grid;place-items:center;font-size:20px;
  background:radial-gradient(circle at 50% 35%,#5a3a24,#160e08) padding-box,var(--goldc,linear-gradient(#ffe8a8,#8a5216)) border-box;border:2px solid transparent;box-shadow:0 0 0 1.5px #000,0 3px 10px #000c;color:#fff;cursor:pointer;touch-action:manipulation}
#mpChatBtn .bd{position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;padding:0 4px;border-radius:9px;background:#d8322a;color:#fff;font:800 11px/18px system-ui;text-align:center;box-shadow:0 1px 3px #000}
#mpChatBtn .bd.wh{background:#c84aa8}
#mpChatBtn .dot{position:absolute;bottom:0;right:0;width:11px;height:11px;border-radius:50%;border:2px solid #160e08;background:#777}
#mpChatBtn.on .dot{background:#4ad86a}#mpChatBtn.connecting .dot{background:#e0b25a}
#mpOff{position:absolute;left:calc(208px + var(--sa-l));bottom:calc(32px + var(--sa-b));z-index:12;font:700 10px system-ui;color:#cdb;background:#1a110bc0;border:1px solid #5a4a3a;border-radius:8px;padding:2px 6px;pointer-events:none}
#mpChat{position:absolute;left:calc(160px + var(--sa-l));bottom:calc(72px + var(--sa-b));width:min(400px,60vw);height:min(280px,46vh);z-index:13;display:flex;flex-direction:column;
  background:#140d08e8;border:1px solid #6a4a2a;border-radius:10px;box-shadow:0 6px 20px #000c;color:#f0e6d0;font:13px/1.35 "Nunito Sans",system-ui,sans-serif;touch-action:manipulation}
#mpChat.hidden,#mpChatBtn.hidden,#mpOff.hidden,#mpParty.hidden{display:none}
#mpChat .tabs{display:flex;gap:2px;padding:4px 4px 0;align-items:center}
#mpChat .tabs button{flex:1;min-width:0;padding:6px 2px;border:0;border-radius:7px 7px 0 0;background:#2a1c12;color:#cdb;font:700 12px system-ui;cursor:pointer;position:relative}
#mpChat .tabs button.on{background:#4a3018;color:#ffe8b0}
#mpChat .tabs button i{font-style:normal;position:absolute;top:1px;right:3px;width:7px;height:7px;border-radius:50%;background:#d8322a}
#mpChat .tabs .x{flex:0 0 34px;background:none;font-size:16px}
#mpChat .info{font-size:10.5px;color:#a99;padding:2px 8px 0}
#mpChat .list{flex:1;overflow-y:auto;padding:4px 8px;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;user-select:text;-webkit-user-select:text}
#mpChat .list div{margin:1px 0;word-wrap:break-word}
#mpChat .list b{cursor:pointer}
#mpChat .row{display:flex;gap:4px;padding:5px}
#mpChat input{flex:1;min-width:0;font-size:16px;padding:7px 9px;border-radius:7px;border:1px solid #6a4a2a;background:#0c0805;color:#fff}
#mpChat .row button{padding:0 12px;border-radius:7px;border:1px solid #8a6a3a;background:#5a3a18;color:#ffe8b0;font-weight:800}
.mpc-z{color:#efe6d2}.mpc-w{color:#ffcf7a}.mpc-p{color:#7dd8ff}.mpc-wh{color:#ff9ad8}.mpc-s{color:#ffd54f;font-style:italic}
#log .mpl{opacity:.95}
#mpParty{position:absolute;left:calc(8px + var(--sa-l));top:44vh;width:200px;z-index:11;font:12px system-ui;color:#f0e6d0;touch-action:manipulation}
#mpParty .hd{display:flex;align-items:center;gap:6px;font:800 10.5px Cinzel,serif;color:#e0b25a;letter-spacing:.05em;text-transform:uppercase;padding:0 2px 2px;text-shadow:0 1px 2px #000}
#mpParty .hd button{margin-left:auto;border:1px solid #6a4a2a;background:#2a1c12d0;color:#ffb0a0;border-radius:6px;font:700 10px system-ui;padding:2px 6px}
#mpParty .pm{display:grid;grid-template-columns:20px 1fr;gap:0 5px;align-items:center;margin:0 0 3px;padding:3px 6px;border-radius:8px;background:linear-gradient(90deg,#1a110bd8,#1a110b70);border-left:2px solid #7dd8ff;cursor:pointer}
#mpParty .pm.off{opacity:.5}
#mpParty .pm .ic{grid-row:span 2;font-size:15px;text-align:center}
#mpParty .pm .nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:700;text-shadow:0 1px 2px #000}
#mpParty .pm .nm small{font-weight:600;color:#cdb}
#mpParty .hpb{height:7px;border-radius:4px;background:#3a0c0a;overflow:hidden;box-shadow:inset 0 0 0 1px #000}
#mpParty .hpb span{display:block;height:100%;background:linear-gradient(#ff6a5a,#b8201a)}
#mpParty .zn{grid-column:2;font-size:9.5px;color:#d8b890}
.mpCard{position:fixed;left:50%;transform:translateX(-50%);top:calc(120px + var(--sa-t));z-index:40;width:min(340px,92vw);padding:10px 12px;border-radius:12px;background:#1a110bf2;border:1px solid #c8a050;box-shadow:0 8px 24px #000c;color:#f0e6d0;font:14px system-ui;text-align:center}
.mpCard .bt{display:flex;gap:8px;justify-content:center;margin-top:8px}
.mpCard button,.mpSheet button{padding:9px 14px;border-radius:9px;border:1px solid #8a6a3a;background:#3a2614;color:#ffe8b0;font:700 14px system-ui;cursor:pointer;touch-action:manipulation}
.mpCard button.pri,.mpSheet button.pri{background:#6a4a18;border-color:#e0b25a}
.mpSheet{position:fixed;inset:0;z-index:45;background:#0008;display:flex;align-items:center;justify-content:center}
.mpSheet .in{width:min(330px,92vw);max-height:88vh;overflow:auto;padding:14px;border-radius:14px;background:#1a110bf5;border:1px solid #c8a050;color:#f0e6d0;font:14px system-ui;box-shadow:0 10px 30px #000}
.mpSheet h3{margin:0 0 2px;font:800 17px Cinzel,serif;color:#ffe8b0}
.mpSheet .sub{color:#cdb;font-size:12px;margin-bottom:10px}
.mpSheet .g{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.mpSheet .g button{width:100%}
.mpSheet .fig{display:block;margin:0 auto 6px;max-height:240px}
.mpSheet table{width:100%;font-size:12.5px;border-collapse:collapse}.mpSheet td{padding:3px 4px;border-bottom:1px solid #3a2a1a}.mpSheet td:first-child{color:#cdb}
@media (orientation:portrait) and (max-width:600px){
  #mpChatBtn{left:calc(10px + var(--sa-l));bottom:calc(150px + var(--sa-b));width:40px;height:40px;font-size:18px}
  #mpOff{left:calc(54px + var(--sa-l));bottom:calc(162px + var(--sa-b))}
  #mpChat{left:calc(6px + var(--sa-l));right:calc(6px + var(--sa-r,0px));width:auto;bottom:calc(196px + var(--sa-b));height:min(40vh,330px)}
  #mpParty{left:auto;right:calc(4px + var(--sa-r,0px));top:calc(226px + var(--sa-t));width:128px}
  #mpParty .pm{padding:2px 5px;grid-template-columns:16px 1fr}
  #mpParty .pm .ic{font-size:12px}
  #log{bottom:calc(196px + var(--sa-b))}
}
@media (max-height:430px) and (orientation:landscape){
  #mpChatBtn{left:calc(132px + var(--sa-l));bottom:calc(10px + var(--sa-b));width:38px;height:38px;font-size:17px}
  #mpOff{left:calc(174px + var(--sa-l));bottom:calc(20px + var(--sa-b))}
  #mpChat{left:28vw;width:44vw;top:calc(6px + var(--sa-t));bottom:calc(54px + var(--sa-b));height:auto}
  #mpParty{top:calc(178px + var(--sa-t));width:160px}
}`;

const iconOf = (c) => D.CLASSES[c]?.icon || '⚔️';
const clsName = (c) => D.CLASSES[c]?.name || c;
const zoneName = (z) => D.ZONES[z]?.name || z;

export function mount(api) {
  A = api; if (mounted) return; mounted = true;
  const st = document.createElement('style'); st.id = 'mpCss'; st.textContent = CSS; document.head.appendChild(st);
  const hud = $('hud') || document.body;
  hud.insertAdjacentHTML('beforeend', `
    <button id="mpChatBtn" class="hidden" aria-label="Chat" title="Chat (Enter)">💬<span class="dot"></span></button>
    <div id="mpOff" class="hidden">offline</div>
    <div id="mpParty" class="hidden" aria-label="Party"></div>
    <div id="mpChat" class="hidden" role="dialog" aria-label="Chat">
      <div class="tabs">${TABS.map((t) => `<button data-tab="${t}">${CH[t]}</button>`).join('')}<button class="x" aria-label="Close chat">✕</button></div>
      <div class="info" id="mpInfo"></div>
      <div class="list" id="mpList" aria-live="polite"></div>
      <form class="row" id="mpForm" autocomplete="off"><input id="mpIn" maxlength="200" enterkeyhint="send" placeholder="Say something…  /help"><button type="submit">Send</button></form>
    </div>`);
  // keep taps on the MP UI from reaching the joystick / camera
  for (const id of ['mpChatBtn', 'mpChat', 'mpParty']) for (const ev of ['pointerdown', 'touchstart']) $(id).addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  $('mpChatBtn').onclick = () => toggle();
  $('mpChat').querySelector('.x').onclick = () => toggle(false);
  $('mpChat').querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));
  $('mpForm').onsubmit = (e) => { e.preventDefault(); const v = $('mpIn').value; $('mpIn').value = ''; submit(v); if (matchMedia('(pointer:coarse)').matches) $('mpIn').blur(); };
  $('mpList').onclick = (e) => { const b = e.target.closest('b[data-n]'); if (b) { setTab('wh'); lastWh = b.dataset.n; renderInfo(); $('mpIn').focus(); } };
  addEventListener('keydown', (e) => {
    if (!G.running || !mounted || $('mpChatBtn').classList.contains('hidden')) return;
    const inInput = e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA';
    if (e.key === 'Escape' && open && e.target.id === 'mpIn') { toggle(false); $('mpIn').blur(); return; }
    if (inInput || !$('panel')?.classList.contains('hidden')) return;
    if (e.key === 'Enter' || e.key === '/') { e.preventDefault(); toggle(true); if (e.key === '/') $('mpIn').value = '/'; $('mpIn').focus(); }
  });
  // phone keyboard: lift the panel above it
  const vv = window.visualViewport;
  if (vv) { const fit = () => { const c = $('mpChat'); if (!c) return; const kb = Math.max(0, innerHeight - vv.height - vv.offsetTop); c.style.bottom = kb > 80 && document.activeElement === $('mpIn') ? `${kb + 6}px` : ''; }; vv.addEventListener('resize', fit); $('mpIn').addEventListener('focus', () => setTimeout(fit, 300)); $('mpIn').addEventListener('blur', () => setTimeout(fit, 100)); }
  setTab('z');
}
export function show(on) {
  if (!mounted) return;
  $('mpChatBtn').classList.toggle('hidden', !on);
  if (!on) { toggle(false); $('mpOff').classList.add('hidden'); $('mpParty').classList.add('hidden'); closeSheet(); }
}
function toggle(v = !open) {
  open = v; $('mpChat').classList.toggle('hidden', !open);
  if (open) { unread = 0; unreadWh = false; renderBadge(); renderList(); }
}
function setTab(t) {
  tab = t; $('mpChat').querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  $('mpIn').placeholder = t === 'wh' ? (lastWh ? `Whisper to ${lastWh}…` : '/w name message') : t === 'p' ? 'Party chat…' : t === 'w' ? 'World chat (everyone online)…' : 'Say to this zone…   /help';
  renderTabDots(); renderList(); renderInfo();
}
const seenTab = {}; // per tab: last message count seen
function renderTabDots() { const counts = countBy(); $('mpChat').querySelectorAll('[data-tab]').forEach((b) => { const t = b.dataset.tab; if (t === tab) seenTab[t] = counts[t]; const n = (counts[t] || 0) - (seenTab[t] || 0); b.innerHTML = `${CH[t]}${n > 0 ? '<i></i>' : ''}`; }); }
function countBy() { const c = {}; for (const m of msgs) for (const t of tabsFor(m)) c[t] = (c[t] || 0) + 1; return c; }
function tabsFor(m) { return m.ch === 's' ? ['z', 'w', 'p'] : [m.ch]; }
function renderInfo() {
  const on = A?.online || 0;
  $('mpInfo').textContent = A?.status === 'online' ? `● ${on} online${tab === 'wh' && lastWh ? ` · whispering ${lastWh}` : ''}${tab === 'p' && !party ? ' · not in a party (tap a player → Invite)' : ''}` : '○ offline: chat returns when the connection is back';
}
function line(m) {
  const t = new Date(m.ts || Date.now()), hh = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  if (m.ch === 's') return `<div class="mpc-s">${esc(m.m)}</div>`;
  const tag = m.ch === 'wh' ? (m.to ? `To <b data-n="${esc(m.to)}">${esc(m.to)}</b>` : `From <b data-n="${esc(m.f)}">${esc(m.f)}</b>`) : `<b data-n="${esc(m.f)}">${esc(m.f)}</b>`;
  return `<div class="mpc-${m.ch}" title="${hh}">${m.ch !== tab ? `[${CH[m.ch]}] ` : ''}${tag}: ${esc(m.m)}</div>`;
}
function renderList() {
  if (!open) return;
  const L = $('mpList'), atBottom = L.scrollHeight - L.scrollTop - L.clientHeight < 30;
  L.innerHTML = msgs.filter((m) => tabsFor(m).includes(tab)).slice(-80).map(line).join('') || `<div class="mpc-s" style="opacity:.7">No messages yet.</div>`;
  if (atBottom || true) L.scrollTop = L.scrollHeight;
  renderTabDots(); renderInfo();
}
function renderBadge() {
  const b = $('mpChatBtn'); let bd = b.querySelector('.bd');
  if (!unread) { bd?.remove(); return; }
  if (!bd) { bd = document.createElement('span'); bd.className = 'bd'; b.appendChild(bd); }
  bd.textContent = unread > 99 ? '99+' : unread; bd.classList.toggle('wh', unreadWh);
}
function push(m, quiet) {
  if (m.f && isBlocked(m.f) && m.ch !== 's') return;
  msgs.push(m); if (msgs.length > 200) msgs.splice(0, msgs.length - 200);
  if (m.ch === 'wh' && !m.to && m.f) lastWh = m.f;
  if (quiet) return;
  if (!open && m.fi !== myId) { if (m.ch !== 's' || /invite|joined|left|leads|removed|muted|restart/i.test(m.m)) { unread++; if (m.ch === 'wh') unreadWh = true; renderBadge(); } }
  if (open) renderList(); else renderTabDots();
  // the collapsed feed: chat lines also scroll by in the game log
  if (!open && G.log) G.log(`<span class="mpl mpc-${m.ch}">${m.ch === 's' ? '' : `[${CH[m.ch]}] `}${m.f ? `<b>${esc(m.f)}</b>: ` : ''}${esc(m.m)}</span>`);
}
export function onChat(m) { push(m); }
export function onHist(ch, list) {
  // history replaces what we had for that channel (zone history on every zone change)
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].ch === ch && ch !== 's') msgs.splice(i, 1);
  for (const m of list) push({ ...m, ch: m.ch || ch }, true);
  msgs.sort((a, b) => (a.ts || 0) - (b.ts || 0));
  renderList(); renderTabDots();
}
export function onError(m) { push({ ch: 's', m: m.m || 'Not sent.', ts: Date.now() }); }
export function onStatus(st, why, n) {
  if (!mounted) return;
  const b = $('mpChatBtn'); b.classList.toggle('on', st === 'online'); b.classList.toggle('connecting', st === 'connecting');
  b.title = st === 'online' ? `Chat · ${n} online` : st === 'connecting' ? 'Connecting…' : `Offline${why ? ': ' + why : ''}`;
  const off = $('mpOff'); off.classList.toggle('hidden', st === 'online' || st === 'off' || b.classList.contains('hidden'));
  off.textContent = st === 'connecting' ? 'connecting…' : 'offline'; off.title = why || '';
  if (why && st !== 'connecting') push({ ch: 's', m: why, ts: Date.now() }, true);
  renderInfo();
}
export function onRoster() {}

// ---------------------------------------------------------------- commands
function submit(v) {
  v = String(v || '').trim(); if (!v) return;
  if (v[0] !== '/') return say(tab, v);
  const [cmd0, ...rest] = v.slice(1).split(' '); const cmd = cmd0.toLowerCase(), arg = rest.join(' ').trim();
  const nameAnd = () => { const [n, ...r] = arg.split(' '); return [n, r.join(' ').trim()]; };
  switch (cmd) {
    case 'w': case 'whisper': case 't': case 'tell': case 'msg': { const [n, msg] = nameAnd(); if (!n) return hint('Usage: /w name message'); lastWh = n; setTab('wh'); if (msg) A.chat('wh', msg, n); return; }
    case 'r': case 'reply': if (!lastWh) return hint('Nobody to reply to yet.'); setTab('wh'); return void (arg && A.chat('wh', arg, lastWh));
    case 'p': case 'party': setTab('p'); return void (arg && say('p', arg));
    case 'z': case 's': case 'say': case 'zone': setTab('z'); return void (arg && say('z', arg));
    case '1': case 'world': case 'g': setTab('w'); return void (arg && say('w', arg));
    case 'invite': case 'inv': if (!arg) return hint('Usage: /invite name'); return void A.invite(arg);
    case 'leave': return void A.leave();
    case 'kick': { const m = memberByName(arg); if (!m) return hint(`${arg || 'That player'} is not in your party.`); return void A.kick(m.id); }
    case 'lead': case 'leader': { const m = memberByName(arg); if (!m) return hint(`${arg || 'That player'} is not in your party.`); return void A.lead(m.id); }
    case 'follow': { const R = A.findByName(arg); if (!R) return hint(`${arg || 'That player'} is not nearby.`); A.follow(R); return hint(`Following ${R.name}. Move to stop.`); }
    case 'block': if (!arg) return hint('Usage: /block name'); block(arg, true); return;
    case 'unblock': if (!arg) return hint(`Blocked: ${[...blocked].join(', ') || 'nobody'}`); block(arg, false); return;
    case 'who': { const n = [...A.remotes.values()].map((R) => `${R.name} (${R.lvl})`); return hint(n.length ? `Nearby: ${n.join(', ')}` : 'Nobody nearby.'); }
    case 'help': case '?': return hint('/w name msg · /r msg · /p msg · /z msg · /world msg · /invite name · /leave · /kick name · /lead name · /follow name · /block name · /unblock name · /who');
    default: return hint(`Unknown command /${cmd}. Try /help`);
  }
}
function say(ch, text) {
  if (A.status !== 'online') return hint('Offline: message not sent.');
  if (ch === 'wh') { if (!lastWh) return hint('Whisper: /w name message (or tap a name)'); return void A.chat('wh', text, lastWh); }
  if (ch === 'p' && !party) return hint('You are not in a party.');
  A.chat(ch, text);
}
const hint = (m) => push({ ch: 's', m, ts: Date.now() });
const memberByName = (n) => party?.m.find((x) => x.n.toLowerCase() === String(n || '').toLowerCase() && x.id !== myId);
function block(n, on) { const k = String(n).toLowerCase(); if (on) blocked.add(k); else blocked.delete(k); saveBlocked(); hint(on ? `${n} is blocked: you won't see their chat or invites.` : `${n} is unblocked.`); }

// ---------------------------------------------------------------- party
export function onParty(p, me) {
  if (me) myId = me;
  party = p; const el = $('mpParty'); if (!el) return;
  if (!p) { el.classList.add('hidden'); el.innerHTML = ''; renderInfo(); return; }
  const lead = p.ld === myId, others = p.m.filter((m) => m.id !== myId);
  el.classList.remove('hidden');
  el.innerHTML = `<div class="hd">Party ${p.m.length}/4${lead ? ' ♛' : ''}<button data-leave>Leave</button></div>` + others.map((m) => `
    <div class="pm${m.on ? '' : ' off'}" data-id="${m.id}"><span class="ic">${iconOf(m.c)}</span>
      <div class="nm">${m.ld ? '♛ ' : ''}${esc(m.n)} <small>${m.l}</small></div>
      <div class="hpb"><span style="width:${m.on ? m.hp : 0}%"></span></div>
      ${!m.on ? '<div class="zn">offline</div>' : m.z !== G.s?.zone ? `<div class="zn">${esc(zoneName(m.z))}</div>` : ''}</div>`).join('');
  el.querySelector('[data-leave]').onclick = () => A.leave();
  el.querySelectorAll('.pm').forEach((r) => (r.onclick = () => { const m = p.m.find((x) => x.id === +r.dataset.id); if (m) memberMenu(m); }));
  renderInfo();
}
export function onInvite(m) {
  if (isBlocked(m.f)) { A.decline(m.fi); return; }
  const c = document.createElement('div'); c.className = 'mpCard'; c.setAttribute('role', 'alertdialog');
  c.innerHTML = `<div>${iconOf(m.c)} <b>${esc(m.f)}</b> <small>(Lv ${m.l} ${esc(clsName(m.c))})</small><br>invites you to a party</div><div class="bt"><button class="pri" data-a>Accept</button><button data-d>Decline</button></div>`;
  document.body.appendChild(c);
  const done = () => { clearTimeout(t); c.remove(); };
  const t = setTimeout(done, 60e3);
  c.querySelector('[data-a]').onclick = () => { A.accept(m.fi); done(); };
  c.querySelector('[data-d]').onclick = () => { A.decline(m.fi); done(); };
  push({ ch: 's', m: `${m.f} invited you to a party.`, ts: Date.now() }, true);
}

// ---------------------------------------------------------------- player menu / inspect
function closeSheet() { sheet?.remove(); sheet = null; }
function openSheet(html, bind) {
  closeSheet(); sheet = document.createElement('div'); sheet.className = 'mpSheet'; sheet.innerHTML = `<div class="in" role="dialog">${html}</div>`;
  sheet.onclick = (e) => { if (e.target === sheet) closeSheet(); };
  for (const ev of ['pointerdown', 'touchstart']) sheet.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  document.body.appendChild(sheet); bind(sheet);
}
export function playerMenu(R) {
  const inP = party?.m.some((x) => x.id === R.id), lead = party && party.ld === myId, bl = isBlocked(R.name);
  openSheet(`<h3>${iconOf(R.cls)} ${esc(R.name)}</h3><div class="sub">Level ${R.lvl} ${esc(clsName(R.cls))}${inP ? ' · in your party' : ''}</div>
    <div class="g"><button class="pri" data-a="wh">💬 Whisper</button>${inP ? '' : '<button data-a="inv">➕ Invite</button>'}
    <button data-a="insp">🔍 Inspect</button><button data-a="fol">👣 Follow</button>
    ${inP && lead ? '<button data-a="lead">♛ Make leader</button><button data-a="kick">✖ Remove</button>' : ''}
    <button data-a="blk">${bl ? '✅ Unblock' : '⛔ Block'}</button><button data-a="x">Close</button></div>`, (s) => {
    s.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => {
      const a = b.dataset.a; closeSheet();
      if (a === 'wh') { lastWh = R.name; toggle(true); setTab('wh'); $('mpIn').focus(); }
      if (a === 'inv') A.invite(R.name);
      if (a === 'insp') inspect(R);
      if (a === 'fol') { A.follow(R); G.toast?.(`Following ${esc(R.name)}. Move to stop.`); }
      if (a === 'lead') A.lead(R.id);
      if (a === 'kick') A.kick(R.id);
      if (a === 'blk') block(R.name, !bl);
    }));
  });
}
function memberMenu(m) {
  const lead = party && party.ld === myId, R = A.remotes.get(m.id);
  openSheet(`<h3>${iconOf(m.c)} ${esc(m.n)}</h3><div class="sub">Level ${m.l} ${esc(clsName(m.c))} · ${m.on ? esc(zoneName(m.z)) : 'offline'} · HP ${m.hp}%</div>
    <div class="g"><button class="pri" data-a="wh">💬 Whisper</button>${R ? '<button data-a="fol">👣 Follow</button><button data-a="insp">🔍 Inspect</button>' : ''}
    ${lead ? '<button data-a="lead">♛ Make leader</button><button data-a="kick">✖ Remove</button>' : ''}<button data-a="x">Close</button></div>`, (s) => {
    s.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => {
      const a = b.dataset.a; closeSheet();
      if (a === 'wh') { lastWh = m.n; toggle(true); setTab('wh'); $('mpIn').focus(); }
      if (a === 'fol' && R) A.follow(R);
      if (a === 'insp' && R) inspect(R);
      if (a === 'lead') A.lead(m.id);
      if (a === 'kick') A.kick(m.id);
    }));
  });
}
const WT = { sword_shield: 'Sword & shield', greataxe: 'Greataxe', hammer: 'Hammer', mace: 'Mace', bow: 'Bow', crossbow: 'Crossbow', staff: 'Staff', wand: 'Wand' };
const RAR = { white: 'Normal', green: 'Fine', blue: 'Rare', orange: 'Raid' };
function inspect(R) {
  const g = R.look?.gear || {};
  let fig = ''; try { fig = A.snapshot({ ...R.look, outline: true }, 'full', 150, 280) || ''; } catch {}
  const row = (k, lab) => { const it = g[k]; if (!it) return `<tr><td>${lab}</td><td style="opacity:.6">—</td></tr>`; const bits = [k === 'weapon' ? (WT[it.wtype] || WT[R.look.wtype] || '') : '', it.lvl ? `Lv ${it.lvl}` : '', RAR[it.rarity] || '', typeof it.set === 'string' && /^pvp/.test(it.set) ? 'PvP set' : typeof it.set === 'number' && it.set >= 0 ? 'Set' : '', it.unique ? 'Unique' : '', it.plus ? `+${it.plus}` : ''].filter(Boolean); return `<tr><td>${lab}</td><td>${esc(bits.join(' · ') || 'equipped')}</td></tr>`; };
  openSheet(`<h3>${iconOf(R.cls)} ${esc(R.name)}</h3><div class="sub">Level ${R.lvl} ${esc(clsName(R.cls))}${R.promo ? ' · promoted' : ''}</div>
    ${fig ? `<img class="fig" src="${fig}" alt="">` : ''}
    <table>${row('weapon', 'Weapon')}${row('offhand', 'Off-hand')}${row('helmet', 'Helmet')}${row('top', 'Chest')}${row('pants', 'Legs')}${row('boots', 'Boots')}${row('necklace', 'Necklace')}${row('earring', 'Earring')}</table>
    <div class="bt" style="display:flex;justify-content:center;margin-top:10px"><button data-a="x">Close</button></div>`, (s) => { s.querySelector('[data-a]').onclick = closeSheet; });
}
