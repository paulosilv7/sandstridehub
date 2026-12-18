// Zera o estoque de UM anuncio do ML SEM variacoes (Running). Envia somente available_quantity. Backup e conferencia antes/depois.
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
    const item = String(p.item ?? ""), sku = String(p.sku ?? "");
    if (!/^MLB\d+$/.test(item) || !/^RUNNING \| [A-Za-z]+ \| \d\d$/.test(sku)) return resp({ ok: false, erro: "parametros" }, 400);
    const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em").eq("loja_id", p.loja_id).maybeSingle();
    if (!cred || new Date(cred.expira_em).getTime() - Date.now() < 120_000) return resp({ ok: false, erro: "token vencido" });
    const api = async (metodo: string, path: string, corpo?: unknown) => {
      const r = await fetch(ML + path, { method: metodo, headers: { Authorization: `Bearer ${cred.token_acesso}`, ...(corpo ? { "Content-Type": "application/json" } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`ML ${r.status} ${path}: ${JSON.stringify(j).slice(0, 300)}`);
      return j;
    };
    const ler = () => api("GET", `/items/${item}?include_attributes=all`);
    const antes = await ler();
    const skuDe = (antes.attributes ?? []).find((a: any) => a.id === "SELLER_SKU")?.value_name;
    if ((antes.variations ?? []).length) return resp({ ok: false, erro: "anuncio tem variacoes, nao mexi" });
    if (skuDe !== sku) return resp({ ok: false, erro: `SKU diferente: ${skuDe}` });
    const irmaos = async () => {
      if (!antes.user_product_id) return [];
      const s = await api("GET", `/users/${antes.seller_id}/items/search?user_product_id=${antes.user_product_id}`);
      const out: any[] = [];
      for (const id of (s.results ?? []).slice(0, 20)) { const i = await api("GET", `/items/${id}?attributes=id,status,available_quantity`); out.push({ id: i.id, status: i.status, q: i.available_quantity }); }
      return out;
    };
    const irmaosAntes = await irmaos();
    const info = { item, user_product_id: antes.user_product_id ?? null, variacoes: 0, logistica: antes.shipping?.logistic_type, link: antes.permalink, antes: { q: antes.available_quantity, status: antes.status }, irmaos_antes: irmaosAntes };
    if (p.simular === true) return resp({ ok: true, simulacao: true, ...info });
    const { error } = await db.from("zz_estoque_ml_backup").insert({ loja_id: p.loja_id, item_id: item, sku, estoque_antes: antes.available_quantity, estoque_depois: 0, status_antes: antes.status, obs: "zerar Running sem estoque" });
    if (error) return resp({ ok: false, erro: "backup falhou: " + error.message });
    await api("PUT", `/items/${item}`, { available_quantity: 0 });
    await new Promise((r) => setTimeout(r, 15000));
    const depois = await ler();
    const atr = (l: any[]) => (l ?? []).map((a) => `${a.id}=${a.value_name}`).sort().join(";");
    const problemas: string[] = [];
    for (const [n, a, d] of [["titulo", antes.title, depois.title], ["preco", antes.price, depois.price], ["atributos", atr(antes.attributes), atr(depois.attributes)], ["fotos", (antes.pictures ?? []).map((x: any) => x.id).join(), (depois.pictures ?? []).map((x: any) => x.id).join()]] as any[]) if (a !== d) problemas.push("mudou " + n);
    if (depois.available_quantity !== 0) problemas.push(`quantidade ficou ${depois.available_quantity}`);
    return resp({ ok: !problemas.length, ...info, depois: { q: depois.available_quantity, status: depois.status, sub_status: depois.sub_status }, irmaos_depois: await irmaos(), problemas });
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }); }
});
