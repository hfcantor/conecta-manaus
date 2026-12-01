// Cria o cliente Supabase a partir de js/config.js (com travas de segurança).
const cfg = window.PLANALTO_CONFIG || {};

function decodeJwtRole(key) {
  try {
    const part = key.split('.')[1];
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json).role;
  } catch { return null; }
}

export function configProblem() {
  const url = String(cfg.SUPABASE_URL ?? '');
  const key = String(cfg.SUPABASE_ANON_KEY ?? '');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\/?$/i.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/i.test(url)) {
    return 'not_configured';
  }
  if (!key || key.startsWith('COLE_AQUI')) return 'not_configured';
  if (key.startsWith('sb_secret_') || decodeJwtRole(key) === 'service_role') return 'secret_key';
  return null;
}

export const config = {
  whatsappMessage: cfg.WHATSAPP_MESSAGE || 'Olá! Vi seu perfil no Conecta Manaus.',
};

export let sb = null;

export function initClient() {
  if (configProblem()) return null;
  if (!window.supabase?.createClient) throw new Error('Biblioteca do Supabase não carregou.');
  sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
    auth: {
      flowType: 'pkce',            // links de e-mail voltam com ?code= (compatível com rotas #/)
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return sb;
}
