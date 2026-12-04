"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { criarClienteServidor } from "@/lib/supabase/server";
import { exigirOperador } from "@/lib/perfil";
import { hojeIso } from "@/lib/dominio";
import { ehResultadoAso, validarDataConferencia } from "@/lib/conferencia-aso";
import { buscarDestinoQsms } from "@/lib/configuracoes";
import { emailCancelarAgendamento, prepararEmail, type EmailPronto } from "@/lib/email-qsms";

/** `email` vem quando a confirmação encerrou um agendamento em andamento com o QSMS. */
export type Acao = { ok: true; mensagem: string; email?: EmailPronto } | { ok: false; erro: string };

/** Etapas em que o QSMS já está envolvido no agendamento (spec 6.4). */
const ETAPAS_COM_AGENDAMENTO = ["data_proposta", "confirmando_supervisor", "agendado"];

type Supabase = Awaited<ReturnType<typeof criarClienteServidor>>;

interface ItemComAgendamento {
  item_id: string;
  etapa: string;
  data_agendada: string | null;
  nome: string;
  matricula: number | string;
  cargo: string | null;
  polo: string | null;
  local: string | null;
}

const COLUNAS_AGENDAMENTO = "item_id, etapa, data_agendada, nome, matricula, cargo, polo, local";

/**
 * Item aberto do ASO do colaborador do arquivo, lido ANTES da RPC: depois dela o
 * item pode estar concluído e a view não o traz mais. `null` se não há item, se
 * ele não está numa etapa com o QSMS ou se a leitura falha (a confirmação não
 * depende dela).
 */
async function itemComAgendamento(supabase: Supabase, arquivoId: string): Promise<ItemComAgendamento | null> {
  try {
    const { data: arquivo } = await supabase
      .from("aso_arquivos")
      .select("colaborador_id")
      .eq("id", arquivoId)
      .maybeSingle();
    if (!arquivo?.colaborador_id) return null;

    const { data: item } = await supabase
      .from("vw_itens_abertos")
      .select(COLUNAS_AGENDAMENTO)
      .eq("colaborador_id", arquivo.colaborador_id)
      .eq("requisito", "ASO Periódico")
      .in("etapa", ETAPAS_COM_AGENDAMENTO)
      .maybeSingle();
    return (item as ItemComAgendamento | null) ?? null;
  } catch {
    return null;
  }
}

/**
 * A confirmação encerrou o item? Um ASO mais antigo que o atual não conclui
 * nada, e aí o agendamento continua valendo e não há o que avisar. Se não der
 * para conferir, considera encerrado: avisar à toa custa menos que não avisar.
 */
async function agendamentoEncerrado(supabase: Supabase, item: ItemComAgendamento): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from("vw_itens_abertos")
      .select("etapa")
      .eq("item_id", item.item_id)
      .maybeSingle();
    if (error) return true;
    return !(data && ETAPAS_COM_AGENDAMENTO.includes(data.etapa));
  } catch {
    return true;
  }
}

/** E-mail "Avisar QSMS" (cancelar o agendamento). `null` se a montagem falhar: o ASO já foi registrado. */
async function emailAvisarQsms(supabase: Supabase, item: ItemComAgendamento): Promise<EmailPronto | null> {
  try {
    const destino = await buscarDestinoQsms(supabase);
    const dataCombinada = item.etapa === "agendado" ? item.data_agendada : null;
    return prepararEmail(
      destino,
      emailCancelarAgendamento(
        { nome: item.nome, matricula: item.matricula, cargo: item.cargo, polo: item.polo, local: item.local },
        ["ASO periódico"],
        dataCombinada
      )
    );
  } catch {
    return null;
  }
}

const esquemaConfirmar = z.object({
  arquivo_id: z.string().uuid("Arquivo inválido."),
  data_documento: z.string(),
  resultado: z.string().refine(ehResultadoAso, "Escolha o resultado do ASO."),
});

/**
 * As exceções das RPCs são frases em português escritas para o usuário; só
 * passam as de SQLSTATE conhecido. O resto (rede, SQL) vira texto genérico.
 */
function mensagemDeErro(erro: { message: string; code?: string }): string {
  if (erro.code === "42501") return "Você não tem permissão para esta ação.";
  if (erro.code === "P0002" || erro.code === "23514") return erro.message;
  return "Não foi possível salvar agora. Tente de novo.";
}

function revalidar() {
  revalidatePath("/qsms/conferencia-aso");
  revalidatePath("/colaboradores");
  revalidatePath("/radar");
  revalidatePath("/dashboard");
}

export async function confirmarAsoConferencia(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaConfirmar.safeParse({
    arquivo_id: formData.get("arquivo_id"),
    data_documento: String(formData.get("data_documento") ?? ""),
    resultado: formData.get("resultado") ?? "apto",
  });
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const { arquivo_id, data_documento, resultado } = analise.data;

  const erroData = validarDataConferencia(data_documento, hojeIso());
  if (erroData) return { ok: false, erro: erroData };

  const supabase = await criarClienteServidor();
  // Antes da RPC: ela pode concluir o item aberto e tirá-lo da view.
  const comAgendamento = await itemComAgendamento(supabase, arquivo_id);
  const { error } = await supabase.rpc("fn_confirmar_aso_conferencia", {
    p_arquivo_id: arquivo_id,
    p_data_documento: data_documento,
    p_resultado: resultado,
  });
  if (error) return { ok: false, erro: mensagemDeErro(error) };

  // Como corrigirDataExame: se a data nova põe o vencimento na janela, o item
  // abre agora em vez de esperar o cron. Falhar aqui não desfaz a conferência.
  try {
    await supabase.rpc("fn_gerar_itens_pendentes");
  } catch {
    // O cron da madrugada recupera.
  }

  revalidar();

  if (comAgendamento && (await agendamentoEncerrado(supabase, comAgendamento))) {
    const email = await emailAvisarQsms(supabase, comAgendamento);
    return {
      ok: true,
      mensagem: "ASO registrado. Havia agendamento em andamento com o QSMS. Avise o QSMS para cancelar.",
      ...(email ? { email } : {}),
    };
  }
  return { ok: true, mensagem: "ASO registrado." };
}

export async function ignorarAsoConferencia(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const id = z.string().uuid().safeParse(formData.get("id"));
  if (!id.success) return { ok: false, erro: "Arquivo inválido." };

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_ignorar_aso_conferencia", { p_arquivo_id: id.data });
  if (error) return { ok: false, erro: mensagemDeErro(error) };

  revalidar();
  return { ok: true, mensagem: "Arquivo ignorado." };
}
