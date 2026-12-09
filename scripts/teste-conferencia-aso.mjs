// Testa as regras puras da Conferência de ASO: validação da data e rótulos (sem banco).
// Rodar: npm run teste:conferencia-aso
import assert from "node:assert/strict";
import {
  ehResultadoAso, ehTipoExame, mensagemConferida, mensagemRegistrado, podeMarcarAvp, requisitoDoTipo, rotuloMotivo, sugerirMotivoPeloNome, validarDataConferencia,
} from "../lib/conferencia-aso.ts";
import { ehMotivoExame, MOTIVOS_EXAME, MOTIVO_EXAME_ROTULO } from "../lib/dominio.ts";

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

caso("motivo data_sugerida_ocr pede conferência", () => assert.match(rotuloMotivo("data_sugerida_ocr"), /confira/));
caso("tipo de exame válido e inválido", () => {
  assert.equal(ehTipoExame("aso"), true);
  assert.equal(ehTipoExame("avp"), true);
  assert.equal(ehTipoExame("xyz"), false);
});
caso("caixa da AVP: só ASO apto de quem exige", () => {
  for (const resultado of ["apto", "apto_com_restricao"])
    assert.equal(podeMarcarAvp({ tipo: "aso", exigeAvp: true, resultado }), true);
  assert.equal(podeMarcarAvp({ tipo: "aso", exigeAvp: true, resultado: "inapto" }), false);
  assert.equal(podeMarcarAvp({ tipo: "avp", exigeAvp: true, resultado: "apto" }), false);
  assert.equal(podeMarcarAvp({ tipo: "aso", exigeAvp: false, resultado: "apto" }), false);
});
caso("requisito de cada tipo", () => {
  assert.equal(requisitoDoTipo("aso"), "ASO Periódico");
  assert.equal(requisitoDoTipo("avp"), "Avaliação Psicossocial (AVP)");
});
caso("mensagem de sucesso por tipo", () => {
  assert.equal(mensagemRegistrado("aso", false), "ASO registrado.");
  assert.equal(mensagemRegistrado("avp", false), "Avaliação psicológica registrada.");
  assert.equal(mensagemRegistrado("aso", true), "ASO e avaliação psicológica registrados.");
});

caso("linhas do Radar têm motivo em português", () => {
  assert.match(rotuloMotivo("radar_diverge"), /não bate com o Radar/);
  assert.match(rotuloMotivo("radar_sem_leitura"), /conferir a data do Radar/);
});
caso("mensagem depois de conferir a data do Radar", () => {
  assert.equal(mensagemConferida("2026-03-12", "2026-03-12"), "Data do Radar confirmada.");
  assert.equal(mensagemConferida("2026-03-12", "2025-03-12"), "Data do Radar corrigida.");
});

caso("tipo de exame: periódico, admissional e retorno, com rótulo", () => {
  assert.deepEqual(MOTIVOS_EXAME.map((m) => m.valor), ["periodico", "admissional", "retorno"]);
  for (const m of MOTIVOS_EXAME) assert.equal(MOTIVO_EXAME_ROTULO[m.valor], m.rotulo);
  assert.equal(ehMotivoExame("retorno"), true);
  assert.equal(ehMotivoExame("demissional"), false);
  assert.equal(ehMotivoExame(undefined), false);
});
caso("tipo de exame: o nome do arquivo só sugere (RT/retorno), o padrão é periódico", () => {
  assert.equal(sugerirMotivoPeloNome("ASO RT 2025.pdf"), "retorno");
  assert.equal(sugerirMotivoPeloNome("aso_retorno_ao_trabalho.pdf"), "retorno");
  assert.equal(sugerirMotivoPeloNome("ASO 2026.pdf"), "periodico");
  assert.equal(sugerirMotivoPeloNome("ASO ARTUR.pdf"), "periodico");
});
caso("mensagem de retorno avisa que o vencimento do periódico não mudou", () => {
  assert.match(mensagemRegistrado("aso", false, "retorno"), /ASO registrado\. Retorno ao trabalho: o vencimento do periódico não mudou\./);
  assert.match(mensagemRegistrado("avp", false, "retorno"), /Avaliação psicológica registrada\. Retorno/);
  assert.equal(mensagemRegistrado("aso", false), "ASO registrado.");
  assert.equal(mensagemRegistrado("aso", true, "periodico"), "ASO e avaliação psicológica registrados.");
});
caso("motivo retorno_ao_trabalho tem texto em português", () => {
  assert.match(rotuloMotivo("retorno_ao_trabalho"), /retorno ao trabalho/i);
});

if (falhas > 0) {
  console.log(`\n${falhas} falha(s).`);
  process.exit(1);
}
console.log("\nTodos os casos passaram.");
