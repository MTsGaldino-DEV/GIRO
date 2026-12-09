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

// Documentos que não são ASO nem AVP, mesmo com "ASO" no caminho.
const EXCLUIR = /\bDOCUMENTACAO INICIAL\b|ATESTADO MEDICO(?! DE SAUDE)/;
const E_AVP = /\b(PSIC\w*|PISC\w*|AVP|AVALIACAO PSICOLOGICA|PSICOSSOCIAL)\b/;
const E_ASO = /(^|[^A-Z])(ASOS?|ATESTADO (MEDICO )?DE SAUDE OCUPACIONAL)(?=[^A-Z]|$)/;

/**
 * Que exame o arquivo parece ser? `relativo` é o caminho dentro da pasta da pessoa
 * ("ASOS\ASO 2026.pdf"): o nome decide; a pasta só serve para excluir. Avaliação
 * psicológica vence ASO: "ASO -PSIC FULANO.pdf" é a AVP. A tela de conferência
 * deixa trocar o tipo quando o nome engana.
 */
export function classificarExame(relativo) {
  const partes = relativo.split(/[\\/]/);
  const nome = partes[partes.length - 1];
  if (!EXTENSOES.includes(extensaoDe(nome))) return { tipo: null, motivo: "formato fora do aceito" };
  const n = normalizarNome(nome.replace(/\.[^.]+$/, "").replace(/[_\-.]+/g, " "));
  const pastas = normalizarNome(partes.slice(0, -1).join(" / ").replace(/[_\-.]+/g, " "));
  if (EXCLUIR.test(n) || /DOCUMENTACAO INICIAL/.test(pastas)) return { tipo: null, motivo: "atestado ou documentação inicial" };
  if (E_AVP.test(n)) return { tipo: "avp" };
  if (E_ASO.test(n)) return { tipo: "aso" };
  return { tipo: null, motivo: "nome não indica ASO nem avaliação psicológica" };
}

/**
 * O nome indica exame de RETORNO AO TRABALHO ("ASO RT 2025", "...retorno...")?
 * Retorno não substitui o periódico (regra de 09/12/2026, 0033), então um arquivo
 * assim nunca entra sozinho como periódico: vai para a conferência manual. O nome
 * é só um palpite (já enganou nos dois sentidos); quem decide é a pessoa que lê o
 * documento. `relativo` pode ser o caminho inteiro: só o nome do arquivo conta.
 */
export function ehNomeDeRetorno(relativo) {
  const nome = relativo.split(/[\\/]/).pop();
  const n = normalizarNome(nome.replace(/\.[^.]+$/, "").replace(/[_\-.]+/g, " "));
  return /(^|[^A-Z0-9])RT([^A-Z0-9]|$)|RETORNO/.test(n);
}

/** O arquivo parece um ASO? */
export const ehCandidatoAso = (relativo) => ({ candidato: classificarExame(relativo).tipo === "aso" });

/**
 * O mesmo conteúdo da mesma pessoa já está em aso_arquivos. Só há o que fazer
 * quando um arquivo tratado como ASO reaparece com nome de AVP (renomeado na
 * origem): pendente muda de tipo; ignorado volta para a fila.
 */
export function acaoParaRepetido(registro, tipoNovo) {
  if (registro.tipo !== "aso" || tipoNovo !== "avp") return "pular";
  if (registro.situacao === "pendente") return "mudar_tipo";
  return registro.situacao === "ignorado" ? "reabrir" : "pular";
}

/**
 * Um item por pessoa e conteúdo (a mesma cópia em duas pastas ou com dois nomes);
 * entre nomes de ASO e de AVP, vale o de AVP. Sem hash não há como comparar.
 */
export function unirPorConteudo(itens) {
  const porChave = new Map();
  const saida = [];
  for (const item of itens) {
    if (!item.hash) { saida.push(item); continue; }
    const chave = `${item.colabId}:${item.hash}`;
    const i = porChave.get(chave);
    if (i === undefined) porChave.set(chave, saida.push(item) - 1);
    else if (item.tipo === "avp" && saida[i].tipo !== "avp") saida[i] = item;
  }
  return saida;
}

/** Anos (2015-2035) soltos no nome do arquivo; "ASO2026" também conta. */
export function anosNoNome(nome) {
  const m = [...nome.replace(/\.[^.]+$/, "").matchAll(/(?<!\d)(20[123]\d)(?!\d)/g)].map((x) => Number(x[1]));
  return [...new Set(m)].filter((a) => a >= 2015 && a <= 2035);
}

const FOLGA_MESMO_EXAME_DIAS = 30; // digitalizações do exame já registrado saem logo depois dele

/**
 * Vale ler um arquivo que a rotina nunca leu? Só se o PDF foi criado bem depois do
 * último exame registrado da pessoa; sem registro, todos valem. Sem esse corte, o
 * histórico inteiro da pasta cairia na conferência.
 */
export function posteriorAoUltimo({ criadoEm, ultimo }) {
  if (!ultimo) return true;
  if (!criadoEm) return false;
  return (Date.parse(criadoEm) - Date.parse(ultimo)) / 86400000 >= FOLGA_MESMO_EXAME_DIAS;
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

const MESES = ["JANEIRO", "FEVEREIRO", "MARCO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"];
// "01 DE FEVEREIRO DE 2023", "1º DE MARCO DE 2024" (texto já sem acento e maiúsculo).
const POR_EXTENSO = new RegExp(`(?<!\\d)(\\d{1,2})\\s*[º°O]?\\s*DE\\s*(${MESES.join("|")})\\s*DE\\s*(20\\d\\d)(?!\\d)`, "g");

/** Datas escritas por extenso; `localEData` quando vêm depois de "Cidade,". */
function datasPorExtenso(linhas) {
  return linhas.flatMap((linha, i) =>
    [...linha.matchAll(POR_EXTENSO)].flatMap((m) => {
      const d = Number(m[1]), mes = MESES.indexOf(m[2]) + 1, a = Number(m[3]);
      if (!dataValida(d, mes, a)) return [];
      return [{ iso: iso(a, mes, d), linha: i, localEData: /[A-Z]\s*,\s*$/.test(linha.slice(0, m.index)) }];
    })
  );
}

// Na AVP a emissão e o laudo SÃO a data procurada; documento de identidade e norma citada não.
const LINHA_FORA_AVP = /NASC|VALID|IMPRESS|ASSINAD|VENCIMENTO|PROXIMO|ADMISS|\bRG\b|IDENTIDADE|\bCNH\b|RESOLUC|\bLEI\b|PORTARIA|DECRETO/;

/**
 * Data da avaliação psicológica no texto do OCR, só como SUGESTÃO. Vale a data de
 * emissão ("Cidade, 01 de fevereiro de 2023" ou linha "emissão"); sem ela, a única
 * data do documento. Sempre de 2015 até hoje e, se o nome traz um ano, desse ano.
 * Em dúvida, null.
 */
export function sugerirDataAvp({ texto, nome, hoje }) {
  const linhas = texto.split(/\r?\n|\f/).map(normalizarNome);
  const anos = anosNoNome(nome);
  const candidatas = [...extrairDatas(texto), ...datasPorExtenso(linhas)].filter(
    (d) =>
      !LINHA_FORA_AVP.test(linhas[d.linha] ?? "") &&
      d.iso >= "2015-01-01" && d.iso <= hoje &&
      (anos.length !== 1 || Number(d.iso.slice(0, 4)) === anos[0])
  );
  const emissao = candidatas.filter((d) => d.localEData || /EMISS|EMITID/.test(linhas[d.linha]));
  const datas = new Set((emissao.length ? emissao : candidatas).map((d) => d.iso));
  return datas.size === 1 ? [...datas][0] : null;
}

/**
 * Compara o que se leu no documento com a data que está no Radar. `sugerida` é a
 * leitura confiável (é a única que vira divergência); `tambemVale` são leituras
 * mais fracas, que servem só para confirmar a data do Radar.
 */
export function compararComRadar({ radar, sugerida, tambemVale = [] }) {
  if (sugerida === radar || tambemVale.includes(radar)) return { situacao: "bate", data: radar };
  return sugerida ? { situacao: "diverge", data: sugerida } : { situacao: "sem_leitura", data: null };
}
