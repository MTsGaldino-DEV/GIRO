# 03 — Análise técnica

Fonte: `package.json`, `vercel.json`, `next.config.mjs`, `middleware.ts`, `app/`, `components/`, `lib/`, `supabase/migrations/` (25 arquivos), `scripts/`, `e2e/`, `.env.example` (apenas nomes). Nada foi executado.

## 1. Dimensão do código (contagem estática em 19/11/2026)

| Medida | Valor | Status |
|---|---|---|
| Linhas de TypeScript/TSX em `app/`, `components/` e `lib/` | cerca de 18,8 mil | CONFIRMADO (contagem) |
| Linhas de SQL nas migrations | cerca de 5,8 mil, em 25 arquivos | CONFIRMADO |
| Linhas de CSS próprio (`app/globals.css`) | 2.717 | CONFIRMADO |
| Funções SQL públicas distintas | 43 | CONFIRMADO (contagem de `create or replace function public.*`) |
| Tabelas do schema public | 14, todas com RLS habilitada | CONFIRMADO (14 `enable row level security` nas migrations) |
| Commits | 77, de 14/08 a 19/11/2026 | CONFIRMADO |
| Scripts de teste | 19 em `package.json` (puros e de banco) + 2 specs Playwright | CONFIRMADO |

Números de linhas são ordem de grandeza, úteis como contexto de escala e não como métrica de qualidade.

## 2. Stack real

| Camada | Tecnologia | Evidência |
|---|---|---|
| Front-end | Next.js 15.5 (App Router), React 19, TypeScript 5.9 (`strict`), Tailwind CSS 4, Radix UI (dialog, dropdown, tabs, label, separator, slot) com componentes estilo shadcn, class-variance-authority, tailwind-merge | `package.json`, `components/ui/` |
| Back-end | Server Components e Server Actions do próprio Next; route handlers para cron e autenticação | `app/**/acoes.ts`, `app/api/cron/*`, `app/auth/*` |
| Banco | PostgreSQL (Supabase): tabelas, views, funções PL/pgSQL, triggers, RLS | `supabase/migrations/` |
| Autenticação | Supabase Auth, e-mail e senha, `@supabase/ssr`, verificação local do JWT com `getClaims()` | `middleware.ts`, `lib/supabase/`, `lib/perfil.ts` |
| Armazenamento | Supabase Storage: buckets privados `asos`, `documentos`, `fotos` | migrations `0004`, `0008`, `0014`, `0021`, `0022` |
| Validação | Zod 4 nas Server Actions | `app/(app)/qsms/acoes.ts` |
| E-mail | Resend; HTML inline em tabelas; modos `?simular=1` e `?previa=` | `lib/email-semanal.ts`, `app/api/cron/email-semanal/route.ts` |
| Jobs agendados | Vercel Cron (3 rotas), protegidos por `CRON_SECRET` | `vercel.json`, `lib/cron.ts` |
| Hospedagem | Vercel, região `gru1` | `vercel.json` (deploy em si registrado na memória) |
| Testes | Scripts Node com `pg` (banco, em transação com rollback), testes puros com `--experimental-strip-types`, Playwright (login e rotas protegidas) | `scripts/`, `e2e/`, `playwright.config.ts` |
| IA | Nenhuma | — |
| Observabilidade | Apenas logs de servidor (por exemplo contagens do cron, sem dado pessoal). Sem ferramenta dedicada. | `app/api/cron/sincronizar-neo/route.ts` |

Variáveis de ambiente (somente nomes, de `.env.example`): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `RESEND_API_KEY`, `EMAIL_REMETENTE`, `NEXT_PUBLIC_SITE_URL`, `CRON_SECRET`, `NEO_INTEGRACAO_URL`, `NEO_INTEGRACAO_SEGREDO`.

## 3. Arquitetura

Diagrama em `assets/diagrams/arquitetura.md`.

- **Estrutura de rotas** por área: `(app)/` autenticada com layout comum, `login/` pública, `api/cron/`, `auth/`. O menu muda por papel (`secoesDoPapel`): o supervisor vê só Operação; o QSMS acrescenta Cadastros; só o admin vê Administração.
- **Camada de dados** em `lib/` (`consulta-itens`, `consulta-dashboard`, `consulta-colaboradores`, `consulta-tratamento`…) com regras puras separadas (`regras-dashboard`, `regras-colaboradores`, `dominio`, `abas-etapa`), o que permitiu testá-las sem banco.
- **Três clientes Supabase** separados em `lib/supabase/`: navegador, servidor (com a RLS do usuário) e administrativo (service role, só no servidor).
- **Fluxo interface → API → persistência:** o formulário chama uma Server Action, que valida com Zod, confere o operador e chama uma função `SECURITY DEFINER` do Postgres; a função valida papel e transição, grava e dispara os triggers de histórico e SLA.

## 4. Decisões técnicas que merecem destaque

Cada uma com o motivo, conforme registrado no código ou na documentação.

1. **Máquina de estados no banco, não na aplicação.** Transições legais (`fn_transicao_valida`), SLA por etapa (`fn_sla_da_etapa`) e histórico (`trg_item_historico`) são triggers e funções. O README dá a razão: a garantia precisa valer também para um `UPDATE` manual pelo painel do Supabase. A trilha separa `autor` (usuário real) de `em_nome_de` (quem decidiu). CONFIRMADO.
2. **`cross join` entre colaboradores e tipos de requisito** na `vw_status_colaborador`, para que quem nunca teve registro apareça como `sem_registro`. CONFIRMADO.
3. **Permissões com menor privilégio e testadas.** Supervisor não tem política de escrita em `itens_pendencia`: toda ação passa por RPCs. A migration 0021 retirou INSERT/DELETE diretos dos operadores e limitou UPDATE por coluna. `scripts/teste-permissoes.mjs` conecta como role `authenticated` dentro de transação com rollback. CONFIRMADO (código dos scripts; contagem de asserções da memória, 66, NÃO reverificada).
4. **Views com `security_invoker = true`**, herdando a RLS de quem consulta. CONFIRMADO.
5. **Fuso horário tratado.** O Postgres roda em UTC; todo cálculo de data de negócio passa por `public.hoje()` (America/Sao_Paulo) e, no TypeScript, `hojeIso()`. CONFIRMADO.
6. **Integração com a NEO desenhada como "porta estreita".** O GIRO só lê, por uma Edge Function com segredo próprio; `fn_sincronizar_neo` liga por matrícula e **registra divergência (CPF diferente, matrícula repetida, nome diferente) sem corrigir em silêncio**; tem modo relatório (`p_aplicar = false`); só a service role a executa; a primeira carga exigiu backup e flags explícitas. CONFIRMADO.
7. **Documentos privados com URL assinada de 1 hora**; remoção de objetos no bucket restrita; ao excluir um colaborador os arquivos dos três buckets são removidos. CONFIRMADO.
8. **Autenticação com `getClaims()`** (verificação local de assinatura ES256 com chave pública em cache) em vez de uma ida ao servidor de Auth a cada clique; a memória registra queda de ~350–470 ms para ~130–220 ms na resposta do servidor em desenvolvimento. CONFIRMADO no código; medida NÃO VERIFICADA aqui.
9. **Gráfico em SVG inline, sem biblioteca**, para evitar centenas de kB de dependência numa série simples. CONFIRMADO (`components/grafico-conclusoes.tsx`, README).
10. **Cache de navegação** `staleTimes.dynamic = 60` e consultas em paralelo (`comOperador`) para reduzir latência ao trocar de aba. CONFIRMADO (`next.config.mjs`, `lib/perfil.ts`).
11. **Cron idempotente.** Geração de itens protegida pelo índice único parcial `uq_item_aberto`; e-mail com deduplicação em `alertas_enviados` por semana ISO; sincronização com a NEO idempotente (segunda rodada não altera nada). CONFIRMADO.
12. **Migrations manuais e conscientes.** `db:push` recusa rodar sem `--only` (ou `--todas --sim-eu-sei`), porque as migrations não são reaplicáveis em bloco num banco em uso. CONFIRMADO (README, `scripts/db-push.mjs`).

## 5. Estrutura de dados (resumo)

Tabelas principais: `colaboradores`, `tipos_requisito`, `itens_pendencia` (a tarefa: etapa, dono derivado, datas, SLA, desfecho), `eventos_requisito` (exames realizados, com resultado, data do documento, caminho do ASO e marca GESET), `historico_item` (transições), `documentos_colaborador`, `auditoria_colaborador` (campo a campo), `supervisores`, `perfis`, `ausencias`, `clinicas`, `alertas_enviados`, `supervisor_apelidos`, `neo_sincronizacoes`. Views: `vw_status_colaborador`, `vw_itens_abertos`, `vw_eventos_colaborador`, `vw_documentos_colaborador`, `vw_pendencias_geset`. CONFIRMADO nas migrations.

Observação: os "enums" são `text` com `check`, não tipos enum do Postgres, e espelhados em union types no TypeScript (`lib/tipos.ts`). CONFIRMADO.

## 6. Segurança comprovada

- Sem autocadastro; falha de login e "esqueci a senha" devolvem resposta genérica, evitando enumeração de contas. CONFIRMADO (README e `app/login/acoes.ts` conforme `contexto_geral.md`).
- RLS em todas as tabelas; storage privado; rotas de cron com `Authorization: Bearer` (`cronAutorizado`). CONFIRMADO.
- A seed usa CPFs de dígitos repetidos (inválidos pelo checksum) para nunca colidir com pessoas reais. CONFIRMADO (README).
- **Limitações registradas:** (a) `lib/cron.ts` deixa os crons abertos quando `CRON_SECRET` não está definido fora de produção; (b) a memória registra que o papel `anon` ainda executa funções `SECURITY DEFINER` antigas e que `fn_gerar_itens_pendentes()` não tem guarda (achado de 16/11/2026, correção prevista em migration futura): NÃO VERIFICADO se foi corrigido depois; (c) `historico_item` e `auditoria_colaborador` são imutáveis pela ausência de políticas, não por trigger. Estas limitações não devem ser omitidas se o case destacar "segurança".

## 7. Testes e evidências de funcionamento

- 15 scripts de teste puros (regras de domínio, consultas, faixa, abas, sidebar, tratamento, dashboard, colaboradores, argumentos de scripts, cliente e sincronização da NEO) e 4 de banco (`permissoes`, `semaforo`, `geset`, `neo-sync`), estes com rollback. CONFIRMADO que existem; resultados recentes só constam da memória.
- `e2e/`: login carrega e rotas protegidas terminam em `/login` (11 rotas, 2 redirects 307). Fluxos autenticados **não** têm teste e2e (a spec diz que são verificados manualmente). CONFIRMADO.
- Não há runner unitário (Jest/Vitest) nem lint configurado (`next lint` abre assistente, segundo a memória). CONFIRMADO/INFERIDO.

## 8. Possibilidades de expansão (PLANEJADO, não existe)

Escrita na CENTRAL-NEO com histórico; treinamentos (NRs) com periodicidades próprias; ASOs históricos; calendário de férias; integração com a folha por importação agendada ou API; outros tipos de exame (admissional, demissional, retorno).

## 9. Complexidades reais do desenvolvimento

- Modelar um ciclo de vida com 9 etapas, dezenas de transições legais (21 pares na migration 0011, ampliados depois) e 5 desfechos de exame, com papéis diferentes em cada etapa.
- Evolução de permissões: do isolamento por equipe (RLS) à decisão de que supervisor e QSMS operam toda a UEN, com endurecimento posterior (migrations 0016, 0021, 0022) e testes de permissão.
- Carga de base real a partir de planilhas e pastas escaneadas, com conciliação por matrícula e preocupação com dado pessoal (importadores com modo simulação, idempotentes). CONFIRMADO (scripts); detalhes de volume são da memória.
- Operação em banco único de produção, exigindo cuidado com migrations, seeds e testes.
