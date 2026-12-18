// Zera o estoque SOMENTE dos SKUs exatos informados (Running) num produto do TikTok Shop. Backup e conferencia antes/depois.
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
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const skus: string[] = (p.skus ?? []).map(String);
    if (!p.product_id || !skus.length || skus.length > 30 || skus.some((s) => !/^([23] PR )?RUNNING \| [A-Za-z +]+ \| \d\d$/.test(s))) return resp({ ok: false, erro: "parametros" }, 400);
    const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", p.loja_id).maybeSingle();
    if (!cred || new Date(cred.expira_em).getTime() - Date.now() < 120_000) return resp({ ok: false, erro: "token vencido" });
    const x = cred.dados_extras as any; const k = x?.app_key ?? PADRAO;
    const sec = Deno.env.get(`TIKTOK_SECRET_${k}`) ?? (k === PADRAO ? (Deno.env.get("TIKTOK_APP_SECRET") ?? "") : "");
    const tts = async (metodo: string, caminho: string, corpo?: unknown) => {
      const body = corpo ? JSON.stringify(corpo) : "";
      const q: Record<string, string> = { app_key: k, timestamp: String(Math.floor(Date.now() / 1000)), shop_cipher: x.shop_cipher };
      q.sign = await hmac(sec, sec + caminho + Object.keys(q).sort().map((i) => i + q[i]).join("") + body + sec);
      const r = await fetch(`https://open-api.tiktokglobalshop.com${caminho}?${new URLSearchParams(q)}`, { method: metodo, headers: { "x-tts-access-token": cred.token_acesso, "Content-Type": "application/json" }, ...(body ? { body } : {}) });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || (j.code ?? 0) !== 0) throw new Error(`TikTok ${r.status} ${caminho}: ${j.code} ${String(j.message).slice(0, 300)}`);
      return j.data;
    };
    const caminho = `/product/202309/products/${p.product_id}`;
    const qtd = (s: any) => (s.inventory ?? []).map((i: any) => `${i.warehouse_id}:${i.quantity}`).sort().join(",");
    const antes = await tts("GET", caminho);
    const alvos = (antes.skus ?? []).filter((s: any) => skus.includes(s.seller_sku));
    if (alvos.length !== skus.length || alvos.some((s: any) => !(s.inventory ?? []).length)) return resp({ ok: false, erro: `achei ${alvos.length} de ${skus.length} SKUs` });
    const { error } = await db.from("zz_estoque_tiktok_backup").insert(alvos.flatMap((s: any) => s.inventory.map((i: any) => ({ loja_id: p.loja_id, product_id: String(p.product_id), sku_id: String(s.id), seller_sku: s.seller_sku, warehouse_id: String(i.warehouse_id), estoque_antes: Number(i.quantity ?? 0), estoque_depois: 0, obs: "zerar Running sem estoque" }))));
    if (error) return resp({ ok: false, erro: "backup falhou: " + error.message });
    await tts("POST", `${caminho}/inventory/update`, { skus: alvos.map((s: any) => ({ id: s.id, inventory: s.inventory.map((i: any) => ({ warehouse_id: String(i.warehouse_id), quantity: 0 })) })) });
    await new Promise((r) => setTimeout(r, 4000));
    const depois = await tts("GET", caminho);
    const md = new Map((depois.skus ?? []).map((s: any) => [s.id, s]));
    const problemas: string[] = []; let zerados = 0;
    if ((depois.skus ?? []).length !== antes.skus.length) problemas.push(`skus ${antes.skus.length} -> ${depois.skus?.length}`);
    if (depois.status !== antes.status) problemas.push(`status ${antes.status} -> ${depois.status}`);
    for (const a of antes.skus) {
      const d: any = md.get(a.id); if (!d) { problemas.push(`sumiu ${a.seller_sku}`); continue; }
      if (d.seller_sku !== a.seller_sku || JSON.stringify(d.price) !== JSON.stringify(a.price)) problemas.push(`mudou SKU/preco ${a.seller_sku}`);
      if (skus.includes(a.seller_sku)) { if ((d.inventory ?? []).every((i: any) => Number(i.quantity) === 0)) zerados++; else problemas.push(`nao zerou ${a.seller_sku}`); }
      else if (qtd(a) !== qtd(d)) problemas.push(`estoque mudou em ${a.seller_sku}: ${qtd(a)} -> ${qtd(d)}`);
    }
    return resp({ ok: !problemas.length, variacoes: antes.skus.length, status: depois.status, zerados, problemas });
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }); }
});
