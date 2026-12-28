-- Resolve a fila para pedidos e grava no caderno (fabrica_envios). Pedido entra uma vez, com a data do 1o envio mais antigo;
-- os demais envios (reenvios) ficam anotados em reenvios.
create or replace function public.fabrica_fila_processar(p_tipos text[] default array['ml','sh','tk']) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  f record; ps record; ids uuid[]; n int; sem int := 0; sk jsonb; par int; ref text;
begin
  for f in select * from fabrica_fila where status is null and tipo = any(p_tipos) order by enviado_em, lote, pg, id loop
    select coalesce(array_agg(p.id), '{}') into ids
    from lucro_pedidos p join lojas l on l.id = p.loja_id
    where (f.tipo = 'ml' and l.marketplace = 'mercado_livre' and p.dados->>'envio_id' = f.ref)
       or (f.tipo = 'sh' and l.marketplace = 'shopee' and p.pedido_externo = f.ref)
       or (f.tipo = 'tk' and l.marketplace = 'tiktok_shop' and p.pedido_externo = (select t.pedido_externo from fabrica_tiktok_rastreio t where t.rastreio = f.ref));
    n := coalesce(array_length(ids, 1), 0);
    if n = 0 then update fabrica_fila set status = 'sem_pedido' where id = f.id; sem := sem + 1; continue; end if;
    for ps in select p.id, p.pedido_externo, l.marketplace from lucro_pedidos p join lojas l on l.id = p.loja_id where p.id = any(ids) loop
      if n > 1 then
        select coalesce(jsonb_agg(jsonb_build_object('sku', s.sku, 'qtd', s.q)), '[]'::jsonb) into sk
        from (select i.sku, max(i.quantidade) q from lucro_itens i where i.pedido_id = ps.id group by i.sku) s;
      else sk := f.skus; end if;
      select coalesce(sum((e->>'qtd')::int * coalesce(nullif(substring(e->>'sku' from '^(\d+) PR '), '')::int, 1)), 0) into par from jsonb_array_elements(sk) e;
      insert into fabrica_envios as fe(marketplace, pedido_externo, pedido_id, cliente, skus, pares, referencia, enviado_em, enviado_por, origem, lote, obs)
      values (ps.marketplace, ps.pedido_externo, ps.id, f.cliente, sk, par, f.ref, f.enviado_em, 'PDF do grupo Pechincha Livre', 'carga_historico', f.lote,
              case when n > 1 then n || ' pedidos na mesma etiqueta; SKU separado por pedido' end)
      on conflict (marketplace, pedido_externo) do update set
        reenvios = fe.reenvios || case when excluded.enviado_em < fe.enviado_em
                    then jsonb_build_array(jsonb_build_object('em', fe.enviado_em, 'lote', fe.lote))
                    else jsonb_build_array(jsonb_build_object('em', excluded.enviado_em, 'lote', excluded.lote)) end,
        lote = case when excluded.enviado_em < fe.enviado_em then excluded.lote else fe.lote end,
        enviado_em = least(fe.enviado_em, excluded.enviado_em),
        skus = case when excluded.enviado_em < fe.enviado_em then excluded.skus else fe.skus end,
        cliente = case when excluded.enviado_em < fe.enviado_em then coalesce(excluded.cliente, fe.cliente) else coalesce(fe.cliente, excluded.cliente) end,
        referencia = case when excluded.enviado_em < fe.enviado_em then excluded.referencia else fe.referencia end
      where fe.lote is distinct from excluded.lote
        and not exists (select 1 from jsonb_array_elements(fe.reenvios) r where r->>'lote' = excluded.lote);
    end loop;
    update fabrica_fila set status = 'ok' where id = f.id;
  end loop;
  return jsonb_build_object('sem_pedido', sem);
end $$;
revoke all on function public.fabrica_fila_processar(text[]) from public, anon, authenticated;
