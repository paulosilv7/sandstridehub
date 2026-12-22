// Reativa UM anuncio do ML pausado pelo vendedor: primeiro poe o estoque calculado (est_sombra_alvo) enquanto pausado, confere, e so entao ativa. body: { loja_id, item, ativar?: boolean (default false = so simula) }
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const ML = "https://api.mercadolibre.com";
const limpa = (t: string) => t.replace(/Bearer\s+[A-Za-z0-9._\-]+/g, "Bearer ***").replace(/APP_USR-[A-Za-z0-9._\-]+/g, "***").slice(0, 400);
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const item = String(p.item ?? "");
    if (!p.loja_id || !/^MLB\d+$/.test(item)) return resp({ ok: false, erro: "parametros" }, 400);
    const { data: vm } = await db.from("est_vinculo").select("codigo").eq("loja_id", p.loja_id).eq("item_id", item).limit(1).maybeSingle();
    if (!vm?.codigo) return resp({ ok: false, erro: "sem vinculo" });
    const modelo = String(vm.codigo).split("-")[0];
    const { data: cm } = await db.from("est_sync_modelo").select("ligado").eq("modelo", modelo).maybeSingle();
    const { data: cl } = await db.from("est_sync_loja").select("ligado").eq("modelo", modelo).eq("loja_id", p.loja_id).maybeSingle();
    if (!cm || cm.ligado === false || cl?.ligado === false) return resp({ ok: false, erro: "chave desligada" });
    const { data: alvos } = await db.from("est_sombra_alvo").select("variacao_id, sku, alvo").eq("loja_id", p.loja_id).eq("item_id", item);
    if (!(alvos ?? []).length) return resp({ ok: false, erro: "sem calculo" });
    for (const a of alvos!) if (!Number.isInteger(Number(a.alvo)) || Number(a.alvo) < 0 || Number(a.alvo) > 2000) return resp({ ok: false, erro: `alvo invalido em ${a.sku}` });
    const { data: cred } = await db.from("credenciais_lojas").select("token_acesso, expira_em").eq("loja_id", p.loja_id).maybeSingle();
    if (!cred || new Date(cred.expira_em).getTime() - Date.now() < 120_000) return resp({ ok: false, erro: "token vencido" });
    const api = async (metodo: string, path: string, corpo?: unknown) => {
      const r = await fetch(ML + path, { method: metodo, headers: { Authorization: `Bearer ${cred.token_acesso}`, ...(corpo ? { "Content-Type": "application/json" } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`ML ${r.status} ${path}: ${JSON.stringify(j).slice(0, 300)}`);
      return j;
    };
    const ler = () => api("GET", `/items/${item}?include_attributes=all`);
    const antes = await ler();
    if (antes.status !== "paused" || !(antes.sub_status ?? []).includes("paused_by_seller")) return resp({ ok: false, erro: `anuncio nao esta pausado pelo vendedor: ${antes.status} ${(antes.sub_status ?? []).join(",")}` });
    const skuDe = (o: any) => (o.attributes ?? []).find((a: any) => a.id === "SELLER_SKU")?.value_name ?? o.seller_custom_field;
    const vars: any[] = antes.variations ?? [];
    const plano: { vid: string | null; sku: string; de: number; para: number }[] = [];
    if (!vars.length) {
      if (alvos!.length !== 1) return resp({ ok: false, erro: "sem variacao com varios alvos" });
      const a = alvos![0];
      if (skuDe(antes) !== a.sku) return resp({ ok: false, erro: `SKU diferente: ${skuDe(antes)} x ${a.sku}` });
      plano.push({ vid: null, sku: a.sku, de: Number(antes.available_quantity), para: Number(a.alvo) });
    } else {
      for (const v of vars) {
        const a = alvos!.find((x: any) => String(x.variacao_id) === String(v.id));
        if (!a) return resp({ ok: false, erro: `variacao ${v.id} sem alvo` });
        if (skuDe(v) !== a.sku) return resp({ ok: false, erro: `SKU diferente na variacao ${v.id}: ${skuDe(v)} x ${a.sku}` });
        plano.push({ vid: String(v.id), sku: a.sku, de: Number(v.available_quantity), para: Number(a.alvo) });
      }
    }
    const dif = plano.filter((x) => x.de !== x.para);
    if (!p.ativar) return resp({ ok: true, simulado: true, variacoes: vars.length, a_enviar: dif, link: antes.permalink });
    if (antes.user_product_id) {
      const s = await api("GET", `/users/${antes.seller_id}/items/search?user_product_id=${antes.user_product_id}`);
      const outros = (s.results ?? []).map(String).filter((x: string) => x !== item);
      const vivos: string[] = [];
      for (const o of outros) { let st = "?"; try { st = String((await api("GET", `/items/${o}?attributes=id,status`)).status); } catch (_) { st = "?"; } if (st !== "closed") vivos.push(o); }
      if (vivos.length) return resp({ ok: false, erro: `anuncios irmaos no mesmo produto (${vivos.length}), nao mexi` });
    }
    if (dif.length) {
      const { error } = await db.from("zz_estoque_ml_backup").insert(dif.map((x) => ({ loja_id: p.loja_id, item_id: item, sku: x.sku, estoque_antes: x.de, estoque_depois: x.para, status_antes: antes.status, obs: `reativacao ${modelo}` })));
      if (error) return resp({ ok: false, erro: "backup falhou: " + error.message });
    }
    for (const x of dif) {
      if (x.vid === null) await api("PUT", `/items/${item}`, { available_quantity: x.para });
      else await api("PUT", `/items/${item}/variations/${x.vid}`, { available_quantity: x.para });
    }
    await new Promise((r) => setTimeout(r, 8000));
    const meio = await ler();
    const erros: string[] = [];
    for (const x of plano) {
      const q = x.vid === null ? meio.available_quantity : (meio.variations ?? []).find((v: any) => String(v.id) === x.vid)?.available_quantity;
      if (Number(q) !== x.para) erros.push(`${x.sku}: esperado ${x.para}, ficou ${q}`);
    }
    if (erros.length) return resp({ ok: false, erro: "estoque nao confere, NAO ativei", problemas: erros });
    await api("PUT", `/items/${item}`, { status: "active" });
    await new Promise((r) => setTimeout(r, 6000));
    const depois = await ler();
    await db.from("est_vinculo").update({ status_anuncio: depois.status }).eq("loja_id", p.loja_id).eq("item_id", item);
    return resp({ ok: depois.status === "active", status: depois.status, sub_status: depois.sub_status, enviados: dif.length, link: depois.permalink });
  } catch (e) { return resp({ ok: false, erro: limpa(e instanceof Error ? e.message : String(e)) }); }
});
