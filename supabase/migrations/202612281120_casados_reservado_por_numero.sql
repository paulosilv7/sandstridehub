-- Casados: o reservado de cada numero (vendidos - baixados, minimo 0) e somado na dupla.
-- Antes, baixas extras de um numero cancelavam a reserva do numero vizinho e o marketplace mostrava estoque que nao existia.
create or replace view est_sombra_saldo_casado as
select s.codigo, s.tamanho,
 case when coalesce(m.casados,false) and s.tamanho ~ '^\d+$'
  then greatest(sum(s.fisico) over w - sum(greatest(s.vendidos - s.baixados,0)) over w, 0)::bigint
  else s.disponivel end as disponivel
from est_sombra_saldo s
left join est_sync_modelo m on m.modelo = split_part(s.codigo,'-',1)
window w as (partition by s.codigo, (case when s.tamanho ~ '^\d+$' then s.tamanho::integer - s.tamanho::integer % 2 else null end));
