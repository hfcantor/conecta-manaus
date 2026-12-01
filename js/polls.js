// Cartão de enquete: vota (uma vez) e mostra o resultado em barras
import { html, icon, toast, withBusy } from './ui.js';
import * as api from './api.js';
import { requireLogin, ensureName, ensureTerms } from './social.js';
import { friendlyError } from './utils.js';

const pct = (v, total) => (total ? Math.round((v / total) * 100) : 0);

export function pollEnds(p) {
  if (!p.is_open) return 'Encerrada';
  if (!p.closes_at) return 'Aberta';
  const ms = new Date(p.closes_at) - Date.now();
  const d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000);
  return d >= 1 ? `Encerra em ${d} ${d === 1 ? 'dia' : 'dias'}` : h >= 1 ? `Encerra em ${h} h` : 'Encerra em instantes';
}

// modo "votar": opções são botões; depois de votar (ou se encerrada) mostra barras
export function pollCard(p, { admin = false } = {}) {
  const total = p.total_votes || 0;
  const showBars = !p.is_open || !!p.my_option || admin;
  const max = Math.max(0, ...p.options.map((o) => o.votes));
  return html`<article class="card poll ${p.is_open ? '' : 'closed'}" data-poll="${p.id}">
    <header class="poll-head">
      <span class="poll-ico">${icon('chart-column', { size: 22 })}</span>
      <div><h3 class="poll-q">${p.question}</h3>
        <p class="muted small">${p.community ? p.community : 'Todas as comunidades'} • ${pollEnds(p)} • ${total} ${total === 1 ? 'voto' : 'votos'}</p></div>
    </header>
    <div class="poll-opts" role="${showBars ? 'list' : 'group'}" aria-label="Opções da enquete">
      ${p.options.map((o) => showBars
        ? html`<div class="poll-bar ${o.id === p.my_option ? 'mine' : ''} ${o.votes === max && max > 0 ? 'lead' : ''}" role="listitem" style="--pct:${pct(o.votes, total)}%">
            <span class="poll-label">${o.id === p.my_option ? icon('circle-check', { size: 18 }) : ''} ${o.label}</span>
            <b class="poll-pct">${pct(o.votes, total)}%</b><span class="muted small poll-n">${o.votes}</span></div>`
        : html`<button type="button" class="poll-opt" data-opt="${o.id}">${o.label}</button>`)}
    </div>
    ${p.my_option ? html`<p class="small poll-thanks">${icon('circle-check', { size: 16 })} Obrigado! Seu voto foi registrado.</p>` : ''}
  </article>`;
}

// liga os botões de voto; `onVoted` recebe a enquete atualizada
export function bindPolls(root, ctx, polls, onVoted) {
  root.querySelectorAll('[data-poll]').forEach((card) => {
    card.querySelectorAll('[data-opt]').forEach((btn) => btn.addEventListener('click', async () => {
      if (!requireLogin(ctx, 'Entre para votar na enquete.')) return;
      if (!(await ensureName(ctx)) || !(await ensureTerms(ctx))) return;
      const id = card.dataset.poll, optId = btn.dataset.opt;
      await withBusy(btn, async () => {
        try {
          await api.votePoll(id, optId);
          const fresh = (await api.listPolls({ limit: 50 })).find((x) => x.id === id);
          if (fresh) onVoted(fresh); else toast('Voto registrado.', 'success');
        } catch (e) {
          if (e?.code === '23505') toast('Você já votou nesta enquete.', 'info');
          else toast(friendlyError(e), 'error');
        }
      }, '…');
    }));
  });
}
