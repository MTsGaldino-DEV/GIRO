// Testa as partes puras da identificação de ASO (scripts/lib/aso-data.mjs): filtro de
// nome de arquivo, leitura de datas do texto de OCR e regra de aceitação conservadora.
// Os textos são inventados; nenhum dado real.
// Rodar: npm run teste:identificar-aso
import assert from "node:assert/strict";
import { acaoParaRepetido, anosNoNome, classificarExame, compararComRadar, datasRepetidas, datasRotuladas, decidirData, ehCandidatoAso, ehNomeDeRetorno, extrairDatas, posteriorAoUltimo, sugerirDataAvp, unirPorConteudo } from "./lib/aso-data.mjs";
import { ajustarAno, decidirSugestao, interpretarResposta, perguntaDe } from "./lib/aso-data-modelo.mjs";
import { respostaDaCli } from "./lib/aso-data-claude.mjs";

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
const cand = (p) => ehCandidatoAso(p).candidato;

caso("filtro: nomes de ASO passam", () => {
  for (const p of ["ASOS/ASO 2026.pdf", "ASOS/ASO RT - FULANO.pdf", "ASO/aso-2025.PDF", "Fulano ASO.jpg", "ASO_2026.png", "GESET/ATESTADO DE SAÚDE OCUPACIONAL 2026.pdf", "asos/ASOS 2024.jpeg"]) {
    assert.equal(cand(p), true, p);
  }
});
caso("retorno ao trabalho: o nome indica RT ou retorno (vai para conferência, não entra sozinho)", () => {
  for (const p of ["ASOS/ASO RT - FULANO.pdf", "ASOS/ASO RT 2025.pdf", "ASOS/AV PSIC RT 2025.pdf", "ASOS/aso_rt.pdf", "ASOS/ASO Retorno ao Trabalho 2026.pdf", "ASOS/ASO-RETORNO.PDF", "RT 2026/RT.pdf"]) {
    assert.equal(ehNomeDeRetorno(p), true, p);
  }
});
caso("retorno ao trabalho: nomes comuns não são tomados por retorno", () => {
  for (const p of ["ASOS/ASO 2026.pdf", "ASOS/ASO PERIODICO.pdf", "ASOS/AV PSIC 2025.pdf", "ASOS/ASO ADMISSIONAL.pdf", "ASOS/ASO CARTA 2025.pdf", "RT 2025/ASO 2026.pdf", "ASOS/ASO ARTUR.pdf"]) {
    assert.equal(ehNomeDeRetorno(p), false, p);
  }
});
caso("filtro: avaliação psicológica, atestado e documentação inicial ficam fora", () => {
  for (const p of ["ASOS/AV PSIC 2025.pdf", "ASOS/PSIC - FULANO.pdf", "ASOS/ASO PSIC 2026.pdf", "ASOS/AVP 2026.pdf", "ATESTADOS/ATESTADO MÉDICO 2026.pdf", "DOCUMENTAÇÃO INICIAL/ASO ADMISSIONAL.pdf", "ASOS/AVALIACAO_PSICOLOGICA.pdf"]) {
    assert.equal(cand(p), false, p);
  }
});
caso("filtro: palavras que apenas contêm 'aso' não valem; formato fora do aceito não vale", () => {
  assert.equal(cand("CERTIFICADOS/CASO 2026.pdf"), false);
  assert.equal(cand("ASOS/ASO 2026.docx"), false);
  assert.equal(cand("ASOS/ASO 2026.xlsx"), false);
  assert.equal(cand("CERTIFICADOS/NR10 2026.pdf"), false);
});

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

caso("mesmo conteúdo como ASO e AVP: fica só a AVP, em qualquer ordem", () => {
  const a = { colabId: 1, hash: "h", tipo: "aso" };
  const v = { colabId: 1, hash: "h", tipo: "avp" };
  assert.deepEqual(unirPorConteudo([a, v]), [v]);
  assert.deepEqual(unirPorConteudo([v, a]), [v]);
  assert.equal(unirPorConteudo([a, { ...a, colabId: 2 }, { ...a, hash: "i" }]).length, 3);
  assert.equal(unirPorConteudo([{ colabId: 1, tipo: "aso" }, { colabId: 1, tipo: "aso" }]).length, 2); // sem hash não une
});

caso("AVP: data impressa única é a sugestão; nascimento não conta", () => {
  const hoje = HOJE;
  assert.equal(sugerirDataAvp({ texto: "AVALIAÇÃO PSICOLÓGICA\nData: 12/05/2026", nome: "AV PSIC.pdf", hoje }), "2026-05-12");
  assert.equal(sugerirDataAvp({ texto: "Data de nascimento: 03/02/1990\nCidade, 12/05/2026", nome: "AV PSIC 2026.pdf", hoje }), "2026-05-12");
});
caso("AVP: data de emissão por extenso depois da cidade", () => {
  const sugere = (texto, nome = "AV PSIC.pdf") => sugerirDataAvp({ texto, nome, hoje: HOJE });
  assert.equal(sugere("DECLARAÇÃO\nGovernador Valadares, 01 de fevereiro de 2023."), "2023-02-01");
  assert.equal(sugere("Ipatinga/MG, 1º de março de 2024"), "2024-03-01");
  assert.equal(sugere("Ipatinga - MG, 5 de MARCO de2024."), "2024-03-05");
  assert.equal(sugere("Aplicação em 12 de maio de 2026"), "2026-05-12");
});
caso("AVP: a data de emissão vale mais que as outras datas do documento", () => {
  const sugere = (texto) => sugerirDataAvp({ texto, nome: "AV PSIC.pdf", hoje: HOJE });
  assert.equal(sugere("Entrevista em 10/01/2023\nGovernador Valadares, 12 de janeiro de 2023."), "2023-01-12");
  assert.equal(sugere("Teste aplicado em 01/03/2024\nData de emissão: 05/03/2024"), "2024-03-05");
  assert.equal(sugere("RG emitido em: 10/10/2018\nData: 12/05/2026"), "2026-05-12");
  assert.equal(sugere("Conforme a Resolução CFP 06 de 29 de março de 2019\nData: 12/05/2026"), "2026-05-12");
});
caso("AVP: por extenso em dúvida também não sugere", () => {
  const sugere = (texto, nome = "AV PSIC.pdf") => sugerirDataAvp({ texto, nome, hoje: HOJE });
  assert.equal(sugere("Ipatinga, 10 de maio de 2024\nIpatinga, 12 de maio de 2025"), null);
  assert.equal(sugere("Ipatinga, 01 de fevereiro de 2023", "AV PSIC 2026.pdf"), null);
  assert.equal(sugere("Ipatinga, 31 de fevereiro de 2023"), null);
  assert.equal(sugere("Data de nascimento: 3 de abril de 2018"), null);
});
caso("AVP: em dúvida não sugere", () => {
  const sugere = (texto, nome = "AV PSIC.pdf") => sugerirDataAvp({ texto, nome, hoje: HOJE });
  assert.equal(sugere("Entrevista em 10/05/2026\nTeste aplicado em 12/05/2026"), null);
  assert.equal(sugere("Data: 12/05/2025", "AV PSIC 2026.pdf"), null);
  assert.equal(sugere("Data: 12/05/2027"), null);
  assert.equal(sugere("sem data nenhuma"), null);
});

caso("modelo: a AVP tem pergunta própria", () => {
  assert.match(perguntaDe("avp"), /avaliação psicológica/i);
  assert.match(perguntaDe("aso"), /Saúde Ocupacional/);
  assert.equal(perguntaDe(), perguntaDe("aso"));
});
caso("anos no nome: 4 dígitos soltos", () => {
  assert.deepEqual(anosNoNome("ASO 2026.pdf"), [2026]);
  assert.deepEqual(anosNoNome("ASO RT 2025 (2).pdf"), [2025]);
  assert.deepEqual(anosNoNome("ASO -FULANO.pdf"), []);
  assert.deepEqual(anosNoNome("ASO 20260101.pdf"), []);
});

caso("datas: formatos com ano de 2 e 4 dígitos, espaço do OCR e data inexistente", () => {
  assert.deepEqual(extrairDatas("a\n20/07/ 26\nb 05/02/2026").map((d) => d.iso), ["2026-07-20", "2026-02-05"]);
  assert.deepEqual(extrairDatas("31/02/2026"), []);
  assert.deepEqual(extrairDatas("05102/26 e 99/99/2026"), []);
});

caso("rótulo DATA: pega a data na linha ou nas 2 seguintes, não a de nascimento", () => {
  assert.deepEqual(datasRotuladas("DATA:\nERGONOMICO\n12/03/2026").map((d) => d.iso), ["2026-03-12"]);
  assert.deepEqual(datasRotuladas("Data: 12/03/2026").map((d) => d.iso), ["2026-03-12"]);
  assert.deepEqual(datasRotuladas("Data de nascimento: 12/03/1985").map((d) => d.iso), []);
  assert.deepEqual(datasRotuladas("DATA:\na\nb\nc\n12/03/2026").map((d) => d.iso), []);
});

caso("datas repetidas: precisa de 3 linhas; nascimento e emissão não contam", () => {
  assert.deepEqual(datasRepetidas("a 20/07/26\nb 20/07/26\nc 20/07/26").map((d) => d.iso), ["2026-07-20"]);
  assert.deepEqual(datasRepetidas("a 20/07/26\nb 20/07/26").map((d) => d.iso), []);
  assert.deepEqual(datasRepetidas("Data de emissão 20/07/2026\nEmissão 20/07/2026\nEmissão 20/07/2026").map((d) => d.iso), []);
});

const dec = (texto, nome = "ASO.pdf", extra = {}) => decidirData({ texto, nome, hoje: HOJE, ...extra });

caso("aceita: DATA: impressa + ano igual ao do nome", () => {
  const r = dec("DATA: 12/03/2026", "ASO 2026.pdf");
  assert.equal(r.aceita, true);
  assert.equal(r.data, "2026-03-12");
});
caso("aceita: DATA: impressa sem ano no nome, com 2 datas de exames coerentes", () => {
  const r = dec("DATA: 12/03/2026\nAudiometria 11/03/2026\nHemograma 10/03/2026");
  assert.equal(r.aceita, true);
});
caso("recusa: DATA: impressa sem ano no nome e sem exames", () => {
  const r = dec("DATA: 12/03/2026");
  assert.equal(r.aceita, false);
  assert.equal(r.sugerida, "2026-03-12");
});
caso("recusa: ano do nome diferente do ano da data", () => {
  assert.equal(dec("DATA: 12/03/2026", "ASO 2025.pdf").aceita, false);
});
caso("recusa: data no futuro e data anterior a 2015", () => {
  assert.equal(dec("DATA: 12/03/2027", "ASO 2027.pdf").aceita, false);
  assert.equal(dec("DATA: 12/03/2010", "ASO 2010.pdf").aceita, false);
});
caso("recusa: duas datas diferentes junto a DATA:", () => {
  const r = dec("DATA: 12/03/2026\nDATA: 20/04/2026", "ASO 2026.pdf");
  assert.equal(r.aceita, false);
  assert.equal(r.sugerida, undefined);
});
caso("recusa: ano de 2 dígitos sem ano igual no nome", () => {
  assert.equal(dec("DATA: 12/03/26", "ASO.pdf").aceita, false);
  assert.equal(dec("DATA: 12/03/26", "ASO 2026.pdf").aceita, true);
});
caso("recusa: data manuscrita (sem data legível) vai para manual", () => {
  const r = dec("ASO ATESTADO DE SAUDE\nDATA:\n— / _ /\nAPTO", "ASO 2026.pdf");
  assert.equal(r.aceita, false);
  assert.equal(r.sugerida, undefined);
});
caso("aceita: data carimbada em 3+ linhas, sem DATA:", () => {
  assert.equal(dec("a 20/07/26\nb 20/07/26\nc 20/07/26", "ASO - FULANO.pdf").data, "2026-07-20");
});
caso("recusa: duas datas repetidas diferentes, ou repetida que contradiz o nome", () => {
  assert.equal(dec("a 20/07/26\nb 20/07/26\nc 20/07/26\nd 21/07/26\ne 21/07/26\nf 21/07/26").aceita, false);
  assert.equal(dec("a 20/07/26\nb 20/07/26\nc 20/07/26", "ASO 2025.pdf").aceita, false);
});
caso("recusa: a data de emissão de laudo e a de nascimento nunca viram data do ASO", () => {
  assert.equal(dec("Nascimento: 30/11/1985\nData de emissão: 22/10/2026", "ASO 2026.pdf").aceita, false);
});

// Resposta do modelo local (Ollama): só data plausível vira sugestão.
caso("modelo: JSON com data DD/MM/AAAA", () => {
  assert.equal(interpretarResposta('{"data": "05/03/2026"}', "2026-12-02"), "2026-03-05");
});
caso("modelo: ano com 2 dígitos e separador ponto", () => {
  assert.equal(interpretarResposta('{"data": "5.3.26"}', "2026-12-02"), "2026-03-05");
});
caso("modelo: vazio, futuro, antigo ou inválido não sugerem", () => {
  assert.equal(interpretarResposta('{"data": ""}', "2026-12-02"), null);
  assert.equal(interpretarResposta('{"data": "10/12/2026"}', "2026-12-02"), null);
  assert.equal(interpretarResposta('{"data": "10/12/2014"}', "2026-12-02"), null);
  assert.equal(interpretarResposta('{"data": "31/02/2026"}', "2026-12-02"), null);
  assert.equal(interpretarResposta("não sei", "2026-12-02"), null);
});
caso("modelo: ano do nome do arquivo corrige o ano lido", () => {
  assert.equal(ajustarAno("2026-11-26", { anosNome: [2025], referencia: "2026-12-02" }), "2025-11-26");
});
caso("modelo: sem ano no nome, data muito antiga vai para o ano da referência", () => {
  assert.equal(ajustarAno("2020-07-17", { anosNome: [], referencia: "2026-07-25" }), "2026-07-17");
  assert.equal(ajustarAno("2020-12-20", { anosNome: [], referencia: "2026-01-05" }), "2025-12-20");
  assert.equal(ajustarAno("2025-12-20", { anosNome: [], referencia: "2026-01-05" }), "2025-12-20");
});
caso("modelo: só sugere se o PDF foi criado de 0 a 45 dias depois", () => {
  assert.equal(decidirSugestao("2026-07-10", { criacaoPdf: "2026-07-15" }), "2026-07-10");
  assert.equal(decidirSugestao("2026-03-21", { criacaoPdf: "2026-07-30" }), null);
  assert.equal(decidirSugestao("2026-07-20", { criacaoPdf: "2026-07-15" }), null);
  assert.equal(decidirSugestao("2026-07-10", { criacaoPdf: "" }), null);
  assert.equal(decidirSugestao(null, { criacaoPdf: "2026-07-15" }), null);
});
caso("modelo: texto fora do JSON ainda é lido", () => {
  assert.equal(interpretarResposta("A data é 21/01/2026.", "2026-12-02"), "2026-01-21");
});

caso("arquivo nunca lido: só entra o criado 30+ dias depois do último exame", () => {
  const entra = (criadoEm, ultimo = "2025-11-20") => posteriorAoUltimo({ criadoEm, ultimo });
  assert.equal(entra("2026-10-15"), true);
  assert.equal(entra("2025-12-20"), true);
  assert.equal(entra("2025-12-19"), false); // cópia do mesmo exame
  assert.equal(entra("2024-11-20"), false);
  assert.equal(entra(""), false); // sem data de criação não há como saber
});
caso("arquivo nunca lido: quem não tem exame registrado tem todos examinados", () => {
  assert.equal(posteriorAoUltimo({ criadoEm: "", ultimo: undefined }), true);
  assert.equal(posteriorAoUltimo({ criadoEm: "2019-01-01", ultimo: null }), true);
});

caso("radar: data lida igual à registrada bate", () => {
  assert.deepEqual(compararComRadar({ radar: "2026-03-12", sugerida: "2026-03-12" }), { situacao: "bate", data: "2026-03-12" });
});
caso("radar: leitura crua igual à registrada bate, mesmo com sugestão diferente", () => {
  assert.equal(compararComRadar({ radar: "2026-03-12", sugerida: "2025-03-12", tambemVale: ["2026-03-12"] }).situacao, "bate");
});
caso("radar: sugestão diferente diverge e vai com a data lida", () => {
  assert.deepEqual(compararComRadar({ radar: "2026-03-12", sugerida: "2025-03-12" }), { situacao: "diverge", data: "2025-03-12" });
});
caso("radar: sem sugestão confiável fica sem leitura, sem propor a leitura crua", () => {
  assert.deepEqual(compararComRadar({ radar: "2026-03-12", sugerida: null, tambemVale: ["2021-03-12", null] }), { situacao: "sem_leitura", data: null });
});

caso("claude: pega o texto do resultado final da CLI", () => {
  const saida = [
    { type: "system", subtype: "init" },
    { type: "result", subtype: "success", is_error: false, result: JSON.stringify({ data: "05/03/2026" }) },
  ].map((e) => JSON.stringify(e)).join("\n");
  assert.equal(interpretarResposta(respostaDaCli(saida), "2026-12-08"), "2026-03-05");
});
caso("claude: erro ou saída sem resultado não vira 'sem leitura'", () => {
  assert.throws(() => respostaDaCli('{"type":"result","subtype":"success","is_error":true,"result":"limite de uso atingido"}'), /limite de uso/);
  assert.throws(() => respostaDaCli(""), /não devolveu resposta/);
});

if (falhas) {
  console.log(`\n${falhas} falha(s).`);
  process.exit(1);
}
console.log("\nTodos os testes passaram.");
