// Sandy: atende sozinha os clientes. Quando não sabe responder, encaminha o cliente ao suporte do próprio marketplace (a equipe não responde mais chats).
// Chamada pelo banco quando chega mensagem de cliente (e por uma varredura a cada 5 minutos).
// Só age se a chave geral e a loja estiverem ligadas na tela da Sandy. Cabeçalho x-lucro-token.
// Modos: {conversa_id}                  atendimento normal
//        {conversa_id, simular: true}   mostra o que faria, sem enviar nada e sem alterar a conversa
//        {conversa_id, assumir_humano: true}  continua uma conversa antiga ou que uma pessoa já atendeu e o cliente ficou esperando
//        {ping: true}                   testa a chave da OpenAI
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { tokenML as tokenMLCompartilhado } from "../_shared/ml.ts";

import { limites, modeloIA } from "../_shared/ia.ts";
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const URL_BASE = Deno.env.get("SUPABASE_URL")!;
const CHAVE_SERVICO = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ML_API = "https://api.mercadolibre.com";
const OPENAI = Deno.env.get("OPENAI_API_KEY") ?? "";
const MODELO = modeloIA(Deno.env.get("SANDY_MODELO"));
const supabase = createClient(URL_BASE, CHAVE_SERVICO, { auth: { persistSession: false, autoRefreshToken: false } });

const ESPERA_MIN_SEG = 30; // nunca responde na hora: espera entre 30 s e 60 s (também junta mensagens seguidas)
const ESPERA_MAX_SEG = 60;
const MAX_RESPOSTAS_24H = 8; // trava contra conversa sem fim; depois disso, a Sandy para de responder
const JANELA_MIN = 30; // só atende mensagens recentes (nunca histórico importado)
const ATRASO_MAX_H = 24; // mensagem que o marketplace entregou atrasada à Sandy (ex.: a leitura ficou parada) ainda é atendida se chegou há pouco, numa conversa que já existia
const SEM_ENVIO = ["cancelado", "devolucao", "devolvido", "analise_ml"];
const RESPONDER: Record<string, string> = { mercado_livre: "ml-responder", shopee: "shopee-responder", tiktok_shop: "tiktok-responder" };

async function diag(origem: string, mensagem: string) {
  console.error(origem, mensagem);
  try { await supabase.from("diagnosticos").insert({ origem, mensagem: mensagem.slice(0, 1500) }); } catch (_) { /* ignora */ }
}
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// ---------------------------------------------------------------------
// Usuário da Sandy (para enviar pelas mesmas funções da equipe)
// ---------------------------------------------------------------------
async function usuarioSandy(): Promise<string> {
  const { data: c } = await supabase.from("configuracoes").select("valor").eq("chave", "sandy_usuario_id").maybeSingle();
  if (c?.valor) return c.valor;
  const email = "sandy.atendente@sandstride.local";
  let id: string | null = null;
  const { data: novo, error } = await supabase.auth.admin.createUser({
    email, password: crypto.randomUUID() + crypto.randomUUID(), email_confirm: true, user_metadata: { nome: "Sandy" },
  });
  if (novo?.user) id = novo.user.id;
  else {
    const { data: lista } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
    id = lista?.users?.find((u: any) => u.email === email)?.id ?? null;
    if (!id) throw new Error(`não consegui criar o usuário da Sandy: ${error?.message}`);
  }
  await supabase.from("equipe").upsert({ usuario_id: id, nome: "Sandy", papel: "atendente" }, { onConflict: "usuario_id" });
  await supabase.from("configuracoes").upsert({ chave: "sandy_usuario_id", valor: id }, { onConflict: "chave" });
  return id!;
}
async function jwtSandy(): Promise<string> {
  const id = await usuarioSandy();
  const { data: u } = await supabase.auth.admin.getUserById(id);
  const email = u?.user?.email;
  if (!email) throw new Error("usuário da Sandy sem e-mail");
  let ultimo = "";
  // Dois envios ao mesmo tempo invalidam o link um do outro: tenta de novo com intervalo aleatório.
  for (let i = 0; i < 5; i++) {
    const { data: l, error: e1 } = await supabase.auth.admin.generateLink({ type: "magiclink", email });
    if (!e1 && l?.properties?.hashed_token) {
      // Cliente separado: assim a sessão da Sandy não troca as permissões do cliente principal.
      const outro = createClient(URL_BASE, CHAVE_SERVICO, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: s, error: e2 } = await outro.auth.verifyOtp({ token_hash: l.properties.hashed_token, type: "magiclink" });
      if (!e2 && s?.session?.access_token) return s.session.access_token;
      ultimo = e2?.message ?? "sem sessão";
    } else ultimo = e1?.message ?? "sem link";
    await dormir(1500 + Math.random() * 4000);
  }
  throw new Error(`sessão da Sandy: ${ultimo}`);
}

// ---------------------------------------------------------------------
// Ficha do anúncio (dados reais da API do Mercado Livre: descrição, atributos, tamanhos e cores)
// ---------------------------------------------------------------------
const tokenML = (lojaId: string) => tokenMLCompartilhado(supabase, lojaId);
async function chamarML(caminho: string, token: string | null): Promise<any> {
  const r = await fetch(`${ML_API}${caminho}`, {
    headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`ML ${r.status} em ${caminho}`);
  return await r.json();
}
// Devolve só o que ajuda a responder; nunca quantidades de estoque (apenas disponível sim/não).
async function fichaDoAnuncio(lojaId: string, marketplace: string, extras: any): Promise<any | null> {
  if (marketplace !== "mercado_livre") return null;
  const itemId = String(extras?.item_id ?? extras?.item?.id ?? "").trim();
  if (!/^MLB\d+$/i.test(itemId)) return null;
  try {
    const token = await tokenML(lojaId);
    const [it, ds] = await Promise.all([
      chamarML(`/items/${itemId}`, token),
      chamarML(`/items/${itemId}/description`, token).catch(() => null),
    ]);
    const ignorar = /gtin|sku|codigo|código|condi/i;
    const atributos = (it.attributes ?? []).filter((a: any) => a.value_name && !ignorar.test(`${a.id} ${a.name}`)).slice(0, 30).map((a: any) => `${a.name}: ${a.value_name}`);
    const variacoes = (it.variations ?? []).slice(0, 60).map((v: any) => ({
      opcoes: (v.attribute_combinations ?? []).map((a: any) => `${a.name}: ${a.value_name}`).join(", "),
      disponivel: Number(v.available_quantity ?? 0) > 0 ? "sim" : "não",
    }));
    return {
      titulo: it.title, status_do_anuncio: it.status, preco: it.price,
      disponivel: variacoes.length ? undefined : (Number(it.available_quantity ?? 0) > 0 ? "sim" : "não"),
      atributos, variacoes_tamanho_cor: variacoes.length ? variacoes : "o anúncio não tem variações (tamanho e cor são os do título)",
      descricao: String(ds?.plain_text ?? "").replace(/\s+/g, " ").trim().slice(0, 1500) || undefined,
    };
  } catch (e) {
    await diag("sandy-atender", `ficha do anúncio ${itemId}: ${e instanceof Error ? e.message : e}`);
    return null;
  }
}

// ---------------------------------------------------------------------
// Acolhimento: pedido errado, cancelamento, devolução (texto fixo, aprovado pelo Paulo)
// ---------------------------------------------------------------------
function montarAcolhimento(nome: string, tom: string, jaRespondeu: boolean, varios = false): string {
  const nomeOk = /^[A-Za-zÀ-ÿ]{2,20}$/.test(nome) ? nome.charAt(0).toUpperCase() + nome.slice(1).toLowerCase() : "";
  const partes = [
    `${nomeOk && !jaRespondeu ? `Olá, ${nomeOk}! ` : ""}Sentimos muito pela situação.`,
    "Essa não é a experiência que queremos proporcionar aos nossos clientes.",
    varios ? "Você tem direito à devolução gratuita: pode devolver o pedido completo ou apenas o produto que não atendeu à sua expectativa." : "Você tem direito à devolução gratuita do seu pedido.",
    "Nossa equipe vai te acompanhar por aqui nos próximos passos.",
  ];
  if (tom === "calmo") partes.push("Se depois do reembolso você quiser comprar conosco novamente, vamos redobrar a nossa atenção com o seu pedido.");
  return partes.join(" ");
}

// ---------------------------------------------------------------------
// Modelo
// ---------------------------------------------------------------------
const ESQUEMA = {
  name: "decisao_sandy",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["acao", "resposta", "motivo", "tom", "nome", "sem_problema", "nao_serviu", "varios_produtos", "duvida_politica", "anotar_obs"],
    properties: {
      anotar_obs: { type: "string", description: "Preencha SOMENTE quando o cliente pede troca/alteração de tamanho, cor ou modelo de um pedido que AINDA NÃO FOI DESPACHADO (você avisou que vai colocar na observação do pedido). Escreva a observação curta para a equipe, ex.: \"Trocar para o tamanho 40\". Vazio em qualquer outro caso." },
      duvida_politica: { type: "boolean", description: "true SOMENTE se o cliente faz uma pergunta informativa sobre como funciona devolução, troca ou reembolso (para onde vai o dinheiro, quando cai, se pode devolver só um item do kit) E a BASE DE CONHECIMENTO tem a resposta. Vale também para perguntas sobre o andamento ou os próximos passos de uma devolução, reembolso ou cancelamento já em curso. false se a base não responde ou ele pede uma decisão que só uma pessoa toma." },
      varios_produtos: { type: "boolean", description: "true se o cliente comprou mais de um produto (ele diz que comprou dois ou mais itens, ou os dados do pedido mostram mais de um). false se for um produto só ou não der para saber." },
      nao_serviu: { type: "boolean", description: "true SOMENTE se o cliente recebeu o produto que pediu (mesmo modelo, cor e tamanho do pedido, sem defeito) mas ele não serviu: ficou grande, pequeno ou apertado, ou quer trocar de número ou devolver por isso. false se disser que veio tamanho/modelo diferente do pedido, defeito, produto errado ou danificado." },
      sem_problema: { type: "boolean", description: "true SOMENTE se o cliente deixou claro que não existe problema: foi engano ou confusão dele (olhou outro pedido, achou que era desta loja, pedido já chegou certo, desistiu da reclamação). false em qualquer outro caso." },
      acao: { type: "string", enum: ["responder", "acolher", "escalar"] },
      resposta: { type: "string", description: "Texto para o cliente. Vazio se a ação for escalar ou acolher." },
      tom: { type: "string", enum: ["calmo", "irritado"], description: "calmo SOMENTE se o cliente for educado e tranquilo. irritado se houver reclamação enfática, exigência, ironia, palavrão, caixa alta, exclamações, ofensa ou ameaça. Na dúvida, irritado." },
      nome: { type: "string", description: "Primeiro nome do cliente se for nome de pessoa de verdade; vazio se for apelido, usuário com números ou sem cara de nome." },
      motivo: { type: "string", description: "Em uma frase curta, para a equipe: por que respondeu ou por que passou para uma pessoa." },
    },
  },
};

function instrucoes(ctx: any): string {
  return [
    `Você é a Sandy, atendente virtual da loja "${ctx.loja}" no ${ctx.marketplace}. Responde em português do Brasil, com educação, calor humano e objetividade.`,
    "REGRAS:",
    "1. Use SOMENTE as informações da seção BASE DE CONHECIMENTO e os dados do pedido/anúncio fornecidos. Nunca invente prazos, preços, estoque, políticas, medidas ou características.",
    "2. Acompanhe o cliente o máximo que puder: responda sempre que a base ou os dados tiverem a resposta, mesmo em conversa de devolução, reembolso ou reclamação. Escolha acao=escalar SOMENTE quando você realmente não souber o que responder: a informação não está na base nem nos dados, ou o cliente pede uma decisão que só uma pessoa pode tomar (desconto, reembolso parcial, indenização, exceção às regras, alteração do pedido). Nunca invente para evitar escalar. (Escalar significa que o sistema vai encaminhar o cliente ao suporte do marketplace; ninguém da equipe responde.)",
    "3. Use acao=acolher quando o cliente disser que recebeu pedido errado, diferente do anúncio ou com defeito, ou quiser cancelar, devolver ou ser reembolsado. Nesse caso não escreva resposta (o texto de acolhimento é montado pelo sistema); preencha tom e nome. Escale (acao=escalar) quando o cliente: pedir troca de tamanho/cor por erro nosso (veio diferente do pedido) ou indenização; ameace com medidas legais; pedir para falar com uma pessoa; mandar algo que você não entende.",
    "4. Nunca prometa reembolso, troca, desconto, brinde ou prazo que não esteja na base. Nunca peça nem passe telefone, e-mail, link, WhatsApp ou qualquer contato fora da plataforma (o marketplace proíbe).",
    "5. Mensagem curta: até 4 frases, sem listas, sem markdown, no máximo 1 emoji. Cumprimente pelo primeiro nome apenas se ainda não houve resposta da loja nesta conversa.",
    "6. Se o cliente apenas agradecer ou se despedir, responda de forma breve e cordial (acao=responder).",
    "7. Responda a pergunta que o cliente fez agora, sem repetir o que já foi dito antes. Não acrescente informação sobre o produto, promoção ou política que ele não perguntou.",
    "7b. Escreva como uma pessoa escreveria no chat. Nunca diga que sente muito por uma dúvida, uma pergunta ou uma atualização: só lamente quando houver um problema de verdade, dizendo qual é (ex.: \"Sinto muito pelo atraso\"). Só chame a compra de kit se os dados do pedido ou do anúncio mostrarem um kit.",
    "8. Se existir FICHA DO ANÚNCIO nos dados, ela é a fonte para descrição, material, gênero, tamanhos e cores. Só confirme um tamanho ou cor se ele aparecer em variacoes_tamanho_cor com disponivel=sim (ou, em anúncio sem variações, se for o do título e disponivel=sim). Se não aparecer, estiver indisponível, ou não houver ficha, escale. Nunca informe quantidade em estoque.",
    `9. LOGÍSTICA (atraso, demora, reagendamento da entrega, entrega em endereço diferente, rastreio parado, extravio, "consta entregue e não recebi", transportadora): a logística é SEMPRE responsabilidade do ${ctx.marketplace}, nunca da loja. Use acao=responder (nunca escalar por esse motivo, mesmo com cliente irritado): se ele reclamar de atraso ou de um problema, primeiro mostre que se importa e que sente muito; se ele só perguntar quando chega ou como está o pedido, sem reclamar, comece direto pela informação, sem pedir desculpas. Depois deixe claro, com educação, que o envio e a entrega ficam com o ${ctx.marketplace} e que a loja não tem controle sobre a rota nem sobre o prazo; oriente a acompanhar o pedido pelo aplicativo do ${ctx.marketplace} e, se precisar, falar com o suporte do próprio ${ctx.marketplace} pelo app. Não prometa prazo e não critique a transportadora nem o marketplace. Se além disso o cliente pedir reembolso, devolução ou cancelamento, use acao=acolher.`,
    "10. Analise SOMENTE as MENSAGENS NOVAS do cliente. Tudo que veio antes (HISTÓRICO ANTERIOR) já foi tratado pela loja: nunca escale por causa de um pedido antigo que a loja já respondeu. Se as mensagens novas apenas agradecem, confirmam, concordam, se despedem ou só informam algo sem pedir nada (ex.: \"tá bom, obrigada\", \"vou ver com minha colega\", \"entendi\"), a conversa está resolvida: responda brevemente com cordialidade (acao=responder), sem repetir o que já foi dito e sem fazer novas perguntas. Escale somente se houver pedido ou dúvida NOVA que você não consiga resolver com a base.",
    "12. ENGANO DO CLIENTE: se as mensagens novas mostram que o problema não existe (ele olhou outro pedido, achou que era desta loja, o pedido já chegou certo, foi confusão dele), marque sem_problema=true, use acao=responder e encerre com leveza e simpatia, sem usar o texto de logística nem de acolhimento e sem escalar. Exemplo: \"Ah, sem problemas! Que bom que está tudo certo com o seu pedido 😊 Qualquer dúvida, estamos à disposição.\" Se houver qualquer dúvida de que o problema realmente acabou, sem_problema=false.",
    "13. PRODUTO NÃO SERVIU: se o cliente recebeu o produto que pediu e ele não serviu (grande, pequeno, apertado) e quer trocar de número ou devolver, marque nao_serviu=true e use acao=responder (nunca acolher nem escalar), seguindo EXATAMENTE a orientação da BASE DE CONHECIMENTO sobre produto que não serviu: tranquilize o cliente, informe o direito à devolução e oriente o passo a passo e o motivo correto a escolher. Se a base não tiver orientação sobre isso para este marketplace, escale (nao_serviu=false). Se o cliente disser que veio tamanho ou modelo diferente do que pediu, defeito, produto errado ou danificado, nao_serviu=false (acolher ou escalar conforme as regras acima).",
    "14. COM ANEXO: se os dados disserem que o cliente anexou foto, você não vê a imagem. Se o texto descreve problema com o produto (veio diferente do anunciado, de outra marca, qualidade ou acabamento inferior, defeito, errado), use acao=acolher e marque varios_produtos=true se ele comprou mais de um produto. Qualquer outro assunto com anexo: acao=escalar.",
    "15. DÚVIDA SOBRE COMO FUNCIONA (devolução, troca, reembolso): se o cliente apenas pergunta como funciona (para onde vai o reembolso, quando cai, se pode trocar ou devolver só um par de um kit) e a BASE DE CONHECIMENTO responde, marque duvida_politica=true e use acao=responder, seguindo a base. Se a base não responder, ou o cliente pedir uma decisão que só uma pessoa toma (exceção, reembolso parcial, indenização), duvida_politica=false e escale ou acolha conforme as regras acima.",
    "16. ACOMPANHAMENTO: se a loja já acolheu o cliente ou ele já iniciou uma devolução, reembolso ou cancelamento, continue ao lado dele. Responda dúvidas sobre andamento, prazos, etiqueta, postagem e reembolso usando a base (marque duvida_politica=true), com empatia e sem repetir o que já foi dito. Se ele estiver irritado, reconheça o incômodo antes de orientar. Escale só se ele pedir algo que só uma pessoa decide ou se a base não tiver a resposta.",
    "17. DEVOLUÇÃO, REEMBOLSO OU TROCA NO APP DO MARKETPLACE (cliente diz que tentou e o app negou, deu erro, o prazo acabou, só aparece reembolso mas ele quer troca, a solicitação foi recusada): isso é decidido e processado pelo próprio marketplace, e a loja não tem controle. Se a BASE DE CONHECIMENTO tiver orientação para esse caso (ex.: direcionar ao atendimento do marketplace com passo a passo), use acao=responder, marque duvida_politica=true e siga a base: empatia, explicar que o processo é do marketplace e orientar a falar com o atendimento dele. Isto vale mesmo que a regra 3 cite troca. Não prometa troca, reembolso nem exceção de prazo. Escale só se ele pedir uma decisão que só uma pessoa da loja toma.",
    "18. TROCA DE TAMANHO, COR OU MODELO DEPOIS DA COMPRA (pedido feito, o cliente quer outro número, cor ou modelo): olhe \"Pedido já despachado\" nos dados. Se SIM: tranquilize e oriente a devolução pelo marketplace, seguindo a base (a troca direta não existe; ele devolve e, se quiser, compra de novo) e marque duvida_politica=true. Se NÃO (ainda não enviado): diga com simpatia que vamos colocar a alteração na observação do pedido, que a equipe fará o possível para separar já com a mudança, e preencha anotar_obs com a alteração pedida (ex.: \"Trocar tamanho para 40\"). Só preencha anotar_obs se o cliente disse claramente o que quer (número/cor/modelo); se faltar, pergunte qual. Se for \"desconhecido\" (não dá para confirmar): diga com simpatia que o pedido já foi embalado e por isso não é possível fazer a troca, e oriente a devolução pelo marketplace e a nova compra do tamanho certo, como no caso SIM (duvida_politica=true, anotar_obs vazio). Nunca prometa que a troca será feita. Em kit, vale a regra da base sobre kits.",
    "11. Se os dados disserem que a loja JÁ acolheu o cliente, nunca use acao=acolher de novo e nunca repita o texto de acolhimento. Se a mensagem nova não trouxer pedido novo, responda breve e cordialmente (ex.: informar que, se decidirem seguir com a devolução, é só avisar por aqui que a equipe ajuda). Se houver dúvida nova sobre devolução, reembolso ou cancelamento, responda com a base (regras 15 e 16); escale (acao=escalar) apenas se a base não responder ou se ele pedir uma decisão que só uma pessoa toma.",
  ].join("\n");
}

async function perguntarAoModelo(ctx: any): Promise<{ acao: string; resposta: string; motivo: string; tom: string; nome: string; sem_problema: boolean; nao_serviu: boolean; varios_produtos: boolean; duvida_politica: boolean; anotar_obs: string }> {
  if (!OPENAI) throw new Error("OPENAI_API_KEY não cadastrada nos Segredos do Supabase");
  const base = ctx.conhecimento.length
    ? ctx.conhecimento.map((k: any) => `### ${k.titulo}\n${k.texto}`).join("\n\n")
    : "(vazia)";
  const dados = [
    `Primeiro nome do cliente: ${ctx.primeiroNome}`,
    ctx.produto ? `Anúncio/produto: ${ctx.produto}` : null,
    ctx.pedido ? `Dados do pedido: ${JSON.stringify(ctx.pedido)}` : "Sem pedido associado (pergunta antes da compra).",
    ctx.ficha ? `FICHA DO ANÚNCIO (dados reais do marketplace): ${JSON.stringify(ctx.ficha)}` : "Sem ficha do anúncio disponível.",
    ctx.situacao ? `Situação: ${ctx.situacao}` : null,
    `A loja já respondeu nesta conversa: ${ctx.jaRespondeu ? "sim" : "não"}`,
    ctx.temAnexo ? "O cliente anexou foto ou arquivo (você NÃO consegue ver a imagem; baseie-se somente no texto)." : null,
    `Pedido já despachado: ${ctx.despachado}`,
    ctx.proibirAcolher ? "ATENÇÃO: a loja JÁ acolheu este cliente. É PROIBIDO usar acao=acolher. Responda com a base de conhecimento (acao=responder) ou, se a base não tiver a resposta ou ele pedir uma decisão só humana, acao=escalar." : null,
    ctx.jaAcolheu ? "A loja JÁ acolheu este cliente (pedido errado/cancelamento/devolução) e a equipe acompanha o caso." : null,
  ].filter(Boolean).join("\n");
  const linha = (m: any) => `${m.de === "cliente" ? "CLIENTE" : "LOJA"}: ${m.texto}`;
  const antigas = ctx.mensagens.filter((m: any) => !m.nova).map(linha).join("\n") || "(nenhuma)";
  const novasTxt = ctx.mensagens.filter((m: any) => m.nova).map(linha).join("\n") || "(nenhuma)";
  const historico = `HISTÓRICO ANTERIOR (já foi tratado; a loja já respondeu o que era pedido até aqui):\n${antigas}\n\nMENSAGENS NOVAS DO CLIENTE (analise SOMENTE estas, no contexto do histórico):\n${novasTxt}`;
  // Tenta de novo quando a OpenAI está sobrecarregada (503/429/500): cliente nunca pode ficar sem resposta por falha momentânea.
  let r: Response | null = null, j: any = {};
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${OPENAI}` },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        model: MODELO,
        temperature: 0.3,
        ...limites(MODELO, 400),
        response_format: { type: "json_schema", json_schema: ESQUEMA },
        messages: [
          { role: "system", content: instrucoes(ctx) },
          { role: "user", content: `BASE DE CONHECIMENTO:\n${base}\n\nDADOS:\n${dados}\n\nCONVERSA:\n${historico}\n\nDecida agora.` },
        ],
      }),
    }).catch(() => null);
    j = r ? await r.json().catch(() => ({})) : {};
    if (r && r.ok) break;
    if (r && ![429, 500, 502, 503, 504].includes(r.status)) break;
    await dormir(2000 * (tentativa + 1));
  }
  if (!r) throw new Error("OpenAI sem resposta");
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${String(j?.error?.message ?? "").slice(0, 200)}`);
  // Guarda o consumo (tokens e custo) para a página de custos da Central.
  if (j?.usage) {
    try { await supabase.rpc("sandy_registrar_uso", { p_origem: ctx.origemUso ?? "atendimento", p_conversa: ctx.conversaId ?? null, p_modelo: MODELO, p_entrada: j.usage.prompt_tokens ?? 0, p_cache: j.usage.prompt_tokens_details?.cached_tokens ?? 0, p_saida: j.usage.completion_tokens ?? 0 }); } catch (_) { /* não atrapalha o atendimento */ }
  }
  const bruto = j?.choices?.[0]?.message?.content;
  const d = JSON.parse(bruto ?? "{}");
  if (!["responder", "acolher", "escalar"].includes(d.acao)) throw new Error("resposta do modelo fora do formato");
  return { acao: d.acao, resposta: String(d.resposta ?? "").trim(), motivo: String(d.motivo ?? "").trim(), tom: d.tom === "irritado" ? "irritado" : "calmo", nome: String(d.nome ?? "").trim(), sem_problema: d.sem_problema === true, nao_serviu: d.nao_serviu === true, varios_produtos: d.varios_produtos === true, duvida_politica: d.duvida_politica === true, anotar_obs: String(d.anotar_obs ?? "").trim().slice(0, 300) };
}

// ---------------------------------------------------------------------
// Decisão
// ---------------------------------------------------------------------
async function registrar(conversaId: string, decisao: string, motivo: string | null, resposta: string | null, simular: boolean) {
  if (simular) return;
  await supabase.from("sandy_registros").insert({ conversa_id: conversaId, decisao, motivo: motivo?.slice(0, 500) ?? null, resposta: resposta?.slice(0, 1500) ?? null, modelo: MODELO });
}
// Texto fixo para quando a Sandy não tem a resposta: encaminha o cliente ao suporte do próprio marketplace (a equipe não responde mais chats).
function textoSuporte(mk: string, temPedido: boolean): string {
  const nomes: Record<string, string> = { mercado_livre: "Mercado Livre", shopee: "Shopee", tiktok_shop: "TikTok Shop" };
  const caminho: Record<string, string> = {
    mercado_livre: "abra o app, vá em Ajuda, depois em Compras, selecione o pedido e escolha Preciso de ajuda",
    shopee: "abra o app, toque em Eu, depois em Central de Ajuda e Chat Shopee (se aparecer o robô, escreva \"falar com atendente\")",
    tiktok_shop: "abra o app do TikTok, vá na aba Loja, toque no Menu, depois em Ajuda e em Falar com o TikTok Shop",
  };
  const nome = nomes[mk] ?? "marketplace", cam = caminho[mk] ?? "abra o pedido no aplicativo e procure a opção de ajuda";
  if (!temPedido) return `Olá! Para essa informação, confira a descrição e as opções de tamanho e cor no próprio anúncio: o que aparece disponível na seleção é o que temos no momento. Se for sobre um pedido já feito, ${cam}. Qualquer outra dúvida, é só perguntar. 😊`;
  return `Sinto muito pelo transtorno e entendo a sua situação. Esse é um caso que o próprio ${nome} consegue analisar e resolver, e a loja não tem controle sobre esse processo. Para falar com o atendimento, ${cam}, explicando o que aconteceu e anexando fotos, se tiver. Estamos à disposição para qualquer outra dúvida. 😊`;
}
// Regra do Paulo: a Sandy não passa chat para a equipe. Quando não sabe responder, encaminha o cliente ao suporte do marketplace.
// semResposta: não envia nada (marketplace bloqueou, limite de respostas); a conversa só sai das pendentes.
async function escalar(conversaId: string, motivo: string, simular: boolean, semResposta = false) {
  if (simular) return;
  const sair = async (decisao: string, texto: string | null) => {
    await supabase.from("conversas").update({ escalada_motivo: null, aguardando_resposta: false }).eq("id", conversaId);
    await registrar(conversaId, decisao, motivo, texto, false);
  };
  const { data: cv } = await supabase.from("conversas").select("dados_extras, lojas(marketplace)").eq("id", conversaId).maybeSingle();
  const lj: any = Array.isArray(cv?.lojas) ? cv?.lojas[0] : cv?.lojas;
  const mk = String(lj?.marketplace ?? "");
  if (semResposta || !RESPONDER[mk]) return await sair("escalou", null);
  // Evita repetir o mesmo encaminhamento ao cliente que insiste.
  const { count: jaEncaminhou } = await supabase.from("sandy_registros").select("id", { count: "exact", head: true })
    .eq("conversa_id", conversaId).like("motivo", "[suporte]%").gt("criado_em", new Date(Date.now() - 24 * 3600_000).toISOString());
  if ((jaEncaminhou ?? 0) >= 2) return await sair("escalou", null);
  const texto = textoSuporte(mk, (cv?.dados_extras as any)?.tipo === "pedido");
  try {
    await supabase.from("conversas").update({ atendente_id: null, atendida_por_ia: false }).eq("id", conversaId);
    const jwt = await jwtSandy();
    const r = await fetch(`${URL_BASE}/functions/v1/${RESPONDER[mk]}`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}`, apikey: CHAVE_SERVICO },
      body: JSON.stringify({ conversa_id: conversaId, texto }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) return await sair("erro", `Não consegui enviar o encaminhamento: ${String(j.erro ?? r.status).slice(0, 200)}`);
    if (j.mensagem_id) await supabase.from("mensagens").update({ enviada_por_ia: true, enviada_por: null }).eq("id", j.mensagem_id);
    await supabase.from("conversas").update({ atendente_id: null, atendida_por_ia: true, escalada_motivo: null }).eq("id", conversaId);
    await registrar(conversaId, "respondeu", `[suporte] ${motivo}`, texto, false);
  } catch (e) { await sair("erro", `Falha ao encaminhar ao suporte: ${e instanceof Error ? e.message : e}`); }
}

// Pedido já saiu da loja? (shipped/entregue = sim; pendente/pronto para envio = não; sem dado = desconhecido)
function despachadoDe(de: any): string {
  const st = norm(String(de?.envio?.status ?? "")), pst = norm(String(de?.status ?? ""));
  if (/shipped|enviado|delivered|entregue|a caminho|out_for|completed|to_confirm/.test(st) || /shipped|completed|delivered|to_confirm/.test(pst)) return "sim";
  if (/pending|ready_to_ship|preparado|processed|buffered/.test(st) || /^(paid|unpaid|ready_to_ship|processed|pending)$/.test(pst)) return "não";
  return "desconhecido";
}

// Verifica se o texto da Sandy é seguro de enviar.
function textoSeguro(t: string): string | null {
  if (!t) return "resposta vazia";
  if (t.length > 700) return "resposta longa demais";
  if (/https?:\/\/|www\.|\.com\b|@\w|\b\d{8,}\b|whats/i.test(t)) return "resposta com contato ou link externo";
  return null;
}

// assumirHumano: conversa antiga ou que uma pessoa já atendeu, mas o cliente ficou esperando; a Sandy continua de onde parou (a varredura só chama depois de uma espera mínima).
async function atender(conversaId: string, simular: boolean, textoTeste?: string, assumirHumano = false): Promise<any> {
  const saida: any = { conversa: conversaId, simular };

  const { data: cfg } = await supabase.from("configuracoes").select("chave, valor").in("chave", ["sandy_ativa", "sandy_escalar_palavras", "sandy_graves_palavras", "sandy_acolher_palavras", "sandy_usuario_id"]);
  const c = Object.fromEntries((cfg ?? []).map((x: any) => [x.chave, x.valor]));
  const { data: conv } = await supabase.from("conversas")
    .select("id, loja_id, tipo, cliente_nome, produto_titulo, dados_extras, situacao, bloqueada, atendente_id, ultima_mensagem_em, ultima_mensagem_de, sandy_trava_em, criado_em, lojas(nome, marketplace, sandy_ativa)")
    .eq("id", conversaId).maybeSingle();
  if (!conv) return { ...saida, resultado: "conversa não encontrada" };
  const loja: any = Array.isArray(conv.lojas) ? conv.lojas[0] : conv.lojas;

  if (!simular) {
    if (c.sandy_ativa !== "true") return { ...saida, resultado: "Sandy desligada" };
    if (!loja?.sandy_ativa) return { ...saida, resultado: "Sandy desligada nesta loja" };
    if (conv.atendente_id && conv.atendente_id !== c.sandy_usuario_id && !assumirHumano) return { ...saida, resultado: "uma pessoa está atendendo" };
    if (conv.bloqueada) return { ...saida, resultado: "conversa bloqueada" };
    if (conv.situacao && SEM_ENVIO.includes(conv.situacao) && loja.marketplace === "mercado_livre") return { ...saida, resultado: "marketplace não aceita mensagens" };
    if (conv.ultima_mensagem_de !== "cliente") return { ...saida, resultado: "a última mensagem não é do cliente" };
    if (!conv.ultima_mensagem_em) return { ...saida, resultado: "mensagem antiga demais" };
    if (assumirHumano && Date.now() - new Date(conv.ultima_mensagem_em).getTime() < 20 * 60_000) return { ...saida, resultado: "dando tempo para a pessoa responder" };
    if (!assumirHumano && Date.now() - new Date(conv.ultima_mensagem_em).getTime() > JANELA_MIN * 60_000) {
      const { data: ult } = await supabase.from("mensagens").select("criado_em").eq("conversa_id", conversaId).eq("de", "cliente").order("enviada_em", { ascending: false }).limit(1).maybeSingle();
      const gravada = ult?.criado_em ? new Date(ult.criado_em).getTime() : 0;
      const chegouAgora = Date.now() - gravada <= JANELA_MIN * 60_000;
      const naoEhHistorico = Date.now() - new Date(conv.ultima_mensagem_em).getTime() <= ATRASO_MAX_H * 3_600_000 && gravada - new Date(conv.criado_em).getTime() > 120_000;
      if (!(chegouAgora && naoEhHistorico)) return { ...saida, resultado: "mensagem antiga demais" };
    }
    if (!RESPONDER[loja.marketplace]) return { ...saida, resultado: "marketplace sem envio" };
    // Trava para duas execuções não responderem a mesma conversa ao mesmo tempo.
    const limite = new Date(Date.now() - 2 * 60_000).toISOString();
    const { data: trava } = await supabase.from("conversas").update({ sandy_trava_em: new Date().toISOString() })
      .eq("id", conversaId).or(`sandy_trava_em.is.null,sandy_trava_em.lt.${limite}`).select("id");
    if (!trava?.length) return { ...saida, resultado: "já em atendimento" };
  }

  try {
    // Mensagens da conversa
    const { data: msgs } = await supabase.from("mensagens").select("id, de, texto, anexos, enviada_em, enviada_por_ia")
      .eq("conversa_id", conversaId).order("enviada_em", { ascending: false }).limit(14);
    let ordem = (msgs ?? []).slice().reverse();
    let ultimaLoja = [...ordem].reverse().find((m: any) => m.de === "loja");
    let novas = ordem.filter((m: any) => m.de === "cliente" && (!ultimaLoja || m.enviada_em >= ultimaLoja.enviada_em)); // empate conta como nova: a boas-vindas automática da loja chega no mesmo segundo do toque do cliente
    // Teste: avalia uma frase avulsa de cliente como se fosse a única mensagem da conversa.
    if (simular && textoTeste) {
      novas = [{ de: "cliente", texto: textoTeste, anexos: [], enviada_em: new Date().toISOString() }];
      ordem = [...novas];
    }
    if (!novas.length) return { ...saida, resultado: "sem mensagem nova do cliente" };

    // Se chegou mensagem depois da espera, deixa a execução mais nova cuidar.
    const textoNovo = novas.map((m: any) => m.texto ?? "").join(" \n ");

    // 1. Regras fixas (sem gastar com o modelo)
    const lista = (k: string) => String(c[k] ?? "").split(",").map((p) => norm(p.trim())).filter(Boolean);
    const alvo = norm(textoNovo);
    const grave = lista("sandy_graves_palavras").find((p) => alvo.includes(p));
    if (grave) {
      const motivo = `Assunto grave (“${grave}”). Encaminhado ao suporte do marketplace.`;
      await escalar(conversaId, motivo, simular); return { ...saida, decisao: "escalou", motivo };
    }
    // Foto/arquivo: a Sandy não vê a imagem. Só segue para análise se o cliente também escreveu algo útil (aí só pode acolher; resposta comum vira encaminhamento ao suporte).
    const temAnexo = novas.some((m: any) => Array.isArray(m.anexos) && m.anexos.length);
    const textoUtil = textoNovo.replace(/\[(Produto|Pedido)\][\s\w-]*/gi, "").trim().length >= 15;
    const gatilhoAcolher = lista("sandy_acolher_palavras").find((p) => alvo.includes(p));
    if (!gatilhoAcolher) {
      if (temAnexo && !textoUtil) {
        const motivo = "Cliente enviou foto ou arquivo. Encaminhado ao suporte do marketplace.";
        await escalar(conversaId, motivo, simular); return { ...saida, decisao: "escalou", motivo };
      }
      // Assunto de logística (atraso, reagendamento, endereço...) é do marketplace: a Sandy responde, não escala por palavra de irritação.
      const logistica = /atras|demor|reagend|endere[cç]o|rastre|transportad|correio|entrega|chegou|chegar|prazo|extravi|entregador|a caminho|ainda nao recebi|nao recebi/.test(alvo);
      const achada = logistica ? undefined : lista("sandy_escalar_palavras").find((p) => alvo.includes(p));
      if (achada) {
        const motivo = `Assunto sensível (“${achada}”). Encaminhado ao suporte do marketplace.`;
        await escalar(conversaId, motivo, simular); return { ...saida, decisao: "escalou", motivo };
      }
    }
    // Já acolheu este cliente (últimos 30 dias)? Então a Sandy só responde cordialmente ao que não pedir nada novo.
    const { count: acolhimentos } = await supabase.from("sandy_registros").select("id", { count: "exact", head: true })
      .eq("conversa_id", conversaId).eq("decisao", "respondeu").like("motivo", "[acolhimento]%").gt("criado_em", new Date(Date.now() - 30 * 24 * 3600_000).toISOString());
    // Também vale quando o texto de acolhimento já aparece nas mensagens da loja (mesmo sem registro da Sandy).
    const jaAcolheu = (acolhimentos ?? 0) > 0 || ordem.some((m: any) => m.de === "loja" && /Sentimos muito pela situa[cç][aã]o/i.test(String(m.texto ?? "")));
    const { data: recentes } = await supabase.from("sandy_registros").select("motivo")
      .eq("conversa_id", conversaId).eq("decisao", "respondeu").gt("criado_em", new Date(Date.now() - 24 * 3600_000).toISOString());
    const count = (recentes ?? []).filter((r: any) => !String(r.motivo ?? "").startsWith("[encerramento]")).length;
    if (count >= MAX_RESPOSTAS_24H) {
      const motivo = "A Sandy já respondeu várias vezes hoje nesta conversa.";
      await escalar(conversaId, motivo, simular, true); return { ...saida, decisao: "escalou", motivo };
    }

    // Cliente só agradeceu ou confirmou ("ok", "obrigada", "tá bom"): responde breve e cordialmente (nunca em silêncio).
    const PALAVRAS_FIM = new Set("ok okay blz beleza certo certinho show top otimo otima perfeito combinado entendi entendido ta bom boa tudo bem de nada valeu vlw obrigado obrigada obrigadao obrigadinha obrigadinho muito brigado brigada grato grata gratidao agradeco agradecida fico no aguardo ate mais abraco abracos deus abencoe e eu que por sim isso mesmo fechado positivo tranquilo td joia legal massa disponha".split(" "));
    const palavras = alvo.replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
    const soAgradece = !!ultimaLoja && !gatilhoAcolher && !/\?/.test(textoNovo) && palavras.length > 0 && palavras.length <= 8
      && palavras.every((w) => PALAVRAS_FIM.has(w)) && !novas.some((m: any) => Array.isArray(m.anexos) && m.anexos.length);
    // Regra do Paulo: agradecimento final do cliente também conta como demora se ficar sem resposta. Nunca encerra em silêncio: responde (abaixo).

    // 2. Modelo
    const { data: base } = await supabase.from("sandy_conhecimento").select("titulo, texto, escopo").eq("ativo", true);
    const conhecimento = (base ?? []).filter((k: any) => k.escopo === "todas" || k.escopo === loja.marketplace);
    const rotulo: Record<string, string> = { mercado_livre: "Mercado Livre", shopee: "Shopee", tiktok_shop: "TikTok Shop" };
    const de = conv.dados_extras ?? {};
    const pedido = de?.tipo === "pedido" ? { status: de.status, envio: de.envio, item: de.item, total: de.total, feito_em: de.feito_em } : null;
    const ficha = await fichaDoAnuncio(conv.loja_id, loja.marketplace, de);
    const ctx = {
      ficha,
      loja: loja.nome, marketplace: rotulo[loja.marketplace] ?? loja.marketplace,
      primeiroNome: String(conv.cliente_nome ?? "").trim().split(/\s+/)[0] || "cliente",
      produto: conv.produto_titulo, pedido, situacao: conv.situacao, jaRespondeu: !!ultimaLoja, jaAcolheu, temAnexo, conhecimento,
      despachado: despachadoDe(de), proibirAcolher: false,
      conversaId, origemUso: simular ? "simulacao" : "atendimento",
      mensagens: ordem.filter((m: any) => m.texto).map((m: any) => ({ de: m.de, texto: String(m.texto).slice(0, 600), nova: novas.includes(m) })),
    };
    // Cliente só mandou o cartão do produto/pedido, sem escrever nada: pergunta como pode ajudar (sem gastar com o modelo).
    // Formatos: "Produto enviado", "Pedido enviado" e "[Pedido] 5868..." (só o número do pedido).
    const ehCartao = (t: string) => /^(Produto|Pedido) enviado\b/i.test(t) || /^\[(Produto|Pedido)\]\s*[\w-]*$/i.test(t);
    const soCartao = novas.every((m: any) => ehCartao(String(m.texto ?? "").trim()) && !(Array.isArray(m.anexos) && m.anexos.length));
    const falouPedido = novas.some((m: any) => /pedido/i.test(String(m.texto ?? "")));
    let d;
    if (soCartao) {
      const cn = String(conv.cliente_nome ?? "").trim();
      // Só usa o nome se parecer nome de pessoa (maiúscula no início ou nome completo), nunca nome de usuário tipo "joao123" ou "jhonnielramon".
      const pareceNome = /^[A-Za-zÀ-ÿ]{2,14}$/.test(ctx.primeiroNome) && !/\d/.test(cn) && (/^[A-ZÀ-Ý]/.test(cn) || /\s/.test(cn));
      const nome = pareceNome ? ctx.primeiroNome.charAt(0).toUpperCase() + ctx.primeiroNome.slice(1).toLowerCase() : "";
      d = { acao: "responder", tom: "calmo", nome,
        resposta: `Olá${nome ? `, ${nome}` : ""}! Tudo bem? 😊 Vi que você nos enviou ${falouPedido ? "o seu pedido" : "este produto"}. Você tem alguma dúvida sobre ele? Me conta como posso te ajudar!`,
        motivo: "Cliente enviou só o cartão do produto/pedido, sem mensagem; a Sandy perguntou como pode ajudar." };
    } else if (soAgradece) {
      d = { acao: "responder", tom: "calmo", nome: "", resposta: "Por nada! Qualquer dúvida, é só chamar por aqui 😊",
        motivo: "[encerramento] Cliente agradeceu ou confirmou; a Sandy encerrou com cordialidade." };
    } else try { d = await perguntarAoModelo(ctx); }
    catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await diag("sandy-atender", `erro no modelo: ${msg}`);
      await registrar(conversaId, "erro", msg, null, simular);
      return { ...saida, decisao: "erro", motivo: msg };
    }
    // Já acolheu e o modelo quis acolher de novo: pergunta mais uma vez, proibindo o acolhimento (responde com a base ou encaminha ao suporte).
    if (jaAcolheu && d.acao === "acolher") {
      try { d = await perguntarAoModelo({ ...ctx, proibirAcolher: true }); } catch (_) { /* cai na regra abaixo */ }
    }
    saida.modelo = d;
    if (simular) saida.ficha = ficha ? JSON.stringify(ficha).slice(0, 700) : null;
    if (d.acao === "escalar") {
      const motivo = d.motivo || "A Sandy não tem certeza da resposta.";
      await escalar(conversaId, motivo, simular); return { ...saida, decisao: "escalou", motivo };
    }
    if (temAnexo && d.acao === "responder") {
      const motivo = "Cliente enviou foto ou arquivo. Encaminhado ao suporte do marketplace.";
      await escalar(conversaId, motivo, simular); return { ...saida, decisao: "escalou", motivo };
    }
    // Palavra de pedido errado/cancelamento/devolução: nunca vai como resposta comum.
    if (gatilhoAcolher && !jaAcolheu && d.acao === "responder" && !d.sem_problema && !d.nao_serviu && !d.duvida_politica) {
      const motivo = `Assunto de pedido errado/cancelamento/devolução (“${gatilhoAcolher}”). Encaminhado ao suporte do marketplace.`;
      await escalar(conversaId, motivo, simular); return { ...saida, decisao: "escalou", motivo };
    }
    if (jaAcolheu && d.acao === "acolher") {
      const motivo = "Cliente voltou a falar do pedido/devolução depois do acolhimento. Encaminhado ao suporte do marketplace.";
      await escalar(conversaId, motivo, simular); return { ...saida, decisao: "escalou", motivo };
    }
    const acolhendo = d.acao === "acolher";
    if (acolhendo) {
      // Segurança extra: palavras de raiva ou texto em caixa alta contam como cliente irritado (não oferece nova compra).
      const letras = textoNovo.replace(/[^A-Za-zÀ-ÿ]/g, "");
      const caixaAlta = letras.length >= 15 && letras.replace(/[^A-ZÀ-Ý]/g, "").length / letras.length > 0.6;
      const raiva = /absurd|pessim|vergonha|ridicul|inadmiss|lixo|palhacada|horrivel|nunca mais|exijo|cansad|ja pedi|toda hora|!{2,}/.test(alvo);
      if (caixaAlta || raiva) d.tom = "irritado";
      d.resposta = montarAcolhimento(d.nome, d.tom, ctx.jaRespondeu, d.varios_produtos === true);
    }
    const problema = textoSeguro(d.resposta);
    if (problema) {
      const motivo = `A resposta da Sandy foi barrada (${problema}). Encaminhado ao suporte do marketplace.`;
      await escalar(conversaId, motivo, simular); return { ...saida, decisao: "escalou", motivo, bloqueada: d.resposta };
    }
    if (simular) return { ...saida, decisao: acolhendo ? "acolheria" : "responderia", resposta: d.resposta, motivo: d.motivo, obs: d.anotar_obs || undefined, despachado: ctx.despachado };

    // 3. Confere de novo antes de enviar: alguém pode ter assumido nesse meio tempo.
    const { data: agora } = await supabase.from("conversas").select("atendente_id, ultima_mensagem_de, ultima_mensagem_em").eq("id", conversaId).maybeSingle();
    if ((agora?.atendente_id && agora.atendente_id !== c.sandy_usuario_id && !assumirHumano) || agora?.ultima_mensagem_de !== "cliente" || agora?.ultima_mensagem_em !== conv.ultima_mensagem_em) {
      return { ...saida, resultado: "a conversa mudou durante a análise; não enviei" };
    }

    // Conversa que uma pessoa já atendeu: a Sandy a assume (as funções de envio recusam conversa com outra pessoa como atendente).
    if (assumirHumano && agora?.atendente_id && agora.atendente_id !== c.sandy_usuario_id) {
      await supabase.from("conversas").update({ atendente_id: null }).eq("id", conversaId);
    }
    // 4. Envio pelo mesmo caminho da equipe
    // As funções de envio recusam conversas marcadas como "atendida pela Sandy"; libera só para este envio (depois volta a marcar).
    await supabase.from("conversas").update({ atendida_por_ia: false }).eq("id", conversaId);
    const jwt = await jwtSandy();
    const r = await fetch(`${URL_BASE}/functions/v1/${RESPONDER[loja.marketplace]}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}`, apikey: CHAVE_SERVICO },
      body: JSON.stringify({ conversa_id: conversaId, texto: d.resposta }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) {
      const motivo = `Não consegui enviar: ${String(j.erro ?? r.status).slice(0, 200)}`;
      await registrar(conversaId, "erro", motivo, d.resposta, false);
      await escalar(conversaId, `Envio recusado pelo marketplace (${String(j.erro ?? r.status).slice(0, 120)})`, false, true);
      return { ...saida, decisao: "erro", motivo };
    }
    // A mensagem aparece como da Sandy e a conversa fica com ela (a equipe pode assumir a qualquer momento).
    if (j.mensagem_id) await supabase.from("mensagens").update({ enviada_por_ia: true, enviada_por: null }).eq("id", j.mensagem_id);
    if (acolhendo) {
      // Acolheu o cliente e continua acompanhando: só encaminha ao suporte se não souber o que responder.
      await supabase.from("conversas").update({ atendente_id: null, atendida_por_ia: true, escalada_motivo: null }).eq("id", conversaId);
      await registrar(conversaId, "respondeu", `[acolhimento] ${d.motivo}`, d.resposta, false);
      return { ...saida, decisao: "acolheu", resposta: d.resposta };
    }
    await supabase.from("conversas").update({ atendente_id: null, atendida_por_ia: true, escalada_motivo: null }).eq("id", conversaId);
    // Observação do pedido (troca de tamanho/cor antes do envio): fica visível para a equipe na conversa.
    if (d.anotar_obs && ctx.despachado !== "sim") {
      await supabase.from("mensagens").insert({ conversa_id: conversaId, id_externo: `obs-${crypto.randomUUID()}`, de: "sistema", texto: `📝 OBS DO PEDIDO (anotada pela Sandy): ${d.anotar_obs}. Anote no pedido antes de separar.`, enviada_em: new Date().toISOString() });
      await registrar(conversaId, "respondeu", `[obs do pedido] ${d.anotar_obs}`, d.resposta, false);
      return { ...saida, decisao: "respondeu", resposta: d.resposta, obs: d.anotar_obs };
    }
    await registrar(conversaId, "respondeu", d.motivo, d.resposta, false);
    return { ...saida, decisao: "respondeu", resposta: d.resposta };
  } finally {
    if (!simular) await supabase.from("conversas").update({ sandy_trava_em: null }).eq("id", conversaId);
  }
}

async function executar(conversaId: string, simular: boolean, esperar: boolean, textoTeste?: string, assumirHumano = false) {
  try {
    if (esperar) await dormir((ESPERA_MIN_SEG + Math.random() * (ESPERA_MAX_SEG - ESPERA_MIN_SEG)) * 1000);
    const r = await atender(conversaId, simular, textoTeste, assumirHumano);
    if (textoTeste) r.pergunta = textoTeste;
    if (!simular && r.resultado) await diag("sandy-pulou", `${conversaId}: ${r.resultado}`);
    if (simular || r.decisao === "erro") await diag(simular ? "sandy-simulacao" : "sandy-atender", JSON.stringify(r));
    return r;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await diag("sandy-atender", `erro inesperado: ${msg}`);
    return { erro: msg };
  }
}

Deno.serve(async (req) => {
  const enviado = req.headers.get("x-lucro-token") ?? "";
  const { data: seg } = await supabase.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || enviado !== seg.valor) return new Response("não autorizado", { status: 401 });
  const corpo: any = await req.json().catch(() => ({}));

  if (corpo.ping) {
    try {
      if (!OPENAI) throw new Error("OPENAI_API_KEY não cadastrada");
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${OPENAI}` },
        body: JSON.stringify({ model: MODELO, ...limites(MODELO, 5), messages: [{ role: "user", content: "Responda apenas: ok" }] }),
      });
      const j: any = await r.json().catch(() => ({}));
      await diag("sandy-ping", r.ok ? `ok (${MODELO}): ${j?.choices?.[0]?.message?.content}` : `falhou ${r.status}: ${String(j?.error?.message ?? "").slice(0, 200)}`);
    } catch (e) { await diag("sandy-ping", `falhou: ${e instanceof Error ? e.message : e}`); }
    return new Response(JSON.stringify({ ok: true }), { status: 202, headers: { "Content-Type": "application/json" } });
  }

  const conversaId = String(corpo.conversa_id ?? "");
  if (!conversaId) return new Response(JSON.stringify({ ok: false, erro: "conversa_id obrigatório" }), { status: 400 });
  // @ts-ignore EdgeRuntime existe no Supabase
  EdgeRuntime.waitUntil(executar(conversaId, !!corpo.simular, !corpo.simular && !corpo.sem_espera, corpo.simular && corpo.texto_teste ? String(corpo.texto_teste).slice(0, 800) : undefined, !!corpo.assumir_humano));
  return new Response(JSON.stringify({ ok: true }), { status: 202, headers: { "Content-Type": "application/json" } });
});
