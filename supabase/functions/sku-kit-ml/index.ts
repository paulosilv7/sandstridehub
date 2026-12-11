// Kits WMAX (ML): padroniza a cor no SKU "2 PR WMAX_WBX | A e B | NN": cores coladas por "/" viram "A e B" e " + " vira " e ". SÓ o atributo SELLER_SKU. Confere antes/depois.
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
const MAPA: Record<string, string> = {
  "Preto/Branco/Verde": "Preto/Branco e Verde", "Preto/Branco/Branco": "Preto/Branco e Branco", "Branco/Branco": "Branco e Branco", "Branco/Verde": "Branco e Verde",
  "Verde/Branco": "Verde e Branco", "Vermelho/Branco": "Vermelho e Branco", "Vermelho/Preto/Branco": "Vermelho e Preto/Branco",
};
const RE = /^2 PR WMAX_WBX \| ([^|]+?) \| (\d\d)$/;
function novo(s: string): string | null {
  const m = s.match(RE); if (!m) return null;
  let cor = m[1];
  if (MAPA[cor]) cor = MAPA[cor]; else if (/ \+ /.test(cor)) cor = cor.replace(/ \+ /g, " e "); else return null;
  return `2 PR WMAX_WBX | ${cor} | ${m[2]}`;
}
const resumo = (it: any) => ({ status: it.status, qtd: it.available_quantity, preco: it.price, nvar: (it.variations ?? []).length, npic: (it.pictures ?? []).length, titulo: it.title });

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const token = await tokenML(String(p.loja_id)); if (!token) return resp({ ok: false, erro: "sem token" }, 400);
    const t0 = Date.now(); const out: any[] = [];
    for (const id of (p.itens ?? []).slice(0, 20)) {
      if (Date.now() - t0 > 100_000) { out.push({ id, pulado: "tempo" }); continue; }
      const g = await ml("GET", `/items/${id}?include_attributes=all`, token);
      if (!g.ok) { out.push({ id, erro: `leitura ${g.http}` }); continue; }
      const it = g.j; if (it.status !== "active") { out.push({ id, pulado: it.status }); continue; }
      const antes = resumo(it); const vs: any[] = it.variations ?? [];
      if (!vs.length) {
        const sku = attr(it, "SELLER_SKU"); const n = sku ? novo(sku) : null;
        if (!n) { out.push({ id, pulado: "sem mudança", sku }); continue; }
        const e = await ml("PUT", `/items/${id}`, token, { attributes: [{ id: "SELLER_SKU", value_name: n }] });
        if (!e.ok) { out.push({ id, erro: `escrita ${e.http}`, detalhe: JSON.stringify(e.j).slice(0, 200) }); continue; }
        const f = (await ml("GET", `/items/${id}?include_attributes=all`, token)).j;
        out.push({ id, de: sku, para: n, gravou: attr(f, "SELLER_SKU") === n, igual: JSON.stringify(antes) === JSON.stringify(resumo(f)) });
      } else {
        let feitas = 0, falhas = 0;
        for (const v of vs) {
          const sku = attr(v, "SELLER_SKU"); const n = sku ? novo(sku) : null; if (!n) continue;
          const d = (await ml("GET", `/items/${id}/variations/${v.id}`, token)).j;
          const outros = (d.attributes ?? []).filter((a: any) => a.id !== "SELLER_SKU").map((a: any) => a.value_id ? { id: a.id, value_id: a.value_id, value_name: a.value_name } : { id: a.id, value_name: a.value_name });
          const e = await ml("PUT", `/items/${id}/variations/${v.id}`, token, { attributes: [...outros, { id: "SELLER_SKU", value_name: n }] });
          if (!e.ok) { falhas++; continue; }
          const f = (await ml("GET", `/items/${id}/variations/${v.id}`, token)).j;
          if (attr(f, "SELLER_SKU") === n) feitas++; else falhas++;
        }
        const f2 = (await ml("GET", `/items/${id}?include_attributes=all`, token)).j;
        out.push({ id, tipo: "variacoes", feitas, falhas, igual: JSON.stringify(antes) === JSON.stringify(resumo(f2)), gravou: falhas === 0 && feitas > 0 });
      }
    }
    return resp({ ok: true, resultado: out });
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
