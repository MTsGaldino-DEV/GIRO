# Diagramas — semáforo de conformidade e sincronização com a CENTRAL-NEO

## 1. De onde vem o semáforo

Baseado em: `supabase/migrations/0003`, `0012`, `0017`; `README.md`; `docs/identidade-visual.md`.

```mermaid
flowchart TD
  C[("colaboradores\n(ativos)")] --- X{{"cross join"}}
  T[("tipos_requisito\n(ASO, AVP)")] --- X
  X --> V["vw_status_colaborador\n(security_invoker)"]
  E[("eventos_requisito\núltimo resultado apto")] -.->|"left join"| V
  V --> S1["Regular · mais de 90 dias"]
  V --> S2["Programar · 90 a 31 dias"]
  V --> S3["Atenção · 30 a 15 dias"]
  V --> S4["Crítico · menos de 15 dias"]
  V --> S5["Vencido"]
  V --> S6["Sem registro\n(mesmo peso de vencido)"]
```

O `cross join` é a decisão central: sem ele a view só enxergaria quem já tem exame registrado, e quem nunca teve registro ficaria invisível.

## 2. Sincronização do cadastro (fase 1: somente leitura)

Baseado em: `README.md` (seção da NEO), `lib/neo.ts`, `lib/sincronizar-neo.ts`, `app/api/cron/sincronizar-neo/route.ts`, migrations `0023` e `0024`.

```mermaid
sequenceDiagram
  participant Cron as Cron diário / botão "Atualizar agora"
  participant App as GIRO (servidor Next.js)
  participant NEO as CENTRAL-NEO (Edge Function)
  participant DB as Postgres do GIRO

  Cron->>App: dispara a sincronização
  App->>NEO: listar (segredo compartilhado)
  NEO-->>App: cadastro de colaboradores
  App->>DB: fn_sincronizar_neo(linhas, aplicar, origem)
  DB-->>DB: liga por matrícula; compara CPF e nome
  alt sem divergência
    DB-->>App: aplica e devolve contagens
  else CPF diferente, matrícula repetida ou nome divergente
    DB-->>App: registra como divergência no relatório\n(nada é ligado ou corrigido em silêncio)
  end
  App->>DB: grava o resultado em neo_sincronizacoes
```

Se a NEO falhar, nada é aplicado e a falha fica registrada. A rotina é idempotente.
