// Regras puras da tela "Conferência de exames" (ASO e AVP; sem banco, sem Next):
// validação da data digitada, tipo de exame, rótulos de motivo e de resultado. Testado em
// scripts/teste-conferencia-aso.mjs.

import type { MotivoExame } from "./dominio";

export type ResultadoAso = "apto" | "apto_com_restricao" | "inapto";

export const RESULTADOS_ASO: { valor: ResultadoAso; rotulo: string }[] = [
  { valor: "apto", rotulo: "Apto" },
  { valor: "apto_com_restricao", rotulo: "Apto com restrição" },
  { valor: "inapto", rotulo: "Inapto" },
];

export type TipoExame = "aso" | "avp";

export const TIPOS_EXAME: { valor: TipoExame; rotulo: string }[] = [
  { valor: "aso", rotulo: "ASO" },
  { valor: "avp", rotulo: "Avaliação psicológica" },
];

export function ehTipoExame(valor: unknown): valor is TipoExame {
  return TIPOS_EXAME.some((t) => t.valor === valor);
}

/** Nome do requisito no banco (tipos_requisito.nome). */
export function requisitoDoTipo(tipo: TipoExame): "ASO Periódico" | "Avaliação Psicossocial (AVP)" {
  return tipo === "aso" ? "ASO Periódico" : "Avaliação Psicossocial (AVP)";
}

/**
 * "Este ASO também registra a avaliação psicológica": só para ASO apto de quem
 * exige AVP. Mesma regra da fn_confirmar_aso_conferencia (0029).
 */
export function podeMarcarAvp(a: { tipo: TipoExame; exigeAvp: boolean; resultado: string }): boolean {
  return a.tipo === "aso" && a.exigeAvp && a.resultado !== "inapto";
}

export function mensagemRegistrado(tipo: TipoExame, tambemAvp: boolean, motivo: MotivoExame = "periodico"): string {
  const base =
    tipo === "avp"
      ? "Avaliação psicológica registrada."
      : tambemAvp
        ? "ASO e avaliação psicológica registrados."
        : "ASO registrado.";
  // Retorno ao trabalho não reinicia o periódico: avisa para ninguém achar que a pessoa ficou em dia.
  return motivo === "retorno" ? `${base} Retorno ao trabalho: o vencimento do periódico não mudou.` : base;
}

/**
 * Palpite do tipo de exame pelo nome do arquivo ("ASO RT 2025.pdf", "…retorno…").
 * É só o valor inicial do campo: o nome já enganou nos dois sentidos (um
 * "AV PSIC RT 2025" era periódico; um retorno sem "RT" no nome passou como
 * periódico), então quem decide é a pessoa que confere o documento.
 */
export function sugerirMotivoPeloNome(nomeArquivo: string): MotivoExame {
  return /(^|[^a-z0-9])rt([^a-z0-9]|$)|retorno/i.test(nomeArquivo) ? "retorno" : "periodico";
}

/** Depois de conferir a data de um exame que já estava no Radar. */
export function mensagemConferida(dataRadar: string, dataInformada: string): string {
  return dataInformada === dataRadar ? "Data do Radar confirmada." : "Data do Radar corrigida.";
}

/** Mesma data mínima de registrarAsoRetroativo: ASO de 2015 é quase sempre ano digitado errado. */
export const DATA_MINIMA_ASO = "2000-01-01";

/** 'YYYY-MM-DD' que existe no calendário: o regex sozinho aceitaria 2026-02-31. */
function dataDeCalendario(iso: string): boolean {
  const [ano, mes, dia] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

/**
 * Confere a data informada na conferência. Devolve a mensagem de erro em
 * português, ou null quando a data serve. `hoje` vem de fora ('YYYY-MM-DD',
 * fuso de São Paulo) para a função continuar pura.
 */
export function validarDataConferencia(data: string, hoje: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !dataDeCalendario(data)) return "Informe a data do exame.";
  if (data > hoje) return "A data do exame não pode estar no futuro.";
  if (data < DATA_MINIMA_ASO) return "Data anterior a 2000 — confira o ano.";
  return null;
}

/** Texto claro para o `motivo` gravado pela automação. Motivo desconhecido aparece como veio. */
export function rotuloMotivo(motivo: string | null | undefined): string {
  switch (motivo) {
    case "data_nao_lida":
      return "Não foi possível ler a data no arquivo.";
    case "datas_divergentes":
      return "O arquivo tem datas diferentes e a automação não soube qual vale.";
    case "data_sugerida_modelo":
      return "Data sugerida pelo leitor local (manuscrita): confira no arquivo antes de confirmar.";
    case "data_sugerida_ocr":
      return "Data lida no documento: confira no arquivo antes de confirmar.";
    case "retorno_ao_trabalho":
      return "O nome do arquivo indica retorno ao trabalho: confira o tipo de exame e a data no documento. Retorno não substitui o periódico.";
    case "radar_diverge":
      return "A data lida no arquivo não bate com o Radar: confira no documento.";
    case "radar_sem_leitura":
      return "Não foi possível conferir a data do Radar no arquivo: confira no documento.";
    case "ocr_falhou":
      return "A leitura automática do arquivo falhou.";
    case "arquivo_acima_8mb":
      return "Arquivo acima de 8 MB: não foi enviado. Reduza o PDF e anexe pelo perfil.";
    case "arquivo_vazio":
      return "O arquivo está vazio.";
    case null:
    case undefined:
    case "":
      return "Aguardando conferência.";
    default:
      return motivo;
  }
}

export function ehResultadoAso(valor: unknown): valor is ResultadoAso {
  return RESULTADOS_ASO.some((r) => r.valor === valor);
}
