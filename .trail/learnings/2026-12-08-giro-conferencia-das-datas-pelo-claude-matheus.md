---
title: "GIRO: conferencia das datas pelo Claude (radar:conferir-claude)"
author: Matheus
date: 2026-12-08
branch: main
cost: { minutes: 30, tokens: 116682 }
touches:
  - scripts/lib/aso-data-claude.mjs
  - scripts/teste-identificar-aso.mjs
  - scripts/conferir-datas-radar.mjs
  - lib/consulta-tratamento.ts
  - scripts/identificar-aso.mjs
---

## Decided
O usuario autorizou ler a data do ASO com Haiku/Sonnet (nada acima) na conferencia do Radar, com treino desligado. Comando: npm run radar:conferir-claude. Cerca de 5 s por ASO, 26/30 certos contra 17/30 do qwen local. aso:sincronizar continua local.
## Tried and ruled out
Leitor local com imagem menor: so cai a metade do tempo (~55 s por ASO), insuficiente para o usuario.
## Watch out
claude -p em script: usar --safe-mode, --tools "", --no-session-persistence e imagem por stream-json; apagar ANTHROPIC_API_KEY do ambiente do filho. Matar o radar:conferir deixa documentos em TEMP/giro-radar-*. Na ferramenta Bash, barra invertida dupla em heredoc vira simples.
