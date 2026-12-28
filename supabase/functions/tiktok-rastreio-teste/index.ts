// Teste somente leitura: acha pedidos TikTok pelo numero de rastreio impresso na etiqueta.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const TT_PADRAO = "6lo1ttda2b1bf";
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
Deno.serve(async (req) => {
  const chave = req.headers.get("x-lucro-token");
  if (!chave) return resp({ erro: "sem acesso" }, 403);
  const { data: ok } = await supabase.rpc("lucro_token_ok", { p: chave });
  if (ok !== true) return resp({ erro: "sem acesso" }, 403);
  const corpo: any = await req.json().catch(() => ({}));
  const alvo: string[] = (corpo.rastreios ?? []).map(String);
  const { data: lojas } = await supabase.from("lojas").select("id,apelido").eq("marketplace", "tiktok_shop");
  const desde = new Date(Date.now() - 12 * 864e5).toISOString();
  const achados: any[] = []; let lidos = 0; const diag: any[] = [];
  for (const l of lojas ?? []) {
    const { data: cred } = await supabase.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", l.id).maybeSingle();
    const x: any = cred?.dados_extras; const k = x?.app_key ?? TT_PADRAO;
    const sec = Deno.env.get(`TIKTOK_SECRET_${k}`) ?? (k === TT_PADRAO ? (Deno.env.get("TIKTOK_APP_SECRET") ?? "") : "");
    if (!cred || !sec || !x?.shop_cipher) { diag.push({ loja: l.apelido, erro: "sem credencial" }); continue; }
    const { data: peds } = await supabase.from("lucro_pedidos").select("pedido_externo").eq("loja_id", l.id).gt("pago_em", desde);
    const ids = (peds ?? []).map((p: any) => String(p.pedido_externo));
    for (let i = 0; i < ids.length; i += 50) {
      const parte = ids.slice(i, i + 50);
      const caminho = "/order/202309/orders";
      const q: Record<string, string> = { app_key: k, timestamp: String(Math.floor(Date.now() / 1000)), shop_cipher: x.shop_cipher, ids: parte.join(",") };
      q.sign = await hmac(sec, sec + caminho + Object.keys(q).sort().map((i2) => i2 + q[i2]).join("") + sec);
      const r = await fetch(`https://open-api.tiktokglobalshop.com${caminho}?${new URLSearchParams(q)}`, { headers: { "x-tts-access-token": cred.token_acesso, "Content-Type": "application/json" } });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || (j.code ?? 0) !== 0) { diag.push({ loja: l.apelido, http: r.status, code: j.code }); continue; }
      for (const o of j.data?.orders ?? []) {
        lidos++;
        const trk = String(o.tracking_number ?? "");
        const pk = (o.packages ?? []).map((p: any) => String(p.id ?? ""));
        const hit = alvo.find((a) => a === trk || a === String(o.id) || pk.includes(a) || String(o.order_number ?? "") === a);
        if (hit) achados.push({ etiqueta: hit, pedido: String(o.id), loja: l.apelido, campo: hit === trk ? "tracking_number" : (pk.includes(hit) ? "package" : "outro") });
      }
    }
  }
  return resp({ lidos, achados, diag, amostra_chaves: null });
});
