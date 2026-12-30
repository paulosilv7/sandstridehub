-- Os sócios veem em que pé está o que aprovaram; erro desconta na carreira; ensinamento da Sandy tem medida própria.
do $$
declare f text;
begin
  f := replace(pg_get_functiondef('esc_painel'::regproc), $a$'motivo', s.motivo,$a$, $b$'motivo', s.motivo, 'andamento', s.dados->'andamento',$b$);
  if f not like '%''andamento'', s.dados%' then raise exception 'esc_painel mudou'; end if;
  execute f;
  f := replace(pg_get_functiondef('esc_medir'::regproc), $a$    when 'preco_ml' then$a$, $b$    when 'ensinar' then null when 'analise' then null
    when 'preco_ml' then$b$);
  if f not like '%when ''ensinar'' then null%' then raise exception 'esc_medir mudou'; end if;
  execute f;
end $$;
drop function if exists esc_carreira();
-- Pontos = acertos menos erros. Ensinamento: acerto se o mesmo erro apareceu menos vezes na revisão de segunda seguinte.
create function esc_carreira() returns table (id text, nivel smallint, medidas int, acertos int, erros int, pontos int, proximo_resultado date, pronto boolean)
language sql stable security definer set search_path to 'public' as $$
  with s as (
    select g.gerente, g.depois, g.tipo,
        case when g.tipo = 'ensinar' then date_trunc('week', (g.decidida_em at time zone 'America/Sao_Paulo') + interval '13 days')::date
          else (g.decidida_em at time zone 'America/Sao_Paulo')::date + g.prazo_dias end sai,
        case when g.depois is null then null
          when g.tipo = 'preco_ml' then g.depois > g.antes
          when g.tipo = 'ensinar' then g.depois < coalesce((g.dados->>'vezes')::int, substring(g.texto from 'vi isso em (\d+)')::int, 1)
          when g.tipo in ('fabrica', 'conferir') then g.depois < g.antes * g.prazo_dias / 30.0
          else g.depois < g.antes end certo
      from esc_sugestoes g where g.status = 'aprovada' and g.tipo <> 'analise'),
  c as (
    select f.id, f.nivel, count(s.certo)::int medidas, (count(*) filter (where s.certo))::int acertos, (count(*) filter (where not s.certo))::int erros,
        min(s.sai) filter (where s.depois is null) proximo
      from esc_funcionarios f left join s on s.gerente = f.id where f.desligado_em is null group by f.id, f.nivel)
  select c.id, c.nivel, c.medidas, c.acertos, c.erros, greatest(0, acertos - erros), c.proximo,
    case c.nivel when 0 then acertos - erros >= 10 when 1 then acertos - erros >= 30 and acertos >= medidas * 0.7 when 2 then acertos - erros >= 60 and acertos >= medidas * 0.8 else false end
  from c where (select eh_admin());
$$;
revoke all on function esc_carreira() from public, anon;
grant execute on function esc_carreira() to authenticated;
-- a cada 10 minutos, só se houver mudança esperando confirmação
select cron.schedule('gerente-conferir-preco', '*/10 * * * *', $c$
  select net.http_post(url := 'https://imlgfmaqmzfonvbmlwpd.supabase.co/functions/v1/gerente-preco', headers := jsonb_build_object('Content-Type', 'application/json', 'x-fin-token', (select substr(encode(sha256(convert_to('telegram:' || valor, 'UTF8')), 'hex'), 1, 48) from lucro_segredo limit 1)), body := '{"conferir":true}'::jsonb, timeout_milliseconds := 120000)
  where exists (select 1 from esc_sugestoes where tipo = 'preco_ml' and status = 'aprovada' and (dados #>> '{andamento,passo}' in ('enviando', 'conferindo') or dados #>> '{andamento,passo}' = 'agendado' and coalesce((dados #>> '{andamento,inicio}')::timestamptz, now()) <= now()));
$c$);
-- a primeira mudança aprovada (30/12) saiu antes deste acompanhamento
update esc_sugestoes set dados = dados || '{"andamento":{"passo":"conferindo","texto":"Enviei. Estou esperando o Mercado Livre confirmar."}}' where tipo = 'preco_ml' and status = 'aprovada' and not dados ? 'andamento';
