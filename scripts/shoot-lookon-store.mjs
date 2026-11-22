/**
 * 过目（Lookon）Chrome 扩展 —— 商店截图 + 上架前冒烟测试
 *
 * Run: node scripts/shoot-lookon-store.mjs
 *      LOOKON_HEADED=1 node scripts/shoot-lookon-store.mjs   # 有头模式
 * Out: artifacts/lookon-store/*.png  (1280x800，Chrome 商店规格)
 *
 * 做三件事：
 *  1. 上架前最便宜的验证：扩展能不能被 Chrome 正常加载、service worker / 侧栏有没有报错
 *  2. 起一个本地文章页，让侧栏读到「真实页面」状态再截图（否则侧栏显示「受限页面」）
 *  3. 截侧栏 + 弹窗，合成 1280x800 的商店图
 *
 * Chrome ≥142 已彻底移除 --load-extension（连 --disable-features 回退路也堵了），
 * 官方路径是 CDP 的 Extensions.loadUnpacked，见 launchWithExtension 里的注释。
 */
import { mkdirSync, writeFileSync, readFileSync, rmSync, mkdtempSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import http from 'node:http';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXT = join(root, 'extensions', 'lookon');
const OUT = join(root, 'artifacts', 'lookon-store');
mkdirSync(OUT, { recursive: true });

// playwright-core 装在隔离目录（项目 node_modules 里那份是残缺的）；用系统 Chrome，不下载浏览器
const PW_CANDIDATES = [
  join(root, '.tools', 'pw-core', 'node_modules', 'playwright-core', 'index.js'),
  'playwright',
  'playwright-core',
];
async function loadPlaywright() {
  for (const c of PW_CANDIDATES) {
    try {
      // ESM 动态 import 绝对路径在 Windows 上要转 file:// URL，否则 "E:" 被当成协议名
      const spec = c.includes(':') && !c.startsWith('file:') ? pathToFileURL(c).href : c;
      const mod = await import(spec);
      const pw = mod.chromium ? mod : mod.default;
      if (pw?.chromium) return pw;
    } catch (e) {
      log(`playwright 候选不可用: ${c} (${e.message})`);
    }
  }
  throw new Error('找不到可用的 playwright-core');
}
const { chromium } = await loadPlaywright();

const WIDE = { width: 1280, height: 800 };
const PANEL = { width: 400, height: 800 };
const POPUP = { width: 400, height: 600 };

const log = (...a) => console.log('[lookon]', ...a);
const problems = [];
const facts = {};

/** 本地文章页：让侧栏有真实标题/正文可读 */
function startArticleServer() {
  const html = `<!doctype html><html lang="zh"><head><meta charset="utf-8">
    <title>城市里的夜晚，正在悄悄变安静</title>
    <style>
      body{font-family:'Georgia','Songti SC',serif;max-width:680px;margin:60px auto;padding:0 24px;color:#1c1c1c;line-height:1.9}
      h1{font-size:34px;line-height:1.35;margin:0 0 18px}
      .meta{color:#888;font-size:13px;margin-bottom:34px}
      p{margin:0 0 22px;font-size:17px}
    </style></head><body>
    <h1>城市里的夜晚，正在悄悄变安静</h1>
    <div class="meta">过目 · 科技与城市观察 · 2026-11-22</div>
    <p>过去十年里，一座两千万人口的城市的夜间噪音下降了将近三分之一。降幅并不是均匀发生的——它集中在那些新划定的低噪区，以及夜间物流完成干线转运之后的那几个小时。</p>
    <p>研究者把原因拆成三块：更安静的高架与路面材料、更晚的城市照明调度，以及一批把「噪声」纳入考核的街道改造项目。前两项是技术，第三项是制度。</p>
    <p>真正有意思的是人群的适应速度。连续七个晚上的低噪区试点之后，居民对同一分贝的主观投诉下降了 41%，比噪声计上的降幅高出近一倍。换句话说，让城市安静下来，靠的不是把分贝压到零，而是先让人重新校准耳朵。</p>
    <p>这件事对做产品的人也有点启发：当一个指标被公开、被讨论、被纳入日常管理，它就不再只是仪表盘上的数字，而会变成集体感知的一部分。</p>
    </body></html>`;
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}/article` });
    });
  });
}

/** 载入扩展，拿 extension id
 *  Chrome ≥142 已彻底移除 --load-extension（连 --disable-features 那条回退路也堵了），
 *  官方路径是 CDP 的 Extensions.loadUnpacked：
 *    1. --enable-unsafe-extension-debugging（Playwright 自带 --remote-debugging-pipe）
 *    2. 浏览器级 CDP 会话发 Extensions.loadUnpacked
 *  另外 Playwright 默认给 Chromium 传 --disable-extensions，会把扩展整个禁掉，必须摘掉。
 */
async function launchWithExtension(headless) {
  const userDataDir = mkdtempSync(join(process.env.TEMP || '.', 'lookon-shot-'));
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chrome',
    headless,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      // Playwright 自己管 --remote-debugging-pipe，不能手动再传
      '--enable-unsafe-extension-debugging',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
    viewport: WIDE,
  });

  let extensionId = null;
  const browser = ctx.browser();
  if (browser) {
    const cdp = await browser.newBrowserCDPSession();
    try {
      const res = await cdp.send('Extensions.loadUnpacked', { path: EXT });
      extensionId = res.id;
      log(`Extensions.loadUnpacked 成功, id=${extensionId}`);
    } catch (e) {
      log(`Extensions.loadUnpacked 失败: ${e.message}`);
    }
  } else {
    log('ctx.browser() 返回 null（persistent context），改用 profile 兜底');
  }

  // 扩展装上后，MV3 的 service worker 会自己起来
  let sw = null;
  for (let i = 0; i < 40 && !sw; i++) {
    [sw] = ctx.serviceWorkers();
    if (!sw) await ctx.waitForEvent('serviceworker', { timeout: 1000 }).catch(() => null);
  }

  if (!extensionId) extensionId = readExtensionIdFromProfile(userDataDir);
  if (!extensionId) {
    await ctx.close();
    rmSync(userDataDir, { recursive: true, force: true });
    return { ctx: null, sw: null, userDataDir };
  }
  if (!sw) log('扩展已加载但没抓到 service worker（MV3 SW 是懒启动的）');
  return { ctx, sw, extensionId, userDataDir };
}

/** 从 Chrome profile 里读扩展 ID */
function readExtensionIdFromProfile(userDataDir) {
  try {
    const prefs = join(userDataDir, 'Default', 'Preferences');
    if (!existsSync(prefs)) return null;
    const json = JSON.parse(readFileSync(prefs, 'utf8'));
    const ids = Object.keys(json?.extensions?.settings || {});
    return ids.length ? ids[0] : null;
  } catch (e) {
    log(`读 profile 失败: ${e.message}`);
    return null;
  }
}

/** 抓 service worker 的 console 报错 —— manifest/脚本级错误的唯一来源 */
function watchWorker(sw) {
  const errors = [];
  if (!sw) return errors;
  sw.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text());
      problems.push(`service worker console error: ${m.text()}`);
    }
  });
  sw.on('pageerror', (e) => {
    errors.push(String(e));
    problems.push(`service worker pageerror: ${e}`);
  });
  return errors;
}

/** 把面板截图贴到 1280x800 画布上，做成商店图 */
async function compose(browser, panelPath, outPath, mode, heading) {
  const b64 = readFileSync(panelPath).toString('base64');
  const page = await browser.newPage({ viewport: WIDE, deviceScaleFactor: 1 });
  await page.setContent(
    `<!doctype html><html><body style="margin:0;width:${WIDE.width}px;height:${WIDE.height}px;
       background:#eef3f0;font-family:'Segoe UI','Microsoft YaHei',sans-serif;">
       <canvas id="c" width="${WIDE.width}" height="${WIDE.height}"></canvas>
       <script>
       const img = new Image();
       img.onload = () => {
         const c = document.getElementById('c').getContext('2d');
         const W = ${WIDE.width}, H = ${WIDE.height};
         c.fillStyle = '#eef3f0'; c.fillRect(0,0,W,H);
         // 浏览器窗口示意
         const bx = 40, by = 40, bw = W - 80, bh = H - 80;
         c.save();
         c.shadowColor = 'rgba(16,42,32,.22)'; c.shadowBlur = 30; c.shadowOffsetY = 10;
         c.fillStyle = '#ffffff'; roundRect(c, bx, by, bw, bh, 12); c.fill();
         c.restore();
         // 顶部地址栏
         c.fillStyle = '#f1f5f3'; roundRect(c, bx, by, bw, 42, 12); c.fill();
         c.fillStyle = '#ffffff'; c.fillRect(bx, by+22, bw, 20);
         c.strokeStyle = '#dfe7e3'; c.lineWidth = 1;
         c.strokeRect(bx+0.5, by+0.5, bw-1, bh-1);
         ['#f2645a','#f7bd4e','#5bc46a'].forEach((col,i)=>{
           c.fillStyle=col; c.beginPath(); c.arc(bx+22+i*20, by+21, 6, 0, Math.PI*2); c.fill();
         });
         c.fillStyle='#8a9a93'; c.font='13px "Segoe UI"'; c.textBaseline='middle'; c.textAlign='left';
         c.fillText('https://example.com/article', bx+96, by+21);
         // 左侧：文章示意
         let y = by + 92;
         c.fillStyle='#1f2d28'; c.font='600 27px "Segoe UI"';
         c.fillText('${heading}', bx+46, y);
         y += 50;
         c.fillStyle='#c6d3cd';
         [540, 500, 580, 460, 520].forEach(w=>{ c.fillRect(bx+46, y, w, 11); y += 27; });
         // 右侧：面板贴图
         const ph = 660;
         const pw = img.width / img.height * ph;
         const px = bx + bw - pw - 14;
         const py = by + 32;
         c.save();
         c.shadowColor='rgba(16,42,32,.30)'; c.shadowBlur=24; c.shadowOffsetX=-8; c.shadowOffsetY=0;
         c.fillStyle='#fff'; roundRect(c, px, py, pw, ph, 10); c.fill();
         c.restore();
         c.save();
         roundRect(c, px, py, pw, ph, 10); c.clip();
         c.drawImage(img, px, py, pw, ph);
         c.restore();
         function roundRect(c,x,y,w,h,r){
           c.beginPath();
           c.moveTo(x+r,y); c.arcTo(x+w,y,x+w,y+h,r); c.arcTo(x+w,y+h,x,y+h,r);
           c.arcTo(x,y+h,x,y,r); c.arcTo(x,y,x+w,y,r); c.closePath();
         }
         window.__done = true;
       };
       img.src = 'data:image/png;base64,${b64}';
       </script></body></html>`,
  );
  await page.waitForFunction(() => window.__done === true, { timeout: 15000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: outPath });
  await page.close();
  log(`composed ${outPath}`);
}

const headless = process.env.LOOKON_HEADED !== '1';
let launched = await launchWithExtension(headless);
if (!launched.ctx && !launched.extensionId) {
  problems.push('headless 下扩展没加载起来，改用有头模式重试');
  log('headless 加载失败，改用有头模式');
  launched = await launchWithExtension(false);
}
if (!launched.ctx) {
  console.error('[lookon] 扩展在 headless 和 headed 下都没能加载，放弃截图');
  console.error('[lookon] 问题：', problems);
  process.exit(1);
}

const { ctx, extensionId } = launched;
const workerErrors = watchWorker(launched.sw);
facts.extensionId = extensionId;
facts.chromeVersion = ctx.browser()?.version?.() || 'unknown';

const { server, url: articleUrl } = await startArticleServer();
log(`本地文章页: ${articleUrl}`);

// 文章页（会作为「当前活动页」被侧栏读到）
const article = await ctx.newPage();
await article.goto(articleUrl, { waitUntil: 'domcontentloaded' });

// 侧栏
const panel = await ctx.newPage();
await panel.setViewportSize(PANEL);
const panelErrors = [];
panel.on('console', (m) => {
  if (m.type() === 'error') {
    panelErrors.push(m.text());
    problems.push(`sidepanel console error: ${m.text()}`);
  }
});
panel.on('pageerror', (e) => {
  panelErrors.push(String(e));
  problems.push(`sidepanel pageerror: ${e}`);
});
await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`, { waitUntil: 'domcontentloaded' });

// 让文章页成为活动页；侧栏 4 秒轮询会自己刷新上下文
await article.bringToFront();
await panel.waitForTimeout(6000);
const headerText = await panel.locator('body').innerText().catch(() => '');
facts.panelHeader = headerText.split('\n').filter(Boolean).slice(0, 3).join(' | ');
log('侧栏当前状态:', facts.panelHeader);

// 关键：侧栏页必须留在后台，切到前台会让「当前活动页」变成侧栏自己 → 又变回「受限页面」
await panel.waitForTimeout(400);
await panel.screenshot({ path: join(OUT, 'raw-sidepanel.png') });
log('raw sidepanel captured');

// 弹窗
const popup = await ctx.newPage();
await popup.setViewportSize(POPUP);
await popup.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: 'domcontentloaded' });
await popup.waitForTimeout(1500);
await popup.screenshot({ path: join(OUT, 'raw-popup.png') });
log('raw popup captured');

// 一键启用公共通道 + 试一次总结（顺带验证免 Key 通道在本机能不能真跑通）
try {
  const oneTap = panel.locator('button:has-text("一键启用")').first();
  if (await oneTap.count()) {
    await oneTap.click({ timeout: 8000 });
    log('已点击「一键启用」');
    await panel.waitForTimeout(2500);
  } else {
    facts.oneTap = '未找到「一键启用」按钮';
  }
  const input = panel.locator('textarea, input[type="text"]').first();
  if (await input.count()) {
    await input.fill('用三句话总结这篇文章');
    await input.press('Enter');
    log('已发起一次总结请求，等待回复…');
    await panel.waitForTimeout(25000);
    const txt = await panel.locator('body').innerText().catch(() => '');
    facts.summaryRan = txt.includes('总结') || txt.length > 400;
    facts.summarySnippet = txt.slice(0, 300);
    await panel.screenshot({ path: join(OUT, 'raw-sidepanel-summary.png') });
    log('总结截图已存');
  }
} catch (e) {
  facts.oneTapError = e.message;
  log('公共通道联调失败（不影响上架）:', e.message);
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
await compose(browser, join(OUT, 'raw-sidepanel.png'), join(OUT, 'lookon-sidepanel-1280x800.png'), 'panel', '城市里的夜晚，正在悄悄变安静');
await compose(browser, join(OUT, 'raw-popup.png'), join(OUT, 'lookon-popup-1280x800.png'), 'popup', '过目 Lookon');
if (existsSync(join(OUT, 'raw-sidepanel-summary.png'))) {
  await compose(browser, join(OUT, 'raw-sidepanel-summary.png'), join(OUT, 'lookon-summary-1280x800.png'), 'panel', '城市里的夜晚，正在悄悄变安静');
}
await browser.close();

await ctx.close();
server.close();
rmSync(launched.userDataDir, { recursive: true, force: true });

const report = { ...facts, workerErrors, panelErrors, problems, out: OUT };
writeFileSync(join(OUT, 'smoke-report.json'), JSON.stringify(report, null, 2));

log('--- 冒烟结果 ---');
log('worker errors:', workerErrors.length, '| panel errors:', panelErrors.length);
if (problems.length) {
  console.log('[lookon] 发现问题：');
  for (const p of problems) console.log('  -', p);
} else {
  log('无 console 报错');
}
log('输出目录:', OUT);
