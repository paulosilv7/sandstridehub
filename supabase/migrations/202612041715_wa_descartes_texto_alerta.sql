-- Guarda por 7 dias o texto das mensagens de grupos de fornecedores descartadas por formato e avisa a equipe
-- quando parecem lançamento (tem número), para que um formato novo nunca passe despercebido.
create table if not exists public.wa_descartes_texto(
 id text primary key, grupo text not null, enviada_em timestamptz not null, texto text not null,
 alertar boolean not null default false, criado_em timestamptz not null default now());
alter table public.wa_descartes_texto enable row level security;
create policy wa_descartes_texto_ler on public.wa_descartes_texto for select to authenticated using(public.wa_acesso());

create or replace function public.push_desconhecida() returns trigger
language plpgsql security definer set search_path = public as
$$ begin
  if new.alertar then perform public.push_chamar(jsonb_build_object('tipo','desconhecida','id', new.id)); end if;
  return new;
end $$;
drop trigger if exists ao_descartar_texto_push on public.wa_descartes_texto;
create trigger ao_descartar_texto_push after insert on public.wa_descartes_texto for each row execute function public.push_desconhecida();

select cron.unschedule(jobid) from cron.job where jobname = 'wa-limpar-descartes-texto';
select cron.schedule('wa-limpar-descartes-texto', '15 6 * * *', $$delete from public.wa_descartes_texto where criado_em < now() - interval '7 days'$$);
