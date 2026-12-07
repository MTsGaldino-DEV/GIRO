# AVP na sincronização e na conferência — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Avaliações psicológicas novas entram na fila de conferência e, confirmadas, atualizam a AVP; um ASO pode registrar também a AVP.

**Architecture:** `aso_arquivos` ganha a coluna `tipo`. A lógica de lançamento da `fn_confirmar_aso_conferencia` (0028) vira uma função interna por requisito, chamada uma ou duas vezes. A sincronização classifica o arquivo pelo nome; a tela deixa trocar o tipo.

**Tech Stack:** Next.js (App Router, Server Actions), Supabase/Postgres, Node ESM, OCR do Windows, Ollama local.

**Spec:** `docs/superpowers/specs/2026-12-07-avp-na-conferencia-design.md`

## Global Constraints

- Requisitos no banco: `'ASO Periódico'` e `'Avaliação Psicossocial (AVP)'`. Tipos no código: `'aso'` e `'avp'`.
- AVP nunca é gravada sem conferência de uma pessoa.
- A chamada antiga da RPC (3 argumentos) continua funcionando.
- Nada de CPF, nome real, imagem ou texto lido de documento em testes, logs ou commits. Quem implementa não abre as imagens dos documentos.
- Só existe o banco de produção: testes de banco rodam em `begin`/`rollback` (padrão de `scripts/teste-acompanhamento.mjs`).
- Aplicar migration, rodar a recuperação de verdade, commitar e publicar: só com o ok de Matheus em cada um.
- Commit: mensagem exatamente `Corrigimos alguns erros e melhoramos a experiência geral. Até breve, Matheus` (via `git commit -F`).
- Textos de tela em português.

## Review Focus

1. Mesmo conteúdo com nome de ASO e de AVP na mesma rodada: uma linha só, como AVP (Tarefa 4).
2. AVP do arquivo próprio já confirmada e depois a caixa marcada no ASO com a mesma data: não duplica o evento (Tarefa 2).
3. Caixa marcada em ASO mais antigo que a AVP atual: grava o histórico, sem concluir item nem recuar vencimento (Tarefa 2).
4. Arquivo "ASO -PSIC" que na verdade é o ASO: trocar o tipo para ASO e marcar a caixa grava os dois (Tarefa 2).
5. Pedido adulterado (caixa com inapto, com tipo AVP, ou pessoa que não exige): erro e nada gravado (Tarefa 2).

---

### Task 1: Classificar o arquivo e decidir o que fazer com conteúdo repetido

**Files:**
- Modify: `scripts/lib/aso-data.mjs`
- Test: `scripts/teste-identificar-aso.mjs`

**Interfaces:**
- Produces: `classificarExame(relativo): { tipo: "aso" | "avp" | null, motivo?: string }`
- Produces: `acaoParaRepetido(registro: { tipo, situacao }, tipoNovo): "pular" | "mudar_tipo" | "reabrir"`
- `ehCandidatoAso` continua, definido como `classificarExame(r).tipo === "aso"`.

- [ ] **Passo 1: testes que falham**

```js
caso("classificar: AVP vence ASO no nome", () => {
  for (const p of ["ASOS/AV PSIC 2026.pdf", "ASOS/ASO -PSIC FULANO.pdf", "ASOS/AV. PSIC 2022.pdf", "AVP 2026.jpg", "X/AVALIACAO_PSICOLOGICA.pdf", "ASOS/ASO PISC FULANO.pdf", "PSICOSSOCIAL.pdf"])
    assert.equal(classificarExame(p).tipo, "avp", p);
  assert.equal(classificarExame("ASOS/ASO 2026.pdf").tipo, "aso");
});
caso("classificar: documentação inicial, atestado, formato e nome alheio ficam fora", () => {
  for (const p of ["DOCUMENTAÇÃO INICIAL/AV PSIC.pdf", "ATESTADOS/ATESTADO MÉDICO.pdf", "ASOS/AV PSIC 2026.docx", "CERTIFICADOS/NR10.pdf"])
    assert.equal(classificarExame(p).tipo, null, p);
});
caso("repetido: só ASO que reaparece como AVP muda algo", () => {
  assert.equal(acaoParaRepetido({ tipo: "aso", situacao: "pendente" }, "avp"), "mudar_tipo");
  assert.equal(acaoParaRepetido({ tipo: "aso", situacao: "ignorado" }, "avp"), "reabrir");
  for (const [tipo, situacao, novo] of [["aso", "resolvido", "avp"], ["aso", "importado", "avp"], ["avp", "ignorado", "avp"], ["avp", "pendente", "aso"], ["aso", "ignorado", "aso"]])
    assert.equal(acaoParaRepetido({ tipo, situacao }, novo), "pular", `${tipo}/${situacao}/${novo}`);
});
```

- [ ] **Passo 2:** `npm run teste:identificar-aso` → falha (`classificarExame` não exportada).
- [ ] **Passo 3:** implementar. Padrão de AVP sobre o nome normalizado: `PSIC\w*|PISC\w*|AVP|AVALIACAO PSICOLOGICA|PSICOSSOCIAL`, testado antes do padrão de ASO; "documentação inicial" e atestado médico continuam excluindo.
- [ ] **Passo 4:** `npm run teste:identificar-aso` → "Todos os testes passaram."

### Task 2: Migration 0029

**Files:**
- Create: `supabase/migrations/0029_avp_conferencia.sql`
- Create: `scripts/teste-avp-conferencia.mjs`
- Modify: `package.json` (`"teste:avp": "node scripts/teste-avp-conferencia.mjs"`)

**Interfaces:**
- Produces: `aso_arquivos.tipo text not null default 'aso' check (tipo in ('aso','avp'))`
- Produces: `fn_confirmar_aso_conferencia(p_arquivo_id uuid, p_data_documento date, p_resultado text default 'apto', p_tipo text default null, p_tambem_avp boolean default false) returns uuid` (evento do tipo principal)

Regras:
- Remover a assinatura de 3 argumentos antes de criar a nova (duas assinaturas deixam a chamada ambígua). Mesmos `revoke`/`grant` da 0027; `notify pgrst`.
- `p_tipo` nulo usa o tipo da linha; informado, é gravado na linha.
- Função interna `fn_lancar_exame_conferido(p_arquivo public.aso_arquivos, p_requisito text, p_data date, p_resultado text, p_observacao_evento text) returns uuid`, sem `execute` para `anon`/`authenticated`: é o corpo atual da 0028 (reaproveitar evento da mesma data, concluir item e abrir o próximo ciclo, reposicionar vencimento, inapto em tratativa, auditoria) trocando o requisito fixo pelo parâmetro.
- Textos do ASO ficam como estão (há testes): `Concluído pela conferência de ASO.`, origem `Conferência manual de ASO`. Na AVP, os mesmos com "AVP".
- `p_tambem_avp` exige tipo `aso`, `colaboradores.exige_avp` e resultado diferente de `inapto`; senão `check_violation` com mensagem em português. Grava a AVP como `apto`, observação `Av. Psicológica registrada no ASO (conferência manual).`

- [ ] **Passo 1:** teste que falha. Copiar os auxiliares (`sessao`, `tentar`, limpeza, resíduo) e as fixtures de `teste-acompanhamento.mjs`, com matrículas 999601–999620 e e-mails `avp-*@exemplo.invalido`. Depois do `begin`: `aplicarSePendente(client, "0029_avp_conferencia.sql", <existe a coluna aso_arquivos.tipo>)`. Casos e o que conferir:

| Caso | Esperado |
| --- | --- |
| linha `tipo='avp'`, chamada de 3 argumentos | evento AVP; item AVP concluído; próximo em `previsto` com data + 24 meses; item ASO intocado |
| linha ASO, caixa marcada | dois eventos com o mesmo `documento_url`; os dois itens concluídos; arquivo `resolvido` com o evento do ASO |
| linha `avp`, `p_tipo='aso'`, caixa marcada | dois eventos; linha passa a `tipo='aso'` |
| AVP da mesma data já existente, caixa marcada | continua um evento AVP |
| caixa marcada, AVP registrada mais nova que a data | evento criado; item AVP sem mudar etapa nem vencimento |
| caixa com `inapto`; com `p_tipo='avp'`; com `exige_avp=false` | erro `23514`; zero eventos; arquivo segue `pendente` |
| `p_tipo='xyz'` | erro `23514` |

- [ ] **Passo 2:** `npm run teste:avp` → falha (arquivo da migration não existe).
- [ ] **Passo 3:** escrever a migration.
- [ ] **Passo 4:** `npm run teste:avp` e `npm run teste:acompanhamento` → 0 falhas, sem resíduo. Para o segundo valer contra a função nova, acrescentar nele o mesmo `aplicarSePendente` da 0029.

### Task 3: Tela "Conferência de exames"

**Files:**
- Modify: `lib/conferencia-aso.ts`, `app/(app)/qsms/conferencia-aso/page.tsx`, `app/(app)/qsms/conferencia-aso/acoes.ts`, `components/conferencia-aso/linha-conferencia.tsx`, `lib/sidebar.ts`
- Test: `scripts/teste-conferencia-aso.mjs`, `scripts/teste-sidebar.mjs`

**Interfaces:**
- Consumes: RPC e coluna da Tarefa 2.
- Produces: `type TipoExame = "aso" | "avp"`; `TIPOS_EXAME` (rótulos `ASO`, `Avaliação psicológica`); `ehTipoExame(v: unknown): v is TipoExame`; `podeMarcarAvp(a: { tipo: TipoExame; exigeAvp: boolean; resultado: string }): boolean`
- Campos do formulário: `tipo`, `tambem_avp` (`"on"` quando marcado).

- [ ] **Passo 1:** testes que falham: `podeMarcarAvp` verdadeiro só para `aso` + `exigeAvp` + `apto`/`apto_com_restricao`; `ehTipoExame("xyz") === false`; `rotuloMotivo("data_sugerida_ocr")` casa `/confira/`; menu com `Conferência de exames`.
- [ ] **Passo 2:** `npm run teste:conferencia-aso` e `npm run teste:sidebar` → falham.
- [ ] **Passo 3:** implementar.
  - Mensagens de data passam de "do ASO" para "do exame".
  - `page.tsx`: ler `tipo` e `colaboradores.exige_avp`; título `Conferência de exames`.
  - Linha: seletor **Tipo** antes da data; caixa `Este ASO também registra a avaliação psicológica`, desmarcada, visível só com `podeMarcarAvp`; `LinksDocumento` usa o requisito do tipo escolhido; texto do Ignorar diz "nenhum exame é registrado".
  - Sucesso: `ASO registrado.`, `Avaliação psicológica registrada.` ou `ASO e avaliação psicológica registrados.`
  - Ação: `itemComAgendamento` procura os requisitos gravados (um ou dois) e o e-mail de cancelamento lista os encerrados (`ASO periódico`, `avaliação psicológica`).
- [ ] **Passo 4:** os dois testes, `npm run typecheck` e `npm run build` → sem erro.

### Task 4: Sincronização e recuperação

**Files:**
- Modify: `scripts/identificar-aso.mjs`, `scripts/sincronizar-aso.mjs`, `scripts/sugerir-datas-aso.mjs`
- Test: `scripts/teste-identificar-aso.mjs`

**Interfaces:**
- Consumes: `classificarExame`, `acaoParaRepetido` (Tarefa 1); coluna `tipo` (Tarefa 2).
- Produces: `unirPorConteudo(itens: { colabId, hash, tipo }[])` em `aso-data.mjs`: um item por pessoa e conteúdo; AVP vence.
- Produces: opção `--recuperar-avp AAAA-MM-DD` (entrada: arquivos AVP da pasta com data de modificação a partir do dia; repassada pelo orquestrador junto com `--sem-baixar`).

- [ ] **Passo 1:** teste que falha: `unirPorConteudo` com o mesmo hash como `aso` e `avp`, nas duas ordens, devolve só o `avp`; hashes ou pessoas diferentes ficam.
- [ ] **Passo 2:** `npm run teste:identificar-aso` → falha.
- [ ] **Passo 3:** implementar.
  - AVP só de quem tem `exige_avp`; contar os demais em `avp_nao_exigida`.
  - AVP sempre `pendente`, gravada com `tipo='avp'`; não passa pela regra de aceitação nem pelo "último ASO".
  - Conteúdo já registrado: `mudar_tipo` e `reabrir` atualizam a linha (`tipo`, `nome_arquivo`, `arquivo_origem`; reabrir volta a `pendente` e limpa `resolvido_em`/`resolvido_por`; nos dois, limpa `data_sugerida`).
  - Sem a coluna `tipo` no banco: parar com "aplique a migration 0029" (tolerado em `--simular`).
  - Relatório CSV e resumo ganham o tipo e os contadores de reclassificados.
- [ ] **Passo 4:** `npm run teste:identificar-aso` → passa. `node scripts/identificar-aso.mjs --recuperar-avp 2026-11-05 --simular --sem-modelo` → cerca de 54 AVPs de 39 pessoas, 1 reaberto, 0 falhas.

### Task 5: Data sugerida da AVP, medida antes de ligar

**Files:**
- Modify: `scripts/lib/aso-data.mjs`, `scripts/lib/aso-data-modelo.mjs`, `scripts/identificar-aso.mjs`, `scripts/sugerir-datas-aso.mjs`
- Create: `scripts/validar-avp.mjs`
- Test: `scripts/teste-identificar-aso.mjs`

**Interfaces:**
- Produces: `sugerirDataAvp({ texto, nome, hoje }): string | null`
- Produces: `lerDataComModelo(png, { hoje, tipo })`, com pergunta própria para `avp`.

- [ ] **Passo 1:** testes que falham, com textos inventados: uma data impressa → ela; data de nascimento mais a da avaliação → a da avaliação; duas datas válidas diferentes → `null`; ano diferente do único ano no nome → `null`; data futura → `null`.
- [ ] **Passo 2:** `npm run teste:identificar-aso` → falha.
- [ ] **Passo 3:** implementar a função (reaproveitar `extrairDatas` e a exclusão `LINHA_OUTRA_DATA`; faixa de 2015 a hoje) e `validar-avp.mjs [--amostra N] [--modelo]`: compara com os eventos de AVP cujo arquivo de origem está nas observações e imprime só totais (certas, erradas, sem sugestão).
- [ ] **Passo 4:** medir `--amostra 60` (OCR) e `--amostra 15 --modelo` (cerca de 30 min). Ligar cada leitor só se certas ≥ 80% das sugeridas **e** erradas ≤ 10% da amostra. OCR grava motivo `data_sugerida_ocr`; modelo, `data_sugerida_modelo` (com o filtro de data de criação do PDF que já existe).
- [ ] **Passo 5:** `npm run teste:identificar-aso` → passa.

### Task 6: Liberação (cada passo com o ok de Matheus)

- [ ] `npm run db:push -- --only 0029`; depois `npm run teste:avp` sem resíduo.
- [ ] Commit e push (o app novo só depois da migration).
- [ ] Recuperação em simulação, mostrar os totais, e então de verdade.
- [ ] Matheus confere na tela uma AVP e um ASO com a caixa marcada.
- [ ] Atualizar `MEMORIA_COMPARTILHADA.md` com decisões, medições e pendências.
