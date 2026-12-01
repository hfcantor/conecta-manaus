// Componentes de tela reutilizados em várias páginas.
import { html, icon, avatar } from './ui.js';
import { photoUrl } from './api.js';
import { whatsappLink, formatWhatsapp, firstName, ZONES, servesLabel } from './utils.js';
import { config } from './supabase.js';
import { ratingInline } from './social.js';

export function waHref(worker) {
  const text = config.whatsappMessage.replaceAll('{nome}', firstName(worker.full_name));
  return whatsappLink(worker.whatsapp, text);
}

/** Botão/link de WhatsApp individual (abre a conversa do próprio profissional). */
export function waButton(worker, { big = false, label = 'CHAMAR NO WHATSAPP', cls = '' } = {}) {
  const href = waHref(worker);
  if (!href) return html`<span class="pill danger">WhatsApp indisponível</span>`;
  return html`<a class="btn btn-wa ${big ? 'btn-xl btn-block' : 'btn-sm'} ${cls}" href="${href}" target="_blank" rel="noopener noreferrer"
      data-wa="${worker.id}" aria-label="${label} — ${worker.full_name}">${icon('message-circle', { size: big ? 26 : 20 })} ${label}</a>`;
}

export function workerCard(w, i = 0) {
  const others = (w.serves_communities ?? []).filter((c) => c !== w.community);
  return html`<article class="card worker-card ${w.vip ? 'is-vip' : w.featured ? 'is-featured' : ''}" style="animation-delay:${Math.min(i, 8) * 40}ms">
    <a class="stretch" href="#/profissional/${w.id}" aria-label="Ver perfil de ${w.full_name}"></a>
    ${w.vip ? html`<span class="badge-featured vip">${icon('crown', { size: 12 })} VIP</span>`
      : w.featured ? html`<span class="badge-featured">${icon('star', { size: 12 })} DESTAQUE</span>` : ''}
    <div class="top">
      ${avatar(w.full_name, photoUrl(w.photo_path), 64)}
      <div class="who">
        <div class="name">${w.full_name}</div>
        <div class="prof">${w.profession}</div>
        ${ratingInline(w)}
      </div>
    </div>
    <div class="meta">
      <span class="pill">${icon('map-pin', { size: 14 })} ${w.community}</span>
      ${others.length ? html`<span class="pill blue">Atende também: ${servesLabel(others, 3)}</span>` : ''}
    </div>
    <p class="desc">${w.description}</p>
    <div class="actions">
      <a class="btn btn-outline btn-sm" href="#/profissional/${w.id}">Ver perfil</a>
      ${waButton(w, { label: 'WhatsApp' })}
    </div>
  </article>`;
}

export function communityBadges(w) {
  const others = (w.serves_communities ?? []);
  return html`<span class="pill">${icon('house', { size: 14 })} Mora em ${w.community}</span>
    <span class="pill blue">${icon('map-pin', { size: 14 })} Atende: ${servesLabel(others, 6)}</span>`;
}

/** <option>s dos bairros agrupados por zona (para <select>). */
export function bairroOptions(selected = '') {
  return Object.entries(ZONES).map(([z, bs]) => html`<optgroup label="Zona ${z}">${bs.map((b) => html`<option value="${b}" ${b === selected ? 'selected' : ''}>${b}</option>`)}</optgroup>`);
}

export function logoMark(size = 40) {
  return html`<img class="brand-mark" src="icons/logo-mark.svg" width="${size}" height="${size}" alt="">`;
}

export function formatPhoneForDisplay(w) { return formatWhatsapp(w.whatsapp); }

export function statusPill(status) {
  const map = {
    pending: ['warn', 'Aguardando aprovação', 'clock'],
    approved: ['', 'Aprovado', 'circle-check'],
    rejected: ['danger', 'Não aprovado', 'circle-x'],
  };
  const [cls, label, ic] = map[status] ?? ['gray', status, 'info'];
  return html`<span class="pill ${cls}">${icon(ic, { size: 14 })} ${label}</span>`;
}
