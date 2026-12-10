// Embervale Online — HUD, panels, NPC services, title screen.
import * as D from './data.js';
import { state as G, genItem, jewelFrom, mkCons, itemValue, itemIcon, itemName, computeStats, canEquip, eqSlotFor, gearScore, setInfo, isAcc, clamp, pick } from './items.js';
import { Net } from './net.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString();
const pct = (v) => (Math.round(v * 10) / 10) + '%';

// ================= HUD =================
let last = {};
export function initHud() {
  const s = G.s, C = D.CLASSES[s.cls];
  $('meIcon').textContent = C.icon; $('meName').textContent = s.name;
  document.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => openPanel(b.dataset.open); });
  $('pClose').onclick = closePanel;
  $('panel').onclick = (e) => { if (e.target.id === 'panel') closePanel(); };
  renderSkillBar(); renderTracker(); renderBuffs(); last = {};
}
export function onZone() { $('zoneName').textContent = G.Z.name; renderTracker(); }
export function updateHud() {
  const p = G.p, s = G.s; if (!p) return;
  const set = (id, prop, v) => { if (last[id + prop] !== v) { last[id + prop] = v; if (prop === 'w') $(id).style.width = v; else $(id).textContent = v; } };
  set('hpU', 'w', (p.hp / p.maxHp * 100).toFixed(1) + '%'); set('hpT', 't', `${fmt(p.hp)} / ${fmt(p.maxHp)}`);
  set('mpU', 'w', (p.mp / p.maxMp * 100).toFixed(1) + '%'); set('mpT', 't', `${fmt(p.mp)} / ${fmt(p.maxMp)}`);
  set('meLv', 't', s.level);
  const need = D.xpToNext(s.level);
  set('xpU', 'w', s.level >= D.LEVEL_CAP ? '100%' : (s.xp / need * 100).toFixed(2) + '%');
  set('xptext', 't', s.level >= D.LEVEL_CAP ? 'MAX LEVEL' : `Lv ${s.level} · ${fmt(s.xp)} / ${fmt(need)} XP (${(s.xp / need * 100).toFixed(1)}%)`);
  // target
  const t = G.target;
  if (t && !t.dead) {
    $('target').classList.remove('hidden'); $('target').classList.toggle('boss', !!t.boss);
    set('tgName', 't', `${t.name} · Lv ${t.lvl}`);
    set('tgU', 'w', (t.hp / t.maxHp * 100).toFixed(1) + '%'); set('tgT', 't', `${fmt(Math.max(0, t.hp))} / ${fmt(t.maxHp)}`);
  } else $('target').classList.add('hidden');
  // skills cooldown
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
export function renderSkillBar() {
  if (!G.skills) return;
  for (let i = 0; i < 5; i++) {
    const el = $('sk' + i), sk = G.skills[i];
    if (!sk) { el.classList.add('hidden'); continue; }
    el.classList.remove('hidden');
    el.classList.toggle('lock', sk.locked);
    el.innerHTML = `${sk.locked ? '🔒' : sk.icon}<span class="cd"></span><span class="cdt"></span><span class="key">${sk.locked ? 'Lv' + sk.lvl : i + 1}</span>`;
    el.setAttribute('aria-label', sk.name);
  }
  $('potH').innerHTML = `🧪<span class="q" id="potHq">0</span>`; $('potM').innerHTML = `🫙<span class="q" id="potMq">0</span>`;
  last = {};
}
export function renderBuffs() { $('buffs').innerHTML = G.buffs.map((b) => `<i title="${esc(b.name)}">${b.icon}</i>`).join(''); }
export function renderTracker() {
  const s = G.s; if (!s) return;
  const ids = Object.keys(s.quests.active).sort((a, b) => (D.QUESTS[b].main ? 1 : 0) - (D.QUESTS[a].main ? 1 : 0)).slice(0, 3);
  const el = $('tracker');
  if (!ids.length) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.innerHTML = ids.map((id) => {
    const q = D.QUESTS[id], ready = G.questReady(id);
    return `<div class="q"><b>${q.main ? '★ ' : ''}${esc(q.name)}</b>${ready ? `<div class="ok">✔ Return to ${esc(D.NPCS[G.questTurnInNpc(id)].name)}</div>` : q.obj.map((o, i) => { const t = G.objText(id, i); return `<div class="${t.done ? 'ok' : ''}">· ${esc(t.t)}${t.simple ? '' : ` ${t.p}/${t.n}`}</div>`; }).join('')}</div>`;
  }).join('');
  el.onclick = () => openPanel('quests');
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
export function closePanel() { panelKind = null; sub = null; $('panel').classList.add('hidden'); G.saveNow?.(); }
function setPanel(title, html, tabs) {
  $('pTitle').innerHTML = title; $('pBody').innerHTML = html;
  const tb = $('pTabs');
  if (tabs) { tb.classList.remove('hidden'); tb.innerHTML = tabs.map(([k, l]) => `<button class="tab ${k === panelTab ? 'on' : ''}" data-tab="${k}">${l}</button>`).join(''); tb.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { panelTab = b.dataset.tab; sub = null; renderPanel(); }; }); }
  else tb.classList.add('hidden');
  $('pBody').querySelectorAll('[data-act]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); act(b.dataset.act, b.dataset); }; });
}
function renderPanel() {
  if (!panelKind) return;
  if (sub) return renderItemView();
  const body = $('pBody'), sc = body.scrollTop;
  ({ char: pChar, bag: pBag, skills: pSkills, quests: pQuests, map: pMap, sys: pSys, npc: pNpc })[panelKind]();
  body.scrollTop = sc;
}
const slotTile = (it, act, data = '', extra = '') => {
  if (!it) return `<button class="slot empty" data-act="${act}" ${data}>${extra}</button>`;
  const bad = it.type === 'gear' && !canEquip(it, G.s);
  return `<button class="slot r-${it.rarity || 'white'} ${bad ? 'bad' : ''}" data-act="${act}" ${data} aria-label="${esc(itemName(it))}">${itemIcon(it)}${it.plus ? `<span class="pl">+${it.plus}</span>` : ''}${it.qty > 1 ? `<span class="qt">${it.qty}</span>` : ''}</button>`;
};

// ---- character ----
function pChar() {
  const s = G.s, st = G.st, C = D.CLASSES[s.cls], e = s.equip;
  const eq = (slot) => `<div style="text-align:center">${slotTile(e[slot], 'eqview', `data-slot="${slot}"`, D.SLOT_ICONS[slot])}<div class="soft" style="font-size:10px;margin-top:2px">${D.SLOT_NAMES[slot]}</div></div>`;
  const row = (l, v) => `<div class="stat"><span>${l}</span><b>${v}</b></div>`;
  const gs = (k) => st.gearStats[k] ? ` <span class="up" style="font-size:11px">(+${st.gearStats[k]})</span>` : '';
  const sets = st.sets.active;
  setPanel(`${C.icon} ${esc(s.name)} · Lv ${s.level} ${C.name}`, `
  <div class="two">
    <div>
      <div class="eqgrid">${eq('helmet')}${eq('necklace')}${eq('earring')}${eq('weapon')}${eq('top')}${eq('ring1')}${eq('boots')}${eq('pants')}${eq('ring2')}</div>
      <div class="row" style="justify-content:center;margin-top:12px"><span class="pill gold">🪙 ${fmt(s.gold)}</span><span class="pill" style="color:#ff9a8a">⚔️ ${fmt(s.honor)} Honor</span><span class="pill">☠️ ${fmt(s.kills)}</span></div>
      ${Object.entries(st.sets.counts).map(([k, n]) => { const S = D.SETS[s.cls].find((x) => x.key === k); if (!S) return ''; return setBox(S, n); }).join('')}
    </div>
    <div>
      <div class="sect">Attributes</div>
      ${D.STATS.map((k) => row(D.STAT_NAMES[k], st[k] + gs(k))).join('')}
      <div class="sect">Combat</div>
      ${row('Max HP', fmt(st.maxHp))}${row('Max MP', fmt(st.maxMp))}
      ${row('Attack power', fmt(st.atk))}${row('Skill power', fmt(st.spell))}
      ${row('Defense', fmt(st.def))}${row('Critical chance', pct(st.crit))}${row('Critical damage', pct(st.critDmg))}
      ${row('Attack speed', st.atkSpd.toFixed(2) + 's')}${row('Dodge', pct(st.dodge))}
      ${st.dmgPct ? row('Bonus damage', pct(st.dmgPct)) : ''}${st.dr ? row('Damage reduction', pct(st.dr)) : ''}
      ${row('HP regen', st.hpRegen.toFixed(1) + '/s')}${row('MP regen', st.mpRegen.toFixed(1) + '/s')}
      ${st.buff.move ? row('Move speed', '+' + pct(st.buff.move)) : ''}${st.xpPct ? row('XP bonus', '+' + pct(st.xpPct)) : ''}${st.goldPct ? row('Gold bonus', '+' + pct(st.goldPct)) : ''}
      <p class="soft" style="font-size:12px">Stats grow automatically each level. Gear adds the rest.</p>
    </div>
  </div>`);
}
function setBox(S, n) {
  const fb = (o) => Object.entries(o).map(([k, v]) => `${D.BUFFS[k][0]} +${v}${D.BUFFS[k][3]}`).join(', ');
  const sk = D.SET_SKILLS[G.s.cls];
  return `<div class="setbox"><b style="color:#4fa3ff">${esc(S.name)}</b> (${n}/3)
    <div class="${n >= 2 ? 'on' : 'off'}">(2) ${fb(S.two)}</div>
    <div class="${n >= 3 ? 'on' : 'off'}">(3) ${fb(S.three)} · Unlocks skill <b>${sk.icon} ${sk.name}</b> rank ${D.SETS[G.s.cls].indexOf(S) + 1}</div></div>`;
}

// ---- bag ----
function pBag() {
  const s = G.s;
  setPanel(`🎒 Bag <span class="soft" style="font-size:13px">${s.bag.filter(Boolean).length}/${s.bag.length}</span>`, `
    <div class="row" style="margin-bottom:10px"><span class="pill gold">🪙 ${fmt(s.gold)}</span><span class="pill">🔶 ${G.count('cons', 'shard')} Forge Shards</span><span class="soft" style="font-size:12px">Tap an item to use or equip it.</span></div>
    <div class="grid">${s.bag.map((it, i) => slotTile(it, 'bagview', `data-i="${i}"`)).join('')}</div>
    <div class="row" style="margin-top:12px"><button class="btn sm" data-act="sortbag">Sort</button></div>`);
}

// ---- skills ----
function pSkills() {
  const s = G.s;
  const sets = D.SET_SKILLS[s.cls];
  setPanel('📖 Skills', `<div class="list">${G.skills.map((sk, i) => `<div class="li" style="${sk.locked ? 'opacity:.5' : ''}"><div class="ic">${sk.icon}</div><div class="tx"><b>${esc(sk.name)}${sk.rank ? ` <span style="color:#4fa3ff">· Set rank ${sk.rank}</span>` : ''}</b><small>${esc(sk.desc)}</small><small>${sk.mp} MP · ${sk.cd}s cooldown${sk.locked ? ` · <b style="color:#ffd84a">Unlocks at level ${sk.lvl}</b>` : ''}</small></div><span class="pill">${i + 1}</span></div>`).join('')}
    ${G.st.setRank ? '' : `<div class="li" style="opacity:.6;border-color:#4fa3ff66"><div class="ic">${sets.icon}</div><div class="tx"><b style="color:#4fa3ff">${sets.name} (Set skill)</b><small>${esc(sets.desc)}</small><small>Wear all 3 pieces (top, pants, boots) of a blue ${D.CLASSES[s.cls].name} set to unlock. Higher set tiers give higher ranks.</small></div></div>`}
    </div><p class="soft" style="font-size:12px">Normal attacks: tap ⚔️ once and you'll keep swinging at your target. Skills cost MP and share a short global cooldown.</p>`);
}

// ---- quests ----
function pQuests() {
  const s = G.s, ids = Object.keys(s.quests.active);
  const doneMain = Object.keys(D.QUESTS).filter((id) => D.QUESTS[id].main && s.quests.done[id]).length;
  const totalMain = Object.keys(D.QUESTS).filter((id) => D.QUESTS[id].main).length;
  setPanel('📜 Quest Log', `
    <div class="soft" style="margin-bottom:8px;font-size:13px">Main story: Chapter I · ${doneMain}/${totalMain} complete</div>
    ${ids.length ? '' : '<p class="soft">No active quests. NPCs with a <b style="color:#ffd54f">!</b> have work for you.</p>'}
    <div class="list">${ids.map((id) => { const q = D.QUESTS[id], ready = G.questReady(id); const z = D.ZONES[G.NPC_ZONE[G.questTurnInNpc(id)]];
      return `<div class="li" style="align-items:flex-start;${q.main ? 'border-color:#e0b25a' : ''}"><div class="ic">${q.main ? '★' : q.repeat ? '🔁' : '📜'}</div><div class="tx"><b>${esc(q.name)}</b> <span class="soft" style="font-size:12px">Lv ${q.lvl}</span><small>${esc(q.text)}</small>
      ${q.obj.map((o, i) => { const t = G.objText(id, i); return `<div style="font-size:13px" class="${t.done ? 'up' : ''}">${t.done ? '✔' : '○'} ${esc(t.t)}${t.simple ? '' : ` ${t.p}/${t.n}`}</div>`; }).join('')}
      ${ready ? `<div class="up" style="font-size:13px;font-weight:800">Return to ${esc(D.NPCS[G.questTurnInNpc(id)].name)} (${esc(z.name)})</div>` : ''}
      <small>Reward: ${rewardText(q)}</small></div>${q.main ? '' : `<button class="btn sm bad" data-act="abandon" data-id="${id}">✕</button>`}</div>`; }).join('')}</div>`);
}
function rewardText(q) {
  const r = q.reward, parts = [];
  if (r.xp) parts.push(`${fmt(r.xp)} XP`); if (r.gold) parts.push(`${fmt(r.gold)} gold`); if (r.honor) parts.push(`${r.honor} Honor`);
  if (r.item) parts.push(`<span style="color:${D.RARITY[r.item.rarity].color}">${D.RARITY[r.item.rarity].name} ${D.SLOT_NAMES[r.item.slot] || 'Ring'}</span>`);
  if (r.pots) parts.push(Object.entries(r.pots).map(([k, n]) => `${n}× ${D.CONSUMABLES[k].name}`).join(', '));
  return parts.join(' · ');
}

// ---- map ----
function pMap() {
  const Z = G.Z;
  setPanel(`🗺️ ${esc(Z.name)}`, `<canvas id="bigmap" width="600" height="600" style="width:min(100%,460px);aspect-ratio:1;display:block;margin:0 auto;border-radius:12px;border:1px solid var(--line);background:#0006"></canvas>
    <div class="sect">World</div>
    <div class="list">${Object.entries(D.ZONES).map(([k, z]) => { const known = G.s.discovered.includes(k); return `<div class="li" style="${k === G.s.zone ? 'border-color:#e0b25a' : ''}${known ? '' : ';opacity:.5'}"><div class="ic">${{ town: '🏘️', field: '🌲', dungeon: '💀', pvp: '⚔️' }[z.kind]}</div><div class="tx"><b>${known ? esc(z.name) : '???'}</b><small>Level ${z.lvl} · ${{ town: 'Town (safe)', field: 'Hunting grounds', dungeon: 'Dungeon · boss respawns every 15–20 min', pvp: 'PvP zone' }[z.kind]}</small></div></div>`; }).join('')}</div>`);
  const cv = $('bigmap'), x = cv.getContext('2d'), W = 600;
  const size = Z.kind === 'dungeon' ? 160 : Z.size, cx = Z.kind === 'dungeon' ? avg(Z.rooms.map((r) => r[0])) : 0, cz = Z.kind === 'dungeon' ? avg(Z.rooms.map((r) => r[1])) : 0;
  const sc = W / size, to = (wx, wz) => [(wx - cx) * sc + W / 2, (wz - cz) * sc + W / 2];
  x.fillStyle = '#' + Z.ground[0].toString(16).padStart(6, '0'); x.globalAlpha = 0.5; x.fillRect(0, 0, W, W); x.globalAlpha = 1;
  if (Z.kind === 'dungeon') { x.strokeStyle = '#8a7a60'; x.lineWidth = 5.6 * sc; for (let i = 1; i < Z.rooms.length; i++) { x.beginPath(); x.moveTo(...to(Z.rooms[i - 1][0], Z.rooms[i - 1][1])); x.lineTo(...to(Z.rooms[i][0], Z.rooms[i][1])); x.stroke(); } x.fillStyle = '#8a7a60'; Z.rooms.forEach(([a, b, r]) => { x.beginPath(); x.arc(...to(a, b), r * sc, 0, 7); x.fill(); }); const br = Z.rooms[Z.boss.room]; label(x, ...to(br[0], br[1]), '💀 ' + D.MONSTERS[Z.boss.key].name, '#d08aff'); }
  x.font = 'bold 15px system-ui'; x.textAlign = 'center';
  (Z.spawns || []).forEach(([k, a, b, n, sx, sz, r]) => { x.fillStyle = '#ff4a3a33'; x.beginPath(); x.arc(...to(sx, sz), r * sc, 0, 7); x.fill(); label(x, ...to(sx, sz), `${D.MONSTERS[k].name} ${a}-${b}`, '#ffb0a0'); });
  (Z.elites || []).forEach(([k, lv, ex, ez]) => label(x, ...to(ex, ez), `⭐ ${D.MONSTERS[k].name} (Elite ${lv})`, '#ffd84a'));
  G.world.portals.forEach((p) => { x.fillStyle = '#c87aff'; x.beginPath(); x.arc(...to(p.pos.x, p.pos.z), 8, 0, 7); x.fill(); label(x, to(p.pos.x, p.pos.z)[0], to(p.pos.x, p.pos.z)[1] - 14, '🌀 ' + p.label, '#e0c0ff'); });
  (Z.npcs || []).forEach((n) => { x.fillStyle = '#ffd54f'; x.beginPath(); x.arc(...to(n.x, n.z), 6, 0, 7); x.fill(); if (Z.kind !== 'town') label(x, to(n.x, n.z)[0], to(n.x, n.z)[1] + 20, D.NPCS[n.id].name, '#ffe9a8'); });
  if (Z.kind === 'town') (Z.npcs || []).forEach((n) => label(x, to(n.x, n.z)[0], to(n.x, n.z)[1] + 18, D.NPCS[n.id].title, '#ffe9a8'));
  const [px, pz] = to(G.p.pos.x, G.p.pos.z); x.fillStyle = '#9fe0ff'; x.strokeStyle = '#000'; x.lineWidth = 3; x.beginPath(); x.arc(px, pz, 9, 0, 7); x.fill(); x.stroke();
}
const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
function label(x, a, b, t, c) { x.font = 'bold 15px system-ui'; x.textAlign = 'center'; x.lineWidth = 4; x.strokeStyle = '#000c'; x.strokeText(t, a, b); x.fillStyle = c; x.fillText(t, a, b); }

// ---- system ----
function pSys() {
  const st = G.settings;
  setPanel('⚙️ Menu', `
    <div class="sect">Graphics</div>
    <div class="row">${['low', 'medium', 'high'].map((q) => `<button class="btn sm ${st.quality === q ? 'pri' : ''}" data-act="quality" data-q="${q}">${q[0].toUpperCase() + q.slice(1)}</button>`).join('')}
    <button class="btn sm ${st.shadows ? 'pri' : ''}" data-act="shadows">Shadows: ${st.shadows ? 'On' : 'Off'}</button></div>
    <p class="soft" style="font-size:12px">If the game feels slow on your phone, choose Low and turn shadows off.</p>
    <div class="sect">Account</div>
    <div class="row"><button class="btn sm" data-act="savenow">💾 Save now</button><button class="btn sm" data-act="title">👥 Switch character</button><button class="btn sm" data-act="unstuck">🆘 Unstuck</button></div>
    <p class="soft" style="font-size:12px">${Net.status()}</p>
    <div class="sect">Controls</div>
    <div class="soft" style="font-size:13px">
      <b>Phone:</b> drag anywhere on the left half to move · swipe the right side to turn the camera · pinch to zoom · tap a monster to target it · tap an NPC to walk over and talk.<br>
      <b>Desktop:</b> WASD move · drag to look · scroll to zoom · Space attack · 1–5 skills · Tab next target · Q/E potions · F talk/enter · C character · B bag · K skills · L quests · M map.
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
  lines.push(`<div class="it-line soft">${D.SLOT_NAMES[it.slot] || 'Ring'}${it.cls ? ' · ' + D.CLASSES[it.cls].name : ' · Any class'} · <span style="color:${D.RARITY[it.rarity].color}">${D.RARITY[it.rarity].name}</span></div>`);
  lines.push(`<div class="it-line ${it.lvl > G.s.level ? 'down' : ''}">Requires level ${it.lvl}</div>`);
  if (it.cls && it.cls !== G.s.cls) lines.push(`<div class="it-line down">Only ${D.CLASSES[it.cls].name}s can use this</div>`);
  if (it.dmg) lines.push(`<div class="it-line"><b>${Math.round(it.dmg * m)}</b> weapon damage</div>`);
  if (it.armor) lines.push(`<div class="it-line"><b>${Math.round(it.armor * m)}</b> armor</div>`);
  for (const [k, v] of Object.entries(it.stats || {})) lines.push(`<div class="it-line up">+${Math.round(v * m)} ${D.STAT_NAMES[k]}</div>`);
  for (const [k, v] of Object.entries(it.buffs || {})) lines.push(`<div class="it-line" style="color:#9fd0ff">+${v}${D.BUFFS[k][3]} ${D.BUFFS[k][0]}</div>`);
  if (it.set) { const S = D.SETS[it.cls][it.setTier]; lines.push(setBox(S, setInfo(G.s.equip, G.s.cls).counts[S.key] || 0)); }
  return lines.join('');
}
function compareLine(it) {
  if (it.type !== 'gear' || !canEquip(it, G.s)) return '';
  const slot = eqSlotFor(it, G.s.equip), cur = G.s.equip[slot];
  if (cur === it) return '';
  const fake = { ...G.s, equip: { ...G.s.equip, [slot]: it } };
  const a = G.st, b = computeStats(fake);
  const keys = [['atk', 'Attack'], ['spell', 'Skill power'], ['def', 'Defense'], ['maxHp', 'HP'], ['maxMp', 'MP'], ['crit', 'Crit %']];
  const diffs = keys.map(([k, l]) => { const d = Math.round((b[k] - a[k]) * 10) / 10; return d ? `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d} ${l}</span>` : ''; }).filter(Boolean);
  return `<div class="dlg" style="font-style:normal;font-size:13px">Compared to ${cur ? `<b>${esc(itemName(cur))}</b>` : 'nothing equipped'}: ${diffs.length ? diffs.join(' · ') : 'no change'}</div>`;
}
function renderItemView() {
  const o = sub, it = o.it, s = G.s;
  const col = it.type === 'gear' ? D.RARITY[it.rarity].color : '#e6e1d6';
  const btn = [];
  if (o.from === 'bag') {
    if (it.type === 'gear') btn.push(`<button class="btn pri" data-act="equip" ${canEquip(it, s) ? '' : 'disabled'}>Equip</button>`);
    if (it.type === 'cons' && !D.CONSUMABLES[it.key].mat) btn.push(`<button class="btn pri" data-act="use">Use</button>`);
    if (o.npc && G.npcSells) btn.push(`<button class="btn" data-act="sell">Sell · ${fmt(itemValue(it) * (it.qty || 1))}g</button>`);
    if (o.storage) btn.push(`<button class="btn" data-act="store">Move to storage</button>`);
    if (it.type !== 'quest') btn.push(`<button class="btn bad" data-act="destroy">Destroy</button>`);
  } else if (o.from === 'equip') {
    btn.push(`<button class="btn" data-act="unequip">Unequip</button>`);
  } else if (o.from === 'shop' || o.from === 'honor') {
    const cost = o.price, cur = o.from === 'honor' ? s.honor : s.gold;
    btn.push(`<button class="btn pri" data-act="buy" ${cur >= cost ? '' : 'disabled'}>Buy · ${fmt(cost)} ${o.from === 'honor' ? 'Honor' : 'gold'}</button>`);
  } else if (o.from === 'storage') btn.push(`<button class="btn pri" data-act="unstore">Move to bag</button>`);
  btn.push(`<button class="btn" data-act="back">Back</button>`);
  $('pTabs').classList.add('hidden');
  $('pTitle').innerHTML = 'Item';
  $('pBody').innerHTML = `<div class="row" style="align-items:flex-start;gap:14px"><div class="slot r-${it.rarity || 'white'}" style="width:64px;font-size:32px">${itemIcon(it)}</div><div style="flex:1;min-width:0"><div class="it-name" style="color:${col}">${esc(itemName(it))}${it.qty > 1 ? ' ×' + it.qty : ''}</div>${itemLines(it)}<div class="it-line soft">Sells for ${fmt(itemValue(it))}g${it.qty > 1 ? ' each' : ''}</div></div></div>${compareLine(it)}<div class="row" style="margin-top:12px">${btn.join('')}</div>`;
  $('pBody').querySelectorAll('[data-act]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); act(b.dataset.act, b.dataset); }; });
}

// ================= NPC =================
let npcStock = {};
export function openNpc(id) { openPanel('npc', id); }
function pNpc() {
  const id = panelArg, N = D.NPCS[id], s = G.s;
  const tabs = [];
  const sv = N.services;
  if (sv.includes('quests')) tabs.push(['quests', '📜 Quests']);
  if (sv.includes('heal')) tabs.push(['heal', '💚 Heal']);
  if (sv.includes('potions')) tabs.push(['potions', '🧪 Potions']);
  if (sv.includes('gear')) tabs.push(['gear', '🗡️ Buy gear']);
  if (sv.includes('jewels')) tabs.push(['jewels', '💍 Jewelry']);
  if (sv.includes('sell') || sv.includes('potions')) tabs.push(['sell', '🪙 Sell']);
  if (sv.includes('enhance')) tabs.push(['enhance', '🔨 Enhance']);
  if (sv.includes('storage')) tabs.push(['storage', '📦 Storage']);
  if (sv.includes('travel')) tabs.push(['travel', '🌀 Travel']);
  if (sv.includes('honor')) tabs.push(['honor', '⚔️ Honor shop']);
  if (!panelTab || !tabs.some((t) => t[0] === panelTab)) panelTab = (sv.includes('quests') && npcHasQuestStuff(id)) ? 'quests' : tabs[0][0];
  G.npcSells = true;
  const head = `<div class="dlg">“${esc(N.greet)}”</div><div class="row" style="margin-bottom:8px"><span class="pill gold">🪙 ${fmt(s.gold)}</span>${panelTab === 'honor' ? `<span class="pill" style="color:#ff9a8a">⚔️ ${fmt(s.honor)} Honor</span>` : ''}${panelTab === 'enhance' ? `<span class="pill">🔶 ${G.count('cons', 'shard')} Forge Shards</span>` : ''}</div>`;
  const body = ({ quests: tQuests, heal: tHeal, potions: tPotions, gear: tGear, jewels: tJewels, sell: tSell, enhance: tEnhance, storage: tStorage, travel: tTravel, honor: tHonor })[panelTab](id);
  setPanel(`${esc(N.name)} <span class="soft" style="font-size:13px;font-family:inherit">${esc(N.title)}</span>`, head + body, tabs.length > 1 ? tabs : null);
}
function npcHasQuestStuff(id) { return !!G.npcQuestState(id) || Object.keys(G.s.quests.active).some((q) => D.QUESTS[q].giver === id); }
function tQuests(id) {
  const s = G.s;
  const ready = Object.keys(s.quests.active).filter((q) => G.questTurnInNpc(q) === id && G.questReady(q));
  const avail = Object.keys(D.QUESTS).filter((q) => D.QUESTS[q].giver === id && G.questAvailable(q));
  const prog = Object.keys(s.quests.active).filter((q) => D.QUESTS[q].giver === id && !ready.includes(q));
  const later = Object.keys(D.QUESTS).filter((q) => D.QUESTS[q].giver === id && !s.quests.active[q] && !s.quests.done[q] && !G.questAvailable(q) && (!D.QUESTS[q].pre || s.quests.done[D.QUESTS[q].pre]));
  let h = '';
  ready.forEach((q) => { const Q = D.QUESTS[q]; h += `<div class="li" style="border-color:#6fd86a;align-items:flex-start"><div class="ic">✔</div><div class="tx"><b>${esc(Q.name)}</b><small style="font-style:italic">“${esc(Q.done)}”</small><small>Reward: ${rewardText(Q)}</small></div><button class="btn pri sm" data-act="turnin" data-id="${q}">Complete</button></div>`; });
  avail.forEach((q) => { const Q = D.QUESTS[q]; h += `<div class="li" style="align-items:flex-start;${Q.main ? 'border-color:#e0b25a' : ''}"><div class="ic">${Q.main ? '★' : Q.repeat ? '🔁' : '❗'}</div><div class="tx"><b>${esc(Q.name)}</b> <span class="soft" style="font-size:12px">Lv ${Q.lvl}${Q.repeat ? ' · repeatable' : ''}</span><small>${esc(Q.text)}</small><small>Reward: ${rewardText(Q)}</small></div><button class="btn pri sm" data-act="accept" data-id="${q}">Accept</button></div>`; });
  prog.forEach((q) => { const Q = D.QUESTS[q]; h += `<div class="li" style="opacity:.75"><div class="ic">⏳</div><div class="tx"><b>${esc(Q.name)}</b><small>${Q.obj.map((o, i) => { const t = G.objText(q, i); return `${esc(t.t)}${t.simple ? '' : ` ${t.p}/${t.n}`}`; }).join(' · ')}</small></div></div>`; });
  later.slice(0, 2).forEach((q) => { const Q = D.QUESTS[q]; h += `<div class="li" style="opacity:.45"><div class="ic">🔒</div><div class="tx"><b>${esc(Q.name)}</b><small>Come back at level ${Q.lvl}.</small></div></div>`; });
  return `<div class="list">${h || '<p class="soft">Nothing for you right now.</p>'}</div>`;
}
function tHeal() {
  const p = G.p;
  return `<div class="li"><div class="ic">💚</div><div class="tx"><b>Restore health and mana</b><small>${fmt(p.hp)}/${fmt(p.maxHp)} HP · ${fmt(p.mp)}/${fmt(p.maxMp)} MP · Free for Thornwick's defenders.</small></div><button class="btn pri sm" data-act="heal">Heal</button></div>`;
}
function tPotions() {
  const s = G.s;
  const keys = Object.keys(D.CONSUMABLES).filter((k) => D.CONSUMABLES[k].price && D.CONSUMABLES[k].lvl <= s.level + 2);
  return `<div class="list">${keys.map((k) => { const c = D.CONSUMABLES[k]; return `<div class="li"><div class="ic">${c.icon}</div><div class="tx"><b style="color:${c.color || 'inherit'}">${esc(c.name)}</b><small>${c.hp ? `+${c.hp} HP` : c.mp ? `+${c.mp} MP` : esc(c.desc)} · ${c.price}g each${c.lvl > s.level ? ` · <span class="down">Lv ${c.lvl}</span>` : ''} · you have ${G.count('cons', k)}</small></div>
    <div class="row" style="flex-wrap:nowrap">${[1, 5, 20].map((n) => `<button class="btn sm" data-act="buypot" data-k="${k}" data-n="${n}" ${s.gold >= c.price * n ? '' : 'disabled'}>×${n}</button>`).join('')}</div></div>`; }).join('')}</div>`;
}
function stockFor(kind) {
  const s = G.s, key = kind + s.level + s.cls;
  if (!npcStock[key]) {
    const t = D.tierOf(s.level), lvl = Math.max(1, Math.min(s.level, D.TIERS[t] + 3));
    const list = [];
    if (kind === 'gear') {
      ['weapon', 'helmet', 'top', 'pants', 'boots'].forEach((slot) => list.push(genItem({ slot, rarity: 'white', lvl, cls: s.cls })));
      for (let i = 0; i < 3; i++) list.push(genItem({ slot: pick(['weapon', 'helmet', 'top', 'pants', 'boots']), rarity: 'green', lvl, cls: s.cls }));
    } else {
      ['necklace', 'earring', 'ring'].forEach((slot) => list.push(genItem({ slot, rarity: 'white', lvl })));
      for (let i = 0; i < 3; i++) list.push(genItem({ slot: pick(['necklace', 'earring', 'ring']), rarity: 'green', lvl }));
    }
    npcStock[key] = list;
  }
  return npcStock[key];
}
const shopList = (list, from) => `<div class="list">${list.map((it, i) => `<div class="li"><div class="ic">${itemIcon(it)}</div><div class="tx"><b style="color:${D.RARITY[it.rarity].color}">${esc(itemName(it))}</b><small>Lv ${it.lvl} · ${it.dmg ? it.dmg + ' dmg' : it.armor ? it.armor + ' armor' : Object.entries(it.buffs).map(([k, v]) => `+${v}${D.BUFFS[k][3]} ${D.BUFFS[k][0]}`).join(', ') || Object.entries(it.stats).map(([k, v]) => `+${v} ${k.toUpperCase()}`).join(' ')}</small></div><button class="btn sm" data-act="shopview" data-i="${i}" data-from="${from}">${fmt(from === 'honor' ? it.cost : itemValue(it) * 4)}${from === 'honor' ? ' ⚔️' : 'g'}</button></div>`).join('')}</div>`;
function tGear() { return `<p class="soft" style="font-size:12px;margin-top:0">Fresh stock for your level. Better gear drops in the wild and in dungeons.</p>` + shopList(stockFor('gear'), 'gear'); }
function tJewels() { return `<p class="soft" style="font-size:12px;margin-top:0">Necklaces, earrings and rings for any class.</p>` + shopList(stockFor('jewels'), 'jewels'); }
function tHonor() {
  const list = D.HONOR_SHOP.map((J) => Object.assign(jewelFrom(J), { cost: J.cost }));
  G._honorList = list;
  return `<p class="soft" style="font-size:12px;margin-top:0">Earn Honor by defeating rivals on the Warfront.</p>` + shopList(list, 'honor');
}
function tSell() {
  const s = G.s;
  const junk = s.bag.filter((it) => it && it.type === 'gear' && it.rarity === 'white');
  return `<div class="row" style="margin-bottom:8px"><button class="btn sm" data-act="selljunk" ${junk.length ? '' : 'disabled'}>Sell all Normal gear (${junk.length}) · ${fmt(junk.reduce((n, it) => n + itemValue(it), 0))}g</button></div>
    <p class="soft" style="font-size:12px;margin:4px 0 8px">Tap an item in your bag to sell it.</p>
    <div class="grid">${s.bag.map((it, i) => slotTile(it, 'bagview', `data-i="${i}" data-npc="1"`)).join('')}</div>`;
}
function tEnhance() {
  const s = G.s, sel = G._enhSel;
  const items = [...Object.entries(s.equip).filter(([, it]) => it).map(([slot, it]) => ({ it, where: 'Equipped' })), ...s.bag.filter((it) => it?.type === 'gear').map((it) => ({ it, where: 'Bag' }))];
  let panel = '';
  const it = items.find((x) => x.it.uid === sel)?.it;
  if (it) {
    const E = D.ENHANCE;
    if (it.plus >= E.max) panel = `<div class="dlg" style="font-style:normal"><b>${esc(itemName(it))}</b> is fully enhanced. Even I can't improve perfection.</div>`;
    else {
      const ch = E.chance[it.plus], gold = E.gold(it), sh = E.shards(it), have = G.count('cons', 'shard');
      const risk = it.plus + 1 >= E.dropOnFailFrom;
      panel = `<div class="dlg" style="font-style:normal"><div class="it-name" style="color:${D.RARITY[it.rarity].color}">${esc(itemName(it))} → +${it.plus + 1}</div>
        <div class="it-line">Success chance: <b class="${ch >= 0.7 ? 'up' : ch >= 0.4 ? '' : 'down'}">${Math.round(ch * 100)}%</b></div>
        <div class="it-line">Cost: <b class="gold">${fmt(gold)}g</b> + <b>${sh} 🔶 Forge Shard${sh > 1 ? 's' : ''}</b> (you have ${have})</div>
        <div class="it-line">Each + adds 7% to the item's damage, armor and stats.</div>
        ${risk ? `<div class="it-line down">⚠️ Failing at +${E.dropOnFailFrom} or higher drops the item back one level.</div>` : `<div class="it-line soft">Failing below +${E.dropOnFailFrom} only costs the materials.</div>`}
        <div class="row" style="margin-top:8px"><button class="btn pri" data-act="enhance" ${s.gold >= gold && have >= sh ? '' : 'disabled'}>🔨 Strike the anvil</button></div></div>`;
    }
  }
  return panel + `<p class="soft" style="font-size:12px;margin:4px 0 8px">Choose an item. Forge Shards drop from monsters (more often in dungeons).</p>
    <div class="grid">${items.map(({ it }) => `<div style="position:relative">${slotTile(it, 'enhsel', `data-u="${it.uid}"`)}${it.uid === sel ? '<div style="position:absolute;inset:-3px;border:2px solid #ffd84a;border-radius:11px;pointer-events:none"></div>' : ''}</div>`).join('')}</div>`;
}
function tStorage() {
  const s = G.s;
  return `<p class="soft" style="font-size:12px;margin-top:0">Your vault is shared by nothing and no one. Tap an item to move it.</p>
    <div class="sect">Bag (${s.bag.filter(Boolean).length}/${s.bag.length})</div><div class="grid">${s.bag.map((it, i) => slotTile(it, 'bag2store', `data-i="${i}"`)).join('')}</div>
    <div class="sect">Storage (${s.storage.filter(Boolean).length}/${s.storage.length})</div><div class="grid">${s.storage.map((it, i) => slotTile(it, 'store2bag', `data-i="${i}"`)).join('')}</div>`;
}
function tTravel() {
  const s = G.s;
  const list = s.discovered.filter((k) => D.ZONES[k].kind !== 'dungeon' && k !== s.zone);
  return `<div class="list">${list.map((k) => { const z = D.ZONES[k], cost = Math.max(5, s.level * 4); return `<div class="li"><div class="ic">🌀</div><div class="tx"><b>${esc(z.name)}</b><small>Level ${z.lvl}</small></div><button class="btn sm" data-act="travel" data-z="${k}" ${s.gold >= cost ? '' : 'disabled'}>${cost}g</button></div>`; }).join('') || '<p class="soft">Discover more places first and I can send you back to them.</p>'}</div>`;
}

// ================= ACTIONS =================
function act(a, d) {
  const s = G.s;
  const bagIt = () => s.bag[+d.i];
  switch (a) {
    case 'back': sub = null; renderPanel(); return;
    case 'bagview': { const it = bagIt(); if (!it) return; showItem({ it, from: 'bag', i: +d.i, npc: !!d.npc }); return; }
    case 'eqview': { const it = s.equip[d.slot]; if (!it) return; showItem({ it, from: 'equip', slot: d.slot }); return; }
    case 'shopview': { const list = d.from === 'honor' ? G._honorList : stockFor(d.from); const it = list[+d.i]; showItem({ it, from: d.from === 'honor' ? 'honor' : 'shop', i: +d.i, list: d.from, price: d.from === 'honor' ? it.cost : itemValue(it) * 4 }); return; }
    case 'equip': {
      const it = sub.it; if (!canEquip(it, s)) return;
      const slot = eqSlotFor(it, s.equip), old = s.equip[slot];
      s.equip[slot] = it; s.bag[sub.i] = old || null;
      G.rebuildPlayer(); sub = null; G.toast(`Equipped ${itemName(it)}`); renderPanel(); return;
    }
    case 'unequip': {
      const i = s.bag.findIndex((b) => !b); if (i < 0) { G.toast('Your bag is full!'); return; }
      s.bag[i] = s.equip[sub.slot]; s.equip[sub.slot] = null; G.rebuildPlayer(); sub = null; renderPanel(); return;
    }
    case 'use': { const it = sub.it; G.useItem(it.key); if (!s.bag.includes(it) || !it.qty) sub = null; renderPanel(); return; }
    case 'sell': { const it = sub.it; const v = itemValue(it) * (it.qty || 1); s.gold += v; s.bag[sub.i] = null; G.toast(`Sold for ${fmt(v)}g`); sub = null; renderPanel(); return; }
    case 'destroy': { if (sub.confirm !== true) { sub.confirm = true; G.toast('Tap Destroy again to confirm'); return; } s.bag[sub.i] = null; sub = null; renderPanel(); return; }
    case 'buy': {
      const o = sub;
      if (o.from === 'honor') { if (s.honor < o.price) return; const it = { ...o.it }; delete it.cost; if (!G.addItem(it)) return; s.honor -= o.price; }
      else { if (s.gold < o.price) return; if (!G.addItem(o.it)) return; s.gold -= o.price; const list = stockFor(o.list); list.splice(list.indexOf(o.it), 1); }
      G.toast(`Bought ${itemName(o.it)}`); sub = null; renderPanel(); return;
    }
    case 'buypot': { const c = D.CONSUMABLES[d.k], n = +d.n; if (s.gold < c.price * n) return; if (!G.addItem(mkCons(d.k, n))) return; s.gold -= c.price * n; G.toast(`Bought ${n}× ${c.name}`); renderPanel(); return; }
    case 'selljunk': { let g = 0; s.bag.forEach((it, i) => { if (it && it.type === 'gear' && it.rarity === 'white') { g += itemValue(it); s.bag[i] = null; } }); s.gold += g; G.toast(`Sold for ${fmt(g)}g`); renderPanel(); return; }
    case 'heal': G.p.hp = G.p.maxHp; G.p.mp = G.p.maxMp; G.toast('You feel restored.'); renderPanel(); return;
    case 'accept': G.acceptQuest(d.id); renderPanel(); return;
    case 'turnin': if (G.turnInQuest(d.id)) renderPanel(); return;
    case 'abandon': G.abandonQuest(d.id); renderPanel(); return;
    case 'enhsel': G._enhSel = d.u; renderPanel(); return;
    case 'enhance': {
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
    case 'travel': { const cost = Math.max(5, s.level * 4); if (s.gold < cost) return; s.gold -= cost; closePanel(); G.loadZone(d.z, D.ZONES[d.z].spawn); return; }
    case 'sortbag': {
      const order = { gear: 0, cons: 1, quest: 2 }, r = { blue: 0, green: 1, white: 2 };
      const items = s.bag.filter(Boolean).sort((a, b) => order[a.type] - order[b.type] || (r[a.rarity] ?? 3) - (r[b.rarity] ?? 3) || (b.lvl || 0) - (a.lvl || 0) || String(a.key || a.slot).localeCompare(b.key || b.slot));
      s.bag = [...items, ...Array(s.bag.length - items.length).fill(null)]; renderPanel(); return;
    }
    case 'quality': G.settings.quality = d.q; G.writeStore(); G.applyQuality(); renderPanel(); G.toast('Graphics updated. Re-enter a zone to apply fully.'); return;
    case 'shadows': G.settings.shadows = !G.settings.shadows; G.writeStore(); G.applyQuality(); renderPanel(); return;
    case 'savenow': G.saveNow(); G.toast('Saved.'); return;
    case 'title': G.quitToTitle(); return;
    case 'unstuck': closePanel(); G.loadZone(G.Z.kind === 'dungeon' ? G.Z.exitTo : G.s.zone, G.Z.kind === 'dungeon' ? G.Z.exitAt : G.Z.spawn); return;
  }
}

// ================= TITLE =================
let tState = { mode: 'list', cls: 'fighter' };
export function showTitle() {
  $('title').classList.remove('hidden');
  const chars = G.store.chars;
  if (!chars.length) tState.mode = 'create';
  renderTitle();
}
function renderTitle() {
  const b = $('tbody'), chars = G.store.chars;
  if (tState.mode === 'list') {
    b.innerHTML = `<h2>Choose your hero</h2>${chars.map((c, i) => `<div class="charrow"><div class="ci">${D.CLASSES[c.cls].icon}</div><div class="meta"><b>${esc(c.name)}</b><small>Level ${c.level} ${D.CLASSES[c.cls].name} · ${esc(D.ZONES[c.zone]?.name || 'Thornwick')}</small></div><button class="btn pri" data-play="${i}">Play</button><button class="btn sm bad" data-del="${i}" aria-label="Delete">🗑</button></div>`).join('')}
      ${chars.length < 4 ? '<button class="btn" id="tNew" style="width:100%;margin-top:6px">＋ Create a new hero</button>' : ''}`;
    b.querySelectorAll('[data-play]').forEach((x) => { x.onclick = () => G.startGame(chars[+x.dataset.play]); });
    b.querySelectorAll('[data-del]').forEach((x) => { x.onclick = () => { const c = chars[+x.dataset.del]; if (x.dataset.sure) { chars.splice(+x.dataset.del, 1); G.writeStore(); Net.deleteChar(c); showTitle(); } else { x.dataset.sure = 1; x.textContent = 'Sure?'; } }; });
    const n = $('tNew'); if (n) n.onclick = () => { tState.mode = 'create'; renderTitle(); };
  } else {
    const bar = (v) => `<i><u style="width:${Math.min(100, v / 16 * 100)}%"></u></i>`;
    b.innerHTML = `<h2>Create your hero</h2>
      <input class="field" id="tName" maxlength="14" placeholder="Hero name" autocomplete="off" value="${esc(tState.name || '')}">
      <div class="classgrid">${Object.entries(D.CLASSES).map(([k, C]) => `<button class="classcard ${tState.cls === k ? 'sel' : ''}" data-cls="${k}"><div class="ci">${C.icon}</div><b>${C.name}</b><p>${C.blurb}</p>
        ${D.STATS.map((s) => `<div class="sbar"><span style="width:26px">${s.toUpperCase()}</span>${bar(C.base[s])}</div>`).join('')}</button>`).join('')}</div>
      <div class="row"><button class="btn pri" id="tCreate" style="flex:1">Enter Embervale</button>${chars.length ? '<button class="btn" id="tBack">Back</button>' : ''}</div>
      <p class="soft" id="tErr" style="font-size:13px;min-height:18px"></p>`;
    b.querySelectorAll('[data-cls]').forEach((x) => { x.onclick = () => { tState.name = $('tName').value; tState.cls = x.dataset.cls; renderTitle(); }; });
    $('tCreate').onclick = () => {
      const name = $('tName').value.trim().replace(/[^\p{L}\p{N} _'-]/gu, '');
      if (name.length < 2) { $('tErr').textContent = 'Pick a name with at least 2 letters.'; return; }
      if (chars.some((c) => c.name.toLowerCase() === name.toLowerCase())) { $('tErr').textContent = 'You already have a hero with that name.'; return; }
      const s = G.newChar(name, tState.cls);
      chars.push(s); G.writeStore(); tState = { mode: 'list', cls: 'fighter' };
      G.startGame(s);
    };
    const bk = $('tBack'); if (bk) bk.onclick = () => { tState.mode = 'list'; renderTitle(); };
  }
}
