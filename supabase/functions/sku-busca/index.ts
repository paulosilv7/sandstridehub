// LEITURA: procura SKUs que casam com uma regex em anúncios ATIVOS (ML e Shopee). Não escreve nada. Chamada pelo banco (x-fin-token).
// ML: acao lista (ids ativos da loja) | busca (até 25 ids). Shopee: acao s_lista | s_busca (até 20 ids).
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function segredo(): Promise<string> {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
const ML_API = "https://api.mercadolibre.com";
const ML_ID = Deno.env.get("ML_CLIENT_ID") ?? "7039466443806040";
const ML_SECRET = Deno.env.get("ML_CLIENT_SECRET") ?? "";
async function tokenML(lojaId: string): Promise<string | null> {
  const ler = () => db.from("credenciais_lojas").select("token_acesso, token_renovacao, expira_em").eq("loja_id", lojaId).maybeSingle();
  const valido = (c: any) => !!c?.expira_em && new Date(c.expira_em).getTime() - Date.now() > 60_000;
  const { data: c } = await ler();
  if (valido(c)) return c!.token_acesso;
  if (!c?.token_renovacao) return null;
  const r = await fetch(`${ML_API}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ grant_type: "refresh_token", client_id: ML_ID, client_secret: ML_SECRET, refresh_token: c.token_renovacao }) });
  const t: any = await r.json().catch(() => ({}));
  if (r.ok) {
    await db.from("credenciais_lojas").update({ token_acesso: t.access_token, token_renovacao: t.refresh_token ?? c.token_renovacao, expira_em: new Date(Date.now() + (t.expires_in ?? 21600) * 1000).toISOString(), atualizado_em: new Date().toISOString() }).eq("loja_id", lojaId);
    return t.access_token;
  }
  const { data: o } = await ler();
  return valido(o) ? o!.token_acesso : null;
}
const attr = (o: any, id: string): string | null => (o?.attributes ?? []).find((a: any) => a.id === id)?.value_name ?? null;

const PARTNER_ID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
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
async function chamarS(path: string, token: string, shopId: string, params: Record<string, string> = {}) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(KEY, `${PARTNER_ID}${path}${ts}${token}${shopId}`);
  const q = new URLSearchParams({ ...params, partner_id: PARTNER_ID, timestamp: String(ts), access_token: token, shop_id: shopId, sign });
  const r = await fetch(`${HOST}${path}?${q}`);
  const j: any = await r.json().catch(() => ({}));
  return { http: r.status, erro: j.error ?? "", msg: String(j.message ?? "").slice(0, 200), r: j.response ?? j };
}
async function credS(lojaId: string): Promise<{ token: string; shopId: string } | null> {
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

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const re = new RegExp(p.regex ?? "air\\s*max|campus", "i");
    const t0 = Date.now();

    if (p.acao === "lista" || p.acao === "busca") {
      const token = await tokenML(String(p.loja_id)); if (!token) return resp({ ok: false, erro: "sem token" }, 400);
      const H = { Authorization: `Bearer ${token}` };
      if (p.acao === "lista") {
        const { data: l } = await db.from("lojas").select("id_externo").eq("id", p.loja_id).maybeSingle();
        const ids: string[] = []; let scroll = ""; let v = 0;
        while (v++ < 40) {
          const r = await fetch(`${ML_API}/users/${l?.id_externo}/items/search?search_type=scan&limit=100&status=${p.status ?? "active"}${scroll ? `&scroll_id=${scroll}` : ""}`, { headers: H });
          const j: any = await r.json().catch(() => ({}));
          if (!r.ok) return resp({ ok: false, erro: `lista http ${r.status}` });
          if (!(j.results ?? []).length) break;
          ids.push(...j.results); scroll = j.scroll_id ?? ""; if (!scroll) break;
        }
        return resp({ ok: true, total: ids.length, ids });
      }
      const res: any[] = []; let lidos = 0, skus = 0; const erros: any[] = [];
      for (const id of (p.itens ?? []).slice(0, 25)) {
        if (Date.now() - t0 > 100_000) { erros.push({ id, erro: "tempo" }); continue; }
        const r = await fetch(`${ML_API}/items/${id}?include_attributes=all`, { headers: H });
        if (!r.ok) { erros.push({ id, erro: r.status }); continue; }
        const it: any = await r.json(); lidos++;
        const lista: string[] = [];
        const s0 = attr(it, "SELLER_SKU") ?? it.seller_custom_field; if (s0) { skus++; lista.push(String(s0)); }
        for (const v of it.variations ?? []) { const s = attr(v, "SELLER_SKU"); if (s) { skus++; lista.push(s); } }
        const hit = lista.filter((s) => re.test(s));
        const hitTitulo = re.test(it.title ?? "");
        if (hit.length || (p.titulo && hitTitulo)) res.push({ id, status: it.status, titulo: String(it.title ?? "").slice(0, 60), n_hit: hit.length, exemplos: [...new Set(hit)].slice(0, 3), titulo_casa: hitTitulo });
      }
      return resp({ ok: true, lidos, skus, achados: res.length, res, erros });
    }

    if (p.acao === "s_lista" || p.acao === "s_busca") {
      const c = await credS(String(p.loja_id)); if (!c) return resp({ ok: false, erro: "sem credencial" }, 400);
      if (p.acao === "s_lista") {
        const ids: number[] = []; let off = 0; let v = 0;
        while (v++ < 40) {
          const r = await chamarS("/api/v2/product/get_item_list", c.token, c.shopId, { offset: String(off), page_size: "100", item_status: p.status ?? "NORMAL" });
          if (r.http !== 200 || r.erro) return resp({ ok: false, erro: `${r.erro} ${r.msg}` });
          for (const i of r.r.item ?? []) ids.push(i.item_id);
          if (!r.r.has_next_page) break; off = r.r.next_offset ?? off + 100;
        }
        return resp({ ok: true, total: ids.length, ids });
      }
      const ids: number[] = (p.itens ?? []).slice(0, 20);
      const b = await chamarS("/api/v2/product/get_item_base_info", c.token, c.shopId, { item_id_list: ids.join(","), need_complaint_policy: "false", need_tax_info: "false" });
      if (b.http !== 200 || b.erro) return resp({ ok: false, erro: `base_info ${b.erro} ${b.msg}` });
      const res: any[] = []; let skus = 0; const erros: any[] = [];
      for (const it of b.r.item_list ?? []) {
        const hit: string[] = [];
        if (it.item_sku) { skus++; if (re.test(it.item_sku)) hit.push(it.item_sku); }
        if (it.has_model) {
          const m = await chamarS("/api/v2/product/get_model_list", c.token, c.shopId, { item_id: String(it.item_id) });
          if (m.http !== 200 || m.erro) { erros.push({ id: it.item_id, erro: m.msg }); continue; }
          for (const mo of m.r.model ?? []) if (mo.model_sku) { skus++; if (re.test(mo.model_sku)) hit.push(mo.model_sku); }
        }
        const hitTitulo = re.test(it.item_name ?? "");
        if (hit.length || (p.titulo && hitTitulo)) res.push({ id: it.item_id, titulo: String(it.item_name ?? "").slice(0, 60), n_hit: hit.length, exemplos: [...new Set(hit)].slice(0, 3), titulo_casa: hitTitulo });
      }
      return resp({ ok: true, lidos: (b.r.item_list ?? []).length, skus, achados: res.length, res, erros });
    }
    return resp({ ok: false, erro: "acao desconhecida" }, 400);
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
