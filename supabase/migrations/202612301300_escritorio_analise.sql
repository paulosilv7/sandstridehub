-- O gerente entrega a resposta, não a tarefa: a queda de visitas virou análise de preço; só conferência física cria tarefa.
do $m$
declare d text := pg_get_functiondef('esc_sugerir()'::regprocedure); a int; i int; f int;
begin
  a := position('select ''vendas'', ''visitas''' in d);
  if a = 0 then return; end if;
  i := a - position(reverse('insert into tmp_sug') in reverse(left(d, a))) - length('insert into tmp_sug') + 1;
  f := a + position('having count(*) > 0;' in substr(d, a)) - 1 + length('having count(*) > 0;');
  d := left(d, i - 1) || ltrim($bloco$  insert into tmp_sug
  with v as (select p.loja_id, i.anuncio_id a, p.dia, i.quantidade q, i.preco_unitario pr, coalesce(l.apelido, l.nome) loja
               from lucro_itens i join lucro_pedidos p on p.id = i.pedido_id join lojas l on l.id = p.loja_id
              where l.marketplace = 'mercado_livre' and p.cancelado_em is null and p.dia >= hj - 45 and p.dia < hj),
  ant as (select loja_id, a, loja, percentile_cont(0.5) within group (order by pr)::numeric preco from v where dia < hj - 13 group by 1,2,3),
  hoje as (select distinct on (loja_id, item_id) loja_id, item_id, preco from gv_foto_dia where dia >= hj - 2 order by loja_id, item_id, dia desc),
  g as (select ant.loja_id, ant.a, ant.loja, ant.preco era, h.preco esta, h.preco > ant.preco * 1.2 subiu,
          coalesce((select sum(q) from v where v.loja_id = ant.loja_id and v.a = ant.a and v.dia < hj - 13), 0) / 32.0 antes_dia,
          coalesce((select sum(q) from v where v.loja_id = ant.loja_id and v.a = ant.a and v.dia >= hj - 13), 0) / 13.0 depois_dia
        from ant join hoje h on h.loja_id = ant.loja_id and h.item_id = ant.a),
  tot as (select count(*) filter (where subiu) qtd, round(sum(antes_dia) filter (where subiu)) sa, round(sum(depois_dia) filter (where subiu)) sd,
               round(sum(antes_dia) filter (where not subiu)) fa, round(sum(depois_dia) filter (where not subiu)) fd from g)
  select 'vendas', 'visitas', 'visitas', 'preco:' || mes,
    'Achei o motivo da queda no Mercado Livre: preço',
    tot.qtd || ' anúncios estão mais de 20% mais caros. Eles vendiam ' || tot.sa || ' pares por dia e agora vendem ' || tot.sd || '. Os que não mudaram foram de ' || tot.fa || ' para ' || tot.fd || '.',
    'Análise de preço do Mercado Livre',
    'Por loja:' || E'\n' || (select string_agg('• ' || loja || ': ' || qtd || ' anúncios, de R$ ' || era || ' para R$ ' || esta || ' em média', E'\n' order by qtd desc)
                              from (select loja, count(*) qtd, round(avg(era)) era, round(avg(esta)) esta from g where subiu group by loja) x)
    || E'\n\nOs que mais perderam venda:\n' || (select string_agg('• ' || coalesce((select titulo from gv_anuncios an where an.loja_id = t.loja_id and an.item_id = t.a), t.a) || ' (' || t.a || '): R$ ' || round(t.era) || ' → R$ ' || round(t.esta), E'\n' order by t.antes_dia - t.depois_dia desc)
                              from (select * from g where subiu order by antes_dia - depois_dia desc limit 8) t)
    || E'\n\nSe o preço subiu sem querer, voltar ao antigo é o que resolve. Ainda não mudo preço sozinho.',
    null, null, '{"preco":true}'::jsonb, 'anúncios ainda mais caros', tot.qtd, 7
  from tot where tot.qtd >= 10 and tot.sd < tot.sa * 0.6;
$bloco$) || substr(d, f);
  d := replace(d, 'declare r record;', 'declare hj date := (now() at time zone ''America/Sao_Paulo'')::date; r record;');
  execute d;
  d := pg_get_functiondef('esc_decidir(bigint,boolean,text)'::regprocedure);
  d := replace(d, '  select usuario_id into para_id', '  if s.tipo in (''visitas'', ''fabrica'', ''contestar'') then -- é uma resposta do gerente: marcar como vista não cria tarefa
    update esc_sugestoes set status = ''aprovada'', decidida_em = now(), decidida_por = auth.uid() where id = p_id;
    return jsonb_build_object(''ok'', true);
  end if;
  select usuario_id into para_id');
  execute d;
end $m$;
create or replace function esc_medir(p_tipo text, p_dados jsonb, p_desde timestamptz) returns numeric
language sql stable security definer set search_path to 'public' as $$
  select case p_tipo
    when 'desconto' then (select coalesce(sum(jsonb_array_length(coalesce(a.dados->'itens','[]'))), 0) from gv_avisos a where a.chave = p_dados->>'aviso' and a.encerrado_em is null)
    when 'visitas' then (
      with ant as (select p.loja_id, i.anuncio_id a, percentile_cont(0.5) within group (order by i.preco_unitario)::numeric preco from lucro_itens i join lucro_pedidos p on p.id = i.pedido_id join lojas l on l.id = p.loja_id
         where l.marketplace = 'mercado_livre' and p.cancelado_em is null and p.dia >= p_desde::date - 45 and p.dia < p_desde::date - 13 group by 1,2),
      h as (select distinct on (loja_id, item_id) loja_id, item_id, preco from gv_foto_dia where dia >= current_date - 2 order by loja_id, item_id, dia desc)
      select count(*) from ant join h on h.loja_id = ant.loja_id and h.item_id = ant.a where h.preco > ant.preco * 1.2)
    when 'contestar' then (select count(*) from devol_casos d where p_dados->'casos' ? d.id::text and d.status in ('NOVO','EM_ANALISE','PREPARADO') and d.prazo_em > now())
    else (select count(distinct e.pedido) from esc_item_errado e where e.modelo = p_dados->>'modelo' and e.criado_em > p_desde)
  end
$$;
update esc_sugestoes set status = 'vencida' where status = 'aberta' and tipo = 'visitas';
select esc_sugerir();
