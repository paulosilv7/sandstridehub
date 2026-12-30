-- férias de sócio no Escritório: {"lucas":"AAAA-MM-DD"} = dia em que volta
alter table esc_config drop constraint esc_config_chave_check, add constraint esc_config_chave_check check (chave in ('datas','folgas','ferias'));
