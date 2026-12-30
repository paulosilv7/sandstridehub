-- O Gerente de Atendimento revisa a Sandy toda semana; o sócio aprova e o ensinamento entra na base dela.
alter table esc_sugestoes drop constraint esc_sugestoes_tipo_check;
alter table esc_sugestoes add constraint esc_sugestoes_tipo_check check (tipo in ('desconto','visitas','fabrica','contestar','conferir','ensinar'));
do $mig$
declare d text := pg_get_functiondef('public.esc_sugerir()'::regprocedure);
begin
  d := replace(d, 'where status = ''aberta'' and grupo <> all (vistos);', 'where status = ''aberta'' and tipo <> ''ensinar'' and grupo <> all (vistos);');
  if position('tipo <> ''ensinar''' in d) = 0 then raise exception 'esc_sugerir: trecho não encontrado'; end if;
  execute d;
  d := pg_get_functiondef('public.esc_decidir(bigint,boolean,text)'::regprocedure);
  if position('sandy_conhecimento' in d) = 0 then
    d := replace(d, 'if s.tipo in (''visitas'', ''fabrica'', ''contestar'') then', $novo$if s.tipo = 'ensinar' then -- aprovado por um sócio: entra na base de conhecimento da Sandy
    insert into sandy_conhecimento (titulo, texto, escopo, ativo, criado_por, origem)
    values (s.dados->>'titulo', s.dados->>'texto', s.dados->>'escopo', true, auth.uid(), 'gerente');
    update esc_sugestoes set status = 'aprovada', decidida_em = now(), decidida_por = auth.uid() where id = p_id;
    return jsonb_build_object('ok', true);
  end if;
  if s.tipo in ('visitas', 'fabrica', 'contestar') then$novo$);
    if position('sandy_conhecimento' in d) = 0 then raise exception 'esc_decidir: trecho não encontrado'; end if;
    execute d;
  end if;
end $mig$;
-- segunda, 8h de Brasília
select cron.schedule('gerente-revisao', '0 11 * * 1', $cron$
  select net.http_post(url := 'https://imlgfmaqmzfonvbmlwpd.supabase.co/functions/v1/gerente-revisao',
    headers := jsonb_build_object('Content-Type','application/json','x-fin-token',(select substr(encode(sha256(convert_to('telegram:'||valor,'UTF8')),'hex'),1,48) from lucro_segredo limit 1)),
    body := '{}'::jsonb, timeout_milliseconds := 140000);
$cron$);
