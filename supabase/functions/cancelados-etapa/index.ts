// Cancelados: descobre em que etapa o envio estava quando o pedido cancelou (somente leitura no Mercado Livre).
// Usa o histórico do envio (/shipments/{id}/history):
//   ready_to_ship/printed no histórico = etiqueta chegou a ser impressa (impresso);
//   coleta/postagem/em trânsito = o pacote já saiu (postado);
//   delivered/returned = foi entregue e depois o pedido virou cancelado (entregue: caso de devolução, não de abater nota).
// Shopee e TikTok não informam isso: ficam como sem_dado.
// Quem pode chamar: chave interna do agendador (x-lucro-token) ou admin logado.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const API = "https://api.mercadolibre.com";
const CLIENT_ID = Deno.env.get("ML_CLIENT_ID") ?? "7039466443806040";
const CLIENT_SECRET = Deno.env.get("ML_CLIENT_SECRET") ?? "";
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-lucro-token", "Access-Control-Allow-Methods": "POST, OPTIONS" };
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

async function autorizado(req: Request): Promise<boolean> {
  const chave = req.headers.get("x-lucro-token");
  if (chave) { const { data } = await supabase.rpc("lucro_token_ok", { p: chave }); return data === true; }
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return false;
  const { data: u, error } = await supabase.auth.getUser(jwt);
  if (error || !u?.user) return false;
  const { data: eq } = await supabase.from("equipe").select("papel").eq("usuario_id", u.user.id).maybeSingle();
  return eq?.papel === "admin";
}

const POSTADO_SUB = ["dropped_off", "picked_up", "in_hub", "in_packing_list", "out_for_delivery"];
function classifica(h: any[]): { etapa: string; impressoEm: string | null } {
  let impressoEm: string | null = null, postado = false, entregue = false;
  for (const x of h) {
    const st = String(x?.status ?? ""), sb = String(x?.substatus ?? "");
    if (st === "ready_to_ship" && sb === "printed" && !impressoEm) impressoEm = x?.date ?? null;
    if (["delivered", "returned"].includes(st)) entregue = true;
    if (["shipped", "not_delivered"].includes(st) || (st === "ready_to_ship" && POSTADO_SUB.includes(sb))) postado = true;
  }
  if (entregue) return { etapa: "entregue", impressoEm };
  if (postado) return { etapa: "postado", impressoEm };
  if (impressoEm) return { etapa: "impresso", impressoEm };
  return { etapa: "nao_impresso", impressoEm: null };
}

async function trabalhar(limite: number) {
  const { data: pend } = await supabase.from("cancelados_conferencia")
    .select("pedido_id, lucro_pedidos!inner(loja_id, pedido_externo, dados, lojas!inner(marketplace))")
    .is("etapa", null).order("detectado_em", { ascending: false }).limit(limite);
  const lista = (pend ?? []) as any[];
  let ok = 0, falhas = 0, semDado = 0;
  const tokens = new Map<string, string | null>();
  const fila = [...lista];
  async function um(c: any) {
    const p = c.lucro_pedidos; const mk = p?.lojas?.marketplace;
    const marca = async (etapa: string, impressoEm: string | null) => {
      await supabase.from("cancelados_conferencia").update({ etapa, impresso_em: impressoEm, etapa_conferida_em: new Date().toISOString() }).eq("pedido_id", c.pedido_id);
    };
    if (mk !== "mercado_livre") { await marca("sem_dado", null); semDado++; return; }
    const envioId = p?.dados?.envio_id;
    if (!envioId) { await marca("nao_impresso", null); ok++; return; }
    if (!tokens.has(p.loja_id)) tokens.set(p.loja_id, await tokenDaLoja(p.loja_id));
    const tk = tokens.get(p.loja_id);
    if (!tk) { falhas++; return; }
    const r = await fetch(`${API}/shipments/${envioId}/history`, { headers: { Authorization: `Bearer ${tk}`, Accept: "application/json", "x-format-new": "true" } });
    const corpo: any = await r.json().catch(() => null);
    if (!r.ok) { if (r.status === 404) { await marca("nao_impresso", null); ok++; } else falhas++; return; }
    const h = Array.isArray(corpo) ? corpo : (corpo?.results ?? corpo?.history ?? []);
    if (!Array.isArray(h) || !h.length) { falhas++; return; }
    const c2 = classifica(h);
    await marca(c2.etapa, c2.impressoEm); ok++;
  }
  await Promise.all(Array.from({ length: 4 }, async () => { while (fila.length) { const c = fila.shift(); try { await um(c); } catch { falhas++; } } }));
  return { lidos: lista.length, ok, sem_dado: semDado, falhas };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  if (!(await autorizado(req))) return resp({ ok: false, erro: "Sem acesso." }, 403);
  try {
    const corpo: any = await req.json().catch(() => ({}));
    const limite = Math.min(Math.max(Number(corpo.limite ?? 60), 1), 150);
    return resp({ ok: true, ...(await trabalhar(limite)) });
  } catch (e) { console.error("cancelados-etapa", (e as Error).message); return resp({ ok: false, erro: "Falha inesperada." }, 500); }
});
