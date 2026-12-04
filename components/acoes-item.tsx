import { Aviso } from "@/components/aviso";
import { FormularioConcluir } from "@/components/formulario-concluir";
import { FormularioCemig } from "@/components/formulario-cemig";
import { FormularioEncerrarInapto, FormularioCancelar } from "@/components/formularios-item";
import { FormularioResultado } from "@/components/radar/formulario-resultado";
import {
  FormularioAndamento,
  FormularioEnviarData,
  FormularioEnviarTratativa,
  FormularioReenviarEmail,
  FormularioRespostaQsms,
  FormularioRespostaSupervisor,
  FormularioTratativaDevolvida,
  ProvedorEmailPronto,
} from "@/components/radar/formularios-acompanhamento";
import { FormularioComparecimento } from "@/components/formulario-comparecimento";
import { acoesDaEtapa } from "@/lib/acoes-etapa";
import { DESFECHO_ROTULO, formatarData, formatarDataHora } from "@/lib/dominio";
import type { Clinica, ItemAberto, Papel } from "@/lib/tipos";

/**
 * As ações permitidas pelo estado atual (plano da Fase 1, seção 10).
 *
 * Um lugar só, usado pela tela do item e pela aba ASO do colaborador. Duas
 * cópias desta lista divergiriam no primeiro estado novo — e já divergiram uma
 * vez antes deste componente existir.
 */

function Cartao({
  titulo,
  descricao,
  children,
}: {
  titulo: string;
  descricao?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="card">
      <h2 className="text-[1.0625rem] mb-1">{titulo}</h2>
      {descricao && <p className="text-ink-muted text-label mb-4">{descricao}</p>}
      {children}
    </div>
  );
}

export function AcoesItem({
  item,
}: {
  item: ItemAberto;
  /** Sem uso desde o acompanhamento sem QSMS (0028); mantidos para os chamadores atuais. */
  clinicas?: Clinica[];
  papel?: Papel;
}) {
  return (
    // O provedor guarda o e-mail pronto fora dos formulários: depois do registro a
    // etapa muda, a página revalida e o formulário da etapa antiga some.
    <ProvedorEmailPronto>
      {item.limite_marcacao_estourado && item.etapa !== "aguardando_documento" && (
        <Aviso tom="forte" titulo="Prazo de marcação vencido">
          O limite para marcar era {formatarData(item.data_limite_marcar)} — sete
          dias antes do vencimento. Marcar depois disso já não deixa margem para
          remarcação se a clínica falhar.
        </Aviso>
      )}

      {item.etapa === "previsto" && (
        <Cartao
          titulo="Enviar data ao QSMS"
          descricao="Combine o dia com o supervisor e registre aqui a data enviada. O e-mail ao QSMS abre pronto."
        >
          <FormularioEnviarData item={item} />
        </Cartao>
      )}

      {item.etapa === "data_proposta" && (
        <>
          <Cartao
            titulo="Registrar resposta do QSMS"
            descricao={
              <>
                Data enviada ao QSMS:{" "}
                <strong className="font-medium tabular">{formatarData(item.data_liberacao_proposta)}</strong>.
              </>
            }
          >
            <FormularioRespostaQsms item={item} />
          </Cartao>
          <Cartao titulo="Reenviar e-mail ao QSMS">
            <FormularioReenviarEmail item={item} />
          </Cartao>
        </>
      )}

      {item.etapa === "confirmando_supervisor" && (
        <Cartao
          titulo="Registrar resposta do supervisor"
          descricao="O QSMS sugeriu outra data. Confirme com o supervisor por fora do GIRO e registre a resposta."
        >
          <FormularioRespostaSupervisor item={item} />
        </Cartao>
      )}

      {item.etapa === "agendado" && (
        <>
          {/* Sem o passo "Enviar à clínica" (18/11/2026): depois do exame, o
              resultado é registrado direto daqui; o servidor grava o envio junto. */}
          <Cartao
            titulo="Registrar resultado"
            descricao={
              <>
                Exame marcado para {formatarData(item.data_agendada)}
                {item.dados_informados_em
                  ? `; dados passados à supervisão em ${formatarDataHora(item.dados_informados_em)}`
                  : ""}
                . Depois do exame, registre o que aconteceu. Só “fez e apto” encerra o ciclo, e já com o ASO anexado.
              </>
            }
          >
            <FormularioResultado item={item} />
          </Cartao>
          {/* O "Registrar falta" do menu da linha do Radar. */}
          <Cartao titulo="O colaborador faltou?">
            <FormularioComparecimento itemId={item.item_id} />
          </Cartao>
        </>
      )}

      {item.etapa === "enviado_clinica" && (
        // O mesmo formulário da janela do Radar: a ficha e a lista não podem
        // registrar o resultado de dois jeitos diferentes.
        <Cartao
          titulo={acoesDaEtapa(item.etapa).principal?.rotulo ?? "Registrar resultado"}
          descricao="Só “fez e apto” encerra o ciclo, e já com o ASO anexado."
        >
          <FormularioResultado item={item} />
        </Cartao>
      )}

      {item.etapa === "aguardando_documento" && (
        <Cartao
          titulo={acoesDaEtapa(item.etapa).principal?.rotulo ?? "Anexar ASO e concluir"}
          descricao="O ASO é obrigatório: sem o documento anexado, o resultado apto não conclui o item. O relógio de 12 meses parte da data de realização do exame."
        >
          <FormularioConcluir item={item} />
        </Cartao>
      )}

      {item.etapa === "inapto_em_tratativa" && (
        <>
          <Aviso tom="forte" titulo="Processo travado — colaborador inapto">
            {item.desfecho ? `${DESFECHO_ROTULO[item.desfecho]}. ` : ""}
            O ciclo não foi cumprido: a validade não foi atualizada e nenhum
            processo novo é aberto. O colaborador permanece bloqueado até um
            novo ASO apto ou uma resolução explícita.
          </Aviso>
          <Cartao titulo="Enviar ao QSMS" descricao="Conte o que foi resolvido. O e-mail ao QSMS abre pronto.">
            <FormularioEnviarTratativa item={item} />
          </Cartao>
          <Cartao titulo="Registrar andamento">
            <FormularioAndamento item={item} />
          </Cartao>
          <Cartao titulo="Registrar resultado apto" descricao="Novo ASO apto, anexado: conclui o item.">
            <FormularioResultado item={item} />
          </Cartao>
          <FormularioEncerrarInapto item={item} />
        </>
      )}

      {item.etapa === "tratativa_com_qsms" && (
        <>
          <Cartao titulo="QSMS pediu mais" descricao="O QSMS devolveu a tratativa para o item voltar a “Inapto — em tratativa”.">
            <FormularioTratativaDevolvida item={item} />
          </Cartao>
          <Cartao titulo="Registrar andamento">
            <FormularioAndamento item={item} />
          </Cartao>
          <Cartao titulo="Registrar resultado apto" descricao="Novo ASO apto, anexado: conclui o item.">
            <FormularioResultado item={item} />
          </Cartao>
        </>
      )}

      <FormularioCemig itemId={item.item_id} atual={item.comunicado_cemig_em} />

      {item.etapa !== "inapto_em_tratativa" && <FormularioCancelar itemId={item.item_id} />}
    </ProvedorEmailPronto>
  );
}
