// Testa a escolha do último ASO e da última AVP da aba Documentos (lógica pura, sem banco).
// Rodar: npm run teste:ultimos-exames
import assert from "node:assert/strict";
import { escolherUltimosExames } from "../lib/consulta-colaborador.ts";

let falhas = 0;
function caso(nome, fn) {
  try {
    fn();
    console.log(`ok   ${nome}`);
  } catch (e) {
    falhas++;
    console.log(`FALHOU ${nome}\n     ${e.message}`);
  }
}

const ev = (id, requisito, data, documento_url = `x/${id}.pdf`) => ({
  id,
  requisito,
  data_documento: data,
  documento_url,
  resultado: "apto",
});
const ASO = "ASO Periódico";
const AVP = "Avaliação Psicossocial (AVP)";

caso("devolve sempre as duas linhas, ASO primeiro", () => {
  const r = escolherUltimosExames([]);
  assert.deepEqual(r.map((u) => u.requisito), [ASO, AVP]);
  assert.equal(r[0].evento, null);
  assert.equal(r[1].evento, null);
});

caso("escolhe o exame mais recente de cada requisito, em qualquer ordem de entrada", () => {
  const r = escolherUltimosExames([
    ev("a1", ASO, "2024-02-01"),
    ev("a3", ASO, "2026-02-02"),
    ev("v1", AVP, "2024-02-01"),
    ev("a2", ASO, "2025-02-01"),
    ev("v2", AVP, "2026-02-02"),
  ]);
  assert.equal(r[0].evento.id, "a3");
  assert.equal(r[1].evento.id, "v2");
});

caso("ignora outros requisitos e mantém sem registro o que falta", () => {
  const r = escolherUltimosExames([ev("n1", "NR-10", "2026-05-01"), ev("a1", ASO, "2026-02-02")]);
  assert.equal(r[0].evento.id, "a1");
  assert.equal(r[1].evento, null);
});

caso("não altera a lista recebida", () => {
  const entrada = [ev("a1", ASO, "2024-02-01"), ev("a2", ASO, "2026-02-02")];
  escolherUltimosExames(entrada);
  assert.deepEqual(entrada.map((e) => e.id), ["a1", "a2"]);
});

if (falhas > 0) {
  console.log(`\n${falhas} falha(s)`);
  process.exit(1);
}
console.log("\ntodos passaram");
