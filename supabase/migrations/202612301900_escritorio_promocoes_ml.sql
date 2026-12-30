-- Etapa 5: análise diária das campanhas do ML pelo gerente de vendas (gerente-preco {analisar:true}).
do $$
declare d text := pg_get_functiondef('public.esc_sugerir'::regproc);
begin
  d := replace(d, $a$tipo not in ('ensinar','analise')$a$, $b$tipo not in ('ensinar','analise','preco_ml')$b$);
  if position('preco_ml' in d) = 0 then raise exception 'esc_sugerir não foi alterada'; end if;
  execute d;
end $$;
create or replace function public.g_promo_base(p_n int default 25)
returns table(loja_id uuid, loja text, anuncio text, vendidos bigint, produto text, custo numeric, pares int, imposto numeric, cg_par numeric, cg_pedido numeric)
language sql stable security definer set search_path = public as $$
  with v as (
    select p.loja_id, i.anuncio_id, i.produto_id, i.sku, i.quantidade, p.dia, p.aliquota_imposto, p.custos_gerais_par, p.custos_gerais_pedido, p.pago_em
    from lucro_itens i join lucro_pedidos p on p.id = i.pedido_id join lojas l on l.id = p.loja_id
    where l.marketplace = 'mercado_livre' and l.ativa and p.cancelado_em is null and p.dia > current_date - 30 and i.anuncio_id like 'MLB%' and i.produto_id is not null)
  select v.loja_id, l.nome, v.anuncio_id, sum(v.quantidade),
    (array_agg(pr.nome order by v.pago_em desc))[1] || coalesce(' ' || lower(mode() within group (order by nullif(trim(split_part(v.sku, '|', 2)), ''))), ''),
    round(sum(lucro_custo_em(v.produto_id, v.dia) * v.quantidade) / sum(v.quantidade), 2),
    max(coalesce(pr.pares, 1))::int,
    (array_agg(v.aliquota_imposto order by v.pago_em desc))[1],
    (array_agg(v.custos_gerais_par order by v.pago_em desc))[1],
    (array_agg(v.custos_gerais_pedido order by v.pago_em desc))[1]
  from v join lojas l on l.id = v.loja_id join lucro_produtos pr on pr.id = v.produto_id
  group by v.loja_id, l.nome, v.anuncio_id order by 4 desc limit p_n
$$;
revoke all on function public.g_promo_base(int) from public, anon, authenticated;
grant execute on function public.g_promo_base(int) to service_role;
-- todo dia às 7h45 de São Paulo
select cron.schedule('gerente-promocoes', '45 10 * * *', $$
  select net.http_post(url := 'https://imlgfmaqmzfonvbmlwpd.supabase.co/functions/v1/gerente-preco',
    headers := jsonb_build_object('Content-Type','application/json','x-fin-token',(select substr(encode(sha256(convert_to('telegram:'||valor,'UTF8')),'hex'),1,48) from lucro_segredo limit 1)),
    body := '{"analisar":true}'::jsonb, timeout_milliseconds := 120000)
$$);
