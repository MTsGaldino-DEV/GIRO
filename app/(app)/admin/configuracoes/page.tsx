import type { Metadata } from "next";
import { exigirAdmin } from "@/lib/perfil";
import { criarClienteServidor } from "@/lib/supabase/server";
import { buscarDestinoQsms } from "@/lib/configuracoes";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { FormularioConfiguracoes } from "./formulario-configuracoes";

export const metadata: Metadata = { title: "Configurações" };
export const dynamic = "force-dynamic";

/** Administração → Configurações: e-mail do QSMS (e cópia) usado nos e-mails prontos. Só admin. */
export default async function PaginaConfiguracoes() {
  await exigirAdmin();
  const supabase = await criarClienteServidor();
  // Erro de leitura (tabela ainda não existe) vira campos vazios.
  const destino = await buscarDestinoQsms(supabase);

  return (
    <div className="max-w-[1280px] mx-auto">
      <CabecalhoPagina
        titulo="Configurações"
        descricao="Para quem vão os e-mails prontos ao QSMS. O botão abre a mensagem no Outlook de quem clicou."
      />
      <div className="card">
        <h2 className="text-[1.0625rem] mb-3">E-mail do QSMS</h2>
        <FormularioConfiguracoes emailQsms={destino.para ?? ""} emailQsmsCopia={destino.copia ?? ""} />
      </div>
    </div>
  );
}
