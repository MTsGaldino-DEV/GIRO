"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { criarClienteServidor } from "@/lib/supabase/server";
import { exigirOperador } from "@/lib/perfil";
import { buscarDestinoQsms } from "@/lib/configuracoes";
import { ITENS_NO_ENVIO } from "@/lib/acompanhamento";
import { emailCobrancaGeset, prepararEmail, type EmailPronto } from "@/lib/email-qsms";
import type { Acao } from "./acoes";

// Marca de lançamento no GESET (spec 2026-11-13-telas-e-fluxo, seção 8;
// migration 0019). A regra (quem pode, inapto recusado, no-op quando já está
// no estado pedido, auditoria) fica em fn_marcar_geset; aqui só se valida o
// formato e se traduz o erro.

const esquema = z.object({
  evento_id: z.string().uuid("Evento inválido."),
  lancado: z.enum(["true", "false"], { message: "Informe se foi lançado." }),
});

/**
 * As exceções de fn_marcar_geset são frases em português escritas para o
 * usuário; o resto (rede, SQL) não pode vazar. Por isso só passam as de
 * SQLSTATE conhecido; os demais viram texto genérico.
 */
function mensagemDeErro(erro: { message: string; code?: string }): string {
  if (erro.code === "42501") return "Você não tem permissão para esta ação.";
  if (erro.code === "P0002" || erro.code === "23514") {
    return erro.message;
  }
  return "Não foi possível registrar agora. Tente de novo.";
}

export async function marcarGeset(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquema.safeParse({
    evento_id: formData.get("evento_id"),
    lancado: formData.get("lancado") ?? "true",
  });
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const lancado = analise.data.lancado === "true";

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("fn_marcar_geset", {
    p_evento_id: analise.data.evento_id,
    p_lancado: lancado,
  });

  if (error) return { ok: false, erro: mensagemDeErro(error) };

  revalidatePath("/radar");
  revalidatePath("/dashboard");
  return {
    ok: true,
    mensagem: lancado ? "Marcado como lançado no GESET." : "Voltou para a fila do GESET.",
  };
}

// ---------------------------------------------------------------------------
// Cobrança ao QSMS (spec 2026-12-02-acompanhamento-sem-qsms, seção 6.5; 0028).
// Um e-mail por colaborador, com todos os documentos dele que faltam no GESET.
// A RPC só grava a data da última cobrança; o e-mail é montado aqui, depois.

const esquemaCobrar = z.object({
  colaborador_id: z.string().uuid("Colaborador inválido."),
});

type SupabaseServidor = Awaited<ReturnType<typeof criarClienteServidor>>;

interface PendenciaCobranca {
  evento_id: string;
  nome: string;
  matricula: string;
  cargo: string | null;
  requisito: string;
  data_documento: string;
}

/** E-mail de cobrança com os dados da fila (sem CPF). `null` se a leitura do colaborador falhar. */
async function emailDeCobranca(
  supabase: SupabaseServidor,
  colaboradorId: string,
  linhas: PendenciaCobranca[]
): Promise<EmailPronto | null> {
  try {
    const { data: colaborador } = await supabase
      .from("colaboradores")
      .select("polo, local")
      .eq("id", colaboradorId)
      .maybeSingle();

    const ordenadas = [...linhas].sort((a, b) => a.requisito.localeCompare(b.requisito, "pt-BR"));
    const base = ordenadas[0];
    const destino = await buscarDestinoQsms(supabase);
    return prepararEmail(
      destino,
      emailCobrancaGeset(
        {
          nome: base.nome,
          matricula: base.matricula,
          cargo: base.cargo,
          polo: colaborador?.polo ?? null,
          local: colaborador?.local ?? null,
        },
        ordenadas.map((l) => ({
          exame: ITENS_NO_ENVIO[l.requisito] ?? l.requisito,
          dataDocumento: l.data_documento,
        }))
      )
    );
  } catch {
    return null;
  }
}

/**
 * "Cobrar QSMS": cobra TODOS os documentos do colaborador que faltam no GESET.
 *
 * O cliente manda só o colaborador. A lista de eventos vem da fila no servidor:
 * um colaborador dividido entre duas páginas da lista (25 por página) não gera
 * e-mail parcial, e o cliente não decide o que é cobrado.
 */
export async function cobrarQsms(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = esquemaCobrar.safeParse({ colaborador_id: formData.get("colaborador_id") });
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const { colaborador_id } = analise.data;

  const supabase = await criarClienteServidor();
  const { data, error: erroFila } = await supabase
    .from("vw_pendencias_geset")
    .select("evento_id, nome, matricula, cargo, requisito, data_documento")
    .eq("colaborador_id", colaborador_id);
  if (erroFila) return { ok: false, erro: "Não foi possível registrar agora. Tente de novo." };
  const linhas = (data ?? []) as PendenciaCobranca[];
  if (linhas.length === 0) return { ok: false, erro: "Nada para cobrar." };

  const { error } = await supabase.rpc("fn_registrar_cobranca_geset", {
    p_evento_ids: linhas.map((l) => l.evento_id),
  });
  if (error) return { ok: false, erro: mensagemDeErro(error) };

  revalidatePath("/radar");

  const email = await emailDeCobranca(supabase, colaborador_id, linhas);
  return email
    ? { ok: true, mensagem: "Cobrança registrada. O e-mail está pronto para enviar.", email }
    : {
        ok: true,
        mensagem:
          "Cobrança registrada. Não foi possível montar o e-mail: avise o QSMS por fora.",
      };
}
