// Vendas: pausa ou religa anúncios em lote no ML, Shopee e TikTok. Nunca exclui nada.
// Banco (x-fin-token): { preparar: { modelo, quais: kits|um_par|todos, marketplace?, acao: pausar|reativar } } acha os anúncios e deixa a sugestão pronta. SÓ LEITURA nas lojas.
// Sócio (JWT): { id } = aplica a sugestão aberta do tipo "pausar"; a lista vem de esc_sugestoes.dados.acoes, nunca do corpo do pedido.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { ML_API, tokenML } from "../_shared/ml.ts";
import { credShopee, spGet, spPost } from "../_shared/shopee.ts";
import { tts } from "../_shared/tiktok.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lotes = <T>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, (i + 1) * n));
const MK: Record<string, string> = { mercado_livre: "Mercado Livre", shopee: "Shopee", tiktok_shop: "TikTok" };
const plural = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
async function ml(loja: string) {
  const tk = await tokenML(db, loja);
  if (!tk) throw new Error("conexão precisa ser refeita");
  return async (metodo: string, caminho: string, corpo?: unknown): Promise<any> => {
    for (let t = 0; ; t++) {
      const r = await fetch(ML_API + caminho, { method: metodo, headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
      if ((r.status === 429 || r.status === 409) && t < 4) { await dorme(1200 * (t + 1)); continue; }
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`${r.status} ${String(j.message ?? j.error ?? "").slice(0, 120)}`);
      return j;
    }
  };
}
async function tiktok(loja: string) {
  const { data: cr } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", loja).maybeSingle();
  if (!cr || new Date(cr.expira_em).getTime() < Date.now() + 60_000) throw new Error("conexão precisa ser refeita");
  const ex: any = cr.dados_extras ?? {}, k = ex.app_key;
  if (!k) throw new Error("conexão precisa ser refeita");
  return { token: cr.token_acesso, cipher: ex.shop_cipher, k, s: Deno.env.get(`TIKTOK_SECRET_${k}`) ?? Deno.env.get("TIKTOK_APP_SECRET") ?? "" };
}

type Anuncio = { item: string; titulo: string; skus: string[] };
// anúncios no ar da loja, com o SKU de cada variação
async function noAr(loja: any): Promise<Anuncio[]> {
  const l: Anuncio[] = [];
  if (loja.marketplace === "mercado_livre") {
    const g = await ml(loja.id), uid = (await g("GET", "/users/me")).id, ids: string[] = [];
    for (let rolagem = "", p = 0; p < 40; p++) {
      const j = await g("GET", `/users/${uid}/items/search?search_type=scan&status=active&limit=100${rolagem ? `&scroll_id=${encodeURIComponent(rolagem)}` : ""}`);
      if (!j.results?.length) break;
      ids.push(...j.results); rolagem = j.scroll_id ?? ""; if (!rolagem) break;
    }
    const sku = (o: any) => (o?.attributes ?? []).find((a: any) => a.id === "SELLER_SKU")?.value_name ?? o?.seller_custom_field ?? "";
    for (const b of lotes([...new Set(ids)], 10)) await Promise.all(b.map(async (id) => {
      const it = await g("GET", `/items/${id}?include_attributes=all`);
      l.push({ item: id, titulo: it.title, skus: it.variations?.length ? it.variations.map((v: any) => sku(v) || sku(it)) : [sku(it)] });
    }));
  } else if (loja.marketplace === "shopee") {
    const c = await credShopee(db, loja.id);
    if (!c) throw new Error("conexão precisa ser refeita");
    const ids: string[] = [];
    for (let off = 0, p = 0; p < 30; p++) {
      const j: any = await spGet("/api/v2/product/get_item_list", c, { offset: String(off), page_size: "100", item_status: "NORMAL" });
      ids.push(...(j.item ?? []).map((x: any) => String(x.item_id)));
      if (!j.has_next_page) break;
      off = j.next_offset;
    }
    for (const b of lotes(ids, 50)) {
      const base: any = await spGet("/api/v2/product/get_item_base_info", c, { item_id_list: b.join(",") });
      for (const s of lotes(base.item_list ?? [], 5)) await Promise.all(s.map(async (it: any) => {
        const m: any = it.has_model ? await spGet("/api/v2/product/get_model_list", c, { item_id: String(it.item_id) }) : null;
        l.push({ item: String(it.item_id), titulo: it.item_name, skus: m ? (m.model ?? []).map((x: any) => x.model_sku ?? "") : [it.item_sku ?? ""] });
      }));
    }
  } else {
    const c = await tiktok(loja.id);
    for (let pag = "", p = 0; p < 30; p++) {
      const j: any = await tts("POST", "/product/202312/products/search", c, { page_size: "100", ...(pag ? { page_token: pag } : {}) }, { status: "ACTIVATE" });
      for (const x of j.products ?? []) l.push({ item: String(x.id), titulo: x.title, skus: (x.skus ?? []).map((s: any) => s.seller_sku ?? "") });
      pag = j.next_page_token ?? ""; if (!pag) break;
    }
  }
  return l;
}

const ehKit = (sku: string) => /^\s*(kit\s*)?([2-9]|1\d)\s*PR\b/i.test(sku) || /^\s*kit\b/i.test(sku);
async function preparar(b: any) {
  const modelo = String(b.modelo ?? "").toUpperCase().replace(/[^A-Z0-9 ]/g, "").trim();
  if (modelo.length < 3) return { ok: false, motivo: "preciso saber qual modelo" };
  const quais = ["kits", "um_par", "todos"].includes(b.quais) ? b.quais : "todos", religar = b.acao === "reativar", mkt = MK[b.marketplace] ? b.marketplace : null;
  const grupo = `pausar:${modelo}:${quais}`, nome = `${quais === "kits" ? "kits de " : quais === "um_par" ? "anúncios de 1 par de " : ""}${modelo.charAt(0) + modelo.slice(1).toLowerCase()}`;
  const { data: lojas } = await db.from("lojas").select("id, nome, apelido, marketplace").eq("ativa", true).in("marketplace", mkt ? [mkt] : Object.keys(MK));
  let acoes: any[] = []; const mistos: any[] = [], falhas: string[] = [];
  if (religar) {
    // só volta o que foi pausado por aqui
    const { data: antes } = await db.from("esc_sugestoes").select("dados").eq("tipo", "pausar").eq("status", "aprovada").eq("grupo", grupo).order("id", { ascending: false }).limit(1).maybeSingle();
    acoes = ((antes?.dados as any)?.acoes ?? []).filter((a: any) => a.ok && a.fazer === "pausar" && (!mkt || a.mkt === mkt)).map(({ ok: _, erro: __, ...a }: any) => ({ ...a, fazer: "reativar" }));
    if (!acoes.length) return { ok: false, motivo: `não achei ${nome} que eu tenha pausado antes` };
  } else {
    await Promise.all((lojas ?? []).map(async (loja: any) => {
      const rot = loja.apelido ?? loja.nome;
      try {
        for (const a of await noAr(loja)) {
          const meus = a.skus.filter((s) => s.toUpperCase().includes(modelo));
          if (!meus.length) continue;
          const servem = meus.filter((s) => quais === "todos" || ehKit(s) === (quais === "kits"));
          if (!servem.length) continue;
          const x = { loja_id: loja.id, loja: rot, mkt: loja.marketplace, item: a.item, titulo: String(a.titulo).slice(0, 90), fazer: "pausar" };
          if (servem.length === a.skus.length) acoes.push(x); else mistos.push(x); // no mesmo anúncio tem variação que deve continuar: não pausa
        }
      } catch (e) { falhas.push(`${MK[loja.marketplace]} ${rot}: ${(e as Error).message}`); }
    }));
    if (!acoes.length) return { ok: false, motivo: `não achei ${nome} no ar${falhas.length ? `, mas não consegui ler: ${falhas.join("; ")}` : ""}${mistos.length ? `. Há ${plural(mistos.length, "anúncio misturado", "anúncios misturados")} com outras variações` : ""}` };
  }
  if (b.seco) return { ok: true, acoes: acoes.length, por: contar(acoes), mistos, falhas, amostra: acoes.slice(0, 6) };
  const { data: v } = await db.rpc("g_vendas_anuncios", { p_itens: acoes.map((a) => a.item), p_modelo: modelo, p_quais: quais, p_mkt: mkt });
  const verbo = religar ? "Religar" : "Pausar", titulo = `${verbo} ${plural(acoes.length, "anúncio", "anúncios")}: ${nome}`;
  const texto = `${contar(acoes)}. ${religar ? "Voltam a aparecer nas lojas." : `Nada é excluído${quais === "kits" ? " e os de 1 par continuam no ar" : ""}.${v?.pedidos ? ` Em 30 dias, eles deram ${plural(Number(v.pedidos), "pedido", "pedidos")}, R$ ${Number(v.valor).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}.` : ""}`}`;
  const porLoja = new Map<string, any[]>();
  for (const a of acoes) { const k = `${MK[a.mkt]} · ${a.loja}`; porLoja.set(k, [...(porLoja.get(k) ?? []), a]); }
  const lista = [...porLoja].sort((x, y) => y[1].length - x[1].length).map(([k, l]) => `${k} (${l.length})\n${l.slice(0, 40).map((a) => `• ${a.titulo} (${a.item})`).join("\n")}${l.length > 40 ? `\n• e mais ${l.length - 40}` : ""}`).join("\n\n");
  const detalhe = `${falhas.length ? `Não consegui ler: ${falhas.join("; ")}\n\n` : ""}${mistos.length ? `Estes misturam outras variações no mesmo anúncio, então não vou mexer:\n${mistos.map((a) => `• ${MK[a.mkt]} ${a.loja}: ${a.titulo} (${a.item})`).join("\n")}\n\n` : ""}${lista}`.slice(0, 12_000);
  await db.from("esc_sugestoes").update({ status: "vencida" }).eq("grupo", grupo).eq("status", "aberta");
  const { data: s, error } = await db.from("esc_sugestoes").insert({ gerente: "vendas", tipo: "pausar", grupo, alvo: new Date().toISOString(), titulo, texto, tarefa_titulo: titulo, tarefa_texto: detalhe, medida: "Anúncios", antes: acoes.length, status: "aberta", dados: { acoes, mistos, pedido_do_socio: true } }).select("id").single();
  if (error) return { ok: false, motivo: "não consegui salvar a lista" };
  return { ok: true, id: s.id, resumo: `${titulo}. ${texto}${mistos.length ? ` ${plural(mistos.length, "anúncio mistura", "anúncios misturam")} outras variações e ficou de fora.` : ""}${falhas.length ? ` Não consegui ler: ${falhas.join("; ")}.` : ""}` };
}
const contar = (l: any[]) => Object.entries(l.reduce((a: any, x: any) => (a[x.mkt] = (a[x.mkt] ?? 0) + 1, a), {})).sort((a: any, b: any) => b[1] - a[1]).map(([k, n]) => `${MK[k]}: ${n}`).join(", ");

async function aplicar(acoes: any[]) {
  const porLoja = new Map<string, any[]>();
  for (const a of acoes) porLoja.set(a.loja_id, [...(porLoja.get(a.loja_id) ?? []), a]);
  await Promise.all([...porLoja].map(async ([loja, l]) => {
    try {
      if (l[0].mkt === "mercado_livre") {
        const g = await ml(loja);
        for (const b of lotes(l, 5)) await Promise.all(b.map(async (a) => {
          const quer = a.fazer === "reativar" ? "active" : "paused";
          try { a.ok = (await g("PUT", `/items/${a.item}`, { status: quer })).status === quer; if (!a.ok) a.erro = "o ML não mudou"; } catch (e) { a.erro = (e as Error).message; }
        }));
      } else if (l[0].mkt === "shopee") {
        const c = await credShopee(db, loja);
        if (!c) throw new Error("conexão precisa ser refeita");
        for (const b of lotes(l, 50)) {
          await spPost("/api/v2/product/unlist_item", c, { item_list: b.map((a) => ({ item_id: Number(a.item), unlist: a.fazer !== "reativar" })) });
          await dorme(2500);
          const lido: any = await spGet("/api/v2/product/get_item_base_info", c, { item_id_list: b.map((a) => a.item).join(",") });
          for (const a of b) { const st = (lido.item_list ?? []).find((x: any) => String(x.item_id) === a.item)?.item_status; a.ok = st === (a.fazer === "reativar" ? "NORMAL" : "UNLIST"); if (!a.ok) a.erro = `ficou ${st ?? "sem resposta"}`; }
        }
      } else {
        const c = await tiktok(loja);
        for (const b of lotes(l, 20)) {
          await tts("POST", `/product/202309/products/${b[0].fazer === "reativar" ? "activate" : "deactivate"}`, c, {}, { product_ids: b.map((a) => a.item) });
          await dorme(3000);
          for (const a of b) { const st = ((await tts("GET", `/product/202309/products/${a.item}`, c, {})) as any)?.status; a.ok = a.fazer === "reativar" ? st === "ACTIVATE" : st === "SELLER_DEACTIVATED"; if (!a.ok) a.erro = `ficou ${st ?? "sem resposta"}`; }
        }
      }
    } catch (e) { for (const a of l) if (!a.ok) a.erro ??= (e as Error).message.slice(0, 160); }
  }));
  return acoes;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b: any = await req.json().catch(() => ({}));
    if (req.headers.get("x-fin-token")) {
      if (req.headers.get("x-fin-token") !== await segredo()) return resp({ ok: false }, 401);
      return resp(await preparar(b.preparar ?? {}));
    }
    const auth = req.headers.get("Authorization") ?? "";
    const eu = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false }, global: { headers: { Authorization: auth } } });
    const [{ data: u }, { data: admin }] = await Promise.all([eu.auth.getUser(auth.replace(/^Bearer\s+/i, "")), eu.rpc("eh_admin")]);
    if (!u?.user || admin !== true) return resp({ erro: "Só os sócios aprovam." }, 403);
    const agora = () => new Date().toISOString();
    const { data: s } = await db.from("esc_sugestoes").update({ status: "aprovada", decidida_em: agora(), decidida_por: u.user.id }).eq("id", Number(b.id)).eq("tipo", "pausar").eq("status", "aberta").select("id, dados").maybeSingle();
    if (!s) return resp({ erro: "Esta sugestão já foi decidida." }, 409);
    const d = s.dados as any, religar = d.acoes[0]?.fazer === "reativar";
    await db.from("esc_sugestoes").update({ dados: { ...d, andamento: { passo: "enviando", em: agora(), texto: religar ? "Religando os anúncios." : "Pausando os anúncios." } } }).eq("id", s.id);
    const acoes = await aplicar(d.acoes), certos = acoes.filter((a: any) => a.ok).length, erros = acoes.filter((a: any) => !a.ok);
    const quem = [...new Set(erros.map((a: any) => `${MK[a.mkt]} ${a.loja}: ${a.erro}`))].slice(0, 3).join("; ");
    const an = { passo: certos ? "feito" : "falhou", em: agora(), texto: certos ? `${religar ? "Religuei" : "Pausei"} ${certos} de ${plural(acoes.length, "anúncio", "anúncios")}, conferido nas lojas.${erros.length ? ` Faltaram ${erros.length}: ${quem}.` : ""}` : `Não deu certo: ${quem}.` };
    await db.from("esc_sugestoes").update({ ...(certos ? {} : { status: "aberta", decidida_em: null, decidida_por: null }), motivo: an.texto.slice(0, 500), dados: { ...d, acoes, andamento: an } }).eq("id", s.id);
    // proposta de preço para um anúncio que acabou de ser pausado perde o sentido
    if (certos && !religar) await db.from("esc_sugestoes").update({ status: "vencida" }).eq("tipo", "preco_ml").eq("status", "aberta").in("alvo", acoes.filter((a: any) => a.ok).map((a: any) => a.item));
    await db.from("diagnosticos").insert({ origem: "gerente-anuncios", mensagem: `sugestão ${s.id}: ${an.texto}`.slice(0, 1500) });
    return resp({ ok: !!certos, resumo: an.texto, andamento: an, nada: !certos });
  } catch (e) {
    console.error("gerente-anuncios", e);
    return resp({ erro: "Não consegui agora.", detalhe: String((e as Error).message).slice(0, 200) }, 500);
  }
});
