-- Vagas do escritório: cada setor tem uma vaga, com candidatos próprios e fixos, iguais para os dois sócios.
create table if not exists esc_vagas (
  setor text primary key check (setor in ('ads', 'compras', 'fin', 'conteudo', 'outro')),
  publicada_em timestamptz, candidatos jsonb not null default '[]', dispensados jsonb not null default '[]',
  tarefas jsonb not null default '[]' check (jsonb_typeof(tarefas) = 'array' and length(tarefas::text) < 4000),
  atualizado_em timestamptz not null default now(), atualizado_por uuid default auth.uid());
insert into esc_vagas (setor) values ('ads'), ('compras'), ('fin'), ('conteudo'), ('outro') on conflict do nothing;
alter table esc_vagas enable row level security;
create policy esc_vagas_ler on esc_vagas for select to authenticated using ((select eh_admin()));
revoke all on esc_vagas from anon, authenticated;
grant select on esc_vagas to authenticated;

alter table esc_funcionarios add column if not exists perfil jsonb check (perfil is null or length(perfil::text) < 4000);
create unique index if not exists esc_funcionarios_setor on esc_funcionarios (setor) where desligado_em is null and not fixo;

-- Divulgar: se já há candidatos, devolve os mesmos (vale para dois sócios clicando juntos).
create or replace function esc_divulgar(p_setor text, p_candidatos jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare v esc_vagas;
begin
  if not eh_admin() then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into v from esc_vagas where setor = p_setor for update;
  if not found then raise exception 'vaga desconhecida'; end if;
  if exists (select 1 from esc_funcionarios where setor = p_setor and desligado_em is null) then return jsonb_build_object('ok', false, 'motivo', 'preenchida'); end if;
  if v.publicada_em is null or jsonb_array_length(v.dispensados) >= jsonb_array_length(v.candidatos) then
    if jsonb_typeof(p_candidatos) <> 'array' or jsonb_array_length(p_candidatos) not between 1 and 6 or length(p_candidatos::text) > 12000 then raise exception 'candidatos inválidos'; end if;
    update esc_vagas set publicada_em = now(), candidatos = p_candidatos, dispensados = '[]', atualizado_em = now(), atualizado_por = auth.uid() where setor = p_setor;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function esc_dispensar(p_setor text, p_i int, p_sim boolean) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not eh_admin() then raise exception 'sem acesso' using errcode = '42501'; end if;
  update esc_vagas set atualizado_em = now(), atualizado_por = auth.uid(), dispensados = (
    select coalesce(jsonb_agg(distinct x), '[]') from (select x from jsonb_array_elements(dispensados) x where x <> to_jsonb(p_i) union all select to_jsonb(p_i) where p_sim) q)
  where setor = p_setor and p_i >= 0 and p_i < jsonb_array_length(candidatos);
end $$;

create or replace function esc_tarefas_vaga(p_setor text, p_tarefas jsonb) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not eh_admin() then raise exception 'sem acesso' using errcode = '42501'; end if;
  update esc_vagas set tarefas = p_tarefas, atualizado_em = now(), atualizado_por = auth.uid() where setor = p_setor;
end $$;

-- Contratar: a pessoa sai dos candidatos guardados no banco, ocupa a primeira mesa livre e a vaga encerra. As tarefas da vaga ficam para a próxima.
create or replace function esc_contratar(p_setor text, p_nome text, p_cargo text, p_faz text, p_cor text, p_funcoes jsonb, p_acesso text[]) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare v esc_vagas; c jsonb; m smallint; f esc_funcionarios;
begin
  if not eh_admin() then raise exception 'sem acesso' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('esc_contratar'));
  select * into v from esc_vagas where setor = p_setor for update;
  if exists (select 1 from esc_funcionarios where setor = p_setor and desligado_em is null) then return jsonb_build_object('ok', false, 'motivo', 'preenchida'); end if;
  select x into c from jsonb_array_elements(v.candidatos) x where x->>'n' = p_nome limit 1;
  if c is null then return jsonb_build_object('ok', false, 'motivo', 'candidato'); end if;
  select n into m from generate_series(0, 3) n where not exists (select 1 from esc_funcionarios where vaga = n and desligado_em is null) order by n limit 1;
  if m is null then return jsonb_build_object('ok', false, 'motivo', 'mesas'); end if;
  insert into esc_funcionarios (id, setor, fixo, vaga, nome, cargo, faz, cor, pele, cabelo, jeito, funcoes, acesso, perfil)
  values ('f' || substr(md5(gen_random_uuid()::text), 1, 12), p_setor, false, m, left(c->>'p', 14), left(p_cargo, 40), left(p_faz, 60), p_cor, c->>'pele', c->>'cabelo', '', p_funcoes, p_acesso, c) returning * into f;
  update esc_vagas set publicada_em = null, candidatos = '[]', dispensados = '[]', atualizado_em = now(), atualizado_por = auth.uid() where setor = p_setor;
  return jsonb_build_object('ok', true, 'funcionario', to_jsonb(f) - 'criado_por');
end $$;

-- Personalidade dos três gerentes fixos: muda como decidem e como conversam.
create or replace function esc_personalidade(p_id text, p_e text, p_t text) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not eh_admin() then raise exception 'sem acesso' using errcode = '42501'; end if;
  if p_e is not null and p_e not in ('arrojado', 'cauteloso', 'volume', 'margem', 'analitico', 'criativo') or p_t is not null and p_t not in ('direto', 'brincalhao', 'acolhedor', 'reservado') then raise exception 'personalidade desconhecida'; end if;
  update esc_funcionarios set perfil = jsonb_strip_nulls(jsonb_build_object('e', p_e, 't', p_t)) where id = p_id and fixo;
end $$;

revoke all on function esc_divulgar(text, jsonb), esc_dispensar(text, int, boolean), esc_tarefas_vaga(text, jsonb), esc_contratar(text, text, text, text, text, jsonb, text[]), esc_personalidade(text, text, text) from public, anon;
grant execute on function esc_divulgar(text, jsonb), esc_dispensar(text, int, boolean), esc_tarefas_vaga(text, jsonb), esc_contratar(text, text, text, text, text, jsonb, text[]), esc_personalidade(text, text, text) to authenticated;
