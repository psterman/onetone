#!/usr/bin/env node
/**
 * YouTube 上传脚本 —— 把本地视频发到 YouTube。
 *
 *   node scripts/upload-youtube.mjs auth
 *   node scripts/upload-youtube.mjs upload <视频文件> --title "标题" [选项]
 *   node scripts/upload-youtube.mjs list
 *
 * 零依赖：只用 Node 内置的 fetch / http / fs / crypto。
 *
 * ── 凭据从哪来（只需配一次）──────────────────────────────────────
 *
 * 1. Google Cloud Console → 「API 和服务」→「启用 API」→ 启用 **YouTube Data API v3**。
 * 2. 「凭据」→「创建凭据」→「OAuth 客户端 ID」→ 应用类型选 **桌面应用**
 *    （桌面应用才允许 loopback 回调，端口可以随机）。
 * 3. 把 client_id / client_secret 写进本文件（两种方式任选）：
 *      a) 环境变量：  YT_CLIENT_ID=...   YT_CLIENT_SECRET=...
 *      b) 本地文件：  <仓库>/.secrets/youtube-client.json
 *         { "client_id": "...", "client_secret": "..." }
 *    （.secrets/ 已在 .gitignore 里，不会进仓库）
 * 4. 跑一次 `auth`：浏览器授权 → 回调页自动关 → token 存到
 *    <仓库>/.secrets/youtube-token.json（含 refresh_token，之后不用再授权）。
 *
 * 想跳过浏览器授权（CI / 已有 refresh token）：设环境变量
 *   YOUTUBE_REFRESH_TOKEN=...   配合 YT_CLIENT_ID / YT_CLIENT_SECRET 即可。
 *
 * ── 配额（很重要）────────────────────────────────────────────────
 *
 * YouTube Data API 每天 10000 单位，**每上传一个视频扣 1600** → 一天最多约 6 个。
 * 上传前先想清楚，别把配额浪费在测试视频上（删掉视频也不退配额）。
 *
 * ── 注意 ────────────────────────────────────────────────────────
 *
 * · 脚本不会打印 client_secret / access_token / refresh_token。
 * · 视频默认设为 public；先用 --privacy private 发，确认无误再改公开。
 * · 上传是**对外不可逆**动作：发出去就撤不回来（删了也会留档）。
 *   发之前请确认视频内容与描述没问题。
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRETS_DIR = path.join(ROOT, '.secrets');
const CLIENT_FILE = path.join(SECRETS_DIR, 'youtube-client.json');
const TOKEN_FILE = path.join(SECRETS_DIR, 'youtube-token.json');

const AUTH_ENDPOINT = process.env.YT_AUTH_ENDPOINT || 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = process.env.YT_TOKEN_ENDPOINT || 'https://oauth2.googleapis.com/token';
const UPLOAD_INIT = process.env.YT_UPLOAD_INIT || 'https://www.googleapis.com/upload/youtube/v3/videos';
const THUMBNAIL_INIT = process.env.YT_THUMBNAIL_INIT || 'https://www.googleapis.com/upload/youtube/v3/thumbnails/set';
const API = process.env.YT_API_BASE || 'https://www.googleapis.com/youtube/v3';

const SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.forcessl',
  'https://www.googleapis.com/auth/youtube.readonly',
];

const CHUNK_SIZE = 8 * 1024 * 1024; // 8MB 一块
const MAX_THUMB_BYTES = 2 * 1024 * 1024;

// ── 小工具 ─────────────────────────────────────────────────────────

const c = {
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  red: (s) => `\x1b[31m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
};

function fail(msg) {
  console.error(c.red('✗ ') + msg);
  process.exit(1);
}

function info(msg) {
  console.log(msg);
}

async function readJson(url, init) {
  const res = await fetch(url, init);
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { res, text, json };
}

/** 把 Google 的错误响应变成一句人能看懂的话。 */
function describeError(text, json, status) {
  if (json && json.error) {
    const e = json.error;
    if (e.message) return `${status} ${e.message}${e.errors ? ' — ' + JSON.stringify(e.errors) : ''}`;
    if (typeof e === 'string') return `${status} ${e}`;
    return `${status} ${JSON.stringify(e)}`;
  }
  return `${status} ${String(text || '').slice(0, 400)}`;
}

function parseArgs(argv) {
  const out = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        out.flags[key] = true;
      } else {
        out.flags[key] = next;
        i++;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      // start 的第一个带引号参数会被当成标题，空串占位，否则带空格的路径会被吃掉
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    /* 打不开就算了，把 URL 打出来让人自己复制 */
  }
}

function humanSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** 用 ffprobe 读时长；没有 ffprobe 就返回 null，不影响上传。 */
async function probeDuration(file) {
  try {
    const res = await new Promise((resolve) => {
      const p = spawn('ffprobe', [
        '-v', 'error',
        '-show_entries', 'format=duration',
        '-of', 'default=noprint_wrappers=1:nokey=1',
        file,
      ]);
      let out = '';
      p.stdout.on('data', (d) => (out += d.toString()));
      p.on('error', () => resolve(null));
      p.on('close', () => resolve(out.trim() || null));
    });
    const sec = Number(res);
    return Number.isFinite(sec) && sec > 0 ? sec : null;
  } catch {
    return null;
  }
}

// ── 凭据与 token ───────────────────────────────────────────────────

async function loadClient() {
  const envId = process.env.YT_CLIENT_ID;
  const envSecret = process.env.YT_CLIENT_SECRET;
  if (envId && envSecret) {
    return { client_id: envId, client_secret: envSecret };
  }
  if (fs.existsSync(CLIENT_FILE)) {
    const j = JSON.parse(await fsp.readFile(CLIENT_FILE, 'utf8'));
    if (j.client_id && j.client_secret) return j;
  }
  fail(
    '找不到 YouTube OAuth 客户端凭据。二选一：\n' +
      `  1) 环境变量：YT_CLIENT_ID / YT_CLIENT_SECRET\n` +
      `  2) 文件：${CLIENT_FILE}\n` +
      '     { "client_id": "...", "client_secret": "..." }\n' +
      '（客户端要建在 Google Cloud Console，类型选「桌面应用」，并启用 YouTube Data API v3）',
  );
}

async function saveToken(token) {
  await fsp.mkdir(SECRETS_DIR, { recursive: true });
  await fsp.writeFile(TOKEN_FILE, JSON.stringify(token, null, 2), 'utf8');
  try {
    await fsp.chmod(TOKEN_FILE, 0o600);
  } catch {
    /* Windows 上没有 POSIX 权限位，忽略 */
  }
}

async function loadToken() {
  if (fs.existsSync(TOKEN_FILE)) {
    try {
      return JSON.parse(await fsp.readFile(TOKEN_FILE, 'utf8'));
    } catch {
      /* 当作没有 */
    }
  }
  return null;
}

/** 拿一个可用的 access token：能刷新就刷新，否则读本地。 */
async function getAccessToken(client) {
  const envToken = process.env.YOUTUBE_REFRESH_TOKEN;
  if (envToken) {
    const { res, text, json } = await readJson(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: client.client_id,
        client_secret: client.client_secret,
        refresh_token: envToken,
        grant_type: 'refresh_token',
      }),
    });
    if (!res.ok) fail(`用环境变量里的 refresh_token 换 token 失败：${describeError(text, json, res.status)}`);
    return json.access_token;
  }

  const token = await loadToken();
  if (!token) fail(`没有 YouTube 凭据。先跑一次：node scripts/upload-youtube.mjs auth`);
  if (!token.refresh_token) fail('token 里没有 refresh_token，请重新跑一次 auth');

  // 还在有效期内就直接用
  if (token.access_token && token.expiry && token.expiry - Date.now() > 60_000) {
    return token.access_token;
  }

  const { res, text, json } = await readJson(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: client.client_id,
      client_secret: client.client_secret,
      refresh_token: token.refresh_token,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) {
    fail(
      `刷新 token 失败：${describeError(text, json, res.status)}\n` +
        '多半是 refresh_token 过期或被撤销了 —— 重新跑一次 auth。',
    );
  }
  token.access_token = json.access_token;
  token.expiry = Date.now() + Number(json.expires_in || 3600) * 1000;
  await saveToken(token);
  return token.access_token;
}

// ── auth ───────────────────────────────────────────────────────────

async function cmdAuth(client) {
  const port = Number(process.env.YT_OAUTH_PORT || 8765);
  const redirectUri = `http://127.0.0.1:${port}/oauth2/callback`;

  let resolveCode;
  let rejectCode;
  const codePromise = new Promise((res, rej) => {
    resolveCode = res;
    rejectCode = rej;
  });

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    if (url.pathname !== '/oauth2/callback') {
      res.writeHead(404).end('not found');
      return;
    }
    const code = url.searchParams.get('code');
    const err = url.searchParams.get('error');
    if (err) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' }).end('<p>授权失败：' + err + '</p>');
      rejectCode(new Error(`授权失败：${err}`));
      return;
    }
    res
      .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      .end('<meta charset="utf-8"><h3>过目 / OneTone：YouTube 授权成功</h3><p>可以关掉这个页面了。</p>');
    resolveCode(code);
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });

  const authUrl =
    `${AUTH_ENDPOINT}?` +
    new URLSearchParams({
      client_id: client.client_id,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: SCOPES.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
    }).toString();

  info(c.bold('打开这个链接完成授权：'));
  info(authUrl);
  info(c.dim(`（回调地址 ${redirectUri} 必须是 OAuth 客户端里登记过的 loopback 地址）`));
  openBrowser(authUrl);
  info(c.dim('等待回调中…'));

  const code = await codePromise;
  server.close();

  const { res, text, json } = await readJson(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: client.client_id,
      client_secret: client.client_secret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  if (!res.ok) fail(`换取 token 失败：${describeError(text, json, res.status)}`);

  await saveToken({
    access_token: json.access_token,
    refresh_token: json.refresh_token,
    expiry: Date.now() + Number(json.expires_in || 3600) * 1000,
    scope: json.scope,
  });

  info(c.green('✓ 授权完成'));
  info(`  token 已存到 ${c.dim(TOKEN_FILE)}（含 refresh_token，之后不用再授权）`);
  if (!json.refresh_token) {
    info(c.yellow('  ⚠ 这次没拿到 refresh_token（可能之前授权过）。再跑一次 auth 通常就有了。'));
  }
}

// ── 上传 ───────────────────────────────────────────────────────────

async function readChunk(fd, position, length) {
  const buf = Buffer.allocUnsafe(length);
  // FileHandle 自带 read（fsp.read 不是函数）
  const { bytesRead } = await fd.read(buf, 0, length, position);
  return buf.subarray(0, bytesRead);
}

/**
 * 可续传上传：init 拿 session URI → 分块 PUT → 308 续 → 200 完成。
 * 中途失败会先查一次已上传到哪里，再决定从哪继续。
 */
async function resumableUpload(file, snippet, status, accessToken) {
  const stat = await fsp.stat(file);
  const size = stat.size;
  if (size === 0) fail('文件是空的，没什么可传。');
  const contentType = file.endsWith('.webm') ? 'video/webm' : file.endsWith('.mov') ? 'video/quicktime' : 'video/mp4';

  const initUrl = `${UPLOAD_INIT}?uploadType=resumable&part=snippet,status`;
  const init = await fetch(initUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': contentType,
      'X-Upload-Content-Length': String(size),
    },
    body: JSON.stringify({ snippet, status }),
  });
  if (!init.ok) {
    const text = await init.text();
    fail(`创建上传会话失败：${describeError(text, null, init.status)}`);
  }
  const sessionUri = init.headers.get('location');
  if (!sessionUri) fail('没有拿到上传会话地址（Location 头缺失）。');

  const fd = await fsp.open(file, 'r');
  let offset = 0;
  let barWidth = 28;
  try {
    while (offset < size) {
      const end = Math.min(offset + CHUNK_SIZE, size);
      const chunk = await readChunk(fd, offset, end - offset);
      const res = await fetch(sessionUri, {
        method: 'PUT',
        headers: {
          'Content-Length': String(chunk.length),
          'Content-Range': `bytes ${offset}-${end - 1}/${size}`,
        },
        body: chunk,
      });

      if (res.status === 308) {
        const range = res.headers.get('range');
        offset = range ? Number(range.split('-')[1]) + 1 : end;
        const pct = Math.floor((offset / size) * 100);
        const filled = Math.floor((offset / size) * barWidth);
        process.stdout.write(
          `\r  上传中 ${c.green('█'.repeat(filled))}${c.dim('░'.repeat(barWidth - filled))} ${pct}%`,
        );
        continue;
      }

      if (res.ok) {
        const text = await res.text();
        process.stdout.write('\r' + ' '.repeat(60) + '\r');
        try {
          return JSON.parse(text);
        } catch {
          fail(`上传完成了，但返回不是 JSON：${text.slice(0, 300)}`);
        }
      }

      // 5xx 之类：查一下服务器到底收到哪了，再决定怎么续
      const probe = await fetch(sessionUri, {
        method: 'PUT',
        headers: { 'Content-Length': '0', 'Content-Range': `bytes */${size}` },
      });
      if (probe.status === 308) {
        const range = probe.headers.get('range');
        offset = range ? Number(range.split('-')[1]) + 1 : offset;
        info(c.yellow(`\n  服务端返回 ${res.status}，已确认续传到 ${offset}/${size}，继续…`));
        continue;
      }
      const text = await res.text();
      fail(`上传失败：${describeError(text, null, res.status)}`);
    }
  } finally {
    await fd.close();
  }
  fail('上传结束但没有拿到结果（这不该发生，重试即可）。');
}

/** 设置自定义缩略图（要视频已经传完）。 */
async function setThumbnail(accessToken, videoId, file) {
  const stat = await fsp.stat(file);
  if (stat.size > MAX_THUMB_BYTES) {
    info(c.yellow(`  ⚠ 缩略图 ${humanSize(stat.size)} 超过 2MB，跳过（YouTube 限制 2MB）`));
    return;
  }
  const ext = path.extname(file).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
  const boundary = 'ytthumb' + Date.now().toString(16);
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/xml\r\n\r\n` +
      `<?xml version="1.0" encoding="UTF-8"?><media xmlns="http://search.yahoo.com/mrss/" xmlns:yt="http://www.youtube.com/xml/schemas/2015">` +
      `<yt:videoId>${videoId}</yt:videoId></media>\r\n` +
      `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const img = await fsp.readFile(file);
  const body = Buffer.concat([head, img, tail]);

  const { res, text, json } = await readJson(
    `${THUMBNAIL_INIT}?videoId=${encodeURIComponent(videoId)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(body.length),
      },
      body,
    },
  );
  if (!res.ok) {
    info(c.yellow(`  ⚠ 缩略图设置失败：${describeError(text, json, res.status)}（视频本身已经传好了）`));
  } else {
    info(c.green('  ✓ 缩略图已设置'));
  }
}

/** 加进播放列表。 */
async function addToPlaylist(accessToken, playlistId, videoId) {
  const { res, text, json } = await readJson(`${API}/playlistItems?part=snippet`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } },
    }),
  });
  if (!res.ok) {
    info(c.yellow(`  ⚠ 加入播放列表失败：${describeError(text, json, res.status)}`));
  } else {
    info(c.green(`  ✓ 已加入播放列表 ${playlistId}`));
  }
}

async function cmdUpload(client, args) {
  const file = args._[1];
  if (!file) fail('用法：node scripts/upload-youtube.mjs upload <视频文件> --title "标题"');
  const abs = path.resolve(file);
  if (!fs.existsSync(abs)) fail(`文件不存在：${abs}`);
  const stat = await fsp.stat(abs);
  if (!stat.isFile()) fail(`不是文件：${abs}`);

  const title = String(args.flags.title || path.basename(abs, path.extname(abs)));
  const description = args.flags['description-file']
    ? await fsp.readFile(path.resolve(String(args.flags['description-file'])), 'utf8')
    : String(args.flags.description || '');
  const tags = String(args.flags.tags || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const privacy = String(args.flags.privacy || 'private');
  const categoryId = String(args.flags.category || '22');
  const thumbnail = args.flags.thumbnail ? path.resolve(String(args.flags.thumbnail)) : null;
  const playlist = args.flags.playlist ? String(args.flags.playlist) : null;

  if (!['public', 'unlisted', 'private'].includes(privacy)) {
    fail('--privacy 只能是 public / unlisted / private');
  }
  if (thumbnail && !fs.existsSync(thumbnail)) fail(`缩略图不存在：${thumbnail}`);

  const snippet = {
    title,
    description,
    tags,
    categoryId,
  };
  const status = {
    privacyStatus: privacy,
    selfDeclaredMadeForKids: args.flags['made-for-kids'] === true,
  };

  const duration = await probeDuration(abs);

  info(c.bold('准备上传'));
  info(`  文件     ${abs}`);
  info(`  大小     ${humanSize(stat.size)}`);
  if (duration) info(`  时长     ${Math.floor(duration / 60)}:${String(Math.round(duration % 60)).padStart(2, '0')}`);
  info(`  标题     ${title}`);
  info(`  可见性   ${privacy}${privacy === 'private' ? c.yellow('（私有）') : ''}`);
  if (tags.length) info(`  标签     ${tags.join(', ')}`);
  if (thumbnail) info(`  缩略图   ${thumbnail}`);
  if (playlist) info(`  播放列表 ${playlist}`);
  info(c.dim(`  配额     本次上传扣 1600 单位（每天 10000 → 最多 6 个）`));

  if (args.flags['dry-run']) {
    info(c.yellow('\n--dry-run：只打印要提交的内容，没有调用 API。'));
    info(JSON.stringify({ snippet, status }, null, 2));
    return;
  }

  const accessToken = await getAccessToken(client);
  info(c.dim('\n开始上传（中断了可以重跑，YouTube 会新建一个视频）…'));
  const video = await resumableUpload(abs, snippet, status, accessToken);
  const videoId = video.id;
  info(c.green(`✓ 上传完成`));
  info(`  https://www.youtube.com/watch?v=${videoId}`);

  if (thumbnail) await setThumbnail(accessToken, videoId, thumbnail);
  if (playlist) await addToPlaylist(accessToken, playlist, videoId);
}

async function cmdList(client) {
  const accessToken = await getAccessToken(client);
  const { res, text, json } = await readJson(
    `${API}/videos?mine=true&part=snippet&maxResults=10&order=date`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!res.ok) fail(`列视频失败：${describeError(text, json, res.status)}`);
  const items = (json.items || []).map((v) => ({
    id: v.id,
    title: v.snippet?.title,
    published: v.snippet?.publishedAt,
    privacy: v.snippet?.status?.privacyStatus,
  }));
  if (!items.length) {
    info('这个频道还没有视频。');
    return;
  }
  for (const v of items) {
    info(`  ${v.id}  [${v.privacy}]  ${v.title}  ${String(v.published || '').slice(0, 10)}`);
  }
}

function printHelp() {
  info(`${c.bold('YouTube 上传脚本')}

${c.bold('用法')}
  node scripts/upload-youtube.mjs auth
  node scripts/upload-youtube.mjs upload <视频文件> [选项]
  node scripts/upload-youtube.mjs list
  node scripts/upload-youtube.mjs --help

${c.bold('upload 选项')}
  --title <标题>            视频标题（默认取文件名）
  --description <简介>      视频简介
  --description-file <路径>  从文件读简介（多行更方便）
  --tags a,b,c              标签，逗号分隔
  --privacy <可见性>        public | unlisted | private（默认 private）
  --category <分类ID>       YouTube 视频分类，默认 22
                             常用：22 人物与博客 · 27 宠物 · 28 科学与技术
                                   30 游戏 · 26 风格与美容 · 10 音乐
  --thumbnail <路径>        自定义缩略图（JPG/PNG，≤2MB，建议 1280×720）
  --playlist <播放列表ID>   发布后加入播放列表
  --made-for-kids           标记为儿童内容
  --dry-run                 只打印要提交的内容，不调用 API

${c.bold('凭据')}
  YT_CLIENT_ID / YT_CLIENT_SECRET   环境变量
  ${CLIENT_FILE}
  token：${TOKEN_FILE}（auth 自动生成）

${c.bold('注意')}
  每次上传扣 1600 单位配额（每天 10000 → 最多 6 个）。
  发出去撤不回来，默认 private，先自检再改 public。`);
}

// ── 入口 ───────────────────────────────────────────────────────────

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0];

if (!cmd || args.flags.help || cmd === 'help') {
  printHelp();
  process.exit(0);
}

const client = await loadClient();
if (cmd === 'auth') await cmdAuth(client);
else if (cmd === 'upload') await cmdUpload(client, args);
else if (cmd === 'list') await cmdList(client);
else fail(`未知命令：${cmd}（试试 --help）`);
