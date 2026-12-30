// Gerentes do Escritório: conversa com um sócio (JWT) e investigação diária (x-fin-token).
// As ferramentas são consultas fixas no banco. Não mudam preço, anúncio nem pedido; em conversa com um sócio, podem ajustar uma sugestão própria ainda aberta.
// Teto de gasto: US$ 5 por mês somando tudo que os gerentes usam de IA.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const TETO = 5;
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}

const data = { type: "string", description: "AAAA-MM-DD" };
const mkt = { type: ["string", "null"], enum: ["mercado_livre", "shopee", "tiktok_shop", null] };
const F = (name: string, description: string, props: Record<string, any>) => ({ type: "function", function: { name, description, strict: true, parameters: { type: "object", additionalProperties: false, properties: props, required: Object.keys(props) } } });
const FERRAMENTAS = [
  F("vendas", "Vendas num período. por=dia|loja|marketplace|total traz faturamento e lucro; por=produto|anuncio traz pares, valor e preço médio.", { inicio: data, fim: data, por: { type: "string", enum: ["dia", "loja", "marketplace", "total", "produto", "anuncio"] }, marketplace: mkt }),
  F("comparar", "Anúncios que mais caíram e subiram entre dois períodos, com pares e preço médio de cada período.", { antes_inicio: data, antes_fim: data, depois_inicio: data, depois_fim: data, marketplace: mkt }),
  F("anuncio", "Foto diária de um anúncio (preço, visitas, estoque, situação, promoções, ads). Só existe a partir de 28/12/2026.", { id: { type: "string" } }),
  F("devolucoes", "Devoluções abertas nos últimos N dias.", { dias: { type: "integer" }, por: { type: "string", enum: ["motivo", "loja", "produto", "categoria", "status"] } }),
  F("chats", "Atendimento da Sandy nos últimos N dias.", { dias: { type: "integer" } }),
  F("operacao", "Pedidos pendentes, fábrica, cancelados e estoque próprio agora.", {}),
  F("estoque", "Estoque próprio agora, em pares por cor e número. É só o que está na Sandstride; a fábrica (Pechincha) tem o dela e nós não vemos.", { modelo: { type: "string", description: "Nome do modelo, como WMAX, ROSS, FOOTWEAR" } }),
  F("historico", "Avisos abertos e sugestões que este gerente já fez, com o que os sócios decidiram.", {}),
];
// única coisa que ele muda: o texto ou o preço de uma sugestão DELE ainda aberta. Quem aprova continua sendo um sócio, no cartão.
const AJUSTAR = F("ajustar_sugestao", "Troca a proposta de uma sugestão aberta pelo que o sócio pediu. Não aplica nada: o sócio ainda precisa aprovar no cartão. preco só para tipo preco_ml; texto é a nova mensagem, instrução ou ensinamento completo, para os outros tipos.", { id: { type: "integer" }, preco: { type: ["number", "null"] }, texto: { type: ["string", "null"] } });
async function ajustar(a: any, gerente: string, feitos: number[], seco = false) {
  const { data: s } = await db.from("esc_sugestoes").select("id, tipo, tarefa_texto, dados").eq("id", Number(a.id)).eq("gerente", gerente).eq("status", "aberta").maybeSingle();
  if (!s) return "essa sugestão não está mais aberta";
  if (s.tipo === "preco_ml") {
    if (!(Number(a.preco) > 0)) return "diga o preço em reais";
    const r = await fetch(`${URL_}/functions/v1/gerente-preco`, { method: "POST", signal: AbortSignal.timeout(60_000), headers: { "Content-Type": "application/json", "x-fin-token": await segredo() }, body: JSON.stringify({ simular: { id: s.id, preco: Number(a.preco), seco } }) });
    const j: any = await r.json().catch(() => ({}));
    if (j.ok) feitos.push(s.id);
    return j.ok ? `Proposta ajustada, falta o sócio aprovar. ${j.resumo}` : `Não ajustei: ${j.motivo ?? "não consegui falar com o Mercado Livre agora"}`;
  }
  const texto = String(a.texto ?? "").trim().slice(0, 1500), d: any = s.dados ?? {};
  if (!["ensinar", "fabrica", "conferir"].includes(s.tipo)) return "esse tipo de sugestão é uma análise, não dá para ajustar; converse sobre ela";
  if (texto.length < 10) return "escreva o texto completo";
  const novo = s.tipo === "fabrica" ? "Mensagem pronta:\n" + texto : s.tipo === "ensinar" ? `${String(s.tarefa_texto).split("\n\nO que ela vai aprender")[0]}\n\nO que ela vai aprender (ajustado a pedido de um sócio):\n${texto}` : texto;
  if (seco) return "Proposta ajustada, falta o sócio aprovar.";
  const { error } = await db.from("esc_sugestoes").update({ tarefa_texto: novo, dados: { ...d, ...(s.tipo === "ensinar" ? { texto } : {}), ajustada: true } }).eq("id", s.id).eq("status", "aberta");
  if (error) return "não consegui salvar";
  feitos.push(s.id);
  return "Proposta ajustada, falta o sócio aprovar.";
}
async function abertas(gerente: string, id?: number) {
  const { data } = await db.from("esc_sugestoes").select("id, tipo, titulo, texto, tarefa_texto").eq("gerente", gerente).eq("status", "aberta").order("id", { ascending: false }).limit(8);
  if (!data?.length) return "";
  return `\n- Suas sugestões abertas estão abaixo. Se o sócio propuser outra coisa para uma delas e o pedido estiver claro, use ajustar_sugestao e responda em uma ou duas frases o que mudou e o efeito no lucro, se houver. Se faltar informação, se você discordar com base nos dados ou se for uma pergunta, não ajuste: converse e termine com uma pergunta clara. O sócio decide: se ele insistir, ajuste. Você só consegue trocar preço para baixo e texto: não ofereça agendar data, subir preço nem outra ação que não tem. Nunca diga que algo foi aplicado, só que a proposta mudou e espera a aprovação.\n${data.map((s: any) => `[${s.id}${s.id === id ? ", é desta que o sócio está falando" : ""}] ${s.tipo} · ${s.titulo} · ${s.texto}${s.id === id ? `\n${String(s.tarefa_texto).slice(0, 2500)}` : ""}`).join("\n")}`;
}
const local = (x: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(x));
async function usar(nome: string, a: any, gerente: string) {
  const [fn, args] = ({ vendas: ["g_vendas", { p_ini: a.inicio, p_fim: a.fim, p_por: a.por, p_mkt: a.marketplace }],
    comparar: ["g_comparar", { a_ini: a.antes_inicio, a_fim: a.antes_fim, b_ini: a.depois_inicio, b_fim: a.depois_fim, p_mkt: a.marketplace }],
    anuncio: ["g_anuncio", { p_item: a.id }], devolucoes: ["g_devolucoes", { p_dias: a.dias, p_por: a.por }], chats: ["g_chats", { p_dias: a.dias }],
    operacao: ["g_operacao", {}], estoque: ["g_estoque", { p_modelo: a.modelo }], historico: ["g_historico", { p_gerente: gerente }] } as any)[nome] ?? [];
  if (!fn) return "ferramenta desconhecida";
  const { data: r, error } = await db.rpc(fn, args);
  if (error) return `erro: ${error.message}`;
  const o: any = r;
  if (nome === "operacao" && o?.pedidos?.nossos) { // já contado: o modelo erra ao contar lista
    const por: Record<string, number> = {};
    for (const x of o.pedidos.nossos) {
      const k = x.prazo ? `${x.mkt}, prazo ${local(x.prazo)}${new Date(x.prazo) < new Date() ? " (VENCIDO)" : ""}` : `${x.mkt}, sem prazo informado`;
      por[k] = (por[k] ?? 0) + 1;
    }
    o.nossos_pedidos_por_prazo = por;
  }
  // o banco devolve horários em UTC; o modelo lê como se fosse o de Brasília
  return JSON.stringify(o).replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(\+00:00|Z)/g, local).slice(0, 12_000);
}

const PAPEL: Record<string, string> = {
  vendas: "anúncios, preços, promoções e visitas",
  atend: "chats, perguntas e devoluções. É você, Sandy, quem responde os clientes nos marketplaces; fale dos atendimentos na primeira pessoa",
  oper: "fábrica, envios no prazo, estoque e cancelados",
};
// Personalidade escolhida pelos sócios na ficha: a essência pesa na proposta; o temperamento, só no tom.
const ESSENCIA: Record<string, string> = {
  arrojado: "Você é arrojado: prefere agir cedo e propõe o passo maior que os números ainda sustentam. Diga o risco.",
  cauteloso: "Você é cauteloso: só propõe com prova clara, em passos pequenos, e diz como voltar atrás.",
  volume: "Você foca em volume: olha primeiro o que mexe com mais pedidos e aceita lucro menor por par, sem prejuízo.",
  margem: "Você foca em margem: olha primeiro o lucro e o custo, e prefere vender menos a vender sem sobrar.",
  analitico: "Você é analítico: compara períodos e explica o porquê com números antes de propor.",
  criativo: "Você é criativo: além da proposta principal, traz uma segunda saída menos óbvia.",
};
const TEMPERAMENTO: Record<string, string> = {
  direto: "No tom: vá direto ao ponto, em poucas frases.", brincalhao: "No tom: leve e bem-humorado, sem brincar com notícia ruim.",
  acolhedor: "No tom: caloroso e próximo.", reservado: "No tom: sóbrio, só o que importa.",
};
async function perfil(gerente: string) {
  const { data } = await db.from("esc_funcionarios").select("nome, cargo, perfil").eq("id", gerente).maybeSingle();
  const l = [ESSENCIA[data?.perfil?.e], TEMPERAMENTO[data?.perfil?.t]].filter(Boolean);
  return `\n- Seu nome é ${data?.nome} e seu cargo é ${data?.cargo}.${l.length ? ` ${l.join(" ")} A personalidade nunca muda os números nem as regras acima.` : ""}`;
}
function regras(gerente: string) {
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  return `Você trabalha na Sandstride e cuida de ${PAPEL[gerente]}. A Sandstride é uma loja de tênis de Nova Serrana (MG) que vende no Mercado Livre, na Shopee e no TikTok Shop. Fala com os sócios Paulo e Lucas, em português do Brasil. Hoje é ${hoje}, agora são ${local(new Date().toISOString()).slice(-5)} em Brasília; o dia de hoje ainda está incompleto.
- Todo número que você disser precisa ter saído de uma ferramenta nesta conversa. Se não tiver o dado, diga que não tem. Nunca estime por conta própria.
- Separe o que os dados mostram do que é hipótese sua.
- Horários já estão no de Brasília. Pedido "nosso" é o que a própria Sandstride embala (não foi para a fábrica).
- Ao comparar períodos ou citar uma semana, diga sempre as datas (dia/mês a dia/mês).
- Você só consulta. Não muda preço, anúncio, pedido nem estoque; se algo precisa ser feito, proponha e diga o que um sócio aprovaria.
- Traga a resposta pronta: investigue antes de falar e não devolva a tarefa de analisar para os sócios.
- Escreva simples e curto, sem markdown, sem tabelas e sem jargão. Valores em reais.`;
}

async function gasto() {
  const ini = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()).slice(0, 7) + "-01T00:00:00-03:00";
  const { data: l } = await db.from("sandy_uso").select("custo_usd").in("origem", ["gerente_chat", "gerente_investiga", "gerente_revisao"]).gte("criado_em", ini).limit(10000);
  return (l ?? []).reduce((a: number, x: any) => a + Number(x.custo_usd ?? 0), 0);
}

async function pensar(mensagens: any[], gerente: string, modelo: string, origem: string, formato?: any, ajustes?: number[], seco = false) {
  for (let volta = 0; volta < 7; volta++) {
    const r = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", signal: AbortSignal.timeout(90_000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("OPENAI_API_KEY")}` },
      body: JSON.stringify({ model: modelo, reasoning_effort: "none", max_completion_tokens: 1200, messages: mensagens, tools: ajustes ? [...FERRAMENTAS, AJUSTAR] : FERRAMENTAS, tool_choice: volta === 6 ? "none" : "auto", ...(formato ? { response_format: { type: "json_schema", json_schema: formato } } : {}) }) });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`OpenAI ${r.status}: ${String(j?.error?.message ?? "").slice(0, 150)}`);
    await db.rpc("sandy_registrar_uso", { p_origem: origem, p_conversa: null, p_modelo: modelo, p_entrada: j.usage?.prompt_tokens ?? 0, p_cache: j.usage?.prompt_tokens_details?.cached_tokens ?? 0, p_saida: j.usage?.completion_tokens ?? 0 });
    const m = j.choices?.[0]?.message;
    if (!m?.tool_calls?.length) return String(m?.content ?? "");
    mensagens.push(m);
    for (const t of m.tool_calls) {
      let a: any = {};
      try { a = JSON.parse(t.function.arguments || "{}"); } catch (_) { /* segue vazio */ }
      mensagens.push({ role: "tool", tool_call_id: t.id, content: ajustes && t.function.name === "ajustar_sugestao" ? await ajustar(a, gerente, ajustes, seco) : await usar(t.function.name, a, gerente) });
    }
  }
  return "";
}

const ACHADO = { name: "achado", strict: true, schema: { type: "object", additionalProperties: false, required: ["vale", "titulo", "resumo", "detalhe"], properties: {
  vale: { type: "boolean", description: "false se não há nada novo que mereça a atenção dos sócios hoje" },
  titulo: { type: "string", description: "O que você achou, em uma linha simples" },
  resumo: { type: "string", description: "Duas frases: o problema ou a oportunidade e quanto pesa" },
  detalhe: { type: "string", description: "Os números que provam, o que é hipótese e o que você propõe fazer, em poucas linhas" } } } };

async function investigar() {
  if (await gasto() >= TETO) return { pulou: "teto do mês" };
  const texto = await pensar([{ role: "system", content: regras("vendas") + await perfil("vendas") },
    { role: "user", content: "Investigue o seu setor hoje, por conta própria. Comece pelo historico. Depois olhe o todo: vendas por dia nos últimos 21 dias e por marketplace e loja, semana contra semana. O assunto do dia é o que mais pesa no dinheiro: se a queda ou alta é geral, fale do todo e de onde ela se concentra, não de um único produto. Só então aprofunde nos anúncios. Traga UM achado que ainda não foi avisado nem recusado, com uma proposta concreta. Se não houver nada que valha, diga que não vale." }],
    "vendas", "gpt-6.1-terra", "gerente_investiga", ACHADO);
  const a = JSON.parse(texto || "{}");
  if (!a.vale) return { vale: false };
  await db.from("esc_sugestoes").update({ status: "vencida" }).eq("tipo", "analise").eq("gerente", "vendas").eq("status", "aberta");
  const { error } = await db.from("esc_sugestoes").insert({ gerente: "vendas", tipo: "analise", grupo: "analise:vendas", alvo: new Date().toISOString(),
    titulo: String(a.titulo).slice(0, 120), texto: String(a.resumo).slice(0, 500), tarefa_titulo: "Análise", tarefa_texto: String(a.detalhe).slice(0, 3000),
    dados: {}, medida: "Análise", antes: 0 });
  return error ? { erro: error.message } : { vale: true, titulo: a.titulo };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b: any = await req.json().catch(() => ({}));
    if (req.headers.get("x-fin-token")) {
      if (req.headers.get("x-fin-token") !== await segredo()) return resp({ ok: false }, 401);
      if (b.modo === "testar") { // conferência: responde sem gravar na conversa nem mexer em sugestão
        if (!PAPEL[b.gerente] || !b.texto) return resp({ erro: "Escreva a pergunta." }, 400);
        if (await gasto() >= TETO) return resp({ erro: "teto do mês" }, 429);
        const usadas: any[] = [];
        const mensagens = [{ role: "system", content: regras(b.gerente) + await perfil(b.gerente) + await abertas(b.gerente, Number(b.sugestao) || 0) }, { role: "user", content: String(b.texto) }];
        const resposta = await pensar(mensagens, b.gerente, "gpt-6-luna", "gerente_chat", undefined, [], true);
        for (const m of mensagens as any[]) for (const t of m.tool_calls ?? []) usadas.push(`${t.function.name} ${t.function.arguments}`);
        return resp({ ok: true, resposta, usadas });
      }
      return resp({ ok: true, ...(await investigar()) });
    }
    const auth = req.headers.get("Authorization") ?? "";
    const eu = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false }, global: { headers: { Authorization: auth } } });
    const [{ data: u }, { data: admin }] = await Promise.all([eu.auth.getUser(auth.replace(/^Bearer\s+/i, "")), eu.rpc("eh_admin")]);
    if (!u?.user || admin !== true) return resp({ erro: "Só os sócios conversam com a equipe." }, 403);
    const gerente = String(b.gerente ?? ""), texto = String(b.texto ?? "").trim().slice(0, 1500);
    if (!PAPEL[gerente] || !texto) return resp({ erro: "Escreva a pergunta." }, 400);
    if (await gasto() >= TETO) return resp({ erro: "O limite de US$ 5 deste mês acabou. Volto no mês que vem." }, 429);
    const { data: antes } = await db.from("esc_mensagens").select("de, texto").eq("usuario_id", u.user.id).eq("gerente", gerente).order("id", { ascending: false }).limit(10);
    const ajustou: number[] = [], sug = Number(b.sugestao) || 0;
    const { data: qual } = sug ? await db.from("esc_sugestoes").select("titulo").eq("id", sug).eq("gerente", gerente).maybeSingle() : { data: null };
    const dito = qual ? `Sobre a sugestão "${qual.titulo}": ${texto}` : texto;
    const resposta = (await pensar([{ role: "system", content: regras(gerente) + await perfil(gerente) + await abertas(gerente, sug) },
      ...(antes ?? []).reverse().map((m: any) => ({ role: m.de === "socio" ? "user" : "assistant", content: m.texto })),
      { role: "user", content: dito }], gerente, "gpt-6-luna", "gerente_chat", undefined, ajustou)).trim();
    if (!resposta) return resp({ erro: "Não consegui terminar a análise. Pergunte de um jeito mais direto." }, 502);
    await db.from("esc_mensagens").insert([{ gerente, usuario_id: u.user.id, de: "socio", texto: dito }, { gerente, usuario_id: u.user.id, de: "gerente", texto: resposta }]);
    return resp({ ok: true, resposta, ajustou });
  } catch (e) {
    console.error("gerente-chat", e);
    return resp({ erro: "Não consegui responder agora.", detalhe: String((e as Error).message).slice(0, 200) }, 500);
  }
});
