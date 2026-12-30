// Cliente único da Shopee: token da loja (renova quando falta pouco) e chamada assinada de leitura.
// Se a renovação falhar porque outra função renovou na frente, usa o token que ela gravou.
// deno-lint-ignore-file no-explicit-any
import { hmac } from "./tiktok.ts";

const SP_PARTNER = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const SP_KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
export const SP_HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
export type CredShopee = { token: string; shopId: string };

export async function credShopee(db: any, lojaId: string): Promise<CredShopee | null> {
  const ler = () => db.from("credenciais_lojas").select("token_acesso, token_renovacao, expira_em, dados_extras").eq("loja_id", lojaId).maybeSingle();
  const { data: c } = await ler();
  if (!c) return null;
  const shopId = String((c.dados_extras as any)?.shop_id ?? "");
  if (!shopId) return null;
  const valido = (x: any) => !!x?.expira_em && new Date(x.expira_em).getTime() - Date.now() > 300_000;
  if (valido(c)) return { token: c.token_acesso, shopId };
  if (!c.token_renovacao) return null;
  try {
    const path = "/api/v2/auth/access_token/get", ts = Math.floor(Date.now() / 1000);
    const sign = await hmac(SP_KEY, `${SP_PARTNER}${path}${ts}`);
    const r = await fetch(`${SP_HOST}${path}?` + new URLSearchParams({ partner_id: SP_PARTNER, timestamp: String(ts), sign }), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: c.token_renovacao, shop_id: Number(shopId), partner_id: Number(SP_PARTNER) }),
    });
    const t: any = await r.json();
    if (!t.access_token) throw new Error("sem token");
    await db.from("credenciais_lojas").update({
      token_acesso: t.access_token, token_renovacao: t.refresh_token ?? c.token_renovacao,
      expira_em: new Date(Date.now() + Number(t.expire_in ?? 14400) * 1000).toISOString(), atualizado_em: new Date().toISOString(),
    }).eq("loja_id", lojaId);
    return { token: t.access_token, shopId };
  } catch (_) {
    const { data: o } = await ler();
    return valido(o) ? { token: o.token_acesso, shopId } : null;
  }
}

export async function spGet(path: string, c: CredShopee, params: Record<string, string> = {}) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(SP_KEY, `${SP_PARTNER}${path}${ts}${c.token}${c.shopId}`);
  const r = await fetch(`${SP_HOST}${path}?${new URLSearchParams({ ...params, partner_id: SP_PARTNER, timestamp: String(ts), access_token: c.token, shop_id: c.shopId, sign })}`);
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`Shopee ${path}: ${j.error ?? r.status} ${String(j.message ?? "").slice(0, 120)}`);
  return j.response ?? j;
}

export async function spPost(path: string, c: CredShopee, corpo: unknown) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(SP_KEY, `${SP_PARTNER}${path}${ts}${c.token}${c.shopId}`);
  const r = await fetch(`${SP_HOST}${path}?${new URLSearchParams({ partner_id: SP_PARTNER, timestamp: String(ts), access_token: c.token, shop_id: c.shopId, sign })}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`Shopee ${path}: ${j.error ?? r.status} ${String(j.message ?? "").slice(0, 200)}`);
  return j.response ?? j;
}
