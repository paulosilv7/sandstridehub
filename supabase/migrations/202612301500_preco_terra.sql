-- preço do gpt-6.1-terra (leitura de fotos) no controle de gasto da IA, por milhão de tokens
create or replace function public.sandy_preco_modelo(m text, out p_in numeric, out p_cache numeric, out p_out numeric)
returns record language sql immutable set search_path to '' as $$
  select case
    when m like 'gpt-6-luna%' then 0.10 when m like 'gpt-6.1-terra%' then 1.00 when m like 'gpt-4.1-nano%' then 0.10 when m like 'gpt-4.1-mini%' then 0.40 when m like 'gpt-4.1%' then 2.00
    when m like 'gpt-4o-mini%' then 0.15 when m like 'gpt-4o%' then 2.50 else 0.40 end,
  case
    when m like 'gpt-6-luna%' then 0.01 when m like 'gpt-6.1-terra%' then 0.05 when m like 'gpt-4.1-nano%' then 0.025 when m like 'gpt-4.1-mini%' then 0.10 when m like 'gpt-4.1%' then 0.50
    when m like 'gpt-4o-mini%' then 0.075 when m like 'gpt-4o%' then 1.25 else 0.10 end,
  case
    when m like 'gpt-6-luna%' then 0.50 when m like 'gpt-6.1-terra%' then 5.00 when m like 'gpt-4.1-nano%' then 0.40 when m like 'gpt-4.1-mini%' then 1.60 when m like 'gpt-4.1%' then 8.00
    when m like 'gpt-4o-mini%' then 0.60 when m like 'gpt-4o%' then 10.00 else 1.60 end;
$$;
