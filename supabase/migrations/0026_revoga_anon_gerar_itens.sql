-- =============================================================================
-- 0026 - fn_gerar_itens_pendentes deixa de ser executável pelo anon
-- =============================================================================
-- Achado em 16/11/2026: a função é SECURITY DEFINER e não confere papel nem
-- uid. O `revoke ... from public` da 0005 não tira o EXECUTE do `anon` (no
-- Supabase ele é privilégio padrão direto, ver 0023), então quem tivesse a anon
-- key (pública no navegador) conseguia disparar a geração de itens.
--
-- Quem chama de fato:
--   - Radar, botão "Gerar itens": usuário logado (authenticated);
--   - cron diário /api/cron/gerar-itens: service_role.
-- Nada disso muda. Reaplicável.
-- =============================================================================
revoke all on function public.fn_gerar_itens_pendentes() from public, anon;
grant execute on function public.fn_gerar_itens_pendentes() to authenticated, service_role;
