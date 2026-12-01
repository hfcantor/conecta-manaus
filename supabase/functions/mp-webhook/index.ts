// Recebe os avisos do Mercado Pago. Não confia no conteúdo do aviso: consulta o
// pagamento direto na API do Mercado Pago com o nosso token antes de ativar o VIP.
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function db(path: string, init: RequestInit = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
}

// Assinatura do Mercado Pago (opcional): se o secret MP_WEBHOOK_SECRET existir, avisos sem assinatura válida são recusados.
async function validSignature(req: Request, dataId: string): Promise<boolean> {
  const secret = Deno.env.get("MP_WEBHOOK_SECRET");
  if (!secret) return true;
  const sig = req.headers.get("x-signature") ?? "", reqId = req.headers.get("x-request-id") ?? "";
  const parts = Object.fromEntries(sig.split(",").map((p) => p.trim().split("=") as [string, string]));
  if (!parts.ts || !parts.v1) return false;
  const manifest = `id:${dataId.toLowerCase()};request-id:${reqId};ts:${parts.ts};`;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(manifest)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex.length === parts.v1.length && [...hex].reduce((d, c, i) => d | (c.charCodeAt(0) ^ parts.v1.charCodeAt(i)), 0) === 0;
}

Deno.serve(async (req) => {
  const token = Deno.env.get("MP_ACCESS_TOKEN");
  if (!token) return new Response("não configurado", { status: 503 });
  const url = new URL(req.url);
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const type = body.type ?? body.topic ?? url.searchParams.get("type") ?? url.searchParams.get("topic");
  const id = String(body.data?.id ?? url.searchParams.get("data.id") ?? url.searchParams.get("id") ?? "");
  if (type !== "payment" || !/^\d{1,30}$/.test(id)) return new Response("ignorado", { status: 200 });
  if (!(await validSignature(req, id))) { console.warn("assinatura inválida", id); return new Response("assinatura inválida", { status: 401 }); }

  const r = await fetch(`https://api.mercadopago.com/v1/payments/${id}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return new Response("falha ao consultar pagamento", { status: 500 }); // o MP tenta de novo
  const p = await r.json();
  const ref = String(p.external_reference ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(ref)) return new Response("sem referência", { status: 200 });
  console.log("pagamento", p.id, "status:", p.status, p.status_detail ?? "", "ref:", ref);

  // Só vale pagamento REAL, aprovado, em reais e creditado — conferido direto na API do Mercado Pago
  if (p.status === "approved" && p.currency_id === "BRL" && p.live_mode !== false) {
    const res = await db("rpc/vip_mark_paid", {
      method: "POST",
      body: JSON.stringify({ p_ref: ref, p_mp_payment_id: String(p.id), p_amount: Number(p.transaction_amount) }),
    });
    const out = await res.text();
    if (!res.ok) { console.error("vip_mark_paid", out); return new Response("erro", { status: 500 }); }
    console.log("VIP", ref, out);
  } else if (["rejected", "cancelled", "refunded", "charged_back"].includes(p.status)) {
    // recusado/cancelado: pedido não concluído. Estornado/contestado depois de pago: o VIP é retirado.
    const res = await db("rpc/vip_mark_refunded", {
      method: "POST", body: JSON.stringify({ p_ref: ref, p_mp_payment_id: String(p.id), p_status: String(p.status) }),
    });
    console.log("estorno/recusa", ref, p.status, await res.text());
  }
  return new Response("ok", { status: 200 });
});
