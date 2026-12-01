// Verificação em 2 etapas do administrador pelo WhatsApp (API oficial da Meta — WhatsApp Cloud API).
// O app ADM chama esta função logado; ela confere o login, pede ao banco um código de 6 números
// (wa_otp_issue — só o servidor pode) e manda pelo modelo de mensagem de AUTENTICAÇÃO aprovado na Meta.
// O código nunca volta para o navegador: o admin lê no WhatsApp e digita no app (admin_wa_verify).
//
// Secrets (Supabase → Edge Functions → Secrets):
//   WHATSAPP_TOKEN     token permanente (usuário do sistema) da Meta
//   WHATSAPP_PHONE_ID  "Identificação do número de telefone" do WhatsApp Manager
//   WHATSAPP_TEMPLATE  nome do modelo de autenticação (padrão: codigo_manaus)
//   WHATSAPP_LANG      idioma do modelo (padrão: pt_BR)
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? SERVICE_KEY;
const WA_TOKEN = Deno.env.get("WHATSAPP_TOKEN") ?? "";
const WA_PHONE_ID = Deno.env.get("WHATSAPP_PHONE_ID") ?? "";
const WA_TEMPLATE = Deno.env.get("WHATSAPP_TEMPLATE") ?? "codigo_manaus";
const WA_LANG = Deno.env.get("WHATSAPP_LANG") ?? "pt_BR";
const GRAPH = Deno.env.get("WHATSAPP_API_VERSION") ?? "v23.0";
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

function metaError(j: any): string {
  const code = j?.error?.code;
  if (code === 190) return "O token do WhatsApp venceu ou é inválido. Gere um token permanente na Meta.";
  if (code === 131030) return "Este número não está na lista de destinatários do número de teste da Meta.";
  if (code === 131026) return "Este número não pode receber mensagens (não tem WhatsApp ativo?).";
  if (code === 132001) return "O modelo de mensagem não foi encontrado ou ainda não foi aprovado pela Meta.";
  if (code === 131047 || code === 131049) return "O WhatsApp não entregou a mensagem agora. Tente de novo em alguns minutos.";
  return "O WhatsApp recusou o envio. Tente de novo em alguns minutos.";
}

Deno.serve(async (req) => {
  const headers = cors(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return Response.json({ error: "Use POST." }, { status: 405, headers });
  try {
    const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    // 1) confere o login no próprio Supabase (assinatura e validade do token)
    const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY, Authorization: `Bearer ${jwt}` } });
    if (!u.ok) return Response.json({ error: "Entre de novo no app ADM." }, { status: 401, headers });
    const user = await u.json();
    const claims = claimsOf(jwt);
    if (!WA_TOKEN || !WA_PHONE_ID) {
      return Response.json({ error: "O envio pelo WhatsApp ainda não foi configurado (faltam os secrets WHATSAPP_TOKEN e WHATSAPP_PHONE_ID)." }, { status: 503, headers });
    }
    const body = await req.json().catch(() => ({}));
    const phone = typeof body?.phone === "string" && body.phone.trim() ? body.phone.trim().slice(0, 30) : null;

    // 2) o banco decide se pode mandar (é admin? limite de envios? número válido?) e gera o código
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/wa_otp_issue`, {
      method: "POST", headers: svc,
      body: JSON.stringify({ p_user: user.id, p_session: claims.session_id ?? "", p_aal: claims.aal ?? "aal1", p_phone: phone }),
    });
    const issued = await r.json();
    if (!r.ok) throw new Error("wa_otp_issue: " + JSON.stringify(issued));
    if (issued.error) return Response.json({ error: issued.error }, { status: 400, headers });

    // 3) manda pelo WhatsApp (modelo de autenticação com botão "Copiar código")
    const send = await fetch(`https://graph.facebook.com/${GRAPH}/${WA_PHONE_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp", to: issued.phone, type: "template",
        template: {
          name: WA_TEMPLATE, language: { code: WA_LANG },
          components: [
            { type: "body", parameters: [{ type: "text", text: issued.code }] },
            { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: issued.code }] },
          ],
        },
      }),
    });
    if (!send.ok) {
      const j = await send.json().catch(() => ({}));
      console.error("meta", send.status, JSON.stringify(j));
      // libera para tentar de novo sem esperar 1 minuto
      await fetch(`${SUPABASE_URL}/rest/v1/admin_wa_codes?user_id=eq.${user.id}`, { method: "DELETE", headers: svc }).catch(() => {});
      return Response.json({ error: metaError(j) }, { status: 502, headers });
    }
    return Response.json({ ok: true, sent_to: issued.masked }, { headers });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Não foi possível mandar o código agora." }, { status: 500, headers });
  }
});
