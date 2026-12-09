// Identifica cada ASO ou avaliação psicológica (AVP) novo e decide o que fazer.
//
//   node scripts/identificar-aso.mjs --simular
//   node scripts/identificar-aso.mjs --novos data/novos_sharepoint.csv
//   node scripts/identificar-aso.mjs --todos [--simular]
//   node scripts/identificar-aso.mjs --pasta "<Colaboradores>"
//   node scripts/identificar-aso.mjs --sem-modelo   (não usa o leitor local do Ollama)
//   node scripts/identificar-aso.mjs --recuperar-avp 2026-11-05 [--simular]
//       (os arquivos de AVP da pasta modificados a partir do dia: os que o filtro
//       antigo descartava)
//
// Entrada: os arquivos que `baixar-sharepoint.mjs` acabou de baixar
// (`data/novos_sharepoint.csv`) mais os da pasta que nunca foram lidos e são mais
// novos que o último exame da pessoa (`posteriorAoUltimo`); com --novos, só a lista;
// com --todos, todos os que ainda não estão em `aso_arquivos`. Só entram os que o NOME indica ser ASO ou AVP (ver
// `classificarExame`), nunca atestado ou documentação inicial. AVP só de quem exige
// AVP, e sempre pendente: nada de AVP é gravado sem conferência.
//
// A data é lida por OCR LOCAL do Windows (scripts/lib/ocr-windows.ps1): nada sai da
// máquina. O OCR não lê data manuscrita, então só se aceita sozinha a data impressa
// com evidência forte (regra em scripts/lib/aso-data.mjs). Qualquer dúvida vai para
// a conferência manual: um ASO errado aceito é pior que um manual a mais.
// Se o Ollama local estiver no ar com o modelo (scripts/lib/aso-data-modelo.mjs), a
// data que o OCR não leu é pedida ao modelo de visão LOCAL e gravada só como
// data_sugerida (motivo 'data_sugerida_modelo'): continua pendente; quem confirma
// é a pessoa na aba Conferência de ASO.
//
// Decisão por arquivo de ASO:
//   data aceita e MAIS NOVA que o último ASO -> evento 'ASO Periódico' (apto,
//     estimado=false, "(arquivo: X)" nas observações), arquivo anexado em
//     `<colab>/aso-importado-<evento>.<ext>` e aso_arquivos 'importado';
//   data aceita mas NÃO mais nova           -> aso_arquivos 'ignorado';
//   data não identificada, arquivo > 8 MB ou sem leitura -> arquivo enviado para
//     `<colab>/conferencia/<hash>.<ext>` (exceto > 8 MB) e aso_arquivos 'pendente'.
//
// Idempotente: `unique (colaborador_id, hash_sha256)` em aso_arquivos; o que já está
// lá é pulado, salvo o que era ASO e reaparece com nome de AVP (muda de tipo ou
// volta para a fila). Com --simular nada é gravado (banco nem storage) e, se a tabela
// aso_arquivos (migration 0027) ainda não existe, a consulta é tolerada.
//
// Relatório (sem CPF) em `data/identificacao-aso.csv`: matricula;arquivo;tipo;situacao;data;motivo.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { carregarEnv } from "./lib/env.mjs";
import { criarClienteAdmin } from "./lib/supabase.mjs";
import { lerOcr } from "./lib/ocr-windows.mjs";
import { dataCriacaoPdf, decidirSugestao, lerDataComModelo, verificarOllama, MODELO_PADRAO } from "./lib/aso-data-modelo.mjs";
import {
  acaoParaRepetido, anosNoNome, classificarExame, decidirData, ehNomeDeRetorno, extensaoDe, normalizarNome, posteriorAoUltimo,
  sugerirDataAvp, unirPorConteudo,
} from "./lib/aso-data.mjs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
carregarEnv(raiz);

const args = process.argv.slice(2);
const simular = args.includes("--simular");
const todos = args.includes("--todos");
const semModelo = args.includes("--sem-modelo");
const recuperarDesde = args.includes("--recuperar-avp") ? args[args.indexOf("--recuperar-avp") + 1] : null;
const valorDe = (flag, padrao) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : padrao;
};
const pastaBase = valorDe(
  "--pasta",
  path.join(os.homedir(), "OneDrive - ENGELMIG ENERGIA LTDA", "Área de Trabalho", "Colaboradores")
);
const arquivoNovos = path.resolve(raiz, valorDe("--novos", "data/novos_sharepoint.csv"));
const arquivoMapa = path.resolve(raiz, "data/mapa_sharepoint_211.csv");
const arquivosJaAnexados = ["data/importacao-documentos-aso.csv", "data/importacao-documentos-avp.csv"].map((f) => path.resolve(raiz, f));
const arquivoRelatorio = path.resolve(raiz, "data/identificacao-aso.csv");

const BUCKET = "asos";
const TAMANHO_MAXIMO = 8 * 1024 * 1024; // mesmo limite do envio pelo app (lib/storage.ts)
const TIPOS = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };
const ORIGEM = "Importação: automação de ASO do SharePoint";
const ASO = "ASO Periódico";
const AVP = "Avaliação Psicossocial (AVP)";

const csv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const lerCsv = (arquivo) =>
  fs
    .readFileSync(arquivo, "utf-8")
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => l.split(";").map((v) => v.replace(/^"|"$/g, "")));

const listarArquivos = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listarArquivos(path.join(dir, e.name)) : [path.join(dir, e.name)]
  );

const dataBR = (iso) => iso.split("-").reverse().join("/");

/**
 * Arquivos a examinar: caminhos relativos à pasta base ("NOME\\ASOS\\ASO 2026.pdf").
 * `nuncaLidos(relativos)` devolve, de todos os da pasta, os mais novos que o último exame.
 */
function arquivosDeEntrada(nuncaLidos) {
  const daPasta = () =>
    fs
      .readdirSync(pastaBase, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .flatMap((e) => listarArquivos(path.join(pastaBase, e.name)).map((f) => path.relative(pastaBase, f)));
  if (recuperarDesde !== null) {
    const corte = Date.parse(`${recuperarDesde}T00:00:00-03:00`);
    if (Number.isNaN(corte)) {
      console.error("Use --recuperar-avp AAAA-MM-DD.");
      process.exit(1);
    }
    return daPasta().filter(
      (r) => classificarExame(r).tipo === "avp" && fs.statSync(path.join(pastaBase, r)).mtimeMs >= corte
    );
  }
  if (todos) return daPasta();
  const listaPedida = args.includes("--novos");
  if (listaPedida && !fs.existsSync(arquivoNovos)) {
    console.error(`Lista de novos não encontrada: ${arquivoNovos}`);
    process.exit(1);
  }
  const baixados = fs.existsSync(arquivoNovos) ? lerCsv(arquivoNovos).slice(1).map((l) => l[1]).filter(Boolean) : [];
  // Sem --novos, soma o que ficou para trás: baixado em outra rodada e nunca lido.
  return [...new Set([...baixados, ...(listaPedida ? [] : nuncaLidos(daPasta()))])];
}

async function main() {
  if (!fs.existsSync(pastaBase)) {
    console.error(`Pasta dos colaboradores não encontrada: ${pastaBase}\nUse --pasta "<caminho>".`);
    process.exit(1);
  }

  // Pasta local -> matrícula, pelo nome oficial do mapa.
  const matriculaPorPasta = new Map();
  if (fs.existsSync(arquivoMapa)) {
    const [cab, ...linhas] = lerCsv(arquivoMapa);
    const iNome = cab.indexOf("nome"), iMat = cab.indexOf("matricula");
    for (const l of linhas) matriculaPorPasta.set(normalizarNome(l[iNome]), Number(l[iMat]));
  }

  const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  const supabase = criarClienteAdmin();

  try {
    const { rows: colabs } = await db.query("select id, matricula, nome, exige_avp, ativo from colaboradores");
    const porMatricula = new Map(colabs.map((c) => [c.matricula, c]));
    const porNome = new Map(colabs.map((c) => [normalizarNome(c.nome), c]));
    const colaboradorDaPasta = (pasta) => {
      const mat = matriculaPorPasta.get(normalizarNome(pasta));
      return (mat && porMatricula.get(mat)) || porNome.get(normalizarNome(pasta));
    };

    const { rows: tipo } = await db.query("select id, periodicidade_meses from tipos_requisito where nome = $1", [ASO]);
    if (!tipo[0]) throw new Error(`Tipo de requisito "${ASO}" não encontrado.`);
    const { rows: hojeRow } = await db.query("select public.hoje()::text as d");
    const hoje = hojeRow[0].d;

    // aso_arquivos pode não existir ainda (migration 0027): tolerado só na simulação.
    const { rows: existe } = await db.query("select to_regclass('public.aso_arquivos') is not null as ok");
    if (!existe[0].ok && !simular) {
      throw new Error("A tabela aso_arquivos não existe: aplique a migration 0027 antes de gravar (ou use --simular).");
    }
    if (!existe[0].ok) console.log("Aviso: aso_arquivos ainda não existe (migration 0027); simulando como se estivesse vazia.");
    // A coluna `tipo` vem da migration 0029. Sem ela a rotina segue só com ASO; na
    // simulação, age como se já existisse.
    const { rows: coluna } = await db.query(
      `select exists(select 1 from information_schema.columns
         where table_schema = 'public' and table_name = 'aso_arquivos' and column_name = 'tipo') as ok`
    );
    const temTipo = coluna[0].ok;
    const incluirAvp = temTipo || simular;
    if (!temTipo) {
      console.log(simular
        ? "Aviso: migration 0029 não aplicada; simulando como se estivesse."
        : "Aviso: migration 0029 não aplicada; avaliações psicológicas ficam de fora desta rodada.");
    }
    const registrados = new Map(
      existe[0].ok
        ? (await db.query(
            `select id, situacao, ${temTipo ? "tipo" : "'aso' as tipo"},
                    colaborador_id || ':' || hash_sha256 as k from aso_arquivos`
          )).rows.map((r) => [r.k, r])
        : []
    );
    const { rows: ultimos } = await db.query(
      // Retorno ao trabalho não é o exame do ciclo (0033): não conta como "último ASO".
      `select e.colaborador_id, max(e.data_documento)::text as d
         from eventos_requisito e where e.tipo_requisito_id = $1 and e.tipo_exame <> 'retorno' group by 1`,
      [tipo[0].id]
    );
    const ultimoAso = new Map(ultimos.map((r) => [r.colaborador_id, r.d]));

    // ---- 1. Seleção: candidatos por nome, pessoa pela pasta, hash, idempotência.
    const jaAnexados = new Set(
      arquivosJaAnexados.filter((f) => fs.existsSync(f)).flatMap((f) => lerCsv(f).slice(1).map((l) => l[4]))
    );

    // Data do último exame de cada pessoa, por tipo: corte do que ficou sem leitura.
    const { rows: datas } = await db.query(
      `select e.colaborador_id, t.nome, max(coalesce(e.data_realizado, e.data_documento))::text as d
         from eventos_requisito e join tipos_requisito t on t.id = e.tipo_requisito_id
        where t.nome in ($1, $2) and e.tipo_exame <> 'retorno' group by 1, 2`,
      [ASO, AVP]
    );
    const ultimoPorTipo = new Map(datas.map((r) => [`${r.colaborador_id}:${r.nome === ASO ? "aso" : "avp"}`, r.d]));
    const nuncaLidos = (relativos) =>
      relativos.filter((relativo) => {
        const { tipo: exame } = classificarExame(relativo);
        if (!exame || jaAnexados.has(relativo)) return false;
        const colab = colaboradorDaPasta(relativo.split(/[\\/]/)[0]);
        if (!colab?.ativo || (exame === "avp" && !colab.exige_avp)) return false;
        return posteriorAoUltimo({
          criadoEm: dataCriacaoPdf(path.join(pastaBase, relativo)),
          ultimo: ultimoPorTipo.get(`${colab.id}:${exame}`),
        });
      });
    const cont = {
      examinados: 0, outros: 0, sem_pessoa: 0, ja_anexados: 0, ja_registrados: 0, inexistentes: 0,
      avp: 0, avp_nao_exigida: 0, avp_sem_migracao: 0, reclassificados: 0, reabertos: 0,
    };
    const candidatos = [];
    for (const relativo of arquivosDeEntrada(nuncaLidos)) {
      cont.examinados++;
      const { tipo: exame } = classificarExame(relativo);
      if (!exame) { cont.outros++; continue; }
      const completo = path.join(pastaBase, relativo);
      if (!fs.existsSync(completo)) { cont.inexistentes++; continue; }
      if (jaAnexados.has(relativo)) { cont.ja_anexados++; continue; }
      const colab = colaboradorDaPasta(relativo.split(/[\\/]/)[0]);
      if (!colab) { cont.sem_pessoa++; continue; }
      if (exame === "avp" && !colab.exige_avp) { cont.avp_nao_exigida++; continue; }
      if (exame === "avp" && !incluirAvp) { cont.avp_sem_migracao++; continue; }

      const tamanho = fs.statSync(completo).size;
      const ext = extensaoDe(relativo);
      const item = { relativo, completo, colab, colabId: colab.id, tipo: exame, tamanho, ext, nome: path.basename(relativo) };
      if (tamanho > 0 && tamanho <= TAMANHO_MAXIMO) {
        item.hash = crypto.createHash("sha256").update(fs.readFileSync(completo)).digest("hex");
      }
      candidatos.push(item);
    }

    const itens = [];
    for (const item of unirPorConteudo(candidatos)) {
      const registro = item.hash && registrados.get(`${item.colabId}:${item.hash}`);
      if (registro) {
        const acao = acaoParaRepetido(registro, item.tipo);
        if (acao === "pular") { cont.ja_registrados++; continue; }
        item.repetido = { id: registro.id, acao };
        cont[acao === "reabrir" ? "reabertos" : "reclassificados"]++;
      }
      if (item.tipo === "avp") cont.avp++;
      itens.push(item);
    }

    // ---- 2. OCR (só dos que cabem no limite).
    const paraOcr = itens.filter((i) => i.hash).map((i) => i.completo);
    console.log(`${cont.examinados} arquivos examinados, ${itens.length - cont.avp} ASOs e ${cont.avp} avaliações psicológicas novos; lendo ${paraOcr.length} por OCR local…`);
    let usarModelo = false;
    if (!semModelo && paraOcr.length) {
      const problema = await verificarOllama();
      usarModelo = !problema;
      console.log(usarModelo ? `Leitor local ${MODELO_PADRAO} ativo para datas não lidas pelo OCR.` : `Leitor local desligado: ${problema}`);
    }
    const pastaPng = usarModelo ? fs.mkdtempSync(path.join(os.tmpdir(), "giro-aso-png-")) : undefined;
    try {
      const ocr = await lerOcr(paraOcr, {
        pastaPng,
        aoProgredir: (k, feitos, total) => console.log(`  OCR ${k + 1}: ${feitos}/${total}`),
      });

      // ---- 3. Decisão por arquivo.
      for (const i of itens) {
        if (!i.hash) {
          i.situacao = "pendente";
          i.motivo = i.tamanho === 0 ? "arquivo_vazio" : "arquivo_acima_8mb";
          i.enviar = false;
          continue;
        }
        const lido = ocr.get(i.completo);
        if (!lido || lido.erro) {
          Object.assign(i, { situacao: "pendente", motivo: "ocr_falhou", enviar: true });
          continue;
        }
        if (i.tipo === "avp") {
          // Na AVP a data é impressa e o OCR acerta (validar-avp.mjs, 07/12: 50 certas e
          // 2 erradas em 60). Mesmo assim é só sugestão: a pessoa confirma.
          const sugerida = sugerirDataAvp({ texto: lido.texto, nome: i.nome, hoje });
          Object.assign(i, {
            situacao: "pendente",
            motivo: ehNomeDeRetorno(i.nome) ? "retorno_ao_trabalho" : sugerida ? "data_sugerida_ocr" : "data_nao_lida",
            sugerida,
            enviar: true,
          });
          continue;
        }
        const dec = decidirData({ texto: lido.texto, nome: i.nome, hoje });
        i.dec = { aceita: dec.aceita, data: dec.data, motivoOcr: dec.motivo }; // o texto lido não é guardado
        if (ehNomeDeRetorno(i.nome)) {
          // Retorno ao trabalho não substitui o periódico (0033): nunca entra sozinho como periódico.
          // Vai para a conferência, onde a pessoa confirma o tipo de exame e a data no documento.
          Object.assign(i, { situacao: "pendente", motivo: "retorno_ao_trabalho", sugerida: dec.aceita ? dec.data : dec.sugerida, enviar: true });
        } else if (dec.aceita) i.data = dec.data;
        else Object.assign(i, { situacao: "pendente", motivo: dec.sugerida ? "datas_divergentes" : "data_nao_lida", sugerida: dec.sugerida, enviar: true });
      }

      // ---- 3b. Leitor local (Ollama) só para sugerir a data que o OCR não leu. Nunca aceita.
      if (usarModelo) {
        // Só PDF com data de criação: sem ela não há como conferir a leitura (decidirSugestao).
        const semData = itens.filter((i) => i.tipo === "aso" && i.motivo === "data_nao_lida" && ocr.get(i.completo)?.pngs?.[0] && dataCriacaoPdf(i.completo));
        for (const [k, i] of semData.entries()) {
          const r = await lerDataComModelo(ocr.get(i.completo).pngs[0], { hoje });
          const sugerida = decidirSugestao(r.data, { criacaoPdf: dataCriacaoPdf(i.completo), anosNome: anosNoNome(i.nome) });
          console.log(`  Leitor local ${k + 1}/${semData.length}: ${sugerida ? "data sugerida" : "sem sugestão"} (${r.segundos.toFixed(0)} s)`);
          if (sugerida) Object.assign(i, { sugerida, motivo: "data_sugerida_modelo" });
        }
      }
    } finally {
      if (pastaPng) fs.rmSync(pastaPng, { recursive: true, force: true });
    }

    // Aceitos de cada pessoa, do mais novo ao mais antigo: só o mais novo que o último ASO vira evento.
    const aceitosPorPessoa = new Map();
    for (const i of itens.filter((x) => x.data)) {
      if (!aceitosPorPessoa.has(i.colab.id)) aceitosPorPessoa.set(i.colab.id, []);
      aceitosPorPessoa.get(i.colab.id).push(i);
    }
    for (const [colabId, lista] of aceitosPorPessoa) {
      let atual = ultimoAso.get(colabId) ?? "";
      for (const i of lista.sort((a, b) => b.data.localeCompare(a.data))) {
        if (i.data > atual) {
          Object.assign(i, { situacao: "importado", motivo: i.dec.motivoOcr });
          atual = i.data;
        } else {
          Object.assign(i, { situacao: "ignorado", motivo: "ASO mais antigo que o atual", enviar: true });
        }
      }
    }

    // ---- 4. Gravação.
    const resumo = { importados: 0, ignorados: 0, pendentes: 0, falhas: 0 };
    for (const i of itens) {
      const registro = { colaborador_id: i.colab.id, arquivo_origem: i.relativo, nome_arquivo: i.nome, tamanho_bytes: i.tamanho, hash: i.hash };
      try {
        if (!simular) await gravar(i, registro, db, supabase, tipo[0], temTipo);
        resumo[{ importado: "importados", ignorado: "ignorados", pendente: "pendentes" }[i.situacao]]++;
      } catch (e) {
        await db.query("rollback").catch(() => {});
        i.situacao = "falha";
        i.motivo = e.message.split("\n")[0];
        resumo.falhas++;
      }
    }

    // ---- 5. Relatório e resumo.
    fs.mkdirSync(path.dirname(arquivoRelatorio), { recursive: true });
    fs.writeFileSync(
      arquivoRelatorio,
      "matricula;arquivo;tipo;situacao;data;motivo\n" +
        itens
          .map((i) => [i.colab.matricula, i.relativo.split(/[\\/]/).slice(1).join("\\"), i.tipo, i.situacao, i.data ?? i.sugerida ?? "", i.motivo].map(csv).join(";"))
          .join("\n") +
        "\n",
      "utf-8"
    );
    console.log(simular ? "\nSIMULAÇÃO — nada foi enviado nem gravado.\n" : "\nIdentificação concluída.\n");
    console.table({ ...cont, ...resumo });
    for (const f of itens.filter((x) => x.situacao === "falha")) console.log(`  falha ${f.colab.matricula}: ${f.motivo}`);
    for (const f of itens.filter((x) => x.motivo === "arquivo_acima_8mb" || x.motivo === "arquivo_vazio")) {
      console.log(`  AVISO ${f.colab.matricula}: ${f.nome} (${f.motivo}); fica pendente sem envio.`);
    }
    console.log(`Relatório: ${path.relative(raiz, arquivoRelatorio)}`);
    // Linha legível por sincronizar-aso.mjs.
    console.log(`RESULTADO_JSON ${JSON.stringify({ ...resumo, ...cont })}`);
  } finally {
    await db.end();
  }
}

/** Envia o arquivo (se for o caso) e grava evento/aso_arquivos numa transação. */
async function gravar(i, r, db, supabase, tipo, temTipo) {
  // O mesmo conteúdo, antes tratado como ASO, voltou com nome de AVP: a linha muda
  // (e volta para a fila se tinha sido ignorada). O arquivo já está no bucket.
  if (i.repetido) {
    const reabrir = i.repetido.acao === "reabrir";
    await db.query(
      `update aso_arquivos set tipo = $2, nome_arquivo = $3, arquivo_origem = $4, data_sugerida = $5, motivo = $6
         ${reabrir ? ", situacao = 'pendente', resolvido_em = null, resolvido_por = null" : ""}
       where id = $1 and situacao = $7`,
      [i.repetido.id, i.tipo, r.nome_arquivo, r.arquivo_origem, i.sugerida ?? null, i.motivo, reabrir ? "ignorado" : "pendente"]
    );
    return;
  }
  const inserirRegistro = (situacao, caminho, eventoId, sugerida) =>
    db.query(
      `insert into aso_arquivos (colaborador_id, arquivo_origem, nome_arquivo, tamanho_bytes, hash_sha256,
                                storage_path, data_sugerida, motivo, situacao, evento_id${temTipo ? ", tipo" : ""})
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10${temTipo ? ",$11" : ""})
       on conflict (colaborador_id, hash_sha256) do nothing`,
      [r.colaborador_id, r.arquivo_origem, r.nome_arquivo, r.tamanho_bytes, r.hash ?? "", caminho, sugerida ?? null, i.motivo, situacao, eventoId ?? null,
       ...(temTipo ? [i.tipo] : [])]
    );
  const enviar = async (caminho) => {
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(caminho, fs.readFileSync(i.completo), { contentType: TIPOS[i.ext], upsert: true });
    if (error) throw new Error(`envio: ${error.message}`);
  };

  if (i.situacao === "pendente") {
    // Sem hash (> 8 MB ou vazio) não há como identificar o arquivo no bucket: registra com um hash do caminho.
    if (!i.hash) {
      i.hash = crypto.createHash("sha256").update(`${i.relativo}:${i.tamanho}`).digest("hex");
      r.hash = i.hash;
    }
    const caminho = `${i.colab.id}/conferencia/${i.hash}.${i.ext}`;
    if (i.enviar) await enviar(caminho);
    await inserirRegistro("pendente", caminho, null, i.sugerida);
    return;
  }
  if (i.situacao === "ignorado") {
    // O arquivo vai ao bucket para o storage_path apontar para algo que existe (evidência).
    const caminho = `${i.colab.id}/conferencia/${i.hash}.${i.ext}`;
    await enviar(caminho);
    await inserirRegistro("ignorado", caminho, null, i.data);
    return;
  }

  // Importado: o caminho do bucket é fixo por evento, então uma queda entre envio e gravação não duplica arquivo.
  const eventoId = crypto.randomUUID();
  const caminho = `${i.colab.id}/aso-importado-${eventoId}.${i.ext}`;
  await enviar(caminho);
  await db.query("begin");
  await db.query(
    `insert into eventos_requisito (id, colaborador_id, tipo_requisito_id, data_documento, resultado, estimado, observacoes, documento_url)
     values ($1,$2,$3,$4,'apto',false,$5,$6)`,
    [eventoId, i.colab.id, tipo.id, i.data, `Importado por identificação automática de ASO (arquivo: ${i.nome}).`, caminho]
  );
  // Reposiciona o vencimento do item aberto, como fn_confirmar_aso_conferencia (0027).
  await db.query(
    `update itens_pendencia set data_vencimento = ($3::date + ($4 || ' months')::interval)::date
      where colaborador_id = $1 and tipo_requisito_id = $2 and etapa <> 'concluido'`,
    [i.colab.id, tipo.id, i.data, String(tipo.periodicidade_meses)]
  );
  // Inserção direta: sem sessão não há auth.uid() para fn_registrar_auditoria carimbar.
  await db.query(
    `insert into auditoria_colaborador (colaborador_id, acao, entidade, entidade_id, campo, valor_novo, origem)
     values ($1, 'anexou', 'documento', $2, 'ASO Periódico', $3, $4)`,
    [i.colab.id, eventoId, `${dataBR(i.data)} (${i.nome})`, ORIGEM]
  );
  await inserirRegistro("importado", caminho, eventoId, null);
  await db.query("commit");
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
