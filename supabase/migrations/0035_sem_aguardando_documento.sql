-- =============================================================================
-- GIRO — 0035 · Sai a etapa "Aguardando documento"
--
-- Pedido de Matheus (09/12/2026): "aguardando documento pode ser retirado
-- também, será registrado no botão Registrar resultado; se estiver apto será o
-- fim da jornada".
--
-- Registrar resultado com o ASO anexado já conclui o item (0018 / 0034), então a
-- etapa `aguardando_documento` não recebe mais ninguém: nenhuma função do fluxo
-- leva um item para lá. Só sobrou `fn_concluir_item`, que concluía quem estava
-- nela, e a lista de transições.
--
-- O que esta migration faz:
--   1. converte os itens que ainda estejam em `aguardando_documento` para
--      `agendado` (o ASO é anexado em Registrar resultado). Em 09/12/2026 não
--      havia nenhum; a conversão só protege o banco contra surpresa;
--   2. fecha o check das etapas e a tabela de transições;
--   3. remove fn_concluir_item.
--
-- Funções que apenas citam a etapa em listas (fn_sla_da_etapa, vw_itens_abertos,
-- a anotação de andamento e afins) NÃO são reescritas: o check impede item nela, então
-- o nome vira letra morta inofensiva — mesmo critério da 0034.
--
-- Depende da 0034. Idempotente: rodar de novo não muda nada.
--
-- NÃO aplicar sem autorização de Matheus: `npm run db:push -- --only 0035`.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Conversão. `aguardando_documento -> agendado` não está na tabela de
--    transições; o gatilho aceita `giro.mover_manual` no lugar dela (0032).
-- -----------------------------------------------------------------------------
select set_config('giro.mover_manual', 'sim', true);
select set_config('giro.observacao',
  'Etapa aposentada em 09/12/2026: o ASO agora é anexado em Registrar resultado, a partir do Agendado.', true);

update public.itens_pendencia
   set etapa = 'agendado'
 where etapa = 'aguardando_documento';

select set_config('giro.mover_manual', '', true);
select set_config('giro.observacao', '', true);

-- -----------------------------------------------------------------------------
-- 2. Etapas permitidas (cópia do check da 0034 sem `aguardando_documento`)
-- -----------------------------------------------------------------------------
alter table public.itens_pendencia drop constraint if exists itens_pendencia_etapa_check;
alter table public.itens_pendencia add constraint itens_pendencia_etapa_check
  check (etapa in (
    'previsto',
    'data_solicitada',
    'data_proposta',
    'agendado',
    'concluido',
    'inapto_em_tratativa',
    'tratativa_com_qsms',
    'cancelado'
  ));

-- Transições permitidas — cópia da 0034 sem as linhas de `aguardando_documento`.
create or replace function public.fn_transicao_valida(p_de text, p_para text)
returns boolean
language sql
immutable
as $fn$
  select (p_de, p_para) in (
    -- fluxo original (0002 / 0006)
    ('previsto',             'data_proposta'),
    ('data_proposta',        'agendado'),
    ('agendado',             'previsto'),
    ('data_proposta',        'previsto'),

    -- passo 2: QSMS solicita a data ao supervisor (itens antigos)
    ('previsto',             'data_solicitada'),
    ('data_solicitada',      'data_proposta'),
    ('data_proposta',        'data_solicitada'),
    ('agendado',             'data_solicitada'),

    -- 6.4: a única saída do inapto é resolução explícita, e ela encerra o item
    ('inapto_em_tratativa',  'cancelado'),

    -- cancelamento administrativo
    ('previsto',             'cancelado'),
    ('data_solicitada',      'cancelado'),
    ('data_proposta',        'cancelado'),
    ('agendado',             'cancelado'),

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
-- 3. Função que sai
-- -----------------------------------------------------------------------------
drop function if exists public.fn_concluir_item(uuid, date, text, date, text, text, text);
