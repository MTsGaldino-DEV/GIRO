// Teste do fluxo de acompanhamento sem o QSMS no sistema (migration 0028).
//
//   npm run teste:acompanhamento
//
// Spec: docs/superpowers/specs/2026-12-02-acompanhamento-sem-qsms-design.md
//
// Só existe o banco de produção, e a 0028 só é aplicada na virada. Por isso tudo
// roda dentro de UMA transação que termina em rollback: logo depois do `begin`,
// aplicarSePendente carrega a 0028 na própria transação (se o banco ainda não a
// tem) e nada chega a ser gravado. Os dados de teste usam matrícula 999501 a
// 999520 e e-mails acomp-*@exemplo.invalido. A limpeza no `finally` e a
// conferência de resíduo são uma segunda garantia.
//
// As Tarefas 2 e 3 acrescentam casos antes do `finally` de main(), cada grupo
// com seu console.log de título.

import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { carregarEnv } from "./lib/env.mjs";
import { aplicarSePendente } from "./lib/migracao-pendente.mjs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
carregarEnv(raiz);

const client = new pg.Client({
  connectionString: process.env.SUPABASE_DB_URL,
  ssl: { rejectUnauthorized: false },
});

let passou = 0;
let falhou = 0;
const ok = (d) => { passou++; console.log(`  ok    ${d}`); };
const erro = (d, x) => { falhou++; console.log(`  FALHA ${d}${x ? `\n        ${x}` : ""}`); };
const confere = (cond, d, x) => (cond ? ok(d) : erro(d, x));

const MATRICULAS = Array.from({ length: 20 }, (_, i) => 999501 + i);
const EMAILS = [
  "acomp-supervisor@exemplo.invalido",
  "acomp-admin@exemplo.invalido",
  "acomp-sem-perfil@exemplo.invalido",
];

let sp = 0;

/** Roda `fn` como `authenticated` com o uid informado, num savepoint sempre desfeito. */
async function sessao(uid, fn) {
  const nome = `sp_${++sp}`;
  await client.query(`savepoint ${nome}`);
  try {
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: uid, role: "authenticated" }),
    ]);
    await client.query("set local role authenticated");
    return await fn();
  } finally {
    await client.query(`rollback to savepoint ${nome}`);
    const { rows } = await client.query("select current_user as u");
    if (rows[0].u === "authenticated") {
      throw new Error("o papel authenticated não foi desfeito ao fim da sessão");
    }
  }
}

/** Devolve a mensagem de erro (e o código), se houver; o savepoint mantém a transação viva. */
async function tentar(sql, params) {
  await client.query("savepoint chamada");
  try {
    await client.query(sql, params);
    await client.query("release savepoint chamada");
    return null;
  } catch (e) {
    await client.query("rollback to savepoint chamada");
    return { mensagem: e.message, codigo: e.code };
  }
}

async function limpar() {
  await client.query(`delete from colaboradores where matricula = any($1)`, [MATRICULAS]);
  await client.query(`delete from perfis where email = any($1)`, [EMAILS]);
  await client.query(`delete from auth.users where email = any($1)`, [EMAILS]);
}

async function residuo() {
  const { rows } = await client.query(
    `select
       (select count(*) from colaboradores where matricula = any($1))::int as colaboradores,
       (select count(*) from perfis where email = any($2))::int as perfis,
       (select count(*) from auth.users where email = any($2))::int as usuarios,
       (select count(*) from auditoria_colaborador a
          join colaboradores c on c.id = a.colaborador_id
         where c.matricula = any($1))::int as auditoria`,
    [MATRICULAS, EMAILS]
  );
  return rows[0];
}

async function main() {
  await client.connect();
  console.log("Teste do acompanhamento sem o QSMS (0028)\n");

  const antes = await residuo();
  if (Object.values(antes).some((n) => n > 0)) {
    throw new Error(`há resíduo de teste antes de começar: ${JSON.stringify(antes)}`);
  }

  let carregou = false;
  await client.query("begin");
  try {
    carregou = await aplicarSePendente(
      client,
      "0028_acompanhamento.sql",
      "select public.fn_transicao_valida('data_proposta','confirmando_supervisor') as aplicada"
    );
    console.log(
      carregou
        ? "0028 carregada dentro da transação (será desfeita no rollback).\n"
        : "0028 já está aplicada no banco.\n"
    );

    const { rows: tipos } = await client.query(
      `select id, nome from tipos_requisito
        where nome in ('ASO Periódico', 'Avaliação Psicossocial (AVP)')`
    );
    const aso = tipos.find((t) => t.nome === "ASO Periódico");
    const avp = tipos.find((t) => t.nome === "Avaliação Psicossocial (AVP)");
    if (!aso || !avp) throw new Error("tipos ASO/AVP não encontrados");

    // ---- cenário -----------------------------------------------------------
    const colab = async (matricula) => {
      const { rows } = await client.query(
        `insert into colaboradores (matricula, nome, cargo, situacao, ativo)
         values ($1, 'TESTE ACOMPANHAMENTO', 'Cargo Teste', 'trabalhando', true) returning id`,
        [matricula]
      );
      return rows[0].id;
    };
    const item = async (colabId, tipo, etapa = "previsto") => {
      const { rows } = await client.query(
        `insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa)
         values ($1, $2, public.hoje() + 30, $3) returning id`,
        [colabId, tipo.id, etapa]
      );
      return rows[0].id;
    };
    const usuario = async (email, papel, nome) => {
      const { rows } = await client.query(
        `insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
         values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated',
                 'authenticated', $1, now(), now()) returning id`,
        [email]
      );
      await client.query(
        `insert into perfis (id, email, nome, papel) values ($1, $2, $3, $4)`,
        [rows[0].id, email, nome, papel]
      );
      return rows[0].id;
    };
    const itemDe = async (id) => {
      const { rows } = await client.query(
        `select etapa, sla_vence_em, etapa_desde from itens_pendencia where id = $1`, [id]
      );
      return rows[0];
    };

    // ---- etapas ------------------------------------------------------------
    console.log("Etapas");
    const cA = await colab(999501);
    const cB = await colab(999502);

    const eConf = await tentar(
      `insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa)
       values ($1, $2, public.hoje() + 30, 'confirmando_supervisor')`, [cA, aso.id]
    );
    confere(!eConf, "etapas novas aceitas: confirmando_supervisor", eConf?.mensagem);
    const eTrat = await tentar(
      `insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa)
       values ($1, $2, public.hoje() + 30, 'tratativa_com_qsms')`, [cA, avp.id]
    );
    confere(!eTrat, "etapas novas aceitas: tratativa_com_qsms", eTrat?.mensagem);
    const eRuim = await tentar(
      `insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa)
       values ($1, $2, public.hoje() + 30, 'etapa_que_nao_existe')`, [cB, aso.id]
    );
    confere(eRuim && eRuim.codigo === "23514", "etapa desconhecida continua barrada pelo check",
      eRuim ? `${eRuim.codigo} ${eRuim.mensagem}` : "passou");

    // ---- transições --------------------------------------------------------
    console.log("\nTransições");
    const NOVAS = [
      ["data_proposta", "confirmando_supervisor"],
      ["confirmando_supervisor", "agendado"],
      ["confirmando_supervisor", "data_proposta"],
      ["confirmando_supervisor", "previsto"],
      ["enviado_clinica", "previsto"],
      ["inapto_em_tratativa", "tratativa_com_qsms"],
      ["tratativa_com_qsms", "inapto_em_tratativa"],
      ["data_solicitada", "previsto"],
      // conferência de ASO (spec §6.4): a qualquer etapa aberta -> concluido
      ...["previsto", "data_solicitada", "data_proposta", "confirmando_supervisor", "agendado",
        "inapto_em_tratativa", "tratativa_com_qsms"].map((de) => [de, "concluido"]),
      // conferência de ASO inapto
      ...["previsto", "data_proposta", "confirmando_supervisor", "agendado"]
        .map((de) => [de, "inapto_em_tratativa"]),
      // cancelamento das etapas novas
      ["confirmando_supervisor", "cancelado"],
      ["tratativa_com_qsms", "cancelado"],
    ];
    const ANTIGAS = [
      ["previsto", "data_proposta"], ["data_proposta", "agendado"], ["agendado", "previsto"],
      ["data_proposta", "previsto"], ["enviado_clinica", "concluido"],
      ["enviado_clinica", "inapto_em_tratativa"], ["aguardando_documento", "concluido"],
      ["inapto_em_tratativa", "cancelado"], ["previsto", "cancelado"],
    ];
    const INVALIDAS = [
      ["concluido", "previsto"], ["cancelado", "previsto"], ["concluido", "agendado"],
      ["tratativa_com_qsms", "agendado"], ["previsto", "confirmando_supervisor"],
    ];
    const valida = async (de, para) => {
      const { rows } = await client.query(`select public.fn_transicao_valida($1, $2) as v`, [de, para]);
      return rows[0].v;
    };
    const naoAceitas = [];
    for (const [de, para] of NOVAS) if ((await valida(de, para)) !== true) naoAceitas.push(`${de}->${para}`);
    confere(naoAceitas.length === 0,
      `transições novas: ${NOVAS.length} pares aceitos`, `recusados: ${naoAceitas.join(", ")}`);
    const perdidas = [];
    for (const [de, para] of ANTIGAS) if ((await valida(de, para)) !== true) perdidas.push(`${de}->${para}`);
    confere(perdidas.length === 0,
      `transições da 0018 continuam valendo (${ANTIGAS.length} conferidas)`, `perdidas: ${perdidas.join(", ")}`);
    const abertas = [];
    for (const [de, para] of INVALIDAS) if ((await valida(de, para)) !== false) abertas.push(`${de}->${para}`);
    confere(abertas.length === 0,
      `transições inválidas seguem recusadas (${INVALIDAS.length} conferidas)`, `aceitas: ${abertas.join(", ")}`);

    // ---- dias úteis --------------------------------------------------------
    console.log("\nDias úteis");
    const somar = async (inicio, dias) => {
      const { rows } = await client.query(
        `select public.fn_somar_dias_uteis($1::timestamptz, $2::int) as t,
                ($3::timestamptz) as esperado`,
        [inicio.de, dias, inicio.esperado]
      );
      return rows[0];
    };
    const CASOS_UTEIS = [
      ["sexta 04/12 10h + 3", { de: "2026-12-04 10:00-03", esperado: "2026-12-09 10:00-03" }, 3],
      ["sábado 05/12 10h + 3", { de: "2026-12-05 10:00-03", esperado: "2026-12-09 10:00-03" }, 3],
      ["segunda 07/12 10h + 3", { de: "2026-12-07 10:00-03", esperado: "2026-12-10 10:00-03" }, 3],
    ];
    for (const [rotulo, datas, dias] of CASOS_UTEIS) {
      const r = await somar(datas, dias);
      confere(r.t && r.t.getTime() === r.esperado.getTime(),
        `dias úteis: ${rotulo} = ${datas.esperado}`, `veio ${r.t?.toISOString()}`);
    }
    const { rows: zero } = await client.query(
      `select public.fn_somar_dias_uteis('2026-12-04 10:00-03'::timestamptz, 0) as t,
              public.fn_somar_dias_uteis(null, 3) as n`
    );
    confere(zero[0].t.getTime() === new Date("2026-12-04T10:00:00-03:00").getTime() && zero[0].n === null,
      "dias úteis: zero dias devolve o próprio início e início nulo devolve nulo");

    // ---- SLA e dono --------------------------------------------------------
    console.log("\nSLA e dono");
    const iB = await item(cB, aso, "previsto");
    const { rows: donoPrev } = await client.query(
      `select dono from vw_itens_abertos where item_id = $1`, [iB]
    );
    confere(donoPrev[0]?.dono === "operador", "dono operador: item em previsto", JSON.stringify(donoPrev[0]));

    await client.query(`update itens_pendencia set etapa = 'data_proposta' where id = $1`, [iB]);
    const sla = await client.query(
      `select i.sla_vence_em = public.fn_somar_dias_uteis(now(), 3) as igual,
              (select dono from vw_itens_abertos where item_id = i.id) as dono
         from itens_pendencia i where i.id = $1`, [iB]
    );
    confere(sla.rows[0].igual === true, "SLA de aguardando QSMS: 3 dias úteis a partir de agora",
      JSON.stringify(sla.rows[0]));
    confere(sla.rows[0].dono === "operador", "dono operador: item em data_proposta");

    await client.query(`update itens_pendencia set etapa = 'confirmando_supervisor' where id = $1`, [iB]);
    const slaConf = (await itemDe(iB)).sla_vence_em;
    const { rows: esp } = await client.query(`select public.fn_somar_dias_uteis(now(), 3) as t`);
    confere(slaConf.getTime() === esp[0].t.getTime(), "SLA de confirmando_supervisor: 3 dias úteis");

    const { rows: colsView } = await client.query(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = 'vw_itens_abertos'
        order by ordinal_position desc limit 1`
    );
    confere(colsView[0].column_name === "data_sugerida_qsms",
      "vw_itens_abertos: data_sugerida_qsms é a última coluna", colsView[0].column_name);

    const { rows: novasCols } = await client.query(
      `select table_name, column_name from information_schema.columns
        where table_schema = 'public'
          and ((table_name = 'itens_pendencia' and column_name = 'data_sugerida_qsms')
            or (table_name = 'eventos_requisito' and column_name = 'geset_cobrado_em'))`
    );
    confere(novasCols.length === 2, "colunas data_sugerida_qsms e geset_cobrado_em existem",
      JSON.stringify(novasCols));

    // ---- perfis ------------------------------------------------------------
    console.log("\nPerfis e configurações");
    const uidSup = await usuario(EMAILS[0], "supervisor", "Teste Acompanhamento Supervisor");
    const { rows: semVinculo } = await client.query(
      `select papel, supervisor_id from perfis where id = $1`, [uidSup]
    );
    confere(semVinculo[0]?.papel === "supervisor" && semVinculo[0].supervisor_id === null,
      "supervisor sem vínculo: insert em perfis com supervisor_id nulo passa", JSON.stringify(semVinculo[0]));
    const uidAdmin = await usuario(EMAILS[1], "admin", "Teste Acompanhamento Admin");
    const uidSemPerfil = (await client.query(
      `insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
       values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated',
               'authenticated', $1, now(), now()) returning id`, [EMAILS[2]]
    )).rows[0].id;

    const { rows: cfgSeed } = await client.query(
      `select chave, valor from configuracoes where chave in ('email_qsms', 'email_qsms_copia')`
    );
    confere(cfgSeed.length === 2, "configuracoes tem as chaves email_qsms e email_qsms_copia",
      JSON.stringify(cfgSeed));

    await sessao(uidSup, async () => {
      const { rows } = await client.query(`select chave from configuracoes`);
      confere(rows.length === 2, "configurações: operador lê as 2 linhas", `n = ${rows.length}`);
      const up = await client.query(
        `update configuracoes set valor = 'x@exemplo.invalido' where chave = 'email_qsms'`
      );
      confere(up.rowCount === 0, "configurações: supervisor não altera (RLS)", `rowCount = ${up.rowCount}`);
      const ins = await tentar(`insert into configuracoes (chave, valor) values ('outra', 'x')`);
      confere(ins !== null, "configurações: supervisor não insere", "passou");
      const del = await tentar(`delete from configuracoes`);
      confere(del && del.codigo === "42501", "configurações: supervisor não apaga (sem delete)",
        del ? `${del.codigo} ${del.mensagem}` : "passou");
    });

    await sessao(uidAdmin, async () => {
      const up = await client.query(
        `update configuracoes set valor = 'qsms@exemplo.invalido', atualizado_por = $1
          where chave = 'email_qsms'`, [uidAdmin]
      );
      confere(up.rowCount === 1, "configurações: admin altera", `rowCount = ${up.rowCount}`);
      const del = await tentar(`delete from configuracoes`);
      confere(del && del.codigo === "42501", "configurações: nem o admin apaga (sem delete)",
        del ? `${del.codigo} ${del.mensagem}` : "passou");
    });

    await sessao(uidSemPerfil, async () => {
      const { rows } = await client.query(`select chave from configuracoes`);
      confere(rows.length === 0, "configurações: usuário sem perfil não lê", `n = ${rows.length}`);
    });

    const { rows: grants } = await client.query(
      `select has_table_privilege('anon', 'public.configuracoes', 'select') as anon_le,
              has_table_privilege('anon', 'public.configuracoes', 'update') as anon_escreve,
              has_table_privilege('authenticated', 'public.configuracoes', 'delete') as auth_apaga`
    );
    confere(!grants[0].anon_le && !grants[0].anon_escreve && !grants[0].auth_apaga,
      "configurações: anon sem acesso e authenticated sem delete", JSON.stringify(grants[0]));

    // ---- Tarefa 2 e Tarefa 3 acrescentam casos aqui ------------------------
  } finally {
    await client.query("rollback");
    await limpar();
  }

  const depois = await residuo();
  confere(Object.values(depois).every((n) => n === 0),
    "nenhum dado de teste ficou no banco", JSON.stringify(depois));

  if (carregou) {
    const { rows: marca } = await client.query(
      `select to_regclass('public.configuracoes') is not null as tabela,
              public.fn_transicao_valida('data_proposta','confirmando_supervisor') as transicao`
    );
    confere(!marca[0].tabela && !marca[0].transicao,
      "a 0028 não ficou no banco depois do rollback", JSON.stringify(marca[0]));
  }

  console.log(`\n${passou} passaram, ${falhou} falharam.`);
  if (falhou > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error("\nErro no teste:", e.message);
    process.exitCode = 1;
  })
  .finally(() => client.end());
