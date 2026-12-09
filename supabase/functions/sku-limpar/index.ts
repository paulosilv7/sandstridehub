// Limpa SKU de anúncios ATIVOS do ML: tira " BR" do fim e troca Verde/Água por Verde. Quem chama: banco (x-fin-token).
// Ações: ver (leitura, 1 anúncio) | limpar (escreve SÓ o atributo SELLER_SKU, 1 por vez, e confere antes/depois).
// Nunca manda lista de variações. Anúncio com variações é editado por variação.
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
const RE_VA = /verde\s*\/\s*[aá]gua/gi;
const novoSku = (s: string) => s.replace(RE_VA, "Verde").replace(/\s+BR\s*$/i, "");
const resumo = (it: any) => ({ status: it.status, sub: it.sub_status, qtd: it.available_quantity, preco: it.price, nvar: (it.variations ?? []).length, nattr: (it.attributes ?? []).length, npic: (it.pictures ?? []).length });

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const token = await tokenML(String(p.loja_id));
    if (!token) return resp({ ok: false, erro: "sem token" }, 400);
    const ids: string[] = (p.itens ?? []).slice(0, 25);
    const t0 = Date.now();
    const saida: any[] = [];
    for (const id of ids) {
      if (Date.now() - t0 > 100_000) { saida.push({ id, pulado: "tempo" }); continue; }
      const r = await ml("GET", `/items/${id}?include_attributes=all`, token);
      if (!r.ok) { saida.push({ id, erro: `leitura http ${r.http}` }); continue; }
      const it = r.j;
      if (it.status !== "active") { saida.push({ id, pulado: `status ${it.status}` }); continue; }
      const antes = resumo(it);
      const vs: any[] = it.variations ?? [];
      if (p.acao === "ver") {
        saida.push({ id, antes, sku_attr: attr(it, "SELLER_SKU"), seller_custom_field: it.seller_custom_field ?? null, var_sku: vs.slice(0, 2).map((v) => attr(v, "SELLER_SKU")) });
        continue;
      }
      if (p.acao !== "limpar") return resp({ ok: false, erro: "acao desconhecida" }, 400);
      if (vs.length) {
        // anúncio com variações: uma por vez, só o atributo SELLER_SKU da variação
        let feitas = 0, falhas = 0, jaOk = 0; const erros: any[] = [];
        for (const v of vs) {
          const sku = attr(v, "SELLER_SKU"); if (!sku) continue;
          const n = novoSku(sku); if (n === sku) { jaOk++; continue; }
          const d = await ml("GET", `/items/${id}/variations/${v.id}`, token);
          if (!d.ok) { falhas++; continue; }
          const outros = (d.j.attributes ?? []).filter((a: any) => a.id !== "SELLER_SKU").map((a: any) => a.value_id ? { id: a.id, value_id: a.value_id, value_name: a.value_name } : { id: a.id, value_name: a.value_name });
          const e = await ml("PUT", `/items/${id}/variations/${v.id}`, token, { attributes: [...outros, { id: "SELLER_SKU", value_name: n }] });
          if (e.ok) feitas++; else { falhas++; if (erros.length < 2) erros.push({ http: e.http, erro: JSON.stringify(e.j).slice(0, 200) }); }
        }
        const f = (await ml("GET", `/items/${id}?include_attributes=all`, token)).j;
        const depois = resumo(f);
        saida.push({ id, tipo: "variacoes", feitas, falhas, ja_ok: jaOk, erros, igual: JSON.stringify({ ...antes, nattr: 0 }) === JSON.stringify({ ...depois, nattr: 0 }), antes, depois });
        continue;
      }
      const sku = attr(it, "SELLER_SKU") ?? it.seller_custom_field ?? null;
      if (!sku) { saida.push({ id, pulado: "sem sku" }); continue; }
      const n = novoSku(sku);
      if (n === sku) { saida.push({ id, ja_ok: true }); continue; }
      const e = await ml("PUT", `/items/${id}`, token, { attributes: [{ id: "SELLER_SKU", value_name: n }] });
      if (!e.ok) { saida.push({ id, erro: `escrita http ${e.http}`, detalhe: JSON.stringify(e.j).slice(0, 250) }); continue; }
      const f = (await ml("GET", `/items/${id}?include_attributes=all`, token)).j;
      const depois = resumo(f);
      const skuDepois = attr(f, "SELLER_SKU"); const scfDepois = f.seller_custom_field ?? null;
      const igual = JSON.stringify(antes) === JSON.stringify(depois);
      saida.push({ id, de: sku, para: n, sku_depois: skuDepois, scf_depois: scfDepois, gravou: skuDepois === n, igual, antes: igual ? undefined : antes, depois: igual ? undefined : depois });
    }
    return resp({ ok: true, resultado: saida });
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
