"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { definirTipoExame, type Acao } from "@/app/(app)/qsms/colaborador/[id]/aso/acoes";
import { MensagemErro } from "@/components/aviso";
import { IconeConfere, IconeFechar, IconeLapis } from "@/components/icones";
import { ehMotivoExame, MOTIVOS_EXAME, MOTIVO_EXAME_ROTULO, type MotivoExame } from "@/lib/dominio";

function BotaoConfirmar() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className="btn btn--primary btn--icone"
      disabled={pending}
      aria-busy={pending}
      aria-label="Salvar tipo do exame"
      title="Salvar"
    >
      <IconeConfere />
    </button>
  );
}

/**
 * O tipo de um exame na tabela "Exames realizados" (periódico, admissional ou
 * retorno ao trabalho), com lápis para qualquer operador. Mesmo gesto de
 * `DataExameEditavel`.
 *
 * Existe porque o tipo decide o vencimento: retorno ao trabalho não substitui o
 * periódico (0033). Trocar recalcula o vencimento e fica na trilha; a regra está
 * em fn_definir_tipo_exame, e quem barra é `exigirOperador()` na ação.
 */
export function TipoExameEditavel({
  eventoId,
  valor,
  aoSalvar,
}: {
  eventoId: string;
  /** Valor da coluna `tipo_exame`; ausente em linha antiga lida antes da migration. */
  valor: string | null | undefined;
  /** Recebe a mensagem da ação; no painel, o pai recarrega a tabela e mostra o aviso. */
  aoSalvar?: (mensagem: string) => void;
}) {
  const atual: MotivoExame = ehMotivoExame(valor) ? valor : "periodico";
  const [editando, setEditando] = useState(false);
  const [estado, acao] = useActionState<Acao | null, FormData>(definirTipoExame, null);

  // Ver DataExameEditavel: sem guardar o último resultado tratado, o efeito
  // fecharia a edição a cada render do pai.
  const ultimoTratado = useRef<Acao | null>(null);

  useEffect(() => {
    if (!estado || estado === ultimoTratado.current) return;
    ultimoTratado.current = estado;
    if (estado.ok) {
      setEditando(false);
      aoSalvar?.(estado.mensagem);
    }
  }, [estado, aoSalvar]);

  if (!editando) {
    return (
      <>
        <span className="inline-flex items-center gap-1">
          <span className={atual === "retorno" ? "font-medium" : ""}>{MOTIVO_EXAME_ROTULO[atual]}</span>
          <button
            type="button"
            className="btn btn--fantasma btn--icone"
            onClick={() => setEditando(true)}
            aria-label="Corrigir tipo do exame"
            title="Corrigir tipo do exame"
          >
            <IconeLapis />
          </button>
        </span>
        {atual === "retorno" && (
          <span className="block text-caption text-ink-faint">não conta para o vencimento</span>
        )}
        {!aoSalvar && estado?.ok && (
          <span role="status" className="block text-caption text-ink-faint">
            {estado.mensagem}
          </span>
        )}
      </>
    );
  }

  return (
    <form
      action={acao}
      onKeyDown={(e) => {
        if (e.key === "Escape") setEditando(false);
      }}
    >
      <input type="hidden" name="evento_id" value={eventoId} />
      <div className="flex items-center gap-1.5">
        <select name="tipo_exame" className="field" defaultValue={atual} autoFocus aria-label="Tipo do exame">
          {MOTIVOS_EXAME.map((m) => (
            <option key={m.valor} value={m.valor}>
              {m.rotulo}
            </option>
          ))}
        </select>
        <BotaoConfirmar />
        <button
          type="button"
          className="btn btn--fantasma btn--icone"
          onClick={() => setEditando(false)}
          aria-label="Cancelar correção"
          title="Cancelar"
        >
          <IconeFechar />
        </button>
      </div>
      {estado && !estado.ok && <MensagemErro>{estado.erro}</MensagemErro>}
    </form>
  );
}
