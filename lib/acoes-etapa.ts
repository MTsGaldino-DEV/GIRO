import type { Etapa } from "./tipos";

/**
 * Botões da linha do Radar por etapa (spec 2026-11-13-telas-e-fluxo, seção 7).
 *
 * Um botão principal, o passo que move o item, e um menu com o resto. Quem
 * pode fazer cada coisa continua decidido no Postgres; aqui só se escolhe o que
 * mostrar. Importado também por `scripts/teste-acoes-etapa.mjs` via
 * `node --experimental-strip-types`: por isso só `import type` e caminho
 * relativo.
 */

export type IdAcao =
  // principais
  | "enviar_data_qsms"
  | "registrar_resposta_qsms"
  | "supervisor_respondeu"
  | "reenviar_email_qsms"
  | "registrar_resultado"
  | "concluir_documento"
  | "registrar_andamento"
  | "enviar_tratativa_qsms"
  | "tratativa_devolvida"
  | "encerrar_inapto"
  // secundárias
  | "registrar_falta"
  | "perfil"
  | "historico"
  | "cancelar";

/** `id` é uma das `IdAcao`; continua sendo string para quem só exibe. */
export type AcaoLinha = { id: IdAcao; rotulo: string };

const ROTULO: Record<IdAcao, string> = {
  enviar_data_qsms: "Enviar data ao QSMS",
  registrar_resposta_qsms: "Registrar resposta do QSMS",
  supervisor_respondeu: "Registrar resposta do supervisor",
  reenviar_email_qsms: "Reenviar e-mail ao QSMS",
  registrar_resultado: "Registrar resultado",
  concluir_documento: "Anexar ASO e concluir",
  registrar_andamento: "Registrar andamento",
  enviar_tratativa_qsms: "Enviar ao QSMS",
  tratativa_devolvida: "QSMS pediu mais",
  encerrar_inapto: "Encerrar tratativa",
  registrar_falta: "Registrar falta",
  perfil: "Abrir perfil",
  historico: "Ver histórico",
  cancelar: "Cancelar item",
};

const PRINCIPAL: Record<Etapa, IdAcao | null> = {
  previsto: "enviar_data_qsms",
  // Etapa antiga, esvaziada pela conversão da 0028; mantém o botão por segurança.
  data_solicitada: "enviar_data_qsms",
  data_proposta: "registrar_resposta_qsms",
  confirmando_supervisor: "supervisor_respondeu",
  // "Enviar à clínica" saiu da tela em 18/11/2026 (Matheus): o resultado é
  // registrado direto do agendado e o servidor grava o envio junto.
  agendado: "registrar_resultado",
  enviado_clinica: "registrar_resultado",
  // Itens antigos: a etapa saiu do fluxo normal em 13/11 (spec 8 e 12b, item 4).
  aguardando_documento: "concluir_documento",
  inapto_em_tratativa: "enviar_tratativa_qsms",
  tratativa_com_qsms: "registrar_resultado",
  concluido: null,
  cancelado: null,
};

/** Só para consulta: vale em qualquer etapa. */
const CONSULTA: IdAcao[] = ["perfil", "historico"];

/**
 * Próprias da etapa, depois consulta, e cancelar por último (o menu separa).
 * Cancelar só onde `fn_transicao_valida` aceita o cancelamento administrativo:
 * o inapto em tratativa sai por `encerrar_inapto`, que já cancela.
 */
const SECUNDARIAS: Record<Etapa, IdAcao[]> = {
  previsto: [...CONSULTA, "cancelar"],
  data_solicitada: [...CONSULTA, "cancelar"],
  data_proposta: ["reenviar_email_qsms", ...CONSULTA, "cancelar"],
  confirmando_supervisor: [...CONSULTA, "cancelar"],
  agendado: ["registrar_falta", ...CONSULTA, "cancelar"],
  enviado_clinica: [...CONSULTA, "cancelar"],
  aguardando_documento: [...CONSULTA, "cancelar"],
  inapto_em_tratativa: ["registrar_andamento", "registrar_resultado", "encerrar_inapto", ...CONSULTA],
  tratativa_com_qsms: ["tratativa_devolvida", "registrar_andamento", ...CONSULTA, "cancelar"],
  concluido: [...CONSULTA],
  cancelado: [...CONSULTA],
};

/**
 * Faixa "Para agir" no topo do Radar: as filas com o próximo passo do
 * operador. Desde a 0028 não há dono por papel (`dono` é sempre "operador"),
 * então supervisor, QSMS e admin veem a mesma lista. As permissões não mudam:
 * o Postgres aceita qualquer operador nas RPCs de fluxo.
 */
export type EntradaFaixa = { etapa: Etapa; rotulo: string };

export const FAIXA_PARA_AGIR: readonly EntradaFaixa[] = [
  { etapa: "previsto", rotulo: "Combinar data" },
  { etapa: "data_proposta", rotulo: "Aguardando QSMS" },
  { etapa: "confirmando_supervisor", rotulo: "Confirmar com supervisor" },
  { etapa: "agendado", rotulo: "Agendados" },
  { etapa: "inapto_em_tratativa", rotulo: "Inapto" },
  { etapa: "tratativa_com_qsms", rotulo: "Inapto — aguardando QSMS" },
];

/** Mesma lista para os três papéis de operador. Papel desconhecido: faixa vazia. */
export function entradasDaFaixa(papel: string): EntradaFaixa[] {
  const operador = papel === "supervisor" || papel === "qsms" || papel === "admin";
  return operador ? FAIXA_PARA_AGIR.map((e) => ({ ...e })) : [];
}

/**
 * Destinos do botão "Mover" (migration 0032): qualquer etapa do agendamento, para
 * frente ou para trás. Finalizado exige o ASO e inapto é resultado de exame, por
 * isso ficam nos botões próprios; quem está inapto só alterna na tratativa.
 * A mesma regra é conferida em `fn_mover_etapa`.
 */
const MOVER_AGENDAMENTO: Etapa[] = ["previsto", "data_proposta", "confirmando_supervisor", "agendado", "enviado_clinica"];
const MOVER_INAPTO: Etapa[] = ["inapto_em_tratativa", "tratativa_com_qsms"];

export function destinosDeMover(etapa: Etapa): Etapa[] {
  if (etapa === "concluido" || etapa === "cancelado") return [];
  const grupo = MOVER_INAPTO.includes(etapa) ? MOVER_INAPTO : MOVER_AGENDAMENTO;
  return grupo.filter((destino) => destino !== etapa);
}

/** Etapas de destino que pedem uma data: os botões seguintes dependem dela. */
export function moverPedeData(destino: Etapa): boolean {
  return destino !== "previsto" && MOVER_AGENDAMENTO.includes(destino);
}

function acao(id: IdAcao): AcaoLinha {
  return { id, rotulo: ROTULO[id] };
}

export function acoesDaEtapa(etapa: Etapa): {
  principal: AcaoLinha | null;
  secundarias: AcaoLinha[];
} {
  // Etapa que o banco ganhe antes desta tabela: sem botão, mas a linha abre.
  const principal = PRINCIPAL[etapa] ?? null;
  const secundarias = SECUNDARIAS[etapa] ?? CONSULTA;
  return {
    principal: principal ? acao(principal) : null,
    secundarias: secundarias.map(acao),
  };
}
