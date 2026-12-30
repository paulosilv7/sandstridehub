// Sandy das devoluções: lê os lotes de fotos recebidos, confere os arquivos, identifica o caso (número exato, depois rastreio, depois nome do comprador),
// compara o que foi COMPRADO com o que VOLTOU (itens do pedido + fotos + conferência da equipe + o que o cliente disse), analisa o estado
// e decide com liberdade: contestar ou aceitar a devolução (não contestar). Nunca pede mais informação: sempre uma das duas.
// Grava duas coisas separadas: a indicação para a equipe (interna) e o texto que iria ao marketplace.
// NUNCA envia nada a marketplace: o envio só acontece quando uma pessoa aprova na tela.
// ECONOMIA DE TOKENS: se o número informado já acha o caso, não lê a etiqueta nas fotos; em nova análise do mesmo lote, reaproveita a etiqueta e a leitura do estado das fotos já feitas.
// v10: o nome lido na etiqueta é o do REMETENTE (o cliente que devolve); nomes da equipe/loja (destinatário) são descartados.
// v11: a leitura das fotos (estado) também recebe as regras 'Detalhe do modelo' (detalhes de outra cor que são de fábrica), para não tomar o desenho do modelo por erro de cor.
// v12: sem 'pedir informação' (só contestar ou aceitar); ao contestar contra a recomendação, a instrução escrita pelo dono (instrucao_equipe) vira a base do relato.
// v13: a leitura da etiqueta captura a linha 'Ref. ID' como tipo ref_id (envio da venda); a rotina devol-ml-achar usa esse número para achar o pedido e ligar o lote.
// v14: a etiqueta é lida em alta resolução (3 primeiras fotos) e o Ref ID (11 dígitos) é conferido por uma segunda leitura dígito a dígito; se divergir, os dois ficam com confiança média.
// v15: o rastreio reverso ganha uma segunda leitura especializada, caractere por caractere; o resultado especializado substitui a leitura genérica para a busca do caso.
// v26: a etiqueta passa a ler a linha do ITEM (tipo sku: modelo | cor | tamanho) e deixa de ler CEP (é o da loja); usada para confirmar pedido sugerido por Ref ID aproximado.
// v25: a etiqueta também lê o CEP do remetente (tipo cep) e, se nada mais achar o caso, liga por CEP (+ nome) marcando 'confirmar'.
// v22: a Sandy recebe as FOTOS DE REFERÊNCIA do catálogo (est_produtos) do modelo e da cor de cada item do pedido e compara o que voltou com elas, em vez de depender só da descrição em texto.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";

import { limites, modeloFoto } from "../_shared/ia.ts";
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const ORIGEM = "devol-sandy-analisar";
const BUCKET = "devol-provas";
const OPENAI = Deno.env.get("OPENAI_API_KEY") ?? "";
const MODELO = modeloFoto(Deno.env.get("DEVOL_SANDY_MODELO"));
const MAX_FOTOS = 6;
const ETIQUETA_V = 9;
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });

// Nomes da equipe/loja: aparecem na etiqueta como destinatário e nunca podem identificar o cliente.
const NOMES_DA_LOJA = ["paulo silva", "lucas felix", "lucima felix"];
function semAcento(s: string): string { return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim(); }
function nomeDaLoja(v: string): boolean {
  const n = semAcento(v);
  return n.includes("sandstride") || NOMES_DA_LOJA.some((x) => n.includes(x));
}

async function diag(mensagem: string) {
  console.error(ORIGEM, mensagem);
  try { await supabase.from("diagnosticos").insert({ origem: ORIGEM, mensagem: mensagem.slice(0, 1500) }); } catch (_) { /* ignora */ }
}
async function cfg(chave: string): Promise<string | null> {
  const { data } = await supabase.from("devol_config").select("valor").eq("chave", chave).maybeSingle();
  return data?.valor ?? null;
}
async function sha256(buf: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function perguntar(origemUso: string, esquema: any, mensagens: any[], maxTokens = 700): Promise<any> {
  if (!OPENAI) throw new Error("OPENAI_API_KEY não cadastrada nos Segredos do Supabase");
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${OPENAI}` },
    signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({ model: MODELO, temperature: 0.2, ...limites(MODELO, maxTokens), response_format: { type: "json_schema", json_schema: esquema }, messages: mensagens }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${String(j?.error?.message ?? "").slice(0, 200)}`);
  if (j?.usage) {
    try {
      await supabase.rpc("sandy_registrar_uso", { p_origem: origemUso, p_conversa: null, p_modelo: MODELO, p_entrada: j.usage.prompt_tokens ?? 0, p_cache: j.usage.prompt_tokens_details?.cached_tokens ?? 0, p_saida: j.usage.completion_tokens ?? 0 });
    } catch (_) { /* não atrapalha */ }
  }
  return JSON.parse(j?.choices?.[0]?.message?.content ?? "{}");
}

const S_ETIQUETA = {
  name: "leitura_etiqueta", strict: true,
  schema: {
    type: "object", additionalProperties: false, required: ["identificadores", "legivel"],
    properties: {
      legivel: { type: "boolean", description: "true se há etiqueta ou documento com texto legível nas fotos" },
      identificadores: { type: "array", items: { type: "object", additionalProperties: false, required: ["tipo", "valor", "confianca"],
        properties: {
          tipo: { type: "string", enum: ["ref_id", "pedido", "rastreio", "solicitacao", "nome", "sku", "outro"] },
          valor: { type: "string", description: "Exatamente como está impresso, sem inventar dígitos. Para tipo sku: a linha do ITEM impressa na parte de baixo da etiqueta (ex.: '2PR RMAX90_PCL | VERDE + PRETO/BRANCO | 43' ou 'WMAX_WBX | Caramelo | 40'), exatamente como impressa. Para tipo nome: SOMENTE o nome completo da pessoa no campo REMETENTE (quem envia o pacote de volta, o cliente). Nunca o destinatário." },
          confianca: { type: "string", enum: ["alta", "media", "baixa"] },
        } } },
    },
  },
};

const S_REFID = {
  name: "leitura_ref_id", strict: true,
  schema: { type: "object", additionalProperties: false, required: ["digitos"], properties: { digitos: { type: "array", items: { type: "string" }, description: "Cada dígito do Ref. ID como um item separado, da esquerda para a direita. Lista vazia se não houver Ref. ID legível." } } },
};

const S_RASTREIO = {
  name: "leitura_rastreio_reverso", strict: true,
  schema: { type: "object", additionalProperties: false, required: ["codigos"], properties: {
    codigos: { type: "array", items: { type: "object", additionalProperties: false, required: ["caracteres"], properties: {
      caracteres: { type: "array", items: { type: "string" }, description: "Cada letra ou dígito do mesmo código de rastreio como um item, na ordem em que aparece." },
    } } },
  } },
};

function codigoEtiqueta(v: unknown): string {
  return String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function esquemaEstado(ids: string[]) {
  return {
    name: "estado_do_retorno", strict: true,
    schema: {
      type: "object", additionalProperties: false,
      required: ["categoria_id", "itens_visiveis", "visivel_nas_fotos", "nao_comprovado_pelas_fotos", "confianca"],
      properties: {
        categoria_id: { type: "string", enum: ids },
        itens_visiveis: { type: "string", description: "Quantos pares/unidades aparecem nas fotos, com cor e modelo de cada um (ex.: '2 pares: 1 caramelo, 1 preto e branco'). Se não der para contar, diga." },
        visivel_nas_fotos: { type: "string", description: "Só o que aparece de fato nas fotos, em frases curtas" },
        nao_comprovado_pelas_fotos: { type: "string", description: "O que a equipe relatou mas as fotos não provam" },
        confianca: { type: "string", enum: ["alta", "media", "baixa"] },
      },
    },
  };
}

const S_RELATO = {
  name: "decisao_da_sandy", strict: true,
  schema: {
    type: "object", additionalProperties: false,
    required: ["recomendacao", "loja_enviou_errado", "ha_evidencia_forte", "risco_de_contestar", "comparacao_itens", "confere_com_pedido", "indicacao_equipe", "relato", "pedido_financeiro", "provas_sugeridas", "alertas"],
    properties: {
      recomendacao: { type: "string", enum: ["contestar", "nao_contestar"], description: "nao_contestar = aceitar a devolução para o cliente" },
      loja_enviou_errado: { type: "boolean", description: "true se o comprador reclamou de item/cor/modelo/tamanho errado E as fotos ou a equipe mostram que o que voltou (ou o que ele descreve ter recebido) difere do que foi comprado, mesmo que em uma só cor ou detalhe. Ou seja: o erro foi da loja." },
      ha_evidencia_forte: { type: "boolean", description: "true SOMENTE se há evidência concreta de que o comprador causou o problema: dano ou uso causado depois da entrega, par faltando, peça trocada por outra. false se o produto voltou íntegro, se só a caixa foi afetada, se o defeito alegado não aparece, ou se o erro foi da loja." },
      risco_de_contestar: { type: "string", enum: ["baixo", "medio", "alto"], description: "Risco de a contestação ser negada e gerar penalização para a loja. Alto se a base for fraca ou se o comprador provavelmente tem razão." },
      confere_com_pedido: { type: "string", enum: ["confere", "nao_confere", "nao_da_para_confirmar"], description: "SUA conferência própria, independente da equipe: o que aparece nas fotos bate com o que foi comprado? confere = as fotos mostram TODOS os itens do pedido (quantidade certa de pares/unidades) e a cor e o modelo de cada um coincidem com a variação comprada. nao_confere = falta item, sobra item, ou cor/modelo/tamanho visível diferente do pedido. nao_da_para_confirmar = os itens do pedido não foram lidos, as fotos não mostram todos os itens ou não dão para ver a cor/modelo de algum par." },
      comparacao_itens: { type: "string", description: "Uma frase comparando o que foi comprado, o que o comprador pediu para devolver e o que chegou (ex.: 'Comprado: kit 2 pares preto/branco e caramelo. Voltou: os 2 pares do kit, conforme a venda.')" },
      indicacao_equipe: { type: "string", description: "Para a EQUIPE (nunca vai ao marketplace): 2 a 4 frases dizendo o que você concluiu, por que, e o risco de contestar (penalidade, advertência) ou de aceitar." },
      relato: { type: "string", description: "Texto PRONTO PARA ENVIAR ao MARKETPLACE se a equipe aprovar a contestação: completo, sem colchetes nem campos a preencher. Vazio se não for contestar." },
      pedido_financeiro: { type: "string", description: "Pedido proporcional ao prejuízo demonstrado. Sem custo documentado, pedir avaliação sem inventar valor. Vazio se não for contestar." },
      provas_sugeridas: { type: "array", items: { type: "string" } },
      alertas: { type: "array", items: { type: "string" }, description: "Riscos ou dúvidas para a equipe conferir antes de aprovar" },
    },
  },
};

const REGRAS_FIXAS = [
  "FOTOS DE REFERÊNCIA: quando vierem fotos do catálogo da loja (cada uma com modelo, cor e código), elas mostram como a cor pedida é DE FÁBRICA, inclusive detalhes de outra cor que fazem parte do desenho (ex.: o RMAX branco tem detalhes pretos de fábrica; o preto/branco tem partes das duas cores). Compare a foto do que voltou com a referência da cor pedida e só considere diferente se o MODELO, a cor predominante ou o desenho forem diferentes da referência. Nunca diga que a cor veio errada por um detalhe que também aparece na referência. Nunca trate 'branco com detalhes pretos' como cor diferente de 'branco' quando a referência do branco já tem esses detalhes. O nome da cor no anúncio (ex.: 'Preto/Branco') pode ser só o nome comercial do kit: vale a COMPOSIÇÃO REAL do pedido (código interno) e, num kit, cada cor listada é um par diferente. Um kit traz um par de cada cor listada, então confira se cada par parece com a referência da sua cor. Se não houver referência para um item (o aviso vem escrito), confira só pelo que está visível e, se a cor for decisiva e não der para ter certeza, use nao_da_para_confirmar.",
  "A equipe NÃO tem acesso ao pedido: ao marcar 'Completo', ela só diz que o pacote parece ter tudo, não que bate com o que foi vendido. Você é quem confere o que voltou contra o pedido, par a par, e preenche confere_com_pedido por conta própria. Só use 'confere' se as fotos mostram todos os itens com cor e modelo certos; se os itens do pedido não foram lidos ou algo não pôde ser visto, use 'nao_da_para_confirmar'. O tamanho só entra se estiver visível nas fotos (palmilha, etiqueta ou caixa): não visível não impede 'confere', mas diga na comparacao_itens que o tamanho não foi visto. Nunca herde o 'Completo' da equipe como prova.",
  "Você tem liberdade total para decidir. Contestar só vale a pena quando há evidência forte de que o retorno NÃO corresponde ao que foi vendido por culpa do comprador (faltando item ou par, peça trocada pelo cliente, dano causado depois da entrega, sinais claros de uso). Se o produto voltou conforme a venda, ou a evidência é fraca, ou o comprador provavelmente tem razão, recomende nao_contestar (aceitar a devolução): contestar sem base gera advertências e penalidades da conta no marketplace, que custam mais que o produto.",
  "Compare SEMPRE: (1) itens comprados no pedido, (2) itens que o comprador pediu para devolver, (3) o que aparece nas fotos, (4) a conferência da equipe e (5) o que o comprador disse ao abrir a solicitação. Kit de 2 pares que voltou com 1 par = retorno incompleto. Cor ou modelo diferente do vendido = produto diferente. Quantidade e variação batendo com o pedido e produto em bom estado = retorno conforme.",
  "Use somente fatos verdadeiros: o que está nas fotos, o que a equipe descreveu e os dados do pedido. Nunca invente dano, defeito, fraude, falta de produto ou acessório.",
  "A descrição da equipe é a fonte do que as fotos não mostram (por exemplo, itens que faltam). Escreva esse ponto como conferência da equipe, nunca como algo visível na foto.",
  "Peça solução proporcional ao prejuízo demonstrado. Preço da venda não é custo do dano. Valor integral só com produto ausente ou diferente confirmado, ou perda total documentada. Sem custo conhecido, peça avaliação, sem inventar valor.",
  "Não acuse o comprador nem afirme uso, fraude ou impossibilidade de revenda por mera aparência.",
  "Nunca ponha telefone, e-mail, link ou contato fora da plataforma no texto.",
  "Produto íntegro com apenas a caixa/embalagem danificada não justifica contestação: recomende nao_contestar.",
  "Se o problema que a equipe encontrou é o mesmo que o comprador já informou na reclamação original (ex.: comprador disse que veio cor errada e voltou a cor errada que a loja enviou), o erro foi da loja: recomende nao_contestar.",
  "ERRO DE ENVIO DA LOJA (decida por isso antes de tudo): se o comprador reclama de item/cor/modelo/tamanho errado e as fotos ou a equipe mostram cores, modelo ou tamanho DIFERENTES do que foi comprado (variação do pedido) em QUALQUER par, mesmo que só em uma cor ou detalhe, ou o que o comprador descreve que recebeu coincide com o que voltou, o erro foi da loja. Nesse caso marque loja_enviou_errado=true, risco_de_contestar=alto, recomende nao_contestar (aceitar a devolução) e diga na indicacao_equipe, em linguagem simples, qual foi o erro (ex.: 'pedido era preto/branco e caramelo, mas voltou um par verde-água e um caramelo'). A loja sabe o que enviou; o cliente só devolve o que recebeu. Só contestar produto diferente se houver evidência de que a loja enviou o correto e o cliente devolveu outra coisa. ATENÇÃO: detalhes de outra cor que fazem parte do desenho do modelo (veja 'Detalhe do modelo' nas regras) NÃO são diferença de cor.",
  "Confira cor por cor: para cada par, compare as cores vistas nas fotos com a variação comprada (ex.: 'Preto/Branco e Caramelo'). Nunca escreva que o retorno está 'conforme o pedido' sem ter conferido cada par. Se alguma cor das fotos não bate com a variação do pedido, diga isso na comparacao_itens. Se as fotos não permitem conferir as cores, decida com o que há: sem base clara para contestar, recomende nao_contestar e registre a dúvida em alertas.",
  "Dê peso à alegação do comprador (campo 'Texto do comprador'): se o que ele descreve bate com as fotos, ele provavelmente tem razão.",
  "Só marque ha_evidencia_forte=true quando houver prova concreta de que o comprador causou o problema. Se o defeito alegado não aparece nas fotos, ou o produto voltou íntegro, marque false e recomende nao_contestar. Sua recomendação deve ser coerente com o risco: se o risco_de_contestar for alto, recomende nao_contestar.",
  "Se a equipe disse que o retorno está completo mas as fotos mostram menos itens, as fotos podem estar incompletas: não conclua falta de item só por isso; sem prova clara, recomende nao_contestar e registre em alertas que as fotos podem estar incompletas.",
  "Você só pode recomendar contestar ou nao_contestar (aceitar a devolução); não existe a opção de pedir mais informação ou fotos. Mesmo com informação incompleta, decida: sem base clara para contestar, recomende nao_contestar e liste em alertas o que faltou.",
  "A indicacao_equipe é conversa interna com a equipe; o relato é o texto formal para o marketplace. Nunca misture: o relato não fala de risco, penalidade nem da equipe interna.",
  "O relato deve estar PRONTO PARA ENVIAR como está: sem colchetes, sem campos a preencher, sem pedir para a equipe completar nada. A equipe só aprova e envia.",
  "Escreva em português do Brasil, texto objetivo e profissional, relato com até 8 frases.",
].join("\n");

const FORCADO = "\n\nATENÇÃO: o dono já viu sua recomendação de NÃO contestar e decidiu contestar. Use recomendacao=contestar e escreva o melhor relato possível. Se houver 'Instrução da equipe', ela é a versão dos fatos informada pelo dono da loja: use-a como base dos argumentos e do pedido, sem contradizê-la e sem acrescentar fatos que não estejam nela, nas fotos, na descrição da equipe ou nos dados do pedido. Não acuse o comprador. Peça que a solicitação seja resolvida sem penalização nem cobrança para a loja. Liste em alertas os riscos reais de contestar este caso.";

const PROIBIDO = /https?:\/\/|www\.|\.com\b|@\w|whats|\b\d{10,}\b/i;

function textoItens(it: any): string {
  if (!it || !Array.isArray(it.comprados) || !it.comprados.length) return "Itens do pedido: não disponíveis.";
  const f = (l: any[]) => l.map((x: any) => `${x.qtd}x ${x.nome}${x.variacao ? ` (${x.variacao})` : ""}`).join("; ");
  let t = `Itens comprados no pedido: ${f(it.comprados)}.`;
  if (Array.isArray(it.devolvidos) && it.devolvidos.length) t += ` Itens que o comprador pediu para devolver: ${f(it.devolvidos)}.`;
  if (it.motivo_comprador) t += ` Texto do comprador ao abrir a devolução: "${String(it.motivo_comprador).slice(0, 400)}".`;
  return t;
}

const BUCKET_REF = "fotos-estoque";
function normRef(s: unknown): string { return semAcento(String(s ?? "")).replace(/[^a-z0-9/+|]+/g, " ").trim(); }
const SINONIMO_COR: Record<string, string> = { pto: "preto", bco: "branco", pret: "preto", bran: "branco" };
function palavrasCor(s: string): string[] { return normRef(s).replace(/[/+|]/g, " ").split(" ").filter(Boolean).map((p) => SINONIMO_COR[p] ?? p); }
// nomes antigos de SKU que são o mesmo modelo do catálogo (AIRMAX e MAX = WMAX da W-box; CAMPUS = CAMPIOM)
const APELIDOS_MODELO: Record<string, RegExp> = {
  "WMAX": /(^|[^a-z0-9])(air[^a-z0-9]*max|w[^a-z0-9]*max|max)([^a-z0-9]|$)/,
  "CAMPIOM": /(^|[^a-z0-9])(campus|campiom)([^a-z0-9]|$)/,
};
// acha, para cada item do pedido, o modelo e a(s) cor(es) no catálogo de produtos e devolve a foto de referência de cada cor
async function referenciasDoPedido(it: any): Promise<{ refs: { codigo: string; rotulo: string; url: string }[]; semRef: string[]; comp: string[] }> {
  const vazio = { refs: [] as any[], semRef: [] as string[], comp: [] as string[] };
  if (!it || !Array.isArray(it.comprados) || !it.comprados.length) return vazio;
  const { data: prods } = await supabase.from("est_produtos").select("codigo, produto, cor, foto").not("foto", "is", null);
  const lista = (prods ?? []) as any[];
  const modelos = [...new Set(lista.map((p) => String(p.produto)))];
  const reModelo = (m: string) => APELIDOS_MODELO[m] ?? new RegExp("(^|[^a-z0-9])" + normRef(m).split(" ").filter(Boolean).join("[^a-z0-9]*") + "([^a-z0-9]|$)");
  const achados = new Map<string, any>();
  const semRef: string[] = [];
  const comp: string[] = [];
  for (const x of it.comprados) {
    const sku = String(x.sku ?? ""), nome = String(x.nome ?? ""), vari = String(x.variacao ?? "");
    let mods = modelos.filter((m) => reModelo(m).test(" " + normRef(sku) + " "));
    if (!mods.length) mods = modelos.filter((m) => reModelo(m).test(" " + normRef(nome) + " "));
    if (!mods.length) { semRef.push(nome || sku || "item sem nome"); continue; }
    const segs = [sku.includes("|") ? sku.split("|")[1] : "", vari.replace(/^\s*cor:\s*/i, "").split(",")[0], sku];
    let achouCor = false;
    const ehKit = /(^|[^a-z0-9])([23] ?pr|kit)/.test(normRef(sku + " " + nome));
    for (const m of mods) {
      const cores = lista.filter((p) => String(p.produto) === m);
      for (const seg of segs) {
        if (!seg.trim()) continue;
        const marc: any[] = []; let ambiguo = false;
        for (const parte of normRef(seg).split("+")) {
          let resto = palavrasCor(parte);
          const semBarra = !parte.includes("/");
          for (let k = 0; k < 4 && resto.length; k++) {
            let melhor: any = null, mw = 0;
            for (const c of cores) {
              const w = palavrasCor(c.cor);
              if (w.length && w.length >= mw && w.every((p) => resto.includes(p)) && (w.length > mw || !melhor)) { melhor = c; mw = w.length; }
            }
            if (!melhor) break;
            marc.push(melhor);
            if (ehKit && semBarra && mw > 1) for (const w of palavrasCor(melhor.cor)) { const u = cores.find((c: any) => palavrasCor(c.cor).length === 1 && palavrasCor(c.cor)[0] === w); if (u) { marc.push(u); ambiguo = true; } }
            resto = resto.filter((p) => !palavrasCor(melhor.cor).includes(p));
          }
        }
        if (marc.length) { for (const c of marc) achados.set(c.codigo, c); comp.push(`${nome || sku}: ${marc.map((c: any) => `${c.produto} ${c.cor}`).join(" + ")}${ambiguo ? " (o nome da cor é ambíguo: aceite como conforme qualquer leitura que as fotos mostrem, por exemplo um par de cada cor simples OU pares da cor combinada)" : ""}`); achouCor = true; break; }
      }
    }
    if (!achouCor) semRef.push(`${nome || sku} (modelo no catálogo, mas a cor não foi encontrada)`);
  }
  const refs = [...achados.values()].slice(0, 4).map((c: any) => {
    const caminho = String(c.foto).replace(/^sb:/, "");
    return { codigo: c.codigo, rotulo: `${c.produto} ${c.cor} (código ${c.codigo})`, url: `${Deno.env.get("SUPABASE_URL")}/storage/v1/object/public/${BUCKET_REF}/${caminho}` };
  });
  return { refs, semRef, comp };
}

async function processar(rec: any) {
  const resumo: any = { passos: [] };
  const prev: any = rec.analise_resumo ?? {};
  const { data: anexos } = await supabase.from("devol_anexos").select("id, caminho, tipo, sha256, estado, bytes").eq("recebimento_id", rec.id).in("estado", ["pendente", "arquivado"]);
  const lista = anexos ?? [];
  if (!lista.length) { resumo.passos.push("sem arquivos"); return resumo; }

  const urls: string[] = [];
  const problemas: string[] = [];
  for (const a of lista) {
    const { data: blob, error } = await supabase.storage.from(BUCKET).download(a.caminho);
    if (error || !blob) { problemas.push(`arquivo não encontrado: ${a.caminho}`); continue; }
    const hash = await sha256(await blob.arrayBuffer());
    if (a.sha256 && hash !== a.sha256) { problemas.push(`hash divergente: ${a.caminho}`); continue; }
    await supabase.from("devol_anexos").update({ estado: "arquivado", sha256: hash, bytes: blob.size }).eq("id", a.id);
    if (a.tipo !== "video" && urls.length < MAX_FOTOS) {
      const { data: s } = await supabase.storage.from(BUCKET).createSignedUrl(a.caminho, 900);
      if (s?.signedUrl) urls.push(s.signedUrl);
    }
  }
  resumo.arquivados = lista.length - problemas.length;
  if (problemas.length) resumo.problemas = problemas.slice(0, 5);
  if (lista.some((a: any) => a.tipo === "video")) resumo.passos.push("vídeo guardado, mas não analisado");

  const imagens = urls.map((u) => ({ type: "image_url", image_url: { url: u, detail: "auto" } }));
  // a etiqueta é lida em alta resolução (as 3 primeiras fotos; a regra da equipe é que a 1ª seja a etiqueta)
  const imagensEtq = urls.slice(0, 3).map((u) => ({ type: "image_url", image_url: { url: u, detail: "high" } }));

  let caso: any = null;
  const colunas = "id, loja_id, solicitacao_id, pedido, status, categoria, motivo_original, tipo_origem, itens_pedido";
  if (rec.caso_id) {
    const { data } = await supabase.from("devol_casos").select(colunas).eq("id", rec.caso_id).maybeSingle();
    caso = data;
  }
  let origemId = rec.fonte_identificacao ?? "";
  if (!caso) {
    // Procura o caso: número (pedido/solicitação/envio da devolução) -> rastreio -> nome do comprador. Só liga se achar UM caso.
    const achar = async (nums: string[], nomes: string[]): Promise<{ n: number; caso?: any; por?: string }> => {
      const { data } = await supabase.rpc("devol_achar_caso", { p_numeros: nums, p_nomes: nomes });
      const r: any = Array.isArray(data) ? data[0] : data;
      if (!r || !r.n) return { n: 0 };
      if (r.n > 1) return { n: r.n };
      const { data: c } = await supabase.from("devol_casos").select(colunas).eq("id", r.caso_id).maybeSingle();
      return { n: c ? 1 : 0, caso: c, por: r.por };
    };
    const informado = String(rec.pedido_lido ?? "").trim();
    const nums: string[] = []; const nomes: string[] = [];
    if (informado) { nums.push(informado, informado.replace(/^#/, "")); }
    // 1) o número já informado acha um caso só? Então não gasta a leitura da etiqueta.
    let res = informado ? await achar(nums, []) : { n: 0 } as any;
    if (res.n === 1) origemId = "número informado por você no lote";
    else {
      // 2) lê a etiqueta nas fotos (ou reaproveita a leitura já feita deste lote, se ela já era da versão atual)
      let ident: any[] = prev.etiqueta_v === ETIQUETA_V && Array.isArray(prev.etiqueta) ? prev.etiqueta : [];
      if (ident.length) resumo.etiqueta_reaproveitada = true;
      else if (imagens.length) {
        const et = await perguntar("devolucao_etiqueta", S_ETIQUETA, [
          { role: "system", content: "Você lê etiquetas de devolução de marketplaces. Transcreva SOMENTE o que está impresso e legível nas fotos: números (ref_id, pedido, rastreio, solicitação). REGRA PRINCIPAL: nas etiquetas do Mercado Livre há uma linha escrita Ref. ID: seguida de um número de 11 dígitos (perto do topo, abaixo do endereço do remetente). Transcreva esse número SEMPRE, com tipo ref_id, dígito por dígito. O número impresso logo abaixo do código de barras é o rastreio. Nas etiquetas da SHOPEE (logo Shopee, escrito SPX Devolução), no bloco do DESTINATÁRIO, no topo, há duas linhas: 'Solicitação de Retorno:' (15 letras e números, ex.: 2612120N66V7G8S) e 'Pedido:' (14 letras e números, ex.: 2612065YFD6FDG). Transcreva SEMPRE as duas, com tipo solicitacao e tipo pedido, caractere por caractere em maiúsculas (cuidado com 0/O, 5/S, 8/B, 1/I), mesmo com a etiqueta inclinada ou com adesivo por cima. IP, códigos de rota (SJP1, XPE1, SMG10) e datas NÃO são pedido: não transcreva. O CEP da etiqueta é o da loja (destinatário): não transcreva. Transcreva a linha do item impressa embaixo (SKU | cor | tamanho) com tipo sku, mesmo se estiver parcialmente coberta, sem inventar o que não se lê. Transcreva também o NOME do CLIENTE (tipo nome). Atenção: numa etiqueta de devolução, o CLIENTE é quem aparece no campo REMETENTE (quem está enviando o pacote de volta). O campo DESTINATÁRIO é a loja que recebe: NUNCA transcreva o destinatário como nome. Os nomes Paulo Silva, Lucas Felix (Félix), Lucima Felix (Félix) e Sandstride são da loja e jamais devem ser transcritos como nome. Se não houver remetente legível, não inclua nenhum nome. Se não estiver legível, não inclua. Nunca complete nem invente dígitos ou letras." },
          { role: "user", content: [{ type: "text", text: "Leia os identificadores e o nome do REMETENTE (cliente) das etiquetas e documentos nestas fotos." }, ...imagensEtq] },
        ], 450);
        ident = (et.identificadores ?? []).map((i: any) => ({ tipo: i.tipo, valor: i.valor, confianca: i.confianca }));
        // Ref ID: tem sempre 11 dígitos; confere com uma segunda leitura, dígito por dígito. Se divergir ou o tamanho for outro, fica com confiança média
        // (a rotina devol-ml-achar ainda tenta os dois números no Mercado Livre, que confirma qual existe).
        const refs = ident.filter((i: any) => i.tipo === "ref_id");
        if (refs.length) {
          let lido2 = "";
          try {
            const r2 = await perguntar("devolucao_refid", S_REFID, [
              { role: "system", content: "Na etiqueta de envio do Mercado Livre, ache a linha escrita Ref. ID: e leia o número que vem depois dela, dígito por dígito, da esquerda para a direita, devolvendo cada dígito como um item separado da lista. O Ref ID tem exatamente 11 dígitos. Se não achar a linha ou algum dígito não estiver legível, devolva a lista vazia. Nunca invente nem complete dígitos." },
              { role: "user", content: [{ type: "text", text: "Qual é o Ref. ID desta etiqueta? Um dígito por item." }, ...imagensEtq] },
            ], 120);
            lido2 = (r2.digitos ?? []).join("").replace(/\D/g, "");
          } catch (_) { /* segue só com a primeira leitura */ }
          for (const i of refs) {
            i.valor = String(i.valor ?? "").replace(/\D/g, "");
            if (i.valor.length !== 11 || (lido2 && lido2 !== i.valor)) i.confianca = "media";
          }
          if (lido2.length === 11 && !refs.some((i: any) => i.valor === lido2)) ident.push({ tipo: "ref_id", valor: lido2, confianca: "media" });
          if (refs.some((i: any) => i.confianca === "media")) resumo.passos.push("Ref ID lido com dúvida (duas leituras diferentes ou tamanho errado)");
        }
        // O rastreio é o elo mais confiável com a venda, mas OCR genérico costuma trocar 0/O,
        // 1/I ou inserir um dígito. Uma leitura dedicada devolve cada caractere separadamente.
        try {
          const rt = await perguntar("devolucao_rastreio", S_RASTREIO, [
            { role: "system", content: "Leia SOMENTE códigos de rastreio reverso impressos nas etiquetas. Eles costumam ficar abaixo ou ao lado do código de barras e podem ser numéricos (ex.: 48593450561), dos Correios (ex.: AP717590328BR) ou alfanuméricos (ex.: BR2697739627176). Para cada código, devolva uma lista com uma letra ou dígito por item, da esquerda para a direita. Não leia Ref. ID, número do pedido, CEP, data, QR code, códigos de rota ou nomes. Se algum caractere não estiver legível, não invente o código." },
            { role: "user", content: [{ type: "text", text: "Leia caractere por caractere todos os códigos de rastreio reverso visíveis nestas etiquetas." }, ...imagensEtq] },
          ], 220);
          const especializados = [...new Set((rt.codigos ?? []).map((x: any) => codigoEtiqueta((x.caracteres ?? []).join(""))).filter((x: string) => x.length >= 8 && x.length <= 32))];
          if (especializados.length) {
            ident.filter((i: any) => i.tipo === "rastreio").forEach((i: any) => { i.confianca = "media"; });
            for (const codigo of especializados) {
              const ja = ident.find((i: any) => i.tipo === "rastreio" && codigoEtiqueta(i.valor) === codigo);
              if (ja) { ja.valor = codigo; ja.confianca = "alta"; }
              else ident.push({ tipo: "rastreio", valor: codigo, confianca: "alta" });
            }
            resumo.passos.push("rastreio conferido caractere por caractere");
          }
        } catch (_) { /* segue com a leitura genérica */ }
        resumo.etiqueta_v = ETIQUETA_V;
      } else if (Array.isArray(prev.etiqueta)) ident = prev.etiqueta;
      // descarta nomes da loja/equipe, mesmo que a leitura os traga
      ident = ident.filter((i: any) => !(i.tipo === "nome" && nomeDaLoja(String(i.valor ?? ""))));
      if (ident.length) { resumo.etiqueta = ident; if (!resumo.etiqueta_v) resumo.etiqueta_v = prev.etiqueta_v ?? 1; }
      for (const i of ident) {
        if (i.confianca !== "alta") continue;
        const v = String(i.valor ?? "").trim();
        if (i.tipo === "nome") { if (v.length >= 8) nomes.push(v); continue; }
        if (i.tipo === "sku" || i.tipo === "cep") continue;
        if (v.length >= 5) { nums.push(v, v.replace(/^#/, ""), v.replace(/\D/g, "")); }
      }
      res = await achar(nums, nomes);
      if (res.n === 1) origemId = `etiqueta lida pela Sandy (${res.por})`;
      if (!res.n) {
        // último recurso: CEP do remetente impresso na etiqueta (com o nome, quando houver)
        const ceps = ident.filter((i: any) => i.tipo === "cep" && i.confianca !== "baixa").map((i: any) => String(i.valor ?? "").replace(/\D/g, "")).filter((v: string) => v.length === 8);
        if (ceps.length) {
          const { data: dc } = await supabase.rpc("devol_achar_caso_cep", { p_ceps: ceps, p_nomes: nomes });
          const rc: any = Array.isArray(dc) ? dc[0] : dc;
          if (rc?.n === 1) {
            const { data: c2 } = await supabase.from("devol_casos").select(colunas).eq("id", rc.caso_id).maybeSingle();
            if (c2) { res = { n: 1, caso: c2, por: rc.por }; origemId = `etiqueta lida pela Sandy (${rc.por}; confirmar)`; resumo.passos.push("ligado pelo CEP do remetente: confirmar"); resumo.ligacao_por_cep = true; }
          } else if (rc?.n > 1) res = { n: rc.n };
        }
      }
    }
    if (res.n === 1) caso = res.caso;
    else resumo.passos.push(res.n > 1 ? `${res.n} casos com esses dados: identificação manual` : (nums.length || nomes.length ? "nenhum caso com esses dados" : "sem número legível ou informado"));
    if (!caso) return resumo;
    await supabase.from("devol_recebimentos").update({ caso_id: caso.id, identificacao: "identificado", fonte_identificacao: origemId || "número exato", loja_id: caso.loja_id, ...(resumo.ligacao_por_cep ? { ligacao_aproximada: true, ligacao_detalhe: "Ligado pelo CEP do remetente da etiqueta; confirmar" } : {}) }).eq("id", rec.id);
    await supabase.from("devol_anexos").update({ caso_id: caso.id }).eq("recebimento_id", rec.id);
  }
  resumo.identificado = { caso: caso.id, fonte: origemId };
  if (Array.isArray(prev.etiqueta) && prev.etiqueta.length && !resumo.etiqueta) { resumo.etiqueta = prev.etiqueta; resumo.etiqueta_v = prev.etiqueta_v ?? 1; }

  if (["DECIDIDO", "CREDITO_PENDENTE", "CONCILIADO", "ENCERRADO", "ENVIADO", "EM_ANALISE"].includes(caso.status) && !rec.forcar_contestacao) {
    resumo.passos.push("caso já com o marketplace ou decidido: fotos ligadas, sem relato novo");
    await supabase.from("devol_eventos").upsert({ caso_id: caso.id, tipo: "lote_ligado", evento_chave: `lote:${rec.id}`, dados: { recebimento: rec.id, fonte: origemId } }, { onConflict: "evento_chave", ignoreDuplicates: true });
    return resumo;
  }

  const { data: loja } = await supabase.from("lojas").select("apelido, marketplace").eq("id", caso.loja_id).maybeSingle();
  const mkt = loja?.marketplace ?? "mercado_livre";
  const { data: modelos } = await supabase.from("devol_modelos").select("id, titulo, termos, corpo").eq("ativo", true);
  const catalogo = (modelos ?? []).map((m: any) => `- ${m.id}: ${m.titulo} (${(m.termos ?? []).slice(0, 5).join(", ")})`).join("\n");
  const equipe = String(rec.descricao_equipe ?? "").trim() || "(a equipe não descreveu a condição)";
  const itens = textoItens(caso.itens_pedido);
  const dadosCaso = `Marketplace: ${mkt}. Loja: ${loja?.apelido}. Tipo da reclamação: ${caso.tipo_origem ?? "—"}. Motivo original do comprador: ${caso.motivo_original ?? "não informado"}.\n${itens}`;

  // A leitura das fotos não depende do pedido: se este lote já foi lido antes (nova análise), reaproveita.
  const idsModelos = (modelos ?? []).map((m: any) => m.id);
  let est: any = prev.estado && idsModelos.includes(prev.estado.categoria_id) ? prev.estado : null;
  if (est) resumo.estado_reaproveitado = true;
  else {
    // detalhes de modelo conhecidos (cores que fazem parte do desenho do tenis): evita tomar o modelo por erro de cor
    const { data: rm } = await supabase.from("devol_regras").select("texto").eq("marketplace", mkt).eq("ativa", true).ilike("titulo", "Detalhe do modelo%");
    const detalhes = (rm ?? []).map((r: any) => `* ${r.texto}`).join("\n");
    est = await perguntar("devolucao_estado", esquemaEstado(idsModelos), [
      { role: "system", content: `Você analisa fotos de produtos devolvidos de uma loja de calçados e meias. Descreva só o que aparece nas fotos, SEM se guiar pelo pedido para decidir cores. Conte os pares/unidades e descreva a cor real de cada par (cada cor visível: solado, cabedal, detalhes) e o modelo, para depois comparar com o pedido. Se uma cor não for a do pedido, diga qual é. Escolha a categoria mais adequada:\n${catalogo}\nLembre: a descrição da equipe é a fonte do que não se vê.${detalhes ? `\n\nDETALHES CONHECIDOS DOS MODELOS (fazem parte do desenho do produto: não conte como cor diferente nem como erro, e não escolha a categoria de produto diferente por causa deles):\n${detalhes}` : ""}` },
      { role: "user", content: [{ type: "text", text: `${dadosCaso}\nDescrição da equipe (texto exato): ${equipe}\n${imagens.length ? "Fotos do lote:" : "Sem fotos analisáveis."}` }, ...imagens] },
    ], 600);
  }
  resumo.estado = est;

  const modelo = (modelos ?? []).find((m: any) => m.id === est.categoria_id);
  const [{ data: regras }, { data: aprend }] = await Promise.all([
    supabase.from("devol_regras").select("titulo, texto").eq("marketplace", mkt).eq("ativa", true),
    supabase.from("devol_aprendizados").select("resultado, regra, limites").eq("categoria", est.categoria_id).eq("marketplace", mkt),
  ]);
  const txtRegras = (regras ?? []).map((r: any) => `* ${r.titulo}: ${r.texto}`).join("\n") || "(sem regras cadastradas)";
  const txtAprend = (aprend ?? []).map((a: any) => `* ${a.regra ?? ""} Limites: ${String(a.limites ?? "").slice(0, 600)}`).join("\n") || "(sem aprendizados)";
  const forcado = rec.forcar_contestacao === true;
  const { refs, semRef, comp } = await referenciasDoPedido(caso.itens_pedido).catch(() => ({ refs: [] as any[], semRef: [] as string[], comp: [] as string[] }));
  resumo.referencias = refs.map((r: any) => r.codigo);
  const blocoFotos: any[] = [];
  if (imagens.length) blocoFotos.push({ type: "text", text: "FOTOS DO QUE VOLTOU (lote recebido):" }, ...imagens);
  if (comp.length) blocoFotos.push({ type: "text", text: `COMPOSIÇÃO REAL DO PEDIDO segundo o código interno da loja (vale mais que o nome comercial da cor no anúncio, que pode juntar as cores num nome só, como "Preto/Branco"; num kit, cada cor listada com + é um PAR diferente): ${comp.join("; ")}.` });
  if (refs.length) {
    blocoFotos.push({ type: "text", text: "FOTOS DE REFERÊNCIA DO CATÁLOGO DA LOJA (como cada cor do pedido é de fábrica; compare o que voltou com elas):" });
    for (const r of refs) blocoFotos.push({ type: "text", text: `Referência: ${r.rotulo}` }, { type: "image_url", image_url: { url: r.url, detail: "auto" } });
  }
  if (semRef.length) blocoFotos.push({ type: "text", text: `Sem foto de referência no catálogo para: ${semRef.join("; ")}.` });
  const rel = await perguntar("devolucao_relato", S_RELATO, [
    { role: "system", content: `Você é a Sandy, analista de devoluções da Sandstride. Analisa o caso por completo e decide o melhor para a loja; a equipe aprova antes de qualquer envio.\nREGRAS:\n${REGRAS_FIXAS}\n\nREGRAS DO MARKETPLACE (${mkt}):\n${txtRegras}\n\nAPRENDIZADOS DA CATEGORIA:\n${txtAprend}\n\nMODELO DA CATEGORIA (só para o relato; adapte, preencha todos os campos entre colchetes, nunca deixe colchete no texto):\n${modelo?.corpo ?? "(sem modelo)"}${forcado ? FORCADO : ""}` },
    { role: "user", content: [{ type: "text", text: `${dadosCaso}\nDescrição da equipe (texto exato): ${equipe}\nItens visíveis nas fotos: ${est.itens_visiveis}\nVisível nas fotos: ${est.visivel_nas_fotos}\nNão comprovado pelas fotos: ${est.nao_comprovado_pelas_fotos}\nConfiança da leitura das fotos: ${est.confianca}${forcado && rec.instrucao_equipe ? `\nInstrução da equipe (dono da loja): ${String(rec.instrucao_equipe).slice(0, 800)}` : ""}\nCompare os itens, decida e prepare a indicação para a equipe e, se for contestar, o relato PRONTO PARA ENVIAR ao marketplace.` }, ...blocoFotos] },
  ], 1100);

  const alertas: string[] = [...(rel.alertas ?? [])];
  let rec2 = rel.recomendacao as string, texto = String(rel.relato ?? "").trim();
  let indicacao = String(rel.indicacao_equipe ?? "").trim();
  if (!forcado && rec2 === "contestar" && rel.loja_enviou_errado === true) {
    rec2 = "nao_contestar"; texto = "";
    indicacao = "O erro parece ter sido da loja: o que voltou não bate com o que foi comprado e o comprador reclamou disso. " + indicacao;
  }
  if (!forcado && rec2 === "contestar" && rel.risco_de_contestar === "alto") {
    rec2 = "nao_contestar"; texto = "";
    indicacao = "O risco de contestar é alto (base fraca ou o comprador provavelmente tem razão), e uma contestação negada pode penalizar a conta. " + indicacao;
  }
  if (!forcado && rec2 === "contestar" && rel.ha_evidencia_forte !== true) {
    rec2 = "nao_contestar"; texto = "";
    indicacao = "Não há evidência forte de que o problema foi causado pelo comprador; contestar arrisca advertência da conta. " + indicacao;
  }
  const sem = ["embalagem-isolada", "retorno-conforme"].includes(est.categoria_id);
  if (sem && !forcado && rec2 === "contestar") {
    rec2 = "nao_contestar"; texto = "";
    indicacao = (est.categoria_id === "embalagem-isolada" ? "Só a embalagem foi afetada; o produto voltou íntegro. " : "O produto voltou conforme a venda. ") + "Contestar sem dano real no produto arrisca advertência da conta. " + indicacao;
  }
  if (sem && forcado) alertas.push("O produto voltou íntegro. Contestar sem dano real no produto pode gerar advertência (o Mercado Livre já advertiu a loja Sandstride I em 13/10).");
  if (forcado && rec2 === "nao_contestar") rec2 = "contestar";
  if (rec2 === "contestar" && (PROIBIDO.test(texto) || /\[[^\]]+\]/.test(texto) || texto.length < 40)) {
    rec2 = "nao_contestar"; alertas.push("Não consegui montar um texto de contestação válido (ficou incompleto ou com contato externo). Peça de novo explicando melhor ou aceite a devolução."); texto = "";
  }
  if (rec2 !== "contestar") texto = "";
  if (est.confianca === "baixa" && rec2 === "contestar") alertas.push("A leitura das fotos teve confiança baixa: confira as fotos antes de aprovar.");
  if (!imagens.length && rec2 === "contestar") alertas.push("Este lote não tem fotos analisáveis (só vídeo ou arquivos): confira as provas.");
  if (!caso.itens_pedido) alertas.push("Os itens do pedido ainda não foram lidos do marketplace: confira se o que voltou é o que foi vendido.");
  if (caso.itens_pedido && rel.confere_com_pedido === "nao_confere") alertas.push("A Sandy conferiu as fotos com o pedido e o que voltou NÃO bate com o que foi vendido: confira antes de aceitar.");
  if (caso.itens_pedido && rel.confere_com_pedido === "nao_da_para_confirmar") alertas.push("A Sandy não conseguiu confirmar pelas fotos que o que voltou bate com o pedido (faltou ver algum item, cor ou modelo): confira antes de aceitar.");
  if (forcado) alertas.push("Contestação pedida por você, contra a recomendação inicial da Sandy.");

  const { error: er } = await supabase.from("devol_relatos").upsert({
    caso_id: caso.id, recebimento_id: rec.id, categoria: est.categoria_id, recomendacao: rec2, motivo: indicacao.slice(0, 900), relato: texto || null,
    pedido_financeiro: rec2 === "contestar" ? (String(rel.pedido_financeiro ?? "").slice(0, 600) || null) : null, provas: rel.provas_sugeridas ?? [], alertas,
    visao: { ...est, comparacao_itens: String(rel.comparacao_itens ?? ""), loja_enviou_errado: rel.loja_enviou_errado, risco: rel.risco_de_contestar, evidencia_forte: rel.ha_evidencia_forte, confere_pedido: caso.itens_pedido ? rel.confere_com_pedido : "nao_da_para_confirmar", referencias: refs.map((r: any) => r.codigo) }, modelo: MODELO, criado_em: new Date().toISOString(),
  }, { onConflict: "recebimento_id" });
  if (er) throw new Error(`erro ao guardar o relato: ${er.message}`);

  const inicial = ["NOVO", "AGUARDANDO_ANALISE", "AGUARDANDO_PROVAS", "PREPARADO"].includes(caso.status);
  const novoStatus = !inicial ? caso.status : rec2 === "contestar" ? "PREPARADO" : "NOVO";
  await supabase.from("devol_casos").update({ categoria: est.categoria_id, status: novoStatus, ...(novoStatus === "PREPARADO" ? { proxima_verificacao: new Date().toISOString() } : {}) }).eq("id", caso.id);
  await supabase.from("devol_eventos").upsert({ caso_id: caso.id, tipo: "sandy_preparou", evento_chave: `sandy:${rec.id}:${forcado ? "forcado" : "inicial"}:${Date.now()}`, dados: { recomendacao: rec2, categoria: est.categoria_id, recebimento: rec.id, forcado } }, { onConflict: "evento_chave", ignoreDuplicates: true });
  resumo.recomendacao = rec2; resumo.status = novoStatus;
  return resumo;
}

async function executar() {
  try {
    if ((await cfg("kill_switch")) === "true" || (await cfg("ia_ativa")) !== "true") return;
    const limite = new Date(Date.now() - 30_000).toISOString();
    const { data: fila } = await supabase.from("devol_recebimentos").select("id, caso_id, fonte_identificacao, pedido_lido, rastreio, descricao_equipe, criado_em, forcar_contestacao, instrucao_equipe, analise_resumo").eq("analise", "pendente").lt("criado_em", limite).order("criado_em").limit(3);
    for (const r of fila ?? []) {
      const { data: reservado } = await supabase.from("devol_recebimentos").update({ analise: "processando" }).eq("id", r.id).eq("analise", "pendente").select("id");
      if (!reservado?.length) continue;
      try {
        const resumo = await processar(r);
        await supabase.from("devol_recebimentos").update({ analise: "concluida", analise_em: new Date().toISOString(), analise_resumo: resumo, analise_erro: null }).eq("id", r.id);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await diag(`erro no lote ${r.id}: ${msg}`);
        await supabase.from("devol_recebimentos").update({ analise: "erro", analise_em: new Date().toISOString(), analise_erro: msg.slice(0, 400) }).eq("id", r.id);
      }
    }
  } catch (e) { await diag(`erro: ${e instanceof Error ? e.message : String(e)}`); }
}

Deno.serve(async (req) => {
  const enviado = req.headers.get("x-lucro-token") ?? "";
  const { data: seg } = await supabase.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || enviado !== seg.valor) return new Response("não autorizado", { status: 401 });
  EdgeRuntime.waitUntil(executar());
  return new Response(JSON.stringify({ ok: true }), { status: 202, headers: { "Content-Type": "application/json" } });
});
