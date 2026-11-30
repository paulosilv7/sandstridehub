-- Fonte única do "dinheiro liberado pelo marketplace": um valor por loja por dia (líquido, só vendas).
-- Quem precisa de 7 dias, 30 dias ou mês soma daqui; ninguém mais lê isso direto nos marketplaces.
create table if not exists public.financeiro_liberado_dia (
  loja_id uuid not null references public.lojas(id) on delete cascade,
  dia date not null,
  valor numeric(14,2) not null default 0,
  qtd integer not null default 0,
  coletado_em timestamptz not null default now(),
  primary key (loja_id, dia)
);
alter table public.financeiro_liberado_dia enable row level security;
revoke all on public.financeiro_liberado_dia from anon, authenticated;
comment on table public.financeiro_liberado_dia is 'Dinheiro líquido liberado pelo marketplace por loja e dia (só vendas). Escrito apenas pela função financeiro-recebido-mes; lido pelas demais.';
