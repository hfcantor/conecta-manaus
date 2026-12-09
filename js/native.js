// Recursos do aplicativo Android (Capacitor). No navegador, tudo aqui é inerte.
import * as api from './api.js';
import { toast } from './ui.js';

const cap = window.Capacitor;
export const isNative = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
const P = (n) => cap?.Plugins?.[n];

/** Endereço público do site (dentro do app o endereço local não serve para compartilhar). */
export const publicBase = () => (window.PLANALTO_CONFIG?.PUBLIC_SITE_URL || location.origin).replace(/\/$/, '');

// ---------- compartilhar ----------
export const canShare = () => (isNative && !!P('Share')) || !!navigator.share;
export async function share({ title, text, url }) {
  if (isNative && P('Share')) return P('Share').share({ title, text, url, dialogTitle: 'Compartilhar' });
  return navigator.share({ title, text, url });
}

// ---------- câmera ----------
export const canCamera = () => isNative && !!P('Camera');
/** Abre a câmera e devolve a foto como Blob (ou null se a pessoa cancelar). */
export async function takePhoto() {
  try {
    const r = await P('Camera').getPhoto({ quality: 85, width: 1600, correctOrientation: true, resultType: 'dataUrl', source: 'CAMERA' });
    return await (await fetch(r.dataUrl)).blob();
  } catch { return null; }
}

// ---------- notificações no celular ----------
let pushToken = null, tokenWaiters = [];
const gotToken = (t) => { pushToken = t; tokenWaiters.splice(0).forEach((f) => f(t)); };
const waitToken = (ms = 8000) => pushToken ? Promise.resolve(pushToken) : new Promise((ok) => { tokenWaiters.push(ok); setTimeout(() => ok(null), ms); });

export async function nativePushState() {
  const PN = P('PushNotifications'); if (!PN) return 'unsupported';
  try {
    const { receive } = await PN.checkPermissions();
    if (receive === 'denied') return 'denied';
    return receive === 'granted' && localStorage.getItem('pc.nativePush') === '1' ? 'on' : 'off';
  } catch { return 'unsupported'; }
}
async function registerAndSave() {
  const PN = P('PushNotifications');
  await PN.register();
  const t = await waitToken();
  if (!t) throw Object.assign(new Error('sem token'), { userMessage: 'Não foi possível ativar os avisos agora.' });
  await api.saveDeviceToken(t);
  try { localStorage.setItem('pc.nativePush', '1'); } catch { /* ok */ }
}
export async function nativeEnablePush() {
  const PN = P('PushNotifications');
  const r = await PN.requestPermissions();
  if (r.receive !== 'granted') throw Object.assign(new Error('denied'), { userMessage: 'Você não permitiu os avisos.' });
  await registerAndSave();
}
export async function nativeDisablePush() {
  try { if (pushToken) await api.removeDeviceToken(pushToken); } catch { /* ok */ }
  try { localStorage.removeItem('pc.nativePush'); } catch { /* ok */ }
}
/** Ao entrar na conta: se o aparelho já tinha permissão, liga os avisos para esta pessoa. */
export async function nativeSyncPush() {
  try { if ((await P('PushNotifications').checkPermissions()).receive === 'granted') await registerAndSave(); } catch { /* silencioso */ }
}

// ---------- inicialização ----------
let started = false;
export function initNative() {
  if (!isNative || started) return; started = true;
  document.documentElement.classList.add('native-app');
  const SB = P('StatusBar'); try { SB?.setStyle({ style: 'LIGHT' }); SB?.setBackgroundColor({ color: '#ffffff' }); SB?.setOverlaysWebView({ overlay: false }); } catch { /* ok */ }
  setTimeout(() => { try { P('SplashScreen')?.hide({ fadeOutDuration: 250 }); } catch { /* ok */ } }, 300);

  // botão voltar do Android
  const App = P('App');
  App?.addListener('backButton', () => {
    const h = location.hash;
    if (document.querySelector('dialog[open], .modal-backdrop')) { document.querySelector('[data-close], .modal-close')?.click(); return; }
    if (h && h !== '#/' && h !== '#') history.back(); else App.exitApp();
  });

  // links do site abrem dentro do app
  App?.addListener('appUrlOpen', ({ url }) => {
    try {
      const u = new URL(url);
      if (u.hash.startsWith('#/')) location.hash = u.hash;
      else { const m = u.pathname.match(/^\/p\/([0-9a-f-]{36})/i); if (m) location.hash = '#/profissional/' + m[1]; }
    } catch { /* ignora */ }
  });

  // sem internet
  const bar = document.createElement('div');
  bar.className = 'offline-bar'; bar.hidden = true; bar.setAttribute('role', 'alert');
  bar.innerHTML = '<span>Sem conexão com a internet</span><button type="button">Tentar de novo</button>';
  bar.querySelector('button').addEventListener('click', async () => { const s = await P('Network')?.getStatus(); if (s?.connected) { bar.hidden = true; location.reload(); } else toast('Ainda sem internet.', 'info'); });
  document.body.appendChild(bar);
  const Net = P('Network');
  Net?.getStatus().then((s) => { bar.hidden = !!s.connected; }).catch(() => {});
  Net?.addListener('networkStatusChange', (s) => { bar.hidden = !!s.connected; });

  // toque leve nos botões principais
  const H = P('Haptics');
  document.addEventListener('click', (e) => { if (e.target.closest('.tabbar a, .act, [data-follow], [data-fav]')) { try { H?.impact({ style: 'LIGHT' }); } catch { /* ok */ } } }, true);

  // avisos
  const PN = P('PushNotifications');
  if (PN) {
    PN.createChannel?.({ id: 'default', name: 'Avisos do app', description: 'Novas publicações, mensagens e novidades', importance: 4, visibility: 1 }).catch(() => {});
    PN.addListener('registration', (t) => { gotToken(t.value); api.saveDeviceToken(t.value).catch(() => {}); });
    PN.addListener('pushNotificationReceived', (n) => { toast(n.title || 'Nova notificação', 'info'); });
    PN.addListener('pushNotificationActionPerformed', (a) => {
      const link = a?.notification?.data?.link;
      if (typeof link === 'string' && link.startsWith('#/')) location.hash = link;
    });
  }
}
