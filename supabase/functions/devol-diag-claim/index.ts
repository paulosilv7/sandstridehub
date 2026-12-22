// Sonda SEM EFEITO: motivo inválido (XXX), só lê a mensagem de erro de cada formato.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { tokenML } from "./ml.ts";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const J = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const esp = (ms: number) => new Promise((r) => setTimeout(r, ms));
Deno.serve(async (req) => {
  const { data: seg } = await admin.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  if (!seg?.valor || req.headers.get("x-lucro-token") !== seg.valor) return J({ ok: false }, 401);
  const b: any = await req.json().catch(() => ({}));
  const { data: caso } = await admin.from("devol_casos").select("loja_id, pedido").eq("solicitacao_id", String(b.claim)).maybeSingle();
  if (!caso) return J({ ok: false, m: "caso não achado" });
  const tk = await tokenML(admin, caso.loja_id); if (!tk) return J({ ok: false, m: "sem token" });
  const H = { Authorization: `Bearer ${tk}`, Accept: "application/json", "Content-Type": "application/json" };
  const f = async (m: string, path: string, body?: any) => { const r = await fetch(`https://api.mercadolibre.com${path}`, { method: m, headers: H, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, t: (await r.text()).slice(0, 600) }; };
  let g = await f("GET", `/post-purchase/v2/claims/${b.claim}/returns`);
  for (const w of [3000, 6000, 10000]) { if (g.s !== 429) break; await esp(w); g = await f("GET", `/post-purchase/v2/claims/${b.claim}/returns`); }
  let j: any = {}; try { j = JSON.parse(g.t.length >= 600 ? "{}" : g.t); } catch (_) { /* */ }
  const rid = String(j?.id ?? b.rid ?? "");
  const oid = Number(caso.pedido);
  const out: any = { get: { s: g.s, rid, ini: g.t.slice(0, 250) } };
  if (!rid) return J(out);
  const P = `/post-purchase/v1/returns/${rid}/return-review`;
  const X = "XXX";
  out.a = await f("POST", P, { orders: [{ order_id: oid, status: "failed", reason_id: X, message: "sonda", attachments: [] }] });
  out.b = await f("POST", P, { orders: [{ order_id: oid, reason: X, message: "sonda", attachments: [] }] });
  out.c = await f("POST", P, { reason: X, message: "sonda", attachments: [], order_id: oid });
  out.d = await f("POST", P, { orders: [{ order_id: String(oid), status: "failed", reason_id: X, message: "sonda", attachments: [] }] });
  out.e = await f("POST", P, { orders: [{ order_id: oid, status: "failed", reason_id: X, message: "sonda", attachments: [] }], reason_id: X });
  out.f = await f("POST", `/marketplace/v2/claims/${b.claim}/actions/return-review-fail`, { reason: X, message: "sonda", attachments: [], order_id: oid });
  out.g = await f("POST", P, { orders: [{ order_id: oid, status: "failed", reason_id: X, message: "sonda", attachments: ["a.png"] }] });
  return J(out);
});
