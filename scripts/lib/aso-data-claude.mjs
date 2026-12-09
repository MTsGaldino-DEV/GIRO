// Leitura da data do exame por Claude (Haiku; Sonnet quando não confirma), pela CLI
// do plano. ATENÇÃO: aqui a imagem SAI da máquina. Autorizado por Matheus em
// 08/12/2026 só para a conferência de datas; o leitor padrão segue sendo o local.
// Vai apenas a parte de baixo da página (data, assinatura e carimbo), sem o
// cabeçalho com nome e CPF, e a sessão não é gravada no disco.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { interpretarResposta } from "./aso-data-modelo.mjs";

const require = createRequire(import.meta.url);

export const MODELO_RAPIDO = "haiku";
export const MODELO_REVISAO = "sonnet";
const TOPO_DESCARTADO = 0.4;
const LARGURA = 1400;

const PERGUNTA = {
  aso: "Esta é a parte de baixo de um Atestado de Saúde Ocupacional (ASO) brasileiro, muitas vezes preenchido à mão. Diga a data em que o ASO foi emitido / o exame clínico foi realizado, normalmente junto da assinatura e do carimbo do médico.",
  avp: "Esta é a parte de baixo de uma avaliação psicológica (psicossocial) brasileira. Diga a data em que a avaliação foi realizada, normalmente junto da assinatura e do carimbo do psicólogo.",
};
const REGRAS =
  ' Não use data de nascimento, admissão, validade nem de impressão do formulário. Responda só JSON: {"data": "DD/MM/AAAA"}. Se não der para ler com segurança, {"data": ""}.';

/** Recorta a parte de baixo da página e reduz. Devolve o PNG em memória. */
export async function recortarRodape(png) {
  const sharp = require("sharp");
  const { width, height } = await sharp(png).metadata();
  const top = Math.floor(height * TOPO_DESCARTADO);
  return sharp(png)
    .extract({ left: 0, top, width, height: height - top })
    .resize({ width: LARGURA, withoutEnlargement: true })
    .png()
    .toBuffer();
}

/** Texto final da saída `stream-json` da CLI. Lança se a CLI não concluiu a resposta. */
export function respostaDaCli(saida) {
  for (const linha of saida.split(/\r?\n/).reverse()) {
    let evento;
    try {
      evento = JSON.parse(linha);
    } catch {
      continue;
    }
    if (evento?.type !== "result") continue;
    if (evento.is_error || evento.subtype !== "success") throw new Error(String(evento.result || evento.subtype).slice(0, 200));
    return String(evento.result ?? "");
  }
  throw new Error("a CLI do Claude não devolveu resposta");
}

function perguntar(imagem, { tipo, modelo, limiteMs }) {
  const exe = path.join(process.env.APPDATA ?? "", "npm", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
  const env = { ...process.env };
  delete env.CLAUDECODE;
  delete env.ANTHROPIC_API_KEY; // usa o plano, nunca cobrança por chave
  const args = [
    "-p", "--model", modelo, "--safe-mode", "--strict-mcp-config", "--tools", "", "--no-session-persistence",
    "--system-prompt", "Você lê datas em documentos digitalizados e responde só JSON.",
    "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
  ];
  return new Promise((resolve, reject) => {
    const filho = spawn(fs.existsSync(exe) ? exe : "claude", args, { cwd: os.tmpdir(), env, windowsHide: true });
    let saida = "", erros = "";
    const relogio = setTimeout(() => filho.kill(), limiteMs);
    filho.stdout.setEncoding("utf-8").on("data", (d) => (saida += d));
    filho.stderr.setEncoding("utf-8").on("data", (d) => (erros += d));
    filho.on("error", (e) => { clearTimeout(relogio); reject(e); });
    filho.on("close", () => {
      clearTimeout(relogio);
      try {
        resolve(respostaDaCli(saida));
      } catch (e) {
        reject(new Error(erros.trim().slice(0, 200) || e.message));
      }
    });
    filho.stdin.end(
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/png", data: imagem.toString("base64") } },
            { type: "text", text: PERGUNTA[tipo] + REGRAS },
          ],
        },
      }) + "\n"
    );
  });
}

/**
 * Mesmo formato de `lerDataComModelo`. Pergunta ao Haiku; se a data não for a
 * `esperada` (a do Radar), pede a revisão ao Sonnet e vale a resposta dele.
 */
export async function lerDataComClaude(png, { hoje, tipo = "aso", esperada, limiteMs = 3 * 60 * 1000 } = {}) {
  const inicio = Date.now();
  const segundos = () => (Date.now() - inicio) / 1000;
  try {
    const imagem = await recortarRodape(png);
    let modelo = MODELO_RAPIDO;
    let data = interpretarResposta(await perguntar(imagem, { tipo, modelo, limiteMs }), hoje);
    if (!data || data !== esperada) {
      modelo = MODELO_REVISAO;
      data = interpretarResposta(await perguntar(imagem, { tipo, modelo, limiteMs }), hoje);
    }
    return { data, modelo, segundos: segundos() };
  } catch (e) {
    return { data: null, erro: e.message, segundos: segundos() };
  }
}
