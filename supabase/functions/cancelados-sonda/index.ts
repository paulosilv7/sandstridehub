// SONDA TEMPORÁRIA (somente leitura): status ao vivo do pedido e do envio no ML. Pode ser apagada.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const API = "https://api.mercadolibre.com";
const CLIENT_ID = Deno.env.get("ML_CLIENT_ID") ?? "7039466443806040";
const CLIENT_SECRET = Deno.env.get("ML_CLIENT_SECRET") ?? "";
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
async function tokenDaLoja(lojaId: string): Promise<string | null> {
  const { data: cred } = await supabase.from("credenciais_lojas").select("token_acesso, token_renovacao, expira_em").eq("loja_id", lojaId).maybeSingle();
  if (!cred) return null;
  if (cred.expira_em && new Date(cred.expira_em).getTime() - Date.now() > 60_000) return cred.token_acesso;
  const r = await fetch(`${API}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ grant_type: "refresh_token", client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: cred.token_renovacao }) });
  const t: any = await r.json().catch(() => ({}));
  if (!r.ok) return null;
  await supabase.from("credenciais_lojas").update({ token_acesso: t.access_token, token_renovacao: t.refresh_token ?? cred.token_renovacao, expira_em: new Date(Date.now() + (t.expires_in ?? 21600) * 1000).toISOString(), atualizado_em: new Date().toISOString() }).eq("loja_id", lojaId);
  return t.access_token;
}
Deno.serve(async (req) => {
  const chave = req.headers.get("x-lucro-token");
  if (!chave) return new Response("no", { status: 403 });
  const { data: okk } = await supabase.rpc("lucro_token_ok", { p: chave });
  if (okk !== true) return new Response("no", { status: 403 });
  const corpo: any = await req.json().catch(() => ({}));
  const out: any[] = [];
  for (const ped of (corpo.pedidos ?? []) as string[]) {
    const { data: p } = await supabase.from("lucro_pedidos").select("loja_id, dados, status").eq("pedido_externo", ped).limit(1).maybeSingle();
    const id = (p as any)?.dados?.envio_id; if (!p) { out.push({ ped, erro: "nao achei" }); continue; }
    const tk = await tokenDaLoja((p as any).loja_id); if (!tk) { out.push({ ped, erro: "sem token" }); continue; }
    const h = { Authorization: `Bearer ${tk}`, Accept: "application/json", "x-format-new": "true" };
    const o: any = await fetch(`${API}/orders/${ped}`, { headers: h }).then((r) => r.json()).catch(() => null);
    const s: any = id ? await fetch(`${API}/shipments/${id}`, { headers: h }).then((r) => r.json()).catch(() => null) : null;
    const hi: any = id ? await fetch(`${API}/shipments/${id}/history`, { headers: h }).then((r) => r.json()).catch(() => null) : null;
    const hh = Array.isArray(hi) ? hi : (hi?.results ?? hi?.history ?? []);
    out.push({ ped, nosso: (p as any).status, ord: o?.status, ord_det: o?.status_detail, ord_tags: o?.tags, envio: s?.status, sub: s?.substatus, hist: (hh as any[]).map((x) => `${x.status}/${x.substatus ?? ""}@${String(x.date ?? "").slice(5, 16)}`).join(" > ") });
  }
  return new Response(JSON.stringify({ out }), { headers: { "Content-Type": "application/json" } });
});
