// Confere as datas que já estão no Radar: lê o documento anexado a cada exame
// vigente (último apto de ASO e de AVP de quem está ativo) e compara.
//
//   node scripts/conferir-datas-radar.mjs [--simular] [--tipo aso|avp] [--limite N] [--leitor claude]
//
//   bate          nada é gravado no banco;
//   não bate      entra na Conferência de exames ('radar_diverge', com a data lida);
//   sem leitura   entra na Conferência de exames ('radar_sem_leitura').
// Nada no Radar muda aqui: quem corrige é a pessoa, na tela (migration 0030).
//
// Ficam de fora os exames que uma pessoa já conferiu (tela de conferência ou
// correção na ficha). Pode interromper (Ctrl+C) e rodar de novo: continua de onde
// parou (data/conferencia-radar.csv). Quem está na aba Tratamento vai primeiro.
// Leitor padrão 100% local: OCR do Windows e, no ASO manuscrito, o modelo do Ollama
// (cerca de 2 min por arquivo). Com --leitor claude o ASO manuscrito vai para o
// Haiku/Sonnet (segundos, mas a imagem SAI da máquina: ver aso-data-claude.mjs).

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
import { lerDataComClaude } from "./lib/aso-data-claude.mjs";
import { anosNoNome, compararComRadar, decidirData, extensaoDe, sugerirDataAvp } from "./lib/aso-data.mjs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
carregarEnv(raiz);

const args = process.argv.slice(2);
const valorDe = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const simular = args.includes("--simular");
const soTipo = valorDe("--tipo");
const limite = Number(valorDe("--limite") ?? Infinity);

const porClaude = valorDe("--leitor") === "claude";

const BUCKET = "asos";
const LOTE = porClaude ? 8 : 6; // pelo Claude o lote inteiro é lido ao mesmo tempo
const REQUISITOS = { "ASO Periódico": "aso", "Avaliação Psicossocial (AVP)": "avp" };
const progresso = path.join(raiz, "data", simular ? "conferencia-radar-simulacao.csv" : "conferencia-radar.csv");

const csv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const lerCsv = (arquivo) =>
  fs.readFileSync(arquivo, "utf-8").replace(/^﻿/, "").split(/\r?\n/).filter(Boolean)
    .map((l) => l.split(";").map((c) => c.replace(/^"|"$/g, "").replace(/""/g, '"')));
const hora = () => new Date().toLocaleTimeString("pt-BR");

/** Nome original do arquivo de cada evento, pelas listas da carga inicial. */
function nomesDaCarga() {
  const nomes = new Map();
  for (const f of ["importacao-documentos-aso.csv", "importacao-documentos-avp.csv"]) {
    const caminho = path.join(raiz, "data", f);
    if (!fs.existsSync(caminho)) continue;
    const [cab, ...linhas] = lerCsv(caminho);
    const iEvento = cab.indexOf("evento"), iArquivo = cab.indexOf("arquivo_local");
    if (iEvento < 0 || iArquivo < 0) continue;
    for (const l of linhas) if (l[iArquivo]) nomes.set(l[iEvento], path.win32.basename(l[iArquivo]));
  }
  return nomes;
}

/** Exame vigente de cada pessoa e requisito, com o que diz se ainda falta conferir. */
async function examesVigentes(db, temColuna) {
  const { rows } = await db.query(
    `with vigente as (
       select distinct on (e.colaborador_id, e.tipo_requisito_id)
              e.id, e.colaborador_id, e.documento_url, e.observacoes, c.matricula, t.nome as requisito,
              coalesce(e.data_realizado, e.data_documento) as data
         from eventos_requisito e
         join colaboradores c on c.id = e.colaborador_id
         join tipos_requisito t on t.id = e.tipo_requisito_id
        where c.ativo and e.resultado in ('apto', 'apto_com_restricao')
          and e.tipo_exame <> 'retorno'
          and (t.nome = 'ASO Periódico' or (t.nome = 'Avaliação Psicossocial (AVP)' and c.exige_avp))
        order by e.colaborador_id, e.tipo_requisito_id, coalesce(e.data_realizado, e.data_documento) desc
     )
     select v.id, v.colaborador_id, v.documento_url, v.observacoes, v.matricula, v.requisito, v.data::text as data,
            (v.observacoes like 'Conferência manual%' or v.observacoes like 'Av. Psicológica registrada%'
             or exists (select 1 from aso_arquivos a where a.evento_id = v.id and a.situacao = 'resolvido')
             or exists (select 1 from auditoria_colaborador au
                         where au.colaborador_id = v.colaborador_id and au.valor_novo = v.data::text
                           and au.campo like 'data d% (' || v.requisito || ')')) is true as conferido_por_pessoa,
            exists (select 1 from vw_status_colaborador s
                     where s.colaborador_id = v.colaborador_id and s.status in ('vencido', 'sem_registro')
                       and s.requisito in ('ASO Periódico', 'Avaliação Psicossocial (AVP)')) as em_tratamento,
            ${temColuna ? "exists (select 1 from aso_arquivos a where a.evento_conferido_id = v.id)" : "false"} as na_fila
       from vigente v
      order by em_tratamento desc, v.requisito desc, v.matricula`
  );
  return rows;
}

async function main() {
  if (soTipo && !["aso", "avp"].includes(soTipo)) throw new Error("--tipo aceita aso ou avp.");
  const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  const supabase = criarClienteAdmin();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "giro-radar-"));
  // Ctrl+C não passa pelo finally: apaga os documentos baixados antes de sair.
  process.once("SIGINT", () => {
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit(130);
  });

  try {
    const { rows: [{ ok: temColuna }] } = await db.query(
      `select exists(select 1 from information_schema.columns where table_schema = 'public'
         and table_name = 'aso_arquivos' and column_name = 'evento_conferido_id') as ok`
    );
    if (!temColuna && !simular) throw new Error("Aplique a migration 0030 antes de gravar (ou use --simular).");
    const { rows: [{ d: hoje }] } = await db.query("select public.hoje()::text as d");

    const feitos = new Set(
      !simular && fs.existsSync(progresso) ? lerCsv(progresso).slice(1).map((l) => l[0]) : []
    );
    const todos = (await examesVigentes(db, temColuna)).map((e) => ({ ...e, tipo: REQUISITOS[e.requisito] }))
      .filter((e) => !soTipo || e.tipo === soTipo);
    const conta = (f) => todos.filter(f).length;
    const pendentes = todos
      .filter((e) => e.documento_url && !e.conferido_por_pessoa && !e.na_fila && !feitos.has(e.id))
      .slice(0, limite);
    console.log(
      `${todos.length} exames no Radar | já conferidos por pessoa: ${conta((e) => e.conferido_por_pessoa)} | ` +
        `sem documento: ${conta((e) => !e.documento_url)} | a conferir agora: ${pendentes.length}` +
        (simular ? " (SIMULAÇÃO)" : "")
    );

    if (porClaude) console.log("Leitor Claude (Haiku, com revisão do Sonnet): o rodapé do ASO é enviado para fora desta máquina.");
    else if (pendentes.some((e) => e.tipo === "aso")) {
      const problema = await verificarOllama();
      if (problema) throw new Error(`O ASO precisa do leitor local: ${problema} (ou rode com --tipo avp)`);
      console.log(`Leitor local ${MODELO_PADRAO} ativo.`);
    }

    if (simular || !fs.existsSync(progresso)) {
      fs.mkdirSync(path.dirname(progresso), { recursive: true });
      fs.writeFileSync(progresso, "evento;matricula;tipo;resultado;radar;lido\n", "utf-8");
    }

    const nomes = nomesDaCarga();
    const resumo = { bate: 0, diverge: 0, sem_leitura: 0, falhas: 0 };
    let k = 0;
    let falhasSeguidas = 0;

    for (let inicio = 0; inicio < pendentes.length; inicio += LOTE) {
      const lote = pendentes.slice(inicio, inicio + LOTE);
      for (const e of lote) {
        e.nome = /\(arquivo: (.+)\)/.exec(e.observacoes ?? "")?.[1] ?? nomes.get(e.id) ?? path.posix.basename(e.documento_url);
        const { data, error } = await supabase.storage.from(BUCKET).download(e.documento_url);
        if (error) { e.erro = `download: ${error.message}`; continue; }
        e.conteudo = Buffer.from(await data.arrayBuffer());
        e.local = path.join(tmp, `${e.id}.${extensaoDe(e.documento_url)}`);
        fs.writeFileSync(e.local, e.conteudo);
      }

      const pastaPng = fs.mkdtempSync(path.join(tmp, "png-"));
      const ocr = await lerOcr(lote.filter((e) => e.local).map((e) => e.local), { pastaPng });

      const leituras = porClaude ? lote.map((e) => conferir(e, ocr, hoje)) : null;
      for (const [i, e] of lote.entries()) {
        k++;
        const rotulo = `[${k}/${pendentes.length}] ${e.tipo.toUpperCase()} ${e.matricula}${e.em_tratamento ? " (Tratamento)" : ""}`;
        try {
          const { r, erro } = await (leituras?.[i] ?? conferir(e, ocr, hoje));
          if (erro) throw new Error(erro);
          if (!simular && r.situacao !== "bate") await enfileirar(db, e, r);
          fs.appendFileSync(progresso, [e.id, e.matricula, e.tipo, r.situacao, e.data, r.data].map(csv).join(";") + "\n", "utf-8");
          resumo[r.situacao]++;
          falhasSeguidas = 0;
          console.log(`${hora()} ${rotulo}: ${r.situacao === "sem_leitura" ? "sem leitura" : r.situacao}`);
        } catch (erro) {
          resumo.falhas++;
          falhasSeguidas++;
          console.log(`${hora()} ${rotulo}: ${erro.message.split("\n")[0]}`);
        }
      }
      // Limite do plano ou leitor fora do ar: não adianta seguir; a próxima rodada retoma.
      if (falhasSeguidas >= LOTE) throw new Error("Muitas falhas seguidas; rode de novo mais tarde para continuar.");

      fs.rmSync(pastaPng, { recursive: true, force: true });
      for (const e of lote) {
        if (e.local) fs.rmSync(e.local, { force: true });
        delete e.conteudo;
      }
    }

    console.log(simular ? "\nSIMULAÇÃO — nada foi gravado no banco." : "\nConferência concluída.");
    console.table(resumo);
    console.log(`Relatório: ${path.relative(raiz, progresso)}`);
    if (resumo.falhas) process.exitCode = 1;
  } finally {
    // Os documentos são dados de saúde: não ficam no disco.
    fs.rmSync(tmp, { recursive: true, force: true });
    await db.end();
  }
}

/** Lê o documento e compara com o Radar. Não grava nada; devolve { r } ou { erro }. */
async function conferir(e, ocr, hoje) {
  if (e.erro) return { erro: e.erro };
  try {
    const lido = ocr.get(e.local);
    let sugerida = null;
    const tambemVale = [];
    if (lido && !lido.erro) {
      if (e.tipo === "avp") {
        sugerida = sugerirDataAvp({ texto: lido.texto, nome: e.nome, hoje });
      } else {
        const dec = decidirData({ texto: lido.texto, nome: e.nome, hoje });
        if (dec.aceita) sugerida = dec.data;
        if (sugerida !== e.data && lido.pngs?.[0]) {
          const r = porClaude
            ? await lerDataComClaude(lido.pngs[0], { hoje, esperada: e.data })
            : await lerDataComModelo(lido.pngs[0], { hoje });
          // Erro do leitor (fora do ar, tempo esgotado) não é "sem leitura": fica para a próxima rodada.
          if (r.erro) return { erro: `leitor: ${r.erro}` };
          tambemVale.push(r.data);
          sugerida ??= decidirSugestao(r.data, { criacaoPdf: dataCriacaoPdf(e.local), anosNome: anosNoNome(e.nome) });
        }
      }
    }
    return { r: compararComRadar({ radar: e.data, sugerida, tambemVale }) };
  } catch (erro) {
    return { erro: erro.message };
  }
}

/** Põe o exame na Conferência de exames. O documento já está no bucket. */
async function enfileirar(db, e, r) {
  const hash = crypto.createHash("sha256").update(e.conteudo).digest("hex");
  const inserir = (chave) =>
    db.query(
      `insert into aso_arquivos (colaborador_id, arquivo_origem, nome_arquivo, tamanho_bytes, hash_sha256,
                                 storage_path, data_sugerida, motivo, situacao, tipo, evento_conferido_id)
       values ($1, 'Radar', $2, $3, $4, $5, $6, $7, 'pendente', $8, $9)
       on conflict (colaborador_id, hash_sha256) do nothing`,
      [e.colaborador_id, e.nome, e.conteudo.length, chave, e.documento_url, r.data,
       r.situacao === "diverge" ? "radar_diverge" : "radar_sem_leitura", e.tipo, e.id]
    );
  // O mesmo arquivo pode já ter linha (ex.: ASO que também registrou a AVP).
  if ((await inserir(hash)).rowCount === 0) await inserir(`radar:${e.id}`);
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
