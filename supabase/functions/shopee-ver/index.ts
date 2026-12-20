// Diagnóstico temporário, somente leitura: mostra as últimas mensagens brutas de conversas da Shopee.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const SP_PARTNER = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const SP_KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const SP_HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
Deno.serve(async (req) => {
  const { data: seg } = await supabase.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || req.headers.get("x-lucro-token") !== seg.valor) return new Response("não autorizado", { status: 401 });
  const corpo: any = await req.json().catch(() => ({}));
  const saida: any[] = [];
  for (const it of corpo.conversas ?? []) {
    const { data: l } = await supabase.from("lojas").select("id").eq("apelido", it.loja).eq("marketplace", "shopee").maybeSingle();
    const { data: c } = await supabase.from("credenciais_lojas").select("token_acesso, dados_extras").eq("loja_id", l?.id).maybeSingle();
    const shopId = String((c?.dados_extras as any)?.shop_id ?? "");
    const caminho = "/api/v2/sellerchat/get_message";
    const ts = Math.floor(Date.now() / 1000);
    const sign = await hmac(SP_KEY, `${SP_PARTNER}${caminho}${ts}${c!.token_acesso}${shopId}`);
    const q = new URLSearchParams({ conversation_id: String(it.id), page_size: "8", partner_id: SP_PARTNER, timestamp: String(ts), access_token: c!.token_acesso, shop_id: shopId, sign });
    const r = await fetch(`${SP_HOST}${caminho}?${q}`);
    const j: any = await r.json().catch(() => ({}));
    const msgs = (j.response?.messages ?? []).map((m: any) => ({ tipo: m.message_type, de_loja: String(m.from_id) === shopId, quando: m.created_timestamp, conteudo: JSON.stringify(m.content).slice(0, 260) }));
    saida.push({ loja: it.loja, id: it.id, erro: j.error ? `${j.error} ${j.message ?? ""}` : undefined, msgs });
  }
  return new Response(JSON.stringify(saida), { headers: { "Content-Type": "application/json" } });
});
