// SONDA SOMENTE LEITURA: le pedidos no TikTok Shop para ver campos de envio (rts_time etc). Pode ser apagada.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const PADRAO = "6lo1ttda2b1bf";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
// body: { loja_id, pedidos: string[] (ate 50) }
Deno.serve(async (req) => {
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", p.loja_id).maybeSingle();
    if (!cred || new Date(cred.expira_em).getTime() - Date.now() < 120_000) return resp({ ok: false, erro: "token vencido" });
    const x = cred.dados_extras as any; const k = x?.app_key ?? PADRAO;
    const sec = Deno.env.get(`TIKTOK_SECRET_${k}`) ?? (k === PADRAO ? (Deno.env.get("TIKTOK_APP_SECRET") ?? "") : "");
    const caminho = "/order/202309/orders";
    const q: Record<string, string> = { app_key: k, timestamp: String(Math.floor(Date.now() / 1000)), shop_cipher: x.shop_cipher, ids: (p.pedidos ?? []).slice(0, 50).join(",") };
    q.sign = await hmac(sec, sec + caminho + Object.keys(q).sort().map((i) => i + q[i]).join("") + sec);
    const r = await fetch(`https://open-api.tiktokglobalshop.com${caminho}?${new URLSearchParams(q)}`, { headers: { "x-tts-access-token": cred.token_acesso, "Content-Type": "application/json" } });
    const j: any = await r.json().catch(() => ({}));
    const hora = (t: any) => t ? new Date(Number(t) * 1000).toISOString().slice(5, 16) : null;
    const out = (j.data?.orders ?? []).map((o: any) => ({ id: o.id, status: o.status, pago: hora(o.paid_time), rts: hora(o.rts_time), cancel: hora(o.cancel_time), coleta_ate: hora(o.collection_due_time), tracking: !!o.tracking_number, pacotes: (o.packages ?? []).length, quem_cancelou: o.cancellation_initiator, motivo: String(o.cancel_reason ?? "").slice(0, 40) }));
    return resp({ http: r.status, code: j.code, msg: j.message, n: out.length, out });
  } catch (e) { return resp({ ok: false, erro: String(e instanceof Error ? e.message : e).slice(0, 300) }); }
});
