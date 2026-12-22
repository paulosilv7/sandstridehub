// Desativa (nao exclui) os anuncios do Fortzz: Shopee = deslistar (UNLIST), TikTok = deactivate. So os itens da lista fixa abaixo. params: { simular?: boolean }
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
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
const lerCred = (id: string) => db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", id).maybeSingle();
const valido = (c: any) => !!c?.expira_em && new Date(c.expira_em).getTime() - Date.now() > 120_000;
const PID = Deno.env.get("SHOPEE_PARTNER_ID") ?? "2050970";
const PKEY = Deno.env.get("SHOPEE_PARTNER_KEY") ?? "";
const SH = Deno.env.get("SHOPEE_HOST") ?? "https://partner.shopeemobile.com";
const SHOPEE = [
  { loja: "3a8628df-006a-48c7-b595-4ef8d01678db", item: 40237189884 },
  { loja: "2da99156-6a2e-40f4-9fcb-7eb2314be2c2", item: 42337190735 },
  { loja: "67665d77-73d2-46af-bc85-7ef4368f87d7", item: 55072575743 },
];
const TIKTOK = [
  { loja: "a1d0896d-6fb6-4802-a266-b3dbfeb42aee", item: "1738890297347179599" },
  { loja: "d1a9163f-9268-40f5-8a3d-444ad7a831a7", item: "1738890308095543034" },
];
async function shopee(loja: string, item: number, simular: boolean) {
  const { data: c } = await lerCred(loja); const shopId = String((c?.dados_extras as any)?.shop_id ?? "");
  if (!c || !shopId || !valido(c) || !PID || !PKEY) return { loja, item, ok: false, erro: "credencial" };
  const chamada = async (metodo: string, path: string, params: [string, string][], corpo?: unknown) => {
    const ts = Math.floor(Date.now() / 1000);
    const sign = await hmac(PKEY, `${PID}${path}${ts}${c.token_acesso}${shopId}`);
    const q = new URLSearchParams([...params, ["partner_id", PID], ["timestamp", String(ts)], ["access_token", c.token_acesso], ["shop_id", shopId], ["sign", sign]]);
    const r = await fetch(`${SH}${path}?${q}`, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(`Shopee ${r.status} ${path}: ${j.error} ${String(j.message).slice(0, 150)}`);
    return j.response ?? {};
  };
  try {
    const ler = async () => ((await chamada("GET", "/api/v2/product/get_item_base_info", [["item_id_list", String(item)]])).item_list ?? [])[0];
    const antes = await ler();
    if (!antes) return { loja, item, ok: false, erro: "item nao encontrado" };
    if (!/fortzz/i.test(String(antes.item_name))) return { loja, item, ok: false, erro: "titulo nao e do Fortzz, nao mexi" };
    if (simular || antes.item_status !== "NORMAL") return { loja, item, ok: true, simulado: simular, status_antes: antes.item_status };
    await chamada("POST", "/api/v2/product/unlist_item", [], { item_list: [{ item_id: item, unlist: true }] });
    await new Promise((r) => setTimeout(r, 3000));
    const depois = await ler();
    return { loja, item, ok: depois?.item_status === "UNLIST", status_antes: antes.item_status, status_depois: depois?.item_status };
  } catch (e) { return { loja, item, ok: false, erro: String(e).slice(0, 250) }; }
}
async function tiktok(loja: string, item: string, simular: boolean) {
  const { data: c } = await lerCred(loja); const x = c?.dados_extras as any;
  const k = x?.app_key ?? "6lo1ttda2b1bf";
  const sec = Deno.env.get(`TIKTOK_SECRET_${k}`) ?? (Deno.env.get("TIKTOK_APP_SECRET") ?? "");
  if (!c || !valido(c) || !x?.shop_cipher || !sec) return { loja, item, ok: false, erro: "credencial" };
  const chamada = async (metodo: string, caminho: string, corpo: string) => {
    const q: Record<string, string> = { app_key: k, timestamp: String(Math.floor(Date.now() / 1000)), shop_cipher: x.shop_cipher };
    q.sign = await hmac(sec, sec + caminho + Object.keys(q).sort().map((i) => i + q[i]).join("") + corpo + sec);
    const r = await fetch(`https://open-api.tiktokglobalshop.com${caminho}?${new URLSearchParams(q)}`, { method: metodo, headers: { "x-tts-access-token": c.token_acesso, "Content-Type": "application/json" }, body: corpo || undefined });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || j.code) throw new Error(`TikTok ${r.status} ${caminho}: ${j.code} ${String(j.message).slice(0, 200)}`);
    return j.data ?? {};
  };
  try {
    const ler = () => chamada("GET", `/product/202309/products/${item}`, "");
    const antes = await ler();
    if (!/fortzz/i.test(String(antes.title))) return { loja, item, ok: false, erro: "titulo nao e do Fortzz, nao mexi" };
    if (simular || antes.status !== "ACTIVATE") return { loja, item, ok: true, simulado: simular, status_antes: antes.status };
    const r = await chamada("POST", "/product/202309/products/deactivate", JSON.stringify({ product_ids: [item] }));
    await new Promise((s) => setTimeout(s, 4000));
    const depois = await ler();
    return { loja, item, ok: depois.status !== "ACTIVATE", status_antes: antes.status, status_depois: depois.status, erros: r.errors ?? null };
  } catch (e) { return { loja, item, ok: false, erro: String(e).slice(0, 250) }; }
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const simular = !!p.simular;
    const r = [];
    for (const s of SHOPEE) r.push({ mp: "shopee", ...(await shopee(s.loja, s.item, simular)) });
    for (const t of TIKTOK) r.push({ mp: "tiktok", ...(await tiktok(t.loja, t.item, simular)) });
    return resp({ ok: r.every((x: any) => x.ok), simular, resultados: r });
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message.slice(0, 200) : "erro" }); }
});
