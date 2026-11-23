# GIRO — material de case de portfólio

Preparado em 19/11/2026 a partir da análise do repositório e das memórias do projeto. Tudo em português do Brasil. O objetivo é servir de base para (1) a página do projeto no site pessoal e (2) uma publicação editorial no Behance.

## Apresentação visual pronta

A versão visual está em **[index.html](index.html)**. Abra esse arquivo no navegador com um duplo clique; fontes, estilos, imagens e interações estão todos na própria pasta. O projeto é apresentado como case de desenvolvimento full stack do portfólio APPWEB, com a paleta do GIRO e IBM Plex Sans.

- **[GIRO-Portfolio-Full-Stack.pdf](GIRO-Portfolio-Full-Stack.pdf):** apresentação para compartilhar, com layout próprio de impressão.
- **[Capa](assets/mockups/portfolio-capa.png)** e capturas completas de [desktop](assets/mockups/portfolio-desktop.png) e [celular](assets/mockups/portfolio-mobile.png).
- Demonstração com abas Dashboard, Radar e Perfil, filtro por status e arquitetura interativa. As telas são composições ilustrativas com dados fictícios, identificadas como demonstração; não são screenshots do sistema autenticado.
- O botão **Salvar PDF** abre a impressão do navegador. Selecione “Salvar como PDF” e ative gráficos de fundo. O PDF está configurado em A4; na impressão, todas as decisões técnicas são expandidas, e o Dashboard é selecionado temporariamente.

Para uma prévia por HTTP, execute na raiz do GIRO:

```powershell
node portfolio-case/serve.mjs
```

Abra `http://127.0.0.1:4173`. Para outra porta, defina `PORTFOLIO_PORT`. O servidor atende somente no próprio computador. Não é necessário iniciar o Next.js nem configurar o Supabase.

Verificação e regeneração dos arquivos, usando o Playwright já disponível no repositório:

```powershell
node portfolio-case/scripts/verify.mjs
node portfolio-case/scripts/verify.mjs --artifacts
```

O material foi entregue localmente, sem publicação externa. Os documentos 01–08 abaixo permanecem como pesquisa e fonte editorial; as observações históricas sobre “nenhuma execução” se referem à preparação desses documentos. Fontes locais em `assets/fonts/`, com licença SIL Open Font License incluída. Direção e verificações da apresentação em [09-portfolio-implementation.md](09-portfolio-implementation.md).

## Arquivos para o Behance

`assets/behance/` contém 8 pranchas PNG numeradas, com 1600 px de largura, uma capa específica de 808 × 632 px (`capa-behance.png`) e `publicacao.json` com título, descrição, tags, categorias e ordem das imagens. As pranchas apresentam o conteúdo editorial sem navegação ou botões de impressão; todas as decisões técnicas estão expandidas. O texto identifica as interfaces como demonstrações com dados fictícios.

Para regenerar:

```powershell
node portfolio-case/scripts/export-behance.mjs
```

A publicação no Behance foi solicitada após a entrega local. Está pendente de disponibilidade do Chrome, compartilhado com outro agente; a publicação ainda não foi efetuada.

## Resumo

O GIRO (Gestão integrada de requisitos ocupacionais) é uma aplicação web que controla o ASO periódico e a avaliação psicossocial dos colaboradores de uma unidade de campo (UEN 211). Cada vencimento vira uma tarefa com dono, etapa e prazo; a regra é executada pelo PostgreSQL; a interface tem identidade própria, centrada em um semáforo de conformidade de cores reservadas.

- **Problema:** acompanhamento por e-mail, sem dono nem prazo, e um ponto cego: quem nunca teve data registrada.
- **Proposta de valor:** *Cada ASO com dono, prazo e caminho até o fim.*
- **Diferenciais:** regras no banco; a cor como contrato; fila orientada ao responsável.
- **Stack:** Next.js 15, React 19, TypeScript, Tailwind 4, Supabase (Postgres, Auth, Storage), Zod, Resend, Vercel (hospedagem e cron), Playwright.
- **Estado:** 25 migrations, 77 commits (14/08 a 19/11/2026), em evolução ativa. Uso em produção registrado na memória, não verificado.

## Como usar estes materiais

| Arquivo | Para que serve | Quando usar |
|---|---|---|
| `01-project-discovery.md` | Inventário do que foi descoberto, com evidência e status | Consulta e conferência de fatos |
| `02-product-strategy.md` | Público, problema, proposta de valor, posicionamento | Base para qualquer texto de apresentação |
| `03-technical-analysis.md` | Stack, arquitetura, decisões, segurança e limitações | Texto técnico, entrevista, recrutador |
| `04-brand-and-design.md` | Marca, paleta, tipografia, componentes, inconsistências | Direção de arte |
| `05-portfolio-case.md` | Case editorial completo em 12 seções | Adaptar ao site pessoal |
| `06-behance-storyboard.md` | 12 frames com headline, copy, composição e montagem | Produzir o Behance |
| `07-visual-assets-plan.md` | Capturas pendentes (rota, estado, dados a ocultar) e assets a produzir | Antes de qualquer imagem |
| `08-verification-report.md` | O que é fato, inferência, não verificado e planejado; perguntas ao responsável | **Ler antes de publicar** |
| `assets/branding/` | Cópia dos logos e ícones reais do projeto | Prancha de marca (ver aviso sobre fonte nos SVGs) |
| `assets/diagrams/` | Diagramas em Mermaid (arquitetura, máquina de estados, semáforo, sincronização) | Base para redesenhar em vetor |
| `assets/screenshots/`, `assets/mockups/` | Vazias, com `.gitkeep` | Receber as capturas reais |

## Ordem sugerida

1. Ler `08-verification-report.md` e responder às perguntas da seção 7 (a primeira define o enquadramento: encomenda ou iniciativa própria).
2. Criar um banco de capturas separado e fazer as capturas de prioridade A (`07-visual-assets-plan.md`). **Não capturar do banco de produção.**
3. Ajustar `05-portfolio-case.md` com as respostas e publicar a versão do site.
4. Montar o Behance seguindo `06-behance-storyboard.md`; os frames 03, 04, 05, 09 e 12 podem começar antes das capturas.

## Regras seguidas neste material

- Nada foi executado: sem app, build, seed, scripts, consultas ao banco ou serviços externos.
- Nenhuma credencial, valor de variável de ambiente, CPF, RG, e-mail, nome de pessoa ou matrícula real foi copiado. Números agregados aparecem só como ordem de grandeza e marcados como a confirmar.
- Nomes de empresas (Engelmig, CEMIG) e de sistemas de terceiros (GESET) exigem autorização para publicação: Engelmig e CEMIG aparecem só em 01, 02 e 08; GESET aparece também em 03, 05 e 07 (no texto do case 05, trocar por "sistema de registro de ASO" se não houver autorização).
- Funcionalidades planejadas estão sempre rotuladas como planejadas.
- A identidade visual das recomendações segue o código atual (`app/globals.css`): petróleo `#0E7C74`, grafite `#1E2226`, fundo frio `#E4E7EA`, IBM Plex Sans.

## Legenda de confiabilidade

**CONFIRMADO** (visto no código ou configuração) · **INFERIDO** (plausível, não declarado) · **NÃO VERIFICADO** (depende de confirmação externa) · **PLANEJADO** (não existe).
