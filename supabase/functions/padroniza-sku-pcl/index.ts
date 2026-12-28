// Aplica o de-para de SKU da Pechincha (tabela zz_sku_pcl_lido), 1 anuncio por chamada. So troca o SKU. Nunca toca anuncio com RMAX. Backup e conferencia antes/depois.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
async function senha() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")))).slice(0, 48);
}
async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)));
}
const RMAX = /RMAX/i;
type Par = { de: string; para: string };
async function backup(linhas: any[]) { const { error } = await db.from("zz_backup_sku_running").insert(linhas); if (error) throw new Error("backup falhou"); }
async function cred(loja: string) {
  const { data } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", loja).maybeSingle();
  if (!data || new Date(data.expira_em).getTime() - Date.now() < 120_000) throw new Error("token vencido");
  return data as any;
}

async function mercado(loja: string, item: string, mapa: Map<string, Par>) {
  const c = await cred(loja);
  const api = async (metodo: string, path: string, corpo?: unknown) => {
    for (let t = 0; ; t++) {
      const r = await fetch("https://api.mercadolibre.com" + path, { method: metodo, headers: { Authorization: `Bearer ${c.token_acesso}`, ...(corpo ? { "Content-Type": "application/json" } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
      if ((r.status === 429 || r.status === 409) && t < 4) { await espera(1500 * (t + 1)); continue; }
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`ML ${r.status}: ${JSON.stringify(j).slice(0, 200)}`);
      return j;
    }
  };
  const ler = () => api("GET", `/items/${item}?include_attributes=all`);
  const skuDe = (o: any) => (o.attributes ?? []).find((a: any) => a.id === "SELLER_SKU")?.value_name ?? o.seller_custom_field ?? "";
  const atr = (l: any[]) => (l ?? []).filter((a) => a.id !== "SELLER_SKU").map((a) => `${a.id}=${a.value_name}`).sort().join(";");
  const foto = (it: any) => JSON.stringify([it.title, it.status, it.price, it.available_quantity, (it.pictures ?? []).map((p: any) => p.id), atr(it.attributes), (it.variations ?? []).map((v: any) => [v.id, v.price, v.available_quantity]).sort()]);
  const antes = await ler();
  if (antes.status !== "active") return { alterados: 0, problemas: ["nao esta ativo: " + antes.status] };
  if (antes.variations?.length) return { alterados: 0, problemas: ["tem variacoes, nao mexo"] };
  const atual = skuDe(antes);
  if (RMAX.test(atual)) return { alterados: 0, problemas: ["RMAX, nao mexo"] };
  const par = mapa.get("");
  if (!par) return { alterados: 0, problemas: [] };
  if (atual === par.para) return { alterados: 0, ja: 1, problemas: [] };
  if (atual !== par.de) return { alterados: 0, problemas: [`SKU mudou desde a leitura: ${atual}`] };
  await backup([{ loja_id: loja, item_id: item, variacao_id: null, sku_antes: par.de, sku_depois: par.para }]);
  await api("PUT", `/items/${item}`, { attributes: [{ id: "SELLER_SKU", value_name: par.para }] });
  await espera(2000);
  const depois = await ler();
  const problemas: string[] = [];
  if (foto(antes) !== foto(depois)) problemas.push("mudou algo alem do SKU");
  if (skuDe(depois) !== par.para) problemas.push("SKU nao trocou");
  return { alterados: skuDe(depois) === par.para ? 1 : 0, problemas };
}

async function shopee(loja: string, item: string, mapa: Map<string, Par>, limite: number) {
  const c = await cred(loja);
  const shopId = String(c.dados_extras?.shop_id ?? "");
  const pid = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970", key = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "", host = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
  const sh = async (metodo: string, path: string, params: Record<string, string>, corpo?: unknown) => {
    const ts = Math.floor(Date.now() / 1000);
    const sign = await hmac(key, `${pid}${path}${ts}${c.token_acesso}${shopId}`);
    const q = new URLSearchParams({ ...params, partner_id: pid, timestamp: String(ts), access_token: c.token_acesso, shop_id: shopId, sign });
    const r = await fetch(`${host}${path}?${q}`, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(`Shopee ${r.status} ${path}: ${j.error} ${String(j.message).slice(0, 160)}`);
    return j.response ?? {};
  };
  const ler = async () => ((await sh("GET", "/api/v2/product/get_model_list", { item_id: item })).model ?? []) as any[];
  const foto = (m: any) => JSON.stringify([m.model_name, m.tier_index, m.price_info, m.stock_info_v2?.seller_stock, m.model_status]);
  const antes = await ler();
  if (antes.some((m) => RMAX.test(m.model_sku ?? ""))) return { alterados: 0, problemas: ["anuncio com RMAX, nao mexo"] };
  const alvos = antes.filter((m) => { const p = mapa.get(String(m.model_id)); return p && m.model_sku === p.de; }).map((m) => ({ id: m.model_id, ...mapa.get(String(m.model_id))! }));
  const lote = alvos.slice(0, limite);
  if (!lote.length) return { alterados: 0, problemas: [] };
  await backup(lote.map((a) => ({ loja_id: loja, item_id: item, variacao_id: String(a.id), sku_antes: a.de, sku_depois: a.para })));
  await sh("POST", "/api/v2/product/update_model", {}, { item_id: Number(item), model: lote.map((a) => ({ model_id: a.id, model_sku: a.para })) });
  await espera(4000);
  const depois = await ler();
  const problemas: string[] = [];
  if (depois.length !== antes.length) problemas.push(`variacoes ${antes.length} -> ${depois.length}`);
  const md = new Map(depois.map((m) => [m.model_id, m]));
  let alterados = 0;
  for (const a of antes) {
    const d: any = md.get(a.model_id);
    if (!d) { problemas.push(`sumiu ${a.model_name}`); continue; }
    if (foto(a) !== foto(d)) problemas.push(`mudou algo alem do SKU em ${a.model_name}`);
    const alvo = lote.find((x) => x.id === a.model_id);
    if (alvo) { if (d.model_sku === alvo.para) alterados++; else problemas.push(`SKU nao trocou em ${a.model_name}`); }
    else if (d.model_sku !== a.model_sku) problemas.push(`SKU de fora do lote mudou em ${a.model_name}`);
  }
  return { alterados, faltam: alvos.length - lote.length, problemas };
}

const vazio = (v: any) => v === undefined || v === null || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);
const limp = (o: any) => { for (const k of Object.keys(o)) if (vazio(o[k])) delete o[k]; return o; };
function corpoTT(p: any, novos: Map<string, string>) {
  const cat = (p.category_chains ?? []).find((c: any) => c.is_leaf) ?? (p.category_chains ?? []).slice(-1)[0];
  return limp({
    title: p.title, description: p.description, category_id: cat?.id, brand_id: p.brand?.id,
    main_images: (p.main_images ?? []).map((i: any) => ({ uri: i.uri })),
    video: p.video?.id ? { video_id: p.video.id } : undefined,
    package_weight: p.package_weight ? { value: p.package_weight.value, unit: p.package_weight.unit } : undefined,
    package_dimensions: p.package_dimensions ? { length: p.package_dimensions.length, width: p.package_dimensions.width, height: p.package_dimensions.height, unit: p.package_dimensions.unit } : undefined,
    product_attributes: (p.product_attributes ?? []).map((a: any) => limp({ id: a.id, values: (a.values ?? []).map((v: any) => limp({ id: v.id, name: v.name })) })),
    size_chart: p.size_chart ? limp({ image: p.size_chart.image?.uri ? { uri: p.size_chart.image.uri } : undefined, template: p.size_chart.template?.id ? { id: p.size_chart.template.id } : undefined }) : undefined,
    is_cod_allowed: p.is_cod_allowed, manufacturer_ids: p.manufacturer_ids, responsible_person_ids: p.responsible_person_ids,
    skus: (p.skus ?? []).map((s: any) => limp({
      id: s.id, seller_sku: novos.get(String(s.id)) ?? s.seller_sku,
      sales_attributes: (s.sales_attributes ?? []).map((a: any) => limp({ id: a.id, name: a.name, value_name: a.value_name, sku_img: a.sku_img?.uri ? { uri: a.sku_img.uri } : undefined })),
      inventory: (s.inventory ?? []).map((i: any) => ({ warehouse_id: i.warehouse_id, quantity: i.quantity })),
      price: { amount: s.price?.sale_price ?? s.price?.tax_exclusive_price, currency: s.price?.currency },
      identifier_code: s.identifier_code, sku_unit_count: s.sku_unit_count, external_sku_id: s.external_sku_id,
    })),
  });
}
const fotoTT = (p: any) => [
  ["titulo", p.title], ["descricao", p.description], ["marca", p.brand?.id], ["categoria", (p.category_chains ?? []).map((c: any) => c.id)], ["fotos", (p.main_images ?? []).map((i: any) => i.uri)], ["video", p.video?.id ?? null],
  ["peso", p.package_weight?.value], ["medidas", p.package_dimensions && [p.package_dimensions.length, p.package_dimensions.width, p.package_dimensions.height]],
  ["atributos", (p.product_attributes ?? []).map((a: any) => [a.id, (a.values ?? []).map((v: any) => v.id ?? v.name)])], ["tabela", [p.size_chart?.template?.id ?? null, p.size_chart?.image?.uri ?? null]],
  ["variacoes", (p.skus ?? []).map((s: any) => [String(s.id), s.price?.sale_price, (s.inventory ?? []).map((i: any) => `${i.warehouse_id}:${i.quantity}`).sort(), (s.sales_attributes ?? []).map((a: any) => [a.id, a.value_name, a.sku_img?.uri ?? null]), s.identifier_code ?? null]).sort()],
].map(([n, v]) => [n, JSON.stringify(v)]);
async function tiktok(loja: string, item: string, mapa: Map<string, Par>) {
  const c = await cred(loja);
  const x = c.dados_extras ?? {}; const k = x.app_key ?? Deno.env.get("TIKTOK_APP_KEY");
  if (!k) throw new Error("sem app_key");
  const sec = Deno.env.get(`TIKTOK_SECRET_${k}`) ?? Deno.env.get("TIKTOK_APP_SECRET") ?? "";
  const tts = async (metodo: string, caminho: string, corpo?: unknown) => {
    const body = corpo ? JSON.stringify(corpo) : "";
    const q: Record<string, string> = { app_key: k, timestamp: String(Math.floor(Date.now() / 1000)), shop_cipher: x.shop_cipher };
    q.sign = await hmac(sec, sec + caminho + Object.keys(q).sort().map((i) => i + q[i]).join("") + body + sec);
    const r = await fetch(`https://open-api.tiktokglobalshop.com${caminho}?${new URLSearchParams(q)}`, { method: metodo, headers: { "x-tts-access-token": c.token_acesso, "Content-Type": "application/json" }, ...(body ? { body } : {}) });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || (j.code ?? 0) !== 0) throw new Error(`TikTok ${r.status}: ${j.code} ${String(j.message).slice(0, 300)}`);
    return j.data;
  };
  const caminho = `/product/202309/products/${item}`;
  const antes = await tts("GET", caminho);
  if (antes.status !== "ACTIVATE") return { alterados: 0, problemas: ["nao esta ativo: " + antes.status] };
  if ((antes.skus ?? []).some((s: any) => RMAX.test(s.seller_sku ?? ""))) return { alterados: 0, problemas: ["anuncio com RMAX, nao mexo"] };
  const novos = new Map<string, string>();
  for (const s of antes.skus ?? []) { const p = mapa.get(String(s.id)); if (p && s.seller_sku === p.de) novos.set(String(s.id), p.para); }
  if (!novos.size) return { alterados: 0, problemas: [] };
  const finais = (antes.skus ?? []).map((s: any) => novos.get(String(s.id)) ?? s.seller_sku);
  if (new Set(finais).size !== finais.length) return { alterados: 0, problemas: ["ficaria SKU repetido no anuncio"] };
  const { error } = await db.from("zz_tiktok_produto_backup").insert({ loja_id: loja, product_id: item, produto: antes, obs: "padronizacao SKU PECHINCHA" });
  if (error) throw new Error("backup falhou");
  await tts("PUT", caminho, corpoTT(antes, novos));
  await espera(6000);
  const depois = await tts("GET", caminho);
  const fd = new Map(fotoTT(depois) as any);
  const problemas: string[] = fotoTT(antes).filter(([n, v]) => fd.get(n) !== v).map(([n]) => "mudou " + n);
  if (depois.status !== antes.status) problemas.push(`status ${antes.status} -> ${depois.status}`);
  const md = new Map((depois.skus ?? []).map((s: any) => [String(s.id), s.seller_sku]));
  let alterados = 0;
  for (const [id, para] of novos) { if (md.get(id) === para) alterados++; else problemas.push(`SKU nao trocou: ${id}`); }
  return { alterados, problemas };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const t = req.headers.get("x-fin-token");
    if (!t || t !== await senha()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const { data: lj } = await db.from("lojas").select("marketplace, nome").eq("id", p.loja_id).maybeSingle();
    if (!lj || !p.item) return resp({ ok: false, erro: "loja ou item" }, 400);
    const { data: linhas, error } = await db.from("zz_sku_pcl_lido").select("variacao_id, sku, novo").eq("loja_id", p.loja_id).eq("item_id", String(p.item)).in("status", ["active", "NORMAL", "ACTIVATE"]).not("novo", "is", null);
    if (error) throw new Error("de-para: " + error.message);
    const mapa = new Map<string, Par>((linhas ?? []).filter((l: any) => l.sku !== l.novo && !RMAX.test(l.sku)).map((l: any) => [String(l.variacao_id ?? ""), { de: l.sku, para: l.novo }]));
    const r = lj.marketplace === "mercado_livre" ? await mercado(p.loja_id, String(p.item), mapa)
      : lj.marketplace === "shopee" ? await shopee(p.loja_id, String(p.item), mapa, Math.min(Number(p.limite ?? 1), 50))
      : await tiktok(p.loja_id, String(p.item), mapa);
    return resp({ ok: !r.problemas.length, loja: lj.nome, item: p.item, ...r });
  } catch (e) { return resp({ ok: false, erro: String(e instanceof Error ? e.message : e).replace(/access_token=[^&\s]+/g, "access_token=***").slice(0, 300) }); }
});
