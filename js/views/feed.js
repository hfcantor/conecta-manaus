// Feed (#/feed) e publicação individual (#/post/<id>)
import { canCamera, takePhoto } from '../native.js';
import { html, icon, avatar, mount, $, toast, withBusy, emptyState, errorState } from '../ui.js';
import * as api from '../api.js';
import { postCard, bindPosts, ensureTerms } from '../social.js';
import { statusBar } from '../status.js';
import { openLightbox } from './profile.js';
import { compressImage, friendlyError, IMAGE_TYPES, parseVideoLink, videoLinkHelp, VIDEO_PROVIDERS } from '../utils.js';

const PAGE = 15;
const SORTS = [['aleatorias', 'Aleatórias', 'sparkles'], ['recentes', 'Recentes', 'clock'], ['vistos', 'Mais vistos', 'eye'], ['antigos', 'Mais antigos', 'refresh-cw']];
const DEFAULT_SORT = 'aleatorias';

function feedHref(mode, sort) {
  const p = new URLSearchParams();
  if (mode === 'following') p.set('ver', 'seguindo');
  if (sort !== DEFAULT_SORT) p.set('ordem', sort);
  const q = p.toString();
  return '#/feed' + (q ? '?' + q : '');
}

/** "Hoje", "Ontem", "Esta semana"… para separar a linha do tempo */
function dayLabel(iso) {
  const d = new Date(iso), now = new Date();
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 864e5);
  if (diff <= 0) return 'Hoje';
  if (diff === 1) return 'Ontem';
  if (diff < 7) return 'Nesta semana';
  if (diff < 31) return 'Neste mês';
  return d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase());
}

/** Monta os cartões com separadores de dia (só nas ordens por data). */
function timeline(posts, sort, lastLabel = null) {
  let last = lastLabel;
  const parts = [];
  for (const p of posts) {
    {
      const lab = p.vip_boost ? '★ Destaques VIP'
        : sort === 'recentes' || sort === 'antigos' ? dayLabel(p.created_at)
          : last === '★ Destaques VIP' ? (sort === 'vistos' ? 'Mais vistos' : 'Para você') : last;
      if (lab !== last) { parts.push(html`<div class="tl-sep"><span>${lab}</span></div>`); last = lab; }
    }
    parts.push(postCard(p));
  }
  return { markup: html`${parts}`, last };
}

export async function feedView({ el, ctx, query, isCurrent }) {
  const { state } = ctx;
  const mode = state.user && query.get('ver') === 'seguindo' ? 'following' : 'all';
  const sort = SORTS.some(([k]) => k === query.get('ordem')) ? query.get('ordem') : DEFAULT_SORT;
  const seed = Math.random().toString(36).slice(2, 10);   // nova mistura a cada vez que abre o feed
  let worker = null;
  if (state.user) { try { worker = await api.getMyWorker(state.user.id); } catch { /* segue */ } }
  if (!isCurrent()) return;
  const canPost = worker?.status === 'approved';

  mount(el, html`<div class="container feed-wrap route-enter">
    <div class="page-head"><h1>${icon('newspaper', { size: 28 })} Feed</h1>
      <p class="muted">Trabalhos e novidades dos profissionais de Manaus.</p>
      <a class="btn btn-outline btn-sm" href="#/videos" style="margin-top:8px">${icon('clapperboard', { size: 18 })} Ver vídeos curtos</a></div>
    <div data-status></div>
    ${state.user ? html`<div class="tabs feed-tabs" role="tablist">
      <a role="tab" href="${feedHref('all', sort)}" aria-selected="${String(mode === 'all')}">Todos</a>
      <a role="tab" href="${feedHref('following', sort)}" aria-selected="${String(mode === 'following')}">Quem eu sigo</a></div>` : ''}
    <nav class="sort-chips" aria-label="Ordenar publicações">${SORTS.map(([k, label, ic]) =>
      html`<a href="${feedHref(mode, k)}" class="chip ${k === sort ? 'on' : ''}" aria-current="${k === sort ? 'true' : 'false'}">${icon(ic, { size: 16 })} ${label}</a>`)}</nav>
    ${canPost ? composer(worker) : worker ? '' : html`<div class="card cta-mini">
      <span>${icon('megaphone', { size: 22 })}</span><p>Trabalha em Manaus? <a href="#/cadastrar">Cadastre seu serviço</a> e publique fotos dos seus trabalhos aqui.</p></div>`}
    <div data-list></div>
    <div class="center" style="margin:16px 0"><button class="btn btn-outline" type="button" data-more hidden>Carregar mais</button></div>
  </div>`);

  statusBar($('[data-status]', el), ctx, { worker, isCurrent });
  const list = $('[data-list]', el), more = $('[data-more]', el);
  let posts = [], following = null, done = false, lastLabel = null;

  const load = async (append = false) => {
    if (!append) mount(list, html`<div class="center" style="padding:30px"><span class="spinner" role="status" aria-label="Carregando"></span></div>`);
    try {
      if (mode === 'following' && following === null) following = await api.myFollowing();
      const page = await api.listPosts({ workerIds: mode === 'following' ? following : null, sort, seed, vipFirst: true, offset: append ? posts.length : 0, limit: PAGE });
      if (!isCurrent()) return;
      done = page.length < PAGE;
      posts = append ? posts.concat(page) : page;
      if (!posts.length) {
        mount(list, mode === 'following'
          ? emptyState({ iconName: 'user-plus', title: 'Você ainda não segue ninguém', text: 'Abra o perfil de um profissional e toque em "Seguir" para ver as publicações dele aqui.', action: html`<a class="btn btn-primary" href="#/buscar">Encontrar profissionais</a>` })
          : emptyState({ iconName: 'newspaper', title: 'Nenhuma publicação ainda', text: canPost ? 'Que tal ser o primeiro? Mostre um trabalho que você fez.' : 'Logo os profissionais vão começar a publicar seus trabalhos aqui.' }));
      } else if (append) {
        const t = timeline(page, sort, lastLabel); lastLabel = t.last;
        list.insertAdjacentHTML('beforeend', t.markup.s);
      } else {
        const t = timeline(posts, sort); lastLabel = t.last;
        mount(list, t.markup);
      }
      api.viewPosts(page.map((p) => p.id));
      bindPosts(list, ctx, page, { openLightbox });
      more.hidden = done || !posts.length;
    } catch (er) {
      if (!isCurrent()) return;
      mount(list, errorState(friendlyError(er)));
      $('[data-retry]', list)?.addEventListener('click', () => load());
    }
  };
  more.addEventListener('click', () => withBusy(more, () => load(true), 'Carregando…'));

  if (canPost) bindComposer(el, ctx, worker, () => { posts = []; load(); });
  await load();
}

function composer(worker) {
  return html`<form class="card composer" data-composer novalidate>
    <div class="row" style="align-items:flex-start;gap:10px;flex-wrap:nowrap">
      ${avatar(worker.full_name, api.photoUrl(worker.photo_path), 44)}
      <label class="sr-only" for="post-body">O que você quer mostrar?</label>
      <textarea class="input" id="post-body" name="body" rows="2" maxlength="1500" placeholder="Mostre um trabalho que você fez, uma promoção, um aviso…"></textarea>
    </div>
    <div class="composer-previews" data-previews></div>
    <div class="composer-video" data-video-row hidden>
      <label class="sr-only" for="post-video">Link do vídeo</label>
      <input class="input" id="post-video" name="video" type="url" inputmode="url" autocomplete="off" maxlength="300" placeholder="Cole o link do vídeo (YouTube, Instagram, TikTok, Facebook)">
      <small class="muted" data-video-hint>Vídeos curtos, de até 30 segundos. O vídeo precisa estar público.</small>
    </div>
    <div class="row composer-bar">
      <label class="btn btn-ghost btn-sm">${icon('image-plus', { size: 20 })} Fotos (até 4)
        <input type="file" accept="image/*" multiple hidden data-files></label>
      ${canCamera() ? html`<button class="btn btn-ghost btn-sm" type="button" data-camera>${icon('camera', { size: 20 })} Câmera</button>` : ''}
      <button class="btn btn-ghost btn-sm" type="button" data-video-toggle aria-expanded="false">${icon('clapperboard', { size: 20 })} Vídeo</button>
      <button class="btn btn-primary btn-sm" type="submit">${icon('send', { size: 18 })} Publicar</button>
    </div>
  </form>`;
}

function bindComposer(el, ctx, worker, onPosted) {
  const form = $('[data-composer]', el); if (!form) return;
  const prev = $('[data-previews]', form);
  let blobs = [];
  const drawPrev = () => mount(prev, html`${blobs.map((b, i) => html`<span class="thumb"><img src="${b.url}" alt="">
    <button type="button" class="thumb-x" data-rm="${i}" aria-label="Remover foto">${icon('x', { size: 14 })}</button></span>`)}`);
  prev.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm]'); if (!b) return;
    blobs.splice(Number(b.dataset.rm), 1); drawPrev();
  });
  $('[data-camera]', form)?.addEventListener('click', async () => {
    if (blobs.length >= 4) { toast('No máximo 4 fotos por publicação.', 'info'); return; }
    const raw = await takePhoto(); if (!raw) return;
    try { const blob = await compressImage(raw, { maxSize: 1400, quality: 0.8 }); blobs.push({ blob, url: URL.createObjectURL(blob) }); drawPrev(); }
    catch (er) { toast(friendlyError(er), 'error'); }
  });
  $('[data-files]', form).addEventListener('change', async (e) => {
    for (const file of Array.from(e.target.files ?? [])) {
      if (blobs.length >= 4) { toast('No máximo 4 fotos por publicação.', 'info'); break; }
      if (!IMAGE_TYPES.includes(file.type) && !/^image\//.test(file.type)) { toast('Escolha apenas fotos.', 'error'); continue; }
      try { const blob = await compressImage(file, { maxSize: 1400, quality: 0.8 }); blobs.push({ blob, url: URL.createObjectURL(blob) }); }
      catch { toast('Não foi possível abrir uma das fotos.', 'error'); }
    }
    e.target.value = ''; drawPrev();
  });
  const vRow = $('[data-video-row]', form), vTog = $('[data-video-toggle]', form);
  vTog.addEventListener('click', () => {
    vRow.hidden = !vRow.hidden; vTog.setAttribute('aria-expanded', String(!vRow.hidden));
    if (!vRow.hidden) form.video.focus(); else form.video.value = '';
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = form.body.value.trim();
    const rawLink = form.video.value.trim();
    let video = null;
    if (rawLink) {
      video = parseVideoLink(rawLink);
      if (!video) { toast(videoLinkHelp(rawLink), 'error'); form.video.focus(); return; }
      if (blobs.length) { toast('Escolha foto ou vídeo — não os dois na mesma publicação.', 'info'); return; }
    }
    if (!body && !blobs.length && !video) { toast('Escreva algo, escolha uma foto ou cole um link de vídeo.', 'info'); form.body.focus(); return; }
    if (!(await ensureTerms(ctx))) return;
    await withBusy($('button[type=submit]', form), async () => {
      try {
        await api.createPost({ ownerId: ctx.state.user.id, workerId: worker.id, body, blobs: blobs.map((b) => b.blob), video });
        form.reset(); blobs = []; drawPrev(); vRow.hidden = true; vTog.setAttribute('aria-expanded', 'false');
        toast('Publicado! Seus seguidores foram avisados.', 'success');
        onPosted();
      } catch (er) { toast(friendlyError(er), 'error'); }
    }, 'Publicando…');
  });
}

export async function postView({ el, ctx, params, isCurrent }) {
  mount(el, html`<div class="container"><div class="loading-screen"><span class="spinner" role="status" aria-label="Carregando"></span></div></div>`);
  let p;
  try { p = await api.getPost(params[0]); } catch (er) {
    if (!isCurrent()) return;
    mount(el, html`<div class="container">${errorState(friendlyError(er))}</div>`); return;
  }
  if (!isCurrent()) return;
  if (!p) {
    mount(el, html`<div class="container" style="padding-top:24px">${emptyState({ iconName: 'newspaper', title: 'Publicação não encontrada', text: 'Ela pode ter sido apagada.', action: html`<a class="btn btn-primary" href="#/feed">Ver o feed</a>` })}</div>`);
    return;
  }
  mount(el, html`<div class="container feed-wrap route-enter">
    <a class="back-link" href="#/feed">${icon('arrow-left', { size: 20 })} Feed</a>
    <div data-list style="margin-top:12px">${postCard(p, { full: true })}</div></div>`);
  const list = $('[data-list]', el);
  bindPosts(list, ctx, [p], { openLightbox, onDeleted: () => ctx.navigate('/feed', { replace: true }) });
  api.viewPosts([p.id]);
  $('[data-comments]', list)?.click();   // já abre os comentários
}
