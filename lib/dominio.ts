import type { Etapa, EtapaAposentada, Desfecho, StatusConformidade, Dono, Situacao } from "./tipos";

/**
 * Rótulos e formatação. Toda a nomenclatura visível ao usuário mora aqui,
 * para que "aguardando_documento" nunca vaze para a tela.
 */

export const STATUS_ROTULO: Record<StatusConformidade, string> = {
  ok: "Regular",
  programar: "Programar",
  atencao: "Atenção",
  critico: "Crítico",
  vencido: "Vencido",
  sem_registro: "Sem registro",
};

/** Classe do semáforo em globals.css. Cor é linguagem reservada: ver a regra no topo do CSS. */
export const STATUS_CLASSE: Record<StatusConformidade, string> = {
  ok: "status status--regular",
  programar: "status status--programar",
  atencao: "status status--atencao",
  critico: "status status--critico",
  vencido: "status status--vencido",
  sem_registro: "status status--sem-registro",
};

export const STATUS_LEITURA: Record<StatusConformidade, string> = {
  ok: "Vence em mais de 90 dias.",
  programar: "Entre 90 e 31 dias. É hora de programar a liberação.",
  atencao: "Entre 30 e 15 dias. A programação está atrasada.",
  critico: "Menos de 15 dias. Risco real de parar equipe.",
  vencido: "ASO vencido. O colaborador não pode trabalhar.",
  sem_registro: "Nenhuma data de referência. Tratar com a mesma gravidade de vencido.",
};

/**
 * As duas etapas aposentadas (migration 0034) ficam só para rotular o histórico
 * antigo; nenhum item aberto está nelas.
 */
export const ETAPA_ROTULO: Record<Etapa | EtapaAposentada, string> = {
  previsto: "Definir data",
  data_solicitada: "Data solicitada (antigo)",
  data_proposta: "Aguardando QSMS",
  agendado: "Agendado",
  aguardando_documento: "Aguardando documento",
  concluido: "Finalizado",
  inapto_em_tratativa: "Inapto — em tratativa",
  tratativa_com_qsms: "Inapto — aguardando QSMS",
  cancelado: "Cancelado",
  // Aposentadas: só o histórico antigo usa.
  confirmando_supervisor: "Confirmando com supervisor",
  enviado_clinica: "Exame feito — falta o ASO",
};

/** O que se espera de quem está com o item na mão. */
export const ETAPA_ACAO: Record<Etapa, string> = {
  previsto: "Combinar com o supervisor (por fora) a data em que o colaborador pode ser liberado e enviá-la ao QSMS",
  data_solicitada: "Etapa antiga: enviar ao QSMS a data combinada com o supervisor",
  data_proposta: "Esperar o QSMS responder se pode naquele dia; cobrar se passar de 3 dias úteis. Se ele sugerir outra data, o item volta para Definir data",
  agendado: "Garantir o comparecimento e, depois do exame, registrar o resultado com o ASO",
  aguardando_documento: "Anexar o ASO e concluir (itens antigos)",
  concluido: "Nada — ciclo encerrado",
  inapto_em_tratativa: "Resolver a tratativa clínica e enviá-la ao QSMS. O colaborador segue bloqueado",
  tratativa_com_qsms: "Esperar o QSMS avaliar a tratativa; registrar o resultado ou o que ele pediu a mais",
  cancelado: "Nada — item cancelado",
};

/**
 * Os cinco desfechos (plano, seção 6.3).
 *
 * Quatro deles NÃO fecham o ciclo. Ir à clínica não é conformidade; só o
 * documento com resultado apto reinicia o relógio de 12 meses.
 */
export const DESFECHO_ROTULO: Record<Desfecho, string> = {
  fez_apto: "Fez e apto",
  fez_inapto: "Fez e inapto",
  faltou: "Faltou",
  incompleto: "Foi mas não fez tudo",
  retorno_necessario: "Fez, deu alteração e precisa de retorno",
};

export const DESFECHO_CONSEQUENCIA: Record<Desfecho, string> = {
  fez_apto: "Conclui o item na hora, com o ASO anexado. É o único desfecho que fecha o ciclo.",
  fez_inapto: "Trava o processo. O colaborador permanece bloqueado até resolução explícita.",
  faltou: "Volta para Definir data.",
  incompleto: "Volta para Definir data.",
  retorno_necessario: "Volta para Definir data.",
};

export const SITUACAO_ROTULO: Record<Situacao, string> = {
  trabalhando: "Trabalhando",
  ferias: "Férias",
  auxilio_doenca: "Auxílio doença",
  atestado: "Atestado",
  afastamento: "Afastamento",
  outro: "Outra situação",
};

export const TIPO_AUSENCIA_ROTULO: Record<string, string> = {
  ferias: "férias",
  atestado: "atestado",
  afastamento: "afastamento",
};

export const RESULTADO_ROTULO: Record<string, string> = {
  apto: "Apto",
  apto_com_restricao: "Apto com restrição",
  inapto: "Inapto",
};

/**
 * O "Tipo de exame" do ASO (coluna `eventos_requisito.tipo_exame`, migration 0033).
 * Só o retorno ao trabalho fica fora do ciclo: ele NÃO substitui o periódico
 * (regra de Matheus, 09/12/2026, vale também para a AVP). O admissional conta
 * como início do ciclo, igual ao periódico.
 *
 * Chamado de "motivo" aqui porque `TipoExame` (lib/conferencia-aso) já é ASO × AVP.
 */
export type MotivoExame = "periodico" | "admissional" | "retorno";

export const MOTIVOS_EXAME: { valor: MotivoExame; rotulo: string }[] = [
  { valor: "periodico", rotulo: "Periódico" },
  { valor: "admissional", rotulo: "Admissional" },
  { valor: "retorno", rotulo: "Retorno ao trabalho" },
];

export const MOTIVO_EXAME_ROTULO: Record<MotivoExame, string> = {
  periodico: "Periódico",
  admissional: "Admissional",
  retorno: "Retorno ao trabalho",
};

export function ehMotivoExame(valor: unknown): valor is MotivoExame {
  return valor === "periodico" || valor === "admissional" || valor === "retorno";
}

/** Ordem de gravidade. Guia o padrão de ordenação dos dois painéis. */
export const ORDEM_STATUS: StatusConformidade[] = [
  "sem_registro",
  "vencido",
  "critico",
  "atencao",
  "programar",
  "ok",
];

// ---------------------------------------------------------------------------
// Datas
//
// Todas as datas vêm do Postgres como 'YYYY-MM-DD'. Passar isso por
// `new Date()` interpreta como UTC e, no fuso do Brasil, exibe o dia anterior.
// Por isso a formatação é feita sobre a string.
// ---------------------------------------------------------------------------

export function formatarData(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [ano, mes, dia] = iso.slice(0, 10).split("-");
  if (!ano || !mes || !dia) return "—";
  return `${dia}/${mes}/${ano}`;
}

/** dd/mm de uma data ISO ('YYYY-MM-DD' ou timestamp). */
export function formatarDiaMes(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [, mes, dia] = iso.slice(0, 10).split("-");
  if (!mes || !dia) return "—";
  return `${dia}/${mes}`;
}

/**
 * dd/mm/aaaa de um timestamp (timestamptz) no dia civil de Brasília. `formatarData`
 * fatia a string em UTC, o que adianta o dia para quem grava depois das 21h.
 */
export function formatarDataFuso(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });
}

export function formatarHora(hora: string | null | undefined): string {
  if (!hora) return "—";
  return hora.slice(0, 5);
}

export function formatarDataHora(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Data de hoje no fuso de Governador Valadares, em ISO. Espelha public.hoje(). */
export function hojeIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Requisitos que o formulário "Lançar exame anterior" aceita: o ASO periódico e
 * a avaliação psicossocial (AVP). Os demais (treinamentos) não têm esse fluxo.
 */
export function ehExameLancavel(nome: string): boolean {
  return nome === "ASO Periódico" || nome.includes("(AVP)");
}

export function diasParaTexto(dias: number | null): string {
  if (dias === null || dias === undefined) return "sem data";
  if (dias < 0) return `venceu há ${Math.abs(dias)} ${Math.abs(dias) === 1 ? "dia" : "dias"}`;
  if (dias === 0) return "vence hoje";
  return `${dias} ${dias === 1 ? "dia" : "dias"}`;
}

/**
 * Texto curto do semáforo: "Crítico · 12d".
 *
 * Sem dias — os cards de contagem do painel, que rotulam um grupo e não um
 * colaborador — o selo é só o rótulo. "Crítico · —d" sugere um prazo que não
 * existe naquele contexto.
 */
export function rotuloStatus(status: StatusConformidade, dias: number | null): string {
  if (dias === null || status === "sem_registro") return STATUS_ROTULO[status];
  if (status === "vencido") return `${STATUS_ROTULO.vencido} · ${Math.abs(dias)}d`;
  return `${STATUS_ROTULO[status]} · ${dias}d`;
}

/**
 * Aviso de janela útil (plano, seção 7).
 *
 * "Vence em 40 dias" é uma meia-verdade se o colaborador entra de férias em 25.
 * O supervisor precisa ver o prazo real, não o do calendário.
 */
export function avisoJanelaUtil(item: {
  dias_restantes: number | null;
  dias_janela_util: number | null;
  proxima_ausencia_inicio: string | null;
  proxima_ausencia_fim: string | null;
  proxima_ausencia_tipo: string | null;
  conflito_bloqueante: boolean;
}): string | null {
  if (!item.proxima_ausencia_inicio) return null;

  const tipo = TIPO_AUSENCIA_ROTULO[item.proxima_ausencia_tipo ?? ""] ?? "ausência";

  if (item.conflito_bloqueante) {
    const retorno = item.proxima_ausencia_fim
      ? `retorna em ${formatarData(item.proxima_ausencia_fim)}`
      : "sem data de retorno";
    return `Conflito: em ${tipo} (${retorno}) durante todo o prazo restante. Não há janela para o exame — escalar para o QSMS.`;
  }

  const { dias_restantes: total, dias_janela_util: util } = item;
  if (total === null || util === null || util >= total) return null;

  return `Vence em ${total} ${total === 1 ? "dia" : "dias"}, mas entra em ${tipo} em ${formatarData(
    item.proxima_ausencia_inicio
  )} — janela útil de ${Math.max(0, util)} ${util === 1 ? "dia" : "dias"}.`;
}

/**
 * Coluna "Faltam" do Radar: dias até o vencimento, em número curto.
 *
 * `dias_restantes` chega negativo para vencido (vencimento − hoje); o texto
 * mostra "-31d" nos dois sinais para não depender de quem chamou. Sem dias,
 * traço. `vencido` liga o vermelho de conformidade na célula.
 */
export function textoFaltam(
  status: StatusConformidade,
  dias: number | null
): { texto: string; vencido: boolean } {
  if (dias === null || dias === undefined) return { texto: "—", vencido: false };
  if (status === "vencido") return { texto: `-${Math.abs(dias)}d`, vencido: true };
  return { texto: `${dias}d`, vencido: false };
}

/**
 * Coluna "Agendado para" da aba Agendado do Radar: quantos dias faltam até o
 * exame marcado. As duas datas são strings ISO (sem fuso), então a conta é
 * feita em UTC sobre o dia civil — nada de `new Date()` local deslocando um dia.
 *
 * `amanha` acende a linha em vermelho (pedido de Matheus, 18/11/2026): é o
 * aviso para o supervisor mandar o colaborador à clínica no dia seguinte.
 */
export function prazoAgendamento(
  dataAgendada: string | null | undefined,
  hoje: string = hojeIso()
): { texto: string; dias: number | null; amanha: boolean } {
  if (!dataAgendada) return { texto: "sem data", dias: null, amanha: false };
  const dia = (iso: string) => {
    const [a, m, d] = iso.slice(0, 10).split("-").map(Number);
    return Date.UTC(a, m - 1, d);
  };
  const dias = Math.round((dia(dataAgendada) - dia(hoje)) / 86_400_000);
  if (Number.isNaN(dias)) return { texto: "sem data", dias: null, amanha: false };
  if (dias === 0) return { texto: "Hoje", dias, amanha: false };
  if (dias === 1) return { texto: "Amanhã", dias, amanha: true };
  if (dias < 0) {
    const n = Math.abs(dias);
    return { texto: `Passou há ${n} ${n === 1 ? "dia" : "dias"}`, dias, amanha: false };
  }
  return { texto: `Faltam ${dias} dias`, dias, amanha: false };
}

/**
 * Alerta "Exame feito? Falta o ASO": item `agendado` cuja data já passou. Devolve
 * os dias desde o exame; fora desse caso, `null`. Conta em UTC sobre o dia civil.
 */
export function exameFeitoSemAso(
  etapa: Etapa,
  dataAgendada: string | null | undefined,
  hoje: string = hojeIso()
): { dias: number } | null {
  if (etapa !== "agendado" || !dataAgendada) return null;
  const dia = (iso: string) => {
    const [a, m, d] = iso.slice(0, 10).split("-").map(Number);
    return Date.UTC(a, m - 1, d);
  };
  const dias = Math.round((dia(hoje) - dia(dataAgendada)) / 86_400_000);
  if (Number.isNaN(dias) || dias < 1) return null;
  return { dias };
}

/** Coluna "Parado há" do Radar: "hoje", "1 dia", "n dias". */
export function diasParadosTexto(dias: number): string {
  if (dias <= 0) return "hoje";
  return `${dias} ${dias === 1 ? "dia" : "dias"}`;
}

/**
 * A etapa está na mão de quem olha? Desde a 0028 todo item aberto é do
 * operador (`dono = "operador"`) e supervisor, QSMS e admin operam igual. É o
 * que acende a etiqueta do responsável e o botão cheio na linha do Radar.
 */
export function ehVezDe(papel: string, dono: Dono): boolean {
  const operador = papel === "supervisor" || papel === "qsms" || papel === "admin";
  return operador && dono === "operador";
}
