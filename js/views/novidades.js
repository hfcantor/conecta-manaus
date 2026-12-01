// Novidades do administrador (#/novidades). Todo mundo já começa seguindo; dá para parar de seguir.
import { html, icon, mount, $, toast, withBusy, skeletonCards, emptyState, errorState } from '../ui.js';
import * as api from '../api.js';
import { timeAgo, friendlyError } from '../utils.js';

export async function novidadesView({ el, ctx, isCurrent }) {
  mount(el, html`<div class="container feed-wrap route-enter">
    <div class="page-head"><h1>${icon('megaphone', { size: 28 })} Novidades do administrador</h1>
      <p class="muted">Avisos e novidades do Planalto Conecta. Você já recebe cada uma no sininho.</p></div>
    <div data-follow></div>
    <div data-list>${skeletonCards(2)}</div></div>`);
  const drawFollow = (on) => {
    mount($('[data-follow]', el), ctx.state.user ? html`<div class="card block" style="margin-top:0;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <span>${on ? html`${icon('check', { size: 18 })} <b>Você segue o administrador</b>` : html`Você não está recebendo avisos das novidades`}</span>
      <button class="btn ${on ? 'btn-outline' : 'btn-primary'} btn-sm" type="button" data-toggle>${on ? 'Deixar de seguir' : 'Voltar a seguir'}</button></div>` : '');
    $('[data-toggle]', el)?.addEventListener('click', async (e) => {
      await withBusy(e.currentTarget, async () => {
        try { const v = await api.setNewsFollow(!on); toast(v ? 'Você voltou a seguir o administrador.' : 'Você não vai mais receber avisos das novidades.', 'success'); drawFollow(v); }
        catch (er) { toast(friendlyError(er), 'error'); }
      });
    });
  };
  try {
    const [news, on] = await Promise.all([api.listNews(30), ctx.state.user ? api.myNewsFollow() : true]);
    if (!isCurrent()) return;
    drawFollow(on);
    mount($('[data-list]', el), news.length ? html`<div class="stack">${news.map((n) => html`<article class="card block news-item" style="margin:0">
        <h3>${n.title}</h3>${n.body ? html`<p>${n.body}</p>` : ''}
        <span class="muted small">${timeAgo(n.created_at)}</span>
        ${n.link && n.link !== '#/novidades' ? html`<a class="btn btn-outline btn-sm" href="${n.link}">Abrir</a>` : ''}</article>`)}</div>`
      : emptyState({ iconName: 'megaphone', title: 'Ainda não há novidades', text: 'Quando o administrador postar algo, aparece aqui e no seu sininho.' }));
  } catch (e) {
    if (!isCurrent()) return;
    mount($('[data-list]', el), errorState(friendlyError(e)));
    $('[data-retry]', el)?.addEventListener('click', () => ctx.rerender());
  }
}
