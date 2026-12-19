// Padroniza SOMENTE o SKU das variacoes do Marts na Shopee. 1 anuncio por chamada, com backup e conferencia antes/depois.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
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
const limpa = (t: string) => t.replace(/access_token=[^&\s]+/g, "access_token=***").slice(0, 300);
// SKU no padrao, ou null se nao der para ter certeza. 'real' = nome da variacao no anuncio (ex.: 'Preto/Branco,34').
function padrao(sku: string, real: string): string | null {
  const m = /^\s*MARTS\s*[-|]\s*(.+?)\s*$/i.exec(sku);
  if (!m) return null;
  const partes = m[1].split(/\s*\|\s*|-(?=\d{2}$)/).filter(Boolean);
  if (partes.length !== 2) return null;
  const [cor, tam] = partes;
  if (cor.toLowerCase() !== "preto/branco" || !/^(3[4-9]|4[0-3])$/.test(tam)) return null;
  if (!real.toLowerCase().includes("preto/branco") || !new RegExp(`(^|\\D)${tam}(\\D|$)`).test(real)) return null;
  return `MARTS | Preto/Branco | ${tam}`;
}
const PID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const PKEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const SH = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
async function sh(metodo: string, path: string, c: any, params: Record<string, string>, corpo?: unknown) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(PKEY, `${PID}${path}${ts}${c.token}${c.shopId}`);
  const q = new URLSearchParams({ ...params, partner_id: PID, timestamp: String(ts), access_token: c.token, shop_id: c.shopId, sign });
  const r = await fetch(`${SH}${path}?${q}`, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`Shopee ${r.status} ${path}: ${j.error} ${String(j.message).slice(0, 200)}`);
  return j.response ?? {};
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const { data: lj } = await db.from("lojas").select("marketplace, nome").eq("id", p.loja_id).maybeSingle();
    if (!lj || lj.marketplace !== "shopee" || !p.item) return resp({ ok: false, erro: "loja ou item" }, 400);
    const item = String(p.item), limite = Math.min(Number(p.limite ?? 1), 40), simular = p.simular === true;
    const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", p.loja_id).maybeSingle();
    const shopId = String((cred?.dados_extras as any)?.shop_id ?? "");
    if (!cred || !shopId || new Date(cred.expira_em).getTime() - Date.now() < 120_000) return resp({ ok: false, erro: "token Shopee vencido, rodar a peneira antes para renovar" });
    const c = { token: cred.token_acesso, shopId };
    const ler = async () => ((await sh("GET", "/api/v2/product/get_model_list", c, { item_id: item })).model ?? []) as any[];
    const foto = (m: any) => JSON.stringify([m.model_name, m.tier_index, m.price_info, m.stock_info_v2?.seller_stock, m.model_status]);
    const antes = await ler();
    const alvos: any[] = [], pulados: any[] = [];
    for (const m of antes) {
      const sku = m.model_sku ?? ""; if (!/MARTS/i.test(sku)) continue;
      const novo = padrao(sku, String(m.model_name ?? ""));
      if (!novo) { pulados.push({ sku, variacao: m.model_name }); continue; }
      if (novo !== sku) alvos.push({ id: m.model_id, de: sku, para: novo });
    }
    const lote = alvos.slice(0, limite);
    if (simular || !lote.length) return resp({ ok: true, loja: lj.nome, item, variacoes: antes.length, a_mudar: alvos.length, pulados, plano: lote, alterados: 0, problemas: [] });
    const { error } = await db.from("zz_backup_sku_running").insert(lote.map((a) => ({ loja_id: p.loja_id, item_id: item, variacao_id: String(a.id), sku_antes: a.de, sku_depois: a.para })));
    if (error) return resp({ ok: false, erro: "backup falhou: " + error.message });
    await sh("POST", "/api/v2/product/update_model", c, {}, { item_id: Number(item), model: lote.map((a) => ({ model_id: a.id, model_sku: a.para })) });
    await espera(4000);
    const depois = await ler();
    const problemas: string[] = [];
    if (depois.length !== antes.length) problemas.push(`variacoes ${antes.length} -> ${depois.length}`);
    const md = new Map(depois.map((m) => [m.model_id, m]));
    let alterados = 0;
    for (const a of antes) {
      const d: any = md.get(a.model_id); if (!d) { problemas.push(`sumiu ${a.model_name}`); continue; }
      if (foto(a) !== foto(d)) problemas.push(`mudou algo alem do SKU em ${a.model_name}`);
      const alvo = lote.find((x) => x.id === a.model_id);
      if (alvo) { if (d.model_sku === alvo.para) alterados++; else problemas.push(`SKU nao trocou em ${a.model_name}: ${d.model_sku}`); }
      else if (d.model_sku !== a.model_sku) problemas.push(`SKU de fora do lote mudou em ${a.model_name}`);
    }
    return resp({ ok: !problemas.length, loja: lj.nome, item, variacoes: antes.length, a_mudar: alvos.length, pulados, alterados, exemplo: lote[0], problemas });
  } catch (e) { return resp({ ok: false, erro: limpa(e instanceof Error ? e.message : String(e)) }); }
});
