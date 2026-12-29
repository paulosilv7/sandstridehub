// Diagnóstico SOMENTE LEITURA: para cada envio + pedido informado, mostra situação, destino, histórico e reclamações no Mercado Livre. Não grava nada.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
async function get(p: string, tk: string, extra: Record<string, string> = {}) {
  try {
    const r = await fetch(`https://api.mercadolibre.com${p}`, { headers: { Authorization: `Bearer ${tk}`, Accept: "application/json", ...extra }, signal: AbortSignal.timeout(15_000) });
    return { ok: r.ok, status: r.status, j: await r.json().catch(() => null) as any };
  } catch (_) { return { ok: false, status: 0, j: null as any }; }
}
Deno.serve(async (req) => {
  const { data: seg } = await admin.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || req.headers.get("x-lucro-token") !== seg.valor) return new Response("não autorizado", { status: 401 });
  const corpo: any = await req.json().catch(() => ({}));
  const { data: lojas } = await admin.from("lojas").select("id, apelido").eq("marketplace", "mercado_livre").eq("ativa", true);
  const out: any[] = [];
  for (const it of (corpo.itens ?? []).slice(0, 10)) {
    const envio = String(it.envio ?? "").replace(/\D/g, ""), pedido = String(it.pedido ?? "").replace(/\D/g, "");
    for (const l of lojas ?? []) {
      const { data: c } = await admin.from("credenciais_lojas").select("token_acesso, expira_em").eq("loja_id", l.id).maybeSingle();
      if (!c?.token_acesso || new Date(c.expira_em).getTime() < Date.now()) continue;
      const tk = c.token_acesso;
      const o = await get(`/orders/${pedido}`, tk);
      if (!o.ok || !o.j?.id) continue;
      const s = await get(`/shipments/${envio}`, tk, { "x-format-new": "true" });
      const h = await get(`/shipments/${envio}/history`, tk);
      const cl = await get(`/post-purchase/v1/claims/search?resource=order&resource_id=${pedido}`, tk);
      const cl2 = await get(`/post-purchase/v1/claims/search?resource=shipment&resource_id=${envio}`, tk);
      const a = s.j?.destination?.shipping_address ?? s.j?.receiver_address ?? {};
      out.push({ loja: l.apelido, pedido, envio, envio_do_pedido: o.j.shipping?.id, st: o.j.status, tags: o.j.tags, pago: (o.j.payments ?? []).map((p: any) => ({ st: p.status, total: p.total_paid_amount, dev: p.transaction_amount_refunded })), item: (o.j.order_items ?? []).map((x: any) => ({ sku: x.item?.seller_sku, q: x.quantity })), envio_st: [s.status, s.j?.status, s.j?.substatus], nome: s.j?.destination?.receiver_name ?? s.j?.receiver_address?.receiver_name, cidade: a.city?.name, bairro: a.neighborhood?.name, cep: a.zip_code, rastreio: s.j?.tracking_number, hist: Array.isArray(h.j) ? h.j.map((x: any) => [x.status, x.substatus, x.date]) : (h.j?.date_history ?? h.status), rec: [...(cl.j?.data ?? []), ...(cl2.j?.data ?? [])].map((x: any) => ({ id: x.id, st: x.status, t: x.type })), rec_http: [cl.status, cl2.status] });
      break;
    }
  }
  return new Response(JSON.stringify({ ok: true, out }), { headers: { "Content-Type": "application/json" } });
});
