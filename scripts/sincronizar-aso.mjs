// Rotina diária da DP: baixar o que há de novo no SharePoint e identificar os ASOs.
//
//   node scripts/sincronizar-aso.mjs [--simular] [--so 23555,23689] [--modo-aso]
//                                    [--pasta <Colaboradores>] [--sem-baixar] [--todos]
//
// 1. scripts/baixar-sharepoint.mjs  baixa o que não existe na pasta local (login Microsoft
//    interativo na primeira vez) e grava data/novos_sharepoint.csv.
// 2. scripts/identificar-aso.mjs    lê a data por OCR local, importa os ASOs com data segura,
//    ignora os mais antigos que o atual e manda o resto para a conferência manual.
//
// --simular vai para o passo 2 (nada é gravado no banco nem no storage). O passo 1 só cria
// arquivos na pasta local, por isso roda mesmo na simulação; use --sem-baixar para pulá-lo
// e simular com o que já está em data/novos_sharepoint.csv (ou com --todos).

import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const tem = (f) => args.includes(f);
const valorDe = (f) => {
  const i = args.indexOf(f);
  return i >= 0 && args[i + 1] ? args[i + 1] : undefined;
};

function rodar(script, argumentos, { capturar = false } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [path.join(aqui, script), ...argumentos], {
      stdio: ["inherit", capturar ? "pipe" : "inherit", "inherit"],
    });
    let saida = "";
    if (capturar) {
      proc.stdout.on("data", (d) => {
        process.stdout.write(d);
        saida += d;
      });
    }
    proc.on("error", reject);
    proc.on("close", (codigo) => (codigo === 0 ? resolve(saida) : reject(new Error(`${script} terminou com erro (código ${codigo}).`))));
  });
}

async function main() {
  const pasta = valorDe("--pasta") ?? valorDe("--destino");
  let baixados = null;

  if (!tem("--sem-baixar")) {
    console.log("\n== 1/2 Baixando do SharePoint ==\n");
    const a = [];
    if (valorDe("--so")) a.push("--so", valorDe("--so"));
    if (pasta) a.push("--destino", pasta);
    if (tem("--modo-aso")) a.push("--modo-aso");
    await rodar("baixar-sharepoint.mjs", a);
  }

  console.log("\n== 2/2 Identificando os ASOs ==\n");
  const b = [];
  if (tem("--simular")) b.push("--simular");
  if (tem("--todos")) b.push("--todos");
  if (pasta) b.push("--pasta", pasta);
  const saida = await rodar("identificar-aso.mjs", b, { capturar: true });
  const r = JSON.parse(/^RESULTADO_JSON (.*)$/m.exec(saida)?.[1] ?? "{}");

  // Quantos arquivos o passo 1 baixou: linhas de data/novos_sharepoint.csv.
  try {
    const fs = await import("node:fs");
    const csv = path.resolve(aqui, "..", "data", "novos_sharepoint.csv");
    if (!tem("--sem-baixar") && fs.existsSync(csv)) baixados = fs.readFileSync(csv, "utf-8").split(/\r?\n/).filter((l) => l.trim()).length - 1;
  } catch {}

  console.log(tem("--simular") ? "\n===== Resumo (SIMULAÇÃO) =====" : "\n===== Resumo =====");
  console.table({
    "baixados do SharePoint": baixados ?? "(passo 1 pulado)",
    "ASOs novos examinados": (r.importados ?? 0) + (r.ignorados ?? 0) + (r.pendentes ?? 0) + (r.falhas ?? 0),
    "importados automaticamente": r.importados ?? 0,
    "pendentes de conferência": r.pendentes ?? 0,
    "ignorados (mais antigos que o atual)": r.ignorados ?? 0,
    falhas: r.falhas ?? 0,
  });
  console.log("Relatório: data/identificacao-aso.csv");
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
