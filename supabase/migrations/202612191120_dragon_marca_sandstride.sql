-- A partir de 19/12/2026 o Dragon é sempre da marca Sandstride.
update public.est_produtos set marca='SANDSTRIDE' where upper(produto)='DRAGON' and marca is distinct from 'SANDSTRIDE';
update public.lucro_produtos set marca='Sandstride' where nome ~* '^(kit( [0-9])? )?dragon( |$)' and marca is distinct from 'Sandstride';
update public.prec_produtos set marca='Sandstride' where nome ~* '^(kit( [0-9])? )?dragon( |$)' and marca is distinct from 'Sandstride';

create or replace function public.dragon_marca_est() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if upper(coalesce(new.produto,'')) ~ '^DRAGON( |$)' then new.marca := 'SANDSTRIDE'; end if;
  return new;
end $$;
create or replace function public.dragon_marca_nome() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if coalesce(new.nome,'') ~* '^(kit( [0-9])? )?dragon( |$)' then new.marca := 'Sandstride'; end if;
  return new;
end $$;
revoke all on function public.dragon_marca_est() from public, anon, authenticated;
revoke all on function public.dragon_marca_nome() from public, anon, authenticated;

drop trigger if exists dragon_marca on public.est_produtos;
create trigger dragon_marca before insert or update of produto, marca on public.est_produtos for each row execute function public.dragon_marca_est();
drop trigger if exists dragon_marca on public.lucro_produtos;
create trigger dragon_marca before insert or update of nome, marca on public.lucro_produtos for each row execute function public.dragon_marca_nome();
drop trigger if exists dragon_marca on public.prec_produtos;
create trigger dragon_marca before insert or update of nome, marca on public.prec_produtos for each row execute function public.dragon_marca_nome();
