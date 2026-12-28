// Padroniza SOMENTE o SKU de REVELATION e VULCSTAR (Pechincha). Nunca toca anuncio com RMAX. Backup e conferencia antes/depois.
// Padrao: `[2 PR ]MODELO_PCL | Cor[ + Cor] | Tam`.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const limpa = (t: string) => t.replace(/access_token=[^&\s]+/g, "access_token=***").replace(/Bearer\s+\S+/g, "***").replace(/sign=[0-9a-f]{20,}/g, "sign=***").replace(/eyJ[A-Za-z0-9_.\-]{20,}/g, "***").slice(0, 400);
const sem = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const cap = (t: string) => t.toLowerCase().replace(/(^|[\s/])(\p{L})/gu, (_m, x, y) => x + y.toUpperCase());
// SKU no padrao da Pechincha, ou null se nao der para ter certeza. 'real' = cor/tamanho/titulo que o anuncio mostra. RMAX nunca e tocado.
function padrao(sku: string, real: string): string | null {
  const m = /^\s*(?:(2)\s*PR\s+)?(REVELATION|VULCSTAR)(?:_PCL)?\s*[|-]\s*(.+?)\s*[|-]\s*(3[3-9]|4[0-4])(?:,0)?(?:\s*BR)?\s*$/i.exec(sku);
  if (!m) return null;
  const [, kit, modelo, bruto, tam] = m;
  const cores = kit ? bruto.split(bruto.includes("+") ? "+" : "/").map((c) => cap(c.trim())) : [cap(bruto.trim().replace(/[\s/]+/g, "/"))];
  if (cores.length !== (kit ? 2 : 1) || cores.some((c) => !c)) return null;
  const r = sem(real);
  for (const c of cores) for (const p of sem(c).split("/")) if (!r.includes(p)) return null;
  if (!new RegExp(`(^|\\D)${tam}(\\D|$)`).test(real)) return null;
  return `${kit ? "2 PR " : ""}${modelo.toUpperCase()}_PCL | ${cores.join(" + ")} | ${tam}`;
}
const RE_MODELO = /REVELATION|VULCSTAR/i;
const RE_PROIBIDO = /RMAX/i;
async function backup(linhas: any[]) { const { error } = await db.from("zz_backup_sku_running").insert(linhas); if (error) throw new Error("backup falhou: " + error.message); }
// ---------- Mercado Livre ----------
const ML = "https://api.mercadolibre.com";
async function mercado(lojaId: string, item: string, limite: number, simular: boolean) {
  const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em").eq("loja_id", lojaId).maybeSingle();
  if (!cred || new Date(cred.expira_em).getTime() - Date.now() < 120_000) throw new Error("token ML vencido");
  const api = async (metodo: string, path: string, corpo?: unknown) => {
    for (let t = 0; ; t++) {
      const r = await fetch(ML + path, { method: metodo, headers: { Authorization: `Bearer ${cred.token_acesso}`, ...(corpo ? { "Content-Type": "application/json" } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
      if ((r.status === 429 || r.status === 409) && t < 4) { await espera(1500 * (t + 1)); continue; }
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`ML ${r.status} ${path}: ${JSON.stringify(j).slice(0, 250)}`);
      return j;
    }
  };
  const ler = () => api("GET", `/items/${item}?include_attributes=all`);
  const skuDe = (o: any) => (o.attributes ?? []).find((a: any) => a.id === "SELLER_SKU")?.value_name ?? o.seller_custom_field ?? null;
  const nome = (v: any, it: any) => [...(v?.attribute_combinations ?? []), ...(v?.attributes ?? []), ...(v ? [] : it.attributes ?? [])].filter((a: any) => a.id === "COLOR" || a.id === "SIZE").map((a: any) => a.value_name).join(",");
  const atr = (l: any[]) => (l ?? []).filter((a) => a.id !== "SELLER_SKU").map((a) => `${a.id}=${a.value_name}`).sort().join(";");
  const foto = (it: any) => JSON.stringify([it.title, it.status, it.price, it.available_quantity, (it.pictures ?? []).map((p: any) => p.id), atr(it.attributes), (it.variations ?? []).map((v: any) => [v.id, v.price, v.available_quantity, v.picture_ids, atr(v.attribute_combinations), atr(v.attributes)]).sort((a: any, b: any) => a[0] - b[0])]);
  const unidades = (it: any): any[] => it.variations?.length ? it.variations : [null];
  const antes = await ler();
  if (antes.shipping?.logistic_type === "fulfillment") return { variacoes: 0, a_mudar: 0, pulados: [], alterados: 0, problemas: ["anuncio Full, nao mexo"] };
  if (unidades(antes).some((v) => RE_PROIBIDO.test(skuDe(v ?? antes) ?? ""))) return { variacoes: 0, a_mudar: 0, pulados: [], alterados: 0, problemas: ["anuncio com RMAX, nao mexo"] };
  const alvos: any[] = [], pulados: any[] = [];
  for (const v of unidades(antes)) {
    const sku = skuDe(v ?? antes) ?? ""; if (!RE_MODELO.test(sku)) continue;
    const real = nome(v, antes) + "," + (antes.title ?? ""); const novo = padrao(sku, real);
    if (!novo) { pulados.push({ sku, variacao: nome(v, antes) }); continue; }
    if (novo !== sku) alvos.push({ id: v?.id ?? null, de: sku, para: novo });
  }
  const lote = alvos.slice(0, limite);
  if (simular || !lote.length) return { variacoes: unidades(antes).length, status: antes.status, a_mudar: alvos.length, pulados, plano: lote.slice(0, 40), alterados: 0, problemas: [] };
  await backup(lote.map((a) => ({ loja_id: lojaId, item_id: item, variacao_id: a.id ? String(a.id) : null, sku_antes: a.de, sku_depois: a.para })));
  const erros: string[] = [];
  for (const a of lote) {
    try {
      if (a.id) {
        const atual = await api("GET", `/items/${item}/variations/${a.id}`);
        const outros = (atual.attributes ?? []).filter((x: any) => x.id !== "SELLER_SKU").map((x: any) => x.value_id ? { id: x.id, value_id: x.value_id, value_name: x.value_name } : { id: x.id, value_name: x.value_name });
        await api("PUT", `/items/${item}/variations/${a.id}`, { attributes: [...outros, { id: "SELLER_SKU", value_name: a.para }] });
      } else await api("PUT", `/items/${item}`, { attributes: [{ id: "SELLER_SKU", value_name: a.para }] });
    } catch (e) { erros.push(limpa(String(e))); break; }
  }
  await espera(3000);
  const depois = await ler();
  const problemas = [...erros];
  if (foto(antes) !== foto(depois)) problemas.push("mudou algo alem do SKU");
  let alterados = 0;
  for (const a of lote) {
    let atual: any = depois;
    if (a.id) atual = await api("GET", `/items/${item}/variations/${a.id}`);
    if (skuDe(atual) === a.para) alterados++; else problemas.push(`SKU nao trocou: ${a.de} -> ${skuDe(atual)}`);
  }
  return { variacoes: unidades(antes).length, status: depois.status, a_mudar: alvos.length, pulados, alterados, exemplo: lote[0], problemas };
}
// ---------- Shopee ----------
const PID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const PKEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const SH = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
async function sh(metodo: string, path: string, c: any, params: Record<string, string>, corpo?: unknown) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(PKEY, `${PID}${path}${ts}${c.token}${c.shopId}`);
  const q = new URLSearchParams({ ...params, partner_id: PID, timestamp: String(ts), access_token: c.token, shop_id: c.shopId, sign });
  const r = await fetch(`${SH}${path}?${q}`, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`Shopee ${r.status} ${path}: ${j.error} ${String(j.message).slice(0, 200)}`);
  return j.response ?? {};
}
async function shopee(lojaId: string, item: string, limite: number, simular: boolean) {
  const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", lojaId).maybeSingle();
  const shopId = String((cred?.dados_extras as any)?.shop_id ?? "");
  if (!cred || !shopId || new Date(cred.expira_em).getTime() - Date.now() < 120_000) throw new Error("token Shopee vencido");
  const c = { token: cred.token_acesso, shopId };
  const ler = async () => ((await sh("GET", "/api/v2/product/get_model_list", c, { item_id: item })).model ?? []) as any[];
  const foto = (m: any) => JSON.stringify([m.model_name, m.tier_index, m.price_info, m.stock_info_v2?.seller_stock, m.model_status]);
  const antes = await ler();
  if (antes.some((m) => RE_PROIBIDO.test(m.model_sku ?? ""))) return { variacoes: 0, a_mudar: 0, pulados: [], alterados: 0, problemas: ["anuncio com RMAX, nao mexo"] };
  const alvos: any[] = [], pulados: any[] = [];
  for (const m of antes) {
    const sku = m.model_sku ?? ""; if (!RE_MODELO.test(sku)) continue;
    const novo = padrao(sku, String(m.model_name ?? ""));
    if (!novo) { pulados.push({ sku, variacao: m.model_name }); continue; }
    if (novo !== sku) alvos.push({ id: m.model_id, de: sku, para: novo });
  }
  const lote = alvos.slice(0, limite);
  if (simular || !lote.length) return { variacoes: antes.length, a_mudar: alvos.length, pulados, plano: lote.slice(0, 40), alterados: 0, problemas: [] };
  await backup(lote.map((a) => ({ loja_id: lojaId, item_id: item, variacao_id: String(a.id), sku_antes: a.de, sku_depois: a.para })));
  await sh("POST", "/api/v2/product/update_model", c, {}, { item_id: Number(item), model: lote.map((a) => ({ model_id: a.id, model_sku: a.para })) });
  await espera(4000);
  const depois = await ler();
  const problemas: string[] = [];
  if (depois.length !== antes.length) problemas.push(`variacoes ${antes.length} -> ${depois.length}`);
  const md = new Map(depois.map((m) => [m.model_id, m]));
  let alterados = 0;
  for (const a of antes) {
    const d: any = md.get(a.model_id); if (!d) { problemas.push(`sumiu ${a.model_name}`); continue; }
    if (foto(a) !== foto(d)) problemas.push(`mudou algo alem do SKU em ${a.model_name}`);
    const alvo = lote.find((x) => x.id === a.model_id);
    if (alvo) { if (d.model_sku === alvo.para) alterados++; else problemas.push(`SKU nao trocou em ${a.model_name}: ${d.model_sku}`); }
    else if (d.model_sku !== a.model_sku) problemas.push(`SKU de fora do lote mudou em ${a.model_name}`);
  }
  return { variacoes: antes.length, a_mudar: alvos.length, pulados, alterados, exemplo: lote[0], problemas };
}
// ---------- TikTok Shop (edicao completa do produto, so ATIVO) ----------
const TT_PADRAO = "6lo1ttda2b1bf";
const forma = (o: any, d = 0): any => {
  if (Array.isArray(o)) return o.length ? [forma(o[0], d + 1), `(+${o.length - 1})`] : [];
  if (o && typeof o === "object") return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, d > 4 ? "..." : forma(v, d + 1)]));
  if (typeof o === "string") return o.length > 30 ? o.slice(0, 30) + "..." : o;
  return o;
};
const vazio = (v: any) => v === undefined || v === null || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);
const limp = (o: any) => { for (const k of Object.keys(o)) if (vazio(o[k])) delete o[k]; return o; };
function corpoTT(prod: any, novos: Map<string, string>) {
  const cat = (prod.category_chains ?? []).find((c: any) => c.is_leaf) ?? (prod.category_chains ?? []).slice(-1)[0];
  return limp({
    title: prod.title, description: prod.description, category_id: cat?.id, brand_id: prod.brand?.id,
    main_images: (prod.main_images ?? []).map((i: any) => ({ uri: i.uri })),
    video: prod.video?.id ? { video_id: prod.video.id } : undefined,
    package_weight: prod.package_weight ? { value: prod.package_weight.value, unit: prod.package_weight.unit } : undefined,
    package_dimensions: prod.package_dimensions ? { length: prod.package_dimensions.length, width: prod.package_dimensions.width, height: prod.package_dimensions.height, unit: prod.package_dimensions.unit } : undefined,
    product_attributes: (prod.product_attributes ?? []).map((a: any) => limp({ id: a.id, values: (a.values ?? []).map((v: any) => limp({ id: v.id, name: v.name })) })),
    size_chart: prod.size_chart ? limp({ image: prod.size_chart.image?.uri ? { uri: prod.size_chart.image.uri } : undefined, template: prod.size_chart.template?.id ? { id: prod.size_chart.template.id } : undefined }) : undefined,
    is_cod_allowed: prod.is_cod_allowed, manufacturer_ids: prod.manufacturer_ids, responsible_person_ids: prod.responsible_person_ids,
    skus: (prod.skus ?? []).map((s: any) => limp({
      id: s.id, seller_sku: novos.get(String(s.id)) ?? s.seller_sku,
      sales_attributes: (s.sales_attributes ?? []).map((a: any) => limp({ id: a.id, name: a.name, value_name: a.value_name, sku_img: a.sku_img?.uri ? { uri: a.sku_img.uri } : undefined })),
      inventory: (s.inventory ?? []).map((i: any) => ({ warehouse_id: i.warehouse_id, quantity: i.quantity })),
      price: { amount: s.price?.sale_price ?? s.price?.tax_exclusive_price, currency: s.price?.currency },
      identifier_code: s.identifier_code, sku_unit_count: s.sku_unit_count, external_sku_id: s.external_sku_id,
    })),
  });
}
const fotoTT = (p: any) => JSON.stringify([
  p.title, p.description, p.brand?.id, (p.category_chains ?? []).map((c: any) => c.id), (p.main_images ?? []).map((i: any) => i.uri), p.video?.id ?? null,
  p.package_weight?.value, p.package_dimensions && [p.package_dimensions.length, p.package_dimensions.width, p.package_dimensions.height],
  (p.product_attributes ?? []).map((a: any) => [a.id, (a.values ?? []).map((v: any) => v.id ?? v.name)]), p.size_chart?.template?.id ?? null, p.size_chart?.image?.uri ?? null,
  (p.skus ?? []).map((s: any) => [s.id, s.price?.sale_price, s.price?.currency, (s.inventory ?? []).map((i: any) => `${i.warehouse_id}:${i.quantity}`).sort(), (s.sales_attributes ?? []).map((a: any) => [a.id, a.value_name, a.sku_img?.uri ?? null]), s.sku_weight?.value, s.identifier_code ?? null]).sort((a: any, b: any) => String(a[0]).localeCompare(String(b[0]))),
]);
const achatar = (a: string, b: string) => { const A = JSON.parse(a), B = JSON.parse(b), d: string[] = []; const sa = A[A.length - 1] as any[], sb = B[B.length - 1] as any[]; A.slice(0, -1).forEach((x: any, i: number) => { if (JSON.stringify(x) !== JSON.stringify(B[i])) d.push(`campo ${i} do produto mudou`); }); sa.forEach((x, i) => { if (JSON.stringify(x) !== JSON.stringify(sb[i])) d.push(`variacao ${x[0]} mudou`); }); if (sa.length !== sb.length) d.push(`variacoes ${sa.length} -> ${sb.length}`); return d; };
async function tiktok(lojaId: string, item: string, simular: boolean) {
  const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", lojaId).maybeSingle();
  if (!cred || new Date(cred.expira_em).getTime() - Date.now() < 120_000) return { ok: false, erro: "token vencido" };
  const x = cred.dados_extras as any; const k = x?.app_key ?? TT_PADRAO;
  const sec = Deno.env.get(`TIKTOK_SECRET_${k}`) ?? (k === TT_PADRAO ? (Deno.env.get("TIKTOK_APP_SECRET") ?? "") : "");
  const tts = async (metodo: string, caminho: string, c?: unknown) => {
    const body = c ? JSON.stringify(c) : "";
    const q: Record<string, string> = { app_key: k, timestamp: String(Math.floor(Date.now() / 1000)), shop_cipher: x.shop_cipher };
    q.sign = await hmac(sec, sec + caminho + Object.keys(q).sort().map((i) => i + q[i]).join("") + body + sec);
    const r = await fetch(`https://open-api.tiktokglobalshop.com${caminho}?${new URLSearchParams(q)}`, { method: metodo, headers: { "x-tts-access-token": cred.token_acesso, "Content-Type": "application/json" }, ...(body ? { body } : {}) });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || (j.code ?? 0) !== 0) throw new Error(`TikTok ${r.status} ${caminho}: ${j.code} ${String(j.message).slice(0, 400)}`);
    return j.data;
  };
  const caminho = `/product/202309/products/${item}`;
  const antes = await tts("GET", caminho);
  if (antes.status !== "ACTIVATE") return { ok: false, erro: `produto nao esta ativo (${antes.status}), nao edito`, status: antes.status };
  if ((antes.skus ?? []).some((s: any) => RE_PROIBIDO.test(s.seller_sku ?? ""))) return { ok: false, erro: "anuncio com RMAX, nao mexo" };
  const novos = new Map<string, string>(); const pulados: string[] = [];
  const real = (s: any) => (s.sales_attributes ?? []).map((a: any) => a.value_name).join(",");
  for (const s of antes.skus ?? []) { const n = padrao(s.seller_sku ?? "", real(s)); if (!n) { if (RE_MODELO.test(s.seller_sku ?? "")) pulados.push(`${s.seller_sku} [${real(s)}]`); continue; } if (n !== s.seller_sku) novos.set(String(s.id), n); }
  const dup = new Set<string>(); const vistos = new Set<string>();
  for (const s of antes.skus ?? []) { const f = novos.get(String(s.id)) ?? s.seller_sku; if (vistos.has(f)) dup.add(f); vistos.add(f); }
  if (dup.size) return { ok: false, erro: "SKU repetido apos troca: " + [...dup].join(" ; ") };
  const c = corpoTT(antes, novos);
  const base = { status: antes.status, titulo: String(antes.title).slice(0, 60), skus: (antes.skus ?? []).length, a_mudar: novos.size, pulados, exemplo: [...novos.entries()].slice(0, 3) };
  if (simular || !novos.size) return { ok: true, simulado: simular, ...base, corpo_forma: forma({ ...c, description: "..." }) };
  const { error: eb } = await db.from("zz_tiktok_produto_backup").insert({ loja_id: lojaId, product_id: String(item), produto: antes, obs: "padronizacao SKU PECHINCHA" });
  if (eb) return { ok: false, erro: "backup falhou: " + eb.message };
  await tts("PUT", caminho, c);
  await espera(6000);
  const depois = await tts("GET", caminho);
  const problemas: string[] = achatar(fotoTT(antes), fotoTT(depois));
  if (depois.status !== antes.status) problemas.push(`status ${antes.status} -> ${depois.status}`);
  let certos = 0;
  const md = new Map((depois.skus ?? []).map((s: any) => [String(s.id), s]));
  for (const s of antes.skus ?? []) {
    const d: any = md.get(String(s.id)); if (!d) { problemas.push(`sumiu sku ${s.id}`); continue; }
    const esperado = novos.get(String(s.id)) ?? s.seller_sku;
    if (d.seller_sku === esperado) certos++; else problemas.push(`seller_sku ${s.id}: esperado ${esperado}, ficou ${d.seller_sku}`);
  }
  return { ok: !problemas.length, ...base, status_depois: depois.status, audit: depois.audit ?? null, certos, problemas };
}
// body: { loja_id, item, limite? (padrao 1, max 60; ML e Shopee), simular? }
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const { data: lj } = await db.from("lojas").select("marketplace, nome").eq("id", p.loja_id).maybeSingle();
    if (!lj || !p.item) return resp({ ok: false, erro: "loja ou item" }, 400);
    const limite = Math.min(Number(p.limite ?? 1), 60), simular = p.simular === true;
    if (lj.marketplace === "tiktok_shop") return resp({ loja: lj.nome, item: p.item, ...(await tiktok(p.loja_id, String(p.item), simular)) });
    const r = lj.marketplace === "mercado_livre" ? await mercado(p.loja_id, String(p.item), limite, simular)
      : lj.marketplace === "shopee" ? await shopee(p.loja_id, String(p.item), limite, simular)
      : null;
    if (!r) return resp({ ok: false, erro: "marketplace nao suportado" }, 400);
    return resp({ ok: !r.problemas.length, loja: lj.nome, item: p.item, ...r });
  } catch (e) { return resp({ ok: false, erro: limpa(e instanceof Error ? e.message : String(e)) }); }
});
