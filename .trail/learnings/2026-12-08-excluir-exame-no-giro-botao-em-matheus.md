---
title: Excluir exame no GIRO (botao em Exames realizados)
author: Matheus
date: 2026-12-08
branch: main
cost: { minutes: 8, tokens: 181765 }
touches:
  - scripts/teste-excluir-exame.mjs
  - supabase/migrations/0031_excluir_exame.sql
  - package.json
  - components/perfil/aba-documentos.tsx
  - app/(app)/qsms/colaborador/acoes-documentos.ts
  - components/perfil/editar-documento.tsx
  - components/perfil/aba-aso.tsx
  - "app/(app)/qsms/colaborador/[id]/aso/page.tsx"
  - "app/(app)/qsms/colaborador/[id]/aso/acoes.ts"
  - components/botao-excluir.tsx
---

## Decided
Excluir exame apaga a linha de eventos_requisito pela RPC fn_excluir_exame (migration 0031), só admin. DELETE direto na tabela continua revogado (0021).
## Watch out
aso_arquivos.evento_conferido_id é on delete cascade: soltar antes de apagar, senão o hash some e o arquivo pode voltar pela automação. Só existe o banco de produção: testar com aplicarSePendente dentro de transação desfeita.
