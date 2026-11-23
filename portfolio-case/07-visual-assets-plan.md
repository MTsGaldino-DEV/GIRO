# 07 — Plano de assets visuais

## 1. Situação

- **Screenshots reais existentes: nenhum.** O inventário de capturas do portfólio (`_portfolio-prints/INVENTARIO.md`) registra o GIRO como "sem capturas", e as pastas `test-results/` e `playwright-report/` do projeto não contêm imagens de tela utilizáveis. Nenhuma imagem foi fabricada neste material.
- **Branding disponível (copiado de `public/` e `app/`):** `assets/branding/` com assinatura clara e escura, símbolo colorido e monocromático, favicon, ícone do app e ícones de 192 e 512 px.
- **Diagramas disponíveis:** `assets/diagrams/` (arquitetura, máquina de estados, semáforo e sincronização com a NEO), em Mermaid, para serem redesenhados na arte final.
- **Mockups:** nenhum. Não criar mockups de dispositivo antes de existirem capturas reais.

## 2. Por que não foi possível capturar agora, e como capturar com segurança

O GIRO só funciona com o Supabase. As telas são renderizadas no servidor com consultas ao banco, e existe **um único banco, que é o de produção**, contendo colaboradores reais (nome, CPF, foto, ASO). Rodar o app localmente apontando para ele exibiria dados pessoais, e `npm run seed:teste` **apaga todos os colaboradores** antes de popular a base fictícia.

**Procedimento recomendado (a executar pelo responsável, fora deste trabalho):**

1. Criar um projeto Supabase separado, só para capturas (plano gratuito basta).
2. Aplicar todas as migrations em banco vazio (`npm run db:push -- --todas --sim-eu-sei` é permitido apenas nesse banco novo) e criar o primeiro acesso com `scripts/criar-perfil.mjs`.
3. Rodar `npm run seed:teste` nesse banco: ele cria colaboradores fictícios com CPFs inválidos, datas relativas ao dia da execução (o semáforo sai correto em qualquer dia) e três contas de teste (admin, QSMS, supervisor).
4. Apontar um `.env.local` provisório para esse projeto. Não commitar. A integração com a NEO e o envio de e-mail ficam sem variáveis (os botões correspondentes aparecem, mas não devem ser clicados).
5. Subir `npm run dev` e capturar. Ao terminar, restaurar o `.env.local` original.

Alternativa sem banco: **não há**, porque as páginas dependem de consultas no servidor. Não usar o banco de produção em nenhuma hipótese.

Ressalva: o script da seed não define fotos (CONFIRMADO por busca no script), então o avatar mostra o padrão. A seed usa nomes inventados; ainda assim, conferir cada tela antes de exportar, porque nomes comuns podem coincidir com pessoas reais.

## 3. Parâmetros gerais de captura

- **Desktop:** 1440 × 900 (viewport) em Chrome ou Edge, zoom 100%. Exportar em PNG a 2x (2880 × 1800) para montagem em módulos de 1400 px.
- **Mobile:** 390 × 844 a 3x, com o menu recolhido (o supervisor usa o celular em campo).
- **Aparência:** sem extensões, barra de favoritos oculta, janela sem borda do navegador (recortar só a página). Não incluir a URL do ambiente.
- **Idioma e hora:** manter pt-BR; capturar com o relógio do sistema no dia real, para o semáforo da seed sair coerente.
- **Estado de movimento:** esperar as animações de entrada (cerca de 400 ms) terminarem antes de capturar; números que contam devem estar nos valores finais.
- **Nomes dos arquivos:** `NN-rota-estado-dispositivo.png`, com o ID da lista abaixo.

## 4. Lista de capturas pendentes

Prioridade: A = indispensável, B = importante, C = opcional. "Frame" refere-se a `06-behance-storyboard.md`. Em todas as telas: usar apenas a base fictícia, conferir que nenhum nome ou foto real aparece, e que o e-mail exibido no cartão do usuário é o de uma conta de teste.

| ID | Prio | Rota | Objetivo | Estado ideal | Elementos que devem aparecer | Dados a ocultar ou cuidar | Resolução | Frame |
|---|---|---|---|---|---|---|---|---|
| S01 | A | `/login` | Abertura e marca | Página recém-carregada, varredura do ECG visível, campos vazios | Painel escuro com a chamada "Cada ASO com dono, prazo e caminho até o fim", logo negativo, formulário | Nada de e-mail digitado | 1440×900 | 01, 05, 12 |
| S02 | C | `/login` | Versão mobile | Logo claro no topo, formulário | Marca e formulário | — | 390×844 | 08 |
| S03 | A | `/dashboard` | Visão da unidade | Logado como QSMS, sem filtro de equipe, rolagem no topo | Saudação, seis cartões de semáforo com mini legenda, cartões de processo, sidebar recolhida com anel "Em dia" | E-mail e nome do usuário de teste no cartão do pé | 1440×900 | 01, 06, 07 |
| S04 | A | `/dashboard?detalhe=vencido` (ou outro detalhe) | Mostrar que "tudo é clicável" | Página inteira, com a lista de detalhe aberta no fim | Cartão selecionado, lista de quem está no número, "pendências por responsável", "20 mais próximos de vencer" | Nomes fictícios apenas | 1440 de largura, altura total | 07 |
| S05 | A | `/radar` | Funcionalidade central | QSMS, aba "Todos", ordenação padrão, sem filtros; 1ª linha "Sem registro", depois vencidos, críticos e regulares | Abas de etapa com contagem e ponto de "sua vez", barra de filtros em pílula, colunas Colaborador, Requisito, Supervisor, Vencimento, Status, Faltam, Etapa e Ação; paginação | Nomes e matrículas fictícios | 1440×900 | 01, 06, 07 |
| S06 | A | `/radar?etapa=agendado` | Alerta de exame amanhã | Pelo menos uma linha "Amanhã" em destaque (ajustar a data de um item da seed para amanhã no banco de capturas) e uma "Faltam N dias" | Coluna "Agendado para", linha com faixa de destaque, botão "Registrar resultado" cheio na vez do papel | — | 1440×900 | 07, 08 |
| S07 | B | `/radar` | Uso em campo | Logado como supervisor, filtro "Minha equipe", 390 px | Cartões ou tabela compacta, status legível sem rolar de lado (ver limitação registrada: o Radar mobile ainda rola a tabela; conferir) | — | 390×844 | 08 |
| S08 | A | `/qsms/item/[id]` | Máquina de estados em ação | Item em "Agendado" com histórico de 3 ou mais transições | Trilha de etapas, ficha, formulários de ação, linha do tempo com "autor" e "em nome de" | Nome do colaborador fictício | 1440×900 (altura total se necessário) | 04, 07 |
| S09 | A | ação "Registrar resultado" a partir de `/radar` | Regra "só o documento fecha o ciclo" | Formulário aberto com "Fez e apto" selecionado, campo do ASO anexado (PDF fictício) e a data do documento | Desfechos possíveis, campo de anexo | Usar um PDF de exemplo sem dado real | 1440×900, recorte do diálogo | 07 |
| S10 | A | Perfil (janela) na aba ASO | Documentos e auditoria | Janela de 1040 px aberta sobre o Radar ou Colaboradores, aba ASO com "Abrir" e "Baixar" | Exames realizados, links de documento, abas Visão geral, ASO, Documentos, Cadastro e Histórico | Foto e dados de cadastro fictícios | 1440×900 | 06, 07 |
| S11 | B | Perfil, aba Histórico | Trilha unificada | Linha do tempo com transições e alterações de cadastro | Fonte (fluxo ou cadastro), autor, antes e depois | — | 1440×900, recorte | 07, 09 |
| S12 | B | `/colaboradores` | Lista única e integração | Lista em ordem alfabética, filtros, botão "Atualizar agora" visível (não clicar) | Selos de status, filtros, ações | Sem CPF visível | 1440×900 | 06, 07 |
| S13 | B | `/admin/tratamento` | Fila de lacunas | Logado como admin, com linhas de cada tipo (sem supervisor, sem ASO, vencido) | Lista com escolha de supervisor na linha | Dados fictícios | 1440×900 | 07 |
| S14 | C | `/qsms/supervisores` | Vínculo e nomes sem vínculo | Cartões Cadastrar e Equipes e a lista de vínculo | — (a seção de nomes da NEO só aparece com a integração ligada; omitir se não aparecer) | Nomes de supervisores fictícios | 1440×900 | 09 |
| S15 | B | Qualquer tela do app | Sidebar nos dois estados | Duas capturas do mesmo recorte: recolhida e expandida (Ctrl+B), com a seção Operação e Gestão | Pílula do item ativo, filete petróleo, cartão do usuário, anel "Em dia" | E-mail do usuário de teste | Recorte de 320 px de largura × altura total, 2x | 05, 06, 08 |
| S16 | B | `/radar` no segmento "Falta lançar no GESET" | Tarefa pós-conclusão do QSMS | Segmento aberto com algumas linhas marcáveis | Botão de marcar e desfazer, contador | — | 1440×900 | 07 |
| S17 | B | Formulário de agendamento | Detalhe de interface | Diálogo "Agendar" aberto com a chave de AVP (`.opcao-chave`) ligada e a lista suspensa de clínica aberta | Chave com ícone, título e dica, lista estilizada | Clínica fictícia | Recorte 2x | 05, 08 |
| S18 | C | Estados de status | Prancha de selos | Recorte da legenda do Dashboard e um selo de cada estado numa lista | Seis selos: Regular, Programar, Atenção, Crítico, Vencido, Sem registro | — | Recorte 3x | 05 |
| S19 | C | `/api/cron/email-semanal?previa=qsms` | Resumo semanal | HTML do digest interno (só com sessão de teste ou segredo configurado) | Blocos "precisa de você", agendados, irregulares, parados | Remetente e nomes fictícios; fora do ar se Resend não estiver configurado | 800 px | 07 |

Telas de baixa prioridade e não recomendadas: Gestão de usuários e Trocar senha (listam e-mails), Ausências.

## 5. Assets a produzir (sem captura)

| ID | Asset | Fonte | Instruções |
|---|---|---|---|
| B01 | Prancha de marca | `assets/branding/` | Símbolo em petróleo sobre `#E4E7EA`, versão negativa sobre `#132523` e favicon reduzido ao lado; converter o texto dos SVGs para curvas ou recompor em IBM Plex Sans (os arquivos citam Inter). |
| B02 | Paleta e tipografia | `04-brand-and-design.md` | Amostras com nome do token e hexadecimal; especimen de IBM Plex Sans 400, 500 e 600; mostrar também os seis selos do semáforo numa faixa separada rotulada "uso exclusivo de status". |
| D01 | Diagrama da máquina de estados | `assets/diagrams/maquina-de-estados.md` | Redesenhar em vetor: etapas como cartões brancos com o dono (QSMS ou Supervisão) em etiqueta; setas em grafite; desvios (faltou, inapto) em linha tracejada; **sem** cores de semáforo. |
| D02 | Diagrama de arquitetura | `assets/diagrams/arquitetura.md` | Três faixas (usuários, Vercel, Supabase) e a CENTRAL-NEO ao lado; legenda "a interface nunca decide sozinha". |
| D03 | Cadeia do semáforo | `assets/diagrams/semaforo-e-sincronizacao-neo.md` (seção 1) | Funil: junção entre colaboradores e requisitos, depois os seis estados; destacar "sem registro" com o mesmo peso de "vencido". |
| D04 | Sincronização com a NEO | mesmo arquivo (seção 2) | Diagrama de sequência simplificado, com o bloco "divergência: relatar, não corrigir". |
| D05 | Antes e depois | texto de `05-portfolio-case.md`, seção 03 | Composição tipográfica, sem e-mails reais: uma linha de e-mail genérica ("ASO a vencer") ao lado da mesma informação como tarefa do Radar (dono, etapa e prazo). Só usar quando houver S05. |
| D06 | Números de escala | `03-technical-analysis.md`, seção 1 | Faixa com 25 migrations, 14 tabelas, 43 funções SQL, 19 scripts de teste e 77 commits. Conferir antes de publicar; evitar números de usuários. |

## 6. Mockups

Só após S05 e S03. Sugestão: uma composição de notebook com o Dashboard e um celular com o Radar do supervisor (S07), sobre fundo `#E4E7EA` ou o degradê `#1F3D39 → #09130F` da sidebar. Sem reflexos nem molduras com marca de fabricante.

## 7. Checklist final antes de exportar qualquer imagem

- Nenhum nome, matrícula, CPF, foto, e-mail ou clínica reais.
- Nenhuma URL, chave ou valor de variável de ambiente visível (incluindo no inspetor, na barra de endereço ou em mensagens de erro).
- Datas coerentes com o dia da captura.
- As cores de semáforo aparecem apenas em indicadores de status.
- Nome da empresa e da concessionária só se houver autorização (ver `08-verification-report.md`).
