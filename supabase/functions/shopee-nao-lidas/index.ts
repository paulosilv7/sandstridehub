// Diagnóstico somente leitura: lista as conversas NÃO LIDAS de cada loja Shopee e compara com o que está no banco.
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
  const saida: any[] = [], erros: string[] = [];
  const { data: lojas } = await supabase.from("lojas").select("id, apelido").eq("marketplace", "shopee").eq("ativa", true);
  for (const l of lojas ?? []) {
    const { data: c } = await supabase.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", l.id).maybeSingle();
    const shopId = String((c?.dados_extras as any)?.shop_id ?? "");
    if (!c || !shopId) { erros.push(`${l.apelido}: sem credenciais`); continue; }
    const caminho = "/api/v2/sellerchat/get_conversation_list";
    let cursor = "";
    for (let pagina = 0; pagina < 5; pagina++) {
      const ts = Math.floor(Date.now() / 1000);
      const sign = await hmac(SP_KEY, `${SP_PARTNER}${caminho}${ts}${c.token_acesso}${shopId}`);
      const q = new URLSearchParams({ direction: "older", type: "unread", page_size: "20", partner_id: SP_PARTNER, timestamp: String(ts), access_token: c.token_acesso, shop_id: shopId, sign });
      if (cursor) q.set("next_timestamp_nano", cursor);
      const r = await fetch(`${SP_HOST}${caminho}?${q}`);
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || j.error) { erros.push(`${l.apelido}: ${r.status} ${j.error ?? ""} ${String(j.message ?? "").slice(0, 100)}`); break; }
      const resp = j.response ?? j;
      for (const cv of resp.conversations ?? []) {
        const cid = String(cv.conversation_id);
        const { data: db } = await supabase.from("conversas").select("id, ultima_mensagem_de, aguardando_resposta, ultima_mensagem_em").eq("loja_id", l.id).eq("tipo", "chat").eq("id_externo", cid).maybeSingle();
        const t = Number(cv.last_message_timestamp);
        saida.push({
          loja: l.apelido, cliente: cv.to_name, nao_lidas: cv.unread_count, tipo_ultima: cv.latest_message_type,
          de_cliente: String(cv.latest_message_from_id) !== shopId,
          quando: new Date(t > 1e17 ? t / 1e6 : t > 1e12 ? t : t * 1000).toISOString(),
          texto: String(cv.latest_message_content?.text ?? "").slice(0, 60) || undefined,
          no_banco: !!db, banco_ultima_de: db?.ultima_mensagem_de ?? null, banco_pendente: db?.aguardando_resposta ?? null,
        });
      }
      const prox = resp.page_result?.next_cursor?.next_message_time_nano ?? resp.page_result?.next_cursor?.next_timestamp_nano;
      if (!resp.page_result?.more || !prox) break;
      cursor = String(prox);
    }
  }
  return new Response(JSON.stringify({ total: saida.length, erros, conversas: saida }), { headers: { "Content-Type": "application/json" } });
});
