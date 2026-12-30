-- Escritório mostra os avisos de chat da Sandy (o que ela passou para a equipe e ainda
-- está sem resposta) e o alerta de preço errado, que antes iam só para o Telegram.
do $mig$
declare def text := pg_get_functiondef('public.esc_painel()'::regprocedure);
begin
  if position('''chats'',' in def) > 0 then return; end if;
  def := replace(def, E'\n   ''contas'', (select', $novo$
   'chats', (select coalesce(jsonb_agg(to_jsonb(x) order by x.quando), '[]') from (
        select distinct on (g.conversa_id) g.id, g.criado_em quando, l.marketplace mkt, coalesce(l.apelido, l.nome) loja, c.cliente_nome cliente, g.motivo
        from sandy_registros g join conversas c on c.id = g.conversa_id join lojas l on l.id = c.loja_id
        where g.decisao in ('escalou', 'erro') and g.criado_em > now() - interval '3 days' and c.aguardando_resposta
        order by g.conversa_id, g.id desc) x),
   'precos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.quando desc), '[]') from (
        select a.id, a.criado_em quando, a.status, a.titulo, a.pedidos, a.preco_medio, a.preco_normal, l.marketplace mkt, coalesce(l.apelido, l.nome) loja
        from lucro_alertas a join lojas l on l.id = a.loja_id where a.resolvido_em is null and a.criado_em > now() - interval '24 hours') x),
   'contas', (select$novo$);
  if position('''chats'',' in def) = 0 then raise exception 'ponto de inserção não encontrado'; end if;
  execute def;
end $mig$;
