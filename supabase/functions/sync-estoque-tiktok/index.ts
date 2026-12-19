// Envia o estoque calculado (est_sombra_alvo) para variacoes de UM produto ATIVO do TikTok Shop. Respeita chaves do modelo, faz backup e confere antes/depois.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const PADRAO = "6lo1ttda2b1bf";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const limpa = (t: string) => t.replace(/sign=[0-9a-f]{20,}/g, "sign=***").replace(/eyJ[A-Za-z0-9_.\-]{20,}/g, "***").slice(0, 400);
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const registrar = async (p: any, enviados: number, problemas: unknown, erro?: string) => {
  try { await db.from("est_sync_log").insert({ loja_id: p.loja_id, item_id: String(p.item_id), enviados, problemas: problemas ?? null, erro: erro ? limpa(erro) : null }); } catch (_) { /* nao derruba */ }
};
// body: { loja_id, item_id (product_id), skus?: string[], limite?: number, simular?: boolean }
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
    if (lj?.marketplace !== "tiktok_shop") return resp({ ok: false, erro: "loja nao e TikTok" });
    // modelo do produto e chaves: se nao conseguir ler, NAO envia (falha segura)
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
    const porSku = new Map<string, { sku: string; alvo: number }>((alvos ?? []).map((a: any) => [String(a.variacao_id), { sku: a.sku, alvo: Number(a.alvo) }]));
    const { data: cred, error: e5 } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", p.loja_id).maybeSingle();
    if (e5) return await falha("leitura da credencial falhou: " + e5.message);
    if (!cred || new Date(cred.expira_em).getTime() - Date.now() < 120_000) return await falha("token vencido");
    const x = cred.dados_extras as any; const k = x?.app_key ?? PADRAO;
    const sec = Deno.env.get(`TIKTOK_SECRET_${k}`) ?? (k === PADRAO ? (Deno.env.get("TIKTOK_APP_SECRET") ?? "") : "");
    const tts = async (metodo: string, caminho: string, corpo?: unknown) => {
      let ultimo: unknown;
      for (let t = 0; t < 3; t++) {
        try {
          const body = corpo ? JSON.stringify(corpo) : "";
          const q: Record<string, string> = { app_key: k, timestamp: String(Math.floor(Date.now() / 1000)), shop_cipher: x.shop_cipher };
          q.sign = await hmac(sec, sec + caminho + Object.keys(q).sort().map((i) => i + q[i]).join("") + body + sec);
          const r = await fetch(`https://open-api.tiktokglobalshop.com${caminho}?${new URLSearchParams(q)}`, { method: metodo, headers: { "x-tts-access-token": cred.token_acesso, "Content-Type": "application/json" }, ...(body ? { body } : {}) });
          const j: any = await r.json().catch(() => ({}));
          if (!r.ok || (j.code ?? 0) !== 0) throw new Error(`TikTok ${r.status} ${caminho}: ${j.code} ${String(j.message).slice(0, 300)}`);
          return j.data;
        } catch (e) {
          ultimo = e;
          if ((e instanceof Error ? e.message : String(e)).startsWith("TikTok ")) throw e;
          await new Promise((r) => setTimeout(r, 1500 * (t + 1)));
        }
      }
      throw ultimo;
    };
    const caminho = `/product/202309/products/${p.item_id}`;
    const total = (s: any) => (s.inventory ?? []).reduce((a: number, i: any) => a + Number(i.quantity ?? 0), 0);
    const dist = (s: any) => (s.inventory ?? []).map((i: any) => `${i.warehouse_id}:${i.quantity}`).sort().join(",");
    const antes = await tts("GET", caminho);
    if (antes.status !== "ACTIVATE") return resp({ ok: true, ignorado: `produto ${antes.status}` });
    const skus: string[] | null = Array.isArray(p.skus) ? p.skus.map(String) : null;
    const limite = Math.min(Number(p.limite ?? 30), 30);
    const plano: { id: string; sku: string; de: number; para: number; inv: any[] }[] = [];
    for (const s of antes.skus ?? []) {
      const a = porSku.get(String(s.id));
      if (!a) continue;
      if (skus && !skus.includes(s.seller_sku)) continue;
      if (a.sku !== s.seller_sku) return await falha(`SKU divergente em ${s.id}: ${a.sku} x ${s.seller_sku}`);
      if (!Number.isInteger(a.alvo) || a.alvo < 0 || a.alvo > 2000) return await falha(`alvo invalido em ${s.seller_sku}`);
      if (!(s.inventory ?? []).length) return await falha(`sem armazem em ${s.seller_sku}`);
      if (total(s) !== a.alvo) {
        const ref = [...s.inventory].sort((m: any, n: any) => Number(n.quantity) - Number(m.quantity))[0];
        plano.push({ id: String(s.id), sku: s.seller_sku, de: total(s), para: a.alvo, inv: s.inventory.map((i: any) => ({ warehouse_id: String(i.warehouse_id), quantity: i.warehouse_id === ref.warehouse_id ? a.alvo : 0 })) });
      }
    }
    const lote = plano.slice(0, limite);
    if (p.simular || !lote.length) return resp({ ok: true, simulado: !!p.simular, variacoes: (antes.skus ?? []).length, a_enviar: lote.map((l) => ({ sku: l.sku, de: l.de, para: l.para, armazens: l.inv.length })), restam: plano.length - lote.length });
    const { error } = await db.from("zz_estoque_tiktok_backup").insert(lote.flatMap((l) => (antes.skus.find((s: any) => String(s.id) === l.id).inventory as any[]).map((i: any) => ({ loja_id: p.loja_id, product_id: String(p.item_id), sku_id: l.id, seller_sku: l.sku, warehouse_id: String(i.warehouse_id), estoque_antes: Number(i.quantity ?? 0), estoque_depois: l.inv.find((n: any) => n.warehouse_id === String(i.warehouse_id))?.quantity ?? 0, obs: `sync estoque ${modelo}` }))));
    if (error) return await falha("backup falhou: " + error.message);
    await tts("POST", `${caminho}/inventory/update`, { skus: lote.map((l) => ({ id: l.id, inventory: l.inv })) });
    await new Promise((r) => setTimeout(r, 5000));
    const depois = await tts("GET", caminho);
    const md = new Map((depois.skus ?? []).map((s: any) => [String(s.id), s]));
    const problemas: string[] = []; let certos = 0;
    if ((depois.skus ?? []).length !== antes.skus.length) problemas.push(`skus ${antes.skus.length} -> ${depois.skus?.length}`);
    if (depois.status !== antes.status) problemas.push(`status ${antes.status} -> ${depois.status}`);
    for (const a of antes.skus) {
      const d: any = md.get(String(a.id)); if (!d) { problemas.push(`sumiu ${a.seller_sku}`); continue; }
      if (d.seller_sku !== a.seller_sku || JSON.stringify(d.price) !== JSON.stringify(a.price)) problemas.push(`mudou SKU/preco ${a.seller_sku}`);
      const l = lote.find((y) => y.id === String(a.id));
      if (l) { if (total(d) === l.para) certos++; else problemas.push(`${a.seller_sku}: esperado ${l.para}, ficou ${total(d)}`); }
      else if (dist(a) !== dist(d)) problemas.push(`estoque mudou em ${a.seller_sku}: ${dist(a)} -> ${dist(d)}`);
    }
    await db.from("est_publicado").upsert((depois.skus ?? []).map((s: any) => ({ loja_id: p.loja_id, item_id: String(p.item_id), variacao_id: String(s.id), sku: s.seller_sku, qtd: total(s), lido_em: new Date().toISOString() })));
    await registrar(p, lote.length, problemas.length ? problemas : null);
    return resp({ ok: !problemas.length, variacoes: antes.skus.length, status: depois.status, enviados: lote.length, certos, restam: plano.length - lote.length, problemas });
  } catch (e) { const erro = e instanceof Error ? e.message : String(e); await registrar(p, 0, null, erro); return resp({ ok: false, erro: limpa(erro) }); }
});
