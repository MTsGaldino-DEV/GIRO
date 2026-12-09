// Teste do tipo de exame: retorno ao trabalho não reinicia o periódico (migration 0033).
//
//   npm run teste:tipo-exame
//
// Regra de Matheus (09/12/2026): o ASO de retorno ao trabalho NÃO substitui o
// periódico, e o mesmo vale para a AVP. Só existe o banco de produção: tudo roda
// dentro de UMA transação que termina em rollback. aplicarSePendente carrega a
// 0033 na própria transação enquanto o banco não a tiver. Dados de teste:
// matrículas 999741 a 999780 e os e-mails tipoexame-*@exemplo.invalido.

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

const MATRICULAS = Array.from({ length: 40 }, (_, i) => 999741 + i);
const EMAILS = ["tipoexame-qsms@exemplo.invalido", "tipoexame-sem-perfil@exemplo.invalido"];

const APLICADA = `select exists (select 1 from information_schema.columns
                                  where table_schema = 'public' and table_name = 'eventos_requisito'
                                    and column_name = 'tipo_exame') as aplicada`;

async function residuo() {
  const { rows } = await client.query(
    `select (select count(*) from colaboradores where matricula = any($1))::int
          + (select count(*) from auth.users where email = any($2))::int as n`,
    [MATRICULAS, EMAILS]
  );
  return rows[0].n;
}

let sp = 0;
/** Roda um SQL como o usuário `uid` e devolve `{ rows }` ou `{ erro }`. O que gravou fica na transação. */
async function como(uid, sql, params = []) {
  const nome = `sp_${++sp}`;
  await client.query(`savepoint ${nome}`);
  try {
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: uid, role: "authenticated" }),
    ]);
    await client.query("set local role authenticated");
    const { rows } = await client.query(sql, params);
    await client.query("reset role");
    await client.query(`release savepoint ${nome}`);
    return { rows };
  } catch (e) {
    await client.query(`rollback to savepoint ${nome}`);
    return { erro: e.message, codigo: e.code };
  }
}

async function main() {
  await client.connect();
  console.log("Teste do tipo de exame (0033)\n");
  if (await residuo()) throw new Error("há resíduo de teste antes de começar");

  let carregou = false;
  await client.query("begin");
  try {
    carregou = await aplicarSePendente(client, "0033_tipo_exame.sql", APLICADA);
    console.log(carregou ? "0033 carregada dentro da transação (será desfeita).\n" : "0033 já está aplicada.\n");

    const { rows: [aso] } = await client.query(
      `select id, periodicidade_meses as meses from tipos_requisito where nome = 'ASO Periódico'`);
    const { rows: [avp] } = await client.query(
      `select id, periodicidade_meses as meses from tipos_requisito where nome = 'Avaliação Psicossocial (AVP)'`);

    const usuario = async (email, comPerfil) => {
      const { rows: [u] } = await client.query(
        `insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
         values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $1, now(), now())
         returning id`, [email]);
      if (comPerfil) {
        await client.query(`insert into perfis (id, email, nome, papel) values ($1, $2, 'TESTE TIPO EXAME', 'qsms')`,
          [u.id, email]);
      }
      return u.id;
    };
    const qsms = await usuario(EMAILS[0], true);
    const semPerfil = await usuario(EMAILS[1], false);

    const dia = async (delta) => (await client.query(`select (public.hoje() + $1::int)::text as d`, [delta])).rows[0].d;
    const mais = async (data, meses) => (await client.query(
      `select (($1::date + ($2 || ' months')::interval)::date)::text as v`, [data, meses])).rows[0].v;

    let matricula = 999740;
    const colaborador = async (exigeAvp = false) => (await client.query(
      `insert into colaboradores (matricula, nome, cargo, situacao, ativo, exige_avp)
       values ($1, 'TESTE TIPO EXAME', 'Cargo Teste', 'trabalhando', true, $2) returning id`, [++matricula, exigeAvp])).rows[0].id;
    const exame = async (colab, tipo, data, tipoExame = "periodico", doc = "t/a.pdf") => (await client.query(
      `insert into eventos_requisito (colaborador_id, tipo_requisito_id, data_documento, resultado, documento_url, tipo_exame)
       values ($1, $2, $3, 'apto', $4, $5) returning id`, [colab, tipo.id, data, doc, tipoExame])).rows[0].id;
    const itemAberto = async (colab, tipo, venc) => (await client.query(
      `insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa)
       values ($1, $2, $3, 'previsto') returning id`, [colab, tipo.id, venc])).rows[0].id;
    const status = async (colab, tipo) => (await client.query(
      `select data_vencimento::text as v, ultimo_documento::text as u, status
         from vw_status_colaborador where colaborador_id = $1 and tipo_requisito_id = $2`, [colab, tipo.id])).rows[0];
    const vencItem = async (colab, tipo) => (await client.query(
      `select data_vencimento::text as v, etapa from itens_pendencia
        where colaborador_id = $1 and tipo_requisito_id = $2 and etapa not in ('concluido', 'cancelado')`,
      [colab, tipo.id])).rows[0];

    console.log("A coluna");
    {
      const colab = await colaborador();
      const { rows: [e] } = await client.query(
        `select tipo_exame from eventos_requisito where id = $1`, [await exame(colab, aso, await dia(-30))]);
      confere(e.tipo_exame === "periodico", "o padrão é periódico (código antigo segue valendo)", e.tipo_exame);
      await client.query("savepoint s_check");
      let recusou = false;
      try { await exame(colab, aso, await dia(-31), "mudanca"); } catch { recusou = true; }
      await client.query("rollback to savepoint s_check");
      confere(recusou, "tipo fora de periódico/admissional/retorno é recusado");
    }

    console.log("\nO retorno não reinicia o periódico (ASO)");
    {
      const colab = await colaborador();
      await exame(colab, aso, await dia(-200));
      await exame(colab, aso, await dia(-10), "retorno");
      const s = await status(colab, aso);
      confere(s.v === (await mais(await dia(-200), aso.meses)), "vencimento vem do periódico, não do retorno", JSON.stringify(s));
      confere(s.u === (await dia(-200)), "o último documento é o periódico", s.u);
    }
    {
      const colab = await colaborador();
      await exame(colab, aso, await dia(-10), "retorno");
      const s = await status(colab, aso);
      confere(s.status === "sem_registro" && s.v === null, "só retorno: continua sem registro (precisa do periódico)", JSON.stringify(s));
    }
    {
      const colab = await colaborador();
      await exame(colab, aso, await dia(-200), "admissional");
      const s = await status(colab, aso);
      confere(s.v === (await mais(await dia(-200), aso.meses)), "admissional conta como início do ciclo", JSON.stringify(s));
    }

    console.log("\nO mesmo vale para a avaliação psicológica");
    {
      const colab = await colaborador(true);
      await exame(colab, avp, await dia(-300));
      await exame(colab, avp, await dia(-20), "retorno");
      const s = await status(colab, avp);
      confere(s.v === (await mais(await dia(-300), avp.meses)), "AVP: vencimento vem do periódico, não do retorno", JSON.stringify(s));
    }

    console.log("\nFila do GESET");
    {
      const colab = await colaborador();
      const periodico = await exame(colab, aso, await dia(-200));
      const retorno = await exame(colab, aso, await dia(-10), "retorno");
      const { rows } = await client.query(`select evento_id from vw_pendencias_geset where colaborador_id = $1`, [colab]);
      confere(rows.length === 1 && rows[0].evento_id === periodico, "a fila mostra o exame do ciclo, não o retorno", JSON.stringify(rows));
      confere(!rows.some((r) => r.evento_id === retorno), "o retorno não entra na fila");
    }

    console.log("\nLista de exames do colaborador");
    {
      const colab = await colaborador();
      await exame(colab, aso, await dia(-200));
      await exame(colab, aso, await dia(-10), "retorno");
      const { rows } = await client.query(
        `select tipo_exame, vencia_em::text as vencia_em from vw_eventos_colaborador
          where colaborador_id = $1 order by data_documento desc`, [colab]);
      confere(rows[0].tipo_exame === "retorno" && rows[0].vencia_em === null, "retorno não tem 'vence em'", JSON.stringify(rows));
      confere(rows[1].tipo_exame === "periodico" && rows[1].vencia_em !== null, "periódico tem 'vence em'", JSON.stringify(rows));
    }

    console.log("\nCiclos concluídos por mês");
    {
      const colab = await colaborador();
      const conta = async () => (await client.query(
        `select quantidade::int as n from fn_conclusoes_por_mes(1)`)).rows[0].n;
      const antes = await conta();
      await exame(colab, aso, await dia(0), "retorno");
      confere((await conta()) === antes, "retorno não conta como ciclo concluído");
      await exame(colab, aso, await dia(0));
      confere((await conta()) === antes + 1, "periódico conta");
    }

    console.log("\nLançar exame anterior (fn_registrar_aso_retroativo)");
    {
      const colab = await colaborador();
      await exame(colab, aso, await dia(-200));
      const item = await itemAberto(colab, aso, await dia(165));

      const r = await como(qsms,
        `select public.fn_registrar_aso_retroativo($1, $2, $3, 't/rt.pdf', false, null, 'retorno') as id`,
        [colab, aso.id, await dia(-5)]);
      confere(!r.erro, "operador lança o retorno", r.erro);
      const { rows: [e] } = await client.query(`select tipo_exame from eventos_requisito where id = $1`, [r.rows?.[0]?.id]);
      confere(e?.tipo_exame === "retorno", "o evento fica como retorno", JSON.stringify(e));
      confere((await vencItem(colab, aso)).v === (await dia(165)), "o vencimento do item aberto não muda");

      const p = await como(qsms,
        `select public.fn_registrar_aso_retroativo($1, $2, $3, 't/p.pdf', false, null) as id`,
        [colab, aso.id, await dia(-4)]);
      confere(!p.erro, "sem tipo informado, lança como periódico", p.erro);
      confere((await vencItem(colab, aso)).v === (await mais(await dia(-4), aso.meses)),
        "o periódico reposiciona o vencimento do item aberto");

      const ruim = await como(qsms,
        `select public.fn_registrar_aso_retroativo($1, $2, $3, 't/x.pdf', false, null, 'qualquer') as id`,
        [colab, aso.id, await dia(-3)]);
      confere(/Tipo de exame inválido/.test(ruim.erro ?? ""), "tipo inválido é recusado", ruim.erro);
      void item;
    }

    console.log("\nConferência de arquivo (fn_confirmar_aso_conferencia)");
    {
      const colab = await colaborador();
      await exame(colab, aso, await dia(-200));
      const item = await itemAberto(colab, aso, await dia(165));
      let n = 0;
      const arquivo = async () => (await client.query(
        `insert into aso_arquivos (colaborador_id, arquivo_origem, nome_arquivo, tamanho_bytes, hash_sha256,
                                   storage_path, situacao, tipo, motivo)
         values ($1, 'x', 'exame.pdf', 10, $2, $3, 'pendente', 'aso', 'data_sugerida_ocr') returning id`,
        [colab, `hash-tipo-exame-${matricula}-${++n}`, `t/conf-${n}.pdf`])).rows[0].id;

      const arqRt = await arquivo();
      const rt = await como(qsms, `select public.fn_confirmar_aso_conferencia($1, $2::date, 'apto', null, false, 'retorno') as id`,
        [arqRt, await dia(-5)]);
      confere(!rt.erro, "operador confirma o arquivo como retorno", rt.erro);
      const { rows: [e] } = await client.query(`select tipo_exame from eventos_requisito where id = $1`, [rt.rows?.[0]?.id]);
      confere(e?.tipo_exame === "retorno", "o evento fica como retorno", JSON.stringify(e));
      const aberto = await vencItem(colab, aso);
      confere(aberto?.etapa === "previsto" && aberto.v === (await dia(165)),
        "o item do periódico segue aberto e com o mesmo vencimento", JSON.stringify(aberto));

      // Mais antigo que o retorno, mas mais novo que o último periódico: se o retorno
      // contasse como "último apto", esta conferência não concluiria o item.
      const arqPer = await arquivo();
      const per = await como(qsms, `select public.fn_confirmar_aso_conferencia($1, $2::date, 'apto') as id`,
        [arqPer, await dia(-4)]);
      confere(!per.erro, "operador confirma o periódico", per.erro);
      const { rows: [i] } = await client.query(`select etapa from itens_pendencia where id = $1`, [item]);
      confere(i.etapa === "concluido", "o periódico conclui o item (a data do retorno não conta como último apto)", JSON.stringify(i));
      const s = await status(colab, aso);
      confere(s.v === (await mais(await dia(-4), aso.meses)), "vencimento passa a vir do periódico novo", JSON.stringify(s));

      const arqRuim = await arquivo();
      const ruim = await como(qsms, `select public.fn_confirmar_aso_conferencia($1, $2::date, 'apto', null, false, 'outro') as id`,
        [arqRuim, await dia(-3)]);
      confere(/Tipo de exame inválido/.test(ruim.erro ?? ""), "tipo inválido é recusado", ruim.erro);
    }

    console.log("\nCorrigir o tipo de um exame já registrado (fn_definir_tipo_exame)");
    {
      const colab = await colaborador();
      await exame(colab, aso, await dia(-200));
      const novo = await exame(colab, aso, await dia(-10));
      await itemAberto(colab, aso, await mais(await dia(-10), aso.meses));

      const r = await como(qsms, `select public.fn_definir_tipo_exame($1, 'retorno')`, [novo]);
      confere(!r.erro, "operador troca para retorno", r.erro);
      const s = await status(colab, aso);
      confere(s.v === (await mais(await dia(-200), aso.meses)), "o vencimento volta para o periódico anterior", JSON.stringify(s));
      confere((await vencItem(colab, aso)).v === s.v, "o item aberto acompanha o vencimento");
      const { rows: aud } = await client.query(
        `select campo, valor_anterior, valor_novo from auditoria_colaborador
          where colaborador_id = $1 and acao = 'alterou'`, [colab]);
      confere(aud.length === 1 && /tipo do exame/.test(aud[0].campo) && aud[0].valor_novo === "retorno ao trabalho",
        "fica na trilha", JSON.stringify(aud));

      const igual = await como(qsms, `select public.fn_definir_tipo_exame($1, 'retorno')`, [novo]);
      const { rows: aud2 } = await client.query(
        `select 1 from auditoria_colaborador where colaborador_id = $1 and acao = 'alterou'`, [colab]);
      confere(!igual.erro && aud2.length === 1, "repetir o mesmo tipo não grava de novo");

      const volta = await como(qsms, `select public.fn_definir_tipo_exame($1, 'periodico')`, [novo]);
      confere(!volta.erro, "volta para periódico", volta.erro);
      confere((await status(colab, aso)).v === (await mais(await dia(-10), aso.meses)), "o vencimento acompanha de volta");

      const ruim = await como(qsms, `select public.fn_definir_tipo_exame($1, 'xyz')`, [novo]);
      confere(/Tipo de exame inválido/.test(ruim.erro ?? ""), "tipo inválido é recusado", ruim.erro);

      const inexistente = await como(qsms, `select public.fn_definir_tipo_exame(gen_random_uuid(), 'retorno')`);
      confere(/não encontrado/.test(inexistente.erro ?? ""), "exame inexistente dá erro", inexistente.erro);

      const barrado = await como(semPerfil, `select public.fn_definir_tipo_exame($1, 'retorno')`, [novo]);
      confere(barrado.codigo === "42501", "quem não é operador é recusado", JSON.stringify(barrado));
    }

    console.log("\nPermissões");
    {
      const { rows } = await client.query(
        `select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon,
                has_function_privilege('authenticated', p.oid, 'execute') as auth
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public'
            and p.proname in ('fn_definir_tipo_exame', 'fn_registrar_aso_retroativo', 'fn_confirmar_aso_conferencia', 'fn_lancar_exame_conferido')`);
      for (const r of rows) {
        const esperado = r.proname !== "fn_lancar_exame_conferido";
        confere(r.anon === false && r.auth === esperado,
          `${r.proname}: anon não executa; authenticated ${esperado ? "executa" : "não executa (interna)"}`, JSON.stringify(r));
      }
      confere(rows.length === 4, "uma só assinatura de cada função (a antiga saiu)", `achou ${rows.length}`);
    }
  } finally {
    await client.query("rollback");
  }

  confere((await residuo()) === 0, "nada ficou no banco");
  if (carregou) {
    const { rows } = await client.query(APLICADA);
    confere(rows[0].aplicada === false, "a 0033 não ficou no banco");
  }
}

main()
  .then(async () => {
    await client.end();
    console.log(`\n${passou} passaram, ${falhou} falharam`);
    process.exit(falhou ? 1 : 0);
  })
  .catch(async (e) => {
    console.error("\nErro:", e.message);
    await client.query("rollback").catch(() => {});
    await client.end().catch(() => {});
    process.exit(1);
  });
