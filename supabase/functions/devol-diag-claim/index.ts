// Sonda SEM EFEITO: envia motivo inválido (XXX) só para ver se o caminho existe (400 = existe; 404 = não existe).
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { tokenML } from "../_shared/ml.ts";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const J = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
Deno.serve(async (req) => {
  const { data: seg } = await admin.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || req.headers.get("x-lucro-token") !== seg.valor) return J({ ok: false }, 401);
  const b: any = await req.json().catch(() => ({}));
  const { data: caso } = await admin.from("devol_casos").select("loja_id").eq("solicitacao_id", String(b.claim)).maybeSingle();
  if (!caso) return J({ ok: false, m: "caso não achado" });
  const tk = await tokenML(admin, caso.loja_id); if (!tk) return J({ ok: false, m: "sem token" });
  const H = { Authorization: `Bearer ${tk}`, Accept: "application/json", "Content-Type": "application/json" };
  const p = async (path: string, body: any) => { const r = await fetch(`https://api.mercadolibre.com${path}`, { method: "POST", headers: H, body: JSON.stringify(body) }); return { s: r.status, t: (await r.text()).slice(0, 300) }; };
  const novo = await p(`/marketplace/v2/claims/${b.claim}/actions/return-review-fail`, { reason: "XXX", message: "sonda", attachments: [] });
  const antigo = await p(`/post-purchase/v1/claims/${b.claim}/actions/return-review-fail`, [{ reason: "XXX", message: "sonda", attachments: [] }]);
  return J({ ok: true, novo, antigo });
});
