// Shopee: SKUs (anúncio e modelos). lista | varre (leitura) | limpar (grava só model_sku: tira " BR" do fim e Verde/Água -> Verde).
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";

const PARTNER_ID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function segredo(): Promise<string> {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function publica(path: string, corpo: any) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(KEY, `${PARTNER_ID}${path}${ts}`);
  const r = await fetch(`${HOST}${path}?` + new URLSearchParams({ partner_id: PARTNER_ID, timestamp: String(ts), sign }), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...corpo, partner_id: Number(PARTNER_ID) }) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`Shopee ${r.status} em ${path}: ${j.error ?? ""} ${String(j.message ?? "").slice(0, 200)}`);
  return j;
}
async function chamar(metodo: "GET" | "POST", path: string, token: string, shopId: string, params: Record<string, string> = {}, corpo?: any) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(KEY, `${PARTNER_ID}${path}${ts}${token}${shopId}`);
  const q = new URLSearchParams({ ...params, partner_id: PARTNER_ID, timestamp: String(ts), access_token: token, shop_id: shopId, sign });
  const r = await fetch(`${HOST}${path}?${q}`, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
  const j: any = await r.json().catch(() => ({}));
  return { http: r.status, erro: j.error ?? "", msg: String(j.message ?? "").slice(0, 300), r: j.response ?? j };
}
async function credenciais(lojaId: string): Promise<{ token: string; shopId: string } | null> {
  const ler = () => db.from("credenciais_lojas").select("token_acesso, token_renovacao, expira_em, dados_extras").eq("loja_id", lojaId).maybeSingle();
  const { data: cred } = await ler();
  if (!cred) return null;
  const shopId = String((cred.dados_extras as any)?.shop_id ?? "");
  if (!shopId) return null;
  const valido = (c: any) => c?.expira_em && new Date(c.expira_em).getTime() - Date.now() > 300_000;
  if (valido(cred)) return { token: cred.token_acesso, shopId };
  if (!cred.token_renovacao) return null;
  try {
    const t = await publica("/api/v2/auth/access_token/get", { refresh_token: cred.token_renovacao, shop_id: Number(shopId) });
    await db.from("credenciais_lojas").update({ token_acesso: t.access_token, token_renovacao: t.refresh_token ?? cred.token_renovacao, expira_em: new Date(Date.now() + Number(t.expire_in ?? 14400) * 1000).toISOString(), atualizado_em: new Date().toISOString() }).eq("loja_id", lojaId);
    return { token: t.access_token, shopId };
  } catch (_) {
    const { data: outra } = await ler();
    return valido(outra) ? { token: outra!.token_acesso, shopId } : null;
  }
}
const RE_VA = /verde\s*\/\s*[aá]gua/i;
const RE_BR = /\s+BR\s*$/i;
const precisa = (s: string) => RE_VA.test(s) || RE_BR.test(s);
const novoSku = (s: string) => s.replace(/verde\s*\/\s*[aá]gua/gi, "Verde").replace(/\s+BR\s*$/i, "");

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const cred = await credenciais(String(p.loja_id));
    if (!cred) return resp({ ok: false, erro: "sem credencial/token da loja" }, 400);

    if (p.acao === "lista") {
      const ids: number[] = []; let offset = 0; let voltas = 0;
      while (voltas++ < 40) {
        const c = await chamar("GET", "/api/v2/product/get_item_list", cred.token, cred.shopId, { offset: String(offset), page_size: "100", item_status: p.status ?? "NORMAL" });
        if (c.http !== 200 || c.erro) return resp({ ok: false, erro: `${c.http} ${c.erro} ${c.msg}` });
        for (const i of c.r.item ?? []) ids.push(i.item_id);
        if (!c.r.has_next_page) break;
        offset = c.r.next_offset ?? offset + 100;
      }
      return resp({ ok: true, total: ids.length, ids });
    }

    if (p.acao === "varre") {
      const ids: number[] = (p.itens ?? []).slice(0, 20);
      const t0 = Date.now();
      const b = await chamar("GET", "/api/v2/product/get_item_base_info", cred.token, cred.shopId, { item_id_list: ids.join(","), need_complaint_policy: "false", need_tax_info: "false" });
      if (b.http !== 200 || b.erro) return resp({ ok: false, erro: `base_info ${b.http} ${b.erro} ${b.msg}` });
      const base: any[] = b.r.item_list ?? [];
      let skus = 0, semSku = 0, comModelos = 0; const alvos: any[] = []; const erros: any[] = [];
      for (const it of base) {
        if (Date.now() - t0 > 100_000) { erros.push({ item: it.item_id, erro: "tempo" }); continue; }
        const nome = String(it.item_name ?? "").slice(0, 50);
        if (it.item_sku) { skus++; if (precisa(it.item_sku)) alvos.push({ item: it.item_id, nome, onde: "anuncio", sku: it.item_sku }); }
        if (it.has_model) {
          comModelos++;
          const m = await chamar("GET", "/api/v2/product/get_model_list", cred.token, cred.shopId, { item_id: String(it.item_id) });
          if (m.http !== 200 || m.erro) { erros.push({ item: it.item_id, erro: `model_list ${m.http} ${m.erro} ${m.msg}` }); continue; }
          for (const mo of m.r.model ?? []) {
            if (mo.model_sku) { skus++; if (precisa(mo.model_sku)) alvos.push({ item: it.item_id, nome, onde: "modelo", model_id: mo.model_id, modelo: mo.model_name, sku: mo.model_sku }); } else semSku++;
          }
        } else if (!it.item_sku) { semSku++; }
      }
      return resp({ ok: true, itens_lidos: base.length, pedidos: ids.length, com_modelos: comModelos, skus, sem_sku: semSku, a_mudar: alvos.length, alvos, erros });
    }

    // Grava SOMENTE model_sku dos modelos que precisam. limite = máximo de modelos nesta chamada. Confere antes/depois.
    if (p.acao === "limpar") {
      const item = String(p.item); const limite = Number(p.limite ?? 1000);
      const ler = async () => {
        const m = await chamar("GET", "/api/v2/product/get_model_list", cred.token, cred.shopId, { item_id: item });
        if (m.http !== 200 || m.erro) throw new Error(`model_list ${m.http} ${m.erro} ${m.msg}`);
        return (m.r.model ?? []) as any[];
      };
      const antes = await ler();
      const alvos = antes.filter((x) => x.model_sku && precisa(x.model_sku)).slice(0, limite);
      if (!alvos.length) return resp({ ok: true, alterados: 0, msg: "nada a mudar" });
      const corpo = { item_id: Number(item), model: alvos.map((x) => ({ model_id: x.model_id, model_sku: novoSku(x.model_sku) })) };
      const w = await chamar("POST", "/api/v2/product/update_model", cred.token, cred.shopId, {}, corpo);
      const depois = await ler();
      const mapaA = new Map(antes.map((x) => [x.model_id, x])); const mapaD = new Map(depois.map((x) => [x.model_id, x]));
      const conf = alvos.map((x) => { const d = mapaD.get(x.model_id); return { model_id: x.model_id, antes: x.model_sku, depois: d?.model_sku, ok: d?.model_sku === novoSku(x.model_sku) }; });
      // nada mais pode ter mudado (nome, preço, estoque) nem sumido
      let outrosMudaram = 0;
      for (const [id, a] of mapaA) { const d: any = mapaD.get(id); if (!d) { outrosMudaram++; continue; } const alvo = alvos.some((x) => x.model_id === id); const ia = JSON.stringify([a.model_name, a.tier_index, a.price_info, a.stock_info_v2?.summary_info?.total_available_stock ?? a.stock_info_v2]); const id2 = JSON.stringify([d.model_name, d.tier_index, d.price_info, d.stock_info_v2?.summary_info?.total_available_stock ?? d.stock_info_v2]); if (ia !== id2) outrosMudaram++; if (!alvo && a.model_sku !== d.model_sku) outrosMudaram++; }
      return resp({ ok: true, http: w.http, erro: w.erro, msg: w.msg, resposta: w.r, modelos_antes: antes.length, modelos_depois: depois.length, alterados: conf.filter((c) => c.ok).length, pedidos: alvos.length, outros_mudaram: outrosMudaram, conf });
    }
    return resp({ ok: false, erro: "acao desconhecida" }, 400);
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
