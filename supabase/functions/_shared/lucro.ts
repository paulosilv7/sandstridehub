// Gravação do Lucro ao vivo sem reescrever o que não mudou: cada rodada das sincronizações relê pedidos recentes,
// e regravar linhas idênticas enche o disco do banco de escritas inúteis.
// deno-lint-ignore-file no-explicit-any

// Comparação de JSON sem depender da ordem das chaves (o banco reordena as chaves do jsonb).
export function igualJson(a: any, b: any): boolean {
  if (a === b) return true;
  if (a === null || a === undefined || b === null || b === undefined) return (a ?? null) === (b ?? null);
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 1e-9;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => igualJson(x, b[i]));
  }
  if (typeof a === "object") {
    const ks = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of ks) if (!igualJson(a[k], b[k])) return false;
    return true;
  }
  return false;
}

// O pedido gravado é idêntico ao que sairia agora? `ex` precisa trazer os mesmos campos de `linha`.
// cancelado_em usa a hora da última atualização quando a API não informa, então só conta se existe ou não.
export function pedidoIgual(linha: any, ex: any): boolean {
  if (String(ex.status) !== String(linha.status)) return false;
  if (Date.parse(ex.pago_em) !== Date.parse(linha.pago_em)) return false;
  if (!!ex.cancelado_em !== !!linha.cancelado_em) return false;
  for (const k of ["taxa_marketplace", "frete_vendedor", "desconto_vendedor"]) if (Math.abs(Number(ex[k] ?? 0) - Number(linha[k] ?? 0)) > 0.004) return false;
  for (const k of ["frete_pendente", "aguardando_dados"]) if (k in linha && !!ex[k] !== !!linha[k]) return false;
  return igualJson(JSON.parse(JSON.stringify(linha.dados)), ex.dados);
}

type ItemNovo = { pedido_id: string; sku: string | null; anuncio_id: string | null; titulo: string | null; quantidade: number; preco_unitario: number; produto_id?: string };

const chaveItem = (i: any) => [i.sku ?? "", i.anuncio_id ?? "", i.titulo ?? "", Number(i.quantidade), Number(i.preco_unitario).toFixed(2)].join("|");

// Troca os itens do pedido só se mudaram. Devolve quantos itens gravou (0 = nada mudou).
// preservarProduto: mantém o vínculo de produto já feito nos itens que continuam com o mesmo SKU e anúncio.
export async function gravarItens(supabase: any, pedidoId: string, novos: ItemNovo[], preservarProduto = false): Promise<{ gravados: number; erro?: string }> {
  const { data: antigos } = await supabase.from("lucro_itens").select("sku, anuncio_id, titulo, quantidade, preco_unitario, produto_id").eq("pedido_id", pedidoId);
  const velhos = antigos ?? [];
  const a = velhos.map(chaveItem).sort(), b = novos.map(chaveItem).sort();
  if (velhos.length === novos.length && a.every((x: string, i: number) => x === b[i])) return { gravados: 0 };

  const final = novos.map((n) => {
    if (!preservarProduto) return n;
    const velho = velhos.find((v: any) => (v.sku ?? null) === (n.sku ?? null) && (v.anuncio_id ?? null) === (n.anuncio_id ?? null) && v.produto_id);
    return velho ? { ...n, produto_id: velho.produto_id } : n;
  });
  await supabase.from("lucro_itens").delete().eq("pedido_id", pedidoId);
  if (!final.length) return { gravados: 0 };
  const { error } = await supabase.from("lucro_itens").insert(final);
  return error ? { gravados: 0, erro: error.message } : { gravados: final.length };
}
