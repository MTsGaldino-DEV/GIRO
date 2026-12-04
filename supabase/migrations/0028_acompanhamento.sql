-- =============================================================================
-- GIRO — 0028 · Acompanhamento sem o QSMS no sistema
--
-- Spec: docs/superpowers/specs/2026-12-02-acompanhamento-sem-qsms-design.md
--
-- O QSMS deixa de usar o GIRO. A Adriana e os supervisores acompanham o
-- agendamento e falam com o QSMS por e-mail pronto (mailto:), fora do sistema.
-- O banco passa a refletir esse fluxo.
--
-- Esta migration tem quatro seções, todas dentro de uma transação:
--   1. Base: etapas, transições, SLA em dias úteis, perfis, configurações e a
--      coluna `dono` da vw_itens_abertos.
--   2. RPCs do fluxo de acompanhamento (todas com fn_e_operador()).
--   3. Conferência de ASO que conclui o item, comparecimento (falta volta a
--      `previsto`) e cobrança do GESET.
--   4. Revisão de fn_e_qsms() e conversão dos itens em andamento (por último).
--
-- Decisões desta seção (1):
--   - Etapas novas: `confirmando_supervisor` e `tratativa_com_qsms`. Os códigos
--     antigos (`data_solicitada`, `enviado_clinica`, `aguardando_documento`)
--     continuam válidos: só os rótulos das telas mudam.
--   - SLA de `data_proposta`, `confirmando_supervisor` e `tratativa_com_qsms`: 3
--     dias úteis (segunda a sexta, sem feriados). `dias_parados` segue em dias
--     corridos; só o SLA usa dias úteis.
--   - `dono` deixa de separar QSMS de supervisor: toda etapa aberta é do
--     operador, as demais são de ninguém.
--   - A Adriana é `supervisor` sem equipe: cai a trava que exigia vínculo.
--   - `configuracoes` guarda o e-mail do QSMS e a cópia; o operador lê, só o
--     admin escreve.
--
-- Mudança de etapa continua só por RPC SECURITY DEFINER com fn_e_operador(), e
-- toda RPC que leva a `concluido` exige ASO apto anexado (regra da 0021).
--
-- Roda inteira numa transação: nada de create index concurrently nem vacuum.
-- Idempotente nas partes que podem ser (create or replace, if not exists).
--
-- NÃO aplicar sem autorização de Matheus. Os testes (npm run
-- teste:acompanhamento) carregam este arquivo dentro de uma transação que
-- termina em rollback. A aplicação real é só na virada, com
-- `npm run db:push -- --only 0028`.
-- =============================================================================

-- =============================================================================
-- Seção 1 — Base
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1.1 Etapas: os 9 códigos atuais mais as duas novas (cópia do check da 0011)
-- -----------------------------------------------------------------------------
alter table public.itens_pendencia drop constraint if exists itens_pendencia_etapa_check;
alter table public.itens_pendencia add constraint itens_pendencia_etapa_check
  check (etapa in (
    'previsto',
    'data_solicitada',
    'data_proposta',
    'confirmando_supervisor',   -- 0028: QSMS sugeriu outra data; Adriana confere com o supervisor
    'agendado',
    'enviado_clinica',
    'aguardando_documento',
    'concluido',
    'inapto_em_tratativa',
    'tratativa_com_qsms',       -- 0028: tratativa do inapto enviada ao QSMS
    'cancelado'
  ));

-- -----------------------------------------------------------------------------
-- 1.2 Transições permitidas — cópia da 0018 com as linhas novas
-- -----------------------------------------------------------------------------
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

    -- passo 2: QSMS solicita a data ao supervisor
    ('previsto',             'data_solicitada'),
    ('data_solicitada',      'data_proposta'),

    -- passo 4: clínica indisponível devolve o ciclo ao supervisor
    ('data_proposta',        'data_solicitada'),

    -- passo 6: colaborador enviado à clínica
    ('agendado',             'enviado_clinica'),

    -- passo 7: os cinco desfechos
    ('enviado_clinica',      'aguardando_documento'),   -- fez e apto (itens antigos)
    ('enviado_clinica',      'concluido'),              -- fez e apto com o ASO (0018)
    ('enviado_clinica',      'inapto_em_tratativa'),    -- fez e inapto
    ('enviado_clinica',      'data_solicitada'),        -- faltou / incompleto / retorno
    ('agendado',             'data_solicitada'),        -- faltou, registrado pelo supervisor

    -- inapto descoberto só na leitura do documento
    ('aguardando_documento', 'inapto_em_tratativa'),

    -- 6.4: a única saída do inapto é resolução explícita, e ela encerra o item
    ('inapto_em_tratativa',  'cancelado'),

    -- cancelamento administrativo
    ('previsto',             'cancelado'),
    ('data_solicitada',      'cancelado'),
    ('data_proposta',        'cancelado'),
    ('agendado',             'cancelado'),
    ('enviado_clinica',      'cancelado'),
    ('aguardando_documento', 'cancelado'),

    -- 0028 · spec §6.2: Enviar data ao QSMS e resposta do QSMS
    ('data_proposta',        'confirmando_supervisor'), -- QSMS sugeriu outra data
    ('confirmando_supervisor', 'agendado'),             -- supervisor aceitou
    ('confirmando_supervisor', 'data_proposta'),        -- supervisor recusou: nova data ao QSMS
    ('confirmando_supervisor', 'previsto'),
    ('enviado_clinica',      'previsto'),               -- faltou / retorno volta a combinar data
    ('data_solicitada',      'previsto'),               -- conversão dos itens antigos

    -- 0028 · spec §6.2: tratativa do inapto com o QSMS
    ('inapto_em_tratativa',  'tratativa_com_qsms'),
    ('tratativa_com_qsms',   'inapto_em_tratativa'),    -- QSMS pediu mais

    -- 0028 · spec §6.4: a conferência de ASO fecha o item em qualquer etapa
    -- aberta. As RPCs que levam a `concluido` seguem exigindo ASO apto anexado
    -- (0021): abrir a transição não abre atalho sem documento.
    ('previsto',               'concluido'),
    ('data_solicitada',        'concluido'),
    ('data_proposta',          'concluido'),
    ('confirmando_supervisor', 'concluido'),
    ('agendado',               'concluido'),
    ('inapto_em_tratativa',    'concluido'),
    ('tratativa_com_qsms',     'concluido'),

    -- 0028 · spec §6.4: ASO inapto confirmado na conferência
    ('previsto',               'inapto_em_tratativa'),
    ('data_proposta',          'inapto_em_tratativa'),
    ('confirmando_supervisor', 'inapto_em_tratativa'),
    ('agendado',               'inapto_em_tratativa'),

    -- 0028: cancelamento das etapas novas
    ('confirmando_supervisor', 'cancelado'),
    ('tratativa_com_qsms',     'cancelado')
  );
$fn$;

-- -----------------------------------------------------------------------------
-- 1.3 Dias úteis (segunda a sexta, sem feriados)
--
-- Soma um dia de cada vez e só conta os que caem de segunda a sexta, com o dia
-- da semana calculado em America/Sao_Paulo. A hora é mantida. Stable porque o
-- fuso é resolvido pelo catálogo.
-- -----------------------------------------------------------------------------
create or replace function public.fn_somar_dias_uteis(p_inicio timestamptz, p_dias integer)
returns timestamptz
language plpgsql
stable
as $fn$
declare
  v_local   timestamp;
  v_contado integer := 0;
begin
  if p_inicio is null or p_dias is null then
    return null;
  end if;

  -- Sem isso o laço abaixo nem rodaria e a função devolveria p_inicio em
  -- silêncio, escondendo um erro de quem chama.
  if p_dias < 0 then
    raise exception 'fn_somar_dias_uteis: p_dias não pode ser negativo (%).', p_dias
      using errcode = 'invalid_parameter_value';
  end if;

  v_local := p_inicio at time zone 'America/Sao_Paulo';
  while v_contado < p_dias loop
    v_local := v_local + interval '1 day';
    -- extract(dow): 0 = domingo, 6 = sábado
    if extract(dow from v_local) not in (0, 6) then
      v_contado := v_contado + 1;
    end if;
  end loop;

  return v_local at time zone 'America/Sao_Paulo';
end;
$fn$;

-- -----------------------------------------------------------------------------
-- 1.4 SLA por etapa — cópia da 0011. Passa a stable (usa fn_somar_dias_uteis) e
-- as três etapas de espera por outra pessoa contam 3 dias úteis.
-- -----------------------------------------------------------------------------
create or replace function public.fn_sla_da_etapa(
  p_etapa          text,
  p_data_agendada  date
)
returns timestamptz
language sql
stable
as $fn$
  select case p_etapa
    when 'previsto'              then now() + interval '7 days'
    when 'data_solicitada'       then now() + interval '7 days'
    when 'data_proposta'         then public.fn_somar_dias_uteis(now(), 3)
    when 'confirmando_supervisor' then public.fn_somar_dias_uteis(now(), 3)
    when 'agendado'              then case
                                        when p_data_agendada is null then now() + interval '3 days'
                                        else (p_data_agendada + 1)::timestamp at time zone 'America/Sao_Paulo'
                                      end
    -- Enviado à clínica: o desfecho acontece no mesmo dia. Um dia de folga para
    -- registrar o que aconteceu.
    when 'enviado_clinica'       then case
                                        when p_data_agendada is null then now() + interval '1 day'
                                        else (p_data_agendada + 2)::timestamp at time zone 'America/Sao_Paulo'
                                      end
    when 'aguardando_documento'  then now() + interval '5 days'
    -- Tratativa clínica não tem prazo operacional. O que mantém o caso visível
    -- é o semáforo do colaborador, que segue vermelho ou preto.
    when 'inapto_em_tratativa'   then null
    when 'tratativa_com_qsms'    then public.fn_somar_dias_uteis(now(), 3)
    when 'concluido'             then null
    when 'cancelado'             then null
  end;
$fn$;

-- -----------------------------------------------------------------------------
-- 1.5 Perfis: a Adriana é `supervisor` sem equipe (spec §5)
-- -----------------------------------------------------------------------------
alter table public.perfis drop constraint if exists perfil_supervisor_precisa_vinculo;

-- -----------------------------------------------------------------------------
-- 1.6 Colunas novas
--   itens_pendencia.data_sugerida_qsms  data que o QSMS sugeriu em vez da enviada
--   eventos_requisito.geset_cobrado_em  última cobrança ao QSMS pelo lançamento
-- -----------------------------------------------------------------------------
alter table public.itens_pendencia
  add column if not exists data_sugerida_qsms date;

alter table public.eventos_requisito
  add column if not exists geset_cobrado_em timestamptz;

-- -----------------------------------------------------------------------------
-- 1.7 Configurações simples (chave, valor)
--
-- O operador lê; só o admin escreve. Sem delete: as chaves são fixas.
-- -----------------------------------------------------------------------------
create table if not exists public.configuracoes (
  chave           text primary key,
  valor           text,
  atualizado_em   timestamptz not null default now(),
  atualizado_por  uuid references auth.users(id) on delete set null
);

alter table public.configuracoes enable row level security;

drop policy if exists configuracoes_leitura on public.configuracoes;
create policy configuracoes_leitura on public.configuracoes
  for select to authenticated
  using (public.fn_e_operador());

drop policy if exists configuracoes_insercao_admin on public.configuracoes;
create policy configuracoes_insercao_admin on public.configuracoes
  for insert to authenticated
  with check (public.fn_papel() = 'admin');

drop policy if exists configuracoes_atualizacao_admin on public.configuracoes;
create policy configuracoes_atualizacao_admin on public.configuracoes
  for update to authenticated
  using (public.fn_papel() = 'admin') with check (public.fn_papel() = 'admin');

revoke all on table public.configuracoes from public;
revoke all on table public.configuracoes from anon;
-- Os privilégios padrão do Supabase dão tudo a authenticated: tira e devolve só
-- o que o app usa (a RLS decide quem; não há delete).
revoke all on table public.configuracoes from authenticated;
grant select, insert, update on table public.configuracoes to authenticated;

insert into public.configuracoes (chave, valor) values
  ('email_qsms', null),
  ('email_qsms_copia', null)
on conflict (chave) do nothing;

-- -----------------------------------------------------------------------------
-- 1.8 vw_itens_abertos — cópia da 0025
--
-- Muda só o `case` de `dono`: toda etapa aberta é do operador. A coluna nova
-- `data_sugerida_qsms` entra como ÚLTIMA, para `create or replace` continuar
-- valendo (mesmas colunas, na mesma ordem, e uma a mais no fim).
-- -----------------------------------------------------------------------------
create or replace view public.vw_itens_abertos
with (security_invoker = true) as
select
  i.id                      as item_id,
  i.etapa,
  i.data_vencimento         as vencimento_item,
  i.data_liberacao_proposta,
  i.clinica,
  i.endereco,
  i.medico,
  i.data_agendada,
  i.hora_agendada,
  i.compareceu,
  i.avaliacao_psicossocial,
  i.comunicado_cemig_em,
  i.sla_vence_em,
  i.etapa_desde,
  i.criado_em               as item_criado_em,

  case i.etapa
    when 'previsto'               then 'operador'
    when 'data_solicitada'        then 'operador'
    when 'data_proposta'          then 'operador'
    when 'confirmando_supervisor' then 'operador'
    when 'agendado'               then 'operador'
    when 'enviado_clinica'        then 'operador'
    when 'aguardando_documento'   then 'operador'
    when 'inapto_em_tratativa'    then 'operador'
    when 'tratativa_com_qsms'     then 'operador'
    else 'ninguem'
  end                       as dono,
  greatest(0, (extract(epoch from (now() - i.etapa_desde)) / 86400)::integer) as dias_parados,
  (i.sla_vence_em is not null and i.sla_vence_em < now())                     as sla_estourado,

  v.colaborador_id,
  v.matricula,
  v.nome,
  v.cargo,
  v.polo,
  v.local,
  v.situacao,
  v.supervisor_id,
  v.supervisor_nome,
  v.supervisor_email,
  v.tipo_requisito_id,
  v.requisito,
  v.exige_jejum,
  v.ultimo_documento,
  v.ultimo_documento_estimado,
  v.data_vencimento,
  v.dias_restantes,
  v.status,
  v.peso_status,
  v.bloqueado_para_agendamento,

  aus.proxima_ausencia_inicio,
  aus.proxima_ausencia_fim,
  aus.proxima_ausencia_tipo,
  case
    when aus.proxima_ausencia_inicio is null then v.dias_restantes
    else least(v.dias_restantes, (aus.proxima_ausencia_inicio - public.hoje()))
  end                       as dias_janela_util,
  (
    aus.proxima_ausencia_inicio is not null
    and aus.proxima_ausencia_inicio <= public.hoje()
    and (aus.proxima_ausencia_fim is null
         or (v.data_vencimento is not null and aus.proxima_ausencia_fim >= v.data_vencimento))
  )                         as conflito_bloqueante,

  -- Fase 1
  i.clinica_id,
  i.desfecho,
  i.dados_informados_em,
  i.data_limite_marcar,
  (i.data_limite_marcar < public.hoje())                    as limite_marcacao_estourado,

  -- 0013: caminho da miniatura, para o painel não precisar de uma segunda
  -- consulta só por causa dela. É caminho no bucket, não URL assinada — a
  -- assinatura continua sendo feita por quem exibe, com validade curta.
  c.foto_url,

  -- 0028: data que o QSMS sugeriu no lugar da enviada. Sempre a última coluna.
  i.data_sugerida_qsms

from public.itens_pendencia i
join public.vw_status_colaborador v
  on v.colaborador_id = i.colaborador_id
 and v.tipo_requisito_id = i.tipo_requisito_id
join public.colaboradores c
  on c.id = i.colaborador_id
left join lateral (
  select a.data_inicio as proxima_ausencia_inicio,
         a.data_fim    as proxima_ausencia_fim,
         a.tipo        as proxima_ausencia_tipo
    from public.ausencias a
   where a.colaborador_id = i.colaborador_id
     and (a.data_fim is null or a.data_fim >= public.hoje())
   order by a.data_inicio
   limit 1
) aus on true
-- Cancelado sai da fila; inapto em tratativa NÃO sai — é a trava do plano 6.4,
-- e o caso precisa continuar visível no painel.
where i.etapa not in ('concluido', 'cancelado');

-- =============================================================================
-- Fim da seção 1.
-- =============================================================================

-- =============================================================================
-- Seção 2 — RPCs do fluxo de acompanhamento (spec §6.2 e §6.3)
--
-- Todas SECURITY DEFINER, com fn_e_operador(), `set search_path = public`,
-- `revoke all ... from public`, `revoke all ... from anon` e
-- `grant execute ... to authenticated` (como na 0021 e na 0027).
--
-- Regras de lote (RPCs que recebem p_itens): de 1 a 2 itens, do mesmo
-- colaborador, de tipos diferentes (ASO e AVP) e na mesma etapa. As linhas são
-- travadas em ordem de id, então dois cliques ao mesmo tempo não se cruzam. Uma
-- recusa levanta exceção e nenhum item muda.
--
-- A observação do histórico vai por set_config('giro.observacao', ..., true),
-- lida pelo trigger fn_item_registrar_historico. Anotação (sem mudar de etapa)
-- é um insert direto em historico_item com etapa_de = etapa_para e nenhum update
-- no item: etapa_desde e sla_vence_em não mudam.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.1 Trava e valida o lote. Uso interno das RPCs abaixo: ninguém a chama
-- direto (sem grant para authenticated). Devolve os itens já travados, em ordem
-- de id, com a versão mais nova de cada linha.
-- -----------------------------------------------------------------------------
create or replace function public.fn_travar_lote_itens(p_itens uuid[], p_etapas text[])
returns setof public.itens_pendencia
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_n            integer := coalesce(cardinality(p_itens), 0);
  v_achados      integer;
  v_colaboradores integer;
  v_tipos        integer;
  v_etapas       integer;
  v_etapa        text;
begin
  if not public.fn_e_operador() then
    raise exception 'Usuário sem permissão para acompanhar o agendamento.'
      using errcode = 'insufficient_privilege';
  end if;

  if v_n < 1 or v_n > 2 then
    raise exception 'Informe de 1 a 2 itens.' using errcode = 'check_violation';
  end if;

  if exists (select 1 from unnest(p_itens) x where x is null)
     or (select count(distinct x) from unnest(p_itens) x) <> v_n then
    raise exception 'Os itens do lote precisam ser diferentes.' using errcode = 'check_violation';
  end if;

  -- Trava em ordem de id. Quem chega depois espera o commit de quem chegou antes
  -- e relê as linhas abaixo já atualizadas.
  perform 1 from public.itens_pendencia where id = any(p_itens) order by id for update;

  select count(*), count(distinct colaborador_id), count(distinct tipo_requisito_id),
         count(distinct etapa), min(etapa)
    into v_achados, v_colaboradores, v_tipos, v_etapas, v_etapa
    from public.itens_pendencia
   where id = any(p_itens);

  if v_achados <> v_n then
    raise exception 'Item não encontrado.' using errcode = 'no_data_found';
  end if;

  if v_colaboradores <> 1 then
    raise exception 'Os itens do lote precisam ser do mesmo colaborador.'
      using errcode = 'check_violation';
  end if;

  if v_tipos <> v_n then
    raise exception 'Os itens do lote precisam ser de tipos diferentes (ASO e AVP).'
      using errcode = 'check_violation';
  end if;

  if v_etapas <> 1 or not (v_etapa = any(p_etapas)) then
    raise exception 'Este item já mudou de etapa. Atualize a lista.'
      using errcode = 'check_violation';
  end if;

  return query
    select * from public.itens_pendencia where id = any(p_itens) order by id;
end;
$fn$;

revoke all on function public.fn_travar_lote_itens(uuid[], text[]) from public;
revoke all on function public.fn_travar_lote_itens(uuid[], text[]) from anon;
revoke all on function public.fn_travar_lote_itens(uuid[], text[]) from authenticated;

-- -----------------------------------------------------------------------------
-- 2.2 Enviar a data ao QSMS: previsto (ou data_solicitada, dos itens antigos, ou
-- confirmando_supervisor, quando o supervisor recusou a sugestão) -> data_proposta
-- -----------------------------------------------------------------------------
create or replace function public.fn_enviar_data_qsms(
  p_itens       uuid[],
  p_data        date,
  p_observacao  text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_item public.itens_pendencia;
  v_obs  text;
begin
  if not public.fn_e_operador() then
    raise exception 'Usuário sem permissão para acompanhar o agendamento.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_data is null then
    raise exception 'Informe a data enviada ao QSMS.' using errcode = 'check_violation';
  end if;

  if p_data < public.hoje() then
    raise exception 'A data enviada ao QSMS não pode estar no passado.'
      using errcode = 'check_violation';
  end if;

  v_obs := 'Data ' || to_char(p_data, 'DD/MM/YYYY') || ' enviada ao QSMS.'
           || coalesce(' ' || nullif(btrim(p_observacao), ''), '');

  for v_item in
    select * from public.fn_travar_lote_itens(p_itens, array['previsto', 'data_solicitada', 'confirmando_supervisor'])
  loop
    perform set_config('giro.observacao', v_obs, true);

    update public.itens_pendencia
       set etapa = 'data_proposta',
           data_liberacao_proposta = p_data,
           data_sugerida_qsms = null
     where id = v_item.id;
  end loop;
end;
$fn$;

-- -----------------------------------------------------------------------------
-- 2.3 Registrar a resposta do QSMS: só em data_proposta
--   'aceitou'  -> agendado, na data enviada (hora e clínica opcionais)
--   'sugeriu'  -> confirmando_supervisor, guardando a data que o QSMS sugeriu
--   'sem_data' -> previsto (volta a combinar com o supervisor)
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
        'QSMS sugeriu ' || to_char(p_data_sugerida, 'DD/MM/YYYY') || '.' || v_extra, true);

      update public.itens_pendencia
         set etapa = 'confirmando_supervisor',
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
-- 2.4 Supervisor aceitou a data sugerida pelo QSMS:
-- confirmando_supervisor -> agendado
-- -----------------------------------------------------------------------------
create or replace function public.fn_supervisor_aceitou(
  p_itens       uuid[],
  p_observacao  text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_item public.itens_pendencia;
begin
  if not public.fn_e_operador() then
    raise exception 'Usuário sem permissão para acompanhar o agendamento.'
      using errcode = 'insufficient_privilege';
  end if;

  for v_item in
    select * from public.fn_travar_lote_itens(p_itens, array['confirmando_supervisor'])
  loop
    if v_item.data_sugerida_qsms is null then
      raise exception 'O item não tem data sugerida pelo QSMS.' using errcode = 'check_violation';
    end if;

    -- A sugestão do QSMS pode ter vencido enquanto o supervisor pensava. Recusa
    -- antes de gravar qualquer coisa.
    if v_item.data_sugerida_qsms < public.hoje() then
      raise exception 'A data já passou. Registre ''sem data'' e envie nova data ao QSMS.'
        using errcode = 'check_violation';
    end if;

    perform set_config('giro.observacao',
      'Supervisor aceitou a data ' || to_char(v_item.data_sugerida_qsms, 'DD/MM/YYYY')
      || ' sugerida pelo QSMS.' || coalesce(' ' || nullif(btrim(p_observacao), ''), ''), true);

    update public.itens_pendencia
       set etapa = 'agendado',
           data_agendada = data_sugerida_qsms,
           data_sugerida_qsms = null,
           compareceu = null,
           desfecho = null,
           dados_informados_em = null
     where id = v_item.id;
  end loop;
end;
$fn$;

-- -----------------------------------------------------------------------------
-- 2.5 Reenviar o e-mail ao QSMS: só anota, em data_proposta. Não muda a etapa
-- nem toca no item (etapa_desde e sla_vence_em ficam como estão).
-- -----------------------------------------------------------------------------
create or replace function public.fn_reenviar_email_qsms(p_itens uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_item public.itens_pendencia;
begin
  if not public.fn_e_operador() then
    raise exception 'Usuário sem permissão para acompanhar o agendamento.'
      using errcode = 'insufficient_privilege';
  end if;

  for v_item in
    select * from public.fn_travar_lote_itens(p_itens, array['data_proposta'])
  loop
    insert into public.historico_item (item_id, etapa_de, etapa_para, autor, observacao)
    values (v_item.id, v_item.etapa, v_item.etapa, auth.uid(), 'E-mail reenviado ao QSMS.');
  end loop;
end;
$fn$;

-- -----------------------------------------------------------------------------
-- 2.6 Anotar no item (andamento): em qualquer etapa aberta, sem mudar nada além
-- do histórico. O texto, já aparado, precisa de pelo menos 3 caracteres.
-- -----------------------------------------------------------------------------
create or replace function public.fn_anotar_item(p_item_id uuid, p_texto text)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_item  public.itens_pendencia;
  v_texto text := btrim(coalesce(p_texto, ''), E' \t\r\n');
begin
  if not public.fn_e_operador() then
    raise exception 'Usuário sem permissão para acompanhar o agendamento.'
      using errcode = 'insufficient_privilege';
  end if;

  if char_length(v_texto) < 3 then
    raise exception 'A anotação precisa ter pelo menos 3 caracteres.'
      using errcode = 'check_violation';
  end if;

  select * into v_item
    from public.fn_travar_lote_itens(
      array[p_item_id],
      array['previsto', 'data_solicitada', 'data_proposta', 'confirmando_supervisor', 'agendado',
            'enviado_clinica', 'aguardando_documento', 'inapto_em_tratativa', 'tratativa_com_qsms']
    );

  insert into public.historico_item (item_id, etapa_de, etapa_para, autor, observacao)
  values (v_item.id, v_item.etapa, v_item.etapa, auth.uid(), v_texto);
end;
$fn$;

-- -----------------------------------------------------------------------------
-- 2.7 Tratativa do inapto com o QSMS
--   inapto_em_tratativa -> tratativa_com_qsms (o texto é obrigatório: vai também
--   no e-mail)
--   tratativa_com_qsms  -> inapto_em_tratativa (o QSMS pediu mais)
-- -----------------------------------------------------------------------------
create or replace function public.fn_enviar_tratativa_qsms(p_item_id uuid, p_texto text)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_item  public.itens_pendencia;
  v_texto text := nullif(btrim(coalesce(p_texto, ''), E' \t\r\n'), '');
begin
  if not public.fn_e_operador() then
    raise exception 'Usuário sem permissão para acompanhar o agendamento.'
      using errcode = 'insufficient_privilege';
  end if;

  if v_texto is null then
    raise exception 'Descreva o que foi resolvido na tratativa.' using errcode = 'check_violation';
  end if;

  select * into v_item
    from public.fn_travar_lote_itens(array[p_item_id], array['inapto_em_tratativa']);

  perform set_config('giro.observacao', 'Tratativa enviada ao QSMS: ' || v_texto, true);

  update public.itens_pendencia
     set etapa = 'tratativa_com_qsms'
   where id = v_item.id;
end;
$fn$;

create or replace function public.fn_tratativa_devolvida(p_item_id uuid, p_texto text)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_item  public.itens_pendencia;
  v_texto text := nullif(btrim(coalesce(p_texto, ''), E' \t\r\n'), '');
begin
  if not public.fn_e_operador() then
    raise exception 'Usuário sem permissão para acompanhar o agendamento.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_item
    from public.fn_travar_lote_itens(array[p_item_id], array['tratativa_com_qsms']);

  perform set_config('giro.observacao',
    'QSMS pediu mais na tratativa.' || coalesce(' ' || v_texto, ''), true);

  update public.itens_pendencia
     set etapa = 'inapto_em_tratativa'
   where id = v_item.id;
end;
$fn$;

-- -----------------------------------------------------------------------------
-- 2.8 fn_registrar_resultado — cópia da definição vigente (0020, conferida com
-- pg_get_functiondef). Muda só a checagem de etapa: "fez e apto" também vale
-- em inapto_em_tratativa e tratativa_com_qsms. O ASO apto anexado segue
-- obrigatório (0018/0021).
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

  -- 0028: o inapto resolvido (em tratativa, com ou sem o QSMS) também fecha o
  -- ciclo com o ASO apto.
  if v_item.etapa not in ('enviado_clinica', 'inapto_em_tratativa', 'tratativa_com_qsms') then
    raise exception 'O resultado só é registrado depois do envio à clínica ou durante a tratativa do inapto.'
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

-- -----------------------------------------------------------------------------
-- 2.9 fn_registrar_desfecho — cópia da definição vigente (0021, conferida com
-- pg_get_functiondef). Muda só o destino de faltou, incompleto e
-- retorno_necessario: `previsto` (a Adriana volta a combinar a data) em vez de
-- `data_solicitada`.
-- -----------------------------------------------------------------------------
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

  if v_item.etapa <> 'enviado_clinica' then
    raise exception 'O desfecho só é registrado depois do envio à clínica.'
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
-- 2.10 Permissões das RPCs desta seção (as duas funções redefinidas repetem as
-- permissões que já tinham, para a migration valer sozinha)
-- -----------------------------------------------------------------------------
revoke all on function public.fn_enviar_data_qsms(uuid[], date, text) from public;
revoke all on function public.fn_registrar_resposta_qsms(uuid[], text, date, time, uuid, text, text) from public;
revoke all on function public.fn_supervisor_aceitou(uuid[], text) from public;
revoke all on function public.fn_reenviar_email_qsms(uuid[]) from public;
revoke all on function public.fn_anotar_item(uuid, text) from public;
revoke all on function public.fn_enviar_tratativa_qsms(uuid, text) from public;
revoke all on function public.fn_tratativa_devolvida(uuid, text) from public;
revoke all on function public.fn_registrar_resultado(uuid, text, date, date, text, text, text, text) from public;
revoke all on function public.fn_registrar_desfecho(uuid, text, text) from public;

revoke all on function public.fn_enviar_data_qsms(uuid[], date, text) from anon;
revoke all on function public.fn_registrar_resposta_qsms(uuid[], text, date, time, uuid, text, text) from anon;
revoke all on function public.fn_supervisor_aceitou(uuid[], text) from anon;
revoke all on function public.fn_reenviar_email_qsms(uuid[]) from anon;
revoke all on function public.fn_anotar_item(uuid, text) from anon;
revoke all on function public.fn_enviar_tratativa_qsms(uuid, text) from anon;
revoke all on function public.fn_tratativa_devolvida(uuid, text) from anon;
revoke all on function public.fn_registrar_resultado(uuid, text, date, date, text, text, text, text) from anon;
revoke all on function public.fn_registrar_desfecho(uuid, text, text) from anon;

grant execute on function public.fn_enviar_data_qsms(uuid[], date, text) to authenticated;
grant execute on function public.fn_registrar_resposta_qsms(uuid[], text, date, time, uuid, text, text) to authenticated;
grant execute on function public.fn_supervisor_aceitou(uuid[], text) to authenticated;
grant execute on function public.fn_reenviar_email_qsms(uuid[]) to authenticated;
grant execute on function public.fn_anotar_item(uuid, text) to authenticated;
grant execute on function public.fn_enviar_tratativa_qsms(uuid, text) to authenticated;
grant execute on function public.fn_tratativa_devolvida(uuid, text) to authenticated;
grant execute on function public.fn_registrar_resultado(uuid, text, date, date, text, text, text, text) to authenticated;
grant execute on function public.fn_registrar_desfecho(uuid, text, text) to authenticated;

-- =============================================================================
-- Fim da seção 2.
-- =============================================================================

-- =============================================================================
-- Seção 3 — Conferência de ASO que fecha o item, comparecimento e cobrança do
-- GESET (spec §6.4, §6.2 e §6.5)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 3.1 fn_confirmar_aso_conferencia — cópia da 0027. A assinatura não muda.
--
-- Muda o que acontece com o item aberto de ASO Periódico do colaborador:
--   - Resultado apto (ou apto com restrição): o item vai para `concluido`, com o
--     evento, e o próximo ciclo abre em `previsto`, SE valerem as quatro
--     condições: (a) há item aberto; (b) p_data_documento é mais nova que o
--     último ASO apto do colaborador, medido por max(greatest(data_realizado,
--     data_documento)) ANTES de inserir o evento (a data de realização costuma
--     ser anterior à do documento: comparar só com data_documento deixaria o ASO
--     já registrado concluir de novo o item do próximo ciclo); (c) o evento
--     final, novo ou reaproveitado, é apto ou apto com restrição; (d) esse evento
--     ainda não está ligado a nenhum item (itens_pendencia.evento_id). O ASO apto
--     anexado (regra da 0021) está garantido porque o evento sai desta função
--     com o arquivo da conferência como documento; a conclusão ainda confere isso.
--   - Fora disso nada é concluído e o evento é gravado como antes. O vencimento do
--     item aberto só é reposicionado quando p_data_documento é mais nova que o
--     último apto e não houve conclusão.
--   - Resultado inapto com o item em previsto, data_proposta,
--     confirmando_supervisor ou agendado: o item vai para inapto_em_tratativa,
--     SE p_data_documento é mais nova que o último apto e o evento final é inapto.
--
-- Só o item do requisito conferido muda: o irmão (AVP) não é tocado.
-- -----------------------------------------------------------------------------
create or replace function public.fn_confirmar_aso_conferencia(
  p_arquivo_id uuid,
  p_data_documento date,
  p_resultado text default 'apto'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_arq           public.aso_arquivos;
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
  if not public.fn_e_operador() then
    raise exception 'Apenas a operação confere ASO.' using errcode = 'insufficient_privilege';
  end if;

  if p_resultado not in ('apto','apto_com_restricao','inapto') then
    raise exception 'Resultado inválido.' using errcode = 'check_violation';
  end if;
  if p_data_documento is null then
    raise exception 'Informe a data do ASO.' using errcode = 'check_violation';
  end if;
  if p_data_documento > public.hoje() then
    raise exception 'A data do ASO não pode estar no futuro.' using errcode = 'check_violation';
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

  select id, periodicidade_meses into v_tipo_id, v_periodicidade
    from public.tipos_requisito where nome = 'ASO Periódico';
  if v_tipo_id is null then
    raise exception 'Tipo de requisito "ASO Periódico" inexistente.' using errcode = 'no_data_found';
  end if;

  -- 0028: a data do último ASO apto, ANTES de o evento novo existir. É contra ela
  -- que se decide se a conferência conclui o item. greatest ignora nulos: vale a
  -- mais recente entre a realização e o documento.
  select max(greatest(e.data_realizado, e.data_documento)) into v_ultimo_apto
    from public.eventos_requisito e
   where e.colaborador_id = v_arq.colaborador_id
     and e.tipo_requisito_id = v_tipo_id
     and e.resultado in ('apto', 'apto_com_restricao');

  select id, documento_url into v_evento_id, v_doc_atual
    from public.eventos_requisito
   where colaborador_id = v_arq.colaborador_id
     and tipo_requisito_id = v_tipo_id
     and data_documento = p_data_documento
   order by criado_em
   limit 1;

  if v_evento_id is null then
    insert into public.eventos_requisito (
      colaborador_id, tipo_requisito_id, data_documento, resultado,
      documento_url, observacoes, registrado_por
    ) values (
      v_arq.colaborador_id, v_tipo_id, p_data_documento, p_resultado,
      v_arq.storage_path, 'Conferência manual de ASO.', auth.uid()
    )
    returning id into v_evento_id;
    v_gravou := true;
  elsif nullif(btrim(v_doc_atual), '') is null then
    update public.eventos_requisito
       set documento_url = v_arq.storage_path
     where id = v_evento_id;
    v_gravou := true;
  end if;

  select documento_url, resultado into v_doc_final, v_res_evento
    from public.eventos_requisito where id = v_evento_id;

  v_mais_nova := v_ultimo_apto is null or p_data_documento > v_ultimo_apto;
  -- Evento reaproveitado que já fechou um item (ex.: o resultado foi registrado
  -- na tela e o mesmo arquivo chegou depois pela conferência).
  v_evento_usado := exists (select 1 from public.itens_pendencia where evento_id = v_evento_id);

  -- 0028: o item aberto do requisito (no máximo um: uq_item_aberto), travado
  -- antes de decidir.
  select * into v_item
    from public.itens_pendencia
   where colaborador_id = v_arq.colaborador_id
     and tipo_requisito_id = v_tipo_id
     and etapa not in ('concluido', 'cancelado')
   for update;
  v_tem_item := found;

  if p_resultado in ('apto', 'apto_com_restricao') then
    -- Concluir exige o ASO apto anexado ao evento (0021), data mais nova que a do
    -- último apto, evento apto e ainda livre. `fn_transicao_valida` aceita
    -- ->concluido de toda etapa aberta.
    if v_tem_item
       and v_mais_nova
       and v_res_evento in ('apto', 'apto_com_restricao')
       and not v_evento_usado
       and nullif(btrim(v_doc_final), '') is not null then

      perform set_config('giro.observacao', 'Concluído pela conferência de ASO.', true);

      update public.itens_pendencia
         set etapa = 'concluido',
             desfecho = 'fez_apto',
             compareceu = true,
             evento_id = v_evento_id
       where id = v_item.id;

      insert into public.itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa)
      values (v_arq.colaborador_id, v_tipo_id,
              (p_data_documento + (v_periodicidade || ' months')::interval)::date, 'previsto')
      on conflict do nothing;

      v_concluiu := true;
    end if;

    -- Sem conclusão, só reposiciona o vencimento do item aberto, como
    -- fn_registrar_aso_retroativo, e só quando o ASO é mais novo que o último
    -- apto e o evento reaproveitado é apto. Exame inapto não renova nada.
    if not v_concluiu and v_mais_nova and v_res_evento in ('apto', 'apto_com_restricao') then
      update public.itens_pendencia
         set data_vencimento = (p_data_documento + (v_periodicidade || ' months')::interval)::date
       where colaborador_id = v_arq.colaborador_id
         and tipo_requisito_id = v_tipo_id
         and etapa <> 'concluido';
    end if;

  elsif v_tem_item
        and v_mais_nova
        and v_res_evento = 'inapto'
        and v_item.etapa in ('previsto', 'data_proposta', 'confirmando_supervisor', 'agendado') then
    perform set_config('giro.observacao', 'ASO inapto confirmado na conferência.', true);

    update public.itens_pendencia
       set etapa = 'inapto_em_tratativa',
           desfecho = 'fez_inapto',
           compareceu = true
     where id = v_item.id;
  end if;

  update public.aso_arquivos
     set situacao = 'resolvido',
         evento_id = v_evento_id,
         resolvido_em = now(),
         resolvido_por = auth.uid()
   where id = p_arquivo_id;

  if v_gravou then
    insert into public.auditoria_colaborador (
      colaborador_id, usuario_id, acao, entidade, entidade_id,
      campo, valor_anterior, valor_novo, origem
    ) values (
      v_arq.colaborador_id, auth.uid(), 'anexou', 'documento', v_evento_id,
      'ASO Periódico', null, to_char(p_data_documento, 'DD/MM/YYYY'),
      'Conferência manual de ASO'
    );
  end if;

  return v_evento_id;
end;
$fn$;

revoke all on function public.fn_confirmar_aso_conferencia(uuid, date, text) from public;
revoke all on function public.fn_confirmar_aso_conferencia(uuid, date, text) from anon;
grant execute on function public.fn_confirmar_aso_conferencia(uuid, date, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 3.2 fn_registrar_comparecimento — cópia da definição vigente (0021, conferida
-- com pg_get_functiondef). Muda só o destino da falta: `previsto` (a Adriana
-- volta a combinar a data) em vez de `data_solicitada`, que o fluxo novo aposenta.
-- -----------------------------------------------------------------------------
create or replace function public.fn_registrar_comparecimento(
  p_item_id uuid,
  p_compareceu boolean,
  p_observacao text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_item public.itens_pendencia;
begin
  v_item := public.fn_exigir_acesso_ao_item(p_item_id);

  -- 0021: só a falta passa por aqui.
  if p_compareceu is not false then
    raise exception 'Quem fez o exame segue por Registrar resultado, com o ASO anexado.'
      using errcode = 'check_violation';
  end if;

  if v_item.etapa not in ('agendado', 'enviado_clinica') then
    raise exception 'O item não está agendado.' using errcode = 'check_violation';
  end if;

  perform set_config('giro.observacao', coalesce(p_observacao, 'Faltou ao exame.'), true);

  update public.itens_pendencia
     set etapa = 'previsto',
         compareceu = false,
         desfecho = 'faltou',
         data_liberacao_proposta = null,
         clinica_id = null,
         data_agendada = null,
         hora_agendada = null,
         dados_informados_em = null
   where id = p_item_id;
end;
$fn$;

revoke all on function public.fn_registrar_comparecimento(uuid, boolean, text) from public;
revoke all on function public.fn_registrar_comparecimento(uuid, boolean, text) from anon;
grant execute on function public.fn_registrar_comparecimento(uuid, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 3.3 Cobrança do GESET (spec §6.5)
--
-- fn_registrar_cobranca_geset grava a data da última cobrança ao QSMS nos eventos
-- aptos ainda não lançados; os demais (inapto, já lançado, inexistente) são
-- ignorados em silêncio. "Lançado no GESET" continua sendo fn_marcar_geset.
-- -----------------------------------------------------------------------------
create or replace function public.fn_registrar_cobranca_geset(p_evento_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if not public.fn_e_operador() then
    raise exception 'Usuário sem permissão para cobrar o lançamento no GESET.'
      using errcode = 'insufficient_privilege';
  end if;

  update public.eventos_requisito
     set geset_cobrado_em = now()
   where id = any(coalesce(p_evento_ids, '{}'::uuid[]))
     and resultado in ('apto', 'apto_com_restricao')
     and geset_lancado_em is null;
end;
$fn$;

revoke all on function public.fn_registrar_cobranca_geset(uuid[]) from public;
revoke all on function public.fn_registrar_cobranca_geset(uuid[]) from anon;
grant execute on function public.fn_registrar_cobranca_geset(uuid[]) to authenticated;

-- vw_pendencias_geset — cópia da 0019. `ultimo` ganha criado_em e
-- geset_cobrado_em; as colunas novas entram no FIM, para `create or replace`
-- continuar valendo: geset_cobrado_em e dias_desde_conclusao (dias corridos
-- desde a criação do evento).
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
  u.id                  as evento_id,
  c.id                  as colaborador_id,
  c.matricula,
  c.nome,
  c.cargo,
  t.nome                as requisito,
  u.data_documento,
  (u.data_referencia + (t.periodicidade_meses || ' months')::interval)::date as data_vencimento,
  ((u.data_referencia + (t.periodicidade_meses || ' months')::interval)::date - public.hoje()) as dias_restantes,
  c.foto_url,
  s.nome                as supervisor_nome,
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

comment on view public.vw_pendencias_geset is
  'ASO/AVP aptos ainda não lançados no GESET: só o último evento por colaborador × requisito. Respeita RLS (0019). 0028: geset_cobrado_em (última cobrança ao QSMS) e dias_desde_conclusao.';

grant select on public.vw_pendencias_geset to authenticated;

-- =============================================================================
-- Seção 4 — Revisão de fn_e_qsms() e conversão dos itens em andamento
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 4.1 Revisão de fn_e_qsms() (papéis qsms e admin)
--
-- Levantamento no banco (pg_proc e pg_policies, conferido na Tarefa 3):
--   funções:  fn_vincular_apelido_supervisor
--   políticas: supervisores.supervisores_escrita_qsms (ALL),
--              tipos_requisito.tipos_escrita_qsms (ALL),
--              perfis.perfis_leitura (SELECT),
--              alertas_enviados.alertas_leitura_qsms (SELECT),
--              storage.objects.asos_delete_dono_ou_qsms (DELETE),
--              storage.objects.asos_update_qsms (UPDATE)
--
-- Decisão (Matheus, via controlador): a Adriana é `supervisor` sem equipe e vê
-- Gestão -> Cadastros, então passam a `fn_e_operador()` só o cadastro de
-- supervisores (política supervisores_escrita_qsms) e o vínculo de nomes da NEO
-- (fn_vincular_apelido_supervisor). As outras quatro ficam como estão, restritas
-- a admin depois que as contas `qsms` forem desativadas na virada: perfis
-- (leitura de todos os perfis), tipos_requisito (catálogo), alertas_enviados
-- (log do digest) e as duas do bucket `asos`. A política de UPDATE do bucket
-- `asos` (0022) continua como está de propósito: é uma proteção, e o app não
-- faz UPDATE nesse bucket.
-- -----------------------------------------------------------------------------
-- Cadastrar e editar supervisores abre ao operador; EXCLUIR continua só do admin
-- (spec §5: perfis, supervisores e catálogo de tipos são administrativos). A
-- leitura segue na política supervisores_leitura (0004).
drop policy if exists supervisores_escrita_qsms on public.supervisores;
drop policy if exists supervisores_insert_operador on public.supervisores;
drop policy if exists supervisores_update_operador on public.supervisores;
drop policy if exists supervisores_delete_admin on public.supervisores;

create policy supervisores_insert_operador on public.supervisores
  for insert to authenticated
  with check (public.fn_e_operador());

create policy supervisores_update_operador on public.supervisores
  for update to authenticated
  using (public.fn_e_operador())
  with check (public.fn_e_operador());

create policy supervisores_delete_admin on public.supervisores
  for delete to authenticated
  using (coalesce(public.fn_papel() = 'admin', false));

-- Cópia da definição vigente (conferida com pg_get_functiondef). Muda só a guarda.
create or replace function public.fn_vincular_apelido_supervisor(p_texto text, p_supervisor_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_texto text := public.fn_normalizar_texto(p_texto);
begin
  if not public.fn_e_operador() then
    raise exception 'Usuário sem permissão para vincular nomes de supervisor.'
      using errcode = '42501';
  end if;

  if v_texto is null then
    raise exception 'Informe o nome do supervisor como aparece na NEO (o texto está vazio).'
      using errcode = '22023';
  end if;

  if not exists (select 1 from public.supervisores where id = p_supervisor_id) then
    raise exception 'Supervisor não encontrado.'
      using errcode = '22023';
  end if;

  insert into public.supervisor_apelidos (texto_normalizado, supervisor_id, criado_por)
  values (v_texto, p_supervisor_id, auth.uid())
  on conflict (texto_normalizado) do update
    set supervisor_id = excluded.supervisor_id,
        criado_por    = excluded.criado_por,
        criado_em     = now();
end;
$fn$;

revoke all on function public.fn_vincular_apelido_supervisor(text, uuid) from public;
revoke all on function public.fn_vincular_apelido_supervisor(text, uuid) from anon;
grant execute on function public.fn_vincular_apelido_supervisor(text, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 4.2 Conversão dos itens em andamento (spec §8). SEMPRE POR ÚLTIMO neste arquivo.
--
--   previsto                          fica
--   data_solicitada, data_proposta    -> previsto (data_liberacao_proposta fica,
--                                        pré-preenche "Enviar data ao QSMS")
--   as demais etapas                  ficam
--
-- O update que muda a etapa faz o trigger gravar etapa_desde = now(). Para o
-- "Parado há" não zerar na virada, os valores originais são guardados antes e
-- restaurados depois; o segundo update não muda a etapa, então o trigger não o
-- sobrescreve.
-- -----------------------------------------------------------------------------
drop table if exists pg_temp.tmp_conversao_0028;
create temporary table tmp_conversao_0028 on commit drop as
  select id, etapa_desde
    from public.itens_pendencia
   where etapa in ('data_solicitada', 'data_proposta');

do $conversao$
declare
  v_antes  text;
  v_depois text;
begin
  select coalesce(string_agg(etapa || '=' || n, ', ' order by etapa), '(nenhum)') into v_antes
    from (select etapa, count(*) as n from public.itens_pendencia
           where etapa in ('previsto', 'data_solicitada', 'data_proposta') group by etapa) x;
  raise notice '0028 conversão — antes: %', v_antes;

  perform set_config('giro.observacao', 'Conversão para o fluxo de acompanhamento (0028).', true);

  update public.itens_pendencia
     set etapa = 'previsto'
   where id in (select id from tmp_conversao_0028);

  update public.itens_pendencia i
     set etapa_desde = t.etapa_desde
    from tmp_conversao_0028 t
   where i.id = t.id;

  -- A observação vale só para a conversão: nada que rode depois, na mesma
  -- transação, deve herdá-la no histórico.
  perform set_config('giro.observacao', '', true);

  select coalesce(string_agg(etapa || '=' || n, ', ' order by etapa), '(nenhum)') into v_depois
    from (select etapa, count(*) as n from public.itens_pendencia
           where etapa in ('previsto', 'data_solicitada', 'data_proposta') group by etapa) x;
  raise notice '0028 conversão — depois: %', v_depois;
end;
$conversao$;

-- =============================================================================
-- Fim da migration 0028.
-- =============================================================================
