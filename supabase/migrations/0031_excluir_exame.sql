-- =============================================================================
-- GIRO — 0031 · Excluir exame
--
-- Botão "Excluir" em "Exames realizados" (lançamento duplicado ou de outra
-- pessoa). Só o admin. A 0021 tirou o DELETE de eventos_requisito de propósito,
-- e continua assim: a única porta é esta função, que também recalcula o
-- vencimento e grava a trilha.
--
-- Devolve o caminho do arquivo no bucket `asos` quando nenhum outro exame nem
-- linha pendente da conferência usa o mesmo arquivo; senão, null.
--
-- Idempotente. NÃO aplicar sem revisão.
-- =============================================================================

create or replace function public.fn_excluir_exame(p_evento_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_ev        public.eventos_requisito;
  v_requisito text;
begin
  if public.fn_papel() is distinct from 'admin' then
    raise exception 'Só o administrador exclui exame.' using errcode = 'insufficient_privilege';
  end if;

  select * into v_ev from public.eventos_requisito where id = p_evento_id for update;
  if not found then
    raise exception 'Este exame já foi excluído. Atualize a lista.' using errcode = 'no_data_found';
  end if;

  -- A FK de evento_conferido_id é `on delete cascade`: sem soltar antes, a linha
  -- sumiria junto com o hash, e o mesmo arquivo poderia voltar pela automação.
  update public.aso_arquivos
     set evento_conferido_id = null,
         situacao = case when situacao = 'pendente' then 'ignorado' else situacao end,
         resolvido_em = coalesce(resolvido_em, now()),
         resolvido_por = coalesce(resolvido_por, auth.uid())
   where evento_conferido_id = p_evento_id;

  -- itens_pendencia.evento_id e aso_arquivos.evento_id viram null pela FK.
  delete from public.eventos_requisito where id = p_evento_id;

  -- O item aberto guarda o vencimento em coluna: segue o que a view calcula
  -- agora. Sem nenhum exame apto, volta a vencer hoje (como quem não tem registro).
  if v_ev.resultado <> 'inapto' then
    update public.itens_pendencia i
       set data_vencimento = coalesce(s.data_vencimento, public.hoje())
      from public.vw_status_colaborador s
     where s.colaborador_id = v_ev.colaborador_id
       and s.tipo_requisito_id = v_ev.tipo_requisito_id
       and i.colaborador_id = s.colaborador_id
       and i.tipo_requisito_id = s.tipo_requisito_id
       and i.etapa not in ('concluido', 'cancelado');
  end if;

  select nome into v_requisito from public.tipos_requisito where id = v_ev.tipo_requisito_id;
  insert into public.auditoria_colaborador (
    colaborador_id, usuario_id, acao, entidade, entidade_id,
    campo, valor_anterior, valor_novo, origem
  ) values (
    v_ev.colaborador_id, auth.uid(), 'removeu', 'documento', p_evento_id,
    v_requisito, to_char(v_ev.data_documento, 'DD/MM/YYYY'), null, 'Perfil do Colaborador'
  );

  if nullif(btrim(v_ev.documento_url), '') is null
     or exists (select 1 from public.eventos_requisito where documento_url = v_ev.documento_url)
     or exists (select 1 from public.aso_arquivos
                 where storage_path = v_ev.documento_url and situacao = 'pendente') then
    return null;
  end if;

  return v_ev.documento_url;
end;
$fn$;

revoke all on function public.fn_excluir_exame(uuid) from public;
revoke all on function public.fn_excluir_exame(uuid) from anon;
grant execute on function public.fn_excluir_exame(uuid) to authenticated;

notify pgrst, 'reload schema';
