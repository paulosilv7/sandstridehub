-- Gerente de Vendas, fase 1 (aplicado em 29/12/2026): foto diária por anúncio, só leitura nos marketplaces.
create table public.gv_anuncios (
  loja_id uuid not null references public.lojas(id) on delete cascade,
  item_id text not null,
  titulo text, foto text, link text,
  criado_em date,
  visto_em date not null,
  primary key (loja_id, item_id)
);
create table public.gv_foto_dia (
  loja_id uuid not null references public.lojas(id) on delete cascade,
  item_id text not null,
  dia date not null,
  status text,
  preco numeric(10,2), preco_cheio numeric(10,2),
  estoque integer, visitas integer, vendas_dia integer, vendas_total integer, views_total integer, curtidas integer,
  promocoes text[],
  ads_gasto numeric(10,2), ads_cliques integer, ads_impressoes integer, ads_vendas integer,
  coletado_em timestamptz,
  primary key (loja_id, item_id, dia)
);
create table public.gv_coletas (
  loja_id uuid not null references public.lojas(id) on delete cascade,
  dia date not null,
  quando timestamptz not null default now(),
  anuncios integer,
  avisos jsonb,
  primary key (loja_id, dia)
);
alter table public.gv_anuncios enable row level security;
alter table public.gv_foto_dia enable row level security;
alter table public.gv_coletas enable row level security;
create view public.gv_diario with (security_invoker = true) as
select f.*,
  coalesce(f.vendas_dia, greatest(f.vendas_total - lag(f.vendas_total) over w, 0)) as vendas,
  coalesce(f.visitas, greatest(f.views_total - lag(f.views_total) over w, 0)) as visitas_calc
from public.gv_foto_dia f
window w as (partition by f.loja_id, f.item_id order by f.dia);

-- O Mercado Livre não devolve os dias sem visita: na leitura do dia, ausência significa zero.
create or replace function public.gv_ml_visita_zero() returns trigger language plpgsql set search_path = public as $$
begin
  if new.visitas is null and new.coletado_em is not null
     and exists (select 1 from lojas where id = new.loja_id and marketplace = 'mercado_livre') then
    new.visitas := 0;
  end if;
  return new;
end $$;
create trigger gv_ml_visita_zero before insert or update on public.gv_foto_dia for each row execute function public.gv_ml_visita_zero();

-- 07h10 de São Paulo, uma chamada por loja
select cron.schedule('gerente-coleta-diaria', '10 10 * * *', $job$
  select net.http_post(
    url := 'https://imlgfmaqmzfonvbmlwpd.supabase.co/functions/v1/gerente-coleta',
    headers := jsonb_build_object('Content-Type','application/json','x-fin-token',(select substr(encode(sha256(convert_to('telegram:'||valor,'UTF8')),'hex'),1,48) from lucro_segredo limit 1)),
    body := jsonb_build_object('loja_id', l.id),
    timeout_milliseconds := 150000)
  from public.lojas l where l.ativa and l.marketplace in ('mercado_livre','shopee','tiktok_shop');
$job$);
