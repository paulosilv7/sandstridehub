-- Aviso no celular quando a lista do fornecedor não bate com o total que ele mesmo escreveu.
-- Só diz que não bate: quem decide qual número está certo são as etiquetas.
create or replace function public.wa_conferir_soma() returns trigger
language plpgsql security definer set search_path='' as $$
declare g record; e jsonb; v_prod text; v_preco bigint; v_soma bigint:=0; v_pares integer:=0; v_precos bigint[]:='{}'; v_generico integer:=0; v_unico bigint;
begin
 if new.status<>'valida' or new.total_declarado is null or new.itens is null then return new; end if;
 if tg_op='UPDATE' and old.status='valida' and old.itens is not distinct from new.itens and old.total_declarado is not distinct from new.total_declarado then return new; end if;
 select * into g from public.wa_grupos where jid=new.grupo;
 if g is null or g.formato<>'pechincha' then return new; end if;
 for e in select * from jsonb_array_elements(new.itens) loop
  if e ? 'qtd' or e ? 'modelo' then
   v_prod:=coalesce((select a.produto_id from public.wa_apelidos a where a.fornecedor=g.fornecedor and a.apelido=public.wa_norm(e->>'modelo')),
                    (select p.id from public.fin_products p where p.supplier=g.fornecedor and public.wa_norm(p.name)=public.wa_norm(e->>'modelo') limit 1));
   if v_prod is null then return new; end if; -- modelo desconhecido: o painel cuida
   select cents into v_preco from public.fin_prices where product_id=v_prod and valid_from<=new.dia order by valid_from desc limit 1;
   if v_preco is null then return new; end if;
   v_precos:=v_precos||v_preco;
  end if;
  if e ? 'cancelados' and not (e ? 'modelo') then v_generico:=v_generico+(e->>'cancelados')::int; continue; end if;
  if e ? 'cancelados' then v_soma:=v_soma-(e->>'cancelados')::int*v_preco; v_pares:=v_pares-(e->>'cancelados')::int;
  else v_soma:=v_soma+(e->>'qtd')::int*v_preco; v_pares:=v_pares+(e->>'qtd')::int; end if;
 end loop;
 if v_generico>0 then
  -- cancelados/abatidos sem modelo: só confere se todos os modelos do dia têm o mesmo preço
  select min(x) into v_unico from unnest(v_precos) x having min(x)=max(x);
  if v_unico is null then return new; end if;
  v_soma:=v_soma-v_generico*v_unico; v_pares:=v_pares-v_generico;
 end if;
 if v_soma<>new.total_declarado then
  perform public.push_chamar(jsonb_build_object('tipo','soma','id',new.id,'fornecedor',g.fornecedor,'dia',new.dia,'pares',v_pares,'calculado',v_soma,'declarado',new.total_declarado));
 end if;
 return new;
end $$;
drop trigger if exists ao_receber_lista_conferir_soma on public.wa_mensagens;
create trigger ao_receber_lista_conferir_soma after insert or update of status,itens,total_declarado on public.wa_mensagens
 for each row execute function public.wa_conferir_soma();
