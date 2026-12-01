// Status de 24 horas (estilo "stories"): faixa no topo do início e do feed + visualizador + criação.
import { html, icon, avatar, mount, $, toast, withBusy, openModal, confirmDialog } from './ui.js';
import * as api from './api.js';
import { requireLogin, ensureTerms, openSafetyMenu, openChatWith } from './social.js';
import { compressImage, friendlyError, timeAgo, IMAGE_TYPES, firstName } from './utils.js';

function group(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.worker_id)) map.set(r.worker_id, { worker_id: r.worker_id, name: r.worker_name, photo: r.worker_photo, prof: r.worker_profession, mine: r.is_mine, following: r.following, items: [] });
    map.get(r.worker_id).items.push(r);
  }
  const gs = [...map.values()];
  gs.forEach((g) => g.items.sort((a, b) => new Date(a.created_at) - new Date(b.created_at)));
  // meus primeiro, depois quem eu sigo, depois o mais recente
  gs.sort((a, b) => (Number(b.mine) - Number(a.mine)) || (Number(b.following) - Number(a.following))
    || (new Date(b.items.at(-1).created_at) - new Date(a.items.at(-1).created_at)));
  return gs;
}

/** Desenha a faixa de status dentro de `box`. Não faz nada (e some) se não houver status nem botão de criar. */
export async function statusBar(box, ctx, { worker = null, isCurrent = () => true } = {}) {
  let rows = [];
  try { rows = await api.listStatuses(); } catch { return; }
  if (!isCurrent()) return;
  const canPost = worker?.status === 'approved';
  let groups = group(rows);
  const draw = () => {
    groups = group(rows);
    const hasMine = groups.some((g) => g.mine);
    if (!groups.length && !canPost) { mount(box, html``); return; }
    mount(box, html`<section class="status-bar" aria-label="Status dos profissionais (somem em 24 horas)">
      <div class="status-row">
        ${canPost && !hasMine ? html`<button class="status-item add" type="button" data-add><span class="status-ring add">${avatar(worker.full_name, api.photoUrl(worker.photo_path), 56)}<span class="status-plus">${icon('plus', { size: 14 })}</span></span><span class="status-name">Seu status</span></button>` : ''}
        ${groups.map((g, i) => html`<button class="status-item" type="button" data-open="${i}" aria-label="Ver status de ${g.name}">
          <span class="status-ring ${g.mine ? 'mine' : g.following ? 'follow' : ''}">${avatar(g.name, api.photoUrl(g.photo), 56)}</span>
          <span class="status-name">${g.mine ? 'Você' : firstName(g.name)}</span></button>`)}
      </div></section>`);
  };
  draw();
  box.addEventListener('click', (e) => {
    if (e.target.closest('[data-add]')) { openComposer(ctx, worker, async () => { rows = await api.listStatuses().catch(() => rows); draw(); }); return; }
    const o = e.target.closest('[data-open]'); if (!o) return;
    openViewer(ctx, groups, Number(o.dataset.open), async () => { rows = await api.listStatuses().catch(() => rows); draw(); });
  });
}

function openViewer(ctx, groups, gi, onChange) {
  let g = groups[gi], k = 0, timer = null;
  const m = openModal(html`<div class="story" data-story></div>`, { title: 'Status', onClose: () => clearTimeout(timer) });
  const root = $('[data-story]', m.el);
  const draw = () => {
    clearTimeout(timer);
    const it = g.items[k];
    mount(root, html`
      <div class="story-bars">${g.items.map((_, i) => html`<span class="${i < k ? 'done' : i === k ? 'now' : ''}"></span>`)}</div>
      <header class="story-head"><a href="#/profissional/${g.worker_id}" data-go>${avatar(g.name, api.photoUrl(g.photo), 40)}</a>
        <span><b>${g.name}</b><br><span class="small">${g.prof} • ${timeAgo(it.created_at)}</span></span></header>
      <div class="story-body ${it.photo ? 'has-photo' : ''}">
        ${it.photo ? html`<img src="${api.photoUrl(it.photo)}" alt="Foto do status de ${g.name}">` : ''}
        ${it.body ? html`<p class="story-text">${it.body}</p>` : ''}
        <button class="story-nav prev" type="button" data-prev aria-label="Anterior"></button>
        <button class="story-nav next" type="button" data-next aria-label="Próximo"></button>
      </div>
      <footer class="story-actions">
        ${g.mine ? html`<button class="btn btn-danger-outline btn-sm" type="button" data-del>${icon('trash-2', { size: 18 })} Apagar</button>`
    : html`<button class="btn btn-primary btn-sm" type="button" data-chat>${icon('message-square', { size: 18 })} Responder</button>
          <button class="btn btn-ghost btn-sm" type="button" data-flag>${icon('flag', { size: 18 })} Denunciar</button>`}
      </footer>`);
    timer = setTimeout(next, it.photo ? 6000 : 7000);
  };
  const next = () => {
    if (k < g.items.length - 1) { k++; draw(); return; }
    if (gi < groups.length - 1) { gi++; g = groups[gi]; k = 0; draw(); return; }
    m.close();
  };
  const prev = () => { if (k > 0) { k--; draw(); } else if (gi > 0) { gi--; g = groups[gi]; k = g.items.length - 1; draw(); } };
  root.addEventListener('click', async (e) => {
    const it = g.items[k];
    if (e.target.closest('[data-next]')) next();
    else if (e.target.closest('[data-prev]')) prev();
    else if (e.target.closest('[data-go]')) m.close();
    else if (e.target.closest('[data-chat]')) { clearTimeout(timer); m.close(); openChatWith(ctx, { id: g.worker_id, full_name: g.name }); }
    else if (e.target.closest('[data-flag]')) { clearTimeout(timer); openSafetyMenu(ctx, 'status', it.id, { onBlocked: () => { m.close(); onChange?.(); } }); }
    else if (e.target.closest('[data-del]')) {
      clearTimeout(timer);
      if (!(await confirmDialog({ title: 'Apagar este status?', message: 'Ele some para todo mundo.', confirmText: 'Apagar', danger: true }))) { draw(); return; }
      try { await api.deleteStatus(it); toast('Status apagado.', 'success'); m.close(); onChange?.(); }
      catch (er) { toast(friendlyError(er), 'error'); draw(); }
    }
  });
  draw();
}

export function openComposer(ctx, worker, onDone) {
  let blob = null, url = null;
  const m = openModal(html`<h2 class="modal-title">Novo status</h2>
    <p class="muted">Aparece no topo do app para todo mundo e some sozinho em 24 horas. Use para mostrar um trabalho, avisar que tem vaga na agenda ou divulgar uma promoção.</p>
    <form novalidate data-f>
      <div class="composer-previews" data-prev></div>
      <div class="field"><label class="label" for="st-body">Texto <span class="opt">(até 140 letras)</span></label>
        <textarea class="input" id="st-body" name="body" rows="3" maxlength="140" placeholder="Ex.: Hoje tem vaga na agenda! Chama no zap."></textarea></div>
      <div class="row" style="gap:8px;margin-bottom:10px">
        <label class="btn btn-outline btn-sm">${icon('camera', { size: 20 })} Foto<input type="file" accept="image/*" hidden data-file></label></div>
      <div class="field-error" data-err hidden role="alert"></div>
      <button class="btn btn-primary btn-block" type="submit">${icon('send', { size: 20 })} Publicar status</button>
    </form>`, { title: 'Novo status' });
  const f = $('[data-f]', m.el), prev = $('[data-prev]', m.el);
  const drawPrev = () => mount(prev, blob ? html`<span class="thumb big"><img src="${url}" alt=""><button type="button" class="thumb-x" data-rm aria-label="Remover foto">${icon('x', { size: 14 })}</button></span>` : html``);
  prev.addEventListener('click', (e) => { if (e.target.closest('[data-rm]')) { blob = null; drawPrev(); } });
  $('[data-file]', f).addEventListener('change', async (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type) && !/^image\//.test(file.type)) { toast('Escolha uma foto.', 'error'); return; }
    try { blob = await compressImage(file, { maxSize: 1080, quality: 0.8 }); url = URL.createObjectURL(blob); drawPrev(); }
    catch { toast('Não foi possível abrir a foto.', 'error'); }
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('[data-err]', m.el);
    const body = f.body.value.trim();
    if (!body && !blob) { err.hidden = false; err.textContent = 'Escreva algo ou escolha uma foto.'; return; }
    if (!requireLogin(ctx) || !(await ensureTerms(ctx))) return;
    await withBusy($('button[type=submit]', f), async () => {
      try { await api.createStatus({ ownerId: ctx.state.user.id, workerId: worker.id, body, blob }); m.close(); toast('Status publicado! Fica no ar por 24 horas.', 'success'); onDone?.(); }
      catch (er) { err.hidden = false; err.textContent = friendlyError(er); }
    }, 'Publicando…');
  });
}
