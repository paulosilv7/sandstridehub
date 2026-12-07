-- Faturamento unico: Lucro, Placar, Metas e painel ao vivo seguem o Financeiro.
-- So conta pedido com taxa real confirmada pelo marketplace (criterio unico: lucro_pedido_confirmado).
-- Aplicada via apply_migration 'faturamento_so_taxa_confirmada'. financeiro_vendas, lucro_calcular_dia e
-- lucro_painel foram reescritas trocando apenas o criterio; copia das versoes antigas em zz_backup_funcoes_30_11.
create or replace function public.lucro_pedido_confirmado(p public.lucro_pedidos)
returns boolean language sql stable security definer set search_path to 'public' as $f$
  select case when l.marketplace = 'mercado_livre'
    then (not p.frete_pendente and not p.aguardando_dados and p.dados ? 'taxas_item' and p.taxa_marketplace > 0
          and (p.dados->>'envio_id' is null or jsonb_typeof(p.dados->'custo_envio') = 'object'))
    else coalesce(p.dados->>'fonte_taxas','') = 'real' end
  from public.lojas l where l.id = p.loja_id
$f$;
-- financeiro_vendas: real_ok = lucro_pedido_confirmado(p)
-- lucro_calcular_dia e lucro_painel: "and public.lucro_pedido_confirmado(p)" no filtro dos itens
-- 07/12: versao rapida (migration faturamento_criterio_rapido): a funcao recebe colunas, nao a linha inteira,
-- porque a versao com linha inteira estourava o tempo (financeiro_vendas lia todos os pedidos) e a tela de Despesas/Vendas nao abria.
-- lucro_pedido_confirmado(mkt, frete_pendente, aguardando_dados, dados, taxa)
