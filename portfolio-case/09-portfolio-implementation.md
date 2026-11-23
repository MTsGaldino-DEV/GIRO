# Portfólio visual APPWEB · GIRO

Direção e plano de execução · 19/11/2026

## Objetivo e direção

Apresentar o desenvolvimento do GIRO de ponta a ponta, usando os documentos 01–08 como fonte. APPWEB identifica o portfólio; GIRO é o projeto apresentado. Texto em português, com papel profissional de Full Stack Developer. A referência é a apresentação editorial de Nabil Designs no Behance: contraste, tipografia em escala e composições de marca. A composição será original e manterá a identidade do GIRO.

## Abordagem

Uma página HTML/CSS/JS independente na pasta solicitada permite abrir o material diretamente e exportar PDF, sem depender de login ou do banco. Integrar uma rota ao Next.js exigiria modificar o produto e misturaria apresentação com operação. Uma apresentação apenas em PDF perderia a demonstração interativa. Escolha de implementação: página local independente com PDF complementar; sem publicação externa nesta entrega.

## Requisitos

- Petróleo #0E7C74, grafite #1E2226, cinza frio #E4E7EA e IBM Plex Sans local.
- Cores de conformidade apenas em status; nenhuma decoração ou ação usa essas cores.
- Narrativa: abertura, contexto, demonstração, trabalho full stack, arquitetura, identidade e entregas.
- Demonstração visual explicitamente identificada, com dados inteiramente fictícios e sem conexão ao Supabase.
- Nenhuma métrica de impacto inventada, marca de cliente ou atribuição de autoria do logotipo.
- Navegação por âncoras, demonstração em abas, filtro de pendências e detalhes técnicos acessíveis.
- Funcionar em desktop, celular, teclado, sem movimento e com JavaScript desativado (conteúdo editorial).
- Preservar documentos e alterações preexistentes; não alterar app, lockfile ou banco.

## Plano

- [x] Criar verificação de navegação, abas, filtros, responsividade, teclado e ausência de requisições externas.
- [x] Implementar index.html, styles.css e portfolio.js, com assets existentes e fontes locais.
- [x] Criar servidor local opcional serve.mjs e instruções de abertura.
- [x] Validar no Chromium, revisar capturas desktop/mobile e gerar PDF e capa.
- [x] Atualizar README e memória local com resultados e limitações.

## Foco da revisão

Overflow em 360/390px; foco e seleção nas abas; filtro e retorno à lista completa; conteúdo com JS desativado; impressão legível sem elementos fixos. Os mockups são composições demonstrativas, não capturas do produto autenticado. O estado atual de produção e métricas de negócio permanecem não verificados.

## Verificação final

- `node portfolio-case/scripts/verify.mjs --artifacts`: 12 verificações aprovadas e PDF validado em 8 páginas.
- Chromium: 1440, 768, 390 e 360px sem overflow da página; abas com Home e seleção, filtros, menu móvel e preferência de movimento reduzido.
- Abertura direta de index.html: fontes locais carregadas e abas operantes; conteúdo editorial e Dashboard legíveis sem JavaScript.
- Impressão seleciona Dashboard e expande decisões técnicas; depois restaura o estado anterior. Quebra residual na seção de engenharia corrigida com espaçamento específico de impressão.
- PDF inspecionado por renderização e extração: 8 páginas com conteúdo, incluindo engenharia sem continuação isolada. Capturas desktop e mobile revisadas visualmente.
- `node --check` de portfolio.js e serve.mjs aprovado; servidor local respondeu HTTP 200 com UTF-8.
- Não há dependências novas no package.json nem acesso ao banco. Nenhum commit, push ou publicação externa.

## Limitações e continuidade

Verificação de navegador feita no Chromium. Safari, Firefox, aparelho físico e ambiente de produção não foram testados. Para substituir a demonstração por capturas autênticas, seguir o plano de base fictícia do documento 07. Autoria do logotipo, autorização de marcas externas e métricas de impacto seguem como questões dos documentos originais; a apresentação não faz essas atribuições ou alegações.
