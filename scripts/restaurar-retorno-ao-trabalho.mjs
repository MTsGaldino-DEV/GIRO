// Desfaz a correção de scripts/corrigir-retorno-ao-trabalho.mjs.
//
//   node scripts/restaurar-retorno-ao-trabalho.mjs            (simula: nada é gravado)
//   node scripts/restaurar-retorno-ao-trabalho.mjs --gravar
//
// Decisão de Matheus (09/12/2026): o ASO de retorno ao trabalho que contempla todos
// os requisitos para voltar a exercer a função VALE como periódico (e a AVP também).
// A correção feita de manhã tirou esses exames do ciclo em 8 colaboradores; este
// script os devolve.
//
// De onde vem cada coisa:
//   - o id, o tipo e a data de cada evento removido: trilha `auditoria_colaborador`
//     (origem "Correção: retorno ao trabalho…", acao 'removeu');
//   - o caminho do PDF original (continua no bucket `asos`): data/correcao-retorno-
//     ao-trabalho.csv, gravado pela correção.
//
// O que faz por evento removido:
//   1. recria o evento com o MESMO id, resultado 'apto', o PDF original e uma
//      observação de restauração; pula se já existir exame do mesmo tipo e data;
//   2. `geset_lancado_em`: eventos vindos da importação de 04/11 (arquivo
//      "…-importado-…") voltam com 13/11/2026, a data em que o lote inteiro foi dado
//      como lançado; os de conferência manual voltam sem data (como os demais);
//   3. apaga da aba Documentos a cópia "(retorno ao trabalho)" que a correção criou
//      (o PDF agora é o do próprio exame) e, ao gravar, o objeto no bucket `documentos`;
//   4. audita.
// Depois, por colaborador e requisito:
//   5. o item aberto volta a apontar para o vencimento que a view calcula;
//   6. item que a CORREÇÃO abriu (criado em 09/12, ainda em "Definir data", sem nenhuma
//      ação de ninguém) e que agora vence daqui a mais de 90 dias é cancelado, com
//      motivo. Item mexido por alguém (agendado, QSMS…) só é realinhado e fica no
//      relatório para conferência.
//
// Os exames periódicos antigos que a correção lançou NÃO saem: são exames de verdade
// e continuam no histórico, só que mais antigos que o retorno.
//
// Simulação: tudo roda numa transação desfeita e imprime antes/depois do semáforo.
// Idempotente: evento que já existe é pulado.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { carregarEnv } from "./lib/env.mjs";
import { criarClienteAdmin } from "./lib/supabase.mjs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
carregarEnv(raiz);

const gravar = process.argv.includes("--gravar");
const ORIGEM_CORRECAO = "Correção: retorno ao trabalho não reinicia o periódico (09/12/2026)";
const ORIGEM = "Restauração: retorno ao trabalho vale como periódico (09/12/2026)";
const GESET_LOTE_IMPORTADO = "2026-11-13";
const MATRICULAS = [23555, 23837, 23819, 23695, 26294, 34707, 23914, 20022];

const br = (iso) => iso.split("-").reverse().join("/");
const iso = (dmy) => dmy.split("/").reverse().join("-");

/** Lê o CSV da correção (matricula;acao;requisito;data;detalhe, tudo entre aspas). */
function lerCsv() {
  const arquivo = path.join(raiz, "data", "correcao-retorno-ao-trabalho.csv");
  if (!fs.existsSync(arquivo)) throw new Error(`Relatório da correção não encontrado: ${arquivo}`);
  const [, ...linhas] = fs.readFileSync(arquivo, "utf-8").split(/\r?\n/).filter(Boolean);
  return linhas.map((l) => l.split(";").map((c) => c.replace(/^"|"$/g, "").replace(/""/g, '"')))
    .map(([mat, acao, requisito, data, detalhe]) => ({ mat: Number(mat), acao, requisito, data, detalhe }));
}

async function situacao(db, colabId) {
  const { rows } = await db.query(
    `select t.nome as requisito, s.data_vencimento::text as vencimento, s.dias_restantes, s.status
       from vw_status_colaborador s join tipos_requisito t on t.id = s.tipo_requisito_id
      where s.colaborador_id = $1 order by t.nome`, [colabId]);
  return rows.map((r) => `${r.requisito.startsWith("ASO") ? "ASO" : "AVP"} ${r.vencimento ? br(r.vencimento) : "—"} (${r.status}${r.dias_restantes != null ? `, ${r.dias_restantes}d` : ""})`).join(" | ") || "sem registro";
}

async function main() {
  const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  const supabase = criarClienteAdmin();
  const csv = lerCsv().filter((l) => l.acao === "removido");
  const tipos = Object.fromEntries((await db.query("select id, nome from tipos_requisito")).rows.map((r) => [r.nome, r.id]));
  console.log(gravar ? "GRAVANDO\n" : "SIMULAÇÃO (nada é gravado)\n");

  try {
    for (const mat of MATRICULAS) {
      const { rows: [colab] } = await db.query("select id, nome from colaboradores where matricula = $1", [mat]);
      if (!colab) { console.log(`${mat}: colaborador não encontrado`); continue; }
      console.log(`## ${mat} ${colab.nome}`);
      console.log(`   antes : ${await situacao(db, colab.id)}`);

      const { rows: removidos } = await db.query(
        `select entidade_id as id, campo as requisito, valor_anterior as data
           from auditoria_colaborador
          where colaborador_id = $1 and origem = $2 and acao = 'removeu' and entidade = 'documento'
          order by criado_em`, [colab.id, ORIGEM_CORRECAO]);
      const apagarDoStorage = [];
      await db.query("begin");
      try {
        const reqsTocados = new Set();
        for (const r of removidos) {
          const sigla = r.requisito.startsWith("ASO") ? "ASO" : "AVP";
          const data = iso(r.data);
          const tipoId = tipos[r.requisito];
          const linha = csv.find((l) => l.mat === mat && l.requisito === sigla && l.data === data);
          if (!linha?.detalhe) throw new Error(`${mat}: caminho do PDF de ${sigla} ${r.data} não está no relatório da correção`);

          const { rows: ja } = await db.query(
            `select id from eventos_requisito where colaborador_id = $1 and tipo_requisito_id = $2
                and (id = $3 or data_documento = $4)`, [colab.id, tipoId, r.id, data]);
          if (ja.length) { console.log(`   ${sigla} de ${r.data}: já existe, pulado`); reqsTocados.add(tipoId); continue; }

          const { error: errArq } = await supabase.storage.from("asos").download(linha.detalhe);
          if (errArq) throw new Error(`${mat}: PDF original não está no bucket (${linha.detalhe}): ${errArq.message}`);

          const importado = /-importado-/.test(linha.detalhe);
          await db.query(
            `insert into eventos_requisito
               (id, colaborador_id, tipo_requisito_id, data_documento, resultado, estimado, observacoes, documento_url, geset_lancado_em)
             values ($1, $2, $3, $4, 'apto', false, $5, $6, $7)`,
            [r.id, colab.id, tipoId, data,
             `Restaurado em 09/12/2026: exame de retorno ao trabalho, válido como periódico (decisão de Matheus).`,
             linha.detalhe, importado ? `${GESET_LOTE_IMPORTADO}T12:00:00-03:00` : null]);
          await db.query(
            `insert into auditoria_colaborador (colaborador_id, acao, entidade, entidade_id, campo, valor_novo, origem)
             values ($1, 'anexou', 'documento', $2, $3, $4, $5)`, [colab.id, r.id, r.requisito, r.data, ORIGEM]);

          // A cópia que a correção deixou na aba Documentos vira duplicata do exame.
          const { rows: docs } = await db.query(
            `delete from documentos_colaborador
              where colaborador_id = $1 and storage_path like $2 returning storage_path`,
            [colab.id, `%/retorno-%-${r.id}.%`]);
          for (const d of docs) apagarDoStorage.push(d.storage_path);

          console.log(`   ${sigla} de ${r.data}: restaurado${importado ? " (GESET: lote de 13/11)" : ""}${docs.length ? ", cópia em Documentos removida" : ""}`);
          reqsTocados.add(tipoId);
        }

        for (const tipoId of reqsTocados) {
          // Item aberto: segue o vencimento que a view calcula.
          await db.query(
            `update itens_pendencia i
                set data_vencimento = coalesce(s.data_vencimento, public.hoje())
               from vw_status_colaborador s
              where s.colaborador_id = i.colaborador_id and s.tipo_requisito_id = i.tipo_requisito_id
                and i.colaborador_id = $1 and i.tipo_requisito_id = $2
                and i.etapa not in ('concluido', 'cancelado')`, [colab.id, tipoId]);

          const { rows: itens } = await db.query(
            `select i.id, i.etapa, i.data_vencimento::text as venc, i.criado_em::date::text as criado,
                    (select count(*) from historico_item h where h.item_id = i.id)::int as hist
               from itens_pendencia i
              where i.colaborador_id = $1 and i.tipo_requisito_id = $2 and i.etapa not in ('concluido', 'cancelado')`,
            [colab.id, tipoId]);
          const { rows: [hoje] } = await db.query("select public.hoje()::text as h, (public.hoje() + 90)::text as limite");
          for (const it of itens) {
            const nome = Object.entries(tipos).find(([, id]) => id === tipoId)[0].startsWith("ASO") ? "ASO" : "AVP";
            const longe = it.venc > hoje.limite;
            // Aberto pela correção: criado hoje, ainda em previsto, só com a linha de criação no histórico.
            const sozinho = it.etapa === "previsto" && it.criado === hoje.h && it.hist <= 1;
            if (longe && sozinho) {
              await db.query(`select set_config('giro.observacao', $1, true)`,
                ["Item aberto pela correção de 09/12/2026 e desfeito: o retorno ao trabalho voltou a valer como periódico."]);
              await db.query(`update itens_pendencia set etapa = 'cancelado' where id = $1`, [it.id]);
              console.log(`   item de ${nome} (vence ${br(it.venc)}): cancelado, não é mais devido`);
            } else if (longe) {
              console.log(`   ATENÇÃO item de ${nome} em ${it.etapa} agora vence ${br(it.venc)} (> 90 dias): conferir com quem tratou`);
            }
          }
        }

        console.log(`   depois: ${await situacao(db, colab.id)}`);

        if (gravar) {
          await db.query("commit");
          // Depois do commit: se a remoção falhar, sobra um arquivo solto no bucket, nunca um exame sem PDF.
          if (apagarDoStorage.length) {
            const { error } = await supabase.storage.from("documentos").remove(apagarDoStorage);
            if (error) console.log(`   AVISO: cópias de Documentos não removidas do bucket (${error.message}): ${apagarDoStorage.join(", ")}`);
          }
        } else {
          await db.query("rollback");
        }
      } catch (err) {
        await db.query("rollback").catch(() => {});
        throw err;
      }
      console.log("");
    }
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
