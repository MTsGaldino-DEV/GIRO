"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { acoesDaEtapa, destinosDeMover, type AcaoLinha, type IdAcao } from "@/lib/acoes-etapa";
import { ehVezDe } from "@/lib/dominio";
import { usePerfilColaborador } from "@/components/perfil/contexto";
import { IconeFechar, IconeReticencias } from "@/components/icones";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FormularioConcluir } from "@/components/formulario-concluir";
import {
  FormularioCancelar,
  FormularioEncerrarInapto,
  type AoConcluir,
} from "@/components/formularios-item";
import { FormularioResultado } from "@/components/radar/formulario-resultado";
import {
  FormularioAndamento,
  FormularioEnviarData,
  FormularioEnviarTratativa,
  FormularioMover,
  FormularioReenviarEmail,
  FormularioRespostaQsms,
  FormularioRespostaSupervisor,
  FormularioTratativaDevolvida,
  ProvedorEmailPronto,
} from "@/components/radar/formularios-acompanhamento";
import { FormularioComparecimento } from "@/components/formulario-comparecimento";
import type { ItemAberto } from "@/lib/tipos";

/** Ações que abrem janela. Perfil e histórico abrem o painel do colaborador. */
type AcaoComJanela = Exclude<IdAcao, "perfil" | "historico"> | "mover";

/**
 * Botão principal da etapa, "Mover" (pula etapas, sem e-mail) e menu "⋮" com o
 * resto, numa célula da linha do Radar (spec 2026-11-13-telas-e-fluxo, seção 7; mapa em lib/acoes-etapa.ts).
 *
 * Cada ação abre o formulário que já existe na ficha do item, numa janela
 * sobre a lista: a pessoa não perde a posição na fila. Ao dar certo, a janela
 * fecha e `aoConcluir` recarrega a lista com a mensagem do servidor.
 *
 * Quem pode fazer o quê continua no banco (admin, QSMS e supervisor operam a
 * UEN inteira). Os formulários do acompanhamento com o QSMS
 * (components/radar/formularios-acompanhamento.tsx) devolvem o e-mail pronto;
 * a janela fica aberta com ele e só atualiza a lista ao fechar.
 */
export function AcoesLinha({ item, aoConcluir }: { item: ItemAberto; aoConcluir: AoConcluir }) {
  const { abrir: abrirPerfil, papel } = usePerfilColaborador();
  const [aberta, setAberta] = useState<AcaoComJanela | null>(null);
  const { principal, secundarias } = acoesDaEtapa(item.etapa);

  // A janela abre sem `DialogTrigger`, e o Radix devolve o foco ao trigger
  // dele ao fechar — sem um, o foco caía no <body> e quem usa teclado perdia a
  // linha. Volta para quem abriu: o botão principal, o "Mover" ou o "⋮".
  const botaoPrincipal = useRef<HTMLButtonElement>(null);
  const botaoMenu = useRef<HTMLButtonElement>(null);
  const botaoMover = useRef<HTMLButtonElement>(null);
  const quemAbriu = useRef(botaoPrincipal);

  const doMenu = secundarias.filter((a) => a.id !== "cancelar");
  const cancelar = secundarias.find((a) => a.id === "cancelar");

  // Um registro que abriu o e-mail já mudou o item no servidor, mas a lista só é
  // atualizada quando a janela fecha (a linha pode sair da aba e levar o e-mail junto).
  const aguardandoAtualizar = useRef<string | null>(null);

  // Estável: os formulários avisam a conclusão num efeito que depende dela.
  const concluir = useCallback(
    (mensagem: string) => {
      aguardandoAtualizar.current = null;
      setAberta(null);
      aoConcluir(mensagem);
    },
    [aoConcluir]
  );

  const emailAberto = useCallback((mensagem: string) => {
    aguardandoAtualizar.current = mensagem;
  }, []);

  function aoMudarJanela(estado: boolean) {
    if (estado) return;
    setAberta(null);
    const pendente = aguardandoAtualizar.current;
    if (pendente !== null) {
      aguardandoAtualizar.current = null;
      aoConcluir(pendente);
    }
  }

  function escolher(acao: AcaoLinha, peloMenu: boolean) {
    if (acao.id === "perfil") abrirPerfil(item.colaborador_id);
    else if (acao.id === "historico") abrirPerfil(item.colaborador_id, "historico");
    else {
      quemAbriu.current = peloMenu ? botaoMenu : botaoPrincipal;
      setAberta(acao.id);
    }
  }

  const [copiado, setCopiado] = useState(false);
  function copiarLink() {
    navigator.clipboard.writeText(`${window.location.origin}/qsms/item/${item.item_id}`);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 1500);
  }

  const rotuloAberta =
    aberta === "mover" ? "Mover etapa" : [principal, ...secundarias].find((a) => a?.id === aberta)?.rotulo;

  return (
    <div className="flex items-center justify-end gap-1.5 flex-wrap md:flex-nowrap">
      {principal && (
        <button
          ref={botaoPrincipal}
          type="button"
          // Cheio só na linha que é a vez de quem olha; contornado nas demais.
          className={`btn ${ehVezDe(papel, item.dono) ? "btn--primary" : "btn--secondary"} btn--sm whitespace-nowrap`}
          onClick={() => escolher(principal, false)}
          aria-label={`${principal.rotulo} — ${item.nome}`}
        >
          {principal.rotulo}
        </button>
      )}

      {destinosDeMover(item.etapa).length > 0 && (
        <button
          ref={botaoMover}
          type="button"
          className="btn btn--secondary btn--sm whitespace-nowrap"
          onClick={() => {
            quemAbriu.current = botaoMover;
            setAberta("mover");
          }}
          aria-label={`Mover etapa — ${item.nome}`}
        >
          Mover
        </button>
      )}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            ref={botaoMenu}
            type="button"
            className="btn btn--secondary btn--icone"
            aria-label={`Mais ações — ${item.nome}`}
            title={copiado ? "Link copiado!" : undefined}
          >
            <IconeReticencias />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {doMenu.map((a) => (
            <DropdownMenuItem key={a.id} onSelect={() => escolher(a, true)}>
              {a.rotulo}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href={`/qsms/item/${item.item_id}`}>Abrir ficha do item</Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={copiarLink}>Copiar link do item</DropdownMenuItem>
          {cancelar && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => escolher(cancelar, true)}>
                {cancelar.rotulo}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={aberta !== null} onOpenChange={aoMudarJanela}>
        {aberta && (
          <DialogContent
            lado="centro"
            onCloseAutoFocus={(evento) => {
              evento.preventDefault();
              quemAbriu.current.current?.focus();
            }}
          >
            <DialogHeader>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <DialogTitle>{rotuloAberta}</DialogTitle>
                  <DialogDescription className="truncate">
                    {item.nome} · {item.requisito}
                  </DialogDescription>
                </div>
                <DialogClose className="dialogo__fechar" aria-label="Fechar">
                  <IconeFechar />
                </DialogClose>
              </div>
            </DialogHeader>
            <DialogBody>
              <ProvedorEmailPronto aoMostrar={emailAberto} aoFechar={concluir}>
                <ConteudoAcao acao={aberta} item={item} aoConcluir={concluir} />
              </ProvedorEmailPronto>
            </DialogBody>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

/** Uma frase de contexto acima do formulário; o resto fica no próprio formulário. */
function Contexto({ children }: { children: React.ReactNode }) {
  return <p className="text-label text-ink-muted mt-0 mb-4">{children}</p>;
}

function ConteudoAcao({
  acao,
  item,
  aoConcluir,
}: {
  acao: AcaoComJanela;
  item: ItemAberto;
  aoConcluir: AoConcluir;
}) {
  switch (acao) {
    case "mover":
      return <FormularioMover item={item} aoConcluir={aoConcluir} />;

    case "enviar_data_qsms":
      return <FormularioEnviarData item={item} aoConcluir={aoConcluir} />;

    case "registrar_resposta_qsms":
      return <FormularioRespostaQsms item={item} aoConcluir={aoConcluir} />;

    case "supervisor_respondeu":
      return <FormularioRespostaSupervisor item={item} aoConcluir={aoConcluir} />;

    case "reenviar_email_qsms":
      return <FormularioReenviarEmail item={item} aoConcluir={aoConcluir} />;

    case "registrar_resultado":
      return <FormularioResultado item={item} aoConcluir={aoConcluir} />;

    case "concluir_documento":
      return (
        <>
          <Contexto>Item antigo, que esperava o documento. Anexe o ASO para concluir.</Contexto>
          <FormularioConcluir item={item} aoConcluir={aoConcluir} />
        </>
      );

    case "registrar_andamento":
      return <FormularioAndamento item={item} aoConcluir={aoConcluir} />;

    case "enviar_tratativa_qsms":
      return <FormularioEnviarTratativa item={item} aoConcluir={aoConcluir} />;

    case "tratativa_devolvida":
      return <FormularioTratativaDevolvida item={item} aoConcluir={aoConcluir} />;

    case "encerrar_inapto":
      return <FormularioEncerrarInapto item={item} aoConcluir={aoConcluir} embutido />;

    case "registrar_falta":
      return <FormularioComparecimento itemId={item.item_id} aoConcluir={aoConcluir} />;

    case "cancelar":
      return (
        <>
          <Contexto>O item sai do Radar. O motivo fica no histórico.</Contexto>
          <FormularioCancelar itemId={item.item_id} aoConcluir={aoConcluir} embutido />
        </>
      );
  }
}
