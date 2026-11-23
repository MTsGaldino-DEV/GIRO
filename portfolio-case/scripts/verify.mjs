import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const filename = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!filename.startsWith(root) || !types[path.extname(filename)]) throw new Error('Invalid path');
    const content = await readFile(filename);
    res.writeHead(200, { 'Content-Type': types[path.extname(filename)] });
    res.end(content);
  } catch { res.writeHead(404); res.end('Not found'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
let checks = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
  const errors = [];
  const external = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => { if (!req.url().startsWith(base) && !req.url().startsWith('data:')) external.push(req.url()); });
  const response = await page.goto(base);
  assert.equal(response.status(), 200);
  assert.match(await page.title(), /GIRO.*Full Stack/i); checks++;
  for (const link of await page.locator('a[href^="#"]').all()) {
    const href = await link.getAttribute('href');
    if (href !== '#') assert.equal(await page.locator(href).count(), 1, `Missing anchor ${href}`);
  } checks++;
  await page.getByRole('tab', { name: 'Radar', exact: true }).click();
  assert.equal(await page.getByRole('tab', { name: 'Radar', exact: true }).getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('#radar-panel').isVisible(), true);
  await page.getByRole('button', { name: 'Críticos', exact: true }).click();
  assert.equal(await page.locator('#radar-rows tr:not([hidden])').count(), 1);
  await page.getByRole('button', { name: 'Todos', exact: true }).click();
  assert.equal(await page.locator('#radar-rows tr:not([hidden])').count(), 5); checks++;
  await page.getByRole('tab', { name: 'Perfil', exact: true }).click();
  assert.equal(await page.locator('#perfil-panel').isVisible(), true);
  await page.getByRole('tab', { name: 'Perfil', exact: true }).press('Home');
  assert.equal(await page.getByRole('tab', { name: 'Dashboard', exact: true }).getAttribute('aria-selected'), 'true'); checks++;
  await page.locator('#architecture-backend').click();
  assert.equal(await page.locator('#architecture-backend').getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#architecture-detail').innerText(), /PostgreSQL/); checks++;
  for (const width of [1440, 768, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow at ${width}`);
  } checks++;
  await page.getByRole('button', { name: 'Abrir navegação' }).click();
  assert.equal(await page.locator('#site-nav').isVisible(), true);
  await page.locator('#site-nav').getByRole('link', { name: 'Engenharia', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Abrir navegação' }).getAttribute('aria-expanded'), 'false'); checks++;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), 'auto'); checks++;
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []); checks++;
  const nojs = await browser.newPage({ javaScriptEnabled: false });
  await nojs.goto(base);
  assert.equal(await nojs.locator('#engenharia h2').isVisible(), true);
  assert.equal(await nojs.locator('#dashboard-panel').isVisible(), true); checks++;
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.getByRole('tab', { name: 'Radar', exact: true }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  assert.equal(await page.locator('#dashboard-panel').isVisible(), true);
  assert.equal(await page.locator('.technical-decisions details[open]').count(), 4);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  assert.equal(await page.locator('#radar-panel').isVisible(), true);
  assert.equal(await page.locator('.technical-decisions details[open]').count(), 1); checks++;
  const direct = await browser.newPage();
  await direct.goto(new URL('../index.html', import.meta.url).href);
  await direct.evaluate(() => document.fonts.ready);
  assert.equal(await direct.evaluate(() => document.fonts.check('400 16px Plex')), true);
  await direct.getByRole('tab', { name: 'Radar', exact: true }).click();
  assert.equal(await direct.locator('#radar-panel').isVisible(), true); checks++;
  console.log(`PASS: ${checks} verificações; desktop, tablet, mobile, teclado e sem JS; sem erros ou requests externos.`);
  if (process.argv.includes('--artifacts')) {
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(base);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(root, 'assets/mockups/portfolio-desktop.png'), fullPage: true });
    await page.locator('.hero').screenshot({ path: path.join(root, 'assets/mockups/portfolio-capa.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(root, 'assets/mockups/portfolio-mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1050 });
    const pdf = await page.pdf({ path: path.join(root, 'GIRO-Portfolio-Full-Stack.pdf'), format: 'A4', printBackground: true, preferCSSPageSize: true, tagged: true });
    assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length, 8, 'O PDF deve ter 8 páginas, sem continuação solta.');
    console.log('PDF validado com 8 páginas; capa e capturas desktop/mobile gerados.');
  }
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
