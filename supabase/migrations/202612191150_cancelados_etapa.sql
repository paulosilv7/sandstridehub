-- Cancelados: etapa em que o envio estava quando o pedido cancelou (19/12/2026).
-- nao_impresso = etiqueta nunca impressa (fácil de abater); impresso = etiqueta impressa (pode estar embalado);
-- postado = pacote já coletado/enviado; entregue = foi entregue e depois virou cancelado (devolução); sem_dado = Shopee/TikTok.
-- Quem preenche: Edge Function cancelados-etapa (lê o histórico do envio no Mercado Livre), chamada pelo agendador a cada 5 minutos.
alter table public.cancelados_conferencia
  add column if not exists etapa text,
  add column if not exists impresso_em timestamptz,
  add column if not exists etapa_conferida_em timestamptz;
alter table public.cancelados_conferencia drop constraint if exists cancelados_conferencia_etapa_check;
alter table public.cancelados_conferencia add constraint cancelados_conferencia_etapa_check check (etapa in ('nao_impresso','impresso','postado','entregue','sem_dado'));
create index if not exists cancelados_conferencia_etapa_pend on public.cancelados_conferencia (detectado_em) where etapa is null;
-- cancelados_lista passou a devolver 'etapa' (coalesce 'verificando') e 'impresso_em'; ver função no banco.
-- Agendador (chave lida do banco em tempo de execução, nunca escrita aqui):
-- select cron.schedule('cancelados-etapa','2-59/5 * * * *', $$select net.http_post(url:='https://imlgfmaqmzfonvbmlwpd.supabase.co/functions/v1/cancelados-etapa', headers:=jsonb_build_object('Content-Type','application/json','x-lucro-token',(select valor from public.lucro_segredo limit 1)), body:='{"limite":60}'::jsonb, timeout_milliseconds:=60000) where public.corujao_pode(2)$$);
