-- Segurança (16/12/2026): 12 tabelas auxiliares zz_* (backups e listas de trabalho do estoque) estavam sem RLS,
-- abertas para quem tivesse a URL do projeto. RLS ligado em todas (as funções usam a chave de serviço e seguem funcionando)
-- e gatilho que liga RLS automaticamente em toda tabela nova criada no schema public.
do $$ declare t text; begin
  for t in select c.relname from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and not c.relrowsecurity loop
    execute format('alter table public.%I enable row level security', t);
  end loop; end $$;
create or replace function public.rls_automatico() returns event_trigger language plpgsql security definer set search_path = public as $$
declare o record; begin
  for o in select * from pg_event_trigger_ddl_commands() where command_tag in ('CREATE TABLE','CREATE TABLE AS','SELECT INTO') and schema_name = 'public' loop
    execute format('alter table %s enable row level security', o.object_identity);
  end loop; end $$;
drop event trigger if exists rls_automatico;
create event trigger rls_automatico on ddl_command_end when tag in ('CREATE TABLE','CREATE TABLE AS','SELECT INTO') execute function public.rls_automatico();
