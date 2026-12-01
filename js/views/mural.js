// Mural dos bairros (#/mural): avisos, vagas, vendas, doações e eventos do bairro. Curtir e comentar.
import { html, icon, avatar, mount, $, $$, toast, withBusy, confirmDialog, emptyState, errorState } from '../ui.js';
import * as api from '../api.js';
import { requireLogin, ensureName, ensureTerms, openSafetyMenu } from '../social.js';
import { openLightbox } from './profile.js';
import { COMMUNITIES, compressImage, friendlyError, timeAgo, IMAGE_TYPES } from '../utils.js';

const KINDS = [
  ['aviso', 'Aviso', 'megaphone'], ['vaga', 'Vaga', 'briefcase'], ['venda', 'Venda', 'tag'],
  ['doacao', 'Doação', 'gift'], ['evento', 'Evento', 'users-round'],
];
const KIND = Object.fromEntries(KINDS.map(([k, l, i]) => [k, { label: l, icon: i }]));
const PAGE = 12;

function href(kind, com) {
  const p = new URLSearchParams();
  if (kind) p.set('tipo', kind);
  if (com) p.set('com', com);
  const q = p.toString();
  return '#/mural' + (q ? '?' + q : '');
}

export async function muralView({ el, ctx, query, isCurrent }) {
  const { state } = ctx;
  const kind = KIND[query.get('tipo')] ? query.get('tipo') : null;
  const com = COMMUNITIES.includes(query.get('com')) ? query.get('com') : null;

  mount(el, html`<div class="container feed-wrap route-enter">
    <div class="page-head"><h1>${icon('megaphone', { size: 28 })} Mural dos bairros</h1>
      <p class="muted">Avisos, vagas, vendas, doações e eventos dos bairros de Manaus.</p></div>
    <form class="card composer" data-composer novalidate>
      <label class="sr-only" for="mu-body">O que você quer avisar?</label>
      <textarea class="input" id="mu-body" name="body" rows="2" maxlength="600" placeholder="Tem algo para avisar, vender, doar ou divulgar? Escreva aqui."></textarea>
      <div class="composer-previews" data-previews></div>
      <div class="row composer-bar" style="gap:8px">
        <select class="input sm" name="kind" aria-label="Tipo">${KINDS.map(([k, l]) => html`<option value="${k}" ${k === kind ? 'selected' : ''}>${l}</option>`)}</select>
        <select class="input sm" name="com" aria-label="Bairro">${COMMUNITIES.map((c) => html`<option ${c === (com || state.community) ? 'selected' : ''}>${c}</option>`)}</select>
        <label class="btn btn-ghost btn-sm">${icon('image-plus', { size: 20 })} Foto<input type="file" accept="image/*" hidden data-file></label>
        <button class="btn btn-primary btn-sm" type="submit">${icon('send', { size: 18 })} Publicar</button>
      </div>
    </form>
    <nav class="sort-chips" aria-label="Filtrar por tipo">
      <a href="${href(null, com)}" class="chip ${!kind ? 'on' : ''}">Tudo</a>
      ${KINDS.map(([k, l, i]) => html`<a href="${href(k, com)}" class="chip ${k === kind ? 'on' : ''}">${icon(i, { size: 16 })} ${l}</a>`)}</nav>
    <div class="field" style="max-width:320px"><label class="label" for="mu-com">Bairro</label>
      <select class="input" id="mu-com" data-com-filter><option value="">Todos os bairros</option>${COMMUNITIES.map((c) => html`<option ${c === com ? 'selected' : ''}>${c}</option>`)}</select></div>
    <div data-list></div>
    <div class="center" style="margin:16px 0"><button class="btn btn-outline" type="button" data-more hidden>Carregar mais</button></div>
  </div>`);

  $('[data-com-filter]', el).addEventListener('change', (e) => ctx.navigate(href(kind, e.target.value || null).slice(1)));
  const list = $('[data-list]', el), more = $('[data-more]', el);
  let posts = [], done = false;

  const card = (p) => html`<article class="card post mural-post" data-mp="${p.id}">
    <header class="post-head">
      <div class="post-author">
        ${p.author_worker_id ? html`<a href="#/profissional/${p.author_worker_id}" aria-hidden="true" tabindex="-1">${avatar(p.author_name, api.photoUrl(p.author_photo), 44)}</a>` : avatar(p.author_name, null, 44)}
        <span>${p.author_worker_id ? html`<a href="#/profissional/${p.author_worker_id}"><b>${p.author_name}</b></a>` : html`<b>${p.author_name}</b>`}<br>
          <span class="muted small">${p.community} • ${timeAgo(p.created_at)}</span></span>
      </div>
      <span class="pill blue">${icon(KIND[p.kind].icon, { size: 14 })} ${KIND[p.kind].label}</span>
      ${p.is_mine ? html`<button class="btn btn-ghost btn-icon" type="button" data-del aria-label="Apagar aviso">${icon('trash-2', { size: 18 })}</button>`
    : html`<button class="btn btn-ghost btn-icon" type="button" data-more-menu aria-label="Denunciar ou bloquear">${icon('flag', { size: 18 })}</button>`}
    </header>
    <p class="post-body" style="white-space:pre-line">${p.body}</p>
    ${p.photo ? html`<div class="post-photos n1"><button type="button" data-photo aria-label="Ampliar foto"><img src="${api.photoUrl(p.photo)}" alt="Foto do aviso de ${p.author_name}" loading="lazy" decoding="async"></button></div>` : ''}
    <footer class="post-actions">
      <button type="button" class="act ${p.liked_by_me ? 'on' : ''}" data-like aria-pressed="${String(!!p.liked_by_me)}">${icon('heart', { size: 20 })} <span data-like-n>${p.likes_count || ''}</span> Curtir</button>
      <button type="button" class="act" data-comments>${icon('message-square', { size: 20 })} <span data-com-n>${p.comments_count || ''}</span> Comentar</button>
    </footer>
    <div class="post-comments" data-com-box hidden></div>
  </article>`;

  const load = async (append = false) => {
    if (!append) mount(list, html`<div class="center" style="padding:30px"><span class="spinner" role="status" aria-label="Carregando"></span></div>`);
    try {
      const page = await api.listMural({ kind, community: com, offset: append ? posts.length : 0, limit: PAGE });
      if (!isCurrent()) return;
      done = page.length < PAGE;
      posts = append ? posts.concat(page) : page;
      if (!posts.length) mount(list, emptyState({ iconName: 'megaphone', title: 'Nada no mural ainda', text: 'Seja o primeiro: publique um aviso, uma vaga, uma venda ou uma doação.' }));
      else if (append) list.insertAdjacentHTML('beforeend', page.map((p) => card(p).s).join(''));
      else mount(list, html`${posts.map(card)}`);
      more.hidden = done || !posts.length;
    } catch (er) {
      if (!isCurrent()) return;
      mount(list, errorState(friendlyError(er)));
      $('[data-retry]', list)?.addEventListener('click', () => load());
    }
  };
  more.addEventListener('click', () => withBusy(more, () => load(true), 'Carregando…'));

  // ---- publicar ----
  const form = $('[data-composer]', el), prev = $('[data-previews]', form);
  let blob = null, blobUrl = null;
  const drawPrev = () => mount(prev, blob ? html`<span class="thumb"><img src="${blobUrl}" alt=""><button type="button" class="thumb-x" data-rm aria-label="Remover foto">${icon('x', { size: 14 })}</button></span>` : html``);
  prev.addEventListener('click', (e) => { if (e.target.closest('[data-rm]')) { blob = null; drawPrev(); } });
  $('[data-file]', form).addEventListener('change', async (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type) && !/^image\//.test(file.type)) { toast('Escolha uma foto.', 'error'); return; }
    try { blob = await compressImage(file, { maxSize: 1400, quality: 0.8 }); blobUrl = URL.createObjectURL(blob); drawPrev(); }
    catch { toast('Não foi possível abrir a foto.', 'error'); }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireLogin(ctx, 'Entre para publicar no mural.')) return;
    const body = form.body.value.trim();
    if (body.length < 5) { toast('Escreva um pouco mais (mínimo 5 letras).', 'info'); form.body.focus(); return; }
    if (!(await ensureName(ctx))) return;
    await withBusy($('button[type=submit]', form), async () => {
      try {
        await api.createMural({ ownerId: state.user.id, kind: form.kind.value, community: form.com.value, body, blob });
        form.body.value = ''; blob = null; drawPrev();
        toast('Publicado no mural!', 'success');
        load();
      } catch (er) { toast(friendlyError(er), 'error'); }
    }, 'Publicando…');
  });

  // ---- ações ----
  list.addEventListener('click', async (e) => {
    const art = e.target.closest('[data-mp]'); if (!art) return;
    const p = posts.find((x) => x.id === art.dataset.mp); if (!p) return;
    if (e.target.closest('[data-photo]')) { openLightbox([api.photoUrl(p.photo)], 0); return; }
    if (e.target.closest('[data-like]')) {
      if (!requireLogin(ctx, 'Entre para curtir.')) return;
      const b = e.target.closest('[data-like]'); const on = !p.liked_by_me;
      p.liked_by_me = on; p.likes_count = Math.max(0, (p.likes_count || 0) + (on ? 1 : -1));
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); $('[data-like-n]', b).textContent = p.likes_count || '';
      try { if (!(await ensureTerms(ctx))) throw new Error('terms'); await api.setMuralLike(p.id, on); }
      catch (er) {
        p.liked_by_me = !on; p.likes_count = Math.max(0, p.likes_count + (on ? -1 : 1));
        b.classList.toggle('on', !on); b.setAttribute('aria-pressed', String(!on)); $('[data-like-n]', b).textContent = p.likes_count || '';
        if (er.message !== 'terms') toast(friendlyError(er), 'error');
      }
      return;
    }
    if (e.target.closest('[data-more-menu]')) { openSafetyMenu(ctx, 'mural', p.id, { onBlocked: () => { posts = posts.filter((x) => x.id !== p.id); art.remove(); } }); return; }
    if (e.target.closest('[data-del]')) {
      if (!(await confirmDialog({ title: 'Apagar aviso?', message: 'O aviso e os comentários serão apagados.', confirmText: 'Apagar', danger: true }))) return;
      try { await api.deleteMural(p); posts = posts.filter((x) => x.id !== p.id); art.remove(); toast('Aviso apagado.', 'success'); }
      catch (er) { toast(friendlyError(er), 'error'); }
      return;
    }
    if (e.target.closest('[data-comments]')) {
      const box = $('[data-com-box]', art);
      if (!box.hidden) { box.hidden = true; return; }
      box.hidden = false; renderComments(box, ctx, p, art);
    }
  });

  await load();
}

async function renderComments(box, ctx, p, card) {
  mount(box, html`<div class="center" style="padding:10px"><span class="spinner" role="status" aria-label="Carregando"></span></div>`);
  let list = [];
  try { list = await api.listMuralComments(p.id); } catch (er) { mount(box, html`<p class="muted">${friendlyError(er)}</p>`); return; }
  const count = () => { p.comments_count = list.length; const n = $('[data-com-n]', card); if (n) n.textContent = p.comments_count || ''; };
  const draw = () => {
    mount(box, html`
      ${list.length ? html`<ul class="comment-list">${list.map((c) => html`<li>
        ${avatar(c.author_name, api.photoUrl(c.author_photo), 34)}
        <div class="bubble"><b>${c.author_worker_id ? html`<a href="#/profissional/${c.author_worker_id}">${c.author_name}</a>` : c.author_name}</b>
          <span class="muted small"> • ${timeAgo(c.created_at)}</span><p>${c.body}</p></div>
        ${c.can_delete ? html`<button class="btn btn-ghost btn-icon" type="button" data-del-com="${c.id}" aria-label="Apagar comentário">${icon('x', { size: 16 })}</button>` : ''}
        ${c.is_mine ? '' : html`<button class="btn btn-ghost btn-icon" type="button" data-flag-com="${c.id}" aria-label="Denunciar ou bloquear">${icon('flag', { size: 15 })}</button>`}
      </li>`)}</ul>` : html`<p class="muted small" style="margin:4px 0 10px">Seja o primeiro a comentar.</p>`}
      <form class="comment-form" data-cf novalidate>
        <label class="sr-only" for="mc-${p.id}">Escreva um comentário</label>
        <input class="input" id="mc-${p.id}" name="body" maxlength="300" placeholder="Escreva um comentário…" autocomplete="off">
        <button class="btn btn-primary btn-icon" type="submit" aria-label="Enviar comentário">${icon('send', { size: 20 })}</button>
      </form>`);
    $('[data-cf]', box).addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = e.target.body.value.trim(); if (!body) return;
      if (!(await ensureName(ctx))) return;
      await withBusy($('button[type=submit]', e.target), async () => {
        try { await api.addMuralComment(p.id, body); list = await api.listMuralComments(p.id); count(); draw(); $('input', box)?.focus(); }
        catch (er) { toast(friendlyError(er), 'error'); }
      });
    });
    $$('[data-flag-com]', box).forEach((b) => b.addEventListener('click', () => openSafetyMenu(ctx, 'mural_comment', b.dataset.flagCom, {
      onBlocked: async () => { list = await api.listMuralComments(p.id).catch(() => list); count(); draw(); },
    })));
    $$('[data-del-com]', box).forEach((b) => b.addEventListener('click', async () => {
      try { await api.deleteMuralComment(b.dataset.delCom); list = list.filter((c) => c.id !== b.dataset.delCom); count(); draw(); }
      catch (er) { toast(friendlyError(er), 'error'); }
    }));
  };
  draw();
}
