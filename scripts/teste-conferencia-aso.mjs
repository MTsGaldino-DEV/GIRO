// Testa as regras puras da Conferência de ASO: validação da data e rótulos (sem banco).
// Rodar: npm run teste:conferencia-aso
import assert from "node:assert/strict";
import { ehResultadoAso, rotuloMotivo, validarDataConferencia } from "../lib/conferencia-aso.ts";

let falhas = 0;
function caso(nome, fn) {
  try {
    fn();
    console.log(`ok   ${nome}`);
  } catch (e) {
    falhas++;
    console.log(`FALHA ${nome}\n     ${e.message}`);
  }
}

const HOJE = "2026-11-23";

caso("data de hoje é aceita", () => assert.equal(validarDataConferencia("2026-11-23", HOJE), null));
caso("data passada é aceita", () => assert.equal(validarDataConferencia("2025-03-10", HOJE), null));
caso("data futura é recusada", () =>
  assert.match(validarDataConferencia("2026-11-24", HOJE), /futuro/));
caso("vazio é recusado", () => assert.match(validarDataConferencia("", HOJE), /Informe/));
caso("formato errado é recusado", () => assert.match(validarDataConferencia("23/11/2026", HOJE), /Informe/));
caso("dia inexistente é recusado", () => assert.match(validarDataConferencia("2026-02-31", HOJE), /Informe/));
caso("anterior a 2000 é recusada", () => assert.match(validarDataConferencia("1999-12-31", HOJE), /2000/));
caso("1º de janeiro de 2000 é aceito", () => assert.equal(validarDataConferencia("2000-01-01", HOJE), null));

caso("motivo data_nao_lida", () => assert.match(rotuloMotivo("data_nao_lida"), /ler a data/));
caso("motivo datas_divergentes", () => assert.match(rotuloMotivo("datas_divergentes"), /diferentes/));
caso("motivo data_sugerida_modelo pede conferência", () => assert.match(rotuloMotivo("data_sugerida_modelo"), /confira/));
caso("motivo ausente", () => assert.equal(rotuloMotivo(null), "Aguardando conferência."));
caso("motivo desconhecido aparece como veio", () => assert.equal(rotuloMotivo("outro"), "outro"));

caso("resultado válido", () => assert.equal(ehResultadoAso("apto_com_restricao"), true));
caso("resultado inválido", () => assert.equal(ehResultadoAso("talvez"), false));

if (falhas > 0) {
  console.log(`\n${falhas} falha(s).`);
  process.exit(1);
}
console.log("\nTodos os casos passaram.");
