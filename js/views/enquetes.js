// Enquetes da comunidade (#/enquetes)
import { html, icon, mount, $, skeletonCards, emptyState, errorState } from '../ui.js';
import * as api from '../api.js';
import { pollCard, bindPolls } from '../polls.js';
import { friendlyError } from '../utils.js';

export async function enquetesView({ el, ctx, isCurrent }) {
  mount(el, html`<div class="container feed-wrap route-enter">
    <div class="page-head"><h1>${icon('chart-column', { size: 28 })} Enquetes</h1>
      <p class="muted">Dê a sua opinião e veja o que a comunidade pensa. Cada pessoa vota uma vez.</p></div>
    <div data-list>${skeletonCards(2)}</div></div>`);
  const box = $('[data-list]', el);
  let polls = [];
  const draw = () => {
    mount(box, polls.length
      ? html`<div class="stack">${polls.map((p) => pollCard(p))}</div>`
      : emptyState({ iconName: 'chart-column', title: 'Ainda não há enquetes', text: 'Quando uma nova enquete for publicada, ela aparece aqui.' }));
    bindPolls(box, ctx, polls, (fresh) => { polls = polls.map((x) => (x.id === fresh.id ? fresh : x)); draw(); });
  };
  try {
    polls = await api.listPolls({ community: ctx.state.community || null, limit: 30 });
    if (!isCurrent()) return;
    draw();
  } catch (e) {
    if (!isCurrent()) return;
    mount(box, errorState(friendlyError(e)));
    $('[data-retry]', box)?.addEventListener('click', () => ctx.rerender());
  }
}
