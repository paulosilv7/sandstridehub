// Shopee: kits WMAX, model_sku "2 PR WMAX_WBX | A + B | NN" -> "A e B". Grava SÓ model_sku, confere antes/depois. Loja SANDSTRIDE.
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
async function chamar(metodo: "GET" | "POST", path: string, token: string, shopId: string, params: Record<string, string> = {}, corpo?: any) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(KEY, `${PARTNER_ID}${path}${ts}${token}${shopId}`);
  const q = new URLSearchParams({ ...params, partner_id: PARTNER_ID, timestamp: String(ts), access_token: token, shop_id: shopId, sign });
  const r = await fetch(`${HOST}${path}?${q}`, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
  const j: any = await r.json().catch(() => ({}));
  return { http: r.status, erro: j.error ?? "", msg: String(j.message ?? "").slice(0, 300), r: j.response ?? j };
}
const LOJA = "2da99156-6a2e-40f4-9fcb-7eb2314be2c2";
const novo = (s: string) => { const m = s.match(/^2 PR WMAX_WBX \| ([^|]+?) \+ ([^|]+?) \| (\d\d)$/); return m ? `2 PR WMAX_WBX | ${m[1]} e ${m[2]} | ${m[3]}` : null; };
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", LOJA).maybeSingle();
    if (!cred || !cred.expira_em || new Date(cred.expira_em).getTime() - Date.now() < 300_000) return resp({ ok: false, erro: "token vencido: rode uma leitura (shopee-skus) para renovar" }, 400);
    const token = cred.token_acesso; const shopId = String((cred.dados_extras as any)?.shop_id);
    const item = String(p.item); const limite = Number(p.limite ?? 1000);
    const ler = async () => { const m = await chamar("GET", "/api/v2/product/get_model_list", token, shopId, { item_id: item }); if (m.http !== 200 || m.erro) throw new Error(`model_list ${m.erro} ${m.msg}`); return (m.r.model ?? []) as any[]; };
    const antes = await ler();
    const alvos = antes.filter((x) => x.model_sku && novo(x.model_sku)).slice(0, limite);
    if (!alvos.length) return resp({ ok: true, alterados: 0, msg: "nada a mudar" });
    const w = await chamar("POST", "/api/v2/product/update_model", token, shopId, {}, { item_id: Number(item), model: alvos.map((x) => ({ model_id: x.model_id, model_sku: novo(x.model_sku) })) });
    const depois = await ler();
    const mA = new Map(antes.map((x) => [x.model_id, x])); const mD = new Map(depois.map((x) => [x.model_id, x]));
    const conf = alvos.map((x) => { const d: any = mD.get(x.model_id); return { antes: x.model_sku, depois: d?.model_sku, ok: d?.model_sku === novo(x.model_sku) }; });
    let outros = 0;
    for (const [id, a] of mA) { const d: any = mD.get(id); if (!d) { outros++; continue; } const alvo = alvos.some((x) => x.model_id === id); if (JSON.stringify([a.model_name, a.tier_index, a.price_info, a.stock_info_v2?.summary_info?.total_available_stock ?? a.stock_info_v2]) !== JSON.stringify([d.model_name, d.tier_index, d.price_info, d.stock_info_v2?.summary_info?.total_available_stock ?? d.stock_info_v2])) outros++; if (!alvo && a.model_sku !== d.model_sku) outros++; }
    return resp({ ok: w.http === 200 && !w.erro, erro: w.erro, msg: w.msg, modelos_antes: antes.length, modelos_depois: depois.length, pedidos: alvos.length, alterados: conf.filter((c) => c.ok).length, outros_mudaram: outros, amostra: conf.slice(0, 3), falhas: conf.filter((c) => !c.ok).slice(0, 3) });
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
