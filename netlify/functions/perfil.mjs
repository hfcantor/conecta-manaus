// Página de pré-visualização do perfil (para o WhatsApp, Facebook etc.).
// O link /p/<id> mostra nome, profissão e foto na prévia e leva a pessoa para o perfil no app.
// Só usa dados públicos (view workers_public): o WhatsApp do profissional NÃO aparece aqui.
const SB = 'https://nnrcjzriupfgckklckxa.supabase.co', KEY = 'sb_publishable_XaPoRD4Q0KvGW4yv-l-wEA_mEKd0oA0', SITE = 'https://conecta-manaus.netlify.app', BUCKET = 'worker-photos', APP = 'Conecta Manaus';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cut = (s, n) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };

export default async (req) => {
  const u = new URL(req.url);
  const id = (u.pathname.split('/').filter(Boolean).pop() || '').trim();
  let w = null;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    try {
      const r = await fetch(`${SB}/rest/v1/workers_public?id=eq.${id}&select=full_name,profession,community,description,photo_path,rating_avg,rating_count&limit=1`,
        { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
      if (r.ok) w = (await r.json())[0] || null;
    } catch { /* usa a prévia genérica */ }
  }
  let title = APP, desc = 'Quem precisa encontra. Quem trabalha aparece.', img = `${SITE}/icons/og-default.png`, target = '/', canon = SITE + '/';
  if (w) {
    title = `${w.full_name} — ${w.profession} | ${APP}`;
    const nota = w.rating_count > 0 ? ` ★ ${String(w.rating_avg).replace('.', ',')} (${w.rating_count} ${w.rating_count === 1 ? 'avaliação' : 'avaliações'}).` : '';
    desc = cut(`${w.profession} em ${w.community}.${nota} ${w.description || ''}`, 200);
    if (w.photo_path) img = `${SB}/storage/v1/object/public/${BUCKET}/${w.photo_path.split('/').map(encodeURIComponent).join('/')}`;
    target = `/#/profissional/${id}`; canon = `${SITE}/p/${id}`;
  }
  const body = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>${esc(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canon)}">
<meta property="og:type" content="${w ? 'profile' : 'website'}">
<meta property="og:site_name" content="${esc(APP)}">
<meta property="og:locale" content="pt_BR">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canon)}">
<meta property="og:image" content="${esc(img)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(img)}">
<meta http-equiv="refresh" content="0;url=${esc(target)}">
</head><body style="font-family:system-ui,sans-serif;padding:24px"><p>Abrindo o perfil… <a href="${esc(target)}">Toque aqui se não abrir.</a></p></body></html>`;
  return new Response(body, { status: 200, headers: {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'public, max-age=0, must-revalidate',
    'netlify-cdn-cache-control': 'public, s-maxage=300, stale-while-revalidate=600',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
  } });
};
export const config = { path: '/p/*' };
