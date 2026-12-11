// Shopee: ofertas relâmpago da loja (shop_flash_sale). lista (leitura) | desativar | excluir — SÓ os IDs autorizados (lista fixa). Chamada pelo banco (x-fin-token).
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const AUTORIZADOS = new Set(["535002924400713", "534999854166571", "535001741603212", "535002819543499", "534999854166269", "535001741602941", "535002874069108", "534999854166265", "535001741603196", "535002874069088", "534999581536355", "535001733214348", "535002819543405"]);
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
async function listar(c: { token: string; shopId: string }) {
  const agora = Math.floor(Date.now() / 1000);
  const r = await chamar("GET", "/api/v2/shop_flash_sale/get_shop_flash_sale_list", c.token, c.shopId, { type: "0", start_time: String(agora - 30 * 86400), end_time: String(agora + 60 * 86400), offset: "0", limit: "100" });
  if (r.http !== 200 || r.erro) throw new Error(`lista ${r.http} ${r.erro} ${r.msg}`);
  return (r.r.flash_sale_list ?? []) as any[];
}
const fmt = (x: any) => ({ id: String(x.flash_sale_id), status: x.status, tipo: x.type, itens: x.item_count, habilitados: x.enabled_item_count, inicio: new Date(x.start_time * 1000).toISOString(), fim: new Date(x.end_time * 1000).toISOString() });

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const c = await credenciais(String(p.loja_id)); if (!c) return resp({ ok: false, erro: "sem credencial" }, 400);
    if (p.acao === "lista") { const l = await listar(c); return resp({ ok: true, total: l.length, so_autorizados: l.filter((x) => AUTORIZADOS.has(String(x.flash_sale_id))).map(fmt) }); }
    if (p.acao === "desativar" || p.acao === "excluir") {
      const ids: string[] = (p.ids ?? []).map(String); const saida: any[] = [];
      const antesL = await listar(c);
      for (const id of ids) {
        if (!AUTORIZADOS.has(id)) { saida.push({ id, pulado: "id não autorizado" }); continue; }
        const antes = antesL.find((x) => String(x.flash_sale_id) === id);
        if (!antes) { saida.push({ id, pulado: "não encontrada nesta loja" }); continue; }
        const w = p.acao === "desativar"
          ? await chamar("POST", "/api/v2/shop_flash_sale/update_shop_flash_sale", c.token, c.shopId, {}, { flash_sale_id: Number(id), status: 2 })
          : await chamar("POST", "/api/v2/shop_flash_sale/delete_shop_flash_sale", c.token, c.shopId, {}, { flash_sale_id: Number(id) });
        saida.push({ id, acao: p.acao, http: w.http, erro: w.erro, msg: w.msg, status_antes: antes.status, tipo: antes.type, resposta: JSON.stringify(w.r).slice(0, 300) });
      }
      const depoisL = await listar(c);
      for (const s of saida) { if (s.acao) { const d = depoisL.find((x) => String(x.flash_sale_id) === s.id); s.status_depois = d ? d.status : "sumiu da lista"; } }
      return resp({ ok: true, saida });
    }
    return resp({ ok: false, erro: "acao desconhecida" }, 400);
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
