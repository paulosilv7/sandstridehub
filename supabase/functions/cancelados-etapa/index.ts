// Cancelados: descobre em que etapa o envio estava quando o pedido cancelou e ACOMPANHA até abater (somente leitura nos marketplaces).
// Shopee: retirada pela transportadora. Mercado Livre: histórico do envio. TikTok Shop: campo rts_time (envio organizado = etiqueta gerada) e motivo do cancelamento.
// Guarda também a data em que o ENVIO foi cancelado (critério do UpSeller 'Problema de Retirada': cancelado recente).
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const API = "https://api.mercadolibre.com";
const CLIENT_ID = Deno.env.get("ML_CLIENT_ID") ?? "7039466443806040";
const CLIENT_SECRET = Deno.env.get("ML_CLIENT_SECRET") ?? "";
const TT_PADRAO = "6lo1ttda2b1bf";
const PARTNER_ID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-lucro-token", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

async function tokenDaLoja(lojaId: string): Promise<string | null> {
  const ler = () => supabase.from("credenciais_lojas").select("token_acesso, token_renovacao, expira_em").eq("loja_id", lojaId).maybeSingle();
  const { data: cred } = await ler();
  if (!cred) return null;
  const valido = (c: any) => c?.expira_em && new Date(c.expira_em).getTime() - Date.now() > 60_000;
  if (valido(cred)) return cred.token_acesso;
  if (!cred.token_renovacao) return null;
  const r = await fetch(`${API}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ grant_type: "refresh_token", client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: cred.token_renovacao }) });
  const t: any = await r.json().catch(() => ({}));
  if (!r.ok) { const { data: outra } = await ler(); return valido(outra) ? outra!.token_acesso : null; }
  await supabase.from("credenciais_lojas").update({ token_acesso: t.access_token, token_renovacao: t.refresh_token ?? cred.token_renovacao, expira_em: new Date(Date.now() + (t.expires_in ?? 21600) * 1000).toISOString(), atualizado_em: new Date().toISOString() }).eq("loja_id", lojaId);
  return t.access_token;
}

async function autorizado(req: Request): Promise<boolean> {
  const chave = req.headers.get("x-lucro-token");
  if (chave) { const { data } = await supabase.rpc("lucro_token_ok", { p: chave }); return data === true; }
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return false;
  const { data: u, error } = await supabase.auth.getUser(jwt);
  if (error || !u?.user) return false;
  const { data: eq } = await supabase.from("equipe").select("papel").eq("usuario_id", u.user.id).maybeSingle();
  return eq?.papel === "admin";
}

const POSTADO_SUB = ["dropped_off", "picked_up", "in_hub", "in_packing_list", "out_for_delivery"];
function classifica(h: any[]): { etapa: string; impressoEm: string | null; canceladoEm: string | null } {
  let impressoEm: string | null = null, canceladoEm: string | null = null, postado = false, entregue = false;
  for (const x of h) {
    const st = String(x?.status ?? ""), sb = String(x?.substatus ?? "");
    if (st === "ready_to_ship" && sb === "printed" && !impressoEm) impressoEm = x?.date ?? null;
    if (st === "cancelled" && x?.date) canceladoEm = x.date;
    if (["delivered", "returned"].includes(st)) entregue = true;
    if (["shipped", "not_delivered"].includes(st) || (st === "ready_to_ship" && POSTADO_SUB.includes(sb))) postado = true;
  }
  if (entregue) return { etapa: "entregue", impressoEm, canceladoEm };
  if (postado) return { etapa: "postado", impressoEm, canceladoEm };
  if (impressoEm) return { etapa: "impresso", impressoEm, canceladoEm };
  return { etapa: "nao_impresso", impressoEm: null, canceladoEm };
}

async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
// TikTok: lote de ate 50 pedidos de uma loja. Retorna Map(pedido_externo -> {etapa, impressoEm, canceladoEm}) ou null se falhar.
async function tiktokLote(lojaId: string, ids: string[]): Promise<Map<string, any> | null> {
  const { data: cred } = await supabase.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", lojaId).maybeSingle();
  if (!cred || !cred.expira_em || new Date(cred.expira_em).getTime() - Date.now() < 120_000) return null;
  const x = cred.dados_extras as any; const k = x?.app_key ?? TT_PADRAO;
  const sec = Deno.env.get(`TIKTOK_SECRET_${k}`) ?? (k === TT_PADRAO ? (Deno.env.get("TIKTOK_APP_SECRET") ?? "") : "");
  if (!sec || !x?.shop_cipher) return null;
  const caminho = "/order/202309/orders";
  const q: Record<string, string> = { app_key: k, timestamp: String(Math.floor(Date.now() / 1000)), shop_cipher: x.shop_cipher, ids: ids.join(",") };
  q.sign = await hmac(sec, sec + caminho + Object.keys(q).sort().map((i) => i + q[i]).join("") + sec);
  const r = await fetch(`https://open-api.tiktokglobalshop.com${caminho}?${new URLSearchParams(q)}`, { headers: { "x-tts-access-token": cred.token_acesso, "Content-Type": "application/json" } });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || (j.code ?? 0) !== 0) return null;
  const m = new Map<string, any>();
  const iso = (t: any) => (t ? new Date(Number(t) * 1000).toISOString() : null);
  for (const o of j.data?.orders ?? []) {
    const rts = iso(o.rts_time), canc = iso(o.cancel_time);
    const motivo = String(o.cancel_reason ?? "").toLowerCase();
    // pacote que chegou a circular e falhou na entrega volta como devolução: nao abater
    const saiu = !!rts && /entregar o pacote|n[aã]o foi poss[ií]vel entregar|devolvid|returned|delivery fail/.test(motivo);
    m.set(String(o.id), { etapa: saiu ? "postado" : (rts && o.tracking_number ? "impresso" : "nao_impresso"), impressoEm: rts, canceladoEm: canc });
  }
  return m;
}

async function publica(path: string, corpo: any) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(KEY, `${PARTNER_ID}${path}${ts}`);
  const r = await fetch(`${HOST}${path}?` + new URLSearchParams({ partner_id: PARTNER_ID, timestamp: String(ts), sign }), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...corpo, partner_id: Number(PARTNER_ID) }) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`Shopee ${r.status} ${path}: ${j.error ?? ""} ${String(j.message ?? "").slice(0, 160)}`);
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
async function credShopee(lojaId: string): Promise<{ token: string; shopId: string } | null> {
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

// Shopee: o que interessa e se o pacote foi para a transportadora (pickup_done_time / situacao do pacote).
// Quem saiu volta como devolucao para o galpao (nao abater). Quem nao saiu fica 'sem_dado' (a Shopee nao informa a etiqueta).
const SP_SAIU = ["LOGISTICS_PICKUP_DONE", "LOGISTICS_DELIVERY_DONE", "LOGISTICS_DELIVERY_FAILED", "LOGISTICS_LOST"];
async function shopeeLote(lojaId: string, ids: string[]): Promise<Map<string, string> | null> {
  const c = await credShopee(lojaId);
  if (!c) return null;
  const r = await chamar("/api/v2/order/get_order_detail", c.token, c.shopId, { order_sn_list: ids.join(","), response_optional_fields: "package_list,pickup_done_time" });
  const m = new Map<string, string>();
  for (const o of r.order_list ?? []) {
    const pac: string[] = (o.package_list ?? []).map((p: any) => String(p.logistics_status ?? ""));
    const saiu = Number(o.pickup_done_time ?? 0) > 0 || pac.some((x) => SP_SAIU.includes(x));
    m.set(String(o.order_sn), saiu ? "postado" : "sem_dado");
  }
  return m;
}

async function trabalhar(limite: number) {
  const dezMin = new Date(Date.now() - 10 * 60_000).toISOString();
  const quinzeDias = new Date(Date.now() - 15 * 864e5).toISOString();
  const { data: pend, error: erroPend } = await supabase.from("cancelados_conferencia")
    .select("pedido_id, lucro_pedidos!inner(loja_id, pedido_externo, dados, lojas!inner(marketplace))")
    .or(`etapa.is.null,and(etapa.in.(impresso,nao_impresso,sem_dado),conferido_em.is.null,etapa_conferida_em.lt.${dezMin},detectado_em.gt.${quinzeDias})`)
    .order("etapa_conferida_em", { ascending: true, nullsFirst: true }).limit(limite);
  if (erroPend) throw new Error("consulta: " + erroPend.message);
  const lista = (pend ?? []) as any[];
  let ok = 0, falhas = 0, semDado = 0;
  const tokens = new Map<string, string | null>();
  const marcaId = async (pedidoId: string, etapa: string, impressoEm: string | null, canceladoEm: string | null = null) => {
    await supabase.from("cancelados_conferencia").update({ etapa, impresso_em: impressoEm, envio_cancelado_em: canceladoEm, etapa_conferida_em: new Date().toISOString() }).eq("pedido_id", pedidoId);
  };
  // TikTok em lote, por loja
  const tt = lista.filter((c) => c.lucro_pedidos?.lojas?.marketplace === "tiktok_shop");
  const porLoja = new Map<string, any[]>();
  for (const c of tt) { const l = c.lucro_pedidos.loja_id; porLoja.set(l, [...(porLoja.get(l) ?? []), c]); }
  for (const [lojaId, cs] of porLoja) {
    for (let i = 0; i < cs.length; i += 50) {
      const parte = cs.slice(i, i + 50);
      let res: Map<string, any> | null = null;
      try { res = await tiktokLote(lojaId, parte.map((c) => String(c.lucro_pedidos.pedido_externo))); } catch { res = null; }
      if (!res) { falhas += parte.length; continue; }
      for (const c of parte) {
        const d = res.get(String(c.lucro_pedidos.pedido_externo));
        if (!d) { falhas++; continue; }
        await marcaId(c.pedido_id, d.etapa, d.impressoEm, d.canceladoEm); ok++;
      }
    }
  }
  // Shopee em lote, por loja
  const spLoja = new Map<string, any[]>();
  for (const c of lista.filter((x) => x.lucro_pedidos?.lojas?.marketplace === "shopee")) { const l = c.lucro_pedidos.loja_id; spLoja.set(l, [...(spLoja.get(l) ?? []), c]); }
  for (const [lojaId, cs] of spLoja) {
    for (let i = 0; i < cs.length; i += 50) {
      const parte = cs.slice(i, i + 50);
      let res: Map<string, string> | null = null;
      try { res = await shopeeLote(lojaId, parte.map((c) => String(c.lucro_pedidos.pedido_externo))); } catch { res = null; }
      if (!res) { falhas += parte.length; continue; }
      for (const c of parte) {
        const etapa = res.get(String(c.lucro_pedidos.pedido_externo));
        if (!etapa) { falhas++; continue; }
        await marcaId(c.pedido_id, etapa, null); if (etapa === "sem_dado") semDado++; else ok++;
      }
    }
  }
  const fila = lista.filter((c) => !["tiktok_shop", "shopee"].includes(c.lucro_pedidos?.lojas?.marketplace));
  async function um(c: any) {
    const p = c.lucro_pedidos; const mk = p?.lojas?.marketplace;
    const marca = (etapa: string, impressoEm: string | null, canceladoEm: string | null = null) => marcaId(c.pedido_id, etapa, impressoEm, canceladoEm);
    if (mk !== "mercado_livre") { await marca("sem_dado", null); semDado++; return; }
    const envioId = p?.dados?.envio_id;
    if (!envioId) { await marca("nao_impresso", null); ok++; return; }
    if (!tokens.has(p.loja_id)) tokens.set(p.loja_id, await tokenDaLoja(p.loja_id));
    const tk = tokens.get(p.loja_id);
    if (!tk) { falhas++; return; }
    const r = await fetch(`${API}/shipments/${envioId}/history`, { headers: { Authorization: `Bearer ${tk}`, Accept: "application/json", "x-format-new": "true" } });
    const corpo: any = await r.json().catch(() => null);
    if (!r.ok) { if (r.status === 404) { await marca("nao_impresso", null); ok++; } else falhas++; return; }
    const h = Array.isArray(corpo) ? corpo : (corpo?.results ?? corpo?.history ?? []);
    if (!Array.isArray(h) || !h.length) { falhas++; return; }
    const c2 = classifica(h);
    await marca(c2.etapa, c2.impressoEm, c2.canceladoEm); ok++;
  }
  await Promise.all(Array.from({ length: 4 }, async () => { while (fila.length) { const c = fila.shift(); try { await um(c); } catch { falhas++; } } }));
  return { lidos: lista.length, ok, sem_dado: semDado, falhas };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  if (!(await autorizado(req))) return resp({ ok: false, erro: "Sem acesso." }, 403);
  try {
    const corpo: any = await req.json().catch(() => ({}));
    const limite = Math.min(Math.max(Number(corpo.limite ?? 60), 1), 150);
    return resp({ ...(await trabalhar(limite)), ok: true });
  } catch (e) { console.error("cancelados-etapa", (e as Error).message); return resp({ ok: false, erro: (e as Error).message.slice(0, 200) }, 500); }
});
