-- Escritório: o que falta embalar, o que falta a fábrica mandar e a conferência das etiquetas mandadas à Pechincha.
-- esc_envios e fabrica_leituras foram criadas na migração escritorio_envios_e_etiquetas (definição abaixo, para registro):
create table if not exists public.esc_envios (
  pedido_id uuid primary key references public.lucro_pedidos(id) on delete cascade,
  situacao text not null check (situacao in ('falta','agendado','saiu','cancelado')), substatus text, prazo timestamptz, lido_em timestamptz not null default now()
);
create table if not exists public.fabrica_leituras (
  postado_em timestamptz not null, lote text not null, recebido_em timestamptz not null default now(),
  lido_em timestamptz, falhas integer, primary key (postado_em, lote)
);
alter table public.esc_envios enable row level security;
alter table public.fabrica_leituras enable row level security;
revoke all on public.esc_envios, public.fabrica_leituras from anon, authenticated;
create or replace function public.esc_envios_fila(p_loja uuid, p_limite integer default 450)
returns table (pedido_id uuid, envio text, situacao text, substatus text, prazo timestamptz)
language sql stable security definer set search_path to 'public' as $$
  select p.id, p.dados->>'envio_id', e.situacao, e.substatus, e.prazo
  from lucro_pedidos p left join esc_envios e on e.pedido_id = p.id
  where p.loja_id = p_loja and p.cancelado_em is null and p.dia >= current_date - 32 and p.dados ? 'envio_id' and coalesce(p.dados->>'envio_id','') <> ''
    and (e.pedido_id is null or e.situacao in ('falta','agendado'))
  order by (e.pedido_id is null) desc, p.pago_em desc limit p_limite
$$;
revoke execute on function public.esc_envios_fila(uuid, integer) from public, anon, authenticated;
grant execute on function public.esc_envios_fila(uuid, integer) to service_role;

create table public.esc_alertas (chave text primary key, criado_em timestamptz not null default now());
alter table public.esc_alertas enable row level security;
revoke all on public.esc_alertas from anon, authenticated;

create function public.esc_operacao() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  with hoje as (select (now() at time zone 'America/Sao_Paulo')::date d),
  falta as materialized (
    select p.id, l.marketplace mkt, coalesce(l.apelido, l.nome) loja, p.pago_em pago, e.prazo, e.substatus,
      fe.enviado_em, jsonb_array_length(coalesce(fe.reenvios, '[]')) re
    from lucro_pedidos p join lojas l on l.id = p.loja_id
    left join esc_envios e on e.pedido_id = p.id left join fabrica_envios fe on fe.pedido_id = p.id
    where p.cancelado_em is null and p.dia > (select d from hoje) - 32
      and ((l.marketplace = 'mercado_livre' and e.situacao = 'falta')
        or (l.marketplace, p.status) in (('shopee','READY_TO_SHIP'),('shopee','PROCESSED'),('tiktok_shop','AWAITING_SHIPMENT'),('tiktok_shop','AWAITING_COLLECTION')))),
  x as materialized (
    select f.*, i.sku, i.pares, i.marca from falta f cross join lateral (
      select string_agg(it.sku, ' + ' order by it.sku) sku, coalesce(sum(it.quantidade * coalesce(pr.pares, 1)), 0) pares,
        case when bool_or(it.sku ~* '_PCL' or upper(pr.marca) = 'PECHINCHA LIVRE') then 'Pechincha' when bool_or(it.sku ~* '_WBX' or upper(pr.marca) = 'W-BOX') then 'W-BOX'
          when bool_or(it.sku ~* 'DRJ|DARUJ' or upper(pr.marca) = 'DARUJ') then 'Daruj' else 'Sandstride' end marca
      from lucro_itens it left join lucro_produtos pr on pr.id = it.produto_id where it.pedido_id = f.id) i),
  et as (
    select r.postado_em, r.lote, r.recebido_em, r.lido_em, coalesce(r.falhas, 0) falhas,
      (select count(*) from fabrica_fila q where q.enviado_em = r.postado_em and q.lote = r.lote) total,
      (select count(*) from fabrica_fila q where q.enviado_em = r.postado_em and q.lote = r.lote and q.status = 'sem_pedido') sem
    from fabrica_leituras r where (r.postado_em at time zone 'America/Sao_Paulo')::date = (select d from hoje)
      and not (r.lido_em is null and exists (select 1 from fabrica_leituras z where z.postado_em = r.postado_em and z.lido_em is not null)))
  select jsonb_build_object(
    'nossos', (select coalesce(jsonb_agg(jsonb_build_object('mkt', mkt, 'loja', loja, 'sku', sku, 'pares', pares, 'marca', marca, 'pago', pago, 'prazo', prazo) order by prazo nulls last, pago), '[]') from x where enviado_em is null and marca <> 'Pechincha'),
    'fora', (select coalesce(jsonb_agg(jsonb_build_object('mkt', mkt, 'loja', loja, 'sku', sku, 'pares', pares, 'pago', pago, 'prazo', prazo) order by prazo nulls last, pago), '[]') from x
      where enviado_em is null and marca = 'Pechincha' and coalesce(substatus, '') <> 'ready_to_print' and pago < (select max(postado_em) from et)),
    'sem_mandar', (select count(*) from x where enviado_em is null and marca = 'Pechincha' and coalesce(substatus, '') <> 'ready_to_print'),
    'fabrica', (select jsonb_build_object(
        'hoje', count(*) filter (where (enviado_em at time zone 'America/Sao_Paulo')::date = (select d from hoje)),
        'hoje_pares', coalesce(sum(pares) filter (where (enviado_em at time zone 'America/Sao_Paulo')::date = (select d from hoje)), 0),
        'antes', count(*) filter (where (enviado_em at time zone 'America/Sao_Paulo')::date < (select d from hoje)),
        'antes_pares', coalesce(sum(pares) filter (where (enviado_em at time zone 'America/Sao_Paulo')::date < (select d from hoje)), 0)) from x where enviado_em is not null),
    'atrasados', (select coalesce(jsonb_agg(to_jsonb(z)), '[]') from (select mkt, loja, sku, pares, prazo, enviado_em mandado, re from x where (enviado_em at time zone 'America/Sao_Paulo')::date < (select d from hoje) order by enviado_em limit 15) z),
    'etiquetas', (select coalesce(jsonb_agg(jsonb_build_object('lote', lote, 'postado', postado_em, 'recebido', recebido_em, 'lido', lido_em, 'falhas', falhas, 'total', total, 'sem', sem) order by postado_em), '[]') from et),
    'lido_ml', (select max(lido_em) from esc_envios))
$$;
revoke execute on function public.esc_operacao() from public, anon, authenticated;

-- O que deu errado com as etiquetas de hoje. Se estiver tudo certo, devolve lista vazia.
create function public.esc_etiquetas_problemas(o jsonb) returns table (chave text, titulo text, texto text)
language sql stable set search_path to 'public' as $$
  with e as (select (i->>'postado')::timestamptz p, to_char((i->>'postado')::timestamptz at time zone 'America/Sao_Paulo', 'HH24"h"MI') h, nullif(i->>'lote', '') lote, i from jsonb_array_elements(o->'etiquetas') i)
  select 'etq:naolido:' || extract(epoch from p)::bigint, 'Etiquetas das ' || h || ' não foram lidas',
    'O arquivo' || coalesce(' "' || lote || '"', '') || ' chegou no grupo da Pechincha e o sistema não conseguiu ler. Os pedidos dele não estão ligados à fábrica.'
    from e where i->>'lido' is null and (i->>'recebido')::timestamptz < now() - interval '10 minutes'
  union all
  select 'etq:sem:' || extract(epoch from p)::bigint, (i->>'sem') || ' de ' || (i->>'total') || ' etiquetas das ' || h || ' sem pedido',
    'O sistema leu o arquivo' || coalesce(' "' || lote || '"', '') || ', mas não achou o pedido destas etiquetas: ' ||
      coalesce((select string_agg(coalesce(q.cliente, 'sem nome') || ' (' || q.ref || ')', ', ') from (select cliente, ref from fabrica_fila q where q.enviado_em = e.p and q.status = 'sem_pedido' limit 8) q), 'sem detalhe') || '.'
    from e where (i->>'sem')::int > 0 and (i->>'lido')::timestamptz < now() - interval '10 minutes'
  union all
  select 'etq:pagina:' || extract(epoch from p)::bigint, (i->>'falhas') || case when (i->>'falhas')::int = 1 then ' página' else ' páginas' end || ' das etiquetas das ' || h || ' sem leitura',
    'No arquivo' || coalesce(' "' || lote || '"', '') || ', ' || (i->>'total') || ' etiquetas foram ligadas e ' || (i->>'falhas') || ' não deram para ler.'
    from e where (i->>'falhas')::int > 0
  union all
  select 'etq:nenhum:' || (now() at time zone 'America/Sao_Paulo')::date, 'Nenhuma etiqueta chegou no grupo hoje',
    'Há ' || (o->>'sem_mandar') || ' pedidos da Pechincha com etiqueta pronta e nenhum arquivo lido no grupo até agora. Se você já mandou, o leitor do WhatsApp pode estar parado.'
    where not exists (select 1 from e) and (o->>'sem_mandar')::int > 0
      and extract(isodow from now() at time zone 'America/Sao_Paulo') < 6 and (now() at time zone 'America/Sao_Paulo')::time > '10:30'
$$;
revoke execute on function public.esc_etiquetas_problemas(jsonb) from public, anon, authenticated;

-- Problema novo vira uma tarefa para o Paulo na Central, que já manda a notificação no celular. Cada problema avisa uma vez.
create function public.esc_vigiar_etiquetas() returns integer
language plpgsql security definer set search_path to 'public' as $$
declare r record; n int := 0; para uuid; de uuid;
begin
  select usuario_id into para from equipe where nome = 'Paulo' and papel = 'admin' limit 1;
  select usuario_id into de from equipe where nome = 'Sandy' limit 1;
  if para is null or de is null then return 0; end if;
  for r in select * from esc_etiquetas_problemas(esc_operacao()) loop
    insert into esc_alertas (chave) values (r.chave) on conflict do nothing;
    if found then
      insert into central_tarefas (titulo, descricao, responsavel_id, criado_por, prazo, importancia)
      values (left(r.titulo, 160), r.texto || E'\n\nAviso do gerente de Operação.', para, de, (now() at time zone 'America/Sao_Paulo')::date, 'alta');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.esc_vigiar_etiquetas() from public, anon, authenticated;

create or replace function public.esc_painel() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date; mes1 date := date_trunc('month', hoje)::date; r jsonb; op jsonb;
begin
  if not eh_admin() then raise exception 'sem acesso' using errcode = '42501'; end if;
  op := esc_operacao();
  select jsonb_build_object(
   'agora', now(), 'hoje', hoje,
   'funcionarios', (select coalesce(jsonb_agg(to_jsonb(f) - 'criado_por' order by f.fixo desc, f.contratado_em), '[]') from esc_funcionarios f where f.desligado_em is null),
   'config', (select coalesce(jsonb_object_agg(chave, valor), '{}') from esc_config),
   'lidos', (select coalesce(jsonb_agg(aviso), '[]') from esc_lidos where usuario_id = auth.uid()),
   'avisos', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'tipo', a.tipo, 'gravidade', a.gravidade, 'assunto', a.assunto, 'analise', a.analise, 'solucoes', a.solucoes,
        'mkt', l.marketplace, 'loja', coalesce(l.apelido, l.nome), 'n', jsonb_array_length(coalesce(a.dados->'itens', '[]')),
        'fim', (select min((i->>'fim')::timestamptz) from jsonb_array_elements(coalesce(a.dados->'itens', '[]')) i where i ? 'fim'),
        'itens', (select jsonb_agg(i->>'titulo') from (select i from jsonb_array_elements(coalesce(a.dados->'itens', '[]')) i limit 6) z)) order by (a.gravidade = 'urgente') desc, a.id), '[]')
      from gv_avisos a left join lojas l on l.id = a.loja_id where a.encerrado_em is null),
   'coleta', (select max(atualizado_em) from gv_avisos),
   'dias', (select coalesce(jsonb_agg(jsonb_build_array(dia, f, lu, p) order by dia), '[]') from (select dia, sum(faturamento) f, sum(lucro) lu, sum(pedidos) p from lucro_resumo_dia where dia > hoje - 400 group by dia) x),
   'meses', (select coalesce(jsonb_agg(jsonb_build_array(m, v) order by m), '[]') from (
        select coalesce(h.m, d.m) m, case when coalesce(h.v, 0) > 0 then h.v else coalesce(d.v, 0) end v
        from (select mes m, sum(vendido) v from financeiro_hist_mensal where mes >= '2026-01' group by mes) h
        full join (select to_char(dia, 'YYYY-MM') m, sum(faturamento) v from lucro_resumo_dia group by 1) d on d.m = h.m) x),
   'ross', (with i as (select p.dia, l.marketplace mk, it.quantidade * coalesce(pr.pares, 1) q, it.quantidade * it.preco_unitario v, it.sku
          from lucro_itens it join lucro_pedidos p on p.id = it.pedido_id join lojas l on l.id = p.loja_id left join lucro_produtos pr on pr.id = it.produto_id
          where p.cancelado_em is null and pr.nome ~* '\mross\M')
      select jsonb_build_object('pares', coalesce(sum(q), 0), 'valor', coalesce(sum(v), 0), 'desde', min(dia),
        'semanas', (select jsonb_agg(jsonb_build_array(s, n) order by s) from (select date_trunc('week', dia)::date s, sum(q) n from i group by 1 order by 1 desc limit 10) a),
        'mkt', (select jsonb_agg(jsonb_build_array(mk, n, v2) order by n desc) from (select mk, sum(q) n, sum(v) v2 from i group by mk) b),
        'numeros', (select jsonb_object_agg(t, n) from (select substring(sku from '(\d{2})\s*(?:BR)?\s*$') t, sum(q) n from i where sku ~* '\d{2}\s*(BR)?\s*$' group by 1) c),
        'cores', (select jsonb_object_agg(c, n) from (select case when sku ilike '%preto%' and sku ilike '%caf%' then 'misto' when sku ilike '%preto%' then 'preto' when sku ilike '%caf%' then 'cafe' else 'outra' end c, sum(q) n from i group by 1) e),
        'grade', (select jsonb_agg(jsonb_build_array(case when e.cor ilike 'preto%' then 'preto' else 'cafe' end, g.tamanho, g.quantidade)) from est_grade g join est_produtos e using (codigo) where e.produto = 'ROSS' and e.ativo)) from i),
   'fabrica', (select coalesce(jsonb_agg(jsonb_build_array(d, pa, pe) order by d), '[]') from (select (enviado_em at time zone 'America/Sao_Paulo')::date d, sum(pares) pa, count(*) pe from fabrica_envios where enviado_em > now() - interval '45 days' group by 1 order by 1 desc limit 5) x),
   'cancelados', (select jsonb_build_object(
        'impresso', count(*) filter (where c.etapa = 'impresso'), 'nao_impresso', count(*) filter (where c.etapa = 'nao_impresso'), 'sem_dado', count(*) filter (where c.etapa = 'sem_dado'),
        'saiu', count(*) filter (where c.etapa in ('postado', 'entregue')),
        'pares', coalesce(sum((select sum(it.quantidade * coalesce(pr.pares, 1)) from lucro_itens it left join lucro_produtos pr on pr.id = it.produto_id where it.pedido_id = c.pedido_id)) filter (where c.etapa in ('impresso', 'nao_impresso', 'sem_dado')), 0))
      from cancelados_conferencia c where c.conferido_em is null and not c.dispensado and c.detectado_em >= coalesce((select valor from cancelados_config where chave = 'inicio'), '-infinity')),
   'operacao', op, 'problemas', (select coalesce(jsonb_agg(jsonb_build_object('chave', chave, 'titulo', titulo, 'texto', texto)), '[]') from esc_etiquetas_problemas(op)),
   'devolucoes', jsonb_build_object(
      'abertas', (select coalesce(jsonb_agg(jsonb_build_array(mk, novo, analise)), '[]') from (select l.marketplace mk, count(*) filter (where d.status = 'NOVO') novo, count(*) filter (where d.status = 'EM_ANALISE') analise from devol_casos d join lojas l on l.id = d.loja_id where d.arquivado_em is null and d.status in ('NOVO', 'EM_ANALISE') group by 1) x),
      'vence24', (select count(*) from devol_casos where arquivado_em is null and status in ('NOVO', 'EM_ANALISE') and prazo_em between now() and now() + interval '24 hours'),
      'prazo7', (select count(*) from devol_casos where arquivado_em is null and status in ('NOVO', 'EM_ANALISE') and prazo_em between now() and now() + interval '7 days'),
      'primeiras', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select d.id, l.marketplace mkt, coalesce(l.apelido, l.nome) loja, d.status, d.prazo_em prazo, d.pedido from devol_casos d join lojas l on l.id = d.loja_id where d.arquivado_em is null and d.status in ('NOVO', 'EM_ANALISE') and d.prazo_em between now() and now() + interval '7 days' order by d.prazo_em limit 12) x),
      'motivos', (select coalesce(jsonb_agg(jsonb_build_array(m, loja, n) order by n desc), '[]') from (select d.motivo_original m, coalesce(l.apelido, l.nome) loja, count(*) n from devol_casos d join lojas l on l.id = d.loja_id where l.marketplace = 'shopee' and d.motivo_original in ('WRONG_ITEM', 'ITEM_NOT_FIT') and d.criado_em > now() - interval '30 days' group by 1, 2) x)),
   'contas', (select coalesce(jsonb_agg(jsonb_build_object('mes', m.mes, 'nome', f.nome, 'dia', f.dia, 'valor', f.valor, 'pago', cp.pago_em) order by m.mes, f.dia, f.nome), '[]')
      from financeiro_contas_fixas f cross join (values (mes1), ((mes1 + interval '1 month')::date)) m(mes) left join financeiro_contas_pagas cp on cp.conta_id = f.id and cp.mes = m.mes
      where f.ativa and (f.inicio is null or date_trunc('month', f.inicio) <= m.mes))
  ) into r;
  return r;
end $$;

-- agendas (horário UTC): envios do ML a cada 20 min das 6h às 20h; etiquetas a cada 10 min das 7h às 19h
-- cron.schedule('gerente-envios-ml', '6,26,46 9-23 * * *', ...) e cron.schedule('gerente-etiquetas', '8-59/10 10-22 * * *', 'select public.esc_vigiar_etiquetas()')
