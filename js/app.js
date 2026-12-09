// CONECTA MANAUS — inicialização, roteador (#/rotas) e estado global.
import { html, icon, mount, $, $$, toast } from './ui.js';
import { configProblem, initClient } from './supabase.js';
import * as api from './api.js';
import { COMMUNITIES } from './utils.js';
import { homeView } from './views/home.js';
import { searchView } from './views/search.js';
import { profileView } from './views/profile.js';
import { registerView } from './views/register.js';
import { loginView, resetPasswordView } from './views/auth.js';
import { accountView } from './views/account.js';

import { feedView, postView } from './views/feed.js';
import { videosView } from './views/videos.js';
import { favoritosView } from './views/favoritos.js';
import { startPresence } from './presence.js';
import { initNative } from './native.js';
import { messagesView } from './views/messages.js';
import { notificationsView } from './views/notifications.js';
import { vipView } from './views/vip.js';
import { pedidosView } from './views/pedidos.js';
import { muralView } from './views/mural.js';
import { enquetesView } from './views/enquetes.js';
import { sugestoesView } from './views/sugestoes.js';
import { novidadesView } from './views/novidades.js';
import { indicarView, captureReferral, claimPendingReferral, hasPendingReferral } from './views/indicar.js';
import { syncPushOnLogin, pushSupported, pushState, enablePush } from './push.js';

const app = document.getElementById('app');

const state = {
  user: null,
  admin: false,
  community: null,
};
try { const c = localStorage.getItem('pc.community'); if (COMMUNITIES.includes(c)) state.community = c; } catch { /* sem storage */ }

// ---------------------------------------------------------------------
// Roteador
// ---------------------------------------------------------------------
const routes = [
  [/^\/?$/, homeView, 'home'],
  [/^\/buscar\/?$/, searchView, 'search'],
  [/^\/profissional\/([0-9a-f-]{36})\/?$/i, profileView, 'search'],
  [/^\/cadastrar\/?$/, registerView, 'register'],
  [/^\/entrar\/?$/, loginView, 'account'],
  [/^\/nova-senha\/?$/, resetPasswordView, 'account'],
  [/^\/minha-conta\/?$/, accountView, 'account'],
  [/^\/admin(?:\/(.*))?$/, adminMovedView, 'account'],
  [/^\/feed\/?$/, feedView, 'feed'],
  [/^\/videos\/?$/, videosView, 'feed'],
  [/^\/favoritos\/?$/, favoritosView, 'account'],
  [/^\/post\/([0-9a-f-]{36})\/?$/i, postView, 'feed'],
  [/^\/mensagens(?:\/([0-9a-f-]{36}))?\/?$/i, messagesView, 'messages'],
  [/^\/notificacoes\/?$/, notificationsView, 'account'],
  [/^\/vip\/?$/, vipView, 'vip'],
  [/^\/pedidos\/?$/, pedidosView, 'pedidos'],
  [/^\/mural\/?$/, muralView, 'mural'],
  [/^\/enquetes\/?$/, enquetesView, 'enquetes'],
  [/^\/sugestoes\/?$/, sugestoesView, 'enquetes'],
  [/^\/novidades\/?$/, novidadesView, 'enquetes'],
  [/^\/indicar\/?$/, indicarView, 'account'],
];

// O painel virou um app separado (app administrativo). Quem abrir #/admin no site é levado para lá.
function adminMovedView({ el, params }) {
  const url = (window.PLANALTO_CONFIG?.ADMIN_APP_URL || '') + '/#/admin/' + (params[0] || 'resumo');
  mount(el, html`<div class="container" style="padding-top:24px"><div class="card empty">
    <div class="empty-icon">${icon('layout-dashboard', { size: 34 })}</div>
    <h3>O painel do administrador agora é um app separado</h3>
    <p class="muted">Abra o app administrativo para aprovar cadastros, moderar e configurar.</p>
    <a class="btn btn-primary" href="${url}" rel="noopener">Abrir o app administrativo</a></div></div>`);
}

let token = 0;
let navCount = 0;

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = raw.split('?');
  return { path: path || '/', query: new URLSearchParams(qs) };
}

const ctx = {
  state,
  navigate(path, { replace = false, silent = false } = {}) {
    const target = '#' + (path.startsWith('/') ? path : '/' + path);
    if (silent) { history.replaceState(null, '', target); return; }
    if (replace) { location.replace(target); return; }
    if (location.hash === target) { render(); return; }
    location.hash = target;
  },
  rerender() { return render(); },
  setCommunity(c) {
    state.community = c;
    try { c ? localStorage.setItem('pc.community', c) : localStorage.removeItem('pc.community'); } catch { /* ok */ }
  },
  hasHistory: () => navCount > 0,
  refreshBadges: () => refreshBadges(),
};

async function render() {
  const my = ++token;
  const { path, query } = parseHash();
  const isCurrent = () => my === token;
  for (const [re, view, nav] of routes) {
    const m = path.match(re);
    if (!m) continue;
    document.title = 'Conecta Manaus — Quem precisa encontra. Quem trabalha aparece.';
    markNav(nav);
    try {
      await view({ el: app, ctx, params: m.slice(1), query, isCurrent });
    } catch (err) {
      console.error(err);
      if (isCurrent()) mount(app, html`<div class="container" style="padding-top:24px"><div class="card empty error-state">
        <div class="empty-icon">${icon('triangle-alert', { size: 34 })}</div><h3>Ops! Algo deu errado</h3>
        <p class="muted">Não conseguimos abrir esta página. Tente de novo.</p>
        <a class="btn btn-primary" href="#/">Voltar ao início</a></div></div>`);
    }
    return;
  }
  markNav('');
  mount(app, html`<div class="container" style="padding-top:24px"><div class="card empty"><div class="empty-icon">${icon('search', { size: 34 })}</div>
    <h3>Página não encontrada</h3><a class="btn btn-primary" href="#/">Ir para o início</a></div></div>`);
}

let lastPath = null;
window.addEventListener('hashchange', () => {
  navCount++;
  const { path } = parseHash();
  const samePage = lastPath === path;
  lastPath = path;
  render().then(() => { if (!samePage) { window.scrollTo({ top: 0 }); app.focus({ preventScroll: true }); } });
});

function markNav(name) {
  $$('[data-nav]').forEach((a) => { if (a.dataset.nav === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
}

// ---------------------------------------------------------------------
// Cabeçalho: ícones, conta
// ---------------------------------------------------------------------
function paintStaticIcons() {
  $$('[data-i]').forEach((s) => { s.innerHTML = icon(s.dataset.i, { size: s.classList.contains('tab-cta-icon') ? 26 : 24 }).s; });
}
function paintAccount() {
  const link = $('#account-link'), tab = $('#tab-account-label');
  link.textContent = state.user ? 'Minha conta' : 'Entrar';
  if (tab) tab.textContent = state.user ? 'Conta' : 'Entrar';
  $$('.logged-only').forEach((x) => { x.hidden = !state.user; });
}

// ---------------------------------------------------------------------
// Contadores (sininho e mensagens) + tempo real
// ---------------------------------------------------------------------
let badgeTimer = null, stopNotif = null;
function setBadge(el, n) {
  if (!el) return;
  el.hidden = !n;
  el.textContent = n > 99 ? '99+' : String(n || '');
}
async function refreshBadges() {
  if (!state.user) { ['#bell-badge', '#msg-badge', '#tab-msg-badge'].forEach((s) => setBadge($(s), 0)); return; }
  const b = await api.myBadges();
  setBadge($('#bell-badge'), Number(b.notifications) || 0);
  setBadge($('#msg-badge'), Number(b.messages) || 0);
  setBadge($('#tab-msg-badge'), Number(b.messages) || 0);
  const total = (Number(b.notifications) || 0) + (Number(b.messages) || 0);
  try { if ('setAppBadge' in navigator) { total ? navigator.setAppBadge(total) : navigator.clearAppBadge(); } } catch { /* ok */ }
}
function startLive() {
  stopLive();
  if (!state.user) { refreshBadges(); return; }
  refreshBadges();
  badgeTimer = setInterval(() => { if (document.visibilityState === 'visible') refreshBadges(); }, 60000);
  stopNotif = api.watchNotifications(state.user.id, (n) => {
    refreshBadges();
    const onChat = n.type === 'message' && location.hash === n.link;
    if (!onChat && document.visibilityState === 'visible') toast(n.title, 'info');
  });
  syncPushOnLogin();
  claimPendingReferral();
  setTimeout(maybeAskPush, 2500);
  try {   // aceitou os Termos ao criar a conta: grava assim que houver sessão
    if (localStorage.getItem('pc.termsPending')) {
      api.acceptTerms(state.user.id).then(() => { state.termsOk = true; localStorage.removeItem('pc.termsPending'); }).catch(() => {});
    }
  } catch { /* ok */ }
}

// ---------------------------------------------------------------------
// Convite para ligar os avisos no celular (aparece 1x; volta depois de 7 dias se a pessoa disser "agora não")
// ---------------------------------------------------------------------
async function maybeAskPush() {
  if (!state.user || document.getElementById('push-ask')) return;
  let later = 0;
  try { later = Number(localStorage.getItem('pc.pushAskLater') || 0); } catch { /* ok */ }
  if (Date.now() < later) return;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;
  let mode;
  if (pushSupported()) {
    if ((await pushState()) !== 'off') return;          // já ligado ou bloqueado
    mode = 'ask';
  } else if (isIOS && !standalone) mode = 'ios';      // iPhone só recebe com o app na tela inicial
  else return;
  const box = document.createElement('div');
  box.id = 'push-ask'; box.className = 'push-ask'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Avisos no celular');
  box.innerHTML = html`<span class="push-ask-ico">${icon('bell', { size: 24 })}</span>
    <div class="push-ask-txt"><b>Receba avisos no celular</b>
      <span>${mode === 'ios'
        ? 'No iPhone: toque em Compartilhar e depois em "Adicionar à Tela de Início". Abra o app por lá e ative os avisos.'
        : 'Saiba na hora quando chegar mensagem, avaliação, curtida ou nova publicação — mesmo com o app fechado.'}</span></div>
    <div class="push-ask-btns">${mode === 'ask' ? html`<button class="btn btn-primary btn-sm" type="button" data-yes>Ativar</button>` : ''}
      <button class="btn btn-ghost btn-sm" type="button" data-no>${mode === 'ask' ? 'Agora não' : 'Entendi'}</button></div>`.s;
  document.body.appendChild(box);
  const close = (snooze) => {
    box.remove();
    if (snooze) { try { localStorage.setItem('pc.pushAskLater', String(Date.now() + 7 * 864e5)); } catch { /* ok */ } }
  };
  box.querySelector('[data-no]').addEventListener('click', () => close(true));
  box.querySelector('[data-yes]')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try { await enablePush(); toast('Pronto! Você vai receber avisos neste celular.', 'success'); close(false); }
    catch (er) { toast(er?.userMessage ?? 'Não foi possível ativar os avisos.', 'error'); close(true); }
  });
}
function stopLive() { clearInterval(badgeTimer); badgeTimer = null; stopNotif?.(); stopNotif = null; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshBadges(); });

// ---------------------------------------------------------------------
// Tela de configuração pendente
// ---------------------------------------------------------------------
function showSetup(problem) {
  const secret = problem === 'secret_key';
  mount(app, html`<div class="setup"><div class="card" style="padding:24px">
    <h1 style="font-size:1.5rem">${secret ? 'Chave secreta detectada!' : 'Falta configurar o banco de dados'}</h1>
    ${secret
    ? html`<p>O arquivo <code>js/config.js</code> contém uma chave <b>secreta</b> (service_role / secret). Ela dá acesso total ao banco e <b>nunca</b> pode ficar em um site público.</p>
        <ol><li>No Supabase, gere uma nova chave secreta e descarte a antiga (Project Settings → API).</li><li>Em <code>js/config.js</code> use somente a chave <b>anon / publishable</b>.</li></ol>`
    : html`<p>O Conecta Manaus precisa de um projeto no Supabase (banco de dados, login e fotos). Siga o passo a passo do arquivo <code>README.md</code>:</p>
        <ol><li>Crie um projeto grátis em <b>supabase.com</b>.</li>
        <li>Rode o arquivo <code>supabase/schema.sql</code> no <b>SQL Editor</b>.</li>
        <li>Copie a <b>URL</b> e a chave <b>anon / publishable</b> (Project Settings → API) para <code>js/config.js</code>.</li>
        <li>Publique os arquivos (Netlify, Vercel, Cloudflare Pages ou GitHub Pages).</li></ol>`}
  </div></div>`);
}

// ---------------------------------------------------------------------
// Cliques no WhatsApp (delegação) e instalação do app (PWA)
// ---------------------------------------------------------------------
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('[data-wa]');
  if (a) api.trackEvent('whatsapp_click', { worker: a.dataset.wa });
});

let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); deferredInstall = e;
  $('#install-btn')?.classList.add('show');
});
$('#install-btn')?.addEventListener('click', async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice.catch(() => {});
  deferredInstall = null; $('#install-btn').classList.remove('show');
});
window.addEventListener('appinstalled', () => $('#install-btn')?.classList.remove('show'));

if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !/^(localhost|127\.)/.test(location.hostname)) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

// ---------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------
async function boot() {
  paintStaticIcons();
  captureReferral();   // convite (?ref=CODIGO): guarda e limpa a URL
  const problem = configProblem();
  if (problem) { showSetup(problem); return; }
  try {
    initClient();
  } catch (e) {
    console.error(e);
    mount(app, html`<div class="container"><div class="card empty error-state"><h3>Não foi possível iniciar</h3><p class="muted">Recarregue a página.</p></div></div>`);
    return;
  }

  // Sessão atual (o Supabase restaura do armazenamento do navegador)
  const setUser = async (session) => {
    const prev = state.user?.id ?? null;
    state.user = session?.user ?? null;
    state.admin = state.user ? await api.isAdmin(state.user.id) : false;
    const changed = prev !== (state.user?.id ?? null);
    if (changed) { state.hasName = false; state.displayName = null; startLive(); }
    paintAccount();
    return changed;
  };
  try { await setUser(await api.getSession()); } catch { /* segue como visitante */ }

  api.onAuthChange((event, session) => {
    // não chamar o Supabase diretamente dentro do callback (evita travas)
    setTimeout(async () => {
      if (event === 'PASSWORD_RECOVERY') { await setUser(session); ctx.navigate('/nova-senha', { replace: true }); return; }
      const changed = await setUser(session);
      if (changed) { if (!session) toast('Você saiu da conta.', 'info'); render(); }
    }, 0);
  });

  // Visita (conta 1x por sessão do navegador)
  try {
    if (!sessionStorage.getItem('pc.visit')) { sessionStorage.setItem('pc.visit', '1'); api.trackEvent('visit', { community: state.community }); }
  } catch { api.trackEvent('visit'); }

  // Retorno de links do e-mail (PKCE usa ?code=); limpa a URL e mantém a rota
  if (location.search.includes('code=')) {
    const clean = location.pathname + (location.hash || '#/');
    history.replaceState(null, '', clean);
  }
  startPresence();
  initNative();
  lastPath = parseHash().path;
  await render();
  if (!state.user && hasPendingReferral()) toast('Você foi convidado! Crie sua conta e cadastre seu serviço de graça.', 'info');
}

boot();
