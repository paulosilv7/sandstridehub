// Envia o estoque calculado (est_sombra_alvo) para UM anuncio do Mercado Livre. Nunca envia lista de variacoes: sem variacao usa PUT /items/{id} so com available_quantity; com variacao usa PUT /items/{id}/variations/{vid} uma por vez.
// Reativa sozinho anuncios pausados pelo proprio ML por falta de estoque (paused/out_of_stock) quando o calculo volta a ter estoque. Nunca mexe em pausa feita pelo vendedor.
// Irmaos no mesmo user_product: so bloqueia se algum irmao NAO estiver finalizado (closed). Irmao finalizado nao vende nem divide estoque.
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
const registrar = async (p: any, enviados: number, problemas: unknown, erro?: string) => {
  try { await db.from("est_sync_log").insert({ loja_id: p.loja_id, item_id: String(p.item), enviados, problemas: problemas ?? null, erro: erro ? limpa(erro) : null }); } catch (_) { /* nao derruba */ }
};
const stDe = (o: any) => (o.status === "paused" && (o.sub_status ?? []).includes("out_of_stock")) ? "paused_out_of_stock" : o.status;
// body: { loja_id, item: 'MLB...', simular?: boolean }
Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false }, 405);
  let p: any = {};
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    p = await req.json().catch(() => ({}));
    const item = String(p.item ?? "");
    if (!p.loja_id || !/^MLB\d+$/.test(item)) return resp({ ok: false, erro: "parametros" }, 400);
    const falha = async (erro: string) => { await registrar(p, 0, null, erro); return resp({ ok: false, erro: limpa(erro) }); };
    const { data: lj, error: e1 } = await db.from("lojas").select("marketplace").eq("id", p.loja_id).maybeSingle();
    if (e1) return await falha("leitura da loja falhou: " + e1.message);
    if (lj?.marketplace !== "mercado_livre") return resp({ ok: false, erro: "loja nao e ML" });
    // modelo do anuncio e chaves: se nao conseguir ler, NAO envia (falha segura)
    const { data: vm, error: e0 } = await db.from("est_vinculo").select("codigo").eq("loja_id", p.loja_id).eq("item_id", item).limit(1).maybeSingle();
    if (e0) return await falha("leitura do vinculo falhou: " + e0.message);
    if (!vm?.codigo) return resp({ ok: true, ignorado: "sem vinculo" });
    const modelo = String(vm.codigo).split("-")[0];
    const { data: cm, error: e2 } = await db.from("est_sync_modelo").select("ligado").eq("modelo", modelo).maybeSingle();
    const { data: cl, error: e3 } = await db.from("est_sync_loja").select("ligado").eq("modelo", modelo).eq("loja_id", p.loja_id).maybeSingle();
    if (e2 || e3) return await falha("leitura das chaves falhou: " + (e2 ?? e3)!.message);
    if (!cm || cm.ligado === false || cl?.ligado === false) return resp({ ok: false, erro: "chave desligada" });
    const { data: alvos, error: e4 } = await db.from("est_sombra_alvo").select("variacao_id, sku, alvo").eq("loja_id", p.loja_id).eq("item_id", item);
    if (e4) return await falha("leitura do calculo falhou: " + e4.message);
    if (!(alvos ?? []).length) return resp({ ok: true, ignorado: "sem vinculo" });
    for (const a of alvos!) if (!Number.isInteger(Number(a.alvo)) || Number(a.alvo) < 0 || Number(a.alvo) > 2000) return await falha(`alvo invalido em ${a.sku}`);
    const { data: cred, error: e5 } = await db.from("credenciais_lojas").select("token_acesso, expira_em").eq("loja_id", p.loja_id).maybeSingle();
    if (e5) return await falha("leitura da credencial falhou: " + e5.message);
    if (!cred || new Date(cred.expira_em).getTime() - Date.now() < 120_000) return await falha("token vencido");
    const api = async (metodo: string, path: string, corpo?: unknown) => {
      let ultimo: unknown;
      for (let t = 0; t < 3; t++) {
        try {
          const r = await fetch(ML + path, { method: metodo, headers: { Authorization: `Bearer ${cred.token_acesso}`, ...(corpo ? { "Content-Type": "application/json" } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
          const j: any = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(`ML ${r.status} ${path}: ${JSON.stringify(j).slice(0, 300)}`);
          return j;
        } catch (e) {
          ultimo = e;
          if ((e instanceof Error ? e.message : String(e)).startsWith("ML ")) throw e;
          await new Promise((r) => setTimeout(r, 1500 * (t + 1)));
        }
      }
      throw ultimo;
    };
    const ler = () => api("GET", `/items/${item}?include_attributes=all`);
    const antes = await ler();
    const stAntes = stDe(antes);
    try { await db.from("est_vinculo").update({ status_anuncio: stAntes }).eq("loja_id", p.loja_id).eq("item_id", item); } catch (_) { /* so informativo */ }
    const temEstoque = alvos!.some((a: any) => Number(a.alvo) > 0);
    const reativar = stAntes === "paused_out_of_stock" && temEstoque;
    if (antes.status !== "active" && !reativar) return resp({ ok: true, ignorado: `anuncio ${antes.status}${antes.sub_status?.length ? " " + antes.sub_status.join(",") : ""}` });
    const skuDe = (o: any) => (o.attributes ?? []).find((a: any) => a.id === "SELLER_SKU")?.value_name ?? o.seller_custom_field;
    const vars: any[] = antes.variations ?? [];
    const plano: { vid: string | null; sku: string; de: number; para: number }[] = [];
    if (!vars.length) {
      if (alvos!.length !== 1) return await falha(`anuncio sem variacao com ${alvos!.length} alvos`);
      const a = alvos![0]; const sku = skuDe(antes);
      if (sku !== a.sku) return await falha(`SKU diferente em ${item}: ${sku} x ${a.sku}`);
      if (Number(antes.available_quantity) !== Number(a.alvo)) plano.push({ vid: null, sku: a.sku, de: Number(antes.available_quantity), para: Number(a.alvo) });
    } else {
      for (const v of vars) {
        const a = alvos!.find((x: any) => String(x.variacao_id) === String(v.id));
        if (!a) continue;
        const sku = skuDe(v);
        if (sku !== a.sku) return await falha(`SKU diferente na variacao ${v.id}: ${sku} x ${a.sku}`);
        if (Number(v.available_quantity) !== Number(a.alvo)) plano.push({ vid: String(v.id), sku: a.sku, de: Number(v.available_quantity), para: Number(a.alvo) });
      }
    }
    if (p.simular || (!plano.length && !reativar)) return resp({ ok: true, simulado: !!p.simular, status: antes.status, reativar, variacoes: vars.length, a_enviar: plano, link: antes.permalink });
    if (antes.user_product_id) {
      const s = await api("GET", `/users/${antes.seller_id}/items/search?user_product_id=${antes.user_product_id}`);
      const outros = (s.results ?? []).map(String).filter((x: string) => x !== item);
      // irmao finalizado (closed) nao vende e nao divide estoque; qualquer outro estado (ou falha ao ler) bloqueia
      const vivos: string[] = [];
      for (const o of outros) {
        let st = "?";
        try { st = String((await api("GET", `/items/${o}?attributes=id,status`)).status); } catch (_) { st = "?"; }
        if (st !== "closed") vivos.push(o);
      }
      if (vivos.length) return await falha(`${item} tem anuncios irmaos no mesmo produto (${vivos.length + 1}), nao mexi`);
    }
    if (plano.length) {
      const { error } = await db.from("zz_estoque_ml_backup").insert(plano.map((x) => ({ loja_id: p.loja_id, item_id: item, sku: x.sku, estoque_antes: x.de, estoque_depois: x.para, status_antes: antes.status, obs: reativar ? `sync estoque ${modelo} + reativacao` : `sync estoque ${modelo}` })));
      if (error) return await falha("backup falhou: " + error.message);
    }
    for (const x of plano) {
      if (x.vid === null) await api("PUT", `/items/${item}`, { available_quantity: x.para });
      else await api("PUT", `/items/${item}/variations/${x.vid}`, { available_quantity: x.para });
    }
    if (reativar) {
      await new Promise((r) => setTimeout(r, 5000));
      const meio = await ler();
      if (meio.status === "paused" && (meio.sub_status ?? []).includes("out_of_stock")) await api("PUT", `/items/${item}`, { status: "active" });
    }
    await new Promise((r) => setTimeout(r, 15000));
    const depois = await ler();
    try { await db.from("est_vinculo").update({ status_anuncio: stDe(depois) }).eq("loja_id", p.loja_id).eq("item_id", item); } catch (_) { /* so informativo */ }
    const atr = (l: any[]) => (l ?? []).map((a) => `${a.id}=${a.value_name}`).sort().join(";");
    const problemas: string[] = []; let certos = 0;
    for (const [n, a, d] of [["titulo", antes.title, depois.title], ["preco", antes.price, depois.price], ["atributos", atr(antes.attributes), atr(depois.attributes)], ["fotos", (antes.pictures ?? []).map((x: any) => x.id).join(), (depois.pictures ?? []).map((x: any) => x.id).join()]] as any[]) if (a !== d) problemas.push("mudou " + n);
    if ((depois.variations ?? []).length !== vars.length) problemas.push(`variacoes ${vars.length} -> ${(depois.variations ?? []).length}`);
    for (const x of plano) {
      const q = x.vid === null ? depois.available_quantity : (depois.variations ?? []).find((v: any) => String(v.id) === x.vid)?.available_quantity;
      if (Number(q) === x.para) certos++; else problemas.push(`${x.sku}: esperado ${x.para}, ficou ${q}`);
    }
    if (reativar && depois.status !== "active") problemas.push(`nao reativou: ${depois.status} ${(depois.sub_status ?? []).join(",")}`);
    for (const v of vars) { const d = (depois.variations ?? []).find((y: any) => y.id === v.id); if (d && !plano.find((x) => x.vid === String(v.id)) && d.available_quantity !== v.available_quantity) problemas.push(`estoque mudou em ${skuDe(v)}`); if (d && JSON.stringify(d.price) !== JSON.stringify(v.price)) problemas.push(`preco mudou em ${skuDe(v)}`); }
    await registrar(p, plano.length, problemas.length ? problemas : null);
    return resp({ ok: !problemas.length, status: depois.status, reativado: reativar && depois.status === "active", variacoes: vars.length, enviados: plano.length, certos, problemas, link: depois.permalink });
  } catch (e) { const erro = e instanceof Error ? e.message : String(e); await registrar(p, 0, null, erro); return resp({ ok: false, erro: limpa(erro) }); }
});
