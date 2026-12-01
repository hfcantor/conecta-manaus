// CONECTA MANAUS ADMIN — app separado, só para o dono/administrador.
// Usa o mesmo banco (Supabase) e as mesmas telas do painel; a segurança vem das regras do banco (tabela admins).
import { html, icon, mount, $, $$, toast } from './js/ui.js';
import { configProblem, initClient } from './js/supabase.js';
import * as api from './js/api.js';
import { adminView } from './js/views/admin.js';
import { profileView } from './js/views/profile.js';
import { postView } from './js/views/feed.js';
import { notificationsView } from './js/views/notifications.js';
import { resetPasswordView } from './js/views/auth.js';
import { pushSupported, pushState, enablePush, syncPushOnLogin } from './js/push.js';

const app = document.getElementById('app');
const state = { user: null, admin: false, community: null, isAdminApp: true };

const routes = [
  [/^\/?$/, null, 'resumo'],
  [/^\/admin(?:\/(.*))?$/, adminView, null],
  [/^\/profissional\/([0-9a-f-]{36})\/?$/i, profileView, ''],
  [/^\/post\/([0-9a-f-]{36})\/?$/i, postView, ''],
  [/^\/notificacoes\/?$/, notificationsView, ''],
  [/^\/nova-senha\/?$/, resetPasswordView, ''],
];

let token = 0, navCount = 0;
const parseHash = () => {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = raw.split('?');
  return { path: path || '/', query: new URLSearchParams(qs) };
};

const ctx = {
  state,
  navigate(path, { replace = false } = {}) {
    // telas do site público que não existem aqui (buscar, feed, cadastrar…) abrem no site
    const p = path.startsWith('/') ? path : '/' + path;
    if (!routes.some(([re]) => re.test(p.split('?')[0])) && !p.startsWith('/entrar')) {
      window.open((window.PLANALTO_CONFIG?.PUBLIC_SITE_URL || 'https://conecta-manaus.netlify.app') + '/#' + p, '_blank', 'noopener');
      return;
    }
    const target = '#' + (p.startsWith('/entrar') ? '/admin/resumo' : p);
    if (replace) { location.replace(target); return; }
    if (location.hash === target) { render(); return; }
    location.hash = target;
  },
  rerender: () => render(),
  setCommunity() {},
  hasHistory: () => navCount > 0,
  refreshBadges: () => refreshBadges(),
};

async function render() {
  const my = ++token;
  const { path, query } = parseHash();
  const isCurrent = () => my === token;
  // admin com verificação em 2 etapas ligada, mas entrou só com a senha: pede o código
  if (state.user && state.adminRow && state.needMfa) { markNav(''); await mfaGate(isCurrent); return; }
  // sem login ou sem ser admin: sempre a tela de entrada do painel
  if (!state.user || !state.admin) {
    markNav('');
    await adminView({ el: app, ctx, params: [''], query, isCurrent });
    return;
  }
  for (const [re, view, nav] of routes) {
    const m = path.match(re);
    if (!m) continue;
    if (!view) { location.replace('#/admin/resumo'); return; }
    const tab = view === adminView ? ((m[1] ?? 'resumo').split('/')[0] || 'resumo') : nav;
    markNav(tab);
    document.title = 'Conecta Manaus Admin';
    try { await view({ el: app, ctx, params: m.slice(1), query, isCurrent }); }
    catch (err) {
      console.error(err);
      if (isCurrent()) mount(app, html`<div class="container" style="padding-top:24px"><div class="card empty error-state"><h3>Ops! Algo deu errado</h3>
        <a class="btn btn-primary" href="#/admin/resumo">Voltar ao resumo</a></div></div>`);
    }
    return;
  }
  location.replace('#/admin/resumo');
}

function markNav(name) {
  $$('[data-nav]').forEach((a) => { if (a.dataset.nav === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
}

window.addEventListener('admin-security-changed', async () => { await refreshAdmin(); refreshBadges(); });
window.addEventListener('hashchange', () => {
  navCount++;
  render().then(() => { window.scrollTo({ top: 0 }); });
});

// ---------- verificação em 2 etapas ----------
const autoSent = new Set();   // manda o código sozinho só 1 vez por canal a cada abertura do app
const codeInput = (big = true) => html`<input class="input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000"
  style="${big ? 'font-size:2rem;letter-spacing:.5em' : 'font-size:1.4rem;letter-spacing:.3em'};text-align:center;font-weight:800">`;

// botão "Reenviar" com contagem de 60 s
function cooldown(btn, secs = 60) {
  const label = btn.dataset.label || btn.textContent; btn.dataset.label = label;
  let n = secs; btn.disabled = true; btn.textContent = `${label} (${n}s)`;
  const t = setInterval(() => { n--; if (n <= 0 || !btn.isConnected) { clearInterval(t); btn.disabled = false; btn.textContent = label; } else btn.textContent = `${label} (${n}s)`; }, 1000);
}

async function mfaGate(isCurrent, mode) {
  let factor = null;
  try { factor = await api.mfaVerifiedFactor(); } catch { /* segue */ }
  if (!isCurrent()) return;
  const ch = mode ?? state.mfaMethod;
  const out = () => api.signOut();
  const CH = {
    email: { ok: !!state.mfaEmail, ico: 'mail', cls: 'mail', title: 'Código por e-mail', dest: state.mfaEmail, where: 'para o e-mail', send: () => api.emailSendCode(), sent: 'Código enviado. Veja seu e-mail (e a caixa de spam).' },
    whatsapp: { ok: !!state.mfaPhone, ico: 'message-circle', cls: 'wa', title: 'Código pelo WhatsApp', dest: state.mfaPhone, where: 'para o WhatsApp', send: () => api.waSendCode(), sent: 'Código enviado no WhatsApp.' },
  }[ch];
  if (CH?.ok) {
    const alts = [state.mfaEmail && ch !== 'email' ? ['email', 'Receber o código por e-mail'] : null,
      state.mfaPhone && ch !== 'whatsapp' ? ['whatsapp', 'Receber o código no WhatsApp'] : null,
      factor ? ['totp', 'Usar o app autenticador'] : null].filter(Boolean);
    mount(app, html`<div class="container"><div class="card auth-card route-enter">
      <div class="success-hero" style="padding:6px 0 4px"><div class="big-ico ${CH.cls}">${icon(CH.ico, { size: 40 })}</div>
        <h2>${CH.title}</h2>
        <p class="muted" style="margin:0">Mandamos um código de 6 números ${CH.where} <b>${CH.dest}</b>.</p></div>
      <form novalidate data-mfa style="margin-top:14px">${codeInput()}
        <span class="field-error" data-err hidden role="alert"></span>
        <button class="btn btn-primary btn-xl btn-block" type="submit" style="margin-top:12px">ENTRAR</button></form>
      <p class="center" style="margin:12px 0 0"><button class="btn btn-outline btn-sm" type="button" data-resend>${icon('refresh-cw', { size: 16 })} Reenviar código</button></p>
      ${alts.map(([m, label]) => html`<p class="center" style="margin:8px 0 0"><button class="btn btn-ghost btn-sm" type="button" data-alt="${m}">${label}</button></p>`)}
      <p class="center"><button class="btn btn-ghost btn-sm" type="button" data-out>Sair</button></p></div></div>`);
    $('[data-out]', app).addEventListener('click', out);
    $$('[data-alt]', app).forEach((b) => b.addEventListener('click', () => { autoSent.delete(b.dataset.alt); mfaGate(isCurrent, b.dataset.alt); }));
    const f = $('[data-mfa]', app); const er = $('[data-err]', f); const resend = $('[data-resend]', app);
    const showErr = (m) => { er.hidden = false; er.textContent = m; };
    const sendNow = async () => {
      resend.disabled = true;
      try { await CH.send(); er.hidden = true; toast(CH.sent, 'success'); cooldown(resend); }
      catch (e) { showErr(e.message); resend.disabled = false; if (/Aguarde/.test(e.message)) cooldown(resend); }
    };
    resend.addEventListener('click', sendNow);
    if (!autoSent.has(ch)) { autoSent.add(ch); sendNow(); } else cooldown(resend, 30);
    f.code.focus();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button[type=submit]', f); btn.disabled = true;
      try { await api.waVerify(f.code.value); await refreshAdmin(); render(); }
      catch (x) { showErr(x.message || 'Código errado.'); btn.disabled = false; f.code.select(); }
    });
    return;
  }
  mount(app, html`<div class="container"><div class="card auth-card route-enter">
    <div class="success-hero" style="padding:6px 0 4px"><div class="big-ico">${icon('key-round', { size: 40 })}</div>
      <h2>Código do app autenticador</h2>
      <p class="muted" style="margin:0">Abra o Google/Microsoft Authenticator e digite o código de 6 números do <b>Conecta Manaus Admin</b>.</p></div>
    ${factor ? html`<form novalidate data-mfa style="margin-top:14px">${codeInput()}
      <span class="field-error" data-err hidden role="alert"></span>
      <button class="btn btn-primary btn-xl btn-block" type="submit" style="margin-top:12px">ENTRAR</button></form>`
      : html`<p class="muted">Nenhum app autenticador cadastrado nesta conta. Veja “Recuperação de acesso” em SEGURANCA.md.</p>`}
    ${state.mfaEmail ? html`<p class="center" style="margin:8px 0 0"><button class="btn btn-ghost btn-sm" type="button" data-alt="email">Receber o código por e-mail</button></p>` : ''}
    <p class="center"><button class="btn btn-ghost btn-sm" type="button" data-out>Sair</button></p></div></div>`);
  $('[data-out]', app).addEventListener('click', out);
  $('[data-alt]', app)?.addEventListener('click', () => mfaGate(isCurrent, 'email'));
  const f = $('[data-mfa]', app); if (!f) return;
  f.code.focus();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button', f); btn.disabled = true;
    try { await api.mfaVerify(factor.id, f.code.value); await refreshAdmin(); render(); }
    catch { const er = $('[data-err]', f); er.hidden = false; er.textContent = 'Código errado ou vencido. Use o código que está aparecendo agora no app.'; btn.disabled = false; f.code.select(); }
  });
}

async function refreshAdmin() {
  state.adminRow = state.user ? await api.isAdmin(state.user.id) : false;   // está na tabela admins?
  const st = state.adminRow ? await api.adminSecurityStatus() : null;
  state.needMfa = !!(st && st.mfa_required && !st.ok);
  state.admin = !!(st && st.ok);
  state.mfaOn = !!st?.mfa_required;
  state.mfaMethod = st?.method ?? 'totp';
  state.mfaPhone = st?.whatsapp ?? null;
  state.mfaEmail = st?.email ?? null;
  if (state.admin) api.adminTouch();   // registra o acesso administrativo
}

// ---------- contadores ----------
const setBadge = (el, n) => { if (!el) return; el.hidden = !n; el.textContent = n > 99 ? '99+' : String(n || ''); };
async function refreshBadges() {
  if (!state.user || !state.admin) return;
  const [b, ov] = await Promise.all([api.myBadges(), api.adminOverview().catch(() => null)]);
  setBadge($('#bell-badge'), Number(b.notifications) || 0);
  setBadge($('#tab-security'), state.mfaOn ? 0 : 1);   // lembrete enquanto a 2 etapas estiver desligada
  setBadge($('#tab-pending'), Number(ov?.pending) || 0);
  setBadge($('#tab-reports'), Number(ov?.reports_open) || 0);
  const total = (Number(ov?.pending) || 0) + (Number(ov?.reports_open) || 0);
  try { if ('setAppBadge' in navigator) { total ? navigator.setAppBadge(total) : navigator.clearAppBadge(); } } catch { /* ok */ }
}
let timer = null, stopNotif = null;
function startLive() {
  clearInterval(timer); stopNotif?.(); stopNotif = null;
  $$('.logged-only').forEach((x) => { x.hidden = !(state.user && state.admin); });
  if (!state.user || !state.admin) return;
  refreshBadges();
  timer = setInterval(() => { if (document.visibilityState === 'visible') refreshBadges(); }, 45000);
  stopNotif = api.watchNotifications(state.user.id, (n) => { refreshBadges(); if (document.visibilityState === 'visible') toast(n.title, 'info'); });
  syncPushOnLogin();
  setTimeout(askPush, 2000);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshBadges(); });

async function askPush() {
  if (!pushSupported() || (await pushState()) !== 'off' || document.getElementById('push-ask')) return;
  try { if (Date.now() < Number(localStorage.getItem('pca.pushAskLater') || 0)) return; } catch { /* ok */ }
  const box = document.createElement('div');
  box.id = 'push-ask'; box.className = 'push-ask'; box.setAttribute('role', 'dialog');
  box.innerHTML = html`<span class="push-ask-ico">${icon('bell', { size: 24 })}</span>
    <div class="push-ask-txt"><b>Avisos do painel no celular</b><span>Receba na hora: cadastro novo para aprovar, denúncia e pagamento de VIP.</span></div>
    <div class="push-ask-btns"><button class="btn btn-primary btn-sm" type="button" data-yes>Ativar</button><button class="btn btn-ghost btn-sm" type="button" data-no>Agora não</button></div>`.s;
  document.body.appendChild(box);
  box.querySelector('[data-no]').onclick = () => { box.remove(); try { localStorage.setItem('pca.pushAskLater', String(Date.now() + 3 * 864e5)); } catch { /* ok */ } };
  box.querySelector('[data-yes]').onclick = async () => {
    try { await enablePush(); toast('Avisos do painel ligados neste celular.', 'success'); } catch (e) { toast(e?.userMessage ?? 'Não foi possível ativar.', 'error'); }
    box.remove();
  };
}

// ---------- instalar ----------
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; $('#install-btn')?.classList.add('show'); });
$('#install-btn')?.addEventListener('click', async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt(); await deferredInstall.userChoice.catch(() => {}); deferredInstall = null; $('#install-btn').classList.remove('show');
});
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !/^(localhost|127\.)/.test(location.hostname)) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

// ---------- início ----------
async function boot() {
  $$('[data-i]').forEach((s) => { s.innerHTML = icon(s.dataset.i, { size: 24 }).s; });
  const site = window.PLANALTO_CONFIG?.PUBLIC_SITE_URL; if (site) $('#site-link').href = site;
  if (configProblem()) { mount(app, html`<div class="container"><div class="card empty"><h3>Configuração do banco ausente</h3></div></div>`); return; }
  initClient();
  const setUser = async (session) => {
    const prev = state.user?.id ?? null;
    state.user = session?.user ?? null;
    await refreshAdmin();
    const changed = prev !== (state.user?.id ?? null);
    startLive();
    return changed;
  };
  try { await setUser(await api.getSession()); } catch { /* visitante */ }
  api.onAuthChange((event, session) => {
    setTimeout(async () => {
      if (event === 'PASSWORD_RECOVERY') { await setUser(session); location.hash = '#/nova-senha'; return; }
      const wasAdmin = state.admin;
      const changed = await setUser(session);
      if (changed || wasAdmin !== state.admin) render();
    }, 0);
  });
  if (location.search.includes('code=')) history.replaceState(null, '', location.pathname + (location.hash || '#/admin/resumo'));
  if (!location.hash || location.hash === '#/' || location.hash === '#') location.replace('#/admin/resumo');
  await render();
}
boot();
