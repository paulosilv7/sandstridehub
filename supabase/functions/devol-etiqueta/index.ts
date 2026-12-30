// Devoluções: leitora de etiquetas (SOMENTE LEITURA no marketplace). Sempre começa pela FOTO 1 do lote (regra da equipe: a 1ª foto é a etiqueta).
// 1) Lote novo: lê a etiqueta antes da Sandy, que reaproveita a leitura (etiqueta_v). 2) Lote que ficou sem pedido: relê uma vez.
// 3) TikTok: guarda o rastreio dos pedidos cancelados em devol_rastreios_pedido, para reconhecer o pacote que volta sem reclamação.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { limites, modeloFoto } from "../_shared/ia.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const J = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const MODELO = modeloFoto(Deno.env.get("DEVOL_SANDY_MODELO"));
const ETIQUETA_V = 9; // igual ao da devol-sandy-analisar
const TT_PADRAO = "6lo1ttda2b1bf";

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
    body: JSON.stringify({ model: MODELO, temperature: 0, ...limites(MODELO, 450), response_format: { type: "json_schema", json_schema: ESQUEMA }, messages: [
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
const temNumero = (l: any[]) => l.some((i) => !["nome", "sku"].includes(i.tipo));

async function lotes(limite: number) {
  const { data: conf } = await db.from("devol_config").select("chave, valor").in("chave", ["kill_switch", "ia_ativa"]);
  const c = Object.fromEntries((conf ?? []).map((x: any) => [x.chave, x.valor]));
  if (c.kill_switch === "true" || c.ia_ativa !== "true") return { parado: true };
  const { data } = await db.from("devol_recebimentos").select("id, analise, analise_resumo, pedido_lido").is("caso_id", null).is("dispensado_em", null)
    .in("analise", ["pendente", "concluida"]).gt("criado_em", new Date(Date.now() - 14 * 864e5).toISOString()).order("criado_em", { ascending: false }).limit(60);
  const fila = (data ?? []).filter((r: any) => !r.analise_resumo?.leitora && !r.pedido_lido).slice(0, limite);
  const out: any[] = [];
  for (const r of fila) {
    try {
      const { data: an } = await db.from("devol_anexos").select("caminho, tipo").eq("recebimento_id", r.id).neq("estado", "excluido").neq("tipo", "video").order("criado_em").order("caminho");
      const urls: string[] = [];
      for (const a of (an ?? []).slice(0, 5)) { const { data: s } = await db.storage.from("devol-provas").createSignedUrl(a.caminho, 600); if (s?.signedUrl) urls.push(s.signedUrl); }
      if (!urls.length) continue;
      let e = await ler([urls[0]]);
      if (!temNumero(e.lista) && urls.length > 1) { const f = await ler(urls.slice(1)); if (temNumero(f.lista)) e = f; }
      const { data: at } = await db.from("devol_recebimentos").select("analise, analise_resumo").eq("id", r.id).maybeSingle();
      if (!at || at.analise === "processando") continue; // a Sandy pegou: relê na próxima rodada
      const novo = { ...(at.analise_resumo ?? {}), leitora: 1, tipo_etiqueta: e.tipo, ...(temNumero(e.lista) ? { etiqueta: e.lista, etiqueta_v: ETIQUETA_V } : {}) };
      delete (novo as any).sugestao_pedido;
      await db.from("devol_recebimentos").update({ analise_resumo: novo }).eq("id", r.id).eq("analise", at.analise).is("caso_id", null);
      out.push({ id: r.id.slice(0, 8), tipo: e.tipo, nums: e.lista.filter((i: any) => !["nome", "sku"].includes(i.tipo)) });
    } catch (x) { out.push({ id: r.id.slice(0, 8), erro: String((x as Error).message).slice(0, 160) }); }
  }
  if (out.length) { const { error } = await db.rpc("devol_parear_lotes"); if (error) out.push({ parear: error.message }); }
  return { lidos: out };
}

async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)))).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function tiktok() {
  const { data: ped, error } = await db.rpc("devol_tiktok_sem_rastreio", { p_limite: 200 });
  if (error) throw new Error(error.message);
  const porLoja = new Map<string, any[]>(); for (const p of ped ?? []) porLoja.set(p.loja_id, [...(porLoja.get(p.loja_id) ?? []), p]);
  let gravados = 0, com = 0; const erros: string[] = [];
  for (const [loja, ps] of porLoja) {
    const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", loja).maybeSingle();
    const x: any = cred?.dados_extras, k = x?.app_key ?? TT_PADRAO, sec = Deno.env.get(`TIKTOK_SECRET_${k}`) ?? (k === TT_PADRAO ? (Deno.env.get("TIKTOK_APP_SECRET") ?? "") : "");
    if (!cred?.expira_em || new Date(cred.expira_em).getTime() - Date.now() < 120_000 || !sec || !x?.shop_cipher) { erros.push("credencial"); continue; }
    for (let i = 0; i < ps.length; i += 50) {
      const parte = ps.slice(i, i + 50), cam = "/order/202309/orders";
      const q: Record<string, string> = { app_key: k, timestamp: String(Math.floor(Date.now() / 1000)), shop_cipher: x.shop_cipher, ids: parte.map((p) => p.pedido).join(",") };
      q.sign = await hmac(sec, sec + cam + Object.keys(q).sort().map((n) => n + q[n]).join("") + sec);
      const r = await fetch(`https://open-api.tiktokglobalshop.com${cam}?${new URLSearchParams(q)}`, { headers: { "x-tts-access-token": cred.token_acesso, "Content-Type": "application/json" } });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || (j.code ?? 0) !== 0) { erros.push(`${j.code ?? r.status}`); continue; }
      const linhas = (j.data?.orders ?? []).map((o: any) => ({ pedido: String(o.id), rastreio: String(o.tracking_number ?? o.line_items?.[0]?.tracking_number ?? "") || null, lido_em: new Date().toISOString() }));
      if (linhas.length) { const { error: e2 } = await db.from("devol_rastreios_pedido").upsert(linhas); if (e2) erros.push(e2.message); else { gravados += linhas.length; com += linhas.filter((l: any) => l.rastreio).length; } }
    }
  }
  return { gravados, com_rastreio: com, erros };
}

Deno.serve(async (req) => {
  const { data: seg } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || req.headers.get("x-lucro-token") !== seg.valor) return J({ ok: false }, 401);
  try {
    const b: any = await req.json().catch(() => ({}));
    return J({ ok: true, ...(b.modo === "tiktok" ? await tiktok() : await lotes(Math.min(Number(b.limite) || 6, 10))) });
  } catch (e) { return J({ ok: false, erro: String((e as Error).message).slice(0, 200) }, 500); }
});
