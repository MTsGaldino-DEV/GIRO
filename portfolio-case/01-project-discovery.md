# 01 — Descoberta do projeto: GIRO

Data da análise: 19/11/2026. Método: leitura de memórias e documentação, depois confirmação no código (manifestos, rotas, componentes, migrations, configuração, testes). Não foi executado o app, build, seed, script nem consulta ao banco (o GIRO usa um único banco Supabase, que é o de produção).

Legenda: **CONFIRMADO** (visto no código ou configuração) · **INFERIDO** · **NÃO VERIFICADO** · **PLANEJADO**.

---

## 1. Respostas às 20 perguntas do superprompt

| # | Pergunta | Resposta | Status |
|---|---|---|---|
| 1 | O que é o produto? | GIRO, "Gestão integrada de requisitos ocupacionais": aplicação web que controla o ASO (Atestado de Saúde Ocupacional) periódico e a AVP (avaliação psicossocial) dos colaboradores da UEN 211. Cada vencimento vira uma tarefa com dono, etapa e prazo. | CONFIRMADO (`package.json`, `README.md`, `app/layout.tsx`, migrations) |
| 2 | Para quem? | Três papéis: admin, QSMS (segurança, saúde e meio ambiente) e supervisor de campo. A UEN 211 é uma unidade da Engelmig; o fluxo cita "comunicação à CEMIG". | Papéis CONFIRMADO (`perfis.papel`). Relação Engelmig/CEMIG INFERIDO (nomes aparecem em README, migrations e na memória) |
| 3 | Objetivo principal? | Garantir que ninguém opere com ASO vencido: antecipar vencimentos, levar cada um até o documento apto anexado e deixar claro quem precisa agir. | CONFIRMADO (README, `docs/identidade-visual.md`) |
| 4 | Problema que resolve? | O controle dependia de e-mail como registro. O README afirma que o e-mail "deixa de ser o registro e passa a ser apenas a notificação". | CONFIRMADO como intenção declarada; o processo anterior em detalhe NÃO VERIFICADO |
| 5 | Efeito na operação? | Colaborador sem ASO válido não pode trabalhar em campo ("o colaborador não sobe em poste amanhã", `docs/identidade-visual.md`). | CONFIRMADO como texto do projeto; impacto real não medido |
| 6 | Solução implementada? | Máquina de estados no Postgres, semáforo de conformidade, Radar de pendências, Dashboard, perfil do colaborador com documentos e trilha de auditoria, e-mail semanal, geração periódica de tarefas, integração de leitura com a CENTRAL-NEO. | CONFIRMADO |
| 7 | Funcionalidades que existem? | Ver seção 3. | CONFIRMADO |
| 8 | Fluxos principais? | (a) vencimento vira pendência; (b) QSMS pede data, supervisor informa, QSMS agenda; (c) resultado registrado com ASO anexado; (d) ciclo seguinte aberto. Ver `assets/diagrams/maquina-de-estados.md`. | CONFIRMADO (migrations 0002, 0011, 0012, 0018, 0025) |
| 9 | Tecnologias? | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, Supabase (Postgres, Auth, Storage), Radix/shadcn, Zod, date-fns, Resend, Vercel (hospedagem e cron), Playwright. | CONFIRMADO (`package.json`, `vercel.json`) |
| 10 | Arquitetura? | Server Components e Server Actions que chamam funções `SECURITY DEFINER` do Postgres; RLS nas tabelas; views com `security_invoker`. Ver `03-technical-analysis.md`. | CONFIRMADO |
| 11 | Integrações? | CENTRAL-NEO (leitura de cadastro via Edge Function), Resend (e-mail), Supabase Auth e Storage, Vercel Cron. | CONFIRMADO no código; operação em produção das integrações NÃO VERIFICADA hoje (registrada na memória, 17 a 18/11/2026) |
| 12 | Automação ou IA? | Automação sim (3 crons). IA: nenhuma evidência no repositório. | CONFIRMADO (automação) / não há IA |
| 13 | Decisões técnicas de destaque? | Regras no banco e não na aplicação; `cross join` para revelar quem não tem registro; funções restritas por papel; sincronização que não corrige em silêncio; gráfico em SVG sem biblioteca. | CONFIRMADO |
| 14 | UX/UI de destaque? | Semáforo como linguagem reservada; tabelas densas com números tabulares; alvos de 42 px; abas por etapa com "sua vez de agir"; perfil em janela; sidebar flutuante recolhível. | CONFIRMADO (`app/globals.css`, `docs/identidade-visual.md`, componentes) |
| 15 | Identidade visual própria? | Sim: símbolo de doze traços com seta circular, petróleo e grafite, IBM Plex Sans, regra inviolável do semáforo. | CONFIRMADO |
| 16 | Estado atual? | Em evolução ativa: 77 commits entre 14/08 e 19/11/2026; 25 migrations; deploy na Vercel registrado na memória. | CONFIRMADO (Git, migrations); deploy NÃO VERIFICADO hoje (não há `.vercel/` local) |
| 17 | Pronto, parcial, planejado? | Ver seção 4. | CONFIRMADO / PLANEJADO |
| 18 | Uso real em produção? | A memória registra base real carregada (cerca de 250 colaboradores, dado a confirmar para publicação), 255 ASOs e 236 AVPs com PDF anexado e cron rodando em produção em 18/11/2026. | INFERIDO a partir da memória; NÃO VERIFICADO no banco |
| 19 | Diferencial frente a um sistema comum? | Regras de negócio garantidas pelo banco, "onde está a bola" entre supervisão e QSMS, e semáforo que trata ausência de registro como vencido. | CONFIRMADO (código) |
| 20 | O que demonstra sobre o profissional? | Levantamento de regra de negócio, modelagem relacional com RLS, desenho de UI com sistema de identidade, integração entre sistemas, automações, testes de permissão em SQL e operação de dados reais. | INFERIDO a partir das evidências |

---

## 2. Linha do tempo (Git e memória)

| Período | Marco | Status |
|---|---|---|
| 14/08/2026 | Primeiro commit: "MVP de controle de ASO (UEN 211)" | CONFIRMADO (`git log`) |
| 02 a 05/09/2026 | Dashboard, ficha do colaborador, admin de usuários, workflow da Fase 1 (solicitação de data, clínica, desfecho, inapto), perfil em painel com documentos e auditoria | CONFIRMADO |
| 03 a 06/11/2026 | Redesign inicial, carga da base real a partir de planilhas, importadores | CONFIRMADO (scripts) / carga real INFERIDA da memória |
| 13/11/2026 | Plano "telas e fluxo": migrations 0016 a 0019, sidebar, Radar, Colaboradores, GESET, faixa de 90 dias (25 commits no dia) | CONFIRMADO |
| 16 a 17/11/2026 | Integração com a CENTRAL-NEO (0023, 0024), endurecimento do banco (0021, 0022), redesign de UI (cinza frio, IBM Plex Sans), tela Tratamento, ASOs e AVPs anexados | CONFIRMADO |
| 18 a 19/11/2026 | Sidebar flutuante escura, ajustes do Radar, métricas do Dashboard | CONFIRMADO |

---

## 3. Funcionalidades confirmadas no código

| Área | Funcionalidade | Evidência |
|---|---|---|
| Acesso | Login por e-mail e senha, sem autocadastro; recuperação e troca de senha; admin cria contas | `app/login/*`, `app/(app)/admin/usuarios/`, `app/auth/*` |
| Papéis | admin, qsms, supervisor; menu por papel | `lib/perfil.ts`, `components/sidebar.tsx` |
| Fluxo | Máquina de 9 etapas com dono, SLA e histórico por trigger | `supabase/migrations/0002`, `0011`, `0012`, `0018` |
| Radar | Fila de pendências: abas por etapa com contagem, filtros em pílula, "Minha equipe / Todos", ação principal por etapa, ordenação por "Faltam" | `app/(app)/radar/`, `components/grade-itens.tsx`, `components/radar/` |
| Dashboard | Seis cartões de semáforo, cartões de processo, por etapa, pendências por responsável, 20 mais próximos de vencer, métricas (inclui antecedência média), tudo clicável por `?detalhe=` | `app/(app)/dashboard/`, `components/dashboard/` |
| Colaboradores | Lista única com filtros, desligados com reativar, perfil em janela (visão geral, ASO, documentos, cadastro, histórico) | `app/(app)/colaboradores/`, `components/perfil/` |
| Documentos | Upload de ASO em bucket privado, URL assinada de 1 hora, abrir e baixar | `lib/storage.ts`, `components/links-documento.tsx` |
| GESET | Marca de "ASO lançado no GESET" por exame, com quem e quando, fila de pendentes | migration `0019`, `components/geset/` |
| Tratamento | Fila de lacunas de cadastro (sem supervisor, sem ASO, sem AVP, ASO ou AVP vencido, fora da NEO) | `app/(app)/admin/tratamento/`, `lib/consulta-tratamento.ts` |
| Supervisores | Cadastro, vínculo em massa, nomes da NEO sem vínculo | `app/(app)/qsms/supervisores/` |
| Ausências | Registro manual de férias, atestado e afastamento | `app/(app)/qsms/ausencias/` |
| Automação | Geração diária de pendências, e-mail semanal por supervisor e resumo interno, sincronização diária com a NEO | `vercel.json`, `app/api/cron/*` |
| Integração | Leitura do cadastro da CENTRAL-NEO, relatório de divergências, botão "Atualizar agora" | `lib/neo.ts`, `lib/sincronizar-neo.ts`, migrations `0023`, `0024` |
| Qualidade | 19 scripts de teste (puros e de banco com rollback) e 2 specs Playwright | `package.json`, `scripts/teste-*.mjs`, `e2e/` |

## 4. Estado: pronto, parcial, planejado

| Item | Estado | Status |
|---|---|---|
| Fluxo de ASO ponta a ponta | Implementado | CONFIRMADO |
| AVP como segundo requisito | Implementada; a regra de quem exige AVP é uma marca por colaborador (`exige_avp`) | CONFIRMADO |
| Aba "Treinamentos" | Esqueleto deliberado: lista tipos diferentes de ASO e fica vazia até levantar periodicidades | CONFIRMADO (código); PLANEJADO como funcionalidade |
| Saída do estado "inapto em tratativa" | Só encerra com motivo; o que significa "resolver" não foi definido com o QSMS | CONFIRMADO como pendência de negócio |
| Escrita do GIRO na CENTRAL-NEO | Decidida e adiada: a fase 1 só lê | PLANEJADO |
| Calendário de férias, WhatsApp, integração com folha, módulos de SESMT | Ideias futuras registradas; decisão: o GIRO segue só com ASO | PLANEJADO |
| ASOs de anos anteriores no histórico | Não importados; só o último ASO de cada pessoa | CONFIRMADO (memória) |
| E-mail semanal depois do redesign | Decisão pendente sobre onde entram os itens "Pendente" (dono mudou para QSMS) | NÃO VERIFICADO se resolvida |

## 5. Dados e privacidade

- Não há dado real de pessoa versionado: o seed é fictício e `import/` e `data/` estão fora do Git (CONFIRMADO em `.gitignore` e README).
- Este material não reproduz nomes, CPFs, matrículas nem e-mails encontrados nas memórias do projeto. A memória compartilhada contém dados pessoais históricos (nomes e matrículas); esse ponto já está registrado nela como pendência de higiene.
