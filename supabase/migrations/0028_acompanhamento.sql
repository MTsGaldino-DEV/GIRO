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
--   3. Conferência de ASO que conclui o item e conversão dos itens em andamento.
--   4. Permissões que passam de fn_e_qsms() para fn_e_operador().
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
-- Fim da seção 1. As seções 2 a 4 entram abaixo, nesta ordem.
-- =============================================================================
