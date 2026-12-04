# GIRO como acompanhamento (sem o QSMS no sistema) — plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para executar este plano tarefa por tarefa. Os passos usam checkbox (`- [ ]`).

**Objetivo:** o QSMS deixa de operar no GIRO. Uma operadora (Adriana) conduz o
fluxo, fala com o QSMS por e-mails prontos (`mailto:`) e acompanha há quanto
tempo cada item está parado.

**Arquitetura:** abordagem A da especificação. A máquina de estados do Postgres
é adaptada numa migration única, a `0028_acompanhamento.sql`, escrita em quatro
seções ao longo das tarefas 1 a 3. O app ganha rótulos, ações e formulários
novos. Os e-mails são montados por um módulo puro e abertos no Outlook de quem
clicou. Nada é enviado pelo Resend.

**Tecnologia:** Next.js (App Router, server actions), Supabase/Postgres
(RPCs `SECURITY DEFINER`, RLS), Zod, testes em Node (`node:assert`,
`--experimental-strip-types`) e `pg` com rollback.

**Especificação:** [docs/superpowers/specs/2026-12-02-acompanhamento-sem-qsms-design.md](../specs/2026-12-02-acompanhamento-sem-qsms-design.md).
Leia antes de qualquer tarefa. As 12 escolhas da seção 14 foram aprovadas por
Matheus em 04/12/2026, junto com o pedido deste plano.

## Restrições globais

- Só existe o banco de produção. A 0028 **não** é aplicada durante a
  implementação. Os testes de banco carregam a 0028 dentro da própria
  transação e terminam em rollback (Tarefa 1). Ela só é aplicada na virada
  (Tarefa 9), com `npm run db:push -- --only 0028` e autorização de Matheus na
  hora. Nunca rode `db:push` sem `--only`.
- A 0028 roda inteira dentro de uma transação: nada de `create index
  concurrently`, `vacuum` ou comandos que não aceitam transação.
- Mudança de etapa só por RPC `SECURITY DEFINER` com `public.fn_e_operador()`.
  Toda RPC nova leva `revoke all ... from public`, `revoke all ... from anon` e
  `grant execute ... to authenticated`, como na 0021/0027.
- Toda RPC que leva a `concluido` exige ASO apto anexado (regra da 0021).
- Códigos antigos de etapa (`data_solicitada`, `enviado_clinica`,
  `aguardando_documento`) continuam válidos no banco: só mudam os rótulos.
- Rótulos fixados pela spec: `previsto` = "Combinar data com supervisor";
  `data_proposta` = "Aguardando QSMS"; `confirmando_supervisor` = "Confirmando
  com supervisor"; `agendado` = "Agendado"; `enviado_clinica` = "Exame feito —
  falta o ASO"; `aguardando_documento` = "Aguardando documento";
  `inapto_em_tratativa` = "Inapto — em tratativa"; `tratativa_com_qsms` =
  "Inapto — aguardando QSMS"; `concluido` = "Finalizado"; `cancelado` =
  "Cancelado".
- SLA: 3 **dias úteis** (segunda a sexta, sem feriados) para `data_proposta`,
  `confirmando_supervisor` e `tratativa_com_qsms`. `dias_parados` continua em
  dias corridos.
- Na tela, QSMS aparece só como destinatário ("Aguardando QSMS", "Enviar ao
  QSMS", "Cobrar QSMS"). As rotas `/qsms/...` não mudam de nome.
- Cores do semáforo só para conformidade (`docs/identidade-visual.md`). Atraso
  de processo usa `.dias-parados[data-estourado="true"]` (grafite), que já
  existe em `app/globals.css`.
- E-mails sem CPF. Corpo em texto simples, codificado com
  `encodeURIComponent`, com quebra de linha `%0D%0A`.
- Commits: mensagem **exatamente** `Corrigimos alguns erros e melhoramos a
  experiência geral. Até breve, Matheus`, gravada num arquivo e passada com
  `git commit -F <arquivo>`, sem nenhuma outra linha. Confira com `git log -1
  --format=%B`. Adicione arquivo por arquivo; nunca adicione `data/`, `*.log`
  ou `supabase/.temp/`. Sem push até a virada.
- Claude, Codex e Matheus usam o mesmo diretório: rode `git status` antes de
  editar e preserve o que não for seu.

## Foco da revisão

1. **ASO + AVP com o irmão já mudado.** Se a outra pessoa moveu a AVP entre
   abrir o formulário e confirmar, nenhum dos dois itens muda e a mensagem diz
   para atualizar a lista. Teste: `lote misto falha inteiro` (Tarefa 2).
2. **Clique duplo em "Registrar e abrir e-mail".** A segunda chamada é recusada
   pela etapa e fica uma só linha de histórico. Teste: `segunda chamada
   recusada` (Tarefa 2).
3. **E-mail do QSMS não configurado.** O registro acontece, o e-mail abre sem
   destinatário e a tela avisa para configurar. Teste: `sem destinatário`
   (Tarefa 5).
4. **Conferência de ASO mais antigo que o atual, ou de colaborador sem item
   aberto.** Nada é concluído e o evento é gravado como hoje. Testes:
   `conferência de ASO antigo não conclui` e `conferência sem item aberto`
   (Tarefa 3).
5. **"Parado há" de item convertido ou só anotado.** A conversão e as
   anotações (reenvio de e-mail, andamento) não zeram `etapa_desde`. Testes:
   `anotação não zera etapa_desde` (Tarefa 2) e `conversão preserva
   etapa_desde` (Tarefa 3).

---

### Tarefa 1: Base da 0028 (etapas, transições, SLA, perfis, configurações)

**Arquivos:**
- Criar: `supabase/migrations/0028_acompanhamento.sql` (seção 1)
- Criar: `scripts/lib/migracao-pendente.mjs`
- Criar: `scripts/teste-acompanhamento.mjs`; em `package.json`, script `"teste:acompanhamento": "node scripts/teste-acompanhamento.mjs"`

**Interfaces:**
- Produz: `aplicarSePendente(client: pg.Client, arquivo: string, sonda: string): Promise<boolean>`.
  Roda `sonda`, um SQL que devolve uma linha com a coluna booleana `aplicada`.
  Se `aplicada` vier falsa, executa o conteúdo de `supabase/migrations/<arquivo>`
  na transação aberta e devolve `true`.
- Produz (SQL): `public.fn_somar_dias_uteis(p_inicio timestamptz, p_dias integer) returns timestamptz` (stable).
- Produz (SQL): tabela `public.configuracoes(chave text primary key, valor text, atualizado_em timestamptz not null default now(), atualizado_por uuid)`, com as linhas `email_qsms` e `email_qsms_copia`, ambas com `valor` nulo.
- Produz (SQL): colunas `itens_pendencia.data_sugerida_qsms date` e `eventos_requisito.geset_cobrado_em timestamptz`.
- Produz (SQL): `vw_itens_abertos.dono` = `'operador'` em toda etapa aberta e `'ninguem'` nas demais.

- [ ] **Passo 1: Escrever o teste que falha.** Em `scripts/teste-acompanhamento.mjs`,
  copie a estrutura de `scripts/teste-geset.mjs` (`begin`, `sessao`, `tentar`,
  `confere`, rollback no fim, conferência de resíduo). Logo depois do `begin`,
  chame `aplicarSePendente(client, "0028_acompanhamento.sql", "select public.fn_transicao_valida('data_proposta','confirmando_supervisor') as aplicada")`
  e imprima se carregou. Use matrículas `999501`–`999520` e e-mails
  `acomp-*@exemplo.invalido`. Casos desta tarefa:
  - `etapas novas aceitas`: insert de item em `confirmando_supervisor` e em `tratativa_com_qsms` não viola o check.
  - `transições novas`: `fn_transicao_valida` dá true para cada par da lista do Passo 3 e false para `('concluido','previsto')`.
  - `dias úteis`: `fn_somar_dias_uteis('2026-12-04 10:00-03', 3) = '2026-12-09 10:00-03'` (sexta → quarta); de `'2026-12-05 10:00-03'` (sábado) também dá `'2026-12-09 10:00-03'`; de `'2026-12-07 10:00-03'` (segunda) dá `'2026-12-10 10:00-03'`.
  - `SLA de aguardando QSMS`: item movido para `data_proposta` tem `sla_vence_em = fn_somar_dias_uteis(now(), 3)`.
  - `supervisor sem vínculo`: insert em `perfis` com `papel='supervisor'` e `supervisor_id` nulo passa.
  - `configurações: operador lê, só admin escreve`: na `sessao` de um supervisor, o `select` em `configuracoes` traz 2 linhas e o `update` não altera nenhuma linha (RLS); na de um admin, o `update` altera.
  - `dono operador`: `vw_itens_abertos.dono` = `'operador'` para item em `previsto`.
- [ ] **Passo 2: Rodar e ver falhar.** `npm run teste:acompanhamento` → falha ao ler o arquivo da migration, que ainda não existe.
- [ ] **Passo 3: Escrever a seção 1 da 0028.** Cabeçalho no estilo da 0027:
  intenção, decisões e "não aplicar sem autorização". Conteúdo:
  - Recriar o check de `itens_pendencia.etapa` (o nome está na 0011) com os 9 códigos atuais mais `confirmando_supervisor` e `tratativa_com_qsms`.
  - `fn_transicao_valida`: todas as transições da versão da 0018, mais estas: `data_proposta→confirmando_supervisor`, `confirmando_supervisor→agendado`, `confirmando_supervisor→data_proposta`, `confirmando_supervisor→previsto`, `enviado_clinica→previsto`, `inapto_em_tratativa→tratativa_com_qsms`, `tratativa_com_qsms→inapto_em_tratativa`, `data_solicitada→previsto`. Para a conferência (§6.4): `→concluido` a partir de `previsto`, `data_solicitada`, `data_proposta`, `confirmando_supervisor`, `agendado`, `inapto_em_tratativa` e `tratativa_com_qsms`; `→inapto_em_tratativa` a partir de `previsto`, `data_proposta`, `confirmando_supervisor` e `agendado`. Cancelamento: `confirmando_supervisor→cancelado` e `tratativa_com_qsms→cancelado`.
  - `fn_somar_dias_uteis`: soma um dia de cada vez e só conta os dias que caem de segunda a sexta, com o dia da semana calculado em `America/Sao_Paulo`. A hora é mantida.
  - `fn_sla_da_etapa`, copiada da 0011: passa de `immutable` a `stable`; `data_proposta`, `confirmando_supervisor` e `tratativa_com_qsms` usam `fn_somar_dias_uteis(now(), 3)`; o resto fica igual.
  - `alter table perfis drop constraint perfil_supervisor_precisa_vinculo`, com o comentário: Adriana é `supervisor` sem equipe (spec §5).
  - Colunas `data_sugerida_qsms` e `geset_cobrado_em`.
  - Tabela `configuracoes` com RLS: `select` para `fn_e_operador()`, `insert`/`update` só para `fn_papel() = 'admin'`, sem `delete`. Seed com `on conflict do nothing`.
  - `vw_itens_abertos`: cópia da 0025, com as mesmas colunas na mesma ordem. Muda o `case` do `dono`, e `i.data_sugerida_qsms` entra como **última** coluna, para `create or replace` continuar valendo.
- [ ] **Passo 4: Rodar e ver passar.** `npm run teste:acompanhamento` → todos `ok`, `0 falhas`, sem resíduo.
- [ ] **Passo 5: Commit** (regra global): a migration, o helper, o teste e o `package.json`.

### Tarefa 2: RPCs do fluxo novo (§6.2, §6.3)

**Arquivos:**
- Modificar: `supabase/migrations/0028_acompanhamento.sql` (seção 2)
- Modificar: `scripts/teste-acompanhamento.mjs`

**Interfaces:**
- Consome: as etapas e transições da Tarefa 1 e a coluna `data_sugerida_qsms`.
- Produz (SQL, todas `security definer`, com `fn_e_operador()` e `returns void`, exceto quando indicado). A observação de histórico vai por `set_config('giro.observacao', ..., true)`.
  - `fn_enviar_data_qsms(p_itens uuid[], p_data date, p_observacao text default null)`: de `previsto` ou de `confirmando_supervisor` (o supervisor recusou) para `data_proposta`. Grava `data_liberacao_proposta = p_data` e limpa `data_sugerida_qsms`. Histórico: "Data dd/mm/aaaa enviada ao QSMS." `p_data` não pode estar no passado.
  - `fn_registrar_resposta_qsms(p_itens uuid[], p_resposta text, p_data_sugerida date default null, p_hora time default null, p_clinica_id uuid default null, p_clinica text default null, p_observacao text default null)`: só de `data_proposta`. Com `'aceitou'`, vai para `agendado` com `data_agendada = data_liberacao_proposta` e hora e clínica opcionais. Com `'sugeriu'`, vai para `confirmando_supervisor` com `data_sugerida_qsms = p_data_sugerida`, que é obrigatória e não pode estar no passado; histórico "QSMS sugeriu dd/mm/aaaa". Com `'sem_data'`, volta para `previsto`.
  - `fn_supervisor_aceitou(p_itens uuid[], p_observacao text default null)`: de `confirmando_supervisor` para `agendado`, com `data_agendada = data_sugerida_qsms`.
  - `fn_reenviar_email_qsms(p_itens uuid[])`: só em `data_proposta`. Grava a anotação "E-mail reenviado ao QSMS." sem mudar a etapa.
  - `fn_anotar_item(p_item_id uuid, p_texto text)`: em qualquer etapa aberta. O texto, já aparado, precisa de pelo menos 3 caracteres.
  - `fn_enviar_tratativa_qsms(p_item_id uuid, p_texto text)`: de `inapto_em_tratativa` para `tratativa_com_qsms`. O texto é obrigatório, porque vai também no e-mail.
  - `fn_tratativa_devolvida(p_item_id uuid, p_texto text)`: de `tratativa_com_qsms` para `inapto_em_tratativa` (o QSMS pediu mais).
- Regras de lote, comuns às RPCs que recebem `p_itens`: de 1 a 2 itens, do mesmo colaborador, com tipos diferentes e na mesma etapa. Trave as linhas com `select ... for update` em ordem de `id`. Qualquer recusa levanta exceção e nenhum item muda. A mensagem de etapa errada é "Este item já mudou de etapa. Atualize a lista."
- Anotação = `insert into historico_item (item_id, etapa_de, etapa_para, autor, observacao)` com `etapa_de = etapa_para = etapa atual`, sem `update` no item: `etapa_desde` e `sla_vence_em` não mudam.
- Ajustes: `fn_registrar_resultado` (copie da 0021 e confira com `pg_get_functiondef`) passa a aceitar `fez_apto` em `enviado_clinica`, `inapto_em_tratativa` e `tratativa_com_qsms`. `fn_registrar_desfecho` (copie da 0021 e confira) manda `faltou`, `incompleto` e `retorno_necessario` para `previsto` em vez de `data_solicitada`.

- [ ] **Passo 1: Escrever os testes que falham**, um por caso, em `teste-acompanhamento.mjs`, sempre como um supervisor sem vínculo (a Adriana). Antes, crie uma fixture de um colaborador com ASO e AVP abertos em `previsto`.
  - `enviar data: previsto → data_proposta`, com `data_liberacao_proposta` gravada e histórico contendo "enviada ao QSMS".
  - `QSMS aceitou → agendado` com `data_agendada` igual à data enviada.
  - `QSMS sugeriu → confirmando_supervisor` com `data_sugerida_qsms`; depois `supervisor aceitou → agendado` com essa data.
  - `supervisor recusou → data_proposta` via `fn_enviar_data_qsms` a partir de `confirmando_supervisor`.
  - `QSMS sem data → previsto`.
  - `ASO e AVP juntos`: `fn_enviar_data_qsms(array[aso, avp], ...)` move os dois.
  - `lote misto falha inteiro`: com a AVP movida antes para `data_proposta`, `fn_enviar_data_qsms(array[aso, avp], ...)` dá erro e o ASO continua em `previsto`.
  - `lote de colaboradores diferentes recusado`.
  - `segunda chamada recusada`: chamar `fn_enviar_data_qsms` duas vezes no mesmo item → a segunda dá erro "já mudou de etapa", e há exatamente 1 linha de histórico `previsto→data_proposta`.
  - `anotação não zera etapa_desde`: depois de `fn_reenviar_email_qsms`, `etapa_desde` e `sla_vence_em` são os mesmos e há uma linha nova com `etapa_de = etapa_para`.
  - `tratativa: inapto → aguardando QSMS → inapto`.
  - `fez e apto a partir da tratativa`: `fn_registrar_resultado(item, 'fez_apto', ...)` com documento em `tratativa_com_qsms` → `concluido` e próximo ciclo aberto.
  - `faltou volta a combinar data`: de `enviado_clinica`, `fn_registrar_desfecho(item, 'faltou')` → `previsto`.
  - `data no passado recusada` em `fn_enviar_data_qsms`.
- [ ] **Passo 2: Rodar e ver falhar.** `npm run teste:acompanhamento` → as RPCs não existem.
- [ ] **Passo 3: Escrever a seção 2 da 0028** com as RPCs e os ajustes acima.
- [ ] **Passo 4: Rodar e ver passar.** `npm run teste:acompanhamento` → `0 falhas`.
- [ ] **Passo 5: Commit.**

### Tarefa 3: Conferência fecha o item, cobrança do GESET, conversão; testes antigos

**Arquivos:**
- Modificar: `supabase/migrations/0028_acompanhamento.sql` (seções 3 e 4; a conversão fica por último no arquivo)
- Modificar: `scripts/teste-acompanhamento.mjs`, `scripts/teste-permissoes.mjs`, `scripts/teste-semaforo.mjs`, `scripts/teste-geset.mjs`

**Interfaces:**
- Produz (SQL): `fn_confirmar_aso_conferencia(p_arquivo_id uuid, p_data_documento date, p_resultado text default 'apto') returns uuid`. A assinatura não muda; o comportamento muda assim:
  - Antes de inserir o evento, guarde a maior `coalesce(data_realizado, data_documento)` de evento apto ou apto com restrição daquele colaborador × ASO Periódico.
  - Resultado apto com `p_data_documento` mais nova que essa data, havendo item aberto: o item vai para `concluido` (`desfecho='fez_apto'`, `compareceu=true`, `evento_id` = o evento) com a observação "Concluído pela conferência de ASO." O próximo ciclo abre em `previsto` com vencimento em `p_data_documento + periodicidade`, como em `fn_registrar_resultado`. O reposicionamento de vencimento atual só vale quando não há conclusão.
  - Resultado inapto com o item aberto em `previsto`, `data_proposta`, `confirmando_supervisor` ou `agendado`: o item vai para `inapto_em_tratativa`.
  - O irmão (AVP) não é tocado.
- Produz (SQL): `fn_registrar_cobranca_geset(p_evento_ids uuid[]) returns void`, com operador. Grava `geset_cobrado_em = now()` em eventos aptos e ainda não lançados; ignora os demais.
- Produz (SQL): `vw_pendencias_geset`, cópia da 0019 com duas colunas acrescentadas **no fim**: `geset_cobrado_em` e `dias_desde_conclusao`, calculada como `public.hoje() - e.criado_em::date`. Inclua `criado_em` e `geset_cobrado_em` no CTE `ultimo`.
- Conversão (§8): guarde `(id, etapa_desde)` dos itens em `data_solicitada` e `data_proposta` numa tabela temporária. Com `giro.observacao = 'Conversão para o fluxo de acompanhamento (0028).'`, faça `update ... set etapa = 'previsto'`; `data_liberacao_proposta` fica. Depois restaure `etapa_desde` a partir da tabela temporária; esse segundo update não muda a etapa, então o trigger não o sobrescreve. Use `raise notice` com as contagens por etapa antes e depois.
- Revisão de `fn_e_qsms()`: liste com `select p.proname from pg_proc p where p.pronamespace='public'::regnamespace and pg_get_functiondef(p.oid) like '%fn_e_qsms%'`, e faça o mesmo com as políticas em `pg_policies`. Troque por `fn_e_operador()` só o que a Adriana precisa usar no fluxo e anote a lista no relatório da tarefa. **Não** mexa na política de UPDATE do bucket `asos` (0022): ela é uma proteção, e o app não usa UPDATE nesse bucket.

- [ ] **Passo 1: Escrever os testes que falham** em `teste-acompanhamento.mjs`:
  - `conferência conclui o item`: com o item do ASO em `agendado` e uma linha `aso_arquivos` pendente (fixture), `fn_confirmar_aso_conferencia(arq, hoje-1, 'apto')` → item `concluido` com `evento_id`, novo item `previsto` e AVP inalterada.
  - `conferência de ASO antigo não conclui`: com a data anterior ao último apto, o item segue na etapa em que estava.
  - `conferência sem item aberto`: grava o evento e não dá erro.
  - `conferência inapto`: item em `data_proposta` → `inapto_em_tratativa`.
  - `cobrança GESET`: `fn_registrar_cobranca_geset(array[evento])` → `vw_pendencias_geset.geset_cobrado_em` preenchida.
  - `conversão preserva etapa_desde`: esta conversão roda no carregamento da 0028. Para testá-la, crie os itens de fixture em `data_solicitada` com `etapa_desde` antigo **antes** de chamar `aplicarSePendente`. O caso só vale quando a 0028 não estava aplicada: se `aplicarSePendente` devolveu `false`, registre "pulado (0028 já aplicada)". Asserções: as fixtures vão para `previsto`, mantêm o `etapa_desde` antigo e ganham uma linha de histórico "Conversão para o fluxo de acompanhamento".
- [ ] **Passo 2: Rodar e ver falhar.**
- [ ] **Passo 3: Escrever as seções 3 e 4 da 0028.**
- [ ] **Passo 4: Rodar e ver passar.** `npm run teste:acompanhamento` → `0 falhas`.
- [ ] **Passo 5: Atualizar os testes antigos.** Em `teste-permissoes.mjs`, `teste-semaforo.mjs` e `teste-geset.mjs`, chame `aplicarSePendente` logo depois do `begin`, com a mesma sonda. Troque as expectativas que dependiam de `data_solicitada` (os 7 pontos de `teste-permissoes.mjs`) pelas do fluxo novo (`previsto`). `scripts/teste-fluxo.mjs` não está no `package.json`: não mexa nele.
- [ ] **Passo 6: Rodar** `npm run teste:permissoes`, `npm run teste:semaforo` e `npm run teste:geset` → todos com `0 falhas` e sem resíduo.
- [ ] **Passo 7: Commit.**

### Tarefa 4: Domínio no app (etapas, rótulos, ações, faixa, equipe, entrada)

**Arquivos:**
- Modificar: `lib/tipos.ts` (`Etapa` + `"confirmando_supervisor" | "tratativa_com_qsms"`; `Dono = "operador" | "ninguem"`)
- Modificar: `lib/dominio.ts` (`ETAPA_ROTULO`, `ETAPA_ACAO`, `DESFECHO_CONSEQUENCIA`, `DONO_ROTULO`, `ehVezDe`)
- Modificar: `lib/regras-dashboard.ts` (`ETAPAS_ABERTAS`)
- Modificar: `lib/acoes-etapa.ts`, `lib/abas-etapa.ts`
- Modificar: `lib/consulta-itens.ts` e `lib/regras-colaboradores.ts` (`equipePadrao`, `resolverEquipe`)
- Modificar: `lib/perfil.ts` (`rotaInicial`)
- Testes: `scripts/teste-acoes-etapa.mjs`, `scripts/teste-faixa.mjs`, `scripts/teste-abas-etapa.mjs`, `scripts/teste-consulta-itens.mjs`, `scripts/teste-consulta-colaboradores.mjs`

**Interfaces:**
- Produz: `ETAPAS_ABERTAS = ["previsto","data_proposta","confirmando_supervisor","agendado","enviado_clinica","aguardando_documento","inapto_em_tratativa","tratativa_com_qsms"]`. `data_solicitada` sai das abas porque a conversão a esvazia. Ela continua no tipo `Etapa` e nos rótulos ("Data solicitada (antigo)").
- Produz: `IdAcao` com os valores `"enviar_data_qsms" | "registrar_resposta_qsms" | "supervisor_respondeu" | "reenviar_email_qsms" | "registrar_resultado" | "concluir_documento" | "registrar_andamento" | "enviar_tratativa_qsms" | "tratativa_devolvida" | "encerrar_inapto" | "registrar_falta" | "perfil" | "historico" | "cancelar"`. Saem `solicitar_data`, `informar_data`, `agendar`, `devolver` e `informar_dados`.
- Produz: `ROTULO` dos botões: `enviar_data_qsms` "Enviar data ao QSMS"; `registrar_resposta_qsms` "Registrar resposta do QSMS"; `supervisor_respondeu` "Registrar resposta do supervisor"; `reenviar_email_qsms` "Reenviar e-mail ao QSMS"; `registrar_andamento` "Registrar andamento"; `enviar_tratativa_qsms` "Enviar ao QSMS"; `tratativa_devolvida` "QSMS pediu mais"; `encerrar_inapto` "Encerrar tratativa". Os demais rótulos ficam como estão.
- Produz: `PRINCIPAL`:

  | Etapa | Ação principal |
  |---|---|
  | `previsto` | `enviar_data_qsms` |
  | `data_solicitada` | `enviar_data_qsms` |
  | `data_proposta` | `registrar_resposta_qsms` |
  | `confirmando_supervisor` | `supervisor_respondeu` |
  | `agendado` | `registrar_resultado` |
  | `enviado_clinica` | `registrar_resultado` |
  | `aguardando_documento` | `concluir_documento` |
  | `inapto_em_tratativa` | `enviar_tratativa_qsms` |
  | `tratativa_com_qsms` | `registrar_resultado` |

- Produz: `SECUNDARIAS`, sempre terminando em `perfil`, `historico` e, onde a transição existir, `cancelar`:
  - `data_proposta`: `reenviar_email_qsms`.
  - `agendado`: `registrar_falta`. A ação `informar_dados` sai.
  - `inapto_em_tratativa`: `registrar_andamento`, `registrar_resultado`, `encerrar_inapto`. Sem `cancelar`, porque `encerrar_inapto` já cancela.
  - `tratativa_com_qsms`: `tratativa_devolvida`, `registrar_andamento`, `cancelar`.
- Produz: a faixa deixa de depender do papel. `entradasDaFaixa(papel)` devolve a mesma lista para `supervisor`, `qsms` e `admin`, e `[]` para papel desconhecido. A lista é: `previsto` "Combinar data", `data_proposta` "Aguardando QSMS", `confirmando_supervisor` "Confirmar com supervisor", `agendado` "Agendados", `inapto_em_tratativa` "Inapto", `tratativa_com_qsms` "Inapto — aguardando QSMS". `PapelFaixa` e `FAIXA_PARA_AGIR` viram uma constante só, `FAIXA_PARA_AGIR: readonly EntradaFaixa[]`.
- Produz: `ehVezDe(papel, dono)` = `dono === "operador"` para os papéis `supervisor`, `qsms` e `admin`.
- Produz: `equipePadrao(perfil)` devolve `"minha"` só quando há `supervisor_id`; sem vínculo, devolve `"todas"`, inclusive para o papel `supervisor`. `resolverEquipe` passa a trocar `"minha"` por `"todas"` sempre que não houver vínculo.
- Produz: `rotaInicial(perfil)` dá `"/dashboard"` para `admin` e `"/radar"` para os outros.

- [ ] **Passo 1: Atualizar os testes puros primeiro.**
  - `teste-acoes-etapa.mjs`: a ação principal de cada etapa segue a tabela acima; `informar_dados` não aparece em nenhuma etapa; `cancelar` não aparece em `inapto_em_tratativa`.
  - `teste-faixa.mjs`: troque o caso "faixa casa com o dono da view" por `todas as entradas têm dono operador`. Acrescente `mesma faixa para supervisor, qsms e admin`. Mantenha os casos de ação principal e de rótulos únicos.
  - `teste-abas-etapa.mjs`: as abas seguem a ordem de `ETAPAS_ABERTAS`, e `suaVez` é true nas 6 etapas da faixa.
  - `teste-consulta-itens.mjs` e `teste-consulta-colaboradores.mjs`: um supervisor sem `supervisor_id` cai em `"todas"`; um supervisor com vínculo, em `"minha"`.
- [ ] **Passo 2: Rodar e ver falhar.** `npm run teste:acoes`, `npm run teste:faixa`, `npm run teste:abas`, `npm run teste:consulta` e `npm run teste:colaboradores`.
- [ ] **Passo 3: Implementar as mudanças nos arquivos `lib/` listados.**
- [ ] **Passo 4: Rodar de novo** os cinco testes → passam. `npm run typecheck` ainda vai acusar erros nos componentes que usam os ids removidos; eles são corrigidos na Tarefa 6. Anote quantos erros são e onde estão.
- [ ] **Passo 5: Commit.**

### Tarefa 5: E-mails prontos ao QSMS e tela de configurações

**Arquivos:**
- Criar: `lib/email-qsms.ts` (puro)
- Criar: `lib/configuracoes.ts`
- Criar: `app/(app)/admin/configuracoes/page.tsx` e `app/(app)/admin/configuracoes/acoes.ts`
- Criar: `components/email-pronto.tsx`
- Modificar: `components/sidebar.tsx` (item "Configurações" no grupo Administração)
- Criar: `scripts/teste-email-qsms.mjs`; em `package.json`, `"teste:email-qsms": "node --experimental-strip-types scripts/teste-email-qsms.mjs"`

**Interfaces:**
- Produz: `type DadosColaboradorEmail = { nome: string; matricula: number | string; cargo: string | null; polo: string | null; local: string | null }`.
- Produz: `type Mensagem = { assunto: string; corpo: string }` e `type Destino = { para: string | null; copia: string | null }`.
- Produz:
  - `emailDataQsms(c: DadosColaboradorEmail, exames: string[], data: string): Mensagem`, com assunto `Agendamento ASO — <Nome> — dd/mm`.
  - `emailTratativaQsms(c, texto: string): Mensagem`.
  - `emailCobrancaGeset(c, pendentes: { exame: string; dataDocumento: string }[]): Mensagem`.
  - `emailCancelarAgendamento(c, exames: string[], data: string | null): Mensagem` (o "Avisar QSMS" da conferência).
  - `montarMailto(destino: Destino, m: Mensagem): string`.
  - `textoParaCopiar(destino: Destino, m: Mensagem): string`.
- Produz: `type EmailPronto = { href: string; texto: string; semDestinatario: boolean }` e `prepararEmail(destino: Destino, m: Mensagem): EmailPronto`.
- Produz: `buscarDestinoQsms(supabase): Promise<Destino>`, que lê `configuracoes`; quando falta valor, devolve `null` no campo.
- Produz: a server action `salvarConfiguracoes(_anterior, formData)`, com `exigirAdmin()` e validação de e-mail por Zod (os dois campos podem ficar vazios).
- Produz: `<EmailPronto email={EmailPronto} />`, com o link "Abrir e-mail de novo", o botão "Copiar texto" (`navigator.clipboard.writeText`) e, quando `semDestinatario`, o aviso "Configure o e-mail do QSMS em Administração → Configurações."

- [ ] **Passo 1: Escrever `scripts/teste-email-qsms.mjs`**, com casos no estilo de `teste-conferencia-aso.mjs`:
  - `assunto do agendamento`: `emailDataQsms({nome:"Ana Lúcia", ...}, ["ASO periódico","AVP"], "2026-12-10").assunto === "Agendamento ASO — Ana Lúcia — 10/12"`.
  - `corpo cita os dois exames e a data dd/mm/aaaa`.
  - `sem CPF`: nenhum corpo contém o texto "CPF".
  - `mailto codifica`: com destino `{para:"qsms@exemplo.invalido", copia:"c@exemplo.invalido"}`, o resultado começa com `mailto:qsms%40exemplo.invalido?` ou `mailto:qsms@exemplo.invalido?`. Escolha uma das formas e fixe-a no teste. Ele contém `cc=`, as quebras de linha saem como `%0D%0A` e `ú` sai como `%C3%BA`.
  - `sem destinatário`: com `{para:null, copia:null}`, o resultado começa com `mailto:?subject=` e `prepararEmail(...).semDestinatario === true`.
  - `cabe no limite`: o `href` de um e-mail de dois exames com nome longo (60 caracteres) tem menos de 2000 caracteres.
  - `texto para copiar` contém o destinatário, o assunto e o corpo, em linhas separadas.
- [ ] **Passo 2: Rodar e ver falhar.** `npm run teste:email-qsms`.
- [ ] **Passo 3: Implementar** `lib/email-qsms.ts`. O corpo segue os modelos da spec §7, assinado só com "Obrigada." O nome de quem envia sai da assinatura do próprio Outlook.
- [ ] **Passo 4: Rodar e ver passar.**
- [ ] **Passo 5: Implementar** `lib/configuracoes.ts`, a página e a action de Administração → Configurações (dois campos, botão "Salvar", guarda `exigirAdmin()`), o item na sidebar e o componente `EmailPronto`.
- [ ] **Passo 6: Commit.**

### Tarefa 6: Ações do servidor e formulários do Radar (§6.2, §6.3)

**Arquivos:**
- Criar: `lib/acompanhamento.ts` (puro)
- Criar: `scripts/teste-acompanhamento-ui.mjs`; em `package.json`, `"teste:acompanhamento-ui": "node --experimental-strip-types scripts/teste-acompanhamento-ui.mjs"`
- Modificar: `app/(app)/qsms/acoes.ts`
- Criar: `components/radar/formularios-acompanhamento.tsx`
- Modificar: `components/radar/botao-acao-linha.tsx`, `components/formularios-item.tsx` e `components/radar/formulario-resultado.tsx`
- Remover o uso, sem apagar o arquivo: os formulários de `solicitar_data`, `informar_data`, `agendar`, `devolver` e `informar_dados` deixam de ser abertos pela linha do Radar e pela ficha.

**Interfaces:**
- Consome: as RPCs da Tarefa 2, `prepararEmail`, `buscarDestinoQsms`, os geradores de mensagem e o componente `EmailPronto` da Tarefa 5, e `IdAcao` da Tarefa 4.
- Produz: `type ItemEnvio = { item_id: string; colaborador_id: string; requisito: string; etapa: Etapa; dias_restantes: number | null; data_liberacao_proposta: string | null; data_sugerida_qsms: string | null }`.
- Produz: `irmaoDoEnvio(item: ItemEnvio, candidatos: ItemEnvio[]): ItemEnvio | null`.
  - Em `previsto`, devolve o candidato do mesmo colaborador, do outro requisito (ASO Periódico ↔ Avaliação Psicossocial (AVP)), em `previsto`, com `dias_restantes <= 90`.
  - Em `data_proposta` ou `confirmando_supervisor`, devolve o candidato do outro requisito na mesma etapa e com a mesma `data_liberacao_proposta`, ou seja, o que foi enviado junto.
  - Nos outros casos, devolve `null`.
- Produz: `ITENS_NO_ENVIO` como o nome do exame no e-mail: `"ASO Periódico"` → "ASO periódico"; `"Avaliação Psicossocial (AVP)"` → "AVP".
- Produz: o tipo `Acao` passa a `{ ok: true; mensagem: string; email?: EmailPronto } | { ok: false; erro: string }`.
- Produz (server actions novas em `app/(app)/qsms/acoes.ts`, todas com `exigirOperador()`, validação Zod, `revalidarPaineis` e `mensagemDeErro`):
  - `carregarEnvio(itemId: string): Promise<{ item: ItemEnvio; irmao: ItemEnvio | null } | { erro: string }>`, que lê `vw_itens_abertos` dos dois requisitos do colaborador.
  - `enviarDataQsms`, com os campos `item_id`, `incluir_irmao` (`"1"` ou ausente), `irmao_id`, `data` e `observacao`.
  - `registrarRespostaQsms`, com `item_id`, `irmao_id?`, `resposta` (`aceitou`, `sugeriu` ou `sem_data`), `data_sugerida?`, `hora?`, `clinica?` e `observacao?`.
  - `registrarRespostaSupervisor`, com `item_id`, `irmao_id?`, `aceitou` (`"1"` ou `"0"`), `nova_data?` e `observacao?`. Aceitou → `fn_supervisor_aceitou`. Recusou → `fn_enviar_data_qsms` com a `nova_data`, que é obrigatória, e o e-mail.
  - `reenviarEmailQsms`, com `item_id` e `irmao_id?`.
  - `registrarAndamento`, com `item_id` e `texto`.
  - `enviarTratativaQsms`, com `item_id` e `texto`.
  - `tratativaDevolvida`, com `item_id` e `texto`.
  - Devolvem `email`: `enviarDataQsms`, `reenviarEmailQsms`, `enviarTratativaQsms` e `registrarRespostaSupervisor` quando o supervisor recusou. A RPC grava primeiro; o e-mail só é montado se ela passou.
- Ajuste em `registrarResultado`: `ETAPAS_DO_RESULTADO = ["agendado","enviado_clinica","inapto_em_tratativa","tratativa_com_qsms"]`. O envio à clínica (`fn_enviar_clinica`) só é gravado quando o item está em `agendado`. Mensagens de desfecho: `faltou`, `incompleto` e `retorno_necessario` → "Volta para combinar nova data com o supervisor." Em `inapto_em_tratativa` e `tratativa_com_qsms`, o formulário de resultado só oferece "Fez e apto", porque os outros desfechos não valem ali.
- Formulários (cliente): o botão de confirmar se chama **"Registrar e abrir e-mail"** quando a ação devolve e-mail. Depois de `ok`, o formulário faz `window.location.href = email.href` e mostra `<EmailPronto>`. A caixa "Incluir também a AVP (vence em N dias)" vem marcada por padrão quando `irmao` existe. Nas respostas, o irmão enviado junto entra sem perguntar, e o formulário mostra "Vale também para a AVP".

- [ ] **Passo 1: Escrever `scripts/teste-acompanhamento-ui.mjs`:**
  - `irmão elegível em previsto`: AVP em `previsto` com `dias_restantes = 80` → devolve a AVP.
  - `fora da janela`: AVP com `dias_restantes = 120` → `null`.
  - `irmão em outra etapa`: AVP em `agendado` → `null`.
  - `enviado junto`: os dois em `data_proposta` com a mesma data → devolve o irmão; com datas diferentes → `null`.
  - `outro colaborador não conta`.
  - `nome do exame no e-mail`: `ITENS_NO_ENVIO["Avaliação Psicossocial (AVP)"] === "AVP"`.
- [ ] **Passo 2: Rodar e ver falhar**; depois implementar `lib/acompanhamento.ts` e ver passar.
- [ ] **Passo 3: Implementar as actions e os formulários.** Em `botao-acao-linha.tsx`, o `switch` passa a ter um `case` por `IdAcao` novo e perde os removidos.
- [ ] **Passo 4: Verificar.** `npm run typecheck` → 0 erros, incluindo os deixados pela Tarefa 4. Depois `npm run teste:acoes`, `npm run teste:radar-linha` e `npm run teste:acompanhamento-ui` → todos passam.
- [ ] **Passo 5: Commit.**

### Tarefa 7: Radar, ficha, Dashboard, GESET e conferência na tela

**Arquivos:**
- Modificar: `components/grade-itens.tsx` (coluna "Parado há" e destaque de exame feito sem ASO)
- Modificar: `lib/dominio.ts` (`exameFeitoSemAso`)
- Modificar: `components/timeline.tsx` (anotações)
- Modificar: `app/(app)/dashboard/page.tsx` (tira `PorResponsavel` e `totalPorDono`); apagar `components/dashboard/por-responsavel.tsx` se nada mais o importar
- Modificar: `lib/consulta-geset.ts`, `components/geset/lista-geset.tsx` e `app/(app)/qsms/geset-acoes.ts` (`cobrarQsms`)
- Modificar: `app/(app)/qsms/conferencia-aso/acoes.ts` e `components/conferencia-aso/linha-conferencia.tsx`
- Testes: `scripts/teste-radar-linha.mjs`, `scripts/teste-consulta-geset.mjs`, `scripts/teste-consulta-dashboard.mjs`

**Interfaces:**
- Consome: `prepararEmail`, `emailCobrancaGeset`, `emailCancelarAgendamento` e `EmailPronto` (Tarefa 5); `fn_registrar_cobranca_geset` (Tarefa 3).
- Produz: `exameFeitoSemAso(etapa: Etapa, dataAgendada: string | null, hoje?: string): { dias: number } | null`. Devolve um valor só em `agendado` com data anterior a hoje; `dias` é o número de dias desde o exame.
- Produz: `diasParadosTexto(dias: number): string`, em `lib/dominio.ts`: `0` → "hoje", `1` → "1 dia", `n` → "n dias".
- Produz: a server action `cobrarQsms(_anterior, formData)`, com `colaborador_id` e `evento_ids[]`. Chama `fn_registrar_cobranca_geset` e devolve `email` (`emailCobrancaGeset`).
- Produz: `confirmarAsoConferencia` lê, **antes** de chamar a RPC, o item aberto do ASO. Se ele estava em `data_proposta`, `confirmando_supervisor` ou `agendado`, devolve `email` (`emailCancelarAgendamento`) e a mensagem "Havia agendamento em andamento com o QSMS. Avise o QSMS para cancelar." O aviso não impede a confirmação.

- [ ] **Passo 1: Testes puros.**
  - `teste-radar-linha.mjs`: casos de `exameFeitoSemAso`: (`agendado`, ontem) → `{dias:1}`; (`agendado`, hoje) → `null`; (`previsto`, ontem) → `null`. Casos de `diasParadosTexto`: 0 → "hoje", 1 → "1 dia", 5 → "5 dias".
  - `teste-consulta-geset.mjs`: as linhas trazem `geset_cobrado_em` e `dias_desde_conclusao`.
  - `teste-consulta-dashboard.mjs`: retire os casos de `totalPorDono`, se ele for removido.
- [ ] **Passo 2: Rodar, ver falhar, implementar e ver passar.** Os testes são `npm run teste:radar-linha`, `npm run teste:geset-ui` e `npm run teste:dashboard`.
- [ ] **Passo 3: Ajustar as telas.**
  - Radar: coluna "Parado há" antes de "Etapa", com `<span className="dias-parados" data-estourado={item.sla_estourado}>`. No celular, o rótulo da coluna entra em `data-rotulo`. A linha de exame feito sem ASO mostra "Exame feito? Falta o ASO · há N dias", usando o estilo `agenda-prazo` já existente e nenhuma cor do semáforo. A linha em `confirmando_supervisor` mostra "QSMS sugeriu dd/mm" (`data_sugerida_qsms`), e a em `data_proposta`, "Enviada dd/mm" (`data_liberacao_proposta`).
  - Ficha: a linha de histórico com `etapa_de === etapa_para` aparece como "Anotação", com o texto e o autor.
  - GESET: colunas "Concluído há" e "Última cobrança", mais o botão "Cobrar QSMS" em cada linha. A lista vem agrupada por colaborador, e o botão manda todos os `evento_ids` dele.
  - Conferência: depois de confirmar, mostra o `<EmailPronto>` quando `email` vier preenchido.
- [ ] **Passo 4: Verificar.** `npm run typecheck` → 0 erros.
- [ ] **Passo 5: Commit.**

### Tarefa 8: Papéis, menus, cadastro de usuário, e-mail semanal e textos

**Arquivos:**
- Modificar: `components/sidebar.tsx` (`secoesDoPapel` e `rotuloDoPapel`)
- Modificar: `app/(app)/admin/usuarios/acoes.ts` e `app/(app)/admin/usuarios/formulario-usuario.tsx`
- Modificar: `app/api/cron/email-semanal/route.ts`
- Modificar: `scripts/teste-sidebar.mjs`
- Varredura de textos: `app/`, `components/`, `lib/`

**Interfaces:**
- Produz: `secoesDoPapel("supervisor")` passa a ser igual a `secoesDoPapel("qsms")`, com Operação e Gestão (Conferência de ASO, Cadastros). Só o admin ganha Administração (Usuários, Tratamento e Configurações). `rotuloDoPapel`: `admin` → "Administrador"; os demais → "Operação".
- Produz: no cadastro de usuário, as opções de papel passam a ser só `supervisor` (rótulo "Operação") e `admin`. O vínculo de supervisor fica opcional. O `refine` que o exigia sai, e o campo ganha a explicação "Deixe em branco para quem acompanha todas as equipes."
- Produz: o cron `email-semanal` devolve `NextResponse.json({ desativado: true, motivo: "Fluxo de acompanhamento sem QSMS (spec 2026-12-02 §11)." })` no início de `executar`, depois da checagem de autorização. O resto do código fica.

- [ ] **Passo 1: Teste.** Em `teste-sidebar.mjs`, o supervisor passa a ver "Conferência de ASO", só o admin vê "Configurações", e `rotuloDoPapel("supervisor") === "Operação"`. Se a função não for exportada, exporte-a para o teste. Rode `npm run teste:sidebar` → falha.
- [ ] **Passo 2: Implementar** a sidebar, o cadastro de usuário e o cron.
- [ ] **Passo 3: Varrer textos.** Rode `graft grep "QSMS"` em `app/`, `components/` e `lib/`. Todo texto que trata o QSMS como usuário do sistema muda. Exemplos: "Apenas QSMS", "vez do QSMS", "o QSMS registra", `DONO_ROTULO`. As mensagens que vêm do banco mudam na 0028; anote as que restarem. O QSMS continua aparecendo como destinatário. Os nomes de rota ficam.
- [ ] **Passo 4: Verificar.** `npm run teste:sidebar`, `npm run typecheck` e `npm run lint` → passam.
- [ ] **Passo 5: Commit.**

### Tarefa 9: Verificação final e virada

**Arquivos:**
- Criar: `scripts/virada-acompanhamento.mjs`
- Modificar: `MEMORIA_COMPARTILHADA.md`

**Interfaces:**
- Produz: `node scripts/virada-acompanhamento.mjs [--simular]`.
  - Com `--simular`, só lê. Lista nome e e-mail dos perfis `qsms` ativos, conta os itens por etapa e mostra quantos serão convertidos.
  - Sem a flag, faz `update perfis set ativo=false where papel='qsms'` e mostra o que mudou. Pede confirmação digitada (`CONFIRMO`) antes de gravar.
  - Não grava CPF nem dados de saúde em arquivo.

- [ ] **Passo 1: Rodar a bateria completa.** `npm run typecheck`, `npm run lint` e todos os `teste:*` puros. Depois os de banco: `teste:acompanhamento`, `teste:permissoes`, `teste:semaforo` e `teste:geset`. Esperado: 0 falhas e nenhum resíduo.
- [ ] **Passo 2: Build.** Rode `npm run build`. Se o `next dev` estiver no ar (`.dev-server.log` recente), faça o build numa worktree. Esperado: build sem erros.
- [ ] **Passo 3: Rodar os e2e existentes.** `npm run test:e2e`. Ajuste os que dependiam dos rótulos e botões antigos.
- [ ] **Passo 4: Escrever e rodar** `virada-acompanhamento.mjs --simular` e mostrar o resultado a Matheus.
- [ ] **Passo 5: Commit** do script.
- [ ] **Passo 6: Verificar no navegador, com Matheus.** O fluxo completo com um colaborador de teste depende da 0028 aplicada, então este passo só acontece no dia da virada.
- [ ] **Passo 7: Virada.** Só no dia e horário combinados, com autorização de Matheus na hora para cada item:
  1. Backup do banco (Matheus).
  2. `npm run db:push -- --only 0028`, com as contagens da conversão no log.
  3. `node scripts/virada-acompanhamento.mjs`.
  4. `git push` (Vercel publica).
  5. Configurar o e-mail do QSMS em Administração → Configurações.
  6. Conferir o fluxo no navegador.
  7. Conferir que a próxima execução do cron responde `desativado`.
- [ ] **Passo 8: Atualizar `MEMORIA_COMPARTILHADA.md`** com o que foi feito, as verificações e as pendências (vínculo dos supervisores às equipes; e-mail semanal novo). Depois, commit.
