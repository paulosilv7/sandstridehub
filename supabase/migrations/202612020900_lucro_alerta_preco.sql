-- Alerta urgente de preço errado / prejuízo no Lucro ao vivo (Mercado Livre).
-- Corpos aplicados no banco via migrações lucro_alerta_preco_detector e lucro_alerta_preco_tabelas:
--   função lucro_prejuizo_candidatos(p_ate, p_janela): anúncios com 5+ pedidos na última hora com prejuízo médio pior que R$ 2,
--     ou 3+ pedidos com preço médio mais de 15% abaixo da mediana dos 7 dias anteriores;
--   tabelas lucro_alertas e lucro_preco_intencional; RPC lucro_preco_intencional_marcar(loja, anuncio, horas, motivo);
--   configuracoes.lucro_alerta_pausa_auto ('sim' pausa o anúncio sozinho; 'nao' só avisa).
-- Agendador (minutos 03, 08, 13... depois da sincronização dos pedidos):
-- select cron.schedule('lucro-alerta-preco', '3-59/5 * * * *', $$select net.http_post(url:='https://imlgfmaqmzfonvbmlwpd.supabase.co/functions/v1/lucro-alerta-preco', headers:=jsonb_build_object('Content-Type','application/json','x-lucro-token',(select valor from public.lucro_segredo limit 1)), body:='{}'::jsonb, timeout_milliseconds:=60000)$$);
-- Funções: supabase/functions/lucro-alerta-preco (nova) e push-enviar (tipo "urgente").
select 1;
