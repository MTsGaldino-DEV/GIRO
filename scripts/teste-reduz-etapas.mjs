// Teste da redução de etapas (migration 0034).
//
//   npm run teste:reduz-etapas
//
// Só existe o banco de produção: tudo roda dentro de UMA transação que termina em
// rollback. A 0028 e a 0032 (e depois a 0034) são carregadas na própria transação
// enquanto o banco não as tiver. Dados de teste: matrículas 999801 a 999830 e o
// e-mail reduz-supervisor@exemplo.invalido.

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

const MATRICULAS = Array.from({ length: 30 }, (_, i) => 999801 + i);
const EMAILS = ["reduz-supervisor@exemplo.invalido"];

const SONDA_0028 = `select to_regprocedure('public.fn_enviar_data_qsms(uuid[],date,text)') is not null as aplicada`;
const SONDA_0032 = `select to_regprocedure('public.fn_mover_etapa(uuid,text,date,text)') is not null as aplicada`;
const SONDA_0034 = `select (to_regprocedure('public.fn_enviar_data_qsms(uuid[],date,text)') is not null
  and to_regprocedure('public.fn_supervisor_aceitou(uuid[],text)') is null) as aplicada`;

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
  console.log("Teste da redução de etapas (0034)\n");
  if (await residuo()) throw new Error("há resíduo de teste antes de começar");

  let carregou = false;
  await client.query("begin");
  try {
    await aplicarSePendente(client, "0028_acompanhamento.sql", SONDA_0028);
    await aplicarSePendente(client, "0032_mover_etapa.sql", SONDA_0032);

    const { rows: tipos } = await client.query(
      `select id, nome from tipos_requisito where nome in ('ASO Periódico', 'Avaliação Psicossocial (AVP)')`);
    const aso = tipos.find((t) => t.nome === "ASO Periódico");
    const avp = tipos.find((t) => t.nome === "Avaliação Psicossocial (AVP)");
    if (!aso || !avp) throw new Error("tipos ASO/AVP não encontrados");

    const { rows: [u] } = await client.query(
      `insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
       values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $1, now(), now())
       returning id`, [EMAILS[0]]);
    await client.query(`insert into perfis (id, email, nome, papel) values ($1, $2, 'TESTE REDUZ', 'supervisor')`,
      [u.id, EMAILS[0]]);
    const operador = u.id;

    const { rows: [d] } = await client.query(
      `select (public.hoje() - 1)::text as ontem, public.hoje()::text as hoje,
              (public.hoje() + 3)::text as d3, (public.hoje() + 5)::text as d5, (public.hoje() + 9)::text as d9`);

    let matricula = 999800;
    const colab = async () => (await client.query(
      `insert into colaboradores (matricula, nome, cargo, situacao, ativo)
       values ($1, 'TESTE REDUZ', 'Cargo Teste', 'trabalhando', true) returning id`, [++matricula])).rows[0].id;
    const item = async (colabId, tipo, etapa, extra = {}) => (await client.query(
      `insert into itens_pendencia
         (colaborador_id, tipo_requisito_id, data_vencimento, etapa, data_liberacao_proposta,
          data_sugerida_qsms, data_agendada, clinica, compareceu)
       values ($1, $2, public.hoje() + 30, $3, $4, $5, $6, $7, $8) returning id`,
      [colabId, tipo.id, etapa, extra.proposta ?? null, extra.sugerida ?? null, extra.agendada ?? null,
       extra.clinica ?? null, extra.compareceu ?? null])).rows[0].id;
    const ler = async (id) => (await client.query(
      `select etapa, data_liberacao_proposta::text as proposta, data_sugerida_qsms::text as sugerida,
              data_agendada::text as agendada, clinica, compareceu
         from itens_pendencia where id = $1`, [id])).rows[0];
    const historico = async (id) => (await client.query(
      `select etapa_de, etapa_para, observacao from historico_item where item_id = $1 order by criado_em, id`,
      [id])).rows;

    // ---- itens nas etapas que vão sair, criados ANTES da 0034 ----------------
    // Com a 0034 já no banco o check barra a criação de itens nas etapas antigas: a
    // conversão só é provada enquanto a migration ainda é carregada na transação.
    const jaAplicada = (await client.query(SONDA_0034)).rows[0].aplicada;
    const cConf = await colab();
    const cExame = await colab();
    let iConf, iExame, antesConf, antesExame;
    if (!jaAplicada) {
      iConf = await item(cConf, aso, "confirmando_supervisor", { proposta: d.d3, sugerida: d.d5 });
      iExame = await item(cExame, aso, "enviado_clinica", { agendada: d.ontem, clinica: "Clínica Teste", compareceu: true });
      antesConf = (await historico(iConf)).length;
      antesExame = (await historico(iExame)).length;
    }

    carregou = await aplicarSePendente(client, "0034_reduz_etapas.sql", SONDA_0034);
    console.log(carregou ? "0034 carregada dentro da transação (será desfeita).\n" : "0034 já está aplicada.\n");

    console.log("Conversão dos itens abertos");
    if (jaAplicada) {
      console.log("  (0034 já aplicada no banco: conversão provada na carga da migration, não repetida aqui)");
    } else {
      const c = await ler(iConf);
      confere(c.etapa === "previsto" && c.sugerida === d.d5,
        "converte confirmando_supervisor em previsto e mantém data_sugerida_qsms", JSON.stringify(c));
      const e = await ler(iExame);
      confere(e.etapa === "agendado" && e.agendada === d.ontem && e.clinica === "Clínica Teste" && e.compareceu === true,
        "converte enviado_clinica em agendado e preserva data_agendada, clínica e compareceu", JSON.stringify(e));
      const hc = await historico(iConf);
      const he = await historico(iExame);
      // `criado_em` é igual dentro da transação: procura a linha em vez de pegar a última.
      const lc = hc.find((x) => x.etapa_de === "confirmando_supervisor" && x.etapa_para === "previsto");
      const le = he.find((x) => x.etapa_de === "enviado_clinica" && x.etapa_para === "agendado");
      confere(hc.length === antesConf + 1 && !!lc && /aposentada/i.test(lc.observacao ?? "")
        && he.length === antesExame + 1 && !!le && /aposentada/i.test(le.observacao ?? ""),
        "a conversão grava histórico com observação", JSON.stringify([hc, he]));
    }

    console.log("\nO banco fecha as etapas aposentadas");
    {
      const { id: idTmp } = { id: await item(await colab(), aso, "previsto") };
      let erro = await tentar(`update itens_pendencia set etapa = 'confirmando_supervisor' where id = $1`, [idTmp]);
      confere(/check|Transição/i.test(erro ?? ""), "o check recusa confirmando_supervisor", erro);
      erro = await tentar(`update itens_pendencia set etapa = 'enviado_clinica' where id = $1`, [idTmp]);
      confere(/check|Transição/i.test(erro ?? ""), "o check recusa enviado_clinica", erro);
      erro = await tentar(`insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa)
                           values ($1, $2, public.hoje() + 30, 'enviado_clinica')`, [cConf, avp.id]);
      confere(/check/i.test(erro ?? ""), "o check recusa criar item em etapa aposentada", erro);
      const { rows: [t] } = await client.query(
        `select public.fn_transicao_valida('data_proposta','confirmando_supervisor') as a,
                public.fn_transicao_valida('agendado','enviado_clinica') as b,
                public.fn_transicao_valida('data_proposta','previsto') as c,
                public.fn_transicao_valida('agendado','concluido') as e,
                public.fn_transicao_valida('agendado','inapto_em_tratativa') as f,
                public.fn_transicao_valida('agendado','previsto') as g`);
      confere(t.a === false && t.b === false, "fn_transicao_valida recusa as transições das etapas aposentadas", JSON.stringify(t));
      confere(t.c && t.e && t.f && t.g, "fn_transicao_valida aceita os caminhos que ficam", JSON.stringify(t));
      const { rows: [f] } = await client.query(
        `select to_regprocedure('public.fn_supervisor_aceitou(uuid[],text)') as a,
                to_regprocedure('public.fn_enviar_clinica(uuid,text)') as b`);
      confere(f.a === null && f.b === null, "fn_supervisor_aceitou e fn_enviar_clinica não existem mais", JSON.stringify(f));
    }

    console.log("\nQSMS sugeriu outra data");
    {
      const c = await colab();
      const a = await item(c, aso, "data_proposta", { proposta: d.d3 });
      const r = await como(operador, "select public.fn_registrar_resposta_qsms(array[$1]::uuid[], 'sugeriu', $2)", [a, d.d9]);
      const i = await ler(a);
      confere(!r.erro && i.etapa === "previsto" && i.sugerida === d.d9 && i.proposta === null,
        "QSMS sugeriu: vai para previsto com data_sugerida_qsms e sem data_liberacao_proposta", r.erro ?? JSON.stringify(i));

      const c2 = await colab();
      const a2 = await item(c2, aso, "data_proposta", { proposta: d.d3 });
      const v2 = await item(c2, avp, "data_proposta", { proposta: d.d3 });
      const r2 = await como(operador, "select public.fn_registrar_resposta_qsms(array[$1, $2]::uuid[], 'sugeriu', $3)", [a2, v2, d.d9]);
      const [ia, iv] = [await ler(a2), await ler(v2)];
      confere(!r2.erro && ia.etapa === "previsto" && iv.etapa === "previsto" && ia.sugerida === d.d9 && iv.sugerida === d.d9,
        "QSMS sugeriu em lote ASO + AVP: os dois vão para previsto", r2.erro ?? JSON.stringify([ia, iv]));

      const r3 = await como(operador, "select public.fn_enviar_data_qsms(array[$1]::uuid[], $2)", [a, d.d9]);
      const i3 = await ler(a);
      confere(!r3.erro && i3.etapa === "data_proposta" && i3.proposta === d.d9 && i3.sugerida === null,
        "enviar data de novo a partir de previsto zera data_sugerida_qsms", r3.erro ?? JSON.stringify(i3));

      const r4 = await como(operador, "select public.fn_registrar_resposta_qsms(array[$1]::uuid[], 'aceitou')", [a]);
      confere(!r4.erro && (await ler(a)).etapa === "agendado", "QSMS aceitou continua indo para agendado", r4.erro);
    }

    console.log("\nMover");
    {
      const a = await item(await colab(), aso, "previsto");
      for (const destino of ["confirmando_supervisor", "enviado_clinica"]) {
        const r = await como(operador, "select public.fn_mover_etapa($1, $2, $3)", [a, destino, d.d5]);
        confere(/inválida/i.test(r.erro ?? ""), `fn_mover_etapa recusa ${destino}`, r.erro);
      }
      for (const [destino, data] of [["data_proposta", d.d5], ["agendado", d.d5], ["previsto", null]]) {
        const r = await como(operador, "select public.fn_mover_etapa($1, $2, $3)", [a, destino, data]);
        confere(!r.erro && (await ler(a)).etapa === destino, `fn_mover_etapa aceita ${destino}`, r.erro);
      }
    }

    console.log("\nResultado direto do Agendado");
    {
      const a = await item(await colab(), aso, "agendado", { agendada: d.ontem });
      const r = await como(operador,
        `select public.fn_registrar_resultado($1, 'fez_apto', public.hoje(), public.hoje(), 'apto', null, 'reduz/aso-teste.pdf')`, [a]);
      confere(!r.erro && (await ler(a)).etapa === "concluido", "fez e apto a partir de agendado conclui", r.erro);

      for (const [desfecho, esperado] of [["faltou", "previsto"], ["incompleto", "previsto"],
        ["retorno_necessario", "previsto"], ["fez_inapto", "inapto_em_tratativa"]]) {
        const x = await item(await colab(), aso, "agendado", { agendada: d.ontem });
        const rd = await como(operador, "select public.fn_registrar_resultado($1, $2)", [x, desfecho]);
        confere(!rd.erro && (await ler(x)).etapa === esperado, `${desfecho} a partir de agendado vai para ${esperado}`, rd.erro);
      }

      const p = await item(await colab(), aso, "previsto");
      const rp = await como(operador, "select public.fn_registrar_resultado($1, 'faltou')", [p]);
      confere(!!rp.erro, "resultado fora de agendado e das tratativas continua recusado");
    }

    console.log("\nA migration pode rodar duas vezes");
    {
      const antes = (await client.query(`select count(*)::int as n from historico_item`)).rows[0].n;
      const sql = fs.readFileSync(path.join(raiz, "supabase", "migrations", "0034_reduz_etapas.sql"), "utf-8");
      const erro = await tentar(sql);
      const depois = (await client.query(`select count(*)::int as n from historico_item`)).rows[0].n;
      confere(!erro && antes === depois, "a 0034 roda de novo sem erro e sem histórico novo", erro ?? `${antes} -> ${depois}`);
    }
  } finally {
    await client.query("rollback");
  }

  confere((await residuo()) === 0, "nada ficou no banco");
  if (carregou) {
    const { rows } = await client.query(SONDA_0034);
    confere(rows[0].aplicada === false, "a 0034 não ficou no banco");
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
