---
title: "GIRO: retomar a conferencia das datas do Radar (radar:conferir)"
author: Matheus
date: 2026-12-08
branch: main
touches:
  - MEMORIA_COMPARTILHADA.md
  - ".dev-server.log"
  - ".prod-server.log"
  - supabase/.temp/linked-project.json
  - data/conferencia-radar.csv
  - lib/consulta-tratamento.ts
---

## Decided
- "Atualizar todos os colaboradores" que parou = `npm run radar:conferir` no GIRO (nao e do Warefly).
- Rodar em janela propria (Start-Process), com o Ollama ligado; o progresso em data/conferencia-radar.csv permite retomar.
- Aba Tratamento so calcula lacunas (lib/consulta-tratamento.ts); para achar documento, cruzar com aso_arquivos e a pasta local Colaboradores.

## Tried and ruled out
- Rodar em segundo plano preso a sessao: a rodada de 07/12 ficou pela metade.

## Watch out
- ASO leva minutos por arquivo no leitor local; a rodada completa leva horas e o PC nao pode suspender.
- Nome parecido de pasta nao e a mesma pessoa: conferir o nome inteiro ou a matricula.
