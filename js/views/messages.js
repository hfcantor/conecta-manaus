// Mensagens: lista de conversas (#/mensagens) e chat (#/mensagens/<id>)
import { html, icon, avatar, mount, $, toast, emptyState, errorState } from '../ui.js';
import * as api from '../api.js';
import { renderAuthCard } from './auth.js';
import { openSafetyMenu, ensureTerms } from '../social.js';
import { whatsappLink, friendlyError, timeAgo, truncate } from '../utils.js';

function needLogin(el, ctx) {
  mount(el, html`<div class="container"><div data-auth></div></div>`);
  renderAuthCard($('[data-auth]', el), {
    mode: 'login', title: 'Mensagens', intro: 'Entre ou crie sua conta grátis para conversar com os profissionais.',
    onAuthed: () => ctx.rerender(),
  });
}

export async function messagesView({ el, ctx, params, isCurrent }) {
  if (!ctx.state.user) { needLogin(el, ctx); return; }
  if (params[0]) return chatView({ el, ctx, id: params[0], isCurrent });

  mount(el, html`<div class="container route-enter"><div class="page-head"><h1>${icon('messages-square', { size: 28 })} Mensagens</h1></div>
    <div data-list><div class="center" style="padding:30px"><span class="spinner" role="status" aria-label="Carregando"></span></div></div></div>`);
  const list = $('[data-list]', el);
  try {
    const convs = await api.myConversations();
    if (!isCurrent()) return;
    if (!convs.length) {
      mount(list, emptyState({ iconName: 'message-square', title: 'Nenhuma conversa ainda', text: 'Abra o perfil de um profissional e toque em "Mensagem" para combinar um serviço.', action: html`<a class="btn btn-primary" href="#/buscar">Buscar profissionais</a>` }));
      return;
    }
    mount(list, html`<ul class="conv-list card">${convs.map((c) => html`<li><a href="#/mensagens/${c.id}" class="${c.unread ? 'unread' : ''}">
      ${avatar(c.other_name, api.photoUrl(c.other_photo), 52)}
      <span class="conv-mid"><b>${c.other_name}</b>${c.i_am_worker ? html` <span class="pill gray sm">cliente</span>` : ''}
        <span class="muted">${c.last_body ? html`${c.last_from_me ? 'Você: ' : ''}${truncate(c.last_body, 70)}` : 'Conversa iniciada'}</span></span>
      <span class="conv-end"><span class="muted small">${timeAgo(c.last_at)}</span>${c.unread ? html`<span class="count-bubble">${c.unread}</span>` : ''}</span>
    </a></li>`)}</ul>`);
  } catch (er) {
    if (!isCurrent()) return;
    mount(list, errorState(friendlyError(er)));
    $('[data-retry]', list)?.addEventListener('click', () => ctx.rerender());
  }
}

async function chatView({ el, ctx, id, isCurrent }) {
  mount(el, html`<div class="container"><div class="loading-screen"><span class="spinner" role="status" aria-label="Carregando"></span></div></div>`);
  let info, msgs;
  try {
    [info, msgs] = await Promise.all([api.conversationInfo(id), api.listMessages(id)]);
  } catch (er) {
    if (!isCurrent()) return;
    mount(el, html`<div class="container">${errorState(friendlyError(er))}</div>`); return;
  }
  if (!isCurrent()) return;
  if (!info) {
    mount(el, html`<div class="container" style="padding-top:24px">${emptyState({ iconName: 'message-square', title: 'Conversa não encontrada', action: html`<a class="btn btn-primary" href="#/mensagens">Minhas mensagens</a>` })}</div>`);
    return;
  }
  const me = ctx.state.user.id;
  const wa = info.whatsapp ? whatsappLink(info.whatsapp) : null;
  mount(el, html`<div class="chat route-enter">
    <header class="chat-head container">
      <a class="btn btn-ghost btn-icon" href="#/mensagens" aria-label="Voltar para mensagens">${icon('arrow-left', { size: 22 })}</a>
      ${info.i_am_worker ? avatar(info.other_name, api.photoUrl(info.other_photo), 42)
        : html`<a href="#/profissional/${info.worker_id}">${avatar(info.other_name, api.photoUrl(info.other_photo), 42)}</a>`}
      <div class="chat-who"><b>${info.other_name}</b><span class="muted small">${info.i_am_worker ? 'Cliente' : html`<a href="#/profissional/${info.worker_id}">Ver perfil</a>`}</span></div>
      ${wa ? html`<a class="btn btn-wa btn-sm" href="${wa}" target="_blank" rel="noopener noreferrer" data-wa="${info.worker_id}">${icon('message-circle', { size: 18 })} WhatsApp</a>` : ''}
      <button class="btn btn-ghost btn-icon" type="button" data-chat-safety aria-label="Denunciar ou bloquear">${icon('flag', { size: 20 })}</button>
    </header>
    <div class="chat-body container" data-body aria-live="polite"></div>
    <form class="chat-form container" data-form novalidate>
      <label class="sr-only" for="msg">Escreva sua mensagem</label>
      <textarea class="input" id="msg" name="body" rows="1" maxlength="2000" placeholder="Escreva sua mensagem…" enterkeyhint="send"></textarea>
      <button class="btn btn-primary btn-icon" type="submit" aria-label="Enviar">${icon('send', { size: 22 })}</button>
    </form>
    <p class="chat-tip container muted small">${icon('shield-check', { size: 14 })} Combine o valor antes e nunca pague adiantado a quem você não conhece.</p>
  </div>`);

  const body = $('[data-body]', el), form = $('[data-form]', el), ta = form.body;
  $('[data-chat-safety]', el).addEventListener('click', () => openSafetyMenu(ctx, 'conversation', id, { onBlocked: () => ctx.navigate('/mensagens') }));
  const seen = new Set();
  const bubble = (m) => html`<div class="msg ${m.sender_id === me ? 'mine' : ''}" data-mid="${m.id}"><p>${m.body}</p>
    <span class="time">${new Date(m.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span></div>`;
  const add = (m) => {
    if (seen.has(m.id)) return;
    seen.add(m.id);
    body.insertAdjacentHTML('beforeend', bubble(m).s);
  };
  const scroll = () => { body.lastElementChild?.scrollIntoView({ block: 'end' }); };
  if (!msgs.length) body.innerHTML = html`<p class="center muted small" data-empty style="margin:24px 0">Diga olá e conte o serviço que você precisa.</p>`.s;
  msgs.forEach(add); scroll();
  api.markConversationRead(id).then(() => ctx.refreshBadges?.());

  const stop = api.watchConversation(id, (m) => {
    $('[data-empty]', body)?.remove();
    add(m); scroll();
    if (m.sender_id !== me) api.markConversationRead(id).then(() => ctx.refreshBadges?.());
  });
  // reserva: busca de novo a cada 15 s se o tempo real falhar
  const poll = setInterval(async () => {
    if (!document.body.contains(body)) return;
    try { (await api.listMessages(id, { limit: 30 })).forEach((m) => { if (!seen.has(m.id)) { $('[data-empty]', body)?.remove(); add(m); scroll(); } }); } catch { /* ok */ }
  }, 15000);
  const cleanup = () => { stop(); clearInterval(poll); window.removeEventListener('hashchange', cleanup); };
  window.addEventListener('hashchange', cleanup);

  const autosize = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; };
  ta.addEventListener('input', autosize);
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); form.requestSubmit(); }
  });
  let sending = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = ta.value.trim();
    if (!text || sending) return;
    if (!(await ensureTerms(ctx))) return;
    sending = true;
    ta.value = ''; autosize();
    try {
      const m = await api.sendMessage(id, text);
      $('[data-empty]', body)?.remove();
      add(m); scroll();
    } catch (er) { ta.value = text; toast(friendlyError(er), 'error'); }
    finally { sending = false; ta.focus(); }
  });
  ta.focus();
}
