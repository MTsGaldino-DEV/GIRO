// Pede ao leitor LOCAL (Ollama) a data dos ASOs que já estão na fila de
// conferência sem sugestão (aso_arquivos 'pendente', motivo 'data_nao_lida').
// Grava só data_sugerida e motivo 'data_sugerida_modelo': o ASO continua
// pendente e a pessoa confirma na aba Conferência de ASO.
//
// Uso: node scripts/sugerir-datas-aso.mjs [--simular] [--limite N]
// O arquivo é baixado do storage para uma pasta temporária, apagada ao fim.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carregarEnv } from "./lib/env.mjs";
import { criarClienteAdmin } from "./lib/supabase.mjs";
import { lerOcr } from "./lib/ocr-windows.mjs";
import { dataCriacaoPdf, decidirSugestao, lerDataComModelo, verificarOllama, MODELO_PADRAO } from "./lib/aso-data-modelo.mjs";
import { anosNoNome } from "./lib/aso-data.mjs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
carregarEnv(raiz);
const args = process.argv.slice(2);
const simular = args.includes("--simular");
const i = args.indexOf("--limite");
const limite = i >= 0 ? Number(args[i + 1]) : 1000;
const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

async function main() {
  const problema = await verificarOllama();
  if (problema) throw new Error(problema);
  const supabase = criarClienteAdmin();

  const { data: linhas, error } = await supabase
    .from("aso_arquivos")
    .select("*")
    .eq("situacao", "pendente")
    .eq("motivo", "data_nao_lida")
    .is("data_sugerida", null)
    .order("criado_em")
    .limit(limite);
  if (error) throw new Error(error.message);
  // "*" porque a coluna tipo só existe depois da 0029. AVP tem leitura própria.
  const fila = linhas.filter((l) => l.tipo !== "avp");
  console.log(`${fila.length} ASOs na fila sem data sugerida; modelo ${MODELO_PADRAO}.`);
  if (!fila.length) return;

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "giro-sugerir-"));
  let sugeridas = 0;
  try {
    const locais = new Map();
    for (const a of fila) {
      const { data, error: e } = await supabase.storage.from("asos").download(a.storage_path);
      if (e) { console.log(`  download falhou (${a.id}): ${e.message}`); continue; }
      const local = path.join(tmp, `${a.id}${path.extname(a.storage_path)}`);
      fs.writeFileSync(local, Buffer.from(await data.arrayBuffer()));
      if (!dataCriacaoPdf(local)) { console.log(`  sem data de criação no PDF, fica para digitar (${a.id})`); continue; }
      locais.set(a.id, { local, nome: a.nome_arquivo });
    }
    const ocr = await lerOcr([...locais.values()].map((l) => l.local), { pastaPng: path.join(tmp, "png") });
    let k = 0;
    for (const [id, { local, nome }] of locais) {
      k++;
      const png = ocr.get(local)?.pngs?.[0];
      if (!png) { console.log(`  ${k}/${locais.size}: sem imagem`); continue; }
      const r = await lerDataComModelo(png, { hoje });
      const sugerida = decidirSugestao(r.data, { criacaoPdf: dataCriacaoPdf(local), anosNome: anosNoNome(nome) });
      console.log(`  ${k}/${locais.size}: ${sugerida ? "data sugerida" : "sem sugestão"} (${r.segundos.toFixed(0)} s)${r.erro ? " " + r.erro : ""}`);
      if (!sugerida) continue;
      sugeridas++;
      if (!simular) {
        const { error: e } = await supabase
          .from("aso_arquivos")
          .update({ data_sugerida: sugerida, motivo: "data_sugerida_modelo" })
          .eq("id", id)
          .eq("situacao", "pendente");
        if (e) console.log(`    gravação falhou: ${e.message}`);
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`${simular ? "SIMULAÇÃO: " : ""}${sugeridas} de ${fila.length} com data sugerida.`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
