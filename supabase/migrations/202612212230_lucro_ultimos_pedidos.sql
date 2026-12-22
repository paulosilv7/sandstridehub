-- Ultimos N pedidos do dia no Lucro ao vivo (produto, loja, hora, lucro).
-- Mesma conta de lucro de lucro_painel (rateio de frete/taxas por pack), so filtrando o dia de hoje.
create or replace function public.lucro_ultimos_pedidos(p_n int default 5, p_dia date default null)
returns jsonb
language plpgsql stable security definer
set search_path to 'public'
set work_mem to '32MB'
as $function$
declare
  hoje date := coalesce(p_dia, (now() at time zone 'America/Sao_Paulo')::date);
  r jsonb;
begin
  if not public.tem_acesso('lucro') then raise exception 'sem permissão'; end if;
  with base as (
    select p.id, coalesce(p.dados->>'pack_id', p.dados->>'envio_id', p.id::text) as pk, p.pago_em,
           (select sum(i.quantidade * i.preco_unitario) from public.lucro_itens i where i.pedido_id = p.id) as v,
           (select coalesce(bool_and(coalesce(pr.marca,'') = 'Pechincha Livre'), false)
              from public.lucro_itens i left join public.lucro_produtos pr on pr.id = i.produto_id where i.pedido_id = p.id) as pech
      from public.lucro_pedidos p
     where p.cancelado_em is null and not p.aguardando_dados and (not p.frete_pendente or public.lucro_frete_ref(p.id) is not null)
       and coalesce(p.dados->>'pack_id', p.dados->>'envio_id', p.id::text) in
           (select coalesce(q.dados->>'pack_id', q.dados->>'envio_id', q.id::text) from public.lucro_pedidos q where q.dia = hoje)
  ), ordem as (
    select id, pk,
           (row_number() over (partition by pk order by pago_em, id) = 1) as primeiro,
           case when sum(v) over (partition by pk) > 0 then v / sum(v) over (partition by pk)
                else 1.0 / count(*) over (partition by pk) end as s,
           bool_and(pech) over (partition by pk) as pk_pech
      from base
  ), it as (
    select p.id as pid, p.loja_id, p.dia, p.pago_em, p.pedido_externo,
           p.taxa_marketplace, case when p.frete_pendente then public.lucro_frete_ref(p.id) / nullif(coalesce(o.s, 1), 0) else p.frete_vendedor end as frete_vendedor, coalesce(p.aliquota_imposto, 0) as aliq,
           coalesce(p.custos_gerais_par, 0) as gp, coalesce(p.custos_gerais_pedido, 0) as gpd0,
           coalesce(p.desconto_vendedor, 0) as dv,
           coalesce(o.s, 1) as fsh, coalesce(o.primeiro, true) as prim, coalesce(o.pk_pech, false) as pk_pech,
           i.produto_id, coalesce(pr.nome, i.titulo) as pnome, i.quantidade,
           i.quantidade * i.preco_unitario as fat,
           i.quantidade * coalesce(pr.pares, 1) as pares,
           i.quantidade * public.lucro_custo_em(i.produto_id, p.dia) as custo,
           (i.produto_id is null or public.lucro_custo_em(i.produto_id, p.dia) is null) as pend
      from public.lucro_pedidos p
      join public.lucro_itens i on i.pedido_id = p.id
      left join public.lucro_produtos pr on pr.id = i.produto_id
      left join ordem o on o.id = p.id
     where p.dia = hoje and p.cancelado_em is null and public.lucro_pedido_confirmado((select lj.marketplace from public.lojas lj where lj.id = p.loja_id), p.frete_pendente, p.aguardando_dados, p.dados, p.taxa_marketplace) and not p.aguardando_dados and (not p.frete_pendente or public.lucro_frete_ref(p.id) is not null)
  ), ped as (
    select pid, loja_id, min(pago_em) as pago_em, max(pedido_externo) as ext,
           max(taxa_marketplace) as taxa, max(frete_vendedor) * coalesce(max(fsh), 1) as frete, max(aliq) as aliq,
           sum(fat) as fat_bruto, max(dv) as dv, sum(pares) as pares, coalesce(sum(custo), 0) as custo, bool_or(pend) as pend, max(gp) as gp,
           case when bool_or(prim)
                then max(gpd0) - case when bool_or(pk_pech) then coalesce(public.lucro_valor_geral(loja_id, min(dia), 'Embalagem'), 0) else 0 end
                else 0 end as gpd,
           string_agg(distinct pnome, ' + ') as produtos, sum(quantidade) as qtd,
           (array_agg(produto_id) filter (where produto_id is not null))[1] as prod1
      from it group by pid, loja_id
  ), ult as (
    select * from ped order by pago_em desc limit greatest(least(coalesce(p_n, 5), 20), 1)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', u.pid, 'pedido', u.ext, 'pago_em', u.pago_em, 'loja', l.apelido, 'mkt', l.marketplace,
      'produto', u.produtos, 'produto_id', u.prod1, 'qtd', u.qtd, 'pares', u.pares, 'fat', u.fat_bruto - u.dv,
      'lucro', case when u.pend then null else (u.fat_bruto - u.dv) * (1 - u.aliq) - u.custo - u.taxa - u.frete - (u.pares * u.gp + u.gpd) end
    ) order by u.pago_em desc), '[]'::jsonb) into r
  from ult u join public.lojas l on l.id = u.loja_id;
  return r;
end $function$;
grant execute on function public.lucro_ultimos_pedidos(int, date) to authenticated;
