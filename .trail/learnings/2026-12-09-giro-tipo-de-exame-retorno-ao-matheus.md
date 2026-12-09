---
title: "GIRO: tipo de exame (retorno ao trabalho) fora do ciclo do periódico, migration 0033"
author: Matheus
date: 2026-12-09
branch: main
cost: { minutes: 29, tokens: 442565 }
touches:
  - MEMORIA_COMPARTILHADA.md
  - supabase/migrations/0033_tipo_exame.sql
  - lib/dominio.ts
  - lib/conferencia-aso.ts
  - app/(app)/qsms/conferencia-aso/page.tsx
  - app/(app)/qsms/conferencia-aso/acoes.ts
  - components/conferencia-aso/linha-conferencia.tsx
  - "app/(app)/qsms/colaborador/[id]/aso/acoes.ts"
  - components/perfil/lancar-exame-anterior.tsx
  - components/perfil/tipo-exame-editavel.tsx
---

## Decided
- SUBSTITUÍDO na tarde de 09/12/2026: Matheus decidiu que o ASO (e a AVP) de retorno ao trabalho que contempla os requisitos VALE como periódico. A migration 0036 desfaz a exceção e scripts/restaurar-retorno-ao-trabalho.mjs devolve os 8 casos. O que segue abaixo é o histórico da regra antiga.
- Coluna eventos_requisito.tipo_exame (periodico padrão | admissional | retorno). Só retorno fica fora do vencimento: vw_status_colaborador, vw_pendencias_geset, fn_conclusoes_por_mes e o dashboard o ignoram. Vale para ASO e AVP.
- fn_registrar_aso_retroativo, fn_confirmar_aso_conferencia e fn_lancar_exame_conferido ganharam p_tipo_exame no fim, com padrão; a assinatura antiga é derrubada (drop) e o EXECUTE concedido de novo. Retorno grava o evento e não conclui nem reposiciona o item aberto, e não entra no "último apto".
- fn_definir_tipo_exame troca o tipo depois (operador, audita, realinha item aberto). UI: lápis na tabela "Exames realizados" e select na conferência e no "Lançar exame anterior".
- identificar-aso.mjs manda arquivo com RT/retorno no nome para a conferência manual em vez de importar sozinho.

## Tried and ruled out
- Medir a escuridão da caixa "Retorno ao Trabalho" no recorte do ASO para detectar marcação: não separa marcada de vazia (0,09–0,23 nos dois). A conferência foi visual (folhas de contato por recorte, OCR do Windows com posição das palavras).
- Nome do arquivo como regra: engana nos dois sentidos (um "AV PSIC RT" era periódico; um retorno sem "RT" passou). Só serve de palpite inicial do select.
- O OCR lê "Retorno" como "Retomo"; usar a palavra que começa com "Ret" seguida de "ao".

## Watch out
- GetFileFromPathAsync (Windows.Storage) exige caminho com barra invertida; com "/" o OCR falha com "Wait ... Um ou mais erros".
- Varredura de 09/12/2026: nenhum dos 247 ASOs vigentes dos ativos tinha retorno marcado. Achados fora de escopo: o evento de 27630 tem um contrato de trabalho como documento, e o de 32739 tem um "encaminhamento para exame" sem resultado.
- fn_definir_tipo_exame não reabre item concluído pelo exame trocado.
- Admissional conta como início de ciclo; retorno também fica fora da fila "Falta lançar no GESET" (a confirmar com Matheus).
- teste:tipo-exame roda em transação desfeita; `next build` não foi rodado (mexeria no .next com servidores locais).
