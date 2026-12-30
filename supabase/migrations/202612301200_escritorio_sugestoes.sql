-- Escritório, etapa 2: os gerentes sugerem, um sócio aprova ou recusa. Aprovar só cria tarefa; nada muda em anúncio, preço ou dinheiro.
create table esc_sugestoes (
  id bigint generated always as identity primary key,
  gerente text not null check (gerente in ('vendas','atend','oper')),
  tipo text not null check (tipo in ('desconto','visitas','fabrica','contestar','conferir')),
  grupo text not null,            -- só uma aberta por grupo
  alvo text not null,             -- o que exatamente foi sugerido; recusado não volta
  titulo text not null,
  texto text not null,
  tarefa_titulo text not null,
  tarefa_texto text not null,
  para text,                      -- nome em equipe; vazio = quem aprovar
  app text,
  dados jsonb not null default '{}',
  medida text not null,           -- o que o número conta (quanto menor, melhor)
  antes numeric not null,
  depois numeric,
  prazo_dias int not null default 7,
  status text not null default 'aberta' check (status in ('aberta','aprovada','recusada','vencida')),
  criada_em timestamptz not null default now(),
  decidida_em timestamptz,
  decidida_por uuid,
  motivo text,
  tarefa_id uuid
);
create unique index esc_sugestoes_uma_aberta on esc_sugestoes (grupo) where status = 'aberta';
create index esc_sugestoes_alvo on esc_sugestoes (grupo, alvo);
alter table esc_sugestoes enable row level security;
create policy esc_sugestoes_socios on esc_sugestoes for select to authenticated using ((select eh_admin()));
revoke insert, update, delete on esc_sugestoes from anon, authenticated;

-- devoluções por "item errado" (30 dias), com o modelo comprado
create or replace view esc_item_errado with (security_invoker = true) as
  select d.id caso_id, d.pedido, d.criado_em, d.categoria, coalesce(l.apelido, l.nome) loja,
    trim(split_part(regexp_replace(x->>'sku', '^\s*(kit\s*)?\d+\s*pr\s+', '', 'i'), '|', 1)) modelo,
    exists (select 1 from fabrica_envios f where f.pedido_externo = d.pedido) da_fabrica,
    exists (select 1 from devol_conferencias c where c.caso_id = d.id and c.veredito = 'diferente') conferida
  from devol_casos d join lojas l on l.id = d.loja_id
  cross join lateral jsonb_array_elements(case when jsonb_typeof(d.itens_pedido->'comprados') = 'array' then d.itens_pedido->'comprados' else '[]'::jsonb end) x
  where d.motivo_original = 'WRONG_ITEM' and d.criado_em > now() - interval '30 days';
revoke all on esc_item_errado from anon, authenticated;

-- quanto vale agora o número de uma sugestão
create or replace function esc_medir(p_tipo text, p_dados jsonb, p_desde timestamptz) returns numeric
language sql stable security definer set search_path to 'public' as $$
  select case p_tipo
    when 'desconto' then (select coalesce(sum(jsonb_array_length(coalesce(a.dados->'itens','[]'))), 0) from gv_avisos a where a.chave = p_dados->>'aviso' and a.encerrado_em is null)
    when 'visitas' then (select count(*) from gv_avisos a cross join lateral jsonb_array_elements(coalesce(a.dados->'itens','[]')) i
      where a.tipo = 'visitas_caindo' and a.encerrado_em is null and p_dados->'itens' ? (i->>'item'))
    when 'contestar' then (select count(*) from devol_casos d where p_dados->'casos' ? d.id::text and d.status in ('NOVO','EM_ANALISE','PREPARADO') and d.prazo_em > now())
    else (select count(distinct e.pedido) from esc_item_errado e where e.modelo = p_dados->>'modelo' and e.criado_em > p_desde)
  end
$$;

create or replace function esc_sugerir() returns int
language plpgsql security definer set search_path to 'public' as $$
declare r record; n int := 0; vistos text[] := '{}'; mes text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM'); op jsonb := esc_operacao();
begin
  perform pg_advisory_xact_lock(hashtext('esc_sugerir'));
  -- resultado das aprovadas que chegaram no prazo
  update esc_sugestoes set depois = esc_medir(tipo, dados, decidida_em)
   where status = 'aprovada' and depois is null and decidida_em <= now() - make_interval(days => prazo_dias);

  create temp table tmp_sug (gerente text, tipo text, grupo text, alvo text, titulo text, texto text, tarefa_titulo text, tarefa_texto text, para text, app text, dados jsonb, medida text, antes numeric, prazo_dias int) on commit drop;

  -- 1. desconto para vencer
  insert into tmp_sug
  select 'vendas', 'desconto', 'desconto:' || a.chave, coalesce((select min(i->>'fim') from jsonb_array_elements(a.dados->'itens') i), '-'),
    'Renovar o desconto da ' || coalesce(l.apelido, l.nome), a.assunto,
    'Renovar desconto na ' || coalesce(l.apelido, l.nome), a.assunto || E'.\n\n' || coalesce((select string_agg('• ' || (i->>'titulo'), E'\n') from jsonb_array_elements(a.dados->'itens') i), ''),
    null, null, jsonb_build_object('aviso', a.chave), 'anúncios perdendo o desconto', jsonb_array_length(a.dados->'itens'), 7
  from gv_avisos a join lojas l on l.id = a.loja_id
  where a.tipo = 'promocao_acabando' and a.encerrado_em is null and jsonb_array_length(coalesce(a.dados->'itens','[]')) > 0;

  -- 2. anúncios que perderam visitas: os cinco que mais caíram, numa sugestão só
  insert into tmp_sug
  select 'vendas', 'visitas', 'visitas', md5(string_agg(item, ',' order by item)),
    'Revisar os ' || count(*) || ' anúncios que mais perderam visitas',
    'Caíram bem mais que a própria loja. Conferir preço, foto, promoção e numeração.',
    'Revisar ' || count(*) || ' anúncios que perderam visitas',
    string_agg('• ' || loja || ': ' || titulo || ' (' || antes || ' → ' || atual || ' visitas)', E'\n' order by antes - atual desc),
    null, null, jsonb_build_object('itens', jsonb_agg(item)), 'desses anúncios ainda em queda', count(*), 7
  from (select coalesce(l.apelido, l.nome) loja, i->>'item' item, i->>'titulo' titulo, (i->>'antes')::numeric antes, (i->>'atual')::numeric atual
          from gv_avisos a join lojas l on l.id = a.loja_id cross join lateral jsonb_array_elements(a.dados->'itens') i
         where a.tipo = 'visitas_caindo' and a.encerrado_em is null
         order by (i->>'antes')::numeric - (i->>'atual')::numeric desc limit 5) t
  having count(*) > 0;

  -- 3. modelo voltando muito como "item errado" em pedidos da fábrica
  insert into tmp_sug
  select 'atend', 'fabrica', 'fabrica:' || modelo, mes,
    'Cobrar a Pechincha pelo ' || split_part(modelo, '_', 1),
    count(distinct pedido) || ' devoluções por item errado em 30 dias; ' || count(distinct pedido) filter (where da_fabrica) || ' saíram pela fábrica.',
    'Cobrar a Pechincha: ' || split_part(modelo, '_', 1) || ' indo trocado',
    'Mensagem pronta:' || E'\n' || 'Oi, pessoal. Estamos com muita devolução do ' || split_part(modelo, '_', 1) || ': o cliente recebe outro tênis. ' ||
      coalesce('Pedidos conferidos aqui: ' || (select string_agg(pedido, ', ') from (select distinct pedido from esc_item_errado z where z.modelo = e.modelo and z.da_fabrica and z.conferida limit 10) p) || '. ', '') ||
      'Conseguem verificar o estoque e a separação desse modelo?',
    null, '/devolucoes/', jsonb_build_object('modelo', modelo), 'devoluções novas desse modelo por item errado', count(distinct pedido), 21
  from esc_item_errado e where modelo <> ''
  group by modelo having count(distinct pedido) >= 15 and count(distinct pedido) filter (where da_fabrica) * 2 >= count(distinct pedido);

  -- 4. devoluções já conferidas esperando decisão
  insert into tmp_sug
  select 'atend', 'contestar', 'contestar', md5(string_agg(id::text, ',' order by id)),
    case when count(*) = 1 then 'Decidir 1 devolução já conferida' else 'Decidir ' || count(*) || ' devoluções já conferidas' end,
    'Pela conferência: ' || count(*) filter (where rec = 'contestar') || ' para contestar e ' || count(*) filter (where rec is distinct from 'contestar') || ' para não contestar. A primeira vence em ' || to_char(min(prazo_em) at time zone 'America/Sao_Paulo', 'DD/MM HH24"h"MI') || '.',
    'Decidir devoluções conferidas',
    string_agg('• ' || loja || ', pedido ' || pedido || ': ' || case when rec = 'contestar' then 'contestar' else 'não contestar' end || ' (até ' || to_char(prazo_em at time zone 'America/Sao_Paulo', 'DD/MM HH24"h"MI') || ')', E'\n' order by prazo_em),
    null, '/devolucoes/', jsonb_build_object('casos', jsonb_agg(id::text)), 'ainda sem decisão', count(*), 7
  from (select distinct on (d.id) d.id, d.pedido, d.prazo_em, coalesce(l.apelido, l.nome) loja, rb.analise_resumo #>> '{estado,recomendacao}' rec
          from devol_casos d join lojas l on l.id = d.loja_id join devol_recebimentos rb on rb.caso_id = d.id
         where d.arquivado_em is null and d.status in ('NOVO','EM_ANALISE','PREPARADO') and d.prazo_em > now() and rb.analise_resumo #>> '{estado,recomendacao}' is not null
         order by d.id, rb.criado_em desc) c
  having count(*) > 0;

  -- 5. conferir antes de embalar os pares do modelo que está saindo trocado
  insert into tmp_sug
  select 'oper', 'conferir', 'conferir:' || f.dados->>'modelo', to_char(now() at time zone 'America/Sao_Paulo', 'IYYY-IW'),
    'Conferir o ' || split_part(f.dados->>'modelo', '_', 1) || ' antes de embalar',
    case when p.pares = 1 then 'Há 1 par nosso' else 'Há ' || p.pares || ' pares nossos' end || ' desse modelo para embalar, e ele está voltando trocado.',
    'Conferir ' || split_part(f.dados->>'modelo', '_', 1) || ' antes de fechar a caixa',
    'Abra a caixa e confira o modelo antes de embalar. Ele está voltando como item errado.',
    'Ana', null, jsonb_build_object('modelo', f.dados->>'modelo'), 'devoluções novas desse modelo por item errado', f.antes, 21
  from tmp_sug f
  cross join lateral (select coalesce(sum((x->>'pares')::int), 0) pares from jsonb_array_elements(op->'nossos') x
                       where upper(x->>'sku') like '%' || upper(f.dados->>'modelo') || '%') p
  where f.tipo = 'fabrica' and p.pares > 0;

  for r in select * from tmp_sug loop
    vistos := vistos || r.grupo;
    continue when exists (select 1 from esc_sugestoes s where s.grupo = r.grupo and s.alvo = r.alvo and (s.status = 'recusada' or (s.status = 'aprovada' and s.decidida_em > now() - interval '14 days')));
    -- aprovada há pouco no mesmo grupo: não insiste enquanto o resultado não sai
    continue when r.tipo in ('visitas','fabrica','conferir') and exists (select 1 from esc_sugestoes s where s.grupo = r.grupo and s.status = 'aprovada' and s.decidida_em > now() - interval '7 days');
    update esc_sugestoes set titulo = r.titulo, texto = r.texto, tarefa_titulo = r.tarefa_titulo, tarefa_texto = r.tarefa_texto, dados = r.dados, antes = r.antes, alvo = r.alvo
     where grupo = r.grupo and status = 'aberta';
    if not found then
      insert into esc_sugestoes (gerente, tipo, grupo, alvo, titulo, texto, tarefa_titulo, tarefa_texto, para, app, dados, medida, antes, prazo_dias)
      values (r.gerente, r.tipo, r.grupo, r.alvo, r.titulo, r.texto, r.tarefa_titulo, r.tarefa_texto, r.para, r.app, r.dados, r.medida, r.antes, r.prazo_dias);
      n := n + 1;
    end if;
  end loop;
  -- o motivo sumiu: a sugestão aberta sai sozinha
  update esc_sugestoes set status = 'vencida' where status = 'aberta' and grupo <> all (vistos);
  drop table tmp_sug;
  return n;
end $$;

create or replace function esc_decidir(p_id bigint, p_aprovar boolean, p_motivo text default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare s esc_sugestoes; para_id uuid; t uuid;
begin
  if not coalesce(eh_admin(), false) then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into s from esc_sugestoes where id = p_id for update;
  if not found or s.status <> 'aberta' then return jsonb_build_object('ok', false, 'motivo', 'ja_decidida'); end if;
  if not p_aprovar then
    if length(trim(coalesce(p_motivo, ''))) < 3 then return jsonb_build_object('ok', false, 'motivo', 'falta_motivo'); end if;
    update esc_sugestoes set status = 'recusada', motivo = left(trim(p_motivo), 200), decidida_em = now(), decidida_por = auth.uid() where id = p_id;
    return jsonb_build_object('ok', true);
  end if;
  select usuario_id into para_id from equipe where nome = s.para limit 1;
  insert into central_tarefas (titulo, descricao, responsavel_id, criado_por, prazo, app)
  values (left(s.tarefa_titulo, 160), left(s.tarefa_texto, 4000), coalesce(para_id, auth.uid()), auth.uid(), (now() at time zone 'America/Sao_Paulo')::date, s.app)
  returning id into t;
  update esc_sugestoes set status = 'aprovada', decidida_em = now(), decidida_por = auth.uid(), tarefa_id = t where id = p_id;
  return jsonb_build_object('ok', true, 'tarefa', t);
end $$;

revoke execute on function esc_medir(text, jsonb, timestamptz) from public, anon, authenticated;
revoke execute on function esc_sugerir() from public, anon, authenticated;
revoke execute on function esc_decidir(bigint, boolean, text) from public, anon;
grant execute on function esc_decidir(bigint, boolean, text) to authenticated;

-- a tela recebe as abertas e as decididas nos últimos 30 dias
do $m$
declare d text := pg_get_functiondef('esc_painel()'::regprocedure);
begin
  if position('''sugestoes''' in d) = 0 then
    d := replace(d, '''config'', (select', '''sugestoes'', (select coalesce(jsonb_agg(jsonb_build_object(''id'', s.id, ''gerente'', s.gerente, ''tipo'', s.tipo, ''titulo'', s.titulo, ''texto'', s.texto, ''tarefa'', s.tarefa_titulo, ''detalhe'', s.tarefa_texto, ''para'', s.para, ''status'', s.status, ''criada'', s.criada_em, ''decidida'', s.decidida_em, ''quem'', (select e.nome from equipe e where e.usuario_id = s.decidida_por limit 1), ''motivo'', s.motivo, ''medida'', s.medida, ''antes'', s.antes, ''depois'', s.depois, ''dias'', s.prazo_dias) order by s.id desc), ''[]'') from esc_sugestoes s where s.status = ''aberta'' or (s.status in (''aprovada'', ''recusada'') and s.decidida_em > now() - interval ''30 days'')),
   ''config'', (select');
    execute d;
  end if;
end $m$;

select cron.schedule('gerente-sugestoes', '12,42 10-23 * * *', 'select esc_sugerir()');
