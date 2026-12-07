"use client";

import { useState } from "react";
import { Aviso } from "@/components/aviso";
import type { EmailPronto as EmailProntoDados } from "@/lib/email-qsms";

/**
 * Reserva depois de "Registrar e abrir e-mail": reabrir o e-mail, copiar o
 * texto se o `mailto:` não abriu, e avisar quando o e-mail do QSMS não está
 * configurado. Sem cor de semáforo: o aviso é neutro.
 */
export function EmailPronto({
  email,
  rotuloAbrir = "Abrir e-mail de novo",
}: {
  email: EmailProntoDados;
  /** Texto do link que abre o `mailto:`. */
  rotuloAbrir?: string;
}) {
  const [copiado, setCopiado] = useState(false);
  const [falhouCopia, setFalhouCopia] = useState(false);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(email.texto);
      setFalhouCopia(false);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      setCopiado(false);
      setFalhouCopia(true);
    }
  }

  return (
    <div className="grid gap-2">
      {email.semDestinatario && <Aviso>Configure o e-mail do QSMS em Administração → Configurações.</Aviso>}
      <div className="flex flex-wrap items-center gap-3 text-label">
        <a href={email.href} target="_blank" rel="noopener">
          {rotuloAbrir}
        </a>
        <button type="button" className="btn btn--secondary" onClick={copiar}>
          Copiar texto
        </button>
        <span role="status" className="text-caption text-ink-muted">
          {copiado ? "Texto copiado." : falhouCopia ? "Não foi possível copiar. Selecione o texto abaixo e copie com Ctrl+C." : ""}
        </span>
      </div>
      {falhouCopia && (
        <textarea
          readOnly
          className="field font-mono text-caption"
          rows={10}
          value={email.texto}
          aria-label="Texto do e-mail"
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </div>
  );
}
