// Gerente de Vendas: renova um desconto da Shopee que está acabando. ESCREVE NA LOJA, só com aprovação do Paulo.
// A Shopee não deixa esticar um desconto: cria outro igual que começa 1 segundo depois do fim do atual, sem mexer no atual.
// Chamada pelo banco (x-fin-token). Corpo: { loja_id, desconto, itens: [ids], dias, confirmar }. Sem confirmar: só mostra o que faria.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { credShopee, spGet, spPost, type CredShopee } from "../_shared/shopee.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ler(c: CredShopee, id: string) {
  let cab: any = null; const itens: any[] = [];
  for (let p = 1; p <= 20; p++) {
    const d: any = await spGet("/api/v2/discount/get_discount", c, { discount_id: id, page_no: String(p), page_size: "100" });
    cab ??= d; itens.push(...(d.item_list ?? []));
    if (!d.more) break;
  }
  return { nome: String(cab.discount_name ?? ""), status: String(cab.status ?? ""), inicio: Number(cab.start_time), fim: Number(cab.end_time), itens };
}
// preço de cada variação (ou do anúncio sem variação), para copiar e depois conferir
const precos = (it: any): Record<string, number> => (it.model_list ?? []).length
  ? Object.fromEntries(it.model_list.map((m: any) => [String(m.model_id), Number(m.model_promotion_price)]))
  : { unico: Number(it.item_promotion_price) };
const resumo = (it: any) => {
  const p = Object.values(precos(it)), ms = it.model_list ?? [];
  return { item: String(it.item_id), nome: it.item_name, variacoes: ms.length, preco_min: Math.min(...p), preco_max: Math.max(...p), limite_por_cliente: it.purchase_limit ?? 0,
    estoque_reservado: ms.length ? ms.reduce((s: number, m: any) => s + Number(m.model_promotion_stock ?? 0), 0) : Number(it.item_promotion_stock ?? 0) };
};

Deno.serve(async (req) => {
  if (req.headers.get("x-fin-token") !== await segredo()) return resp({ ok: false }, 401);
  const b: any = await req.json().catch(() => ({}));
  try {
    const { data: loja } = await db.from("lojas").select("id, apelido, marketplace").eq("id", b.loja_id ?? "").maybeSingle();
    if (loja?.marketplace !== "shopee") throw new Error("só Shopee por enquanto");
    const c = await credShopee(db, loja.id);
    if (!c) throw new Error("conexão precisa ser refeita");
    const velho = await ler(c, String(b.desconto));
    if (velho.status !== "ongoing") throw new Error(`o desconto está ${velho.status}`);
    const pedidos = new Set((b.itens ?? []).map(String));
    const escolhidos = velho.itens.filter((i) => pedidos.has(String(i.item_id)));
    const dias = Number(b.dias ?? 0) || Math.round((velho.fim - velho.inicio) / 86400);
    const inicio = velho.fim + 1, fim = inicio + Math.min(dias * 86400, 180 * 86400 - 60);
    const plano = { loja: loja.apelido, nome: velho.nome, atual: { inicio: velho.inicio, fim: velho.fim }, novo: { inicio, fim }, no_desconto: velho.itens.map(resumo) };
    if (b.confirmar !== true) return resp({ ok: true, feito: false, plano });

    if (!escolhidos.length || escolhidos.length !== pedidos.size) throw new Error("algum anúncio pedido não está neste desconto");
    for (const it of escolhidos) if (Object.values(precos(it)).some((p) => !(p > 0))) throw new Error(`preço vazio no anúncio ${it.item_id}`);
    // não cria duas vezes
    const prox: any = await spGet("/api/v2/discount/get_discount_list", c, { discount_status: "upcoming", page_no: "1", page_size: "100" });
    for (const d of prox.discount_list ?? []) {
      const ja = (await ler(c, String(d.discount_id))).itens.find((i) => pedidos.has(String(i.item_id)));
      if (ja) throw new Error(`o anúncio ${ja.item_id} já está em um desconto agendado (${d.discount_name})`);
    }
    const novo: any = await spPost("/api/v2/discount/add_discount", c, { discount_name: velho.nome.slice(0, 25), start_time: inicio, end_time: fim });
    const id = String(novo.discount_id);
    try {
      const r: any = await spPost("/api/v2/discount/add_discount_item", c, { discount_id: Number(id), item_list: escolhidos.map((it) => ({
        item_id: it.item_id, purchase_limit: it.purchase_limit ?? 0,
        ...((it.model_list ?? []).length ? { model_list: it.model_list.map((m: any) => ({ model_id: m.model_id, model_promotion_price: Number(m.model_promotion_price) })) } : { item_promotion_price: Number(it.item_promotion_price) }),
      })) });
      if ((r.error_list ?? []).length) throw new Error("recusado: " + JSON.stringify(r.error_list).slice(0, 400));
      await dorme(2500);
      const lido = await ler(c, id);
      for (const it of escolhidos) {
        const n = lido.itens.find((x) => String(x.item_id) === String(it.item_id));
        if (!n) throw new Error(`o anúncio ${it.item_id} não apareceu no desconto novo`);
        const a = precos(it), z = precos(n);
        if (Object.keys(a).some((k) => a[k] !== z[k])) throw new Error(`preço diferente no anúncio ${it.item_id}`);
      }
      return resp({ ok: true, feito: true, loja: loja.apelido, desconto_novo: id, status: lido.status, inicio: lido.inicio, fim: lido.fim, itens: lido.itens.map(resumo) });
    } catch (e) {
      // desfaz só o que esta chamada criou; ele ainda não começou
      const desfeito = await spPost("/api/v2/discount/delete_discount", c, { discount_id: Number(id) }).then(() => true).catch(() => false);
      return resp({ ok: false, erro: (e as Error).message, desconto_novo: id, desfeito });
    }
  } catch (e) { return resp({ ok: false, erro: (e as Error).message.slice(0, 400) }); }
});
