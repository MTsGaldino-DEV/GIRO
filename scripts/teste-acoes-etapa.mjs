// Testa o mapa etapa -> botões da linha do Radar (lógica pura, sem banco).
// Rodar: npm run teste:acoes
import assert from "node:assert/strict";
import { acoesDaEtapa, destinosDeMover, moverPedeData } from "../lib/acoes-etapa.ts";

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

// Spec 2026-12-02-acompanhamento-sem-qsms, seção 6 (plano, Tarefa 4).
const PRINCIPAL = {
  previsto: ["enviar_data_qsms", "Enviar data ao QSMS"],
  data_solicitada: ["enviar_data_qsms", "Enviar data ao QSMS"],
  data_proposta: ["registrar_resposta_qsms", "Registrar resposta do QSMS"],
  confirmando_supervisor: ["supervisor_respondeu", "Registrar resposta do supervisor"],
  agendado: ["registrar_resultado", "Registrar resultado"],
  enviado_clinica: ["registrar_resultado", "Registrar resultado"],
  aguardando_documento: ["concluir_documento", "Anexar ASO e concluir"],
  inapto_em_tratativa: ["enviar_tratativa_qsms", "Enviar ao QSMS"],
  tratativa_com_qsms: ["registrar_resultado", "Registrar resultado"],
  concluido: null,
  cancelado: null,
};

// Cancelar só onde fn_transicao_valida aceita `-> cancelado` por cancelamento
// administrativo (o inapto sai por encerrar_inapto, que já cancela).
const SECUNDARIAS = {
  previsto: ["perfil", "historico", "cancelar"],
  data_solicitada: ["perfil", "historico", "cancelar"],
  data_proposta: ["reenviar_email_qsms", "perfil", "historico", "cancelar"],
  confirmando_supervisor: ["perfil", "historico", "cancelar"],
  agendado: ["registrar_falta", "perfil", "historico", "cancelar"],
  enviado_clinica: ["perfil", "historico", "cancelar"],
  aguardando_documento: ["perfil", "historico", "cancelar"],
  inapto_em_tratativa: ["registrar_andamento", "registrar_resultado", "encerrar_inapto", "perfil", "historico"],
  tratativa_com_qsms: ["tratativa_devolvida", "registrar_andamento", "perfil", "historico", "cancelar"],
  concluido: ["perfil", "historico"],
  cancelado: ["perfil", "historico"],
};

for (const [etapa, esperado] of Object.entries(PRINCIPAL)) {
  caso(`principal de ${etapa}`, () => {
    const { principal } = acoesDaEtapa(etapa);
    if (esperado === null) {
      assert.equal(principal, null);
    } else {
      assert.deepEqual(principal, { id: esperado[0], rotulo: esperado[1] });
    }
  });
}

for (const [etapa, esperado] of Object.entries(SECUNDARIAS)) {
  caso(`secundárias de ${etapa}`, () => {
    const { secundarias } = acoesDaEtapa(etapa);
    assert.deepEqual(secundarias.map((a) => a.id), esperado);
    for (const a of secundarias) assert.ok(a.rotulo.trim().length > 0, `rótulo vazio em ${a.id}`);
  });

  caso(`ids únicos em ${etapa}`, () => {
    const { principal, secundarias } = acoesDaEtapa(etapa);
    const ids = [principal?.id, ...secundarias.map((a) => a.id)].filter(Boolean);
    assert.equal(new Set(ids).size, ids.length, `repetido: ${ids.join(", ")}`);
  });
}

caso("ações antigas saíram de todas as etapas", () => {
  const saiu = ["solicitar_data", "informar_data", "agendar", "devolver", "informar_dados"];
  for (const etapa of Object.keys(PRINCIPAL)) {
    const { principal, secundarias } = acoesDaEtapa(etapa);
    const ids = [principal?.id, ...secundarias.map((a) => a.id)];
    for (const id of saiu) assert.ok(!ids.includes(id), `${id} em ${etapa}`);
  }
});

caso("informar_dados não aparece em nenhuma etapa", () => {
  for (const etapa of Object.keys(PRINCIPAL)) {
    const ids = acoesDaEtapa(etapa).secundarias.map((a) => a.id);
    assert.ok(!ids.includes("informar_dados"), etapa);
  }
});

caso("registrar_falta só em agendado", () => {
  for (const etapa of Object.keys(PRINCIPAL)) {
    const ids = acoesDaEtapa(etapa).secundarias.map((a) => a.id);
    assert.equal(ids.includes("registrar_falta"), etapa === "agendado", etapa);
  }
});

caso("cancelar não aparece em inapto_em_tratativa", () => {
  const ids = acoesDaEtapa("inapto_em_tratativa").secundarias.map((a) => a.id);
  assert.ok(!ids.includes("cancelar"));
});

caso("rótulos fixos dos botões secundários", () => {
  const rotulo = (etapa, id) => acoesDaEtapa(etapa).secundarias.find((a) => a.id === id)?.rotulo;
  assert.equal(rotulo("data_proposta", "reenviar_email_qsms"), "Reenviar e-mail ao QSMS");
  assert.equal(rotulo("inapto_em_tratativa", "registrar_andamento"), "Registrar andamento");
  assert.equal(rotulo("inapto_em_tratativa", "encerrar_inapto"), "Encerrar tratativa");
  assert.equal(rotulo("tratativa_com_qsms", "tratativa_devolvida"), "QSMS pediu mais");
});

caso("mudar o retorno não altera a tabela", () => {
  const a = acoesDaEtapa("previsto");
  a.principal.rotulo = "x";
  a.secundarias.length = 0;
  const b = acoesDaEtapa("previsto");
  assert.equal(b.principal.rotulo, "Enviar data ao QSMS");
  assert.equal(b.secundarias.length, 3);
});

caso("etapa desconhecida não quebra: sem principal, só consulta", () => {
  const { principal, secundarias } = acoesDaEtapa("etapa_que_nao_existe");
  assert.equal(principal, null);
  assert.deepEqual(secundarias.map((a) => a.id), ["perfil", "historico"]);
});

caso("mover: pula para qualquer etapa do agendamento", () => {
  assert.deepEqual(destinosDeMover("previsto"), ["data_proposta", "confirmando_supervisor", "agendado", "enviado_clinica"]);
  assert.deepEqual(destinosDeMover("agendado"), ["previsto", "data_proposta", "confirmando_supervisor", "enviado_clinica"]);
  assert.equal(destinosDeMover("aguardando_documento").length, 5);
});

caso("mover: inapto só alterna na tratativa; encerrado não move", () => {
  assert.deepEqual(destinosDeMover("inapto_em_tratativa"), ["tratativa_com_qsms"]);
  assert.deepEqual(destinosDeMover("tratativa_com_qsms"), ["inapto_em_tratativa"]);
  assert.deepEqual(destinosDeMover("concluido"), []);
  assert.deepEqual(destinosDeMover("cancelado"), []);
});

caso("mover: quais destinos pedem data", () => {
  assert.equal(moverPedeData("previsto"), false);
  assert.equal(moverPedeData("tratativa_com_qsms"), false);
  for (const e of ["data_proposta", "confirmando_supervisor", "agendado", "enviado_clinica"]) {
    assert.equal(moverPedeData(e), true, e);
  }
});

console.log(falhas === 0 ? "\nTodos os casos passaram." : `\n${falhas} caso(s) falharam.`);
if (falhas > 0) process.exitCode = 1;
