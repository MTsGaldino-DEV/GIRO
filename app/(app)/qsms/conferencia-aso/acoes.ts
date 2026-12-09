"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { criarClienteServidor } from "@/lib/supabase/server";
import { exigirOperador } from "@/lib/perfil";
import { ehMotivoExame, hojeIso, type MotivoExame } from "@/lib/dominio";
import {
  ehResultadoAso,
  ehTipoExame,
  mensagemRegistrado,
  requisitoDoTipo,
  validarDataConferencia,
} from "@/lib/conferencia-aso";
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
  requisito: string;
}

const COLUNAS_AGENDAMENTO = "item_id, etapa, data_agendada, nome, matricula, cargo, polo, local, requisito";

/**
 * Itens abertos, dos requisitos que serão gravados, que estão numa etapa com o
 * QSMS. Lidos ANTES da RPC: depois dela o item pode estar concluído e a view não
 * o traz mais. Vazio se a leitura falha (a confirmação não depende dela).
 */
async function itensComAgendamento(
  supabase: Supabase,
  arquivoId: string,
  requisitos: string[]
): Promise<ItemComAgendamento[]> {
  try {
    const { data: arquivo } = await supabase
      .from("aso_arquivos")
      .select("colaborador_id")
      .eq("id", arquivoId)
      .maybeSingle();
    if (!arquivo?.colaborador_id) return [];

    const { data: itens } = await supabase
      .from("vw_itens_abertos")
      .select(COLUNAS_AGENDAMENTO)
      .eq("colaborador_id", arquivo.colaborador_id)
      .in("requisito", requisitos)
      .in("etapa", ETAPAS_COM_AGENDAMENTO);
    return (itens as ItemComAgendamento[] | null) ?? [];
  } catch {
    return [];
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

/** E-mail "Avisar QSMS" (cancelar o agendamento). `null` se a montagem falhar: o exame já foi registrado. */
async function emailAvisarQsms(supabase: Supabase, itens: ItemComAgendamento[]): Promise<EmailPronto | null> {
  try {
    const destino = await buscarDestinoQsms(supabase);
    const item = itens[0];
    const dataCombinada = itens.find((i) => i.etapa === "agendado")?.data_agendada ?? null;
    return prepararEmail(
      destino,
      emailCancelarAgendamento(
        { nome: item.nome, matricula: item.matricula, cargo: item.cargo, polo: item.polo, local: item.local },
        itens.map((i) => (i.requisito === "ASO Periódico" ? "ASO periódico" : "avaliação psicológica")),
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
  resultado: z.string().refine(ehResultadoAso, "Escolha o resultado do exame."),
  tipo: z.string().refine(ehTipoExame, "Escolha o tipo do exame."),
  // Periódico, admissional ou retorno ao trabalho (0033). Retorno não reinicia o
  // ciclo do periódico. A linha que só confere a data do Radar não envia o campo.
  tipo_exame: z.string().refine(ehMotivoExame, "Escolha se o exame é periódico, admissional ou de retorno ao trabalho."),
  tambem_avp: z.boolean(),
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
    tipo: formData.get("tipo"),
    tipo_exame: formData.get("tipo_exame") ?? "periodico",
    tambem_avp: formData.get("tambem_avp") === "on",
  });
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const { arquivo_id, data_documento, resultado, tipo, tambem_avp } = analise.data;
  const tipoExame = analise.data.tipo_exame as MotivoExame;

  const erroData = validarDataConferencia(data_documento, hojeIso());
  if (erroData) return { ok: false, erro: erroData };

  const supabase = await criarClienteServidor();
  // Antes da RPC: ela pode concluir o item aberto e tirá-lo da view.
  const requisitos: string[] = [requisitoDoTipo(tipo)];
  if (tambem_avp) requisitos.push(requisitoDoTipo("avp"));
  const comAgendamento = await itensComAgendamento(supabase, arquivo_id, requisitos);
  const { error } = await supabase.rpc("fn_confirmar_aso_conferencia", {
    p_arquivo_id: arquivo_id,
    p_data_documento: data_documento,
    p_resultado: resultado,
    p_tipo: tipo,
    p_tambem_avp: tambem_avp,
    p_tipo_exame: tipoExame,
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

  const registrado = mensagemRegistrado(tipo, tambem_avp, tipoExame);
  const encerrados: ItemComAgendamento[] = [];
  for (const item of comAgendamento) {
    if (await agendamentoEncerrado(supabase, item)) encerrados.push(item);
  }
  if (encerrados.length) {
    const email = await emailAvisarQsms(supabase, encerrados);
    return {
      ok: true,
      mensagem: `${registrado} Havia agendamento em andamento com o QSMS. Avise o QSMS para cancelar.`,
      ...(email ? { email } : {}),
    };
  }
  return { ok: true, mensagem: registrado };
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
