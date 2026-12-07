-- =============================================================================
-- GIRO — 0030 · Conferência das datas que já estão no Radar
--
-- scripts/conferir-datas-radar.mjs lê o documento anexado a cada exame vigente.
-- Quando a data lida não bate, ou não dá para ler, entra uma linha na fila de
-- conferência com `evento_conferido_id`. Confirmar essa linha CORRIGE a data do
-- exame (ou não muda nada, se a data é a mesma); não cria exame novo.
-- "Ignorar" deixa o Radar como está.
--
-- A fn_confirmar_aso_conferencia é a da 0029 com esse ramo a mais. Depois desta,
-- NÃO reaplicar a 0029 sozinha.
--
-- Idempotente. NÃO aplicar sem revisão.
-- =============================================================================

alter table public.aso_arquivos
  add column if not exists evento_conferido_id uuid references public.eventos_requisito(id) on delete cascade;

comment on column public.aso_arquivos.evento_conferido_id is
  'Preenchido quando a linha confere a data de um exame já registrado (não cria exame novo).';

-- Interna: só a fn_confirmar_aso_conferencia chama (ela valida quem e o quê).
-- A data do Radar é coalesce(data_realizado, data_documento); corrige as duas.
create or replace function public.fn_corrigir_data_conferida(p_evento_id uuid, p_data date)
returns uuid
language plpgsql
set search_path = public
as $fn$
declare
  v_ev        public.eventos_requisito;
  v_requisito text;
  v_anterior  date;
begin
  select * into v_ev from public.eventos_requisito where id = p_evento_id for update;
  if not found then
    raise exception 'O exame conferido não existe mais.' using errcode = 'no_data_found';
  end if;

  v_anterior := coalesce(v_ev.data_realizado, v_ev.data_documento);
  if v_anterior = p_data then
    return p_evento_id;
  end if;

  update public.eventos_requisito
     set data_documento = p_data,
         data_realizado = case when data_realizado is null then null else p_data end
   where id = p_evento_id;

  -- O lançamento no GESET foi feito com a data antiga: volta para a fila.
  if v_ev.geset_lancado_em is not null and v_ev.resultado <> 'inapto' then
    perform public.fn_marcar_geset(p_evento_id, false);
  end if;

  -- O item aberto guarda o vencimento em coluna: segue o que a view calcula agora.
  update public.itens_pendencia i
     set data_vencimento = s.data_vencimento
    from public.vw_status_colaborador s
   where s.colaborador_id = v_ev.colaborador_id
     and s.tipo_requisito_id = v_ev.tipo_requisito_id
     and s.data_vencimento is not null
     and i.colaborador_id = s.colaborador_id
     and i.tipo_requisito_id = s.tipo_requisito_id
     and i.etapa not in ('concluido', 'cancelado');

  select nome into v_requisito from public.tipos_requisito where id = v_ev.tipo_requisito_id;
  insert into public.auditoria_colaborador (
    colaborador_id, usuario_id, acao, entidade, entidade_id,
    campo, valor_anterior, valor_novo, origem
  ) values (
    v_ev.colaborador_id, auth.uid(), 'alterou', 'colaborador', v_ev.colaborador_id,
    'data do documento (' || v_requisito || ')', v_anterior::text, p_data::text,
    'Conferência das datas do Radar'
  );

  return p_evento_id;
end;
$fn$;

revoke all on function public.fn_corrigir_data_conferida(uuid, date) from public;
revoke all on function public.fn_corrigir_data_conferida(uuid, date) from anon;
revoke all on function public.fn_corrigir_data_conferida(uuid, date) from authenticated;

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
