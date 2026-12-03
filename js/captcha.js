// CAPTCHA (Cloudflare Turnstile). Só liga quando TURNSTILE_SITE_KEY está preenchida em js/config.js.
// Sem a chave, tudo funciona como antes (nenhum script de fora é carregado).
const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading = null;
const siteKey = () => String(window.PLANALTO_CONFIG?.TURNSTILE_SITE_KEY || '').trim();
export const captchaOn = () => !!siteKey();
function load() {
  if (!loading) loading = new Promise((res, rej) => {
    if (window.turnstile) return res();
    const s = document.createElement('script');
    s.src = SRC; s.async = true; s.onload = () => res(); s.onerror = () => rej(new Error('captcha_load'));
    document.head.appendChild(s);
  });
  return loading;
}
const MSG = 'Não foi possível confirmar que você é uma pessoa. Confira sua internet e tente de novo.';
/** Desenha a verificação dentro de `box`. Devolve { token(), reset() }. Sem chave configurada, token() devolve undefined. */
export function mountCaptcha(box) {
  if (!captchaOn() || !box) return { token: async () => undefined, reset() {} };
  let id = null, tok = null, failed = false;
  const waiters = [];
  const flush = (ok, v) => waiters.splice(0).forEach((w) => (ok ? w.res(v) : w.rej(new Error(MSG))));
  load().then(() => {
    id = window.turnstile.render(box, {
      sitekey: siteKey(), appearance: 'interaction-only', theme: 'light', language: 'pt-br',
      callback: (t) => { tok = t; flush(true, t); },
      'expired-callback': () => { tok = null; },
      'error-callback': () => { tok = null; failed = true; flush(false); },
    });
  }).catch(() => { failed = true; flush(false); });
  return {
    token: () => tok ? Promise.resolve(tok) : failed ? Promise.reject(new Error(MSG)) : new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error(MSG)), 25000);
      waiters.push({ res: (t) => { clearTimeout(to); res(t); }, rej: (e) => { clearTimeout(to); rej(e); } });
    }),
    reset() { tok = null; failed = false; try { if (id !== null) window.turnstile.reset(id); } catch { /* ok */ } },
  };
}
