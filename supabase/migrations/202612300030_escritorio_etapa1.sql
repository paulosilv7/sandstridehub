-- Escritório, etapa 1 (30/12/2026): página só de leitura dos números; grava apenas calendário, contratações e avisos lidos.
-- Só administradores (eh_admin) leem e gravam. Nada aqui altera lojas, pedidos, estoque ou financeiro.
create table public.esc_funcionarios (
  id text primary key check (id ~ '^[a-z0-9]{2,24}$'),
  setor text not null, fixo boolean not null default false, vaga smallint check (vaga between 0 and 3),
  nome text not null check (length(btrim(nome)) between 1 and 14), cargo text not null check (length(cargo) <= 40),
  faz text not null default '' check (length(faz) <= 60),
  cor text, pele text, cabelo text, jeito text,
  funcoes jsonb not null default '[]', acesso text[] not null default '{}',
  contratado_em timestamptz not null default now(), desligado_em timestamptz,
  criado_por uuid default auth.uid()
);
create unique index esc_funcionarios_vaga on public.esc_funcionarios (vaga) where desligado_em is null and vaga is not null;
create table public.esc_config (
  chave text primary key check (chave in ('datas','folgas')), valor jsonb not null default '{}',
  atualizado_em timestamptz not null default now(), atualizado_por uuid default auth.uid()
);
create table public.esc_lidos (
  usuario_id uuid not null default auth.uid(), aviso text not null check (length(aviso) <= 120),
  lido_em timestamptz not null default now(), primary key (usuario_id, aviso)
);
alter table public.esc_funcionarios enable row level security;
alter table public.esc_config enable row level security;
alter table public.esc_lidos enable row level security;
revoke all on public.esc_funcionarios, public.esc_config, public.esc_lidos from anon;
create policy esc_func_ler on public.esc_funcionarios for select to authenticated using ((select eh_admin()));
create policy esc_func_criar on public.esc_funcionarios for insert to authenticated with check ((select eh_admin()) and not fixo);
create policy esc_func_mudar on public.esc_funcionarios for update to authenticated using ((select eh_admin()) and not fixo) with check ((select eh_admin()) and not fixo);
create policy esc_config_tudo on public.esc_config for all to authenticated using ((select eh_admin())) with check ((select eh_admin()));
create policy esc_lidos_tudo on public.esc_lidos for all to authenticated using (usuario_id = (select auth.uid()) and (select eh_admin())) with check (usuario_id = (select auth.uid()) and (select eh_admin()));

insert into public.esc_funcionarios (id, setor, fixo, nome, cargo, faz, contratado_em) values
 ('vendas','vendas',true,'Vendas','Gerente de Vendas','Anúncios, preços, promoções e visitas','2026-12-29 12:00-03'),
 ('atend','atend',true,'Atendimento','Gerente de Atendimento','Chats, perguntas e devoluções','2026-12-29 12:00-03'),
 ('oper','oper',true,'Operação','Gerente de Operação','Fábrica, envios no prazo e cancelados','2026-12-29 12:00-03');
insert into public.esc_config (chave, valor) values ('datas','{"paulo":"03-24","lucas":"09-12"}'), ('folgas','{}');

create or replace function public.esc_painel() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date; mes1 date := date_trunc('month', hoje)::date; r jsonb;
begin
  if not eh_admin() then raise exception 'sem acesso' using errcode = '42501'; end if;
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
   'enviar', (select coalesce(jsonb_agg(jsonb_build_object('mkt', l.marketplace, 'loja', coalesce(l.apelido, l.nome), 'sku', it.sku, 'pares', it.quantidade * coalesce(pr.pares, 1), 'pago', p.pago_em) order by p.pago_em), '[]')
      from lucro_pedidos p join lojas l on l.id = p.loja_id join lucro_itens it on it.pedido_id = p.id left join lucro_produtos pr on pr.id = it.produto_id
      where p.cancelado_em is null and p.dia > hoje - 20 and (l.marketplace, p.status) in (('shopee', 'READY_TO_SHIP'), ('shopee', 'PROCESSED'), ('tiktok_shop', 'AWAITING_SHIPMENT'), ('tiktok_shop', 'AWAITING_COLLECTION'))
        and upper(split_part(split_part(regexp_replace(it.sku, '^\s*(kit\s*)?\d+\s*pr\s+', '', 'i'), '_', 1), ' ', 1)) in (select distinct upper(split_part(produto, ' ', 1)) from est_produtos where marca = 'SANDSTRIDE')
        and not exists (select 1 from fabrica_envios fe where fe.marketplace = l.marketplace and fe.pedido_externo = p.pedido_externo)),
   'devolucoes', jsonb_build_object(
      'abertas', (select coalesce(jsonb_agg(jsonb_build_array(mk, novo, analise)), '[]') from (select l.marketplace mk, count(*) filter (where d.status = 'NOVO') novo, count(*) filter (where d.status = 'EM_ANALISE') analise from devol_casos d join lojas l on l.id = d.loja_id where d.arquivado_em is null and d.status in ('NOVO', 'EM_ANALISE') group by 1) x),
      'prazo7', (select count(*) from devol_casos where arquivado_em is null and status in ('NOVO', 'EM_ANALISE') and prazo_em between now() and now() + interval '7 days'),
      'primeiras', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select d.id, l.marketplace mkt, coalesce(l.apelido, l.nome) loja, d.status, d.prazo_em prazo, d.pedido from devol_casos d join lojas l on l.id = d.loja_id where d.arquivado_em is null and d.status in ('NOVO', 'EM_ANALISE') and d.prazo_em between now() and now() + interval '7 days' order by d.prazo_em limit 5) x),
      'motivos', (select coalesce(jsonb_agg(jsonb_build_array(m, loja, n) order by n desc), '[]') from (select d.motivo_original m, coalesce(l.apelido, l.nome) loja, count(*) n from devol_casos d join lojas l on l.id = d.loja_id where l.marketplace = 'shopee' and d.motivo_original in ('WRONG_ITEM', 'ITEM_NOT_FIT') and d.criado_em > now() - interval '30 days' group by 1, 2) x)),
   'contas', (select coalesce(jsonb_agg(jsonb_build_object('mes', m.mes, 'nome', f.nome, 'dia', f.dia, 'valor', f.valor, 'pago', cp.pago_em) order by m.mes, f.dia, f.nome), '[]')
      from financeiro_contas_fixas f cross join (values (mes1), ((mes1 + interval '1 month')::date)) m(mes) left join financeiro_contas_pagas cp on cp.conta_id = f.id and cp.mes = m.mes
      where f.ativa and (f.inicio is null or date_trunc('month', f.inicio) <= m.mes))
  ) into r;
  return r;
end $$;
revoke execute on function public.esc_painel() from public, anon;
grant execute on function public.esc_painel() to authenticated;
