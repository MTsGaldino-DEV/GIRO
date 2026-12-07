// Mede a leitura automática da data da avaliação psicológica (AVP) contra as
// datas já registradas no GIRO. Só imprime totais: nenhum nome, data ou texto.
//
//   node scripts/validar-avp.mjs [--amostra 60] [--modelo] [--pasta <Colaboradores>]
//
// O modelo só entraria onde o OCR não sugere, então --modelo mede nesses casos.
//
// Base: eventos de AVP que guardam o arquivo de origem nas observações. Sem
// --modelo mede o OCR (sugerirDataAvp); com --modelo, o leitor local do Ollama
// com a mesma política de sugestão do ASO (cerca de 2 minutos por arquivo).
// Critério para ligar cada leitor: certas >= 80% das sugeridas E erradas <= 10%
// da amostra.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { carregarEnv } from "./lib/env.mjs";
import { lerOcr } from "./lib/ocr-windows.mjs";
import { anosNoNome, normalizarNome, sugerirDataAvp } from "./lib/aso-data.mjs";
import { dataCriacaoPdf, decidirSugestao, lerDataComModelo, verificarOllama } from "./lib/aso-data-modelo.mjs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
carregarEnv(raiz);
const args = process.argv.slice(2);
const valorDe = (flag, padrao) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : padrao;
};
const amostra = Number(valorDe("--amostra", "60"));
const comModelo = args.includes("--modelo");
const pastaBase = valorDe(
  "--pasta",
  path.join(os.homedir(), "OneDrive - ENGELMIG ENERGIA LTDA", "Área de Trabalho", "Colaboradores")
);
const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

const listar = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listar(path.join(dir, e.name)) : [path.join(dir, e.name)]
  );
const embaralho = (s) => crypto.createHash("md5").update(s).digest("hex");

async function baseConhecida() {
  const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  try {
    await db.query("set default_transaction_read_only = on");
    const { rows } = await db.query(
      `select c.nome, e.data_documento::text as esperado, e.observacoes
         from eventos_requisito e
         join tipos_requisito t on t.id = e.tipo_requisito_id
         join colaboradores c on c.id = e.colaborador_id
        where t.nome = 'Avaliação Psicossocial (AVP)' and e.observacoes like '%(arquivo: %'`
    );
    return rows;
  } finally {
    await db.end();
  }
}

async function main() {
  if (comModelo) {
    const problema = await verificarOllama();
    if (problema) throw new Error(problema);
  }
  const pastas = new Map(fs.readdirSync(pastaBase).map((p) => [normalizarNome(p), path.join(pastaBase, p)]));
  const casos = [];
  for (const r of await baseConhecida()) {
    const pasta = pastas.get(normalizarNome(r.nome));
    const nome = /\(arquivo: (.*)\)\.?$/.exec(r.observacoes)?.[1];
    const completo = pasta && nome && listar(pasta).find((f) => path.basename(f) === nome);
    if (completo) casos.push({ completo, nome, esperado: r.esperado });
  }
  let base = casos.sort((a, b) => embaralho(a.completo).localeCompare(embaralho(b.completo)));
  if (comModelo) {
    const textos = await lerOcr(base.map((b) => b.completo));
    base = base.filter((b) => {
      const lido = textos.get(b.completo);
      return !lido || lido.erro || !sugerirDataAvp({ texto: lido.texto, nome: b.nome, hoje });
    });
    console.log(`Sem sugestão do OCR: ${base.length} de ${casos.length}.`);
  }
  base = base.slice(0, amostra);
  console.log(`AVPs conhecidas com arquivo: ${casos.length}; amostra: ${base.length}; leitor: ${comModelo ? "modelo" : "OCR"}.`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "giro-avp-"));
  let certas = 0, erradas = 0;
  try {
    const ocr = await lerOcr(base.map((b) => b.completo), comModelo ? { pastaPng: tmp } : {});
    for (const [k, b] of base.entries()) {
      const lido = ocr.get(b.completo);
      let sugestao = null;
      if (comModelo) {
        const png = lido?.pngs?.[0];
        if (png) {
          const r = await lerDataComModelo(png, { hoje, tipo: "avp" });
          sugestao = decidirSugestao(r.data, { criacaoPdf: dataCriacaoPdf(b.completo), anosNome: anosNoNome(b.nome) });
          console.log(`  ${k + 1}/${base.length} (${r.segundos.toFixed(0)} s)`);
        }
      } else if (lido && !lido.erro) {
        sugestao = sugerirDataAvp({ texto: lido.texto, nome: b.nome, hoje });
      }
      if (sugestao === b.esperado) certas++;
      else if (sugestao) erradas++;
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const sugeridas = certas + erradas;
  const pct = (n, d) => (d ? Math.round((100 * n) / d) : 0);
  console.log(`\n${certas} certas, ${erradas} erradas, ${base.length - sugeridas} sem sugestão.`);
  console.log(`Certas entre as sugeridas: ${pct(certas, sugeridas)}% | erradas sobre a amostra: ${pct(erradas, base.length)}%.`);
  console.log(pct(certas, sugeridas) >= 80 && pct(erradas, base.length) <= 10 ? "PASSA no critério." : "NÃO passa no critério.");
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
