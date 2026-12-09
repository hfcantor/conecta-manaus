// Peças da rede social reutilizadas em várias telas: estrelas, selo VIP,
// cartão de publicação, comentários e "precisa entrar / precisa de nome".
import { canShare, share, publicBase } from './native.js';
import { html, icon, avatar, mount, $, $$, toast, withBusy, openModal, confirmDialog } from './ui.js';
import * as api from './api.js';
import { friendlyError, timeAgo, firstName, VIDEO_PROVIDERS, videoEmbedUrl, videoWatchUrl } from './utils.js';

// ---------------------------------------------------------------------
// Estrelas e selos
// ---------------------------------------------------------------------
export function stars(value, { size = 16 } = {}) {
  const v = Number(value) || 0;
  return html`<span class="stars" role="img" aria-label="${v.toFixed(1).replace('.', ',')} de 5 estrelas">${[1, 2, 3, 4, 5].map((i) =>
    html`<span class="${v >= i - 0.25 ? 'on' : v >= i - 0.75 ? 'half' : ''}">${icon(v >= i - 0.75 && v < i - 0.25 ? 'star-half' : 'star', { size })}</span>`)}</span>`;
}

/** "★ 4,8 (12)" — ou nada se não houver avaliações. */
export function ratingInline(w, { size = 15 } = {}) {
  if (!w.rating_count) return '';
  return html`<span class="rating-inline">${icon('star', { size, cls: 'star-on' })} <b>${Number(w.rating_avg).toFixed(1).replace('.', ',')}</b> <span class="muted">(${w.rating_count})</span></span>`;
}

export function vipBadge({ small = false } = {}) {
  return html`<span class="badge-vip ${small ? 'sm' : ''}">${icon('crown', { size: small ? 12 : 14 })} VIP</span>`;
}

// ---------------------------------------------------------------------
// Login e nome
// ---------------------------------------------------------------------
/** Se não estiver logado, leva para "Entrar" e volta para cá depois. */
export function requireLogin(ctx, message = 'Entre ou crie sua conta grátis para continuar.') {
  if (ctx.state.user) return true;
  toast(message, 'info');
  const back = (location.hash.replace(/^#/, '') || '/');
  ctx.navigate('/entrar?next=' + encodeURIComponent(back));
  return false;
}

/**
 * Garante que a pessoa tem um nome para aparecer em comentários e mensagens.
 * Profissional cadastrado já tem. Cliente: pergunta uma vez.
 * @returns {Promise<boolean>}
 */
export async function ensureName(ctx) {
  if (!requireLogin(ctx)) return false;
  if (!(await ensureTerms(ctx))) return false;
  const st = ctx.state;
  if (st.hasName) return true;
  try {
    const [w, p] = await Promise.all([api.getMyWorker(st.user.id), api.getMyProfile(st.user.id)]);
    if (w || p) { st.hasName = true; st.displayName = w?.full_name ?? p?.display_name; return true; }
  } catch { /* pergunta mesmo assim */ }
  return new Promise((resolve) => {
    let ok = false;
    const m = openModal(html`<h2 class="modal-title">Como você quer ser chamado?</h2>
      <p class="muted">Esse nome aparece nas suas avaliações, comentários e mensagens.</p>
      <form novalidate data-f>
        <div class="field"><label class="label" for="pn-name">Seu nome</label>
          <input class="input" id="pn-name" name="name" maxlength="60" autocomplete="name" placeholder="Ex.: Maria da Silva" required>
          <span class="field-error" data-err hidden role="alert"></span></div>
        <button class="btn btn-primary btn-block" type="submit">Salvar</button>
      </form>`, { title: 'Seu nome', onClose: () => resolve(ok) });
    const f = $('[data-f]', m.el), err = $('[data-err]', m.el);
    f.name.focus();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = f.name.value.trim().replace(/\s+/g, ' ');
      if (name.length < 2) { err.hidden = false; err.textContent = 'Digite seu nome.'; return; }
      await withBusy($('button[type=submit]', f), async () => {
        try {
          await api.saveMyProfile(st.user.id, name);
          st.hasName = true; st.displayName = name; ok = true; m.close();
        } catch (er) { err.hidden = false; err.textContent = friendlyError(er); }
      }, 'Salvando…');
    });
  });
}

// ---------------------------------------------------------------------
// Publicações
// ---------------------------------------------------------------------
/** Capa do vídeo: nada da plataforma é carregado até a pessoa tocar em "Assistir". */
function videoBlock(p) {
  const name = VIDEO_PROVIDERS[p.video_provider] ?? 'Vídeo';
  return html`<div class="post-video v-${p.video_provider}" data-video data-provider="${p.video_provider}" data-ref="${p.video_ref}">
    <button type="button" class="video-play" data-video-play aria-label="Assistir vídeo do ${name}">
      ${icon('circle-play', { size: 64 })}<b>Assistir vídeo</b><small>${name}</small></button></div>`;
}

/** Troca a capa pelo player oficial da plataforma. */
export function loadVideo(box, { autoplay = false } = {}) {
  if (!box || box.classList.contains('playing')) return;
  const provider = box.dataset.provider, ref = box.dataset.ref;
  const src = videoEmbedUrl(provider, ref, { autoplay });
  if (!src) return;
  box._facade = box.innerHTML;
  const f = document.createElement('iframe');
  f.src = src;
  f.title = 'Vídeo do ' + (VIDEO_PROVIDERS[provider] ?? 'vídeo');
  f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  f.allowFullscreen = true;
  f.loading = 'lazy';
  f.referrerPolicy = 'strict-origin-when-cross-origin';
  f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox');
  const a = document.createElement('a');
  a.className = 'video-open'; a.target = '_blank'; a.rel = 'noopener noreferrer';
  a.href = videoWatchUrl(provider, ref);
  a.textContent = 'Abrir no ' + (VIDEO_PROVIDERS[provider] ?? 'site');
  box.replaceChildren(f, a);
  box.classList.add('playing');
}

/** Volta para a capa (para o som e libera memória). */
export function unloadVideo(box) {
  if (!box || !box.classList.contains('playing')) return;
  box.innerHTML = box._facade ?? '';
  box.classList.remove('playing');
}

export function postCard(p, { full = false } = {}) {
  const photos = (p.photos ?? []).map((x) => api.photoUrl(x));
  return html`<article class="card post ${p.vip_boost ? 'is-vip' : ''}" data-post="${p.id}">
    ${p.vip_boost ? html`<div class="post-vip-tag">${icon('crown', { size: 14 })} Destaque VIP</div>` : ''}
    <header class="post-head">
      <div class="post-author">
        <a href="#/profissional/${p.worker_id}" aria-hidden="true" tabindex="-1">${avatar(p.worker_name, api.photoUrl(p.worker_photo), 46)}</a>
        <span><a href="#/profissional/${p.worker_id}"><b>${p.worker_name}</b></a> ${p.worker_vip ? vipBadge({ small: true }) : ''}<br>
          <span class="muted small">${p.worker_profession} • ${p.worker_community} • <a href="#/post/${p.id}" class="muted">${timeAgo(p.created_at)}</a></span></span>
      </div>
      ${p.is_mine ? html`<button class="btn btn-ghost btn-icon" type="button" data-del-post aria-label="Apagar publicação">${icon('trash-2', { size: 18 })}</button>`
        : html`<button class="btn btn-ghost btn-icon" type="button" data-post-more aria-label="Denunciar ou bloquear">${icon('flag', { size: 18 })}</button>`}
    </header>
    ${p.body ? html`<p class="post-body ${full ? '' : 'clamp'}">${p.body}</p>` : ''}
    ${photos.length ? html`<div class="post-photos n${Math.min(photos.length, 4)}">${photos.map((u, i) =>
      html`<button type="button" data-post-photo="${i}" aria-label="Ampliar foto ${i + 1}"><img src="${u}" alt="Foto da publicação de ${p.worker_name}" loading="lazy" decoding="async"></button>`)}</div>` : ''}
    ${p.video_ref ? videoBlock(p) : ''}
    <footer class="post-actions">
      <button type="button" class="act ${p.liked_by_me ? 'on' : ''}" data-like aria-pressed="${String(!!p.liked_by_me)}">
        ${icon('heart', { size: 20 })} <span data-like-n>${p.likes_count || ''}</span> Curtir</button>
      <button type="button" class="act" data-comments>${icon('message-square', { size: 20 })} <span data-com-n>${p.comments_count || ''}</span> Comentar</button>
      <button type="button" class="act" data-share-post>${icon('share-2', { size: 20 })} Compartilhar</button>
    </footer>
    ${p.views_count ? html`<div class="post-views">${icon('eye', { size: 14 })} ${p.views_count} ${p.views_count === 1 ? 'visualização' : 'visualizações'}</div>` : ''}
    <div class="post-comments" data-com-box hidden></div>
  </article>`;
}

/** Liga curtir/comentar/apagar/compartilhar em todos os cartões dentro de `root`. */
export function bindPosts(root, ctx, posts, { onDeleted, openLightbox } = {}) {
  const byId = Object.fromEntries(posts.map((p) => [p.id, p]));
  if (root.dataset.postsBound) { root._posts = Object.assign(root._posts ?? {}, byId); return; }
  root.dataset.postsBound = '1';
  root._posts = byId;
  root.addEventListener('click', async (e) => {
    const card = e.target.closest('[data-post]'); if (!card) return;
    const p = root._posts[card.dataset.post]; if (!p) return;

    const vplay = e.target.closest('[data-video-play]');
    if (vplay) { loadVideo(vplay.closest('[data-video]'), { autoplay: true }); return; }

    const photoBtn = e.target.closest('[data-post-photo]');
    if (photoBtn && openLightbox) { openLightbox((p.photos ?? []).map((x) => api.photoUrl(x)), Number(photoBtn.dataset.postPhoto)); return; }

    if (e.target.closest('[data-like]')) {
      if (!requireLogin(ctx, 'Entre para curtir publicações.')) return;
      const b = e.target.closest('[data-like]');
      const on = !p.liked_by_me;
      p.liked_by_me = on; p.likes_count = Math.max(0, (p.likes_count || 0) + (on ? 1 : -1));
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
      $('[data-like-n]', b).textContent = p.likes_count || '';
      try { await api.setLike(p.id, on); } catch (er) {
        p.liked_by_me = !on; p.likes_count += on ? -1 : 1;
        b.classList.toggle('on', !on); $('[data-like-n]', b).textContent = p.likes_count || '';
        toast(friendlyError(er), 'error');
      }
      return;
    }
    if (e.target.closest('[data-comments]')) {
      const box = $('[data-com-box]', card);
      if (!box.hidden) { box.hidden = true; return; }
      box.hidden = false;
      await renderComments(box, ctx, p, card);
      return;
    }
    if (e.target.closest('[data-share-post]')) {
      const url = publicBase() + '/#/post/' + p.id;
      try {
        if (canShare()) await share({ title: p.worker_name, text: `${p.worker_name} no Conecta Manaus`, url });
        else { await navigator.clipboard.writeText(url); toast('Link copiado!', 'success'); }
      } catch (er) { if (er?.name !== 'AbortError') toast('Não foi possível compartilhar.', 'info'); }
      return;
    }
    if (e.target.closest('[data-post-more]')) {
      openSafetyMenu(ctx, 'post', p.id, { onBlocked: () => { root.querySelectorAll(`[data-post]`).forEach((c) => { if (root._posts[c.dataset.post]?.worker_id === p.worker_id) c.remove(); }); } });
      return;
    }
    if (e.target.closest('[data-del-post]')) {
      const ok = await confirmDialog({ title: 'Apagar publicação?', message: 'A publicação, as curtidas e os comentários serão apagados.', confirmText: 'Apagar', danger: true });
      if (!ok) return;
      try { await api.deletePost(p); card.remove(); toast('Publicação apagada.', 'success'); onDeleted?.(p); }
      catch (er) { toast(friendlyError(er), 'error'); }
    }
  });
}

async function renderComments(box, ctx, p, card) {
  mount(box, html`<div class="center" style="padding:10px"><span class="spinner" role="status" aria-label="Carregando"></span></div>`);
  let list = [];
  try { list = await api.listComments(p.id); } catch (er) { mount(box, html`<p class="muted">${friendlyError(er)}</p>`); return; }
  const draw = () => {
    mount(box, html`
      ${list.length ? html`<ul class="comment-list">${list.map((c) => html`<li data-cid="${c.id}">
        ${avatar(c.author_name, api.photoUrl(c.author_photo), 34)}
        <div class="bubble"><b>${c.author_worker_id ? html`<a href="#/profissional/${c.author_worker_id}">${c.author_name}</a>` : c.author_name}</b>
          <span class="muted small"> • ${timeAgo(c.created_at)}</span><p>${c.body}</p></div>
        ${c.can_delete ? html`<button class="btn btn-ghost btn-icon" type="button" data-del-com="${c.id}" aria-label="Apagar comentário">${icon('x', { size: 16 })}</button>` : ''}
        ${c.is_mine ? '' : html`<button class="btn btn-ghost btn-icon" type="button" data-flag-com="${c.id}" aria-label="Denunciar ou bloquear">${icon('flag', { size: 15 })}</button>`}
      </li>`)}</ul>` : html`<p class="muted small" style="margin:4px 0 10px">Seja o primeiro a comentar.</p>`}
      <form class="comment-form" data-cf novalidate>
        <label class="sr-only" for="c-${p.id}">Escreva um comentário</label>
        <input class="input" id="c-${p.id}" name="body" maxlength="500" placeholder="Escreva um comentário…" autocomplete="off">
        <button class="btn btn-primary btn-icon" type="submit" aria-label="Enviar comentário">${icon('send', { size: 20 })}</button>
      </form>`);
    $('[data-cf]', box).addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = e.target.body; const body = input.value.trim();
      if (!body) return;
      if (!(await ensureName(ctx))) return;
      await withBusy($('button[type=submit]', e.target), async () => {
        try {
          await api.addComment(p.id, body);
          list = await api.listComments(p.id);
          p.comments_count = list.length;
          const n = $('[data-com-n]', card); if (n) n.textContent = p.comments_count || '';
          draw(); $('input', box)?.focus();
        } catch (er) { toast(friendlyError(er), 'error'); }
      });
    });
    $$('[data-flag-com]', box).forEach((b) => b.addEventListener('click', () => openSafetyMenu(ctx, 'comment', b.dataset.flagCom, {
      onBlocked: async () => { list = await api.listComments(p.id).catch(() => list); draw(); },
    })));
    $$('[data-del-com]', box).forEach((b) => b.addEventListener('click', async () => {
      try {
        await api.deleteComment(b.dataset.delCom);
        list = list.filter((c) => c.id !== b.dataset.delCom);
        p.comments_count = list.length;
        const n = $('[data-com-n]', card); if (n) n.textContent = p.comments_count || '';
        draw();
      } catch (er) { toast(friendlyError(er), 'error'); }
    }));
  };
  draw();
}

/** Abre a conversa com um profissional (pede login e nome antes). */
export async function openChatWith(ctx, worker) {
  if (!requireLogin(ctx, `Entre para conversar com ${firstName(worker.full_name)}.`)) return;
  if (!(await ensureName(ctx))) return;
  try {
    const id = await api.startConversation(worker.id);
    ctx.navigate('/mensagens/' + id);
  } catch (er) { toast(friendlyError(er), 'error'); }
}

// ---------------------------------------------------------------------
// Termos de Uso (exigência da Play Store: aceitar antes de publicar conteúdo)
// ---------------------------------------------------------------------
export async function ensureTerms(ctx) {
  const st = ctx.state;
  if (st.termsOk) return true;
  const standing = await api.myStanding();
  if (standing.banned) { toast('Sua conta foi suspensa por violar os Termos de Uso.', 'error'); return false; }
  if (standing.terms_version) { st.termsOk = true; return true; }
  return new Promise((resolve) => {
    let ok = false;
    const m = openModal(html`<h2 class="modal-title">${icon('shield-check', { size: 22 })} Regras da comunidade</h2>
      <p class="muted">Para avaliar, comentar, publicar e conversar, você precisa aceitar os Termos de Uso. Resumindo:</p>
      <ul class="terms-short">
        <li>Respeite todo mundo: nada de ofensas, ameaças, preconceito ou assédio.</li>
        <li>Nada de conteúdo sexual, violento, golpes, spam ou informações falsas.</li>
        <li>Avalie só serviços que você conhece de verdade.</li>
        <li>Você pode <b>denunciar</b> e <b>bloquear</b> qualquer pessoa. Quem descumprir as regras tem o conteúdo apagado e a conta suspensa.</li>
      </ul>
      <label class="check-row"><input type="checkbox" data-agree> <span>Li e aceito os <a href="termos.html" target="_blank" rel="noopener">Termos de Uso</a> e a <a href="privacidade.html" target="_blank" rel="noopener">Política de Privacidade</a>.</span></label>
      <span class="field-error" data-err hidden role="alert"></span>
      <div class="modal-actions"><button class="btn btn-ghost" type="button" data-no>Agora não</button>
        <button class="btn btn-primary" type="button" data-yes>Aceitar e continuar</button></div>`, { title: 'Termos de Uso', onClose: () => resolve(ok) });
    $('[data-no]', m.el).addEventListener('click', () => m.close());
    $('[data-yes]', m.el).addEventListener('click', async (e) => {
      const err = $('[data-err]', m.el);
      if (!$('[data-agree]', m.el).checked) { err.hidden = false; err.textContent = 'Marque a caixa para aceitar.'; return; }
      await withBusy(e.currentTarget, async () => {
        try { await api.acceptTerms(st.user.id); st.termsOk = true; ok = true; m.close(); }
        catch (er) { err.hidden = false; err.textContent = friendlyError(er); }
      });
    });
  });
}

// ---------------------------------------------------------------------
// Denunciar e bloquear (exigência da Play Store para conteúdo de usuários)
// ---------------------------------------------------------------------
const REPORT_REASONS = [
  ['ofensivo', 'Ofensa, assédio ou preconceito'],
  ['golpe', 'Golpe ou tentativa de enganar'],
  ['spam', 'Spam ou propaganda enganosa'],
  ['sexual', 'Conteúdo sexual'],
  ['violencia', 'Violência ou ameaça'],
  ['outro', 'Outro motivo'],
];
const WHAT = { post: 'esta publicação', comment: 'este comentário', review: 'esta avaliação', conversation: 'esta conversa', worker: 'este profissional', request: 'este pedido', status: 'este status', mural: 'este aviso', mural_comment: 'este comentário' };

/** Menu "Denunciar / Bloquear" para um conteúdo de outra pessoa. */
export function openSafetyMenu(ctx, type, id, { onBlocked, canReport = true } = {}) {
  if (!requireLogin(ctx, 'Entre na sua conta para denunciar ou bloquear.')) return;
  const m = openModal(html`<h2 class="modal-title">O que você quer fazer?</h2>
    <div class="safety-menu">
      ${canReport ? html`<button class="btn btn-outline btn-block" type="button" data-report>${icon('flag', { size: 20 })} Denunciar ${WHAT[type]}</button>` : ''}
      <button class="btn btn-danger-outline btn-block" type="button" data-block>${icon('ban', { size: 20 })} Bloquear ${type === 'worker' ? 'este profissional' : 'quem escreveu'}</button>
    </div>
    <p class="muted small" style="margin:12px 0 0">Bloquear: você deixa de ver os comentários e avaliações da pessoa, e ela não pode mais te mandar mensagem, comentar nas suas publicações nem te seguir. Ela não é avisada.</p>`, { title: 'Denunciar ou bloquear' });
  $('[data-report]', m.el)?.addEventListener('click', () => { m.close(); openReportContent(type, id); });
  $('[data-block]', m.el).addEventListener('click', async (e) => {
    await withBusy(e.currentTarget, async () => {
      try { await api.blockAuthor(type, id); m.close(); toast('Pessoa bloqueada. Você pode desbloquear em Minha conta.', 'success'); onBlocked?.(); }
      catch (er) { toast(friendlyError(er), 'error'); }
    });
  });
}

export function openReportContent(type, id) {
  const m = openModal(html`<h2 class="modal-title">Denunciar ${WHAT[type]}</h2>
    <p class="muted">A equipe do Conecta Manaus vai analisar. Quem você denunciou não fica sabendo.</p>
    <form novalidate data-f>
      <div class="field"><label class="label" for="cr-reason">Motivo</label>
        <select class="input" id="cr-reason" name="reason">${REPORT_REASONS.map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select></div>
      <div class="field"><label class="label" for="cr-det">Detalhes <span class="opt">(opcional)</span></label>
        <textarea class="input" id="cr-det" name="details" rows="3" maxlength="500"></textarea></div>
      <div class="field-error" data-err hidden role="alert"></div>
      <button class="btn btn-danger btn-block" type="submit">Enviar denúncia</button>
    </form>`, { title: 'Denunciar' });
  const f = $('[data-f]', m.el);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    await withBusy($('button[type=submit]', f), async () => {
      try { await api.reportContent(type, id, f.reason.value, f.details.value.trim()); m.close(); toast('Denúncia enviada. Obrigado por avisar!', 'success'); }
      catch (er) { const b = $('[data-err]', m.el); b.hidden = false; b.textContent = friendlyError(er); }
    }, 'Enviando…');
  });
}
