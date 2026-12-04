// Testa a faixa "Para você agir" do Radar: quais etapas cada papel enxerga (lógica pura, sem banco).
// Rodar: npm run teste:faixa
import assert from "node:assert/strict";
import { acoesDaEtapa, entradasDaFaixa, FAIXA_PARA_AGIR } from "../lib/acoes-etapa.ts";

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

const etapas = (papel) => entradasDaFaixa(papel).map((e) => e.etapa);

const ESPERADAS = [
  "previsto",
  "data_proposta",
  "confirmando_supervisor",
  "agendado",
  "inapto_em_tratativa",
  "tratativa_com_qsms",
];

caso("faixa: previsto, data_proposta, confirmando_supervisor, agendado, inapto, tratativa_com_qsms, nessa ordem", () =>
  assert.deepEqual(etapas("supervisor"), ESPERADAS));

// vw_itens_abertos.dono é 'operador' em toda etapa aberta (migration 0028).
caso("todas as entradas têm dono operador", () => {
  const donoDaView = {
    previsto: "operador",
    data_proposta: "operador",
    confirmando_supervisor: "operador",
    agendado: "operador",
    inapto_em_tratativa: "operador",
    tratativa_com_qsms: "operador",
  };
  for (const { etapa } of entradasDaFaixa("admin")) {
    assert.equal(donoDaView[etapa], "operador", `${etapa} sem dono operador`);
  }
});

caso("mesma faixa para supervisor, qsms e admin", () => {
  assert.deepEqual(entradasDaFaixa("supervisor"), entradasDaFaixa("qsms"));
  assert.deepEqual(entradasDaFaixa("qsms"), entradasDaFaixa("admin"));
});

caso("papel desconhecido: faixa vazia", () => assert.deepEqual(entradasDaFaixa("outro"), []));

caso("cada etapa da faixa tem ação principal conhecida", () => {
  for (const papel of ["supervisor", "qsms", "admin"]) {
    for (const { etapa } of entradasDaFaixa(papel)) {
      const { principal } = acoesDaEtapa(etapa);
      assert.ok(principal && principal.id, `${etapa} sem ação principal`);
    }
  }
});

caso("rótulos preenchidos e únicos dentro da faixa", () => {
  const rotulos = FAIXA_PARA_AGIR.map((e) => e.rotulo);
  for (const r of rotulos) assert.ok(r.trim().length > 0);
  assert.equal(new Set(rotulos).size, rotulos.length);
});

caso("rótulos combinados com a spec", () => {
  const rotulo = (etapa) => entradasDaFaixa("qsms").find((e) => e.etapa === etapa)?.rotulo;
  assert.equal(rotulo("previsto"), "Combinar data");
  assert.equal(rotulo("data_proposta"), "Aguardando QSMS");
  assert.equal(rotulo("confirmando_supervisor"), "Confirmar com supervisor");
  assert.equal(rotulo("agendado"), "Agendados");
  assert.equal(rotulo("inapto_em_tratativa"), "Inapto");
  assert.equal(rotulo("tratativa_com_qsms"), "Inapto — aguardando QSMS");
});

caso("mudar o retorno não altera a tabela", () => {
  const a = entradasDaFaixa("supervisor");
  a.length = 0;
  assert.equal(entradasDaFaixa("supervisor").length, 6);
});

console.log(falhas === 0 ? "\nTodos os casos passaram." : `\n${falhas} caso(s) falharam.`);
if (falhas > 0) process.exitCode = 1;
