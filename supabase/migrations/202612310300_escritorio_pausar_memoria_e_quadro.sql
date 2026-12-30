alter table esc_sugestoes drop constraint if exists esc_sugestoes_tipo_check;
alter table esc_sugestoes add constraint esc_sugestoes_tipo_check check (tipo in ('desconto','visitas','fabrica','contestar','conferir','ensinar','analise','preco_ml','pausar'));

create table if not exists esc_memoria (
  id bigint generated always as identity primary key, gerente text not null, tipo text not null default 'regra' check (tipo in ('regra','pedido')),
  texto text not null check (length(texto) between 5 and 500), criado_por uuid, criado_em timestamptz not null default now(), apagado_em timestamptz);
alter table esc_memoria enable row level security;
create policy esc_memoria_ler on esc_memoria for select to authenticated using ((select eh_admin()));
revoke all on esc_memoria from anon, authenticated;
grant select on esc_memoria to authenticated;
create or replace function esc_esquecer(p_id bigint) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not coalesce(eh_admin(), false) then raise exception 'sem acesso' using errcode = '42501'; end if;
  update esc_memoria set apagado_em = now() where id = p_id and apagado_em is null;
end $$;
revoke all on function esc_esquecer(bigint) from public, anon;
grant execute on function esc_esquecer(bigint) to authenticated;

create or replace function g_vendas_anuncios(p_itens text[], p_modelo text, p_quais text, p_mkt text) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('pedidos', count(distinct p.id), 'valor', coalesce(round(sum(i.quantidade * i.preco_unitario)), 0))
    from lucro_itens i join lucro_pedidos p on p.id = i.pedido_id join lojas l on l.id = p.loja_id
   where p.cancelado_em is null and p.dia > current_date - 30 and (p_mkt is null or l.marketplace = p_mkt)
     and (i.anuncio_id = any(p_itens) or l.marketplace <> 'mercado_livre') and i.sku ilike '%' || p_modelo || '%'
     and case p_quais when 'kits' then i.sku ~* '^\s*(kit\s*)?([2-9]|1\d)\s*PR\M' when 'um_par' then i.sku !~* '^\s*(kit\s*)?([2-9]|1\d)\s*PR\M' else true end;
$$;
revoke all on function g_vendas_anuncios(text[], text, text, text) from public, anon, authenticated;
grant execute on function g_vendas_anuncios(text[], text, text, text) to service_role;

do $$
declare f text;
begin
  f := replace(pg_get_functiondef('esc_operacao'::regproc), $a$      fe.enviado_em, jsonb_array_length$a$, $b$      (l.marketplace = 'shopee' and p.status = 'PROCESSED' or l.marketplace = 'tiktok_shop' and p.status = 'AWAITING_COLLECTION'
        or l.marketplace = 'mercado_livre' and coalesce(e.substatus, p.dados->>'envio_substatus', '') not in ('', 'invoice_pending', 'ready_to_print', 'regenerating')) pronta,
      fe.enviado_em, jsonb_array_length$b$);
  f := replace(f, $a$'pago', pago, 'prazo', prazo) order by$a$, $b$'pago', pago, 'prazo', prazo, 'pronta', pronta) order by$b$);
  if f not like '%''pronta'', pronta%' or f not like '%) pronta,%' then raise exception 'esc_operacao mudou'; end if;
  execute f;
  f := replace(pg_get_functiondef('esc_decidir'::regproc), $a$  if s.tipo = 'preco_ml' then$a$, $b$  if s.tipo = 'pausar' then return jsonb_build_object('ok', false, 'motivo', 'use_gerente_anuncios'); end if;
  if s.tipo = 'preco_ml' then$b$);
  if f not like '%use_gerente_anuncios%' then raise exception 'esc_decidir mudou'; end if;
  execute f;
  f := replace(pg_get_functiondef('esc_sugerir'::regproc), $a$not in ('ensinar','analise','preco_ml')$a$, $b$not in ('ensinar','analise','preco_ml','pausar')$b$);
  if f not like '%''pausar''%' then raise exception 'esc_sugerir mudou'; end if;
  execute f;
  f := replace(pg_get_functiondef('esc_medir'::regproc), $a$when 'analise' then null$a$, $b$when 'analise' then null when 'pausar' then null$b$);
  if f not like '%when ''pausar'' then null%' then raise exception 'esc_medir mudou'; end if;
  execute f;
  f := replace(pg_get_functiondef('esc_carreira'::regproc), $a$g.tipo <> 'analise'$a$, $b$g.tipo not in ('analise', 'pausar')$b$);
  if f not like '%''pausar''%' then raise exception 'esc_carreira mudou'; end if;
  execute f;
end $$;
