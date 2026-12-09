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
import {
  mensagemConferida,
  mensagemRegistrado,
  podeMarcarAvp,
  requisitoDoTipo,
  RESULTADOS_ASO,
  TIPOS_EXAME,
  type TipoExame,
} from "@/lib/conferencia-aso";
import { formatarData, MOTIVOS_EXAME, type MotivoExame } from "@/lib/dominio";
import type { EmailPronto as EmailProntoDados } from "@/lib/email-qsms";

export interface ArquivoConferencia {
  id: string;
  matricula: number | null;
  colaborador: string;
  nomeArquivo: string;
  /** Palpite da automação pelo nome; a pessoa pode trocar. */
  tipo: TipoExame;
  /** Palpite pelo nome do arquivo (RT/retorno); a pessoa confirma olhando o documento. */
  motivoExameSugerido: MotivoExame;
  exigeAvp: boolean;
  caminho: string;
  /** URL assinada para abrir o PDF; null se a assinatura falhou. */
  url: string | null;
  dataSugerida: string | null;
  /** Dia em que o arquivo entrou na fila (YYYY-MM-DD); só nomeia o download. */
  dataArquivo: string;
  motivo: string;
  /** Preenchida quando a linha confere a data de um exame que já está no Radar. */
  dataRadar: string | null;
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

/** Uma linha da fila: arquivo, motivo, tipo, data, resultado e as duas decisões. */
export function LinhaConferencia({ arquivo }: { arquivo: ArquivoConferencia }) {
  const [estado, setEstado] = useState<Acao | null>(null);
  const [pendente, setPendente] = useState(false);
  const [tipo, setTipo] = useState<TipoExame>(arquivo.tipo);
  const [motivoExame, setMotivoExame] = useState<MotivoExame>(arquivo.motivoExameSugerido);
  const [resultado, setResultado] = useState("apto");
  const [registrado, setRegistrado] = useState("");
  const emAndamento = useRef(false);
  const avisos = useContext(ContextoAvisos);
  // Na conferência do Radar o campo começa na data registrada: confirmar sem mexer não muda nada.
  const { dataRadar } = arquivo;
  const [data, setData] = useState(dataRadar ?? arquivo.dataSugerida ?? "");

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
    if (resposta.ok) {
      setRegistrado(
        dataRadar
          ? mensagemConferida(dataRadar, String(dados.get("data_documento")))
          : mensagemRegistrado(tipo, dados.get("tambem_avp") === "on", motivoExame)
      );
    }
    setEstado(resposta);
    if (resposta.ok && resposta.email) avisos?.mostrar(`${arquivo.colaborador}: ${resposta.mensagem}`, resposta.email);
  }

  if (estado?.ok) {
    return (
      <li className="py-3 text-label text-ink-muted">
        {arquivo.colaborador}: {registrado}
      </li>
    );
  }

  const idCampo = `data-${arquivo.id}`;
  const idResultado = `resultado-${arquivo.id}`;
  const idTipo = `tipo-${arquivo.id}`;
  const idMotivo = `motivo-exame-${arquivo.id}`;
  const mostraAvp = !dataRadar && podeMarcarAvp({ tipo, exigeAvp: arquivo.exigeAvp, resultado });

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
        {dataRadar && (
          <p className="m-0 mt-1 text-label tabular">
            {requisitoDoTipo(tipo)} · no Radar: <strong>{formatarData(dataRadar)}</strong>
            {arquivo.dataSugerida && (
              <>
                {" "}· no arquivo parece: <strong>{formatarData(arquivo.dataSugerida)}</strong>{" "}
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => setData(arquivo.dataSugerida as string)}
                >
                  Usar esta
                </button>
              </>
            )}
          </p>
        )}
        <p className="m-0 mt-1">
          <LinksDocumento
            url={arquivo.url}
            requisito={requisitoDoTipo(tipo)}
            dataDocumento={dataRadar ?? arquivo.dataSugerida ?? arquivo.dataArquivo}
            caminho={arquivo.url ? arquivo.caminho : null}
          />
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <form onSubmit={confirmar} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="arquivo_id" value={arquivo.id} />
          {dataRadar && <input type="hidden" name="tipo" value={tipo} />}
          {!dataRadar && (
          <div>
            <label className="label" htmlFor={idTipo}>Tipo</label>
            <select
              id={idTipo}
              name="tipo"
              className="field"
              value={tipo}
              onChange={(e) => setTipo(e.target.value as TipoExame)}
            >
              {TIPOS_EXAME.map((t) => (
                <option key={t.valor} value={t.valor}>{t.rotulo}</option>
              ))}
            </select>
          </div>
          )}
          {!dataRadar && (
          <div>
            <label className="label" htmlFor={idMotivo}>Tipo de exame</label>
            <select
              id={idMotivo}
              name="tipo_exame"
              className="field"
              value={motivoExame}
              onChange={(e) => setMotivoExame(e.target.value as MotivoExame)}
              aria-describedby={motivoExame === "retorno" ? `${idMotivo}-aviso` : undefined}
            >
              {MOTIVOS_EXAME.map((m) => (
                <option key={m.valor} value={m.valor}>{m.rotulo}</option>
              ))}
            </select>
          </div>
          )}
          <div>
            <label className="label" htmlFor={idCampo}>
              Data do exame
              {!dataRadar && arquivo.dataSugerida && <span className="text-ink-faint"> (sugerida)</span>}
            </label>
            <input
              id={idCampo}
              name="data_documento"
              type="date"
              className="field"
              value={data}
              onChange={(e) => setData(e.target.value)}
              required
            />
          </div>
          {!dataRadar && (
          <div>
            <label className="label" htmlFor={idResultado}>Resultado</label>
            <select
              id={idResultado}
              name="resultado"
              className="field"
              value={resultado}
              onChange={(e) => setResultado(e.target.value)}
            >
              {RESULTADOS_ASO.map((r) => (
                <option key={r.valor} value={r.valor}>{r.rotulo}</option>
              ))}
            </select>
          </div>
          )}
          <BotaoConfirmar pendente={pendente} />
          {!dataRadar && motivoExame === "retorno" && (
            <p id={`${idMotivo}-aviso`} className="basis-full m-0 text-caption text-ink-muted">
              Retorno ao trabalho não substitui o periódico: o vencimento da pessoa não muda e
              ela continua precisando do exame periódico.
            </p>
          )}
          {mostraAvp && (
            <label className="flex basis-full items-center gap-2 text-label">
              <input type="checkbox" name="tambem_avp" />
              Este ASO também registra a avaliação psicológica
            </label>
          )}
        </form>

        <BotaoExcluir
          acao={ignorarAsoConferencia}
          id={arquivo.id}
          nome={`o arquivo de ${arquivo.colaborador}`}
          rotulo="Ignorar"
          confirmacao={
            dataRadar
              ? `Ignorar a conferência de ${arquivo.colaborador}? Ela sai da fila e o Radar fica como está.`
              : `Ignorar este arquivo de ${arquivo.colaborador}? Ele sai da fila e nenhum exame é registrado.`
          }
        />
      </div>

      {estado && !estado.ok && (
        <p role="alert" className="text-label font-medium m-0 lg:col-span-2">{estado.erro}</p>
      )}
    </li>
  );
}
