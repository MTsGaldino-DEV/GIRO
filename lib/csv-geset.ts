import { formatarData, formatarDataFuso } from "./dominio.ts";
import type { PendenciaGeset } from "./tipos";

/**
 * CSV da fila "Falta lançar no GESET", para abrir direto no Excel em português:
 * separador `;`, decimal e datas no padrão brasileiro, UTF-8 com BOM (sem ele o
 * Excel estraga os acentos) e quebra de linha CRLF.
 *
 * Só `import type` de `./tipos` e caminho relativo com extensão: o arquivo roda
 * sob `node --experimental-strip-types` em `scripts/teste-consulta-geset.mjs`.
 */

const SEPARADOR = ";";
const BOM = "﻿";

export const CABECALHO_CSV_GESET = [
  "Matrícula",
  "Colaborador",
  "Cargo",
  "Supervisor",
  "Requisito",
  "Data do documento",
  "Vencimento",
  "Concluído há (dias)",
  "Última cobrança",
] as const;

/**
 * Aspas quando o campo tem separador, aspas ou quebra de linha. Texto que começa
 * com `=`, `+`, `-`, `@`, tab ou retorno vira fórmula no Excel: ganha um apóstrofo
 * na frente para ficar como texto.
 */
export function campoCsv(valor: string | number | null | undefined): string {
  let texto = valor === null || valor === undefined ? "" : String(valor);
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return /[";\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

function dataOuVazio(formatada: string): string {
  return formatada === "—" ? "" : formatada;
}

export function pendenciasParaCsv(linhas: readonly PendenciaGeset[]): string {
  const registros = linhas.map((l) =>
    [
      l.matricula,
      l.nome,
      l.cargo,
      l.supervisor_nome ?? "Sem supervisor",
      l.requisito,
      dataOuVazio(formatarData(l.data_documento)),
      dataOuVazio(formatarData(l.data_vencimento)),
      l.dias_desde_conclusao,
      l.geset_cobrado_em ? dataOuVazio(formatarDataFuso(l.geset_cobrado_em)) : "Nunca",
    ]
      .map(campoCsv)
      .join(SEPARADOR)
  );
  return BOM + [CABECALHO_CSV_GESET.join(SEPARADOR), ...registros].join("\r\n") + "\r\n";
}

/** `falta-lancar-geset-2026-12-09.csv`, com o dia local de quem baixa. */
export function nomeArquivoCsvGeset(hoje: Date = new Date()): string {
  const mm = String(hoje.getMonth() + 1).padStart(2, "0");
  const dd = String(hoje.getDate()).padStart(2, "0");
  return `falta-lancar-geset-${hoje.getFullYear()}-${mm}-${dd}.csv`;
}
