-- Cancelados: cada pedido vem com a origem. 'fabrica' = consta no caderno de envios à fábrica (fabrica_envios); 'nosso' = o resto (padrão).
do $$
declare d text;
begin
  select pg_get_functiondef('public.cancelados_lista(date)'::regprocedure) into d;
  if d like '%''origem''%' then return; end if;
  d := replace(d, '''pedido'', p.pedido_externo,',
    '''pedido'', p.pedido_externo,
        ''origem'', case when exists (select 1 from public.fabrica_envios fe where fe.marketplace = l.marketplace and fe.pedido_externo = p.pedido_externo) then ''fabrica'' else ''nosso'' end,
        ''fabrica_em'', (select fe.enviado_em from public.fabrica_envios fe where fe.marketplace = l.marketplace and fe.pedido_externo = p.pedido_externo limit 1),');
  if d not like '%''origem''%' then raise exception 'substituicao falhou'; end if;
  execute d;
end $$;
