// LEITURA: nomes de cor (variacao e SKU) dos anúncios cujo SKU casa com p.re (padrão: WMAX de 1 par). ML e Shopee. Não escreve nada.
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
const corSku = (s: string | null) => { const p = (s ?? "").split("|"); return p.length >= 3 ? p[1].trim() : (s ?? ""); };

const PARTNER_ID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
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
  const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", lojaId).maybeSingle();
  if (!cred || !cred.expira_em || new Date(cred.expira_em).getTime() - Date.now() < 300_000) return null;
  return { token: cred.token_acesso, shopId: String((cred.dados_extras as any)?.shop_id ?? "") };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const RE = new RegExp(p.re ?? "^WMAX_WBX\\s*\\|", "i");
    const t0 = Date.now(); const out: any[] = []; const erros: any[] = [];
    if (p.acao === "ml") {
      const token = await tokenML(String(p.loja_id)); if (!token) return resp({ ok: false, erro: "sem token" }, 400);
      for (const id of (p.itens ?? []).slice(0, 25)) {
        if (Date.now() - t0 > 100_000) { erros.push({ id, erro: "tempo" }); continue; }
        const r = await fetch(`${ML_API}/items/${id}?include_attributes=all`, { headers: { Authorization: `Bearer ${token}` } });
        if (!r.ok) { erros.push({ id, erro: r.status }); continue; }
        const it: any = await r.json();
        const vs: any[] = it.variations ?? [];
        const skus = [attr(it, "SELLER_SKU"), ...vs.map((v) => attr(v, "SELLER_SKU"))].filter(Boolean) as string[];
        if (!skus.some((s) => RE.test(s))) continue;
        out.push({ id, t: String(it.title ?? "").slice(0, 60), skus: [...new Set(skus)], n: skus.length });
      }
    } else if (p.acao === "s") {
      const c = await credS(String(p.loja_id)); if (!c) return resp({ ok: false, erro: "sem credencial válida" }, 400);
      const ids: number[] = (p.itens ?? []).slice(0, 20);
      const b = await chamarS("/api/v2/product/get_item_base_info", c.token, c.shopId, { item_id_list: ids.join(","), need_complaint_policy: "false", need_tax_info: "false" });
      if (b.http !== 200 || b.erro) return resp({ ok: false, erro: `base_info ${b.erro} ${b.msg}` });
      for (const it of b.r.item_list ?? []) {
        const skus: string[] = [];
        if (it.item_sku) skus.push(it.item_sku);
        if (it.has_model) {
          const m = await chamarS("/api/v2/product/get_model_list", c.token, c.shopId, { item_id: String(it.item_id) });
          if (m.http !== 200 || m.erro) { erros.push({ id: it.item_id, erro: m.msg }); continue; }
          for (const mo of m.r.model ?? []) if (mo.model_sku) skus.push(mo.model_sku);
        }
        if (!skus.some((s) => RE.test(s))) continue;
        out.push({ id: it.item_id, t: String(it.item_name ?? "").slice(0, 60), skus: [...new Set(skus)], n: skus.length });
      }
    } else return resp({ ok: false, erro: "acao desconhecida" }, 400);
    return resp({ ok: true, achados: out.length, res: out, erros });
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
