// FONTE ÚNICA do "dinheiro liberado pelo marketplace" (só leitura nos marketplaces).
// Grava, por loja e por dia, o valor líquido liberado em financeiro_liberado_dia. Todo o resto do sistema (cards de
// 7/30 dias, Resultado do mês, Histórico) soma dessa tabela; ninguém mais lê "liberado" direto nos marketplaces.
// Só entra venda: ML = pagamentos de pedido (order.type = mercadolibre), já liberados; Shopee = repasses (escrow);
// TikTok = pagamentos com status PAID. Params opcionais: dias (janela relida, padrão 45). Acesso: token do Financeiro (x-fin-token).
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { tokenML, pagamentosMP } from "../_shared/ml.ts";
import { credShopee, spGet } from "../_shared/shopee.ts";
import { credTikTok, tts } from "../_shared/tiktok.ts";
import { autorizadoFin } from "../_shared/financeiro.ts";
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: any) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const DIA = 86400_000;
const diaSP = (ms: number) => new Date(ms - 3 * 3600_000).toISOString().slice(0, 10);
type Dias = Record<string, { v: number; n: number }>;
const somar = (d: Dias, dia: string, v: number) => { const x = d[dia] ?? (d[dia] = { v: 0, n: 0 }); x.v += v; x.n++; };

// ---------- Mercado Livre ----------
async function lerML(loja: any, dias: number): Promise<Dias> {
  const t = await tokenML(supabase, loja.id); if (!t) throw new Error("conexao");
  const agora = Date.now(), out: Dias = {};
  const lista = await pagamentosMP(t, { sort: "money_release_date", criteria: "asc", range: "money_release_date", begin_date: new Date(agora - dias * DIA).toISOString(), end_date: new Date(agora).toISOString(), status: "approved" });
  for (const p of lista) {
    if (p.order?.type !== "mercadolibre" || p.money_release_status !== "released" || !p.money_release_date) continue;
    const ms = new Date(p.money_release_date).getTime();
    if (ms > agora) continue;
    somar(out, diaSP(ms), num(p.transaction_details?.net_received_amount));
  }
  return out;
}

// ---------- Shopee ----------
async function lerSP(loja: any, dias: number): Promise<Dias> {
  const k = await credShopee(supabase, loja.id); if (!k) throw new Error("conexao");
  const fim = Math.floor(Date.now() / 1000), out: Dias = {};
  for (let d = 0; d < dias; d += 14) {
    const de = fim - Math.min(d + 14, dias) * 86400, ate = fim - d * 86400;
    for (let pg = 1; pg <= 60; pg++) {
      const r = await spGet("/api/v2/payment/get_escrow_list", k, { release_time_from: String(de), release_time_to: String(ate), page_size: "100", page_no: String(pg) });
      for (const e of r.escrow_list ?? []) somar(out, diaSP(num(e.escrow_release_time) * 1000), num(e.payout_amount));
      if (!r.more) break;
    }
  }
  return out;
}

// ---------- TikTok Shop ----------
async function lerTT(loja: any, dias: number): Promise<Dias> {
  const c = await credTikTok(supabase, loja.id); if (!c) throw new Error("conexao");
  const agora = Math.floor(Date.now() / 1000), out: Dias = {};
  let tok = "";
  for (let n = 0; n < 60; n++) {
    const p: Record<string, string> = { page_size: "100", sort_field: "create_time", create_time_ge: String(agora - (dias + 30) * 86400), create_time_lt: String(agora + 3600) };
    if (tok) p.page_token = tok;
    const d: any = (await tts("GET", "/finance/202309/payments", c, p)) ?? {};
    for (const x of d.payments ?? []) {
      const pt = num(x.paid_time);
      if (String(x.status) === "PAID" && pt && pt >= agora - dias * 86400) somar(out, diaSP(pt * 1000), num(x.amount?.value));
    }
    tok = d.next_page_token ?? "";
    if (!tok) break;
  }
  return out;
}

Deno.serve(async (req) => {
  if (!(await autorizadoFin(req, supabase, false))) return resp({ ok: false, erro: "sem acesso" }, 403);
  try {
    const c: any = await req.json().catch(() => ({}));
    const dias = Math.min(Math.max(Number(c.dias) || 45, 8), 120);
    const hoje = diaSP(Date.now()), inicio = diaSP(Date.now() - dias * DIA);
    const { data: lojas } = await supabase.from("lojas").select("id, apelido, marketplace").eq("ativa", true).in("marketplace", ["mercado_livre", "shopee", "tiktok_shop"]);
    const out: any[] = [];
    await Promise.all((lojas ?? []).map(async (l: any) => {
      try {
        const d = l.marketplace === "mercado_livre" ? await lerML(l, dias) : l.marketplace === "shopee" ? await lerSP(l, dias) : await lerTT(l, dias);
        // só troca o período relido, depois de a leitura ter dado certo
        await supabase.from("financeiro_liberado_dia").delete().eq("loja_id", l.id).gte("dia", inicio);
        const linhas = Object.entries(d).filter(([dia]) => dia >= inicio && dia <= hoje).map(([dia, x]) => ({ loja_id: l.id, dia, valor: r2(x.v), qtd: x.n, coletado_em: new Date().toISOString() }));
        if (linhas.length) { const { error } = await supabase.from("financeiro_liberado_dia").insert(linhas); if (error) throw new Error(error.message); }
        out.push({ loja: l.apelido, dias: linhas.length, total: r2(linhas.reduce((s, x) => s + x.valor, 0)) });
      } catch (e) { out.push({ loja: l.apelido, erro: (e as Error).message.slice(0, 120) }); }
    }));
    // Histórico mensal: o "recebido" dos meses cobertos pela janela é a soma da tabela diária (não lê o marketplace de novo)
    const meses = [...new Set([hoje.slice(0, 7), diaSP(Date.now() - 31 * DIA).slice(0, 7)])].filter((m) => m + "-01" >= inicio);
    for (const mes of meses) {
      const ini = mes + "-01", [a, m] = mes.split("-").map(Number), fim = m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, "0")}-01`;
      const { data: dd } = await supabase.from("financeiro_liberado_dia").select("loja_id, valor, qtd").gte("dia", ini).lt("dia", fim);
      for (const l of lojas ?? []) {
        const mp = l.marketplace === "mercado_livre" ? "ml" : l.marketplace === "shopee" ? "sp" : "tt";
        const mine = (dd ?? []).filter((x: any) => x.loja_id === l.id);
        if (out.find((o) => o.loja === l.apelido)?.erro) continue;
        const rec = r2(mine.reduce((s: number, x: any) => s + Number(x.valor), 0)), n = mine.reduce((s: number, x: any) => s + x.qtd, 0);
        const { data: ex } = await supabase.from("financeiro_hist_coleta").select("dados").eq("mes", mes).eq("mp", mp).eq("loja", l.apelido).eq("parte", 0).maybeSingle();
        await supabase.from("financeiro_hist_coleta").upsert({ mes, mp, loja: l.apelido, parte: 0, dados: { ...(ex?.dados ?? {}), recebido: rec, recebido_n: n }, coletado_em: new Date().toISOString() });
      }
    }
    return resp({ ok: true, dias, out });
  } catch (e) { return resp({ ok: false, erro: (e as Error).message }, 500); }
});
