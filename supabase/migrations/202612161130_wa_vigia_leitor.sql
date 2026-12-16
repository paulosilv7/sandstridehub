-- Vigia do leitor do WhatsApp: o WAHA roda num PC Windows; quando o PC fica desligado as mensagens só chegam quando ele volta.
-- Dias úteis às 10h (nada chegou hoje) e 16h30 (nada desde o meio-dia) manda push para ligar o PC.
create or replace function public.wa_checar_leitor(p_janela text) returns boolean
language plpgsql security definer set search_path='' as $$
declare v_ult timestamptz; v_hoje date:=(now() at time zone 'America/Sao_Paulo')::date; v_corte timestamptz;
begin
 select greatest((select max(criado_em) from public.wa_mensagens),(select max(criado_em) from public.wa_descartes_texto)) into v_ult;
 v_corte := ((v_hoje + case when p_janela='tarde' then time '12:00' else time '06:00' end) at time zone 'America/Sao_Paulo');
 if v_ult is null or v_ult < v_corte then
  perform public.push_chamar(jsonb_build_object('tipo','leitor','janela',p_janela,'ultimo',v_ult));
  return true;
 end if;
 return false;
end $$;
revoke all on function public.wa_checar_leitor(text) from public,anon,authenticated;
select cron.schedule('wa-vigia-leitor-manha','0 13 * * 1-5',$$select public.wa_checar_leitor('manha')$$);
select cron.schedule('wa-vigia-leitor-tarde','30 19 * * 1-5',$$select public.wa_checar_leitor('tarde')$$);
