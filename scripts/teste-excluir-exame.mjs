// Teste da exclusão de exame (migration 0031).
//
//   npm run teste:excluir-exame
//
// Só existe o banco de produção: tudo roda dentro de UMA transação que termina em
// rollback. aplicarSePendente carrega a 0031 na própria transação enquanto o banco
// não a tiver. Dados de teste: matrículas 999721 a 999740 e os e-mails
// excluir-*@exemplo.invalido.

import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { carregarEnv } from "./lib/env.mjs";
import { aplicarSePendente } from "./lib/migracao-pendente.mjs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
carregarEnv(raiz);

const client = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });

let passou = 0;
let falhou = 0;
const confere = (cond, d, x) => {
  if (cond) { passou++; console.log(`  ok    ${d}`); }
  else { falhou++; console.log(`  FALHA ${d}${x ? `\n        ${x}` : ""}`); }
};

const MATRICULAS = Array.from({ length: 20 }, (_, i) => 999721 + i);
const EMAILS = ["excluir-admin@exemplo.invalido", "excluir-supervisor@exemplo.invalido"];

const APLICADA = `select to_regprocedure('public.fn_excluir_exame(uuid)') is not null as aplicada`;

async function residuo() {
  const { rows } = await client.query(
    `select (select count(*) from colaboradores where matricula = any($1))::int
          + (select count(*) from auth.users where email = any($2))::int as n`,
    [MATRICULAS, EMAILS]
  );
  return rows[0].n;
}

let sp = 0;
/**
 * Chama a função como o usuário `uid` e devolve `{ retorno }` ou `{ erro }`.
 * O que ela gravou fica na transação (que é desfeita no fim do teste).
 */
async function excluirComo(uid, evento) {
  const nome = `sp_${++sp}`;
  await client.query(`savepoint ${nome}`);
  try {
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: uid, role: "authenticated" }),
    ]);
    await client.query("set local role authenticated");
    const { rows } = await client.query("select public.fn_excluir_exame($1) as r", [evento]);
    await client.query("reset role");
    await client.query(`release savepoint ${nome}`);
    return { retorno: rows[0].r };
  } catch (e) {
    await client.query(`rollback to savepoint ${nome}`);
    return { erro: e.message };
  }
}

async function main() {
  await client.connect();
  console.log("Teste da exclusão de exame (0031)\n");
  if (await residuo()) throw new Error("há resíduo de teste antes de começar");

  let carregou = false;
  await client.query("begin");
  try {
    carregou = await aplicarSePendente(client, "0031_excluir_exame.sql", APLICADA);
    console.log(carregou ? "0031 carregada dentro da transação (será desfeita).\n" : "0031 já está aplicada.\n");

    const { rows: [aso] } = await client.query(
      `select id, periodicidade_meses as meses from tipos_requisito where nome = 'ASO Periódico'`);

    const usuario = async (email, papel) => {
      const { rows: [u] } = await client.query(
        `insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
         values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $1, now(), now())
         returning id`, [email]);
      await client.query(`insert into perfis (id, email, nome, papel) values ($1, $2, 'TESTE EXCLUIR', $3)`,
        [u.id, email, papel]);
      return u.id;
    };
    const admin = await usuario(EMAILS[0], "admin");
    const supervisor = await usuario(EMAILS[1], "supervisor");

    const { rows: [d] } = await client.query(
      `select public.hoje()::text as hoje, (public.hoje() - 30)::text as nova, (public.hoje() - 200)::text as velha`);
    const maisMeses = async (data) => (await client.query(
      `select (($1::date + ($2 || ' months')::interval)::date)::text as v`, [data, aso.meses])).rows[0].v;

    let matricula = 999720;
    const colaborador = async () => (await client.query(
      `insert into colaboradores (matricula, nome, cargo, situacao, ativo)
       values ($1, 'TESTE EXCLUIR', 'Cargo Teste', 'trabalhando', true) returning id`, [++matricula])).rows[0].id;
    const exame = async (colab, data, doc) => (await client.query(
      `insert into eventos_requisito (colaborador_id, tipo_requisito_id, data_documento, resultado, documento_url)
       values ($1, $2, $3, 'apto', $4) returning id`, [colab, aso.id, data, doc])).rows[0].id;
    const itemAberto = async (colab) => client.query(
      `insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa)
       values ($1, $2, public.hoje() + 300, 'previsto')`, [colab, aso.id]);
    const existe = async (evento) => (await client.query(
      `select 1 from eventos_requisito where id = $1`, [evento])).rowCount === 1;
    const vencimento = async (colab) => (await client.query(
      `select data_vencimento::text as v from itens_pendencia
        where colaborador_id = $1 and etapa not in ('concluido', 'cancelado')`, [colab])).rows[0]?.v;

    console.log("Quem pode");
    {
      const colab = await colaborador();
      const ev = await exame(colab, d.nova, "t/a.pdf");
      const r = await excluirComo(supervisor, ev);
      confere(/administrador/i.test(r.erro ?? ""), "supervisor é recusado", JSON.stringify(r));
      confere(await existe(ev), "o exame continua lá");
    }

    console.log("\nApaga o mais recente: o vencimento volta para o anterior");
    {
      const colab = await colaborador();
      await exame(colab, d.velha, "t/velho.pdf");
      const novo = await exame(colab, d.nova, "t/novo.pdf");
      await itemAberto(colab);
      const r = await excluirComo(admin, novo);
      confere(!r.erro, "admin exclui", r.erro);
      confere(!(await existe(novo)), "o exame saiu");
      confere(r.retorno === "t/novo.pdf", "devolve o arquivo a apagar", r.retorno);
      confere((await vencimento(colab)) === (await maisMeses(d.velha)), "item aberto segue o exame anterior");
      const { rows } = await client.query(
        `select campo, valor_anterior from auditoria_colaborador
          where colaborador_id = $1 and acao = 'removeu'`, [colab]);
      confere(rows.length === 1 && /ASO Periódico/.test(rows[0].campo), "fica na trilha", JSON.stringify(rows));
    }

    console.log("\nApaga o único exame");
    {
      const colab = await colaborador();
      const ev = await exame(colab, d.nova, "t/unico.pdf");
      await itemAberto(colab);
      const r = await excluirComo(admin, ev);
      confere(!r.erro, "admin exclui", r.erro);
      confere((await vencimento(colab)) === d.hoje, "item aberto passa a vencer hoje (sem registro)");
    }

    console.log("\nArquivo usado por outro exame (duplicado)");
    {
      const colab = await colaborador();
      await exame(colab, d.nova, "t/mesmo.pdf");
      const copia = await exame(colab, d.nova, "t/mesmo.pdf");
      const r = await excluirComo(admin, copia);
      confere(!r.erro && r.retorno === null, "não manda apagar o arquivo", JSON.stringify(r));
    }

    console.log("\nFila de conferência e ciclo concluído");
    {
      const colab = await colaborador();
      const ev = await exame(colab, d.nova, "t/fila.pdf");
      const { rows: [item] } = await client.query(
        `insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa, evento_id)
         values ($1, $2, public.hoje(), 'concluido', $3) returning id`, [colab, aso.id, ev]);
      const { rows: [arq] } = await client.query(
        `insert into aso_arquivos (colaborador_id, arquivo_origem, nome_arquivo, tamanho_bytes, hash_sha256,
                                   storage_path, situacao, tipo, motivo, evento_conferido_id)
         values ($1, 'x', 'exame.pdf', 10, $2, 't/fila.pdf', 'pendente', 'aso', 'radar_diverge', $3) returning id`,
        [colab, `hash-excluir-${matricula}`, ev]);
      const r = await excluirComo(admin, ev);
      confere(!r.erro, "admin exclui", r.erro);
      const { rows: [a] } = await client.query(`select situacao from aso_arquivos where id = $1`, [arq.id]);
      confere(a?.situacao === "ignorado", "a linha da fila fica como ignorada (o arquivo não volta)", JSON.stringify(a));
      const { rows: [i] } = await client.query(`select etapa, evento_id from itens_pendencia where id = $1`, [item.id]);
      confere(i.etapa === "concluido" && i.evento_id === null, "ciclo concluído continua no histórico");
    }
  } finally {
    await client.query("rollback");
  }

  confere((await residuo()) === 0, "nada ficou no banco");
  if (carregou) {
    const { rows } = await client.query(APLICADA);
    confere(rows[0].aplicada === false, "a 0031 não ficou no banco");
  }
}

main()
  .then(async () => {
    await client.end();
    console.log(`\n${passou} passaram, ${falhou} falharam`);
    process.exit(falhou ? 1 : 0);
  })
  .catch(async (e) => {
    console.error(e.message);
    await client.end().catch(() => {});
    process.exit(1);
  });
