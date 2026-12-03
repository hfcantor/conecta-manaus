// =====================================================================
//  CONFIGURAÇÃO PÚBLICA DO CONECTA MANAUS
//  Preencha com os dados do SEU projeto Supabase
//  (Supabase → Project Settings → API).
//
//  ✔ A "anon/publishable key" É PÚBLICA por natureza: a segurança vem das
//    regras RLS do banco (supabase/schema.sql).
//  ✘ NUNCA coloque aqui a "service_role" / "secret key". O app se recusa a
//    iniciar se detectar uma chave secreta.
// =====================================================================
window.PLANALTO_CONFIG = {
  SUPABASE_URL: 'https://nnrcjzriupfgckklckxa.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_XaPoRD4Q0KvGW4yv-l-wEA_mEKd0oA0', // chave PÚBLICA (publishable)
  // Mensagem que já aparece escrita quando o cliente abre o WhatsApp do profissional ({nome} = primeiro nome)
  // Endereços dos dois apps (site público e app administrativo separado)
  PUBLIC_SITE_URL: 'https://conecta-manaus.netlify.app',
  ADMIN_APP_URL: 'https://conecta-manaus-admin.netlify.app',
  // Chave PÚBLICA dos avisos no celular (Web Push / VAPID). A chave privada fica só no banco.
  VAPID_PUBLIC_KEY: 'BLzRAmbnZ0HBRc3F2ntrmsYNhaPbiEOF_X_DQqQmAMAU1BXsByP18bGc4IaxKGBMttm3N0d_lIETkS5N_tPcJoQ',
  // CAPTCHA (Cloudflare Turnstile): cole aqui a Site Key PÚBLICA. Vazio = sem CAPTCHA.
  TURNSTILE_SITE_KEY: '0x4AAAAAAGeJKZsyNCorBSud',
  WHATSAPP_MESSAGE: 'Olá, {nome}! Vi seu perfil no Conecta Manaus e gostaria de pedir um orçamento.',
};
