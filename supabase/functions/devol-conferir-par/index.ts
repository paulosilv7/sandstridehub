// Devoluções: segunda conferência, só quando a Sandy diz que o retorno NÃO bate (ou não deu para confirmar) e a equipe marcou "Completo".
// Em vez de descrever a cor "no olho", escolhe para cada par a cor do CATÁLOGO mais parecida (ou OUTRO) e o código compara com o pedido.
// Só corrige a favor de "conforme"; nunca envia nada ao marketplace. { teste: [ids] } devolve o resultado sem gravar.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { limites, modeloFoto } from "../_shared/ia.ts";
const URL_ = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const J = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const MODELO = modeloFoto(Deno.env.get("DEVOL_SANDY_MODELO"));

const INSTRUCAO = `Você confere tênis devolvidos. Recebe FOTOS DO PACOTE e o CATÁLOGO (fotos oficiais, cada uma com um código).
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
    body: JSON.stringify({ model: MODELO, temperature: 0, ...limites(MODELO, 500), response_format: { type: "json_schema", json_schema: esquema }, messages: [{ role: "system", content: INSTRUCAO }, { role: "user", content: conteudo }] }) });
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

async function gravar(recId: string, v: any) {
  let corrigiu = false;
  if (v.veredito === "confere") {
    const { data: rec } = await db.from("devol_recebimentos").select("analise_resumo").eq("id", recId).maybeSingle();
    const comp = `Comprado: ${v.texto}. Voltou: ${v.texto}, conferido par a par com as fotos do catálogo.`;
    const estado = { categoria_id: "retorno-conforme", itens_visiveis: `${v.n} ${v.n > 1 ? "pares" : "par"}: ${v.texto}`, visivel_nas_fotos: `${v.texto}, iguais às fotos do catálogo.`, nao_comprovado_pelas_fotos: "O tamanho não foi visto nas fotos.", confianca: "alta" };
    const alertas = (v.q.alertas ?? []).filter((a: string) => !/diverg|n[ãa]o bate|n[ãa]o conseguiu confirmar|n[ãa]o corresponde|contesta/i.test(a));
    const { error } = await db.from("devol_relatos").update({ categoria: "retorno-conforme", recomendacao: "nao_contestar", relato: null, pedido_financeiro: null, provas: [], alertas,
      motivo: `Voltou o que foi vendido: ${v.texto}. Conferi cada par com o catálogo e as cores batem com o pedido. Pode aceitar a devolução.`,
      visao: { ...v.q.visao, ...estado, comparacao_itens: comp, confere_pedido: "confere", loja_enviou_errado: false, evidencia_forte: false, risco: "alto", conferido_catalogo: true } }).eq("recebimento_id", recId);
    if (error) throw new Error(error.message);
    await db.from("devol_recebimentos").update({ analise_resumo: { ...(rec?.analise_resumo ?? {}), estado, recomendacao: "nao_contestar", status: "NOVO" } }).eq("id", recId);
    await db.from("devol_casos").update({ categoria: "retorno-conforme", status: "NOVO" }).eq("id", v.caso.id).in("status", ["NOVO", "PREPARADO"]);
    await db.from("devol_eventos").insert({ caso_id: v.caso.id, tipo: "sandy_conferiu_catalogo", evento_chave: `conferencia:${recId}:${Date.now()}`, dados: { veredito: v.veredito, pares: v.pares, esperado: v.esperado } });
    corrigiu = true;
  }
  await db.from("devol_conferencias").upsert({ recebimento_id: recId, caso_id: v.caso?.id ?? null, veredito: v.veredito, esperado: v.esperado ?? null, encontrado: v.pares ?? null, corrigiu, criado_em: new Date().toISOString() });
  return corrigiu;
}

Deno.serve(async (req) => {
  const { data: seg } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || req.headers.get("x-lucro-token") !== seg.valor) return J({ ok: false }, 401);
  try {
    const b: any = await req.json().catch(() => ({}));
    const limpo = (v: any) => ({ veredito: v.veredito, n: v.n, esperado: v.esperado, pares: v.pares?.map((p: any) => `${p.codigo} (${p.certeza}; ${p.marca_lida})`) });
    if (Array.isArray(b.teste)) {
      const out = await Promise.all(b.teste.slice(0, 14).map(async (id: string) => { try { return { id: id.slice(0, 8), ...limpo(await conferir(id)) }; } catch (e) { return { id: id.slice(0, 8), erro: String((e as Error).message).slice(0, 150) }; } }));
      return J({ ok: true, teste: out });
    }
    const { data: conf } = await db.from("devol_config").select("chave, valor").in("chave", ["kill_switch", "ia_ativa"]);
    const c = Object.fromEntries((conf ?? []).map((x: any) => [x.chave, x.valor]));
    if (c.kill_switch === "true" || c.ia_ativa !== "true") return J({ ok: true, parado: true });
    const { data: fila, error } = await db.rpc("devol_conferir_fila", { p_limite: 4 });
    if (error) throw new Error(error.message);
    const out: any[] = [];
    for (const f of fila ?? []) { try { const v = await conferir(f.recebimento_id); out.push({ id: f.recebimento_id.slice(0, 8), ...limpo(v), corrigiu: await gravar(f.recebimento_id, v) }); } catch (e) { out.push({ id: f.recebimento_id.slice(0, 8), erro: String((e as Error).message).slice(0, 150) }); } }
    return J({ ok: true, conferidos: out });
  } catch (e) { return J({ ok: false, erro: String((e as Error).message).slice(0, 200) }, 500); }
});
