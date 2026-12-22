// Renova os acessos (tokens) da Shopee, do Mercado Livre e do TikTok Shop ANTES de vencerem, para a sincronizacao de estoque nunca encontrar acesso vencido. So renova quem tem menos de `margem_min` minutos de vida (padrao 90; TikTok, que dura 7 dias, usa `margem_tiktok_h` horas, padrao 12). Nunca devolve nem registra tokens.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const PID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
const ML_ID = Deno.env.get("ML_CLIENT_ID") ?? "7039466443806040";
const ML_SECRET = Deno.env.get("ML_CLIENT_SECRET") ?? "";
const TT_PADRAO = "6lo1ttda2b1bf";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const limpa = (t: string) => t.replace(/access_token=[^&\s)]+/g, "access_token=***").replace(/app_secret=[^&\s)]+/g, "app_secret=***").replace(/refresh_token=[^&\s)]+/g, "refresh_token=***").replace(/sign=[0-9a-f]{20,}/g, "sign=***").replace(/eyJ[A-Za-z0-9_.\-]{20,}/g, "***").slice(0, 200);
async function hex(buf: ArrayBuffer) { return Array.from(new Uint8Array(buf)).map((x) => x.toString(16).padStart(2, "0")).join(""); }
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  return (await hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? ""))))).slice(0, 48);
}
async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)));
}
async function novoShopee(refresh: string, shopId: string) {
  const path = "/api/v2/auth/access_token/get";
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(KEY, `${PID}${path}${ts}`);
  const r = await fetch(`${HOST}${path}?` + new URLSearchParams({ partner_id: PID, timestamp: String(ts), sign }), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: refresh, shop_id: Number(shopId), partner_id: Number(PID) }) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error || !j.access_token) throw new Error(`Shopee ${r.status}: ${j.error ?? ""} ${String(j.message ?? "").slice(0, 120)}`);
  return { acesso: j.access_token as string, renovacao: (j.refresh_token ?? refresh) as string, expira: Date.now() + Number(j.expire_in ?? 14400) * 1000 };
}
async function novoML(refresh: string) {
  const r = await fetch("https://api.mercadolibre.com/oauth/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ grant_type: "refresh_token", client_id: ML_ID, client_secret: ML_SECRET, refresh_token: refresh }) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`ML ${r.status}: ${j.error ?? ""} ${String(j.message ?? "").slice(0, 120)}`);
  return { acesso: j.access_token as string, renovacao: (j.refresh_token ?? refresh) as string, expira: Date.now() + Number(j.expires_in ?? 21600) * 1000 };
}
// TikTok Shop: mesmo pedido que o Lucro ao vivo usa; access_token_expire_in vem como data (segundos desde 1970)
async function novoTikTok(refresh: string, appKey: string) {
  const segr = Deno.env.get(`TIKTOK_SECRET_${appKey}`) ?? (appKey === TT_PADRAO ? (Deno.env.get("TIKTOK_APP_SECRET") ?? "") : "");
  if (!segr) throw new Error("TikTok: segredo do app nao encontrado");
  const r = await fetch("https://auth.tiktok-shops.com/api/v2/token/refresh?" + new URLSearchParams({ app_key: appKey, app_secret: segr, refresh_token: refresh, grant_type: "refresh_token" }));
  const t: any = await r.json().catch(() => ({}));
  if (!r.ok || (t.code ?? 0) !== 0 || !t.data?.access_token) throw new Error(`TikTok ${r.status}: ${t.code ?? ""} ${String(t.message ?? "").slice(0, 120)}`);
  const d = t.data;
  return { acesso: d.access_token as string, renovacao: (d.refresh_token ?? refresh) as string, expira: Number(d.access_token_expire_in) * 1000 };
}
// body: { margem_min?: number, margem_tiktok_h?: number, so_loja?: string (id), simular?: boolean }
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const margem = Math.min(Math.max(Number(p.margem_min ?? 90), 10), 180) * 60_000;
    const margemTT = Math.min(Math.max(Number(p.margem_tiktok_h ?? 12), 1), 96) * 3_600_000;
    let q = db.from("lojas").select("id, nome, marketplace").in("marketplace", ["shopee", "mercado_livre", "tiktok_shop"]);
    if (p.so_loja) q = q.eq("id", String(p.so_loja));
    const { data: lojas, error: e1 } = await q;
    if (e1) return resp({ ok: false, erro: limpa(e1.message) });
    const saida: any[] = [];
    for (const l of lojas ?? []) {
      try {
        const { data: c, error: e2 } = await db.from("credenciais_lojas").select("token_renovacao, expira_em, dados_extras").eq("loja_id", l.id).maybeSingle();
        if (e2 || !c?.token_renovacao) { saida.push({ loja: l.nome, mp: l.marketplace, acao: "sem credencial" }); continue; }
        const resta = new Date(c.expira_em).getTime() - Date.now();
        const lim = l.marketplace === "tiktok_shop" ? margemTT : margem;
        if (resta > lim) { saida.push({ loja: l.nome, mp: l.marketplace, acao: "ok", resta_min: Math.round(resta / 60000) }); continue; }
        if (p.simular) { saida.push({ loja: l.nome, mp: l.marketplace, acao: "renovaria", resta_min: Math.round(resta / 60000) }); continue; }
        const t = l.marketplace === "shopee" ? await novoShopee(c.token_renovacao, String((c.dados_extras as any)?.shop_id ?? ""))
          : l.marketplace === "tiktok_shop" ? await novoTikTok(c.token_renovacao, String((c.dados_extras as any)?.app_key ?? TT_PADRAO))
          : await novoML(c.token_renovacao);
        // so grava se ninguem renovou nesse meio tempo (evita sobrescrever um refresh token mais novo); tenta 2 vezes para nunca perder o refresh token novo
        let up: any = null, e3: any = null;
        for (let i = 0; i < 2; i++) {
          const r = await db.from("credenciais_lojas").update({ token_acesso: t.acesso, token_renovacao: t.renovacao, expira_em: new Date(t.expira).toISOString(), atualizado_em: new Date().toISOString() }).eq("loja_id", l.id).eq("token_renovacao", c.token_renovacao).select("loja_id");
          up = r.data; e3 = r.error; if (!e3) break;
        }
        if (e3) { saida.push({ loja: l.nome, mp: l.marketplace, acao: "erro ao gravar", erro: limpa(e3.message) }); continue; }
        saida.push({ loja: l.nome, mp: l.marketplace, acao: up?.length ? "renovado" : "outro processo renovou", vale_min: Math.round((t.expira - Date.now()) / 60000) });
      } catch (e) { saida.push({ loja: l.nome, mp: l.marketplace, acao: "falhou", erro: limpa(e instanceof Error ? e.message : String(e)) }); }
    }
    return resp({ ok: !saida.some((s) => s.acao === "falhou" || s.acao === "erro ao gravar"), lojas: saida });
  } catch (e) { return resp({ ok: false, erro: limpa(e instanceof Error ? e.message : String(e)) }); }
});
