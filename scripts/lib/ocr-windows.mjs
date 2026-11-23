// Ponte Node -> OCR local do Windows (scripts/lib/ocr-windows.ps1).
// Nada sai da máquina: o PowerShell usa Windows.Media.Ocr (pt-BR) e Windows.Data.Pdf.
// O texto lido fica só em memória; os arquivos temporários (lista e saída, que
// contêm o conteúdo dos documentos) são apagados ao fim.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "ocr-windows.ps1");

function rodarPowerShell(lista, saida) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT, "-Lista", lista, "-Saida", saida],
      { windowsHide: true }
    );
    let erro = "";
    proc.stderr.on("data", (d) => (erro += d));
    proc.on("error", reject);
    proc.on("close", (codigo) => (codigo === 0 ? resolve() : reject(new Error(`OCR do Windows falhou (código ${codigo}): ${erro.split("\n")[0]}`))));
  });
}

/**
 * Lê o texto de cada arquivo (PDF, JPG ou PNG). Devolve Map(caminho -> { texto, erro }).
 * `paralelo` processos PowerShell dividem a lista (cada um carrega o motor de OCR uma vez).
 */
export async function lerOcr(arquivos, { paralelo = 3, aoProgredir } = {}) {
  const resultado = new Map();
  if (arquivos.length === 0) return resultado;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "giro-ocr-"));
  try {
    const grupos = Array.from({ length: Math.min(paralelo, arquivos.length) }, () => []);
    arquivos.forEach((a, i) => grupos[i % grupos.length].push(a));
    await Promise.all(
      grupos.map(async (grupo, k) => {
        const lista = path.join(tmp, `lista${k}.txt`);
        const saida = path.join(tmp, `saida${k}.jsonl`);
        fs.writeFileSync(lista, grupo.join("\n") + "\n", "utf-8");
        // Acompanha o progresso lendo as linhas já gravadas.
        const timer = setInterval(() => {
          if (!aoProgredir || !fs.existsSync(saida)) return;
          aoProgredir(k, fs.readFileSync(saida, "utf-8").split("\n").filter(Boolean).length, grupo.length);
        }, 15000);
        try {
          await rodarPowerShell(lista, saida);
        } finally {
          clearInterval(timer);
        }
        for (const linha of fs.readFileSync(saida, "utf-8").split(/\r?\n/).filter(Boolean)) {
          const o = JSON.parse(linha);
          resultado.set(o.arquivo, { texto: o.texto ?? "", erro: o.erro ?? "" });
        }
      })
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return resultado;
}
