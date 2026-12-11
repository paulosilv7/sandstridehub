// LEITURA: cor, SKU e fotos de anúncios do ML. Quem chama: banco (x-fin-token). Não escreve nada.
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
const attr = (o: any, id: string): string | null => (o?.attributes ?? []).find((a: any) => a.id === id)?.value_name ?? null;
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const token = await tokenML(String(p.loja_id));
    if (!token) return resp({ ok: false, erro: "sem token" }, 400);
    const out: any[] = [];
    for (const id of (p.itens ?? []).slice(0, 20)) {
      const r = await fetch(`${ML_API}/items/${id}?include_attributes=all`, { headers: { Authorization: `Bearer ${token}` } });
      const it: any = await r.json().catch(() => ({}));
      if (!r.ok) { out.push({ id, erro: r.status }); continue; }
      const vs: any[] = it.variations ?? [];
      const lin = vs.map((v: any) => ({ cor: (v.attribute_combinations ?? []).find((c: any) => c.id === "COLOR")?.value_name ?? (v.attribute_combinations ?? []).map((c: any) => c.value_name).join("/"), tam: (v.attribute_combinations ?? []).find((c: any) => c.id === "SIZE")?.value_name ?? null, sku: attr(v, "SELLER_SKU"), mc: attr(v, "MAIN_COLOR"), qtd: v.available_quantity }));
      out.push({ id, titulo: it.title, status: it.status, qtd: it.available_quantity, cor: attr(it, "COLOR"), cor_principal: attr(it, "MAIN_COLOR"), sku: attr(it, "SELLER_SKU"), nvar: vs.length, cores_do_anuncio: [...new Set(lin.map((l) => l.cor))], vars: p.filtro ? lin.filter((l) => new RegExp(p.filtro, "i").test(l.cor ?? "")) : undefined, fotos: (it.pictures ?? []).slice(0, 3).map((x: any) => x.secure_url) });
    }
    return resp({ ok: true, itens: out });
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
