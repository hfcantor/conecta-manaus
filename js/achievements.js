// Conquistas (selos) dos profissionais e destaque da semana.
import { html, icon, avatar } from './ui.js';
import { photoUrl } from './api.js';
import { ratingInline } from './social.js';

export const BADGES = [
  { key: 'perfil_completo', label: 'Perfil completo', icon: 'badge-check', how: 'Coloque foto, descreva bem seu serviço, liste o que você faz e envie ao menos 1 foto de trabalho.' },
  { key: 'galeria', label: 'Vitrine cheia', icon: 'image', how: 'Envie 3 ou mais fotos de trabalhos realizados.' },
  { key: 'primeira_avaliacao', label: 'Primeira avaliação', icon: 'star', how: 'Peça para um cliente avaliar o seu serviço.' },
  { key: 'bem_avaliado', label: 'Bem avaliado', icon: 'star-half', how: 'Tenha 3 avaliações ou mais com média 4,5 ou maior.' },
  { key: 'queridinho', label: 'Queridinho da região', icon: 'heart', how: 'Chegue a 10 avaliações.' },
  { key: 'ativo', label: 'Sempre por aqui', icon: 'newspaper', how: 'Faça 3 publicações no feed.' },
  { key: 'seguido', label: '10 seguidores', icon: 'users-round', how: 'Chegue a 10 seguidores.' },
  { key: 'prestativo', label: 'Prestativo', icon: 'hand-helping', how: 'Responda a 3 pedidos de clientes no Mural de pedidos.' },
  { key: 'vip', label: 'VIP', icon: 'crown', how: 'Assine o plano VIP.' },
];

/** Selos já conquistados, em formato compacto (perfil público). */
export function badgeChips(ach) {
  if (!ach) return '';
  const got = BADGES.filter((b) => ach[b.key]);
  if (!got.length) return '';
  return html`<ul class="badge-chips" aria-label="Conquistas">${got.map((b) => html`<li class="badge-chip" title="${b.label}">${icon(b.icon, { size: 14 })} ${b.label}</li>`)}</ul>`;
}

/** Quadro completo (Minha conta): conquistados e o que falta. */
export function achievementsCard(ach) {
  if (!ach) return '';
  const done = BADGES.filter((b) => ach[b.key]).length;
  return html`<section class="card block" aria-labelledby="h-ach">
    <h2 id="h-ach">${icon('badge-check', { size: 22 })} Minhas conquistas <span class="muted small">${done} de ${BADGES.length}</span></h2>
    <div class="ach-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${BADGES.length}" aria-valuenow="${done}"><span style="width:${Math.round((done / BADGES.length) * 100)}%"></span></div>
    <ul class="ach-grid">${BADGES.map((b) => html`<li class="ach ${ach[b.key] ? 'on' : ''}">
      <span class="ach-ico">${icon(ach[b.key] ? b.icon : 'lock', { size: 22 })}</span>
      <span><b>${b.label}</b><br><span class="muted small">${ach[b.key] ? 'Conquistado!' : b.how}</span></span></li>`)}</ul>
  </section>`;
}

/** Cartão "Profissional da semana" (início). */
export function weekCard(w) {
  if (!w) return '';
  return html`<a class="card week-card" href="#/profissional/${w.id}" aria-label="Profissional da semana: ${w.full_name}">
    <span class="week-tag">${icon('rocket', { size: 16 })} Profissional da semana</span>
    <span class="week-body">${avatar(w.full_name, photoUrl(w.photo_path), 64)}
      <span><b class="week-name">${w.full_name}</b><br><span class="week-prof">${w.profession} • ${w.community}</span><br>${ratingInline(w, { size: 15 })}</span></span>
    ${w.spotlight_blurb ? html`<span class="week-blurb">“${w.spotlight_blurb}”</span>` : ''}
  </a>`;
}
