# 05 — Case editorial: GIRO

Texto pronto para adaptação ao site pessoal. Cada seção traz o texto de publicação, a recomendação visual e a evidência no projeto. O texto é a versão publicável: não cita empresas nem sistemas de terceiros e não depende de métricas. Usos reais e números não verificados ficam de fora.

---

## 01 — Hero / abertura

**Projeto:** GIRO
**Categoria:** Produto digital · Aplicação web interna · Gestão de saúde ocupacional

**Headline**
Cada ASO com dono, prazo e caminho até o fim.

**Subheadline**
Um sistema que transforma o vencimento de cada exame ocupacional em uma tarefa com responsável, e mostra a qualquer hora quem não pode trabalhar amanhã.

**Descrição resumida**
O GIRO controla o ASO periódico e a avaliação psicossocial dos colaboradores de uma unidade de campo. Substitui o controle em planilhas por um fluxo com etapas, donos e prazos, e entrega a QSMS e supervisores uma fila de trabalho única, com semáforo de conformidade, documentos anexados e histórico de cada decisão. Concepção, identidade visual, interface, banco de dados, integrações, automações e publicação em produção foram desenvolvidos de ponta a ponta.

**Tags de especialidade:** Estratégia de produto · UX/UI · Design system · Next.js · PostgreSQL com RLS · Máquina de estados · Integração entre sistemas · Automação

**Imagem principal recomendada:** o Radar em desktop, com a aba "Todos" aberta, a primeira linha com um status "Sem registro" (fundo grafite) e as seguintes em vencido, crítico e regular, mostrando o semáforo inteiro numa só tela; a sidebar escura recolhida à esquerda. Dados de uma base fictícia (ver `07-visual-assets-plan.md`).

---

## 02 — Visão geral

O GIRO é a ferramenta que a equipe de QSMS e os supervisores de campo de uma unidade operacional usam para manter em dia o ASO (Atestado de Saúde Ocupacional) e a avaliação psicossocial de cada colaborador.

**Para quem foi desenvolvido.** Três perfis com responsabilidades distintas: o QSMS, que organiza a fila e acompanha o documento; o supervisor, que libera o colaborador para o exame e registra o resultado; e o administrador, que cuida de acessos e da qualidade do cadastro.

**Objetivo.** Garantir que nenhum colaborador de campo atue com exame vencido, antecipando cada vencimento e levando cada pendência até o documento apto anexado.

**O que permite fazer.** Ver, num painel, quem está regular, em risco ou vencido; abrir cada pendência e saber quem precisa agir; agendar, registrar o resultado e anexar o ASO no mesmo fluxo; consultar o histórico completo de cada colaborador; receber um resumo semanal por e-mail.

**O trabalho desenvolvido.** O produto reúne desenho de processo, modelagem de dados, regras de negócio executadas no banco, uma interface com identidade própria, integração com o cadastro corporativo e rotinas automáticas. Em ordem de grandeza, são cerca de 19 mil linhas de TypeScript, 5,8 mil de SQL em 25 migrations e 77 commits entre agosto e novembro de 2026.

*Evidência:* `README.md`, `package.json`, `supabase/migrations/`, Git. *Recomendação visual:* composição simples com o símbolo da marca e três cartões de papel (QSMS, Supervisor, Admin), cada um com o nome do menu que o papel enxerga.

---

## 03 — O problema

**Contexto.** Quem trabalha em campo precisa de ASO válido. A validade é renovada a cada 12 meses e depende de várias pessoas: quem controla os vencimentos, quem libera o colaborador da escala, a clínica e o documento final.

**A dor central.** O controle vivia em planilhas de Excel, sem organização comum e sem nenhuma medição do processo. Cada ASO a vencer era uma linha, não uma tarefa: sem dono registrado, sem prazo, sem um lugar único para ver o que estava parado e com quem. O e-mail servia de aviso, mas acabava funcionando como o registro do que tinha sido combinado.

**O ponto cego.** Quem nunca teve uma data registrada simplesmente não aparecia. Um controle que só enxerga o que já foi lançado não vê quem está sem nenhum ASO, e, sem medição, ninguém sabia dizer quanto tempo cada etapa levava nem onde os processos paravam.

**Consequências.** Um exame vencido tira o colaborador de campo. Se ninguém percebe a tempo, a descoberta acontece no dia em que a equipe precisaria sair. E, sem histórico confiável, cada exceção vira uma investigação.

**A oportunidade.** Transformar cada vencimento futuro em uma tarefa com responsável e prazo, visível para todos; fazer o sistema, e não a disciplina individual, garantir que a regra seja cumprida; e passar a medir o processo, já que cada transição agora deixa registro.

*Recomendação visual:* nenhuma tela; uma composição tipográfica com "ASO a vencer" como linha de e-mail e, ao lado, a mesma informação como linha de tarefa do Radar. Não usar e-mails reais.

---

## 04 — O desafio

**Desafio de negócio.** Fazer um fluxo com várias pessoas funcionar sem depender de disciplina. Cada etapa tem um dono diferente (QSMS ou supervisor), e a regra que mais importa é contraintuitiva: comparecer ao exame não regulariza ninguém. Só o documento com resultado apto regulariza.

**Desafio operacional.** O supervisor acessa pelo celular, em campo, às vezes de luva. A fila precisa ser legível de relance e operável com um toque. E a base real de colaboradores veio de planilhas e de pastas de documentos escaneados, que precisaram ser conciliadas por matrícula, sem expor dado pessoal.

**Desafio visual.** Uma tela de gestão de conformidade vive de cor, mas a cor precisa significar uma coisa só. Se o botão "Salvar" fosse verde, o verde deixaria de querer dizer "colaborador regular". O sistema de design nasceu desse limite.

**Desafio técnico.** Garantir que as regras valessem mesmo fora da aplicação: transições legais, prazo por etapa e trilha de auditoria precisavam resistir a um ajuste manual direto no banco. Em paralelo, as permissões evoluíram da visão por equipe para a operação compartilhada de toda a unidade, exigindo endurecer o banco e testar as permissões de cada papel. E o cadastro de colaboradores passou a vir de outro sistema, sem permitir que uma divergência fosse corrigida em silêncio.

*Evidência:* `supabase/migrations/0002`, `0016`, `0021`, `0023`, `0024`; `docs/identidade-visual.md`; scripts de importação em `scripts/`.

---

## 05 — A solução

O GIRO organiza o trabalho em torno de uma ideia: cada vencimento é uma tarefa com dono.

1. **O sistema enxerga todos.** Uma visão do banco cruza todos os colaboradores com todos os tipos de exame. Quem nunca teve registro aparece como "sem registro", com o mesmo peso visual de vencido.
2. **O vencimento vira pendência.** Uma rotina diária abre a tarefa quando faltam até 90 dias, ou quando não há data.
3. **A pendência anda por etapas, cada uma com dono e prazo:** Pendente (QSMS), Data solicitada (supervisão), Data proposta (QSMS), Agendado (supervisão), com desfechos possíveis: fez e apto, fez e inapto, faltou, incompleto, retorno necessário.
4. **O ciclo só fecha com o documento.** O resultado "fez e apto" exige o ASO anexado, e o novo prazo de 12 meses parte da data do exame lida no documento.
5. **Tudo deixa rastro.** Cada transição grava quem agiu e em nome de quem, por trigger no banco.
6. **O sistema avisa.** Um resumo semanal por supervisor e um resumo interno para o QSMS substituem a caça manual no e-mail.

A abordagem conecta o problema à implementação em linha reta: o ponto cego virou uma junção no banco, a falta de dono virou uma coluna de responsável por etapa, e a disciplina virou regra executada pelo Postgres.

*Evidência:* `vw_status_colaborador`, `fn_gerar_itens_pendentes`, `fn_registrar_resultado`, `trg_item_historico`, `lib/dominio.ts`. *Recomendação visual:* o diagrama de `assets/diagrams/maquina-de-estados.md`, redesenhado com a paleta do GIRO (setas em grafite, etapas em cartões brancos; sem usar as cores do semáforo nas etapas).

---

## 06 — Experiência do usuário

**Jornadas principais**

- *QSMS:* entra no Dashboard, vê os números de urgência, abre o Radar, trabalha a aba da etapa que está na sua vez e, ao concluir, registra que o ASO foi lançado no sistema corporativo de registro.
- *Supervisor:* entra no Radar já filtrado na própria equipe, vê as pendências que dependem dele, informa a data de liberação e, depois do exame, registra o resultado com o ASO anexado.
- *Admin:* resolve as lacunas de cadastro numa fila única (Tratamento) e gere acessos.

**Navegação e arquitetura de informação.** A sidebar separa Operação (Dashboard, Radar, Colaboradores) de Gestão (Cadastros e Administração), e mostra apenas o que o papel precisa. Nasce recolhida em trilho de ícones para dar espaço às tabelas. Um anel de "Em dia" no cartão do usuário traz a saúde da base para qualquer tela.

**Soluções de usabilidade com evidência no código**

- *A sua vez de agir:* nas abas de etapa, o ponto petróleo marca onde a bola está com quem está logado; só a etiqueta do responsável e o botão da linha ganham destaque. A linha não é pintada, para não competir com o semáforo.
- *Ordem de trabalho certa:* a fila abre com os sem registro, depois os vencidos há mais tempo, e segue até quem vence mais tarde.
- *Alerta que age:* na aba Agendado, a coluna "Agendado para" mostra data, hora e quantos dias faltam; o exame de amanhã acende a linha para o supervisor mandar o colaborador à clínica.
- *Tudo clicável:* cada número do Dashboard abre a lista de quem está nele.
- *Perfil em janela:* a ficha do colaborador abre sobre a lista, com abas, sem perder o contexto.
- *Menos texto:* explicações ficam em dicas (ⓘ); cada título leva no máximo uma frase.
- *Feito para o campo:* alvos de pelo menos 42 px, foco visível por teclado, `prefers-reduced-motion` respeitado, números tabulares.

*Recomendação visual:* três telas em sequência (Dashboard, Radar, perfil em janela) e um recorte da aba Agendado com a linha de "Amanhã".

---

## 07 — Identidade visual

A identidade do GIRO nasceu de uma restrição funcional, não de uma preferência estética: **a cor é informação**. Verde, âmbar, coral e vermelho existem apenas para o semáforo de conformidade. Tudo o mais (ações, navegação, destaques) vive em petróleo e grafite sobre um cinza frio.

- **Símbolo:** doze traços radiais em petróleo, envolvidos por um arco grafite com ponta de seta: o giro e o ciclo. Variações para fundo claro e escuro, versão monocromática e uma versão reduzida a sete traços para tamanhos pequenos.
- **Cores:** petróleo `#0E7C74`, grafite `#1E2226`, fundo frio `#E4E7EA`, superfícies brancas e uma sidebar em verde petróleo profundo `#132523`.
- **Tipografia:** IBM Plex Sans em 400, 500 e 600; peso máximo reservado ao título da página, porque 700 "pesa demais numa tela de tabela densa".
- **Sistema:** tokens centralizados, raios de 6 a 18 px, sombras tingidas de petróleo (e não de preto) em duas camadas, uma única curva de animação para a interface toda.
- **Decisões que ficaram escritas no código:** o botão "Excluir" não é vermelho; o hover das linhas não preenche de petróleo para não matar o contraste do semáforo; a sidebar usa um escuro diferente do preto do status "vencido".

*Evidência:* `app/globals.css`, `docs/identidade-visual.md`, `public/*.svg`. *Recomendação visual:* prancha de marca com símbolo, assinatura, paleta e tipografia; ao lado, o selo de status em seis estados.

---

## 08 — Principais funcionalidades

### 1. Máquina de estados com dono, prazo e trilha
- **Problema que resolve:** pendências sem responsável e sem histórico.
- **Como funciona:** nove etapas, cada uma com dono e prazo calculado pelo banco; transições ilegais são rejeitadas; cada mudança grava quem agiu e em nome de quem.
- **Benefício:** qualquer pessoa vê onde está a bola, e a regra vale mesmo para uma alteração manual.
- **Evidência:** `supabase/migrations/0002_maquina_estados.sql`, `0011`, `0012`, `0018`, `0025`; `lib/dominio.ts`.
- **Tela ideal:** ficha do item (`/qsms/item/[id]`) com a trilha de etapas e a linha do tempo.

### 2. Radar de pendências
- **Problema que resolve:** saber o que fazer agora, em que ordem.
- **Como funciona:** abas por etapa com contagem, filtros em pílula, alternância Minha equipe/Todos, ação principal por etapa e ordenação por urgência (sem registro, vencidos há mais tempo, depois os próximos).
- **Benefício:** cada papel trabalha a própria fila sem procurar.
- **Evidência:** `app/(app)/radar/`, `components/grade-itens.tsx`, `components/radar/`, `lib/consulta-itens.ts`.
- **Tela ideal:** `/radar` com a aba da etapa "Agendado" aberta.

### 3. Semáforo de conformidade e Dashboard clicável
- **Problema que resolve:** enxergar o risco da unidade de relance, inclusive de quem não tem registro.
- **Como funciona:** seis estados calculados por uma visão que cruza colaboradores e requisitos; cartões de semáforo, cartões de processo, pendências por responsável, 20 mais próximos de vencer e métricas; tudo abre a lista de quem está no número.
- **Benefício:** uma resposta à pergunta "quem não pode trabalhar amanhã?".
- **Evidência:** `supabase/migrations/0003`, `0012`, `0017`; `app/(app)/dashboard/`, `components/dashboard/`.
- **Tela ideal:** `/dashboard` com a lista de detalhe aberta no fim da página.

### 4. Perfil do colaborador com documentos e auditoria
- **Problema que resolve:** o ASO e o histórico espalhados em pastas.
- **Como funciona:** janela com visão geral, exames (abrir e baixar o PDF por URL assinada de uma hora), documentos, cadastro editável campo a campo e histórico unificado de transições e alterações.
- **Benefício:** um lugar único por pessoa, com rastro de quem mudou o quê.
- **Evidência:** `components/perfil/`, `lib/storage.ts`, `supabase/migrations/0014`.
- **Tela ideal:** perfil aberto na aba ASO.

### 5. Integração com o cadastro corporativo
- **Problema que resolve:** cadastro duplicado e desatualizado.
- **Como funciona:** o GIRO lê o cadastro por uma porta estreita, liga cada pessoa pela matrícula e **relata divergências em vez de corrigi-las em silêncio**; roda por cron diário e por botão "Atualizar agora".
- **Benefício:** uma fonte única de cadastro, com segurança de que nada é sobrescrito sem aviso.
- **Evidência:** `lib/neo.ts`, `lib/sincronizar-neo.ts`, `supabase/migrations/0023`, `0024`.
- **Tela ideal:** lista de Colaboradores com o botão de atualização e a tela de supervisores com nomes sem vínculo.

### 6. Fila de Tratamento
- **Problema que resolve:** lacunas de cadastro que viram risco silencioso.
- **Como funciona:** uma linha por lacuna (sem supervisor, sem ASO, sem AVP, vencidos, fora do cadastro corporativo), resolvida na própria linha ou abrindo o perfil na aba certa.
- **Benefício:** transforma "dados incompletos" em trabalho com fim.
- **Evidência:** `app/(app)/admin/tratamento/`, `lib/consulta-tratamento.ts`.
- **Tela ideal:** `/admin/tratamento` (fictícia).

---

## 09 — Engenharia e arquitetura

**Stack real.** Next.js 15 (App Router) e React 19 em TypeScript estrito; Tailwind CSS 4 com componentes Radix; Supabase (PostgreSQL, Auth e Storage); Zod; Resend para e-mail; Vercel para hospedagem e cron; Playwright e scripts de teste em SQL.

**Arquitetura.** Server Components e Server Actions chamam funções `SECURITY DEFINER` do Postgres. A aplicação valida o formato e traduz mensagens; quem autoriza e grava é o banco. Três clientes Supabase separados (navegador, servidor e administrativo) evitam que uma chave de serviço chegue ao lugar errado.

**Decisões técnicas que importam**
- Regras no banco, não na interface: transições, prazos e histórico executados por funções e triggers, para valerem também fora da aplicação.
- `cross join` na visão de status para que a ausência de registro seja visível.
- Menor privilégio testado: operadores sem INSERT ou DELETE diretos, UPDATE por coluna e um script que conecta como o papel real do usuário, em transação desfeita, para provar as permissões de cada perfil.
- Fuso de São Paulo tratado explicitamente, porque às 21h já é o dia seguinte em UTC.
- Cron idempotente (índice único parcial, deduplicação de e-mail por semana ISO, sincronização que não altera nada na segunda rodada).
- Gráfico em SVG inline, sem biblioteca, e verificação local do token de sessão para reduzir idas ao servidor.

**Integrações.** cadastro corporativo (leitura), Resend, Supabase Auth e Storage, Vercel Cron.

**Segurança comprovada.** Sem autocadastro; mensagens de login e recuperação que não revelam se um e-mail existe; RLS nas 14 tabelas; documentos em bucket privado com URL assinada de uma hora; cron protegido por segredo.

**Dados.** Catorze tabelas, cinco visões e cerca de 43 funções públicas, em 25 migrations aplicadas uma a uma.

**Automação e IA.** Três rotinas agendadas (sincronização, geração de pendências, resumo semanal). Não há IA no produto, e o case não deve sugeri-la.

*Evidência:* `03-technical-analysis.md`. *Recomendação visual:* diagrama de `assets/diagrams/arquitetura.md` refeito em estilo editorial, com a regra "a interface nunca decide sozinha" como legenda.

---

## 10 — Diferenciais

1. **A regra mora no banco.** Máquina de estados, prazos e histórico garantidos por triggers e funções, com permissões testadas por papel. A interface não pode contornar o que o Postgres não permite. É uma decisão de arquitetura defendida no código e na documentação.
2. **A cor como contrato.** Um semáforo reservado, uma visão que trata ausência de registro como vencido e um sistema de design que abre mão de convenções (botão de excluir vermelho, hover saturado) para proteger o significado do status.
3. **Fila orientada ao responsável.** Cada etapa tem dono; a interface destaca a sua vez, o Dashboard mostra pendências por responsável e o e-mail semanal chega só a quem tem o que fazer. É o que separa o GIRO de uma lista de vencimentos: ele organiza trabalho entre pessoas, não apenas datas.

*Menção honrosa (engenharia):* a integração com o cadastro corporativo, que prefere relatar divergência a corrigi-la em silêncio.

---

## 11 — Resultados e entregas

**Entregas comprovadas (no código)**
- Fluxo completo de ASO e AVP, da geração da pendência ao ASO anexado e ao ciclo seguinte.
- Radar, Dashboard, Colaboradores, Tratamento, Supervisores, Ausências e Gestão de usuários.
- Perfil do colaborador com documentos privados e auditoria campo a campo.
- Três automações agendadas e a integração de leitura com o cadastro corporativo.
- Identidade visual com logotipo em variações, sistema de tokens, ícones e tela de acesso animada.
- 25 migrations, 19 scripts de teste e 2 especificações Playwright.

**Resultados mensurados**
- Esta versão não apresenta métricas de uso nem de ganho. O que o produto passa a medir (por exemplo, o tempo em cada etapa e a antecedência com que cada exame é regularizado) é capacidade entregue, não resultado já apurado.

**Benefícios esperados (ainda não medidos)**
- Menos alternância entre e-mail, planilha e pastas para saber o estado de um ASO.
- Responsável visível em toda pendência.
- Rastro confiável de quem decidiu o quê.

---

## 12 — Encerramento

O GIRO começa num problema pequeno de enunciar e difícil de resolver: garantir que uma obrigação recorrente, repartida entre pessoas e clínicas, nunca vença sem que alguém seja responsável por ela. Para responder a isso, o trabalho passou pelo entendimento do processo, pela modelagem dos dados, pelas regras no banco, pela interface, pela identidade visual, pela integração com outro sistema e pela operação com dados reais.

Cada camada foi desenhada com o mesmo cuidado: o botão que não é verde, a fila que começa por quem está sem registro, o histórico que separa quem clicou de quem decidiu.

**Frase de encerramento:** *Em um sistema que protege quem trabalha em campo, a regra mais importante é a que ninguém precisa lembrar.*

**Papel profissional demonstrado:** análise de negócio, desenho de produto, UX/UI e identidade, desenvolvimento full stack, banco de dados, integrações, automações e publicação, conduzidos por um único profissional.

*Observação:* o projeto não depende de demonstração pública. O case se sustenta em telas reais, nas regras documentadas e no desenho da solução.
