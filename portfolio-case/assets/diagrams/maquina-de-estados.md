# Diagrama — ciclo de vida de uma pendência de ASO

Baseado em: `supabase/migrations/0002`, `0011`, `0012`, `0018`, `0021`, `0025` e `lib/dominio.ts`.
Simplificado para leitura: não mostra todas as 21 transições permitidas, só o caminho principal e os desvios que contam a história. Os papéis indicados são os donos de cada etapa na migration 0025; qualquer operador (admin, QSMS ou supervisor) pode executar as funções de fluxo (migration 0016).

```mermaid
stateDiagram-v2
  [*] --> Pendente: vencimento a até 90 dias\nou sem registro (cron diário)

  Pendente: Pendente (QSMS · SLA 7 dias)
  DataSolicitada: Data solicitada (Supervisão · SLA 7 dias)
  DataProposta: Data proposta (QSMS · SLA 3 dias)
  Agendado: Agendado (Supervisão · até o dia do exame)
  Inapto: Inapto em tratativa (QSMS · sem prazo)
  Concluido: Finalizado
  Cancelado: Cancelado

  Pendente --> DataSolicitada: QSMS pede a data de liberação
  DataSolicitada --> DataProposta: Supervisão informa a data
  DataProposta --> Agendado: QSMS agenda na clínica
  DataProposta --> DataSolicitada: devolve à Supervisão
  Agendado --> Concluido: Registrar resultado "fez e apto"\n(exige o ASO anexado)
  Agendado --> DataSolicitada: faltou, incompleto\nou retorno necessário
  Agendado --> Inapto: fez e inapto
  Inapto --> Cancelado: encerrar com motivo
  Concluido --> [*]: gera o próximo ciclo (+12 meses)\nSó o documento com resultado apto fecha o ciclo
  Cancelado --> [*]: libera a chave de ciclo aberto
```

Observações para quem for montar a arte:

- A etapa "Enviado à clínica" e "Aguardando documento" ainda existem no banco, mas saíram do caminho normal na tela (decisões de 13/11 e 18/11/2026). Ficam fora do diagrama de propósito.
- Cada seta grava uma linha em `historico_item` por trigger, com `autor` (quem clicou) e `em_nome_de` (quem decidiu).
