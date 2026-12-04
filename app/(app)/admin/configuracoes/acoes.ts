"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirAdmin } from "@/lib/perfil";
import { criarClienteServidor } from "@/lib/supabase/server";
import { CHAVE_EMAIL_QSMS, CHAVE_EMAIL_QSMS_COPIA } from "@/lib/configuracoes";

export type Acao = { ok: true; mensagem: string } | { ok: false; erro: string };

// Os dois campos podem ficar vazios (sem destinatário o e-mail abre em branco).
const campoEmail = (rotulo: string) =>
  z.string().trim().toLowerCase().pipe(z.union([z.literal(""), z.string().email(`${rotulo}: e-mail inválido.`)]));

const esquema = z.object({
  email_qsms: campoEmail("E-mail do QSMS"),
  email_qsms_copia: campoEmail("Cópia"),
});

/** Salva o e-mail do QSMS e a cópia. Só admin (a RLS da tabela também só deixa o admin escrever). */
export async function salvarConfiguracoes(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  const eu = await exigirAdmin();

  const analise = esquema.safeParse({
    email_qsms: formData.get("email_qsms") ?? "",
    email_qsms_copia: formData.get("email_qsms_copia") ?? "",
  });
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const agora = new Date().toISOString();
  const linhas = [
    { chave: CHAVE_EMAIL_QSMS, valor: analise.data.email_qsms || null },
    { chave: CHAVE_EMAIL_QSMS_COPIA, valor: analise.data.email_qsms_copia || null },
  ].map((l) => ({ ...l, atualizado_em: agora, atualizado_por: eu.id }));

  const supabase = await criarClienteServidor();
  const { error } = await supabase.from("configuracoes").upsert(linhas, { onConflict: "chave" });
  if (error) return { ok: false, erro: error.message };

  revalidatePath("/admin/configuracoes");
  return { ok: true, mensagem: "Configurações salvas." };
}
