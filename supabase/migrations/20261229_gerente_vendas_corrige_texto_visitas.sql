-- O texto dizia "caíram pelo menos o dobro disso", impossível quando a loja cai mais de 50%.
-- A regra real: visitas atuais < 50% do que o anúncio teria se caísse o mesmo que a loja.
do $m$
declare d text := pg_get_functiondef('public.gv_gerar_avisos()'::regprocedure);
  velho text := 'Os anúncios da lista caíram pelo menos o dobro disso.';
  novo text := 'Os anúncios da lista ficaram com menos da metade das visitas que teriam se tivessem caído só o mesmo que a loja.';
begin
  if position(velho in d) = 0 then return; end if;
  execute replace(d, velho, novo);
  update gv_avisos set analise = replace(analise, velho, novo) where tipo = 'visitas_caindo';
end $m$;
