// Accounts UI: the sign-in gate shown before the title screen, and the in-game account panel
// (sign out, change password, upload device heroes, report a bug). Own DOM + CSS, injected here.
// Boot (game.js): await Net.init(); await AUTH.gate(); UI.showTitle();
import { Net, INITIAL_HASH, VERSION } from './net.js';
import { state as G } from './items.js';
import { runDiag, logDiag, explain } from './diag.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CLS = { fighter: 'Fighter', cleric: 'Cleric', archer: 'Archer', mage: 'Mage' };
const MIN_PW = 8;

let mode = 'none'; // 'user' | 'offline' | 'none'
export const currentUser = () => Net.user;
export const isOffline = () => mode === 'offline';

// ---------------------------------------------------------------- styles
const CSS = `
.au-ov{position:fixed;inset:0;z-index:80;overflow:auto;touch-action:pan-y;-webkit-overflow-scrolling:touch;display:flex;align-items:flex-start;justify-content:center;
 padding:calc(18px + env(safe-area-inset-top,0px)) 12px calc(18px + env(safe-area-inset-bottom,0px));color:#f3e9d8;font:15px/1.4 "Nunito Sans",system-ui,sans-serif;
 background:radial-gradient(900px 520px at 50% -5%,#6a3012 0%,transparent 70%),radial-gradient(700px 400px at 50% 115%,#3a1a0a 0%,transparent 70%),#120c08}
.au-ov.au-modal{z-index:75;background:#0a0604d9}
.au-ov *{box-sizing:border-box;user-select:text;-webkit-user-select:text}
.au-wrap{width:min(440px,100%);margin:auto 0;display:flex;flex-direction:column;align-items:center}
.au-logo{text-align:center;margin:0 0 14px}
.au-logo h1{margin:0;font:800 clamp(34px,9vw,54px)/1.05 Cinzel,Georgia,serif;letter-spacing:.02em;background:linear-gradient(#fff6d0,#f0c060 45%,#b8722a 70%,#ffe0a0);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 3px 0 #3a1a08) drop-shadow(0 0 22px #ff7a2a66)}
.au-logo p{margin:2px 0 0;color:#f5d58a;font:600 11px Cinzel,serif;letter-spacing:.24em;text-transform:uppercase;opacity:.85}
.au-card{position:relative;width:100%;padding:18px 18px 16px;border-radius:14px;border:2px solid transparent;
 background:linear-gradient(#2e2016f4,#1b120cf6) padding-box,linear-gradient(180deg,#fff3c4 0%,#e6b860 28%,#8a5a1e 52%,#d8a850 74%,#fff0b0 100%) border-box;
 box-shadow:0 0 0 1px #000a,0 8px 30px #000c,inset 0 1px 0 #ffffff18}
.au-card::before,.au-card::after{content:"";position:absolute;top:-6px;width:10px;height:10px;transform:rotate(45deg);background:radial-gradient(circle at 35% 35%,#ffd0d0,#e0283a 45%,#5a0810);border:1.5px solid #f5d58a;box-shadow:0 0 6px #ff4a4a88}
.au-card::before{left:-6px}.au-card::after{right:-6px}
.au-card h2{margin:0 0 4px;font:800 21px Cinzel,Georgia,serif;color:#f5d58a;text-shadow:0 2px 0 #000;letter-spacing:.02em}
.au-card h3{margin:16px 0 6px;font:700 15px Cinzel,Georgia,serif;color:#e0b25a;letter-spacing:.04em;border-bottom:1px solid #5a443088;padding-bottom:4px}
.au-sub{margin:0 0 12px;color:#b9a78e;font-size:14px}
.au-f{display:grid;gap:4px;margin:0 0 10px}
.au-f label{font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#e0b25a}
.au-f input,.au-f textarea{width:100%;min-height:44px;padding:9px 12px;font:16px "Nunito Sans",system-ui,sans-serif;color:#f3e9d8;background:#0f0a07;border:1.5px solid #5a4430;border-radius:9px;outline:none}
.au-f textarea{min-height:110px;resize:vertical}
.au-f input:focus,.au-f textarea:focus{border-color:#e0b25a;box-shadow:0 0 0 3px #e0b25a33}
.au-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:8px 16px;border-radius:9px;border:1px solid transparent;cursor:pointer;
 background:linear-gradient(#45321f,#2a1c12) padding-box,linear-gradient(#a8783a,#4a3018) border-box;font:800 14px "Nunito Sans",system-ui,sans-serif;color:#f3e9d8;text-shadow:0 1px 1px #000;box-shadow:0 2px 0 #0008,inset 0 1px 0 #ffffff1c}
.au-btn.pri{width:100%;font:800 17px Cinzel,Georgia,serif;letter-spacing:.04em;background:linear-gradient(#ffd98a,#d0902e 55%,#a8661c) padding-box,linear-gradient(#fff4c8,#8a5a1e) border-box;color:#2a1608;text-shadow:0 1px 0 #ffe8b088}
.au-btn.wide{width:100%}
.au-btn.bad{color:#ffb0a8}
.au-btn:disabled{opacity:.5;cursor:default}
.au-btn:focus-visible,.au-link:focus-visible{outline:2px solid #f5d58a;outline-offset:2px}
.au-link{background:none;border:0;padding:6px 2px;color:#f5d58a;font:700 14px "Nunito Sans",system-ui,sans-serif;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.au-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between}
.au-or{display:flex;align-items:center;gap:10px;margin:14px 0 10px;color:#b9a78e;font-size:12px;letter-spacing:.12em;text-transform:uppercase}
.au-or::before,.au-or::after{content:"";flex:1;height:1px;background:linear-gradient(90deg,transparent,#8a6a3a,transparent)}
.au-msg{margin:0 0 10px;padding:9px 12px;border-radius:9px;font-size:14px}
.au-msg.err{background:#4a120c88;border:1px solid #c0503a;color:#ffd0c8}
.au-msg.ok{background:#16381a88;border:1px solid #4a9a4a;color:#d0f5c8}
.au-msg.info{background:#3a2a1288;border:1px solid #8a6a3a;color:#f3e2c0}
.au-heroes{display:grid;gap:6px;margin:6px 0 12px}
.au-hero{display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid #5a4430;border-radius:9px;background:#0005;cursor:pointer}
.au-hero input{width:20px;height:20px;accent-color:#e0b25a}
.au-hero b{font-family:Cinzel,serif}
.au-x{position:absolute;top:8px;right:8px;width:36px;height:36px;border-radius:50%;border:1px solid #8a6a3a;background:#1a120c;color:#f3e9d8;font-size:16px;cursor:pointer}
.au-tag{display:inline-block;font-size:11px;font-weight:800;border:1px solid #e0b25a;color:#f5d58a;border-radius:999px;padding:0 8px;margin-left:6px;vertical-align:2px}
.au-small{font-size:12px;color:#b9a78e}
.au-ac{display:flex;gap:6px;flex-wrap:wrap}
`;
function injectCss() {
  if (document.getElementById('au-css')) return;
  const st = document.createElement('style'); st.id = 'au-css'; st.textContent = CSS; document.head.appendChild(st);
}
function overlay(cls = '') {
  injectCss();
  const ov = document.createElement('div');
  ov.className = 'au-ov ' + cls;
  // keep typing out of the game's keyboard shortcuts
  ['keydown', 'keyup'].forEach((t) => ov.addEventListener(t, (e) => e.stopPropagation()));
  document.body.appendChild(ov);
  return ov;
}
const msgHtml = (m) => (m ? `<p class="au-msg ${m.kind || 'err'}" role="${m.kind === 'ok' ? 'status' : 'alert'}">${esc(m.text)}</p>` : '');
function friendly(e) {
  const m = (e && (e.message || e.error_description || e)) + '';
  if (/invalid login credentials/i.test(m)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(m)) return 'Please confirm your email first: open the link we sent you.';
  if (/rate limit|too many|security purposes/i.test(m)) return 'Too many attempts. Please wait a minute and try again.';
  if (/password should be at least|weak password/i.test(m)) return `Choose a longer password (at least ${MIN_PW} characters).`;
  if (/should be different/i.test(m)) return 'The new password must be different from the old one.';
  if (/unable to validate email|invalid email|valid email/i.test(m)) return 'That email address doesn\'t look right.';
  if (/failed to fetch|load failed|network/i.test(m)) return 'Can\'t reach the game server. Try again, or run the connection test: evenrg94.github.io/embervale-online/diag.html';
  if (/session missing|auth session/i.test(m)) return 'Your reset link has expired. Request a new one.';
  return m;
}
function busy(form, on) { form.querySelectorAll('button,input,textarea').forEach((b) => { b.disabled = on; }); }
function cleanHash() { try { if (location.hash) history.replaceState(null, '', location.pathname + location.search); } catch {} }
function hashParams() {
  const h = (INITIAL_HASH || '').replace(/^#/, '').replace(/^reset&?/, '');
  try { return new URLSearchParams(h); } catch { return new URLSearchParams(); }
}

// ---------------------------------------------------------------- the gate
// Resolves with {mode:'user', user} or {mode:'offline'} once the player is in.
export function gate() {
  injectCss();
  installHooks();
  if (!Net.client) { mode = 'offline'; return Promise.resolve({ mode: 'offline', reason: 'unreachable' }); }
  return new Promise((resolve) => {
    const ov = overlay();
    let email = '';
    const hp = hashParams();
    let flash = null;
    if (hp.get('error_description') || hp.get('error')) {
      const d = (hp.get('error_description') || hp.get('error')).replace(/\+/g, ' ');
      flash = { kind: 'err', text: /expired|invalid/i.test(d) ? 'That email link is invalid or has expired. Request a new one below.' : d };
    }
    const justConfirmed = hp.get('type') === 'signup' || hp.get('type') === 'email_change' || hp.get('type') === 'magiclink';
    // a guest (anonymous) session that just confirmed its new email: it still needs a password
    const pend = Net.upgradePending;
    let needPw = !!Net.user && (hp.get('type') === 'email_change' || (!!pend && pend === (Net.user.email || '').toLowerCase()));
    const guest = () => !Net.user && !!Net.anonUser;
    const localList = () => (G.store?.chars || []).filter((c) => !c._owner);
    if (pend && !email) email = pend;
    const guestNote = () => { const L = localList(); return guest() ? `<p class="au-msg info">You're playing as a guest${L.length ? ` with ${L.map((c) => `<b>${esc(c.name)}</b> (Lv ${c.level | 0})`).join(', ')}` : ''}. Create an account with your email to keep ${L.length > 1 ? 'them' : L.length ? 'it' : 'your progress'}: nothing is lost. Already have an account? Log in and you can copy ${L.length > 1 ? 'these heroes' : 'this hero'} into it.</p>` : ''; };
    cleanHash();

    const done = () => { ov.remove(); mode = Net.user ? 'user' : 'offline'; resolve(Net.user ? { mode: 'user', user: Net.user } : { mode: 'offline' }); };
    const frame = (inner) => {
      ov.innerHTML = `<div class="au-wrap"><div class="au-logo"><h1>Embervale</h1><p>Online</p></div><div class="au-card">${inner}</div><p style="margin:10px 0 0;font-size:12px;opacity:.55;text-align:center">Embervale Online ${VERSION}</p></div>`;
      const f = ov.querySelector('input'); if (f && matchMedia('(pointer:fine)').matches) f.focus();
    };
    const $ = (s) => ov.querySelector(s);
    const on = (sel, ev, fn) => { const el = $(sel); if (el) el[ev] = fn; };
    const links = () => { ov.querySelectorAll('[data-go]').forEach((b) => { b.onclick = (e) => { e.preventDefault(); flash = null; show(b.dataset.go); }; }); on('#auOffline', 'onclick', () => { mode = guest() ? 'guest' : 'offline'; ov.remove(); resolve({ mode }); }); };
    const offlineHtml0 = `<div class="au-or">or</div><button class="au-btn wide" id="auOffline" type="button">Play offline (no cloud save)</button><p class="au-small" style="margin:8px 0 0;text-align:center">Offline heroes stay on this device. You can upload them to an account later.</p>`;
    const guestHtml = `<div class="au-or">or</div><button class="au-btn wide" id="auOffline" type="button">Continue as guest</button><p class="au-small" style="margin:8px 0 0;text-align:center">Guest heroes keep saving online, but only this device can reach them.</p>`;
    const offlineHtml = { toString: () => (guest() ? guestHtml : offlineHtml0) };

    const views = {
      login() {
        frame(`<h2>Welcome back</h2><p class="au-sub">Log in to play with your heroes on any device.</p>${msgHtml(flash)}${guestNote()}
          <form id="auForm" novalidate>
            <div class="au-f"><label for="auEmail">Email</label><input id="auEmail" type="email" autocomplete="email" inputmode="email" required value="${esc(email)}"></div>
            <div class="au-f"><label for="auPw">Password</label><input id="auPw" type="password" autocomplete="current-password" required></div>
            <button class="au-btn pri" type="submit">Log in</button>
          </form>
          <div class="au-row" style="margin-top:8px"><button class="au-link" data-go="register" type="button">Create account</button><button class="au-link" data-go="forgot" type="button">Forgot password?</button></div>
          ${offlineHtml}`);
        links();
        on('#auForm', 'onsubmit', async (e) => {
          e.preventDefault(); email = $('#auEmail').value.trim(); const pw = $('#auPw').value;
          if (!email || !pw) { flash = { text: 'Enter your email and password.' }; return show('login'); }
          busy(e.target, true);
          try { await Net.signIn(email, pw); flash = null; await afterIn(); }
          catch (err) {
            flash = { text: friendly(err) };
            if (/not confirmed/i.test(err.message || '')) return show('checkEmail');
            show('login');
            // can't reach the server: run the connection test in the background and show its code
            if (/failed to fetch|load failed|network/i.test(String(err?.message || err))) {
              const mail = email;
              runDiag().then(async (rep) => {
                await logDiag(rep, { email: mail, source: 'login', ver: VERSION, extra: { error: String(err?.message || err).slice(0, 160) } });
                flash = { text: `Can't reach the game server. Diagnostic code: ${rep.code} (send it to the game owner). ${explain(rep.code)}` };
                if ($('#auForm')) show('login');
              }).catch(() => {});
            }
          }
        });
      },
      register() {
        if (guest()) {
          frame(`<h2>Create account</h2>${msgHtml(flash)}${guestNote()}
          <form id="auForm" novalidate>
            <div class="au-f"><label for="auEmail">Email</label><input id="auEmail" type="email" autocomplete="email" inputmode="email" required value="${esc(email)}"></div>
            <p class="au-small" style="margin:-2px 0 10px">We'll email you a link. Open it, then choose your password. Your heroes stay exactly as they are.</p>
            <button class="au-btn pri" type="submit">Create account</button>
          </form>
          <div class="au-row" style="margin-top:8px"><button class="au-link" data-go="login" type="button">I already have an account</button></div>
          ${offlineHtml}`);
          links();
          on('#auForm', 'onsubmit', async (e) => {
            e.preventDefault(); email = $('#auEmail').value.trim();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { flash = { text: 'Enter a valid email address.' }; return show('register'); }
            busy(e.target, true);
            try {
              const r = await Net.upgradeGuest(email);
              flash = null;
              if (r.needsConfirm) show('checkEmail'); else { needPw = true; show('reset'); }
            } catch (err) { flash = { text: friendly(err) }; show(err.code === 'exists' ? 'login' : 'register'); }
          });
          return;
        }
        frame(`<h2>Create account</h2><p class="au-sub">Your heroes are saved to your account, so you can play on your phone and your computer.</p>${msgHtml(flash)}
          <form id="auForm" novalidate>
            <div class="au-f"><label for="auEmail">Email</label><input id="auEmail" type="email" autocomplete="email" inputmode="email" required value="${esc(email)}"></div>
            <div class="au-f"><label for="auPw">Password</label><input id="auPw" type="password" autocomplete="new-password" minlength="${MIN_PW}" required placeholder="At least ${MIN_PW} characters"></div>
            <div class="au-f"><label for="auPw2">Repeat password</label><input id="auPw2" type="password" autocomplete="new-password" required></div>
            <button class="au-btn pri" type="submit">Create account</button>
          </form>
          <div class="au-row" style="margin-top:8px"><button class="au-link" data-go="login" type="button">I already have an account</button></div>
          ${offlineHtml}`);
        links();
        on('#auForm', 'onsubmit', async (e) => {
          e.preventDefault(); email = $('#auEmail').value.trim(); const pw = $('#auPw').value, pw2 = $('#auPw2').value;
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { flash = { text: 'Enter a valid email address.' }; return show('register'); }
          if (pw.length < MIN_PW) { flash = { text: `Choose a password with at least ${MIN_PW} characters.` }; return show('register'); }
          if (pw !== pw2) { flash = { text: 'The two passwords don\'t match.' }; return show('register'); }
          busy(e.target, true);
          try {
            const r = await Net.signUp(email, pw);
            if (r.needsConfirm) { flash = null; show('checkEmail'); } else { flash = null; await afterIn(); }
          } catch (err) { flash = { text: friendly(err) }; show(err.code === 'exists' ? 'login' : 'register'); }
        });
      },
      checkEmail() {
        frame(`<h2>Check your email</h2>${msgHtml(flash)}
          <p class="au-sub">We sent a confirmation link to <b style="color:#f3e9d8">${esc(email || 'your email')}</b>. ${guest() ? 'Open it to confirm your account, then choose a password. Your guest heroes move into the account automatically.' : 'Open it on this device to confirm your account. You\'ll come back here already logged in.'}</p>
          <p class="au-small">No email after a few minutes? Check your spam folder, or send it again.</p>
          <div class="au-ac" style="margin:12px 0"><button class="au-btn" id="auResend" type="button"${email ? '' : ' disabled'}>Send it again</button><button class="au-btn" data-go="login" type="button">Back to log in</button></div>
          ${offlineHtml}`);
        links();
        on('#auResend', 'onclick', async (e) => {
          e.target.disabled = true;
          try { await Net.resendConfirm(email); flash = { kind: 'ok', text: 'Sent! Check your inbox.' }; } catch (err) { flash = { text: friendly(err) }; }
          show('checkEmail');
        });
      },
      forgot() {
        frame(`<h2>Forgot password</h2><p class="au-sub">Enter your account email and we'll send you a link to choose a new password.</p>${msgHtml(flash)}
          <form id="auForm" novalidate>
            <div class="au-f"><label for="auEmail">Email</label><input id="auEmail" type="email" autocomplete="email" inputmode="email" required value="${esc(email)}"></div>
            <button class="au-btn pri" type="submit">Send reset link</button>
          </form>
          <div class="au-row" style="margin-top:8px"><button class="au-link" data-go="login" type="button">Back to log in</button></div>`);
        links();
        on('#auForm', 'onsubmit', async (e) => {
          e.preventDefault(); email = $('#auEmail').value.trim();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { flash = { text: 'Enter a valid email address.' }; return show('forgot'); }
          busy(e.target, true);
          try { await Net.sendReset(email); flash = null; show('forgotSent'); } catch (err) { flash = { text: friendly(err) }; show('forgot'); }
        });
      },
      forgotSent() {
        frame(`<h2>Check your email</h2><p class="au-sub">If <b style="color:#f3e9d8">${esc(email)}</b> has an account, a reset link is on its way. Open it and you'll be asked to choose a new password.</p>
          <div class="au-ac"><button class="au-btn" data-go="login" type="button">Back to log in</button></div>`);
        links();
      },
      reset() {
        const forced = Net.mustReset && !Net.recovery;
        frame(`<h2>${needPw ? 'Set your password' : forced ? 'Choose your own password' : 'Choose a new password'}</h2>
          <p class="au-sub">${needPw ? `Email confirmed: your account is <b style="color:#f3e9d8">${esc(Net.user?.email)}</b> and your heroes are in it. Choose a password to log in on other devices.` : forced ? 'You signed in with a temporary password from support. Pick a new one to keep using your account.' : `Signed in as <b style="color:#f3e9d8">${esc(Net.user?.email)}</b>.`}</p>${msgHtml(flash)}
          <form id="auForm" novalidate>
            <input type="email" autocomplete="username" value="${esc(Net.user?.email || '')}" hidden>
            <div class="au-f"><label for="auPw">New password</label><input id="auPw" type="password" autocomplete="new-password" minlength="${MIN_PW}" required placeholder="At least ${MIN_PW} characters"></div>
            <div class="au-f"><label for="auPw2">Repeat new password</label><input id="auPw2" type="password" autocomplete="new-password" required></div>
            <button class="au-btn pri" type="submit">Save password</button>
          </form>`);
        on('#auForm', 'onsubmit', async (e) => {
          e.preventDefault(); const pw = $('#auPw').value, pw2 = $('#auPw2').value;
          if (pw.length < MIN_PW) { flash = { text: `Choose a password with at least ${MIN_PW} characters.` }; return show('reset'); }
          if (pw !== pw2) { flash = { text: 'The two passwords don\'t match.' }; return show('reset'); }
          busy(e.target, true);
          try { await Net.setPassword(pw); if (needPw) { needPw = false; Net.clearUpgrade(); } flash = { kind: 'ok', text: 'Password saved.' }; await afterIn(true); }
          catch (err) { flash = { text: friendly(err) }; show(/expired/.test(friendly(err)) ? 'forgot' : 'reset'); }
        });
      },
      upload() {
        const L = Net.localOnly();
        frame(`<h2>Heroes on this device</h2>${msgHtml(flash)}
          <p class="au-sub">These heroes are on this device (or in your guest save) but not in your account yet. Copy them into your account to keep them safe and play them anywhere. If a name is already used in your account, a number is added.</p>
          <div class="au-heroes">${L.map((c, i) => `<label class="au-hero"><input type="checkbox" data-i="${i}" checked><span><b>${esc(c.name)}</b><br><span class="au-small">Level ${c.level | 0} ${esc(CLS[c.cls] || c.cls || '')}</span></span></label>`).join('')}</div>
          <button class="au-btn pri" id="auUp" type="button">Upload to my account</button>
          <div class="au-row" style="margin-top:8px"><button class="au-link" id="auKeep" type="button">Keep them on this device only</button></div>`);
        on('#auUp', 'onclick', async (e) => {
          const pick = [...ov.querySelectorAll('[data-i]')].filter((x) => x.checked).map((x) => L[+x.dataset.i]);
          const rest = L.filter((c) => !pick.includes(c));
          e.target.disabled = true; e.target.textContent = 'Uploading…';
          const r = await Net.uploadLocal(pick);
          Net.keepLocal(rest.concat(pick.filter((c) => !c._owner)));
          if (r.errs.length) { flash = { text: `Some heroes could not be uploaded (they stay on this device): ${r.errs.join('; ')}` }; return show('welcome'); }
          finish();
        });
        on('#auKeep', 'onclick', () => { Net.keepLocal(L); finish(); });
      },
      welcome() {
        frame(`<h2>${justConfirmed ? 'Email confirmed!' : 'Welcome'}</h2>${msgHtml(flash)}
          <p class="au-sub">You're logged in as <b style="color:#f3e9d8">${esc(Net.user?.email)}</b>. Your heroes are saved to your account.</p>
          <button class="au-btn pri" id="auGo" type="button">Enter Embervale</button>`);
        on('#auGo', 'onclick', done);
      },
    };
    function show(v) { views[v](); }
    function finish() { if (justConfirmed || flash) show('welcome'); else done(); }
    async function afterIn(fromReset) {
      if (!fromReset && (Net.mustReset || Net.recovery || needPw)) { flash = null; return show('reset'); }
      if (Net.localOnly().length) { flash = null; return show('upload'); }
      finish();
    }

    // entry point
    if (Net.recovery) {
      if (Net.user) show('reset');
      else { flash = flash || { text: 'That reset link is invalid or has expired. Request a new one.' }; show('forgot'); }
    } else if (Net.user) {
      afterIn();
    } else if (guest()) show(pend ? 'checkEmail' : 'register');
    else show('login');
  });
}

// ---------------------------------------------------------------- in-game account panel
// HTML for the game's system menu. Buttons call window.EmbervaleAuth.
export function accountMenuHtml() {
  const u = Net.user;
  const who = u ? `Signed in as <b>${esc(u.email)}</b>${Net.isAdmin ? ` <span class="au-tag">${esc(Net.role)}</span>` : ''}` : Net.anonUser ? 'Playing as a guest. Create an account to keep your heroes on any device.' : 'Playing offline: heroes are saved on this device only.';
  return `<div class="row" style="flex-wrap:wrap;gap:6px"><button class="btn sm" onclick="EmbervaleAuth.openAccountPanel()">👤 Account</button><button class="btn sm" onclick="EmbervaleAuth.openAccountPanel('bug')">🐞 Report a bug</button>${Net.isAdmin ? '<a class="btn sm" href="admin.html" target="_blank" rel="noopener">🛡️ Admin portal</a>' : ''}</div><p class="soft" style="font-size:12px;margin:4px 0 0">${who}</p>`;
}

let panelOv = null;
export function closeAccountPanel() { if (panelOv) { panelOv.remove(); panelOv = null; } }
export function openAccountPanel(focus) {
  closeAccountPanel();
  const ov = panelOv = overlay('au-modal');
  ov.addEventListener('pointerdown', (e) => { if (e.target === ov) closeAccountPanel(); });
  ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAccountPanel(); });
  const st = { pw: null, bug: null, up: null };
  const render = () => {
    const u = Net.user, dev = u ? Net.deviceOnly().concat(Net.localOnly()) : [];
    ov.innerHTML = `<div class="au-wrap" style="width:min(480px,100%)"><div class="au-card" role="dialog" aria-modal="true" aria-labelledby="auPT">
      <button class="au-x" id="auClose" aria-label="Close" type="button">✕</button>
      <h2 id="auPT">Account</h2>
      ${u ? `<p class="au-sub">Signed in as <b style="color:#f3e9d8">${esc(u.email)}</b>${Net.isAdmin ? `<span class="au-tag">${esc(Net.role)}</span>` : ''}<br>Your heroes are saved to your account automatically.</p>
        ${Net.isAdmin ? '<p style="margin:0 0 6px"><a class="au-btn" href="admin.html" target="_blank" rel="noopener">🛡️ Open the admin portal</a></p>' : ''}
        ${dev.length ? `<h3>Heroes on this device only</h3>${msgHtml(st.up)}<p class="au-small" style="margin:0 0 8px">${dev.map((c) => `<b>${esc(c.name)}</b> (Lv ${c.level | 0})`).join(', ')} ${dev.length > 1 ? 'are' : 'is'} not in your account.</p><button class="au-btn" id="auUpDev" type="button">Upload to my account</button>` : ''}
        <h3>Change password</h3>${msgHtml(st.pw)}
        <form id="auPwF" novalidate>
          <input type="email" autocomplete="username" value="${esc(u.email)}" hidden>
          <div class="au-f"><label for="auNp">New password</label><input id="auNp" type="password" autocomplete="new-password" placeholder="At least ${MIN_PW} characters"></div>
          <div class="au-f"><label for="auNp2">Repeat new password</label><input id="auNp2" type="password" autocomplete="new-password"></div>
          <button class="au-btn" type="submit">Change password</button>
        </form>`
      : `<p class="au-sub">${Net.anonUser ? 'You\'re playing as a guest. Your heroes save online, but only this device can reach them. Create an account to keep them (same heroes, nothing lost).' : 'You\'re playing offline. Heroes are saved on this device only.'}</p><button class="au-btn pri" id="auLogin" type="button">${Net.anonUser ? 'Create account or log in' : 'Log in or create account'}</button>`}
      <h3 id="auBugH">Report a bug</h3>${msgHtml(st.bug)}
      ${u ? `<form id="auBugF" novalidate>
          <div class="au-f"><label for="auBug">What happened?</label><textarea id="auBug" maxlength="4000" placeholder="What were you doing, what did you expect, and what happened instead?"></textarea></div>
          <p class="au-small" style="margin:-4px 0 8px">We'll attach your hero, zone, position, device and recent errors to help us fix it.</p>
          <button class="au-btn" type="submit">Send report</button>
        </form>` : '<p class="au-small">Log in to send bug reports from the game.</p>'}
      ${u ? `<h3>Sign out</h3><p class="au-small" style="margin:0 0 8px">Your progress is saved first. Heroes in your account stay safe online.</p><button class="au-btn bad" id="auOut" type="button">Sign out</button>` : ''}
    </div></div>`;
    const $ = (s) => ov.querySelector(s);
    $('#auClose').onclick = closeAccountPanel;
    if ($('#auLogin')) $('#auLogin').onclick = () => { try { G.saveNow?.(); } catch {} location.reload(); };
    if ($('#auUpDev')) $('#auUpDev').onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = 'Uploading…';
      const list = Net.deviceOnly().concat(Net.localOnly());
      list.forEach((c) => { delete c._owner; });
      const r = await Net.uploadLocal(list);
      Net.keepLocal(list.filter((c) => !c._owner));
      st.up = r.errs.length ? { text: r.errs.join('; ') } : { kind: 'ok', text: `Uploaded ${r.ok} hero${r.ok === 1 ? '' : 'es'}.` };
      render();
    };
    if ($('#auPwF')) $('#auPwF').onsubmit = async (e) => {
      e.preventDefault(); const a = $('#auNp').value, b = $('#auNp2').value;
      if (a.length < MIN_PW) { st.pw = { text: `Choose a password with at least ${MIN_PW} characters.` }; return render(); }
      if (a !== b) { st.pw = { text: 'The two passwords don\'t match.' }; return render(); }
      busy(e.target, true);
      try { await Net.setPassword(a); st.pw = { kind: 'ok', text: 'Password changed.' }; } catch (err) { st.pw = { text: friendly(err) }; }
      render();
    };
    if ($('#auBugF')) $('#auBugF').onsubmit = async (e) => {
      e.preventDefault(); const t = $('#auBug').value.trim();
      if (t.length < 5) { st.bug = { text: 'Please describe the problem in a few words.' }; return render(); }
      busy(e.target, true);
      const r = await Net.reportBug(t, { source: 'account-panel' });
      st.bug = r.ok ? { kind: 'ok', text: 'Thank you! Your report was sent.' } : { text: r.error || 'Could not send the report.' };
      render(); if (!r.ok) $('#auBug').value = t;
    };
    if ($('#auOut')) $('#auOut').onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = 'Saving…';
      try { G.saveNow?.(); } catch {}
      await Net.flushSaves();
      await Net.signOut();
      location.reload();
    };
  };
  render();
  if (focus === 'bug') { const h = ov.querySelector('#auBugH'); h?.scrollIntoView({ block: 'start' }); ov.querySelector('#auBug')?.focus(); }
}

// ---------------------------------------------------------------- single active session
// Entering the world claims the account and loads the newest cloud copy of the hero first.
// (Wraps G.startGame once; game.js may instead call `s = await Net.beforePlay(s)` itself.)
export function installHooks() {
  const orig = G.startGame;
  if (typeof orig !== 'function' || orig.__net) return;
  const w = async (s) => {
    let h = s;
    try { h = (await Net.beforePlay(s)) || s; } catch (e) { console.warn(e); }
    if (Net.kicked) return;
    return orig(h);
  };
  w.__net = true; w.orig = orig;
  G.startGame = w;
}

let kickOv = null;
function showKicked(k) {
  if (kickOv || typeof document === 'undefined') return;
  injectCss();
  const ov = kickOv = overlay('au-modal au-kick');
  ov.style.zIndex = 95;
  const when = k.at ? new Date(k.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  const where = k.device ? `<b style="color:#f3e9d8">${esc(k.device)}</b>${when ? ` at ${esc(when)}` : ''}` : 'another device';
  const render = (msg) => {
    ov.innerHTML = `<div class="au-wrap"><div class="au-card" role="alertdialog" aria-modal="true" aria-labelledby="auKT">
      <h2 id="auKT">${k.reason === 'stale' ? 'Your hero was saved elsewhere' : 'You signed in on another device'}</h2>
      <p class="au-sub">${k.reason === 'stale' ? `A newer save of this hero exists (from ${where}, or restored by support). This device stopped saving so it can't overwrite it.` : `Embervale was opened on ${where}. Only one device can play an account at a time, so this one stopped saving to keep your progress safe.`}</p>
      ${msg ? `<p class="au-msg err">${esc(msg)}</p>` : ''}
      <button class="au-btn pri" id="auHere" type="button">Play here instead</button>
      <div class="au-row" style="margin-top:10px;justify-content:center"><button class="au-link" id="auKOut" type="button">Sign out</button></div>
      <p class="au-small" style="margin:10px 0 0;text-align:center">"Play here instead" loads the latest cloud save on this device and stops the other one.</p>
    </div></div>`;
    ov.querySelector('#auHere').onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = 'Loading your latest save…';
      const ok = await Net.claim();
      if (!ok && Net.kicked) return render('Could not reach the server. Check your connection and try again.');
      location.reload(); // fresh start: reads the cloud save first
    };
    ov.querySelector('#auKOut').onclick = async (e) => { e.target.disabled = true; await Net.signOut(); location.reload(); };
  };
  ov.addEventListener('pointerdown', (e) => e.stopPropagation());
  render();
}
Net.onKick(showKicked);

if (typeof window !== 'undefined') window.EmbervaleAuth = { gate, openAccountPanel, closeAccountPanel, accountMenuHtml, currentUser };
