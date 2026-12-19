-- Cancelados: lista simples dos pedidos cancelados para a equipe abater nas notas (19/12/2026).
-- A hora do cancelamento do Mercado Livre vem igual à da venda, então guardamos a hora em que o sistema percebeu.
create table if not exists public.cancelados_conferencia (
  pedido_id uuid primary key references public.lucro_pedidos(id) on delete cascade,
  detectado_em timestamptz not null default now(),
  conferido_em timestamptz,
  conferido_por uuid,
  conferido_nome text
);
create index if not exists cancelados_conf_detectado on public.cancelados_conferencia (detectado_em desc);
create index if not exists cancelados_conf_pendente on public.cancelados_conferencia (detectado_em) where conferido_em is null;
alter table public.cancelados_conferencia enable row level security;
drop policy if exists "le cancelados" on public.cancelados_conferencia;
create policy "le cancelados" on public.cancelados_conferencia for select to authenticated using ((select public.tem_acesso('cancelados')));

-- registra o pedido na hora em que ele passa a cancelado (qualquer marketplace)
create or replace function public.cancelados_registrar() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if lower(coalesce(new.status,'')) in ('cancelled','canceled') then
    insert into public.cancelados_conferencia (pedido_id) values (new.id) on conflict (pedido_id) do nothing;
  end if;
  return new;
end $$;
revoke all on function public.cancelados_registrar() from public, anon, authenticated;
drop trigger if exists cancelados_registrar on public.lucro_pedidos;
create trigger cancelados_registrar after insert or update of status on public.lucro_pedidos
  for each row execute function public.cancelados_registrar();

-- lista: tudo o que está pendente + o que foi percebido desde p_de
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

-- marca ou desmarca "abati na nota"
create or replace function public.cancelados_marcar(p_ids uuid[], p_feito boolean) returns integer
language plpgsql security definer set search_path to 'public' as $$
declare n integer; nome text;
begin
  if not public.tem_acesso('cancelados') then raise exception 'sem acesso'; end if;
  select e.nome into nome from public.equipe e where e.usuario_id = auth.uid();
  if p_feito then
    update public.cancelados_conferencia set conferido_em = now(), conferido_por = auth.uid(), conferido_nome = nome
      where pedido_id = any(p_ids) and conferido_em is null;
  else
    update public.cancelados_conferencia set conferido_em = null, conferido_por = null, conferido_nome = null
      where pedido_id = any(p_ids) and conferido_em is not null;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.cancelados_lista(date) from public, anon;
revoke all on function public.cancelados_marcar(uuid[], boolean) from public, anon;
grant execute on function public.cancelados_lista(date) to authenticated;
grant execute on function public.cancelados_marcar(uuid[], boolean) to authenticated;

-- histórico dos últimos 7 dias: ML usa a última atualização (a hora de cancelamento dele é a da venda); os outros usam a hora de cancelamento deles
insert into public.cancelados_conferencia (pedido_id, detectado_em)
select p.id, case when l.marketplace = 'mercado_livre' then p.atualizado_em else coalesce(p.cancelado_em, p.atualizado_em) end
from public.lucro_pedidos p join public.lojas l on l.id = p.loja_id
where lower(coalesce(p.status,'')) in ('cancelled','canceled')
  and (case when l.marketplace = 'mercado_livre' then p.atualizado_em else coalesce(p.cancelado_em, p.atualizado_em) end) >= (current_date - 7)::timestamptz
on conflict (pedido_id) do nothing;
