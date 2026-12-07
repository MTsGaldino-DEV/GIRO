// Teste da conferência de exames com AVP (migration 0029).
//
//   npm run teste:avp
//
// Spec: docs/superpowers/specs/2026-12-07-avp-na-conferencia-design.md
//
// Só existe o banco de produção: tudo roda dentro de UMA transação que termina em
// rollback. aplicarSePendente carrega a 0029 na própria transação enquanto o banco
// não a tiver. Dados de teste: matrículas 999601 a 999620 e e-mails
// avp-*@exemplo.invalido. A limpeza no `finally` é uma segunda garantia.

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

const MATRICULAS = Array.from({ length: 20 }, (_, i) => 999601 + i);
const EMAILS = ["avp-supervisor@exemplo.invalido"];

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
    `select (select count(*) from colaboradores where matricula = any($1))::int as colaboradores,
            (select count(*) from perfis where email = any($2))::int as perfis,
            (select count(*) from auth.users where email = any($2))::int as usuarios`,
    [MATRICULAS, EMAILS]
  );
  return rows[0];
}

const TEM_TIPO = `select exists(select 1 from information_schema.columns
  where table_schema = 'public' and table_name = 'aso_arquivos' and column_name = 'tipo') as aplicada`;

async function main() {
  await client.connect();
  console.log("Teste da conferência de exames com AVP (0029)\n");

  const antes = await residuo();
  if (Object.values(antes).some((n) => n > 0)) throw new Error(`há resíduo de teste antes de começar: ${JSON.stringify(antes)}`);

  let carregou = false;
  await client.query("begin");
  try {
    carregou = await aplicarSePendente(client, "0029_avp_conferencia.sql", TEM_TIPO);
    console.log(carregou ? "0029 carregada dentro da transação (será desfeita no rollback).\n" : "0029 já está aplicada no banco.\n");

    const { rows: tipos } = await client.query(
      `select id, nome, periodicidade_meses as meses from tipos_requisito
        where nome in ('ASO Periódico', 'Avaliação Psicossocial (AVP)')`
    );
    const aso = tipos.find((t) => t.nome === "ASO Periódico");
    const avp = tipos.find((t) => t.nome === "Avaliação Psicossocial (AVP)");
    if (!aso || !avp) throw new Error("tipos ASO/AVP não encontrados");

    const { rows: [u] } = await client.query(
      `insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
       values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated',
               'authenticated', $1, now(), now()) returning id`,
      [EMAILS[0]]
    );
    await client.query(`insert into perfis (id, email, nome, papel) values ($1, $2, 'TESTE AVP', 'supervisor')`, [u.id, EMAILS[0]]);

    const { rows: [datas] } = await client.query(
      `select (public.hoje() - 1)::text as ontem, (public.hoje() - 400)::text as antiga,
              (public.hoje() - 10)::text as recente`
    );
    const maisMeses = async (d, m) => (await client.query(
      `select (($1::date + ($2 || ' months')::interval)::date)::text as v`, [d, m])).rows[0].v;

    let matricula = 999600;
    const colab = async (exigeAvp = true) => {
      const { rows } = await client.query(
        `insert into colaboradores (matricula, nome, cargo, situacao, ativo)
         values ($1, 'TESTE AVP', 'Cargo Teste', 'trabalhando', true) returning id`,
        [++matricula]
      );
      await client.query(`update colaboradores set exige_avp = $2 where id = $1`, [rows[0].id, exigeAvp]);
      return rows[0].id;
    };
    const item = async (colabId, tipo) => (await client.query(
      `insert into itens_pendencia (colaborador_id, tipo_requisito_id, data_vencimento, etapa)
       values ($1, $2, public.hoje() + 30, 'agendado') returning id`,
      [colabId, tipo.id]
    )).rows[0].id;
    const arquivo = async (colabId, tipoExame) => {
      const hash = `hash-avp-${++sp}`;
      const { rows } = await client.query(
        `insert into aso_arquivos (colaborador_id, arquivo_origem, nome_arquivo, tamanho_bytes,
                                   hash_sha256, storage_path, situacao, tipo)
         values ($1, 'Teste/exame.pdf', 'exame.pdf', 10, $2, $3, 'pendente', $4) returning id`,
        [colabId, hash, `${colabId}/conferencia/${hash}.pdf`, tipoExame]
      );
      return rows[0].id;
    };
    const eventos = async (colabId, tipo) => (await client.query(
      `select id, data_documento::text as d, resultado, documento_url, observacoes
         from eventos_requisito where colaborador_id = $1 and tipo_requisito_id = $2 order by data_documento`,
      [colabId, tipo.id])).rows;
    const itens = async (colabId, tipo) => (await client.query(
      `select id, etapa, evento_id, data_vencimento::text as venc from itens_pendencia
        where colaborador_id = $1 and tipo_requisito_id = $2 order by criado_em, id`,
      [colabId, tipo.id])).rows;
    const linha = async (id) => (await client.query(
      `select situacao, tipo, evento_id from aso_arquivos where id = $1`, [id])).rows[0];
    const CONFIRMAR = `select public.fn_confirmar_aso_conferencia(
      p_arquivo_id => $1, p_data_documento => $2::date, p_resultado => $3, p_tipo => $4, p_tambem_avp => $5)`;
    const confirmar = (arq, data, { resultado = "apto", tipo = null, tambemAvp = false } = {}) =>
      client.query(CONFIRMAR, [arq, data, resultado, tipo, tambemAvp]);

    // ---- AVP pela chamada antiga -------------------------------------------
    console.log("AVP pela chamada antiga (3 argumentos)");
    {
      const c = await colab();
      const asoItem = await item(c, aso);
      const avpItem = await item(c, avp);
      const arq = await arquivo(c, "avp");
      await sessao(u.id, async () => {
        await client.query(`select public.fn_confirmar_aso_conferencia($1, $2::date, 'apto')`, [arq, datas.ontem]);
        const ev = await eventos(c, avp);
        confere(ev.length === 1 && ev[0].d === datas.ontem && ev[0].observacoes === "Conferência manual de AVP.",
          "grava o evento de AVP", JSON.stringify(ev));
        const lista = await itens(c, avp);
        const fechado = lista.find((x) => x.id === avpItem);
        const proximo = lista.find((x) => x.id !== avpItem);
        confere(fechado?.etapa === "concluido" && fechado.evento_id === ev[0]?.id, "conclui o item de AVP", JSON.stringify(fechado));
        confere(avp.meses === 24 && proximo?.etapa === "previsto" && proximo.venc === (await maisMeses(datas.ontem, 24)),
          "próximo ciclo da AVP em previsto com data + 24 meses", JSON.stringify(proximo));
        const doAso = await itens(c, aso);
        confere(doAso.length === 1 && doAso[0].id === asoItem && doAso[0].etapa === "agendado" && (await eventos(c, aso)).length === 0,
          "o ASO não é tocado", JSON.stringify(doAso));
      });
    }

    // ---- caixa marcada -------------------------------------------------------
    console.log("\nCaixa marcada no ASO");
    {
      const c = await colab();
      const asoItem = await item(c, aso);
      const avpItem = await item(c, avp);
      const arq = await arquivo(c, "aso");
      await sessao(u.id, async () => {
        await confirmar(arq, datas.ontem, { resultado: "apto_com_restricao", tambemAvp: true });
        const [ea] = await eventos(c, aso);
        const [ev] = await eventos(c, avp);
        confere(ea && ev && ea.documento_url === ev.documento_url && ev.documento_url.includes("/conferencia/"),
          "dois eventos com o mesmo documento", JSON.stringify({ ea, ev }));
        confere(ea?.resultado === "apto_com_restricao" && ev?.resultado === "apto" &&
          ev.observacoes === "Av. Psicológica registrada no ASO (conferência manual).",
          "a AVP entra como apta, com a observação do ASO", JSON.stringify(ev));
        confere((await itens(c, aso)).find((x) => x.id === asoItem)?.etapa === "concluido" &&
          (await itens(c, avp)).find((x) => x.id === avpItem)?.etapa === "concluido", "conclui os dois itens");
        const l = await linha(arq);
        confere(l.situacao === "resolvido" && l.evento_id === ea?.id, "arquivo resolvido com o evento do ASO", JSON.stringify(l));
      });
    }
    {
      const c = await colab();
      const arq = await arquivo(c, "avp");
      await sessao(u.id, async () => {
        await confirmar(arq, datas.ontem, { tipo: "aso", tambemAvp: true });
        confere((await eventos(c, aso)).length === 1 && (await eventos(c, avp)).length === 1 && (await linha(arq)).tipo === "aso",
          "arquivo com nome de AVP trocado para ASO grava os dois e muda o tipo");
      });
    }
    {
      const c = await colab();
      const daAvp = await arquivo(c, "avp");
      const doAso = await arquivo(c, "aso");
      await sessao(u.id, async () => {
        await confirmar(daAvp, datas.ontem);
        await confirmar(doAso, datas.ontem, { tambemAvp: true });
        confere((await eventos(c, avp)).length === 1, "AVP da mesma data não é duplicada");
      });
    }
    {
      const c = await colab();
      const nova = await arquivo(c, "avp");
      const doAso = await arquivo(c, "aso");
      await sessao(u.id, async () => {
        await confirmar(nova, datas.recente);
        // item aberto depois da AVP recente (o app não insere item: volta ao dono do banco)
        await client.query("reset role");
        await item(c, avp);
        await client.query("set local role authenticated");
        const base = JSON.stringify(await itens(c, avp));
        await confirmar(doAso, datas.antiga, { tambemAvp: true });
        confere((await eventos(c, avp)).length === 2, "ASO antigo com a caixa grava o histórico da AVP");
        const depoisItens = JSON.stringify(await itens(c, avp));
        confere(depoisItens === base, "sem concluir item nem recuar vencimento", depoisItens);
      });
    }

    // ---- recusas -------------------------------------------------------------
    console.log("\nRecusas");
    const recusa = async (descricao, exigeAvp, opcoes) => {
      const c = await colab(exigeAvp);
      const arq = await arquivo(c, "aso");
      await sessao(u.id, async () => {
        const e = await tentar(CONFIRMAR, [arq, datas.ontem, opcoes.resultado ?? "apto", opcoes.tipo ?? null, opcoes.tambemAvp ?? false]);
        const nada = (await eventos(c, aso)).length === 0 && (await eventos(c, avp)).length === 0;
        confere(e?.codigo === "23514" && nada && (await linha(arq)).situacao === "pendente", descricao, JSON.stringify(e));
      });
    };
    await recusa("caixa com inapto é recusada", true, { resultado: "inapto", tambemAvp: true });
    await recusa("caixa com tipo AVP é recusada", true, { tipo: "avp", tambemAvp: true });
    await recusa("caixa para quem não exige AVP é recusada", false, { tambemAvp: true });
    await recusa("tipo desconhecido é recusado", true, { tipo: "xyz" });
    await sessao(u.id, async () => {
      const e = await tentar(`select public.fn_lancar_exame_conferido(null::public.aso_arquivos, 'ASO Periódico', public.hoje(), 'apto', 'x')`);
      confere(e?.codigo === "42501", "a função interna não é chamável pelo app", JSON.stringify(e));
    });
  } finally {
    await client.query("rollback");
    await limpar();
  }

  const depois = await residuo();
  confere(Object.values(depois).every((n) => n === 0), "nenhum dado de teste ficou no banco", JSON.stringify(depois));
  if (carregou) {
    const { rows } = await client.query(TEM_TIPO);
    confere(rows[0].aplicada === false, "a 0029 não ficou no banco depois do rollback");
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
