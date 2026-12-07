// Teste da conferência das datas do Radar (migration 0030).
//
//   npm run teste:conferencia-radar
//
// Só existe o banco de produção: tudo roda dentro de UMA transação que termina em
// rollback. aplicarSePendente carrega a 0030 na própria transação enquanto o banco
// não a tiver. Dados de teste: matrículas 999701 a 999720 e o e-mail
// radar-supervisor@exemplo.invalido.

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

const MATRICULAS = Array.from({ length: 20 }, (_, i) => 999701 + i);
const EMAIL = "radar-supervisor@exemplo.invalido";

const APLICADA = `select exists(select 1 from information_schema.columns
  where table_schema = 'public' and table_name = 'aso_arquivos' and column_name = 'evento_conferido_id') as aplicada`;

async function residuo() {
  const { rows } = await client.query(
    `select (select count(*) from colaboradores where matricula = any($1))::int
          + (select count(*) from auth.users where email = $2)::int as n`,
    [MATRICULAS, EMAIL]
  );
  return rows[0].n;
}

let sp = 0;
/** Roda `fn` como o operador de teste, num savepoint sempre desfeito. */
async function sessao(uid, fn) {
  const nome = `sp_${++sp}`;
  await client.query(`savepoint ${nome}`);
  try {
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: uid, role: "authenticated" }),
    ]);
    await client.query("set local role authenticated");
    await fn();
  } catch (e) {
    confere(false, "sem erro no cenário", e.message);
  } finally {
    await client.query(`rollback to savepoint ${nome}`);
  }
}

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

async function main() {
  await client.connect();
  console.log("Teste da conferência das datas do Radar (0030)\n");
  if (await residuo()) throw new Error("há resíduo de teste antes de começar");

  let carregou = false;
  await client.query("begin");
  try {
    carregou = await aplicarSePendente(client, "0030_conferencia_radar.sql", APLICADA);
    console.log(carregou ? "0030 carregada dentro da transação (será desfeita).\n" : "0030 já está aplicada.\n");

    const { rows: [aso] } = await client.query(
      `select id, periodicidade_meses as meses from tipos_requisito where nome = 'ASO Periódico'`);
    const { rows: [u] } = await client.query(
      `insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
       values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $1, now(), now())
       returning id`, [EMAIL]);
    await client.query(`insert into perfis (id, email, nome, papel) values ($1, $2, 'TESTE RADAR', 'supervisor')`, [u.id, EMAIL]);

    const { rows: [d] } = await client.query(
      `select (public.hoje() - 30)::text as radar, (public.hoje() - 395)::text as certa`);
    const maisMeses = async (data) => (await client.query(
      `select (($1::date + ($2 || ' months')::interval)::date)::text as v`, [data, aso.meses])).rows[0].v;

    let matricula = 999700;
    /** Colaborador com um ASO no Radar, um item aberto e a linha de conferência dele. */
    const cenario = async ({ realizado = null, geset = false } = {}) => {
      const { rows: [c] } = await client.query(
        `insert into colaboradores (matricula, nome, cargo, situacao, ativo)
         values ($1, 'TESTE RADAR', 'Cargo Teste', 'trabalhando', true) returning id`, [++matricula]);
      const { rows: [ev] } = await client.query(
        `insert into eventos_requisito (colaborador_id, tipo_requisito_id, data_documento, data_realizado,
                                        resultado, documento_url, geset_lancado_em)
         values ($1, $2, $3, $4, 'apto', 'x/doc.pdf', $5) returning id`,
        [c.id, aso.id, d.radar, realizado, geset ? new Date() : null]);
      await client.query(
        `insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa)
         values ($1, $2, public.hoje() + 300, 'previsto')`, [c.id, aso.id]);
      const { rows: [arq] } = await client.query(
        `insert into aso_arquivos (colaborador_id, arquivo_origem, nome_arquivo, tamanho_bytes, hash_sha256,
                                   storage_path, situacao, tipo, motivo, evento_conferido_id)
         values ($1, 'x', 'exame.pdf', 10, $2, 'x/doc.pdf', 'pendente', 'aso', 'radar_diverge', $3) returning id`,
        [c.id, `hash-radar-${matricula}`, ev.id]);
      return { colab: c.id, evento: ev.id, arquivo: arq.id };
    };

    const eventos = async (colab) => (await client.query(
      `select id, data_documento::text as doc, data_realizado::text as real, geset_lancado_em as geset
         from eventos_requisito where colaborador_id = $1`, [colab])).rows;
    const vencimento = async (colab) => (await client.query(
      `select data_vencimento::text as v from itens_pendencia where colaborador_id = $1`, [colab])).rows[0].v;
    const linha = async (id) => (await client.query(
      `select situacao, evento_id from aso_arquivos where id = $1`, [id])).rows[0];
    const trilha = async (colab) => (await client.query(
      `select campo, valor_anterior, valor_novo from auditoria_colaborador
        where colaborador_id = $1 and campo like 'data do documento%'`, [colab])).rows;
    const confirmar = (arq, data, extra = "") =>
      client.query(`select public.fn_confirmar_aso_conferencia($1, $2::date, 'apto'${extra})`, [arq, data]);

    console.log("Data diferente da do Radar");
    {
      const c = await cenario();
      await sessao(u.id, async () => {
        await confirmar(c.arquivo, d.certa);
        const ev = await eventos(c.colab);
        confere(ev.length === 1 && ev[0].id === c.evento && ev[0].doc === d.certa && ev[0].real === null,
          "corrige o exame do Radar, sem criar outro", JSON.stringify(ev));
        confere((await vencimento(c.colab)) === (await maisMeses(d.certa)), "o item aberto passa a vencer pela data certa");
        const l = await linha(c.arquivo);
        confere(l.situacao === "resolvido" && l.evento_id === c.evento, "a linha sai da fila", JSON.stringify(l));
        const t = await trilha(c.colab);
        confere(t.length === 1 && t[0].valor_anterior === d.radar && t[0].valor_novo === d.certa,
          "a trilha guarda a data antiga e a nova", JSON.stringify(t));
      });
    }

    console.log("\nMesma data do Radar");
    {
      const c = await cenario({ geset: true });
      await sessao(u.id, async () => {
        const antes = await vencimento(c.colab);
        await confirmar(c.arquivo, d.radar);
        const [ev] = await eventos(c.colab);
        confere(ev.doc === d.radar && ev.geset !== null && (await vencimento(c.colab)) === antes && (await trilha(c.colab)).length === 0,
          "não muda exame, GESET, vencimento nem trilha", JSON.stringify(ev));
        confere((await linha(c.arquivo)).situacao === "resolvido", "a linha sai da fila");
      });
    }

    console.log("\nExame com data de realização e lançado no GESET");
    {
      const c = await cenario({ geset: true });
      await client.query(`update eventos_requisito set data_realizado = $2 where id = $1`, [c.evento, d.radar]);
      await sessao(u.id, async () => {
        await confirmar(c.arquivo, d.certa);
        const [ev] = await eventos(c.colab);
        confere(ev.doc === d.certa && ev.real === d.certa, "corrige as duas datas", JSON.stringify(ev));
        confere(ev.geset === null, "volta para a fila do GESET", JSON.stringify(ev));
      });
    }

    console.log("\nRecusas");
    for (const [descricao, extra] of [
      ["trocar o tipo é recusado", ", 'avp'"],
      ["marcar a AVP junto é recusado", ", 'aso', true"],
    ]) {
      const c = await cenario();
      await sessao(u.id, async () => {
        const e = await tentar(`select public.fn_confirmar_aso_conferencia($1, $2::date, 'apto'${extra})`, [c.arquivo, d.certa]);
        confere(e?.codigo === "23514" && (await eventos(c.colab))[0].doc === d.radar, descricao, JSON.stringify(e));
      });
    }
    await sessao(u.id, async () => {
      const e = await tentar(`select public.fn_corrigir_data_conferida(gen_random_uuid(), public.hoje())`);
      confere(e?.codigo === "42501", "a função interna não é chamável pelo app", JSON.stringify(e));
    });

    console.log("\nLinha comum da conferência");
    {
      const c = await cenario();
      await client.query(`update aso_arquivos set evento_conferido_id = null where id = $1`, [c.arquivo]);
      await sessao(u.id, async () => {
        await confirmar(c.arquivo, d.certa);
        confere((await eventos(c.colab)).length === 2, "continua registrando um exame novo");
      });
    }
  } finally {
    await client.query("rollback");
  }

  confere((await residuo()) === 0, "nenhum dado de teste ficou no banco");
  if (carregou) {
    const { rows } = await client.query(APLICADA);
    confere(rows[0].aplicada === false, "a 0030 não ficou no banco depois do rollback");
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
