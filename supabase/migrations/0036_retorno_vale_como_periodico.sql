-- =============================================================================
-- GIRO — 0036 · O ASO de retorno ao trabalho volta a valer como periódico
--
-- Decisão de Matheus (09/12/2026), desfazendo a regra da 0033 do mesmo dia: o ASO
-- de retorno ao trabalho que contempla todos os requisitos para voltar a exercer a
-- função É válido como ASO periódico, e reinicia o relógio de 12 meses (o mesmo vale
-- para a AVP, 24 meses). Todo exame apto define o vencimento.
--
-- O que esta migration faz (a 0033 já está aplicada e não é editada):
--   1. converte para 'periodico' qualquer evento marcado como 'retorno' (hoje: 0) e
--      fecha o check da coluna em ('periodico', 'admissional'). A coluna fica por ser
--      o que há de histórico; o app não a usa mais;
--   2. vw_status_colaborador, vw_pendencias_geset, vw_eventos_colaborador e
--      fn_conclusoes_por_mes voltam a contar todo exame apto;
--   3. fn_lancar_exame_conferido, fn_confirmar_aso_conferencia e
--      fn_registrar_aso_retroativo voltam a tratar qualquer exame como o do ciclo.
--      O parâmetro p_tipo_exame fica nas assinaturas (a 0033 já as criou assim) para
--      nenhuma chamada quebrar, mas só aceita 'periodico' e 'admissional';
--   4. remove fn_definir_tipo_exame (não há mais o que definir).
--
-- Os dados dos 8 colaboradores que foram corrigidos à mão em 09/12/2026 NÃO mudam
-- aqui: voltam por scripts/restaurar-retorno-ao-trabalho.mjs.
--
-- Depende da 0033. Idempotente.
--
-- NÃO aplicar sem autorização de Matheus: `npm run db:push -- --only 0036`.
-- =============================================================================

-- 1. Coluna
update public.eventos_requisito set tipo_exame = 'periodico' where tipo_exame = 'retorno';

alter table public.eventos_requisito drop constraint if exists eventos_requisito_tipo_exame_chk;
alter table public.eventos_requisito add constraint eventos_requisito_tipo_exame_chk
  check (tipo_exame in ('periodico', 'admissional'));

comment on column public.eventos_requisito.tipo_exame is
  'periodico (padrão) ou admissional; os dois contam para o ciclo. O retorno ao trabalho também conta como periódico (0036).';

-- 2. Views e contagem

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
  'Status de conformidade por colaborador × requisito, incluindo quem nunca teve registro. Respeita RLS. Faixa programar: 90 a 31 dias (0017). Todo ASO apto conta, inclusive o de retorno ao trabalho (0036).';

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

create or replace view public.vw_eventos_colaborador
with (security_invoker = true) as
select
  e.id,
  e.colaborador_id,
  e.tipo_requisito_id,
  t.nome            as requisito,
  e.data_realizado,
  e.data_documento,
  (coalesce(e.data_realizado, e.data_documento)
   + (t.periodicidade_meses || ' months')::interval)::date as vencia_em,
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
  group by m.mes
  order by m.mes;
$fn$;

-- 3. Funções de gravação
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
  if p_tipo_exame not in ('periodico', 'admissional') then
    raise exception 'Tipo de exame inválido.' using errcode = 'check_violation';
  end if;

  select id, periodicidade_meses into v_tipo_id, v_periodicidade
    from public.tipos_requisito where nome = p_requisito;
  if v_tipo_id is null then
    raise exception 'Tipo de requisito "%" inexistente.', p_requisito using errcode = 'no_data_found';
  end if;

  -- A data do último apto do ciclo ANTES de o evento novo existir. greatest ignora
  -- nulos. Todo exame apto conta, inclusive o de retorno ao trabalho.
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
  if p_tipo_exame not in ('periodico', 'admissional') then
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

  v_rotulo := case p_tipo_exame when 'admissional' then ' (admissional)' else '' end;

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

  if p_tipo_exame not in ('periodico', 'admissional') then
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

  v_venc := (p_data_documento + (v_periodicidade || ' months')::interval)::date;

  -- O item que existia por falta de registro agora tem vencimento de verdade.
  update public.itens_pendencia
     set data_vencimento = v_venc
   where colaborador_id = p_colaborador_id
     and tipo_requisito_id = p_tipo_requisito_id
     and etapa <> 'concluido';

  return v_evento_id;
end;
$fn$;

revoke all on function public.fn_registrar_aso_retroativo(uuid, uuid, date, text, boolean, text, text) from public;
revoke all on function public.fn_registrar_aso_retroativo(uuid, uuid, date, text, boolean, text, text) from anon;
grant execute on function public.fn_registrar_aso_retroativo(uuid, uuid, date, text, boolean, text, text) to authenticated;

-- 4. Função que sai
drop function if exists public.fn_definir_tipo_exame(uuid, text);

-- PostgREST relê o esquema.
notify pgrst, 'reload schema';
