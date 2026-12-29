// Baixa do SharePoint da DP as pastas dos colaboradores listados em
// data/mapa_sharepoint_211.csv, preservando a estrutura de subpastas.
//
// Abre o Edge (Playwright) para o login Microsoft; a sessão fica salva em
// %LOCALAPPDATA%\giro-sharepoint-sessao, então só pede login na primeira vez.
// Arquivos já baixados com o mesmo tamanho são pulados (pode rodar de novo).
//
// Cada execução grava em data/novos_sharepoint.csv (matricula;arquivo_relativo;tamanho;baixado_em)
// só os arquivos EFETIVAMENTE baixados nela (inexistentes localmente ou com tamanho diferente);
// arquivo_relativo é relativo à pasta de destino ("NOME OFICIAL\ASOS\ASO 2026.pdf").
// É a entrada de scripts/identificar-aso.mjs. A lista anterior vira novos_sharepoint.anterior.csv.
//
// Uso: node scripts/baixar-sharepoint.mjs [--so 23555,23689] [--destino <pasta>] [--modo-aso]
//   --modo-aso  baixa só arquivos cujo NOME indica ASO ou avaliação psicológica (qualquer subpasta, não só "ASOS":
//               há ASOs em "ASO", "ASO S", GESET e na raiz). A listagem das pastas continua
//               completa; só o download é filtrado. Sem a flag, baixa tudo como antes (padrão
//               mais seguro: não perde documento por um nome inesperado).
//
//       node scripts/baixar-sharepoint.mjs --tudo [--simular] [--destino <pasta>]
//   --tudo      baixa a raiz inteira (todos os colaboradores, não só o mapa 211). Quem está
//               no mapa vai para a pasta com o nome oficial, que já existe no disco; os demais,
//               para o nome da pasta no SharePoint. Não toca em novos_sharepoint.csv nem no
//               relatório da 211; grava data/download_sharepoint_tudo.csv.
//   --simular   (só com --tudo) compara o SharePoint com o disco, sem baixar nada, e grava
//               data/comparacao_sharepoint.csv: novo, mudou (tamanho diferente), movido
//               (mesmo arquivo em outro caminho) e so_no_computador (não está no SharePoint).

import { chromium } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { classificarExame } from './lib/aso-data.mjs'

const SITE = 'https://engelmigproject-my.sharepoint.com/personal/nathallya_nunes_engelmig_com_br'
const RAIZ = '/personal/nathallya_nunes_engelmig_com_br/Documents/7 - DOCUMENTOS EMPREGADOS - GV/1 - GV ATIVOS'
const URL_LOGIN = `https://engelmigproject-my.sharepoint.com/shared?id=${encodeURIComponent(RAIZ)}`

const args = process.argv.slice(2)
const arg = (nome) => {
  const i = args.indexOf(nome)
  return i >= 0 ? args[i + 1] : undefined
}
const DESTINO =
  arg('--destino') ?? path.join(os.homedir(), 'OneDrive - ENGELMIG ENERGIA LTDA', 'Área de Trabalho', 'Colaboradores')
const SO = arg('--so')?.split(',').map((s) => s.trim())
const MODO_ASO = args.includes('--modo-aso')
const TUDO = args.includes('--tudo')
const SIMULAR = args.includes('--simular')
const RELATORIO_TUDO = path.resolve('data/download_sharepoint_tudo.csv')
const NOVOS = path.resolve('data/novos_sharepoint.csv')
const COMPARACAO = path.resolve('data/comparacao_sharepoint.csv')
const PERFIL = path.join(os.homedir(), 'AppData', 'Local', 'giro-sharepoint-sessao')
const MAPA = path.resolve('data/mapa_sharepoint_211.csv')
const RELATORIO = path.resolve('data/download_sharepoint_211.csv')
const PARALELO = 3

const log = (...m) => console.log(new Date().toLocaleTimeString('pt-BR'), ...m)
const espera = (ms) => new Promise((r) => setTimeout(r, ms))

// Nome válido no Windows: sem <>:"/\|?* nem ponto/espaço no fim.
const nomeLocal = (n) => n.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '') || '_'

// Parâmetro alias @p evita problemas com %, # e aspas no caminho.
const alias = (caminho) => `@p='${encodeURIComponent(caminho.replace(/'/g, "''"))}'`

function lerMapa() {
  const linhas = fs.readFileSync(MAPA, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/)
  const cab = linhas.shift().split(';')
  return linhas.map((l) => Object.fromEntries(l.split(';').map((v, i) => [cab[i], v])))
}

// Fila única de pedidos de todos os trabalhadores: um a cada `intervalo`, e todos
// param juntos quando o SharePoint limita o ritmo (429/503 ou 302 → Throttle.htm).
let intervalo = 200
let liberadoEm = 0
const PAUSAS_S = [60, 120, 300, 600, 900]

async function vez() {
  while (Date.now() < liberadoEm) await espera(liberadoEm - Date.now())
  liberadoEm = Date.now() + intervalo
}

const limitado = (res) =>
  res.status() === 429 || res.status() === 503 || /throttle\.htm/i.test(res.headers()['location'] ?? '')

function pausar(res, vezes) {
  const seg = Number(res.headers()['retry-after']) || PAUSAS_S[Math.min(vezes, PAUSAS_S.length) - 1]
  // Os pedidos que já estavam no ar caem juntos: só o primeiro conta e avisa.
  if (liberadoEm - Date.now() < 30_000) {
    intervalo = Math.min(intervalo * 2, 2000)
    log(`  SharePoint pediu para diminuir o ritmo: pausa de ${seg}s e continua sozinho.`)
  }
  liberadoEm = Math.max(liberadoEm, Date.now() + seg * 1000)
}

async function pedir(request, url, { binario = false } = {}) {
  let vezesLimitado = 0
  for (let tentativa = 1; ; tentativa++) {
    await vez()
    let res
    try {
      res = await request.get(url, {
        headers: binario ? {} : { Accept: 'application/json;odata=nometadata' },
        maxRedirects: 0,
        timeout: 300_000,
      })
    } catch (e) {
      // Queda de conexão (ECONNRESET, timeout): tenta de novo como um 503.
      if (tentativa >= 6) throw e
      log(`  ${e.message.split('\n')[0]}, tentando de novo…`)
      await espera(5000 * tentativa)
      continue
    }
    if (res.ok()) return binario ? res.body() : res.json()
    const status = res.status()
    if (limitado(res)) {
      if (++vezesLimitado > 12) throw new Error('SharePoint continua limitando o ritmo')
      pausar(res, vezesLimitado)
      tentativa-- // limite de ritmo não gasta as tentativas de erro
      continue
    }
    if (status >= 500 && tentativa < 6) {
      const seg = Number(res.headers()['retry-after']) || 5 * tentativa
      log(`  HTTP ${status}, aguardando ${seg}s…`)
      await espera(seg * 1000)
      continue
    }
    // Destino do redirecionamento sem a query, que pode levar token.
    const para = res.headers()['location']?.split('?')[0]
    throw new Error(`HTTP ${status}${para ? ` → ${para}` : ''} em ${decodeURIComponent(url).slice(0, 200)}`)
  }
}

async function listar(request, caminho) {
  const url =
    `${SITE}/_api/web/GetFolderByServerRelativePath(decodedurl=@p)` +
    `?$expand=Folders,Files&$select=Folders/Name,Files/Name,Files/Length,Files/TimeLastModified&${alias(caminho)}`
  return pedir(request, url)
}

// Baixa recursivamente uma pasta do SharePoint para uma pasta local.
// `raizLocal` é a pasta da pessoa; `total.novos` junta o que foi de fato baixado.
async function baixarPasta(request, remoto, local, total, raizLocal = local) {
  const { Folders = [], Files = [] } = await listar(request, remoto)
  if (!MODO_ASO) fs.mkdirSync(local, { recursive: true })
  for (const f of Files) {
    const destino = path.join(local, nomeLocal(f.Name))
    const tamanho = Number(f.Length)
    if (MODO_ASO && !classificarExame(path.relative(raizLocal, destino)).tipo) continue
    if (fs.existsSync(destino) && fs.statSync(destino).size === tamanho) {
      total.pulados++
      continue
    }
    fs.mkdirSync(local, { recursive: true })
    const url = `${SITE}/_api/web/GetFileByServerRelativePath(decodedurl=@p)/$value?${alias(`${remoto}/${f.Name}`)}`
    const corpo = await pedir(request, url, { binario: true })
    fs.writeFileSync(destino, corpo)
    total.baixados++
    total.bytes += corpo.length
    total.novos.push({ arquivo: path.relative(DESTINO, destino), tamanho: corpo.length, baixado_em: new Date().toISOString() })
  }
  for (const d of Folders) {
    await baixarPasta(request, `${remoto}/${d.Name}`, path.join(local, nomeLocal(d.Name)), total, raizLocal)
  }
}

async function logado(request) {
  await vez()
  try {
    const res = await request.get(`${SITE}/_api/web/currentuser?$select=Title`, {
      headers: { Accept: 'application/json;odata=nometadata' },
      maxRedirects: 0,
    })
    if (limitado(res)) pausar(res, 1)
    return res.ok() ? (await res.json()).Title : null
  } catch {
    return null
  }
}

async function aguardarLogin(context) {
  const page = context.pages()[0] ?? (await context.newPage())
  await page.goto(URL_LOGIN)
  log('Se a janela pedir, faça o login Microsoft. Aguardando até 15 min…')
  const limite = Date.now() + 15 * 60_000
  while (Date.now() < limite) {
    const usuario = await logado(context.request)
    if (usuario) {
      log(`Logado como ${usuario}.`)
      return
    }
    await espera(3000)
  }
  throw new Error('Login não concluído em 15 minutos.')
}

// Compara nomes de pasta ignorando acento, caixa e espaço repetido.
const chave = (n) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase()

// Decide a pasta local de cada pasta da raiz. Duas pastas do SharePoint nunca
// dividem a mesma pasta local: a segunda ganha " (2)".
function destinosLocais(remotas) {
  const oficial = new Map(
    lerMapa().filter((r) => r.pasta_sharepoint).map((r) => [chave(r.pasta_sharepoint), nomeLocal(r.nome)]),
  )
  const noDisco = new Map(
    (fs.existsSync(DESTINO) ? fs.readdirSync(DESTINO, { withFileTypes: true }) : [])
      .filter((e) => e.isDirectory())
      .map((e) => [chave(e.name), e.name]),
  )
  const usadas = new Set()
  // As do mapa primeiro, para ficarem com a pasta que já existe.
  return [...remotas]
    .sort((a, b) => oficial.has(chave(b)) - oficial.has(chave(a)) || a.localeCompare(b))
    .map((remota) => {
      const base = oficial.get(chave(remota)) ?? nomeLocal(remota)
      let nome = noDisco.get(chave(base)) ?? base
      for (let n = 2; usadas.has(chave(nome)); n++) nome = `${base} (${n})`
      usadas.add(chave(nome))
      return { remota, local: nome }
    })
}

// Arquivos do disco, relativos a DESTINO.
function arquivosLocais(dir = DESTINO) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const completo = path.join(dir, e.name)
    if (e.isDirectory()) return arquivosLocais(completo)
    return e.name.toLowerCase() === 'desktop.ini' ? [] : [path.relative(DESTINO, completo)]
  })
}

// Junta o que a simulação viu no SharePoint com o que há no disco. `ignorar` são os
// caminhos cuja listagem falhou: neles não dá para afirmar que algo saiu do SharePoint.
function comparar(vistos, diferencas, ignorar) {
  const baixa = (p) => p.toLowerCase()
  const sobras = arquivosLocais()
    .filter((p) => !vistos.has(baixa(p)) && !ignorar.some((i) => baixa(p) === i || baixa(p).startsWith(i + path.sep)))
    .map((p) => ({ situacao: 'so_no_computador', arquivo: p, tamanho: fs.statSync(path.join(DESTINO, p)).size }))

  // Movido ou renomeado: mesmo nome e tamanho em outro lugar; depois, mesmo tamanho na mesma pessoa.
  const pessoa = (p) => baixa(p.split(path.sep)[0])
  const casar = (chaveDe) => {
    const livres = new Map()
    for (const s of sobras.filter((x) => !x.usado)) {
      const k = chaveDe(s)
      if (!livres.has(k)) livres.set(k, [])
      livres.get(k).push(s)
    }
    for (const n of diferencas.filter((x) => x.situacao === 'novo')) {
      const antigo = livres.get(chaveDe(n))?.shift()
      if (!antigo) continue
      antigo.usado = true
      n.situacao = 'movido'
      n.antes = antigo.arquivo
    }
  }
  casar((x) => `${baixa(path.basename(x.arquivo))}|${x.tamanho}`)
  casar((x) => `${pessoa(x.arquivo)}|${x.tamanho}`)
  return [...diferencas, ...sobras.filter((s) => !s.usado)]
}

async function baixarTudo(context) {
  const { request } = context
  let parar = '' // motivo para encerrar antes do fim
  const resultados = []
  const vistos = new Set() // caminhos locais (minúsculos) que existem no SharePoint
  const diferencas = []
  const semListagem = []
  const novoTotal = () => ({ faltam: 0, mudaram: 0, baixados: 0, pulados: 0, bytes: 0, erros: [] })

  const falhou = async (total, onde, e) => {
    // Só a 1ª linha: o "Call log" do Playwright traz os cookies de sessão.
    const msg = e.message.split('\n')[0]
    total.erros.push(`${onde}: ${msg}`)
    log(`  ERRO ${onde}: ${msg.slice(0, 150)}`)
    if (/continua limitando/.test(msg)) parar = 'O SharePoint não liberou o ritmo. Rode o mesmo comando mais tarde.'
    else if (/HTTP (302|401|403)/.test(msg) && !(await logado(request)))
      parar = 'A sessão Microsoft expirou. Rode o mesmo comando de novo: ele continua de onde parou.'
  }

  const arquivo = async (f, remoto, local, total) => {
    const destino = path.join(local, nomeLocal(f.Name))
    const tamanho = Number(f.Length)
    const existe = fs.existsSync(destino)
    const relativo = path.relative(DESTINO, destino)
    vistos.add(relativo.toLowerCase())
    if (existe && fs.statSync(destino).size === tamanho) {
      total.pulados++
      return
    }
    total.faltam++
    if (existe) total.mudaram++
    if (SIMULAR) {
      diferencas.push({ situacao: existe ? 'mudou' : 'novo', arquivo: relativo, tamanho, modificado: f.TimeLastModified })
      total.bytes += tamanho
      return
    }
    try {
      const url = `${SITE}/_api/web/GetFileByServerRelativePath(decodedurl=@p)/$value?${alias(`${remoto}/${f.Name}`)}`
      const corpo = await pedir(request, url, { binario: true })
      fs.mkdirSync(local, { recursive: true })
      fs.writeFileSync(destino, corpo)
      total.baixados++
      total.bytes += corpo.length
    } catch (e) {
      await falhou(total, path.relative(DESTINO, destino), e)
    }
  }

  const pasta = async (remoto, local, total) => {
    if (parar) return
    let conteudo
    try {
      conteudo = await listar(request, remoto)
    } catch (e) {
      semListagem.push(path.relative(DESTINO, local).toLowerCase())
      return falhou(total, path.relative(DESTINO, local), e)
    }
    if (!SIMULAR) fs.mkdirSync(local, { recursive: true })
    for (const f of conteudo.Files ?? []) {
      if (parar) return
      await arquivo(f, remoto, local, total)
    }
    for (const d of conteudo.Folders ?? []) {
      await pasta(`${remoto}/${d.Name}`, path.join(local, nomeLocal(d.Name)), total)
    }
  }

  const { Folders = [], Files = [] } = await listar(request, RAIZ)
  const fila = destinosLocais(Folders.map((d) => d.Name))
  log(`Raiz do SharePoint: ${fila.length} pastas e ${Files.length} arquivos soltos.`)

  const soltos = novoTotal()
  for (const f of Files) await arquivo(f, RAIZ, DESTINO, soltos)
  if (Files.length) resultados.push({ pasta_sharepoint: '(raiz)', pasta_local: '', ...soltos })

  let proximo = 0
  let feitos = 0
  const trabalhar = async () => {
    while (proximo < fila.length && !parar) {
      const { remota, local } = fila[proximo++]
      const total = novoTotal()
      await pasta(`${RAIZ}/${remota}`, path.join(DESTINO, local), total)
      feitos++
      log(
        `[${feitos}/${fila.length}] ${local}: ${SIMULAR ? `${total.faltam} faltam` : `${total.baixados} baixados`}, ` +
          `${total.pulados} já existiam${total.erros.length ? `, ${total.erros.length} erros` : ''}`,
      )
      resultados.push({ pasta_sharepoint: remota, pasta_local: local, ...total })
    }
  }
  try {
    await Promise.all(Array.from({ length: PARALELO }, trabalhar))
  } finally {
    const cab = ['pasta_sharepoint', 'pasta_local', 'faltam', 'mudaram', 'baixados', 'pulados', 'bytes', 'erros']
    const linhas = resultados
      .sort((a, b) => a.pasta_sharepoint.localeCompare(b.pasta_sharepoint))
      .map((r) => cab.map((c) => String(Array.isArray(r[c]) ? r[c].join(' | ') : r[c]).replace(/;/g, ',')).join(';'))
    fs.writeFileSync(RELATORIO_TUDO, '\ufeff' + [cab.join(';'), ...linhas].join('\r\n') + '\r\n')
    const soma = (k) => resultados.reduce((s, r) => s + (Array.isArray(r[k]) ? r[k].length : r[k]), 0)
    const gb = (soma('bytes') / 1073741824).toFixed(2)
    log(
      (SIMULAR
        ? `Simulação: ${soma('faltam')} arquivos a baixar (${gb} GB), dos quais ${soma('mudaram')} existem com tamanho diferente; `
        : `Fim: ${soma('baixados')} arquivos baixados (${gb} GB), `) +
        `${soma('pulados')} já existiam, ${soma('erros')} erros, ${feitos}/${fila.length} pastas. Relatório: ${RELATORIO_TUDO}`,
    )
    if (parar) log(parar)
    // Só compara com a varredura completa; interrompida, quase tudo pareceria removido.
    if (SIMULAR && !parar && feitos === fila.length) {
      const linhas = comparar(vistos, diferencas, semListagem).sort((a, b) => a.arquivo.localeCompare(b.arquivo))
      const colunas = ['situacao', 'arquivo', 'antes', 'tamanho', 'modificado']
      fs.writeFileSync(
        COMPARACAO,
        '\ufeff' + [colunas.join(';'), ...linhas.map((l) => colunas.map((c) => String(l[c] ?? '').replace(/;/g, ',')).join(';'))].join('\r\n') + '\r\n',
      )
      const conta = (s) => linhas.filter((l) => l.situacao === s).length
      log(
        `Comparação: ${conta('novo')} novos, ${conta('mudou')} mudaram, ${conta('movido')} movidos ou renomeados, ` +
          `${conta('so_no_computador')} só no computador. Detalhes: ${COMPARACAO}`,
      )
    }
    if (parar || soma('erros')) process.exitCode = 1
  }
}

async function main() {
  if (TUDO && (SO || MODO_ASO)) throw new Error('--tudo não combina com --so nem com --modo-aso.')
  if (SIMULAR && !TUDO) throw new Error('--simular só funciona junto com --tudo.')
  if (TUDO) {
    log(`Pasta inteira${SIMULAR ? ' (simulação)' : ''}; destino: ${DESTINO}`)
    const context = await chromium.launchPersistentContext(PERFIL, { channel: 'msedge', headless: false })
    try {
      await aguardarLogin(context)
      await baixarTudo(context)
    } finally {
      await context.close()
    }
    return
  }

  let mapa = lerMapa()
  if (SO) mapa = mapa.filter((r) => SO.includes(r.matricula))
  log(`${mapa.length} colaboradores; destino: ${DESTINO}`)

  const context = await chromium.launchPersistentContext(PERFIL, {
    channel: 'msedge',
    headless: false,
    acceptDownloads: true,
  })
  const resultados = []
  const novosLista = []
  try {
    await aguardarLogin(context)

    let proximo = 0
    let feitos = 0
    const trabalhar = async () => {
      while (proximo < mapa.length) {
        const r = mapa[proximo++]
        const total = { baixados: 0, pulados: 0, bytes: 0, novos: [] }
        let status = 'ok'
        let erro = ''
        if (!r.pasta_sharepoint) {
          status = 'sem_pasta'
        } else {
          try {
            await baixarPasta(context.request, `${RAIZ}/${r.pasta_sharepoint}`, path.join(DESTINO, nomeLocal(r.nome)), total)
          } catch (e) {
            status = 'erro'
            // Só a 1ª linha: o "Call log" do Playwright traz os cookies de sessão.
            erro = e.message.split('\n')[0]
          }
        }
        feitos++
        log(
          `[${feitos}/${mapa.length}] ${r.nome}: ${status}` +
            (status === 'sem_pasta' ? '' : ` — ${total.baixados} baixados, ${total.pulados} já existiam`) +
            (erro ? ` — ${erro}` : ''),
        )
        resultados.push({ ...r, status, ...total, erro })
        novosLista.push(...total.novos.map((n) => ({ matricula: r.matricula, ...n })))
      }
    }
    await Promise.all(Array.from({ length: PARALELO }, trabalhar))
  } finally {
    await context.close()
    const cab = ['matricula', 'nome', 'pasta_sharepoint', 'status', 'baixados', 'pulados', 'bytes', 'erro']
    const linhas = resultados
      .sort((a, b) => a.nome.localeCompare(b.nome))
      .map((r) => cab.map((c) => String(r[c] ?? '').replace(/;/g, ',')).join(';'))
    fs.writeFileSync(RELATORIO, '﻿' + [cab.join(';'), ...linhas].join('\r\n') + '\r\n')
    // Só o que esta execução baixou (mesmo se caiu no meio); a lista anterior fica de reserva.
    if (fs.existsSync(NOVOS)) fs.copyFileSync(NOVOS, NOVOS.replace(/\.csv$/, '.anterior.csv'))
    fs.writeFileSync(
      NOVOS,
      '﻿' +
        ['matricula;arquivo_relativo;tamanho;baixado_em', ...novosLista.map((n) => [n.matricula, n.arquivo.replace(/;/g, ','), n.tamanho, n.baixado_em].join(';'))].join('\r\n') +
        '\r\n',
    )
    const soma = (k) => resultados.reduce((s, r) => s + (r[k] || 0), 0)
    const cont = (s) => resultados.filter((r) => r.status === s).length
    log(
      `Fim: ${cont('ok')} ok, ${cont('erro')} com erro, ${cont('sem_pasta')} sem pasta; ` +
        `${soma('baixados')} arquivos baixados (${(soma('bytes') / 1048576).toFixed(1)} MB), ${soma('pulados')} pulados. ` +
        `Relatório: ${RELATORIO}`,
    )
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
