// Dungeon boss mechanics on the server (Phase 3b). A port of the game's bossAbilities / corvaneAbility / veylithAbility /
// malzorAbility (js/game.js) from "the hero" to "everyone in the instance": telegraphs aimed at the boss's current
// target are aimed at that player; area checks hit every player standing in them. Same radii, delays, damage
// multipliers, debuffs (Soaked / Star-Bound / Scorched) and phase rules. Telegraph events ('tel') go to the clients,
// which draw them with the game's own telegraph() so the auto-play dodge planner sees them as today.
const rand = (rnd, a, b) => a + rnd() * (b - a);
const pick = (rnd, a) => a[Math.floor(rnd() * a.length)];

export function bossAbility(B, S, e, T, dt, t) {
  e.abilT -= dt * (e.hp < e.maxHp * 0.25 ? 1.4 : 1);
  // summon adds at 66 % and 33 %
  const ph = e.hp < e.maxHp * 0.33 ? 2 : e.hp < e.maxHp * 0.66 ? 1 : 0;
  if (ph > e.phase) {
    e.phase = ph;
    const adds = S.Z.mobs.filter((m) => m[3] >= 3).map((m) => m[0]);
    say(B, S, `${e.def.name} calls for aid!`);
    for (let i = 0; i < 3; i++) { const A = B.add(S, pick(B.rnd, adds), e.lvl - 3, { x: e.x, z: e.z, r: 5 }); if (A) B.aggro(A, T); }
  }
  if (e.abilT > 0) return;
  e.abilT = rand(B.rnd, 5, 7);
  if (e.key === 'corvane') return corvane(B, S, e, T);
  if (e.key === 'malzor') return malzor(B, S, e, T);
  if (e.key === 'veylith') return veylith(B, S, e, T);
  if (B.rnd() < 0.5) { // slam around the boss
    const c = { x: e.x, z: e.z }, r = 7.5;
    tel(B, S, e, c, r, 1.6, 'slam'); say(B, S, `${e.def.name} raises its arms…`);
    B.after(1.6, () => { if (!e.dead) area(B, S, e, c, r, 2.6, { sure: true, magic: true }); });
  } else { // circles on the target (3 when below 50 %)
    for (let k = 0; k < (e.hp < e.maxHp * 0.5 ? 3 : 1); k++) B.after(k * 0.5, () => {
      if (e.dead || !T.f?.ready) return; const c = { x: T.x, z: T.z }, r = 3.8;
      tel(B, S, e, c, r, 1.4, 'target');
      B.after(1.4, () => { if (!e.dead) area(B, S, e, c, r, 2.2, { sure: true, magic: true }); });
    });
  }
}

// Admiral Corvane: Undertow (<50 %: drag the target in, slam around him), Tidal Surge (line toward the target), Anchor Drop (Soaked)
function corvane(B, S, e, T) {
  const roll = B.rnd(), low = e.hp < e.maxHp * 0.5;
  if (low && roll < 0.34) {
    say(B, S, `${e.def.name} drags the tide back to him!`);
    for (const P of B.players(S)) if (B.dist(P, e) < 30) { const dx = e.x - P.x, dz = e.z - P.z, d = Math.hypot(dx, dz) || 1, pull = Math.max(0, d - 3) * 0.8; B.shove(P, P.x + dx / d * pull, P.z + dz / d * pull); }
    const c = { x: e.x, z: e.z }, r = 8.5; tel(B, S, e, c, r, 2.0, 'undertow');
    B.after(2.0, () => { if (!e.dead) area(B, S, e, c, r, 3.0, { sure: true, magic: true }); });
  } else if (roll < 0.6) {
    say(B, S, `${e.def.name} raises a wall of water…`);
    const dx = T.x - e.x, dz = T.z - e.z, d = Math.hypot(dx, dz) || 1;
    const pts = [3, 7, 11, 15, 19].map((k) => ({ x: e.x + dx / d * k, z: e.z + dz / d * k }));
    pts.forEach((c) => tel(B, S, e, c, 2.6, 1.6, 'surge'));
    B.after(1.6, () => { if (e.dead) return; for (const P of B.players(S)) if (pts.some((c) => B.dist(P, c) < 2.6)) B.hit(e, P, e.st.dmg * 2.4, { sure: true, magic: true }); });
  } else {
    const c = { x: T.x, z: T.z }, r = 4.2; tel(B, S, e, c, r, 1.7, 'anchor');
    B.after(1.7, () => { if (e.dead) return; for (const P of B.players(S)) if (B.dist(P, c) < r) { B.hit(e, P, e.st.dmg * 2.6, { sure: true }); B.debuff(P, { id: 'soaked', name: 'Soaked', icon: '💧', secs: 8, dr: -0.15 }); } });
  }
}

// Astrarch Veylith: Gravity Well (<60 %), Orbit (rotating rings: stand in the gaps), Starfall (circles around the target)
function veylith(B, S, e, T) {
  const roll = B.rnd(), low = e.hp < e.maxHp * 0.6;
  if (low && roll < 0.33) {
    say(B, S, `${e.def.name} bends the stars into a well!`);
    const c = { x: (T.x + e.x) / 2, z: (T.z + e.z) / 2 }, r = 6.5;
    for (const P of B.players(S)) if (B.dist(P, c) < 25) { const dx = c.x - P.x, dz = c.z - P.z, d = Math.hypot(dx, dz) || 1, pull = Math.min(d, d * 0.6 + 1); B.shove(P, P.x + dx / d * pull, P.z + dz / d * pull); }
    tel(B, S, e, c, r, 2.2, 'well');
    B.after(2.2, () => { if (e.dead) return; for (const P of B.players(S)) if (B.dist(P, c) < r) { B.hit(e, P, e.st.dmg * 2.8, { sure: true, magic: true }); B.debuff(P, { id: 'starbound', name: 'Star-Bound', icon: '🌌', secs: 8, dr: -0.12, dmg: -0.1 }); } });
  } else if (roll < 0.62) {
    say(B, S, `${e.def.name} sets the orrery spinning…`);
    const a0 = B.rnd() * Math.PI * 2, R0 = 7, cr = 2.8;
    for (let w = 0; w < 3; w++) B.after(w * 0.7, () => {
      if (e.dead) return;
      const pts = []; for (let k = 0; k < 6; k++) { const a = a0 + w * Math.PI / 9 + k * Math.PI / 3; pts.push({ x: e.x + Math.cos(a) * R0, z: e.z + Math.sin(a) * R0 }); }
      pts.forEach((c) => tel(B, S, e, c, cr, 1.3, 'orbit'));
      B.after(1.3, () => { if (e.dead) return; for (const P of B.players(S)) if (pts.some((c) => B.dist(P, c) < cr)) B.hit(e, P, e.st.dmg * 1.6, { sure: true, magic: true }); });
    });
  } else {
    const n = low ? 6 : 4; say(B, S, `${e.def.name} calls the stars down!`);
    for (let k = 0; k < n; k++) B.after(k * 0.3, () => {
      if (e.dead || !T.f?.ready) return;
      const c = { x: T.x + (k ? rand(B.rnd, -4, 4) : 0), z: T.z + (k ? rand(B.rnd, -4, 4) : 0) }, r = 3.2;
      tel(B, S, e, c, r, 1.5, 'starfall');
      B.after(1.5, () => { if (!e.dead) area(B, S, e, c, r, 1.9, { sure: true, magic: true }); });
    });
  }
}

// Emberking Malzor: Ashen Crown (<30 %, once), Ashfall, Stolen Sun (safe only near him), Throne Cross, Emberbrand
function malzor(B, S, e, T) {
  const scorch = (P) => B.debuff(P, { id: 'scorched', name: 'Scorched', icon: '🔥', secs: 8, dr: -0.2 });
  const meteor = (c, r = 3.4, t = 1.8, mult = 2.2) => { tel(B, S, e, c, r, t, 'ashfall'); B.after(t, () => { if (!e.dead) area(B, S, e, c, r, mult, { sure: true, magic: true }); }); };
  if (!e.ashen && e.hp < e.maxHp * 0.3) {
    e.ashen = true; e.st = { ...e.st, dmg: e.st.dmg * 1.25 };
    say(B, S, `${e.def.name} crowns himself in ash! The stolen sun burns through him.`);
    const c = { x: e.x, z: e.z }, r = 9; tel(B, S, e, c, r, 2.2, 'crown');
    B.after(2.2, () => { if (!e.dead) area(B, S, e, c, r, 3.2, { sure: true, magic: true }); });
    e.abilT = rand(B.rnd, 3, 4.5); return;
  }
  const roll = B.rnd();
  if (roll < 0.3) {
    say(B, S, `${e.def.name} calls down Ashfall!`);
    meteor({ x: T.x, z: T.z });
    for (let i = 0; i < (e.ashen ? 5 : 3); i++) { const a = rand(B.rnd, 0, Math.PI * 2), d = rand(B.rnd, 3, 8); meteor({ x: T.x + Math.cos(a) * d, z: T.z + Math.sin(a) * d }, 3, rand(B.rnd, 1.8, 2.6)); }
  } else if (roll < 0.55) {
    say(B, S, `${e.def.name} raises the Stolen Sun! Get close to him!`);
    const safe = 7; tel(B, S, e, { x: e.x, z: e.z }, safe, 2.4, 'sun', { inv: 1, follow: 1 });
    B.after(2.4, () => { if (e.dead) return; for (const P of B.players(S)) if (B.dist(P, e) > safe) { B.hit(e, P, e.st.dmg * 2.8, { sure: true, magic: true }); scorch(P); } });
  } else if (roll < 0.8) {
    say(B, S, `${e.def.name} brands the floor with the Throne Cross…`);
    const a0 = rand(B.rnd, 0, Math.PI / 2), pts = [];
    for (let k = 0; k < 4; k++) { const a = a0 + k * Math.PI / 2; for (const d of [3, 6.5, 10, 13.5, 17]) pts.push({ x: e.x + Math.cos(a) * d, z: e.z + Math.sin(a) * d }); }
    pts.forEach((c) => tel(B, S, e, c, 2.2, 1.8, 'cross'));
    B.after(1.8, () => { if (e.dead) return; for (const P of B.players(S)) if (pts.some((c) => B.dist(P, c) < 2.2)) B.hit(e, P, e.st.dmg * 2.6, { sure: true, magic: true }); });
  } else {
    const c = { x: T.x, z: T.z }, r = 4.4; tel(B, S, e, c, r, 1.6, 'brand');
    B.after(1.6, () => { if (e.dead) return; for (const P of B.players(S)) if (B.dist(P, c) < r) { B.hit(e, P, e.st.dmg * 2.0, { sure: true, magic: true }); scorch(P); for (let i = 1; i <= 3; i++) B.after(i, () => { if (!e.dead && P.f?.ready && !P.f.dead) B.hit(e, P, e.st.dmg * 0.35, { sure: true, magic: true }); }); } });
  }
  if (e.ashen) { e.abilT = rand(B.rnd, 3, 4.5); if (roll >= 0.3) meteor({ x: T.x, z: T.z }, 3, 1.9); }
}

function tel(B, S, e, c, r, dur, ab, o = {}) { for (const P of B.players(S)) if (B.dist(P, c) < 80) B.send(P, { t: 'tel', m: e.id, x: +c.x.toFixed(2), z: +c.z.toFixed(2), r, dur, ab, ...o }); }
function area(B, S, e, c, r, mult, o) { for (const P of B.players(S)) if (!P.f.dead && B.dist(P, c) < r) B.hit(e, P, e.st.dmg * mult, o); }
function say(B, S, m) { for (const P of B.players(S)) B.send(P, { t: 'c', ch: 's', m, ts: Date.now() }); }
