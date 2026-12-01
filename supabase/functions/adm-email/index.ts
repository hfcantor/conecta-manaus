// Verificação em 2 etapas do administrador por E-MAIL.
// O app ADM chama logado; a função confere o login, pede ao banco um código de 6 números
// (email_otp_issue — só o servidor pode) e manda para o e-mail da conta do admin pelo Resend.
// O código nunca volta para o navegador: o admin lê no e-mail e digita no app (admin_wa_verify).
//
// Secrets (Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY  chave da API do Resend (resend.com → API Keys)
//   RESEND_FROM     opcional. Sem domínio próprio, use o padrão abaixo (só envia para o e-mail dono da conta do Resend)
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? SERVICE_KEY;
const RESEND_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM = Deno.env.get("RESEND_FROM") ?? "Conecta Manaus <onboarding@resend.dev>";
const ALLOWED = ["https://conecta-manaus-admin.netlify.app", "http://localhost:8080"];

function cors(req: Request) {
  const o = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ALLOWED.includes(o) ? o : ALLOWED[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
const svc = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" };

function claimsOf(jwt: string): Record<string, unknown> {
  const p = jwt.split(".")[1] ?? "";
  return JSON.parse(atob(p.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(p.length / 4) * 4, "=")));
}

function emailHtml(code: string) {
  return `<div style="font-family:Arial,sans-serif;max-width:420px;margin:auto;padding:24px;color:#0f172a">
  <h2 style="margin:0 0 8px">Conecta Manaus Admin</h2>
  <p style="margin:0 0 16px">Seu código para entrar no painel administrativo:</p>
  <div style="font-size:34px;font-weight:800;letter-spacing:8px;background:#f1f5f9;border-radius:12px;padding:16px;text-align:center">${code}</div>
  <p style="margin:16px 0 0;font-size:14px;color:#475569">Vale por 10 minutos. Se não foi você que tentou entrar, <b>troque sua senha agora</b> — alguém sabe a sua senha.</p>
</div>`;
}

Deno.serve(async (req) => {
  const headers = cors(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return Response.json({ error: "Use POST." }, { status: 405, headers });
  try {
    const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY, Authorization: `Bearer ${jwt}` } });
    if (!u.ok) return Response.json({ error: "Entre de novo no app ADM." }, { status: 401, headers });
    const user = await u.json();
    const claims = claimsOf(jwt);
    if (!RESEND_KEY) {
      return Response.json({ error: "O envio por e-mail ainda não foi configurado (falta o secret RESEND_API_KEY)." }, { status: 503, headers });
    }
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/email_otp_issue`, {
      method: "POST", headers: svc, body: JSON.stringify({ p_user: user.id, p_session: claims.session_id ?? "" }),
    });
    const issued = await r.json();
    if (!r.ok) throw new Error("email_otp_issue: " + JSON.stringify(issued));
    if (issued.error) return Response.json({ error: issued.error }, { status: 400, headers });

    const send = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: FROM, to: [issued.email],
        subject: `${issued.code} é seu código do Conecta Manaus Admin`,
        html: emailHtml(issued.code),
        text: `Seu código do Conecta Manaus Admin: ${issued.code}\nVale por 10 minutos. Se não foi você, troque sua senha agora.`,
      }),
    });
    if (!send.ok) {
      const j = await send.json().catch(() => ({}));
      console.error("resend", send.status, JSON.stringify(j));
      await fetch(`${SUPABASE_URL}/rest/v1/admin_wa_codes?user_id=eq.${user.id}`, { method: "DELETE", headers: svc }).catch(() => {});
      const msg = send.status === 403
        ? "O Resend só envia para o e-mail dono da conta dele. Crie a conta do Resend com o mesmo e-mail do admin."
        : send.status === 401 ? "A chave do Resend (RESEND_API_KEY) está errada." : "O e-mail não pôde ser enviado agora. Tente de novo.";
      return Response.json({ error: msg }, { status: 502, headers });
    }
    return Response.json({ ok: true, sent_to: issued.masked }, { headers });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Não foi possível mandar o código agora." }, { status: 500, headers });
  }
});
