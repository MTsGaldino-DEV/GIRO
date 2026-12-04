// Virada para o fluxo de acompanhamento (spec 2026-12-02, seção 8).
//
//   node scripts/virada-acompanhamento.mjs --simular   # só lê; não grava nada
//   node scripts/virada-acompanhamento.mjs             # desativa os perfis qsms
//
// Roda DEPOIS de `npm run db:push -- --only 0028` (a conversão dos itens vive na
// própria migration). Aqui só se desativam as contas com papel `qsms`: no novo
// fluxo o QSMS não opera no sistema. O acesso do admin e dos supervisores não
// muda.
//
// Só existe o banco de produção. Com `--simular` nada é escrito. Sem a flag, o
// script lista o que vai mudar e pede a palavra CONFIRMO digitada antes de gravar.
//
// Nome e e-mail dos perfis aparecem só no terminal. O script não grava arquivo
// nenhum e não lê CPF nem dados de saúde.

import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { carregarEnv } from "./lib/env.mjs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const argumentos = process.argv.slice(2);
const desconhecidos = argumentos.filter((a) => a !== "--simular");
if (desconhecidos.length > 0) {
  console.error(`Opção desconhecida: ${desconhecidos.join(" ")}\nUso: node scripts/virada-acompanhamento.mjs [--simular]`);
  process.exit(1);
}
const simular = argumentos.includes("--simular");

carregarEnv(raiz);

const url = process.env.SUPABASE_DB_URL;
if (!url) {
  console.error("Defina SUPABASE_DB_URL no .env (Supabase > Settings > Database).");
  process.exit(1);
}

const ETAPAS_CONVERTIDAS = ["data_solicitada", "data_proposta"];

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });

async function lerEstado(c) {
  const { rows: qsms } = await c.query(
    "select id, nome, email from public.perfis where papel = 'qsms' and ativo order by nome nulls last, email",
  );
  const { rows: admins } = await c.query(
    "select count(*)::int as n from public.perfis where papel = 'admin' and ativo",
  );
  const { rows: etapas } = await c.query(
    `select etapa, count(*)::int as n
       from public.itens_pendencia
      where etapa not in ('concluido', 'cancelado')
      group by etapa
      order by etapa`,
  );
  const { rows: coluna } = await c.query(
    `select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'itens_pendencia'
        and column_name = 'data_sugerida_qsms'`,
  );
  return { qsms, admins: admins[0].n, etapas, migrationAplicada: coluna.length > 0 };
}

function mostrar(estado) {
  const { qsms, admins, etapas, migrationAplicada } = estado;

  console.log(`Migration 0028 aplicada: ${migrationAplicada ? "sim" : "NÃO"}`);
  console.log(`Admins ativos: ${admins}\n`);

  console.log(`Perfis qsms ativos (serão desativados): ${qsms.length}`);
  for (const p of qsms) console.log(`  - ${p.nome ?? "(sem nome)"} <${p.email}>`);

  const total = etapas.reduce((soma, e) => soma + e.n, 0);
  console.log(`\nItens em aberto por etapa (total ${total}):`);
  for (const e of etapas) {
    const marca = ETAPAS_CONVERTIDAS.includes(e.etapa) ? "  <- a 0028 converte para previsto" : "";
    console.log(`  ${e.etapa.padEnd(24)} ${String(e.n).padStart(5)}${marca}`);
  }
  const aConverter = etapas
    .filter((e) => ETAPAS_CONVERTIDAS.includes(e.etapa))
    .reduce((soma, e) => soma + e.n, 0);
  console.log(
    migrationAplicada
      ? `\nItens ainda nas etapas antigas a converter: ${aConverter} (devem ser 0 depois da 0028)`
      : `\nItens que a 0028 vai converter para previsto: ${aConverter}`,
  );
  return aConverter;
}

async function main() {
  await client.connect();

  if (simular) {
    console.log("SIMULAÇÃO: nada será gravado.\n");
    const estado = await lerEstado(client);
    mostrar(estado);
    console.log("\nSem a flag --simular, o script desativaria os perfis qsms acima.");
    return;
  }

  const estado = await lerEstado(client);
  mostrar(estado);
  console.log();

  if (!estado.migrationAplicada) {
    console.error("A migration 0028 ainda não está aplicada. Rode `npm run db:push -- --only 0028` antes.");
    process.exitCode = 1;
    return;
  }
  if (estado.admins === 0) {
    console.error("Nenhum admin ativo: desativar o QSMS deixaria o sistema sem quem administre. Abortando.");
    process.exitCode = 1;
    return;
  }
  if (estado.qsms.length === 0) {
    console.log("Nenhum perfil qsms ativo. Nada a fazer.");
    return;
  }

  const entrada = readline.createInterface({ input: process.stdin, output: process.stdout });
  const resposta = (await entrada.question(`Desativar ${estado.qsms.length} perfil(is) qsms? Digite CONFIRMO: `)).trim();
  entrada.close();
  if (resposta !== "CONFIRMO") {
    console.log("Cancelado. Nada foi gravado.");
    return;
  }

  await client.query("begin");
  try {
    const { rows } = await client.query(
      "update public.perfis set ativo = false where papel = 'qsms' and ativo returning id, nome, email",
    );
    await client.query("commit");
    console.log(`\nDesativados: ${rows.length}`);
    for (const p of rows) console.log(`  - ${p.nome ?? "(sem nome)"} <${p.email}>`);
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  }
}

main()
  .catch((err) => {
    console.error(`\nErro: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => client.end());
