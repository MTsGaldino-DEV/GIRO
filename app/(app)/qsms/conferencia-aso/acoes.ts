"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { criarClienteServidor } from "@/lib/supabase/server";
import { exigirOperador } from "@/lib/perfil";
import { hojeIso } from "@/lib/dominio";
import { ehResultadoAso, validarDataConferencia } from "@/lib/conferencia-aso";

export type Acao = { ok: true; mensagem: string } | { ok: false; erro: string };

// Conferência manual de ASO (migration 0027). A regra (evento sem duplicar,
// vencimento do item aberto, auditoria, situação da linha) fica em
// fn_confirmar_aso_conferencia; aqui só se valida o formato e se traduz o erro.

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
