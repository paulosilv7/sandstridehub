// Gerente de Vendas: muda preço no Mercado Livre SÓ depois do "Aprovar" de um sócio (etapa 5).
// Sócio (JWT): { id } = sugestão aberta do tipo preco_ml; o que fazer está em esc_sugestoes.dados.acoes, nunca no corpo do pedido.
// Banco (x-fin-token): { ver: { loja_id, item } } só lê as promoções disponíveis.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { ML_API, tokenML } from "../_shared/ml.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
async function ml(loja: string) {
  const tk = await tokenML(db, loja);
  if (!tk) throw new Error("a conexão com o Mercado Livre precisa ser refeita");
  return async (metodo: string, caminho: string, corpo?: unknown): Promise<any> => {
    const r = await fetch(ML_API + caminho, { method: metodo, headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Mercado Livre ${r.status}: ${String(j.message ?? j.error ?? "").slice(0, 160)}`);
    return j;
  };
}
const promos = (g: any, item: string) => g("GET", `/seller-promotions/items/${item}?app_version=v2`) as Promise<any[]>;

// uma ação: { loja_id, item, preco, reativar? } deixa o anúncio no preço combinado (ou menor por campanha do ML), nunca abaixo
async function aplicar(a: any) {
  const g = await ml(a.loja_id), alvo = Number(a.preco);
  if (!(alvo > 0)) throw new Error("preço inválido");
  const it = await g("GET", `/items/${a.item}`);
  if (it.status !== "active" && !(a.reativar && it.status === "paused")) throw new Error(`o anúncio está ${it.status === "paused" ? "pausado" : it.status}`);
  const lista = await promos(g, a.item);
  const ativa = lista.filter((p) => p.status === "started" && Number(p.price) > 0).map((p) => Number(p.price));
  if (ativa.length && Math.min(...ativa) <= alvo + 0.5) throw new Error(`já está em R$ ${Math.min(...ativa).toFixed(2)}`);
  // prefere a campanha do próprio ML perto do preço (ele paga parte); senão, desconto nosso de 14 dias
  const smart = lista.find((p) => p.status === "candidate" && p.type === "SMART" && p.ref_id && Math.abs(Number(p.price) - alvo) <= 1.5);
  const dia = (n: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(Date.now() + n * 864e5) + "T00:00:00";
  // avisa o alerta de preço que a queda é de propósito, senão ele pausa o anúncio
  const marca = await db.from("lucro_preco_intencional").insert({ loja_id: a.loja_id, anuncio_id: a.item, ate: new Date(Date.now() + 14 * 864e5).toISOString(), motivo: "preço aprovado no Escritório", criado_por: a.quem });
  if (marca.error) throw new Error("não consegui avisar o alerta de preço, nada foi mudado");
  if (it.status === "paused") await g("PUT", `/items/${a.item}`, { status: "active" });
  try {
    await g("POST", `/seller-promotions/items/${a.item}?app_version=v2`, smart
      ? { promotion_id: smart.id, promotion_type: "SMART", offer_id: smart.ref_id }
      : { promotion_type: "PRICE_DISCOUNT", deal_price: alvo, start_date: dia(0), finish_date: dia(13) });
  } catch (e) {
    if (it.status === "paused") await g("PUT", `/items/${a.item}`, { status: "paused" }).catch(() => {}); // não deixa no ar com o preço cheio
    throw e;
  }
  await dorme(4000);
  const lido = (await promos(g, a.item)).filter((p) => (p.status === "started" || p.status === "pending") && Number(p.price) > 0);
  const agora = lido.length ? Math.min(...lido.map((p) => Number(p.price))) : null;
  return { item: a.item, pedido: alvo, ficou: agora, confirmado: agora !== null && agora <= alvo + 1.5 };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b: any = await req.json().catch(() => ({}));
    if (req.headers.get("x-fin-token")) {
      if (req.headers.get("x-fin-token") !== await segredo()) return resp({ ok: false }, 401);
      const g = await ml(b.ver.loja_id);
      return resp({ ok: true, promos: await promos(g, b.ver.item) });
    }
    const auth = req.headers.get("Authorization") ?? "";
    const eu = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false }, global: { headers: { Authorization: auth } } });
    const [{ data: u }, { data: admin }] = await Promise.all([eu.auth.getUser(auth.replace(/^Bearer\s+/i, "")), eu.rpc("eh_admin")]);
    if (!u?.user || admin !== true) return resp({ erro: "Só os sócios aprovam mudança de preço." }, 403);
    // reserva a sugestão antes de agir, para dois cliques não aplicarem duas vezes
    const { data: s } = await db.from("esc_sugestoes").update({ status: "aprovada", decidida_em: new Date().toISOString(), decidida_por: u.user.id })
      .eq("id", Number(b.id)).eq("tipo", "preco_ml").eq("status", "aberta").select("id, dados").maybeSingle();
    if (!s) return resp({ erro: "Esta sugestão já foi decidida." }, 409);
    const feitos: any[] = [];
    for (const a of (s.dados as any)?.acoes ?? []) {
      try { feitos.push(await aplicar({ ...a, quem: u.user.id })); } catch (e) { feitos.push({ item: a.item, erro: (e as Error).message }); }
    }
    const certos = feitos.filter((f) => f.confirmado).length;
    const resumo = feitos.map((f) => f.erro ? `${f.item}: ${f.erro}` : f.confirmado ? `${f.item}: ficou R$ ${Number(f.ficou).toFixed(2)}` : `${f.item}: enviado, o ML ainda não confirmou`).join(" · ");
    // nada foi enviado: volta a ficar aberta para tentar de novo
    const nada = feitos.every((f) => f.erro);
    await db.from("esc_sugestoes").update(nada ? { status: "aberta", decidida_em: null, decidida_por: null, motivo: resumo.slice(0, 500) } : { motivo: resumo.slice(0, 500), dados: { ...(s.dados as any), feitos } }).eq("id", s.id);
    await db.from("diagnosticos").insert({ origem: "gerente-preco", mensagem: `sugestão ${s.id}: ${resumo}`.slice(0, 1500) });
    return resp({ ok: certos === feitos.length, resumo, feitos, nada }, 200);
  } catch (e) {
    console.error("gerente-preco", e);
    return resp({ erro: "Não consegui aplicar agora.", detalhe: String((e as Error).message).slice(0, 200) }, 500);
  }
});
