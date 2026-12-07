// Testa os e-mails prontos ao QSMS (mailto, assunto, corpo sem CPF, limite de tamanho). Sem banco.
// Rodar: npm run teste:email-qsms
import assert from "node:assert/strict";
import {
  emailCancelarAgendamento,
  emailCobrancaGeset,
  abrirEmail,
  emailDataQsms,
  emailTratativaQsms,
  montarMailto,
  prepararEmail,
  textoParaCopiar,
} from "../lib/email-qsms.ts";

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

const ANA = { nome: "Ana Lúcia", matricula: 1234, cargo: "Eletricista", polo: "Polo Norte", local: "Obra 7" };
const DESTINO = { para: "qsms@exemplo.invalido", copia: "c@exemplo.invalido" };
const SEM_DESTINO = { para: null, copia: null };

caso("assunto do agendamento", () =>
  assert.equal(emailDataQsms(ANA, ["ASO periódico", "AVP"], "2026-12-10").assunto, "Agendamento ASO — Ana Lúcia — 10/12"));

caso("corpo cita os dois exames e a data dd/mm/aaaa", () => {
  const { corpo } = emailDataQsms(ANA, ["ASO periódico", "AVP"], "2026-12-10");
  assert.match(corpo, /ASO periódico/);
  assert.match(corpo, /AVP/);
  assert.match(corpo, /10\/12\/2026/);
  assert.match(corpo, /1234/);
  assert.match(corpo, /Eletricista/);
  assert.match(corpo, /Obrigada\.$/);
});

caso("cargo, polo e local ausentes não deixam linha vazia de rótulo", () => {
  const { corpo } = emailDataQsms({ nome: "Bia", matricula: "9", cargo: null, polo: null, local: null }, ["AVP"], "2026-12-10");
  assert.doesNotMatch(corpo, /Cargo:/);
  assert.doesNotMatch(corpo, /Polo/);
  assert.doesNotMatch(corpo, /null/);
});

caso("sem CPF em nenhum modelo", () => {
  const corpos = [
    emailDataQsms(ANA, ["AVP"], "2026-12-10").corpo,
    emailTratativaQsms(ANA, "Atestado entregue.").corpo,
    emailCobrancaGeset(ANA, [{ exame: "ASO periódico", dataDocumento: "2026-11-20" }]).corpo,
    emailCancelarAgendamento(ANA, ["AVP"], "2026-12-10").corpo,
  ];
  for (const c of corpos) assert.doesNotMatch(c, /CPF/i);
});

caso("tratativa leva o texto e a matrícula", () => {
  const m = emailTratativaQsms(ANA, "Restrição resolvida com o médico.");
  assert.match(m.corpo, /Restrição resolvida com o médico\./);
  assert.match(m.corpo, /1234/);
  assert.match(m.assunto, /Ana Lúcia/);
});

caso("cobrança lista cada exame com a data do documento", () => {
  const m = emailCobrancaGeset(ANA, [
    { exame: "ASO periódico", dataDocumento: "2026-11-20" },
    { exame: "AVP", dataDocumento: "2026-11-21" },
  ]);
  assert.match(m.corpo, /ASO periódico.*20\/11\/2026/);
  assert.match(m.corpo, /AVP.*21\/11\/2026/);
  assert.match(m.assunto, /GESET/);
});

caso("cancelar agendamento com e sem data", () => {
  assert.match(emailCancelarAgendamento(ANA, ["AVP"], "2026-12-10").corpo, /10\/12\/2026/);
  const sem = emailCancelarAgendamento(ANA, ["AVP"], null);
  assert.doesNotMatch(sem.corpo, /undefined|null/);
  assert.match(sem.assunto, /Ana Lúcia/);
});

caso("assunto do cancelamento diz qual exame é", () => {
  assert.equal(
    emailCancelarAgendamento(ANA, ["avaliação psicológica"], null).assunto,
    `Cancelar agendamento de avaliação psicológica — ${ANA.nome}`
  );
  assert.equal(
    emailCancelarAgendamento(ANA, ["ASO periódico", "avaliação psicológica"], null).assunto,
    `Cancelar agendamento de ASO periódico e avaliação psicológica — ${ANA.nome}`
  );
});

caso("mailto codifica", () => {
  const m = emailDataQsms(ANA, ["ASO periódico", "AVP"], "2026-12-10");
  const href = montarMailto(DESTINO, m);
  assert.ok(href.startsWith("mailto:qsms@exemplo.invalido?"), href);
  assert.ok(href.includes("cc=c%40exemplo.invalido") || href.includes("cc=c@exemplo.invalido"), href);
  assert.ok(href.includes("cc="));
  assert.ok(href.includes("%0D%0A"));
  assert.ok(!href.replace(/%0D%0A/g, "").includes("%0A"), "sobrou quebra de linha sem %0D");
  assert.ok(href.includes("%C3%BA"), "ú deveria sair como %C3%BA");
  assert.ok(!href.includes(" "), "sem espaços crus");
});

caso("endereço e nome com caracteres especiais não quebram a URL", () => {
  const c = { ...ANA, nome: "Ana+Lúcia & Cia" };
  const m = emailDataQsms(c, ["AVP"], "2026-12-10");
  const href = montarMailto({ para: "a&b?c@exemplo.invalido", copia: null }, m);
  assert.ok(href.startsWith("mailto:a%26b%3Fc@exemplo.invalido?subject="), href);
  assert.equal(href.split("?").length, 2, "só um ? na URL");
  const params = new URLSearchParams(href.slice(href.indexOf("?") + 1));
  assert.equal(params.get("subject"), m.assunto);
  assert.equal(params.get("body"), m.corpo.replace(/\n/g, "\r\n"));
  assert.ok(href.includes("Ana%2BL%C3%BAcia%20%26%20Cia"), href);
});

caso("sem destinatário", () => {
  const m = emailDataQsms(ANA, ["AVP"], "2026-12-10");
  assert.ok(montarMailto(SEM_DESTINO, m).startsWith("mailto:?subject="));
  const pronto = prepararEmail(SEM_DESTINO, m);
  assert.equal(pronto.semDestinatario, true);
  assert.ok(pronto.href.startsWith("mailto:?subject="));
  assert.equal(prepararEmail(DESTINO, m).semDestinatario, false);
});

caso("só cópia configurada conta como sem destinatário", () => {
  const m = emailDataQsms(ANA, ["AVP"], "2026-12-10");
  assert.equal(prepararEmail({ para: null, copia: "c@exemplo.invalido" }, m).semDestinatario, true);
});

caso("cabe no limite", () => {
  const longo = { nome: "Maria Aparecida dos Santos Oliveira Fernandes de Albuquerque X".slice(0, 60), matricula: 123456, cargo: "Auxiliar de eletricista de linha viva", polo: "Polo Norte", local: "Subestação Central" };
  assert.equal(longo.nome.length, 60);
  const m = emailDataQsms(longo, ["ASO periódico", "AVP"], "2026-12-10");
  const { href } = prepararEmail(DESTINO, m);
  assert.ok(href.length < 2000, `href com ${href.length} caracteres`);
});

caso("texto para copiar", () => {
  const m = emailDataQsms(ANA, ["AVP"], "2026-12-10");
  const t = textoParaCopiar(DESTINO, m);
  const linhas = t.split("\n");
  assert.ok(linhas.some((l) => l.includes("qsms@exemplo.invalido")));
  assert.ok(linhas.some((l) => l.includes(m.assunto)));
  assert.ok(t.includes(m.corpo));
  assert.ok(linhas.some((l) => l.includes("c@exemplo.invalido")));
});

caso("abre o e-mail em outra guia, sem tirar o GIRO da tela", () => {
  const chamadas = [];
  abrirEmail("mailto:qsms@exemplo.invalido?subject=x", { open: (...a) => chamadas.push(a) });
  assert.deepEqual(chamadas, [["mailto:qsms@exemplo.invalido?subject=x", "_blank", "noopener"]]);
});

if (falhas > 0) {
  console.log(`\n${falhas} falha(s).`);
  process.exit(1);
}
console.log("\nTodos os casos passaram.");
