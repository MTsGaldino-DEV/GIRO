# Desligamento nos dois sistemas — plano

**Spec:** `docs/superpowers/specs/2026-12-10-desligamento-nos-dois-sistemas-design.md`

1. NEO, `giro-colaboradores/nucleo.ts`: `lerAlteracao(corpo)` devolve
   `{ id, campos }` ou `{ erro }`; teste em `scripts/giro-colaboradores-testar.mjs`;
   `index.ts` aplica o update (404 se o id não existe).
2. GIRO, `lib/neo.ts`: `alterarSituacaoNeo(neoId, ativo, data, opcoes)`; teste em
   `scripts/teste-neo-cliente.mjs`.
3. GIRO, `alternarAtivo`: NEO primeiro, GIRO depois; aviso na tela.
4. Publicar a função da NEO, depois o GIRO, depois desligar 28413 e 30780.

## Riscos conferidos
- NEO fora do ar ou função antiga: erro em português, nada muda no GIRO.
- NEO gravada e GIRO falha: a próxima sincronização iguala.
- Cadastro sem vínculo: só GIRO, com aviso.
