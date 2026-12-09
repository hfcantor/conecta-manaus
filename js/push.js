// Avisos no celular (Web Push). A chave pública VAPID fica em js/config.js.
import * as api from './api.js';
import { isNative, nativePushState, nativeEnablePush, nativeDisablePush, nativeSyncPush } from './native.js';

const KEY = () => window.PLANALTO_CONFIG?.VAPID_PUBLIC_KEY || '';

export function pushSupported() {
  if (isNative) return true;
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !!KEY();
}

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration() ?? await navigator.serviceWorker.register('sw.js');
  await navigator.serviceWorker.ready;
  return reg;
}

/** 'on' | 'off' | 'denied' | 'unsupported' */
export async function pushState() {
  if (isNative) return nativePushState();
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    return sub && sameKey(sub) && Notification.permission === 'granted' ? 'on' : 'off';
  } catch { return 'off'; }
}

function b64ToBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** A inscrição foi feita com a NOSSA chave? (versões antigas do site usavam outra) */
function sameKey(sub) {
  try {
    const k = sub?.options?.applicationServerKey;
    if (!k) return true;                         // navegador não informa: confia
    const a = new Uint8Array(k), b = b64ToBytes(KEY());
    return a.length === b.length && a.every((x, i) => x === b[i]);
  } catch { return true; }
}

async function freshSubscription(reg) {
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub)) { await sub.unsubscribe().catch(() => {}); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(KEY()) });
  return sub;
}

export async function enablePush() {
  if (isNative) return nativeEnablePush();
  if (!pushSupported()) throw Object.assign(new Error('unsupported'), { userMessage: 'Este navegador não aceita avisos.' });
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw Object.assign(new Error('denied'), { userMessage: 'Você não permitiu os avisos.' });
  const reg = await registration();
  const sub = await freshSubscription(reg);
  await api.savePushSubscription(sub);
}

export async function disablePush() {
  if (isNative) return nativeDisablePush();
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { await api.removePushSubscription(sub.endpoint); await sub.unsubscribe().catch(() => {}); }
}

/** Ao entrar na conta: se o aparelho já tinha avisos ligados, liga para esta pessoa. */
export async function syncPushOnLogin() {
  if (isNative) return nativeSyncPush();
  try {
    if (!pushSupported() || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || !(await reg.pushManager.getSubscription())) return;
    await api.savePushSubscription(await freshSubscription(reg));   // troca inscrição antiga pela nova chave
  } catch { /* silencioso */ }
}
