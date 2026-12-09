// Corrige os exames de RETORNO AO TRABALHO que entraram como se fossem o periódico.
//
//   node scripts/corrigir-retorno-ao-trabalho.mjs            (simula: nada é gravado)
//   node scripts/corrigir-retorno-ao-trabalho.mjs --gravar
//
// Regra de Matheus (09/12/2026): quem faz o ASO de retorno ao trabalho (afastou-se e
// voltou) ainda precisa fazer o ASO periódico, e o mesmo vale para a avaliação
// psicológica. O retorno NÃO reinicia o relógio do periódico (12 meses no ASO, 24 na AVP).
//
// O que cada caso faz (tabela CASOS, conferida documento por documento em 09/12/2026):
//   1. o evento de retorno sai do ciclo (mesmo caminho da função fn_excluir_exame:
//      solta a conferência, apaga o evento, grava a trilha);
//   2. o PDF do retorno não se perde: vai para o bucket `documentos` e para a aba
//      Documentos do colaborador, com o tipo "… (retorno ao trabalho)";
//   3. entra o último periódico de verdade, com o PDF, no mesmo formato da importação;
//   4. o item aberto (se houver) volta a apontar para o vencimento que a view calcula.
// Termina chamando fn_gerar_itens_pendentes(), a mesma do cron diário.
//
// Simulação: tudo roda dentro de uma transação que é desfeita no fim (sem envio de
// arquivo) e imprime o antes e o depois do semáforo de cada pessoa.
// Idempotente: evento de retorno que não existe mais e periódico que já existe são pulados.
//
// Os eventos novos ficam SEM `geset_lancado_em`: ninguém confirmou que o exame antigo foi
// lançado no GESET, então eles aparecem na fila "Falta lançar no GESET" para conferência.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { carregarEnv } from "./lib/env.mjs";
import { criarClienteAdmin } from "./lib/supabase.mjs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
carregarEnv(raiz);

// OBSOLETO desde a tarde de 09/12/2026: Matheus decidiu que o ASO de retorno ao trabalho
// VALE como periódico. Este script faz o contrário e só roda com --forcar. Para desfazer o
// que ele fez, use scripts/restaurar-retorno-ao-trabalho.mjs.
if (!process.argv.includes("--forcar")) {
  console.error("Script obsoleto (a regra mudou). Use scripts/restaurar-retorno-ao-trabalho.mjs. Para rodar mesmo assim: --forcar.");
  process.exit(1);
}

const gravar = process.argv.includes("--gravar");
const pastaBase = path.join(os.homedir(), "OneDrive - ENGELMIG ENERGIA LTDA", "Área de Trabalho", "Colaboradores");

const ASO = "ASO Periódico";
const AVP = "Avaliação Psicossocial (AVP)";
const ORIGEM = "Correção: retorno ao trabalho não reinicia o periódico (09/12/2026)";
const TIPOS_MIME = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" };

// `remover`: datas dos eventos de retorno (data_documento) a tirar do ciclo.
// `periodico`: último periódico de verdade (data da conclusão do ASO / data do atestado da AVP).
const CASOS = [
  {
    mat: 23555, pasta: "ADAILTON CANDIDO ARAUJO",
    aso: { remover: ["2026-07-30"], periodico: { data: "2026-02-05", arquivo: "ASOS/ASO 2026.pdf" } },
    avp: { remover: ["2026-07-28"], periodico: { data: "2024-02-01", arquivo: "ASOS/AV PSIC 2024.pdf" } },
  },
  {
    mat: 23837, pasta: "BRUNO DOS SANTOS SOARES",
    aso: { remover: ["2026-03-02"], periodico: { data: "2025-11-03", arquivo: "ASOS/ASO 2025.pdf" } },
  },
  {
    mat: 23819, pasta: "GERALDO MARTINS JUNIOR",
    aso: { remover: ["2026-06-01", "2026-09-15"], periodico: { data: "2023-12-01", arquivo: "ASOS/ASO 2023.pdf" } },
    avp: { remover: ["2026-09-15"], periodico: { data: "2023-12-01", arquivo: "ASOS/AV PSIC 2023.pdf" } },
  },
  {
    mat: 23695, pasta: "JUAREZ DO NASCIMENTO ROCHA JUNIOR",
    aso: { remover: ["2026-03-13"], periodico: { data: "2025-04-28", arquivo: "ASOS/ASO 2025.pdf" } },
    avp: { remover: ["2026-03-13"], periodico: { data: "2024-05-08", arquivo: "ASOS/AV PSIC 2024.pdf" } },
  },
  {
    // Já existe o periódico de 25/05/2026 (conferência manual de 07/12); só sai o retorno de 26/05.
    mat: 26294, pasta: "JULIO CESAR OLIVEIRA SANTOS",
    aso: { remover: ["2026-05-26"] },
  },
  {
    // O ASO de 16/06/2025 é admissional: vale como o primeiro exame do ciclo de 12 meses.
    mat: 34707, pasta: "LENO FERREIRA DA SILVA",
    aso: { remover: ["2026-07-15"], periodico: { data: "2025-06-16", arquivo: "ASOS/ASO 2025.png", obs: "ASO admissional, vale como início do ciclo" } },
  },
  {
    mat: 23914, pasta: "LUCIANO MARTINS BRANDAO",
    aso: { remover: ["2026-07-27"], periodico: { data: "2025-01-24", arquivo: "ASOS/ASO 2025.pdf" } },
    avp: { remover: ["2026-07-27"], periodico: { data: "2024-02-07", arquivo: "ASOS/AV PSIC 2024.pdf" } },
  },
  {
    mat: 20022, pasta: "ROMARIO GONCALVES COELHO",
    aso: { remover: ["2026-09-16"], periodico: { data: "2025-11-27", arquivo: "ASOS/ASO 2025.pdf" } },
  },
];

const br = (iso) => iso.split("-").reverse().join("/");
const csv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

async function situacao(db, colabId) {
  const { rows } = await db.query(
    `select t.nome as requisito, s.data_vencimento::text as vencimento, s.dias_restantes, s.status
       from vw_status_colaborador s join tipos_requisito t on t.id = s.tipo_requisito_id
      where s.colaborador_id = $1 order by t.nome`,
    [colabId]
  );
  return rows.map((r) => `${r.requisito.startsWith("ASO") ? "ASO" : "AVP"} ${r.vencimento ? br(r.vencimento) : "—"} (${r.status}${r.dias_restantes != null ? `, ${r.dias_restantes}d` : ""})`).join(" | ") || "sem registro";
}

async function main() {
  const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  const supabase = criarClienteAdmin();
  const relatorio = [];

  const tipos = Object.fromEntries((await db.query("select id, nome from tipos_requisito")).rows.map((r) => [r.nome, r.id]));
  console.log(gravar ? "GRAVANDO\n" : "SIMULAÇÃO (nada é gravado)\n");

  try {
    for (const caso of CASOS) {
      const { rows: [colab] } = await db.query("select id, nome from colaboradores where matricula = $1", [caso.mat]);
      if (!colab) { console.log(`${caso.mat}: colaborador não encontrado`); continue; }
      console.log(`## ${caso.mat} ${colab.nome}`);
      console.log(`   antes : ${await situacao(db, colab.id)}`);

      const arquivosParaEnviar = []; // [{ caminho, bytes, tipo, bucket }]
      const copias = []; // PDFs de retorno a copiar de `asos` para `documentos`
      await db.query("begin");
      try {
        for (const [chave, nomeTipo, rotulo] of [["aso", ASO, "ASO"], ["avp", AVP, "AVP"]]) {
          const parte = caso[chave];
          if (!parte) continue;
          const tipoId = tipos[nomeTipo];

          for (const data of parte.remover ?? []) {
            const { rows: achados } = await db.query(
              `select * from eventos_requisito where colaborador_id = $1 and tipo_requisito_id = $2 and data_documento = $3 for update`,
              [colab.id, tipoId, data]
            );
            if (achados.length === 0) { console.log(`   ${rotulo} de ${br(data)}: já não existe, pulado`); continue; }
            if (achados.length > 1) throw new Error(`${caso.mat}: ${achados.length} eventos de ${rotulo} em ${data}`);
            const ev = achados[0];

            // Guarda o PDF de retorno na aba Documentos antes de o evento sair.
            if (ev.documento_url) {
              const nomeOriginal = /arquivo: (.*)\)\.$/.exec(ev.observacoes ?? "")?.[1] ?? path.basename(ev.documento_url);
              const ext = path.extname(ev.documento_url).slice(1).toLowerCase() || "pdf";
              const destino = `${colab.id}/retorno-${chave}-${ev.id}.${ext}`;
              const { rows: jaTem } = await db.query("select 1 from documentos_colaborador where storage_path = $1", [destino]);
              if (jaTem.length === 0) {
                copias.push({ de: ev.documento_url, para: destino, mime: TIPOS_MIME[ext] ?? "application/pdf" });
                await db.query(
                  `insert into documentos_colaborador (colaborador_id, nome_arquivo, tipo, storage_path, mime_type, data_documento, descricao)
                   values ($1, $2, $3, $4, $5, $6, $7)`,
                  [colab.id, nomeOriginal, `${rotulo === "ASO" ? "ASO" : "Avaliação Psicológica"} (retorno ao trabalho)`, destino,
                   TIPOS_MIME[ext] ?? "application/pdf", data,
                   "Exame de retorno ao trabalho. Não reinicia o ciclo do periódico (regra de 09/12/2026); guardado aqui ao sair dos exames realizados."]
                );
              }
            }

            // Mesmo caminho da fn_excluir_exame: solta a conferência (a FK é cascade), apaga, audita.
            await db.query(
              `update aso_arquivos
                  set evento_conferido_id = null,
                      situacao = case when situacao = 'pendente' then 'ignorado' else situacao end,
                      resolvido_em = coalesce(resolvido_em, now())
                where evento_conferido_id = $1`,
              [ev.id]
            );
            await db.query("delete from eventos_requisito where id = $1", [ev.id]);
            await db.query(
              `insert into auditoria_colaborador (colaborador_id, acao, entidade, entidade_id, campo, valor_anterior, valor_novo, origem)
               values ($1, 'removeu', 'documento', $2, $3, $4, null, $5)`,
              [colab.id, ev.id, nomeTipo, br(data), ORIGEM]
            );
            console.log(`   ${rotulo} de ${br(data)} (retorno): removido${ev.documento_url ? ", PDF guardado em Documentos" : ""}`);
            relatorio.push({ mat: caso.mat, acao: "removido", requisito: rotulo, data, detalhe: ev.documento_url ?? "" });
          }

          const per = parte.periodico;
          if (per) {
            const { rows: ja } = await db.query(
              "select 1 from eventos_requisito where colaborador_id = $1 and tipo_requisito_id = $2 and data_documento = $3",
              [colab.id, tipoId, per.data]
            );
            if (ja.length) { console.log(`   ${rotulo} periódico de ${br(per.data)}: já existe, pulado`); continue; }

            const arquivo = path.join(pastaBase, caso.pasta, ...per.arquivo.split("/"));
            if (!fs.existsSync(arquivo)) throw new Error(`${caso.mat}: arquivo não encontrado: ${arquivo}`);
            const ext = path.extname(arquivo).slice(1).toLowerCase();
            const bytes = fs.readFileSync(arquivo);
            if (!TIPOS_MIME[ext] || bytes.length === 0 || bytes.length > 8 * 1024 * 1024) throw new Error(`${caso.mat}: formato/tamanho fora do aceito: ${per.arquivo}`);

            const id = crypto.randomUUID();
            const caminho = `${colab.id}/${chave}-importado-${id}.${ext}`;
            const nomeArq = path.basename(arquivo);
            const obs = `Corrigido em 09/12/2026: último ${rotulo === "ASO" ? "ASO periódico" : "periódico da AVP"} de verdade, lido do documento (arquivo: ${nomeArq}).` +
              (per.obs ? ` ${per.obs}.` : "") + " O exame de retorno ao trabalho não reinicia o ciclo.";
            await db.query(
              `insert into eventos_requisito (id, colaborador_id, tipo_requisito_id, data_documento, resultado, estimado, observacoes, documento_url)
               values ($1, $2, $3, $4, 'apto', false, $5, $6)`,
              [id, colab.id, tipoId, per.data, obs, caminho]
            );
            await db.query(
              `insert into auditoria_colaborador (colaborador_id, acao, entidade, entidade_id, campo, valor_novo, origem)
               values ($1, 'anexou', 'colaborador', $1, $2, $3, $4)`,
              [colab.id, `documento do ${rotulo}`, `${rotulo} de ${br(per.data)} (${nomeArq})`, ORIGEM]
            );
            arquivosParaEnviar.push({ caminho, bytes, mime: TIPOS_MIME[ext] });
            console.log(`   ${rotulo} periódico de ${br(per.data)}: lançado (${per.arquivo})`);
            relatorio.push({ mat: caso.mat, acao: "lançado", requisito: rotulo, data: per.data, detalhe: caminho });
          }

          // O item aberto guarda o vencimento em coluna: segue o que a view calcula agora.
          await db.query(
            `update itens_pendencia i
                set data_vencimento = coalesce(s.data_vencimento, public.hoje())
               from vw_status_colaborador s
              where s.colaborador_id = i.colaborador_id and s.tipo_requisito_id = i.tipo_requisito_id
                and i.colaborador_id = $1 and i.tipo_requisito_id = $2
                and i.etapa not in ('concluido', 'cancelado')`,
            [colab.id, tipoId]
          );
        }

        console.log(`   depois: ${await situacao(db, colab.id)}`);

        if (gravar) {
          for (const c of copias) {
            const { data: blob, error } = await supabase.storage.from("asos").download(c.de);
            if (error) throw new Error(`${caso.mat}: baixar ${c.de}: ${error.message}`);
            const { error: e2 } = await supabase.storage.from("documentos").upload(c.para, Buffer.from(await blob.arrayBuffer()), { contentType: c.mime, upsert: true });
            if (e2) throw new Error(`${caso.mat}: enviar ${c.para}: ${e2.message}`);
          }
          for (const a of arquivosParaEnviar) {
            const { error } = await supabase.storage.from("asos").upload(a.caminho, a.bytes, { contentType: a.mime, upsert: true });
            if (error) throw new Error(`${caso.mat}: enviar ${a.caminho}: ${error.message}`);
          }
          await db.query("commit");
        } else {
          await db.query("rollback");
        }
      } catch (err) {
        await db.query("rollback").catch(() => {});
        throw err;
      }
      console.log("");
    }

    if (gravar) {
      const { rows: [g] } = await db.query("select * from fn_gerar_itens_pendentes()");
      console.log(`Itens gerados pelo cron (fn_gerar_itens_pendentes): ${JSON.stringify(g)}`);
    }
  } finally {
    await db.end();
  }

  const arquivoRelatorio = path.join(raiz, "data", gravar ? "correcao-retorno-ao-trabalho.csv" : "correcao-retorno-ao-trabalho-simulacao.csv");
  fs.mkdirSync(path.dirname(arquivoRelatorio), { recursive: true });
  fs.writeFileSync(
    arquivoRelatorio,
    "matricula;acao;requisito;data;detalhe\n" + relatorio.map((r) => [r.mat, r.acao, r.requisito, r.data, r.detalhe].map(csv).join(";")).join("\n") + "\n",
    "utf-8"
  );
  console.log(`Relatório: ${arquivoRelatorio}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
