-- =============================================================================
-- GIRO — 0027 · aso_arquivos: registro dos ASOs vistos pela automação e fila de
-- conferência manual
--
-- Uma automação baixa os ASOs novos da pasta do OneDrive, tenta ler a data por
-- OCR e grava uma linha aqui para CADA arquivo visto (a unicidade por hash
-- impede reprocessar o mesmo arquivo). Quando a data é lida, a automação já
-- cria o evento e a linha nasce 'importado'. Quando não é, a linha fica
-- 'pendente' e aparece na tela "Conferência de ASO" do QSMS.
--
--   situacao = 'pendente'  aguardando conferência de uma pessoa
--              'importado' a automação identificou a data e criou o evento
--              'resolvido' uma pessoa conferiu na tela e criou o evento
--              'ignorado'  uma pessoa descartou (ASO antigo, arquivo de outra
--                          pessoa etc.)
--
-- A automação usa a service role (ignora RLS). O app usa o usuário logado:
-- lê pela política abaixo e escreve só pelas duas RPCs deste arquivo, que
-- repetem a regra de fn_registrar_aso_retroativo (0021) e gravam a auditoria.
--
-- Idempotente. NÃO aplicar sem revisão.
-- =============================================================================

create table if not exists public.aso_arquivos (
  id               uuid primary key default gen_random_uuid(),
  colaborador_id   uuid not null references public.colaboradores(id) on delete cascade,
  -- Caminho relativo à pasta local "Colaboradores".
  arquivo_origem   text not null,
  nome_arquivo     text not null,
  tamanho_bytes    bigint not null,
  hash_sha256      text not null,
  -- Caminho no bucket privado asos: <colaborador_id>/conferencia/<hash>.<ext>
  storage_path     text not null,
  -- Palpite do OCR; só ajuda a conferência, não vale como data do exame.
  data_sugerida    date,
  -- Por que foi para manual (ex.: data_nao_lida, datas_divergentes).
  motivo           text,
  situacao         text not null default 'pendente'
                   check (situacao in ('pendente','importado','resolvido','ignorado')),
  evento_id        uuid references public.eventos_requisito(id) on delete set null,
  criado_em        timestamptz not null default now(),
  resolvido_em     timestamptz,
  resolvido_por    uuid references auth.users(id) on delete set null,
  unique (colaborador_id, hash_sha256)
);

create index if not exists idx_aso_arquivos_pendentes
  on public.aso_arquivos (criado_em)
  where situacao = 'pendente';

comment on table public.aso_arquivos is
  'Todo arquivo de ASO visto pela automação do OneDrive, e a fila de conferência manual (situacao = pendente).';
comment on column public.aso_arquivos.arquivo_origem is
  'Caminho relativo à pasta local Colaboradores.';
comment on column public.aso_arquivos.storage_path is
  'Caminho no bucket privado asos: <colaborador_id>/conferencia/<hash>.<ext>.';
comment on column public.aso_arquivos.data_sugerida is
  'Palpite do OCR para ajudar a conferência; não é a data do exame.';
comment on column public.aso_arquivos.motivo is
  'Por que foi para conferência manual (data_nao_lida, datas_divergentes...).';
comment on column public.aso_arquivos.situacao is
  'pendente = aguarda conferência; importado = automação criou o evento; resolvido = pessoa conferiu na tela; ignorado = pessoa descartou.';

-- -----------------------------------------------------------------------------
-- RLS: o operador (admin, QSMS, supervisão) lê; ninguém escreve direto.
-- Mesmo desenho de 0021 (eventos_requisito): a escrita do app passa por RPC.
-- -----------------------------------------------------------------------------
alter table public.aso_arquivos enable row level security;

drop policy if exists aso_arquivos_leitura on public.aso_arquivos;
create policy aso_arquivos_leitura on public.aso_arquivos
  for select to authenticated using (public.fn_e_operador());

revoke all on table public.aso_arquivos from anon;
revoke insert, update, delete, truncate on table public.aso_arquivos from authenticated;
grant select on table public.aso_arquivos to authenticated;

-- -----------------------------------------------------------------------------
-- fn_confirmar_aso_conferencia: a pessoa conferiu o arquivo e informou a data.
--
-- Cria o evento de 'ASO Periódico' com o arquivo como documento. Se já existe
-- evento do mesmo colaborador com a mesma data_documento, não duplica: só anexa
-- o arquivo quando o evento está sem documento. Em qualquer dos casos a linha
-- vira 'resolvido'; a trilha do colaborador registra o evento criado ou o anexo.
-- Devolve o id do evento (novo ou existente).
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
as $$
declare
  v_arq           public.aso_arquivos;
  v_tipo_id       uuid;
  v_periodicidade integer;
  v_evento_id     uuid;
  v_doc_atual     text;
  v_gravou        boolean := false;
begin
  if not public.fn_e_operador() then
    raise exception 'Apenas QSMS e supervisão confere ASO.' using errcode = 'insufficient_privilege';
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

  -- Reposiciona o vencimento do item aberto, como fn_registrar_aso_retroativo.
  -- Exame inapto não renova nada.
  if p_resultado <> 'inapto' then
    update public.itens_pendencia
       set data_vencimento = (p_data_documento + (v_periodicidade || ' months')::interval)::date
     where colaborador_id = v_arq.colaborador_id
       and tipo_requisito_id = v_tipo_id
       and etapa <> 'concluido';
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
$$;

revoke all on function public.fn_confirmar_aso_conferencia(uuid, date, text) from public;
revoke all on function public.fn_confirmar_aso_conferencia(uuid, date, text) from anon;
grant execute on function public.fn_confirmar_aso_conferencia(uuid, date, text) to authenticated;

-- -----------------------------------------------------------------------------
-- fn_ignorar_aso_conferencia: a pessoa descartou o arquivo.
-- O arquivo continua no bucket (evidência) e a linha guarda quem decidiu.
-- -----------------------------------------------------------------------------
create or replace function public.fn_ignorar_aso_conferencia(p_arquivo_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.fn_e_operador() then
    raise exception 'Apenas QSMS e supervisão confere ASO.' using errcode = 'insufficient_privilege';
  end if;

  update public.aso_arquivos
     set situacao = 'ignorado',
         resolvido_em = now(),
         resolvido_por = auth.uid()
   where id = p_arquivo_id and situacao = 'pendente';

  if not found then
    raise exception 'Este arquivo já foi tratado ou não existe. Atualize a lista.'
      using errcode = 'check_violation';
  end if;
end;
$$;

revoke all on function public.fn_ignorar_aso_conferencia(uuid) from public;
revoke all on function public.fn_ignorar_aso_conferencia(uuid) from anon;
grant execute on function public.fn_ignorar_aso_conferencia(uuid) to authenticated;

notify pgrst, 'reload schema';
