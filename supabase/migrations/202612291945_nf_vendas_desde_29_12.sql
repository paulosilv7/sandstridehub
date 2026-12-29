-- Saldo de notas passa a descontar as vendas do sistema a partir de 29/12/2026 (antes era 01/01/2027).
do $$
declare d text;
begin
  select pg_get_functiondef('public.nf_dados()'::regprocedure) into d;
  d := replace(d, 'date ''2027-01-01''', 'date ''2026-12-29''');
  d := replace(d, 'to_char(s.dia,''YYYY-MM'') as mes,', 'to_char(s.dia,''YYYY-MM'') as mes, (s.dia >= date ''2026-12-29'') as conta,');
  d := replace(d, 'group by 1,2,3,4) v', 'group by 1,2,3,4,5) v');
  if d not like '%as conta%' or d not like '%1,2,3,4,5%' or d like '%2027-01-01%' then raise exception 'substituicao falhou (nf_dados)'; end if;
  execute d;
  select pg_get_functiondef('public.nf_relatorio(date,date)'::regprocedure) into d;
  d := replace(d, 'date ''2027-01-01''', 'date ''2026-12-29''');
  if d like '%2027-01-01%' or d not like '%2026-12-29%' then raise exception 'substituicao falhou (nf_relatorio)'; end if;
  execute d;
end $$;
