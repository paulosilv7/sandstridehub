// Gerente de Vendas investigando um anúncio do ML que perdeu visitas. SÓ LEITURA no Mercado Livre.
// Chamada pelo banco (x-fin-token). Corpo: { loja_id, itens: [..5] } → fatos de cada anúncio.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { ML_API, tokenML } from "../_shared/ml.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}

Deno.serve(async (req) => {
  if (req.headers.get("x-fin-token") !== await segredo()) return resp({ ok: false }, 401);
  const { loja_id, itens } = await req.json();
  const token = await tokenML(db, loja_id);
  if (!token) return resp({ erro: "conexão precisa ser refeita" }, 409);
  const g = async (p: string, h: Record<string, string> = {}): Promise<any> => {
    for (let t = 0; ; t++) {
      const r = await fetch(ML_API + p, { headers: { Authorization: `Bearer ${token}`, ...h } });
      if (r.status === 429 && t < 3) { await new Promise((ok) => setTimeout(ok, 1500 * (t + 1))); continue; }
      const j: any = await r.json().catch(() => ({}));
      return r.ok ? j : { _erro: r.status, _msg: String(j.message ?? j.error ?? "").slice(0, 120) };
    }
  };
  const uid = (await g("/users/me")).id;
  const saida: any[] = [];
  for (const id of (itens ?? []).slice(0, 5)) {
    const it = await g(`/items/${id}`);
    const [desempenho, promos, precos, visitas, ads, pedidos] = await Promise.all([
      g(`/item/${id}/performance`),
      g(`/seller-promotions/items/${id}?app_version=v2`),
      g(`/items/${id}/prices`),
      g(`/items/${id}/visits/time_window?last=30&unit=day`),
      g(`/advertising/MLB/product_ads/items/${id}`, { "Api-Version": "2" }),
      g(`/orders/search?seller=${uid}&q=${id}&sort=date_desc&limit=50`),
    ]);
    const disputa = it.catalog_listing ? await g(`/items/${id}/price_to_win?version=v2`) : null;
    saida.push({
      id, status: it.status, sub_status: it.sub_status, tags: it.tags, saude: it.health, tipo: it.listing_type_id,
      catalogo: it.catalog_listing, produto_catalogo: it.catalog_product_id, familia: it.family_name, up: it.user_product_id,
      preco: it.price, preco_cheio: it.original_price, estoque: it.available_quantity, vendidos: it.sold_quantity,
      envio: it.shipping && { logistica: it.shipping.logistic_type, gratis: it.shipping.free_shipping, tags: it.shipping.tags },
      criado: it.date_created, mexido: it.last_updated, fotos: it.pictures?.length,
      desempenho: desempenho?._erro ? desempenho : { pontos: desempenho.score, nivel: desempenho.level_wording, pendencias: (desempenho.buckets ?? []).flatMap((b: any) => (b.variables ?? []).filter((v: any) => v.status === "PENDING").map((v: any) => v.title ?? v.key)) },
      promos: Array.isArray(promos) ? promos.map((p: any) => ({ tipo: p.type, st: p.status, preco: p.price, ini: p.start_date, fim: p.finish_date })) : promos,
      precos: precos?.prices?.map((p: any) => ({ tipo: p.type, valor: p.amount, cheio: p.regular_amount, em: p.last_updated })),
      visitas: (visitas.results ?? []).map((v: any) => [String(v.date).slice(5, 10), v.total]),
      ads,
      pedidos: pedidos?._erro ? pedidos : { total: pedidos.paging?.total, ultimos: (pedidos.results ?? []).slice(0, 50).map((o: any) => String(o.date_created).slice(5, 10)) },
      disputa: disputa && { st: disputa.status, preco_para_ganhar: disputa.price_to_win, motivos: disputa.reason, visitas: disputa.visit_share },
    });
  }
  return resp({ uid, itens: saida });
});
