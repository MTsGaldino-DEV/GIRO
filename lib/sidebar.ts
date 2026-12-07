/** Cookie com o estado da sidebar no desktop ("recolhida" | "aberta"). Lido pelo layout no servidor. */
export const COOKIE_SIDEBAR = "giro-sidebar";

/** A sidebar nasce recolhida: só "aberta" a abre; ausente ou desconhecido, recolhida. */
export function estaRecolhida(valorCookie: string | undefined): boolean {
  return valorCookie !== "aberta";
}

/** "Maria da Silva" → "MS"; um nome só → primeira letra; vazio → "?". */
export function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "?";
  const ultima = partes.length > 1 ? partes[partes.length - 1].charAt(0) : "";
  return (partes[0].charAt(0) + ultima).toUpperCase();
}

/** Resumo do anel "Em dia" do cartão do pé (calculado no servidor, ver `lib/consulta-em-dia.ts`). */
export interface ResumoEmDia {
  emDia: number;
  total: number;
  /** Percentual inteiro (0–100) de `percentual()` das regras do Dashboard. */
  percentual: number;
  /** true quando o recorte é a equipe do supervisor, não a UEN. */
  equipe: boolean;
}

/** Textos do anel: rótulo acessível/dica ("87% em dia: 219 de 252 colaboradores"), linha de detalhe e o %. */
export function descreverEmDia(resumo: ResumoEmDia): { rotulo: string; detalhe: string; percentual: string } {
  const detalhe = `${resumo.emDia} de ${resumo.total} colaboradores`;
  const recorte = resumo.equipe ? " da sua equipe" : "";
  return {
    rotulo: `${resumo.percentual}% em dia: ${detalhe}${recorte}`,
    detalhe,
    percentual: `${resumo.percentual}%`,
  };
}

/** Papéis do sistema (espelha `Perfil["papel"]`, sem depender dos tipos do app). */
export type PapelMenu = "admin" | "qsms" | "supervisor";

/** Nome do ícone de cada item; `components/sidebar.tsx` troca pelo componente. */
export type NomeIconeMenu =
  | "dashboard"
  | "radar"
  | "colaboradores"
  | "base"
  | "supervisores"
  | "ausencias"
  | "usuarios"
  | "chave";

export interface ItemMenu {
  href: string;
  rotulo: string;
  icone: NomeIconeMenu;
  /** Telas que não têm item próprio no menu e acendem este (ficha do item, perfil). */
  filhas?: string[];
}

export type EntradaMenu =
  | { tipo: "link"; item: ItemMenu }
  | { tipo: "grupo"; id: string; rotulo: string; icone: NomeIconeMenu; itens: ItemMenu[] };

export interface SecaoMenu {
  id: string;
  rotulo: string;
  entradas: EntradaMenu[];
}

export const MENU_DASHBOARD: ItemMenu = { href: "/dashboard", rotulo: "Dashboard", icone: "dashboard" };
export const MENU_RADAR: ItemMenu = {
  href: "/radar",
  rotulo: "Radar",
  icone: "radar",
  filhas: ["/qsms/item", "/supervisor/item"],
};
export const MENU_COLABORADORES: ItemMenu = {
  href: "/colaboradores",
  rotulo: "Colaboradores",
  icone: "colaboradores",
  filhas: ["/qsms/colaborador"],
};
export const MENU_SUPERVISORES: ItemMenu = { href: "/qsms/supervisores", rotulo: "Supervisores", icone: "supervisores" };
export const MENU_AUSENCIAS: ItemMenu = { href: "/qsms/ausencias", rotulo: "Ausências", icone: "ausencias" };
export const MENU_USUARIOS: ItemMenu = { href: "/admin/usuarios", rotulo: "Gestão de usuários", icone: "usuarios" };
export const MENU_CONFERENCIA_ASO: ItemMenu = {
  href: "/qsms/conferencia-aso",
  rotulo: "Conferência de exames",
  icone: "base",
};
export const MENU_TRATAMENTO: ItemMenu = { href: "/admin/tratamento", rotulo: "Tratamento", icone: "chave" };
export const MENU_CONFIGURACOES: ItemMenu = { href: "/admin/configuracoes", rotulo: "Configurações", icone: "chave" };

/**
 * Menu por papel (spec de 04/12, seção 5). Todo operador (supervisor, QSMS ou
 * admin) tem Operação e Gestão (Conferência de exames e Cadastros); só o admin
 * ganha Administração (Usuários, Tratamento e Configurações).
 */
export function secoesDoPapel(papel: PapelMenu): SecaoMenu[] {
  const operacao: SecaoMenu = {
    id: "operacao",
    rotulo: "Operação",
    entradas: [
      { tipo: "link", item: MENU_DASHBOARD },
      { tipo: "link", item: MENU_RADAR },
      { tipo: "link", item: MENU_COLABORADORES },
    ],
  };

  const gestao: SecaoMenu = {
    id: "gestao",
    rotulo: "Gestão",
    entradas: [
      { tipo: "link", item: MENU_CONFERENCIA_ASO },
      {
        tipo: "grupo",
        id: "cadastros",
        rotulo: "Cadastros",
        icone: "base",
        itens: [MENU_SUPERVISORES, MENU_AUSENCIAS],
      },
    ],
  };

  if (papel === "admin") {
    gestao.entradas.push({
      tipo: "grupo",
      id: "administracao",
      rotulo: "Administração",
      icone: "usuarios",
      itens: [MENU_USUARIOS, MENU_TRATAMENTO, MENU_CONFIGURACOES],
    });
  }

  return [operacao, gestao];
}

/** Rótulo do papel no cartão do pé: o admin é "Administrador"; os demais são "Operação". */
export function rotuloDoPapel(papel: PapelMenu): string {
  return papel === "admin" ? "Administrador" : "Operação";
}
