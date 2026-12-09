---
title: ASO e AVP de retorno ao trabalho não reiniciam o ciclo do periódico
author: Matheus
date: 2026-12-09
branch: main
cost: { minutes: 7, tokens: 157298 }
touches:
  - scripts/corrigir-retorno-ao-trabalho.mjs
  - MEMORIA_COMPARTILHADA.md
  - lib/dominio.ts
---

## Decided
- SUBSTITUÍDO na tarde de 09/12/2026: Matheus decidiu que o ASO (e a AVP) de retorno ao trabalho que contempla os requisitos VALE como periódico. A migration 0036 desfaz a exceção e scripts/restaurar-retorno-ao-trabalho.mjs devolve os 8 casos. O que segue abaixo é o histórico da regra antiga.
- Regra de Matheus (09/12/2026): ASO de retorno ao trabalho NÃO substitui o periódico (12 meses); vale também para a AVP (24 meses). Nome de arquivo não é confiável (AV PSIC RT do Diego era periódico; um retorno do Geraldo entrou sem "RT"): ler o tipo na imagem do documento.
- 8 casos corrigidos com scripts/corrigir-retorno-ao-trabalho.mjs (simula por padrão, --gravar grava). PDF do retorno vai para a aba Documentos.

## Tried and ruled out
- Não há tipo de exame no banco; deletar o retorno do ciclo foi a correção mínima, sem migration.

## Watch out
- Todo ASO importado vira "ASO Periódico": o próximo retorno importado reinicia o ciclo de novo até existir tipo de exame (importador, formulário e vw_status_colaborador).
- Eventos novos ficaram sem geset_lancado_em e aparecem em "Falta lançar no GESET".
