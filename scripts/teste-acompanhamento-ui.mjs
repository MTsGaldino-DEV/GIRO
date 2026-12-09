// Testa a detecção do irmão ASO <-> AVP no envio ao QSMS. Sem banco.
// Rodar: npm run teste:acompanhamento-ui
import assert from "node:assert/strict";
import { irmaoDoEnvio, ITENS_NO_ENVIO, dataPadraoEnvioQsms } from "../lib/acompanhamento.ts";
import { ETAPA_ROTULO } from "../lib/dominio.ts";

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

const ASO = "ASO Periódico";
const AVP = "Avaliação Psicossocial (AVP)";

function item(extra) {
  return {
    item_id: "i-aso",
    colaborador_id: "c1",
    requisito: ASO,
    etapa: "previsto",
    dias_restantes: 60,
    data_liberacao_proposta: null,
    data_sugerida_qsms: null,
    ...extra,
  };
}

const aso = item({});

caso("irmão elegível em previsto", () => {
  const avp = item({ item_id: "i-avp", requisito: AVP, dias_restantes: 80 });
  assert.equal(irmaoDoEnvio(aso, [aso, avp]), avp);
});

caso("irmão elegível na direção contrária (AVP aberta, ASO na janela)", () => {
  const avp = item({ item_id: "i-avp", requisito: AVP, dias_restantes: 80 });
  assert.equal(irmaoDoEnvio(avp, [aso, avp]), aso);
});

caso("fora da janela de 90 dias", () => {
  const avp = item({ item_id: "i-avp", requisito: AVP, dias_restantes: 120 });
  assert.equal(irmaoDoEnvio(aso, [aso, avp]), null);
});

caso("limite da janela: 90 dias entra, 91 não", () => {
  const avp90 = item({ item_id: "i-avp", requisito: AVP, dias_restantes: 90 });
  const avp91 = item({ item_id: "i-avp", requisito: AVP, dias_restantes: 91 });
  assert.equal(irmaoDoEnvio(aso, [avp90]), avp90);
  assert.equal(irmaoDoEnvio(aso, [avp91]), null);
});

caso("irmão sem vencimento (dias_restantes nulo) não entra", () => {
  const avp = item({ item_id: "i-avp", requisito: AVP, dias_restantes: null });
  assert.equal(irmaoDoEnvio(aso, [avp]), null);
});

caso("irmão em outra etapa", () => {
  const avp = item({ item_id: "i-avp", requisito: AVP, etapa: "agendado", dias_restantes: 10 });
  assert.equal(irmaoDoEnvio(aso, [aso, avp]), null);
});

caso("outro colaborador não conta", () => {
  const avp = item({ item_id: "i-avp", colaborador_id: "c2", requisito: AVP, dias_restantes: 10 });
  assert.equal(irmaoDoEnvio(aso, [aso, avp]), null);
});

caso("mesmo requisito não conta", () => {
  const outro = item({ item_id: "i-outro", dias_restantes: 10 });
  assert.equal(irmaoDoEnvio(aso, [aso, outro]), null);
});

caso("o próprio item não é irmão de si", () => {
  assert.equal(irmaoDoEnvio(aso, [aso]), null);
});

caso("enviado junto: mesma etapa e mesma data enviada", () => {
  const a = item({ etapa: "data_proposta", data_liberacao_proposta: "2026-12-10" });
  const v = item({ item_id: "i-avp", requisito: AVP, etapa: "data_proposta", data_liberacao_proposta: "2026-12-10", dias_restantes: 500 });
  assert.equal(irmaoDoEnvio(a, [a, v]), v);
});

caso("enviado junto vale também em previsto, com a mesma data enviada", () => {
  const a = item({ etapa: "previsto", data_liberacao_proposta: "2026-12-10" });
  const v = item({ item_id: "i-avp", requisito: AVP, etapa: "previsto", data_liberacao_proposta: "2026-12-10" });
  assert.equal(irmaoDoEnvio(a, [a, v]), v);
});

caso("enviados em datas diferentes não são irmãos", () => {
  const a = item({ etapa: "data_proposta", data_liberacao_proposta: "2026-12-10" });
  const v = item({ item_id: "i-avp", requisito: AVP, etapa: "data_proposta", data_liberacao_proposta: "2026-12-11" });
  assert.equal(irmaoDoEnvio(a, [a, v]), null);
});

caso("sem data enviada nos dois, não há irmão", () => {
  const a = item({ etapa: "data_proposta" });
  const v = item({ item_id: "i-avp", requisito: AVP, etapa: "data_proposta" });
  assert.equal(irmaoDoEnvio(a, [a, v]), null);
});

caso("etapas de uma só pessoa (agendado, tratativa) não têm irmão", () => {
  for (const etapa of ["agendado", "inapto_em_tratativa", "tratativa_com_qsms"]) {
    const a = item({ etapa, data_liberacao_proposta: "2026-12-10" });
    const v = item({ item_id: "i-avp", requisito: AVP, etapa, data_liberacao_proposta: "2026-12-10", dias_restantes: 5 });
    assert.equal(irmaoDoEnvio(a, [a, v]), null, etapa);
  }
});

caso("nome do exame no e-mail", () => {
  assert.equal(ITENS_NO_ENVIO["Avaliação Psicossocial (AVP)"], "AVP");
  assert.equal(ITENS_NO_ENVIO["ASO Periódico"], "ASO periódico");
});

caso("histórico antigo continua legível: etapas aposentadas mantêm o rótulo", () => {
  assert.equal(ETAPA_ROTULO.confirmando_supervisor, "Confirmando com supervisor");
  assert.equal(ETAPA_ROTULO.enviado_clinica, "Exame feito — falta o ASO");
  assert.equal(ETAPA_ROTULO.previsto, "Definir data");
});

caso("data padrão do envio: usa a sugerida pelo QSMS se ainda não passou", () => {
  assert.equal(dataPadraoEnvioQsms({ data_sugerida_qsms: "2026-12-20" }, "2026-12-09"), "2026-12-20");
  assert.equal(dataPadraoEnvioQsms({ data_sugerida_qsms: "2026-12-09" }, "2026-12-09"), "2026-12-09");
});

caso("data padrão do envio: sugerida vencida ou ausente devolve vazio", () => {
  assert.equal(dataPadraoEnvioQsms({ data_sugerida_qsms: "2026-12-08" }, "2026-12-09"), "");
  assert.equal(dataPadraoEnvioQsms({ data_sugerida_qsms: null }, "2026-12-09"), "");
});

if (falhas > 0) {
  console.log(`\n${falhas} falha(s).`);
  process.exit(1);
}
console.log("\nTodos os casos passaram.");
