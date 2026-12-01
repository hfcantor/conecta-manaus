// Mural de pedidos (#/pedidos): quem precisa de um serviço pede; os profissionais da área respondem.
import { html, icon, avatar, mount, $, $$, toast, withBusy, openModal, confirmDialog, emptyState, errorState } from '../ui.js';
import * as api from '../api.js';
import { requireLogin, ensureName, openSafetyMenu } from '../social.js';
import { waButton } from '../components.js';
import { COMMUNITIES, friendlyError, timeAgo } from '../utils.js';
import { renderAuthCard } from './auth.js';

export async function pedidosView({ el, ctx, query, isCurrent }) {
  const { state } = ctx;
  const mine = !!state.user && query.get('meus') === '1';
  let worker = null;
  if (state.user) { try { worker = await api.getMyWorker(state.user.id); } catch { /* segue */ } }
  if (!isCurrent()) return;
  const isPro = worker?.status === 'approved';

  mount(el, html`<div class="container feed-wrap route-enter">
    <div class="page-head"><h1>${icon('hand-helping', { size: 28 })} Pedidos</h1>
      <p class="muted">Precisa de um serviço? Peça aqui e os profissionais da sua região respondem.</p></div>
    <button class="btn btn-primary btn-xl btn-block" type="button" data-new>${icon('plus', { size: 22 })} PEDIR UM PROFISSIONAL</button>
    <div class="tabs feed-tabs" role="tablist" style="margin-top:14px">
      <a role="tab" href="#/pedidos" aria-selected="${String(!mine)}">${isPro ? 'Pedidos da região' : 'Todos os pedidos'}</a>
      <a role="tab" href="#/pedidos?meus=1" aria-selected="${String(mine)}">Meus pedidos</a></div>
    <div data-list><div class="center" style="padding:30px"><span class="spinner" role="status" aria-label="Carregando"></span></div></div>
  </div>`);

  const list = $('[data-list]', el);
  let rows = [];

  const draw = () => {
    if (mine && !state.user) {
      mount(list, html`<div data-auth></div>`);
      renderAuthCard($('[data-auth]', list), { mode: 'login', title: 'Meus pedidos', intro: 'Entre para ver os seus pedidos.', onAuthed: () => ctx.rerender() });
      return;
    }
    if (!rows.length) {
      mount(list, mine
        ? emptyState({ iconName: 'clipboard-list', title: 'Você ainda não fez pedidos', text: 'Toque em "Pedir um profissional" e conte o que você precisa.' })
        : emptyState({ iconName: 'hand-helping', title: 'Nenhum pedido aberto agora', text: 'Quando alguém pedir um serviço, aparece aqui. Você também pode fazer o seu pedido.' }));
      return;
    }
    // pedidos da minha área primeiro (profissional)
    const sorted = mine ? rows : [...rows].sort((a, b) => Number(b.for_me) - Number(a.for_me));
    mount(list, html`<div class="req-list">${sorted.map((r) => card(r))}</div>`);
  };

  const card = (r) => html`<article class="card req ${r.for_me ? 'for-me' : ''}" data-req="${r.id}">
    <header class="req-head">
      <span class="pill blue">${icon(r.category_icon || 'tag', { size: 14 })} ${r.category_name ?? 'Serviço'}</span>
      ${r.for_me && !mine ? html`<span class="pill">${icon('star', { size: 14 })} É a sua área</span>` : ''}
      ${r.status === 'closed' ? html`<span class="pill gray">Encerrado</span>` : ''}
    </header>
    <h3 class="req-title">${r.title}</h3>
    ${r.body ? html`<p class="req-body">${r.body}</p>` : ''}
    <p class="muted small">${icon('map-pin', { size: 14 })} ${r.community} • ${r.is_mine ? 'você' : r.author_name} • ${timeAgo(r.created_at)}</p>
    <footer class="req-actions">
      ${r.is_mine ? html`
        <button class="btn btn-outline btn-sm" type="button" data-replies>${icon('messages-square', { size: 18 })} Respostas (${r.replies_count})</button>
        ${r.status === 'open' ? html`<button class="btn btn-ghost btn-sm" type="button" data-close>${icon('circle-check', { size: 18 })} Já resolvi</button>` : ''}
        <button class="btn btn-ghost btn-sm" type="button" data-del>${icon('trash-2', { size: 18 })} Apagar</button>`
    : html`${isPro ? (r.i_replied
      ? html`<span class="pill">${icon('check', { size: 14 })} Você respondeu</span>`
      : html`<button class="btn btn-primary btn-sm" type="button" data-reply>${icon('send', { size: 18 })} Responder</button>`) : ''}
        <span class="muted small">${r.replies_count} ${r.replies_count === 1 ? 'resposta' : 'respostas'}</span>
        <button class="btn btn-ghost btn-icon" type="button" data-flag aria-label="Denunciar ou bloquear">${icon('flag', { size: 18 })}</button>`}
    </footer>
    <div class="req-replies" data-rbox hidden></div>
  </article>`;

  const load = async () => {
    if (mine && !state.user) { draw(); return; }
    try {
      rows = await api.listRequests({ mine });
      if (!isCurrent()) return;
      draw();
    } catch (er) {
      if (!isCurrent()) return;
      mount(list, errorState(friendlyError(er)));
      $('[data-retry]', list)?.addEventListener('click', load);
    }
  };

  // ---- novo pedido ----
  $('[data-new]', el).addEventListener('click', async () => {
    if (!requireLogin(ctx, 'Entre para fazer um pedido.')) return;
    if (!(await ensureName(ctx))) return;
    let catalog = [];
    try { catalog = await api.getCatalog(); } catch (er) { toast(friendlyError(er), 'error'); return; }
    const m = openModal(html`<h2 class="modal-title">O que você precisa?</h2>
      <p class="muted">Os profissionais dessa área no seu bairro recebem um aviso e respondem para você.</p>
      <form novalidate data-f>
        <div class="field"><label class="label" for="rq-cat">Tipo de serviço</label>
          <select class="input" id="rq-cat" name="cat">${catalog.map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select></div>
        <div class="field"><label class="label" for="rq-com">Seu bairro</label>
          <select class="input" id="rq-com" name="com">${COMMUNITIES.map((c) => html`<option ${c === (state.community || worker?.community) ? 'selected' : ''}>${c}</option>`)}</select></div>
        <div class="field"><label class="label" for="rq-title">Resumo do pedido</label>
          <input class="input" id="rq-title" name="title" maxlength="80" placeholder="Ex.: Preciso de um pedreiro para reformar o banheiro" required></div>
        <div class="field"><label class="label" for="rq-body">Detalhes <span class="opt">(opcional)</span></label>
          <textarea class="input" id="rq-body" name="body" rows="3" maxlength="500" placeholder="Conte o que precisa, quando e onde."></textarea></div>
        <div class="field-error" data-err hidden role="alert"></div>
        <p class="muted small">Seu telefone não aparece. Quem responder fala com você pelo chat do app.</p>
        <button class="btn btn-primary btn-block" type="submit">${icon('send', { size: 20 })} Publicar pedido</button>
      </form>`, { title: 'Novo pedido' });
    const f = $('[data-f]', m.el);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('[data-err]', m.el);
      if (f.title.value.trim().length < 5) { err.hidden = false; err.textContent = 'Escreva o que você precisa (mínimo 5 letras).'; f.title.focus(); return; }
      await withBusy($('button[type=submit]', f), async () => {
        try {
          await api.createRequest({ category_id: f.cat.value, community: f.com.value, title: f.title.value, body: f.body.value });
          m.close(); toast('Pedido publicado! Os profissionais foram avisados.', 'success');
          ctx.navigate('/pedidos?meus=1');
        } catch (er) { err.hidden = false; err.textContent = friendlyError(er); }
      }, 'Publicando…');
    });
  });

  // ---- ações nos cartões ----
  list.addEventListener('click', async (e) => {
    const art = e.target.closest('[data-req]'); if (!art) return;
    const r = rows.find((x) => x.id === art.dataset.req); if (!r) return;

    if (e.target.closest('[data-flag]')) { openSafetyMenu(ctx, 'request', r.id, { onBlocked: () => { rows = rows.filter((x) => x.id !== r.id); draw(); } }); return; }

    if (e.target.closest('[data-reply]')) {
      const m = openModal(html`<h2 class="modal-title">Responder ao pedido</h2>
        <p class="muted"><b>${r.title}</b></p>
        <form novalidate data-f>
          <div class="field"><label class="label" for="rp-body">Sua resposta</label>
            <textarea class="input" id="rp-body" name="body" rows="4" maxlength="300" placeholder="Ex.: Faço esse serviço, posso passar aí amanhã para ver. Valor combinado na visita." required></textarea></div>
          <div class="field-error" data-err hidden role="alert"></div>
          <p class="muted small">A pessoa recebe um aviso e pode te chamar no chat ou no WhatsApp.</p>
          <button class="btn btn-primary btn-block" type="submit">${icon('send', { size: 20 })} Enviar resposta</button>
        </form>`, { title: 'Responder' });
      const f = $('[data-f]', m.el);
      f.body.focus();
      f.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const err = $('[data-err]', m.el);
        if (f.body.value.trim().length < 3) { err.hidden = false; err.textContent = 'Escreva uma resposta.'; return; }
        if (!(await ensureName(ctx))) return;
        await withBusy($('button[type=submit]', f), async () => {
          try {
            await api.replyRequest({ requestId: r.id, workerId: worker.id, body: f.body.value });
            r.i_replied = true; r.replies_count += 1; m.close(); draw(); toast('Resposta enviada!', 'success');
          } catch (er) { err.hidden = false; err.textContent = friendlyError(er); }
        }, 'Enviando…');
      });
      return;
    }

    if (e.target.closest('[data-close]')) {
      try { await api.closeRequest(r.id); r.status = 'closed'; draw(); toast('Pedido encerrado. Que bom que resolveu!', 'success'); }
      catch (er) { toast(friendlyError(er), 'error'); }
      return;
    }
    if (e.target.closest('[data-del]')) {
      if (!(await confirmDialog({ title: 'Apagar pedido?', message: 'O pedido e as respostas serão apagados.', confirmText: 'Apagar', danger: true }))) return;
      try { await api.deleteRequest(r.id); rows = rows.filter((x) => x.id !== r.id); draw(); toast('Pedido apagado.', 'success'); }
      catch (er) { toast(friendlyError(er), 'error'); }
      return;
    }
    if (e.target.closest('[data-replies]')) {
      const box = $('[data-rbox]', art);
      if (!box.hidden) { box.hidden = true; return; }
      box.hidden = false;
      mount(box, html`<div class="center" style="padding:10px"><span class="spinner" role="status" aria-label="Carregando"></span></div>`);
      try {
        const reps = await api.listRequestReplies(r.id);
        mount(box, reps.length ? html`<ul class="reply-list">${reps.map((p) => html`<li>
          <a href="#/profissional/${p.worker_id}">${avatar(p.worker_name, api.photoUrl(p.worker_photo), 44)}</a>
          <div><a href="#/profissional/${p.worker_id}"><b>${p.worker_name}</b></a> <span class="muted small">${p.worker_profession} • ${timeAgo(p.created_at)}</span>
            <p style="margin:2px 0 8px;white-space:pre-line">${p.body}</p>
            <div class="row" style="gap:8px">${waButton({ id: p.worker_id, full_name: p.worker_name, whatsapp: p.worker_whatsapp })}
              <button class="btn btn-navy btn-sm" type="button" data-chat="${p.worker_id}" data-name="${p.worker_name}">${icon('message-square', { size: 18 })} Mensagem</button></div></div></li>`)}</ul>`
          : html`<p class="muted small" style="margin:8px 0 0">Ainda ninguém respondeu. Os profissionais já foram avisados.</p>`);
      } catch (er) { mount(box, html`<p class="muted">${friendlyError(er)}</p>`); }
      return;
    }
    const chat = e.target.closest('[data-chat]');
    if (chat) {
      const { openChatWith } = await import('../social.js');
      openChatWith(ctx, { id: chat.dataset.chat, full_name: chat.dataset.name });
    }
  });

  await load();
}
