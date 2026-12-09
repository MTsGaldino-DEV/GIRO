// Carrega uma migration dentro da transação já aberta pelo teste, se ela ainda
// não estiver no banco.
//
// Só existe o banco de produção, e a 0028 não pode ser aplicada antes da virada.
// Os testes de banco abrem `begin`, chamam esta função e terminam em `rollback`:
// a migration vale só dentro da transação e nunca é gravada.
//
// `sonda` é um SQL que devolve uma linha com a coluna booleana `aplicada`. Se ela
// vier falsa, o conteúdo de supabase/migrations/<arquivo> é executado no mesmo
// client. Depois da virada a sonda dá verdadeiro e nada é executado.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * @param {import("pg").Client} client cliente com transação aberta
 * @param {string} arquivo nome do arquivo em supabase/migrations
 * @param {string} sonda SQL que devolve uma linha com a coluna booleana `aplicada`
 * @returns {Promise<boolean>} true se a migration foi carregada agora
 */
export async function aplicarSePendente(client, arquivo, sonda) {
  const { rows } = await client.query(sonda);
  if (rows[0]?.aplicada === true) return false;
  const sql = fs.readFileSync(path.join(raiz, "supabase", "migrations", arquivo), "utf-8");
  await client.query(sql);
  return true;
}

const SONDA_0028 = `select to_regprocedure('public.fn_enviar_data_qsms(uuid[],date,text)') is not null as aplicada`;
const SONDA_0032 = `select to_regprocedure('public.fn_mover_etapa(uuid,text,date,text)') is not null as aplicada`;
const SONDA_0034 = `select (to_regprocedure('public.fn_enviar_data_qsms(uuid[],date,text)') is not null
  and to_regprocedure('public.fn_supervisor_aceitou(uuid[],text)') is null) as aplicada`;

const SONDA_0035 = `select to_regprocedure('public.fn_concluir_item(uuid,date,text,date,text,text,text)') is null as aplicada`;

/**
 * Carrega, se pendentes e nesta ordem, a 0028, a 0032, a 0034 e a 0035 (redução de
 * etapas). Os testes de banco que dependem do fluxo novo chamam esta função logo no
 * início. `ate0035: false` para parar antes da 0035, quando o teste precisa criar
 * itens em `aguardando_documento` antes de carregá-la.
 * @param {import("pg").Client} client cliente com transação aberta
 * @param {{ ate0035?: boolean }} [opcoes]
 */
export async function aplicarReducaoEtapas(client, { ate0035 = true } = {}) {
  await aplicarSePendente(client, "0028_acompanhamento.sql", SONDA_0028);
  await aplicarSePendente(client, "0032_mover_etapa.sql", SONDA_0032);
  await aplicarSePendente(client, "0034_reduz_etapas.sql", SONDA_0034);
  if (ate0035) await aplicarSePendente(client, "0035_sem_aguardando_documento.sql", SONDA_0035);
}
