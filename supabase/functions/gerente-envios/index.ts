// Gerente de Operação: o que ainda não saiu em cada loja e até quando precisa sair, lido no marketplace. SÓ LEITURA.
// Chamada pelo banco (x-fin-token). Corpo: { loja_id }. Guarda em esc_envios; pedido que já saiu não é lido de novo.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { credShopee, spGet } from "../_shared/shopee.ts";
import { tts } from "../_shared/tiktok.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
const JA_SAIU = ["dropped_off", "picked_up", "in_hub", "in_packing_list", "out_for_delivery", "in_warehouse"];
const situacao = (st: string, sb: string) => st === "cancelled" ? "cancelado"
  : st === "pending" || sb === "buffered" ? "agendado"
  : ["ready_to_ship", "handling"].includes(st) && !JA_SAIU.includes(sb) ? "falta" : "saiu";

const ABERTO: Record<string, string[]> = { shopee: ["READY_TO_SHIP", "PROCESSED", "RETRY_SHIP"], tiktok_shop: ["AWAITING_SHIPMENT", "AWAITING_COLLECTION"] };
const data = (seg: any) => (Number(seg) > 0 ? new Date(Number(seg) * 1000).toISOString() : null);

// Shopee e TikTok: confere no marketplace cada pedido que o banco ainda acha que não saiu, com o prazo de envio
async function lerOutros(loja: { id: string; marketplace: string }) {
  const { data: fila, error } = await db.from("lucro_pedidos").select("id, pedido_externo").eq("loja_id", loja.id).is("cancelado_em", null)
    .in("status", ABERTO[loja.marketplace]).gte("dia", new Date(Date.now() - 32 * 864e5).toISOString().slice(0, 10)).limit(1000);
  if (error) throw new Error(error.message);
  const ids = new Map((fila ?? []).map((p: any) => [String(p.pedido_externo), p.id]));
  const lidos: { ref: string; status: string; prazo: string | null }[] = [];
  const lotes: string[][] = [];
  for (let i = 0, k = [...ids.keys()]; i < k.length; i += 50) lotes.push(k.slice(i, i + 50));
  if (lotes.length && loja.marketplace === "shopee") {
    const c = await credShopee(db, loja.id);
    if (!c) throw new Error("conexão precisa ser refeita");
    for (const l of lotes) {
      const j: any = await spGet("/api/v2/order/get_order_detail", c, { order_sn_list: l.join(","), response_optional_fields: "order_status" });
      for (const o of j.order_list ?? []) lidos.push({ ref: String(o.order_sn), status: String(o.order_status), prazo: data(o.ship_by_date) });
    }
  } else if (lotes.length) {
    const { data: cr } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", loja.id).maybeSingle();
    if (!cr || new Date(cr.expira_em).getTime() < Date.now() + 60_000) throw new Error("credencial vencida, tenta na próxima");
    const ex: any = cr.dados_extras ?? {};
    const cred = { token: cr.token_acesso, cipher: ex.shop_cipher, k: ex.app_key, s: Deno.env.get(`TIKTOK_SECRET_${ex.app_key}`) ?? Deno.env.get("TIKTOK_APP_SECRET") ?? "" };
    for (const l of lotes) {
      const j: any = await tts("GET", "/order/202309/orders", cred, { ids: l.join(",") });
      for (const o of j.orders ?? []) lidos.push({ ref: String(o.id), status: String(o.status), prazo: data(o.tts_sla_time ?? o.rts_sla_time) });
    }
  }
  const agora = new Date().toISOString();
  const linhas = lidos.filter((x) => ids.has(x.ref)).map((x) => ({ pedido_id: ids.get(x.ref), substatus: x.status, prazo: x.prazo, lido_em: agora,
    situacao: ABERTO[loja.marketplace].includes(x.status) ? "falta" : /CANCEL/.test(x.status) ? "cancelado" : x.status === "ON_HOLD" || x.status === "UNPAID" ? "agendado" : "saiu" }));
  for (let i = 0; i < linhas.length; i += 200) {
    const { error: e } = await db.from("esc_envios").upsert(linhas.slice(i, i + 200), { onConflict: "pedido_id" });
    if (e) throw new Error(e.message);
  }
  return { gerente_envios: true, lidos: ids.size, responderam: linhas.length, falta: linhas.filter((l) => l.situacao === "falta").length, sem_prazo: linhas.filter((l) => l.situacao === "falta" && !l.prazo).length };
}

Deno.serve(async (req) => {
  if (req.headers.get("x-fin-token") !== await segredo()) return resp({ ok: false }, 401);
  const b: any = await req.json().catch(() => ({}));
  try {
    const { data: loja } = await db.from("lojas").select("id, marketplace").eq("id", b.loja_id ?? "").maybeSingle();
    if (loja && loja.marketplace in ABERTO) return resp(await lerOutros(loja));
    const { data: cr } = await db.from("credenciais_lojas").select("token_acesso, expira_em").eq("loja_id", b.loja_id ?? "").maybeSingle();
    if (!cr || new Date(cr.expira_em).getTime() < Date.now() + 150_000) throw new Error("credencial vencida, tenta na próxima");
    const { data: fila, error } = await db.rpc("esc_envios_fila", { p_loja: b.loja_id, p_limite: 450 });
    if (error) throw new Error(error.message);
    const g = async (u: string) => {
      for (let t = 0; t < 3; t++) {
        const r = await fetch("https://api.mercadolibre.com/shipments/" + u, { headers: { Authorization: `Bearer ${cr.token_acesso}` } }).catch(() => null);
        if (r?.ok) return await r.json().catch(() => null);
        if (r && r.status !== 429 && r.status < 500) return null;
        await new Promise((x) => setTimeout(x, 1500 * (t + 1)));
      }
      return null;
    };
    const linhas: any[] = []; let falhas = 0;
    for (let i = 0; i < (fila ?? []).length; i += 8) {
      await Promise.all(fila.slice(i, i + 8).map(async (p: any) => {
        const s: any = await g(p.envio);
        if (!s?.status) { falhas++; return; }
        const sit = situacao(String(s.status), String(s.substatus ?? ""));
        const prazo = sit === "falta" ? p.prazo ?? (await g(p.envio + "/sla"))?.expected_date ?? null : null;
        if (sit !== p.situacao || (s.substatus ?? null) !== p.substatus || (prazo && !p.prazo)) linhas.push({ pedido_id: p.pedido_id, situacao: sit, substatus: s.substatus ?? null, prazo, lido_em: new Date().toISOString() });
      }));
    }
    for (let i = 0; i < linhas.length; i += 200) {
      const { error: e } = await db.from("esc_envios").upsert(linhas.slice(i, i + 200), { onConflict: "pedido_id" });
      if (e) throw new Error(e.message);
    }
    return resp({ gerente_envios: true, lidos: fila?.length ?? 0, mudaram: linhas.length, falhas });
  } catch (e) { return resp({ gerente_envios: false, erro: (e as Error).message.slice(0, 300) }); }
});
