// Devoluções (SOMENTE LEITURA): completa nos casos da Shopee o rastreio da devolução e o da ida (e nome/CEP quando a Shopee não os esconde),
// para a equipe e o sistema acharem o pedido de um pacote só pela etiqueta. A Shopee mascara nome e endereço do comprador ("****") para o vendedor. Não envia nada ao marketplace.
// Corpo: { limite?: number (padrão 30), teste?: true (só devolve a amostra, sem gravar) }
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
// Cliente único da Shopee: token da loja (renova quando falta pouco) e chamada assinada de leitura.
// Se a renovação falhar porque outra função renovou na frente, usa o token que ela gravou.

const SP_PARTNER = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const SP_KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const SP_HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
type CredShopee = { token: string; shopId: string };

async function credShopee(db: any, lojaId: string): Promise<CredShopee | null> {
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

async function spGet(path: string, c: CredShopee, params: Record<string, string> = {}) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(SP_KEY, `${SP_PARTNER}${path}${ts}${c.token}${c.shopId}`);
  const r = await fetch(`${SP_HOST}${path}?${new URLSearchParams({ ...params, partner_id: SP_PARTNER, timestamp: String(ts), access_token: c.token, shop_id: c.shopId, sign })}`);
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`Shopee ${path}: ${j.error ?? r.status} ${String(j.message ?? "").slice(0, 120)}`);
  return j.response ?? j;
}

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const J = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const { data: seg } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || req.headers.get("x-lucro-token") !== seg.valor) return J({ ok: false, m: "não autorizado" }, 401);
  const corpo: any = await req.json().catch(() => ({}));
  const limite = Math.min(Number(corpo.limite) || 30, 60), teste = corpo.teste === true;
  const { data: lojas } = await db.from("lojas").select("id, nome").eq("marketplace", "shopee");
  const nomeLoja = new Map((lojas ?? []).map((l: any) => [l.id, l.nome]));
  const { data: casos } = await db.from("devol_casos").select("id, loja_id, pedido, solicitacao_id, rastreios")
    .in("loja_id", [...nomeLoja.keys()]).is("comprador_lido_em", null).not("pedido", "is", null)
    .order("criado_em", { ascending: false }).limit(limite);
  const creds = new Map<string, any>(); const out: any[] = []; let gravados = 0, erros = 0;
  for (const c of casos ?? []) {
    try {
      if (!creds.has(c.loja_id)) creds.set(c.loja_id, await credShopee(db, c.loja_id));
      const cr = creds.get(c.loja_id); if (!cr) { out.push({ pedido: c.pedido, erro: "sem credencial" }); continue; }
      const ped = await spGet("/api/v2/order/get_order_detail", cr, { order_sn_list: c.pedido, response_optional_fields: "recipient_address,buyer_username,package_list" });
      const o = ped?.order_list?.[0] ?? {};
      const ra = o.recipient_address ?? {};
      let devo: any = {};
      if (c.solicitacao_id) { try { devo = await spGet("/api/v2/returns/get_return_detail", cr, { return_sn: String(c.solicitacao_id) }); } catch (_) { /* segue */ } }
      let ida: any = {};
      try { ida = await spGet("/api/v2/logistics/get_tracking_number", cr, { order_sn: c.pedido }); } catch (_) { /* segue */ }
      const rastreio = [devo?.tracking_number, devo?.return_tracking_number, ida?.tracking_number].filter(Boolean).map(String);
      const limpo = (v: any) => { const t = String(v ?? "").trim(); return t && !t.includes("*") ? t : null; };
      const nome = limpo(ra.name);
      const cepBruto = limpo(ra.zipcode); const cep = cepBruto ? cepBruto.replace(/\D/g, "") || null : null;
      const end = limpo(ra.full_address);
      if (teste) out.push({ pedido: c.pedido, nome, cep, end: end?.slice(0, 60), usuario: o.buyer_username ?? devo?.user?.username ?? null, rastreio });
      else {
        const novos = [...new Set([...(c.rastreios ?? []), ...rastreio])];
        const upd: any = { rastreios: novos, comprador_lido_em: new Date().toISOString() };
        if (nome) upd.comprador_nome = nome; if (cep) upd.comprador_cep = cep; if (end) upd.comprador_endereco = end;
        const { error } = await db.from("devol_casos").update(upd).eq("id", c.id);
        if (error) throw new Error(error.message); gravados++;
      }
    } catch (e) { erros++; out.push({ pedido: c.pedido, erro: String((e as Error).message ?? e).slice(0, 160) }); }
  }
  return J({ ok: true, lidos: (casos ?? []).length, gravados, erros, amostra: teste ? out : out.slice(0, 5) });
});
