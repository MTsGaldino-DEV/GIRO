# GIRO como sistema de acompanhamento (sem o QSMS no sistema) — design

Data: 02/12/2026 · Decisões de Matheus em conversa com o Claude (01–02/12/2026).

## 1. Intenção

O QSMS deixa de usar o GIRO. Ele continua agendando os exames e lançando no
GESET, mas **fora do sistema**, falando por e-mail. Todo o processo passa a ser
conduzido por **uma operadora (Adriana)**, que conversa com os supervisores por
fora, envia as datas ao QSMS por e-mail, registra as respostas e corre atrás dos
documentos. O GIRO vira o **painel de acompanhamento** dela: onde cada
colaborador está no processo, há quanto tempo está parado e o que falta.

Os supervisores continuam abrindo o GIRO para acompanhar a própria equipe.

## 2. Objetivos, não objetivos, antiobjetivos

**Objetivos**
- Fluxo de etapas que reflete o processo real: operadora ↔ supervisor (por
  fora) ↔ QSMS (por e-mail).
- Botões que abrem um e-mail pronto ao QSMS, um por colaborador.
- Mostrar em cada item há quanto tempo está parado e destacar o que passou do
  prazo.
- ASO e AVP andam juntos quando os dois estão na janela de 90 dias.
- Itens em andamento convertidos para as etapas novas sem perder histórico.

**Não objetivos (desta entrega)**
- Novo e-mail semanal para supervisores com a situação da equipe — Matheus
  quer desenvolver melhor; fica para a etapa seguinte. Nesta entrega o digest do
  QSMS deixa de ser enviado (não há mais QSMS no sistema).
- Envio automático de e-mail pela conta Microsoft 365 da Adriana.
- Integração com o GESET.
- Integração com a CENTRAL-NEO além do que já existe.

**Antiobjetivos (falharia mesmo funcionando)**
- O GIRO continuar sugerindo que alguém do QSMS precisa agir no sistema
  (rótulos, filas, "vez de", e-mails ao QSMS pelo Resend).
- Perder o rastro do vaivém de datas (quem recusou, quando).
- Fechar ciclo sem ASO apto anexado (regra de 0021 continua).
- Usar cores do semáforo fora da situação de conformidade
  (`docs/identidade-visual.md`).

## 3. Restrições

- Banco é um só (produção). Migration nova = **0028**; aplicar só com
  `npm run db:push -- --only 0028`, com autorização de Matheus. Nunca `db:push`
  sem `--only`.
- Máquina de estados no Postgres (`fn_transicao_valida`, `fn_sla_da_etapa`,
  trigger `fn_item_antes_de_mudar`, `historico_item`). Mudanças de etapa só por
  RPCs `SECURITY DEFINER`; operador não escreve `etapa` direto (0021).
- Permissões de 0016/0021/0022 ficam como estão para o papel operador.
- Sem CPF/RG em commits; mensagem de commit conforme regra global.
- Testes de banco com rollback e sem resíduo (`teste:permissoes`,
  `teste:semaforo`, `teste:geset`, mais os novos).

## 4. Abordagens consideradas

| | Abordagem | Troca |
|---|---|---|
| **A (escolhida)** | Adaptar a máquina de estados atual: remapear etapas, criar "Confirmando com supervisor", acabar com o "dono", rodadas de datas no `historico_item`. | Menor trabalho; aproveita Radar, ficha, auditoria e testes. Rodadas ficam no histórico (contar rodadas exige ler o histórico). |
| B | Tabela nova `agendamentos` agrupando ASO+AVP e guardando cada rodada. | Dados mais limpos e relatórios fáceis, mas reescreve boa parte do Radar e da ficha. |
| C (descartada) | Só trocar rótulos das telas. | O banco continuaria com dono QSMS e sem lugar para a contraproposta. |

Matheus escolheu **A** (02/12/2026).

## 5. Papéis e permissões

- **Decidido:** a Adriana e os supervisores têm **a mesma permissão** (papel
  operador atual). Na prática os supervisores só acompanham; o sistema não os
  bloqueia e o histórico registra quem fez.
- **Decidido:** o papel QSMS sai do uso. Contas `qsms` existentes são
  desativadas. Matheus segue `admin`.
- **Call do Claude:** a Adriana entra com papel `supervisor` (o que tem a
  permissão de operador) — não se cria papel novo. Entrada (`rotaInicial`) de
  todos os operadores: Radar. Admin: Dashboard (como hoje).
- **Call do Claude:** onde o banco hoje exige `fn_e_qsms()` para algo que a
  operadora precisa fazer (ver §9), a checagem passa a `fn_e_operador()`. O
  que é administrativo (perfis, supervisores, catálogo de tipos) fica com o
  admin.
- Filtro "Minha equipe / Todos" do Radar, Dashboard e Colaboradores continua.
  Para a Adriana o padrão é "Todos"; para quem tem equipe vinculada, "Minha
  equipe" (como hoje). Aviso: em produção nenhum colaborador está ligado a
  supervisor; vincular na tela Supervisores antes do uso pelos supervisores.

## 6. Fluxo novo

### 6.1 Etapas

| Etapa (código) | Rótulo na tela | O que se espera | Prazo (SLA) |
|---|---|---|---|
| `previsto` | Combinar data com supervisor | Adriana fala com o supervisor e envia a data ao QSMS | 7 dias (como hoje) |
| `data_proposta` | Aguardando QSMS | QSMS responder se pode naquele dia | **3 dias úteis** |
| `confirmando_supervisor` (nova) | Confirmando com supervisor | QSMS sugeriu outra data; Adriana confere com o supervisor | 3 dias úteis (call do Claude) |
| `agendado` | Agendado | Exame no dia marcado; depois, resultado com ASO | até o fim do dia agendado (como hoje) |
| `enviado_clinica` | Exame feito — falta o ASO (itens antigos) | Registrar resultado | como hoje |
| `aguardando_documento` | Aguardando documento (itens antigos) | Anexar ASO e concluir | como hoje |
| `inapto_em_tratativa` | Inapto — em tratativa | Adriana resolve as pendências clínicas | sem prazo (como hoje) |
| `tratativa_com_qsms` (nova) | Inapto — aguardando QSMS | QSMS avaliar a tratativa enviada | 3 dias úteis (call do Claude) |
| `concluido` | Finalizado | — | — |
| `cancelado` | Cancelado | — | — |

`data_solicitada` deixa de ser usada (ver conversão, §8). Os códigos antigos
são mantidos para não quebrar histórico, views e testes; só os rótulos mudam.

"Dias úteis": segunda a sexta, sem feriados (call do Claude; feriados ficam
fora desta entrega).

### 6.2 Transições e ações

1. **Enviar data ao QSMS** — `previsto` → `data_proposta`. A Adriana informa a
   data em que o colaborador pode ser liberado (`data_liberacao_proposta`). O
   GIRO abre o e-mail pronto (§7) e grava no histórico "Data X enviada ao QSMS".
2. **Registrar resposta do QSMS** (em `data_proposta`), três saídas:
   - **QSMS aceitou a data** → `agendado`, `data_agendada` = data enviada
     (hora/clínica opcionais, como hoje).
   - **QSMS sugeriu outra data** → `confirmando_supervisor`, guardando a data
     sugerida (histórico: "QSMS sugeriu Y").
   - **QSMS não tem data** → `previsto` (volta a combinar com supervisor).
3. **Em `confirmando_supervisor`:**
   - **Supervisor aceitou** → `agendado` com a data sugerida pelo QSMS. Sem
     e-mail de confirmação (decisão de Matheus: só registra no GIRO).
   - **Supervisor recusou** → a Adriana informa uma nova data e envia ao QSMS:
     `confirmando_supervisor` → `data_proposta`, com novo e-mail pronto.
4. **Em `agendado` — Registrar resultado** (formulário atual, `registrarResultado`):
   - **Fez e apto** (ASO obrigatório) → `concluido`; entra na fila do GESET.
   - **Faltou / foi mas não fez tudo / precisa de retorno** → `previsto`
     (volta a combinar data). **Mudança:** hoje volta para `data_solicitada`.
   - **Fez e inapto** → `inapto_em_tratativa`.
5. **Em `inapto_em_tratativa`:**
   - **Registrar andamento**: anotação livre com data no histórico (sem mudar
     etapa).
   - **Enviar ao QSMS** → `tratativa_com_qsms`, com e-mail pronto (§7).
   - **Registrar resultado apto** (ASO apto anexado) → `concluido`.
   - Cancelar (como hoje).
6. **Em `tratativa_com_qsms`:**
   - **QSMS pediu mais** → `inapto_em_tratativa`.
   - **Registrar resultado apto** (ASO anexado) → `concluido`.
7. **Cancelar** e **devolver** existentes continuam onde fizerem sentido; a
   ação "Informar os dados ao supervisor" (comunicação CEMIG) sai do menu, pois
   a conversa com o supervisor é por fora (call do Claude; o campo
   `comunicado_cemig_em` fica no banco).

Cada transição grava no `historico_item` a data enviada/devolvida e quem
registrou, de modo que a ficha mostre todas as rodadas.

### 6.3 ASO e AVP juntos

- **Decidido:** ao **Enviar data ao QSMS** de um colaborador cujo outro
  requisito (ASO ↔ AVP) também tem item aberto em `previsto` **e** está na
  janela de 90 dias, o GIRO oferece incluir os dois (caixa marcada por padrão).
  Um único e-mail cita os dois exames.
- Com os dois incluídos, as ações das etapas 1–3 aplicam-se aos dois itens na
  mesma chamada (RPC recebe a lista de itens; tudo ou nada).
- No **Registrar resultado**, cada item recebe o próprio desfecho e documento
  (pode ser o mesmo arquivo se a clínica emitiu um só). Se a AVP ficar para
  outro dia, a Adriana registra o desfecho só do ASO e a AVP segue sozinha.
- **Call do Claude:** o agrupamento não é guardado em tabela; a ficha mostra
  "agendado junto com AVP" porque as datas e o histórico coincidem. Se isso se
  mostrar insuficiente, a abordagem B fica como evolução.

### 6.4 Conferência de ASO do OneDrive fecha o agendamento

Hoje `fn_confirmar_aso_conferencia` (0027) só reposiciona o vencimento do item
aberto. **Decidido:** quando a Adriana confirma na conferência um ASO **apto**
com data mais nova que o último, o item aberto daquele requisito é
**concluído** (com o evento criado e o documento), em qualquer etapa aberta,
entrando na fila do GESET — sem registrar duas vezes. Inapto confirmado na
conferência leva o item a `inapto_em_tratativa` (call do Claude).

Calls do Claude sobre a conferência:
- As transições "qualquer etapa aberta → `concluido`" e "`previsto`,
  `data_proposta`, `confirmando_supervisor`, `agendado` →
  `inapto_em_tratativa`" entram em `fn_transicao_valida` (sem flag de sessão).
  Todas as RPCs que levam a `concluido` continuam exigindo ASO apto anexado
  (0021), então abrir a transição não abre atalho sem documento.
- Fecha só o item do requisito conferido. O irmão ASO/AVP segue o próprio
  caminho.
- Se o item estava em `data_proposta`, `confirmando_supervisor` ou `agendado`,
  a tela da conferência avisa "Havia agendamento em andamento com o QSMS" e
  oferece o e-mail pronto **Avisar QSMS** (cancelar o agendamento). O aviso não
  trava a confirmação.

### 6.5 GESET

A fila "Falta lançar no GESET" continua. Cada linha ganha **Cobrar QSMS**: abre
e-mail pronto (um por colaborador, listando ASO e/ou AVP pendentes dele, com a
data do documento) e grava a data da última cobrança. **Lançado no GESET**
continua marcado pela Adriana quando o QSMS confirma (`fn_marcar_geset`).
A fila mostra dias desde a conclusão e data da última cobrança.

## 7. E-mails prontos ao QSMS

- **Decidido:** o botão abre a mensagem montada no Outlook de quem clicou
  (link `mailto:` com destinatário, assunto e corpo); a pessoa confere e envia.
  Nada sai pelo Resend.
- **Decidido:** um único destinatário, **configurável** pelo admin numa tela
  (Administração → Configurações). Campo opcional de cópia.
- O registro no GIRO (mudança de etapa) acontece **no clique de confirmar do
  formulário**, e o e-mail abre em seguida. Call do Claude: não dá para saber
  se o e-mail foi de fato enviado; o texto do botão deixa claro ("Registrar e
  abrir e-mail").
- Modelos (corpo em texto simples, sem CPF):
  - **Data ao QSMS:** nome, matrícula, cargo, polo/local, exame(s) (ASO
    periódico e/ou AVP), data disponível. Assunto: "Agendamento ASO — Nome —
    dd/mm".
  - **Tratativa ao QSMS:** nome, matrícula, o que foi resolvido (texto da
    Adriana).
  - **Cobrança GESET:** nome, matrícula, exame(s) e data do documento.
- **Decidido:** a Adriana usa o **Outlook desktop**, então `mailto:` basta.
  Corpo codificado com `encodeURIComponent` (acentos e quebras de linha
  `%0D%0A`). Cuidado com o limite prático de tamanho (~2.000 caracteres):
  corpo curto. Call do Claude: um botão discreto "Copiar texto" fica como
  reserva caso o `mailto:` não abra em algum computador.
- Modelo extra: **Avisar QSMS** (cancelar agendamento, §6.4).

## 8. Conversão dos itens em andamento

**Decidido:** converter para a etapa equivalente.

| Hoje | Vira |
|---|---|
| `previsto` | `previsto` (Combinar data com supervisor) |
| `data_solicitada` | `previsto` |
| `data_proposta` | `previsto`, com `data_liberacao_proposta` mantida (call do Claude, abaixo) |
| `agendado`, `enviado_clinica`, `aguardando_documento`, `inapto_em_tratativa` | ficam |

**Call do Claude:** `data_proposta` antigo vai para `previsto` porque, no
fluxo antigo, a data foi informada dentro do sistema e nenhum e-mail saiu ao
QSMS; mantê-lo em "Aguardando QSMS" faria a Adriana esperar resposta de um
e-mail que nunca existiu. A data já informada fica pré-preenchida no "Enviar
data ao QSMS". Pela mesma razão, "Aguardando QSMS" ganha a ação **Reenviar
e-mail ao QSMS** (abre o mesmo e-mail, registra no histórico, não muda a
etapa nem o "Parado há").

**Call do Claude:** a conversão preserva o `etapa_desde` original dos itens
(o "Parado há" não zera no dia da virada); a 0028 restaura o valor depois do
update que dispara o trigger.

A conversão grava linha no histórico ("conversão para o fluxo de
acompanhamento") e é feita na 0028, com contagem antes/depois no relatório.

## 8b. Virada

**Decidido (Matheus, 02/12/2026):** tudo junto, num dia combinado e num
horário sem uso: aplicar a 0028, publicar o app novo (`git push` → Vercel),
desativar as contas `qsms` e confirmar que o cron do digest não envia nada.
A 0028 não precisa ser compatível com a tela antiga. Antes da virada: backup
do banco (Matheus) e vínculo dos supervisores às equipes, se for usar o filtro
"Minha equipe".

## 9. Banco (0028)

- `fn_transicao_valida`: adicionar `data_proposta→confirmando_supervisor`,
  `confirmando_supervisor→agendado`, `confirmando_supervisor→data_proposta`,
  `confirmando_supervisor→previsto`, `agendado→previsto`,
  `enviado_clinica→previsto`, `inapto_em_tratativa→tratativa_com_qsms`,
  `tratativa_com_qsms→inapto_em_tratativa`, `inapto_em_tratativa→concluido`,
  `tratativa_com_qsms→concluido`, `data_solicitada→previsto`, cancelamentos
  das etapas novas. Manter as existentes (histórico e itens antigos).
- `fn_sla_da_etapa`: SLA em dias úteis para `data_proposta`,
  `confirmando_supervisor`, `tratativa_com_qsms`.
- Check/enum de `etapa`, se houver, aceita os dois códigos novos.
- RPCs novas (ou adaptadas), todas `fn_e_operador()`, com trava de linha:
  enviar data ao QSMS (lista de itens), registrar resposta do QSMS, confirmar
  com supervisor, registrar andamento da tratativa, enviar tratativa ao QSMS,
  concluir a partir do inapto com ASO, registrar cobrança GESET.
- `fn_registrar_desfecho`: faltou/incompleto/retorno vão para `previsto`.
- `fn_confirmar_aso_conferencia`: conclui o item aberto (§6.4).
- Liberar a `fn_e_operador()` o que a operadora usa e hoje é só QSMS:
  `fn_marcar_geset`, conferência de ASO, e o que mais a implementação achar
  (listar no relatório da tarefa).
- `vw_itens_abertos`: coluna `dono` passa a `'operador'` para etapas abertas
  (ou é removida do app); `dias_parados` passa a considerar dias úteis? —
  **call do Claude:** `dias_parados` continua em dias corridos (é o "Parado há"
  da tela); só o SLA usa dias úteis.
- Tabela de configuração simples (`configuracoes`: chave, valor) com
  `email_qsms` e `email_qsms_copia`; leitura por operador, escrita só admin.
- Desativar perfis `qsms` (update `ativo=false`) — **somente com autorização
  de Matheus na hora de aplicar**, listando quem será desativado.
- Rollback da 0028 guardado fora do repo.

## 10. Telas

- **Rótulos/menus:** nada mais diz "QSMS" como usuário do sistema; QSMS aparece
  só como destinatário ("Aguardando QSMS", "Enviar ao QSMS", "Cobrar QSMS").
  Rotas `/qsms/...` podem continuar (internas); call do Claude: não renomear
  rotas nesta entrega.
- **Radar:** coluna **"Parado há"** (decisão de Matheus, revoga a de 10/11) com
  destaque quando passa do SLA (sem usar cores do semáforo; usar o estilo de
  alerta de processo existente). Botão principal por etapa conforme §6.2.
  Faixa "Para você agir" passa a agrupar por espera: combinar com supervisor,
  aguardando QSMS (atrasados), confirmando com supervisor, exame feito sem
  ASO, inapto, falta lançar no GESET.
- **Ficha do item/colaborador:** linha do tempo com as rodadas de datas.
- **Alerta "Exame feito? Falta o ASO":** item `agendado` com data já passada
  aparece destacado no Radar e na faixa, contando dias desde o exame.
- **Dashboard:** bloco "Pendências por responsável" **sai** sem substituto
  (decisão de Matheus). Cartões "por etapa" usam os rótulos novos.
- **Administração → Configurações:** e-mail do QSMS e cópia.

## 11. E-mail semanal

Nesta entrega: o digest para `qsms/admin` e os digests por responsável deixam
de ser enviados (o cron passa a não ter destinatários), sem apagar o código.
O novo e-mail semanal aos supervisores será desenhado depois.

## 12. Verificação esperada

- Testes de banco novos (rollback, sem resíduo) cobrindo cada transição do
  §6.2, ASO+AVP juntos (tudo ou nada), conferência concluindo item, SLA em
  dias úteis, configuração só admin escreve, conversão do §8.
- `teste:permissoes`, `teste:semaforo`, `teste:geset` continuam passando
  (ajustar casos que dependiam de `data_solicitada`).
- Testes puros dos módulos de tela atingidos; typecheck; build (em worktree se
  o `next dev` estiver no ar); e2e existentes.
- Verificação no navegador do fluxo completo com um colaborador de teste.

## 13. Deixado para quem implementar

- Nome exato das RPCs e assinatura; reaproveitar `fn_propor_data`,
  `fn_agendar`, `fn_devolver_ao_supervisor` onde couber.
- Texto final dos e-mails e das mensagens de erro (português claro).
- Como a faixa "Para você agir" lida com muitas linhas.

## 14. Calls do Claude a conferir por Matheus

1. Adriana com papel `supervisor` (sem papel novo).
2. SLA de 3 dias úteis também para "Confirmando com supervisor" e
   "Inapto — aguardando QSMS".
3. Dias úteis sem feriados.
4. "Informar os dados ao supervisor" sai do menu.
5. Inapto confirmado na conferência leva o item a "Inapto — em tratativa".
6. Rotas `/qsms/...` não são renomeadas agora.
7. Digest semanal atual para de enviar até o novo ser desenhado.
8. Agrupamento ASO+AVP sem tabela própria.
9. "Aguardando QSMS" antigo (`data_proposta`) volta para "Combinar data" na
   conversão, com a data pré-preenchida; ação "Reenviar e-mail ao QSMS".
10. "Parado há" preserva o tempo original dos itens convertidos.
11. Conferência: transições para `concluido`/inapto abertas a partir de
    qualquer etapa aberta; fecha só o requisito conferido; aviso "Avisar
    QSMS" quando havia agendamento em andamento.
12. Botão "Copiar texto" de reserva ao lado do e-mail.
