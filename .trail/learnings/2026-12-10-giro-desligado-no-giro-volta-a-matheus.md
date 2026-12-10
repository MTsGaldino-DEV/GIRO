---
title: "GIRO: desligado no GIRO volta a ativo pela sincronizacao da NEO"
author: Matheus
date: 2026-12-10
branch: main
cost: { minutes: 1, tokens: 85675 }
---

## Decided
Root cause: daily cron /api/cron/sincronizar-neo (06:29 BRT) runs fn_sincronizar_neo (migration 0024), which writes `ativo` and `data_desligamento` exactly as NEO sends them. A manual termination in GIRO (alternarAtivo) is overwritten the next morning when NEO still lists the person as active. Owner decided (10/12): terminate and reactivate count in both systems; alternarAtivo writes to NEO first (lib/neo.ts alterarSituacaoNeo), then GIRO.

## Tried and ruled out
Not a UI or action bug: alternarAtivo saves correctly and logs it. The audit table (auditoria_colaborador, origem 'Sincronização NEO', campo 'ativo') shows the reversal.

## Watch out
Terminating again does not help while NEO says active. The 0024 header documents this overwrite as intended design, so the sync stays as is. The NEO function giro-colaboradores must be deployed (with --no-verify-jwt) before GIRO; the local Supabase CLI account gets 403 on the NEO project, so the owner deploys it.
