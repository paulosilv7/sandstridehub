// Muda SÓ o SKU de UMA variação específica (MLB6239338964, Preto/Preto 43). Confere antes/depois.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const ITEM = "MLB6239338964", VID = "208969349893", DE = "WMAX_WBX | Preto/Preto | 43", PARA = "WMAX_WBX | Preto | 43";
const LOJA = "cc30b6a0-24e5-4211-81de-721bc59e66cd";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function segredo(): Promise<string> {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
const ML_API = "https://api.mercadolibre.com";
async function token(): Promise<string | null> {
  const { data: c } = await db.from("credenciais_lojas").select("token_acesso, expira_em").eq("loja_id", LOJA).maybeSingle();
  return c && new Date(c.expira_em).getTime() - Date.now() > 60_000 ? c.token_acesso : null;
}
const attr = (o: any, id: string): string | null => (o?.attributes ?? []).find((a: any) => a.id === id)?.value_name ?? null;
const corDe = (v: any) => (v.attribute_combinations ?? []).find((c: any) => c.id === "COLOR")?.value_name ?? null;
Deno.serve(async (req) => {
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const t = await token(); if (!t) return resp({ ok: false, erro: "token vencido: rode anuncio-cor antes para renovar" }, 400);
    const H = { Authorization: `Bearer ${t}`, "Content-Type": "application/json" };
    const g = async () => (await (await fetch(`${ML_API}/items/${ITEM}/variations/${VID}`, { headers: H })).json()) as any;
    const antes = await g();
    if (attr(antes, "SELLER_SKU") !== DE || corDe(antes) !== "Preto/Preto") return resp({ ok: false, erro: "estado inesperado", sku: attr(antes, "SELLER_SKU"), cor: corDe(antes) });
    const outros = (antes.attributes ?? []).filter((a: any) => a.id !== "SELLER_SKU").map((a: any) => a.value_id ? { id: a.id, value_id: a.value_id, value_name: a.value_name } : { id: a.id, value_name: a.value_name });
    const r = await fetch(`${ML_API}/items/${ITEM}/variations/${VID}`, { method: "PUT", headers: H, body: JSON.stringify({ attributes: [...outros, { id: "SELLER_SKU", value_name: PARA }] }) });
    const rj: any = await r.json().catch(() => ({}));
    const depois = await g();
    return resp({ ok: r.ok, http: r.status, erro: r.ok ? undefined : JSON.stringify(rj).slice(0, 300), cor_depois: corDe(depois), sku_depois: attr(depois, "SELLER_SKU"), fotos_iguais: JSON.stringify(antes.picture_ids) === JSON.stringify(depois.picture_ids), qtd: [antes.available_quantity, depois.available_quantity], preco_igual: antes.price === depois.price, gravou: attr(depois, "SELLER_SKU") === PARA });
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
