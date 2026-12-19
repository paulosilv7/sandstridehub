// TESTE (somente leitura): para pedidos cancelados do Mercado Livre, consulta o envio e diz se a etiqueta chegou a ser impressa.
// Não grava nada. Quem pode chamar: admin logado.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const API = "https://api.mercadolibre.com";
const CLIENT_ID = Deno.env.get("ML_CLIENT_ID") ?? "7039466443806040";
const CLIENT_SECRET = Deno.env.get("ML_CLIENT_SECRET") ?? "";
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

async function tokenDaLoja(lojaId: string): Promise<string | null> {
  const ler = () => supabase.from("credenciais_lojas").select("token_acesso, token_renovacao, expira_em").eq("loja_id", lojaId).maybeSingle();
  const { data: cred } = await ler();
  if (!cred) return null;
  const valido = (c: any) => c?.expira_em && new Date(c.expira_em).getTime() - Date.now() > 60_000;
  if (valido(cred)) return cred.token_acesso;
  if (!cred.token_renovacao) return null;
  const r = await fetch(`${API}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ grant_type: "refresh_token", client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: cred.token_renovacao }) });
  const t: any = await r.json().catch(() => ({}));
  if (!r.ok) { const { data: outra } = await ler(); return valido(outra) ? outra!.token_acesso : null; }
  await supabase.from("credenciais_lojas").update({ token_acesso: t.access_token, token_renovacao: t.refresh_token ?? cred.token_renovacao, expira_em: new Date(Date.now() + (t.expires_in ?? 21600) * 1000).toISOString(), atualizado_em: new Date().toISOString() }).eq("loja_id", lojaId);
  return t.access_token;
}
async function ml(caminho: string, token: string): Promise<any> {
  const r = await fetch(`${API}${caminho}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "x-format-new": "true" } });
  const corpo: any = await r.json().catch(() => ({}));
  if (!r.ok) return { __erro: r.status, msg: JSON.stringify(corpo).slice(0, 120) };
  return corpo;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: u } = jwt ? await supabase.auth.getUser(jwt) : { data: null as any };
  if (!u?.user) return resp({ ok: false, erro: "login necessário" }, 403);
  const { data: eq } = await supabase.from("equipe").select("papel").eq("usuario_id", u.user.id).maybeSingle();
  if (eq?.papel !== "admin") return resp({ ok: false, erro: "somente admin" }, 403);
  const corpo: any = await req.json().catch(() => ({}));
  const lim = Math.min(Number(corpo.limite ?? 30), 60);
  const { data: peds } = await supabase.from("cancelados_conferencia").select("pedido_id, lucro_pedidos!inner(loja_id, pedido_externo, pago_em, dados, lojas!inner(marketplace))")
    .eq("lucro_pedidos.lojas.marketplace", "mercado_livre").order("detectado_em", { ascending: false }).limit(lim);
  const saida: any[] = [];
  const tokens = new Map<string, string | null>();
  for (const c of (peds ?? []) as any[]) {
    const p = c.lucro_pedidos; const envioId = p?.dados?.envio_id;
    if (!envioId) { saida.push({ pedido: p?.pedido_externo, sem_envio: true, logistica: p?.dados?.logistica ?? null }); continue; }
    if (!tokens.has(p.loja_id)) tokens.set(p.loja_id, await tokenDaLoja(p.loja_id));
    const tk = tokens.get(p.loja_id); if (!tk) { saida.push({ pedido: p.pedido_externo, erro: "sem token" }); continue; }
    const sh = await ml(`/shipments/${envioId}`, tk);
    const hist = await ml(`/shipments/${envioId}/history`, tk);
    const h = Array.isArray(hist) ? hist : (hist?.results ?? hist?.history ?? []);
    saida.push({
      pedido: p.pedido_externo, logistica: p?.dados?.logistica ?? null,
      status: sh.status ?? null, substatus: sh.substatus ?? null,
      date_first_printed: sh.date_first_printed ?? sh.status_history?.date_first_printed ?? null,
      erro_envio: sh.__erro ?? null,
      historico: Array.isArray(h) ? h.map((x: any) => `${x.status}/${x.substatus ?? ""}`) : null,
      chaves_status_history: Object.keys(sh.status_history ?? {}),
      tags: sh.tags ?? null,
    });
  }
  return resp({ ok: true, total: saida.length, itens: saida });
});
