// Backup dos dados do Conecta Manaus em um armazenamento PRIVADO (bucket "backups").
// Quem pode chamar: o agendamento diário do banco (cabeçalho x-backup-secret) ou um
// administrador logado (com verificação em 2 etapas, se ativada) pelo app ADM.
// Guarda 30 dias de cópias (no mínimo as 7 mais recentes).
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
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
const svc = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` };

async function rpc(name: string, headers: Record<string, string>, body: unknown = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

function safeEqual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  const headers = cors(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return Response.json({ error: "Use POST." }, { status: 405, headers });
  try {
    // 1) autorização
    let who = "";
    const cfgRes = await rpc("get_push_config", svc);
    const cfg = cfgRes.ok ? await cfgRes.json() : {};
    const secret = req.headers.get("x-backup-secret") ?? "";
    if (secret && cfg.backup_secret && safeEqual(secret, cfg.backup_secret)) who = "agendamento";
    else {
      const auth = req.headers.get("Authorization") ?? "";
      const chk = await rpc("admin_backup_check", { apikey: ANON_KEY || SERVICE_KEY, Authorization: auth });
      if (chk.ok && (await chk.json()) === true) who = "admin";
    }
    if (!who) return Response.json({ error: "Não autorizado." }, { status: 401, headers });

    // 2) gerar e compactar
    const snap = await rpc("backup_snapshot", svc);
    if (!snap.ok) throw new Error("snapshot: " + (await snap.text()).slice(0, 200));
    const raw = new Uint8Array(await snap.arrayBuffer());
    const gz = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
    const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 16);
    const name = `manaus-${stamp}-${who}.json.gz`;

    // 3) salvar no bucket privado
    const up = await fetch(`${SUPABASE_URL}/storage/v1/object/backups/${name}`, {
      method: "POST", headers: { ...svc, "Content-Type": "application/gzip", "x-upsert": "true" }, body: gz,
    });
    if (!up.ok) throw new Error("upload: " + (await up.text()).slice(0, 200));

    // 4) apagar cópias com mais de 30 dias (mantém sempre as 7 mais novas)
    const list = await fetch(`${SUPABASE_URL}/storage/v1/object/list/backups`, {
      method: "POST", headers: { ...svc, "Content-Type": "application/json" },
      body: JSON.stringify({ prefix: "", limit: 1000, sortBy: { column: "created_at", order: "desc" } }),
    });
    let removed = 0;
    if (list.ok) {
      const files: { name: string; created_at: string }[] = await list.json();
      const old = files.slice(7).filter((f) => Date.now() - new Date(f.created_at).getTime() > 30 * 864e5).map((f) => f.name);
      if (old.length) {
        const del = await fetch(`${SUPABASE_URL}/storage/v1/object/backups`, { method: "DELETE", headers: { ...svc, "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: old }) });
        if (del.ok) removed = old.length;
      }
    }
    return Response.json({ ok: true, name, bytes: gz.length, original: raw.length, removed }, { headers });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Falha ao gerar o backup." }, { status: 500, headers });
  }
});
