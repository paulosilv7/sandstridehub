-- Sugestão ajustada por um sócio não é sobrescrita nem vencida pela rotina; Sandy passa a ser a pessoa do Atendimento.
do $$
declare f text := pg_get_functiondef('esc_sugerir'::regproc);
begin
  f := replace(f, $a$    vistos := vistos || r.grupo;
$a$, $b$    vistos := vistos || r.grupo;
    continue when exists (select 1 from esc_sugestoes s where s.grupo = r.grupo and s.status = 'aberta' and s.dados ? 'ajustada');
$b$);
  f := replace(f, $a$and grupo <> all (vistos);$a$, $b$and grupo <> all (vistos) and not coalesce(dados ? 'ajustada', false);$b$);
  if f not like '%ajustada%ajustada%' then raise exception 'esc_sugerir mudou'; end if;
  execute f;
end $$;
update esc_funcionarios set nome = 'Sandy', perfil = '{"n":"Sandy","p":"Sandy","w":true,"idade":23,"e":"cauteloso","t":"acolhedor","pele":"#f0c6a0","cabelo":"#5a3218","pent":"rabo","roupa":"#23252d","traje":"gola","fundo":"#5cd08a","olho":"#4a2d18","boca":"leve","barba":"","oculos":"","sardas":true,"extra":"","cid":"Nova Serrana","niver":"08-21","anos":1,"gosta":"cliente que volta para agradecer","odeia":"promessa sem prazo","sonho":"ter a melhor avaliação do setor","r":16,"f":38,"v":34}' where id = 'atend';
