-- Gerente de Vendas, fase 2 (aplicado em 29/12/2026): promoções, avisos e agendas.
-- A definição de gv_gerar_avisos() está no banco (migração gerente_vendas_regras_dos_avisos).
create table public.gv_promocoes (
  loja_id uuid not null references public.lojas(id) on delete cascade,
  chave text not null, tipo text, nome text, fim timestamptz,
  itens text[] not null default '{}', visto_em timestamptz not null default now(),
  primary key (loja_id, chave)
);
create table public.gv_avisos (
  id bigint generated always as identity primary key,
  chave text not null unique, tipo text not null,
  gravidade text not null check (gravidade in ('urgente','atencao','info')),
  loja_id uuid references public.lojas(id) on delete cascade, item_id text,
  assunto text not null, analise text not null,
  solucoes text[] not null default '{}', dados jsonb not null default '{}',
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(),
  lido_em timestamptz, encerrado_em timestamptz
);
alter table public.gv_promocoes enable row level security;
alter table public.gv_avisos enable row level security;
-- agendas: gerente-promos-diaria (15 10 * * *) e gerente-avisos-diarios (30 10 * * *)
