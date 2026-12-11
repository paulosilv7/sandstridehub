// Correções pontuais autorizadas: (1) skus2: SKU Preto/Branco/Branco -> Preto/Branco em 2 anúncios; (2) pto: variacoes Pto/Bco -> Preto/Branco (nome+SKU; se o ML recusar por venda, só o SKU).
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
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
const resumo = (it: any) => ({ status: it.status, qtd: it.available_quantity, preco: it.price, nvar: (it.variations ?? []).length, npic: (it.pictures ?? []).length, titulo: it.title });
const attrsSem = (o: any) => (o.attributes ?? []).filter((a: any) => a.id !== "SELLER_SKU").map((a: any) => a.value_id ? { id: a.id, value_id: a.value_id, value_name: a.value_name } : { id: a.id, value_name: a.value_name });

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const t0 = Date.now();
    if (p.acao === "pto") {
      const ITEM = "MLB5875575696"; const limite = Number(p.limite ?? 100);
      const token = await tokenML("cc30b6a0-24e5-4211-81de-721bc59e66cd"); if (!token) return resp({ ok: false, erro: "sem token" }, 400);
      const g = (await ml("GET", `/items/${ITEM}?include_attributes=all`, token)).j;
      if (g.status !== "active") return resp({ ok: false, erro: "status " + g.status });
      const antesItem = resumo(g); const vs: any[] = g.variations ?? [];
      const alvos = vs.filter((v) => corDe(v) === "Pto/Bco"); const saida: any[] = []; let feitas = 0;
      for (const v of alvos) {
        if (feitas >= limite) break; if (Date.now() - t0 > 100_000) { saida.push({ vid: v.id, pulado: "tempo" }); continue; }
        if (vs.some((o) => o.id !== v.id && corDe(o) === "Preto/Branco" && tamDe(o) === tamDe(v))) { saida.push({ vid: v.id, pulado: "colisão no mesmo tamanho" }); continue; }
        const d = (await ml("GET", `/items/${ITEM}/variations/${v.id}`, token)).j;
        const sku = attr(d, "SELLER_SKU"); const m = sku?.match(/^WMAX_WBX \| Pto\/Bco \| (\d\d)$/);
        if (!m) { saida.push({ vid: v.id, pulado: "sku inesperado", sku }); continue; }
        const novo = `WMAX_WBX | Preto/Branco | ${m[1]}`;
        const combos = (d.attribute_combinations ?? []).map((c: any) => c.id === "COLOR" ? { id: "COLOR", value_name: "Preto/Branco" } : (c.value_id ? { id: c.id, value_id: c.value_id, value_name: c.value_name } : { id: c.id, value_name: c.value_name }));
        let modo = "nome+sku";
        let e = await ml("PUT", `/items/${ITEM}/variations/${v.id}`, token, { attribute_combinations: combos, attributes: [...attrsSem(d), { id: "SELLER_SKU", value_name: novo }] });
        if (!e.ok && JSON.stringify(e.j).includes("has_bids")) { modo = "so_sku"; e = await ml("PUT", `/items/${ITEM}/variations/${v.id}`, token, { attributes: [...attrsSem(d), { id: "SELLER_SKU", value_name: novo }] }); }
        if (!e.ok) { saida.push({ vid: v.id, erro: e.http, detalhe: JSON.stringify(e.j).slice(0, 250) }); break; }
        const f = (await ml("GET", `/items/${ITEM}/variations/${v.id}`, token)).j;
        saida.push({ vid: v.id, tam: m[1], modo, cor_depois: corDe(f), sku_depois: attr(f, "SELLER_SKU"), ok: attr(f, "SELLER_SKU") === novo && (modo === "so_sku" || corDe(f) === "Preto/Branco") && JSON.stringify(d.picture_ids) === JSON.stringify(f.picture_ids) && d.available_quantity === f.available_quantity });
        feitas++;
      }
      const f2 = (await ml("GET", `/items/${ITEM}?include_attributes=all`, token)).j;
      return resp({ ok: true, alvos: alvos.length, feitas, item_igual: JSON.stringify(antesItem) === JSON.stringify(resumo(f2)), saida });
    }
    return resp({ ok: false, erro: "acao desconhecida" }, 400);
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
