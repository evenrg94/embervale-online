// Chat filter hook. Return {text} (possibly masked) or {drop: true, why}. Keep it simple and replaceable:
// a hosted moderation API or a bigger list can be plugged in here without touching the server.
const WORDS = (process.env.MP_FILTER_WORDS || 'fuck,shit,cunt,bitch,nigger,nigga,faggot,retard,whore,slut').split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' };
const norm = (s) => s.toLowerCase().replace(/[013457@$]/g, (c) => LEET[c] || c);
const RE = WORDS.length ? new RegExp(`(${WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi') : null;

export function filterChat(text) {
  if (/(https?:\/\/|www\.)\S+/i.test(text) && /(free|gold|cheap|buy)/i.test(text)) return { drop: true, why: 'Links that look like gold selling are blocked.' };
  if (text.length > 12 && text.replace(/[^A-Z]/g, '').length / text.replace(/[^A-Za-z]/g, '').length > 0.8) text = text.toLowerCase(); // shouting
  if (!RE) return { text };
  // mask on the normalised copy, same positions (normalisation is 1:1 per char)
  const n = norm(text); let out = ''; let i = 0;
  n.replace(RE, (m, _g, at) => { out += text.slice(i, at) + m[0] + '*'.repeat(m.length - 1); i = at + m.length; return m; });
  return { text: out + text.slice(i) };
}
