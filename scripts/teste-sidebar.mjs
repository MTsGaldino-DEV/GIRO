// Testa as regras puras da sidebar: estado inicial pelo cookie e iniciais do avatar (sem banco).
// Rodar: npm run teste:sidebar
import assert from "node:assert/strict";
import { descreverEmDia, estaRecolhida, iniciais, rotuloDoPapel, secoesDoPapel } from "../lib/sidebar.ts";

let falhas = 0;
function caso(nome, fn) {
  try {
    fn();
    console.log(`ok   ${nome}`);
  } catch (e) {
    falhas++;
    console.log(`FALHA ${nome}\n     ${e.message}`);
  }
}

caso("sem cookie: nasce recolhida", () => assert.equal(estaRecolhida(undefined), true));
caso("cookie 'recolhida': recolhida", () => assert.equal(estaRecolhida("recolhida"), true));
caso("cookie 'aberta': aberta", () => assert.equal(estaRecolhida("aberta"), false));
caso("cookie com valor desconhecido: recolhida", () => assert.equal(estaRecolhida("lixo"), true));

caso("iniciais: nome e sobrenome", () => assert.equal(iniciais("Maria da Silva"), "MS"));
caso("iniciais: um nome só", () => assert.equal(iniciais("ana"), "A"));
caso("iniciais: só espaços", () => assert.equal(iniciais("  "), "?"));
caso("iniciais: minúsculas viram maiúsculas, usa primeiro e último", () =>
  assert.equal(iniciais("joão pedro souza"), "JS"));

caso("em dia: UEN", () =>
  assert.deepEqual(descreverEmDia({ emDia: 219, total: 252, percentual: 87, equipe: false }), {
    rotulo: "87% em dia: 219 de 252 colaboradores",
    detalhe: "219 de 252 colaboradores",
    percentual: "87%",
  }));
caso("em dia: equipe do supervisor acrescenta 'da sua equipe'", () =>
  assert.equal(
    descreverEmDia({ emDia: 3, total: 12, percentual: 25, equipe: true }).rotulo,
    "25% em dia: 3 de 12 colaboradores da sua equipe"
  ));

// Menu por papel (spec 2026-12-02 §5): supervisor e QSMS têm o mesmo menu de operador.
function rotulosDoMenu(papel) {
  const rotulos = [];
  for (const secao of secoesDoPapel(papel)) {
    rotulos.push(secao.rotulo);
    for (const entrada of secao.entradas) {
      if (entrada.tipo === "link") rotulos.push(entrada.item.rotulo);
      else {
        rotulos.push(entrada.rotulo);
        for (const item of entrada.itens) rotulos.push(item.rotulo);
      }
    }
  }
  return rotulos;
}

caso("menu: supervisor vê Conferência de exames e Cadastros", () => {
  const rotulos = rotulosDoMenu("supervisor");
  assert.ok(rotulos.includes("Conferência de exames"));
  assert.ok(rotulos.includes("Cadastros"));
  assert.ok(rotulos.includes("Gestão"));
});
caso("menu: supervisor igual ao QSMS", () =>
  assert.deepEqual(secoesDoPapel("supervisor"), secoesDoPapel("qsms")));
caso("menu: só o admin vê Administração e Configurações", () => {
  for (const papel of ["supervisor", "qsms"]) {
    const rotulos = rotulosDoMenu(papel);
    assert.ok(!rotulos.includes("Configurações"), papel);
    assert.ok(!rotulos.includes("Administração"), papel);
    assert.ok(!rotulos.includes("Gestão de usuários"), papel);
    assert.ok(!rotulos.includes("Tratamento"), papel);
  }
  const admin = rotulosDoMenu("admin");
  for (const r of ["Administração", "Gestão de usuários", "Tratamento", "Configurações"]) {
    assert.ok(admin.includes(r), r);
  }
});
caso("rótulo do papel: supervisor e QSMS são Operação, admin é Administrador", () => {
  assert.equal(rotuloDoPapel("supervisor"), "Operação");
  assert.equal(rotuloDoPapel("qsms"), "Operação");
  assert.equal(rotuloDoPapel("admin"), "Administrador");
});

if (falhas > 0) {
  console.log(`\n${falhas} caso(s) falharam.`);
  process.exit(1);
}
console.log("\nTodos os casos passaram.");
