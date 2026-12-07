// Leitura da data do ASO por modelo de visão LOCAL (Ollama em 127.0.0.1).
// Nada sai da máquina: a imagem da página vai só para o Ollama local.
// O resultado é apenas SUGESTÃO (aso_arquivos.data_sugerida): quem confirma é
// a pessoa na aba Conferência de ASO. Nunca aceitar sozinho.

import fs from "node:fs";

export const MODELO_PADRAO = process.env.GIRO_MODELO_ASO || "qwen2.5vl:3b";
export const OLLAMA_URL = process.env.OLLAMA_HOST_URL || "http://127.0.0.1:11434";

const PROMPT = [
  "Esta imagem é um Atestado de Saúde Ocupacional (ASO) brasileiro, muitas vezes preenchido à mão.",
  "Encontre a data em que o ASO foi emitido / o exame clínico foi realizado:",
  "normalmente o campo \"Data\" perto da assinatura e do carimbo do médico examinador.",
  "Não use data de nascimento, data de admissão, validade nem datas de impressão do formulário.",
  'Responda só JSON: {"data": "DD/MM/AAAA"}. Se não der para ler com segurança, {"data": ""}.',
].join(" ");

const PROMPT_AVP = [
  "Esta imagem é um documento brasileiro de avaliação psicológica (psicossocial) de um trabalhador.",
  "Encontre a data em que a avaliação foi realizada:",
  "normalmente perto da assinatura e do carimbo do psicólogo.",
  "Não use data de nascimento, data de admissão, validade nem datas de impressão do formulário.",
  'Responda só JSON: {"data": "DD/MM/AAAA"}. Se não der para ler com segurança, {"data": ""}.',
].join(" ");

export const perguntaDe = (tipo = "aso") => (tipo === "avp" ? PROMPT_AVP : PROMPT);

const FORMATO = {
  type: "object",
  properties: { data: { type: "string" } },
  required: ["data"],
};

/** Converte a resposta do modelo em data ISO plausível (2015+, não futura) ou null. */
export function interpretarResposta(conteudo, hoje) {
  let bruto = conteudo;
  try {
    bruto = JSON.parse(conteudo).data ?? "";
  } catch {
    // resposta fora do JSON: tenta achar a data no texto
  }
  const m = String(bruto).match(/(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{2,4})/);
  if (!m) return null;
  let [, d, mes, a] = m.map(Number);
  if (a < 100) a += 2000;
  if (mes < 1 || mes > 12 || d < 1) return null;
  const ultimoDia = new Date(Date.UTC(a, mes, 0)).getUTCDate();
  if (d > ultimoDia) return null;
  const iso = `${a}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (iso < "2015-01-01" || iso > hoje) return null;
  return iso;
}

const somarMeses = (iso, meses) => {
  const [a, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(a, m - 1 + meses, Math.min(d, 28)));
  return dt.toISOString().slice(0, 10);
};
const comAno = (iso, ano) => {
  const [, m, d] = iso.split("-").map(Number);
  if (d > new Date(Date.UTC(ano, m, 0)).getUTCDate()) return null; // 29/02 em ano não bissexto
  return `${ano}-${iso.slice(5)}`;
};

/**
 * O modelo costuma acertar dia e mês e errar o ano manuscrito ("26" lido como 2020,
 * 2021, 2016...). Corrige só o ANO, nesta ordem:
 *   1. o nome do arquivo tem exatamente um ano: vale esse ano (se não ficar no futuro);
 *   2. sem ano no nome e data mais antiga que 18 meses antes da referência: um ASO que
 *      acabou de chegar é recente, então vale o ano da referência (ou o anterior, se
 *      cairia no futuro).
 * `referencia` = hoje (ou a data em que o arquivo chegou). Devolve ISO ou null.
 */
export function ajustarAno(iso, { anosNome = [], referencia }) {
  if (!iso) return null;
  const anos = [...new Set(anosNome)];
  if (anos.length === 1) {
    const c = comAno(iso, anos[0]);
    if (c && c <= referencia) return c;
  }
  if (anos.length === 0 && iso < somarMeses(referencia, -18)) {
    const ano = Number(referencia.slice(0, 4));
    const c = comAno(iso, ano);
    if (c && c <= referencia) return c;
    return comAno(iso, ano - 1);
  }
  return iso;
}

/** Data de criação gravada no PDF (digitalização), ISO ou "". Lê só metadados. */
export function dataCriacaoPdf(caminho) {
  if (!caminho.toLowerCase().endsWith(".pdf")) return "";
  const bruto = fs.readFileSync(caminho).toString("latin1");
  const m = bruto.match(/CreationDate\s*\(D:(\d{4})(\d{2})(\d{2})/) || bruto.match(/CreateDate>\s*(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
}

const JANELA_PDF_DIAS = 45; // nos 23 acertos da validação de 02/12 o PDF veio de 0 a 31 dias depois

/**
 * Transforma a leitura do modelo em sugestão, ou null. Política medida em 02/12/2026
 * (30 ASOs conhecidos): sem data de criação no PDF os erros se concentram, então só
 * se sugere quando ela existe e a data lida (com o ano corrigido) fica entre 0 e 45
 * dias antes dela. Sem sugestão, a pessoa digita a data como antes.
 */
export function decidirSugestao(lido, { nome, criacaoPdf, anosNome = [] }) {
  if (!lido || !criacaoPdf) return null;
  const data = ajustarAno(lido, { anosNome, referencia: criacaoPdf });
  if (!data) return null;
  const dias = (Date.parse(criacaoPdf) - Date.parse(data)) / 864e5;
  return dias >= 0 && dias <= JANELA_PDF_DIAS ? data : null;
}

/** Ollama no ar e modelo baixado? Devolve mensagem de erro ou "" se pronto. */
export async function verificarOllama(modelo = MODELO_PADRAO) {
  try {
    const r = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(5000) });
    const { models = [] } = await r.json();
    if (!models.some((m) => m.name === modelo || m.model === modelo)) {
      return `Modelo ${modelo} não baixado no Ollama (rode: ollama pull ${modelo}).`;
    }
    return "";
  } catch {
    return `Ollama não está rodando em ${OLLAMA_URL}.`;
  }
}

/**
 * Pergunta a data ao modelo local a partir do PNG da 1ª página (já girada pelo OCR).
 * Devolve { data: iso|null, bruto, segundos }. Erros viram data null.
 */
export async function lerDataComModelo(png, { hoje, tipo = "aso", modelo = MODELO_PADRAO, limiteMs = 15 * 60 * 1000 } = {}) {
  const inicio = Date.now();
  const imagem = fs.readFileSync(png).toString("base64");
  try {
    const r = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(limiteMs),
      body: JSON.stringify({
        model: modelo,
        stream: false,
        format: FORMATO,
        keep_alive: "15m",
        options: { temperature: 0, num_ctx: 4096 },
        messages: [{ role: "user", content: perguntaDe(tipo), images: [imagem] }],
      }),
    });
    if (!r.ok) throw new Error(`Ollama respondeu ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const corpo = await r.json();
    const bruto = corpo.message?.content ?? "";
    return { data: interpretarResposta(bruto, hoje), bruto, segundos: (Date.now() - inicio) / 1000 };
  } catch (e) {
    return { data: null, bruto: "", erro: e.message, segundos: (Date.now() - inicio) / 1000 };
  }
}
