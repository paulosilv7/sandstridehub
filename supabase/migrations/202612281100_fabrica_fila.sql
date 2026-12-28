-- Fila de carga do caderno da fabrica (historico de PDFs). Dados chegam por fabrica_fila_enviar (pagina carga.html)
-- e sao resolvidos para pedidos por fabrica_fila_processar.
create table if not exists public.fabrica_fila (
  id bigserial primary key,
  tipo text not null check (tipo in ('ml','sh','tk')),
  ref text not null,
  cliente text,
  skus jsonb not null default '[]',
  lote text not null,
  pg int,
  enviado_em timestamptz not null,
  via text,
  status text,
  criado_em timestamptz not null default now()
);
create index if not exists fabrica_fila_ord on public.fabrica_fila (enviado_em, lote, pg);
alter table public.fabrica_fila enable row level security;
revoke all on public.fabrica_fila from anon, authenticated;

create table if not exists public.fabrica_tiktok_rastreio (
  rastreio text primary key,
  pedido_externo text not null,
  loja text
);
alter table public.fabrica_tiktok_rastreio enable row level security;
revoke all on public.fabrica_tiktok_rastreio from anon, authenticated;

create or replace function public.fabrica_fila_enviar(p_itens jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.tem_acesso('cancelados') then raise exception 'sem acesso'; end if;
  insert into fabrica_fila(tipo, ref, cliente, skus, lote, pg, enviado_em, via)
  select x->>'t', x->>'ref', nullif(x->>'cliente',''), coalesce(x->'skus','[]'::jsonb), x->>'lote', (x->>'pg')::int, (x->>'dt')::timestamptz, x->>'via'
  from jsonb_array_elements(p_itens) x;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.fabrica_fila_enviar(jsonb) from public, anon;
grant execute on function public.fabrica_fila_enviar(jsonb) to authenticated;
