-- Cancelados: a origem (Fabrica/Nosso) so vale para pedidos vendidos a partir do inicio do caderno (01/12/2026).
-- Antes disso: origem nula (sem tag).
insert into public.cancelados_config(chave, valor) values ('fabrica_inicio', '2026-12-01 00:00:00-03')
on conflict (chave) do update set valor = excluded.valor;
do $$
declare d text;
begin
  select pg_get_functiondef('public.cancelados_lista(date)'::regprocedure) into d;
  if d like '%fabrica_inicio%' then return; end if;
  d := replace(d, 'then ''fabrica'' else ''nosso'' end,',
    'then ''fabrica'' when p.pago_em >= coalesce((select valor from public.cancelados_config where chave = ''fabrica_inicio''), ''-infinity''::timestamptz) then ''nosso'' else null end,');
  if d not like '%fabrica_inicio%' then raise exception 'substituicao falhou'; end if;
  execute d;
end $$;
