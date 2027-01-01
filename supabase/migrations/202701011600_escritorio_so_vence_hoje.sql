-- Regra do Paulo (01/01/2027): o quadro e os avisos só mostram pedido que atrasa se não sair hoje (ou já atrasado).
-- Prazo e situação vêm do marketplace (esc_envios), também para Shopee e TikTok. O alerta de etiquetas continua olhando todos.
do $$
declare f text;
begin
  f := pg_get_functiondef('esc_operacao'::regproc);
  f := replace(f, $a$or (l.marketplace, p.status) in (('shopee','READY_TO_SHIP'),('shopee','PROCESSED'),('tiktok_shop','AWAITING_SHIPMENT'),('tiktok_shop','AWAITING_COLLECTION')))),$a$,
    $b$or (coalesce(e.situacao, 'falta') = 'falta' and (l.marketplace, p.status) in (('shopee','READY_TO_SHIP'),('shopee','PROCESSED'),('shopee','RETRY_SHIP'),('tiktok_shop','AWAITING_SHIPMENT'),('tiktok_shop','AWAITING_COLLECTION'))))),$b$);
  f := replace(f, $a$  et as ($a$, $b$  v as (select y.* from y where prazo < (((select d from hoje) + 1)::timestamp at time zone 'America/Sao_Paulo')),
  et as ($b$);
  f := replace(f, $a$'total', (select count(*) from x),$a$, $b$'total', (select count(*) from v), 'criterio', 'Só pedidos que atrasam se não saírem hoje (ou já atrasados). Os que vencem depois não entram nestas contagens.',$b$);
  f := replace(f, $a$from y where enviado_em is null and espera is not true)$a$, $b$from v where enviado_em is null and espera is not true)$b$);
  f := replace(f, $a$from y where espera),$a$, $b$from v where espera),$b$);
  f := replace(f, $a$from x where enviado_em is not null)$a$, $b$from v where enviado_em is not null)$b$);
  f := replace(f, $a$re from x where (enviado_em$a$, $b$re from v where (enviado_em$b$);
  if f not like '%coalesce(e.situacao, ''falta'')%' or f not like '%v as (select y.*%' or f not like '%count(*) from v)%' or f not like '%from v where enviado_em is null and espera%'
    or f not like '%from v where espera)%' or f not like '%from v where enviado_em is not null)%' or f not like '%re from v where%' then raise exception 'esc_operacao mudou'; end if;
  execute f;
end $$;

select cron.schedule('gerente-envios-outros', '8,28,48 9-23 * * *', $c$
  select net.http_post(url := 'https://imlgfmaqmzfonvbmlwpd.supabase.co/functions/v1/gerente-envios',
    headers := jsonb_build_object('Content-Type','application/json','x-fin-token',(select substr(encode(sha256(convert_to('telegram:'||valor,'UTF8')),'hex'),1,48) from lucro_segredo limit 1)),
    body := jsonb_build_object('loja_id', l.id), timeout_milliseconds := 100000)
  from public.lojas l where l.ativa and l.marketplace in ('shopee','tiktok_shop') $c$);
