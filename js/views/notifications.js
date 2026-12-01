// Notificações (#/notificacoes) + ativar avisos no celular
import { html, icon, mount, $, toast, withBusy, emptyState, errorState } from '../ui.js';
import * as api from '../api.js';
import { renderAuthCard } from './auth.js';
import { friendlyError, timeAgo } from '../utils.js';
import { pushSupported, pushState, enablePush, disablePush } from '../push.js';

const ICON = {
  review: 'star', review_reply: 'message-square', like: 'heart', comment: 'message-square', follow: 'user-plus',
  post: 'newspaper', news: 'megaphone', message: 'messages-square', approved: 'circle-check', rejected: 'circle-x', vip: 'crown', referral: 'gift', request: 'hand-helping', request_reply: 'handshake',
};

export async function notificationsView({ el, ctx, isCurrent }) {
  if (!ctx.state.user) {
    mount(el, html`<div class="container"><div data-auth></div></div>`);
    renderAuthCard($('[data-auth]', el), { mode: 'login', title: 'Notificações', intro: 'Entre para ver suas notificações.', onAuthed: () => ctx.rerender() });
    return;
  }
  mount(el, html`<div class="container route-enter">
    <div class="page-head"><h1>${icon('bell', { size: 28 })} Notificações</h1></div>
    <div data-push></div>
    <div data-list><div class="center" style="padding:30px"><span class="spinner" role="status" aria-label="Carregando"></span></div></div>
    <div class="center" style="margin-top:14px"><button class="btn btn-ghost btn-sm" type="button" data-clear hidden>${icon('trash-2', { size: 16 })} Limpar as já lidas</button></div>
  </div>`);
  renderPushCard($('[data-push]', el), ctx);

  const list = $('[data-list]', el);
  try {
    const items = await api.listNotifications();
    if (!isCurrent()) return;
    if (!items.length) {
      mount(list, emptyState({ iconName: 'bell', title: 'Nada por aqui ainda', text: 'Quando alguém avaliar, curtir, comentar, seguir ou mandar mensagem, você fica sabendo aqui.' }));
    } else {
      mount(list, html`<ul class="notif-list card">${items.map((n) => html`<li class="${n.read_at ? '' : 'unread'}">
        <a href="${n.link || '#/notificacoes'}"><span class="notif-ico t-${n.type}">${icon(ICON[n.type] ?? 'bell', { size: 20 })}</span>
          <span class="notif-mid"><b>${n.title}</b>${n.body ? html`<span class="muted">${n.body}</span>` : ''}<span class="muted small">${timeAgo(n.created_at)}</span></span></a></li>`)}</ul>`);
      $('[data-clear]', el).hidden = !items.some((n) => n.read_at);
    }
    await api.markNotificationsRead();
    ctx.refreshBadges?.();
  } catch (er) {
    if (!isCurrent()) return;
    mount(list, errorState(friendlyError(er)));
    $('[data-retry]', list)?.addEventListener('click', () => ctx.rerender());
  }
  $('[data-clear]', el).addEventListener('click', async (e) => {
    await withBusy(e.currentTarget, async () => {
      try { await api.clearNotifications(); ctx.rerender(); } catch (er) { toast(friendlyError(er), 'error'); }
    });
  });
}

/** Cartão "Receber avisos no celular" (usado aqui e em Minha conta). */
export async function renderPushCard(box, ctx) {
  if (!pushSupported()) {
    mount(box, html`<div class="alert info" style="margin-bottom:14px">${icon('info')}<div><strong>Avisos no celular</strong>
      <p>Para receber avisos mesmo com o app fechado, instale o Conecta Manaus na tela inicial (no iPhone: Compartilhar → Adicionar à Tela de Início) e abra por lá.</p></div></div>`);
    return;
  }
  const st = await pushState();
  if (st === 'denied') {
    mount(box, html`<div class="alert warn" style="margin-bottom:14px">${icon('bell-off')}<div><strong>Avisos bloqueados</strong>
      <p>Você bloqueou as notificações deste site. Para receber, libere nas configurações do navegador (ícone de cadeado ao lado do endereço → Notificações → Permitir).</p></div></div>`);
    return;
  }
  const on = st === 'on';
  mount(box, html`<div class="card push-card ${on ? 'on' : ''}">
    <span class="push-ico">${icon(on ? 'bell' : 'bell-off', { size: 24 })}</span>
    <div><b>${on ? 'Avisos no celular ligados' : 'Receba avisos no celular'}</b>
      <p class="muted small" style="margin:2px 0 0">${on ? 'Você recebe um aviso quando chegar mensagem, avaliação, curtida ou comentário.' : 'Saiba na hora quando um cliente mandar mensagem ou avaliar você.'}</p></div>
    <button class="btn ${on ? 'btn-ghost' : 'btn-primary'} btn-sm" type="button" data-toggle>${on ? 'Desligar' : 'Ligar avisos'}</button>
  </div>`);
  $('[data-toggle]', box).addEventListener('click', async (e) => {
    await withBusy(e.currentTarget, async () => {
      try {
        if (on) { await disablePush(); toast('Avisos desligados neste aparelho.', 'info'); }
        else { await enablePush(); toast('Pronto! Você vai receber avisos neste aparelho.', 'success'); }
      } catch (er) { toast(er?.userMessage ?? friendlyError(er), 'error'); }
      renderPushCard(box, ctx);
    });
  });
}
