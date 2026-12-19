-- Cancelados: cada item passa a trazer o modelo base (kit conta no modelo de dentro) e a marca, lida do cadastro do Estoque (est_produtos), com lucro_produtos.marca como reserva (19/12/2026).
create or replace function public.cancelados_lista(p_de date default (current_date - 14)) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.tem_acesso('cancelados') then raise exception 'sem acesso'; end if;
  return coalesce((
    select jsonb_agg(x order by (x->>'detectado_em') desc)
    from (
      select jsonb_build_object(
        'id', c.pedido_id,
        'dia', (c.detectado_em at time zone 'America/Sao_Paulo')::date,
        'detectado_em', c.detectado_em,
        'conferido_em', c.conferido_em,
        'conferido_nome', c.conferido_nome,
        'marketplace', l.marketplace,
        'loja', coalesce(l.apelido, l.nome),
        'pedido', p.pedido_externo,
        'vendido_em', p.pago_em,
        'pares', coalesce((select sum(i.quantidade * coalesce(pr.pares,1)) from public.lucro_itens i left join public.lucro_produtos pr on pr.id = i.produto_id where i.pedido_id = p.id),0),
        'itens', coalesce((
          select jsonb_agg(jsonb_build_object(
            'modelo', coalesce(pr.nome, i.titulo),
            'base', coalesce(nullif(regexp_replace(coalesce(pr.nome, i.titulo), '^Kit( [0-9])? ', ''), ''), coalesce(pr.nome, i.titulo)),
            'marca', coalesce((select e.marca from public.est_produtos e where e.marca is not null and (upper(e.produto) = upper(regexp_replace(coalesce(pr.nome, i.titulo), '^Kit( [0-9])? ', '')) or upper(e.produto) like upper(regexp_replace(coalesce(pr.nome, i.titulo), '^Kit( [0-9])? ', '')) || ' %') order by e.ativo desc limit 1), pr.marca),
            'cor', nullif(btrim(split_part(i.sku,'|',2)),''),
            'num', nullif(btrim(split_part(i.sku,'|',3)),''),
            'qtd', i.quantidade,
            'pares', i.quantidade * coalesce(pr.pares,1),
            'kit', coalesce(pr.eh_kit,false)) order by i.criado_em)
          from public.lucro_itens i left join public.lucro_produtos pr on pr.id = i.produto_id where i.pedido_id = p.id), '[]'::jsonb)
      ) as x
      from public.cancelados_conferencia c
      join public.lucro_pedidos p on p.id = c.pedido_id
      join public.lojas l on l.id = p.loja_id
      where c.conferido_em is null or (c.detectado_em at time zone 'America/Sao_Paulo')::date >= p_de
    ) t
  ), '[]'::jsonb);
end $$;
revoke all on function public.cancelados_lista(date) from public, anon;
grant execute on function public.cancelados_lista(date) to authenticated;
