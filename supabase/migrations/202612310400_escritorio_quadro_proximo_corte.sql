-- Pechincha paga depois do último lote de etiquetas não é "nosso": espera o próximo corte da fábrica.
do $$
declare f text;
begin
  f := pg_get_functiondef('esc_operacao'::regproc);
  f := replace(f, $a$  et as ($a$, $b$  y as materialized (select x.*, enviado_em is null and marca = 'Pechincha' and pago > (select max(postado_em) from fabrica_leituras) espera from x),
  et as ($b$);
  f := replace(f, $a$order by prazo nulls last, pago), '[]') from x where enviado_em is null),$a$, $b$order by prazo nulls last, pago), '[]') from y where enviado_em is null and espera is not true),
    'corte', (select coalesce(jsonb_agg(jsonb_build_object('mkt', mkt, 'loja', loja, 'sku', sku, 'pares', pares, 'pago', pago, 'prazo', prazo, 'pronta', pronta) order by pago), '[]') from y where espera),$b$);
  f := replace(f, $a$'novos', (select count(*) from x where enviado_em is null and marca$a$, $b$'novos', (select count(*) from y where espera is not true and enviado_em is null and marca$b$);
  f := replace(f, $a$, 'prazo', prazo, 'pronta', pronta) order by prazo nulls last$a$, $b$, 'prazo', prazo) order by prazo nulls last$b$);
  if f not like '%''corte''%' or f not like '%from y where enviado_em is null and espera is not true)%' or f not like '%espera is not true and enviado_em is null and marca%' then raise exception 'esc_operacao mudou'; end if;
  execute f;
end $$;
