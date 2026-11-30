// Envia um texto já escrito (revisado por uma pessoa/Claude) a uma conversa, como Sandy, pelo mesmo caminho da equipe.
// Corpo: {conversa_id, texto}. Cabeçalho x-lucro-token. Não envia link/contato nem em conversa bloqueada.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_BASE = Deno.env.get("SUPABASE_URL")!;
const CHAVE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const supabase = createClient(URL_BASE, CHAVE, { auth: { persistSession: false, autoRefreshToken: false } });
const RESPONDER: Record<string, string> = { mercado_livre: "ml-responder", shopee: "shopee-responder", tiktok_shop: "tiktok-responder" };
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function jwtSandy(): Promise<string> {
  const { data: c } = await supabase.from("configuracoes").select("valor").eq("chave", "sandy_usuario_id").maybeSingle();
  if (!c?.valor) throw new Error("usuário da Sandy não configurado");
  const { data: u } = await supabase.auth.admin.getUserById(c.valor);
  const email = u?.user?.email;
  if (!email) throw new Error("usuário da Sandy sem e-mail");
  let ultimo = "";
  // Dois envios ao mesmo tempo invalidam o link um do outro: tenta de novo com intervalo aleatório.
  for (let i = 0; i < 5; i++) {
    const { data: l, error: e1 } = await supabase.auth.admin.generateLink({ type: "magiclink", email });
    if (!e1 && l?.properties?.hashed_token) {
      const outro = createClient(URL_BASE, CHAVE, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: s, error: e2 } = await outro.auth.verifyOtp({ token_hash: l.properties.hashed_token, type: "magiclink" });
      if (!e2 && s?.session?.access_token) return s.session.access_token;
      ultimo = e2?.message ?? "sem sessão";
    } else ultimo = e1?.message ?? "sem link";
    await dormir(1500 + Math.random() * 4000);
  }
  throw new Error(`sessão: ${ultimo}`);
}

Deno.serve(async (req) => {
  const { data: seg } = await supabase.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || (req.headers.get("x-lucro-token") ?? "") !== seg.valor) return new Response("não autorizado", { status: 401 });
  const j = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
  const corpo: any = await req.json().catch(() => ({}));
  const id = String(corpo.conversa_id ?? ""), texto = String(corpo.texto ?? "").trim();
  if (!id || !texto) return j({ ok: false, erro: "conversa_id e texto obrigatórios" }, 400);
  if (texto.length > 700 || /https?:\/\/|www\.|@\w|\b\d{8,}\b|whats/i.test(texto)) return j({ ok: false, erro: "texto com contato/link ou longo demais" }, 400);
  try {
    await dormir(Math.random() * 12_000);
    const { data: conv } = await supabase.from("conversas").select("id, bloqueada, situacao, atendente_id, lojas(marketplace)").eq("id", id).maybeSingle();
    if (!conv) return j({ ok: false, erro: "conversa não encontrada" }, 404);
    const loja: any = Array.isArray(conv.lojas) ? conv.lojas[0] : conv.lojas;
    const rota = RESPONDER[loja?.marketplace];
    if (!rota) return j({ ok: false, erro: "marketplace sem envio" });
    if (conv.bloqueada) return j({ ok: false, erro: "conversa bloqueada" });
    const sandy = (await supabase.from("configuracoes").select("valor").eq("chave", "sandy_usuario_id").maybeSingle()).data?.valor;
    if (conv.atendente_id && conv.atendente_id !== sandy) await supabase.from("conversas").update({ atendente_id: null }).eq("id", id);
    await supabase.from("conversas").update({ atendida_por_ia: false }).eq("id", id);
    const jwt = await jwtSandy();
    const r = await fetch(`${URL_BASE}/functions/v1/${rota}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}`, apikey: CHAVE }, body: JSON.stringify({ conversa_id: id, texto }) });
    const out: any = await r.json().catch(() => ({}));
    if (!r.ok || out.ok === false) return j({ ok: false, erro: String(out.erro ?? r.status).slice(0, 300) });
    if (out.mensagem_id) await supabase.from("mensagens").update({ enviada_por_ia: true, enviada_por: null }).eq("id", out.mensagem_id);
    await supabase.from("conversas").update({ atendente_id: null, atendida_por_ia: true, escalada_motivo: null }).eq("id", id);
    await supabase.from("sandy_registros").insert({ conversa_id: id, decisao: "respondeu", motivo: "[manual] resposta revisada e enviada a pedido do Paulo", resposta: texto.slice(0, 1500), modelo: "claude" });
    return j({ ok: true });
  } catch (e) { return j({ ok: false, erro: e instanceof Error ? e.message : String(e) }); }
});
