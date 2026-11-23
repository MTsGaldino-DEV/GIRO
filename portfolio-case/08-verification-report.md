# 08 — Relatório de verificação

Data: 19/11/2026. Escopo: análise estática de `c:\APPWEB\GIRO` e das memórias do projeto. **Não foram executados:** aplicação, build, testes, seeds, scripts, consultas ao banco ou chamadas a serviços externos. Nenhum arquivo do projeto foi alterado, exceto o acréscimo curto ao fim de `MEMORIA_COMPARTILHADA.md` e a criação de `portfolio-case/`.

## 1. O que foi lido

Memória compartilhada (todas as seções, até 19/11/2026), `contexto_geral.md` (de 08/09, com atualizações pontuais), `README.md`, `AGENTS.md`, `CLAUDE.md`, `docs/identidade-visual.md`, inventário de capturas do portfólio, e no código: `package.json`, `vercel.json`, `next.config.mjs`, `middleware.ts`, `playwright.config.ts`, `.env.example` (só nomes), `.gitignore`, `app/` (árvore), `app/globals.css` (tokens), `app/layout.tsx`, `app/manifest.ts`, `components/` (árvore e trechos de `sidebar.tsx` e `casca-login.tsx`), `lib/` (árvore, `lib/dominio.ts` parcial, `lib/email-semanal.ts` parcial, `lib/neo.ts` assinaturas), `supabase/migrations/` (lista, 0002, 0011 parcial, 0025), `scripts/` e `e2e/` (listas e trechos), `public/*.svg`. Os arquivos `.env` e `.env.local` existem na pasta e **não foram abertos**.

## 2. Classificação das afirmações centrais

### CONFIRMADO (visto no código ou na configuração)

- Stack: Next.js 15.5, React 19, TypeScript, Tailwind 4, Supabase SSR, Radix/shadcn, Zod, Resend, Playwright (`package.json`).
- 25 migrations; 14 tabelas e 14 comandos `enable row level security`; 43 funções SQL públicas distintas; cinco visões.
- Três crons em `vercel.json` (sincronização com a NEO, geração de itens, e-mail semanal) e três rotas correspondentes.
- Máquina de estados com SLA por etapa (`fn_sla_da_etapa`, migration 0011) e donos por etapa (migration 0025).
- Rotas e áreas por papel, menu por papel, redirecionamentos legados em `next.config.mjs`.
- Tokens de cor, fonte IBM Plex Sans e regra do semáforo em `app/globals.css` e `app/layout.tsx`.
- Logos e ícones em `public/`; Inter ainda declarada no texto dos SVGs da assinatura; `manifest.ts` com fundo `#F2F1EC`.
- `data/*.xlsx|csv|json` e `import/` fora do Git.
- 77 commits entre 14/08 e 19/11/2026; cerca de 18,8 mil linhas de TS/TSX e 5,8 mil de SQL (contagem simples, ordem de grandeza).
- 19 scripts de teste declarados em `package.json` e 2 specs Playwright; o e2e só cobre login e rotas protegidas.

### INFERIDO (plausível, não declarado explicitamente)

- A Engelmig atua para a CEMIG e a UEN 211 é uma unidade dela (nomes e "comunicação à CEMIG" aparecem em README e migrations, sem definição formal).
- Os doze traços do símbolo remetem aos 12 meses do ciclo.
- O produto foi desenvolvido para um cliente interno, a partir do padrão das pendências numeradas "P1 a P11".
- O perfil do profissional (desenvolvimento ponta a ponta, desenho de processo, identidade) é coerente com o conjunto do repositório.

### NÃO VERIFICADO (depende de confirmação externa ou do responsável)

- Que o app esteja em produção hoje e acessível (a memória cita deploy na Vercel; não há `.vercel/` local).
- O estado e o volume do banco real: base de cerca de 250 colaboradores, ASOs e AVPs anexados (registrados na memória em 17/11/2026), usuários reais ativos, frequência de uso.
- Resultados dos testes citados na memória (por exemplo permissões 66/0, semáforo 16/0, GESET 34/0, NEO-sync 95/0): não reexecutados.
- Resposta do servidor "de ~350–470 ms para ~130–220 ms" e a antecedência média de 13 dias: medições da memória, em desenvolvimento ou numa consulta pontual, que não devem ser publicadas como resultado.
- Se o cron de produção continua rodando sem erro e se as variáveis da integração estão configuradas na hospedagem.
- Se a correção de segurança do papel `anon` (funções `SECURITY DEFINER` antigas, achado de 16/11/2026) já foi feita.
- Se a decisão sobre o e-mail semanal e os itens "Pendente" (prazo: segunda, 23/11/2026) foi tomada.
- O funcionamento do Radar no celular (a memória registra que a tabela ainda rola de lado) e a conferência visual logada de várias telas (a memória lista conferência visual logada como pendência do responsável em vários tópicos).

### PLANEJADO (não existe; não apresentar como funcionalidade)

- Escrita do GIRO na CENTRAL-NEO (fase 2) e acabamento da integração (fase 3).
- Aba Treinamentos funcional (hoje esqueleto, aguardando periodicidades das NRs).
- Definição da saída do estado "inapto em tratativa".
- Calendário de férias, bloqueio de agendamento em ausência, alerta por WhatsApp, integração com a folha, outros tipos de exame, módulos de SESMT.
- Data de desligamento como coluna (hoje só o rótulo); admissão como ASO admissional para quem não tem registro (decisão de 17/11/2026, ainda tarefa separada).
- Importação de ASOs históricos.

## 3. Alegações que o case NÃO faz (de propósito)

- Nenhuma métrica de produtividade, tempo economizado, redução de vencidos, número de usuários ou "adoção".
- Nenhuma menção a IA, que não existe no produto.
- Nenhuma etapa de processo criativo (pesquisa, moodboard, testes com usuários); apenas as decisões visuais registradas na memória (escolha do login entre quatro variações, aprovação de maquete, escolha da fonte e do cinza frio).
- Nenhuma data de início de uso nem "o sistema substituiu X".

## 4. Pontos que exigem decisão ou autorização humana antes de publicar

1. **Nomes de empresas.** O texto de `05-portfolio-case.md` evita nomear o cliente (diz "uma unidade de campo"), mas a análise cita Engelmig, CEMIG e a UEN 211 nos arquivos 01, 02 e 08. Publicar esses nomes exige autorização da empresa. Verificar também se o nome "GESET" (sistema de terceiros citado no fluxo) pode aparecer, e se "CENTRAL-NEO" (sistema interno) pode ser citado.
2. **Dados agregados.** "Cerca de 250 colaboradores" aparece só como contexto na análise, marcado como a confirmar. Não usar em publicação sem autorização; o case atual não o cita.
3. **Capturas de tela.** Só com base fictícia (ver `07-visual-assets-plan.md`). Proibido capturar do banco de produção.
4. **Memória compartilhada com dados pessoais.** O próprio arquivo registra que contém nomes, matrículas e situações de ASO, e que a decisão de anonimizar ou tirar do Git estava pendente (06 e 10/11/2026). Não copiar trechos dela para materiais públicos.
5. **Limitações de segurança.** Se o case destacar "segurança", mencionar as limitações da seção 6 de `03-technical-analysis.md` ou verificar se foram corrigidas, para não superestimar.
6. **Logos.** Confirmar que o logotipo foi criado pelo próprio profissional (o repositório o trata como "pacote original" da identidade, o que sugere um pacote entregue com o projeto) e quem detém os direitos de uso. **Essa é uma pergunta de autoria, não resolvida.**
7. **Inconsistências visuais** listadas em `04-brand-and-design.md`, seção 9.

## 5. Lacunas de documentação detectadas

- `contexto_geral.md` é de 08/09/2026 e descreve 14 migrations; hoje são 25. Usar o código e a memória (que o supera) como fonte.
- O README ainda diz que a seed popula 15 colaboradores e que a etapa Pendente é do supervisor; a seed tem 20 e o dono atual é o QSMS (migration 0025). README e `contexto_geral.md` citam `docs/plano_mvp.md`, que não existe (a memória já registra).
- `.dev-server.log`, `.prod-server.log` e `supabase/.temp/` aparecem como arquivos não rastreados na pasta; não fazem parte desta entrega e não foram abertos.

## 6. Revisão editorial (checklist da fase 10)

| Pergunta | Resultado |
|---|---|
| O problema está claro? | Sim, mas limitado ao que o projeto declara; o "antes" detalhado depende do responsável. |
| A solução responde ao problema? | Sim: ponto cego → junção no banco; falta de dono → coluna de responsável; disciplina → regra no Postgres. |
| As funcionalidades citadas existem? | Sim, todas conferidas por rota ou componente; o que é planejado está marcado. |
| As tecnologias estão corretas? | Sim, conforme `package.json`. |
| Os diferenciais são defensáveis? | Sim, cada um com evidência no código; o terceiro depende também de decisões de produto registradas na memória. |
| A identidade visual foi respeitada? | Sim: tokens atuais, IBM Plex Sans, cinza frio, regra do semáforo na direção de arte. |
| O material funciona sem demo pública? | Sim, mas depende de telas reais capturadas em base fictícia. |
| O storyboard é viável? | Em parte: 5 dos 12 frames podem ser produzidos sem telas; os demais aguardam as capturas. |
| Há alegações sem evidência? | Não conscientemente; os números de escala são contagens estáticas e devem ser reconferidos antes de publicar. |

## 7. Perguntas para o responsável (priorizadas)

1. O projeto foi criado por encomenda da empresa ou por iniciativa própria? Há autorização para citar a empresa, a concessionária e o sistema GESET?
2. Qual era o processo anterior, em fatos (planilha, e-mail, reunião), e qual foi o gatilho que motivou o projeto?
3. O sistema está em produção e em uso diário? Quantas pessoas usam e há quanto tempo? Algum resultado verificável (por exemplo, quantos ASOs vencidos havia antes e depois)?
4. O logotipo e a identidade foram criados por você? Houve alternativas descartadas ou decisões de branding que valham ser contadas (por que doze traços e uma seta)?
5. Qual foi a dificuldade de desenvolvimento mais importante na sua visão (por exemplo, o endurecimento de permissões, a carga da base real, a integração com a NEO)?
6. Existe alguma informação confidencial que não pode aparecer (nome de clínicas, procedimentos internos, estrutura de equipes)?
7. Pode-se criar um projeto Supabase separado para capturas com a base fictícia?
8. A sigla AVP corresponde a "avaliação psicossocial" ou "avaliação psicológica"? (A documentação usa os dois nomes.)

## 8. Arquivos produzidos

`README.md`, `01` a `08` (.md), `assets/branding/` (8 arquivos copiados do projeto), `assets/diagrams/` (3 arquivos Mermaid), `assets/screenshots/` e `assets/mockups/` (vazios, com `.gitkeep`).
