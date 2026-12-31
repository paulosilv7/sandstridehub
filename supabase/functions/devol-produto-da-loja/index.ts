// Devoluções: trava do "produto nosso". Quando a Sandy sugere CONTESTAR por produto diferente, compara o que voltou com TODO o catálogo da loja.
// Se todos os pares que voltaram são modelos que a loja vende, o erro provável foi de envio da loja: troca para "não contestar".
// Se algum item não é da loja (outra marca, roupa, objeto), a sugestão de contestar fica como está.
// Nunca envia nada ao marketplace e não aceita sozinha. { teste: [ids de recebimento] } devolve o resultado sem gravar.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const URL_ = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const J = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const MODELO = Deno.env.get("DEVOL_SANDY_MODELO") ?? "gpt-4.1";

const INSTRUCAO = `Você identifica produtos devolvidos a uma loja de tênis. Recebe o CATÁLOGO COMPLETO da loja (cada foto com um código) e as FOTOS DO PACOTE.
1) Liste cada item diferente que aparece no pacote. O mesmo item em várias fotos conta uma vez. Dois pés iguais são um par; um pé visível dentro da caixa representa o par daquela caixa. Caixa, saco, etiqueta e papel de seda não são itens.
2) Para cada item, escreva a marca ou o nome que se lê NO TÊNIS (marca_lida) e escolha o código do catálogo com o MESMO modelo e a cor mais parecida.
Use "FORA" quando o item não é nenhum modelo do catálogo: tênis de outra marca (ex.: Olympikus, Nike, Adidas, Ollie), outro desenho de solado e cabedal, roupa ou qualquer objeto. Nunca escolha um código só porque a cor é parecida: solado, cabedal e logotipo precisam ser os do catálogo.
Não se guie pela caixa: a caixa pode ser de um modelo e o tênis de outro.
Sombra e luz fria deixam o branco com aparência cinza ou azulada.
certeza = "alta" só se o modelo está claro na foto.`;

function paresDoPedido(it: any): number {
  let n = 0;
  for (const i of it?.comprados ?? []) {
    const t = `${i.sku ?? ""} ${i.nome ?? ""}`, k = t.match(/\b([2-5])\s*PR\b/i) ?? t.match(/\bkit\s*(?:com\s*)?([2-5])\b/i);
    n += (Number(i.qtd) || 1) * (k ? Number(k[1]) : 1);
  }
  return n;
}

async function identificar(recId: string) {
  const { data: q } = await db.from("devol_relatos").select("caso_id, alertas, visao, recomendacao").eq("recebimento_id", recId).maybeSingle();
  const { data: caso } = await db.from("devol_casos").select("id, status, itens_pedido").eq("id", q?.caso_id ?? "").maybeSingle();
  const n = paresDoPedido(caso?.itens_pedido);
  if (!q || !caso || !n) return { veredito: "sem_dados", caso };
  const { data: cat } = await db.from("est_produtos").select("codigo, produto, cor, foto").not("foto", "is", null).order("produto").limit(80);
  const { data: an } = await db.from("devol_anexos").select("caminho").eq("recebimento_id", recId).neq("estado", "excluido").neq("tipo", "video").order("criado_em").order("caminho").limit(6);
  const fotos: string[] = [];
  for (const a of an ?? []) { const { data: s } = await db.storage.from("devol-provas").createSignedUrl(a.caminho, 600); if (s?.signedUrl) fotos.push(s.signedUrl); }
  if (!fotos.length || !cat?.length) return { veredito: "sem_dados", caso };
  const esquema = { name: "itens", strict: true, schema: { type: "object", additionalProperties: false, required: ["itens"], properties: { itens: { type: "array", items: { type: "object", additionalProperties: false, required: ["marca_lida", "descricao", "codigo", "certeza"], properties: {
    marca_lida: { type: "string" }, descricao: { type: "string" }, codigo: { type: "string", enum: [...cat.map((c: any) => c.codigo), "FORA"] }, certeza: { type: "string", enum: ["alta", "media", "baixa"] } } } } } } };
  const conteudo: any[] = [{ type: "text", text: "CATÁLOGO COMPLETO DA LOJA:" }];
  for (const c of cat) conteudo.push({ type: "text", text: `${c.codigo}: ${c.produto} ${c.cor}` }, { type: "image_url", image_url: { url: `${URL_}/storage/v1/object/public/fotos-estoque/${String(c.foto).replace(/^sb:/, "")}`, detail: "low" } });
  conteudo.push({ type: "text", text: "FOTOS DO PACOTE:" }, ...fotos.map((url) => ({ type: "image_url", image_url: { url, detail: "high" } })), { type: "text", text: "Liste os itens do pacote." });
  const r = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", signal: AbortSignal.timeout(100_000), headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("OPENAI_API_KEY")}` },
    body: JSON.stringify({ model: MODELO, temperature: 0, max_tokens: 500, response_format: { type: "json_schema", json_schema: esquema }, messages: [{ role: "system", content: INSTRUCAO }, { role: "user", content: conteudo }] }) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${String(j?.error?.message ?? "").slice(0, 150)}`);
  try { await db.rpc("sandy_registrar_uso", { p_origem: "devolucao_conferencia", p_conversa: null, p_modelo: MODELO, p_entrada: j.usage?.prompt_tokens ?? 0, p_cache: j.usage?.prompt_tokens_details?.cached_tokens ?? 0, p_saida: j.usage?.completion_tokens ?? 0 }); } catch (_) { /* segue */ }
  const itens: any[] = JSON.parse(j.choices?.[0]?.message?.content ?? "{}").itens ?? [];
  // Voltou menos pares que o pedido: a discussão é de falta, não de modelo trocado. Não mexe.
  const veredito = !itens.length ? "incerto" : itens.some((i) => i.codigo === "FORA") ? "de_fora" : itens.length < n ? "faltando" : itens.every((i) => i.certeza !== "baixa") ? "da_loja" : "incerto";
  const nome = (c: string) => { const p = cat.find((x: any) => x.codigo === c); return p ? `${p.produto} ${p.cor}` : c; };
  return { veredito, n, itens, q, caso, texto: itens.map((i) => nome(i.codigo)).join(" e ") };
}

async function gravar(recId: string, v: any) {
  let corrigiu = false;
  if (v.veredito === "da_loja") {
    const { data: rec } = await db.from("devol_recebimentos").select("analise_resumo, descricao_equipe, forcar_contestacao").eq("id", recId).maybeSingle();
    const { data: agora } = await db.from("devol_casos").select("status").eq("id", v.caso.id).maybeSingle();
    if (rec && !rec.forcar_contestacao && ["NOVO", "PREPARADO"].includes(agora?.status ?? "")) {
      const pedido = (v.caso.itens_pedido?.comprados ?? []).map((i: any) => i.sku || i.nome).join("; ");
      const alertas = (v.q.alertas ?? []).filter((a: string) => !/contesta/i.test(a));
      if (/sujo|danific|usad/i.test(rec.descricao_equipe ?? "")) alertas.push(`A equipe marcou "${rec.descricao_equipe}": confira o estado do par antes de aceitar.`);
      const { error } = await db.from("devol_relatos").update({ recomendacao: "nao_contestar", relato: null, pedido_financeiro: null, provas: [], alertas,
        motivo: `O erro provavelmente foi nosso. O pedido era ${pedido} e voltou ${v.texto}, que também é produto da loja. Recomendo aceitar a devolução.`,
        visao: { ...v.q.visao, loja_enviou_errado: true, evidencia_forte: false, risco: "alto", produto_da_loja: true } }).eq("recebimento_id", recId).eq("recomendacao", "contestar");
      if (error) throw new Error(error.message);
      await db.from("devol_recebimentos").update({ analise_resumo: { ...(rec.analise_resumo ?? {}), recomendacao: "nao_contestar", status: "NOVO" } }).eq("id", recId);
      await db.from("devol_casos").update({ status: "NOVO" }).eq("id", v.caso.id).in("status", ["NOVO", "PREPARADO"]);
      await db.from("devol_eventos").insert({ caso_id: v.caso.id, tipo: "sandy_produto_da_loja", evento_chave: `produto-loja:${recId}:${Date.now()}`, dados: { itens: v.itens } });
      corrigiu = true;
    }
  }
  await db.from("devol_produto_loja").upsert({ recebimento_id: recId, caso_id: v.caso?.id ?? null, veredito: v.veredito, itens: v.itens ?? null, corrigiu, criado_em: new Date().toISOString() });
  return corrigiu;
}

Deno.serve(async (req) => {
  const { data: seg } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || req.headers.get("x-lucro-token") !== seg.valor) return J({ ok: false }, 401);
  const limpo = (v: any) => ({ veredito: v.veredito, n: v.n, itens: v.itens?.map((p: any) => `${p.codigo} (${p.certeza}; ${p.marca_lida}; ${p.descricao})`) });
  try {
    const b: any = await req.json().catch(() => ({}));
    if (Array.isArray(b.teste)) {
      const out: any[] = [];
      for (let i = 0; i < Math.min(b.teste.length, 24); i += 4) out.push(...await Promise.all(b.teste.slice(i, i + 4).map(async (id: string) => { try { return { id: id.slice(0, 8), ...limpo(await identificar(id)) }; } catch (e) { return { id: id.slice(0, 8), erro: String((e as Error).message).slice(0, 150) }; } })));
      return J({ ok: true, produto_loja_teste: out });
    }
    const { data: conf } = await db.from("devol_config").select("chave, valor").in("chave", ["kill_switch", "ia_ativa"]);
    const c = Object.fromEntries((conf ?? []).map((x: any) => [x.chave, x.valor]));
    if (c.kill_switch === "true" || c.ia_ativa !== "true") return J({ ok: true, parado: true });
    const { data: fila, error } = await db.rpc("devol_produto_loja_fila", { p_limite: 4 });
    if (error) throw new Error(error.message);
    const out: any[] = [];
    for (const f of fila ?? []) { try { const v = await identificar(f.recebimento_id); out.push({ id: f.recebimento_id.slice(0, 8), ...limpo(v), corrigiu: await gravar(f.recebimento_id, v) }); } catch (e) { out.push({ id: f.recebimento_id.slice(0, 8), erro: String((e as Error).message).slice(0, 150) }); } }
    return J({ ok: true, produto_loja: out });
  } catch (e) { return J({ ok: false, erro: String((e as Error).message).slice(0, 200) }, 500); }
});
