# 04 — Marca, interface e sistema de design

Fonte: `app/globals.css` (tokens e classes), `app/layout.tsx`, `docs/identidade-visual.md`, `public/*.svg`, `components/casca-login.tsx`, `components/sidebar.tsx`, `components/ui/`. Os valores abaixo foram conferidos no código em 19/11/2026 e **prevalecem sobre a documentação**, que registra duas gerações da identidade (a da primeira versão usava Inter e fundo bege `#F2F1EC`).

Importante: o repositório não traz moodboard, pesquisa de marca, testes de usabilidade nem versões anteriores de logotipo. Este documento descreve o resultado visual observado. Não existe evidência para narrar um "processo criativo" com etapas além do que está na memória (ver seção 8).

## 1. Marca

- **Nome:** GIRO, com assinatura "Gestão integrada de requisitos ocupacionais". CONFIRMADO (`public/logo-giro.svg`).
- **Símbolo:** doze traços radiais em petróleo, como um mostrador ou roseta, envolvidos por um arco grafite quase fechado que termina em ponta de seta: a ideia de ciclo (o "giro" do ASO a cada 12 meses) com doze marcas. A leitura "doze meses" é INFERIDA (o documento fala em "doze traços" sem explicar o motivo). CONFIRMADO o desenho (`public/simbolo-giro.svg`).
- **Variações oficiais:** assinatura horizontal para fundo claro e para fundo escuro, símbolo colorido, símbolo monocromático em `currentColor`, favicon reduzido a sete traços com traço mais grosso. CONFIRMADO.
- **Regra de uso:** os doze traços fecham abaixo de 24 px; abaixo disso usar o `favicon.svg`. CONFIRMADO (`docs/identidade-visual.md`).
- **Aplicações reais:** tela de login (painel escuro e versão clara no celular), ícone do app e da tela inicial (PWA), logo no cartão da sidebar. CONFIRMADO.

Ponto de atenção para a arte final: os SVGs da assinatura ainda declaram `font-family="Inter, 'Segoe UI'..."` no texto "GIRO" e na linha descritiva, e a cor `#5F5E5A` na assinatura, enquanto o produto passou para IBM Plex Sans em 17/11/2026. Antes de usar em frames, converter o texto para curvas, ou recompor com IBM Plex Sans, para o resultado não depender da fonte instalada.

## 2. Paleta (tokens de `app/globals.css`)

| Papel | Token | Valor | Uso |
|---|---|---|---|
| Marca | `--color-brand` | `#0E7C74` | ações primárias, links, item ativo da sidebar |
| | `--color-brand-hover` | `#0A635C` | estado de hover |
| | `--color-brand-light` | `#4FB3A6` | petróleo claro sobre fundo escuro |
| | `--color-brand-wash` | `#E3F1EF` | destaque suave, realce de opção |
| Neutros frios | `--color-mist` | `#E4E7EA` | fundo da aplicação |
| | `--color-surface` / `--color-surface-2` | `#FFFFFF` / `#F3F5F6` | cartões e tabelas / cabeçalho de tabela |
| | `--color-ink` | `#1E2226` | texto primário (grafite frio) |
| | `--color-ink-muted` / `--color-ink-faint` | `#565D64` / `#858C93` | texto secundário / legendas |
| | `--color-line` / `--color-line-strong` | `#E1E4E8` / `#C5CBD1` | divisórias / bordas de campo |
| Sidebar | `--color-sidebar-bg` | `#132523` | verde petróleo profundo (com degradê radial `#1F3D39` → `#132523` → `#09130F`) |
| Semáforo (reservado) | regular | fundo `#EAF3DE`, texto `#27500A` | |
| | programar | `#FAEEDA`, `#633806` | |
| | atenção | `#FAECE7`, `#712B13` | |
| | crítico | `#FCEBEB`, `#791F1F` | |
| | vencido e sem registro | `#23262B`, texto `#F2F1EC` | |

Nota de coerência: o grafite do logotipo e do status "vencido" é `#23262B`; o texto da interface usa `#1E2226`. A diferença é pequena, mas deve ser escolhida conscientemente na arte.

## 3. A regra que define o design

O topo do `globals.css` e o documento de identidade dizem a mesma coisa: verde, âmbar, coral e vermelho pertencem **exclusivamente** ao semáforo de conformidade. Ação e navegação usam petróleo e grafite. Consequências visíveis no código:

- O token `--color-destructive` do shadcn foi remapeado para **grafite**: o botão "Excluir" não é vermelho, para o vermelho continuar significando "vencido". A confirmação de uma ação destrutiva é feita por texto e diálogo.
- A sidebar tem um tom escuro próprio, deliberadamente diferente do preto do status "vencido" (`#23262B`).
- O hover das linhas da lista não preenche de petróleo sólido: sobre petróleo saturado, âmbar e coral perderiam contraste justamente na linha que está sendo olhada.
- **Exceção consciente e documentada:** na aba Agendado do Radar, a linha de um exame marcado para amanhã ganha o fundo e a faixa do status crítico (`.linha--amanha`), porque o recado é o mesmo do semáforo (risco de ficar sem ASO).

Para a publicação, essa regra é o melhor argumento de design do projeto: a cor é informação, não decoração, e a decisão está escrita no próprio código.

## 4. Tipografia

- **IBM Plex Sans**, pesos 400, 500 e 600, carregada via `next/font/google` em `app/layout.tsx` (variável `--font-plex`), com fallback Segoe UI. CONFIRMADO. Substituiu Inter em 17/11/2026 por escolha expressa do responsável (memória).
- Fonte mono declarada (`JetBrains Mono`, Consolas) em `--font-mono`; uso efetivo não verificado.
- Escala: display 2rem, título 1,375rem, corpo 0,9375rem, rótulo 0,8125rem, legenda 0,75rem.
- Peso 600 só no título da página; 400 e 500 no painel ("peso 700 pesa demais numa tela de tabela densa", `docs/identidade-visual.md`).
- `tabular-nums` em células de tabela, matrículas e datas, para os dígitos não dançarem entre linhas.

## 5. Forma, elevação e movimento

- Raios de 6, 10, 14 e 18 px. Sombras em quatro níveis (plano, suave, média, alta), todas **tingidas de petróleo escuro `#132523`** e não de preto, em duas camadas (contato curto e difusa com spread negativo). CONFIRMADO (comentários do CSS).
- Movimento com **uma única curva** (`cubic-bezier(0.4, 0, 0.2, 1)`) e três durações (150, 200 e 250 ms). `prefers-reduced-motion` respeitado. Há animações aprovadas: entrada de página, números que contam (CSS `@property`), gráficos que crescem, barra de progresso no topo ao navegar, barra dentro do botão ocupado. CONFIRMADO no CSS; a lista da memória descreve a aprovação.
- Foco visível por teclado em todos os controles; botões e campos com no mínimo 42 px.

## 6. Componentes e padrões de interface

| Componente | O que resolve | Evidência |
|---|---|---|
| Selo de status (`.status`) | semáforo em seis estados, só com o nome (sem bolinha), com os dias numa coluna "Faltam" separada (vencido em negativo) | `components/selo-status.tsx`, `globals.css` |
| Quadro de lista (`.quadro-lista`) | abas de etapa com contagem e ponto petróleo na "sua vez", tabela e paginação no mesmo cartão | `components/radar/abas-etapa.tsx`, `components/grade-itens.tsx` |
| Filtros em pílula (`.filtro-suspenso`) | filtros compactos com menu Radix | `components/filtro-suspenso.tsx` |
| Destaque da vez | só a etiqueta do responsável que está logado fica petróleo e o botão da linha fica cheio; nas demais, cinza e contornado; a linha não é pintada | `lib/dominio.ts` (`ehVezDe`), `.etiqueta--minha` |
| Cartões de semáforo e KPIs | números grandes clicáveis que abrem a lista de quem está naquele número | `components/dashboard/` |
| Perfil do colaborador em janela | 1040 px, altura fixa, tela cheia no celular; abas Visão geral, ASO, Documentos, Cadastro, Histórico | `components/perfil/`, `components/ui/dialog.tsx` |
| Sidebar flutuante escura | cartão solto da borda com cantos de 22 px, nasce recolhida em trilho de ícones, cresce com Ctrl+B, cartão do usuário com anel "Em dia" | `components/sidebar.tsx`, `lib/sidebar.ts` |
| Chave sim/não (`.opcao-chave`) | cartão com ícone, título, dica e switch real escondido (funciona em Server Actions) | `globals.css` |
| Listas suspensas nativas estilizadas | `<select>` com chevron e, em navegadores recentes, `appearance: base-select` | `globals.css` |
| Gráfico em SVG inline | curva de conclusões sem biblioteca | `components/grafico-conclusoes.tsx` |
| Login "papel de eletro" | painel escuro com grade de ECG, varredura do traço e onda saindo do símbolo; SVG e CSS puros | `components/casca-login.tsx` |

Responsividade: modificadores `.tabela--compacta` e `.tabela--responsiva` ocultam colunas secundárias e mostram o resumo sob o nome no celular; há verificação registrada em 390, 820 e 1440 px, com a ressalva de que o Radar no celular ainda rola a tabela de lado. CONFIRMADO (memória, 17/11/2026) / NÃO verificado hoje.

## 7. Arquitetura de informação

- Entrada por papel: QSMS e admin no Dashboard; supervisor no Radar filtrado na própria equipe.
- Menu em duas seções: **Operação** (Dashboard, Radar, Colaboradores) à vista; **Gestão** com grupos de Cadastros (Supervisores, Ausências) e Administração (Gestão de usuários, Tratamento), conforme o papel.
- Princípio de texto mínimo: no máximo uma frase sob cada título; explicações em dica (ⓘ). CONFIRMADO (memória, 03/11/2026; componente `components/info.tsx`).

## 8. Personalidade e o que o design diz

Sóbria, operacional, de painel de controle: fundo cinza frio, grafite, um único acento petróleo, sombra tingida da marca, tipografia humanista de peso moderado. A única cor "viva" da interface é a do semáforo, o que faz o status saltar da tela. INFERIDO a partir do conjunto; a intenção é CONFIRMADA no texto do projeto ("o painel existe para que alguém bata o olho e saiba quem não pode trabalhar amanhã").

O que a memória registra sobre como a identidade foi decidida, sem extrapolar: o responsável escolheu a animação do login entre quatro variações (03/11/2026); aprovou um exemplo navegável do redesign antes de aplicá-lo (17/11/2026); achou o bege "amarelado" e a tela "muito clara", o que levou ao cinza frio; escolheu IBM Plex Sans de forma expressa. Estes são fatos de decisão registrados, que podem ser citados como tal. Pesquisa com usuários, moodboards ou testes de usabilidade: não há evidência.

## 9. Inconsistências visuais a resolver antes de publicar

1. Logos com texto em Inter (ver seção 1).
2. `app/manifest.ts` ainda declara `background_color: "#F2F1EC"` (fundo bege antigo).
3. O e-mail semanal usa a paleta antiga (`#F2F1EC`, `#23262B`, `#5F5E5A`) em literais, por limitação de cliente de e-mail (`lib/email-semanal.ts`).
4. Usar o grafite do logotipo (`#23262B`) e o do texto (`#1E2226`) sem misturar na mesma peça.
