// Acesso às funções do Financeiro: agendador do banco (x-fin-token) ou Paulo e Lucas logados.
// deno-lint-ignore-file no-explicit-any
export const PERMITIDOS_FIN = new Set(["0cd665bf-e4fb-4087-91a7-e5312cbafe6a", "ebccd17d-16d7-46cc-82cd-1622c3fd254d"]);

export async function segredoFin(db: any): Promise<string> {
  const { data } = await db.from("lucro_segredo").select("valor").limit(1).maybeSingle();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("telegram:" + (data?.valor ?? "")));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}

export async function autorizadoFin(req: Request, db: any, aceitaLogin = true): Promise<boolean> {
  const ft = req.headers.get("x-fin-token");
  if (ft) return ft === await segredoFin(db);
  if (!aceitaLogin) return false;
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return false;
  const { data: u, error } = await db.auth.getUser(jwt);
  return !error && !!u?.user && PERMITIDOS_FIN.has(u.user.id);
}
