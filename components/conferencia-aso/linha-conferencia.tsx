"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import {
  confirmarAsoConferencia,
  ignorarAsoConferencia,
  type Acao,
} from "@/app/(app)/qsms/conferencia-aso/acoes";
import { BotaoExcluir } from "@/components/botao-excluir";
import { LinksDocumento } from "@/components/links-documento";
import { RESULTADOS_ASO } from "@/lib/conferencia-aso";

export interface ArquivoConferencia {
  id: string;
  matricula: number | null;
  colaborador: string;
  nomeArquivo: string;
  caminho: string;
  /** URL assinada para abrir o PDF; null se a assinatura falhou. */
  url: string | null;
  dataSugerida: string | null;
  /** Dia em que o arquivo entrou na fila (YYYY-MM-DD); só nomeia o download. */
  dataArquivo: string;
  motivo: string;
}

function BotaoConfirmar() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn--primary btn--sm" disabled={pending} aria-busy={pending}>
      {pending ? "Salvando…" : "Confirmar"}
    </button>
  );
}

/** Uma linha da fila: arquivo, motivo, data, resultado e as duas decisões. */
export function LinhaConferencia({ arquivo }: { arquivo: ArquivoConferencia }) {
  const [estado, confirmar] = useActionState<Acao | null, FormData>(confirmarAsoConferencia, null);

  if (estado?.ok) {
    return (
      <li className="py-3 text-label text-ink-muted">
        {arquivo.colaborador}: ASO registrado.
      </li>
    );
  }

  const idCampo = `data-${arquivo.id}`;
  const idResultado = `resultado-${arquivo.id}`;

  return (
    <li className="py-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
      <div className="min-w-0">
        <p className="m-0 font-medium">
          {arquivo.colaborador}
          {arquivo.matricula != null && (
            <span className="text-ink-faint tabular font-normal"> · {arquivo.matricula}</span>
          )}
        </p>
        <p className="m-0 text-caption text-ink-muted break-all">{arquivo.nomeArquivo}</p>
        <p className="m-0 mt-1 text-label text-ink-muted">{arquivo.motivo}</p>
        <p className="m-0 mt-1">
          <LinksDocumento
            url={arquivo.url}
            requisito="ASO Periódico"
            dataDocumento={arquivo.dataSugerida ?? arquivo.dataArquivo}
            caminho={arquivo.url ? arquivo.caminho : null}
          />
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <form action={confirmar} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="arquivo_id" value={arquivo.id} />
          <div>
            <label className="label" htmlFor={idCampo}>
              Data do ASO
              {arquivo.dataSugerida && <span className="text-ink-faint"> (sugerida)</span>}
            </label>
            <input
              id={idCampo}
              name="data_documento"
              type="date"
              className="field"
              defaultValue={arquivo.dataSugerida ?? ""}
              required
            />
          </div>
          <div>
            <label className="label" htmlFor={idResultado}>Resultado</label>
            <select id={idResultado} name="resultado" className="field" defaultValue="apto">
              {RESULTADOS_ASO.map((r) => (
                <option key={r.valor} value={r.valor}>{r.rotulo}</option>
              ))}
            </select>
          </div>
          <BotaoConfirmar />
        </form>

        <BotaoExcluir
          acao={ignorarAsoConferencia}
          id={arquivo.id}
          nome={`o arquivo de ${arquivo.colaborador}`}
          rotulo="Ignorar"
          confirmacao={`Ignorar este arquivo de ${arquivo.colaborador}? Ele sai da fila e nenhum ASO é registrado.`}
        />
      </div>

      {estado && !estado.ok && (
        <p role="alert" className="text-label font-medium m-0 lg:col-span-2">{estado.erro}</p>
      )}
    </li>
  );
}
