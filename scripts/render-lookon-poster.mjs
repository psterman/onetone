/**
 * 过目 Lookon —— 宣传海报渲染
 *
 * Run: node scripts/render-lookon-poster.mjs [--size 1400x560]
 *      node scripts/render-lookon-poster.mjs --size 440x280
 *
 * Out:
 *   design-mock/lookon-promo/poster-<W>x<H>.html          自包含 HTML（图标已内联 base64，可直接分享/打开）
 *   artifacts/lookon-promo/lookon-promo-<W>x<H>.png       1x 实际尺寸
 *   artifacts/lookon-promo/lookon-promo-<W2>x<H2>.png     2x
 *
 * 模板按尺寸分文件：design-mock/lookon-promo/poster-<W>x<H>.template.html
 * 依赖：playwright-core + 系统 Chrome（不下载浏览器）。
 * 本机项目 node_modules 里那份 playwright-core 是残缺的，用 .tools/pw-core 那份干净副本。
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(root, 'design-mock', 'lookon-promo');
const OUT = join(root, 'artifacts', 'lookon-promo');
const ICON = join(root, 'extensions', 'lookon', 'icons', 'icon128.png');

const log = (...a) => console.log('[poster]', ...a);

// ---- 参数：--size WxH ----
const argv = process.argv.slice(2);
const sizeArg = (() => {
  const i = argv.indexOf('--size');
  return i >= 0 && argv[i + 1] ? argv[i + 1] : '1400x560';
})();
const m = /^(\d+)x(\d+)$/.exec(sizeArg);
if (!m) throw new Error(`--size 格式不对: ${sizeArg}（应该像 1400x560）`);
const W = Number(m[1]);
const H = Number(m[2]);
// 大尺寸不铺 3x（1400 的 3x 太大，用途覆盖不到）；小尺寸保留 3x 给商店/社交平台
const SCALES = W >= 1000 ? [1, 2] : [1, 2, 3];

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

mkdirSync(OUT, { recursive: true });

/**
 * 硬校验：出图前先证明版面没有溢出、品牌标真的加载了。
 * 这些都不能靠肉眼判断 —— 第一版就是消息区被裁掉 7px、肉眼扫过去没发现。
 */
async function assertLayout(page) {
  const report = await page.evaluate(() => {
    const r = (sel) => document.querySelector(sel).getBoundingClientRect();
    const body = document.querySelector('.panel-body');
    return {
      bodyClient: body.clientHeight,
      bodyScroll: body.scrollHeight,
      iconOk: document.querySelector('.brand-icon').naturalWidth > 0,
      copyTop: Math.round(r('.copy').top),
      copyBottom: Math.round(r('.copy').bottom),
      copyRight: Math.round(r('.copy').right),
      panelTop: Math.round(r('.panel-wrap').top),
      panelBottom: Math.round(r('.panel-wrap').bottom),
      panelLeft: Math.round(r('.panel-wrap').left),
      panelRight: Math.round(r('.panel-wrap').right),
    };
  });

  const fails = [];
  if (report.bodyScroll > report.bodyClient) {
    fails.push(`消息区内容溢出 ${report.bodyScroll - report.bodyClient}px（被裁掉了）`);
  }
  if (!report.iconOk) fails.push('品牌标没加载出来（data URI 失效）');
  if (report.copyBottom > H - 6) fails.push(`文案块超出画布下沿（bottom=${report.copyBottom}）`);
  if (report.copyTop < 6) fails.push(`文案块超出画布上沿（top=${report.copyTop}）`);
  if (report.copyRight > report.panelLeft - 8) fails.push('文案块和面板重叠了');
  if (report.panelBottom > H - 6) fails.push(`面板超出画布下沿（bottom=${report.panelBottom}）`);
  if (report.panelTop < 0) fails.push(`面板超出画布上沿（top=${report.panelTop}）`);
  if (report.panelRight > W - 6) fails.push(`面板超出画布右沿（right=${report.panelRight}）`);

  log('版面实测:', JSON.stringify(report));
  if (fails.length) {
    for (const f of fails) console.error(`[poster] 版面校验失败: ${f}`);
    throw new Error('版面校验失败，不出图');
  }
  log('版面校验通过');
}

// 1) 把品牌标内联成 data URI，产出自包含 HTML
const tplName = `poster-${W}x${H}.template.html`;
const tplPath = join(SRC, tplName);
if (!existsSync(tplPath)) throw new Error(`找不到模板: ${tplPath}`);
const iconB64 = readFileSync(ICON).toString('base64');
const tpl = readFileSync(tplPath, 'utf8');
if (!tpl.includes('__BRAND_ICON__')) throw new Error('模板里找不到 __BRAND_ICON__ 占位符');
const html = tpl.replaceAll('__BRAND_ICON__', `data:image/png;base64,${iconB64}`);
// 占位符必须被换干净，且 img 的 src 真的换成了 data URI（否则出图会是破图 + alt 文本）
if (html.includes('__BRAND_ICON__')) throw new Error('还有没替换掉的占位符');
if (!/<img class="brand-icon" src="data:image\/png;base64,[A-Za-z0-9+/=]+"/.test(html)) {
  throw new Error('品牌标 img 的 src 没被替换成 data URI');
}
const htmlPath = join(SRC, `poster-${W}x${H}.html`);
writeFileSync(htmlPath, html, 'utf8');
log('模板:', tplName, '→ 自包含 HTML:', htmlPath, `(${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);

// 2) 逐倍率出图
const browser = await chromium.launch({ channel: 'chrome', headless: true });

for (const s of SCALES) {
  const page = await browser.newPage({
    viewport: { width: W, height: H },
    deviceScaleFactor: s,
  });
  await page.emulateMedia({ media: 'screen', reducedMotion: 'reduce' });
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(250);
  await assertLayout(page);
  const out = join(OUT, `lookon-promo-${W * s}x${H * s}.png`);
  await page.screenshot({ path: out });
  await page.close();
  log('已输出', out);
}

await browser.close();
log('完成：', OUT);
