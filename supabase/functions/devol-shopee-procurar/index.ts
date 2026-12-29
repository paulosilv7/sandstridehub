// Diagnóstico, SOMENTE LEITURA (GET em lista fechada): detalhes de um pedido/devolução da Shopee (peso, rastreio, fotos do comprador).
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const PID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
async function hmac(k: string, m: string) {
  const c = await crypto.subtle.importKey("raw", new TextEncoder().encode(k), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", c, new TextEncoder().encode(m));
  return Array.from(new Uint8Array(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function get(path: string, token: string, shop: string, params: Record<string, string>) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(KEY, `${PID}${path}${ts}${token}${shop}`);
  const r = await fetch(`${HOST}${path}?${new URLSearchParams({ ...params, partner_id: PID, timestamp: String(ts), access_token: token, shop_id: shop, sign })}`);
  const j: any = await r.json().catch(() => ({}));
  return j.error ? { erro: `${j.error} ${String(j.message ?? "").slice(0, 160)}` } : (j.response ?? j);
}
Deno.serve(async (req) => {
  const { data: seg } = await sb.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || req.headers.get("x-lucro-token") !== seg.valor) return new Response("não autorizado", { status: 401 });
  const b: any = await req.json().catch(() => ({}));
  const { data: l } = await sb.from("lojas").select("id").eq("apelido", b.loja ?? "Creation Heaven").eq("marketplace", "shopee").maybeSingle();
  const { data: c } = await sb.from("credenciais_lojas").select("token_acesso, dados_extras").eq("loja_id", l?.id).maybeSingle();
  const shop = String((c?.dados_extras as any)?.shop_id ?? ""), tk = c?.token_acesso ?? "";
  const out: any = {};
  if (Array.isArray(b.pesos)) {
    out.pesos = [];
    for (let i = 0; i < b.pesos.length && i < 150; i += 50) {
      const d: any = await get("/api/v2/order/get_order_detail", tk, shop, { order_sn_list: b.pesos.slice(i, i + 50).join(","), response_optional_fields: "item_list,package_list,order_chargeable_weight_gram,actual_shipping_fee" });
      if (d.erro) { out.erro = d.erro; break; }
      for (const o of d.order_list ?? []) out.pesos.push({ p: o.order_sn, g: o.order_chargeable_weight_gram ?? null, pk: (o.package_list ?? []).map((x: any) => x.parcel_chargeable_weight_gram ?? null), q: (o.item_list ?? []).reduce((s: number, x: any) => s + Number(x.model_quantity_purchased ?? 0), 0), f: o.actual_shipping_fee ?? null });
    }
    return new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json" } });
  }
  const osn = String(b.pedido ?? ""), rsn = String(b.solicitacao ?? "");
  const o: any = await get("/api/v2/order/get_order_detail", tk, shop, { order_sn_list: osn, response_optional_fields: "item_list,package_list,order_chargeable_weight_gram,actual_shipping_fee,pickup_done_time,note" });
  const x = o.order_list?.[0] ?? o;
  out.pedido = { erro: x.erro, st: x.order_status, g: x.order_chargeable_weight_gram, frete: x.actual_shipping_fee, pk: x.package_list, itens: (x.item_list ?? []).map((i: any) => ({ sku: i.model_sku, q: i.model_quantity_purchased, peso: i.weight })), coleta: x.pickup_done_time };
  const d: any = await get("/api/v2/returns/get_return_detail", tk, shop, { return_sn: rsn });
  delete d.user; out.devolucao = d;
  out.motivos = await get("/api/v2/returns/get_return_dispute_reason", tk, shop, { return_sn: rsn });
  out.rastreio = await get("/api/v2/logistics/get_tracking_info", tk, shop, { order_sn: osn });
  out.reverso = await get("/api/v2/returns/get_reverse_tracking_info", tk, shop, { return_sn: rsn });
  return new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json" } });
});
