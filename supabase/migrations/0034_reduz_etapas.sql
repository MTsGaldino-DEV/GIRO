-- =============================================================================
-- GIRO — 0034 · Menos etapas no acompanhamento
--
-- Pedido de Matheus (09/12/2026): tirar do fluxo as etapas que não pedem ação
-- dele no sistema.
--   - confirmando_supervisor: o contato com o supervisor é por fora. Quando o
--     QSMS sugere outra data, o item volta para `previsto` (na tela, "Definir
--     data") guardando a data sugerida; Matheus acerta por fora e envia de novo.
--   - enviado_clinica: registrar o resultado com o ASO anexado já conclui o item
--     como apto. O resultado agora sai direto do `agendado`.
--
-- O que esta migration faz:
--   1. converte os itens abertos (confirmando_supervisor -> previsto, mantendo
--      data_sugerida_qsms; enviado_clinica -> agendado, mantendo a agenda);
--   2. fecha o check das etapas e a tabela de transições;
--   3. fn_registrar_resposta_qsms: "sugeriu" vai para `previsto`;
--   4. fn_mover_etapa: só previsto, data_proposta e agendado como destinos;
--   5. fn_registrar_resultado e fn_registrar_desfecho: valem a partir de `agendado`
--      (e, no resultado, das tratativas do inapto, como antes);
--   6. remove fn_supervisor_aceitou e fn_enviar_clinica.
--
-- Funções que apenas citam as etapas aposentadas em listas (fn_enviar_data_qsms,
-- fn_confirmar_aso_conferencia, fn_sla_da_etapa, vw_itens_abertos,
-- fn_registrar_comparecimento) NÃO são reescritas: o check abaixo impede item
-- nessas etapas, então os nomes viram letra morta inofensiva.
--
-- Depende da 0028 e da 0032. Idempotente: rodar de novo não muda nada.
--
-- NÃO aplicar sem autorização de Matheus: `npm run db:push -- --only 0034`.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Conversão dos itens abertos. O gatilho aceita `giro.mover_manual` no lugar
--    da tabela de transições (0032); `enviado_clinica -> agendado` não está nela.
-- -----------------------------------------------------------------------------
select set_config('giro.mover_manual', 'sim', true);

select set_config('giro.observacao',
  'Etapa aposentada em 09/12/2026: voltou para Definir data. A data sugerida pelo QSMS continua no item.', true);
update public.itens_pendencia
   set etapa = 'previsto',
       data_liberacao_proposta = null
 where etapa = 'confirmando_supervisor';

select set_config('giro.observacao',
  'Etapa aposentada em 09/12/2026: o resultado agora é registrado direto do Agendado.', true);
update public.itens_pendencia
   set etapa = 'agendado'
 where etapa = 'enviado_clinica';

select set_config('giro.mover_manual', '', true);
select set_config('giro.observacao', '', true);

-- -----------------------------------------------------------------------------
-- 2. Etapas permitidas (cópia do check da 0028 sem as duas aposentadas)
-- -----------------------------------------------------------------------------
alter table public.itens_pendencia drop constraint if exists itens_pendencia_etapa_check;
alter table public.itens_pendencia add constraint itens_pendencia_etapa_check
  check (etapa in (
    'previsto',
    'data_solicitada',
    'data_proposta',
    'agendado',
    'aguardando_documento',
    'concluido',
    'inapto_em_tratativa',
    'tratativa_com_qsms',
    'cancelado'
  ));

-- Transições permitidas — cópia da 0028 sem as linhas das duas etapas.
create or replace function public.fn_transicao_valida(p_de text, p_para text)
returns boolean
language sql
immutable
as $fn$
  select (p_de, p_para) in (
    -- fluxo original (0002 / 0006)
    ('previsto',             'data_proposta'),
    ('data_proposta',        'agendado'),
    ('agendado',             'aguardando_documento'),
    ('agendado',             'previsto'),
    ('data_proposta',        'previsto'),
    ('aguardando_documento', 'concluido'),

    -- passo 2: QSMS solicita a data ao supervisor (itens antigos)
    ('previsto',             'data_solicitada'),
    ('data_solicitada',      'data_proposta'),
    ('data_proposta',        'data_solicitada'),
    ('agendado',             'data_solicitada'),

    -- inapto descoberto só na leitura do documento
    ('aguardando_documento', 'inapto_em_tratativa'),

    -- 6.4: a única saída do inapto é resolução explícita, e ela encerra o item
    ('inapto_em_tratativa',  'cancelado'),

    -- cancelamento administrativo
    ('previsto',             'cancelado'),
    ('data_solicitada',      'cancelado'),
    ('data_proposta',        'cancelado'),
    ('agendado',             'cancelado'),
    ('aguardando_documento', 'cancelado'),

    ('data_solicitada',      'previsto'),               -- conversão dos itens antigos

    -- tratativa do inapto com o QSMS
    ('inapto_em_tratativa',  'tratativa_com_qsms'),
    ('tratativa_com_qsms',   'inapto_em_tratativa'),    -- QSMS pediu mais

    -- a conferência de ASO fecha o item em qualquer etapa aberta. As RPCs que
    -- levam a `concluido` seguem exigindo ASO apto anexado (0021).
    ('previsto',             'concluido'),
    ('data_solicitada',      'concluido'),
    ('data_proposta',        'concluido'),
    ('agendado',             'concluido'),
    ('inapto_em_tratativa',  'concluido'),
    ('tratativa_com_qsms',   'concluido'),

    -- ASO inapto confirmado na conferência, ou resultado "fez e inapto"
    ('previsto',             'inapto_em_tratativa'),
    ('data_proposta',        'inapto_em_tratativa'),
    ('agendado',             'inapto_em_tratativa'),

    ('tratativa_com_qsms',   'cancelado')
  );
$fn$;

-- -----------------------------------------------------------------------------
-- 3. Resposta do QSMS (cópia da 0028). Muda só o ramo 'sugeriu': o item volta
--    para `previsto`, guarda a data sugerida e zera a data que tinha sido enviada.
-- -----------------------------------------------------------------------------
create or replace function public.fn_registrar_resposta_qsms(
  p_itens          uuid[],
  p_resposta       text,
  p_data_sugerida  date default null,
  p_hora           time default null,
  p_clinica_id     uuid default null,
  p_clinica        text default null,
  p_observacao     text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_item    public.itens_pendencia;
  v_clinica public.clinicas;
  v_nome    text := nullif(btrim(p_clinica), '');
  v_end     text;
  v_extra   text := coalesce(' ' || nullif(btrim(p_observacao), ''), '');
begin
  if not public.fn_e_operador() then
    raise exception 'Usuário sem permissão para acompanhar o agendamento.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_resposta is null or p_resposta not in ('aceitou', 'sugeriu', 'sem_data') then
    raise exception 'Resposta do QSMS inválida: %', coalesce(p_resposta, '(vazia)')
      using errcode = 'check_violation';
  end if;

  if p_resposta = 'sugeriu' then
    if p_data_sugerida is null then
      raise exception 'Informe a data que o QSMS sugeriu.' using errcode = 'check_violation';
    end if;
    if p_data_sugerida < public.hoje() then
      raise exception 'A data sugerida pelo QSMS não pode estar no passado.'
        using errcode = 'check_violation';
    end if;
  end if;

  -- Clínica do cadastro preenche nome e endereço; o texto livre continua aceito
  -- (como em fn_agendar). Nos dois casos é opcional.
  if p_resposta = 'aceitou' and p_clinica_id is not null then
    select * into v_clinica from public.clinicas where id = p_clinica_id and ativo;
    if not found then
      raise exception 'Clínica inexistente ou inativa.' using errcode = 'no_data_found';
    end if;
    v_nome := v_clinica.nome;
    v_end  := v_clinica.endereco;
  end if;

  for v_item in
    select * from public.fn_travar_lote_itens(p_itens, array['data_proposta'])
  loop
    if p_resposta = 'aceitou' then
      if v_item.data_liberacao_proposta is null then
        raise exception 'O item não tem data enviada ao QSMS.' using errcode = 'check_violation';
      end if;

      -- A data enviada pode ter passado enquanto o QSMS não respondia. Recusa antes
      -- de gravar qualquer coisa: a saída é "sem data" e uma nova data ao QSMS.
      if v_item.data_liberacao_proposta < public.hoje() then
        raise exception 'A data já passou. Registre ''sem data'' e envie nova data ao QSMS.'
          using errcode = 'check_violation';
      end if;

      perform set_config('giro.observacao',
        'QSMS aceitou a data ' || to_char(v_item.data_liberacao_proposta, 'DD/MM/YYYY') || '.' || v_extra, true);

      update public.itens_pendencia
         set etapa = 'agendado',
             data_agendada = data_liberacao_proposta,
             hora_agendada = p_hora,
             clinica_id = p_clinica_id,
             clinica = v_nome,
             endereco = v_end,
             compareceu = null,
             desfecho = null,
             dados_informados_em = null
       where id = v_item.id;

    elsif p_resposta = 'sugeriu' then
      perform set_config('giro.observacao',
        'QSMS sugeriu ' || to_char(p_data_sugerida, 'DD/MM/YYYY')
        || '. Combine com o supervisor e envie de novo.' || v_extra, true);

      update public.itens_pendencia
         set etapa = 'previsto',
             data_liberacao_proposta = null,
             data_sugerida_qsms = p_data_sugerida
       where id = v_item.id;

    else
      perform set_config('giro.observacao',
        'QSMS não tem data. Voltou a combinar com o supervisor.' || v_extra, true);

      update public.itens_pendencia
         set etapa = 'previsto',
             data_liberacao_proposta = null,
             data_sugerida_qsms = null
       where id = v_item.id;
    end if;
  end loop;
end;
$fn$;

-- -----------------------------------------------------------------------------
-- 4. Mover (cópia da 0032): só as três etapas do agendamento são destino.
-- -----------------------------------------------------------------------------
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
  v_agenda  constant text[] := array['previsto', 'data_proposta', 'agendado'];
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

  if p_etapa in ('data_proposta', 'agendado') and p_data is null then
    raise exception 'Informe a data.' using errcode = 'check_violation';
  end if;

  -- Os botões seguintes recusam data vencida em Aguardando QSMS.
  if p_etapa = 'data_proposta' and p_data < public.hoje() then
    raise exception 'A data não pode estar no passado.' using errcode = 'check_violation';
  end if;

  perform set_config('giro.observacao',
    'Movido manualmente, sem e-mail.'
    || case when p_data is not null and not (p_etapa = any(v_inapto) or p_etapa = 'previsto')
            then ' Data ' || to_char(p_data, 'DD/MM/YYYY') || '.' else '' end
    || coalesce(' ' || nullif(btrim(p_observacao), ''), ''), true);
  perform set_config('giro.mover_manual', 'sim', true);

  if p_etapa = any(v_inapto) then
    update public.itens_pendencia set etapa = p_etapa where id = p_item_id;

  elsif p_etapa = 'agendado' then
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
           data_liberacao_proposta = case p_etapa when 'data_proposta' then p_data end,
           data_sugerida_qsms = null,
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

-- -----------------------------------------------------------------------------
-- 5. Resultado e desfechos a partir de `agendado` (cópias da 0028; muda só a
--    checagem de etapa e a mensagem).
-- -----------------------------------------------------------------------------
create or replace function public.fn_registrar_resultado(
  p_item_id         uuid,
  p_desfecho        text,
  p_data_documento  date default null,
  p_data_realizado  date default null,
  p_resultado       text default null,
  p_medico          text default null,
  p_documento_url   text default null,
  p_observacoes     text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_item          public.itens_pendencia;
  v_evento_id     uuid;
  v_periodicidade integer;
  v_proximo_venc  date;
begin
  if not public.fn_e_operador() then
    raise exception 'Apenas a operação registra o resultado do exame.'
      using errcode = 'insufficient_privilege';
  end if;

  -- Os outros quatro desfechos não fecham o ciclo nem pedem documento.
  if p_desfecho is distinct from 'fez_apto' then
    perform public.fn_registrar_desfecho(p_item_id, p_desfecho, p_observacoes);
    return null;
  end if;

  -- Guarda de acesso: existência do item e permissão.
  v_item := public.fn_exigir_acesso_ao_item(p_item_id);

  -- Trava de linha (0020): quem chega depois espera o commit de quem chegou
  -- antes e relê o item atualizado, então a checagem de etapa abaixo enxerga
  -- o resultado da primeira chamada.
  select * into v_item from public.itens_pendencia where id = p_item_id for update;

  -- 0034: o resultado sai do agendado ou da tratativa do inapto.
  if v_item.etapa not in ('agendado', 'inapto_em_tratativa', 'tratativa_com_qsms') then
    raise exception 'O resultado só é registrado com o colaborador agendado ou durante a tratativa do inapto.'
      using errcode = 'check_violation';
  end if;

  if nullif(btrim(p_documento_url), '') is null then
    raise exception 'Anexe o ASO para registrar "fez e apto".'
      using errcode = 'check_violation';
  end if;

  if p_data_documento is null then
    raise exception 'Informe a data do documento.' using errcode = 'check_violation';
  end if;

  if p_data_documento > public.hoje() then
    raise exception 'A data do documento não pode estar no futuro.' using errcode = 'check_violation';
  end if;

  if p_data_realizado > public.hoje() then
    raise exception 'A data de realização não pode estar no futuro.' using errcode = 'check_violation';
  end if;

  if p_resultado is null or p_resultado not in ('apto','apto_com_restricao') then
    raise exception 'Resultado inválido para "fez e apto": %', coalesce(p_resultado, '(vazio)')
      using errcode = 'check_violation';
  end if;

  insert into public.eventos_requisito (
    colaborador_id, tipo_requisito_id, data_realizado, data_documento,
    resultado, clinica, medico, documento_url, observacoes, registrado_por
  ) values (
    v_item.colaborador_id, v_item.tipo_requisito_id,
    coalesce(p_data_realizado, v_item.data_agendada), p_data_documento,
    p_resultado, v_item.clinica, coalesce(p_medico, v_item.medico),
    p_documento_url, p_observacoes, auth.uid()
  )
  returning id into v_evento_id;

  perform set_config('giro.observacao',
    coalesce(p_observacoes, 'Fez o exame e está apto. ASO anexado. Resultado: ' || p_resultado), true);

  update public.itens_pendencia
     set etapa = 'concluido',
         desfecho = 'fez_apto',
         compareceu = true,
         evento_id = v_evento_id
   where id = p_item_id;

  select periodicidade_meses into v_periodicidade
    from public.tipos_requisito where id = v_item.tipo_requisito_id;

  v_proximo_venc := (coalesce(p_data_realizado, p_data_documento)
                     + (v_periodicidade || ' months')::interval)::date;

  insert into public.itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa)
  values (v_item.colaborador_id, v_item.tipo_requisito_id, v_proximo_venc, 'previsto')
  on conflict do nothing;

  return v_evento_id;
end;
$fn$;

create or replace function public.fn_registrar_desfecho(
  p_item_id uuid,
  p_desfecho text,
  p_observacao text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_item     public.itens_pendencia;
  v_proxima  text;
  v_rotulo   text;
begin
  if not public.fn_e_operador() then
    raise exception 'Apenas a operação registra o desfecho do exame.' using errcode = 'insufficient_privilege';
  end if;

  -- 0021: "fez e apto" só com o ASO anexado, por Registrar resultado.
  if p_desfecho = 'fez_apto' then
    raise exception 'Para "fez e apto", use Registrar resultado com o ASO anexado.'
      using errcode = 'check_violation';
  end if;

  v_item := public.fn_exigir_acesso_ao_item(p_item_id);

  -- 0034: o desfecho sai do agendado.
  if v_item.etapa <> 'agendado' then
    raise exception 'O desfecho só é registrado com o colaborador agendado.'
      using errcode = 'check_violation';
  end if;

  v_proxima := case p_desfecho
    when 'fez_inapto'         then 'inapto_em_tratativa'
    when 'faltou'             then 'previsto'
    when 'incompleto'         then 'previsto'
    when 'retorno_necessario' then 'previsto'
  end;

  if v_proxima is null then
    raise exception 'Desfecho inválido: %', p_desfecho using errcode = 'check_violation';
  end if;

  v_rotulo := case p_desfecho
    when 'fez_inapto'         then 'Fez o exame e foi considerado inapto.'
    when 'faltou'             then 'Faltou ao exame.'
    when 'incompleto'         then 'Foi à clínica mas não fez todos os exames.'
    when 'retorno_necessario' then 'Fez o exame, houve alteração e é preciso retornar.'
  end;

  perform set_config('giro.observacao', coalesce(p_observacao, v_rotulo), true);

  if v_proxima = 'previsto' then
    -- Novo ciclo a combinar com o supervisor: o agendamento velho só confunde.
    update public.itens_pendencia
       set etapa = v_proxima,
           desfecho = p_desfecho,
           compareceu = (p_desfecho <> 'faltou'),
           data_liberacao_proposta = null,
           clinica_id = null,
           data_agendada = null,
           hora_agendada = null,
           dados_informados_em = null
     where id = p_item_id;
  else
    update public.itens_pendencia
       set etapa = v_proxima,
           desfecho = p_desfecho,
           compareceu = true
     where id = p_item_id;
  end if;
end;
$fn$;

-- -----------------------------------------------------------------------------
-- 6. Funções que saem
-- -----------------------------------------------------------------------------
drop function if exists public.fn_supervisor_aceitou(uuid[], text);
drop function if exists public.fn_enviar_clinica(uuid, text);

-- -----------------------------------------------------------------------------
-- 7. Permissões (repetidas para a migration valer sozinha)
-- -----------------------------------------------------------------------------
revoke all on function public.fn_registrar_resposta_qsms(uuid[], text, date, time, uuid, text, text) from public;
revoke all on function public.fn_registrar_resposta_qsms(uuid[], text, date, time, uuid, text, text) from anon;
grant execute on function public.fn_registrar_resposta_qsms(uuid[], text, date, time, uuid, text, text) to authenticated;

revoke all on function public.fn_mover_etapa(uuid, text, date, text) from public;
revoke all on function public.fn_mover_etapa(uuid, text, date, text) from anon;
grant execute on function public.fn_mover_etapa(uuid, text, date, text) to authenticated;

revoke all on function public.fn_registrar_resultado(uuid, text, date, date, text, text, text, text) from public;
revoke all on function public.fn_registrar_resultado(uuid, text, date, date, text, text, text, text) from anon;
grant execute on function public.fn_registrar_resultado(uuid, text, date, date, text, text, text, text) to authenticated;

revoke all on function public.fn_registrar_desfecho(uuid, text, text) from public;
revoke all on function public.fn_registrar_desfecho(uuid, text, text) from anon;
grant execute on function public.fn_registrar_desfecho(uuid, text, text) to authenticated;
