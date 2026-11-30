// Financeiro > Recebimentos: lê o que os marketplaces informam sobre dinheiro (só leitura, nada é gravado).
// Mercado Livre: a liberar (valor e data informados pelo ML) e pagamentos em mediação.
// "Liberado/pago nos últimos 7 e 30 dias" NÃO é lido aqui: vem da tabela financeiro_liberado_dia (fonte única, escrita por financeiro-recebido-mes).
// Shopee: a liberar (total, sem data), liberado (extrato de repasse) e devoluções abertas. TikTok: pago ao banco e valor retido; não informa "a liberar".
// Regra: só entra valor que o marketplace informa como fato. O resultado fica em cache por 10 minutos (financeiro_cache); "force" ignora o cache.
// Quem pode chamar: apenas Paulo e Lucas (login). Valores líquidos (net_received_amount), em reais.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { tokenML, pagamentosMP } from "../_shared/ml.ts";
import { credShopee, spGet } from "../_shared/shopee.ts";
import { credTikTok, tts } from "../_shared/tiktok.ts";
import { autorizadoFin } from "../_shared/financeiro.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-fin-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: any) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const DIA = 86400_000;
const liquido = (p: any) => Number(p?.transaction_details?.net_received_amount ?? 0);
// dia (AAAA-MM-DD) no horário de São Paulo
const diaSP = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3600_000).toISOString().slice(0, 10);
const isoSP = (ms: number) => new Date(ms).toISOString();

async function lerLoja(loja: any) {
  const token = await tokenML(supabase, loja.id);
  if (!token) return { id: loja.id, nome: loja.nome, erro: "conexão precisa ser refeita" };
  const agora = Date.now();
  const [futuros, med, chb] = await Promise.all([
    pagamentosMP(token, { sort: "money_release_date", criteria: "asc", range: "money_release_date", begin_date: isoSP(agora), end_date: isoSP(agora + 120 * DIA), status: "approved" }),
    pagamentosMP(token, { sort: "date_created", criteria: "desc", status: "in_mediation" }),
    pagamentosMP(token, { sort: "date_created", criteria: "desc", status: "charged_back" }),
  ]);
  const lib: Record<string, number> = {};
  let arec = 0;
  for (const p of futuros) {
    // só venda do Mercado Livre (mesmo critério do coletor financeiro-recebido-mes)
    if (p.order?.type !== "mercadolibre") continue;
    if (!p.money_release_date || new Date(p.money_release_date).getTime() <= agora) continue;
    const v = liquido(p);
    arec += v;
    const d = diaSP(p.money_release_date);
    lib[d] = r2((lib[d] ?? 0) + v);
  }
  const disputa = [...med, ...chb];
  return {
    id: loja.id, nome: loja.nome,
    a_receber: r2(arec), liberacoes: lib,
    disputa: { qtd: disputa.length, valor: r2(disputa.reduce((s, p) => s + liquido(p), 0)) },
  };
}


// ---------- Shopee ----------
// janelas de até 14 dias (limite da Shopee por consulta), da mais recente para a mais antiga
function janelas(dias: number): Array<[number, number]> {
  const fim = Math.floor(Date.now() / 1000), out: Array<[number, number]> = [];
  for (let d = 0; d < dias; d += 14) out.push([fim - Math.min(d + 14, dias) * 86400, fim - d * 86400]);
  return out;
}
const SP_ABERTAS = new Set(["REQUESTED", "ACCEPTED", "JUDGING", "PROCESSING", "SELLER_DISPUTE"]);
async function lerShopee(loja: any) {
  const c = await credShopee(supabase, loja.id);
  if (!c) return { id: loja.id, nome: loja.nome, erro: "conexão precisa ser refeita" };
  const [visao, devol] = await Promise.all([
    spGet("/api/v2/payment/get_income_overview", c, {}),
    (async () => {
      const abertas = new Map<string, number>();
      for (const [de, ate] of janelas(60)) {
        for (let p = 0; p < 20; p++) {
          const r = await spGet("/api/v2/returns/get_return_list", c, { page_no: String(p), page_size: "100", create_time_from: String(de), create_time_to: String(ate) });
          const l: any[] = r.return ?? [];
          for (const x of l) if (SP_ABERTAS.has(String(x.status))) abertas.set(String(x.return_sn), num(x.refund_amount));
          if (!r.more) break;
        }
      }
      return abertas;
    })(),
  ]);
  const dv = [...devol.values()];
  return { id: loja.id, nome: loja.nome, a_receber: r2(num(visao?.total_income?.pending_amount)), disputa: { qtd: dv.length, valor: r2(dv.reduce((a, b) => a + b, 0)) } };
}

// ---------- TikTok Shop ----------
async function lerTikTok(loja: any) {
  const c = await credTikTok(supabase, loja.id);
  if (!c) return { id: loja.id, nome: loja.nome, erro: "conexão precisa ser refeita" };
  const agora = Math.floor(Date.now() / 1000);
  let ret = 0, nret = 0, token = "";
  for (let n = 0; n < 40; n++) {
    const p: Record<string, string> = { page_size: "100", sort_field: "create_time", create_time_ge: String(agora - 60 * 86400), create_time_lt: String(agora + 3600) };
    if (token) p.page_token = token;
    const d: any = (await tts("GET", "/finance/202309/payments", c, p)) ?? {};
    for (const x of d.payments ?? []) {
      const res = num(x.reserve_amount?.value);
      if (res > 0) { ret += res; nret++; }
    }
    token = d.next_page_token ?? "";
    if (!token) break;
  }
  return { id: loja.id, nome: loja.nome, a_receber: null, disputa: { qtd: nret, valor: r2(ret) } };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  if (!(await autorizadoFin(req, supabase))) return resp({ ok: false, erro: "Sem acesso ao Financeiro." }, 403);
  try {
    const corpo: any = await req.json().catch(() => ({}));
    if (!corpo.force) {
      const { data: c } = await supabase.from("financeiro_cache").select("valor, atualizado_em").eq("chave", "recebimentos").maybeSingle();
      if (c && Date.now() - new Date(c.atualizado_em).getTime() < 10 * 60_000) return resp({ ...(c.valor as any), do_cache: true });
    }
    const { data: bruto } = await supabase.from("lojas").select("id, nome, apelido, marketplace").eq("ativa", true).order("nome");
    const lojas = (bruto ?? []).map((l: any) => ({ id: l.id, nome: l.apelido || l.nome, marketplace: l.marketplace }));
    const de = (m: string) => lojas.filter((l: any) => l.marketplace === m);
    const falha = (l: any, e: unknown) => ({ id: l.id, nome: l.nome, erro: (e as Error).message.slice(0, 200) });
    const [ml, sp, tt] = await Promise.all([
      Promise.all(de("mercado_livre").map((l: any) => lerLoja(l).catch((e) => falha(l, e)))),
      Promise.all(de("shopee").map((l: any) => lerShopee(l).catch((e) => falha(l, e)))),
      Promise.all(de("tiktok_shop").map((l: any) => lerTikTok(l).catch((e) => falha(l, e)))),
    ]);
    // Liberado nos últimos 7 e 30 dias: soma da tabela única (hoje e os 6 dias anteriores; hoje e os 29 anteriores)
    const hojeSP = diaSP(new Date().toISOString()), d7 = diaSP(new Date(Date.now() - 6 * DIA).toISOString()), d30 = diaSP(new Date(Date.now() - 29 * DIA).toISOString());
    const { data: tab } = await supabase.from("financeiro_liberado_dia").select("loja_id, dia, valor, coletado_em").gte("dia", d30).lte("dia", hojeSP);
    const soma = (id: string, de: string) => r2((tab ?? []).filter((x: any) => x.loja_id === id && x.dia >= de).reduce((s: number, x: any) => s + Number(x.valor), 0));
    const comPago = (l: any) => l.erro ? l : { ...l, pago_7d: soma(l.id, d7), pago_30d: soma(l.id, d30) };
    const liberado_em = (tab ?? []).reduce((m: string, x: any) => x.coletado_em > m ? x.coletado_em : m, "");
    const saida = { ok: true, gerado_em: new Date().toISOString(), liberado_atualizado_em: liberado_em || null, mercado_livre: ml.map(comPago), shopee: sp.map(comPago), tiktok: tt.map(comPago) };
    await supabase.from("financeiro_cache").upsert({ chave: "recebimentos", valor: saida, atualizado_em: new Date().toISOString() }, { onConflict: "chave" });
    return resp(saida);
  } catch (e) {
    console.error("financeiro-recebimentos", (e as Error).message);
    return resp({ ok: false, erro: "Falha inesperada." }, 500);
  }
});
