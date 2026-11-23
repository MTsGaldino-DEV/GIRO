import { chromium } from 'playwright';
import { createInterface } from 'node:readline';

// Interactive local browser, controlled through this process's stdin only.
// No public debugging port, credentials, cookies or tokens are exported.
const browser = await chromium.launch({ channel: 'chrome', headless: false });
const page = await browser.newPage({ viewport: null });
await page.goto('https://www.behance.net/', { waitUntil: 'domcontentloaded' });
console.log('READY: Chrome isolado aberto para login no Behance.');
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
let queue = Promise.resolve();
lines.on('line', line => {
  queue = queue.then(async () => {
    try {
      const request = JSON.parse(line);
      const action = new (Object.getPrototypeOf(async function () {}).constructor)('browser', 'page', request.code);
      const result = await action(browser, page);
      console.log(JSON.stringify({ id: request.id, ok: true, result: result ?? null }));
    } catch (error) { console.log(JSON.stringify({ ok: false, error: error.message })); }
  });
});
browser.on('disconnected', () => { lines.close(); process.exit(0); });
