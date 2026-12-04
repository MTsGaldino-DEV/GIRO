// Testa os helpers da linha do Radar: coluna "Faltam" e "é a vez de quem olha" (lógica pura).
// Rodar: npm run teste:radar-linha
import assert from "node:assert/strict";
import { textoFaltam, ehVezDe, prazoAgendamento, exameFeitoSemAso, diasParadosTexto, formatarDiaMes, formatarDataFuso } from "../lib/dominio.ts";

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

caso("vencido com dias negativos (como vem do banco) vira -31d vencido", () =>
  assert.deepEqual(textoFaltam("vencido", -31), { texto: "-31d", vencido: true }));

caso("vencido com dias positivos também vira -31d vencido", () =>
  assert.deepEqual(textoFaltam("vencido", 31), { texto: "-31d", vencido: true }));

caso("crítico com 12 dias", () =>
  assert.deepEqual(textoFaltam("critico", 12), { texto: "12d", vencido: false }));

caso("regular com 0 dias", () =>
  assert.deepEqual(textoFaltam("regular", 0), { texto: "0d", vencido: false }));

caso("sem registro e sem dias vira traço", () =>
  assert.deepEqual(textoFaltam("sem_registro", null), { texto: "—", vencido: false }));

caso("vencido sem dias vira traço e não é marcado como vencido", () =>
  assert.deepEqual(textoFaltam("vencido", null), { texto: "—", vencido: false }));

caso("atenção sem dias vira traço", () =>
  assert.deepEqual(textoFaltam("atencao", null), { texto: "—", vencido: false }));

caso("supervisor, qsms e admin: é a vez quando o dono é operador", () => {
  for (const papel of ["supervisor", "qsms", "admin"]) assert.equal(ehVezDe(papel, "operador"), true, papel);
});
caso("ninguém nunca é a vez", () => {
  for (const papel of ["supervisor", "qsms", "admin"]) assert.equal(ehVezDe(papel, "ninguem"), false, papel);
});
caso("papel desconhecido nunca é a vez", () => assert.equal(ehVezDe("outro", "operador"), false));

// Aba Agendado: data marcada x hoje (datas fixas, sem depender do relógio).
const H = "2026-11-18";
caso("agendado para amanhã acende a linha", () =>
  assert.deepEqual(prazoAgendamento("2026-11-19", H), { texto: "Amanhã", dias: 1, amanha: true }));
caso("agendado para hoje", () =>
  assert.deepEqual(prazoAgendamento("2026-11-18", H), { texto: "Hoje", dias: 0, amanha: false }));
caso("agendado daqui a 5 dias", () =>
  assert.deepEqual(prazoAgendamento("2026-11-23", H), { texto: "Faltam 5 dias", dias: 5, amanha: false }));
caso("virada de mês conta certo", () =>
  assert.deepEqual(prazoAgendamento("2026-12-01", "2026-11-30"), { texto: "Amanhã", dias: 1, amanha: true }));
caso("data que já passou", () =>
  assert.deepEqual(prazoAgendamento("2026-11-17", H), { texto: "Passou há 1 dia", dias: -1, amanha: false }));
caso("sem data agendada", () =>
  assert.deepEqual(prazoAgendamento(null, H), { texto: "sem data", dias: null, amanha: false }));

// Exame feito sem ASO: item agendado cuja data já passou.
caso("agendado com data de ontem: exame feito sem ASO há 1 dia", () =>
  assert.deepEqual(exameFeitoSemAso("agendado", "2026-11-17", H), { dias: 1 }));
caso("agendado com data de 3 dias atrás: há 3 dias", () =>
  assert.deepEqual(exameFeitoSemAso("agendado", "2026-11-15", H), { dias: 3 }));
caso("agendado para hoje: ainda não passou", () =>
  assert.equal(exameFeitoSemAso("agendado", "2026-11-18", H), null));
caso("agendado para amanhã: não é alerta", () =>
  assert.equal(exameFeitoSemAso("agendado", "2026-11-19", H), null));
caso("previsto com data passada não é alerta", () =>
  assert.equal(exameFeitoSemAso("previsto", "2026-11-17", H), null));
caso("agendado sem data não é alerta", () =>
  assert.equal(exameFeitoSemAso("agendado", null, H), null));

// Coluna "Parado há".
caso("parado há 0 dia: hoje", () => assert.equal(diasParadosTexto(0), "hoje"));
caso("parado há 1 dia", () => assert.equal(diasParadosTexto(1), "1 dia"));
caso("parado há 5 dias", () => assert.equal(diasParadosTexto(5), "5 dias"));

// Datas curtas das pistas do Radar e da coluna "Última cobrança".
caso("dd/mm de uma data ISO", () => assert.equal(formatarDiaMes("2026-12-04"), "04/12"));
caso("dd/mm de timestamp ISO", () => assert.equal(formatarDiaMes("2026-12-04T10:00:00Z"), "04/12"));
caso("dd/mm sem data vira traço", () => assert.equal(formatarDiaMes(null), "—"));
caso("timestamp 01:30 UTC cai no dia anterior em Brasília", () =>
  assert.equal(formatarDataFuso("2026-12-04T01:30:00Z"), "03/12/2026"));
caso("timestamp ao meio-dia UTC fica no mesmo dia", () =>
  assert.equal(formatarDataFuso("2026-12-04T15:00:00Z"), "04/12/2026"));
caso("data com fuso sem data vira traço", () => assert.equal(formatarDataFuso(null), "—"));

if (falhas) {
  console.log(`\n${falhas} falha(s)`);
  process.exit(1);
}
console.log("\nok");
