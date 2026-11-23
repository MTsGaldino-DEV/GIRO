# 06 — Storyboard para o Behance

Formato: sequência vertical de módulos independentes, 1400 px de largura de trabalho (ajustar aos limites atuais da plataforma). Altura sugerida entre 800 e 1600 px por módulo, e cada módulo deve fazer sentido sozinho.

Os IDs `S..`, `B..` e `D..` remetem a `07-visual-assets-plan.md`. **Nenhum screenshot existe hoje**: os frames de interface dependem das capturas S01 a S19. Enquanto elas não existirem, só os frames 03, 04, 05, 09 e 12 (sem tela) podem ser produzidos.

## Direção de arte geral

- **Respeitar a identidade do próprio GIRO:** fundo frio `#E4E7EA` e branco para os módulos claros; verde petróleo profundo `#132523` (com o degradê `#1F3D39 → #09130F`) para capa, divisores e encerramento; acento petróleo `#0E7C74`; texto `#1E2226`. IBM Plex Sans (400, 500 e 600; títulos grandes em 500).
- **Regra do projeto vale para a arte:** verde, âmbar, coral e vermelho aparecem só onde há status. Nenhum título, linha ou botão de apresentação usa essas cores.
- **Ritmo:** alternar módulos escuros (capa, tecnologia, encerramento) e claros (interface), com muito espaço negativo. No máximo uma frase de apoio por título; blocos de texto curtos.
- **Telas reais, em molduras simples** (cantos de 14 px, sombra tingida de `#132523`, sem moldura de dispositivo). Recortes ampliados valem mais do que a tela cheia reduzida.
- **Mobile:** cada módulo precisa funcionar a 390 px de largura; evitar legendas em fonte menor que o equivalente a 14 px.

---

## FRAME 01 — Capa

1. **Objetivo:** primeira impressão: produto, proposta de valor e a sensação de painel de controle.
2. **Headline:** Cada ASO com dono, prazo e caminho até o fim.
3. **Copy de apoio:** GIRO · Gestão integrada de requisitos ocupacionais. Produto digital de ponta a ponta: estratégia, design, engenharia e operação.
4. **Elementos visuais:** símbolo e assinatura negativa (`logo-giro-negativo.svg`), em curvas.
5. **Screenshots:** S05 (Radar, semáforo completo); alternativa S03.
6. **Composição:** fundo `#132523` com degradê radial; o Radar em perspectiva zero, recortado à direita e sangrando para fora do módulo; título à esquerda.
7. **Referências reais:** `/radar`, aba Todos.
8. **Hierarquia:** headline > tela > marca > copy de apoio.
9. **Montagem:** 1400 × 900. Recortar a tela no cabeçalho da tabela para que o semáforo (sem registro, vencido, crítico, regular) apareça sem dados cortados. Usar a base fictícia.

## FRAME 02 — Introdução

1. **Objetivo:** explicar o que é o produto e para quem, em dez segundos.
2. **Headline:** Um registro único para quem controla e para quem executa.
3. **Copy de apoio:** O GIRO acompanha o ASO e a avaliação psicossocial dos colaboradores de uma unidade de campo. QSMS, supervisores e administradores trabalham na mesma fila, cada um com a sua parte.
4. **Elementos:** três cartões de papel (QSMS, Supervisor, Admin), cada um com 2 ou 3 verbos ("pede a data", "informa a data", "registra o resultado").
5. **Screenshots:** nenhum obrigatório; opcional S15 (sidebar) para mostrar que o menu muda por papel.
6. **Composição:** fundo claro, três colunas iguais, símbolo pequeno como marca d'água.
7. **Referências reais:** `lib/dominio.ts` (`ETAPA_ACAO`), `components/sidebar.tsx`.
8. **Hierarquia:** headline > três papéis > frase de apoio.
9. **Montagem:** 1400 × 800. Usar ícones lineares simples; sem pessoas ilustradas.

## FRAME 03 — O problema

1. **Objetivo:** mostrar compreensão do negócio sem inventar números.
2. **Headline:** Quando o vencimento é só uma conversa, ninguém é dono dele.
3. **Copy de apoio:** O acompanhamento corria por e-mail. Sem responsável, sem prazo e sem um lugar para ver o que estava parado. E quem nunca teve uma data registrada, simplesmente não aparecia.
4. **Elementos:** D05 (antes e depois), com a linha de e-mail genérica ("ASO a vencer") cinza e esmaecida, e a mesma linha como tarefa do Radar com dono, etapa e prazo.
5. **Screenshots:** recorte de S05 (uma linha de tarefa), só depois de existir.
6. **Composição:** módulo dividido em duas metades; esquerda desfocada e fria, direita nítida.
7. **Referências reais:** README (inversão "e-mail como notificação"), `vw_status_colaborador`.
8. **Hierarquia:** headline > comparação > frase do ponto cego.
9. **Montagem:** 1400 × 1000. Não usar e-mails, nomes ou logos reais. Não incluir percentuais.

## FRAME 04 — A solução

1. **Objetivo:** ligar o problema à implementação.
2. **Headline:** Cada vencimento vira uma tarefa com dono, etapa e prazo.
3. **Copy de apoio:** O sistema abre a pendência quando faltam até 90 dias, leva-a por etapas com responsável e só a encerra com o documento apto anexado.
4. **Elementos:** D01 (máquina de estados) em destaque, com os donos QSMS e Supervisão em etiquetas.
5. **Screenshots:** S08 (ficha do item com a trilha) como apoio, recortada.
6. **Composição:** diagrama central largo, ficha do item parcialmente sobreposta no canto inferior.
7. **Referências reais:** `assets/diagrams/maquina-de-estados.md`, `/qsms/item/[id]`.
8. **Hierarquia:** diagrama > headline > ficha.
9. **Montagem:** 1400 × 1200. Setas em grafite; nenhuma etapa em cor de semáforo. Conferir os prazos antes de escrevê-los (7, 7, 3 dias e "até o dia do exame").

## FRAME 05 — Branding

1. **Objetivo:** apresentar a identidade e a regra de cor.
2. **Headline:** A cor é informação.
3. **Copy de apoio:** Verde, âmbar, coral e vermelho existem só para o semáforo de conformidade. Ações e navegação vivem em petróleo e grafite. Até o botão de excluir é grafite.
4. **Elementos:** B01 (prancha de marca), B02 (paleta e tipografia), S18 (seis selos de status em faixa separada, rotulada "uso exclusivo de status").
5. **Screenshots:** S01 (login) como aplicação; S15 (sidebar).
6. **Composição:** grade de blocos: símbolo grande, paleta em amostras, especimen tipográfico, aplicação no login.
7. **Referências reais:** `public/*.svg`, `app/globals.css`, `docs/identidade-visual.md`.
8. **Hierarquia:** símbolo > frase da regra > paleta > tipografia.
9. **Montagem:** 1400 × 1400. Converter os textos dos logos para curvas. Não afirmar etapas de criação (pesquisa, moodboard) que não estão documentadas.

## FRAME 06 — UI showcase

1. **Objetivo:** mostrar o produto real.
2. **Headline:** Densidade de informação sem ruído.
3. **Copy de apoio:** Tabelas com números tabulares, alvos de 42 px, abas por etapa e um único acento. Pensado para ser lido de relance.
4. **Elementos:** três telas em sequência vertical, com recortes ampliados (a coluna "Faltam", o selo, as abas).
5. **Screenshots:** S03 (Dashboard), S05 (Radar), S10 (perfil em janela), S12 (Colaboradores, opcional).
6. **Composição:** primeira tela larga, duas menores lado a lado, com um recorte circular ou retangular ampliado de um detalhe.
7. **Referências reais:** `/dashboard`, `/radar`, perfil em janela.
8. **Hierarquia:** Dashboard > Radar > perfil.
9. **Montagem:** 1400 × 1800. Mesma base fictícia em todas, para os mesmos nomes aparecerem de forma coerente.

## FRAME 07 — Funcionalidades

1. **Objetivo:** apresentar as 3 a 6 funcionalidades que sustentam a proposta de valor.
2. **Headline:** O que o sistema faz por quem está na fila.
3. **Copy de apoio:** Para cada funcionalidade, uma frase de problema e uma de resultado. Usar os textos da seção 08 de `05-portfolio-case.md`.
4. **Elementos:** seis cartões: máquina de estados, Radar, semáforo e Dashboard, perfil com documentos, integração com o cadastro, Tratamento.
5. **Screenshots:** S08, S06, S04, S10, S12, S13 e S09 (o formulário "Registrar resultado" como imagem de destaque da regra "só o documento fecha o ciclo").
6. **Composição:** blocos alternados imagem/texto (zigue-zague), um por funcionalidade, em módulos de até 1000 px de altura.
7. **Referências reais:** ver evidências na seção 08 de `05-portfolio-case.md`.
8. **Hierarquia:** nome da funcionalidade > imagem > uma frase.
9. **Montagem:** se o Behance limitar a altura, dividir em dois módulos (07a e 07b). Usar a captura S09 sozinha para a regra "comparecimento não é conformidade".

## FRAME 08 — Experiência

1. **Objetivo:** mostrar a navegação, a "sua vez de agir" e o uso em campo.
2. **Headline:** Quem tem a bola, vê a bola.
3. **Copy de apoio:** Só a etiqueta e o botão de quem precisa agir ganham destaque. O exame de amanhã acende a linha. No celular, o supervisor vê o que depende dele.
4. **Elementos:** recortes anotados com linhas finas: ponto de "sua vez" nas abas, botão cheio × contornado, linha "Amanhã".
5. **Screenshots:** S06, S15 (sidebar nos dois estados), S07 (mobile, se o estado atual permitir), S17 (chave de AVP), S02 (login mobile).
6. **Composição:** à esquerda, desktop com anotações; à direita, dois celulares (S07 e S02).
7. **Referências reais:** `components/radar/abas-etapa.tsx`, `lib/dominio.ts` (`ehVezDe`, `prazoAgendamento`).
8. **Hierarquia:** frase da headline > a anotação mais importante > mobile.
9. **Montagem:** 1400 × 1300. Não retocar telas; anotações só por cima, em petróleo.

## FRAME 09 — Tecnologia

1. **Objetivo:** mostrar profundidade técnica sem virar documentação.
2. **Headline:** A interface não decide sozinha.
3. **Copy de apoio:** Transições, prazos e histórico são executados pelo PostgreSQL, com permissões testadas por papel. A aplicação valida e apresenta; o banco autoriza e grava.
4. **Elementos:** D02 (arquitetura), D04 (sincronização, recorte), D06 (números de escala), ícones das tecnologias em monocromia.
5. **Screenshots:** S11 (histórico com "autor" e "em nome de") como prova visual.
6. **Composição:** módulo escuro `#132523`, diagrama em linhas claras, três colunas curtas de decisões (regras no banco, menor privilégio, integração sem correção silenciosa).
7. **Referências reais:** `03-technical-analysis.md`, seções 3 e 4.
8. **Hierarquia:** frase > diagrama > decisões > selos de tecnologia.
9. **Montagem:** 1400 × 1200. Listar a stack em texto simples (Next.js 15, React 19, TypeScript, Tailwind CSS 4, PostgreSQL e Supabase, Zod, Resend, Vercel, Playwright). Não mencionar IA.

## FRAME 10 — Diferenciais

1. **Objetivo:** fixar três ideias.
2. **Headline:** Três decisões que fazem do GIRO outro tipo de sistema.
3. **Copy de apoio:** (1) A regra mora no banco. (2) A cor é um contrato. (3) A fila é orientada ao responsável.
4. **Elementos:** três cartões numerados; um recorte pequeno de cada: trigger/linha do tempo (S11), seis selos (S18), abas de etapa (S06).
5. **Screenshots:** os da lista acima, recortados.
6. **Composição:** três colunas ou três faixas horizontais, numeração grande em `#C5CBD1`.
7. **Referências reais:** seção 10 de `05-portfolio-case.md`.
8. **Hierarquia:** número > título > uma frase.
9. **Montagem:** 1400 × 900. Sem a palavra "inovador"; cada cartão cita o fato que o sustenta.

## FRAME 11 — Entregas

1. **Objetivo:** separar entregas comprovadas de benefícios esperados.
2. **Headline:** O que foi construído.
3. **Copy de apoio:** Lista curta de entregas verificáveis (fluxo completo, Radar, Dashboard, perfil com documentos, integração, três automações, identidade visual, testes). Uma linha em cinza claro: "Benefícios esperados: menos alternância entre e-mail e planilhas, responsável visível em toda pendência, rastro confiável de decisões. Ainda não medidos."
4. **Elementos:** D06 (números de escala) e a lista de entregas; nenhum gráfico de resultado.
5. **Screenshots:** opcional S03.
6. **Composição:** coluna de texto à esquerda, faixa de números à direita.
7. **Referências reais:** seção 11 de `05-portfolio-case.md`, `08-verification-report.md`.
8. **Hierarquia:** entregas > números de escala > nota de benefícios esperados.
9. **Montagem:** 1400 × 800. **Não incluir** percentuais, número de usuários ou "dias economizados"; só incluir contagem de colaboradores se o responsável confirmar e autorizar.

## FRAME 12 — Encerramento

1. **Objetivo:** fechar com síntese e autoria.
2. **Headline:** Em um sistema que protege quem trabalha em campo, a regra mais importante é a que ninguém precisa lembrar.
3. **Copy de apoio:** Análise de negócio, produto, design, desenvolvimento full stack, banco de dados, integrações, automação e publicação, conduzidos de ponta a ponta.
4. **Elementos:** símbolo grande e discreto, linha com o nome e os contatos do profissional.
5. **Screenshots:** S01 (login) ao fundo, bem escurecido e desfocado, ou nenhum.
6. **Composição:** fundo `#132523`, ondas do ECG do login como textura (reaproveitar o traço da tela de acesso).
7. **Referências reais:** `components/casca-login.tsx` (a animação de ECG) e S01.
8. **Hierarquia:** frase > símbolo > contato.
9. **Montagem:** 1400 × 700. Sem link de demonstração obrigatório; o projeto não tem acesso público.

---

## Módulos que o projeto não sustenta (não criar)

- "Casos de uso reais com números" e "depoimentos": não há dados nem autorização.
- "Pesquisa com usuários" e "processo de design": não há evidência no repositório além das decisões registradas na memória.
- Qualquer tela de treinamentos, WhatsApp, integração com folha ou calendário de férias: são ideias futuras, não funcionalidades.
