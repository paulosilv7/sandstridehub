// Publica (ou despublica) UM anuncio da Shopee pela API. body: { loja_id, item_id, publicar: boolean }. Le o estado antes e depois.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const PID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const limpa = (t: string) => t.replace(/access_token=[^&\s)]+/g, "access_token=***").replace(/sign=[0-9a-f]{20,}/g, "sign=***").slice(0, 400);
async function hex(buf: ArrayBuffer) { return Array.from(new Uint8Array(buf)).map((x) => x.toString(16).padStart(2, "0")).join(""); }
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  return (await hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? ""))))).slice(0, 48);
}
async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)));
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    if (!p.loja_id || !p.item_id || typeof p.publicar !== "boolean") return resp({ ok: false, erro: "parametros" }, 400);
    const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", p.loja_id).maybeSingle();
    const shopId = String((cred?.dados_extras as any)?.shop_id ?? "");
    if (!cred || !shopId || new Date(cred.expira_em).getTime() - Date.now() < 120_000) return resp({ ok: false, erro: "token vencido" });
    const sh = async (metodo: string, path: string, params: Record<string, string>, corpo?: unknown) => {
      const ts = Math.floor(Date.now() / 1000);
      const sign = await hmac(KEY, `${PID}${path}${ts}${cred.token_acesso}${shopId}`);
      const q = new URLSearchParams({ ...params, partner_id: PID, timestamp: String(ts), access_token: cred.token_acesso, shop_id: shopId, sign });
      const r = await fetch(`${HOST}${path}?${q}`, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error(`Shopee ${r.status} ${path}: ${j.error} ${String(j.message).slice(0, 200)}`);
      return j.response ?? {};
    };
    const estado = async () => { const r = await sh("GET", "/api/v2/product/get_item_base_info", { item_id_list: String(p.item_id) }); return (r.item_list ?? [])[0]?.item_status; };
    const antes = await estado();
    const w = await sh("POST", "/api/v2/product/unlist_item", {}, { item_list: [{ item_id: Number(p.item_id), unlist: !p.publicar }] });
    await new Promise((r) => setTimeout(r, 4000));
    const depois = await estado();
    return resp({ ok: true, antes, depois, resposta: w });
  } catch (e) { return resp({ ok: false, erro: limpa(e instanceof Error ? e.message : String(e)) }); }
});
