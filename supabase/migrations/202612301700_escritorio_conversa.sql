-- Etapa 3: conversa com os gerentes e investigação diária. Os gerentes só LEEM, por consultas fixas
-- (nada de SQL livre), e só a função gerente-chat (service_role) pode chamá-las.
create table if not exists esc_mensagens (
  id bigint generated always as identity primary key,
  gerente text not null check (gerente in ('vendas','atend','oper')),
  usuario_id uuid not null,
  de text not null check (de in ('socio','gerente')),
  texto text not null,
  criado_em timestamptz not null default now()
);
create index if not exists esc_mensagens_fio on esc_mensagens (usuario_id, gerente, id);
alter table esc_mensagens enable row level security;
create policy esc_mensagens_minhas on esc_mensagens for select to authenticated using ((select eh_admin()) and usuario_id = auth.uid());
revoke insert, update, delete on esc_mensagens from anon, authenticated;

create or replace function g_vendas(p_ini date, p_fim date, p_por text, p_mkt text default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if p_por in ('dia','loja','marketplace','total') then
    return (select coalesce(jsonb_agg(x order by x.grupo), '[]') from (
      select case p_por when 'dia' then r.dia::text when 'loja' then coalesce(l.apelido,l.nome)||' ('||l.marketplace||')' when 'marketplace' then l.marketplace else 'total' end grupo,
             round(sum(r.faturamento)) faturamento, round(sum(r.lucro)) lucro, sum(r.pedidos) pedidos, sum(r.pares) pares
      from lucro_resumo_dia r join lojas l on l.id = r.loja_id
      where r.dia between p_ini and p_fim and (p_mkt is null or l.marketplace = p_mkt) group by 1) x);
  end if;
  return (select coalesce(jsonb_agg(x), '[]') from (
    select case p_por when 'anuncio' then l.marketplace||' '||coalesce(i.anuncio_id,'?')||' '||left(coalesce(i.titulo,''),60) else coalesce(pr.nome, i.sku, '?') end grupo,
           sum(i.quantidade * coalesce(pr.pares,1)) pares, round(sum(i.quantidade * i.preco_unitario)) valor, round(avg(i.preco_unitario),2) preco_medio
    from lucro_itens i join lucro_pedidos p on p.id = i.pedido_id join lojas l on l.id = p.loja_id left join lucro_produtos pr on pr.id = i.produto_id
    where p.cancelado_em is null and p.dia between p_ini and p_fim and (p_mkt is null or l.marketplace = p_mkt)
    group by 1 order by 3 desc limit 30) x);
end $$;

-- o que mais caiu (ou subiu) entre dois períodos, por anúncio, com o preço de cada um
create or replace function g_comparar(a_ini date, a_fim date, b_ini date, b_fim date, p_mkt text default null) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  with v as (
    select l.marketplace mkt, coalesce(l.apelido,l.nome) loja, i.anuncio_id, max(left(i.titulo,60)) titulo,
      coalesce(sum(i.quantidade*coalesce(pr.pares,1)) filter (where p.dia between a_ini and a_fim),0) pares_antes,
      coalesce(sum(i.quantidade*coalesce(pr.pares,1)) filter (where p.dia between b_ini and b_fim),0) pares_depois,
      round(avg(i.preco_unitario) filter (where p.dia between a_ini and a_fim),2) preco_antes,
      round(avg(i.preco_unitario) filter (where p.dia between b_ini and b_fim),2) preco_depois
    from lucro_itens i join lucro_pedidos p on p.id=i.pedido_id join lojas l on l.id=p.loja_id left join lucro_produtos pr on pr.id=i.produto_id
    where p.cancelado_em is null and (p.dia between a_ini and a_fim or p.dia between b_ini and b_fim) and (p_mkt is null or l.marketplace=p_mkt)
    group by 1,2,3)
  select jsonb_build_object(
    'dias_antes', a_fim - a_ini + 1, 'dias_depois', b_fim - b_ini + 1,
    'total', (select jsonb_build_object('anuncios', count(*), 'pares_antes', sum(pares_antes), 'pares_depois', sum(pares_depois)) from v),
    'maiores_quedas', (select coalesce(jsonb_agg(x), '[]') from (select * from v order by pares_antes - pares_depois desc limit 15) x),
    'maiores_altas', (select coalesce(jsonb_agg(x), '[]') from (select * from v order by pares_depois - pares_antes desc limit 8) x))
$$;

create or replace function g_anuncio(p_item text) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(x order by x.dia), '[]') from (
    select dia, status, preco, preco_cheio, estoque, visitas, vendas_dia, promocoes, ads_gasto, ads_vendas
    from gv_foto_dia where item_id = p_item order by dia desc limit 21) x
$$;

create or replace function g_devolucoes(p_dias int, p_por text) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(x), '[]') from (
    select case p_por when 'motivo' then l.marketplace||' '||coalesce(d.motivo_original,'?') when 'loja' then coalesce(l.apelido,l.nome)||' ('||l.marketplace||')'
             when 'produto' then coalesce(d.produto, left(d.itens_pedido->'comprados'->0->>'nome',60), '?') when 'categoria' then coalesce(d.categoria,'?') else d.status end grupo,
           count(*) casos, count(*) filter (where d.status in ('NOVO','EM_ANALISE') and d.arquivado_em is null) abertos,
           round(coalesce(sum(d.valor_em_risco),0)) valor_em_risco, round(coalesce(sum(d.valor_revertido),0)) valor_revertido
    from devol_casos d join lojas l on l.id = d.loja_id
    where d.criado_em > now() - make_interval(days => least(greatest(p_dias,1),365)) group by 1 order by 2 desc limit 30) x
$$;

create or replace function g_chats(p_dias int) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'por_decisao', (select coalesce(jsonb_agg(x), '[]') from (select l.marketplace mkt, g.decisao, count(*) n from sandy_registros g join conversas c on c.id=g.conversa_id join lojas l on l.id=c.loja_id where g.criado_em > now() - make_interval(days => least(greatest(p_dias,1),90)) group by 1,2 order by 3 desc) x),
    'esperando_equipe', (select count(*) from conversas where aguardando_resposta and ultima_mensagem_em > now() - interval '3 days'),
    'motivos_recentes', (select coalesce(jsonb_agg(left(motivo,120)), '[]') from (select motivo from sandy_registros where criado_em > now() - interval '2 days' order by id desc limit 40) m))
$$;

create or replace function g_operacao() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'pedidos', esc_operacao(),
    'fabrica_ultimos_dias', (select coalesce(jsonb_agg(x), '[]') from (select (enviado_em at time zone 'America/Sao_Paulo')::date dia, sum(pares) pares, count(*) pedidos from fabrica_envios where enviado_em > now() - interval '14 days' group by 1 order by 1 desc) x),
    'cancelados_para_abater', (select count(*) from cancelados_conferencia where conferido_em is null and not dispensado),
    'estoque_nosso', (select coalesce(jsonb_agg(x), '[]') from (select e.produto, e.cor, sum(g.quantidade) pares from est_grade g join est_produtos e using (codigo) where e.ativo group by 1,2 having sum(g.quantidade) > 0 order by 3 desc limit 30) x))
$$;

-- o que já foi avisado ou sugerido, para não repetir o que os sócios recusaram
create or replace function g_historico(p_gerente text) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'avisos_abertos', (select coalesce(jsonb_agg(x), '[]') from (select tipo, assunto, left(analise,200) analise from gv_avisos where encerrado_em is null limit 12) x),
    'sugestoes', (select coalesce(jsonb_agg(x), '[]') from (select titulo, left(texto,200) texto, status, motivo, criada_em::date dia from esc_sugestoes where gerente = p_gerente order by id desc limit 12) x))
$$;

do $g$
declare f text;
begin
  foreach f in array array['g_vendas(date,date,text,text)','g_comparar(date,date,date,date,text)','g_anuncio(text)','g_devolucoes(int,text)','g_chats(int)','g_operacao()','g_historico(text)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $g$;

alter table esc_sugestoes drop constraint esc_sugestoes_tipo_check;
alter table esc_sugestoes add constraint esc_sugestoes_tipo_check check (tipo in ('desconto','visitas','fabrica','contestar','conferir','ensinar','analise'));
do $mig$
declare d text := pg_get_functiondef('public.esc_sugerir()'::regprocedure);
begin
  d := replace(d, 'tipo <> ''ensinar'' and grupo', 'tipo not in (''ensinar'',''analise'') and grupo');
  if position('''analise''' in d) = 0 then raise exception 'esc_sugerir: trecho não encontrado'; end if;
  execute d;
  d := pg_get_functiondef('public.esc_decidir(bigint,boolean,text)'::regprocedure);
  d := replace(d, '(''visitas'', ''fabrica'', ''contestar'')', '(''visitas'', ''fabrica'', ''contestar'', ''analise'')');
  if position('''analise''' in d) = 0 then raise exception 'esc_decidir: trecho não encontrado'; end if;
  execute d;
end $mig$;

-- investigação diária do gerente de vendas, 7h30 de Brasília
select cron.schedule('gerente-investiga', '30 10 * * *', $cron$
  select net.http_post(url := 'https://imlgfmaqmzfonvbmlwpd.supabase.co/functions/v1/gerente-chat',
    headers := jsonb_build_object('Content-Type','application/json','x-fin-token',(select substr(encode(sha256(convert_to('telegram:'||valor,'UTF8')),'hex'),1,48) from lucro_segredo limit 1)),
    body := '{"modo":"investigar","gerente":"vendas"}'::jsonb, timeout_milliseconds := 150000);
$cron$);

-- motivo de devolução do Mercado Livre com o texto oficial, não o código
create or replace function g_devolucoes(p_dias int, p_por text) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(x), '[]') from (
    select case p_por when 'motivo' then l.marketplace||' '||coalesce(m.detalhe, m.nome, d.motivo_original,'?') when 'loja' then coalesce(l.apelido,l.nome)||' ('||l.marketplace||')'
             when 'produto' then coalesce(d.produto, left(d.itens_pedido->'comprados'->0->>'nome',60), '?') when 'categoria' then coalesce(d.categoria,'?') else d.status end grupo,
           count(*) casos, count(*) filter (where d.status in ('NOVO','EM_ANALISE') and d.arquivado_em is null) abertos,
           round(coalesce(sum(d.valor_em_risco),0)) valor_em_risco, round(coalesce(sum(d.valor_revertido),0)) valor_revertido
    from devol_casos d join lojas l on l.id = d.loja_id left join devol_motivos_ml m on m.codigo = d.motivo_original
    where d.criado_em > now() - make_interval(days => least(greatest(p_dias,1),365)) group by 1 order by 2 desc limit 30) x
$$;
