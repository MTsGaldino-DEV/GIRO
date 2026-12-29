# Memória compartilhada — GIRO

Atualizada em 23/10/2026. Continuidade entre Claude e Codex.
[Perfil geral](../MEMORIA_COMPARTILHADA.md) · [Catálogo](../CATALOGO_FUNCIONALIDADES.md).

## Entrada e evidências

Ler `contexto_geral.md`, `docs/identidade-visual.md` e esta memória.
O contexto geral é auditoria de 08/09; `docs/contexto-atual.md` é snapshot
mais antigo, de 02/09. Não tratar seus números/estado do banco como atuais.
Analisados manifestos, rotas, componentes, tokens, documentação e Git.
Não houve consulta ao banco, envio de e-mail ou teste de aplicação.

## Propósito e arquitetura

Gestão integrada de requisitos ocupacionais, inicialmente ASO da UEN 211.
Cada vencimento vira tarefa com dono e prazo: supervisor libera o colaborador,
QSMS agenda/acompanha documento, e histórico registra as transições.

- Next 15.5, React 19, TypeScript, Tailwind 4, Supabase SSR/Auth/Storage,
  Radix/shadcn, Zod, Resend e Vercel/cron.
- `app/(app)/qsms/`, `supervisor/`, `admin/`: áreas por papel.
- Dados/regras em `lib/dominio.ts`, `tipos.ts`, `consulta-itens.ts`,
  `consulta-colaborador.ts` e `supabase/migrations/`.
- `lib/supabase/`: separar browser, servidor e cliente administrativo.
- Papéis admin, qsms e supervisor; visibilidade de equipe e regras devem ser
  garantidas também no banco.

## Design que precisa ser preservado

Fonte: `app/globals.css` e `docs/identidade-visual.md`.
Inter no texto, fallback mono JetBrains/Consolas, petróleo `#0E7C74`,
grafite `#23262B`, fundo quente `#F2F1EC`, sidebar `#132523`.

**Regra explícita:** verde, âmbar, coral e vermelho são exclusivos do semáforo
de conformidade. Não usar essas cores em botões, links ou navegação.
Ação e navegação usam petróleo/grafite. O preto de vencido também não é a
cor da sidebar. Ausência de registro tem o mesmo peso operacional de vencido.

Tabelas densas, números tabulares, controles de pelo menos 42 px, foco visível,
movimento reduzido e pesos moderados. A intenção de contraste/status é
específica do GIRO; não aplicar a paleta de status do Warefly por conveniência.

## Referências reutilizáveis

| Fluxo | Onde estudar |
|---|---|
| Pendência com dono, etapa e SLA | `supabase/migrations/0002_maquina_estados.sql`, `lib/dominio.ts`, `components/ficha-item.tsx` e `timeline.tsx`. |
| Painel com filtros e ações por linha | `app/(app)/qsms/page.tsx`, `components/tabela-itens.tsx`. |
| Dashboard com “onde está a bola” | `app/(app)/qsms/dashboard/`, `components/grafico-conclusoes.tsx`. |
| Perfil de colaborador em painel flutuante | `components/perfil/painel-perfil.tsx`, `contexto.tsx`, abas e `botao-nome.tsx`. |
| Edição campo a campo | `app/(app)/qsms/colaborador/[id]/cadastro/campo-editavel.tsx`, `ficha-cadastro.tsx`, `lib/campos-colaborador.ts`. |
| Documentos privados e histórico | `components/perfil/aba-documentos.tsx`, `editar-documento.tsx`, `lib/storage.ts`. |
| Digest semanal por responsável | `lib/email-semanal.ts`, `app/api/cron/email-semanal/route.ts`. |
| Geração periódica de tarefas | `app/api/cron/gerar-itens/route.ts` e migrations de geração. |

## Regras e limites conhecidos

- Comparecimento não é conformidade: só documento/resultado apto resolve a pendência.
- Máquina de estados no Postgres, com responsável, prazo e trilha automática.
  Não duplicar transições só em React.
- Contexto registra janela de geração de 90 dias, semáforo com faixas próprias
  e periódico de 12 meses. Há pendências de negócio sobre periodicidade/AVP,
  clínicas, ausências e saída de inapto; não inventar regra nova.
- Uploads em buckets privados usam URLs assinadas; avaliar quem pode ler cada
  tipo de documento, inclusive supervisor.
- Importação de colaboradores existe desde 03/11/2026
  (`scripts/importar-ativos.mjs`, ver seção no fim). ASOs históricos ainda
  não têm importador: entrada é manual pela base/ASO retroativo.
- Aba Treinamentos e outras lacunas estão documentadas; não prometer treinamento
  funcional por existir uma rota.
- `docs/plano_mvp.md` e `docs/plano_acao_fase.md`, citados por documentação,
  não foram encontrados no inventário atual.

## Comandos e verificações

`npm.cmd run dev`, `npm.cmd run typecheck`, `npm.cmd run build`.
Existe script `lint` (`next lint`); sua execução não foi validada nesta tarefa.
Não há runner unitário no manifesto. Testes E2E com Playwright (03/11/2026):
`npm.cmd run test:e2e` (ou `test:e2e:ui`); config em `playwright.config.ts`,
specs em `e2e/`, só Chromium instalado. Sobe `npm run dev` na porta 3000 ou
reaproveita o servidor já rodando. Hoje há só o smoke da tela de login
(passou); fluxos autenticados ainda não têm sessão de teste.

`scripts/teste-fluxo.mjs` e `teste-rls.mjs` são integração com banco e
criam/alteram dados de teste. Seeds, db-push e crons também têm efeitos reais;
não executá-los como verificação documental.

O contexto antigo lista edição de cadastro “não commitada”; o Git atual já
tem commit de edição campo a campo. Preservar a diferença temporal.
Nesta tarefa foram criados apenas memória e pontos de leitura.

## Retomada — 03/11/2026 (Claude)

- `typecheck` e `build` passaram limpos; `main` sincronizada com `origin`
  (último commit d9a8592, 08/09). Banco não consultado.
- Sem `.vercel/` local: não confirmado se há deploy (pode ser via GitHub).
- `data/Colaboradores_211.xlsx` existe localmente (ignorada pelo Git) — é a
  entrada do importador que ainda não existe.
- Levantamento para produção entregue a Matheus. Bloqueantes: importador da
  base real, ambiente de produção (Supabase + Vercel + env/CRON_SECRET +
  Resend + redirect do Auth), contas reais sem seed. Inconsistência a decidir:
  geração em 90 dias vs. faixa `programar` em 60.
- Mesmo dia: `npm run dev` sobe e `/login` renderiza, mas o host Supabase do
  `.env` dá NXDOMAIN (inclusive em 8.8.8.8/1.1.1.1) — projeto pausado ou
  excluído. Sem banco, nenhum login funciona até restaurar ou criar projeto.
  Matheus restaurou o projeto no mesmo dia; voltou a responder.

## Redesign visual do QSMS — decisões de 03/11/2026

Supervisor fora do escopo por ora. Spec ainda não escrita; mockups locais em
`.superpowers/brainstorm/` (ignorado pelo Git).

- QSMS entra no **Dashboard** depois do login (hoje cai no Painel).
- Sidebar vira **navegação no topo** (faixa escura #132523, cartões sobrepostos
  à faixa, como a referência "Employees" que Matheus enviou); Cadastros e
  Administração em menus suspensos.
- **Painel = grade de cartões** (sem alternar para lista). Cartão: foto,
  nome, cargo, selo de status, vencimento, supervisor, etapa e com quem está.
  Semáforo só no selo.
- **Dashboard = "ação primeiro"**: saudação, 3 números de urgência
  clicáveis, lista "parados há mais tempo" com botão de ação, "onde está a
  bola" (supervisão × QSMS), rosca de status, curva, vencimentos à frente;
  ranking de supervisores no fim (decisão do Claude, a confirmar).
- **Login**: fundo animado "papel de eletro" (grade de ECG, varredura do
  traço, onda saindo do símbolo oficial do GIRO), estrutura da central-neo.
- **Menos texto**: no máximo uma frase sob cada título; explicações em ⓘ.
- **Perfil do colaborador**: deixou de ser gaveta lateral e virou **janela
  ampla no meio da tela** (`DialogContent lado="janela"`: 1040px, altura
  fixa de até 860px, tela cheia no celular). Conteúdo mantido como estava por
  ora; o redesenho do conteúdo continua em aberto no brainstorming.
- **Animações aprovadas e já aplicadas** (commit 97717da, enviado): entrada da página,
  cartão que levanta, números contando (CSS @property), gráficos crescendo,
  pílula deslizante na navegação (hoje na sidebar; migra para o topo),
  barra de progresso no topo ao navegar e barra dentro do botão ocupado
  (`aria-busy` nos botões com `useFormStatus`). Corrigido também erro de
  hidratação preexistente no `<title>` do gráfico de conclusões.
- Lentidão ao trocar de aba: medida em dev, o grosso é compilação sob demanda
  (6–9 s na 1ª visita; 0,4–1,3 s depois). Medir em build de produção antes de
  otimizar.
- `npm run lint` não está configurado (abre assistente interativo).

### Implementado em 03/11/2026 (Claude, sem commit ainda)

Matheus pediu "aplique o que falta" — feito direto, sem documento de spec.

- **Navegação no topo**: `components/barra-topo.tsx` substitui
  `components/sidebar.tsx` (removido). Dashboard e Painel à vista; Cadastros
  e Administração em menus suspensos (Radix); menu da conta à direita
  (trocar senha, sair). Pílula deslizante + sublinhado + sombra no hover
  migrados para o topo. Celular: só ícones.
- **Faixa escura** (histórico, **removida em 17/11/2026**): `.faixa-app` ficava
  abaixo da barra do topo e o cabeçalho da tela se invertia sobre ela. Hoje o
  cabeçalho é grafite sobre o fundo cinza frio (ver "Redesign de UI/UX").
- **Painel em cartões**: `components/grade-itens.tsx` (era
  `tabela-itens.tsx`). Ordenação virou seletor "Ordenar por". Cartão no
  formato da referência (ajuste pedido por Matheus no mesmo dia): foto no
  centro em cima, nome, cargo, selo; supervisor e etapa; no canto, número
  grande de dias até o vencimento (ou "dias vencido"/"sem data"); aviso de
  janela útil num ⓘ ao lado do número.
  `POR_PAGINA` = 24 (divide por 2, 3 e 4 colunas).
- **Dashboard "ação primeiro"**: saudação; 3 números (Vencidos, Sem
  registro, Fora do prazo = `sla_estourado`) — escolha do Claude; parados há
  mais tempo (top 5, botão "Agir"); onde está a bola (supervisão × QSMS);
  curva; rosca de status (`components/rosca-status.tsx`, tons do selo
  misturados via color-mix); vencimentos à frente; ranking por supervisor
  no fim. Os 6 cartões de contagem saíram do dashboard (seguem no Painel).
- **Login "papel de eletro"**: `components/casca-login.tsx` nas três telas
  de acesso (entrar, recuperar, redefinir). `marca-vertical.tsx` removido.
- **QSMS/admin entram em `/qsms/dashboard`** (`rotaInicial`).
- **Menos texto**: `components/info.tsx` (ⓘ com dica em CSS) na faixa de
  aviso, no dashboard e nas descrições de Base, Supervisores, Ausências,
  Usuários e Desligados.
- Correções de passagem: grades com tabela usam `minmax(0,1fr)` (a tabela
  de Supervisores estourava a tela); recuo dobrado no ranking do dashboard.
- Verificado: typecheck e build OK; Edge headless em dashboard, painel,
  menu suspenso, base, supervisores, item, perfil e login (desktop e
  390px). Um aviso de hidratação de id do Radix no menu da conta apareceu
  uma vez durante recompilação do dev e não se repetiu em cargas diretas.
- **Lentidão ao trocar de aba (medida 03/11/2026)**: em dev, a 1ª visita a
  cada tela compila (5–15 s); em `next start` a troca fica em ~0,5 s. Ganho
  aplicado: `middleware.ts` e `obterPerfil` usam `auth.getClaims()` em vez de
  `getUser()` — o projeto assina com ES256, então a assinatura é conferida
  localmente (JWKS em cache) e somem duas idas ao Supabase Auth por clique.
  Resposta do servidor caiu de ~350–470 ms para ~130–220 ms (mediana).
  Acesso revogado continua barrado na hora pela consulta a `perfis.ativo`;
  sessão encerrada em outro aparelho vale até o token vencer (1 h). Ações de
  gravação seguem com `getUser()`. Verificado: login, sair e acesso sem
  cookie voltam para /login. Picos ocasionais de 2–3 s vieram do Supabase.
- Pendente: área do supervisor
  segue com o layout novo mas sem redesenho; redesenho do conteúdo do perfil.

## Base real importada — 03/11/2026 (Claude)

Matheus autorizou trocar os fictícios pela lista `import/ATIVOS 211 -
031126.xlsx` (256 ativos: matrícula, nome, cargo, admissão, CPF, RG).

- Importador: `scripts/importar-ativos.mjs` (`npm run importar -- "<xlsx>"
  [--simular]`). Upsert por matrícula com auditoria campo a campo (origem
  "Importação: <arquivo>"); real ativo fora da lista vira desligado
  (`ativo=false`), não excluído; matrícula ≥ 90000 = seed, é apagada. Roda
  `fn_gerar_itens_pendentes` no fim e limpa arquivos órfãos do Storage.
  Idempotente: 2ª rodada deu 256 "sem mudança".
- Nascimento e local vêm de `data/Colaboradores_211.xlsx` (243 de 256 batem
  por matrícula e CPF), só preenchendo campo vazio. Situação dessa planilha
  antiga **não** é usada (estaria vencida); todos entram `trabalhando`.
  RG não é gravado (sem coluna, sem uso).
- Nomes e cargos ficam como na folha (caixa alta). CPF só dígitos.
- Estado após importar: 256 colaboradores, todos `sem_registro`, 256 itens
  `previsto`; 0 eventos, 0 documentos; Storage vazio. Contas de teste e
  "Supervisor de Teste" mantidos — este agora tem equipe vazia.
- `import/` entrou no `.gitignore` (CPF/RG). `seed:teste` agora recusa
  rodar se houver matrícula < 90000, salvo `--apagar-base-real` (trava não
  executada como teste — o seed é destrutivo).
- **Lacunas para operar**: nenhum colaborador tem supervisor (a lista não
  traz) — os 256 itens estão com dono "supervisor" sem ninguém; sem e-mail
  semanal por supervisor. Faltam também os ASOs anteriores (todos aparecem
  como sem registro) e o polo.

## Fonte documental no SharePoint — levantamento de 03/11/2026 (Claude)

- Origem: OneDrive de Neiliane (DP), compartilhado com Matheus, pasta
  `From G Suite Drive/2 - DEPARTAMENTO PESSOAL/DOCUMENTOS DE EMPREGADOS -
  GC GVA/1 - GV ATIVOS`. Lida pelo conector Microsoft 365 (só leitura;
  acesso por caminho funciona, então o nome da pasta basta como chave).
- 908 itens: uma pasta por pessoa da empresa toda (não só UEN 211), mais
  lixo ("Nova pasta (4..9)", "teste", "ASOS", 2 PDFs soltos) e duplicatas
  com sufixo (`1`, `- FROTA`, `- 211/- 212`, `-1`).
- Cruzamento com `import/ATIVOS 211 - 031126.xlsx` (256 ativos): 245 nomes
  exatos, 9 com grafia diferente (conferir), 2 sem pasta. Resultado em
  `data/mapa_sharepoint_211.csv` (ignorado pelo Git; sem CPF).
- Estrutura típica por pessoa: `ASOS/`, `ATESTADOS/`, `CERTIFICADOS/`,
  `DOCUMENTAÇÃO INICIAL/`, `GESET/` e PDFs soltos (NR10/NR35). Pastas
  novas às vezes têm só `ASO/`. Nomes de arquivo sem padrão
  ("ASO 2026.pdf", "ASO RT 2025.pdf", "ASO -NOME.pdf", JPGs de scanner).
- ASO é PDF escaneado: texto via OCR do Graph sai com ruído (datas
  "05102/26", caixas de tipo de exame ambíguas). Extração automática de
  data/tipo/aptidão exige revisão humana; o ano no nome do arquivo ajuda.
- **Regra de Matheus (05/11/2026): CPF, RG e dados assim nunca entram em
  commit.** Arquivos com esses dados ficam no `.gitignore` (`import/` e
  `data/*.xlsx|csv|json` já estão). Antes de commitar, conferir `git status`.
  Varredura de 05/11 contra CPF/RG reais: nada no histórico nem nos arquivos
  visíveis ao Git; os 11 dígitos de `scripts/seed-teste.mjs` não são reais.
- Pendente (decidir com Matheus): inventário completo de ASOs por pessoa
  (≈500 leituras de pasta) e se o importador lê do SharePoint ou de
  cópia local.
- Decisões de Matheus (03/11/2026): documentos do SharePoint devem ir para
  o GIRO (bucket `documentos` + `documentos_colaborador`). Escopo: ASOs,
  avaliação psicológica e certificados NR. `GESET` = pasta de treinamentos
  (tratar como certificados; ASO lá dentro tende a ser cópia). Documentação
  inicial e atestados ficam fora. Caminho escolhido: Matheus baixa a pasta
  para o PC; Claude escreve importador local (simulação antes, gravação só
  com aval). Conector M365 só lê texto (OCR), não baixa arquivo.
- Download automatizado (03/11/2026, Claude): `node scripts/baixar-sharepoint.mjs
  [--so <matrículas>] [--destino <pasta>]`. Playwright abre o Edge para login
  Microsoft (sessão salva em `%LOCALAPPDATA%\giro-sharepoint-sessao`, fora do
  repo) e baixa via REST do SharePoint a pasta inteira de cada linha de
  `data/mapa_sharepoint_211.csv` para `Área de Trabalho\Colaboradores\<nome
  oficial>` no OneDrive de Matheus. Pula arquivo já existente com mesmo
  tamanho (retomável). Relatório em `data/download_sharepoint_211.csv`
  (ignorado). Resultado 03/11: 254 ok, 2 sem pasta (Helio 32472, Josue 37040),
  ~18.400 arquivos, 7,9 GB. Retenta quedas de conexão; erro grava só a 1ª
  linha (o "Call log" do Playwright vazava cookies de sessão no CSV).
- Planilha ATIVOS 211 (Área de Trabalho e `import/`, 03/11/2026): coluna G
  `supervisor` criada a pedido de Matheus; 28 matrículas com `VICTOR MENEZES DE SOUZA`
  e 32 com `KESIA PEREIRA SUDARIO` (4 casadas por nome parcial: Marcos Junio Passos, Anderson
  Camargo de Souza/Sousa, Jonison Natan, Diogo Rosa),
  demais em branco. As duas cópias são idênticas (Matheus copiou a da Área de
  Trabalho para `import/`); as cópias "(antes supervisor)" não existem mais.
  Ainda não refletido no banco do GIRO.
- 04/11/2026 (Claude, a pedido de Matheus): na coluna G da planilha ATIVOS 211
  (as duas cópias, idênticas), MARCOS ROBERTO BICALHO (40782) foi para
  `VICTOR MENEZES DE SOUZA` e 34 matrículas da lista de Matheus foram para
  `VINICIUS DOS SANTOS`. Esse é o colaborador 23704, Supervisor Comercial II.
  Matheus escreveu "DO SANTOS", mas ficou a grafia oficial. Contagem: Victor 29,
  Vinicius 34, Kesia 32, 160 em branco. O banco segue sem supervisor real (só
  "Supervisor de Teste"; nenhum colaborador vinculado).
- 04/11/2026 (Claude): último ASO de cada pessoa → `Área de Trabalho\ULTIMO ASO
  211.xlsx` (255 linhas: matrícula, nome, data, arquivo lido, observação).
  A data foi lida no documento, não no nome do arquivo. O OCR do Windows
  (pt-BR) não lê a data manuscrita. Por isso o OCR só localiza "DATA:" e a
  data é conferida por leitura visual do recorte; as duvidosas foram cruzadas
  com as datas dos exames do mesmo ASO. Foram considerados os arquivos do ano
  mais recente mais os sem ano; avaliação psicológica (PSIC) ficou fora.
  Resultado: 237 com data (212 em 2026, 24 em 2025, 1 em 2024: Ivanmar
  23569). 18 sem data: 15 sem pasta ASOS, Josue 37040 sem pasta no SharePoint,
  e 2 com ASO inconsistente: Antonio Marcos 24273 (DATA 26/11/26, exames
  26/11/25) e Edgar 26417 (DATA 05/02/25 num "ASO 2026" com exames 05/02/26).
  A pasta do PEDRO ALVES BATISTA tem "THIAGO DA SILVA ASO.pdf", que foi
  ignorado.
- 04/11/2026 (Claude): última avaliação psicológica de cada pessoa →
  `Área de Trabalho\ASO E PSICOLOGICA 211.xlsx`, que traz também o ASO, o
  cargo e o vencimento (avaliação + 2 anos, regra dada por Matheus). Foi
  gravado como arquivo novo porque o `ULTIMO ASO 211.xlsx` estava aberto no
  Excel.
  - Fonte: arquivos PSIC/PISC/AVALIACAO_PSICOLOGICA em qualquer subpasta da
    pessoa. As datas são impressas, e cada uma foi conferida por recorte.
  - Os genéricos "AVALIACAO_PSICOLOGICA.pdf" são atestados de admissão de
    2020 a 2022, escaneados de lado; foram lidos girados e nenhum era mais
    novo que a avaliação escolhida.
  - Correções manuais: MENDERSON ficou com 11/12/2024 (antes saía 2021) e
    VALDEMIR com 19/10/2026.
  - Em 04/11/2026: 11 vencidas, 15 vencem em até 60 dias, 22 em até 6 meses,
    188 em dia e 19 sem avaliação. As sem avaliação são quase todas de
    cargos administrativos; de campo, só DIOGO MAGALHAES e EUZINEY.
  - Pendente: Matheus vai dizer quais cargos exigem avaliação psicológica.
- 04/11/2026 (Claude): Matheus completou à mão o `ULTIMO ASO 211.xlsx`: 17
  datas, com o caminho de cada uma na coluna "Obs.Matheus".
  - Antonio Marcos ficou em 2025 e Edgar em 2026, pela decisão dele.
  - As outras 15 vieram de pastas "ASO" ou "ASO S", que a primeira busca
    pulou por olhar só "ASOS".
  - `ASO E PSICOLOGICA 211.xlsx` foi refeito juntando as datas dele com a
    avaliação psicológica. Só JOSUE 37040 segue sem ASO.
  - Lição: procurar em todas as subpastas, não por nome de pasta.
  - Os 172 arquivos de ASO sem ano no nome, fora de ASOS (GESET e raiz da
    pasta; 235 páginas), foram lidos em 04/11 (OCR com rotação + leitura
    visual). São admissionais e periódicos de 2020 a 2022, mais algumas
    cópias de ASOs de 2026. Nenhum é mais novo que a data da planilha, então
    `ASO E PSICOLOGICA 211.xlsx` está com as datas mais atuais encontradas.
- 04/11/2026 (Claude): datas importadas no banco com `node
  scripts/importar-exames.mjs "import/ASO E PSICOLOGICA 211.xlsx"
  [--simular]`. A cópia da planilha está em `import/`, que é ignorada pelo Git.
  - Gravou 254 eventos de ASO Periódico e 236 de AVP: apto, `estimado = false`,
    com o arquivo de origem nas observações. São idempotentes: rodar de novo
    não duplica nada.
  - Decisão de Matheus: `exige_avp = true` para quem tem avaliação psicológica
    na pasta (236 pessoas), com auditoria "exige AVP". SUBSTITUÍDA no mesmo
    dia, ver "AVP por cargo de campo" abaixo.
  - Os 256 itens 'previsto' gerados na carga dos ativos (vencimento = dia da
    carga, nunca andaram) foram apagados e a fila refeita por
    `fn_gerar_itens_pendentes` (janela de 90 dias): 42 itens de ASO e 29 de AVP.
  - Semáforo do ASO em 04/11: 2 sem registro (Josue 37040, que Matheus mandou
    ignorar por ora, e HELIO RODRIGUES DE SOUZA 32472), 2 vencidos (Ivanmar e
    Maria Aparecida), 6 críticos, 13 em atenção, 6 a programar, 227 ok.
  - Semáforo da AVP: 11 vencidos, 3 críticos, 6 em atenção, 6 a programar,
    210 ok.
  - Pendente: HELIO 32472 saiu da planilha ATIVOS em 03/11, mas segue ativo no
    banco, e importar-ativos ainda não foi rodado de novo.
  - Pendente: os PDFs dos ASOs não foram para o Storage, então os eventos
    estão sem `documento_url`.
- 04/11/2026 (Claude, pedido de Matheus para "editar qualquer dado"):
  - O painel do perfil ganhou um lápis ao lado do nome, que leva à aba Cadastro.
  - Datas de exame passam a ser corrigíveis com lápis em "Exames realizados"
    (painel e tela cheia), só para admin. A Server Action é `corrigirDataExame`
    em `app/(app)/qsms/colaborador/[id]/aso/acoes.ts` e o componente é
    `components/perfil/data-exame-editavel.tsx`.
  - Ao corrigir, o vencimento do item aberto é reposicionado,
    `fn_gerar_itens_pendentes` roda na hora e a mudança vai para a auditoria
    ("data do documento (ASO Periódico)").
  - A tabela ganhou a coluna Requisito (ASO/AVP).
  - Typecheck e `next build` passaram; a tela não foi testada no navegador.
  - Caixa "Avaliação psicológica" (`exige_avp`) na aba Cadastro, no bloco
    Lotação e vínculo. QSMS e admin podem mudar, e ela grava ao clicar.
    - Ao marcar, roda `fn_gerar_itens_pendentes`.
    - Ao desmarcar, cancela via `fn_cancelar_item` o item de AVP em aberto.
    - O histórico registra "exige AVP: sim/não".
  - Painel /qsms voltou de cards para lista (tabela) a pedido de Matheus, com
    a coluna Requisito nova, porque a fila mistura ASO e AVP. O CSS
    `.cartao-item*` ficou, porque o dashboard usa `cartao-item__nome`.
  - Verificado com prints logado como teste.admin. A caixa não foi clicada,
    para não sujar dados reais.
  - Lista do painel:
    - Cabeçalho ordenável por clique (Colaborador, Vencimento, Status, Parado
      há): 1º clique na direção útil, 2º inverte, 3º volta à prioridade. O
      seletor "Ordenar por" saiu.
    - Busca com espera de 300 ms: só dígitos busca matrícula exata ou nome;
      texto busca "contém" no nome. Filtro novo por requisito.
    - "Só SLA estourado" virou "Só parados além do prazo da etapa", com ⓘ.
    - 25 itens por página.
    - Testado no navegador: "marcos", "23569", filtro AVP e ordenação.
  - Contadores por pessoa: a migration `0015_resumo_por_pessoa.sql` (aplicada)
    faz `fn_resumo_status` contar cada colaborador uma vez, no pior status
    entre ASO e AVP. Antes somava linhas (492 "pessoas", 437 em dia).
    `sla_estourado` segue contando itens, para bater com a lista filtrada.
  - AVP por cargo de campo (decisão de Matheus, 04/11, substitui "quem tem
    avaliação"): `exige_avp = true` para cargos INSTALADOR* e SUPERVISOR*
    (228 pessoas). Ficam de fora administrativos, almoxarifes, faxineiras e
    o aprendiz. HELIO 32472 é instalador, mas ficou
    desmarcado porque saiu da planilha. Aplicado por script avulso, com
    auditoria; os 5 itens 'previsto' de AVP de quem saiu foram apagados.
    Diogo Magalhães (39554) e Euziney (39354) entraram como AVP sem registro.
    Conferido com a coluna "AVP" que Matheus criou em
    `import/ATIVOS 211 - 031126.xlsx` (a cópia do Desktop NÃO tem a coluna):
    230 marcados. A única diferença eram os 2 agentes de serviços (Edson 35582
    e Adriana 27926), que a planilha marca; foram marcados no banco, com
    auditoria. A coluna AVP da planilha é a fonte. Hoje: 230 com AVP.
    Semáforo por pessoa: 256 no total, 4 sem registro (Diogo e Euziney na
    AVP; Helio e Josue no ASO), 8 vencidos, 7 críticos, 15 em atenção, 6 a
    programar, 216 em dia.
  - Pendente: os três logins de Matheus (matheusmatheus365, devmatheus94,
    matheus.galdino@engelmig) ainda são `qsms`. A promoção para `admin` foi
    bloqueada pela permissão do Claude Code, e a tela de usuários não troca
    papel.
- 03/11/2026 (fim do dia): a pedido de Matheus, HELIO RODRIGUES DE SOUZA
  (32472) saiu da planilha ATIVOS 211 (as duas cópias, agora 255 pessoas) e de
  `data/mapa_sharepoint_211.csv`. A pasta "HELIO RODRIGUES DO NASCIMENTO" que
  Matheus pôs em `Colaboradores` é OUTRA pessoa (ASO 2021, almoxarife, RG
  diferente) e não está na planilha. Josue Oliveira Silva (37040) segue sem
  pasta no SharePoint. Só ASOs: 1.454 arquivos, ~0,44 GB (todos ≤ 8 MB,
  pdf/jpg/png) — vai para o Storage, não para o Postgres.
- Pendente (Matheus decide em 04/11): o que entra no GIRO. Proposta: importador
  das pastas ASOS com simulação antes de gravar; depois vincular supervisores.
- 05/11/2026 (Claude, a pedido de Matheus): aba `Lista` de
  `import/ATIVOS 211 - 031126.xlsx` atualizada a partir da aba nova `TraceONE`
  (outro sistema de colaboradores) e das correções de Matheus. A cópia do
  Desktop NÃO tem TraceONE nem estas mudanças. Banco não alterado.
  - Agora são 254 pessoas: 194 com `matricula_cemig`, 227 com supervisor.
  - JACKSON ANTUNES MIGUEL DA SILVA (23822) saiu da Lista: Matheus informou que
    deixou a empresa, embora a lista da folha de 03/11 o trouxesse. Segue ativo
    no banco até rodar `importar-ativos`.
  - Supervisor: a TraceONE só preencheu campo vazio. Nas 7 divergências que
    Matheus corrigiu, a Lista estava certa, então o valor existente foi mantido.
    Roberto Carlos (27758) ficou com Pedro por correção dele. "Pedro" na
    TraceONE = PEDRO GABRIEL DE SOUZA.
  - Líderes ficaram sem supervisor: Elton, Pedro e Vinicius apontam para si
    mesmos, Kesia e Victor para "Breno" (gc da TraceONE). BRENO DA ROCHA SANTOS
    (28413) da Lista é instalador sob Elton; não assumir que é o mesmo Breno.
  - Casamento por nome: 158 exatos + 36 por grafia diferente, conferidos um a
    um. Os menos seguros: Edmilson Gois → 23794 e Igor Rittely Silva De Oliveira
    → 32737 (SEGALO na Lista).
  - Técnica: a coluna AVP usa caixa de seleção nativa do Excel
    (`featurePropertyBag`), que o openpyxl perde ao salvar. Editar o XML direto
    ou pelo próprio Excel. A Lista está salva com filtro ativo em Cargo (229
    linhas ocultas).
  - Decisões de Matheus no mesmo dia: Walter (28188) = e238561; Leno (34707) =
    Elen; Guilherme Onorato (33941) = Vinicius. Lucas Gomes Rodrigues (e265578)
    provavelmente não é da UEN 211 e saiu da TraceONE (na Lista nunca esteve;
    LUCAS RODRIGUES DE LAERTE 29672 é outra pessoa). Agora: Lista com 254
    pessoas, 195 com matrícula Cemig, 227 com supervisor; TraceONE com 247
    linhas.
  - Pendente com Matheus: Sidney Gomes da Silva. Ele indicou e230854, que antes
    estava como "já saiu", e não há Sidney na Lista nem nas outras planilhas e
    pastas locais. Sem matrícula Engelmig não dá para criar a linha.
  - Pendentes que Matheus vai resolver aos poucos, com novas listas para bater
    na aba Lista: 21 sem supervisor e as linhas da TraceONE sem par na Lista.
  - Aba `Digiteam` (matrícula Cemig + nome, 269 linhas; o nome vem com a
    matrícula na frente e cortado em 30 letras), batida com a Lista: 32
    matrículas preenchidas (3 por grafia: Felipe Vieira, Mateus Floriano,
    Samella). Agora 227 com matrícula, 27 sem. Confirmou Edmilson e Igor.
  - Emerson (27114) = e249842, confirmado por Matheus. Ele não sabe de onde vem
    e247558, que segue só na TraceONE.
  - Euziney, Leno, Luciano, Menderson, Pedro Gabriel e Vinicius dos Santos não
    constavam na Digiteam; a matrícula deles veio da TraceONE, motivo
    desconhecido. A pedido de Matheus, viraram 6 linhas no fim da aba Digiteam
    com a coluna nova `observacao`. Essas linhas não vêm do sistema Digiteam.
  - Sidney não está mais ativo (Matheus): não entra na Lista.
  - A aba Digiteam agora tem 275 linhas: as 269 do sistema (nada foi retirado,
    Matheus só não quer os sem par incluídos na Lista) e as 6 acima. Coluna nova
    `ativo/inativo`: 227 ativo (estão na Lista), 12 inativo ("já saiu") e 36 em
    branco, sem informação (35 a identificar e Helio). A TraceONE fica como
    está. `e273500 Marcos Vinicius da Silva` segue sem par seguro na Lista.
  - 05/11/2026 (Claude, lista colada por Matheus: 55 nomes "vinculados ao PEDRO
    GABRIEL DE SOUZA"): 53 casaram com a Lista (6 por grafia: Jose Vicente
    Ferreira 26321, Matheus Tiago 29870, Rodrigo Morais 23762, Roberto Carlos
    27758, Wesley 37071, Wesley Levy 26330) e 47 já estavam com Pedro. Gravada
    a coluna H (supervisor) de 6: Walison 26463 e Bruno Chaves 39903 (eram
    VICTOR MENEZES DE SOUZA) e Gabriel Stayner 39219, Douglas 39487, Miguel
    Arcanjo 40324 e Gerildo 39935 (estavam em branco). Contagem na Lista: Pedro
    75, Elton 39, Kesia 38, Vinicius 36, Victor 28, Daniel 11, Elen 4, 23 em
    branco. Gravado direto em `import/ATIVOS 211 - 031126.xlsx` depois que
    Matheus fechou o Excel (só sheet1 e sharedStrings alterados; AVP e demais
    abas intactas). O arquivo provisório "(Pedro)" foi apagado. Sem par na Lista, ficam de fora: Helio Rodrigues de Souza
    (32472, saiu da Lista em 03/11; e223657 na Digiteam) e Kalebe Virgilino da
    Silva (e272766 só na Digiteam, sem matrícula Engelmig para criar a linha).
    22 pessoas (2 inativas) seguem com Pedro na Lista sem estar na lista colada;
    mantidas, aguardando Matheus. Banco não alterado.
  - Pendente: refletir supervisor e matrícula Cemig no banco.
    `scripts/importar-ativos.mjs` não lê esses dois campos, e não há
    `matricula_cemig` no código.

## Planilha `import/ASOS GV 2026.xlsx` — análise de 05/11/2026 (Claude)

Controle mensal de ASOs do QSMS em 2026 (uma aba por mês, a empresa toda).
A análise em si foi só leitura e os PDFs não foram abertos. O que Matheus decidiu
depois está no último tópico desta seção.

- **Filtro**: UEN `21100` (268 linhas) mais `211` (46 linhas, abas de maio a
  setembro), a mesma unidade abreviada, confirmado por Matheus. Total de 314 linhas; 247 dos 256 ativos do GIRO aparecem. Casamento
  por CPF (hash, sem imprimir), matrícula e nome: nenhuma matrícula divergiu.
  51 linhas sem par na base (22 pessoas com demissional em 2026).
- **Armadilhas**: colunas mudam de posição entre abas; há linhas ocultas e
  observações em colunas sem título. Datas com dia ≤ 12 podem estar com dia e mês
  trocados (118 de 314; 22 confirmadas pelo banco). Há 3 anos errados (2027, 2029)
  e 5 datas malformadas. Status com mais de 20 grafias. "Data Agend." é agendamento,
  não data do documento. O status atrasa: 3 das 5 linhas "enviado" antes de
  novembro já têm ASO no banco.
- **Conferência do banco**: das 215 pessoas comparáveis, 141 com data igual, 56
  com até 7 dias de diferença e 18 acima disso (4 explicadas: 3 anos errados e
  24722). Conferir no PDF 31862, 28199 e 24490. "Prox. Exame" é igual ao vencimento
  do GIRO em 20 dos 25 periódicos de nov/dez (1 difere 2 dias, 2 refizeram em
  setembro, 2 sem data): indício a favor dos 12 meses.
- **Resolve lacunas, se o PDF confirmar** (comparecimento não é conformidade):
  ASO de 37040 (05/03/2026), 32472 (06/10/2026; saiu da Lista em 03/11, motivo a
  confirmar) e 24722 (06/05 ou 05/06/2026); AVP de 39354 (11/05/2026) e 39554
  (05/06/2026). 29354 fez exame com AVP em 29/10 e aguarda documento.
- **Demissionais**: 23569, 23485 e 34712 (exame em 04/11/2026, "enviado"). 39943
  em outubro, com UEN em branco nessa linha. Desligados no banco em 05/11 (ver abaixo).
- **Fila real nov/dez** (27 linhas sem "recebido"): 11 sem agendamento, 4 agendadas
  (23916, 23940, 26281, 23793), 9 com data já passada e sem ASO no banco, 3
  demissionais. No GIRO, os 70 itens abertos estão em `previsto`, sem agenda. O
  GIRO pegou 2 vencimentos fora dessas abas: 24273 (26/11) e 32716 (16/12).
- **Av. Psic.**: S indica AVP com aquele exame. Em todas as abas, a AVP do banco
  fica a até 30 dias do exame em 88 de 119 linhas S e 3 de 123 linhas N. Em nov/dez,
  bate com a regra de 2 anos em 13 de 16 S e 9 de 9 N; divergem 23940, 23916 e
  23793. AVP vencida com N em exame de 2026: 26376, 23688, 23802, 29248. 34735
  trocou para instalador com AVP S em 10/09; no GIRO segue almoxarife sem AVP.
- **Outros usos**: clínicas (banco só tem ENGESEG; planilha: ENGESEG 173, CEDOV 53,
  EQUILIBRIO 39, CLIMEP 21, GUANHAES 7, CONAST 4 e avulsas; sem endereço nem
  contato). Tipo do exame e clínica por evento (hoje todos "ASO Periódico" e 0 de
  490 com clínica). Exame real caiu em mediana 17 dias antes do vencimento (p90 =
  38; 5 de 135 acima de 60), dado para a decisão 90 × 60. 6 dos 36 "a identificar"
  da Digiteam têm demissional em 2026 (casamento por nome).
- **Pouco ou nada útil**: Local (valor único; não resolve polo), Férias (só 4 nomes
  digitados ali), E-mail (marca eSocial, fora do escopo), LECOM, Encaminhamento,
  Cargo (a folha prevalece). Supervisor preenche só 2 dos 27 vazios (24722 e 32716)
  além da própria Kesia; 5 divergências, e a Lista prevalece.
- **Decisões de Matheus (05/11/2026)**:
  - Os 4 demissionais ficam inativos. Gravado: `ativo = false` e auditoria, como o
    botão Desligar; os itens abertos ficam e saem da tela. Semáforo por pessoa: 252
    no total, 4 sem registro, 7 vencidos, 7 críticos, 15 em atenção, 6 a programar,
    213 em dia.
  - Os 4 ficam na aba `Lista` (decisão de Matheus). Ela ganhou a coluna J
    `ativo/inativo`: 4 inativos, 250 ativos. Em `import/ATIVOS 211 - 031126.xlsx`, a
    cópia do Desktop não tem. Edição direta no XML, conferida: colunas A a I e demais
    abas sem diferença.
  - `importar-ativos` agora trata "inativo" como fora da lista, para não reativar.
    Simulado, sem gravar: 250 sem mudança, 0 reativados, 2 desligados (32472 e 23822).
  - Hélio 32472: Matheus não sabe por que saiu da Lista. Segue ativo e sem registro
    no banco; `importar-ativos` o desligaria. Jackson 23822 está no mesmo caso.
  - PDFs dos 5 casos (ASO de 37040, 32472, 24722; AVP de 39354, 39554): Matheus não
    localizou. Nada foi registrado, e eles seguem como lacuna.
- **Decisão de Matheus (05/11/2026): as datas lidas nos documentos são a fonte mais
  confiável, e nada as substitui.** A planilha não atualiza etapas nem status e não
  adiciona clínicas. A carga da fila só foi simulada, nunca gravada, e o script foi
  removido. Não propor de novo sem novo pedido.
- Pendente: 7 admissionais sem par na base e sem demissional.

## Versão futura — referência IndexMed (levantamento de 04/11/2026, Claude)

**Decisão de Matheus (04/11/2026): o GIRO segue só com ASO.** Integração
com folha e os módulos abaixo ficam guardados para uma versão futura. Não
abrir esse escopo sem novo pedido.

Referência de sistema: https://indexmed.com.br/home (plataforma SaaS de SST).

### Como a IndexMed integra com Senior/SAP

- Não há conector pronto. Há a API pública **Conecta**: REST, Bearer token
  por integração, limites de chamadas (gravação: 2/s, 3.000/dia). Sem
  webhooks; nenhum endpoint cita Senior/SAP/TOTVS.
- Especificação pública em `indexmed.com.br/conecta/swagger/docs/V1`.
- Truque central: cadastro aceita o **código interno do ERP**
  (`cd_interno_unidade`, `cd_interno_setor`, `cd_interno_funcao`), então a
  folha não precisa conhecer os IDs da IndexMed.
- Folha → IndexMed: empresa, unidade, setor, função, colaborador, afastamento.
  IndexMed → folha: eventos eSocial S-2220/S-2240/S-2210, PDF do ASO,
  prontuário, atestados. Do lado da folha, uma rotina agendada chama a API
  (inferência; o site não detalha).
- A Senior tem o **Integrador SST** (fornecedores homologados por API ou
  arquivo; envia cadastro, recebe eventos eSocial). A IndexMed não estava na
  lista de homologados nem "em homologação" em 04/11/2026. A Senior comprou
  a Salú (saúde ocupacional).

### Caminho de integração para o GIRO (quando voltar ao tema)

A matrícula já é chave única e faz o papel do código interno;
`scripts/importar-ativos.mjs` já faz upsert por matrícula com auditoria.
Degraus: (1) importação agendada de relatório exportado pela folha;
(2) endpoint de entrada com token; (3) expor status do ASO de volta.
Falta saber de Matheus qual é a folha da empresa (Senior, SAP ou as duas).

### Funcionalidades da IndexMed que o GIRO não tem

- Próximas do ASO: periodicidade por cargo/setor/faixa etária com protocolo
  de exames (PCMSO); tipos de exame além do periódico (admissional, retorno,
  mudança de função, demissional); aptidões no ASO (altura, confinado — liga
  com AVP); atestados e afastamentos com dias e custo; treinamentos;
  clínicas, agendamento e guia de encaminhamento.
- Ampliam escopo: app do colaborador (envio de atestado/ASO, CIPA), aviso por
  WhatsApp, assinatura digital de documentos, ficha clínica e prontuário,
  API pública.
- Outro produto (SESMT/consultoria): eSocial, PGR/inventário de riscos e
  GHE, planos de ação, LTCAT, CAT, EPI, máquinas, brigada, psicossocial NR-1
  (COPSOQ, HSE-IT).
- Diferencial do GIRO a preservar: pendência com dono, etapa e prazo,
  supervisor liberando colaborador e "onde está a bola".

## Matrículas CEMIG na planilha — 05/11/2026 (Codex)

- Pedido: atualizar somente matrículas CEMIG faltantes na aba `Lista` de
  `import/ATIVOS 211 - 031126.xlsx`, quando o nome corresponder à lista enviada.
- Preenchidas 2 células por nome completo único correspondente. Matrículas já
  existentes preservadas; nomes sem correspondência segura ficaram sem alteração.
- Verificação da planilha atual: 251 pessoas, 228 com matrícula CEMIG e 23 sem.
  Esses números são do arquivo lido nesta tarefa; registros históricos acima
  descrevem versões anteriores.
- Edição direta do XML: somente `B60` e `B211` de `Lista` mudaram. Comparação
  confirmou todas as demais células e partes do XLSX idênticas, incluindo abas,
  estilos, filtros e caixas de seleção. Integridade ZIP e XML validada.
- Banco, importadores e outras planilhas não alterados. Pendente: identificar
  as matrículas restantes a partir de novas informações; sem associação aproximada.

## Commit do trabalho pendente — 06/11/2026 (Claude)

- Commit local `fe04cb0` (18 arquivos: telas, scripts e migration 0015). Não
  enviado ao `origin`. Sem padrão de CPF no que foi commitado.
- Typecheck passou. Build: 1 falha sem saída registrada e depois 2 execuções
  limpas, causa não identificada; havia `next dev` e servidor na porta 3000
  usando o mesmo diretório.
- Fora do commit: esta memória e `.dev-server.log`/`.prod-server.log`.
- Pendente com Matheus: esta memória traz nomes com matrícula, situação de ASO e
  desligamentos, o que conflita com a regra de não gravar dados pessoais. Decidir
  se ela é commitada, anonimizada ou movida para fora do Git.

## Desenho de telas e papéis — brainstorming de 10/11/2026 (Claude)

Conversa com Matheus, só desenho (nenhum código de produto alterado). Mockups em
`.superpowers/brainstorm/` (ignorado pelo Git): `dashboard-v3.html`,
`radar-v1.html`, `colaboradores-v2.html`. Retomar na **aba 4: Cadastros**.
Produção já existe em https://giro-neon.vercel.app/ (Vercel). Escopo: toda a UEN 211.

- **Papéis**: QSMS é o apoio e hoje faz boa parte do fluxo do ASO; a supervisão é
  quem controla a operação. Decisão final: supervisores e QSMS **leem e gravam em
  tudo** (inclusive cadastro e documentos); histórico de auditoria registra quem mudou.
  Isso exige afrouxar RLS e RPCs hoje restritas à equipe do supervisor.
- **Menu**: volta a ser **sidebar no estilo da NEO** (grupos que abrem/fecham, item
  ativo, cartão do usuário com Senha/Sair), com a identidade do GIRO (#132523, petróleo).
  Substitui a barra no topo de 03/11. Cores de semáforo só para situação do colaborador.
- **Dashboard (aprovado)**: visão da UEN inteira para todos; supervisor pode filtrar
  pela própria equipe. Seis cartões de semáforo (Vencidos, Sem registro, Críticos,
  Atenção, Programar, Em dia); cartões de processo (No radar, Agendados, Parados além
  do prazo, Concluídos no mês); por etapa; "Pendências por responsável" (barra
  Supervisão × QSMS + tabela por responsável); 20 mais próximos de vencer em lista
  rolável; outras métricas (% em dia, tempo médio por etapa, concluídos por mês).
  **Tudo clicável**: ao clicar, abre no fim da página a lista de quem está no número.
- **"Em dia" = não venceu (Matheus, 18/11/2026)**: conta todo colaborador ativo
  menos **vencidos e sem registro** (sem data tem o peso de vencido). Crítico,
  atenção e programar ainda estão no prazo e contam como em dia. Vale para o anel
  da sidebar e "Pessoas em dia hoje" (`pessoasEmDia` em `lib/regras-dashboard.ts`;
  lista em `?detalhe=em_dia`). O cartão verde do semáforo (vence em +90 dias)
  passou a se chamar **"Regular"** para não conflitar.
- **Radar (aprovado)**: entram vencidos, sem registro e quem vence em até 90 dias;
  vencidos e sem registro no topo como prioridade; sai quando há ASO apto novo.
  QSMS vê a UEN inteira, supervisor **só a equipe dele**. Sem coluna "Parado há".
  Botões por linha: **a redesenhar** quando Matheus definir as funcionalidades.
- **Colaboradores (aprovado)**: lista única para todos, com filtros; o supervisor abre
  já filtrado pela própria equipe e pode tirar o filtro. A aba "Minha equipe" deixa de
  existir. Perfil em janela com abas Visão geral, ASO, Documentos, Cadastro, Histórico.
- **Regra de negócio**: radar entra em 90 dias (casar a faixa `programar` da view, hoje
  60, com os 90); periódico = 12 meses.
- **Fonte de colaboradores = CENTRAL-NEO** (`public.colaboradores`: nome, CPF, matrículas,
  cargo, supervisor em texto, ativo). Sem data de último ASO: essa fica no GIRO.
  Proposta (ainda a confirmar): leitura só de leitura, diária e com botão "atualizar
  agora", gravando cópia no GIRO ligada pela matrícula Engelmig; supervisor vem em texto
  e precisa casar com o login. Matheus não entendeu o controle da NEO na 1ª explicação
  e a ordem de execução (sincronização × telas) ficou sem resposta.
- **Entrada contínua** (admissões/desligamentos): por enquanto manual.
- **Pendente**: aba 4 Cadastros (Base, Supervisores, Ausências; minha proposta: Base some,
  Supervisores vira só acompanhamento do vínculo, Ausências fica manual) e aba 5
  Administração; desenhar botões do Radar; tela de início/homepage (Dashboard mantido);
  escrever a especificação em `docs/superpowers/specs/`; depois plano de implementação.
- **Pendente de higiene**: memória compartilhada traz nomes/matrículas de colaboradores
  (conflita com a regra de dados pessoais); decidir anonimizar antes de enviar o commit
  `fe04cb0` ao `origin` (push publica na Vercel).

## Retomada de contexto — 11/11/2026 (Codex)

- Lidos memória local, perfil APPWEB, catálogo, contexto geral, identidade visual,
  instruções locais, documentos históricos e as quatro memórias do Claude do GIRO.
- Ponto de continuidade identificado inicialmente pela memória de 10/11, depois
  corrigido pela conversa do Claude de 11/11: Cadastros e Administração já discutidos;
  retomar ações do Radar. Ver decisões recuperadas abaixo.
- Conferência estática: layout ainda usa `BarraTopo`; guardas de acesso e políticas
  do banco ainda separam QSMS e supervisor. Sidebar, Radar, lista compartilhada de
  colaboradores e permissões ampliadas do desenho recente ainda não implementados.
- Existem importadores de ativos e exames e 15 migrations. O importador de ativos
  ainda não lê supervisor nem matrícula CEMIG. A view mantém `programar` em 60 dias,
  enquanto a geração de itens usa 90; alinhar conforme decisão de 10/11.
- Git local: `main` um commit à frente de `origin/main`, com `fe04cb0` no topo;
  memória já modificada e dois logs não rastreados antes desta leitura.
- Sem novas decisões funcionais. Nenhuma consulta ao banco, execução de aplicação,
  teste, importação, commit ou push nesta retomada; apenas leitura e este registro.
  Contagens operacionais e disponibilidade da produção não foram revalidadas.

## Cadastros e Administração — decisões de 11/11/2026 recuperadas do Claude

Matheus informou que Cadastros já havia sido decidido. Lida a conversa local do
Claude de 11/11 (sessão `5308c2e8-efb7-4538-9bd5-0e31b398ca12`). Ao final,
Matheus pediu atualização desta memória, mas a sessão atingiu o limite de uso
antes de fazê-la. Este registro substitui as pendências anteriores sobre esses temas.
Nenhuma implementação é autorizada apenas por esta recuperação de contexto.

- **Colaboradores / CENTRAL-NEO:** Matheus escolheu expressamente que o GIRO também
  escreva na NEO. QSMS e supervisores poderão criar colaboradores e corrigir cadastro
  pela tela Colaboradores. Não retomar a proposta de integração somente de leitura
  como se fosse a escolha atual.
- Desenho consolidado na conversa: lista única com filtros e filtro inicial da equipe
  do supervisor; gravação na NEO pelo servidor, com validação de identificadores e
  histórico das alterações. ASO, AVP, documentos, ausências e foto ficam no GIRO,
  ligados ao cadastro pela matrícula Engelmig. Desligamento preserva histórico,
  usando `ativo = false` e data de desligamento. Base deixa de ser tela separada;
  lançamento do último ASO fica no perfil. Matrícula imutável foi sugestão inicial
  do Claude, sem confirmação específica; não tratar como regra aprovada.
- **TraceOne:** fora da integração do GIRO. Matheus confirmou que o cadastro lá é
  necessário só para quem terá medidores; não escrever nos dois bancos pelo GIRO.
- **Supervisores — aprovado expressamente:** o texto da NEO é a fonte para vincular
  automaticamente a equipe à conta do supervisor. A tela Supervisores passa a
  conferir nomes sem vínculo e permitir resolver pendências. No cadastro do
  colaborador, escolher supervisor numa lista para evitar grafias diferentes.
- **Ausências:** calendário de férias por colaborador foi colocado por Matheus em
  ideias futuras, fora do foco atual. O Claude propôs manter registro manual no
  perfil e bloqueio de agendamento em ausência, retirar a tela própria do menu e
  adicionar filtro Ausentes. Não houve aceite explícito separado desse pacote;
  preservar a distinção entre proposta e decisão de adiar o calendário.
- **Administração — aprovado expressamente:** Desligados vira filtro em Colaboradores,
  com reativação; Gestão de usuários continua exclusiva do admin, incluindo troca
  de papel e vínculo do supervisor ao criar login. QSMS e supervisores não criam
  contas. A administração permanece com o responsável atual.
- **Ponto real de retomada: botões por linha do Radar.** Última proposta do Claude,
  ainda sem resposta: botão principal conforme etapa (pedir data, informar data,
  agendar, enviar à clínica, registrar resultado, anexar ASO/concluir, registrar
  tratativa); menu secundário para cancelar, devolver, perfil e histórico.
  Ambos os papéis operacionais podem agir; a indicação do responsável orienta
  quem deveria agir. Não considerar essa sequência aprovada nem inventar a saída
  do estado inapto. Depois, consolidar especificação e plano de implementação.
- Esta recuperação alterou somente a memória. Sem consulta a banco, mudança de
  produto, teste, commit ou push. Histórico de outros projetos não foi alterado.

## Ações do Radar e quem faz cada etapa — decisões de 13/11/2026 (Claude)

Só desenho; nenhum código alterado. Todas as ações já existem como Server Actions
em `app/(app)/qsms/acoes.ts` sobre funções do banco (`fn_solicitar_data`,
`fn_propor_data`, `fn_agendar`, `fn_enviar_clinica`, `fn_registrar_desfecho`,
`fn_concluir_item`, `fn_encerrar_inapto`, `fn_cancelar_item`,
`fn_devolver_ao_supervisor`, `fn_registrar_comparecimento`). Hoje só
`fn_propor_data` e `fn_registrar_comparecimento` aceitam o supervisor; as demais
exigem `fn_e_qsms()`.

- **Decisão expressa de Matheus:** o retorno da clínica é do **supervisor**. O
  colaborador volta, avisa se está tudo bem e entrega os documentos.
- **Decisão expressa:** o documento é anexado no mesmo momento do resultado, no
  botão **Registrar resultado**. A etapa "Aguardando documento" sai do fluxo normal.
- **Decisão expressa:** depois de concluído, o **QSMS lança o ASO no GESET**.
  Tarefa posterior, que não trava a conclusão.
- Desenho do botão (palpite do Claude, a confirmar): desfecho "fez e apto" exige
  ASO (anexo e data do documento) e conclui o item no mesmo passo, reiniciando os
  12 meses. Os outros desfechos não pedem documento (faltou, incompleto e retorno
  voltam ao supervisor; inapto trava).
- Responsáveis por etapa: Pendente (pedir data) QSMS; Data solicitada (informar
  data) supervisor; Data proposta (agendar) QSMS; Enviado à clínica (registrar
  resultado) supervisor; Inapto em tratativa QSMS. **Palpites sem confirmação:**
  Agendado/Enviar à clínica ser do QSMS e a tratativa do inapto ser do QSMS.
- **Trabalho de banco implícito:** abrir `fn_registrar_desfecho` e a conclusão ao
  supervisor; criar transição direta `enviado_clinica` → `concluido` num passo
  único (resultado + documento + conclusão), hoje só existe via
  `aguardando_documento`; atualizar `ETAPA_ACAO` em `lib/dominio.ts`, que ainda diz
  "lançar no GESET" na etapa de documento. Casa com a decisão de 10/11 de afrouxar
  RLS/RPCs para supervisor e QSMS.
- Menu secundário proposto (palpite): cancelar, devolver ao supervisor, informar
  dados ao supervisor, perfil e histórico.
- **Decisão expressa:** o GIRO guarda se o ASO foi lançado no GESET. Desenho
  (palpite do Claude): marca por ASO concluído, com quem marcou e quando, filtro e
  contador de "falta lançar no GESET" para o QSMS. Exige campo novo no banco e
  auditoria. Detalhe de tela em aberto.
- **Tela de início — aprovada por Matheus (13/11/2026):** sem tela nova. QSMS e
  admin entram no Dashboard (ganha cartão "Falta lançar no GESET"). Supervisor
  entra no Radar filtrado na equipe, com faixa "Para você agir" no topo (fila de
  informar data e fila de registrar resultado, com contagens); Dashboard segue no
  menu com filtro na equipe dele. Reaproveita `rotaInicial`; a faixa é a única
  peça nova.
- **Especificação 1 escrita (13/11/2026), aguardando aprovação de Matheus:**
  `docs/superpowers/specs/2026-11-13-telas-e-fluxo-design.md` (telas e fluxo:
  sidebar, Dashboard, Radar, Colaboradores, permissões, GESET, faixa de 90 dias).
  A especificação 2 será a integração com a CENTRAL-NEO (ordem decidida por
  Matheus). Seção 12b lista as calls do Claude a conferir. Não commitada.
  **Decisão expressa (13/11):** carga inicial da marca do GESET: "lançado" =
  pessoa regularizada; entram como já lançados quem tem mais de 90 dias de prazo,
  os demais ficam como "falta lançar". A marca vale para ASO e AVP (decisão
  expressa). Nada implementado.
- **Especificação 1 aprovada por Matheus (13/11/2026).** Plano escrito em
  `docs/superpowers/plans/2026-11-13-telas-e-fluxo.md` (16 tasks, migrations 0016
  a 0019, fases A banco, B casca, C Radar/fluxo, D Dashboard/Colaboradores).
  Aguardando revisão de Matheus e escolha do método de execução. Nada
  implementado, nada commitado.
- **Execução do plano — 13/11/2026 (Claude, subagent-driven, na `main` local,
  sem worktree por escolha de Matheus; sem push).** Fase A concluída e
  **migrations 0016 a 0019 aplicadas ao banco real** (Matheus autorizou por
  tarefa). Commits locais b1896c7..a24f5f1.
  - 0016: `fn_e_operador()` (admin, qsms, supervisor ativos). Funções do fluxo
    e políticas de colaboradores, eventos, itens, ausências, documentos,
    auditoria, histórico e buckets `asos`/`documentos`/`fotos` passam a aceitar
    o operador; clínicas e comunicação CEMIG também. Perfis, supervisores,
    tipos e alertas seguem restritos. Leitura de `documentos`/`fotos` no
    Storage estava aberta a qualquer autenticado e foi fechada.
    Pendências conhecidas: `perfis_escrita_qsms` ainda deixa QSMS escrever
    perfis (pré-existente); políticas `for all` dão DELETE direto ao
    supervisor (decisão consciente pendente); `scripts/teste-rls.mjs` foi
    removido (cobria o isolamento por equipe antigo; `teste:permissoes` o
    substitui).
  - 0017: `programar` = 90 a 31 dias, `ok` > 90. Efeito real na hora: 15
    pessoas passaram de Em dia para Programar (208→193 em dia, 11→26
    programar). README e contexto_geral foram atualizados em 13/11.
  - 0018: `fn_registrar_resultado` (resultado + ASO + conclusão em passo único,
    só para "fez e apto"), transição `enviado_clinica`→`concluido`, e `dono` de
    `enviado_clinica` = supervisor. Produção tinha 0 itens em
    `aguardando_documento`, 79 previstos e 2 cancelados.
  - 0019: marca "lançado no GESET" em `eventos_requisito`
    (`geset_lancado_em`/`geset_lancado_por`), `fn_marcar_geset`, view
    `vw_pendencias_geset`. Carga inicial: 404 já lançados (vencimento > 90 dias,
    com 404 linhas de auditoria "carga inicial") e 78 pendentes (73 visíveis na
    view; 5 são AVP de quem não exige AVP).
  - Testes de banco (rollback, sem resíduo): `npm run teste:permissoes`,
    `teste:semaforo`, `teste:geset`. O banco é um só; nunca rodar `db:push` sem
    `--only`.
  - 0020 (autorizada por Matheus à parte): `fn_registrar_resultado` passa a
    travar a linha do item (`for update`) contra duplo envio.
  - **Fases B a D concluídas no código (commits locais b1896c7..02ef7d4, 24
    commits, nada enviado ao `origin`).** Telas: sidebar no estilo NEO
    (`components/sidebar.tsx`, a barra do topo saiu); rotas `/dashboard`,
    `/radar` e `/colaboradores` (as antigas `/qsms`, `/qsms/dashboard`,
    `/supervisor`, `/qsms/base` e `/admin/desligados` redirecionam por 307 em
    `next.config.mjs`; as páginas de item e de perfil não mudaram de rota);
    entrada por papel (supervisor no Radar, QSMS/admin no Dashboard).
    Radar: entra vencido, sem registro e quem vence em até 90 dias (sem
    cancelados), filtro "Minha equipe / Todos", botão principal por etapa com
    menu secundário, "Registrar resultado" com o ASO anexado (supervisor),
    faixa "Para você agir", segmento "Falta lançar no GESET" com marcar e
    desfazer. Dashboard: seis cartões de semáforo, cartões de processo, por
    etapa, pendências por responsável, 20 mais próximos, métricas, e tudo
    clicável por `?detalhe=`; rosca, "vencimentos à frente" e "parados há mais
    tempo" saíram (Matheus confirmar). Colaboradores: lista única com
    filtros, Desligados com Reativar; controles que eram só de admin
    (desligar, data de exame, campos de identidade) estão abertos a todo
    operador. Base saiu: o "Lançar exame anterior" mora na aba ASO do perfil.
  - Verificação final (13/11): typecheck e build limpos; e2e 13/13 (a 1ª
    rodada teve 4 timeouts por compilação fria do `next dev`); testes puros
    `acoes`, `consulta`, `faixa`, `geset-ui`, `dashboard` e `colaboradores`
    passam; testes de banco `permissoes` 37/0, `semaforo` 16/0, `geset` 34/0;
    resíduo de teste no banco: 0.
  - **Avisos para a implantação:** (1) em produção nenhum colaborador tem
    `supervisor_id` (252 "Sem supervisor") nem polo; "Minha equipe" mostra
    vazio para supervisores reais até vincular (tela Supervisores já vincula;
    vínculo automático pela NEO é a especificação 2). (2) Qualquer operador
    pode editar matrícula/CPF/UEN/nome; trocar matrícula reaponta ASOs e
    documentos (há auditoria com valor anterior). (3) Desfecho diferente de
    "fez e apto" não leva documento; `fn_registrar_desfecho` não trava a linha
    (mesma corrida teórica, estado final igual). (4) "Minha equipe" do
    Dashboard só foi validada pela agregação, sem equipe real. (5) Não há
    coluna de data de desligamento (Desligados mostra só o rótulo).
  - **Revisão final e onda de correções (13 a 16/11/2026).** A revisão do
    conjunto achou problemas e foram corrigidos (commits b749e6a, 971760b,
    708ba49, 35ab2c8 no app; 47473f7, c71d2ac, 36060ff, fc6f033 no banco/app):
    - **0021 (aplicada ao banco real, autorizada por Matheus):**
      `fn_concluir_item` exige documento para apto e apto com restrição;
      `fn_registrar_desfecho` recusa `fez_apto`; `fn_registrar_comparecimento(true)`
      é recusado (o fluxo é "Registrar resultado"); `fn_registrar_aso_retroativo`
      ganhou `p_documento_url` obrigatório (assinatura antiga removida). Operador
      não tem mais INSERT/DELETE em `eventos_requisito`, `itens_pendencia` e
      `colaboradores`; UPDATE só por coluna (eventos: `data_documento`,
      `data_realizado`; itens: `data_vencimento`; colaboradores: as colunas que
      o app edita); DELETE só em `ausencias` e `documentos_colaborador`. Escrita
      em `perfis` só do admin. Storage `asos`: delete só do dono ou do QSMS.
    - **0022 (aplicada, autorizada por Matheus):** UPDATE no bucket `asos` só
      do QSMS/admin (antes qualquer operador movia ou sobrescrevia o ASO de
      outro e apagava em seguida).
    - **Decisões de Matheus na onda:** "Lançar exame anterior" fica aberto a
      todos os operadores, com o PDF do ASO obrigatório; o Dashboard continua
      sem rosca, "vencimentos à frente" e "parados há mais tempo"; a
      autorização para aplicar 0020, 0021 e 0022 no banco real.
    - Testes de banco agora: `permissoes` 66/0, `semaforo` 16/0, `geset` 34/0,
      sem resíduo. Rollback das migrations 0021 e 0022 guardado fora do repo
      (scratchpad da sessão). `scripts/teste-fluxo.mjs` está obsoleto (marcado).
    - **Aviso de implantação:** o app publicado (antes do push) erra em três
      pontos porque o banco já está na 0021: botão antigo "fez apto"
      (`fn_registrar_desfecho`), "compareceu" e "lançar exame anterior" (função
      antiga removida). Por isso o `git push` deve sair logo após a decisão.
      Reaplicar a 0004 ou a 0016 sozinha reabre políticas; depois, reaplicar
      0021 e 0022. Matheus deve confirmar os backups do Supabase (não dá para
      verificar por SQL).
    - **Adiado (menores):** operador ainda pode gravar data futura em
      `data_documento`/`data_vencimento` por escrita direta (sem auditoria);
      caminho do documento só é checado como não vazio, sem conferir o objeto
      no bucket; QSMS/admin podem mover objeto do `asos` para o bucket
      `documentos`.
  - **Pendente:** confirmação dos backups por Matheus, autorização para
    `git push` (publica na Vercel), vincular supervisores às equipes
    (`perfis.supervisor_id`) antes de usar, e a especificação 2 (integração com
    a CENTRAL-NEO). O ledger do plano está em
    `.superpowers/sdd/2026-11-13-telas-e-fluxo/progress.md` (ignorado pelo Git).

## Integração com a CENTRAL-NEO — especificação 2, fase 1 (16/11/2026, Claude)

- **Decisão:** o cadastro de colaboradores passa a ter fonte única na NEO
  (`c:\APPWEB\central-neo`). O GIRO guarda uma cópia ligada por
  `colaboradores.neo_id` e, **na fase 1, só lê**. Fases: 1 leitura e
  sincronização; 2 escrita na NEO (com histórico lá); 3 acabamento (página de
  estado, selo de fora de sincronia). As fases 2 e 3 dependem do relatório real
  da primeira carga. Spec: `docs/superpowers/specs/2026-11-16-integracao-central-neo-design.md`;
  plano: `docs/superpowers/plans/2026-11-16-integracao-central-neo-fase-1.md`.
- **Donos dos campos:** NEO = nome, cpf, matrículas, cargo, base, admissão,
  desligamento, ativo, supervisor (texto). GIRO = foto, exige_avp, situação,
  polo, local, nascimento, uen; `supervisor_id` é derivado do texto.
- **Construído (commits locais, nada empurrado):** função de leitura
  `giro-colaboradores` na NEO (só `listar`, segredo `GIRO_INTEGRACAO_SEGREDO`;
  pasta `supabase/` da NEO fica fora do Git); migrations 0023 (colunas,
  `supervisor_apelidos`, `neo_sincronizacoes`, normalizador) e 0024
  (`fn_sincronizar_neo`, modo relatório sem gravar); `lib/neo.ts`,
  `lib/sincronizar-neo.ts`, cron `/api/cron/sincronizar-neo` (08:30 UTC),
  botão "Atualizar agora", seção de nomes de supervisor sem vínculo,
  `scripts/neo-primeira-carga.mjs` (relatório por padrão).
- **Ainda NÃO feito (depende de Matheus):** deploy da função na NEO e definição
  do segredo; aplicar 0023 e 0024 no banco real (ensaiadas em transação
  desfeita, 87/0); relatório real da primeira carga; aplicar a carga (exige
  backup do Supabase confirmado). **Ordem:** aplicar 0023/0024 ANTES de
  publicar (a ficha do colaborador seleciona colunas novas).
- Achado que vale lembrar: no Supabase, `revoke ... from public` não tira o
  EXECUTE do `anon` (privilégio padrão direto); toda função nova precisa de
  `revoke ... from public, anon`.
- **Pendência de segurança achada (anterior à integração, não corrigida):** o
  `anon` executa 25 funções `SECURITY DEFINER` antigas; 24 têm guarda por
  papel/uid, mas `fn_gerar_itens_pendentes()` não tem. Quem tiver a anon key
  (pública no navegador) pode disparar a geração de itens (idempotente, mas é
  escrita). Correção para uma migration futura: `revoke execute ... from anon`
  nas funções que o app chama só logado, e da que só o cron usa.
- **Revisão final da fase 1 (16/11/2026) e correções:** a função da NEO precisa
  ser publicada com `--no-verify-jwt` (sem isso o Supabase responde 401 ao
  GIRO). `fn_sincronizar_neo` e `fn_registrar_falha_neo` agora só executam pela
  service role (as Server Actions conferem o operador e passam `p_usuario_id`).
  Aplicar com origem `cron`/`manual` só é aceito depois de uma primeira carga
  concluída (erro 55000). Novas divergências no relatório: `nome_diferente` (sem
  CPF para confirmar) e `matricula_duplicada_na_neo`. Ordem obrigatória:
  0023 → 0024 → deploy da função → relatório local → carga → push.
- **0023 e 0024 aplicadas no banco real em 16/11/2026** (autorizadas por
  Matheus); `teste:neo-sync` 95/0 sem ensaio, permissões 66/0, semáforo 16/0,
  geset 34/0. Faltam: deploy da função na NEO com `--no-verify-jwt` e o segredo,
  relatório da primeira carga, carga, push.
- **17/11/2026 — `.env.local`:** Matheus copiou para o GIRO as variáveis do
  projeto NEO (`NEO_SUPABASE_SERVICE_ROLE_KEY`, `NEO_DB_PASSWORD`,
  `NEO_DATABASE_URL`, `VITE_NEO_*`). A integração NÃO usa nenhuma delas: usa só
  `NEO_INTEGRACAO_URL` = URL da Edge Function
  (`https://dxcxoimvweeggrvtbmxb.supabase.co/functions/v1/giro-colaboradores`,
  não o site `central-neo.vercel.app`) e `NEO_INTEGRACAO_SEGREDO`, ainda ausentes.
  A chave de serviço da NEO no GIRO contraria a abordagem B (porta estreita):
  não levar para a Vercel; recomendado tirar do `.env.local`.
- **17/11/2026 — função publicada e primeira carga APLICADA (autorizada por
  Matheus).** Matheus publicou `giro-colaboradores` (com `--no-verify-jwt`) e criou
  o segredo nos dois lados. Conferido: 401 sem segredo e com segredo errado; com o
  certo, 311 cadastros lidos. Backups antes de aplicar, fora do repo:
  `C:\APPWEB\GIRO-backups\giro-public-antes-carga-neo-2026-11-17.json` (todas as
  14 tabelas do schema public; o backup automático do Supabase não pôde ser
  conferido, o CLI não tem acesso ao projeto do GIRO) e
  `...\colaboradores-antes-carga-neo-2026-11-17.json` (do script). Resultado:
  251 de 252 ativos ligados por matrícula, 228 com Matrícula CEMIG preenchida,
  0 divergências, 60 linhas da NEO com matrícula não numérica, 5 ativos do GIRO
  fora da NEO, 0 bases. Segunda rodada: 251 já iguais, nada alterado.
  7 nomes de supervisor da NEO sem vínculo (245 pessoas): basta cadastrar os 7
  supervisores no GIRO com o mesmo nome. Os scripts leem só `.env`: as variáveis
  NEO_INTEGRACAO_* estão só no `.env.local` (passadas pelo ambiente na carga).
  Faltam: variáveis na Vercel; cadastrar os 7 supervisores.
- **17/11/2026 — feito:** Matheus cadastrou os 7 supervisores e atualizou; equipes
  preenchidas pela NEO (Pedro 75, Elton 41, Kesia 38, Vinicius 38, Victor 31,
  Daniel 12, Elen 6; 11 sem supervisor). A conta de Matheus
  promovida a `admin` (pedido de Matheus, update direto em `perfis`).
- **17/11/2026 — variáveis NEO_INTEGRACAO_* postas na Vercel por Matheus.** Falta
  confirmar em produção: redeploy (variável nova só vale em deploy novo) e um
  "Atualizar agora" — conferir em `neo_sincronizacoes` uma linha `manual` sem
  erro depois disso; depois, a do cron (08:30).
  **18/11: cron de produção rodou sem erro** (09:29 UTC; o `schedule` da Vercel é
  UTC, então "08:30" = 05:30 de Brasília, com até ~1h de atraso no plano Hobby).
  Atenção: com essa folga, a ordem "sincronizar antes do gerar-itens (09:00 UTC)"
  não é garantida.
- **Exclusões (17/11/2026):** `components/botao-excluir.tsx` (confirmação do
  navegador). Gestão de usuários: "Excluir" (admin; apaga a conta do Auth, perfil
  em cascata; recusa a própria conta; quem tem histórico — eventos, histórico,
  auditoria, documentos — o banco recusa e a tela orienta "Desativar").
  Supervisores: "Excluir" (QSMS/admin; recusa se houver login de supervisor
  ligado; equipe volta a "Sem supervisor"; apelidos e alertas em cascata).
  Testado no navegador: Victor (com login) recusado; acesso e registro do
  "Supervisor de Teste" excluídos a pedido de Matheus. Excluir colaborador NÃO
  foi feito: o caminho é Desligar (preserva o histórico de ASO).
- **Dashboard e Radar (17/11/2026):** Dashboard em duas colunas independentes
  (cartão curto não deixa buraco; no celular `contents` + `order` mantém a
  ordem). Mini legenda do semáforo sob os 6 cartões (`.legenda-status`). Radar:
  a faixa "Para você agir" e o seletor "Etapa" viraram 7 cartões de etapa
  (histórico: os cartões, `cartoes-etapa.tsx`, foram **substituídos em
  17/11/2026 pelas abas de etapa** `components/radar/abas-etapa.tsx`; ver
  "Redesign de UI/UX"). Selects do Radar
  viraram pílulas (`components/filtro-suspenso.tsx`, Radix dropdown; referência
  ListaSuspensa da NEO); "Só parados" virou pílula interruptor.
  `faixa-para-voce.tsx` removido.

## Responsividade das telas de cadastro — 17/11/2026 (Claude)

- Causa: `.tabela` impõe `min-width: 1000px` e 310px na 1ª coluna (feita para o
  Radar). Em Supervisores a 1ª coluna era o checkbox; em Ausências e Usuários a
  tabela ficava num container de 900px ao lado do formulário.
- Novo modificador `.tabela--compacta` (Supervisores, Ausências, Usuários): sem
  largura mínima; colunas secundárias `hidden sm:table-cell` com o resumo
  embaixo do nome no celular. `.tabela--responsiva` (lista de Colaboradores):
  igual à `.tabela` no desktop, compacta abaixo de 1024px (status visível sem
  rolar de lado).
- Supervisores: cartões "Cadastrar" e "Equipes" em cima (2 colunas a partir de
  md), lista de vínculo na largura toda (referência: Colaboradores da NEO); cada
  equipe é link que filtra a lista. Ausências/Usuários: formulário ao lado só a
  partir de xl, em 2 colunas no tablet; botões Remover/Desativar viraram
  `btn--secondary btn--sm`; papel e situação em `.etiqueta` (nunca semáforo).
- `.cabecalho-pagina::before` estende a faixa escura atrás do cabeçalho quando
  ele quebra em várias linhas (no celular o "Atualizar agora" ficava branco
  sobre claro).
- Verificado com Playwright logado como admin (link mágico pela service role,
  sem e-mail) em 390/820/1440px: nenhuma rolagem horizontal em supervisores,
  ausências, usuários, dashboard, radar, colaboradores, conta/senha, base,
  desligados. `tsc` limpo. Pendente: Radar no celular continua rolando a tabela
  de lado (status fora da tela) — decisão antiga do CSS, revisar depois.

## Assinatura do logo maior no login — 17/11/2026 (Claude)

- Pedido de Matheus: aumentar um pouco "Gestão integrada de requisitos
  ocupacionais" na tela de login. Em `public/logo-giro.svg` e
  `logo-giro-negativo.svg` a assinatura foi de 11,5 para 13,5 (y 80→81) e o
  viewBox de 420 para 450 de largura, para o texto caber. Para o símbolo e o
  "GIRO" manterem o tamanho, a largura exibida subiu na mesma proporção:
  painel 210→225px (`components/casca-login.tsx` e `.login-painel__logo`),
  celular 168→180px. Os dois SVGs só são usados nas telas de acesso.

## PDFs dos ASOs anexados aos colaboradores — 17/11/2026 (Claude)

- Pedido de Matheus: anexar o ASO de cada colaborador e permitir baixar no app.
- `scripts/importar-documentos-aso.mjs [--simular] [--pasta <Colaboradores>]
  [--manuais data/aso-arquivos-manuais.csv]`: para cada evento de ASO Periódico
  com `documento_url` vazio, acha o arquivo na cópia local
  (`Área de Trabalho\Colaboradores\<nome>`), envia ao bucket `asos` em
  `<colaborador>/aso-importado-<evento>.<ext>` e grava o caminho no evento, com
  auditoria `anexou` / "documento do ASO" (origem "Importação: pastas do
  SharePoint"). O nome do arquivo vem da observação gravada por
  `importar-exames.mjs`; as 17 datas completadas à mão (sem nome) usam o mapa
  `data/aso-arquivos-manuais.csv` (ignorado pelo Git; tem nomes). Retomável.
- **Aplicado ao banco real em 17/11/2026:** 254 anexados, 0 falhas; agora 255 de
  255 eventos de ASO têm arquivo (71 MB no bucket). Relatório para conferir ou
  desfazer: `data/importacao-documentos-aso.csv` (ignorado).
- Escolha do Claude a conferir: DOUGLAS NATANAEL COSTA (39487) tem dois ASOs
  de 2026 na pasta; foi usado "ASO - DOUGLAS NATANAEL (CORRETO).pdf".
- Tela: aba ASO do painel e página cheia mostram "Abrir" e "Baixar" por exame
  (`components/links-documento.tsx`; `urlParaBaixar` e `nomeArquivoExame` em
  `lib/storage.ts`, que acrescentam `download=` à URL assinada → nome
  "ASO Periodico DD-MM-AAAA.pdf"). Typecheck limpo; download conferido por
  fetch (200, `attachment`); não conferido no navegador.
- Pendente: AVP (236 eventos, todos sem arquivo) pode usar o mesmo caminho se
  Matheus quiser; ASOs antigos (histórico das pastas) não foram enviados.
  Nada commitado.

## Tela de Tratamento, AVPs anexados, polo fora das telas — 17/11/2026 (Claude)

- **AVPs anexados (pedido de Matheus):** `importar-documentos-aso.mjs` ganhou
  `--requisito avp`; aplicado ao banco real: 236 de 236 anexados, 0 falhas.
  Agora todo evento de ASO e de AVP tem arquivo. Relatório:
  `data/importacao-documentos-avp.csv` (ignorado).
- **Tela de Tratamento (`/admin/tratamento`, só admin, item "Tratamento" no grupo
  Administração).** Spec `docs/superpowers/specs/2026-11-17-tela-tratamento-design.md`
  (aprovada pela maquete); plano `docs/superpowers/plans/2026-11-17-tela-tratamento.md`.
  Lista calculada na hora, sem migration (`lib/consulta-tratamento.ts`, teste
  `npm run teste:tratamento`): uma linha por lacuna — sem supervisor (escolher e
  salvar na linha, via `vincularColaborador`), sem ASO / sem AVP (abre o painel na
  aba ASO), fora da NEO (abre o Cadastro). Ao fechar o painel a lista recarrega.
  Em 17/11: 19 linhas (10/2/2/5). Fora de propósito: vencimentos (Radar), GESET,
  foto. Escolha de supervisor feita aqui é sobrescrita pela sincronização se o
  texto da NEO apontar outro supervisor.
- **Polo saiu das telas (decisão de Matheus: ninguém tem polo):** filtro do Radar,
  `obterPolos`, filtro `polo` de `consulta-itens`, cabeçalhos do perfil/item,
  campo do cadastro (`CAMPOS_COLABORADOR`) e Supervisores. Visão geral mostra
  "UEN". A coluna `colaboradores.polo` continua no banco; o Histórico ainda
  rotula mudanças antigas de polo.
- **Páginas centralizadas:** Gestão de usuários, Ausências, Trocar senha e página
  do item ganharam `mx-auto` (Matheus aprovou: "melhorou").
- Verificado: `teste:tratamento` 8/8, `teste:consulta`, `teste:colaboradores`,
  typecheck, e2e de rotas 14/14 (2ª rodada; a 1ª teve timeouts de compilação
  fria), `next build` limpo (feito numa cópia temporária para não sobrescrever o
  `.next` do `next dev` aberto). **Não verificado logado:** o Playwright com
  sessão de admin foi negado pela permissão do Claude Code; a conferência na tela
  fica com Matheus. Nada commitado nem publicado.

## Redesign de UI/UX (sidebar, Radar, fonte) — 17/11/2026 (Claude)

Exemplo navegável (fora do repositório, descartável) feito no navegador com
Matheus; ele aprovou o desenho abaixo. **Aplicado ao sistema em 17/11/2026**
(5 tarefas; ver "Estado do código" no fim desta seção).

- **Sidebar:** verde do GIRO (#132523), **nasce recolhida** como trilho só de
  ícones e cresce pelo botão do topo ou Ctrl+B; estado em cookie lido no
  servidor. Recolhida: dica com o nome ao passar o mouse; grupos abrem em menu ao
  lado. Seções "Operação" e "Gestão". Avatar no pé abre Trocar senha / Sair.
- **Sem faixa escura** atrás dos cabeçalhos (`.faixa-app`) e **sem trilha**
  (Operação / Radar) — decisões expressas.
- **Fundo cinza frio** no lugar do bege (#F2F1EC → ~#E4E7EA); Matheus achou o
  bege "amarelado" e a tela "muito clara". Atualizar `docs/identidade-visual.md`.
- **Fonte: IBM Plex Sans** (escolha expressa; substitui Inter).
- **Aviso "N de 252 sem data de referência" sai do topo**; esses casos vão para a
  fila de **Tratamento**, com contador no item da sidebar.
- **Padrão de tela de lista (Radar primeiro, depois as outras):** título grande +
  ações à direita; cartão branco com Todos/Minha equipe (segmento), busca e
  filtros em pílula (Requisito, Status, Supervisor, Só parados); **quadro branco
  arredondado** com abas de **etapa** (Todos, Pendente, Data solicitada… com
  contagem; pontinho petróleo = sua vez; legenda "Sua vez de agir" à direita das
  abas), cabeçalho da tabela, linhas e **paginação no fim**. Cartões de etapa
  viram essas abas.
- **Colunas Status e Faltam separadas:** Status só com o nome (sem bolinha antes,
  em todo o sistema); Faltam com os dias, vencido negativo e em vermelho (-31d),
  sem registro "—".
- **Destaque de quem é a vez:** só a pílula do responsável (QSMS/Supervisão) fica
  petróleo para quem está logado, e o botão de ação fica cheio; nas outras linhas
  pílula cinza e botão contornado. Sem pintar a linha. Admin = QSMS. Sem filtro
  por equipe no destaque (o supervisor usa "Minha equipe").
- **Dono de cada etapa — confirmado por Matheus (resolve a divergência entre
  `vw_itens_abertos.dono` e `FAIXA_PARA_AGIR`):** Pendente QSMS; Data solicitada
  Supervisão; Data proposta QSMS (agenda); **Agendado Supervisão** (marca enviado
  à clínica); Enviado à clínica Supervisão; **Aguardando documento QSMS** (anexa o
  ASO); Inapto QSMS. Banco (Pendente → qsms) e app (Agendado → supervisor;
  Aguardando documento no QSMS) corrigidos na Tarefa 3.
- **Pendente de decisão:** e-mail semanal — itens Pendente (dono qsms desde 0025)
  saíram do bloco "Precisa de você" do supervisor e não entram no digest do
  QSMS; decidir antes de segunda 23/11 10:00 UTC.
- **Decisão expressa (17/11):** quem não tem registro de ASO usa a **data de
  admissão** como ASO admissional: vencimento = admissão + 12 meses. Mexe no
  banco e em quem aparece como "Sem registro"; tarefa separada, **depois** do
  redesign visual.
- **Exemplo aprovado por Matheus em 17/11/2026.** Spec:
  `docs/superpowers/specs/2026-11-17-redesign-ui-design.md`.
- **Estado do código (17/11/2026, Claude):**
  - Tarefa 1: tokens (névoa fria `--color-mist`, `--color-surface-2`), IBM Plex
    Sans, `CabecalhoPagina` sem trilha e sem faixa escura, `.status` sem bolinha.
  - Sidebar recolhível (`components/sidebar.tsx`, `lib/sidebar.ts`, cookie lido
    no layout).
  - Tarefa 3: dono por etapa conforme acima, no banco (`vw_itens_abertos.dono`) e
    em `FAIXA_PARA_AGIR`.
  - Tarefa 4: `AbasEtapa` (`components/radar/abas-etapa.tsx`,
    `lib/abas-etapa.ts`, `teste:abas`) no lugar dos cartões de etapa.
  - **Tarefa 5 (Radar no padrão novo de lista):** `components/grade-itens.tsx`
    com `.barra-filtros` (segmento Minha equipe/Todos, busca, pílulas) e
    `.quadro-lista` (abas no topo, `.tabela--lista`, paginação no rodapé com
    "Mostrando X–Y de N"). Colunas: Colaborador, Requisito, Supervisor,
    Vencimento, Status, **Faltam**, Etapa, Ação. Helpers em `lib/dominio.ts`:
    `textoFaltam(status, dias)` (vencido -> "-31d" em `#C62828`, sem dias "—") e
    `ehVezDe(papel, dono)` (admin = QSMS). Etiqueta do responsável fica petróleo
    (`.etiqueta--minha`) e o botão principal da linha fica cheio (`btn--primary`)
    só quando é a vez de quem olha; senão contornado. Teste: `npm run
    teste:radar-linha`. CSS órfão dos cartões removido (`.kpis--etapas`,
    `.kpi--botao`, `.kpi__nota--sua-vez`, `.kpi[aria-pressed]`,
    `.kpi[data-vazio]`).
  - **Verificação:** testes unitários, typecheck e build limpos; e2e de rotas no
    build de produção (ver relatório da tarefa). **Pendente (Matheus):**
    conferência visual logado como QSMS e como supervisor, em 1440px e 390px,
    contra a maquete: abas com contagem e pontinho do papel certo, aba ativa
    filtra, Faltam vermelho nos vencidos, pílula petróleo e botão cheio só nas
    linhas do papel, paginação no fim. Outras telas de lista ainda no padrão
    antigo (`.tabela` em linhas de cartão).

- **17/11/2026 — redesign enviado ao GitHub** (`402d8cd..d68ad58`, a pedido de Matheus). Pendente: conferência manual logado (QSMS e supervisor), decisão do e-mail semanal até 23/11, trocar o e-mail parcial na linha ~391 desta memória, sublinhado da aba ativa abaixo de 1440px.
- **18/11/2026 — Excluir colaborador (só admin)**, a pedido de Matheus, sem a "cópia" (o GIRO já guarda cópia própria em `colaboradores`, ligada por `neo_id`; a sincronização só atualiza quem existe, não cria nem apaga; o GIRO não escreve na NEO). Card na aba Cadastro do perfil, visível só para admin, confirmação do navegador; `excluirColaborador` usa a service role, apaga a linha (itens, eventos de ASO, ausências, documentos e auditoria em cascata), remove os arquivos dos buckets `asos`, `documentos` e `fotos`, registra no log do servidor (ids, sem dado pessoal) e volta para Colaboradores. Sem trava para quem tem ASO/documento (decisão por omissão; Desligar continua sendo o caminho para quem saiu). Não há registro persistente de quem excluiu. Ideias para depois: arquivo dos excluídos; cortar o vínculo com a NEO.
- **18/11/2026 — Sidebar flutuante escura** (maquete aprovada por Matheus; spec `docs/superpowers/specs/2026-11-18-sidebar-flutuante-design.md`). Cartão solto da borda, cantos 22px, degradê radial da receita da central-neo nas cores do GIRO (#1F3D39 → #132523 → #09130F), item ativo em pílula petróleo com filete #4FB3A6, seções em maiúsculas pequenas, logo `favicon.svg`. Cartão do pé com anel "Em dia" (mesma regra do Dashboard: pior requisito Regular; QSMS/admin = UEN via `fn_resumo_status`, supervisor com equipe = equipe; falha ou total 0 esconde o anel; link para /dashboard) e a conta. `lerResumo` extraído para `lib/regras-dashboard.ts`; novo `lib/consulta-em-dia.ts`. tsc 0, teste:sidebar e teste:dashboard ok. Conferência visual logada NÃO feita por Claude (login via service role bloqueado pelo modo automático): pendente Matheus conferir aberta/recolhida, gaveta do celular e posição do contador recolhido. Sem commit.
- **18/11/2026 — ajustes pedidos por Matheus:** (1) sidebar recolhida sem o vão do título da 1ª seção (altura 0, segue no DOM); (2) botão de recolher virou ícone de painel com setinha que gira (`IconeRecolher`); (3) lista de Colaboradores em ordem alfabética (nome pt-BR, matrícula desempata; antes era pior status primeiro — "quem pede ação" fica no Radar); (4) Tratamento inclui **ASO vencido** e **AVP vencido** (tipos `aso_vencido`/`avp_vencido`, "Vencido há N dias", mais atrasado primeiro, ação Anexar ASO/AVP; continuam também no Radar). Na data: 3 ASOs e 9 AVPs vencidos. teste:tratamento, teste:colaboradores, tsc ok.
- **18/11/2026 — Excluir também na janela do perfil.** Matheus só via "Desligar": o perfil abre em janela (`components/perfil/aba-cadastro.tsx`), que não tinha o card; o Excluir estava só na página cheia de Cadastro. Agora a janela mostra o card para admin; ação `excluirColaboradorDoPainel` (sem redirect) fecha a janela e atualiza a lista; a página cheia segue com `excluirColaborador` (redireciona). Lógica comum em `apagarColaborador`. `BotaoExcluir` ganhou `aoConcluir`. tsc ok.
- **18/11/2026 — Excluir também na lista de Colaboradores** (pedido de Matheus): coluna Ação só para admin (`podeExcluir`), botão "Excluir" por linha com `window.confirm`, usa `excluirColaboradorDoPainel`, aviso no topo e `router.refresh()`; nos desligados fica ao lado de "Reativar". Legenda da tabela corrigida para "em ordem alfabética".

- **18/11/2026 — ordem padrão do Radar pela coluna Faltam** (pedido de Matheus): primeiro os **sem registro**, depois os **vencidos há mais tempo** (`dias_restantes` mais negativo) e seguindo até quem vence mais tarde; empate desempata por `dias_parados` desc. Em `montarConsultaItens` (`lib/consulta-itens.ts`): `peso_status` → `dias_restantes` asc nulls first → `dias_parados` desc. Antes era status e depois quem estava parado há mais tempo. Ordenação por clique nos cabeçalhos segue igual. Verificado no banco (71 itens: 2 sem registro, depois -916, -440, -405…; sequência monotônica) e tsc ok.

## Lista suspensa nativa e chave da AVP — 18/11/2026 (Claude)

Pedido de Matheus: deixar mais bonitos o botão "Inclui avaliação psicossocial"
e as listas suspensas de todas as páginas.

- `select.field` em `app/globals.css` vale para todos os `<select>` do app
  (cerca de 20). Chevron grafite no lugar da seta do sistema, hover/foco/aberto
  iguais à pílula `.filtro-suspenso`. Em Chrome/Edge (≥135) entra
  `appearance: base-select`: a cortina de opções vira cartão igual ao
  `.menu-suspenso` (sombra alta, realce petróleo-claro, ✓ na opção marcada,
  entrada com fade). Firefox/Safari ficam com a cortina do sistema e o campo
  já estilizado. Não trocar por Radix: o `<select>` nativo mantém
  `name`/`defaultValue` e funciona nos server actions sem JS extra.
- `.opcao-chave` (cartão com ícone, título, dica e switch): checkbox real
  escondido (`role="switch"`, mesmo `name`, envia `on`), estado via `:has()`.
  Usado em `components/formulario-agendar.tsx` para a AVP; ícone novo
  `IconePsicossocial` em `components/icones.tsx`. Reaproveitável para outros
  sim/não de formulário.
- Checkbox/radio nativos ganharam `accent-color` petróleo.
- Verificado: `tsc --noEmit` limpo; CSS compilado pelo Tailwind preserva
  `::picker(select)`, `:open`, `@starting-style`; prévia renderizada no
  Chromium do Playwright (fechado, aberto e chave ligada/desligada).
- Pendência: conferir na tela real de agendamento (precisa de login).

## Aba Agendado do Radar: data marcada e alerta de amanhã — 18/11/2026 (Claude)

- Pedido de Matheus: na aba Agendado, ver o dia agendado e quantos dias faltam;
  a linha fica vermelha quando o exame é amanhã, para o supervisor mandar o
  colaborador à clínica.
- `prazoAgendamento()` em `lib/dominio.ts`: conta em dias civis (UTC sobre a
  string ISO, hoje via `hojeIso()`), textos "Amanhã", "Hoje", "Faltam N dias",
  "Passou há N dias". Só "Amanhã" acende o vermelho (decisão literal do pedido;
  "Hoje" fica neutro).
- `components/grade-itens.tsx`: coluna "Agendado para" (data · hora + prazo)
  só quando `?etapa=agendado`; a classe `linha--amanha` vale em qualquer aba
  para item na etapa agendado com exame amanhã.
- CSS em `app/globals.css` (`.linha--amanha`, `.agenda-prazo`): fundo
  `--color-status-critico-bg` + faixa vermelha à esquerda. **Exceção consciente
  à regra do semáforo**, pedida por Matheus: o recado é o mesmo do semáforo
  (risco de ficar sem ASO).
- Verificado: `npx tsc --noEmit` limpo; `npm run teste:radar-linha` com 6 casos
  novos passando. Não conferido no navegador.

## Decisão: sem o passo "Enviar à clínica" na tela (18/11/2026)

- Pedido de Matheus: "Enviar à clínica" era um clique inútil. No **Agendado**, o botão principal (Radar e ficha) passou a ser
  **Registrar resultado** (o mesmo `FormularioResultado`, com ASO no "fez e apto").
- **Banco não mudou.** `registrarResultado` (`app/(app)/qsms/acoes.ts`) aceita `agendado` e `enviado_clinica`; vindo do agendado,
  chama `fn_enviar_clinica` antes de `fn_registrar_resultado` (que só aceita `enviado_clinica`). O histórico continua mostrando
  "Colaborador enviado à clínica" + desfecho. Se o envio falhar, o ASO enviado é apagado (`removerSeNaoUsado`). Não é atômico: se o
  resultado falhar depois do envio, o item fica em `enviado_clinica`, que continua mostrando o mesmo formulário.
- Removidos: ação `enviar_clinica` (`lib/acoes-etapa.ts`), `FormularioEnviarClinica` e `enviarAClinica`. A RPC `fn_enviar_clinica` fica.
- Ficha no Agendado: "Informar os dados ao supervisor" só enquanto não informado; o cartão "Registrar resultado" aparece sempre.
- Faixa do supervisor: Agendado → "Registrar resultado"; `enviado_clinica` (itens antigos) → "Enviados sem resultado" (rótulos únicos).
  `ETAPA_ACAO.agendado` e o texto "Agendados" do e-mail semanal citam registrar o resultado depois do exame.
- Verificação: `tsc --noEmit` ok; `teste:acoes`, `teste:faixa`, `teste:radar-linha`, `teste:abas` passam. `npm run build` do HEAD + só estas
  mudanças passou, e também com TODAS as alterações pendentes (worktrees temporários). Sem teste no navegador.
- **Build x next dev:** `npm run build` na pasta do GIRO com o `next dev` rodando falha (prerender de "/", erro de `next/font") e
  QUEBRA o dev (500, `Cannot find module ./5611.js`): os dois usam a mesma `.next`. Para conferir build com o dev no ar, usar um
  `git worktree` temporário com junção para `node_modules`. Em 18/11 o dev foi reiniciado com `.next` limpa (porta 3000, log em `.dev-server.log`).

## Troca de aba mais rápida — 18/11/2026 (Claude)

Comparação com a CENTRAL-NEO: lá é SPA (Vite), a troca de tela não vai ao
servidor e `useDadosComCache` mostra o último dado do `localStorage` na hora.
No GIRO cada aba é uma ida ao Vercel com consultas ao Supabase. Matheus
escolheu testar duas medidas baratas primeiro:

- `next.config.mjs`: `experimental.staleTimes.dynamic = 60`. Voltar a uma
  tela vista há menos de 60 s não vai ao servidor. Gravações limpam o cache
  (`revalidatePath`); só mudança de outra pessoa/cron pode atrasar até 60 s.
- `lib/perfil.ts`: `comOperador(carregar)` confere o perfil e busca os dados
  em paralelo (redirecionamento ao login vence; falha da busca é descartada).
  Usado nas 6 abas de `qsms/colaborador/[id]`. Visão geral passou de 4
  rodadas em série para 1; Cadastro de 3 para 2; ASO, Ausências, Histórico e
  Treinamentos de 2 para 1.
- `lib/colaborador.ts`: `carregarColaborador`, `carregarStatus` e
  `carregarItemAberto` em `cache()` (layout e aba dividem na 1ª carga).
- Telas do menu (Dashboard, Radar, Colaboradores) não mudaram: a consulta
  depende do perfil (`supervisor_id`, papel).
- Verificado: typecheck e build OK; em `next start`, as 6 abas sem sessão
  respondem 307 para /login, sem rejeição não tratada no log.
- Pendente: medir com sessão em produção; se não bastar, avaliar
  `prefetch={true}` nas abas ou abas no cliente (Radix Tabs).

## Dashboard: "mais próximos de vencer" e antecedência média — 19/11/2026 (Claude)

- **Mais próximos de vencer** (`components/dashboard/mais-proximos.tsx`): selo
  mostra só o status (`dias={null}`); os dias foram para a coluna "Vence"
  ("há 917 dias", "hoje", "em 12 dias"). No desktop o cartão estica até o fim
  da coluna esquerda (linha do Dashboard agora `lg:items-stretch`; CSS
  `.cartao-proximos`/`.rolagem-proximos` em `globals.css`, tabela em absoluto
  para não empurrar a altura). Nome, requisito e supervisor quebram linha para
  não ter rolagem lateral. No celular continua com altura fixa de 22rem.
- **Antecedência média na regularização** (terceiro cartão de "Outras
  métricas"): para cada ASO/AVP apto dos últimos 6 meses (mesma janela da
  curva), vencimento do documento anterior (`data_documento` + periodicidade,
  igual ao Postgres) menos a data do novo. Negativo = regularizou depois de
  vencer (rótulo muda). Primeiro exame e eventos `estimado` ficam de fora.
  Calculado no app (`antecedenciaMedia` em `lib/regras-dashboard.ts`,
  `buscarEventosAntecedencia` em `lib/consulta-dashboard.ts`, histórico
  inteiro de aptos), sem SQL novo. Respeita o recorte "minha equipe".
  `CartaoKpi` aceita `href` opcional (sem link = `.kpi--leitura`).
- Verificado: tsc 0, `teste:dashboard` ok (casos novos de `somarMeses` e
  `antecedenciaMedia`), consulta real: 496 aptos, média 6 meses = 13 dias.
  Conferência visual logada pendente com Matheus. Sem commit.

## Case de portfólio — 19/11/2026 (Claude)

- Material de portfólio em `portfolio-case/` (README, 01 a 08 em .md, `assets/` com logos copiados e 3 diagramas Mermaid). Só leitura: sem execução do app, banco ou scripts.
- Contém descoberta, estratégia, análise técnica, marca e design, case editorial de 12 seções, storyboard do Behance (12 frames), plano de capturas e relatório de verificação.
- Sem screenshots: o GIRO só roda com o Supabase de produção. Capturar só em projeto Supabase separado com `seed:teste`, nunca no banco real.
- Pendências: autorização para citar Engelmig, CEMIG e GESET; confirmar produção, número de usuários e autoria do logotipo; logos ainda declaram Inter e `manifest.ts` o fundo bege antigo.

## Portfólio visual full stack — 19/11/2026 (Codex)

- Criada apresentação independente em `portfolio-case/index.html`, com CSS/JS locais, usando documentos 01–08 como fonte. APPWEB identifica o portfólio e GIRO é o case principal; foco em produto, frontend, backend, dados, integração e automação.
- Referência editorial do Behance adaptada à paleta real do sistema: petróleo, grafite e cinza frio. IBM Plex Sans incluída localmente com licença OFL. Semáforo usado apenas para conformidade.
- Demonstração interativa com Dashboard, Radar, Perfil e filtros; dados inteiramente fictícios, identificados como composição demonstrativa. Arquitetura explorável e decisões técnicas expansíveis. Sem conexão ao Supabase.
- Entregues `GIRO-Portfolio-Full-Stack.pdf` (8 páginas), capa e capturas desktop/mobile em `assets/mockups/`. Botões de impressão preservam o estado das abas e dos detalhes.
- Abertura direta do HTML ou `node portfolio-case/serve.mjs` (loopback, porta 4173). README atualizado; decisões e verificação em `09-portfolio-implementation.md`.
- Verificado: `node portfolio-case/scripts/verify.mjs --artifacts` com 12 verificações aprovadas + PDF de 8 páginas. Chromium em 1440/768/390/360px, teclado, movimento reduzido, sem JS, fontes locais, ausência de requests externos e abertura direta do arquivo. PDF renderizado e revisado; servidor respondeu HTTP 200; sintaxe JS validada.
- Preservadas alterações preexistentes e documentos 01–08. Sem alteração do app, banco, dependências ou lockfile; sem commit, push ou publicação externa.
- Pendências: validar outros navegadores/aparelho físico se necessário; futuras capturas reais só em base fictícia separada. Métricas de adoção, direitos do logotipo e autorizações de marcas externas continuam não verificados e não foram alegados na apresentação.

## Publicação do GIRO no Behance — preparação em 19/11/2026 (Codex)

- Solicitação explícita atual: publicar o portfólio no Behance já aberto no Google Chrome. A publicação está autorizada; não pedir novamente autorização para publicar este case.
- Chrome acessível pela interface de acessibilidade do Windows. A aba original contém outro projeto em edição; preservá-la. Foi aberta uma aba separada com o editor vazio do Behance para o GIRO; nada foi enviado, salvo ou publicado nela ainda.
- Criado `portfolio-case/scripts/export-behance.mjs`: exporta 8 pranchas em PNG de 1600px, capa específica 808x632 e metadados em `assets/behance/publicacao.json`. Fonte: apresentação já concluída, mantendo paleta e dados fictícios. README atualizado.
- Verificado: exportação executada; quantidade, integridade e dimensões dos PNGs conferidas; capa e engenharia revisadas visualmente. Elementos de navegação fixa removidos da exportação.
- Durante a tarefa, houve aviso de outro agente utilizando o Chrome. Interação com o navegador interrompida para não disputar foco, cliques ou formulários. Aguardar aviso de que o Chrome está livre antes de retomar o upload e a publicação. Não há URL pública do GIRO ainda.

## Behance: case do GIRO publicado — 23/11/2026 (Claude)

- Matheus publicou manualmente o case: https://www.behance.net/gallery/258898485/GIRO-Saude-do-Trabalho-e-Gestao-de-Requisitos
- Origem: as 8 pranchas e a capa de `portfolio-case/assets/behance/`, com título, descrição e metadados de `publicacao.json`. A automação pelo Chrome não foi possível (Chrome fechado, sem ferramenta de navegador na sessão); o upload foi feito por Matheus com passo a passo.
- Preparação do Codex em 19/11 concluída: não há mais publicação pendente.
- Não verificado por mim: o resultado final na página (ordem das imagens, capa, tags). Continuam pendentes as autorizações para citar Engelmig, CEMIG e GESET, os direitos do logotipo e as métricas de adoção. O case não alega nada disso.
- Sem commit.

## Segurança 0026, Radar no celular, logos, AVP — 23/11/2026 (Claude)

- **Respostas de Matheus (23/11):** redesign aprovado; pré-carregamento das abas ficou bom; backup do Supabase ainda não feito (futuro: aba de backup, nos moldes do TraceOne); não citar CEMIG nem Engelmig; direitos do logotipo são de Matheus.
- **Migration 0026 aplicada ao banco real** (`db:push --only 0026`): `fn_gerar_itens_pendentes()` sem EXECUTE para `anon`/`public`; `authenticated` (botão do Radar) e `service_role` (cron) mantidos. Verificado com `has_function_privilege`: anon false, authenticated true, service_role true. As outras 24 funções `SECURITY DEFINER` expostas ao anon têm guarda por papel/uid; revogar também seria endurecimento extra, não feito.
- **Radar no celular (<768px):** cada linha da `.tabela--lista` vira cartão (CSS no fim de `globals.css`; `data-rotulo` e `td-colaborador`/`td-acao` em `LinhaItem`). Sem rolagem lateral; cabeçalho e ordenação por coluna só no desktop. Typecheck ok, **não visto no navegador** (precisa de login).
- **Logos:** fonte declarada IBM Plex Sans (era Inter) e subtítulo "Gestão integrada de requisitos ocupacionais" 13px mais baixo (y 81 → 94) nos 4 SVG (`public/` e `portfolio-case/assets/branding/`). `manifest.ts`: `background_color` agora `#E4E7EA` (névoa do app). Não visto na tela de login.
- **AVP anexadas:** 238 colaboradores têm AVP com arquivo (233 ativos de 250); última data mais antiga 07/05/2021, mais recente 11/11/2026; por ano: 2021:1, 2022:2, 2023:3, 2024:17, 2025:103, 2026:112; nenhuma estimada. Lista em `data/avp-anexados-ultima-data.csv` (ignorado pelo Git).
- **`package-lock.json`:** diferença era só fim de linha (LF/CRLF); restaurado ao commit.
- Pendente: e-mail semanal (decisão até 23/11) segue em aberto; conferir Radar/login no celular; commit/push desta rodada.

## Sincronização diária de ASO (23/11/2026)

- Pedido de Matheus: a DP segue subindo ASOs no OneDrive/SharePoint; automatizar baixar, anexar, identificar a data e mandar o que não for seguro para conferência manual (tela e migration 0027 são de outro agente; a 0027 **não** foi aplicada por este trabalho).
- Fluxo: `node scripts/sincronizar-aso.mjs [--simular] [--so <matrículas>] [--modo-aso] [--pasta <Colaboradores>] [--sem-baixar] [--todos]` (atalho `npm run aso:sincronizar`) roda, em ordem:
  1. `baixar-sharepoint.mjs`: além do comportamento antigo, grava `data/novos_sharepoint.csv` (`matricula;arquivo_relativo;tamanho;baixado_em`, caminho relativo à pasta Colaboradores) só com o que a execução baixou; a lista anterior vira `novos_sharepoint.anterior.csv`. Login Microsoft interativo. `--modo-aso` baixa só arquivos cujo nome indica ASO, em qualquer subpasta (lição de 04/11); o padrão continua baixando tudo, por ser o mais seguro.
  2. `identificar-aso.mjs [--simular] [--novos <csv>] [--todos] [--pasta ...]`: candidatos = PDF/JPG/PNG com ASO/ASOS/"atestado de saúde ocupacional" no nome, fora PSIC/AVP/atestado médico/documentação inicial; hash sha256; pessoa pela pasta (nome do `mapa_sharepoint_211.csv`); pula o que já está em `aso_arquivos` ou em `data/importacao-documentos-aso.csv`. Data aceita e mais nova que o último ASO: evento `ASO Periódico` (apto, `estimado=false`, "(arquivo: X)"), anexo em `<colab>/aso-importado-<evento>.<ext>`, auditoria e vencimento do item aberto reposicionado como na 0027, `aso_arquivos` 'importado'. Data aceita mas não mais nova: 'ignorado' ("ASO mais antigo que o atual"; arquivo vai ao bucket em `conferencia/`). Data não lida: envio para `<colab>/conferencia/<hash>.<ext>` e 'pendente' com `motivo` (`data_nao_lida`, `datas_divergentes`, `ocr_falhou`, `arquivo_acima_8mb`, `arquivo_vazio`; os dois primeiros já têm rótulo em `lib/conferencia-aso.ts`, os demais aparecem crus). Sem `--simular` exige a tabela da 0027; com ele a consulta tolera a tabela ausente. Relatório sem CPF em `data/identificacao-aso.csv`.
- OCR 100% local: `scripts/lib/ocr-windows.ps1` (PowerShell 5.1, Windows.Media.Ocr pt-BR, PDF por Windows.Data.Pdf, rotações 0/90/180/270, até 3 páginas) chamado por `scripts/lib/ocr-windows.mjs` (3 processos em paralelo, ~1 arquivo por segundo cada; arquivos temporários apagados). Nenhum pacote npm novo, nenhuma API externa; o idioma pt-BR de OCR já existe nesta máquina.
- Regra de aceitação (`scripts/lib/aso-data.mjs`), conservadora: só data IMPRESSA, não futura, de 2015 em diante, e uma de duas: (a) na linha do rótulo "DATA:" (ou na 1ª linha com data nas 2 seguintes; "DATA DE nascimento/emissão..." não vale) com ano igual ao do nome do arquivo, ou, sem ano no nome, com 2+ datas de exames a até 45 dias; (b) uma só data carimbada em 3+ linhas (tabela de exames). Ano de 2 dígitos exige ano igual no nome na regra (a). Ano do nome diferente, duas datas, nascimento/emissão/validade: manual.
- Validação contra os 254 ASOs já importados (data em `eventos_requisito` + arquivo de `data/importacao-documentos-aso.csv`): 254 lidos por OCR, 1 aceito automaticamente, 1 certo, **0 errados**, 253 para manual. O OCR não lê a data manuscrita, que é a regra nos ASOs da clínica; só 6 dos 254 têm alguma data completa legível. Ou seja, na prática quase tudo irá para a conferência manual; a automação garante download, anexo ao colaborador, idempotência e fila, e acerta sozinha só ASOs de clínicas com data impressa. Amostra de 1 aceito não prova taxa de acerto.
- Simulação `--todos` sobre a pasta local (histórico, banco real só lido): 18.215 arquivos, 1.061 ASOs novos para a automação, 4 aceitos (todos mais antigos que o atual, 'ignorado'), 1.057 pendentes, 0 falhas; 253 já anexados pulados.
- Não verificado: download real do SharePoint (exige login), gravação no banco/storage (0027 não aplicada), integração com a tela de conferência. Ideia não feita: sugerir como `data_sugerida` a data de criação do PDF (digitalização): exata em só 17 de 229 e mediana de 5 dias depois do exame, então arriscaria confirmação por engano.
- Pendente: aplicar a 0027, rodar `sincronizar-aso.mjs --simular` e depois sem a flag; decidir se a DP aceita ASO de `--todos` (histórico) na fila; rótulos de `motivo` extras na tela. Sem commit.

- 23/11/2026 (Claude): migration 0027 (aso_arquivos + RPCs de conferência) aplicada no banco por `npm run db:push -- --only 0027`. Decisão de Matheus: a conferência manual é o caminho principal (OCR local quase não lê data manuscrita); não pedir padronização de nomes à DP. Não rodar `--todos` de verdade (1.057 históricos lotariam a fila). Pendente: primeiro download real (login Microsoft) e teste da gravação com uma pessoa antes de lote; commit.

- 02/12/2026 (Claude): primeira execução real da sincronização (Matheus). 16 ASOs novos, todos 'pendente' em `aso_arquivos` com arquivo no storage (15 `data_nao_lida`, 1 `datas_divergentes` com sugestão 26/11/2026); nenhum anexado automaticamente, como esperado (data manuscrita). Anexar = confirmar data e resultado na aba Conferência de ASO (`fn_confirmar_aso_conferencia` cria o evento com `documento_url`). Um dos arquivos veio da pasta RESCISÃO (possível demissional: conferir antes de confirmar como periódico). Decisão sobre testar Ollama segue em aberto.

## Leitor de data por modelo local (Ollama) — 02/12/2026 (Claude)

- **Decisão de Matheus (02/12):** não quer digitar a data de cada ASO; testar modelo de visão LOCAL no Ollama. API externa segue proibida (dados de saúde). Regra: o modelo só preenche `data_sugerida`, nunca aceita sozinho; vale manter se acertar >= 80% nos ASOs já conferidos.
- Ollama 0.40.19 instalado por winget; modelo inicial `qwen2.5vl:3b` (o 7b não cabe: 13 GB de RAM, ~1,5 GB livres no uso normal; roda na CPU i5-1135G7). Trocar com a variável `GIRO_MODELO_ASO`.
- `scripts/lib/ocr-windows.ps1`/`.mjs`: opção `-PastaPng`/`pastaPng` salva cada página como PNG já na rotação escolhida pelo OCR (lado maior 1400 px); quem chama apaga.
- `scripts/lib/aso-data-modelo.mjs`: `verificarOllama`, `lerDataComModelo(png)` (POST /api/chat em 127.0.0.1, JSON `{data}`, temperatura 0) e `interpretarResposta` (só data 2015+ e não futura; testada em `teste:identificar-aso`).
- `identificar-aso.mjs`: se o Ollama estiver no ar com o modelo (e sem `--sem-modelo`), pendentes `data_nao_lida` recebem `data_sugerida` e motivo `data_sugerida_modelo` (rótulo na tela pede conferência). A aba já preenche o campo de data com a sugestão.
- `scripts/sugerir-datas-aso.mjs [--simular] [--limite N]`: aplica o leitor aos pendentes que já estão na fila (baixa do storage para pasta temporária).
- `scripts/validar-modelo-aso.mjs [--amostra N] [--modelo X]`: mede contra `data/importacao-documentos-aso.csv` (retoma; relatório em `data/validacao-modelo-aso-<modelo>.csv`, ignorado pelo Git).
- Claude não abre as imagens dos ASOs (mandaria dados de saúde à Anthropic); só os números da validação.

## GIRO como acompanhamento, sem o QSMS no sistema — brainstorming de 01–02/12/2026 (Claude)

- **Decisão de Matheus:** o QSMS sai do GIRO. Ele continua agendando e lançando no GESET, mas por e-mail, fora do sistema. Uma operadora (Adriana) conduz tudo: combina a data com o supervisor por fora, envia ao QSMS, registra a resposta, corre atrás do ASO e do inapto, cobra o GESET.
- Supervisores continuam entrando no GIRO para acompanhar, **com a mesma permissão da Adriana** (operador). O papel QSMS deixa de ser usado; as contas são desativadas na virada.
- E-mails ao QSMS: **um por colaborador**, botão que abre a mensagem pronta no **Outlook desktop** (`mailto:`), destinatário único e configurável pelo admin. Prazo de resposta: 3 dias úteis. Contraproposta do QSMS aceita pelo supervisor: só registra, sem e-mail de confirmação.
- ASO e AVP vão juntos quando os dois estão na janela de 90 dias. Itens em andamento são convertidos para as etapas novas. O bloco "Pendências por responsável" sai do Dashboard. O Radar ganha "Parado há". A conferência do OneDrive passa a concluir o item.
- E-mail semanal novo aos supervisores: fica para depois (Matheus quer desenvolver). Virada: tudo junto (0028, app, contas), num dia combinado.
- Caminho escolhido: adaptar a máquina de estados atual (migration 0028). Especificação: `docs/superpowers/specs/2026-12-02-acompanhamento-sem-qsms-design.md` (seção 14 lista as calls do Claude a conferir). Nada implementado.
- **04/12/2026 (Claude):** Matheus aprovou a spec (com as 12 calls da seção 14) ao pedir o plano. Plano: `docs/superpowers/plans/2026-12-04-acompanhamento-sem-qsms.md` (9 tarefas; a 0028 é testada carregada dentro da transação dos testes e só aplicada na virada). Achado na leitura do código, já no plano: a constraint `perfil_supervisor_precisa_vinculo` (0001) impedia a Adriana como `supervisor` sem equipe; a 0028 a remove, e supervisor sem vínculo cai em "Todos". Como os papéis ficam iguais, o supervisor passa a ver o menu Gestão (Conferência de ASO, Cadastros). Commits: `93f8920` (leitor Ollama + spec + memória) e o do plano. Sem push. Próximo: Matheus revisar o plano e escolher o modo de execução.
- **Validação (02/12, 30 ASOs conhecidos, `qwen2.5vl:3b`, ~110 s/ASO na CPU):** leitura crua 17 certos / 12 errados / 1 sem leitura (57%). Em 8 dos 12 erros dia e mês estavam certos e só o ano errado ("26" manuscrito lido como 2020/2021/2016/2023). Política adotada em `decidirSugestao`: (1) `ajustarAno`: um ano no nome do arquivo vale; sem ano no nome e data > 18 meses antes da referência, vira o ano da referência; (2) só sugere se o PDF tem data de criação (`dataCriacaoPdf`) e a data lida fica 0–45 dias antes dela (nos acertos foi 0–31; os 4 PDFs sem data de criação estavam todos errados). Resultado com a política: **23 sugestões certas (77%), 1 errada (3%), 6 sem sugestão** (96% de acerto quando sugere). Amostra pequena; remedir com `validar-modelo-aso.mjs --amostra 60` se quiser mais confiança.
- **04/12/2026 (Claude) — implementação concluída na branch `acompanhamento-sem-qsms` (worktree `C:/APPWEB/GIRO-acompanhamento`), ainda sem push e sem virada.** Tarefas 1–8 do plano e os passos 1–5 e 8 da Tarefa 9 feitos: migration `0028_acompanhamento.sql` no repositório (etapas novas `confirmando_supervisor` e `tratativa_com_qsms`, SLA em dias úteis, RPCs de acompanhamento, `data_sugerida_qsms`, tabela de configurações, `fn_e_qsms()` revisada, conversão dos itens por último), telas e e-mail ao QSMS, Radar/Dashboard/sidebar novos, cron semanal desligado (`cronDesativado()` devolve `true`; a rota responde `desativado`) e `scripts/virada-acompanhamento.mjs`. Commits da branch: `e71c20f` a `50c705a` (13 commits, a partir de `eba6c34`; o commit da memória vem depois); os dois últimos são os ajustes da Tarefa 9 (logo da sidebar usa `rotaInicial`, que passou para `lib/rota-inicial.ts` porque `lib/perfil.ts` importa `next/headers` e quebraria o build do componente de navegador; comentários de `lib/storage.ts` e `lib/consulta-colaborador.ts` corrigidos; JSDoc de `executar` no cron) e o script da virada.
- **04/12/2026 (Claude) — VIRADA FEITA, com autorização de Matheus.** Branch juntada na `main` (avanço direto, sem commit de merge) e enviada (`72d42cf` + commit desta nota). Passos:
  - `db:push -- --only 0028` aplicou sem erro (conversão: antes `previsto=92`, depois `previsto=92`).
  - `virada-acompanhamento.mjs` desativou 1 perfil `qsms` (o de teste); fica 1 admin ativo; 94 itens em aberto.

  Faltam (Matheus):
  - (1) conferir se o deploy na Vercel passou (risco do `next/font`/Google Fonts descrito abaixo);
  - (2) configurar o e-mail do QSMS em Administração -> Configurações;
  - (3) conferir o fluxo no navegador;
  - (4) conferir que o cron responde `desativado`;
  - (5) vincular os supervisores às equipes.

  A branch `acompanhamento-sem-qsms` e a worktree `C:/APPWEB/GIRO-acompanhamento` ainda existem e podem ser apagadas.

  A nota seguinte ("A 0028 NÃO está aplicada") é histórica.
- **(Histórico) A 0028 NÃO está aplicada no banco.** Só existe o banco de produção; os testes de banco carregam a 0028 dentro da própria transação e terminam em rollback (`teste:acompanhamento` confere que ela não ficou no banco). Nunca rodar `db:push` sem `--only`.
- **Verificações de 04/12 (Tarefa 9, passos 1–5):** `typecheck` sem erros; os 19 `teste:*` puros passam; de banco: `teste:acompanhamento` 132/0, `teste:permissoes` 67/0, `teste:semaforo` 16/0, `teste:geset` 34/0, sem resíduo; `teste:neo-sync` 93 passam e **2 falham, as mesmas que já falham na `main`** ("operador lê supervisor_apelidos" e "a aplicação manual grava origem e o usuário recebido") — não corrigidas. `npm run build` passa, mas só com `NEXT_FONT_GOOGLE_MOCKED_RESPONSES` apontando para um mock da IBM Plex Sans: o Google Fonts passou a servir URLs `/l/font?kit=...` sem extensão e o `next/font` 15.5.23 quebra (`Cannot read properties of null`); é problema de ambiente/versão do Next, não da branch (afeta qualquer build hoje; o Vercel precisa ser conferido no deploy). `npm run lint` fica n/a: o `next lint` abre configuração interativa do ESLint e o repositório não tem config. e2e (`test:e2e`, 15 testes, só rotas sem sessão, somente leitura): 15 passam, nenhum ajuste necessário. `virada-acompanhamento.mjs --simular` no banco real: 1 perfil `qsms` ativo a desativar, 1 admin ativo, 94 itens em aberto (previsto 92, agendado 1, enviado_clinica 1), 0 itens nas etapas que a 0028 converte (`data_solicitada`, `data_proposta`) — a conversão não deve mexer em nenhum item hoje.
- **Passo 6 (navegador com Matheus) e passo 7 (virada) pendentes, só no dia combinado e com autorização de Matheus na hora.** Checklist da virada: (1) backup do banco (Matheus); (2) `npm run db:push -- --only 0028`, com as contagens da conversão no log (`0028 conversão — antes/depois`); (3) `node scripts/virada-acompanhamento.mjs --simular` e, se bater, `node scripts/virada-acompanhamento.mjs` (pede `CONFIRMO`; recusa se a 0028 não estiver aplicada ou se não houver admin ativo); (4) `git push` (a Vercel publica); (5) configurar o e-mail do QSMS em Administração -> Configurações; (6) conferir o fluxo completo no navegador com um colaborador de teste; (7) conferir que a próxima execução do cron responde `desativado`.
- **Pendências conhecidas:** (a) vincular os supervisores às suas equipes (a Adriana é `supervisor` sem equipe; a constraint de vínculo caiu na 0028); (b) e-mail semanal novo aos supervisores (hoje o cron está desligado; o código antigo fica para eventual reativação); (c) `teste:neo-sync` com as 2 falhas antigas acima; (d) `npm run lint` sem configuração de ESLint (decidir se vale criar); (e) a ausência do colaborador (tabela `ausencias`) não é barrada no banco ao agendar, só avisada na tela; (f) a conversão preserva o `etapa_desde` antigo mas recalcula o SLA, então "Parado há" pode passar do SLA sem o item aparecer como atrasado; (g) build local depende do mock de fontes acima enquanto o `next/font` não for atualizado.
- **04/12/2026 (Claude) — revisão final da branch inteira:** sem achados críticos. As correções vieram em `d50a4f9`:
  - "Enviar data ao QSMS" vem preenchido com a data proposta (para os itens convertidos).
  - Só o **admin** exclui supervisor, tanto na política RLS de delete quanto em `excluirSupervisor`. Inserir, editar e o fluxo de vínculo seguem com o operador, conforme a spec §5.
  - O `db:push` agora mostra no console os `raise notice` (as contagens da conversão).
  - A conferência só reposiciona o vencimento quando o evento é apto.
  - `fn_enviar_data_qsms` aceita `data_solicitada`.
  - A ficha não mostra mais "Informar os dados ao supervisor"; `components/formulario-cemig.tsx` foi removido e a RPC ficou.
  - As mensagens de erro passaram a dizer "Apenas a operação…".

  Testes depois das correções: `typecheck` sem erros; `teste:acompanhamento` 135/0; `teste:permissoes` 70/0; `teste:semaforo` 16/0; `teste:geset` 34/0.

  Para Matheus decidir: a faixa "para agir" (`FAIXA_PARA_AGIR` em `lib/acoes-etapa.ts`) segue o plano, que tem todo `data_proposta` e "Agendados" e não tem GESET; a spec §10 dizia "aguardando QSMS (atrasados)", "exame feito sem ASO" e "falta lançar no GESET".

  Cuidado: até a virada, os testes de banco carregam a 0028 na transação e seguram locks exclusivos em `itens_pendencia`/`perfis` durante a execução; rodar fora do horário de uso.

  Sobras cosméticas:
  - código morto (actions antigas em `app/(app)/qsms/acoes.ts`, `registrarComunicacaoCemig`, `agruparPorColaborador`);
  - o texto "Concluído pela conferência de ASO." também aparece no item do próximo ciclo;
  - o botão "Cobrar QSMS" se repete em cada linha do mesmo colaborador.

## Leitor de ASO parado — 07/12/2026 (Claude)

- Causas: `node_modules` estava vazio (nenhum script rodava) e o servidor do Ollama estava desligado. Corrigido com `npm ci` e abrindo o app do Ollama; nenhum código mudou.
- Verificado: `teste:identificar-aso` passou; `sugerir-datas-aso.mjs --simular` leu com o modelo (121 s, sem erro, sem sugestão). Fila: 16 pendentes (13 com data do modelo, 1 do OCR, 2 sem).
- Atenção: só ~1 GB de RAM livre no uso normal; a leitura roda, mas lenta.
- Pendente: conferir a fila na aba; decidir se os scripts passam a ligar o Ollama sozinhos.
- 07/12: Matheus rodou `npm run aso:sincronizar` completo: 10 arquivos baixados, 1 ASO novo, leitor local sugeriu a data (121 s), 0 falhas. Fluxo confirmado de ponta a ponta.
- 07/12: uma pendência com nome de ASO era na verdade AVP: mesmo conteúdo (SHA-256) de um arquivo "AV PSIC"; a DP renomeou no SharePoint e a cópia antiga ficou no disco. Filtro de nome está certo. A decidir com Matheus: sincronização também ler AVP.
- 07/12: Matheus aprovou incluir AVP na mesma sincronização/conferência. Análise: 230 que exigem AVP, última AVP no mesmo dia do ASO em 84 e até 7 dias em 23; há caso com AVP nova em arquivo "ASO -PSIC" descartado pelo filtro e GIRO ainda com a de 2022. A decidir: como usar o campo "Av. Psicológica" impresso no ASO. Atenção no desenho: `unique (colaborador_id, hash_sha256)` impede reentrada de arquivo renomeado/ignorado. Nada implementado.

## AVP na conferência de exames — 07/12/2026 (Claude)

Substitui o "A decidir" e o "Nada implementado" acima. Spec e plano em `docs/superpowers/{specs,plans}/2026-12-07-avp-na-conferencia*`.

- Decisão de Matheus: o "Av. Psicológica" impresso no ASO não é lido; na conferência há a caixa "Este ASO também registra a avaliação psicológica" (desmarcada, só para ASO apto de quem exige AVP).
- Tela virou "Conferência de exames", com tipo (ASO/AVP) trocável. A sincronização classifica pelo nome; AVP só para quem exige, sempre pendente.
- Leitor da data da AVP: OCR passou (50 certas, 2 erradas, 8 sem, em 60). Ollama NÃO passou nos casos sem OCR (8 certas, 3 erradas, 4 sem, em 15) e segue só para ASO. Medir de novo com `scripts/validar-avp.mjs [--modelo]`.
- Migration 0029 aplicada em 07/12 (`teste:avp` 18/18, `teste:acompanhamento` 128/128). Não reaplicar 0027/0028 sozinhas.
- 07/12: com ok de Matheus, assunto do e-mail de cancelamento passou a nomear o exame (`teste:email-qsms`) e o app foi commitado e enviado para a `main`. Antes de rodar `aso:sincronizar`, conferir que a tela publicada se chama "Conferência de exames" (a antiga mostraria AVP como ASO).
- 07/12: Matheus reforçou que a sincronização deve buscar AVP como o ASO e levar para a conferência como AVP. Já é o comportamento de `aso:sincronizar`; pelo nome, reconhece 236/236 arquivos de AVP e 235/236 de ASO já registrados.
- 07/12: recuperação rodada (`identificar-aso --recuperar-avp 2026-11-05`): 54 examinados, 51 AVPs pendentes (45 com data sugerida, 1 reaberta), 0 falhas.
- Pendente: Matheus conferir a fila na tela publicada (título "Conferência de exames") e um ASO com a caixa marcada. Publicação na Vercel não verificada pelo Claude.
- 07/12 (pedido de Matheus): a sugestão da AVP passou a ler data por extenso e a preferir a data de emissão ("Cidade, 1 de março de 2024" ou linha "emissão"); regra do ASO inalterada. OCR nas 236 conhecidas: de 205 certas, 3 erradas, 28 sem → 227, 3, 6. Sugestões das pendentes recalculadas (3 preenchidas; 26 pendentes, todas com data). Commitado e enviado para a `main` com ok de Matheus.
- Pontos pequenos da revisão, não corrigidos: app sem a 0029 mostra fila vazia sem aviso; dá para escolher AVP para quem não exige (grava só histórico); resumo do sincronizar não conta AVP pulada; reabrir ignorado apaga quem ignorou; `--todos` enfileiraria todo o histórico de AVP; `sugerir-datas --limite` pequeno pode ficar tomado por AVPs; logs e `supabase/.temp/` fora do `.gitignore` (commitar arquivo por arquivo).

## Vencidos com arquivo na pasta e atalho de atualização — 07/12/2026 (Claude)

- Causa de vencidos com a conferência zerada: a sincronização só lia o que o download daquela rodada trazia; o baixado antes e nunca lido não chegava à fila.
- Correção: sem `--novos`, `identificar-aso` soma aos recém-baixados os arquivos da pasta nunca lidos cujo PDF foi criado 30+ dias depois do último exame (`posteriorAoUltimo`; sem exame registrado, todos). Sem data de criação (foto) só entra se vier no download.
- Atalho "Atualizar exames do GIRO" na Área de Trabalho → `scripts/atualizar-exames.cmd` (liga o Ollama se preciso e roda `aso:sincronizar`). O site não consegue ler a pasta; roda só neste computador.
- Diagnóstico antes da correção (só totais): 14 ASOs vencidos, 11 com PDF recente nunca lido, 3 sem; 2 AVPs vencidas só com arquivos antigos; 2 sem registro sem pasta. OCR quase nunca lê a data desses ASOs: confirmação manual.
- **Para depois (pedido de Matheus):** uma "geral em todos os documentos", só para administrador, para atualizar quando quiser. Não implementada; `--todos` encheria a fila com o histórico, então precisa de desenho.
- Primeira rodada pelo atalho (07/12): 26 ASOs na conferência (20 com data sugerida, 6 sem), 0 falhas; 11 dos 14 vencidos têm arquivo na fila.
- Commitado e enviado para a `main` em 07/12 com ok de Matheus.

## E-mail pronto em outra guia e envio direto — 07/12/2026 (Claude)

- O `mailto:` abria na guia do GIRO (leitor de e-mail do navegador na web). Agora abre em outra guia (`abrirEmail` em `lib/email-qsms.ts` e `target="_blank"` no aviso). `teste:email-qsms` e `tsc` passaram; não testado no navegador; ainda não commitado.
- Matheus perguntou sobre enviar com um clique, sem revisão e sem abrir o Outlook. Possível pelo servidor; opções a decidir: Microsoft 365 (Graph, depende da TI), Resend (depende de verificar domínio no DNS). `RESEND_API_KEY` local não está preenchida.

## Download da pasta inteira do SharePoint (07/12/2026)

- `node scripts/baixar-sharepoint.mjs --tudo [--simular]` baixa toda a `1 - GV ATIVOS` (911 pastas + 2 arquivos soltos) na mesma pasta `Colaboradores`; não toca nos CSVs da sincronização de ASO. Relatório: `data/download_sharepoint_tudo.csv`.
- Verificado por simulação parcial (299/911, interrompida para Matheus rodar no cmd): 19.161 arquivos já locais reconhecidos, nenhum seria baixado de novo, 0 erros.
- Não rodar junto com `aso:sincronizar` (mesmo perfil do Edge). Mudança ainda não commitada.
- 07/12 13:35: o `HTTP 302` das primeiras rodadas era limite de ritmo do SharePoint (`/_layouts/15/Throttle.htm`), não sessão expirada. `pedir()` agora espaça os pedidos, pausa e retoma sozinho (vale também para `aso:sincronizar`; pausa ainda não observada em execução real). Download real iniciado pelo Claude em segundo plano às 13:36.
- 07/12 16:01: download concluído (911/911 pastas, 0 erros, nenhuma pausa por limite). No disco: 911 pastas, 51.956 arquivos, 25,7 GB; 11 arquivos com caminho de 260+ caracteres e 30 vazios (origem não conferida).

## Conferência das datas do Radar — 07/12/2026 (Claude)

- Pedido de Matheus: conferir a data de cada documento contra o Radar; o que não bater vai para a aba Conferência de exames.
- Feito: migration `0030_conferencia_radar.sql` (coluna `evento_conferido_id`; confirmar a linha corrige o exame, não cria outro), `npm run radar:conferir [--simular] [--tipo aso|avp] [--limite N]`, tela mostra "no Radar / no arquivo parece". Campo começa na data do Radar. Exames já conferidos por pessoa ficam de fora.
- Verificado: `teste:conferencia-radar` 14/0 (0030 só dentro da transação), `teste:identificar-aso`, `teste:conferencia-aso`, typecheck. Simulação AVP: 183 lidas, 177 batem, 2 divergem, 4 sem leitura. Tela não vista no navegador.
- 07/12, com ok de Matheus: 0030 aplicada (`teste:conferencia-radar` 13/0, `teste:avp` 18/0, `teste:acompanhamento` 128/0, consulta da tela ok), commit/push para a `main` e `radar:conferir` real iniciado. Amostra de 4 ASOs: 4 batem, ~2,5 min cada.
- Pendente: Matheus tratar a fila e ver a tela publicada. Depois da 0030 não reaplicar a 0029 sozinha.
- Observado em 07/12: o e-mail do QSMS em Configurações é de teste.

## Conferência do Radar retomada — 08/12/2026 (Claude)

- `radar:conferir` tinha parado em 07/12 (~17:00) com 187 de ~390 exames. Retomada em janela própria do PowerShell (minimizada), fora da sessão do Claude: 203 pendentes, 1º ASO "bate". Se parar, rodar de novo continua de onde parou.
- Aba Tratamento cruzada (só leitura) com a fila e a pasta local baixada em 07/12: nenhum documento novo resolve os 3 ASOs vencidos, as 2 AVPs vencidas nem os 2 sem ASO (esses sem pasta). Sem supervisor (4) e fora da NEO (3) não foram consultados na NEO.

## Conferência do Radar lenta: Haiku em avaliação — 08/12/2026 (Claude)

**Ao retomar, ler isto.** Complementa a seção acima. Matheus pediu a conferência por engano no chat do Warefly; o assunto é do GIRO.

- Situação em 08/12 às 07:46: 190 exames no `data/conferencia-radar.csv` (eram 187 antes de retomar; 203 pendentes na largada). Rodando na janela "GIRO - conferencia das datas".
- Problema: Matheus achou 6 a 8 h tempo demais. Ritmo medido: ~1 min 45 s por ASO; o qwen2.5vl:3b roda 100% em CPU.
- Ideia dele: usar o Haiku do plano Pro, mesmo gastando tokens. Viável por `claude -p --model haiku` (CLI instalada); 30 a 40 min é estimativa não medida, e o acerto em data manuscrita é desconhecido.
- Impedimento a decidir: ASO é dado de saúde e a regra do GIRO até aqui é leitura 100% local. **Matheus ainda não autorizou enviar nada para fora; não enviar documento sem o ok explícito dele.**
- Opções apresentadas: (a) deixar a rodada local terminar, recomendada; (b) Haiku só com o recorte de baixo da página (data, assinatura, carimbo); (c) Haiku com a página inteira (nome, CPF, resultado).
- Se ele aprovar o Haiku: antes, desligar o uso de dados para treino na privacidade do Claude; testar em 20 exames já conferidos por pessoa (há 89); **parar a rodada local antes** de gravar, porque duas rodadas juntas podem duplicar linha na fila (`enfileirar` cai na chave `radar:<evento>`).
- Retomar a rodada local: `npm run radar:conferir` (precisa do Ollama ligado).

## Onde o leitor local gasta o tempo — 08/12/2026 (Claude)

- Medido no `server.log` do Ollama, sem mexer na rodada: ~130 s por ASO, dos quais ~125 s são processar a imagem (1.882 tokens) e ~3 s a resposta. CPU i5-1135G7.
- O Ollama já reduz a página a ~1,5 MP; então recortar só ajuda se o recorte também for enviado menor, na mesma escala.
- Hipótese não testada: mandar só a parte de baixo da página (local), com a página inteira de reserva quando não bater com o Radar. Ganho estimado 25 a 40%; sem a reserva ~50%, mas exige validar nos mesmos exames de `validar-modelo-aso.mjs`. Testar exige parar a rodada.
- 07:53: 193 linhas no CSV, rodada ativa, previsão de término por volta das 15 h. Nada alterado no código; aguardando Matheus.

## Excluir exame — 08/12/2026 (Claude)

- Pedido de Matheus: botão ao lado de Abrir/Baixar em "Exames realizados" (janela do perfil e tela cheia). Escolha do Claude: apaga o exame inteiro (linha e arquivo), **só admin**.
- Feito: `supabase/migrations/0031_excluir_exame.sql` (`fn_excluir_exame`), ação `excluirExame`, `components/perfil/excluir-exame.tsx`, `BotaoExcluir` ganhou `classe`.
- Arquivo só é apagado quando nenhum outro exame ou pendência da conferência o usa; linha da conferência vira `ignorado`.
- Verificado: `typecheck` ok; `teste:excluir-exame` 15/0 (transação desfeita). Não conferido no navegador.
- **Pendente:** aplicar com `npm run db:push -- --only 0031` (pedir autorização), commit e push.
- Já existia: na aba Documentos, a remoção fica em Editar → Remover documento.

## Conferência do Radar concluída pelo Claude (Haiku/Sonnet) — 08/12/2026 (Claude)

Substitui o "ainda não autorizou enviar nada para fora" acima.

- Matheus autorizou ler a data com Haiku e Sonnet (nada acima) e confirmou que o uso de dados para treino está desligado. Vale para a conferência de datas; `aso:sincronizar` segue 100% local.
- Novo `npm run radar:conferir-claude` (`scripts/lib/aso-data-claude.mjs`): envia só os 60% de baixo da página, sem gravar a sessão; Sonnet só quando o Haiku não confirma a data do Radar. Quem está na aba Tratamento vai primeiro; Ctrl+C agora apaga os documentos baixados.
- Medido nos 30 ASOs da validação: 26 certos, 4 errados (leitor local: 17, 12, 1 sem).
- Rodada completa: 177 ASOs em ~14 min, 169 batem, 4 divergem, 4 sem leitura, 0 falhas. Fila com 8 pendentes do Radar para conferir na tela.
- Aba Tratamento: nos 5 vencidos com pasta, o documento mais novo é o mesmo do Radar (pasta baixada em 07/12). Os 2 sem ASO não têm pasta.
- `teste:identificar-aso` passou. Não commitado. As mudanças de "excluir exame" no diretório são de outro trabalho e não foram tocadas.
- Pendente: ok para apagar `%TEMP%/giro-radar-k5Anoh` e `giro-radar-lqIRGz` (cópias de exames de rodadas interrompidas).

## Selo de requisito no Radar — 08/12/2026 (Claude)

- Pedido de Matheus: mais destaque ao tipo de requisito. Coluna Requisito do Radar virou selo (`SeloRequisito` em `components/grade-itens.tsx`, `.selo-requisito` em `app/globals.css`): ASO petróleo cheio, AVP contornado; sem cores do semáforo.
- Verificado: `typecheck` ok e prévia isolada do selo. Não conferido na tela real. Sem commit.

## Botão "Mover" no Radar — 08/12/2026 (Claude)

- Pedido de Matheus: botão em cada linha para mover a etapa livremente, pulando passos, sem e-mail.
- Feito: `supabase/migrations/0032_mover_etapa.sql` (`fn_mover_etapa`; o gatilho aceita o pulo só por essa função, `fn_transicao_valida` não mudou), ação `moverEtapa`, `FormularioMover`, botão em `components/radar/botao-acao-linha.tsx`, `destinosDeMover` em `lib/acoes-etapa.ts`.
- Escolhas do Claude, a confirmar: Finalizado, Cancelado e Inapto ficam fora do Mover (botões próprios); quem está inapto só alterna entre as duas etapas da tratativa; todo operador pode mover.
- Verificado: `typecheck`; `teste:mover-etapa` 25/0 (transação desfeita); `teste:acoes`, `teste:abas`, `teste:radar-linha`, `teste:acompanhamento-ui`. Não visto no navegador.
- **Pendente:** aplicar com `npm run db:push -- --only 0032` (pedir autorização) **antes** de publicar o app; commit e push.

## Publicação de Mover e Excluir exame — 09/12/2026 (Claude)

- Com autorização de Matheus: `db:push --only 0031,0032` aplicado (ok) e commit `312acfc` enviado para `main`. Os dois "Pendente" acima (aplicar, commit e push) estão resolvidos.
- Depois de aplicar: `teste:mover-etapa` 24/0, `teste:excluir-exame` 14/0, `tsc` limpo.
- Pendente: conferir as telas no navegador (botão "Mover" no Radar e "Excluir exame" no perfil), ainda não vistas.

## Classificar colunas na lista de Colaboradores — 09/12/2026 (Claude)

- Pedido de Matheus: poder classificar as colunas da lista de Colaboradores (`/colaboradores`).
- Feito: cabeçalhos clicáveis em Colaborador (nome), Matrícula, Cargo, Supervisor e Status, reaproveitando `CabecalhoOrdenavel` do Radar (agora exportado de `components/grade-itens.tsx`, com `className`). Clique 1 = crescente, 2 = decrescente, 3 = volta à ordem padrão (alfabética pelo nome). Estado em `?ordem=…&dir=…` (`lib/regras-colaboradores.ts`: `comparadorPessoas`, `normalizarFiltros`, `filtrosParaBusca`).
- Escolhas do Claude, a confirmar: Status crescente = pior primeiro (ordem do semáforo; mesmo status, menos dias primeiro); matrícula é numérica; cargo/supervisor vazios ficam sempre no fim; em Desligados a coluna Situação não classifica.
- Verificado: `teste:colaboradores` (inclui 8 casos novos) e `tsc --noEmit` limpos. Não visto no navegador. Sem commit.

## Exportar CSV da fila "Falta lançar no GESET" — 09/12/2026 (Claude)

- Pedido de Matheus: botão para extrair em CSV a aba "Falta lançar no GESET" (Radar, `?fila=geset`).
- Feito: botão "Exportar CSV" no cartão de filtros de `components/geset/lista-geset.tsx`. Baixa a fila inteira que casa com a busca e o requisito da tela (ignora a página), lendo em lotes de 1000 (`buscarTodasPendenciasGeset` em `lib/consulta-geset.ts`). O CSV é gerado em `lib/csv-geset.ts`: separador `;`, UTF-8 com BOM, CRLF, datas dd/mm/aaaa, proteção contra fórmula do Excel (apóstrofo em texto que começa com `=+-@`). Arquivo `falta-lancar-geset-AAAA-MM-DD.csv`.
- Colunas (escolha do Claude, a confirmar): Matrícula, Colaborador, Cargo, Supervisor, Requisito, Data do documento, Vencimento, Concluído há (dias), Última cobrança.
- Verificado: `teste:geset-ui` (inclui 10 casos novos) e `tsc --noEmit` limpos. Não visto no navegador. Sem commit.

## Regra nova: ASO de retorno ao trabalho não substitui o periódico — 09/12/2026 (Claude) — SUBSTITUÍDA à tarde, ver o fim deste arquivo

- **Regra de Matheus:** quem fez ASO de **retorno ao trabalho** (afastou-se e voltou) **ainda precisa fazer o ASO periódico**. O retorno não reinicia o relógio de 12 meses do periódico.
- **Caso que originou (23555, Adailton Cândido Araújo)**, conferido nos PDFs da pasta local de documentos: periódico 02/02/2024 (apto), **retorno 05/02/2025**, **periódico 05/02/2026** (apto, arquivo "ASO 2026.pdf"), **retorno 30/07/2026** (apto). No banco só existe um evento de "ASO Periódico", de 30/07/2026, vindo do arquivo "ASO RT - ..." (importado em 04/11/2026). Vencimento no sistema: 30/07/2027; o correto pela regra: **05/02/2027** (periódico de 05/02/2026 + 12 meses). Sem item aberto hoje; com a data certa ele entra na janela de 90 dias (cerca de 58 dias).
- **Causa:** `importar-documentos-aso` e o modelo de dados não distinguem tipo de exame; todo ASO vira "ASO Periódico" (o arquivo de retorno é o mais recente e vence na escolha). O nome do arquivo ("RT") e a caixa "Retorno ao Trabalho" do ASO são os sinais.
- **Mesmo efeito em mais 7 ativos** com evento vindo de arquivo "ASO RT": 23837 Bruno (02/03/2026, com item `agendado` para 02/03/2027), 23819 Geraldo (01/06/2026; há outro evento de 15/09/2026), 23695 Juarez (13/03/2026), 26294 Julio (26/05/2026; há outro de 25/05), 34707 Leno (15/07/2026), 23914 Luciano (27/07/2026), 20022 Romário (16/09/2026). Falta conferir, um a um, qual foi o último periódico verdadeiro. AVP também tem arquivos "AV PSIC RT" (23836, 23585, 23695, 26294): a regra de Matheus falou só de ASO, perguntar se vale para AVP.
- **Decisão de Matheus (09/12/2026):** corrigir os 8 casos e a regra **vale também para a avaliação psicológica (AVP)**.
- **Corrigido em 09/12/2026** com `scripts/corrigir-retorno-ao-trabalho.mjs` (simula por padrão; `--gravar` grava; idempotente; relatório em `data/correcao-retorno-ao-trabalho.csv`, ignorado pelo Git). Cada documento foi aberto e o tipo/data lidos da imagem, não do nome do arquivo. Por caso: o evento de retorno sai do ciclo (mesmo caminho da `fn_excluir_exame`, com trilha), o PDF do retorno vai para a aba Documentos ("ASO (retorno ao trabalho)" / "Avaliação Psicológica (retorno ao trabalho)"), entra o último periódico de verdade com o PDF, e o item aberto é realinhado. Depois, `fn_gerar_itens_pendentes()` criou 10 itens.
- **Resultado (vencimento no sistema depois da correção):** Adailton ASO 05/02/2027 (programar) e AVP 01/02/2026 (vencida); Bruno ASO 03/11/2026 (vencido, item `agendado` realinhado); Geraldo ASO 01/12/2024 e AVP 01/12/2025 (últimos periódicos são de 12/2023; ele teve 3 retornos); Juarez ASO 28/04/2026 e AVP 08/05/2026 (vencidos); Julio ASO 25/05/2027 (só saiu o retorno de 26/05; o periódico de 25/05 já existia); Leno ASO 16/06/2026 (vencido; ver abaixo); Luciano ASO 24/01/2026 e AVP 07/02/2026 (vencidos); Romário ASO 27/11/2026 (vencido há 12 dias).
- **Escolhas do Claude, a confirmar:** (1) o ASO **admissional** de Leno (16/06/2025) conta como início do ciclo de 12 meses; (2) o AVP feito junto do ASO de retorno (Adailton 28/07/2026, que o ASO lista como exame do retorno) foi tratado como retorno, mesmo sem o atestado dizer isso; (3) os 12 eventos novos ficaram **sem `geset_lancado_em`** e aparecem em "Falta lançar no GESET" (ninguém confirmou o lançamento dos exames antigos).
- **Nome de arquivo não é confiável:** "AV PSIC RT 2025.pdf" do Diego (23836) é na verdade o atestado de **exame periódico** de 22/09/2025, então ficou como está; e o ASO de retorno do Geraldo de 15/09/2026 estava como "Conferência manual" sem "RT" no nome. Handerson (23585) tem um evento de AVP "RT 2024" (06/12/2024) já superado por AVPs posteriores; não mexi.
- **Varredura dos demais ativos (09/12/2026, Claude):** conferidos visualmente os **247 ASOs vigentes** (último evento apto de cada ativo): **nenhum tem a caixa "Retorno ao Trabalho" marcada** (todos Periódico, ou Admissional nos contratados de jun–jul/2026, que contam como início do ciclo). Método: OCR do Windows com posição das palavras, recorte da caixa ao lado de "Retorno ao Trabalho" e leitura das imagens; onde o OCR errou a palavra ("Retomo"), refeito com outra âncora; 44 formulários foram lidos pela faixa "Tipo de exame". A medição automática de escuridão da caixa **não separa** marcada de vazia (0,09–0,23 nos dois grupos), então não serve de filtro. A AVP não tem caixa de tipo; as 3 AVPs vigentes que coincidem com ASO já substituído (23932, 20063, 30655) são de ASO periódico. O que a varredura **não** vê: retorno que ainda não foi importado/lançado.
- **Achado fora do escopo (a decidir com Matheus):** o ASO vigente de 27630 (evento de 17/11/2026, lançado por tela) tem como documento um **Contrato de Trabalho**, não um ASO; e o de 32739 (conferência manual de 12/11/2026, ASO e AVP) tem um **Encaminhamento para exame médico** ainda sem conclusão. Nada foi alterado nesses dois.
- **Tipo de exame no sistema (migration 0033, aplicada em 09/12/2026, Claude):** `eventos_requisito.tipo_exame` = `periodico` (padrão) | `admissional` | `retorno`. Só `retorno` fica fora do ciclo.
  - Banco: `vw_status_colaborador` e `vw_pendencias_geset` ignoram retorno; `vw_eventos_colaborador` traz o tipo e não dá "vence em" ao retorno; `fn_conclusoes_por_mes` não conta retorno. `fn_registrar_aso_retroativo`, `fn_confirmar_aso_conferencia` e `fn_lancar_exame_conferido` ganharam `p_tipo_exame` (padrão `periodico`; as assinaturas antigas saíram, chamadas com menos argumentos seguem valendo). Com `retorno` o evento é gravado, mas não conclui nem reposiciona o item aberto, e a data dele não entra no "último apto". Nova `fn_definir_tipo_exame(evento, tipo)` (operador) troca o tipo de um exame já registrado, realinha o item aberto e audita.
  - App: select "Tipo de exame" em "Lançar exame anterior" e em cada linha da Conferência de exames (padrão sugerido pelo nome do arquivo: RT/retorno → retorno, só palpite); coluna "Tipo" com lápis em "Exames realizados" (painel e página cheia), "Retorno ao trabalho" aparece como "não conta para o vencimento"; dashboard (concluídos e antecedência) ignora retorno. Mensagem de sucesso avisa que o vencimento do periódico não mudou.
  - Automação: `identificar-aso.mjs` não importa mais sozinho um arquivo cujo nome indica RT/retorno (vai para a conferência, motivo `retorno_ao_trabalho`) e ignora retorno ao decidir qual é o "último ASO"; `conferir-datas-radar.mjs` também. `importar-exames`/`importar-documentos-aso` não mudaram (carga inicial de periódicos; só anexam arquivo).
  - Testes: `npm run teste:tipo-exame` (42 casos, banco, em transação desfeita) e casos novos em `teste-conferencia-aso`/`teste-identificar-aso`; semáforo, GESET, acompanhamento (128), permissões (70), AVP, conferência do Radar e exclusão seguem passando; `tsc` limpo. Não rodei `next build` (há `.dev-server.log`/`.prod-server.log` e o build mexeria no `.next`), nem abri as telas no navegador.
  - **A confirmar com Matheus:** (1) o retorno também some da fila "Falta lançar no GESET" (ela mostra o exame que define o vencimento); se o QSMS precisar lançar o ASO de retorno no GESET, a fila precisa incluí-lo numa migration seguinte; (2) admissional conta como início de ciclo; (3) não há "demissional" nem "mudança de função" no tipo (o formulário do ASO tem as duas caixas): se alguma delas também não deve reiniciar o periódico, entra como novo valor da coluna.
  - Limite conhecido: `fn_definir_tipo_exame` não reabre um item que o exame trocado já tinha concluído, nem desfaz o ciclo seguinte que ele abriu; só realinha o vencimento dos itens abertos.

## Menos etapas no acompanhamento — 09/12/2026 (Claude)

- **Pedido de Matheus:** reduzir os status. Decisões: "Combinar data com supervisor" **fica, com outro nome** (proposta do Claude: **"Definir data"**, a confirmar); "Aguardando QSMS" fica; "Confirmando com supervisor" **sai** (o contato é por fora); "Agendado" fica; "Exame feito — falta o ASO" **sai** (registrar o resultado com o ASO já dá apto). Quando o QSMS sugere outra data, o item **volta para Definir data** com a data sugerida visível (opção A escolhida por Matheus).
- Documentos: `docs/superpowers/specs/2026-12-09-reduzir-etapas-design.md` e `docs/superpowers/plans/2026-12-09-reduzir-etapas.md`.
- **Feito (não aplicado no banco):** `supabase/migrations/0034_reduz_etapas.sql` converte `confirmando_supervisor` → `previsto` (mantém `data_sugerida_qsms`) e `enviado_clinica` → `agendado`; fecha o `check` e `fn_transicao_valida`; `fn_registrar_resposta_qsms` ("sugeriu" → `previsto`); `fn_mover_etapa` só com previsto/data_proposta/agendado; `fn_registrar_resultado` e `fn_registrar_desfecho` passam a valer a partir de `agendado` (o plano não previa; sem isso o resultado direto do agendado quebraria); removidas `fn_supervisor_aceitou` e `fn_enviar_clinica`. Idempotente.
- No app: `Etapa` perde as duas; `EtapaAposentada` guarda os rótulos para o histórico antigo; sai o formulário "resposta do supervisor"; `registrarResultado` não chama mais `fn_enviar_clinica`; "Enviar data ao QSMS" já vem com a data sugerida (se não venceu); a data sugerida aparece na linha de "Definir data"; faixa "Para agir" com 5 entradas; "Mover" só com Definir data, Aguardando QSMS e Agendado.
- Escolhas do Claude, a confirmar: nome "Definir data"; pré-preencher a data sugerida; funções que só citam as etapas antigas em listas (`fn_sla_da_etapa`, `vw_itens_abertos`, `fn_confirmar_aso_conferencia`, `fn_enviar_data_qsms`, `fn_registrar_comparecimento`) **não foram reescritas** (o `check` impede item nelas; letra morta inofensiva).
- **Contagem no banco real (09/12/2026, só leitura):** previsto 100, agendado 7, **enviado_clinica 4**, concluído 48, cancelado 2; confirmando_supervisor, data_solicitada e aguardando_documento: 0. A 0034 moveria os 4 de "Exame feito" para Agendado. Histórico: 6 linhas citam as etapas antigas (continuam legíveis).
- Verificado (testes de banco em transação desfeita; 0034 carregada na própria transação): `teste:reduz-etapas` 27/0 (novo), `teste:acompanhamento` 121/0, `teste:mover-etapa` 24/0, `teste:permissoes` 69/0, `teste:semaforo` 16/0, `teste:geset` 34/0, `teste:avp` 18/0, `teste:conferencia-radar` 13/0, `teste:excluir-exame` 14/0, `teste:tipo-exame` 42/0, `teste:acoes`/`faixa`/`abas`/`acompanhamento-ui` verdes, `typecheck` limpo, `npm run build` ok. `teste:neo-sync` 93/2: as 2 falhas **já existiam** antes (conferido sem as mudanças): "operador lê supervisor_apelidos" (n=2) e "aplicação manual grava origem e o usuário recebido". `next lint` não roda (repo sem ESLint configurado). Não visto no navegador.
- Os testes de banco que usavam a sonda `fn_transicao_valida('data_proposta','confirmando_supervisor')` para saber se a 0028 estava aplicada passaram a usar `to_regprocedure('public.fn_enviar_data_qsms(uuid[],date,text)')`; sem isso a 0034 faria a 0028 ser recarregada por cima.
- **Publicado em 09/12/2026 (com autorização de Matheus):** `db:push --only 0034` aplicado (ok; banco real agora: agendado 11, previsto 100, concluído 48, cancelado 2; `fn_supervisor_aceitou` e `fn_enviar_clinica` removidas) e commit `bdb737a` enviado para `main`. Depois de aplicar: `teste:mover-etapa` 24/0, `teste:acompanhamento` 121/0, `teste:permissoes` 69/0, `teste:reduz-etapas` 23/0 (com a 0034 já no banco ele pula a prova da conversão, que só dá para fazer antes de aplicar). Como banco e app não são compatíveis entre versões, o app novo só funciona depois da 0034: conferir se o build da Vercel passou; sem migration de volta.
- **"Aguardando documento" sai também — 09/12/2026 (pedido de Matheus: "será registrado no botão Registrar resultado; se estiver apto será o fim da jornada").** Feito, **não aplicado no banco e não publicado**: `supabase/migrations/0035_sem_aguardando_documento.sql` converte qualquer item que sobrasse em `aguardando_documento` para `agendado` (no banco real eram 0), fecha o `check` e `fn_transicao_valida` e remove `fn_concluir_item`. Nenhuma função do fluxo leva item para essa etapa desde a 0018/0021; `fn_registrar_resultado` com ASO já vai direto de `agendado` para `concluido`. No app: sai a ação `concluir_documento` ("Anexar ASO e concluir"), o formulário `formulario-concluir.tsx`, a server action `concluirItem` e os cartões em `acoes-item.tsx` e `botao-acao-linha.tsx`; `Etapa` perde a etapa, `EtapaAposentada` ganha (só para rotular histórico). `data_solicitada` **continua** (Matheus pediu só o Aguardando documento). Testes: novo `teste:sem-aguardando-documento` 14/0 (0035 carregada na transação), `teste:acompanhamento` 121/0, `teste:mover-etapa` 24/0, `teste:reduz-etapas` 23/0, `teste:permissoes` 66/0 (saíram 3 casos de `fn_concluir_item`), puros verdes, `tsc` e `npm run build` ok. `teste-fluxo.mjs` (obsoleto) e as docs históricas ainda citam a etapa. Os testes que comparam `criado_em` dentro da transação eram frágeis (todas as linhas de histórico têm o mesmo instante); passaram a procurar a linha pelo conteúdo. Para aplicar: `npm run db:push -- --only 0035` (sem migration de volta). A ordem com o deploy não importa na prática: o app novo não chama `fn_concluir_item` e, no app antigo, a única tela que a usava só aparece para itens em `aguardando_documento`, que são 0.
- **Pendente:** (1) conferir as telas no navegador e o build da Vercel; (2) decidir se `data_solicitada` (0 itens) também sai (mexe em `fn_solicitar_data` e `fn_agendar`); (3) confirmar o nome "Definir data"; (4) menores do revisor, sem correção: os 4 itens convertidos mostram "Parado há 0 dias" (`etapa_desde` zerado); a conferência de ASO não oferece mais o e-mail ao QSMS quando o item voltou para Definir data com data sugerida (`ETAPAS_COM_AGENDAMENTO`); comentários, `README.md` e `contexto_geral.md` ainda citam `enviado_clinica`.

## ASO de retorno ao trabalho VALE como periódico — decisão de Matheus, 09/12/2026 (tarde) (Claude)

- **Substitui a regra da manhã** ("Regra nova: ASO de retorno ao trabalho não substitui o periódico", acima, e a migration 0033). Matheus: o ASO de retorno ao trabalho, quando contempla todos os requisitos para voltar a exercer a função, é válido como ASO periódico; vale também para a AVP (escolha dele). Todo exame apto define o vencimento (ASO 12 meses, AVP 24).
- **Feito, NÃO aplicado no banco e NÃO publicado (aguarda OK de Matheus):**
  - `supabase/migrations/0036_retorno_vale_como_periodico.sql`: converte eventos `retorno` em `periodico` (hoje: 0 no banco), fecha o check da coluna em `periodico`/`admissional`, devolve às views `vw_status_colaborador`, `vw_pendencias_geset`, `vw_eventos_colaborador` e à `fn_conclusoes_por_mes` a contagem de todo exame apto, devolve `fn_lancar_exame_conferido`, `fn_confirmar_aso_conferencia` e `fn_registrar_aso_retroativo` o comportamento sem exceção (o parâmetro `p_tipo_exame` fica nas assinaturas, só aceita `periodico`/`admissional`) e remove `fn_definir_tipo_exame`. A coluna `tipo_exame` fica (histórico) e o app não a usa mais. A 0033 não foi editada.
  - App e automação: o código do commit `d727ebc` foi desfeito (sem o select "Tipo de exame" em "Lançar exame anterior" e na Conferência, sem a coluna/lápis "Tipo" em "Exames realizados", sem avisos de "não conta para o vencimento"; `lib/dominio.ts` sem `MotivoExame`; dashboard conta tudo; `identificar-aso.mjs` e `conferir-datas-radar.mjs` voltam a tratar arquivo RT como periódico, sem mandar para a conferência). Saiu o teste `teste:tipo-exame`; entrou `teste:retorno-periodico` (14 casos: antes da 0036 o retorno é ignorado, depois vira periódico e define o vencimento; check recusa `retorno`; item aberto reposicionado; roda duas vezes).
  - `scripts/restaurar-retorno-ao-trabalho.mjs` (simula por padrão, `--gravar` grava, idempotente) desfaz a correção dos **8 colaboradores** (23555, 23837, 23819, 23695, 26294, 34707, 23914, 20022): recria cada evento de retorno com o **mesmo id** (da trilha `auditoria_colaborador`) e o PDF original (continua no bucket `asos`; caminho vem de `data/correcao-retorno-ao-trabalho.csv`), `geset_lancado_em` = 13/11/2026 para os vindos da importação de 04/11 e vazio para os de conferência manual, apaga a cópia "(retorno ao trabalho)" da aba Documentos, realinha o item aberto e cancela o item que a própria correção abriu hoje e que agora vence a mais de 90 dias (com motivo). Os periódicos antigos que a correção lançou ficam no histórico. `corrigir-retorno-ao-trabalho.mjs` virou obsoleto (exige `--forcar`).
  - **Simulação (09/12/2026, transação desfeita) dos vencimentos depois da restauração:** Adailton ASO 30/07/2027, AVP 28/07/2028; Bruno ASO 02/03/2027; Geraldo ASO 15/09/2027, AVP 15/09/2028; Juarez ASO 13/03/2027, AVP 13/03/2028; Julio ASO 26/05/2027; Leno ASO 15/07/2027; Luciano ASO 27/07/2027, AVP 27/07/2028; Romário ASO 16/09/2027. Itens que seriam cancelados por terem sido abertos pela correção e deixarem de ser devidos: ASO de Adailton, Juarez, Leno, Luciano e Romário e AVP de Adailton, Geraldo, Juarez e Luciano. **Atenção:** o item de ASO do Geraldo está em `data_proposta` (alguém já tratou) e passaria a vencer 15/09/2027: só é realinhado, a conferir com quem tratou; o de Bruno está `agendado` e só é realinhado. O AVP de Geraldo de 15/09/2026 já existe (lançado depois da correção) e não é recriado.
- Verificado: `tsc` limpo; `teste:retorno-periodico` 14/0, `teste:conferencia-aso`, `teste:identificar-aso` e os puros verdes; `teste:semaforo` 16/0, `teste:geset` 34/0, `teste:avp` 18/0, `teste:conferencia-radar` 13/0, `teste:excluir-exame` 14/0, `teste:acompanhamento` 121/0, `teste:mover-etapa` 24/0, `teste:reduz-etapas` 23/0, `teste:sem-aguardando-documento` 14/0, `teste:permissoes` 66/0. Não vi as telas no navegador.
- **Ordem para publicar (precisa do OK de Matheus):** `npm run db:push -- --only 0035` e `--only 0036` (sem migration de volta), depois `node scripts/restaurar-retorno-ao-trabalho.mjs --gravar`, depois commit e push. A 0036 pode ir antes ou depois do deploy: o app novo não passa `p_tipo_exame`, e o app antigo passa só `periodico`/`admissional`... **exceto** se alguém escolher "Retorno ao trabalho" no app antigo entre a 0036 e o deploy: a função recusaria. Por isso: aplicar a 0036 junto do deploy.
- O que fica no código por ser histórico: a coluna `eventos_requisito.tipo_exame` (padrão `periodico`), `lib/dominio.ts` não a conhece; a migration 0033 e a seção da manhã continuam acima como registro.
- **PUBLICADO em 09/12/2026 (autorizado por Matheus: "pode aplicar e publicar"):** `db:push --only 0035` e `--only 0036` aplicados (ok); `fn_concluir_item` e `fn_definir_tipo_exame` não existem mais. `restaurar-retorno-ao-trabalho.mjs --gravar` rodou nos 8 colaboradores (os vencimentos são os da simulação acima; nova simulação não encontra mais nada a restaurar). Itens cancelados por terem sido abertos pela correção: ASO de Adailton, Juarez, Leno, Luciano e Romário; AVP de Adailton, Geraldo, Juarez e Luciano. Item de ASO do Geraldo (`data_proposta`) e de Bruno (`agendado`) só realinhados. Etapas no banco depois: agendado 11, data_proposta 1, previsto 99, concluído 48, cancelado 2 (antes da restauração; os cancelamentos acima saem de `previsto`). Commit enviado para `main` junto com a 0035 ("Aguardando documento" fora). **Pendente:** conferir o build da Vercel e abrir as telas no navegador (Radar, ficha do item, "Lançar exame anterior", conferência de ASO).

- **10/12/2026 (Claude) — desligamento manual desfeito pela sincronização da NEO.** Matrículas 28413 e 30780 foram desligadas no GIRO e religadas pelo cron `sincronizar-neo` (diário, 06:29 BRT): a NEO ainda as traz como ativas e `fn_sincronizar_neo` (0024) copia `ativo` e `data_desligamento` como a NEO manda. Confirmado na trilha (28413: desligado 08/12 e 09/12, religado 09/12 e 10/12). **Pendente:** Matheus decidir se o desligamento manual passa a prevalecer sobre a NEO. Nada alterado em código nem no banco.
- **10/12/2026 (Claude) — desligar/reativar vale no GIRO e na NEO (decisão de Matheus).** `alternarAtivo` grava primeiro na NEO (`alterarSituacaoNeo`) e só depois no GIRO; sem `neo_id`, só no GIRO com aviso. Função `giro-colaboradores` da NEO ganhou `desligar`/`reativar`. Spec e plano `2026-12-10-desligamento-nos-dois-sistemas*`. Testes de cliente, núcleo e typecheck ok. **Publicado em 10/12:** Matheus publicou a função; conferida no ar (401/404/400, 311 cadastros); GIRO em `0446d83`; 28413 e 30780 desligados nos dois sistemas, e a sincronização simulada não muda nada. Falta conferir o botão na tela em produção.

## Aba Documentos mostra o último ASO e a última AVP — 15/12/2026 (Claude)

- Origem: Matheus perguntou por que o OTAVIO AUGUSTO (27772) aparecia sem documento tendo o ASO na pasta. O ASO e a AVP dele estavam anexados ao **exame** (bucket `asos`, aba ASO), mas a aba Documentos só lia `documentos_colaborador`.
- Feito: cartão "Último ASO e última AVP" no topo de "Documentos anexados" (`components/perfil/aba-documentos.tsx`), com Abrir/Baixar (`LinksDocumento`). `carregarUltimosExames` e `escolherUltimosExames` em `lib/consulta-colaborador.ts`. **Não copia nada** para `documentos_colaborador`: lê o exame mais recente por `data_documento` de `vw_eventos_colaborador`, então um exame novo aparece sozinho. Sem exame do requisito, a linha diz "sem registro".
- Conferido no banco real (só leitura, 15/12): dos 246 ativos, todos têm o último ASO com arquivo e existente no storage; as 231 AVPs idem; 0 sem registro de ASO e 0 de quem exige AVP sem AVP. Ou seja, não havia nada a anexar.
- Verificado: `npm run teste:ultimos-exames` (4 casos) e `tsc --noEmit` limpos. Não visto no navegador. Sem commit.
- Não mexi nas mudanças preexistentes de `components/sidebar.tsx`, `components/icones.tsx` e `lib/sidebar.ts` (de outro trabalho).

## Documentos mudaram de OneDrive — 29/12/2026 (Claude)

- Origem nova: OneDrive de Nathallya (DP), `Documents/7 - DOCUMENTOS EMPREGADOS - GV/1 - GV ATIVOS`. O local de Neiliane (citado nas seções anteriores) não vale mais.
- `scripts/baixar-sharepoint.mjs` aponta para o novo (vale para `aso:sincronizar` e o atalho). A sessão Edge salva acessou sem novo login.
- `--tudo --simular` agora grava `data/comparacao_sharepoint.csv` (novo, mudou, movido, so_no_computador). "Igual" = mesmo caminho e tamanho; o conteúdo não é comparado.
- Resultado: 908 pastas, 0 erros; 51.568 iguais, 186 novos, 4 mudaram, 175 movidos/renomeados, 209 só no computador (191 são duas pastas inteiras, fora do mapa 211). No mapa 211, nenhuma pasta sumiu; novos: 22 de ASO e 11 de AVP.
- Feito com ok de Matheus (29/12): cópia dos 4 que mudaram em `Área de Trabalho\Colaboradores - versões antigas`; `aso:sincronizar` (87 baixados, 68 pendentes na conferência = 45 ASO + 23 AVP, 0 importados, 0 falhas); depois `--tudo` (283 baixados, 0 erros, 908/908). Nada foi apagado do disco.
- Das 68 pendências, pela data sugerida: 21 mais novas que o registrado, 8 iguais, 11 mais antigas, 28 sem data. Arquivo movido/renomeado e nunca registrado em `aso_arquivos` volta à fila como novo (34 dos 68).
- Pendente: Matheus conferir a fila; perguntar à DP pelos exames da 211 que saíram sem substituto (lista em `data/comparacao_sharepoint_29-12.csv`). Script, memória e nota commitados na `main` com ok de Matheus (29/12).
