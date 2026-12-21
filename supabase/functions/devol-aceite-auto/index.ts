// Aceite automático de devoluções simples do Mercado Livre (arrependimento do cliente, em qualquer motivo PDD de devol_motivos_ml.cliente_arrependido, produto voltou completo e sem sujeira).
// v5 (21/12): saiu o bloqueio "risco alto" (risco de CONTESTAR alto é justamente o motivo de aceitar, e bloqueava todos os casos corretos); motivos de arrependimento ampliados além do PDD9939.
// Só roda com devol_config.aceite_auto_ativo = 'true'. Sem limite diário (decisão do dono, 19/12/2026). Kill switch e envio_real valem.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { tokenML } from "../_shared/ml.ts";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const ML = "https://api.mercadolibre.com";
const J = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const acoes = (c: any): string[] => { const l: string[] = []; for (const p of c?.players ?? []) if (p?.role === "respondent" || p?.type === "seller") for (const a of p?.available_actions ?? []) l.push(String(a?.action)); return l; };
const OK_DESC = new Set(["completo e sem sujeira", "completo"]);
// O ML migrou a revisão para /marketplace/v2; tenta o caminho novo e, só se der 404, o antigo.
async function aceitarML(id: string, H: any) {
  const novo = await fetch(`${ML}/marketplace/v2/claims/${id}/actions/return-review-ok`, { method: "POST", headers: H });
  if (novo.ok || novo.status !== 404) return { ok: novo.ok, status: novo.status, txt: novo.ok ? "" : await novo.text() };
  const ant = await fetch(`${ML}/post-purchase/v1/claims/${id}/actions/return-review-ok`, { method: "POST", headers: H });
  return { ok: ant.ok, status: ant.status, txt: ant.ok ? "" : await ant.text() };
}

Deno.serve(async (req) => {
  const { data: seg } = await admin.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || req.headers.get("x-lucro-token") !== seg.valor) return J({ ok: false, m: "não autorizado" }, 401);
  const corpo: any = await req.json().catch(() => ({}));
  const simular = corpo.simular === true;
  const { data: cf } = await admin.from("devol_config").select("chave, valor");
  const conf: Record<string, string> = {}; for (const x of cf ?? []) conf[x.chave] = String(x.valor ?? "");
  if (!simular) {
    if (conf.aceite_auto_ativo !== "true") return J({ ok: false, m: "aceite automático desligado" }, 423);
    if (conf.kill_switch === "true" || conf.envio_real !== "true") return J({ ok: false, m: "envio real desligado" }, 423);
  }
  const { data: ma } = await admin.from("devol_motivos_ml").select("codigo").eq("cliente_arrependido", true).like("codigo", "PDD%");
  const MOTIVOS_ARREP = (ma ?? []).map((m: any) => m.codigo);
  if (!MOTIVOS_ARREP.length) return J({ ok: false, m: "sem motivos de arrependimento cadastrados" }, 500);
  const { data: lojas } = await admin.from("lojas").select("id").eq("marketplace", "mercado_livre");
  const lojaIds = (lojas ?? []).map((l: any) => l.id);
  const { data: casos } = await admin.from("devol_casos").select("id, loja_id, solicitacao_id, status, pedido, motivo_original, acoes_loja")
    .in("loja_id", lojaIds).is("arquivado_em", null).in("motivo_original", MOTIVOS_ARREP)
    .in("status", ["NOVO", "AGUARDANDO_ANALISE", "AGUARDANDO_PROVAS", "EM_ANALISE", "ENCERRADO"]).contains("acoes_loja", ["return_review_ok"]).limit(200);
  const out: any[] = [];
  for (const c of casos ?? []) {
    const { data: rec } = await admin.from("devol_recebimentos").select("id, descricao_equipe, ligacao_aproximada, forcar_contestacao, dispensado_em").eq("caso_id", c.id).is("dispensado_em", null).order("criado_em", { ascending: false }).limit(1).maybeSingle();
    if (!rec) continue;
    const { data: rel } = await admin.from("devol_relatos").select("categoria, recomendacao, visao, alertas, recebimento_id").eq("caso_id", c.id).order("criado_em", { ascending: false }).limit(1).maybeSingle();
    const bloqueio = (() => {
      if (!rel || rel.recebimento_id !== rec.id) return "Sandy ainda não analisou o lote";
      if (rec.ligacao_aproximada) return "ligação por aproximação";
      if (rec.forcar_contestacao) return "equipe pediu contestar";
      const itens = String(rec.descricao_equipe ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (!itens.length || !itens.every((s) => OK_DESC.has(s))) return "conferência da equipe não é 'completo e sem sujeira'";
      if (rel.categoria !== "retorno-conforme" || rel.recomendacao !== "nao_contestar") return "Sandy não indicou retorno conforme";
      const v: any = rel.visao ?? {};
      if (String(v.confianca) !== "alta") return "confiança não é alta";
      if (String(v.confere_pedido) !== "confere") return "a Sandy não confirmou sozinha que o que voltou bate com o pedido";
      if (v.loja_enviou_errado === true || v.loja_enviou_errado === "true") return "loja enviou errado";
      // alertas só sobre tamanho não visível ou detalhes internos/acessórios não bloqueiam (nas fotos não dá para ler tamanho); qualquer outro alerta bloqueia
      const graves = (Array.isArray(rel.alertas) ? rel.alertas : []).map((x: any) => String(x)).filter((x: string) => !/tamanho|acess[óo]rio|detalhes internos|etiqueta de tamanho/i.test(x));
      if (graves.length) return "há alerta: " + graves[0].slice(0, 90);
      return "";
    })();
    if (bloqueio) { out.push({ pedido: c.pedido, r: `não: ${bloqueio}` }); continue; }
    const { data: ja } = await admin.from("devol_eventos").select("id").eq("caso_id", c.id).in("tipo", ["contestacao_enviada", "devolucao_aceita", "contestacao_tentativa"]).gt("criado_em", new Date(Date.now() - 365 * 864e5).toISOString()).limit(1);
    if (ja?.length) { out.push({ pedido: c.pedido, r: "já teve envio" }); continue; }
    const tk = await tokenML(admin, c.loja_id); if (!tk) { out.push({ pedido: c.pedido, r: "sem token" }); continue; }
    const H = { Authorization: `Bearer ${tk}`, Accept: "application/json" };
    const cl = await (await fetch(`${ML}/post-purchase/v1/claims/${c.solicitacao_id}`, { headers: H })).json().catch(() => ({}));
    if (!acoes(cl).includes("return_review_ok")) { out.push({ pedido: c.pedido, r: "ML não oferece mais a ação" }); continue; }
    if (simular) { out.push({ pedido: c.pedido, r: "aceitaria" }); continue; }
    await admin.from("devol_eventos").insert({ caso_id: c.id, tipo: "contestacao_tentativa", evento_chave: `aceite_auto_t:${c.id}:${Date.now()}`, dados: { acao: "aceitar", origem: "aceite_automatico" } });
    const r = await aceitarML(c.solicitacao_id, H);
    await admin.from("devol_eventos").insert({ caso_id: c.id, tipo: r.ok ? "devolucao_aceita" : "contestacao_erro", evento_chave: `aceite_auto:${c.id}:${Date.now()}`, dados: { acao: "aceitar", origem: "aceite_automatico", http: r.status, resposta: r.ok ? "ok" : r.txt.slice(0, 200) } });
    out.push({ pedido: c.pedido, r: r.ok ? "aceito" : `erro ${r.status} ${r.txt.slice(0, 120)}` });
  }
  return J({ ok: true, simular, avaliados: (casos ?? []).length, out });
});
