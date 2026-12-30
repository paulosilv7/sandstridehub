// Recebe do leitor de etiquetas (PC do WAHA) os pedidos do PDF do grupo Pechincha Livre e grava no caderno.
// Autenticação: HMAC-SHA512 do corpo (X-Webhook-Hmac) com WAHA_HMAC_KEY. Implantar com verify_jwt=false.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const TT_PADRAO = "6lo1ttda2b1bf";
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function hmac(alg: string, chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: alg }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// A etiqueta do TikTok traz o rastreio, não o nº do pedido: procura nos pedidos recentes.
async function ligarTiktok(rastreios: string[]) {
  const alvo = new Set(rastreios);
  const { data: jaTem } = await supabase.from("fabrica_tiktok_rastreio").select("rastreio").in("rastreio", rastreios);
  for (const j of jaTem ?? []) alvo.delete(String((j as any).rastreio));
  if (!alvo.size) return;
  const { data: lojas } = await supabase.from("lojas").select("id,apelido").eq("marketplace", "tiktok_shop");
  const desde = new Date(Date.now() - 12 * 864e5).toISOString();
  const achados: any[] = [];
  for (const l of lojas ?? []) {
    const { data: cred } = await supabase.from("credenciais_lojas").select("token_acesso, dados_extras").eq("loja_id", l.id).maybeSingle();
    const x: any = cred?.dados_extras; const k = x?.app_key ?? TT_PADRAO;
    const sec = Deno.env.get(`TIKTOK_SECRET_${k}`) ?? (k === TT_PADRAO ? (Deno.env.get("TIKTOK_APP_SECRET") ?? "") : "");
    if (!cred || !sec || !x?.shop_cipher) continue;
    const ids: string[] = [];
    for (let off = 0; ; off += 1000) {
      const { data: peds } = await supabase.from("lucro_pedidos").select("pedido_externo").eq("loja_id", l.id).gt("pago_em", desde).order("pago_em", { ascending: false }).range(off, off + 999);
      for (const p of peds ?? []) ids.push(String((p as any).pedido_externo));
      if ((peds?.length ?? 0) < 1000) break;
    }
    for (let i = 0; i < ids.length && alvo.size > 0; i += 50) {
      const caminho = "/order/202309/orders";
      const q: Record<string, string> = { app_key: k, timestamp: String(Math.floor(Date.now() / 1000)), shop_cipher: x.shop_cipher, ids: ids.slice(i, i + 50).join(",") };
      q.sign = await hmac("SHA-256", sec, sec + caminho + Object.keys(q).sort().map((n) => n + q[n]).join("") + sec);
      const r = await fetch(`https://open-api.tiktokglobalshop.com${caminho}?${new URLSearchParams(q)}`, { headers: { "x-tts-access-token": cred.token_acesso, "Content-Type": "application/json" } });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || (j.code ?? 0) !== 0) continue;
      for (const o of j.data?.orders ?? []) {
        const trk = String(o.tracking_number ?? "");
        if (trk && alvo.delete(trk)) achados.push({ rastreio: trk, pedido_externo: String(o.id), loja: l.apelido });
      }
    }
  }
  if (achados.length) await supabase.from("fabrica_tiktok_rastreio").upsert(achados, { onConflict: "rastreio" });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ erro: "Método não permitido." }, 405);
  const corpo = await req.text();
  const chave = Deno.env.get("WAHA_HMAC_KEY");
  const recebida = (req.headers.get("x-webhook-hmac") ?? "").trim().toLowerCase();
  if (!chave || !recebida) return resp({ erro: "sem acesso" }, 401);
  const esperada = await hmac("SHA-512", chave, corpo);
  let dif = esperada.length ^ recebida.length;
  for (let i = 0; i < esperada.length; i++) dif |= esperada.charCodeAt(i) ^ recebida.charCodeAt(i);
  if (dif) return resp({ erro: "sem acesso" }, 401);
  try {
    const job: any = JSON.parse(corpo);
    const { data: g } = await supabase.from("wa_grupos").select("formato, ativo").eq("jid", String(job.grupo)).maybeSingle();
    if (!g?.ativo || g.formato !== "pechincha") return resp({ ok: true, ignorado: "grupo" });
    const lote = String(job.lote).slice(0, 120);
    const enviado = new Date(Number(job.ts) * 1000).toISOString();
    const linhas = (job.itens ?? []).filter((i: any) => ["ml", "sh", "tk"].includes(i.tipo) && i.ref).map((i: any) => ({ tipo: i.tipo, ref: String(i.ref), cliente: i.cliente || null, skus: i.skus ?? [], lote, pg: i.pg, enviado_em: enviado }));
    // o mesmo PDF reenviado pelo leitor (nova tentativa) não entra duas vezes na fila
    const { error: e1 } = await supabase.from("fabrica_fila").delete().eq("lote", lote).eq("enviado_em", enviado);
    if (e1) throw new Error("fila: " + e1.message);
    const { error: e2 } = await supabase.from("fabrica_fila").insert(linhas);
    if (e2) throw new Error("fila: " + e2.message);
    // quem não achou o pedido nos últimos 3 dias tenta de novo
    await supabase.from("fabrica_fila").update({ status: null }).eq("status", "sem_pedido").gt("criado_em", new Date(Date.now() - 3 * 864e5).toISOString());
    const { data: tk } = await supabase.from("fabrica_fila").select("ref").eq("tipo", "tk").is("status", null);
    if (tk?.length) await ligarTiktok([...new Set(tk.map((r: any) => String(r.ref)))]);
    const { data: r, error: e3 } = await supabase.rpc("fabrica_fila_processar");
    if (e3) throw new Error("processar: " + e3.message);
    await supabase.from("fabrica_leituras").upsert({ postado_em: enviado, lote, lido_em: new Date().toISOString(), falhas: (job.falhas ?? []).length }, { onConflict: "postado_em,lote" });
    return resp({ ok: true, recebidas: linhas.length, ...(r as object) });
  } catch (e) {
    console.error("fabrica-receber", (e as Error).message);
    return resp({ erro: "falha ao processar" }, 500);
  }
});
