---
title: "GIRO: ASO de retorno ao trabalho vale como periódico (desfaz 0033, migration 0036)"
author: Matheus
date: 2026-12-09
branch: main
cost: { minutes: 14, tokens: 142294 }
touches:
  - MEMORIA_COMPARTILHADA.md
  - scripts/teste-reduz-etapas.mjs
  - app/(app)/qsms/acoes.ts
  - app/(app)/qsms/conferencia-aso/acoes.ts
  - "app/(app)/supervisor/item/[id]/page.tsx"
  - app/api/cron/email-semanal/route.ts
  - components/acoes-item.tsx
  - components/grade-itens.tsx
  - components/radar/botao-acao-linha.tsx
  - components/radar/formularios-acompanhamento.tsx
---

## Decided
- 09/12/2026 (tarde), Matheus reverteu a regra da manhã: ASO e AVP de retorno ao trabalho que contemplam os requisitos VALEM como periódico e reiniciam o ciclo. Migration 0036 remove a exceção (views, fn_conclusoes_por_mes, fn_lancar_exame_conferido, fn_confirmar_aso_conferencia, fn_registrar_aso_retroativo), derruba fn_definir_tipo_exame e fecha o check em periodico/admissional. A coluna tipo_exame fica só como histórico.
- App: desfeito o commit d727ebc (selects e avisos de tipo de exame) com git apply -R --3way; scripts/restaurar-retorno-ao-trabalho.mjs devolve os 8 colaboradores corrigidos de manhã, reaproveitando o id do evento da trilha de auditoria e o PDF original do bucket asos.

## Tried and ruled out
- Manter o select "Tipo de exame" só como rótulo: sem efeito nenhum no vencimento, só confunde o QSMS.

## Watch out
- A correção da manhã apagou os eventos de retorno; só a trilha auditoria_colaborador (origem "Correção: retorno...") e data/correcao-retorno-ao-trabalho.csv (ignorado pelo Git) guardam id, data e PDF. Sem eles não há como restaurar.
- Restaurar com --gravar muda dados de produção; simular antes. O item de ASO do Geraldo (23819) já estava em data_proposta: só realinhar, nunca cancelar.
- Dentro de uma transação todas as linhas de historico_item têm o mesmo criado_em: testes não podem pegar "a última linha"; procurar pelo conteúdo.
