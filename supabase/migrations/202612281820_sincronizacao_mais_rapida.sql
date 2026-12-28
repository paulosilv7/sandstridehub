-- Sincronizacao mais rapida: vendas do ML/Shopee/TikTok a cada 2 min (leitura curta) e envio do estoque a cada 1 min so do que mudou.
-- A rodada completa de 5 em 5 min (lucro-sincronizar e est-sync-running) continua igual.
create or replace function public.est_sync_mudou() returns integer
language plpgsql security definer set search_path to 'public','net' as $f$
declare r record; n int := 0; tok text;
begin
  select left(encode(sha256(('telegram:'||valor)::bytea),'hex'),48) into tok from lucro_segredo limit 1;
  for r in
    select a.loja_id, a.item_id, l.marketplace,
           md5(string_agg(coalesce(a.variacao_id,'')||':'||a.alvo::text, ',' order by a.variacao_id, a.sku)) as hash
    from est_sombra_alvo a
    join (select distinct loja_id, item_id, split_part(codigo,'-',1) modelo from est_vinculo) vm on vm.loja_id=a.loja_id and vm.item_id=a.item_id
    join est_sync_modelo m on m.modelo=vm.modelo and m.ligado and m.enviando
    join est_sync_loja c on c.loja_id=a.loja_id and c.modelo=vm.modelo and c.ligado and c.enviando
    join lojas l on l.id=a.loja_id and l.marketplace in ('shopee','tiktok_shop','mercado_livre')
    group by a.loja_id, a.item_id, l.marketplace
  loop
    continue when exists (select 1 from est_ml_hash h where h.loja_id=r.loja_id and h.item_id=r.item_id and h.hash=r.hash);
    perform net.http_post(
      url := 'https://imlgfmaqmzfonvbmlwpd.supabase.co/functions/v1/' || case r.marketplace when 'shopee' then 'sync-estoque-shopee' when 'tiktok_shop' then 'sync-estoque-tiktok' else 'sync-estoque-ml' end,
      headers := jsonb_build_object('Content-Type','application/json','x-fin-token', tok),
      body := case when r.marketplace='mercado_livre' then jsonb_build_object('loja_id', r.loja_id, 'item', r.item_id) else jsonb_build_object('loja_id', r.loja_id, 'item_id', r.item_id) end,
      timeout_milliseconds := 150000);
    insert into est_ml_hash(loja_id,item_id,hash) values (r.loja_id,r.item_id,r.hash)
    on conflict (loja_id,item_id) do update set hash=excluded.hash, atualizado_em=now();
    n := n + 1;
  end loop;
  return n;
end $f$;
revoke all on function public.est_sync_mudou() from public, anon, authenticated;

create or replace function public.lucro_sincronizar_rapido() returns void
language plpgsql security definer set search_path to 'public' as $f$
declare tok text := (select valor from public.lucro_segredo limit 1); f text;
begin
  foreach f in array array['lucro-ml-sync','lucro-tiktok-sync','lucro-shopee-sync'] loop
    perform net.http_post(
      url := 'https://imlgfmaqmzfonvbmlwpd.supabase.co/functions/v1/' || f,
      headers := jsonb_build_object('Content-Type','application/json','x-lucro-token', tok),
      body := jsonb_build_object('dias', 1, 'limite', 50),
      timeout_milliseconds := 100000);
  end loop;
end $f$;
revoke all on function public.lucro_sincronizar_rapido() from public, anon, authenticated;

-- minutos impares, menos os que ja tem a rodada completa
select cron.schedule('lucro-sincronizar-rapido', '1,3,7,9,11,13,17,19,21,23,27,29,31,33,37,39,41,43,47,49,51,53,57,59 * * * *',
  $c$select public.lucro_sincronizar_rapido() where public.corujao_pode(2)$c$);
-- todo minuto, menos os da rodada completa (2,7,12...)
select cron.schedule('est-sync-mudou', '0,1,3,4,5,6,8,9,10,11,13,14,15,16,18,19,20,21,23,24,25,26,28,29,30,31,33,34,35,36,38,39,40,41,43,44,45,46,48,49,50,51,53,54,55,56,58,59 * * * *',
  $c$select public.est_sync_mudou()$c$);
