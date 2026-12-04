// Regras puras da tela "Conferência de ASO" (sem banco, sem Next): validação da
// data digitada, rótulos de motivo e de resultado. Testado em
// scripts/teste-conferencia-aso.mjs.

export type ResultadoAso = "apto" | "apto_com_restricao" | "inapto";

export const RESULTADOS_ASO: { valor: ResultadoAso; rotulo: string }[] = [
  { valor: "apto", rotulo: "Apto" },
  { valor: "apto_com_restricao", rotulo: "Apto com restrição" },
  { valor: "inapto", rotulo: "Inapto" },
];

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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !dataDeCalendario(data)) return "Informe a data do ASO.";
  if (data > hoje) return "A data do ASO não pode estar no futuro.";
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
