import type { Metadata } from "next";
import { exigirOperador } from "@/lib/perfil";
import { criarClienteServidor } from "@/lib/supabase/server";
import { urlAssinada } from "@/lib/storage";
import { rotuloMotivo, sugerirMotivoPeloNome, type TipoExame } from "@/lib/conferencia-aso";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { Vazio } from "@/components/aviso";
import { LinhaConferencia, ProvedorAvisoConferencia, type ArquivoConferencia } from "@/components/conferencia-aso/linha-conferencia";

export const metadata: Metadata = { title: "Conferência de exames" };
export const dynamic = "force-dynamic";

/** Quantas linhas a tela carrega de uma vez; o contador mostra o total real. */
const LIMITE = 100;

interface LinhaBruta {
  id: string;
  nome_arquivo: string;
  storage_path: string;
  data_sugerida: string | null;
  motivo: string | null;
  tipo: TipoExame;
  criado_em: string;
  colaboradores: { nome: string; matricula: number; exige_avp: boolean } | null;
  /** Exame do Radar cuja data esta linha confere (0030); null numa linha comum. */
  conferido: { data_documento: string; data_realizado: string | null } | null;
}

export default async function PaginaConferenciaAso() {
  await exigirOperador();
  const supabase = await criarClienteServidor();

  const { data, count } = await supabase
    .from("aso_arquivos")
    .select(
      "id, nome_arquivo, storage_path, data_sugerida, motivo, tipo, criado_em, colaboradores(nome, matricula, exige_avp), conferido:eventos_requisito!evento_conferido_id(data_documento, data_realizado)",
      { count: "exact" }
    )
    .eq("situacao", "pendente")
    .order("criado_em", { ascending: true })
    .limit(LIMITE);

  const linhas = (data ?? []) as unknown as LinhaBruta[];
  const total = count ?? linhas.length;

  const arquivos: ArquivoConferencia[] = await Promise.all(
    linhas.map(async (l) => ({
      id: l.id,
      colaborador: l.colaboradores?.nome ?? "Colaborador não encontrado",
      matricula: l.colaboradores?.matricula ?? null,
      nomeArquivo: l.nome_arquivo,
      tipo: l.tipo,
      motivoExameSugerido: sugerirMotivoPeloNome(l.nome_arquivo),
      exigeAvp: l.colaboradores?.exige_avp ?? false,
      caminho: l.storage_path,
      url: await urlAssinada(supabase, l.storage_path),
      dataSugerida: l.data_sugerida,
      dataArquivo: l.criado_em.slice(0, 10),
      motivo: rotuloMotivo(l.motivo),
      dataRadar: l.conferido ? (l.conferido.data_realizado ?? l.conferido.data_documento) : null,
    }))
  );

  return (
    <div className="max-w-[1280px] mx-auto">
      <CabecalhoPagina
        titulo="Conferência de exames"
        descricao="ASOs e avaliações psicológicas que aguardam conferência. Confira o tipo e a data no documento e confirme."
      />

      <ProvedorAvisoConferencia>
        <div className="card min-w-0">
          <div className="flex items-baseline justify-between gap-3 mb-2">
            <h2 className="text-[1.0625rem] m-0">Para conferir</h2>
            <span className="text-caption text-ink-faint tabular">
              {total} {total === 1 ? "pendente" : "pendentes"}
            </span>
          </div>

          {arquivos.length === 0 ? (
            <Vazio>Nada para conferir.</Vazio>
          ) : (
            <>
              <ul className="list-none p-0 m-0 divide-y divide-line">
                {arquivos.map((a) => (
                  <LinhaConferencia key={a.id} arquivo={a} />
                ))}
              </ul>
              {total > arquivos.length && (
                <p className="text-caption text-ink-faint mt-3 mb-0">
                  Mostrando os {arquivos.length} mais antigos. Os demais aparecem conforme estes forem tratados.
                </p>
              )}
            </>
          )}
        </div>
      </ProvedorAvisoConferencia>
    </div>
  );
}
