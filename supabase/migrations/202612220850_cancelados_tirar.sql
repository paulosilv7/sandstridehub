-- Cancelados: "Tirar da lista" (conferiu que não precisa abater, ex.: etiqueta não impressa) sem contar como abatido no relatório.
alter table public.cancelados_conferencia add column if not exists dispensado boolean not null default false;

create or replace function public.cancelados_marcar(p_ids uuid[], p_feito boolean) returns integer
language plpgsql security definer set search_path to 'public' as $$
declare n integer; nome text;
begin
  if not public.tem_acesso('cancelados') then raise exception 'sem acesso'; end if;
  select e.nome into nome from public.equipe e where e.usuario_id = auth.uid();
  if p_feito then
    update public.cancelados_conferencia set conferido_em = now(), conferido_por = auth.uid(), conferido_nome = nome, dispensado = false
      where pedido_id = any(p_ids) and conferido_em is null;
  else
    update public.cancelados_conferencia set conferido_em = null, conferido_por = null, conferido_nome = null, dispensado = false
      where pedido_id = any(p_ids) and conferido_em is not null;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

-- p_tirar true: pedido pendente sai da lista como "tirado" (não conta como abatido); pedido já abatido vira "tirado".
-- p_tirar false: volta para a lista a abater.
create or replace function public.cancelados_tirar(p_ids uuid[], p_tirar boolean) returns integer
language plpgsql security definer set search_path to 'public' as $$
declare n integer; nome text;
begin
  if not public.tem_acesso('cancelados') then raise exception 'sem acesso'; end if;
  select e.nome into nome from public.equipe e where e.usuario_id = auth.uid();
  if p_tirar then
    update public.cancelados_conferencia
      set conferido_em = coalesce(conferido_em, now()), conferido_por = coalesce(conferido_por, auth.uid()), conferido_nome = coalesce(conferido_nome, nome), dispensado = true
      where pedido_id = any(p_ids) and dispensado = false;
  else
    update public.cancelados_conferencia set conferido_em = null, conferido_por = null, conferido_nome = null, dispensado = false
      where pedido_id = any(p_ids) and conferido_em is not null;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.cancelados_tirar(uuid[], boolean) from public, anon;
grant execute on function public.cancelados_tirar(uuid[], boolean) to authenticated;
