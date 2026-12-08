create or replace function public.fin_guard_entry_identity() returns trigger language plpgsql set search_path='' as $$
begin
 if new.supplier is distinct from old.supplier or new.type is distinct from old.type then
  raise exception 'O fornecedor e o tipo de um lançamento existente não podem ser alterados. Cancele e registre outro lançamento.';
 end if;
 return new;
end;
$$;
revoke all on function public.fin_guard_entry_identity() from public;
create trigger fin_entries_identity_guard before update of supplier,type on public.fin_entries for each row execute function public.fin_guard_entry_identity();
