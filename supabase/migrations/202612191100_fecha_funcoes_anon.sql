-- Vistoria 2026-12-19: fecha para o papel anon (sem login) as funções SECURITY DEFINER
-- que não checam permissão por dentro. O hub exige login; edge functions e crons usam
-- service_role/postgres e não são afetados. Gatilhos disparam sem precisar de EXECUTE.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as f
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef
      and p.proname in (
        'chat_alerta_estoque','chat_relatorio_semanal','devol_aceite_encerra','devol_achar_caso',
        'devol_arquivar_definitivos','devol_confirmar_ligacao','devol_desfazer_ligacao','devol_evento_aceita',
        'devol_ligar_lote','devol_mensagem_aguarda','devol_religar_lotes','est_sincronizar_custos','est_totais',
        'est_trg_custos','gravar_obs_pedido','lucro_frete_ref','lucro_preco_intencional_marcar','lucro_referencia',
        'lucro_sincronizar_custos_gerais','lucro_sincronizar_imposto','lucro_sincronizar_lucro_par',
        'lucro_trg_catalogo','lucro_trg_custos_gerais','lucro_trg_imposto','metas_atualizar_auto',
        'prec_sincronizar_custos_fornecedor','prec_trg_custos_fornecedor','push_desconhecida','push_meta',
        'push_pendente','rls_automatico','sandy_disparar_assumir','sandy_evitar_escalada_duplicada',
        'sandy_tirar_das_pendentes')
  loop
    execute format('revoke execute on function %s from public, anon', r.f);
  end loop;
end $$;
