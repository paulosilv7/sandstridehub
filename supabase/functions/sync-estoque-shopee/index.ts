// Envia o estoque calculado (est_sombra_alvo) para variacoes de UM anuncio da Shopee. Respeita as chaves do modelo do anuncio, faz backup e confere antes/depois. Registra em est_sync_log quando envia ou falha.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const PID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const limpa = (t: string) => t.replace(/access_token=[^&\s)]+/g, "access_token=***").replace(/sign=[0-9a-f]{20,}/g, "sign=***").replace(/eyJ[A-Za-z0-9_.\-]{20,}/g, "***").slice(0, 400);
async function hex(buf: ArrayBuffer) { return Array.from(new Uint8Array(buf)).map((x) => x.toString(16).padStart(2, "0")).join(""); }
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  return (await hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? ""))))).slice(0, 48);
}
async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)));
}
const registrar = async (p: any, enviados: number, problemas: unknown, erro?: string) => {
  try { await db.from("est_sync_log").insert({ loja_id: p.loja_id, item_id: String(p.item_id), enviados, problemas: problemas ?? null, erro: erro ? limpa(erro) : null }); } catch (_) { /* nao derruba o envio */ }
};
// body: { loja_id, item_id, skus?: string[], limite?: number, simular?: boolean }
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  let p: any = {};
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    p = await req.json().catch(() => ({}));
    if (!p.loja_id || !p.item_id) return resp({ ok: false, erro: "parametros" }, 400);
    const falha = async (erro: string) => { await registrar(p, 0, null, erro); return resp({ ok: false, erro: limpa(erro) }); };
    const { data: lj, error: e1 } = await db.from("lojas").select("marketplace").eq("id", p.loja_id).maybeSingle();
    if (e1) return await falha("leitura da loja falhou: " + e1.message);
    if (lj?.marketplace !== "shopee") return resp({ ok: false, erro: "loja nao e Shopee" });
    // modelo do anuncio e chaves: se nao conseguir ler, NAO envia (falha segura)
    const { data: vm, error: e0 } = await db.from("est_vinculo").select("codigo").eq("loja_id", p.loja_id).eq("item_id", String(p.item_id)).limit(1).maybeSingle();
    if (e0) return await falha("leitura do vinculo falhou: " + e0.message);
    if (!vm?.codigo) return resp({ ok: true, ignorado: "sem vinculo" });
    const modelo = String(vm.codigo).split("-")[0];
    const { data: cm, error: e2 } = await db.from("est_sync_modelo").select("ligado").eq("modelo", modelo).maybeSingle();
    const { data: cl, error: e3 } = await db.from("est_sync_loja").select("ligado").eq("modelo", modelo).eq("loja_id", p.loja_id).maybeSingle();
    if (e2 || e3) return await falha("leitura das chaves falhou: " + (e2 ?? e3)!.message);
    if (!cm || cm.ligado === false || cl?.ligado === false) return resp({ ok: false, erro: "chave desligada" });
    const { data: alvos, error: e4 } = await db.from("est_sombra_alvo").select("variacao_id, sku, alvo").eq("loja_id", p.loja_id).eq("item_id", String(p.item_id));
    if (e4) return await falha("leitura do calculo falhou: " + e4.message);
    const porModelo = new Map<string, { sku: string; alvo: number }>((alvos ?? []).map((a: any) => [String(a.variacao_id), { sku: a.sku, alvo: Number(a.alvo) }]));
    const { data: cred, error: e5 } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", p.loja_id).maybeSingle();
    if (e5) return await falha("leitura da credencial falhou: " + e5.message);
    const shopId = String((cred?.dados_extras as any)?.shop_id ?? "");
    if (!cred || !shopId || new Date(cred.expira_em).getTime() - Date.now() < 120_000) return await falha("token vencido");
    const sh = async (metodo: string, path: string, params: Record<string, string>, corpo?: unknown) => {
      let ultimo: unknown;
      for (let tentativa = 0; tentativa < 3; tentativa++) {
        try {
          const ts = Math.floor(Date.now() / 1000);
          const sign = await hmac(KEY, `${PID}${path}${ts}${cred.token_acesso}${shopId}`);
          const q = new URLSearchParams({ ...params, partner_id: PID, timestamp: String(ts), access_token: cred.token_acesso, shop_id: shopId, sign });
          const r = await fetch(`${HOST}${path}?${q}`, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
          const j: any = await r.json().catch(() => ({}));
          if (!r.ok || j.error) throw new Error(`Shopee ${r.status} ${path}: ${j.error} ${String(j.message).slice(0, 200)}`);
          return j.response ?? {};
        } catch (e) {
          ultimo = e;
          const msg = e instanceof Error ? e.message : String(e);
          if (msg.startsWith("Shopee ")) throw e;
          await new Promise((r) => setTimeout(r, 1500 * (tentativa + 1)));
        }
      }
      throw ultimo;
    };
    const ler = async () => ((await sh("GET", "/api/v2/product/get_model_list", { item_id: String(p.item_id) })).model ?? []) as any[];
    const est = (m: any) => (m.stock_info_v2?.seller_stock ?? []).reduce((a: number, x: any) => a + Number(x.stock ?? 0), 0);
    const antes = await ler();
    const skus: string[] | null = Array.isArray(p.skus) ? p.skus.map(String) : null;
    const limite = Math.min(Number(p.limite ?? 30), 30);
    const plano: { model_id: number; sku: string; de: number; para: number }[] = [];
    for (const m of antes) {
      const a = porModelo.get(String(m.model_id));
      if (!a) continue;
      if (skus && !skus.includes(m.model_sku)) continue;
      if (a.sku !== m.model_sku) return await falha(`SKU divergente em ${m.model_id}: ${a.sku} x ${m.model_sku}`);
      if (!Number.isInteger(a.alvo) || a.alvo < 0 || a.alvo > 2000) return await falha(`alvo invalido em ${m.model_sku}`);
      if (est(m) !== a.alvo) plano.push({ model_id: m.model_id, sku: m.model_sku, de: est(m), para: a.alvo });
    }
    if (skus && plano.length === 0 && skus.some((s) => !antes.find((m) => m.model_sku === s))) return resp({ ok: false, erro: "SKU nao encontrado no anuncio" });
    const lote = plano.slice(0, limite);
    if (p.simular || !lote.length) return resp({ ok: true, simulado: !!p.simular, variacoes: antes.length, a_enviar: lote, restam: plano.length - lote.length });
    const { error } = await db.from("zz_estoque_shopee_backup").insert(lote.map((x) => ({ loja_id: p.loja_id, item_id: Number(p.item_id), model_id: x.model_id, model_sku: x.sku, estoque_antes: x.de, estoque_depois: x.para, obs: `sync estoque ${modelo}` })));
    if (error) return await falha("backup falhou: " + error.message);
    const w = await sh("POST", "/api/v2/product/update_stock", {}, { item_id: Number(p.item_id), stock_list: lote.map((x) => ({ model_id: x.model_id, seller_stock: [{ stock: x.para }] })) });
    await new Promise((r) => setTimeout(r, 20000));
    const depois = await ler();
    const problemas: string[] = []; let certos = 0;
    if ((w.failure_list ?? []).length) problemas.push("falhas: " + JSON.stringify(w.failure_list).slice(0, 300));
    if (depois.length !== antes.length) problemas.push(`variacoes ${antes.length} -> ${depois.length}`);
    for (const a of antes) {
      const d = depois.find((x) => x.model_id === a.model_id);
      if (!d) { problemas.push(`sumiu ${a.model_sku}`); continue; }
      if (d.model_sku !== a.model_sku || JSON.stringify(d.price_info) !== JSON.stringify(a.price_info)) problemas.push(`mudou SKU/preco ${a.model_sku}`);
      const x = lote.find((l) => l.model_id === a.model_id);
      if (x) { if (est(d) === x.para) certos++; else problemas.push(`${a.model_sku}: esperado ${x.para}, ficou ${est(d)}`); }
      else if (est(d) !== est(a)) problemas.push(`estoque mudou em ${a.model_sku}: ${est(a)} -> ${est(d)}`);
    }
    await db.from("est_publicado").upsert(depois.map((m: any) => ({ loja_id: p.loja_id, item_id: String(p.item_id), variacao_id: String(m.model_id), sku: m.model_sku, qtd: est(m), lido_em: new Date().toISOString() })));
    await registrar(p, lote.length, problemas.length ? problemas : null);
    return resp({ ok: !problemas.length, variacoes: antes.length, enviados: lote.length, certos, restam: plano.length - lote.length, problemas });
  } catch (e) { const erro = e instanceof Error ? e.message : String(e); await registrar(p, 0, null, erro); return resp({ ok: false, erro: limpa(erro) }); }
});
