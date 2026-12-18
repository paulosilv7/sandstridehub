// Zera o estoque SOMENTE dos SKUs exatos informados (Running) num anuncio da Shopee. Backup e conferencia antes/depois.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const PID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function hex(buf: ArrayBuffer) { return Array.from(new Uint8Array(buf)).map((x) => x.toString(16).padStart(2, "0")).join(""); }
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  return (await hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? ""))))).slice(0, 48);
}
async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)));
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const skus: string[] = (p.skus ?? []).map(String);
    if (!p.item_id || !skus.length || skus.length > 30 || skus.some((s) => !/^([23] PR )?RUNNING \| [A-Za-z +]+ \| \d\d$/.test(s))) return resp({ ok: false, erro: "parametros" }, 400);
    const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", p.loja_id).maybeSingle();
    const shopId = String((cred?.dados_extras as any)?.shop_id ?? "");
    if (!cred || !shopId || new Date(cred.expira_em).getTime() - Date.now() < 120_000) return resp({ ok: false, erro: "token vencido" });
    const sh = async (metodo: string, path: string, params: Record<string, string>, corpo?: unknown) => {
      const ts = Math.floor(Date.now() / 1000);
      const sign = await hmac(KEY, `${PID}${path}${ts}${cred.token_acesso}${shopId}`);
      const q = new URLSearchParams({ ...params, partner_id: PID, timestamp: String(ts), access_token: cred.token_acesso, shop_id: shopId, sign });
      const r = await fetch(`${HOST}${path}?${q}`, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error(`Shopee ${r.status} ${path}: ${j.error} ${String(j.message).slice(0, 200)}`);
      return j.response ?? {};
    };
    const ler = async () => ((await sh("GET", "/api/v2/product/get_model_list", { item_id: String(p.item_id) })).model ?? []) as any[];
    const est = (m: any) => (m.stock_info_v2?.seller_stock ?? []).reduce((a: number, x: any) => a + Number(x.stock ?? 0), 0);
    const antes = await ler();
    const alvos = antes.filter((m) => skus.includes(m.model_sku));
    if (alvos.length !== skus.length) return resp({ ok: false, erro: `achei ${alvos.length} de ${skus.length} SKUs` });
    const { error } = await db.from("zz_estoque_shopee_backup").insert(alvos.map((m) => ({ loja_id: p.loja_id, item_id: Number(p.item_id), model_id: m.model_id, model_sku: m.model_sku, estoque_antes: est(m), estoque_depois: 0, obs: "zerar Running sem estoque" })));
    if (error) return resp({ ok: false, erro: "backup falhou: " + error.message });
    const w = await sh("POST", "/api/v2/product/update_stock", {}, { item_id: Number(p.item_id), stock_list: alvos.map((m) => ({ model_id: m.model_id, seller_stock: [{ stock: 0 }] })) });
    await new Promise((r) => setTimeout(r, 20000));
    const depois = await ler();
    const problemas: string[] = []; let zerados = 0;
    if ((w.failure_list ?? []).length) problemas.push("falhas: " + JSON.stringify(w.failure_list).slice(0, 300));
    if (depois.length !== antes.length) problemas.push(`variacoes ${antes.length} -> ${depois.length}`);
    for (const a of antes) {
      const d = depois.find((x) => x.model_id === a.model_id);
      if (!d) { problemas.push(`sumiu ${a.model_sku}`); continue; }
      if (d.model_sku !== a.model_sku || JSON.stringify(d.price_info) !== JSON.stringify(a.price_info)) problemas.push(`mudou SKU/preco ${a.model_sku}`);
      if (skus.includes(a.model_sku)) { if (est(d) === 0) zerados++; else problemas.push(`ainda com ${est(d)}: ${a.model_sku}`); }
      else if (est(d) !== est(a)) problemas.push(`estoque mudou em ${a.model_sku}: ${est(a)} -> ${est(d)}`);
    }
    return resp({ ok: !problemas.length, variacoes: antes.length, zerados, problemas });
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }); }
});
