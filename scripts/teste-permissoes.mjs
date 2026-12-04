// Teste de permissões do operador (migration 0016), do registro de resultado
// em passo único (migration 0018) e do endurecimento do banco (migration 0021:
// escrita direta restrita por operação e por coluna, documento obrigatório em
// toda conclusão apta, perfis só pelo admin, delete no bucket asos só do dono
// ou do QSMS).
//
//   npm run teste:permissoes
//
// Decisão de 10/11: admin, QSMS e supervisor leem e gravam em toda a UEN, não
// só na própria equipe. Gestão de usuários (perfis, supervisores) e cadastro de
// tipos continuam restritos.
//
// Como o teste de RLS, a conexão troca para o role `authenticated` com o uid do
// usuário de teste, e só então as políticas passam a valer.
//
// Só existe o banco de produção. Por isso tudo roda dentro de UMA transação que
// termina em rollback: os dados de teste (matrícula >= 999000, e-mails
// @exemplo.invalido) nunca chegam a ser gravados. Cada asserção roda num
// savepoint próprio, desfeito ao fim. A limpeza no `finally` é uma segunda
// garantia, caso algo tenha sido gravado fora da transação.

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

// 999103 só aparece na tentativa (barrada) de o supervisor inserir colaborador.
const MATRICULAS = [999101, 999102, 999103];
const EMAILS = [
  "perm-sup-a@exemplo.invalido",
  "perm-sup-b@exemplo.invalido",
  "perm-user-a@exemplo.invalido",
  "perm-user-b@exemplo.invalido",
  "perm-sem-perfil@exemplo.invalido",
  "perm-forjado@exemplo.invalido",
  "perm-inativo@exemplo.invalido",
  // 0021: QSMS e admin de teste, para as políticas de perfis e do bucket asos.
  "perm-qsms@exemplo.invalido",
  "perm-admin@exemplo.invalido",
];
const CLINICA_TESTE = "Clínica Teste Permissões (exemplo.invalido)";
const PREFIXO_STORAGE = "teste-permissoes-999102/";
const ORIGEM_TESTE = "teste de permissões";

// Funções do fluxo abertas ao operador pela 0016.
const FUNCOES_FLUXO = [
  "fn_solicitar_data",
  "fn_registrar_data_supervisor",
  "fn_agendar",
  "fn_informar_dados",
  "fn_enviar_clinica",
  "fn_registrar_desfecho",
  "fn_concluir_item",
  "fn_encerrar_inapto",
  "fn_cancelar_item",
  "fn_devolver_ao_supervisor",
  "fn_registrar_auditoria",
  "fn_registrar_aso_retroativo",
  "fn_registrar_comunicacao_cemig",
  // 0018: resultado e conclusão num passo só.
  "fn_registrar_resultado",
];

let sp = 0;

/**
 * Roda `fn` no papel `authenticated` com o uid informado, dentro de um
 * savepoint que é sempre desfeito. `preparo`, se vier, roda antes como
 * `postgres` (BYPASSRLS) no mesmo savepoint, para montar a etapa do item.
 */
async function sessao(uid, fn, preparo) {
  const nome = `sp_${++sp}`;
  await client.query(`savepoint ${nome}`);
  try {
    if (preparo) await preparo();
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

/**
 * Espera que a chamada passe; devolve a mensagem de erro, se houver. O
 * savepoint mantém a transação utilizável depois de um erro.
 */
async function tentar(sql, params) {
  await client.query("savepoint chamada");
  try {
    await client.query(sql, params);
    await client.query("release savepoint chamada");
    return null;
  } catch (e) {
    await client.query("rollback to savepoint chamada");
    return e.message;
  }
}

// Objetos de storage não entram aqui: o trigger storage.protect_delete barra o
// delete direto. Eles só existem dentro da transação desfeita, e o resíduo é
// conferido em residuo().
async function limpar() {
  await client.query(`delete from clinicas where nome = $1`, [CLINICA_TESTE]);
  await client.query(`delete from colaboradores where matricula = any($1)`, [MATRICULAS]);
  await client.query(`delete from perfis where email = any($1)`, [EMAILS]);
  await client.query(`delete from auth.users where email = any($1)`, [EMAILS]);
  await client.query(`delete from supervisores where email = any($1)`, [EMAILS]);
}

async function residuo() {
  const { rows } = await client.query(
    `select
       (select count(*) from colaboradores where matricula = any($1))::int as colaboradores,
       (select count(*) from perfis where email = any($2))::int as perfis,
       (select count(*) from auth.users where email = any($2))::int as usuarios,
       (select count(*) from supervisores where email = any($2))::int as supervisores,
       (select count(*) from clinicas where nome = $3)::int as clinicas,
       (select count(*) from storage.objects where name like $4 || '%')::int as objetos_storage,
       (select count(*) from documentos_colaborador where storage_path like $4 || '%')::int as documentos,
       (select count(*) from auditoria_colaborador where origem = $5)::int as auditoria`,
    [MATRICULAS, EMAILS, CLINICA_TESTE, PREFIXO_STORAGE, ORIGEM_TESTE]
  );
  return rows[0];
}

async function cenario() {
  const criarSupervisor = async (nome, email) => {
    const { rows } = await client.query(
      `insert into supervisores (nome, email) values ($1, $2) returning id`,
      [nome, email]
    );
    return rows[0].id;
  };

  const criarUsuario = async (email) => {
    const { rows } = await client.query(
      `insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
       values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated',
               'authenticated', $1, now(), now())
       returning id`,
      [email]
    );
    return rows[0].id;
  };

  const criarPerfilSupervisor = async (email, supervisorId) => {
    const uid = await criarUsuario(email);
    await client.query(
      `insert into perfis (id, email, nome, papel, supervisor_id)
       values ($1, $2, 'Teste Permissões', 'supervisor', $3)`,
      [uid, email, supervisorId]
    );
    return uid;
  };

  const supA = await criarSupervisor("Supervisor A (teste)", EMAILS[0]);
  const supB = await criarSupervisor("Supervisor B (teste)", EMAILS[1]);
  const uidA = await criarPerfilSupervisor(EMAILS[2], supA);
  const uidB = await criarPerfilSupervisor(EMAILS[3], supB);
  const uidSemPerfil = await criarUsuario(EMAILS[4]);

  const criarColaborador = async (matricula, nome, supervisorId) => {
    const { rows } = await client.query(
      `insert into colaboradores (matricula, nome, situacao, supervisor_id)
       values ($1, $2, 'trabalhando', $3) returning id`,
      [matricula, nome, supervisorId]
    );
    return rows[0].id;
  };

  const colA = await criarColaborador(MATRICULAS[0], "EQUIPE DO A", supA);
  const colB = await criarColaborador(MATRICULAS[1], "EQUIPE DO B", supB);

  const { rows: tipo } = await client.query(
    `select id from tipos_requisito where nome = 'ASO Periódico'`
  );
  if (tipo.length === 0) throw new Error("tipo 'ASO Periódico' não encontrado");

  // Um item aberto na equipe do B, em `previsto`. As outras etapas são montadas
  // dentro de cada sessão (preparo), e desfeitas ao fim dela.
  const { rows: item } = await client.query(
    `insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento)
     values ($1, $2, current_date + 30) returning id`,
    [colB, tipo[0].id]
  );

  // Evento e ausência no passado, para a leitura ter o que achar sem bloquear
  // o agendamento.
  await client.query(
    `insert into eventos_requisito (colaborador_id, tipo_requisito_id, data_documento, resultado, observacoes)
     values ($1, $2, current_date - 300, 'apto', 'teste de permissões')`,
    [colB, tipo[0].id]
  );
  await client.query(
    `insert into ausencias (colaborador_id, tipo, data_inicio, data_fim)
     values ($1, 'ferias', current_date - 400, current_date - 390)`,
    [colB]
  );

  // Perfil desativado: existe, mas não pode operar nem ler.
  const uidInativo = await criarPerfilSupervisor(EMAILS[6], supB);
  await client.query(`update perfis set ativo = false where id = $1`, [uidInativo]);

  // Documento e auditoria da equipe do B.
  await client.query(
    `insert into documentos_colaborador (colaborador_id, nome_arquivo, tipo, storage_path)
     values ($1, 'teste.pdf', 'Outro', $2)`,
    [colB, `${PREFIXO_STORAGE}documento.pdf`]
  );
  await client.query(
    `insert into auditoria_colaborador (colaborador_id, acao, entidade, origem)
     values ($1, 'alterou', 'colaborador', $2)`,
    [colB, ORIGEM_TESTE]
  );

  // Um objeto em cada bucket privado de leitura ampla (só a linha em
  // storage.objects; nenhum arquivo é enviado).
  for (const bucket of ["documentos", "fotos"]) {
    await client.query(
      `insert into storage.objects (bucket_id, name) values ($1, $2)`,
      [bucket, `${PREFIXO_STORAGE}${bucket}.bin`]
    );
  }

  // 0021: QSMS e admin de teste (perfis e delete no bucket asos).
  const criarPerfil = async (email, papel) => {
    const uid = await criarUsuario(email);
    await client.query(
      `insert into perfis (id, email, nome, papel) values ($1, $2, 'Teste Permissões', $3)`,
      [uid, email, papel]
    );
    return uid;
  };
  const uidQsms = await criarPerfil(EMAILS[7], "qsms");
  const uidAdmin = await criarPerfil(EMAILS[8], "admin");

  // 0021: dois ASOs no bucket asos, um enviado pelo supervisor A e outro pelo
  // B. Como os acima, só a linha em storage.objects; `owner` e `owner_id` são
  // o que a Storage API grava no upload.
  const asoDoA = `${PREFIXO_STORAGE}aso-do-a.pdf`;
  const asoDoB = `${PREFIXO_STORAGE}aso-do-b.pdf`;
  const asoDoInativo = `${PREFIXO_STORAGE}aso-do-inativo.pdf`;
  for (const [nome, dono] of [[asoDoA, uidA], [asoDoB, uidB], [asoDoInativo, uidInativo]]) {
    await client.query(
      `insert into storage.objects (bucket_id, name, owner, owner_id) values ('asos', $1, $2, $3)`,
      [nome, dono, String(dono)]
    );
  }

  return {
    supA, supB, uidA, uidB, uidSemPerfil, uidInativo, uidQsms, uidAdmin, colA, colB,
    itemB: item[0].id, tipoId: tipo[0].id, asoDoA, asoDoB, asoDoInativo,
  };
}

async function etapa(itemId) {
  const { rows } = await client.query(`select etapa from itens_pendencia where id = $1`, [itemId]);
  return rows[0]?.etapa ?? "(invisível)";
}

/**
 * 0020: a segunda chamada de fn_registrar_resultado espera a trava da linha.
 *
 * Não dá para montar o cenário com dados de teste: eles vivem numa transação
 * não confirmada, invisível para uma segunda conexão. Em vez de confirmar dados
 * no banco de produção, o teste usa um item JÁ encerrado (concluído ou
 * cancelado), somente leitura e sem nenhuma escrita:
 *   - a conexão A trava a linha com `select ... for update` (sem alterá-la);
 *   - a conexão B chama fn_registrar_resultado como um operador existente.
 * Com a trava, B espera e estoura o lock_timeout (55P03). Sem a trava, B chega
 * logo à checagem de etapa e falha com check_violation (23514) na hora. Depois
 * que A solta a linha, B falha por etapa (23514), sem ficar esperando. Em
 * nenhum caso a chamada escreve: o item não está em enviado_clinica.
 * Nada é confirmado; os dois lados terminam em rollback. Timeouts em todas as
 * pontas: lock_timeout/statement_timeout nas sessões e um limite duro de 40 s.
 */
async function travaDeLinha() {
  console.log("\nTrava de linha com duas conexões (0020)");
  const { rows: itens } = await client.query(
    `select id from itens_pendencia where etapa in ('concluido','cancelado') limit 1`
  );
  const { rows: perfis } = await client.query(
    `select id from perfis where ativo and papel in ('admin','qsms','supervisor') limit 1`
  );
  if (itens.length === 0 || perfis.length === 0) {
    console.log("  (sem item encerrado ou sem operador ativo na base; pulado)");
    return;
  }
  const itemId = itens[0].id;
  const uid = perfis[0].id;

  const novo = () => new pg.Client({
    connectionString: process.env.SUPABASE_DB_URL,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 15000,
    statement_timeout: 10000,
  });
  const a = novo();
  const b = novo();
  a.on("error", () => {});
  b.on("error", () => {});
  let limite;
  const duro = new Promise((_, rej) => {
    limite = setTimeout(() => rej(new Error("limite de 40 s estourado na trava de linha")), 40000);
  });

  const chamar = async () => {
    const t0 = Date.now();
    try {
      await b.query(
        `select fn_registrar_resultado($1, 'fez_apto', public.hoje() - 2, public.hoje() - 3,
                                        'apto', null, 'teste-permissoes-999102/aso.pdf', null)`,
        [itemId]
      );
      return { codigo: null, ms: Date.now() - t0 };
    } catch (e) {
      return { codigo: e.code, ms: Date.now() - t0 };
    }
  };

  const corpo = async () => {
    await Promise.all([a.connect(), b.connect()]);

    await a.query("begin");
    await a.query("select id from itens_pendencia where id = $1 for update", [itemId]);

    await b.query("begin");
    await b.query("set local lock_timeout = '1500ms'");
    await b.query("set local statement_timeout = '10s'");
    await b.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: uid, role: "authenticated" }),
    ]);
    await b.query("set local role authenticated");

    const bloqueada = await chamar();
    if (bloqueada.codigo === "55P03" && bloqueada.ms >= 1000) {
      ok("com a linha travada por outra transação, fn_registrar_resultado espera a trava");
    } else {
      erro("com a linha travada por outra transação, fn_registrar_resultado espera a trava",
        `código ${bloqueada.codigo}, ${bloqueada.ms} ms (esperado 55P03 depois de ~1,5 s)`);
    }

    // Solta a linha e refaz a chamada numa transação nova de B.
    await a.query("rollback");
    await b.query("rollback");
    await b.query("begin");
    await b.query("set local lock_timeout = '1500ms'");
    await b.query("set local statement_timeout = '10s'");
    await b.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: uid, role: "authenticated" }),
    ]);
    await b.query("set local role authenticated");
    const livre = await chamar();
    if (livre.codigo === "23514" && livre.ms < 1000) {
      ok("liberada a trava, a chamada falha pela etapa (check_violation), sem espera");
    } else {
      erro("liberada a trava, a chamada falha pela etapa (check_violation), sem espera",
        `código ${livre.codigo}, ${livre.ms} ms`);
    }
  };

  try {
    await Promise.race([corpo(), duro]);
  } catch (e) {
    erro("trava de linha com duas conexões", e.message);
  } finally {
    clearTimeout(limite);
    for (const x of [a, b]) {
      await Promise.race([
        x.query("rollback").catch(() => {}),
        new Promise((r) => setTimeout(r, 3000)),
      ]);
      x.end().catch(() => {});
    }
  }
}

async function main() {
  await client.connect();
  console.log("Teste de permissões do operador (0016)\n");

  const antes = await residuo();
  if (Object.values(antes).some((n) => n > 0)) {
    throw new Error(`há resíduo de teste antes de começar: ${JSON.stringify(antes)}`);
  }

  await client.query("begin");
  try {
    // Só existe o banco de produção e a 0028 só é aplicada na virada: ela vale
    // dentro desta transação (desfeita no rollback) se o banco ainda não a tem.
    await aplicarSePendente(
      client,
      "0028_acompanhamento.sql",
      "select public.fn_transicao_valida('data_proposta','confirmando_supervisor') as aplicada"
    );

    const c = await cenario();
    const paraDataProposta = () =>
      client.query(
        `update itens_pendencia
            set etapa = 'data_proposta', data_liberacao_proposta = current_date + 5
          where id = $1`,
        [c.itemB]
      );

    console.log("Cenário: 2 supervisores, 1 colaborador cada, item na equipe do B.\n");

    // -----------------------------------------------------------------------
    console.log("Fluxo do ASO em outra equipe");
    // -----------------------------------------------------------------------
    await sessao(c.uidA, async () => {
      const falha = await tentar(`select fn_solicitar_data($1, 'teste', null)`, [c.itemB]);
      const e = await etapa(c.itemB);
      if (!falha && e === "data_solicitada") {
        ok("supervisor A pode solicitar data em item de colaborador da equipe B");
      } else {
        erro("supervisor A pode solicitar data em item de colaborador da equipe B", falha ?? `etapa ${e}`);
      }
    });

    await sessao(
      c.uidA,
      async () => {
        const falha =
          (await tentar(
            `select fn_agendar($1, null, 'Clínica Teste', 'Rua Teste', null, current_date + 7, '08:00', false, null)`,
            [c.itemB]
          )) ??
          (await tentar(`select fn_enviar_clinica($1, null)`, [c.itemB])) ??
          // 0021: "fez e apto" saiu de fn_registrar_desfecho (é de
          // fn_registrar_resultado, com o ASO); aqui vale qualquer outro desfecho.
          (await tentar(`select fn_registrar_desfecho($1, 'incompleto', null)`, [c.itemB]));
        const e = await etapa(c.itemB);
        // 0028: o desfecho incompleto volta a combinar data (previsto).
        if (!falha && e === "previsto") {
          ok("supervisor A pode agendar, enviar à clínica e registrar desfecho em item da equipe B");
        } else {
          erro("supervisor A pode agendar, enviar à clínica e registrar desfecho em item da equipe B", falha ?? `etapa ${e}`);
        }
      },
      paraDataProposta
    );

    await sessao(
      c.uidA,
      async () => {
        const falha =
          (await tentar(`select fn_devolver_ao_supervisor($1, 'teste')`, [c.itemB])) ??
          (await tentar(`select fn_cancelar_item($1, 'teste')`, [c.itemB]));
        const e = await etapa(c.itemB);
        if (!falha && e === "cancelado") {
          ok("supervisor A pode cancelar e devolver item da equipe B");
        } else {
          erro("supervisor A pode cancelar e devolver item da equipe B", falha ?? `etapa ${e}`);
        }
      },
      paraDataProposta
    );

    // -----------------------------------------------------------------------
    console.log("\nLeitura e escrita direta em outra equipe");
    // -----------------------------------------------------------------------
    await sessao(c.uidA, async () => {
      const contar = async (sql) => (await client.query(sql, [c.colB])).rows[0].n;
      const visto = {
        colaboradores: await contar(`select count(*)::int n from colaboradores where id = $1`),
        eventos: await contar(`select count(*)::int n from eventos_requisito where colaborador_id = $1`),
        itens: await contar(`select count(*)::int n from itens_pendencia where colaborador_id = $1`),
        ausencias: await contar(`select count(*)::int n from ausencias where colaborador_id = $1`),
      };
      if (Object.values(visto).every((n) => n >= 1)) {
        ok("supervisor A lê colaboradores, eventos, itens e ausências da equipe B");
      } else {
        erro("supervisor A lê colaboradores, eventos, itens e ausências da equipe B", JSON.stringify(visto));
      }
    });

    await sessao(c.uidA, async () => {
      const { rows: direto } = await client.query(
        `select count(*)::int n from historico_item where item_id = $1`,
        [c.itemB]
      );
      const { rows: rpc } = await client.query(
        `select count(*)::int n from fn_historico_do_item($1)`,
        [c.itemB]
      );
      if (direto[0].n >= 1 && rpc[0].n >= 1) {
        ok("supervisor A lê histórico de item da equipe B");
      } else {
        erro("supervisor A lê histórico de item da equipe B", `tabela ${direto[0].n}, rpc ${rpc[0].n}`);
      }
    });

    await sessao(c.uidA, async () => {
      try {
        const { rowCount } = await client.query(
          `update colaboradores set cargo = 'TESTE PERMISSOES' where id = $1`,
          [c.colB]
        );
        if (rowCount === 1) ok("supervisor A atualiza campo de colaborador da equipe B");
        else erro("supervisor A atualiza campo de colaborador da equipe B", `alterou ${rowCount} linha(s)`);
      } catch (e) {
        erro("supervisor A atualiza campo de colaborador da equipe B", e.message);
      }
    });

    await sessao(c.uidA, async () => {
      const doc = await client.query(
        `select count(*)::int n from documentos_colaborador where colaborador_id = $1`,
        [c.colB]
      );
      const aud = await client.query(
        `select count(*)::int n from auditoria_colaborador where colaborador_id = $1`,
        [c.colB]
      );
      if (doc.rows[0].n >= 1 && aud.rows[0].n >= 1) {
        ok("supervisor A lê documentos_colaborador e auditoria_colaborador da equipe B");
      } else {
        erro("supervisor A lê documentos_colaborador e auditoria_colaborador da equipe B",
          `documentos ${doc.rows[0].n}, auditoria ${aud.rows[0].n}`);
      }
    });

    /** Quantos objetos de teste o usuário da sessão enxerga em storage.objects. */
    const objetosVistos = async () =>
      (await client.query(
        `select count(*)::int n from storage.objects
          where bucket_id in ('documentos', 'fotos') and name like $1 || '%'`,
        [PREFIXO_STORAGE]
      )).rows[0].n;

    await sessao(c.uidA, async () => {
      const n = await objetosVistos();
      if (n === 2) ok("supervisor A lê objetos dos buckets documentos e fotos");
      else erro("supervisor A lê objetos dos buckets documentos e fotos", `viu ${n} de 2`);
    });

    await sessao(c.uidA, async () => {
      const falha = await tentar(`select fn_registrar_comunicacao_cemig($1, current_date)`, [c.itemB]);
      const { rows } = await client.query(
        `select comunicado_cemig_em is not null as marcado from itens_pendencia where id = $1`,
        [c.itemB]
      );
      if (!falha && rows[0]?.marcado) {
        ok("supervisor A registra comunicação à CEMIG em item da equipe B");
      } else {
        erro("supervisor A registra comunicação à CEMIG em item da equipe B", falha ?? "data não gravada");
      }
    });

    await sessao(c.uidA, async () => {
      const falha =
        (await tentar(`insert into clinicas (nome, cidade) values ($1, 'Teste')`, [CLINICA_TESTE])) ??
        (await tentar(`update clinicas set contato = 'teste' where nome = $1`, [CLINICA_TESTE]));
      const { rows } = await client.query(
        `select count(*)::int n from clinicas where nome = $1 and contato = 'teste'`,
        [CLINICA_TESTE]
      );
      if (!falha && rows[0].n === 1) ok("supervisor A escreve em clinicas");
      else erro("supervisor A escreve em clinicas", falha ?? `encontrou ${rows[0].n}`);
    });

    // -----------------------------------------------------------------------
    console.log("\nO que continua restrito");
    // -----------------------------------------------------------------------

    /** Escrita barrada: erro de RLS (42501) ou nenhuma linha afetada. */
    const barrada = async (sql, params) => {
      await client.query("savepoint escrita");
      try {
        const { rowCount } = await client.query(sql, params);
        return rowCount === 0 ? null : `alterou ${rowCount} linha(s): ${sql}`;
      } catch (e) {
        return e.code === "42501" ? null : `outro motivo (${e.code}): ${e.message}`;
      } finally {
        await client.query("rollback to savepoint escrita");
      }
    };

    // Escrita que deve funcionar: devolve null se afetou 1 linha, ou o motivo.
    const alterouLinha = async (sql, params) => {
      await client.query("savepoint escrita_ok");
      try {
        const { rowCount } = await client.query(sql, params);
        return rowCount >= 1 ? null : `nenhuma linha afetada: ${sql}`;
      } catch (e) {
        return `${e.code}: ${e.message}`;
      } finally {
        await client.query("rollback to savepoint escrita_ok");
      }
    };

    await sessao(c.uidA, async () => {
      const motivo =
        (await barrada(`update perfis set papel = 'admin' where id = $1`, [c.uidA])) ??
        (await barrada(`update perfis set nome = 'HACK' where id = $1`, [c.uidB])) ??
        (await barrada(`update perfis set supervisor_id = $2 where id = $1`, [c.uidA, c.supB])) ??
        (await barrada(`delete from perfis where id = $1`, [c.uidB]));
      if (!motivo) ok("supervisor A NÃO escreve em perfis");
      else erro("supervisor A NÃO escreve em perfis", motivo);
    });

    // 0028: o cadastro de supervisores (Gestão -> Cadastros) passa a ser do
    // operador, não só de QSMS e admin. Quem não tem perfil continua barrado.
    await sessao(c.uidA, async () => {
      const falha =
        (await alterouLinha(`update supervisores set nome = 'Supervisor B (editado)' where id = $1`, [c.supB])) ??
        (await alterouLinha(`insert into supervisores (nome, email) values ('Novo', $1)`, [EMAILS[5]]));
      if (!falha) ok("supervisor A escreve em supervisores (cadastro da Gestão, 0028)");
      else erro("supervisor A escreve em supervisores (cadastro da Gestão, 0028)", falha);
    });

    await sessao(c.uidSemPerfil, async () => {
      const motivo =
        (await barrada(`update supervisores set nome = 'HACK' where id = $1`, [c.supB])) ??
        (await barrada(`insert into supervisores (nome, email) values ('HACK', $1)`, [EMAILS[5]])) ??
        (await barrada(`delete from supervisores where id = $1`, [c.supB]));
      if (!motivo) ok("usuário sem perfil NÃO escreve em supervisores");
      else erro("usuário sem perfil NÃO escreve em supervisores", motivo);
    });

    // Spec §5: excluir supervisor é administrativo. O operador cadastra e edita
    // (teste acima), mas o DELETE na tabela fica só com o admin.
    await sessao(c.uidA, async () => {
      const motivo = await barrada(`delete from supervisores where id = $1`, [c.supB]);
      if (!motivo) ok("supervisor A NÃO exclui de supervisores (só admin)");
      else erro("supervisor A NÃO exclui de supervisores (só admin)", motivo);
    });

    await sessao(c.uidQsms, async () => {
      const motivo = await barrada(`delete from supervisores where id = $1`, [c.supB]);
      if (!motivo) ok("qsms NÃO exclui de supervisores (só admin)");
      else erro("qsms NÃO exclui de supervisores (só admin)", motivo);
    });

    await sessao(c.uidAdmin, async () => {
      await client.query(`insert into supervisores (nome, email) values ('Descartável', $1)`, [EMAILS[5]]);
      const falha = await alterouLinha(`delete from supervisores where email = $1`, [EMAILS[5]]);
      if (!falha) ok("admin exclui de supervisores");
      else erro("admin exclui de supervisores", falha);
    });

    await sessao(c.uidA, async () => {
      const motivo = await barrada(
        `update tipos_requisito set periodicidade_meses = periodicidade_meses where id = $1`,
        [c.tipoId]
      );
      if (!motivo) ok("supervisor A NÃO escreve em tipos_requisito");
      else erro("supervisor A NÃO escreve em tipos_requisito", motivo);
    });

    await sessao(c.uidSemPerfil, async () => {
      try {
        await client.query(`select fn_solicitar_data($1, 'teste', null)`, [c.itemB]);
        erro("usuário sem perfil ativo NÃO executa fn_solicitar_data", "a chamada foi aceita");
      } catch (e) {
        if (e.code === "42501") ok("usuário sem perfil ativo NÃO executa fn_solicitar_data");
        else erro("usuário sem perfil ativo NÃO executa fn_solicitar_data", `outro motivo (${e.code}): ${e.message}`);
      }
    });

    await sessao(c.uidSemPerfil, async () => {
      const { rows } = await client.query(
        `select count(*)::int n from colaboradores where id = $1`,
        [c.colB]
      );
      if (rows[0].n === 0) ok("usuário sem perfil ativo NÃO lê colaboradores");
      else erro("usuário sem perfil ativo NÃO lê colaboradores", `viu ${rows[0].n}`);
    });

    await sessao(c.uidSemPerfil, async () => {
      const n = await objetosVistos();
      if (n === 0) ok("usuário sem perfil NÃO lê storage dos buckets documentos e fotos");
      else erro("usuário sem perfil NÃO lê storage dos buckets documentos e fotos", `viu ${n}`);
    });

    await sessao(c.uidInativo, async () => {
      const { rows } = await client.query(`select public.fn_e_operador() as e`);
      let barrado = false;
      try {
        await client.query(`select fn_solicitar_data($1, 'teste', null)`, [c.itemB]);
      } catch (e) {
        barrado = e.code === "42501";
      }
      if (rows[0].e === false && barrado) {
        ok("perfil com ativo = false NÃO passa fn_e_operador");
      } else {
        erro("perfil com ativo = false NÃO passa fn_e_operador",
          `fn_e_operador=${rows[0].e}, fn_solicitar_data barrada=${barrado}`);
      }
    });

    await sessao(c.uidInativo, async () => {
      const n = await objetosVistos();
      if (n === 0) ok("perfil com ativo = false NÃO lê storage dos buckets documentos e fotos");
      else erro("perfil com ativo = false NÃO lê storage dos buckets documentos e fotos", `viu ${n}`);
    });

    // -----------------------------------------------------------------------
    console.log("\nQSMS e admin seguem operando");
    // -----------------------------------------------------------------------
    for (const papel of ["qsms", "admin"]) {
      const { rows } = await client.query(
        `select id from perfis where papel = $1 and ativo limit 1`,
        [papel]
      );
      if (rows.length === 0) {
        console.log(`  (sem perfil ${papel} ativo na base; pulado)`);
        continue;
      }
      await sessao(rows[0].id, async () => {
        const falha = await tentar(`select fn_solicitar_data($1, 'teste', null)`, [c.itemB]);
        if (!falha) ok(`${papel} continua solicitando data`);
        else erro(`${papel} continua solicitando data`, falha);
      });
    }

    // -----------------------------------------------------------------------
    console.log("\nRegistrar resultado em passo único (0018)");
    // -----------------------------------------------------------------------

    // Leva o item da equipe B até `agendado` e, se pedido, até a etapa final,
    // como `postgres`: o trigger continua validando cada transição.
    const montarEtapa = (final) => async () => {
      await paraDataProposta();
      await client.query(
        `update itens_pendencia
            set etapa = 'agendado', data_agendada = public.hoje() - 3,
                clinica = 'Clínica Teste', medico = 'Médico Teste'
          where id = $1`,
        [c.itemB]
      );
      if (final !== "agendado") {
        await client.query(`update itens_pendencia set etapa = $2 where id = $1`, [c.itemB, final]);
      }
    };
    const paraEnviadoClinica = montarEtapa("enviado_clinica");

    /** Chama fn_registrar_resultado; devolve { id, falha }. */
    const registrar = async ({
      desfecho = "fez_apto",
      dataDocumento = "public.hoje() - 2",
      dataRealizado = "public.hoje() - 3",
      resultado = "apto",
      documentoUrl = "teste-permissoes-999102/aso.pdf",
    } = {}) => {
      await client.query("savepoint chamada");
      try {
        const { rows } = await client.query(
          `select fn_registrar_resultado($1, $2, ${dataDocumento}, ${dataRealizado},
                                         $3, null, $4, null) as id`,
          [c.itemB, desfecho, resultado, documentoUrl]
        );
        await client.query("release savepoint chamada");
        return { id: rows[0].id, falha: null, codigo: null };
      } catch (e) {
        await client.query("rollback to savepoint chamada");
        return { id: null, falha: e.message, codigo: e.code };
      }
    };

    /** Recusa pela regra, não por a função não existir. */
    const recusada = (r) => Boolean(r.falha) && !/does not exist/.test(r.falha);

    /** Eventos gravados pelo supervisor A no colaborador do B. */
    const eventosDoA = async () =>
      (await client.query(
        `select count(*)::int n from eventos_requisito
          where colaborador_id = $1 and registrado_por = $2`,
        [c.colB, c.uidA]
      )).rows[0].n;

    await sessao(
      c.uidA,
      async () => {
        const semUrl = await registrar({ documentoUrl: null });
        const urlVazia = await registrar({ documentoUrl: "  " });
        const semData = await registrar({ dataDocumento: "null" });
        const e = await etapa(c.itemB);
        const n = await eventosDoA();
        if (recusada(semUrl) && recusada(urlVazia) && recusada(semData) && e === "enviado_clinica" && n === 0) {
          ok("fez_apto sem documento_url falha e o item continua em enviado_clinica");
        } else {
          erro("fez_apto sem documento_url falha e o item continua em enviado_clinica",
            JSON.stringify({ semUrl: semUrl.falha, urlVazia: urlVazia.falha, semData: semData.falha, etapa: e, eventos: n }));
        }
      },
      paraEnviadoClinica
    );

    await sessao(
      c.uidA,
      async () => {
        const r = await registrar({ dataDocumento: "public.hoje() + 1" });
        const e = await etapa(c.itemB);
        const n = await eventosDoA();
        if (recusada(r) && e === "enviado_clinica" && n === 0) ok("fez_apto com data_documento futura falha");
        else erro("fez_apto com data_documento futura falha", JSON.stringify({ falha: r.falha, etapa: e, eventos: n }));
      },
      paraEnviadoClinica
    );

    await sessao(
      c.uidA,
      async () => {
        const r = await registrar({ resultado: "inapto" });
        const e = await etapa(c.itemB);
        const n = await eventosDoA();
        if (recusada(r) && e === "enviado_clinica" && n === 0) ok("fez_apto com resultado inapto falha");
        else erro("fez_apto com resultado inapto falha", JSON.stringify({ falha: r.falha, etapa: e, eventos: n }));
      },
      paraEnviadoClinica
    );

    await sessao(
      c.uidA,
      async () => {
        const r = await registrar();
        const { rows } = await client.query(
          `select i.etapa, i.desfecho, i.evento_id = $2 as evento_ok,
                  (select count(*)::int from itens_pendencia p
                    where p.colaborador_id = i.colaborador_id
                      and p.tipo_requisito_id = i.tipo_requisito_id
                      and p.etapa = 'previsto'
                      and p.data_vencimento = (public.hoje() - 3
                            + (t.periodicidade_meses || ' months')::interval)::date) as proximo,
                  (select count(*)::int from historico_item h
                    where h.item_id = i.id and h.etapa_de = 'enviado_clinica'
                      and h.etapa_para = 'concluido' and h.autor = $3) as historico
             from itens_pendencia i
             join tipos_requisito t on t.id = i.tipo_requisito_id
            where i.id = $1`,
          [c.itemB, r.id, c.uidA]
        );
        const x = rows[0];
        if (!r.falha && r.id && x?.etapa === "concluido" && x.desfecho === "fez_apto"
            && x.evento_ok && x.proximo === 1 && x.historico === 1) {
          ok("fez_apto com documento e data conclui o item e abre o próximo ciclo previsto");
        } else {
          erro("fez_apto com documento e data conclui o item e abre o próximo ciclo previsto",
            r.falha ?? JSON.stringify(x));
        }
      },
      paraEnviadoClinica
    );

    // 0020: a segunda chamada no mesmo item não pode gravar segundo evento.
    // Aqui em sequência (a primeira já concluiu); a espera real pela trava, com
    // duas conexões, é conferida em travaDeLinha().
    await sessao(
      c.uidA,
      async () => {
        const primeira = await registrar();
        const segunda = await registrar();
        const e = await etapa(c.itemB);
        const n = await eventosDoA();
        if (!primeira.falha && recusada(segunda) && segunda.codigo === "23514" && e === "concluido" && n === 1) {
          ok("segunda chamada de fez_apto no mesmo item falha (check_violation) e há um só evento");
        } else {
          erro("segunda chamada de fez_apto no mesmo item falha (check_violation) e há um só evento",
            JSON.stringify({ primeira: primeira.falha, segunda: segunda.falha, codigo: segunda.codigo, etapa: e, eventos: n }));
        }
      },
      paraEnviadoClinica
    );

    await sessao(
      c.uidA,
      async () => {
        const r = await registrar({ resultado: "apto_com_restricao" });
        const e = await etapa(c.itemB);
        const { rows } = await client.query(
          `select resultado from eventos_requisito where id = $1`,
          [r.id]
        );
        if (!r.falha && e === "concluido" && rows[0]?.resultado === "apto_com_restricao") {
          ok("fez_apto com apto_com_restricao também conclui");
        } else {
          erro("fez_apto com apto_com_restricao também conclui", r.falha ?? `etapa ${e}`);
        }
      },
      paraEnviadoClinica
    );

    await sessao(
      c.uidA,
      async () => {
        const r = await registrar();
        const e = await etapa(c.itemB);
        const n = await eventosDoA();
        if (recusada(r) && e === "agendado" && n === 0) ok("fez_apto em item que está em agendado falha");
        else erro("fez_apto em item que está em agendado falha", JSON.stringify({ falha: r.falha, etapa: e, eventos: n }));
      },
      montarEtapa("agendado")
    );

    await sessao(
      c.uidA,
      async () => {
        const r = await registrar({ desfecho: "faltou", dataDocumento: "null", dataRealizado: "null",
                                    resultado: null, documentoUrl: null });
        const e = await etapa(c.itemB);
        const n = await eventosDoA();
        if (!r.falha && r.id === null && e === "previsto" && n === 0) {
          ok("faltou volta o item para previsto sem exigir documento");
        } else {
          erro("faltou volta o item para previsto sem exigir documento",
            JSON.stringify({ falha: r.falha, id: r.id, etapa: e, eventos: n }));
        }
      },
      paraEnviadoClinica
    );

    await sessao(
      c.uidA,
      async () => {
        const falha = await tentar(
          `select fn_concluir_item($1, public.hoje() - 1, 'apto', null, null, 'teste-permissoes-999102/aso.pdf', null)`,
          [c.itemB]
        );
        const e = await etapa(c.itemB);
        if (!falha && e === "concluido") {
          ok("fn_concluir_item continua concluindo item em aguardando_documento para supervisor");
        } else {
          erro("fn_concluir_item continua concluindo item em aguardando_documento para supervisor", falha ?? `etapa ${e}`);
        }
      },
      montarEtapa("aguardando_documento")
    );

    await sessao(
      c.uidA,
      async () => {
        const r = await registrar();
        const { rows } = await client.query(
          `select registrado_por from eventos_requisito where id = $1`,
          [r.id]
        );
        if (!r.falha && rows[0]?.registrado_por === c.uidA) {
          ok("evento gravado tem registrado_por = uid do supervisor");
        } else {
          erro("evento gravado tem registrado_por = uid do supervisor", r.falha ?? JSON.stringify(rows[0]));
        }
      },
      paraEnviadoClinica
    );

    await sessao(
      c.uidA,
      async () => {
        const { rows } = await client.query(
          `select dono from vw_itens_abertos where item_id = $1`,
          [c.itemB]
        );
        // 0028: toda etapa aberta é do operador (QSMS deixou de ser dono de etapa).
        if (rows[0]?.dono === "operador") ok("item em enviado_clinica fica com o operador em vw_itens_abertos");
        else erro("item em enviado_clinica fica com o operador em vw_itens_abertos", `dono ${rows[0]?.dono}`);
      },
      paraEnviadoClinica
    );

    await sessao(
      c.uidSemPerfil,
      async () => {
        try {
          await client.query(
            `select fn_registrar_resultado($1, 'fez_apto', public.hoje() - 2, null, 'apto', null, 'x.pdf', null)`,
            [c.itemB]
          );
          erro("usuário sem perfil ativo NÃO executa fn_registrar_resultado", "a chamada foi aceita");
        } catch (e) {
          if (e.code === "42501") ok("usuário sem perfil ativo NÃO executa fn_registrar_resultado");
          else erro("usuário sem perfil ativo NÃO executa fn_registrar_resultado", `outro motivo (${e.code}): ${e.message}`);
        }
      },
      paraEnviadoClinica
    );

    // -----------------------------------------------------------------------
    console.log("\nEscrita direta restrita (0021)");
    // -----------------------------------------------------------------------
    // Revisão final, I-2: o `for all` de 0016 deixava o supervisor, pelo
    // PostgREST, inserir evento apto sem documento, apagar eventos e itens
    // (o histórico ia junto em cascata), pular etapas e apagar colaboradores.
    // A escrita direta fica só no que o app faz; o resto passa pelas RPCs.

    /** Escrita que tem de passar: alterou pelo menos uma linha. Desfeita ao fim. */
    const alterou = async (sql, params) => {
      await client.query("savepoint escrita");
      try {
        const { rowCount } = await client.query(sql, params);
        return rowCount >= 1 ? null : `nenhuma linha afetada: ${sql}`;
      } catch (e) {
        return `${e.code}: ${e.message}`;
      } finally {
        await client.query("rollback to savepoint escrita");
      }
    };

    const { rows: evB } = await client.query(
      `select id from eventos_requisito where colaborador_id = $1 limit 1`,
      [c.colB]
    );
    const eventoB = evB[0].id;

    await sessao(c.uidA, async () => {
      const motivo =
        (await barrada(
          `insert into eventos_requisito (colaborador_id, tipo_requisito_id, data_documento, resultado)
           values ($1, $2, current_date, 'apto')`,
          [c.colB, c.tipoId]
        )) ??
        (await barrada(`delete from eventos_requisito where id = $1`, [eventoB]));
      if (!motivo) ok("supervisor A NÃO insere nem apaga eventos_requisito");
      else erro("supervisor A NÃO insere nem apaga eventos_requisito", motivo);
    });

    await sessao(c.uidA, async () => {
      const motivo =
        (await barrada(
          `insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento)
           values ($1, $2, current_date + 400)`,
          [c.colA, c.tipoId]
        )) ??
        (await barrada(`delete from itens_pendencia where id = $1`, [c.itemB]));
      if (!motivo) ok("supervisor A NÃO insere nem apaga itens_pendencia");
      else erro("supervisor A NÃO insere nem apaga itens_pendencia", motivo);
    });

    await sessao(c.uidA, async () => {
      const motivo =
        (await barrada(
          `insert into colaboradores (matricula, nome, situacao) values (999103, 'HACK', 'trabalhando')`
        )) ??
        (await barrada(`delete from colaboradores where id = $1`, [c.colB]));
      if (!motivo) ok("supervisor A NÃO insere nem apaga colaboradores");
      else erro("supervisor A NÃO insere nem apaga colaboradores", motivo);
    });

    await sessao(c.uidA, async () => {
      const motivo =
        (await barrada(`update itens_pendencia set etapa = 'cancelado' where id = $1`, [c.itemB])) ??
        (await barrada(`update itens_pendencia set evento_id = $2 where id = $1`, [c.itemB, eventoB]));
      if (!motivo) ok("supervisor A NÃO muda etapa (nem outra coluna da máquina) de itens_pendencia");
      else erro("supervisor A NÃO muda etapa (nem outra coluna da máquina) de itens_pendencia", motivo);
    });

    await sessao(c.uidA, async () => {
      const motivo =
        (await barrada(`update eventos_requisito set geset_lancado_em = now() where id = $1`, [eventoB])) ??
        (await barrada(`update eventos_requisito set resultado = 'inapto' where id = $1`, [eventoB])) ??
        (await barrada(`update eventos_requisito set documento_url = 'x.pdf' where id = $1`, [eventoB]));
      if (!motivo) ok("supervisor A NÃO muda geset_lancado_em, resultado nem documento_url de eventos_requisito");
      else erro("supervisor A NÃO muda geset_lancado_em, resultado nem documento_url de eventos_requisito", motivo);
    });

    await sessao(c.uidA, async () => {
      const falha =
        (await alterou(`update eventos_requisito set data_documento = current_date - 200 where id = $1`, [eventoB])) ??
        (await alterou(`update eventos_requisito set data_realizado = current_date - 201 where id = $1`, [eventoB]));
      if (!falha) ok("supervisor A corrige data_documento e data_realizado de evento (corrigirDataExame)");
      else erro("supervisor A corrige data_documento e data_realizado de evento (corrigirDataExame)", falha);
    });

    await sessao(c.uidA, async () => {
      const falha = await alterou(
        `update itens_pendencia set data_vencimento = current_date + 45 where id = $1`,
        [c.itemB]
      );
      if (!falha) ok("supervisor A reposiciona data_vencimento de item (corrigirDataExame)");
      else erro("supervisor A reposiciona data_vencimento de item (corrigirDataExame)", falha);
    });

    // As colunas que o app edita: salvarCampo (12), salvarFoto (foto_url),
    // alternarAtivo (ativo); supervisor_id também pelo vínculo em Supervisores.
    const COLUNAS_COLABORADOR = [
      "nome", "matricula", "cpf", "uen", "data_admissao", "data_nascimento", "cargo",
      "polo", "local", "situacao", "supervisor_id", "exige_avp", "foto_url", "ativo",
    ];
    await sessao(c.uidA, async () => {
      const falhas = [];
      for (const col of COLUNAS_COLABORADOR) {
        const f = await alterou(`update colaboradores set ${col} = ${col} where id = $1`, [c.colB]);
        if (f) falhas.push(`${col}: ${f}`);
      }
      const desligar = await alterou(`update colaboradores set ativo = false where id = $1`, [c.colB]);
      if (desligar) falhas.push(`desligar: ${desligar}`);
      if (falhas.length === 0) ok(`supervisor A edita as ${COLUNAS_COLABORADOR.length} colunas de colaboradores que o app edita (inclui ativo)`);
      else erro(`supervisor A edita as ${COLUNAS_COLABORADOR.length} colunas de colaboradores que o app edita (inclui ativo)`, falhas.join("; "));
    });

    await sessao(c.uidA, async () => {
      const motivo =
        (await barrada(`update colaboradores set criado_em = now() where id = $1`, [c.colB])) ??
        (await barrada(`update colaboradores set id = gen_random_uuid() where id = $1`, [c.colB]));
      if (!motivo) ok("supervisor A NÃO muda id nem criado_em de colaboradores");
      else erro("supervisor A NÃO muda id nem criado_em de colaboradores", motivo);
    });

    await sessao(c.uidSemPerfil, async () => {
      const motivo = await barrada(`update colaboradores set cargo = 'HACK' where id = $1`, [c.colB]);
      if (!motivo) ok("usuário sem perfil ativo NÃO edita colaboradores");
      else erro("usuário sem perfil ativo NÃO edita colaboradores", motivo);
    });

    await sessao(c.uidA, async () => {
      await client.query("savepoint ausencia");
      let falha = null;
      try {
        const { rows } = await client.query(
          `insert into ausencias (colaborador_id, tipo, data_inicio, data_fim)
           values ($1, 'atestado', current_date + 100, current_date + 101) returning id`,
          [c.colB]
        );
        const { rowCount } = await client.query(`delete from ausencias where id = $1`, [rows[0].id]);
        if (rowCount !== 1) falha = `delete alterou ${rowCount} linha(s)`;
      } catch (e) {
        falha = `${e.code}: ${e.message}`;
      } finally {
        await client.query("rollback to savepoint ausencia");
      }
      const motivo = await barrada(
        `update ausencias set data_fim = current_date where colaborador_id = $1`,
        [c.colB]
      );
      if (!falha && !motivo) ok("supervisor A insere e apaga ausências (e não as edita: o app não edita)");
      else erro("supervisor A insere e apaga ausências (e não as edita: o app não edita)", falha ?? motivo);
    });

    await sessao(c.uidA, async () => {
      await client.query("savepoint documento");
      let falha = null;
      try {
        const { rows } = await client.query(
          `insert into documentos_colaborador
             (colaborador_id, nome_arquivo, tipo, storage_path, tamanho_bytes, mime_type,
              data_documento, data_validade, descricao, criado_por, atualizado_por)
           values ($1, 'novo.pdf', 'Outro', $2, 10, 'application/pdf', current_date, null, null, $3, $3)
           returning id`,
          [c.colB, `${PREFIXO_STORAGE}novo.pdf`, c.uidA]
        );
        const { rowCount: editou } = await client.query(
          `update documentos_colaborador
              set tipo = 'Certificado', data_documento = current_date - 1, data_validade = current_date + 300,
                  descricao = 'teste', atualizado_por = $2, atualizado_em = now()
            where id = $1`,
          [rows[0].id, c.uidA]
        );
        const { rowCount: apagou } = await client.query(
          `delete from documentos_colaborador where id = $1`, [rows[0].id]
        );
        if (editou !== 1 || apagou !== 1) falha = `editou ${editou}, apagou ${apagou}`;
      } catch (e) {
        falha = `${e.code}: ${e.message}`;
      } finally {
        await client.query("rollback to savepoint documento");
      }
      const motivo =
        (await barrada(
          `update documentos_colaborador set storage_path = 'outro/arquivo.pdf' where colaborador_id = $1`,
          [c.colB]
        )) ??
        (await barrada(
          `update documentos_colaborador set colaborador_id = $2 where colaborador_id = $1`,
          [c.colB, c.colA]
        ));
      if (!falha && !motivo) ok("supervisor A insere, edita os metadados e apaga documentos_colaborador (não troca o arquivo nem a pessoa)");
      else erro("supervisor A insere, edita os metadados e apaga documentos_colaborador (não troca o arquivo nem a pessoa)", falha ?? motivo);
    });

    {
      const { rows } = await client.query(
        `select
           bool_or(has_table_privilege(r, t, 'INSERT')) filter (where t in ('public.eventos_requisito','public.itens_pendencia','public.colaboradores')) as insere,
           bool_or(has_table_privilege(r, t, 'DELETE')) filter (where t in ('public.eventos_requisito','public.itens_pendencia','public.colaboradores')) as apaga,
           bool_or(has_table_privilege(r, t, 'TRUNCATE')) as trunca,
           bool_or(has_table_privilege(r, t, 'UPDATE')) as update_tabela_inteira,
           bool_and(has_table_privilege(r, t, 'SELECT')) filter (where r = 'authenticated') as le
           from unnest(array['anon','authenticated']) r,
                unnest(array['public.eventos_requisito','public.itens_pendencia','public.colaboradores',
                             'public.ausencias','public.documentos_colaborador']) t`
      );
      const { rows: anon } = await client.query(
        `select bool_or(has_table_privilege('anon', t, p)) as escreve
           from unnest(array['public.eventos_requisito','public.itens_pendencia','public.colaboradores',
                             'public.ausencias','public.documentos_colaborador']) t,
                unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) p`
      );
      const x = rows[0];
      if (!x.insere && !x.apaga && !x.trunca && !x.update_tabela_inteira && x.le && !anon[0].escreve) {
        ok("grants: sem INSERT/DELETE/TRUNCATE nem UPDATE de tabela inteira; SELECT intacto; anon não escreve");
      } else {
        erro("grants: sem INSERT/DELETE/TRUNCATE nem UPDATE de tabela inteira; SELECT intacto; anon não escreve",
          JSON.stringify({ ...x, anon_escreve: anon[0].escreve }));
      }
    }

    // -----------------------------------------------------------------------
    console.log("\nDocumento obrigatório em toda conclusão apta (0021)");
    // -----------------------------------------------------------------------
    // Revisão final, I-1: fn_concluir_item concluía apto sem documento, e o
    // par fn_registrar_desfecho('fez_apto') + fn_concluir_item fazia o mesmo.

    /** Chama uma RPC num savepoint; devolve { falha, codigo, linhas }. */
    const rpc = async (sql, params) => {
      await client.query("savepoint chamada");
      try {
        const { rows } = await client.query(sql, params);
        await client.query("release savepoint chamada");
        return { falha: null, codigo: null, linhas: rows };
      } catch (e) {
        await client.query("rollback to savepoint chamada");
        return { falha: e.message, codigo: e.code, linhas: [] };
      }
    };
    const recusadaPorRegra = (r) => recusada(r) && r.codigo === "23514";

    await sessao(
      c.uidA,
      async () => {
        const semDoc = await rpc(
          `select fn_concluir_item($1, public.hoje() - 1, 'apto', null, null, null, null)`, [c.itemB]
        );
        const docVazio = await rpc(
          `select fn_concluir_item($1, public.hoje() - 1, 'apto', null, null, '  ', null)`, [c.itemB]
        );
        const restricao = await rpc(
          `select fn_concluir_item($1, public.hoje() - 1, 'apto_com_restricao', null, null, null, null)`, [c.itemB]
        );
        const e = await etapa(c.itemB);
        const n = await eventosDoA();
        if (recusadaPorRegra(semDoc) && recusadaPorRegra(docVazio) && recusadaPorRegra(restricao)
            && e === "aguardando_documento" && n === 0) {
          ok("fn_concluir_item apto / apto_com_restricao sem documento falha e o item não muda");
        } else {
          erro("fn_concluir_item apto / apto_com_restricao sem documento falha e o item não muda",
            JSON.stringify({ semDoc: semDoc.falha, docVazio: docVazio.falha, restricao: restricao.falha, etapa: e, eventos: n }));
        }
      },
      montarEtapa("aguardando_documento")
    );

    await sessao(
      c.uidA,
      async () => {
        const r = await rpc(
          `select fn_concluir_item($1, public.hoje() - 1, 'inapto', null, null, null, 'teste') as id`, [c.itemB]
        );
        const e = await etapa(c.itemB);
        if (!r.falha && e === "inapto_em_tratativa") ok("fn_concluir_item inapto continua sem exigir documento");
        else erro("fn_concluir_item inapto continua sem exigir documento", r.falha ?? `etapa ${e}`);
      },
      montarEtapa("aguardando_documento")
    );

    await sessao(
      c.uidA,
      async () => {
        const apto = await rpc(`select fn_registrar_desfecho($1, 'fez_apto', null)`, [c.itemB]);
        const e1 = await etapa(c.itemB);
        const faltou = await rpc(`select fn_registrar_desfecho($1, 'faltou', null)`, [c.itemB]);
        const e2 = await etapa(c.itemB);
        if (recusadaPorRegra(apto) && e1 === "enviado_clinica" && !faltou.falha && e2 === "previsto") {
          ok("fn_registrar_desfecho recusa fez_apto; os outros desfechos continuam");
        } else {
          erro("fn_registrar_desfecho recusa fez_apto; os outros desfechos continuam",
            JSON.stringify({ apto: apto.falha, etapa1: e1, faltou: faltou.falha, etapa2: e2 }));
        }
      },
      paraEnviadoClinica
    );

    for (const etapaInicial of ["agendado", "enviado_clinica"]) {
      await sessao(
        c.uidA,
        async () => {
          const veio = await rpc(`select fn_registrar_comparecimento($1, true, null)`, [c.itemB]);
          const nulo = await rpc(`select fn_registrar_comparecimento($1, null, null)`, [c.itemB]);
          const e1 = await etapa(c.itemB);
          const faltou = await rpc(`select fn_registrar_comparecimento($1, false, 'teste')`, [c.itemB]);
          const e2 = await etapa(c.itemB);
          if (recusadaPorRegra(veio) && recusadaPorRegra(nulo) && e1 === etapaInicial
              && !faltou.falha && e2 === "previsto") {
            ok(`fn_registrar_comparecimento em ${etapaInicial}: compareceu (true) falha, faltou (false) passa`);
          } else {
            erro(`fn_registrar_comparecimento em ${etapaInicial}: compareceu (true) falha, faltou (false) passa`,
              JSON.stringify({ veio: veio.falha, nulo: nulo.falha, etapa1: e1, faltou: faltou.falha, etapa2: e2 }));
          }
        },
        montarEtapa(etapaInicial)
      );
    }

    /** fn_registrar_aso_retroativo com argumentos nomeados, como o PostgREST chama. */
    const retroativo = (documento) =>
      rpc(
        `select fn_registrar_aso_retroativo(
                  p_colaborador_id => $1, p_tipo_requisito_id => $2,
                  p_data_documento => public.hoje() - 20, p_documento_url => $3) as id`,
        [c.colB, c.tipoId, documento]
      );

    await sessao(c.uidA, async () => {
      const semDoc = await retroativo(null);
      const vazio = await retroativo("   ");
      const n = await eventosDoA();
      if (recusadaPorRegra(semDoc) && recusadaPorRegra(vazio) && n === 0) {
        ok("fn_registrar_aso_retroativo sem documento falha");
      } else {
        erro("fn_registrar_aso_retroativo sem documento falha",
          JSON.stringify({ semDoc: semDoc.falha, vazio: vazio.falha, eventos: n }));
      }
    });

    await sessao(c.uidA, async () => {
      const r = await retroativo(`${PREFIXO_STORAGE}retroativo.pdf`);
      const id = r.linhas[0]?.id;
      const { rows } = id
        ? await client.query(
            `select documento_url, resultado, registrado_por from eventos_requisito where id = $1`, [id]
          )
        : { rows: [] };
      if (!r.falha && rows[0]?.documento_url === `${PREFIXO_STORAGE}retroativo.pdf`
          && rows[0].resultado === "apto" && rows[0].registrado_por === c.uidA) {
        ok("fn_registrar_aso_retroativo com documento grava o evento com documento_url");
      } else {
        erro("fn_registrar_aso_retroativo com documento grava o evento com documento_url",
          r.falha ?? JSON.stringify(rows[0]));
      }
    });

    await sessao(c.uidA, async () => {
      const r = await rpc(`select fn_registrar_aso_retroativo($1, $2, public.hoje() - 20, true, null)`,
        [c.colB, c.tipoId]);
      const { rows } = await client.query(
        `select to_regprocedure('public.fn_registrar_aso_retroativo(uuid,uuid,date,boolean,text)') is null as sumiu`
      );
      if (r.falha && rows[0].sumiu) ok("a assinatura antiga de fn_registrar_aso_retroativo (sem documento) não existe mais");
      else erro("a assinatura antiga de fn_registrar_aso_retroativo (sem documento) não existe mais",
        r.falha ?? "a chamada antiga foi aceita");
    });

    // -----------------------------------------------------------------------
    console.log("\nPerfis só pelo admin (0021)");
    // -----------------------------------------------------------------------
    // Revisão final, I-4: `perfis_escrita_qsms` deixava o QSMS se promover a
    // admin e abrir a Gestão de usuários, que roda com a service role.

    await sessao(c.uidQsms, async () => {
      const motivo =
        (await barrada(`update perfis set papel = 'admin' where id = $1`, [c.uidQsms])) ??
        (await barrada(`update perfis set papel = 'admin' where id = $1`, [c.uidA])) ??
        (await barrada(`update perfis set ativo = false where id = $1`, [c.uidAdmin])) ??
        (await barrada(`delete from perfis where id = $1`, [c.uidA])) ??
        (await barrada(
          `insert into perfis (id, email, nome, papel) values ($1, $2, 'HACK', 'admin')`,
          [c.uidSemPerfil, EMAILS[4]]
        ));
      if (!motivo) ok("QSMS (não admin) NÃO escreve em perfis (nem se promove a admin)");
      else erro("QSMS (não admin) NÃO escreve em perfis (nem se promove a admin)", motivo);
    });

    await sessao(c.uidQsms, async () => {
      const { rows } = await client.query(`select count(*)::int n from perfis where id = any($1)`,
        [[c.uidA, c.uidB, c.uidQsms]]);
      if (rows[0].n === 3) ok("QSMS continua lendo perfis");
      else erro("QSMS continua lendo perfis", `viu ${rows[0].n} de 3`);
    });

    await sessao(c.uidAdmin, async () => {
      const falha = await alterou(`update perfis set papel = 'admin' where id = $1`, [c.uidQsms]);
      if (!falha) ok("admin altera o papel de um perfil");
      else erro("admin altera o papel de um perfil", falha);
    });

    // -----------------------------------------------------------------------
    console.log("\nBucket asos: apagar só o próprio envio, ou QSMS (0021)");
    // -----------------------------------------------------------------------
    // A Storage API apaga pelo papel do usuário, sob RLS. O trigger
    // storage.protect_delete barra o DELETE direto; o teste o libera só dentro
    // do savepoint, como a própria Storage API faz.
    const liberarDelete = () =>
      client.query(`select set_config('storage.allow_delete_query', 'true', true)`);
    const apagarObjeto = (nome) =>
      client.query(`delete from storage.objects where bucket_id = 'asos' and name = $1`, [nome]);

    await sessao(
      c.uidA,
      async () => {
        const proprio = (await apagarObjeto(c.asoDoA)).rowCount;
        const alheio = (await apagarObjeto(c.asoDoB)).rowCount;
        if (proprio === 1 && alheio === 0) ok("supervisor A apaga o ASO que enviou e NÃO o enviado por outro");
        else erro("supervisor A apaga o ASO que enviou e NÃO o enviado por outro", JSON.stringify({ proprio, alheio }));
      },
      liberarDelete
    );

    await sessao(
      c.uidQsms,
      async () => {
        const n = (await apagarObjeto(c.asoDoB)).rowCount;
        if (n === 1) ok("QSMS apaga ASO enviado por outro");
        else erro("QSMS apaga ASO enviado por outro", `apagou ${n}`);
      },
      liberarDelete
    );

    await sessao(
      c.uidInativo,
      async () => {
        const n = (await apagarObjeto(c.asoDoInativo)).rowCount;
        if (n === 0) ok("perfil desativado NÃO apaga ASO, nem o que ele mesmo enviou");
        else erro("perfil desativado NÃO apaga ASO, nem o que ele mesmo enviou", `apagou ${n}`);
      },
      liberarDelete
    );

    // 0022: UPDATE no bucket asos só do QSMS. Com o update aberto ao operador,
    // o supervisor movia (storage.move) ou sobrescrevia (upsert) o ASO de
    // outro; a Storage API grava o novo dono, e o delete "só do dono" de 0021
    // deixava apagá-lo em seguida. O app não usa UPDATE no bucket (upload com
    // upsert: false, nenhum move/copy).
    const moverObjeto = (nome, sufixo) =>
      barrada(
        `update storage.objects set name = name || $2 where bucket_id = 'asos' and name = $1`,
        [nome, sufixo]
      );

    await sessao(c.uidA, async () => {
      const motivo =
        (await moverObjeto(c.asoDoB, "-movido")) ??
        (await barrada(
          `update storage.objects set owner = $2, owner_id = $3 where bucket_id = 'asos' and name = $1`,
          [c.asoDoB, c.uidA, String(c.uidA)]
        )) ??
        (await moverObjeto(c.asoDoA, "-movido"));
      if (!motivo) ok("supervisor A NÃO move nem toma para si ASO no bucket asos (nem o próprio)");
      else erro("supervisor A NÃO move nem toma para si ASO no bucket asos (nem o próprio)", motivo);
    });

    await sessao(c.uidQsms, async () => {
      const falha = await alterou(
        `update storage.objects set name = name || '-movido' where bucket_id = 'asos' and name = $1`,
        [c.asoDoB]
      );
      if (!falha) ok("QSMS move ASO no bucket asos");
      else erro("QSMS move ASO no bucket asos", falha);
    });

    // -----------------------------------------------------------------------
    console.log("\nEstrutura das funções do fluxo");
    // -----------------------------------------------------------------------
    const { rows: funcoes } = await client.query(
      `select p.proname,
              p.prosecdef,
              coalesce(array_to_string(p.proconfig, ','), '') as config,
              coalesce(p.proacl::text, '') as acl,
              pg_get_functiondef(p.oid) as def
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = any($1)`,
      [FUNCOES_FLUXO]
    );
    const faltando = FUNCOES_FLUXO.filter((f) => !funcoes.some((r) => r.proname === f));
    const comQsms = funcoes.filter((r) => r.def.includes("fn_e_qsms")).map((r) => r.proname);
    const semOperador = funcoes.filter((r) => !r.def.includes("public.fn_e_operador()")).map((r) => r.proname);
    if (faltando.length === 0 && comQsms.length === 0 && semOperador.length === 0) {
      ok(`as ${FUNCOES_FLUXO.length} funções do fluxo checam fn_e_operador()`);
    } else {
      erro(`as ${FUNCOES_FLUXO.length} funções do fluxo checam fn_e_operador()`,
        JSON.stringify({ faltando, comQsms, semOperador }));
    }
    const estrutura = funcoes.filter(
      (r) =>
        !r.prosecdef ||
        !r.config.includes("search_path=public") ||
        /(^|[{,])=X\//.test(r.acl) ||
        !r.acl.includes("authenticated=X/")
    );
    if (estrutura.length === 0) {
      ok("funções seguem security definer, search_path e grants de antes");
    } else {
      erro("funções seguem security definer, search_path e grants de antes",
        JSON.stringify(estrutura.map((r) => ({ f: r.proname, secdef: r.prosecdef, config: r.config, acl: r.acl }))));
    }
  } finally {
    await client.query("rollback");
    await limpar();
  }

  await travaDeLinha();

  const depois = await residuo();
  if (Object.values(depois).every((n) => n === 0)) ok("nenhum dado de teste ficou no banco");
  else erro("nenhum dado de teste ficou no banco", JSON.stringify(depois));

  console.log(`\n${passou} passaram, ${falhou} falharam.`);
  if (falhou > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error("\nErro no teste:", e.message);
    process.exitCode = 1;
  })
  .finally(() => client.end());
