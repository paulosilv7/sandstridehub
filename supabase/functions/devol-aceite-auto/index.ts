// Aceite automático de devoluções simples (v10, 21/12): Mercado Livre, Shopee e TikTok Shop.
// Só entram motivos em que o vendedor não paga frete de devolução e o cliente mudou de ideia ou o produto não serviu
// (ML: devol_motivos_ml.cliente_arrependido; Shopee e TikTok: devol_motivos_frete.candidato_aceite_auto).
// Condições iguais nos 3: produto voltou, equipe conferiu "completo e sem sujeira"/"completo", Sandy "nao_contestar" com confiança alta e categoria "retorno-conforme" (ou "produto-diferente" só quando ela mesma marca confere_pedido = confere, rótulo trocado), a Sandy não viu divergência com o pedido (só "nao_confere" bloqueia; "nao_da_para_confirmar" por limite de foto não bloqueia porque a equipe já conferiu o produto), sem alerta grave.
// ML: devol_config.aceite_auto_ativo. Shopee: aceite_auto_shopee. TikTok: aceite_auto_tiktok. Kill switch e envio_real valem para todos.
// Alertas ignorados: fixos no código + devol_config.aceite_alertas_ignorados (palavras separadas por |).
// Shopee: confirma a devolução na API (/returns/confirm) só se a Shopee ainda mostra PROCESSING.
// TikTok: não existe aceite na API (sem recusa a devolução é aprovada sozinha); aqui só encerra o caso, como o botão Concordo, sem enviar nada.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { tokenML } from "../_shared/ml.ts";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const ML = "https://api.mercadolibre.com";
const J = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const acoes = (c: any): string[] => { const l: string[] = []; for (const p of c?.players ?? []) if (p?.role === "respondent" || p?.type === "seller") for (const a of p?.available_actions ?? []) l.push(String(a?.action)); return l; };
const OK_DESC = new Set(["completo e sem sujeira", "completo"]);
const STATUS_ABERTOS = ["NOVO", "AGUARDANDO_ANALISE", "AGUARDANDO_PROVAS", "EM_ANALISE", "ENCERRADO"];
const STATUS_ABERTOS_SEM_ENCERRADO = ["NOVO", "AGUARDANDO_ANALISE", "AGUARDANDO_PROVAS", "EM_ANALISE"];

async function aceitarML(id: string, H: any) {
  const novo = await fetch(`${ML}/marketplace/v2/claims/${id}/actions/return-review-ok`, { method: "POST", headers: H });
  if (novo.ok || novo.status !== 404) return { ok: novo.ok, status: novo.status, txt: novo.ok ? "" : await novo.text() };
  const ant = await fetch(`${ML}/post-purchase/v1/claims/${id}/actions/return-review-ok`, { method: "POST", headers: H });
  return { ok: ant.ok, status: ant.status, txt: ant.ok ? "" : await ant.text() };
}

// ---- Shopee ----
const SP_ID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970", SP_KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "", SP_HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function sp(metodo: "GET" | "POST", path: string, c: any, o: { params?: Record<string, string>; json?: any } = {}) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(SP_KEY, `${SP_ID}${path}${ts}${c.token}${c.shopId}`);
  const url = `${SP_HOST}${path}?${new URLSearchParams({ ...(o.params ?? {}), partner_id: SP_ID, timestamp: String(ts), access_token: c.token, shop_id: c.shopId, sign })}`;
  const r = await fetch(url, { method: metodo, headers: o.json ? { "Content-Type": "application/json" } : undefined, body: o.json ? JSON.stringify(o.json) : undefined, signal: AbortSignal.timeout(30_000) });
  const j: any = await r.json().catch(() => ({}));
  return { ok: r.ok && !j.error, status: r.status, j, erro: j.error ? `${j.error}: ${String(j.message ?? "").slice(0, 200)}` : (r.ok ? "" : `HTTP ${r.status}`) };
}
async function credSp(lojaId: string) {
  const ler = () => admin.from("credenciais_lojas").select("token_acesso, token_renovacao, expira_em, dados_extras").eq("loja_id", lojaId).maybeSingle();
  const { data: cred } = await ler();
  const shopId = String((cred?.dados_extras as any)?.shop_id ?? "");
  if (!cred || !shopId) return null;
  const valido = (x: any) => x?.expira_em && new Date(x.expira_em).getTime() - Date.now() > 300_000;
  if (valido(cred)) return { token: cred.token_acesso, shopId };
  if (!cred.token_renovacao) return null;
  const ts = Math.floor(Date.now() / 1000), path = "/api/v2/auth/access_token/get";
  const sign = await hmac(SP_KEY, `${SP_ID}${path}${ts}`);
  const r = await fetch(`${SP_HOST}${path}?` + new URLSearchParams({ partner_id: SP_ID, timestamp: String(ts), sign }), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: cred.token_renovacao, shop_id: Number(shopId), partner_id: Number(SP_ID) }) });
  const t: any = await r.json().catch(() => ({}));
  if (r.ok && !t.error && t.access_token) {
    await admin.from("credenciais_lojas").update({ token_acesso: t.access_token, token_renovacao: t.refresh_token ?? cred.token_renovacao, expira_em: new Date(Date.now() + Number(t.expire_in ?? 14400) * 1000).toISOString(), atualizado_em: new Date().toISOString() }).eq("loja_id", lojaId);
    return { token: t.access_token, shopId };
  }
  const { data: o } = await ler(); return valido(o) ? { token: o!.token_acesso, shopId } : null;
}

// Mesmas condições do ML para os 3 marketplaces: devolve o motivo do bloqueio ("" = pode aceitar).
async function avaliar(c: any) {
  const { data: rec } = await admin.from("devol_recebimentos").select("id, descricao_equipe, ligacao_aproximada, forcar_contestacao, dispensado_em").eq("caso_id", c.id).is("dispensado_em", null).order("criado_em", { ascending: false }).limit(1).maybeSingle();
  if (!rec) return "produto ainda não conferido pela equipe";
  const { data: rel } = await admin.from("devol_relatos").select("categoria, recomendacao, visao, alertas, recebimento_id").eq("caso_id", c.id).order("criado_em", { ascending: false }).limit(1).maybeSingle();
  if (!rel || rel.recebimento_id !== rec.id) return "Sandy ainda não analisou o lote";
  if (rec.ligacao_aproximada) return "ligação por aproximação";
  if (rec.forcar_contestacao) return "equipe pediu contestar";
  const itens = String(rec.descricao_equipe ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!itens.length || !itens.every((s) => OK_DESC.has(s))) return "conferência da equipe não é 'completo e sem sujeira'";
  const v: any = rel.visao ?? {};
  // v10: "produto-diferente" só passa quando a própria Sandy marca confere_pedido = confere e não contestar (rótulo trocado, ex.: kit "preto + branco").
  const categoriaOk = rel.categoria === "retorno-conforme" || (rel.categoria === "produto-diferente" && String(v.confere_pedido) === "confere");
  if (!categoriaOk || rel.recomendacao !== "nao_contestar") return "Sandy não indicou retorno conforme";
  if (String(v.confianca) !== "alta") return "confiança não é alta";
  // v9: só "nao_confere" bloqueia. "nao_da_para_confirmar" (não deu para ver os dois pés ou o tamanho na foto) não bloqueia: a equipe já conferiu o produto na mão.
  if (String(v.confere_pedido) === "nao_confere") return "a Sandy viu que o que voltou NÃO bate com o pedido";
  if (v.loja_enviou_errado === true || v.loja_enviou_errado === "true") return "loja enviou errado";
  // Alertas ignorados: os fixos abaixo mais os de devol_config.aceite_alertas_ignorados (palavras separadas por |), sem precisar publicar a função de novo.
  const { data: ig } = await admin.from("devol_config").select("valor").eq("chave", "aceite_alertas_ignorados").maybeSingle();
  const extras = String(ig?.valor ?? "").split("|").map((x) => x.trim().replace(/[.*+?^${}()\[\]\\]/g, "\\$&")).filter(Boolean);
  const reIgn = new RegExp(["tamanho", "acess[óo]rio", "detalhes internos", "etiqueta de tamanho", ...extras].join("|"), "i");
  const graves = (Array.isArray(rel.alertas) ? rel.alertas : []).map((x: any) => String(x)).filter((x: string) => !reIgn.test(x));
  if (graves.length) return "há alerta: " + graves[0].slice(0, 90);
  const { data: ja } = await admin.from("devol_eventos").select("id").eq("caso_id", c.id).in("tipo", ["contestacao_enviada", "devolucao_aceita", "contestacao_tentativa"]).gt("criado_em", new Date(Date.now() - 365 * 864e5).toISOString()).limit(1);
  if (ja?.length) return "já teve envio";
  return "";
}

Deno.serve(async (req) => {
  const { data: seg } = await admin.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || req.headers.get("x-lucro-token") !== seg.valor) return J({ ok: false, m: "não autorizado" }, 401);
  const corpo: any = await req.json().catch(() => ({}));
  const simular = corpo.simular === true;
  const so: string = String(corpo.marketplace ?? ""); // opcional: "mercado_livre" | "shopee" | "tiktok_shop"
  const { data: cf } = await admin.from("devol_config").select("chave, valor");
  const conf: Record<string, string> = {}; for (const x of cf ?? []) conf[x.chave] = String(x.valor ?? "");
  if (!simular) {
    if (conf.kill_switch === "true" || conf.envio_real !== "true") return J({ ok: false, m: "envio real desligado" }, 423);
  }
  const on = {
    mercado_livre: conf.aceite_auto_ativo === "true" && (!so || so === "mercado_livre"),
    shopee: (simular || conf.aceite_auto_shopee === "true") && (!so || so === "shopee"),
    tiktok_shop: (simular || conf.aceite_auto_tiktok === "true") && (!so || so === "tiktok_shop"),
  };
  if (!simular && !on.mercado_livre && !on.shopee && !on.tiktok_shop) return J({ ok: false, m: "aceite automático desligado" }, 423);
  const out: any[] = [];

  // ================= Mercado Livre (sem mudanças de regra) =================
  if (on.mercado_livre || (simular && (!so || so === "mercado_livre"))) {
    const { data: ma } = await admin.from("devol_motivos_ml").select("codigo").eq("cliente_arrependido", true).like("codigo", "PDD%");
    const MOTIVOS_ARREP = (ma ?? []).map((m: any) => m.codigo);
    const { data: lojas } = await admin.from("lojas").select("id").eq("marketplace", "mercado_livre");
    const lojaIds = (lojas ?? []).map((l: any) => l.id);
    const { data: casos } = MOTIVOS_ARREP.length ? await admin.from("devol_casos").select("id, loja_id, solicitacao_id, status, pedido, motivo_original, acoes_loja")
      .in("loja_id", lojaIds).is("arquivado_em", null).in("motivo_original", MOTIVOS_ARREP).in("status", STATUS_ABERTOS).contains("acoes_loja", ["return_review_ok"]).limit(200) : { data: [] as any[] };
    for (const c of casos ?? []) {
      const b = await avaliar(c);
      if (b) { if (!b.startsWith("produto ainda")) out.push({ mk: "ML", pedido: c.pedido, r: `não: ${b}` }); continue; }
      const tk = await tokenML(admin, c.loja_id); if (!tk) { out.push({ mk: "ML", pedido: c.pedido, r: "sem token" }); continue; }
      const H = { Authorization: `Bearer ${tk}`, Accept: "application/json" };
      const cl = await (await fetch(`${ML}/post-purchase/v1/claims/${c.solicitacao_id}`, { headers: H })).json().catch(() => ({}));
      if (!acoes(cl).includes("return_review_ok")) { out.push({ mk: "ML", pedido: c.pedido, r: "ML não oferece mais a ação" }); continue; }
      if (simular || !on.mercado_livre) { out.push({ mk: "ML", pedido: c.pedido, r: "aceitaria" }); continue; }
      await admin.from("devol_eventos").insert({ caso_id: c.id, tipo: "contestacao_tentativa", evento_chave: `aceite_auto_t:${c.id}:${Date.now()}`, dados: { acao: "aceitar", origem: "aceite_automatico" } });
      const r = await aceitarML(c.solicitacao_id, H);
      await admin.from("devol_eventos").insert({ caso_id: c.id, tipo: r.ok ? "devolucao_aceita" : "contestacao_erro", evento_chave: `aceite_auto:${c.id}:${Date.now()}`, dados: { acao: "aceitar", origem: "aceite_automatico", http: r.status, resposta: r.ok ? "ok" : r.txt.slice(0, 200) } });
      out.push({ mk: "ML", pedido: c.pedido, r: r.ok ? "aceito" : `erro ${r.status} ${r.txt.slice(0, 120)}` });
    }
  }

  // ================= Shopee e TikTok =================
  const { data: mf } = await admin.from("devol_motivos_frete").select("marketplace, codigo").eq("candidato_aceite_auto", true).eq("frete_vendedor", "nao");
  const motivosDe = (m: string) => (mf ?? []).filter((x: any) => x.marketplace === m).map((x: any) => x.codigo);

  if (on.shopee) {
    const motivos = motivosDe("shopee");
    const { data: lojas } = await admin.from("lojas").select("id").eq("marketplace", "shopee").eq("ativa", true);
    const { data: casos } = motivos.length ? await admin.from("devol_casos").select("id, loja_id, solicitacao_id, status, pedido, motivo_original")
      .in("loja_id", (lojas ?? []).map((l: any) => l.id)).is("arquivado_em", null).in("motivo_original", motivos).in("status", STATUS_ABERTOS).eq("tipo_origem", "PROCESSING").limit(100) : { data: [] as any[] };
    for (const c of casos ?? []) {
      const b = await avaliar(c);
      if (b) { if (!b.startsWith("produto ainda")) out.push({ mk: "Shopee", pedido: c.pedido, r: `não: ${b}` }); continue; }
      const cr = await credSp(c.loja_id); if (!cr) { out.push({ mk: "Shopee", pedido: c.pedido, r: "sem token" }); continue; }
      const d = await sp("GET", "/api/v2/returns/get_return_detail", cr, { params: { return_sn: String(c.solicitacao_id) } });
      const st = String(d.j?.response?.status ?? "");
      if (st !== "PROCESSING") { out.push({ mk: "Shopee", pedido: c.pedido, r: `Shopee mostra ${st || "?"}, não PROCESSING` }); continue; }
      if (simular) { out.push({ mk: "Shopee", pedido: c.pedido, r: "aceitaria" }); continue; }
      await admin.from("devol_eventos").insert({ caso_id: c.id, tipo: "contestacao_tentativa", evento_chave: `aceite_auto_t:${c.id}:${Date.now()}`, dados: { acao: "aceitar", origem: "aceite_automatico", marketplace: "shopee" } });
      const r = await sp("POST", "/api/v2/returns/confirm", cr, { json: { return_sn: String(c.solicitacao_id) } });
      const jaAceita = !r.ok && /RETURN_ACCEPTED/i.test(r.erro);
      await admin.from("devol_eventos").insert({ caso_id: c.id, tipo: (r.ok || jaAceita) ? "devolucao_aceita" : "contestacao_erro", evento_chave: `aceite_auto:${c.id}:${Date.now()}`, dados: { acao: "aceitar", origem: "aceite_automatico", marketplace: "shopee", http: r.status, resposta: (r.ok || jaAceita) ? (jaAceita ? "ja_aceita_no_marketplace" : "ok") : r.erro } });
      out.push({ mk: "Shopee", pedido: c.pedido, r: (r.ok || jaAceita) ? "aceito" : `erro ${r.erro.slice(0, 120)}` });
    }
  }

  if (on.tiktok_shop) {
    const motivos = motivosDe("tiktok_shop");
    const { data: lojas } = await admin.from("lojas").select("id").eq("marketplace", "tiktok_shop").eq("ativa", true);
    const { data: casos } = motivos.length ? await admin.from("devol_casos").select("id, loja_id, solicitacao_id, status, pedido, motivo_original, tipo_origem")
      .in("loja_id", (lojas ?? []).map((l: any) => l.id)).is("arquivado_em", null).in("motivo_original", motivos).in("status", STATUS_ABERTOS_SEM_ENCERRADO).eq("tipo_origem", "RETURN_AND_REFUND").limit(100) : { data: [] as any[] };
    for (const c of casos ?? []) {
      const b = await avaliar(c);
      if (b) { if (!b.startsWith("produto ainda")) out.push({ mk: "TikTok", pedido: c.pedido, r: `não: ${b}` }); continue; }
      if (simular) { out.push({ mk: "TikTok", pedido: c.pedido, r: "encerraria (sem recusa o TikTok aprova sozinho)" }); continue; }
      const { data: rel } = await admin.from("devol_relatos").select("id, motivo").eq("caso_id", c.id).order("criado_em", { ascending: false }).limit(1).maybeSingle();
      const { error: e1 } = await admin.from("devol_casos").update({ status: "ENCERRADO", bloqueio_envio: true }).eq("id", c.id).in("status", STATUS_ABERTOS_SEM_ENCERRADO);
      if (e1) { out.push({ mk: "TikTok", pedido: c.pedido, r: `erro ${e1.message.slice(0, 100)}` }); continue; }
      await admin.from("devol_eventos").insert({ caso_id: c.id, tipo: "decisao_usuario", evento_chave: `nao-contestar:${c.id}`, dados: { acao: "nao_contestar", origem: "aceite_automatico", marketplace: "tiktok_shop", relato: rel?.id ?? null, motivo: rel?.motivo ?? null, nota: "Nada foi enviado: no TikTok Shop, sem recusa a devolução é aprovada sozinha." } });
      out.push({ mk: "TikTok", pedido: c.pedido, r: "encerrado" });
    }
  }
  return J({ ok: true, simular, on, avaliados: out.length, out });
});
