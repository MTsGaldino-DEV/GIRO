import type { Perfil } from "./tipos";

/**
 * Rota de entrada de cada papel.
 *
 * Mora fora de `lib/perfil.ts` porque aquele módulo importa o cliente de
 * servidor (`next/headers`) e quebraria o build se chegasse à sidebar, que é
 * componente de navegador. `lib/perfil.ts` reexporta esta função.
 */
export function rotaInicial(perfil: Pick<Perfil, "papel">): string {
  // Admin entra no Dashboard; supervisor, QSMS e os demais caem direto no Radar.
  return perfil.papel === "admin" ? "/dashboard" : "/radar";
}
