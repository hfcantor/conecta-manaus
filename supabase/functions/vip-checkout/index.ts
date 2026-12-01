// Cria o pagamento do VIP no Mercado Pago (Checkout Pro: Pix, cartão e boleto).
// Chamada pelo app com o login do usuário. Secret necessário: MP_ACCESS_TOKEN.
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// Só o site oficial pode pedir pagamento pelo navegador (CORS) e voltar para ele (return_url).
const ALLOWED = ["https://conecta-manaus.netlify.app", "http://localhost:8080"];
let cors: Record<string, string> = {};
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: cors });

function db(path: string, init: RequestInit = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  cors = {
    "Access-Control-Allow-Origin": ALLOWED.includes(origin) ? origin : ALLOWED[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const token = Deno.env.get("MP_ACCESS_TOKEN");
    if (!token) return json({ error: "O pagamento online ainda não foi configurado. Fale com o administrador." }, 503);

    // quem está pedindo
    const auth = req.headers.get("Authorization") ?? "";
    const ures = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: auth } });
    if (!ures.ok) return json({ error: "Entre na sua conta para assinar o VIP." }, 401);
    const user = await ures.json();

    const { plan, return_url } = await req.json().catch(() => ({}));
    if (!["mensal", "anual"].includes(plan)) return json({ error: "Plano inválido." }, 400);
    const back = String(return_url || "");
    if (!ALLOWED.some((o) => back === o || back.startsWith(o + "/"))) {
      return json({ error: "Endereço de retorno inválido." }, 400);
    }
    const base = back.split("#")[0];

    const [wr, pr] = await Promise.all([
      db(`workers?select=id,full_name,status&user_id=eq.${user.id}`),
      db(`vip_plans?select=code,name,price,days,active&code=eq.${plan}`),
    ]);
    const worker = (await wr.json())[0];
    const p = (await pr.json())[0];
    if (!worker) return json({ error: "Cadastre seu serviço antes de assinar o VIP." }, 400);
    if (worker.status !== "approved") return json({ error: "Seu cadastro precisa estar aprovado para assinar o VIP." }, 400);
    if (!p || !p.active) return json({ error: "Plano indisponível." }, 400);

    // registra o pedido (o id vira a referência no Mercado Pago)
    const ins = await db("vip_payments", {
      method: "POST", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ worker_id: worker.id, user_id: user.id, plan: p.code, amount: p.price, days: p.days }),
    });
    if (!ins.ok) throw new Error("não foi possível registrar o pedido: " + (await ins.text()).slice(0, 200));
    const pay = (await ins.json())[0];

    const pref = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-Idempotency-Key": pay.id },
      body: JSON.stringify({
        items: [{ id: `vip-${p.code}`, title: `Conecta Manaus — ${p.name}`, quantity: 1, unit_price: Number(p.price), currency_id: "BRL" }],
        payer: { email: user.email },
        external_reference: pay.id,
        notification_url: `${SUPABASE_URL}/functions/v1/mp-webhook`,
        back_urls: {
          success: `${base}#/vip?pagamento=ok`,
          pending: `${base}#/vip?pagamento=pendente`,
          failure: `${base}#/vip?pagamento=erro`,
        },
        auto_return: "approved",
        statement_descriptor: "CONECTA MANAUS",
        metadata: { payment_ref: pay.id },
      }),
    });
    const data = await pref.json();
    if (!pref.ok) throw new Error("Mercado Pago: " + JSON.stringify(data).slice(0, 300));
    await db(`vip_payments?id=eq.${pay.id}`, { method: "PATCH", body: JSON.stringify({ mp_preference_id: data.id }) });

    return json({ url: data.init_point, id: pay.id });
  } catch (e) {
    console.error(e);
    return json({ error: "Não foi possível iniciar o pagamento. Tente de novo." }, 500);
  }
});
