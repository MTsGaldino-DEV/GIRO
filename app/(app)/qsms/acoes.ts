"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { criarClienteServidor } from "@/lib/supabase/server";
import { exigirOperador } from "@/lib/perfil";
import { ETAPA_ROTULO, formatarData, hojeIso } from "@/lib/dominio";
import { BUCKET_ASOS, enviarDocumentoAso } from "@/lib/storage";
import { buscarDestinoQsms } from "@/lib/configuracoes";
import { irmaoDoEnvio, ITENS_NO_ENVIO, type ItemEnvio } from "@/lib/acompanhamento";
import {
  emailDataQsms,
  emailTratativaQsms,
  prepararEmail,
  type DadosColaboradorEmail,
  type EmailPronto,
  type Mensagem,
} from "@/lib/email-qsms";

/** `email` vem nas ações que terminam com uma mensagem ao QSMS para o operador enviar. */
export type Acao = { ok: true; mensagem: string; email?: EmailPronto } | { ok: false; erro: string };

export type ResultadoGeracao =
  | { ok: true; criados: number; sem_registro: number; a_vencer: number }
  | { ok: false; erro: string };

function revalidarPaineis(itemId?: string) {
  revalidatePath("/radar");
  if (itemId) {
    revalidatePath(`/qsms/item/${itemId}`);
    revalidatePath(`/supervisor/item/${itemId}`);
  }
}

/**
 * As mensagens do Postgres saem legíveis (as RPCs usam `raise exception` com
 * texto em português), mas erros de infraestrutura não. Traduzir o que dá e
 * não expor stack para o usuário final.
 */
function mensagemDeErro(mensagem: string): string {
  if (mensagem.includes("insufficient_privilege") || mensagem.includes("privilege")) {
    return "Você não tem permissão para esta ação.";
  }
  if (mensagem.includes("uq_item_aberto")) {
    return "Já existe um ciclo aberto para este colaborador.";
  }
  return mensagem;
}

// ---------------------------------------------------------------------------

export async function gerarItens(
  _anterior?: ResultadoGeracao | null,
  _formData?: FormData
): Promise<ResultadoGeracao> {
  await exigirOperador();

  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("fn_gerar_itens_pendentes");

  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis();
  const linha = data?.[0] ?? { criados: 0, sem_registro: 0, a_vencer: 0 };
  return {
    ok: true,
    criados: Number(linha.criados ?? 0),
    sem_registro: Number(linha.sem_registro ?? 0),
    a_vencer: Number(linha.a_vencer ?? 0),
  };
}

// ---------------------------------------------------------------------------

const esquemaAgendar = z.object({
  item_id: z.string().uuid(),
  clinica_id: z.string().uuid().optional(),
  clinica: z.string().trim().optional(),
  endereco: z.string().trim().optional(),
  medico: z.string().trim().optional(),
  data_agendada: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data do exame.")
    .refine((d) => d >= hojeIso(), "A data do exame não pode estar no passado."),
  hora_agendada: z.string().regex(/^\d{2}:\d{2}$/, "Informe a hora do exame."),
  psicossocial: z.boolean().optional(),
  observacao: z.string().trim().optional(),
});

export async function agendarItem(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaAgendar.safeParse({
    item_id: formData.get("item_id"),
    clinica_id: formData.get("clinica_id") || undefined,
    clinica: formData.get("clinica") || undefined,
    endereco: formData.get("endereco") || undefined,
    medico: formData.get("medico") || undefined,
    data_agendada: formData.get("data_agendada"),
    hora_agendada: formData.get("hora_agendada"),
    psicossocial: formData.get("psicossocial") === "on",
    observacao: formData.get("observacao") || undefined,
  });

  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }

  // Clínica do cadastro ou nome digitado. O mapa de clínicas por polo ainda é
  // [PENDENTE], então o campo livre continua valendo.
  if (!analise.data.clinica_id && !analise.data.clinica) {
    return { ok: false, erro: "Informe a clínica." };
  }

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_agendar", {
    p_item_id: analise.data.item_id,
    p_clinica_id: analise.data.clinica_id ?? null,
    p_clinica: analise.data.clinica ?? null,
    p_endereco: analise.data.endereco ?? null,
    p_medico: analise.data.medico ?? null,
    p_data: analise.data.data_agendada,
    p_hora: analise.data.hora_agendada,
    p_psicossocial: analise.data.psicossocial ?? false,
    p_observacao: analise.data.observacao ?? null,
  });

  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis(analise.data.item_id);
  return {
    ok: true,
    mensagem: "Agendamento registrado. Agora informe clínica, horário e orientações ao supervisor.",
  };
}

// ---------------------------------------------------------------------------

const esquemaConcluir = z.object({
  item_id: z.string().uuid(),
  data_documento: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data do documento.")
    .refine((d) => d <= hojeIso(), "A data do documento não pode estar no futuro."),
  data_realizado: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  resultado: z.enum(["apto", "inapto", "apto_com_restricao"]),
  medico: z.string().trim().optional(),
  observacoes: z.string().trim().optional(),
});

/**
 * "Anexar ASO e concluir" (itens em `aguardando_documento`).
 *
 * Apto e apto com restrição fecham o ciclo, então exigem o arquivo do ASO:
 * sem isso, um item concluído mostraria a pessoa "Em dia" por 12 meses sem
 * documento nenhum (spec 2026-11-13-telas-e-fluxo, seção 2: "nenhuma
 * conformidade falsa"). Desde a migration 0021, fn_concluir_item também
 * recusa apto sem documento; a checagem aqui é a primeira barreira, com
 * mensagem amigável. Só inapto pode seguir sem arquivo: não fecha o ciclo.
 *
 * O caminho do documento é sempre o do upload feito aqui; um `documento_url`
 * vindo do formulário é ignorado, senão qualquer arquivo do bucket poderia ser
 * "anexado" a qualquer item.
 */
export async function concluirItem(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaConcluir.safeParse({
    item_id: formData.get("item_id"),
    data_documento: formData.get("data_documento"),
    data_realizado: formData.get("data_realizado") || "",
    resultado: formData.get("resultado"),
    medico: formData.get("medico") || undefined,
    observacoes: formData.get("observacoes") || undefined,
  });

  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const enviado = formData.get("documento");
  const arquivo = enviado instanceof File && enviado.size > 0 ? enviado : null;
  if (!arquivo && analise.data.resultado !== "inapto") {
    return { ok: false, erro: "Anexe o ASO (PDF, JPG ou PNG) para concluir com resultado apto." };
  }

  const supabase = await criarClienteServidor();

  // Upload antes de concluir: se o arquivo falhar, o item não muda de etapa.
  // O contrário deixaria um ASO concluído sem documento e sem como voltar atrás.
  let caminhoDocumento: string | null = null;

  if (arquivo) {
    const { data: item } = await supabase
      .from("itens_pendencia")
      .select("colaborador_id")
      .eq("id", analise.data.item_id)
      .maybeSingle();

    if (!item) return { ok: false, erro: "Item não encontrado." };

    const envio = await enviarDocumentoAso(supabase, item.colaborador_id, arquivo);
    if (!envio.ok) return { ok: false, erro: envio.erro };
    caminhoDocumento = envio.caminho;
  }

  const { error } = await supabase.rpc("fn_concluir_item", {
    p_item_id: analise.data.item_id,
    p_data_documento: analise.data.data_documento,
    p_resultado: analise.data.resultado,
    p_data_realizado: analise.data.data_realizado || null,
    p_medico: analise.data.medico ?? null,
    p_documento_url: caminhoDocumento,
    p_observacoes: analise.data.observacoes ?? null,
  });

  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis(analise.data.item_id);

  return {
    ok: true,
    mensagem:
      analise.data.resultado === "inapto"
        ? "Resultado registrado. O processo entrou em tratativa de inapto e fica travado até resolução explícita — o colaborador permanece bloqueado."
        : "Resultado registrado. O próximo ciclo foi aberto a partir da data de realização do exame.",
  };
}

// ---------------------------------------------------------------------------

const esquemaCemig = z.object({
  item_id: z.string().uuid(),
  data: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data da comunicação.")
    .refine((d) => d <= hojeIso(), "A data não pode estar no futuro."),
});

export async function registrarComunicacaoCemig(
  _anterior: Acao | null,
  formData: FormData
): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaCemig.safeParse({
    item_id: formData.get("item_id"),
    data: formData.get("data"),
  });
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_registrar_comunicacao_cemig", {
    p_item_id: analise.data.item_id,
    p_data: analise.data.data,
  });

  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis(analise.data.item_id);
  return { ok: true, mensagem: "Comunicação registrada." };
}

// ---------------------------------------------------------------------------
// Devolver ao supervisor quando a data proposta não serve para a clínica.
// ---------------------------------------------------------------------------

const esquemaDevolver = z.object({
  item_id: z.string().uuid(),
  motivo: z.string().trim().min(3, "Explique por que a data não serve."),
});

export async function devolverAoSupervisor(
  _anterior: Acao | null,
  formData: FormData
): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaDevolver.safeParse({
    item_id: formData.get("item_id"),
    motivo: formData.get("motivo"),
  });
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const supabase = await criarClienteServidor();

  // A transição data_proposta -> previsto é legal na máquina de estados; o
  // trigger grava o histórico com o motivo.
  const { error: erroObs } = await supabase.rpc("fn_devolver_ao_supervisor", {
    p_item_id: analise.data.item_id,
    p_motivo: analise.data.motivo,
  });

  if (erroObs) return { ok: false, erro: mensagemDeErro(erroObs.message) };

  revalidarPaineis(analise.data.item_id);
  return { ok: true, mensagem: "Item devolvido ao supervisor para propor outra data." };
}

// ---------------------------------------------------------------------------
// Fase 1 — passos 2 a 7 do plano de ação.
//
// Na Fase 1 o supervisor não tem login: o QSMS conduz o fluxo inteiro e
// registra as decisões dele. Quem pode fazer o quê é decidido nas RPCs, não
// aqui — estas funções só validam formato e traduzem a mensagem de erro.
// ---------------------------------------------------------------------------

const esquemaSolicitarData = z.object({
  item_id: z.string().uuid(),
  canal: z.enum(["e-mail", "WhatsApp", "telefone", "pessoalmente"]).optional(),
  observacao: z.string().trim().optional(),
});

export async function solicitarData(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaSolicitarData.safeParse({
    item_id: formData.get("item_id"),
    canal: formData.get("canal") || undefined,
    observacao: formData.get("observacao") || undefined,
  });
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_solicitar_data", {
    p_item_id: analise.data.item_id,
    p_canal: analise.data.canal ?? null,
    p_observacao: analise.data.observacao ?? null,
  });

  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis(analise.data.item_id);
  return { ok: true, mensagem: "Solicitação registrada. O item está com a supervisão." };
}

// ---------------------------------------------------------------------------

const esquemaDataSupervisor = z.object({
  item_id: z.string().uuid(),
  data: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data de liberação.")
    .refine((d) => d >= hojeIso(), "A data de liberação não pode estar no passado."),
  em_nome_de: z.string().trim().min(2, "Informe em nome de qual supervisor."),
  observacao: z.string().trim().optional(),
});

export async function registrarDataSupervisor(
  _anterior: Acao | null,
  formData: FormData
): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaDataSupervisor.safeParse({
    item_id: formData.get("item_id"),
    data: formData.get("data"),
    em_nome_de: formData.get("em_nome_de"),
    observacao: formData.get("observacao") || undefined,
  });
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_registrar_data_supervisor", {
    p_item_id: analise.data.item_id,
    p_data: analise.data.data,
    p_em_nome_de: analise.data.em_nome_de,
    p_observacao: analise.data.observacao ?? null,
  });

  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis(analise.data.item_id);
  return { ok: true, mensagem: "Data registrada em nome do supervisor. Agora é checar a clínica." };
}

// ---------------------------------------------------------------------------

const esquemaInformarDados = z.object({
  item_id: z.string().uuid(),
  em_nome_de: z.string().trim().optional(),
  observacao: z.string().trim().optional(),
});

export async function informarDados(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaInformarDados.safeParse({
    item_id: formData.get("item_id"),
    em_nome_de: formData.get("em_nome_de") || undefined,
    observacao: formData.get("observacao") || undefined,
  });
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_informar_dados", {
    p_item_id: analise.data.item_id,
    p_em_nome_de: analise.data.em_nome_de ?? null,
    p_observacao: analise.data.observacao ?? null,
  });

  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis(analise.data.item_id);
  return { ok: true, mensagem: "Registrado: a supervisão recebeu clínica, horário e orientações." };
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Registrar resultado (spec 2026-11-13-telas-e-fluxo, seção 8; migration 0018).
//
// Um passo só: o desfecho e, quando é "fez e apto", o ASO. Fez e apto conclui
// o item na hora e abre o próximo ciclo; os outros quatro não fecham o ciclo
// (ir à clínica não é conformidade) e não levam documento — fn_registrar_resultado
// os delega a fn_registrar_desfecho e ignoraria qualquer arquivo, então nada de
// documento é enviado para eles.
//
// Substitui a antiga `registrarDesfecho`, cujo "fez e apto" ainda levava o item
// para `aguardando_documento`, etapa que saiu do fluxo normal.
// ---------------------------------------------------------------------------

/** 'YYYY-MM-DD' que existe no calendário: o regex sozinho aceitaria 2026-02-31. */
function dataDeCalendario(iso: string): boolean {
  const [ano, mes, dia] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

const dataIso = (mensagem: string) =>
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, mensagem).refine(dataDeCalendario, mensagem);

const esquemaResultado = z.object({
  item_id: z.string().uuid(),
  desfecho: z.enum(["fez_apto", "fez_inapto", "faltou", "incompleto", "retorno_necessario"], {
    message: "Escolha o que aconteceu na clínica.",
  }),
  observacao: z.string().trim().optional(),
});

/** Só para "fez e apto". */
const esquemaAso = z.object({
  resultado: z.enum(["apto", "apto_com_restricao"], { message: "Escolha o resultado do ASO." }),
  data_documento: dataIso("Informe a data do documento.").refine(
    (d) => d <= hojeIso(),
    "A data do documento não pode estar no futuro."
  ),
  data_realizado: dataIso("Data de realização inválida.")
    .refine((d) => d <= hojeIso(), "A data de realização não pode estar no futuro.")
    .optional(),
  medico: z.string().trim().optional(),
});

const MENSAGEM_DESFECHO: Record<string, string> = {
  fez_apto: "Resultado registrado. O ASO foi anexado e o próximo ciclo foi aberto.",
  fez_inapto:
    "Desfecho registrado. O processo está travado em tratativa de inapto e o colaborador permanece bloqueado.",
  faltou: "Desfecho registrado. Volta para combinar nova data com o supervisor.",
  incompleto: "Desfecho registrado. Volta para combinar nova data com o supervisor.",
  retorno_necessario: "Desfecho registrado. Volta para combinar nova data com o supervisor.",
};

/**
 * Apaga o ASO recém-enviado quando o registro falhou — só com certeza de que
 * ele não ficou em uso. Arquivo órfão custa pouco; evidência apagada de um
 * item concluído, não.
 *
 * Duas condições, as duas obrigatórias:
 *   - `code` preenchido: o Postgres ou o PostgREST recusou a chamada, então a
 *     transação foi desfeita. Falha de rede ou tempo esgotado chegam sem
 *     `code`, e aí o banco pode ter concluído o item com este arquivo;
 *   - o item, relido, continua em `agendado` ou `enviado_clinica` (não concluiu).
 * Na dúvida (releitura falhou, qualquer exceção), não apaga.
 */
/**
 * O resultado sai do agendado (sem o antigo passo "Enviar à clínica", que saiu da
 * tela em 18/11/2026), de `enviado_clinica` (itens antigos) ou das tratativas de
 * inapto, onde só "fez e apto" vale (novo ASO apto, fn_registrar_resultado na 0028).
 */
const ETAPAS_DO_RESULTADO = ["agendado", "enviado_clinica", "inapto_em_tratativa", "tratativa_com_qsms"];

/** Nas tratativas de inapto os outros desfechos não valem. */
const ETAPAS_SO_FEZ_APTO = ["inapto_em_tratativa", "tratativa_com_qsms"];

async function removerSeNaoUsado(
  supabase: Awaited<ReturnType<typeof criarClienteServidor>>,
  itemId: string,
  caminho: string,
  codigoErro: string | undefined
) {
  if (!codigoErro) return;
  try {
    const { data, error } = await supabase
      .from("itens_pendencia")
      .select("etapa")
      .eq("id", itemId)
      .maybeSingle();
    if (error || !ETAPAS_DO_RESULTADO.includes(data?.etapa ?? "")) return;
    await supabase.storage.from(BUCKET_ASOS).remove([caminho]);
  } catch {
    // Fica o órfão; a mensagem de erro original continua sendo a devolvida.
  }
}

export async function registrarResultado(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const base = esquemaResultado.safeParse({
    item_id: formData.get("item_id"),
    desfecho: formData.get("desfecho"),
    observacao: formData.get("observacao") || undefined,
  });
  if (!base.success) {
    return { ok: false, erro: base.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const { item_id, desfecho, observacao } = base.data;
  const fezApto = desfecho === "fez_apto";

  // Os campos do ASO só são lidos em "fez e apto"; nos outros desfechos o que
  // vier no formulário é descartado aqui, antes de chegar ao banco.
  let aso: z.infer<typeof esquemaAso> | null = null;
  let arquivo: File | null = null;
  if (fezApto) {
    const analise = esquemaAso.safeParse({
      resultado: formData.get("resultado"),
      data_documento: formData.get("data_documento"),
      data_realizado: formData.get("data_realizado") || undefined,
      medico: formData.get("medico") || undefined,
    });
    if (!analise.success) {
      return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
    }
    aso = analise.data;

    const enviado = formData.get("documento");
    if (!(enviado instanceof File) || enviado.size === 0) {
      return { ok: false, erro: "Anexe o ASO (PDF, JPG ou PNG) para registrar “fez e apto”." };
    }
    arquivo = enviado;
  }

  const supabase = await criarClienteServidor();

  // Conferência da etapa antes de qualquer gravação. fn_registrar_resultado lê
  // o item sem trava de linha: dois envios simultâneos de "fez e apto" podiam
  // os dois passar e gravar dois eventos. O botão já fica desabilitado durante
  // o envio; isto barra o segundo clique que chegue depois do primeiro concluir
  // (o item já não está em `enviado_clinica`) antes de subir outro arquivo.
  const { data: item } = await supabase
    .from("itens_pendencia")
    .select("colaborador_id, etapa")
    .eq("id", item_id)
    .maybeSingle();

  if (!item) return { ok: false, erro: "Item não encontrado." };
  if (!ETAPAS_DO_RESULTADO.includes(item.etapa)) {
    return {
      ok: false,
      erro: "Este item já não está aguardando o resultado da clínica. Atualize a lista.",
    };
  }
  if (ETAPAS_SO_FEZ_APTO.includes(item.etapa) && !fezApto) {
    return {
      ok: false,
      erro: "Na tratativa do inapto só vale “Fez e apto”, com o novo ASO anexado.",
    };
  }

  // Upload antes de registrar, pela mesma razão de `concluirItem`: se o
  // arquivo falhar, o item não muda de etapa.
  let caminhoDocumento: string | null = null;
  if (arquivo) {
    const envio = await enviarDocumentoAso(supabase, item.colaborador_id, arquivo);
    if (!envio.ok) return { ok: false, erro: envio.erro };
    caminhoDocumento = envio.caminho;
  }

  // Vindo do agendado, grava antes o envio à clínica: fn_registrar_resultado só
  // aceita `enviado_clinica`, e o histórico continua mostrando os dois passos.
  if (item.etapa === "agendado") {
    const { error: erroEnvio } = await supabase.rpc("fn_enviar_clinica", {
      p_item_id: item_id,
      p_observacao: null,
    });
    if (erroEnvio) {
      if (caminhoDocumento) await removerSeNaoUsado(supabase, item_id, caminhoDocumento, erroEnvio.code);
      return { ok: false, erro: mensagemDeErro(erroEnvio.message) };
    }
  }

  const { error } = await supabase.rpc("fn_registrar_resultado", {
    p_item_id: item_id,
    p_desfecho: desfecho,
    p_data_documento: aso?.data_documento ?? null,
    p_data_realizado: aso?.data_realizado ?? null,
    p_resultado: aso?.resultado ?? null,
    // Vazio ou só espaços (já aparados pelo Zod) vira null, não texto vazio.
    p_medico: aso?.medico || null,
    p_documento_url: caminhoDocumento,
    p_observacoes: observacao || null,
  });

  if (error) {
    if (caminhoDocumento) await removerSeNaoUsado(supabase, item_id, caminhoDocumento, error.code);
    return { ok: false, erro: mensagemDeErro(error.message) };
  }

  revalidarPaineis(item_id);
  revalidatePath("/dashboard");
  return { ok: true, mensagem: MENSAGEM_DESFECHO[desfecho] };
}

// ---------------------------------------------------------------------------
// Saída da tratativa de inapto.
//
// [PENDENTE] O procedimento (tornar apto vs. dispensar) não foi definido com o
// QSMS, e o plano manda não inventar regra. O sistema não decide nada aqui: só
// encerra o item com o motivo registrado no histórico.
// ---------------------------------------------------------------------------

const esquemaInapto = z.object({
  item_id: z.string().uuid(),
  resolucao: z.string().trim().min(5, "Descreva como o caso foi resolvido."),
});

export async function encerrarInapto(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaInapto.safeParse({
    item_id: formData.get("item_id"),
    resolucao: formData.get("resolucao"),
  });
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_encerrar_inapto", {
    p_item_id: analise.data.item_id,
    p_resolucao: analise.data.resolucao,
  });

  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis(analise.data.item_id);
  return {
    ok: true,
    mensagem:
      "Tratativa encerrada. Se houve novo exame, gere um item novo; se foi dispensa, inative o colaborador no cadastro.",
  };
}

// ---------------------------------------------------------------------------

const esquemaCancelar = z.object({
  item_id: z.string().uuid(),
  motivo: z.string().trim().min(5, "Informe o motivo do cancelamento."),
});

export async function cancelarItem(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaCancelar.safeParse({
    item_id: formData.get("item_id"),
    motivo: formData.get("motivo"),
  });
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_cancelar_item", {
    p_item_id: analise.data.item_id,
    p_motivo: analise.data.motivo,
  });

  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis(analise.data.item_id);
  return { ok: true, mensagem: "Item cancelado." };
}

// ---------------------------------------------------------------------------
// Acompanhamento do agendamento com o QSMS (spec 2026-12-02-acompanhamento-sem-qsms,
// seções 6.2 e 6.3; RPCs da migration 0028).
//
// O GIRO só acompanha: quem fala com o QSMS é a pessoa, pelo e-mail pronto. A
// RPC grava primeiro; o e-mail só é montado se ela passou. Quem pode o quê e
// quais etapas valem é decidido no Postgres, aqui só se valida o formato. O
// lote tem de 1 a 2 itens (ASO e AVP do mesmo colaborador): a RPC trava as
// linhas e recusa o lote inteiro se um deles já mudou de etapa.
// ---------------------------------------------------------------------------

/** Texto livre que vai para o histórico e, às vezes, para o `mailto:` (limite do Outlook). */
const TEXTO_MAX = 1000;

const textoOpcional = z.string().trim().max(TEXTO_MAX, `Use até ${TEXTO_MAX} caracteres.`).optional();

const dataDeEnvio = dataIso("Informe a data.").refine(
  (d) => d >= hojeIso(),
  "A data não pode estar no passado."
);

function primeiroErro(erro: z.ZodError): string {
  return erro.issues[0]?.message ?? "Dados inválidos.";
}

/** O lote da ação: o item e, quando vale junto, o irmão (ASO e AVP). */
function lote(itemId: string, irmaoId?: string): string[] {
  return irmaoId && irmaoId !== itemId ? [itemId, irmaoId] : [itemId];
}

type Supabase = Awaited<ReturnType<typeof criarClienteServidor>>;

const COLUNAS_ENVIO =
  "item_id, colaborador_id, requisito, etapa, dias_restantes, data_liberacao_proposta, data_sugerida_qsms";

/**
 * Lê o item e o outro requisito aberto do colaborador para o formulário saber se
 * há um irmão ASO/AVP para incluir (ou que foi enviado junto).
 */
export async function carregarEnvio(
  itemId: string
): Promise<{ item: ItemEnvio; irmao: ItemEnvio | null } | { erro: string }> {
  await exigirOperador();

  const id = z.string().uuid().safeParse(itemId);
  if (!id.success) return { erro: "Item inválido." };

  const supabase = await criarClienteServidor();
  const { data: atual, error } = await supabase
    .from("vw_itens_abertos")
    .select(COLUNAS_ENVIO)
    .eq("item_id", id.data)
    .maybeSingle();
  if (error) return { erro: mensagemDeErro(error.message) };
  if (!atual) return { erro: "Item não encontrado." };

  const item = atual as ItemEnvio;
  const { data: candidatos, error: erroCandidatos } = await supabase
    .from("vw_itens_abertos")
    .select(COLUNAS_ENVIO)
    .eq("colaborador_id", item.colaborador_id)
    .in("requisito", Object.keys(ITENS_NO_ENVIO));
  if (erroCandidatos) return { erro: mensagemDeErro(erroCandidatos.message) };

  return { item, irmao: irmaoDoEnvio(item, (candidatos ?? []) as ItemEnvio[]) };
}

/**
 * Monta o e-mail do lote com os dados da view (sem CPF). `null` se a leitura
 * falhar, se `montar` devolver `null` ou se qualquer passo lançar: o registro já
 * foi gravado e a tela avisa que o e-mail não saiu pronto.
 */
async function emailDoLote(
  supabase: Supabase,
  ids: string[],
  montar: (c: DadosColaboradorEmail, exames: string[], dataEnviada: string | null) => Mensagem | null
): Promise<EmailPronto | null> {
  try {
    const { data, error } = await supabase
      .from("vw_itens_abertos")
      .select("nome, matricula, cargo, polo, local, requisito, data_liberacao_proposta")
      .in("item_id", ids);
    if (error || !data || data.length === 0) return null;

    const linhas = [...data].sort((a, b) => a.requisito.localeCompare(b.requisito, "pt-BR"));
    const primeira = linhas[0];
    const colaborador: DadosColaboradorEmail = {
      nome: primeira.nome,
      matricula: primeira.matricula,
      cargo: primeira.cargo,
      polo: primeira.polo,
      local: primeira.local,
    };
    const exames = linhas.map((l) => ITENS_NO_ENVIO[l.requisito] ?? l.requisito);

    const mensagem = montar(colaborador, exames, primeira.data_liberacao_proposta);
    if (!mensagem) return null;
    const destino = await buscarDestinoQsms(supabase);
    return prepararEmail(destino, mensagem);
  } catch {
    return null;
  }
}

const SEM_EMAIL =
  " Não foi possível montar o e-mail: avise o QSMS por fora ou use “Reenviar e-mail ao QSMS”.";

// ---------------------------------------------------------------------------

const esquemaEnviarData = z.object({
  item_id: z.string().uuid(),
  irmao_id: z.string().uuid().optional(),
  incluir_irmao: z.boolean(),
  data: dataDeEnvio,
  observacao: textoOpcional,
});

export async function enviarDataQsms(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaEnviarData.safeParse({
    item_id: formData.get("item_id"),
    irmao_id: formData.get("irmao_id") || undefined,
    incluir_irmao: formData.get("incluir_irmao") === "1",
    data: formData.get("data"),
    observacao: formData.get("observacao") || undefined,
  });
  if (!analise.success) return { ok: false, erro: primeiroErro(analise.error) };

  const { item_id, irmao_id, incluir_irmao, data, observacao } = analise.data;
  const ids = lote(item_id, incluir_irmao ? irmao_id : undefined);

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_enviar_data_qsms", {
    p_itens: ids,
    p_data: data,
    p_observacao: observacao || null,
  });
  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis(item_id);
  if (ids.length > 1) revalidarPaineis(ids[1]);

  const email = await emailDoLote(supabase, ids, (c, exames) => emailDataQsms(c, exames, data));
  const registro = `Data ${formatarData(data)} registrada como enviada ao QSMS.`;
  return email
    ? { ok: true, mensagem: `${registro} O e-mail está pronto para enviar.`, email }
    : { ok: true, mensagem: registro + SEM_EMAIL };
}

// ---------------------------------------------------------------------------

const esquemaRespostaQsms = z.object({
  item_id: z.string().uuid(),
  irmao_id: z.string().uuid().optional(),
  resposta: z.enum(["aceitou", "sugeriu", "sem_data"], { message: "Escolha o que o QSMS respondeu." }),
  data_sugerida: dataIso("Informe a data que o QSMS sugeriu.").optional(),
  hora: z.string().regex(/^\d{2}:\d{2}$/, "Hora inválida.").optional(),
  clinica_id: z.string().uuid().optional(),
  clinica: z.string().trim().max(200, "Use até 200 caracteres na clínica.").optional(),
  observacao: textoOpcional,
});

const MENSAGEM_RESPOSTA: Record<"aceitou" | "sem_data", string> = {
  aceitou: "QSMS aceitou a data. Agendado.",
  sem_data: "QSMS não tem data. Volta para combinar nova data com o supervisor.",
};

export async function registrarRespostaQsms(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaRespostaQsms.safeParse({
    item_id: formData.get("item_id"),
    irmao_id: formData.get("irmao_id") || undefined,
    resposta: formData.get("resposta"),
    data_sugerida: formData.get("data_sugerida") || undefined,
    hora: formData.get("hora") || undefined,
    clinica_id: formData.get("clinica_id") || undefined,
    clinica: formData.get("clinica") || undefined,
    observacao: formData.get("observacao") || undefined,
  });
  if (!analise.success) return { ok: false, erro: primeiroErro(analise.error) };

  const d = analise.data;
  if (d.resposta === "sugeriu") {
    if (!d.data_sugerida) return { ok: false, erro: "Informe a data que o QSMS sugeriu." };
    if (d.data_sugerida < hojeIso()) {
      return { ok: false, erro: "A data sugerida não pode estar no passado." };
    }
  }

  // Hora e clínica só valem quando o QSMS aceitou; nas outras respostas o que
  // vier no formulário é descartado antes de chegar ao banco.
  const aceitou = d.resposta === "aceitou";
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_registrar_resposta_qsms", {
    p_itens: lote(d.item_id, d.irmao_id),
    p_resposta: d.resposta,
    p_data_sugerida: d.resposta === "sugeriu" ? (d.data_sugerida ?? null) : null,
    p_hora: aceitou ? (d.hora ?? null) : null,
    p_clinica_id: aceitou ? (d.clinica_id ?? null) : null,
    p_clinica: aceitou ? (d.clinica || null) : null,
    p_observacao: d.observacao || null,
  });
  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis(d.item_id);
  if (d.irmao_id) revalidarPaineis(d.irmao_id);

  if (d.resposta === "sugeriu") {
    return {
      ok: true,
      mensagem: `QSMS sugeriu ${formatarData(d.data_sugerida)}. Agora confirme com o supervisor.`,
    };
  }
  return { ok: true, mensagem: MENSAGEM_RESPOSTA[d.resposta] };
}

// ---------------------------------------------------------------------------

const esquemaRespostaSupervisor = z.object({
  item_id: z.string().uuid(),
  irmao_id: z.string().uuid().optional(),
  aceitou: z.enum(["1", "0"], { message: "Diga se o supervisor aceitou a data." }),
  nova_data: dataDeEnvio.optional(),
  observacao: textoOpcional,
});

export async function registrarRespostaSupervisor(
  _anterior: Acao | null,
  formData: FormData
): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaRespostaSupervisor.safeParse({
    item_id: formData.get("item_id"),
    irmao_id: formData.get("irmao_id") || undefined,
    aceitou: formData.get("aceitou"),
    nova_data: formData.get("nova_data") || undefined,
    observacao: formData.get("observacao") || undefined,
  });
  if (!analise.success) return { ok: false, erro: primeiroErro(analise.error) };

  const { item_id, irmao_id, aceitou, nova_data, observacao } = analise.data;
  const ids = lote(item_id, irmao_id);
  const supabase = await criarClienteServidor();

  if (aceitou === "1") {
    const { error } = await supabase.rpc("fn_supervisor_aceitou", {
      p_itens: ids,
      p_observacao: observacao || null,
    });
    if (error) return { ok: false, erro: mensagemDeErro(error.message) };

    ids.forEach((id) => revalidarPaineis(id));
    return { ok: true, mensagem: "Supervisor aceitou. Agendado na data sugerida pelo QSMS." };
  }

  // Recusou: nova data ao QSMS, com o e-mail pronto.
  if (!nova_data) return { ok: false, erro: "Informe a nova data para enviar ao QSMS." };

  const { error } = await supabase.rpc("fn_enviar_data_qsms", {
    p_itens: ids,
    p_data: nova_data,
    p_observacao: observacao || null,
  });
  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  ids.forEach((id) => revalidarPaineis(id));

  const email = await emailDoLote(supabase, ids, (c, exames) => emailDataQsms(c, exames, nova_data));
  const registro = `Supervisor recusou. Nova data ${formatarData(nova_data)} registrada como enviada ao QSMS.`;
  return email
    ? { ok: true, mensagem: `${registro} O e-mail está pronto para enviar.`, email }
    : { ok: true, mensagem: registro + SEM_EMAIL };
}

// ---------------------------------------------------------------------------

const esquemaReenviar = z.object({
  item_id: z.string().uuid(),
  irmao_id: z.string().uuid().optional(),
});

export async function reenviarEmailQsms(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaReenviar.safeParse({
    item_id: formData.get("item_id"),
    irmao_id: formData.get("irmao_id") || undefined,
  });
  if (!analise.success) return { ok: false, erro: primeiroErro(analise.error) };

  const ids = lote(analise.data.item_id, analise.data.irmao_id);
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_reenviar_email_qsms", { p_itens: ids });
  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  ids.forEach((id) => revalidarPaineis(id));

  // A data é a que já está no item (o reenvio não muda nada além do histórico).
  // Sem data enviada não se inventa uma: o e-mail não é montado.
  const email = await emailDoLote(supabase, ids, (c, exames, enviada) =>
    enviada ? emailDataQsms(c, exames, enviada) : null
  );
  return email
    ? { ok: true, mensagem: "Reenvio anotado no histórico. O e-mail está pronto para enviar.", email }
    : {
        ok: true,
        mensagem:
          "Reenvio anotado no histórico. Não foi possível montar o e-mail (sem data enviada ao QSMS ou falha na leitura): avise o QSMS por fora.",
      };
}

// ---------------------------------------------------------------------------

const esquemaAndamento = z.object({
  item_id: z.string().uuid(),
  texto: z.string().trim().min(3, "Escreva pelo menos 3 caracteres.").max(TEXTO_MAX, `Use até ${TEXTO_MAX} caracteres.`),
});

export async function registrarAndamento(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaAndamento.safeParse({
    item_id: formData.get("item_id"),
    texto: formData.get("texto"),
  });
  if (!analise.success) return { ok: false, erro: primeiroErro(analise.error) };

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_anotar_item", {
    p_item_id: analise.data.item_id,
    p_texto: analise.data.texto,
  });
  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis(analise.data.item_id);
  return { ok: true, mensagem: "Andamento registrado no histórico." };
}

// ---------------------------------------------------------------------------

const esquemaTratativa = z.object({
  item_id: z.string().uuid(),
  texto: z
    .string()
    .trim()
    .min(3, "Descreva o que foi resolvido na tratativa.")
    .max(TEXTO_MAX, `Use até ${TEXTO_MAX} caracteres.`),
});

export async function enviarTratativaQsms(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaTratativa.safeParse({
    item_id: formData.get("item_id"),
    texto: formData.get("texto"),
  });
  if (!analise.success) return { ok: false, erro: primeiroErro(analise.error) };

  const { item_id, texto } = analise.data;
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_enviar_tratativa_qsms", {
    p_item_id: item_id,
    p_texto: texto,
  });
  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis(item_id);

  const email = await emailDoLote(supabase, [item_id], (c) => emailTratativaQsms(c, texto));
  return email
    ? { ok: true, mensagem: "Tratativa registrada. O e-mail está pronto para enviar.", email }
    : { ok: true, mensagem: "Tratativa registrada." + SEM_EMAIL };
}

const esquemaTratativaDevolvida = z.object({
  item_id: z.string().uuid(),
  texto: textoOpcional,
});

export async function tratativaDevolvida(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaTratativaDevolvida.safeParse({
    item_id: formData.get("item_id"),
    texto: formData.get("texto") || undefined,
  });
  if (!analise.success) return { ok: false, erro: primeiroErro(analise.error) };

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_tratativa_devolvida", {
    p_item_id: analise.data.item_id,
    p_texto: analise.data.texto || null,
  });
  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis(analise.data.item_id);
  return { ok: true, mensagem: "O QSMS pediu mais. O item voltou para “Inapto — em tratativa”." };
}

// ---------------------------------------------------------------------------

const esquemaMover = z.object({
  item_id: z.string().uuid(),
  etapa: z.enum(
    ["previsto", "data_proposta", "confirmando_supervisor", "agendado", "enviado_clinica", "inapto_em_tratativa", "tratativa_com_qsms"],
    { message: "Escolha para qual etapa mover." }
  ),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data.").optional(),
  observacao: textoOpcional,
});

/** "Mover" do Radar: muda a etapa pulando passos, sem e-mail (migration 0032). */
export async function moverEtapa(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaMover.safeParse({
    item_id: formData.get("item_id"),
    etapa: formData.get("etapa"),
    data: formData.get("data") || undefined,
    observacao: formData.get("observacao") || undefined,
  });
  if (!analise.success) return { ok: false, erro: primeiroErro(analise.error) };

  const { item_id, etapa, data, observacao } = analise.data;
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_mover_etapa", {
    p_item_id: item_id,
    p_etapa: etapa,
    p_data: data ?? null,
    p_observacao: observacao || null,
  });
  if (error) return { ok: false, erro: mensagemDeErro(error.message) };

  revalidarPaineis(item_id);
  return { ok: true, mensagem: `Item movido para “${ETAPA_ROTULO[etapa]}”.` };
}
