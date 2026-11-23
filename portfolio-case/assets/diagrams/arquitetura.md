# Diagrama — arquitetura do GIRO

Baseado em: `package.json`, `vercel.json`, `middleware.ts`, `lib/supabase/`, `lib/neo.ts`, `app/api/cron/*`, `supabase/migrations/`.
Classificação: CONFIRMADO no código, exceto onde indicado.

```mermaid
flowchart LR
  subgraph Usuarios["Usuários autenticados (e-mail e senha)"]
    A[Admin]
    Q[QSMS]
    S[Supervisor de campo]
  end

  subgraph Vercel["Vercel (região gru1)"]
    N["Next.js 15 · App Router · React 19\nServer Components + Server Actions"]
    MW["middleware.ts\nrenova a sessão (getClaims)"]
    C1["Cron 08:30 UTC\n/api/cron/sincronizar-neo"]
    C2["Cron 09:00 UTC\n/api/cron/gerar-itens"]
    C3["Cron segunda 10:00 UTC\n/api/cron/email-semanal"]
  end

  subgraph Supabase["Supabase"]
    AU["Auth"]
    PG[("PostgreSQL\n14 tabelas · views · RLS\nRPCs SECURITY DEFINER · triggers")]
    ST[("Storage privado\nasos · documentos · fotos")]
  end

  NEO["CENTRAL-NEO\nEdge Function de leitura\n(segredo próprio)"]
  RS["Resend\n(e-mail)"]

  A & Q & S --> MW --> N
  N -->|"cliente SSR (RLS do usuário)"| PG
  N --> AU
  N -->|"URL assinada de 1 h"| ST
  C1 -->|"service role"| PG
  C1 -->|"leitura"| NEO
  C2 -->|"fn_gerar_itens_pendentes"| PG
  C3 --> PG
  C3 --> RS
```

Leitura rápida: a interface nunca decide sozinha. Toda transição de etapa passa por funções do Postgres; a aplicação valida o formato (Zod) e traduz mensagens, e o banco decide se a ação é permitida.
