"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  carregarEnvio,
  enviarDataQsms,
  enviarTratativaQsms,
  moverEtapa,
  reenviarEmailQsms,
  registrarAndamento,
  registrarRespostaQsms,
  registrarRespostaSupervisor,
  tratativaDevolvida,
  type Acao,
} from "@/app/(app)/qsms/acoes";
import { MensagemErro } from "@/components/aviso";
import { EmailPronto } from "@/components/email-pronto";
import { Concluido, type AoConcluir } from "@/components/formularios-item";
import { criarClienteNavegador } from "@/lib/supabase/browser";
import { ITENS_NO_ENVIO, type ItemEnvio } from "@/lib/acompanhamento";
import { destinosDeMover, moverPedeData } from "@/lib/acoes-etapa";
import { ETAPA_ROTULO, formatarData, hojeIso } from "@/lib/dominio";
import { abrirEmail, type EmailPronto as EmailProntoDados } from "@/lib/email-qsms";
import type { Clinica, Etapa, ItemAberto } from "@/lib/tipos";

/**
 * Formulários do acompanhamento com o QSMS (spec 2026-12-02-acompanhamento-sem-qsms,
 * seções 6.2 e 6.3). Servem à janela do Radar e à ficha do item.
 *
 * Quando a ação devolve o e-mail pronto, o formulário abre o `mailto:` e deixa
 * o `<EmailPronto>` na tela (reabrir, copiar o texto, aviso de destinatário
 * não configurado). Quem hospeda os formulários coloca um
 * `<ProvedorEmailPronto>` em volta: ele guarda o e-mail fora do formulário,
 * porque na ficha a etapa muda e o formulário some assim que a página
 * revalida; e na janela do Radar o fechamento atualiza a lista depois.
 */

// Limite do texto livre (o mesmo das ações): o `mailto:` precisa caber no Outlook.
const TEXTO_MAX = 1000;

// ---------------------------------------------------------------------------
// Onde o e-mail pronto fica depois do registro
// ---------------------------------------------------------------------------

type Registro = { mensagem: string; email: EmailProntoDados };
const ContextoEmail = createContext<{ mostrar: (r: Registro) => void } | null>(null);

export function ProvedorEmailPronto({
  children,
  aoMostrar,
  aoFechar,
}: {
  children: React.ReactNode;
  /** O e-mail apareceu: o item já mudou no servidor, mas a lista ainda não sabe. */
  aoMostrar?: (mensagem: string) => void;
  /** "Fechar e atualizar a lista", na janela do Radar. Sem isso, o botão só dispensa o aviso. */
  aoFechar?: (mensagem: string) => void;
}) {
  const [registro, setRegistro] = useState<Registro | null>(null);

  const mostrar = useCallback(
    (r: Registro) => {
      setRegistro(r);
      aoMostrar?.(r.mensagem);
    },
    [aoMostrar]
  );
  const valor = useMemo(() => ({ mostrar }), [mostrar]);

  function encerrar() {
    if (!registro) return;
    const { mensagem } = registro;
    setRegistro(null);
    aoFechar?.(mensagem);
  }

  return (
    <ContextoEmail.Provider value={valor}>
      {registro && (
        <div className="grid gap-3 rounded-[var(--radius)] border border-line-strong p-4" role="status">
          <p className="text-label font-medium m-0">{registro.mensagem}</p>
          <EmailPronto email={registro.email} />
          <div>
            <button type="button" className="btn btn--primary" onClick={encerrar}>
              {aoFechar ? "Fechar e atualizar a lista" : "Dispensar"}
            </button>
          </div>
        </div>
      )}
      {children}
    </ContextoEmail.Provider>
  );
}

// ---------------------------------------------------------------------------
// Peças comuns
// ---------------------------------------------------------------------------

/**
 * Liga a ação do servidor ao formulário.
 *
 * A ação é chamada direto, sem `useActionState`, por duas razões. Primeiro, o
 * `action` do `<form>` limpa os campos ao terminar, e um erro do servidor (data
 * recusada, etapa que mudou) faria a pessoa digitar de novo. Segundo, na ficha
 * a ação revalida a página e a etapa muda: o formulário da etapa antiga pode
 * sair da tela antes de um efeito rodar, e o e-mail nunca abriria. Fazer o que
 * vem depois do `ok` aqui, no tratador, não depende de o formulário continuar
 * montado.
 */
function useFormularioAcao(
  servidor: (anterior: Acao | null, dados: FormData) => Promise<Acao>,
  aoConcluir?: AoConcluir
) {
  const [estado, setEstado] = useState<Acao | null>(null);
  const [pendente, setPendente] = useState(false);
  const emAndamento = useRef(false);
  const painel = useContext(ContextoEmail);

  async function enviar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    // Segundo clique antes de o estado `pendente` chegar à tela.
    if (emAndamento.current) return;
    const dados = new FormData(evento.currentTarget);
    emAndamento.current = true;
    setPendente(true);

    let resposta: Acao;
    try {
      resposta = await servidor(null, dados);
    } catch {
      resposta = { ok: false, erro: "Não foi possível registrar agora. Tente de novo." };
    }

    emAndamento.current = false;
    setPendente(false);
    setEstado(resposta);
    if (!resposta.ok) return;

    if (resposta.email) {
      // A RPC já gravou: abrir o e-mail é o passo seguinte, no Outlook de quem clicou.
      abrirEmail(resposta.email.href);
      painel?.mostrar({ mensagem: resposta.mensagem, email: resposta.email });
    } else {
      aoConcluir?.(resposta.mensagem);
    }
  }

  return { estado, pendente, enviar, temPainel: painel !== null };
}

/** O que mostrar no lugar do formulário depois do `ok`. */
function Sucesso({ estado, temPainel }: { estado: Extract<Acao, { ok: true }>; temPainel: boolean }) {
  if (estado.email) {
    // Com painel, a mensagem e o e-mail ficam nele (o formulário pode até sumir).
    if (temPainel) return null;
    return (
      <div className="grid gap-3">
        <Concluido mensagem={estado.mensagem} />
        <EmailPronto email={estado.email} />
      </div>
    );
  }
  return <Concluido mensagem={estado.mensagem} />;
}

function Rodape({
  rotulo,
  ocupado,
  pendente,
  estado,
}: {
  rotulo: string;
  ocupado: string;
  pendente: boolean;
  estado: Acao | null;
}) {
  return (
    <div className="flex items-center gap-3 flex-wrap">
      <button type="submit" className="btn btn--primary" disabled={pendente} aria-busy={pendente}>
        {pendente ? ocupado : rotulo}
      </button>
      {estado && !estado.ok && <MensagemErro>{estado.erro}</MensagemErro>}
    </div>
  );
}

const ARTIGO_DO_EXAME: Record<string, string> = {
  "ASO Periódico": "o ASO periódico",
  "Avaliação Psicossocial (AVP)": "a AVP",
};
const nomeDoExame = (requisito: string) => ARTIGO_DO_EXAME[requisito] ?? requisito;

function quandoVence(dias: number | null): string {
  if (dias === null) return "sem vencimento registrado";
  if (dias < 0) return `vencido há ${-dias} ${-dias === 1 ? "dia" : "dias"}`;
  if (dias === 0) return "vence hoje";
  return `vence em ${dias} ${dias === 1 ? "dia" : "dias"}`;
}

/** Lê o item e o irmão ASO/AVP no servidor. Sem a leitura, o formulário não abre. */
function useEnvio(itemId: string) {
  const [dados, setDados] = useState<{ item: ItemEnvio; irmao: ItemEnvio | null } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    carregarEnvio(itemId)
      .then((r) => {
        if (!ativo) return;
        if ("erro" in r) setErro(r.erro);
        else setDados(r);
      })
      .catch(() => ativo && setErro("Não foi possível verificar o outro exame do colaborador. Tente de novo."));
    return () => {
      ativo = false;
    };
  }, [itemId]);

  return { irmao: dados?.irmao ?? null, pronto: dados !== null, erro };
}

/** O formulário só aparece depois de saber se há irmão: o lote muda o que é gravado. */
function ComEnvio({
  itemId,
  children,
}: {
  itemId: string;
  children: (irmao: ItemEnvio | null) => React.ReactNode;
}) {
  const { irmao, pronto, erro } = useEnvio(itemId);
  if (erro) return <MensagemErro>{erro}</MensagemErro>;
  if (!pronto) {
    return (
      <p role="status" className="text-label text-ink-faint m-0">
        Verificando o outro exame do colaborador…
      </p>
    );
  }
  return <>{children(irmao)}</>;
}

function Contexto({ children }: { children: React.ReactNode }) {
  return <p className="text-label text-ink-muted mt-0 mb-0 max-w-[62ch]">{children}</p>;
}

// ---------------------------------------------------------------------------
// 1 · Enviar data ao QSMS (previsto)
// ---------------------------------------------------------------------------

export function FormularioEnviarData({ item, aoConcluir }: { item: ItemAberto; aoConcluir?: AoConcluir }) {
  return (
    <ComEnvio itemId={item.item_id}>
      {(irmao) => <EnviarData item={item} irmao={irmao} aoConcluir={aoConcluir} />}
    </ComEnvio>
  );
}

function EnviarData({
  item,
  irmao,
  aoConcluir,
}: {
  item: ItemAberto;
  irmao: ItemEnvio | null;
  aoConcluir?: AoConcluir;
}) {
  const { estado, pendente, enviar, temPainel } = useFormularioAcao(enviarDataQsms, aoConcluir);
  const id = useId();
  if (estado?.ok) return <Sucesso estado={estado} temPainel={temPainel} />;

  return (
    <form onSubmit={enviar} className="grid gap-4" aria-busy={pendente}>
      <input type="hidden" name="item_id" value={item.item_id} />
      {irmao && <input type="hidden" name="irmao_id" value={irmao.item_id} />}

      <Contexto>
        Dia em que o colaborador pode ser liberado. O e-mail ao QSMS abre pronto depois de registrar.
      </Contexto>

      <div>
        <label className="label" htmlFor={`${id}-data`}>Data para o exame</label>
        <input
          id={`${id}-data`}
          name="data"
          type="date"
          className="field"
          required
          min={hojeIso()}
          defaultValue={
            item.data_liberacao_proposta && item.data_liberacao_proposta >= hojeIso()
              ? item.data_liberacao_proposta
              : ""
          }
        />
      </div>

      {irmao && (
        <label className="flex items-start gap-2.5 text-label cursor-pointer">
          <input type="checkbox" name="incluir_irmao" value="1" defaultChecked className="size-4 mt-0.5 shrink-0" />
          <span>
            Incluir também {nomeDoExame(irmao.requisito)} ({quandoVence(irmao.dias_restantes)})
          </span>
        </label>
      )}

      <div>
        <label className="label" htmlFor={`${id}-observacao`}>
          Observação <span className="text-ink-faint">(opcional)</span>
        </label>
        <textarea
          id={`${id}-observacao`}
          name="observacao"
          className="field"
          rows={2}
          maxLength={TEXTO_MAX}
          placeholder="Fica no histórico"
        />
      </div>

      <Rodape rotulo="Registrar e abrir e-mail" ocupado="Registrando…" pendente={pendente} estado={estado} />
    </form>
  );
}

// ---------------------------------------------------------------------------
// 2 · Resposta do QSMS (data_proposta)
// ---------------------------------------------------------------------------

type RespostaQsms = "aceitou" | "sugeriu" | "sem_data";

/** Clínicas do cadastro: opcionais, então o formulário abre sem esperar por elas. */
function useClinicas(ativo: boolean) {
  const [clinicas, setClinicas] = useState<Clinica[]>([]);
  useEffect(() => {
    if (!ativo) return;
    let vivo = true;
    async function carregar() {
      try {
        const { data } = await criarClienteNavegador()
          .from("clinicas")
          .select("*")
          .eq("ativo", true)
          .order("nome");
        if (vivo) setClinicas((data ?? []) as Clinica[]);
      } catch {
        // Sem a lista, o campo livre de clínica continua servindo.
      }
    }
    void carregar();
    return () => {
      vivo = false;
    };
  }, [ativo]);
  return clinicas;
}

export function FormularioRespostaQsms({ item, aoConcluir }: { item: ItemAberto; aoConcluir?: AoConcluir }) {
  return (
    <ComEnvio itemId={item.item_id}>
      {(irmao) => <RespostaQsms item={item} irmao={irmao} aoConcluir={aoConcluir} />}
    </ComEnvio>
  );
}

function RespostaQsms({
  item,
  irmao,
  aoConcluir,
}: {
  item: ItemAberto;
  irmao: ItemEnvio | null;
  aoConcluir?: AoConcluir;
}) {
  const { estado, pendente, enviar, temPainel } = useFormularioAcao(registrarRespostaQsms, aoConcluir);
  const [resposta, setResposta] = useState<RespostaQsms | null>(null);
  const clinicas = useClinicas(resposta === "aceitou");
  const id = useId();
  if (estado?.ok) return <Sucesso estado={estado} temPainel={temPainel} />;

  // A data enviada pode ter passado enquanto o QSMS não respondia: o banco recusa
  // "aceitou" e a saída é "sem data" + nova data. Melhor dizer antes do clique.
  const dataPassou = !!item.data_liberacao_proposta && item.data_liberacao_proposta < hojeIso();

  const opcoes: { valor: RespostaQsms; rotulo: string; efeito: string; bloqueada?: boolean }[] = [
    {
      valor: "aceitou",
      rotulo: "QSMS aceitou a data",
      efeito: dataPassou
        ? "A data enviada já passou. Registre “não tem data” e envie uma nova data."
        : "Agenda na data enviada.",
      bloqueada: dataPassou,
    },
    { valor: "sugeriu", rotulo: "QSMS sugeriu outra data", efeito: "Passa para confirmar com o supervisor." },
    { valor: "sem_data", rotulo: "QSMS não tem data", efeito: "Volta para combinar nova data com o supervisor." },
  ];

  return (
    <form onSubmit={enviar} className="grid gap-4" aria-busy={pendente}>
      <input type="hidden" name="item_id" value={item.item_id} />
      {irmao && <input type="hidden" name="irmao_id" value={irmao.item_id} />}

      <Contexto>
        Data enviada ao QSMS:{" "}
        <strong className="font-medium tabular">{formatarData(item.data_liberacao_proposta)}</strong>.
        {irmao && <> Vale também para {nomeDoExame(irmao.requisito)} (enviado junto).</>}
      </Contexto>

      <fieldset className="border-0 p-0 m-0 grid gap-1">
        <legend className="label mb-1">O que o QSMS respondeu</legend>
        {opcoes.map((o) => (
          <label
            key={o.valor}
            className={`flex items-start gap-2.5 text-label min-h-[42px] py-1.5 ${o.bloqueada ? "" : "cursor-pointer"}`}
          >
            <input
              type="radio"
              name="resposta"
              value={o.valor}
              className="size-4 mt-0.5 shrink-0"
              required
              disabled={o.bloqueada}
              checked={resposta === o.valor}
              onChange={() => setResposta(o.valor)}
            />
            <span>
              <span className="font-medium">{o.rotulo}</span>
              <span className="block text-caption text-ink-faint">{o.efeito}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {resposta === "sugeriu" && (
        <div>
          <label className="label" htmlFor={`${id}-sugerida`}>Data sugerida pelo QSMS</label>
          <input id={`${id}-sugerida`} name="data_sugerida" type="date" className="field" required min={hojeIso()} />
        </div>
      )}

      {resposta === "aceitou" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor={`${id}-hora`}>
              Hora <span className="text-ink-faint">(opcional)</span>
            </label>
            <input id={`${id}-hora`} name="hora" type="time" className="field" />
          </div>
          <div>
            <label className="label" htmlFor={`${id}-clinica-id`}>
              Clínica <span className="text-ink-faint">(opcional)</span>
            </label>
            <select id={`${id}-clinica-id`} name="clinica_id" className="field" defaultValue="">
              <option value="">Outra (digitar abaixo) ou não informar</option>
              {clinicas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor={`${id}-clinica`}>
              Nome da clínica <span className="text-ink-faint">(se não estiver na lista)</span>
            </label>
            <input id={`${id}-clinica`} name="clinica" className="field" maxLength={200} />
          </div>
        </div>
      )}

      <div>
        <label className="label" htmlFor={`${id}-observacao`}>
          Observação <span className="text-ink-faint">(opcional)</span>
        </label>
        <textarea
          id={`${id}-observacao`}
          name="observacao"
          className="field"
          rows={2}
          maxLength={TEXTO_MAX}
          placeholder="Fica no histórico"
        />
      </div>

      <Rodape rotulo="Registrar resposta" ocupado="Registrando…" pendente={pendente} estado={estado} />
    </form>
  );
}

// ---------------------------------------------------------------------------
// 3 · Resposta do supervisor (confirmando_supervisor)
// ---------------------------------------------------------------------------

export function FormularioRespostaSupervisor({ item, aoConcluir }: { item: ItemAberto; aoConcluir?: AoConcluir }) {
  return (
    <ComEnvio itemId={item.item_id}>
      {(irmao) => <RespostaSupervisor item={item} irmao={irmao} aoConcluir={aoConcluir} />}
    </ComEnvio>
  );
}

function RespostaSupervisor({
  item,
  irmao,
  aoConcluir,
}: {
  item: ItemAberto;
  irmao: ItemEnvio | null;
  aoConcluir?: AoConcluir;
}) {
  const { estado, pendente, enviar, temPainel } = useFormularioAcao(registrarRespostaSupervisor, aoConcluir);
  const [aceitou, setAceitou] = useState<"1" | "0" | null>(null);
  const id = useId();
  if (estado?.ok) return <Sucesso estado={estado} temPainel={temPainel} />;

  const sugestaoPassou = !!item.data_sugerida_qsms && item.data_sugerida_qsms < hojeIso();

  return (
    <form onSubmit={enviar} className="grid gap-4" aria-busy={pendente}>
      <input type="hidden" name="item_id" value={item.item_id} />
      {irmao && <input type="hidden" name="irmao_id" value={irmao.item_id} />}

      <Contexto>
        O QSMS sugeriu{" "}
        <strong className="font-medium tabular">{formatarData(item.data_sugerida_qsms)}</strong>. Confirme com o
        supervisor e registre a resposta.
        {irmao && <> Vale também para {nomeDoExame(irmao.requisito)} (enviado junto).</>}
      </Contexto>

      <fieldset className="border-0 p-0 m-0 grid gap-1">
        <legend className="label mb-1">O que o supervisor respondeu</legend>
        <label className={`flex items-start gap-2.5 text-label min-h-[42px] py-1.5 ${sugestaoPassou ? "" : "cursor-pointer"}`}>
          <input
            type="radio"
            name="aceitou"
            value="1"
            className="size-4 mt-0.5 shrink-0"
            required
            disabled={sugestaoPassou}
            checked={aceitou === "1"}
            onChange={() => setAceitou("1")}
          />
          <span>
            <span className="font-medium">Supervisor aceitou</span>
            <span className="block text-caption text-ink-faint">
              {sugestaoPassou
                ? "A data sugerida já passou. Informe uma nova data ao QSMS."
                : "Agenda na data sugerida. Sem e-mail: só registra no GIRO."}
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2.5 text-label min-h-[42px] py-1.5 cursor-pointer">
          <input
            type="radio"
            name="aceitou"
            value="0"
            className="size-4 mt-0.5 shrink-0"
            required
            checked={aceitou === "0"}
            onChange={() => setAceitou("0")}
          />
          <span>
            <span className="font-medium">Supervisor recusou</span>
            <span className="block text-caption text-ink-faint">
              Informe uma nova data: ela vai ao QSMS e o e-mail abre pronto.
            </span>
          </span>
        </label>
      </fieldset>

      {aceitou === "0" && (
        <div>
          <label className="label" htmlFor={`${id}-nova`}>Nova data para o QSMS</label>
          <input id={`${id}-nova`} name="nova_data" type="date" className="field" required min={hojeIso()} />
        </div>
      )}

      <div>
        <label className="label" htmlFor={`${id}-observacao`}>
          Observação <span className="text-ink-faint">(opcional)</span>
        </label>
        <textarea
          id={`${id}-observacao`}
          name="observacao"
          className="field"
          rows={2}
          maxLength={TEXTO_MAX}
          placeholder="Fica no histórico"
        />
      </div>

      <Rodape
        rotulo={aceitou === "0" ? "Registrar e abrir e-mail" : "Registrar resposta"}
        ocupado="Registrando…"
        pendente={pendente}
        estado={estado}
      />
    </form>
  );
}

// ---------------------------------------------------------------------------
// 4 · Reenviar o e-mail ao QSMS (data_proposta)
// ---------------------------------------------------------------------------

export function FormularioReenviarEmail({ item, aoConcluir }: { item: ItemAberto; aoConcluir?: AoConcluir }) {
  return (
    <ComEnvio itemId={item.item_id}>
      {(irmao) => <ReenviarEmail item={item} irmao={irmao} aoConcluir={aoConcluir} />}
    </ComEnvio>
  );
}

function ReenviarEmail({
  item,
  irmao,
  aoConcluir,
}: {
  item: ItemAberto;
  irmao: ItemEnvio | null;
  aoConcluir?: AoConcluir;
}) {
  const { estado, pendente, enviar, temPainel } = useFormularioAcao(reenviarEmailQsms, aoConcluir);
  if (estado?.ok) return <Sucesso estado={estado} temPainel={temPainel} />;

  return (
    <form onSubmit={enviar} className="grid gap-4" aria-busy={pendente}>
      <input type="hidden" name="item_id" value={item.item_id} />
      {irmao && <input type="hidden" name="irmao_id" value={irmao.item_id} />}

      <Contexto>
        Anota o reenvio no histórico e abre o e-mail de novo, com a data{" "}
        <strong className="font-medium tabular">{formatarData(item.data_liberacao_proposta)}</strong>. O prazo do
        QSMS não recomeça.
        {irmao && <> Vale também para {nomeDoExame(irmao.requisito)} (enviado junto).</>}
      </Contexto>

      <Rodape rotulo="Registrar e abrir e-mail" ocupado="Registrando…" pendente={pendente} estado={estado} />
    </form>
  );
}

// ---------------------------------------------------------------------------
// 5 · Andamento e tratativa do inapto
// ---------------------------------------------------------------------------

function CampoTexto({
  id,
  rotulo,
  opcional = false,
  ajuda,
  placeholder,
}: {
  id: string;
  rotulo: string;
  opcional?: boolean;
  ajuda?: string;
  placeholder?: string;
}) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        {rotulo} {opcional && <span className="text-ink-faint">(opcional)</span>}
      </label>
      <textarea
        id={id}
        name="texto"
        className="field"
        rows={3}
        required={!opcional}
        minLength={opcional ? undefined : 3}
        maxLength={TEXTO_MAX}
        placeholder={placeholder}
        aria-describedby={ajuda ? `${id}-ajuda` : undefined}
      />
      {ajuda && (
        <p id={`${id}-ajuda`} className="text-caption text-ink-faint mt-1">
          {ajuda}
        </p>
      )}
    </div>
  );
}

export function FormularioAndamento({ item, aoConcluir }: { item: ItemAberto; aoConcluir?: AoConcluir }) {
  const { estado, pendente, enviar, temPainel } = useFormularioAcao(registrarAndamento, aoConcluir);
  const id = useId();
  if (estado?.ok) return <Sucesso estado={estado} temPainel={temPainel} />;

  return (
    <form onSubmit={enviar} className="grid gap-4" aria-busy={pendente}>
      <input type="hidden" name="item_id" value={item.item_id} />
      <Contexto>Anotação com a data de hoje no histórico. Não muda a etapa do item.</Contexto>
      <CampoTexto id={`${id}-texto`} rotulo="O que andou" placeholder="Ex.: conversei com o médico, aguardo laudo" />
      <Rodape rotulo="Registrar andamento" ocupado="Registrando…" pendente={pendente} estado={estado} />
    </form>
  );
}

export function FormularioEnviarTratativa({ item, aoConcluir }: { item: ItemAberto; aoConcluir?: AoConcluir }) {
  const { estado, pendente, enviar, temPainel } = useFormularioAcao(enviarTratativaQsms, aoConcluir);
  const id = useId();
  if (estado?.ok) return <Sucesso estado={estado} temPainel={temPainel} />;

  return (
    <form onSubmit={enviar} className="grid gap-4" aria-busy={pendente}>
      <input type="hidden" name="item_id" value={item.item_id} />
      <Contexto>O texto vai no e-mail ao QSMS e fica no histórico. O e-mail abre pronto depois de registrar.</Contexto>
      <CampoTexto
        id={`${id}-texto`}
        rotulo="O que foi resolvido"
        ajuda={`Até ${TEXTO_MAX} caracteres. Sem CPF.`}
      />
      <Rodape rotulo="Registrar e abrir e-mail" ocupado="Registrando…" pendente={pendente} estado={estado} />
    </form>
  );
}

export function FormularioTratativaDevolvida({ item, aoConcluir }: { item: ItemAberto; aoConcluir?: AoConcluir }) {
  const { estado, pendente, enviar, temPainel } = useFormularioAcao(tratativaDevolvida, aoConcluir);
  const id = useId();
  if (estado?.ok) return <Sucesso estado={estado} temPainel={temPainel} />;

  return (
    <form onSubmit={enviar} className="grid gap-4" aria-busy={pendente}>
      <input type="hidden" name="item_id" value={item.item_id} />
      <Contexto>O QSMS não aceitou a tratativa. O item volta para “Inapto — em tratativa”.</Contexto>
      <CampoTexto id={`${id}-texto`} rotulo="O que o QSMS pediu" opcional placeholder="Fica no histórico" />
      <Rodape rotulo="Registrar" ocupado="Registrando…" pendente={pendente} estado={estado} />
    </form>
  );
}

// ---------------------------------------------------------------------------
// Mover a etapa à mão, pulando passos (pedido de Matheus, 08/12/2026)
// ---------------------------------------------------------------------------

const ROTULO_DA_DATA: Partial<Record<Etapa, string>> = {
  data_proposta: "Data enviada ao QSMS",
  confirmando_supervisor: "Data sugerida pelo QSMS",
  agendado: "Data do exame",
  enviado_clinica: "Dia em que o exame foi feito",
};

/** A data que o item já tem e que serve para o destino; senão, campo vazio. */
function dataInicial(item: ItemAberto, destino: Etapa): string {
  const hoje = hojeIso();
  const conhecida = item.data_agendada ?? item.data_sugerida_qsms ?? item.data_liberacao_proposta ?? "";
  if (destino === "agendado") return conhecida;
  if (destino === "enviado_clinica") return conhecida && conhecida <= hoje ? conhecida : hoje;
  return conhecida >= hoje ? conhecida : "";
}

export function FormularioMover({ item, aoConcluir }: { item: ItemAberto; aoConcluir?: AoConcluir }) {
  const { estado, pendente, enviar, temPainel } = useFormularioAcao(moverEtapa, aoConcluir);
  const [destino, setDestino] = useState<Etapa | null>(null);
  const id = useId();
  if (estado?.ok) return <Sucesso estado={estado} temPainel={temPainel} />;

  const inapto = item.etapa === "inapto_em_tratativa" || item.etapa === "tratativa_com_qsms";

  return (
    <form onSubmit={enviar} className="grid gap-4" aria-busy={pendente}>
      <input type="hidden" name="item_id" value={item.item_id} />

      <Contexto>
        Está em “{ETAPA_ROTULO[item.etapa]}”. Nenhum e-mail é enviado; a mudança fica no histórico.
        {inapto && " Quem está inapto só alterna entre as etapas da tratativa."}
      </Contexto>

      <fieldset className="grid gap-2 m-0 p-0 border-0">
        <legend className="label">Mover para</legend>
        {destinosDeMover(item.etapa).map((etapa) => (
          <label key={etapa} className="flex items-center gap-2.5 text-label cursor-pointer">
            <input
              type="radio"
              name="etapa"
              value={etapa}
              required
              checked={destino === etapa}
              onChange={() => setDestino(etapa)}
              className="size-4 shrink-0"
            />
            <span>{ETAPA_ROTULO[etapa]}</span>
          </label>
        ))}
      </fieldset>

      {destino && moverPedeData(destino) && (
        <div>
          <label className="label" htmlFor={`${id}-data`}>{ROTULO_DA_DATA[destino]}</label>
          <input
            // Trocar de destino recomeça o campo com a data que vale para ele.
            key={destino}
            id={`${id}-data`}
            name="data"
            type="date"
            className="field"
            required
            min={destino === "data_proposta" || destino === "confirmando_supervisor" ? hojeIso() : undefined}
            max={destino === "enviado_clinica" ? hojeIso() : undefined}
            defaultValue={dataInicial(item, destino)}
          />
        </div>
      )}

      <div>
        <label className="label" htmlFor={`${id}-observacao`}>
          Observação <span className="text-ink-faint">(opcional)</span>
        </label>
        <textarea
          id={`${id}-observacao`}
          name="observacao"
          className="field"
          rows={2}
          maxLength={TEXTO_MAX}
          placeholder="Fica no histórico"
        />
      </div>

      <Rodape rotulo="Mover" ocupado="Movendo…" pendente={pendente} estado={estado} />
    </form>
  );
}
