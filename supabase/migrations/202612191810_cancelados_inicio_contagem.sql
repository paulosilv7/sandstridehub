-- Cancelados: a tela só conta cancelamentos percebidos a partir de 19/12/2026 18:10 (pedido do Paulo).
-- Os anteriores continuam no banco, só não aparecem. Para mudar: update cancelados_config set valor = '...' where chave = 'inicio'.
create table if not exists public.cancelados_config (chave text primary key, valor timestamptz not null);
alter table public.cancelados_config enable row level security;
insert into public.cancelados_config(chave, valor) values ('inicio', '2026-12-19 18:10:00-03') on conflict (chave) do update set valor = excluded.valor;
-- cancelados_lista passou a filtrar: c.detectado_em >= (select valor from cancelados_config where chave = 'inicio')
-- (definição completa da função aplicada no banco; ver pg_get_functiondef)
