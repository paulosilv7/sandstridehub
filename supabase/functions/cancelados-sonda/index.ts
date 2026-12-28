// deno-lint-ignore-file no-explicit-any
// Sonda temporaria (somente leitura): o que a Shopee informa sobre o envio de pedidos cancelados.
import { createClient } from "jsr:@supabase/supabase-js@2";
const PARTNER_ID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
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
  if (!r.ok || j.error) throw new Error(`Shopee ${r.status} ${path}: ${j.error ?? ""}`);
  return j;
}
async function chamar(path: string, token: string, shopId: string, params: Record<string, string> = {}) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(KEY, `${PARTNER_ID}${path}${ts}${token}${shopId}`);
  const r = await fetch(`${HOST}${path}?${new URLSearchParams({ ...params, partner_id: PARTNER_ID, timestamp: String(ts), access_token: token, shop_id: shopId, sign })}`);
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`Shopee ${r.status} ${path}: ${j.error ?? ""} ${String(j.message ?? "").slice(0, 160)}`);
  return j.response ?? j;
}
async function credenciais(lojaId: string): Promise<{ token: string; shopId: string } | null> {
  const ler = () => supabase.from("credenciais_lojas").select("token_acesso, token_renovacao, expira_em, dados_extras").eq("loja_id", lojaId).maybeSingle();
  const { data: cred } = await ler();
  if (!cred) return null;
  const shopId = String((cred.dados_extras as any)?.shop_id ?? "");
  if (!shopId) return null;
  const valido = (c: any) => c?.expira_em && new Date(c.expira_em).getTime() - Date.now() > 300_000;
  if (valido(cred)) return { token: cred.token_acesso, shopId };
  if (!cred.token_renovacao) return null;
  try {
    const t = await publica("/api/v2/auth/access_token/get", { refresh_token: cred.token_renovacao, shop_id: Number(shopId) });
    await supabase.from("credenciais_lojas").update({ token_acesso: t.access_token, token_renovacao: t.refresh_token ?? cred.token_renovacao, expira_em: new Date(Date.now() + Number(t.expire_in ?? 14400) * 1000).toISOString(), atualizado_em: new Date().toISOString() }).eq("loja_id", lojaId);
    return { token: t.access_token, shopId };
  } catch (_) {
    const { data: outra } = await ler();
    return valido(outra) ? { token: outra!.token_acesso, shopId } : null;
  }
}
Deno.serve(async (req) => {
  const ch = req.headers.get("x-lucro-token") ?? "";
  const { data: ok } = await supabase.rpc("lucro_token_ok", { p: ch });
  if (ok !== true) return new Response("sem acesso", { status: 403 });
  const { data: peds } = await supabase.from("cancelados_conferencia").select("lucro_pedidos!inner(loja_id, pedido_externo, lojas!inner(marketplace))").eq("etapa", "sem_dado").is("conferido_em", null).eq("lucro_pedidos.lojas.marketplace", "shopee").limit(100);
  const porLoja = new Map<string, string[]>();
  for (const c of (peds ?? []) as any[]) porLoja.set(c.lucro_pedidos.loja_id, [...(porLoja.get(c.lucro_pedidos.loja_id) ?? []), c.lucro_pedidos.pedido_externo]);
  const out: any[] = []; const erros: string[] = [];
  for (const [loja, sns] of porLoja) {
    const c = await credenciais(loja); if (!c) { erros.push("sem token"); continue; }
    for (let i = 0; i < sns.length; i += 50) {
      try {
        const r = await chamar("/api/v2/order/get_order_detail", c.token, c.shopId, { order_sn_list: sns.slice(i, i + 50).join(","), response_optional_fields: "package_list,pickup_done_time,cancel_reason,cancel_by" });
        for (const o of r.order_list ?? []) out.push({ sn: o.order_sn, loja, status: o.order_status, pickup: o.pickup_done_time ?? null, motivo: o.cancel_reason, por: o.cancel_by, pac: (o.package_list ?? []).map((p: any) => p.logistics_status) });
      } catch (e) { erros.push((e as Error).message.slice(0, 200)); }
    }
  }
  const amostras: any[] = [];
  const combos = new Set<string>();
  for (const o of out) {
    const k = `${o.pac[0]}|${!!o.pickup}`; if (combos.has(k)) continue; combos.add(k);
    const c = await credenciais(o.loja);
    try { const t = await chamar("/api/v2/logistics/get_tracking_info", c!.token, c!.shopId, { order_sn: o.sn }); amostras.push({ k, sn: o.sn, ls: t.logistics_status, ev: (t.tracking_info ?? []).slice(0, 8).map((x: any) => [x.logistics_status, x.description]) }); }
    catch (e) { amostras.push({ k, sn: o.sn, erro: (e as Error).message.slice(0, 200) }); }
  }
  const resumo: Record<string, number> = {};
  for (const o of out) { const k = `${o.status}|${o.pac.join("+")}|pickup=${!!o.pickup}|${o.motivo}`; resumo[k] = (resumo[k] ?? 0) + 1; }
  return new Response(JSON.stringify({ total: out.length, resumo, amostras, erros }), { headers: { "Content-Type": "application/json" } });
});
