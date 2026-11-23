import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'assets/behance');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 }, deviceScaleFactor: 1 });
  await page.goto(new URL('../index.html', import.meta.url).href);
  await page.evaluate(() => document.fonts.ready);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addStyleTag({ content: '.site-header,.site-footer,.skip-link,.button,.demo-tabs,.architecture-header>span{display:none!important}.hero-topline{padding-top:10px}.section-pad{padding-block:100px}' });
  await page.locator('.technical-decisions details').evaluateAll(details => details.forEach(detail => { detail.open = true; }));
  const sections = [
    ['.hero', '01-abertura.png'],
    ['.project-section', '02-contexto.png'],
    ['.product-section', '03-produto.png'],
    ['.engineering-section', '04-engenharia.png'],
    ['.workflow-section', '05-processo.png'],
    ['.identity-section', '06-identidade.png'],
    ['.delivery-section', '07-entregas.png'],
    ['.closing-section', '08-encerramento.png'],
  ];
  for (const [selector, filename] of sections) {
    await page.locator(selector).screenshot({ path: path.join(output, filename) });
    console.log(filename);
  }
  await page.setViewportSize({ width: 808, height: 632 });
  await page.evaluate(() => {
    document.body.innerHTML = `<main class="behance-cover"><div class="cover-top"><span>APPWEB / FULL STACK DEVELOPMENT</span><img src="assets/branding/simbolo-giro-mono.svg" alt="" width="55" height="55"></div><div class="cover-middle"><span class="cover-project">GIRO</span><h1>Do processo<br>ao produto.</h1><p>Desenvolvimento full stack</p></div><div class="cover-bottom"><span>PRODUTO · INTERFACE · ENGENHARIA</span><span>2026</span></div></main>`;
  });
  await page.addStyleTag({ content: `body{margin:0}.behance-cover{height:632px;width:808px;padding:45px 54px;background:radial-gradient(ellipse at 90% 20%,#1F3D39,#132523 65%,#09130F);color:#fff;display:flex;flex-direction:column;justify-content:space-between}.cover-top{display:flex;align-items:center;justify-content:space-between;color:#4FB3A6;font-size:12px;letter-spacing:1.5px}.cover-top img{filter:brightness(0) invert(1);opacity:.85}.cover-project{font-size:25px;letter-spacing:8px;color:#4FB3A6}.cover-middle h1{font-size:82px;line-height:1.03;letter-spacing:-4px;font-weight:500;margin-top:12px}.cover-middle p{font-size:22px;color:#C5CBD1;margin-top:24px}.cover-bottom{display:flex;justify-content:space-between;border-top:1px solid rgb(255 255 255 / .2);padding-top:18px;font-size:11px;letter-spacing:1.4px;color:#C5CBD1}` });
  await page.screenshot({ path: path.join(output, 'capa-behance.png') });
  await writeFile(path.join(output, 'publicacao.json'), JSON.stringify({
    titulo: 'GIRO — Saúde do Trabalho e Gestão de Requisitos',
    descricao: 'GIRO é uma aplicação web para gestão de requisitos ocupacionais. Este case apresenta o desenvolvimento de ponta a ponta: entendimento do processo, interface, regras de negócio no PostgreSQL, controle de acesso, integrações e automações. Next.js, React, TypeScript e Supabase conectam o vencimento de cada exame a uma tarefa com responsável, etapa e prazo. As interfaces desta apresentação são composições demonstrativas com dados fictícios, baseadas nos fluxos implementados. Não são capturas do ambiente de produção.',
    categorias: ['Programação', 'Interface e exp. do usuário', 'Web design'],
    tags: ['Full Stack Development', 'Web Development', 'Next.js', 'React', 'TypeScript', 'PostgreSQL', 'Supabase', 'Dashboard', 'Product Design', 'Software Engineering'],
    ferramentas: ['Next.js', 'React', 'TypeScript', 'PostgreSQL', 'Supabase', 'Vercel'],
    imagens: sections.map(([, filename]) => filename),
    capa: 'capa-behance.png',
  }, null, 2) + '\n');
  console.log('8 pranchas, capa 808×632 e metadados exportados.');
} finally { await browser.close(); }
