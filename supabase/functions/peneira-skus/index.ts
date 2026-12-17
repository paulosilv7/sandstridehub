// SOMENTE LEITURA. Levanta as variacoes (SKU, cor, tamanho, estoque) dos anuncios de um modelo, por loja. Nao grava nada nos marketplaces.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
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
const lerCred = (id: string) => db.from("credenciais_lojas").select("token_acesso, token_renovacao, expira_em, dados_extras").eq("loja_id", id).maybeSingle();
const valido = (c: any, folga = 300_000) => !!c?.expira_em && new Date(c.expira_em).getTime() - Date.now() > folga;
const gravarToken = (id: string, acesso: string, renova: string, expira: number) => db.from("credenciais_lojas").update({ token_acesso: acesso, token_renovacao: renova, expira_em: new Date(expira).toISOString(), atualizado_em: new Date().toISOString() }).eq("loja_id", id);
async function emLotes<T>(lista: T[], n: number, f: (x: T) => Promise<void>, fim: number) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < lista.length && Date.now() < fim) await f(lista[i++]); }));
  return i;
}

// ---- Mercado Livre ----
const ML = "https://api.mercadolibre.com";
async function tokenML(id: string) {
  const { data: c } = await lerCred(id);
  if (valido(c, 60_000)) return c!.token_acesso;
  if (!c?.token_renovacao) return null;
  const r = await fetch(`${ML}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", client_id: Deno.env.get("ML_CLIENT_ID") ?? "7039466443806040", client_secret: Deno.env.get("ML_CLIENT_SECRET") ?? "", refresh_token: c.token_renovacao }) });
  const t: any = await r.json().catch(() => ({}));
  if (r.ok) { await gravarToken(id, t.access_token, t.refresh_token ?? c.token_renovacao, Date.now() + (t.expires_in ?? 21600) * 1000); return t.access_token; }
  const { data: o } = await lerCred(id);
  return valido(o, 60_000) ? o!.token_acesso : null;
}
async function mlGet(path: string, token: string) {
  for (let t = 0; ; t++) {
    const r = await fetch(ML + path, { headers: { Authorization: `Bearer ${token}` } });
    if (r.status === 429 && t < 4) { await new Promise((s) => setTimeout(s, 1500 * (t + 1))); continue; }
    return { ok: r.ok, http: r.status, j: await r.json().catch(() => ({})) as any };
  }
}
const attr = (o: any, id: string): string | null => [...(o?.attributes ?? []), ...(o?.attribute_combinations ?? [])].find((a: any) => a.id === id)?.value_name ?? null;
async function varreML(lojaId: string, re: RegExp, inicio: number) {
  const token = await tokenML(lojaId); if (!token) throw new Error("sem token");
  const { data: lj } = await db.from("lojas").select("id_externo").eq("id", lojaId).maybeSingle();
  const ids: string[] = [];
  for (const st of ["active", "paused"]) {
    let scroll = "";
    for (let v = 0; v < 80; v++) {
      const r = await mlGet(`/users/${lj!.id_externo}/items/search?search_type=scan&limit=100&status=${st}${scroll ? `&scroll_id=${scroll}` : ""}`, token);
      if (!r.ok) throw new Error(`lista ${r.http}`);
      if (!(r.j.results ?? []).length) break;
      ids.push(...r.j.results); scroll = r.j.scroll_id ?? ""; if (!scroll) break;
    }
  }
  ids.sort();
  const linhas: any[] = [], suspeitos: any[] = [], erros: any[] = [];
  const feitos = await emLotes(ids.slice(inicio), 8, async (id) => {
    const r = await mlGet(`/items/${id}?include_attributes=all`, token);
    if (!r.ok) { erros.push({ id, http: r.http }); return; }
    const it = r.j; const vs: any[] = it.variations?.length ? it.variations : [null];
    const lidas = vs.map((v) => ({ v: v?.id ?? null, sku: attr(v ?? it, "SELLER_SKU") ?? (v ?? it).seller_custom_field ?? null, cor: attr(v, "COLOR") ?? attr(it, "COLOR"), tam: attr(v, "SIZE") ?? attr(it, "SIZE"), q: (v ?? it).available_quantity }));
    const doModelo = lidas.some((x) => re.test(x.sku ?? "")) || re.test(attr(it, "MODEL") ?? "");
    if (!doModelo) { if (re.test(it.title ?? "")) suspeitos.push({ item: id, titulo: String(it.title).slice(0, 60), sku: lidas[0]?.sku }); return; }
    for (const x of lidas) linhas.push({ item: id, titulo: String(it.title).slice(0, 60), status: it.status, full: it.shipping?.logistic_type === "fulfillment", ...x });
  }, Date.now() + 110_000);
  return { total: ids.length, proximo: inicio + feitos < ids.length ? inicio + feitos : null, linhas, suspeitos, erros };
}

// ---- Shopee ----
const PID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const PKEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const SH = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
async function credShopee(id: string) {
  const { data: c } = await lerCred(id); const shopId = String((c?.dados_extras as any)?.shop_id ?? "");
  if (!c || !shopId) return null;
  if (valido(c)) return { token: c.token_acesso, shopId };
  const path = "/api/v2/auth/access_token/get", ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(PKEY, `${PID}${path}${ts}`);
  const r = await fetch(`${SH}${path}?` + new URLSearchParams({ partner_id: PID, timestamp: String(ts), sign }), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: c.token_renovacao, shop_id: Number(shopId), partner_id: Number(PID) }) });
  const t: any = await r.json().catch(() => ({}));
  if (r.ok && !t.error) { await gravarToken(id, t.access_token, t.refresh_token ?? c.token_renovacao, Date.now() + Number(t.expire_in ?? 14400) * 1000); return { token: t.access_token, shopId }; }
  const { data: o } = await lerCred(id);
  return valido(o) ? { token: o!.token_acesso, shopId } : null;
}
async function shGet(path: string, c: { token: string; shopId: string }, params: [string, string][]) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(PKEY, `${PID}${path}${ts}${c.token}${c.shopId}`);
  const q = new URLSearchParams([...params, ["partner_id", PID], ["timestamp", String(ts)], ["access_token", c.token], ["shop_id", c.shopId], ["sign", sign]]);
  const r = await fetch(`${SH}${path}?${q}`);
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`Shopee ${r.status} ${path}: ${j.error} ${String(j.message).slice(0, 150)}`);
  return j.response ?? {};
}
async function varreShopee(lojaId: string, re: RegExp, inicio: number) {
  const c = await credShopee(lojaId); if (!c) throw new Error("sem token");
  const ids: number[] = [];
  for (const st of ["NORMAL", "UNLIST"]) {
    let offset = 0;
    for (let v = 0; v < 60; v++) {
      const l = await shGet("/api/v2/product/get_item_list", c, [["offset", String(offset)], ["page_size", "100"], ["item_status", st]]);
      for (const i of l.item ?? []) ids.push(i.item_id);
      if (!l.has_next_page) break; offset = l.next_offset;
    }
  }
  ids.sort();
  const base: any[] = [];
  for (let i = 0; i < ids.length; i += 40) base.push(...((await shGet("/api/v2/product/get_item_base_info", c, [["item_id_list", ids.slice(i, i + 40).join(",")]])).item_list ?? []));
  const linhas: any[] = [], suspeitos: any[] = [], erros: any[] = [];
  const feitos = await emLotes(base.slice(inicio), 3, async (it) => {
    try {
      let lidas: any[];
      if (it.has_model) {
        const m = await shGet("/api/v2/product/get_model_list", c, [["item_id", String(it.item_id)]]);
        lidas = (m.model ?? []).map((x: any) => ({ v: x.model_id, sku: x.model_sku || null, cor: x.model_name, tam: null, q: x.stock_info_v2?.seller_stock?.[0]?.stock }));
      } else lidas = [{ v: null, sku: it.item_sku || null, cor: null, tam: null, q: it.stock_info_v2?.seller_stock?.[0]?.stock }];
      const doModelo = re.test(it.item_sku ?? "") || lidas.some((x) => re.test(x.sku ?? ""));
      if (!doModelo) { if (re.test(it.item_name ?? "")) suspeitos.push({ item: it.item_id, titulo: String(it.item_name).slice(0, 60), sku: lidas[0]?.sku }); return; }
      for (const x of lidas) linhas.push({ item: it.item_id, titulo: String(it.item_name).slice(0, 60), status: it.item_status, ...x });
    } catch (e) { erros.push({ id: it.item_id, erro: String(e).slice(0, 150) }); }
  }, Date.now() + 110_000);
  return { total: base.length, proximo: inicio + feitos < base.length ? inicio + feitos : null, linhas, suspeitos, erros };
}

// ---- TikTok ----
const PADRAO = "6lo1ttda2b1bf";
async function varreTikTok(lojaId: string, re: RegExp) {
  const { data: cred } = await lerCred(lojaId); if (!cred) throw new Error("sem credencial");
  const x = cred.dados_extras as any; const k = x?.app_key ?? PADRAO;
  const sec = Deno.env.get(`TIKTOK_SECRET_${k}`) ?? (k === PADRAO ? (Deno.env.get("TIKTOK_APP_SECRET") ?? "") : "");
  let token = cred.token_acesso;
  if (!valido(cred, 60_000)) {
    const r = await fetch("https://auth.tiktok-shops.com/api/v2/token/refresh?" + new URLSearchParams({ app_key: k, app_secret: sec, refresh_token: cred.token_renovacao, grant_type: "refresh_token" }));
    const t: any = await r.json().catch(() => ({}));
    if (!t.data?.access_token) throw new Error("token TikTok nao renovou");
    token = t.data.access_token; await gravarToken(lojaId, token, t.data.refresh_token ?? cred.token_renovacao, Number(t.data.access_token_expire_in) * 1000);
  }
  const todos: any[] = []; let pagina = "";
  for (let n = 0; n < 30; n++) {
    const caminho = "/product/202312/products/search", body = JSON.stringify({ status: "ALL" });
    const q: Record<string, string> = { app_key: k, timestamp: String(Math.floor(Date.now() / 1000)), shop_cipher: x.shop_cipher, page_size: "100", ...(pagina ? { page_token: pagina } : {}) };
    q.sign = await hmac(sec, sec + caminho + Object.keys(q).sort().map((i) => i + q[i]).join("") + body + sec);
    const r = await fetch(`https://open-api.tiktokglobalshop.com${caminho}?${new URLSearchParams(q)}`, { method: "POST", headers: { "x-tts-access-token": token, "Content-Type": "application/json" }, body });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || j.code) throw new Error(`TikTok ${r.status}: ${j.code} ${String(j.message).slice(0, 200)}`);
    todos.push(...(j.data?.products ?? [])); pagina = j.data?.next_page_token; if (!pagina) break;
  }
  const linhas: any[] = [], suspeitos: any[] = [];
  for (const p of todos) {
    if (["DELETED", "DRAFT"].includes(p.status)) continue;
    const skus = p.skus ?? [];
    if (!skus.some((s: any) => re.test(s.seller_sku ?? ""))) { if (re.test(p.title ?? "")) suspeitos.push({ item: p.id, titulo: String(p.title).slice(0, 60), sku: skus[0]?.seller_sku }); continue; }
    for (const s of skus) linhas.push({ item: p.id, titulo: String(p.title).slice(0, 60), status: p.status, v: s.id, sku: s.seller_sku || null, q: (s.inventory ?? []).reduce((a: number, i: any) => a + Number(i.quantity ?? 0), 0) });
  }
  return { total: todos.length, proximo: null, linhas, suspeitos, erros: [] };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const re = new RegExp(String(p.modelo ?? "RUNNING").replace(/[^A-Za-z0-9_ ]/g, ""), "i");
    const { data: lj } = await db.from("lojas").select("marketplace, nome").eq("id", p.loja_id).maybeSingle();
    if (!lj) return resp({ ok: false, erro: "loja" }, 400);
    const ini = Number(p.inicio ?? 0);
    const r = lj.marketplace === "mercado_livre" ? await varreML(p.loja_id, re, ini) : lj.marketplace === "shopee" ? await varreShopee(p.loja_id, re, ini) : lj.marketplace === "tiktok_shop" ? await varreTikTok(p.loja_id, re) : null;
    return resp({ ok: !!r, loja: `${lj.marketplace} ${lj.nome}`, ...(r ?? {}) });
  } catch (e) { return resp({ ok: false, loja_id: null, erro: e instanceof Error ? e.message : String(e) }, 200); }
});
