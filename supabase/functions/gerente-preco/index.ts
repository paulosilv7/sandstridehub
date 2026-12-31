// Gerente de Vendas: muda preço no Mercado Livre SÓ depois do "Aprovar" de um sócio (etapa 5).
// Sócio (JWT): { id } = sugestão aberta do tipo preco_ml; o que fazer está em esc_sugestoes.dados.acoes, nunca no corpo do pedido.
// Banco (x-fin-token): { ver: { loja_id, item } } só lê as promoções; { analisar: true } compara as campanhas e cria as sugestões; { simular: { id, preco } } troca o preço proposto numa sugestão aberta ; { conferir: true } relê no ML as mudanças ainda não confirmadas (nenhum muda nada no ML).
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { ML_API, tokenML } from "../_shared/ml.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
async function ml(loja: string) {
  const tk = await tokenML(db, loja);
  if (!tk) throw new Error("a conexão com o Mercado Livre precisa ser refeita");
  return async (metodo: string, caminho: string, corpo?: unknown): Promise<any> => {
    const r = await fetch(ML_API + caminho, { method: metodo, headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Mercado Livre ${r.status}: ${String(j.message ?? j.error ?? "").slice(0, 160)}`);
    return j;
  };
}
const promos = (g: any, item: string) => g("GET", `/seller-promotions/items/${item}?app_version=v2`) as Promise<any[]>;

/* ---------- análise diária das promoções do ML: compara o que sobra em cada campanha e propõe a melhor ---------- */
const LUCRO_MIN = 8; // reais que precisam sobrar por venda para valer a proposta
// quanto do lucro atual precisa ficar para a campanha valer, conforme a personalidade escolhida na ficha
const PARTE: Record<string, number> = { volume: 0.35, arrojado: 0.4, cauteloso: 0.6, margem: 0.7 };
const R = (n: number) => "R$ " + n.toFixed(2).replace(".", ",");
const mediana = (l: number[]) => { const a = [...l].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
// frete que a gente pagou em vendas parecidas da loja: mesmo lado do limite de R$ 79 e preço próximo
async function fretes(loja: string) {
  const { data } = await db.from("lucro_pedidos").select("frete_vendedor, desconto_vendedor, lucro_itens(preco_unitario, quantidade, anuncio_id)").eq("loja_id", loja).is("cancelado_em", null).not("frete_vendedor", "is", null).not("frete_pendente", "is", true).order("pago_em", { ascending: false }).limit(1000);
  const l = (data ?? []).filter((p: any) => p.lucro_itens?.length === 1 && p.lucro_itens[0].quantidade === 1).map((p: any) => ({ preco: Number(p.lucro_itens[0].preco_unitario), frete: Number(p.frete_vendedor), anuncio: p.lucro_itens[0].anuncio_id, cupom: Number(p.desconto_vendedor ?? 0) / Number(p.lucro_itens[0].preco_unitario) }));
  // cupom que o vendedor paga, em média, nas vendas do anúncio (fração do preço), como no Lucro ao vivo
  const cupom = (anuncio: string) => { const x = l.filter((v) => v.anuncio === anuncio); return x.length ? x.reduce((t, v) => t + v.cupom, 0) / x.length : 0; };
  const frete = (preco: number) => {
    const lado = l.filter((v) => (v.preco >= 79) === (preco >= 79)).sort((a, b) => Math.abs(a.preco - preco) - Math.abs(b.preco - preco));
    const perto = lado.filter((v) => Math.abs(v.preco - preco) <= preco * 0.08);
    return mediana((perto.length >= 8 ? perto : lado.slice(0, 40)).map((v) => v.frete));
  };
  return { frete, cupom };
}
// quanto sobra numa venda de 1, pela conta do Lucro ao vivo
function contador(g: any, it: any, a: any, frete: (p: number) => number | null, cupom: (x: string) => number, tarifas: Map<string, number>) {
  return async (preco: number, doML: number) => {
    const chave = `${it.category_id}|${it.listing_type_id}|${preco.toFixed(2)}`;
    if (!tarifas.has(chave)) {
      const t = await g("GET", `/sites/MLB/listing_prices?price=${preco.toFixed(2)}&listing_type_id=${it.listing_type_id}&category_id=${it.category_id}`);
      tarifas.set(chave, Number((Array.isArray(t) ? t[0] : t).sale_fee_amount));
    }
    const cup = preco * cupom(a.anuncio), f = frete(preco), custo = Number(a.custo);
    if (f === null || !(custo > 0) || !(tarifas.get(chave)! >= 0)) return null;
    return preco - cup - (tarifas.get(chave)! - doML) - f - (preco - cup) * Number(a.imposto) - Number(a.cg_par) * a.pares - Number(a.cg_pedido) - custo;
  };
}
async function analisar() {
  const { data: eu } = await db.from("esc_funcionarios").select("perfil").eq("id", "vendas").maybeSingle();
  const parte = PARTE[eu?.perfil?.e] ?? 0.5;
  const { data: base, error } = await db.rpc("g_promo_base", { p_n: 25 });
  if (error) throw new Error(error.message);
  const { data: recentes } = await db.from("esc_sugestoes").select("alvo").eq("tipo", "preco_ml").in("status", ["aprovada", "recusada"]).gt("decidida_em", new Date(Date.now() - 7 * 864e5).toISOString());
  // proposta que um sócio ajustou fica como está até ele decidir
  const { data: ajustadas } = await db.from("esc_sugestoes").select("alvo").eq("tipo", "preco_ml").eq("status", "aberta").eq("dados->>ajustada", "true");
  const pular = new Set([...(recentes ?? []), ...(ajustadas ?? [])].map((x: any) => x.alvo));
  const lojas = new Map<string, any>(), tarifas = new Map<string, number>(), achados: any[] = [], falhas: string[] = [];
  for (const a of base ?? []) {
    if (achados.length >= 3) break;
    if (pular.has(a.anuncio)) continue;
    try {
      if (!lojas.has(a.loja_id)) lojas.set(a.loja_id, { g: await ml(a.loja_id), ...(await fretes(a.loja_id)) });
      const { g, frete, cupom } = lojas.get(a.loja_id);
      const it = await g("GET", `/items/${a.anuncio}?attributes=status,price,category_id,listing_type_id`);
      if (it.status !== "active") continue;
      const lista = await promos(g, a.anuncio);
      const ativas = lista.filter((p) => p.status === "started" && Number(p.price) > 0).map((p) => Number(p.price));
      const atual = ativas.length ? Math.min(...ativas) : Number(it.price);
      const original = Number(lista.find((p) => Number(p.original_price) > 0)?.original_price ?? it.price);
      const conta = contador(g, it, a, frete, cupom, tarifas);
      const opcoes: any[] = [];
      for (const p of lista) {
        if (p.status !== "candidate") continue;
        let preco = 0, doML = 0;
        if (p.type === "SMART" && Number(p.price) > 0) { preco = Number(p.price); doML = Math.round(original * Number(p.meli_percentage ?? 0)) / 100; }
        else if (p.type === "DEAL" && Number(p.max_discounted_price) > 0) preco = Math.min(atual, Number(p.max_discounted_price));
        else continue;
        if (preco > atual + 0.01) continue;
        const sobra = await conta(preco, doML);
        if (sobra !== null) opcoes.push({ id: p.id, tipo: p.type, nome: p.name, preco, doML, sobra, ini: p.start_date, fim: p.finish_date });
      }
      const boas = opcoes.filter((o) => o.sobra >= LUCRO_MIN);
      const agora = await conta(atual, 0);
      // campanha que o ML ajuda a pagar só se ainda sobrar a parte mínima do que sobra hoje (metade, sem personalidade); senão, a de tráfego que menos mexe no preço
      const piso = Math.max(LUCRO_MIN, (agora ?? 0) * parte);
      const melhor = boas.filter((o) => o.doML > 0 && o.sobra >= piso).sort((x, y) => x.preco - y.preco)[0] ?? boas.filter((o) => !o.doML && o.sobra >= piso).sort((x, y) => y.preco - x.preco)[0];
      if (!melhor) continue;
      achados.push({ a, atual, original, agora, melhor, opcoes, fora: opcoes.length - boas.length });
    } catch (e) { falhas.push(`${a.anuncio}: ${(e as Error).message}`); }
  }
  await db.from("esc_sugestoes").update({ status: "vencida" }).eq("tipo", "preco_ml").eq("status", "aberta").is("dados->>ajustada", null);
  for (const { a, atual, original, agora, melhor: m, opcoes, fora } of achados) {
    const dia = (d: string) => d ? d.slice(8, 10) + "/" + d.slice(5, 7) : "";
    const linha = (o: any) => `${o === m ? "→ " : ""}${o.nome}: cliente paga ${R(o.preco)}${o.doML ? `, o ML banca ${R(o.doML)}` : ""} · lucro ${R(o.sobra)}${o.fim ? ` (${dia(o.ini)} a ${dia(o.fim)})` : ""}`;
    const titulo = m.preco < atual - 0.5 ? `${a.produto}: campanha a ${R(m.preco)}` : `${a.produto}: entrar na campanha sem baixar o preço`;
    const texto = `${m.nome}. ${m.preco < atual - 0.5 ? `Hoje ${R(atual)}, passa a ${R(m.preco)}` : `Fica em ${R(m.preco)}`}${m.doML ? `, o ML banca ${R(m.doML)}` : ""} e o lucro fica ${R(m.sobra)} por venda.`;
    const detalhe = [`Anúncio ${a.anuncio} (${a.loja}) · ${a.vendidos} vendas em 30 dias`, `Preço original: ${R(original)} (não muda)`, a.cores ? `Cores vendidas em 30 dias: ${a.cores}. O preço muda em todas.` : "", `Hoje: ${R(atual)}${agora !== null ? ` · lucro ${R(agora)}` : ""}`, "",
      ...opcoes.sort((x: any, y: any) => y.preco - x.preco || y.sobra - x.sobra).filter((o: any, i: number, l: any[]) => o === m || !l.some((p: any, j: number) => p !== o && p.nome === o.nome && p.preco === o.preco && (p === m || j < i))).map(linha), "", fora ? `${fora} opção(ões) ficaram de fora: o lucro ficaria abaixo de ${R(LUCRO_MIN)}.` : "",
      "Lucro pela mesma conta do Lucro ao vivo (taxa, frete, imposto, custos gerais, cupom e produto), estimado por venda de 1. Sem anúncios patrocinados."].filter((x, i, l) => x !== "" || l[i - 1] !== "").join("\n");
    const { error: e } = await db.from("esc_sugestoes").insert({ gerente: "vendas", tipo: "preco_ml", grupo: "preco_ml:" + a.anuncio, alvo: a.anuncio, titulo: titulo.slice(0, 160), texto: texto.slice(0, 400), tarefa_titulo: titulo.slice(0, 160), tarefa_texto: detalhe, para: "Paulo", app: "lucro", medida: "Vendas em 30 dias", antes: a.vendidos, prazo_dias: 30, status: "aberta",
      dados: { acoes: [{ loja_id: a.loja_id, item: a.anuncio, preco: m.preco, promo: { id: m.id, tipo: m.tipo } }] } });
    if (e) falhas.push(`${a.anuncio}: ${e.message}`);
  }
  if (falhas.length) await db.from("diagnosticos").insert({ origem: "gerente-preco", mensagem: ("análise: " + falhas.join(" · ")).slice(0, 1500) });
  return { ok: true, propostas: achados.length, vistos: (base ?? []).length, falhas: falhas.length };
}

// o sócio pediu outro preço: refaz a conta e troca a proposta da sugestão aberta. Não muda nada no ML.
async function simular({ id, preco, seco }: { id: number; preco: number; seco?: boolean }) {
  const { data: s } = await db.from("esc_sugestoes").select("id, alvo, dados, tarefa_texto").eq("id", Number(id)).eq("tipo", "preco_ml").eq("status", "aberta").maybeSingle();
  const acao = (s?.dados as any)?.acoes?.[0];
  if (!s || !acao || (s.dados as any).acoes.length !== 1) return { ok: false, motivo: "essa sugestão não está mais aberta" };
  preco = Math.round(Number(preco) * 100) / 100;
  const { data: base } = await db.rpc("g_promo_base", { p_n: 200 });
  const a = (base ?? []).find((x: any) => x.anuncio === acao.item);
  if (!a) return { ok: false, motivo: "não tenho custo e venda recentes desse anúncio para fazer a conta" };
  const g = await ml(a.loja_id), { frete, cupom } = await fretes(a.loja_id);
  const it = await g("GET", `/items/${a.anuncio}?attributes=status,price,category_id,listing_type_id`), lista = await promos(g, a.anuncio);
  const ativas = lista.filter((p) => p.status === "started" && Number(p.price) > 0).map((p) => Number(p.price));
  const atual = ativas.length ? Math.min(...ativas) : Number(it.price), original = Number(lista.find((p) => Number(p.original_price) > 0)?.original_price ?? it.price);
  if (it.status !== "active") return { ok: false, motivo: "o anúncio não está ativo" };
  if (preco >= atual - 0.5) return { ok: false, motivo: `o anúncio já está em ${R(atual)}, e eu ainda só sei baixar o preço com desconto, não subir` };
  if (preco > original * 0.95) return { ok: false, motivo: `o desconto precisa ser de pelo menos 5% sobre ${R(original)}, ou seja, até ${R(Math.floor(original * 95) / 100)}` };
  const cand = lista.filter((p) => p.status === "candidate");
  const smart = cand.find((p) => p.type === "SMART" && p.ref_id && Math.abs(Number(p.price) - preco) <= 0.5);
  const deals = cand.filter((p) => p.type === "DEAL" && preco <= Number(p.max_discounted_price) && preco >= Number(p.min_discounted_price ?? 0));
  const camp = smart ?? deals.find((p) => p.id === acao.promo?.id) ?? deals[0];
  if (smart) preco = Number(smart.price);
  const doML = smart ? Math.round(original * Number(smart.meli_percentage ?? 0)) / 100 : 0;
  const conta = contador(g, it, a, frete, cupom, new Map()), sobra = await conta(preco, doML), antes = await conta(atual, 0);
  if (sobra === null) return { ok: false, motivo: "não consegui fechar a conta do lucro nesse preço" };
  const aviso = sobra <= 0 ? " Atenção: dá prejuízo." : sobra < LUCRO_MIN ? ` Fica abaixo do mínimo de ${R(LUCRO_MIN)} por venda.` : "";
  const onde = camp ? `Campanha ${camp.name}` : "Desconto nosso, de 14 dias, sem campanha do ML";
  const ini = camp?.start_date && new Date(camp.start_date) > new Date() ? ` Começa em ${camp.start_date.slice(8, 10)}/${camp.start_date.slice(5, 7)}.` : "";
  const resumo = `${onde}. Hoje ${R(atual)}, passa a ${R(preco)}${doML ? `, o ML banca ${R(doML)}` : ""} e o lucro fica ${R(sobra)} por venda${antes !== null ? ` (hoje ${R(antes)})` : ""}.${ini}${aviso}`;
  if (seco) return { ok: true, resumo };
  const titulo = `${a.produto}: ${camp ? "campanha" : "desconto"} a ${R(preco)}`.slice(0, 160);
  const detalhe = `Ajustado a pedido de um sócio: ${resumo}\n\n${String(s.tarefa_texto).replace(/^Ajustado a pedido[^\n]*\n\n/, "").replace(/→ /g, "")}`.slice(0, 4000);
  const { data: ok } = await db.from("esc_sugestoes").update({ titulo, texto: resumo.slice(0, 400), tarefa_titulo: titulo, tarefa_texto: detalhe,
    dados: { ...(s.dados as any), ajustada: true, acoes: [{ loja_id: a.loja_id, item: a.anuncio, preco, exato: true, ...(camp ? { promo: { id: camp.id, tipo: camp.type } } : {}) }] } }).eq("id", s.id).eq("status", "aberta").select("id");
  return ok?.length ? { ok: true, resumo } : { ok: false, motivo: "essa sugestão acabou de ser decidida" };
}

const hora = () => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date());
const diaMes = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7);
// o preço combinado já está no anúncio? "agendado" = o ML aceitou, mas a campanha começa depois
async function lerNoML(g: any, a: any, ini?: string) {
  const alvo = Number(a.preco), lido = (await promos(g, a.item)).filter((p) => Number(p.price) > 0 && Number(p.price) <= alvo + 1.5 && (!a.promo || p.id === a.promo.id));
  const no = lido.filter((p) => p.status === "started"), depois = lido.find((p) => p.status === "pending");
  const ficou = no.length ? Math.min(...no.map((p) => Number(p.price))) : depois ? Number(depois.price) : null;
  return { item: a.item, pedido: alvo, ficou, confirmado: no.length > 0, agendado: !no.length && depois ? String(depois.start_date ?? ini ?? "") : null };
}
// em que pé está o trabalho: é o que o Escritório mostra para os sócios
function andamento(feitos: any[], enviado: string) {
  const erros = feitos.filter((f) => f.erro), esperando = feitos.filter((f) => !f.erro && !f.confirmado && f.agendado === null), ag = feitos.find((f) => f.agendado);
  const precos = [...new Set(feitos.filter((f) => f.ficou).map((f) => R(Number(f.ficou))))].join(", "), em = new Date().toISOString();
  if (erros.length) return { passo: "falhou", em, enviado, texto: `Não deu certo: ${erros[0].erro}.` };
  if (esperando.length) return { passo: "conferindo", em, enviado, texto: "Enviei. Estou esperando o Mercado Livre confirmar." };
  if (ag) return { passo: "agendado", em, enviado, inicio: ag.agendado, texto: `O Mercado Livre aceitou ${precos}${ag.agendado ? `. Começa em ${diaMes(ag.agendado)}` : " e vai ligar em breve"}.` };
  return { passo: "feito", em, enviado, texto: `Está no ar a ${precos}, conferido no Mercado Livre às ${hora()}.` };
}
// volta no ML e atualiza o que ainda não estava confirmado. Só lê o anúncio.
async function conferir(id?: number) {
  let q = db.from("esc_sugestoes").select("id, dados, decidida_em").eq("tipo", "preco_ml").eq("status", "aprovada").in("dados->andamento->>passo", ["enviando", "conferindo", "agendado"]);
  if (id) q = q.eq("id", id);
  const { data } = await q.limit(20);
  for (const s of data ?? []) {
    const d = s.dados as any, an = d.andamento;
    if (an.passo === "agendado" && an.inicio && new Date(an.inicio) > new Date()) continue;
    try {
      const feitos = [];
      for (const a of d.acoes) feitos.push(await lerNoML(await ml(a.loja_id), a));
      let novo: any = andamento(feitos, an.enviado);
      if (novo.passo === "conferindo" && Date.now() - Date.parse(s.decidida_em) > (an.passo === "agendado" ? 864e5 * 40 : 3 * 36e5)) novo = { ...novo, passo: "falhou", texto: "O Mercado Livre não confirmou a mudança. Abra o anúncio para conferir." };
      await db.from("esc_sugestoes").update({ dados: { ...d, feitos, andamento: novo }, motivo: novo.texto }).eq("id", s.id);
    } catch (e) { await db.from("diagnosticos").insert({ origem: "gerente-preco", mensagem: `conferência ${s.id}: ${(e as Error).message}`.slice(0, 500) }); }
  }
  return { ok: true, conferidas: (data ?? []).length };
}

// uma ação: { loja_id, item, preco, reativar? } deixa o anúncio no preço combinado (ou menor por campanha do ML), nunca abaixo
async function aplicar(a: any) {
  const g = await ml(a.loja_id), alvo = Number(a.preco);
  if (!(alvo > 0)) throw new Error("preço inválido");
  const it = await g("GET", `/items/${a.item}`);
  if (it.status !== "active" && !(a.reativar && it.status === "paused")) throw new Error(`o anúncio está ${it.status === "paused" ? "pausado" : it.status}`);
  const lista = await promos(g, a.item);
  const ativa = lista.filter((p) => p.status === "started" && Number(p.price) > 0).map((p) => Number(p.price));
  const camp = a.promo ? lista.find((p) => p.id === a.promo.id && p.type === a.promo.tipo) : null;
  if (a.promo && camp?.status !== "candidate") throw new Error("essa campanha não está mais disponível");
  if (camp && camp.type === "SMART" && !(Number(camp.price) <= alvo + 0.5)) throw new Error("o ML mudou o valor dessa campanha");
  if (!camp && ativa.length && Math.min(...ativa) <= alvo + 0.5) throw new Error(`já está em R$ ${Math.min(...ativa).toFixed(2)}`);
  // prefere a campanha do próprio ML perto do preço (ele paga parte); senão, desconto nosso de 14 dias
  const smart = !camp && !a.exato && lista.find((p) => p.status === "candidate" && p.type === "SMART" && p.ref_id && Math.abs(Number(p.price) - alvo) <= 1.5);
  const dia = (n: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(Date.now() + n * 864e5) + "T00:00:00";
  // avisa o alerta de preço que a queda é de propósito, senão ele pausa o anúncio
  const marca = await db.from("lucro_preco_intencional").insert({ loja_id: a.loja_id, anuncio_id: a.item, ate: new Date(Date.now() + 14 * 864e5).toISOString(), motivo: "preço aprovado no Escritório", criado_por: a.quem });
  if (marca.error) throw new Error("não consegui avisar o alerta de preço, nada foi mudado");
  if (it.status === "paused") await g("PUT", `/items/${a.item}`, { status: "active" });
  try {
    await g("POST", `/seller-promotions/items/${a.item}?app_version=v2`, camp
      ? (camp.type === "SMART" ? { promotion_id: camp.id, promotion_type: "SMART", offer_id: camp.ref_id } : { promotion_id: camp.id, promotion_type: "DEAL", deal_price: alvo })
      : smart
      ? { promotion_id: smart.id, promotion_type: "SMART", offer_id: smart.ref_id }
      : { promotion_type: "PRICE_DISCOUNT", deal_price: alvo, start_date: dia(0), finish_date: dia(13) });
  } catch (e) {
    if (it.status === "paused") await g("PUT", `/items/${a.item}`, { status: "paused" }).catch(() => {}); // não deixa no ar com o preço cheio
    throw e;
  }
  await dorme(4000);
  return { ...(await lerNoML(g, a, camp?.start_date)), exigiu: camp?.id ?? null };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b: any = await req.json().catch(() => ({}));
    if (req.headers.get("x-fin-token")) {
      if (req.headers.get("x-fin-token") !== await segredo()) return resp({ ok: false }, 401);
      if (b.analisar) return resp(await analisar());
      if (b.conferir) return resp(await conferir());
      if (b.simular) return resp(await simular(b.simular));
      const g = await ml(b.ver.loja_id);
      return resp({ ok: true, promos: await promos(g, b.ver.item) });
    }
    const auth = req.headers.get("Authorization") ?? "";
    const eu = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false }, global: { headers: { Authorization: auth } } });
    const [{ data: u }, { data: admin }] = await Promise.all([eu.auth.getUser(auth.replace(/^Bearer\s+/i, "")), eu.rpc("eh_admin")]);
    if (!u?.user || admin !== true) return resp({ erro: "Só os sócios aprovam mudança de preço." }, 403);
    if (b.conferir) {
      await conferir(Number(b.conferir));
      const { data } = await db.from("esc_sugestoes").select("dados").eq("id", Number(b.conferir)).maybeSingle();
      return resp({ ok: true, andamento: (data?.dados as any)?.andamento ?? null });
    }
    // reserva a sugestão antes de agir, para dois cliques não aplicarem duas vezes
    const { data: s } = await db.from("esc_sugestoes").update({ status: "aprovada", decidida_em: new Date().toISOString(), decidida_por: u.user.id })
      .eq("id", Number(b.id)).eq("tipo", "preco_ml").eq("status", "aberta").select("id, dados").maybeSingle();
    if (s) await db.from("esc_sugestoes").update({ dados: { ...(s.dados as any), andamento: { passo: "enviando", em: new Date().toISOString(), texto: "Mudando o preço no Mercado Livre." } } }).eq("id", s.id);
    if (!s) return resp({ erro: "Esta sugestão já foi decidida." }, 409);
    const feitos: any[] = [];
    for (const a of (s.dados as any)?.acoes ?? []) {
      try { feitos.push(await aplicar({ ...a, quem: u.user.id })); } catch (e) { feitos.push({ item: a.item, erro: (e as Error).message }); }
    }
    const an = andamento(feitos, new Date().toISOString()), resumo = `${feitos.map((f) => f.item).join(", ")}: ${an.texto}`;
    // nada foi enviado: volta a ficar aberta para tentar de novo
    const nada = feitos.every((f) => f.erro), dados = { ...(s.dados as any), feitos, andamento: an };
    await db.from("esc_sugestoes").update(nada ? { status: "aberta", decidida_em: null, decidida_por: null, motivo: an.texto.slice(0, 500), dados } : { motivo: an.texto.slice(0, 500), dados }).eq("id", s.id);
    await db.from("diagnosticos").insert({ origem: "gerente-preco", mensagem: `sugestão ${s.id}: ${resumo}`.slice(0, 1500) });
    return resp({ ok: !nada, resumo: an.texto, andamento: an, nada }, 200);
  } catch (e) {
    console.error("gerente-preco", e);
    return resp({ erro: "Não consegui aplicar agora.", detalhe: String((e as Error).message).slice(0, 200) }, 500);
  }
});
