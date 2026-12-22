// Diagnóstico temporário, SOMENTE LEITURA: procura devoluções da Shopee por pedido ou solicitação.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const PID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const KEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const HOST = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
async function hmac(k: string, m: string) {
  const c = await crypto.subtle.importKey("raw", new TextEncoder().encode(k), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", c, new TextEncoder().encode(m));
  return Array.from(new Uint8Array(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function chamar(path: string, token: string, shop: string, params: Record<string, string>) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmac(KEY, `${PID}${path}${ts}${token}${shop}`);
  const r = await fetch(`${HOST}${path}?${new URLSearchParams({ ...params, partner_id: PID, timestamp: String(ts), access_token: token, shop_id: shop, sign })}`);
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`${r.status} ${j.error ?? ""} ${String(j.message ?? "").slice(0, 120)}`);
  return j.response ?? j;
}
Deno.serve(async (req) => {
  const { data: seg } = await sb.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || req.headers.get("x-lucro-token") !== seg.valor) return new Response("não autorizado", { status: 401 });
  const corpo: any = await req.json().catch(() => ({}));
  const nomes: string[] = corpo.lojas ?? ["Creation Heaven"];
  const alvos: string[] = (corpo.pedidos ?? []).map((x: string) => x.toUpperCase());
  const out: any[] = [];
  for (const nome of nomes) {
    const { data: l } = await sb.from("lojas").select("id").eq("apelido", nome).eq("marketplace", "shopee").maybeSingle();
    const { data: c } = await sb.from("credenciais_lojas").select("token_acesso, dados_extras").eq("loja_id", l?.id).maybeSingle();
    const shop = String((c?.dados_extras as any)?.shop_id ?? "");
    if (!c?.token_acesso || !shop) { out.push({ loja: nome, erro: "sem credencial" }); continue; }
    const agora = Math.floor(Date.now() / 1000);
    let total = 0;
    const achados: any[] = [];
    const erros: string[] = [];
    for (let j = 0; j < 4; j++) {
      const fim = agora - j * 15 * 86400, ini = fim - 15 * 86400 + 60;
      for (let pag = 0; pag < 20; pag++) {
        let d: any;
        try { d = await chamar("/api/v2/returns/get_return_list", c.token_acesso, shop, { page_no: String(pag), page_size: "50", update_time_from: String(ini), update_time_to: String(fim) }); } catch (e) { erros.push((e as Error).message); break; }
        const lista: any[] = d?.return ?? d?.returns ?? [];
        total += lista.length;
        for (const r of lista) if (alvos.includes(String(r.order_sn).toUpperCase()) || alvos.includes(String(r.return_sn).toUpperCase())) achados.push({ return_sn: r.return_sn, order_sn: r.order_sn, status: r.status, create: r.create_time, update: r.update_time });
        if (!d?.more || !lista.length) break;
      }
    }
    out.push({ loja: nome, total_na_lista: total, achados, erros: erros.slice(0, 3) });
  }
  return new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json" } });
});
