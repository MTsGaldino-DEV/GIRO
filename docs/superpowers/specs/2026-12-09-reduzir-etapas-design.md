# Reduzir as etapas do acompanhamento — desenho curto

Data: 09/12/2026. Pedido de Matheus. Escala: mudança média (banco + ~20 arquivos), desenho curto.

## Intenção

O fluxo tem etapas demais. Matheus quer só as que pedem uma ação dele no
sistema. O contato com o supervisor é feito por fora (telefone, mensagem), então
o sistema não precisa de uma etapa para esperar essa conversa. Registrar o
resultado com o ASO anexado já conclui o item como apto, então "Exame feito"
também não precisa existir.

## Decisões de Matheus

| Etapa atual | Decisão |
|---|---|
| Combinar data com supervisor (`previsto`) | Fica, **com outro nome** |
| Aguardando QSMS (`data_proposta`) | Fica |
| Confirmando com supervisor (`confirmando_supervisor`) | **Sai** (contato por fora) |
| Agendado (`agendado`) | Fica |
| Exame feito — falta o ASO (`enviado_clinica`) | **Sai** (resultado + ASO já dá apto) |

Quando o QSMS responde "sugiro outra data": o item **volta para a primeira
etapa**, com a data sugerida visível. Matheus acerta com o supervisor por fora e
envia a nova data ao QSMS (mesmo ciclo de hoje, sem etapa extra). Escolhida a
opção A entre A (volta para a primeira etapa) e B (fica em Aguardando QSMS com
três saídas).

## Fluxo resultante

```
Definir data → Aguardando QSMS → Agendado → Finalizado
     ↑______________|  (QSMS sugeriu outra data / sem data)
Agendado → faltou / incompleto / retorno → Definir data
Agendado → fez e inapto → Inapto — em tratativa ⇄ Inapto — aguardando QSMS
```

## Metas, não-metas, anti-metas

- **Meta:** 4 etapas no caminho normal (Definir data, Aguardando QSMS,
  Agendado, Finalizado), mais as do inapto e Cancelado.
- **Não-meta:** mexer no inapto (`inapto_em_tratativa`, `tratativa_com_qsms`),
  nos desfechos, no semáforo ou nas cores.
- **Não-meta (por ora):** remover `data_solicitada` e `aguardando_documento`.
- **Anti-meta:** item preso numa etapa que a tela não mostra; perder o histórico
  de itens já movidos; o colaborador sair do acompanhamento por engano.

## Abordagem escolhida

Aposentar de verdade (opção 1 entre "aposentar" e "só esconder"). Uma migration
`0034` converte os itens e fecha o banco; o código perde as duas etapas.

## O que muda

**Banco (`0034`)**
- Converte os itens abertos: `confirmando_supervisor` → `previsto`, mantendo
  `data_sugerida_qsms` (a data sugerida segue visível); `enviado_clinica` →
  `agendado`. As conversões passam pelo histórico (como a conversão da 0028), com
  observação.
- `fn_registrar_resposta_qsms`: "sugeriu" grava `etapa = 'previsto'` em vez de
  `confirmando_supervisor` e guarda `data_sugerida_qsms`; limpa
  `data_liberacao_proposta` (decisão minha, igual ao ramo "sem data").
- `fn_transicao_valida` e o `check` das etapas perdem as duas etapas. Os
  desfechos "faltou / incompleto / retorno" já voltam a `previsto`; os
  resultados saem de `agendado`.
- `fn_supervisor_aceitou` é removida. `fn_mover_etapa`, `fn_sla_da_etapa`,
  `fn_registrar_resultado`, `fn_registrar_desfecho`, `fn_registrar_comparecimento`,
  `fn_confirmar_aso_conferencia` e as demais que citam as etapas deixam de
  aceitar ou citar as duas.
- Views e SLA: conferir `vw_itens_abertos` e o SLA de `confirmando_supervisor`.

**Código**
- `lib/tipos.ts`, `lib/dominio.ts` (rótulos e ações), `lib/acoes-etapa.ts`
  (principal, secundárias, faixa "Para agir", destinos do "Mover"),
  `lib/regras-dashboard.ts`, `lib/acompanhamento.ts`.
- Telas: `components/acoes-item.tsx`, `components/grade-itens.tsx`,
  `components/radar/formularios-acompanhamento.tsx` (formulário "resposta do
  supervisor" sai), `app/(app)/qsms/acoes.ts`,
  `app/(app)/qsms/conferencia-aso/acoes.ts`, e-mail semanal
  (`app/api/cron/email-semanal/route.ts`).
- **Novo nome da primeira etapa:** "Definir data" (proposta minha; evita
  "Programar", que é status do semáforo). Matheus pode trocar.
- Mostrar a data sugerida pelo QSMS no item em "Definir data".
- Seeds e testes: `seed-teste.mjs` (estágio `enviado_clinica`) e os ~12
  scripts de teste que citam as etapas.

## Restrições

- **Não aplicar a migration no banco real sem autorização de Matheus.** Os
  testes carregam o arquivo em transação com rollback (como a 0028).
- Antes de aplicar: contar quantos itens existem em cada etapa que sai, e em
  `data_solicitada` e `aguardando_documento`.
- Cores do semáforo são reservadas (`docs/identidade-visual.md`).
- Commits: só a frase fixa de Matheus; só quando ele pedir.

## A cargo de quem for construir

- Ordem das mudanças e divisão em tarefas.
- Texto exato das observações do histórico nas conversões.
- Como exibir a data sugerida no item (usar o padrão que `grade-itens.tsx` já
  tem para `confirmando_supervisor`).
- Se `data_solicitada` e `aguardando_documento` puderem sair (contagem zero),
  tirar junto e registrar na memória compartilhada.
- Ao final, atualizar `MEMORIA_COMPARTILHADA.md` com decisões, verificações e
  pendências.
