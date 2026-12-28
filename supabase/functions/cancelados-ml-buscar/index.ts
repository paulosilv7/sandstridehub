// Cancelados do Mercado Livre pela DATA DO CANCELAMENTO (o lucro-ml-sync procura pela data da venda e perde os de venda antiga).
// Somente leitura no Mercado Livre. Só marca como cancelado o pedido que o sistema já tem. Implantar com verify_jwt=false.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const API = "https://api.mercadolibre.com";
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const chave = req.headers.get("x-lucro-token");
  if (!chave) return resp({ erro: "sem acesso" }, 403);
  const { data: ok } = await supabase.rpc("lucro_token_ok", { p: chave });
  if (ok !== true) return resp({ erro: "sem acesso" }, 403);
  const corpo: any = await req.json().catch(() => ({}));
  const desde = new Date(corpo.desde ?? Date.now() - 2 * 864e5).toISOString();
  const { data: lojas } = await supabase.from("lojas").select("id, apelido, id_externo").eq("marketplace", "mercado_livre").eq("ativa", true);
  const dias = new Set<string>();
  const saida: any[] = [];
  for (const l of lojas ?? []) {
    let lidos = 0, marcados = 0, semPedido = 0, erro: string | null = null;
    try {
      // o token é mantido em dia pelo renova-tokens
      const { data: cred } = await supabase.from("credenciais_lojas").select("token_acesso").eq("loja_id", l.id).maybeSingle();
      if (!cred) throw new Error("sem credencial");
      for (let offset = 0; offset < 5000; offset += 50) {
        const u = `${API}/orders/search?seller=${l.id_externo}&order.status=cancelled&order.date_last_updated.from=${encodeURIComponent(desde)}&sort=date_desc&limit=50&offset=${offset}`;
        const r = await fetch(u, { headers: { Authorization: `Bearer ${cred.token_acesso}`, Accept: "application/json" } });
        if (!r.ok) throw new Error(`ML ${r.status}`);
        const j: any = await r.json();
        const lista: any[] = j.results ?? [];
        if (!lista.length) break;
        lidos += lista.length;
        // só cancelamentos feitos dentro do período (pedido antigo apenas atualizado fica de fora)
        const canc = new Map<string, string>();
        for (const o of lista) {
          const em = o.cancel_detail?.date ?? o.date_last_updated;
          if (new Date(em).getTime() >= new Date(desde).getTime()) canc.set(String(o.id), new Date(em).toISOString());
        }
        if (canc.size) {
          const { data: peds, error: e } = await supabase.from("lucro_pedidos").select("id, pedido_externo, status, dia").eq("loja_id", l.id).in("pedido_externo", [...canc.keys()]);
          if (e) throw new Error(e.message);
          semPedido += canc.size - (peds?.length ?? 0);
          for (const p of (peds ?? []) as any[]) {
            if (p.status === "cancelled") continue;
            const { error: eu } = await supabase.from("lucro_pedidos").update({ status: "cancelled", cancelado_em: canc.get(String(p.pedido_externo)) }).eq("id", p.id);
            if (eu) throw new Error(eu.message);
            marcados++;
            if (p.dia) dias.add(p.dia);
          }
        }
        if (offset + 50 >= Number(j.paging?.total ?? 0)) break;
      }
    } catch (e) { erro = (e as Error).message.slice(0, 200); }
    saida.push({ loja: l.apelido, lidos, marcados, sem_pedido: semPedido, erro });
  }
  for (const d of dias) await supabase.rpc("lucro_calcular_dia", { p_dia: d });
  return resp({ ok: true, lojas: saida });
});
