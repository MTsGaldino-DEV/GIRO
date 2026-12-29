---
title: "GIRO: documentos dos colaboradores mudaram de OneDrive"
author: Matheus
date: 2026-12-29
branch: main
cost: { minutes: 10, tokens: 227272 }
touches:
  - scripts/baixar-sharepoint.mjs
  - data/comparacao_sharepoint.csv
---

## Decided
- Origem dos documentos passou para o OneDrive de Nathallya (29/12/2026); scripts/baixar-sharepoint.mjs atualizado.
- Trocou a origem: rodar primeiro `--tudo --simular` (gera data/comparacao_sharepoint.csv), depois `aso:sincronizar`, e só então `--tudo`, para os novos da 211 entrarem na lista de envio.
## Tried and ruled out
- Data de modificação do SharePoint não serve para saber o que foi atualizado depois de uma cópia: os arquivos vistos vieram todos com a data da mudança.
## Watch out
- O download grava por cima de arquivo com tamanho diferente: copiar antes os que a comparação marcar como mudou.
- A simulação não compara conteúdo, só caminho e tamanho.
