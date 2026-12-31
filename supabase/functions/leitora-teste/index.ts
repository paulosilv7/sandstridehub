// TEMPORÁRIA: compara a leitura de fotos no modelo novo. Não grava nada nas devoluções.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { limites, modeloIA } from "./ia.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const J = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
let MODELO = modeloIA(Deno.env.get("DEVOL_SANDY_MODELO"));

let ESFORCO = "";
const ESQUEMA = { name: "etiqueta", strict: true, schema: { type: "object", additionalProperties: false, required: ["tipo_etiqueta", "identificadores"], properties: {
  tipo_etiqueta: { type: "string", enum: ["mercado_livre", "shopee_devolucao", "shopee_insucesso", "tiktok", "correios", "outra", "sem_etiqueta"] },
  identificadores: { type: "array", items: { type: "object", additionalProperties: false, required: ["tipo", "caracteres", "legivel"], properties: {
    tipo: { type: "string", enum: ["pedido", "solicitacao", "rastreio", "ref_id", "nome", "sku"] },
    caracteres: { type: "string", description: "Exatamente como impresso, sem inventar nem completar" },
    legivel: { type: "boolean", description: "true só se TODOS os caracteres estão nítidos" } } } } } } };
const INSTRUCAO = `Você transcreve a ETIQUETA DE ENVIO colada no pacote. Ignore a etiqueta da caixa do tênis (marca, modelo, tamanho, código EAN/GTIN de 13 dígitos começando em 789): ela não identifica o pedido.
- Shopee "SPX Devolução": no bloco DESTINATÁRIO há "Solicitação de Retorno:" (15 caracteres, tipo solicitacao) e "Pedido:" (14 caracteres, tipo pedido).
- Shopee "SPX Insucesso" (entrega que falhou): no bloco DESTINATÁRIO há só "Pedido:" (14 caracteres, ex.: 2612065YFD6FDG, tipo pedido).
- Nas duas, sob o código de barras há o rastreio que começa em BR (tipo rastreio).
- Mercado Livre: "Ref. ID:" com 11 dígitos (tipo ref_id); "Envio:" e o número sob o código de barras têm 11 dígitos (tipo rastreio).
- TikTok Shop / J&T: número do pedido com 18 dígitos (tipo pedido) e o rastreio sob o código de barras (tipo rastreio).
- Correios: rastreio tipo AA123456789BR.
- nome: só a pessoa do campo REMETENTE. Nunca o destinatário (Paulo Silva, Lucas Felix, Lucima Felix, Sandstride, Creation Heaven são da loja).
- sku: a linha do item impressa na etiqueta de envio, se houver.
Não transcreva CEP, datas, rotas (MG4, LMG-36, SMG10, XSP1), corredor, ordem nem parada. Cuidado com 0/O, 5/S, 8/B, 1/I, 6/8. A foto pode estar inclinada ou de cabeça para baixo.`;

async function ler(urls: string[]) {
  const r = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", signal: AbortSignal.timeout(60_000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("OPENAI_API_KEY")}` },
    body: JSON.stringify({ model: MODELO, ...(ESFORCO ? { reasoning_effort: ESFORCO, max_completion_tokens: 6000 } : { temperature: 0, ...limites(MODELO, 450) }), response_format: { type: "json_schema", json_schema: ESQUEMA }, messages: [
      { role: "system", content: INSTRUCAO },
      { role: "user", content: [{ type: "text", text: "Transcreva os identificadores da etiqueta de envio." }, ...urls.map((url) => ({ type: "image_url", image_url: { url, detail: "high" } }))] }] }) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${String(j?.error?.message ?? "").slice(0, 150)}`);
  try { await db.rpc("sandy_registrar_uso", { p_origem: "devolucao_etiqueta", p_conversa: null, p_modelo: MODELO, p_entrada: j.usage?.prompt_tokens ?? 0, p_cache: j.usage?.prompt_tokens_details?.cached_tokens ?? 0, p_saida: j.usage?.completion_tokens ?? 0 }); } catch (_) { /* segue */ }
  const e = JSON.parse(j?.choices?.[0]?.message?.content ?? "{}");
  const lista = (e.identificadores ?? []).map((i: any) => {
    const bruto = String(i.caracteres ?? "").trim();
    const valor = ["nome", "sku"].includes(i.tipo) ? bruto : bruto.toUpperCase().replace(/[^A-Z0-9]/g, "");
    return { tipo: i.tipo, valor, confianca: i.legivel ? "alta" : "media" };
  }).filter((i: any) => i.valor.length >= 5 && !(i.tipo !== "nome" && i.tipo !== "sku" && /^789\d{10}$/.test(i.valor)));
  return { tipo: String(e.tipo_etiqueta ?? "outra"), lista };
}
const INSTRUCAO_PAR = `Você confere tênis devolvidos. Recebe FOTOS DO PACOTE e o CATÁLOGO (fotos oficiais, cada uma com um código).
1) Conte os PARES de tênis diferentes nas fotos do pacote. O mesmo par em várias fotos conta uma vez. Dois pés iguais são um par; um pé visível dentro da caixa representa o par daquela caixa.
2) Para cada par, diga primeiro a marca/modelo que se lê ou se reconhece no tênis (marca_lida) e depois o código do catálogo com o MESMO modelo e a cor mais parecida.
Use "OUTRO" se o modelo do tênis (formato do solado, bolha de ar, desenho do cabedal, marca escrita) for diferente do modelo do catálogo. Nunca force um código só porque a cor é parecida.
IGNORE papel de seda, caixa, saco e fundo: não são tênis. Sombra e luz fria deixam o branco com aparência cinza ou azulada: continua sendo branco. Compare o DESENHO das partes coloridas, não o tom exato.
certeza = "alta" só se modelo e cor estão claros na foto.`;

async function conferir(recId: string) {
  const { data: q } = await db.from("devol_relatos").select("caso_id, alertas, visao, categoria").eq("recebimento_id", recId).maybeSingle();
  const { data: caso } = await db.from("devol_casos").select("id, status, itens_pedido").eq("id", q?.caso_id ?? "").maybeSingle();
  const esperado: string[] = q?.visao?.referencias ?? [];
  if (!q || !caso || !esperado.length) return { veredito: "sem_dados" };
  let n = 0;
  for (const i of caso.itens_pedido?.comprados ?? []) {
    const t = `${i.sku ?? ""} ${i.nome ?? ""}`, k = t.match(/\b([2-5])\s*PR\b/i) ?? t.match(/\bkit\s*(?:com\s*)?([2-5])\b/i);
    n += (Number(i.qtd) || 1) * (k ? Number(k[1]) : 1);
  }
  const { data: ex } = await db.from("est_produtos").select("codigo, produto, cor, foto").in("codigo", esperado);
  const { data: cat } = await db.from("est_produtos").select("codigo, produto, cor, foto").in("produto", [...new Set((ex ?? []).map((p: any) => p.produto))]).not("foto", "is", null).limit(16);
  const { data: an } = await db.from("devol_anexos").select("caminho").eq("recebimento_id", recId).neq("estado", "excluido").neq("tipo", "video").order("criado_em").order("caminho").limit(6);
  const fotos: string[] = [];
  for (const a of an ?? []) { const { data: s } = await db.storage.from("devol-provas").createSignedUrl(a.caminho, 600); if (s?.signedUrl) fotos.push(s.signedUrl); }
  if (!fotos.length || !cat?.length || !n) return { veredito: "sem_dados" };
  const codigos = cat.map((c: any) => c.codigo);
  const esquema = { name: "pares", strict: true, schema: { type: "object", additionalProperties: false, required: ["pares"], properties: { pares: { type: "array", items: { type: "object", additionalProperties: false, required: ["marca_lida", "descricao", "codigo", "certeza"], properties: {
    marca_lida: { type: "string" }, descricao: { type: "string", description: "Partes coloridas do tênis em uma frase" }, codigo: { type: "string", enum: [...codigos, "OUTRO"] }, certeza: { type: "string", enum: ["alta", "media", "baixa"] } } } } } } };
  const conteudo: any[] = [{ type: "text", text: "CATÁLOGO:" }];
  for (const c of cat) conteudo.push({ type: "text", text: `${c.codigo}: ${c.produto} ${c.cor}` }, { type: "image_url", image_url: { url: `${URL_}/storage/v1/object/public/fotos-estoque/${String(c.foto).replace(/^sb:/, "")}`, detail: "auto" } });
  conteudo.push({ type: "text", text: "FOTOS DO PACOTE:" }, ...fotos.map((url) => ({ type: "image_url", image_url: { url, detail: "high" } })), { type: "text", text: "Liste os pares do pacote." });
  const r = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", signal: AbortSignal.timeout(90_000), headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("OPENAI_API_KEY")}` },
    body: JSON.stringify({ model: MODELO, temperature: 0, ...limites(MODELO, 500), response_format: { type: "json_schema", json_schema: esquema }, messages: [{ role: "system", content: INSTRUCAO_PAR }, { role: "user", content: conteudo }] }) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${String(j?.error?.message ?? "").slice(0, 150)}`);
  try { await db.rpc("sandy_registrar_uso", { p_origem: "devolucao_conferencia", p_conversa: null, p_modelo: MODELO, p_entrada: j.usage?.prompt_tokens ?? 0, p_cache: j.usage?.prompt_tokens_details?.cached_tokens ?? 0, p_saida: j.usage?.completion_tokens ?? 0 }); } catch (_) { /* segue */ }
  const pares: any[] = JSON.parse(j.choices?.[0]?.message?.content ?? "{}").pares ?? [];
  const achados = pares.map((p) => p.codigo);
  const todosEsperados = achados.length === n && achados.every((c) => esperado.includes(c)) && (esperado.length > n || esperado.every((c) => achados.includes(c)));
  const veredito = todosEsperados && pares.every((p) => p.certeza === "alta") ? "confere" : achados.some((c) => !esperado.includes(c)) ? "diferente" : "incerto";
  const nome = (c: string) => { const p = cat.find((x: any) => x.codigo === c); return p ? `${p.produto} ${p.cor}` : c; };
  return { veredito, n, esperado, pares, q, caso, texto: achados.map((c) => `1 par ${nome(c)}`).join(" e ") };
}

const URL_ = Deno.env.get("SUPABASE_URL")!;
Deno.serve(async (req) => {
  const { data: seg } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || req.headers.get("x-lucro-token") !== seg.valor) return J({ ok: false }, 401);
  const b: any = await req.json().catch(() => ({}));
  const id = String(b.id ?? "");
  if (["low", "medium"].includes(b.esforco)) ESFORCO = b.esforco;
  if (/^gpt-[46]/.test(String(b.modelo ?? ""))) MODELO = b.modelo; // cada teste manda um modelo só por vez
  try {
    if (b.modo === "par") { const v: any = await conferir(id); return J({ id, modelo: MODELO, veredito: v.veredito, n: v.n, esperado: v.esperado, pares: v.pares?.map((p: any) => `${p.codigo} (${p.certeza}; ${p.marca_lida})`) }); }
    const { data: an } = await db.from("devol_anexos").select("caminho").eq("recebimento_id", id).neq("estado", "excluido").neq("tipo", "video").order("criado_em").order("caminho").limit(1);
    const { data: s } = await db.storage.from("devol-provas").createSignedUrl(an![0].caminho, 600);
    return J({ id, modelo: MODELO, esforco: ESFORCO, ...(await ler([s!.signedUrl])) });
  } catch (e) { return J({ id, erro: String((e as Error).message).slice(0, 200) }); }
});
