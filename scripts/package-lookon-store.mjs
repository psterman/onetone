/**
 * 过目 Lookon —— 商店包打包
 *
 * Run:
 *   node scripts/package-lookon-store.mjs           → Chrome Web Store
 *   node scripts/package-lookon-store.mjs --edge    → Microsoft Edge Add-ons
 *
 * Out:
 *   artifacts/lookon-store/lookon-<version>.zip
 *   artifacts/lookon-edge-store/lookon-edge-<version>.zip
 *
 * 打包前会做四道闸（任何一道不过就退出，不产出包）：
 *   1. manifest 校验：版本号 / 名称长度 / 描述长度 / 引用的文件都在
 *   2. 权限体检：不允许出现「http 全站」「全协议全站」以及无界的托管商通配（*.pages.dev/* 这类）
 *   3. 密钥扫描：扩展包里不允许出现硬编码的 app 级密钥 / 私钥
 *   4. zip 自检：manifest.json 必须在根、排除项确实没进去
 *
 * Chrome / Edge 商店都要求 manifest.json 位于 zip 根目录，且包内不能有测试文件。
 * Edge 与 Chrome 共用同一源码树；--edge 只换产物路径与包名，便于分店提交。
 * Partner Center / CWS 语言识别依赖 default_locale + _locales + __MSG_* 占位符。
 */
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, cpSync, rmSync, existsSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const isEdge = process.argv.includes('--edge');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXT = join(root, 'extensions', isEdge ? 'lookon-edge' : 'lookon');
const OUT = join(root, 'artifacts', isEdge ? 'lookon-edge-store' : 'lookon-store');
const STAGE = join(tmpdir(), `lookon-pkg-${isEdge ? 'edge-' : ''}${Date.now()}`);

const log = (...a) => console.log('[pkg]', ...a);
const fails = [];
const fail = (m) => {
  fails.push(m);
  console.log('  ✗', m);
};
const ok = (m) => console.log('  ✓', m);

const MSG_RE = /^__MSG_([A-Za-z0-9_]+)__$/;
function msgKey(v) {
  const m = String(v || '').match(MSG_RE);
  return m ? m[1] : '';
}
function loadLocaleMessages(locale) {
  const p = join(EXT, '_locales', locale, 'messages.json');
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch (e) {
    fail(`_locales/${locale}/messages.json 不是合法 JSON: ${e.message}`);
    return null;
  }
}
function resolveMsg(field, messages, locale) {
  const key = msgKey(field);
  if (!key) return { text: String(field || ''), viaMsg: false };
  const entry = messages && messages[key];
  const text = entry && typeof entry.message === 'string' ? entry.message : '';
  if (!text) fail(`${locale} 缺少 messages.${key}.message（manifest 引用 __MSG_${key}__）`);
  return { text, viaMsg: true, key };
}

/* ---------- 1. manifest 校验 ---------- */
log('1) manifest 校验');
const manifestRaw = readFileSync(join(EXT, 'manifest.json'), 'utf8');
let manifest;
try {
  manifest = JSON.parse(manifestRaw);
} catch (e) {
  console.error('manifest.json 不是合法 JSON:', e.message);
  process.exit(1);
}
if (manifest.manifest_version !== 3) fail(`manifest_version 应为 3，实际 ${manifest.manifest_version}`);
else ok('manifest_version = 3');

const ver = String(manifest.version || '');
if (!/^\d+(\.\d+){0,3}$/.test(ver)) fail(`version "${ver}" 不是合法版本号`);
else ok(`version = ${ver}`);

const defaultLocale = String(manifest.default_locale || '').trim();
if (!defaultLocale) fail('缺少 default_locale（Edge Partner Center 语言识别需要）');
else if (defaultLocale !== 'zh_CN') fail(`default_locale 应为 zh_CN（默认中文），实际 "${defaultLocale}"`);
else ok(`default_locale = ${defaultLocale}`);

const defaultMessages = defaultLocale ? loadLocaleMessages(defaultLocale) : null;
if (defaultLocale && !defaultMessages) fail(`缺少 _locales/${defaultLocale}/messages.json`);
else if (defaultMessages) ok(`_locales/${defaultLocale}/messages.json 可读`);

const enMessages = loadLocaleMessages('en');
if (!enMessages) fail('缺少 _locales/en/messages.json（英文 listing / 浏览器回退）');
else ok('_locales/en/messages.json 可读');

for (const [field, label] of [
  [manifest.name, 'name'],
  [manifest.description, 'description'],
]) {
  if (!msgKey(field)) fail(`${label} 应为 __MSG_*__ 占位符（硬编码字符串时 Partner Center 无法识别语言）`);
}
const nameRes = resolveMsg(manifest.name, defaultMessages, defaultLocale || '?');
const shortRes = resolveMsg(manifest.short_name || '', defaultMessages, defaultLocale || '?');
const descRes = resolveMsg(manifest.description, defaultMessages, defaultLocale || '?');
if (nameRes.viaMsg && descRes.viaMsg) ok('name / description 为 __MSG_ 占位符且 default_locale 有对应 message');

const nameLen = [...nameRes.text].length;
if (nameLen > 45) fail(`name 超过 45 字符（${nameLen}）`);
else if (nameRes.text) ok(`name ${nameLen}/45 字符（${nameRes.viaMsg ? defaultLocale : 'literal'}）`);

const shortLen = [...shortRes.text].length;
if (shortRes.text && shortLen > 12) fail(`short_name 超过 12 字符（${shortLen}）`);
else if (shortRes.text) ok(`short_name ${shortLen}/12 字符`);

const descLen = [...descRes.text].length;
if (descLen > 132) fail(`description 超过 132 字符（${descLen}）`);
else if (descRes.text) ok(`description ${descLen}/132 字符`);

// Partner Center 扫每个 locale 的 name/description key；两边都要有。
for (const [locale, msgs] of [
  [defaultLocale, defaultMessages],
  ['en', enMessages],
]) {
  if (!msgs) continue;
  for (const key of [nameRes.key, descRes.key].filter(Boolean)) {
    if (!msgs[key] || typeof msgs[key].message !== 'string' || !msgs[key].message.trim()) {
      fail(`_locales/${locale}/messages.json 缺少 ${key}`);
    }
  }
}

const referenced = [
  manifest.background?.service_worker,
  manifest.side_panel?.default_path,
  ...Object.values(manifest.icons || {}),
  ...Object.values(manifest.action?.default_icon || {}),
  ...(manifest.content_scripts || []).flatMap((c) => c.js || []),
].filter(Boolean);
const missing = referenced.filter((f) => !existsSync(join(EXT, f)));
if (missing.length) fail(`manifest 引用的文件不存在：${missing.join(', ')}`);
else ok(`${referenced.length} 个被引用文件全部存在`);

/* ---------- 2. 权限体检 ---------- */
log('2) 权限体检');
const hosts = manifest.host_permissions || [];
const optionalHosts = manifest.optional_host_permissions || [];
const FORBIDDEN_HOSTS = [
  { pat: /^http:\/\/\*\/\*$/, why: 'http://*/*（全站明文 HTTP）' },
  { pat: /^\*:\/\/\*\/\*$/, why: '*://*/*（全站全协议）' },
  { pat: /^<all_urls>$/, why: '<all_urls>' },
];
for (const h of hosts) {
  const hit = FORBIDDEN_HOSTS.find((f) => f.pat.test(h));
  if (hit) fail(`host_permissions 含 ${hit.why}`);
  if (/\*\.[a-z0-9-]+\.(dev|app|com)\/\*/i.test(h) && /pages\.dev/i.test(h)) {
    fail(`host_permissions 含无界通配 ${h}（整个托管商域名空间）`);
  }
}
// Store-safe optional hosts. Dev tree may also list http-all / all_urls for local shot — stripped in staged zip.
const OPTIONAL_HOST_ALLOW = new Set([
  'https://*/*',
  'https://my.onetone.app/*',
  'https://onetone.pages.dev/*',
]);
const optionalForStore = optionalHosts.filter((h) => OPTIONAL_HOST_ALLOW.has(h));
const optionalStripped = optionalHosts.filter((h) => !OPTIONAL_HOST_ALLOW.has(h));
if (optionalStripped.length) {
  ok(
    `optional 将剥离后入包：${JSON.stringify(optionalStripped)} → 保留 ${JSON.stringify(optionalForStore)}`
  );
}
for (const h of optionalForStore) {
  const hit = FORBIDDEN_HOSTS.find((f) => f.pat.test(h));
  if (hit) fail(`optional_host_permissions 含 ${hit.why}`);
}
if (!optionalForStore.includes('https://*/*')) {
  fail('商店包 optional_host_permissions 至少应保留 https://*/*');
}
if (!fails.length) {
  ok(`${hosts.length} 条 host_permissions 未触发硬伤规则`);
  ok(`optional_host_permissions(入包) = ${JSON.stringify(optionalForStore)}`);
} else ok('（上面有失败项）');

// 通配的 pages.dev 也要在 content_scripts 里查一遍
for (const cs of manifest.content_scripts || []) {
  for (const m of cs.matches || []) {
    if (/\*\.[a-z0-9-]+\/.*\*/i.test(m) && /pages\.dev/i.test(m)) {
      fail(`content_scripts.matches 含无界通配 ${m}`);
    }
  }
}

/* ---------- 3. 密钥扫描 ---------- */
log('3) 密钥扫描');
const SECRET_PATTERNS = [
  { re: /2thryby66wxi53sk/, why: '讯飞 ACCESS_KEY_ID' },
  { re: /zsak6eadrbawz683wf5r3m2snrwj868r/, why: '讯飞 ACCESS_KEY_SECRET' },
  { re: /GM3LOOMY/, why: '讯飞 APP_ID' },
  { re: /ACCESS_KEY_SECRET\s*=\s*['"][^'"]{8,}['"]/, why: '硬编码 ACCESS_KEY_SECRET' },
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, why: '私钥' },
  {
    re: /(apiKey|api_key|client_secret|app_secret|appSecret)\s*[:=]\s*['"][A-Za-z0-9_\-]{12,}['"]/i,
    why: '硬编码 api key / secret',
    allow: ['anonymous', 'none', 'noauth'],
  },
];

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const allFiles = walk(EXT);
const textFiles = allFiles.filter((f) => /\.(js|mjs|json|html|css|md|txt)$/i.test(f));
const secretHits = [];
for (const f of textFiles) {
  const src = readFileSync(f, 'utf8');
  for (const { re, why, allow = [] } of SECRET_PATTERNS) {
    const m = src.match(re);
    if (!m) continue;
    if (allow.some((a) => m[0].includes(a))) continue;
    secretHits.push(`${relative(EXT, f)}: ${why}`);
  }
}
if (secretHits.length) secretHits.forEach((h) => fail(`发现疑似密钥 ${h}`));
else ok(`扫描 ${textFiles.length} 个文本文件，无硬编码密钥`);

/* ---------- 收集要打包的文件 ---------- */
const EXCLUDE_FILE = new Set(['README.md', 'STORE_LISTING.md', 'PRIVACY.md']);
const EXCLUDE_DIR = new Set(['.git', 'node_modules', '__MACOSX', '.cache', 'scripts']);
function excluded(rel) {
  const parts = rel.split(/[/\\]/);
  if (parts.some((p) => EXCLUDE_DIR.has(p))) return true;
  const name = parts[parts.length - 1];
  if (EXCLUDE_FILE.has(name)) return true;
  if (/^test-.*\.mjs$/i.test(name)) return true;
  if (/^_inspect-.*\.mjs$/i.test(name)) return true;
  if (/\.md$/i.test(name)) return true;
  if (name === '.DS_Store' || name === 'Thumbs.db') return true;
  return false;
}
const included = allFiles
  .map((f) => relative(EXT, f))
  .filter((rel) => !excluded(rel));
log(`   打包 ${included.length} 个文件（排除 ${allFiles.length - included.length} 个）`);

if (fails.length) {
  console.error('\n[pkg] 闸没过，不产出包：');
  for (const f of fails) console.error('  -', f);
  process.exit(1);
}

/* ---------- 4. 暂存 + 压缩 ---------- */
log('4) 暂存并压缩');
mkdirSync(OUT, { recursive: true });
rmSync(STAGE, { recursive: true, force: true });
mkdirSync(STAGE, { recursive: true });
for (const rel of included) {
  const dst = join(STAGE, rel);
  mkdirSync(dirname(dst), { recursive: true });
  cpSync(join(EXT, rel), dst);
}

// Sanitize staged manifest for Web Store (keep source tree unchanged).
const stagedManifestPath = join(STAGE, 'manifest.json');
const stagedManifest = JSON.parse(readFileSync(stagedManifestPath, 'utf8'));
stagedManifest.optional_host_permissions = (
  stagedManifest.optional_host_permissions || []
).filter((h) => OPTIONAL_HOST_ALLOW.has(h));
if (!stagedManifest.optional_host_permissions.includes('https://*/*')) {
  stagedManifest.optional_host_permissions.unshift('https://*/*');
}
writeFileSync(stagedManifestPath, JSON.stringify(stagedManifest, null, 2) + '\n', 'utf8');
ok(
  `staged optional_host_permissions = ${JSON.stringify(stagedManifest.optional_host_permissions)}`
);

const zipBase = isEdge ? `lookon-edge-${ver}` : `lookon-${ver}`;
let zipPath = join(OUT, `${zipBase}.zip`);
try { rmSync(zipPath, { force: true }); }
catch { zipPath = join(OUT, `${zipBase}-${Date.now()}.zip`); }
// Chrome 扩展 zip 必须用正斜杠 entry；CreateFromDirectory 在 Windows 会写出反斜杠导致资源破图。
const stageEsc = STAGE.replace(/'/g, "''");
const zipEsc = zipPath.replace(/'/g, "''");
const ps = [
  'Add-Type -AssemblyName System.IO.Compression;',
  'Add-Type -AssemblyName System.IO.Compression.FileSystem;',
  `$stage = '${stageEsc}';`,
  `$zipPath = '${zipEsc}';`,
  `$zip = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create);`,
  `Get-ChildItem -LiteralPath $stage -Recurse -File | ForEach-Object {`,
  `  $rel = $_.FullName.Substring($stage.Length).TrimStart('\\','/').Replace('\\','/');`,
  `  [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal)`,
  `};`,
  `$zip.Dispose()`,
].join('\n');
execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { stdio: 'inherit' });
rmSync(STAGE, { recursive: true, force: true });

/* ---------- 5. zip 自检 ---------- */
log('5) zip 自检');
const listPs = `Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[System.IO.Compression.ZipFile]::OpenRead('${zipPath.replace(/'/g, "''")}'); $z.Entries | ForEach-Object { $_.FullName }; $z.Dispose()`;
const entries = execFileSync('powershell', ['-NoProfile', '-Command', listPs], { encoding: 'utf8' })
  .split('\n')
  .map((s) => s.trim())
  .filter(Boolean);

if (!entries.includes('manifest.json')) fail('zip 根目录缺少 manifest.json');
else ok(`manifest.json 在根目录（共 ${entries.length} 个条目）`);
if (entries.some((e) => e.includes('..'))) fail('zip 内含 .. 路径');
if (entries.some((e) => e.includes('\\'))) fail('zip entry 含反斜杠（Chrome 会破图）');
else ok('zip entry 均为正斜杠');
if (!entries.includes('icons/icon48.png')) fail('zip 缺少 icons/icon48.png');
else ok('icons/icon48.png 在包内');
if (!entries.includes(`_locales/${defaultLocale}/messages.json`)) {
  fail(`zip 缺少 _locales/${defaultLocale}/messages.json`);
} else ok(`_locales/${defaultLocale}/messages.json 在包内`);
if (!entries.includes('_locales/en/messages.json')) fail('zip 缺少 _locales/en/messages.json');
else ok('_locales/en/messages.json 在包内');
const leaked = entries.filter((e) => excluded(e) || /(^|\/)test-.*\.mjs$/i.test(e));
if (leaked.length) fail(`zip 里混进了本该排除的文件：${leaked.join(', ')}`);
else ok('排除项没混进包里');
const size = statSync(zipPath).size;
if (size < 1024) fail(`zip 体积异常（${size} 字节）`);
else ok(`包体积 ${(size / 1024).toFixed(1)} KB`);

if (fails.length) {
  console.error('\n[pkg] 自检没过：');
  for (const f of fails) console.error('  -', f);
  process.exit(1);
}

log('');
log('打包完成 →', zipPath);
if (isEdge) {
  log('渠道：Microsoft Edge Add-ons（与 Chrome 同源，分店独立上架）');
  log('下一步：https://partner.microsoft.com/dashboard/microsoftedge → 上传这个 zip');
} else {
  log('渠道：Chrome Web Store');
  log('下一步：Chrome 开发者后台 → 添加新商品 → 上传这个 zip');
}
