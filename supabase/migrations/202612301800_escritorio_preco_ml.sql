-- Etapa 5: sugestão de preço no Mercado Livre. Só a função gerente-preco aprova (confere o sócio e muda o anúncio).
alter table public.esc_sugestoes drop constraint esc_sugestoes_tipo_check;
alter table public.esc_sugestoes add constraint esc_sugestoes_tipo_check check (tipo = any (array['desconto','visitas','fabrica','contestar','conferir','ensinar','analise','preco_ml']));
do $$
declare d text := pg_get_functiondef('public.esc_decidir(bigint,boolean,text)'::regprocedure);
begin
  d := replace(d, $a$  if s.tipo = 'ensinar' then$a$, $b$  if s.tipo = 'preco_ml' then -- preço só muda pela função gerente-preco, que confere o sócio
    return jsonb_build_object('ok', false, 'motivo', 'use_gerente_preco');
  end if;
  if s.tipo = 'ensinar' then$b$);
  if position('use_gerente_preco' in d) = 0 then raise exception 'esc_decidir não foi alterada'; end if;
  execute d;
end $$;
