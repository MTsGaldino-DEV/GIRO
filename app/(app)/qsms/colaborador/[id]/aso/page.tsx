import type { Metadata } from "next";
import Link from "next/link";
import { comOperador } from "@/lib/perfil";
import { criarClienteServidor } from "@/lib/supabase/server";
import { carregarItemAberto } from "@/lib/colaborador";
import { urlAssinada } from "@/lib/storage";
import { Aviso, Vazio } from "@/components/aviso";
import { LinksDocumento } from "@/components/links-documento";
import { formatarData, RESULTADO_ROTULO, ETAPA_ROTULO, ehExameLancavel } from "@/lib/dominio";
import { AcoesItem } from "@/components/acoes-item";
import { DataExameEditavel } from "@/components/perfil/data-exame-editavel";
import { ExcluirExame } from "@/components/perfil/excluir-exame";
import { TipoExameEditavel } from "@/components/perfil/tipo-exame-editavel";
import { LancarExameAnterior } from "@/components/perfil/lancar-exame-anterior";
import type { Clinica } from "@/lib/tipos";

export const metadata: Metadata = { title: "ASO" };
export const dynamic = "force-dynamic";

interface EventoLinha {
  id: string;
  requisito: string;
  data_realizado: string | null;
  data_documento: string;
  vencia_em: string | null;
  resultado: string;
  clinica: string | null;
  medico: string | null;
  documento_url: string | null;
  observacoes: string | null;
  estimado: boolean;
  tipo_exame: string;
}

export default async function AbaAso({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const supabase = await criarClienteServidor();
  const [perfil, [item, { data: eventosBrutos }, { data: tipos }, { data: clinicas }]] =
    await comOperador(() => Promise.all([
      carregarItemAberto(id),
      supabase
        .from("vw_eventos_colaborador")
        .select("*")
        .eq("colaborador_id", id)
        .order("data_documento", { ascending: false }),
      supabase.from("tipos_requisito").select("id, nome").eq("ativo", true).order("nome"),
      supabase.from("clinicas").select("*").eq("ativo", true).order("nome"),
    ]));

  const eventos = (eventosBrutos ?? []) as EventoLinha[];
  const requisitos = (tipos ?? []).filter((t) => ehExameLancavel(t.nome));

  // Uma URL assinada por documento, todas de uma vez. Em série isto era uma
  // ida ao Storage por exame, uma esperando a outra: um colaborador com cinco
  // ASOs pagava cinco viagens antes da página aparecer.
  const comDocumento = eventos.filter((e) => e.documento_url);
  const assinadas = await Promise.all(
    comDocumento.map((e) => urlAssinada(supabase, e.documento_url!))
  );

  const links = new Map<string, string>();
  comDocumento.forEach((evento, i) => {
    const url = assinadas[i];
    if (url) links.set(evento.id, url);
  });

  return (
    <div className="grid gap-5 max-w-[900px]">
      {item ? (
        <>
          <AcoesItem item={item} clinicas={(clinicas ?? []) as Clinica[]} papel={perfil.papel} />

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

      <LancarExameAnterior colaboradorId={id} requisitos={requisitos} />

      <div>
        <h2 className="text-[1.0625rem] mb-3">Exames realizados</h2>

        {eventos.length === 0 ? (
          <Vazio>Nenhum exame registrado.</Vazio>
        ) : (
          <div className="overflow-x-auto">
            <table className="tabela">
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
                        origem="Cadastro do colaborador"
                      />
                      {evento.estimado && (
                        <span className="block text-caption text-ink-faint">data estimada</span>
                      )}
                    </td>
                    <td className="text-label">{evento.requisito}</td>
                    <td className="text-label">
                      <TipoExameEditavel eventoId={evento.id} valor={evento.tipo_exame} />
                    </td>
                    <td className="tabular">
                      <DataExameEditavel
                        eventoId={evento.id}
                        campo="data_realizado"
                        valor={evento.data_realizado}
                        origem="Cadastro do colaborador"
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
                          url={links.get(evento.id)}
                          requisito={evento.requisito}
                          dataDocumento={evento.data_documento}
                          caminho={evento.documento_url}
                        />
                        {perfil.papel === "admin" && (
                          <ExcluirExame
                            eventoId={evento.id}
                            requisito={evento.requisito}
                            dataDocumento={evento.data_documento}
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
