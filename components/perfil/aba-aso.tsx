"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { criarClienteNavegador } from "@/lib/supabase/browser";
import { Aviso, Vazio } from "@/components/aviso";
import { LinksDocumento } from "@/components/links-documento";
import { AcoesItem } from "@/components/acoes-item";
import { formatarData, RESULTADO_ROTULO, ETAPA_ROTULO, ehExameLancavel } from "@/lib/dominio";
import { carregarExames, type EventoColaborador } from "@/lib/consulta-colaborador";
import type { Clinica, ItemAberto } from "@/lib/tipos";
import { DataExameEditavel } from "./data-exame-editavel";
import { ExcluirExame } from "./excluir-exame";
import { TipoExameEditavel } from "./tipo-exame-editavel";
import { usePerfilColaborador } from "./contexto";
import { LancarExameAnterior, type RequisitoLancavel } from "./lancar-exame-anterior";

/**
 * Aba ASO do painel.
 *
 * A máquina de estados NÃO é reimplementada aqui: `<AcoesItem>` é o mesmo
 * componente que a página cheia usa, com os mesmos formulários chamando as
 * mesmas Server Actions de `app/(app)/qsms/acoes.ts`. Etapas, SLA, transições e
 * regras de desfecho continuam exatamente onde estavam.
 *
 * O que muda é só de onde vêm os dados de leitura: consulta no navegador em vez
 * de Server Component, porque o painel não tem rota própria para renderizar do
 * servidor.
 */
export function AbaAso({
  colaboradorId,
  item,
  aoAtualizar,
}: {
  colaboradorId: string;
  item: ItemAberto | null;
  /** Recarrega o cabeçalho do painel: corrigir uma data move o vencimento. */
  aoAtualizar?: () => void;
}) {
  const { papel } = usePerfilColaborador();
  const [eventos, setEventos] = useState<EventoColaborador[]>([]);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [clinicas, setClinicas] = useState<Clinica[]>([]);
  const [requisitos, setRequisitos] = useState<RequisitoLancavel[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [versao, setVersao] = useState(0);
  // A tabela é recarregada depois de uma correção e a linha editada remonta;
  // a mensagem da correção (ex.: "Voltou para a fila do GESET.") fica aqui.
  const [avisoCorrecao, setAvisoCorrecao] = useState<string | null>(null);

  const aoCorrigir = useCallback(
    (mensagem?: string) => {
      setAvisoCorrecao(mensagem ?? null);
      setVersao((v) => v + 1);
      aoAtualizar?.();
    },
    [aoAtualizar]
  );

  useEffect(() => {
    let ativo = true;
    const supabase = criarClienteNavegador();
    setCarregando(true);

    Promise.all([
      carregarExames(supabase, colaboradorId),
      supabase.from("clinicas").select("*").eq("ativo", true).order("nome"),
      supabase.from("tipos_requisito").select("id, nome").eq("ativo", true).order("nome"),
    ]).then(([exames, { data: clinicasBrutas }, { data: tiposBrutos }]) => {
      if (!ativo) return;
      setEventos(exames.eventos);
      setLinks(exames.links);
      setClinicas((clinicasBrutas ?? []) as Clinica[]);
      setRequisitos(((tiposBrutos ?? []) as RequisitoLancavel[]).filter((t) => ehExameLancavel(t.nome)));
      setCarregando(false);
    });

    return () => {
      ativo = false;
    };
  }, [colaboradorId, versao]);

  return (
    <div className="grid gap-4">
      {item ? (
        <>
          <AcoesItem item={item} clinicas={clinicas} papel={papel} />
          <p className="text-caption text-ink-faint m-0">
            Etapa atual: {ETAPA_ROTULO[item.etapa]}. A visão focada deste ciclo,
            com a linha do tempo, está em{" "}
            <Link href={`/qsms/item/${item.item_id}`}>abrir o item</Link>.
          </p>
        </>
      ) : (
        <Aviso titulo="Nenhum ciclo em aberto">
          O item é criado automaticamente quando o vencimento entra na janela de
          90 dias, ou pelo botão &ldquo;Gerar itens&rdquo; no painel.
        </Aviso>
      )}

      <LancarExameAnterior
        colaboradorId={colaboradorId}
        requisitos={requisitos}
        aoRegistrar={aoCorrigir}
      />

      <div className="card">
        <h3 className="mb-1">Exames realizados</h3>
        <p className="text-ink-muted text-label mb-3">
          Data ou tipo errado? Use o lápis. O vencimento é recalculado e a correção fica no histórico.
          Exame de retorno ao trabalho não conta para o vencimento: a pessoa continua precisando do periódico.
        </p>
        {avisoCorrecao && (
          <p role="status" className="text-label mb-3">
            {avisoCorrecao}
          </p>
        )}

        {carregando ? (
          <div className="esqueleto h-24" aria-busy="true" />
        ) : eventos.length === 0 ? (
          <Vazio>Nenhum exame registrado.</Vazio>
        ) : (
          <div className="overflow-x-auto">
            <table className="tabela" style={{ minWidth: 860 }}>
              <caption className="sr-only">Histórico de exames</caption>
              <thead>
                <tr>
                  <th scope="col">Documento</th>
                  <th scope="col">Requisito</th>
                  <th scope="col">Tipo</th>
                  <th scope="col">Realizado</th>
                  <th scope="col">Venceu/vence</th>
                  <th scope="col">Resultado</th>
                  <th scope="col">Clínica</th>
                  <th scope="col"><span className="sr-only">Arquivo</span></th>
                </tr>
              </thead>
              <tbody>
                {eventos.map((evento) => (
                  <tr key={evento.id}>
                    <td className="tabular">
                      <DataExameEditavel
                        eventoId={evento.id}
                        campo="data_documento"
                        valor={evento.data_documento}
                        aoSalvar={aoCorrigir}
                      />
                      {evento.estimado && (
                        <span className="block text-caption text-ink-faint">data estimada</span>
                      )}
                    </td>
                    <td className="text-label">{evento.requisito}</td>
                    <td className="text-label">
                      <TipoExameEditavel eventoId={evento.id} valor={evento.tipo_exame} aoSalvar={aoCorrigir} />
                    </td>
                    <td className="tabular">
                      <DataExameEditavel
                        eventoId={evento.id}
                        campo="data_realizado"
                        valor={evento.data_realizado}
                        aoSalvar={aoCorrigir}
                      />
                    </td>
                    <td className="tabular">{formatarData(evento.vencia_em)}</td>
                    <td className="text-label">
                      {RESULTADO_ROTULO[evento.resultado] ?? evento.resultado}
                    </td>
                    <td className="text-label">{evento.clinica ?? "—"}</td>
                    <td>
                      <div className="flex items-center gap-3 whitespace-nowrap">
                        <LinksDocumento
                          url={links[evento.id]}
                          requisito={evento.requisito}
                          dataDocumento={evento.data_documento}
                          caminho={evento.documento_url}
                        />
                        {papel === "admin" && (
                          <ExcluirExame
                            eventoId={evento.id}
                            requisito={evento.requisito}
                            dataDocumento={evento.data_documento}
                            aoExcluir={aoCorrigir}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
