// Gerente de Vendas: quando cada promoção termina e quais anúncios ela cobre. SÓ LEITURA.
// Uma chamada por loja, pelo agendador do banco (x-fin-token). Corpo: { loja_id }
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { ML_API, tokenML } from "../_shared/ml.ts";
import { credShopee, spGet } from "../_shared/shopee.ts";
import { tts } from "../_shared/tiktok.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function segredo() {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
type Promo = { tipo: string; nome: string | null; fim: string | null; itens: Set<string> };
type Mapa = Map<string, Promo>;
const soma = (m: Mapa, chave: string, p: Omit<Promo, "itens">, item?: string) => {
  const x = m.get(chave) ?? { ...p, itens: new Set<string>() };
  if (p.fim && (!x.fim || p.fim > x.fim)) x.fim = p.fim;
  if (item) x.itens.add(item);
  m.set(chave, x);
};
const iso = (seg: any) => (seg ? new Date(Number(seg) * 1000).toISOString() : null);

async function ml(lojaId: string, m: Mapa, avisos: any) {
  const token = await tokenML(db, lojaId);
  if (!token) throw new Error("conexão precisa ser refeita");
  const { data: anuncios } = await db.from("gv_anuncios").select("item_id").eq("loja_id", lojaId).limit(1000);
  const ids = (anuncios ?? []).map((a: any) => a.item_id as string);
  // o ML recusa leituras em horário cheio: tenta de novo, com calma, só o que faltou
  let falta = ids;
  for (const espera of [0, 3000, 8000, 15000, 25000]) {
    if (!falta.length) break;
    if (espera) await new Promise((r) => setTimeout(r, espera));
    const lote = espera ? 4 : 8, resta: string[] = [];
    for (let i = 0; i < falta.length; i += lote) {
      await Promise.all(falta.slice(i, i + lote).map(async (id) => {
        const r = await fetch(`${ML_API}/seller-promotions/items/${id}?app_version=v2`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
        const lista: any = r?.ok ? await r.json().catch(() => null) : null;
        if (!Array.isArray(lista)) { resta.push(id); avisos.ultimo_erro = r?.status ?? 0; return; }
        for (const p of lista) {
          if (p.status !== "started" && p.status !== "pending") continue;
          // o ML manda a data sem fuso, no horário de Brasília
          const cru = String(p.finish_date ?? ""), fim = cru ? new Date(/(Z|[+-]\d\d:?\d\d)$/.test(cru) ? cru : cru + "-03:00").toISOString() : null;
          // desconto individual não tem número de campanha: agrupa pelo dia em que termina
          soma(m, String(p.id ?? `${p.type}:${fim?.slice(0, 10) ?? "sem-fim"}`), { tipo: String(p.type), nome: p.name ?? null, fim }, id);
        }
      }));
    }
    falta = resta;
  }
  if (!falta.length) { delete avisos.ultimo_erro; return; }
  // o que não deu para ler continua como estava, para o aviso não sumir por engano
  avisos.sem_leitura = falta.length;
  const { data: antes, error } = await db.from("gv_promocoes").select("chave, tipo, nome, fim, itens").eq("loja_id", lojaId);
  if (error) throw new Error(error.message);
  for (const a of antes ?? []) for (const id of falta) if ((a.itens ?? []).includes(id)) soma(m, a.chave, { tipo: a.tipo, nome: a.nome, fim: a.fim }, id);
}

async function shopee(lojaId: string, m: Mapa) {
  const c = await credShopee(db, lojaId);
  if (!c) throw new Error("conexão precisa ser refeita");
  for (const status of ["ongoing", "upcoming"]) {
    for (let pag = 1; pag <= 10; pag++) {
      const j: any = await spGet("/api/v2/discount/get_discount_list", c, { discount_status: status, page_no: String(pag), page_size: "100" });
      for (const d of j.discount_list ?? []) {
        const chave = String(d.discount_id), dados = { tipo: "desconto", nome: d.discount_name ?? null, fim: iso(d.end_time) };
        soma(m, chave, dados);
        for (let p2 = 1; p2 <= 10; p2++) {
          const det: any = await spGet("/api/v2/discount/get_discount", c, { discount_id: chave, page_no: String(p2), page_size: "100" });
          for (const it of det.item_list ?? []) soma(m, chave, dados, String(it.item_id));
          if (!det.more) break;
        }
      }
      if (!j.more) break;
    }
  }
}

async function tiktok(lojaId: string, m: Mapa) {
  const { data: cr } = await db.from("credenciais_lojas").select("token_acesso, expira_em, dados_extras").eq("loja_id", lojaId).maybeSingle();
  if (!cr || new Date(cr.expira_em).getTime() < Date.now() + 60_000) throw new Error("conexão precisa ser refeita");
  const ex: any = cr.dados_extras ?? {};
  const k = ex.app_key;
  const s = Deno.env.get(`TIKTOK_SECRET_${k}`) ?? Deno.env.get("TIKTOK_APP_SECRET") ?? "";
  const cred = { token: cr.token_acesso, cipher: ex.shop_cipher, k, s };
  for (const status of ["ONGOING", "NOT_START"]) {
    const j: any = await tts("POST", "/promotion/202309/activities/search", cred, {}, { status, page_size: 100 });
    for (const a of j.activities ?? []) {
      const chave = String(a.id), dados = { tipo: String(a.activity_type ?? "promocao"), nome: a.title ?? null, fim: iso(a.end_time) };
      soma(m, chave, dados);
      const d: any = await tts("GET", `/promotion/202309/activities/${a.id}`, cred, {});
      for (const p of d.products ?? []) soma(m, chave, dados, String(p.id));
    }
  }
}

Deno.serve(async (req) => {
  if (req.headers.get("x-fin-token") !== await segredo()) return resp({ ok: false }, 401);
  const corpo: any = await req.json().catch(() => ({}));
  const { data: loja } = await db.from("lojas").select("id, apelido, marketplace").eq("id", corpo.loja_id ?? "").maybeSingle();
  if (!loja) return resp({ ok: false, erro: "loja não encontrada" }, 400);
  const m: Mapa = new Map(), avisos: any = {};
  const agora = new Date().toISOString();
  try {
    if (loja.marketplace === "mercado_livre") await ml(loja.id, m, avisos);
    else if (loja.marketplace === "shopee") await shopee(loja.id, m);
    else if (loja.marketplace === "tiktok_shop") await tiktok(loja.id, m);
    const linhas = [...m].map(([chave, p]) => ({ loja_id: loja.id, chave, tipo: p.tipo, nome: p.nome, fim: p.fim, itens: [...p.itens], visto_em: agora }));
    if (linhas.length) {
      const { error } = await db.from("gv_promocoes").upsert(linhas, { onConflict: "loja_id,chave" });
      if (error) throw new Error(error.message);
    }
    // o que não foi lido já entrou de novo acima; o resto que sobrou não existe mais
    await db.from("gv_promocoes").delete().eq("loja_id", loja.id).lt("visto_em", agora);
  } catch (e) { avisos.erro = (e as Error).message.slice(0, 250); }
  return resp({ gv_promos: true, loja: loja.apelido, mkt: loja.marketplace, promocoes: m.size, avisos });
});
