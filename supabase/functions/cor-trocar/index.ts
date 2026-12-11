// Troca o NOME DA COR (e o SKU) de variações, SOMENTE nos 3 anúncios autorizados. Uma variação por vez, confere antes/depois.
// Nunca manda lista de variações do anúncio. Só PUT /items/{id}/variations/{vid}.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const PERMITIDOS = ["MLB4069185939", "MLB6233836050", "MLB6239338964"];
const LOJA = "cc30b6a0-24e5-4211-81de-721bc59e66cd";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function segredo(): Promise<string> {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
const ML_API = "https://api.mercadolibre.com";
const ML_ID = Deno.env.get("ML_CLIENT_ID") ?? "7039466443806040";
const ML_SECRET = Deno.env.get("ML_CLIENT_SECRET") ?? "";
async function tokenML(lojaId: string): Promise<string | null> {
  const ler = () => db.from("credenciais_lojas").select("token_acesso, token_renovacao, expira_em").eq("loja_id", lojaId).maybeSingle();
  const valido = (c: any) => !!c?.expira_em && new Date(c.expira_em).getTime() - Date.now() > 60_000;
  const { data: c } = await ler();
  if (valido(c)) return c!.token_acesso;
  if (!c?.token_renovacao) return null;
  const r = await fetch(`${ML_API}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ grant_type: "refresh_token", client_id: ML_ID, client_secret: ML_SECRET, refresh_token: c.token_renovacao }) });
  const t: any = await r.json().catch(() => ({}));
  if (r.ok) {
    await db.from("credenciais_lojas").update({ token_acesso: t.access_token, token_renovacao: t.refresh_token ?? c.token_renovacao, expira_em: new Date(Date.now() + (t.expires_in ?? 21600) * 1000).toISOString(), atualizado_em: new Date().toISOString() }).eq("loja_id", lojaId);
    return t.access_token;
  }
  const { data: o } = await ler();
  return valido(o) ? o!.token_acesso : null;
}
const espera = (ms: number) => new Promise((s) => setTimeout(s, ms));
async function ml(metodo: string, path: string, token: string, corpo?: unknown) {
  for (let t = 0; ; t++) {
    const r = await fetch(ML_API + path, { method: metodo, headers: { Authorization: `Bearer ${token}`, ...(corpo ? { "Content-Type": "application/json" } : {}) }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
    if ((r.status === 429 || r.status === 409) && t < 4) { await espera(1200 * (t + 1)); continue; }
    const j: any = await r.json().catch(() => ({}));
    return { ok: r.ok, http: r.status, j };
  }
}
const attr = (o: any, id: string): string | null => (o?.attributes ?? []).find((a: any) => a.id === id)?.value_name ?? null;
const corDe = (v: any) => (v.attribute_combinations ?? []).find((c: any) => c.id === "COLOR")?.value_name ?? null;
const tamDe = (v: any) => (v.attribute_combinations ?? []).find((c: any) => c.id === "SIZE")?.value_name ?? null;
const foto = (v: any) => JSON.stringify(v.picture_ids ?? []);
const foto_ok = (a: any, b: any) => foto(a) === foto(b);
const resumo = (it: any) => ({ status: it.status, preco: it.price, nvar: (it.variations ?? []).length, qtd: it.available_quantity, npic: (it.pictures ?? []).length });

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const item = String(p.item); const de = String(p.de); const para = String(p.para);
    if (!PERMITIDOS.includes(item)) return resp({ ok: false, erro: "anúncio não autorizado" }, 400);
    if (!((de === "Preto" && para === "Preto/Branco") || (de === "Preto/Preto" && para === "Preto"))) return resp({ ok: false, erro: "troca não autorizada" }, 400);
    const token = await tokenML(LOJA);
    if (!token) return resp({ ok: false, erro: "sem token" }, 400);
    const limite = Number(p.limite ?? 100); const tams: string[] | null = p.tams ?? null;
    const t0 = Date.now();
    const g = await ml("GET", `/items/${item}?include_attributes=all`, token);
    if (!g.ok) return resp({ ok: false, erro: `leitura http ${g.http}` });
    const it = g.j; if (it.status !== "active") return resp({ ok: false, erro: "status " + it.status });
    const antesItem = resumo(it);
    const vsAntes: any[] = it.variations ?? [];
    // não pode haver colisão: a cor de destino já existir no mesmo tamanho
    const alvos = vsAntes.filter((v) => corDe(v) === de && (!tams || tams.some((t) => (tamDe(v) ?? "").startsWith(t))));
    const colisao = alvos.filter((v) => vsAntes.some((o) => o.id !== v.id && corDe(o) === para && tamDe(o) === tamDe(v)));
    if (colisao.length) return resp({ ok: false, erro: "colisão: já existe a cor de destino no mesmo tamanho", n: colisao.length });
    const saida: any[] = [];
    let feitas = 0;
    for (const v of alvos) {
      if (feitas >= limite) break;
      if (Date.now() - t0 > 100_000) { saida.push({ vid: v.id, pulado: "tempo" }); continue; }
      const d = await ml("GET", `/items/${item}/variations/${v.id}`, token);
      if (!d.ok) { saida.push({ vid: v.id, erro: `leitura var ${d.http}` }); continue; }
      const dv = d.j; const skuAntes = attr(dv, "SELLER_SKU"); const tam = tamDe(dv);
      const combos = (dv.attribute_combinations ?? []).map((c: any) => c.id === "COLOR" ? { id: "COLOR", value_name: para } : (c.value_id ? { id: c.id, value_id: c.value_id, value_name: c.value_name } : { id: c.id, value_name: c.value_name }));
      const outros = (dv.attributes ?? []).filter((a: any) => a.id !== "SELLER_SKU").map((a: any) => a.value_id ? { id: a.id, value_id: a.value_id, value_name: a.value_name } : { id: a.id, value_name: a.value_name });
      const skuNovo = skuAntes ? skuAntes.split("|").map((s: string, i: number) => i === 1 ? ` ${para} ` : s).join("|") : null;
      if (!skuAntes || !/^WMAX_WBX \| /.test(skuAntes) || skuAntes.split("|")[1].trim() !== de) { saida.push({ vid: v.id, pulado: "sku inesperado", sku: skuAntes }); continue; }
      const e = await ml("PUT", `/items/${item}/variations/${v.id}`, token, { attribute_combinations: combos, attributes: [...outros, { id: "SELLER_SKU", value_name: skuNovo }] });
      if (!e.ok) { saida.push({ vid: v.id, erro: `escrita http ${e.http}`, detalhe: JSON.stringify(e.j).slice(0, 300) }); break; }
      const f = await ml("GET", `/items/${item}/variations/${v.id}`, token);
      const fv = f.j;
      saida.push({ vid: v.id, tam, cor_antes: de, cor_depois: corDe(fv), sku_antes: skuAntes, sku_depois: attr(fv, "SELLER_SKU"), fotos_iguais: foto_ok(dv, fv), qtd_antes: dv.available_quantity, qtd_depois: fv.available_quantity, preco_igual: dv.price === fv.price, ok: corDe(fv) === para && attr(fv, "SELLER_SKU") === skuNovo && foto_ok(dv, fv) && dv.available_quantity === fv.available_quantity });
      feitas++;
    }
    const f2 = (await ml("GET", `/items/${item}?include_attributes=all`, token)).j;
    const depoisItem = resumo(f2);
    return resp({ ok: true, item, de, para, alvos: alvos.length, feitas, item_antes: antesItem, item_depois: depoisItem, item_igual: JSON.stringify(antesItem) === JSON.stringify(depoisItem), todas_ok: saida.every((s) => s.ok), saida });
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
