"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import {
  confirmarAsoConferencia,
  ignorarAsoConferencia,
  type Acao,
} from "@/app/(app)/qsms/conferencia-aso/acoes";
import { BotaoExcluir } from "@/components/botao-excluir";
import { EmailPronto } from "@/components/email-pronto";
import { LinksDocumento } from "@/components/links-documento";
import { RESULTADOS_ASO } from "@/lib/conferencia-aso";
import type { EmailPronto as EmailProntoDados } from "@/lib/email-qsms";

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

type AvisoEmail = { id: number; mensagem: string; email: EmailProntoDados };
const ContextoAvisos = createContext<{ mostrar: (mensagem: string, email: EmailProntoDados) => void } | null>(null);

/**
 * Guarda o "Avisar QSMS" fora da linha: ao confirmar, a página revalida e a
 * linha sai da lista, então o e-mail não pode morar nela. É uma oferta, não um
 * passo obrigatório: o `mailto:` só abre se a pessoa clicar.
 */
export function ProvedorAvisoConferencia({ children }: { children: React.ReactNode }) {
  const [avisos, setAvisos] = useState<AvisoEmail[]>([]);
  const proximo = useRef(0);

  const mostrar = useCallback((mensagem: string, email: EmailProntoDados) => {
    setAvisos((atuais) => [...atuais, { id: proximo.current++, mensagem, email }]);
  }, []);
  const valor = { mostrar };

  return (
    <ContextoAvisos.Provider value={valor}>
      {avisos.map((a) => (
        <div
          key={a.id}
          className="grid gap-3 rounded-[var(--radius)] border border-line-strong p-4 mb-4"
          role="status"
        >
          <p className="text-label font-medium m-0">{a.mensagem}</p>
          <EmailPronto email={a.email} rotuloAbrir="Avisar QSMS" />
          <div>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setAvisos((atuais) => atuais.filter((x) => x.id !== a.id))}
            >
              Dispensar
            </button>
          </div>
        </div>
      ))}
      {children}
    </ContextoAvisos.Provider>
  );
}

function BotaoConfirmar({ pendente }: { pendente: boolean }) {
  return (
    <button type="submit" className="btn btn--primary btn--sm" disabled={pendente} aria-busy={pendente}>
      {pendente ? "Salvando…" : "Confirmar"}
    </button>
  );
}

/** Uma linha da fila: arquivo, motivo, data, resultado e as duas decisões. */
export function LinhaConferencia({ arquivo }: { arquivo: ArquivoConferencia }) {
  const [estado, setEstado] = useState<Acao | null>(null);
  const [pendente, setPendente] = useState(false);
  const emAndamento = useRef(false);
  const avisos = useContext(ContextoAvisos);

  // A ação é chamada direto (sem `useActionState`): a página revalida e a linha
  // pode sair da tela antes de um efeito rodar, e o aviso do QSMS se perderia.
  async function confirmar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (emAndamento.current) return;
    const dados = new FormData(evento.currentTarget);
    emAndamento.current = true;
    setPendente(true);

    let resposta: Acao;
    try {
      resposta = await confirmarAsoConferencia(null, dados);
    } catch {
      resposta = { ok: false, erro: "Não foi possível salvar agora. Tente de novo." };
    }

    emAndamento.current = false;
    setPendente(false);
    setEstado(resposta);
    if (resposta.ok && resposta.email) avisos?.mostrar(`${arquivo.colaborador}: ${resposta.mensagem}`, resposta.email);
  }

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
        <form onSubmit={confirmar} className="flex flex-wrap items-end gap-3">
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
          <BotaoConfirmar pendente={pendente} />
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
