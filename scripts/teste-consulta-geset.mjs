// Testa a lógica pura da fila "Falta lançar no GESET" (sem banco).
// Rodar: npm run teste:geset-ui
import assert from "node:assert/strict";
import {
  POR_PAGINA_GESET,
  limparBuscaGeset,
  normalizarFiltrosGeset,
  filtrosGesetParaBusca,
  totalDePaginas,
  montarConsultaGeset,
  agruparPorColaborador,
  buscarPendenciasGeset,
  contarPendenciasGeset,
  buscarTodasPendenciasGeset,
  LOTE_EXPORTACAO_GESET,
} from "../lib/consulta-geset.ts";
import { campoCsv, pendenciasParaCsv, nomeArquivoCsvGeset } from "../lib/csv-geset.ts";

let falhas = 0;
const pendentes = [];
function caso(nome, fn) {
  pendentes.push(
    Promise.resolve()
      .then(fn)
      .then(() => console.log(`ok   ${nome}`))
      .catch((e) => {
        falhas++;
        console.log(`FALHA ${nome}\n     ${e.message}`);
      })
  );
}

/**
 * Cliente falso: grava cada chamada encadeada e responde `resultado` ao
 * `await`. Basta para conferir a consulta montada sem abrir banco.
 */
function clienteFalso(resultado = { data: [], error: null, count: 0 }) {
  const chamadas = [];
  const construtor = new Proxy(
    {},
    {
      get(_, metodo) {
        if (metodo === "then") {
          return (ok, falha) => Promise.resolve(resultado).then(ok, falha);
        }
        return (...args) => {
          chamadas.push([metodo, ...args]);
          return construtor;
        };
      },
    }
  );
  return {
    chamadas,
    from(tabela) {
      chamadas.push(["from", tabela]);
      return construtor;
    },
  };
}

// --- limparBuscaGeset ------------------------------------------------------
caso("busca: vírgula, parênteses, curingas e barra viram espaço", () => {
  assert.equal(limparBuscaGeset("AN,A"), "AN A");
  assert.equal(limparBuscaGeset("(%x*)"), "x");
  assert.equal(limparBuscaGeset("a\\b"), "a b");
});
caso("busca: indefinida vira vazio", () => assert.equal(limparBuscaGeset(undefined), ""));
caso("busca: só espaços vira vazio", () => assert.equal(limparBuscaGeset("   "), ""));

// --- normalizarFiltrosGeset ------------------------------------------------
caso("filtros: padrão é busca vazia, sem requisito, página 1", () =>
  assert.deepEqual(normalizarFiltrosGeset({}), { busca: "", requisito: undefined, pagina: 1 }));
caso("filtros: página inválida ou menor que 1 cai em 1", () => {
  assert.equal(normalizarFiltrosGeset({ pagina: 0 }).pagina, 1);
  assert.equal(normalizarFiltrosGeset({ pagina: -3 }).pagina, 1);
  assert.equal(normalizarFiltrosGeset({ pagina: Number.NaN }).pagina, 1);
  assert.equal(normalizarFiltrosGeset({ pagina: "abc" }).pagina, 1);
});
caso("filtros: página vinda da URL como texto", () =>
  assert.equal(normalizarFiltrosGeset({ pagina: "3" }).pagina, 3));
caso("filtros: página fracionária é arredondada para baixo", () =>
  assert.equal(normalizarFiltrosGeset({ pagina: 2.9 }).pagina, 2));
caso("filtros: requisito vazio vira indefinido", () =>
  assert.equal(normalizarFiltrosGeset({ requisito: "" }).requisito, undefined));
caso("filtros: busca é aparada e higienizada", () =>
  assert.equal(normalizarFiltrosGeset({ busca: " Ana, " }).busca, "Ana"));

// --- filtrosGesetParaBusca -------------------------------------------------
caso("URL: sempre leva fila=geset", () => assert.equal(filtrosGesetParaBusca({}), "fila=geset"));
caso("URL: inclui busca, requisito e página > 1", () => {
  const lido = Object.fromEntries(
    new URLSearchParams(filtrosGesetParaBusca({ busca: "ana", requisito: "ASO", pagina: 2 }))
  );
  assert.deepEqual(lido, { fila: "geset", busca: "ana", requisito: "ASO", pagina: "2" });
});
caso("URL: página 1 não aparece", () => assert.equal(filtrosGesetParaBusca({ pagina: 1 }), "fila=geset"));

// --- totalDePaginas --------------------------------------------------------
caso("páginas: 0 linhas = 1 página; 25 = 1; 26 = 2; 73 = 3", () => {
  assert.equal(POR_PAGINA_GESET, 25);
  assert.equal(totalDePaginas(0), 1);
  assert.equal(totalDePaginas(25), 1);
  assert.equal(totalDePaginas(26), 2);
  assert.equal(totalDePaginas(73), 3);
});

// --- montarConsultaGeset ---------------------------------------------------
caso("consulta: view certa, contagem exata, agrupada por colaborador (nome, id), vencimento, 25 por página", () => {
  const c = clienteFalso();
  montarConsultaGeset(c, {});
  assert.deepEqual(c.chamadas[0], ["from", "vw_pendencias_geset"]);
  assert.deepEqual(c.chamadas[1], ["select", "*", { count: "exact" }]);
  assert.deepEqual(c.chamadas[2], ["order", "nome", { ascending: true }]);
  assert.deepEqual(c.chamadas[3], ["order", "colaborador_id", { ascending: true }]);
  assert.deepEqual(c.chamadas[4], ["order", "data_vencimento", { ascending: true }]);
  assert.deepEqual(c.chamadas.at(-1), ["range", 0, 24]);
});
caso("consulta: página 3 pede 50–74", () => {
  const c = clienteFalso();
  montarConsultaGeset(c, { pagina: 3 });
  assert.deepEqual(c.chamadas.at(-1), ["range", 50, 74]);
});
caso("consulta: texto vira 'contém' no nome", () => {
  const c = clienteFalso();
  montarConsultaGeset(c, { busca: "ana," });
  assert.ok(c.chamadas.some((x) => x[0] === "ilike" && x[1] === "nome" && x[2] === "%ana%"));
  assert.ok(!c.chamadas.some((x) => x[0] === "or"));
});
caso("consulta: só dígitos procura matrícula exata ou nome", () => {
  const c = clienteFalso();
  montarConsultaGeset(c, { busca: "12345" });
  assert.ok(c.chamadas.some((x) => x[0] === "or" && x[1] === "matricula.eq.12345,nome.ilike.%12345%"));
});
caso("consulta: requisito filtra por igualdade", () => {
  const c = clienteFalso();
  montarConsultaGeset(c, { requisito: "AVP" });
  assert.ok(c.chamadas.some((x) => x[0] === "eq" && x[1] === "requisito" && x[2] === "AVP"));
});
caso("consulta: sem filtros não filtra", () => {
  const c = clienteFalso();
  montarConsultaGeset(c, {});
  assert.ok(!c.chamadas.some((x) => ["eq", "ilike", "or"].includes(x[0])));
});

// --- agruparPorColaborador -------------------------------------------------
const L = (evento_id, colaborador_id, nome, requisito) => ({
  evento_id,
  colaborador_id,
  nome,
  requisito,
  matricula: 1,
  cargo: null,
  data_documento: "2026-12-01",
  data_vencimento: "2027-12-01",
  dias_restantes: 362,
  foto_url: null,
  supervisor_nome: null,
  geset_cobrado_em: null,
  dias_desde_conclusao: 3,
});
caso("agrupar: um grupo por colaborador, na ordem de chegada, com todos os eventos", () => {
  const grupos = agruparPorColaborador([
    L("e1", "c1", "Ana", "ASO Periódico"),
    L("e2", "c1", "Ana", "Avaliação Psicossocial (AVP)"),
    L("e3", "c2", "Bia", "ASO Periódico"),
  ]);
  assert.equal(grupos.length, 2);
  assert.equal(grupos[0].colaborador_id, "c1");
  assert.deepEqual(grupos[0].linhas.map((l) => l.evento_id), ["e1", "e2"]);
  assert.deepEqual(grupos[0].eventoIds, ["e1", "e2"]);
  assert.deepEqual(grupos[1].eventoIds, ["e3"]);
});
caso("agrupar: lista vazia dá nenhum grupo", () => assert.deepEqual(agruparPorColaborador([]), []));

// --- buscarPendenciasGeset -------------------------------------------------
caso("buscar: devolve linhas e total", async () => {
  const c = clienteFalso({ data: [{ evento_id: "a" }], error: null, count: 73 });
  const r = await buscarPendenciasGeset(c, {});
  assert.deepEqual(r, { linhas: [{ evento_id: "a" }], total: 73, erro: null });
});
caso("buscar: as linhas trazem geset_cobrado_em e dias_desde_conclusao", async () => {
  const linha = { ...L("e1", "c1", "Ana", "ASO Periódico"), geset_cobrado_em: "2026-12-02T15:00:00Z", dias_desde_conclusao: 5 };
  const c = clienteFalso({ data: [linha], error: null, count: 1 });
  const r = await buscarPendenciasGeset(c, {});
  assert.equal(r.linhas[0].geset_cobrado_em, "2026-12-02T15:00:00Z");
  assert.equal(r.linhas[0].dias_desde_conclusao, 5);
});
caso("buscar: erro vira mensagem, não zero silencioso", async () => {
  const c = clienteFalso({ data: null, error: { message: "falhou" }, count: null });
  const r = await buscarPendenciasGeset(c, {});
  assert.equal(r.erro, "falhou");
  assert.deepEqual(r.linhas, []);
});

// --- contarPendenciasGeset -------------------------------------------------
caso("contar: head + contagem exata na view", async () => {
  const c = clienteFalso({ data: null, error: null, count: 73 });
  assert.equal(await contarPendenciasGeset(c), 73);
  assert.deepEqual(c.chamadas[0], ["from", "vw_pendencias_geset"]);
  assert.deepEqual(c.chamadas[1], ["select", "evento_id", { count: "exact", head: true }]);
});
caso("contar: erro devolve null, nunca 0", async () => {
  const c = clienteFalso({ data: null, error: { message: "x" }, count: null });
  assert.equal(await contarPendenciasGeset(c), null);
});
caso("contar: contagem ausente sem erro devolve null", async () => {
  const c = clienteFalso({ data: null, error: null, count: null });
  assert.equal(await contarPendenciasGeset(c), null);
});

// --- exportação CSV --------------------------------------------------------
const pend = (n, extra = {}) => ({
  evento_id: `e${n}`,
  colaborador_id: `c${n}`,
  matricula: 1000 + n,
  nome: `Pessoa ${n}`,
  cargo: "Eletricista",
  requisito: "ASO Periódico",
  data_documento: "2026-11-05",
  data_vencimento: "2027-11-05",
  dias_restantes: 330,
  foto_url: null,
  supervisor_nome: "Carlos",
  geset_cobrado_em: null,
  dias_desde_conclusao: 4,
  ...extra,
});

/** Cliente que responde um lote por `range`, como o PostgREST faz. */
function clienteEmLotes(total) {
  const faixas = [];
  let faixa = null;
  const construtor = new Proxy(
    {},
    {
      get(_, metodo) {
        if (metodo === "then") {
          return (ok, falha) => {
            const [ini, fim] = faixa;
            faixas.push([ini, fim]);
            const data = [];
            for (let i = ini; i <= Math.min(fim, total - 1); i++) data.push(pend(i));
            return Promise.resolve({ data, error: null }).then(ok, falha);
          };
        }
        return (...args) => {
          if (metodo === "range") faixa = args;
          return construtor;
        };
      },
    }
  );
  return { faixas, from: () => construtor };
}

caso("exportar: lê tudo em lotes de 1000 e para no lote curto", async () => {
  const c = clienteEmLotes(2300);
  const r = await buscarTodasPendenciasGeset(c, { pagina: 4 });
  assert.equal(r.erro, null);
  assert.equal(r.linhas.length, 2300);
  assert.equal(LOTE_EXPORTACAO_GESET, 1000);
  assert.deepEqual(c.faixas, [[0, 999], [1000, 1999], [2000, 2999]]);
});
caso("exportar: lote exato de 1000 pede mais um e termina vazio", async () => {
  const c = clienteEmLotes(1000);
  const r = await buscarTodasPendenciasGeset(c, {});
  assert.equal(r.linhas.length, 1000);
  assert.equal(c.faixas.length, 2);
});
caso("exportar: respeita busca e requisito, ignora a página", () => {
  const c = clienteFalso();
  return buscarTodasPendenciasGeset(c, { busca: "ana", requisito: "ASO Periódico", pagina: 3 }).then(() => {
    assert.ok(c.chamadas.some((x) => x[0] === "ilike" && x[1] === "nome"));
    assert.ok(c.chamadas.some((x) => x[0] === "eq" && x[1] === "requisito"));
    assert.deepEqual(c.chamadas.at(-1), ["range", 0, 999]);
  });
});
caso("exportar: erro devolve mensagem e nenhuma linha", async () => {
  const c = clienteFalso({ data: null, error: { message: "boom" }, count: null });
  assert.deepEqual(await buscarTodasPendenciasGeset(c, {}), { linhas: [], erro: "boom" });
});

const LF = String.fromCharCode(10);
const CRLF = String.fromCharCode(13, 10);
caso("csv: campo com separador, aspas ou quebra vai entre aspas", () => {
  assert.equal(campoCsv("a;b"), '"a;b"');
  assert.equal(campoCsv('diz "oi"'), '"diz ""oi"""');
  assert.equal(campoCsv("a" + LF + "b"), '"a' + LF + 'b"');
  assert.equal(campoCsv("simples"), "simples");
  assert.equal(campoCsv(null), "");
  assert.equal(campoCsv(1007), "1007");
});
caso("csv: texto que viraria fórmula no Excel ganha apóstrofo", () => {
  assert.equal(campoCsv("=1+1"), "'=1+1");
  assert.equal(campoCsv("@x"), "'@x");
  assert.equal(campoCsv("-2"), "'-2");
});
caso("csv: BOM, cabeçalho, CRLF, datas dd/mm/aaaa e 'Nunca' para sem cobrança", () => {
  const csv = pendenciasParaCsv([pend(1), pend(2, { supervisor_nome: null, cargo: null, geset_cobrado_em: "2026-12-03T15:00:00+00:00" })]);
  assert.ok(csv.startsWith(String.fromCharCode(0xfeff) + "Matrícula;Colaborador;Cargo;Supervisor;Requisito;"));
  const linhas = csv.split(CRLF);
  assert.equal(linhas.length, 4); // cabeçalho, 2 linhas e a quebra final
  assert.equal(linhas[1], "1001;Pessoa 1;Eletricista;Carlos;ASO Periódico;05/11/2026;05/11/2027;4;Nunca");
  assert.equal(linhas[2], "1002;Pessoa 2;;Sem supervisor;ASO Periódico;05/11/2026;05/11/2027;4;03/12/2026");
  assert.equal(linhas[3], "");
});
caso("csv: fila vazia gera só o cabeçalho", () => {
  assert.equal(pendenciasParaCsv([]).split(CRLF).length, 2);
});
caso("csv: nome do arquivo leva a data local", () => {
  assert.equal(nomeArquivoCsvGeset(new Date(2026, 11, 9)), "falta-lancar-geset-2026-12-09.csv");
  assert.equal(nomeArquivoCsvGeset(new Date(2026, 0, 5)), "falta-lancar-geset-2026-01-05.csv");
});

await Promise.all(pendentes);
if (falhas) {
  console.log(`\n${falhas} falha(s)`);
  process.exit(1);
}
console.log("\ntudo certo");
