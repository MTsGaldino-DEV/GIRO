import { Suspense } from "react";
import { cookies } from "next/headers";
import { exigirPerfil } from "@/lib/perfil";
import { criarClienteServidor } from "@/lib/supabase/server";
import { carregarTratamento } from "@/lib/consulta-tratamento";
import { carregarEmDia } from "@/lib/consulta-em-dia";
import { COOKIE_SIDEBAR, estaRecolhida, type ResumoEmDia } from "@/lib/sidebar";
import type { Perfil } from "@/lib/tipos";
import { Sidebar } from "@/components/sidebar";
import { ProvedorPerfilColaborador } from "@/components/perfil/contexto";
import { PainelPerfilColaborador } from "@/components/perfil/painel-perfil";
import { BarraNavegacao } from "@/components/barra-navegacao";

/** O contador do menu é enfeite útil, não pode derrubar o app: se a consulta falhar, some. */
async function contarTratamento(): Promise<number | undefined> {
  try {
    const supabase = await criarClienteServidor();
    return (await carregarTratamento(supabase)).length;
  } catch (erro) {
    console.error("Layout: falha ao contar tarefas de tratamento", erro);
    return undefined;
  }
}

/** Mesmo critério do contador do Tratamento: se a consulta falhar, o contador some. */
async function contarConferenciaAso(): Promise<number | undefined> {
  try {
    const supabase = await criarClienteServidor();
    const { count, error } = await supabase
      .from("aso_arquivos")
      .select("id", { count: "exact", head: true })
      .eq("situacao", "pendente");
    if (error) throw error;
    return count ?? 0;
  } catch (erro) {
    console.error("Layout: falha ao contar ASOs para conferir", erro);
    return undefined;
  }
}

/** O anel "Em dia" também é enfeite: se a consulta falhar, o cartão fica só com a conta. */
async function resumirEmDia(perfil: Perfil): Promise<ResumoEmDia | null> {
  try {
    const supabase = await criarClienteServidor();
    return await carregarEmDia(supabase, perfil);
  } catch (erro) {
    console.error("Layout: falha ao resumir colaboradores em dia", erro);
    return null;
  }
}

export default async function LayoutApp({ children }: { children: React.ReactNode }) {
  const perfil = await exigirPerfil();

  const [armazenamento, pendenciasTratamento, pendenciasConferenciaAso, emDia] = await Promise.all([
    cookies(),
    perfil.papel === "admin" ? contarTratamento() : undefined,
    perfil.papel === "supervisor" ? undefined : contarConferenciaAso(),
    resumirEmDia(perfil),
  ]);
  const recolhida = estaRecolhida(armazenamento.get(COOKIE_SIDEBAR)?.value);

  return (
    <ProvedorPerfilColaborador papel={perfil.papel}>
      {/* useSearchParams exige limite de Suspense para não derrubar a página
          inteira para renderização no cliente. */}
      <Suspense fallback={null}>
        <BarraNavegacao />
      </Suspense>
      <div className="app-grade">
        <Sidebar
          perfil={perfil}
          recolhidaInicial={recolhida}
          pendenciasTratamento={pendenciasTratamento}
          pendenciasConferenciaAso={pendenciasConferenciaAso}
          emDia={emDia}
        />
        <div className="app-conteudo">
          <main className="conteudo-pagina flex-1 w-full max-w-[1680px] mx-auto px-4 sm:px-6 py-6">{children}</main>
        </div>
      </div>

      <PainelPerfilColaborador />
    </ProvedorPerfilColaborador>
  );
}
