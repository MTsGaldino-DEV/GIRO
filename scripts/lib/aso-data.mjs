// Partes puras da identificação de ASO (sem banco, sem disco, sem OCR):
// filtro de nome de arquivo, extração de datas do texto lido por OCR e regra de
// aceitação. Testadas em scripts/teste-identificar-aso.mjs.
//
// Regra de aceitação CONSERVADORA: um ASO com data errada é pior que um ASO a mais
// na conferência manual. O OCR do Windows não lê data manuscrita, então só entra
// automático a data IMPRESSA no campo "DATA:" e corroborada por outra evidência.

/** Sem acento, maiúsculo, separadores viram espaço. */
export const normalizarNome = (s) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

const EXTENSOES = ["pdf", "jpg", "jpeg", "png"];
export const extensaoDe = (nome) => nome.split(".").pop().toLowerCase();

// Documentos que não são o ASO do trabalhador, mesmo com "ASO" no caminho.
const EXCLUIR = /\b(PSIC\w*|PISC\w*|AVP|AV PSIC\w*|AVALIACAO PSICOLOGICA|PSICOSSOCIAL|DOCUMENTACAO INICIAL)\b|ATESTADO MEDICO(?! DE SAUDE)/;
const E_ASO = /(^|[^A-Z])(ASOS?|ATESTADO (MEDICO )?DE SAUDE OCUPACIONAL)(?=[^A-Z]|$)/;

/**
 * O arquivo parece um ASO? `relativo` é o caminho dentro da pasta da pessoa
 * ("ASOS\ASO 2026.pdf"): o nome decide; a pasta só serve para excluir.
 */
export function ehCandidatoAso(relativo) {
  const partes = relativo.split(/[\\/]/);
  const nome = partes[partes.length - 1];
  if (!EXTENSOES.includes(extensaoDe(nome))) return { candidato: false, motivo: "formato fora do aceito" };
  const n = normalizarNome(nome.replace(/\.[^.]+$/, "").replace(/[_\-.]+/g, " "));
  const pastas = normalizarNome(partes.slice(0, -1).join(" / ").replace(/[_\-.]+/g, " "));
  if (EXCLUIR.test(n) || /DOCUMENTACAO INICIAL/.test(pastas)) return { candidato: false, motivo: "não é ASO (avaliação psicológica, atestado ou documentação inicial)" };
  if (!E_ASO.test(n)) return { candidato: false, motivo: "nome não indica ASO" };
  return { candidato: true };
}

/** Anos (2015-2035) soltos no nome do arquivo; "ASO2026" também conta. */
export function anosNoNome(nome) {
  const m = [...nome.replace(/\.[^.]+$/, "").matchAll(/(?<!\d)(20[123]\d)(?!\d)/g)].map((x) => Number(x[1]));
  return [...new Set(m)].filter((a) => a >= 2015 && a <= 2035);
}

const dataValida = (d, m, a) => {
  const dt = new Date(Date.UTC(a, m - 1, d));
  return dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};
const iso = (a, m, d) => `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Todas as datas dd/mm/aaaa (ou aa) do texto, com a linha onde estão. Só separadores / . - */
export function extrairDatas(texto) {
  const linhas = texto.split(/\r?\n|\f/);
  const achadas = [];
  linhas.forEach((linha, i) => {
    for (const m of linha.matchAll(/(?<!\d)(\d{2})\s?[\/.\-]\s?(\d{2})\s?[\/.\-]\s?(\d{4}|\d{2})(?!\d)/g)) {
      const d = Number(m[1]), mes = Number(m[2]);
      let a = Number(m[3]);
      if (m[3].length === 2) a += 2000;
      if (dataValida(d, mes, a)) achadas.push({ iso: iso(a, mes, d), linha: i, anoCurto: m[3].length === 2 });
    }
  });
  return achadas;
}

// "DATA:" do carimbo do ASO. Exclui "DATA DE NASCIMENTO/ADMISSÃO...", "DATA DA IMPRESSÃO" etc.
const ROTULO_DATA = /(^|[^A-Z])DATA(?![A-Z])(?!\s*(DE|DA|DO)(?![A-Z]))/;

/**
 * Datas impressas junto ao rótulo "DATA:": na própria linha ou nas 2 linhas seguintes
 * (o OCR separa o rótulo do valor). Linhas que são outro rótulo não valem.
 */
export function datasRotuladas(texto) {
  const linhas = texto.split(/\r?\n|\f/);
  const todas = extrairDatas(texto);
  const achadas = [];
  linhas.forEach((linha, i) => {
    if (!ROTULO_DATA.test(normalizarNome(linha))) return;
    // Só a primeira linha (a do rótulo ou uma das 2 seguintes) que tenha data: as seguintes
    // são datas de exames, não a do ASO.
    const alvo = todas.find((d) => d.linha >= i && d.linha <= i + 2);
    if (alvo) achadas.push(...todas.filter((d) => d.linha === alvo.linha));
  });
  return achadas;
}

// Linhas cujas datas NÃO são a do exame: nascimento, emissão, validade, assinatura digital, laudos.
const LINHA_OUTRA_DATA = /NASC|EMISS|VALID|IMPRESS|ASSINAD|LAUDO|VENCIMENTO|PROXIMO|ADMISS/;

/**
 * Datas carimbadas várias vezes no documento (tabela de exames: cada exame traz a
 * data do dia). Vale só a que aparece em 3 linhas diferentes ou mais.
 */
export function datasRepetidas(texto, minimo = 3) {
  const linhas = texto.split(/\r?\n|\f/);
  const porData = new Map();
  for (const d of extrairDatas(texto)) {
    if (LINHA_OUTRA_DATA.test(normalizarNome(linhas[d.linha] ?? ""))) continue;
    if (!porData.has(d.iso)) porData.set(d.iso, { linhas: new Set(), anoCurto: true });
    const e = porData.get(d.iso);
    e.linhas.add(d.linha);
    e.anoCurto = e.anoCurto && d.anoCurto;
  }
  return [...porData].filter(([, e]) => e.linhas.size >= minimo).map(([iso, e]) => ({ iso, anoCurto: e.anoCurto }));
}

const dias = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;

/**
 * Decide a data do ASO.
 *   texto: OCR do arquivo (páginas separadas por \f); nome: nome do arquivo;
 *   hoje: AAAA-MM-DD; opcoes.minimoExames: nº de outras datas coerentes exigidas
 *   quando o nome não traz ano.
 * Devolve { aceita, data, sugerida, motivo }. `sugerida` é a data lida quando existe,
 * mesmo recusada, para ajudar a conferência manual.
 */
export function decidirData({ texto, nome, hoje }, opcoes = {}) {
  const minimoExames = opcoes.minimoExames ?? 2;
  const hojeIso = hoje;
  let rotuladas = datasRotuladas(texto);
  let origem = "DATA: impressa";
  if (rotuladas.length === 0) {
    // Sem "DATA:" legível: a data carimbada em 3+ linhas (tabela de exames) também vale,
    // desde que seja uma só e as demais datas do documento não a contradigam.
    const repetidas = datasRepetidas(texto).filter((d) => d.iso >= "2015-01-01" && d.iso <= hojeIso);
    if (repetidas.length === 1) {
      rotuladas = [repetidas[0]];
      origem = "data repetida nos exames";
    } else if (repetidas.length > 1) {
      return { aceita: false, motivo: "mais de uma data repetida no documento" };
    }
  }
  const unicas = [...new Set(rotuladas.map((d) => d.iso))];
  if (unicas.length === 0) return { aceita: false, motivo: "data não impressa (provável manuscrita)" };

  const sugerida = unicas.length === 1 ? unicas[0] : undefined;
  const recusa = (motivo) => ({ aceita: false, sugerida, motivo });
  if (unicas.length > 1) return recusa("mais de uma data junto a DATA:");

  const data = unicas[0];
  const ano = Number(data.slice(0, 4));
  if (data > hoje) return recusa("data no futuro");
  if (ano < 2015) return recusa("data anterior a 2015");
  const repetida = origem !== "DATA: impressa";
  if (!repetida && rotuladas.every((d) => d.anoCurto)) {
    // ano de 2 dígitos é mais sujeito a erro do OCR: exige corroboração pelo nome.
    if (!anosNoNome(nome).includes(ano)) return recusa("ano de 2 dígitos sem ano igual no nome do arquivo");
  }

  const anosNome = anosNoNome(nome);
  if (anosNome.length > 0 && !anosNome.includes(ano)) return recusa(`ano da data (${ano}) difere do nome do arquivo`);
  if (repetida) return { aceita: true, data, motivo: `${origem} (3+ linhas)${anosNome.length ? " e ano igual ao do nome" : ""}` };
  if (anosNome.includes(ano)) return { aceita: true, data, motivo: `${origem} e ano igual ao do nome` };

  // Sem ano no nome: precisa de outras datas do mesmo documento (exames) próximas.
  const exames = extrairDatas(texto).filter((d) => d.iso !== data && dias(d.iso, data) <= 45);
  if (new Set(exames.map((d) => d.iso)).size >= minimoExames) {
    return { aceita: true, data, motivo: `${origem} e ${minimoExames}+ datas de exames coerentes` };
  }
  return recusa("DATA: impressa sem ano no nome nem exames que a corroborem");
}
