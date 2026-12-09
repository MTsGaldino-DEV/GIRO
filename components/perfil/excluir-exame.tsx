"use client";

import { excluirExame } from "@/app/(app)/qsms/colaborador/[id]/aso/acoes";
import { BotaoExcluir } from "@/components/botao-excluir";
import { formatarData } from "@/lib/dominio";

/** "Excluir" ao lado de Abrir/Baixar, nas duas tabelas de exames. Só para o admin. */
export function ExcluirExame({
  eventoId,
  requisito,
  dataDocumento,
  aoExcluir,
}: {
  eventoId: string;
  requisito: string;
  dataDocumento: string;
  /** No painel, recarrega a tabela; a página cheia se refaz sozinha. */
  aoExcluir?: (mensagem: string) => void;
}) {
  const nome = `${requisito} de ${formatarData(dataDocumento)}`;
  return (
    <BotaoExcluir
      acao={excluirExame}
      id={eventoId}
      nome={nome}
      confirmacao={`Excluir o exame ${nome}? O arquivo é apagado, o vencimento é recalculado e não dá para desfazer.`}
      classe="text-label text-ink-muted bg-transparent border-0 cursor-pointer p-0 hover:underline"
      aoConcluir={aoExcluir}
    />
  );
}
