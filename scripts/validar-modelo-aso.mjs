// Mede o leitor de data por modelo local (Ollama) nos ASOs cuja data já é
// conhecida (data/importacao-documentos-aso.csv, conferidos por pessoa).
// Critério combinado com Matheus: só vale a pena se acertar >= 80%.
//
// Uso: node scripts/validar-modelo-aso.mjs [--amostra 20] [--modelo qwen2.5vl:3b] [--pasta <Colaboradores>] [--recomecar]
// Retoma de onde parou (o relatório é gravado a cada arquivo); --recomecar apaga o relatório.
// Relatório sem CPF nem texto lido: data/validacao-modelo-aso.csv.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { lerOcr } from "./lib/ocr-windows.mjs";
import { dataCriacaoPdf, decidirSugestao, lerDataComModelo, verificarOllama, MODELO_PADRAO } from "./lib/aso-data-modelo.mjs";
import { anosNoNome } from "./lib/aso-data.mjs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const valorDe = (flag, padrao) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : padrao;
};
const amostra = Number(valorDe("--amostra", "20"));
const modelo = valorDe("--modelo", MODELO_PADRAO);
const pastaBase = valorDe(
  "--pasta",
  path.join(os.homedir(), "OneDrive - ENGELMIG ENERGIA LTDA", "Área de Trabalho", "Colaboradores")
);
const arquivoBase = path.join(raiz, "data/importacao-documentos-aso.csv");
const arquivoRelatorio = path.join(raiz, `data/validacao-modelo-aso-${modelo.replace(/[^\w.-]/g, "_")}.csv`);

const csv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const lerCsv = (arquivo) =>
  fs.readFileSync(arquivo, "utf-8").split(/\r?\n/).filter(Boolean)
    .map((l) => l.split(";").map((c) => c.replace(/^"|"$/g, "").replace(/""/g, '"')));
const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

async function main() {
  const problema = await verificarOllama(modelo);
  if (problema) throw new Error(problema);

  // Base: ASOs anexados com data conferida. Ordem embaralhada fixa (hash do caminho).
  const [cab, ...linhas] = lerCsv(arquivoBase);
  const iMat = cab.indexOf("matricula"), iData = cab.indexOf("data_documento"), iArq = cab.indexOf("arquivo_local");
  const base = linhas
    .map((l) => ({ matricula: l[iMat], esperado: l[iData], completo: path.join(pastaBase, l[iArq]) }))
    .filter((b) => fs.existsSync(b.completo))
    .sort((a, b) => crypto.createHash("md5").update(a.completo).digest("hex").localeCompare(crypto.createHash("md5").update(b.completo).digest("hex")))
    .slice(0, amostra);

  if (args.includes("--recomecar")) fs.rmSync(arquivoRelatorio, { force: true });
  if (!fs.existsSync(arquivoRelatorio)) {
    fs.writeFileSync(arquivoRelatorio, "matricula;arquivo;esperado;lido;resultado;segundos;erro\n", "utf-8");
  }
  const feitos = new Set(lerCsv(arquivoRelatorio).slice(1).map((l) => l[1]));
  const faltam = base.filter((b) => !feitos.has(path.relative(pastaBase, b.completo)));
  console.log(`Modelo ${modelo}: amostra ${base.length}, já medidos ${base.length - faltam.length}, faltam ${faltam.length}.`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "giro-modelo-"));
  try {
    if (faltam.length) {
      console.log("Gerando imagens das páginas (OCR do Windows para achar a rotação)…");
      const ocr = await lerOcr(faltam.map((b) => b.completo), { pastaPng: tmp });
      for (const [k, b] of faltam.entries()) {
        const png = ocr.get(b.completo)?.pngs?.[0];
        const r = png ? await lerDataComModelo(png, { hoje, modelo }) : { data: null, segundos: 0, erro: "sem imagem" };
        const resultado = !r.data ? "sem_leitura" : r.data === b.esperado ? "certo" : "errado";
        fs.appendFileSync(
          arquivoRelatorio,
          [b.matricula, path.relative(pastaBase, b.completo), b.esperado, r.data ?? "", resultado, r.segundos.toFixed(0), r.erro ?? ""]
            .map(csv).join(";") + "\n",
          "utf-8"
        );
        console.log(`  ${k + 1}/${faltam.length}: ${resultado} (${r.segundos.toFixed(0)} s)${r.erro ? " " + r.erro : ""}`);
        if (png) fs.rmSync(png, { force: true });
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // Resumo de tudo o que está no relatório desta amostra.
  const res = lerCsv(arquivoRelatorio).slice(1);
  const conta = (s) => res.filter((l) => l[4] === s).length;
  const certos = conta("certo"), errados = conta("errado"), sem = conta("sem_leitura");
  const media = res.reduce((s, l) => s + Number(l[5] || 0), 0) / Math.max(1, res.length);
  const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(0)}%` : "-");
  console.log(`\nResultado (${res.length} ASOs): ${certos} certos, ${errados} errados, ${sem} sem leitura.`);
  console.log(`Acerto sobre o total: ${pct(certos, res.length)} | acerto quando sugeriu: ${pct(certos, certos + errados)} | ${media.toFixed(0)} s por ASO.`);

  // Com a política de sugestão (ano corrigido + coerência com a data de criação do PDF).
  let sc = 0, se = 0;
  for (const l of res) {
    const nome = path.basename(l[1]);
    const completo = path.join(pastaBase, l[1]);
    const criacaoPdf = fs.existsSync(completo) ? dataCriacaoPdf(completo) : "";
    const s = decidirSugestao(l[3] || null, { criacaoPdf, anosNome: anosNoNome(nome) });
    if (s === l[2]) sc++; else if (s) se++;
  }
  console.log(`Com a política de sugestão: ${sc} sugestões certas (${pct(sc, res.length)}), ${se} erradas (${pct(se, res.length)}), ${res.length - sc - se} sem sugestão.`);
  console.log(`Critério: >= 80% de acerto. Relatório: ${path.relative(raiz, arquivoRelatorio)}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
