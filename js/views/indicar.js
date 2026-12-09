// Indique e ganhe: link próprio do usuário; a cada 5 indicados aprovados como profissional, 1 semana de VIP grátis.
import { canShare, share } from '../native.js';
import { html, icon, mount, $, toast, errorState } from '../ui.js';
import * as api from '../api.js';
import { renderAuthCard } from './auth.js';
import { friendlyError } from '../utils.js';

const APP_NAME = 'Conecta Manaus';
const GOAL = 5;

export function referralLink(code) {
  const base = (window.PLANALTO_CONFIG?.PUBLIC_SITE_URL || location.origin).replace(/\/$/, '');
  return `${base}/?ref=${encodeURIComponent(code)}`;
}

const STATUS = {
  ok: ['Aprovado — contou!', 'approved', 'circle-check'],
  analise: ['Cadastro em análise', 'pending', 'clock'],
  recusado: ['Cadastro não aprovado', 'rejected', 'circle-x'],
  sem_cadastro: ['Ainda não cadastrou o serviço', 'idle', 'user-round'],
};

export async function indicarView({ el, ctx, isCurrent }) {
  const { user } = ctx.state;
  if (!user) {
    mount(el, html`<div class="container"><div data-auth></div></div>`);
    renderAuthCard($('[data-auth]', el), {
      mode: 'login', title: 'Indique e ganhe VIP', intro: 'Entre na sua conta para pegar o seu link de indicação.',
      onAuthed: () => ctx.rerender(),
    });
    return;
  }
  mount(el, html`<div class="container"><div class="loading-screen"><span class="spinner" role="status" aria-label="Carregando"></span></div></div>`);
  let d, worker = null;
  try {
    [d, worker] = await Promise.all([api.myReferrals(), api.getMyWorker(user.id).catch(() => null)]);
  } catch (e) {
    if (!isCurrent()) return;
    mount(el, html`<div class="container">${errorState(friendlyError(e))}</div>`);
    $('[data-retry]', el)?.addEventListener('click', () => ctx.rerender());
    return;
  }
  if (!isCurrent()) return;

  const link = referralLink(d.code);
  const progress = Math.min(Number(d.progress) || 0, GOAL);
  const missing = GOAL - progress;
  const capped = Number(d.month_weeks) >= 4;
  const pendingDays = Number(d.pending_days) || 0;
  const approved = worker?.status === 'approved';
  const msg = `Oi! Estou usando o ${APP_NAME} para achar e oferecer serviços aqui em Manaus. É grátis: cadastre o seu serviço pelo meu link 👉 ${link}`;
  const people = Array.isArray(d.people) ? d.people : [];

  mount(el, html`<div class="container route-enter">
    <div class="page-head"><h1>${icon('gift', { size: 28 })} Indique e ganhe VIP</h1>
      <p class="muted">Traga profissionais para o ${APP_NAME} e ganhe destaque sem pagar nada.</p></div>

    <section class="card block ref-hero">
      <h2 style="margin-top:0">A cada <b>5 indicados aprovados</b>, você ganha <b>1 semana de VIP</b></h2>
      <div class="ref-dots" role="img" aria-label="${progress} de ${GOAL} indicados aprovados">
        ${Array.from({ length: GOAL }, (_, i) => html`<span class="${i < progress ? 'on' : ''}">${i < progress ? icon('check', { size: 18 }) : String(i + 1)}</span>`)}
      </div>
      <p class="ref-count"><b>${progress} de ${GOAL}</b> — ${progress === 0
        ? 'compartilhe seu link para começar.'
        : html`faltam <b>${missing}</b> para a próxima semana de VIP.`}</p>
      ${capped ? html`<p class="muted small" style="margin:0">Você já ganhou 4 semanas nos últimos 30 dias (o máximo). As próximas indicações ficam guardadas e o VIP sai assim que o limite liberar.</p>` : ''}
    </section>

    ${pendingDays && !approved ? html`<section class="card block ref-alert">
      <p style="margin:0">${icon('crown', { size: 20 })} Você tem <b>${pendingDays} dias de VIP guardados</b>. Eles entram sozinhos quando o seu perfil de profissional for aprovado.</p>
      ${worker ? '' : html`<a class="btn btn-primary btn-sm" href="#/cadastrar" style="margin-top:10px">Cadastrar meu serviço</a>`}</section>` : ''}

    <section class="card block">
      <h2>${icon('share-2', { size: 22 })} Seu link de indicação</h2>
      <div class="ref-link"><input class="input" readonly value="${link}" aria-label="Seu link de indicação" data-link>
        <button class="btn btn-outline" type="button" data-copy>${icon('copy', { size: 18 })} Copiar</button></div>
      <div class="row" style="margin-top:12px">
        <a class="btn btn-wa" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">${icon('message-circle', { size: 20 })} Mandar no WhatsApp</a>
        ${canShare() ? html`<button class="btn btn-outline" type="button" data-share>${icon('share-2', { size: 20 })} Compartilhar</button>` : ''}
      </div>
    </section>

    <section class="card block">
      <h2>${icon('info', { size: 22 })} Como funciona</h2>
      <ol class="ref-steps">
        <li>Mande o seu link para quem trabalha por conta própria: pedreiro, diarista, mecânico, manicure…</li>
        <li>A pessoa cria a conta <b>pelo seu link</b> e cadastra o serviço dela.</li>
        <li>Quando a nossa equipe aprova o cadastro, conta 1 para você. A cada 5, você ganha 7 dias de VIP.</li>
      </ol>
      <p class="muted small" style="margin:0">Só valem contas novas e cadastros verdadeiros. Máximo de 4 semanas grátis a cada 30 dias.</p>
    </section>

    <section class="card block">
      <h2>${icon('users', { size: 22 })} Suas indicações</h2>
      <div class="stat-row three">
        <div class="stat"><b>${d.invited ?? 0}</b><span>entraram pelo link</span></div>
        <div class="stat"><b>${d.qualified ?? 0}</b><span>aprovados</span></div>
        <div class="stat"><b>${d.weeks ?? 0}</b><span>semanas ganhas</span></div>
      </div>
      ${people.length ? html`<ul class="ref-people">${people.map((p) => {
        const [label, cls, ic] = STATUS[p.status] || STATUS.sem_cadastro;
        return html`<li><span class="ref-ico ${cls}">${icon(ic, { size: 18 })}</span><b>${p.name}</b><span class="muted small">${label}</span></li>`;
      })}</ul>` : html`<p class="muted small" style="margin:10px 0 0">Ninguém entrou pelo seu link ainda.</p>`}
    </section>
  </div>`);

  $('[data-copy]', el).addEventListener('click', async () => {
    const inp = $('[data-link]', el);
    try { await navigator.clipboard.writeText(link); }
    catch { inp.select(); try { document.execCommand('copy'); } catch { /* ok */ } }
    toast('Link copiado!', 'success');
  });
  $('[data-share]', el)?.addEventListener('click', async () => {
    try { await share({ title: APP_NAME, text: msg }); } catch { /* cancelou */ }
  });
}

// ---------- Captura do convite (?ref=CODIGO) ----------
const KEY = 'pc.ref';
export function captureReferral() {
  try {
    const p = new URLSearchParams(location.search);
    const code = (p.get('ref') || '').trim().toUpperCase();
    if (!code) return;
    if (/^[A-Z2-9]{7}$/.test(code)) localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() }));
    p.delete('ref');
    const qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + (location.hash || '#/'));
  } catch { /* sem storage */ }
}
export function hasPendingReferral() {
  try { return !!localStorage.getItem(KEY); } catch { return false; }
}
// Depois do login: registra quem indicou (só vale para conta criada nos últimos dias; o banco confere)
export async function claimPendingReferral() {
  let item = null;
  try { item = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* ok */ }
  if (!item?.code) return;
  if (Date.now() - Number(item.at || 0) > 30 * 864e5) { try { localStorage.removeItem(KEY); } catch { /* ok */ } return; }
  try {
    const r = await api.claimReferral(item.code);
    try { localStorage.removeItem(KEY); } catch { /* ok */ }
    if (r?.ok) toast('Convite aceito! Cadastre seu serviço para ajudar quem te indicou.', 'success');
  } catch { /* tenta de novo no próximo login */ }
}
