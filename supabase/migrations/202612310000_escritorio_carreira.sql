-- Carreira: Assistente > Analista (10 acertos) > Coordenador (30, 70% certos) > Gerente (60, 80% certos). Só um sócio promove.
alter table esc_funcionarios add column if not exists nivel smallint not null default 0 check (nivel between 0 and 3);

-- mudança de preço aprovada: mede as vendas do anúncio nos 30 dias seguintes (antes caía na conta de item errado)
do $$
declare f text := pg_get_functiondef('esc_medir'::regproc);
begin
  f := replace(f, $a$    when 'contestar' then$a$, $b$    when 'preco_ml' then (select coalesce(sum(i.quantidade), 0) from lucro_itens i join lucro_pedidos p on p.id = i.pedido_id where i.anuncio_id = p_dados #>> '{acoes,0,item}' and p.cancelado_em is null and p.dia > (p_desde at time zone 'America/Sao_Paulo')::date and p.dia <= (p_desde at time zone 'America/Sao_Paulo')::date + 30)
    when 'contestar' then$b$);
  if f not like '%preco_ml%' then raise exception 'esc_medir mudou'; end if;
  execute f;
end $$;

-- Acerto = sugestão aprovada, já medida, que melhorou o número. Análise e ensinamento não têm medida e não contam.
create or replace function esc_carreira() returns table (id text, nivel smallint, medidas int, acertos int, proximo_resultado date, pronto boolean)
language sql stable security definer set search_path to 'public' as $$
  with s as (
    select g.gerente, g.decidida_em, g.prazo_dias, g.depois, case
        when g.depois is null then null
        when g.tipo = 'preco_ml' then g.depois > g.antes
        when g.tipo in ('fabrica', 'conferir') then g.depois < g.antes * g.prazo_dias / 30.0
        else g.depois < g.antes end certo
      from esc_sugestoes g where g.status = 'aprovada' and g.tipo not in ('analise', 'ensinar')),
  c as (
    select f.id, f.nivel, count(s.certo)::int medidas, (count(*) filter (where s.certo))::int acertos,
        min((s.decidida_em at time zone 'America/Sao_Paulo')::date + s.prazo_dias) filter (where s.gerente is not null and s.depois is null) proximo
      from esc_funcionarios f left join s on s.gerente = f.id where f.desligado_em is null group by f.id, f.nivel)
  select c.id, c.nivel, c.medidas, c.acertos, c.proximo,
    case c.nivel when 0 then acertos >= 10 when 1 then acertos >= 30 and acertos >= medidas * 0.7 when 2 then acertos >= 60 and acertos >= medidas * 0.8 else false end
  from c where (select eh_admin());
$$;

create or replace function esc_promover(p_id text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare f esc_funcionarios; c record; t text;
begin
  if not coalesce(eh_admin(), false) then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into f from esc_funcionarios where id = p_id and desligado_em is null for update;
  select * into c from esc_carreira() x where x.id = p_id;
  if f.id is null or not coalesce(c.pronto, false) then return jsonb_build_object('ok', false); end if;
  t := (array['Analista', case when (f.perfil->>'w')::boolean then 'Coordenadora' else 'Coordenador' end, 'Gerente'])[f.nivel + 1];
  update esc_funcionarios set nivel = f.nivel + 1, cargo = left(regexp_replace(f.cargo, '^\S+', t), 40) where id = p_id;
  return jsonb_build_object('ok', true, 'nivel', f.nivel + 1, 'cargo', left(regexp_replace(f.cargo, '^\S+', t), 40));
end $$;
revoke all on function esc_carreira(), esc_promover(text) from public, anon;
grant execute on function esc_carreira(), esc_promover(text) to authenticated;
