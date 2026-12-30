// Gerente de Vendas: renova desconto que está acabando no ML e no TikTok. ESCREVE NA LOJA, só com aprovação do Paulo.
// Cria outro igual que começa quando o atual termina, sem mexer no atual. Chamada pelo banco (x-fin-token).
// Corpo: { loja_id, desconto, itens: [ids], novo?, confirmar }. "novo" = desconto já criado, para acrescentar o resto. Sem confirmar: só leitura.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { tts } from "../_shared/tiktok.ts";
const ML = "https://api.mercadolibre.com/seller-promotions";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}

async function tiktok(cr: any, b: any, pedidos: string[]) {
  const ex: any = cr.dados_extras ?? {}, k = ex.app_key;
  const cred = { token: cr.token_acesso, cipher: ex.shop_cipher, k, s: Deno.env.get(`TIKTOK_SECRET_${k}`) ?? Deno.env.get("TIKTOK_APP_SECRET") ?? "" };
  const base = "/promotion/202309/activities";
  const velho: any = await tts("GET", `${base}/${b.desconto}`, cred, {});
  if (b.confirmar !== true) return { feito: false, atual: velho };
  if (velho.status !== "ONGOING" || velho.activity_type !== "FIXED_PRICE" || velho.product_level !== "PRODUCT") throw new Error("tipo de desconto ainda não tratado");
  const esc = (velho.products ?? []).filter((p: any) => pedidos.includes(String(p.id)));
  if (!esc.length || esc.length !== pedidos.length) throw new Error("algum anúncio pedido não está neste desconto");
  if (esc.some((p: any) => !(Number(p.activity_price?.amount) > 0))) throw new Error("preço vazio");
  const inicio = Number(velho.end_time) + 1, fim = inicio + (Number(velho.end_time) - Number(velho.begin_time));
  const id = b.novo ? String(b.novo) : String(((await tts("POST", base, cred, {}, { title: `${velho.title} 2027`.slice(0, 50), activity_type: "FIXED_PRICE", product_level: "PRODUCT", begin_time: inicio, end_time: fim })) as any).activity_id);
  try {
    await tts("PUT", `${base}/${id}/products`, cred, {}, { activity_id: id, products: esc.map((p: any) => ({ id: p.id, activity_price_amount: p.activity_price.amount, quantity_limit: p.quantity_limit ?? -1, quantity_per_user: p.quantity_per_user ?? -1 })) });
    await dorme(3000);
    const lido: any = await tts("GET", `${base}/${id}`, cred, {});
    for (const p of esc) {
      const n = (lido.products ?? []).find((x: any) => String(x.id) === String(p.id));
      if (!n || Number(n.activity_price?.amount) !== Number(p.activity_price.amount)) throw new Error(`anúncio ${p.id} não ficou igual`);
    }
    return { feito: true, novo: id, lido };
  } catch (e) {
    const desfeito = b.novo ? false : await tts("POST", `${base}/${id}/deactivate`, cred, {}).then(() => true).catch(() => false);
    throw new Error(`${(e as Error).message} [novo ${id}, desfeito: ${desfeito}]`);
  }
}

async function ml(cr: any, b: any, pedidos: string[]) {
  const q = "promotion_type=SELLER_CAMPAIGN&app_version=v2";
  const ch = async (metodo: string, u: string, corpo?: unknown) => {
    const r = await fetch(`${ML}/${u}`, { method: metodo, headers: { Authorization: `Bearer ${cr.token_acesso}`, "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
    const j: any = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`ML ${r.status} ${metodo} ${u.split("?")[0]}: ${JSON.stringify(j).slice(0, 300)}`);
    return j;
  };
  const velho = await ch("GET", `promotions/${b.desconto}?${q}`);
  const itens: any[] = (await ch("GET", `promotions/${b.desconto}/items?${q}&status=started&limit=50`)).results ?? [];
  if (b.confirmar !== true) return { feito: false, atual: velho, itens };
  const esc = itens.filter((i) => pedidos.includes(String(i.id)));
  if (!esc.length || esc.length !== pedidos.length) throw new Error("algum anúncio pedido não está nesta campanha");
  if (velho.status !== "started" || esc.some((i) => !(Number(i.price) > 0))) throw new Error("campanha parada ou preço vazio");
  // datas do ML são no horário do Brasil: o novo começa no dia seguinte e dura os mesmos dias
  const dia = (t: number) => new Date(t).toISOString().slice(0, 10);
  const i0 = Date.parse(esc[0].start_date + "Z"), f0 = Date.parse(esc[0].end_date + "Z");
  const inicio = dia(f0 + 1000), fim = dia(f0 + (f0 - i0));
  const id = b.novo ? String(b.novo) : String((await ch("POST", `promotions?app_version=v2`, { promotion_type: "SELLER_CAMPAIGN", name: `${velho.name} 2027`, sub_type: velho.sub_type, start_date: `${inicio}T00:00:00`, finish_date: `${fim}T00:00:00` })).id);
  const erros: string[] = [];
  for (const it of esc) {
    try { await ch("POST", `items/${it.id}?app_version=v2`, { promotion_id: id, promotion_type: "SELLER_CAMPAIGN", deal_price: it.price, ...(it.top_deal_price ? { top_deal_price: it.top_deal_price } : {}) }); }
    catch (e) { erros.push((e as Error).message); }
    await dorme(400);
  }
  if (erros.length === esc.length) {
    const desfeito = b.novo ? false : await ch("DELETE", `promotions/${id}?${q}`).then(() => true).catch(() => false);
    throw new Error(`${erros[0]} [novo ${id}, desfeito: ${desfeito}]`);
  }
  await dorme(4000);
  const campanha = await ch("GET", `promotions/${id}?${q}`);
  const lidos: any[] = [];
  for (const it of esc) {
    const n = ((await ch("GET", `items/${it.id}?app_version=v2`)) as any[]).find((p) => String(p.id) === id);
    lidos.push({ id: it.id, preco_antes: it.price, preco_novo: n?.price ?? null, status: n?.status ?? null, inicio: n?.start_date, fim: n?.finish_date });
  }
  return { feito: true, novo: id, campanha, itens: lidos, erros };
}

Deno.serve(async (req) => {
  if (req.headers.get("x-fin-token") !== await segredo()) return resp({ ok: false }, 401);
  const b: any = await req.json().catch(() => ({}));
  try {
    const { data: loja } = await db.from("lojas").select("id, marketplace").eq("id", b.loja_id ?? "").maybeSingle();
    // a credencial é mantida em dia pelas outras rotinas; aqui só usa
    const { data: cr } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", loja?.id ?? "").maybeSingle();
    if (!cr || new Date(cr.expira_em).getTime() < Date.now() + 120_000) throw new Error("credencial vencida, tente em alguns minutos");
    const pedidos = [...new Set<string>((b.itens ?? []).map(String))];
    if (loja?.marketplace === "tiktok_shop") return resp({ ok: true, renovacao: await tiktok(cr, b, pedidos) });
    if (loja?.marketplace === "mercado_livre") return resp({ ok: true, renovacao: await ml(cr, b, pedidos) });
    throw new Error("loja inválida");
  } catch (e) { return resp({ ok: false, renovacao: null, erro: (e as Error).message.slice(0, 600) }); }
});
