// RMAX90: padroniza SKU (ML/Shopee) e reativa produto do TikTok com o estoque do sistema. 1 anuncio por chamada.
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
async function backup(linhas: any[]) { const { error } = await db.from("zz_backup_sku_running").insert(linhas); if (error) throw new Error("backup falhou"); }
async function cred(loja: string) {
  const { data } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", loja).maybeSingle();
  if (!data || new Date(data.expira_em).getTime() - Date.now() < 120_000) throw new Error("token vencido");
  return data as any;
}


// SKU canonico: [N PR ]RMAX90_PCL | Cor[ + Cor] | Tam. Fora disso devolve null (nao mexe).
const COR: Record<string, string> = { "preto": "Preto", "branco": "Branco", "preto/branco": "Preto/Branco", "preto branco": "Preto/Branco", "pto/bco": "Preto/Branco", "branco/verde": "Branco/Verde", "branco verde": "Branco/Verde", "verde": "Verde" };
function canon(sku: string): string | null {
  const m = String(sku ?? "").match(/^\s*(?:([23])\s*PR\s+)?RMAX90_PCL\s*\|\s*(.+?)\s*\|\s*(3[4-9]|4[0-3])\s*$/i);
  if (!m) return null;
  const cores = m[2].split("+").map((c) => COR[c.trim().toLowerCase()]);
  if (cores.some((c) => !c) || cores.length !== Number(m[1] ?? 1)) return null;
  return `${m[1] ? m[1] + " PR " : ""}RMAX90_PCL | ${cores.join(" + ")} | ${m[3]}`;
}
async function mlSku(loja: string, item: string) {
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
  const foto = (it: any) => JSON.stringify([it.title, it.status, it.price, it.available_quantity, (it.pictures ?? []).map((p: any) => p.id)]);
  const antes = await ler();
  if (antes.variations?.length) return { alterados: 0, problemas: ["tem variacoes, nao mexo"] };
  const de = skuDe(antes), para = canon(de);
  if (!para) return { alterados: 0, problemas: ["fora do padrao conhecido: " + de] };
  if (de !== para) {
    await backup([{ loja_id: loja, item_id: item, variacao_id: null, sku_antes: de, sku_depois: para }]);
    await api("PUT", `/items/${item}`, { attributes: [{ id: "SELLER_SKU", value_name: para }] });
    await espera(2000);
    const depois = await ler();
    if (foto(antes) !== foto(depois)) return { alterados: 1, sku: skuDe(depois), problemas: ["mudou algo alem do SKU"] };
    if (skuDe(depois) !== para) return { alterados: 0, sku: skuDe(depois), problemas: ["SKU nao trocou"] };
  }
  await db.from("est_vinculo").update({ sku: para }).eq("loja_id", loja).eq("item_id", item);
  return { alterados: de !== para ? 1 : 0, sku: para, problemas: [] };
}
async function shopeeSku(loja: string, item: string) {
  const c = await cred(loja);
  const shopId = String(c.dados_extras?.shop_id ?? "");
  const pid = Deno.env.get("SHOPEE_PARTNER_ID") ?? "", key = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "", host = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
  const sh = async (metodo: string, path: string, params: Record<string, string>, corpo?: unknown) => {
    const ts = Math.floor(Date.now() / 1000), id = pid || "2050970";
    const sign = await hmac(key, `${id}${path}${ts}${c.token_acesso}${shopId}`);
    const q = new URLSearchParams({ ...params, partner_id: id, timestamp: String(ts), access_token: c.token_acesso, shop_id: shopId, sign });
    const r = await fetch(`${host}${path}?${q}`, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(`Shopee ${r.status} ${path}: ${j.error} ${String(j.message).slice(0, 160)}`);
    return j.response ?? {};
  };
  const ler = async () => ((await sh("GET", "/api/v2/product/get_model_list", { item_id: item })).model ?? []) as any[];
  const foto = (m: any) => JSON.stringify([m.tier_index, m.price_info, m.stock_info_v2?.seller_stock]);
  const antes = await ler();
  const lote = antes.map((m) => ({ id: m.model_id, de: m.model_sku, para: canon(m.model_sku) })).filter((a) => a.para && a.para !== a.de) as { id: number; de: string; para: string }[];
  const problemas: string[] = [];
  let atual = antes;
  if (lote.length) {
    await backup(lote.map((a) => ({ loja_id: loja, item_id: item, variacao_id: String(a.id), sku_antes: a.de, sku_depois: a.para })));
    await sh("POST", "/api/v2/product/update_model", {}, { item_id: Number(item), model: lote.map((a) => ({ model_id: a.id, model_sku: a.para })) });
    await espera(5000);
    atual = await ler();
    if (atual.length !== antes.length) problemas.push(`variacoes ${antes.length} -> ${atual.length}`);
    for (const a of antes) {
      const d = atual.find((m) => m.model_id === a.model_id);
      if (!d) { problemas.push("sumiu " + a.model_sku); continue; }
      if (foto(a) !== foto(d)) problemas.push("mudou algo alem do SKU em " + a.model_sku);
      const alvo = lote.find((x) => x.id === a.model_id);
      if (d.model_sku !== (alvo ? alvo.para : a.model_sku)) problemas.push("SKU inesperado em " + a.model_sku);
    }
  }
  for (const m of atual) await db.from("est_vinculo").update({ sku: m.model_sku }).eq("loja_id", loja).eq("item_id", item).eq("variacao_id", String(m.model_id));
  return { alterados: lote.length, variacoes: atual.length, problemas };
}
async function clienteTT(loja: string) {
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
  return tts;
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
// TikTok ativo: troca so o SKU (edicao completa do produto, com backup e comparacao antes/depois).
async function tiktokSku(loja: string, item: string) {
  const tts = await clienteTT(loja);
  const caminho = `/product/202309/products/${item}`;
  const antes = await tts("GET", caminho);
  if (antes.status !== "ACTIVATE") return { alterados: 0, problemas: ["nao esta ativo: " + antes.status] };
  const novos = new Map<string, string>();
  for (const s of antes.skus ?? []) { const para = canon(s.seller_sku); if (!para) return { alterados: 0, problemas: ["SKU fora do padrao: " + s.seller_sku] }; if (para !== s.seller_sku) novos.set(String(s.id), para); }
  if (novos.size) {
    const finais = (antes.skus ?? []).map((s: any) => novos.get(String(s.id)) ?? s.seller_sku);
    if (new Set(finais).size !== finais.length) return { alterados: 0, problemas: ["ficaria SKU repetido"] };
    const { error } = await db.from("zz_tiktok_produto_backup").insert({ loja_id: loja, product_id: item, produto: antes, obs: "padronizacao SKU RMAX90" });
    if (error) throw new Error("backup falhou");
    await tts("PUT", caminho, corpoTT(antes, novos));
    await espera(8000);
  }
  const depois = novos.size ? await tts("GET", caminho) : antes;
  const fd = new Map(fotoTT(depois) as any);
  const problemas: string[] = fotoTT(antes).filter(([n, v]) => fd.get(n) !== v).map(([n]) => "mudou " + n);
  for (const s of depois.skus ?? []) {
    const para = novos.get(String(s.id));
    if (para && s.seller_sku !== para) problemas.push("SKU nao trocou: " + s.id);
    await db.from("est_vinculo").update({ sku: s.seller_sku }).eq("loja_id", loja).eq("item_id", item).eq("variacao_id", String(s.id));
  }
  return { alterados: novos.size, status: depois.status, problemas };
}
// TikTok desativado: poe o estoque calculado em TODAS as variacoes, confere e so entao ativa.
async function tiktokAtivar(loja: string, item: string, ativar: boolean) {
  const tts = await clienteTT(loja);
  const caminho = `/product/202309/products/${item}`;
  const { data: alvos, error } = await db.from("est_sombra_alvo").select("variacao_id, sku, alvo").eq("loja_id", loja).eq("item_id", item);
  if (error) throw new Error("calculo: " + error.message);
  const porId = new Map((alvos ?? []).map((a: any) => [String(a.variacao_id), a]));
  const antes = await tts("GET", caminho);
  if (antes.status !== "SELLER_DEACTIVATED") return { alterados: 0, problemas: ["status " + antes.status] };
  const total = (s: any) => (s.inventory ?? []).reduce((t: number, i: any) => t + Number(i.quantity ?? 0), 0);
  const plano: any[] = [];
  for (const s of antes.skus ?? []) {
    const a: any = porId.get(String(s.id));
    if (!a || a.sku !== s.seller_sku || !(s.inventory ?? []).length) return { alterados: 0, problemas: ["variacao sem vinculo ou SKU diferente: " + s.seller_sku] };
    const ref = [...s.inventory].sort((m: any, n: any) => Number(n.quantity) - Number(m.quantity))[0];
    plano.push({ id: String(s.id), para: Number(a.alvo), sku: s.seller_sku, inventory: s.inventory.map((i: any) => ({ warehouse_id: String(i.warehouse_id), quantity: i.warehouse_id === ref.warehouse_id ? Number(a.alvo) : 0 })) });
  }
  const comEstoque = plano.filter((p) => p.para > 0).length;
  if (!ativar) return { alterados: 0, simulado: true, variacoes: plano.length, com_estoque: comEstoque, problemas: [] };
  if (!comEstoque) return { alterados: 0, sem_estoque: true, problemas: [] };
  const { error: eb } = await db.from("zz_estoque_tiktok_backup").insert((antes.skus ?? []).flatMap((s: any) => s.inventory.map((i: any) => ({ loja_id: loja, product_id: item, sku_id: String(s.id), seller_sku: s.seller_sku, warehouse_id: String(i.warehouse_id), estoque_antes: Number(i.quantity ?? 0), estoque_depois: plano.find((p) => p.id === String(s.id)).inventory.find((n: any) => n.warehouse_id === String(i.warehouse_id)).quantity, obs: "reativacao RMAX90" }))));
  if (eb) throw new Error("backup falhou: " + eb.message);
  await tts("POST", `${caminho}/inventory/update`, { skus: plano.map((p) => ({ id: p.id, inventory: p.inventory })) });
  await espera(6000);
  const meio = await tts("GET", caminho);
  const errados = plano.filter((p) => total((meio.skus ?? []).find((s: any) => String(s.id) === p.id) ?? {}) !== p.para).map((p) => p.sku);
  if (errados.length) return { alterados: 0, problemas: ["estoque nao confere, NAO ativei: " + errados.slice(0, 5).join(", ")] };
  const r = await tts("POST", "/product/202309/products/activate", { product_ids: [item] });
  await espera(6000);
  const depois = await tts("GET", caminho);
  return { alterados: 1, status: depois.status, com_estoque: comEstoque, resposta: r, problemas: depois.status === "SELLER_DEACTIVATED" ? ["nao ativou"] : [] };
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const t = req.headers.get("x-fin-token");
    if (!t || t !== await senha()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const { data: lj } = await db.from("lojas").select("marketplace, nome").eq("id", p.loja_id).maybeSingle();
    if (!lj || !p.item) return resp({ ok: false, erro: "loja ou item" }, 400);
    const r = lj.marketplace === "mercado_livre" ? await mlSku(p.loja_id, String(p.item))
      : lj.marketplace === "shopee" ? await shopeeSku(p.loja_id, String(p.item))
      : p.sku === true ? await tiktokSku(p.loja_id, String(p.item))
      : await tiktokAtivar(p.loja_id, String(p.item), p.ativar === true);
    return resp({ ok: !r.problemas.length, item: p.item, ...r });
  } catch (e) { return resp({ ok: false, erro: String(e instanceof Error ? e.message : e).replace(/access_token=[^&\s]+/g, "access_token=***").slice(0, 300) }); }
});
