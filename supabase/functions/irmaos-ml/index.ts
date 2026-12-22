// SOMENTE LEITURA: lista os anuncios irmaos (mesmo user_product) de alguns anuncios do ML. Nao altera nada.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const ML = "https://api.mercadolibre.com";
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const itens: string[] = (p.itens ?? []).map(String).filter((x: string) => /^MLB\d+$/.test(x)).slice(0, 12);
    const { data: cred } = await db.from("credenciais_lojas").select("token_acesso").eq("loja_id", p.loja_id).maybeSingle();
    if (!cred) return resp({ ok: false, erro: "sem credencial" });
    const get = async (path: string) => { const r = await fetch(ML + path, { headers: { Authorization: `Bearer ${cred.token_acesso}` } }); return await r.json().catch(() => ({})); };
    const resumo = (o: any) => ({ id: o.id, titulo: o.title, status: o.status, sub: o.sub_status, preco: o.price, estoque: o.available_quantity, variacoes: (o.variations ?? []).length, tipo: o.listing_type_id, logistica: o.shipping?.logistic_type, link: o.permalink, sku: (o.attributes ?? []).find((a: any) => a.id === "SELLER_SKU")?.value_name ?? o.seller_custom_field, criado: o.date_created });
    const saida: any[] = [];
    for (const id of itens) {
      const it: any = await get(`/items/${id}?include_attributes=all`);
      const up = it.user_product_id;
      const irmaos: any[] = [];
      if (up) {
        const s: any = await get(`/users/${it.seller_id}/items/search?user_product_id=${up}`);
        for (const r of (s.results ?? [])) { if (r === id) continue; irmaos.push(resumo(await get(`/items/${r}?include_attributes=all`))); }
      }
      saida.push({ anuncio: resumo(it), user_product_id: up ?? null, irmaos });
    }
    return resp({ ok: true, saida });
  } catch (e) { return resp({ ok: false, erro: (e instanceof Error ? e.message : String(e)).slice(0, 300) }); }
});
