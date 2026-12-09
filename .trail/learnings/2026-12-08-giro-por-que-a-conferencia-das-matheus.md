---
title: "GIRO: por que a conferencia das datas do Radar demora"
author: Matheus
date: 2026-12-08
branch: main
cost: { minutes: 2, tokens: 58745 }
touches:
  - MEMORIA_COMPARTILHADA.md
  - scripts/conferir-datas-radar.mjs
  - scripts/lib/aso-data-modelo.mjs
  - scripts/validar-modelo-aso.mjs
---

## Decided
Nada alterado ainda; opcoes em aberto com o usuario (esperar, recortar a imagem localmente, ou Haiku, este so com ok explicito).
## Tried and ruled out
Resposta do modelo nao e o gargalo: ~3 s de ~130 s. O resto e processar a imagem em CPU (1882 tokens), visto em %LOCALAPPDATA%\Ollama\server.log.
## Watch out
O Ollama ja reduz a pagina a ~1,5 MP: recortar sem reduzir junto nao acelera. Nao medir enquanto radar:conferir roda (disputa a CPU).
