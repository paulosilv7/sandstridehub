-- O funcionário espera na mesa do sócio até um deles confirmar que viu o trabalho pronto.
create or replace function esc_confirmar_trabalho(p_id bigint) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not coalesce(eh_admin(), false) then raise exception 'sem acesso' using errcode = '42501'; end if;
  update esc_sugestoes set dados = jsonb_set(dados, '{andamento,confirmado}', 'true') where id = p_id and dados #>> '{andamento,passo}' in ('feito', 'agendado', 'falhou');
end $$;
revoke all on function esc_confirmar_trabalho(bigint) from public, anon;
grant execute on function esc_confirmar_trabalho(bigint) to authenticated;
-- Estoque próprio por cor e número, para os funcionários responderem sem chutar.
create or replace function g_estoque(p_modelo text) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(x order by x->>'modelo', x->>'cor'), '[]') from (
    select jsonb_build_object('modelo', p.produto, 'cor', p.cor, 'pares', sum(g.quantidade), 'numeros', jsonb_object_agg(g.tamanho, g.quantidade)) x
      from est_produtos p join est_grade g using (codigo)
     where p.ativo and (p.produto || ' ' || coalesce(p.marca, '')) ilike '%' || regexp_replace(trim(p_modelo), '[%_]', '', 'g') || '%'
     group by p.codigo, p.produto, p.cor limit 40) q;
$$;
revoke all on function g_estoque(text) from public, anon, authenticated;
grant execute on function g_estoque(text) to service_role;
