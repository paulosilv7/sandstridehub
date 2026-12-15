-- Disk IO (15/12/2026). Diagnóstico: ~90% da escrita em disco era arquivo temporário (~7-13 GB/dia).
-- Causa principal: o monitoramento do próprio Supabase ordena o pg_stat_statements inteiro (~5 mil consultas, 2 MB de texto)
-- com work_mem de 2 MB e despeja em disco a cada rodada. Zerar as estatísticas a cada 2 h mantém essa ordenação na memória.
-- Causa secundária: consultas pesadas do hub (metas, financeiro, lucro) ordenando em disco. Mais memória só para elas.
-- Nenhuma das mudanças altera dados ou resultados.
alter function public.metas_atualizar_auto() set work_mem = '32MB';
alter function public.financeiro_vendas(date,date) set work_mem = '32MB';
alter function public.financeiro_vendas_previa(date,date) set work_mem = '32MB';
alter function public.financeiro_fornecedores(date,date) set work_mem = '32MB';
alter function public.lucro_calcular_dia(date) set work_mem = '32MB';
alter function public.lucro_painel(date) set work_mem = '32MB';
alter function public.ads_resumo(date,date) set work_mem = '32MB';
alter function public.ads_vendas_total(date,date) set work_mem = '32MB';
alter function public.lucro_prejuizo_candidatos(timestamptz, interval) set work_mem = '32MB';
alter function public.central_placar_auto(date) set work_mem = '32MB';
alter role authenticated set work_mem = '8MB';
alter role service_role set work_mem = '8MB';
alter role postgres set work_mem = '8MB';
select cron.schedule('pss-limpar-estatisticas', '13 */2 * * *', $$select pg_stat_statements_reset()$$);
-- Também (08/12): cron-limpar-historico (06:50 UTC) e metas-atualizar-auto a cada 30 min.
