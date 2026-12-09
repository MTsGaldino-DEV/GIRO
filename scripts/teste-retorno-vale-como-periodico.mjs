// Teste da migration 0036: o ASO de retorno ao trabalho volta a valer como periódico.
//
//   npm run teste:retorno-periodico
//
// Só existe o banco de produção: tudo roda dentro de UMA transação que termina em
// rollback; a 0036 é carregada na própria transação enquanto o banco não a tiver.
// Dados de teste: matrículas 999851 a 999870 e o e-mail retorno-op@exemplo.invalido.

import fs from "node:fs";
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

const MATRICULAS = Array.from({ length: 20 }, (_, i) => 999851 + i);
const EMAILS = ["retorno-op@exemplo.invalido"];

// A 0036 já está aplicada quando a função da 0033 que ela remove não existe mais.
const SONDA_0036 = `select to_regprocedure('public.fn_definir_tipo_exame(uuid,text)') is null as aplicada`;

async function residuo() {
  const { rows } = await client.query(
    `select (select count(*) from colaboradores where matricula = any($1))::int
          + (select count(*) from auth.users where email = any($2))::int as n`,
    [MATRICULAS, EMAILS]
  );
  return rows[0].n;
}

let sp = 0;
async function como(uid, sql, valores) {
  const nome = `sp_${++sp}`;
  await client.query(`savepoint ${nome}`);
  try {
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: uid, role: "authenticated" }),
    ]);
    await client.query("set local role authenticated");
    const { rows } = await client.query(sql, valores);
    await client.query("reset role");
    await client.query(`release savepoint ${nome}`);
    return { rows };
  } catch (e) {
    await client.query("reset role").catch(() => {});
    await client.query(`rollback to savepoint ${nome}`);
    return { erro: e.message };
  }
}

async function tentar(sql, valores) {
  const nome = `sp_${++sp}`;
  await client.query(`savepoint ${nome}`);
  try {
    await client.query(sql, valores);
    await client.query(`release savepoint ${nome}`);
    return null;
  } catch (e) {
    await client.query(`rollback to savepoint ${nome}`);
    return e.message;
  }
}

async function main() {
  await client.connect();
  console.log("Teste: retorno ao trabalho vale como periódico (0036)\n");
  if (await residuo()) throw new Error("há resíduo de teste antes de começar");

  let carregou = false;
  await client.query("begin");
  try {
    // A 0033 precisa estar no banco (coluna tipo_exame); ela já está em produção.
    const { rows: [col] } = await client.query(
      `select count(*)::int as n from information_schema.columns
        where table_schema = 'public' and table_name = 'eventos_requisito' and column_name = 'tipo_exame'`);
    if (!col.n) throw new Error("a 0033 não está no banco (coluna tipo_exame)");

    const { rows: tipos } = await client.query(
      `select id, nome from tipos_requisito where nome in ('ASO Periódico', 'Avaliação Psicossocial (AVP)')`);
    const aso = tipos.find((t) => t.nome === "ASO Periódico");
    const avp = tipos.find((t) => t.nome === "Avaliação Psicossocial (AVP)");

    const { rows: [u] } = await client.query(
      `insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
       values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $1, now(), now())
       returning id`, [EMAILS[0]]);
    await client.query(`insert into perfis (id, email, nome, papel) values ($1, $2, 'TESTE RETORNO', 'supervisor')`,
      [u.id, EMAILS[0]]);
    const operador = u.id;

    let matricula = 999850;
    const colab = async () => (await client.query(
      `insert into colaboradores (matricula, nome, cargo, situacao, ativo, exige_avp)
       values ($1, 'TESTE RETORNO', 'Cargo Teste', 'trabalhando', true, true) returning id`, [++matricula])).rows[0].id;
    const evento = async (colabId, tipo, data, extra = {}) => (await client.query(
      `insert into eventos_requisito (colaborador_id, tipo_requisito_id, data_documento, resultado, documento_url, tipo_exame)
       values ($1, $2, $3, 'apto', 'retorno/doc.pdf', $4) returning id`,
      [colabId, tipo.id, data, extra.tipo_exame ?? "periodico"])).rows[0].id;
    const venc = async (colabId, tipo) => (await client.query(
      `select data_vencimento::text as v from vw_status_colaborador where colaborador_id = $1 and tipo_requisito_id = $2`,
      [colabId, tipo.id])).rows[0]?.v;

    // Antes da 0036 o banco ainda ignora o evento de retorno; ela o converte em periódico.
    const jaAplicada = (await client.query(SONDA_0036)).rows[0].aplicada;
    let cAntigo, eAntigo;
    if (!jaAplicada) {
      cAntigo = await colab();
      await evento(cAntigo, aso, "2025-01-10");
      eAntigo = await evento(cAntigo, aso, "2026-07-30", { tipo_exame: "retorno" });
      confere((await venc(cAntigo, aso)) === "2026-01-10",
        "antes da 0036: o retorno é ignorado e o vencimento vem do periódico antigo", await venc(cAntigo, aso));
    }

    carregou = await aplicarSePendente(client, "0036_retorno_vale_como_periodico.sql", SONDA_0036);
    console.log(carregou ? "\n0036 carregada dentro da transação (será desfeita).\n" : "\n0036 já está aplicada.\n");

    if (!jaAplicada) {
      const { rows: [x] } = await client.query(`select tipo_exame from eventos_requisito where id = $1`, [eAntigo]);
      confere(x.tipo_exame === "periodico" && (await venc(cAntigo, aso)) === "2027-07-30",
        "depois da 0036: o evento de retorno vira periódico e define o vencimento", JSON.stringify([x, await venc(cAntigo, aso)]));
    }

    console.log("\nO banco não distingue mais o retorno");
    {
      const c = await colab();
      const e = await evento(c, aso, "2025-01-10");
      const erro = await tentar(`update eventos_requisito set tipo_exame = 'retorno' where id = $1`, [e]);
      confere(/check/i.test(erro ?? ""), "o check recusa tipo_exame = 'retorno'", erro);
      const { rows: [f] } = await client.query(`select to_regprocedure('public.fn_definir_tipo_exame(uuid,text)') as a`);
      confere(f.a === null, "fn_definir_tipo_exame não existe mais", JSON.stringify(f));
      const r = await como(operador,
        `select public.fn_registrar_aso_retroativo($1, $2, date '2026-01-05', 'retorno/x.pdf', false, null, 'retorno')`, [c, aso.id]);
      confere(!!r.erro, "fn_registrar_aso_retroativo recusa o tipo 'retorno'", r.erro);
    }

    console.log("\nO exame mais recente define o vencimento (ASO 12 meses, AVP 24)");
    {
      const c = await colab();
      await evento(c, aso, "2025-01-10");
      await evento(c, aso, "2026-07-30"); // o que antes era "retorno ao trabalho"
      confere((await venc(c, aso)) === "2027-07-30", "ASO: vence 12 meses depois do exame mais recente", await venc(c, aso));
      await evento(c, avp, "2024-02-01");
      await evento(c, avp, "2026-07-28");
      confere((await venc(c, avp)) === "2028-07-28", "AVP: vence 24 meses depois do exame mais recente", await venc(c, avp));

      const { rows: g } = await client.query(
        `select data_documento::text as d from vw_pendencias_geset where colaborador_id = $1 and requisito = 'ASO Periódico'`, [c]);
      confere(g.length === 1 && g[0].d === "2026-07-30", "a fila do GESET mostra o exame mais recente", JSON.stringify(g));

      const { rows: ev } = await client.query(
        `select vencia_em::text as v from vw_eventos_colaborador where colaborador_id = $1 and data_documento = '2026-07-30' and requisito = 'ASO Periódico'`, [c]);
      confere(ev[0]?.v === "2027-07-30", "Exames realizados calcula \"vence em\" para o exame mais recente", JSON.stringify(ev));

      const { rows: [m] } = await client.query(
        `select coalesce(sum(quantidade), 0)::int as n from fn_conclusoes_por_mes(12)
          where mes = date_trunc('month', date '2026-07-30')`);
      confere(m.n >= 1, "fn_conclusoes_por_mes conta o exame de julho", JSON.stringify(m));
    }

    console.log("\nLançar exame anterior reposiciona o vencimento");
    {
      const c = await colab();
      await client.query(
        `insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa)
         values ($1, $2, public.hoje() + 20, 'previsto')`, [c, aso.id]);
      const r = await como(operador,
        `select public.fn_registrar_aso_retroativo($1, $2, date '2026-10-01', 'retorno/y.pdf')`, [c, aso.id]);
      const { rows: [i] } = await client.query(
        `select data_vencimento::text as v from itens_pendencia where colaborador_id = $1 and tipo_requisito_id = $2`, [c, aso.id]);
      confere(!r.erro && i.v === "2027-10-01", "o item aberto passa a vencer 12 meses depois do exame lançado", r.erro ?? JSON.stringify(i));
    }

    console.log("\nA migration pode rodar duas vezes");
    {
      const sql = fs.readFileSync(path.join(raiz, "supabase", "migrations", "0036_retorno_vale_como_periodico.sql"), "utf-8");
      const erro = await tentar(sql);
      confere(!erro, "a 0036 roda de novo sem erro", erro);
    }
  } finally {
    await client.query("rollback");
  }

  confere((await residuo()) === 0, "nada ficou no banco");
  if (carregou) {
    const { rows } = await client.query(SONDA_0036);
    confere(rows[0].aplicada === false, "a 0036 não ficou no banco");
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
