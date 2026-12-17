// Padroniza SOMENTE o SKU das variacoes do Running (Shopee e ML). 1 anuncio por chamada, com backup e conferencia antes/depois.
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
const CORES = ["Preto", "Rosa", "Roxo", "Verde", "Branco"];
// Devolve o SKU no padrao, ou null se nao der para ter certeza. 'real' = cor/tamanho que a variacao mostra no anuncio.
function padrao(sku: string, real: string): string | null {
  const m = /^\s*(?:([23])\s*(?:PR|Pares)\s+)?RUNNING\s*[-|]\s*(.+?)\s*$/i.exec(sku);
  if (!m) return null;
  const n = m[1] ? Number(m[1]) : 1;
  const partes = m[2].replace(/\s+BR$/i, "").split(/\s*[|-]\s*/).filter(Boolean);
  if (partes.length !== 2) return null;
  const tam = partes.find((p) => /^3[4-9]$/.test(p)); const resto = partes.find((p) => p !== tam);
  if (!tam || !resto) return null;
  const cores = resto.split(/\s*\+\s*/).map((c) => CORES.find((x) => x.toLowerCase() === c.trim().toLowerCase()));
  if (cores.length !== n || cores.some((c) => !c)) return null;
  const r = real.toLowerCase();
  if (cores.some((c) => !r.includes(c!.toLowerCase())) || !new RegExp(`(^|\\D)${tam}(\\D|$)`).test(real)) return null;
  return `${n > 1 ? `${n} PR ` : ""}RUNNING | ${cores.join(" + ")} | ${tam}`;
}
const lerCred = (id: string) => db.from("credenciais_lojas").select("token_acesso, token_renovacao, expira_em, dados_extras").eq("loja_id", id).maybeSingle();
async function backup(linhas: any[]) { const { error } = await db.from("zz_backup_sku_running").insert(linhas); if (error) throw new Error("backup falhou: " + error.message); }

// ---- Shopee ----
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
  const { data: cred } = await lerCred(lojaId); const shopId = String((cred?.dados_extras as any)?.shop_id ?? "");
  if (!cred || !shopId || new Date(cred.expira_em).getTime() - Date.now() < 120_000) throw new Error("token Shopee vencido, rodar a peneira antes para renovar");
  const c = { token: cred.token_acesso, shopId };
  const ler = async () => ((await sh("GET", "/api/v2/product/get_model_list", c, { item_id: item })).model ?? []) as any[];
  const foto = (m: any) => JSON.stringify([m.model_name, m.tier_index, m.price_info, m.stock_info_v2?.seller_stock, m.model_status]);
  const antes = await ler();
  const alvos: any[] = [], pulados: any[] = [];
  for (const m of antes) {
    const sku = m.model_sku ?? ""; if (!/RUNNING/i.test(sku)) continue;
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

// ---- Mercado Livre ----
const ML = "https://api.mercadolibre.com";
async function mercado(lojaId: string, item: string, limite: number, simular: boolean) {
  const { data: cred } = await lerCred(lojaId);
  if (!cred || new Date(cred.expira_em).getTime() - Date.now() < 120_000) throw new Error("token ML vencido, rodar a peneira antes para renovar");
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
  const alvos: any[] = [], pulados: any[] = [];
  for (const v of unidades(antes)) {
    const sku = skuDe(v ?? antes) ?? ""; if (!/RUNNING/i.test(sku)) continue;
    const real = nome(v, antes); const novo = padrao(sku, real);
    if (!novo) { pulados.push({ sku, variacao: real }); continue; }
    if (novo !== sku) alvos.push({ id: v?.id ?? null, de: sku, para: novo });
  }
  const lote = alvos.slice(0, limite);
  if (simular || !lote.length) return { variacoes: unidades(antes).length, a_mudar: alvos.length, pulados, plano: lote.slice(0, 40), alterados: 0, problemas: [] };
  await backup(lote.map((a) => ({ loja_id: lojaId, item_id: item, variacao_id: a.id ? String(a.id) : null, sku_antes: a.de, sku_depois: a.para })));
  const erros: string[] = [];
  for (const a of lote) {
    try {
      if (a.id) {
        const atual = await api("GET", `/items/${item}/variations/${a.id}`);
        const outros = (atual.attributes ?? []).filter((x: any) => x.id !== "SELLER_SKU").map((x: any) => x.value_id ? { id: x.id, value_id: x.value_id, value_name: x.value_name } : { id: x.id, value_name: x.value_name });
        await api("PUT", `/items/${item}/variations/${a.id}`, { attributes: [...outros, { id: "SELLER_SKU", value_name: a.para }] });
      } else await api("PUT", `/items/${item}`, { attributes: [{ id: "SELLER_SKU", value_name: a.para }] });
    } catch (e) { erros.push(String(e)); break; }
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
  return { variacoes: unidades(antes).length, a_mudar: alvos.length, pulados, alterados, exemplo: lote[0], problemas };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const { data: lj } = await db.from("lojas").select("marketplace, nome").eq("id", p.loja_id).maybeSingle();
    if (!lj || !p.item) return resp({ ok: false, erro: "loja ou item" }, 400);
    const limite = Math.min(Number(p.limite ?? 1), 40), simular = p.simular === true;
    const f = lj.marketplace === "shopee" ? shopee : lj.marketplace === "mercado_livre" ? mercado : null;
    if (!f) return resp({ ok: false, erro: "marketplace sem suporte" }, 400);
    const r = await f(p.loja_id, String(p.item), limite, simular);
    return resp({ ok: !r.problemas.length, loja: lj.nome, item: p.item, ...r });
  } catch (e) { return resp({ ok: false, item: null, erro: e instanceof Error ? e.message : String(e) }); }
});
