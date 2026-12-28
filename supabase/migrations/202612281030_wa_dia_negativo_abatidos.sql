-- Dia negativo da Pechincha (23/12/2026): o total declarado pode ser negativo e "Pares abatidos" ganha rótulo próprio.
-- A sobra de abatimentos vira lançamento "credit" na aprovação (fornecedores/pendentes-core.js); compra nunca fica negativa.
alter table public.wa_mensagens drop constraint if exists wa_mensagens_total_declarado_check;
do $$
declare d text:=pg_get_functiondef('public.wa_fechar_dia(date,text)'::regprocedure); n text;
begin
 n:=replace(d,$a$else 'Pares cancelados' end,$a$,$a$else case when e ? 'abatidos' then 'Pares abatidos' else 'Pares cancelados' end end,$a$);
 if n=d then raise exception 'trecho do rótulo não encontrado em wa_fechar_dia'; end if;
 execute n;
end $$;
