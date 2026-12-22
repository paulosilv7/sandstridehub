// Linha W-BOX (WMAX, FOOTWEAR, CAMPIOM; CAMPUS = Campiom) no TikTok: troca SOMENTE o seller_sku via edicao completa do produto, com backup do produto inteiro e conferencia antes/depois. So edita produto ATIVO.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const PADRAO = "6lo1ttda2b1bf";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const limpa = (t: string) => t.replace(/sign=[0-9a-f]{20,}/g, "sign=***").replace(/eyJ[A-Za-z0-9_.\-]{20,}/g, "***").slice(0, 600);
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
const CORES: Record<string, string> = { preto: "Preto", branco: "Branco", caramelo: "Caramelo", verde: "Verde", vermelho: "Vermelho", azul: "Azul", cinza: "Cinza", "preto/branco": "Preto/Branco" };
const abre = (t: string) => t.toLowerCase().replace(/pto/g, "preto").replace(/bco/g, "branco");
const cor = (t: string): string | null => CORES[abre(t.trim())] ?? null;
// SKU no padrao `[N PR ]MODELO_WBX | Cor[ e Cor] | Tam`, ou null se nao der para ter certeza. 'real' = cor/tamanho que a variacao mostra no anuncio.
function padrao(sku: string, real: string): string | null {
  const m = /^\s*(?:([23])\s*(?:PR|Pares)\s+)?(WMAX|FOOTWEAR|CAMPIOM|CAMPUS)(?:_WBX)?\s*[|-]\s*(.+?)\s*[|-]\s*(3[4-9]|4[0-3])(?:,0)?(?:\s+BR)?\s*$/i.exec(sku);
  if (!m) return null;
  const n = m[1] ? Number(m[1]) : 1;
  const ALIAS: Record<string, string> = { "verde água": "Verde", "verde agua": "Verde", "preto/preto": "Preto", "preto/azul": "Azul", "preto/vermelho": "Vermelho", "branco/vermelho": "Vermelho" };
  const cores = m[3].split(/\s+e\s+|\s*\+\s*/i).map((t) => { const k = abre(t.trim()); return ALIAS[k] ?? cor(t); });
  if (cores.length !== n || cores.some((c) => !c)) return null;
  const r = abre(real);
  const palavras = new Set(cores.join(" ").toLowerCase().replace(/\//g, " ").split(" ").filter(Boolean));
  for (const w of palavras) if (!r.includes(w)) return null;
  if (!new RegExp(`(^|\\D)${m[4]}(\\D|$)`).test(real)) return null;
  const modelo = m[2].toUpperCase() === "CAMPUS" ? "CAMPIOM" : m[2].toUpperCase();
  return `${n > 1 ? `${n} PR ` : ""}${modelo}_WBX | ${cores.join(" e ")} | ${m[4]}`;
}
const forma = (o: any, d = 0): any => {
  if (Array.isArray(o)) return o.length ? [forma(o[0], d + 1), `(+${o.length - 1})`] : [];
  if (o && typeof o === "object") return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, d > 4 ? "..." : forma(v, d + 1)]));
  if (typeof o === "string") return o.length > 30 ? o.slice(0, 30) + "..." : o;
  return o;
};
const vazio = (v: any) => v === undefined || v === null || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);
const limp = (o: any) => { for (const k of Object.keys(o)) if (vazio(o[k])) delete o[k]; return o; };
// corpo da edicao completa a partir da leitura do produto; troca so seller_sku
function corpo(prod: any, novos: Map<string, string>) {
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
// o que precisa ficar igual depois da edicao (tudo menos seller_sku)
const foto = (p: any) => JSON.stringify([
  p.title, p.description, p.brand?.id, (p.category_chains ?? []).map((c: any) => c.id), (p.main_images ?? []).map((i: any) => i.uri), p.video?.id ?? null,
  p.package_weight?.value, p.package_dimensions && [p.package_dimensions.length, p.package_dimensions.width, p.package_dimensions.height],
  (p.product_attributes ?? []).map((a: any) => [a.id, (a.values ?? []).map((v: any) => v.id ?? v.name)]), p.size_chart?.template?.id ?? null, p.size_chart?.image?.uri ?? null,
  (p.skus ?? []).map((s: any) => [s.id, s.price?.sale_price, s.price?.currency, (s.inventory ?? []).map((i: any) => `${i.warehouse_id}:${i.quantity}`).sort(), (s.sales_attributes ?? []).map((a: any) => [a.id, a.value_name, a.sku_img?.uri ?? null]), s.sku_weight?.value, s.identifier_code ?? null]).sort((a: any, b: any) => String(a[0]).localeCompare(String(b[0]))),
]);
const achatar = (a: string, b: string) => { const A = JSON.parse(a), B = JSON.parse(b), d: string[] = []; const sa = A[A.length - 1] as any[], sb = B[B.length - 1] as any[]; A.slice(0, -1).forEach((x: any, i: number) => { if (JSON.stringify(x) !== JSON.stringify(B[i])) d.push(`campo ${i} do produto mudou`); }); sa.forEach((x, i) => { if (JSON.stringify(x) !== JSON.stringify(sb[i])) d.push(`variacao ${x[0]} mudou`); }); if (sa.length !== sb.length) d.push(`variacoes ${sa.length} -> ${sb.length}`); return d; };
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    if (!p.loja_id || !p.item_id) return resp({ ok: false, erro: "parametros" }, 400);
    const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", p.loja_id).maybeSingle();
    if (!cred || new Date(cred.expira_em).getTime() - Date.now() < 120_000) return resp({ ok: false, erro: "token vencido" });
    const x = cred.dados_extras as any; const k = x?.app_key ?? PADRAO;
    const sec = Deno.env.get(`TIKTOK_SECRET_${k}`) ?? (k === PADRAO ? (Deno.env.get("TIKTOK_APP_SECRET") ?? "") : "");
    const tts = async (metodo: string, caminho: string, c?: unknown) => {
      const body = c ? JSON.stringify(c) : "";
      const q: Record<string, string> = { app_key: k, timestamp: String(Math.floor(Date.now() / 1000)), shop_cipher: x.shop_cipher };
      q.sign = await hmac(sec, sec + caminho + Object.keys(q).sort().map((i) => i + q[i]).join("") + body + sec);
      const r = await fetch(`https://open-api.tiktokglobalshop.com${caminho}?${new URLSearchParams(q)}`, { method: metodo, headers: { "x-tts-access-token": cred.token_acesso, "Content-Type": "application/json" }, ...(body ? { body } : {}) });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || (j.code ?? 0) !== 0) throw new Error(`TikTok ${r.status} ${caminho}: ${j.code} ${String(j.message).slice(0, 400)}`);
      return j.data;
    };
    const caminho = `/product/202309/products/${p.item_id}`;
    const antes = await tts("GET", caminho);
    const novos = new Map<string, string>();
    const pulados: string[] = [];
    if (antes.status !== "ACTIVATE") return resp({ ok: false, erro: `produto nao esta ativo (${antes.status}), nao edito`, status: antes.status });
    const real = (s: any) => (s.sales_attributes ?? []).map((a: any) => a.value_name).join(",");
    for (const s of antes.skus ?? []) { const n = padrao(s.seller_sku ?? "", real(s)); if (!n) { if (/WMAX|FOOTWEAR|CAMPIOM|CAMPUS/i.test(s.seller_sku ?? "")) pulados.push(`${s.seller_sku} [${real(s)}]`); continue; } if (n !== s.seller_sku) novos.set(String(s.id), n); }
    const dup = new Set<string>(); const vistos = new Set<string>();
    for (const s of antes.skus ?? []) { const f = novos.get(String(s.id)) ?? s.seller_sku; if (vistos.has(f)) dup.add(f); vistos.add(f); }
    if (dup.size) return resp({ ok: false, erro: "SKU repetido apos troca: " + [...dup].join(" ; ") });
    const c = corpo(antes, novos);
    const base = { status: antes.status, titulo: String(antes.title).slice(0, 60), skus: (antes.skus ?? []).length, a_mudar: novos.size, pulados, exemplo: [...novos.entries()].slice(0, 3) };
    if (p.simular || !novos.size) return resp({ ok: true, simulado: !!p.simular, ...base, corpo_forma: forma({ ...c, description: "..." }) });
    // backup do produto inteiro antes de mexer
    const { error: eb } = await db.from("zz_tiktok_produto_backup").insert({ loja_id: p.loja_id, product_id: String(p.item_id), produto: antes, obs: "padronizacao SKU W-BOX" });
    if (eb) return resp({ ok: false, erro: "backup falhou: " + eb.message });
    await tts("PUT", caminho, c);
    await espera(6000);
    const depois = await tts("GET", caminho);
    const problemas: string[] = achatar(foto(antes), foto(depois));
    if (depois.status !== antes.status) problemas.push(`status ${antes.status} -> ${depois.status}`);
    let certos = 0;
    const md = new Map((depois.skus ?? []).map((s: any) => [String(s.id), s]));
    for (const s of antes.skus ?? []) {
      const d: any = md.get(String(s.id)); if (!d) { problemas.push(`sumiu sku ${s.id}`); continue; }
      const esperado = novos.get(String(s.id)) ?? s.seller_sku;
      if (d.seller_sku === esperado) certos++; else problemas.push(`seller_sku ${s.id}: esperado ${esperado}, ficou ${d.seller_sku}`);
    }
    return resp({ ok: !problemas.length, ...base, status_depois: depois.status, audit: depois.audit ?? null, certos, problemas });
  } catch (e) { return resp({ ok: false, erro: limpa(e instanceof Error ? e.message : String(e)) }); }
});
