-- A visão roda com permissão de dono e tinha nascido aberta para quem não tem login.
-- Fica igual às irmãs (est_sombra_saldo, est_sombra_alvo): só o servidor lê. Nenhuma tela usa direto.
revoke all on public.est_sombra_saldo_casado from anon, authenticated;
