# Reduzir as etapas do acompanhamento — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tirar as etapas `confirmando_supervisor` e `enviado_clinica` do fluxo do acompanhamento (banco e tela) e renomear `previsto` para "Definir data".

**Architecture:** Uma migration `0034` converte os itens abertos, fecha o `check` das etapas e a tabela de transições, e redireciona a resposta "QSMS sugeriu outra data" para `previsto` (guardando `data_sugerida_qsms`). O TypeScript perde as duas etapas do fluxo, mas as mantém como `EtapaAposentada` só para rotular linhas antigas do histórico.

**Tech Stack:** Next.js + TypeScript, Supabase/Postgres (migrations SQL numeradas), testes em `scripts/teste-*.mjs` (banco com `begin … rollback`, lógica pura com `node --experimental-strip-types`).

**Spec:** [docs/superpowers/specs/2026-12-09-reduzir-etapas-design.md](../specs/2026-12-09-reduzir-etapas-design.md)

## Global Constraints

- **Não aplicar a `0034` no banco real** (`npm run db:push`) sem autorização de Matheus. Os testes a carregam dentro de transação com rollback via `aplicarSePendente`.
- Nome da primeira etapa na tela: **"Definir data"** (código `previsto` não muda).
- Etapas que saem: `confirmando_supervisor`, `enviado_clinica`. **Ficam:** `data_solicitada`, `aguardando_documento` (legadas), `inapto_em_tratativa`, `tratativa_com_qsms`, `concluido`, `cancelado`.
- Conversão: `confirmando_supervisor` → `previsto` (mantém `data_sugerida_qsms`); `enviado_clinica` → `agendado` (mantém `data_agendada`).
- Resposta do QSMS "sugeriu" → `previsto`, grava `data_sugerida_qsms`, zera `data_liberacao_proposta`.
- Histórico antigo continua legível: os códigos aposentados mantêm rótulo ("Confirmando com supervisor", "Exame feito — falta o ASO").
- Cores do semáforo são reservadas (`docs/identidade-visual.md`); não mexer nelas.
- Seeds e testes SQL escrevem no banco: usar só os scripts existentes, que terminam em rollback.
- **Commits:** só se Matheus pedir. A mensagem é exatamente `Corrigimos alguns erros e melhoramos a experiência geral. Até breve, Matheus` (gravar num arquivo e usar `git commit -F`; conferir com `git log -1 --format=%B`). Nenhuma linha `Co-Authored-By`.
- Preservar mudanças preexistentes no diretório (Claude, Codex e Matheus trabalham nele): reler o arquivo antes de editar.
- Ao concluir: atualizar `MEMORIA_COMPARTILHADA.md` (decisões, verificações, pendências).

## Review Focus

- **Histórico antigo:** linhas de `historico_item` com `confirmando_supervisor` / `enviado_clinica` devem mostrar o rótulo antigo, nunca `undefined` nem o código cru. Teste na Task 2.
- **Data sugerida já vencida após a conversão:** o formulário "Enviar data ao QSMS" não pode pré-preencher data no passado. Teste na Task 2 (`dataPadraoEnvioQsms`).
- **Lote ASO + AVP:** os dois itens do mesmo colaborador respondidos juntos com "sugeriu" vão os dois para `previsto`. Teste na Task 1.
- **Migration rodada duas vezes** (`db:push` repetido) não pode falhar nem duplicar histórico. Teste na Task 1.
- **Conversão preserva os dados do agendamento:** `enviado_clinica` → `agendado` não apaga `data_agendada`, clínica nem `compareceu`. Teste na Task 1.

---

## File Structure

| Arquivo | Responsabilidade |
|---|---|
| `supabase/migrations/0034_reduz_etapas.sql` (novo) | conversão dos itens, `check`, transições, `fn_registrar_resposta_qsms`, `fn_mover_etapa`, remoção de `fn_supervisor_aceitou` |
| `scripts/teste-reduz-etapas.mjs` (novo) | prova a 0034 no banco (rollback) |
| `scripts/lib/migracao-pendente.mjs` | helper `aplicarReducaoEtapas(client)` |
| `lib/tipos.ts`, `lib/dominio.ts`, `lib/acoes-etapa.ts`, `lib/regras-dashboard.ts`, `lib/acompanhamento.ts` | tipos, rótulos, botões, faixa, "Mover", `dataPadraoEnvioQsms` |
| `components/…`, `app/(app)/qsms/…`, `app/api/cron/email-semanal/route.ts` | telas e ações |
| `scripts/teste-*.mjs` existentes | sondas e asserts atualizados |

---

### Task 1: Migration 0034 e seu teste

**Files:**
- Create: `supabase/migrations/0034_reduz_etapas.sql`
- Create: `scripts/teste-reduz-etapas.mjs`
- Modify: `scripts/lib/migracao-pendente.mjs`, `package.json` (script `teste:reduz-etapas`)

**Interfaces:**
- Produces: `aplicarReducaoEtapas(client): Promise<void>` em `scripts/lib/migracao-pendente.mjs`. Carrega, se pendentes e nesta ordem, `0028_acompanhamento.sql`, `0032_mover_etapa.sql` e `0034_reduz_etapas.sql`. Sondas: 0028 `select to_regprocedure('public.fn_enviar_data_qsms(uuid[],date,text)') is not null as aplicada`; 0032 a mesma sonda de `scripts/teste-mover-etapa.mjs` (`APLICADA`); 0034 `select (to_regprocedure('public.fn_supervisor_aceitou(uuid[],text)') is null) as aplicada`. Esta função é consumida pela Task 4.

- [ ] **Step 1: Escrever `scripts/teste-reduz-etapas.mjs` (falha primeiro).** Copiar o esqueleto de `scripts/teste-mover-etapa.mjs` (conexão, `begin`/`rollback`, `confere`, criação de colaborador e item, impersonação do operador). Antes de carregar a 0034, carregar 0028 e 0032 e **inserir itens nas etapas antigas** (UPDATE direto como superusuário, no padrão de `teste-acompanhamento.mjs:213`). Depois `aplicarReducaoEtapas`. Asserts, com estes nomes:
  - `converte confirmando_supervisor em previsto e mantém data_sugerida_qsms`
  - `converte enviado_clinica em agendado e preserva data_agendada, clínica e compareceu` (Review Focus 5)
  - `a conversão grava histórico com observação` (uma linha em `historico_item` por item convertido, `etapa_de` = etapa antiga)
  - `o check recusa as etapas aposentadas` (`update … set etapa = 'confirmando_supervisor'` e `'enviado_clinica'` dão `check_violation`)
  - `fn_transicao_valida recusa data_proposta → confirmando_supervisor e agendado → enviado_clinica`
  - `fn_transicao_valida aceita data_proposta → previsto`
  - `fn_supervisor_aceitou não existe mais`
  - `QSMS sugeriu: vai para previsto com data_sugerida_qsms e sem data_liberacao_proposta`
  - `QSMS sugeriu em lote ASO + AVP: os dois vão para previsto` (Review Focus 3)
  - `enviar data de novo a partir de previsto zera data_sugerida_qsms` (usa `fn_enviar_data_qsms`)
  - `fn_mover_etapa recusa os dois destinos aposentados` (mensagem `Etapa de destino inválida.`) e aceita `previsto`, `data_proposta`, `agendado`
  - `fez e apto a partir de agendado conclui` e `faltou a partir de agendado volta a previsto` (reaproveitar o setup de `teste-acompanhamento.mjs` ~L679–699)
  - `a 0034 pode rodar duas vezes` (executar o arquivo de novo dentro da transação: sem erro e sem linha de histórico nova)
  Adicionar ao `package.json`: `"teste:reduz-etapas": "node scripts/teste-reduz-etapas.mjs"`.

- [ ] **Step 2: Rodar e ver falhar.**
  Run: `npm run teste:reduz-etapas`
  Expected: falha em `aplicarReducaoEtapas` (função inexistente) ou nos asserts da 0034.

- [ ] **Step 3: Escrever `0034_reduz_etapas.sql`** com cabeçalho no estilo da 0032 (pedido de Matheus 09/12/2026, "NÃO aplicar sem autorização: `npm run db:push -- --only 0034`", depende da 0028 e da 0032). Idempotente. Conteúdo, nesta ordem:
  1. **Conversão dos itens** com `giro.observacao` e `giro.mover_manual='sim'` ligados (a transição `enviado_clinica → agendado` não está na tabela; o gatilho da 0032 aceita a variável). `confirmando_supervisor → previsto` mantém `data_sugerida_qsms` e zera `data_liberacao_proposta`; `enviado_clinica → agendado` só troca a etapa. Observações: "Etapa aposentada em 09/12/2026: …". Desligar `giro.mover_manual` ao fim.
  2. **`check`** `itens_pendencia_etapa_check` recriado sem as duas etapas (`drop constraint if exists` + `add`).
  3. **`fn_transicao_valida(p_de text, p_para text)`**: cópia da 0028 sem as linhas das duas etapas, e com `('data_proposta','previsto')` já existente mantida. Atenção às linhas `('agendado','data_solicitada')`, `('agendado','aguardando_documento')` e `('agendado','inapto_em_tratativa')`: ficam.
  4. **`fn_registrar_resposta_qsms(uuid[], text, date, time, uuid, text, text)`**: cópia da 0028; ramo `'sugeriu'` passa a `etapa = 'previsto'`, `data_sugerida_qsms = p_data_sugerida`, `data_liberacao_proposta = null`; observação "QSMS sugeriu DD/MM/AAAA. Combine com o supervisor e envie de novo." Demais ramos iguais. Mesmos `revoke`/`grant` da 0028.
  5. **`fn_mover_etapa(uuid, text, date, text)`**: cópia da 0032 com `v_agenda = ['previsto','data_proposta','agendado']`, sem os ramos de `confirmando_supervisor`/`enviado_clinica` (a validação de data futura do exame feito sai; `agendado` continua exigindo data). Mesmos `revoke`/`grant`.
  6. `drop function if exists public.fn_supervisor_aceitou(uuid[], text);`
  Funções que apenas listam as etapas aposentadas em `in (...)` (`fn_enviar_data_qsms`, `fn_confirmar_aso_conferencia`, `fn_sla_da_etapa`, `vw_itens_abertos`, `fn_registrar_resultado`, `fn_registrar_desfecho`, `fn_registrar_comparecimento`) **não são reescritas**: o `check` impede item nessas etapas, então os nomes viram letra morta inofensiva. Registrar isso no cabeçalho da migration.

- [ ] **Step 4: Implementar `aplicarReducaoEtapas`** em `scripts/lib/migracao-pendente.mjs` conforme o bloco Interfaces.

- [ ] **Step 5: Rodar e ver passar.**
  Run: `npm run teste:reduz-etapas`
  Expected: todos os `confere` em OK, termina em rollback, "resíduo" zero.

---

### Task 2: Camada de domínio em TypeScript

**Files:**
- Modify: `lib/tipos.ts` (`Etapa` L11-22), `lib/dominio.ts` (L36-63), `lib/acoes-etapa.ts`, `lib/regras-dashboard.ts` (L58-60), `lib/acompanhamento.ts` (L38-66)
- Test: `scripts/teste-acoes-etapa.mjs`, `scripts/teste-faixa.mjs`, `scripts/teste-abas-etapa.mjs`, `scripts/teste-acompanhamento-ui.mjs`

**Interfaces:**
- Produces em `lib/tipos.ts`: `Etapa` sem as duas etapas; `export type EtapaAposentada = "confirmando_supervisor" | "enviado_clinica"`; os campos `etapa_de`/`etapa_para` do tipo do histórico passam a `Etapa | EtapaAposentada`.
- Produces em `lib/dominio.ts`: `ETAPA_ROTULO: Record<Etapa | EtapaAposentada, string>` (as aposentadas só para o histórico); `ETAPA_ACAO: Record<Etapa, string>`; `previsto` = "Definir data".
- Produces em `lib/acompanhamento.ts`: `dataPadraoEnvioQsms(item: { data_sugerida_qsms: string | null }, hoje: string): string` — devolve a data sugerida se `>= hoje`, senão `""`.
- Produces em `lib/acoes-etapa.ts`: `IdAcao` sem `"supervisor_respondeu"`; `destinosDeMover("previsto")` = `["data_proposta","agendado"]`; `destinosDeMover("agendado")` = `["previsto","data_proposta"]`; `FAIXA_PARA_AGIR` com 5 entradas, nesta ordem: `previsto` "Definir data", `data_proposta` "Aguardando QSMS", `agendado` "Agendados", `inapto_em_tratativa` "Inapto", `tratativa_com_qsms` "Inapto — aguardando QSMS".

- [ ] **Step 1: Atualizar os testes (falham).**
  - `teste-acoes-etapa.mjs`: remover as linhas de `confirmando_supervisor` e `enviado_clinica` das tabelas de principal/secundárias; `assert.deepEqual(destinosDeMover("previsto"), ["data_proposta","agendado"])`; `destinosDeMover("agendado")` igual a `["previsto","data_proposta"]`; o laço L140 sem as duas.
  - `teste-faixa.mjs`: faixa com 5 entradas na ordem acima; `rotulo("previsto") === "Definir data"`; remover o assert de "Confirmar com supervisor".
  - `teste-abas-etapa.mjs`: tirar `confirmando_supervisor` de `contagens` e de `SEIS` (vira lista de 5), e o caso das "etapas antigas" fica só com `aguardando_documento`.
  - `teste-acompanhamento-ui.mjs`: trocar o caso "enviado junto vale também em confirmando_supervisor" por "enviado junto vale em data_proposta e previsto"; incluir `lib/dominio` e novos casos: `ETAPA_ROTULO.confirmando_supervisor === "Confirmando com supervisor"` e `ETAPA_ROTULO.enviado_clinica === "Exame feito — falta o ASO"` (Review Focus 1); `dataPadraoEnvioQsms({data_sugerida_qsms:"2026-12-20"}, "2026-12-09") === "2026-12-20"`, com data passada devolve `""`, com `null` devolve `""` (Review Focus 2).

- [ ] **Step 2: Rodar e ver falhar.**
  Run: `npm run teste:acoes && npm run teste:faixa && npm run teste:abas && npm run teste:acompanhamento-ui`
  Expected: FAIL nos asserts novos.

- [ ] **Step 3: Implementar** as mudanças dos blocos Interfaces e Files. Em `lib/acoes-etapa.ts`: tirar as duas etapas de `PRINCIPAL`, `SECUNDARIAS`, `MOVER_AGENDAMENTO`, e a ação `supervisor_respondeu` de `IdAcao`/`ROTULO`; `FAIXA_PARA_AGIR` com "Definir data" no lugar de "Combinar data". Em `lib/dominio.ts`: `ETAPA_ACAO.previsto` = "Combinar a data com o supervisor (por fora) e enviá-la ao QSMS"; `ETAPA_ACAO.data_proposta` acrescenta "; se o QSMS sugerir outra data, o item volta para Definir data"; textos de `DESFECHO_CONSEQUENCIA` que dizem "Volta para combinar nova data com o supervisor" passam a "Volta para Definir data". `lib/regras-dashboard.ts` e `lib/acompanhamento.ts` (`irmaoDoEnvio`, comentário L38): remover as duas etapas, mantendo `data_proposta`.

- [ ] **Step 4: Rodar e ver passar.**
  Run: os mesmos comandos do Step 2.
  Expected: PASS. (`npm run typecheck` ainda vai falhar nos componentes: é esperado até a Task 3.)

---

### Task 3: Telas, ações do servidor e e-mail semanal

**Files:**
- Modify: `components/acoes-item.tsx` (L94-L128), `components/grade-itens.tsx` (L522), `components/radar/formularios-acompanhamento.tsx` (L490-L560, L739-L801, `EnviarData`), `components/radar/botao-acao-linha.tsx` (L39, L247), `app/(app)/qsms/acoes.ts` (L482-L490, L913-L950, L1100), `app/(app)/qsms/conferencia-aso/acoes.ts` (L22), `app/api/cron/email-semanal/route.ts` (~L150), `app/(app)/supervisor/item/[id]/page.tsx` (comentário L12), `scripts/seed-teste.mjs` (L57, L222)
- Test: `npm run typecheck`, `npm run lint`

**Interfaces:**
- Consumes: `dataPadraoEnvioQsms`, `EtapaAposentada`, `destinosDeMover` (Task 2).

- [ ] **Step 1: Rodar `npm run typecheck`** e usar os erros como lista de trabalho (as duas etapas saíram do tipo `Etapa`).

- [ ] **Step 2: Remover o fluxo "resposta do supervisor".** Apagar `registrarRespostaSupervisor` e `esquemaRespostaSupervisor` (`app/(app)/qsms/acoes.ts`), `FormularioRespostaSupervisor`/`RespostaSupervisor` (`formularios-acompanhamento.tsx`) e os usos em `acoes-item.tsx` e `botao-acao-linha.tsx`. Remover o bloco do `enviado_clinica` em `acoes-item.tsx`.

- [ ] **Step 3: Ajustar listas de etapas.** `qsms/acoes.ts`: `ETAPAS_DO_RESULTADO = ["agendado", "inapto_em_tratativa", "tratativa_com_qsms"]`; a lista L1100 (validação do "Mover") sem as duas etapas e a mensagem de retorno usa o rótulo novo; comentários que citam `enviado_clinica` L482-L490 atualizados (itens antigos já convertidos). `conferencia-aso/acoes.ts`: `ETAPAS_COM_AGENDAMENTO = ["data_proposta", "agendado"]` e `previsto` se a lista original o incluir por `data_sugerida`. E-mail semanal: ajustar o texto/consulta que cita `enviado_clinica` para só `agendado`. Seed: o colaborador de `estagio: "enviado_clinica"` passa a `"agendado"` e o bloco L222 sai.

- [ ] **Step 4: Mostrar a data sugerida em "Definir data".** Em `grade-itens.tsx` a condição `item.etapa === "confirmando_supervisor" && item.data_sugerida_qsms` vira `item.etapa === "previsto" && item.data_sugerida_qsms` (mesmo texto "QSMS sugeriu {dia/mês}"). Se a ficha do item/linha do Radar tiver outro ponto que exiba essa data, seguir o mesmo padrão.

- [ ] **Step 5: Pré-preencher a data no "Enviar data ao QSMS"** com `dataPadraoEnvioQsms(item, hojeIso())` (decisão minha: se o QSMS sugeriu um dia futuro, é o valor natural; Matheus pode trocar). Formulário "Mover": `dataInicial` e `min`/`max` sem os ramos das duas etapas; o rótulo de data de L739-L741 só para `data_proposta` ("Data enviada ao QSMS") e `agendado`.

- [ ] **Step 6: Verificar.**
  Run: `npm run typecheck && npm run lint`
  Expected: sem erros. Depois `npm run build`; Expected: build concluído.

---

### Task 4: Demais testes de banco e verificação final

**Files:**
- Modify: `scripts/teste-acompanhamento.mjs`, `scripts/teste-mover-etapa.mjs`, `scripts/teste-permissoes.mjs`, `scripts/teste-semaforo.mjs`, `scripts/teste-geset.mjs`, `scripts/teste-neo-sincronizacao.mjs`, `scripts/teste-tipo-exame.mjs` (se citar as etapas)
- Modify: `MEMORIA_COMPARTILHADA.md`

**Interfaces:**
- Consumes: `aplicarReducaoEtapas(client)` (Task 1).

- [ ] **Step 1: Trocar a sonda da 0028** nos cinco scripts que usam `select public.fn_transicao_valida('data_proposta','confirmando_supervisor') as aplicada` (acompanhamento L152, geset L138, neo-sincronizacao L172, permissoes L415, semaforo L85): essa sonda passaria a dar falso depois da 0034 e recarregaria a 0028 em cima dela. Usar a sonda de `to_regprocedure('public.fn_enviar_data_qsms(uuid[],date,text)')` do bloco Interfaces da Task 1. Nos scripts que dependem do fluxo novo, chamar `aplicarReducaoEtapas(client)` logo após carregar a 0028.

- [ ] **Step 2: Reescrever os asserts que usam as etapas aposentadas.**
  - `teste-acompanhamento.mjs` (L152-257, 324-327, 418, 486-514, 679-699, 729, 781-808, 835-838, 898, 1003, 1216): remover os casos do supervisor aceitar/recusar e do SLA de `confirmando_supervisor`; "QSMS sugeriu" passa a esperar `previsto` com `data_sugerida_qsms`; "fez e apto / faltou" partem de `agendado`; a lista de etapas da L898 sem as duas.
  - `teste-mover-etapa.mjs` (L101-146): destinos válidos só `previsto`/`data_proposta`/`agendado`; recusar os dois aposentados; remover `fn_supervisor_aceitou` (L133).
  - `teste-permissoes.mjs` (L758-L849, L977, L1284-L1294): casos de `enviado_clinica` passam a `agendado`.
  - Demais (`semaforo`, `geset`, `neo-sincronizacao`): só a sonda.

- [ ] **Step 3: Rodar a bateria.**
  Run: `npm run teste:reduz-etapas && npm run teste:acompanhamento && npm run teste:mover-etapa && npm run teste:permissoes && npm run teste:semaforo && npm run teste:geset && npm run teste:neo-sync && npm run teste:avp && npm run teste:conferencia-radar && npm run teste:excluir-exame && npm run teste:tipo-exame && npm run teste:acoes && npm run teste:faixa && npm run teste:abas && npm run teste:acompanhamento-ui`
  Expected: todos passam, nenhum deixa resíduo no banco. Se um teste de banco falhar por razão alheia à 0034 (por exemplo dados do banco real), reportar sem mascarar.

- [ ] **Step 4: Contagem para a decisão de Matheus.** Rodar uma consulta **somente leitura** (`select etapa, count(*) from itens_pendencia group by etapa`) com o cliente de `scripts/lib/supabase.mjs`/`env.mjs`, sem gravar nada, e anotar quantos itens existem em `confirmando_supervisor`, `enviado_clinica`, `data_solicitada` e `aguardando_documento`. Não colar dados pessoais no relatório.

- [ ] **Step 5: Memória compartilhada.** Em `MEMORIA_COMPARTILHADA.md`: decisão de 09/12/2026 (etapas reduzidas, "Definir data", sugerida volta a `previsto`), lista dos testes rodados e resultado, pendência "0034 não aplicada; contagem por etapa: …; aguardando autorização para `npm run db:push -- --only 0034`; decidir se `data_solicitada` e `aguardando_documento` saem também".

- [ ] **Step 6: Verificação final.**
  Run: `npm run typecheck && npm run lint && npm run build`
  Expected: sem erros. Reportar a Matheus o que passou, o que não pôde ser verificado e a contagem do Step 4.
