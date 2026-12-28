-- Caderno de envios à fábrica (28/12/2026).
-- Guarda quais pedidos foram mandados para a fábrica embalar/enviar (lidos do PDF de etiquetas do grupo Pechincha Livre).
-- Não guarda o PDF. Cada pedido entra uma única vez; reenvio de etiqueta só anota a data em "reenvios".

create table if not exists public.fabrica_envios (
  id uuid primary key default gen_random_uuid(),
  marketplace text not null check (marketplace in ('mercado_livre','shopee','tiktok_shop')),
  pedido_externo text not null,
  pedido_id uuid references public.lucro_pedidos(id) on delete set null,
  cliente text,
  skus jsonb not null default '[]'::jsonb,   -- [{"sku":"REVELATION_PCL | Preto/Rosa | 36","qtd":1}]
  pares int,                                 -- pares do pedido (kit "2 PR" conta 2)
  referencia text,                           -- ML: nº do envio; Shopee: nº do pedido; TikTok: rastreio
  enviado_em timestamptz not null,           -- primeiro envio à fábrica
  enviado_por text,
  origem text not null default 'pdf_whatsapp',
  lote text,                                 -- nome do arquivo/lote de origem
  reenvios jsonb not null default '[]'::jsonb, -- [{"em":"...","lote":"..."}]
  obs text,
  criado_em timestamptz not null default now(),
  unique (marketplace, pedido_externo)
);
create index if not exists fabrica_envios_pedido_idx on public.fabrica_envios (pedido_id);
create index if not exists fabrica_envios_enviado_idx on public.fabrica_envios (enviado_em desc);

alter table public.fabrica_envios enable row level security;
drop policy if exists "le fabrica envios" on public.fabrica_envios;
create policy "le fabrica envios" on public.fabrica_envios for select using ((select public.tem_acesso('cancelados')));
-- Escrita só pelo servidor (função abaixo / service role): sem política de insert/update/delete.
revoke all on public.fabrica_envios from anon, authenticated;
grant select on public.fabrica_envios to authenticated;

-- Registra uma lista de pedidos enviados. Cada item:
-- {marketplace, pedido_externo | envio (ML), cliente, skus:[{sku,qtd}], referencia}
-- Repetido: não duplica; anota o reenvio. Devolve contagens.
create or replace function public.fabrica_registrar(p_itens jsonb, p_lote text, p_enviado_em timestamptz, p_por text, p_origem text default 'pdf_whatsapp')
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  it jsonb; r record; peds text[]; ped text; novos int := 0; reenv int := 0; sem_pedido int := 0; n int; ins boolean;
begin
  for it in select * from jsonb_array_elements(p_itens) loop
    if it->>'pedido_externo' is not null then
      peds := array[it->>'pedido_externo'];
    elsif (it->>'marketplace') = 'mercado_livre' and it->>'envio' is not null then
      select coalesce(array_agg(pedido_externo), '{}') into peds from lucro_pedidos where dados->>'envio_id' = it->>'envio';
    else
      peds := '{}';
    end if;
    if coalesce(array_length(peds,1),0) = 0 then sem_pedido := sem_pedido + 1; continue; end if;
    n := array_length(peds,1);
    foreach ped in array peds loop
      insert into fabrica_envios(marketplace, pedido_externo, pedido_id, cliente, skus, referencia, enviado_em, enviado_por, origem, lote, obs)
      values (it->>'marketplace', ped, (select id from lucro_pedidos where pedido_externo = ped limit 1), it->>'cliente',
              coalesce(it->'skus','[]'::jsonb), it->>'referencia', p_enviado_em, p_por, p_origem, p_lote,
              case when n > 1 then 'envio com '||n||' pedidos: SKUs da etiqueta' end)
      on conflict (marketplace, pedido_externo) do update
        set reenvios = fabrica_envios.reenvios || jsonb_build_array(jsonb_build_object('em', p_enviado_em, 'lote', p_lote))
        where fabrica_envios.lote is distinct from p_lote
      returning (xmax = 0) into ins;
      if found then
        if ins then novos := novos + 1; else reenv := reenv + 1; end if;
      end if;
    end loop;
  end loop;
  return jsonb_build_object('novos', novos, 'reenvios', reenv, 'sem_pedido', sem_pedido);
end $$;
revoke all on function public.fabrica_registrar(jsonb, text, timestamptz, text, text) from public, anon, authenticated;
