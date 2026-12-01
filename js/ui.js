// Helpers de interface: template com escape automático, ícones, toast, modal.
import { ICONS } from './icons.js';
import { initials } from './utils.js';

// ---------- html`` com escape automático (evita XSS) ----------
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }

export function esc(v) {
  return String(v).replace(/[&<>"'`]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]));
}
function toStr(v) {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(toStr).join('');
  return esc(v);
}
/** Interpolações são escapadas; resultados de html`` aninhados passam direto. */
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => { out += s + (i < vals.length ? toStr(vals[i]) : ''); });
  return new Safe(out);
}
/** Marca texto como HTML confiável (use só com conteúdo do próprio app). */
export const raw = (s) => new Safe(String(s));

export function mount(el, safe) {
  el.innerHTML = safe instanceof Safe ? safe.s : esc(safe);
}

// ---------- DOM ----------
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// ---------- Ícones ----------
export function icon(name, { size = 22, cls = '', label } = {}) {
  const inner = ICONS[name] ?? ICONS['briefcase'];
  const a11y = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"';
  return raw(`<svg class="icon ${esc(cls)}" ${a11y} width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`);
}
export const hasIcon = (name) => name in ICONS;
export const iconNames = () => Object.keys(ICONS);

// ---------- Avatar ----------
export function avatar(name, url, size = 56) {
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.36)}px`;
  if (url) return html`<img class="avatar" style="${style}" src="${url}" alt="Foto de ${name}" loading="lazy" decoding="async">`;
  return html`<span class="avatar avatar-initials" style="${style}" aria-hidden="true">${initials(name)}</span>`;
}

// ---------- Toast ----------
let toastTimer;
export function toast(message, type = 'info') {
  let box = document.getElementById('toast');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toast';
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    document.body.appendChild(box);
  }
  box.className = `toast toast-${type} show`;
  box.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), type === 'error' ? 6000 : 3500);
}

// ---------- Modal ----------
/**
 * Abre um modal acessível. Retorna { el, close }.
 * `onClose` é chamado ao fechar (por qualquer motivo).
 */
export function openModal(content, { title = '', onClose } = {}) {
  const prevFocus = document.activeElement;
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1">
    <button class="modal-x" type="button" aria-label="Fechar">${icon('x').s}</button>
    <div class="modal-body"></div></div>`;
  const body = overlay.querySelector('.modal-body');
  body.innerHTML = content instanceof Safe ? content.s : esc(content);
  document.body.appendChild(overlay);
  document.body.classList.add('modal-open');
  const modal = overlay.querySelector('.modal');
  modal.focus();
  let closed = false;
  const close = (value) => {
    if (closed) return; closed = true;
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    if (!document.querySelector('.modal-overlay')) document.body.classList.remove('modal-open');
    prevFocus?.focus?.();
    onClose?.(value);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  overlay.querySelector('.modal-x').addEventListener('click', () => close());
  return { el: body, close };
}

/** Confirmação simples: retorna Promise<boolean>. */
export function confirmDialog({ title, message, confirmText = 'Confirmar', danger = false }) {
  return new Promise((resolve) => {
    let result = false;
    const m = openModal(html`
      <h2 class="modal-title">${title}</h2>
      <p class="muted">${message}</p>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-act="no" type="button">Cancelar</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="yes" type="button">${confirmText}</button>
      </div>`, { title, onClose: () => resolve(result) });
    m.el.querySelector('[data-act=no]').addEventListener('click', () => m.close());
    m.el.querySelector('[data-act=yes]').addEventListener('click', () => { result = true; m.close(); });
    m.el.querySelector('[data-act=yes]').focus();
  });
}

/** Pede um texto (ex.: motivo da rejeição). Retorna Promise<string|null>. */
export function promptDialog({ title, message = '', label, placeholder = '', confirmText = 'Enviar', maxLength = 300, required = false }) {
  return new Promise((resolve) => {
    let result = null;
    const m = openModal(html`
      <h2 class="modal-title">${title}</h2>
      ${message ? html`<p class="muted">${message}</p>` : ''}
      <label class="field"><span class="label">${label}</span>
        <textarea class="input" rows="3" maxlength="${maxLength}" placeholder="${placeholder}" data-f="txt"></textarea>
        <span class="field-error" data-f="err" hidden></span></label>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-act="no" type="button">Cancelar</button>
        <button class="btn btn-primary" data-act="yes" type="button">${confirmText}</button>
      </div>`, { title, onClose: () => resolve(result) });
    const txt = m.el.querySelector('[data-f=txt]');
    const err = m.el.querySelector('[data-f=err]');
    m.el.querySelector('[data-act=no]').addEventListener('click', () => m.close());
    m.el.querySelector('[data-act=yes]').addEventListener('click', () => {
      const v = txt.value.trim();
      if (required && !v) { err.hidden = false; err.textContent = 'Escreva um motivo.'; txt.focus(); return; }
      result = v; m.close();
    });
    txt.focus();
  });
}

// ---------- Botão ocupado ----------
export async function withBusy(btn, fn, busyText) {
  if (!btn || btn.disabled) return;
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  if (busyText) btn.innerHTML = `<span class="spinner" aria-hidden="true"></span> ${esc(busyText)}`;
  try { return await fn(); }
  finally { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.innerHTML = old; }
}

export function skeletonCards(n = 4) {
  return html`<div class="grid-cards">${Array.from({ length: n }, () => html`<div class="card skeleton-card"><div class="sk sk-circle"></div><div class="sk-lines"><div class="sk sk-line"></div><div class="sk sk-line short"></div></div></div>`)}</div>`;
}

export function emptyState({ iconName = 'search', title, text, action }) {
  return html`<div class="empty card">
    <div class="empty-icon">${icon(iconName, { size: 34 })}</div>
    <h3>${title}</h3>${text ? html`<p class="muted">${text}</p>` : ''}${action ?? ''}</div>`;
}

export function errorState(message, retryLabel = 'Tentar de novo') {
  return html`<div class="empty card error-state">
    <div class="empty-icon">${icon('triangle-alert', { size: 34 })}</div>
    <h3>Ops!</h3><p class="muted">${message}</p>
    <button class="btn btn-primary" type="button" data-retry>${retryLabel}</button></div>`;
}
