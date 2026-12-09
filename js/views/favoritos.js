// Favoritos (#/favoritos): profissionais que a pessoa salvou
import { html, icon, mount, $, emptyState, errorState } from '../ui.js';
import * as api from '../api.js';
import { workerCard } from '../components.js';
import { friendlyError } from '../utils.js';
import { renderAuthCard } from './auth.js';

export async function favoritosView({ el, ctx, isCurrent }) {
  if (!ctx.state.user) {
    mount(el, html`<div class="container route-enter"><div class="page-head"><h1>${icon('heart', { size: 28 })} Favoritos</h1>
      <p class="muted">Entre para salvar e ver seus profissionais favoritos.</p></div><div data-auth></div></div>`);
    renderAuthCard($('[data-auth]', el), { mode: 'login', title: 'Favoritos', intro: 'Entre para ver seus favoritos.', onAuthed: () => ctx.rerender() });
    return;
  }
  mount(el, html`<div class="container route-enter"><div class="page-head"><h1>${icon('heart', { size: 28 })} Favoritos</h1>
    <p class="muted">Profissionais que você salvou.</p></div><div class="grid" data-list><p class="muted">Carregando…</p></div></div>`);
  try {
    const list = await api.listFavorites();
    if (!isCurrent()) return;
    const box = $('[data-list]', el);
    if (!list.length) { mount(box, emptyState({ iconName: 'heart', title: 'Nenhum favorito ainda', text: 'Abra o perfil de um profissional e toque em Salvar.' })); return; }
    mount(box, html`${list.map((w, i) => workerCard(w, i))}`);
  } catch (er) { if (isCurrent()) mount($('[data-list]', el), errorState(friendlyError(er))); }
}
