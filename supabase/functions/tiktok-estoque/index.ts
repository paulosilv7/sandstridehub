// TikTok Shop: estoque por SKU (acao: produtos | produto | zerar). Chamada pelo banco (x-fin-token).
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const PADRAO = "6lo1ttda2b1bf";
type App = { k: string; s: string };
const appDe = (k: string): App => ({ k, s: Deno.env.get(`TIKTOK_SECRET_${k}`) ?? (k === PADRAO ? (Deno.env.get("TIKTOK_APP_SECRET") ?? "") : "") });
const API = "https://open-api.tiktokglobalshop.com";
const AUTH = "https://auth.tiktok-shops.com";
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
async function credenciais(lojaId: string): Promise<{ token: string; cipher: string; app: App } | null> {
  const ler = () => db.from("credenciais_lojas").select("token_acesso, token_renovacao, expira_em, dados_extras").eq("loja_id", lojaId).maybeSingle();
  const { data: cred } = await ler();
  if (!cred) return null;
  const cipher = (cred.dados_extras as any)?.shop_cipher;
  const app = appDe((cred.dados_extras as any)?.app_key ?? PADRAO);
  const valido = (c: any) => c?.expira_em && new Date(c.expira_em).getTime() - Date.now() > 60_000;
  if (valido(cred)) return { token: cred.token_acesso, cipher, app };
  if (!cred.token_renovacao) return null;
  const r = await fetch(`${AUTH}/api/v2/token/refresh?` + new URLSearchParams({ app_key: app.k, app_secret: app.s, refresh_token: cred.token_renovacao, grant_type: "refresh_token" }));
  const t: any = await r.json().catch(() => ({}));
  if (!r.ok || (t.code ?? 0) !== 0 || !t.data?.access_token) { const { data: o } = await ler(); return valido(o) ? { token: o!.token_acesso, cipher, app } : null; }
  const d = t.data;
  await db.from("credenciais_lojas").update({ token_acesso: d.access_token, token_renovacao: d.refresh_token ?? cred.token_renovacao, expira_em: new Date(Number(d.access_token_expire_in) * 1000).toISOString(), atualizado_em: new Date().toISOString() }).eq("loja_id", lojaId);
  return { token: d.access_token, cipher, app };
}
async function tts(metodo: "GET" | "POST", caminho: string, c: { token: string; cipher: string; app: App }, extra: Record<string, string>, corpo?: unknown) {
  const body = corpo ? JSON.stringify(corpo) : "";
  const q: Record<string, string> = { app_key: c.app.k, timestamp: String(Math.floor(Date.now() / 1000)), shop_cipher: c.cipher, ...extra };
  const base = caminho + Object.keys(q).sort().map((k) => k + q[k]).join("") + body;
  q.sign = await hmac(c.app.s, c.app.s + base + c.app.s);
  const r = await fetch(`${API}${caminho}?${new URLSearchParams(q)}`, { method: metodo, headers: { "x-tts-access-token": c.token, "Content-Type": "application/json" }, ...(body ? { body } : {}) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || (j.code ?? 0) !== 0) throw new Error(`TikTok ${r.status} ${caminho}: ${j.code} ${String(j.message).slice(0, 300)}`);
  return j.data;
}
const fmt = (p: any) => ({
  id: p.id, titulo: String(p.title ?? "").slice(0, 70), status: p.status, n_skus: (p.skus ?? []).length,
  skus: (p.skus ?? []).map((s: any) => ({ id: s.id, sku: s.seller_sku, inv: (s.inventory ?? []).map((i: any) => ({ w: i.warehouse_id, q: i.quantity ?? i.available_stock })) })),
});
const norm = (t: string) => t.toLowerCase().replace(/pto\/bco/g, "preto/branco").trim();
function casa(sku: string, regras: any[]): boolean {
  if (!/WMAX_WBX/i.test(sku)) return false;
  const partes = sku.split("|"); if (partes.length < 3) return false;
  const cores = partes[1].split(/\s+e\s+|\s*\+\s*/i).map(norm); const tam = partes[2].trim();
  return regras.some((r) => (r.tam as string[]).map(String).includes(tam) && cores.some((c) => c.includes(String(r.cor).toLowerCase())));
}
const mapa = (p: any) => Object.fromEntries((p.skus ?? []).map((s: any) => [s.id, { sku: s.seller_sku, q: (s.inventory ?? []).map((i: any) => `${i.warehouse_id}:${i.quantity ?? i.available_stock}`).join(",") }]));

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const c = await credenciais(String(p.loja_id)); if (!c || !c.cipher) return resp({ ok: false, erro: "sem credencial/cipher" }, 400);
    if (p.acao === "produtos") {
      const out: any[] = []; let pagina: string | undefined; const status = p.status ?? "ALL";
      for (let n = 0; n < 20; n++) {
        const extra: Record<string, string> = { page_size: "100" }; if (pagina) extra.page_token = pagina;
        const d = await tts("POST", "/product/202312/products/search", c, extra, { status });
        for (const pr of d?.products ?? []) out.push(pr);
        pagina = d?.next_page_token; if (!pagina) break;
      }
      const re = new RegExp(p.re ?? "WMAX_WBX", "i");
      const sel = out.filter((pr) => (pr.skus ?? []).some((s: any) => re.test(s.seller_sku ?? "")) || re.test(pr.title ?? ""));
      const armazens = new Set<string>(); for (const pr of out) for (const s of pr.skus ?? []) for (const i of s.inventory ?? []) armazens.add(String(i.warehouse_id));
      return resp({ ok: true, total_produtos: out.length, chaves_produto: Object.keys(out[0] ?? {}), armazens: [...armazens], selecionados: sel.length, produtos: sel.map(fmt).map((x) => ({ ...x, skus: p.detalhe ? x.skus : x.skus.slice(0, 3) })) });
    }
    if (p.acao === "produto") {
      const d = await tts("GET", `/product/202309/products/${p.product_id}`, c, {});
      return resp({ ok: true, chaves: Object.keys(d ?? {}), produto: fmt(d) });
    }
    if (p.acao === "zerar") {
      const ids: string[] = (p.sku_ids ?? []).map(String); const regras: any[] = p.regras ?? [];
      if (!p.product_id || !ids.length || !regras.length) return resp({ ok: false, erro: "faltam product_id, sku_ids ou regras" }, 400);
      if (ids.length > (p.max ?? 10)) return resp({ ok: false, erro: `mais de ${p.max ?? 10} SKUs` }, 400);
      const antes = await tts("GET", `/product/202309/products/${p.product_id}`, c, {});
      const porId: Record<string, any> = Object.fromEntries((antes.skus ?? []).map((s: any) => [String(s.id), s]));
      for (const id of ids) {
        const s = porId[id];
        if (!s) return resp({ ok: false, erro: `SKU ${id} nao pertence ao produto` }, 400);
        if (!casa(String(s.seller_sku ?? ""), regras)) return resp({ ok: false, erro: `SKU ${id} (${s.seller_sku}) nao e WMAX alvo` }, 400);
        if (!(s.inventory ?? []).length) return resp({ ok: false, erro: `SKU ${id} sem armazem` }, 400);
      }
      const linhas: any[] = [];
      for (const id of ids) for (const i of porId[id].inventory) linhas.push({ loja_id: p.loja_id, product_id: String(p.product_id), sku_id: id, seller_sku: porId[id].seller_sku, warehouse_id: String(i.warehouse_id), estoque_antes: Number(i.quantity ?? i.available_stock ?? 0), estoque_depois: 0, obs: p.obs ?? "zerar WMAX" });
      const { error: eb } = await db.from("zz_estoque_tiktok_backup").insert(linhas); if (eb) return resp({ ok: false, erro: "backup falhou: " + eb.message }, 500);
      const corpo = { skus: ids.map((id) => ({ id, inventory: porId[id].inventory.map((i: any) => ({ warehouse_id: String(i.warehouse_id), quantity: 0 })) })) };
      const r = await tts("POST", `/product/202309/products/${p.product_id}/inventory/update`, c, {}, corpo);
      const depois = await tts("GET", `/product/202309/products/${p.product_id}`, c, {});
      const m0 = mapa(antes), m1 = mapa(depois); const mudancas: any[] = [];
      for (const k of new Set([...Object.keys(m0), ...Object.keys(m1)])) if (JSON.stringify(m0[k]) !== JSON.stringify(m1[k])) mudancas.push({ id: k, antes: m0[k], depois: m1[k] });
      return resp({ ok: true, resposta: r, n_skus_antes: Object.keys(m0).length, n_skus_depois: Object.keys(m1).length, mudancas });
    }
    return resp({ ok: false, erro: "acao desconhecida" }, 400);
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
