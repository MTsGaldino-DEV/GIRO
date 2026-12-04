"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { salvarConfiguracoes, type Acao } from "./acoes";
import { MensagemErro } from "@/components/aviso";

function Botao() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn--primary" disabled={pending} aria-busy={pending}>
      {pending ? "Salvando…" : "Salvar"}
    </button>
  );
}

export function FormularioConfiguracoes({ emailQsms, emailQsmsCopia }: { emailQsms: string; emailQsmsCopia: string }) {
  const [estado, acao] = useActionState<Acao | null, FormData>(salvarConfiguracoes, null);

  return (
    <form action={acao} className="grid gap-3 max-w-[480px]">
      <div>
        <label className="label" htmlFor="email-qsms">E-mail do QSMS</label>
        <input
          id="email-qsms"
          name="email_qsms"
          type="email"
          className="field"
          defaultValue={emailQsms}
          autoCapitalize="off"
          placeholder="qsms@empresa.com.br"
        />
        <p className="text-caption text-ink-faint mt-1">Destinatário dos e-mails prontos. Deixe vazio para abrir sem destinatário.</p>
      </div>

      <div>
        <label className="label" htmlFor="email-qsms-copia">Cópia (opcional)</label>
        <input
          id="email-qsms-copia"
          name="email_qsms_copia"
          type="email"
          className="field"
          defaultValue={emailQsmsCopia}
          autoCapitalize="off"
        />
      </div>

      <div className="grid gap-2 justify-items-start">
        <Botao />
        {estado?.ok && <p role="status" className="text-label text-ink-muted m-0">{estado.mensagem}</p>}
        {estado && !estado.ok && <MensagemErro>{estado.erro}</MensagemErro>}
      </div>
    </form>
  );
}
