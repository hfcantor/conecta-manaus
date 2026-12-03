// Service worker do Conecta Manaus: abre rápido e mostra o app mesmo sem sinal.
// Estratégia: rede primeiro (sempre pega a versão nova) com cópia salva para quando estiver offline.
// Chamadas ao Supabase (dados, login, fotos) NUNCA são guardadas.
const VERSION = 'pc-v10';
const SHELL = [
  './', 'index.html', 'css/styles.css', 'js/app.js', 'js/config.js', 'js/vendor/supabase.js',
  'icons/logo-mark.svg', 'icons/icon-192.png', 'fonts/plus-jakarta-sans-latin-wght-normal.woff2', 'manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()).catch(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/downloads/')) return;          // APK: direto da rede, sem guardar          // Supabase etc.: direto na rede
  event.respondWith(
    fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))),
  );
});

// ---------- Avisos no celular (Web Push) ----------
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data && event.data.text() }; }
  const title = d.title || 'Conecta Manaus';
  const link = typeof d.link === 'string' && d.link.startsWith('#/') ? d.link : '#/notificacoes';
  event.waitUntil(self.registration.showNotification(title, {
    body: d.body || '',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    tag: link,               // mensagens da mesma conversa substituem a anterior
    renotify: true,
    data: { link },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL('./' + (event.notification.data?.link || '#/notificacoes'), self.registration.scope).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) { await w.focus(); return w.navigate(target).catch(() => {}); }
    }
    return self.clients.openWindow(target);
  })());
});

self.addEventListener('pushsubscriptionchange', () => { /* o app registra de novo ao abrir (syncPushOnLogin) */ });
