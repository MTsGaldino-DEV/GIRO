"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { criarClienteServidor } from "@/lib/supabase/server";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { exigirAdmin, exigirOperador } from "@/lib/perfil";
import { BUCKET_FOTOS } from "@/lib/colaborador";
import { BUCKET_ASOS, BUCKET_DOCUMENTOS } from "@/lib/storage";
import { hojeIso, SITUACAO_ROTULO } from "@/lib/dominio";
import { alterarSituacaoNeo, ErroNeo } from "@/lib/neo";
import { CAMPOS_COLABORADOR, type CampoColaborador } from "@/lib/campos-colaborador";
import type { Situacao } from "@/lib/tipos";

export type Acao = { ok: true; mensagem: string } | { ok: false; erro: string };

async function nomeDoSupervisor(
  supabase: Awaited<ReturnType<typeof criarClienteServidor>>,
  supervisorId: string
): Promise<string | null> {
  if (!supervisorId) return null;
  const { data } = await supabase
    .from("supervisores")
    .select("nome")
    .eq("id", supervisorId)
    .maybeSingle();
  return data?.nome ?? supervisorId;
}

/**
 * Uma linha de auditoria por campo que mudou de fato.
 *
 * Campo que o usuário abriu e salvou sem tocar não gera registro: uma trilha
 * que anota "cadastro salvo" toda vez enterra as alterações reais no meio de
 * ruído, e é justamente para achar a alteração real que ela existe.
 *
 * Falha aqui não derruba o salvamento — o dado já foi gravado, e devolver erro
 * faria o usuário salvar de novo, duplicando a alteração. O `catch` silencioso
 * é uma escolha: perder uma linha de auditoria é ruim, reverter uma edição
 * bem-sucedida por causa dela é pior.
 */
async function registrarCampos(
  supabase: Awaited<ReturnType<typeof criarClienteServidor>>,
  colaboradorId: string,
  comparacoes: { campo: string; de: string | null; para: string | null }[],
  origem: string
): Promise<void> {
  for (const { campo, de, para } of comparacoes) {
    if (de === para) continue;
    try {
      await supabase.rpc("fn_registrar_auditoria", {
        p_colaborador_id: colaboradorId,
        p_acao: "alterou",
        p_entidade: "colaborador",
        p_entidade_id: colaboradorId,
        p_campo: campo,
        p_valor_anterior: de,
        p_valor_novo: para,
        p_origem: origem,
      });
    } catch {
      // Ver o comentário acima: auditoria perdida não invalida a escrita.
    }
  }
}

// ---------------------------------------------------------------------------

/**
 * Recebe a foto já reduzida a 256px pelo navegador.
 *
 * O teto de 512 kB é a segunda barreira, não a primeira: o redimensionamento no
 * cliente é quem garante que uma foto de celular não trafegue inteira. Este
 * limite existe para o caso de alguém chamar a ação por fora do formulário.
 */
export async function salvarFoto(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const id = z.string().uuid().safeParse(formData.get("id"));
  if (!id.success) return { ok: false, erro: "Colaborador inválido." };

  const arquivo = formData.get("foto");
  if (!(arquivo instanceof File) || arquivo.size === 0) {
    return { ok: false, erro: "Escolha uma imagem." };
  }
  if (arquivo.size > 512 * 1024) {
    return { ok: false, erro: "Imagem grande demais mesmo após a redução. Tente outra." };
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(arquivo.type)) {
    return { ok: false, erro: "Formato não aceito. Envie JPG, PNG ou WebP." };
  }

  const supabase = await criarClienteServidor();

  // Caminho novo a cada envio: sobrescrever o mesmo nome deixaria a foto antiga
  // no cache do navegador e do CDN por tempo indeterminado.
  const caminho = `${id.data}/${Date.now()}.jpg`;
  const { error: erroUpload } = await supabase.storage
    .from(BUCKET_FOTOS)
    .upload(caminho, arquivo, { contentType: arquivo.type, upsert: false });

  if (erroUpload) return { ok: false, erro: `Falha ao enviar: ${erroUpload.message}` };

  const { data: anterior } = await supabase
    .from("colaboradores")
    .select("foto_url")
    .eq("id", id.data)
    .maybeSingle();

  const { error } = await supabase
    .from("colaboradores")
    .update({ foto_url: caminho })
    .eq("id", id.data);

  if (error) {
    // Banco não aceitou: remover o arquivo recém-enviado para não deixar órfão.
    await supabase.storage.from(BUCKET_FOTOS).remove([caminho]);
    return { ok: false, erro: error.message };
  }

  if (anterior?.foto_url) {
    await supabase.storage.from(BUCKET_FOTOS).remove([anterior.foto_url]);
  }

  // O caminho no bucket não diz nada a quem lê a trilha, e a foto anterior já
  // foi apagada — não há como voltar a ela. O que importa registrar é que a
  // imagem trocou, quem trocou e quando.
  try {
    await supabase.rpc("fn_registrar_auditoria", {
      p_colaborador_id: id.data,
      p_acao: anterior?.foto_url ? "alterou" : "criou",
      p_entidade: "foto",
      p_entidade_id: id.data,
      p_campo: "foto",
      p_valor_anterior: anterior?.foto_url ? "foto anterior" : null,
      p_valor_novo: "nova foto",
      p_origem: String(formData.get("origem") ?? "Cadastro do colaborador"),
    });
  } catch {
    // Mesma escolha de registrarMudancasDeCadastro: a foto já subiu e o banco
    // já aponta para ela; perder a linha de trilha não justifica desfazer isso.
  }

  revalidatePath(`/qsms/colaborador/${id.data}`, "layout");
  revalidatePath("/radar");
  return { ok: true, mensagem: "Foto atualizada." };
}

// ---------------------------------------------------------------------------

/** Só dígitos: é como a base guarda, e comparar formatos diferentes geraria
 *  uma linha de auditoria falsa a cada salvamento. */
function apenasDigitos(valor: string): string {
  return valor.replace(/\D/g, "");
}

const dataOpcional = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida.")
  .or(z.literal(""))
  .transform((v) => v || null);

const opcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

/**
 * Como cada campo é validado. Chaves iguais às de `CAMPOS_COLABORADOR`.
 *
 * Fica aqui e não no módulo compartilhado para o zod não viajar junto para o
 * navegador: o componente só precisa de rótulo e tipo de entrada.
 */
const ESQUEMAS: Record<CampoColaborador, z.ZodType> = {
  nome: z.string().trim().min(3, "Nome muito curto.").max(160),
  matricula: z.coerce
    .number({ message: "Matrícula precisa ser um número." })
    .int("Matrícula precisa ser um número inteiro.")
    .positive("Matrícula precisa ser positiva.")
    .max(2147483647),
  cpf: z
    .string()
    .transform(apenasDigitos)
    .refine((v) => v === "" || v.length === 11, "CPF precisa ter 11 dígitos.")
    .transform((v) => v || null),
  uen: opcional(120),
  data_admissao: dataOpcional,
  data_nascimento: dataOpcional,
  cargo: opcional(120),
  local: opcional(160),
  situacao: z.enum([
    "trabalhando",
    "ferias",
    "auxilio_doenca",
    "atestado",
    "afastamento",
    "outro",
  ]),
  // Caixa de seleção: marcada envia "true", desmarcada não envia nada.
  exige_avp: z
    .string()
    .transform((v) => v === "true"),
  supervisor_id: z
    .string()
    .uuid("Supervisor inválido.")
    .or(z.literal(""))
    .transform((v) => v || null),
};

/**
 * Salva um campo do cadastro, sozinho.
 *
 * A lista fechada `CAMPOS_COLABORADOR` é a barreira: sem ela, o `campo` que
 * chega do formulário escreveria qualquer coluna da tabela — `ativo`,
 * `foto_url`, `id`. Qualquer operador (admin, QSMS ou supervisor) edita
 * qualquer campo da lista; é a RLS (`colaboradores_escrita_operador`) e o
 * `exigirOperador()` abaixo que barram quem não é operador. Trocar a matrícula
 * reaponta ASOs, itens e histórico, por isso toda alteração fica na trilha,
 * com o valor anterior.
 *
 * Salvar campo a campo custa uma coisa: não existe mais "cancelar tudo". Cada
 * confirmação já gravou. Para cadastro é o comportamento certo — corrigir o
 * cargo não tem por que depender de o supervisor estar certo na mesma tela.
 */
export async function salvarCampo(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  const bruto = String(formData.get("campo") ?? "");
  if (!Object.hasOwn(CAMPOS_COLABORADOR, bruto)) {
    return { ok: false, erro: "Campo inválido." };
  }
  const campo = bruto as CampoColaborador;
  const definicao = CAMPOS_COLABORADOR[campo];

  await exigirOperador();

  const id = z.string().uuid().safeParse(formData.get("colaborador_id"));
  if (!id.success) return { ok: false, erro: "Colaborador inválido." };

  const analise = ESQUEMAS[campo].safeParse(formData.get("valor") ?? "");
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? "Valor inválido." };
  }
  const valor = analise.data as string | number | boolean | null;
  const origem = String(formData.get("origem") ?? "Cadastro do colaborador");

  const supabase = await criarClienteServidor();

  // Lê antes de escrever: depois do UPDATE o valor anterior não existe mais em
  // lugar nenhum, e é metade do que a trilha precisa registrar.
  // A seleção é montada em tempo de execução, então o parser de tipos do
  // supabase-js não consegue inferir a forma da linha — daí o cast.
  const selecao = campo === "supervisor_id" ? "supervisor_id, supervisores(nome)" : campo;
  const { data } = await supabase
    .from("colaboradores")
    .select(selecao)
    .eq("id", id.data)
    .maybeSingle();
  const antes = (data ?? null) as Record<string, unknown> | null;

  const { error } = await supabase
    .from("colaboradores")
    .update({ [campo]: valor })
    .eq("id", id.data);

  if (error) {
    // `matricula` é única na base, e a mensagem crua do Postgres cita o nome do
    // índice em vez de dizer de quem é a matrícula ocupada.
    if (error.code === "23505") {
      return { ok: false, erro: `A matrícula ${valor} já pertence a outro colaborador.` };
    }
    return { ok: false, erro: error.message };
  }

  const { de, para } = await textoDaMudanca(supabase, campo, antes, valor);
  await registrarCampos(supabase, id.data, [{ campo: definicao.auditoria, de, para }], origem);

  if (campo === "exige_avp" && de !== para) await ajustarFilaAvp(supabase, id.data, valor === true);

  revalidatePath(`/qsms/colaborador/${id.data}`, "layout");
  revalidatePath("/radar");
  revalidatePath("/colaboradores");
  return { ok: true, mensagem: `${definicao.rotulo} atualizado.` };
}

/**
 * A fila da AVP acompanha a caixa "Avaliação psicológica".
 *
 * Marcar faz a pessoa entrar no cross join de `vw_status_colaborador`; se o
 * vencimento já estiver na janela de 90 dias (ou não houver registro), o item
 * abre agora, sem esperar o cron da madrugada. Desmarcar tira a pessoa da view,
 * mas não fecha o item que já existia — ele ficaria na fila cobrando um exame
 * que ninguém mais exige. Por isso é cancelado, com motivo, pela mesma RPC do
 * cancelamento administrativo.
 */
async function ajustarFilaAvp(
  supabase: Awaited<ReturnType<typeof criarClienteServidor>>,
  colaboradorId: string,
  exige: boolean
): Promise<void> {
  if (exige) {
    await supabase.rpc("fn_gerar_itens_pendentes");
    return;
  }

  const { data: abertos } = await supabase
    .from("itens_pendencia")
    .select("id, tipos_requisito!inner(opcional)")
    .eq("colaborador_id", colaboradorId)
    .eq("tipos_requisito.opcional", true)
    .not("etapa", "in", "(concluido,cancelado)");

  for (const { id } of abertos ?? []) {
    await supabase.rpc("fn_cancelar_item", {
      p_item_id: id,
      p_motivo: "colaborador deixou de exigir avaliação psicológica.",
    });
  }
}

/**
 * O par antes/depois como uma pessoa lê.
 *
 * "Carlos → Maria" é legível; "uuid → uuid" não é, e "ferias → trabalhando"
 * está a meio caminho. As datas ficam em ISO de propósito: quem formata é a
 * linha do tempo, que já trata o formato.
 */
async function textoDaMudanca(
  supabase: Awaited<ReturnType<typeof criarClienteServidor>>,
  campo: CampoColaborador,
  antes: Record<string, unknown> | null,
  valor: string | number | boolean | null
): Promise<{ de: string | null; para: string | null }> {
  if (campo === "exige_avp") {
    const simNao = (v: unknown) => (v === true ? "sim" : "não");
    return { de: simNao(antes?.exige_avp), para: simNao(valor) };
  }

  if (campo === "supervisor_id") {
    const anterior = (antes?.supervisores as { nome: string } | null | undefined)?.nome ?? null;
    return { de: anterior, para: valor ? await nomeDoSupervisor(supabase, String(valor)) : null };
  }

  if (campo === "situacao") {
    const anterior = (antes?.situacao as string | null) ?? null;
    return {
      de: anterior ? SITUACAO_ROTULO[anterior as Situacao] ?? anterior : null,
      para: SITUACAO_ROTULO[valor as Situacao] ?? String(valor),
    };
  }

  const anterior = antes?.[campo] ?? null;
  return {
    de: anterior === null ? null : String(anterior),
    para: valor === null ? null : String(valor),
  };
}

// ---------------------------------------------------------------------------

/**
 * Desliga ou reativa o colaborador.
 *
 * Não é exclusão: a linha continua na base com todo o histórico, ASOs e
 * documentos. O que muda é que `vw_status_colaborador` e a geração de itens
 * filtram por `ativo = true`, então um desligado sai do semáforo e para de
 * gerar pendência — ninguém é cobrado por quem não trabalha mais aqui.
 * Reativar devolve tudo, sem perda.
 *
 * Vale nos dois sistemas: quem está ligado à NEO é gravado lá primeiro, e o GIRO
 * só muda se a NEO confirmar. Sem isso a sincronização diária, que copia
 * `ativo` da NEO, desfaz o desligamento na manhã seguinte.
 *
 * Aberta a qualquer operador (admin, QSMS ou supervisor), como o resto do
 * cadastro; a RLS e o `exigirOperador()` barram quem não é operador. Também é
 * chamada pelo botão "Reativar" da lista de Colaboradores (situação Desligados).
 */
export async function alternarAtivo(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  await exigirOperador();

  const analise = z
    .object({ id: z.string().uuid(), ativo: z.enum(["true", "false"]) })
    .safeParse({ id: formData.get("id"), ativo: formData.get("ativo") });

  if (!analise.success) return { ok: false, erro: "Dados inválidos." };

  const { id } = analise.data;
  const ativo = analise.data.ativo === "true";
  const supabase = await criarClienteServidor();

  const { data: atual } = await supabase.from("colaboradores").select("neo_id").eq("id", id).maybeSingle();
  if (!atual) return { ok: false, erro: "Colaborador não encontrado." };

  const hoje = hojeIso();
  if (atual.neo_id) {
    try {
      await alterarSituacaoNeo(atual.neo_id, ativo, hoje);
    } catch (e) {
      const motivo = e instanceof ErroNeo ? e.message : "Não foi possível falar com a NEO.";
      return { ok: false, erro: `${motivo} Nada foi alterado no GIRO.` };
    }
  }

  // Cliente de serviço: `data_desligamento` não está entre as colunas que o
  // operador edita direto (0021/0023). O `exigirOperador()` acima é a barreira.
  const { error } = await criarClienteAdmin()
    .from("colaboradores")
    .update({ ativo, data_desligamento: ativo ? null : hoje })
    .eq("id", id);
  if (error) return { ok: false, erro: error.message };

  await registrarCampos(
    supabase,
    id,
    [{ campo: "situação no quadro", de: ativo ? "desligado" : "ativo", para: ativo ? "ativo" : "desligado" }],
    String(formData.get("origem") ?? "Cadastro do colaborador")
  );

  revalidatePath(`/qsms/colaborador/${id}`, "layout");
  revalidatePath("/radar");
  revalidatePath("/colaboradores");
  const feito = ativo ? "reativado" : "desligado";
  return {
    ok: true,
    mensagem: atual.neo_id
      ? `Colaborador ${feito} no GIRO e na NEO.`
      : `Colaborador ${feito} só no GIRO: o cadastro não está ligado à NEO.`,
  };
}

// ---------------------------------------------------------------------------

/**
 * Exclui o colaborador de vez, só no GIRO, e só para admin.
 *
 * A NEO não é alterada e a sincronização não recria a pessoa (ela só atualiza
 * quem já existe). Para quem saiu da empresa o caminho é Desligar, que preserva
 * o histórico.
 *
 * Usa o cliente de serviço porque não há política de DELETE em `colaboradores`
 * para `authenticated`. Itens, ASOs, ausências, documentos e auditoria saem em
 * cascata pelas FKs; os arquivos dos buckets são removidos depois.
 */
async function apagarColaborador(formData: FormData): Promise<Acao> {
  const eu = await exigirAdmin();

  const analise = z.object({ id: z.string().uuid() }).safeParse({ id: formData.get("id") });
  if (!analise.success) return { ok: false, erro: "Dados inválidos." };
  const { id } = analise.data;

  const admin = criarClienteAdmin();

  // Os caminhos precisam ser lidos antes: depois do DELETE as linhas que
  // apontam para os arquivos não existem mais.
  const { data: colaborador, error: erroColaborador } = await admin
    .from("colaboradores")
    .select("id, foto_url")
    .eq("id", id)
    .maybeSingle();
  if (erroColaborador) return { ok: false, erro: "Não foi possível excluir agora." };
  if (!colaborador) return { ok: false, erro: "Colaborador não encontrado." };

  const [{ data: asos, error: erroAsos }, { data: documentos, error: erroDocumentos }] =
    await Promise.all([
      admin
        .from("eventos_requisito")
        .select("documento_url")
        .eq("colaborador_id", id)
        .not("documento_url", "is", null),
      admin.from("documentos_colaborador").select("storage_path").eq("colaborador_id", id),
    ]);
  if (erroAsos || erroDocumentos) return { ok: false, erro: "Não foi possível excluir agora." };

  const caminhosFotos = colaborador.foto_url ? [colaborador.foto_url] : [];
  const caminhosAsos = (asos ?? []).map((a) => a.documento_url).filter((c): c is string => !!c);
  const caminhosDocumentos = (documentos ?? [])
    .map((d) => d.storage_path)
    .filter((c): c is string => !!c);

  const { error } = await admin.from("colaboradores").delete().eq("id", id);
  if (error) return { ok: false, erro: "Não foi possível excluir o colaborador." };

  // Linha já apagada: arquivo órfão no bucket é inofensivo (ninguém aponta para
  // ele), então falha aqui não pode desfazer nem reportar erro de uma exclusão
  // que deu certo.
  const porBucket: [string, string[]][] = [
    [BUCKET_FOTOS, caminhosFotos],
    [BUCKET_ASOS, caminhosAsos],
    [BUCKET_DOCUMENTOS, caminhosDocumentos],
  ];
  for (const [bucket, caminhos] of porBucket) {
    if (caminhos.length === 0) continue;
    try {
      await admin.storage.from(bucket).remove(caminhos);
    } catch {
      // Ver o comentário acima.
    }
  }

  console.info(`[colaborador] exclusão definitiva: admin=${eu.id} colaborador=${id}`);

  revalidatePath("/colaboradores");
  revalidatePath("/radar");
  revalidatePath("/");
  return { ok: true, mensagem: "Colaborador excluído." };
}

/** Página cheia de Cadastro: depois de excluir, volta para a lista. */
export async function excluirColaborador(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  const resultado = await apagarColaborador(formData);
  if (!resultado.ok) return resultado;
  redirect("/colaboradores");
}

/**
 * Janela do perfil (aberta sobre a lista): não redireciona; quem chama fecha a
 * janela e pede a lista de novo ao servidor.
 */
export async function excluirColaboradorDoPainel(_anterior: Acao | null, formData: FormData): Promise<Acao> {
  return apagarColaborador(formData);
}
