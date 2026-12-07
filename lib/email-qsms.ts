// E-mails prontos ao QSMS (sem banco, sem Next): monta assunto e corpo em texto
// simples e o link `mailto:` que abre a mensagem no Outlook de quem clicou.
// Nada sai pelo servidor. Sem CPF em nenhum modelo. Testado em
// scripts/teste-email-qsms.mjs.

export type DadosColaboradorEmail = {
  nome: string;
  matricula: number | string;
  cargo: string | null;
  polo: string | null;
  local: string | null;
};

export type Mensagem = { assunto: string; corpo: string };
export type Destino = { para: string | null; copia: string | null };
export type EmailPronto = { href: string; texto: string; semDestinatario: boolean };

const ASSINATURA = "Obrigada.";

/** 'YYYY-MM-DD' (ou timestamp ISO) → dd/mm/aaaa. */
function dataBr(iso: string): string {
  const [ano, mes, dia] = iso.slice(0, 10).split("-");
  return `${dia}/${mes}/${ano}`;
}

/** 'YYYY-MM-DD' (ou timestamp ISO) → dd/mm. */
function diaMes(iso: string): string {
  const [, mes, dia] = iso.slice(0, 10).split("-");
  return `${dia}/${mes}`;
}

/** "a", "a e b", "a, b e c". */
function listar(itens: string[]): string {
  if (itens.length <= 1) return itens.join("");
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}

/** Linhas de identificação do colaborador; cargo e polo/local só entram quando existem. */
function linhasColaborador(c: DadosColaboradorEmail): string[] {
  const linhas = [`Colaborador: ${c.nome}`, `Matrícula: ${c.matricula}`];
  if (c.cargo) linhas.push(`Cargo: ${c.cargo}`);
  const lotacao = [c.polo, c.local].filter((v): v is string => Boolean(v)).join(" / ");
  if (lotacao) linhas.push(`Polo/Local: ${lotacao}`);
  return linhas;
}

function montar(abertura: string, blocos: string[][]): string {
  const partes = [`Olá,`, abertura, ...blocos.map((b) => b.join("\n")), ASSINATURA];
  return partes.join("\n\n");
}

/** Data disponível para o ASO/AVP, enviada ao QSMS para confirmar o agendamento. */
export function emailDataQsms(c: DadosColaboradorEmail, exames: string[], data: string): Mensagem {
  return {
    assunto: `Agendamento ASO — ${c.nome} — ${diaMes(data)}`,
    corpo: montar("Segue a data disponível para o agendamento do colaborador abaixo.", [
      [...linhasColaborador(c), `Exame(s): ${listar(exames)}`, `Data disponível: ${dataBr(data)}`],
      ["Pode confirmar o agendamento, por favor?"],
    ]),
  };
}

/** Tratativa de um ASO inapto: o que foi resolvido (texto de quem registrou). */
export function emailTratativaQsms(c: DadosColaboradorEmail, texto: string): Mensagem {
  return {
    assunto: `Tratativa ASO — ${c.nome}`,
    corpo: montar("Segue a tratativa do ASO do colaborador abaixo.", [
      linhasColaborador(c),
      ["O que foi resolvido:", texto.trim()],
    ]),
  };
}

/** Cobrança de lançamento no GESET: um e-mail por colaborador, com os exames pendentes. */
export function emailCobrancaGeset(
  c: DadosColaboradorEmail,
  pendentes: { exame: string; dataDocumento: string }[]
): Mensagem {
  return {
    assunto: `Lançamento no GESET — ${c.nome}`,
    corpo: montar("Os documentos abaixo ainda não foram lançados no GESET. Pode verificar, por favor?", [
      linhasColaborador(c),
      pendentes.map((p) => `${p.exame}: documento de ${dataBr(p.dataDocumento)}`),
    ]),
  };
}

/** "Avisar QSMS" da conferência: o agendamento combinado não vale mais. */
export function emailCancelarAgendamento(
  c: DadosColaboradorEmail,
  exames: string[],
  data: string | null
): Mensagem {
  const linhasExame = [`Exame(s): ${listar(exames)}`];
  if (data) linhasExame.push(`Data que havia sido combinada: ${dataBr(data)}`);
  return {
    assunto: `Cancelar agendamento de ${listar(exames)} — ${c.nome}`,
    corpo: montar("Pode cancelar o agendamento do colaborador abaixo, por favor? Não é mais necessário.", [
      linhasColaborador(c),
      linhasExame,
    ]),
  };
}

/** Corpo codificado com quebra de linha CRLF (%0D%0A), que é o que o Outlook espera. */
function codificar(texto: string): string {
  return encodeURIComponent(texto.replace(/\r\n/g, "\n")).replace(/%0A/g, "%0D%0A");
}

/**
 * Link `mailto:` com destinatário, cópia, assunto e corpo. Sem destinatário
 * configurado o link abre a mensagem em branco no campo "Para" (`mailto:?subject=`).
 * O endereço é codificado (um "?" ou "&" não quebra a URL); só o @ volta ao natural.
 */
export function montarMailto(destino: Destino, m: Mensagem): string {
  const params: string[] = [];
  if (destino.copia) params.push(`cc=${encodeURIComponent(destino.copia)}`);
  params.push(`subject=${codificar(m.assunto)}`, `body=${codificar(m.corpo)}`);
  const para = destino.para ? encodeURIComponent(destino.para).replace(/%40/g, "@") : "";
  return `mailto:${para}?${params.join("&")}`;
}

/** Reserva para quando o `mailto:` não abre: destinatário, assunto e corpo em linhas separadas. */
export function textoParaCopiar(destino: Destino, m: Mensagem): string {
  const cabecalho = [`Para: ${destino.para ?? ""}`];
  if (destino.copia) cabecalho.push(`Cc: ${destino.copia}`);
  cabecalho.push(`Assunto: ${m.assunto}`);
  return `${cabecalho.join("\n")}\n\n${m.corpo}`;
}

/**
 * Abre o `mailto:` em outra guia: com o Outlook da web como leitor de e-mail do
 * navegador, abrir na mesma guia tiraria o GIRO da tela. Se o navegador bloquear
 * a guia nova, o link do aviso (`<EmailPronto>`) continua na tela.
 */
export function abrirEmail(href: string, janela: Pick<Window, "open"> = window): void {
  janela.open(href, "_blank", "noopener");
}

export function prepararEmail(destino: Destino, m: Mensagem): EmailPronto {
  return {
    href: montarMailto(destino, m),
    texto: textoParaCopiar(destino, m),
    semDestinatario: !destino.para,
  };
}
