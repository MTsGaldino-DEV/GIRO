-- =============================================================================
-- GIRO — 0029 · Avaliação psicológica (AVP) na conferência de exames
--
-- Spec: docs/superpowers/specs/2026-12-07-avp-na-conferencia-design.md
--
--   1. aso_arquivos ganha `tipo` ('aso' | 'avp'). A tabela passa a guardar os
--      arquivos dos dois exames; o nome fica por compatibilidade.
--   2. A lógica de lançamento da fn_confirmar_aso_conferencia (0028) vira
--      fn_lancar_exame_conferido, que recebe o requisito.
--   3. fn_confirmar_aso_conferencia ganha p_tipo e p_tambem_avp, com padrão: a
--      chamada antiga, de 3 argumentos, continua funcionando.
--
-- Depois desta, NÃO reaplicar a 0027 nem a 0028 sozinhas: elas recriariam a
-- assinatura de 3 argumentos ao lado da nova e a chamada ficaria ambígua.
--
-- Idempotente. NÃO aplicar sem revisão.
-- =============================================================================

alter table public.aso_arquivos
  add column if not exists tipo text not null default 'aso' check (tipo in ('aso', 'avp'));

comment on column public.aso_arquivos.tipo is
  'Exame do arquivo: aso ou avp. Vem do nome do arquivo e pode ser trocado na conferência.';

-- -----------------------------------------------------------------------------
-- fn_lancar_exame_conferido: grava o exame de UM requisito a partir do arquivo
-- conferido. Corpo da fn_confirmar_aso_conferencia da 0028, com o requisito por
-- parâmetro. Interna: só a RPC abaixo chama (ela valida quem e o quê).
--
-- Cria o evento, ou reaproveita o da mesma data (anexando o arquivo se faltar), e
-- então, só no item aberto DESTE requisito:
--   - apto: conclui e abre o próximo ciclo, se a data é mais nova que o último
--     apto e o evento está livre; senão só reposiciona o vencimento (e só quando a
--     data é mais nova);
--   - inapto: leva o item para inapto_em_tratativa.
-- -----------------------------------------------------------------------------
create or replace function public.fn_lancar_exame_conferido(
  p_arquivo public.aso_arquivos,
  p_requisito text,
  p_data date,
  p_resultado text,
  p_observacao_evento text
)
returns uuid
language plpgsql
set search_path = public
as $fn$
declare
  v_sigla         text := case when p_requisito = 'ASO Periódico' then 'ASO' else 'AVP' end;
  v_item          public.itens_pendencia;
  v_tem_item      boolean := false;
  v_tipo_id       uuid;
  v_periodicidade integer;
  v_evento_id     uuid;
  v_doc_atual     text;
  v_doc_final     text;
  v_ultimo_apto   date;
  v_mais_nova     boolean;
  v_res_evento    text;
  v_evento_usado  boolean;
  v_gravou        boolean := false;
  v_concluiu      boolean := false;
begin
  select id, periodicidade_meses into v_tipo_id, v_periodicidade
    from public.tipos_requisito where nome = p_requisito;
  if v_tipo_id is null then
    raise exception 'Tipo de requisito "%" inexistente.', p_requisito using errcode = 'no_data_found';
  end if;

  -- A data do último apto ANTES de o evento novo existir. greatest ignora nulos.
  select max(greatest(e.data_realizado, e.data_documento)) into v_ultimo_apto
    from public.eventos_requisito e
   where e.colaborador_id = p_arquivo.colaborador_id
     and e.tipo_requisito_id = v_tipo_id
     and e.resultado in ('apto', 'apto_com_restricao');

  select id, documento_url into v_evento_id, v_doc_atual
    from public.eventos_requisito
   where colaborador_id = p_arquivo.colaborador_id
     and tipo_requisito_id = v_tipo_id
     and data_documento = p_data
   order by criado_em
   limit 1;

  if v_evento_id is null then
    insert into public.eventos_requisito (
      colaborador_id, tipo_requisito_id, data_documento, resultado,
      documento_url, observacoes, registrado_por
    ) values (
      p_arquivo.colaborador_id, v_tipo_id, p_data, p_resultado,
      p_arquivo.storage_path, p_observacao_evento, auth.uid()
    )
    returning id into v_evento_id;
    v_gravou := true;
  elsif nullif(btrim(v_doc_atual), '') is null then
    update public.eventos_requisito
       set documento_url = p_arquivo.storage_path
     where id = v_evento_id;
    v_gravou := true;
  end if;

  select documento_url, resultado into v_doc_final, v_res_evento
    from public.eventos_requisito where id = v_evento_id;

  v_mais_nova := v_ultimo_apto is null or p_data > v_ultimo_apto;
  -- Evento reaproveitado que já fechou um item.
  v_evento_usado := exists (select 1 from public.itens_pendencia where evento_id = v_evento_id);

  select * into v_item
    from public.itens_pendencia
   where colaborador_id = p_arquivo.colaborador_id
     and tipo_requisito_id = v_tipo_id
     and etapa not in ('concluido', 'cancelado')
   for update;
  v_tem_item := found;

  if p_resultado in ('apto', 'apto_com_restricao') then
    if v_tem_item
       and v_mais_nova
       and v_res_evento in ('apto', 'apto_com_restricao')
       and not v_evento_usado
       and nullif(btrim(v_doc_final), '') is not null then

      perform set_config('giro.observacao', 'Concluído pela conferência de ' || v_sigla || '.', true);

      update public.itens_pendencia
         set etapa = 'concluido',
             desfecho = 'fez_apto',
             compareceu = true,
             evento_id = v_evento_id
       where id = v_item.id;

      insert into public.itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa)
      values (p_arquivo.colaborador_id, v_tipo_id,
              (p_data + (v_periodicidade || ' months')::interval)::date, 'previsto')
      on conflict do nothing;

      v_concluiu := true;
    end if;

    if not v_concluiu and v_mais_nova and v_res_evento in ('apto', 'apto_com_restricao') then
      update public.itens_pendencia
         set data_vencimento = (p_data + (v_periodicidade || ' months')::interval)::date
       where colaborador_id = p_arquivo.colaborador_id
         and tipo_requisito_id = v_tipo_id
         and etapa <> 'concluido';
    end if;

  elsif v_tem_item
        and v_mais_nova
        and v_res_evento = 'inapto'
        and v_item.etapa in ('previsto', 'data_proposta', 'confirmando_supervisor', 'agendado') then
    perform set_config('giro.observacao', v_sigla || ' inapto confirmado na conferência.', true);

    update public.itens_pendencia
       set etapa = 'inapto_em_tratativa',
           desfecho = 'fez_inapto',
           compareceu = true
     where id = v_item.id;
  end if;

  if v_gravou then
    insert into public.auditoria_colaborador (
      colaborador_id, usuario_id, acao, entidade, entidade_id,
      campo, valor_anterior, valor_novo, origem
    ) values (
      p_arquivo.colaborador_id, auth.uid(), 'anexou', 'documento', v_evento_id,
      p_requisito, null, to_char(p_data, 'DD/MM/YYYY'),
      'Conferência manual de ' || v_sigla
    );
  end if;

  return v_evento_id;
end;
$fn$;

revoke all on function public.fn_lancar_exame_conferido(public.aso_arquivos, text, date, text, text) from public;
revoke all on function public.fn_lancar_exame_conferido(public.aso_arquivos, text, date, text, text) from anon;
revoke all on function public.fn_lancar_exame_conferido(public.aso_arquivos, text, date, text, text) from authenticated;

-- -----------------------------------------------------------------------------
-- fn_confirmar_aso_conferencia: a pessoa conferiu o arquivo.
--
-- p_tipo nulo usa o tipo da linha. p_tambem_avp: o ASO também registra a
-- "Av. Psicológica" (mesma data e mesmo arquivo, como apta). Devolve o id do
-- evento do tipo principal.
-- -----------------------------------------------------------------------------
drop function if exists public.fn_confirmar_aso_conferencia(uuid, date, text);

create or replace function public.fn_confirmar_aso_conferencia(
  p_arquivo_id uuid,
  p_data_documento date,
  p_resultado text default 'apto',
  p_tipo text default null,
  p_tambem_avp boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_arq       public.aso_arquivos;
  v_tipo      text;
  v_evento_id uuid;
begin
  if not public.fn_e_operador() then
    raise exception 'Apenas a operação confere ASO.' using errcode = 'insufficient_privilege';
  end if;

  if p_resultado not in ('apto','apto_com_restricao','inapto') then
    raise exception 'Resultado inválido.' using errcode = 'check_violation';
  end if;
  if p_data_documento is null then
    raise exception 'Informe a data do exame.' using errcode = 'check_violation';
  end if;
  if p_data_documento > public.hoje() then
    raise exception 'A data do exame não pode estar no futuro.' using errcode = 'check_violation';
  end if;
  if p_data_documento < date '2000-01-01' then
    raise exception 'Data anterior a 2000 — confira o ano.' using errcode = 'check_violation';
  end if;

  -- Trava a linha: dois cliques simultâneos não criam dois eventos.
  select * into v_arq from public.aso_arquivos where id = p_arquivo_id for update;
  if not found then
    raise exception 'Arquivo não encontrado.' using errcode = 'no_data_found';
  end if;
  if v_arq.situacao <> 'pendente' then
    raise exception 'Este arquivo já foi tratado. Atualize a lista.' using errcode = 'check_violation';
  end if;

  v_tipo := coalesce(p_tipo, v_arq.tipo);
  if v_tipo not in ('aso', 'avp') then
    raise exception 'Tipo de exame inválido.' using errcode = 'check_violation';
  end if;

  -- Tudo é validado antes de gravar qualquer coisa.
  if coalesce(p_tambem_avp, false) then
    if v_tipo <> 'aso' then
      raise exception 'A avaliação psicológica junto só vale para um ASO.' using errcode = 'check_violation';
    end if;
    if p_resultado = 'inapto' then
      raise exception 'ASO inapto não registra a avaliação psicológica junto.' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.colaboradores c where c.id = v_arq.colaborador_id and c.exige_avp) then
      raise exception 'Este colaborador não exige avaliação psicológica.' using errcode = 'check_violation';
    end if;
  end if;

  v_evento_id := public.fn_lancar_exame_conferido(
    v_arq,
    case v_tipo when 'aso' then 'ASO Periódico' else 'Avaliação Psicossocial (AVP)' end,
    p_data_documento,
    p_resultado,
    'Conferência manual de ' || upper(v_tipo) || '.'
  );

  if coalesce(p_tambem_avp, false) then
    perform public.fn_lancar_exame_conferido(
      v_arq, 'Avaliação Psicossocial (AVP)', p_data_documento, 'apto',
      'Av. Psicológica registrada no ASO (conferência manual).'
    );
  end if;

  update public.aso_arquivos
     set situacao = 'resolvido',
         tipo = v_tipo,
         evento_id = v_evento_id,
         resolvido_em = now(),
         resolvido_por = auth.uid()
   where id = p_arquivo_id;

  return v_evento_id;
end;
$fn$;

revoke all on function public.fn_confirmar_aso_conferencia(uuid, date, text, text, boolean) from public;
revoke all on function public.fn_confirmar_aso_conferencia(uuid, date, text, text, boolean) from anon;
grant execute on function public.fn_confirmar_aso_conferencia(uuid, date, text, text, boolean) to authenticated;

notify pgrst, 'reload schema';
