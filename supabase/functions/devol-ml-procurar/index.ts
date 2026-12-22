// Diagnóstico SOMENTE LEITURA: para cada número informado, diz a qual pedido/envio/reclamação do Mercado Livre ele leva. Não grava nada.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const ML = "https://api.mercadolibre.com";
async function get(p: string, tk: string, extra: Record<string, string> = {}) {
  try {
    const r = await fetch(`${ML}${p}`, { headers: { Authorization: `Bearer ${tk}`, Accept: "application/json", ...extra }, signal: AbortSignal.timeout(15_000) });
    return { ok: r.ok, status: r.status, j: await r.json().catch(() => null) };
  } catch (_) { return { ok: false, status: 0, j: null }; }
}
Deno.serve(async (req) => {
  const { data: seg } = await admin.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || req.headers.get("x-lucro-token") !== seg.valor) return new Response("não autorizado", { status: 401 });
  const corpo: any = await req.json().catch(() => ({}));
  const nums: string[] = (corpo.numeros ?? []).map((n: any) => String(n).replace(/\D/g, "")).filter((n: string) => n.length >= 8).slice(0, 20);
  const { data: lojas } = await admin.from("lojas").select("id, apelido").eq("marketplace", "mercado_livre").eq("ativa", true);
  const out: any[] = [];
  for (const n of nums) {
    let achou: any = { numero: n, achou: false };
    for (const l of lojas ?? []) {
      const { data: c } = await admin.from("credenciais_lojas").select("token_acesso, expira_em").eq("loja_id", l.id).maybeSingle();
      if (!c?.token_acesso || !c.expira_em || new Date(c.expira_em).getTime() < Date.now()) continue;
      const sh = await get(`/shipments/${n}`, c.token_acesso, { "x-format-new": "true" });
      (achou.tentativas ??= []).push({ loja: l.apelido, http: sh.status, msg: String(sh.j?.message ?? sh.j?.error ?? "").slice(0, 120) });
      if (!sh.ok || !sh.j?.id) continue;
      const pedido = String(sh.j.order_id ?? sh.j.order?.id ?? "");
      const cl = pedido ? await get(`/post-purchase/v1/claims/search?resource=order&resource_id=${pedido}`, c.token_acesso) : null;
      const { data: caso } = pedido ? await admin.from("devol_casos").select("id, status").eq("pedido", pedido).limit(1).maybeSingle() : { data: null };
      achou = { numero: n, achou: true, loja: l.apelido, pedido, tipo_envio: sh.j.type ?? null, logistic: sh.j.logistic_type ?? null, status: sh.j.status, substatus: sh.j.substatus, reclamacoes: (cl?.j?.data ?? []).map((x: any) => ({ id: x.id, status: x.status, stage: x.stage, type: x.type })), no_hub: caso ? caso.status : null };
      break;
    }
    out.push(achou);
  }
  return new Response(JSON.stringify({ ok: true, out }), { headers: { "Content-Type": "application/json" } });
});
