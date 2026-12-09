"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { criarClienteServidor } from "@/lib/supabase/server";
import { exigirAdmin, exigirOperador } from "@/lib/perfil";
import { ehMotivoExame, hojeIso, MOTIVO_EXAME_ROTULO, type MotivoExame } from "@/lib/dominio";
import { BUCKET_ASOS, enviarDocumentoAso } from "@/lib/storage";

export type Acao = { ok: true; mensagem: string } | { ok: false; erro: string };

/** As duas datas de um exame que se corrigem com o lápis, e como cada uma aparece na trilha. */
const CAMPOS = {
  data_documento: "data do documento",
  data_realizado: "data de realização",
} as const;

const esquema = z.object({
  evento_id: z.string().uuid("Exame inválido."),
  campo: z.enum(["data_documento", "data_realizado"], { message: "Campo inválido." }),
  valor: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data.")
    .refine((d) => d <= hojeIso(), "A data não pode estar no futuro."),
  origem: z.string().default("Perfil do Colaborador"),
});

/**
 * Corrige uma data de um exame já registrado.
 *
 * Existe para consertar o que veio errado da carga inicial (datas lidas à mão
 * nos documentos das pastas) sem apagar e relançar o evento — apagar perderia
 * o vínculo com o item que o concluiu. Qualquer operador (admin, QSMS ou
 * supervisor) pode corrigir; a correção fica na trilha, com o valor anterior.
 *
 * O vencimento é derivado do último exame apto (vw_status_colaborador), então
 * a correção já move o semáforo. O que não se move sozinho é o item aberto,
 * que guarda o vencimento em coluna: ele é reposicionado aqui, como faz
 * `fn_registrar_aso_retroativo`. Se a data nova puser o vencimento dentro da
 * janela de 90 dias, `fn_gerar_itens_pendentes` abre o item agora em vez de
 * esperar o cron da madrugada.
 */
export async function corrigirDataExame(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquema.safeParse({
    evento_id: formData.get("evento_id"),
    campo: formData.get("campo"),
    valor: formData.get("valor") ?? "",
    origem: formData.get("origem") ?? undefined,
  });
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const { evento_id, campo, valor, origem } = analise.data;

  const supabase = await criarClienteServidor();

  const { data: evento } = await supabase
    .from("eventos_requisito")
    .select(
      "colaborador_id, tipo_requisito_id, data_documento, data_realizado, resultado, geset_lancado_em, tipos_requisito(nome)"
    )
    .eq("id", evento_id)
    .maybeSingle();
  if (!evento) return { ok: false, erro: "Exame não encontrado." };

  const anterior = (evento as Record<string, unknown>)[campo] as string | null;
  if (anterior === valor) return { ok: true, mensagem: "Nada mudou." };

  const { error } = await supabase
    .from("eventos_requisito")
    .update({ [campo]: valor })
    .eq("id", evento_id);
  if (error) return { ok: false, erro: error.message };

  // Data mudou num exame já lançado no GESET: o lançamento foi feito com a data
  // antiga, então a marca cai e o exame volta para a fila de conferência do
  // QSMS. Sem isso, empurrar a data para frente transformava "vencido" em "Em
  // dia" sem ninguém conferir. fn_marcar_geset audita a desmarcação. Se ela
  // falhar, a correção da data continua valendo (já foi gravada) e a mensagem
  // avisa que a marca ficou.
  let gesetDesmarcado = false;
  let gesetFalhou = false;
  if (evento.geset_lancado_em && evento.resultado !== "inapto") {
    const { error: erroGeset } = await supabase.rpc("fn_marcar_geset", {
      p_evento_id: evento_id,
      p_lancado: false,
    });
    if (erroGeset) gesetFalhou = true;
    else gesetDesmarcado = true;
  }

  const { data: status } = await supabase
    .from("vw_status_colaborador")
    .select("data_vencimento")
    .eq("colaborador_id", evento.colaborador_id)
    .eq("tipo_requisito_id", evento.tipo_requisito_id)
    .maybeSingle();

  if (status?.data_vencimento) {
    await supabase
      .from("itens_pendencia")
      .update({ data_vencimento: status.data_vencimento })
      .eq("colaborador_id", evento.colaborador_id)
      .eq("tipo_requisito_id", evento.tipo_requisito_id)
      .not("etapa", "in", "(concluido,cancelado)");
  }
  await supabase.rpc("fn_gerar_itens_pendentes");

  const requisito = (evento.tipos_requisito as unknown as { nome: string } | null)?.nome ?? "exame";
  try {
    await supabase.rpc("fn_registrar_auditoria", {
      p_colaborador_id: evento.colaborador_id,
      p_acao: "alterou",
      p_entidade: "colaborador",
      p_entidade_id: evento.colaborador_id,
      p_campo: `${CAMPOS[campo]} (${requisito})`,
      p_valor_anterior: anterior,
      p_valor_novo: valor,
      p_origem: origem,
    });
  } catch {
    // Mesma escolha de salvarCampo: auditoria perdida não desfaz a correção.
  }

  revalidatePath(`/qsms/colaborador/${evento.colaborador_id}`, "layout");
  revalidatePath("/radar");
  revalidatePath("/dashboard");
  if (gesetDesmarcado) return { ok: true, mensagem: "Data corrigida. Voltou para a fila do GESET." };
  if (gesetFalhou) {
    return {
      ok: true,
      mensagem:
        "Data corrigida, mas o exame continua marcado como lançado no GESET. Avise o QSMS para conferir.",
    };
  }
  return { ok: true, mensagem: "Data corrigida." };
}

/**
 * Exclui um exame lançado errado (duplicado, de outra pessoa). Só o admin.
 *
 * A regra toda está em fn_excluir_exame (0031): apaga, recalcula o vencimento do
 * item aberto, grava a trilha e diz se o arquivo ficou sem uso. O arquivo sai
 * depois da linha: órfão no bucket é inofensivo, exame sem o ASO não é.
 */
export async function excluirExame(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirAdmin();

  const id = z.string().uuid().safeParse(formData.get("id"));
  if (!id.success) return { ok: false, erro: "Exame inválido." };

  const supabase = await criarClienteServidor();
  const { data: caminho, error } = await supabase.rpc("fn_excluir_exame", { p_evento_id: id.data });
  if (error) return { ok: false, erro: error.message };

  if (caminho) await supabase.storage.from(BUCKET_ASOS).remove([caminho as string]);
  await supabase.rpc("fn_gerar_itens_pendentes");

  revalidatePath("/qsms/colaborador", "layout");
  revalidatePath("/colaboradores");
  revalidatePath("/radar");
  revalidatePath("/dashboard");
  return { ok: true, mensagem: "Exame excluído." };
}

const esquemaRetroativo = z.object({
  colaborador_id: z.string().uuid("Colaborador inválido."),
  tipo_requisito_id: z.string().uuid("Requisito inválido."),
  data_documento: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data no formato dd/mm/aaaa.")
    .refine((d) => d <= hojeIso(), "A data do ASO não pode estar no futuro.")
    // Um ASO de 2015 quase certamente é erro de digitação no ano.
    .refine((d) => d >= "2000-01-01", "Data anterior a 2000 — confira o ano."),
  estimado: z.boolean().optional(),
  observacoes: z.string().trim().max(500, "A observação passa de 500 caracteres.").optional(),
  // Retorno ao trabalho não reinicia o ciclo do periódico (0033).
  tipo_exame: z.string().refine(ehMotivoExame, "Escolha se o exame é periódico, admissional ou de retorno ao trabalho."),
});

/**
 * Apaga o ASO recém-enviado quando o lançamento falhou, só com certeza de que
 * nenhum evento ficou com ele. Mesmo critério de `removerSeNaoUsado` em
 * qsms/acoes.ts: arquivo órfão custa pouco; evidência apagada, não.
 *
 *   - `code` preenchido: o banco recusou, a transação foi desfeita. Falha de
 *     rede ou tempo esgotado chegam sem `code`, e aí o evento pode existir;
 *   - nenhum evento aponta para o arquivo (releitura sem erro).
 * Na dúvida, não apaga.
 */
async function removerRetroativoNaoUsado(
  supabase: Awaited<ReturnType<typeof criarClienteServidor>>,
  caminho: string,
  codigoErro: string | undefined
) {
  if (!codigoErro) return;
  try {
    const { count, error } = await supabase
      .from("eventos_requisito")
      .select("id", { count: "exact", head: true })
      .eq("documento_url", caminho);
    if (error || count !== 0) return;
    await supabase.storage.from(BUCKET_ASOS).remove([caminho]);
  } catch {
    // Fica o órfão; a mensagem de erro original continua sendo a devolvida.
  }
}

/**
 * Registra um exame anterior conhecido de um colaborador (ASO ou AVP).
 *
 * Veio da antiga tela "Conferência da base" (Fase 0) e agora é chamada do
 * perfil. Cria evento retroativo e reposiciona o vencimento do item que
 * existia por falta de registro. Toda a regra (resultado "apto", cálculo do
 * vencimento, item aberto, ASO obrigatório) está em fn_registrar_aso_retroativo
 * (0021); aqui se valida a entrada, envia o ASO e atualizam-se as telas.
 *
 * O ASO é obrigatório (decisão de Matheus, 16/11): um exame apto sem documento
 * tiraria a pessoa de "sem registro" por 12 meses sem prova nenhuma. O arquivo
 * sobe antes da RPC, como em registrarResultado: se o envio falhar, nada é
 * gravado.
 */
export async function registrarAsoRetroativo(
  _anterior: Acao | null,
  formData: FormData
): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaRetroativo.safeParse({
    colaborador_id: formData.get("colaborador_id"),
    tipo_requisito_id: formData.get("tipo_requisito_id"),
    data_documento: formData.get("data_documento"),
    estimado: formData.get("estimado") === "on",
    observacoes: String(formData.get("observacoes") ?? ""),
    tipo_exame: formData.get("tipo_exame") ?? "periodico",
  });

  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const enviado = formData.get("documento");
  if (!(enviado instanceof File) || enviado.size === 0) {
    return { ok: false, erro: "Anexe o ASO (PDF, JPG ou PNG, até 8 MB) para lançar o exame anterior." };
  }

  const supabase = await criarClienteServidor();

  const envio = await enviarDocumentoAso(supabase, analise.data.colaborador_id, enviado);
  if (!envio.ok) return { ok: false, erro: envio.erro };

  const { error } = await supabase.rpc("fn_registrar_aso_retroativo", {
    p_colaborador_id: analise.data.colaborador_id,
    p_tipo_requisito_id: analise.data.tipo_requisito_id,
    p_data_documento: analise.data.data_documento,
    p_documento_url: envio.caminho,
    p_estimado: analise.data.estimado ?? false,
    p_observacoes: analise.data.observacoes || null,
    p_tipo_exame: analise.data.tipo_exame,
  });

  if (error) {
    await removerRetroativoNaoUsado(supabase, envio.caminho, error.code);
    return { ok: false, erro: error.message };
  }

  revalidatePath(`/qsms/colaborador/${analise.data.colaborador_id}`, "layout");
  revalidatePath("/colaboradores");
  revalidatePath("/radar");

  return {
    ok: true,
    mensagem:
      analise.data.tipo_exame === "retorno"
        ? "Retorno ao trabalho registrado com o ASO anexado. O vencimento do periódico não mudou."
        : "Registrado com o ASO anexado.",
  };
}

const esquemaTipoExame = z.object({
  evento_id: z.string().uuid("Exame inválido."),
  tipo_exame: z.string().refine(ehMotivoExame, "Tipo de exame inválido."),
});

/**
 * Troca o tipo de um exame já registrado (periódico, admissional, retorno ao
 * trabalho). Serve para o que a importação marcou pelo nome do arquivo e para um
 * lançamento no tipo errado. Retorno ao trabalho sai do ciclo: o vencimento passa
 * a vir do último exame que não é de retorno. Qualquer operador pode; a regra, o
 * realinhamento do item aberto e a trilha estão em fn_definir_tipo_exame (0033).
 */
export async function definirTipoExame(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaTipoExame.safeParse({
    evento_id: formData.get("evento_id"),
    tipo_exame: formData.get("tipo_exame"),
  });
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const { evento_id } = analise.data;
  const tipoExame = analise.data.tipo_exame as MotivoExame;

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_definir_tipo_exame", { p_evento_id: evento_id, p_tipo: tipoExame });
  if (error) return { ok: false, erro: error.message };

  // Se o vencimento mudou para dentro da janela, o item abre agora em vez de esperar o cron.
  try {
    await supabase.rpc("fn_gerar_itens_pendentes");
  } catch {
    // O cron da madrugada recupera.
  }

  revalidatePath("/qsms/colaborador", "layout");
  revalidatePath("/colaboradores");
  revalidatePath("/radar");
  revalidatePath("/dashboard");
  return { ok: true, mensagem: `Tipo do exame: ${MOTIVO_EXAME_ROTULO[tipoExame].toLowerCase()}. O vencimento foi recalculado.` };
}
