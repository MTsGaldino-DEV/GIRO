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
