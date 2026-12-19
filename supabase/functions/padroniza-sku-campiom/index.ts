// Padroniza SOMENTE o SKU das variacoes do Campiom no Mercado Livre. 1 anuncio por chamada, com backup e conferencia antes/depois.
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
const cor = (t: string): string | null => { const x = t.trim().toLowerCase(); if (x === "preto branco" || x === "preto/branco") return "Preto/Branco"; if (x === "preto") return "Preto"; if (x === "cinza") return "Cinza"; return null; };
// SKU no padrao `[N PR ]CAMPIOM_WBX | Cor[ e Cor] | Tam`, ou null se nao der para ter certeza. 'real' = cor/tamanho que a variacao mostra no anuncio.
function padrao(sku: string, real: string): string | null {
  const m = /^\s*(?:([23])\s*(?:PR|Pares)\s+)?(?:CAMPIOM_WBX|CAMPUS)\s*\|\s*(.+?)\s*\|\s*(3[4-9]|4[0-3])(?:,0)?(?:\s+BR)?\s*$/i.exec(sku);
  if (!m) return null;
  const n = m[1] ? Number(m[1]) : 1;
  const cores = m[2].replace(/\s*\+\s*/g, " e ").split(/\s+e\s+/).map(cor);
  if (cores.length !== n || cores.some((c) => !c)) return null;
  const r = real.toLowerCase();
  const palavras = new Set(cores.join(" ").toLowerCase().replace(/\//g, " ").split(" ").filter(Boolean));
  for (const w of palavras) if (!r.includes(w)) return null;
  if (!new RegExp(`(^|\\D)${m[3]}(\\D|$)`).test(real)) return null;
  return `${n > 1 ? `${n} PR ` : ""}CAMPIOM_WBX | ${cores.join(" e ")} | ${m[3]}`;
}
const lerCred = (id: string) => db.from("credenciais_lojas").select("token_acesso, expira_em").eq("loja_id", id).maybeSingle();
async function backup(linhas: any[]) { const { error } = await db.from("zz_backup_sku_running").insert(linhas); if (error) throw new Error("backup falhou: " + error.message); }
const ML = "https://api.mercadolibre.com";
async function mercado(lojaId: string, item: string, limite: number, simular: boolean) {
  const { data: cred } = await lerCred(lojaId);
  if (!cred || new Date(cred.expira_em).getTime() - Date.now() < 120_000) throw new Error("token ML vencido, rodar a peneira antes para renovar");
  const api = async (metodo: string, path: string, corpo?: unknown) => {
    for (let t = 0; ; t++) {
      const r = await fetch(ML + path, { method: metodo, headers: { Authorization: `Bearer ${cred.token_acesso}`, ...(corpo ? { "Content-Type": "application/json" } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
      if ((r.status === 429 || r.status === 409) && t < 4) { await espera(1500 * (t + 1)); continue; }
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`ML ${r.status} ${path}: ${JSON.stringify(j).slice(0, 250).replace(/Bearer\s+\S+/g, "***")}`);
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
  if (antes.shipping?.logistic_type === "fulfillment") return { variacoes: 0, a_mudar: 0, pulados: [{ sku: "-", variacao: "Full" }], alterados: 0, problemas: ["anuncio Full, nao mexo"] };
  const alvos: any[] = [], pulados: any[] = [];
  for (const v of unidades(antes)) {
    const sku = skuDe(v ?? antes) ?? ""; if (!/CAMPIOM|CAMPUS/i.test(sku)) continue;
    const real = nome(v, antes); const novo = padrao(sku, real);
    if (!novo) { pulados.push({ sku, variacao: real }); continue; }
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
  return { variacoes: unidades(antes).length, status: depois.status, a_mudar: alvos.length, pulados, alterados, exemplo: lote[0], problemas };
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const { data: lj } = await db.from("lojas").select("marketplace, nome").eq("id", p.loja_id).maybeSingle();
    if (!lj || !p.item) return resp({ ok: false, erro: "loja ou item" }, 400);
    if (lj.marketplace !== "mercado_livre") return resp({ ok: false, erro: "so Mercado Livre" }, 400);
    const limite = Math.min(Number(p.limite ?? 1), 40), simular = p.simular === true;
    const r = await mercado(p.loja_id, String(p.item), limite, simular);
    return resp({ ok: !r.problemas.length, loja: lj.nome, item: p.item, ...r });
  } catch (e) { return resp({ ok: false, item: null, erro: e instanceof Error ? e.message.replace(/Bearer\s+\S+/g, "***") : String(e) }); }
});
