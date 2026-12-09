import type { SupabaseClient } from "@supabase/supabase-js";
import type { PostgrestFilterBuilder } from "@supabase/postgrest-js";
import type { Etapa, ItemAberto, Perfil } from "./tipos";

/** Colunas que aceitam ordenação, e como cada uma vira ORDER BY na consulta. */
export const COLUNAS_ORDENAVEIS = {
  nome: { coluna: "nome", ascPadrao: true },
  vencimento: { coluna: "data_vencimento", ascPadrao: true },
  status: { coluna: "peso_status", ascPadrao: true },
  // Dias que faltam: vencido há mais tempo (mais negativo) primeiro. Sem
  // registro não tem dias e conta como o mais urgente, como na ordem padrão.
  faltam: { coluna: "dias_restantes", ascPadrao: true },
} as const;

export type ChaveOrdenacao = keyof typeof COLUNAS_ORDENAVEIS;

export function ehChaveOrdenacao(v: string | undefined): v is ChaveOrdenacao {
  return !!v && v in COLUNAS_ORDENAVEIS;
}

// Era 24 para dividir as colunas da grade de cartões; na lista, 25.
export const POR_PAGINA = 25;

/** Valor de supervisor que representa "nenhum vínculo", já que null não vai na URL. */
export const SEM_SUPERVISOR = "sem-supervisor";

/** Escopo da lista: a equipe do próprio supervisor ou a UEN inteira. */
export type Equipe = "minha" | "todas";

/** Janela do Radar: quem vence em até 90 dias (vencidos e sem registro entram sempre). */
const DIAS_RADAR = 90;

/** Zero UUID: nunca casa com supervisor real. Usado só como cinto de segurança. */
const NENHUM_SUPERVISOR = "00000000-0000-0000-0000-000000000000";

type PerfilEscopo = Pick<Perfil, "papel" | "supervisor_id">;

export interface FiltrosPainel {
  /** Escopo da equipe. Ausente = padrão do papel (ver `equipePadrao`). */
  equipe?: Equipe;
  /** Nome (parte dele) ou matrícula. */
  busca?: string;
  requisito?: string;
  status?: string;
  etapa?: string;
  supervisor?: string;
  parados?: string;
  ordem?: string;
  dir?: string;
  pagina?: string;
}

/**
 * Regras do Radar que valem para a lista e para as contagens da faixa "Para
 * você agir": entrada (vencidos e sem registro sempre; os demais, até 90 dias;
 * cancelados fora) e escopo da equipe. Um lugar só, para a contagem da faixa
 * nunca divergir do total da lista.
 *
 * Aplicada só aqui (a view segue intacta para as outras telas). `.or()`
 * repetido vira AND no PostgREST, então combina com o `.or()` da busca por
 * matrícula. O Dashboard usa a mesma função para o cartão "No radar".
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function aplicarRegrasRadar<Q extends PostgrestFilterBuilder<any, any, any, any, any, any, any>>(
  consulta: Q,
  filtros: Pick<FiltrosPainel, "equipe">,
  supervisorIdPerfil: string | null
): Q {
  let q = consulta.neq("etapa", "cancelado").or(`status.in.(sem_registro,vencido),dias_restantes.lte.${DIAS_RADAR}`);

  // Escopo "minha equipe": o vínculo vem do perfil de quem consulta.
  if (filtros.equipe === "minha") {
    q = q.eq("supervisor_id", supervisorIdPerfil ?? NENHUM_SUPERVISOR);
  }
  return q as Q;
}

/**
 * Monta a consulta do painel a partir dos filtros.
 *
 * Um lugar só porque a mesma consulta roda dos dois lados: no servidor para a
 * primeira página (que precisa vir no HTML) e no navegador a cada filtro,
 * ordenação ou troca de página. Duas cópias divergiriam no primeiro filtro
 * novo, e o bug apareceria só numa das metades.
 *
 * O tipo do cliente é o mesmo nos dois casos — a RLS é que decide o que volta,
 * não quem chama.
 */
export function montarConsultaItens(
  supabase: SupabaseClient,
  filtros: FiltrosPainel,
  supervisorIdPerfil: string | null = null,
  colunas = "*"
) {
  let consulta = aplicarRegrasRadar(
    supabase.from("vw_itens_abertos").select(colunas, { count: "exact" }),
    filtros,
    supervisorIdPerfil
  );

  const ordem = ehChaveOrdenacao(filtros.ordem) ? filtros.ordem : null;
  const direcao = filtros.dir === "desc" ? "desc" : "asc";

  if (ordem) {
    const crescente = direcao === "asc";
    consulta = consulta.order(COLUNAS_ORDENAVEIS[ordem].coluna, {
      ascending: crescente,
      // Sem dias (sem registro) acompanha o sentido: primeiro no crescente,
      // último no decrescente. Nas demais colunas não há nulos.
      nullsFirst: crescente,
    });
  } else {
    // Padrão: a coluna "Faltam". Sem registro primeiro (peso 0, sem dias) e,
    // depois, quem está vencido há mais tempo (dias_restantes mais negativo),
    // seguindo até quem vence mais tarde. Empate: parado há mais tempo.
    consulta = consulta
      .order("peso_status")
      .order("dias_restantes", { ascending: true, nullsFirst: true })
      .order("dias_parados", { ascending: false });
  }

  // Só dígitos procura também pela matrícula exata; o resto vira "contém" no
  // nome. Vírgula, parênteses e curingas saem antes: dentro de `.or()` eles
  // são sintaxe do PostgREST, e um nome com vírgula quebraria a consulta.
  const busca = (filtros.busca ?? "").replace(/[,()%*\\]/g, " ").trim();
  if (busca) {
    consulta = /^\d+$/.test(busca)
      ? consulta.or(`matricula.eq.${busca},nome.ilike.%${busca}%`)
      : consulta.ilike("nome", `%${busca}%`);
  }
  if (filtros.requisito) consulta = consulta.eq("requisito", filtros.requisito);
  if (filtros.status) consulta = consulta.eq("status", filtros.status);
  if (filtros.etapa) consulta = consulta.eq("etapa", filtros.etapa);
  if (filtros.parados === "1") consulta = consulta.eq("sla_estourado", true);
  if (filtros.supervisor === SEM_SUPERVISOR) consulta = consulta.is("supervisor_id", null);
  else if (filtros.supervisor) consulta = consulta.eq("supervisor_id", filtros.supervisor);

  // Sem paginar aqui: a página é cortada depois de juntar as tarefas de cada
  // colaborador (ver `buscarPaginaItens`). O teto é o limite de linhas do PostgREST.
  return consulta.range(0, LIMITE_LINHAS - 1);
}

/** Máximo de itens que uma consulta do Radar traz (padrão do PostgREST). */
const LIMITE_LINHAS = 1000;

/**
 * Junta as tarefas do mesmo colaborador: a primeira aparição define o lugar e
 * as demais vêm logo abaixo, mantendo a ordem em que chegaram. Sem isto, quem
 * tem ASO e AVP aparece em duas posições da fila, com outras pessoas no meio.
 */
export function agruparPorColaborador<T extends { colaborador_id: string }>(linhas: T[]): T[] {
  const grupos = new Map<string, T[]>();
  for (const linha of linhas) {
    const grupo = grupos.get(linha.colaborador_id);
    if (grupo) grupo.push(linha);
    else grupos.set(linha.colaborador_id, [linha]);
  }
  return [...grupos.values()].flat();
}

export interface PaginaItens {
  itens: ItemAberto[];
  total: number;
  erro: string | null;
}

/** Equipe padrão: "minha" só para quem tem equipe vinculada; sem vínculo, a UEN inteira. */
export function equipePadrao(perfil: Pick<PerfilEscopo, "supervisor_id">): Equipe {
  return perfil.supervisor_id ? "minha" : "todas";
}

/**
 * Escopo efetivo. Valor desconhecido na URL cai no padrão; "minha" sem
 * `supervisor_id` não existe para ninguém, então vira "todas".
 */
export function resolverEquipe(perfil: PerfilEscopo, filtros: { equipe?: string }): Equipe {
  const pedido: Equipe =
    filtros.equipe === "minha" || filtros.equipe === "todas" ? filtros.equipe : equipePadrao(perfil);
  if (pedido === "minha" && !perfil.supervisor_id) return "todas";
  return pedido;
}

/** Supervisor sem equipe vinculada olhando "minha equipe": lista vazia, com aviso. */
export function equipeSemVinculo(perfil: PerfilEscopo, equipe: Equipe): boolean {
  return equipe === "minha" && !perfil.supervisor_id;
}

/** Executa a consulta e normaliza o retorno para os dois lados. */
export async function buscarPaginaItens(
  supabase: SupabaseClient,
  filtros: FiltrosPainel,
  supervisorIdPerfil: string | null = null
): Promise<PaginaItens> {
  // Sem vínculo não há o que consultar: lista vazia, não erro.
  if (filtros.equipe === "minha" && !supervisorIdPerfil) {
    return { itens: [], total: 0, erro: null };
  }
  // 1) Só a ordem: id e colaborador de todos os itens do filtro, já na ordem
  //    pedida. Barato mesmo com centenas de linhas.
  const ordem = await montarConsultaItens(supabase, filtros, supervisorIdPerfil, "item_id, colaborador_id");
  if (ordem.error) return { itens: [], total: 0, erro: ordem.error.message };

  const agrupados = agruparPorColaborador((ordem.data ?? []) as unknown as { item_id: string; colaborador_id: string }[]);
  const pagina = Math.max(1, Number(filtros.pagina) || 1);
  const ids = agrupados.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA).map((l) => l.item_id);
  if (ids.length === 0) return { itens: [], total: agrupados.length, erro: null };

  // 2) Os dados completos só da página, recolocados na ordem agrupada.
  const { data, error } = await supabase.from("vw_itens_abertos").select("*").in("item_id", ids);
  if (error) return { itens: [], total: agrupados.length, erro: error.message };
  const porId = new Map((data as unknown as ItemAberto[]).map((i) => [i.item_id, i]));
  return {
    itens: ids.map((id) => porId.get(id)).filter((i): i is ItemAberto => !!i),
    total: agrupados.length,
    erro: null,
  };
}

/**
 * Filtros vigentes como query string, para manter a URL compartilhável.
 * `equipe` só entra quando difere do padrão do papel, para o endereço limpo
 * continuar abrindo o escopo certo.
 */
export function filtrosParaBusca(filtros: FiltrosPainel, equipeDoPadrao?: Equipe): string {
  const busca = new URLSearchParams();
  for (const [chave, valor] of Object.entries(filtros)) {
    if (chave === "equipe" && valor === equipeDoPadrao) continue;
    if (valor) busca.set(chave, String(valor));
  }
  return busca.toString();
}

/**
 * Quantos itens do Radar há em cada etapa, no escopo da equipe dado. Mesma
 * regra de entrada e de escopo da lista (`aplicarRegrasRadar`), só que sem
 * trazer linhas: `head: true` devolve apenas o total. Os demais filtros da
 * lista (busca, requisito etc.) não entram: a faixa mostra o trabalho do
 * papel, e o total da lista bate com ela quando só a etapa está aplicada.
 *
 * Supervisor sem vínculo olhando a própria equipe: tudo zero, sem consultar.
 * Erro numa etapa vira 0 naquela etapa; a lista logo abaixo já avisa falhas.
 */
export async function contarItensPorEtapa(
  supabase: SupabaseClient,
  etapas: readonly Etapa[],
  equipe: Equipe,
  supervisorIdPerfil: string | null
): Promise<Record<string, number>> {
  const zerado = Object.fromEntries(etapas.map((e) => [e, 0]));
  if (equipe === "minha" && !supervisorIdPerfil) return zerado;

  const contagens = await Promise.all(
    etapas.map(async (etapa) => {
      const { count } = await aplicarRegrasRadar(
        supabase.from("vw_itens_abertos").select("item_id", { count: "exact", head: true }),
        { equipe },
        supervisorIdPerfil
      ).eq("etapa", etapa);
      return [etapa, count ?? 0] as const;
    })
  );
  return Object.fromEntries(contagens);
}
