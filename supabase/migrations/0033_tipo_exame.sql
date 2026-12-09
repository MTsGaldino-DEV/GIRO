-- =============================================================================
-- GIRO — 0033 · Tipo do exame (periódico, admissional, retorno ao trabalho)
--
-- Regra de Matheus (09/12/2026): o ASO de retorno ao trabalho NÃO substitui o
-- periódico. Quem se afastou e voltou ainda precisa fazer o periódico, e o mesmo
-- vale para a avaliação psicológica (AVP). Até aqui o banco não distinguia o tipo
-- de exame: todo ASO virava "ASO Periódico" e o de retorno, por ser o mais
-- recente, reiniciava o relógio de 12 (ASO) ou 24 meses (AVP). Oito pessoas
-- ficaram "em dia" por isso e foram corrigidas à mão (scripts/corrigir-retorno-
-- ao-trabalho.mjs); esta migration fecha a porta para não se repetir.
--
-- O que muda:
--   1. eventos_requisito.tipo_exame: 'periodico' (padrão), 'admissional' ou
--      'retorno'. O padrão mantém tudo o que já existe e todo código que não
--      informa o tipo.
--   2. vw_status_colaborador e vw_pendencias_geset ignoram o evento de retorno:
--      quem define o vencimento é o último exame apto que NÃO é de retorno.
--   3. vw_eventos_colaborador traz o tipo e não calcula "vence em" para retorno.
--   4. fn_conclusoes_por_mes não conta retorno como ciclo concluído.
--   5. fn_registrar_aso_retroativo, fn_confirmar_aso_conferencia e
--      fn_lancar_exame_conferido recebem p_tipo_exame (padrão 'periodico'). Com
--      'retorno' o evento é gravado, mas não conclui nem reposiciona o item
--      aberto, e a data dele não entra no "último apto" que decide se um exame é
--      mais novo.
--   6. fn_definir_tipo_exame: corrige o tipo de um exame já registrado (o do
--      importador, ou um lançamento errado), realinha o item aberto e audita.
--
-- Decisões que ficam registradas aqui:
--   - Admissional conta como início de ciclo (igual a periódico): quem entrou
--     fez o primeiro exame do ciclo. Só o retorno fica fora.
--   - Retorno fica fora também da fila "Falta lançar no GESET": ela mostra o
--     exame que define o vencimento. Se o QSMS precisar lançar o ASO de retorno
--     no GESET, essa fila passa a incluí-lo numa próxima migration.
--
-- Assinaturas: as três funções de gravação ganham um parâmetro no fim, com
-- padrão. Como a lista de argumentos muda, a assinatura antiga é removida (a
-- chamada de 3, 5 ou 6 argumentos continua valendo contra a nova, pelos padrões)
-- e o EXECUTE é concedido de novo.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Coluna
-- -----------------------------------------------------------------------------
alter table public.eventos_requisito
  add column if not exists tipo_exame text not null default 'periodico';

alter table public.eventos_requisito
  drop constraint if exists eventos_requisito_tipo_exame_chk;
alter table public.eventos_requisito
  add constraint eventos_requisito_tipo_exame_chk
  check (tipo_exame in ('periodico', 'admissional', 'retorno'));

comment on column public.eventos_requisito.tipo_exame is
  'periodico (padrão), admissional ou retorno. Retorno ao trabalho não reinicia o ciclo do periódico (0033).';

-- -----------------------------------------------------------------------------
-- 2. vw_status_colaborador: o corpo da 0017 com o filtro do retorno.
-- Colunas, tipos e ordem idênticos, por isso create or replace basta.
-- -----------------------------------------------------------------------------
create or replace view public.vw_status_colaborador
with (security_invoker = true) as
with ultimo_evento as (
  select distinct on (e.colaborador_id, e.tipo_requisito_id)
    e.colaborador_id,
    e.tipo_requisito_id,
    coalesce(e.data_realizado, e.data_documento) as data_referencia,
    e.resultado,
    e.estimado
  from public.eventos_requisito e
  where e.resultado in ('apto', 'apto_com_restricao')
    and e.tipo_exame <> 'retorno'
  order by e.colaborador_id, e.tipo_requisito_id,
           coalesce(e.data_realizado, e.data_documento) desc
),
base as (
  select
    c.id            as colaborador_id,
    c.matricula,
    c.nome,
    c.cargo,
    c.polo,
    c.local,
    c.situacao,
    c.supervisor_id,
    s.nome          as supervisor_nome,
    s.email         as supervisor_email,
    t.id            as tipo_requisito_id,
    t.nome          as requisito,
    t.exige_jejum,
    ue.data_referencia as ultimo_documento,
    ue.estimado        as ultimo_documento_estimado,
    case when ue.data_referencia is not null
         then (ue.data_referencia + (t.periodicidade_meses || ' months')::interval)::date
    end as data_vencimento
  from public.colaboradores c
  cross join public.tipos_requisito t
  left join ultimo_evento ue
    on ue.colaborador_id = c.id and ue.tipo_requisito_id = t.id
  left join public.supervisores s
    on s.id = c.supervisor_id
  where c.ativo = true
    and t.ativo = true
    and (t.opcional = false or c.exige_avp = true)
)
select
  b.*,
  (b.data_vencimento - public.hoje()) as dias_restantes,
  case
    when b.data_vencimento is null                        then 'sem_registro'
    when (b.data_vencimento - public.hoje()) < 0          then 'vencido'
    when (b.data_vencimento - public.hoje()) < 15         then 'critico'
    when (b.data_vencimento - public.hoje()) <= 30        then 'atencao'
    when (b.data_vencimento - public.hoje()) <= 90        then 'programar'
    else 'ok'
  end as status,
  case
    when b.data_vencimento is null                        then 0
    when (b.data_vencimento - public.hoje()) < 0          then 1
    when (b.data_vencimento - public.hoje()) < 15         then 2
    when (b.data_vencimento - public.hoje()) <= 30        then 3
    when (b.data_vencimento - public.hoje()) <= 90        then 4
    else 5
  end as peso_status,
  (b.situacao <> 'trabalhando') as bloqueado_para_agendamento,
  (b.data_vencimento - 7)                                  as data_limite_marcar,
  (b.data_vencimento is not null
   and (b.data_vencimento - 7) < public.hoje())             as limite_marcacao_estourado
from base b;

comment on view public.vw_status_colaborador is
  'Status de conformidade por colaborador × requisito, incluindo quem nunca teve registro. Respeita RLS. Faixa programar: 90 a 31 dias (0017). Exame de retorno ao trabalho não conta para o vencimento (0033).';

-- -----------------------------------------------------------------------------
-- 3. vw_pendencias_geset: o último exame apto que define o vencimento.
-- -----------------------------------------------------------------------------
create or replace view public.vw_pendencias_geset
with (security_invoker = true) as
with ultimo as (
  select distinct on (e.colaborador_id, e.tipo_requisito_id)
    e.id,
    e.colaborador_id,
    e.tipo_requisito_id,
    e.data_documento,
    e.geset_lancado_em,
    e.geset_cobrado_em,
    e.criado_em,
    coalesce(e.data_realizado, e.data_documento) as data_referencia
  from public.eventos_requisito e
  where e.resultado in ('apto', 'apto_com_restricao')
    and e.tipo_exame <> 'retorno'
  order by e.colaborador_id, e.tipo_requisito_id,
           coalesce(e.data_realizado, e.data_documento) desc, e.criado_em desc, e.id
)
select
  u.id as evento_id,
  c.id as colaborador_id,
  c.matricula,
  c.nome,
  c.cargo,
  t.nome as requisito,
  u.data_documento,
  (u.data_referencia + (t.periodicidade_meses || ' months')::interval)::date as data_vencimento,
  ((u.data_referencia + (t.periodicidade_meses || ' months')::interval)::date - public.hoje()) as dias_restantes,
  c.foto_url,
  s.nome as supervisor_nome,
  u.geset_cobrado_em,
  (public.hoje() - (u.criado_em at time zone 'America/Sao_Paulo')::date) as dias_desde_conclusao
from ultimo u
join public.colaboradores c on c.id = u.colaborador_id
join public.tipos_requisito t on t.id = u.tipo_requisito_id
left join public.supervisores s on s.id = c.supervisor_id
where u.geset_lancado_em is null
  and c.ativo = true
  and t.ativo = true
  and (t.opcional = false or c.exige_avp = true);

-- -----------------------------------------------------------------------------
-- 4. vw_eventos_colaborador: ganha tipo_exame no fim; retorno não "vence".
-- -----------------------------------------------------------------------------
create or replace view public.vw_eventos_colaborador
with (security_invoker = true) as
select
  e.id,
  e.colaborador_id,
  e.tipo_requisito_id,
  t.nome            as requisito,
  e.data_realizado,
  e.data_documento,
  case when e.tipo_exame = 'retorno' then null
       else (coalesce(e.data_realizado, e.data_documento)
             + (t.periodicidade_meses || ' months')::interval)::date
  end as vencia_em,
  e.resultado,
  e.clinica,
  e.medico,
  e.documento_url,
  e.observacoes,
  e.estimado,
  e.criado_em,
  e.tipo_exame
from public.eventos_requisito e
join public.tipos_requisito t on t.id = e.tipo_requisito_id;

-- -----------------------------------------------------------------------------
-- 5. fn_conclusoes_por_mes: ciclo concluído não inclui retorno ao trabalho.
-- -----------------------------------------------------------------------------
create or replace function public.fn_conclusoes_por_mes(p_meses integer default 12)
returns table(mes date, quantidade bigint)
language sql
stable
set search_path to 'public'
as $fn$
  select
    m.mes::date,
    count(e.id)
  from generate_series(
    date_trunc('month', public.hoje()) - ((greatest(p_meses, 1) - 1) || ' months')::interval,
    date_trunc('month', public.hoje()),
    interval '1 month'
  ) as m(mes)
  left join public.eventos_requisito e
    on date_trunc('month', e.data_documento) = m.mes
   and e.resultado in ('apto', 'apto_com_restricao')
   and e.tipo_exame <> 'retorno'
  group by m.mes
  order by m.mes;
$fn$;

-- -----------------------------------------------------------------------------
-- 6. fn_lancar_exame_conferido: corpo da 0029 com p_tipo_exame.
--
-- Com 'retorno': grava (ou reaproveita) o evento e a trilha, e para. Não conclui
-- o item aberto, não o reposiciona e não o leva a inapto: o retorno não é o
-- exame do ciclo. O "último apto" que decide se um exame é mais novo também
-- deixa de contar retorno.
-- -----------------------------------------------------------------------------
drop function if exists public.fn_lancar_exame_conferido(public.aso_arquivos, text, date, text, text);

create or replace function public.fn_lancar_exame_conferido(
  p_arquivo public.aso_arquivos,
  p_requisito text,
  p_data date,
  p_resultado text,
  p_observacao_evento text,
  p_tipo_exame text default 'periodico'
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
  if p_tipo_exame not in ('periodico', 'admissional', 'retorno') then
    raise exception 'Tipo de exame inválido.' using errcode = 'check_violation';
  end if;

  select id, periodicidade_meses into v_tipo_id, v_periodicidade
    from public.tipos_requisito where nome = p_requisito;
  if v_tipo_id is null then
    raise exception 'Tipo de requisito "%" inexistente.', p_requisito using errcode = 'no_data_found';
  end if;

  -- A data do último apto do ciclo ANTES de o evento novo existir. greatest ignora
  -- nulos. Retorno ao trabalho não faz parte do ciclo.
  select max(greatest(e.data_realizado, e.data_documento)) into v_ultimo_apto
    from public.eventos_requisito e
   where e.colaborador_id = p_arquivo.colaborador_id
     and e.tipo_requisito_id = v_tipo_id
     and e.resultado in ('apto', 'apto_com_restricao')
     and e.tipo_exame <> 'retorno';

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
      documento_url, observacoes, registrado_por, tipo_exame
    ) values (
      p_arquivo.colaborador_id, v_tipo_id, p_data, p_resultado,
      p_arquivo.storage_path, p_observacao_evento, auth.uid(), p_tipo_exame
    )
    returning id into v_evento_id;
    v_gravou := true;
  elsif nullif(btrim(v_doc_atual), '') is null then
    update public.eventos_requisito
       set documento_url = p_arquivo.storage_path
     where id = v_evento_id;
    v_gravou := true;
  end if;

  -- Retorno ao trabalho: só o registro. O ciclo do periódico não se mexe.
  if p_tipo_exame = 'retorno' then
    if v_gravou then
      insert into public.auditoria_colaborador (
        colaborador_id, usuario_id, acao, entidade, entidade_id,
        campo, valor_anterior, valor_novo, origem
      ) values (
        p_arquivo.colaborador_id, auth.uid(), 'anexou', 'documento', v_evento_id,
        p_requisito || ' (retorno ao trabalho)', null, to_char(p_data, 'DD/MM/YYYY'),
        'Conferência manual de ' || v_sigla
      );
    end if;
    return v_evento_id;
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

revoke all on function public.fn_lancar_exame_conferido(public.aso_arquivos, text, date, text, text, text) from public;
revoke all on function public.fn_lancar_exame_conferido(public.aso_arquivos, text, date, text, text, text) from anon;
revoke all on function public.fn_lancar_exame_conferido(public.aso_arquivos, text, date, text, text, text) from authenticated;

-- -----------------------------------------------------------------------------
-- 7. fn_confirmar_aso_conferencia: corpo vigente (0029) com p_tipo_exame.
-- O tipo vale para o exame principal e, com p_tambem_avp, para a AVP junto. A
-- linha que só confere a data de um exame já registrado não muda o tipo dele
-- (para isso, fn_definir_tipo_exame).
-- -----------------------------------------------------------------------------
drop function if exists public.fn_confirmar_aso_conferencia(uuid, date, text, text, boolean);

create or replace function public.fn_confirmar_aso_conferencia(
  p_arquivo_id uuid,
  p_data_documento date,
  p_resultado text default 'apto',
  p_tipo text default null,
  p_tambem_avp boolean default false,
  p_tipo_exame text default 'periodico'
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
  v_rotulo    text;
begin
  if not public.fn_e_operador() then
    raise exception 'Apenas a operação confere ASO.' using errcode = 'insufficient_privilege';
  end if;

  if p_resultado not in ('apto','apto_com_restricao','inapto') then
    raise exception 'Resultado inválido.' using errcode = 'check_violation';
  end if;
  if p_tipo_exame not in ('periodico', 'admissional', 'retorno') then
    raise exception 'Tipo de exame inválido.' using errcode = 'check_violation';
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

  -- Linha que confere a data de um exame já no Radar: corrige, não cria outro.
  if v_arq.evento_conferido_id is not null then
    if v_tipo <> v_arq.tipo or coalesce(p_tambem_avp, false) then
      raise exception 'Esta linha só confere a data de um exame já registrado.' using errcode = 'check_violation';
    end if;
    v_evento_id := public.fn_corrigir_data_conferida(v_arq.evento_conferido_id, p_data_documento);
    update public.aso_arquivos
       set situacao = 'resolvido',
           evento_id = v_evento_id,
           resolvido_em = now(),
           resolvido_por = auth.uid()
     where id = p_arquivo_id;
    return v_evento_id;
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

  v_rotulo := case p_tipo_exame when 'retorno' then ' (retorno ao trabalho)' when 'admissional' then ' (admissional)' else '' end;

  v_evento_id := public.fn_lancar_exame_conferido(
    v_arq,
    case v_tipo when 'aso' then 'ASO Periódico' else 'Avaliação Psicossocial (AVP)' end,
    p_data_documento,
    p_resultado,
    'Conferência manual de ' || upper(v_tipo) || v_rotulo || '.',
    p_tipo_exame
  );

  if coalesce(p_tambem_avp, false) then
    perform public.fn_lancar_exame_conferido(
      v_arq, 'Avaliação Psicossocial (AVP)', p_data_documento, 'apto',
      'Av. Psicológica registrada no ASO (conferência manual)' || v_rotulo || '.',
      p_tipo_exame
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

revoke all on function public.fn_confirmar_aso_conferencia(uuid, date, text, text, boolean, text) from public;
revoke all on function public.fn_confirmar_aso_conferencia(uuid, date, text, text, boolean, text) from anon;
grant execute on function public.fn_confirmar_aso_conferencia(uuid, date, text, text, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 8. fn_registrar_aso_retroativo: corpo vigente (0021) com p_tipo_exame.
-- Retorno: grava o evento e não mexe no vencimento do item aberto.
-- -----------------------------------------------------------------------------
drop function if exists public.fn_registrar_aso_retroativo(uuid, uuid, date, text, boolean, text);

create or replace function public.fn_registrar_aso_retroativo(
  p_colaborador_id uuid,
  p_tipo_requisito_id uuid,
  p_data_documento date,
  p_documento_url text,
  p_estimado boolean default false,
  p_observacoes text default null,
  p_tipo_exame text default 'periodico'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_evento_id     uuid;
  v_periodicidade integer;
  v_venc          date;
begin
  if not public.fn_e_operador() then
    raise exception 'Apenas QSMS e supervisão registra ASO retroativo.' using errcode = 'insufficient_privilege';
  end if;

  if p_tipo_exame not in ('periodico', 'admissional', 'retorno') then
    raise exception 'Tipo de exame inválido.' using errcode = 'check_violation';
  end if;

  -- 0021: exame anterior só com o ASO anexado.
  if nullif(btrim(p_documento_url), '') is null then
    raise exception 'Anexe o ASO (PDF, JPG ou PNG) para lançar o exame anterior.'
      using errcode = 'check_violation';
  end if;

  if p_data_documento > public.hoje() then
    raise exception 'A data do documento não pode estar no futuro.' using errcode = 'check_violation';
  end if;

  select periodicidade_meses into v_periodicidade
    from public.tipos_requisito where id = p_tipo_requisito_id;
  if not found then
    raise exception 'Tipo de requisito inexistente.' using errcode = 'no_data_found';
  end if;

  insert into public.eventos_requisito (
    colaborador_id, tipo_requisito_id, data_documento, resultado,
    documento_url, estimado, observacoes, registrado_por, tipo_exame
  ) values (
    p_colaborador_id, p_tipo_requisito_id, p_data_documento, 'apto',
    p_documento_url,
    coalesce(p_estimado, false),
    coalesce(p_observacoes, case when p_estimado
             then 'Data estimada na carga inicial (Prox. Exame − periodicidade).' end),
    auth.uid(), p_tipo_exame
  )
  returning id into v_evento_id;

  -- Retorno ao trabalho não é o exame do ciclo: o vencimento do item não muda.
  if p_tipo_exame <> 'retorno' then
    v_venc := (p_data_documento + (v_periodicidade || ' months')::interval)::date;

    -- O item que existia por falta de registro agora tem vencimento de verdade.
    update public.itens_pendencia
       set data_vencimento = v_venc
     where colaborador_id = p_colaborador_id
       and tipo_requisito_id = p_tipo_requisito_id
       and etapa <> 'concluido';
  end if;

  return v_evento_id;
end;
$fn$;

revoke all on function public.fn_registrar_aso_retroativo(uuid, uuid, date, text, boolean, text, text) from public;
revoke all on function public.fn_registrar_aso_retroativo(uuid, uuid, date, text, boolean, text, text) from anon;
grant execute on function public.fn_registrar_aso_retroativo(uuid, uuid, date, text, boolean, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 9. fn_definir_tipo_exame: troca o tipo de um exame já registrado.
--
-- Serve para o que o importador marcou pelo nome do arquivo (e pode ter errado) e
-- para um lançamento no tipo errado. O vencimento é derivado da view, então ele
-- se move sozinho; o item aberto guarda o vencimento em coluna e é realinhado
-- aqui, como em fn_excluir_exame (sem nenhum exame apto de ciclo, volta a vencer
-- hoje, como quem não tem registro). Não reabre nem desfaz um item já concluído
-- por este exame: isso é decisão de quem trata o caso.
-- -----------------------------------------------------------------------------
create or replace function public.fn_definir_tipo_exame(
  p_evento_id uuid,
  p_tipo text
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_ev        public.eventos_requisito;
  v_requisito text;
  v_rotulos   constant jsonb := '{"periodico":"periódico","admissional":"admissional","retorno":"retorno ao trabalho"}';
begin
  if not public.fn_e_operador() then
    raise exception 'Apenas a operação altera o tipo do exame.' using errcode = 'insufficient_privilege';
  end if;
  if p_tipo not in ('periodico', 'admissional', 'retorno') then
    raise exception 'Tipo de exame inválido.' using errcode = 'check_violation';
  end if;

  select * into v_ev from public.eventos_requisito where id = p_evento_id for update;
  if not found then
    raise exception 'Exame não encontrado. Atualize a lista.' using errcode = 'no_data_found';
  end if;
  if v_ev.tipo_exame = p_tipo then
    return;
  end if;

  update public.eventos_requisito set tipo_exame = p_tipo where id = p_evento_id;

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
    v_ev.colaborador_id, auth.uid(), 'alterou', 'colaborador', v_ev.colaborador_id,
    'tipo do exame (' || v_requisito || ' de ' || to_char(v_ev.data_documento, 'DD/MM/YYYY') || ')',
    v_rotulos ->> v_ev.tipo_exame, v_rotulos ->> p_tipo,
    'Perfil do Colaborador'
  );
end;
$fn$;

revoke all on function public.fn_definir_tipo_exame(uuid, text) from public;
revoke all on function public.fn_definir_tipo_exame(uuid, text) from anon;
grant execute on function public.fn_definir_tipo_exame(uuid, text) to authenticated;

-- PostgREST relê o esquema (assinaturas novas).
notify pgrst, 'reload schema';
