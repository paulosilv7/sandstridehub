// Lucro Ao Vivo: alerta urgente de preço errado / venda com prejuízo (Mercado Livre).
// A cada rodada (minutos 03, 08, 13... logo depois da sincronização de pedidos) procura anúncios com 5+ vendas na última hora dando prejuízo
// ou 3+ vendas com preço mais de 15% abaixo do normal (mediana dos 7 dias anteriores). Para cada um novo:
//   1) grava o alerta, 2) PAUSA o anúncio na hora (se configuracoes.lucro_alerta_pausa_auto = 'sim' e o preço não foi marcado como intencional),
//   3) avisa no aparelho (push urgente) e no grupo do Telegram.
// Preço intencional: tabela lucro_preco_intencional (RPC lucro_preco_intencional_marcar) faz o detector ignorar o anúncio por um tempo.
// Ações com login (tela do Lucro ao vivo): {acao:'reativar', alerta_id, intencional?:bool, horas?:number} reativa o anúncio e, se intencional, marca o preço.
// Chamada por: agendador do banco (x-lucro-token) ou pessoa com acesso ao Lucro (login).
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";

const ML_API = "https://api.mercadolibre.com";
const CLIENT_ID = Deno.env.get("ML_CLIENT_ID") ?? "7039466443806040";
const CLIENT_SECRET = Deno.env.get("ML_CLIENT_SECRET") ?? "";
const TG = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const SITE = "https://sandstridehub.vercel.app";
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-lucro-token", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const brl = (n: number) => "R$ " + Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (t: string) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function diag(m: string) {
  console.error("lucro-alerta-preco", m);
  try { await supabase.from("diagnosticos").insert({ origem: "lucro-alerta-preco", mensagem: m.slice(0, 1500) }); } catch (_) { /* ignora */ }
}

const valido = (c: any) => !!c?.expira_em && new Date(c.expira_em).getTime() - Date.now() > 60_000;
async function tokenML(lojaId: string): Promise<string | null> {
  const ler = () => supabase.from("credenciais_lojas").select("token_acesso, token_renovacao, expira_em").eq("loja_id", lojaId).maybeSingle();
  const { data: c } = await ler();
  if (valido(c)) return c!.token_acesso;
  if (!c?.token_renovacao) return null;
  const r = await fetch(`${ML_API}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: c.token_renovacao }) });
  const t: any = await r.json().catch(() => ({}));
  if (r.ok) {
    await supabase.from("credenciais_lojas").update({ token_acesso: t.access_token, token_renovacao: t.refresh_token ?? c.token_renovacao,
      expira_em: new Date(Date.now() + (t.expires_in ?? 21600) * 1000).toISOString(), atualizado_em: new Date().toISOString() }).eq("loja_id", lojaId);
    return t.access_token;
  }
  const { data: o } = await ler();
  return valido(o) ? o!.token_acesso : null;
}

// muda o status do anúncio (paused | active). Devolve texto de erro ou null.
async function mudarStatus(lojaId: string, anuncio: string, status: "paused" | "active"): Promise<string | null> {
  const tk = await tokenML(lojaId);
  if (!tk) return "sem token do Mercado Livre para esta loja";
  const r = await fetch(`${ML_API}/items/${anuncio}`, { method: "PUT", headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) return `ML ${r.status}: ${String(j?.message ?? j?.error ?? "").slice(0, 160)}`;
  return j.status === status ? null : `o ML respondeu status "${j.status}"`;
}
async function statusAnuncio(lojaId: string, anuncio: string): Promise<string | null> {
  const tk = await tokenML(lojaId);
  if (!tk) return null;
  const r = await fetch(`${ML_API}/items/${anuncio}?attributes=status`, { headers: { Authorization: `Bearer ${tk}` } });
  const j: any = await r.json().catch(() => ({}));
  return r.ok ? String(j.status ?? "") : null;
}

async function telegram(texto: string) {
  if (!TG) return;
  const { data } = await supabase.from("configuracoes").select("valor").eq("chave", "telegram_chat_id").maybeSingle();
  if (!data?.valor) return;
  const r = await fetch(`https://api.telegram.org/bot${TG}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: data.valor, text: texto, parse_mode: "HTML", disable_web_page_preview: true }), signal: AbortSignal.timeout(15_000) });
  if (!r.ok) await diag(`telegram falhou: ${r.status}`);
}
async function push(titulo: string, corpo: string, tag: string) {
  const { data: seg } = await supabase.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  await fetch("https://imlgfmaqmzfonvbmlwpd.supabase.co/functions/v1/push-enviar", { method: "POST",
    headers: { "Content-Type": "application/json", "x-lucro-token": seg?.valor ?? "" }, body: JSON.stringify({ tipo: "urgente", titulo, corpo, url: SITE + "/lucro/", tag }) });
}

async function varrer(simular: boolean) {
  const { data: cands, error } = await supabase.rpc("lucro_prejuizo_candidatos");
  if (error) throw new Error(error.message);
  const { data: cfg } = await supabase.from("configuracoes").select("valor").eq("chave", "lucro_alerta_pausa_auto").maybeSingle();
  const pausar = String(cfg?.valor ?? "nao") === "sim" && !simular;
  const { data: lojas } = await supabase.from("lojas").select("id, apelido");
  const nome = new Map((lojas ?? []).map((l: any) => [l.id, l.apelido]));
  const saida: any[] = [];
  for (const c of (cands ?? []) as any[]) {
    const { data: int } = await supabase.from("lucro_preco_intencional").select("id").eq("loja_id", c.loja_id).eq("anuncio_id", c.anuncio_id).gt("ate", new Date().toISOString()).limit(1);
    if (int?.length) { saida.push({ anuncio: c.anuncio_id, ignorado: "preço intencional" }); continue; }
    // já alertado nas últimas 6 horas (ou reativado depois de pausado): não repete
    const { data: rec } = await supabase.from("lucro_alertas").select("id").eq("loja_id", c.loja_id).eq("anuncio_id", c.anuncio_id).gt("criado_em", new Date(Date.now() - 6 * 3600_000).toISOString()).limit(1);
    if (rec?.length) { saida.push({ anuncio: c.anuncio_id, ignorado: "já alertado" }); continue; }
    if (simular) { saida.push({ anuncio: c.anuncio_id, loja: nome.get(c.loja_id), pedidos: c.pedidos, preco: c.preco_medio, normal: c.preco_normal, lucro_medio: c.lucro_medio, criterio: c.criterio, simulacao: true }); continue; }

    const { data: al, error: ea } = await supabase.from("lucro_alertas").insert({ loja_id: c.loja_id, anuncio_id: c.anuncio_id, titulo: c.titulo, produto: c.produto, pedidos: c.pedidos,
      preco_medio: c.preco_medio, preco_normal: c.preco_normal, lucro_medio: c.lucro_medio, lucro_total: c.lucro_total, criterio: c.criterio }).select("id").single();
    if (ea || !al) { await diag(`não gravou alerta ${c.anuncio_id}: ${ea?.message}`); continue; }

    let situacao = "Pausa automática desligada: o anúncio continua no ar.", status = "aberto", erro: string | null = null;
    if (pausar) {
      const atual = await statusAnuncio(c.loja_id, c.anuncio_id);
      if (atual === "paused") { situacao = "O anúncio já estava pausado."; status = "pausado"; }
      else {
        erro = await mudarStatus(c.loja_id, c.anuncio_id, "paused");
        if (erro) { situacao = `NÃO consegui pausar (${erro}). Pause o anúncio manualmente.`; status = "erro"; }
        else { situacao = "Anúncio PAUSADO por mim."; status = "pausado"; }
      }
    }
    await supabase.from("lucro_alertas").update({ status, erro, pausado_em: status === "pausado" ? new Date().toISOString() : null }).eq("id", al.id);

    const loja = nome.get(c.loja_id) ?? "";
    const prod = c.produto ?? String(c.titulo ?? "").slice(0, 50) ?? c.anuncio_id;
    const normal = c.preco_normal ? ` (normal ${brl(c.preco_normal)})` : "";
    const resultado = c.lucro_medio < 0 ? `prejuízo de ${brl(-c.lucro_medio)} por pedido` : `lucro de só ${brl(c.lucro_medio)} por pedido`;
    const estado = status === "pausado" ? "Anúncio pausado." : status === "erro" ? "Não consegui pausar: pause o anúncio no Mercado Livre." : "Anúncio ainda no ar.";
    await push(`Preço errado? ${loja}`, `${prod}: ${c.pedidos} vendas a ${brl(c.preco_medio)}${normal}, ${resultado}. ${estado}`, "alerta-preco-" + c.anuncio_id);
    const linhaEstado = status === "pausado" ? "⏸ <b>Anúncio pausado por mim.</b>" : status === "erro" ? `⚠️ <b>Não consegui pausar</b> (${esc(erro ?? "")}). Pause o anúncio no Mercado Livre.` : "▶️ O anúncio continua no ar.";
    await telegram(`🚨 <b>Preço errado? ${esc(loja)}</b>\n\n<b>${esc(prod)}</b> · anúncio ${esc(c.anuncio_id)}\n• Vendas na última hora: ${c.pedidos}\n• Preço: ${brl(c.preco_medio)}${esc(normal)}\n• Resultado: ${esc(resultado)}\n\n${linhaEstado}\n\nSe o preço é de propósito, abra o <a href="${SITE}/lucro/">Lucro ao vivo</a> e toque em "Foi de propósito".`);
    saida.push({ anuncio: c.anuncio_id, loja, status, erro });
  }
  return saida;
}

async function autorizadoLogin(req: Request): Promise<string | null> {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data: u, error } = await supabase.auth.getUser(jwt);
  if (error || !u?.user) return null;
  const { data: eq } = await supabase.from("equipe").select("papel").eq("usuario_id", u.user.id).maybeSingle();
  if (eq?.papel === "admin") return u.user.id;
  const { data: ac } = await supabase.from("acessos_apps").select("app").eq("usuario_id", u.user.id).eq("app", "lucro").maybeSingle();
  return ac ? u.user.id : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const corpo: any = await req.json().catch(() => ({}));
    const chave = req.headers.get("x-lucro-token");
    if (chave) {
      const { data } = await supabase.rpc("lucro_token_ok", { p: chave });
      if (data !== true) return resp({ ok: false, erro: "Sem acesso." }, 403);
      if (corpo.teste === true) {
        const prod = "AIRMAX (TESTE)", normal = " (normal R$ 129,90)", resultado = "prejuízo de R$ 12,40 por pedido";
        await push("TESTE · Preço errado? Sandstride I", `${prod}: 6 vendas a ${brl(56.99)}${normal}, ${resultado}. Anúncio pausado.`, "alerta-preco-teste");
        await telegram(`🚨 <b>Preço errado? Sandstride I</b> <i>(mensagem de teste)</i>\n\n<b>${esc(prod)}</b> · anúncio MLB0000000000\n• Vendas na última hora: 6\n• Preço: ${brl(56.99)}${esc(normal)}\n• Resultado: ${esc(resultado)}\n\n⏸ <b>Anúncio pausado por mim.</b>\n\nSe o preço é de propósito, abra o <a href="${SITE}/lucro/">Lucro ao vivo</a> e toque em "Foi de propósito".`);
        return resp({ ok: true, teste: true });
      }
      return resp({ ok: true, alertas: await varrer(corpo.simular === true) });
    }
    const uid = await autorizadoLogin(req);
    if (!uid) return resp({ ok: false, erro: "Sem acesso ao Lucro Ao Vivo." }, 403);
    if (corpo.acao === "reativar") {
      const { data: al } = await supabase.from("lucro_alertas").select("*").eq("id", String(corpo.alerta_id ?? "")).maybeSingle();
      if (!al) return resp({ ok: false, erro: "Alerta não encontrado." }, 404);
      let erro: string | null = null;
      if (al.status === "pausado" || al.status === "erro") erro = await mudarStatus(al.loja_id, al.anuncio_id, "active");
      if (erro) return resp({ ok: false, erro: `Não consegui reativar: ${erro}` }, 502);
      const intencional = corpo.intencional !== false;
      if (intencional) await supabase.from("lucro_preco_intencional").insert({ loja_id: al.loja_id, anuncio_id: al.anuncio_id, ate: new Date(Date.now() + Math.min(Number(corpo.horas ?? 24), 720) * 3600_000).toISOString(), motivo: "marcado no alerta", criado_por: uid });
      await supabase.from("lucro_alertas").update({ status: intencional ? "intencional" : "reativado", resolvido_em: new Date().toISOString(), resolvido_por: uid }).eq("id", al.id);
      return resp({ ok: true });
    }
    if (corpo.acao === "pausar") {
      const { data: al } = await supabase.from("lucro_alertas").select("*").eq("id", String(corpo.alerta_id ?? "")).maybeSingle();
      if (!al) return resp({ ok: false, erro: "Alerta não encontrado." }, 404);
      const erro = await mudarStatus(al.loja_id, al.anuncio_id, "paused");
      if (erro) return resp({ ok: false, erro: `Não consegui pausar: ${erro}` }, 502);
      await supabase.from("lucro_alertas").update({ status: "pausado", erro: null, pausado_em: new Date().toISOString() }).eq("id", al.id);
      return resp({ ok: true });
    }
    if (corpo.acao === "intencional") {
      const { data: al } = await supabase.from("lucro_alertas").select("*").eq("id", String(corpo.alerta_id ?? "")).maybeSingle();
      if (!al) return resp({ ok: false, erro: "Alerta não encontrado." }, 404);
      await supabase.from("lucro_preco_intencional").insert({ loja_id: al.loja_id, anuncio_id: al.anuncio_id, ate: new Date(Date.now() + Math.min(Number(corpo.horas ?? 24), 720) * 3600_000).toISOString(), motivo: "marcado no alerta", criado_por: uid });
      await supabase.from("lucro_alertas").update({ status: "intencional", resolvido_em: new Date().toISOString(), resolvido_por: uid }).eq("id", al.id);
      return resp({ ok: true });
    }
    if (corpo.acao === "manter") {
      await supabase.from("lucro_alertas").update({ resolvido_em: new Date().toISOString(), resolvido_por: uid }).eq("id", String(corpo.alerta_id ?? ""));
      return resp({ ok: true });
    }
    return resp({ ok: false, erro: "Ação desconhecida." }, 400);
  } catch (e) { await diag(`erro: ${(e as Error).message}`); return resp({ ok: false, erro: "Falha inesperada." }, 500); }
});
