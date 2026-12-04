import type { SupabaseClient } from "@supabase/supabase-js";
import type { Destino } from "@/lib/email-qsms";

export const CHAVE_EMAIL_QSMS = "email_qsms";
export const CHAVE_EMAIL_QSMS_COPIA = "email_qsms_copia";

/**
 * Lê o destinatário e a cópia dos e-mails ao QSMS na tabela `configuracoes`.
 * Valor ausente, vazio ou erro de leitura (tabela ainda não criada, sem
 * permissão) viram `null`: o e-mail abre sem destinatário e a tela avisa.
 */
export async function buscarDestinoQsms(supabase: SupabaseClient): Promise<Destino> {
  const { data, error } = await supabase
    .from("configuracoes")
    .select("chave, valor")
    .in("chave", [CHAVE_EMAIL_QSMS, CHAVE_EMAIL_QSMS_COPIA]);

  const linhas = error ? [] : ((data ?? []) as { chave: string; valor: string | null }[]);
  const valor = (chave: string): string | null =>
    linhas.find((l) => l.chave === chave)?.valor?.trim() || null;

  return { para: valor(CHAVE_EMAIL_QSMS), copia: valor(CHAVE_EMAIL_QSMS_COPIA) };
}
