// LEITURA: devolve family_id, user_product_id, status e vendas de anuncios ML, um por vez. Nao escreve nada. body: { loja_id, itens: string[] (ate 100) }
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em").eq("loja_id", p.loja_id).maybeSingle();
    if (!cred || new Date(cred.expira_em).getTime() - Date.now() < 120_000) return resp({ ok: false, erro: "token vencido" });
    const ids: string[] = (p.itens ?? []).map(String).filter((x: string) => /^MLB\d+$/.test(x)).slice(0, 100);
    const out: any[] = []; const erros: any[] = [];
    const t0 = Date.now();
    for (const id of ids) {
      if (Date.now() - t0 > 90_000) { erros.push({ id, erro: "tempo" }); continue; }
      const r = await fetch(`https://api.mercadolibre.com/items/${id}`, { headers: { Authorization: `Bearer ${cred.token_acesso}` } });
      const b: any = await r.json().catch(() => null);
      if (!r.ok || !b) { erros.push({ id, http: r.status }); continue; }
      out.push({ id, status: b.status, family_id: b.family_id, family_name: b.family_name, user_product_id: b.user_product_id, sold: b.sold_quantity, qtd: b.available_quantity });
    }
    return resp({ ok: true, itens: out, erros });
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message.slice(0, 200) : String(e) }); }
});
