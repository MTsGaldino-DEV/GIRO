-- =============================================================================
-- GIRO — 0032 · Mover a etapa pelo Radar, pulando passos
--
-- Pedido de Matheus (08/12/2026): um botão em cada linha do Radar para levar o
-- item a outra etapa, para frente ou para trás, sem e-mail ao QSMS.
--
-- A tabela de transições (fn_transicao_valida) não muda: as outras funções
-- continuam presas ao fluxo. Só fn_mover_etapa liga `giro.mover_manual`, que o
-- gatilho aceita no lugar da tabela. A variável vale apenas na transação e o
-- UPDATE direto de `etapa` segue sem grant (0021).
--
-- Ficam de fora do Mover:
--   - concluido: exige o ASO apto anexado (0021);
--   - cancelado: tem o "Cancelar item", com motivo;
--   - inapto: é resultado de exame. Quem está inapto só alterna entre as duas
--     etapas da tratativa.
--
-- NÃO aplicar sem autorização de Matheus: `npm run db:push -- --only 0032`.
-- =============================================================================

-- Cópia da 0002, com a exceção do movimento manual.
create or replace function public.fn_item_antes_de_mudar()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    new.sla_vence_em := public.fn_sla_da_etapa(new.etapa, new.data_agendada);
    new.etapa_desde  := now();
    return new;
  end if;

  if new.etapa is distinct from old.etapa then
    if current_setting('giro.mover_manual', true) is distinct from 'sim'
       and not public.fn_transicao_valida(old.etapa, new.etapa) then
      raise exception 'Transição inválida: % -> %', old.etapa, new.etapa
        using errcode = 'check_violation';
    end if;

    new.sla_vence_em := public.fn_sla_da_etapa(new.etapa, new.data_agendada);
    new.etapa_desde  := now();

  elsif new.data_agendada is distinct from old.data_agendada and new.etapa = 'agendado' then
    -- Remarcou com a clínica: o prazo acompanha a data nova.
    new.sla_vence_em := public.fn_sla_da_etapa(new.etapa, new.data_agendada);
  end if;

  return new;
end;
$$;

create or replace function public.fn_mover_etapa(
  p_item_id     uuid,
  p_etapa       text,
  p_data        date default null,
  p_observacao  text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_item    public.itens_pendencia;
  v_agenda  constant text[] := array['previsto', 'data_proposta', 'confirmando_supervisor', 'agendado', 'enviado_clinica'];
  v_inapto  constant text[] := array['inapto_em_tratativa', 'tratativa_com_qsms'];
begin
  if not public.fn_e_operador() then
    raise exception 'Usuário sem permissão para acompanhar o agendamento.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_item from public.itens_pendencia where id = p_item_id for update;
  if not found then
    raise exception 'Item não encontrado.' using errcode = 'no_data_found';
  end if;

  if v_item.etapa in ('concluido', 'cancelado') then
    raise exception 'Este item já foi encerrado. Atualize a lista.' using errcode = 'check_violation';
  end if;

  if p_etapa = v_item.etapa then
    raise exception 'O item já está nessa etapa.' using errcode = 'check_violation';
  end if;

  if v_item.etapa = any(v_inapto) then
    if p_etapa is null or not (p_etapa = any(v_inapto)) then
      raise exception 'Colaborador inapto não volta para o agendamento. Registre o resultado ou encerre a tratativa.'
        using errcode = 'check_violation';
    end if;
  elsif p_etapa is null or not (p_etapa = any(v_agenda)) then
    raise exception 'Etapa de destino inválida.' using errcode = 'check_violation';
  end if;

  if p_etapa in ('data_proposta', 'confirmando_supervisor', 'agendado', 'enviado_clinica') and p_data is null then
    raise exception 'Informe a data.' using errcode = 'check_violation';
  end if;

  -- Os botões seguintes recusam data vencida nestas duas etapas.
  if p_etapa in ('data_proposta', 'confirmando_supervisor') and p_data < public.hoje() then
    raise exception 'A data não pode estar no passado.' using errcode = 'check_violation';
  end if;

  if p_etapa = 'enviado_clinica' and p_data > public.hoje() then
    raise exception 'A data do exame feito não pode estar no futuro.' using errcode = 'check_violation';
  end if;

  perform set_config('giro.observacao',
    'Movido manualmente, sem e-mail.'
    || case when p_data is not null and not (p_etapa = any(v_inapto) or p_etapa = 'previsto')
            then ' Data ' || to_char(p_data, 'DD/MM/YYYY') || '.' else '' end
    || coalesce(' ' || nullif(btrim(p_observacao), ''), ''), true);
  perform set_config('giro.mover_manual', 'sim', true);

  if p_etapa = any(v_inapto) then
    update public.itens_pendencia set etapa = p_etapa where id = p_item_id;

  elsif p_etapa in ('agendado', 'enviado_clinica') then
    update public.itens_pendencia
       set etapa = p_etapa,
           data_agendada = p_data,
           -- A hora só continua valendo se o dia for o mesmo.
           hora_agendada = case when data_agendada = p_data then hora_agendada end,
           data_sugerida_qsms = null,
           compareceu = null,
           desfecho = null,
           dados_informados_em = null
     where id = p_item_id;

  else
    -- Antes do agendamento: o que sobrou de uma marcação anterior só confunde.
    update public.itens_pendencia
       set etapa = p_etapa,
           data_liberacao_proposta = case p_etapa
             when 'data_proposta' then p_data
             when 'confirmando_supervisor' then data_liberacao_proposta
           end,
           data_sugerida_qsms = case when p_etapa = 'confirmando_supervisor' then p_data end,
           data_agendada = null,
           hora_agendada = null,
           clinica_id = null,
           clinica = null,
           endereco = null,
           medico = null,
           compareceu = null,
           desfecho = null,
           dados_informados_em = null
     where id = p_item_id;
  end if;

  perform set_config('giro.mover_manual', '', true);
end;
$fn$;

revoke all on function public.fn_mover_etapa(uuid, text, date, text) from public;
revoke all on function public.fn_mover_etapa(uuid, text, date, text) from anon;
grant execute on function public.fn_mover_etapa(uuid, text, date, text) to authenticated;
