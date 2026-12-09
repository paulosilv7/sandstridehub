// RESTAURAÇÃO do estoque WMAX no Mercado Livre (a partir de zz_backup_wmax_anuncios_09_12). Quem chama: banco (x-fin-token).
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
const CAMPOS = "id,title,status,sub_status,price,available_quantity,pictures,attributes,variations";
const COPIAR = ["MAIN_COLOR", "SELLER_SKU", "SIZE_GRID_ROW_ID", "EMPTY_GTIN_REASON", "GTIN"];

async function variacoes(loja: any, itemId: string) {
  const token = await tokenML(loja.id);
  if (!token) throw new Error("sem token do ML");
  const { data: rows, error } = await db.from(BACKUP).select("variacao_id, cor, vermelho, estoque, dados").eq("loja_id", loja.id).eq("item_id", itemId).neq("variacao_id", "");
  if (error) throw new Error(error.message);
  const todas = rows ?? [];
  const apagadas = todas.filter((r: any) => !r.vermelho);
  const it0 = (await ml("GET", `/items/${itemId}?attributes=${CAMPOS}`, token)).j;
  const atuais: any[] = it0.variations ?? [];
  const tem = new Set(atuais.map((v) => `${attr(v, "COLOR")} | ${attr(v, "SIZE")}`));
  // fotos por cor, aproveitadas das variações que já existem (a mesma cor usa as mesmas fotos)
  const fotosPorCor: Record<string, string[]> = {};
  for (const v of atuais) { const k = String(attr(v, "COLOR")); if (!fotosPorCor[k] && (v.picture_ids ?? []).length) fotosPorCor[k] = v.picture_ids; }
  const fotosDoAnuncio: string[] = (it0.pictures ?? []).map((p: any) => p.id).filter(Boolean).slice(0, 6);
  const mapa: Record<string, string> = {};
  const gridId = attr(it0, "SIZE_GRID_ID");
  if (gridId) {
    const c = await ml("GET", `/catalog/charts/${gridId}`, token);
    if (c.ok) for (const row of c.j.rows ?? []) { const sz = (row.attributes ?? []).find((a: any) => a.id === "SIZE"); const nome = sz?.values?.[0]?.name; if (nome && row.id) mapa[String(nome).toUpperCase().replace(/\s+/g, "")] = String(row.id); }
  }
  const t0 = Date.now();
  const falhas: any[] = [];
  let criadas = 0, puladas = 0, comSku = 0, comFoto = 0, upOk = 0, tentadas = 0, fotoCor = 0, fotoAnuncio = 0;
  let upErro: any = null;
  const criar = async (r: any) => {
    const cor = String(r.cor ?? "");
    if (tem.has(cor)) { puladas++; return; }
    tentadas++;
    const [c, tam] = cor.split(" | ");
    const upid = r.dados?.user_product_id;
    let fotos: string[] = [];
    const attrs: any[] = [];
    if (upid) {
      const up = await ml("GET", `/user-products/${upid}`, token);
      if (up.ok) {
        upOk++;
        fotos = (up.j.pictures ?? []).map((p: any) => p.id).filter(Boolean);
        for (const a of up.j.attributes ?? []) if (COPIAR.includes(a.id) && (a.value_id || a.value_name)) attrs.push(a.value_id ? { id: a.id, value_id: a.value_id, value_name: a.value_name } : { id: a.id, value_name: a.value_name });
      } else if (!upErro) upErro = { http: up.http, erro: JSON.stringify(up.j).slice(0, 200) };
    }
    if (!fotos.length && fotosPorCor[c]?.length) { fotos = fotosPorCor[c]; fotoCor++; }
    if (!fotos.length && fotosDoAnuncio.length) { fotos = fotosDoAnuncio; fotoAnuncio++; }
    const linha = mapa[String(tam).toUpperCase().replace(/\s+/g, "")];
    if (!attrs.some((a) => a.id === "SIZE_GRID_ROW_ID") && linha) attrs.push({ id: "SIZE_GRID_ROW_ID", value_name: linha });
    if (!attrs.some((a) => a.id === "GTIN") && !attrs.some((a) => a.id === "EMPTY_GTIN_REASON")) attrs.push({ id: "EMPTY_GTIN_REASON", value_id: "17055160" });
    const corpo: any = { price: it0.price, available_quantity: Number(r.estoque ?? 1000), attribute_combinations: [{ id: "COLOR", value_name: c }, { id: "SIZE", value_name: tam }], attributes: attrs };
    if (fotos.length) corpo.picture_ids = fotos;
    const x = await ml("POST", `/items/${itemId}/variations`, token, corpo);
    if (x.ok) { criadas++; if (!fotosPorCor[c] && fotos.length) fotosPorCor[c] = fotos; if (attrs.some((a) => a.id === "SELLER_SKU")) comSku++; if (fotos.length) comFoto++; } else falhas.push({ cor, enviei: attrs.map((a) => a.id).join(","), fotos: fotos.length, http: x.http, erro: JSON.stringify(x.j).slice(0, 300) });
  };
  // UMA de cada vez: o ML recusa (409) criar variações do mesmo anúncio em paralelo.
  for (const r of apagadas) {
    if (Date.now() - t0 > 100_000) break;
    await criar(r);
    if (falhas.length >= 4 && criadas === 0) break;
  }
  const it1 = (await ml("GET", `/items/${itemId}?attributes=${CAMPOS}`, token)).j;
  const v1: any[] = it1.variations ?? [];
  let estoqueRestaurado = false;
  if (v1.length === todas.length && falhas.length === 0) {
    const antes: Record<string, number> = {};
    for (const r of todas) antes[String(r.variacao_id)] = Number(r.dados?.estoque_antes ?? r.estoque ?? 1000);
    const e = await ml("PUT", `/items/${itemId}`, token, { variations: v1.map((v) => ({ id: v.id, available_quantity: antes[String(v.id)] ?? v.available_quantity ?? 1000 })) });
    if (e.ok) { estoqueRestaurado = true; const it2 = (await ml("GET", `/items/${itemId}?attributes=id,status`, token)).j; if (it2.status === "paused") await ml("PUT", `/items/${itemId}`, token, { status: "active" }); } else falhas.push({ etapa: "estoque das vermelhas", http: e.http, erro: JSON.stringify(e.j).slice(0, 260) });
  }
  const fim = (await ml("GET", `/items/${itemId}?attributes=id,status,sub_status,variations`, token)).j;
  return { item: itemId, esperado: todas.length, tinha_antes: atuais.length, apagadas: apagadas.length, tentadas, criadas, puladas, produtos_do_usuario_lidos: upOk, erro_produto_usuario: upErro, foto_da_cor: fotoCor, foto_do_anuncio: fotoAnuncio, com_sku: comSku, com_foto: comFoto, variacoes_agora: (fim.variations ?? []).length, status: fim.status, estoque_vermelhas_restaurado: estoqueRestaurado, falhas_qtd: falhas.length, falhas: falhas.slice(0, 2) };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não permitido." }, 405);
  try {
    const ft = req.headers.get("x-fin-token");
    if (!ft || ft !== await segredo()) return resp({ ok: false, erro: "Sem acesso." }, 403);
    const p: any = await req.json().catch(() => ({}));
    const { data: loja } = await db.from("lojas").select("id, nome, marketplace").eq("id", p.loja_id).maybeSingle();
    if (!loja || loja.marketplace !== "mercado_livre") return resp({ ok: false, erro: "loja não achada" }, 404);
    if (p.acao === "variacoes" && p.item_id) return resp({ ok: true, ...(await variacoes(loja, String(p.item_id))) });
    return resp({ ok: false, erro: "acao desconhecida" }, 400);
  } catch (e) { return resp({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500); }
});
