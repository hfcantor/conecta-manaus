// Envia aviso no celular (Web Push) para todos os aparelhos de um usuário.
// Chamada SÓ pelo banco (função public.notify via pg_net), com o cabeçalho x-push-secret.
// As chaves (segredo e VAPID) ficam na tabela private.settings do banco, lidas pela
// função get_push_config() — que só o service role pode chamar. Não precisa de Secrets.
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function db(path: string, init: RequestInit = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Use POST", { status: 405 });
  const cr = await db("rpc/get_push_config", { method: "POST", body: "{}" });
  if (!cr.ok) return Response.json({ error: "configuração indisponível" }, { status: 503 });
  const cfg: Record<string, string> = await cr.json();
  if (!cfg.push_secret || req.headers.get("x-push-secret") !== cfg.push_secret) return new Response("Não autorizado", { status: 401 });
  if (!cfg.vapid_public || !cfg.vapid_private) return Response.json({ error: "VAPID não configurado" }, { status: 503 });
  webpush.setVapidDetails(cfg.vapid_subject || "mailto:contato@conectamanaus.com.br", cfg.vapid_public, cfg.vapid_private);

  const { user_id, title, body, link } = await req.json().catch(() => ({}));
  if (!/^[0-9a-f-]{36}$/i.test(String(user_id))) return Response.json({ error: "user_id inválido" }, { status: 400 });

  const r = await db(`web_push_subscriptions?select=id,endpoint,p256dh,auth&user_id=eq.${user_id}`);
  if (!r.ok) return Response.json({ error: "falha ao ler aparelhos" }, { status: 500 });
  const subs: { id: string; endpoint: string; p256dh: string; auth: string }[] = await r.json();

  const payload = JSON.stringify({
    title: String(title || "Conecta Manaus").slice(0, 120),
    body: String(body || "").slice(0, 300),
    link: String(link || "#/notificacoes").startsWith("#/") ? String(link) : "#/notificacoes",
  });
  let sent = 0;
  const gone: string[] = [];
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: "normal" });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410 || code === 403) gone.push(s.id); // desinscrito ou chave antiga: o app inscreve de novo
      else console.error("push falhou", code, String((e as Error).message).slice(0, 200));
    }
  }));
  if (gone.length) await db(`web_push_subscriptions?id=in.(${gone.join(",")})`, { method: "DELETE" });
  return Response.json({ sent, removed: gone.length, total: subs.length });
});
