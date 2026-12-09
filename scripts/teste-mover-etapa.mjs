// Teste do "Mover" do Radar (migration 0032).
//
//   npm run teste:mover-etapa
//
// Só existe o banco de produção: tudo roda dentro de UMA transação que termina em
// rollback. aplicarSePendente carrega a 0032 na própria transação enquanto o banco
// não a tiver. Dados de teste: matrículas 999741 a 999760 e o e-mail
// mover-supervisor@exemplo.invalido.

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

const MATRICULAS = Array.from({ length: 20 }, (_, i) => 999741 + i);
const EMAILS = ["mover-supervisor@exemplo.invalido"];

const APLICADA = `select to_regprocedure('public.fn_mover_etapa(uuid,text,date,text)') is not null as aplicada`;

async function residuo() {
  const { rows } = await client.query(
    `select (select count(*) from colaboradores where matricula = any($1))::int
          + (select count(*) from auth.users where email = any($2))::int as n`,
    [MATRICULAS, EMAILS]
  );
  return rows[0].n;
}

let sp = 0;
/** Roda o SQL como o usuário `uid` (null = sem perfil). Devolve `{}` ou `{ erro }`. */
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
    await client.query(`rollback to savepoint ${nome}`);
    return { erro: e.message };
  }
}

const mover = (uid, item, etapa, data = null, obs = null) =>
  como(uid, "select public.fn_mover_etapa($1, $2, $3, $4)", [item, etapa, data, obs]);

async function main() {
  await client.connect();
  console.log("Teste do Mover do Radar (0032)\n");
  if (await residuo()) throw new Error("há resíduo de teste antes de começar");

  let carregou = false;
  await client.query("begin");
  try {
    carregou = await aplicarSePendente(client, "0032_mover_etapa.sql", APLICADA);
    console.log(carregou ? "0032 carregada dentro da transação (será desfeita).\n" : "0032 já está aplicada.\n");

    const { rows: [aso] } = await client.query(`select id from tipos_requisito where nome = 'ASO Periódico'`);

    const { rows: [u] } = await client.query(
      `insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
       values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $1, now(), now())
       returning id`, [EMAILS[0]]);
    await client.query(`insert into perfis (id, email, nome, papel) values ($1, $2, 'TESTE MOVER', 'supervisor')`,
      [u.id, EMAILS[0]]);
    const operador = u.id;
    const semPerfil = "00000000-0000-0000-0000-000000000001";

    const { rows: [d] } = await client.query(
      `select (public.hoje() - 3)::text as passada, public.hoje()::text as hoje, (public.hoje() + 10)::text as futura`);

    let matricula = 999740;
    const item = async (etapa = "previsto", desfecho = null) => {
      const { rows: [c] } = await client.query(
        `insert into colaboradores (matricula, nome, cargo, situacao, ativo)
         values ($1, 'TESTE MOVER', 'Cargo Teste', 'trabalhando', true) returning id`, [++matricula]);
      const { rows: [i] } = await client.query(
        `insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa, desfecho)
         values ($1, $2, public.hoje() + 30, $3, $4) returning id`, [c.id, aso.id, etapa, desfecho]);
      return i.id;
    };
    const ler = async (id) => (await client.query(
      `select etapa, data_liberacao_proposta::text as proposta, data_sugerida_qsms::text as sugerida,
              data_agendada::text as agendada, sla_vence_em
         from itens_pendencia where id = $1`, [id])).rows[0];

    console.log("Pular etapas, para frente e para trás");
    {
      const id = await item();
      let r = await mover(operador, id, "agendado", d.futura, "combinado por telefone");
      let i = await ler(id);
      confere(!r.erro && i.etapa === "agendado" && i.agendada === d.futura, "Combinar data -> Agendado", r.erro);
      confere(i.sla_vence_em !== null, "o prazo da etapa nova é calculado");
      const { rows } = await client.query(
        `select observacao, autor from historico_item where item_id = $1 and etapa_para = 'agendado'`, [id]);
      confere(rows.length === 1 && rows[0].autor === operador && /Movido manualmente/.test(rows[0].observacao)
        && /combinado por telefone/.test(rows[0].observacao), "fica no histórico com autor", JSON.stringify(rows));

      r = await mover(operador, id, "previsto");
      i = await ler(id);
      confere(!r.erro && i.etapa === "previsto" && i.agendada === null, "volta para Combinar data e limpa a agenda", r.erro);

      r = await mover(operador, id, "enviado_clinica", d.passada);
      i = await ler(id);
      confere(!r.erro && i.etapa === "enviado_clinica" && i.agendada === d.passada, "-> Exame feito", r.erro);
    }

    console.log("\nCada etapa grava a data que os próximos botões usam");
    {
      const id = await item();
      let r = await mover(operador, id, "data_proposta", d.futura);
      confere(!r.erro && (await ler(id)).proposta === d.futura, "Aguardando QSMS grava a data enviada", r.erro);
      r = await mover(operador, id, "confirmando_supervisor", d.futura);
      confere(!r.erro && (await ler(id)).sugerida === d.futura, "Confirmando grava a data sugerida", r.erro);
      r = await como(operador, "select public.fn_supervisor_aceitou(array[$1]::uuid[])", [id]);
      confere(!r.erro && (await ler(id)).etapa === "agendado", "o botão seguinte funciona depois do Mover", r.erro);
    }

    console.log("\nRecusas");
    {
      const id = await item();
      let r = await mover(semPerfil, id, "agendado", d.futura);
      confere(/permiss/i.test(r.erro ?? ""), "sem perfil é recusado", r.erro);
      r = await mover(operador, id, "agendado");
      confere(/data/i.test(r.erro ?? ""), "Agendado sem data", r.erro);
      r = await mover(operador, id, "data_proposta", d.passada);
      confere(/passado/i.test(r.erro ?? ""), "data enviada no passado", r.erro);
      r = await mover(operador, id, "enviado_clinica", d.futura);
      confere(/futuro/i.test(r.erro ?? ""), "exame feito no futuro", r.erro);
      r = await mover(operador, id, "previsto");
      confere(/já está/i.test(r.erro ?? ""), "mesma etapa", r.erro);
      for (const destino of ["concluido", "cancelado", "inapto_em_tratativa", "qualquer_coisa"]) {
        r = await mover(operador, id, destino, d.hoje);
        confere(!!r.erro, `não move para ${destino}`);
      }
      confere((await ler(id)).etapa === "previsto", "o item não mudou");
      r = await como(operador, "update itens_pendencia set etapa = 'agendado' where id = $1", [id]);
      confere(!!r.erro, "update direto da etapa segue recusado");
    }

    console.log("\nInapto não vira agendamento comum");
    {
      const id = await item("inapto_em_tratativa", "fez_inapto");
      let r = await mover(operador, id, "previsto");
      confere(/inapto/i.test(r.erro ?? ""), "não volta para o agendamento", r.erro);
      r = await mover(operador, id, "tratativa_com_qsms");
      confere(!r.erro && (await ler(id)).etapa === "tratativa_com_qsms", "-> aguardando QSMS, sem e-mail", r.erro);
      r = await mover(operador, id, "inapto_em_tratativa");
      confere(!r.erro, "e volta", r.erro);
    }

    console.log("\nA trava de transições continua valendo fora do Mover");
    {
      const id = await item();
      await mover(operador, id, "agendado", d.futura);
      const outro = await item();
      let erro;
      await client.query("savepoint trava");
      try {
        await client.query(`update itens_pendencia set etapa = 'agendado' where id = $1`, [outro]);
      } catch (e) {
        erro = e.message;
      }
      await client.query("rollback to savepoint trava");
      confere(/Transição inválida/.test(erro ?? ""), "pulo fora da função é recusado", erro);
    }
  } finally {
    await client.query("rollback");
  }

  confere((await residuo()) === 0, "nada ficou no banco");
  if (carregou) {
    const { rows } = await client.query(APLICADA);
    confere(rows[0].aplicada === false, "a 0032 não ficou no banco");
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
