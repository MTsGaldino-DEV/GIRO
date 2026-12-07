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
    const { rows: tipos } = await client.query(
      `select id, nome from tipos_requisito
        where nome in ('ASO Periódico', 'Avaliação Psicossocial (AVP)')`
    );
    const aso = tipos.find((t) => t.nome === "ASO Periódico");
    const avp = tipos.find((t) => t.nome === "Avaliação Psicossocial (AVP)");
    if (!aso || !avp) throw new Error("tipos ASO/AVP não encontrados");

    // ---- fixtures da conversão (Tarefa 3) ------------------------------------
    // A conversão dos itens em andamento roda no carregamento da 0028. Para
    // testá-la, os itens em data_solicitada e data_proposta, com etapa_desde
    // antigo, precisam existir ANTES de a migration ser carregada. O insert usa
    // só códigos que o check antigo e o novo aceitam. (O trigger grava etapa_desde
    // = now() no insert, então o valor antigo vem de um update que não muda a etapa.)
    const preCol = async (matricula) => (await client.query(
      `insert into colaboradores (matricula, nome, cargo, situacao, ativo)
       values ($1, 'TESTE ACOMPANHAMENTO', 'Cargo Teste', 'trabalhando', true) returning id`,
      [matricula]
    )).rows[0].id;
    const cConvSol = await preCol(999515);
    const cConvProp = await preCol(999516);
    const itemConv = async (colabId, etapa, comLiberacao) => (await client.query(
      `insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa,
                                    data_liberacao_proposta)
       values ($1, $2, public.hoje() + 30, $3, case when $4::boolean then public.hoje() + 5 end)
       returning id`,
      [colabId, aso.id, etapa, comLiberacao]
    )).rows[0].id;
    const convSol = await itemConv(cConvSol, "data_solicitada", false);
    const convProp = await itemConv(cConvProp, "data_proposta", true);
    await client.query(
      `update itens_pendencia set etapa_desde = now() - interval '20 days' where id = any($1)`,
      [[convSol, convProp]]
    );
    const { rows: [desdeAntes] } = await client.query(
      `select (select etapa_desde from itens_pendencia where id = $1) as sol,
              (select etapa_desde from itens_pendencia where id = $2) as prop`, [convSol, convProp]
    );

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

    // A 0029 troca a fn_confirmar_aso_conferencia: os casos da conferência abaixo
    // valem contra a função nova.
    await aplicarSePendente(
      client,
      "0029_avp_conferencia.sql",
      `select exists(select 1 from information_schema.columns
         where table_schema = 'public' and table_name = 'aso_arquivos' and column_name = 'tipo') as aplicada`
    );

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
    const neg = await tentar(`select public.fn_somar_dias_uteis(now(), -1)`);
    confere(neg && neg.codigo === "22023", "dias úteis: p_dias negativo levanta exceção",
      neg ? `${neg.codigo} ${neg.mensagem}` : "passou");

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
      confere(ins && ins.codigo === "42501", "configurações: supervisor não insere (RLS)",
        ins ? `${ins.codigo} ${ins.mensagem}` : "passou");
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

    // ---- RPCs do fluxo novo (Tarefa 2) --------------------------------------
    // Sempre como supervisor sem vínculo (a Adriana). Cada `sessao` é desfeita
    // ao fim, então os mesmos itens servem para vários casos.
    console.log("\nRPCs do fluxo novo");
    const cC = await colab(999503);
    const asoC = await item(cC, aso, "previsto");
    const avpC = await item(cC, avp, "previsto");
    const cD = await colab(999504);
    const avpD = await item(cD, avp, "previsto");
    const cE = await colab(999505);
    const asoE = await item(cE, aso, "inapto_em_tratativa");
    const cF = await colab(999506);
    const asoF = await item(cF, aso, "enviado_clinica");
    const cH = await colab(999507);
    const asoH = await item(cH, aso, "data_proposta");
    // etapa_desde e sla_vence_em recuados: now() é fixo na transação, então só
    // assim dá para provar que uma anotação não os recalcula.
    await client.query(
      `update itens_pendencia set etapa_desde = now() - interval '2 days',
              sla_vence_em = now() + interval '1 day' where id = $1`, [asoH]
    );

    const { rows: [dt] } = await client.query(
      `select (public.hoje() + 5)::text as d5, (public.hoje() + 9)::text as d9,
              (public.hoje() - 1)::text as ontem,
              to_char(public.hoje() + 5, 'DD/MM/YYYY') as d5br,
              to_char(public.hoje() + 9, 'DD/MM/YYYY') as d9br`
    );
    const enviar = (itens, data = dt.d5, obs = null) =>
      client.query(`select public.fn_enviar_data_qsms($1::uuid[], $2::date, $3)`, [itens, data, obs]);
    const responder = (itens, resposta, sugerida = null, hora = null, clinicaId = null, clinica = null) =>
      client.query(
        `select public.fn_registrar_resposta_qsms($1::uuid[], $2, $3::date, $4::time, $5::uuid, $6)`,
        [itens, resposta, sugerida, hora, clinicaId, clinica]
      );
    const estado = async (id) => (await client.query(
      `select etapa, data_liberacao_proposta::text as liberacao, data_agendada::text as agendada,
              data_sugerida_qsms::text as sugerida, hora_agendada::text as hora, clinica,
              etapa_desde, sla_vence_em
         from itens_pendencia where id = $1`, [id]
    )).rows[0];
    const historico = async (id) => (await client.query(
      `select etapa_de, etapa_para, observacao, autor from historico_item where item_id = $1`, [id]
    )).rows;

    await sessao(uidSup, async () => {
      // 1. enviar data: previsto -> data_proposta
      await enviar([asoC], dt.d5, "Combinado com o supervisor.");
      const e = await estado(asoC);
      confere(e.etapa === "data_proposta" && e.liberacao === dt.d5,
        "enviar data: previsto → data_proposta com data_liberacao_proposta gravada", JSON.stringify(e));
      const h = (await historico(asoC)).find((x) => x.etapa_de === "previsto" && x.etapa_para === "data_proposta");
      confere(h && h.observacao.includes("enviada ao QSMS") && h.observacao.includes(dt.d5br)
        && h.observacao.includes("Combinado com o supervisor.") && h.autor === uidSup,
        "enviar data: histórico traz a data, \"enviada ao QSMS\", a observação e o autor", JSON.stringify(h));
      const { rows: [sla] } = await client.query(
        `select sla_vence_em = public.fn_somar_dias_uteis(now(), 3) as igual
           from itens_pendencia where id = $1`, [asoC]
      );
      confere(sla.igual === true, "enviar data: SLA de 3 dias úteis a partir de agora");

      // 2. QSMS aceitou -> agendado com a data enviada (hora e clínica opcionais)
      await responder([asoC], "aceitou", null, "09:30", null, "Clínica Teste");
      const a = await estado(asoC);
      confere(a.etapa === "agendado" && a.agendada === dt.d5 && a.hora === "09:30:00" && a.clinica === "Clínica Teste",
        "QSMS aceitou → agendado com data_agendada igual à data enviada", JSON.stringify(a));
    });

    await sessao(uidSup, async () => {
      await enviar([asoC], dt.d5);
      const semOpcionais = await tentar(
        `select public.fn_registrar_resposta_qsms($1::uuid[], 'aceitou')`, [[asoC]]
      );
      confere(!semOpcionais, "QSMS aceitou: hora e clínica são opcionais", semOpcionais?.mensagem);
      const a = await estado(asoC);
      confere(a.etapa === "agendado" && a.agendada === dt.d5 && a.clinica === null,
        "QSMS aceitou sem hora nem clínica → agendado", JSON.stringify(a));
    });

    await sessao(uidSup, async () => {
      // 3. QSMS sugeriu -> confirmando_supervisor; supervisor aceitou -> agendado
      await enviar([asoC], dt.d5);
      await responder([asoC], "sugeriu", dt.d9);
      const s = await estado(asoC);
      confere(s.etapa === "confirmando_supervisor" && s.sugerida === dt.d9 && s.liberacao === dt.d5,
        "QSMS sugeriu → confirmando_supervisor com data_sugerida_qsms", JSON.stringify(s));
      const hs = (await historico(asoC)).find((x) => x.etapa_para === "confirmando_supervisor");
      confere(hs && hs.observacao.includes("QSMS sugeriu") && hs.observacao.includes(dt.d9br),
        "QSMS sugeriu: histórico traz \"QSMS sugeriu\" e a data", JSON.stringify(hs));
      const { rows: [sla] } = await client.query(
        `select sla_vence_em = public.fn_somar_dias_uteis(now(), 3) as igual
           from itens_pendencia where id = $1`, [asoC]
      );
      confere(sla.igual === true, "confirmando_supervisor: SLA de 3 dias úteis");

      await client.query(`select public.fn_supervisor_aceitou($1::uuid[], 'Supervisor topou.')`, [[asoC]]);
      const a = await estado(asoC);
      confere(a.etapa === "agendado" && a.agendada === dt.d9,
        "supervisor aceitou → agendado com a data sugerida pelo QSMS", JSON.stringify(a));
    });

    await sessao(uidSup, async () => {
      // 4. supervisor recusou: nova data ao QSMS a partir de confirmando_supervisor
      await enviar([asoC], dt.d5);
      await responder([asoC], "sugeriu", dt.d9);
      await enviar([asoC], dt.d9);
      const r = await estado(asoC);
      confere(r.etapa === "data_proposta" && r.liberacao === dt.d9 && r.sugerida === null,
        "supervisor recusou: confirmando_supervisor → data_proposta com a data nova e sem sugestão",
        JSON.stringify(r));
    });

    await sessao(uidSup, async () => {
      // 5. QSMS sem data -> previsto
      await enviar([asoC], dt.d5);
      await responder([asoC], "sem_data");
      const r = await estado(asoC);
      confere(r.etapa === "previsto" && r.liberacao === null,
        "QSMS sem data → previsto (data enviada limpa)", JSON.stringify(r));
    });

    await sessao(uidSup, async () => {
      // 6. ASO e AVP juntos
      await enviar([asoC, avpC], dt.d5);
      const [a, v] = [await estado(asoC), await estado(avpC)];
      confere(a.etapa === "data_proposta" && v.etapa === "data_proposta"
        && a.liberacao === dt.d5 && v.liberacao === dt.d5,
        "ASO e AVP juntos: enviar data move os dois", JSON.stringify([a.etapa, v.etapa]));
      await responder([asoC, avpC], "aceitou");
      const [a2, v2] = [await estado(asoC), await estado(avpC)];
      confere(a2.etapa === "agendado" && v2.etapa === "agendado" && a2.agendada === dt.d5 && v2.agendada === dt.d5,
        "ASO e AVP juntos: resposta do QSMS move os dois", JSON.stringify([a2.etapa, v2.etapa]));
    });

    await sessao(uidSup, async () => {
      // 7. lote misto falha inteiro
      await enviar([avpC], dt.d5);
      const e = await tentar(`select public.fn_enviar_data_qsms($1::uuid[], $2::date)`, [[asoC, avpC], dt.d5]);
      confere(e && /já mudou de etapa/.test(e.mensagem) && /Atualize a lista/.test(e.mensagem),
        "lote misto falha inteiro: a AVP já mudou, o erro manda atualizar a lista", e?.mensagem ?? "passou");
      const [a, v] = [await estado(asoC), await estado(avpC)];
      confere(a.etapa === "previsto" && v.etapa === "data_proposta" && (await historico(asoC)).length === 1,
        "lote misto falha inteiro: o ASO continua em previsto e sem histórico novo", JSON.stringify([a.etapa, v.etapa]));
    });

    await sessao(uidSup, async () => {
      // 8. regras de lote
      const dif = await tentar(`select public.fn_enviar_data_qsms($1::uuid[], $2::date)`, [[asoC, avpD], dt.d5]);
      confere(dif && /mesmo colaborador/.test(dif.mensagem),
        "lote de colaboradores diferentes recusado", dif?.mensagem ?? "passou");
      const mesmoTipo = await tentar(`select public.fn_enviar_data_qsms($1::uuid[], $2::date)`, [[asoC, asoC], dt.d5]);
      confere(mesmoTipo !== null, "lote com o mesmo item duas vezes recusado", "passou");
      const tres = await tentar(
        `select public.fn_enviar_data_qsms($1::uuid[], $2::date)`, [[asoC, avpC, avpD], dt.d5]
      );
      confere(tres !== null, "lote com 3 itens recusado", "passou");
      const vazio = await tentar(`select public.fn_enviar_data_qsms($1::uuid[], $2::date)`, [[], dt.d5]);
      confere(vazio !== null, "lote vazio recusado", "passou");
      const inexistente = await tentar(
        `select public.fn_enviar_data_qsms($1::uuid[], $2::date)`, [["00000000-0000-0000-0000-000000000000"], dt.d5]
      );
      confere(inexistente !== null, "item inexistente recusado", "passou");
      const intactos = [await estado(asoC), await estado(avpC), await estado(avpD)].every((x) => x.etapa === "previsto");
      confere(intactos, "lotes recusados não mudam nenhum item");
    });

    await sessao(uidSup, async () => {
      // 9. segunda chamada recusada (clique duplo em "Registrar e abrir e-mail")
      await enviar([asoC], dt.d5);
      const dupla = await tentar(`select public.fn_enviar_data_qsms($1::uuid[], $2::date)`, [[asoC], dt.d5]);
      confere(dupla && /já mudou de etapa/.test(dupla.mensagem),
        "segunda chamada recusada: erro \"já mudou de etapa\"", dupla?.mensagem ?? "passou");
      const n = (await historico(asoC)).filter((x) => x.etapa_de === "previsto" && x.etapa_para === "data_proposta").length;
      confere(n === 1, "segunda chamada recusada: uma só linha previsto→data_proposta no histórico", `n = ${n}`);
    });

    // 9b. item antigo em data_solicitada: "Enviar data ao QSMS" é a ação principal
    // dele (lib/acoes-etapa.ts), então a função tem de aceitar a etapa.
    const cSol = await colab(999530);
    const asoSol = await item(cSol, aso, "data_solicitada");
    await sessao(uidSup, async () => {
      const e = await tentar(`select public.fn_enviar_data_qsms($1::uuid[], $2::date)`, [[asoSol], dt.d5]);
      const x = await estado(asoSol);
      confere(!e && x.etapa === "data_proposta" && x.liberacao === dt.d5,
        "data_solicitada aceita Enviar data ao QSMS: vai para data_proposta com a data", e?.mensagem ?? JSON.stringify(x));
    });

    await sessao(uidSup, async () => {
      // 10. anotação não zera etapa_desde
      const antes = await estado(asoH);
      const nHist = (await historico(asoH)).length;
      await client.query(`select public.fn_reenviar_email_qsms($1::uuid[])`, [[asoH]]);
      const depois = await estado(asoH);
      const novas = (await historico(asoH)).filter((x) => x.etapa_de === "data_proposta" && x.etapa_para === "data_proposta");
      confere(depois.etapa === "data_proposta"
        && depois.etapa_desde.getTime() === antes.etapa_desde.getTime()
        && depois.sla_vence_em.getTime() === antes.sla_vence_em.getTime()
        && novas.length === 1 && novas[0].observacao === "E-mail reenviado ao QSMS."
        && novas[0].autor === uidSup && (await historico(asoH)).length === nHist + 1,
        "anotação não zera etapa_desde: reenvio de e-mail grava uma linha etapa_de = etapa_para",
        JSON.stringify({ antes: antes.etapa_desde, depois: depois.etapa_desde, novas: novas.length }));

      await client.query(`select public.fn_anotar_item($1, '  Ligou para o QSMS.  ')`, [asoH]);
      const apos = await estado(asoH);
      const nota = (await historico(asoH)).find((x) => x.observacao === "Ligou para o QSMS.");
      confere(nota && nota.etapa_de === "data_proposta" && nota.etapa_para === "data_proposta"
        && apos.etapa_desde.getTime() === antes.etapa_desde.getTime()
        && apos.sla_vence_em.getTime() === antes.sla_vence_em.getTime(),
        "anotar item: texto aparado, em qualquer etapa aberta, sem mexer em etapa_desde nem no SLA",
        JSON.stringify(nota));

      const curta = await tentar(`select public.fn_anotar_item($1, ' ab ')`, [asoH]);
      confere(curta !== null, "anotar item: menos de 3 caracteres recusado", "passou");
      const reenvioErrado = await tentar(`select public.fn_reenviar_email_qsms($1::uuid[])`, [[asoC]]);
      confere(reenvioErrado && /já mudou de etapa/.test(reenvioErrado.mensagem),
        "reenviar e-mail: fora de data_proposta recusado", reenvioErrado?.mensagem ?? "passou");
    });

    await sessao(uidSup, async () => {
      // 11. tratativa: inapto -> aguardando QSMS -> inapto
      const semTexto = await tentar(`select public.fn_enviar_tratativa_qsms($1, '   ')`, [asoE]);
      confere(semTexto !== null, "tratativa: texto obrigatório para enviar ao QSMS", "passou");
      await client.query(`select public.fn_enviar_tratativa_qsms($1, 'Exames complementares feitos.')`, [asoE]);
      const t = await estado(asoE);
      const ht = (await historico(asoE)).find((x) => x.etapa_para === "tratativa_com_qsms");
      confere(t.etapa === "tratativa_com_qsms" && ht && ht.observacao.includes("Exames complementares feitos."),
        "tratativa: inapto → aguardando QSMS, com o texto no histórico", JSON.stringify(t.etapa));
      const { rows: [sla] } = await client.query(
        `select sla_vence_em = public.fn_somar_dias_uteis(now(), 3) as igual
           from itens_pendencia where id = $1`, [asoE]
      );
      confere(sla.igual === true, "tratativa_com_qsms: SLA de 3 dias úteis");
      const dupla = await tentar(`select public.fn_enviar_tratativa_qsms($1, 'de novo')`, [asoE]);
      confere(dupla && /já mudou de etapa/.test(dupla.mensagem),
        "tratativa: segunda chamada recusada", dupla?.mensagem ?? "passou");
      await client.query(`select public.fn_tratativa_devolvida($1, 'QSMS pediu o laudo.')`, [asoE]);
      const d = await estado(asoE);
      confere(d.etapa === "inapto_em_tratativa" && d.sla_vence_em === null,
        "tratativa: QSMS pediu mais → de volta a inapto em tratativa", JSON.stringify(d));
    });

    await sessao(uidSup, async () => {
      // 12. fez e apto a partir da tratativa
      await client.query(`select public.fn_enviar_tratativa_qsms($1, 'Resolvido.')`, [asoE]);
      const semDoc = await tentar(
        `select public.fn_registrar_resultado($1, 'fez_apto', public.hoje(), public.hoje(), 'apto')`, [asoE]
      );
      confere(semDoc && /Anexe o ASO/.test(semDoc.mensagem),
        "fez e apto na tratativa continua exigindo o ASO anexado", semDoc?.mensagem ?? "passou");
      await client.query(
        `select public.fn_registrar_resultado($1, 'fez_apto', public.hoje(), public.hoje(), 'apto', null,
                'acomp/aso-teste.pdf')`, [asoE]
      );
      const c = await estado(asoE);
      const { rows: prox } = await client.query(
        `select etapa from itens_pendencia
          where colaborador_id = $1 and tipo_requisito_id = $2 and id <> $3`, [cE, aso.id, asoE]
      );
      confere(c.etapa === "concluido" && prox.length === 1 && prox[0].etapa === "previsto",
        "fez e apto a partir da tratativa: concluido e próximo ciclo aberto em previsto",
        JSON.stringify({ etapa: c.etapa, prox }));
    });

    await sessao(uidSup, async () => {
      // fez e apto direto do inapto em tratativa (sem passar pelo QSMS)
      await client.query(
        `select public.fn_registrar_resultado($1, 'fez_apto', public.hoje(), public.hoje(), 'apto', null,
                'acomp/aso-teste.pdf')`, [asoE]
      );
      confere((await estado(asoE)).etapa === "concluido", "fez e apto a partir do inapto em tratativa → concluido");
    });

    await sessao(uidSup, async () => {
      // continua valendo a partir de enviado_clinica
      await client.query(
        `select public.fn_registrar_resultado($1, 'fez_apto', public.hoje(), public.hoje(), 'apto', null,
                'acomp/aso-teste.pdf')`, [asoF]
      );
      confere((await estado(asoF)).etapa === "concluido", "fez e apto a partir de enviado_clinica continua valendo");
      const encerrado = await tentar(`select public.fn_anotar_item($1, 'Anotação tardia')`, [asoF]);
      confere(encerrado !== null, "anotar item: item concluído não recebe anotação", "passou");
      const fora = await tentar(
        `select public.fn_registrar_resultado($1, 'fez_apto', public.hoje(), public.hoje(), 'apto', null,
                'acomp/aso-teste.pdf')`, [asoC]
      );
      confere(fora !== null, "fez e apto em previsto continua recusado", "passou");
    });

    // 13. faltou / incompleto / retorno voltam a combinar data
    for (const desfecho of ["faltou", "incompleto", "retorno_necessario"]) {
      await sessao(uidSup, async () => {
        await client.query(`select public.fn_registrar_desfecho($1, $2)`, [asoF, desfecho]);
        const f = await estado(asoF);
        confere(f.etapa === "previsto", `${desfecho} volta a combinar data: enviado_clinica → previsto`, f.etapa);
      });
    }
    await sessao(uidSup, async () => {
      await client.query(`select public.fn_registrar_desfecho($1, 'fez_inapto')`, [asoF]);
      confere((await estado(asoF)).etapa === "inapto_em_tratativa", "fez e inapto continua indo para inapto_em_tratativa");
    });

    await sessao(uidSup, async () => {
      // 14. datas inválidas
      const passado = await tentar(`select public.fn_enviar_data_qsms($1::uuid[], $2::date)`, [[asoC], dt.ontem]);
      confere(passado !== null && passado.codigo === "23514", "data no passado recusada em enviar data ao QSMS",
        passado ? `${passado.codigo} ${passado.mensagem}` : "passou");
      const nula = await tentar(`select public.fn_enviar_data_qsms($1::uuid[], null)`, [[asoC]]);
      confere(nula !== null, "data nula recusada em enviar data ao QSMS", "passou");
      const hoje = await tentar(`select public.fn_enviar_data_qsms($1::uuid[], public.hoje())`, [[asoC]]);
      confere(hoje === null, "enviar data para hoje é aceito", hoje?.mensagem);
    });
    await sessao(uidSup, async () => {
      await enviar([asoC], dt.d5);
      const semData = await tentar(`select public.fn_registrar_resposta_qsms($1::uuid[], 'sugeriu')`, [[asoC]]);
      confere(semData !== null, "QSMS sugeriu: data sugerida obrigatória", "passou");
      const sugPassado = await tentar(
        `select public.fn_registrar_resposta_qsms($1::uuid[], 'sugeriu', $2::date)`, [[asoC], dt.ontem]
      );
      confere(sugPassado !== null, "QSMS sugeriu: data no passado recusada", "passou");
      const respostaRuim = await tentar(`select public.fn_registrar_resposta_qsms($1::uuid[], 'talvez')`, [[asoC]]);
      confere(respostaRuim !== null, "resposta do QSMS desconhecida recusada", "passou");
      const foraDeEtapa = await tentar(`select public.fn_supervisor_aceitou($1::uuid[])`, [[asoC]]);
      confere(foraDeEtapa && /já mudou de etapa/.test(foraDeEtapa.mensagem),
        "supervisor aceitou: só vale em confirmando_supervisor", foraDeEtapa?.mensagem ?? "passou");
      confere((await estado(asoC)).etapa === "data_proposta", "respostas recusadas não mudam o item");
    });

    // 15. permissões
    await sessao(uidSemPerfil, async () => {
      const e1 = await tentar(`select public.fn_enviar_data_qsms($1::uuid[], $2::date)`, [[asoC], dt.d5]);
      const e2 = await tentar(`select public.fn_anotar_item($1, 'qualquer coisa')`, [asoC]);
      const e3 = await tentar(`select public.fn_enviar_tratativa_qsms($1, 'texto')`, [asoE]);
      confere(e1?.codigo === "42501" && e2?.codigo === "42501" && e3?.codigo === "42501",
        "usuário sem perfil não chama as RPCs novas", JSON.stringify([e1?.codigo, e2?.codigo, e3?.codigo]));
    });
    const NOVAS_RPCS = [
      "fn_enviar_data_qsms(uuid[], date, text)",
      "fn_registrar_resposta_qsms(uuid[], text, date, time without time zone, uuid, text, text)",
      "fn_supervisor_aceitou(uuid[], text)",
      "fn_reenviar_email_qsms(uuid[])",
      "fn_anotar_item(uuid, text)",
      "fn_enviar_tratativa_qsms(uuid, text)",
      "fn_tratativa_devolvida(uuid, text)",
    ];
    const grantsRpc = [];
    for (const f of NOVAS_RPCS) {
      const { rows } = await client.query(
        `select has_function_privilege('anon', $1, 'execute') as anon,
                has_function_privilege('authenticated', $1, 'execute') as auth,
                (select prosecdef from pg_proc where oid = $1::regprocedure) as definer`, [`public.${f}`]
      );
      if (rows[0].anon || !rows[0].auth || !rows[0].definer) grantsRpc.push(`${f} ${JSON.stringify(rows[0])}`);
    }
    confere(grantsRpc.length === 0,
      `RPCs novas: security definer, authenticated executa e anon não (${NOVAS_RPCS.length} conferidas)`,
      grantsRpc.join("; "));

    const { rows: [auxiliar] } = await client.query(
      `select has_function_privilege('anon', 'public.fn_travar_lote_itens(uuid[], text[])', 'execute') as anon,
              has_function_privilege('authenticated', 'public.fn_travar_lote_itens(uuid[], text[])', 'execute') as auth`
    );
    confere(!auxiliar.anon && !auxiliar.auth,
      "fn_travar_lote_itens é de uso interno: ninguém a executa direto", JSON.stringify(auxiliar));

    // ---- datas que já passaram (extras da Tarefa 3) --------------------------
    console.log("\nDatas que já passaram");
    // Dentro de `sessao` (papel authenticated), prepara fixtures que o app não escreve direto.
    const comoPostgres = async (fn) => {
      await client.query("reset role");
      try { return await fn(); } finally { await client.query("set local role authenticated"); }
    };
    const MSG_PASSOU = "A data já passou. Registre 'sem data' e envie nova data ao QSMS.";
    const cP = await colab(999514);
    const asoP = await item(cP, aso, "data_proposta");
    const cQ = await colab(999517);
    const asoQ = await item(cQ, aso, "confirmando_supervisor");
    await client.query(
      `update itens_pendencia set data_liberacao_proposta = public.hoje() - 1 where id = $1`, [asoP]
    );
    await client.query(
      `update itens_pendencia set data_sugerida_qsms = public.hoje() - 1 where id = $1`, [asoQ]
    );

    await sessao(uidSup, async () => {
      const nHist = (await historico(asoP)).length;
      const e = await tentar(`select public.fn_registrar_resposta_qsms($1::uuid[], 'aceitou')`, [[asoP]]);
      const apos = await estado(asoP);
      confere(e && e.mensagem.includes(MSG_PASSOU) && e.codigo === "23514",
        "aceitou com data passada recusado: a mensagem manda registrar 'sem data'", e ? `${e.codigo} ${e.mensagem}` : "passou");
      confere(apos.etapa === "data_proposta" && apos.agendada === null && (await historico(asoP)).length === nHist,
        "aceitou com data passada recusado: nada é gravado", JSON.stringify(apos));
      await responder([asoP], "sem_data");
      confere((await estado(asoP)).etapa === "previsto",
        "aceitou com data passada: 'sem data' continua sendo a saída");
    });

    await sessao(uidSup, async () => {
      const nHist = (await historico(asoQ)).length;
      const e = await tentar(`select public.fn_supervisor_aceitou($1::uuid[])`, [[asoQ]]);
      const apos = await estado(asoQ);
      confere(e && e.mensagem.includes(MSG_PASSOU) && e.codigo === "23514",
        "supervisor aceitou com data passada recusado", e ? `${e.codigo} ${e.mensagem}` : "passou");
      confere(apos.etapa === "confirmando_supervisor" && apos.agendada === null
        && apos.sugerida === dt.ontem && (await historico(asoQ)).length === nHist,
        "supervisor aceitou com data passada recusado: nada é gravado", JSON.stringify(apos));
    });

    await sessao(uidSup, async () => {
      // data de hoje ainda é aceita, e supervisor aceitou limpa a sugestão
      await comoPostgres(() => client.query(
        `update itens_pendencia set data_sugerida_qsms = public.hoje() where id = $1`, [asoQ]
      ));
      await client.query(`select public.fn_supervisor_aceitou($1::uuid[])`, [[asoQ]]);
      const a = await estado(asoQ);
      confere(a.etapa === "agendado" && a.agendada !== null && a.sugerida === null,
        "supervisor aceitou: data de hoje é aceita e data_sugerida_qsms é limpa", JSON.stringify(a));
    });

    // ---- comparecimento (extra da Tarefa 3) ---------------------------------
    console.log("\nComparecimento");
    const cR = await colab(999513);
    const asoR = await item(cR, aso, "agendado");
    await sessao(uidSup, async () => {
      await client.query(`select public.fn_registrar_comparecimento($1, false)`, [asoR]);
      const r = await estado(asoR);
      confere(r.etapa === "previsto" && r.agendada === null && r.liberacao === null,
        "comparecimento faltou volta a combinar data: agendado → previsto", JSON.stringify(r));
    });
    await sessao(uidSup, async () => {
      await comoPostgres(() => client.query(`update itens_pendencia set etapa = 'enviado_clinica' where id = $1`, [asoR]));
      await client.query(`select public.fn_registrar_comparecimento($1, false)`, [asoR]);
      confere((await estado(asoR)).etapa === "previsto",
        "comparecimento faltou volta a combinar data: enviado_clinica → previsto");
    });

    // ---- conferência de ASO (Tarefa 3) --------------------------------------
    console.log("\nConferência de ASO");
    const arquivo = async (colabId, hash) => (await client.query(
      `insert into aso_arquivos (colaborador_id, arquivo_origem, nome_arquivo, tamanho_bytes,
                                 hash_sha256, storage_path, situacao)
       values ($1, 'Teste/aso.pdf', 'aso.pdf', 10, $2, $3, 'pendente') returning id`,
      [colabId, hash, `${colabId}/conferencia/${hash}.pdf`]
    )).rows[0].id;
    const conferir = (arq, data, resultado = "apto") =>
      client.query(`select public.fn_confirmar_aso_conferencia($1, $2::date, $3) as evento`, [arq, data, resultado]);
    const itensDe = async (colabId, tipo) => (await client.query(
      `select id, etapa, desfecho, compareceu, evento_id, data_vencimento::text as venc
         from itens_pendencia where colaborador_id = $1 and tipo_requisito_id = $2 order by criado_em, id`,
      [colabId, tipo.id]
    )).rows;
    const periodAso = (await client.query(
      `select periodicidade_meses as p from tipos_requisito where id = $1`, [aso.id]
    )).rows[0].p;

    // conferência conclui o item (e não toca o irmão)
    const cG = await colab(999508);
    const asoG = await item(cG, aso, "agendado");
    const avpG = await item(cG, avp, "agendado");
    const arqG = await arquivo(cG, "hash-acomp-g");
    const dtG = await client.query(`select (public.hoje() - 1)::text as d`);
    const ontemG = dtG.rows[0].d;
    let eventoG = null;
    await sessao(uidSup, async () => {
      const { rows: [r] } = await conferir(arqG, ontemG);
      eventoG = r.evento;
      const itens = await itensDe(cG, aso);
      const concluido = itens.find((x) => x.id === asoG);
      const proximo = itens.find((x) => x.id !== asoG);
      confere(concluido && concluido.etapa === "concluido" && concluido.evento_id === eventoG
        && concluido.desfecho === "fez_apto" && concluido.compareceu === true,
        "conferência conclui o item: concluido com evento_id, desfecho fez_apto e compareceu", JSON.stringify(concluido));
      const { rows: [esperado] } = await client.query(
        `select (($1::date + ($2 || ' months')::interval)::date)::text as v`, [ontemG, periodAso]
      );
      confere(proximo && proximo.etapa === "previsto" && proximo.venc === esperado.v,
        "conferência conclui o item: próximo ciclo abre em previsto com vencimento = data + periodicidade",
        JSON.stringify({ proximo, esperado: esperado.v }));
      const hc = (await historico(asoG)).find((x) => x.etapa_para === "concluido");
      confere(hc && hc.etapa_de === "agendado" && hc.observacao === "Concluído pela conferência de ASO.",
        "conferência conclui o item: histórico \"Concluído pela conferência de ASO.\"", JSON.stringify(hc));
      const irmao = await estado(avpG);
      confere(irmao.etapa === "agendado", "conferência conclui o item: a AVP irmã não é tocada", irmao.etapa);
      const { rows: [arq] } = await client.query(`select situacao, evento_id from aso_arquivos where id = $1`, [arqG]);
      confere(arq.situacao === "resolvido" && arq.evento_id === eventoG, "conferência conclui o item: arquivo resolvido");
      const { rows: [ev] } = await client.query(
        `select documento_url from eventos_requisito where id = $1`, [eventoG]
      );
      confere(ev.documento_url === `${cG}/conferencia/hash-acomp-g.pdf`,
        "conferência conclui o item: o evento tem o ASO anexado (regra da 0021)", ev.documento_url);
    });

    // conclui também a partir de outras etapas abertas
    for (const etapa of ["previsto", "data_proposta", "confirmando_supervisor", "inapto_em_tratativa", "tratativa_com_qsms"]) {
      await sessao(uidSup, async () => {
        const { novo, arq } = await comoPostgres(async () => {
          await client.query(`update itens_pendencia set etapa = 'cancelado' where id = $1`, [asoG]);
          return {
            novo: await item(cG, aso, etapa),
            arq: await arquivo(cG, `hash-acomp-g-${etapa}`),
          };
        });
        await conferir(arq, ontemG);
        const x = (await itensDe(cG, aso)).find((i) => i.id === novo);
        confere(x.etapa === "concluido" && x.evento_id !== null,
          `conferência conclui o item que estava em ${etapa}`, JSON.stringify(x));
      });
    }

    // ASO mais antigo que o atual não conclui
    const cI = await colab(999509);
    const asoI = await item(cI, aso, "agendado");
    await client.query(
      `insert into eventos_requisito (colaborador_id, tipo_requisito_id, data_documento, resultado, documento_url)
       values ($1, $2, public.hoje() - 10, 'apto', 'acomp/previo.pdf')`, [cI, aso.id]
    );
    const arqI = await arquivo(cI, "hash-acomp-i");
    await sessao(uidSup, async () => {
      const { rows: [dI] } = await client.query(`select (public.hoje() - 60)::text as d`);
      await conferir(arqI, dI.d);
      const x = (await itensDe(cI, aso)).find((i) => i.id === asoI);
      const { rows: [ev] } = await client.query(
        `select count(*)::int as n from eventos_requisito
          where colaborador_id = $1 and tipo_requisito_id = $2 and data_documento = $3::date`, [cI, aso.id, dI.d]
      );
      confere(x.etapa === "agendado" && x.evento_id === null,
        "conferência de ASO antigo não conclui: o item segue na etapa em que estava", JSON.stringify(x));
      confere(ev.n === 1, "conferência de ASO antigo não conclui: o evento é gravado como hoje", `n = ${ev.n}`);
      const { rows: [venc] } = await client.query(
        `select (data_vencimento = public.hoje() + 30) as intacto from itens_pendencia where id = $1`, [asoI]
      );
      confere(venc.intacto === true,
        "conferência de ASO antigo não conclui: o vencimento do item aberto não é reposicionado", JSON.stringify(venc));
    });

    // Evento reaproveitado inapto (mesma data_documento, sem arquivo) e conferência
    // com resultado apto: não conclui e não pode reposicionar o vencimento.
    const cV = await colab(999531);
    const asoV = await item(cV, aso, "agendado");
    await client.query(
      `insert into eventos_requisito (colaborador_id, tipo_requisito_id, data_documento, resultado)
       values ($1, $2, public.hoje() - 5, 'inapto')`, [cV, aso.id]
    );
    const arqV = await arquivo(cV, "hash-acomp-v");
    await sessao(uidSup, async () => {
      const { rows: [d5] } = await client.query(`select (public.hoje() - 5)::text as d`);
      await conferir(arqV, d5.d);
      const { rows: [v] } = await client.query(
        `select etapa, (data_vencimento = public.hoje() + 30) as intacto from itens_pendencia where id = $1`, [asoV]
      );
      confere(v.intacto === true,
        "conferência com evento reaproveitado inapto: o vencimento do item aberto não é reposicionado", JSON.stringify(v));
    });

    // colaborador sem item aberto
    const cJ = await colab(999510);
    const arqJ = await arquivo(cJ, "hash-acomp-j");
    await sessao(uidSup, async () => {
      const r = await tentar(`select public.fn_confirmar_aso_conferencia($1, public.hoje() - 1, 'apto')`, [arqJ]);
      const { rows: [ev] } = await client.query(
        `select count(*)::int as n from eventos_requisito where colaborador_id = $1`, [cJ]
      );
      confere(!r && ev.n === 1, "conferência sem item aberto: grava o evento e não dá erro", r?.mensagem ?? `eventos = ${ev.n}`);
    });

    // inapto: o item aberto vai para inapto_em_tratativa
    const cK = await colab(999511);
    const asoK = await item(cK, aso, "data_proposta");
    const arqK = await arquivo(cK, "hash-acomp-k");
    await sessao(uidSup, async () => {
      await conferir(arqK, ontemG, "inapto");
      const x = (await itensDe(cK, aso)).find((i) => i.id === asoK);
      const hk = (await historico(asoK)).find((h) => h.etapa_para === "inapto_em_tratativa");
      confere(x.etapa === "inapto_em_tratativa" && x.evento_id === null && hk && hk.etapa_de === "data_proposta",
        "conferência inapto: item em data_proposta → inapto_em_tratativa (sem concluir)", JSON.stringify({ x, hk }));
    });
    await sessao(uidSup, async () => {
      const outra = await comoPostgres(async () => {
        await client.query(`update itens_pendencia set etapa = 'previsto' where id = $1`, [asoK]);
        return arquivo(cK, "hash-acomp-k2");
      });
      await conferir(outra, ontemG, "inapto");
      confere((await estado(asoK)).etapa === "inapto_em_tratativa", "conferência inapto: item em previsto → inapto_em_tratativa");
    });
    await sessao(uidSup, async () => {
      const outra = await comoPostgres(async () => {
        await client.query(`update itens_pendencia set etapa = 'inapto_em_tratativa' where id = $1`, [asoK]);
        return arquivo(cK, "hash-acomp-k3");
      });
      await client.query(`select public.fn_enviar_tratativa_qsms($1, 'Tratativa em andamento.')`, [asoK]);
      await conferir(outra, ontemG, "inapto");
      confere((await estado(asoK)).etapa === "tratativa_com_qsms",
        "conferência inapto: item que já está na tratativa não muda");
    });

    // ASO já registrado pela tela: o mesmo arquivo chegando pela conferência não
    // conclui de novo o item do próximo ciclo
    const cM = await colab(999518);
    const asoM = await item(cM, aso, "enviado_clinica");
    await client.query(`update itens_pendencia set data_agendada = public.hoje() - 5 where id = $1`, [asoM]);
    const arqM = await arquivo(cM, "hash-acomp-m");
    await sessao(uidSup, async () => {
      const { rows: [dd] } = await client.query(`select (public.hoje() - 2)::text as d`);
      const { rows: [reg] } = await client.query(
        `select public.fn_registrar_resultado($1, 'fez_apto', $2::date, null, 'apto', null, 'acomp/aso-m.pdf') as ev`,
        [asoM, dd.d]
      );
      // a data de realização veio de data_agendada (hoje - 5), anterior ao documento (hoje - 2)
      const { rows: [evt] } = await client.query(
        `select data_realizado::text as r, data_documento::text as d from eventos_requisito where id = $1`, [reg.ev]
      );
      const antes = await itensDe(cM, aso);
      const { rows: [conf] } = await conferir(arqM, dd.d);
      const depois = await itensDe(cM, aso);
      const abertos = depois.filter((i) => !["concluido", "cancelado"].includes(i.etapa));
      const concluidos = depois.filter((i) => i.etapa === "concluido");
      const proximo = depois.find((i) => i.id !== asoM);
      confere(evt.r !== evt.d && conf.evento === reg.ev,
        "conferência de ASO já registrado não conclui de novo: o evento é reaproveitado (realização anterior ao documento)",
        JSON.stringify({ evt, conf: conf.evento, reg: reg.ev }));
      confere(antes.length === 2 && depois.length === 2 && concluidos.length === 1 && concluidos[0].id === asoM
        && proximo.etapa === "previsto" && proximo.evento_id === null && abertos.length === 1,
        "conferência de ASO já registrado não conclui de novo: o próximo ciclo segue em previsto, sem evento, e só há um item aberto",
        JSON.stringify(depois));
    });

    // evento reaproveitado com resultado diferente do conferido
    const cN = await colab(999519);
    const asoN = await item(cN, aso, "agendado");
    await client.query(
      `insert into eventos_requisito (colaborador_id, tipo_requisito_id, data_documento, resultado, documento_url)
       values ($1, $2, public.hoje() - 3, 'inapto', 'acomp/inapto-previo.pdf')`, [cN, aso.id]
    );
    const arqN = await arquivo(cN, "hash-acomp-n");
    await sessao(uidSup, async () => {
      const { rows: [dd] } = await client.query(`select (public.hoje() - 3)::text as d`);
      await conferir(arqN, dd.d, "apto");
      const x = (await itensDe(cN, aso)).find((i) => i.id === asoN);
      confere(x.etapa === "agendado" && x.evento_id === null,
        "evento reutilizado inapto não conclui: apto conferido sobre evento inapto deixa o item como está", JSON.stringify(x));
    });

    // inapto antigo, e inapto sobre evento apto reaproveitado, não mexem no item
    const cO = await colab(999520);
    const asoO = await item(cO, aso, "agendado");
    await client.query(
      `insert into eventos_requisito (colaborador_id, tipo_requisito_id, data_documento, resultado, documento_url)
       values ($1, $2, public.hoje() - 10, 'apto', 'acomp/apto-previo.pdf')`, [cO, aso.id]
    );
    const arqO1 = await arquivo(cO, "hash-acomp-o1");
    const arqO2 = await arquivo(cO, "hash-acomp-o2");
    await sessao(uidSup, async () => {
      const { rows: [dd] } = await client.query(`select (public.hoje() - 30)::text as d`);
      await conferir(arqO1, dd.d, "inapto");
      const x = (await itensDe(cO, aso)).find((i) => i.id === asoO);
      confere(x.etapa === "agendado",
        "conferência inapto antiga não mexe no item: inapto mais velho que o último apto", JSON.stringify(x));
    });
    await sessao(uidSup, async () => {
      const { rows: [dd] } = await client.query(`select (public.hoje() - 10)::text as d`);
      await conferir(arqO2, dd.d, "inapto");
      const x = (await itensDe(cO, aso)).find((i) => i.id === asoO);
      confere(x.etapa === "agendado",
        "conferência inapto antiga não mexe no item: inapto sobre evento apto reaproveitado", JSON.stringify(x));
    });

    // permissão
    const arqPerm = await arquivo(cG, "hash-acomp-perm");
    await sessao(uidSemPerfil, async () => {
      const e = await tentar(`select public.fn_confirmar_aso_conferencia($1, public.hoje() - 1, 'apto')`, [arqPerm]);
      confere(e?.codigo === "42501", "conferência: usuário sem perfil continua recusado",
        e ? `${e.codigo} ${e.mensagem}` : "passou");
    });

    // ---- cobrança do GESET (Tarefa 3) ---------------------------------------
    console.log("\nCobrança do GESET");
    const cL = await colab(999512);
    const evApto = (await client.query(
      `insert into eventos_requisito (colaborador_id, tipo_requisito_id, data_documento, resultado, documento_url)
       values ($1, $2, public.hoje() - 5, 'apto', 'acomp/geset.pdf') returning id`, [cL, aso.id]
    )).rows[0].id;
    const evInapto = (await client.query(
      `insert into eventos_requisito (colaborador_id, tipo_requisito_id, data_documento, resultado, documento_url)
       values ($1, $2, public.hoje() - 4, 'inapto', 'acomp/geset-inapto.pdf') returning id`, [cL, avp.id]
    )).rows[0].id;
    const evLancado = (await client.query(
      `insert into eventos_requisito (colaborador_id, tipo_requisito_id, data_documento, resultado, documento_url,
                                      geset_lancado_em)
       values ($1, $2, public.hoje() - 3, 'apto', 'acomp/geset-lancado.pdf', now()) returning id`, [cG, avp.id]
    )).rows[0].id;
    const { rows: colsGeset } = await client.query(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = 'vw_pendencias_geset' order by ordinal_position`
    );
    const nomesGeset = colsGeset.map((c) => c.column_name);
    confere(nomesGeset.slice(-2).join() === "geset_cobrado_em,dias_desde_conclusao" && nomesGeset.length === 13,
      "vw_pendencias_geset: geset_cobrado_em e dias_desde_conclusao são as duas últimas colunas", nomesGeset.join());
    await sessao(uidSup, async () => {
      await client.query(`select public.fn_registrar_cobranca_geset($1::uuid[])`, [[evApto, evInapto, evLancado]]);
      await client.query("reset role"); // a leitura da view abaixo não depende da equipe do supervisor
      const { rows: [v] } = await client.query(
        `select geset_cobrado_em, dias_desde_conclusao from vw_pendencias_geset where evento_id = $1`, [evApto]
      );
      confere(v && v.geset_cobrado_em !== null && v.dias_desde_conclusao === 0,
        "cobrança GESET: vw_pendencias_geset.geset_cobrado_em preenchida e dias_desde_conclusao = 0", JSON.stringify(v));
      const { rows: outros } = await client.query(
        `select id, geset_cobrado_em from eventos_requisito where id = any($1)`, [[evInapto, evLancado]]
      );
      confere(outros.every((o) => o.geset_cobrado_em === null),
        "cobrança GESET: inapto e já lançado são ignorados", JSON.stringify(outros));
    });
    await sessao(uidSup, async () => {
      await client.query("reset role");
      await client.query(`update eventos_requisito set criado_em = now() - interval '10 days' where id = $1`, [evApto]);
      const { rows: [v] } = await client.query(
        `select dias_desde_conclusao from vw_pendencias_geset where evento_id = $1`, [evApto]
      );
      // os dois lados são datas de São Paulo: sem folga de fuso
      confere(v && v.dias_desde_conclusao === 10,
        "vw_pendencias_geset: dias_desde_conclusao conta desde a criação do evento", JSON.stringify(v));
    });
    await sessao(uidSemPerfil, async () => {
      const e = await tentar(`select public.fn_registrar_cobranca_geset($1::uuid[])`, [[evApto]]);
      confere(e?.codigo === "42501", "cobrança GESET: usuário sem perfil recusado", e ? `${e.codigo} ${e.mensagem}` : "passou");
    });
    const { rows: [gcob] } = await client.query(
      `select has_function_privilege('anon', 'public.fn_registrar_cobranca_geset(uuid[])', 'execute') as anon,
              has_function_privilege('authenticated', 'public.fn_registrar_cobranca_geset(uuid[])', 'execute') as auth,
              (select prosecdef from pg_proc where oid = 'public.fn_registrar_cobranca_geset(uuid[])'::regprocedure) as definer`
    );
    confere(!gcob.anon && gcob.auth && gcob.definer,
      "fn_registrar_cobranca_geset: security definer, authenticated executa e anon não", JSON.stringify(gcob));

    // ---- cadastro de supervisores e vínculo de nomes (fn_e_qsms -> fn_e_operador) ----
    console.log("\nCadastro de supervisores");
    await sessao(uidSup, async () => {
      // O que a tela Gestão -> Cadastros faz: upsert por e-mail (insert e update) e exclusão.
      const upsert = () => client.query(
        `insert into supervisores (nome, email, ativo) values ($1, 'acomp-cadastro@exemplo.invalido', true)
         on conflict (email) do update set nome = excluded.nome, ativo = true returning id`,
        ["Supervisor Cadastro Teste"]
      );
      
      const r1 = await upsert();
      const r2 = await upsert();
      confere(r1.rowCount === 1 && r2.rowCount === 1 && r1.rows[0].id === r2.rows[0].id,
        "supervisor sem vínculo faz o upsert de supervisores (cadastro da Gestão)", JSON.stringify([r1.rows, r2.rows]));
      // Excluir é administrativo (spec §5): o operador não consegue, o admin sim.
      const del = await client.query(`delete from supervisores where id = $1`, [r1.rows[0].id]);
      confere(del.rowCount === 0, "supervisor sem vínculo NÃO exclui supervisor (só admin)", `rowCount = ${del.rowCount}`);

      const { rows: [s1] } = await client.query(
        `insert into supervisores (nome, email) values ('Supervisor Apelido', 'acomp-apelido@exemplo.invalido') returning id`
      );
      const vinculo = await tentar(`select public.fn_vincular_apelido_supervisor('Acomp Apelido Teste', $1)`, [s1.id]);
      confere(!vinculo, "supervisor sem vínculo vincula nome da NEO (fn_vincular_apelido_supervisor)", vinculo?.mensagem);
    });
    await sessao(uidAdmin, async () => {
      const { rows: [novo] } = await client.query(
        `insert into supervisores (nome, email) values ('Supervisor Descartável', 'acomp-descarte@exemplo.invalido') returning id`
      );
      const del = await client.query(`delete from supervisores where id = $1`, [novo.id]);
      confere(del.rowCount === 1, "admin exclui supervisor", `rowCount = ${del.rowCount}`);
    });
    await sessao(uidSemPerfil, async () => {
      const ins = await tentar(
        `insert into supervisores (nome, email) values ('HACK', 'acomp-hack@exemplo.invalido')`
      );
      confere(ins?.codigo === "42501", "usuário sem perfil não escreve em supervisores",
        ins ? `${ins.codigo} ${ins.mensagem}` : "passou");
      const vinc = await tentar(`select public.fn_vincular_apelido_supervisor('x y', gen_random_uuid())`);
      confere(vinc?.codigo === "42501", "usuário sem perfil não vincula nome da NEO",
        vinc ? `${vinc.codigo} ${vinc.mensagem}` : "passou");
    });

    // ---- conversão dos itens em andamento (Tarefa 3) ------------------------
    console.log("\nConversão");
    if (!carregou) {
      console.log("  pulado (0028 já aplicada)");
    } else {
      const sol = await estado(convSol);
      const prop = await estado(convProp);
      confere(sol.etapa === "previsto" && prop.etapa === "previsto",
        "conversão: data_solicitada e data_proposta viram previsto", JSON.stringify([sol.etapa, prop.etapa]));
      confere(prop.liberacao !== null, "conversão: data_proposta mantém data_liberacao_proposta", JSON.stringify(prop));
      confere(sol.etapa_desde.getTime() === desdeAntes.sol.getTime() && prop.etapa_desde.getTime() === desdeAntes.prop.getTime(),
        "conversão preserva etapa_desde: o \"Parado há\" não zera na virada",
        JSON.stringify({ antes: desdeAntes, sol: sol.etapa_desde, prop: prop.etapa_desde }));
      for (const [id, de] of [[convSol, "data_solicitada"], [convProp, "data_proposta"]]) {
        const h = (await historico(id)).find((x) => x.etapa_de === de && x.etapa_para === "previsto");
        confere(h && h.observacao.includes("Conversão para o fluxo de acompanhamento"),
          `conversão: histórico "Conversão para o fluxo de acompanhamento" (${de})`, JSON.stringify(h));
      }
      const { rows: [sla] } = await client.query(
        `select sla_vence_em > now() as futuro from itens_pendencia where id = $1`, [convSol]
      );
      confere(sla.futuro === true, "conversão: o SLA é o de previsto (7 dias)");
    }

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
