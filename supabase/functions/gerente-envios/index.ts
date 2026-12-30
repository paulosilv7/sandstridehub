// Gerente de Operação: o que ainda não saiu no Mercado Livre (lucro_pedidos para de atualizar o envio depois da venda). SÓ LEITURA.
// Chamada pelo banco (x-fin-token). Corpo: { loja_id }. Guarda em esc_envios; pedido que já saiu não é lido de novo.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
const JA_SAIU = ["dropped_off", "picked_up", "in_hub", "in_packing_list", "out_for_delivery", "in_warehouse"];
const situacao = (st: string, sb: string) => st === "cancelled" ? "cancelado"
  : st === "pending" || sb === "buffered" ? "agendado"
  : ["ready_to_ship", "handling"].includes(st) && !JA_SAIU.includes(sb) ? "falta" : "saiu";

Deno.serve(async (req) => {
  if (req.headers.get("x-fin-token") !== await segredo()) return resp({ ok: false }, 401);
  const b: any = await req.json().catch(() => ({}));
  try {
    const { data: cr } = await db.from("credenciais_lojas").select("token_acesso, expira_em").eq("loja_id", b.loja_id ?? "").maybeSingle();
    if (!cr || new Date(cr.expira_em).getTime() < Date.now() + 150_000) throw new Error("credencial vencida, tenta na próxima");
    const { data: fila, error } = await db.rpc("esc_envios_fila", { p_loja: b.loja_id, p_limite: 450 });
    if (error) throw new Error(error.message);
    const g = async (u: string) => {
      for (let t = 0; t < 3; t++) {
        const r = await fetch("https://api.mercadolibre.com/shipments/" + u, { headers: { Authorization: `Bearer ${cr.token_acesso}` } }).catch(() => null);
        if (r?.ok) return await r.json().catch(() => null);
        if (r && r.status !== 429 && r.status < 500) return null;
        await new Promise((x) => setTimeout(x, 1500 * (t + 1)));
      }
      return null;
    };
    const linhas: any[] = []; let falhas = 0;
    for (let i = 0; i < (fila ?? []).length; i += 8) {
      await Promise.all(fila.slice(i, i + 8).map(async (p: any) => {
        const s: any = await g(p.envio);
        if (!s?.status) { falhas++; return; }
        const sit = situacao(String(s.status), String(s.substatus ?? ""));
        const prazo = sit === "falta" ? p.prazo ?? (await g(p.envio + "/sla"))?.expected_date ?? null : null;
        if (sit !== p.situacao || (s.substatus ?? null) !== p.substatus || (prazo && !p.prazo)) linhas.push({ pedido_id: p.pedido_id, situacao: sit, substatus: s.substatus ?? null, prazo, lido_em: new Date().toISOString() });
      }));
    }
    for (let i = 0; i < linhas.length; i += 200) {
      const { error: e } = await db.from("esc_envios").upsert(linhas.slice(i, i + 200), { onConflict: "pedido_id" });
      if (e) throw new Error(e.message);
    }
    return resp({ gerente_envios: true, lidos: fila?.length ?? 0, mudaram: linhas.length, falhas });
  } catch (e) { return resp({ gerente_envios: false, erro: (e as Error).message.slice(0, 300) }); }
});
