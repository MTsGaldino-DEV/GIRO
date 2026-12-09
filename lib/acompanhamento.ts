import type { Etapa } from "./tipos";

/**
 * Detecção do "irmão" ASO <-> AVP no envio ao QSMS (spec
 * 2026-12-02-acompanhamento-sem-qsms, seção 6.3). Puro, sem banco nem Next:
 * importado por `scripts/teste-acompanhamento-ui.mjs` via
 * `node --experimental-strip-types`, por isso só `import type` e caminho
 * relativo.
 */

export type ItemEnvio = {
  item_id: string;
  colaborador_id: string;
  requisito: string;
  etapa: Etapa;
  dias_restantes: number | null;
  data_liberacao_proposta: string | null;
  data_sugerida_qsms: string | null;
};

/** Nome do exame como aparece no e-mail ao QSMS. */
export const ITENS_NO_ENVIO: Record<string, string> = {
  "ASO Periódico": "ASO periódico",
  "Avaliação Psicossocial (AVP)": "AVP",
};

/** Os dois requisitos que podem ser agendados juntos. */
const REQUISITOS_DO_PAR = Object.keys(ITENS_NO_ENVIO);

/** Janela para oferecer o irmão ainda em `previsto`. */
const JANELA_DIAS = 90;

/**
 * Item que vai junto com `item` no mesmo envio, ou `null`.
 *
 * - `previsto`: o outro requisito do mesmo colaborador, também em `previsto`,
 *   a até 90 dias do vencimento (sem vencimento conhecido não entra).
 * - `data_proposta`: o outro requisito, na mesma etapa e com a mesma data
 *   enviada, ou seja, o que foi enviado junto.
 * - Qualquer outra etapa: `null`.
 */
export function irmaoDoEnvio(item: ItemEnvio, candidatos: ItemEnvio[]): ItemEnvio | null {
  const doPar = (c: ItemEnvio) =>
    c.item_id !== item.item_id &&
    c.colaborador_id === item.colaborador_id &&
    c.requisito !== item.requisito &&
    REQUISITOS_DO_PAR.includes(c.requisito) &&
    c.etapa === item.etapa;

  if (!REQUISITOS_DO_PAR.includes(item.requisito)) return null;

  if (item.etapa === "previsto") {
    return (
      candidatos.find((c) => doPar(c) && c.dias_restantes !== null && c.dias_restantes <= JANELA_DIAS) ?? null
    );
  }

  if (item.etapa === "data_proposta") {
    if (!item.data_liberacao_proposta) return null;
    return (
      candidatos.find((c) => doPar(c) && c.data_liberacao_proposta === item.data_liberacao_proposta) ?? null
    );
  }

  return null;
}

/**
 * Data que o formulário "Enviar data ao QSMS" já traz preenchida: a que o QSMS
 * sugeriu, se ainda não passou. Vazio quando não há sugestão ou ela venceu
 * (item convertido da etapa antiga pode ter sugestão no passado).
 */
export function dataPadraoEnvioQsms(item: { data_sugerida_qsms: string | null }, hoje: string): string {
  const sugerida = item.data_sugerida_qsms;
  return sugerida && sugerida >= hoje ? sugerida : "";
}
