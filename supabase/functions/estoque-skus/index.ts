// SKU, FOTOS e ESTOQUE das variações do ML. Quem chama: banco (x-fin-token).
// Ações: estoque (leitura) | estoque_aplicar | fotos_plano | fotos_pos | fotos_aplicar | fotos_mapa | var | gravar (SKU) | lista (leitura: ids dos anúncios da loja) | varre (leitura: SKUs com Verde/Água ou BR no fim).
// NUNCA manda a lista de variações.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function segredo(): Promise<string> {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
const ML_API = "https://api.mercadolibre.com";
const ML_ID = Deno.env.get("ML_CLIENT_ID") ?? "7039466443806040";
const ML_SECRET = Deno.env.get("ML_CLIENT_SECRET") ?? "";
async function tokenML(lojaId: string): Promise<string | null> {
  const ler = () => db.from("credenciais_lojas").select("token_acesso, token_renovacao, expira_em").eq("loja_id", lojaId).maybeSingle();
  const valido = (c: any) => !!c?.expira_em && new Date(c.expira_em).getTime() - Date.now() > 60_000;
  const { data: c } = await ler();
  if (valido(c)) return c!.token_acesso;
  if (!c?.token_renovacao) return null;
  const r = await fetch(`${ML_API}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ grant_type: "refresh_token", client_id: ML_ID, client_secret: ML_SECRET, refresh_token: c.token_renovacao }) });
  const t: any = await r.json().catch(() => ({}));
  if (r.ok) {
    await db.from("credenciais_lojas").update({ token_acesso: t.access_token, token_renovacao: t.refresh_token ?? c.token_renovacao, expira_em: new Date(Date.now() + (t.expires_in ?? 21600) * 1000).toISOString(), atualizado_em: new Date().toISOString() }).eq("loja_id", lojaId);
    return t.access_token;
  }
  const { data: o } = await ler();
  return valido(o) ? o!.token_acesso : null;
}
const espera = (ms: number) => new Promise((s) => setTimeout(s, ms));
async function ml(metodo: string, path: string, token: string, corpo?: unknown) {
  for (let t = 0; ; t++) {
    const r = await fetch(ML_API + path, { method: metodo, headers: { Authorization: `Bearer ${token}`, ...(corpo ? { "Content-Type": "application/json" } : {}) }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
    if ((r.status === 429 || r.status === 409) && t < 4) { await espera(1200 * (t + 1)); continue; }
    const j: any = await r.json().catch(() => ({}));
    return { ok: r.ok, http: r.status, j };
  }
}
const attr = (o: any, id: string): string | null => (o?.attributes ?? o?.attribute_combinations ?? []).find((a: any) => a.id === id)?.value_name ?? null;
const BACKUP = "zz_backup_wmax_anuncios_09_12";
const RE_VA = /verde\s*\/\s*[aá]gua/gi;
const novoSku = (s: string) => s.replace(RE_VA, "Verde").replace(/\s+BR\s*$/i, "");

async function plano(itemId: string, it: any) {
  const { data: rows } = await db.from(BACKUP).select("id, cor, vermelho").eq("item_id", itemId).neq("variacao_id", "").order("id");
  const ordem: string[] = [];
  const verm = new Set<string>();
  for (const r of rows ?? []) { const c = String(r.cor).split(" | ")[0]; if (!ordem.includes(c)) ordem.push(c); if (r.vermelho) verm.add(c); }
  const pics: string[] = (it.pictures ?? []).map((x: any) => x.id);
  const vars: any[] = it.variations ?? [];
  const B = 6;
  const erros: string[] = [];
  if (pics.length !== B * ordem.length) erros.push(`fotos=${pics.length} mas cores=${ordem.length} (esperado ${B * ordem.length})`);
  const bloco: Record<string, string[]> = {};
  ordem.forEach((c, i) => { bloco[c] = pics.slice(i * B, i * B + B); });
  let validadas = 0;
  for (const v of vars) {
    const c = String(attr(v, "COLOR"));
    if (!verm.has(c)) continue;
    const a = (v.picture_ids ?? []).join(",");
    const b = (bloco[c] ?? []).join(",");
    if (a !== b) { erros.push(`vermelha ${c} não bate com o bloco previsto`); break; }
    validadas++;
  }
  return { ordem, bloco, verm: [...verm], validadas, erros, pics };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const token = await tokenML(String(p.loja_id));
    if (!token) return resp({ ok: false, erro: "sem token" }, 400);

    // ---- LEITURA: ids dos anúncios da loja (scan) ----
    if (p.acao === "lista") {
      const { data: lj } = await db.from("lojas").select("id_externo").eq("id", p.loja_id).maybeSingle();
      const sid = lj?.id_externo;
      if (!sid) return resp({ ok: false, erro: "loja sem id_externo" }, 400);
      const ids: string[] = []; let scroll: string | null = null; let http = 0; let voltas = 0;
      const st = p.status ? `&status=${p.status}` : "";
      while (voltas++ < 60) {
        const r = await ml("GET", `/users/${sid}/items/search?search_type=scan&limit=100${st}${scroll ? `&scroll_id=${scroll}` : ""}`, token);
        http = r.http;
        if (!r.ok) return resp({ ok: false, erro: JSON.stringify(r.j).slice(0, 300), http });
        const res: string[] = r.j.results ?? [];
        if (!res.length) break;
        ids.push(...res); scroll = r.j.scroll_id ?? null;
        if (!scroll) break;
      }
      return resp({ ok: true, total: ids.length, ids });
    }
    // ---- LEITURA: SKUs que precisam mudar (Verde/Água -> Verde; tirar BR do fim) ----
    if (p.acao === "varre") {
      const ids: string[] = (p.itens ?? []).slice(0, 12);
      const saida: any[] = []; const erros: any[] = [];
      let itens = 0, variacoes = 0, comSku = 0, semSku = 0, mudar = 0;
      const variantes = new Set<string>();
      await Promise.all(ids.map(async (id) => {
        const r = await ml("GET", `/items/${id}?include_attributes=all`, token);
        if (!r.ok) { erros.push({ id, http: r.http }); return; }
        const it = r.j; itens++;
        const lista: { vid: any; sku: string | null }[] = [];
        const vs: any[] = it.variations ?? [];
        if (vs.length) {
          for (const v of vs) {
            let sku = attr(v, "SELLER_SKU") ?? v.seller_custom_field ?? null;
            if (sku == null) { const d = await ml("GET", `/items/${id}/variations/${v.id}`, token); if (d.ok) sku = attr(d.j, "SELLER_SKU"); }
            lista.push({ vid: v.id, sku });
          }
        } else {
          lista.push({ vid: null, sku: attr(it, "SELLER_SKU") ?? it.seller_custom_field ?? null });
        }
        const alvos: any[] = [];
        for (const x of lista) {
          variacoes++;
          if (!x.sku) { semSku++; continue; }
          comSku++;
          const n = novoSku(x.sku);
          if (n !== x.sku) { mudar++; alvos.push({ vid: x.vid, de: x.sku, para: n }); }
          for (const m of x.sku.match(RE_VA) ?? []) variantes.add(m);
        }
        saida.push({ id, titulo: String(it.title ?? "").slice(0, 60), status: it.status, n: lista.length, sem_sku: lista.filter((x) => !x.sku).length, a_mudar: alvos.length, exemplos: alvos.slice(0, 3), amostra_sku: lista.find((x) => x.sku)?.sku ?? null });
      }));
      return resp({ ok: true, itens, variacoes, com_sku: comSku, sem_sku: semSku, a_mudar: mudar, variantes_verde_agua: [...variantes], erros, resultado: saida });
    }

    if (!p.item_id) return resp({ ok: false, erro: "sem item" }, 400);
    const it = (await ml("GET", `/items/${p.item_id}?attributes=id,status,sub_status,available_quantity,sold_quantity,variations,pictures`, token)).j;
    const vars: any[] = it.variations ?? [];
    const cv = (v: any) => `${attr(v, "COLOR")} | ${attr(v, "SIZE")}`;
    const pics: string[] = (it.pictures ?? []).map((x: any) => x.id);
    if (p.acao === "estoque") {
      const zero = vars.filter((v) => !(v.available_quantity > 0));
      return resp({ ok: true, item: p.item_id, status: it.status, sub_status: it.sub_status, qtd_anuncio: it.available_quantity, vendidos: it.sold_quantity, n_variacoes: vars.length, soma_variacoes: vars.reduce((s, v) => s + (v.available_quantity ?? 0), 0), variacoes_zeradas: zero.map((v) => `${cv(v)}=${v.available_quantity}`), exemplo_qtds: vars.slice(0, 8).map((v) => `${cv(v)}=${v.available_quantity}`) });
    }
    if (p.acao === "estoque_aplicar") {
      const { data: rows } = await db.from(BACKUP).select("cor, vermelho, estoque").eq("item_id", p.item_id).neq("variacao_id", "");
      const alvo = new Map((rows ?? []).filter((r: any) => !r.vermelho).map((r: any) => [String(r.cor), Number(r.estoque ?? 1000)]));
      let feitas = 0, falhas = 0, jaOk = 0, semAlvo = 0; const exemplos: any[] = [];
      const t0 = Date.now();
      for (const v of vars) {
        const q = alvo.get(cv(v));
        if (q === undefined) { semAlvo++; continue; }
        if ((v.available_quantity ?? 0) > 0) { jaOk++; continue; }
        if (Date.now() - t0 > 100_000) break;
        if (p.limite && feitas >= p.limite) break;
        const e = await ml("PUT", `/items/${p.item_id}/variations/${v.id}`, token, { available_quantity: q });
        if (e.ok) feitas++; else { falhas++; if (exemplos.length < 2) exemplos.push({ c: cv(v), http: e.http, erro: JSON.stringify(e.j).slice(0, 250) }); if (falhas >= 3 && !feitas) break; }
      }
      const fim = (await ml("GET", `/items/${p.item_id}?attributes=id,status,sub_status,available_quantity,variations`, token)).j;
      const fv: any[] = fim.variations ?? [];
      return resp({ ok: true, antes: vars.length, depois: fv.length, status: fim.status, sub_status: fim.sub_status, qtd_anuncio: fim.available_quantity, zeradas_depois: fv.filter((v) => !(v.available_quantity > 0)).length, ajustadas: feitas, ja_com_estoque: jaOk, sem_alvo: semAlvo, falhas, exemplos_erro: exemplos });
    }
    if (p.acao === "fotos_pos") {
      const por: Record<string, Record<string, number>> = {};
      for (const v of vars) {
        const c = String(attr(v, "COLOR"));
        const pos = (v.picture_ids ?? []).map((id: string) => pics.indexOf(id) + 1).join(",");
        por[c] = por[c] ?? {}; por[c][pos] = (por[c][pos] ?? 0) + 1;
      }
      const naGaleria = new Set(vars.flatMap((v) => v.picture_ids ?? []));
      return resp({ ok: true, item: p.item_id, n_fotos: pics.length, n_variacoes: vars.length, cores_e_posicoes: por, fotos_sem_variacao: pics.map((id, i) => naGaleria.has(id) ? 0 : i + 1).filter((x) => x) });
    }
    if (p.acao === "fotos_plano" || p.acao === "fotos_aplicar") {
      const pl = await plano(p.item_id, it);
      let precisam = 0;
      const porCor: Record<string, number> = {};
      const alvos: any[] = [];
      for (const v of vars) {
        const c = String(attr(v, "COLOR"));
        if (pl.verm.includes(c)) continue;
        const atual = (v.picture_ids ?? []).join(",");
        const certo = (pl.bloco[c] ?? []).join(",");
        if (certo && atual !== certo) { precisam++; porCor[c] = (porCor[c] ?? 0) + 1; alvos.push({ id: v.id, c, certo: pl.bloco[c] }); }
      }
      if (p.acao === "fotos_plano") return resp({ ok: pl.erros.length === 0, item: p.item_id, n_variacoes: vars.length, ordem_das_cores: pl.ordem, vermelhas_validadas: pl.validadas, erros: pl.erros, variacoes_a_corrigir: precisam, por_cor: porCor });
      if (pl.erros.length) return resp({ ok: false, abortei: true, erros: pl.erros });
      let feitas = 0, falhas = 0; const exemplos: any[] = [];
      const t0 = Date.now();
      for (const a of alvos) {
        if (Date.now() - t0 > 100_000) break;
        if (p.limite && feitas >= p.limite) break;
        const e = await ml("PUT", `/items/${p.item_id}/variations/${a.id}`, token, { picture_ids: a.certo });
        if (e.ok) feitas++; else { falhas++; if (exemplos.length < 2) exemplos.push({ c: a.c, http: e.http, erro: JSON.stringify(e.j).slice(0, 250) }); if (falhas >= 3 && !feitas) break; }
      }
      const fim = (await ml("GET", `/items/${p.item_id}?attributes=id,status,variations,pictures`, token)).j;
      return resp({ ok: true, antes: vars.length, depois: (fim.variations ?? []).length, fotos_anuncio: (fim.pictures ?? []).length, status: fim.status, corrigidas: feitas, falhas, restam: precisam - feitas, exemplos_erro: exemplos });
    }
    if (p.acao === "fotos_mapa") {
      const mapa: Record<string, number[]> = p.mapa ?? {};
      const { data: rows } = await db.from(BACKUP).select("cor, vermelho").eq("item_id", p.item_id).neq("variacao_id", "");
      const verm = new Set((rows ?? []).filter((r: any) => r.vermelho).map((r: any) => String(r.cor).split(" | ")[0]));
      for (const [c, ps] of Object.entries(mapa)) { if (verm.has(c)) return resp({ ok: false, erro: `cor vermelha ${c} no mapa, abortei` }, 400); if (ps.some((n) => n < 1 || n > pics.length)) return resp({ ok: false, erro: `posição inválida em ${c}` }, 400); }
      let feitas = 0, falhas = 0, jaOk = 0; const exemplos: any[] = [];
      const t0 = Date.now();
      for (const v of vars) {
        const c = String(attr(v, "COLOR"));
        const ps = mapa[c]; if (!ps) continue;
        const certo = ps.map((n) => pics[n - 1]);
        if ((v.picture_ids ?? []).join(",") === certo.join(",")) { jaOk++; continue; }
        if (Date.now() - t0 > 100_000) break;
        if (p.limite && feitas >= p.limite) break;
        const e = await ml("PUT", `/items/${p.item_id}/variations/${v.id}`, token, { picture_ids: certo });
        if (e.ok) feitas++; else { falhas++; if (exemplos.length < 2) exemplos.push({ c, http: e.http, erro: JSON.stringify(e.j).slice(0, 250) }); if (falhas >= 3 && !feitas) break; }
      }
      const fim = (await ml("GET", `/items/${p.item_id}?attributes=id,status,variations,pictures`, token)).j;
      return resp({ ok: true, antes: vars.length, depois: (fim.variations ?? []).length, fotos_anuncio: (fim.pictures ?? []).length, status: fim.status, corrigidas: feitas, ja_ok: jaOk, falhas, exemplos_erro: exemplos });
    }
    if (p.acao === "var") {
      const out: any[] = [];
      for (const vid of (p.vids ?? []).slice(0, 10)) {
        const r = await ml("GET", `/items/${p.item_id}/variations/${vid}`, token);
        out.push({ vid, http: r.http, cor: r.ok ? cv(r.j) : null, sku: r.ok ? attr(r.j, "SELLER_SKU") : null, attrs: r.ok ? (r.j.attributes ?? []).map((a: any) => `${a.id}=${a.value_name}`).join("; ").slice(0, 400) : JSON.stringify(r.j).slice(0, 150) });
      }
      return resp({ ok: true, resultado: out });
    }
    if (p.acao === "gravar") {
      const { data: alvo } = await db.from("zz_sku_alvo").select("cor, sku").eq("item_id", p.item_id);
      const mapa = new Map((alvo ?? []).map((a: any) => [a.cor, a.sku]));
      const out: any[] = [];
      let feitas = 0, semAlvo = 0, jaOk = 0, falhas = 0;
      const t0 = Date.now();
      for (const v of vars) {
        if (Date.now() - t0 > 100_000) break;
        const sku = mapa.get(cv(v));
        if (!sku) { semAlvo++; continue; }
        const d = await ml("GET", `/items/${p.item_id}/variations/${v.id}`, token);
        if (!d.ok) { falhas++; continue; }
        if (attr(d.j, "SELLER_SKU") === sku) { jaOk++; continue; }
        if (p.limite && feitas >= p.limite) break;
        const outros = (d.j.attributes ?? []).filter((a: any) => a.id !== "SELLER_SKU").map((a: any) => a.value_id ? { id: a.id, value_id: a.value_id, value_name: a.value_name } : { id: a.id, value_name: a.value_name });
        const e = await ml("PUT", `/items/${p.item_id}/variations/${v.id}`, token, { attributes: [...outros, { id: "SELLER_SKU", value_name: sku }] });
        if (e.ok) feitas++; else { falhas++; if (out.length < 2) out.push({ cor: cv(v), http: e.http, erro: JSON.stringify(e.j).slice(0, 250) }); if (falhas >= 3 && !feitas) break; }
      }
      const fim = (await ml("GET", `/items/${p.item_id}?attributes=id,status,variations`, token)).j;
      return resp({ ok: true, antes: vars.length, depois: (fim.variations ?? []).length, status: fim.status, gravadas: feitas, ja_estavam_ok: jaOk, sem_alvo: semAlvo, falhas, exemplos_erro: out });
    }
    return resp({ ok: false, erro: "acao desconhecida" }, 400);
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
