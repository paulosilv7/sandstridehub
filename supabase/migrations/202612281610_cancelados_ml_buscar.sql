-- Busca, a cada 5 minutos, os cancelamentos do Mercado Livre pela data do cancelamento.
select cron.schedule('cancelados-ml-buscar', '1-59/5 * * * *', $cron$
select net.http_post(url := 'https://imlgfmaqmzfonvbmlwpd.supabase.co/functions/v1/cancelados-ml-buscar',
  headers := jsonb_build_object('Content-Type','application/json','x-lucro-token', (select valor from public.lucro_segredo limit 1)),
  body := '{}'::jsonb, timeout_milliseconds := 90000)
$cron$);
