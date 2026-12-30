-- Escritório ao vivo: canal privado 'escritorio' (presença e avisos entre os sócios).
create policy "escritorio socios recebem" on realtime.messages for select to authenticated using ((select realtime.topic()) = 'escritorio' and (select public.eh_admin()));
create policy "escritorio socios enviam" on realtime.messages for insert to authenticated with check ((select realtime.topic()) = 'escritorio' and (select public.eh_admin()));
