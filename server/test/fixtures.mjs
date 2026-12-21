import * as I from '../../js/items.js';
import * as D from '../../js/data.js';
// realistic saves (what the cloud save row holds)
export function save(cls, level, o = {}) {
  const wt = { fighter: 'greataxe', cleric: 'mace', archer: o.crossbow ? 'crossbow' : 'bow', mage: 'staff' }[cls];
  const tree = D.SKILL_TREES[cls].filter((k) => k.kind !== 'passive' && k.reqLvl <= level && !k.path && !k.wreq).slice(0, 8);
  const eq = { weapon: I.genItem({ slot: 'weapon', rarity: 'blue', lvl: level - 1, cls, wtype: wt }) };
  for (const sl of ['helmet', 'top', 'pants', 'boots']) eq[sl] = I.genItem({ slot: sl, rarity: 'green', lvl: level - 1, cls });
  return { id: o.id, name: o.name, cls, level, alloc: { str: level, end: level, dex: level, spr: 0, int: cls === 'mage' || cls === 'cleric' ? level : 0 }, equip: eq,
    skills: Object.fromEntries(tree.map((k) => [k.id, 2])), hotbar: tree.map((k) => k.id), bag: [{ type: 'cons', key: o.pot || 'hp3', qty: o.pots ?? 3 }], pouch: {}, ...o.extra };
}
// in-process Supabase stand-in (read-only hero rows + the submit_honor RPC)
export function mockSupa(rows) {
  const calls = [];
  return { on: true, calls, rows,
    async loadHero(id, tk) { calls.push(['load', id, !!tk]); const r = rows[id]; return r ? { id, user_id: r.user, level: r.data.level, data: r.data } : null; },
    async submitHonor(tk, a) { calls.push(['honor', a]); return { ok: true, awarded: a.amount, total: a.amount, bracket: a.bracket }; },
    async knobs() { return {}; } };
}
