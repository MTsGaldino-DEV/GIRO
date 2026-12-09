// Teste da saída da etapa "Aguardando documento" (migration 0035).
//
//   npm run teste:sem-aguardando-documento
//
// Só existe o banco de produção: tudo roda dentro de UMA transação que termina em
// rollback. A 0028, a 0032 e a 0034 (e depois a 0035) são carregadas na própria
// transação enquanto o banco não as tiver. Dados de teste: matrículas 999831 a
// 999850 e o e-mail aguarda-supervisor@exemplo.invalido.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { carregarEnv } from "./lib/env.mjs";
import { aplicarReducaoEtapas, aplicarSePendente } from "./lib/migracao-pendente.mjs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
carregarEnv(raiz);

const client = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });

let passou = 0;
let falhou = 0;
const confere = (cond, d, x) => {
  if (cond) { passou++; console.log(`  ok    ${d}`); }
  else { falhou++; console.log(`  FALHA ${d}${x ? `\n        ${x}` : ""}`); }
};

const MATRICULAS = Array.from({ length: 20 }, (_, i) => 999831 + i);
const EMAILS = ["aguarda-supervisor@exemplo.invalido"];

const SONDA_0035 = `select to_regprocedure('public.fn_concluir_item(uuid,date,text,date,text,text,text)') is null as aplicada`;

async function residuo() {
  const { rows } = await client.query(
    `select (select count(*) from colaboradores where matricula = any($1))::int
          + (select count(*) from auth.users where email = any($2))::int as n`,
    [MATRICULAS, EMAILS]
  );
  return rows[0].n;
}

let sp = 0;
/** Roda o SQL como o usuário `uid`. Devolve `{}` ou `{ erro }`; o savepoint isola a falha. */
async function como(uid, sql, valores) {
  const nome = `sp_${++sp}`;
  await client.query(`savepoint ${nome}`);
  try {
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: uid, role: "authenticated" }),
    ]);
    await client.query("set local role authenticated");
    await client.query(sql, valores);
    await client.query("reset role");
    await client.query(`release savepoint ${nome}`);
    return {};
  } catch (e) {
    await client.query("reset role").catch(() => {});
    await client.query(`rollback to savepoint ${nome}`);
    return { erro: e.message };
  }
}

/** Roda como superusuário e devolve o erro, se houver (para testar o `check`). */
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
  console.log("Teste da saída de Aguardando documento (0035)\n");
  if (await residuo()) throw new Error("há resíduo de teste antes de começar");

  let carregou = false;
  await client.query("begin");
  try {
    await aplicarReducaoEtapas(client, { ate0035: false });

    const { rows: tipos } = await client.query(`select id, nome from tipos_requisito where nome = 'ASO Periódico'`);
    const aso = tipos[0];
    if (!aso) throw new Error("tipo ASO Periódico não encontrado");

    const { rows: [u] } = await client.query(
      `insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
       values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $1, now(), now())
       returning id`, [EMAILS[0]]);
    await client.query(`insert into perfis (id, email, nome, papel) values ($1, $2, 'TESTE AGUARDA', 'supervisor')`,
      [u.id, EMAILS[0]]);
    const operador = u.id;

    let matricula = 999830;
    const colab = async () => (await client.query(
      `insert into colaboradores (matricula, nome, cargo, situacao, ativo)
       values ($1, 'TESTE AGUARDA', 'Cargo Teste', 'trabalhando', true) returning id`, [++matricula])).rows[0].id;
    const item = async (colabId, etapa, extra = {}) => (await client.query(
      `insert into itens_pendencia
         (colaborador_id, tipo_requisito_id, data_vencimento, etapa, data_agendada, clinica, desfecho, compareceu)
       values ($1, $2, public.hoje() + 30, $3, $4, $5, $6, $7) returning id`,
      [colabId, aso.id, etapa, extra.agendada ?? null, extra.clinica ?? null, extra.desfecho ?? null,
       extra.compareceu ?? null])).rows[0].id;
    const ler = async (id) => (await client.query(
      `select etapa, data_agendada::text as agendada, clinica, desfecho from itens_pendencia where id = $1`, [id])).rows[0];
    const historico = async (id) => (await client.query(
      `select etapa_de, etapa_para, observacao from historico_item where item_id = $1 order by criado_em, id`,
      [id])).rows;

    // ---- item na etapa que vai sair, criado ANTES da 0035 --------------------
    // Com a 0035 já no banco o check barra a criação: a conversão só é provada
    // enquanto a migration ainda é carregada na transação.
    const jaAplicada = (await client.query(SONDA_0035)).rows[0].aplicada;
    const cAntigo = await colab();
    let iAntigo, antesHist;
    if (!jaAplicada) {
      iAntigo = await item(cAntigo, "aguardando_documento",
        { agendada: "2026-12-01", clinica: "Clínica Teste", desfecho: "fez_apto", compareceu: true });
      antesHist = (await historico(iAntigo)).length;
    }

    carregou = await aplicarSePendente(client, "0035_sem_aguardando_documento.sql", SONDA_0035);
    console.log(carregou ? "0035 carregada dentro da transação (será desfeita).\n" : "0035 já está aplicada.\n");

    console.log("Conversão do item que sobrasse");
    if (jaAplicada) {
      console.log("  (0035 já aplicada no banco: conversão provada na carga da migration, não repetida aqui)");
    } else {
      const i = await ler(iAntigo);
      confere(i.etapa === "agendado" && i.agendada === "2026-12-01" && i.clinica === "Clínica Teste",
        "converte aguardando_documento em agendado e preserva a agenda", JSON.stringify(i));
      // `criado_em` é igual dentro da transação: procura a linha em vez de pegar a última.
      const h = await historico(iAntigo);
      const l = h.find((x) => x.etapa_de === "aguardando_documento" && x.etapa_para === "agendado");
      confere(h.length === antesHist + 1 && !!l && /aposentada/i.test(l.observacao ?? ""),
        "a conversão grava histórico com observação", JSON.stringify(h));
    }

    console.log("\nO banco fecha a etapa");
    {
      const idTmp = await item(await colab(), "agendado", { agendada: "2026-12-01" });
      let erro = await tentar(`update itens_pendencia set etapa = 'aguardando_documento' where id = $1`, [idTmp]);
      confere(/check|Transição/i.test(erro ?? ""), "o check recusa aguardando_documento", erro);
      erro = await tentar(`insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa)
                           values ($1, $2, public.hoje() + 30, 'aguardando_documento')`, [cAntigo, aso.id]);
      confere(/check/i.test(erro ?? ""), "o check recusa criar item em aguardando_documento", erro);

      const { rows: [t] } = await client.query(
        `select public.fn_transicao_valida('agendado','aguardando_documento') as a,
                public.fn_transicao_valida('aguardando_documento','concluido') as b,
                public.fn_transicao_valida('aguardando_documento','inapto_em_tratativa') as c,
                public.fn_transicao_valida('aguardando_documento','cancelado') as d,
                public.fn_transicao_valida('agendado','concluido') as e,
                public.fn_transicao_valida('agendado','inapto_em_tratativa') as f,
                public.fn_transicao_valida('agendado','previsto') as g,
                public.fn_transicao_valida('agendado','cancelado') as h,
                public.fn_transicao_valida('tratativa_com_qsms','concluido') as i`);
      confere(!t.a && !t.b && !t.c && !t.d, "fn_transicao_valida recusa as transições de aguardando_documento", JSON.stringify(t));
      confere(t.e && t.f && t.g && t.h && t.i, "fn_transicao_valida aceita os caminhos que ficam", JSON.stringify(t));

      const { rows: [f] } = await client.query(
        `select to_regprocedure('public.fn_concluir_item(uuid,date,text,date,text,text,text)') as a`);
      confere(f.a === null, "fn_concluir_item não existe mais", JSON.stringify(f));
    }

    console.log("\nRegistrar resultado: apto encerra a jornada");
    {
      const c = await colab();
      const a = await item(c, "agendado", { agendada: "2026-12-01" });

      const semDoc = await como(operador,
        `select public.fn_registrar_resultado($1, 'fez_apto', public.hoje(), public.hoje(), 'apto')`, [a]);
      confere(!!semDoc.erro && (await ler(a)).etapa === "agendado",
        "fez e apto sem ASO é recusado e o item continua em agendado", semDoc.erro);

      const r = await como(operador,
        `select public.fn_registrar_resultado($1, 'fez_apto', public.hoje(), public.hoje(), 'apto', null, 'aguarda/aso-teste.pdf')`, [a]);
      const i = await ler(a);
      confere(!r.erro && i.etapa === "concluido" && i.desfecho === "fez_apto",
        "fez e apto com ASO conclui direto, sem etapa no meio", r.erro ?? JSON.stringify(i));

      const { rows: ev } = await client.query(
        `select count(*)::int as n from eventos_requisito where colaborador_id = $1 and documento_url = 'aguarda/aso-teste.pdf'`, [c]);
      const { rows: prox } = await client.query(
        `select count(*)::int as n from itens_pendencia where colaborador_id = $1 and etapa = 'previsto'`, [c]);
      confere(ev[0].n === 1 && prox[0].n === 1, "grava o ASO e abre o próximo ciclo em Definir data", JSON.stringify([ev[0], prox[0]]));

      const h = await historico(a);
      // `criado_em` é igual dentro da transação: procura a linha em vez de pegar a última.
      confere(h.some((l) => l.etapa_de === "agendado" && l.etapa_para === "concluido")
        && !h.some((l) => l.etapa_para === "aguardando_documento"),
        "o histórico vai de agendado direto para concluido", JSON.stringify(h));
    }

    console.log("\nA migration pode rodar duas vezes");
    {
      const antes = (await client.query(`select count(*)::int as n from historico_item`)).rows[0].n;
      const sql = fs.readFileSync(path.join(raiz, "supabase", "migrations", "0035_sem_aguardando_documento.sql"), "utf-8");
      const erro = await tentar(sql);
      const depois = (await client.query(`select count(*)::int as n from historico_item`)).rows[0].n;
      confere(!erro && antes === depois, "a 0035 roda de novo sem erro e sem histórico novo", erro ?? `${antes} -> ${depois}`);
    }
  } finally {
    await client.query("rollback");
  }

  confere((await residuo()) === 0, "nada ficou no banco");
  if (carregou) {
    const { rows } = await client.query(SONDA_0035);
    confere(rows[0].aplicada === false, "a 0035 não ficou no banco");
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
