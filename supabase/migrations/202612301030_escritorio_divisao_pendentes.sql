-- Regra do Paulo (30/12/2026): pendente que está na etiqueta mandada é da fábrica; todo o resto é nosso, sem olhar a marca. Corte da fábrica às 13h.
create or replace function public.esc_operacao() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  with hoje as (select (now() at time zone 'America/Sao_Paulo')::date d),
  falta as materialized (
    select p.id, l.marketplace mkt, coalesce(l.apelido, l.nome) loja, p.pago_em pago, e.prazo, e.substatus,
      fe.enviado_em, jsonb_array_length(coalesce(fe.reenvios, '[]')) re
    from lucro_pedidos p join lojas l on l.id = p.loja_id
    left join esc_envios e on e.pedido_id = p.id left join fabrica_envios fe on fe.pedido_id = p.id
    where p.cancelado_em is null and p.dia > (select d from hoje) - 32
      and ((l.marketplace = 'mercado_livre' and (e.situacao = 'falta' or (e.pedido_id is null and p.pago_em > now() - interval '3 days' and p.dados->>'envio_status' = 'ready_to_ship' and coalesce(p.dados->>'envio_substatus', '') <> 'buffered')))
        or (l.marketplace, p.status) in (('shopee','READY_TO_SHIP'),('shopee','PROCESSED'),('tiktok_shop','AWAITING_SHIPMENT'),('tiktok_shop','AWAITING_COLLECTION')))),
  x as materialized (
    select f.*, i.sku, i.pares, i.marca from falta f cross join lateral (
      select string_agg(it.sku, ' + ' order by it.sku) sku, coalesce(sum(it.quantidade * coalesce(pr.pares, 1)), 0) pares,
        case when bool_or(it.sku ~* '_PCL' or upper(pr.marca) = 'PECHINCHA LIVRE') then 'Pechincha' when bool_or(it.sku ~* '_WBX' or upper(pr.marca) = 'W-BOX') then 'W-BOX'
          when bool_or(it.sku ~* 'DRJ|DARUJ' or upper(pr.marca) = 'DARUJ') then 'Daruj' else 'Sandstride' end marca
      from lucro_itens it left join lucro_produtos pr on pr.id = it.produto_id where it.pedido_id = f.id) i),
  et as (
    select r.postado_em, r.lote, r.recebido_em, r.lido_em, coalesce(r.falhas, 0) falhas,
      (select count(*) from fabrica_fila q where q.enviado_em = r.postado_em and q.lote = r.lote) total,
      (select count(*) from fabrica_fila q where q.enviado_em = r.postado_em and q.lote = r.lote and q.status = 'sem_pedido') sem
    from fabrica_leituras r where (r.postado_em at time zone 'America/Sao_Paulo')::date = (select d from hoje)
      and not (r.lido_em is null and exists (select 1 from fabrica_leituras z where z.postado_em = r.postado_em and z.lido_em is not null)))
  select jsonb_build_object(
    'total', (select count(*) from x),
    'nossos', (select coalesce(jsonb_agg(jsonb_build_object('mkt', mkt, 'loja', loja, 'sku', sku, 'pares', pares, 'marca', marca, 'pago', pago, 'prazo', prazo) order by prazo nulls last, pago), '[]') from x where enviado_em is null),
    'fora', '[]'::jsonb, -- só para telas abertas antes da troca
    'novos', (select count(*) from x where enviado_em is null and marca = 'Pechincha' and pago > coalesce((select max(postado_em) from et), '-infinity')
      and (pago at time zone 'America/Sao_Paulo') < (select d from hoje) + time '13:00'),
    'fabrica', (select jsonb_build_object(
        'hoje', count(*) filter (where (enviado_em at time zone 'America/Sao_Paulo')::date = (select d from hoje)),
        'hoje_pares', coalesce(sum(pares) filter (where (enviado_em at time zone 'America/Sao_Paulo')::date = (select d from hoje)), 0),
        'antes', count(*) filter (where (enviado_em at time zone 'America/Sao_Paulo')::date < (select d from hoje)),
        'antes_pares', coalesce(sum(pares) filter (where (enviado_em at time zone 'America/Sao_Paulo')::date < (select d from hoje)), 0)) from x where enviado_em is not null),
    'atrasados', (select coalesce(jsonb_agg(to_jsonb(z)), '[]') from (select mkt, loja, sku, pares, prazo, enviado_em mandado, re from x where (enviado_em at time zone 'America/Sao_Paulo')::date < (select d from hoje) order by enviado_em limit 15) z),
    'etiquetas', (select coalesce(jsonb_agg(jsonb_build_object('lote', lote, 'postado', postado_em, 'recebido', recebido_em, 'lido', lido_em, 'falhas', falhas, 'total', total, 'sem', sem) order by postado_em), '[]') from et),
    'lido_ml', (select max(lido_em) from esc_envios))
$$;

create or replace function public.esc_etiquetas_problemas(o jsonb) returns table (chave text, titulo text, texto text)
language sql stable set search_path to 'public' as $$
  with e as (select (i->>'postado')::timestamptz p, to_char((i->>'postado')::timestamptz at time zone 'America/Sao_Paulo', 'HH24"h"MI') h, nullif(i->>'lote', '') lote, i from jsonb_array_elements(o->'etiquetas') i)
  select 'etq:naolido:' || extract(epoch from p)::bigint, 'Etiquetas das ' || h || ' não foram lidas',
    'O arquivo' || coalesce(' "' || lote || '"', '') || ' chegou no grupo da Pechincha e o sistema não conseguiu ler. Os pedidos dele não estão ligados à fábrica.'
    from e where i->>'lido' is null and (i->>'recebido')::timestamptz < now() - interval '10 minutes'
  union all
  select 'etq:sem:' || extract(epoch from p)::bigint, (i->>'sem') || ' de ' || (i->>'total') || ' etiquetas das ' || h || ' sem pedido',
    'O sistema leu o arquivo' || coalesce(' "' || lote || '"', '') || ', mas não achou o pedido destas etiquetas: ' ||
      coalesce((select string_agg(coalesce(q.cliente, 'sem nome') || ' (' || q.ref || ')', ', ') from (select cliente, ref from fabrica_fila q where q.enviado_em = e.p and q.status = 'sem_pedido' limit 8) q), 'sem detalhe') || '.'
    from e where (i->>'sem')::int > 0 and (i->>'lido')::timestamptz < now() - interval '10 minutes'
  union all
  select 'etq:pagina:' || extract(epoch from p)::bigint, (i->>'falhas') || case when (i->>'falhas')::int = 1 then ' página' else ' páginas' end || ' das etiquetas das ' || h || ' sem leitura',
    'No arquivo' || coalesce(' "' || lote || '"', '') || ', ' || (i->>'total') || ' etiquetas foram ligadas e ' || (i->>'falhas') || ' não deram para ler.'
    from e where (i->>'falhas')::int > 0
  union all
  select 'etq:nenhum:' || (now() at time zone 'America/Sao_Paulo')::date, 'Nenhuma etiqueta chegou no grupo hoje',
    'Há ' || (o->>'novos') || ' pedidos da Pechincha com etiqueta pronta e nenhum arquivo lido no grupo até agora. Se você já mandou, o leitor do WhatsApp pode estar parado.'
    where not exists (select 1 from e) and (o->>'novos')::int > 0
      and extract(isodow from now() at time zone 'America/Sao_Paulo') < 6 and (now() at time zone 'America/Sao_Paulo')::time > '10:30'
  union all
  select 'etq:tarde:' || (now() at time zone 'America/Sao_Paulo')::date, 'As etiquetas das 13h não chegaram',
    'Há ' || (o->>'novos') || ' pedidos da Pechincha que entraram depois do arquivo da manhã e nenhum arquivo novo foi lido no grupo. Se você já mandou, o leitor do WhatsApp pode estar parado. Sem o arquivo, eles contam como nossos.'
    where exists (select 1 from e) and not exists (select 1 from e where (p at time zone 'America/Sao_Paulo')::time > '12:00') and (o->>'novos')::int > 0
      and extract(isodow from now() at time zone 'America/Sao_Paulo') < 6 and (now() at time zone 'America/Sao_Paulo')::time > '14:15'
$$;
