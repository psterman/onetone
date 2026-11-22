/**
 * 本地预览截图：把 website/ 目录起个静态服务，截过目隐私政策页
 * Run: node scripts/shoot-lookon-privacy.mjs
 */
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(root, 'website');
const OUT = join(root, 'artifacts', 'lookon-store');
mkdirSync(OUT, { recursive: true });

const PW = join(root, '.tools', 'pw-core', 'node_modules', 'playwright-core', 'index.js');
const pwMod = await import(pathToFileURL(PW).href);
const { chromium } = pwMod.chromium ? pwMod : pwMod.default;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.json': 'application/json',
};

const server = createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  const rel = url === '/' ? 'index.html' : url.replace(/^\//, '');
  const file = join(SITE, rel);
  if (!existsSync(file)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404');
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
console.log('[privacy] 本地服务 http://127.0.0.1:' + port);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto(`http://127.0.0.1:${port}/lookon-privacy.html`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
await page.screenshot({ path: join(OUT, 'privacy-lookon-1280x900.png'), fullPage: false });
await page.screenshot({ path: join(OUT, 'privacy-lookon-full.png'), fullPage: true });

const text = await page.locator('body').innerText();
console.log('[privacy] 正文长度', text.length, '字');
for (const kw of ['隐私政策', 'Kilo', 'Pollinations', '本机 AI', 'chrome.storage.local', '每 4 秒', '剪藏']) {
  console.log(`  ${text.includes(kw) ? '✓' : '✗'} ${kw}`);
}
console.log('[privacy] console errors:', errors.length, errors.slice(0, 3));

await browser.close();
server.close();
