// Shopee: estoque por variação (model). itens (só leitura, todos os status) | ler (só leitura) | skus (só leitura, filtro regex) | zerar (update_stock só dos model_ids pedidos, que precisam casar com as regras). Chamada pelo banco (x-fin-token).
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
  if (!r.ok || j.error) throw new Error(`Shopee ${r.status}: ${j.error ?? ""} ${String(j.message ?? "").slice(0, 200)}`);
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
  const shopId = String((cred.dados_extras as any)?.shop_id ?? ""); if (!shopId) return null;
  const valido = (c: any) => c?.expira_em && new Date(c.expira_em).getTime() - Date.now() > 300_000;
  if (valido(cred)) return { token: cred.token_acesso, shopId };
  if (!cred.token_renovacao) return null;
  try {
    const t = await publica("/api/v2/auth/access_token/get", { refresh_token: cred.token_renovacao, shop_id: Number(shopId) });
    await db.from("credenciais_lojas").update({ token_acesso: t.access_token, token_renovacao: t.refresh_token ?? cred.token_renovacao, expira_em: new Date(Date.now() + Number(t.expire_in ?? 14400) * 1000).toISOString(), atualizado_em: new Date().toISOString() }).eq("loja_id", lojaId);
    return { token: t.access_token, shopId };
  } catch (_) { const { data: o } = await ler(); return valido(o) ? { token: o!.token_acesso, shopId } : null; }
}

async function listaItens(c: { token: string; shopId: string }, status: string) {
  const ids: number[] = [];
  for (let off = 0, v = 0; v < 20; v++) {
    const r = await chamar("GET", "/api/v2/product/get_item_list", c.token, c.shopId, { offset: String(off), page_size: "100", item_status: status });
    if (r.http !== 200 || r.erro) throw new Error(`get_item_list ${status} ${r.erro} ${r.msg}`);
    for (const i of r.r.item ?? []) ids.push(i.item_id);
    if (!r.r.has_next_page) break; off = r.r.next_offset ?? off + 100;
  }
  const itens: any[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const r = await chamar("GET", "/api/v2/product/get_item_base_info", c.token, c.shopId, { item_id_list: ids.slice(i, i + 50).join(",") });
    if (r.http !== 200 || r.erro) throw new Error(`base_info ${r.erro} ${r.msg}`);
    for (const x of r.r.item_list ?? []) itens.push({ item_id: x.item_id, nome: x.item_name, sku: x.item_sku ?? "", tem_modelo: x.has_model, status: x.item_status });
  }
  return itens;
}
async function lerTudo(c: { token: string; shopId: string }) {
  const itens = await listaItens(c, "NORMAL");
  const linhas: any[] = [];
  for (const it of itens) {
    if (!it.tem_modelo) { linhas.push({ item_id: it.item_id, nome: it.nome, item_sku: it.sku, model_id: 0, model_sku: it.sku, estoque: null }); continue; }
    const r = await chamar("GET", "/api/v2/product/get_model_list", c.token, c.shopId, { item_id: String(it.item_id) });
    if (r.http !== 200 || r.erro) throw new Error(`model_list ${it.item_id} ${r.erro} ${r.msg}`);
    for (const m of r.r.model ?? []) {
      const si = m.stock_info_v2 ?? {};
      const ss = (si.seller_stock ?? []).reduce((a: number, x: any) => a + Number(x.stock ?? 0), 0);
      linhas.push({ item_id: it.item_id, nome: it.nome, item_sku: it.sku, model_id: m.model_id, model_sku: m.model_sku ?? "", estoque: ss, disponivel: si.summary_info?.total_available_stock, reservado: si.summary_info?.total_reserved_stock });
    }
  }
  return { linhas, n_itens: itens.length };
}

const ALIAS: Record<string, string> = { "pto/bco": "preto/branco" };
function casa(sku: string, regras: { cor: string; tam: string[] }[]) {
  if (!/WMAX_WBX/i.test(sku)) return null;
  const partes = sku.split("|").map((s) => s.trim());
  if (partes.length < 3) return null;
  const tam = partes[partes.length - 1];
  const cores = partes[partes.length - 2].split(/\s+e\s+|\s*\+\s*/i).map((s) => { const k = s.trim().toLowerCase(); return ALIAS[k] ?? k; });
  for (const r of regras) if (r.tam.includes(tam) && cores.includes(r.cor.toLowerCase())) return r.cor + " " + tam;
  return null;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const c = await credenciais(String(p.loja_id)); if (!c) return resp({ ok: false, erro: "sem credencial" }, 400);
    const regras = p.regras ?? [];
    if (p.acao === "itens") {
      const out: any[] = [];
      for (const st of ["NORMAL", "UNLIST"]) { for (const it of await listaItens(c, st)) out.push({ id: it.item_id, st, sku: it.sku, nome: String(it.nome).slice(0, 90), mod: it.tem_modelo }); }
      return resp({ ok: true, total: out.length, itens: out });
    }
    if (p.acao === "skus") {
      const { linhas, n_itens } = await lerTudo(c);
      const re = new RegExp(p.re ?? "^3\\s*PR", "i");
      const sel = linhas.filter((l) => re.test(l.model_sku) || re.test(l.item_sku));
      const itens: Record<string, any> = {}; for (const l of linhas) if (re.test(l.model_sku) || re.test(l.item_sku)) itens[l.item_id] = { nome: String(l.nome).slice(0, 70), item_sku: l.item_sku };
      return resp({ ok: true, n_itens, n_sel: sel.length, itens, sel: sel.map((l) => ({ i: l.item_id, m: l.model_id, sku: l.model_sku, e: l.estoque })) });
    }
    if (p.acao === "ler") {
      const { linhas, n_itens } = await lerTudo(c);
      const wmax = linhas.filter((l) => /WMAX_WBX/i.test(l.model_sku) || /WMAX_WBX/i.test(l.item_sku));
      const alvo = wmax.map((l) => ({ ...l, regra: casa(l.model_sku, regras) })).filter((l) => l.regra);
      return resp({ ok: true, n_itens, n_wmax_linhas: wmax.length, n_alvos: alvo.length, alvos: alvo.map((l) => ({ item_id: l.item_id, model_id: l.model_id, sku: l.model_sku, estoque: l.estoque, regra: l.regra })) });
    }
    if (p.acao === "zerar") {
      const item_id = Number(p.item_id); const model_ids: number[] = (p.model_ids ?? []).map(Number);
      if (!item_id || !model_ids.length || model_ids.length > (p.max ?? 1)) return resp({ ok: false, erro: "item_id/model_ids inválidos ou acima do máximo" }, 400);
      const rm = await chamar("GET", "/api/v2/product/get_model_list", c.token, c.shopId, { item_id: String(item_id) });
      if (rm.http !== 200 || rm.erro) return resp({ ok: false, erro: `model_list ${rm.erro} ${rm.msg}` }, 500);
      const antes: any[] = rm.r.model ?? [];
      const est = (m: any) => (m.stock_info_v2?.seller_stock ?? []).reduce((a: number, x: any) => a + Number(x.stock ?? 0), 0);
      for (const mid of model_ids) { const m = antes.find((x) => x.model_id === mid); if (!m) return resp({ ok: false, erro: `model ${mid} não está no item` }, 400); if (!casa(m.model_sku ?? "", regras)) return resp({ ok: false, erro: `model ${mid} (${m.model_sku}) não casa com as regras` }, 400); }
      for (const mid of model_ids) { const m = antes.find((x) => x.model_id === mid); await db.from("zz_estoque_shopee_backup").insert({ loja_id: p.loja_id, item_id, model_id: mid, model_sku: m.model_sku, estoque_antes: est(m), obs: "antes de zerar" }); }
      const w = await chamar("POST", "/api/v2/product/update_stock", c.token, c.shopId, {}, { item_id, stock_list: model_ids.map((mid) => ({ model_id: mid, seller_stock: [{ stock: 0 }] })) });
      const ra = await chamar("GET", "/api/v2/product/get_model_list", c.token, c.shopId, { item_id: String(item_id) });
      const depois: any[] = ra.r.model ?? [];
      const diffs: any[] = []; for (const m of antes) { const d = depois.find((x) => x.model_id === m.model_id); if (!d) { diffs.push({ model_id: m.model_id, sku: m.model_sku, depois: "SUMIU" }); continue; } if (est(m) !== est(d) || m.model_sku !== d.model_sku || JSON.stringify(m.price_info) !== JSON.stringify(d.price_info)) diffs.push({ model_id: m.model_id, sku: m.model_sku, estoque_antes: est(m), estoque_depois: est(d) }); }
      return resp({ ok: true, http: w.http, erro: w.erro, msg: w.msg, resposta: JSON.stringify(w.r).slice(0, 400), n_modelos_antes: antes.length, n_modelos_depois: depois.length, mudancas: diffs });
    }
    return resp({ ok: false, erro: "acao desconhecida" }, 400);
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
