// Vídeos curtos (#/videos): rolagem vertical, um vídeo por vez
import { html, icon, mount, $, errorState, emptyState } from '../ui.js';
import * as api from '../api.js';
import { postCard, bindPosts, loadVideo, unloadVideo } from '../social.js';
import { openLightbox } from './profile.js';
import { friendlyError } from '../utils.js';

const PAGE = 8;

export async function videosView({ el, ctx, isCurrent }) {
  mount(el, html`<div class="container feed-wrap route-enter">
    <div class="page-head"><h1>${icon('clapperboard', { size: 28 })} Vídeos</h1>
      <p class="muted">Vídeos curtos dos profissionais. Toque para assistir.</p></div>
    <div class="video-snap" data-list></div>
    <div class="center" style="margin:16px 0"><button class="btn btn-outline" type="button" data-more hidden>Carregar mais</button></div>
  </div>`);
  const list = $('[data-list]', el), more = $('[data-more]', el);
  let all = [], busy = false;

  // Só um vídeo toca por vez; o que sai da tela volta para a capa.
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    for (const en of entries) {
      const box = en.target;
      if (!en.isIntersecting && box.classList.contains('playing')) unloadVideo(box);
    }
  }, { threshold: 0.15 }) : null;
  list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-video-play]'); if (!b) return;
    list.querySelectorAll('[data-video].playing').forEach((x) => unloadVideo(x));
  }, true);

  const load = async (append) => {
    if (busy) return; busy = true;
    try {
      const page = await api.listVideoPosts({ offset: append ? all.length : 0, limit: PAGE });
      if (!isCurrent()) return;
      all = append ? all.concat(page) : page;
      if (!all.length) { mount(list, emptyState({ iconName: 'clapperboard', title: 'Nenhum vídeo ainda', text: 'Quando os profissionais publicarem vídeos, eles aparecem aqui.' })); more.hidden = true; return; }
      const markup = page.map((p) => html`<section class="video-item">${postCard(p)}</section>`);
      if (append) list.insertAdjacentHTML('beforeend', markup.map(String).join('')); else mount(list, html`${markup}`);
      api.viewPosts(page.map((p) => p.id));
      bindPosts(list, ctx, page, { openLightbox });
      page.forEach((p) => { const box = list.querySelector(`[data-ref="${p.video_ref}"]`); if (box && io) io.observe(box); });
      list.querySelectorAll('[data-video]').forEach((b) => io?.observe(b));
      more.hidden = page.length < PAGE;
    } catch (er) {
      if (!isCurrent()) return;
      mount(list, errorState(friendlyError(er)));
      $('[data-retry]', list)?.addEventListener('click', () => load(false));
    } finally { busy = false; }
  };
  more.addEventListener('click', () => load(true));
  await load(false);
}
