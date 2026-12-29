// Gerente de Vendas, fase 1: foto diária de cada anúncio. SÓ LEITURA nos marketplaces.
// Uma chamada por loja, pelo agendador do banco (x-fin-token). "dia" = ontem (horário de São Paulo).
// Corpo: { loja_id, historico?: 90 (só ML: visitas passadas), amostra?: true (devolve respostas cruas) }
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { ML_API, tokenML } from "../_shared/ml.ts";
import { credShopee, spGet } from "../_shared/shopee.ts";
import { tts } from "../_shared/tiktok.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });

async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}

const diaSP = (atras: number) => new Date(Date.now() - 3 * 3600_000 - atras * 86400_000).toISOString().slice(0, 10);
const num = (v: any) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const int = (v: any) => (num(v) === null ? null : Math.round(num(v)!));
const lotes = <T>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, (i + 1) * n));
async function emParalelo<T>(a: T[], n: number, f: (x: T) => Promise<unknown>) {
  for (const l of lotes(a, n)) await Promise.all(l.map(f));
}
async function gravar(tabela: string, linhas: any[], conflito: string) {
  for (const l of lotes(linhas, 500)) {
    const { error } = await db.from(tabela).upsert(l, { onConflict: conflito });
    if (error) throw new Error(`${tabela}: ${error.message}`);
  }
}

type Coleta = { anuncios: any[]; fotos: any[]; historico: any[]; avisos: Record<string, number | string>; amostra: any };
const conta = (c: Coleta, chave: string) => { c.avisos[chave] = Number(c.avisos[chave] ?? 0) + 1; };

// ---------- Mercado Livre ----------
async function ml(lojaId: string, c: Coleta, dia: string, historico: number, sumidos: string[]) {
  const token = await tokenML(db, lojaId);
  if (!token) throw new Error("conexão precisa ser refeita");
  const g = async (p: string, h: Record<string, string> = {}): Promise<any> => {
    for (let t = 0; ; t++) {
      const r = await fetch(ML_API + p, { headers: { Authorization: `Bearer ${token}`, ...h } });
      if (r.status === 429 && t < 3) { await new Promise((ok) => setTimeout(ok, 1500 * (t + 1))); continue; }
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`${r.status} ${j.error ?? ""} ${String(j.message ?? "").slice(0, 100)}`);
      return j;
    }
  };
  const uid = (await g("/users/me")).id;
  let ids: string[] = [], rolagem = "";
  for (let p = 0; p < 40; p++) {
    const j = await g(`/users/${uid}/items/search?search_type=scan&status=active&limit=100${rolagem ? `&scroll_id=${encodeURIComponent(rolagem)}` : ""}`);
    if (!j.results?.length) break;
    ids = ids.concat(j.results); rolagem = j.scroll_id ?? "";
    if (!rolagem) break;
  }
  ids = [...new Set([...ids, ...sumidos])];

  // anúncios patrocinados: gasto do dia por anúncio
  const ads = new Map<string, any>();
  try {
    const adv = (await g("/advertising/advertisers?product_id=PADS", { "Api-Version": "1" })).advertisers?.[0]?.advertiser_id;
    for (let off = 0; adv && off < 3000; off += 100) {
      const j = await g(`/advertising/MLB/advertisers/${adv}/product_ads/ads/search?date_from=${dia}&date_to=${dia}&limit=100&offset=${off}&metrics=cost,clicks,prints,units_quantity`, { "Api-Version": "2" });
      if (off === 0) c.amostra.ads = JSON.stringify(j.results?.[0] ?? null).slice(0, 900);
      for (const a of j.results ?? []) {
        const m = a.metrics ?? a, v = ads.get(a.item_id) ?? { gasto: 0, cliques: 0, imp: 0, vendas: 0 };
        v.gasto += num(m.cost) ?? 0; v.cliques += num(m.clicks) ?? 0; v.imp += num(m.prints) ?? 0; v.vendas += num(m.units_quantity) ?? 0;
        ads.set(a.item_id, v);
      }
      if (off + 100 >= (j.paging?.total ?? 0)) break;
    }
  } catch (e) { c.avisos.ads = (e as Error).message.slice(0, 160); }

  // um por vez: o ML desligou a leitura em lote (/items?ids=) em 22/12/2026
  const itens: any[] = [];
  await emParalelo(ids, 8, async (id) => {
    try { itens.push(await g(`/items/${id}`)); } catch (_) { conta(c, "anuncio_sem_leitura"); }
  });
  const janela = Math.max(historico, 2);
  await emParalelo(itens, 8, async (it: any) => {
    let visitas: number | null = null, promos: any[] | null = null;
    try {
      const v = await g(`/items/${it.id}/visits/time_window?last=${janela}&unit=day&ending=${diaSP(0)}`);
      for (const r of v.results ?? []) {
        const d = String(r.date).slice(0, 10);
        if (d === dia) visitas = int(r.total);
        else if (historico && d < dia && d >= String(it.date_created ?? "").slice(0, 10)) c.historico.push({ loja_id: lojaId, item_id: it.id, dia: d, visitas: int(r.total) });
      }
    } catch (_) { conta(c, "sem_visitas"); }
    try { promos = ((await g(`/seller-promotions/items/${it.id}?app_version=v2`)) as any[]).filter((p) => p.status === "started"); }
    catch (_) { conta(c, "sem_promocao"); }
    const comPreco = (promos ?? []).map((p) => num(p.price)).filter((p): p is number => !!p);
    const preco = comPreco.length ? Math.min(...comPreco) : num(it.price);
    const a = ads.get(it.id);
    c.anuncios.push({ loja_id: lojaId, item_id: it.id, titulo: it.title, foto: it.thumbnail, link: it.permalink, criado_em: it.date_created?.slice(0, 10) ?? null, visto_em: dia });
    c.fotos.push({
      loja_id: lojaId, item_id: it.id, dia, status: it.status, preco, preco_cheio: num(it.original_price) ?? num(it.price),
      estoque: int(it.available_quantity), visitas, vendas_total: int(it.sold_quantity),
      promocoes: promos?.map((p) => String(p.type)) ?? null,
      ads_gasto: a ? Math.round(a.gasto * 100) / 100 : null, ads_cliques: a?.cliques ?? null, ads_impressoes: a?.imp ?? null, ads_vendas: a?.vendas ?? null,
    });
  });
}

// ---------- Shopee ----------
async function shopee(lojaId: string, c: Coleta, dia: string, sumidos: string[]) {
  const cred = await credShopee(db, lojaId);
  if (!cred) throw new Error("conexão precisa ser refeita");
  let ids: string[] = [];
  for (let off = 0, g = 0; g < 30; g++) {
    const j: any = await spGet("/api/v2/product/get_item_list", cred, { offset: String(off), page_size: "100", item_status: "NORMAL" });
    ids = ids.concat((j.item ?? []).map((x: any) => String(x.item_id)));
    if (!j.has_next_page) break;
    off = j.next_offset;
  }
  ids = [...new Set([...ids, ...sumidos])];
  for (const l of lotes(ids, 50)) {
    const item_id_list = l.join(",");
    const base: any = await spGet("/api/v2/product/get_item_base_info", cred, { item_id_list });
    const extra: any = await spGet("/api/v2/product/get_item_extra_info", cred, { item_id_list });
    const ex = new Map((extra.item_list ?? []).map((x: any) => [String(x.item_id), x]));
    await emParalelo(base.item_list ?? [], 5, async (it: any) => {
      const id = String(it.item_id);
      let precos = it.price_info ?? [], estoque = int(it.stock_info_v2?.summary_info?.total_available_stock);
      if (it.has_model) {
        try {
          const m: any = await spGet("/api/v2/product/get_model_list", cred, { item_id: id });
          precos = (m.model ?? []).flatMap((x: any) => x.price_info ?? []);
          estoque = (m.model ?? []).reduce((s: number, x: any) => s + (num(x.stock_info_v2?.summary_info?.total_available_stock) ?? 0), 0);
        } catch (_) { conta(c, "sem_variacoes"); }
      }
      const atuais = precos.map((p: any) => num(p.current_price)).filter((p: any) => !!p);
      const cheios = precos.map((p: any) => num(p.original_price)).filter((p: any) => !!p);
      const preco = atuais.length ? Math.min(...atuais) : null;
      const cheio = cheios.length ? Math.min(...cheios) : null;
      const e: any = ex.get(id) ?? {};
      c.anuncios.push({ loja_id: lojaId, item_id: id, titulo: it.item_name, foto: it.image?.image_url_list?.[0] ?? null, link: `https://shopee.com.br/product/${cred.shopId}/${id}`, criado_em: it.create_time ? new Date(it.create_time * 1000).toISOString().slice(0, 10) : null, visto_em: dia });
      c.fotos.push({ loja_id: lojaId, item_id: id, dia, status: it.item_status, preco, preco_cheio: cheio, estoque, vendas_total: int(e.sale), views_total: int(e.views), curtidas: int(e.likes), promocoes: preco && cheio && preco < cheio ? ["desconto"] : [] });
    });
  }
}

// ---------- TikTok Shop ----------
async function tiktok(lojaId: string, c: Coleta, dia: string, sumidos: string[]) {
  const { data: cr } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", lojaId).maybeSingle();
  if (!cr || new Date(cr.expira_em).getTime() < Date.now() + 60_000) throw new Error("conexão precisa ser refeita");
  const ex: any = cr.dados_extras ?? {};
  const k = ex.app_key ?? "6lo1ttda2b1bf";
  const s = Deno.env.get(`TIKTOK_SECRET_${k}`) ?? (k === "6lo1ttda2b1bf" ? (Deno.env.get("TIKTOK_APP_SECRET") ?? "") : "");
  const cred = { token: cr.token_acesso, cipher: ex.shop_cipher, k, s };

  const produtos: any[] = [];
  for (let pag = "", g = 0; g < 30; g++) {
    const j: any = await tts("POST", "/product/202312/products/search", cred, { page_size: "100", ...(pag ? { page_token: pag } : {}) }, { status: "ACTIVATE" });
    produtos.push(...(j.products ?? []));
    pag = j.next_page_token ?? ""; if (!pag) break;
  }
  c.amostra.produto = JSON.stringify(produtos[0] ?? null).slice(0, 900);
  const vistos = new Set(produtos.map((p) => String(p.id)));
  for (const id of sumidos) if (!vistos.has(id)) produtos.push({ id, status: "INATIVO" });

  const desempenho = new Map<string, any>();
  try {
    for (let pag = "", g = 0; g < 30; g++) {
      const j: any = await tts("GET", "/analytics/202509/shop_products/performance", cred, { start_date_ge: dia, end_date_lt: diaSP(0), page_size: "100", ...(pag ? { page_token: pag } : {}) });
      if (!g) c.amostra.desempenho = JSON.stringify(j).slice(0, 1500);
      for (const p of j.products ?? []) desempenho.set(String(p.id), p);
      pag = j.next_page_token ?? ""; if (!pag) break;
    }
  } catch (e) { c.avisos.estatisticas = (e as Error).message.slice(0, 160); }

  const promos = new Map<string, Set<string>>();
  try {
    const j: any = await tts("POST", "/promotion/202309/activities/search", cred, {}, { status: "ONGOING", page_size: 100 });
    for (const a of j.activities ?? []) {
      const d: any = await tts("GET", `/promotion/202309/activities/${a.id}`, cred, {});
      for (const p of d.products ?? []) {
        const id = String(p.id);
        promos.set(id, (promos.get(id) ?? new Set()).add(String(a.activity_type ?? "promocao")));
      }
    }
  } catch (e) { c.avisos.promocoes = (e as Error).message.slice(0, 160); }

  // visitas: só existem produto a produto (soma de LIVE, vídeo e vitrine)
  const visitas = new Map<string, number>();
  await emParalelo(produtos.filter((p) => p.title), 4, async (p: any) => {
    try {
      const j: any = await tts("GET", `/analytics/202509/shop_products/${p.id}/performance`, cred, { start_date_ge: dia, end_date_lt: diaSP(0) });
      const t = j.performance?.intervals?.[0]?.traffic?.breakdowns;
      if (t) visitas.set(String(p.id), t.reduce((n: number, x: any) => n + (num(x.traffic?.page_views) ?? 0), 0));
    } catch (_) { conta(c, "sem_visitas"); }
  });

  for (const p of produtos) {
    const id = String(p.id), skus = p.skus ?? [], d = desempenho.get(id);
    const precos = skus.map((x: any) => num(x.price?.sale_price ?? x.price?.tax_exclusive_price)).filter((x: any) => !!x);
    if (p.title) c.anuncios.push({ loja_id: lojaId, item_id: id, titulo: p.title, foto: null, link: null, criado_em: p.create_time ? new Date(p.create_time * 1000).toISOString().slice(0, 10) : null, visto_em: dia });
    c.fotos.push({
      loja_id: lojaId, item_id: id, dia, status: p.status, preco: precos.length ? Math.min(...precos) : null,
      visitas: visitas.get(id) ?? null, vendas_dia: d ? int(d.overall_performance?.items_sold) : null,
      estoque: skus.length ? skus.reduce((t: number, x: any) => t + (x.inventory ?? []).reduce((u: number, i: any) => u + (num(i.quantity) ?? 0), 0), 0) : null,
      promocoes: [...(promos.get(id) ?? [])],
    });
  }
}

Deno.serve(async (req) => {
  if (req.headers.get("x-fin-token") !== await segredo()) return resp({ ok: false }, 401);
  const corpo: any = await req.json().catch(() => ({}));
  const { data: loja } = await db.from("lojas").select("id, apelido, marketplace").eq("id", corpo.loja_id ?? "").maybeSingle();
  if (!loja) return resp({ ok: false, erro: "loja não encontrada" }, 400);
  const dia = diaSP(1);
  const c: Coleta = { anuncios: [], fotos: [], historico: [], avisos: {}, amostra: {} };
  try {
    // o que estava ativo na última coleta e sumiu é lido de novo, para o gerente saber que pausou
    const { data: antes } = await db.from("gv_anuncios").select("item_id").eq("loja_id", loja.id).gte("visto_em", diaSP(3)).limit(1000);
    const sumidos = (antes ?? []).map((x: any) => x.item_id);
    if (loja.marketplace === "mercado_livre") await ml(loja.id, c, dia, Math.min(Number(corpo.historico ?? 0), 150), sumidos);
    else if (loja.marketplace === "shopee") await shopee(loja.id, c, dia, sumidos);
    else if (loja.marketplace === "tiktok_shop") await tiktok(loja.id, c, dia, sumidos);
    const agora = new Date().toISOString();
    for (const f of c.fotos) f.coletado_em = agora;
    await gravar("gv_anuncios", c.anuncios, "loja_id,item_id");
    await gravar("gv_foto_dia", c.fotos, "loja_id,item_id,dia");
    if (c.historico.length) await gravar("gv_foto_dia", c.historico, "loja_id,item_id,dia");
  } catch (e) { c.avisos.erro = (e as Error).message.slice(0, 250); }
  await gravar("gv_coletas", [{ loja_id: loja.id, dia, quando: new Date().toISOString(), anuncios: c.fotos.length, avisos: c.avisos }], "loja_id,dia");
  return resp({ ok: !c.avisos.erro, loja: loja.apelido, mkt: loja.marketplace, dia, anuncios: c.fotos.length, historico: c.historico.length, avisos: c.avisos, ...(corpo.amostra ? { amostra: c.amostra } : {}) });
});
